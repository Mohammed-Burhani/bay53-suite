import type { InvoiceCreatePayload, InvoiceSaveResult, InvoiceSearchItem } from "@/lib/types/invoice.types";

export const uploadedInvoiceRowKey = (sessionId: string | null, type: number, id: number) =>
  ["uploaded-invoice-row", sessionId, type, id] as const;

export function confirmedInvoiceRow(
  saved: InvoiceSaveResult | undefined,
  payload: Omit<InvoiceCreatePayload, "sessionId">,
  partyName?: string,
  stockPlaceName?: string,
): InvoiceSearchItem | undefined {
  const id = saved?.invCode || saved?.id || 0;
  if (!Number.isInteger(id) || id <= 0) return;

  return {
    invCode: id, inv_Type: payload.inv_Type, ledger_ID: payload.ledger_ID,
    bill_No: saved?.bill_No || payload.bill_No, invoiceNo: saved?.invoiceNo ?? payload.invoiceNo,
    date: payload.date, partyName, shipToName: payload.shipToName,
    spName: stockPlaceName, spCode: payload.spCode, item_SubTotal: payload.item_SubTotal,
    grandTotal: payload.grandTotal, recBy: payload.recBy,
  };
}

export async function searchInvoiceListWithDeadline<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Invoice search timed out.");
      reject(error);
      controller.abort(error);
    }, 20_000);
  });

  try {
    return await Promise.race([request(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
