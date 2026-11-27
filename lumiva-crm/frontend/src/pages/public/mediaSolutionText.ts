/**
 * «Решения · Медиакиты». Проверено по backend/src/media (2026-11-16): папки по отелям и своим разделам, загрузка
 * фото/видео/PDF частями (файл до 2 ГБ), загрузка целой папки, ZIP-скачивание папок с сохранением структуры,
 * публичные ссылки /m/:slug с паролем (passwordHash) и сроком (expiresAt), форма перед скачиванием → лид в CRM
 * (контакт + компания, повторные скачивания — в историю лида), статистика просмотров и скачиваний, язык страницы
 * RU/EN/TR, PDF как каталог с перелистыванием, плитка/список, автодобавление новых папок в ссылку, логотип компании
 * на странице, папки Медиа в проектах и сделках (project-media). Уведомлений о каждом скачивании НЕТ (решение
 * владельца) — только статистика и лид, который запускает автоматизации.
 */
import type { ModuleText } from './ModuleSolution';

const ru: ModuleText = {
  crumbs: ["Решения", "Медиакиты"],
  kicker: "Решение · Медиакиты",
  t1: "Фото, видео и каталоги —",
  t2: "по одной ссылке, с лидом в CRM.",
  sub: "Медиатека компании с папками по отелям, брендам и разделам. Партнёру или агентству — красивая страница по ссылке с паролем и сроком действия, PDF-каталоги листаются как журнал, а форма перед скачиванием создаёт лид в CRM.",
  tryFree: "Попробовать 14 дней",
  demo: "Запросить демо",
  demoNote: "Пример на демо-данных",
  stats: [
    { v: "2", l: "ГБ — максимальный размер одного файла" },
    { v: "3", l: "языка публичной страницы: русский, английский, турецкий" },
    { v: "1", l: "ссылка на весь медиакит или на одну папку" },
    { v: "0", l: "писем с вложениями, которые не открываются" },
  ],
  hero: {
    h: "Медиакит · Summer 2027",
    tag: "ссылка активна",
    rows: [
      ["Фото · Номера", "148 файлов · 1,2 ГБ", "Папка", "mute"],
      ["Видео · Обзор отеля 4K", "1 файл · 860 МБ", "Видео", "mute"],
      ["Каталог 2027.pdf", "88 страниц · листается как журнал", "PDF", "info"],
      ["Новый посетитель: Coral Travel", "Заполнил форму перед скачиванием", "Лид", "ok"],
      ["Скачано: Фото · Номера.zip", "Структура папок сохранена", "ZIP", "mute"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Материалы для партнёров живут в облаках, почте и чатах.",
    d: "Агентство просит свежие фото — менеджер ищет папку, отправляет ссылку на облако, через месяц там уже старые файлы, а кто и что скачал, никто не знает. Lumiva хранит материалы в одной медиатеке, раздаёт их аккуратной страницей и превращает интерес к материалам в лиды.",
  },
  rows: [
    {
      k: "Медиатека",
      t: "Порядок в материалах — по отелям, брендам и разделам.",
      lede: "Папки привязываются к отелю или к вашему разделу и наследуют его вниз по дереву. Загружайте файлы или целые папки с компьютера — структура сохранится.",
      items: [
        { b: "Фото, видео, PDF.", s: " Файлы до 2 ГБ загружаются частями, превью создаются сами." },
        { b: "Целые папки.", s: " Перетащите папку — вложенные папки создадутся, одинаковые объединятся, повторная загрузка не задвоит файлы." },
        { b: "Действия.", s: " Переименовать, дублировать, переместить, скачать ZIP, поделиться — из меню любой папки." },
        { b: "Проекты и сделки.", s: " Папку медиатеки можно привязать к проекту или сделке — ссылкой, без копий." },
      ],
      vis: {
        h: "Медиатека",
        rows: [
          ["Selectum Resort · Фото", "12 папок · 2 140 файлов", "Отель", "mute"],
          ["Бренд · Логотипы и гайды", "4 папки · 36 файлов", "Раздел", "mute"],
          ["Загрузка папки «Ресторан»", "64 из 120 файлов", "Загрузка", "warn"],
          ["Без отеля · Презентации", "3 папки · 18 файлов", "Раздел", "mute"],
          ["Повтор: 12 файлов уже есть", "Пропущены, дублей нет", "Готово", "ok"],
        ],
      },
    },
    {
      k: "Ссылки",
      t: "Страница для партнёра, которой не стыдно поделиться.",
      lede: "Выберите папки или весь архив — получите страницу с логотипом вашей компании. Пароль, срок действия и язык страницы настраиваются на каждую ссылку.",
      items: [
        { b: "Пароль и срок.", s: " Ссылка закрывается паролем и перестаёт работать в нужную дату." },
        { b: "Язык страницы.", s: " Русский, английский или турецкий; посетитель может переключить язык сам." },
        { b: "PDF-каталоги.", s: " Листаются как журнал: разворот, перелистывание, поиск по тексту." },
        { b: "Новые папки.", s: " Можно включить автодобавление — новые папки появятся в старой ссылке сами." },
      ],
      vis: {
        h: "Ссылки",
        rows: [
          ["Для туроператоров · EN", "Пароль · до 31.03.2027", "Активна", "ok"],
          ["Пресс-кит · RU", "Без пароля · автодобавление папок", "Активна", "ok"],
          ["Выставка ITB · DE-партнёры", "Срок истёк 10.03", "Закрыта", "mute"],
          ["Каталог отеля · TR", "Одна папка · PDF-каталог", "Активна", "ok"],
        ],
      },
    },
    {
      k: "Лиды",
      t: "Кто скачивает материалы — тот потенциальный клиент.",
      lede: "Перед скачиванием посетитель заполняет короткую форму. В CRM появляется лид с контактом и компанией, а повторные скачивания попадают в его историю.",
      items: [
        { b: "Своя форма.", s: " Поля, обязательность и варианты ответа; тексты формы на трёх языках." },
        { b: "Лид в CRM.", s: " Контакт и компания находятся или создаются, дубли объединяются." },
        { b: "Статистика.", s: " Просмотры, посетители и скачивания по каждой ссылке и файлу." },
        { b: "Автоматизации.", s: " Новый лид запускает ваши сценарии: назначить менеджера, отправить письмо." },
      ],
      vis: {
        h: "Ссылка «Для туроператоров»",
        rows: [
          ["Просмотры за 30 дней", "412 просмотров · 96 посетителей", "Статистика", "info"],
          ["Coral Travel · Мария", "Скачала «Фото · Номера.zip»", "Новый лид", "ok"],
          ["Anex Tour · Ахмет", "Повторное скачивание каталога", "В историю", "mute"],
          ["Автоматизация", "Лид назначен менеджеру по партнёрам", "Готово", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Детали",
    t: "Мелочи, которые экономят время.",
    items: [
      { ic: "grid", t: "Плитка и список", d: "Посетитель выбирает вид, а разделы сворачиваются — удобно, когда отелей много." },
      { ic: "box", t: "ZIP со структурой", d: "Папка скачивается архивом с той же структурой вложенных папок." },
      { ic: "shield", t: "Защищённые файлы", d: "Файлы отдаются только по подписанным ссылкам, прямого доступа к хранилищу нет." },
      { ic: "users", t: "Доступ по отелям", d: "Сотрудник отеля видит и раздаёт только материалы своих отелей." },
      { ic: "spark", t: "Быстрые PDF", d: "Большие PDF оптимизируются после загрузки и открываются с первой страницы почти сразу." },
      { ic: "user", t: "Ваш бренд", d: "На странице — логотип и название вашей компании, без упоминаний Lumiva." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "От папки на компьютере до ссылки партнёру.",
    n: "Шаг",
    items: [
      { t: "Загрузите", d: "Перетащите папки с фото, видео и каталогами в медиатеку." },
      { t: "Разложите", d: "Привяжите папки к отелям или своим разделам." },
      { t: "Поделитесь", d: "Создайте ссылку: папки, пароль, срок, язык и форма." },
      { t: "Работайте с лидами", d: "Скачивания превращаются в лиды и статистику в CRM." },
    ],
  },
  faq: {
    k: "Вопросы",
    t: "Частые вопросы о медиакитах.",
    note: "Не нашли ответ? Напишите — покажем на ваших файлах.",
    write: "Написать нам",
    groups: [
      {
        g: "Файлы",
        items: [
          { q: "Какие файлы можно загружать?", a: "Фото, видео и PDF; один файл — до 2 ГБ. Общий объём зависит от места на тарифе." },
          { q: "Можно ли загрузить целую папку с подпапками?", a: "Да, перетаскиванием или кнопкой «Загрузить папку». Папки с одинаковым именем объединяются, уже загруженные файлы не дублируются." },
          { q: "Подходит ли это не только отелям?", a: "Да. Помимо отелей есть свои разделы — бренды, продукты, презентации — и группа «Без отеля»." },
        ],
      },
      {
        g: "Ссылки и лиды",
        items: [
          { q: "Можно ли запретить доступ после даты?", a: "Да, у ссылки есть срок действия, а также пароль. Ссылку можно выключить в любой момент." },
          { q: "Обязательно ли заполнять форму?", a: "Форма настраивается для каждой ссылки: поля, обязательность и тексты на трёх языках." },
          { q: "Приходит ли уведомление о каждом скачивании?", a: "Нет, чтобы не засорять почту: скачивания видны в статистике ссылки, а новый лид запускает ваши автоматизации — например, назначение менеджера или письмо." },
          { q: "Видно ли в превью ссылки в мессенджере мой бренд?", a: "Пока превью ссылки в мессенджерах общее. На самой странице — логотип и название вашей компании." },
        ],
      },
    ],
  },
  more: { k: "Другие решения", t: "Что ещё есть в Lumiva." },
  cta: { k: "Начните сегодня", t: "Соберите медиакит и отправьте первую ссылку за 14 дней пробного периода." },
};

const en: ModuleText = {
  crumbs: ["Solutions", "Media kits"],
  kicker: "Solution · Media kits",
  t1: "Photos, videos and catalogs —",
  t2: "in one link, with a lead in the CRM.",
  sub: "A company media library with folders by hotel, brand and section. Partners and agencies get a clean page by link with a password and an expiry date, PDF catalogs turn like a magazine, and a form before download creates a lead in the CRM.",
  tryFree: "Try 14 days free",
  demo: "Request a demo",
  demoNote: "Demo data example",
  stats: [
    { v: "2", l: "GB — maximum size of a single file" },
    { v: "3", l: "public page languages: Russian, English, Turkish" },
    { v: "1", l: "link for the whole media kit or a single folder" },
    { v: "0", l: "emails with attachments that won't open" },
  ],
  hero: {
    h: "Media kit · Summer 2027",
    tag: "link active",
    rows: [
      ["Photos · Rooms", "148 files · 1.2 GB", "Folder", "mute"],
      ["Video · Hotel tour 4K", "1 file · 860 MB", "Video", "mute"],
      ["Catalog 2027.pdf", "88 pages · turns like a magazine", "PDF", "info"],
      ["New visitor: Coral Travel", "Filled in the form before download", "Lead", "ok"],
      ["Downloaded: Photos · Rooms.zip", "Folder structure kept", "ZIP", "mute"],
    ],
  },
  prob: {
    k: "The problem",
    t: "Partner materials live in clouds, inboxes and chats.",
    d: "An agency asks for fresh photos — a manager hunts for the folder and sends a cloud link; a month later it holds old files, and nobody knows who downloaded what. Lumiva keeps materials in one media library, shares them through a neat page and turns interest in your materials into leads.",
  },
  rows: [
    {
      k: "Media library",
      t: "Materials in order — by hotel, brand and section.",
      lede: "Folders are linked to a hotel or to your own section and pass it down the tree. Upload files or whole folders from your computer — the structure is kept.",
      items: [
        { b: "Photos, videos, PDFs.", s: " Files up to 2 GB are uploaded in chunks; previews are made automatically." },
        { b: "Whole folders.", s: " Drag a folder in — subfolders are created, same-name ones merge, re-uploads don't duplicate files." },
        { b: "Actions.", s: " Rename, duplicate, move, download ZIP, share — from any folder's menu." },
        { b: "Projects and deals.", s: " A media folder can be linked to a project or a deal — by link, without copies." },
      ],
      vis: {
        h: "Media library",
        rows: [
          ["Selectum Resort · Photos", "12 folders · 2,140 files", "Hotel", "mute"],
          ["Brand · Logos and guides", "4 folders · 36 files", "Section", "mute"],
          ["Uploading \"Restaurant\" folder", "64 of 120 files", "Uploading", "warn"],
          ["No hotel · Presentations", "3 folders · 18 files", "Section", "mute"],
          ["Re-upload: 12 files already there", "Skipped, no duplicates", "Done", "ok"],
        ],
      },
    },
    {
      k: "Links",
      t: "A partner page you're happy to share.",
      lede: "Pick folders or the whole archive — get a page with your company logo. Password, expiry date and page language are set per link.",
      items: [
        { b: "Password and expiry.", s: " A link can be password-protected and stops working on the chosen date." },
        { b: "Page language.", s: " Russian, English or Turkish; visitors can switch the language themselves." },
        { b: "PDF catalogs.", s: " Turn like a magazine: spreads, page flips, text search." },
        { b: "New folders.", s: " Turn on auto-add — new folders appear in an existing link by themselves." },
      ],
      vis: {
        h: "Links",
        rows: [
          ["For tour operators · EN", "Password · until 31.03.2027", "Active", "ok"],
          ["Press kit · RU", "No password · auto-add folders", "Active", "ok"],
          ["ITB fair · DE partners", "Expired on 10.03", "Closed", "mute"],
          ["Hotel catalog · TR", "One folder · PDF catalog", "Active", "ok"],
        ],
      },
    },
    {
      k: "Leads",
      t: "Whoever downloads your materials is a potential client.",
      lede: "Before downloading, a visitor fills in a short form. A lead with a contact and company appears in the CRM, and repeat downloads go into its history.",
      items: [
        { b: "Your own form.", s: " Fields, required flags and answer options; form texts in three languages." },
        { b: "Lead in the CRM.", s: " The contact and company are found or created, duplicates are merged." },
        { b: "Statistics.", s: " Views, visitors and downloads for every link and file." },
        { b: "Automations.", s: " A new lead triggers your scenarios: assign a manager, send an email." },
      ],
      vis: {
        h: "\"For tour operators\" link",
        rows: [
          ["Views, last 30 days", "412 views · 96 visitors", "Stats", "info"],
          ["Coral Travel · Maria", "Downloaded \"Photos · Rooms.zip\"", "New lead", "ok"],
          ["Anex Tour · Ahmet", "Downloaded the catalog again", "To history", "mute"],
          ["Automation", "Lead assigned to the partner manager", "Done", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Details",
    t: "Small things that save time.",
    items: [
      { ic: "grid", t: "Tiles and list", d: "Visitors pick the view, and sections collapse — handy when there are many hotels." },
      { ic: "box", t: "ZIP with structure", d: "A folder downloads as an archive with the same subfolder structure." },
      { ic: "shield", t: "Protected files", d: "Files are served only via signed links; there is no direct access to storage." },
      { ic: "users", t: "Access by hotel", d: "Hotel staff see and share only the materials of their own hotels." },
      { ic: "spark", t: "Fast PDFs", d: "Large PDFs are optimised after upload and open on the first page almost instantly." },
      { ic: "user", t: "Your brand", d: "The page shows your company's logo and name, with no mention of Lumiva." },
    ],
  },
  steps: {
    k: "Getting started",
    t: "From a folder on your computer to a partner link.",
    n: "Step",
    items: [
      { t: "Upload", d: "Drag folders with photos, videos and catalogs into the media library." },
      { t: "Organise", d: "Link folders to hotels or your own sections." },
      { t: "Share", d: "Create a link: folders, password, expiry, language and form." },
      { t: "Work the leads", d: "Downloads turn into leads and statistics in the CRM." },
    ],
  },
  faq: {
    k: "Questions",
    t: "Frequently asked questions about media kits.",
    note: "Didn't find an answer? Write to us — we'll show it on your files.",
    write: "Write to us",
    groups: [
      {
        g: "Files",
        items: [
          { q: "Which files can I upload?", a: "Photos, videos and PDFs; up to 2 GB per file. Total space depends on your plan." },
          { q: "Can I upload a whole folder with subfolders?", a: "Yes, by drag and drop or the \"Upload folder\" button. Same-name folders merge, and files already uploaded are not duplicated." },
          { q: "Is it only for hotels?", a: "No. Besides hotels there are your own sections — brands, products, presentations — and a \"No hotel\" group." },
        ],
      },
      {
        g: "Links and leads",
        items: [
          { q: "Can access stop after a date?", a: "Yes, a link has an expiry date and a password. A link can be switched off at any time." },
          { q: "Is the form mandatory?", a: "The form is configured per link: fields, required flags and texts in three languages." },
          { q: "Do I get a notification for every download?", a: "No, to keep your inbox clean: downloads are shown in the link's statistics, and a new lead triggers your automations — for example, assigning a manager or sending an email." },
          { q: "Does the messenger link preview show my brand?", a: "For now the link preview in messengers is generic. The page itself shows your company's logo and name." },
        ],
      },
    ],
  },
  more: { k: "Other solutions", t: "What else Lumiva offers." },
  cta: { k: "Start today", t: "Build a media kit and send your first link during a 14-day free trial." },
};

const tr: ModuleText = {
  crumbs: ["Çözümler", "Medya kitleri"],
  kicker: "Çözüm · Medya kitleri",
  t1: "Fotoğraflar, videolar ve kataloglar —",
  t2: "tek bağlantıda, CRM'de lead ile.",
  sub: "Otele, markaya ve bölüme göre klasörlenmiş şirket medya kütüphanesi. Partner veya acenteye şifreli ve süreli bağlantıyla şık bir sayfa; PDF kataloglar dergi gibi çevrilir, indirmeden önceki form CRM'de lead oluşturur.",
  tryFree: "14 gün ücretsiz deneyin",
  demo: "Demo talep edin",
  demoNote: "Demo veri örneği",
  stats: [
    { v: "2", l: "GB — tek dosyanın azami boyutu" },
    { v: "3", l: "herkese açık sayfa dili: Rusça, İngilizce, Türkçe" },
    { v: "1", l: "tüm medya kiti veya tek klasör için bağlantı" },
    { v: "0", l: "açılmayan ekli e-posta" },
  ],
  hero: {
    h: "Medya kiti · Summer 2027",
    tag: "bağlantı aktif",
    rows: [
      ["Fotoğraflar · Odalar", "148 dosya · 1,2 GB", "Klasör", "mute"],
      ["Video · Otel turu 4K", "1 dosya · 860 MB", "Video", "mute"],
      ["Katalog 2027.pdf", "88 sayfa · dergi gibi çevrilir", "PDF", "info"],
      ["Yeni ziyaretçi: Coral Travel", "İndirmeden önce formu doldurdu", "Lead", "ok"],
      ["İndirildi: Fotoğraflar · Odalar.zip", "Klasör yapısı korundu", "ZIP", "mute"],
    ],
  },
  prob: {
    k: "Sorun",
    t: "Partner materyalleri bulutlarda, e-postalarda ve sohbetlerde.",
    d: "Acente yeni fotoğraf istiyor — yönetici klasörü arıyor, bulut bağlantısı gönderiyor; bir ay sonra orada eski dosyalar var ve kimin neyi indirdiğini kimse bilmiyor. Lumiva materyalleri tek medya kütüphanesinde tutar, düzenli bir sayfayla paylaşır ve materyallere olan ilgiyi lead'e dönüştürür.",
  },
  rows: [
    {
      k: "Medya kütüphanesi",
      t: "Materyallerde düzen — otele, markaya ve bölüme göre.",
      lede: "Klasörler bir otele veya kendi bölümünüze bağlanır ve bunu ağaç boyunca aşağı aktarır. Bilgisayarınızdan dosya veya tüm klasörleri yükleyin — yapı korunur.",
      items: [
        { b: "Fotoğraf, video, PDF.", s: " 2 GB'a kadar dosyalar parçalar halinde yüklenir, önizlemeler kendiliğinden oluşur." },
        { b: "Tüm klasörler.", s: " Klasörü sürükleyin — alt klasörler oluşur, aynı adlılar birleşir, tekrar yükleme dosyaları çoğaltmaz." },
        { b: "İşlemler.", s: " Yeniden adlandır, kopyala, taşı, ZIP indir, paylaş — her klasörün menüsünden." },
        { b: "Projeler ve fırsatlar.", s: " Medya klasörü bir projeye veya fırsata bağlanabilir — kopya değil, bağlantıyla." },
      ],
      vis: {
        h: "Medya kütüphanesi",
        rows: [
          ["Selectum Resort · Fotoğraflar", "12 klasör · 2.140 dosya", "Otel", "mute"],
          ["Marka · Logolar ve kılavuzlar", "4 klasör · 36 dosya", "Bölüm", "mute"],
          ["\"Restoran\" klasörü yükleniyor", "120 dosyadan 64'ü", "Yükleniyor", "warn"],
          ["Otelsiz · Sunumlar", "3 klasör · 18 dosya", "Bölüm", "mute"],
          ["Tekrar: 12 dosya zaten var", "Atlandı, mükerrer yok", "Tamam", "ok"],
        ],
      },
    },
    {
      k: "Bağlantılar",
      t: "Gönül rahatlığıyla paylaşacağınız bir partner sayfası.",
      lede: "Klasörleri veya tüm arşivi seçin — şirket logonuzla bir sayfa alın. Şifre, geçerlilik süresi ve sayfa dili her bağlantı için ayarlanır.",
      items: [
        { b: "Şifre ve süre.", s: " Bağlantı şifreyle korunur ve seçilen tarihte çalışmayı bırakır." },
        { b: "Sayfa dili.", s: " Rusça, İngilizce veya Türkçe; ziyaretçi dili kendisi değiştirebilir." },
        { b: "PDF kataloglar.", s: " Dergi gibi çevrilir: çift sayfa, sayfa çevirme, metin arama." },
        { b: "Yeni klasörler.", s: " Otomatik eklemeyi açın — yeni klasörler mevcut bağlantıda kendiliğinden görünür." },
      ],
      vis: {
        h: "Bağlantılar",
        rows: [
          ["Tur operatörleri için · EN", "Şifreli · 31.03.2027'ye kadar", "Aktif", "ok"],
          ["Basın kiti · RU", "Şifresiz · klasörler otomatik eklenir", "Aktif", "ok"],
          ["ITB fuarı · DE partnerler", "10.03'te süresi doldu", "Kapalı", "mute"],
          ["Otel kataloğu · TR", "Tek klasör · PDF katalog", "Aktif", "ok"],
        ],
      },
    },
    {
      k: "Lead'ler",
      t: "Materyallerinizi indiren potansiyel müşteridir.",
      lede: "İndirmeden önce ziyaretçi kısa bir form doldurur. CRM'de kişi ve şirketle bir lead oluşur, tekrar indirmeler geçmişine eklenir.",
      items: [
        { b: "Kendi formunuz.", s: " Alanlar, zorunluluk ve yanıt seçenekleri; form metinleri üç dilde." },
        { b: "CRM'de lead.", s: " Kişi ve şirket bulunur veya oluşturulur, mükerrerler birleştirilir." },
        { b: "İstatistik.", s: " Her bağlantı ve dosya için görüntüleme, ziyaretçi ve indirme." },
        { b: "Otomasyonlar.", s: " Yeni lead senaryolarınızı başlatır: yönetici ata, e-posta gönder." },
      ],
      vis: {
        h: "\"Tur operatörleri için\" bağlantısı",
        rows: [
          ["Son 30 gün görüntüleme", "412 görüntüleme · 96 ziyaretçi", "İstatistik", "info"],
          ["Coral Travel · Maria", "\"Fotoğraflar · Odalar.zip\" indirdi", "Yeni lead", "ok"],
          ["Anex Tour · Ahmet", "Kataloğu tekrar indirdi", "Geçmişe", "mute"],
          ["Otomasyon", "Lead partner yöneticisine atandı", "Tamam", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Ayrıntılar",
    t: "Zaman kazandıran küçük şeyler.",
    items: [
      { ic: "grid", t: "Döşeme ve liste", d: "Ziyaretçi görünümü seçer, bölümler daralır — otel çoksa kullanışlı." },
      { ic: "box", t: "Yapılı ZIP", d: "Klasör, aynı alt klasör yapısıyla arşiv olarak indirilir." },
      { ic: "shield", t: "Korumalı dosyalar", d: "Dosyalar yalnızca imzalı bağlantılarla verilir, depolamaya doğrudan erişim yok." },
      { ic: "users", t: "Otele göre erişim", d: "Otel personeli yalnızca kendi otellerinin materyallerini görür ve paylaşır." },
      { ic: "spark", t: "Hızlı PDF", d: "Büyük PDF'ler yüklemeden sonra optimize edilir ve ilk sayfa neredeyse anında açılır." },
      { ic: "user", t: "Markanız", d: "Sayfada şirketinizin logosu ve adı, Lumiva'dan bahsedilmeden." },
    ],
  },
  steps: {
    k: "Başlangıç",
    t: "Bilgisayardaki klasörden partner bağlantısına.",
    n: "Adım",
    items: [
      { t: "Yükleyin", d: "Fotoğraf, video ve katalog klasörlerini medya kütüphanesine sürükleyin." },
      { t: "Düzenleyin", d: "Klasörleri otellere veya kendi bölümlerinize bağlayın." },
      { t: "Paylaşın", d: "Bağlantı oluşturun: klasörler, şifre, süre, dil ve form." },
      { t: "Lead'lerle çalışın", d: "İndirmeler CRM'de lead'e ve istatistiğe dönüşür." },
    ],
  },
  faq: {
    k: "Sorular",
    t: "Medya kitleri hakkında sık sorulan sorular.",
    note: "Yanıt bulamadınız mı? Yazın — kendi dosyalarınızda gösterelim.",
    write: "Bize yazın",
    groups: [
      {
        g: "Dosyalar",
        items: [
          { q: "Hangi dosyaları yükleyebilirim?", a: "Fotoğraf, video ve PDF; dosya başına 2 GB'a kadar. Toplam alan paketinize bağlıdır." },
          { q: "Alt klasörleriyle tüm bir klasörü yükleyebilir miyim?", a: "Evet, sürükle-bırak veya \"Klasör yükle\" düğmesiyle. Aynı adlı klasörler birleşir, zaten yüklenmiş dosyalar çoğaltılmaz." },
          { q: "Sadece oteller için mi?", a: "Hayır. Otellerin yanında kendi bölümleriniz — markalar, ürünler, sunumlar — ve \"Otelsiz\" grubu var." },
        ],
      },
      {
        g: "Bağlantılar ve lead'ler",
        items: [
          { q: "Erişim bir tarihten sonra kapanabilir mi?", a: "Evet, bağlantının geçerlilik süresi ve şifresi var. Bağlantı her an kapatılabilir." },
          { q: "Form zorunlu mu?", a: "Form her bağlantı için ayarlanır: alanlar, zorunluluk ve üç dilde metinler." },
          { q: "Her indirmede bildirim geliyor mu?", a: "Hayır, gelen kutunuz dolmasın diye: indirmeler bağlantı istatistiğinde görünür, yeni lead ise otomasyonlarınızı başlatır — örneğin yönetici atama veya e-posta." },
          { q: "Mesajlaşma uygulamasındaki bağlantı önizlemesi markamı gösteriyor mu?", a: "Şimdilik mesajlaşma uygulamalarındaki önizleme genel. Sayfanın kendisinde şirketinizin logosu ve adı yer alır." },
        ],
      },
    ],
  },
  more: { k: "Diğer çözümler", t: "Lumiva'da başka neler var." },
  cta: { k: "Bugün başlayın", t: "14 günlük ücretsiz denemede medya kitinizi oluşturup ilk bağlantıyı gönderin." },
};

const uk: ModuleText = {
  crumbs: ["Рішення", "Медіакіти"],
  kicker: "Рішення · Медіакіти",
  t1: "Фото, відео та каталоги —",
  t2: "за одним посиланням, із лідом у CRM.",
  sub: "Медіатека компанії з папками за готелями, брендами та розділами. Партнеру чи агенції — гарна сторінка за посиланням із паролем і строком дії, PDF-каталоги гортаються як журнал, а форма перед завантаженням створює лід у CRM.",
  tryFree: "Спробувати 14 днів",
  demo: "Замовити демо",
  demoNote: "Приклад на демо-даних",
  stats: [
    { v: "2", l: "ГБ — максимальний розмір одного файлу" },
    { v: "3", l: "мови публічної сторінки: англійська, турецька, російська" },
    { v: "1", l: "посилання на весь медіакіт або на одну папку" },
    { v: "0", l: "листів із вкладеннями, які не відкриваються" },
  ],
  hero: {
    h: "Медіакіт · Summer 2027",
    tag: "посилання активне",
    rows: [
      ["Фото · Номери", "148 файлів · 1,2 ГБ", "Папка", "mute"],
      ["Відео · Огляд готелю 4K", "1 файл · 860 МБ", "Відео", "mute"],
      ["Каталог 2027.pdf", "88 сторінок · гортається як журнал", "PDF", "info"],
      ["Новий відвідувач: Coral Travel", "Заповнив форму перед завантаженням", "Лід", "ok"],
      ["Завантажено: Фото · Номери.zip", "Структуру папок збережено", "ZIP", "mute"],
    ],
  },
  prob: {
    k: "Задача",
    t: "Матеріали для партнерів живуть у хмарах, пошті та чатах.",
    d: "Агенція просить свіжі фото — менеджер шукає папку, надсилає посилання на хмару, за місяць там уже старі файли, а хто і що завантажив, ніхто не знає. Lumiva зберігає матеріали в одній медіатеці, роздає їх акуратною сторінкою і перетворює інтерес до матеріалів на ліди.",
  },
  rows: [
    {
      k: "Медіатека",
      t: "Порядок у матеріалах — за готелями, брендами та розділами.",
      lede: "Папки прив'язуються до готелю або до вашого розділу та успадковують його вниз по дереву. Завантажуйте файли або цілі папки з комп'ютера — структура збережеться.",
      items: [
        { b: "Фото, відео, PDF.", s: " Файли до 2 ГБ завантажуються частинами, превʼю створюються самі." },
        { b: "Цілі папки.", s: " Перетягніть папку — вкладені папки створяться, однакові об'єднаються, повторне завантаження не задвоїть файли." },
        { b: "Дії.", s: " Перейменувати, дублювати, перемістити, завантажити ZIP, поділитися — з меню будь-якої папки." },
        { b: "Проєкти та угоди.", s: " Папку медіатеки можна прив'язати до проєкту або угоди — посиланням, без копій." },
      ],
      vis: {
        h: "Медіатека",
        rows: [
          ["Selectum Resort · Фото", "12 папок · 2 140 файлів", "Готель", "mute"],
          ["Бренд · Логотипи та гайди", "4 папки · 36 файлів", "Розділ", "mute"],
          ["Завантаження папки «Ресторан»", "64 зі 120 файлів", "Завантаження", "warn"],
          ["Без готелю · Презентації", "3 папки · 18 файлів", "Розділ", "mute"],
          ["Повтор: 12 файлів уже є", "Пропущено, дублів немає", "Готово", "ok"],
        ],
      },
    },
    {
      k: "Посилання",
      t: "Сторінка для партнера, якою не соромно поділитися.",
      lede: "Оберіть папки або весь архів — отримаєте сторінку з логотипом вашої компанії. Пароль, строк дії та мова сторінки налаштовуються для кожного посилання.",
      items: [
        { b: "Пароль і строк.", s: " Посилання закривається паролем і перестає працювати в потрібну дату." },
        { b: "Мова сторінки.", s: " Англійська, турецька або російська; відвідувач може перемкнути мову сам." },
        { b: "PDF-каталоги.", s: " Гортаються як журнал: розворот, перегортання, пошук за текстом." },
        { b: "Нові папки.", s: " Можна увімкнути автододавання — нові папки з'являться в старому посиланні самі." },
      ],
      vis: {
        h: "Посилання",
        rows: [
          ["Для туроператорів · EN", "Пароль · до 31.03.2027", "Активне", "ok"],
          ["Прес-кіт · EN", "Без пароля · автододавання папок", "Активне", "ok"],
          ["Виставка ITB · DE-партнери", "Строк сплив 10.03", "Закрите", "mute"],
          ["Каталог готелю · TR", "Одна папка · PDF-каталог", "Активне", "ok"],
        ],
      },
    },
    {
      k: "Ліди",
      t: "Хто завантажує матеріали — той потенційний клієнт.",
      lede: "Перед завантаженням відвідувач заповнює коротку форму. У CRM з'являється лід із контактом і компанією, а повторні завантаження потрапляють до його історії.",
      items: [
        { b: "Власна форма.", s: " Поля, обов'язковість і варіанти відповіді; тексти форми трьома мовами." },
        { b: "Лід у CRM.", s: " Контакт і компанія знаходяться або створюються, дублі об'єднуються." },
        { b: "Статистика.", s: " Перегляди, відвідувачі та завантаження за кожним посиланням і файлом." },
        { b: "Автоматизації.", s: " Новий лід запускає ваші сценарії: призначити менеджера, надіслати лист." },
      ],
      vis: {
        h: "Посилання «Для туроператорів»",
        rows: [
          ["Перегляди за 30 днів", "412 переглядів · 96 відвідувачів", "Статистика", "info"],
          ["Coral Travel · Марія", "Завантажила «Фото · Номери.zip»", "Новий лід", "ok"],
          ["Anex Tour · Ахмет", "Повторне завантаження каталогу", "В історію", "mute"],
          ["Автоматизація", "Лід призначено менеджеру з партнерів", "Готово", "ok"],
        ],
      },
    },
  ],
  cards: {
    k: "Деталі",
    t: "Дрібниці, які заощаджують час.",
    items: [
      { ic: "grid", t: "Плитка та список", d: "Відвідувач обирає вигляд, а розділи згортаються — зручно, коли готелів багато." },
      { ic: "box", t: "ZIP зі структурою", d: "Папка завантажується архівом із тією самою структурою вкладених папок." },
      { ic: "shield", t: "Захищені файли", d: "Файли віддаються лише за підписаними посиланнями, прямого доступу до сховища немає." },
      { ic: "users", t: "Доступ за готелями", d: "Співробітник готелю бачить і роздає лише матеріали своїх готелів." },
      { ic: "spark", t: "Швидкі PDF", d: "Великі PDF оптимізуються після завантаження й відкриваються з першої сторінки майже одразу." },
      { ic: "user", t: "Ваш бренд", d: "На сторінці — логотип і назва вашої компанії, без згадок Lumiva." },
    ],
  },
  steps: {
    k: "Запуск",
    t: "Від папки на комп'ютері до посилання партнеру.",
    n: "Крок",
    items: [
      { t: "Завантажте", d: "Перетягніть папки з фото, відео та каталогами в медіатеку." },
      { t: "Розкладіть", d: "Прив'яжіть папки до готелів або своїх розділів." },
      { t: "Поділіться", d: "Створіть посилання: папки, пароль, строк, мова та форма." },
      { t: "Працюйте з лідами", d: "Завантаження перетворюються на ліди та статистику в CRM." },
    ],
  },
  faq: {
    k: "Питання",
    t: "Часті питання про медіакіти.",
    note: "Не знайшли відповідь? Напишіть — покажемо на ваших файлах.",
    write: "Написати нам",
    groups: [
      {
        g: "Файли",
        items: [
          { q: "Які файли можна завантажувати?", a: "Фото, відео та PDF; один файл — до 2 ГБ. Загальний обсяг залежить від місця на тарифі." },
          { q: "Чи можна завантажити цілу папку з підпапками?", a: "Так, перетягуванням або кнопкою «Завантажити папку». Папки з однаковою назвою об'єднуються, уже завантажені файли не дублюються." },
          { q: "Чи підходить це не лише готелям?", a: "Так. Окрім готелів є власні розділи — бренди, продукти, презентації — і група «Без готелю»." },
        ],
      },
      {
        g: "Посилання та ліди",
        items: [
          { q: "Чи можна заборонити доступ після дати?", a: "Так, у посилання є строк дії, а також пароль. Посилання можна вимкнути будь-коли." },
          { q: "Чи обов'язково заповнювати форму?", a: "Форма налаштовується для кожного посилання: поля, обов'язковість і тексти трьома мовами." },
          { q: "Чи надходить сповіщення про кожне завантаження?", a: "Ні, щоб не засмічувати пошту: завантаження видно в статистиці посилання, а новий лід запускає ваші автоматизації — наприклад, призначення менеджера або лист." },
          { q: "Чи видно в превʼю посилання в месенджері мій бренд?", a: "Поки превʼю посилання в месенджерах загальне. На самій сторінці — логотип і назва вашої компанії." },
        ],
      },
    ],
  },
  more: { k: "Інші рішення", t: "Що ще є в Lumiva." },
  cta: { k: "Почніть сьогодні", t: "Зберіть медіакіт і надішліть перше посилання за 14 днів пробного періоду." },
};

export const MEDIA_T: Record<'ru' | 'en' | 'tr' | 'uk', ModuleText> = { ru, en, tr, uk };
