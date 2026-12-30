import { describe, expect, it } from "vitest";
import { billQuestion, billTotal, emptyHeader, emptyParty, emptyLine, parseBill } from "./bill";
import { partyCandidate, productCandidate, productKey, suggestedId } from "./bill-match";
import type { Item, Ledger } from "@/lib/types/reports.types";

const party = { ...emptyParty, name: "Sample Ltd", address: "12, South Road", gstin: "33AAACJ9630N1ZB" };
const line = { ...emptyLine, name: "TINNER", hsn: "3814", quantity: "20", unit: "LTR", rate: "115", gst: "18" };
const bill = { ...emptyHeader, buyer: party, seller: emptyParty, lines: [line], date: "2023-03-22", number: "TC/6830", supply: "intra" };

describe("bill review", () => {
  it.each(["33AAACJ9630N1Z", "33ABC", ""])("allows a printed GSTIN of '%s' for review", (gstin) => {
    expect(billQuestion(bill, { ...party, gstin })).toBe("");
  });
  it("checks the sample math and keeps price separate from discount", () => {
    expect(billQuestion(bill, party)).toBe("");
    expect(billTotal([line], false)).toBe(2714);
    expect(billTotal([{ ...line, discount: "10" }], true)).toBe(2442.6);
    expect(productKey(line)).toBe(productKey({ ...line, discount: "10", quantity: "1" }));
  });
  it("asks for missing or invalid details and rejects incomplete extraction", () => {
    expect(billQuestion({ ...bill, number: "" }, party)).toMatch(/number/);
    expect(billQuestion({ ...bill, date: "2023-02-30" }, party)).toMatch(/date/);
    expect(billQuestion({ ...bill, lines: [{ ...line, gst: "" }] }, party)).toMatch(/GST/);
    expect(billQuestion({ ...bill, lines: [{ ...line, quantity: "0" }] }, party)).toMatch(/quantity/);
    expect(() => parseBill({ ...bill, lines: [] })).toThrow();
    expect(parseBill({ ...bill, invType: 9, ledger_ID: 100 })).toEqual(bill);
  });
  it("keeps distinct street addresses and GSTINs separate", () => {
    const record = { name: "Sample Ltd", address: "12 South Road", gstNo: party.gstin } as Ledger;
    expect(partyCandidate(party, record)?.exact).toBe(true);
    expect(partyCandidate(party, { ...record, address: "13 South Road" })?.exact).toBe(false);
    expect(partyCandidate(party, { ...record, city: "Chennai" })?.exact).toBe(false);
    expect(partyCandidate({ ...party, city: "Chennai" }, { ...record, city: "Madurai" })?.exact).toBe(false);
    expect(partyCandidate({ ...party, city: "Chennai" }, { ...record, address: "12 South Road, Chennai" })?.exact).toBe(true);
    expect(partyCandidate(party, { ...record, gstNo: "33ASMPM8669F2Z7" })?.exact).toBe(false);
  });
  it("matches the correct side's price, SKU, HSN, unit and tax and asks about ambiguity", () => {
    const item = { name: "Tinner", item_ID: 1, hsnNo: "3814", std_Unit: "Litre", std_Sell_Rate: 115,
      last_PurchaseRate: 100, item_CodeTxt: "A", vatPer: 18 } as Item;
    const match = productCandidate(line, item, false)!;
    expect(match.exact).toBe(true);
    expect(productCandidate(line, item, true)?.exact).toBe(false);
    expect(productCandidate({ ...line, rate: "100" }, item, true)?.exact).toBe(true);
    for (const patch of [{ sku: "B" }, { hsn: "3914" }, { rate: "120" }, { unit: "kg" }, { gst: "12" }]) {
      expect(productCandidate({ ...line, ...patch }, item, false)?.exact).toBe(false);
    }
    const other = productCandidate(line, { ...item, item_ID: 2, item_CodeTxt: "B" }, false)!;
    expect(suggestedId([match, other], (row) => row.item_ID)).toBeNull();
  });
});
