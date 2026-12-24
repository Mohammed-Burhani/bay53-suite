"use client";

// ==================== Invoice Hooks ====================
// All invoice queries/mutations via TanStack React Query

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { endOfMonth, format, startOfMonth } from "date-fns";
import { toast } from "sonner";
import { invoiceService } from "@/lib/api/invoice.service";
import { itemService } from "@/lib/api/item.service";
import { reportsService } from "@/lib/api/reports.service";
import { auth } from "@/lib/auth";
import type { InvoiceSearchPayload, InvoiceDetail, InvoiceCreatePayload, InvoiceDeletePayload } from "@/lib/types/invoice.types";
import type { Tnc, ExtraCharge } from "@/lib/types/master.types";
import type { StockPlace } from "@/lib/types/reports.types";
import { recordActivity } from "@/lib/activity-log/recorder";
import { invoiceDiff, invoiceSnapshot } from "@/lib/activity-log/invoice-changes";
import { ensureCashReceipt, isCashSalesInvoice } from "@/lib/invoices/cash-receipt";
import { searchInvoiceListWithDeadline } from "@/lib/invoices/list-search";
import { stockAtPlace, stockQuantities } from "@/lib/invoices/stock-quantities";
import { getApiErrorMessage } from "@/lib/utils/api-error";
import {
  invoiceReferences,
  linkedInvoiceTransactions,
  pastInvoiceRates,
  purchaseReferenceTypes,
  reportDate,
  salesReferenceTypes,
  type InvoiceTransactionContext,
} from "@/lib/invoices/lookups";

function getCurrentMonthRange() {
  const now = new Date();
  return {
    fromDate: format(startOfMonth(now), "dd/MM/yyyy HH:mm:ss"),
    toDate: format(endOfMonth(now), "dd/MM/yyyy HH:mm:ss"),
  };
}

export function usePastInvoiceRates({
  ledgerId, itemId, purchaseSide, fromDate, toDate, editId, invType,
}: {
  ledgerId: number;
  itemId: number;
  purchaseSide: boolean;
  fromDate: string;
  toDate: string;
  editId?: number;
  invType: number;
}) {
  const sessionId = auth.getSessionId();
  return useQuery({
    queryKey: ["invoice-lookups", sessionId, "rates", ledgerId, itemId, purchaseSide, fromDate, toDate, editId, invType],
    enabled: !!sessionId && ledgerId > 0 && itemId > 0 && !!fromDate && fromDate <= toDate,
    queryFn: async ({ signal }) => {
      if (!sessionId) throw new Error("No session");
      const rows = await reportsService.getItemRegister({
        sessionId, itemId, fromDate: reportDate(fromDate), toDate: reportDate(toDate, true),
        isOpeningStock: false, onWeigth: false, batchCode: "",
      }, { signal });
      return pastInvoiceRates(rows, ledgerId, purchaseSide, editId, invType);
    },
  });
}

export function useInvoiceReferences({
  ledgerId, sourceType, purchaseSide, billNo, editId, invType,
}: {
  ledgerId: number;
  sourceType: number;
  purchaseSide: boolean;
  billNo: string;
  editId?: number;
  invType: number;
}) {
  const sessionId = auth.getSessionId();
  const { fromDate, toDate } = getCurrentMonthRange();

  return useQuery({
    queryKey: ["invoice-lookups", sessionId, "references", ledgerId, sourceType, purchaseSide, billNo, editId, invType, fromDate, toDate],
    enabled: !!sessionId && ledgerId > 0,
    queryFn: async ({ signal }) => {
      if (!sessionId) throw new Error("No session");
      const availableTypes = purchaseSide ? purchaseReferenceTypes : salesReferenceTypes;
      const types = sourceType > 0 ? [sourceType] : availableTypes.map(({ id }) => id);
      const responses = await Promise.all(types.map((type) => invoiceService.searchInvoices({
        sessionId, invType: type, bill_No: billNo || null,
        fromDate, toDate, invoiceNo: null, spIds: [0],
        pageSize: 0, pageNumber: 0,
      }, { signal })));
      return invoiceReferences(responses.flatMap(({ list }) => list ?? []), ledgerId, sourceType, purchaseSide, billNo, editId, invType);
    },
  });
}

export function useInvoiceTransactions(invoice: InvoiceTransactionContext, enabled: boolean) {
  const sessionId = auth.getSessionId();
  const { id, invType, ledgerId, billNo, date, voucherId } = invoice;
  const { fromDate, toDate } = getCurrentMonthRange();
  return useQuery({
    queryKey: ["invoice-lookups", sessionId, "transactions", id, invType, ledgerId, billNo, date, voucherId, fromDate, toDate],
    enabled: !!sessionId && enabled && id > 0 && ledgerId > 0 && !!billNo && !!date,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!sessionId) throw new Error("No session");
      const { list } = await reportsService.getLedgerRegister({
        sessionId, ledgerId, fromDate, toDate,
        runningBalance: false, openingBalance: false, billDetails: true, bankDetails: true,
      }, { signal });
      return linkedInvoiceTransactions(list, invoice);
    },
  });
}

export function useInvoiceItemStock(
  itemId: number | undefined,
  itemName: string | undefined,
  stockPlace: StockPlace | undefined,
  enabled: boolean,
) {
  const sessionId = auth.getSessionId();
  return useQuery({
    queryKey: ["invoice-lookups", sessionId, "stock", itemId, itemName, stockPlace?.sp_ID, stockPlace?.code],
    enabled: !!sessionId && enabled && !!itemId && !!stockPlace,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!sessionId || !itemId || !stockPlace) throw new Error("Select an item and stock place");
      // Older invoices can store a custom line description instead of the item master name.
      const name = itemName ?? (await itemService.getById({ id: itemId, sessionId }, { signal })).name;
      if (typeof name !== "string" || !name.trim()) return null;
      const rows = await reportsService.getCurrentStock({
        sessionId, name, spId: stockPlace.sp_ID,
        itemCode: null, size: null, material: null, quality: null, brand: null,
      }, { signal });
      const row = rows.find(({ itemid }) => Number(itemid) === itemId);
      if (!row) return null;

      return { current: stockAtPlace(row, stockPlace, true), ...stockQuantities(row) };
    },
  });
}

// Search invoices with mutation (for on-demand filtering)
export function useInvoiceSearch() {
  return useMutation({
    networkMode: "always",
    mutationFn: (filters: Omit<InvoiceSearchPayload, "sessionId">) => {
      const sessionId = auth.getSessionId();
      if (!sessionId) throw new Error("No session");
      return searchInvoiceListWithDeadline((signal) =>
        invoiceService.searchInvoices({ ...filters, sessionId }, { signal }),
      );
    },
  });
}

// Fetch invoices with query (for auto-loading with default filters)
export function useInvoices(filters: Omit<InvoiceSearchPayload, "sessionId">) {
  const sessionId = auth.getSessionId();

  return useQuery({
    queryKey: ["invoices", sessionId, filters],
    queryFn: ({ signal }) => {
      if (!sessionId) throw new Error("No session");
      return invoiceService.searchInvoices({ ...filters, sessionId }, { signal });
    },
    enabled: !!sessionId,
    staleTime: 2 * 60 * 1000, // Cache for 2 minutes
  });
}

// Fetch a single invoice's full detail (for the bill/preview popup).
// Triggered on demand: pass `enabled` (e.g. dialog open) to control fetching.
export function useInvoiceById(
  id: number | null | undefined,
  invType: number,
  enabled: boolean = true
) {
  const sessionId = auth.getSessionId();

  return useQuery<InvoiceDetail>({
    queryKey: ["invoice-detail", sessionId, id, invType],
    queryFn: () => {
      if (!sessionId) throw new Error("No session");
      if (!id || id <= 0) throw new Error("Invalid invoice id");
      return invoiceService.getInvoiceById({
        id,
        invType,
        sessionId,
        fromInvoice: true,
      });
    },
    enabled: !!sessionId && !!id && id > 0 && enabled,
    staleTime: 2 * 60 * 1000, // Cache for 2 minutes
  });
}

export function useInvoiceMovementSetup(invType: number, enabled: boolean) {
  const sessionId = auth.getSessionId();
  return useQuery({
    queryKey: ["invoice-movement-setup", sessionId, invType],
    enabled: !!sessionId && enabled,
    queryFn: ({ signal }) => {
      if (!sessionId) throw new Error("No session");
      return invoiceService.getSetupInfo({ id: 0, invType, sessionId, fromInvoice: true }, { signal });
    },
  });
}

// ==================== Invoice Create Mutation ====================
// Create and update share the same payload and activity logging.
export function useInvoiceCreate() {
  const sessionId = auth.getSessionId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: Omit<InvoiceCreatePayload, "sessionId">) => {
      if (!sessionId) throw new Error("No session");
      const editing = payload.id > 0;
      const full = { ...payload, sessionId };
      // The edit form loaded this invoice through useInvoiceById, so the old version is cached.
      const before = editing
        ? queryClient.getQueryData<InvoiceDetail>(["invoice-detail", sessionId, payload.id, payload.inv_Type])
        : undefined;
      const verb = editing ? "Updated" : "Created";

      const saved = await recordActivity(
        {
          module: "invoice",
          action: editing ? "invoice.updated" : "invoice.created",
          importance: editing ? "important" : "info",
          entity_type: "invoice",
          entity_id: editing ? String(payload.id) : null,
          entity_label: payload.bill_No || null,
          inv_type: payload.inv_Type,
          changes: editing ? invoiceDiff(before, full) : invoiceSnapshot(full),
        },
        // The list refreshes through the invalidation in onSuccess, so no separate search call here.
        (trace) => editing
          ? invoiceService.updateInvoice(full, { trace })
          : invoiceService.createInvoice(full, { trace }),
        (result) => {
          const billNo = result?.bill_No || payload.bill_No || null;
          return {
            entity_id: String(result?.invCode || result?.id || payload.id || "") || null,
            entity_label: billNo,
            summary: `${verb} ${billNo ?? "invoice"}${payload.shipToName ? ` for ${payload.shipToName}` : ""}, total ${payload.grandTotal}`,
          };
        }
      );
      if (!editing && isCashSalesInvoice(payload.inv_Type, payload.recBy, payload.grandTotal)) {
        try {
          const receipt = await ensureCashReceipt(sessionId, saved?.invCode || saved?.id || 0);
          if (receipt.created) toast.success(receipt.billNo ? `Cash receipt ${receipt.billNo} created` : "Cash receipt created");
        } catch (error) {
          toast.warning("Invoice saved. Cash receipt needs attention.", {
            description: `${getApiErrorMessage(error, "The receipt could not be verified.")} Open the saved invoice to check or retry.`,
            duration: 12_000,
          });
        }
      }
      return saved;
    },
    onSuccess: (_, payload) => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["invoice-lookups", sessionId] });
      if (payload.id > 0) {
        queryClient.invalidateQueries({ queryKey: ["invoice-detail", sessionId, payload.id, payload.inv_Type] });
      }
    },
  });
}

export function useCashReceipt() {
  const sessionId = auth.getSessionId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invoiceId: number) => ensureCashReceipt(sessionId ?? "", invoiceId),
    onSuccess: ({ created, billNo }) => {
      void queryClient.invalidateQueries({ queryKey: ["invoice-lookups", sessionId] });
      toast.success(created ? "Cash receipt created" : "Receipt already linked", { description: billNo });
    },
    onError: (error) => {
      toast.error("Could not confirm the cash receipt", { description: getApiErrorMessage(error) });
    },
  });
}

// ==================== Invoice Delete Mutation ====================
// Hook for deleting an invoice via POST /Invoice/Delete. `log` carries what the caller knows
// about the invoice, because after the delete it can no longer be fetched for the log.
export interface InvoiceDeleteVariables extends Omit<InvoiceDeletePayload, "sessionId"> {
  log?: { bill_No?: string | null; partyName?: string | null; date?: string | null; grandTotal?: number | null };
}

export function useInvoiceDelete() {
  const sessionId = auth.getSessionId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ log, ...payload }: InvoiceDeleteVariables) => {
      if (!sessionId) throw new Error("No session");
      const label = log?.bill_No || `#${payload.id}`;
      return recordActivity(
        {
          module: "invoice",
          action: "invoice.deleted",
          importance: "critical",
          entity_type: "invoice",
          entity_id: String(payload.id),
          entity_label: log?.bill_No ?? null,
          inv_type: payload.invType,
          changes: log ? { snapshot: log } : null,
          summary: `Deleted ${label}${log?.partyName ? ` for ${log.partyName}` : ""}`,
        },
        (trace) => invoiceService.deleteInvoice({ ...payload, sessionId }, { trace })
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["invoice-lookups", sessionId] });
    },
  });
}

// ==================== TNC Master Search ====================
// Hook for searching TNC (Terms & Conditions) master records
export function useTncSearch(searchTerm: string = "") {
  const sessionId = auth.getSessionId();
  const debouncedTerm = searchTerm.trim(); // no debounce here; UI can debounce if needed

  return useQuery<Tnc[]>({
    queryKey: ["tnc-search", sessionId, debouncedTerm],
    queryFn: async () => {
      if (!sessionId) throw new Error("No session");
      return invoiceService.searchTnc({
        sessionId,
        pageSize: 0, // fetch all
        pageNumber: 0,
        isSync: false,
        lastModifiedDate: new Date().toISOString(),
        text: debouncedTerm,
      });
    },
    enabled: !!sessionId,
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    placeholderData: (previousData) => previousData, // keep old results while typing
  });
}

// ==================== Extra Charge Master Search ====================
// Hook for searching Extra Charge master records
export function useExtraChargeSearch(searchTerm: string = "") {
  const sessionId = auth.getSessionId();
  const debouncedTerm = searchTerm.trim();

  return useQuery<ExtraCharge[]>({
    queryKey: ["extra-charge-search", sessionId, debouncedTerm],
    queryFn: async () => {
      if (!sessionId) throw new Error("No session");
      return invoiceService.searchExtraCharge({
        sessionId,
        pageSize: 0, // fetch all
        pageNumber: 0,
        isSync: false,
        lastModifiedDate: new Date().toISOString(),
      });
    },
    enabled: !!sessionId && debouncedTerm.length > 0, // only run when search has text
    staleTime: 30 * 60 * 1000, // Cache for 30 minutes (rarely changes)
    placeholderData: (previousData) => previousData, // keep old results while typing
  });
}

// Hook for loading the full Extra Charge master list (no search term) — the
// invoice form lists every charge up front and lets the user switch on the ones needed.
export function useExtraCharges(enabled = true) {
  const sessionId = auth.getSessionId();

  return useQuery<ExtraCharge[]>({
    queryKey: ["extra-charges-all", sessionId],
    queryFn: async () => {
      if (!sessionId) throw new Error("No session");
      return invoiceService.searchExtraCharge({
        sessionId,
        pageSize: 0, // fetch all
        pageNumber: 0,
        isSync: false,
        lastModifiedDate: new Date().toISOString(),
      });
    },
    enabled: !!sessionId && enabled,
    staleTime: 30 * 60 * 1000, // rarely changes
  });
}
