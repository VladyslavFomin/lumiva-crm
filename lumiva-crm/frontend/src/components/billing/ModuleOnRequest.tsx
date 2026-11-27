/**
 * Закрытый модуль (2026-11-22). Не подключённый модуль виден в меню с пометкой «платно»; его страница — этот экран.
 *  - Платные модули с ценой из прайса (финмодель: бронирования, PMS, отзывы, соцсети, кабинеты клиентов) —
 *    цена и «Подключить» с показом доплаты до оплаты (POST /billing/items).
 *  - Остальное (хелпдеск, каналы продаж, туроператоры) — по-прежнему «Запросить подключение»
 *    (POST /module-requests → заявка в pl1 «Запросы» + Telegram).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { changeBillingItem, enableIncludedBillingItem, fetchBillingOverview, fetchPricing, previewBillingItem, requestModule, type PricingCatalog, type SubscriptionItemKey } from '../../api/client';
import { PageHero } from '../ui';

/** Ключи компонентов, которые без подключения закрыты (выключены у новых компаний или платные). */
export const ON_REQUEST_COMPONENTS = new Set<string>([
  'helpdesk',
  'client_accounts',
  'bookings',
  'hotels',
  'hotels_channels',
  'hotels_tour_operators',
  'hotels_reviews',
  'marketing_smm',
  'marketing_prospecting',
]);

const SENT_KEY = (k: string) => `lumiva-module-request:${k}`;

export function ModuleOnRequest({ componentKey }: { componentKey: string }) {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.moduleOnRequest.${key}`, o) as string;
  const name = k(`modules.${componentKey}.name`);
  const lang = (i18n.language || 'ru').slice(0, 2);

  const [pricing, setPricing] = useState<PricingCatalog | null>(null);
  useEffect(() => {
    fetchPricing(lang).then(setPricing).catch(() => setPricing(null));
  }, [lang]);
  const item = pricing?.items.find((it) => it.components.includes(componentKey)) || null;
  // тариф компании — модуль может уже входить в него (тогда не «платно», а «Включить»)
  const [plan, setPlan] = useState<string | null>(null);
  useEffect(() => {
    fetchBillingOverview().then((o) => setPlan(o.plan)).catch(() => setPlan(null));
  }, []);
  const included = !!item && !!plan && item.includedIn.includes(plan);
  const inc = lang === 'en'
    ? { badge: 'Included in your plan', sub: 'This module is already part of your plan — no extra charge.', how: 'Turn it on and it will appear in the menu.', btn: 'Turn on' }
    : lang === 'tr'
      ? { badge: 'Planınıza dahil', sub: 'Bu modül planınıza dahildir — ek ücret yok.', how: 'Açın, menüde görünecektir.', btn: 'Aç' }
      : lang === 'uk'
        ? { badge: 'Входить у ваш тариф', sub: 'Модуль уже входить у ваш тариф — доплачувати не потрібно.', how: 'Увімкніть його, і він з’явиться в меню.', btn: 'Увімкнути' }
        : { badge: 'Входит в ваш тариф', sub: 'Модуль уже входит в ваш тариф — доплачивать не нужно.', how: 'Включите его, и он появится в меню.', btn: 'Включить' };

  // ── платный модуль из прайса ──
  const [qty, setQty] = useState<number>(1);
  useEffect(() => {
    if (item?.unit === 'room') setQty(33);
  }, [item?.unit]);
  const [preview, setPreview] = useState<{ payNowEur: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unitWord = (u: string) =>
    lang === 'en' ? ({ user: 'user', room: 'room', object: 'property' } as Record<string, string>)[u] || ''
      : lang === 'tr' ? ({ user: 'kullanıcı', room: 'oda', object: 'tesis' } as Record<string, string>)[u] || ''
        : ({ user: 'польз.', room: 'номер', object: 'объект' } as Record<string, string>)[u] || '';
  const per = lang === 'en' ? '/ mo' : lang === 'tr' ? '/ ay' : '/ мес';
  const priceText = item
    ? `${item.monthEur} €${item.unit !== 'item' ? ` / ${unitWord(item.unit)}` : ''} ${per}${item.minMonthEur ? ` (min ${item.minMonthEur} €)` : ''}`
    : '';

  const doPreview = async () => {
    if (!item) return;
    setError(null);
    setBusy(true);
    try {
      const p = await previewBillingItem(item.key as SubscriptionItemKey, item.single ? 1 : qty);
      setPreview({ payNowEur: p.payNowEur });
    } catch (e: any) {
      setError(e?.message || k('error'));
    } finally {
      setBusy(false);
    }
  };

  const doConnect = async () => {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      const here = `${window.location.origin}${window.location.pathname}`;
      const r = await changeBillingItem({ key: item.key as SubscriptionItemKey, qty: item.single ? 1 : qty, successUrl: `${here}?addon_ok=1`, cancelUrl: `${here}?addon_cancel=1` });
      if (r.url) {
        window.location.href = r.url;
        return;
      }
      window.location.reload();
    } catch (e: any) {
      setError(e?.message || k('error'));
      setBusy(false);
    }
  };

  // ── модуль по запросу ──
  const [sent, setSent] = useState<boolean>(() => {
    try {
      return !!localStorage.getItem(SENT_KEY(componentKey));
    } catch {
      return false;
    }
  });
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestModule(componentKey);
      setSent(true);
      try {
        localStorage.setItem(SENT_KEY(componentKey), new Date().toISOString());
      } catch {
        /* приватный режим — просто не запомним */
      }
    } catch (e: any) {
      setError(e?.message || k('error'));
    } finally {
      setBusy(false);
    }
  };

  const doEnableIncluded = async () => {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      await enableIncludedBillingItem(item.key as SubscriptionItemKey);
      window.location.reload();
    } catch (e: any) {
      setError(e?.message || k('error'));
      setBusy(false);
    }
  };

  if (item && included) {
    return (
      <div className="space-y-4">
        <PageHero title={name} subtitle={inc.sub} />
        <div className="rounded-[14px] border border-[#e7e7e7] bg-white p-6">
          <div className="mb-3 inline-flex items-center gap-2 rounded-md border border-[#e7e7e7] bg-[#f5f5f5] px-2 py-1 text-xs font-medium text-[#555]">
            {inc.badge}
          </div>
          <p className="max-w-[720px] text-sm leading-6 text-[#555]">{k(`modules.${componentKey}.what`)}</p>
          <p className="mt-3 max-w-[720px] text-sm leading-6 text-[#888]">{inc.how}</p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doEnableIncluded()}>
              {inc.btn}
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-[#9a1f31]">{error}</p>}
        </div>
      </div>
    );
  }

  if (item) {
    return (
      <div className="space-y-4">
        <PageHero title={name} subtitle={k('subtitlePaid')} />
        <div className="rounded-[14px] border border-[#e7e7e7] bg-white p-6">
          <div className="mb-3 inline-flex items-center gap-2 rounded-md border border-[#f0d9a8] bg-[#fbf2dc] px-2 py-1 text-xs font-medium text-[#7a4a09]">
            {k('badgePaid')} · {priceText}
          </div>
          <p className="max-w-[720px] text-sm leading-6 text-[#555]">{k(`modules.${componentKey}.what`)}</p>
          <p className="mt-3 max-w-[720px] text-sm leading-6 text-[#888]">{k('howPaid', { price: priceText })}</p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!item.single ? (
              <label className="flex items-center gap-2 text-sm text-[#555]">
                {k('qtyLabel')}
                <input
                  type="number"
                  min={1}
                  max={item.maxQty}
                  value={qty}
                  onChange={(e) => {
                    setQty(Math.max(1, Math.min(item.maxQty, Math.round(Number(e.target.value) || 1))));
                    setPreview(null);
                  }}
                  className="w-24 rounded-lg border border-[#e7e7e7] px-2 py-1.5 text-sm"
                />
                <span className="text-[#888]">{unitWord(item.unit)}</span>
              </label>
            ) : null}
            {!preview ? (
              <button type="button" className="btn-primary" disabled={busy} onClick={() => void doPreview()}>
                {k('connect')}
              </button>
            ) : (
              <>
                <span className="text-sm text-[#555]">{preview.payNowEur > 0 ? k('payNow', { eur: preview.payNowEur }) : k('freeNow')}</span>
                <button type="button" className="btn-primary" disabled={busy} onClick={() => void doConnect()}>
                  {k('confirm')}
                </button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => setPreview(null)}>
                  {k('cancel')}
                </button>
              </>
            )}
            <a href="/settings?tab=billing" className="text-sm text-[#555] underline">
              {k('allPrices')}
            </a>
          </div>
          {error && <p className="mt-3 text-sm text-[#9a1f31]">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHero title={name} subtitle={k('subtitle')} />
      <div className="max-w-none rounded-[14px] border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-3 inline-flex items-center gap-2 rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
          {k('badgeLong')}
        </div>
        <p className="text-sm leading-6 text-slate-700">{k(`modules.${componentKey}.what`)}</p>
        <p className="mt-3 text-sm leading-6 text-slate-600">{k('how')}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {sent ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{k('sent')}</div>
          ) : (
            <button type="button" className="btn-primary" onClick={() => void send()} disabled={busy}>
              {busy ? k('sending') : k('request')}
            </button>
          )}
          {sent && (
            <button type="button" className="btn-secondary" onClick={() => void send()} disabled={busy}>
              {k('again')}
            </button>
          )}
        </div>
        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
      </div>
    </div>
  );
}
