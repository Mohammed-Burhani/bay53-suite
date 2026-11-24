import type { CurrentStockItem, StockPlace } from "@/lib/types/reports.types";

export function stockQuantity(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (String(value).trim() === "") return null;
  const quantity = Number(value);
  return Number.isFinite(quantity) ? quantity : null;
}

export function stockAtPlace(row: CurrentStockItem, place: StockPlace, scoped = false) {
  const names = [place.code, place.name].map((value) => value?.trim().toLowerCase()).filter(Boolean);
  const column = Object.keys(row).find((key) => names.includes(key.trim().toLowerCase()));
  return stockQuantity(column ? row[column] : scoped && place.sp_ID !== 0 ? row.total : null);
}

export function stockQuantities(row: CurrentStockItem) {
  return {
    ordered: stockQuantity(row.orderedStock ?? row.orderedQty),
    blocked: stockQuantity(row.blockedStock ?? row.blockedQty),
    reference: stockQuantity(row.refQty),
  };
}
