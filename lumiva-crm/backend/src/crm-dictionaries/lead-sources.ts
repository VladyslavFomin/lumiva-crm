// src/crm-dictionaries/lead-sources.ts
/**
 * Источники лидов (справочник lead_source). В leads.source исторически пишется свободная строка
 * (~15 мест создания: 'web', 'online-chat', 'ai_assistant', 'email_calendar_invite'…), и код модулей
 * местами сравнивает её напрямую. Поэтому записи НЕ переписываем: встроенный источник — это канал,
 * к которому сводятся его варианты написания (aliases). Свои источники компании хранятся ключом c_…
 * Всё, что не узнали, — «Другое» (в интерфейсе рядом видно исходное значение).
 */
export const BUILT_IN_LEAD_SOURCES: Array<{ key: string; color: string; aliases: string[] }> = [
  { key: 'website', color: '#3b82f6', aliases: ['web', 'site', 'form', 'forms', 'wc', 'woocommerce', 'storefront', 'embed', 'embed_form', 'webform', 'web_form', 'landing', 'home', 'tilda', 'wordpress'] },
  { key: 'online_chat', color: '#06b6d4', aliases: ['online-chat', 'chat', 'widget', 'support_chat', 'live_chat'] },
  { key: 'whatsapp', color: '#22c55e', aliases: ['wa', 'whatsapp_cloud', 'whatsapp-cloud'] },
  { key: 'telegram', color: '#0ea5e9', aliases: ['tg'] },
  { key: 'instagram', color: '#d946ef', aliases: ['ig', 'instagram_dm'] },
  { key: 'email', color: '#6366f1', aliases: ['mail', 'gmail', 'outlook', 'imap', 'email_calendar_invite', 'email_calendar_invites'] },
  { key: 'sms', color: '#14b8a6', aliases: [] },
  { key: 'phone', color: '#f97316', aliases: ['call', 'calls', 'voice', 'twilio', 'telephony'] },
  { key: 'ads', color: '#eab308', aliases: ['marketing', 'meta_ads', 'facebook', 'fb', 'google_ads', 'yandex', 'yandex_direct', 'vk', 'vk_ads'] },
  { key: 'booking', color: '#8b5cf6', aliases: ['bookings', 'reservation', 'hotel', 'hotels', 'tour_operator'] },
  { key: 'media', color: '#ec4899', aliases: [] },
  { key: 'referral', color: '#10b981', aliases: ['recommendation', 'partner'] },
  { key: 'manual', color: '#64748b', aliases: ['crm'] },
  { key: 'import', color: '#94a3b8', aliases: ['file', 'excel', 'csv', 'amocrm', 'bitrix24', 'migration'] },
  { key: 'api', color: '#475569', aliases: ['public_api', 'push_api', 'zapier', 'make', 'webhook', 'n8n'] },
  { key: 'ai', color: '#a855f7', aliases: ['ai_assistant', 'ai_employee', 'ai_consultant', 'proactive'] },
  { key: 'other', color: '#a1a1aa', aliases: [] },
];

/** Эти нельзя скрыть: «Вручную» ставит карточка CRM, «Другое» — всё неопознанное. */
export const UNHIDEABLE_LEAD_SOURCES = new Set(['manual', 'other']);

/** Источники импорта: общее правило приёма («все источники») к ним не применяется — только явное. */
export const IMPORT_LEAD_SOURCES = new Set(['import']);

const ALIAS_TO_KEY = new Map<string, string>();
for (const s of BUILT_IN_LEAD_SOURCES) {
  ALIAS_TO_KEY.set(s.key, s.key);
  for (const a of s.aliases) ALIAS_TO_KEY.set(a, s.key);
}

const norm = (raw: string) => raw.trim().toLowerCase().replace(/\s+/g, '_');

/** Ключ источника по значению leads.source. customKeys — свои источники компании (c_…). */
export function leadSourceKey(raw: string | null | undefined, customKeys?: Set<string>): string {
  const v = String(raw ?? '').trim();
  if (!v) return 'manual';
  if (customKeys?.has(v)) return v;
  return ALIAS_TO_KEY.get(norm(v)) ?? 'other';
}

/** Все сырые значения leads.source, которые считаются этим встроенным источником (для SQL-фильтров). */
export function leadSourceRawValues(key: string): string[] {
  const s = BUILT_IN_LEAD_SOURCES.find((x) => x.key === key);
  return s ? [s.key, ...s.aliases] : [key];
}

/** Названия встроенных источников на сервере (ИИ, отчёты) — те же, что во фронте (crm.leads.sources.*). */
export const LEAD_SOURCE_LABELS: Record<'ru' | 'en' | 'tr', Record<string, string>> = {
  ru: { website: 'Сайт', online_chat: 'Онлайн-чат', whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', email: 'Почта', sms: 'SMS', phone: 'Звонок', ads: 'Реклама', booking: 'Бронирование', media: 'Медиа', referral: 'Рекомендация', manual: 'Вручную', import: 'Импорт', api: 'API и интеграции', ai: 'ИИ-ассистент', other: 'Другое' },
  en: { website: 'Website', online_chat: 'Online chat', whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', email: 'Email', sms: 'SMS', phone: 'Phone call', ads: 'Ads', booking: 'Booking', media: 'Media', referral: 'Referral', manual: 'Manual', import: 'Import', api: 'API & integrations', ai: 'AI assistant', other: 'Other' },
  tr: { website: 'Web sitesi', online_chat: 'Canlı sohbet', whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', email: 'E-posta', sms: 'SMS', phone: 'Telefon', ads: 'Reklam', booking: 'Rezervasyon', media: 'Medya', referral: 'Tavsiye', manual: 'Manuel', import: 'İçe aktarma', api: 'API ve entegrasyonlar', ai: 'Yapay zekâ asistanı', other: 'Diğer' },
};
