import type { InvoiceCreateExtraCharge, InvoiceCreateItemDetail, InvoiceCreateItemSubDetail as ItemSubDetail } from "@/lib/types/invoice.types";
import { round2, type ComputedCharge } from "./extra-charges";

export interface LineItem {
  tempId: string;
  // Core
  item_ID: number;
  invDetID: number;
  invCode: number;
  itemName: string;
  stockItemName?: string;
  hsnNo?: string | null;
  lastPurchaseRate?: number;
  sno: number;
  // Quantities & rates
  std_Qty: number;
  conv_Qty: number;
  conv_Unit: number;
  std_Rate: number;
  conv_Rate: number;
  cost_Rate: number;
  // Discounts
  discount1: number;
  discount2: number;
  discount3: number;
  rateDiscount: number;
  amount: number; // taxable after discounts
  // GST
  vatPer: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  // Descriptions
  mfrItemName: string;
  itemDescription: string;
  // Weights & logistics
  vehicleWeigth: number;
  emptyBoxWeigth: number;
  totalWeigth: number;
  emptyBoxes: number;
  rackId: number;
  // Stock
  stockPlaceId: number | null;
  stockDirection?: 1 | -1;
  inventoryMoved: number;
  currentStck: number;
  unitName?: string;
  conversion: number;
  // Sub-details
  invoiceItemSubDetail: ItemSubDetail[];
}

export const decimal = (value: number) => Number(value.toPrecision(12));

export function emptyLineItem(tempId: string): LineItem {
  return {
    tempId, item_ID: 0, invDetID: 0, invCode: 0, itemName: "", sno: 0,
    std_Qty: 1, conv_Qty: 1, conv_Unit: 0, std_Rate: 0, conv_Rate: 0, cost_Rate: 0,
    discount1: 0, discount2: 0, discount3: 0, rateDiscount: 0, amount: 0,
    vatPer: 0, cgstPercent: 0, cgstAmount: 0, sgstPercent: 0, sgstAmount: 0,
    igstPercent: 0, igstAmount: 0,
    mfrItemName: "", itemDescription: "",
    vehicleWeigth: 0, emptyBoxWeigth: 0, totalWeigth: 0, emptyBoxes: 0, rackId: 0,
    stockPlaceId: null, inventoryMoved: 0, currentStck: 0, conversion: 1,
    invoiceItemSubDetail: [],
  };
}

function calcNetAmount(qty: number, rate: number, d1: number, d2: number, d3: number): number {
  const gross = qty * rate;
  const afterD1 = gross - (gross * d1) / 100;
  const afterD2 = afterD1 - (afterD1 * d2) / 100;
  const afterD3 = afterD2 - (afterD2 * d3) / 100;
  return round2(afterD3);
}

// Recompute a line item's taxable amount + GST split
// (intra-state: CGST+SGST half each, inter-state: all IGST)
export function applyAmounts(li: LineItem, interState: boolean): LineItem {
  const net = calcNetAmount(li.std_Qty, li.std_Rate, li.discount1, li.discount2, li.discount3);
  li.amount = net;
  if (interState) {
    li.cgstPercent = 0;
    li.sgstPercent = 0;
    li.igstPercent = li.vatPer;
    li.cgstAmount = 0;
    li.sgstAmount = 0;
    li.igstAmount = round2((net * li.vatPer) / 100);
  } else {
    li.cgstPercent = li.vatPer / 2;
    li.sgstPercent = li.vatPer / 2;
    li.igstPercent = 0;
    li.cgstAmount = round2((net * li.cgstPercent) / 100);
    li.sgstAmount = li.cgstAmount;
    li.igstAmount = 0;
  }
  // When there's no conversion unit, the backend stores & validates the conversion
  // qty/rate/factor as equal to the standard ones (confirmed from /Invoice/GetById).
  if (li.conv_Unit === 0) li.conversion = 1;
  const factor = li.conversion > 0 ? li.conversion : 1;
  li.conv_Qty = decimal(li.std_Qty / factor);
  li.conv_Rate = decimal(li.std_Rate * factor);
  return li;
}

function buildStockSubDetail(li: LineItem, invType: number, movementEffect: number | undefined): ItemSubDetail[] {
  const existing = (li.invoiceItemSubDetail ?? []).filter((sd) => sd.qty > 0);
  const effect = movementEffect ?? (invType === 3 || invType === 9 ? 1 : -1);
  if (existing.length === 1 && !existing[0].new0_Against1 && !existing[0].refName && !existing[0].subDetIdRef) {
    return [{ ...existing[0], qty: li.std_Qty, conversion: li.conversion || 1, effect: movementEffect ?? existing[0].effect }];
  }
  if (existing.length > 0) {
    return existing; // edit mode — send back the restored entries
  }
  return [{
    id: 0, sessionId: "",
    subDetId: 0, invDetId: 0,
    new0_Against1: false,
    qty: li.std_Qty,
    effect,
    invCode: 0, refName: "",
    invType,
    subDetIdRef: 0,
    conversion: li.conversion || 1,
  }];
}

export function invoiceItemDetails(
  lineItems: LineItem[], invType: number, spCode: number | null, movementEffect?: number, choosesDirection = false,
): InvoiceCreateItemDetail[] {
  return lineItems.map((li, idx) => ({
    id: 0, sessionId: "", invDetID: li.invDetID, invCode: li.invCode, sno: idx + 1,
    item_ID: li.item_ID, sp_Code: li.stockPlaceId ?? spCode ?? 0,
    mfrItemName: li.mfrItemName, invType,
    std_Qty: li.std_Qty, conv_Qty: li.conv_Qty, conv_Unit: li.conv_Unit,
    std_Rate: li.std_Rate, conv_Rate: li.conv_Rate,
    vatPer: li.vatPer,
    discount1: li.discount1, discount2: li.discount2, discount3: li.discount3,
    amount: li.amount, cost_Rate: li.cost_Rate,
    itemDescription: li.itemDescription,
    inventoryMoved: li.inventoryMoved, rateDiscount: li.rateDiscount,
    cgstPercent: li.cgstPercent, cgstAmount: li.cgstAmount,
    sgstPercent: li.sgstPercent, sgstAmount: li.sgstAmount,
    igstPercent: li.igstPercent, igstAmount: li.igstAmount,
    vehicleWeigth: li.vehicleWeigth, emptyBoxWeigth: li.emptyBoxWeigth,
    totalWeigth: li.totalWeigth, emptyBoxes: li.emptyBoxes, rackId: li.rackId,
    invoiceItemSubDetail: buildStockSubDetail(li, invType, movementEffect ?? (choosesDirection ? li.stockDirection : undefined))
      .map((sd) => ({ ...sd, sessionId: "" })),
    currentStck: li.currentStck, conversion: li.conversion || 1,
  }));
}

export function invoiceExtraCharges(rows: ComputedCharge[]): InvoiceCreateExtraCharge[] {
  return rows
    .filter((r) => r.enabled && r.amount > 0)
    .map((r) => ({
      id: 0, sessionId: "", extra_Charge_ID: r.id,
      taxType: Number(r.master.taxType ?? r.master.tax_Type ?? 0),
      perVal: r.percentBased ? r.percent : 0,
      charges: r.amount,
      cstPer: 0,
      vatPer: r.gstKind ? 0 : r.master.taxPercent ?? 0,
      amount: r.amount,
      effectOnTotal: r.sign,
      vatAssessValue: 0,
      taxEffect: r.master.vatEffect ?? true,
    }));
}
