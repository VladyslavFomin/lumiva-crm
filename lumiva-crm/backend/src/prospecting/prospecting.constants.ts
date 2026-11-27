/** Поиск клиентов (md/prospecting_plan.md). */
export const PROSPECTING_COMPONENT = 'marketing_prospecting';

/** Квоты на компанию в месяц: новые уникальные компании и отправленные письма. */
export const PROSPECTING_QUOTA = { foundPerMonth: 500, emailsPerMonth: 1500 } as const;

/** Условия Google Maps Platform: кроме placeId данные Places кэшируем не дольше 30 дней. */
export const GOOGLE_CACHE_DAYS = 30;

export const PROSPECT_STATUSES = ['new', 'queued', 'contacted', 'replied', 'not_interested', 'unsubscribed', 'bounced', 'skipped'] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
