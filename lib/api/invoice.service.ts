// ==================== Invoice Service ====================
// All invoice-related API calls

import { apiClient, type ApiRequestOptions } from "./client";
import { ACTOR_HEADER } from "@/lib/activity-log/contract";
import { currentActor } from "@/lib/activity-log/recorder";
import type {
  InvoiceSearchPayload,
  InvoiceSearchResponse,
  InvoiceGetByIdPayload,
  InvoiceDetail,
  InvoiceSetupInfoPayload,
  InvoiceSetupInfoResponse,
  PrintInvoicePayload,
  InvoiceCreatePayload,
  InvoiceDeletePayload,
} from "@/lib/types/invoice.types";
import type { Tnc, TncSearchPayload, ExtraCharge, ExtraChargeSearchPayload } from "@/lib/types/master.types";

export const invoiceService = {
  // Search invoices with filters
  searchInvoices: async (payload: InvoiceSearchPayload, opts?: ApiRequestOptions): Promise<InvoiceSearchResponse> => {
    return apiClient.post<InvoiceSearchResponse>("/Invoice/Search", {
      text: null,
      ...payload,
    }, opts);
  },

  // Fetch a single invoice's full detail for the bill/preview view
  getInvoiceById: async (payload: InvoiceGetByIdPayload, opts?: ApiRequestOptions): Promise<InvoiceDetail> => {
    return apiClient.post<InvoiceDetail>("/Invoice/GetById", payload, opts);
  },

  // Fetch setup info (print/export templates, extra charges, etc.)
  getSetupInfo: async (payload: InvoiceSetupInfoPayload, opts?: ApiRequestOptions): Promise<InvoiceSetupInfoResponse> => {
    return apiClient.post<InvoiceSetupInfoResponse>("/Invoice/SetupInfo", payload, opts);
  },

  // ==================== Create Invoice ====================
  // POST /Invoice/Create - creates a new invoice
  createInvoice: async (payload: InvoiceCreatePayload, opts?: ApiRequestOptions): Promise<{ id: number; bill_No: string }> => {
    return apiClient.post<{ id: number; bill_No: string }>("/Invoice/Create", payload, opts);
  },

  updateInvoice: async (payload: InvoiceCreatePayload, opts?: ApiRequestOptions): Promise<{ id: number; bill_No: string }> => {
    return apiClient.post<{ id: number; bill_No: string }>("/Invoice/Update", payload, opts);
  },

  // ==================== Delete Invoice ====================
  // POST /Invoice/Delete - deletes/cancels an invoice
  deleteInvoice: async (payload: InvoiceDeletePayload, opts?: ApiRequestOptions): Promise<void> => {
    await apiClient.post<void>("/Invoice/Delete", payload, opts);
  },

  // Print invoice - call external print API
  printInvoice: async (payload: PrintInvoicePayload): Promise<Blob> => {
    const response = await fetch("/api/print-invoice", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`Print API failed: ${response.statusText}`);
    }

    // Return PDF blob for download
    return response.blob();
  },

  // Render the invoice PDF server-side, store it, and get a short time-limited download URL
  // (used to share the invoice on WhatsApp, where a file cannot be attached from a link).
  createShareLink: async (payload: PrintInvoicePayload & { fileName: string }): Promise<string> => {
    const actor = currentActor();
    if (!actor) throw new Error("Session expired");
    const response = await fetch("/api/invoice-share-link", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: payload.sessionId,
        [ACTOR_HEADER]: encodeURIComponent(JSON.stringify(actor)),
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const { error } = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(error ?? `Share link failed: ${response.statusText}`);
    }
    const { id } = (await response.json()) as { id: string };
    return `${window.location.origin}/i/${id}`;
  },

  // ==================== TNC Master Search ====================
  // POST /Tnc/Search — fetch list of Terms & Conditions for dropdown
  searchTnc: async (payload: TncSearchPayload): Promise<Tnc[]> => {
    const response = await apiClient.post<{ list: Tnc[] } | Tnc[]>("/Tnc/Search", payload);
    const rows = Array.isArray(response) ? response : (response.list || []);
    return rows.flatMap((row) => {
      const tncID = Number(row.tncID ?? row.tncId ?? row.id);
      const text = row.text ?? (typeof row.tncText === "string" ? row.tncText : null);
      if (!Number.isInteger(tncID) || tncID <= 0) return [];
      return [{ ...row, tncID, text, name: row.name || text || `Term ${tncID}` }];
    });
  },

  // ==================== Extra Charge Master Search ====================
  // POST /ExtraCharge/Search — fetch list of extra charges/taxes for dropdown
  searchExtraCharge: async (payload: ExtraChargeSearchPayload): Promise<ExtraCharge[]> => {
    const response = await apiClient.post<{ list: ExtraCharge[] } | ExtraCharge[]>("/ExtraCharge/Search", payload);
    return Array.isArray(response) ? response : (response.list || []);
  },
};
