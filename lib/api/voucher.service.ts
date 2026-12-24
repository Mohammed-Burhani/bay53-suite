import { apiClient, type ApiRequestOptions } from "./client";
import type { InvoiceSaveResult } from "@/lib/types/invoice.types";

export const RECEIPT_VOUCHER_TYPE = 18;

interface PendingVoucher {
  invType: number;
  invCode: number;
  amount: number;
}

interface VoucherLedgerEntry {
  ledger_ID: number;
  amount: number;
  isCredit: boolean;
  subDetails: {
    name: string;
    subDetail_Type: number;
    amount: number;
    isCredit: boolean;
    invCode: number;
  }[];
}

interface ReceiptVoucherPayload {
  sessionId: string;
  type: typeof RECEIPT_VOUCHER_TYPE;
  date: string;
  spId: number;
  ledgerID: number;
  amount: number;
  useInCompany: boolean;
  narration: string;
  ledgerDetails: VoucherLedgerEntry[];
}

export const voucherService = {
  pending: async (payload: { sessionId: string; ledgerId: number; vtType: number }, options?: ApiRequestOptions): Promise<PendingVoucher[]> => {
    const rows = await apiClient.post<Record<string, unknown>[]>("/Voucher/PendingVoucher", payload, options);
    if (!Array.isArray(rows)) throw new Error("The ERP could not verify open invoices for this customer.");
    return rows.map((row) => {
      const fields = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/_/g, "").toLowerCase(), value]));
      return { invType: Number(fields.invtype), invCode: Number(fields.invcode), amount: Number(fields.grandtotal) };
    });
  },
  createReceipt: (payload: ReceiptVoucherPayload, options?: ApiRequestOptions) =>
    apiClient.post<InvoiceSaveResult>("/Voucher/Create", payload, options),
};
