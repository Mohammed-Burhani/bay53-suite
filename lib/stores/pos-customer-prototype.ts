/**
 * PROTOTYPE data for POS customers. Everything here is sample data held in
 * memory: it survives in-app navigation but resets on page reload. Replace with
 * posService calls (customers / pos_transactions) when wiring up the backend.
 */

import { create } from "zustand";
import type { Customer } from "@/lib/services/pos.service";
import type { ReceiptData, ReceiptItem } from "@/lib/utils/pos-print";

export type POSCustomer = Omit<Customer, "tenant_id" | "updated_at">;

export type CustomerFormValues = Omit<
  POSCustomer,
  "id" | "created_at" | "outstanding_balance"
>;

/** A counter sale receipt mapped to a customer. */
export type CustomerReceipt = Omit<ReceiptData, "storeName" | "customerName" | "customerGstin"> & {
  customerId: string;
};

/** A bill (tax invoice) raised on a customer, with its payment position. */
export type CustomerBill = CustomerReceipt & { dueDateISO: string };

export type BillStatus = "paid" | "partial" | "unpaid";

export function billStatus(bill: CustomerBill): BillStatus {
  if (bill.amountPaid >= bill.grandTotal) return "paid";
  return bill.amountPaid > 0 ? "partial" : "unpaid";
}

function item(name: string, quantity: number, price: number, gstRate: number): ReceiptItem {
  return { name, quantity, unit: "Pcs", price, discount: 0, gstRate, total: quantity * price };
}

function sale(
  customerId: string,
  invoiceNumber: string,
  dateISO: string,
  paymentMode: string,
  items: ReceiptItem[],
  paidFraction = 1
): CustomerReceipt {
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const totalGst = items.reduce((s, i) => s + (i.total * i.gstRate) / 100, 0);
  const grandTotal = subtotal + totalGst;
  return {
    customerId,
    invoiceNumber,
    dateISO,
    paymentMode,
    items,
    subtotal,
    totalDiscount: 0,
    taxableAmount: subtotal,
    cgst: totalGst / 2,
    sgst: totalGst / 2,
    igst: 0,
    totalGst,
    grandTotal,
    amountPaid: grandTotal * paidFraction,
  };
}

const SAMPLE_CUSTOMERS: POSCustomer[] = [
  {
    id: "sample-1",
    name: "Priya Sharma",
    phone: "9876543210",
    email: "priya@example.com",
    address: "12, 4th Cross, Indiranagar",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "560038",
    customer_type: "retail",
    credit_limit: 0,
    outstanding_balance: 0,
    is_active: true,
    notes: "Prefers UPI.",
    created_at: "2026-03-14T10:00:00.000Z",
  },
  {
    id: "sample-2",
    name: "Sri Ganesh Traders",
    phone: "9812345678",
    email: "accounts@example.com",
    address: "48, Market Road",
    city: "Mysuru",
    state: "Karnataka",
    pincode: "570001",
    gstin: "29ABCDE1234F1Z5",
    customer_type: "wholesale",
    credit_limit: 50000,
    outstanding_balance: 0,
    is_active: true,
    created_at: "2026-01-08T10:00:00.000Z",
  },
  {
    id: "sample-3",
    name: "Imran Khan",
    phone: "9900112233",
    city: "Bengaluru",
    state: "Karnataka",
    customer_type: "retail",
    credit_limit: 5000,
    outstanding_balance: 0,
    is_active: true,
    created_at: "2026-09-02T10:00:00.000Z",
  },
];

const SAMPLE_RECEIPTS: CustomerReceipt[] = [
  sale("sample-1", "RCPT-1042", "2026-11-28T11:20:00.000Z", "upi", [
    item("Gift Hamper - Classic", 1, 1200, 18),
    item("Greeting Card", 2, 80, 12),
  ]),
  sale("sample-1", "RCPT-0987", "2026-10-12T16:05:00.000Z", "cash", [
    item("Scented Candle Set", 1, 650, 18),
  ]),
  sale("sample-2", "RCPT-1017", "2026-11-19T09:45:00.000Z", "bank_transfer", [
    item("Gift Wrap Roll", 40, 45, 12),
  ]),
  sale("sample-3", "RCPT-1031", "2026-11-23T18:30:00.000Z", "card", [
    item("Photo Frame", 2, 499, 18),
  ]),
];

const bill = (receipt: CustomerReceipt, dueDateISO: string): CustomerBill => ({
  ...receipt,
  dueDateISO,
});

const SAMPLE_BILLS: CustomerBill[] = [
  bill(
    sale("sample-2", "INV-2026-0311", "2026-11-25T10:00:00.000Z", "credit", [
      item("Gift Hamper - Premium", 10, 1850, 18),
    ], 0.4),
    "2026-12-25T00:00:00.000Z"
  ),
  bill(
    sale("sample-2", "INV-2026-0274", "2026-10-30T10:00:00.000Z", "bank_transfer", [
      item("Scented Candle Set", 20, 600, 18),
    ]),
    "2026-11-29T00:00:00.000Z"
  ),
  bill(
    sale("sample-3", "INV-2026-0298", "2026-11-15T10:00:00.000Z", "credit", [
      item("Party Decoration Kit", 1, 2200, 18),
    ], 0),
    "2026-12-15T00:00:00.000Z"
  ),
];

interface PrototypeState {
  customers: POSCustomer[];
  receipts: CustomerReceipt[];
  bills: CustomerBill[];
  addCustomer: (values: CustomerFormValues) => POSCustomer;
  updateCustomer: (id: string, values: CustomerFormValues) => void;
  deleteCustomer: (id: string) => void;
  addReceipt: (receipt: CustomerReceipt) => void;
}

export const usePOSCustomerPrototype = create<PrototypeState>((set) => ({
  customers: SAMPLE_CUSTOMERS,
  receipts: SAMPLE_RECEIPTS,
  bills: SAMPLE_BILLS,
  addCustomer: (values) => {
    const customer: POSCustomer = {
      ...values,
      id: `proto-${Date.now()}`,
      outstanding_balance: 0,
      created_at: new Date().toISOString(),
    };
    set((s) => ({ customers: [customer, ...s.customers] }));
    return customer;
  },
  updateCustomer: (id, values) =>
    set((s) => ({
      customers: s.customers.map((c) => (c.id === id ? { ...c, ...values } : c)),
    })),
  deleteCustomer: (id) =>
    set((s) => ({ customers: s.customers.filter((c) => c.id !== id) })),
  addReceipt: (receipt) => set((s) => ({ receipts: [receipt, ...s.receipts] })),
}));

/** Unpaid amount across a customer's bills. */
export function outstandingFor(bills: CustomerBill[], customerId: string): number {
  return bills
    .filter((b) => b.customerId === customerId)
    .reduce((sum, b) => sum + Math.max(0, b.grandTotal - b.amountPaid), 0);
}
