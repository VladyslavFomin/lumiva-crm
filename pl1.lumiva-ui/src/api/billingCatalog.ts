import { apiClient, getApiErrorMessage } from "./client";

/** Прайс платформы по финмодели (backend billing/price-catalog.ts) и подписка компании. */
export type PlanCode = "standard" | "professional" | "enterprise" | "ultimate";
type L = { ru: string; en: string; tr: string };

export interface PriceCatalog {
  yearlyDiscountPct: number;
  trialDays: number;
  trialMaxUsers: number;
  graceDays: number;
  reminderDaysBefore: number;
  aiMarkup: number;
  plans: Record<PlanCode, { monthEur: number; includedUsers: number; extraUserMonthEur: number; includedAiEmployees: number; onRequest?: boolean }>;
  items: Record<string, { key: string; group: string; title: L; unit: string; monthEur: number; yearMonthEur?: number; minMonthEur?: number; includedIn?: string[]; limit?: { unit: string; perQty: number } }>;
  oneOff: Record<string, { key: string; title: L; eur: number; pack?: { unit: string; units: number }; byPlan?: Record<PlanCode, number> }>;
}

export interface PriceCatalogAdmin {
  catalog: PriceCatalog;
  defaults: PriceCatalog;
  overrides: unknown;
  monoAutopay: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface TenantBilling {
  plan: string;
  period: "month" | "year";
  users: number;
  state: "trial" | "active" | "grace" | "read_only" | "blocked";
  activeUntil: string | null;
  trialEndsAt: string | null;
  items: Array<{ id: string; itemKey: string; source: "paid" | "gift"; quantity: number; nextQuantity: number | null; note: string | null }>;
  quote: null | {
    lines: Array<{ key: string; title: string; qty: number; periodEur: number; source: string }>;
    subtotalEur: number; discountPct: number; discountEur: number; totalEur: number; totalMonthEur: number; period: string;
    upgradeHint: { plan: string; monthEur: number; currentMonthEur: number } | null;
  };
  discount: { pct: number; until: string | null; note: string | null };
  customPlanMonthEur: number | null;
  autopay: { enabled: boolean; cardMask: string | null; attempts: number };
  invoices: Array<{ id: string; number: number; kind: string; totalEurCents: number; chargedMinor: number | null; currency: string | null; provider: string; status: string; autopay: boolean; createdAt: string; paidAt: string | null; lines: Array<{ title: string; qty: number; periodEur: number }> }>;
  itemKeys: Array<{ key: string; title: string; unit: string; single: boolean }>;
}

const wrap = async <T,>(p: Promise<{ data: T }>): Promise<T> => {
  try {
    return (await p).data;
  } catch (e) {
    throw new Error(getApiErrorMessage(e));
  }
};

export const fetchPriceCatalog = () => wrap(apiClient.get<PriceCatalogAdmin>("/platform/billing/price-catalog"));
export const savePriceCatalog = (overrides: unknown, monoAutopay?: boolean) =>
  wrap(apiClient.put<PriceCatalogAdmin>("/platform/billing/price-catalog", { overrides, monoAutopay }));
export const fetchTenantBilling = (id: string) => wrap(apiClient.get<TenantBilling>(`/platform/billing/tenants/${id}`));
export const setTenantGift = (id: string, key: string, qty: number, note?: string | null) =>
  wrap(apiClient.put<TenantBilling>(`/platform/billing/tenants/${id}/gift`, { key, qty, note }));
export const setTenantTerms = (
  id: string,
  body: { discountPct?: number | null; discountUntil?: string | null; discountNote?: string | null; customPlanMonthEur?: number | null; period?: "month" | "year" },
) => wrap(apiClient.put<TenantBilling>(`/platform/billing/tenants/${id}/terms`, body));

/** Оплата по счёту (юрлица): реквизиты ФОП и выставленные счета. */
export interface BankRequisites {
  nameUk?: string; nameEn?: string; taxId?: string; addressUk?: string; addressEn?: string; email?: string; phone?: string;
  ibanUah?: string; ibanEur?: string; bankUk?: string; bankEn?: string; swift?: string; eurInstructions?: string; vatNote?: string;
}
export interface BankInvoiceRow {
  id: string; number: number; tenantId: string; tenantName: string; plan: string; months: number; currency: "UAH" | "EUR";
  chargedMinor: number; totalEurCents: number; status: "pending" | "paid" | "cancelled";
  buyer: { name: string; taxId?: string; vatId?: string; address?: string; country: string; email?: string } | null;
  createdAt: string; dueAt: string | null; paidAt: string | null; graceUntil: string | null; periodFrom: string | null; periodTo: string | null; paymentNote: string | null;
}
export const fetchBankRequisites = () => wrap(apiClient.get<BankRequisites>("/platform/billing/bank-requisites"));
export const saveBankRequisites = (body: BankRequisites) => wrap(apiClient.put<BankRequisites>("/platform/billing/bank-requisites", body));
export const fetchBankInvoices = (status?: string) =>
  wrap(apiClient.get<BankInvoiceRow[]>(`/platform/billing/bank-invoices${status ? `?status=${status}` : ""}`));
export const markBankInvoicePaid = (id: string, body: { paidAt?: string; note?: string }) =>
  wrap(apiClient.post<{ ok: boolean; applied?: boolean; activeUntil?: string }>(`/platform/billing/bank-invoices/${id}/paid`, body));
export const graceBankInvoice = (id: string, days: number) =>
  wrap(apiClient.post<{ ok: boolean; graceUntil: string }>(`/platform/billing/bank-invoices/${id}/grace`, { days }));
export const cancelBankInvoiceAdmin = (id: string) => wrap(apiClient.post<{ ok: boolean }>(`/platform/billing/bank-invoices/${id}/cancel`, {}));
export async function downloadBankInvoiceAdmin(id: string, kind: "invoice" | "act", filename: string) {
  const blob = await wrap(apiClient.get<Blob>(`/platform/billing/bank-invoices/${id}/pdf?kind=${kind}`, { responseType: "blob" }));
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
