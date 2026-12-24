"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { auth } from "@/lib/auth";
import { listBillDrafts, newBillDraftKey, removeBillDraft, saveBillDraft, type BillDraft } from "@/lib/invoices/bill-drafts";
import { billParty, checkSession } from "@/lib/invoices/bill-import";
import { withBillSaveLock } from "@/lib/invoices/bill-submit";
import { useBillSubmission } from "@/lib/invoices/use-bill-submission";
import { getApiErrorMessage } from "@/lib/utils/api-error";

export function BillDrafts({ scope, type, title, hasDraft, onResume, onSaved, onDeleted, setSaving }: {
  scope: string;
  type: number;
  title: string;
  hasDraft: boolean;
  onResume: (draft: BillDraft) => void;
  onSaved: (date: string, billNumber: string, invoiceId?: number) => void;
  onDeleted: () => void;
  setSaving: (saving: boolean) => void;
}) {
  const [sessionId] = useState(() => auth.getSessionId() ?? "");
  const [drafts, setDrafts] = useState<BillDraft[]>();
  const [selection, setSelection] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState<string[]>([]);
  const [deleteId, setDeleteId] = useState("");
  const [discardManual, setDiscardManual] = useState(false);
  const [reload, setReload] = useState(0);
  const active = useRef(false);
  const { save, inventoryQuery, stockPlaceQuery, requiredPlace } = useBillSubmission(sessionId, type);
  const ready = drafts?.filter((draft) => draft.status === "ready") ?? [];
  const picked = ready.filter((draft) => selection.includes(draft.id));
  const needsStockPlaces = requiredPlace || picked.some((draft) => draft.stockPlace != null);

  useEffect(() => {
    let mounted = true;
    void listBillDrafts(scope).then(
      (records) => { if (mounted) setDrafts(records); },
      (cause) => { if (mounted) setError(getApiErrorMessage(cause)); },
    );
    return () => { mounted = false; };
  }, [scope, reload]);

  async function changeDraft(draft: BillDraft, action: "resume" | "delete") {
    if (active.current) return;
    active.current = true;
    setSaving(true);
    setError("");
    setBusy(action === "resume" ? "Opening draft…" : "Deleting draft…");
    try {
      checkSession(sessionId);
      if (action === "delete") {
        await removeBillDraft(draft);
        onDeleted();
        setDrafts((rows) => rows?.filter((row) => row.id !== draft.id));
        setSelection((ids) => ids.filter((id) => id !== draft.id));
        setDeleteId("");
      } else if (draft.status === "posting") {
        const recovered = await withBillSaveLock(async () => {
          checkSession(sessionId);
          const next: BillDraft = {
            ...draft, revision: newBillDraftKey(), updatedAt: Date.now(), status: "draft", review: undefined, choices: undefined,
            issue: "The last save was interrupted. Check ERP for this bill number, then check matches before retrying.",
          };
          await saveBillDraft(next, draft.revision);
          return next;
        }, AbortSignal.timeout(15_000));
        onResume(recovered);
      } else {
        onResume(draft);
      }
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Could not update the draft."));
      setReload((count) => count + 1);
    } finally {
      active.current = false;
      setSaving(false);
      setBusy("");
    }
  }

  async function createSelected() {
    if (active.current || !picked.length || (hasDraft && !discardManual)) return;
    active.current = true;
    setSaving(true);
    setError("");
    setResults([]);
    setDeleteId("");
    let last: Awaited<ReturnType<typeof save>> | undefined;
    try {
      for (const [index, draft] of picked.entries()) {
        const label = draft.bill?.number || draft.file.name;
        setBusy(`Creating ${index + 1} of ${picked.length}…`);
        try {
          if (!draft.bill || !draft.choices) throw new Error("Open the draft and finish reviewing it.");
          last = await save({
            bill: draft.bill, choices: draft.choices, partyId: draft.selectedParty?.ledger_id, stockPlace: draft.stockPlace,
            chargeInputs: draft.chargeInputs, selectedItems: draft.selectedItems, companyConfirmed: draft.companyConfirmed, reuseExactMatches: true,
          }, draft, AbortSignal.timeout(15_000));
          const outcome = last.cleanupWarning ?? "Created";
          setResults((rows) => [...rows, `${label} · ${outcome}`]);
          setDrafts((rows) => rows?.filter((row) => row.id !== draft.id));
        } catch (cause) {
          const message = getApiErrorMessage(cause, "Could not create this invoice.");
          setResults((rows) => [...rows, `${label} · ${message}`]);
        }
      }
      setSelection([]);
      if (last) onSaved(last.date, last.billNumber, last.invoiceId);
    } finally {
      active.current = false;
      setSaving(false);
      setBusy("");
      setReload((count) => count + 1);
    }
  }

  return <DialogContent showCloseButton={!busy} onInteractOutside={(event) => { if (busy) event.preventDefault(); }}
    className="flex max-h-[90dvh] flex-col gap-4 sm:max-w-2xl">
    <DialogHeader>
      <DialogTitle>Drafts</DialogTitle>
      <DialogDescription>{title} · Saved in this browser for {auth.getSession()?.company?.compName}</DialogDescription>
    </DialogHeader>
    <div className="min-h-0 space-y-3 overflow-y-auto">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!drafts && !error && <p role="status" className="text-sm text-muted-foreground">Loading drafts…</p>}
      {drafts?.length === 0 && <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
        Open Bill Upload and choose Save draft after taking a photo or selecting a file.
      </p>}
      {drafts?.map((draft) => {
        const label = draft.bill?.number || draft.file.name;
        const name = draft.selectedParty?.name || (draft.bill && billParty(draft.bill, type)?.name);
        return <div key={draft.id} className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-3">
            <input type="checkbox" className="size-4" aria-label={`Select ${label}`} disabled={!!busy || draft.status !== "ready"}
              checked={draft.status === "ready" && selection.includes(draft.id)}
              onChange={(event) => {
                const checked = event.target.checked;
                setSelection((ids) => checked ? [...ids, draft.id] : ids.filter((id) => id !== draft.id));
              }} />
            <div className="min-w-36 flex-1 break-words text-sm">
              <p className="font-medium">{label}</p>
              <p className="text-xs text-muted-foreground">{[name, draft.bill?.date, draft.status === "posting" ? "Save needs checking"
                : draft.status === "ready" ? "Ready to create" : draft.bill ? "Needs review" : "Ready to read"].filter(Boolean).join(" · ")}</p>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => void changeDraft(draft, "resume")}>Resume</Button>
            <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => setDeleteId(draft.id)}>Delete</Button>
          </div>
          {draft.issue && <p className="break-words text-sm text-destructive">{draft.issue}</p>}
          {deleteId === draft.id && <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
            <span>Delete this draft from this browser?</span>
            <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => setDeleteId("")}>Cancel</Button>
            <Button type="button" size="sm" variant="destructive" disabled={!!busy} onClick={() => void changeDraft(draft, "delete")}>Delete draft</Button>
          </div>}
        </div>;
      })}
      {!!results.length && <ul aria-label="Creation results" aria-live="polite" className="space-y-1 break-words text-sm">
        {results.map((result, index) => <li key={index}>{result}</li>)}
      </ul>}
    </div>
    <div className="space-y-2 border-t pt-3">
      {inventoryQuery.isError && <p role="alert" className="text-sm text-destructive">Could not load ERP settings.{" "}
        <button type="button" className="underline" onClick={() => void inventoryQuery.refetch()}>Retry</button>
      </p>}
      {needsStockPlaces && stockPlaceQuery.isError && <p role="alert" className="text-sm text-destructive">Could not load stock places.{" "}
        <button type="button" className="underline" onClick={() => void stockPlaceQuery.refetch()}>Retry</button>
      </p>}
      {hasDraft && !!picked.length && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={discardManual} disabled={!!busy} onChange={(event) => setDiscardManual(event.target.checked)} />
        Discard the unsaved manual invoice when draft creation succeeds.
      </label>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {ready.length > 0 ? <Button type="button" variant="ghost" disabled={!!busy}
          onClick={() => setSelection(picked.length === ready.length ? [] : ready.map((draft) => draft.id))}>
          {picked.length === ready.length ? "Clear selection" : `Select all ready (${ready.length})`}
        </Button> : <p className="text-xs text-muted-foreground">Check matches in each draft before creating invoices.</p>}
        <Button type="button" disabled={!!busy || !picked.length || !inventoryQuery.isSuccess
          || (needsStockPlaces && !stockPlaceQuery.isSuccess) || (hasDraft && !discardManual)}
          onClick={() => void createSelected()}>
          {busy ? <><Loader2 className="animate-spin" />{busy}</> : `Create selected invoices (${picked.length})`}
        </Button>
      </div>
    </div>
  </DialogContent>;
}
