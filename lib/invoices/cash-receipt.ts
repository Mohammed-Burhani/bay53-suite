import { format } from "date-fns";
import { recordActivity } from "@/lib/activity-log/recorder";
import { apiClient } from "@/lib/api/client";
import { invoiceService } from "@/lib/api/invoice.service";
import { reportsService } from "@/lib/api/reports.service";
import { RECEIPT_VOUCHER_TYPE, voucherService } from "@/lib/api/voucher.service";
import { auth } from "@/lib/auth";
import { findInvoiceReceipt, reportDate } from "./lookups";

const SALES_INVOICE_TYPE = 1;

export function isCashSalesInvoice(type: number, payment: string | null | undefined, amount: number) {
  return type === SALES_INVOICE_TYPE && payment?.trim().toLowerCase() === "cash" && Number.isFinite(amount) && amount > 0;
}

function checkSession(sessionId: string) {
  if (!sessionId || auth.getSessionId() !== sessionId) throw new Error("Your ERP session changed. Reopen the invoice to check its receipt.");
}

const inFlight = new Map<string, Promise<{ created: boolean; billNo?: string }>>();

export function ensureCashReceipt(sessionId: string, invoiceId: number) {
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
    return Promise.reject(new Error("The ERP did not return the invoice ID. Open the saved invoice to check its receipt."));
  }
  const lockName = `bay53-cash-receipt-${invoiceId}`;
  const key = `${sessionId}:${invoiceId}`;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const post = () => postMissingCashReceipt(sessionId, invoiceId);
  const request = Promise.resolve(globalThis.navigator?.locks
    ? navigator.locks.request(lockName, { signal: AbortSignal.timeout(12_000) }, post)
    : post())
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

async function postMissingCashReceipt(sessionId: string, invoiceId: number) {
  checkSession(sessionId);
  const signal = AbortSignal.timeout(12_000);
  const invoice = await invoiceService.getInvoiceById({ id: invoiceId, sessionId, invType: SALES_INVOICE_TYPE, fromInvoice: true }, { signal });
  if (!invoice || !isCashSalesInvoice(invoice.inv_Type, invoice.recBy, invoice.grandTotal)) {
    throw new Error("Only saved cash sales invoices with a positive total can receive a cash receipt.");
  }
  const { bill_No: billNo, date, grandTotal: amount, ledger_ID: ledgerId, spCode } = invoice;
  const invoiceDay = date?.slice(0, 10);
  if (!billNo?.trim() || !invoiceDay || !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDay)
    || !Number.isSafeInteger(ledgerId) || ledgerId <= 0
    || !Number.isInteger(spCode) || spCode < 0 || spCode > 255) {
    throw new Error("The ERP did not return complete details for the saved invoice.");
  }

  const today = format(new Date(), "yyyy-MM-dd");
  const register = await reportsService.getLedgerRegister({
    sessionId, ledgerId, fromDate: reportDate(invoiceDay), toDate: reportDate(invoiceDay > today ? invoiceDay : today, true),
    runningBalance: false, openingBalance: false, billDetails: true, bankDetails: false,
  }, { signal });
  if (!Array.isArray(register?.list)) throw new Error("The ERP could not verify existing receipts for this invoice.");
  const existing = findInvoiceReceipt(register.list, billNo);
  if (existing) return { created: false, billNo: existing.billNo ?? undefined };

  const [openVouchers, stockPlace] = await Promise.all([
    voucherService.pending({ sessionId, ledgerId, vtType: RECEIPT_VOUCHER_TYPE }, { signal }),
    apiClient.post<{ cashLedger?: number | string | null; useInCompany?: boolean } | null>("/StockPlace/GetById", { sessionId, id: spCode }, { signal }),
  ]);
  const openInvoice = openVouchers.find((row) => row.invCode === invoiceId && row.invType === SALES_INVOICE_TYPE);
  if (!openInvoice || Math.round(openInvoice.amount * 100) !== Math.round(amount * 100)) {
    throw new Error("The ERP could not confirm that the full invoice amount is still open. Check the customer’s receipts and allocations.");
  }
  const cashLedger = Number(stockPlace?.cashLedger);
  if (!Number.isSafeInteger(cashLedger) || cashLedger <= 0 || cashLedger === ledgerId) {
    throw new Error("The invoice’s stock place needs a cash ledger configured in the ERP.");
  }

  checkSession(sessionId);
  return recordActivity({
    module: "invoice", action: "invoice.cash_receipt_created", entity_type: "invoice",
    entity_id: String(invoiceId), entity_label: billNo, inv_type: SALES_INVOICE_TYPE,
  }, async (trace) => {
    const receipt = await voucherService.createReceipt({
      sessionId, type: RECEIPT_VOUCHER_TYPE, date: `${invoiceDay}T00:00:00`, spId: spCode, ledgerID: ledgerId,
      amount, useInCompany: stockPlace?.useInCompany !== false, narration: `Cash received for ${billNo}`,
      ledgerDetails: [
        { ledger_ID: ledgerId, amount, isCredit: true, subDetails: [
          { name: billNo, subDetail_Type: 2, amount, isCredit: true, invCode: invoiceId },
        ] },
        { ledger_ID: cashLedger, amount, isCredit: false, subDetails: [
          { name: "", subDetail_Type: 3, amount, isCredit: false, invCode: 0 },
        ] },
      ],
    }, { signal: AbortSignal.timeout(12_000), trace });
    if (!(Number(receipt?.invCode || receipt?.id) > 0)) {
      throw new Error("The ERP did not confirm the receipt. The next check will look for it before posting again.");
    }
    return { created: true, billNo: receipt.bill_No };
  }, (receipt) => ({ summary: `Cash receipt ${receipt.billNo || "posted"} for ${billNo}` }));
}
