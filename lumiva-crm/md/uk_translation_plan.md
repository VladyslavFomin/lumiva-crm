# Украинский язык (uk) — трекер перевода

Начато 2026-11-23 (повод — проверка mono для токенизации: сайт оплаты — crm.lumiva.agency).

## Как устроено
- `frontend/src/i18n.ts`: язык `uk`, файл `locales/uk/translation.json`, запасная цепочка `uk → ru`
  (непереведённые ключи показываются по-русски).
- Язык при загрузке: `?lang=uk` в адресе (запоминается) → сохранённый выбор → украинский для браузеров с `uk` → русский.
  Ссылка для проверяющих: https://crm.lumiva.agency/?lang=uk
- Тексты в коде (`{ ru, en, tr }` / `lang === 'en' ? … : lang === 'tr' ? … : ru`) — добавляется ветка `uk`;
  без неё страница показывает русский (код везде откатывается на `ru`, падений нет).
- Реквизиты продавца для uk — `config/legalEntity.ts` («ФОП … (Україна)»).
- В uk-версии не упоминаются российские сервисы (Яндекс Директ, VK Реклама, ЮKassa, 1С) — сами интеграции в продукте остаются.

## Сделано (этап 1 — внешняя оболочка)
- JSON `locales/uk`: `lang`, `landing` (главная, форма демо), `publicPages`: nav, common, footer, pricingLegal, terms, privacy,
  refund, about, contact, faq, security, compare, features, solutions, blog, development, scenarios, api.
- Код: PublicHeader (переключатель UK), PublicFooter, LandingPage (вход/регистрация, +380, транслит і/ї/є/ґ),
  PricingPage (тарифы, сравнение, FAQ, калькулятор, ИИ и модули), contactText/ContactPage, aboutText/AboutPage.
- Заодно исправлены устаревшие условия во всех языках: автопродление (оферта 5.1–5.3, 10.2; возвраты 1, 3; FAQ),
  режим «только просмотр» после триала/отсрочки, токен карты в политике конфиденциальности, «до −20%» → «−15%», «+€5» → «+€5–7».

## Сделано (этап 1б — все публичные страницы, задеплоено 2026-11-23 07:31)
- Features (+featuresVisuals), Integrations (uk-каталог без Яндекса/VK/1С/ЮKassa: `connectorsFor`/`connectorDesc`),
  Solutions, Scenarios, Development, Api, ApiDocs, Changelog (в uk без ЮKassa/Bitrix24/amoCRM).
- Все 14 страниц решений (`*SolutionText.ts` uk-блок, локали uk-UA), solutionExtras, MarketingPage (каналы/валюты uk).
- Блог: подписи/рубрики/даты uk; статей на uk в pl2 нет → статьи на **английском** (fallback в blogApi), пока pl2 не переведёт.
- Гостевые страницы: precheckin, hotelPay, hotelFeedback, hotelLoyalty, guestCare, media-kit, contentPlan — тексты + кнопка UK
  в переключателе; гость из UA → uk по умолчанию.
- Пример в ApiDocs: «Стандартный номер / RUB» → «Standard room / EUR» во всех языках.
- Проверено Playwright `?lang=uk` на 14 страницах: 0 строк с ы/э/ё/ъ.

## Осталось
- [ ] BillingPage (/billing), PaymentResultPage — относятся к кабинету, переводим вместе с этапом 2
- [ ] Перевод статей блога на uk в pl2 (auto-translate ловил 429)

Внутри CRM (этап 2):
- [ ] `crm.*` в locales/uk (≈1.1 МБ), `aiOffice`, `pdfViewer`
- [ ] Переключатели языка внутри CRM (MainLayout, AccountPreferencesTab) — добавить UK
- [ ] Бэкенд: письма (mail.service), названия позиций прайса (`price-catalog.ts` title.uk), уведомления, uiLanguage компании `uk`
