import { billGstinKey, type BillParty, type BillLine } from "./bill";
import type { Ledger, Item } from "@/lib/types/reports.types";

export type PartyRecord = Ledger & { area?: string; city?: string; pinCode?: string };
export type Candidate<T> = { record: T; exact: boolean; differences: string[] };
export type BillItemRecord = Pick<Item, "item_ID" | "name" | "item_CodeTxt" | "hsnNo" | "std_Unit"
  | "std_Sell_Rate" | "last_PurchaseRate" | "avg_PurchaseRate" | "vatPer"> & {
    isActive?: boolean; hsnSacNo?: string | null; particular?: string | null;
  };

const normalize = (value: unknown) => String(value ?? "").normalize("NFKC").trim().toUpperCase().replace(/\s+/g, " ");
const words = (value: unknown) => normalize(value).replace(/[.,\s]+/g, "");
const partyAddress = (address?: string | null, area?: string | null, city?: string | null, pin?: string | null) =>
  words([address, words(area) === words(city) ? "" : area, city, pin].join(" "));
// These keys are persisted with item choices in IndexedDB. Keep aliases for
// comparison separate so older drafts retain their original selections.
const draftUnit = (value: string) => {
  const name = words(value);
  if (/^(L|LTRS?|LITRES?|LITERS?)$/.test(name)) return "LTR";
  if (/^(KG|KGS|KILOGRAMS?)$/.test(name)) return "KG";
  if (/^(PCS?|PIECES?)$/.test(name)) return "PC";
  return name;
};
const unit = (value: string) => {
  const name = draftUnit(value);
  if (/^(NOS?|EA|EACH|UNITS?)$/.test(name)) return "PC";
  if (/^(M|MTRS?|METRES?|METERS?)$/.test(name)) return "M";
  return name;
};

export function partyCandidate(party: BillParty, record: PartyRecord): Candidate<PartyRecord> | null {
  const sameName = words(party.name) === words(record.name);
  const sameGst = !!billGstinKey(party.gstin) && billGstinKey(party.gstin) === billGstinKey(record.gstNo);
  if (!sameName && !sameGst) return null;
  const differences: string[] = [];
  if (!sameName) differences.push("name");
  if (billGstinKey(party.gstin) !== billGstinKey(record.gstNo)) differences.push("GSTIN");
  const address = partyAddress(party.address, party.area, party.city, party.pin);
  const saved = partyAddress(record.address, record.area, record.city, record.pinCode);
  if (!address || address !== saved) differences.push("address");
  if (record.lock_Freeze) differences.push("locked");
  return { record, exact: !differences.length, differences };
}

export function sameBillUnit(a: string, b: string) {
  return unit(a) === unit(b);
}

export function billItemRate(item: BillItemRecord, purchase: boolean) {
  return purchase ? item.last_PurchaseRate || item.avg_PurchaseRate : item.std_Sell_Rate;
}

export function fillBillItemFields(line: BillLine, item: BillItemRecord, purchase: boolean): BillLine {
  const rate = billItemRate(item, purchase);
  return {
    ...line,
    name: line.name.trim() ? line.name : item.name,
    sku: line.sku.trim() ? line.sku : item.item_CodeTxt ?? "",
    hsn: line.hsn.trim() ? line.hsn : item.hsnNo ?? "",
    unit: line.unit.trim() ? line.unit : item.std_Unit,
    rate: line.rate.trim() ? line.rate : Number.isFinite(rate) && rate > 0 ? String(rate) : "",
    gst: line.gst.trim() ? line.gst : Number.isFinite(item.vatPer) ? String(item.vatPer) : "",
  };
}

export function billItemNameKey(name?: string | null) {
  // Preserve numeric boundaries (e.g. "12 34" and "1234" are distinct).
  return normalize(name).replace(/[–—]/g, "-").replace(/(?<!\d) | (?!\d)/g, "");
}

export function billSkuKey(value?: string | null) {
  return normalize(value).replace(/\s*([/-])\s*/g, "$1");
}

export function productCandidate(line: BillLine, record: BillItemRecord, purchase: boolean): Candidate<BillItemRecord> | null {
  const name = billItemNameKey(line.name);
  const sameName = !!name && (name === billItemNameKey(record.name) || name === billItemNameKey(record.particular));
  const sameSku = !!billSkuKey(line.sku) && billSkuKey(line.sku) === billSkuKey(record.item_CodeTxt);
  if (!sameName && !sameSku) return null;
  const differences: string[] = [];
  if (line.sku.trim() && !sameSku) differences.push("SKU");
  if (line.hsn.trim() && normalize(line.hsn).replace(/\s/g, "") !== normalize(record.hsnNo).replace(/\s/g, "")) differences.push("HSN");
  if (!sameBillUnit(line.unit, record.std_Unit)) differences.push("unit");
  if (line.gst && Number(line.gst) !== Number(record.vatPer ?? NaN)) differences.push("GST");
  const rate = billItemRate(record, purchase);
  if (Number(line.rate) !== Number(rate ?? NaN)) differences.push("price");
  return { record, exact: !differences.length, differences };
}

export function productKey(line: BillLine) {
  return JSON.stringify([normalize(line.name), normalize(line.sku), normalize(line.hsn),
    draftUnit(line.unit), line.rate.trim() ? Number(line.rate) : "", line.gst.trim() ? Number(line.gst) : ""]);
}

export function canCreateBillItem(line: BillLine, candidates: Candidate<BillItemRecord>[]) {
  const sku = billSkuKey(line.sku);
  return !candidates.some(({ exact, record }) => exact || (sku && billSkuKey(record.item_CodeTxt) === sku));
}

export function canChooseBillItem(candidate: Candidate<BillItemRecord>) {
  return candidate.differences.every((difference) => difference === "price"
    || (difference === "HSN" && !candidate.record.hsnNo)
    || (difference === "GST" && !Number.isFinite(candidate.record.vatPer)));
}

export function suggestedId<T>(candidates: Candidate<T>[], getId: (record: T) => number) {
  const matches = candidates.filter((candidate) => candidate.exact);
  if (matches.length === 1) return getId(matches[0].record);
  return matches.length ? null : 0;
}
