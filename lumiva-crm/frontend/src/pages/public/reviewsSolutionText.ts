/**
 * «Решения · Отзывы и репутация». Проверено по коду 2026-11-16:
 * - backend/src/reviews-ai — отзывы Google для любого бизнеса: поиск места через Places API, 5 самых новых отзывов
 *   за опрос (ограничение Google), ИИ: тональность/темы/сводка, черновик ответа на языке автора, негатив → уведомление,
 *   письмо и задача; публикация ответа — вручную («Скопировать и открыть Google»).
 * - backend/src/hotel-reputation — отели: 8 площадок (REPUTATION_PLATFORMS: Google, HolidayCheck, Tripadvisor, Яндекс,
 *   Expedia, Check24, Otelpuan, Booking.com), сбор через Apify ключом клиента, расписание сбора, ИИ-темы и тональность,
 *   перевод по кнопке, шаблоны ответов, очередь ответов, конкуренты по отелю, дубли между площадками, связь отзыва
 *   с бронью, дашборд с прошлым периодом и год к году, индекс репутации 0–100, PDF-отчёт, доступ сотрудников по отелям.
 *   Правило владельца: ИИ никогда не публикует ответы сам — только черновик через ИИ-сотрудника «Менеджер отзывов».
 */
import type { ModuleText } from './ModuleSolution';

const ru: ModuleText = {
  crumbs: ["Решения", "Отзывы и репутация"],
  kicker: "Решение · Отзывы и репутация",
  t1: "Каждый отзыв — на виду,",
  t2: "каждый негатив — с ответом.",
  sub: "Отзывы с Google, Booking.com, Tripadvisor, HolidayCheck и других площадок в одной ленте. ИИ определяет тональность и темы, готовит черновик ответа на языке гостя, а о негативе вы узнаёте в тот же день.",
  tryFree: "Попробовать 14 дней",
  demo: "Запросить демо",
  demoNote: "Пример на демо-данных",
  stats: [
    { v: "8", l: "площадок отзывов для отелей" },
    { v: "100", l: "баллов — шкала индекса репутации" },
    { v: "3", l: "языка отчётов: русский, английский, турецкий" },
    { v: "0", l: "ответов, опубликованных ИИ без вас" },
  ],
  hero: {
    h: "Лента отзывов",
    tag: "сбор по расписанию",
    rows: [
      ["★★★★★ Booking.com · Anna K.", "«Чудесный вид, персонал очень внимателен»", "Позитив", "ok"],
      ["★★☆☆☆ Google · Mark T.", "«Шумно ночью, кондиционер не работал»", "Негатив", "bad"],
      ["Тема: Номер · Кондиционер", "3 упоминания за неделю", "Тренд", "warn"],
      ["Черновик ответа готов", "На английском, подготовил менеджер отзывов", "Черновик", "info"],
      ["★★★★☆ HolidayCheck · Jürgen", "Перевод по кнопке «Перевести»", "Нейтрально", "mute"],
      ["Задача «Проверить кондиционер, № 312»", "Создана по негативному отзыву", "Задача", "info"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Отзывы разбросаны по площадкам, а негатив замечают через неделю.",
    d: "Чтобы прочитать отзывы, менеджер открывает пять кабинетов, отвечает не всем, а повторяющиеся жалобы — шум, уборка, завтрак — так и остаются отдельными историями. Lumiva собирает отзывы в одну ленту, раскладывает по темам и показывает, что именно портит оценку.",
  },
  rows: [
    {
      k: "Сбор",
      t: "Все площадки — в одной ленте.",
      lede: "Для отелей отзывы собираются с восьми площадок по расписанию, которое вы задаёте сами. Для любого бизнеса — отзывы Google о ваших точках.",
      items: [
        { b: "Площадки отелей.", s: " Google, Booking.com, Tripadvisor, HolidayCheck, Expedia, Check24, Otelpuan, Яндекс." },
        { b: "Расписание.", s: " Сбор раз в N часов или по дням недели; прогноз объёма и расхода до запуска." },
        { b: "Дубли.", s: " Один и тот же отзыв, опубликованный на двух площадках, не считается дважды." },
        { b: "Связь с бронью.", s: " Отзыв сопоставляется с проживанием гостя — видно номер и даты." },
      ],
      vis: {
        h: "Сбор · сегодня",
        rows: [
          ["Google", "18 новых отзывов", "Готово", "ok"],
          ["Booking.com", "9 новых отзывов", "Готово", "ok"],
          ["Tripadvisor", "4 новых отзыва", "Готово", "ok"],
          ["HolidayCheck", "Идёт сбор", "В работе", "warn"],
          ["Дубли между площадками", "2 отзыва объединены", "Проверено", "mute"],
        ],
      },
    },
    {
      k: "Анализ",
      t: "Темы и тональность показывают, что исправлять.",
      lede: "ИИ размечает каждый отзыв по темам — номер, уборка, питание, персонал, шум — и определяет тональность. Дашборд показывает динамику, сравнение с прошлым периодом и с прошлым годом.",
      items: [
        { b: "Темы.", s: " Готовый список тем плюс свои; удалённые темы можно вернуть вместе с историей." },
        { b: "Дашборд.", s: " Индекс репутации 0–100, оценки по площадкам и отелям, тепловая карта жалоб и похвал." },
        { b: "Конкуренты.", s: " Для каждого отеля — свой набор конкурентов и сравнение по темам." },
        { b: "Отчёт.", s: " PDF на русском, английском или турецком — скачать или отправить письмом." },
      ],
      vis: {
        h: "Темы · 30 дней",
        rows: [
          ["Персонал", "142 упоминания · 91 % позитив", "Сильная сторона", "ok"],
          ["Питание", "88 упоминаний · 74 % позитив", "Стабильно", "mute"],
          ["Уборка", "51 упоминание · 58 % позитив", "Внимание", "warn"],
          ["Шум", "23 упоминания · 22 % позитив", "Проблема", "bad"],
          ["Индекс репутации", "86 из 100, +3 к прошлому месяцу", "Рост", "ok"],
        ],
      },
    },
    {
      k: "Ответы",
      t: "Ответ на языке гостя — за минуту, публикуете вы.",
      lede: "Очередь неотвеченных отзывов идёт по приоритету: сначала негатив. Шаблон или черновик ИИ подставляется в один клик, а публикуете вы сами — на площадке, одной кнопкой «Скопировать и открыть».",
      items: [
        { b: "Очередь.", s: " Клавиши ← → для перехода, «Ответил — дальше» сразу открывает следующий отзыв." },
        { b: "Шаблоны.", s: " Подстановка имени гостя, отеля и подписи; подбор по оценке и языку." },
        { b: "Черновики ИИ.", s: " Готовит ИИ-сотрудник «Менеджер отзывов» — для негатива или для всех отзывов." },
        { b: "Без автопубликации.", s: " ИИ никогда не отправляет ответ сам: решение всегда за человеком." },
      ],
      vis: {
        h: "Очередь ответов",
        rows: [
          ["★★☆☆☆ Mark T. · Google", "Черновик на английском", "Срочно", "bad"],
          ["★★★☆☆ Olga P. · Booking.com", "Шаблон «Нейтральный, RU»", "Сегодня", "warn"],
          ["★★★★★ Ali Y. · Otelpuan", "Шаблон «Благодарность, TR»", "Короткий", "mute"],
          ["Ответ скопирован", "Открыта площадка для публикации", "Отвечено", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Контроль",
    t: "Чтобы ни одна жалоба не потерялась.",
    items: [
      { ic: "bell", t: "Оповещения о негативе", d: "Уведомление в CRM и письмо, когда приходит отзыв с низкой оценкой." },
      { ic: "check", t: "Задачи по отзывам", d: "Жалоба превращается в задачу в проекте «Отзывы · отель» с номером комнаты." },
      { ic: "users", t: "Доступ по отелям", d: "Сотрудник видит только отзывы своих отелей или своего бренда." },
      { ic: "chart", t: "Год к году", d: "Сравнение с тем же периодом прошлого года — с предупреждением, если истории мало." },
      { ic: "mail", t: "Ежедневная сводка", d: "Менеджер отзывов присылает сводку за день в почту, Telegram или в CRM." },
      { ic: "spark", t: "Перевод по кнопке", d: "Отзыв на любом языке переводится по запросу, а не весь архив сразу." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Подключение за один день.",
    n: "Шаг",
    items: [
      { t: "Добавьте точки", d: "Отели или филиалы и ссылки на их страницы на площадках." },
      { t: "Подключите сбор", d: "Для отелей — ключ вашего аккаунта Apify и расписание; для Google — поиск места." },
      { t: "Настройте ответы", d: "Шаблоны, подпись и ИИ-сотрудника «Менеджер отзывов»." },
      { t: "Работайте с очередью", d: "Негатив первым, сводка каждый день, отчёт раз в месяц." },
    ],
  },
  ai: {
    role: "reviews_manager",
    k: "ИИ-сотрудник",
    name: "Менеджер отзывов",
    job: "Черновики ответов и сводки по отзывам",
    text: "Читает новые отзывы, готовит черновики ответов на языке автора, напоминает о неотвеченных, ставит задачи по жалобам и раз в неделю присылает выводы: что улучшилось, что ухудшилось. Публикует ответы только человек.",
    list: ["Готовит черновик ответа на немецком", "Ставит задачу по жалобе на шум", "Собирает сводку отзывов за вчера"],
    hire: "Об ИИ-сотрудниках",
  },
  faq: {
    k: "Вопросы",
    t: "Частые вопросы об отзывах.",
    note: "Не нашли ответ? Напишите — покажем на ваших отзывах.",
    write: "Написать нам",
    groups: [
      {
        g: "Сбор отзывов",
        items: [
          { q: "Подходит ли это не только отелям?", a: "Да. Для любого бизнеса есть отзывы Google о ваших точках с ИИ-анализом и черновиками ответов. Восемь площадок, конкуренты и связь с бронями — в отельной части." },
          { q: "Сколько отзывов Google видит система?", a: "В режиме для любого бизнеса Google отдаёт пять самых новых отзывов за проверку, поэтому проверка идёт регулярно. В отельной части собирается вся история с выбранной даты." },
          { q: "Что нужно для сбора с Booking.com и других площадок?", a: "Аккаунт Apify — сервиса сбора данных. Ключ хранится в зашифрованном виде; система показывает прогноз расхода и останавливает сбор, когда бюджет Apify исчерпан." },
          { q: "Можно ли ограничить, сколько истории загружать?", a: "Да: задаётся дата начала истории и лимит первой загрузки. Старые отзывы можно догрузить позже." },
        ],
      },
      {
        g: "Ответы и ИИ",
        items: [
          { q: "Публикует ли система ответы автоматически?", a: "Нет. Ответ публикуете вы на площадке: система копирует текст и открывает нужную страницу, а отзыв отмечается как отвеченный." },
          { q: "На каком языке ИИ готовит ответ?", a: "На языке автора отзыва; язык проверяется, и при ошибке черновик переписывается." },
          { q: "Нужен ли свой ключ OpenAI?", a: "Нет, можно работать на ИИ платформы. Если хотите, подключите свой ключ OpenAI или Anthropic в настройках ИИ." },
          { q: "Как узнать о плохом отзыве сразу?", a: "Отзыв с оценкой ниже порога создаёт уведомление в CRM, письмо и задачу ответственному." },
        ],
      },
    ],
  },
  more: { k: "Другие решения", t: "Что ещё есть в Lumiva." },
  cta: { k: "Начните сегодня", t: "Соберите все отзывы в одну ленту за 14 дней пробного периода." },
};

const en: ModuleText = {
  crumbs: ["Solutions", "Reviews and reputation"],
  kicker: "Solution · Reviews and reputation",
  t1: "Every review in sight,",
  t2: "every negative one answered.",
  sub: "Reviews from Google, Booking.com, Tripadvisor, HolidayCheck and other platforms in one feed. AI detects sentiment and topics, drafts a reply in the guest's language, and you learn about negative reviews the same day.",
  tryFree: "Try 14 days free",
  demo: "Request a demo",
  demoNote: "Demo data example",
  stats: [
    { v: "8", l: "review platforms for hotels" },
    { v: "100", l: "points — the reputation index scale" },
    { v: "3", l: "report languages: Russian, English, Turkish" },
    { v: "0", l: "replies published by AI without you" },
  ],
  hero: {
    h: "Review feed",
    tag: "scheduled collection",
    rows: [
      ["★★★★★ Booking.com · Anna K.", "\"Wonderful view, very attentive staff\"", "Positive", "ok"],
      ["★★☆☆☆ Google · Mark T.", "\"Noisy at night, the A/C didn't work\"", "Negative", "bad"],
      ["Topic: Room · Air conditioning", "3 mentions this week", "Trend", "warn"],
      ["Reply draft ready", "In English, by the reviews manager", "Draft", "info"],
      ["★★★★☆ HolidayCheck · Jürgen", "Translated with the \"Translate\" button", "Neutral", "mute"],
      ["Task \"Check A/C, room 312\"", "Created from a negative review", "Task", "info"],
    ],
  },
  prob: {
    k: "The problem",
    t: "Reviews are scattered across platforms, and negative ones get noticed a week later.",
    d: "To read reviews, a manager opens five dashboards, doesn't reply to all of them, and recurring complaints — noise, cleaning, breakfast — stay separate stories. Lumiva brings reviews into one feed, sorts them by topic and shows what exactly pulls the rating down.",
  },
  rows: [
    {
      k: "Collection",
      t: "All platforms in one feed.",
      lede: "For hotels, reviews are collected from eight platforms on a schedule you set. For any business — Google reviews of your locations.",
      items: [
        { b: "Hotel platforms.", s: " Google, Booking.com, Tripadvisor, HolidayCheck, Expedia, Check24, Otelpuan, Yandex." },
        { b: "Schedule.", s: " Collect every N hours or on chosen weekdays; volume and cost forecast before running." },
        { b: "Duplicates.", s: " The same review posted on two platforms is not counted twice." },
        { b: "Link to the stay.", s: " A review is matched with the guest's reservation — room and dates are visible." },
      ],
      vis: {
        h: "Collection · today",
        rows: [
          ["Google", "18 new reviews", "Done", "ok"],
          ["Booking.com", "9 new reviews", "Done", "ok"],
          ["Tripadvisor", "4 new reviews", "Done", "ok"],
          ["HolidayCheck", "Collecting", "Running", "warn"],
          ["Cross-platform duplicates", "2 reviews merged", "Checked", "mute"],
        ],
      },
    },
    {
      k: "Analysis",
      t: "Topics and sentiment show what to fix.",
      lede: "AI tags every review by topic — room, cleaning, food, staff, noise — and detects sentiment. The dashboard shows trends, comparison with the previous period and with last year.",
      items: [
        { b: "Topics.", s: " A ready list of topics plus your own; removed topics can be restored with their history." },
        { b: "Dashboard.", s: " Reputation index 0–100, ratings by platform and hotel, a heatmap of complaints and praise." },
        { b: "Competitors.", s: " Each hotel has its own competitor set and topic comparison." },
        { b: "Report.", s: " A PDF in Russian, English or Turkish — download it or send it by email." },
      ],
      vis: {
        h: "Topics · 30 days",
        rows: [
          ["Staff", "142 mentions · 91% positive", "Strength", "ok"],
          ["Food", "88 mentions · 74% positive", "Stable", "mute"],
          ["Cleaning", "51 mentions · 58% positive", "Watch", "warn"],
          ["Noise", "23 mentions · 22% positive", "Problem", "bad"],
          ["Reputation index", "86 of 100, +3 vs last month", "Growing", "ok"],
        ],
      },
    },
    {
      k: "Replies",
      t: "A reply in the guest's language in a minute — you publish it.",
      lede: "The queue of unanswered reviews is sorted by priority: negative ones first. A template or an AI draft is inserted in one click, and you publish it yourself on the platform with one \"Copy and open\" button.",
      items: [
        { b: "Queue.", s: " ← → keys to move, \"Replied — next\" opens the next review right away." },
        { b: "Templates.", s: " Guest name, hotel and signature placeholders; picked by rating and language." },
        { b: "AI drafts.", s: " Prepared by the \"Reviews manager\" AI employee — for negative reviews or all of them." },
        { b: "No auto-publishing.", s: " AI never sends a reply by itself: a person always decides." },
      ],
      vis: {
        h: "Reply queue",
        rows: [
          ["★★☆☆☆ Mark T. · Google", "Draft in English", "Urgent", "bad"],
          ["★★★☆☆ Olga P. · Booking.com", "\"Neutral, RU\" template", "Today", "warn"],
          ["★★★★★ Ali Y. · Otelpuan", "\"Thank you, TR\" template", "Short", "mute"],
          ["Reply copied", "Platform opened for publishing", "Replied", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Control",
    t: "So that no complaint gets lost.",
    items: [
      { ic: "bell", t: "Negative review alerts", d: "A CRM notification and an email when a low-rated review arrives." },
      { ic: "check", t: "Tasks from reviews", d: "A complaint becomes a task in the \"Reviews · hotel\" project, with the room number." },
      { ic: "users", t: "Access by hotel", d: "A staff member sees only the reviews of their hotels or brand." },
      { ic: "chart", t: "Year over year", d: "Comparison with the same period last year — with a warning when history is thin." },
      { ic: "mail", t: "Daily digest", d: "The reviews manager sends a daily digest by email, Telegram or in the CRM." },
      { ic: "spark", t: "Translation on demand", d: "A review in any language is translated on request, not the whole archive at once." },
    ],
  },
  steps: {
    k: "Getting started",
    t: "Connected in one day.",
    n: "Step",
    items: [
      { t: "Add locations", d: "Hotels or branches and links to their pages on the platforms." },
      { t: "Connect collection", d: "For hotels — your Apify account key and a schedule; for Google — a place search." },
      { t: "Set up replies", d: "Templates, a signature and the \"Reviews manager\" AI employee." },
      { t: "Work the queue", d: "Negative first, a digest every day, a report every month." },
    ],
  },
  ai: {
    role: "reviews_manager",
    k: "AI employee",
    name: "Reviews manager",
    job: "Reply drafts and review digests",
    text: "Reads new reviews, drafts replies in the author's language, reminds you about unanswered ones, creates tasks from complaints and sends weekly insights: what got better and what got worse. Only a person publishes replies.",
    list: ["Drafts a reply in German", "Creates a task from a noise complaint", "Compiles yesterday's review digest"],
    hire: "About AI employees",
  },
  faq: {
    k: "Questions",
    t: "Frequently asked questions about reviews.",
    note: "Didn't find an answer? Write to us — we'll show it on your reviews.",
    write: "Write to us",
    groups: [
      {
        g: "Collecting reviews",
        items: [
          { q: "Is it only for hotels?", a: "No. Any business gets Google reviews of its locations with AI analysis and reply drafts. Eight platforms, competitors and the link to reservations are in the hotel part." },
          { q: "How many Google reviews does the system see?", a: "In the any-business mode, Google returns the five newest reviews per check, so checks run regularly. The hotel part collects the full history from the chosen date." },
          { q: "What do I need to collect from Booking.com and other platforms?", a: "An Apify account — a data collection service. The key is stored encrypted; the system shows a cost forecast and pauses collection when the Apify budget runs out." },
          { q: "Can I limit how much history is loaded?", a: "Yes: you set the history start date and the first-load limit. Older reviews can be loaded later." },
        ],
      },
      {
        g: "Replies and AI",
        items: [
          { q: "Does the system publish replies automatically?", a: "No. You publish the reply on the platform: the system copies the text and opens the right page, and the review is marked as replied." },
          { q: "In which language does AI draft the reply?", a: "In the review author's language; the language is checked, and the draft is rewritten if it's wrong." },
          { q: "Do I need my own OpenAI key?", a: "No, you can use the platform's AI. If you prefer, connect your own OpenAI or Anthropic key in the AI settings." },
          { q: "How do I learn about a bad review right away?", a: "A review rated below the threshold creates a CRM notification, an email and a task for the person in charge." },
        ],
      },
    ],
  },
  more: { k: "Other solutions", t: "What else Lumiva offers." },
  cta: { k: "Start today", t: "Bring all your reviews into one feed during a 14-day free trial." },
};

const tr: ModuleText = {
  crumbs: ["Çözümler", "Yorumlar ve itibar"],
  kicker: "Çözüm · Yorumlar ve itibar",
  t1: "Her yorum görünür,",
  t2: "her olumsuz yorum yanıtlanır.",
  sub: "Google, Booking.com, Tripadvisor, HolidayCheck ve diğer platformlardan yorumlar tek akışta. YZ duygu ve konuları belirler, misafirin dilinde yanıt taslağı hazırlar; olumsuz yorumu aynı gün öğrenirsiniz.",
  tryFree: "14 gün ücretsiz deneyin",
  demo: "Demo talep edin",
  demoNote: "Demo veri örneği",
  stats: [
    { v: "8", l: "oteller için yorum platformu" },
    { v: "100", l: "puan — itibar endeksi ölçeği" },
    { v: "3", l: "rapor dili: Rusça, İngilizce, Türkçe" },
    { v: "0", l: "sizsiz YZ tarafından yayınlanan yanıt" },
  ],
  hero: {
    h: "Yorum akışı",
    tag: "planlı toplama",
    rows: [
      ["★★★★★ Booking.com · Anna K.", "\"Harika manzara, çok ilgili personel\"", "Olumlu", "ok"],
      ["★★☆☆☆ Google · Mark T.", "\"Gece gürültülü, klima çalışmadı\"", "Olumsuz", "bad"],
      ["Konu: Oda · Klima", "Bu hafta 3 bahsetme", "Trend", "warn"],
      ["Yanıt taslağı hazır", "İngilizce, yorum yöneticisi hazırladı", "Taslak", "info"],
      ["★★★★☆ HolidayCheck · Jürgen", "\"Çevir\" düğmesiyle çevrildi", "Nötr", "mute"],
      ["\"Klimayı kontrol et, oda 312\" görevi", "Olumsuz yorumdan oluşturuldu", "Görev", "info"],
    ],
  },
  prob: {
    k: "Sorun",
    t: "Yorumlar platformlara dağılmış, olumsuzlar bir hafta sonra fark ediliyor.",
    d: "Yorumları okumak için yönetici beş paneli açıyor, hepsine yanıt vermiyor; tekrar eden şikayetler — gürültü, temizlik, kahvaltı — ayrı hikayeler olarak kalıyor. Lumiva yorumları tek akışta toplar, konulara ayırır ve puanı tam olarak neyin düşürdüğünü gösterir.",
  },
  rows: [
    {
      k: "Toplama",
      t: "Tüm platformlar tek akışta.",
      lede: "Oteller için yorumlar sekiz platformdan, sizin belirlediğiniz takvimle toplanır. Her işletme için — şubelerinizin Google yorumları.",
      items: [
        { b: "Otel platformları.", s: " Google, Booking.com, Tripadvisor, HolidayCheck, Expedia, Check24, Otelpuan, Yandex." },
        { b: "Takvim.", s: " N saatte bir veya seçilen günlerde toplama; çalıştırmadan önce hacim ve maliyet tahmini." },
        { b: "Mükerrerler.", s: " İki platformda yayınlanan aynı yorum iki kez sayılmaz." },
        { b: "Konaklamayla bağlantı.", s: " Yorum misafirin rezervasyonuyla eşleşir — oda ve tarihler görünür." },
      ],
      vis: {
        h: "Toplama · bugün",
        rows: [
          ["Google", "18 yeni yorum", "Tamam", "ok"],
          ["Booking.com", "9 yeni yorum", "Tamam", "ok"],
          ["Tripadvisor", "4 yeni yorum", "Tamam", "ok"],
          ["HolidayCheck", "Toplanıyor", "Çalışıyor", "warn"],
          ["Platformlar arası mükerrer", "2 yorum birleştirildi", "Kontrol edildi", "mute"],
        ],
      },
    },
    {
      k: "Analiz",
      t: "Konular ve duygu neyin düzeltileceğini gösterir.",
      lede: "YZ her yorumu konulara ayırır — oda, temizlik, yemek, personel, gürültü — ve duyguyu belirler. Pano trendleri, önceki dönemle ve geçen yılla karşılaştırmayı gösterir.",
      items: [
        { b: "Konular.", s: " Hazır konu listesi ve kendi konularınız; silinen konular geçmişiyle geri getirilebilir." },
        { b: "Pano.", s: " 0–100 itibar endeksi, platform ve otele göre puanlar, şikayet ve övgü ısı haritası." },
        { b: "Rakipler.", s: " Her otelin kendi rakip seti ve konu karşılaştırması." },
        { b: "Rapor.", s: " Rusça, İngilizce veya Türkçe PDF — indirin veya e-postayla gönderin." },
      ],
      vis: {
        h: "Konular · 30 gün",
        rows: [
          ["Personel", "142 bahsetme · %91 olumlu", "Güçlü yan", "ok"],
          ["Yemek", "88 bahsetme · %74 olumlu", "Stabil", "mute"],
          ["Temizlik", "51 bahsetme · %58 olumlu", "Dikkat", "warn"],
          ["Gürültü", "23 bahsetme · %22 olumlu", "Sorun", "bad"],
          ["İtibar endeksi", "100 üzerinden 86, geçen aya göre +3", "Artış", "ok"],
        ],
      },
    },
    {
      k: "Yanıtlar",
      t: "Misafirin dilinde yanıt bir dakikada — yayınlayan sizsiniz.",
      lede: "Yanıtsız yorumlar kuyruğu önceliğe göre sıralanır: önce olumsuzlar. Şablon veya YZ taslağı tek tıkla eklenir, yayını siz platformda tek bir \"Kopyala ve aç\" düğmesiyle yaparsınız.",
      items: [
        { b: "Kuyruk.", s: " Geçiş için ← → tuşları, \"Yanıtladım — sonraki\" hemen sıradaki yorumu açar." },
        { b: "Şablonlar.", s: " Misafir adı, otel ve imza yer tutucuları; puana ve dile göre seçim." },
        { b: "YZ taslakları.", s: " \"Yorum yöneticisi\" YZ çalışanı hazırlar — olumsuzlar için veya hepsi için." },
        { b: "Otomatik yayın yok.", s: " YZ yanıtı asla kendisi göndermez: kararı her zaman bir insan verir." },
      ],
      vis: {
        h: "Yanıt kuyruğu",
        rows: [
          ["★★☆☆☆ Mark T. · Google", "İngilizce taslak", "Acil", "bad"],
          ["★★★☆☆ Olga P. · Booking.com", "\"Nötr, RU\" şablonu", "Bugün", "warn"],
          ["★★★★★ Ali Y. · Otelpuan", "\"Teşekkür, TR\" şablonu", "Kısa", "mute"],
          ["Yanıt kopyalandı", "Yayın için platform açıldı", "Yanıtlandı", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Kontrol",
    t: "Hiçbir şikayet kaybolmasın diye.",
    items: [
      { ic: "bell", t: "Olumsuz yorum uyarıları", d: "Düşük puanlı yorum geldiğinde CRM bildirimi ve e-posta." },
      { ic: "check", t: "Yorumlardan görevler", d: "Şikayet, oda numarasıyla \"Yorumlar · otel\" projesinde göreve dönüşür." },
      { ic: "users", t: "Otele göre erişim", d: "Personel yalnızca kendi otellerinin veya markasının yorumlarını görür." },
      { ic: "chart", t: "Yıldan yıla", d: "Geçen yılın aynı dönemiyle karşılaştırma — geçmiş azsa uyarıyla." },
      { ic: "mail", t: "Günlük özet", d: "Yorum yöneticisi günlük özeti e-posta, Telegram veya CRM üzerinden gönderir." },
      { ic: "spark", t: "İsteğe bağlı çeviri", d: "Her dildeki yorum istek üzerine çevrilir, tüm arşiv birden değil." },
    ],
  },
  steps: {
    k: "Başlangıç",
    t: "Bir günde bağlantı.",
    n: "Adım",
    items: [
      { t: "Noktaları ekleyin", d: "Oteller veya şubeler ve platformlardaki sayfalarının bağlantıları." },
      { t: "Toplamayı bağlayın", d: "Oteller için Apify hesap anahtarınız ve takvim; Google için yer araması." },
      { t: "Yanıtları ayarlayın", d: "Şablonlar, imza ve \"Yorum yöneticisi\" YZ çalışanı." },
      { t: "Kuyrukla çalışın", d: "Önce olumsuzlar, her gün özet, her ay rapor." },
    ],
  },
  ai: {
    role: "reviews_manager",
    k: "YZ çalışanı",
    name: "Yorum yöneticisi",
    job: "Yanıt taslakları ve yorum özetleri",
    text: "Yeni yorumları okur, yazarın dilinde yanıt taslakları hazırlar, yanıtsızları hatırlatır, şikayetlerden görev oluşturur ve haftalık çıkarımlar gönderir: ne iyileşti, ne kötüleşti. Yanıtları yalnızca insan yayınlar.",
    list: ["Almanca yanıt taslağı hazırlıyor", "Gürültü şikayetinden görev oluşturuyor", "Dünün yorum özetini derliyor"],
    hire: "YZ çalışanları hakkında",
  },
  faq: {
    k: "Sorular",
    t: "Yorumlar hakkında sık sorulan sorular.",
    note: "Yanıt bulamadınız mı? Yazın — kendi yorumlarınızda gösterelim.",
    write: "Bize yazın",
    groups: [
      {
        g: "Yorum toplama",
        items: [
          { q: "Sadece oteller için mi?", a: "Hayır. Her işletme şubelerinin Google yorumlarını YZ analizi ve yanıt taslaklarıyla alır. Sekiz platform, rakipler ve rezervasyon bağlantısı otel bölümündedir." },
          { q: "Sistem kaç Google yorumu görüyor?", a: "Her işletme modunda Google her kontrolde en yeni beş yorumu verir, bu yüzden kontroller düzenli yapılır. Otel bölümü seçilen tarihten itibaren tüm geçmişi toplar." },
          { q: "Booking.com ve diğer platformlardan toplamak için ne gerekir?", a: "Bir Apify hesabı — veri toplama servisi. Anahtar şifreli saklanır; sistem maliyet tahmini gösterir ve Apify bütçesi bitince toplamayı durdurur." },
          { q: "Ne kadar geçmiş yükleneceğini sınırlayabilir miyim?", a: "Evet: geçmiş başlangıç tarihi ve ilk yükleme limiti belirlenir. Eski yorumlar sonra yüklenebilir." },
        ],
      },
      {
        g: "Yanıtlar ve YZ",
        items: [
          { q: "Sistem yanıtları otomatik yayınlıyor mu?", a: "Hayır. Yanıtı platformda siz yayınlarsınız: sistem metni kopyalar ve doğru sayfayı açar, yorum yanıtlandı olarak işaretlenir." },
          { q: "YZ yanıtı hangi dilde hazırlıyor?", a: "Yorum yazarının dilinde; dil kontrol edilir, yanlışsa taslak yeniden yazılır." },
          { q: "Kendi OpenAI anahtarım gerekli mi?", a: "Hayır, platformun YZ'siyle çalışabilirsiniz. İsterseniz YZ ayarlarında kendi OpenAI veya Anthropic anahtarınızı bağlayın." },
          { q: "Kötü bir yorumu hemen nasıl öğrenirim?", a: "Eşiğin altındaki yorum CRM bildirimi, e-posta ve sorumluya görev oluşturur." },
        ],
      },
    ],
  },
  more: { k: "Diğer çözümler", t: "Lumiva'da başka neler var." },
  cta: { k: "Bugün başlayın", t: "14 günlük ücretsiz denemede tüm yorumlarınızı tek akışta toplayın." },
};

const uk: ModuleText = {
  crumbs: ["Рішення", "Відгуки та репутація"],
  kicker: "Рішення · Відгуки та репутація",
  t1: "Кожен відгук — на виду,",
  t2: "кожен негатив — із відповіддю.",
  sub: "Відгуки з Google, Booking.com, Tripadvisor, HolidayCheck та інших майданчиків в одній стрічці. ШІ визначає тональність і теми, готує чернетку відповіді мовою гостя, а про негатив ви дізнаєтеся того ж дня.",
  tryFree: "Спробувати 14 днів",
  demo: "Замовити демо",
  demoNote: "Приклад на демо-даних",
  stats: [
    { v: "8", l: "майданчиків відгуків для готелів" },
    { v: "100", l: "балів — шкала індексу репутації" },
    { v: "3", l: "мови звітів: англійська, турецька, російська" },
    { v: "0", l: "відповідей, опублікованих ШІ без вас" },
  ],
  hero: {
    h: "Стрічка відгуків",
    tag: "збір за розкладом",
    rows: [
      ["★★★★★ Booking.com · Anna K.", "«Чудовий краєвид, персонал дуже уважний»", "Позитив", "ok"],
      ["★★☆☆☆ Google · Mark T.", "«Шумно вночі, кондиціонер не працював»", "Негатив", "bad"],
      ["Тема: Номер · Кондиціонер", "3 згадки за тиждень", "Тренд", "warn"],
      ["Чернетка відповіді готова", "Англійською, підготував менеджер відгуків", "Чернетка", "info"],
      ["★★★★☆ HolidayCheck · Jürgen", "Переклад за кнопкою «Перекласти»", "Нейтрально", "mute"],
      ["Задача «Перевірити кондиціонер, № 312»", "Створена за негативним відгуком", "Задача", "info"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Відгуки розкидані по майданчиках, а негатив помічають за тиждень.",
    d: "Щоб прочитати відгуки, менеджер відкриває п'ять кабінетів, відповідає не всім, а повторювані скарги — шум, прибирання, сніданок — так і залишаються окремими історіями. Lumiva збирає відгуки в одну стрічку, розкладає за темами і показує, що саме псує оцінку.",
  },
  rows: [
    {
      k: "Збір",
      t: "Усі майданчики — в одній стрічці.",
      lede: "Для готелів відгуки збираються з восьми майданчиків за розкладом, який ви задаєте самі. Для будь-якого бізнесу — відгуки Google про ваші точки.",
      items: [
        { b: "Майданчики готелів.", s: " Google, Booking.com, Tripadvisor, HolidayCheck, Expedia, Check24, Otelpuan та інші." },
        { b: "Розклад.", s: " Збір раз на N годин або за днями тижня; прогноз обсягу та витрат до запуску." },
        { b: "Дублі.", s: " Той самий відгук, опублікований на двох майданчиках, не рахується двічі." },
        { b: "Зв'язок із бронею.", s: " Відгук зіставляється з проживанням гостя — видно номер і дати." },
      ],
      vis: {
        h: "Збір · сьогодні",
        rows: [
          ["Google", "18 нових відгуків", "Готово", "ok"],
          ["Booking.com", "9 нових відгуків", "Готово", "ok"],
          ["Tripadvisor", "4 нових відгуки", "Готово", "ok"],
          ["HolidayCheck", "Триває збір", "У роботі", "warn"],
          ["Дублі між майданчиками", "2 відгуки об'єднано", "Перевірено", "mute"],
        ],
      },
    },
    {
      k: "Аналіз",
      t: "Теми та тональність показують, що виправляти.",
      lede: "ШІ розмічає кожен відгук за темами — номер, прибирання, харчування, персонал, шум — і визначає тональність. Дашборд показує динаміку, порівняння з минулим періодом і з минулим роком.",
      items: [
        { b: "Теми.", s: " Готовий список тем плюс власні; видалені теми можна повернути разом з історією." },
        { b: "Дашборд.", s: " Індекс репутації 0–100, оцінки за майданчиками та готелями, теплова карта скарг і похвал." },
        { b: "Конкуренти.", s: " Для кожного готелю — свій набір конкурентів і порівняння за темами." },
        { b: "Звіт.", s: " PDF англійською, турецькою або російською — завантажити або надіслати листом." },
      ],
      vis: {
        h: "Теми · 30 днів",
        rows: [
          ["Персонал", "142 згадки · 91 % позитив", "Сильна сторона", "ok"],
          ["Харчування", "88 згадок · 74 % позитив", "Стабільно", "mute"],
          ["Прибирання", "51 згадка · 58 % позитив", "Увага", "warn"],
          ["Шум", "23 згадки · 22 % позитив", "Проблема", "bad"],
          ["Індекс репутації", "86 зі 100, +3 до минулого місяця", "Зростання", "ok"],
        ],
      },
    },
    {
      k: "Відповіді",
      t: "Відповідь мовою гостя — за хвилину, публікуєте ви.",
      lede: "Черга відгуків без відповіді йде за пріоритетом: спершу негатив. Шаблон або чернетка ШІ підставляється в один клік, а публікуєте ви самі — на майданчику, однією кнопкою «Скопіювати й відкрити».",
      items: [
        { b: "Черга.", s: " Клавіші ← → для переходу, «Відповів — далі» одразу відкриває наступний відгук." },
        { b: "Шаблони.", s: " Підстановка імені гостя, готелю та підпису; підбір за оцінкою та мовою." },
        { b: "Чернетки ШІ.", s: " Готує ШІ-співробітник «Менеджер відгуків» — для негативу або для всіх відгуків." },
        { b: "Без автопублікації.", s: " ШІ ніколи не надсилає відповідь сам: рішення завжди за людиною." },
      ],
      vis: {
        h: "Черга відповідей",
        rows: [
          ["★★☆☆☆ Mark T. · Google", "Чернетка англійською", "Терміново", "bad"],
          ["★★★☆☆ Olga P. · Booking.com", "Шаблон «Нейтральний, UK»", "Сьогодні", "warn"],
          ["★★★★★ Ali Y. · Otelpuan", "Шаблон «Подяка, TR»", "Короткий", "mute"],
          ["Відповідь скопійовано", "Відкрито майданчик для публікації", "Відповіли", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Контроль",
    t: "Щоб жодна скарга не загубилася.",
    items: [
      { ic: "bell", t: "Сповіщення про негатив", d: "Сповіщення в CRM і лист, коли надходить відгук із низькою оцінкою." },
      { ic: "check", t: "Задачі за відгуками", d: "Скарга перетворюється на задачу в проєкті «Відгуки · готель» із номером кімнати." },
      { ic: "users", t: "Доступ за готелями", d: "Співробітник бачить лише відгуки своїх готелів або свого бренду." },
      { ic: "chart", t: "Рік до року", d: "Порівняння з тим самим періодом минулого року — з попередженням, якщо історії мало." },
      { ic: "mail", t: "Щоденне зведення", d: "Менеджер відгуків надсилає зведення за день на пошту, у Telegram або в CRM." },
      { ic: "spark", t: "Переклад за кнопкою", d: "Відгук будь-якою мовою перекладається на запит, а не весь архів одразу." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Підключення за один день.",
    n: "Крок",
    items: [
      { t: "Додайте точки", d: "Готелі або філії та посилання на їхні сторінки на майданчиках." },
      { t: "Підключіть збір", d: "Для готелів — ключ вашого акаунта Apify і розклад; для Google — пошук місця." },
      { t: "Налаштуйте відповіді", d: "Шаблони, підпис і ШІ-співробітника «Менеджер відгуків»." },
      { t: "Працюйте з чергою", d: "Негатив першим, зведення щодня, звіт раз на місяць." },
    ],
  },
  ai: {
    role: "reviews_manager",
    k: "ШІ-співробітник",
    name: "Менеджер відгуків",
    job: "Чернетки відповідей і зведення за відгуками",
    text: "Читає нові відгуки, готує чернетки відповідей мовою автора, нагадує про відгуки без відповіді, ставить задачі за скаргами і раз на тиждень надсилає висновки: що покращилося, що погіршилося. Публікує відповіді лише людина.",
    list: ["Готує чернетку відповіді німецькою", "Ставить задачу за скаргою на шум", "Збирає зведення відгуків за вчора"],
    hire: "Про ШІ-співробітників",
  },
  faq: {
    k: "Питання",
    t: "Часті питання про відгуки.",
    note: "Не знайшли відповідь? Напишіть — покажемо на ваших відгуках.",
    write: "Написати нам",
    groups: [
      {
        g: "Збір відгуків",
        items: [
          { q: "Чи підходить це не лише готелям?", a: "Так. Для будь-якого бізнесу є відгуки Google про ваші точки з ШІ-аналізом і чернетками відповідей. Вісім майданчиків, конкуренти та зв'язок із бронями — у готельній частині." },
          { q: "Скільки відгуків Google бачить система?", a: "У режимі для будь-якого бізнесу Google віддає п'ять найновіших відгуків за перевірку, тому перевірка йде регулярно. У готельній частині збирається вся історія з обраної дати." },
          { q: "Що потрібно для збору з Booking.com та інших майданчиків?", a: "Акаунт Apify — сервісу збору даних. Ключ зберігається в зашифрованому вигляді; система показує прогноз витрат і зупиняє збір, коли бюджет Apify вичерпано." },
          { q: "Чи можна обмежити, скільки історії завантажувати?", a: "Так: задається дата початку історії та ліміт першого завантаження. Старі відгуки можна довантажити пізніше." },
        ],
      },
      {
        g: "Відповіді та ШІ",
        items: [
          { q: "Чи публікує система відповіді автоматично?", a: "Ні. Відповідь публікуєте ви на майданчику: система копіює текст і відкриває потрібну сторінку, а відгук позначається як такий, на який відповіли." },
          { q: "Якою мовою ШІ готує відповідь?", a: "Мовою автора відгуку; мова перевіряється, і в разі помилки чернетка переписується." },
          { q: "Чи потрібен власний ключ OpenAI?", a: "Ні, можна працювати на ШІ платформи. Якщо хочете, підключіть власний ключ OpenAI або Anthropic у налаштуваннях ШІ." },
          { q: "Як дізнатися про поганий відгук одразу?", a: "Відгук з оцінкою нижче за поріг створює сповіщення в CRM, лист і задачу відповідальному." },
        ],
      },
    ],
  },
  more: { k: "Інші рішення", t: "Що ще є в Lumiva." },
  cta: { k: "Почніть сьогодні", t: "Зберіть усі відгуки в одну стрічку за 14 днів пробного періоду." },
};

export const REVIEWS_T: Record<'ru' | 'en' | 'tr' | 'uk', ModuleText> = { ru, en, tr, uk };
