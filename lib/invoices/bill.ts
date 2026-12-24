import { round2 } from "./extra-charges";

export const billFormats = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const maxBillBytes = 10 * 1024 * 1024;

export const emptyParty = { name: "", gstin: "", address: "", area: "", city: "", pin: "" };
export const emptyLine = { name: "", description: "", sku: "", hsn: "", unit: "", quantity: "", rate: "", gst: "", discount: "", stockDirection: "" };
export const emptyHeader = {
  number: "", date: "", orderNumber: "", orderDate: "", payment: "", dueDays: "",
  shipTo: "", shipAddress: "", supply: "", total: "", notes: "", question: "",
};

export type BillParty = typeof emptyParty;
export type BillLine = typeof emptyLine;
export type Bill = typeof emptyHeader & { buyer: BillParty; seller: BillParty; lines: BillLine[] };

function readFields<T extends Record<string, string>>(template: T, value: unknown): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid bill fields");
  const fields = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(template).map((key) => {
    const field = fields[key] ?? "";
    if (typeof field !== "string" || field.length > 2000) throw new Error("Invalid field");
    return [key, field.trim()];
  })) as T;
}

export function parseBill(value: unknown): Bill {
  const data = value as Partial<Bill> | null;
  if (!data || !Array.isArray(data.lines) || !data.lines.length || data.lines.length > 200) {
    throw new Error("Expected one document with 1–200 lines");
  }
  return {
    ...readFields(emptyHeader, data),
    buyer: readFields(emptyParty, data.buyer),
    seller: readFields(emptyParty, data.seller),
    lines: data.lines.map((line) => readFields(emptyLine, line)),
  };
}

export function billTotal(lines: BillLine[], interState: boolean) {
  return round2(lines.reduce((sum, line) => {
    const net = round2(Number(line.quantity) * Number(line.rate) * (1 - Number(line.discount) / 100));
    const tax = interState ? round2(net * Number(line.gst) / 100) : 2 * round2(net * Number(line.gst) / 200);
    return sum + net + tax;
  }, 0));
}

function validDate(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export function isBillGstin(value: string) {
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i.test(value);
}

export function billQuestion(bill: Bill, party: BillParty | null, hasSelectedParty = false) {
  if (!bill.number.trim()) return "What number appears on the original document?";
  if (!validDate(bill.date)) return "What is the document date?";
  if (bill.orderDate && !validDate(bill.orderDate)) return "What is the correct order date?";
  if (!hasSelectedParty && party && !party.name.trim()) return "Which party is this document for?";
  if (!hasSelectedParty && party && !party.address.trim()) return "What is the billing address for this party?";
  if (!hasSelectedParty && party?.gstin && !isBillGstin(party.gstin)) {
    return "Please check the party’s 15-character GSTIN.";
  }
  if (bill.dueDays && !/^\d{1,4}$/.test(bill.dueDays)) return "How many days of credit are allowed?";
  if (bill.total && !/^\d+(\.\d{1,2})?$/.test(bill.total)) return "What is the printed total?";
  if (!bill.lines.length) return "Add at least one item.";
  for (const [index, line] of bill.lines.entries()) {
    const label = "Line " + (index + 1);
    if (!line.name.trim() || !line.unit.trim()) return label + " needs an item name and unit.";
    for (const field of ["quantity", "rate", "gst", "discount"] as const) {
      const value = line[field];
      if (!value && (field === "discount" || (!party && field === "gst"))) continue;
      if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value))
        || (field === "quantity" && Number(value) <= 0)
        || (["gst", "discount"].includes(field) && Number(value) > 100)) {
        return label + " needs a valid " + (field === "gst" ? "GST percentage" : field) + ".";
      }
    }
  }
  if (party && bill.lines.some((line) => Number(line.gst)) && !["intra", "inter"].includes(bill.supply)) {
    return "Does the document show CGST and SGST, or IGST?";
  }
  return "";
}
