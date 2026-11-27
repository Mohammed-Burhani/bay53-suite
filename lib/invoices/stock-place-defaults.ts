import { auth } from "@/lib/auth";

export type StockPlaceUse = "sales" | "purchase" | "stock";

function storageKey() {
  const session = auth.getSession();
  if (!session?.company || !session.user) return null;
  return `bay53:stock-place-defaults:${session.company.id}:${session.company.shortCode}:${session.user.user_ID}`;
}

export function readStockPlaceDefaults(): Partial<Record<StockPlaceUse, number>> {
  const key = storageKey();
  if (!key) return {};
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function saveStockPlaceDefaults(defaults: Partial<Record<StockPlaceUse, number>>) {
  const key = storageKey();
  if (!key) throw new Error("Session expired");
  localStorage.setItem(key, JSON.stringify(defaults));
}
