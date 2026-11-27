import { apiClient, getApiErrorMessage } from "./client";

export interface PlatformPayment {
  ref: string;
  provider: "mono" | "wayforpay" | "paddle" | string;
  tenantId: string;
  tenantName: string | null;
  plan: string;
  period: string;
  purchaseType: string | null;
  extraSlots: number | null;
  amountMinor: number;
  currency: string;
  status: "paid" | "refunded" | "partially_refunded" | string;
  createdAt: string;
  refundedMinor: number;
  refundedAt: string | null;
  refundedBy: string | null;
}

export async function fetchPlatformPayments(): Promise<PlatformPayment[]> {
  try {
    return (await apiClient.get<PlatformPayment[]>("/platform/billing/payments")).data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export async function refundPlatformPayment(
  ref: string,
  body: { amountMinor: number | null; rollback: boolean },
): Promise<{ ok: boolean; status: string; refundedMinor: number; rolledBack: string | null }> {
  try {
    return (await apiClient.post(`/platform/billing/payments/${encodeURIComponent(ref)}/refund`, body)).data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}
