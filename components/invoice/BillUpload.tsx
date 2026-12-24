"use client";

import { useEffect, useId, useRef, useState } from "react";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { ArrowRight, Camera, FileUp, FolderOpen, Loader2, Save, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { currentActor } from "@/lib/activity-log/recorder";
import { ACTOR_HEADER } from "@/lib/activity-log/contract";
import { auth } from "@/lib/auth";
import { isPurchaseSide } from "@/lib/invoices/quick-add";
import { readStockPlaceDefaults } from "@/lib/invoices/stock-place-defaults";
import { billFormats, maxBillBytes, billQuestion, parseBill, type Bill } from "@/lib/invoices/bill";
import {
  billParty, checkSession, findDefaultBillItems, findDefaultBillParty, loadBillItem, loadBillPartyLedger,
  reviewBill, type BillItemSelections, type ImportChoices, type Review,
} from "@/lib/invoices/bill-import";
import { billStockSettings, calculateBillPosting } from "@/lib/invoices/bill-posting";
import type { ChargeInput } from "@/lib/invoices/extra-charges";
import { billDraftScope, countBillDrafts, newBillDraftKey, saveBillDraft, type BillDraft } from "@/lib/invoices/bill-drafts";
import { billCompanyMismatch, billSubmitIssue, manualBillItems } from "@/lib/invoices/bill-submit";
import { useBillSubmission } from "@/lib/invoices/use-bill-submission";
import { fillBillItemFields, productKey, sameBillUnit, type BillItemRecord, type PartyRecord } from "@/lib/invoices/bill-match";
import type { Ledger } from "@/lib/types/reports.types";
import { getApiErrorMessage } from "@/lib/utils/api-error";
import { BillFields, BillPostingReview, MatchReview } from "./BillReview";
import { BillCamera } from "./BillCamera";
import { BillDrafts } from "./BillDrafts";

type Props = {
  type: number;
  title: string;
  stockPlace?: number | null;
  defaultOpen?: boolean;
  onSaved: (date: string, billNumber: string, invoiceId?: number) => void;
  disabled: boolean;
  hasDraft: boolean;
};

export function BillUpload({ type, title, stockPlace, onSaved, disabled, hasDraft, defaultOpen = false }: Props) {
  const [view, setView] = useState<"upload" | "drafts" | null>(defaultOpen ? "upload" : null);
  const [draft, setDraft] = useState<BillDraft>();
  const [saving, setSaving] = useState(false);
  const scope = billDraftScope(auth.getSession(), type);
  const queryClient = useQueryClient();
  const countKey = ["bill-draft-count", scope] as const;
  const { data: draftCount } = useQuery({
    queryKey: countKey,
    queryFn: scope === null ? skipToken : () => countBillDrafts(scope),
    networkMode: "always",
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const refreshDraftCount = () => {
    if (scope !== null) void queryClient.invalidateQueries({ queryKey: countKey });
  };
  const invoiceSaved: Props["onSaved"] = (date, billNumber, invoiceId) => {
    refreshDraftCount();
    onSaved(date, billNumber, invoiceId);
  };
  return <div className="flex flex-wrap justify-end gap-2">
    <Dialog open={view === "drafts"} onOpenChange={(next) => { if (!saving) setView(next ? "drafts" : null); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled || !scope} size="sm" className="h-9"
          aria-label={draftCount === undefined ? undefined : `Drafts ${draftCount}`}>
          <FolderOpen />Drafts
          {draftCount !== undefined && <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{draftCount}</span>}
        </Button>
      </DialogTrigger>
      {view === "drafts" && scope && <BillDrafts scope={scope} type={type} title={title} hasDraft={hasDraft}
        setSaving={setSaving} onSaved={invoiceSaved} onDeleted={refreshDraftCount}
        onResume={(record) => { setDraft(record); setView("upload"); }} />}
    </Dialog>
    <Dialog open={view === "upload"} onOpenChange={(next) => {
      if (!saving) { setDraft(undefined); setView(next ? "upload" : null); }
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled} size="sm" className="h-9"><FileUp />Bill Upload</Button>
      </DialogTrigger>
      {view === "upload" && <UploadContent type={type} title={title} stockPlace={stockPlace} hasDraft={hasDraft} setSaving={setSaving}
        initialDraft={draft} scope={scope} onDraftSaved={() => { refreshDraftCount(); setDraft(undefined); setView(null); }}
        onSaved={(date, billNumber, invoiceId) => { setDraft(undefined); setView(null); invoiceSaved(date, billNumber, invoiceId); }} />}
    </Dialog>
  </div>;
}

function UploadContent({ type, title, stockPlace, onSaved, setSaving, hasDraft, initialDraft, scope, onDraftSaved }: Omit<Props, "disabled"> & {
  setSaving: (value: boolean) => void;
  initialDraft?: BillDraft;
  scope: string | null;
  onDraftSaved: () => void;
}) {
  const [sessionId] = useState(() => auth.getSessionId() ?? "");
  const [draft, setDraft] = useState(initialDraft);
  const [file, setFile] = useState(initialDraft?.file);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [fromCamera, setFromCamera] = useState(initialDraft?.fromCamera ?? false);
  const [preview, setPreview] = useState("");
  const [bill, setBill] = useState<Bill | undefined>(initialDraft?.bill);
  const [selectedParty, setSelectedParty] = useState<PartyRecord | undefined>(initialDraft?.selectedParty);
  const [selectedItems, setSelectedItems] = useState<BillItemSelections>(initialDraft?.selectedItems ?? {});
  const [placeChoice, setPlaceChoice] = useState(initialDraft?.stockPlace);
  const [review, setReview] = useState<Review | undefined>(initialDraft?.review);
  const [choices, setChoices] = useState<ImportChoices | undefined>(initialDraft?.choices);
  const [chargeInputs, setChargeInputs] = useState<Record<number, ChargeInput>>(initialDraft?.chargeInputs ?? {});
  const [confirmed, setConfirmed] = useState(!hasDraft && (initialDraft?.companyConfirmed ?? false));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(initialDraft?.issue ?? "");
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const nativeCamera = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const placeId = useId();
  const { stockPlaceQuery, movement, inventoryQuery, charges, stockEffect, places, requiredPlace, save } = useBillSubmission(sessionId, type);
  const [defaultPlace] = useState(() => readStockPlaceDefaults()[movement ? "stock" : isPurchaseSide(type) ? "purchase" : "sales"]);
  const preferredPlace = places.find((place) => place.sp_ID === (stockPlace === undefined ? defaultPlace : stockPlace))?.sp_ID
    ?? (requiredPlace && places.length === 1 ? places[0].sp_ID : null);
  const selectedPlace = placeChoice === undefined ? preferredPlace
    : places.find((place) => place.sp_ID === placeChoice)?.sp_ID ?? null;
  const missingPlace = !!review && (requiredPlace || placeChoice != null) && selectedPlace === null;
  const posting = bill && review ? calculateBillPosting(bill, type, charges, chargeInputs, stockEffect) : undefined;
  const postingIssue = review && (!inventoryQuery.isSuccess && !inventoryQuery.isError ? "Loading ERP tax and stock settings…"
    : inventoryQuery.isError ? "Could not load ERP tax and stock settings."
    : posting?.issue);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const startCamera = () => {
    if (busy) return;
    setError("");
    if (typeof navigator.mediaDevices?.getUserMedia === "function") setCameraOpen(true);
    else nativeCamera.current?.click();
  };

  const choose = (selected: FileList | File[] | null, photo = false) => {
    if (!selected?.length || busy) return;
    setCameraOpen(false);
    setError("");
    if (selected.length !== 1 || !billFormats.includes(selected[0].type) || (photo && !selected[0].type.startsWith("image/"))
      || !selected[0].size || selected[0].size > maxBillBytes) {
      setError(photo ? "Take one JPEG, PNG or WebP photo up to 10 MB." : "Choose one PDF, JPEG, PNG or WebP up to 10 MB.");
      return;
    }
    setFromCamera(photo);
    setConfirmed(false);
    setFile(selected[0]);
    setBill(undefined);
    setSelectedParty(undefined);
    setSelectedItems({});
    setReview(undefined);
    setChoices(undefined);
    setChargeInputs({});
  };

  const selectParty = async (row?: Ledger) => {
    if (busy || abort.current) return;
    setError("");
    if (!row) {
      setSelectedParty(undefined);
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy("Loading ledger details");
    try {
      const ledger = await loadBillPartyLedger(sessionId, row);
      if (ledger.lock_Freeze) throw new Error("This ledger is locked. Choose another ledger.");
      if (!controller.signal.aborted) setSelectedParty(ledger);
    } catch (cause) {
      if (!controller.signal.aborted) setError(getApiErrorMessage(cause, "Could not load the ledger details."));
    } finally {
      setBusy("");
      abort.current = null;
    }
  };

  const changeBill = (next: Bill) => {
    const keys = new Set(next.lines.map(productKey));
    setSelectedItems((current) => Object.fromEntries(Object.entries(current).filter(([key]) => keys.has(key))));
    setBill(next);
  };

  const selectItem = async (index: number, row?: BillItemRecord) => {
    if (!bill || busy || abort.current) return;
    const line = bill.lines[index];
    if (!line) return;
    setError("");
    if (!row) {
      setSelectedItems((items) => Object.fromEntries(Object.entries(items).filter(([key]) => key !== productKey(line))));
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy("Loading item details");
    try {
      const item = await loadBillItem(sessionId, row.item_ID, row);
      if (!item.std_Unit || (line.unit.trim() && !sameBillUnit(line.unit, item.std_Unit))) {
        throw new Error("Check the unit for line " + (index + 1) + ". Item #" + row.item_ID
          + " uses " + (item.std_Unit || "an unspecified unit") + ".");
      }
      if (!controller.signal.aborted) {
        const updated = fillBillItemFields(line, item, isPurchaseSide(type) || !billParty(bill, type));
        changeBill({ ...bill, lines: bill.lines.map((entry, i) => i === index ? updated : entry) });
        setSelectedItems((items) => ({ ...items, [productKey(updated)]: { item, manual: true } }));
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(getApiErrorMessage(cause, "Could not load the item details."));
    } finally {
      setBusy("");
      abort.current = null;
    }
  };

  const question = bill && !review ? billQuestion(bill, billParty(bill, type), !!selectedParty) : "";
  const party = bill && billParty(bill, type);
  const newParty = !!party && choices?.ledger === 0;
  const newItems = !!choices && Object.values(choices.items).includes(0);
  const creates = newParty || newItems;
  const missingAccount = newItems && (!choices.sales || !choices.purchase || !choices.costing);
  const missingParty = newParty && (!party.city.trim() || !choices.group);
  const company = auth.getSession()?.company;
  const differentCompany = !!bill && billCompanyMismatch(type, bill);
  const needsConfirmation = review && (hasDraft || differentCompany);
  const confirmationIssue = bill && choices ? billSubmitIssue(type, bill, choices, selectedParty?.ledger_id) : "";
  const ready = !!(review && choices && posting && !postingIssue && !confirmationIssue && !missingPlace
    && (!differentCompany || confirmed));

  function snapshot(source: File, key: string, id: string, revision: string): BillDraft {
    return {
      id, scope: key, revision, updatedAt: Date.now(), file: source, fromCamera, bill, selectedParty, selectedItems,
      stockPlace: placeChoice ?? selectedPlace, review, choices, chargeInputs,
      companyConfirmed: differentCompany && confirmed, status: ready ? "ready" : "draft",
    };
  }

  async function saveDraft() {
    if (!file || !scope || busy || abort.current) return;
    abort.current = new AbortController();
    setSaving(true);
    setBusy("Saving draft…");
    setError("");
    try {
      checkSession(sessionId);
      const next = snapshot(file, scope, draft?.id ?? newBillDraftKey(), newBillDraftKey());
      await saveBillDraft(next, draft?.revision);
      toast.success(ready ? "Draft ready to create" : "Bill draft saved");
      onDraftSaved();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Could not save this draft."));
    } finally {
      abort.current = null;
      setSaving(false);
      setBusy("");
    }
  }

  const work = async () => {
    if (busy || !file || question || missingPlace || postingIssue || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    let mastersMayHaveChanged = false;
    try {
      checkSession(sessionId);
      const itemIds = manualBillItems(selectedItems);
      if (!bill) {
        setBusy("Reading document");
        const actor = currentActor();
        if (!actor) throw new Error("Sign in again to read this bill.");
        const response = await fetch("/api/bill-upload", {
          method: "POST", body: file, signal: controller.signal,
          headers: { Authorization: sessionId, [ACTOR_HEADER]: encodeURIComponent(JSON.stringify(actor)), "Content-Type": file.type },
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result) throw new Error(result?.error || "Could not read the file. Try a smaller document.");
        const extracted = parseBill(result);
        if (type === 2) extracted.payment = "Cash";
        const party = billParty(extracted, type);
        if (!party) extracted.total = "";
        if (!controller.signal.aborted) {
          setBusy("Looking up ERP records");
          const [ledger, items] = await Promise.allSettled([
            findDefaultBillParty(sessionId, type, extracted),
            findDefaultBillItems(sessionId, type, extracted, controller.signal),
          ]);
          if (controller.signal.aborted) return;
          if (ledger.status === "fulfilled") setSelectedParty(ledger.value);
          if (items.status === "fulfilled") setSelectedItems(items.value);
          if (ledger.status === "rejected" || items.status === "rejected") {
            setError("Some ERP matches could not be loaded automatically. You can choose records in the review.");
          }
          setBill(extracted);
        }
      } else if (!review || !choices) {
        setBusy("Checking ERP records");
        const matches = await reviewBill(sessionId, type, bill, selectedParty?.ledger_id, itemIds);
        if (!controller.signal.aborted) {
          setReview(matches);
          setChoices(matches.choices);
        }
      } else {
        if (!ready || (needsConfirmation && !confirmed)) return;
        setSaving(true);
        setBusy(creates ? "Creating ERP records" : "Creating invoice");
        mastersMayHaveChanged = creates || !!draft;
        const result = await save({
          bill, choices, stockPlace: selectedPlace, partyId: selectedParty?.ledger_id, selectedItems, chargeInputs,
          companyConfirmed: confirmed, onPrepared: () => setBusy("Creating invoice"), onDraftUpdated: setDraft,
        }, draft && snapshot(file, draft.scope, draft.id, draft.revision), controller.signal);
        if (result.cleanupWarning) toast.warning(result.cleanupWarning);
        if (!controller.signal.aborted) onSaved(bill.date, result.billNumber, result.invoiceId);
      }
      body.current?.scrollTo(0, 0);
      scroll.current?.scrollTo(0, 0);
    } catch (cause) {
      if (!controller.signal.aborted) {
        const message = getApiErrorMessage(cause, "Could not prepare this bill.");
        setError(/gst\s*(no|in).*other ledger/i.test(message)
          ? "This GSTIN is already registered. Choose an existing ledger above or verify the GSTIN for a new party."
          : message);
      }
      if (mastersMayHaveChanged) {
        setReview(undefined);
        setChoices(undefined);
        setConfirmed(false);
      }
    } finally {
      if (review) {
        setSaving(false);
      }
      setBusy("");
      abort.current = null;
    }
  };

  return <DialogContent className={"[&>button]:size-8 [&>button]:flex [&>button]:items-center [&>button]:justify-center [&>button]:top-2 [&>button]:right-2 flex max-h-[94dvh] flex-col gap-0 overflow-hidden p-0 " + (cameraOpen ? "sm:max-w-2xl" : file ? "sm:max-w-5xl" : "sm:max-w-lg")}
    showCloseButton={!busy} onInteractOutside={(event) => { if (file || cameraOpen) event.preventDefault(); }}>
    <DialogHeader className="border-b px-5 py-4 pr-10 text-left">
      <DialogTitle>{cameraOpen ? "Scan bill" : review ? "Confirm ERP matches" : bill ? "Review bill details" : "Bill Upload"}</DialogTitle>
      <DialogDescription>{title} · {auth.getSession()?.company?.compName}</DialogDescription>
    </DialogHeader>
    <input ref={input} className="hidden" type="file" accept={billFormats.join(",")} onChange={(event) => {
      choose(event.currentTarget.files);
      event.currentTarget.value = "";
    }} />
    <input ref={nativeCamera} type="file" hidden accept="image/*" capture="environment" onChange={(event) => {
      choose(event.currentTarget.files, true);
      event.currentTarget.value = "";
    }} />
    {cameraOpen ? <BillCamera onCapture={(photo) => choose([photo], true)} onBack={() => setCameraOpen(false)}
      onFallback={() => nativeCamera.current?.click()} />
    : !file ? <div className="space-y-4 overflow-y-auto p-5">
      <Button type="button" className="h-11 w-full" onClick={startCamera}><Camera />Scan with camera</Button>
      <button type="button" className="flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed border-primary/30 bg-primary/5 px-4 py-10 text-sm hover:border-primary focus-visible:outline-primary"
        onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files); }}>
        <FileUp className="mb-2 size-8 text-primary" />
        <span className="font-semibold">Choose a bill or drop it here</span>
        <span className="text-xs text-muted-foreground">PDF, JPEG, PNG or WebP · Up to 10 MB</span>
      </button>
      <p className="text-sm text-muted-foreground">Gemini reads one document at a time. Review the extracted details before creating any records.</p>
    </div> : <div ref={body} className={"min-h-0 overflow-y-auto lg:grid lg:overflow-hidden " + (bill ? "lg:grid-cols-[2fr_3fr]" : "")}>
      <div className="flex min-h-0 min-w-0 flex-col bg-muted/50">
        <div className="flex items-center gap-2 border-b px-4 py-2 text-sm">
          <a className="min-w-0 flex-1 truncate underline underline-offset-4" href={preview} target="_blank" rel="noreferrer">{file.name}</a>
          <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={startCamera}>
            <Camera />{fromCamera ? "Retake" : "Scan"}
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={() => input.current?.click()}>Replace</Button>
        </div>
        {preview && (file.type === "application/pdf"
          ? <iframe title="Original bill" src={preview} className="h-[30dvh] w-full lg:h-[55dvh]" />
          : <Image unoptimized width={900} height={1200} src={preview} alt="Original bill" className={`w-full object-contain p-3 lg:h-[55dvh] ${bill ? "h-[28dvh]" : "h-[52dvh]"}`} />)}
      </div>
      {bill && <div ref={scroll} className="min-w-0 p-4 lg:max-h-[60dvh] lg:overflow-y-auto lg:border-l">
        <fieldset disabled={!!busy} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={placeId} className="text-xs font-medium">Stock place{requiredPlace ? " *" : ""}</label>
            <select id={placeId} value={selectedPlace ?? ""} required={requiredPlace}
              disabled={!places.length} aria-invalid={missingPlace || undefined}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
              onChange={(event) => setPlaceChoice(event.target.value === "" ? null : Number(event.target.value))}>
              <option value="">{stockPlaceQuery.isLoading ? "Loading stock places…" : "Choose a stock place"}</option>
              {places.map((place) => <option key={place.sp_ID} value={place.sp_ID}>
                {place.code ? place.code + " · " : ""}{place.name}
              </option>)}
            </select>
            {stockPlaceQuery.isError && <p className="text-sm text-destructive">
              Could not load stock places. <button type="button" className="underline" onClick={() => void stockPlaceQuery.refetch()}>Retry</button>
            </p>}
            {requiredPlace && !stockPlaceQuery.isLoading && !stockPlaceQuery.isError && !places.length
              && <p className="text-sm text-muted-foreground">No stock places are available for this document type.</p>}
          </div>
          {review && choices && posting
            ? <>
              <BillPostingReview bill={bill} change={setBill} posting={posting}
                showPayment={!movement && type !== 2} perLineStock={billStockSettings(type, stockEffect).perLine}
                charges={charges} inputs={chargeInputs}
                setInput={(id, charge) => setChargeInputs((inputs) => ({ ...inputs, [id]: charge }))} />
              <MatchReview review={review} bill={bill} type={type} choices={choices} change={setChoices} />
            </>
            : <BillFields bill={bill} type={type} change={changeBill}
              selectedParty={selectedParty} selectParty={selectParty} selectedItems={selectedItems} selectItem={selectItem} />}
        </fieldset>
      </div>}
    </div>}
    {!cameraOpen && (file || error) && <div className="space-y-2 border-t bg-background px-5 py-4">
      {error && <p role="alert" className="max-h-24 overflow-auto break-words text-sm text-destructive">{error}</p>}
      {question && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{question}</p>}
      {missingAccount && <p role="status" className="text-sm text-destructive">Select both posting accounts and a costing method for the new items.</p>}
      {missingPlace && <p role="status" className="text-sm text-destructive">Choose a stock place before creating the invoice.</p>}
      {confirmationIssue && !missingAccount && !missingParty && <p role="status" className="text-sm text-destructive">{confirmationIssue}</p>}
      {postingIssue && <p role="status" className="text-sm text-destructive">
        {postingIssue} {inventoryQuery.isError && <button className="underline" type="button" onClick={() => void inventoryQuery.refetch()}>Retry</button>}
      </p>}
      {review && creates && <p className="text-xs text-muted-foreground">Confirmation also saves the new customer, supplier, or item records listed above.</p>}
      {needsConfirmation && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 size-4 shrink-0" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        <span>{differentCompany && "Use " + company?.compName + " despite the different GSTIN on the document. "}
          {hasDraft && "Discard the unsaved manual invoice when this upload succeeds."}</span>
      </label>}
      {file && <div className="flex flex-wrap items-center justify-end gap-2">
        {review && <Button variant="ghost" disabled={!!busy} onClick={() => { setReview(undefined); setChoices(undefined); setConfirmed(false); setError(""); }}>Back</Button>}
        <Button type="button" variant="outline" disabled={!!busy || !scope} onClick={() => void saveDraft()}>
          <Save />{ready ? "Save ready draft" : draft ? "Update draft" : "Save draft"}
        </Button>
        <Button type="button" disabled={!!busy || !!question || (!!review && (!ready || (!!needsConfirmation && !confirmed)))}
          onClick={work}>
          {busy ? <><Loader2 className="animate-spin" />{busy}</> : !bill ? <><ScanLine />{fromCamera ? "Upload & read with Gemini" : "Read with Gemini"}</>
            : <>{review ? "Confirm & create " + title.toLowerCase() : "Check matches"}<ArrowRight /></>}
        </Button>
      </div>}
    </div>}
  </DialogContent>;
}
