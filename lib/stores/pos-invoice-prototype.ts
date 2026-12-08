/**
 * PROTOTYPE store for invoices generated from POS receipts. There is no invoice
 * table yet, so they are kept in this browser's localStorage, tagged by tenant.
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ReceiptData, ReceiptItem } from "@/lib/utils/pos-print";
import {
  DEFAULT_INVOICE_SETTINGS,
  fiscalYear,
  formatInvoiceNumber,
  usePOSInvoiceSettings,
} from "@/lib/stores/pos-invoice-settings";

export type InvoiceItem = ReceiptItem & {
  hsn?: string;
  /** Value GST was charged on, after any bill-level discount. */
  taxable?: number;
  interState?: boolean;
};

/** Seller details printed on the tax invoice. */
export interface BusinessDetails {
  name: string;
  address: string;
  gstin: string;
  phone: string;
}

export type InvoiceDraft = Omit<ReceiptData, "invoiceNumber" | "dateISO" | "items"> & {
  items: InvoiceItem[];
};

export interface POSInvoice extends ReceiptData {
  id: string;
  tenantId: string;
  items: InvoiceItem[];
  /** Set when cancelled; the invoice is kept for the record. */
  cancelled?: { atISO: string; reason: string };
  receipts: { id: string; number: string; grandTotal: number }[];
}

const AMOUNT_KEYS = [
  "subtotal",
  "totalDiscount",
  "taxableAmount",
  "cgst",
  "sgst",
  "igst",
  "totalGst",
  "grandTotal",
  "amountPaid",
] as const;

/** Note on each item how its receipt was taxed. */
function withTaxDetail(receipt: ReceiptData & { items: InvoiceItem[] }): InvoiceItem[] {
  const lines = receipt.items.reduce((sum, i) => sum + i.total, 0);
  const fullTax = receipt.items.reduce((sum, i) => sum + (i.total * i.gstRate) / 100, 0);
  // Older receipts charged GST before the bill discount; keep what they charged.
  const taxedInFull = Math.abs(fullTax - receipt.totalGst) < 0.05;
  const share = taxedInFull || lines === 0 ? 1 : receipt.taxableAmount / lines;
  return receipt.items.map((i) => ({ ...i, taxable: i.total * share, interState: receipt.igst > 0 }));
}

/** Merge receipts into one invoice body; identical items become a single line. */
export function combineReceipts(
  receipts: (ReceiptData & { items: InvoiceItem[] })[]
): Omit<InvoiceDraft, "storeName"> {
  const lines = new Map<string, InvoiceItem>();
  for (const item of receipts.flatMap(withTaxDetail)) {
    const key = [item.name, item.unit, item.price, item.gstRate, item.hsn, item.interState].join("|");
    const line = lines.get(key);
    if (line) {
      line.quantity += item.quantity;
      line.discount += item.discount;
      line.total += item.total;
      line.taxable = (line.taxable ?? 0) + (item.taxable ?? item.total);
    } else {
      lines.set(key, { ...item });
    }
  }

  const amounts = Object.fromEntries(
    AMOUNT_KEYS.map((key) => [key, receipts.reduce((sum, r) => sum + r[key], 0)])
  ) as Record<(typeof AMOUNT_KEYS)[number], number>;

  const shared = (values: string[], otherwise: string) =>
    new Set(values).size === 1 ? values[0] : otherwise;

  return {
    ...amounts,
    items: [...lines.values()],
    customerName: shared(receipts.map((r) => r.customerName), "Multiple Customers"),
    paymentMode: shared(receipts.map((r) => r.paymentMode), "mixed"),
  };
}

/** Tax per GST rate and supply type. */
export function taxBreakdown(invoice: Pick<InvoiceDraft, "items" | "igst">) {
  const groups = new Map<string, { rate: number; interState: boolean; taxable: number }>();
  for (const item of invoice.items) {
    const interState = item.interState ?? invoice.igst > 0;
    const key = `${item.gstRate}|${interState}`;
    const group = groups.get(key) ?? { rate: item.gstRate, interState, taxable: 0 };
    group.taxable += item.taxable ?? item.total;
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.rate - b.rate)
    .map(({ rate, interState, taxable }) => {
      const tax = (taxable * rate) / 100;
      return {
        rate,
        taxable,
        cgst: interState ? 0 : tax / 2,
        sgst: interState ? 0 : tax / 2,
        igst: interState ? tax : 0,
        tax,
      };
    });
}

/** Bill-level discount given at the counter, on top of per-item discounts. */
export function extraDiscount(invoice: Pick<InvoiceDraft, "items" | "taxableAmount">) {
  const lines = invoice.items.reduce((sum, i) => sum + i.total, 0);
  return Math.max(0, Math.round((lines - invoice.taxableAmount) * 100) / 100);
}

interface InvoiceState {
  invoices: POSInvoice[];
  /** Last serial number used, per tenant. Numbers are never reused. */
  lastSerial: Record<string, number>;
  business: Record<string, BusinessDetails>;
  setBusiness: (tenantId: string, details: BusinessDetails) => void;
  addInvoice: (invoice: InvoiceDraft & Pick<POSInvoice, "tenantId" | "receipts">) => POSInvoice;
  cancelInvoice: (id: string, reason: string) => void;
  /** Undo a cancellation. Throws if its receipts are now on another invoice. */
  restoreInvoice: (id: string) => void;
}

export const usePOSInvoicePrototype = create<InvoiceState>()(
  persist(
    (set, get) => ({
      invoices: [],
      lastSerial: {},
      business: {},
      setBusiness: (tenantId, details) =>
        set((s) => ({ business: { ...s.business, [tenantId]: details } })),
      addInvoice: (draft) => {
        const mine = get().invoices.filter((i) => i.tenantId === draft.tenantId);
        const taken = new Set(
          mine.filter((i) => !i.cancelled).flatMap((i) => i.receipts.map((r) => r.id))
        );
        if (draft.receipts.some((r) => taken.has(r.id))) {
          throw new Error("One of these receipts is already invoiced");
        }
        const now = new Date();
        const settings = {
          ...DEFAULT_INVOICE_SETTINGS,
          ...usePOSInvoiceSettings.getState().byTenant[draft.tenantId],
        };
        const key = settings.resetAnnually ? `${draft.tenantId}:${fiscalYear(now)}` : draft.tenantId;
        const last = get().lastSerial[key] ?? (settings.resetAnnually ? 0 : mine.length);
        let serial = Math.max(last + 1, settings.startNumber);
        // Never issue a number twice, whatever the format settings are.
        const used = new Set(mine.map((i) => i.invoiceNumber));
        while (used.has(formatInvoiceNumber(settings, serial, now))) serial++;
        const invoice: POSInvoice = {
          ...draft,
          id: `${draft.tenantId}-${now.getTime()}`,
          invoiceNumber: formatInvoiceNumber(settings, serial, now),
          dateISO: now.toISOString(),
        };
        set((s) => ({
          invoices: [invoice, ...s.invoices],
          lastSerial: { ...s.lastSerial, [key]: serial },
        }));
        return invoice;
      },
      restoreInvoice: (id) => {
        const invoice = get().invoices.find((i) => i.id === id);
        if (!invoice?.cancelled) return;
        const mine = new Set(invoice.receipts.map((r) => r.id));
        const clash = get().invoices.find(
          (i) => i.id !== id && !i.cancelled && i.receipts.some((r) => mine.has(r.id))
        );
        if (clash) {
          throw new Error(`Its receipts are now on ${clash.invoiceNumber}. Cancel that one first.`);
        }
        set((s) => ({
          invoices: s.invoices.map((i) => (i.id === id ? { ...i, cancelled: undefined } : i)),
        }));
      },
      cancelInvoice: (id, reason) =>
        set((s) => ({
          invoices: s.invoices.map((i) =>
            i.id === id ? { ...i, cancelled: { atISO: new Date().toISOString(), reason } } : i
          ),
        })),
    }),
    { name: "pos-invoices-prototype" }
  )
);
