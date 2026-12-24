import { describe, expect, it } from "vitest";
import type { ExtraCharge } from "@/lib/types/master.types";
import type { Ledger } from "@/lib/types/reports.types";
import { emptyHeader, emptyLine, emptyParty } from "./bill";
import { calculateBillPosting, printedInvoiceNumber, uploadedInvoicePayload } from "./bill-posting";
import { confirmedInvoiceRow } from "./list-search";

const line = { ...emptyLine, name: "TINNER", unit: "Ltr", quantity: "20", rate: "115", gst: "18" };
const bill = {
  ...emptyHeader, number: "TEST-6830", date: "2023-03-22", supply: "intra", payment: "Credit",
  buyer: emptyParty, seller: emptyParty, total: "2714", lines: [line],
};
const charges = [
  { name: "CGST", extraCharges_ID: 10, taxType: 4 },
  { name: "SGST", extraCharges_ID: 11, taxType: 4 },
  { name: "Freight", extraCharges_ID: 12, taxPercent: 18 },
] as ExtraCharge[];
const ledger = { ledger_id: 5067, gstNo: "33AAACJ9630N1ZB" } as Ledger;
const item = {
  item_ID: 20105, name: "TINNER", std_Unit: "Ltr", hsnNo: "3814", item_CodeTxt: null,
  std_Sell_Rate: 115, last_PurchaseRate: 115, avg_PurchaseRate: 115, vatPer: 18,
};
const prepared = { bill, ledger, items: [item], sales: 303, purchase: 304, sessionId: "demo" };

describe("direct bill posting", () => {
  it("uses the final numeric segment of the printed bill number", () => {
    expect(printedInvoiceNumber("TC/2022-23/684110")).toBe(684110);
    expect(printedInvoiceNumber("TC/2022-23/00017 ")).toBe(17);
    expect(printedInvoiceNumber("A-111")).toBeUndefined();
  });

  it("preserves the printed number and sends the stock place, GST and item ID", () => {
    const posting = calculateBillPosting(bill, 1, charges, {});
    const payload = uploadedInvoicePayload(prepared, 1, 4, 964, posting);
    expect(payload).toMatchObject({
      id: 0, inv_Type: 1, invoiceNo: 964, bill_No: "TEST-6830", spCode: 4,
      ledger_ID: 5067, salesLedger: 303, grandTotal: 2714, recBy: "Credit",
    });
    expect(payload.invoiceItemDetail[0]).toMatchObject({
      item_ID: 20105, sp_Code: 4, rackId: null, std_Qty: 20, std_Rate: 115, itemDescription: "TINNER",
      sgstAmount: 207, cgstAmount: 207, invoiceItemSubDetail: [{ qty: 20, effect: -1 }],
    });
    expect(payload.invoiceExtraCharges.map((charge) => charge.amount)).toEqual([207, 207]);
    const purchase = uploadedInvoicePayload(prepared, 9, 4, 965, calculateBillPosting(bill, 9, charges, {}));
    expect(purchase.purchaseLedger).toBe(304);
    expect(purchase.invoiceItemDetail[0].invoiceItemSubDetail[0].effect).toBe(1);
  });

  it("builds a listing row from the ERP's confirmed invoice without another lookup", () => {
    const payload = uploadedInvoicePayload(prepared, 1, 4, 964, calculateBillPosting(bill, 1, charges, {}));

    expect(confirmedInvoiceRow({ invCode: 87213, bill_No: "I/964", invoiceNo: 965 }, payload, "JBM Auto", "Invoice GST"))
      .toMatchObject({ invCode: 87213, bill_No: "I/964", invoiceNo: 965, inv_Type: 1,
        partyName: "JBM Auto", spCode: 4, spName: "Invoice GST", grandTotal: 2714 });
    expect(confirmedInvoiceRow({ id: 87214 }, payload)).toMatchObject({ invCode: 87214, bill_No: payload.bill_No });
    expect(confirmedInvoiceRow({ bill_No: "I/964" }, payload)).toBeUndefined();
  });

  it("requires correct totals and lets the user reconcile taxed extra charges", () => {
    const withFreight = { ...bill, total: "2832" };
    expect(calculateBillPosting(withFreight, 1, charges, {}).issue).toMatch(/Reconcile/);
    const posting = calculateBillPosting(withFreight, 1, charges, { 12: { enabled: true, amount: 100, percent: 0 } });
    expect(posting.issue).toBe("");
    expect(posting.totals.grandTotal).toBe(2832);
    expect(uploadedInvoicePayload({ ...prepared, bill: withFreight }, 1, 4, 964, posting)
      .invoiceExtraCharges.map((charge) => charge.amount)).toEqual([216, 216, 100]);
    expect(calculateBillPosting({ ...bill, payment: "" }, 1, charges, {}).issue).toMatch(/payment/);
  });

  it.each([
    { total: "119.18", roundOff: 0, isRoundOff: false },
    { total: "119", roundOff: -0.18, isRoundOff: true },
  ])("sends paise precision for GST when the printed total is ₹$total", ({ total, roundOff, isRoundOff }) => {
    const fractionalBill = { ...bill, total, lines: [{ ...line, quantity: "1", rate: "101" }] };
    const posting = calculateBillPosting(fractionalBill, 1, charges, {});
    const payload = uploadedInvoicePayload({ ...prepared, bill: fractionalBill }, 1, 4, 964, posting);

    expect(payload).toMatchObject({ item_SubTotal: 101, extra_SubTotal: 18.18, grandTotal: Number(total),
      precision: 2, roundOff, isRoundOff });
    expect(payload.invoiceExtraCharges.map(({ amount }) => amount)).toEqual([9.09, 9.09]);
  });

  it("uses explicit row directions for stock adjustments", () => {
    const movement = { ...bill, total: "", payment: "" };
    expect(calculateBillPosting(movement, 15, [], {}, 0).issue).toMatch(/add or remove/);
    const stockBill = { ...movement, lines: [{ ...line, stockDirection: "in" }, { ...line, stockDirection: "out" }] };
    const posting = calculateBillPosting(stockBill, 15, [], {}, 0);
    const payload = uploadedInvoicePayload({ ...prepared, bill: stockBill, ledger: undefined, items: [item, item] }, 15, 0, 1, posting);
    expect(payload.invoiceItemDetail.map((entry) => entry.invoiceItemSubDetail[0].effect)).toEqual([1, -1]);
    expect(payload.invoiceItemDetail.every((entry) => entry.vatPer === 0)).toBe(true);
  });
});
