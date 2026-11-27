/**
 * «Решения · PMS для отеля». Проверено по backend/src/hotels (2026-11-16): шахматка с переносом броней (hotel-rack),
 * экран дня / no-show / walk-in / опционы (hotel-frontdesk, hotel-lifecycle.scheduler), уборка + OOO + страница
 * горничной (hotel-housekeeping), фолио PDF с налогом на проживание и НДС, касса и смены, точки продаж (hotel-folio,
 * hotel-cashier, hotel-pos, hotel-tax), ночной аудит + отчёты (hotel-night-audit, hotel-reports), тарифы и акции
 * (hotel-rate-plans, hotel-promotions), партнёры/контракты/квоты с релизом/блоки (hotel-contracts, hotel-room-block),
 * акты сверки партнёрам (hotel-partner-statement), Channex (hotel-channels), онлайн-предоплата iyzico/PayTR/ЮKassa
 * (hotel-payment-links), e-Fatura через Paraşüt (hotel-einvoice-parasut), реестр гостей KBS/МВД — файлом, без прямого
 * API (hotel-guest-register), профили гостей + KVKK + лояльность (hotel-guest-profiles, hotel-loyalty), Guest Care по
 * QR (hotel-guest-care), онлайн-регистрация (hotel-precheckin), сценарии сообщений через Автоматизации
 * (hotel-guest-journey), рекомендации цены (hotel-revenue), склад F&B с рецептурами (hotel-stock), живые обновления
 * (hotel-live). НЕТ: киоска самозаселения, электронных замков, выгрузки в Logo/Mikro — на странице не обещаем.
 */
import type { ModuleText } from './ModuleSolution';

const ru: ModuleText = {
  crumbs: ["Решения", "PMS для отеля"],
  kicker: "Решение · PMS для отеля",
  t1: "Весь отель в одной системе —",
  t2: "от шахматки до ночного аудита.",
  sub: "Шахматка номеров, стойка регистрации, уборка, фолио и касса, точки продаж, тарифы и акции, контракты с туроператорами, менеджер каналов и электронные счета. Всё связано с CRM: гость, оплата, отзыв и сообщения живут в одной карточке.",
  tryFree: 'Обсудить подключение',
  demo: "Запросить демо",
  demoNote: 'Подключаем по договорённости — настроим под ваш бизнес',
  stats: [
    { v: "6", l: "статусов брони — от опциона до выезда и no-show" },
    { v: "4", l: "типа акций: раннее бронирование, last minute, SPO, долгое проживание" },
    { v: "3", l: "платёжные системы для предоплаты: iyzico, PayTR, ЮKassa" },
    { v: "3", l: "языка интерфейса: русский, английский, турецкий" },
  ],
  hero: {
    h: "Стойка · сегодня",
    tag: "онлайн",
    rows: [
      ["Müller, 2 взр. · Deluxe Sea View", "Заезд · онлайн-регистрация пройдена", "Заселить", "info"],
      ["Номер 214", "Уборка завершена, проверено", "Готов", "ok"],
      ["Иванов, 2 взр. + 1 реб.", "Выезд · фолио €1 284, оплачено", "Выезд", "ok"],
      ["Бронь Anex Tour #A-55120", "Квота по контракту, релиз 7 дней", "Контракт", "mute"],
      ["Smith, 1 взр.", "Не приехал к 23:59", "No-show", "bad"],
      ["Ночной аудит", "День закрыт, отчёт отправлен", "Закрыт", "ok"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Отель живёт в пяти программах, и ни одна не видит картину целиком.",
    d: "Брони — в PMS, контракты туроператоров — в Excel, уборка — в мессенджере, счета — у бухгалтера, отзывы и переписка с гостем — где-то ещё. Каждая передача между ними — ручная работа и риск ошибки: продали занятый номер, забыли про предоплату, не увидели жалобу. Lumiva собирает это в один процесс, где каждое действие сразу видят все, кому оно нужно.",
  },
  rows: [
    {
      k: "Шахматка и стойка",
      t: "Шахматка, экран дня и уборка — без двойных продаж.",
      lede: "Брони видны на шахматке по номерам и датам, переносятся перетаскиванием. Система проверяет пересечения, квоты контрактов, стоп-продажи и номера на ремонте до того, как бронь сохранится.",
      items: [
        { b: "Шахматка.", s: " Перенос и обмен номеров с проверкой конфликтов; история изменений каждой брони." },
        { b: "Экран дня.", s: " Заезды, выезды, проживающие; no-show, walk-in, опционы со сроком — просроченный опцион снимается сам." },
        { b: "Уборка.", s: " Статусы чисто / грязно / проверено / не работает, периоды ремонта, отдельная страница для горничных." },
        { b: "Живые обновления.", s: " Изменения видны всем сотрудникам сразу, а одновременная правка одной брони не затрёт чужие данные." },
      ],
      vis: {
        h: "Уборка · 2 этаж",
        rows: [
          ["201 · Standard Double", "Выезд в 11:00", "Грязно", "bad"],
          ["202 · Standard Twin", "Горничная: Айше", "Убирается", "warn"],
          ["203 · Deluxe Sea View", "Проверено старшей", "Готов", "ok"],
          ["204 · Family Room", "Ремонт кондиционера до 18.11", "Не работает", "mute"],
          ["205 · Junior Suite", "Заезд в 14:00", "Готов", "ok"],
        ],
      },
    },
    {
      k: "Цены и партнёры",
      t: "Тарифы, акции и контракты считают цену сами.",
      lede: "Цена брони собирается по единым правилам: блок, контракт, календарь, сезонный прайс по рынку — и только потом базовая цена. Детская политика, питание и акции применяются автоматически, ручная цена тоже возможна.",
      items: [
        { b: "Тарифы.", s: " Питание, доплаты за взрослых и детей, возвратный или невозвратный, предоплата и минимальное число ночей." },
        { b: "Акции.", s: " Раннее бронирование, last minute, SPO, долгое проживание и «7 = 6»; суммируемые и несуммируемые." },
        { b: "Контракты.", s: " Партнёры и туроператоры, квоты с релизом, блоки номеров, комиссия и net, акт сверки в PDF и Excel." },
        { b: "Рекомендации цены.", s: " Правила поправки цены по загрузке с ограничением бюджетом сезона." },
      ],
      vis: {
        h: "Расчёт цены · 7 ночей",
        rows: [
          ["Сезонный прайс · рынок DE", "PP €84 × коэф. размещения 2,0", "€168 / ночь", "mute"],
          ["Тариф «Всё включено»", "Питание включено, ребёнок 6 лет — 50 %", "+ €42", "info"],
          ["Акция «Раннее бронирование»", "−15 %, бронь за 90+ дней", "− €31,5", "ok"],
          ["Акция «7 = 6»", "Самая дешёвая ночь бесплатно", "− €178,5", "ok"],
          ["Итого по брони", "Предоплата 30 % до 01.04", "€1 071", "info"],
        ],
      },
    },
    {
      k: "Деньги и документы",
      t: "Фолио, касса и электронные счета в одном месте.",
      lede: "Начисления проживания, ресторана и бара попадают в фолио гостя. Касса работает сменами, ночной аудит закрывает день, а счёт уходит гостю или агентству электронным документом.",
      items: [
        { b: "Фолио и касса.", s: " Платежи, депозиты, возвраты, кассовые смены; фолио в PDF с налогом на проживание и НДС." },
        { b: "Точки продаж.", s: " Ресторан, бар, SPA — чек на номер или оплата на месте; склад F&B списывает продукты по рецептурам." },
        { b: "Онлайн-предоплата.", s: " Ссылка на оплату через iyzico, PayTR или ЮKassa; оплата сама попадает в фолио." },
        { b: "e-Fatura.", s: " Электронный счёт через Paraşüt с курсом ЦБ Турции; ночной аудит и отчёты по закрытым дням." },
      ],
      vis: {
        h: "Фолио · номер 312",
        rows: [
          ["Проживание 12–19.11", "7 ночей · Deluxe Sea View", "€1 071", "mute"],
          ["Ресторан «Ege»", "Чек #2241 на номер", "€64", "mute"],
          ["Налог на проживание", "Включён в базу НДС", "€21,4", "mute"],
          ["Предоплата онлайн", "PayTR · ссылка из письма", "− €321", "ok"],
          ["e-Fatura", "Отправлена через Paraşüt", "Отправлено", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Гость",
    t: "Сервис до заезда, во время и после.",
    d: "Модули, которые работают с гостем напрямую — и все связаны с бронью.",
    items: [
      { ic: "user", t: "Профили гостей", d: "История проживаний, слияние дублей, анонимизация по запросу гостя (KVKK)." },
      { ic: "target", t: "Программа лояльности", d: "Уровни, баллы или простая скидка — на один отель, бренд или всю сеть." },
      { ic: "check", t: "Онлайн-регистрация", d: "Гость заполняет данные до заезда по ссылке, а на стойке паспорт распознаётся по фото." },
      { ic: "chat", t: "Guest Care по QR", d: "QR-код в номере: гость пишет просьбу, заявка уходит горничной или технику." },
      { ic: "mail", t: "Сценарии сообщений", d: "До заезда, в день заезда, во время и после — по email, WhatsApp или SMS на языке гостя." },
      { ic: "shield", t: "Реестр гостей", d: "Файл для KBS (Турция) и уведомления МВД (Россия) с проверкой данных перед отправкой." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Как отель начинает работать в Lumiva.",
    n: "Шаг",
    items: [
      { t: "Номерной фонд", d: "Типы номеров, физические номера, типы размещения; фото и фактшит — вручную или из Excel." },
      { t: "Цены и партнёры", d: "Сезонный прайс из вашего Excel, рынки, туроператоры, контракты и квоты." },
      { t: "Каналы и оплата", d: "Подключение Channex, платёжной системы и Paraşüt — ключами вашего аккаунта." },
      { t: "Работа", d: "Брони, заселение, касса и ночной аудит; аналитика и пейсинг обновляются сами." },
    ],
  },
  ai: {
    role: "reservation_assistant",
    k: "ИИ-сотрудник",
    name: "Ассистент бронирований",
    job: "Отвечает гостям и помогает стойке",
    text: "Отвечает на запросы гостей в WhatsApp, Telegram и чате сайта, проверяет даты и свободные номера, готовит ответ на языке гостя и собирает отчёт по броням за день. Важные действия — по вашему подтверждению.",
    list: ["Проверяет свободные номера на даты", "Отвечает гостю на его языке", "Собирает отчёт по броням за день"],
    hire: "Об ИИ-сотрудниках",
  },
  faq: {
    k: "Вопросы",
    t: "Частые вопросы о PMS.",
    note: "Не нашли ответ? Напишите — покажем на ваших данных.",
    write: "Написать нам",
    groups: [
      {
        g: "Работа отеля",
        items: [
          { q: "Чем PMS отличается от «Системы резервации»?", a: "Система резервации — это продажи и аналитика: тарифы, пейсинг, загрузка. PMS добавляет ежедневную работу отеля: шахматку, стойку, уборку, фолио, кассу, точки продаж и ночной аудит. Это один модуль, части включаются в настройках компании." },
          { q: "Можно ли вести сеть отелей?", a: "Да. Отелей в аккаунте может быть несколько, у сотрудников — доступ только к своим отелям. Программа лояльности может работать на всю сеть или на бренд." },
          { q: "Есть ли менеджер каналов?", a: "Да, через Channex: доступность и цены уходят в каналы, брони приходят обратно. Нужен ваш аккаунт Channex." },
          { q: "Есть ли киоск самозаселения и электронные замки?", a: "Пока нет. Есть онлайн-регистрация до заезда по ссылке и распознавание паспорта по фото." },
        ],
      },
      {
        g: "Деньги и законы",
        items: [
          { q: "Какие платёжные системы поддерживаются?", a: "iyzico и PayTR для Турции, ЮKassa для России. Ссылка на предоплату отправляется гостю письмом или в WhatsApp, оплата сама появляется в фолио." },
          { q: "Работает ли e-Fatura?", a: "Да, через интегратора Paraşüt: нужен ваш аккаунт Paraşüt. Налог на проживание и НДС считаются по настройкам отеля." },
          { q: "Отправляет ли система данные в KBS напрямую?", a: "Нет, прямой доступ к KBS требует отдельного разрешения EGM. Система проверяет данные гостей и готовит файл для загрузки; для России — уведомления МВД." },
          { q: "Можно ли загрузить брони туроператоров?", a: "Да, из Excel и писем туроператоров; цена берётся по контракту в системе. Прямые подключения к системам туроператоров — по запросу." },
        ],
      },
    ],
  },
  more: { k: "Другие решения", t: "Что ещё есть в Lumiva." },
  cta: { k: "Начните сегодня", t: "Переведите отель в одну систему за 14 дней пробного периода." },
};

const en: ModuleText = {
  crumbs: ["Solutions", "Hotel PMS"],
  kicker: "Solution · Hotel PMS",
  t1: "The whole hotel in one system —",
  t2: "from the room rack to night audit.",
  sub: "Room rack, front desk, housekeeping, folio and cashier, outlets, rate plans and promotions, tour operator contracts, a channel manager and e-invoices. All connected to the CRM: the guest, payment, review and messages live in one record.",
  tryFree: 'Discuss setup',
  demo: "Request a demo",
  demoNote: 'Connected on request — we set it up for your business',
  stats: [
    { v: "6", l: "reservation statuses — from option to check-out and no-show" },
    { v: "4", l: "promotion types: early booking, last minute, SPO, long stay" },
    { v: "3", l: "payment providers for prepayment: iyzico, PayTR, YooKassa" },
    { v: "3", l: "interface languages: Russian, English, Turkish" },
  ],
  hero: {
    h: "Front desk · today",
    tag: "live",
    rows: [
      ["Müller, 2 ad. · Deluxe Sea View", "Arrival · online check-in completed", "Check in", "info"],
      ["Room 214", "Cleaning done, inspected", "Ready", "ok"],
      ["Ivanov, 2 ad. + 1 ch.", "Departure · folio €1,284, paid", "Check out", "ok"],
      ["Anex Tour booking #A-55120", "Contract allotment, 7-day release", "Contract", "mute"],
      ["Smith, 1 ad.", "Did not arrive by 23:59", "No-show", "bad"],
      ["Night audit", "Day closed, report sent", "Closed", "ok"],
    ],
  },
  prob: {
    k: "The problem",
    t: "A hotel runs on five programs, and none of them sees the whole picture.",
    d: "Reservations are in the PMS, tour operator contracts in Excel, housekeeping in a messenger, invoices with the accountant, reviews and guest chats somewhere else. Every hand-off is manual work and a chance for mistakes: an occupied room sold twice, a forgotten prepayment, a missed complaint. Lumiva turns this into one process where every action is instantly visible to the people who need it.",
  },
  rows: [
    {
      k: "Rack and front desk",
      t: "Room rack, day screen and housekeeping — no double sales.",
      lede: "Reservations are shown on the rack by room and date and can be moved by drag and drop. Overlaps, contract allotments, stop-sales and out-of-order rooms are checked before a reservation is saved.",
      items: [
        { b: "Room rack.", s: " Move and swap rooms with conflict checks; change history for every reservation." },
        { b: "Day screen.", s: " Arrivals, departures, in-house; no-show, walk-in and options with a deadline — expired options are released automatically." },
        { b: "Housekeeping.", s: " Clean / dirty / inspected / out-of-order statuses, maintenance periods and a separate page for housekeepers." },
        { b: "Live updates.", s: " Changes appear for every staff member at once, and simultaneous edits of one reservation do not overwrite each other." },
      ],
      vis: {
        h: "Housekeeping · floor 2",
        rows: [
          ["201 · Standard Double", "Departure at 11:00", "Dirty", "bad"],
          ["202 · Standard Twin", "Housekeeper: Ayşe", "Cleaning", "warn"],
          ["203 · Deluxe Sea View", "Inspected by supervisor", "Ready", "ok"],
          ["204 · Family Room", "A/C repair until 18.11", "Out of order", "mute"],
          ["205 · Junior Suite", "Arrival at 14:00", "Ready", "ok"],
        ],
      },
    },
    {
      k: "Prices and partners",
      t: "Rate plans, promotions and contracts price the stay for you.",
      lede: "A reservation price follows one set of rules: room block, contract, calendar, the seasonal price list by market — and only then the base rate. Child policy, board and promotions are applied automatically; a manual price is possible too.",
      items: [
        { b: "Rate plans.", s: " Board, adult and child supplements, refundable or non-refundable, prepayment and minimum nights." },
        { b: "Promotions.", s: " Early booking, last minute, SPO, long stay and \"7 = 6\"; combinable and non-combinable." },
        { b: "Contracts.", s: " Partners and tour operators, allotments with release, room blocks, commission and net, statements in PDF and Excel." },
        { b: "Price recommendations.", s: " Occupancy-based price adjustment rules, capped by the season budget." },
      ],
      vis: {
        h: "Price calculation · 7 nights",
        rows: [
          ["Season price list · market DE", "PP €84 × occupancy coefficient 2.0", "€168 / night", "mute"],
          ["\"All inclusive\" rate plan", "Board included, child aged 6 — 50%", "+ €42", "info"],
          ["\"Early booking\" promotion", "−15%, booked 90+ days ahead", "− €31.5", "ok"],
          ["\"7 = 6\" promotion", "Cheapest night free", "− €178.5", "ok"],
          ["Reservation total", "30% prepayment by 01.04", "€1,071", "info"],
        ],
      },
    },
    {
      k: "Money and documents",
      t: "Folio, cashier and e-invoices in one place.",
      lede: "Room, restaurant and bar charges go to the guest folio. The cashier works in shifts, night audit closes the day, and the invoice is sent to the guest or agency as an electronic document.",
      items: [
        { b: "Folio and cashier.", s: " Payments, deposits, refunds and cashier shifts; a PDF folio with accommodation tax and VAT." },
        { b: "Outlets.", s: " Restaurant, bar, SPA — charge to room or pay on the spot; F&B stock is consumed by recipes." },
        { b: "Online prepayment.", s: " A payment link via iyzico, PayTR or YooKassa; the payment lands in the folio by itself." },
        { b: "e-Fatura.", s: " Electronic invoices via Paraşüt with the Central Bank of Turkey rate; night audit and reports on closed days." },
      ],
      vis: {
        h: "Folio · room 312",
        rows: [
          ["Stay 12–19.11", "7 nights · Deluxe Sea View", "€1,071", "mute"],
          ["\"Ege\" restaurant", "Check #2241 charged to room", "€64", "mute"],
          ["Accommodation tax", "Included in the VAT base", "€21.4", "mute"],
          ["Online prepayment", "PayTR · link from the email", "− €321", "ok"],
          ["e-Fatura", "Sent via Paraşüt", "Sent", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "The guest",
    t: "Service before arrival, during the stay and after.",
    d: "Modules that work with the guest directly — all linked to the reservation.",
    items: [
      { ic: "user", t: "Guest profiles", d: "Stay history, merging duplicates, anonymisation on the guest's request (KVKK)." },
      { ic: "target", t: "Loyalty program", d: "Tiers, points or a simple discount — for one hotel, a brand or the whole chain." },
      { ic: "check", t: "Online check-in", d: "Guests fill in their details before arrival via a link; at the desk, passports are read from a photo." },
      { ic: "chat", t: "Guest Care via QR", d: "A QR code in the room: the guest sends a request, it goes to housekeeping or maintenance." },
      { ic: "mail", t: "Guest messaging scenarios", d: "Before arrival, on arrival day, during and after the stay — via email, WhatsApp or SMS in the guest's language." },
      { ic: "shield", t: "Guest register", d: "A file for KBS (Turkey) and Interior Ministry notifications (Russia), with data checks before submission." },
    ],
  },
  steps: {
    k: "Getting started",
    t: "How a hotel starts working in Lumiva.",
    n: "Step",
    items: [
      { t: "Room inventory", d: "Room types, physical rooms, occupancy types; photos and factsheet — manually or from Excel." },
      { t: "Prices and partners", d: "The season price list from your Excel, markets, tour operators, contracts and allotments." },
      { t: "Channels and payment", d: "Connect Channex, a payment provider and Paraşüt with your own account keys." },
      { t: "Daily work", d: "Reservations, check-in, cashier and night audit; analytics and pacing update themselves." },
    ],
  },
  ai: {
    role: "reservation_assistant",
    k: "AI employee",
    name: "Reservation assistant",
    job: "Answers guests and helps the front desk",
    text: "Answers guest requests in WhatsApp, Telegram and the website chat, checks dates and available rooms, drafts a reply in the guest's language and compiles a daily reservations report. Important actions require your confirmation.",
    list: ["Checks available rooms for the dates", "Replies to the guest in their language", "Compiles the daily reservations report"],
    hire: "About AI employees",
  },
  faq: {
    k: "Questions",
    t: "Frequently asked questions about the PMS.",
    note: "Didn't find an answer? Write to us — we'll show it on your data.",
    write: "Write to us",
    groups: [
      {
        g: "Hotel operations",
        items: [
          { q: "How is the PMS different from the \"Reservation system\"?", a: "The reservation system covers sales and analytics: rates, pacing, occupancy. The PMS adds the hotel's daily work: room rack, front desk, housekeeping, folio, cashier, outlets and night audit. It is one module; parts are switched on in the company settings." },
          { q: "Can I run a hotel chain?", a: "Yes. An account can hold several hotels, and staff can be limited to their own hotels. The loyalty program can cover the whole chain or one brand." },
          { q: "Is there a channel manager?", a: "Yes, via Channex: availability and rates go out to channels and reservations come back. You need your own Channex account." },
          { q: "Is there a self check-in kiosk or electronic locks?", a: "Not yet. There is online check-in before arrival via a link and passport reading from a photo." },
        ],
      },
      {
        g: "Money and compliance",
        items: [
          { q: "Which payment providers are supported?", a: "iyzico and PayTR for Turkey, YooKassa for Russia. The prepayment link is sent to the guest by email or WhatsApp, and the payment appears in the folio automatically." },
          { q: "Does e-Fatura work?", a: "Yes, via the Paraşüt integrator: you need your own Paraşüt account. Accommodation tax and VAT are calculated from the hotel settings." },
          { q: "Does the system send data to KBS directly?", a: "No, direct KBS access requires separate EGM authorisation. The system checks guest data and prepares a file for upload; for Russia — Interior Ministry notifications." },
          { q: "Can I load tour operator bookings?", a: "Yes, from Excel files and tour operator emails; the price is taken from the contract in the system. Direct connections to tour operator systems are available on request." },
        ],
      },
    ],
  },
  more: { k: "Other solutions", t: "What else Lumiva offers." },
  cta: { k: "Start today", t: "Move your hotel into one system during a 14-day free trial." },
};

const tr: ModuleText = {
  crumbs: ["Çözümler", "Otel PMS"],
  kicker: "Çözüm · Otel PMS",
  t1: "Tüm otel tek sistemde —",
  t2: "oda planından gece denetimine.",
  sub: "Oda planı, resepsiyon, kat hizmetleri, folyo ve kasa, satış noktaları, fiyat planları ve kampanyalar, tur operatörü kontratları, kanal yöneticisi ve e-Fatura. Hepsi CRM ile bağlı: misafir, ödeme, yorum ve mesajlar tek kartta.",
  tryFree: 'Kurulumu konuşalım',
  demo: "Demo talep edin",
  demoNote: 'Talep üzerine bağlanır — işletmenize göre kuruyoruz',
  stats: [
    { v: "6", l: "rezervasyon durumu — opsiyondan çıkışa ve no-show'a" },
    { v: "4", l: "kampanya türü: erken rezervasyon, son dakika, SPO, uzun konaklama" },
    { v: "3", l: "ön ödeme için ödeme sistemi: iyzico, PayTR, YooKassa" },
    { v: "3", l: "arayüz dili: Rusça, İngilizce, Türkçe" },
  ],
  hero: {
    h: "Resepsiyon · bugün",
    tag: "canlı",
    rows: [
      ["Müller, 2 yet. · Deluxe Sea View", "Giriş · online check-in tamamlandı", "Giriş yap", "info"],
      ["Oda 214", "Temizlik bitti, kontrol edildi", "Hazır", "ok"],
      ["Ivanov, 2 yet. + 1 çoc.", "Çıkış · folyo €1.284, ödendi", "Çıkış", "ok"],
      ["Anex Tour rezervasyonu #A-55120", "Kontrat kontenjanı, 7 gün release", "Kontrat", "mute"],
      ["Smith, 1 yet.", "23:59'a kadar gelmedi", "No-show", "bad"],
      ["Gece denetimi", "Gün kapandı, rapor gönderildi", "Kapalı", "ok"],
    ],
  },
  prob: {
    k: "Sorun",
    t: "Otel beş programla çalışıyor ve hiçbiri resmin tamamını görmüyor.",
    d: "Rezervasyonlar PMS'te, tur operatörü kontratları Excel'de, kat hizmetleri mesajlaşmada, faturalar muhasebecide, yorumlar ve misafir yazışmaları başka bir yerde. Her aktarım elle yapılan iş ve hata riski demek: dolu oda iki kez satılır, ön ödeme unutulur, şikayet gözden kaçar. Lumiva bunu tek bir sürece dönüştürür; her işlem ihtiyacı olan herkes tarafından anında görülür.",
  },
  rows: [
    {
      k: "Oda planı ve resepsiyon",
      t: "Oda planı, günlük ekran ve kat hizmetleri — çift satış olmadan.",
      lede: "Rezervasyonlar oda ve tarihe göre oda planında görünür, sürükleyerek taşınır. Çakışmalar, kontrat kontenjanları, satış durdurmaları ve arızalı odalar rezervasyon kaydedilmeden önce kontrol edilir.",
      items: [
        { b: "Oda planı.", s: " Çakışma kontrolüyle oda taşıma ve değiştirme; her rezervasyonun değişiklik geçmişi." },
        { b: "Günlük ekran.", s: " Girişler, çıkışlar, konaklayanlar; no-show, walk-in ve süreli opsiyonlar — süresi dolan opsiyon kendiliğinden düşer." },
        { b: "Kat hizmetleri.", s: " Temiz / kirli / kontrol edildi / arızalı durumları, bakım dönemleri ve kat görevlileri için ayrı sayfa." },
        { b: "Canlı güncellemeler.", s: " Değişiklikler tüm personele anında yansır; aynı rezervasyonu aynı anda düzenlemek başkasının verisini silmez." },
      ],
      vis: {
        h: "Kat hizmetleri · 2. kat",
        rows: [
          ["201 · Standard Double", "Çıkış 11:00", "Kirli", "bad"],
          ["202 · Standard Twin", "Kat görevlisi: Ayşe", "Temizleniyor", "warn"],
          ["203 · Deluxe Sea View", "Şef kontrol etti", "Hazır", "ok"],
          ["204 · Family Room", "Klima tamiri 18.11'e kadar", "Arızalı", "mute"],
          ["205 · Junior Suite", "Giriş 14:00", "Hazır", "ok"],
        ],
      },
    },
    {
      k: "Fiyatlar ve partnerler",
      t: "Fiyat planları, kampanyalar ve kontratlar fiyatı kendisi hesaplar.",
      lede: "Rezervasyon fiyatı tek kurallar zinciriyle oluşur: oda bloğu, kontrat, takvim, pazara göre sezon fiyat listesi — ve en son baz fiyat. Çocuk politikası, pansiyon ve kampanyalar otomatik uygulanır; elle fiyat da mümkün.",
      items: [
        { b: "Fiyat planları.", s: " Pansiyon, yetişkin ve çocuk ekleri, iadeli veya iadesiz, ön ödeme ve minimum gece." },
        { b: "Kampanyalar.", s: " Erken rezervasyon, son dakika, SPO, uzun konaklama ve \"7 = 6\"; birleşen ve birleşmeyen." },
        { b: "Kontratlar.", s: " Partnerler ve tur operatörleri, release'li kontenjanlar, oda blokları, komisyon ve net, PDF ve Excel mutabakat." },
        { b: "Fiyat önerileri.", s: " Doluluğa göre fiyat düzeltme kuralları, sezon bütçesiyle sınırlı." },
      ],
      vis: {
        h: "Fiyat hesabı · 7 gece",
        rows: [
          ["Sezon fiyat listesi · DE pazarı", "PP €84 × konaklama katsayısı 2,0", "€168 / gece", "mute"],
          ["\"Her şey dahil\" fiyat planı", "Pansiyon dahil, 6 yaş çocuk — %50", "+ €42", "info"],
          ["\"Erken rezervasyon\" kampanyası", "−%15, 90+ gün önce", "− €31,5", "ok"],
          ["\"7 = 6\" kampanyası", "En ucuz gece ücretsiz", "− €178,5", "ok"],
          ["Rezervasyon toplamı", "01.04'e kadar %30 ön ödeme", "€1.071", "info"],
        ],
      },
    },
    {
      k: "Para ve belgeler",
      t: "Folyo, kasa ve e-Fatura tek yerde.",
      lede: "Konaklama, restoran ve bar harcamaları misafir folyosuna düşer. Kasa vardiyalarla çalışır, gece denetimi günü kapatır, fatura misafire veya acenteye elektronik belge olarak gider.",
      items: [
        { b: "Folyo ve kasa.", s: " Ödemeler, depozitolar, iadeler, kasa vardiyaları; konaklama vergisi ve KDV'li PDF folyo." },
        { b: "Satış noktaları.", s: " Restoran, bar, SPA — odaya yazma veya yerinde ödeme; F&B deposu reçetelere göre düşer." },
        { b: "Online ön ödeme.", s: " iyzico, PayTR veya YooKassa ile ödeme bağlantısı; ödeme folyoya kendisi düşer." },
        { b: "e-Fatura.", s: " Paraşüt üzerinden TCMB kuruyla e-Fatura; gece denetimi ve kapalı günler için raporlar." },
      ],
      vis: {
        h: "Folyo · oda 312",
        rows: [
          ["Konaklama 12–19.11", "7 gece · Deluxe Sea View", "€1.071", "mute"],
          ["\"Ege\" restoranı", "#2241 fişi odaya", "€64", "mute"],
          ["Konaklama vergisi", "KDV matrahına dahil", "€21,4", "mute"],
          ["Online ön ödeme", "PayTR · e-postadaki bağlantı", "− €321", "ok"],
          ["e-Fatura", "Paraşüt ile gönderildi", "Gönderildi", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Misafir",
    t: "Girişten önce, konaklama sırasında ve sonrasında hizmet.",
    d: "Misafirle doğrudan çalışan modüller — hepsi rezervasyona bağlı.",
    items: [
      { ic: "user", t: "Misafir profilleri", d: "Konaklama geçmişi, mükerrer kayıt birleştirme, misafir talebiyle anonimleştirme (KVKK)." },
      { ic: "target", t: "Sadakat programı", d: "Seviyeler, puanlar veya basit indirim — tek otel, marka ya da tüm zincir için." },
      { ic: "check", t: "Online check-in", d: "Misafir bilgilerini girişten önce bağlantıyla doldurur; resepsiyonda pasaport fotoğraftan okunur." },
      { ic: "chat", t: "QR ile Guest Care", d: "Odadaki QR kod: misafir talebini yazar, talep kat hizmetlerine veya teknik servise gider." },
      { ic: "mail", t: "Misafir mesaj senaryoları", d: "Girişten önce, giriş günü, konaklama sırasında ve sonrasında — misafirin dilinde e-posta, WhatsApp veya SMS." },
      { ic: "shield", t: "Misafir kaydı", d: "KBS (Türkiye) dosyası ve İçişleri bildirimleri (Rusya), göndermeden önce veri kontrolüyle." },
    ],
  },
  steps: {
    k: "Başlangıç",
    t: "Otel Lumiva'da nasıl çalışmaya başlar.",
    n: "Adım",
    items: [
      { t: "Oda envanteri", d: "Oda tipleri, fiziksel odalar, konaklama tipleri; fotoğraflar ve factsheet — elle veya Excel'den." },
      { t: "Fiyatlar ve partnerler", d: "Excel'inizden sezon fiyat listesi, pazarlar, tur operatörleri, kontratlar ve kontenjanlar." },
      { t: "Kanallar ve ödeme", d: "Channex, ödeme sistemi ve Paraşüt'ü kendi hesap anahtarlarınızla bağlayın." },
      { t: "Günlük iş", d: "Rezervasyonlar, giriş, kasa ve gece denetimi; analitik ve pacing kendiliğinden güncellenir." },
    ],
  },
  ai: {
    role: "reservation_assistant",
    k: "YZ çalışanı",
    name: "Rezervasyon asistanı",
    job: "Misafirlere yanıt verir, resepsiyona yardım eder",
    text: "WhatsApp, Telegram ve site sohbetindeki misafir taleplerine yanıt verir, tarihleri ve boş odaları kontrol eder, misafirin dilinde yanıt hazırlar ve günlük rezervasyon raporunu derler. Önemli işlemler onayınızla yapılır.",
    list: ["Tarihler için boş odaları kontrol eder", "Misafire kendi dilinde yanıt verir", "Günlük rezervasyon raporunu derler"],
    hire: "YZ çalışanları hakkında",
  },
  faq: {
    k: "Sorular",
    t: "PMS hakkında sık sorulan sorular.",
    note: "Yanıt bulamadınız mı? Yazın — kendi verilerinizde gösterelim.",
    write: "Bize yazın",
    groups: [
      {
        g: "Otel operasyonu",
        items: [
          { q: "PMS, \"Rezervasyon sistemi\"nden nasıl farklı?", a: "Rezervasyon sistemi satış ve analitiği kapsar: fiyatlar, pacing, doluluk. PMS otelin günlük işini ekler: oda planı, resepsiyon, kat hizmetleri, folyo, kasa, satış noktaları ve gece denetimi. Tek modüldür; parçalar şirket ayarlarından açılır." },
          { q: "Otel zinciri yönetebilir miyim?", a: "Evet. Bir hesapta birden fazla otel olabilir, personel yalnızca kendi otellerine erişebilir. Sadakat programı tüm zinciri veya bir markayı kapsayabilir." },
          { q: "Kanal yöneticisi var mı?", a: "Evet, Channex üzerinden: müsaitlik ve fiyatlar kanallara gider, rezervasyonlar geri gelir. Kendi Channex hesabınız gerekir." },
          { q: "Self check-in kiosku veya elektronik kilit var mı?", a: "Henüz yok. Girişten önce bağlantıyla online check-in ve fotoğraftan pasaport okuma var." },
        ],
      },
      {
        g: "Para ve mevzuat",
        items: [
          { q: "Hangi ödeme sistemleri destekleniyor?", a: "Türkiye için iyzico ve PayTR, Rusya için YooKassa. Ön ödeme bağlantısı misafire e-posta veya WhatsApp ile gider, ödeme folyoda kendiliğinden görünür." },
          { q: "e-Fatura çalışıyor mu?", a: "Evet, Paraşüt entegratörü üzerinden: kendi Paraşüt hesabınız gerekir. Konaklama vergisi ve KDV otel ayarlarına göre hesaplanır." },
          { q: "Sistem KBS'ye doğrudan veri gönderiyor mu?", a: "Hayır, KBS'ye doğrudan erişim ayrı EGM yetkisi gerektirir. Sistem misafir verilerini kontrol eder ve yükleme dosyasını hazırlar; Rusya için İçişleri bildirimleri." },
          { q: "Tur operatörü rezervasyonlarını yükleyebilir miyim?", a: "Evet, Excel dosyalarından ve tur operatörü e-postalarından; fiyat sistemdeki kontrattan alınır. Tur operatörü sistemlerine doğrudan bağlantı talep üzerine." },
        ],
      },
    ],
  },
  more: { k: "Diğer çözümler", t: "Lumiva'da başka neler var." },
  cta: { k: "Bugün başlayın", t: "14 günlük ücretsiz denemede otelinizi tek sisteme taşıyın." },
};

const uk: ModuleText = {
  crumbs: ["Рішення", "PMS для готелю"],
  kicker: "Рішення · PMS для готелю",
  t1: "Увесь готель в одній системі —",
  t2: "від шахматки до нічного аудиту.",
  sub: "Шахматка номерів, стійка реєстрації, прибирання, фоліо та каса, точки продажу, тарифи та акції, контракти з туроператорами, менеджер каналів і електронні рахунки. Усе пов'язано з CRM: гість, оплата, відгук і повідомлення живуть в одній картці.",
  tryFree: "Обговорити підключення",
  demo: "Замовити демо",
  demoNote: "Підключаємо за домовленістю — налаштуємо під ваш бізнес",
  stats: [
    { v: "6", l: "статусів броні — від опціону до виїзду та no-show" },
    { v: "4", l: "типи акцій: раннє бронювання, last minute, SPO, довге проживання" },
    { v: "2", l: "платіжні системи для передоплати в Туреччині: iyzico і PayTR" },
    { v: "3", l: "мови інтерфейсу: англійська, турецька, російська; українська — у процесі" },
  ],
  hero: {
    h: "Стійка · сьогодні",
    tag: "онлайн",
    rows: [
      ["Müller, 2 дор. · Deluxe Sea View", "Заїзд · онлайн-реєстрацію пройдено", "Заселити", "info"],
      ["Номер 214", "Прибирання завершено, перевірено", "Готовий", "ok"],
      ["Коваленко, 2 дор. + 1 дит.", "Виїзд · фоліо €1 284, оплачено", "Виїзд", "ok"],
      ["Бронь Anex Tour #A-55120", "Квота за контрактом, реліз 7 днів", "Контракт", "mute"],
      ["Smith, 1 дор.", "Не приїхав до 23:59", "No-show", "bad"],
      ["Нічний аудит", "День закрито, звіт надіслано", "Закрито", "ok"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Готель живе в п'яти програмах, і жодна не бачить картину цілком.",
    d: "Броні — у PMS, контракти туроператорів — в Excel, прибирання — у месенджері, рахунки — у бухгалтера, відгуки та листування з гостем — деінде. Кожна передача між ними — ручна робота і ризик помилки: продали зайнятий номер, забули про передоплату, не побачили скаргу. Lumiva збирає це в один процес, де кожну дію одразу бачать усі, кому вона потрібна.",
  },
  rows: [
    {
      k: "Шахматка та стійка",
      t: "Шахматка, екран дня та прибирання — без подвійних продажів.",
      lede: "Броні видно на шахматці за номерами та датами, переносяться перетягуванням. Система перевіряє перетини, квоти контрактів, стоп-продажі та номери на ремонті до того, як бронь збережеться.",
      items: [
        { b: "Шахматка.", s: " Перенесення та обмін номерів із перевіркою конфліктів; історія змін кожної броні." },
        { b: "Екран дня.", s: " Заїзди, виїзди, ті, хто проживає; no-show, walk-in, опціони зі строком — прострочений опціон знімається сам." },
        { b: "Прибирання.", s: " Статуси чисто / брудно / перевірено / не працює, періоди ремонту, окрема сторінка для покоївок." },
        { b: "Живі оновлення.", s: " Зміни видно всім співробітникам одразу, а одночасна правка однієї броні не затре чужі дані." },
      ],
      vis: {
        h: "Прибирання · 2 поверх",
        rows: [
          ["201 · Standard Double", "Виїзд об 11:00", "Брудно", "bad"],
          ["202 · Standard Twin", "Покоївка: Айше", "Прибирається", "warn"],
          ["203 · Deluxe Sea View", "Перевірено старшою", "Готовий", "ok"],
          ["204 · Family Room", "Ремонт кондиціонера до 18.11", "Не працює", "mute"],
          ["205 · Junior Suite", "Заїзд о 14:00", "Готовий", "ok"],
        ],
      },
    },
    {
      k: "Ціни та партнери",
      t: "Тарифи, акції та контракти рахують ціну самі.",
      lede: "Ціна броні збирається за єдиними правилами: блок, контракт, календар, сезонний прайс за ринком — і лише потім базова ціна. Дитяча політика, харчування та акції застосовуються автоматично, ручна ціна теж можлива.",
      items: [
        { b: "Тарифи.", s: " Харчування, доплати за дорослих і дітей, поворотний або неповоротний, передоплата та мінімальна кількість ночей." },
        { b: "Акції.", s: " Раннє бронювання, last minute, SPO, довге проживання та «7 = 6»; сумовані та несумовані." },
        { b: "Контракти.", s: " Партнери та туроператори, квоти з релізом, блоки номерів, комісія та net, акт звірки в PDF і Excel." },
        { b: "Рекомендації ціни.", s: " Правила корекції ціни за завантаженням з обмеженням бюджетом сезону." },
      ],
      vis: {
        h: "Розрахунок ціни · 7 ночей",
        rows: [
          ["Сезонний прайс · ринок DE", "PP €84 × коеф. розміщення 2,0", "€168 / ніч", "mute"],
          ["Тариф «Усе включено»", "Харчування включено, дитина 6 років — 50 %", "+ €42", "info"],
          ["Акція «Раннє бронювання»", "−15 %, бронь за 90+ днів", "− €31,5", "ok"],
          ["Акція «7 = 6»", "Найдешевша ніч безкоштовно", "− €178,5", "ok"],
          ["Разом за бронню", "Передоплата 30 % до 01.04", "€1 071", "info"],
        ],
      },
    },
    {
      k: "Гроші та документи",
      t: "Фоліо, каса та електронні рахунки в одному місці.",
      lede: "Нарахування за проживання, ресторан і бар потрапляють у фоліо гостя. Каса працює змінами, нічний аудит закриває день, а рахунок надходить гостю або агенції електронним документом.",
      items: [
        { b: "Фоліо та каса.", s: " Платежі, депозити, повернення, касові зміни; фоліо в PDF із податком на проживання та ПДВ." },
        { b: "Точки продажу.", s: " Ресторан, бар, SPA — чек на номер або оплата на місці; склад F&B списує продукти за рецептурами." },
        { b: "Онлайн-передоплата.", s: " Посилання на оплату через iyzico або PayTR; оплата сама потрапляє у фоліо." },
        { b: "e-Fatura.", s: " Електронний рахунок через Paraşüt за курсом ЦБ Туреччини; нічний аудит і звіти за закритими днями." },
      ],
      vis: {
        h: "Фоліо · номер 312",
        rows: [
          ["Проживання 12–19.11", "7 ночей · Deluxe Sea View", "€1 071", "mute"],
          ["Ресторан «Ege»", "Чек #2241 на номер", "€64", "mute"],
          ["Податок на проживання", "Включено в базу ПДВ", "€21,4", "mute"],
          ["Передоплата онлайн", "PayTR · посилання з листа", "− €321", "ok"],
          ["e-Fatura", "Надіслано через Paraşüt", "Надіслано", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Гість",
    t: "Сервіс до заїзду, під час і після.",
    d: "Модулі, які працюють із гостем напряму — і всі пов'язані з бронню.",
    items: [
      { ic: "user", t: "Профілі гостей", d: "Історія проживань, злиття дублів, анонімізація на запит гостя (KVKK)." },
      { ic: "target", t: "Програма лояльності", d: "Рівні, бали або проста знижка — на один готель, бренд чи всю мережу." },
      { ic: "check", t: "Онлайн-реєстрація", d: "Гість заповнює дані до заїзду за посиланням, а на стійці паспорт розпізнається за фото." },
      { ic: "chat", t: "Guest Care за QR", d: "QR-код у номері: гість пише прохання, заявка йде покоївці або техніку." },
      { ic: "mail", t: "Сценарії повідомлень", d: "До заїзду, в день заїзду, під час і після — email, WhatsApp або SMS мовою гостя." },
      { ic: "shield", t: "Реєстр гостей", d: "Файл для KBS (Туреччина) з перевіркою даних перед надсиланням." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Як готель починає працювати в Lumiva.",
    n: "Крок",
    items: [
      { t: "Номерний фонд", d: "Типи номерів, фізичні номери, типи розміщення; фото та фактшит — вручну або з Excel." },
      { t: "Ціни та партнери", d: "Сезонний прайс із вашого Excel, ринки, туроператори, контракти та квоти." },
      { t: "Канали та оплата", d: "Підключення Channex, платіжної системи та Paraşüt — ключами вашого акаунта." },
      { t: "Робота", d: "Броні, заселення, каса та нічний аудит; аналітика та пейсинг оновлюються самі." },
    ],
  },
  ai: {
    role: "reservation_assistant",
    k: "ШІ-співробітник",
    name: "Асистент бронювань",
    job: "Відповідає гостям і допомагає стійці",
    text: "Відповідає на запити гостей у WhatsApp, Telegram і чаті сайту, перевіряє дати та вільні номери, готує відповідь мовою гостя і збирає звіт за бронями за день. Важливі дії — за вашим підтвердженням.",
    list: ["Перевіряє вільні номери на дати", "Відповідає гостю його мовою", "Збирає звіт за бронями за день"],
    hire: "Про ШІ-співробітників",
  },
  faq: {
    k: "Питання",
    t: "Часті питання про PMS.",
    note: "Не знайшли відповідь? Напишіть — покажемо на ваших даних.",
    write: "Написати нам",
    groups: [
      {
        g: "Робота готелю",
        items: [
          { q: "Чим PMS відрізняється від «Системи резервування»?", a: "Система резервування — це продажі та аналітика: тарифи, пейсинг, завантаження. PMS додає щоденну роботу готелю: шахматку, стійку, прибирання, фоліо, касу, точки продажу та нічний аудит. Це один модуль, частини вмикаються в налаштуваннях компанії." },
          { q: "Чи можна вести мережу готелів?", a: "Так. Готелів в акаунті може бути кілька, у співробітників — доступ лише до своїх готелів. Програма лояльності може працювати на всю мережу або на бренд." },
          { q: "Чи є менеджер каналів?", a: "Так, через Channex: доступність і ціни йдуть у канали, броні надходять назад. Потрібен ваш акаунт Channex." },
          { q: "Чи є кіоск самозаселення та електронні замки?", a: "Поки ні. Є онлайн-реєстрація до заїзду за посиланням і розпізнавання паспорта за фото." },
        ],
      },
      {
        g: "Гроші та закони",
        items: [
          { q: "Які платіжні системи підтримуються?", a: "Для передоплати гостей — iyzico і PayTR (Туреччина). Посилання на передоплату надсилається гостю листом або в WhatsApp, оплата сама з'являється у фоліо." },
          { q: "Чи працює e-Fatura?", a: "Так, через інтегратора Paraşüt: потрібен ваш акаунт Paraşüt. Податок на проживання та ПДВ рахуються за налаштуваннями готелю." },
          { q: "Чи надсилає система дані в KBS напряму?", a: "Ні, прямий доступ до KBS вимагає окремого дозволу EGM. Система перевіряє дані гостей і готує файл для завантаження." },
          { q: "Чи можна завантажити броні туроператорів?", a: "Так, з Excel і листів туроператорів; ціна береться за контрактом у системі. Прямі підключення до систем туроператорів — на запит." },
        ],
      },
    ],
  },
  more: { k: "Інші рішення", t: "Що ще є в Lumiva." },
  cta: { k: "Почніть сьогодні", t: "Переведіть готель в одну систему за 14 днів пробного періоду." },
};

export const PMS_T: Record<'ru' | 'en' | 'tr' | 'uk', ModuleText> = { ru, en, tr, uk };
