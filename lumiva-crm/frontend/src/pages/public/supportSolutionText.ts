/**
 * «Решения · Поддержка и мессенджеры». Проверено по коду 2026-11-16:
 * - helpdesk: тикеты с каналом portal/email/telegram/whatsapp/sms, ответ уходит тем же каналом (сначала отправка,
 *   потом запись), SLA по приоритету 30 мин / 2 ч / 8 ч / 24 ч (SLA_TARGET_MIN), категория, связь с лидом/компанией/
 *   проектом, внутренние заявки сотрудников из колокольчика уведомлений.
 * - online-chat: виджет на сайт, операторский /chat, UTM визита, закрыть/открыть заново; ИИ-консультант (chat_operator)
 *   отвечает только после того, как посетитель оставил имя и email/телефон.
 * - whatsapp-crm (Cloud API, подпись вебхука), telegram-crm (боты + конструктор сценариев), instagram-crm (требует
 *   проверки приложения Meta), голосовые WA/TG → текст.
 * - telephony: Twilio — звонок из карточки, запись, ИИ-расшифровка; платное дополнение (бесплатно на Ultimate).
 * Тарифы: Telegram/WhatsApp/чат — от Professional (plan-entitlements).
 */
import type { ModuleText } from './ModuleSolution';

const ru: ModuleText = {
  crumbs: ["Решения", "Поддержка и мессенджеры"],
  kicker: "Решение · Поддержка и мессенджеры",
  t1: "WhatsApp, Telegram, чат и почта —",
  t2: "один ответ из одного окна.",
  sub: "Обращения из мессенджеров, чата на сайте, почты и SMS попадают в CRM к карточке клиента. Ответ уходит тем же каналом, сроки ответа видны по приоритету, а ИИ-консультант отвечает посетителям сайта, когда операторы заняты.",
  tryFree: 'Обсудить подключение',
  demo: "Запросить демо",
  demoNote: 'Подключаем по договорённости — настроим под ваш бизнес',
  stats: [
    { v: "5", l: "каналов ответа в тикете: портал, почта, Telegram, WhatsApp, SMS" },
    { v: "4", l: "уровня приоритета со своим сроком ответа" },
    { v: "30", l: "минут — срок ответа на срочный тикет" },
    { v: "3", l: "языка интерфейса: русский, английский, турецкий" },
  ],
  hero: {
    h: "Входящие",
    tag: "онлайн",
    rows: [
      ["WhatsApp · Elif Demir", "«Можно перенести визит на пятницу?»", "Новое", "info"],
      ["Чат сайта · Посетитель из Google Ads", "ИИ-консультант ответил", "ИИ", "ok"],
      ["Тикет #318 · Почта", "Срочный, ответ просрочен на 12 мин", "SLA", "bad"],
      ["Telegram · @mark_t", "Голосовое → текст", "Расшифровано", "mute"],
      ["Звонок · +90 532 •••", "Запись и расшифровка в карточке", "Звонок", "mute"],
      ["Тикет #317 · WhatsApp", "Ответ отправлен клиенту", "Решён", "ok"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Клиент пишет в мессенджер, а история общения живёт в телефоне менеджера.",
    d: "Один пишет в WhatsApp, другой — в Telegram, третий — в чат на сайте. Ответы теряются, никто не видит, сколько клиент ждёт, а когда менеджер уходит, переписка уходит вместе с ним. Lumiva собирает все каналы в CRM, привязывает переписку к клиенту и показывает сроки.",
  },
  rows: [
    {
      k: "Тикеты",
      t: "Обращения с приоритетом и сроком ответа.",
      lede: "Каждый тикет помнит, откуда пришёл, и ответ уходит туда же — в почту, Telegram, WhatsApp или SMS. Если отправить не удалось, вы сразу видите ошибку, а не «отправленное» сообщение, которое никуда не ушло.",
      items: [
        { b: "SLA по приоритету.", s: " Срочный — 30 минут, высокий — 2 часа, обычный — 8 часов, низкий — сутки." },
        { b: "Категории.", s: " Свои категории обращений для отчётов и распределения." },
        { b: "Связь с CRM.", s: " Тикет привязывается к лиду, компании или проекту." },
        { b: "Внутренние заявки.", s: " Сотрудник может создать обращение прямо из уведомлений." },
      ],
      vis: {
        h: "Тикеты · сегодня",
        rows: [
          ["#318 Не приходит счёт", "Почта · срочный", "Просрочен", "bad"],
          ["#319 Изменить даты брони", "WhatsApp · высокий · 1 ч 20 мин", "В работе", "warn"],
          ["#320 Вопрос по тарифу", "Telegram · обычный", "Новый", "info"],
          ["#317 Перенос визита", "WhatsApp · ответ доставлен", "Решён", "ok"],
        ],
      },
    },
    {
      k: "Мессенджеры",
      t: "WhatsApp и Telegram — в карточке клиента.",
      lede: "Переписка из мессенджеров видна в карточке лида вместе с письмами. Новый собеседник становится лидом, а голосовые сообщения превращаются в текст.",
      items: [
        { b: "WhatsApp.", s: " Официальный WhatsApp Cloud API, входящие проверяются подписью Meta." },
        { b: "Telegram.", s: " Боты компании и конструктор сценариев: вопросы, кнопки, передача оператору." },
        { b: "Голосовые.", s: " Голосовые из WhatsApp и Telegram расшифровываются в текст." },
        { b: "Единая лента.", s: " WhatsApp, Telegram и почта в одной ленте карточки лида." },
      ],
      vis: {
        h: "Лид · Elif Demir",
        rows: [
          ["WhatsApp", "«Здравствуйте, есть места на 22.11?»", "Входящее", "info"],
          ["Ответ менеджера", "«Да, на 14:00 и 16:30»", "Отправлено", "ok"],
          ["Голосовое · 0:24", "«Давайте на 16:30, нас будет двое»", "Текст", "mute"],
          ["Письмо", "Подтверждение записи на 22.11", "Отправлено", "ok"],
        ],
      },
    },
    {
      k: "Чат на сайте",
      t: "Чат на сайте с ИИ-консультантом.",
      lede: "Виджет ставится на ваш сайт одной строкой. Посетитель оставляет имя и контакт, после чего ему отвечает оператор или ИИ-консультант — по тому, что вы о себе рассказали.",
      items: [
        { b: "Сначала контакт.", s: " Имя и email или телефон обязательны — каждый диалог становится лидом." },
        { b: "Откуда пришёл.", s: " UTM-метки визита видны оператору." },
        { b: "ИИ-консультант.", s: " Отвечает по вашему описанию компании; оператор может перехватить диалог." },
        { b: "Статусы.", s: " Открыт, ждёт ответа, закрыт; новое сообщение открывает диалог снова." },
      ],
      vis: {
        h: "Чат сайта",
        rows: [
          ["Посетитель · utm_source=google", "Оставил имя и телефон", "Лид", "ok"],
          ["Вопрос: «Сколько стоит доставка?»", "ИИ-консультант ответил по описанию", "ИИ", "info"],
          ["Оператор перехватил диалог", "ИИ на паузе", "Оператор", "mute"],
          ["Диалог закрыт", "Лид передан в продажи", "Закрыт", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Ещё",
    t: "Всё, что нужно команде поддержки.",
    items: [
      { ic: "phone", t: "Телефония", d: "Звонок из карточки, запись разговора и ИИ-расшифровка — через Twilio, отдельным дополнением." },
      { ic: "mail", t: "Почта компании", d: "Подключённые ящики: письма в карточке клиента, ответы — с вашего адреса." },
      { ic: "bolt", t: "Автоматизации", d: "Новое обращение запускает сценарий: назначить, ответить шаблоном, создать задачу." },
      { ic: "users", t: "Права и отделы", d: "Кто видит какие каналы и обращения, задаётся в правах сотрудников." },
      { ic: "chart", t: "Аналитика звонков", d: "Звонки и SMS: доля отвеченных, длительность, по часам и менеджерам." },
      { ic: "spark", t: "Свой ключ ИИ", d: "ИИ платформы или ваш ключ OpenAI / Anthropic." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Подключение каналов по шагам.",
    n: "Шаг",
    items: [
      { t: "Почта и чат", d: "Подключите ящик и поставьте виджет чата на сайт." },
      { t: "Мессенджеры", d: "WhatsApp Cloud API и Telegram-бот — по инструкции в «Интеграциях»." },
      { t: "Правила", d: "Приоритеты, категории, ответственные и автоматизации." },
      { t: "ИИ-консультант", d: "Опишите компанию — и ИИ начнёт отвечать посетителям." },
    ],
  },
  ai: {
    role: "chat_operator",
    k: "ИИ-сотрудник",
    name: "Онлайн-консультант",
    job: "Отвечает посетителям сайта",
    text: "Отвечает в чате сайта по вашему описанию компании, когда посетитель оставил контакты. Оператор видит весь диалог и может в любой момент ответить сам, поставив ИИ на паузу. Отдельно есть оператор мессенджеров для WhatsApp и Telegram.",
    list: ["Отвечает на вопрос о доставке", "Отвечает на вопрос о часах работы", "Записывает контакт посетителя в лид"],
    hire: "Об ИИ-сотрудниках",
  },
  faq: {
    k: "Вопросы",
    t: "Частые вопросы о поддержке.",
    note: "Не нашли ответ? Напишите в чат на этой странице.",
    write: "Написать нам",
    groups: [
      {
        g: "Каналы",
        items: [
          { q: "Какой WhatsApp нужен?", a: "Официальный WhatsApp Business Cloud API от Meta: номер подключается в вашем аккаунте Meta, ключи вводятся в «Интеграциях»." },
          { q: "Работает ли Instagram Direct?", a: "Модуль есть, но для работы Instagram Meta должна одобрить приложение. Пока одобрения нет, подключение недоступно." },
          { q: "Есть ли телефония?", a: "Да, через Twilio: звонок из карточки, запись и расшифровка. Это платное дополнение к любому тарифу, на Ultimate — бесплатно." },
          { q: "На каком тарифе доступны мессенджеры и чат?", a: "Telegram, WhatsApp и онлайн-чат — с тарифа Professional." },
        ],
      },
      {
        g: "Работа",
        items: [
          { q: "Что будет, если ответ не удалось отправить?", a: "Вы увидите ошибку, и сообщение не сохранится как отправленное — например, если у клиента нет привязанного Telegram." },
          { q: "Почему ИИ-консультант не отвечает сразу?", a: "Он отвечает после того, как посетитель оставил имя и контакт, — так каждый диалог превращается в лид." },
          { q: "Можно ли посчитать скорость ответа?", a: "Да, тикеты показывают срок по приоритету и отмечают просроченные." },
        ],
      },
    ],
  },
  more: { k: "Другие решения", t: "Что ещё есть в Lumiva." },
  cta: { k: "Начните сегодня", t: "Соберите все обращения в одном окне за 14 дней пробного периода." },
};

const en: ModuleText = {
  crumbs: ["Solutions", "Support and messengers"],
  kicker: "Solution · Support and messengers",
  t1: "WhatsApp, Telegram, chat and email —",
  t2: "one reply from one window.",
  sub: "Requests from messengers, website chat, email and SMS arrive in the CRM on the client's card. The reply goes back through the same channel, response deadlines are visible by priority, and an AI consultant answers website visitors when operators are busy.",
  tryFree: 'Discuss setup',
  demo: "Request a demo",
  demoNote: 'Connected on request — we set it up for your business',
  stats: [
    { v: "5", l: "reply channels in a ticket: portal, email, Telegram, WhatsApp, SMS" },
    { v: "4", l: "priority levels, each with its own response deadline" },
    { v: "30", l: "minutes — response deadline for an urgent ticket" },
    { v: "3", l: "interface languages: Russian, English, Turkish" },
  ],
  hero: {
    h: "Inbox",
    tag: "live",
    rows: [
      ["WhatsApp · Elif Demir", "\"Can I move my visit to Friday?\"", "New", "info"],
      ["Website chat · Visitor from Google Ads", "The AI consultant replied", "AI", "ok"],
      ["Ticket #318 · Email", "Urgent, reply overdue by 12 min", "SLA", "bad"],
      ["Telegram · @mark_t", "Voice message → text", "Transcribed", "mute"],
      ["Call · +90 532 •••", "Recording and transcript on the card", "Call", "mute"],
      ["Ticket #317 · WhatsApp", "Reply sent to the client", "Solved", "ok"],
    ],
  },
  prob: {
    k: "The problem",
    t: "Clients write to a messenger, and the history lives on the manager's phone.",
    d: "One writes on WhatsApp, another on Telegram, a third in the website chat. Replies get lost, nobody sees how long the client has been waiting, and when a manager leaves, the conversations leave with them. Lumiva brings every channel into the CRM, ties the conversation to the client and shows deadlines.",
  },
  rows: [
    {
      k: "Tickets",
      t: "Requests with a priority and a response deadline.",
      lede: "Every ticket remembers where it came from, and the reply goes back there — email, Telegram, WhatsApp or SMS. If sending fails, you see the error immediately instead of a \"sent\" message that never left.",
      items: [
        { b: "SLA by priority.", s: " Urgent — 30 minutes, high — 2 hours, normal — 8 hours, low — a day." },
        { b: "Categories.", s: " Your own request categories for reports and routing." },
        { b: "Linked to the CRM.", s: " A ticket is linked to a lead, company or project." },
        { b: "Internal requests.", s: " Staff can file a request right from notifications." },
      ],
      vis: {
        h: "Tickets · today",
        rows: [
          ["#318 Invoice not received", "Email · urgent", "Overdue", "bad"],
          ["#319 Change booking dates", "WhatsApp · high · 1 h 20 min", "In progress", "warn"],
          ["#320 Question about the plan", "Telegram · normal", "New", "info"],
          ["#317 Reschedule a visit", "WhatsApp · reply delivered", "Solved", "ok"],
        ],
      },
    },
    {
      k: "Messengers",
      t: "WhatsApp and Telegram on the client's card.",
      lede: "Messenger conversations are shown on the lead card next to emails. A new contact becomes a lead, and voice messages turn into text.",
      items: [
        { b: "WhatsApp.", s: " The official WhatsApp Cloud API; incoming messages are verified by Meta's signature." },
        { b: "Telegram.", s: " Company bots and a scenario builder: questions, buttons, hand-off to an operator." },
        { b: "Voice messages.", s: " Voice messages from WhatsApp and Telegram are transcribed to text." },
        { b: "One timeline.", s: " WhatsApp, Telegram and email in one timeline on the lead card." },
      ],
      vis: {
        h: "Lead · Elif Demir",
        rows: [
          ["WhatsApp", "\"Hello, any slots on 22.11?\"", "Incoming", "info"],
          ["Manager's reply", "\"Yes, at 14:00 and 16:30\"", "Sent", "ok"],
          ["Voice · 0:24", "\"Let's do 16:30, there will be two of us\"", "Text", "mute"],
          ["Email", "Appointment confirmation for 22.11", "Sent", "ok"],
        ],
      },
    },
    {
      k: "Website chat",
      t: "Website chat with an AI consultant.",
      lede: "The widget goes on your website with one line of code. The visitor leaves a name and contact, then an operator or the AI consultant replies — based on what you told it about your company.",
      items: [
        { b: "Contact first.", s: " Name and email or phone are required — every conversation becomes a lead." },
        { b: "Where they came from.", s: " The visit's UTM tags are visible to the operator." },
        { b: "AI consultant.", s: " Answers from your company description; an operator can take over." },
        { b: "Statuses.", s: " Open, awaiting reply, closed; a new message reopens the conversation." },
      ],
      vis: {
        h: "Website chat",
        rows: [
          ["Visitor · utm_source=google", "Left a name and phone", "Lead", "ok"],
          ["Question: \"How much is delivery?\"", "The AI consultant answered from the description", "AI", "info"],
          ["An operator took over", "AI paused", "Operator", "mute"],
          ["Conversation closed", "Lead handed to sales", "Closed", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "More",
    t: "Everything a support team needs.",
    items: [
      { ic: "phone", t: "Telephony", d: "Calls from the card, call recording and AI transcription — via Twilio, as a separate add-on." },
      { ic: "mail", t: "Company email", d: "Connected mailboxes: emails on the client card, replies from your address." },
      { ic: "bolt", t: "Automations", d: "A new request triggers a scenario: assign, reply with a template, create a task." },
      { ic: "users", t: "Permissions and departments", d: "Who sees which channels and requests is set in staff permissions." },
      { ic: "chart", t: "Call analytics", d: "Calls and SMS: answer rate, duration, by hour and by manager." },
      { ic: "spark", t: "Your own AI key", d: "The platform's AI or your own OpenAI / Anthropic key." },
    ],
  },
  steps: {
    k: "Getting started",
    t: "Connecting channels step by step.",
    n: "Step",
    items: [
      { t: "Email and chat", d: "Connect a mailbox and put the chat widget on your website." },
      { t: "Messengers", d: "WhatsApp Cloud API and a Telegram bot — following the guide in Integrations." },
      { t: "Rules", d: "Priorities, categories, owners and automations." },
      { t: "AI consultant", d: "Describe your company — and the AI starts answering visitors." },
    ],
  },
  ai: {
    role: "chat_operator",
    k: "AI employee",
    name: "Online consultant",
    job: "Answers website visitors",
    text: "Replies in the website chat based on your company description once the visitor has left their contact details. The operator sees the whole conversation and can step in at any time by pausing the AI. There is also a separate messenger operator for WhatsApp and Telegram.",
    list: ["Answers a question about delivery", "Answers a question about opening hours", "Saves the visitor's contact as a lead"],
    hire: "About AI employees",
  },
  faq: {
    k: "Questions",
    t: "Frequently asked questions about support.",
    note: "Didn't find an answer? Write in the chat on this page.",
    write: "Write to us",
    groups: [
      {
        g: "Channels",
        items: [
          { q: "Which WhatsApp do I need?", a: "The official WhatsApp Business Cloud API from Meta: the number is connected in your Meta account, and the keys are entered in Integrations." },
          { q: "Does Instagram Direct work?", a: "The module exists, but Meta must approve the app for Instagram to work. Until then, the connection isn't available." },
          { q: "Is there telephony?", a: "Yes, via Twilio: calls from the card, recording and transcription. It is a paid add-on to any plan and free on Ultimate." },
          { q: "Which plan includes messengers and chat?", a: "Telegram, WhatsApp and online chat are available from the Professional plan." },
        ],
      },
      {
        g: "Daily work",
        items: [
          { q: "What happens if a reply can't be sent?", a: "You see an error, and the message is not saved as sent — for example, if the client has no linked Telegram." },
          { q: "Why doesn't the AI consultant reply right away?", a: "It replies after the visitor leaves a name and contact, so every conversation becomes a lead." },
          { q: "Can I measure response speed?", a: "Yes, tickets show the deadline by priority and flag overdue ones." },
        ],
      },
    ],
  },
  more: { k: "Other solutions", t: "What else Lumiva offers." },
  cta: { k: "Start today", t: "Bring all requests into one window during a 14-day free trial." },
};

const tr: ModuleText = {
  crumbs: ["Çözümler", "Destek ve mesajlaşma"],
  kicker: "Çözüm · Destek ve mesajlaşma",
  t1: "WhatsApp, Telegram, sohbet ve e-posta —",
  t2: "tek pencereden tek yanıt.",
  sub: "Mesajlaşma uygulamalarından, site sohbetinden, e-postadan ve SMS'ten gelen talepler CRM'de müşteri kartına düşer. Yanıt aynı kanaldan gider, yanıt süreleri önceliğe göre görünür; operatörler meşgulken site ziyaretçilerine YZ danışmanı yanıt verir.",
  tryFree: 'Kurulumu konuşalım',
  demo: "Demo talep edin",
  demoNote: 'Talep üzerine bağlanır — işletmenize göre kuruyoruz',
  stats: [
    { v: "5", l: "talepte yanıt kanalı: portal, e-posta, Telegram, WhatsApp, SMS" },
    { v: "4", l: "öncelik seviyesi, her birinin kendi yanıt süresi" },
    { v: "30", l: "dakika — acil talep için yanıt süresi" },
    { v: "3", l: "arayüz dili: Rusça, İngilizce, Türkçe" },
  ],
  hero: {
    h: "Gelen kutusu",
    tag: "canlı",
    rows: [
      ["WhatsApp · Elif Demir", "\"Ziyareti cumaya alabilir miyiz?\"", "Yeni", "info"],
      ["Site sohbeti · Google Ads ziyaretçisi", "YZ danışmanı yanıtladı", "YZ", "ok"],
      ["Talep #318 · E-posta", "Acil, yanıt 12 dk gecikti", "SLA", "bad"],
      ["Telegram · @mark_t", "Sesli mesaj → metin", "Yazıya döküldü", "mute"],
      ["Arama · +90 532 •••", "Kayıt ve döküm kartta", "Arama", "mute"],
      ["Talep #317 · WhatsApp", "Yanıt müşteriye gönderildi", "Çözüldü", "ok"],
    ],
  },
  prob: {
    k: "Sorun",
    t: "Müşteri mesajlaşma uygulamasından yazıyor, geçmiş ise yöneticinin telefonunda.",
    d: "Biri WhatsApp'tan, diğeri Telegram'dan, üçüncüsü site sohbetinden yazıyor. Yanıtlar kayboluyor, müşterinin ne kadar beklediğini kimse görmüyor; yönetici ayrılınca yazışmalar da onunla gidiyor. Lumiva tüm kanalları CRM'de toplar, yazışmayı müşteriye bağlar ve süreleri gösterir.",
  },
  rows: [
    {
      k: "Talepler",
      t: "Öncelikli ve yanıt süreli talepler.",
      lede: "Her talep nereden geldiğini hatırlar ve yanıt oraya gider — e-posta, Telegram, WhatsApp veya SMS. Gönderim başarısız olursa, hiç gitmemiş bir \"gönderildi\" mesajı yerine hatayı hemen görürsünüz.",
      items: [
        { b: "Önceliğe göre SLA.", s: " Acil — 30 dakika, yüksek — 2 saat, normal — 8 saat, düşük — bir gün." },
        { b: "Kategoriler.", s: " Raporlar ve dağıtım için kendi talep kategorileriniz." },
        { b: "CRM bağlantısı.", s: " Talep bir lead'e, şirkete veya projeye bağlanır." },
        { b: "İç talepler.", s: " Personel bildirimlerden doğrudan talep açabilir." },
      ],
      vis: {
        h: "Talepler · bugün",
        rows: [
          ["#318 Fatura gelmiyor", "E-posta · acil", "Gecikti", "bad"],
          ["#319 Rezervasyon tarihlerini değiştir", "WhatsApp · yüksek · 1 sa 20 dk", "İşlemde", "warn"],
          ["#320 Paket sorusu", "Telegram · normal", "Yeni", "info"],
          ["#317 Ziyareti ertele", "WhatsApp · yanıt iletildi", "Çözüldü", "ok"],
        ],
      },
    },
    {
      k: "Mesajlaşma",
      t: "WhatsApp ve Telegram müşteri kartında.",
      lede: "Mesajlaşma yazışmaları lead kartında e-postalarla birlikte görünür. Yeni kişi lead olur, sesli mesajlar metne dönüşür.",
      items: [
        { b: "WhatsApp.", s: " Resmi WhatsApp Cloud API; gelen mesajlar Meta imzasıyla doğrulanır." },
        { b: "Telegram.", s: " Şirket botları ve senaryo oluşturucu: sorular, düğmeler, operatöre devir." },
        { b: "Sesli mesajlar.", s: " WhatsApp ve Telegram sesli mesajları metne dökülür." },
        { b: "Tek akış.", s: " WhatsApp, Telegram ve e-posta lead kartında tek akışta." },
      ],
      vis: {
        h: "Lead · Elif Demir",
        rows: [
          ["WhatsApp", "\"Merhaba, 22.11 için yer var mı?\"", "Gelen", "info"],
          ["Yönetici yanıtı", "\"Evet, 14:00 ve 16:30\"", "Gönderildi", "ok"],
          ["Sesli · 0:24", "\"16:30 olsun, iki kişiyiz\"", "Metin", "mute"],
          ["E-posta", "22.11 randevu onayı", "Gönderildi", "ok"],
        ],
      },
    },
    {
      k: "Site sohbeti",
      t: "YZ danışmanlı site sohbeti.",
      lede: "Widget sitenize tek satır kodla eklenir. Ziyaretçi adını ve iletişim bilgisini bırakır, ardından operatör veya YZ danışmanı — şirketiniz hakkında anlattıklarınıza göre — yanıt verir.",
      items: [
        { b: "Önce iletişim.", s: " Ad ve e-posta veya telefon zorunlu — her görüşme lead olur." },
        { b: "Nereden geldi.", s: " Ziyaretin UTM etiketleri operatöre görünür." },
        { b: "YZ danışmanı.", s: " Şirket tanımınıza göre yanıtlar; operatör görüşmeyi devralabilir." },
        { b: "Durumlar.", s: " Açık, yanıt bekliyor, kapalı; yeni mesaj görüşmeyi yeniden açar." },
      ],
      vis: {
        h: "Site sohbeti",
        rows: [
          ["Ziyaretçi · utm_source=google", "Ad ve telefon bıraktı", "Lead", "ok"],
          ["Soru: \"Kargo ne kadar?\"", "YZ danışmanı tanıma göre yanıtladı", "YZ", "info"],
          ["Operatör görüşmeyi devraldı", "YZ duraklatıldı", "Operatör", "mute"],
          ["Görüşme kapandı", "Lead satışa aktarıldı", "Kapalı", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Daha fazlası",
    t: "Destek ekibinin ihtiyacı olan her şey.",
    items: [
      { ic: "phone", t: "Telefon", d: "Karttan arama, görüşme kaydı ve YZ dökümü — Twilio ile, ayrı bir eklenti olarak." },
      { ic: "mail", t: "Şirket e-postası", d: "Bağlı posta kutuları: e-postalar müşteri kartında, yanıtlar sizin adresinizden." },
      { ic: "bolt", t: "Otomasyonlar", d: "Yeni talep senaryo başlatır: ata, şablonla yanıtla, görev oluştur." },
      { ic: "users", t: "Yetkiler ve departmanlar", d: "Kimin hangi kanalları ve talepleri göreceği personel yetkilerinde ayarlanır." },
      { ic: "chart", t: "Arama analitiği", d: "Aramalar ve SMS: yanıtlanma oranı, süre, saate ve yöneticiye göre." },
      { ic: "spark", t: "Kendi YZ anahtarınız", d: "Platformun YZ'si veya kendi OpenAI / Anthropic anahtarınız." },
    ],
  },
  steps: {
    k: "Başlangıç",
    t: "Kanalları adım adım bağlama.",
    n: "Adım",
    items: [
      { t: "E-posta ve sohbet", d: "Posta kutusunu bağlayın ve sohbet widget'ını sitenize ekleyin." },
      { t: "Mesajlaşma", d: "WhatsApp Cloud API ve Telegram botu — Entegrasyonlar'daki talimatla." },
      { t: "Kurallar", d: "Öncelikler, kategoriler, sorumlular ve otomasyonlar." },
      { t: "YZ danışmanı", d: "Şirketinizi anlatın — YZ ziyaretçilere yanıt vermeye başlasın." },
    ],
  },
  ai: {
    role: "chat_operator",
    k: "YZ çalışanı",
    name: "Online danışman",
    job: "Site ziyaretçilerine yanıt verir",
    text: "Ziyaretçi iletişim bilgisini bıraktıktan sonra site sohbetinde şirket tanımınıza göre yanıt verir. Operatör tüm görüşmeyi görür ve YZ'yi duraklatarak istediği an kendisi yanıt verebilir. WhatsApp ve Telegram için ayrıca mesajlaşma operatörü var.",
    list: ["Kargo sorusunu yanıtlıyor", "Çalışma saatleri sorusunu yanıtlıyor", "Ziyaretçinin iletişim bilgisini lead'e kaydediyor"],
    hire: "YZ çalışanları hakkında",
  },
  faq: {
    k: "Sorular",
    t: "Destek hakkında sık sorulan sorular.",
    note: "Yanıt bulamadınız mı? Bu sayfadaki sohbetten yazın.",
    write: "Bize yazın",
    groups: [
      {
        g: "Kanallar",
        items: [
          { q: "Hangi WhatsApp gerekiyor?", a: "Meta'nın resmi WhatsApp Business Cloud API'si: numara Meta hesabınızda bağlanır, anahtarlar Entegrasyonlar'a girilir." },
          { q: "Instagram Direct çalışıyor mu?", a: "Modül var, ancak Instagram'ın çalışması için Meta'nın uygulamayı onaylaması gerekiyor. Onay gelene kadar bağlantı kullanılamaz." },
          { q: "Telefon var mı?", a: "Evet, Twilio üzerinden: karttan arama, kayıt ve döküm. Her pakete ücretli eklentidir, Ultimate'ta ücretsiz." },
          { q: "Mesajlaşma ve sohbet hangi pakette?", a: "Telegram, WhatsApp ve online sohbet Professional paketinden itibaren." },
        ],
      },
      {
        g: "Günlük iş",
        items: [
          { q: "Yanıt gönderilemezse ne olur?", a: "Hatayı görürsünüz ve mesaj gönderildi olarak kaydedilmez — örneğin müşterinin bağlı Telegram'ı yoksa." },
          { q: "YZ danışmanı neden hemen yanıt vermiyor?", a: "Ziyaretçi adını ve iletişim bilgisini bıraktıktan sonra yanıt verir; böylece her görüşme lead olur." },
          { q: "Yanıt hızını ölçebilir miyim?", a: "Evet, talepler önceliğe göre süreyi gösterir ve gecikenleri işaretler." },
        ],
      },
    ],
  },
  more: { k: "Diğer çözümler", t: "Lumiva'da başka neler var." },
  cta: { k: "Bugün başlayın", t: "14 günlük ücretsiz denemede tüm talepleri tek pencerede toplayın." },
};

const uk: ModuleText = {
  crumbs: ["Рішення", "Підтримка та месенджери"],
  kicker: "Рішення · Підтримка та месенджери",
  t1: "WhatsApp, Telegram, чат і пошта —",
  t2: "одна відповідь з одного вікна.",
  sub: "Звернення з месенджерів, чату на сайті, пошти та SMS потрапляють у CRM до картки клієнта. Відповідь іде тим самим каналом, строки відповіді видно за пріоритетом, а ШІ-консультант відповідає відвідувачам сайту, коли оператори зайняті.",
  tryFree: "Обговорити підключення",
  demo: "Замовити демо",
  demoNote: "Підключаємо за домовленістю — налаштуємо під ваш бізнес",
  stats: [
    { v: "5", l: "каналів відповіді в тікеті: портал, пошта, Telegram, WhatsApp, SMS" },
    { v: "4", l: "рівні пріоритету з власним строком відповіді" },
    { v: "30", l: "хвилин — строк відповіді на терміновий тікет" },
    { v: "3", l: "мови інтерфейсу: англійська, турецька, російська; українська — у процесі" },
  ],
  hero: {
    h: "Вхідні",
    tag: "онлайн",
    rows: [
      ["WhatsApp · Elif Demir", "«Можна перенести візит на п'ятницю?»", "Нове", "info"],
      ["Чат сайту · Відвідувач із Google Ads", "ШІ-консультант відповів", "ШІ", "ok"],
      ["Тікет #318 · Пошта", "Терміновий, відповідь прострочена на 12 хв", "SLA", "bad"],
      ["Telegram · @mark_t", "Голосове → текст", "Розшифровано", "mute"],
      ["Дзвінок · +380 67 •••", "Запис і розшифровка в картці", "Дзвінок", "mute"],
      ["Тікет #317 · WhatsApp", "Відповідь надіслано клієнту", "Вирішено", "ok"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Клієнт пише в месенджер, а історія спілкування живе в телефоні менеджера.",
    d: "Один пише в WhatsApp, інший — у Telegram, третій — у чат на сайті. Відповіді губляться, ніхто не бачить, скільки клієнт чекає, а коли менеджер іде, листування йде разом із ним. Lumiva збирає всі канали в CRM, прив'язує листування до клієнта і показує строки.",
  },
  rows: [
    {
      k: "Тікети",
      t: "Звернення з пріоритетом і строком відповіді.",
      lede: "Кожен тікет пам'ятає, звідки прийшов, і відповідь іде туди ж — у пошту, Telegram, WhatsApp або SMS. Якщо надіслати не вдалося, ви одразу бачите помилку, а не «надіслане» повідомлення, яке нікуди не пішло.",
      items: [
        { b: "SLA за пріоритетом.", s: " Терміновий — 30 хвилин, високий — 2 години, звичайний — 8 годин, низький — доба." },
        { b: "Категорії.", s: " Власні категорії звернень для звітів і розподілу." },
        { b: "Зв'язок із CRM.", s: " Тікет прив'язується до ліда, компанії або проєкту." },
        { b: "Внутрішні заявки.", s: " Співробітник може створити звернення прямо зі сповіщень." },
      ],
      vis: {
        h: "Тікети · сьогодні",
        rows: [
          ["#318 Не надходить рахунок", "Пошта · терміновий", "Прострочено", "bad"],
          ["#319 Змінити дати броні", "WhatsApp · високий · 1 год 20 хв", "У роботі", "warn"],
          ["#320 Питання щодо тарифу", "Telegram · звичайний", "Новий", "info"],
          ["#317 Перенесення візиту", "WhatsApp · відповідь доставлено", "Вирішено", "ok"],
        ],
      },
    },
    {
      k: "Месенджери",
      t: "WhatsApp і Telegram — у картці клієнта.",
      lede: "Листування з месенджерів видно в картці ліда разом із листами. Новий співрозмовник стає лідом, а голосові повідомлення перетворюються на текст.",
      items: [
        { b: "WhatsApp.", s: " Офіційний WhatsApp Cloud API, вхідні перевіряються підписом Meta." },
        { b: "Telegram.", s: " Боти компанії та конструктор сценаріїв: питання, кнопки, передача оператору." },
        { b: "Голосові.", s: " Голосові з WhatsApp і Telegram розшифровуються в текст." },
        { b: "Єдина стрічка.", s: " WhatsApp, Telegram і пошта в одній стрічці картки ліда." },
      ],
      vis: {
        h: "Лід · Elif Demir",
        rows: [
          ["WhatsApp", "«Добрий день, є місця на 22.11?»", "Вхідне", "info"],
          ["Відповідь менеджера", "«Так, на 14:00 і 16:30»", "Надіслано", "ok"],
          ["Голосове · 0:24", "«Давайте на 16:30, нас буде двоє»", "Текст", "mute"],
          ["Лист", "Підтвердження запису на 22.11", "Надіслано", "ok"],
        ],
      },
    },
    {
      k: "Чат на сайті",
      t: "Чат на сайті з ШІ-консультантом.",
      lede: "Віджет ставиться на ваш сайт одним рядком. Відвідувач залишає ім'я та контакт, після чого йому відповідає оператор або ШІ-консультант — за тим, що ви про себе розповіли.",
      items: [
        { b: "Спершу контакт.", s: " Ім'я та email або телефон обов'язкові — кожен діалог стає лідом." },
        { b: "Звідки прийшов.", s: " UTM-мітки візиту видно оператору." },
        { b: "ШІ-консультант.", s: " Відповідає за вашим описом компанії; оператор може перехопити діалог." },
        { b: "Статуси.", s: " Відкритий, чекає відповіді, закритий; нове повідомлення знову відкриває діалог." },
      ],
      vis: {
        h: "Чат сайту",
        rows: [
          ["Відвідувач · utm_source=google", "Залишив ім'я та телефон", "Лід", "ok"],
          ["Питання: «Скільки коштує доставка?»", "ШІ-консультант відповів за описом", "ШІ", "info"],
          ["Оператор перехопив діалог", "ШІ на паузі", "Оператор", "mute"],
          ["Діалог закрито", "Лід передано в продажі", "Закрито", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Ще",
    t: "Усе, що потрібно команді підтримки.",
    items: [
      { ic: "phone", t: "Телефонія", d: "Дзвінок із картки, запис розмови та ШІ-розшифровка — через Twilio, окремим доповненням." },
      { ic: "mail", t: "Пошта компанії", d: "Підключені скриньки: листи в картці клієнта, відповіді — з вашої адреси." },
      { ic: "bolt", t: "Автоматизації", d: "Нове звернення запускає сценарій: призначити, відповісти шаблоном, створити задачу." },
      { ic: "users", t: "Права та відділи", d: "Хто бачить які канали та звернення, задається в правах співробітників." },
      { ic: "chart", t: "Аналітика дзвінків", d: "Дзвінки та SMS: частка відповіданих, тривалість, за годинами та менеджерами." },
      { ic: "spark", t: "Власний ключ ШІ", d: "ШІ платформи або ваш ключ OpenAI / Anthropic." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Підключення каналів за кроками.",
    n: "Крок",
    items: [
      { t: "Пошта та чат", d: "Підключіть скриньку і поставте віджет чату на сайт." },
      { t: "Месенджери", d: "WhatsApp Cloud API і Telegram-бот — за інструкцією в «Інтеграціях»." },
      { t: "Правила", d: "Пріоритети, категорії, відповідальні та автоматизації." },
      { t: "ШІ-консультант", d: "Опишіть компанію — і ШІ почне відповідати відвідувачам." },
    ],
  },
  ai: {
    role: "chat_operator",
    k: "ШІ-співробітник",
    name: "Онлайн-консультант",
    job: "Відповідає відвідувачам сайту",
    text: "Відповідає в чаті сайту за вашим описом компанії, коли відвідувач залишив контакти. Оператор бачить увесь діалог і може будь-коли відповісти сам, поставивши ШІ на паузу. Окремо є оператор месенджерів для WhatsApp і Telegram.",
    list: ["Відповідає на питання про доставку", "Відповідає на питання про години роботи", "Записує контакт відвідувача в лід"],
    hire: "Про ШІ-співробітників",
  },
  faq: {
    k: "Питання",
    t: "Часті питання про підтримку.",
    note: "Не знайшли відповідь? Напишіть у чат на цій сторінці.",
    write: "Написати нам",
    groups: [
      {
        g: "Канали",
        items: [
          { q: "Який WhatsApp потрібен?", a: "Офіційний WhatsApp Business Cloud API від Meta: номер підключається у вашому акаунті Meta, ключі вводяться в «Інтеграціях»." },
          { q: "Чи працює Instagram Direct?", a: "Модуль є, але для роботи Instagram Meta має схвалити застосунок. Поки схвалення немає, підключення недоступне." },
          { q: "Чи є телефонія?", a: "Так, через Twilio: дзвінок із картки, запис і розшифровка. Це платне доповнення до будь-якого тарифу, на Ultimate — безкоштовно." },
          { q: "На якому тарифі доступні месенджери та чат?", a: "Telegram, WhatsApp і онлайн-чат — з тарифу Professional." },
        ],
      },
      {
        g: "Робота",
        items: [
          { q: "Що буде, якщо відповідь не вдалося надіслати?", a: "Ви побачите помилку, і повідомлення не збережеться як надіслане — наприклад, якщо в клієнта немає прив'язаного Telegram." },
          { q: "Чому ШІ-консультант не відповідає одразу?", a: "Він відповідає після того, як відвідувач залишив ім'я та контакт, — так кожен діалог перетворюється на лід." },
          { q: "Чи можна порахувати швидкість відповіді?", a: "Так, тікети показують строк за пріоритетом і позначають прострочені." },
        ],
      },
    ],
  },
  more: { k: "Інші рішення", t: "Що ще є в Lumiva." },
  cta: { k: "Почніть сьогодні", t: "Зберіть усі звернення в одному вікні за 14 днів пробного періоду." },
};

export const SUPPORT_T: Record<'ru' | 'en' | 'tr' | 'uk', ModuleText> = { ru, en, tr, uk };
