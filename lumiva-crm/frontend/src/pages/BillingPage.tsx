import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  confirmCheckoutSession,
  confirmProviderCheckout,
  createCheckoutSession,
  createPortalSession,
  fetchBillingCatalog,
  fetchBillingProviderInfo,
  type BillingProviderInfo,
  fetchBillingPlanFeatures,
  fetchPricing,
  type BillingCatalogPlan,
  type PricingCatalog,
} from '../api/client';
import { SubscriptionPanel } from '../components/billing/SubscriptionPanel';

const YOOKASSA_PENDING_CHECKOUT_KEY = 'lumiva_pending_billing_checkout';
import { fetchCompanySettings } from '../api/settings';
import { getAccessToken, isBillingLocked, markBillingUnlocked } from '../auth/session';
import { setAppLanguage } from '../i18n';

type PlanCode = 'standard' | 'professional' | 'enterprise' | 'ultimate';
type BillingPeriod = 'month' | 'year';

const CUR_SIGN: Record<string, string> = { UAH: '₴', RUB: '₽', TRY: '₺' };

const PLAN_RANK: Record<PlanCode, number> = {
  standard: 1,
  professional: 2,
  enterprise: 3,
  ultimate: 4,
};

/** Зеркалит normalizeTenantPlan на бэке (backend/src/tenants/plan-entitlements.ts) — только для подсветки текущего плана в UI. */
function normalizePlanCode(raw?: string | null): PlanCode | null {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'free_locked' || v === 'locked' || v === 'free' || !v) return null;
  if (v === 'basic' || v === 'starter' || v === 'standard') return 'standard';
  if (v === 'pro' || v === 'professional') return 'professional';
  if (v === 'enterprise') return 'enterprise';
  if (v === 'ultimate') return 'ultimate';
  return 'standard';
}

const FEATURE_LABELS: Record<string, { ru: string; en: string; tr: string }> = {
  contacts_companies: { ru: 'Контакты и компании', en: 'Contacts & companies', tr: 'Kişiler ve şirketler' },
  leads: { ru: 'Лиды', en: 'Leads', tr: 'Potansiyel müşteriler' },
  projects: { ru: 'Проекты и канбан', en: 'Projects & kanban', tr: 'Projeler ve kanban' },
  sales: { ru: 'Продажи и воронка', en: 'Sales & pipeline', tr: 'Satış ve huni' },
  marketing: { ru: 'Маркетинг и кампании', en: 'Marketing & campaigns', tr: 'Pazarlama ve kampanyalar' },
  automation: { ru: 'Инструменты и автоматизации', en: 'Tools & automations', tr: 'Araçlar ve otomasyonlar' },
  custom_objects: { ru: 'Кастомные объекты', en: 'Custom objects', tr: 'Özel nesneler' },
  email: { ru: 'Email-рассылки', en: 'Email', tr: 'E-posta' },
  sms: { ru: 'SMS', en: 'SMS', tr: 'SMS' },
  deduplication: { ru: 'Дедупликация', en: 'Deduplication', tr: 'Yinelenen kayıt temizliği' },
  telegram: { ru: 'Telegram', en: 'Telegram', tr: 'Telegram' },
  chat: { ru: 'Онлайн-чат', en: 'Live chat', tr: 'Canlı sohbet' },
  client_accounts: { ru: 'Счета клиентов', en: 'Client accounts', tr: 'Müşteri hesapları' },
};

const DEFAULT_PLANS: BillingCatalogPlan[] = [];

export const BillingPage: React.FC<{
  embedded?: boolean;
  currentPlan?: string | null;
  trialEndsAt?: string | null;
}> = ({ embedded = false, currentPlan, trialEndsAt }) => {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [plans, setPlans] = React.useState<BillingCatalogPlan[]>(DEFAULT_PLANS);
  const [period, setPeriod] = React.useState<BillingPeriod>(
    params.get('period') === 'year' ? 'year' : 'month',
  );
  const [loadingPlan, setLoadingPlan] = React.useState<PlanCode | null>(null);
  const [portalLoading, setPortalLoading] = React.useState(false);
  const [providerInfo, setProviderInfo] = React.useState<BillingProviderInfo | null>(null);
  React.useEffect(() => {
    fetchBillingProviderInfo().then(setProviderInfo).catch(() => setProviderInfo(null));
  }, []);
  const [ownPlan, setOwnPlan] = React.useState<string | null | undefined>(currentPlan);
  const [ownTrialEndsAt, setOwnTrialEndsAt] = React.useState<string | null | undefined>(trialEndsAt);
  const [featureUnlocks, setFeatureUnlocks] = React.useState<Record<PlanCode, string[]> | null>(null);
  const [status, setStatus] = React.useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const resolvedPlan = normalizePlanCode(currentPlan !== undefined ? currentPlan : ownPlan);
  const resolvedTrialEndsAt = trialEndsAt !== undefined ? trialEndsAt : ownTrialEndsAt;
  const isTrialActive = !!resolvedTrialEndsAt && new Date(resolvedTrialEndsAt).getTime() > Date.now();
  const isTrialExpired = !!resolvedTrialEndsAt && !isTrialActive;
  const locked = isBillingLocked();
  const sessionId = params.get('session_id');
  const cancelled = params.get('cancelled');
  const providerParam = params.get('provider');
  const providerStatus = params.get('status');
  const renew = params.get('renew') === '1';
  const preferredPlan = params.get('plan') as PlanCode | null;
  const isPreferredPlan =
    preferredPlan === 'standard' ||
    preferredPlan === 'professional' ||
    preferredPlan === 'enterprise' ||
    preferredPlan === 'ultimate';
  const lang = (i18n.language || 'ru').slice(0, 2) as 'ru' | 'en' | 'tr';

  const text =
    lang === 'en'
      ? {
          title: isTrialExpired
            ? 'Your free trial has ended'
            : renew
              ? 'Renew your plan and keep access to CRM'
              : 'Activate a plan and unlock full CRM',
          subtitle: isTrialExpired
            ? 'Your 14-day Enterprise trial has ended. Choose a plan (you can keep Enterprise) to continue — CRM access is limited until you activate one.'
            : renew
              ? 'Your access period has ended. Select period and renew without re-registration.'
              : isTrialActive ? 'Choose a plan and pay. The paid period starts when your trial ends.' : 'Your account is currently in limited mode. Choose a plan and pay.',
          month: 'Monthly',
          year: 'Yearly (discount)',
          planLabel: 'Plan',
          perUserMonth: '/month',
          perUserYear: '/year',
          usersIncluded: '{n} users included · +€{x}/mo per extra user',
          onRequest: 'On request',
          onRequestFrom: 'from €{n}/mo, priced for your project',
          contactUs: 'Contact us',
          approxCharge: '≈ {amount} at today\'s rate — charged in {cur}',
          yearlyNote: 'Year payment: 12 months · discount',
          choose: 'Choose',
          chooseYear: 'Choose yearly',
          renewMonth: 'Renew monthly',
          renewYear: 'Renew yearly',
          loading: 'Processing...',
          home: 'Main page',
          pricing: 'Pricing',
          login: 'Login',
          footer: 'Lumiva CRM billing and renewals',
          recommended: 'Recommended',
          currentPlanBadge: 'Your current plan',
          keepPlan: 'Keep this plan',
          upgradeTo: 'Upgrade',
          downgradeTo: 'Switch to this plan',
          paymentMethods: 'Payment methods',
          paymentMethodsHint: 'View, update or remove cards and see your billing history.',
          paymentMethodsLoading: 'Opening…',
          portalError: 'Could not open the payment methods page. Please try again in a moment.',
        }
      : lang === 'tr'
        ? {
            title: isTrialExpired
              ? 'Deneme süreniz sona erdi'
              : renew
                ? 'Planinizi uzatın ve CRM erişimini koruyun'
                : 'Planı etkinleştirin ve CRM tam erişimi açın',
            subtitle: isTrialExpired
              ? '14 günlük Enterprise deneme süreniz sona erdi. Devam etmek için bir plan seçin (Enterprise\'ı koruyabilirsiniz) — plan etkinleştirilene kadar CRM erişimi sınırlıdır.'
              : renew
                ? 'Erişim süreniz sona erdi. Dönemi seçin ve yeniden kayıt olmadan uzatın.'
                : isTrialActive ? 'Plan seçin ve ödeyin. Ücretli dönem deneme süresi bittiğinde başlar.' : 'Hesabınız şu anda sınırlı modda. Plan seçin ve ödeyin.',
            month: 'Aylık',
            year: 'Yıllık (indirimli)',
            planLabel: 'Plan',
            perUserMonth: '/ay',
            perUserYear: '/yıl',
            usersIncluded: '{n} kullanıcı dahil · ek kullanıcı başına +€{x}/ay',
            onRequest: 'Talep üzerine',
            onRequestFrom: '€{n}/ay’dan başlayan, projenize göre fiyat',
            contactUs: 'Bize ulaşın',
            approxCharge: '≈ {amount} bugünkü kurla — {cur} olarak tahsil edilir',
            yearlyNote: 'Yıllık ödeme: 12 ay · indirim',
            choose: 'Seç',
            chooseYear: 'Yıllık seç',
            renewMonth: 'Aylık uzat',
            renewYear: 'Yıllık uzat',
            loading: 'Yönlendiriliyor...',
            home: 'Ana sayfa',
            pricing: 'Fiyatlar',
            login: 'Giriş',
            footer: 'Lumiva CRM faturalandırma ve yenilemeler',
            recommended: 'Önerilen',
            currentPlanBadge: 'Mevcut planınız',
            keepPlan: 'Bu planı koru',
            upgradeTo: 'Yükselt',
            downgradeTo: 'Bu plana geç',
            paymentMethods: 'Ödeme yöntemleri',
            paymentMethodsHint: 'Kartlarınızı görüntüleyin, güncelleyin veya kaldırın, fatura geçmişinizi görün.',
            paymentMethodsLoading: 'Açılıyor…',
            portalError: 'Ödeme yöntemleri sayfası açılamadı. Lütfen birazdan tekrar deneyin.',
          }
        : {
            title: isTrialExpired
              ? 'Пробный период закончился'
              : renew
                ? 'Продлите тариф и продолжайте работу в CRM'
                : 'Активируйте тариф и получите полный доступ к CRM',
            subtitle: isTrialExpired
              ? 'Ваш 14-дневный пробный период Enterprise завершён. Выберите тариф (можно оставить Enterprise), чтобы продолжить работу — доступ к CRM ограничен до активации тарифа.'
              : renew
                ? 'Срок доступа завершился. Выберите период и продлите подписку без повторной регистрации.'
                : isTrialActive ? 'Выберите план и оплатите. Оплаченный период начнётся после окончания пробного.' : 'Сейчас аккаунт в ограниченном режиме. Выберите план и оплатите.',
            month: 'На месяц',
            year: 'На год (со скидкой)',
            planLabel: 'Тариф',
            perUserMonth: '/месяц',
            perUserYear: '/год',
            usersIncluded: '{n} польз. включено · +€{x}/мес за каждого сверх',
            onRequest: 'По запросу',
            onRequestFrom: 'от €{n}/мес, цена под проект',
            contactUs: 'Связаться',
            approxCharge: '≈ {amount} по курсу на сегодня — списание в {cur}',
            yearlyNote: 'Годовой платеж: 12 месяцев · скидка',
            choose: 'Выбрать',
            chooseYear: 'Выбрать на год',
            renewMonth: 'Продлить на месяц',
            renewYear: 'Продлить на год',
            loading: 'Переходим...',
            home: 'Главная',
            pricing: 'Тарифы',
            login: 'Вход',
            footer: 'Lumiva CRM · биллинг и продления',
            recommended: 'Рекомендуем',
            currentPlanBadge: 'Ваш текущий план',
            keepPlan: 'Оставить этот план',
            upgradeTo: 'Улучшить',
            downgradeTo: 'Перейти на этот план',
            paymentMethods: 'Способы оплаты',
            paymentMethodsHint: 'Посмотреть, поменять или удалить карты, история платежей.',
            paymentMethodsLoading: 'Открываем…',
            portalError: 'Не удалось открыть страницу способов оплаты. Попробуйте ещё раз чуть позже.',
          };

  const getLocalizedPlanContent = (plan: BillingCatalogPlan) => {
    if (lang === 'ru') {
      return {
        subtitle: plan.subtitle,
        description: plan.description,
        features: plan.features,
      };
    }
    const locale = plan.i18n?.[lang];
    return {
      subtitle: locale?.subtitle?.trim() || plan.subtitle,
      description: locale?.description?.trim() || plan.description,
      features: Array.isArray(locale?.features) && locale.features.length ? locale.features : plan.features,
    };
          };

  const planGridClass = embedded
    ? 'grid grid-flow-col auto-cols-[88%] gap-3 overflow-x-auto px-0.5 pb-2.5 pt-0.5 snap-x snap-mandatory md:grid-flow-row md:auto-cols-auto md:grid-cols-4'
    : 'grid gap-4 md:grid-cols-2 xl:grid-cols-4';

  const [pricing, setPricing] = React.useState<PricingCatalog | null>(null);
  React.useEffect(() => {
    fetchPricing(lang).then(setPricing).catch(() => setPricing(null));
  }, [lang]);
  /** Цена тарифа за месяц/год — из прайса (pl1 → «Цены»), не из текста карточки. */
  const planPrice = (code: string) => pricing?.plans.find((p) => p.code === code) || null;
  const yearlyPct = pricing?.yearlyDiscountPct ?? 15;
  const periodEur = (code: string) => {
    const m = planPrice(code)?.monthEur ?? 0;
    return period === 'year' ? Math.round(m * 12 * (1 - yearlyPct / 100) * 100) / 100 : m;
  };

  React.useEffect(() => {
    fetchBillingCatalog()
      .then((list) => {
        if (Array.isArray(list) && list.length) {
          setPlans(list as BillingCatalogPlan[]);
        }
      })
      .catch(() => {
        // use defaults when backend catalog unavailable
      });
  }, []);

  React.useEffect(() => {
    fetchBillingPlanFeatures()
      .then(setFeatureUnlocks)
      .catch(() => {
        // структурные буллеты — не критично, просто не покажем
      });
  }, []);

  React.useEffect(() => {
    if (currentPlan !== undefined) return; // передано снаружи — не подтягиваем сами
    if (!getAccessToken()) return;
    fetchCompanySettings({ skipUnauthorizedRedirect: true })
      .then((data) => {
        setOwnPlan(data.plan);
        setOwnTrialEndsAt(data.trialEndsAt ?? null);
      })
      .catch(() => {
        // неавторизован / не удалось — просто не подсвечиваем текущий план
      });
  }, [currentPlan]);

  React.useEffect(() => {
    if (cancelled === '1') {
      setStatus({
        type: 'info',
        text: 'Оплата была отменена. Вы вернулись на страницу тарифов, можете выбрать план снова.',
      });
    }
  }, [cancelled]);

  React.useEffect(() => {
    if (!sessionId) return;
    confirmCheckoutSession(sessionId)
      .then((res) => {
        if (!res.ok) {
          setStatus({
            type: 'error',
            text: 'Платеж не подтвержден. Проверьте оплату и попробуйте еще раз.',
          });
          return;
        }
        markBillingUnlocked();
        setStatus({ type: 'success', text: 'Оплата подтверждена, тариф активирован.' });
        setTimeout(() => navigate('/dashboard', { replace: true }), 800);
      })
      .catch((e) =>
        setStatus({
          type: 'error',
          text: e?.message || 'Не удалось подтвердить оплату. Вы можете повторить попытку.',
        }),
      );
  }, [sessionId, navigate]);

  React.useEffect(() => {
    if (providerParam !== 'iyzico' && providerParam !== 'wayforpay' && providerParam !== 'paddle' && providerParam !== 'mono') return;
    // iyzico / WayForPay / Paddle уже подтвердили и активировали покупку на сервере до редиректа
    // сюда — здесь только показываем результат, никакого дополнительного API-вызова не требуется.
    if (params.get('addon_ok') || params.get('addon_cancel')) {
      // возврат с покупки допа (AI-кредиты / хранилище), а не тарифа — тариф не трогаем
      setStatus(
        providerStatus === 'paid'
          ? { type: 'success', text: 'Оплата подтверждена, пакет начислен.' }
          : { type: 'error', text: 'Платеж не подтвержден. Проверьте оплату и попробуйте еще раз.' },
      );
      return;
    }
    if (providerStatus === 'pending') {
      setStatus({ type: 'info', text: 'Платёж обрабатывается — тариф активируется автоматически в течение пары минут.' });
      return;
    }
    if (providerStatus === 'paid') {
      markBillingUnlocked();
      setStatus({ type: 'success', text: 'Оплата подтверждена, тариф активирован.' });
      setTimeout(() => navigate('/dashboard', { replace: true }), 800);
    } else {
      setStatus({
        type: 'error',
        text: 'Платеж не подтвержден. Проверьте оплату и попробуйте еще раз.',
      });
    }
  }, [providerParam, providerStatus, navigate]);

  React.useEffect(() => {
    if (providerParam !== 'yookassa') return;
    let ref: string | null = null;
    try {
      const raw = window.sessionStorage.getItem(YOOKASSA_PENDING_CHECKOUT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.provider === 'yookassa' && parsed?.ref) ref = parsed.ref;
      }
    } catch {
      // sessionStorage недоступен (приватный режим и т.п.) — ref останется null
    }
    if (!ref) {
      setStatus({
        type: 'error',
        text: 'Не удалось автоматически подтвердить оплату (например, если вы вернулись в другой вкладке). Если оплата прошла, обновите страницу через минуту — тариф активируется по вебхуку, либо обратитесь в поддержку.',
      });
      return;
    }
    confirmProviderCheckout({ provider: 'yookassa', ref })
      .then((res) => {
        window.sessionStorage.removeItem(YOOKASSA_PENDING_CHECKOUT_KEY);
        if (!res.ok) {
          setStatus({
            type: 'error',
            text: 'Платеж не подтвержден. Проверьте оплату и попробуйте еще раз.',
          });
          return;
        }
        markBillingUnlocked();
        setStatus({ type: 'success', text: 'Оплата подтверждена, тариф активирован.' });
        setTimeout(() => navigate('/dashboard', { replace: true }), 800);
      })
      .catch((e) =>
        setStatus({
          type: 'error',
          text: e?.message || 'Не удалось подтвердить оплату. Вы можете повторить попытку.',
        }),
      );
  }, [providerParam, navigate]);

  const startCheckout = async (plan: PlanCode) => {
    try {
      setLoadingPlan(plan);
      setStatus(null);
      const origin = window.location.origin;
      const returnBasePath = embedded ? '/dashboard' : '/billing';
      const data = await createCheckoutSession({
        plan,
        period,
        successUrl: `${origin}${returnBasePath}?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${origin}${returnBasePath}?cancelled=1${renew ? '&renew=1' : ''}`,
      });
      if (!data.url) {
        throw new Error('Checkout URL is empty');
      }
      if (data.provider === 'yookassa' && data.ref) {
        try {
          window.sessionStorage.setItem(
            YOOKASSA_PENDING_CHECKOUT_KEY,
            JSON.stringify({ provider: 'yookassa', ref: data.ref }),
          );
        } catch {
          // sessionStorage недоступен — confirm-эффект просто попросит подождать вебхук
        }
      }
      window.location.href = data.url;
    } catch (e: any) {
      setStatus({
        type: 'error',
        text: e?.message || 'Не удалось создать платежную сессию. Попробуйте еще раз позже.',
      });
      setLoadingPlan(null);
    }
  };

  const openPaymentMethods = async () => {
    try {
      setPortalLoading(true);
      setStatus(null);
      const data = await createPortalSession({ returnUrl: window.location.href });
      if (!data.url) {
        throw new Error('Stripe portal URL is empty');
      }
      window.location.href = data.url;
    } catch (e: any) {
      setStatus({ type: 'error', text: e?.message || text.portalError });
      setPortalLoading(false);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'relative rounded-[24px] border border-slate-200/80 bg-white/90 p-4 shadow-[0_22px_65px_rgba(15,23,42,0.22)] backdrop-blur-xl md:p-6'
          : 'relative min-h-screen overflow-hidden bg-[radial-gradient(circle_at_20%_0%,rgba(14,165,233,0.12),transparent_36%),radial-gradient(circle_at_80%_100%,rgba(99,102,241,0.12),transparent_34%),linear-gradient(to_bottom,#f8fafc,#f1f5f9)] px-[20px] py-1.5'
      }
    >
      <div className="pointer-events-none absolute -left-28 top-24 h-64 w-64 rounded-full bg-cyan-300/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-28 bottom-16 h-72 w-72 rounded-full bg-indigo-300/25 blur-3xl" />

      <div className="mx-auto w-full max-w-none space-y-4">
        {!embedded ? (
          <header className="rounded-2xl border border-slate-200/80 bg-white/90 px-[20px] py-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <a href="/" className="text-sm font-semibold text-slate-900">
                Lumiva CRM
              </a>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={lang}
                  onChange={(e) => setAppLanguage(e.target.value as 'ru' | 'en' | 'tr')}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="ru">RU</option>
                  <option value="en">EN</option>
                  <option value="tr">TR</option>
                </select>
                <a href="/" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  {text.home}
                </a>
                <a href="/pricing" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  {text.pricing}
                </a>
                <a
                  href="/login"
                  className="rounded-lg !border !border-slate-900 !bg-slate-900 px-3 py-1.5 text-xs font-semibold !text-white hover:!bg-slate-800"
                  style={{ color: '#fff', backgroundColor: '#0f172a' }}
                >
                  {text.login}
                </a>
              </div>
            </div>
          </header>
        ) : null}

        <div className="rounded-3xl border border-slate-200/80 bg-white/80 px-[20px] py-4 md:py-5 shadow-[0_16px_45px_rgba(15,23,42,0.08)] backdrop-blur-xl">
          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Активация тарифа</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900 md:text-[2rem]">
            {text.title}
          </h1>
          <p className={`mt-2 text-slate-600 ${embedded ? 'text-base leading-relaxed' : 'text-sm'}`}>{text.subtitle}</p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setPeriod('month')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  period === 'month' ? '!bg-slate-900 !text-white' : '!bg-transparent !text-slate-600'
                }`}
              >
                {text.month}
              </button>
              <button
                type="button"
                onClick={() => setPeriod('year')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  period === 'year' ? '!bg-indigo-600 !text-white' : '!bg-transparent !text-slate-600'
                }`}
              >
                {text.year}
              </button>
            </div>
            {resolvedPlan && providerInfo?.hasCardPortal ? (
              <button
                type="button"
                onClick={openPaymentMethods}
                disabled={portalLoading}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-900 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {portalLoading ? text.paymentMethodsLoading : `💳 ${text.paymentMethods}`}
              </button>
            ) : null}
          </div>
          {resolvedPlan && providerInfo?.hasCardPortal ? <p className="mt-2 text-xs text-slate-500">{text.paymentMethodsHint}</p> : null}
        </div>

        {status ? (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm ${
              status.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : status.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-sky-200 bg-sky-50 text-sky-800'
            }`}
          >
            {status.text}
          </div>
        ) : null}

        {getAccessToken() && !locked && resolvedPlan ? <SubscriptionPanel /> : null}

        <div className={planGridClass}>
          {plans.map((plan) => {
            const localized = getLocalizedPlanContent(plan);
            const isCurrent = resolvedPlan === plan.code;
            const isUpgrade = resolvedPlan != null && PLAN_RANK[plan.code as PlanCode] > PLAN_RANK[resolvedPlan];
            const isDowngrade = resolvedPlan != null && PLAN_RANK[plan.code as PlanCode] < PLAN_RANK[resolvedPlan];
            const unlockLabels = (featureUnlocks?.[plan.code as PlanCode] || [])
              .map((key) => FEATURE_LABELS[key]?.[lang])
              .filter(Boolean);
            return (
            <article
              key={plan.code}
              className={`group relative flex h-full flex-col overflow-hidden border bg-white/90 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 ${
                embedded
                  ? 'w-full min-w-0 snap-start rounded-2xl p-4 shadow-[0_10px_24px_rgba(15,23,42,0.09)] hover:shadow-[0_16px_30px_rgba(15,23,42,0.14)]'
                  : 'rounded-3xl p-4 shadow-[0_16px_40px_rgba(15,23,42,0.08)] hover:shadow-[0_26px_55px_rgba(15,23,42,0.18)]'
              } ${
                isCurrent
                  ? 'border-emerald-400/90 ring-2 ring-emerald-200'
                  : isPreferredPlan && preferredPlan === plan.code
                  ? 'border-cyan-400/90 ring-2 ring-cyan-200'
                  : plan.code === 'enterprise'
                  ? 'border-indigo-300/80 ring-1 ring-indigo-200'
                  : 'border-slate-200/80'
              }`}
            >
              <div
                className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl transition-opacity duration-300 ${
                  plan.code === 'enterprise'
                    ? 'bg-indigo-400/30 opacity-100'
                    : 'bg-cyan-300/20 opacity-0 group-hover:opacity-100'
                }`}
              />
              {isCurrent ? (
                <div className={`absolute rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-700 ${embedded ? 'right-2 top-2' : 'right-4 top-4'}`}>
                  {text.currentPlanBadge}
                </div>
              ) : plan.code === 'enterprise' ? (
                <div className={`absolute rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700 ${embedded ? 'right-2 top-2' : 'right-4 top-4'}`}>
                  {text.recommended}
                </div>
              ) : null}

              <div className={`uppercase tracking-[0.16em] text-slate-400 ${embedded ? 'text-[11px]' : 'text-xs'}`}>{text.planLabel}</div>
              <div className={`mt-1 font-semibold text-slate-900 ${embedded ? 'text-xl' : 'text-xl'}`}>{plan.title}</div>
              <div className={`mt-1 font-medium text-slate-500 ${embedded ? 'text-xs leading-relaxed' : 'text-xs'}`}>{localized.subtitle}</div>
              <div className={`font-semibold leading-none text-slate-900 ${embedded ? 'mt-2 text-[2rem]' : 'mt-3 text-[2rem]'}`}>
                {planPrice(plan.code)?.onRequest && !isCurrent
                  ? text.onRequest
                  : `€${periodEur(plan.code).toLocaleString()}`}
              </div>
              <div className={`${embedded ? 'text-[11px]' : 'text-xs'} text-slate-500`}>
                {period === 'year' ? text.perUserYear : text.perUserMonth}
              </div>
              <div className={`${embedded ? 'text-[11px]' : 'text-xs'} text-slate-500`}>
                {planPrice(plan.code)?.onRequest && !isCurrent
                  ? text.onRequestFrom.replace('{n}', String(planPrice(plan.code)?.monthEur ?? ''))
                  : text.usersIncluded
                      .replace('{n}', String(planPrice(plan.code)?.includedUsers ?? ''))
                      .replace('{x}', String(planPrice(plan.code)?.extraUserMonthEur ?? ''))}
              </div>
              {providerInfo && providerInfo.chargeCurrency !== 'EUR' && providerInfo.eurRate ? (
                <div className={`mt-1 ${embedded ? 'text-[11px]' : 'text-xs'} text-slate-500`}>
                  {text.approxCharge
                    .replace(
                      '{amount}',
                      `${Math.ceil(periodEur(plan.code) * providerInfo.eurRate).toLocaleString()} ${CUR_SIGN[providerInfo.chargeCurrency] || providerInfo.chargeCurrency}`,
                    )
                    .replace('{cur}', providerInfo.chargeCurrency)}
                </div>
              ) : null}
              {period === 'year' ? (
                <div className={`mt-1 text-indigo-700 ${embedded ? 'text-[11px]' : 'text-xs'}`}>
                  {text.yearlyNote} {yearlyPct}%
                </div>
              ) : null}
              {!embedded ? (
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{localized.description}</p>
              ) : null}
              <ul className={`mt-3 text-slate-700 ${embedded ? 'space-y-1.5 text-xs leading-relaxed' : 'space-y-2 text-sm'}`}>
                {(embedded ? localized.features.slice(0, 8) : localized.features).map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <span
                      className={`mt-1 h-1.5 w-1.5 rounded-full ${plan.code === 'enterprise' ? 'bg-indigo-600' : 'bg-slate-900'}`}
                    />
                    <span>{feature}</span>
                  </li>
                ))}
                {unlockLabels.map((label) => (
                  <li key={`unlock-${label}`} className="flex items-start gap-2 font-semibold text-emerald-700">
                    <span className="mt-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>+ {label}</span>
                  </li>
                ))}
              </ul>
              {planPrice(plan.code)?.onRequest && !isCurrent ? (
                <a
                  href="/contact"
                  className={`mt-8 block w-full rounded-xl border border-slate-900 bg-white text-center font-semibold text-slate-900 ${embedded ? 'px-4 py-2.5 text-sm' : 'px-4 py-3 text-sm'}`}
                >
                  {text.contactUs}
                </a>
              ) : isCurrent && !isTrialActive && !locked ? (
                <div
                  className={`mt-8 w-full rounded-xl border border-emerald-200 bg-emerald-50 text-center font-semibold text-emerald-700 ${
                    embedded ? 'px-4 py-2.5 text-sm' : 'px-4 py-3 text-sm'
                  }`}
                >
                  {text.currentPlanBadge}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={loadingPlan === plan.code}
                  onClick={() => startCheckout(plan.code)}
                  className={`w-full rounded-xl border font-semibold transition-all duration-300 disabled:cursor-not-allowed ${
                    embedded ? 'px-4 py-2.5 text-sm' : 'px-4 py-3 text-sm'
                  } ${
                    plan.code === 'enterprise'
                      ? 'mt-8 !border-indigo-500 !bg-indigo-600 !text-white shadow-[0_12px_25px_rgba(79,70,229,0.35)] hover:!bg-indigo-500 disabled:!border-indigo-500 disabled:!bg-indigo-500 disabled:!text-white'
                      : 'mt-8 !border-slate-900 !bg-slate-900 !text-white shadow-[0_8px_20px_rgba(15,23,42,0.28)] hover:!bg-slate-800 disabled:!border-slate-700 disabled:!bg-slate-700 disabled:!text-white'
                  }`}
                >
                  {loadingPlan === plan.code
                    ? text.loading
                    : isCurrent
                      ? text.keepPlan
                      : isUpgrade
                      ? text.upgradeTo
                      : isDowngrade
                        ? text.downgradeTo
                        : renew
                          ? period === 'year'
                            ? text.renewYear
                            : text.renewMonth
                          : period === 'year'
                            ? text.chooseYear
                            : text.choose}
                </button>
              )}
            </article>
            );
          })}
        </div>

        {!embedded ? (
          <footer className="rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 text-xs text-slate-500 shadow-[0_8px_24px_rgba(15,23,42,0.05)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{text.footer}</span>
              <a href="mailto:info@lumiva.agency" className="font-semibold text-slate-700">
                info@lumiva.agency
              </a>
            </div>
          </footer>
        ) : null}
      </div>
    </div>
  );
};
