/**
 * «Решения · Документы и подпись». Проверено по backend/src/esign (2026-11-16): шаблоны с метками {KEY} в группах
 * Клиент / Договор / Наша сторона (esign-keys.ts), 7 стартовых шаблонов (договор, счёт, акт, согласие, оферта,
 * доверенность, КП), мастер выпуска с предпросмотром, строки из Товаров и услуг бронирований (esign-items.ts),
 * сквозная нумерация (next-contract-no), PDF, отправка письмом с почты компании (TenantMailService), ссылка для
 * подписания /esign/:token: клиент вводит имя → в подписанный PDF записываются имя, время, IP и браузер; отказ;
 * отметка «просмотрен»; напоминания; дублирование; правка и удаление только черновика; связь с лидом/компанией/
 * проектом; подписанное КП → лид «выигран» с суммой + запись в истории; загрузка уже подписанных PDF в архив.
 * Это простая электронная подпись — НЕ квалифицированная ЭЦП / e-İmza; на странице так и сказано.
 */
import type { ModuleText } from './ModuleSolution';

const ru: ModuleText = {
  crumbs: ["Решения", "Документы и подпись"],
  kicker: "Решение · Документы и подпись",
  t1: "Договор из шаблона за минуту,",
  t2: "подпись клиента — по ссылке.",
  sub: "Договоры, счета, акты и коммерческие предложения собираются из шаблонов с данными клиента из CRM. Клиент открывает документ по ссылке и подписывает его, а подписанное КП само переводит лид в «выигран».",
  tryFree: "Попробовать 14 дней",
  demo: "Запросить демо",
  demoNote: "Пример на демо-данных",
  stats: [
    { v: "7", l: "готовых шаблонов: договор, счёт, акт, КП и другие" },
    { v: "3", l: "группы меток: клиент, договор, наша сторона" },
    { v: "4", l: "шага мастера — от шаблона до PDF" },
    { v: "1", l: "ссылка для клиента — без регистрации" },
  ],
  hero: {
    h: "Мои документы",
    rows: [
      ["КП № 2026-118 · ООО «Альфа»", "€4 800 · связано с лидом", "Подписан", "ok"],
      ["Договор № 2026-117 · Ozkan Tekstil", "Отправлен 14.11, открыт клиентом", "Просмотрен", "info"],
      ["Счёт № 2026-116 · Студия «Лён»", "Напоминание отправлено", "Ждёт подписи", "warn"],
      ["Акт № 2026-115 · Bright Media", "Черновик, можно править", "Черновик", "mute"],
      ["Оферта · Grand Travel", "Клиент отказался", "Отклонён", "bad"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Документы делаются копированием старого файла, а статус знает только менеджер.",
    d: "Менеджер открывает прошлый договор, меняет реквизиты вручную, пропускает одно поле, отправляет PDF почтой и ждёт ответа. Подписал ли клиент, открыл ли вообще — неизвестно, а сделка в CRM остаётся висеть. Lumiva собирает документ из шаблона и данных CRM, отправляет ссылку и показывает каждый шаг.",
  },
  rows: [
    {
      k: "Шаблоны",
      t: "Шаблон с метками вместо копирования старых файлов.",
      lede: "В шаблон вставляются метки — {COMPANY}, {CONTRACT_NO}, {AMOUNT} и другие. При выпуске документа они заполняются данными клиента из CRM и реквизитами вашей компании.",
      items: [
        { b: "Панель меток.", s: " Метки сгруппированы: клиент, договор, наша сторона — вставка в один клик." },
        { b: "Стартовые шаблоны.", s: " Договор, счёт, акт, согласие, оферта, доверенность и коммерческое предложение." },
        { b: "Позиции.", s: " Строки документа из каталога товаров и услуг бронирований, с ценой и количеством." },
        { b: "Нумерация.", s: " Номер договора подставляется следующим по порядку." },
      ],
      vis: {
        h: "Шаблон «Договор оказания услуг»",
        rows: [
          ["{COMPANY}", "ООО «Альфа»", "Клиент", "ok"],
          ["{TAX_ID}", "7701234567", "Клиент", "ok"],
          ["{CONTRACT_NO}", "2026-117 — следующий номер", "Договор", "ok"],
          ["{AMOUNT}", "€4 800 из позиций", "Договор", "ok"],
          ["{MANAGER}", "Не заполнено — метка останется", "Наша сторона", "warn"],
        ],
      },
    },
    {
      k: "Выпуск",
      t: "Мастер из четырёх шагов с живым предпросмотром.",
      lede: "Выберите шаблон и клиента, заполните то, чего нет в CRM, и сразу видите готовый документ: заполненные поля подсвечены зелёным, пустые — красным.",
      items: [
        { b: "Шаблон.", s: " Любой из ваших шаблонов или стартовых." },
        { b: "Клиент.", s: " Из лидов CRM — контакт и компания подставляются сами." },
        { b: "Поля договора.", s: " Сумма, даты и всё, чего нет в карточке клиента." },
        { b: "PDF.", s: " Готовый документ; черновик можно поправить до отправки." },
      ],
      vis: {
        h: "Выпуск документа",
        rows: [
          ["1. Шаблон", "Коммерческое предложение", "Готово", "ok"],
          ["2. Клиент", "ООО «Альфа» · лид #482", "Готово", "ok"],
          ["3. Поля", "Сумма €4 800, срок 30 дней", "Готово", "ok"],
          ["4. PDF", "2 страницы · готов к отправке", "Готово", "ok"],
        ],
      },
    },
    {
      k: "Подпись",
      t: "Клиент подписывает по ссылке — без регистрации.",
      lede: "Письмо с документом уходит с почты вашей компании. Клиент открывает ссылку, читает документ и подписывает, указав имя, — или отказывается. Вы видите каждый шаг.",
      items: [
        { b: "Статусы.", s: " Черновик, отправлен, просмотрен, подписан, отклонён." },
        { b: "Напоминания.", s: " Повторное письмо одной кнопкой, если клиент не ответил." },
        { b: "Подписанный PDF.", s: " В документ записываются имя подписавшего, дата, время, IP и браузер." },
        { b: "КП → сделка.", s: " Подписанное коммерческое предложение переводит лид в «выигран» и ставит сумму." },
      ],
      vis: {
        h: "КП № 2026-118",
        rows: [
          ["Отправлено", "С почты компании · 14.11, 10:02", "Отправлен", "info"],
          ["Открыто клиентом", "14.11, 10:47", "Просмотрен", "info"],
          ["Подписано: Иван Петров", "14.11, 11:05 · IP и браузер записаны", "Подписан", "ok"],
          ["Лид #482", "Статус «Выигран», сумма €4 800", "Обновлён", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Порядок",
    t: "Все документы — в одном месте и при деле.",
    items: [
      { ic: "leads", t: "Связь с CRM", d: "Документ привязан к лиду, компании или проекту и виден в их карточках." },
      { ic: "log", t: "Архив подписанного", d: "Загрузите PDF, подписанный на бумаге или в другой системе, — он хранится рядом с остальными." },
      { ic: "shield", t: "Защита черновика", d: "Правка и удаление — только до отправки: что увидел клиент, то и остаётся." },
      { ic: "grid", t: "Дублирование", d: "Похожий документ для другого клиента — копией за один клик." },
      { ic: "mail", t: "Почта компании", d: "Письма клиенту уходят с вашего подключённого ящика, а не с адреса платформы." },
      { ic: "users", t: "Права доступа", d: "Кто видит и выпускает документы, настраивается в правах сотрудников." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Первый документ — в день подключения.",
    n: "Шаг",
    items: [
      { t: "Реквизиты", d: "Заполните данные вашей компании для меток «Наша сторона»." },
      { t: "Шаблоны", d: "Возьмите стартовые или вставьте свои тексты с метками." },
      { t: "Выпуск", d: "Мастер собирает документ из данных лида." },
      { t: "Подпись", d: "Отправьте ссылку и следите за статусом." },
    ],
  },
  faq: {
    k: "Вопросы",
    t: "Частые вопросы о документах.",
    note: "Не нашли ответ? Напишите — разберём ваш случай.",
    write: "Написать нам",
    groups: [
      {
        g: "Подпись",
        items: [
          { q: "Это квалифицированная электронная подпись?", a: "Нет. Это простая электронная подпись: клиент подтверждает документ, указав имя, а система фиксирует время, IP и браузер. Для документов, где закон требует квалифицированную подпись (ЭЦП, e-İmza), её нужно ставить отдельно." },
          { q: "Нужно ли клиенту регистрироваться?", a: "Нет, документ открывается по личной ссылке из письма." },
          { q: "Что если клиент не согласен?", a: "Он может отклонить документ — статус изменится, и вы это увидите. Для КП отказ отмечается в истории лида." },
        ],
      },
      {
        g: "Шаблоны и данные",
        items: [
          { q: "Что будет, если какое-то поле не заполнено?", a: "В документе останется метка, например {MANAGER}, — её видно в предпросмотре, и документ можно дополнить до отправки." },
          { q: "Можно ли добавить товары в документ?", a: "Да, позиции берутся из каталога товаров или из услуг модуля бронирований." },
          { q: "Можно ли изменить отправленный документ?", a: "Нет — чтобы сохранить то, что видел клиент. Сделайте копию, исправьте и отправьте заново." },
          { q: "На каком языке шаблоны?", a: "Тексты шаблонов вы пишете сами на любом языке; интерфейс доступен на русском, английском и турецком." },
        ],
      },
    ],
  },
  more: { k: "Другие решения", t: "Что ещё есть в Lumiva." },
  cta: { k: "Начните сегодня", t: "Выпустите первый договор из шаблона за 14 дней пробного периода." },
};

const en: ModuleText = {
  crumbs: ["Solutions", "Documents and signing"],
  kicker: "Solution · Documents and signing",
  t1: "A contract from a template in a minute,",
  t2: "the client signs via a link.",
  sub: "Contracts, invoices, acts and quotes are built from templates with the client's data from the CRM. The client opens the document via a link and signs it, and a signed quote moves the lead to \"won\" by itself.",
  tryFree: "Try 14 days free",
  demo: "Request a demo",
  demoNote: "Demo data example",
  stats: [
    { v: "7", l: "ready templates: contract, invoice, act, quote and more" },
    { v: "3", l: "placeholder groups: client, contract, our side" },
    { v: "4", l: "wizard steps — from template to PDF" },
    { v: "1", l: "link for the client — no sign-up" },
  ],
  hero: {
    h: "My documents",
    rows: [
      ["Quote No. 2026-118 · Alfa LLC", "€4,800 · linked to a lead", "Signed", "ok"],
      ["Contract No. 2026-117 · Ozkan Tekstil", "Sent 14.11, opened by the client", "Viewed", "info"],
      ["Invoice No. 2026-116 · Len Studio", "Reminder sent", "Awaiting signature", "warn"],
      ["Act No. 2026-115 · Bright Media", "Draft, editable", "Draft", "mute"],
      ["Offer · Grand Travel", "The client declined", "Declined", "bad"],
    ],
  },
  prob: {
    k: "The problem",
    t: "Documents are made by copying an old file, and only the manager knows the status.",
    d: "A manager opens last month's contract, changes the details by hand, misses a field, emails the PDF and waits. Whether the client signed or even opened it is unknown, and the deal in the CRM just hangs. Lumiva builds the document from a template and CRM data, sends a link and shows every step.",
  },
  rows: [
    {
      k: "Templates",
      t: "Templates with placeholders instead of copying old files.",
      lede: "Placeholders go into the template — {COMPANY}, {CONTRACT_NO}, {AMOUNT} and others. When a document is issued, they are filled with the client's CRM data and your company details.",
      items: [
        { b: "Placeholder panel.", s: " Grouped into client, contract and our side — inserted in one click." },
        { b: "Starter templates.", s: " Contract, invoice, act, consent, offer, power of attorney and quote." },
        { b: "Line items.", s: " Document lines from the product catalog and booking services, with price and quantity." },
        { b: "Numbering.", s: " The next contract number is filled in automatically." },
      ],
      vis: {
        h: "\"Service agreement\" template",
        rows: [
          ["{COMPANY}", "Alfa LLC", "Client", "ok"],
          ["{TAX_ID}", "7701234567", "Client", "ok"],
          ["{CONTRACT_NO}", "2026-117 — next number", "Contract", "ok"],
          ["{AMOUNT}", "€4,800 from line items", "Contract", "ok"],
          ["{MANAGER}", "Empty — the placeholder stays", "Our side", "warn"],
        ],
      },
    },
    {
      k: "Issuing",
      t: "A four-step wizard with a live preview.",
      lede: "Pick a template and a client, fill in what the CRM doesn't have, and see the finished document right away: filled fields are highlighted green, empty ones red.",
      items: [
        { b: "Template.", s: " Any of your templates or the starter ones." },
        { b: "Client.", s: " From CRM leads — the contact and company fill in by themselves." },
        { b: "Contract fields.", s: " Amount, dates and anything not on the client's card." },
        { b: "PDF.", s: " A finished document; the draft can be edited before sending." },
      ],
      vis: {
        h: "Issue a document",
        rows: [
          ["1. Template", "Commercial quote", "Done", "ok"],
          ["2. Client", "Alfa LLC · lead #482", "Done", "ok"],
          ["3. Fields", "Amount €4,800, valid 30 days", "Done", "ok"],
          ["4. PDF", "2 pages · ready to send", "Done", "ok"],
        ],
      },
    },
    {
      k: "Signing",
      t: "The client signs via a link — no sign-up.",
      lede: "The email with the document is sent from your company mailbox. The client opens the link, reads the document and signs by entering their name — or declines. You see every step.",
      items: [
        { b: "Statuses.", s: " Draft, sent, viewed, signed, declined." },
        { b: "Reminders.", s: " A repeat email in one click if the client hasn't answered." },
        { b: "Signed PDF.", s: " The signer's name, date, time, IP and browser are recorded in the document." },
        { b: "Quote → deal.", s: " A signed quote moves the lead to \"won\" and sets the amount." },
      ],
      vis: {
        h: "Quote No. 2026-118",
        rows: [
          ["Sent", "From the company mailbox · 14.11, 10:02", "Sent", "info"],
          ["Opened by the client", "14.11, 10:47", "Viewed", "info"],
          ["Signed: Ivan Petrov", "14.11, 11:05 · IP and browser recorded", "Signed", "ok"],
          ["Lead #482", "Status \"Won\", amount €4,800", "Updated", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Order",
    t: "All documents in one place and put to use.",
    items: [
      { ic: "leads", t: "Linked to the CRM", d: "A document is linked to a lead, company or project and shown on their cards." },
      { ic: "log", t: "Signed archive", d: "Upload a PDF signed on paper or in another system — it is kept next to the rest." },
      { ic: "shield", t: "Draft protection", d: "Editing and deleting only before sending: what the client saw is what stays." },
      { ic: "grid", t: "Duplicate", d: "A similar document for another client — copied in one click." },
      { ic: "mail", t: "Company mailbox", d: "Emails to the client go from your connected mailbox, not the platform address." },
      { ic: "users", t: "Access rights", d: "Who sees and issues documents is set in staff permissions." },
    ],
  },
  steps: {
    k: "Getting started",
    t: "The first document on the day you connect.",
    n: "Step",
    items: [
      { t: "Company details", d: "Fill in your company data for the \"our side\" placeholders." },
      { t: "Templates", d: "Use the starter ones or paste your own texts with placeholders." },
      { t: "Issue", d: "The wizard builds the document from the lead's data." },
      { t: "Sign", d: "Send the link and follow the status." },
    ],
  },
  faq: {
    k: "Questions",
    t: "Frequently asked questions about documents.",
    note: "Didn't find an answer? Write to us — we'll look at your case.",
    write: "Write to us",
    groups: [
      {
        g: "Signing",
        items: [
          { q: "Is this a qualified electronic signature?", a: "No. It is a simple electronic signature: the client confirms the document by entering their name, and the system records the time, IP and browser. Where the law requires a qualified signature (such as e-İmza), it has to be applied separately." },
          { q: "Does the client need to sign up?", a: "No, the document opens via a personal link from the email." },
          { q: "What if the client disagrees?", a: "They can decline the document — the status changes and you see it. For quotes, the decline is noted in the lead's history." },
        ],
      },
      {
        g: "Templates and data",
        items: [
          { q: "What happens if a field is empty?", a: "The placeholder, such as {MANAGER}, stays in the document — it's visible in the preview, and you can complete it before sending." },
          { q: "Can I add products to a document?", a: "Yes, line items come from the product catalog or from booking module services." },
          { q: "Can I change a sent document?", a: "No — to keep exactly what the client saw. Make a copy, fix it and send it again." },
          { q: "What language are templates in?", a: "You write template texts yourself in any language; the interface is available in Russian, English and Turkish." },
        ],
      },
    ],
  },
  more: { k: "Other solutions", t: "What else Lumiva offers." },
  cta: { k: "Start today", t: "Issue your first contract from a template during a 14-day free trial." },
};

const tr: ModuleText = {
  crumbs: ["Çözümler", "Belgeler ve imza"],
  kicker: "Çözüm · Belgeler ve imza",
  t1: "Şablondan bir dakikada sözleşme,",
  t2: "müşteri bağlantıyla imzalar.",
  sub: "Sözleşmeler, faturalar, tutanaklar ve teklifler CRM'deki müşteri verileriyle şablonlardan oluşturulur. Müşteri belgeyi bağlantıyla açıp imzalar; imzalanan teklif lead'i kendiliğinden \"kazanıldı\" durumuna geçirir.",
  tryFree: "14 gün ücretsiz deneyin",
  demo: "Demo talep edin",
  demoNote: "Demo veri örneği",
  stats: [
    { v: "7", l: "hazır şablon: sözleşme, fatura, tutanak, teklif ve diğerleri" },
    { v: "3", l: "etiket grubu: müşteri, sözleşme, bizim taraf" },
    { v: "4", l: "sihirbaz adımı — şablondan PDF'e" },
    { v: "1", l: "müşteri için bağlantı — kayıt olmadan" },
  ],
  hero: {
    h: "Belgelerim",
    rows: [
      ["Teklif No. 2026-118 · Alfa Ltd.", "€4.800 · lead'e bağlı", "İmzalandı", "ok"],
      ["Sözleşme No. 2026-117 · Ozkan Tekstil", "14.11'de gönderildi, müşteri açtı", "Görüntülendi", "info"],
      ["Fatura No. 2026-116 · Len Stüdyo", "Hatırlatma gönderildi", "İmza bekliyor", "warn"],
      ["Tutanak No. 2026-115 · Bright Media", "Taslak, düzenlenebilir", "Taslak", "mute"],
      ["Teklif · Grand Travel", "Müşteri reddetti", "Reddedildi", "bad"],
    ],
  },
  prob: {
    k: "Sorun",
    t: "Belgeler eski dosya kopyalanarak hazırlanıyor, durumu yalnızca yönetici biliyor.",
    d: "Yönetici geçen ayın sözleşmesini açıyor, bilgileri elle değiştiriyor, bir alanı atlıyor, PDF'i e-postayla gönderip bekliyor. Müşteri imzaladı mı, açtı mı bilinmiyor; CRM'deki fırsat askıda kalıyor. Lumiva belgeyi şablondan ve CRM verilerinden oluşturur, bağlantı gönderir ve her adımı gösterir.",
  },
  rows: [
    {
      k: "Şablonlar",
      t: "Eski dosya kopyalamak yerine etiketli şablon.",
      lede: "Şablona etiketler eklenir — {COMPANY}, {CONTRACT_NO}, {AMOUNT} ve diğerleri. Belge düzenlenirken bunlar CRM'deki müşteri verileri ve şirket bilgilerinizle doldurulur.",
      items: [
        { b: "Etiket paneli.", s: " Müşteri, sözleşme ve bizim taraf olarak gruplu — tek tıkla eklenir." },
        { b: "Başlangıç şablonları.", s: " Sözleşme, fatura, tutanak, onay, teklif mektubu, vekaletname ve ticari teklif." },
        { b: "Kalemler.", s: " Ürün kataloğundan ve rezervasyon hizmetlerinden fiyat ve miktarla belge satırları." },
        { b: "Numaralandırma.", s: " Sıradaki sözleşme numarası kendiliğinden yazılır." },
      ],
      vis: {
        h: "\"Hizmet sözleşmesi\" şablonu",
        rows: [
          ["{COMPANY}", "Alfa Ltd.", "Müşteri", "ok"],
          ["{TAX_ID}", "7701234567", "Müşteri", "ok"],
          ["{CONTRACT_NO}", "2026-117 — sıradaki numara", "Sözleşme", "ok"],
          ["{AMOUNT}", "Kalemlerden €4.800", "Sözleşme", "ok"],
          ["{MANAGER}", "Boş — etiket kalır", "Bizim taraf", "warn"],
        ],
      },
    },
    {
      k: "Düzenleme",
      t: "Canlı önizlemeli dört adımlı sihirbaz.",
      lede: "Şablonu ve müşteriyi seçin, CRM'de olmayanları doldurun ve hazır belgeyi hemen görün: dolu alanlar yeşil, boşlar kırmızı vurgulanır.",
      items: [
        { b: "Şablon.", s: " Kendi şablonlarınızdan veya başlangıç şablonlarından biri." },
        { b: "Müşteri.", s: " CRM lead'lerinden — kişi ve şirket kendiliğinden gelir." },
        { b: "Sözleşme alanları.", s: " Tutar, tarihler ve müşteri kartında olmayan her şey." },
        { b: "PDF.", s: " Hazır belge; taslak göndermeden önce düzeltilebilir." },
      ],
      vis: {
        h: "Belge düzenleme",
        rows: [
          ["1. Şablon", "Ticari teklif", "Tamam", "ok"],
          ["2. Müşteri", "Alfa Ltd. · lead #482", "Tamam", "ok"],
          ["3. Alanlar", "Tutar €4.800, 30 gün geçerli", "Tamam", "ok"],
          ["4. PDF", "2 sayfa · gönderime hazır", "Tamam", "ok"],
        ],
      },
    },
    {
      k: "İmza",
      t: "Müşteri bağlantıyla imzalar — kayıt olmadan.",
      lede: "Belgeli e-posta şirketinizin posta kutusundan gider. Müşteri bağlantıyı açar, belgeyi okur ve adını yazarak imzalar — ya da reddeder. Her adımı görürsünüz.",
      items: [
        { b: "Durumlar.", s: " Taslak, gönderildi, görüntülendi, imzalandı, reddedildi." },
        { b: "Hatırlatmalar.", s: " Müşteri yanıt vermediyse tek tıkla tekrar e-posta." },
        { b: "İmzalı PDF.", s: " İmzalayanın adı, tarih, saat, IP ve tarayıcı belgeye yazılır." },
        { b: "Teklif → fırsat.", s: " İmzalanan teklif lead'i \"kazanıldı\" yapar ve tutarı yazar." },
      ],
      vis: {
        h: "Teklif No. 2026-118",
        rows: [
          ["Gönderildi", "Şirket posta kutusundan · 14.11, 10:02", "Gönderildi", "info"],
          ["Müşteri açtı", "14.11, 10:47", "Görüntülendi", "info"],
          ["İmzaladı: Ivan Petrov", "14.11, 11:05 · IP ve tarayıcı kaydedildi", "İmzalandı", "ok"],
          ["Lead #482", "Durum \"Kazanıldı\", tutar €4.800", "Güncellendi", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Düzen",
    t: "Tüm belgeler tek yerde ve işe yarar halde.",
    items: [
      { ic: "leads", t: "CRM bağlantısı", d: "Belge bir lead'e, şirkete veya projeye bağlıdır ve kartlarında görünür." },
      { ic: "log", t: "İmzalı arşiv", d: "Kağıtta veya başka sistemde imzalanmış PDF'i yükleyin — diğerlerinin yanında saklanır." },
      { ic: "shield", t: "Taslak koruması", d: "Düzenleme ve silme yalnızca göndermeden önce: müşteri ne gördüyse o kalır." },
      { ic: "grid", t: "Kopyalama", d: "Başka müşteri için benzer belge — tek tıkla kopya." },
      { ic: "mail", t: "Şirket posta kutusu", d: "Müşteriye e-postalar platform adresinden değil, bağlı posta kutunuzdan gider." },
      { ic: "users", t: "Erişim hakları", d: "Belgeleri kimin görüp düzenleyeceği personel yetkilerinde ayarlanır." },
    ],
  },
  steps: {
    k: "Başlangıç",
    t: "İlk belge bağlandığınız gün.",
    n: "Adım",
    items: [
      { t: "Şirket bilgileri", d: "\"Bizim taraf\" etiketleri için şirket verilerinizi doldurun." },
      { t: "Şablonlar", d: "Başlangıç şablonlarını kullanın veya kendi etiketli metinlerinizi ekleyin." },
      { t: "Düzenleme", d: "Sihirbaz belgeyi lead verilerinden oluşturur." },
      { t: "İmza", d: "Bağlantıyı gönderin ve durumu takip edin." },
    ],
  },
  faq: {
    k: "Sorular",
    t: "Belgeler hakkında sık sorulan sorular.",
    note: "Yanıt bulamadınız mı? Yazın — durumunuzu inceleyelim.",
    write: "Bize yazın",
    groups: [
      {
        g: "İmza",
        items: [
          { q: "Bu nitelikli elektronik imza mı?", a: "Hayır. Bu basit bir elektronik imzadır: müşteri adını yazarak belgeyi onaylar, sistem saati, IP'yi ve tarayıcıyı kaydeder. Yasanın nitelikli imza (e-İmza) istediği belgelerde bu ayrıca atılmalıdır." },
          { q: "Müşterinin kayıt olması gerekiyor mu?", a: "Hayır, belge e-postadaki kişisel bağlantıyla açılır." },
          { q: "Müşteri kabul etmezse?", a: "Belgeyi reddedebilir — durum değişir ve bunu görürsünüz. Tekliflerde ret lead geçmişine yazılır." },
        ],
      },
      {
        g: "Şablonlar ve veriler",
        items: [
          { q: "Bir alan boşsa ne olur?", a: "Belgede {MANAGER} gibi etiket kalır — önizlemede görünür ve göndermeden önce tamamlanabilir." },
          { q: "Belgeye ürün ekleyebilir miyim?", a: "Evet, kalemler ürün kataloğundan veya rezervasyon modülü hizmetlerinden gelir." },
          { q: "Gönderilen belgeyi değiştirebilir miyim?", a: "Hayır — müşterinin gördüğünü korumak için. Kopyalayın, düzeltin ve yeniden gönderin." },
          { q: "Şablonlar hangi dilde?", a: "Şablon metinlerini istediğiniz dilde kendiniz yazarsınız; arayüz Rusça, İngilizce ve Türkçe." },
        ],
      },
    ],
  },
  more: { k: "Diğer çözümler", t: "Lumiva'da başka neler var." },
  cta: { k: "Bugün başlayın", t: "14 günlük ücretsiz denemede ilk sözleşmenizi şablondan düzenleyin." },
};

const uk: ModuleText = {
  crumbs: ["Рішення", "Документи та підпис"],
  kicker: "Рішення · Документи та підпис",
  t1: "Договір із шаблону за хвилину,",
  t2: "підпис клієнта — за посиланням.",
  sub: "Договори, рахунки, акти та комерційні пропозиції збираються із шаблонів із даними клієнта з CRM. Клієнт відкриває документ за посиланням і підписує його, а підписана КП сама переводить лід у «виграно».",
  tryFree: "Спробувати 14 днів",
  demo: "Замовити демо",
  demoNote: "Приклад на демо-даних",
  stats: [
    { v: "7", l: "готових шаблонів: договір, рахунок, акт, КП та інші" },
    { v: "3", l: "групи міток: клієнт, договір, наша сторона" },
    { v: "4", l: "кроки майстра — від шаблону до PDF" },
    { v: "1", l: "посилання для клієнта — без реєстрації" },
  ],
  hero: {
    h: "Мої документи",
    rows: [
      ["КП № 2026-118 · ТОВ «Альфа»", "€4 800 · пов'язано з лідом", "Підписано", "ok"],
      ["Договір № 2026-117 · Ozkan Tekstil", "Надіслано 14.11, відкрито клієнтом", "Переглянуто", "info"],
      ["Рахунок № 2026-116 · Студія «Льон»", "Нагадування надіслано", "Чекає підпису", "warn"],
      ["Акт № 2026-115 · Bright Media", "Чернетка, можна правити", "Чернетка", "mute"],
      ["Оферта · Grand Travel", "Клієнт відмовився", "Відхилено", "bad"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Документи робляться копіюванням старого файлу, а статус знає лише менеджер.",
    d: "Менеджер відкриває минулий договір, змінює реквізити вручну, пропускає одне поле, надсилає PDF поштою і чекає відповіді. Чи підписав клієнт, чи взагалі відкрив — невідомо, а угода в CRM залишається висіти. Lumiva збирає документ із шаблону та даних CRM, надсилає посилання і показує кожен крок.",
  },
  rows: [
    {
      k: "Шаблони",
      t: "Шаблон із мітками замість копіювання старих файлів.",
      lede: "У шаблон вставляються мітки — {COMPANY}, {CONTRACT_NO}, {AMOUNT} та інші. Під час випуску документа вони заповнюються даними клієнта з CRM і реквізитами вашої компанії.",
      items: [
        { b: "Панель міток.", s: " Мітки згруповані: клієнт, договір, наша сторона — вставка в один клік." },
        { b: "Стартові шаблони.", s: " Договір, рахунок, акт, згода, оферта, довіреність і комерційна пропозиція." },
        { b: "Позиції.", s: " Рядки документа з каталогу товарів і послуг бронювань, з ціною та кількістю." },
        { b: "Нумерація.", s: " Номер договору підставляється наступним за порядком." },
      ],
      vis: {
        h: "Шаблон «Договір про надання послуг»",
        rows: [
          ["{COMPANY}", "ТОВ «Альфа»", "Клієнт", "ok"],
          ["{TAX_ID}", "40123456", "Клієнт", "ok"],
          ["{CONTRACT_NO}", "2026-117 — наступний номер", "Договір", "ok"],
          ["{AMOUNT}", "€4 800 з позицій", "Договір", "ok"],
          ["{MANAGER}", "Не заповнено — мітка залишиться", "Наша сторона", "warn"],
        ],
      },
    },
    {
      k: "Випуск",
      t: "Майстер із чотирьох кроків із живим попереднім переглядом.",
      lede: "Оберіть шаблон і клієнта, заповніть те, чого немає в CRM, і одразу бачите готовий документ: заповнені поля підсвічені зеленим, порожні — червоним.",
      items: [
        { b: "Шаблон.", s: " Будь-який із ваших шаблонів або стартових." },
        { b: "Клієнт.", s: " З лідів CRM — контакт і компанія підставляються самі." },
        { b: "Поля договору.", s: " Сума, дати та все, чого немає в картці клієнта." },
        { b: "PDF.", s: " Готовий документ; чернетку можна виправити до надсилання." },
      ],
      vis: {
        h: "Випуск документа",
        rows: [
          ["1. Шаблон", "Комерційна пропозиція", "Готово", "ok"],
          ["2. Клієнт", "ТОВ «Альфа» · лід #482", "Готово", "ok"],
          ["3. Поля", "Сума €4 800, строк 30 днів", "Готово", "ok"],
          ["4. PDF", "2 сторінки · готовий до надсилання", "Готово", "ok"],
        ],
      },
    },
    {
      k: "Підпис",
      t: "Клієнт підписує за посиланням — без реєстрації.",
      lede: "Лист із документом надходить із пошти вашої компанії. Клієнт відкриває посилання, читає документ і підписує, вказавши ім'я, — або відмовляється. Ви бачите кожен крок.",
      items: [
        { b: "Статуси.", s: " Чернетка, надіслано, переглянуто, підписано, відхилено." },
        { b: "Нагадування.", s: " Повторний лист однією кнопкою, якщо клієнт не відповів." },
        { b: "Підписаний PDF.", s: " У документ записуються ім'я того, хто підписав, дата, час, IP і браузер." },
        { b: "КП → угода.", s: " Підписана комерційна пропозиція переводить лід у «виграно» і ставить суму." },
      ],
      vis: {
        h: "КП № 2026-118",
        rows: [
          ["Надіслано", "З пошти компанії · 14.11, 10:02", "Надіслано", "info"],
          ["Відкрито клієнтом", "14.11, 10:47", "Переглянуто", "info"],
          ["Підписав: Іван Петренко", "14.11, 11:05 · IP і браузер записано", "Підписано", "ok"],
          ["Лід #482", "Статус «Виграно», сума €4 800", "Оновлено", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Порядок",
    t: "Усі документи — в одному місці й при ділі.",
    items: [
      { ic: "leads", t: "Зв'язок із CRM", d: "Документ прив'язаний до ліда, компанії або проєкту і видимий у їхніх картках." },
      { ic: "log", t: "Архів підписаного", d: "Завантажте PDF, підписаний на папері або в іншій системі, — він зберігається поруч з іншими." },
      { ic: "shield", t: "Захист чернетки", d: "Правка та видалення — лише до надсилання: що побачив клієнт, те й залишається." },
      { ic: "grid", t: "Дублювання", d: "Схожий документ для іншого клієнта — копією за один клік." },
      { ic: "mail", t: "Пошта компанії", d: "Листи клієнту надходять із вашої підключеної скриньки, а не з адреси платформи." },
      { ic: "users", t: "Права доступу", d: "Хто бачить і випускає документи, налаштовується в правах співробітників." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Перший документ — у день підключення.",
    n: "Крок",
    items: [
      { t: "Реквізити", d: "Заповніть дані вашої компанії для міток «Наша сторона»." },
      { t: "Шаблони", d: "Візьміть стартові або вставте свої тексти з мітками." },
      { t: "Випуск", d: "Майстер збирає документ із даних ліда." },
      { t: "Підпис", d: "Надішліть посилання і стежте за статусом." },
    ],
  },
  faq: {
    k: "Питання",
    t: "Часті питання про документи.",
    note: "Не знайшли відповідь? Напишіть — розберемо ваш випадок.",
    write: "Написати нам",
    groups: [
      {
        g: "Підпис",
        items: [
          { q: "Це кваліфікований електронний підпис?", a: "Ні. Це простий електронний підпис: клієнт підтверджує документ, вказавши ім'я, а система фіксує час, IP і браузер. Для документів, де закон вимагає кваліфікований підпис (КЕП, e-İmza), його потрібно ставити окремо." },
          { q: "Чи потрібно клієнту реєструватися?", a: "Ні, документ відкривається за особистим посиланням із листа." },
          { q: "Що, якщо клієнт не згоден?", a: "Він може відхилити документ — статус зміниться, і ви це побачите. Для КП відмова позначається в історії ліда." },
        ],
      },
      {
        g: "Шаблони та дані",
        items: [
          { q: "Що буде, якщо якесь поле не заповнено?", a: "У документі залишиться мітка, наприклад {MANAGER}, — її видно в попередньому перегляді, і документ можна доповнити до надсилання." },
          { q: "Чи можна додати товари в документ?", a: "Так, позиції беруться з каталогу товарів або з послуг модуля бронювань." },
          { q: "Чи можна змінити надісланий документ?", a: "Ні — щоб зберегти те, що бачив клієнт. Зробіть копію, виправте й надішліть знову." },
          { q: "Якою мовою шаблони?", a: "Тексти шаблонів ви пишете самі будь-якою мовою, зокрема українською." },
        ],
      },
    ],
  },
  more: { k: "Інші рішення", t: "Що ще є в Lumiva." },
  cta: { k: "Почніть сьогодні", t: "Випустіть перший договір із шаблону за 14 днів пробного періоду." },
};

export const DOCUMENTS_T: Record<'ru' | 'en' | 'tr' | 'uk', ModuleText> = { ru, en, tr, uk };
