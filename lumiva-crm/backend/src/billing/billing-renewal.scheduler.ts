import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { normalizeTenantPlan } from '../tenants/plan-entitlements';
import { BillingAlertsService } from './billing-alerts.service';
import { BillingPricingService } from './billing-pricing.service';
import { BillingService } from './billing.service';
import { MonoBillingProvider } from './providers/mono-billing.provider';
import { PaymentProviderResolverService } from './providers/payment-provider-resolver.service';
import { CurrencyRatesService } from '../currency/currency-rates.service';
import { buildQuote, type BillingPeriod } from './billing-quote';
import { loadItems, syncTenantBillingState } from './billing-sync';
import type { PlanCode } from './price-catalog';
import { BankInvoiceService } from './bank-invoice.service';
import { pgRows } from '../common/pg-rows.util';

type L3<T> = Record<'ru' | 'en' | 'tr', T>;
type Copy = { subject: string; title: string; body: string; cta: string };

/** Письма триала: день → бит в tenants.trial_emails_sent. */
const TRIAL_DAYS: Array<{ day: number; bit: number }> = [
  { day: 1, bit: 1 },
  { day: 3, bit: 2 },
  { day: 7, bit: 4 },
  { day: 12, bit: 8 },
];

function trialCopy(day: number, left: number): L3<Copy> {
  if (day === 1)
    return {
      ru: { subject: 'Добро пожаловать в Lumiva CRM — с чего начать', title: 'Пробный период начался', body: `У вас ${left} дн. бесплатного доступа. Начните с трёх шагов: импортируйте клиентов, подключите Telegram или WhatsApp и создайте ИИ-сотрудника — он ответит клиентам за вас.`, cta: 'Открыть CRM' },
      en: { subject: 'Welcome to Lumiva CRM — where to start', title: 'Your trial has started', body: `You have ${left} days of free access. Start with three steps: import your clients, connect Telegram or WhatsApp and create an AI employee to answer clients for you.`, cta: 'Open CRM' },
      tr: { subject: 'Lumiva CRM’e hoş geldiniz — nereden başlamalı', title: 'Deneme süreniz başladı', body: `${left} gün ücretsiz erişiminiz var. Üç adımla başlayın: müşterilerinizi içe aktarın, Telegram veya WhatsApp’ı bağlayın ve sizin yerinize yanıt verecek bir yapay zekâ çalışanı oluşturun.`, cta: 'CRM’i aç' },
    };
  if (day === 3)
    return {
      ru: { subject: 'Подключили каналы? — Lumiva CRM', title: 'Все заявки в одном месте', body: `Осталось ${left} дн. пробного периода. Подключите сайт, WhatsApp и Telegram — заявки сами попадут в воронку, а ИИ-сотрудник ответит в течение секунд.`, cta: 'Подключить каналы' },
      en: { subject: 'Connected your channels? — Lumiva CRM', title: 'All leads in one place', body: `${left} days of the trial left. Connect your website, WhatsApp and Telegram — leads land in the pipeline and the AI employee replies within seconds.`, cta: 'Connect channels' },
      tr: { subject: 'Kanallarınızı bağladınız mı? — Lumiva CRM', title: 'Tüm talepler tek yerde', body: `Deneme sürenizin bitmesine ${left} gün kaldı. Web sitenizi, WhatsApp ve Telegram’ı bağlayın — talepler otomatik olarak satış hunisine düşer, yapay zekâ çalışanı saniyeler içinde yanıt verir.`, cta: 'Kanalları bağla' },
    };
  if (day === 7)
    return {
      ru: { subject: 'Половина пробного периода — Lumiva CRM', title: 'Неделя позади', body: `Осталось ${left} дн. Выберите тариф заранее: при оплате за год — скидка 15%. Данные и настройки сохранятся.`, cta: 'Выбрать тариф' },
      en: { subject: 'Halfway through your trial — Lumiva CRM', title: 'One week down', body: `${left} days left. Pick a plan in advance: pay yearly and save 15%. Your data and settings stay as they are.`, cta: 'Choose a plan' },
      tr: { subject: 'Deneme sürenizin yarısı geçti — Lumiva CRM', title: 'Bir hafta geride kaldı', body: `${left} gün kaldı. Planınızı önceden seçin: yıllık ödemede %15 indirim. Verileriniz ve ayarlarınız korunur.`, cta: 'Plan seç' },
    };
  return {
    ru: { subject: `Пробный период заканчивается через ${left} дн. — Lumiva CRM`, title: 'Пробный период скоро закончится', body: `Через ${left} дн. CRM перейдёт в режим «только просмотр»: данные останутся, но работать в системе будет нельзя. Оплатите тариф, чтобы продолжить без перерыва.`, cta: 'Оплатить тариф' },
    en: { subject: `Your trial ends in ${left} days — Lumiva CRM`, title: 'Your trial ends soon', body: `In ${left} days the CRM switches to view-only: your data stays, but you won't be able to work in it. Pay for a plan to continue without a break.`, cta: 'Pay for a plan' },
    tr: { subject: `Deneme süreniz ${left} gün içinde bitiyor — Lumiva CRM`, title: 'Deneme süreniz yakında bitiyor', body: `${left} gün sonra CRM salt görüntüleme moduna geçecek: verileriniz kalır ancak sistemde çalışamazsınız. Kesintisiz devam etmek için bir plan için ödeme yapın.`, cta: 'Plan için öde' },
  };
}

function reminderCopy(total: string, date: string, autopay: boolean): L3<Copy> {
  return {
    ru: {
      subject: `Продление Lumiva CRM ${date} — ${total}`,
      title: 'Скоро продление подписки',
      body: autopay
        ? `${date} мы спишем ${total} с сохранённой карты за следующий период. Состав подписки и счёт — в разделе «Тарифы».`
        : `${date} заканчивается оплаченный период. Сумма продления — ${total}. Оплатите заранее, чтобы не было перерыва; после ${date} действует 7 дней отсрочки, затем CRM станет «только просмотр».`,
      cta: autopay ? 'Посмотреть счёт' : 'Оплатить',
    },
    en: {
      subject: `Lumiva CRM renewal on ${date} — ${total}`,
      title: 'Your subscription renews soon',
      body: autopay
        ? `On ${date} we will charge ${total} to your saved card for the next period. See the details in Billing.`
        : `Your paid period ends on ${date}. The renewal amount is ${total}. Pay in advance to avoid a break; after ${date} there is a 7-day grace period, then the CRM becomes view-only.`,
      cta: autopay ? 'View invoice' : 'Pay now',
    },
    tr: {
      subject: `Lumiva CRM yenilemesi ${date} — ${total}`,
      title: 'Aboneliğiniz yakında yenilenecek',
      body: autopay
        ? `${date} tarihinde bir sonraki dönem için kayıtlı kartınızdan ${total} tahsil edeceğiz. Ayrıntılar Faturalandırma bölümünde.`
        : `Ödenmiş döneminiz ${date} tarihinde bitiyor. Yenileme tutarı ${total}. Kesinti olmaması için önceden ödeyin; ${date} sonrasında 7 günlük ek süre var, ardından CRM salt görüntüleme olur.`,
      cta: autopay ? 'Faturayı gör' : 'Şimdi öde',
    },
  };
}

/** Компания платит по счёту: счёт на следующий период уже выставлен. */
function bankReminderCopy(no: string, date: string): L3<Copy> {
  return {
    ru: { subject: `Счёт ${no} на продление Lumiva CRM`, title: 'Счёт на следующий период', body: `${date} заканчивается оплаченный период. Мы выставили счёт ${no} на тех же условиях — скачайте его в разделе «Тарифы» → «Счета» и передайте в бухгалтерию. После ${date} действует 7 дней отсрочки.`, cta: 'Скачать счёт' },
    en: { subject: `Invoice ${no} for your Lumiva CRM renewal`, title: 'Invoice for the next period', body: `Your paid period ends on ${date}. We have issued invoice ${no} on the same terms — download it in Billing → Invoices and pass it to your accounting team. There is a 7-day grace period after ${date}.`, cta: 'Download invoice' },
    tr: { subject: `Lumiva CRM yenilemesi için ${no} numaralı fatura`, title: 'Sonraki dönemin faturası', body: `Ödenmiş döneminiz ${date} tarihinde bitiyor. Aynı koşullarla ${no} numaralı faturayı düzenledik — Faturalandırma → Faturalar bölümünden indirip muhasebenize iletin. ${date} sonrasında 7 günlük ek süre var.`, cta: 'Faturayı indir' },
  };
}

function autopayOkCopy(total: string, until: string): L3<Copy> {
  return {
    ru: { subject: `Оплата Lumiva CRM прошла — ${total}`, title: 'Подписка продлена', body: `С сохранённой карты списано ${total}. Подписка действует до ${until}. Счёт — в разделе «Тарифы».`, cta: 'Открыть счета' },
    en: { subject: `Lumiva CRM payment received — ${total}`, title: 'Subscription renewed', body: `${total} was charged to your saved card. Your subscription is active until ${until}. The invoice is in Billing.`, cta: 'Open invoices' },
    tr: { subject: `Lumiva CRM ödemesi alındı — ${total}`, title: 'Abonelik yenilendi', body: `Kayıtlı kartınızdan ${total} tahsil edildi. Aboneliğiniz ${until} tarihine kadar aktif. Fatura Faturalandırma bölümünde.`, cta: 'Faturaları aç' },
  };
}

/**
 * Продление по финмодели (2026-11-22), раз в час:
 *  1) письма триала на 1/3/7/12 день;
 *  2) за reminderDaysBefore (3) дня до конца периода — напоминание с суммой;
 *  3) в день окончания — автосписание с карты mono (если сохранена и включено), не прошло — повтор раз в сутки
 *     в пределах отсрочки (graceDays, 7); без карты — клиент платит по ссылке. После отсрочки — read-only (сам по дате).
 */
@Injectable()
export class BillingRenewalScheduler {
  private readonly log = new Logger(BillingRenewalScheduler.name);
  private running = false;

  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly alerts: BillingAlertsService,
    private readonly pricing: BillingPricingService,
    private readonly billing: BillingService,
    private readonly mono: MonoBillingProvider,
    private readonly resolver: PaymentProviderResolverService,
    private readonly rates: CurrencyRatesService,
    private readonly bank: BankInvoiceService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.tenants.query(sql, params);

  @Cron('5 * * * *')
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.trialEmails().catch((e) => this.log.error(`trial emails: ${(e as Error).message}`));
      await this.bankRenewals().catch((e) => this.log.error(`bank renewals: ${(e as Error).message}`));
      await this.reminders().catch((e) => this.log.error(`reminders: ${(e as Error).message}`));
      await this.autopay().catch((e) => this.log.error(`autopay: ${(e as Error).message}`));
    } finally {
      this.running = false;
    }
  }

  /**
   * Раз в сутки пересчитать производное состояние подписки у всех компаний: срок доп. мест/слотов
   * идёт за оплаченным периодом, платные разделы без позиции закрываются (в т.ч. у новых компаний на триале).
   */
  @Cron('15 3 * * *')
  async dailySync(): Promise<void> {
    const rows: Array<{ id: string }> = await this.q(`SELECT id FROM tenants WHERE status = 'active'`);
    for (const r of rows) {
      await syncTenantBillingState(this.q, r.id).catch((e) => this.log.warn(`sync ${r.id}: ${(e as Error).message}`));
    }
  }

  private fmtDate(d: Date, lang?: string | null) {
    const l = (lang || 'ru').slice(0, 2);
    return d.toLocaleDateString(l === 'en' ? 'en-GB' : l === 'tr' ? 'tr-TR' : 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  private async quoteFor(t: any) {
    const plan = normalizeTenantPlan(t.plan) as PlanCode;
    const period: BillingPeriod = t.billing_period === 'year' ? 'year' : 'month';
    return buildQuote(this.pricing.catalog(), t, await loadItems(this.q, t.id), { plan, period, useNext: true });
  }

  async trialEmails() {
    const cat = this.pricing.catalog();
    const rows: any[] = await this.q(
      `SELECT id, trial_ends_at, trial_emails_sent FROM tenants
        WHERE trial_ends_at > now() AND status = 'active'`,
    );
    for (const t of rows) {
      const end = new Date(t.trial_ends_at).getTime();
      const start = end - cat.trialDays * 86400_000;
      const day = Math.floor((Date.now() - start) / 86400_000) + 1;
      const left = Math.max(1, Math.ceil((end - Date.now()) / 86400_000));
      // одно письмо за прогон — самое позднее из пропущенных; ранние помечаем как отправленные
      const due = TRIAL_DAYS.filter((d) => day >= d.day && (Number(t.trial_emails_sent) & d.bit) === 0);
      if (!due.length) continue;
      const last = due[due.length - 1];
      const bits = due.reduce((b, d) => b | d.bit, 0);
      const [claimed] = pgRows(await this.q(
        `UPDATE tenants SET trial_emails_sent = trial_emails_sent | $2 WHERE id = $1 AND (trial_emails_sent & $2) = 0 RETURNING id`,
        [t.id, bits],
      ));
      if (!claimed) continue;
      await this.alerts.notifyNotice(t.id, `trial_day_${last.day}`, trialCopy(last.day, left));
    }
  }

  /**
   * Компании, которые платят по счёту: за 7 дней до конца периода выставляем счёт на следующий период
   * (бухгалтерии нужно время на перевод). Один раз: пропускаем, если банковский счёт уже создавался за последние 10 дней.
   */
  async bankRenewals() {
    const rows: any[] = await this.q(
      `SELECT t.id, t."activeUntil", t."uiLanguage" FROM tenants t
        WHERE t.status = 'active' AND (t.trial_ends_at IS NULL OR t.trial_ends_at <= now())
          AND t."activeUntil" > now() AND t."activeUntil" <= now() + interval '7 days'
          AND EXISTS (SELECT 1 FROM billing_invoices i WHERE i."tenantId" = t.id AND i.provider = 'bank' AND i.status = 'paid')
          AND NOT EXISTS (SELECT 1 FROM billing_invoices i WHERE i."tenantId" = t.id AND i.provider = 'bank' AND i."createdAt" > now() - interval '10 days')`,
    );
    for (const t of rows) {
      const no = await this.bank.autoRenewalInvoice(t.id).catch((e) => {
        this.log.warn(`auto bank invoice ${t.id}: ${(e as Error).message}`);
        return null;
      });
      if (no) await this.alerts.notifyNotice(t.id, 'renewal_bank_invoice', bankReminderCopy(no, this.fmtDate(new Date(t.activeUntil), t.uiLanguage)));
    }
  }

  async reminders() {
    const cat = this.pricing.catalog();
    const rows: any[] = await this.q(
      `SELECT * FROM tenants
        WHERE status = 'active' AND (trial_ends_at IS NULL OR trial_ends_at <= now())
          AND "activeUntil" > now() AND "activeUntil" <= now() + make_interval(days => $1)
          AND (renewal_reminded_for IS DISTINCT FROM "activeUntil")
          AND plan <> 'free_locked'`,
      [cat.reminderDaysBefore],
    );
    for (const t of rows) {
      const [claimed] = pgRows(await this.q(
        `UPDATE tenants SET renewal_reminded_for = "activeUntil" WHERE id = $1 AND renewal_reminded_for IS DISTINCT FROM "activeUntil" RETURNING id`,
        [t.id],
      ));
      if (!claimed) continue;
      const quote = await this.quoteFor({ ...t, uiLanguage: t.uiLanguage });
      const autopay = this.canAutopay(t, await this.resolver.resolveForTenant(t));
      const bankNo = autopay ? null : await this.bank.autoRenewalInvoice(t.id).catch((e) => {
        this.log.warn(`auto bank invoice ${t.id}: ${(e as Error).message}`);
        return null;
      });
      if (bankNo) {
        await this.alerts.notifyNotice(t.id, 'renewal_bank_invoice', bankReminderCopy(bankNo, this.fmtDate(new Date(t.activeUntil), t.uiLanguage)));
        continue;
      }
      await this.alerts.notifyNotice(
        t.id,
        'renewal_reminder',
        reminderCopy(`${quote.totalEur.toFixed(2)} €`, this.fmtDate(new Date(t.activeUntil), t.uiLanguage), autopay),
      );
    }
  }

  private canAutopay(t: any, provider: string): boolean {
    return provider === 'mono' && this.pricing.isMonoAutopayEnabled() && t.autopay_enabled !== false && !!t.mono_card_token;
  }

  async autopay() {
    if (!this.pricing.isMonoAutopayEnabled()) return;
    const cat = this.pricing.catalog();
    const rows: any[] = await this.q(
      `SELECT * FROM tenants
        WHERE status = 'active' AND (trial_ends_at IS NULL OR trial_ends_at <= now())
          AND autopay_enabled = true AND mono_card_token IS NOT NULL AND plan <> 'free_locked'
          AND "activeUntil" <= now() + interval '2 hours'
          AND "activeUntil" > now() - make_interval(days => $1)
          AND (renewal_last_attempt_at IS NULL OR renewal_last_attempt_at < now() - interval '23 hours')
          AND renewal_attempts < $1 + 1`,
      [cat.graceDays],
    );
    for (const t of rows) {
      if ((await this.resolver.resolveForTenant(t)) !== 'mono') continue;
      const [claimed] = pgRows(await this.q(
        `UPDATE tenants SET renewal_last_attempt_at = now(), renewal_attempts = renewal_attempts + 1
          WHERE id = $1 AND (renewal_last_attempt_at IS NULL OR renewal_last_attempt_at < now() - interval '23 hours') RETURNING id`,
        [t.id],
      ));
      if (!claimed) continue;
      try {
        await this.chargeOne(t);
      } catch (e) {
        this.log.error(`autopay ${t.id}: ${(e as Error).message}`);
        await this.alerts.notifyPaymentFailed(t.id, (e as Error).message).catch(() => undefined);
      }
    }
  }

  private async chargeOne(t: any) {
    const quote = await this.quoteFor(t);
    if (!(quote.totalEur > 0)) return;
    const { currency } = await this.mono.getConfig();
    let amount = quote.totalEur;
    if (currency === 'UAH') {
      const uah = Number((await this.rates.getRates()).UAH);
      if (!uah) throw new Error('UAH rate is unavailable');
      amount = Math.ceil(quote.totalEur * uah);
    }
    const lineName = `Lumiva CRM · продление · ${quote.period === 'year' ? '12 мес.' : '1 мес.'}`;
    const base = t.activeUntil && new Date(t.activeUntil).getTime() > Date.now() ? new Date(t.activeUntil) : new Date();
    const to = new Date(base.getTime());
    to.setMonth(to.getMonth() + quote.months);
    const r = await this.mono.chargeWithToken({
      tenantId: t.id,
      cardToken: t.mono_card_token,
      plan: quote.plan,
      period: quote.period,
      amount,
      currency,
      lineName,
    });
    await this.billing.recordInvoice(
      t.id,
      'mono',
      r.ref,
      {
        kind: 'renewal',
        period: quote.period,
        lines: quote.lines.map((l) => ({ key: l.key, title: l.title, qty: l.qty, periodEur: l.periodEur, source: l.source })),
        subtotalEur: quote.subtotalEur,
        discountEur: quote.discountEur,
        totalEur: quote.totalEur,
        periodFrom: base,
        periodTo: to,
        autopay: true,
      },
      Math.round(amount * 100),
      currency,
    );
    if (r.status === 'paid') {
      // счёт создан после активации (verifyAndActivate внутри chargeWithToken) — отмечаем оплату явно
      await this.q(`UPDATE billing_invoices SET status = 'paid', "paidAt" = now() WHERE "ref" = $1`, [`mono:${r.ref}`]);
      const [nt] = await this.q(`SELECT "activeUntil", "uiLanguage" FROM tenants WHERE id = $1`, [t.id]);
      await this.alerts.notifyNotice(t.id, 'autopay_ok', autopayOkCopy(`${quote.totalEur.toFixed(2)} €`, this.fmtDate(new Date(nt.activeUntil), nt.uiLanguage)));
      this.log.log(`autopay OK tenant=${t.id} ${quote.totalEur} EUR`);
    } else if (r.status === 'failed') {
      await this.q(`UPDATE billing_invoices SET status = 'failed' WHERE "ref" = $1`, [`mono:${r.ref}`]);
      // отказ банка уже сообщил verifyAndActivate; 3-D Secure без клиента — сообщаем здесь
      if (r.failureReason === '3DS required') await this.alerts.notifyPaymentFailed(t.id, r.failureReason);
      this.log.warn(`autopay FAILED tenant=${t.id}: ${r.failureReason ?? ''}`);
    }
  }
}
