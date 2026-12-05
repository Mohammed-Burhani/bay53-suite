// ==================== Reports Service ====================
// All report-related API calls

import { apiClient, ApiError, type ApiRequestOptions } from "./client";
import { INVOICE_TYPE_OPTIONS } from "@/lib/constants/invoice-types";
import type {
  Ledger,
  LedgerSearchPayload,
  LedgerSearchResponse,
  LedgerOutstandingPayload,
  LedgerOutstandingItem,
  LedgerOutstandingSummaryPayload,
  LedgerOutstandingSummaryItem,
  ItemRegisterPayload,
  ItemRegisterItem,
  LedgerRegisterPayload,
  LedgerRegisterItem,
  Group,
  GroupSearchPayload,
  StockPlace,
  StockPlaceSearchPayload,
  Item,
  ItemSearchPayload,
  CurrentStockPayload,
  CurrentStockItem,
  InventoryReportPayload,
  InventoryReportItem,
  InvoiceType,
  InvoiceTypeSearchPayload,
  PendingItemsPayload,
  PendingItemsItem,
} from "@/lib/types/reports.types";

export const reportsService = {
  searchLedgers: async (payload: LedgerSearchPayload): Promise<Ledger[]> => {
    const response = await apiClient.post<LedgerSearchResponse>("/Ledger/Search", payload);
    return response.list || [];
  },

  searchGroups: async (payload: GroupSearchPayload): Promise<Group[]> => {
    const response = await apiClient.post<{ list: Group[] }>("/Group/Search", payload);
    return response.list || [];
  },

  getLedgerOutstanding: (payload: LedgerOutstandingPayload) =>
    apiClient.post<LedgerOutstandingItem[]>("/Report/LedgerOutstanding", payload),

  getLedgerOutstandingSummary: (payload: LedgerOutstandingSummaryPayload) =>
    apiClient.post<LedgerOutstandingSummaryItem[]>("/Report/LedgerOutstandingSummary", payload),

  getItemRegister: (payload: ItemRegisterPayload, options?: ApiRequestOptions) =>
    apiClient.post<ItemRegisterItem[]>("/Report/ItemRegister", payload, options),

  getLedgerRegister: (payload: LedgerRegisterPayload, options?: ApiRequestOptions) =>
    apiClient.post<{ list: LedgerRegisterItem[] }>("/Report/LedgerRegister", payload, options),

  // Current Stock APIs
  searchStockPlaces: async (payload: StockPlaceSearchPayload): Promise<StockPlace[]> => {
    const response = await apiClient.post<{ list: StockPlace[] } | StockPlace[]>("/StockPlace/Search", payload);
    return Array.isArray(response) ? response : (response.list || []);
  },

  searchItems: async (payload: ItemSearchPayload): Promise<Item[]> => {
    const response = await apiClient.post<{ list: Item[] } | Item[]>("/Item/Search", payload);
    return Array.isArray(response) ? response : (response.list || []);
  },

  getCurrentStock: (payload: CurrentStockPayload, options?: ApiRequestOptions) =>
    apiClient.post<CurrentStockItem[]>("/Report/CurrentStock", payload, options),

  // Inventory Report API
  getInventoryReport: (payload: InventoryReportPayload) =>
    apiClient.post<InventoryReportItem[]>("/Report/InventoryReport", payload),

  // Invoice Type API
  searchInvoiceTypes: async (payload: InvoiceTypeSearchPayload) => {
    try {
      const result = await apiClient.post<InvoiceType[] | { list: InvoiceType[] }>(
        "/InvoiceType/Search",
        payload,
        { skipErrorLogForStatuses: [404] },
      );
      const types = Array.isArray(result) ? result : result?.list;
      const options = new Map(INVOICE_TYPE_OPTIONS.map((type) => [type.invTypeId, type]));
      for (const type of types ?? []) {
        const id = Number(type.invTypeId);
        const name = type.typeName?.trim();
        if (Number.isInteger(id) && id > 0 && name) options.set(id, { invTypeId: id, typeName: name });
      }
      return [...options.values()];
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return INVOICE_TYPE_OPTIONS;
      throw error;
    }
  },

  // Pending Items API
  getPendingItems: (payload: PendingItemsPayload) =>
    apiClient.post<PendingItemsItem[]>("/Report/PendingItems", payload),
};
