/* Публичная инструкция «Lumiva CRM в Claude» (ru/en/tr/uk) — она же Documentation URL в каталоге Claude.
 * Состав доступа должен совпадать с backend/src/mcp/mcp.catalog.ts. */

type Lang = 'ru' | 'en' | 'tr' | 'uk';

export type ClaudeIntegrationText = {
  title: string;
  subtitle: string;
  connectT: string;
  connect: string[];
  urlLabel: string;
  codeT: string;
  codeHint: string;
  domainT: string;
  domain: string[];
  examplesT: string;
  examples: Array<[string, string]>;
  accessT: string;
  read: string;
  readItems: string;
  write: string;
  writeItems: string;
  never: string;
  neverItems: string;
  safetyT: string;
  safety: string[];
  helpT: string;
  help: Array<[string, string]>;
  support: string;
  privacy: string;
};

const ru: ClaudeIntegrationText = {
  title: 'Lumiva CRM в Claude',
  subtitle: 'Спрашивайте о лидах, сделках, бронях и рекламе обычными словами — Claude возьмёт ответ из вашей CRM.',
  connectT: 'Как подключить',
  connect: [
    'В Claude откройте Connectors → Add → Add custom connector.',
    'Вставьте адрес сервера, нажмите Add, затем Connect.',
    'Откроется CRM. Войдите, выберите «Только чтение» или «Чтение и запись» и нажмите «Разрешить».',
  ],
  urlLabel: 'Адрес сервера',
  codeT: 'Claude Code',
  codeHint: 'Выполните команду, затем введите /mcp и войдите в CRM.',
  domainT: 'Если CRM открывается на домене вашей компании',
  domain: [
    'Используйте адрес со своим доменом, например https://crm.company.com/v1/mcp. Точный адрес показан в CRM: профиль → «Claude».',
    'Если вы подключились по общему адресу, на странице входа впишите домен своей CRM вместо ключа клиента.',
  ],
  examplesT: 'Что можно спросить',
  examples: [
    ['Какие брони заезжают завтра?', 'Claude найдёт резервации отеля по дате заезда.'],
    ['Сравни расходы на рекламу и ROI по каналам за прошлый месяц.', 'Claude соберёт маркетинговый отчёт из CRM.'],
    ['Создай лид: Анна Келлер, anna@example.com, интересует номер на июль.', 'Claude добавит лид, если вы разрешили запись.'],
    ['Какие сделки сейчас в работе и на какую сумму?', 'Claude покажет сделки и сводку по воронке.'],
  ],
  accessT: 'Что доступно',
  read: 'Чтение',
  readItems: 'маркетинг, лиды и встречи, контакты, компании, проекты, задачи, заметки, сделки, продажи, резервации отелей, отзывы, бронирования услуг, список сотрудников',
  write: 'Запись, если вы её разрешили',
  writeItems: 'лиды, встречи, контакты, проекты, задачи, сделки, заметки',
  never: 'Недоступно',
  neverItems: 'удаление записей, письма и рассылки, цены и закрытие продаж, создание броней, паспортные данные гостей',
  safetyT: 'Безопасность',
  safety: [
    'Claude видит только то, что видите вы: действуют ваша роль, личные права и видимость данных.',
    'Каждое изменение записывается в журнал CRM.',
    'Отключить доступ можно в любой момент: профиль → «Claude» → «Отозвать».',
  ],
  helpT: 'Если что-то не работает',
  help: [
    ['Claude не видит нужный раздел', 'Раздел выключен для компании или у вас нет прав на него. Обратитесь к владельцу CRM.'],
    ['Claude не может создать или изменить запись', 'Подключение сделано в режиме «Только чтение» или закончился оплаченный период. Подключитесь заново с режимом «Чтение и запись».'],
    ['Доступ через API выключен', 'Владелец CRM может попросить включить его через поддержку.'],
  ],
  support: 'Поддержка',
  privacy: 'Политика конфиденциальности',
};

const en: ClaudeIntegrationText = {
  title: 'Lumiva CRM in Claude',
  subtitle: 'Ask about leads, deals, reservations and ad spend in plain language. Claude answers from your CRM.',
  connectT: 'How to connect',
  connect: [
    'In Claude, open Connectors → Add → Add custom connector.',
    'Paste the server URL, click Add, then Connect.',
    'The CRM opens. Sign in, choose “Read only” or “Read and write”, and click “Allow”.',
  ],
  urlLabel: 'Server URL',
  codeT: 'Claude Code',
  codeHint: 'Run the command, then type /mcp and sign in to the CRM.',
  domainT: 'If your CRM runs on your company domain',
  domain: [
    'Use the URL with your own domain, for example https://crm.company.com/v1/mcp. The exact URL is shown in the CRM: profile → “Claude”.',
    'If you connected through the shared URL, enter your CRM domain instead of the client key on the sign-in page.',
  ],
  examplesT: 'What you can ask',
  examples: [
    ['Which reservations check in tomorrow?', 'Claude finds hotel reservations by check-in date.'],
    ['Compare ad spend and ROI by channel for last month.', 'Claude builds a marketing report from CRM data.'],
    ['Create a lead: Anna Keller, anna@example.com, wants a room in July.', 'Claude adds the lead if you allowed write access.'],
    ['Which deals are open and what are they worth?', 'Claude shows the deals and a pipeline summary.'],
  ],
  accessT: 'What Claude can access',
  read: 'Read',
  readItems: 'marketing, leads and meetings, contacts, companies, projects, tasks, notes, deals, sales, hotel reservations, reviews, service bookings, staff list',
  write: 'Write, if you allow it',
  writeItems: 'leads, meetings, contacts, projects, tasks, deals, notes',
  never: 'Not available',
  neverItems: 'deleting records, emails and mailings, prices and stop-sales, creating reservations, guest passport data',
  safetyT: 'Security',
  safety: [
    'Claude sees only what you can see: your role, permissions and data visibility apply.',
    'Every change is recorded in the CRM audit log.',
    'You can disconnect at any time: profile → “Claude” → “Revoke”.',
  ],
  helpT: 'Troubleshooting',
  help: [
    ['Claude cannot see a section', 'The section is turned off for your company, or you have no permission for it. Contact the CRM owner.'],
    ['Claude cannot create or change a record', 'The connection is read-only, or the paid period has ended. Reconnect and choose “Read and write”.'],
    ['API access is turned off', 'The CRM owner can ask support to turn it on.'],
  ],
  support: 'Support',
  privacy: 'Privacy policy',
};

const tr: ClaudeIntegrationText = {
  title: 'Claude içinde Lumiva CRM',
  subtitle: 'Leadleri, anlaşmaları, rezervasyonları ve reklam harcamalarını günlük dille sorun. Claude yanıtı CRM\'inizden alır.',
  connectT: 'Nasıl bağlanır',
  connect: [
    'Claude\'da Connectors → Add → Add custom connector yolunu açın.',
    'Sunucu adresini yapıştırın, Add, ardından Connect düğmesine tıklayın.',
    'CRM açılır. Giriş yapın, “Yalnızca okuma” veya “Okuma ve yazma” seçin ve “İzin ver”e tıklayın.',
  ],
  urlLabel: 'Sunucu adresi',
  codeT: 'Claude Code',
  codeHint: 'Komutu çalıştırın, ardından /mcp yazıp CRM\'e giriş yapın.',
  domainT: 'CRM şirketinizin alan adında açılıyorsa',
  domain: [
    'Kendi alan adınızı içeren adresi kullanın, örneğin https://crm.company.com/v1/mcp. Tam adres CRM\'de gösterilir: profil → “Claude”.',
    'Ortak adresle bağlandıysanız giriş sayfasında istemci anahtarı yerine CRM alan adınızı yazın.',
  ],
  examplesT: 'Neler sorabilirsiniz',
  examples: [
    ['Yarın hangi rezervasyonlar giriş yapıyor?', 'Claude otel rezervasyonlarını giriş tarihine göre bulur.'],
    ['Geçen ayın reklam harcamasını ve ROI değerini kanallara göre karşılaştır.', 'Claude CRM verilerinden pazarlama raporu hazırlar.'],
    ['Lead oluştur: Anna Keller, anna@example.com, temmuz için oda istiyor.', 'Yazma izni verdiyseniz Claude leadi ekler.'],
    ['Hangi anlaşmalar açık ve toplam tutarları ne kadar?', 'Claude anlaşmaları ve huni özetini gösterir.'],
  ],
  accessT: 'Claude nelere erişebilir',
  read: 'Okuma',
  readItems: 'pazarlama, leadler ve toplantılar, kişiler, şirketler, projeler, görevler, notlar, anlaşmalar, satışlar, otel rezervasyonları, yorumlar, hizmet randevuları, çalışan listesi',
  write: 'İzin verirseniz yazma',
  writeItems: 'leadler, toplantılar, kişiler, projeler, görevler, anlaşmalar, notlar',
  never: 'Erişilemez',
  neverItems: 'kayıt silme, e-posta ve toplu gönderim, fiyatlar ve satış kapatma, rezervasyon oluşturma, misafir pasaport bilgileri',
  safetyT: 'Güvenlik',
  safety: [
    'Claude yalnızca sizin gördüklerinizi görür: rolünüz, izinleriniz ve veri görünürlüğünüz geçerlidir.',
    'Her değişiklik CRM günlüğüne kaydedilir.',
    'Erişimi istediğiniz zaman kapatabilirsiniz: profil → “Claude” → “İptal et”.',
  ],
  helpT: 'Bir sorun varsa',
  help: [
    ['Claude bir bölümü görmüyor', 'Bölüm şirketiniz için kapalı veya bu bölüme izniniz yok. CRM sahibine başvurun.'],
    ['Claude kayıt oluşturamıyor veya değiştiremiyor', 'Bağlantı yalnızca okuma modunda veya ödenen süre bitmiş. “Okuma ve yazma” seçerek yeniden bağlanın.'],
    ['API erişimi kapalı', 'CRM sahibi destek ekibinden açılmasını isteyebilir.'],
  ],
  support: 'Destek',
  privacy: 'Gizlilik politikası',
};

const uk: ClaudeIntegrationText = {
  title: 'Lumiva CRM у Claude',
  subtitle: 'Запитуйте про ліди, угоди, бронювання та рекламу звичайними словами — Claude візьме відповідь із вашої CRM.',
  connectT: 'Як підключити',
  connect: [
    'У Claude відкрийте Connectors → Add → Add custom connector.',
    'Вставте адресу сервера, натисніть Add, потім Connect.',
    'Відкриється CRM. Увійдіть, виберіть «Лише читання» або «Читання і запис» і натисніть «Дозволити».',
  ],
  urlLabel: 'Адреса сервера',
  codeT: 'Claude Code',
  codeHint: 'Виконайте команду, потім введіть /mcp і увійдіть у CRM.',
  domainT: 'Якщо CRM відкривається на домені вашої компанії',
  domain: [
    'Використовуйте адресу зі своїм доменом, наприклад https://crm.company.com/v1/mcp. Точну адресу показано в CRM: профіль → «Claude».',
    'Якщо ви підключилися за спільною адресою, на сторінці входу впишіть домен своєї CRM замість ключа клієнта.',
  ],
  examplesT: 'Що можна запитати',
  examples: [
    ['Які бронювання заїжджають завтра?', 'Claude знайде резервації готелю за датою заїзду.'],
    ['Порівняй витрати на рекламу та ROI за каналами за минулий місяць.', 'Claude збере маркетинговий звіт із CRM.'],
    ['Створи лід: Анна Келлер, anna@example.com, цікавить номер на липень.', 'Claude додасть лід, якщо ви дозволили запис.'],
    ['Які угоди зараз у роботі та на яку суму?', 'Claude покаже угоди та зведення за воронкою.'],
  ],
  accessT: 'Що доступно',
  read: 'Читання',
  readItems: 'маркетинг, ліди та зустрічі, контакти, компанії, проєкти, завдання, нотатки, угоди, продажі, резервації готелів, відгуки, бронювання послуг, список співробітників',
  write: 'Запис, якщо ви його дозволили',
  writeItems: 'ліди, зустрічі, контакти, проєкти, завдання, угоди, нотатки',
  never: 'Недоступно',
  neverItems: 'видалення записів, листи й розсилки, ціни та закриття продажів, створення бронювань, паспортні дані гостей',
  safetyT: 'Безпека',
  safety: [
    'Claude бачить лише те, що бачите ви: діють ваша роль, особисті права та видимість даних.',
    'Кожна зміна записується в журнал CRM.',
    'Вимкнути доступ можна будь-коли: профіль → «Claude» → «Відкликати».',
  ],
  helpT: 'Якщо щось не працює',
  help: [
    ['Claude не бачить потрібний розділ', 'Розділ вимкнено для компанії або у вас немає прав на нього. Зверніться до власника CRM.'],
    ['Claude не може створити або змінити запис', 'Підключення зроблено в режимі «Лише читання» або закінчився оплачений період. Підключіться знову в режимі «Читання і запис».'],
    ['Доступ через API вимкнено', 'Власник CRM може попросити підтримку ввімкнути його.'],
  ],
  support: 'Підтримка',
  privacy: 'Політика конфіденційності',
};

export const CLAUDE_INTEGRATION_T: Record<Lang, ClaudeIntegrationText> = { ru, en, tr, uk };
