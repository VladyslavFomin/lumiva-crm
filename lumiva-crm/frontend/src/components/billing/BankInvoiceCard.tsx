/**
 * Оплата по счёту для компаний (2026-11-23): реквизиты покупателя → счёт-оферта PDF → банковский перевод на счёт ФОП.
 * Оплату подтверждает команда Lumiva в pl1; после неё тариф включается, а в «Счетах» появляется акт.
 * Сумму и валюту считает сервер (POST /billing/bank-invoices).
 */
import React from 'react';
import { createBankInvoice, downloadBankInvoicePdf, type BankBuyer, type BankInvoiceInfo } from '../../api/client';

type Lang = 'ru' | 'en' | 'tr';

const T: Record<Lang, Record<string, string>> = {
  ru: {
    kicker: 'Оплата по счёту',
    title: 'Счёт для компании',
    sub: 'Выставим счёт-оферту на вашу компанию. Оплата — банковским переводом; после поступления денег тариф включится, а в «Счетах» появится акт оказанных услуг.',
    issue: 'Выставить счёт',
    plan: 'Тариф',
    months: 'Срок',
    m1: '1 месяц', m3: '3 месяца', m6: '6 месяцев', m12: '12 месяцев (−{pct}%)',
    company: 'Название компании',
    country: 'Страна',
    otherCountry: 'Другая страна…',
    countryCode: 'Код страны (2 буквы, напр. FR)',
    taxId: 'Регистрационный номер',
    taxIdUa: 'ЄДРПОУ / РНОКПП',
    vatId: 'VAT / ИНН плательщика НДС (если есть)',
    address: 'Юридический адрес',
    email: 'Email бухгалтерии',
    currency: 'Валюта счёта',
    uahOnly: 'Для компаний из Украины счёт выставляется в гривне по курсу на день выставления.',
    create: 'Создать счёт и скачать PDF',
    cancel: 'Отмена',
    created: 'Счёт {no} создан и скачан. Оплатите до {date}. Он также есть в разделе «Счета».',
    needName: 'Укажите название компании',
    needCountry: 'Укажите страну',
    needAddress: 'Укажите адрес',
    needTaxUa: 'Укажите ЄДРПОУ (8 цифр) или РНОКПП (10 цифр)',
    error: 'Не удалось создать счёт. Попробуйте ещё раз.',
  },
  en: {
    kicker: 'Pay by invoice',
    title: 'Invoice for your company',
    sub: 'We issue an invoice to your company. Pay by bank transfer; once the money arrives, the plan is activated and a certificate of services rendered appears under Invoices.',
    issue: 'Issue an invoice',
    plan: 'Plan',
    months: 'Period',
    m1: '1 month', m3: '3 months', m6: '6 months', m12: '12 months (−{pct}%)',
    company: 'Company name',
    country: 'Country',
    otherCountry: 'Other country…',
    countryCode: 'Country code (2 letters, e.g. FR)',
    taxId: 'Registration number',
    taxIdUa: 'EDRPOU / tax number',
    vatId: 'VAT number (if any)',
    address: 'Registered address',
    email: 'Accounting email',
    currency: 'Invoice currency',
    uahOnly: 'Companies from Ukraine are invoiced in UAH at the rate on the invoice date.',
    create: 'Create invoice and download PDF',
    cancel: 'Cancel',
    created: 'Invoice {no} has been created and downloaded. Please pay by {date}. It is also listed under Invoices.',
    needName: 'Enter the company name',
    needCountry: 'Choose a country',
    needAddress: 'Enter the address',
    needTaxUa: 'Enter EDRPOU (8 digits) or tax number (10 digits)',
    error: 'Could not create the invoice. Please try again.',
  },
  tr: {
    kicker: 'Fatura ile ödeme',
    title: 'Şirketiniz için fatura',
    sub: 'Şirketiniz adına fatura düzenliyoruz. Ödeme banka havalesiyle yapılır; para ulaştığında plan etkinleşir ve Faturalar bölümünde hizmet tutanağı görünür.',
    issue: 'Fatura düzenle',
    plan: 'Plan',
    months: 'Süre',
    m1: '1 ay', m3: '3 ay', m6: '6 ay', m12: '12 ay (−%{pct})',
    company: 'Şirket adı',
    country: 'Ülke',
    otherCountry: 'Başka ülke…',
    countryCode: 'Ülke kodu (2 harf, ör. FR)',
    taxId: 'Vergi / sicil numarası',
    taxIdUa: 'EDRPOU / vergi numarası',
    vatId: 'KDV numarası (varsa)',
    address: 'Kayıtlı adres',
    email: 'Muhasebe e-postası',
    currency: 'Fatura para birimi',
    uahOnly: 'Ukrayna şirketlerine fatura, düzenleme günündeki kurla UAH cinsinden kesilir.',
    create: 'Fatura oluştur ve PDF indir',
    cancel: 'İptal',
    created: '{no} numaralı fatura oluşturuldu ve indirildi. Lütfen {date} tarihine kadar ödeyin. Faturalar bölümünde de yer alıyor.',
    needName: 'Şirket adını girin',
    needCountry: 'Ülke seçin',
    needAddress: 'Adresi girin',
    needTaxUa: 'EDRPOU (8 hane) veya vergi numarası (10 hane) girin',
    error: 'Fatura oluşturulamadı. Lütfen tekrar deneyin.',
  },
};

// RU и BY нет намеренно: украинский ФОП не может получать оплату от компаний из этих стран.
const COUNTRIES = ['UA', 'TR', 'PL', 'DE', 'GB', 'US', 'AE', 'CY', 'CZ', 'LT', 'LV', 'EE', 'NL', 'FR', 'IT', 'ES', 'AT', 'CH', 'RO', 'BG', 'MD', 'GE', 'AZ', 'KZ', 'IL'];
const PLAN_TITLE: Record<string, string> = { standard: 'Standard', professional: 'Professional', enterprise: 'Enterprise', ultimate: 'Ultimate' };
const card = 'rounded-[14px] border border-[#e7e7e7] bg-white p-5';
const kicker = 'font-[var(--ff-mono-ui)] text-[10.5px] uppercase tracking-[0.1em] text-[#888]';
const input = 'w-full rounded-lg border border-[#e7e7e7] px-3 py-2 text-[13px] text-[#222]';
const label = 'mb-1 block text-[12px] text-[#555]';

export function BankInvoiceCard(props: {
  lang: Lang;
  info: BankInvoiceInfo;
  currentPlan: string;
  yearlyDiscountPct: number;
  onCreated: () => void;
}) {
  const { lang, info } = props;
  const t = (k: string, v?: Record<string, string | number>) =>
    Object.entries(v || {}).reduce((s, [a, b]) => s.replace(`{${a}}`, String(b)), T[lang][k] ?? k);
  const countryName = React.useMemo(() => {
    try {
      const dn = new Intl.DisplayNames([lang], { type: 'region' });
      return (c: string) => dn.of(c) || c;
    } catch {
      return (c: string) => c;
    }
  }, [lang]);
  const plans = ['standard', 'professional', 'enterprise', ...(props.currentPlan === 'ultimate' ? ['ultimate'] : [])];
  const saved = info.requisites;
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [f, setF] = React.useState({
    plan: plans.includes(props.currentPlan) ? props.currentPlan : 'professional',
    months: 12,
    name: saved?.name || '',
    country: saved?.country || '',
    other: saved?.country && !COUNTRIES.includes(saved.country) ? saved.country : '',
    taxId: saved?.taxId || '',
    vatId: saved?.vatId || '',
    address: saved?.address || '',
    email: saved?.email || '',
    currency: (info.currencies.includes('EUR') ? 'EUR' : 'UAH') as 'UAH' | 'EUR',
  });
  const set = (k: keyof typeof f, v: string | number) => setF((x) => ({ ...x, [k]: v }));
  const country = f.country === 'other' ? f.other.trim().toUpperCase() : f.country;
  const isUa = country === 'UA';

  const submit = async () => {
    setMsg(null);
    if (f.name.trim().length < 2) return setMsg({ ok: false, text: t('needName') });
    if (!/^[A-Z]{2}$/.test(country)) return setMsg({ ok: false, text: t('needCountry') });
    if (!f.address.trim()) return setMsg({ ok: false, text: t('needAddress') });
    if (isUa && !/^\d{8,10}$/.test(f.taxId.trim())) return setMsg({ ok: false, text: t('needTaxUa') });
    setBusy(true);
    try {
      const buyer: BankBuyer = { name: f.name.trim(), country, taxId: f.taxId.trim(), vatId: f.vatId.trim(), address: f.address.trim(), email: f.email.trim() };
      const r = await createBankInvoice({ plan: f.plan, months: f.months, currency: isUa ? 'UAH' : f.currency, buyer });
      await downloadBankInvoicePdf(r.id, 'invoice', `Lumiva-invoice-${r.no}.pdf`).catch(() => {});
      const date = new Date(r.dueAt).toLocaleDateString(lang === 'en' ? 'en-GB' : lang === 'tr' ? 'tr-TR' : 'ru-RU', { day: 'numeric', month: 'long' });
      setMsg({ ok: true, text: t('created', { no: r.no, date }) });
      setOpen(false);
      props.onCreated();
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || t('error') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className={kicker}>{t('kicker')}</div>
          <div className="mt-1 text-[15px] font-semibold text-[#222]" style={{ fontFamily: 'var(--ff-heading)' }}>{t('title')}</div>
          <p className="mt-1 max-w-[640px] text-[13px] text-[#888]">{t('sub')}</p>
        </div>
        {!open ? (
          <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
            {t('issue')}
          </button>
        ) : null}
      </div>

      {msg ? (
        <div className={`mt-3 rounded-lg border px-3 py-2 text-[13px] ${msg.ok ? 'border-[#cfe8db] bg-[#f1faf5] text-[#175c3d]' : 'border-[#f2c9cf] bg-[#fdf3f4] text-[#9a1f31]'}`}>{msg.text}</div>
      ) : null}

      {open ? (
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div>
            <label className={label}>{t('plan')}</label>
            <select className={input} value={f.plan} onChange={(e) => set('plan', e.target.value)}>
              {plans.map((p) => <option key={p} value={p}>{PLAN_TITLE[p]}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>{t('months')}</label>
            <select className={input} value={f.months} onChange={(e) => set('months', Number(e.target.value))}>
              {info.months.map((m) => <option key={m} value={m}>{t(`m${m}`, { pct: props.yearlyDiscountPct })}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>{t('company')}</label>
            <input className={input} value={f.name} maxLength={200} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div>
            <label className={label}>{t('country')}</label>
            <select className={input} value={f.country} onChange={(e) => set('country', e.target.value)}>
              <option value="" />
              {COUNTRIES.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}
              <option value="other">{t('otherCountry')}</option>
            </select>
            {f.country === 'other' ? (
              <input className={`${input} mt-2`} placeholder={t('countryCode')} value={f.other} maxLength={2} onChange={(e) => set('other', e.target.value)} />
            ) : null}
          </div>
          <div>
            <label className={label}>{isUa ? t('taxIdUa') : t('taxId')}</label>
            <input className={input} value={f.taxId} maxLength={40} onChange={(e) => set('taxId', e.target.value)} />
          </div>
          <div>
            <label className={label}>{t('vatId')}</label>
            <input className={input} value={f.vatId} maxLength={40} onChange={(e) => set('vatId', e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <label className={label}>{t('address')}</label>
            <input className={input} value={f.address} maxLength={300} onChange={(e) => set('address', e.target.value)} />
          </div>
          <div>
            <label className={label}>{t('email')}</label>
            <input className={input} type="email" value={f.email} maxLength={120} onChange={(e) => set('email', e.target.value)} />
          </div>
          {isUa ? (
            <div className="md:col-span-2 xl:col-span-3 text-[12.5px] text-[#888]">{t('uahOnly')}</div>
          ) : info.currencies.length > 1 ? (
            <div>
              <label className={label}>{t('currency')}</label>
              <select className={input} value={f.currency} onChange={(e) => set('currency', e.target.value)}>
                {info.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2 md:col-span-2 xl:col-span-3">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>
              {busy ? '…' : t('create')}
            </button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>
              {t('cancel')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
