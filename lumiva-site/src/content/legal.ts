import type { Lang } from '../i18n'

export interface LegalSection {
  title: string
  paragraphs?: string[]
  bullets?: string[]
}

interface LegalPageCopy {
  title: string
  description: string
  updated: string
  intro: string
  sections: LegalSection[]
}

interface LegalLanguageCopy {
  operator: string
  email: string
  phone: string
  location: string
  privacy: LegalPageCopy
  terms: LegalPageCopy
  cookies: LegalPageCopy
}

export const LEGAL_COPY: Record<Lang, LegalLanguageCopy> = {
  en: {
    operator: 'Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket',
    email: 'hello@lumiva.agency',
    phone: '+90 507 578 20 39',
    location: 'Antalya, Türkiye',
    privacy: {
      title: 'Privacy Policy',
      description: 'How Lumiva Agency collects, uses, stores and protects personal data on lumiva.agency.',
      updated: 'Last updated: November 3, 2026',
      intro: 'This policy explains what personal data is processed through lumiva.agency, why it is used, which service providers may receive it and how to contact us about your rights.',
      sections: [
        {
          title: '1. Operator and scope',
          paragraphs: [
            'This policy applies to visitors and people who contact Lumiva Agency through lumiva.agency, its forms or the website chat. The operator is presented as Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket. The legal entity that provides a particular service is identified in the relevant individual agreement.',
            'Website: https://lumiva.agency. Location: Antalya, Türkiye. Privacy contact: hello@lumiva.agency.',
          ],
        },
        {
          title: '2. Data we process and purposes',
          paragraphs: ['Depending on how you use the site, we may process:'],
          bullets: [
            'Information you submit in forms, such as your name, email, phone number, company, team size, budget and project message, to respond to requests and discuss or provide services.',
            'Messages and contact details sent through the website chat, to communicate with you and handle your inquiry.',
            'Technical and usage data, such as IP address, browser and device information, visited pages, referrer, timestamps and UTM campaign parameters, for site operation, security, attribution and, where you consent, analytics.',
          ],
        },
        {
          title: '3. Legal grounds',
          paragraphs: [
            'We use contact information to respond to your request and take steps you ask us to take before entering into an agreement. We process data where necessary to perform an agreement, comply with applicable legal obligations, protect the site and our rights, or for another lawful basis available under the law that applies to you.',
            'Optional analytics are activated only after you give consent. You can refuse or withdraw that consent using Cookie settings.',
          ],
        },
        {
          title: '4. Cookies and analytics',
          paragraphs: [
            'The site stores your cookie choice in browser local storage under lumiva_cookie_consent_v2. Strictly necessary site functions may use browser storage. Google Analytics 4 (measurement ID G-PY7330Q8X2) and Yandex.Metrika (counter 109183320, including Webvisor and clickmap features) are not loaded until you accept optional analytics.',
            'If you refuse, these analytics tools are not loaded. You can change your choice at any time using Cookie settings in the site footer. See the Cookie Policy for more details.',
          ],
        },
        {
          title: '5. Service providers, storage and transfers',
          paragraphs: [
            'Website forms are sent to pl2.lumiva.agency for handling. The website chat is provided through crm.lumiva.agency. We also use website hosting and backup services, Google Analytics and Yandex.Metrika when you consent. The operator communicates that its servers and daily backups are located in the European Union.',
            'These providers process data to deliver their services and may process it in countries where they or their infrastructure operate. Where required by applicable law, appropriate safeguards are used for international transfers. Provider privacy notices may explain their own processing in more detail.',
          ],
        },
        {
          title: '6. Retention',
          paragraphs: [
            'We keep inquiry data for as long as needed to respond and manage the inquiry, and afterward for any period required by an agreement, applicable law or the establishment or defence of legal claims. Server security logs are generally retained for up to 12 months.',
            'Analytics retention is configured for up to 26 months in Google Analytics and up to 12 months in Yandex.Metrika. Your cookie choice remains in browser storage until you clear it or change the choice.',
          ],
        },
        {
          title: '7. Your rights and security',
          paragraphs: [
            'Depending on the law applicable to you, you may have rights to access, correct, erase or restrict the use of your personal data, object to certain processing, request a portable copy, withdraw consent, or complain to a supervisory authority. To make a request, email hello@lumiva.agency. We may ask for information needed to verify and respond to your request.',
            'We use reasonable organizational and technical safeguards, including access controls and protected connections. No method of internet transmission or storage can be guaranteed to be completely secure.',
          ],
        },
        {
          title: '8. Updates and contact',
          paragraphs: [
            'We may update this policy when the site, services, providers or applicable requirements change. The latest version will be posted at https://lumiva.agency/privacy-policy.',
            'Privacy requests: hello@lumiva.agency · +90 507 578 20 39 · Antalya, Türkiye.',
          ],
        },
      ],
    },
    terms: {
      title: 'Terms of Service',
      description: 'Terms for using lumiva.agency and contacting Lumiva Agency about its services.',
      updated: 'Last updated: November 3, 2026',
      intro: 'These terms apply to your use of lumiva.agency. They do not replace a separate service agreement, which governs the specific work and commercial terms agreed with a client.',
      sections: [
        {
          title: '1. Who we are',
          paragraphs: [
            'The website is operated under the Lumiva Agency name, presented as Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket. The legal entity responsible for a specific engagement is the entity named in the applicable individual agreement.',
            'For questions about these terms, contact hello@lumiva.agency.',
          ],
        },
        {
          title: '2. Use of the website',
          paragraphs: [
            'You may use the website for lawful purposes. Do not attempt to disrupt, damage, gain unauthorized access to, or misuse the site, its forms or connected services.',
            'Website content is provided for general information. A page or estimate does not by itself create a service contract or guarantee a particular outcome.',
          ],
        },
        {
          title: '3. Services and individual agreements',
          paragraphs: [
            'Lumiva Agency may provide marketing, design, development, analytics and related services. The scope, deliverables, schedule, acceptance process, fees, payment schedule, cancellation, refunds, warranties, support and any service-specific obligations are determined by the individual agreement signed or otherwise accepted by the parties.',
            'If an individual agreement conflicts with these website terms, the individual agreement governs that service relationship.',
          ],
        },
        {
          title: '4. Intellectual property',
          paragraphs: [
            'Rights in client materials, work product, source files, third-party components, licences and portfolio use are determined by the applicable individual agreement. Nothing in these website terms transfers ownership of project deliverables.',
            'The website and its content may not be copied or used in a way that infringes applicable intellectual-property rights.',
          ],
        },
        {
          title: '5. Information you submit',
          paragraphs: [
            'You are responsible for ensuring that information you provide through the site is accurate and that you have the right to provide it. Do not submit confidential or sensitive information through a general contact form unless we have agreed on a suitable channel.',
            'Personal data submitted through the site is handled as described in the Privacy Policy.',
          ],
        },
        {
          title: '6. Third-party services and availability',
          paragraphs: [
            'The site may link to or use third-party services. Those services are governed by their own terms and policies. We are not responsible for their content or availability.',
            'We may update, suspend or discontinue website features. The site is provided on an “as available” basis, subject to rights and protections that cannot be excluded under applicable law.',
          ],
        },
        {
          title: '7. Liability and governing law',
          paragraphs: [
            'To the extent permitted by applicable law, these website terms are governed by the laws of the Republic of Türkiye. Disputes relating only to these terms are subject to the competent courts in Antalya, Türkiye, unless mandatory law provides otherwise.',
            'Liability, remedies and dispute resolution for paid services are governed by the relevant individual agreement and mandatory applicable law. Nothing in these terms limits rights or liability that cannot lawfully be limited.',
          ],
        },
        {
          title: '8. Changes and contact',
          paragraphs: [
            'We may revise these terms by publishing an updated version at https://lumiva.agency/terms-of-service. The updated date above indicates the latest revision.',
            'Questions: hello@lumiva.agency · +90 507 578 20 39.',
          ],
        },
      ],
    },
    cookies: {
      title: 'Cookie Policy',
      description: 'What browser storage and analytics technologies lumiva.agency uses and how to control them.',
      updated: 'Last updated: November 3, 2026',
      intro: 'This policy describes cookies and similar browser storage used by lumiva.agency. Optional analytics are off until you actively accept them.',
      sections: [
        {
          title: '1. Cookies and local storage',
          paragraphs: [
            'Cookies are small files stored by a website in your browser. Similar technologies, including local storage, can retain a preference on your device. The site uses local storage to remember your cookie choice.',
          ],
        },
        {
          title: '2. Strictly necessary storage',
          paragraphs: [
            'The key lumiva_cookie_consent_v2 records whether you accepted or refused optional analytics. It is stored in browser local storage, not as a server-side account preference, and remains until you clear or change it. Other storage may be required for a feature you choose to use, such as the website chat.',
          ],
        },
        {
          title: '3. Optional analytics',
          paragraphs: [
            'Only after you select “Accept analytics” does the site load Google Analytics 4 (ID G-PY7330Q8X2) and Yandex.Metrika (counter 109183320). Yandex.Metrika may use Webvisor, clickmap, link tracking and bounce measurement. These services help understand site usage and improve the website.',
            'Google Analytics data is configured for retention of up to 26 months; Yandex.Metrika data is configured for up to 12 months. Google and Yandex may use their own cookies and process technical data under their respective privacy policies.',
          ],
        },
        {
          title: '4. Your choice',
          paragraphs: [
            'Choose “Accept analytics” or “Reject analytics” in the consent notice. Rejecting does not prevent you from using the website. You can change your choice at any time using Cookie settings in the footer. You can also clear site storage or cookies in your browser settings; doing so may cause the consent notice to appear again.',
          ],
        },
        {
          title: '5. Third-party services',
          paragraphs: [
            'Website forms are handled through pl2.lumiva.agency and the chat is provided through crm.lumiva.agency. When analytics consent is given, Google and Yandex also receive data as described above. These providers may apply their own technologies and privacy terms.',
          ],
        },
        {
          title: '6. Contact and updates',
          paragraphs: [
            'We may update this policy when our technologies or practices change. Questions about cookies: hello@lumiva.agency. See also the Privacy Policy at https://lumiva.agency/privacy-policy.',
          ],
        },
      ],
    },
  },
  ru: {
    operator: 'Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket',
    email: 'hello@lumiva.agency',
    phone: '+90 507 578 20 39',
    location: 'Анталья, Турция',
    privacy: {
      title: 'Политика конфиденциальности',
      description: 'Как Lumiva Agency собирает, использует, хранит и защищает персональные данные на lumiva.agency.',
      updated: 'Обновлено: 3 ноября 2026 года',
      intro: 'Политика описывает, какие персональные данные обрабатываются через lumiva.agency, для чего они используются, каким поставщикам услуг могут передаваться и как связаться с нами по вопросам своих прав.',
      sections: [
        {
          title: '1. Оператор и область действия',
          paragraphs: [
            'Политика распространяется на посетителей сайта и лиц, которые обращаются в Lumiva Agency через lumiva.agency, формы сайта или онлайн-чат. Оператор указывается как Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket. Юридическое лицо, оказывающее конкретную услугу, указывается в соответствующем индивидуальном договоре.',
            'Сайт: https://lumiva.agency. Местонахождение: Анталья, Турция. Контакт по вопросам конфиденциальности: hello@lumiva.agency.',
          ],
        },
        {
          title: '2. Какие данные и для чего обрабатываются',
          paragraphs: ['В зависимости от использования сайта мы можем обрабатывать:'],
          bullets: [
            'Сведения из форм: имя, адрес электронной почты, телефон, компания, размер команды, бюджет и описание проекта — чтобы ответить на обращение, обсудить или оказать услуги.',
            'Сообщения и контактные данные, отправленные через онлайн-чат, — для общения и обработки обращения.',
            'Технические данные и сведения об использовании: IP-адрес, браузер и устройство, просмотренные страницы, источник перехода, время посещения и UTM-метки — для работы сайта, безопасности, атрибуции обращений и аналитики при наличии согласия.',
          ],
        },
        {
          title: '3. Правовые основания',
          paragraphs: [
            'Контактные данные используются для ответа на запрос и выполнения действий до заключения договора по вашей просьбе. Данные также обрабатываются, когда это необходимо для исполнения договора, соблюдения применимых требований закона, защиты сайта и наших прав либо на ином законном основании, предусмотренном применимым правом.',
            'Необязательная аналитика включается только после вашего согласия. Отказаться или отозвать согласие можно через настройки cookie.',
          ],
        },
        {
          title: '4. Cookie и аналитика',
          paragraphs: [
            'Сайт сохраняет ваш выбор cookie в локальном хранилище браузера под ключом lumiva_cookie_consent_v2. Для необходимых функций сайта может использоваться браузерное хранилище. Google Analytics 4 (идентификатор G-PY7330Q8X2) и Яндекс.Метрика (счётчик 109183320, включая Webvisor и clickmap) не загружаются до согласия на необязательную аналитику.',
            'При отказе эти инструменты аналитики не загружаются. Изменить выбор можно в любое время через ссылку «Настройки cookie» в подвале сайта. Подробнее — в Политике cookie.',
          ],
        },
        {
          title: '5. Поставщики услуг, хранение и передача',
          paragraphs: [
            'Заявки с сайта передаются на pl2.lumiva.agency для обработки. Онлайн-чат предоставляется через crm.lumiva.agency. Также используются хостинг и резервное копирование сайта, Google Analytics и Яндекс.Метрика при вашем согласии. Оператор сообщает, что серверы и ежедневные резервные копии находятся в Европейском союзе.',
            'Поставщики обрабатывают данные для оказания своих услуг и могут обрабатывать их в странах, где находятся сами поставщики или их инфраструктура. Если этого требует применимое право, для международной передачи применяются соответствующие гарантии. Политики поставщиков могут подробнее описывать их собственную обработку.',
          ],
        },
        {
          title: '6. Сроки хранения',
          paragraphs: [
            'Данные обращения хранятся столько, сколько необходимо для ответа и работы с обращением, а затем — в течение срока, предусмотренного договором, законом или необходимого для предъявления либо защиты правовых требований. Журналы безопасности сервера обычно хранятся до 12 месяцев.',
            'Срок хранения аналитики настроен до 26 месяцев в Google Analytics и до 12 месяцев в Яндекс.Метрике. Выбор cookie остаётся в хранилище браузера, пока вы не очистите его или не измените выбор.',
          ],
        },
        {
          title: '7. Права и безопасность',
          paragraphs: [
            'В зависимости от применимого к вам права вы можете иметь право запросить доступ к данным, их исправление, удаление или ограничение обработки, возразить против определённой обработки, запросить переносимую копию, отозвать согласие или обратиться в надзорный орган. Для запроса напишите на hello@lumiva.agency. Для проверки и ответа на запрос мы можем попросить сведения, необходимые для подтверждения личности.',
            'Мы применяем разумные организационные и технические меры защиты, включая контроль доступа и защищённые соединения. Ни один способ передачи или хранения информации в интернете не гарантирует абсолютную безопасность.',
          ],
        },
        {
          title: '8. Обновления и контакты',
          paragraphs: [
            'Мы можем обновлять Политику при изменении сайта, услуг, поставщиков или применимых требований. Актуальная версия публикуется по адресу https://lumiva.agency/privacy-policy.',
            'Вопросы о персональных данных: hello@lumiva.agency · +90 507 578 20 39 · Анталья, Турция.',
          ],
        },
      ],
    },
    terms: {
      title: 'Условия использования',
      description: 'Условия использования lumiva.agency и обращения в Lumiva Agency по поводу услуг.',
      updated: 'Обновлено: 3 ноября 2026 года',
      intro: 'Эти условия регулируют использование сайта lumiva.agency. Они не заменяют отдельный договор на услуги: конкретные работы и коммерческие условия определяются индивидуальным договором с клиентом.',
      sections: [
        {
          title: '1. О нас',
          paragraphs: [
            'Сайт работает под названием Lumiva Agency; оператор указывается как Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket. Юридическое лицо, ответственное за конкретный заказ, определяется индивидуальным договором.',
            'По вопросам об этих условиях: hello@lumiva.agency.',
          ],
        },
        {
          title: '2. Использование сайта',
          paragraphs: [
            'Используйте сайт только законным образом. Не пытайтесь нарушить работу сайта, повредить его, получить несанкционированный доступ или неправомерно использовать сайт, формы и подключённые сервисы.',
            'Материалы сайта носят общий информационный характер. Информация на странице или оценка проекта сами по себе не создают договор на оказание услуг и не гарантируют конкретный результат.',
          ],
        },
        {
          title: '3. Услуги и индивидуальные договоры',
          paragraphs: [
            'Lumiva Agency может оказывать услуги в области маркетинга, дизайна, разработки, аналитики и смежных направлениях. Объём работ, результаты, сроки, порядок приёмки, стоимость, график оплаты, отмена, возвраты, гарантии, поддержка и иные обязательства определяются индивидуальным договором, заключённым или иным образом принятым сторонами.',
            'Если индивидуальный договор противоречит этим условиям сайта, для соответствующих услуг применяется индивидуальный договор.',
          ],
        },
        {
          title: '4. Интеллектуальная собственность',
          paragraphs: [
            'Права на материалы клиента, результаты работ, исходные файлы, сторонние компоненты, лицензии и использование работ в портфолио определяются индивидуальным договором. Эти условия сайта сами по себе не передают права собственности на результаты проекта.',
            'Запрещается копировать или использовать содержимое сайта с нарушением применимых прав интеллектуальной собственности.',
          ],
        },
        {
          title: '5. Передаваемая информация',
          paragraphs: [
            'Вы отвечаете за точность сведений, передаваемых через сайт, и наличие права их предоставить. Не отправляйте конфиденциальную или чувствительную информацию через общую форму, если мы заранее не согласовали подходящий канал.',
            'Персональные данные, переданные через сайт, обрабатываются согласно Политике конфиденциальности.',
          ],
        },
        {
          title: '6. Сторонние сервисы и доступность',
          paragraphs: [
            'Сайт может содержать ссылки на сторонние ресурсы или использовать сторонние сервисы. Они регулируются собственными условиями и политиками; мы не отвечаем за их содержание или доступность.',
            'Мы можем обновлять, приостанавливать или прекращать работу функций сайта. Сайт предоставляется «по мере доступности» с учётом прав и гарантий, которые нельзя исключить по применимому закону.',
          ],
        },
        {
          title: '7. Ответственность и применимое право',
          paragraphs: [
            'В той мере, в которой это допускает применимое право, к этим условиям сайта применяется право Турецкой Республики. Споры, относящиеся только к этим условиям, рассматриваются компетентными судами Антальи, Турция, если обязательные нормы закона не требуют иного.',
            'Ответственность, способы защиты и разрешение споров по платным услугам определяются соответствующим индивидуальным договором и обязательными нормами применимого права. Ничто в этих условиях не ограничивает права или ответственность, которые нельзя ограничить по закону.',
          ],
        },
        {
          title: '8. Изменения и контакты',
          paragraphs: [
            'Мы можем обновлять условия, публикуя новую редакцию по адресу https://lumiva.agency/terms-of-service. Дата выше указывает на последнюю редакцию.',
            'Вопросы: hello@lumiva.agency · +90 507 578 20 39.',
          ],
        },
      ],
    },
    cookies: {
      title: 'Политика cookie',
      description: 'Какие cookie и технологии хранения использует lumiva.agency и как управлять ими.',
      updated: 'Обновлено: 3 ноября 2026 года',
      intro: 'Политика описывает cookie и аналогичные технологии хранения на lumiva.agency. Необязательная аналитика отключена, пока вы явно не согласитесь на неё.',
      sections: [
        {
          title: '1. Cookie и локальное хранилище',
          paragraphs: [
            'Cookie — небольшие файлы, которые сайт сохраняет в браузере. Аналогичные технологии, включая локальное хранилище, могут сохранять настройки на устройстве. Сайт использует локальное хранилище, чтобы запомнить ваш выбор cookie.',
          ],
        },
        {
          title: '2. Необходимое хранение',
          paragraphs: [
            'Ключ lumiva_cookie_consent_v2 сохраняет ваш выбор: согласие или отказ от необязательной аналитики. Он хранится в локальном хранилище браузера, а не в учётной записи на сервере, и остаётся там, пока вы не очистите хранилище или не измените выбор. Другие данные браузера могут понадобиться для выбранной вами функции, например онлайн-чата.',
          ],
        },
        {
          title: '3. Необязательная аналитика',
          paragraphs: [
            'Только после выбора «Принять аналитику» сайт загружает Google Analytics 4 (ID G-PY7330Q8X2) и Яндекс.Метрику (счётчик 109183320). Яндекс.Метрика может использовать Webvisor, clickmap, отслеживание ссылок и показателя отказов. Эти сервисы помогают понять использование сайта и улучшить его.',
            'Срок хранения данных настроен до 26 месяцев в Google Analytics и до 12 месяцев в Яндекс.Метрике. Google и Яндекс могут использовать собственные cookie и обрабатывать технические данные согласно своим политикам конфиденциальности.',
          ],
        },
        {
          title: '4. Ваш выбор',
          paragraphs: [
            'Выберите «Принять аналитику» или «Отказаться от аналитики» в уведомлении. Отказ не мешает пользоваться сайтом. Изменить выбор можно в любое время через ссылку «Настройки cookie» в подвале сайта. Также можно очистить данные сайта или cookie в настройках браузера; после этого уведомление может появиться снова.',
          ],
        },
        {
          title: '5. Сторонние сервисы',
          paragraphs: [
            'Заявки сайта обрабатываются через pl2.lumiva.agency, а онлайн-чат предоставляется через crm.lumiva.agency. После согласия на аналитику данные также получают Google и Яндекс, как описано выше. Эти поставщики могут применять собственные технологии и условия конфиденциальности.',
          ],
        },
        {
          title: '6. Контакты и обновления',
          paragraphs: [
            'Мы можем обновлять Политику при изменении технологий или практик. Вопросы о cookie: hello@lumiva.agency. Также см. Политику конфиденциальности: https://lumiva.agency/privacy-policy.',
          ],
        },
      ],
    },
  },
  tr: {
    operator: 'Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket',
    email: 'hello@lumiva.agency',
    phone: '+90 507 578 20 39',
    location: 'Antalya, Türkiye',
    privacy: {
      title: 'Gizlilik Politikası',
      description: 'Lumiva Agency’nin lumiva.agency üzerindeki kişisel verileri nasıl topladığını, kullandığını, sakladığını ve koruduğunu açıklar.',
      updated: 'Son güncelleme: 3 Kasım 2026',
      intro: 'Bu politika, lumiva.agency üzerinden hangi kişisel verilerin işlendiğini, neden kullanıldığını, hangi hizmet sağlayıcılarla paylaşılabileceğini ve haklarınız için bize nasıl ulaşabileceğinizi açıklar.',
      sections: [
        {
          title: '1. Veri sorumlusu ve kapsam',
          paragraphs: [
            'Bu politika, site ziyaretçileri ile lumiva.agency, site formları veya çevrimiçi sohbet üzerinden Lumiva Agency ile iletişime geçen kişiler için geçerlidir. İşletme Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket olarak gösterilir. Belirli bir hizmeti sağlayan tüzel kişi ilgili bireysel sözleşmede belirtilir.',
            'Web sitesi: https://lumiva.agency. Konum: Antalya, Türkiye. Gizlilik iletişimi: hello@lumiva.agency.',
          ],
        },
        {
          title: '2. İşlenen veriler ve amaçlar',
          paragraphs: ['Siteyi kullanma şeklinize bağlı olarak şu verileri işleyebiliriz:'],
          bullets: [
            'Formlarda paylaştığınız ad, e-posta, telefon, şirket, ekip büyüklüğü, bütçe ve proje mesajı gibi bilgiler; taleplere yanıt vermek, hizmetleri görüşmek veya sunmak için.',
            'Çevrimiçi sohbet üzerinden gönderdiğiniz mesajlar ve iletişim bilgileri; sizinle iletişim kurmak ve talebinizi ele almak için.',
            'IP adresi, tarayıcı ve cihaz bilgileri, ziyaret edilen sayfalar, yönlendiren kaynak, zaman damgaları ve UTM kampanya parametreleri gibi teknik ve kullanım verileri; sitenin işletilmesi, güvenlik, ilişkilendirme ve onay vermeniz hâlinde analiz için.',
          ],
        },
        {
          title: '3. Hukuki dayanaklar',
          paragraphs: [
            'İletişim bilgileri, talebinizi yanıtlamak ve sözleşme öncesinde istediğiniz işlemleri yapmak için kullanılır. Verileri; sözleşmenin yerine getirilmesi, geçerli yasal yükümlülüklerin karşılanması, sitenin ve haklarımızın korunması veya sizin için geçerli hukukta tanınan başka bir hukuki dayanak gerektiğinde işleyebiliriz.',
            'İsteğe bağlı analiz araçları yalnızca onayınızdan sonra etkinleştirilir. Cookie ayarlarından reddedebilir veya onayınızı geri çekebilirsiniz.',
          ],
        },
        {
          title: '4. Çerezler ve analiz',
          paragraphs: [
            'Site, cookie seçiminizi tarayıcının yerel depolama alanında lumiva_cookie_consent_v2 anahtarıyla saklar. Gerekli site işlevleri tarayıcı depolamasını kullanabilir. Google Analytics 4 (ölçüm kimliği G-PY7330Q8X2) ve Yandex.Metrica (109183320 sayacı; Webvisor ve clickmap özellikleri dâhil) isteğe bağlı analiz onayınız olmadan yüklenmez.',
            'Reddederseniz bu analiz araçları yüklenmez. Seçiminizi site altbilgisindeki “Çerez ayarları” bağlantısından istediğiniz zaman değiştirebilirsiniz. Ayrıntılar için Çerez Politikası’na bakın.',
          ],
        },
        {
          title: '5. Hizmet sağlayıcılar, saklama ve aktarımlar',
          paragraphs: [
            'Site formları işlenmek üzere pl2.lumiva.agency adresine gönderilir. Çevrimiçi sohbet crm.lumiva.agency üzerinden sağlanır. Ayrıca site barındırma ve yedekleme hizmetleri ile onayınız hâlinde Google Analytics ve Yandex.Metrica kullanılır. İşletme, sunucularının ve günlük yedeklerinin Avrupa Birliği’nde bulunduğunu belirtmektedir.',
            'Bu sağlayıcılar verileri hizmetlerini sunmak için işler ve verileri kendilerinin veya altyapılarının bulunduğu ülkelerde işleyebilir. Geçerli hukukun gerektirdiği durumlarda uluslararası aktarımlar için uygun güvenceler kullanılır. Sağlayıcıların gizlilik bildirimleri kendi veri işleme faaliyetlerini daha ayrıntılı açıklayabilir.',
          ],
        },
        {
          title: '6. Saklama süreleri',
          paragraphs: [
            'Talep verileri, yanıt vermek ve talebi yönetmek için gerekli süre boyunca; sonrasında ise sözleşme, geçerli hukuk veya hukuki taleplerin ileri sürülmesi ya da savunulması için gereken süre boyunca saklanır. Sunucu güvenlik kayıtları genellikle 12 aya kadar tutulur.',
            'Analiz verilerinin saklama süresi Google Analytics’te 26 aya, Yandex.Metrica’da 12 aya kadar yapılandırılmıştır. Cookie seçiminiz, siz temizleyene veya değiştirene kadar tarayıcı depolamasında kalır.',
          ],
        },
        {
          title: '7. Haklarınız ve güvenlik',
          paragraphs: [
            'Size uygulanan hukuka bağlı olarak kişisel verilerinize erişme, düzeltme, silme veya işlemeyi kısıtlama; belirli işlemlere itiraz etme; taşınabilir bir kopya isteme; onayı geri çekme veya yetkili denetim makamına şikâyette bulunma haklarına sahip olabilirsiniz. Talep için hello@lumiva.agency adresine yazın. Talebinizi doğrulamak ve yanıtlamak için gerekli bilgileri isteyebiliriz.',
            'Erişim kontrolleri ve güvenli bağlantılar dâhil makul idari ve teknik koruma önlemleri uygularız. İnternet üzerinden hiçbir aktarım veya saklama yöntemi tamamen güvenli olarak garanti edilemez.',
          ],
        },
        {
          title: '8. Güncellemeler ve iletişim',
          paragraphs: [
            'Site, hizmetler, sağlayıcılar veya geçerli gereklilikler değiştiğinde bu politikayı güncelleyebiliriz. Güncel sürüm https://lumiva.agency/privacy-policy adresinde yayımlanır.',
            'Gizlilik talepleri: hello@lumiva.agency · +90 507 578 20 39 · Antalya, Türkiye.',
          ],
        },
      ],
    },
    terms: {
      title: 'Hizmet Şartları',
      description: 'lumiva.agency kullanımı ve Lumiva Agency hizmetleri hakkında iletişim için geçerli şartlar.',
      updated: 'Son güncelleme: 3 Kasım 2026',
      intro: 'Bu şartlar lumiva.agency kullanımını düzenler. Müşteriyle kararlaştırılan iş ve ticari koşulları belirleyen ayrı bir hizmet sözleşmesinin yerine geçmez.',
      sections: [
        {
          title: '1. Hakkımızda',
          paragraphs: [
            'Web sitesi Lumiva Agency adıyla işletilir; işletme Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket olarak gösterilir. Belirli bir hizmet ilişkisinden sorumlu tüzel kişi ilgili bireysel sözleşmede belirtilir.',
            'Bu şartlarla ilgili sorular için hello@lumiva.agency adresinden bize ulaşın.',
          ],
        },
        {
          title: '2. Web sitesinin kullanımı',
          paragraphs: [
            'Siteyi yalnızca hukuka uygun amaçlarla kullanabilirsiniz. Siteyi, formları veya bağlantılı hizmetleri kesintiye uğratmaya, zarar vermeye, yetkisiz erişim sağlamaya veya kötüye kullanmaya çalışmayın.',
            'Site içeriği genel bilgilendirme amacı taşır. Bir sayfa veya tahmin tek başına hizmet sözleşmesi oluşturmaz ve belirli bir sonucu garanti etmez.',
          ],
        },
        {
          title: '3. Hizmetler ve bireysel sözleşmeler',
          paragraphs: [
            'Lumiva Agency pazarlama, tasarım, geliştirme, analiz ve ilgili hizmetleri sunabilir. İş kapsamı, teslimatlar, takvim, kabul süreci, ücretler, ödeme planı, iptal, iadeler, garantiler, destek ve hizmete özgü diğer yükümlülükler tarafların imzaladığı veya başka şekilde kabul ettiği bireysel sözleşmede belirlenir.',
            'Bireysel sözleşme bu web sitesi şartlarıyla çelişirse, ilgili hizmet ilişkisi bakımından bireysel sözleşme geçerlidir.',
          ],
        },
        {
          title: '4. Fikri mülkiyet',
          paragraphs: [
            'Müşteri materyalleri, iş ürünleri, kaynak dosyalar, üçüncü taraf bileşenler, lisanslar ve portföy kullanımıyla ilgili haklar ilgili bireysel sözleşmede belirlenir. Bu web sitesi şartları proje çıktılarının mülkiyetini devretmez.',
            'Site içeriği, geçerli fikri mülkiyet haklarını ihlal edecek şekilde kopyalanamaz veya kullanılamaz.',
          ],
        },
        {
          title: '5. Gönderdiğiniz bilgiler',
          paragraphs: [
            'Site üzerinden sağladığınız bilgilerin doğru olduğundan ve bunları paylaşma hakkınız bulunduğundan siz sorumlusunuz. Uygun bir kanal önceden kararlaştırılmadıkça genel iletişim formuna gizli veya hassas bilgi göndermeyin.',
            'Site üzerinden gönderilen kişisel veriler Gizlilik Politikası’na göre işlenir.',
          ],
        },
        {
          title: '6. Üçüncü taraf hizmetleri ve kullanılabilirlik',
          paragraphs: [
            'Site, üçüncü taraf hizmetlerine bağlantı verebilir veya bu hizmetleri kullanabilir. Bu hizmetler kendi şart ve politikalarına tabidir; içeriklerinden veya kullanılabilirliklerinden sorumlu değiliz.',
            'Site özelliklerini güncelleyebilir, askıya alabilir veya sona erdirebiliriz. Site, geçerli hukuk kapsamında hariç tutulamayacak haklar saklı kalmak üzere “mevcut olduğu şekilde” sunulur.',
          ],
        },
        {
          title: '7. Sorumluluk ve uygulanacak hukuk',
          paragraphs: [
            'Geçerli hukukun izin verdiği ölçüde bu web sitesi şartlarına Türkiye Cumhuriyeti hukuku uygulanır. Zorunlu hukuk aksini gerektirmedikçe, yalnızca bu şartlarla ilgili uyuşmazlıklar Antalya’daki yetkili mahkemelerde görülür.',
            'Ücretli hizmetlere ilişkin sorumluluk, başvuru yolları ve uyuşmazlık çözümü ilgili bireysel sözleşme ve zorunlu geçerli hukuk tarafından belirlenir. Bu şartlar, hukuken sınırlandırılamayacak hak veya sorumlulukları sınırlandırmaz.',
          ],
        },
        {
          title: '8. Değişiklikler ve iletişim',
          paragraphs: [
            'Bu şartları https://lumiva.agency/terms-of-service adresinde güncel sürümü yayımlayarak değiştirebiliriz. Yukarıdaki tarih son güncellemeyi gösterir.',
            'Sorular: hello@lumiva.agency · +90 507 578 20 39.',
          ],
        },
      ],
    },
    cookies: {
      title: 'Çerez Politikası',
      description: 'lumiva.agency tarafından kullanılan tarayıcı depolama ve analiz teknolojileri ve bunların kontrolü.',
      updated: 'Son güncelleme: 3 Kasım 2026',
      intro: 'Bu politika lumiva.agency tarafından kullanılan çerezleri ve benzer tarayıcı depolama teknolojilerini açıklar. İsteğe bağlı analiz, siz açıkça kabul edene kadar kapalıdır.',
      sections: [
        {
          title: '1. Çerezler ve yerel depolama',
          paragraphs: [
            'Çerezler, bir web sitesinin tarayıcınızda sakladığı küçük dosyalardır. Yerel depolama dâhil benzer teknolojiler de cihazınızda tercihleri saklayabilir. Site, çerez seçiminizi hatırlamak için yerel depolama kullanır.',
          ],
        },
        {
          title: '2. Kesinlikle gerekli depolama',
          paragraphs: [
            'lumiva_cookie_consent_v2 anahtarı, isteğe bağlı analizi kabul veya reddettiğinizi kaydeder. Sunucudaki bir hesap tercihinde değil, tarayıcının yerel depolama alanında saklanır ve siz temizleyene veya değiştirene kadar kalır. Çevrimiçi sohbet gibi seçtiğiniz bir özelliğin çalışması için başka tarayıcı depolamaları da gerekebilir.',
          ],
        },
        {
          title: '3. İsteğe bağlı analiz',
          paragraphs: [
            'Site yalnızca “Analizi kabul et” seçeneğini seçmenizden sonra Google Analytics 4’ü (G-PY7330Q8X2 kimliği) ve Yandex.Metrica’yı (109183320 sayacı) yükler. Yandex.Metrica Webvisor, clickmap, bağlantı izleme ve hemen çıkma ölçümü özelliklerini kullanabilir. Bu hizmetler site kullanımını anlamaya ve siteyi geliştirmeye yardımcı olur.',
            'Google Analytics verileri 26 aya, Yandex.Metrica verileri 12 aya kadar saklanacak şekilde yapılandırılmıştır. Google ve Yandex kendi çerezlerini kullanabilir ve teknik verileri kendi gizlilik politikalarına göre işleyebilir.',
          ],
        },
        {
          title: '4. Tercihiniz',
          paragraphs: [
            'Onay bildiriminde “Analizi kabul et” veya “Analizi reddet” seçeneğini kullanın. Reddetmeniz siteyi kullanmanıza engel olmaz. Tercihinizi altbilgideki “Çerez ayarları” bağlantısından istediğiniz zaman değiştirebilirsiniz. Site depolamasını veya çerezleri tarayıcı ayarlarından temizleyebilirsiniz; bu durumda onay bildirimi yeniden görünebilir.',
          ],
        },
        {
          title: '5. Üçüncü taraf hizmetleri',
          paragraphs: [
            'Site formları pl2.lumiva.agency üzerinden işlenir ve çevrimiçi sohbet crm.lumiva.agency üzerinden sağlanır. Analiz onayı verdiğinizde yukarıda açıklanan veriler Google ve Yandex’e de iletilir. Bu sağlayıcılar kendi teknolojilerini ve gizlilik şartlarını uygulayabilir.',
          ],
        },
        {
          title: '6. İletişim ve güncellemeler',
          paragraphs: [
            'Teknolojilerimiz veya uygulamalarımız değiştiğinde bu politikayı güncelleyebiliriz. Çerezlerle ilgili sorular: hello@lumiva.agency. Ayrıca https://lumiva.agency/privacy-policy adresindeki Gizlilik Politikası’na bakın.',
          ],
        },
      ],
    },
  },
  uk: {
    operator: 'Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket',
    email: 'hello@lumiva.agency',
    phone: '+90 507 578 20 39',
    location: 'Анталія, Туреччина',
    privacy: {
      title: 'Політика конфіденційності',
      description: 'Як Lumiva Agency збирає, використовує, зберігає та захищає персональні дані на lumiva.agency.',
      updated: 'Останнє оновлення: 3 листопада 2026 року',
      intro: 'Ця політика пояснює, які персональні дані обробляються через lumiva.agency, навіщо вони використовуються, які постачальники послуг можуть їх отримувати і як зв’язатися з нами щодо ваших прав.',
      sections: [
        {
          title: '1. Оператор і сфера дії',
          paragraphs: [
            'Ця політика стосується відвідувачів і людей, які звертаються до Lumiva Agency через lumiva.agency, його форми або чат на сайті. Оператор зазначається як Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket. Юридична особа, яка надає конкретну послугу, визначається у відповідному індивідуальному договорі.',
            'Сайт: https://lumiva.agency. Місцезнаходження: Анталія, Туреччина. Контакт із питань конфіденційності: hello@lumiva.agency.',
          ],
        },
        {
          title: '2. Які дані ми обробляємо і з якою метою',
          paragraphs: ['Залежно від того, як ви користуєтеся сайтом, ми можемо обробляти:'],
          bullets: [
            'Інформацію, яку ви надсилаєте через форми, — ім’я, email, номер телефону, компанію, розмір команди, бюджет і повідомлення про проєкт, — щоб відповідати на запити, обговорювати або надавати послуги.',
            'Повідомлення та контактні дані, надіслані через чат на сайті, щоб спілкуватися з вами й опрацьовувати ваше звернення.',
            'Технічні дані та дані про використання — IP-адресу, інформацію про браузер і пристрій, переглянуті сторінки, джерело переходу, час і UTM-параметри кампаній — для роботи сайту, безпеки, атрибуції та, за вашої згоди, аналітики.',
          ],
        },
        {
          title: '3. Правові підстави',
          paragraphs: [
            'Ми використовуємо контактну інформацію, щоб відповісти на ваш запит і вжити кроків, про які ви просите до укладення договору. Ми обробляємо дані, коли це необхідно для виконання договору, дотримання чинних правових обов’язків, захисту сайту та наших прав або на іншій законній підставі, передбаченій правом, що застосовується до вас.',
            'Необов’язкова аналітика вмикається лише після вашої згоди. Ви можете відмовитися від неї або відкликати згоду в налаштуваннях cookie.',
          ],
        },
        {
          title: '4. Cookies та аналітика',
          paragraphs: [
            'Сайт зберігає ваш вибір щодо cookie в локальному сховищі браузера під ключем lumiva_cookie_consent_v2. Суворо необхідні функції сайту можуть використовувати сховище браузера. Google Analytics 4 (ідентифікатор G-PY7330Q8X2) і Яндекс.Метрика (лічильник 109183320, включно з функціями Вебвізор і карта кліків) не завантажуються, доки ви не приймете необов’язкову аналітику.',
            'Якщо ви відмовитеся, ці інструменти аналітики не завантажуються. Ви можете будь-коли змінити свій вибір у налаштуваннях cookie у футері сайту. Докладніше — у Політиці cookie.',
          ],
        },
        {
          title: '5. Постачальники послуг, зберігання та передача',
          paragraphs: [
            'Форми сайту надсилаються на pl2.lumiva.agency для обробки. Чат на сайті надається через crm.lumiva.agency. Ми також використовуємо послуги хостингу та резервного копіювання сайту, а за вашої згоди — Google Analytics і Яндекс.Метрику. Оператор повідомляє, що його сервери та щоденні резервні копії розташовані в Європейському Союзі.',
            'Ці постачальники обробляють дані для надання своїх послуг і можуть обробляти їх у країнах, де працюють вони або їхня інфраструктура. Там, де цього вимагає чинне право, для міжнародної передачі застосовуються належні гарантії. Політики конфіденційності постачальників можуть докладніше пояснювати їхню власну обробку.',
          ],
        },
        {
          title: '6. Зберігання',
          paragraphs: [
            'Ми зберігаємо дані звернень стільки, скільки потрібно для відповіді та ведення звернення, а потім — протягом строку, якого вимагає договір, чинне право або встановлення чи захист правових вимог. Журнали безпеки сервера зазвичай зберігаються до 12 місяців.',
            'Строк зберігання аналітики налаштовано до 26 місяців у Google Analytics і до 12 місяців у Яндекс.Метриці. Ваш вибір щодо cookie залишається в сховищі браузера, доки ви його не очистите або не зміните.',
          ],
        },
        {
          title: '7. Ваші права та безпека',
          paragraphs: [
            'Залежно від права, що застосовується до вас, ви можете мати право на доступ до своїх персональних даних, їх виправлення, видалення або обмеження використання, заперечення проти певної обробки, отримання переносної копії, відкликання згоди або скаргу до наглядового органу. Щоб подати запит, напишіть на hello@lumiva.agency. Ми можемо попросити інформацію, потрібну для перевірки запиту й відповіді на нього.',
            'Ми застосовуємо розумні організаційні й технічні заходи захисту, зокрема контроль доступу та захищені з’єднання. Жоден спосіб передачі чи зберігання даних в інтернеті не може гарантувати повної безпеки.',
          ],
        },
        {
          title: '8. Оновлення та контакти',
          paragraphs: [
            'Ми можемо оновлювати цю політику, коли змінюються сайт, послуги, постачальники або чинні вимоги. Остання версія публікується на https://lumiva.agency/uk/privacy-policy.',
            'Запити щодо конфіденційності: hello@lumiva.agency · +90 507 578 20 39 · Анталія, Туреччина.',
          ],
        },
      ],
    },
    terms: {
      title: 'Умови використання',
      description: 'Умови використання lumiva.agency та звернення до Lumiva Agency щодо її послуг.',
      updated: 'Останнє оновлення: 3 листопада 2026 року',
      intro: 'Ці умови застосовуються до використання вами lumiva.agency. Вони не замінюють окремого договору про надання послуг, який регулює конкретну роботу та комерційні умови, погоджені з клієнтом.',
      sections: [
        {
          title: '1. Хто ми',
          paragraphs: [
            'Сайт працює під назвою Lumiva Agency, що зазначається як Lumiva Agency · ООО «Лумива» · Lumiva Anonim Şirket. Юридична особа, відповідальна за конкретну співпрацю, — це особа, зазначена у відповідному індивідуальному договорі.',
            'З питань щодо цих умов звертайтеся на hello@lumiva.agency.',
          ],
        },
        {
          title: '2. Використання сайту',
          paragraphs: [
            'Ви можете використовувати сайт у законних цілях. Не намагайтеся порушити роботу сайту, його форм чи пов’язаних сервісів, пошкодити їх, отримати до них несанкціонований доступ або зловживати ними.',
            'Вміст сайту надається для загального ознайомлення. Сторінка чи оцінка вартості самі по собі не створюють договору про надання послуг і не гарантують певного результату.',
          ],
        },
        {
          title: '3. Послуги та індивідуальні договори',
          paragraphs: [
            'Lumiva Agency може надавати маркетингові, дизайнерські, розробницькі, аналітичні та пов’язані послуги. Обсяг, результати, графік, порядок приймання, вартість, графік оплати, скасування, повернення коштів, гарантії, підтримка та будь-які специфічні для послуги зобов’язання визначаються індивідуальним договором, підписаним або іншим чином прийнятим сторонами.',
            'Якщо індивідуальний договір суперечить цим умовам сайту, відносини щодо відповідної послуги регулює індивідуальний договір.',
          ],
        },
        {
          title: '4. Інтелектуальна власність',
          paragraphs: [
            'Права на матеріали клієнта, результати робіт, вихідні файли, сторонні компоненти, ліцензії та використання в портфоліо визначаються відповідним індивідуальним договором. Ніщо в цих умовах сайту не передає права власності на результати проєкту.',
            'Сайт і його вміст не можна копіювати або використовувати у спосіб, що порушує чинні права інтелектуальної власності.',
          ],
        },
        {
          title: '5. Інформація, яку ви надсилаєте',
          paragraphs: [
            'Ви відповідаєте за те, щоб інформація, яку ви надаєте через сайт, була точною і щоб ви мали право її надавати. Не надсилайте конфіденційну чи чутливу інформацію через загальну контактну форму, якщо ми не домовилися про відповідний канал.',
            'Персональні дані, надіслані через сайт, обробляються так, як описано в Політиці конфіденційності.',
          ],
        },
        {
          title: '6. Сторонні сервіси та доступність',
          paragraphs: [
            'Сайт може містити посилання на сторонні сервіси або використовувати їх. Ці сервіси регулюються власними умовами та політиками. Ми не відповідаємо за їхній вміст чи доступність.',
            'Ми можемо оновлювати, призупиняти або припиняти роботу функцій сайту. Сайт надається за принципом «як доступно» з урахуванням прав і гарантій, які не можуть бути виключені згідно з чинним правом.',
          ],
        },
        {
          title: '7. Відповідальність і застосовне право',
          paragraphs: [
            'У межах, дозволених чинним правом, ці умови сайту регулюються законодавством Турецької Республіки. Спори, що стосуються лише цих умов, розглядаються компетентними судами Анталії, Туреччина, якщо імперативні норми не передбачають іншого.',
            'Відповідальність, засоби правового захисту та вирішення спорів щодо платних послуг регулюються відповідним індивідуальним договором і імперативними нормами чинного права. Ніщо в цих умовах не обмежує прав чи відповідальності, які не можуть бути законно обмежені.',
          ],
        },
        {
          title: '8. Зміни та контакти',
          paragraphs: [
            'Ми можемо переглядати ці умови, публікуючи оновлену версію на https://lumiva.agency/uk/terms-of-service. Дата оновлення вище вказує на останню редакцію.',
            'Запитання: hello@lumiva.agency · +90 507 578 20 39.',
          ],
        },
      ],
    },
    cookies: {
      title: 'Політика cookie',
      description: 'Які технології сховища браузера та аналітики використовує lumiva.agency і як ними керувати.',
      updated: 'Останнє оновлення: 3 листопада 2026 року',
      intro: 'Ця політика описує cookie та подібне сховище браузера, які використовує lumiva.agency. Необов’язкова аналітика вимкнена, доки ви активно її не приймете.',
      sections: [
        {
          title: '1. Cookies і локальне сховище',
          paragraphs: [
            'Cookies — це невеликі файли, які сайт зберігає у вашому браузері. Подібні технології, зокрема локальне сховище, можуть зберігати налаштування на вашому пристрої. Сайт використовує локальне сховище, щоб запам’ятати ваш вибір щодо cookie.',
          ],
        },
        {
          title: '2. Суворо необхідне сховище',
          paragraphs: [
            'Ключ lumiva_cookie_consent_v2 фіксує, чи прийняли ви необов’язкову аналітику, чи відмовилися від неї. Він зберігається в локальному сховищі браузера, а не як налаштування облікового запису на сервері, і залишається, доки ви його не очистите або не зміните. Інше сховище може знадобитися для функції, якою ви вирішили скористатися, наприклад чату на сайті.',
          ],
        },
        {
          title: '3. Необов’язкова аналітика',
          paragraphs: [
            'Лише після того, як ви оберете «Прийняти аналітику», сайт завантажує Google Analytics 4 (ID G-PY7330Q8X2) і Яндекс.Метрику (лічильник 109183320). Яндекс.Метрика може використовувати Вебвізор, карту кліків, відстеження посилань і вимірювання відмов. Ці сервіси допомагають зрозуміти, як використовується сайт, і покращувати його.',
            'Дані Google Analytics налаштовано на зберігання до 26 місяців; дані Яндекс.Метрики — до 12 місяців. Google і Яндекс можуть використовувати власні cookie та обробляти технічні дані відповідно до своїх політик конфіденційності.',
          ],
        },
        {
          title: '4. Ваш вибір',
          paragraphs: [
            'Оберіть «Прийняти аналітику» або «Відхилити аналітику» у повідомленні про згоду. Відмова не заважає користуватися сайтом. Ви можете будь-коли змінити свій вибір у налаштуваннях cookie у футері. Також можна очистити сховище сайту або cookie в налаштуваннях браузера; після цього повідомлення про згоду може з’явитися знову.',
          ],
        },
        {
          title: '5. Сторонні сервіси',
          paragraphs: [
            'Форми сайту обробляються через pl2.lumiva.agency, а чат надається через crm.lumiva.agency. Коли надано згоду на аналітику, Google і Яндекс також отримують дані, як описано вище. Ці постачальники можуть застосовувати власні технології та умови конфіденційності.',
          ],
        },
        {
          title: '6. Контакти та оновлення',
          paragraphs: [
            'Ми можемо оновлювати цю політику, коли змінюються наші технології чи практики. Запитання щодо cookie: hello@lumiva.agency. Див. також Політику конфіденційності на https://lumiva.agency/uk/privacy-policy.',
          ],
        },
      ],
    },
  },
}
