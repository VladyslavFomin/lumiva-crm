// src/tenants/tenant.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../users/user.entity';
import { Site } from '../sites/site.entity';
import { Lead } from '../leads/lead.entity';
import { ApiToken } from '../api-tokens/api-token.entity';

@Entity('tenants')
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  clientKey: string;

  @Column()
  name: string;

  /**
   * Статус тенанта:
   *  - active    → клиент имеет доступ к системе
   *  - blocked   → клиент НЕ должен иметь доступ
   *  - suspended → временная заморозка
   */
  @Column({ type: 'varchar', default: 'active' })
  status: string;

  /**
   * Тарифный план
   */
  @Column({ type: 'varchar', default: 'basic' })
  plan: string;

  /**
   * Логотип (URL)
   */
  @Column({ type: 'varchar', length: 512, nullable: true })
  logoUrl: string | null;

  /**
   * Язык интерфейса
   */
  @Column({ type: 'varchar', length: 16, nullable: true, default: 'ru' })
  uiLanguage: string | null;

  /**
   * Основная валюта тенанта — лиды/проекты могут быть в разных валютах (currency задаётся
   * per-lead/per-project), а сводные суммы (выручка/потенциал компании и т.п.) конвертируются
   * в эту валюту по курсу (см. CurrencyRatesService), а не просто складываются вперемешку.
   */
  @Column({ type: 'varchar', length: 8, nullable: true, default: 'EUR' })
  primaryCurrency: string | null;

  /** Часовой пояс компании (IANA). null — по языку интерфейса (см. company-time.ts). */
  @Column({ type: 'varchar', length: 64, nullable: true })
  timezone: string | null;

  /** Рабочие часы компании { days: 7 × { on, from, to } } (Пн…Вс). null — Пн–Пт 09:00–18:00. */
  @Column({ type: 'jsonb', nullable: true })
  workingHours: { days: Array<{ on: boolean; from: string; to: string }> } | null;

  /** Первый день недели в календарях: 0 — вс … 6 — сб. null — понедельник. */
  @Column({ type: 'smallint', nullable: true })
  weekStart: number | null;

  /** Формат дат (DD.MM.YYYY, DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD). null — по языку интерфейса. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  dateFormat: string | null;

  /**
   * API включён/выключен
   */
  @Column({ type: 'boolean', default: true })
  apiEnabled: boolean;

  /**
   * До какой даты активен тенант (null = бессрочно)
   */
  @Column({ type: 'timestamptz', nullable: true })
  activeUntil: Date | null;

  /**
   * Отображаемое имя владельца компании в платформе
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  ownerName: string | null;

  /**
   * Основной email владельца
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  ownerEmail: string | null;

  /**
   * Внутренние заметки по тенанту (видны только в админ-панели)
   */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /**
   * Реквизиты компании (ИНН/VKN, банковские реквизиты и т.п.) — используются в документах
   * («Мои документы») как {ORG_TAX}, вводятся один раз в настройках компании.
   * Устарело: заменено структурированным списком legalRequisites ниже — оставлено как fallback
   * для тенантов, заполнивших это поле до появления структурированного списка.
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  documentRequisites: string | null;

  /**
   * Структурированный список реквизитов компании ({ id, type, value }[], см.
   * src/common/legal-requisites.ts) — заменяет documentRequisites: тип выбирается из
   * сгруппированного по направлению (СНГ/Турция/Европа/Общие) каталога, значения без текста
   * не попадают в {ORG_TAX}. При непустом значении имеет приоритет над documentRequisites.
   */
  @Column({ type: 'jsonb', nullable: true })
  legalRequisites: { id: string; type: string; value: string }[] | null;

  /**
   * Ответственный по умолчанию для документов («Мои документы», ключ {MANAGER}) —
   * подставляется, если пользователь, выпускающий документ, не указан отдельно.
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  documentManagerName: string | null;

  /**
   * Включенные модули для тенента (JSON объект: { "chat": true, "marketing": false, ... })
   */
  @Column({ type: 'jsonb', nullable: true })
  enabledModules: Record<string, boolean> | null;

  /**
   * Включенные компоненты интерфейса для тенента
   */
  @Column({ type: 'jsonb', nullable: true })
  enabledComponents: Record<string, boolean> | null;

  /** Структура CRM (Настройки → «Структура CRM»): блоки карточек лида/проекта/сделки, бюджет проектов. */
  @Column({ type: 'jsonb', nullable: true })
  crmLayout: Record<string, any> | null;

  /** Правила обязательности (Настройки → «Настройка CRM» → Правила): причина проигрыша, сумма/контакт при выигрыше. */
  @Column({ name: 'crm_rules', type: 'jsonb', nullable: true })
  crmRules: Record<string, any> | null;

  /** Приём новых лидов (Настройки → «Настройка CRM» → Лид → Приём лидов): статус и ответственный по источнику. */
  @Column({ type: 'jsonb', nullable: true })
  leadIntake: Record<string, any> | null;

  /** Счётчики очереди «по кругу» для правил приёма лидов { [источник]: n }. Меняется атомарным UPDATE. */
  @Column({ type: 'jsonb', nullable: true, select: false })
  leadIntakeTurns: Record<string, number> | null;

  /** Использовано хранилища компании (байты) */
  @Column({ name: 'storage_used_bytes', type: 'bigint', default: '0' })
  storageUsedBytes: string;

  /** Докупленный объём (байты), сверх базового по тарифу */
  @Column({ name: 'storage_extra_bytes', type: 'bigint', default: '0' })
  storageExtraBytes: string;

  /** Период учёта AI (YYYY-MM); при смене месяца сбрасывается spent из пакета */
  @Column({ name: 'ai_period_ym', type: 'varchar', length: 7, nullable: true })
  aiPeriodYm: string | null;

  /** Потрачено из месячного включённого пула (центы USD-эквивалента) */
  @Column({ name: 'ai_spent_included_cents', type: 'int', default: 0 })
  aiSpentIncludedCents: number;

  /** Предоплаченные AI-кредиты (центы), пополняются отдельным продуктом */
  @Column({ name: 'ai_prepaid_cents', type: 'int', default: 0 })
  aiPrepaidCents: number;

  /**
   * Месячный включённый лимит в центах; 0 = брать из тарифа платформы
   */
  @Column({ name: 'ai_monthly_included_cents', type: 'int', default: 0 })
  aiMonthlyIncludedCents: number;

  /** API-бюджет ИИ из позиций подписки (цена ИИ / наценку), центы в месяц — пишет только billing-sync.ts. */
  @Column({ name: 'ai_items_budget_cents', type: 'int', default: 0 })
  aiItemsBudgetCents: number;

  /**
   * Шаблон письма CRM с плейсхолдерами {{contentHtml}}, {{contentText}}, {{headline}}, {{tenantName}}.
   * Если null — используется встроенная обёртка в стиле транзакционных писем Lumiva.
   */
  @Column({ name: 'ai_wrapper_email_template_id', type: 'uuid', nullable: true })
  aiWrapperEmailTemplateId: string | null;

  @Column({ type: 'text', nullable: true })
  lastBillingSessionId: string | null;

  /** Идемпотентность Stripe Checkout для докупки AI / хранилища */
  @Column({ type: 'text', nullable: true })
  stripeAuxLastSessionId: string | null;

  /** Постоянный Stripe Customer id — для чекаута и Customer Portal (способы оплаты) */
  @Column({ type: 'text', nullable: true })
  stripeCustomerId: string | null;

  /**
   * Провайдер оплаты тарифа, зафиксированный один раз при первом чекауте (по uiLanguage:
   * ru→yookassa, tr→iyzico, иначе→stripe; уже платившие через Stripe — принудительно stripe)
   * и переиспользуемый дальше независимо от последующей смены uiLanguage. Можно переопределить
   * вручную из pl1. null — ещё не резолвился (тенант ни разу не доходил до чекаута).
   */
  @Column({ name: 'payment_provider', type: 'varchar', length: 16, nullable: true })
  paymentProvider: 'stripe' | 'yookassa' | 'iyzico' | 'paddle' | 'wayforpay' | 'mono' | null;

  /** Доп. места пользователей сверх тарифа (tenants/user-seats.ts): сколько, до какого числа, последний платёж */
  @Column({ name: 'user_extra_seats', type: 'int', default: 0 })
  userExtraSeats: number;

  @Column({ name: 'user_seats_until', type: 'timestamptz', nullable: true })
  userSeatsUntil: Date | null;

  @Column({ name: 'user_seats_last_payment', type: 'varchar', length: 200, nullable: true })
  userSeatsLastPayment: string | null;

  /** Телефония предоплатой (mono / WayForPay / Paddle): действует до этой даты. Stripe-подписка — telephonyAddonEnabled. */
  @Column({ name: 'telephony_until', type: 'timestamptz', nullable: true })
  telephonyUntil: Date | null;

  /** Paddle customer id (ctm_…) — для портала покупателя (карта, счета, отмена телефонии) */
  @Column({ type: 'text', nullable: true })
  paddleCustomerId: string | null;

  /**
   * IP-телефония — платный добавок поверх любого тарифа (не входит ни в один план по умолчанию,
   * поэтому НЕ участвует в plan-entitlements/COMPONENT_MIN_PLAN — тот механизм считает "не задано
   * явно" как "разрешено по тарифу", что здесь означало бы бесплатный доступ). Включается либо
   * вручную из pl1, либо автоматически вебхуком Stripe при успешной оплате чек-аута
   * `telephony_addon`.
   */
  @Column({ type: 'boolean', default: false })
  telephonyAddonEnabled: boolean;

  /** Set once the new-tenant setup wizard is completed or explicitly skipped. Null = still pending
   * (backfilled to createdAt for tenants that predate the wizard — see migration Onboarding1781500000000). */
  @Column({ type: 'timestamptz', nullable: true })
  onboardingCompletedAt: Date | null;

  /**
   * Дата окончания 14-дневного бесплатного Enterprise-триала (ставится при self-service
   * регистрации). Null = тенант никогда не был на триале (создан из pl1 напрямую) либо уже
   * реально оплатил тариф (billing.service.ts сбрасывает это поле при успешной оплате).
   * `tenant-trial.scheduler.ts` использует его вместе с `activeUntil`, чтобы после истечения
   * триала жёстко перевести неоплативший тенант на `free_locked`.
   */
  @Column({ name: 'trial_ends_at', type: 'timestamptz', nullable: true })
  trialEndsAt: Date | null;

  /** Set once the "load example data" wizard step has run — makes seeding idempotent. */
  @Column({ type: 'timestamptz', nullable: true })
  sampleDataSeededAt: Date | null;

  /** Last Stripe `invoice.payment_failed` for this tenant's telephony addon subscription — the
   * main plan is prepaid one-time Checkout, not a Stripe Subscription, so it never raises this. */
  @Column({ type: 'timestamptz', nullable: true })
  lastPaymentFailedAt: Date | null;

  /**
   * Когда тенанту в последний раз отправлялось уведомление "доступ приостановлен, оплата
   * просрочена" (email + in-app) — см. `tenant-access-expiry.scheduler.ts`. Null = ещё не
   * отправлялось с момента последнего продления. `TenantPlanActivationService` сбрасывает
   * поле в null при каждой реальной оплате, чтобы следующее истечение снова уведомило.
   */
  @Column({ name: 'access_expired_notified_at', type: 'timestamptz', nullable: true })
  accessExpiredNotifiedAt: Date | null;

  /**
   * Кастомный домен клиента (например crm.clientcompany.com), настраивается только из pl1
   * по запросу клиента — самообслуживания нет. Реальная выдача сертификата и создание
   * nginx-vhost'а выполняются вручную скриптом `provision-tenant-domain.sh`, который по
   * завершении переводит статус в active/failed через отдельные platform-эндпоинты.
   */
  @Column({ name: 'custom_domain', type: 'varchar', length: 255, nullable: true, unique: true })
  customDomain: string | null;

  /** none — не настроен, pending — записан в pl1, ждёт ручного провижининга, active — vhost и
   * сертификат выпущены и подтверждены, failed — провижининг упал (см. customDomainError). */
  @Column({ name: 'custom_domain_status', type: 'varchar', length: 16, default: 'none' })
  customDomainStatus: 'none' | 'pending' | 'active' | 'failed';

  /** Причина последней неудачи провижининга (для отображения в pl1), null если не failed. */
  @Column({ name: 'custom_domain_error', type: 'text', nullable: true })
  customDomainError: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  // ===== Связи =====

  @OneToMany(() => ApiToken, (token) => token.tenant)
  apiTokens: ApiToken[];

  @OneToMany(() => User, (user) => user.tenant)
  users: User[];

  @OneToMany(() => Site, (site) => site.tenant)
  sites: Site[];

  @OneToMany(() => Lead, (lead) => lead.tenant)
  leads: Lead[];
}
