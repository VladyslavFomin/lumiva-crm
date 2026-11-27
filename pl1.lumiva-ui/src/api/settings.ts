import { apiClient, getApiErrorMessage } from "./client";

export interface PlatformSettings {
  telegramBotToken: string | null;
  telegramChatId: string | null;
  googleOauthClientId: string | null;
  googleOauthClientSecret: string | null;
  metaOauthAppId: string | null;
  metaOauthAppSecret: string | null;
  vkOauthClientId: string | null;
  vkOauthClientSecret: string | null;
  stripeSecretKey: string | null;
  stripePublishableKey: string | null;
  stripeWebhookSecret: string | null;
  stripePriceStandard: string | null;
  stripePriceProfessional: string | null;
  stripePriceEnterprise: string | null;
  stripePriceUltimate: string | null;
  iyzicoApiKey: string | null;
  iyzicoSecretKey: string | null;
  iyzicoSandbox: boolean;
  yookassaShopId: string | null;
  yookassaSecretKey: string | null;
  intlBillingProvider?: "stripe" | "paddle" | "wayforpay" | "mono";
  monoToken?: string | null;
  monoCurrency?: "UAH" | "EUR";
  paddleApiKey?: string | null;
  paddleClientToken?: string | null;
  paddleWebhookSecret?: string | null;
  paddleSandbox?: boolean;
  wayforpayMerchantAccount?: string | null;
  wayforpaySecretKey?: string | null;
  wayforpayMerchantDomain?: string | null;
  billingPlans: BillingPlanContent[] | null;
  openAiApiKey: string | null;
  openAiBaseUrl: string | null;
  openAiModel: string | null;
  openAiImageModel: string | null;
  aiPriceInputPerMtokUsd: string | null;
  aiPriceOutputPerMtokUsd: string | null;
  seoAiModel?: string | null;
  seoAiPriceInputPerMtokUsd?: string | null;
  seoAiPriceOutputPerMtokUsd?: string | null;
  aiImageCostCents: number | null;
  aiEmployeeSlotEur?: number | null;
  stripePriceAiCredits: string | null;
  stripePriceStoragePack: string | null;
  aiCreditsPackAmountCents: number | null;
  storagePackBytes: string | null;
  /** OAuth-приложения платформы для CRM-интеграций (Slack, Teams, …) */
  integrationOAuthApps: Record<
    string,
    { clientId?: string | null; clientSecret?: string | null }
  > | null;
}

export interface BillingPlanContent {
  code: "standard" | "professional" | "enterprise" | "ultimate";
  title: string;
  price: string;
  subtitle: string;
  description: string;
  features: string[];
  highlighted?: boolean;
  monthlyAmounts?: { eur?: number; rub?: number; try?: number };
  i18n?: {
    en?: {
      subtitle?: string;
      description?: string;
      features?: string[];
    };
    tr?: {
      subtitle?: string;
      description?: string;
      features?: string[];
    };
  };
}

export interface BillingHealth {
  configured: boolean;
  missing: string[];
  prices: Array<{
    code: string;
    configured: boolean;
    validFormat: boolean;
    value: string;
  }>;
  hasPublishableKey: boolean;
  hasPlanContent: boolean;
  updatedAt: string | null;
}

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  try {
    const res = await apiClient.get<PlatformSettings>(`/platform/settings`);
    return res.data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export async function updatePlatformSettings(
  payload: Partial<PlatformSettings>,
): Promise<PlatformSettings> {
  try {
    const res = await apiClient.patch<PlatformSettings>(`/platform/settings`, payload);
    return res.data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export async function sendTelegramTest(message?: string): Promise<{ ok: boolean }> {
  try {
    const res = await apiClient.post<{ ok: boolean }>(
      `/platform/settings/telegram-test`,
      message ? { message } : undefined,
    );
    return res.data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export async function sendStripeTest(): Promise<{ ok: boolean }> {
  try {
    const res = await apiClient.post<{ ok: boolean }>(`/platform/settings/stripe-test`);
    return res.data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export async function fetchBillingHealth(): Promise<BillingHealth> {
  try {
    const res = await apiClient.get<BillingHealth>(`/platform/settings/billing-health`);
    return res.data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export interface BillingOverviewTenantRow {
  id: string;
  name: string;
  clientKey: string;
  plan: string;
  status: string;
  activeUntil: string | null;
  telephonyAddonEnabled: boolean;
  lastPaymentFailedAt: string | null;
  expired: boolean;
  expiringSoon: boolean;
}

export interface BillingOverview {
  stripeConfigured: boolean;
  revenue: {
    last30d: { count: number; byCurrency: Array<{ currency: string; amount: number }> };
    last90d: { count: number; byCurrency: Array<{ currency: string; amount: number }> };
  } | null;
  tenants: BillingOverviewTenantRow[];
  summary: {
    totalPayingTenants: number;
    expiredCount: number;
    expiringSoonCount: number;
    telephonySubscribers: number;
    recentPaymentFailures: number;
  };
}

export async function fetchBillingOverview(): Promise<BillingOverview> {
  try {
    const res = await apiClient.get<BillingOverview>(`/platform/billing/overview`);
    return res.data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}
