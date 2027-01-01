export interface PageMeta {
  title: string;
  description: string;
  ogImage?: string;
}

export const SEO_META: Record<string, PageMeta> = {
  '/': {
    title: 'Lumiva CRM — современная CRM-система для бизнеса',
    description: 'Управляйте сделками, клиентами и командой в одном месте. Автоматизация, аналитика, интеграции.',
    ogImage: '/og-image.png',
  },
  '/pricing': {
    title: 'Тарифы — Lumiva CRM',
    description: 'Выберите подходящий тариф. Начните бесплатно и масштабируйтесь по мере роста.',
  },
  '/features': {
    title: 'Возможности — Lumiva CRM',
    description: 'Воронки продаж, автоматизация, аналитика, email-рассылки и многое другое.',
  },
  '/about': {
    title: 'О нас — Lumiva CRM',
    description: 'Команда Lumiva создаёт инструменты для роста бизнеса.',
  },
  '/blog': {
    title: 'Блог — Lumiva CRM',
    description: 'Статьи о продажах, маркетинге и управлении клиентами.',
  },
  '/contact': {
    title: 'Контакты — Lumiva CRM',
    description: 'Свяжитесь с нашей командой. Ответим на вопросы и поможем с запуском.',
  },
  '/faq': {
    title: 'Частые вопросы — Lumiva CRM',
    description: 'Ответы на популярные вопросы о работе с Lumiva CRM.',
  },
  '/privacy': {
    title: 'Политика конфиденциальности — Lumiva CRM',
    description: 'Как мы обрабатываем и защищаем ваши данные.',
  },
  '/terms': {
    title: 'Условия использования — Lumiva CRM',
    description: 'Условия предоставления услуг платформы Lumiva CRM.',
  },
  '/changelog': {
    title: 'Список изменений — Lumiva CRM',
    description: 'История обновлений и новых функций платформы.',
  },
  '/integrations/claude': {
    title: 'Lumiva CRM в Claude — подключение',
    description: 'Как подключить Lumiva CRM к Claude: адрес сервера, вход, примеры вопросов и права доступа.',
  },
  '/integrations': {
    title: 'Интеграции — Lumiva CRM',
    description: 'Подключите Lumiva CRM к вашим любимым сервисам: Telegram, WhatsApp, Google Sheets и другим.',
  },
};

/** Украинские заголовки и описания публичных страниц (2026-11-23) — ставятся на клиенте, когда язык сайта uk. */
export const SEO_META_UK: Record<string, PageMeta> = {
  '/': { title: 'Lumiva CRM — сучасна CRM-система для бізнесу', description: 'Керуйте угодами, клієнтами та командою в одному місці. Автоматизація, аналітика, інтеграції, ШІ-співробітники.' },
  '/pricing': { title: 'Тарифи — Lumiva CRM', description: 'Тарифи від €14 на місяць за компанію. 14 днів безкоштовно, без картки.' },
  '/features': { title: 'Можливості — Lumiva CRM', description: 'Воронки продажів, автоматизація, аналітика, email-розсилки та багато іншого.' },
  '/about': { title: 'Про нас — Lumiva CRM', description: 'Команда Lumiva створює інструменти для зростання бізнесу.' },
  '/blog': { title: 'Блог — Lumiva CRM', description: 'Статті про продажі, маркетинг і керування клієнтами.' },
  '/contact': { title: 'Контакти — Lumiva CRM', description: "Зв'яжіться з нашою командою. Відповімо на питання та допоможемо із запуском." },
  '/faq': { title: 'Часті питання — Lumiva CRM', description: 'Відповіді на популярні питання про роботу з Lumiva CRM.' },
  '/privacy': { title: 'Політика конфіденційності — Lumiva CRM', description: 'Як ми обробляємо та захищаємо ваші дані.' },
  '/terms': { title: 'Угода користувача — Lumiva CRM', description: 'Умови надання послуг платформи Lumiva CRM.' },
  '/refund': { title: 'Політика повернень — Lumiva CRM', description: 'Коли і як ми повертаємо гроші за Lumiva CRM.' },
  '/security': { title: 'Безпека — Lumiva CRM', description: 'Як влаштований захист даних у Lumiva CRM.' },
  '/compare': { title: 'Чому Lumiva — Lumiva CRM', description: 'Що відрізняє Lumiva від типової CRM для малого й середнього бізнесу.' },
  '/changelog': { title: 'Список змін — Lumiva CRM', description: 'Історія оновлень і нових функцій платформи.' },
  '/integrations/claude': { title: 'Lumiva CRM у Claude — підключення', description: 'Як підключити Lumiva CRM до Claude: адреса сервера, вхід, приклади запитань і права доступу.' },
  '/integrations': { title: 'Інтеграції — Lumiva CRM', description: 'Підключіть Lumiva CRM до ваших сервісів: Telegram, WhatsApp, Google Sheets та інших.' },
};
