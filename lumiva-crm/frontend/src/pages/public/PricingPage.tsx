import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { PublicHeader } from '../../components/public/PublicHeader';
import { PublicFooter } from '../../components/public/PublicFooter';
import { fetchPricing, type PricingCatalog } from '../../api/client';

/* ─── Icons ─── */
const CheckIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 13l4 4L19 7" />
  </svg>
);
const ArrowIcon = () => (
  <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 8l4 4m0 0l-4 4m4-4H3" />
  </svg>
);

/* ─── Translations ─── */
const T = {
  uk: {
    kicker: 'ТАРИФИ · ОНОВЛЕНО ЛИСТОПАД 2026',
    title1: 'Платіть за команду,',
    title2: 'а не за функції.',
    sub: 'Почніть із 14 днів Enterprise безкоштовно — без картки, до 5 користувачів. Далі оберіть тариф: вони відрізняються модулями, обсягом сховища та рівнем підтримки.',
    monthly: 'Щомісяця',
    yearly: 'Щороку',
    save: '−15%',
    perMonth: '/ міс',
    perMonthYearly: '/ міс, при річній',
    onRequest: 'За запитом',
    tryFree: '14 днів безкоштовно',
    startFree: 'Почати безкоштовно',
    contactUs: 'Зв\'язатися',
    calcTitle: 'Порахуйте вартість для вашої команди.',
    calcSub: 'Вкажіть кількість користувачів — побачите відповідний тариф і підсумкову суму.',
    calcKicker: 'КАЛЬКУЛЯТОР',
    calcUsers: 'Активних користувачів',
    calcLeads: 'Лідів на місяць',
    calcAddons: 'ДОДАТКОВО',
    calcTotal: 'НА МІСЯЦЬ',
    calcYearly: 'при річній оплаті',
    calcMonthly: 'щомісяця',
    calcApply: 'Оформити',
    calcTalk: 'Обговорити з менеджером',
    calcBaseCost: 'Базова вартість',
    calcExtraUsers: 'Дод. користувачі',
    calcExtraLeads: 'Понад ліміт лідів',
    calcExtraModules: 'Дод. модулі',
    cmpKicker: 'ПОРІВНЯННЯ',
    cmpTitle: 'Усе в одній таблиці.',
    cmpSub: 'Що входить у кожен тариф — без дрібного шрифту.',
    faqKicker: 'ПИТАННЯ',
    faqTitle: 'Часті питання.',
    faqSub: 'Якщо чогось бракує — ',
    faqLink: 'повний FAQ',
    faqOr: ' або напишіть нам.',
    ctaKicker: 'ГОТОВІ СПРОБУВАТИ?',
    ctaTitle: '14 днів на Enterprise. Без картки.',
    ctaCreate: 'Створити акаунт',
    ctaDemo: 'Демо',
    fromYear: 'від €151/рік',
    currency: '€',
    planAddons: [
      { k: 'ai_employee', l: 'ШІ-співробітник (ще один)', p: '+€79/міс · 500 діалогів' },
      { k: 'ai_copilot', l: 'ШІ-асистент для всієї команди', p: '+€6/корист./міс · в Enterprise включено' },
      { k: 'bookings', l: 'Бронювання / онлайн-запис', p: '+€49/міс' },
      { k: 'smm', l: 'Соцмережі: контент-план і публікації', p: '+€29/міс' },
      { k: 'client_accounts', l: 'Рахунки клієнтів', p: '+€29/міс · в Enterprise включено' },
      { k: 'calls', l: 'IP-телефонія та дзвінки', p: '+€14/міс · потрібен власний акаунт Twilio' },
    ],
  },
  ru: {
    kicker: 'ТАРИФЫ · ОБНОВЛЕНО НОЯБРЬ 2026',
    title1: 'Платите за команду,',
    title2: 'а не за функции.',
    sub: 'Начните с 14 дней Enterprise бесплатно — без карты, до 5 пользователей. Дальше выберите тариф: они различаются модулями, объёмом хранилища и уровнем поддержки.',
    monthly: 'Ежемесячно',
    yearly: 'Ежегодно',
    save: '−15%',
    perMonth: '/ мес',
    perMonthYearly: '/ мес, при годовой',
    onRequest: 'По запросу',
    tryFree: '14 дней бесплатно',
    startFree: 'Начать бесплатно',
    contactUs: 'Связаться',
    calcTitle: 'Посчитайте стоимость для вашей команды.',
    calcSub: 'Укажите число пользователей — увидите подходящий тариф и итоговую сумму.',
    calcKicker: 'КАЛЬКУЛЯТОР',
    calcUsers: 'Активных пользователей',
    calcLeads: 'Лидов в месяц',
    calcAddons: 'ДОПОЛНИТЕЛЬНО',
    calcTotal: 'В МЕСЯЦ',
    calcYearly: 'при годовой оплате',
    calcMonthly: 'ежемесячно',
    calcApply: 'Оформить',
    calcTalk: 'Обсудить с менеджером',
    calcBaseCost: 'Базовая стоимость',
    calcExtraUsers: 'Доп. пользователи',
    calcExtraLeads: 'Сверх лимита лидов',
    calcExtraModules: 'Доп. модули',
    cmpKicker: 'СРАВНЕНИЕ',
    cmpTitle: 'Всё в одной таблице.',
    cmpSub: 'Что входит в каждый тариф — без мелкого шрифта.',
    faqKicker: 'ВОПРОСЫ',
    faqTitle: 'Частые вопросы.',
    faqSub: 'Если чего-то не хватает — ',
    faqLink: 'полный FAQ',
    faqOr: ' или напишите нам.',
    ctaKicker: 'ГОТОВЫ ПОПРОБОВАТЬ?',
    ctaTitle: '14 дней на Enterprise. Без карты.',
    ctaCreate: 'Создать аккаунт',
    ctaDemo: 'Демо',
    fromYear: 'от €151/год',
    currency: '€',
    planAddons: [
      { k: 'ai_employee', l: 'ИИ-сотрудник (ещё один)', p: '+€79/мес · 500 диалогов' },
      { k: 'ai_copilot', l: 'ИИ-ассистент для всей команды', p: '+€6/польз./мес · в Enterprise включён' },
      { k: 'bookings', l: 'Бронирование / онлайн-запись', p: '+€49/мес' },
      { k: 'smm', l: 'Соцсети: контент-план и публикации', p: '+€29/мес' },
      { k: 'client_accounts', l: 'Счета клиентов', p: '+€29/мес · в Enterprise включены' },
      { k: 'calls', l: 'IP-телефония и звонки', p: '+€14/мес · нужен свой аккаунт Twilio' },
    ],
  },
  en: {
    kicker: 'PRICING · UPDATED NOVEMBER 2026',
    title1: 'Pay for your team,',
    title2: 'not for features.',
    sub: 'Start with 14 days of Enterprise for free — no card required, up to 5 users. Then pick a plan: they differ by modules, storage and support level.',
    monthly: 'Monthly',
    yearly: 'Yearly',
    save: '−15%',
    perMonth: '/ mo',
    perMonthYearly: '/ mo, billed yearly',
    onRequest: 'On request',
    tryFree: '14 days free',
    startFree: 'Start free',
    contactUs: 'Contact us',
    calcTitle: 'Estimate the cost for your team.',
    calcSub: 'Set the number of users — see the matching plan and the total.',
    calcKicker: 'CALCULATOR',
    calcUsers: 'Active users',
    calcLeads: 'Leads per month',
    calcAddons: 'ADD-ONS',
    calcTotal: 'PER MONTH',
    calcYearly: 'billed yearly',
    calcMonthly: 'billed monthly',
    calcApply: 'Get started',
    calcTalk: 'Talk to sales',
    calcBaseCost: 'Base plan',
    calcExtraUsers: 'Extra users',
    calcExtraLeads: 'Leads overage',
    calcExtraModules: 'Add-ons',
    cmpKicker: 'COMPARISON',
    cmpTitle: 'Everything in one table.',
    cmpSub: 'What each plan includes — no small print.',
    faqKicker: 'FAQ',
    faqTitle: 'Common questions.',
    faqSub: "If something's missing — ",
    faqLink: 'full FAQ',
    faqOr: ' or write to us.',
    ctaKicker: 'READY TO START?',
    ctaTitle: '14 days on Enterprise. No card required.',
    ctaCreate: 'Create account',
    ctaDemo: 'Book a demo',
    fromYear: 'from €151/yr',
    currency: '€',
    planAddons: [
      { k: 'ai_employee', l: 'One more AI employee', p: '+€79/mo · 500 dialogs' },
      { k: 'ai_copilot', l: 'AI assistant for the whole team', p: '+€6/user/mo · included in Enterprise' },
      { k: 'bookings', l: 'Bookings / online appointments', p: '+€49/mo' },
      { k: 'smm', l: 'Social media: content plan & publishing', p: '+€29/mo' },
      { k: 'client_accounts', l: 'Client accounts', p: '+€29/mo · included in Enterprise' },
      { k: 'calls', l: 'IP telephony & calls', p: '+€14/mo · requires your own Twilio account' },
    ],
  },
  tr: {
    kicker: 'FİYATLANDIRMA · KASIM 2026',
    title1: 'Ekibiniz için ödeyin,',
    title2: 'özellikler için değil.',
    sub: '14 gün boyunca Enterprise planını ücretsiz deneyin — kart gerekmez, en fazla 5 kullanıcı. Ardından bir plan seçin: planlar modüller, depolama alanı ve destek düzeyiyle ayrılır.',
    monthly: 'Aylık',
    yearly: 'Yıllık',
    save: '−%15',
    perMonth: '/ ay',
    perMonthYearly: '/ ay, yıllık ödeme',
    onRequest: 'Teklif alın',
    tryFree: '14 gün ücretsiz',
    startFree: 'Ücretsiz başla',
    contactUs: 'İletişime geç',
    calcTitle: 'Ekibiniz için maliyeti hesaplayın.',
    calcSub: 'Kullanıcı sayısını seçin — uygun planı ve toplam tutarı görün.',
    calcKicker: 'HESAP MAKİNESİ',
    calcUsers: 'Aktif kullanıcı',
    calcLeads: 'Aylık lead',
    calcAddons: 'EKLENTİLER',
    calcTotal: 'AYLIK',
    calcYearly: 'yıllık ödeme',
    calcMonthly: 'aylık ödeme',
    calcApply: 'Başla',
    calcTalk: 'Satış ekibiyle görüş',
    calcBaseCost: 'Temel plan',
    calcExtraUsers: 'Ekstra kullanıcılar',
    calcExtraLeads: 'Lead aşımı',
    calcExtraModules: 'Eklentiler',
    cmpKicker: 'KARŞILAŞTIRMA',
    cmpTitle: 'Her şey tek tabloda.',
    cmpSub: 'Her plana neler dahil — küçük punto yok.',
    faqKicker: 'SORULAR',
    faqTitle: 'Sık sorulan sorular.',
    faqSub: 'Bir şey eksikse — ',
    faqLink: 'tam SSS',
    faqOr: ' veya bize yazın.',
    ctaKicker: 'BAŞLAMAYA HAZIR MISINIZ?',
    ctaTitle: "Enterprise'da 14 gün. Kart gerekmez.",
    ctaCreate: 'Hesap oluştur',
    ctaDemo: 'Demo ayarla',
    fromYear: '€151/yıldan',
    currency: '€',
    planAddons: [
      { k: 'ai_employee', l: 'Bir AI çalışan daha', p: '+€79/ay · 500 diyalog' },
      { k: 'ai_copilot', l: 'Tüm ekip için AI asistan', p: 'kullanıcı başı +€6/ay · Enterprise\'ta dahil' },
      { k: 'bookings', l: 'Rezervasyon / online randevu', p: '+€49/ay' },
      { k: 'smm', l: 'Sosyal medya: içerik planı ve yayın', p: '+€29/ay' },
      { k: 'client_accounts', l: 'Müşteri hesapları', p: '+€29/ay · Enterprise\'ta dahil' },
      { k: 'calls', l: 'IP telefon ve aramalar', p: '+€14/ay · kendi Twilio hesabınız gerekir' },
    ],
  },
};

type Lang = 'ru' | 'en' | 'tr' | 'uk';

/* Финмодель 2026-11-22: тот же прайс, что backend/src/billing/price-catalog.ts. Страница при загрузке берёт
   действующий прайс из /v1/billing/pricing (правки в pl1 → «Цены»), эти числа — запасные и для пререндера. */
type PlanId = 'standard' | 'professional' | 'enterprise' | 'ultimate';
const LIVE: {
  yearlyPct: number;
  plans: Record<PlanId, { m: number; inc: number; extra: number; ai: number; onRequest?: boolean }>;
  items: Record<string, number>;
  pmsMin: number;
} = {
  yearlyPct: 15,
  plans: {
    standard: { m: 14, inc: 3, extra: 7, ai: 1 },
    professional: { m: 23, inc: 5, extra: 7, ai: 3 },
    enterprise: { m: 40, inc: 20, extra: 5, ai: 5 },
    ultimate: { m: 100, inc: 30, extra: 5, ai: 8, onRequest: true },
  },
  items: { ai_copilot: 6, ai_employee: 79, ai_department: 199, ai_office: 449, client_accounts: 29, bookings: 49, pms: 3, reviews: 39, smm: 29, telephony: 14 },
  pmsMin: 99,
};
function applyLive(c: PricingCatalog) {
  LIVE.yearlyPct = c.yearlyDiscountPct;
  for (const p of c.plans) LIVE.plans[p.code] = { m: p.monthEur, inc: p.includedUsers, extra: p.extraUserMonthEur, ai: p.includedAiEmployees ?? LIVE.plans[p.code]?.ai ?? 1, onRequest: p.onRequest };
  for (const i of c.items) LIVE.items[i.key] = i.monthEur;
  LIVE.pmsMin = c.items.find((i) => i.key === 'pms')?.minMonthEur ?? LIVE.pmsMin;
}
const yr = (m: number) => Math.round(m * (1 - LIVE.yearlyPct / 100) * 100) / 100;
const PRICES = new Proxy({} as Record<PlanId, { m: number | null; y: number | null }>, {
  get: (_t, k: string) => {
    const p = LIVE.plans[k as PlanId];
    return p.onRequest ? { m: null, y: null } : { m: p.m, y: yr(p.m) };
  },
});
const usersLine = (lang: Lang, id: PlanId) => {
  const p = LIVE.plans[id];
  if (lang === 'en') return `${id === 'ultimate' ? '≈' : ''}${p.inc} users included · + €${p.extra}/mo per additional user`;
  if (lang === 'tr') return `${id === 'ultimate' ? '≈' : ''}${p.inc} kullanıcı dahil · her ek kullanıcı için + €${p.extra}/ay`;
  if (lang === 'uk') return `${id === 'ultimate' ? '≈' : ''}${p.inc} користувачів включено · + €${p.extra}/міс за кожного додаткового`;
  return `${id === 'ultimate' ? '≈' : ''}${p.inc} пользователей включено · + €${p.extra}/мес за каждого дополнительного`;
};

/** Сколько ИИ-сотрудников входит в тариф — из живого прайса (pl1 → «Цены»). */
const aiFeat = (lang: Lang, id: PlanId) => {
  const n = LIVE.plans[id].ai;
  const next = LIVE.items.ai_employee;
  if (lang === 'en') return { b: `${n} AI employee${n === 1 ? '' : 's'} included`, s: `each next €${next}/mo` };
  if (lang === 'tr') return { b: `${n} AI çalışan dahil`, s: `sonraki her biri €${next}/ay` };
  if (lang === 'uk') return { b: `${n} ШІ-співробітник${n === 1 ? '' : n < 5 ? 'и' : 'ів'} у тарифі`, s: `кожен наступний €${next}/міс` };
  return { b: `${n} ИИ-сотрудник${n === 1 ? '' : n < 5 ? 'а' : 'ов'} в тарифе`, s: `каждый следующий €${next}/мес` };
};

/* ─── Plan data ─── */
function getPlans(lang: Lang) {
  if (lang === 'en') return [
    { id: 'standard', name: 'Standard', badge: null,
      sub: 'Core CRM for daily sales and marketing work.',
      prices: PRICES.standard, cta: { label: 'Start free', primary: false },
      feats: [
        { b: 'Leads, contacts, companies, deals' }, { b: 'Projects, tasks and no-code workspaces' },
        { b: 'Marketing, UTM and email campaigns' }, { b: 'Products and warehouse' }, { b: 'Bookings', s: `€${LIVE.items.bookings}/mo` }, { b: 'Hotel PMS', s: `€${LIVE.items.pms}/room/mo, min €${LIVE.pmsMin}` },
        { b: 'Automations' }, aiFeat('en', 'standard'), { b: 'AI assistant', s: `€${LIVE.items.ai_copilot}/user/mo` }, { b: 'File storage', s: '3 GB' },
      ],
      addons: usersLine('en', 'standard'),
    },
    { id: 'professional', name: 'Professional', badge: null,
      sub: 'For teams that talk to customers in messengers.',
      prices: PRICES.professional, cta: { label: 'Start free', primary: false },
      feats: [
        { b: 'Everything in Standard' }, aiFeat('en', 'professional'), { b: 'Telegram, WhatsApp and website chat' },
        { b: 'Social media module', s: `€${LIVE.items.smm}/mo` }, { b: 'Reviews & reputation', s: `€${LIVE.items.reviews}/property/mo` }, { b: 'AI employee roles: analyst and SEO' },
        { b: 'Branded email' }, { b: 'File storage', s: '5 GB' },
      ],
      addons: usersLine('en', 'professional'),
    },
    { id: 'enterprise', name: 'Enterprise', badge: 'POPULAR', featured: true,
      sub: 'Client finances, portals and help with implementation.',
      prices: PRICES.enterprise, cta: { label: '14 days free', primary: true, white: true },
      feats: [
        { b: 'Everything in Professional' }, aiFeat('en', 'enterprise'), { b: 'AI assistant included' }, { b: 'Client Accounts & client portals included' },
        { b: 'Implementation planning', s: 'for your process' }, { b: 'Priority support' },
        { b: 'File storage', s: '10 GB' },
      ],
      addons: usersLine('en', 'enterprise'),
    },
    { id: 'ultimate', name: 'Ultimate', badge: null,
      sub: 'Premium package with telephony, custom domain and consulting.',
      prices: PRICES.ultimate, cta: { label: 'Contact us', primary: false },
      feats: [
        { b: 'Everything in Enterprise' }, aiFeat('en', 'ultimate'), { b: 'IP telephony included' },
        { b: 'Custom domain', s: 'crm.yourcompany.com' }, { b: 'Custom development for your business' },
        { b: 'Dedicated manager and consulting' }, { b: 'Migration from another CRM' },
        { b: 'File storage', s: 'by agreement' },
      ],
      addons: usersLine('en', 'ultimate'),
    },
  ];
  if (lang === 'tr') return [
    { id: 'standard', name: 'Standard', badge: null,
      sub: 'Günlük satış ve pazarlama işleri için temel CRM.',
      prices: PRICES.standard, cta: { label: 'Ücretsiz başla', primary: false },
      feats: [
        { b: 'Lead, kişi, şirket ve fırsatlar' }, { b: 'Projeler, görevler ve no-code çalışma alanları' },
        { b: 'Pazarlama, UTM ve e-posta kampanyaları' }, { b: 'Ürünler ve depo' }, { b: 'Rezervasyonlar', s: `€${LIVE.items.bookings}/ay` }, { b: 'Otel PMS', s: `oda başı €${LIVE.items.pms}/ay, min €${LIVE.pmsMin}` },
        { b: 'Otomasyonlar' }, aiFeat('tr', 'standard'), { b: 'AI asistan', s: `kullanıcı başı €${LIVE.items.ai_copilot}/ay` }, { b: 'Dosya depolama', s: '3 GB' },
      ],
      addons: usersLine('tr', 'standard'),
    },
    { id: 'professional', name: 'Professional', badge: null,
      sub: 'Müşterileriyle mesajlaşma uygulamalarında konuşan ekipler için.',
      prices: PRICES.professional, cta: { label: 'Ücretsiz başla', primary: false },
      feats: [
        { b: 'Standard içindeki her şey' }, aiFeat('tr', 'professional'), { b: 'Telegram, WhatsApp ve site sohbeti' },
        { b: 'Sosyal medya modülü', s: `€${LIVE.items.smm}/ay` }, { b: 'Yorumlar ve itibar', s: `tesis başı €${LIVE.items.reviews}/ay` }, { b: 'AI çalışan rolleri: analist ve SEO' },
        { b: 'Markalı e-posta' }, { b: 'Dosya depolama', s: '5 GB' },
      ],
      addons: usersLine('tr', 'professional'),
    },
    { id: 'enterprise', name: 'Enterprise', badge: 'POPÜLER', featured: true,
      sub: 'Müşteri finansları, portallar ve kurulum desteği.',
      prices: PRICES.enterprise, cta: { label: '14 gün ücretsiz', primary: true, white: true },
      feats: [
        { b: 'Professional içindeki her şey' }, aiFeat('tr', 'enterprise'), { b: 'AI asistan dahil' }, { b: 'Client Accounts ve müşteri portalları dahil' },
        { b: 'Sürecinize özel kurulum planı' }, { b: 'Öncelikli destek' },
        { b: 'Dosya depolama', s: '10 GB' },
      ],
      addons: usersLine('tr', 'enterprise'),
    },
    { id: 'ultimate', name: 'Ultimate', badge: null,
      sub: 'Telefon, özel domain ve danışmanlık içeren premium paket.',
      prices: PRICES.ultimate, cta: { label: 'İletişime geç', primary: false },
      feats: [
        { b: 'Enterprise içindeki her şey' }, aiFeat('tr', 'ultimate'), { b: 'IP telefon dahil' },
        { b: 'Özel domain', s: 'crm.sirketiniz.com' }, { b: 'İşinize özel geliştirme' },
        { b: 'Kişisel yönetici ve danışmanlık' }, { b: 'Başka CRM\'den taşıma' },
        { b: 'Dosya depolama', s: 'anlaşmaya göre' },
      ],
      addons: usersLine('tr', 'ultimate'),
    },
  ];
  if (lang === 'uk') return [
    { id: 'standard', name: 'Standard', badge: null,
      sub: 'Базова CRM для щоденної роботи продажів і маркетингу.',
      prices: PRICES.standard, cta: { label: 'Почати безкоштовно', primary: false },
      feats: [
        { b: 'Ліди, контакти, компанії, угоди' }, { b: 'Проєкти, задачі та no-code робочі області' },
        { b: 'Маркетинг, UTM і email-розсилки' }, { b: 'Товари та склад' }, { b: 'Бронювання', s: `€${LIVE.items.bookings}/міс` }, { b: 'PMS для готелю', s: `€${LIVE.items.pms}/номер/міс, мін. €${LIVE.pmsMin}` },
        { b: 'Автоматизації' }, aiFeat('uk', 'standard'), { b: 'ШІ-асистент', s: `€${LIVE.items.ai_copilot}/корист./міс` }, { b: 'Сховище файлів', s: '3 ГБ' },
      ],
      addons: usersLine('uk', 'standard'),
    },
    { id: 'professional', name: 'Professional', badge: null,
      sub: 'Для команд, які спілкуються з клієнтами в месенджерах.',
      prices: PRICES.professional, cta: { label: 'Почати безкоштовно', primary: false },
      feats: [
        { b: 'Усе зі Standard' }, aiFeat('uk', 'professional'), { b: 'Telegram, WhatsApp і онлайн-чат на сайті' },
        { b: 'Модуль «Соцмережі»', s: `€${LIVE.items.smm}/міс` }, { b: 'Відгуки та репутація', s: `€${LIVE.items.reviews}/об\'єкт/міс` }, { b: 'Ролі ШІ-співробітників: аналітик і SEO' },
        { b: 'Брендовані листи' }, { b: 'Сховище файлів', s: '5 ГБ' },
      ],
      addons: usersLine('uk', 'professional'),
    },
    { id: 'enterprise', name: 'Enterprise', badge: 'ПОПУЛЯРНИЙ', featured: true,
      sub: 'Фінанси клієнтів, клієнтські портали та допомога з впровадженням.',
      prices: PRICES.enterprise, cta: { label: '14 днів безкоштовно', primary: true, white: true },
      feats: [
        { b: 'Усе з Professional' }, aiFeat('uk', 'enterprise'), { b: 'ШІ-асистент включено' }, { b: 'Client Accounts і клієнтські портали включено' },
        { b: 'Планування впровадження', s: 'під ваш процес' }, { b: 'Пріоритетна підтримка' },
        { b: 'Сховище файлів', s: '10 ГБ' },
      ],
      addons: usersLine('uk', 'enterprise'),
    },
    { id: 'ultimate', name: 'Ultimate', badge: null,
      sub: 'Преміальний пакет: телефонія, власний домен і консалтинг.',
      prices: PRICES.ultimate, cta: { label: 'Зв\'язатися', primary: false },
      feats: [
        { b: 'Усе з Enterprise' }, aiFeat('uk', 'ultimate'), { b: 'IP-телефонію включено' },
        { b: 'Власний домен', s: 'crm.вашакомпанія.com' }, { b: 'Доопрацювання під ваш бізнес' },
        { b: 'Персональний менеджер і консалтинг' }, { b: 'Міграція з іншої CRM' },
        { b: 'Сховище файлів', s: 'за домовленістю' },
      ],
      addons: usersLine('uk', 'ultimate'),
    },
  ];
  // ru default
  return [
    { id: 'standard', name: 'Standard', badge: null,
      sub: 'Базовый CRM для ежедневной работы продаж и маркетинга.',
      prices: PRICES.standard, cta: { label: 'Начать бесплатно', primary: false },
      feats: [
        { b: 'Лиды, контакты, компании, сделки' }, { b: 'Проекты, задачи и no-code рабочие области' },
        { b: 'Маркетинг, UTM и email-рассылки' }, { b: 'Товары и склад' }, { b: 'Бронирования', s: `€${LIVE.items.bookings}/мес` }, { b: 'PMS для отеля', s: `€${LIVE.items.pms}/номер/мес, мин. €${LIVE.pmsMin}` },
        { b: 'Автоматизации' }, aiFeat('ru', 'standard'), { b: 'ИИ-ассистент', s: `€${LIVE.items.ai_copilot}/польз./мес` }, { b: 'Хранилище файлов', s: '3 ГБ' },
      ],
      addons: usersLine('ru', 'standard'),
    },
    { id: 'professional', name: 'Professional', badge: null,
      sub: 'Для команд, которые общаются с клиентами в мессенджерах.',
      prices: PRICES.professional, cta: { label: 'Начать бесплатно', primary: false },
      feats: [
        { b: 'Всё из Standard' }, aiFeat('ru', 'professional'), { b: 'Telegram, WhatsApp и онлайн-чат на сайте' },
        { b: 'Модуль «Соцсети»', s: `€${LIVE.items.smm}/мес` }, { b: 'Отзывы и репутация', s: `€${LIVE.items.reviews}/объект/мес` }, { b: 'Роли ИИ-сотрудников: аналитик и SEO' },
        { b: 'Брендированные письма' }, { b: 'Хранилище файлов', s: '5 ГБ' },
      ],
      addons: usersLine('ru', 'professional'),
    },
    { id: 'enterprise', name: 'Enterprise', badge: 'ПОПУЛЯРНЫЙ', featured: true,
      sub: 'Финансы клиентов, клиентские порталы и помощь с внедрением.',
      prices: PRICES.enterprise, cta: { label: '14 дней бесплатно', primary: true, white: true },
      feats: [
        { b: 'Всё из Professional' }, aiFeat('ru', 'enterprise'), { b: 'ИИ-ассистент включён' }, { b: 'Client Accounts и клиентские порталы включены' },
        { b: 'Планирование внедрения', s: 'под ваш процесс' }, { b: 'Приоритетная поддержка' },
        { b: 'Хранилище файлов', s: '10 ГБ' },
      ],
      addons: usersLine('ru', 'enterprise'),
    },
    { id: 'ultimate', name: 'Ultimate', badge: null,
      sub: 'Премиальный пакет: телефония, свой домен и консалтинг.',
      prices: PRICES.ultimate, cta: { label: 'Связаться', primary: false },
      feats: [
        { b: 'Всё из Enterprise' }, aiFeat('ru', 'ultimate'), { b: 'IP-телефония включена' },
        { b: 'Личный домен', s: 'crm.вашакомпания.com' }, { b: 'Доработки под ваш бизнес' },
        { b: 'Персональный менеджер и консалтинг' }, { b: 'Миграция из другой CRM' },
        { b: 'Хранилище файлов', s: 'по договорённости' },
      ],
      addons: usersLine('ru', 'ultimate'),
    },
  ];
}

/* Строки сравнения отражают реальные ограничения тарифов — backend/src/tenants/plan-entitlements.ts
   (COMPONENT_MIN_PLAN / MODULE_MIN_PLAN) и tenants/storage-quota.util.ts. */
function getCmpSections(lang: Lang) {
  const e = lang === 'en', tr = lang === 'tr', uk = lang === 'uk';
  const Y = '✓', N = '—';
  return [
    { name: e ? 'CRM & modules' : tr ? 'CRM ve modüller' : uk ? 'CRM і модулі' : 'CRM и модули', rows: [
      { f: e ? 'Leads, contacts, companies, deals' : tr ? 'Lead, kişi, şirket, fırsat' : uk ? 'Ліди, контакти, компанії, угоди' : 'Лиды, контакты, компании, сделки', vals: [Y, Y, Y, Y] },
      { f: e ? 'Projects, tasks, Kanban, calendar' : tr ? 'Projeler, görevler, Kanban, takvim' : uk ? 'Проєкти, задачі, Kanban, календар' : 'Проекты, задачи, Kanban, календарь', vals: [Y, Y, Y, Y] },
      { f: e ? 'No-code workspaces' : tr ? 'No-code çalışma alanları' : uk ? 'No-code робочі області' : 'No-code рабочие области', d: e ? 'tables, Kanban, Gantt' : tr ? 'tablolar, Kanban, Gantt' : uk ? 'таблиці, Kanban, Gantt' : 'таблицы, Kanban, Gantt', vals: [Y, Y, Y, Y] },
      { f: e ? 'Bookings' : tr ? 'Rezervasyonlar' : uk ? 'Бронювання' : 'Бронирования', vals: Array(4).fill(`+€${LIVE.items.bookings}`) },
      { f: e ? 'Hotel PMS' : tr ? 'Otel PMS' : uk ? 'PMS для готелю' : 'PMS для отеля', d: e ? `€${LIVE.items.pms} per room, min €${LIVE.pmsMin}` : tr ? `oda başı €${LIVE.items.pms}, min €${LIVE.pmsMin}` : uk ? `€${LIVE.items.pms} за номер, мін. €${LIVE.pmsMin}` : `€${LIVE.items.pms} за номер, мин. €${LIVE.pmsMin}`, vals: Array(4).fill(`+€${LIVE.items.pms}`) },
      { f: e ? 'Products and warehouse' : tr ? 'Ürünler ve depo' : uk ? 'Товари та склад' : 'Товары и склад', vals: [Y, Y, Y, Y] },
      { f: e ? 'Duplicate merge' : tr ? 'Mükerrer kayıt birleştirme' : uk ? 'Пошук і злиття дублів' : 'Поиск и слияние дублей', vals: [Y, Y, Y, Y] },
      { f: 'Client Accounts', d: e ? 'client finances and portals' : tr ? 'müşteri finansları ve portallar' : uk ? 'фінанси клієнтів і портали' : 'финансы клиентов и порталы', vals: [`+€${LIVE.items.client_accounts}`, `+€${LIVE.items.client_accounts}`, Y, Y] },
    ]},
    { name: e ? 'Communications' : tr ? 'İletişim' : uk ? 'Комунікації' : 'Коммуникации', rows: [
      { f: e ? 'Email and SMS' : tr ? 'E-posta ve SMS' : uk ? 'Email і SMS' : 'Email и SMS', vals: [Y, Y, Y, Y] },
      { f: e ? 'Telegram and WhatsApp' : tr ? 'Telegram ve WhatsApp' : uk ? 'Telegram і WhatsApp' : 'Telegram и WhatsApp', vals: [N, Y, Y, Y] },
      { f: e ? 'Website chat with AI operator' : tr ? 'AI operatörlü site sohbeti' : uk ? 'Онлайн-чат на сайті з ШІ-оператором' : 'Онлайн-чат на сайте с AI-оператором', vals: [N, Y, Y, Y] },
      { f: e ? 'IP telephony' : tr ? 'IP telefon' : uk ? 'IP-телефонія' : 'IP-телефония', d: e ? 'calls, recording, transcription' : tr ? 'arama, kayıt, transkripsiyon' : uk ? 'дзвінки, запис, розшифровка' : 'звонки, запись, расшифровка', vals: ['+€14', '+€14', '+€14', Y] },
    ]},
    { name: e ? 'Automation & AI' : tr ? 'Otomasyon ve AI' : uk ? 'Автоматизація та ШІ' : 'Автоматизация и AI', rows: [
      { f: e ? 'Automations' : tr ? 'Otomasyonlar' : uk ? 'Автоматизації' : 'Автоматизации', d: e ? 'triggers, conditions, delays, approval' : tr ? 'tetikleyici, koşul, gecikme, onay' : uk ? 'тригери, умови, затримки, погодження' : 'триггеры, условия, задержки, согласование', vals: [Y, Y, Y, Y] },
      { f: e ? 'AI assistant in chat' : tr ? 'Sohbette AI asistan' : uk ? 'ШІ-асистент у чаті' : 'AI-ассистент в чате', d: e ? '300 requests per user a month' : tr ? 'kullanıcı başı ayda 300 istek' : uk ? '300 запитів на користувача на місяць' : '300 запросов на пользователя в месяц', vals: [`+€${LIVE.items.ai_copilot}`, `+€${LIVE.items.ai_copilot}`, Y, Y] },
      { f: e ? 'AI employees in the plan' : tr ? 'Plana dahil AI çalışan' : uk ? 'ШІ-співробітників у тарифі' : 'ИИ-сотрудников в тарифе', d: e ? `each next €${LIVE.items.ai_employee}/mo · 500 dialogs` : tr ? `sonraki her biri €${LIVE.items.ai_employee}/ay · 500 diyalog` : uk ? `кожен наступний €${LIVE.items.ai_employee}/міс · 500 діалогів` : `каждый следующий €${LIVE.items.ai_employee}/мес · 500 диалогов`, vals: (['standard', 'professional', 'enterprise', 'ultimate'] as PlanId[]).map((id) => String(LIVE.plans[id].ai)) },
      { f: e ? 'AI departments and AI office' : tr ? 'AI departmanları ve AI ofisi' : uk ? 'ШІ-відділи та ШІ-офіс' : 'ИИ-отделы и ИИ-офис', d: e ? `department €${LIVE.items.ai_department}/mo · office €${LIVE.items.ai_office}/mo` : tr ? `departman €${LIVE.items.ai_department}/ay · ofis €${LIVE.items.ai_office}/ay` : uk ? `відділ €${LIVE.items.ai_department}/міс · офіс €${LIVE.items.ai_office}/міс` : `отдел €${LIVE.items.ai_department}/мес · офис €${LIVE.items.ai_office}/мес`, vals: Array(4).fill('+') },
      { f: e ? 'AI employees' : tr ? 'AI çalışanlar' : uk ? 'Ролі ШІ-співробітників' : 'AI-сотрудники', vals: [e ? 'Basic roles' : tr ? 'Temel roller' : uk ? 'Базові ролі' : 'Базовые роли', e ? 'All roles' : tr ? 'Tüm roller' : uk ? 'Усі ролі' : 'Все роли', e ? 'All roles' : tr ? 'Tüm roller' : uk ? 'Усі ролі' : 'Все роли', e ? 'All roles' : tr ? 'Tüm roller' : uk ? 'Усі ролі' : 'Все роли'] },
      { f: e ? 'Your own OpenAI / Anthropic key' : tr ? 'Kendi OpenAI / Anthropic anahtarınız' : uk ? 'Власний ключ OpenAI / Anthropic' : 'Свой ключ OpenAI / Anthropic', vals: [Y, Y, Y, Y] },
    ]},
    { name: e ? 'Data & security' : tr ? 'Veri ve güvenlik' : uk ? 'Дані та безпека' : 'Данные и безопасность', rows: [
      { f: e ? 'File storage' : tr ? 'Dosya depolama' : uk ? 'Сховище файлів' : 'Хранилище файлов', vals: [e ? '3 GB' : tr ? '3 GB' : uk ? '3 ГБ' : '3 ГБ', e ? '5 GB' : tr ? '5 GB' : uk ? '5 ГБ' : '5 ГБ', e ? '10 GB' : tr ? '10 GB' : uk ? '10 ГБ' : '10 ГБ', e ? 'By agreement' : tr ? 'Anlaşmaya göre' : uk ? 'За домовленістю' : 'По договорённости'] },
      { f: e ? 'Roles and access rights' : tr ? 'Roller ve erişim hakları' : uk ? 'Ролі та права доступу' : 'Роли и права доступа', vals: [Y, Y, Y, Y] },
      { f: e ? 'Two-factor authentication' : tr ? 'İki faktörlü doğrulama' : uk ? 'Двофакторна автентифікація' : 'Двухфакторная аутентификация', vals: [Y, Y, Y, Y] },
      { f: e ? 'Action audit log' : tr ? 'İşlem denetim günlüğü' : uk ? 'Журнал дій' : 'Журнал действий', vals: [Y, Y, Y, Y] },
      { f: e ? 'API tokens and webhooks' : tr ? 'API anahtarları ve webhook' : uk ? 'API-токени та webhooks' : 'API-токены и webhooks', vals: [Y, Y, Y, Y] },
      { f: e ? 'Custom domain' : tr ? 'Özel domain' : uk ? 'Власний домен' : 'Свой домен', vals: [N, N, N, Y] },
    ]},
    { name: e ? 'Support' : tr ? 'Destek' : uk ? 'Підтримка' : 'Поддержка', rows: [
      { f: e ? 'Channel' : tr ? 'Kanal' : uk ? 'Канал' : 'Канал', vals: ['Email', e ? 'Email + chat' : tr ? 'E-posta + sohbet' : uk ? 'Email + чат' : 'Email + чат', e ? 'Priority' : tr ? 'Öncelikli' : uk ? 'Пріоритетна' : 'Приоритетная', e ? 'Dedicated manager' : tr ? 'Kişisel yönetici' : uk ? 'Персональний менеджер' : 'Персональный менеджер'] },
      { f: e ? 'Implementation help' : tr ? 'Kurulum desteği' : uk ? 'Допомога з впровадженням' : 'Помощь с внедрением', vals: [N, N, Y, Y] },
      { f: e ? 'Migration from another CRM' : tr ? 'Başka CRM\'den taşıma' : uk ? 'Міграція з іншої CRM' : 'Миграция из другой CRM', vals: [N, N, N, Y] },
    ]},
  ];
}

function getFaqs(lang: Lang) {
  if (lang === 'en') return [
    { q: 'Is there a free trial?', a: 'Yes. Every new account gets 14 days of the Enterprise plan with full access. No card required. When the trial ends, pick a plan — your data stays in place.' },
    { q: 'What happens after the trial?', a: 'If you don\'t pay, the CRM becomes view-only until you choose a plan: you can see all data but not change it. Nothing is deleted.' },
    { q: 'Can I change my plan?', a: 'Yes, at any time from the Billing section inside the CRM. The new plan applies right after payment.' },
    { q: 'What payment methods are accepted?', a: 'Bank card on a secure payment page. Prices are in euros; the amount is shown before you pay. One invoice covers the plan, extra users, AI and modules for the period. A late payment gets 7 days of grace before the CRM becomes view-only.' },
    { q: 'How much does yearly billing save?', a: '15% on the plan, extra users, AI and modules compared with monthly billing.' },
    { q: 'Where is data stored?', a: 'On servers in the European Union (Lithuania). The database is backed up every night.' },
    { q: 'Can I import data from spreadsheets or another CRM?', a: 'Yes. Leads, products and workspace tables can be imported from Excel and CSV; AI helps to parse messy spreadsheets. On Ultimate we migrate your data for you.' },
    { q: 'Do prices include taxes?', a: 'The final amount, including any applicable taxes, is shown on the payment page before you pay.' },
  ];
  if (lang === 'uk') return [
    { q: 'Чи є безкоштовний період?', a: 'Так. Кожен новий акаунт отримує 14 днів тарифу Enterprise з повним доступом (до 5 користувачів). Картка не потрібна. Коли пробний період закінчиться, оберіть тариф — дані залишаться на місці.' },
    { q: 'Що буде після пробного періоду?', a: 'Якщо не оплатити тариф, CRM переходить у режим «лише перегляд» до оплати: усі дані видно, але змінити їх не можна. Дані не видаляються.' },
    { q: 'Чи можу я змінити тариф?', a: 'Так, будь-коли в розділі «Тарифи» всередині CRM. Новий тариф починає діяти одразу після оплати.' },
    { q: 'Які способи оплати?', a: 'Банківська картка на захищеній сторінці оплати. Ціни — в євро, суму видно до оплати. Один рахунок за період включає тариф, дод. користувачів, ШІ та модулі. Якщо оплата затрималася — 7 днів відстрочки, потім CRM переходить у режим «лише перегляд».' },
    { q: 'Скільки заощаджує річна оплата?', a: '15% на тариф, дод. користувачів, ШІ та модулі порівняно з щомісячною оплатою.' },
    { q: 'Де зберігаються дані?', a: 'На серверах у Євросоюзі (Литва). Щоночі робиться резервна копія бази даних.' },
    { q: 'Чи можна перенести дані з таблиць або іншої CRM?', a: 'Так. Ліди, товари та таблиці робочих областей імпортуються з Excel і CSV, а ШІ допомагає розібрати «брудні» таблиці. На тарифі Ultimate перенесення робимо ми.' },
    { q: 'Чи включені податки в ціну?', a: 'Підсумкова сума з урахуванням застосовних податків показується на сторінці оплати до того, як ви платите.' },
  ];
  if (lang === 'tr') return [
    { q: 'Ücretsiz deneme var mı?', a: 'Evet. Her yeni hesap 14 gün boyunca Enterprise planına tam erişim alır. Kart gerekmez. Deneme bitince bir plan seçin — verileriniz yerinde kalır.' },
    { q: 'Deneme süresi bitince ne olur?', a: 'Ödeme yapılmazsa CRM bir plan seçene kadar salt görüntüleme moduna geçer: verileri görürsünüz ama değiştiremezsiniz. Hiçbir veri silinmez.' },
    { q: 'Planımı değiştirebilir miyim?', a: 'Evet, istediğiniz zaman CRM içindeki Ödeme bölümünden. Yeni plan ödemeden hemen sonra geçerli olur.' },
    { q: 'Hangi ödeme yöntemleri kabul ediliyor?', a: 'Güvenli ödeme sayfasında banka kartı. Fiyatlar euro cinsindendir, tutar ödemeden önce gösterilir. Tek fatura dönem için planı, ek kullanıcıları, yapay zekâyı ve modülleri kapsar. Geciken ödemede CRM salt görüntülemeye geçmeden önce 7 gün ek süre vardır.' },
    { q: 'Yıllık ödemede ne kadar tasarruf ederim?', a: 'Aylık ödemeye göre plan, ek kullanıcılar, yapay zekâ ve modüllerde %15.' },
    { q: 'Veriler nerede saklanır?', a: 'Avrupa Birliği\'ndeki (Litvanya) sunucularda. Veritabanının her gece yedeği alınır.' },
    { q: 'Tablolardan veya başka bir CRM\'den veri aktarabilir miyim?', a: 'Evet. Lead\'ler, ürünler ve çalışma alanı tabloları Excel ve CSV\'den aktarılabilir; AI dağınık tabloları ayrıştırmaya yardım eder. Ultimate planında taşımayı biz yaparız.' },
    { q: 'Fiyatlara vergi dahil mi?', a: 'Varsa vergiler dahil nihai tutar, ödemeden önce ödeme sayfasında gösterilir.' },
  ];
  return [
    { q: 'Есть ли бесплатный период?', a: 'Да. Каждый новый аккаунт получает 14 дней тарифа Enterprise с полным доступом. Карта не нужна. Когда пробный период закончится, выберите тариф — данные останутся на месте.' },
    { q: 'Что будет после пробного периода?', a: 'Если не оплатить тариф, CRM переходит в режим «только просмотр» до оплаты: все данные видны, но изменить их нельзя. Данные не удаляются.' },
    { q: 'Могу ли я сменить тариф?', a: 'Да, в любой момент в разделе «Оплата» внутри CRM. Новый тариф начинает действовать сразу после оплаты.' },
    { q: 'Какие способы оплаты?', a: 'Банковская карта на защищённой странице оплаты. Цены — в евро, сумма видна до оплаты. Один счёт за период включает тариф, доп. пользователей, ИИ и модули. Если оплата задержалась — 7 дней отсрочки, потом CRM переходит в режим «только просмотр».' },
    { q: 'Сколько экономит годовая оплата?', a: '15% на тариф, доп. пользователей, ИИ и модули по сравнению с помесячной оплатой.' },
    { q: 'Где хранятся данные?', a: 'На серверах в Евросоюзе (Литва). Каждую ночь делается резервная копия базы данных.' },
    { q: 'Можно ли перенести данные из таблиц или другой CRM?', a: 'Да. Лиды, товары и таблицы рабочих областей импортируются из Excel и CSV, а AI помогает разобрать «грязные» таблицы. На тарифе Ultimate перенос делаем мы.' },
    { q: 'Включены ли налоги в цену?', a: 'Итоговая сумма с учётом применимых налогов показывается на странице оплаты до того, как вы платите.' },
  ];
}

/* ─── Calculator ─── */
function Calculator({ period, lang }: { period: 'm' | 'y'; lang: Lang }) {
  const tx = T[lang];
  const [users, setUsers] = useState(8);
  const [addons, setAddons] = useState<Record<string, boolean>>({});

  // Финмодель: подписка за компанию + доп. пользователи по цене тарифа; калькулятор берёт самый выгодный тариф
  // (правило апгрейда), Ultimate — по запросу и в расчёт не входит. Год — −LIVE.yearlyPct% ко всему.
  const { basePlan, baseCost, userCost, addonsCost, total } = useMemo(() => {
    const plans = getPlans(lang);
    const ids: PlanId[] = ['standard', 'professional', 'enterprise'];
    const monthCost = (id: PlanId) => LIVE.plans[id].m + Math.max(0, users - LIVE.plans[id].inc) * LIVE.plans[id].extra;
    const best = ids.reduce((a, b) => (monthCost(b) < monthCost(a) ? b : a), ids[0]);
    const k = period === 'y' ? 1 - LIVE.yearlyPct / 100 : 1;
    const r = (n: number) => Math.round(n * k * 100) / 100;
    const ent = best === 'enterprise';
    let add = 0;
    if (addons.ai_employee) add += LIVE.items.ai_employee;
    if (addons.ai_copilot && !ent) add += LIVE.items.ai_copilot * users;
    if (addons.bookings) add += LIVE.items.bookings;
    if (addons.smm) add += LIVE.items.smm;
    if (addons.client_accounts && !ent) add += LIVE.items.client_accounts;
    if (addons.calls) add += LIVE.items.telephony;
    const baseCost = r(LIVE.plans[best].m);
    const userCost = r(Math.max(0, users - LIVE.plans[best].inc) * LIVE.plans[best].extra);
    const addonsCost = r(add);
    return { basePlan: plans.find((p) => p.id === best)?.name || best, baseCost, userCost, addonsCost, total: Math.round((baseCost + userCost + addonsCost) * 100) / 100 };
  }, [users, addons, period, lang]);

  const fmt = (n: number) => '€' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', border: '1px solid #e7e7e7', borderRadius: 12, overflow: 'hidden' }}
      className="calc-grid">
      <div style={{ padding: '40px 32px', borderRight: '1px solid #e7e7e7' }}>
        <div className="lv-kicker">{tx.calcKicker}</div>
        <h3 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 22, fontWeight: 500, letterSpacing: '-0.02em', marginTop: 12, color: '#222' }}>
          {tx.calcTitle}
        </h3>
        <p style={{ fontSize: 13, color: '#555', marginTop: 10, lineHeight: 1.55 }}>{tx.calcSub}</p>

        <div style={{ marginTop: 28 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: 13, color: '#555', marginBottom: 8 }}>
            <span>{tx.calcUsers}</span>
            <span style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 22, fontWeight: 500, color: '#222' }}>{users}</span>
          </div>
          <input type="range" min="1" max="60" step="1" value={users} onChange={e => setUsers(+e.target.value)} className="lv-range" />
        </div>


        <div style={{ marginTop: 32 }}>
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: '#888', letterSpacing: '0.1em', marginBottom: 12 }}>{tx.calcAddons}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {tx.planAddons.map(a => (
              <label key={a.k} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid #e7e7e7', borderRadius: 8, cursor: 'pointer', background: addons[a.k] ? '#f5f5f5' : '#fff' }}>
                <input type="checkbox" checked={!!addons[a.k]} onChange={e => setAddons({ ...addons, [a.k]: e.target.checked })} style={{ accentColor: '#222', width: 15, height: 15 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: '#222' }}>{a.l}</div>
                  <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: '#888', marginTop: 2 }}>{a.p}</div>
                </div>
              </label>
            ))}
          </div>
        </div>
      </div>

      <div style={{ padding: '40px 32px', background: '#fafafa' }}>
        <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: '#888', letterSpacing: '0.1em' }}>
          {tx.calcTotal} · {period === 'y' ? tx.calcYearly.toUpperCase() : tx.calcMonthly.toUpperCase()}
        </div>
        <div style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 22, fontWeight: 500, letterSpacing: '-0.02em', marginTop: 12, color: '#222' }}>
          {lang === 'ru' || lang === 'uk' ? 'Тариф' : 'Plan'} <strong>{basePlan}</strong>
          {users > 1 ? ` · ${users} ${lang === 'ru' ? 'чел.' : lang === 'uk' ? 'ос.' : lang === 'tr' ? 'kişi' : 'users'}` : ''}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 28 }}>
          {[
            { label: tx.calcBaseCost, val: fmt(baseCost) },
            userCost > 0 ? { label: tx.calcExtraUsers, val: '+' + fmt(userCost) } : null,
            addonsCost > 0 ? { label: tx.calcExtraModules, val: '+' + fmt(addonsCost) } : null,
          ].filter(Boolean).map((row, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#555', paddingBottom: 14, borderBottom: '1px dashed #e7e7e7' }}>
              <span>{row!.label}</span>
              <strong style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 500, color: '#222' }}>{row!.val}</strong>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 20, paddingTop: 24, borderTop: '1px solid #e7e7e7', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: '#888', letterSpacing: '0.1em' }}>{tx.calcTotal}</div>
            <div style={{ fontSize: 11, color: '#888', marginTop: 6 }}>{period === 'y' ? tx.calcYearly : tx.calcMonthly}</div>
          </div>
          <div style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 44, fontWeight: 500, letterSpacing: '-0.03em', lineHeight: 1, color: '#222' }}>
            {fmt(total)}
          </div>
        </div>

        <div style={{ marginTop: 28, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link to="/?mode=signup" className="lv-btn lv-btn-primary lv-btn-lg">
            {tx.calcApply} <ArrowIcon />
          </Link>
          <Link to="/contact" className="lv-btn lv-btn-lg">
            {tx.calcTalk}
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ─── Main Page ─── */
export default function PricingPage() {
  const { i18n } = useTranslation();
  const lang = ((i18n.language || 'ru').slice(0, 2) as Lang) in T ? (i18n.language || 'ru').slice(0, 2) as Lang : 'ru';
  const tx = T[lang];
  const [period, setPeriod] = useState<'m' | 'y'>('m');
  // действующий прайс из pl1 → «Цены»; до ответа — числа финмодели (они же в пререндере)
  const [, setLiveTick] = useState(0);
  React.useEffect(() => {
    fetchPricing(lang)
      .then((c) => {
        applyLive(c);
        setLiveTick((n) => n + 1);
      })
      .catch(() => undefined);
  }, [lang]);
  const plans = getPlans(lang);
  const cmpSections = getCmpSections(lang);
  const faqs = getFaqs(lang);

  const fmt = (n: number | null) => {
    if (n === null) return null;
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function renderCell(v: string): any {
    if (v === '✓') return <span style={{ color: '#222' }}><CheckIcon /></span>;
    if (v === '—') return <span style={{ color: '#b5b5b5' }}>—</span>;
    return <span style={{ color: '#222' }}>{v}</span>;
  }

  return (
    <div style={{ background: '#fff', color: '#222', fontFamily: "'Inter', sans-serif", minHeight: '100vh' }}>
      {/* Google Fonts */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" />

      <style>{`
        .lv-kicker { display: inline-flex; align-items: center; gap: 8px; font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #888; }
        .lv-kicker .dot { width: 6px; height: 6px; border-radius: 50%; background: #222; flex-shrink: 0; }
        .lv-btn { display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; font-size: 13.5px; font-weight: 500; border-radius: 999px; border: 1px solid #e7e7e7; background: #fff; color: #222; cursor: pointer; text-decoration: none; line-height: 1; transition: background .15s, border-color .15s; font-family: inherit; white-space: nowrap; }
        .lv-btn:hover { border-color: #222; }
        .lv-btn-primary { background: #222; color: #fff; border-color: #222; }
        .lv-btn-primary:hover { background: #000; border-color: #000; }
        .lv-btn-white { background: #fff; color: #222; border-color: #fff; }
        .lv-btn-white:hover { background: #f0f0f0; }
        .lv-btn-lg { padding: 14px 22px; font-size: 14.5px; }
        .lv-btn-sm { padding: 7px 12px; font-size: 12.5px; }
        .lv-range { -webkit-appearance: none; appearance: none; width: 100%; height: 2px; background: #e7e7e7; outline: none; cursor: pointer; border-radius: 1px; }
        .lv-range::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; border-radius: 50%; background: #222; cursor: pointer; border: 3px solid #fff; box-shadow: 0 0 0 1px #222; }
        .lv-range::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: #222; cursor: pointer; border: 3px solid #fff; box-shadow: 0 0 0 1px #222; }
        .calc-grid { }
        @media (max-width: 1100px) { .plans-grid { grid-template-columns: repeat(2, 1fr) !important; } }
        .cmp-table-wrap { overflow: hidden; }
        @media (max-width: 800px) { .calc-grid { grid-template-columns: 1fr !important; } .plans-grid { grid-template-columns: 1fr !important; } .cmp-table-wrap { overflow-x: auto !important; overflow-y: visible !important; } .cmp-table { min-width: 620px; } .cmp-table th, .cmp-table td { padding: 12px 10px; font-size: 12.5px; } .cmp-table td.feat-col, .cmp-table thead th:first-child { position: sticky; left: 0; z-index: 1; background: #fff; box-shadow: 1px 0 0 #e7e7e7; } .cmp-table thead th:first-child { background: #fafafa; } .cmp-table tr.section-row td { position: static; } .faq-grid { grid-template-columns: 1fr !important; } .cta-strip { flex-direction: column !important; padding: 36px 24px !important; } .hero-kicker-row { flex-wrap: wrap; gap: 8px; } }
        .plans-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #e7e7e7; border-radius: 12px; overflow: visible; }
        .plans-grid-inner { border: 1px solid #e7e7e7; border-radius: 12px; overflow: hidden; display: contents; }
        .plan { padding: 36px 32px; border-right: 1px solid #e7e7e7; display: flex; flex-direction: column; position: relative; }
        .plan:last-child { border-right: 0; }
        .plan.featured { background: #222; color: #fff; }
        .feat-row { display: flex; align-items: flex-start; gap: 10px; font-size: 13px; color: #555; line-height: 1.5; }
        .feat-row .ic { flex-shrink: 0; margin-top: 2px; }
        .feat-row b { font-weight: 500; }
        .plan.featured .feat-row { color: rgba(255,255,255,0.8); }
        .plan.featured .feat-row b { color: #fff; }
        .cmp-table { width: 100%; border-collapse: collapse; }
        .cmp-table th, .cmp-table td { text-align: left; padding: 14px 18px; font-size: 13.5px; border-bottom: 1px solid #e7e7e7; vertical-align: middle; }
        .cmp-table thead th { font-family: 'JetBrains Mono', monospace; font-size: 10.5px; color: #888; letter-spacing: 0.1em; text-transform: uppercase; padding-top: 20px; padding-bottom: 16px; background: #fafafa; }
        .cmp-table thead th.col-plan { color: #222; text-align: center; font-size: 13.5px; font-family: 'Inter Tight', sans-serif; font-weight: 500; letter-spacing: -0.01em; text-transform: none; }
        .cmp-table thead th.col-featured { background: #222; color: #fff; }
        .cmp-table td.center { text-align: center; }
        .cmp-table tr.section-row td { background: #f5f5f5; font-family: 'JetBrains Mono', monospace; font-size: 10.5px; color: #888; letter-spacing: 0.1em; text-transform: uppercase; padding: 10px 18px; }
        .cmp-table td.feat-col { color: #222; font-weight: 500; }
        .cmp-table td.feat-col .desc { display: block; color: #888; font-weight: 400; font-size: 12px; margin-top: 2px; letter-spacing: 0; }
        .cmp-table td.center.col-featured-bg { background: rgba(0,0,0,0.02); }
        .cmp-table tr:last-child td { border-bottom: 0; }
        .faq-grid { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #e7e7e7; border-radius: 12px; overflow: hidden; }
        .faq-item { padding: 28px; border-right: 1px solid #e7e7e7; border-bottom: 1px solid #e7e7e7; }
        .faq-item:nth-child(2n) { border-right: 0; }
        .faq-item:nth-last-child(-n+2) { border-bottom: 0; }
        .section-head { display: grid; grid-template-columns: 200px 1fr; gap: 32px; margin-bottom: 48px; align-items: baseline; }
        @media (max-width: 800px) { .section-head { grid-template-columns: 1fr; gap: 12px; } }
        .cta-strip { border: 1px solid #e7e7e7; border-radius: 12px; padding: 56px 48px; display: flex; align-items: center; justify-content: space-between; gap: 32px; background: #fff; position: relative; overflow: hidden; }
        .cta-strip::after { content: ''; position: absolute; inset: 0; background-image: linear-gradient(to right, #f0f0f0 1px, transparent 1px); background-size: 48px 100%; opacity: .4; pointer-events: none; }
        .cta-strip > * { position: relative; }
        input[type=checkbox] { accent-color: #222; }
        @media (max-width: 800px) { .plan { border-right: 0 !important; border-bottom: 1px solid #e7e7e7; } .plan:last-child { border-bottom: 0; } }
      `}</style>

      <PublicHeader activeKey="pricing" />

      <div className="mx-auto px-5 md:px-8" style={{ maxWidth: 1280 }}>

        {/* ── Hero ── */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          style={{ padding: '72px 0 32px' }}
        >
          <div className="lv-kicker"><span className="dot" />{tx.kicker}</div>
          <h1 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 'clamp(44px, 5.4vw, 76px)', lineHeight: 1, letterSpacing: '-0.04em', fontWeight: 500, marginTop: 28, maxWidth: 900, color: '#222' }}>
            {tx.title1}<br />
            <em style={{ color: '#888', fontStyle: 'normal', fontWeight: 400 }}>{tx.title2}</em>
          </h1>
          <p style={{ fontSize: 17, color: '#555', maxWidth: 560, marginTop: 20, lineHeight: 1.55 }}>{tx.sub}</p>

          {/* Billing toggle */}
          <div style={{ display: 'inline-flex', border: '1px solid #e7e7e7', borderRadius: 999, padding: 4, background: '#fff', marginTop: 28 }}>
            <button onClick={() => setPeriod('m')} className={`lv-btn lv-btn-sm${period === 'm' ? ' lv-btn-primary' : ''}`} style={{ borderRadius: 999 }}>
              {tx.monthly}
            </button>
            <button onClick={() => setPeriod('y')} className={`lv-btn lv-btn-sm${period === 'y' ? ' lv-btn-primary' : ''}`} style={{ borderRadius: 999, gap: 6 }}>
              {tx.yearly}
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, padding: '2px 6px', borderRadius: 999, background: period === 'y' ? 'rgba(255,255,255,0.18)' : '#f5f5f5', color: period === 'y' ? '#fff' : '#222', letterSpacing: '0.05em' }}>{tx.save}</span>
            </button>
          </div>
        </motion.section>

        {/* ── Plans ── */}
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          style={{ paddingBottom: 80 }}
        >
          <div className="plans-grid" style={{ border: '1px solid #e7e7e7', borderRadius: 12, overflow: 'hidden' }}>
            {plans.map((p) => (
              <div key={p.id} className={`plan${p.featured ? ' featured' : ''}`}>
                {p.badge && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', padding: '3px 10px', fontFamily: "'JetBrains Mono', monospace", fontSize: 10, letterSpacing: '0.1em', border: '1px solid rgba(255,255,255,0.35)', borderRadius: 999, background: 'rgba(255,255,255,0.18)', color: '#fff', marginBottom: 12 }}>
                    {p.badge}
                  </div>
                )}
                <div className="lv-kicker"><span className="dot" style={{ background: p.featured ? '#fff' : '#222' }} /><span style={{ color: p.featured ? 'rgba(255,255,255,0.6)' : '#888' }}>{p.name.toUpperCase()}</span></div>
                <h3 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 22, fontWeight: 500, letterSpacing: '-0.02em', marginTop: 12, color: p.featured ? '#fff' : '#222' }}>{p.name}</h3>
                <p style={{ fontSize: 13, color: p.featured ? 'rgba(255,255,255,0.65)' : '#555', marginTop: 10, lineHeight: 1.55, minHeight: 58 }}>{p.sub}</p>

                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 20 }}>
                  {p.prices[period] === null ? (
                    <span style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 40, fontWeight: 500, color: p.featured ? '#fff' : '#222' }}>{tx.onRequest}</span>
                  ) : (
                    <>
                      <span style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 56, fontWeight: 500, letterSpacing: '-0.04em', lineHeight: 1, color: p.featured ? '#fff' : '#222' }}>{fmt(p.prices[period])}</span>
                      <span style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 22, fontWeight: 500, color: p.featured ? 'rgba(255,255,255,0.6)' : '#888' }}>€</span>
                      <span style={{ fontSize: 13, color: p.featured ? 'rgba(255,255,255,0.5)' : '#888', marginLeft: 4 }}>{period === 'y' ? tx.perMonthYearly : tx.perMonth}</span>
                    </>
                  )}
                </div>

                <Link
                  to={p.id === 'ultimate' ? '/contact' : '/?mode=signup'}
                  className={`lv-btn lv-btn-lg${!p.featured ? ' lv-btn-primary' : ' lv-btn-white'}`}
                  style={{ marginTop: 24 }}
                >
                  {p.cta.label} <ArrowIcon />
                </Link>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 28, flex: 1 }}>
                  {p.feats.map((f, i) => (
                    <div key={i} className="feat-row">
                      <span className="ic" style={{ color: p.featured ? '#fff' : '#222' }}><CheckIcon /></span>
                      <span><b>{f.b}</b>{(f as { b: string; s?: string }).s && <> · <span style={{ fontWeight: 400 }}>{(f as { b: string; s?: string }).s}</span></>}</span>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 20, paddingTop: 20, borderTop: `1px solid ${p.featured ? 'rgba(255,255,255,0.15)' : '#e7e7e7'}`, fontSize: 11.5, color: p.featured ? 'rgba(255,255,255,0.45)' : '#888' }}>
                  {p.addons}
                </div>
              </div>
            ))}
          </div>
          <p style={{ marginTop: 14, fontSize: 12, color: '#888', lineHeight: 1.5 }}>
            {i18n.t('publicPages.pricingLegal.note')}{' '}
            <Link to="/refund" style={{ color: '#222', textDecoration: 'underline', textUnderlineOffset: 2 }}>
              {i18n.t('publicPages.footer.refund')}
            </Link>
          </p>
        </motion.section>

        {/* ── Calculator ── */}
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          style={{ paddingBottom: 80 }}
        >
          <div className="section-head">
            <div><div className="lv-kicker"><span className="dot" />{tx.calcKicker}</div></div>
            <div>
              <h2 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 'clamp(28px, 3.5vw, 48px)', fontWeight: 500, letterSpacing: '-0.028em', lineHeight: 1.05, color: '#222' }}>{tx.calcTitle}</h2>
              <p style={{ marginTop: 18, color: '#555', fontSize: 15.5, maxWidth: 500, lineHeight: 1.55 }}>{tx.calcSub}</p>
            </div>
          </div>
          <Calculator period={period} lang={lang} />
        </motion.section>

        {/* ── ИИ и модули: все платные позиции с ценой (финмодель 2026-11-22) ── */}
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          style={{ paddingBottom: 80 }}
        >
          <div className="section-head">
            <div><div className="lv-kicker"><span className="dot" />{lang === 'en' ? 'AI & MODULES' : lang === 'tr' ? 'YAPAY ZEKÂ VE MODÜLLER' : lang === 'uk' ? 'ШІ ТА МОДУЛІ' : 'ИИ И МОДУЛИ'}</div></div>
            <div>
              <h2 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 'clamp(28px, 3.5vw, 48px)', fontWeight: 500, letterSpacing: '-0.028em', lineHeight: 1.05, color: '#222' }}>
                {lang === 'en' ? 'Add only what you use.' : lang === 'tr' ? 'Sadece kullandığınızı ekleyin.' : lang === 'uk' ? 'Підключайте лише те, що потрібно.' : 'Подключайте только то, что нужно.'}
              </h2>
              <p style={{ marginTop: 18, color: '#555', fontSize: 15.5, maxWidth: 560, lineHeight: 1.55 }}>
                {lang === 'en'
                  ? 'Prices per month, in euros. Everything goes into one invoice with the plan; adding mid-period costs only the remaining days. Every AI product has a monthly limit — no unlimited AI.'
                  : lang === 'tr'
                    ? 'Aylık fiyatlar, euro. Hepsi planla tek faturada; dönem ortasında ekleme yalnızca kalan günler kadar. Her yapay zekâ ürününün aylık limiti vardır.'
                    : lang === 'uk'
                      ? 'Ціни на місяць, у євро. Усе потрапляє в один рахунок із тарифом; підключення посеред періоду — лише за дні, що залишилися. Кожен ШІ-продукт має місячний ліміт — безлімітного ШІ немає.'
                      : 'Цены в месяц, в евро. Всё попадает в один счёт с тарифом; подключение посреди периода — только за оставшиеся дни. У каждого ИИ-продукта месячный лимит — безлимитного ИИ нет.'}
              </p>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', border: '1px solid #e7e7e7', borderRadius: 12, overflow: 'hidden' }}>
            {(lang === 'en'
              ? [
                  ['AI employee', `€${LIVE.items.ai_employee}`, '500 dialogs · +1,000 for €120'],
                  ['AI department (3 agents + knowledge base)', `€${LIVE.items.ai_department}`, '2,000 tasks · +1,000 for €90'],
                  ['AI office (up to 10 agents + BI)', `€${LIVE.items.ai_office}`, '6,000 tasks · +1,000 for €80'],
                  ['AI assistant', `€${LIVE.items.ai_copilot} / user`, '300 requests per user · included in Enterprise'],
                  ['Bookings / online appointments', `€${LIVE.items.bookings}`, 'with online payment'],
                  ['Hotel PMS', `€${LIVE.items.pms} / room`, `min €${LIVE.pmsMin} · 100 rooms = €${LIVE.items.pms * 100}`],
                  ['Reviews & reputation', `€${LIVE.items.reviews} / property`, 'collection, AI replies, complaint analytics'],
                  ['Social media', `€${LIVE.items.smm}`, 'content plan + publishing'],
                  ['Client accounts', `€${LIVE.items.client_accounts}`, 'included in Enterprise'],
                  ['IP telephony', `€${LIVE.items.telephony}`, 'calls, recording, transcription'],
                  ['AI department setup', '€390 one-off', 'AI office — €790'],
                  ['CRM implementation', '€150 one-off', 'Enterprise €490 · Ultimate from €990'],
                ]
              : lang === 'uk'
                ? [
                    ['ШІ-співробітник', `€${LIVE.items.ai_employee}`, '500 діалогів · +1 000 за €120'],
                    ['ШІ-відділ (3 агенти + база знань)', `€${LIVE.items.ai_department}`, '2 000 задач · +1 000 за €90'],
                    ['ШІ-офіс (до 10 агентів + BI)', `€${LIVE.items.ai_office}`, '6 000 задач · +1 000 за €80'],
                    ['ШІ-асистент', `€${LIVE.items.ai_copilot} / корист.`, '300 запитів на корист. · в Enterprise включено'],
                    ['Бронювання / онлайн-запис', `€${LIVE.items.bookings}`, 'з онлайн-оплатою'],
                    ['PMS для готелю', `€${LIVE.items.pms} / номер`, `мін. €${LIVE.pmsMin} · 100 номерів = €${LIVE.items.pms * 100}`],
                    ['Відгуки та репутація', `€${LIVE.items.reviews} / об'єкт`, 'збір відгуків, відповіді ШІ, аналітика скарг'],
                    ['Соцмережі', `€${LIVE.items.smm}`, 'контент-план + публікації'],
                    ['Рахунки клієнтів', `€${LIVE.items.client_accounts}`, 'в Enterprise включено'],
                    ['IP-телефонія', `€${LIVE.items.telephony}`, 'дзвінки, запис, розшифровка'],
                    ['Налаштування ШІ-відділу', '€390 разово', 'ШІ-офіс — €790'],
                    ['Впровадження CRM', '€150 разово', 'Enterprise €490 · Ultimate від €990'],
                  ]
              : lang === 'tr'
                ? [
                    ['Yapay zekâ çalışanı', `€${LIVE.items.ai_employee}`, '500 diyalog · +1.000 için €120'],
                    ['Yapay zekâ departmanı (3 ajan + bilgi tabanı)', `€${LIVE.items.ai_department}`, '2.000 görev · +1.000 için €90'],
                    ['Yapay zekâ ofisi (10 ajana kadar + BI)', `€${LIVE.items.ai_office}`, '6.000 görev · +1.000 için €80'],
                    ['Yapay zekâ asistanı', `kullanıcı başı €${LIVE.items.ai_copilot}`, 'kullanıcı başı 300 istek · Enterprise\'ta dahil'],
                    ['Rezervasyon / online randevu', `€${LIVE.items.bookings}`, 'online ödeme ile'],
                    ['Otel PMS', `oda başı €${LIVE.items.pms}`, `min €${LIVE.pmsMin} · 100 oda = €${LIVE.items.pms * 100}`],
                    ['Yorumlar ve itibar', `tesis başı €${LIVE.items.reviews}`, 'toplama, yapay zekâ yanıtları, şikâyet analizi'],
                    ['Sosyal medya', `€${LIVE.items.smm}`, 'içerik planı + yayın'],
                    ['Müşteri hesapları', `€${LIVE.items.client_accounts}`, 'Enterprise\'ta dahil'],
                    ['IP telefon', `€${LIVE.items.telephony}`, 'arama, kayıt, transkripsiyon'],
                    ['Yapay zekâ departmanı kurulumu', '€390 tek seferlik', 'yapay zekâ ofisi — €790'],
                    ['CRM kurulumu', '€150 tek seferlik', 'Enterprise €490 · Ultimate €990\'dan'],
                  ]
                : [
                    ['ИИ-сотрудник', `€${LIVE.items.ai_employee}`, '500 диалогов · +1 000 за €120'],
                    ['ИИ-отдел (3 агента + база знаний)', `€${LIVE.items.ai_department}`, '2 000 задач · +1 000 за €90'],
                    ['ИИ-офис (до 10 агентов + BI)', `€${LIVE.items.ai_office}`, '6 000 задач · +1 000 за €80'],
                    ['ИИ-ассистент', `€${LIVE.items.ai_copilot} / польз.`, '300 запросов на польз. · в Enterprise включён'],
                    ['Бронирование / онлайн-запись', `€${LIVE.items.bookings}`, 'с онлайн-оплатой'],
                    ['PMS для отеля', `€${LIVE.items.pms} / номер`, `мин. €${LIVE.pmsMin} · 100 номеров = €${LIVE.items.pms * 100}`],
                    ['Отзывы и репутация', `€${LIVE.items.reviews} / объект`, 'сбор отзывов, ответы ИИ, аналитика жалоб'],
                    ['Соцсети', `€${LIVE.items.smm}`, 'контент-план + публикации'],
                    ['Счета клиентов', `€${LIVE.items.client_accounts}`, 'в Enterprise включены'],
                    ['IP-телефония', `€${LIVE.items.telephony}`, 'звонки, запись, расшифровка'],
                    ['Настройка ИИ-отдела', '€390 разово', 'ИИ-офис — €790'],
                    ['Внедрение CRM', '€150 разово', 'Enterprise €490 · Ultimate от €990'],
                  ]
            ).map(([name, price, note]) => (
              <div key={name} style={{ padding: '22px 24px', borderRight: '1px solid #e7e7e7', borderBottom: '1px solid #e7e7e7' }}>
                <div style={{ fontSize: 14, fontWeight: 500, color: '#222' }}>{name}</div>
                <div style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 24, fontWeight: 500, color: '#222', marginTop: 8 }}>
                  {price}
                  {!/разово|one-off|tek seferlik/.test(price) ? <span style={{ fontSize: 13, color: '#888', marginLeft: 4 }}>{tx.perMonth}</span> : null}
                </div>
                <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: '#888', marginTop: 6 }}>{note}</div>
              </div>
            ))}
          </div>
        </motion.section>

        {/* ── Comparison ── */}
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          style={{ paddingBottom: 80 }}
        >
          <div className="section-head">
            <div><div className="lv-kicker"><span className="dot" />{tx.cmpKicker}</div></div>
            <div>
              <h2 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 'clamp(28px, 3.5vw, 48px)', fontWeight: 500, letterSpacing: '-0.028em', lineHeight: 1.05, color: '#222' }}>{tx.cmpTitle}</h2>
              <p style={{ marginTop: 18, color: '#555', fontSize: 15.5, maxWidth: 500, lineHeight: 1.55 }}>{tx.cmpSub}</p>
            </div>
          </div>
          <div style={{ border: '1px solid #e7e7e7', borderRadius: 12, background: '#fff' }} className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th style={{ width: '36%' }}>{lang === 'ru' ? 'ПАРАМЕТР' : lang === 'tr' ? 'PARAMETRE' : 'FEATURE'}</th>
                  <th className="col-plan" style={{ textAlign: 'center' }}>Standard</th>
                  <th className="col-plan" style={{ textAlign: 'center' }}>Professional</th>
                  <th className="col-plan col-featured" style={{ textAlign: 'center' }}>Enterprise</th>
                  <th className="col-plan" style={{ textAlign: 'center' }}>Ultimate</th>
                </tr>
              </thead>
              <tbody>
                {cmpSections.map(sec => (
                  <React.Fragment key={sec.name}>
                    <tr className="section-row"><td colSpan={5}>{sec.name}</td></tr>
                    {sec.rows.map((r, i) => (
                      <tr key={i}>
                        <td className="feat-col">{r.f}{r.d && <span className="desc">{r.d}</span>}</td>
                        {r.vals.map((v, vi) => (
                          <td key={vi} className={`center${vi === 2 ? ' col-featured-bg' : ''}`}>{renderCell(v)}</td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </motion.section>

        {/* ── FAQ ── */}
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          style={{ paddingBottom: 80 }}
        >
          <div className="section-head">
            <div><div className="lv-kicker"><span className="dot" />{tx.faqKicker}</div></div>
            <div>
              <h2 style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 'clamp(28px, 3.5vw, 48px)', fontWeight: 500, letterSpacing: '-0.028em', lineHeight: 1.05, color: '#222' }}>{tx.faqTitle}</h2>
              <p style={{ marginTop: 18, color: '#555', fontSize: 15.5, lineHeight: 1.55 }}>
                {tx.faqSub}
                <Link to="/faq" style={{ textDecoration: 'underline', color: '#222' }}>{tx.faqLink}</Link>
                {tx.faqOr}
              </p>
            </div>
          </div>
          <div className="faq-grid">
            {faqs.map((f, i) => (
              <div key={i} className="faq-item">
                <div style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 17, fontWeight: 500, letterSpacing: '-0.01em', marginBottom: 10, color: '#222' }}>{f.q}</div>
                <div style={{ fontSize: 13.5, color: '#555', lineHeight: 1.6 }}>{f.a}</div>
              </div>
            ))}
          </div>
        </motion.section>

        {/* ── CTA strip ── */}
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          style={{ paddingBottom: 80 }}
        >
          <div className="cta-strip">
            <div>
              <div className="lv-kicker"><span className="dot" />{tx.ctaKicker}</div>
              <div style={{ fontFamily: "'Inter Tight', sans-serif", fontSize: 'clamp(26px, 3vw, 38px)', fontWeight: 500, letterSpacing: '-0.02em', marginTop: 12, lineHeight: 1.1, maxWidth: 560, color: '#222' }}>
                {tx.ctaTitle}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Link to="/?mode=signup" className="lv-btn lv-btn-primary lv-btn-lg">
                {tx.ctaCreate} <ArrowIcon />
              </Link>
              <Link to="/contact" className="lv-btn lv-btn-lg">
                {tx.ctaDemo}
              </Link>
            </div>
          </div>
        </motion.section>

      </div>

      <PublicFooter />
    </div>
  );
}
