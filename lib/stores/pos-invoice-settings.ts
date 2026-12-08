/** PROTOTYPE: POS invoice settings, saved per tenant in this browser. */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { format } from "date-fns";

export const GST_RATES = [5, 12, 18, 21, 40] as const;

export interface InvoiceSettingsValues {
  prefix: string;
  startNumber: number;
  numberFormat: "prefix-number" | "prefix-year-number" | "prefix-month-number" | "year-prefix-number";
  padding: number;
  resetAnnually: boolean;
  gstSupply: "intra" | "inter";
  gstRate: number;
  /** Charge gstRate on every item instead of each product's own rate. */
  gstApplyToAll: boolean;
  showLogo: boolean;
  showGstin: boolean;
  showHsn: boolean;
  showItemDiscount: boolean;
  showBankDetails: boolean;
  showTerms: boolean;
  template: string;
  terms: string;
  notes: string;
  paymentTerms: string;
  paymentMode: string;
  allowPartialPayments: boolean;
}

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettingsValues = {
  prefix: "INV",
  startNumber: 1,
  numberFormat: "prefix-year-number",
  padding: 3,
  resetAnnually: false,
  gstSupply: "intra",
  gstRate: 18,
  gstApplyToAll: true,
  showLogo: true,
  showGstin: true,
  showHsn: true,
  showItemDiscount: true,
  showBankDetails: true,
  showTerms: true,
  template: "standard",
  terms:
    "1. Payment is due within 30 days of invoice date.\n2. Late payments may incur additional charges.\n3. Goods once sold will not be taken back.\n4. Subject to local jurisdiction.",
  notes: "Thank you for your business!",
  paymentTerms: "30",
  paymentMode: "cash",
  allowPartialPayments: true,
};

export function formatInvoiceNumber(
  settings: Pick<InvoiceSettingsValues, "prefix" | "numberFormat" | "padding">,
  serial: number,
  date: Date
) {
  const prefix = settings.prefix.trim() || "INV";
  const number = String(serial).padStart(settings.padding, "0");
  switch (settings.numberFormat) {
    case "prefix-number":
      return `${prefix}-${number}`;
    case "prefix-month-number":
      return `${prefix}-${format(date, "MMyy")}-${number}`;
    case "year-prefix-number":
      return `${format(date, "yyyy")}-${prefix}-${number}`;
    default:
      return `${prefix}-${format(date, "yyyy")}-${number}`;
  }
}

/** Indian fiscal year starts in April. */
export const fiscalYear = (date: Date) =>
  date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;

interface SettingsState {
  byTenant: Record<string, InvoiceSettingsValues>;
  save: (tenantId: string, values: InvoiceSettingsValues) => void;
}

export const usePOSInvoiceSettings = create<SettingsState>()(
  persist(
    (set) => ({
      byTenant: {},
      save: (tenantId, values) => set((s) => ({ byTenant: { ...s.byTenant, [tenantId]: values } })),
    }),
    { name: "pos-invoice-settings-prototype" }
  )
);
