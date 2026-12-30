import { getActiveRules } from "@/lib/invoice-validation";
import type { InvoiceCreatePayload } from "@/lib/types/invoice.types";
import type { ExtraCharge } from "@/lib/types/master.types";
import type { Bill } from "./bill";
import type { ImportResult } from "./bill-import";
import { computeCharges, gstKindOf, INVOICE_AMOUNT_PRECISION, round2, type ChargeInput } from "./extra-charges";
import { applyAmounts, emptyLineItem, invoiceExtraCharges, invoiceItemDetails } from "./invoice-payload";
import { isPurchaseSide } from "./quick-add";

export const paymentModes = ["Credit", "Cash", "Bank", "Adjust"];

export function printedInvoiceNumber(billNumber: string): number | undefined {
  const suffix = billNumber.slice(billNumber.lastIndexOf("/") + 1).trim();
  return /^\d+$/.test(suffix) ? Number(suffix) : undefined;
}

export function billStockSettings(type: number, configuredEffect?: number) {
  const movement = [13, 14, 15].includes(type);
  const fixedEffect = (type === 13 && configuredEffect === 1) || (type === 14 && configuredEffect === -1)
    || (type === 15 && (configuredEffect === 1 || configuredEffect === -1))
    ? configuredEffect : undefined;
  return { movement, fixedEffect, perLine: type === 15 && configuredEffect === 0 };
}

export function isDeliveryCharge(charge: ExtraCharge) {
  return /\b(delivery|freight|shipping|transport(?:ation)?|courier|carriage)\b/i.test(charge.name);
}

function resolveDelivery(bill: Bill, charges: ExtraCharge[], inputs: Record<number, ChargeInput>) {
  const amount = Number(bill.deliveryAmount || 0);
  const choices = charges.filter((charge) => !charge.percentBased && charge.isPositiveEffect !== false && !gstKindOf(charge));
  const matches = choices.filter(isDeliveryCharge);
  const master = bill.deliveryChargeId != null ? choices.find((charge) => charge.extraCharges_ID === bill.deliveryChargeId)
    : matches.length === 1 ? matches[0] : undefined;
  let issue = "";
  if (amount === 0) return { inputs, choices, master: undefined, issue };
  if (!Number.isFinite(amount) || amount < 0 || round2(amount) !== amount) {
    issue = "Check the delivery amount. Enter a positive amount with up to two decimal places.";
  } else if (!master) {
    issue = choices.length ? "Choose the ERP extra charge for delivery." : "Configure a fixed delivery charge in ERP Extra Charges.";
  } else if (charges.some((charge) => inputs[charge.extraCharges_ID]?.enabled &&
    (isDeliveryCharge(charge) || charge.extraCharges_ID === master.extraCharges_ID))) {
    issue = "Delivery is also in Extra charges. Remove the duplicate or clear the delivery amount.";
  }
  if (issue || !master) return { inputs, choices, master, issue };
  return { choices, master, issue, inputs: {
    ...inputs, [master.extraCharges_ID]: { enabled: true, amount, percent: 0 },
  } };
}

export function calculateBillPosting(bill: Bill, type: number, charges: ExtraCharge[],
  chargeInputs: Record<number, ChargeInput>, stockEffect?: number) {
  const stock = billStockSettings(type, stockEffect);
  const interState = bill.supply === "inter";
  const lines = bill.lines.map((line, index) => applyAmounts({
    ...emptyLineItem(String(index)),
    itemDescription: [line.name, line.description].filter(Boolean).join(" · "),
    std_Qty: Number(line.quantity),
    std_Rate: Number(line.rate),
    discount1: Number(line.discount),
    vatPer: stock.movement ? 0 : Number(line.gst),
    stockDirection: stock.perLine ? line.stockDirection === "in" ? 1 : line.stockDirection === "out" ? -1 : undefined : undefined,
  }, interState));
  const items = lines.reduce((sum, line) => ({
    taxable: sum.taxable + line.amount,
    cgst: sum.cgst + line.cgstAmount,
    sgst: sum.sgst + line.sgstAmount,
    igst: sum.igst + line.igstAmount,
    interState,
  }), { taxable: 0, cgst: 0, sgst: 0, igst: 0, interState });
  items.taxable = round2(items.taxable);
  const inputs = { ...chargeInputs };
  const uploadCharges = charges.map((charge) => {
    if (gstKindOf(charge)) return charge;
    const input = inputs[charge.extraCharges_ID];
    // Earlier drafts stored a percentage of the item subtotal.
    if (charge.percentBased && input?.percent) {
      inputs[charge.extraCharges_ID] = { ...input, percent: 0, amount: round2(items.taxable * input.percent / 100) };
    }
    return { ...charge, percentBased: false, taxPercent: 0, vatEffect: false };
  });
  const delivery = resolveDelivery(stock.movement ? { ...bill, deliveryAmount: "" } : bill, uploadCharges, inputs);
  const unrounded = computeCharges(uploadCharges, delivery.inputs, items, false);
  const printed = bill.total.trim() ? Number(bill.total) : null;
  const roundOff = printed !== null && printed === Math.round(unrounded.grandTotal);
  const totals = roundOff ? computeCharges(uploadCharges, delivery.inputs, items, true) : unrounded;
  let issue = delivery.issue;
  if (stock.movement && stock.fixedEffect === undefined && !stock.perLine) {
    issue = "The ERP could not provide the stock movement direction for this document.";
  } else if (stock.perLine && lines.some((line) => !line.stockDirection)) {
    issue = "Choose whether to add or remove stock for every item.";
  } else if (totals.missingGst.length > 0) {
    issue = "Configure " + totals.missingGst.join(", ").toUpperCase() + " in ERP Extra Charges.";
  } else if (!issue && (!Number.isFinite(totals.grandTotal) || (printed !== null && printed !== totals.grandTotal))) {
    issue = "Reconcile the calculated total with the printed bill before creating it.";
  }
  const payment = type === 2 ? "Cash" : paymentModes.includes(bill.payment) ? bill.payment : "";
  if (!issue && !payment && getActiveRules(type).some((rule) => rule.id === "recBy")) {
    issue = "Choose a payment method.";
  }
  return { lines, totals, delivery, movement: stock.movement, itemSubtotal: items.taxable, printed, roundOff, fixedEffect: stock.fixedEffect, perLine: stock.perLine, payment, issue };
}

export function uploadedInvoicePayload(
  prepared: ImportResult, type: number, place: number, invoiceNo: number, posting: ReturnType<typeof calculateBillPosting>,
): Omit<InvoiceCreatePayload, "sessionId"> {
  if (posting.issue) throw new Error(posting.issue);
  const { bill, ledger, items } = prepared;
  const { totals } = posting;
  const lines = posting.lines.map((line, index) => ({ ...line, item_ID: items[index].item_ID }));
  return {
    id: 0, ledger_ID: ledger?.ledger_id ?? 0, project_Ledger_ID: null, inv_Type: type, invoiceNo,
    bill_No: bill.number.trim(), date: new Date(bill.date).toISOString(), spCode: place, dueDays: Number(bill.dueDays),
    item_SubTotal: posting.itemSubtotal, extra_SubTotal: totals.extraSubTotal,
    roundOff: totals.roundOff, grandTotal: totals.grandTotal, profit: 0, recBy: posting.payment, billType: 0,
    salesLedger: ledger && !isPurchaseSide(type) ? prepared.sales : 0,
    purchaseLedger: ledger && isPurchaseSide(type) ? prepared.purchase : 0,
    taxableType: 0, roundedBill: posting.roundOff, salesman: null, isSalesAllowed: true,
    refNo: "", refDate: null, orderNo: bill.orderNumber,
    orderDate: bill.orderDate ? new Date(bill.orderDate).toISOString() : null, projectSiteId: 0,
    invoiceItemDetail: invoiceItemDetails(lines, type, place, posting.fixedEffect, posting.perLine)
      .map((line) => ({ ...line, rackId: null })),
    invoiceExtraCharges: invoiceExtraCharges(totals.rows),
    invoiceTncMap: [], footerXML: bill.notes ? [{ title: "Notes", note: bill.notes }] : [],
    shipToName: bill.shipTo, shipToAddress: bill.shipAddress, attenTo: "", subject: "",
    isRoundOff: posting.roundOff, precision: INVOICE_AMOUNT_PRECISION, state: Number(ledger?.gstNo?.slice(0, 2)) || 0,
  };
}
