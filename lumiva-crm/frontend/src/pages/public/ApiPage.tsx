import { useTranslation } from 'react-i18next';
import { PublicPageLayout } from './PublicPageLayout';

export default function ApiPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'ru').slice(0, 2) as 'ru' | 'en' | 'tr' | 'uk';
  const text =
    lang === 'en'
      ? {
          heroTitle: 'API that scales with your revenue model',
          heroBody:
            'Lumiva API is designed for operational growth: launch integrations quickly, adapt process logic without platform rebuilds, and keep analytics consistent while channels and teams expand.',
          heroTags: ['Fast launch', 'Flexible process changes', 'Scale-ready architecture'],
          topStats: [
            { value: 'REST', label: 'API with access tokens' },
            { value: 'Webhooks', label: 'incoming and outgoing' },
            { value: 'Zapier · Make · n8n', label: 'no-code connection' },
          ],
          pillars: [
            {
              title: 'Rapid go-live model',
              text: 'Integrations are launched in short business-focused sprints: source mapping, test payloads and controlled release.',
            },
            {
              title: 'Flexible adaptation',
              text: 'When your sales process evolves, mapping and event logic are adjusted without expensive reimplementation.',
            },
            {
              title: 'Secure production layer',
              text: 'Isolated tenant model, controlled access and verified callbacks support stable enterprise-grade operation.',
            },
          ],
          kpiTitle: 'Key API facts',
          kpiCards: [
            { label: 'Authentication', value: 'X-Api-Token', note: 'token per integration, revocable any time' },
            { label: 'Lead intake', value: 'POST', note: '/v1/public/inbound-lead from any site or bot' },
            { label: 'Objects', value: '5+', note: 'leads, products, bookings, custom objects, company info' },
            { label: 'Rate limit', value: '20 req/s', note: 'protects the API from overload' },
          ],
          speedTitle: 'Operational capabilities comparison',
          speedMetrics: [
            { label: 'Integration launch speed', lumiva: 88, typical: 52 },
            { label: 'Process change flexibility', lumiva: 91, typical: 47 },
            { label: 'Operational observability', lumiva: 86, typical: 49 },
            { label: 'Scale readiness', lumiva: 90, typical: 55 },
          ],
          trendTitle: 'Integration maturity over first 6 weeks',
          trendHint: 'Share of stable and fully observable integration flow (%)',
          trendLegendLumiva: 'Lumiva API',
          trendLegendTypical: 'Typical CRM',
          ppHint: '`pp` = percentage points difference between Lumiva and typical CRM approach.',
          trendData: [
            { period: 'Week 1 - Pilot start', lumiva: 38, typical: 18 },
            { period: 'Week 2 - First automation', lumiva: 55, typical: 29 },
            { period: 'Week 3 - Team adoption', lumiva: 71, typical: 38 },
            { period: 'Week 4 - Cross-channel sync', lumiva: 82, typical: 46 },
            { period: 'Week 5 - SLA stabilization', lumiva: 89, typical: 52 },
            { period: 'Week 6 - Scale-ready mode', lumiva: 93, typical: 57 },
          ],
          journeyTitle: 'Implementation journey',
          stepLabel: 'Phase',
          journeySteps: [
            'Audit of sources, statuses and responsibility model',
            'Mapping fields and event logic for key workflows',
            'Test data stream and controlled pilot launch',
            'Production rollout with monitoring and support',
          ],
          compareTitle: 'Lumiva vs typical CRM approach',
          compareMetricLabel: 'Metric',
          compareLumivaLabel: 'Lumiva API',
          compareTypicalLabel: 'Typical CRM',
          compareRows: [
            {
              metric: 'Time to first working integration',
              lumiva: 'Short iterative launch',
              typical: 'Long technical setup cycle',
            },
            {
              metric: 'Cost of process changes',
              lumiva: 'Low: update rules and mappings',
              typical: 'High: frequent custom rework',
            },
            {
              metric: 'Visibility for managers',
              lumiva: 'Full funnel-level observability',
              typical: 'Partial view with data gaps',
            },
            {
              metric: 'Scale without refactor',
              lumiva: 'Supports multi-channel growth',
              typical: 'Requires architecture rebuild',
            },
          ],
          faqTitle: 'Client FAQ',
          faqItems: [
            {
              q: 'Do we need a large internal dev team?',
              a: 'No. We can provide a practical integration path with clear milestones, payload examples, and rollout support.',
            },
            {
              q: 'Can we connect only one channel first?',
              a: 'Yes. Many projects start from one critical channel and then expand step-by-step to other sources.',
            },
            {
              q: 'How do you handle data security?',
              a: 'We use isolated tenant access model, verified callbacks, and controlled permissions for integration operations.',
            },
            {
              q: 'What if our sales process changes next quarter?',
              a: 'API logic is configurable. We adjust mapping and event chains without breaking your whole CRM setup.',
            },
          ],
        }
      : lang === 'tr'
        ? {
            heroTitle: 'Gelir modelinizle birlikte büyüyen API',
            heroBody:
              'Lumiva API, entegrasyonları hızlı yayına almak, süreçleri kesinti olmadan güncellemek ve kanal büyümesini mimariyi bozmadan yönetmek için tasarlanmıştır. Lead toplama, yönlendirme, durum kontrolü, faturalama olayları ve analitik sürekliliği tek modelde ilerler.',
            heroTags: ['Hızlı canlıya geçiş', 'Esnek süreç uyumu', 'Ölçeklenebilir mimari'],
            topStats: [
              { value: 'REST', label: 'erişim anahtarlı API' },
              { value: 'Webhook', label: 'gelen ve giden' },
              { value: 'Zapier · Make · n8n', label: 'kodsuz bağlantı' },
            ],
            pillars: [
              {
                title: 'Hızlı devreye alma modeli',
                text: 'Entegrasyonlar kısa sprintlerle yayına alınır: kaynak eşleştirme, test payload ve kontrollü geçiş.',
              },
              {
                title: 'Esnek uyarlama',
                text: 'Süreç değiştikçe entegrasyon kuralları yeniden yazım ihtiyacı olmadan güncellenebilir.',
              },
              {
                title: 'Güvenli üretim katmanı',
                text: 'Tenant izolasyonu, kontrollü erişim ve doğrulanan callback akışı ile kurumsal güvence sağlanır.',
              },
            ],
            kpiTitle: 'API hakkında temel bilgiler',
            kpiCards: [
              { label: 'Kimlik doğrulama', value: 'X-Api-Token', note: 'entegrasyon başına anahtar, istediğiniz an iptal edilebilir' },
              { label: 'Lead alımı', value: 'POST', note: 'herhangi bir site veya bottan /v1/public/inbound-lead' },
              { label: 'Nesneler', value: '5+', note: 'lead, ürün, rezervasyon, özel nesneler, şirket bilgisi' },
              { label: 'İstek sınırı', value: '20 istek/sn', note: 'API\'yi aşırı yükten korur' },
            ],
            speedTitle: 'Operasyonel kabiliyet karşılaştırması',
            speedMetrics: [
              { label: 'Entegrasyon devreye alma hızı', lumiva: 88, typical: 52 },
              { label: 'Süreç değişikliğine uyum', lumiva: 91, typical: 47 },
              { label: 'Operasyon görünürlüğü', lumiva: 86, typical: 49 },
              { label: 'Ölçeklenebilirlik hazırlığı', lumiva: 90, typical: 55 },
            ],
            trendTitle: 'İlk 6 haftada entegrasyon olgunluğu',
            trendHint: 'Stabil ve tam izlenen entegrasyon akışının payı (%)',
            trendLegendLumiva: 'Lumiva API',
            trendLegendTypical: 'Tipik CRM',
            ppHint: '`pp` = Lumiva ile tipik CRM yaklaşımı arasındaki yüzde puan farkı.',
            trendData: [
              { period: 'Hafta 1 - Pilot başlangıç', lumiva: 38, typical: 18 },
              { period: 'Hafta 2 - İlk otomasyon', lumiva: 55, typical: 29 },
              { period: 'Hafta 3 - Ekip adaptasyonu', lumiva: 71, typical: 38 },
              { period: 'Hafta 4 - Kanal senkronu', lumiva: 82, typical: 46 },
              { period: 'Hafta 5 - SLA stabilizasyonu', lumiva: 89, typical: 52 },
              { period: 'Hafta 6 - Ölçek hazır mod', lumiva: 93, typical: 57 },
            ],
            journeyTitle: 'Kurulum yolculuğu',
            stepLabel: 'Faz',
            journeySteps: [
              'Kaynaklar, durumlar ve sorumluluk modelinin analizi',
              'Alan eşleştirme ve olay kurgusunun netleştirilmesi',
              'Test veri akışı ve kontrollü pilot yayın',
              'Canlı geçiş, izleme ve destek',
            ],
            compareTitle: 'Lumiva ve tipik CRM yaklaşımı',
            compareMetricLabel: 'Metrik',
            compareLumivaLabel: 'Lumiva API',
            compareTypicalLabel: 'Tipik CRM',
            compareRows: [
              {
                metric: 'İlk çalışan entegrasyona ulaşma süresi',
                lumiva: 'Kısa iteratif kurulum',
                typical: 'Uzun teknik hazırlık döngüsü',
              },
              {
                metric: 'Süreç değişikliği maliyeti',
                lumiva: 'Düşük: kural ve mapping güncellemesi',
                typical: 'Yüksek: sık custom geliştirme',
              },
              {
                metric: 'Yönetim görünürlüğü',
                lumiva: 'Huni bazlı net görünürlük',
                typical: 'Parçalı veri ve eksik görünüm',
              },
              {
                metric: 'Refactor olmadan ölçek',
                lumiva: 'Çok kanallı büyümeyi destekler',
                typical: 'Mimariyi tekrar kurma ihtiyacı',
              },
            ],
            faqTitle: 'Müşteri soruları',
            faqItems: [
              {
                q: 'Büyük bir yazılım ekibi gerekli mi?',
                a: 'Hayır. Net kilometre taşları, test payloadları ve yayın desteği ile süreç yönetilebilir ilerler.',
              },
              {
                q: 'Önce tek kanal ile başlayabilir miyiz?',
                a: 'Evet. Çoğu müşteri önce kritik bir kanal ile başlar, ardından diğer kaynaklara genişler.',
              },
              {
                q: 'Veri güvenliği nasıl sağlanıyor?',
                a: 'Tenant izolasyonu, doğrulanan callback yapısı ve kontrollü erişim modeli ile güvenlik sağlanır.',
              },
              {
                q: 'Satış sürecimiz değişirse ne olur?',
                a: 'API akışı esnektir. Mapping ve event zinciri tüm yapıyı bozmadan güncellenebilir.',
              },
            ],
          }
        : lang === 'uk'
          ? {
            heroTitle: 'API, який масштабується разом із вашим бізнесом',
            heroBody:
              'API Lumiva допомагає швидко запускати інтеграції, змінювати бізнес-процеси без зупинки роботи та масштабувати канали без перебудови CRM. Ми орієнтуємося на практику: прийом лідів, маршрутизацію, контроль етапів, білінг-події та цілісну аналітику.',
            heroTags: ['Швидкий запуск', 'Гнучка адаптація процесів', 'Масштаб без перебудови'],
            topStats: [
              { value: 'REST', label: 'API з токенами доступу' },
              { value: 'Webhooks', label: 'вхідні та вихідні' },
              { value: 'Zapier · Make · n8n', label: 'no-code підключення' },
            ],
            pillars: [
              { title: 'Модель швидкого запуску', text: 'Інтеграції запускаються короткими етапами: мапінг джерел, тест payload і акуратний реліз.' },
              { title: 'Гнучке налаштування під процес', text: 'Коли ваш процес змінюється, API-логіку можна адаптувати без повного переїзду та дорогих доробок.' },
              { title: 'Безпечний production-контур', text: 'Ізольована tenant-модель, контроль доступу та верифікація callback-подій забезпечують стабільність.' },
            ],
            kpiTitle: 'Головне про API',
            kpiCards: [
              { label: 'Автентифікація', value: 'X-Api-Token', note: 'окремий токен на інтеграцію, відкликається будь-коли' },
              { label: 'Прийом лідів', value: 'POST', note: '/v1/public/inbound-lead з будь-якого сайту чи бота' },
              { label: "Об'єкти", value: '5+', note: "ліди, товари, бронювання, користувацькі об'єкти, дані компанії" },
              { label: 'Ліміт запитів', value: '20 запит/с', note: 'захищає API від перевантаження' },
            ],
            speedTitle: 'Порівняння операційних можливостей',
            speedMetrics: [
              { label: 'Швидкість запуску інтеграцій', lumiva: 88, typical: 52 },
              { label: 'Гнучкість при зміні процесу', lumiva: 91, typical: 47 },
              { label: 'Спостережуваність операцій', lumiva: 86, typical: 49 },
              { label: 'Готовність до масштабування', lumiva: 90, typical: 55 },
            ],
            trendTitle: 'Зрілість інтеграцій у перші 6 тижнів',
            trendHint: 'Частка стабільного та повністю спостережуваного інтеграційного потоку (%)',
            trendLegendLumiva: 'Lumiva API',
            trendLegendTypical: 'Типова CRM',
            ppHint: '`pp` = різниця у процентних пунктах між Lumiva та типовим підходом CRM.',
            trendData: [
              { period: 'Тиждень 1 - Старт пілоту', lumiva: 38, typical: 18 },
              { period: 'Тиждень 2 - Перша автоматизація', lumiva: 55, typical: 29 },
              { period: 'Тиждень 3 - Адаптація команди', lumiva: 71, typical: 38 },
              { period: 'Тиждень 4 - Наскрізна синхронізація', lumiva: 82, typical: 46 },
              { period: 'Тиждень 5 - Стабілізація SLA', lumiva: 89, typical: 52 },
              { period: 'Тиждень 6 - Режим масштабування', lumiva: 93, typical: 57 },
            ],
            journeyTitle: 'Шлях впровадження',
            stepLabel: 'Етап',
            journeySteps: [
              'Аудит джерел, статусів і моделі відповідальності',
              'Узгодження полів і подієвої логіки для ключових воронок',
              'Тестовий потік даних і пілотний запуск',
              'Промисловий реліз із моніторингом і підтримкою',
            ],
            compareTitle: 'Lumiva та типовий підхід CRM',
            compareMetricLabel: 'Метрика',
            compareLumivaLabel: 'Lumiva API',
            compareTypicalLabel: 'Типова CRM',
            compareRows: [
              { metric: 'Строк до першої робочої інтеграції', lumiva: 'Короткий ітеративний запуск', typical: 'Довгий технічний цикл' },
              { metric: 'Вартість змін процесу', lumiva: 'Низька: коригування правил і mapping', typical: 'Висока: часті custom-доробки' },
              { metric: 'Прозорість для керівника', lumiva: 'Наскрізна спостережуваність по воронці', typical: 'Фрагментовані дані та прогалини' },
              { metric: 'Масштаб без перебудови', lumiva: 'Підтримує зростання каналів і команд', typical: 'Потрібна архітектурна переробка' },
            ],
            faqTitle: 'Часті питання клієнтів',
            faqItems: [
              { q: 'Чи потрібна сильна внутрішня команда розробки?', a: 'Не обов\'язково. Ми вибудовуємо зрозумілий шлях впровадження з етапами, тестами та супроводом запуску.' },
              { q: 'Чи можна почати з одного каналу, а потім розширюватися?', a: 'Так. Зазвичай стартуємо з критичного каналу й поступово підключаємо інші джерела.' },
              { q: 'Як забезпечується безпека даних?', a: 'Використовується ізольована tenant-модель, перевірка callback-подій і контрольований доступ до операцій.' },
              { q: 'Що як зміниться наша воронка продажів?', a: 'API-модель адаптується: коригуємо mapping і ланцюжки подій без руйнування всієї конфігурації CRM.' },
            ],
          }
        : {
            heroTitle: 'API, который масштабируется вместе с вашим бизнесом',
            heroBody:
              'API Lumiva помогает быстро запускать интеграции, менять бизнес-процессы без остановки работы и масштабировать каналы без пересборки CRM. Мы ориентируемся на практику: прием лидов, маршрутизацию, контроль этапов, биллинг-события и цельную аналитику.',
            heroTags: ['Быстрый запуск', 'Гибкая адаптация процессов', 'Масштаб без пересборки'],
            topStats: [
              { value: 'REST', label: 'API с токенами доступа' },
              { value: 'Webhooks', label: 'входящие и исходящие' },
              { value: 'Zapier · Make · n8n', label: 'no-code подключение' },
            ],
            pillars: [
              {
                title: 'Модель быстрого запуска',
                text: 'Интеграции запускаются короткими этапами: картирование источников, тест payload и аккуратный релиз.',
              },
              {
                title: 'Гибкая настройка под процесс',
                text: 'Когда ваш процесс меняется, API-логику можно адаптировать без полного переезда и дорогих доработок.',
              },
              {
                title: 'Безопасный production-контур',
                text: 'Изолированная tenant-модель, контроль доступа и верификация callback-событий обеспечивают стабильность.',
              },
            ],
            kpiTitle: 'Ключевое об API',
            kpiCards: [
              { label: 'Аутентификация', value: 'X-Api-Token', note: 'отдельный токен на интеграцию, отзывается в любой момент' },
              { label: 'Приём лидов', value: 'POST', note: '/v1/public/inbound-lead с любого сайта или бота' },
              { label: 'Объекты', value: '5+', note: 'лиды, товары, бронирования, пользовательские объекты, данные компании' },
              { label: 'Лимит запросов', value: '20 запр/с', note: 'защищает API от перегрузки' },
            ],
            speedTitle: 'Сравнение операционных возможностей',
            speedMetrics: [
              { label: 'Скорость запуска интеграций', lumiva: 88, typical: 52 },
              { label: 'Гибкость при изменении процесса', lumiva: 91, typical: 47 },
              { label: 'Наблюдаемость операций', lumiva: 86, typical: 49 },
              { label: 'Готовность к масштабированию', lumiva: 90, typical: 55 },
            ],
            trendTitle: 'Зрелость интеграций в первые 6 недель',
            trendHint: 'Доля стабильного и полностью наблюдаемого интеграционного потока (%)',
            trendLegendLumiva: 'Lumiva API',
            trendLegendTypical: 'Типичная CRM',
            ppHint: '`pp` = разница в процентных пунктах между Lumiva и типичным подходом CRM.',
            trendData: [
              { period: 'Неделя 1 - Старт пилота', lumiva: 38, typical: 18 },
              { period: 'Неделя 2 - Первая автоматизация', lumiva: 55, typical: 29 },
              { period: 'Неделя 3 - Адаптация команды', lumiva: 71, typical: 38 },
              { period: 'Неделя 4 - Сквозная синхронизация', lumiva: 82, typical: 46 },
              { period: 'Неделя 5 - Стабилизация SLA', lumiva: 89, typical: 52 },
              { period: 'Неделя 6 - Режим масштабирования', lumiva: 93, typical: 57 },
            ],
            journeyTitle: 'Путь внедрения',
            stepLabel: 'Этап',
            journeySteps: [
              'Аудит источников, статусов и модели ответственности',
              'Согласование полей и событийной логики для ключевых воронок',
              'Тестовый поток данных и пилотный запуск',
              'Промышленный релиз с мониторингом и поддержкой',
            ],
            compareTitle: 'Lumiva и типичный подход CRM',
            compareMetricLabel: 'Метрика',
            compareLumivaLabel: 'Lumiva API',
            compareTypicalLabel: 'Типичная CRM',
            compareRows: [
              {
                metric: 'Срок до первой рабочей интеграции',
                lumiva: 'Короткий итеративный запуск',
                typical: 'Долгий технический цикл',
              },
              {
                metric: 'Стоимость изменений процесса',
                lumiva: 'Низкая: корректировка правил и mapping',
                typical: 'Высокая: частые custom-доработки',
              },
              {
                metric: 'Прозрачность для руководителя',
                lumiva: 'Сквозная наблюдаемость по воронке',
                typical: 'Фрагментированные данные и пробелы',
              },
              {
                metric: 'Масштаб без пересборки',
                lumiva: 'Поддерживает рост каналов и команд',
                typical: 'Нужна архитектурная переделка',
              },
            ],
            faqTitle: 'Частые вопросы клиентов',
            faqItems: [
              {
                q: 'Нужна ли сильная внутренняя команда разработки?',
                a: 'Не обязательно. Мы выстраиваем понятный путь внедрения с этапами, тестами и сопровождением запуска.',
              },
              {
                q: 'Можно начать с одного канала, а потом расширяться?',
                a: 'Да. Обычно стартуем с критичного канала и постепенно подключаем остальные источники.',
              },
              {
                q: 'Как обеспечивается безопасность данных?',
                a: 'Используется изолированная tenant-модель, проверка callback-событий и контролируемый доступ к операциям.',
              },
              {
                q: 'Что если изменится наша воронка продаж?',
                a: 'API-модель адаптируется: корректируем mapping и цепочки событий без разрушения всей конфигурации CRM.',
              },
            ],
          };

  return (
    <PublicPageLayout
      pageKey="api"
      title={t('publicPages.api.title')}
      subtitle={t('publicPages.api.subtitle')}
    >
      <div className="space-y-4">
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-6 shadow-[0_24px_70px_rgba(15,23,42,0.28)] sm:p-8">
            <div className="max-w-4xl">
              <h2 className="text-2xl font-semibold tracking-tight text-[#222222] sm:text-3xl">{text.heroTitle}</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-200 sm:text-base">{text.heroBody}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {text.heroTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-100"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <div className="mt-5">
                <a
                  href="/api-integration/docs"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                >
                  {lang === 'en' ? 'Open the API reference →' : lang === 'tr' ? 'API başvuru belgesini aç →' : lang === 'uk' ? 'Відкрити довідник API →' : 'Открыть справочник API →'}
                </a>
              </div>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {text.topStats.map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-white/80 bg-white p-4">
                  <div className="text-2xl font-bold text-slate-900">{stat.value}</div>
                  <div className="mt-1 text-xs text-slate-600">{stat.label}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-3">
            {text.pillars.map((card) => (
              <article key={card.title} className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-base font-semibold text-slate-900">{card.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">{card.text}</p>
              </article>
            ))}
          </section>

          <section className="grid gap-4">
            <article className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">{text.kpiTitle}</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {text.kpiCards.map((kpi) => (
                  <div key={kpi.label} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      {kpi.label}
                    </div>
                    <div className="mt-2 text-xl font-bold text-indigo-700">{kpi.value}</div>
                    <div className="mt-1 text-xs text-slate-600">{kpi.note}</div>
                  </div>
                ))}
              </div>
            </article>

          </section>


          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">{text.journeyTitle}</h3>
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {text.journeySteps.map((step, idx) => (
                <div key={step} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    {text.stepLabel} {idx + 1}
                  </div>
                  <div className="mt-1 text-sm text-slate-700">{step}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">{text.compareTitle}</h3>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr>
                    <th className="border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                      {text.compareMetricLabel}
                    </th>
                    <th className="border border-slate-200 bg-indigo-50 px-3 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-indigo-700">
                      {text.compareLumivaLabel}
                    </th>
                    <th className="border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                      {text.compareTypicalLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {text.compareRows.map((row) => (
                    <tr key={row.metric}>
                      <td className="border border-slate-200 px-3 py-2 text-slate-700">{row.metric}</td>
                      <td className="border border-slate-200 bg-indigo-50/60 px-3 py-2 text-slate-800">{row.lumiva}</td>
                      <td className="border border-slate-200 px-3 py-2 text-slate-600">{row.typical}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">{text.faqTitle}</h3>
            <div className="mt-3 space-y-3">
              {text.faqItems.map((item) => (
                <article key={item.q} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h4 className="text-sm font-semibold text-slate-900">{item.q}</h4>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700">{item.a}</p>
                </article>
              ))}
            </div>
          </section>
      </div>
    </PublicPageLayout>
  );
}
