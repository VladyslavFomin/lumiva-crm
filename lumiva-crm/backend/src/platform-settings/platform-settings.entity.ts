import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('platform_settings')
export class PlatformSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text', nullable: true })
  telegramBotToken: string | null;

  @Column({ type: 'text', nullable: true })
  telegramChatId: string | null;

  @Column({ type: 'text', nullable: true })
  googleOauthClientId: string | null;

  @Column({ type: 'text', nullable: true })
  googleOauthClientSecret: string | null;

  @Column({ type: 'text', nullable: true })
  metaOauthAppId: string | null;

  @Column({ type: 'text', nullable: true })
  metaOauthAppSecret: string | null;

  @Column({ type: 'text', nullable: true })
  vkOauthClientId: string | null;

  @Column({ type: 'text', nullable: true })
  vkOauthClientSecret: string | null;

  @Column({ type: 'text', nullable: true })
  stripeSecretKey: string | null;

  @Column({ type: 'text', nullable: true })
  stripePublishableKey: string | null;

  @Column({ type: 'text', nullable: true })
  stripeWebhookSecret: string | null;

  @Column({ type: 'text', nullable: true })
  stripePriceStandard: string | null;

  @Column({ type: 'text', nullable: true })
  stripePriceProfessional: string | null;

  @Column({ type: 'text', nullable: true })
  stripePriceEnterprise: string | null;

  @Column({ type: 'text', nullable: true })
  stripePriceUltimate: string | null;

  @Column({ type: 'jsonb', nullable: true })
  billingPlans: unknown[] | null;

  /** Платформенные (не per-tenant!) реквизиты iyzico — для оплаты тарифа турецкими тенантами */
  @Column({ name: 'iyzico_api_key', type: 'text', nullable: true })
  iyzicoApiKey: string | null;

  @Column({ name: 'iyzico_secret_key', type: 'text', nullable: true })
  iyzicoSecretKey: string | null;

  @Column({ name: 'iyzico_sandbox', type: 'boolean', default: true })
  iyzicoSandbox: boolean;

  /** Платформенные реквизиты ЮKassa — для оплаты тарифа российскими тенантами */
  @Column({ name: 'yookassa_shop_id', type: 'text', nullable: true })
  yookassaShopId: string | null;

  @Column({ name: 'yookassa_secret_key', type: 'text', nullable: true })
  yookassaSecretKey: string | null;

  /**
   * Чем платят «международные» тенанты (все, кроме ru→ЮKassa / tr→iyzico и ручных назначений):
   * 'stripe' (как было) или 'paddle' (Merchant of Record, 2026-11-22). Переключение действует
   * на следующий чекаут — тариф у нас разовая предоплата, активных подписок на тариф нет.
   */
  @Column({ type: 'varchar', length: 16, default: 'stripe' })
  intlBillingProvider: 'stripe' | 'paddle' | 'wayforpay' | 'mono';

  /** Paddle Billing: серверный API key (pdl_…), client-side token (для Paddle.js), секрет вебхука */
  @Column({ type: 'text', nullable: true })
  paddleApiKey: string | null;

  @Column({ type: 'text', nullable: true })
  paddleClientToken: string | null;

  @Column({ type: 'text', nullable: true })
  paddleWebhookSecret: string | null;

  @Column({ type: 'boolean', default: true })
  paddleSandbox: boolean;

  /** WayForPay — оплата тарифа украинскими тенантами (UAH). Домен — как зарегистрирован в кабинете мерчанта. */
  @Column({ type: 'text', nullable: true })
  wayforpayMerchantAccount: string | null;

  @Column({ type: 'text', nullable: true })
  wayforpaySecretKey: string | null;

  @Column({ type: 'text', nullable: true })
  wayforpayMerchantDomain: string | null;

  /** plata by mono: X-Token мерчанта (web.monobank.ua; тестовый — api.monobank.ua) и валюта списания */
  @Column({ type: 'text', nullable: true })
  monoToken: string | null;

  @Column({ type: 'varchar', length: 3, default: 'UAH' })
  monoCurrency: 'UAH' | 'EUR';

  /** OpenAI-compatible API key (platform-wide; не отдавать в CRM UI) */
  @Column({ type: 'text', nullable: true })
  openAiApiKey: string | null;

  /** База URL, например https://api.openai.com/v1 */
  @Column({ type: 'text', nullable: true })
  openAiBaseUrl: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  openAiModel: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  openAiImageModel: string | null;

  /** USD за 1M input tokens (строка для decimal) */
  @Column({ type: 'varchar', length: 32, nullable: true })
  aiPriceInputPerMtokUsd: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  aiPriceOutputPerMtokUsd: string | null;

  /** Отдельная модель для ИИ-SEO-ассистента (еженедельный отчёт); пусто — общая openAiModel. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  seoAiModel: string | null;

  /** Цены этой модели, USD за 1M токенов; пусто — общие aiPrice*. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  seoAiPriceInputPerMtokUsd: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  seoAiPriceOutputPerMtokUsd: string | null;

  /** Фикс. списание в центах за одно изображение (внутренняя «стоимость») */
  @Column({ type: 'int', nullable: true })
  aiImageCostCents: number | null;

  /** Цена доп. места ИИ-сотрудника, € в месяц (null — 60 €). */
  @Column({ type: 'int', nullable: true })
  aiEmployeeSlotEur: number | null;

  @Column({ type: 'text', nullable: true })
  stripePriceAiCredits: string | null;

  @Column({ type: 'text', nullable: true })
  stripePriceStoragePack: string | null;

  /** Recurring monthly Stripe Price для добавка "IP-телефония" (+€14/мес). Если не задан —
   * checkout собирается на лету через price_data (см. BillingService.createAiAddonCheckoutSession). */
  @Column({ type: 'text', nullable: true })
  stripePriceTelephonyAddon: string | null;

  /** Сколько центов AI-кредитов начислять за одну покупку (если нет metadata в Stripe) */
  @Column({ type: 'int', nullable: true })
  aiCreditsPackAmountCents: number | null;

  /** +байт к storage_extra при покупке пакета хранилища */
  @Column({ type: 'bigint', nullable: true })
  storagePackBytes: string | null;

  /**
   * OAuth-приложения платформы для CRM-интеграций (клиентский id/secret).
   * Ключи — как в каталоге: slack, ms_teams, … Значения: { clientId, clientSecret }.
   */
  @Column({ type: 'jsonb', nullable: true, name: 'integration_oauth_apps' })
  integrationOAuthApps: Record<
    string,
    { clientId?: string | null; clientSecret?: string | null }
  > | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
