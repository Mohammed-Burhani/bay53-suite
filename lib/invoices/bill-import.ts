import { auth } from "@/lib/auth";
import { reportsService } from "@/lib/api/reports.service";
import { itemService } from "@/lib/api/item.service";
import { ledgerService } from "@/lib/api/ledger.service";
import { invoiceService } from "@/lib/api/invoice.service";
import { buildItemPayload, EMPTY_ITEM_FORM, extractCreatedId, getItemId } from "@/lib/items/item-form";
import { buildLedgerPayload, EMPTY_LEDGER_FORM } from "@/lib/ledgers/ledger-form";
import type { Group, Item, Ledger } from "@/lib/types/reports.types";
import { defaultPartyGroup, groupFamily, isPurchaseSide } from "./quick-add";
import { billItemNameKey, billSkuKey, canChooseBillItem, canCreateBillItem, partyCandidate, productCandidate, productKey, sameBillUnit, suggestedId, type BillItemRecord, type PartyRecord } from "./bill-match";
import { billGstinKey, type Bill, type BillLine, type BillParty } from "./bill";
import { getApiErrorMessage } from "@/lib/utils/api-error";

export type ImportResult = { bill: Bill; ledger?: Ledger; items: BillItemRecord[]; sales: number; purchase: number; sessionId: string };
export type BillItemSelections = Record<string, { item: BillItemRecord; manual?: boolean }>;
type SelectedItemIds = Record<string, number>;
export type ImportChoices = {
  ledger: number | null;
  items: Record<string, number | null>;
  confirmedItems?: Record<string, number>;
  sales: number;
  purchase: number;
  costing: number;
  group: number;
};

export function billParty(bill: Bill, type: number) {
  if ([13, 14, 15].includes(type)) return null;
  return isPurchaseSide(type) ? bill.seller : bill.buyer;
}

export function checkSession(sessionId: string) {
  if (!sessionId || auth.getSessionId() !== sessionId) throw new Error("Your session changed. Reopen Bill Upload.");
}

export async function checkBillNumber(sessionId: string, type: number, number: string, ledgerId?: number) {
  checkSession(sessionId);
  if (!number.trim()) throw new Error("Enter the original bill number.");
  const response = await invoiceService.searchInvoices({
    sessionId, invType: type, bill_No: number.trim(), invoiceNo: null, spIds: [],
    pageSize: 0, pageNumber: 0, fromDate: null, toDate: null,
  });
  if (!Array.isArray(response.list)) throw new Error("Could not verify the bill number. Retry the search.");
  const existing = response.list.find((row) =>
    row.bill_No?.trim().toUpperCase() === number.trim().toUpperCase()
    && (!isPurchaseSide(type) || Number(row.ledger_ID) === ledgerId));
  if (existing) throw new Error("Bill " + existing.bill_No + " already exists for this type (ERP ID " + existing.invCode + ").");
}

export const maxInvoiceNumber = 2_147_483_647;

export async function resolveImportedInvoiceNumber(
  sessionId: string, invType: number, spCode: number, requested: number,
) {
  checkSession(sessionId);
  if (!Number.isInteger(requested) || requested < 0 || requested > maxInvoiceNumber) {
    throw new Error("Enter a valid invoice number or leave it blank for automatic numbering.");
  }

  // SetupInfo covers the ERP's default billing place. Use the actual place selected on the form.
  const response = await invoiceService.searchInvoices({
    sessionId, invType, spIds: [spCode], invoiceNo: requested || null, bill_No: null,
    pageSize: requested ? 1 : 0, pageNumber: 1, fromDate: null, toDate: null,
  });
  if (!Array.isArray(response.list) || (!requested && response.totalCount > response.list.length)) {
    throw new Error("Could not verify invoice numbering for the selected stock place.");
  }
  if (requested) {
    if (response.list.some((row) => Number(row.invoiceNo) === requested)) {
      throw new Error("Invoice number " + requested + " is already used at this stock place. Enter another number or leave it blank.");
    }
    return requested;
  }
  const highest = response.list.reduce((max, row) => Math.max(max, Number(row.invoiceNo ?? 0)), 0);
  if (!Number.isInteger(highest) || highest >= maxInvoiceNumber) {
    throw new Error("The ERP did not provide a valid next invoice number for the selected stock place.");
  }
  return highest + 1;
}

export function billPartyLedgers(ledgers: Ledger[], groups: Group[], supplier: boolean) {
  const root = defaultPartyGroup(groups, supplier);
  const family = root ? groupFamily(groups, root).map((group) => group.id) : [];
  return ledgers.filter((row) => row.ledger_id > 0
    && (row.partyType === (supplier ? 2 : 1) || family.includes(row.group_id)));
}

export async function loadBillPartyLedger(sessionId: string, row: Ledger): Promise<PartyRecord> {
  checkSession(sessionId);
  const full = await ledgerService.getRecord({ sessionId, id: row.ledger_id });
  checkSession(sessionId);
  if (!full || typeof full !== "object") throw new Error("Could not verify " + row.name + ".");
  return { ...row, ...full, ledger_id: row.ledger_id, lock_Freeze: row.lock_Freeze || full.lock_Freeze === true };
}

export function partyFromLedger(ledger: PartyRecord): BillParty {
  return {
    name: ledger.name, gstin: ledger.gstNo ?? "", address: ledger.address ?? "",
    area: ledger.area ?? "", city: ledger.city ?? "", pin: String(ledger.pinCode ?? ""),
  };
}

async function lookupParties(sessionId: string, party: BillParty, ledgers: Ledger[]) {
  const candidates = ledgers.filter((row) => partyCandidate(party, row));
  const results = [];
  for (const row of candidates) {
    const match = partyCandidate(party, await loadBillPartyLedger(sessionId, row));
    if (match) results.push(match);
  }
  return results;
}

export function billItemRecord(id: number, detail: Record<string, unknown>, summary?: BillItemRecord): BillItemRecord | undefined {
  const returnedId = getItemId(detail);
  const name = String(detail.name || summary?.name || "").trim();
  if (!name || !Number.isInteger(id) || id <= 0 || (returnedId && returnedId !== id)) return;
  return {
    item_ID: id,
    name,
    particular: String(detail.particular || summary?.particular || ""),
    item_CodeTxt: String(detail.item_CodeTxt || summary?.item_CodeTxt || ""),
    hsnNo: String(detail.hsnNo || detail.hsnSacNo || detail.tariff_No || summary?.hsnNo || summary?.hsnSacNo || ""),
    std_Unit: String(detail.std_Unit || summary?.std_Unit || ""),
    vatPer: Number(detail.vatPer ?? summary?.vatPer ?? NaN),
    std_Sell_Rate: Number(detail.std_Sell_Rate ?? summary?.std_Sell_Rate ?? NaN),
    last_PurchaseRate: Number(detail.last_PurchaseRate ?? detail.last_Purchaserate ?? summary?.last_PurchaseRate ?? NaN),
    avg_PurchaseRate: Number(detail.avg_PurchaseRate ?? detail.avg_Purchaserate ?? summary?.avg_PurchaseRate ?? NaN),
    // GetById can default the flag to false without copying the catalog status.
    isActive: summary?.isActive,
  };
}

export async function loadBillItem(sessionId: string, id: number, summary?: BillItemRecord) {
  checkSession(sessionId);
  const detail = await itemService.getById({ sessionId, id });
  checkSession(sessionId);
  const record = detail && (getItemId(detail) || detail.name || detail.hsnNo || detail.hsnSacNo || detail.tariff_No)
    ? billItemRecord(id, detail, summary) : undefined;
  if (!record) throw new Error("Could not verify item #" + id + " in the ERP.");
  return record;
}

// Item/Search filters on name only. Index its results once per review so an SKU can
// identify a product even when the printed name differs from the directory.
async function loadBillCatalog(sessionId: string, name = "") {
  checkSession(sessionId);
  const items = await reportsService.searchItems({
    sessionId, name, pageSize: 0, pageNumber: 0, isSync: true, lastModifiedDate: "",
  });
  checkSession(sessionId);
  const index = new Map<string, Item[]>();
  for (const item of items) {
    if (!(item.item_ID > 0)) continue;
    const keys = ["name:" + billItemNameKey(item.name)];
    if (item.particular) keys.push("name:" + billItemNameKey(item.particular));
    if (billSkuKey(item.item_CodeTxt)) keys.push("sku:" + billSkuKey(item.item_CodeTxt));
    for (const key of new Set(keys)) {
      const group = index.get(key) ?? [];
      group.push(item);
      index.set(key, group);
    }
  }
  return index;
}

async function lookupItems(sessionId: string, line: BillLine, purchase: boolean, catalog: Map<string, Item[]>) {
  // Some installations return nothing for an empty search term.
  if (!catalog.size && line.name.trim()) catalog = await loadBillCatalog(sessionId, line.name.trim());
  const found = new Map<number, Item>();
  for (const key of ["sku:" + billSkuKey(line.sku), "name:" + billItemNameKey(line.name)]) {
    for (const item of catalog.get(key) ?? []) found.set(item.item_ID, item);
  }
  const results = [];
  for (const item of found.values()) {
    // Item/Search omits HSN and may omit purchase prices.
    const record = await loadBillItem(sessionId, item.item_ID, item);
    const match = productCandidate(line, record, purchase);
    if (match) results.push(match);
  }
  return results;
}

async function lookupBillProducts(
  sessionId: string, lines: BillLine[], useCost: boolean, selectedItems: SelectedItemIds = {}, signal?: AbortSignal,
) {
  const products = [];
  const unique = Array.from(new Map(lines.map((line) => [productKey(line), line])));
  const catalog = unique.some(([key]) => !selectedItems[key]) ? await loadBillCatalog(sessionId) : new Map<string, Item[]>();
  // Bound concurrent ERP requests for multi-page bills.
  for (let start = 0; start < unique.length; start += 4) {
    signal?.throwIfAborted();
    checkSession(sessionId);
    const batch = await Promise.all(unique.slice(start, start + 4).map(async ([key, line]) => {
      const id = selectedItems[key];
      if (!id) return { key, line, candidates: await lookupItems(sessionId, line, useCost, catalog) };

      const item = await loadBillItem(sessionId, id);
      if (!sameBillUnit(line.unit, item.std_Unit)) {
        throw new Error("Check the unit for " + line.name + ". Item #" + id + " uses " + (item.std_Unit || "an unspecified unit") + ".");
      }
      return { key, line, candidates: [{ record: item, exact: true, differences: [] }] };
    }));
    products.push(...batch);
  }
  return products;
}

export async function findDefaultBillItems(
  sessionId: string, type: number, bill: Bill, signal?: AbortSignal,
): Promise<BillItemSelections> {
  const lines = bill.lines.filter((line) => line.name.trim() && line.unit.trim() && line.rate.trim());
  const products = await lookupBillProducts(sessionId, lines, isPurchaseSide(type) || !billParty(bill, type), {}, signal);
  const selections: BillItemSelections = {};
  for (const { key, candidates } of products) {
    const exact = candidates.filter((candidate) => candidate.exact);
    if (exact.length === 1) selections[key] = { item: exact[0].record };
  }
  return selections;
}

function allLedgers(sessionId: string) {
  return reportsService.searchLedgers({ sessionId, groups: [], includeChildGroups: true, pageSize: 0, pageNumber: 0 });
}

function loadLedgerDirectory(sessionId: string) {
  return Promise.all([
    reportsService.searchGroups({ sessionId, pageSize: 0, pageNumber: 0, childOf: null, name: null, nature: null }),
    allLedgers(sessionId),
  ]);
}

export async function findDefaultBillParty(sessionId: string, type: number, bill: Bill) {
  const gstin = billGstinKey(billParty(bill, type)?.gstin);
  if (!gstin) return undefined;

  checkSession(sessionId);
  const [groups, ledgers] = await loadLedgerDirectory(sessionId);
  const matches = billPartyLedgers(ledgers, groups, isPurchaseSide(type))
    .filter((row) => billGstinKey(row.gstNo) === gstin);
  if (matches.length !== 1 || matches[0].lock_Freeze) return undefined;

  const ledger = await loadBillPartyLedger(sessionId, matches[0]);
  if (ledger.lock_Freeze || billGstinKey(ledger.gstNo) !== gstin) return undefined;
  return ledger;
}

export async function reviewBill(
  sessionId: string, type: number, bill: Bill, selectedLedgerId?: number, selectedItems?: SelectedItemIds,
) {
  checkSession(sessionId);
  const supplier = isPurchaseSide(type);
  const party = billParty(bill, type);
  const [groups, ledgers] = await loadLedgerDirectory(sessionId);
  if (!groups.length || !ledgers.length) throw new Error("Could not load ERP account groups and ledgers.");
  const eligible = billPartyLedgers(ledgers, groups, supplier);
  const selected = eligible.find((row) => row.ledger_id === selectedLedgerId);
  if (selectedLedgerId && !selected) throw new Error("The selected party is unavailable. Choose another ledger.");
  const selectedParty = selected && await loadBillPartyLedger(sessionId, selected);
  if (selectedParty?.lock_Freeze) throw new Error("The selected ledger is locked. Choose another ledger.");
  const gstin = billGstinKey(party?.gstin);
  if (selectedParty && gstin && gstin !== billGstinKey(selectedParty.gstNo)) {
    throw new Error("The selected ledger’s GSTIN differs from the bill. Check the GSTIN or choose another ledger.");
  }
  const parties = selectedParty ? [{ record: selectedParty, exact: true, differences: [] }]
    : party ? await lookupParties(sessionId, party, eligible) : [];
  const ledger = !selectedParty && !gstin && parties.length > 1 && parties.some((row) => row.exact)
    ? null : suggestedId(parties, (row) => row.ledger_id);
  if (gstin && ledger === 0) {
    const owner = ledgers.find((row) => billGstinKey(row.gstNo) === gstin)
      ?? parties.find(({ record }) => billGstinKey(record.gstNo) === gstin)?.record;
    if (owner) {
      throw new Error("This GSTIN belongs to " + owner.name + " (#" + owner.ledger_id
        + "). Choose the correct existing ledger above or verify the GSTIN for a new party.");
    }
  }
  if (!ledger && parties.some((match) => match.differences.join() === "locked")) {
    throw new Error("The matching party ledger is locked. Choose another ledger or check Ledger Master.");
  }
  await checkBillNumber(sessionId, type, bill.number, ledger ?? undefined);
  // Stock movements use the purchase cost, like the manual item picker.
  const products = await lookupBillProducts(sessionId, bill.lines, supplier || !party, selectedItems);
  const items: ImportChoices["items"] = {};
  for (const product of products) {
    const suggested = suggestedId(product.candidates, (row) => row.item_ID);
    // A near match needs a decision before attempting a duplicate Item/Create.
    items[product.key] = suggested === 0 && product.candidates.length ? null : suggested;
  }
  const accounts = (pattern: RegExp) => {
    const ids = groups.filter((group) => pattern.test(group.name)).flatMap((group) => groupFamily(groups, group).map((g) => g.id));
    return ledgers.filter((row) => !row.lock_Freeze && (ids.includes(row.group_id) || pattern.test(row.group ?? "")));
  };
  const sales = accounts(/^sales\b/i);
  const purchase = accounts(/^purchase\b/i);
  const gst = bill.lines.some((line) => Number(line.gst) > 0);
  const defaultAccount = (list: Ledger[], name: string) =>
    list.find((row) => row.name.trim().toLowerCase() === (gst ? "gst " : "") + name)?.ledger_id ?? 0;
  const choices: ImportChoices = {
    ledger, items, sales: defaultAccount(sales, "sales"), purchase: defaultAccount(purchase, "purchase"),
    costing: 1, group: defaultPartyGroup(groups, supplier)?.id ?? 0,
  };
  return { products, parties, sales, purchase, groups, choices };
}

export type Review = Awaited<ReturnType<typeof reviewBill>>;

export async function prepareBill(
  sessionId: string, type: number, bill: Bill, choices: ImportChoices, selectedLedgerId?: number, selectedItems?: SelectedItemIds,
  reuseExactMatches = false,
): Promise<ImportResult> {
  // Refresh immediately before writing, including on retries after a partial import.
  const review = await reviewBill(sessionId, type, bill, selectedLedgerId, selectedItems);
  const supplier = isPurchaseSide(type);
  const party = billParty(bill, type);
  const useCost = supplier || !party;
  // Another bill in the batch may already have created a master approved as new.
  const ledgerId = reuseExactMatches && choices.ledger === 0 ? review.choices.ledger : choices.ledger;
  let ledger = review.parties.find((match) => match.exact && match.record.ledger_id === ledgerId)?.record;
  if (ledger?.lock_Freeze || (choices.ledger && !ledger)) throw new Error("The party changed. Check matches again.");
  if (party && !ledger && review.choices.ledger !== 0) {
    throw new Error("A matching ledger now exists. Check matches again.");
  }
  if (party && !ledger && (!review.groups.some((group) => group.id === choices.group) || !party.city.trim())) {
    throw new Error("Complete the new party’s group and city.");
  }
  const resolved = new Map<string, BillItemRecord>();
  for (const { key, line, candidates } of review.products) {
    const id = choices.items[key] === 0 && review.choices.items[key] ? review.choices.items[key] : choices.items[key];
    const selected = candidates.find((match) => match.record.item_ID === id
      && (match.exact || (choices.confirmedItems?.[key] === id && canChooseBillItem(match))));
    if (selected) resolved.set(key, selected.record);
    else if (id !== 0 || !canCreateBillItem(line, candidates)
      || (candidates.length && choices.confirmedItems?.[key] !== 0)) {
      throw new Error("The item matches changed. Check matches again.");
    }
  }
  if (review.products.length > resolved.size && (
    !review.sales.some((account) => account.ledger_id === choices.sales)
    || !review.purchase.some((account) => account.ledger_id === choices.purchase)
    || !choices.costing
  )) {
    throw new Error("Select costing and both posting accounts for new items.");
  }
  if (supplier && choices.ledger !== review.choices.ledger) await checkBillNumber(sessionId, type, bill.number, ledger?.ledger_id);
  if (party && !ledger) {
    checkSession(sessionId);
    const gstin = billGstinKey(party.gstin);
    await ledgerService.create({
      ...buildLedgerPayload({
        ...EMPTY_LEDGER_FORM, name: party.name, address: party.address, city: party.city,
        // Ledger/Create requires an area. Use the known billing city if no area was given.
        area: party.area.trim() || party.city.trim(),
        pinCode: party.pin, gstNo: gstin, panNo: /^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(gstin) ? gstin.slice(2, 12) : "", group_ID: choices.group,
        state: /^\d{2}/.test(gstin) ? Number(gstin.slice(0, 2)) : 0, partyType: supplier ? 2 : 1,
        gstType: bill.supply === "inter" ? 1 : 0, creditDays: bill.dueDays,
      }, null), sessionId,
    });
    const eligible = billPartyLedgers(await allLedgers(sessionId), review.groups, supplier);
    const matches = await lookupParties(sessionId, party, eligible);
    const exact = matches.filter((candidate) => candidate.exact);
    if (exact.length !== 1) throw new Error("Verify the saved party in Ledger Master before continuing.");
    ledger = exact[0].record;
  }
  for (const { key, line } of review.products) {
    if (resolved.has(key)) continue;
    checkSession(sessionId);
    const payload = {
      ...buildItemPayload({
        ...EMPTY_ITEM_FORM, name: line.name, description: line.description || line.name,
        item_CodeTxt: line.sku, hsnNo: line.hsn,
        std_Unit: line.unit, vatPer: line.gst, std_Sell_Rate: useCost ? "" : line.rate,
        last_Purchaserate: useCost ? line.rate : "0", costing_On: choices.costing,
        salesAccountLedgerID: choices.sales, purchaseAccountLedgerID: choices.purchase,
      }, null), sessionId,
    };
    let response: unknown;
    try {
      response = await itemService.create(payload);
    } catch (cause) {
      if (!/already\s+exists?|duplicate|already\s+(?:used|registered)/i.test(getApiErrorMessage(cause))) throw cause;
      // A concurrent upload may have inserted the item since the last catalog read.
    }
    const createdId = extractCreatedId(response);
    if (createdId && Number.isSafeInteger(createdId)) {
      const created = await loadBillItem(sessionId, createdId);
      if (productCandidate(line, created, useCost)?.exact) {
        resolved.set(key, created);
        continue;
      }
    }
    const matches = await lookupItems(sessionId, line, useCost, await loadBillCatalog(sessionId));
    const exact = matches.filter((candidate) => candidate.exact);
    if (exact.length !== 1) throw new Error("Could not uniquely match " + line.name
      + ". Choose the existing item by ID or check its SKU, unit, tax and price before retrying.");
    resolved.set(key, exact[0].record);
  }
  checkSession(sessionId);
  const items = bill.lines.map((line) => {
    const product = resolved.get(productKey(line));
    if (!product?.item_ID) throw new Error("Unable to verify " + line.name);
    return product;
  });
  return { bill, ledger, items, sales: choices.sales, purchase: choices.purchase, sessionId };
}
