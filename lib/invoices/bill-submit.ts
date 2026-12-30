import { billGstinKey, billQuestion, type Bill } from "./bill";
import { billParty, checkBillNumber, checkSession, prepareBill, resolveImportedInvoiceNumber,
  type BillItemSelections, type ImportChoices } from "./bill-import";
import { calculateBillPosting, printedInvoiceNumber, uploadedInvoicePayload } from "./bill-posting";
import { auth } from "@/lib/auth";
import { isPurchaseSide } from "./quick-add";
import type { ChargeInput } from "./extra-charges";
import type { ExtraCharge } from "@/lib/types/master.types";
import type { InvoiceSaveResult, InvoiceCreatePayload } from "@/lib/types/invoice.types";

export function billCompanyMismatch(type: number, bill: Bill) {
  const company = auth.getSession()?.company;
  const own = isPurchaseSide(type) ? bill.buyer : bill.seller;
  return !!(billParty(bill, type) && own.gstin && company?.gstNo
    && billGstinKey(own.gstin) !== billGstinKey(company.gstNo));
}

export function manualBillItems(items: BillItemSelections) {
  return Object.fromEntries(Object.entries(items).flatMap(([key, pick]) =>
    pick.manual ? [[key, pick.item.item_ID] as const] : []));
}

export function billSubmitIssue(type: number, bill: Bill, choices: ImportChoices, partyId?: number) {
  const party = billParty(bill, type);
  const question = billQuestion(bill, party, !!(partyId || choices.ledger));
  if (question) return question;
  if (choices.ledger === null || Object.values(choices.items).includes(null)) return "Choose a match for each record.";
  if (party && choices.ledger === 0 && (!party.city.trim() || !choices.group)) return "Complete the new party’s group and city.";
  if (Object.values(choices.items).includes(0) && (!choices.sales || !choices.purchase || !choices.costing)) {
    return "Select both posting accounts and a costing method for the new items.";
  }
  const number = printedInvoiceNumber(bill.number);
  if (number === 0) return "The printed invoice number must be greater than zero.";
  return "";
}

export async function withBillSaveLock<T>(save: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return navigator.locks ? await Promise.resolve(navigator.locks.request("bay53-bill-save", { signal }, save)) : await save();
}

export async function submitBill(input: {
  sessionId: string; type: number; bill: Bill; choices: ImportChoices; stockPlace: number;
  partyId?: number; selectedItems: BillItemSelections; charges: ExtraCharge[];
  chargeInputs: Record<number, ChargeInput>; stockEffect?: number; companyConfirmed: boolean; reuseExactMatches?: boolean;
  create: (payload: Omit<InvoiceCreatePayload, "sessionId">) => Promise<InvoiceSaveResult>;
  onPrepared?: () => void;
}) {
  const { sessionId, type, bill, choices, stockPlace } = input;
  checkSession(sessionId);
  const issue = billSubmitIssue(type, bill, choices, input.partyId);
  if (issue) throw new Error(issue);
  if (billCompanyMismatch(type, bill) && !input.companyConfirmed) throw new Error("Review the company shown on this bill.");
  const posting = calculateBillPosting(bill, type, input.charges, input.chargeInputs, input.stockEffect);
  if (posting.issue) throw new Error(posting.issue);
  const number = await resolveImportedInvoiceNumber(sessionId, type, stockPlace, printedInvoiceNumber(bill.number) ?? 0);
  const prepared = await prepareBill(sessionId, type, bill, choices, input.partyId, manualBillItems(input.selectedItems), input.reuseExactMatches);
  await checkBillNumber(sessionId, type, bill.number, prepared.ledger?.ledger_id);
  checkSession(sessionId);
  input.onPrepared?.();
  const payload = uploadedInvoicePayload(prepared, type, stockPlace, number, posting);
  const saved = await input.create(payload);
  return { saved, payload, partyName: prepared.ledger?.name };
}
