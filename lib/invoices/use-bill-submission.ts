"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useStockPlaces } from "@/lib/hooks/useReports";
import { useExtraCharges, useInvoiceCreate, useInvoiceMovementSetup } from "@/lib/hooks/useInvoices";
import { getActiveRules } from "@/lib/invoice-validation";
import { getApiErrorMessage } from "@/lib/utils/api-error";
import { billStockSettings } from "./bill-posting";
import { newBillDraftKey, removeBillDraft, saveBillDraft, type BillDraft } from "./bill-drafts";
import { sortCharges } from "./extra-charges";
import { confirmedInvoiceRow, uploadedInvoiceRowKey } from "./list-search";
import { billUploadStockPlaces } from "./stock-place-defaults";
import { submitBill, withBillSaveLock } from "./bill-submit";
import { checkSession } from "./bill-import";

type ReviewInput = Parameters<typeof submitBill>[0];

export function useBillSubmission(sessionId: string, type: number) {
  const query = useQueryClient();
  const movement = billStockSettings(type).movement;
  const stockPlaceQuery = useStockPlaces();
  const setup = useInvoiceMovementSetup(type, movement);
  const chargeQuery = useExtraCharges(!movement);
  const inventoryQuery = movement ? setup : chargeQuery;
  const charges = sortCharges(movement ? (setup.data?.extraCharges ?? []).map((charge) => ({ ...charge })) : chargeQuery.data ?? []);
  const places = billUploadStockPlaces(stockPlaceQuery.data ?? [], movement);
  const requiredPlace = getActiveRules(type).some((rule) => rule.id === "stockPlace");
  const { mutateAsync } = useInvoiceCreate();
  const stockEffect = setup.data?.stockEffect;

  const save = (input: Pick<ReviewInput, "bill" | "choices" | "partyId" | "selectedItems" | "chargeInputs" | "companyConfirmed" | "onPrepared">
    & { stockPlace?: number | null; reuseExactMatches?: boolean; onDraftUpdated?: (draft: BillDraft) => void },
    draft?: BillDraft, signal?: AbortSignal) => withBillSaveLock(async () => {
    checkSession(sessionId);
    if (!inventoryQuery.isSuccess) throw new Error("Load ERP tax and stock settings before creating invoices.");
    const place = places.find((entry) => entry.sp_ID === input.stockPlace);
    if (!place && (requiredPlace || input.stockPlace != null)) {
      throw new Error("The stock place is missing or unavailable. Choose a stock place in the draft.");
    }
    const claimed = draft && { ...draft, revision: newBillDraftKey(), status: "posting" as const };
    if (claimed) await saveBillDraft(claimed, draft.revision);
    let invoiceRequestSent = false;
    try {
      const { saved, payload, partyName } = await submitBill({
        ...input, sessionId, type, stockPlace: place?.sp_ID ?? 0, stockEffect, charges, create: mutateAsync,
        onPrepared: () => {
          invoiceRequestSent = true;
          input.onPrepared?.();
        },
      });
      const row = confirmedInvoiceRow(saved, payload, partyName, place?.name);
      if (row) query.setQueryData(uploadedInvoiceRowKey(sessionId, type, row.invCode), row);
      let cleanupWarning: string | undefined;
      if (claimed) {
        try {
          await removeBillDraft(claimed);
        } catch {
          cleanupWarning = "The invoice was created. Its local draft could not be removed.";
        }
      }
      return { date: input.bill.date, billNumber: saved?.bill_No || payload.bill_No, invoiceId: row?.invCode, cleanupWarning };
    } catch (cause) {
      if (claimed) {
        const issue = getApiErrorMessage(cause, "Could not create the invoice.");
        const updated: BillDraft = {
          ...claimed, updatedAt: Date.now(), revision: newBillDraftKey(), status: "draft", review: undefined, choices: undefined,
          issue: invoiceRequestSent ? issue + " Check ERP for this bill number before trying again." : issue,
        };
        await saveBillDraft(updated, claimed.revision);
        input.onDraftUpdated?.(updated);
      }
      throw cause;
    } finally {
      for (const key of ["items", "item-search", "ledgers", "ledgers-by-group"]) {
        void query.invalidateQueries({ queryKey: [key] });
      }
    }
  }, signal);

  return { movement, stockPlaceQuery, inventoryQuery, charges, stockEffect, places, requiredPlace, save };
}
