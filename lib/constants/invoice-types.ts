import type { InvoiceType } from "@/lib/types/reports.types";

// Type IDs used by the ERP's sales, purchase and stock routes.
export const INVOICE_TYPE_OPTIONS: Pick<InvoiceType, "invTypeId" | "typeName">[] = [
  { invTypeId: 1, typeName: "Sales Invoice" },
  { invTypeId: 2, typeName: "Cash Invoice" },
  { invTypeId: 3, typeName: "Sales Return" },
  { invTypeId: 4, typeName: "Sales Quotation" },
  { invTypeId: 5, typeName: "Sales Order" },
  { invTypeId: 6, typeName: "Proforma Invoice" },
  { invTypeId: 7, typeName: "Sales Challan" },
  { invTypeId: 8, typeName: "Purchase Order" },
  { invTypeId: 9, typeName: "Purchase Invoice" },
  { invTypeId: 10, typeName: "Purchase Return" },
  { invTypeId: 12, typeName: "Opening Stock" },
  { invTypeId: 13, typeName: "Stock In" },
  { invTypeId: 14, typeName: "Stock Out" },
  { invTypeId: 15, typeName: "Stock Adjustment" },
  { invTypeId: 21, typeName: "Absolute Stock" },
  { invTypeId: 23, typeName: "Sales Enquiry" },
];
