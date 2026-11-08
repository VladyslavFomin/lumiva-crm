# SMM: как открыть сети для всех клиентов (проверки платформ)

Составлено 2026-11-08. Статус каналов CRM на эту дату:

| Сеть | Кому доступно сейчас | Что открывает всем |
|---|---|---|
| Telegram | всем | — (клиент подключает своего бота) |
| LinkedIn (личный профиль) | всем | — |
| LinkedIn (страница компании) | никому | LinkedIn Community Management API (шаг 4) |
| Instagram / Facebook | вероятно, только роли приложения | Meta: подтверждение компании + App Review (шаги 1–2) |
| Threads | только Threads Testers; в CRM — только Enterprise | Meta: подтверждение компании + App Review Threads (шаг 3) |
| Canva | только наша команда Canva; в CRM — только Enterprise | Ревью Canva (шаг 5) |
| YouTube | видео загружаются приватными | Проверка Google (шаг 6) |
| VK | убран 2026-11-08 | — (нужно юрлицо РФ + Госуслуги) |
| TikTok | убран 2026-11-08 | — |

Когда сеть пройдёт проверку, в CRM снимаем ограничение «только Enterprise» (`SMM_ENTERPRISE_ONLY` в
`backend/src/tenants/plan-entitlements.ts`) — это делаю я, после вашего сообщения.

---

## 1. Meta: подтверждение компании (Business Verification) — делается один раз для IG, FB и Threads

Без него Meta не выдаст «расширенный доступ» (Advanced access) ни одному праву.

1. business.facebook.com → **Настройки компании** (Business settings) → **Центр безопасности** (Security Center) → **Подтверждение компании** → **Начать**.
2. Данные: юридическое название (точно как в документах), адрес, телефон, сайт `lumiva.agency`.
3. Документ, где видно название и адрес компании: регистрационный документ / налоговое свидетельство / выписка + счёт за коммунальные услуги или банковская выписка на компанию.
4. Подтверждение связи: код на email на домене компании (лучше `@lumiva.agency`), звонок или SMS, либо DNS-запись/мета-тег на домене.
5. Срок — обычно 1–5 рабочих дней.

**Важно:** оба приложения («LUMIVA SMM ADMIN» и «LUMIVA CRM Threads») должны быть привязаны к этой же компании (Настройки приложения → Основное → Business portfolio).

## 2. Meta App Review для Instagram и Facebook — приложение «LUMIVA SMM ADMIN» (1436879564678281)

### 2.1 Сначала проверьте, нужно ли вообще
developers.facebook.com → LUMIVA SMM ADMIN → **Проверка приложения → Разрешения и функции**. Если у прав ниже стоит
**Advanced access** — уже всё открыто, переходите к шагу 3. Если **Standard access** — клиенты подключиться не смогут.

### 2.2 Права, которые просим

| Право | Зачем CRM (текст для поля «How will your app use this permission») |
|---|---|
| `pages_show_list` | Show the user the list of Facebook Pages they manage so they can choose which Page to connect to the CRM content planner. |
| `pages_read_engagement` | Read Page posts' basic engagement (likes, comments, shares) to show post performance in the CRM analytics tab. |
| `pages_manage_posts` | Publish posts (text, images, video) that the user created and approved in the CRM content planner to their own Facebook Page, at the time they scheduled. |
| `instagram_basic` | Read the connected Instagram professional account's username and profile picture to display it as a publishing channel. |
| `instagram_content_publish` | Publish posts, carousels, Reels and Stories that the user created and approved in the CRM content planner to their own Instagram professional account. |
| `instagram_manage_insights` | Read reach, impressions and engagement of the posts published from the CRM to show them in the analytics tab. |
| `business_management` | List the Pages and Instagram accounts owned by the user's business portfolio so they can be connected. |

Рекламные права (`ads_read`, `ads_management`, `read_insights`) — это модуль Meta Ads; если их ещё нет в Advanced, подаём тем же заходом с текстом: *Read the user's ad account performance (spend, impressions, clicks, conversions) to show it in the CRM marketing dashboard.*

### 2.3 Что ещё требует форма
- **Privacy Policy URL**: `https://crm.lumiva.agency/privacy`; **Terms**: `https://crm.lumiva.agency/terms`.
- **Data deletion**: инструкция или callback URL (могу сделать callback — скажите).
- **Иконка 1024×1024**, категория «Business and pages».
- **Тестовый доступ для проверяющего**: логин/пароль тестового аккаунта CRM (создам отдельную демо-компанию) — в поле «Instructions».
- **Видео по каждому праву** (скринкаст 1–3 мин, без звука можно, с подписями на английском):
  1. Вход в CRM → Маркетинг → SMM → Каналы → «Подключить Meta» → окно Facebook с запросом прав → выбор страницы/IG.
  2. Каналы: появились страница и Instagram (это `pages_show_list`, `instagram_basic`, `business_management`).
  3. Новый пост → текст + картинка → «Одобрить» → «Опубликовать сейчас» → пост на странице Facebook и в Instagram (`pages_manage_posts`, `instagram_content_publish`).
  4. Вкладка «Аналитика» с охватом/реакциями поста (`pages_read_engagement`, `instagram_manage_insights`).
- Интерфейс CRM на видео лучше переключить на английский.

Срок проверки — обычно 3–10 дней; при отказе Meta пишет, какое право и почему — пришлите мне текст.

## 3. Meta App Review для Threads — приложение «LUMIVA CRM Threads» (Threads App ID 1785578845990980)

**До подачи (делаю я):** настоящие обработчики Uninstall и Delete callback вместо `/privacy` — Meta проверяет, что они отвечают.

Права:

| Право | Текст |
|---|---|
| `threads_basic` | Read the user's Threads username and profile picture to show the connected account as a publishing channel. |
| `threads_content_publish` | Publish text, image and carousel posts that the user created and approved in the CRM content planner to their own Threads profile. |
| `threads_manage_insights` | Read views, likes, replies and reposts of posts published from the CRM to show them in the analytics tab. |

Видео — как в 2.3, только с Threads. Нужен подтверждённый бизнес (шаг 1).

## 4. LinkedIn: страницы компаний (Community Management API)

Сейчас клиенты публикуют от личного профиля — это работает у всех. Чтобы публиковать от **страницы компании**:

1. linkedin.com/developers → приложение LUMIVA CRM → **Products** → **Community Management API** → Request access.
2. Анкета: юрлицо, сайт, описание использования (*Our CRM lets businesses plan, approve and publish posts to their LinkedIn Company Pages and see post statistics*), приватность.
3. LinkedIn даёт сначала **Development tier** (до 12 месяцев, ограниченные лимиты), затем — заявка на **Standard tier** со скринкастом.
4. После одобрения скажите мне — включу в CRM (`LINKEDIN_ORG_ENABLED=1`) и проверю на вашей странице.

## 5. Canva — приложение «Lumiva CRM» (Public)

1. Canva Developer Portal → Lumiva CRM → раздел **Release**:
   - **Сведения о списке** (Listing): название, короткое и полное описание, иконка, скриншоты CRM с кнопками «Из Canva» / «Открыть в Canva».
   - **Security information**: как храним токены (на сервере, зашифрованный канал, только для подключившей компании, удаляются при отключении).
   - **Указания по проверке**: тестовый логин в CRM + шаги: Маркетинг → SMM → Каналы → Canva → Подключить; новый пост → «Из Canva»; «Открыть в Canva» → Готово → картинка в посте.
2. **Submit for review**. Срок — до нескольких недель.
3. Автозаполнение брендовых шаблонов работает только у клиентов на Canva Enterprise — это не мешает проверке.

## 6. YouTube (Google)

1. Google Cloud Console (проект с OAuth-клиентом из pl1) → **APIs & Services → OAuth consent screen**: тип External, статус **In production**.
2. Scope `youtube.upload` — «чувствительный»: **Prepare for verification** → обоснование + видео (подключение YouTube в CRM → загрузка Shorts из поста).
3. Подтверждение домена `crm.lumiva.agency` в Google Search Console.
4. До проверки: предупреждение «Google не проверил приложение», лимит 100 пользователей, видео — приватные.
5. Квота YouTube Data API по умолчанию ≈ 6 загрузок в день на весь проект — при росте подать заявку на увеличение квоты.

---

## Порядок, который я рекомендую

1. Meta: подтверждение компании (открывает сразу три сети).
2. Проверить Advanced access у «LUMIVA SMM ADMIN»; если нет — App Review (IG/FB).
3. Я делаю callbacks Threads → App Review Threads.
4. Canva review (идёт параллельно, от Meta не зависит).
5. LinkedIn Community Management и YouTube — по спросу клиентов.
