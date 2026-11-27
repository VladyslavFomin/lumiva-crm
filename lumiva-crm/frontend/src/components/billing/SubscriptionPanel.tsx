/**
 * Подписка компании по финмодели (2026-11-22, md/billing_finmodel_plan.md): что подключено и сколько стоит,
 * ближайшее списание, лимиты ИИ, подключение модулей/ИИ с ценой до оплаты, разовые покупки, счета, автосписание.
 * Все суммы считает сервер (GET /billing/overview, /billing/items/:key/preview) — здесь только показ.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { BankInvoiceCard } from './BankInvoiceCard';
import {
  buyBillingOneOff,
  cancelBankInvoice,
  downloadBankInvoicePdf,
  changeBillingItem,
  fetchBillingOverview,
  previewBillingItem,
  setBillingAutopay,
  type BillingOverview,
  type OneOffKey,
  type PricingCatalog,
  type SubscriptionItemKey,
} from '../../api/client';

type Lang = 'ru' | 'en' | 'tr';

const T: Record<Lang, Record<string, string>> = {
  ru: {
    kicker: 'Подписка',
    title: 'Ваша подписка',
    nextCharge: 'Следующее списание',
    trialUntil: 'Пробный период до',
    perMonth: '€ / мес',
    perPeriodMonth: 'за месяц',
    perPeriodYear: 'за год',
    total: 'Итого',
    discount: 'Скидка',
    included: 'входит в тариф',
    gift: 'подарок',
    paid: 'оплачено',
    willChange: 'с нового периода',
    stTrial: 'Пробный период',
    stActive: 'Активна',
    stGrace: 'Ожидает оплаты',
    stRo: 'Только просмотр',
    stBlocked: 'Заблокирована',
    roText: 'Оплаченный период закончился — CRM работает только на просмотр. Данные сохранены. Оплатите тариф ниже, чтобы продолжить.',
    graceText: 'Период закончился, идёт отсрочка {n} дн. Оплатите, чтобы CRM не перешла в режим «только просмотр».',
    trialText: 'На пробном периоде модули и ИИ подключаются бесплатно и попадут в первый счёт. Пользователей — до {n}.',
    hint: 'Выгоднее перейти на {plan}: {new} € / мес вместо {cur} € / мес за ту же команду.',
    usage: 'Лимиты ИИ в этом месяце',
    u_employee_dialog: 'Диалоги ИИ-сотрудников',
    u_office_task: 'Задачи ИИ-отделов',
    u_copilot_request: 'Запросы ИИ-ассистента',
    addons: 'Модули и ИИ',
    addonsSub: 'Цена видна до оплаты. Подключение посреди периода — доплата за оставшиеся дни, дальше — в общем счёте.',
    gAi: 'ИИ',
    gModule: 'Модули',
    gAddon: 'Дополнительно',
    unit_user: 'польз.',
    unit_room: 'номер',
    unit_object: 'объект',
    perUnit: '€ / {u} / мес',
    min: 'мин. {n} €',
    limitPer: '{n} в месяц на 1',
    connect: 'Подключить',
    change: 'Изменить',
    disable: 'Отключить',
    qty: 'Количество',
    now: 'Сейчас',
    payNow: 'Доплата сейчас: {eur} € (до конца оплаченного периода). Дальше — в общем счёте.',
    scheduled: 'Изменение вступит в силу с нового периода, до тех пор всё работает.',
    free: 'Подключится сразу, оплата — в общем счёте.',
    confirm: 'Подтвердить',
    cancel: 'Отмена',
    includedInPlan: 'Входит в ваш тариф',
    oneOff: 'Разовые услуги и пакеты',
    buy: 'Купить',
    autopay: 'Автосписание',
    autopayOn: 'Продление спишется с карты {card} автоматически.',
    autopayNoCard: 'Карта сохранится при следующей оплате тарифа — дальше продление спишется автоматически.',
    autopayOff: 'Автосписание выключено — продление оплачивается по ссылке.',
    forgetCard: 'Удалить карту',
    turnOn: 'Включить',
    turnOff: 'Выключить',
    invoices: 'Счета',
    noInvoices: 'Счетов пока нет',
    inv_paid: 'оплачен',
    inv_pending: 'ожидает оплаты',
    inv_failed: 'не прошёл',
    k_plan: 'Тариф',
    k_renewal: 'Продление',
    k_items: 'Доплата',
    k_one_off: 'Разовая покупка',
    auto: 'авто',
    error: 'Не удалось выполнить. Попробуйте ещё раз.',
    loading: 'Загрузка…',
    done: 'Готово',
    byBank: 'по счёту',
    pdfInvoice: 'Счёт PDF',
    pdfAct: 'Акт PDF',
    cancelInv: 'Отменить',
    payBy: 'оплатить до {date}',
    graceTo: 'доступ открыт до {date}',
    inv_cancelled: 'отменён',
  },
  en: {
    kicker: 'Subscription',
    title: 'Your subscription',
    nextCharge: 'Next charge',
    trialUntil: 'Trial until',
    perMonth: '€ / mo',
    perPeriodMonth: 'per month',
    perPeriodYear: 'per year',
    total: 'Total',
    discount: 'Discount',
    included: 'included in plan',
    gift: 'gift',
    paid: 'paid',
    willChange: 'from next period',
    stTrial: 'Trial',
    stActive: 'Active',
    stGrace: 'Awaiting payment',
    stRo: 'View only',
    stBlocked: 'Blocked',
    roText: 'Your paid period has ended — the CRM is view-only. Your data is safe. Pay for a plan below to continue.',
    graceText: 'Your period has ended; a {n}-day grace period is running. Pay to keep the CRM from going view-only.',
    trialText: 'During the trial, modules and AI are added free and go into your first invoice. Up to {n} users.',
    hint: 'Switching to {plan} is cheaper: {new} € / mo instead of {cur} € / mo for the same team.',
    usage: 'AI limits this month',
    u_employee_dialog: 'AI employee dialogs',
    u_office_task: 'AI department tasks',
    u_copilot_request: 'AI assistant requests',
    addons: 'Modules & AI',
    addonsSub: 'Prices are shown before you pay. Adding mid-period costs the remaining days; after that it is part of your invoice.',
    gAi: 'AI',
    gModule: 'Modules',
    gAddon: 'Extras',
    unit_user: 'user',
    unit_room: 'room',
    unit_object: 'property',
    perUnit: '€ / {u} / mo',
    min: 'min. {n} €',
    limitPer: '{n} per month each',
    connect: 'Add',
    change: 'Change',
    disable: 'Turn off',
    qty: 'Quantity',
    now: 'Now',
    payNow: 'Pay now: {eur} € (until the end of the paid period). Then it is part of your invoice.',
    scheduled: 'The change applies from the next period; until then everything keeps working.',
    free: 'Added right away, billed in your invoice.',
    confirm: 'Confirm',
    cancel: 'Cancel',
    includedInPlan: 'Included in your plan',
    oneOff: 'One-off services & packs',
    buy: 'Buy',
    autopay: 'Auto-renewal',
    autopayOn: 'Renewal will be charged to {card} automatically.',
    autopayNoCard: 'Your card will be saved on the next plan payment; renewals will then be charged automatically.',
    autopayOff: 'Auto-renewal is off — renewals are paid via a link.',
    forgetCard: 'Remove card',
    turnOn: 'Turn on',
    turnOff: 'Turn off',
    invoices: 'Invoices',
    noInvoices: 'No invoices yet',
    inv_paid: 'paid',
    inv_pending: 'awaiting payment',
    inv_failed: 'failed',
    k_plan: 'Plan',
    k_renewal: 'Renewal',
    k_items: 'Top-up',
    k_one_off: 'One-off',
    auto: 'auto',
    error: 'Something went wrong. Please try again.',
    loading: 'Loading…',
    done: 'Done',
    byBank: 'by invoice',
    pdfInvoice: 'Invoice PDF',
    pdfAct: 'Certificate PDF',
    cancelInv: 'Cancel',
    payBy: 'pay by {date}',
    graceTo: 'access open until {date}',
    inv_cancelled: 'cancelled',
  },
  tr: {
    kicker: 'Abonelik',
    title: 'Aboneliğiniz',
    nextCharge: 'Sonraki tahsilat',
    trialUntil: 'Deneme bitişi',
    perMonth: '€ / ay',
    perPeriodMonth: 'aylık',
    perPeriodYear: 'yıllık',
    total: 'Toplam',
    discount: 'İndirim',
    included: 'plana dahil',
    gift: 'hediye',
    paid: 'ödendi',
    willChange: 'sonraki dönemden',
    stTrial: 'Deneme',
    stActive: 'Aktif',
    stGrace: 'Ödeme bekleniyor',
    stRo: 'Salt görüntüleme',
    stBlocked: 'Engellendi',
    roText: 'Ödenmiş döneminiz sona erdi — CRM salt görüntüleme modunda. Verileriniz güvende. Devam etmek için aşağıdan plan ödemesi yapın.',
    graceText: 'Döneminiz sona erdi, {n} günlük ek süre işliyor. CRM’in salt görüntülemeye geçmemesi için ödeme yapın.',
    trialText: 'Deneme süresince modüller ve yapay zekâ ücretsiz eklenir ve ilk faturanıza yansır. En fazla {n} kullanıcı.',
    hint: '{plan} planına geçmek daha avantajlı: aynı ekip için {cur} € / ay yerine {new} € / ay.',
    usage: 'Bu ayki yapay zekâ limitleri',
    u_employee_dialog: 'Yapay zekâ çalışanı diyalogları',
    u_office_task: 'Yapay zekâ departman görevleri',
    u_copilot_request: 'Yapay zekâ asistanı istekleri',
    addons: 'Modüller ve yapay zekâ',
    addonsSub: 'Fiyat ödemeden önce görünür. Dönem ortasında ekleme kalan günler kadar ücretlendirilir, sonra faturanıza dahil olur.',
    gAi: 'Yapay zekâ',
    gModule: 'Modüller',
    gAddon: 'Ekstralar',
    unit_user: 'kullanıcı',
    unit_room: 'oda',
    unit_object: 'tesis',
    perUnit: '€ / {u} / ay',
    min: 'min. {n} €',
    limitPer: 'her biri için ayda {n}',
    connect: 'Ekle',
    change: 'Değiştir',
    disable: 'Kapat',
    qty: 'Adet',
    now: 'Şu an',
    payNow: 'Şimdi ödenecek: {eur} € (ödenmiş dönemin sonuna kadar). Sonrasında faturanıza dahil.',
    scheduled: 'Değişiklik sonraki dönemden geçerli olur; o zamana kadar her şey çalışmaya devam eder.',
    free: 'Hemen eklenir, faturanıza yansır.',
    confirm: 'Onayla',
    cancel: 'İptal',
    includedInPlan: 'Planınıza dahil',
    oneOff: 'Tek seferlik hizmetler ve paketler',
    buy: 'Satın al',
    autopay: 'Otomatik yenileme',
    autopayOn: 'Yenileme {card} kartından otomatik tahsil edilecek.',
    autopayNoCard: 'Kartınız bir sonraki plan ödemesinde kaydedilir; yenilemeler otomatik tahsil edilir.',
    autopayOff: 'Otomatik yenileme kapalı — yenileme bağlantı ile ödenir.',
    forgetCard: 'Kartı sil',
    turnOn: 'Aç',
    turnOff: 'Kapat',
    invoices: 'Faturalar',
    noInvoices: 'Henüz fatura yok',
    inv_paid: 'ödendi',
    inv_pending: 'ödeme bekleniyor',
    inv_failed: 'başarısız',
    k_plan: 'Plan',
    k_renewal: 'Yenileme',
    k_items: 'Ek ödeme',
    k_one_off: 'Tek seferlik',
    auto: 'otomatik',
    error: 'İşlem başarısız. Lütfen tekrar deneyin.',
    loading: 'Yükleniyor…',
    done: 'Tamam',
    byBank: 'fatura ile',
    pdfInvoice: 'Fatura PDF',
    pdfAct: 'Tutanak PDF',
    cancelInv: 'İptal et',
    payBy: '{date} tarihine kadar ödeyin',
    graceTo: 'erişim {date} tarihine kadar açık',
    inv_cancelled: 'iptal edildi',
  },
};

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const PLAN_TITLE: Record<string, string> = { standard: 'Standard', professional: 'Professional', enterprise: 'Enterprise', ultimate: 'Ultimate' };

const card = 'rounded-[14px] border border-[#e7e7e7] bg-white p-5';
const kicker = 'font-[var(--ff-mono-ui)] text-[10.5px] uppercase tracking-[0.1em] text-[#888]';

function badgeClass(kind: 'ok' | 'warn' | 'err' | 'info' | 'muted') {
  return {
    ok: 'border-[#c5e3d2] bg-[#eaf4ee] text-[#175c3d]',
    warn: 'border-[#f0d9a8] bg-[#fbf2dc] text-[#7a4a09]',
    err: 'border-[#f0c8cf] bg-[#fbecef] text-[#9a1f31]',
    info: 'border-[#bcd0e6] bg-[#eef3f9] text-[#1769d1]',
    muted: 'border-[#e7e7e7] bg-[#f5f5f5] text-[#555]',
  }[kind];
}

function Badge({ kind, children }: { kind: 'ok' | 'warn' | 'err' | 'info' | 'muted'; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11.5px] font-medium ${badgeClass(kind)}`}>{children}</span>;
}

export function SubscriptionPanel() {
  const { i18n } = useTranslation();
  const lang = ((i18n.language || 'ru').slice(0, 2) as Lang) in T ? ((i18n.language || 'ru').slice(0, 2) as Lang) : 'ru';
  const t = (k: string, v?: Record<string, string | number>) =>
    Object.entries(v || {}).reduce((s, [a, b]) => s.replace(`{${a}}`, String(b)), T[lang][k] ?? k);
  const locale = lang === 'en' ? 'en-GB' : lang === 'tr' ? 'tr-TR' : 'ru-RU';
  const date = (d?: string | null) => (d ? new Date(d).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

  const [data, setData] = React.useState<BillingOverview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [edit, setEdit] = React.useState<{ key: SubscriptionItemKey; qty: number; preview: null | { payNowEur: number; scheduled: boolean; current: number } } | null>(null);

  const load = React.useCallback(() => {
    fetchBillingOverview()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e?.message || t('error')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(load, [load]);

  const urls = () => {
    const base = `${window.location.origin}${window.location.pathname}${window.location.search.includes('tab=') ? window.location.search.replace(/[?&](provider|status|addon_ok|addon_cancel)=[^&]*/g, '') : ''}`;
    const sep = base.includes('?') ? '&' : '?';
    return { successUrl: `${base}${sep}addon_ok=1`, cancelUrl: `${base}${sep}addon_cancel=1` };
  };

  const openEdit = async (key: SubscriptionItemKey, qty: number) => {
    setEdit({ key, qty, preview: null });
    try {
      const p = await previewBillingItem(key, qty);
      setEdit({ key, qty, preview: { payNowEur: p.payNowEur, scheduled: p.scheduled, current: p.current } });
    } catch (e: any) {
      setError(e?.message || t('error'));
      setEdit(null);
    }
  };

  const confirmEdit = async () => {
    if (!edit) return;
    setBusy(edit.key);
    try {
      const r = await changeBillingItem({ key: edit.key, qty: edit.qty, ...urls() });
      if (r.url) {
        window.location.href = r.url;
        return;
      }
      setEdit(null);
      load();
    } catch (e: any) {
      setError(e?.message || t('error'));
    } finally {
      setBusy(null);
    }
  };

  const buy = async (key: OneOffKey) => {
    setBusy(key);
    try {
      const r = await buyBillingOneOff({ key, ...urls() });
      if (r.url) window.location.href = r.url;
    } catch (e: any) {
      setError(e?.message || t('error'));
    } finally {
      setBusy(null);
    }
  };

  const autopay = async (enabled: boolean, forgetCard = false) => {
    setBusy('autopay');
    try {
      await setBillingAutopay({ enabled, forgetCard });
      load();
    } catch (e: any) {
      setError(e?.message || t('error'));
    } finally {
      setBusy(null);
    }
  };

  if (!data) {
    return <div className={card}>{error ? <span className="text-sm text-[#9a1f31]">{error}</span> : <span className="text-sm text-[#888]">{t('loading')}</span>}</div>;
  }

  const cat: PricingCatalog = data.catalog;
  const plan = data.plan;
  const q = data.quote;
  const paidQty = (key: SubscriptionItemKey) => data.items.filter((i) => i.itemKey === key && i.source === 'paid').reduce((s, i) => s + i.quantity, 0);
  const nextQty = (key: SubscriptionItemKey) => data.items.find((i) => i.itemKey === key && i.source === 'paid')?.nextQuantity ?? null;
  const giftQty = (key: SubscriptionItemKey) => data.items.filter((i) => i.itemKey === key && i.source === 'gift').reduce((s, i) => s + i.quantity, 0);
  const stateBadge =
    data.state === 'trial' ? <Badge kind="info">{t('stTrial')}</Badge>
      : data.state === 'active' ? <Badge kind="ok">{t('stActive')}</Badge>
        : data.state === 'grace' ? <Badge kind="warn">{t('stGrace')}</Badge>
          : data.state === 'read_only' ? <Badge kind="err">{t('stRo')}</Badge>
            : <Badge kind="err">{t('stBlocked')}</Badge>;
  const unitWord = (u: string) => (u === 'user' ? t('unit_user') : u === 'room' ? t('unit_room') : u === 'object' ? t('unit_object') : '');
  const priceText = (it: PricingCatalog['items'][number]) => {
    const base = it.unit === 'item' ? `${fmt(it.monthEur)} ${t('perMonth')}` : `${fmt(it.monthEur)} ${t('perUnit', { u: unitWord(it.unit) })}`;
    return it.minMonthEur ? `${base}, ${t('min', { n: fmt(it.minMonthEur) })}` : base;
  };
  const planPrice = cat.plans.find((p) => p.code === plan);

  return (
    <div className="space-y-4">
      {/* Состояние + итог */}
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className={kicker}>{t('kicker')}</div>
            <h3 className="mt-1 text-[19px] font-semibold text-[#222]" style={{ fontFamily: 'var(--ff-heading)' }}>
              {PLAN_TITLE[plan] || plan} · {data.period === 'year' ? t('perPeriodYear') : t('perPeriodMonth')}
            </h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[#555]">
              {stateBadge}
              {data.state === 'trial' ? (
                <span>{t('trialUntil')} {date(data.trialEndsAt)}</span>
              ) : q ? (
                <span>
                  {t('nextCharge')}: <b className="text-[#222]">{date(data.activeUntil)}</b> — <b className="text-[#222]">{fmt(q.totalEur)} €</b>
                  {data.autopay.available && data.autopay.enabled && data.autopay.cardMask ? ` · ${t('auto')}` : ''}
                </span>
              ) : null}
            </div>
          </div>
          {q ? (
            <div className="text-right">
              <div className={kicker}>{t('total')}</div>
              <div className="text-[28px] font-semibold tabular-nums text-[#222]" style={{ fontFamily: 'var(--ff-heading)' }}>
                {fmt(q.totalEur)} €
              </div>
              <div className="text-[12px] text-[#888]">{q.period === 'year' ? `≈ ${fmt(q.totalMonthEur)} ${t('perMonth')}` : t('perPeriodMonth')}</div>
            </div>
          ) : null}
        </div>

        {data.state === 'read_only' ? <div className={`mt-3 rounded-lg border px-3 py-2 text-[13px] ${badgeClass('err')}`}>{t('roText')}</div> : null}
        {data.state === 'grace' ? <div className={`mt-3 rounded-lg border px-3 py-2 text-[13px] ${badgeClass('warn')}`}>{t('graceText', { n: cat.graceDays })}</div> : null}
        {data.state === 'trial' ? <div className={`mt-3 rounded-lg border px-3 py-2 text-[13px] ${badgeClass('info')}`}>{t('trialText', { n: cat.trialMaxUsers })}</div> : null}
        {q?.upgradeHint ? (
          <div className={`mt-3 rounded-lg border px-3 py-2 text-[13px] ${badgeClass('warn')}`}>
            {t('hint', { plan: PLAN_TITLE[q.upgradeHint.plan] || q.upgradeHint.plan, new: fmt(q.upgradeHint.monthEur), cur: fmt(q.upgradeHint.currentMonthEur) })}
          </div>
        ) : null}

        {q ? (
          <table className="mt-4 w-full text-[12.5px]">
            <tbody>
              {q.lines.map((l) => {
                const nq = l.kind === 'item' && l.source === 'paid' ? nextQty(l.key as SubscriptionItemKey) : null;
                return (
                  <tr key={`${l.key}-${l.source}`} className="border-t border-[#f0f0f0]">
                    <td className="py-2 text-[#222]">
                      {l.title}
                      {l.qty > 1 || l.unit !== 'item' ? <span className="text-[#888]"> × {l.qty}</span> : null}
                      {nq != null ? <span className="ml-2 text-[#c08319]">→ {nq} ({t('willChange')})</span> : null}
                    </td>
                    <td className="py-2 text-right">
                      {l.source === 'included' ? <Badge kind="muted">{t('included')}</Badge> : l.source === 'gift' ? <Badge kind="ok">{t('gift')}</Badge> : null}
                    </td>
                    <td className="w-28 py-2 text-right tabular-nums text-[#222]">{l.periodEur ? `${fmt(l.periodEur)} €` : '—'}</td>
                  </tr>
                );
              })}
              {q.discountPct ? (
                <tr className="border-t border-[#f0f0f0]">
                  <td className="py-2 text-[#175c3d]">
                    {t('discount')} {q.discountPct}%{data.discount?.note ? ` · ${data.discount.note}` : ''}
                    {data.discount?.until ? ` · ${date(data.discount.until)}` : ''}
                  </td>
                  <td />
                  <td className="py-2 text-right tabular-nums text-[#175c3d]">−{fmt(q.discountEur)} €</td>
                </tr>
              ) : null}
              <tr className="border-t border-[#e7e7e7]">
                <td className="py-2 font-semibold text-[#222]">{t('total')}</td>
                <td />
                <td className="py-2 text-right font-semibold tabular-nums text-[#222]">{fmt(q.totalEur)} €</td>
              </tr>
            </tbody>
          </table>
        ) : null}
        {planPrice ? (
          <div className="mt-2 text-[12px] text-[#888]">
            {PLAN_TITLE[plan]}: {fmt(planPrice.monthEur)} {t('perMonth')} · {planPrice.includedUsers} {t('unit_user')} · +{fmt(planPrice.extraUserMonthEur)} € / {t('unit_user')} · {data.users} {t('unit_user')} {t('now').toLowerCase()}
          </div>
        ) : null}
      </div>

      {error ? <div className={`rounded-lg border px-3 py-2 text-[13px] ${badgeClass('err')}`}>{error}</div> : null}

      {/* Лимиты ИИ */}
      <div className={card}>
        <div className={kicker}>{t('usage')}</div>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {(['employee_dialog', 'office_task', 'copilot_request'] as const).map((u) => {
            const { used, limit } = data.usage[u];
            const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
            return (
              <div key={u}>
                <div className="flex justify-between text-[12.5px]">
                  <span className="text-[#555]">{t(`u_${u}`)}</span>
                  <span className="tabular-nums text-[#222]">{used} / {limit}</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-[#f0f0f0]">
                  <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: pct >= 90 ? '#cc2f47' : pct >= 70 ? '#c08319' : '#222' }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Модули и ИИ */}
      <div className={card}>
        <div className={kicker}>{t('addons')}</div>
        <p className="mt-1 max-w-[560px] text-[13px] text-[#888]">{t('addonsSub')}</p>
        {(['ai', 'module', 'addon'] as const).map((g) => (
          <div key={g} className="mt-4">
            <div className="mb-2 text-[15px] font-semibold text-[#222]" style={{ fontFamily: 'var(--ff-heading)' }}>
              {g === 'ai' ? t('gAi') : g === 'module' ? t('gModule') : t('gAddon')}
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {cat.items
                .filter((it) => it.group === g)
                .map((it) => {
                  const included = it.includedIn.includes(plan);
                  const cur = paidQty(it.key);
                  const gifted = giftQty(it.key);
                  const editing = edit?.key === it.key;
                  return (
                    <div key={it.key} className="flex flex-col rounded-xl border border-[#e7e7e7] p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[14px] font-medium text-[#222]">{it.title}</div>
                        {included ? <Badge kind="muted">{t('included')}</Badge> : cur > 0 ? <Badge kind="ok">{t('paid')} · {cur}</Badge> : gifted > 0 ? <Badge kind="ok">{t('gift')} · {gifted}</Badge> : null}
                      </div>
                      <div className="mt-1 text-[13px] text-[#555]">{included ? t('includedInPlan') : priceText(it)}</div>
                      {it.limit ? <div className="mt-0.5 text-[12px] text-[#888]">{t('limitPer', { n: it.limit.perQty.toLocaleString() })}</div> : null}
                      {!included ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {it.single ? (
                            <button type="button" className={cur > 0 ? 'btn-secondary' : 'btn-primary'} disabled={!!busy} onClick={() => void openEdit(it.key, cur > 0 ? 0 : 1)}>
                              {cur > 0 ? t('disable') : t('connect')}
                            </button>
                          ) : (
                            <>
                              <input
                                type="number"
                                min={0}
                                max={it.maxQty}
                                defaultValue={cur || (it.unit === 'room' ? 33 : 1)}
                                id={`qty-${it.key}`}
                                className="w-24 rounded-lg border border-[#e7e7e7] px-2 py-1.5 text-[13px]"
                                aria-label={t('qty')}
                              />
                              <button
                                type="button"
                                className="btn-primary"
                                disabled={!!busy}
                                onClick={() => {
                                  const el = document.getElementById(`qty-${it.key}`) as HTMLInputElement | null;
                                  void openEdit(it.key, Math.max(0, Math.min(it.maxQty, Math.round(Number(el?.value) || 0))));
                                }}
                              >
                                {cur > 0 ? t('change') : t('connect')}
                              </button>
                            </>
                          )}
                        </div>
                      ) : null}
                      {editing && edit?.preview ? (
                        <div className="mt-3 rounded-lg border border-[#e7e7e7] bg-[#fafafa] p-3 text-[12.5px] text-[#555]">
                          <div>
                            {t('now')}: {edit.preview.current} → {edit.qty}
                          </div>
                          <div className="mt-1">
                            {edit.preview.payNowEur > 0 ? t('payNow', { eur: fmt(edit.preview.payNowEur) }) : edit.preview.scheduled ? t('scheduled') : t('free')}
                          </div>
                          <div className="mt-2 flex gap-2">
                            <button type="button" className="btn-primary" disabled={busy === it.key} onClick={() => void confirmEdit()}>
                              {t('confirm')}
                            </button>
                            <button type="button" className="btn-secondary" onClick={() => setEdit(null)}>
                              {t('cancel')}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </div>

      {/* Разовые */}
      <div className={card}>
        <div className={kicker}>{t('oneOff')}</div>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {cat.oneOff.map((o) => {
            const eur = o.byPlan ? o.byPlan[plan] ?? o.eur : o.eur;
            return (
              <div key={o.key} className="flex items-center justify-between gap-3 rounded-xl border border-[#e7e7e7] p-4">
                <div>
                  <div className="text-[14px] font-medium text-[#222]">{o.title}</div>
                  <div className="mt-0.5 text-[13px] tabular-nums text-[#555]">{fmt(eur)} €</div>
                </div>
                <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void buy(o.key)}>
                  {busy === o.key ? '…' : t('buy')}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Автосписание */}
      {data.autopay.available ? (
        <div className={card}>
          <div className={kicker}>{t('autopay')}</div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#555]">
            <span>
              {!data.autopay.enabled ? t('autopayOff') : data.autopay.cardMask ? t('autopayOn', { card: data.autopay.cardMask }) : t('autopayNoCard')}
            </span>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" disabled={busy === 'autopay'} onClick={() => void autopay(!data.autopay.enabled)}>
                {data.autopay.enabled ? t('turnOff') : t('turnOn')}
              </button>
              {data.autopay.cardMask ? (
                <button type="button" className="btn-secondary" disabled={busy === 'autopay'} onClick={() => void autopay(false, true)}>
                  {t('forgetCard')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Оплата по счёту (юрлица) */}
      {data.bank?.currencies?.length ? (
        <BankInvoiceCard lang={lang} info={data.bank} currentPlan={plan} yearlyDiscountPct={cat.yearlyDiscountPct} onCreated={load} />
      ) : null}

      {/* Счета */}
      <div className={card}>
        <div className={kicker}>{t('invoices')}</div>
        {data.invoices.length ? (
          <table className="mt-3 w-full text-[12.5px]">
            <tbody>
              {data.invoices.map((inv) => (
                <tr key={inv.id} className="border-t border-[#f0f0f0] align-top">
                  <td className="py-2 pr-3 font-[var(--ff-mono-ui)] text-[#888]">№{inv.number}</td>
                  <td className="py-2 pr-3 text-[#555]">{date(inv.paidAt || inv.createdAt)}</td>
                  <td className="py-2 pr-3 text-[#222]">
                    {t(`k_${inv.kind}`)}
                    {inv.autopay ? <span className="text-[#888]"> · {t('auto')}</span> : null}
                    {inv.provider === 'bank' ? <span className="text-[#888]"> · {t('byBank')}</span> : null}
                    <div className="text-[11.5px] text-[#888]">{inv.lines.filter((l) => l.periodEur > 0).map((l) => (l.qty > 1 ? `${l.title} × ${l.qty}` : l.title)).join(', ')}</div>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-[#222]">{fmt(inv.totalEurCents / 100)} €</td>
                  <td className="py-2 text-right">
                    <Badge kind={inv.status === 'paid' ? 'ok' : inv.status === 'failed' ? 'err' : 'warn'}>{t(`inv_${inv.status}`)}</Badge>
                    {inv.provider === 'bank' ? (
                      <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
                        {inv.status === 'pending' && inv.graceUntil ? <span className="text-[11.5px] text-[#888]">{t('graceTo', { date: date(inv.graceUntil) })}</span> : null}
                        {inv.status === 'pending' && !inv.graceUntil && inv.dueAt ? <span className="text-[11.5px] text-[#888]">{t('payBy', { date: date(inv.dueAt) })}</span> : null}
                        <button type="button" className="btn-secondary !px-2 !py-1 text-[11.5px]" onClick={() => void downloadBankInvoicePdf(inv.id, 'invoice', `Lumiva-invoice-LV-${String(inv.number).padStart(5, '0')}.pdf`).catch((e) => setError(e?.message || t('error')))}>
                          {t('pdfInvoice')}
                        </button>
                        {inv.status === 'paid' ? (
                          <button type="button" className="btn-secondary !px-2 !py-1 text-[11.5px]" onClick={() => void downloadBankInvoicePdf(inv.id, 'act', `Lumiva-act-A-${String(inv.number).padStart(5, '0')}.pdf`).catch((e) => setError(e?.message || t('error')))}>
                            {t('pdfAct')}
                          </button>
                        ) : null}
                        {inv.status === 'pending' && !inv.graceUntil ? (
                          <button type="button" className="btn-secondary !px-2 !py-1 text-[11.5px]" disabled={busy === inv.id} onClick={() => { setBusy(inv.id); void cancelBankInvoice(inv.id).then(load).catch((e) => setError(e?.message || t('error'))).finally(() => setBusy(null)); }}>
                            {t('cancelInv')}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="mt-2 text-[13px] text-[#888]">{t('noInvoices')}</div>
        )}
      </div>
    </div>
  );
}
