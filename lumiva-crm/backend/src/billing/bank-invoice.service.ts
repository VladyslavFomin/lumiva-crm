import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Tenant } from '../tenants/tenant.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { buildPlanEntitlements, normalizeTenantPlan } from '../tenants/plan-entitlements';
import { CurrencyRatesService } from '../currency/currency-rates.service';
import { BillingPricingService } from './billing-pricing.service';
import { BillingAlertsService } from './billing-alerts.service';
import { TenantPlanActivationService } from './providers/tenant-plan-activation.service';
import { buildQuote, type BillingPeriod } from './billing-quote';
import { loadItems } from './billing-sync';
import { PLAN_CODES, type PlanCode } from './price-catalog';
import { invoiceNo, renderBankDocPdf, type BankDocLine, type BuyerRequisites, type SellerRequisites } from './bank-invoice-pdf';

export const BANK_MONTHS = [1, 3, 6, 12] as const;
const DUE_DAYS = 7;
const MAX_PENDING = 3;
/** Украинский ФОП не может получать оплату от резидентов РФ и РБ. */
const FORBIDDEN_COUNTRIES = new Set(['RU', 'BY']);

const r2 = (n: number) => Math.round(n * 100) / 100;
const PLAN_NAME: Record<string, string> = { standard: 'Standard', professional: 'Professional', enterprise: 'Enterprise', ultimate: 'Ultimate' };
type Copy = { subject: string; title: string; body: string; cta: string };

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/**
 * Оплата по счёту для компаний (2026-11-23): счёт-оферта на расчётный счёт ФОП → оплата банковским переводом →
 * подтверждение в pl1 (тариф включается так же, как после оплаты картой) → акт оказанных услуг.
 * Счёт живёт в billing_invoices (provider = 'bank', ref = 'bank:<id>' = ключ идемпотентности активации).
 */
@Injectable()
export class BankInvoiceService {
  private readonly log = new Logger(BankInvoiceService.name);

  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(StaffUser) private readonly staff: Repository<StaffUser>,
    private readonly pricing: BillingPricingService,
    private readonly rates: CurrencyRatesService,
    private readonly activation: TenantPlanActivationService,
    private readonly alerts: BillingAlertsService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.tenants.query(sql, params);

  // ───────── реквизиты продавца ─────────

  async seller(): Promise<SellerRequisites> {
    const [row] = await this.q(`SELECT "bankRequisites" FROM billing_price_catalog WHERE id = 1`).catch(() => []);
    return (row?.bankRequisites || {}) as SellerRequisites;
  }

  async saveSeller(body: unknown): Promise<SellerRequisites> {
    const b = (body || {}) as Record<string, unknown>;
    const clean: SellerRequisites = {
      nameUk: str(b.nameUk, 200),
      nameEn: str(b.nameEn, 200),
      taxId: str(b.taxId, 20),
      addressUk: str(b.addressUk, 300),
      addressEn: str(b.addressEn, 300),
      email: str(b.email, 120),
      phone: str(b.phone, 40),
      ibanUah: str(b.ibanUah, 40).replace(/\s+/g, '').toUpperCase(),
      ibanEur: str(b.ibanEur, 40).replace(/\s+/g, '').toUpperCase(),
      bankUk: str(b.bankUk, 200),
      bankEn: str(b.bankEn, 200),
      swift: str(b.swift, 20).toUpperCase(),
      eurInstructions: str(b.eurInstructions, 1500),
      vatNote: str(b.vatNote, 300),
    };
    for (const k of ['ibanUah', 'ibanEur'] as const) {
      if (clean[k] && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(clean[k]!)) throw new BadRequestException(`${k}: invalid IBAN`);
    }
    await this.q(`UPDATE billing_price_catalog SET "bankRequisites" = $1::jsonb, "updatedAt" = now() WHERE id = 1`, [JSON.stringify(clean)]);
    return clean;
  }

  /** Какие валюты можно выставлять: реквизиты заполнены. */
  sellerCurrencies(s: SellerRequisites): Array<'UAH' | 'EUR'> {
    const base = !!(s.nameUk && s.taxId);
    const out: Array<'UAH' | 'EUR'> = [];
    if (base && s.ibanUah) out.push('UAH');
    if (base && s.ibanEur && s.swift) out.push('EUR');
    return out;
  }

  /** Для страницы «Тарифы»: доступна ли оплата по счёту и сохранённые реквизиты компании. */
  async tenantInfo(tenantId: string) {
    const s = await this.seller();
    const [t] = await this.q(`SELECT billing_requisites FROM tenants WHERE id = $1`, [tenantId]);
    return { currencies: this.sellerCurrencies(s), months: BANK_MONTHS, requisites: t?.billing_requisites || null };
  }

  // ───────── выставление ─────────

  private parseBuyer(raw: unknown): BuyerRequisites {
    const b = (raw || {}) as Record<string, unknown>;
    const buyer: BuyerRequisites = {
      name: str(b.name, 200),
      taxId: str(b.taxId, 40),
      vatId: str(b.vatId, 40),
      address: str(b.address, 300),
      country: str(b.country, 2).toUpperCase(),
      email: str(b.email, 120).toLowerCase(),
    };
    if (buyer.name.length < 2) throw new BadRequestException({ code: 'BANK_BUYER_NAME', message: 'Company name is required' });
    if (!/^[A-Z]{2}$/.test(buyer.country)) throw new BadRequestException({ code: 'BANK_BUYER_COUNTRY', message: 'Country is required' });
    if (FORBIDDEN_COUNTRIES.has(buyer.country)) throw new BadRequestException({ code: 'BANK_COUNTRY_FORBIDDEN', message: 'Invoices cannot be issued to companies from this country' });
    if (!buyer.address) throw new BadRequestException({ code: 'BANK_BUYER_ADDRESS', message: 'Address is required' });
    if (buyer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email)) throw new BadRequestException({ code: 'BANK_BUYER_EMAIL', message: 'Invalid email' });
    if (buyer.country === 'UA' && !/^\d{8,10}$/.test(buyer.taxId || '')) throw new BadRequestException({ code: 'BANK_BUYER_TAXID', message: 'ЄДРПОУ / РНОКПП is required' });
    return buyer;
  }

  async create(tenantId: string, body: { plan?: string; months?: number; currency?: string; buyer?: unknown }, opts: { auto?: boolean } = {}) {
    const t = await this.tenants.findOne({ where: { id: tenantId } });
    if (!t) throw new NotFoundException('Tenant not found');
    const [extra] = await this.q(
      `SELECT billing_discount_pct, billing_discount_until, custom_plan_month_eur FROM tenants WHERE id = $1`,
      [tenantId],
    );
    const plan = String(body.plan || '').toLowerCase() as PlanCode;
    if (!PLAN_CODES.includes(plan)) throw new BadRequestException({ code: 'BANK_PLAN', message: 'Choose a plan' });
    const custom = Number(extra?.custom_plan_month_eur) > 0 && normalizeTenantPlan(t.plan) === plan;
    if (plan === 'ultimate' && !custom) throw new BadRequestException({ code: 'BANK_ULTIMATE', message: 'Ultimate is priced on request — contact us' });
    const months = Number(body.months);
    if (!(BANK_MONTHS as readonly number[]).includes(months)) throw new BadRequestException({ code: 'BANK_MONTHS', message: 'Period must be 1, 3, 6 or 12 months' });
    const buyer = this.parseBuyer(body.buyer);
    const seller = await this.seller();
    const allowed = this.sellerCurrencies(seller);
    // резидент Украины платит резиденту только в гривне
    const currency: 'UAH' | 'EUR' = buyer.country === 'UA' ? 'UAH' : body.currency === 'UAH' && allowed.includes('UAH') ? 'UAH' : 'EUR';
    if (!allowed.includes(currency)) throw new BadRequestException({ code: 'BANK_NOT_CONFIGURED', message: 'Invoice payment is not available yet — contact support' });
    const [{ n }] = await this.q(`SELECT count(*)::int AS n FROM billing_invoices WHERE "tenantId" = $1 AND provider = 'bank' AND status = 'pending'`, [tenantId]);
    if (n >= MAX_PENDING) throw new BadRequestException({ code: 'BANK_TOO_MANY', message: 'You already have unpaid invoices — pay or cancel them first' });

    const period: BillingPeriod = months === 12 ? 'year' : 'month';
    const mult = months === 12 ? 1 : months;
    const cat = this.pricing.catalog();
    const items = await loadItems(this.q, tenantId);
    const users = await this.staff.count({ where: { tenantId, isActive: true } });
    const quote = buildQuote(cat, { ...t, ...(extra || {}), plan }, items, { plan, period, useNext: true, activeUsers: users });

    let rate = 1;
    if (currency === 'UAH') {
      rate = Number((await this.rates.getRates()).UAH);
      if (!rate) throw new BadRequestException('UAH rate is unavailable, try again later');
    }
    const conv = (eur: number) => r2(eur * rate);
    const lines = quote.lines
      .filter((l) => l.periodEur > 0)
      .map((l) => {
        const def = l.kind === 'item' ? cat.items[l.key as keyof typeof cat.items] : null;
        const eur = r2(l.periodEur * mult);
        const qty = l.kind === 'item' && (l.qty > 1 || l.unit !== 'item') ? ` × ${l.qty}` : '';
        return {
          key: l.key,
          title: l.title,
          qty: l.qty,
          periodEur: eur,
          source: l.source,
          uk: def ? `${def.title.uk || def.title.ru}${qty} — Lumiva CRM` : `Доступ до Lumiva CRM, тариф ${PLAN_NAME[plan]}`,
          en: def ? `${def.title.en}${qty} — Lumiva CRM` : `Lumiva CRM access, ${PLAN_NAME[plan]} plan`,
          amount: conv(eur),
        };
      });
    const subtotal = r2(lines.reduce((s, l) => s + l.amount, 0));
    const discount = conv(quote.discountEur * mult);
    const total = r2(subtotal - discount);
    if (!(total > 0)) throw new BadRequestException('Nothing to pay');

    const id = randomUUID();
    const due = new Date(Date.now() + DUE_DAYS * 86400_000);
    const [row] = await this.q(
      `INSERT INTO billing_invoices ("id", "tenantId", "kind", "period", "lines", "subtotalEurCents", "discountEurCents", "totalEurCents",
                                    "chargedMinor", "currency", "provider", "ref", "autopay", "status", "plan", "months", "buyer", "seller", "rate", "dueAt")
       VALUES ($1, $2, 'plan', $3, $4::jsonb, $5, $6, $7, $8, $9, 'bank', $10, false, 'pending', $11, $12, $13::jsonb, $14::jsonb, $15, $16)
       RETURNING "id", "number"`,
      [
        id, tenantId, period, JSON.stringify(lines),
        Math.round(quote.subtotalEur * mult * 100), Math.round(quote.discountEur * mult * 100), Math.round(quote.totalEur * mult * 100),
        Math.round(total * 100), currency, `bank:${id}`, plan, months, JSON.stringify(buyer), JSON.stringify(seller), rate, due,
      ],
    );
    await this.q(`UPDATE tenants SET billing_requisites = $2::jsonb WHERE id = $1`, [tenantId, JSON.stringify(buyer)]);
    const no = invoiceNo(row.number);
    await this.q(
      `INSERT INTO demo_requests ("firstName", "lastName", "email", "contactMethod", "topic", "company", "message", "status", "tenantId")
       VALUES ($1, '', $2, 'email', 'module', $3, $4, 'new', $5)`,
      [
        buyer.name.slice(0, 120),
        (buyer.email || t.ownerEmail || 'unknown@lumiva.agency').slice(0, 180),
        String(t.name || '').slice(0, 200) || null,
        `[bank-invoice] ${opts.auto ? 'Автосчёт на продление' : 'Счёт для юрлица'} ${no}: ${PLAN_NAME[plan]}, ${months} мес., ${total.toFixed(2)} ${currency}. ` +
          `Покупатель: ${buyer.name} (${buyer.country}${buyer.taxId ? `, ${buyer.taxId}` : ''}). Когда деньги придут — pl1 → «Цены» → «Счета юрлиц» → «Оплачено».`,
        tenantId,
      ],
    ).catch((e) => this.log.warn(`bank invoice request note: ${(e as Error).message}`));
    return { id: row.id as string, number: row.number as number, no, total, currency, dueAt: due };
  }

  /**
   * Перед продлением: компания платила по счёту — выставляем такой же счёт на следующий период
   * (если неоплаченного ещё нет). Возвращает номер счёта или null.
   */
  async autoRenewalInvoice(tenantId: string): Promise<string | null> {
    const [last] = await this.q(
      `SELECT "plan", "months", "buyer", "currency" FROM billing_invoices
        WHERE "tenantId" = $1 AND provider = 'bank' AND status = 'paid' ORDER BY "paidAt" DESC NULLS LAST LIMIT 1`,
      [tenantId],
    );
    if (!last?.buyer) return null;
    const [pending] = await this.q(`SELECT "number" FROM billing_invoices WHERE "tenantId" = $1 AND provider = 'bank' AND status = 'pending' LIMIT 1`, [tenantId]);
    if (pending) return invoiceNo(pending.number);
    const [t] = await this.q(`SELECT plan FROM tenants WHERE id = $1`, [tenantId]);
    const plan = normalizeTenantPlan(t?.plan);
    // реквизиты и валюта — из последнего ОПЛАЧЕННОГО счёта (а не из последней формы: её могли заполнить и отменить)
    const r = await this.create(
      tenantId,
      { plan: PLAN_CODES.includes(plan as PlanCode) ? plan : last.plan, months: last.months || 1, currency: last.currency, buyer: last.buyer },
      { auto: true },
    );
    return r.no;
  }

  // ───────── PDF ─────────

  private async row(id: string, tenantId?: string | null) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException('Invoice not found');
    const [row] = await this.q(`SELECT * FROM billing_invoices WHERE id = $1 AND provider = 'bank'`, [id]);
    if (!row || (tenantId && row.tenantId !== tenantId)) throw new NotFoundException('Invoice not found');
    return row;
  }

  async pdf(id: string, kind: 'invoice' | 'act', tenantId?: string | null): Promise<{ buffer: Buffer; filename: string }> {
    const row = await this.row(id, tenantId);
    if (kind === 'act' && row.status !== 'paid') throw new BadRequestException('The act is available after payment');
    const months = Number(row.months) || 1;
    const lines: BankDocLine[] = (row.lines || []).map((l: any) => ({
      uk: l.uk || l.title,
      en: l.en || l.title,
      qty: months,
      unitUk: 'міс.',
      unitEn: 'mo',
      price: r2(Number(l.amount) / months),
      amount: Number(l.amount),
    }));
    const total = Number(row.chargedMinor) / 100;
    const subtotal = r2(lines.reduce((s, l) => s + l.amount, 0));
    const buffer = await renderBankDocPdf({
      kind,
      number: row.number,
      date: kind === 'act' ? new Date(row.paidAt) : new Date(row.createdAt),
      dueAt: row.dueAt,
      periodFrom: row.periodFrom,
      periodTo: row.periodTo,
      months,
      currency: row.currency === 'UAH' ? 'UAH' : 'EUR',
      lines,
      discount: r2(subtotal - total),
      total,
      seller: row.seller || {},
      buyer: row.buyer || { name: '—', country: '' },
    });
    const no = invoiceNo(row.number);
    return { buffer, filename: kind === 'act' ? `Lumiva-act-${no}.pdf` : `Lumiva-invoice-${no}.pdf` };
  }

  async cancelOwn(tenantId: string, id: string) {
    const row = await this.row(id, tenantId);
    if (row.status !== 'pending') throw new BadRequestException('Only unpaid invoices can be cancelled');
    if (row.graceFrom) throw new BadRequestException({ code: 'BANK_GRACE', message: 'Access was already opened under this invoice — contact support' });
    await this.q(`UPDATE billing_invoices SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`, [id]);
    return { ok: true };
  }

  // ───────── pl1 ─────────

  async adminList(status?: string) {
    const st = ['pending', 'paid', 'cancelled'].includes(String(status)) ? String(status) : null;
    return this.q(
      `SELECT i."id", i."number", i."tenantId", t.name AS "tenantName", i."plan", i."months", i."currency", i."chargedMinor", i."totalEurCents",
              i."status", i."buyer", i."createdAt", i."dueAt", i."paidAt", i."graceUntil", i."periodFrom", i."periodTo", i."paymentNote"
         FROM billing_invoices i JOIN tenants t ON t.id = i."tenantId"
        WHERE i.provider = 'bank' AND ($1::text IS NULL OR i.status = $1)
        ORDER BY (i.status = 'pending') DESC, i."createdAt" DESC LIMIT 300`,
      [st],
    );
  }

  /** Деньги пришли на счёт ФОП — включить тариф на оплаченный срок. */
  async adminMarkPaid(id: string, body: { paidAt?: string; note?: string }) {
    const row = await this.row(id);
    if (row.status === 'paid') return { ok: true, already: true };
    if (row.status !== 'pending') throw new BadRequestException('Invoice is cancelled');
    const paidAt = body.paidAt && !Number.isNaN(Date.parse(body.paidAt)) ? new Date(body.paidAt) : new Date();
    if (paidAt.getTime() > Date.now() + 86400_000) throw new BadRequestException('Payment date is in the future');
    // после отсрочки период считается с начала отсрочки (её дни входят в оплаченный срок, а не дарятся)
    let baseOverride: Date | null = null;
    if (row.graceFrom) {
      const prev = row.prevActiveUntil ? new Date(row.prevActiveUntil).getTime() : 0;
      baseOverride = new Date(Math.max(prev, new Date(row.graceFrom).getTime()));
    }
    const months = Number(row.months) || 1;
    const r = await this.activation.activatePaidCheckout({
      tenantId: row.tenantId,
      plan: row.plan,
      period: months === 12 ? 'year' : 'month',
      provider: 'bank',
      externalRef: row.id,
      months,
      baseOverride,
    });
    const [t] = await this.q(`SELECT "activeUntil", "uiLanguage" FROM tenants WHERE id = $1`, [row.tenantId]);
    const until = t?.activeUntil ? new Date(t.activeUntil) : null;
    const from = until ? new Date(until) : null;
    if (from) from.setMonth(from.getMonth() - months);
    await this.q(
      `UPDATE billing_invoices SET status = 'paid', "paidAt" = $2, "periodFrom" = COALESCE("periodFrom", $3), "periodTo" = COALESCE("periodTo", $4), "paymentNote" = $5
        WHERE id = $1`,
      [row.id, paidAt, from, until, str(body.note, 300) || null],
    );
    if (r.applied && until) {
      const no = invoiceNo(row.number);
      const sum = `${(Number(row.chargedMinor) / 100).toFixed(2)} ${row.currency}`;
      const date = (l: string) => until.toLocaleDateString(l, { day: 'numeric', month: 'long', year: 'numeric' });
      const copy: Record<'ru' | 'en' | 'tr', Copy> = {
        ru: { subject: `Оплата по счёту ${no} получена — Lumiva CRM`, title: 'Оплата получена', body: `Получили ${sum} по счёту ${no}. Подписка действует до ${date('ru-RU')}. Акт оказанных услуг — в разделе «Тарифы» → «Счета».`, cta: 'Открыть счета' },
        en: { subject: `Payment for invoice ${no} received — Lumiva CRM`, title: 'Payment received', body: `We received ${sum} for invoice ${no}. Your subscription is active until ${date('en-GB')}. The certificate of services rendered is in Billing → Invoices.`, cta: 'Open invoices' },
        tr: { subject: `${no} numaralı fatura ödemesi alındı — Lumiva CRM`, title: 'Ödeme alındı', body: `${no} numaralı fatura için ${sum} aldık. Aboneliğiniz ${date('tr-TR')} tarihine kadar aktif. Hizmet tutanağı Faturalandırma → Faturalar bölümünde.`, cta: 'Faturaları aç' },
      };
      await this.alerts.notifyNotice(row.tenantId, 'bank_paid', copy).catch((e) => this.log.warn(`bank paid notice: ${(e as Error).message}`));
    }
    return { ok: true, applied: r.applied, activeUntil: until };
  }

  /** Отсрочка: открыть доступ до поступления денег (например, бухгалтерия клиента платит в конце недели). */
  async adminGrace(id: string, daysRaw: number) {
    const row = await this.row(id);
    if (row.status !== 'pending') throw new BadRequestException('Invoice is not pending');
    const days = Math.round(Number(daysRaw));
    if (!(days >= 1 && days <= 14)) throw new BadRequestException('Days must be 1..14');
    const t = await this.tenants.findOne({ where: { id: row.tenantId } });
    if (!t) throw new NotFoundException('Tenant not found');
    if (t.trialEndsAt && t.trialEndsAt.getTime() > Date.now()) throw new BadRequestException('Trial is still active — no grace needed');
    const until = new Date(Date.now() + days * 86400_000);
    await this.q(
      `UPDATE billing_invoices SET "graceFrom" = COALESCE("graceFrom", now()), "graceUntil" = $2,
              "prevActiveUntil" = CASE WHEN "graceFrom" IS NULL THEN $3::timestamptz ELSE "prevActiveUntil" END
        WHERE id = $1`,
      [row.id, until, t.activeUntil ?? null],
    );
    if (!t.activeUntil || t.activeUntil.getTime() < until.getTime()) t.activeUntil = until;
    if (normalizeTenantPlan(t.plan) === 'free_locked') {
      const ent = buildPlanEntitlements({ plan: row.plan, enabledModules: t.enabledModules, enabledComponents: t.enabledComponents });
      t.plan = ent.normalizedPlan;
      t.enabledModules = ent.enabledModules;
      t.enabledComponents = ent.enabledComponents;
    }
    t.accessExpiredNotifiedAt = null;
    await this.tenants.save(t);
    return { ok: true, graceUntil: until };
  }

  async adminCancel(id: string) {
    const row = await this.row(id);
    if (row.status !== 'pending') throw new BadRequestException('Invoice is not pending');
    await this.q(`UPDATE billing_invoices SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`, [row.id]);
    // отсрочку под этот счёт снимаем: доступ возвращается к сроку до отсрочки
    if (row.graceUntil) {
      await this.q(`UPDATE tenants SET "activeUntil" = $2 WHERE id = $1 AND "activeUntil" = $3`, [row.tenantId, row.prevActiveUntil ?? new Date(), row.graceUntil]);
    }
    return { ok: true };
  }
}
