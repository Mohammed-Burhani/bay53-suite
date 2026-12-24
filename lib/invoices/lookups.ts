import type { InvoiceSearchItem } from "@/lib/types/invoice.types";
import type { ItemRegisterItem, Ledger, LedgerRegisterItem } from "@/lib/types/reports.types";

export const salesReferenceTypes = [
  { id: 5, label: "Sales Order" },
  { id: 4, label: "Sales Quotation" },
  { id: 6, label: "Proforma Invoice" },
  { id: 23, label: "Sales Enquiry" },
  { id: 7, label: "Sales Challan" },
  { id: 3, label: "Sales Return" },
];

export const purchaseReferenceTypes = [{ id: 8, label: "Purchase Order" }];

export interface InvoiceTransactionContext {
  id: number;
  invType: number;
  ledgerId: number;
  billNo: string;
  date: string;
  recBy?: string | null;
  voucherId?: number | null;
  voucherLedgers?: unknown;
  partyName?: string | null;
}

// Register reports accept dates as DD/MM/YYYY HH:mm:ss.
export function reportDate(date: string, endOfDay = false): string {
  const [year, month, day] = date.slice(0, 10).split("-");
  return `${day}/${month}/${year} ${endOfDay ? "23:59:59" : "00:00:00"}`;
}

export function pastInvoiceRates(
  rows: ItemRegisterItem[],
  ledgerId: number,
  purchaseSide: boolean,
  currentInvoiceId?: number,
  currentInvType?: number,
) {
  const types = purchaseSide ? [9] : [1, 2];
  return rows.filter((row) =>
    Number(row.LedgerId) === ledgerId &&
    types.includes(Number(row.TypeId)) &&
    Number(row.Invcode) > 0 &&
    Boolean(row.BillNo) &&
    row.Rate != null &&
    !(Number(row.Invcode) === currentInvoiceId && Number(row.TypeId) === currentInvType)
  ).sort((a, b) => Date.parse(b.BillDate ?? "") - Date.parse(a.BillDate ?? ""));
}

const billKey = (billNo?: string | null) => billNo?.trim().toLowerCase() ?? "";

export function findInvoiceReceipt(rows: LedgerRegisterItem[], billNo: string) {
  const target = billKey(billNo);
  if (!target) return undefined;
  return rows.find((row) => {
    const receipt = Number(row.invVchType) === 18 || /^(?:(?:cash|bank)\s+)?receipt(?:\s+voucher)?$/i.test(row.type?.trim() ?? "");
    if (!receipt) return false;
    return (row.madeFromInvoice && billKey(row.billNo) === target) || row.billDetails?.some((entry) =>
      billKey(entry.name) === target && /^(?:1|2|against(?:\s+ref(?:erence)?\.?)?)$/i.test(String(entry.subType).trim()),
    );
  });
}

function isGeneratedPayment(row: LedgerRegisterItem) {
  // The register identifies an invoice-generated receipt as voucher type 18.
  return row.madeFromInvoice && (Number(row.invVchType) === 18 ||
    /^(?:bank\s+)?(?:receipt|payment)(?:\s+voucher)?$/i.test(row.type?.trim() ?? ""));
}

export function invoiceReferences(
  rows: InvoiceSearchItem[],
  ledgerId: number,
  sourceType: number,
  purchaseSide: boolean,
  billNo: string,
  currentInvoiceId?: number,
  currentInvType?: number,
) {
  const number = billKey(billNo);
  const types = purchaseSide ? purchaseReferenceTypes : salesReferenceTypes;
  return rows.filter((row) =>
    Number(row.ledger_ID) === ledgerId &&
    types.some(({ id }) => id === Number(row.inv_Type) && (!sourceType || id === sourceType)) &&
    Boolean(billKey(row.bill_No)) &&
    (!number || billKey(row.bill_No) === number) &&
    !(Number(row.invCode) === currentInvoiceId && Number(row.inv_Type) === currentInvType)
  ).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export function linkedInvoiceTransactions(rows: LedgerRegisterItem[], invoice: InvoiceTransactionContext) {
  const targetBill = billKey(invoice.billNo);
  return rows.flatMap((row) => {
    const matchesInvoiceType = Number(row.invVchType) === invoice.invType;
    const matchesVoucher = !!invoice.voucherId && Number(row.invVchId) === Number(invoice.voucherId);
    const matchesBill = !!targetBill && billKey(row.billNo) === targetBill;
    const isInvoice = matchesVoucher ||
      (row.madeFromInvoice && matchesInvoiceType && Number(row.invVchId) === invoice.id) ||
      (matchesBill && (!row.madeFromInvoice || matchesInvoiceType));
    const generatedPayment = isGeneratedPayment(row);
    const allocations = (row.billDetails ?? []).filter((detail) => {
      if (!targetBill || billKey(detail.name) !== targetBill) return false;
      const subtype = String(detail.subType).trim();
      // Generated receipts also carry an exact invoice reference in subtype 2.
      return /^(1|against(?:\s+ref(?:erence)?\.?)?)$/i.test(subtype) ||
        (generatedPayment && subtype === "2");
    });
    return isInvoice || allocations.length > 0 ? [{ row, isInvoice, allocations }] : [];
  }).sort((a, b) => Date.parse(a.row.billDate ?? "") - Date.parse(b.row.billDate ?? ""));
}

export const isBankPayment = (mode?: string | null) => billKey(mode) === "bank";

const instrumentTypes: Record<string, string> = {
  "1": "Cash", "2": "Cheque", "3": "DD", "4": "NEFT/RTGS", "5": "Card", "6": "UPI",
};

function paymentText(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const text = String(value).trim();
  return text && !/^[.\-—]+$/.test(text) ? text : undefined;
}

export function ledgerInstrumentType(value: unknown, instrumentNo?: unknown) {
  const code = paymentText(value);
  const reference = paymentText(instrumentNo)?.toUpperCase();
  if ((!code || code === "0" || code === "4") && (reference === "NEFT" || reference === "RTGS")) return reference;
  return code && code !== "0" ? instrumentTypes[code] ?? code : undefined;
}

const isCashLedger = (name: string | undefined) => /^cash(?:\s+(?:a\/c|account|in hand))?$/i.test(name ?? "");

function hasCashInstrument(row: LedgerRegisterItem) {
  return row.bankDetails?.some((detail) => billKey(ledgerInstrumentType(detail.instrumentType)) === "cash");
}

interface BankPayment {
  ledgerName?: string;
  bankName?: string;
  branch?: string;
  instrumentNo?: string;
  instrumentDate?: string;
  receiptFrom?: string;
  type?: string;
  voucherType?: string;
  amount?: string;
  voucherNo?: string;
}

function bankInstruments(
  rows: unknown,
  context: Pick<BankPayment, "ledgerName" | "receiptFrom" | "voucherNo" | "voucherType">,
): BankPayment[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((value: unknown) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const instrumentNo = paymentText(row.instrumentNo);
    const type = ledgerInstrumentType(row.instrumentType, instrumentNo);
    if (billKey(type) === "cash") return [];
    const bankName = paymentText(row.bankName) ?? paymentText(row.bankname);
    const branch = paymentText(row.branchName) ?? paymentText(row.branchname);
    if (!type && !bankName && !instrumentNo) return [];
    return [{
      ...context, bankName, branch, instrumentNo, type,
      receiptFrom: paymentText(row.payerName) ?? context.receiptFrom,
      instrumentDate: paymentText(row.instrumentDate),
      amount: paymentText(row.amount),
    }];
  });
}

export function invoiceBankPayments(
  invoice: InvoiceTransactionContext,
  transactions: ReturnType<typeof linkedInvoiceTransactions>,
  ledgers: Ledger[],
): BankPayment[] {
  const bankLedgers = ledgers.filter((ledger) =>
    /^bank(?:\s+(?:accounts?|occ|od|overdrafts?)\b|$)/i.test(ledger.group?.trim() ?? ""),
  );
  const receiptFrom = paymentText(invoice.partyName);
  const receiptLedgers = new Set(transactions
    .filter(({ row }) => isGeneratedPayment(row) && !hasCashInstrument(row))
    .map(({ row }) => paymentText(row.particular))
    .filter((name): name is string => !!name && !isCashLedger(name)));
  const receiptLedger = receiptLedgers.size === 1 ? [...receiptLedgers][0] : undefined;
  const embedded = Array.isArray(invoice.voucherLedgers) ? invoice.voucherLedgers.flatMap((value: unknown) => {
    if (!value || typeof value !== "object") return [];
    const ledger = value as Record<string, unknown>;
    const ledgerName = bankLedgers.find(({ ledger_id }) => Number(ledger_id) === Number(ledger.ledger_ID))?.name;
    const instruments = bankInstruments(ledger.bankDetails, { ledgerName: ledgerName ?? receiptLedger, receiptFrom });
    if (Array.isArray(ledger.bankDetails) && ledger.bankDetails.length > 0) return instruments;
    return ledgerName ? [{ ledgerName, receiptFrom, amount: paymentText(ledger.amount) }] : [];
  }) : [];

  const hasSavedInstruments = embedded.some((payment) => payment.type || payment.instrumentNo || payment.bankName);
  const reported = transactions.flatMap(({ row, isInvoice, allocations }) => {
    const generatedPayment = isGeneratedPayment(row);
    if (isInvoice && hasSavedInstruments && !generatedPayment) return [];
    const particular = paymentText(row.particular);
    if (generatedPayment && isCashLedger(particular)) return [];
    const ledgerName = generatedPayment ? particular
      : bankLedgers.find(({ name }) => billKey(name) === billKey(particular))?.name;
    const voucherNo = paymentText(row.billNo);
    const voucherType = paymentText(row.type);
    const context = { ledgerName, receiptFrom, voucherNo, voucherType };
    const instruments = bankInstruments(row.bankDetails, context);
    if (instruments.length || hasCashInstrument(row)) return instruments;
    if (!ledgerName || (isInvoice && embedded.length > 0)) return [];
    const amounts = allocations.length ? allocations.map(({ amount }) => amount) : [row.credit ?? row.debit];
    return amounts.map((amount) => ({ ...context, ledgerName, amount: paymentText(amount) }));
  });

  const saved = embedded.filter((payment) => !reported.some((entry) => {
    if (payment.instrumentNo && payment.instrumentDate && payment.amount) {
      return billKey(entry.instrumentNo) === billKey(payment.instrumentNo) &&
        entry.instrumentDate?.slice(0, 10) === payment.instrumentDate.slice(0, 10) &&
        Number(entry.amount) === Number(payment.amount);
    }
    return !payment.type && !payment.instrumentNo && !payment.bankName &&
      entry.ledgerName === payment.ledgerName && billKey(entry.voucherNo) === billKey(invoice.billNo);
  }));
  return [...saved, ...reported];
}
