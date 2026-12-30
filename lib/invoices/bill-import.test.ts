import { beforeEach, describe, expect, it, vi } from "vitest";
import { billItemRecord, billParty, findDefaultBillItems, findDefaultBillParty, partyFromLedger, prepareBill, resolveImportedInvoiceNumber, reviewBill } from "./bill-import";
import { fillBillItemFields, productKey } from "./bill-match";
import { billUploadStockPlaces } from "./stock-place-defaults";
import { emptyHeader, emptyLine, emptyParty } from "./bill";
import { reportsService } from "@/lib/api/reports.service";
import { invoiceService } from "@/lib/api/invoice.service";
import { itemService } from "@/lib/api/item.service";
import { ledgerService } from "@/lib/api/ledger.service";
import type { Group, Item, Ledger, StockPlace } from "@/lib/types/reports.types";

vi.mock("@/lib/auth", () => ({ auth: { getSessionId: () => "demo" } }));
vi.mock("@/lib/api/reports.service", () => ({
  reportsService: { searchLedgers: vi.fn(), searchItems: vi.fn(), searchGroups: vi.fn() },
}));
vi.mock("@/lib/api/invoice.service", () => ({ invoiceService: { searchInvoices: vi.fn() } }));
vi.mock("@/lib/api/ledger.service", () => ({ ledgerService: { create: vi.fn(), getRecord: vi.fn() } }));
vi.mock("@/lib/api/item.service", () => ({ itemService: { create: vi.fn(), getById: vi.fn() } }));

const buyer = { ...emptyParty, name: "Buyer", address: "10 Road", area: "South", city: "Chennai" };
const seller = { ...buyer, name: "Seller" };
const line = { ...emptyLine, name: "Paper", unit: "Pcs", rate: "40", quantity: "2", gst: "18", hsn: "4802" };
const bill = { ...emptyHeader, number: "A/10", date: "2023-03-22", seller, buyer, lines: [line, { ...line, quantity: "5" }] };
const accounts = [
  { ledger_id: 21, group_id: 9, name: "GST Sales" },
  { ledger_id: 22, group_id: 10, name: "GST Purchase" },
] as Ledger[];
const customer = { ledger_id: 30, name: buyer.name, address: buyer.address, partyType: 1, group_id: 17 } as Ledger;
const item = { item_ID: 51, name: line.name, std_Unit: "Pcs", std_Sell_Rate: 40, vatPer: 18 } as Item;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(invoiceService.searchInvoices).mockResolvedValue({ list: [], deletes: null, totalCount: 0 });
  vi.mocked(reportsService.searchGroups).mockResolvedValue([
    { id: 17, name: "Sundry Debtors" }, { id: 16, name: "Sundry Creditors" },
    { id: 9, name: "Sales Accounts" }, { id: 10, name: "Purchase Accounts" },
  ] as Group[]);
  vi.mocked(reportsService.searchLedgers).mockResolvedValue(accounts);
  vi.mocked(reportsService.searchItems).mockResolvedValue([]);
  vi.mocked(ledgerService.getRecord).mockResolvedValue({ area: buyer.area, city: buyer.city });
  vi.mocked(itemService.getById).mockResolvedValue({ hsnNo: "4802" });
});

describe("bill import", () => {
  it("matches the whole GSTIN even when short and rechecks it before saving", async () => {
    const scanned = { ...bill, buyer: { ...buyer, gstin: "33 abC 123" } };
    const full = { ...customer, gstNo: "33ABC123X" };
    const exact = { ...customer, ledger_id: 31, gstNo: "33ABC123" };
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([full]);
    expect(await findDefaultBillParty("demo", 1, scanned)).toBeUndefined();
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, full, exact]);
    expect((await findDefaultBillParty("demo", 1, scanned))?.ledger_id).toBe(31);
    const review = await reviewBill("demo", 1, scanned, 31);
    vi.mocked(ledgerService.getRecord).mockResolvedValue({ gstNo: full.gstNo });
    await expect(prepareBill("demo", 1, scanned, review.choices, 31)).rejects.toThrow(/GSTIN differs/);
    expect(itemService.create).not.toHaveBeenCalled();
  });

  it("does not guess between same-name ledgers without a scanned GSTIN", async () => {
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([customer, { ...customer, ledger_id: 31, gstNo: "33XYZ" }]);
    expect(await findDefaultBillParty("demo", 1, bill)).toBeUndefined();
    expect((await reviewBill("demo", 1, bill)).choices.ledger).toBeNull();
  });

  it("uses a matching SKU across printed names and unit aliases, checking HSN and price", async () => {
    const printed = { ...line, name: "Copy paper", sku: "ab - 12", unit: "Nos." };
    const scanned = { ...bill, lines: [printed, line] };
    vi.mocked(reportsService.searchItems).mockResolvedValue([{ ...item, item_CodeTxt: "AB-12" }]);
    vi.mocked(itemService.getById).mockResolvedValue({ id: 51, hsnSacNo: "4802" });
    const defaults = await findDefaultBillItems("demo", 1, scanned);
    expect(defaults[productKey(printed)]?.item.item_ID).toBe(51);
    expect(defaults[productKey(line)]?.item.item_ID).toBe(51);
    expect(reportsService.searchItems).toHaveBeenCalledTimes(1);
    vi.mocked(itemService.getById).mockResolvedValue({ id: 51, hsnSacNo: "9999" });
    expect(await findDefaultBillItems("demo", 1, scanned)).toEqual({});
  });

  it("asks before using a different catalog price and preserves the printed rate", async () => {
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    vi.mocked(reportsService.searchItems).mockResolvedValue([{ ...item, std_Sell_Rate: 45 }]);
    const key = productKey(line);
    const { choices } = await reviewBill("demo", 1, bill);
    expect(choices.items[key]).toBeNull();
    const selected = { ...choices, items: { [key]: 51 } };
    await expect(prepareBill("demo", 1, bill, selected)).rejects.toThrow(/matches changed/);
    const prepared = await prepareBill("demo", 1, bill, { ...selected, confirmedItems: selected.items });
    expect(prepared.items.map((row) => row.item_ID)).toEqual([51, 51]);
    expect(prepared.bill.lines[0].rate).toBe("40");
    expect(itemService.create).not.toHaveBeenCalled();
  });

  it("keeps saved draft keys stable and supports an ERP that requires a named search", async () => {
    const printed = { ...line, name: "Paper - A4", unit: "Nos" };
    const key = productKey(printed);
    expect(key).toBe(JSON.stringify(["PAPER - A4", "", "4802", "NOS", 40, 18]));
    vi.mocked(reportsService.searchItems).mockImplementation(async ({ name }) =>
      name === printed.name ? [{ ...item, particular: "Paper-A4" }] : []);
    const defaults = await findDefaultBillItems("demo", 1, { ...bill, lines: [printed] });
    expect(defaults[key]?.item.item_ID).toBe(51);
  });

  it("verifies the ID returned by Item/Create even if search has not refreshed yet", async () => {
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    vi.mocked(itemService.create).mockResolvedValue({ id: 51 });
    vi.mocked(itemService.getById).mockResolvedValue({ ...item, hsnNo: "4802" });
    const { choices } = await reviewBill("demo", 1, bill);
    const prepared = await prepareBill("demo", 1, bill, choices);
    expect(prepared.items.map((row) => row.item_ID)).toEqual([51, 51]);
    expect(itemService.create).toHaveBeenCalledTimes(1);
  });

  it("rechecks a duplicate response and reuses only a single exact item", async () => {
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    const { choices } = await reviewBill("demo", 1, bill);
    vi.mocked(itemService.create).mockImplementation(async () => {
      vi.mocked(reportsService.searchItems).mockResolvedValue([item]);
      throw new Error("Item already exists");
    });
    const prepared = await prepareBill("demo", 1, bill, choices);
    expect(prepared.items.map((row) => row.item_ID)).toEqual([51, 51]);
    await prepareBill("demo", 1, bill, choices);
    expect(itemService.create).toHaveBeenCalledTimes(1);
    vi.mocked(reportsService.searchItems).mockResolvedValue([]);
    vi.mocked(itemService.create).mockImplementationOnce(async () => {
      vi.mocked(reportsService.searchItems).mockResolvedValue([item, { ...item, item_ID: 52 }]);
      throw new Error("Item already exists");
    });
    await expect(prepareBill("demo", 1, bill, choices)).rejects.toThrow(/uniquely match/);
  });

  it("takes a catalog status from item search instead of the GetById default", () => {
    const detail = { id: 51, name: "Paper", isActive: false };
    expect(billItemRecord(51, detail, item)?.isActive).toBeUndefined();
    expect(billItemRecord(51, detail, { ...item, isActive: true })?.isActive).toBe(true);
    expect(billItemRecord(51, detail, { ...item, isActive: false })?.isActive).toBe(false);
  });
  it("uses billing places for invoices and includes stock place zero for stock movements", () => {
    const places = [
      { sp_ID: 0, name: "Head Office", isStockPlace: true, canMakeBill: false },
      { sp_ID: 1, name: "Invoice", isStockPlace: false, canMakeBill: true },
      { sp_ID: 3, name: "Invoice GST", isStockPlace: true, canMakeBill: true },
    ] as StockPlace[];
    expect(billUploadStockPlaces(places, false).map((place) => place.sp_ID)).toEqual([1, 3]);
    expect(billUploadStockPlaces(places, true).map((place) => place.sp_ID)).toEqual([0, 3]);
  });

  it("uses the page type for sales, purchases, returns and stock", async () => {
    for (const type of [1, 2, 3, 4, 5, 6, 7, 23]) expect(billParty(bill, type)).toBe(buyer);
    for (const type of [8, 9, 10]) expect(billParty(bill, type)).toBe(seller);
    for (const type of [13, 14, 15]) expect(billParty(bill, type)).toBeNull();
    await reviewBill("demo", 9, bill);
    expect(invoiceService.searchInvoices).toHaveBeenCalledWith(expect.objectContaining({ invType: 9, spIds: [], bill_No: "A/10" }));
  });
  it("reuses exact details from GetById with missing search columns", async () => {
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    vi.mocked(reportsService.searchItems).mockResolvedValue([item]);
    const review = await reviewBill("demo", 1, bill);
    const prepared = await prepareBill("demo", 1, bill, review.choices);
    expect(prepared.ledger?.ledger_id).toBe(30);
    expect(prepared.items.map((row) => row.item_ID)).toEqual([51, 51]);
    expect(ledgerService.create).not.toHaveBeenCalled();
    expect(itemService.create).not.toHaveBeenCalled();
  });
  it("preselects one exact ERP item and keeps price variants separate", async () => {
    vi.mocked(reportsService.searchItems).mockResolvedValue([item, { ...item, item_ID: 52, std_Sell_Rate: 45 }]);
    const key = productKey(line);
    const defaults = await findDefaultBillItems("demo", 1, bill);
    expect(defaults[key]?.item).toMatchObject({ item_ID: 51, hsnNo: "4802" });
    expect(vi.mocked(reportsService.searchItems)).toHaveBeenCalledTimes(1);
    vi.mocked(reportsService.searchItems).mockResolvedValue([item, { ...item, item_ID: 52 }]);
    expect(await findDefaultBillItems("demo", 1, bill)).toEqual({});
    vi.mocked(reportsService.searchItems).mockResolvedValue([{ ...item, item_CodeTxt: "B" }]);
    expect(await findDefaultBillItems("demo", 1, { ...bill, lines: [{ ...line, sku: "A" }] })).toEqual({});
  });

  it("reuses exact masters created since a batch draft was reviewed", async () => {
    const { choices } = await reviewBill("demo", 1, bill);
    expect(choices.ledger).toBe(0);
    expect(choices.items[productKey(line)]).toBe(0);

    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    vi.mocked(reportsService.searchItems).mockResolvedValue([item]);
    const posted = await prepareBill("demo", 1, bill, choices, undefined, undefined, true);
    expect(posted.ledger?.ledger_id).toBe(30);
    expect(posted.items.map((row) => row.item_ID)).toEqual([51, 51]);
    expect(ledgerService.create).not.toHaveBeenCalled();
    expect(itemService.create).not.toHaveBeenCalled();

    vi.mocked(reportsService.searchItems).mockResolvedValue([item, { ...item, item_ID: 52 }]);
    await expect(prepareBill("demo", 1, bill, choices, undefined, undefined, true)).rejects.toThrow("The item matches changed.");
  });

  it("reuses a manually selected item at the bill rate and rejects an incompatible unit", async () => {
    const replacement = { ...item, item_ID: 52, std_Sell_Rate: 45, name: "Copy Paper", item_CodeTxt: "CP" };
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    vi.mocked(itemService.getById).mockResolvedValue({ ...replacement, hsnNo: "4802" });
    const filled = fillBillItemFields(line, replacement, false);
    expect(filled).toMatchObject({ name: "Paper", sku: "CP", rate: "40", quantity: "2", gst: "18" });
    const revised = { ...bill, lines: [filled] };
    const selection = { [productKey(filled)]: 52 };
    const review = await reviewBill("demo", 1, revised, undefined, selection);
    const result = await prepareBill("demo", 1, revised, review.choices, undefined, selection);
    expect(result.items[0]?.item_ID).toBe(52);
    expect(result.bill.lines[0].rate).toBe("40");
    expect(itemService.create).not.toHaveBeenCalled();
    vi.mocked(itemService.getById).mockResolvedValue({ ...replacement, std_Unit: "Kg" });
    await expect(prepareBill("demo", 1, revised, review.choices, undefined, selection)).rejects.toThrow("Check the unit");
  });
  it("blocks a duplicate GSTIN and reuses the selected ledger with its saved address", async () => {
    const gstin = "33AAACJ9630N1ZB";
    const scanned = { ...bill, buyer: { ...buyer, gstin } };
    vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, { ...customer, gstNo: gstin }]);
    vi.mocked(reportsService.searchItems).mockResolvedValue([item]);
    vi.mocked(ledgerService.getRecord).mockResolvedValue({
      id: 30, name: buyer.name, address: "10 Road, Kanchipuram District",
      area: "MM Nagar", city: "Chennai", pinCode: "603204", gstNo: gstin,
    });

    await expect(reviewBill("demo", 1, scanned)).rejects.toThrow("Buyer (#30)");
    const defaultLedger = await findDefaultBillParty("demo", 1, scanned);
    expect(defaultLedger?.ledger_id).toBe(30);
    const review = await reviewBill("demo", 1, scanned, defaultLedger?.ledger_id);
    const result = await prepareBill("demo", 1, scanned, review.choices, defaultLedger?.ledger_id);
    expect(result.ledger?.ledger_id).toBe(30);
    expect(result.ledger && partyFromLedger(result.ledger)).toMatchObject({
      address: "10 Road, Kanchipuram District", area: "MM Nagar", city: "Chennai", pin: "603204", gstin,
    });
    expect(ledgerService.create).not.toHaveBeenCalled();
    await expect(reviewBill("demo", 1, scanned, 21)).rejects.toThrow("unavailable");
  });
  it("leaves default selection empty for ambiguous, locked or unverified GSTIN matches", async () => {
    const gstNo = "33AAACJ9630N1ZB";
    const scanned = { ...bill, buyer: { ...buyer, gstin: gstNo } };
    const first = { ...customer, gstNo };
    vi.mocked(reportsService.searchLedgers)
      .mockResolvedValueOnce([first, { ...first, ledger_id: 31 }])
      .mockResolvedValueOnce([{ ...first, lock_Freeze: true }])
      .mockResolvedValueOnce([customer])
      .mockResolvedValueOnce([first]);

    for (let i = 0; i < 3; i++) {
      await expect(findDefaultBillParty("demo", 1, scanned)).resolves.toBeUndefined();
    }
    expect(ledgerService.getRecord).not.toHaveBeenCalled();
    vi.mocked(ledgerService.getRecord).mockResolvedValue({ ...first, gstNo: "33ASMPM8669F2Z7" });
    await expect(findDefaultBillParty("demo", 1, scanned)).resolves.toBeUndefined();
  });
  it("matches stock movements on purchase cost without treating missing GST as zero", async () => {
    vi.mocked(reportsService.searchItems).mockResolvedValue([{ ...item, std_Sell_Rate: 55, last_PurchaseRate: 40 }]);
    const movement = { ...bill, lines: [{ ...line, gst: "" }] };
    const review = await reviewBill("demo", 13, movement);
    const result = await prepareBill("demo", 13, movement, review.choices);
    expect(result.ledger).toBeUndefined();
    expect(result.items[0].item_ID).toBe(item.item_ID);
    expect(itemService.create).not.toHaveBeenCalled();
    expect(ledgerService.create).not.toHaveBeenCalled();
  });
  it("recovers after a failed item create and creates each missing master once", async () => {
    vi.mocked(ledgerService.create).mockImplementation(async () => {
      vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
    });
    vi.mocked(itemService.create).mockRejectedValueOnce(new Error("Offline")).mockImplementation(async () => {
      vi.mocked(reportsService.searchItems).mockResolvedValue([item]);
    });
    const first = await reviewBill("demo", 1, bill);
    expect(ledgerService.create).not.toHaveBeenCalled();
    await expect(prepareBill("demo", 1, bill, first.choices)).rejects.toThrow("Offline");
    const retry = await reviewBill("demo", 1, bill);
    const result = await prepareBill("demo", 1, bill, retry.choices);
    expect(ledgerService.create).toHaveBeenCalledTimes(1);
    expect(itemService.create).toHaveBeenCalledTimes(2);
    expect(itemService.create).toHaveBeenLastCalledWith(expect.objectContaining({
      salesAccountLedgerID: 21, purchaseAccountLedgerID: 22, costing_On: 1, description: line.name,
    }));
    expect(result.items).toHaveLength(2);
  });

  it("creates a new customer without an area entry and matches it on retry", async () => {
    const noArea = { ...bill, buyer: { ...buyer, area: "" } };
    vi.mocked(reportsService.searchItems).mockResolvedValue([item]);
    vi.mocked(ledgerService.create).mockImplementation(async (payload) => {
      vi.mocked(reportsService.searchLedgers).mockResolvedValue([...accounts, customer]);
      vi.mocked(ledgerService.getRecord).mockResolvedValue({ area: payload.area, city: payload.city });
    });

    const review = await reviewBill("demo", 1, noArea);
    expect(review.choices.ledger).toBe(0);
    const result = await prepareBill("demo", 1, noArea, review.choices);

    expect(ledgerService.create).toHaveBeenCalledWith(expect.objectContaining({ area: "Chennai", city: "Chennai" }));
    expect(result.ledger?.ledger_id).toBe(customer.ledger_id);
    const retry = await reviewBill("demo", 1, noArea);
    await prepareBill("demo", 1, noArea, retry.choices);
    expect(ledgerService.create).toHaveBeenCalledTimes(1);
  });

  it("assigns the next positive number for the invoice type and selected stock place", async () => {
    const rows = [0, 963, 15].map((invoiceNo) => ({
      invoiceNo, bill_No: "A/" + invoiceNo, invCode: 70 + invoiceNo,
      inv_Type: 1, ledger_ID: 30, date: bill.date, grandTotal: 100,
    }));
    vi.mocked(invoiceService.searchInvoices).mockResolvedValueOnce({ list: rows, deletes: null, totalCount: rows.length });
    await expect(resolveImportedInvoiceNumber("demo", 1, 3, 0)).resolves.toBe(964);
    expect(invoiceService.searchInvoices).toHaveBeenCalledWith(expect.objectContaining({
      invType: 1, spIds: [3], invoiceNo: null, fromDate: null, toDate: null,
    }));
    await expect(resolveImportedInvoiceNumber("demo", 9, 3, 0)).resolves.toBe(1);
    vi.mocked(invoiceService.searchInvoices).mockResolvedValueOnce({ list: [rows[1]], deletes: null, totalCount: 1 });
    await expect(resolveImportedInvoiceNumber("demo", 1, 3, 963)).rejects.toThrow("already used");
    await expect(resolveImportedInvoiceNumber("demo", 1, 3, 964)).resolves.toBe(964);
    vi.mocked(invoiceService.searchInvoices).mockResolvedValueOnce({ list: [], deletes: null, totalCount: 1 });
    await expect(resolveImportedInvoiceNumber("demo", 1, 3, 0)).rejects.toThrow("Could not verify");
  });
  it("blocks duplicate numbers and session changes before writing", async () => {
    vi.mocked(invoiceService.searchInvoices).mockResolvedValue({
      list: [{ bill_No: "A/10", invCode: 78, inv_Type: 1, ledger_ID: 30, date: bill.date, grandTotal: 100, invoiceNo: 0 }],
      deletes: null, totalCount: 1,
    });
    await expect(reviewBill("demo", 1, bill)).rejects.toThrow("already exists");
    await expect(reviewBill("other", 1, bill)).rejects.toThrow("session changed");
    expect(ledgerService.create).not.toHaveBeenCalled();
  });
});
