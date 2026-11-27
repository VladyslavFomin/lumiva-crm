/**
 * «Решения · Контент и соцсети». Проверено по backend/src/content (2026-11-16): один движок публикации с адаптерами
 * сетей (NETWORKS: Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube, TikTok), контент-план со статусами
 * draft/review/approved, пост → свой вариант текста под каждую сеть, планирование, cron публикации раз в минуту
 * с 3 повторами, метрики раз в час за 30 дней, лучшее время публикации, A/B-тексты, Canva (свои дизайны и брендовые
 * шаблоны), режимы канала «предлагать / с согласованием / авто» (авто — только из утверждённого плана),
 * ИИ-сотрудник SMM и контент-отдел ИИ-офиса. Страница компании LinkedIn — после одобрения API LinkedIn.
 */
import type { ModuleText } from './ModuleSolution';

const ru: ModuleText = {
  crumbs: ["Решения", "Контент и соцсети"],
  kicker: "Решение · Контент и соцсети",
  t1: "Контент-план, согласование и публикация",
  t2: "во все соцсети из одного места.",
  sub: "Один пост — свои тексты для Instagram, Telegram, LinkedIn, VK и других сетей. План согласуется до публикации, посты выходят по расписанию, а статистика собирается сама. ИИ-сотрудник SMM готовит посты по вашему стилю.",
  tryFree: "Попробовать 14 дней",
  demo: "Запросить демо",
  demoNote: "Пример на демо-данных",
  stats: [
    { v: "8", l: "сетей: Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube, TikTok" },
    { v: "3", l: "режима работы канала: предлагать, с согласованием, авто" },
    { v: "3", l: "попытки публикации при сбое сети" },
    { v: "30", l: "дней — период сбора статистики по каждому посту" },
  ],
  hero: {
    h: "Контент-план · неделя",
    tag: "по расписанию",
    rows: [
      ["Пн 10:00 · Карусель «5 видов из номеров»", "Instagram, Facebook", "Опубликован", "ok"],
      ["Вт 12:30 · Новость о раннем бронировании", "Telegram, VK", "Запланирован", "info"],
      ["Ср 09:00 · Статья для партнёров", "LinkedIn", "На согласовании", "warn"],
      ["Чт 18:00 · Reels «Утро в отеле»", "Instagram, YouTube Shorts, TikTok", "Черновик", "mute"],
      ["Пт 11:00 · Пост «Меню недели»", "Threads", "Ошибка сети → повтор", "bad"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Посты живут в заметках, а согласование — в переписке.",
    d: "SMM-менеджер пишет пост, пересылает руководителю, получает правки в мессенджере, вручную публикует в пяти сетях с разными форматами и забывает собрать статистику. Lumiva даёт один план, одно согласование и одну кнопку публикации для всех сетей.",
  },
  rows: [
    {
      k: "План",
      t: "Контент-план с согласованием до публикации.",
      lede: "Посты собираются в план на период. Руководитель утверждает план или отдельные посты, оставляет правки — и только утверждённое уходит в публикацию.",
      items: [
        { b: "Календарь.", s: " Посты по дням и времени, рубрики и форматы: пост, карусель, сторис, reels, статья." },
        { b: "Согласование.", s: " Черновик → на согласовании → правки → утверждён; кто и когда утвердил." },
        { b: "Режимы канала.", s: " Предлагать, с согласованием или авто — авто публикует только из утверждённого плана." },
        { b: "Лучшее время.", s: " Система подсказывает время публикации по статистике прошлых постов." },
      ],
      vis: {
        h: "Согласование",
        rows: [
          ["План «Ноябрь, неделя 3»", "12 постов · 4 сети", "На согласовании", "warn"],
          ["Пост «Раннее бронирование»", "Правка: «добавить даты акции»", "Правки", "bad"],
          ["Пост «Раннее бронирование»", "Даты добавлены", "Утверждён", "ok"],
          ["План «Ноябрь, неделя 3»", "Утвердила: руководитель маркетинга", "Утверждён", "ok"],
        ],
      },
    },
    {
      k: "Публикация",
      t: "Один пост — свой вариант под каждую сеть.",
      lede: "Текст, картинки и время задаются для каждой сети отдельно. Перед публикацией пост проверяется на ограничения сети — длину текста и число картинок.",
      items: [
        { b: "Восемь сетей.", s: " Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube и TikTok через их официальные API." },
        { b: "Проверка формата.", s: " Лимиты символов и картинок проверяются до отправки, а не после ошибки." },
        { b: "Повторы.", s: " При сбое сети — три повторные попытки с паузой; ошибка видна в посте." },
        { b: "Canva.", s: " Свои дизайны и брендовые шаблоны Canva попадают в пост без скачивания вручную." },
      ],
      vis: {
        h: "Пост «Утро в отеле»",
        rows: [
          ["Instagram · Reels", "Текст 1 980 / 2 200 символов", "Готов", "ok"],
          ["Telegram · канал", "Альбом из 4 фото", "Готов", "ok"],
          ["LinkedIn · профиль", "Короткий текст для партнёров", "Готов", "ok"],
          ["Threads", "Текст 512 / 500 — нужно сократить", "Проверка", "bad"],
        ],
      },
    },
    {
      k: "Статистика",
      t: "Охваты и реакции собираются сами.",
      lede: "Метрики каждого опубликованного поста обновляются каждый час в течение 30 дней. Видно, какие рубрики, форматы и тексты работают лучше.",
      items: [
        { b: "По постам.", s: " Просмотры, реакции, комментарии и переходы — по каждой сети." },
        { b: "По каналам.", s: " Динамика аудитории и активность канала." },
        { b: "A/B-тексты.", s: " Два варианта текста одного поста — сравнение результатов." },
        { b: "Для ИИ.", s: " Статистика подсказывает ИИ-сотруднику, что и когда публиковать." },
      ],
      vis: {
        h: "Статистика · 30 дней",
        rows: [
          ["Карусель «5 видов из номеров»", "Instagram · 18,4 тыс. просмотров", "Лидер", "ok"],
          ["A/B: «Раннее бронирование»", "Вариант B +32 % реакций", "A/B", "info"],
          ["Новость в Telegram", "4,1 тыс. просмотров", "Норма", "mute"],
          ["Лучшее время", "Вт и Чт, 18:00–20:00", "Совет", "info"],
        ],
      },
    },
  ],
  cards: {
    k: "Детали",
    t: "Что ещё умеет контент-движок.",
    items: [
      { ic: "cal", t: "Расписание", d: "Публикация в выбранное время по часовому поясу компании." },
      { ic: "check", t: "Одобрение картинок", d: "Каждая картинка поста согласуется отдельно от текста." },
      { ic: "users", t: "Права", d: "Кто пишет, кто согласует и кто публикует — по правам сотрудников." },
      { ic: "log", t: "Библиотека постов", d: "Все посты, их варианты, ссылки на публикации и ошибки — в одном списке." },
      { ic: "spark", t: "ИИ-офис", d: "Контент-отдел ИИ-офиса готовит план и посты на основе ваших материалов." },
      { ic: "shield", t: "Ваши аккаунты", d: "Сети подключаются через OAuth к вашим страницам — доступ можно отозвать в любой момент." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "От подключения до первого поста.",
    n: "Шаг",
    items: [
      { t: "Каналы", d: "Подключите страницы и каналы в «Каналах» — по OAuth или ботом Telegram." },
      { t: "План", d: "Соберите посты на неделю вручную или поручите ИИ-сотруднику." },
      { t: "Согласование", d: "Утвердите план — посты встанут в расписание." },
      { t: "Статистика", d: "Смотрите результаты и меняйте план по данным." },
    ],
  },
  ai: {
    role: "smm_manager",
    k: "ИИ-сотрудник",
    name: "SMM-менеджер",
    job: "Готовит посты и контент-план",
    text: "Пишет посты в стиле вашей компании, подбирает рубрики и время публикации по статистике, делает варианты под разные сети. В режиме с согласованием ничего не публикует без вашего одобрения.",
    list: ["Готовит пост к Чт 18:00", "Делает вариант текста для LinkedIn", "Предлагает рубрики на следующую неделю"],
    hire: "Об ИИ-сотрудниках",
  },
  faq: {
    k: "Вопросы",
    t: "Частые вопросы о контенте.",
    note: "Не нашли ответ? Напишите — покажем на ваших каналах.",
    write: "Написать нам",
    groups: [
      {
        g: "Сети",
        items: [
          { q: "Можно ли публиковать от имени страницы компании в LinkedIn?", a: "Сейчас — от личного профиля. Публикация от страницы компании включится после одобрения доступа к API со стороны LinkedIn." },
          { q: "Нужны ли какие-то разрешения от соцсетей?", a: "Вы подключаете свои страницы через вход в соцсеть и выдаёте права на публикацию. Для Instagram нужен бизнес-аккаунт или аккаунт автора, связанный со страницей Facebook." },
          { q: "Поддерживается ли Google Business Profile?", a: "Пока нет — публикации в Google Business Profile запланированы после получения доступа к API Google." },
        ],
      },
      {
        g: "ИИ и работа",
        items: [
          { q: "Может ли ИИ публиковать сам?", a: "Только если вы включили режим «авто» для канала, и только посты из утверждённого плана. В остальных режимах ИИ предлагает, а решает человек." },
          { q: "Нужен ли свой ключ ИИ?", a: "Нет, можно работать на ИИ платформы. Можно подключить свой ключ OpenAI или Anthropic." },
          { q: "Что если публикация не прошла?", a: "Система повторит попытку три раза с паузой. Если сеть всё равно отказала, в посте видна причина." },
          { q: "Можно ли использовать Canva?", a: "Да: подключите свой аккаунт Canva, выбирайте дизайны или открывайте редактор прямо из поста." },
        ],
      },
    ],
  },
  more: { k: "Другие решения", t: "Что ещё есть в Lumiva." },
  cta: { k: "Начните сегодня", t: "Запустите контент-план во всех сетях за 14 дней пробного периода." },
};

const en: ModuleText = {
  crumbs: ["Solutions", "Content and social media"],
  kicker: "Solution · Content and social media",
  t1: "Content plan, approval and publishing",
  t2: "to every network from one place.",
  sub: "One post — its own texts for Instagram, Telegram, LinkedIn, VK and other networks. The plan is approved before publishing, posts go out on schedule and statistics collect themselves. The SMM AI employee drafts posts in your style.",
  tryFree: "Try 14 days free",
  demo: "Request a demo",
  demoNote: "Demo data example",
  stats: [
    { v: "8", l: "networks: Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube, TikTok" },
    { v: "3", l: "channel modes: suggest, with approval, auto" },
    { v: "3", l: "publishing retries if a network fails" },
    { v: "30", l: "days — statistics collection period for each post" },
  ],
  hero: {
    h: "Content plan · week",
    tag: "scheduled",
    rows: [
      ["Mon 10:00 · Carousel \"5 room views\"", "Instagram, Facebook", "Published", "ok"],
      ["Tue 12:30 · Early booking news", "Telegram, VK", "Scheduled", "info"],
      ["Wed 09:00 · Article for partners", "LinkedIn", "In review", "warn"],
      ["Thu 18:00 · Reels \"Morning at the hotel\"", "Instagram, YouTube Shorts, TikTok", "Draft", "mute"],
      ["Fri 11:00 · \"Menu of the week\" post", "Threads", "Network error → retry", "bad"],
    ],
  },
  prob: {
    k: "The problem",
    t: "Posts live in notes, and approval lives in chats.",
    d: "An SMM manager writes a post, forwards it to the boss, gets edits in a messenger, publishes by hand to five networks with different formats and forgets to collect statistics. Lumiva gives you one plan, one approval and one publish button for every network.",
  },
  rows: [
    {
      k: "Plan",
      t: "A content plan approved before publishing.",
      lede: "Posts are collected into a plan for a period. A manager approves the plan or single posts and leaves edits — and only approved posts go out.",
      items: [
        { b: "Calendar.", s: " Posts by day and time, topics and formats: post, carousel, story, reels, article." },
        { b: "Approval.", s: " Draft → in review → changes → approved; who approved and when." },
        { b: "Channel modes.", s: " Suggest, with approval or auto — auto publishes only from an approved plan." },
        { b: "Best time.", s: " The system suggests a posting time based on past post statistics." },
      ],
      vis: {
        h: "Approval",
        rows: [
          ["Plan \"November, week 3\"", "12 posts · 4 networks", "In review", "warn"],
          ["\"Early booking\" post", "Edit: \"add promotion dates\"", "Changes", "bad"],
          ["\"Early booking\" post", "Dates added", "Approved", "ok"],
          ["Plan \"November, week 3\"", "Approved by: head of marketing", "Approved", "ok"],
        ],
      },
    },
    {
      k: "Publishing",
      t: "One post — its own version for every network.",
      lede: "Text, images and time are set for each network separately. Before publishing, the post is checked against the network's limits — text length and number of images.",
      items: [
        { b: "Eight networks.", s: " Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube and TikTok via their official APIs." },
        { b: "Format check.", s: " Character and image limits are checked before sending, not after an error." },
        { b: "Retries.", s: " If a network fails — three retries with a pause; the error is shown on the post." },
        { b: "Canva.", s: " Your Canva designs and brand templates go into the post without manual downloads." },
      ],
      vis: {
        h: "Post \"Morning at the hotel\"",
        rows: [
          ["Instagram · Reels", "Text 1,980 / 2,200 characters", "Ready", "ok"],
          ["Telegram · channel", "Album of 4 photos", "Ready", "ok"],
          ["LinkedIn · profile", "Short text for partners", "Ready", "ok"],
          ["Threads", "Text 512 / 500 — needs shortening", "Check", "bad"],
        ],
      },
    },
    {
      k: "Statistics",
      t: "Reach and reactions collect themselves.",
      lede: "Metrics for every published post are refreshed hourly for 30 days. You see which topics, formats and texts work best.",
      items: [
        { b: "By post.", s: " Views, reactions, comments and clicks — for each network." },
        { b: "By channel.", s: " Audience trends and channel activity." },
        { b: "A/B texts.", s: " Two text versions of one post — compare the results." },
        { b: "For AI.", s: " Statistics tell the AI employee what to publish and when." },
      ],
      vis: {
        h: "Statistics · 30 days",
        rows: [
          ["Carousel \"5 room views\"", "Instagram · 18.4K views", "Top", "ok"],
          ["A/B: \"Early booking\"", "Version B +32% reactions", "A/B", "info"],
          ["Telegram news", "4.1K views", "Normal", "mute"],
          ["Best time", "Tue and Thu, 18:00–20:00", "Tip", "info"],
        ],
      },
    },
  ],
  cards: {
    k: "Details",
    t: "What else the content engine does.",
    items: [
      { ic: "cal", t: "Scheduling", d: "Publishing at the chosen time in the company's time zone." },
      { ic: "check", t: "Image approval", d: "Each post image is approved separately from the text." },
      { ic: "users", t: "Permissions", d: "Who writes, who approves and who publishes — by staff permissions." },
      { ic: "log", t: "Post library", d: "All posts, their versions, publication links and errors in one list." },
      { ic: "spark", t: "AI office", d: "The AI office content department drafts the plan and posts from your materials." },
      { ic: "shield", t: "Your accounts", d: "Networks are connected to your pages via OAuth — access can be revoked at any time." },
    ],
  },
  steps: {
    k: "Getting started",
    t: "From connecting to the first post.",
    n: "Step",
    items: [
      { t: "Channels", d: "Connect pages and channels in Channels — via OAuth or a Telegram bot." },
      { t: "Plan", d: "Put together a week of posts by hand or assign it to the AI employee." },
      { t: "Approval", d: "Approve the plan — posts go into the schedule." },
      { t: "Statistics", d: "Review results and adjust the plan based on data." },
    ],
  },
  ai: {
    role: "smm_manager",
    k: "AI employee",
    name: "SMM manager",
    job: "Drafts posts and the content plan",
    text: "Writes posts in your company's style, picks topics and posting times from statistics and makes versions for different networks. In approval mode it publishes nothing without your sign-off.",
    list: ["Drafting a post for Thu 18:00", "Making a LinkedIn text version", "Suggesting topics for next week"],
    hire: "About AI employees",
  },
  faq: {
    k: "Questions",
    t: "Frequently asked questions about content.",
    note: "Didn't find an answer? Write to us — we'll show it on your channels.",
    write: "Write to us",
    groups: [
      {
        g: "Networks",
        items: [
          { q: "Can I post as a LinkedIn company page?", a: "Currently from a personal profile. Posting as a company page will be enabled once LinkedIn approves API access." },
          { q: "Do I need any permissions from the networks?", a: "You connect your pages by signing in to the network and granting publishing rights. Instagram needs a business or creator account linked to a Facebook page." },
          { q: "Is Google Business Profile supported?", a: "Not yet — Google Business Profile posts are planned once Google grants API access." },
        ],
      },
      {
        g: "AI and daily work",
        items: [
          { q: "Can AI publish by itself?", a: "Only if you turn on auto mode for a channel, and only posts from an approved plan. In other modes AI suggests and a person decides." },
          { q: "Do I need my own AI key?", a: "No, you can use the platform's AI. You can also connect your own OpenAI or Anthropic key." },
          { q: "What if publishing fails?", a: "The system retries three times with a pause. If the network still refuses, the reason is shown on the post." },
          { q: "Can I use Canva?", a: "Yes: connect your Canva account, pick designs or open the editor right from the post." },
        ],
      },
    ],
  },
  more: { k: "Other solutions", t: "What else Lumiva offers." },
  cta: { k: "Start today", t: "Launch a content plan across every network during a 14-day free trial." },
};

const tr: ModuleText = {
  crumbs: ["Çözümler", "İçerik ve sosyal medya"],
  kicker: "Çözüm · İçerik ve sosyal medya",
  t1: "İçerik planı, onay ve yayın",
  t2: "tek yerden tüm sosyal ağlara.",
  sub: "Tek gönderi — Instagram, Telegram, LinkedIn, VK ve diğer ağlar için ayrı metinler. Plan yayından önce onaylanır, gönderiler takvime göre çıkar, istatistikler kendiliğinden toplanır. SMM YZ çalışanı gönderileri sizin üslubunuzla hazırlar.",
  tryFree: "14 gün ücretsiz deneyin",
  demo: "Demo talep edin",
  demoNote: "Demo veri örneği",
  stats: [
    { v: "8", l: "ağ: Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube, TikTok" },
    { v: "3", l: "kanal modu: öner, onaylı, otomatik" },
    { v: "3", l: "ağ hata verirse yayın denemesi" },
    { v: "30", l: "gün — her gönderinin istatistik toplama süresi" },
  ],
  hero: {
    h: "İçerik planı · hafta",
    tag: "takvimli",
    rows: [
      ["Pzt 10:00 · \"Odalardan 5 manzara\" karuseli", "Instagram, Facebook", "Yayınlandı", "ok"],
      ["Sal 12:30 · Erken rezervasyon haberi", "Telegram, VK", "Planlandı", "info"],
      ["Çar 09:00 · Partnerler için makale", "LinkedIn", "Onayda", "warn"],
      ["Per 18:00 · \"Otelde sabah\" Reels", "Instagram, YouTube Shorts, TikTok", "Taslak", "mute"],
      ["Cum 11:00 · \"Haftanın menüsü\" gönderisi", "Threads", "Ağ hatası → tekrar", "bad"],
    ],
  },
  prob: {
    k: "Sorun",
    t: "Gönderiler notlarda, onay ise yazışmalarda.",
    d: "SMM yöneticisi gönderiyi yazıyor, yöneticiye iletiyor, düzeltmeleri mesajlaşmadan alıyor, beş ağa farklı formatlarla elle yayınlıyor ve istatistik toplamayı unutuyor. Lumiva tüm ağlar için tek plan, tek onay ve tek yayın düğmesi sunar.",
  },
  rows: [
    {
      k: "Plan",
      t: "Yayından önce onaylanan içerik planı.",
      lede: "Gönderiler bir dönem için plana toplanır. Yönetici planı veya tek tek gönderileri onaylar, düzeltme bırakır — yalnızca onaylananlar yayına gider.",
      items: [
        { b: "Takvim.", s: " Gün ve saate göre gönderiler, konular ve formatlar: gönderi, karusel, hikaye, reels, makale." },
        { b: "Onay.", s: " Taslak → onayda → düzeltme → onaylandı; kim ne zaman onayladı." },
        { b: "Kanal modları.", s: " Öner, onaylı veya otomatik — otomatik yalnızca onaylı plandan yayınlar." },
        { b: "En iyi saat.", s: " Sistem geçmiş gönderi istatistiğine göre yayın saati önerir." },
      ],
      vis: {
        h: "Onay",
        rows: [
          ["\"Kasım, 3. hafta\" planı", "12 gönderi · 4 ağ", "Onayda", "warn"],
          ["\"Erken rezervasyon\" gönderisi", "Düzeltme: \"kampanya tarihlerini ekle\"", "Düzeltme", "bad"],
          ["\"Erken rezervasyon\" gönderisi", "Tarihler eklendi", "Onaylandı", "ok"],
          ["\"Kasım, 3. hafta\" planı", "Onaylayan: pazarlama müdürü", "Onaylandı", "ok"],
        ],
      },
    },
    {
      k: "Yayın",
      t: "Tek gönderi — her ağ için kendi versiyonu.",
      lede: "Metin, görseller ve saat her ağ için ayrı belirlenir. Yayından önce gönderi ağın sınırlarına göre kontrol edilir — metin uzunluğu ve görsel sayısı.",
      items: [
        { b: "Sekiz ağ.", s: " Resmi API'leri üzerinden Instagram, Facebook, Telegram, LinkedIn, VK, Threads, YouTube ve TikTok." },
        { b: "Format kontrolü.", s: " Karakter ve görsel sınırları hatadan sonra değil, göndermeden önce kontrol edilir." },
        { b: "Tekrarlar.", s: " Ağ hata verirse — beklemeli üç deneme; hata gönderide görünür." },
        { b: "Canva.", s: " Canva tasarımlarınız ve marka şablonlarınız elle indirmeden gönderiye girer." },
      ],
      vis: {
        h: "\"Otelde sabah\" gönderisi",
        rows: [
          ["Instagram · Reels", "Metin 1.980 / 2.200 karakter", "Hazır", "ok"],
          ["Telegram · kanal", "4 fotoğraflık albüm", "Hazır", "ok"],
          ["LinkedIn · profil", "Partnerler için kısa metin", "Hazır", "ok"],
          ["Threads", "Metin 512 / 500 — kısaltılmalı", "Kontrol", "bad"],
        ],
      },
    },
    {
      k: "İstatistik",
      t: "Erişim ve tepkiler kendiliğinden toplanır.",
      lede: "Yayınlanan her gönderinin metrikleri 30 gün boyunca saatte bir güncellenir. Hangi konuların, formatların ve metinlerin daha iyi çalıştığı görünür.",
      items: [
        { b: "Gönderiye göre.", s: " Görüntüleme, tepki, yorum ve tıklama — her ağ için." },
        { b: "Kanala göre.", s: " Kitle trendi ve kanal etkinliği." },
        { b: "A/B metinleri.", s: " Bir gönderinin iki metin versiyonu — sonuç karşılaştırması." },
        { b: "YZ için.", s: " İstatistik YZ çalışanına neyi ne zaman yayınlayacağını söyler." },
      ],
      vis: {
        h: "İstatistik · 30 gün",
        rows: [
          ["\"Odalardan 5 manzara\" karuseli", "Instagram · 18,4 B görüntüleme", "Lider", "ok"],
          ["A/B: \"Erken rezervasyon\"", "B versiyonu +%32 tepki", "A/B", "info"],
          ["Telegram haberi", "4,1 B görüntüleme", "Normal", "mute"],
          ["En iyi saat", "Sal ve Per, 18:00–20:00", "İpucu", "info"],
        ],
      },
    },
  ],
  cards: {
    k: "Ayrıntılar",
    t: "İçerik motorunun başka yapabildikleri.",
    items: [
      { ic: "cal", t: "Zamanlama", d: "Şirketin saat dilimine göre seçilen saatte yayın." },
      { ic: "check", t: "Görsel onayı", d: "Gönderinin her görseli metinden ayrı onaylanır." },
      { ic: "users", t: "Yetkiler", d: "Kim yazar, kim onaylar, kim yayınlar — personel yetkilerine göre." },
      { ic: "log", t: "Gönderi kütüphanesi", d: "Tüm gönderiler, versiyonları, yayın bağlantıları ve hatalar tek listede." },
      { ic: "spark", t: "YZ ofisi", d: "YZ ofisinin içerik departmanı materyallerinizden plan ve gönderi hazırlar." },
      { ic: "shield", t: "Hesaplarınız", d: "Ağlar sayfalarınıza OAuth ile bağlanır — erişim her an geri alınabilir." },
    ],
  },
  steps: {
    k: "Başlangıç",
    t: "Bağlantıdan ilk gönderiye.",
    n: "Adım",
    items: [
      { t: "Kanallar", d: "Sayfaları ve kanalları \"Kanallar\"dan bağlayın — OAuth veya Telegram botuyla." },
      { t: "Plan", d: "Bir haftalık gönderiyi elle toplayın veya YZ çalışanına verin." },
      { t: "Onay", d: "Planı onaylayın — gönderiler takvime girer." },
      { t: "İstatistik", d: "Sonuçlara bakın ve planı verilere göre değiştirin." },
    ],
  },
  ai: {
    role: "smm_manager",
    k: "YZ çalışanı",
    name: "SMM yöneticisi",
    job: "Gönderileri ve içerik planını hazırlar",
    text: "Şirketinizin üslubunda gönderiler yazar, istatistiğe göre konu ve yayın saati seçer, farklı ağlar için versiyonlar yapar. Onaylı modda onayınız olmadan hiçbir şey yayınlamaz.",
    list: ["Per 18:00 için gönderi hazırlıyor", "LinkedIn için metin versiyonu yapıyor", "Gelecek hafta için konular öneriyor"],
    hire: "YZ çalışanları hakkında",
  },
  faq: {
    k: "Sorular",
    t: "İçerik hakkında sık sorulan sorular.",
    note: "Yanıt bulamadınız mı? Yazın — kendi kanallarınızda gösterelim.",
    write: "Bize yazın",
    groups: [
      {
        g: "Ağlar",
        items: [
          { q: "LinkedIn şirket sayfası adına yayın yapılabilir mi?", a: "Şu an kişisel profilden. Şirket sayfası adına yayın, LinkedIn API erişimini onayladıktan sonra açılacak." },
          { q: "Ağlardan izin gerekiyor mu?", a: "Sayfalarınızı ağa giriş yaparak bağlar ve yayın izni verirsiniz. Instagram için Facebook sayfasına bağlı işletme veya içerik üreticisi hesabı gerekir." },
          { q: "Google Business Profile destekleniyor mu?", a: "Henüz değil — Google Business Profile gönderileri Google API erişimi verildikten sonra planlanıyor." },
        ],
      },
      {
        g: "YZ ve günlük iş",
        items: [
          { q: "YZ kendi başına yayın yapabilir mi?", a: "Yalnızca kanal için otomatik modu açtıysanız ve yalnızca onaylı plandaki gönderileri. Diğer modlarda YZ önerir, insan karar verir." },
          { q: "Kendi YZ anahtarım gerekli mi?", a: "Hayır, platformun YZ'siyle çalışabilirsiniz. Kendi OpenAI veya Anthropic anahtarınızı da bağlayabilirsiniz." },
          { q: "Yayın başarısız olursa?", a: "Sistem beklemeli üç kez tekrar dener. Ağ yine reddederse nedeni gönderide görünür." },
          { q: "Canva kullanabilir miyim?", a: "Evet: Canva hesabınızı bağlayın, tasarım seçin veya editörü doğrudan gönderiden açın." },
        ],
      },
    ],
  },
  more: { k: "Diğer çözümler", t: "Lumiva'da başka neler var." },
  cta: { k: "Bugün başlayın", t: "14 günlük ücretsiz denemede tüm ağlarda içerik planını başlatın." },
};

const uk: ModuleText = {
  crumbs: ["Рішення", "Контент і соцмережі"],
  kicker: "Рішення · Контент і соцмережі",
  t1: "Контент-план, погодження та публікація",
  t2: "в усі соцмережі з одного місця.",
  sub: "Один пост — власні тексти для Instagram, Telegram, LinkedIn та інших мереж. План погоджується до публікації, пости виходять за розкладом, а статистика збирається сама. ШІ-співробітник SMM готує пости у вашому стилі.",
  tryFree: "Спробувати 14 днів",
  demo: "Замовити демо",
  demoNote: "Приклад на демо-даних",
  stats: [
    { v: "8", l: "мереж, зокрема Instagram, Facebook, Telegram, LinkedIn, Threads, YouTube і TikTok" },
    { v: "3", l: "режими роботи каналу: пропонувати, з погодженням, авто" },
    { v: "3", l: "спроби публікації в разі збою мережі" },
    { v: "30", l: "днів — період збору статистики за кожним постом" },
  ],
  hero: {
    h: "Контент-план · тиждень",
    tag: "за розкладом",
    rows: [
      ["Пн 10:00 · Карусель «5 краєвидів із номерів»", "Instagram, Facebook", "Опубліковано", "ok"],
      ["Вт 12:30 · Новина про раннє бронювання", "Telegram", "Заплановано", "info"],
      ["Ср 09:00 · Стаття для партнерів", "LinkedIn", "На погодженні", "warn"],
      ["Чт 18:00 · Reels «Ранок у готелі»", "Instagram, YouTube Shorts, TikTok", "Чернетка", "mute"],
      ["Пт 11:00 · Пост «Меню тижня»", "Threads", "Помилка мережі → повтор", "bad"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Пости живуть у нотатках, а погодження — в листуванні.",
    d: "SMM-менеджер пише пост, пересилає керівнику, отримує правки в месенджері, вручну публікує в п'яти мережах із різними форматами й забуває зібрати статистику. Lumiva дає один план, одне погодження та одну кнопку публікації для всіх мереж.",
  },
  rows: [
    {
      k: "План",
      t: "Контент-план із погодженням до публікації.",
      lede: "Пости збираються в план на період. Керівник затверджує план або окремі пости, залишає правки — і лише затверджене йде в публікацію.",
      items: [
        { b: "Календар.", s: " Пости за днями та часом, рубрики та формати: пост, карусель, сторіс, reels, стаття." },
        { b: "Погодження.", s: " Чернетка → на погодженні → правки → затверджено; хто і коли затвердив." },
        { b: "Режими каналу.", s: " Пропонувати, з погодженням або авто — авто публікує лише із затвердженого плану." },
        { b: "Найкращий час.", s: " Система підказує час публікації за статистикою минулих постів." },
      ],
      vis: {
        h: "Погодження",
        rows: [
          ["План «Листопад, тиждень 3»", "12 постів · 4 мережі", "На погодженні", "warn"],
          ["Пост «Раннє бронювання»", "Правка: «додати дати акції»", "Правки", "bad"],
          ["Пост «Раннє бронювання»", "Дати додано", "Затверджено", "ok"],
          ["План «Листопад, тиждень 3»", "Затвердила: керівниця маркетингу", "Затверджено", "ok"],
        ],
      },
    },
    {
      k: "Публікація",
      t: "Один пост — власний варіант під кожну мережу.",
      lede: "Текст, зображення та час задаються для кожної мережі окремо. Перед публікацією пост перевіряється на обмеження мережі — довжину тексту та кількість зображень.",
      items: [
        { b: "Вісім мереж.", s: " Instagram, Facebook, Telegram, LinkedIn, Threads, YouTube, TikTok та інші — через їхні офіційні API." },
        { b: "Перевірка формату.", s: " Ліміти символів і зображень перевіряються до надсилання, а не після помилки." },
        { b: "Повтори.", s: " У разі збою мережі — три повторні спроби з паузою; помилку видно в пості." },
        { b: "Canva.", s: " Ваші дизайни та брендові шаблони Canva потрапляють у пост без завантаження вручну." },
      ],
      vis: {
        h: "Пост «Ранок у готелі»",
        rows: [
          ["Instagram · Reels", "Текст 1 980 / 2 200 символів", "Готово", "ok"],
          ["Telegram · канал", "Альбом із 4 фото", "Готово", "ok"],
          ["LinkedIn · профіль", "Короткий текст для партнерів", "Готово", "ok"],
          ["Threads", "Текст 512 / 500 — потрібно скоротити", "Перевірка", "bad"],
        ],
      },
    },
    {
      k: "Статистика",
      t: "Охоплення та реакції збираються самі.",
      lede: "Метрики кожного опублікованого поста оновлюються щогодини протягом 30 днів. Видно, які рубрики, формати та тексти працюють краще.",
      items: [
        { b: "За постами.", s: " Перегляди, реакції, коментарі та переходи — за кожною мережею." },
        { b: "За каналами.", s: " Динаміка аудиторії та активність каналу." },
        { b: "A/B-тексти.", s: " Два варіанти тексту одного поста — порівняння результатів." },
        { b: "Для ШІ.", s: " Статистика підказує ШІ-співробітнику, що і коли публікувати." },
      ],
      vis: {
        h: "Статистика · 30 днів",
        rows: [
          ["Карусель «5 краєвидів із номерів»", "Instagram · 18,4 тис. переглядів", "Лідер", "ok"],
          ["A/B: «Раннє бронювання»", "Варіант B +32 % реакцій", "A/B", "info"],
          ["Новина в Telegram", "4,1 тис. переглядів", "Норма", "mute"],
          ["Найкращий час", "Вт і Чт, 18:00–20:00", "Порада", "info"],
        ],
      },
    },
  ],
  cards: {
    k: "Деталі",
    t: "Що ще вміє контент-рушій.",
    items: [
      { ic: "cal", t: "Розклад", d: "Публікація в обраний час за часовим поясом компанії." },
      { ic: "check", t: "Схвалення зображень", d: "Кожне зображення поста погоджується окремо від тексту." },
      { ic: "users", t: "Права", d: "Хто пише, хто погоджує і хто публікує — за правами співробітників." },
      { ic: "log", t: "Бібліотека постів", d: "Усі пости, їхні варіанти, посилання на публікації та помилки — в одному списку." },
      { ic: "spark", t: "ШІ-офіс", d: "Контент-відділ ШІ-офісу готує план і пости на основі ваших матеріалів." },
      { ic: "shield", t: "Ваші акаунти", d: "Мережі підключаються через OAuth до ваших сторінок — доступ можна відкликати будь-коли." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Від підключення до першого поста.",
    n: "Крок",
    items: [
      { t: "Канали", d: "Підключіть сторінки та канали в «Каналах» — через OAuth або ботом Telegram." },
      { t: "План", d: "Зберіть пости на тиждень вручну або доручіть ШІ-співробітнику." },
      { t: "Погодження", d: "Затвердіть план — пости стануть у розклад." },
      { t: "Статистика", d: "Дивіться результати та змінюйте план за даними." },
    ],
  },
  ai: {
    role: "smm_manager",
    k: "ШІ-співробітник",
    name: "SMM-менеджер",
    job: "Готує пости та контент-план",
    text: "Пише пости у стилі вашої компанії, підбирає рубрики та час публікації за статистикою, робить варіанти під різні мережі. У режимі з погодженням нічого не публікує без вашого схвалення.",
    list: ["Готує пост на Чт 18:00", "Робить варіант тексту для LinkedIn", "Пропонує рубрики на наступний тиждень"],
    hire: "Про ШІ-співробітників",
  },
  faq: {
    k: "Питання",
    t: "Часті питання про контент.",
    note: "Не знайшли відповідь? Напишіть — покажемо на ваших каналах.",
    write: "Написати нам",
    groups: [
      {
        g: "Мережі",
        items: [
          { q: "Чи можна публікувати від імені сторінки компанії в LinkedIn?", a: "Зараз — від особистого профілю. Публікація від сторінки компанії увімкнеться після схвалення доступу до API з боку LinkedIn." },
          { q: "Чи потрібні якісь дозволи від соцмереж?", a: "Ви підключаєте свої сторінки через вхід у соцмережу та надаєте права на публікацію. Для Instagram потрібен бізнес-акаунт або акаунт автора, пов'язаний зі сторінкою Facebook." },
          { q: "Чи підтримується Google Business Profile?", a: "Поки ні — публікації в Google Business Profile заплановані після отримання доступу до API Google." },
        ],
      },
      {
        g: "ШІ та робота",
        items: [
          { q: "Чи може ШІ публікувати сам?", a: "Лише якщо ви увімкнули режим «авто» для каналу, і лише пости із затвердженого плану. В інших режимах ШІ пропонує, а вирішує людина." },
          { q: "Чи потрібен власний ключ ШІ?", a: "Ні, можна працювати на ШІ платформи. Можна підключити власний ключ OpenAI або Anthropic." },
          { q: "Що, якщо публікація не пройшла?", a: "Система повторить спробу тричі з паузою. Якщо мережа все одно відмовила, у пості видно причину." },
          { q: "Чи можна використовувати Canva?", a: "Так: підключіть свій акаунт Canva, обирайте дизайни або відкривайте редактор прямо з поста." },
        ],
      },
    ],
  },
  more: { k: "Інші рішення", t: "Що ще є в Lumiva." },
  cta: { k: "Почніть сьогодні", t: "Запустіть контент-план у всіх мережах за 14 днів пробного періоду." },
};

export const SMM_T: Record<'ru' | 'en' | 'tr' | 'uk', ModuleText> = { ru, en, tr, uk };
