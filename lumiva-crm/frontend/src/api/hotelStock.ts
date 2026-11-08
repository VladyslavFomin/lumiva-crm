// src/api/hotelStock.ts — склад и закупки F&B
import { api } from './client';

export const STOCK_UNITS = ['kg', 'g', 'l', 'ml', 'pcs', 'pack', 'bottle', 'box'] as const;
export const STOCK_CATEGORIES = ['food', 'beverage', 'alcohol', 'minibar', 'cleaning', 'amenities', 'other'] as const;
export const WAREHOUSE_KINDS = ['central', 'main', 'outlet', 'minibar'] as const;
export const WRITEOFF_REASONS = ['spoilage', 'breakage', 'expired', 'staff', 'tasting', 'other'] as const;

export interface StockSettings { tenantId: string; approvalMode: 'buyer' | 'manager'; approverUserIds: string[] }
export interface StockItem { id: string; name: string; sku: string | null; unit: string; category: string; active: boolean; note: string | null }
export interface StockSupplier { id: string; name: string; taxId: string | null; contact: string | null; phone: string | null; email: string | null; note: string | null; active: boolean }
export interface Warehouse { id: string; hotelId: string | null; outletId: string | null; kind: (typeof WAREHOUSE_KINDS)[number]; name: string; currency: string; active: boolean }
export interface StockBalance { id: string; warehouseId: string; itemId: string; qty: number; avgCost: number; minQty: number | null; lowSince: string | null; itemName: string; unit: string; category: string; sku: string | null; warehouseName: string; currency: string; hotelId: string | null; value: number; low: boolean }
export interface StockMove { id: string; warehouseId: string; itemId: string; type: string; qty: number; unitCost: number; amount: number; balanceAfter: number; docType: string; docId: string | null; businessDate: string; note: string | null; createdAt: string; included: boolean }
export interface PurchaseOrderLine { id: string; itemId: string; qty: number; unitPrice: number; receivedQty: number }
export interface PurchaseOrder { id: string; number: number; warehouseId: string; supplierId: string | null; status: 'draft' | 'pending' | 'approved' | 'partial' | 'received' | 'cancelled'; currency: string; lines: PurchaseOrderLine[]; total: string; expectedDate: string | null; note: string | null; rejectReason: string | null; createdAt: string; approvedAt: string | null; receivedAt: string | null }
export interface StockDocLine { itemId: string; qty: number; countedQty?: number; systemQty?: number; unitCost?: number | null }
export interface StockDoc { id: string; number: number; type: 'transfer' | 'writeoff' | 'count'; status: 'draft' | 'posted' | 'cancelled'; warehouseId: string; toWarehouseId: string | null; reason: string | null; lines: StockDocLine[]; businessDate: string; note: string | null; amount: string; createdAt: string; postedAt: string | null }
export interface RecipeRow { extraServiceId: string; name: string; outletId: string; outletName: string | null; price: number; aiIncluded: boolean; active: boolean; recipe: { lines: Array<{ itemId: string; qty: number }>; active: boolean } | null; warehouseId: string | null; warehouseName: string | null; portionCost: number | null; costPct: number | null }
export interface FoodCostReport {
  outlets: Array<{ outletId: string; name: string; kind: string; sales: number; paid: number; cost: number; includedCost: number; costPct: number | null; lines: number; covered: number }>;
  total: { sales: number; cost: number; costPct: number | null };
  items: Array<{ extraServiceId: string; name: string; qty: number; sales: number; cost: number | null; costPct: number | null }>;
}
export interface AiCostReport { aiCost: number; aiGuestNights: number; aiPerGuestNight: number | null; allCost: number; guestNights: number; perGuestNight: number | null }
export interface StockSummary { warehouses: Array<{ warehouseId: string; value: number; items: number; low: number }>; pendingOrders: number }

const B = '/hotels/stock';
export const fetchStockSettings = () => api.get<StockSettings>(`${B}/settings`);
export const saveStockSettings = (dto: Partial<StockSettings>) => api.patch<StockSettings>(`${B}/settings`, dto);
export const fetchStockSummary = () => api.get<StockSummary>(`${B}/summary`);
export const fetchStockItems = () => api.get<StockItem[]>(`${B}/items`);
export const saveStockItem = (dto: Partial<StockItem>, id?: string) => (id ? api.patch<StockItem>(`${B}/items/${id}`, dto) : api.post<StockItem>(`${B}/items`, dto));
export const fetchSuppliers = () => api.get<StockSupplier[]>(`${B}/suppliers`);
export const saveSupplier = (dto: Partial<StockSupplier>, id?: string) => (id ? api.patch<StockSupplier>(`${B}/suppliers/${id}`, dto) : api.post<StockSupplier>(`${B}/suppliers`, dto));
export const fetchWarehouses = () => api.get<Warehouse[]>(`${B}/warehouses`);
export const saveWarehouse = (dto: Partial<Warehouse>, id?: string) => (id ? api.patch<Warehouse>(`${B}/warehouses/${id}`, dto) : api.post<Warehouse>(`${B}/warehouses`, dto));
export const fetchBalances = (q: { warehouseId?: string; hotelId?: string; low?: boolean }) => api.get<StockBalance[]>(`${B}/balances`, { params: { ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}), ...(q.hotelId ? { hotelId: q.hotelId } : {}), ...(q.low ? { low: '1' } : {}) } });
export const setMinQty = (dto: { warehouseId: string; itemId: string; minQty: string | number | null }) => api.post(`${B}/balances/min`, dto);
export const fetchMoves = (q: { warehouseId?: string; itemId?: string; from?: string; to?: string; page?: number }) => api.get<{ total: number; page: number; rows: StockMove[] }>(`${B}/moves`, { params: Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '')) });
export const fetchOrders = (q: { status?: string; warehouseId?: string } = {}) => api.get<PurchaseOrder[]>(`${B}/orders`, { params: q });
export const saveOrder = (dto: any, id?: string) => (id ? api.patch<PurchaseOrder>(`${B}/orders/${id}`, dto) : api.post<PurchaseOrder>(`${B}/orders`, dto));
export const orderAction = (id: string, action: 'submit' | 'approve' | 'cancel') => api.post<PurchaseOrder>(`${B}/orders/${id}/${action}`, {});
export const rejectOrder = (id: string, reason: string) => api.post<PurchaseOrder>(`${B}/orders/${id}/reject`, { reason });
export const receiveOrder = (id: string, dto: { lines: Array<{ lineId: string; qty: string | number; unitPrice?: string | number }>; date?: string; note?: string }) => api.post<PurchaseOrder>(`${B}/orders/${id}/receive`, dto);
export const fetchDocs = (q: { type?: string; warehouseId?: string; status?: string } = {}) => api.get<StockDoc[]>(`${B}/docs`, { params: q });
export const saveDoc = (dto: any, id?: string) => (id ? api.patch<StockDoc>(`${B}/docs/${id}`, dto) : api.post<StockDoc>(`${B}/docs`, dto));
export const countSheet = (warehouseId: string) => api.post<StockDoc>(`${B}/docs/count-sheet`, { warehouseId });
export const postDoc = (id: string) => api.post<StockDoc>(`${B}/docs/${id}/post`, {});
export const cancelDoc = (id: string) => api.post<StockDoc>(`${B}/docs/${id}/cancel`, {});
export const fetchRecipes = (hotelId: string) => api.get<RecipeRow[]>(`${B}/recipes`, { params: { hotelId } });
export const saveRecipe = (extraServiceId: string, dto: { lines: Array<{ itemId: string; qty: string | number }>; active?: boolean }) => api.put(`${B}/recipes/${extraServiceId}`, dto);
export const fetchFoodCost = (hotelId: string, from: string, to: string) => api.get<FoodCostReport>(`${B}/reports/food-cost`, { params: { hotelId, from, to } });
export const fetchAiCost = (hotelId: string, from: string, to: string) => api.get<AiCostReport>(`${B}/reports/ai-cost`, { params: { hotelId, from, to } });
