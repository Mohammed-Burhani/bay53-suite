"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ArrowLeft,
  Save,
  Loader2,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { useInvoiceCreate, useInvoiceById, useInvoiceItemStock, useTncSearch, useExtraCharges } from "@/lib/hooks/useInvoices";
import { useStockPlaces, useItemSearch, useLedgersByGroup } from "@/lib/hooks/useReports";
import { LedgerSearchInput } from "@/components/reports/LedgerSearchInput";
import { QuickAddLedgerDialog } from "@/components/invoice/QuickAddLedgerDialog";
import { QuickAddItemDialog } from "@/components/invoice/QuickAddItemDialog";
import { InvoiceBankLedger, InvoiceReferenceButton, InvoiceTransactionButton, RateHistoryButton } from "@/components/invoice/InvoiceLookups";
import { isBankPayment } from "@/lib/invoices/lookups";
import { isPurchaseSide } from "@/lib/invoices/quick-add";
import type { Item, Ledger } from "@/lib/types/reports.types";
import type { InvoiceDetail, InvoiceCreateExtraCharge, InvoiceCreatePayload } from "@/lib/types/invoice.types";
import type { Tnc } from "@/lib/types/master.types";
import { computeCharges, defaultInput, round2, sortCharges, type ChargeInput } from "@/lib/invoices/extra-charges";
import { getActiveRules } from "@/lib/invoice-validation";
import { auth } from "@/lib/auth";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";

// ═══════════════════════════════════════════════════════════════════
//  TYPES matching the curl POST /Invoice/Create payload
// ═══════════════════════════════════════════════════════════════════

interface LineItem {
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
  inventoryMoved: number;
  currentStck: number;
  unitName?: string;
  conversion: number;
  // Sub-details
  invoiceItemSubDetail: ItemSubDetail[];
}

interface ItemSubDetail {
  id: number;
  sessionId: string;
  subDetId: number;
  invDetId: number;
  new0_Against1: boolean;
  qty: number;
  effect: number;
  invCode: number;
  refName: string;
  invType: number;
  subDetIdRef: number;
  conversion: number;
}

interface TncRow {
  tempId: string;
  tncID: number;
}

interface FooterNoteRow {
  tempId: string;
  title: string;
  note: string;
}

// ═══════════════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════════════

const todayStr = () => format(new Date(), "yyyy-MM-dd");

// Edit-prefill helpers: coerce unknown API values into form-shaped strings.
const REC_BY_OPTIONS = ["Credit", "Cash", "Bank", "Adjust"];

function editStr(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}
// API dates arrive ISO-ish ("2026-06-01T11:00:03.1"); the date inputs want "yyyy-MM-dd".
function editDate(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  try {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? "" : format(d, "yyyy-MM-dd");
  } catch {
    return "";
  }
}

function emptyLineItem(tempId: string): LineItem {
  return {
    tempId, item_ID: 0, invDetID: 0, invCode: 0, itemName: "", sno: 0,
    std_Qty: 1, conv_Qty: 1, conv_Unit: 0, std_Rate: 0, conv_Rate: 0, cost_Rate: 0,
    discount1: 0, discount2: 0, discount3: 0, rateDiscount: 0, amount: 0,
    vatPer: 0, cgstPercent: 0, cgstAmount: 0, sgstPercent: 0, sgstAmount: 0,
    igstPercent: 0, igstAmount: 0,
    mfrItemName: "", itemDescription: "",
    vehicleWeigth: 0, emptyBoxWeigth: 0, totalWeigth: 0, emptyBoxes: 0, rackId: 0,
    inventoryMoved: 0, currentStck: 0, conversion: 1,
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
function applyAmounts(li: LineItem, interState: boolean): LineItem {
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
  if (li.conv_Unit === 0) {
    li.conv_Qty = li.std_Qty;
    li.conv_Rate = li.std_Rate;
    li.conversion = 1;
  }
  return li;
}

// One stock-movement entry per line, as stored by the backend for valid invoices:
// { qty: <line qty>, effect: -1 (out), new0_Against1: false (fresh movement), conversion: 1 }.
function buildStockSubDetail(li: LineItem, invType: number): ItemSubDetail[] {
  const existing = (li.invoiceItemSubDetail ?? []).filter((sd) => sd.qty > 0);
  if (existing.length === 1 && li.conv_Unit === 0 && !existing[0].new0_Against1 && !existing[0].refName && !existing[0].subDetIdRef) {
    return [{ ...existing[0], qty: li.std_Qty }];
  }
  if (existing.length > 0) {
    return existing; // edit mode — send back the restored entries
  }
  return [{
    id: 0, sessionId: "",
    subDetId: 0, invDetId: 0,
    new0_Against1: false,
    qty: li.std_Qty,
    effect: -1, // sales/challan: stock out
    invCode: 0, refName: "",
    invType,
    subDetIdRef: 0,
    conversion: li.conversion || 1,
  }];
}

// ═══════════════════════════════════════════════════════════════════
//  ITEM SEARCH COMBOBOX (reused)
// ═══════════════════════════════════════════════════════════════════

function InvoiceDisclosure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="group/disclosure min-w-0">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 shrink-0 transition-transform group-open/disclosure:rotate-180" />
        {label}
      </summary>
      <div className="border-t px-3 py-4">{children}</div>
    </details>
  );
}

const itemRowColumns = "md:grid-cols-[minmax(0,2.3fr)_minmax(4.5rem,0.65fr)_minmax(5rem,0.8fr)_minmax(6rem,0.85fr)_auto]";

function ItemSearchCell({
  value, label, onSelect, onQuickAdd, errorId, rowNumber, autoOpen = false,
}: {
  value: number;
  /** Name to show when the row was filled from outside the dropdown (edit prefill, quick add). */
  label?: string;
  onSelect: (item: Item) => void;
  /** Opens quick add. Receives whatever the user had typed in the search box. */
  onQuickAdd?: (typedName: string) => void;
  errorId?: string;
  rowNumber: number;
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [search, setSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  // Debounced server-side search — fires /Item/Search with `name` = typed characters
  const { data: results = [], isFetching } = useItemSearch(search);
  const hasSearch = search.trim().length > 0;

  const shownName = value ? (label || selectedItem?.name) : undefined;

  return (
    <div className="flex items-center gap-1">
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open}
          aria-label={`Item ${rowNumber}: ${shownName || "Search item"}`}
          aria-invalid={!!errorId || undefined} aria-describedby={errorId}
          className="h-11 min-w-0 flex-1 justify-between text-left font-normal md:h-9">
          {shownName ? <span className="truncate">{shownName}</span>
            : <span className="text-muted-foreground">Search item...</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[420px] max-w-[var(--radix-popover-content-available-width)] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search by name, HSN, code..." value={search} onValueChange={setSearch} />
          <CommandList>
            {!hasSearch ? (
              <CommandEmpty>Type to search...</CommandEmpty>
            ) : results.length === 0 ? (
              <CommandEmpty>
                {isFetching ? (
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                ) : (
                  "No items found."
                )}
              </CommandEmpty>
            ) : (
              <CommandGroup className="max-h-[250px] overflow-auto">
                {results.map((item) => (
                  <CommandItem key={item.item_ID} value={`${item.name} ${item.item_ID}`}
                    onSelect={() => { setSelectedItem(item); onSelect(item); setOpen(false); setSearch(""); }}>
                    <Check className={cn("mr-2 h-4 w-4 shrink-0", value === item.item_ID ? "opacity-100" : "opacity-0")} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{item.name}</div>
                      <div className="flex gap-2 text-[10px] text-muted-foreground">
                        {item.hsnNo && <span>HSN: {item.hsnNo}</span>}
                        {item.std_Unit && <span>Unit: {item.std_Unit}</span>}
                        {item.std_Sell_Rate > 0 && <span>Rate: ₹{item.std_Sell_Rate}</span>}
                      </div>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
          {onQuickAdd && (
            <div className="border-t p-1">
              <Button type="button" variant="ghost" size="sm" className="w-full justify-start gap-2 text-primary"
                onClick={() => { setOpen(false); onQuickAdd(search.trim()); }}>
                <Plus className="h-4 w-4" />
                {search.trim() ? `Add "${search.trim()}" as new item` : "Quick add item"}
              </Button>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
    {onQuickAdd && (
      <Button type="button" variant="outline" size="icon" className="size-11 shrink-0 md:size-9"
        title="Quick add item" aria-label="Quick add item" onClick={() => onQuickAdd("")}>
        <Plus className="h-4 w-4" />
      </Button>
    )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  TNC SEARCH COMBOBOX (for Terms & Conditions dropdown)
// ═══════════════════════════════════════════════════════════════════

function TncSearchCell({
  value, onSelect,
}: {
  value: number; onSelect: (tnc: Tnc) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedTnc, setSelectedTnc] = useState<Tnc | null>(null);
  const { data: results = [], isFetching } = useTncSearch(search);
  const hasSearch = search.trim().length > 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open}
          className="w-full justify-between font-normal text-left h-9">
          {selectedTnc ? <span className="truncate">{selectedTnc.name}</span>
            : <span className="text-muted-foreground">Search TNC...</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[420px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search TNC..." value={search} onValueChange={setSearch} />
          <CommandList>
            {!hasSearch ? (
              <CommandEmpty>Type to search TNC...</CommandEmpty>
            ) : results.length === 0 ? (
              <CommandEmpty>
                {isFetching ? (
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                ) : (
                  "No TNC found."
                )}
              </CommandEmpty>
            ) : (
              <CommandGroup className="max-h-[250px] overflow-auto">
                {results.map((tnc) => (
                  <CommandItem key={tnc.tncID} value={`${tnc.name} ${tnc.tncID}`}
                    onSelect={() => { setSelectedTnc(tnc); onSelect(tnc); setOpen(false); setSearch(""); }}>
                    <Check className={cn("mr-2 h-4 w-4 shrink-0", value === tnc.tncID ? "opacity-100" : "opacity-0")} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{tnc.name}</div>
                      {tnc.description && <div className="text-[10px] text-muted-foreground truncate">{tnc.description}</div>}
                      <div className="text-[10px] text-muted-foreground">ID: {tnc.tncID}</div>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  PROPS
// ═══════════════════════════════════════════════════════════════════

interface InvoiceCreateFormProps {
  invType: number;
  title: string;
  backUrl: string;
  /** When set, the form loads this invoice via GetById, prefills every field, and updates (not creates) on save. */
  editInvCode?: number;
}

// ═══════════════════════════════════════════════════════════════════
//  MAIN FORM
// ═══════════════════════════════════════════════════════════════════

export function InvoiceCreateForm({ invType, title, backUrl, editInvCode }: InvoiceCreateFormProps) {
  const router = useRouter();
  const createMutation = useInvoiceCreate();

  // Master data
  const { data: stockPlaces = [], isLoading: loadingSp } = useStockPlaces();
  const { data: allLedgers = [], isLoading: loadingLedgers } = useLedgersByGroup();

  // Edit mode: fetch the invoice once and prefill all fields (see effect below).
  const {
    data: editDetail,
    isLoading: loadingEdit,
    isError: editError,
  } = useInvoiceById(editInvCode, invType, !!editInvCode);

  // ── Section 1: Basic Info ─────────────────────────────────────
  const [date, setDate] = useState(todayStr());
  const [billNo, setBillNo] = useState("");
  const [invoiceNo, setInvoiceNo] = useState<number>(0);
  // Stock place id. null = nothing picked yet. The API returns sp_ID = 0 for real
  // stock places, so 0 is a VALID selection — only null blocks submit.
  const [spCode, setSpCode] = useState<number | null>(null);
  const [gstType, setGstType] = useState<number>(0);
  // Supply type: false = intra-state (CGST+SGST), true = inter-state (IGST)
  const [interState, setInterState] = useState(false);
  const [useInCompany, setUseInCompany] = useState(true);
  const [projectSiteId, setProjectSiteId] = useState<number>(0);

  // ── Section 2: Party ─────────────────────────────────────────
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<number[]>([]);
  const [selectedLedgers, setSelectedLedgers] = useState<
    Array<{ ledger_id: number; name: string; group: string | null }>
  >([]);
  const [partyName, setPartyName] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [shipToName, setShipToName] = useState("");
  const [shipToAddress, setShipToAddress] = useState("");
  const [attenTo, setAttenTo] = useState("");
  const [stateCode, setStateCode] = useState<number>(0);

  // Auto-fill party name/address from ledger
  useEffect(() => {
    if (selectedLedgers.length > 0) {
      const l = selectedLedgers[0];
      setPartyName(l.name);
      const full = allLedgers.find((x) => x.ledger_id === l.ledger_id);
      setPartyAddress(full?.address || "");
    } else { setPartyName(""); setPartyAddress(""); }
  }, [selectedLedgers, allLedgers]);

  // ── Edit prefill: map /Invoice/GetById detail back into the form state ──
  // Runs once, after BOTH the detail and the ledger master data have loaded.
  const prefilledRef = useRef(false);
  // State mirror of prefilledRef so the render can keep showing the loader
  // until the form fields are actually populated (not just fetched).
  const [prefilledInvoiceCode, setPrefilledInvoiceCode] = useState<number | null>(null);
  const prefilled = prefilledInvoiceCode === editInvCode;

  // Reset prefill flag when editInvCode changes (navigating between invoices)
  useEffect(() => {
    prefilledRef.current = false;
    setPrefilledInvoiceCode(null);
  }, [editInvCode]);

  useEffect(() => {
    if (!editInvCode || !editDetail || prefilledRef.current) return;
    // Ensure the detail has valid data (id or invCode)
    const invoiceId = editDetail.id ?? (editDetail as any).invCode;
    if (!invoiceId) return;
    if (loadingLedgers) return; // wait so the party ledger name resolves

    const d = editDetail;
    const ledger = allLedgers.find((l) => l.ledger_id === d.ledger_ID);

    // Section 1: Basic Info
    setDate(editDate(d.date) || todayStr());
    setBillNo(editStr(d.bill_No));
    setInvoiceNo(d.invoiceNo || 0);
    setSpCode(d.spCode ?? null);
    setGstType(Number((d as any).gstType ?? d.taxableType ?? 0));
    setUseInCompany(d.useInCompany !== false);
    setProjectSiteId(Number((d as any).projectSiteId ?? 0));

    // Section 2: Party (party name/address auto-fill from the ledger below)
    setPartyName(ledger?.name ?? editStr(d.partyName));
    setPartyAddress(ledger?.address ?? "");
    setSelectedLedgerIds(d.ledger_ID ? [d.ledger_ID] : []);
    setSelectedLedgers(
      ledger
        ? [{ ledger_id: ledger.ledger_id, name: ledger.name, group: ledger.group ?? null }]
        : d.ledger_ID
          ? [{ ledger_id: d.ledger_ID, name: editStr(d.partyName), group: null }]
          : []
    );
    setShipToName(editStr(d.shipToName));
    setShipToAddress(editStr(d.shipToAddress));
    setAttenTo(editStr(d.attenTo));
    setStateCode(Number((d as any).state ?? 0));

    // Section 3: References
    setRefNo(editStr(d.refNo));
    setRefDate(editDate(d.refDate));
    setOrderNo(editStr(d.orderNo));
    setOrderDate(editDate(d.orderDate));
    setYourRefNo(editStr(d.yourRefNo));
    setYourRefDate(editDate(d.yourRefDate));
    setPoNumber(editStr(d.poNumber));
    setOtherRefNo(editStr(d.otherRefNo));
    setOtherRefDate(editDate(d.otherRefDate));
    setSubject(editStr(d.subject));
    setNote(editStr(d.note));

    // Section 4: Items — keep the exact amounts/GST split from the API
    const items = Array.isArray(d.invoiceItemDetail) ? d.invoiceItemDetail : [];
    setInterState(items.some((li) => li.igstAmount > 0) && !items.some((li) => li.cgstAmount > 0 || li.sgstAmount > 0));
    setLineItems(items.map((li, i) => ({
      tempId: `edit_${i}`,
      item_ID: li.item_ID,
      invDetID: li.invDetID ?? 0,
      invCode: li.invCode ?? editInvCode,
      itemName: editStr(li.mfrItemName || li.itemDescription),
      hsnNo: editStr(li.hsnNo),
      sno: li.sno || i + 1,
      std_Qty: li.std_Qty, conv_Qty: li.conv_Qty, conv_Unit: li.conv_Unit ?? 0,
      std_Rate: li.std_Rate, conv_Rate: li.conv_Rate, cost_Rate: li.cost_Rate,
      discount1: li.discount1, discount2: li.discount2, discount3: li.discount3,
      rateDiscount: li.rateDiscount,
      amount: li.amount,
      vatPer: li.vatPer,
      cgstPercent: li.cgstPercent, cgstAmount: li.cgstAmount,
      sgstPercent: li.sgstPercent, sgstAmount: li.sgstAmount,
      igstPercent: li.igstPercent, igstAmount: li.igstAmount,
      mfrItemName: editStr(li.mfrItemName), itemDescription: editStr(li.itemDescription),
      vehicleWeigth: li.vehicleWeigth, emptyBoxWeigth: li.emptyBoxWeigth,
      totalWeigth: li.totalWeigth, emptyBoxes: li.emptyBoxes, rackId: li.rackId ?? 0,
      inventoryMoved: li.inventoryMoved, currentStck: li.currentStck, conversion: li.conversion,
      invoiceItemSubDetail: (li.invoiceItemSubDetail ?? []).map((sd) => ({
        id: sd.id ?? 0, sessionId: sd.sessionId ?? "",
        subDetId: sd.subDetId, invDetId: sd.invDetId, new0_Against1: sd.new0_Against1,
        qty: sd.qty, effect: sd.effect, invCode: sd.invCode,
        refName: editStr(sd.refName), invType: sd.invType, subDetIdRef: sd.subDetIdRef ?? 0,
        conversion: sd.conversion,
      })),
    })));

    // Section 5: Extra charges — switch on each saved charge by master id. Tax rows
    // (CGST/SGST/IGST) are derived from the items again, so their saved amounts are ignored.
    const charges = Array.isArray(d.invoiceExtraCharges) ? d.invoiceExtraCharges : [];
    const restored: Record<number, ChargeInput> = {};
    charges.forEach((c) => {
      if (c.effectOnTotal === 0) return;
      restored[c.extra_Charge_ID] = {
        enabled: true,
        percent: Number(c.perVal ?? 0),
        amount: Math.abs(Number(c.charges || c.amount || 0)),
      };
    });
    setChargeInputs(restored);

    // Section 6: TNC
    const tncArr = Array.isArray(d.invoiceTncMap) ? (d.invoiceTncMap as any[]) : [];
    setTncList(tncArr.map((t, i) => ({ tempId: `edit_tnc_${i}`, tncID: Number(t?.tncID ?? t?.id ?? 0) })));

    // Section 7: Footer notes
    const fnArr = Array.isArray(d.footerXML) ? (d.footerXML as any[]) : [];
    setFooterNotes(fnArr.map((f, i) => ({ tempId: `edit_fn_${i}`, title: editStr(f?.title), note: editStr(f?.note) })));

    // Section 8: Financial
    setRecBy(editStr(d.recBy));
    setDueDays(d.dueDays ?? 0);
    const rounded = d as unknown as { isRoundOff?: boolean; roundedBill?: boolean };
    setIsRoundOff((rounded.isRoundOff ?? rounded.roundedBill ?? true) !== false);
    setProfit(d.profit ?? 0);
    setProfitPer(Number((d as any).profitPer ?? 0));
    setBillStatus(Number((d as any).billStatus ?? 0));
    setPrecision(Number((d as any).precision ?? 0));

    prefilledRef.current = true;
    setPrefilledInvoiceCode(editInvCode);
  }, [editInvCode, editDetail, allLedgers, loadingLedgers]);

  // ── Section 3: References ─────────────────────────────────────
  const [refNo, setRefNo] = useState("");
  const [refDate, setRefDate] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [orderDate, setOrderDate] = useState("");
  const [yourRefNo, setYourRefNo] = useState("");
  const [yourRefDate, setYourRefDate] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [otherRefNo, setOtherRefNo] = useState("");
  const [otherRefDate, setOtherRefDate] = useState("");
  const [subject, setSubject] = useState("");
  const [note, setNote] = useState("");

  // ── Section 4: Items ─────────────────────────────────────────
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [activeRow, setActiveRow] = useState<string | null>(null);
  const [detailsRow, setDetailsRow] = useState<string | null>(null);
  const [newItemRow, setNewItemRow] = useState<string | null>(null);
  const activeLine = lineItems.find((l) => l.tempId === activeRow) ?? lineItems[0];
  const selectedStockPlace = stockPlaces.find((place) => place.sp_ID === spCode);
  const stock = useInvoiceItemStock(activeLine?.item_ID, activeLine?.stockItemName, selectedStockPlace,
    !!activeRow && activeLine?.tempId === activeRow);

  const addLineItem = useCallback(() => {
    const tempId = `item_${Date.now()}_${lineItems.length}`;
    setLineItems((prev) => [...prev, emptyLineItem(tempId)]);
    setActiveRow(tempId);
    setNewItemRow(tempId);
  }, [lineItems.length]);

  const removeLineItem = useCallback((tempId: string) => {
    setLineItems((prev) => prev.filter((li) => li.tempId !== tempId));
  }, []);

  const updateLineItem = useCallback((tempId: string, patch: Partial<LineItem>) => {
    setLineItems((prev) => prev.map((li) => {
      if (li.tempId !== tempId) return li;
      const updated = { ...li, ...patch };
      const amountsChanged = li.std_Qty !== updated.std_Qty || li.std_Rate !== updated.std_Rate ||
        li.discount1 !== updated.discount1 || li.discount2 !== updated.discount2 ||
        li.discount3 !== updated.discount3 || li.vatPer !== updated.vatPer;
      return amountsChanged ? applyAmounts(updated, interState) : updated;
    }));
  }, [interState]);

  // Switching supply type re-splits GST on every existing line
  const changeSupplyType = useCallback((inter: boolean) => {
    setInterState(inter);
    setLineItems((prev) => prev.map((li) => applyAmounts({ ...li }, inter)));
  }, []);

  // When an item is picked from the search dropdown, auto-fill its defaults
  const handleItemSelect = useCallback((tempId: string, item: Item) => {
    setLineItems((prev) =>
      prev.map((li) =>
        li.tempId !== tempId ? li : applyAmounts({
          ...li,
          item_ID: item.item_ID,
          itemName: item.name,
          stockItemName: item.name,
          hsnNo: item.hsnNo,
          lastPurchaseRate: item.last_PurchaseRate,
          unitName: item.std_Unit,
          std_Rate: item.std_Sell_Rate || 0,
          vatPer: item.vatPer || 0,
          discount1: 0, discount2: 0, discount3: 0,
        }, interState)
      )
    );
  }, [interState]);

  // ── Quick add (ledger / item masters) ─────────────────────────
  const supplierSide = isPurchaseSide(invType);
  const [quickLedger, setQuickLedger] = useState<{ open: boolean; name: string }>({ open: false, name: "" });
  // tempId = the line the new item goes on; null = first empty line, or a new one.
  const [quickItem, setQuickItem] = useState<{ open: boolean; name: string; tempId: string | null }>({ open: false, name: "", tempId: null });

  const handleLedgerCreated = useCallback((ledger: Ledger) => {
    setSelectedLedgerIds([ledger.ledger_id]);
    setSelectedLedgers([{ ledger_id: ledger.ledger_id, name: ledger.name, group: ledger.group ?? null }]);
  }, []);

  const handleQuickItemCreated = useCallback((item: Item) => {
    const target = quickItem.tempId ?? lineItems.find((li) => !li.item_ID)?.tempId;
    if (target) {
      handleItemSelect(target, item);
      return;
    }
    const tempId = `item_${Date.now()}_${lineItems.length}`;
    setLineItems((prev) => [...prev, emptyLineItem(tempId)]);
    handleItemSelect(tempId, item);
  }, [quickItem.tempId, lineItems, handleItemSelect]);

  // ── Section 5: Extra Charges ─────────────────────────────────
  // Every master charge is listed; chargeInputs holds only what the user touched.
  const {
    data: chargeMasters = [], isLoading: loadingCharges, isError: chargesError, refetch: retryCharges,
  } = useExtraCharges();
  const sortedMasters = useMemo(() => sortCharges(chargeMasters), [chargeMasters]);
  const [chargeInputs, setChargeInputs] = useState<Record<number, ChargeInput>>({});
  const [chargeFilter, setChargeFilter] = useState("");
  const [appliedOnly, setAppliedOnly] = useState(false);

  const updateCharge = useCallback((id: number, patch: Partial<ChargeInput>) => {
    const master = chargeMasters.find((m) => m.extraCharges_ID === id);
    setChargeInputs((prev) => {
      const cur = prev[id] ?? (master ? defaultInput(master) : { enabled: false, percent: 0, amount: 0 });
      const next = { ...cur, ...patch };
      // typing a value into a charge switches it on
      if (patch.enabled === undefined && (patch.percent ?? patch.amount ?? 0) > 0) next.enabled = true;
      return { ...prev, [id]: next };
    });
  }, [chargeMasters]);

  // ── Section 6: TNC ───────────────────────────────────────────
  const [tncList, setTncList] = useState<TncRow[]>([]);
  const addTnc = () => setTncList((p) => [...p, { tempId: `tnc_${Date.now()}_${p.length}`, tncID: 0 }]);
  const removeTnc = (id: string) => setTncList((p) => p.filter((r) => r.tempId !== id));
  const updateTnc = (id: string, patch: Partial<TncRow>) =>
    setTncList((p) => p.map((r) => r.tempId === id ? { ...r, ...patch } : r));

  // ── Section 7: Footer Notes ──────────────────────────────────
  const [footerNotes, setFooterNotes] = useState<FooterNoteRow[]>([]);
  const addFooterNote = () => setFooterNotes((p) => [...p, { tempId: `fn_${Date.now()}_${p.length}`, title: "", note: "" }]);
  const removeFooterNote = (id: string) => setFooterNotes((p) => p.filter((r) => r.tempId !== id));
  const updateFooterNote = (id: string, patch: Partial<FooterNoteRow>) =>
    setFooterNotes((p) => p.map((r) => r.tempId === id ? { ...r, ...patch } : r));

  // ── Section 8: Financial Settings ────────────────────────────
  const [recBy, setRecBy] = useState("");
  // Display-only (not in the save payload yet)
  const [transportBy, setTransportBy] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  const [lrNo, setLrNo] = useState("");
  const [salesLedgerName, setSalesLedgerName] = useState("GST Sales");
  const [salesmanName, setSalesmanName] = useState("");
  const [dueDays, setDueDays] = useState(0);
  const [billStatus, setBillStatus] = useState(0);
  const [profit, setProfit] = useState(0);
  const [profitPer, setProfitPer] = useState(0);
  const [isMaxVAT] = useState(true);
  const [isRoundOff, setIsRoundOff] = useState(true);
  const [precision, setPrecision] = useState(0);

  // Collapsible state for advanced sections
  const [setupSection, setSetupSection] = useState<"options" | "shipping" | "references" | null>(null);
  const [showTnc, setShowTnc] = useState(false);
  const [showFooter, setShowFooter] = useState(false);

  // ── Totals ───────────────────────────────────────────────────
  const totals = useMemo(() => {
    const itemSubTotal = round2(lineItems.reduce((s, li) => s + li.amount, 0));
    let cgst = 0, sgst = 0, igst = 0;
    lineItems.forEach((li) => { cgst += li.cgstAmount; sgst += li.sgstAmount; igst += li.igstAmount; });
    const charges = computeCharges(
      sortedMasters, chargeInputs,
      { taxable: itemSubTotal, cgst, sgst, igst, interState },
      isRoundOff
    );
    return { itemSubTotal, cgst, sgst, igst, ...charges };
  }, [lineItems, sortedMasters, chargeInputs, isRoundOff, interState]);
  const roundOff = totals.roundOff;

  // ── Validation ───────────────────────────────────────────────
  // GLOBAL_RULES (lib/invoice-validation.ts) apply to every invoice type by
  // default; INVOICE_TYPE_VALIDATION_OVERRIDES lets a specific invType disable
  // rules that don't apply to it (e.g. Quotation/Enquiry have no payment yet)
  // or add its own local-only rules.
  const formRef = useRef<HTMLDivElement>(null);
  const [validationAttempts, setValidationAttempts] = useState(0);
  const validationContext = { invType, selectedLedgerIds, spCode, billNo, recBy, lineItems };
  const rules = getActiveRules(invType);
  const issues: Record<string, string> = Object.fromEntries(rules
    .filter((rule) => !rule.check(validationContext))
    .map(({ id, message }) => [id, message]));
  if (!date) issues.date = "Enter an invoice date";
  if (chargesError) issues.charges = "Could not load extra charges.";
  if (!loadingCharges && !chargesError && totals.missingGst.length > 0) {
    issues.charges = `Configure ${totals.missingGst.join(", ").toUpperCase()} in Extra Charges before saving`;
  }
  const errors = validationAttempts > 0 ? issues : {};

  useEffect(() => {
    if (!validationAttempts) return;
    const invalidControls = formRef.current?.querySelectorAll<HTMLElement>('[aria-invalid="true"]');
    const first = Array.from(invalidControls ?? []).find((control) => control.getClientRects().length > 0);
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [validationAttempts]);

  const draftKey = `${invType}:${editInvCode ?? "new"}`;
  const draft = JSON.stringify({
    date, billNo, invoiceNo, spCode, gstType, interState, useInCompany, projectSiteId,
    selectedLedgerIds, partyName, partyAddress, shipToName, shipToAddress, attenTo, stateCode,
    refNo, refDate, subject, lineItems, chargeInputs, recBy, dueDays, isRoundOff,
    transportBy, vehicleNo, lrNo, note, salesLedgerName, salesmanName,
  });
  const draftBaseline = useRef<{ key: string; value: string } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leaveButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (editInvCode && !prefilled) return;
    if (draftBaseline.current?.key !== draftKey) {
      draftBaseline.current = { key: draftKey, value: draft };
    }
    if (draftBaseline.current.value === draft) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (draftBaseline.current?.value === draft) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [draftKey, draft, editInvCode, prefilled]);

  const leaveForm = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (draftBaseline.current?.key === draftKey && draftBaseline.current.value !== draft) {
      leaveButton.current = event.currentTarget;
      setConfirmLeave(true);
    } else {
      router.push(backUrl);
    }
  };

  // ── Extra charge list helpers ────────────────────────────────
  const appliedRows = useMemo(() => totals.rows.filter((r) => r.enabled && r.amount > 0), [totals.rows]);
  const appliedCount = appliedRows.length;
  const visibleCharges = useMemo(() => {
    const q = chargeFilter.trim().toLowerCase();
    return totals.rows.filter(
      (r) => (!appliedOnly || (r.enabled && r.amount > 0)) && (!q || r.master.name.toLowerCase().includes(q))
    );
  }, [totals.rows, chargeFilter, appliedOnly]);

  // ── Submit ───────────────────────────────────────────────────
  const handleSubmit = () => {
    if (Object.keys(issues).length > 0) {
      setValidationAttempts((count) => count + 1);
      return;
    }
    const sessionId = auth.getSessionId();
    if (!sessionId) { toast.error("Session expired"); return; }

    // Build item details — only include non-zero sub-details
    const itemDetails = lineItems.map((li, idx) => ({
      id: 0, sessionId: "", invDetID: li.invDetID, invCode: li.invCode, sno: idx + 1,
      item_ID: li.item_ID, sp_Code: spCode ?? 0,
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
      invoiceItemSubDetail: buildStockSubDetail(li, invType).map((sd) => ({ ...sd, sessionId: "" })),
      currentStck: li.currentStck, conversion: li.conversion || 1,
    }));

    // Every switched-on charge, tax rows (CGST/SGST/IGST) included.
    const ec: InvoiceCreateExtraCharge[] = totals.rows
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

    const tnc = tncList.map((r) => ({ id: 0, sessionId: "", tncID: r.tncID }));
    const footer = footerNotes.map((r) => ({ title: r.title, note: r.note }));

    const payload: Omit<InvoiceCreatePayload, "sessionId"> = {
      id: editInvCode ?? 0,
      ledger_ID: selectedLedgerIds[0] || 0,
      project_Ledger_ID: null,
      inv_Type: invType,
      invoiceNo,
      bill_No: billNo,
      date: new Date(date).toISOString(),
      spCode: spCode ?? 0,
      dueDays,
      item_SubTotal: totals.itemSubTotal,
      extra_SubTotal: totals.extraSubTotal,
      roundOff,
      grandTotal: totals.grandTotal,
      profit,
      recBy,
      billType: 0, // TODO: add UI field if needed
      salesLedger: 0, // TODO: add UI field if needed
      purchaseLedger: 0, // TODO: add UI field if needed
      taxableType: gstType, 
      roundedBill: isRoundOff,
      salesman: null,
      isSalesAllowed: true,
      refNo,
      refDate: refDate ? new Date(refDate).toISOString() : null,
      orderNo,
      orderDate: orderDate ? new Date(orderDate).toISOString() : null,
      projectSiteId,
      invoiceItemDetail: itemDetails,
      invoiceExtraCharges: ec,
      invoiceTncMap: tnc,
      footerXML: footer,
      shipToName,
      shipToAddress,
      attenTo,
      subject,
      isRoundOff,
      precision,
      state: stateCode,
    };

    createMutation.mutate(payload, {
      onSuccess: (data) => {
        draftBaseline.current = { key: draftKey, value: draft };
        toast.success(
          editInvCode
            ? `${title} updated! Bill: ${data?.bill_No || billNo}`
            : `${title} created! Bill: ${data?.bill_No || billNo}`
        );
        router.push(backUrl);
      },
      onError: (err) => { toast.error(`Failed: ${err}`); console.error(err); },
    });
  };

  // ══════════════════════════════════════════════════════════════
  //  RENDER
  // ══════════════════════════════════════════════════════════════

  // Edit mode: block the form until the invoice is loaded (and prefilled).
  if (editInvCode) {
    if (editError) {
      return (
        <div className="flex flex-col items-center gap-3 p-16">
          <p className="font-medium text-destructive">Failed to load the {title.toLowerCase()}.</p>
          <Button variant="outline" onClick={() => router.push(backUrl)}>Go back</Button>
        </div>
      );
    }
    if (loadingEdit || !editDetail || !prefilled) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 p-16 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin" />
          <p>Loading {title.toLowerCase()} for editing…</p>
        </div>
      );
    }
  }

  const ledgerId = selectedLedgerIds[0] ?? 0;
  const ledgerName = selectedLedgers[0]?.name ?? "";
  const savedInvoice = editInvCode && editDetail?.ledger_ID && editDetail.bill_No && editDetail.date
    ? {
        id: editInvCode, invType, ledgerId: editDetail.ledger_ID,
        billNo: editDetail.bill_No, date: editDetail.date, recBy: editDetail.recBy,
        voucherId: editDetail.voucherId, voucherLedgers: editDetail.vouchLedgerDetails,
        partyName: allLedgers.find((ledger) => ledger.ledger_id === editDetail.ledger_ID)?.name || editStr(editDetail.partyName),
      }
    : undefined;
  const bankInvoice = savedInvoice && isBankPayment(recBy) && isBankPayment(savedInvoice.recBy)
    ? savedInvoice : undefined;

  return (
    <div ref={formRef} className="mx-auto flex w-full max-w-[1680px] flex-col gap-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" className="shrink-0" aria-label="Back" onClick={leaveForm} disabled={createMutation.isPending}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {editInvCode ? `Edit ${title}` : title}
          </h1>
          {editInvCode && billNo && <p className="text-sm text-muted-foreground">{billNo}</p>}
        </div>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        {/* ═══ LEFT COLUMN ════════════════════════════════════════ */}
        <div className="min-w-0 space-y-4">

          <Card className="gap-4 py-4">
            <CardHeader><CardTitle className="text-base">Invoice details</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(9rem,0.85fr)_minmax(8rem,0.9fr)_minmax(10rem,1.1fr)]">
                <div className="col-span-2 min-w-0 lg:col-span-1">
                  <LedgerSearchInput
                    selectedLedgerIds={selectedLedgerIds}
                    onLedgerIdsChange={setSelectedLedgerIds}
                    selectedLedgers={selectedLedgers}
                    onSelectedLedgersChange={setSelectedLedgers}
                    label="Party (Ledger)" placeholder="Search and select party..."
                    groups={null} multiSelect={false} required
                    error={errors.party}
                    quickAddLabel={supplierSide ? "Quick add supplier" : "Quick add customer"}
                    onQuickAdd={(name) => setQuickLedger({ open: true, name })}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="invoice-date">Date *</Label>
                  <Input id="invoice-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 px-2"
                    aria-invalid={!!errors.date || undefined} aria-describedby={errors.date ? "invoice-date-error" : undefined} />
                  {errors.date && <p id="invoice-date-error" className="text-sm text-destructive">{errors.date}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invoice-stock-place">Stock Place{rules.some(({ id }) => id === "stockPlace") && " *"}</Label>
                  <Select value={spCode === null ? "" : spCode.toString()} onValueChange={(v) => setSpCode(Number(v))} disabled={loadingSp}>
                    <SelectTrigger id="invoice-stock-place" className="h-9 w-full"
                      aria-invalid={!!errors.stockPlace || undefined} aria-describedby={errors.stockPlace ? "invoice-stock-error" : undefined}>
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {stockPlaces.map((sp) => (
                        <SelectItem key={sp.sp_ID} value={sp.sp_ID.toString()}>{sp.code} - {sp.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.stockPlace && <p id="invoice-stock-error" className="text-sm text-destructive">{errors.stockPlace}</p>}
                </div>
                <div className="col-span-2 min-w-0 space-y-1.5 lg:col-span-1">
                  <Label htmlFor="invoice-supply-type">Supply Type</Label>
                  <Select value={interState ? "inter" : "intra"} onValueChange={(v) => changeSupplyType(v === "inter")}>
                    <SelectTrigger id="invoice-supply-type" className="h-9 w-full">
                      <SelectValue>{interState ? "Inter-state" : "Intra-state"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="intra">Intra-state (CGST + SGST)</SelectItem>
                      <SelectItem value="inter">Inter-state (IGST)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                {([
                  ["options", "Invoice options"],
                  ["shipping", "Party & shipping"],
                  ["references", "References"],
                ] as const).map(([section, label]) => (
                  <Button key={section} type="button" variant={setupSection === section ? "secondary" : "outline"}
                    size="sm" aria-expanded={setupSection === section} aria-controls={"invoice-" + section}
                    onClick={() => setSetupSection(setupSection === section ? null : section)}>
                    {label}
                    <ChevronDown className={cn("size-4 transition-transform", setupSection === section && "rotate-180")} />
                  </Button>
                ))}
              </div>
              <div id="invoice-options" hidden={setupSection !== "options"}>
                <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="invoice-bill-no">Bill No.</Label>
                    <Input id="invoice-bill-no" placeholder="Auto" value={billNo} onChange={(e) => setBillNo(e.target.value)} className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Invoice No. (0=auto)</Label>
                    <Input type="number" min={0} value={invoiceNo} onChange={(e) => setInvoiceNo(parseInt(e.target.value) || 0)} className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>GST Type</Label>
                    <Select value={gstType.toString()} onValueChange={(v) => setGstType(Number(v))}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="0">Regular</SelectItem>
                        <SelectItem value="1">Composition</SelectItem>
                        <SelectItem value="2">Unregistered</SelectItem>
                        <SelectItem value="3">SEZ</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Project Site ID</Label>
                    <Input type="number" min={0} value={projectSiteId} onChange={(e) => setProjectSiteId(parseInt(e.target.value) || 0)} className="h-9" />
                  </div>
                  <div className="flex items-end space-x-2 pb-1.5">
                    <Checkbox id="useInCompany" checked={useInCompany} onCheckedChange={(v) => setUseInCompany(v === true)} />
                    <Label htmlFor="useInCompany" className="cursor-pointer">Use In Company</Label>
                  </div>
                </div>
              </div>
              <div id="invoice-shipping" hidden={setupSection !== "shipping"}>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Party Name</Label>
                    <Input value={partyName} onChange={(e) => setPartyName(e.target.value)} className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="invoice-ship-to">Ship To</Label>
                    <Input id="invoice-ship-to" placeholder="Name" value={shipToName} onChange={(e) => setShipToName(e.target.value)} className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Attention To</Label>
                    <Input placeholder="Attention" value={attenTo} onChange={(e) => setAttenTo(e.target.value)} className="h-9" />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Party Address</Label>
                    <Input value={partyAddress} onChange={(e) => setPartyAddress(e.target.value)} className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>State Code</Label>
                    <Input type="number" min={0} value={stateCode} onChange={(e) => setStateCode(parseInt(e.target.value) || 0)} className="h-9" />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Ship To Address</Label>
                    <Input placeholder="Address" value={shipToAddress} onChange={(e) => setShipToAddress(e.target.value)} className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Subject</Label>
                    <Input placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="h-9" />
                  </div>
                </div>
              </div>
              <div id="invoice-references" hidden={setupSection !== "references"}>
                <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <div className="space-y-1.5">
                    <Label htmlFor="invoice-ref-no">Ref No.</Label>
                    <div className="flex items-center gap-2">
                      <Input id="invoice-ref-no" value={refNo} className="h-11" onChange={(e) => {
                        setRefNo(e.target.value);
                        if (!e.target.value) setRefDate("");
                      }} />
                      <InvoiceReferenceButton ledgerId={ledgerId} partyName={ledgerName} refNo={refNo}
                        purchaseSide={supplierSide} editId={editInvCode} invType={invType}
                        onSelect={(number, sourceDate) => {
                          setRefNo(number);
                          setRefDate(editDate(sourceDate));
                        }} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="invoice-ref-date">Ref Date</Label>
                    <Input id="invoice-ref-date" type="date" value={refDate} className="h-11" onChange={(e) => setRefDate(e.target.value)} />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="min-w-0 gap-0 overflow-hidden py-0">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
              <div className="flex items-baseline gap-2">
                <CardTitle className="text-base">Line items</CardTitle>
                {lineItems.length > 0 && <span className="text-sm tabular-nums text-muted-foreground">{lineItems.length}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm"
                  onClick={() => setQuickItem({ open: true, name: "", tempId: null })}>
                  Quick add item
                </Button>
                {lineItems.length > 0 && (
                  <Button type="button" size="sm" onClick={addLineItem}><Plus /> Add item</Button>
                )}
              </div>
            </CardHeader>
            {lineItems.length === 0 ? (
              <CardContent className="border-t px-4 pb-4 pt-3 sm:px-6">
                <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-primary/25 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p id="invoice-items-error" className={cn("text-sm font-medium", errors.items && "text-destructive")}>
                      {errors.items || "No items added"}
                    </p>
                  </div>
                  <Button type="button" className="min-h-10" onClick={addLineItem}
                    aria-invalid={!!errors.items || undefined} aria-describedby={errors.items ? "invoice-items-error" : undefined}>
                    <Plus /> Add item
                  </Button>
                </div>
              </CardContent>
            ) : (
              <CardContent className="border-t p-0">
                <ul aria-label="Invoice line items" className="divide-y">
                  {lineItems.map((li, idx) => {
                    const expanded = detailsRow === li.tempId;
                    const itemErrorId = errors.itemPicked && li.item_ID <= 0 ? "item-error-" + li.tempId : undefined;
                    const qtyErrorId = errors.itemQty && li.std_Qty <= 0 ? "qty-error-" + li.tempId : undefined;
                    const itemLabel = li.itemName || "item " + (idx + 1);
                    return (
                      <Collapsible key={li.tempId} asChild open={expanded}
                        onOpenChange={(open) => setDetailsRow(open ? li.tempId : null)}>
                        <li className={cn("px-4 py-3 sm:px-6", activeLine?.tempId === li.tempId && "bg-primary/5")}
                          onClick={() => setActiveRow(li.tempId)}>
                          <div className={cn("grid grid-cols-3 items-start gap-3", itemRowColumns)}>
                            <div className="col-span-3 min-w-0 md:col-span-1">
                              <span className="mb-1 block text-xs font-medium text-muted-foreground">Item</span>
                              <ItemSearchCell value={li.item_ID} label={li.itemName} rowNumber={idx + 1}
                                errorId={itemErrorId} autoOpen={newItemRow === li.tempId}
                                onSelect={(item) => handleItemSelect(li.tempId, item)}
                                onQuickAdd={(name) => setQuickItem({ open: true, name, tempId: li.tempId })} />
                              {itemErrorId && <p id={itemErrorId} className="mt-1 text-xs text-destructive">Select an item.</p>}
                            </div>
                            <div className="min-w-0">
                              <Label htmlFor={"qty-" + li.tempId} className="mb-1 text-xs text-muted-foreground">
                                Qty{li.unitName ? " (" + li.unitName + ")" : ""}
                              </Label>
                              <Input id={"qty-" + li.tempId} type="number" min={0} step="any" value={li.std_Qty || ""}
                                aria-label={"Quantity for " + itemLabel} aria-invalid={!!qtyErrorId || undefined}
                                aria-describedby={qtyErrorId} onFocus={() => setActiveRow(li.tempId)}
                                onChange={(event) => updateLineItem(li.tempId, { std_Qty: parseFloat(event.target.value) || 0 })}
                                className="h-11 px-2 text-right tabular-nums md:h-9" />
                              {qtyErrorId && <p id={qtyErrorId} className="mt-1 text-xs text-destructive">Enter a quantity above zero.</p>}
                            </div>
                            <div className="min-w-0">
                              <Label htmlFor={"rate-" + li.tempId} className="mb-1 text-xs text-muted-foreground">Rate</Label>
                              <Input id={"rate-" + li.tempId} type="number" min={0} step="any" value={li.std_Rate || ""}
                                aria-label={"Rate for " + itemLabel}
                                onChange={(event) => updateLineItem(li.tempId, { std_Rate: parseFloat(event.target.value) || 0 })}
                                className="h-11 px-2 text-right tabular-nums md:h-9" />
                            </div>
                            <div className="min-w-0">
                              <span className="mb-1 block text-xs font-medium text-muted-foreground">Line amount</span>
                              <p className="flex min-h-11 items-center break-all font-semibold tabular-nums md:min-h-9">₹{li.amount.toFixed(2)}</p>
                            </div>
                            <div className="col-span-3 flex items-center justify-between gap-1 md:col-span-1 md:pt-5">
                              <CollapsibleTrigger asChild>
                                <Button type="button" variant="ghost" size="sm" className="h-9 px-2">
                                  <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
                                  <span className="md:hidden">Tax & discounts</span>
                                  <span className="hidden md:inline">Details</span>
                                </Button>
                              </CollapsibleTrigger>
                              <Button type="button" variant="ghost" size="icon" className="size-9 text-muted-foreground hover:text-destructive"
                                aria-label={"Remove item " + (idx + 1)} onClick={() => removeLineItem(li.tempId)}>
                                <Trash2 className="size-4" />
                              </Button>
                            </div>
                          </div>
                          <CollapsibleContent className="mt-3 space-y-3 rounded-lg border bg-background p-3">
                            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                              {(["discount1", "discount2", "discount3"] as const).map((key, index) => (
                                <div key={key} className="min-w-0 space-y-1">
                                  <Label htmlFor={key + "-" + li.tempId} className="text-xs text-muted-foreground">Discount {index + 1} %</Label>
                                  <Input id={key + "-" + li.tempId} aria-label={"Discount " + (index + 1) + " percent for item " + (idx + 1)}
                                    type="number" min={0} step="any" value={li[key] || ""}
                                    onChange={(event) => updateLineItem(li.tempId, { [key]: parseFloat(event.target.value) || 0 })}
                                    className="h-9 px-2 text-right tabular-nums" />
                                </div>
                              ))}
                              <div className="col-span-3 space-y-1 sm:col-span-1">
                                <Label htmlFor={"gst-" + li.tempId} className="text-xs text-muted-foreground">GST rate</Label>
                                <Select value={li.vatPer.toString()} onValueChange={(value) => updateLineItem(li.tempId, { vatPer: Number(value) })}>
                                  <SelectTrigger id={"gst-" + li.tempId} className="h-9 w-full"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    {[0, 5, 12, 18, 28].map((rate) => <SelectItem key={rate} value={String(rate)}>{rate}%</SelectItem>)}
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>
                            <dl className="grid grid-cols-3 gap-2 border-t pt-3 text-xs">
                              {([
                                ["CGST", li.cgstPercent, li.cgstAmount],
                                ["SGST", li.sgstPercent, li.sgstAmount],
                                ["IGST", li.igstPercent, li.igstAmount],
                              ] as const).map(([tax, percent, amount]) => (
                                <div key={tax}>
                                  <dt className="text-muted-foreground">{tax} {percent}%</dt>
                                  <dd className="font-medium tabular-nums">₹{amount.toFixed(2)}</dd>
                                </div>
                              ))}
                            </dl>
                            <div className="space-y-1">
                              <Label htmlFor={"description-" + li.tempId} className="text-xs text-muted-foreground">Description</Label>
                              <Input id={"description-" + li.tempId} value={li.itemDescription}
                                onChange={(event) => updateLineItem(li.tempId, { itemDescription: event.target.value })} />
                            </div>
                          </CollapsibleContent>
                        </li>
                      </Collapsible>
                    );
                  })}
                </ul>
                {activeLine && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/35 px-4 py-3 sm:px-6">
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-sm font-medium">{activeLine.itemName || "Select an item"}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span aria-live="polite">Current stock <strong className="text-foreground">
                          {stock.data != null ? stock.data.toFixed(2) : stock.isFetching ? "Checking…" : stock.isError ? "Unavailable" : "—"}
                        </strong></span>
                        {activeLine.hsnNo && <span>HSN/SAC <strong className="text-foreground">{activeLine.hsnNo}</strong></span>}
                        {activeLine.lastPurchaseRate != null && (
                          <span>Last purchase rate <strong className="text-foreground">{activeLine.lastPurchaseRate.toFixed(2)}</strong></span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <RateHistoryButton ledgerId={ledgerId} itemId={activeLine.item_ID} itemName={activeLine.itemName}
                        partyName={ledgerName} date={date} purchaseSide={supplierSide} editId={editInvCode} invType={invType} />
                      <Button type="button" variant="outline" className="h-11"
                        disabled={!activeLine.item_ID || !selectedStockPlace || stock.isFetching}
                        onClick={() => {
                          if (activeLine.tempId === activeRow) void stock.refetch();
                          else setActiveRow(activeLine.tempId);
                        }}>Check stock</Button>
                    </div>
                  </div>
                )}
              </CardContent>
            )}
          </Card>

          {/* ─── Payment ───────────────────────────────────── */}
          <Card className="py-5">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Payment</CardTitle>
              {savedInvoice && <InvoiceTransactionButton invoice={savedInvoice} />}
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="invoice-payment-mode">Rec. By{rules.some(({ id }) => id === "recBy") && " *"}</Label>
                  <Select value={recBy} onValueChange={setRecBy}>
                    <SelectTrigger id="invoice-payment-mode" className="h-9 w-full"
                      aria-invalid={!!errors.recBy || undefined} aria-describedby={errors.recBy ? "invoice-payment-error" : undefined}>
                      <SelectValue placeholder="Select pay mode" />
                    </SelectTrigger>
                    <SelectContent>
                      {(REC_BY_OPTIONS.includes(recBy) || !recBy ? REC_BY_OPTIONS : [recBy, ...REC_BY_OPTIONS]).map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.recBy && <p id="invoice-payment-error" className="text-sm text-destructive">{errors.recBy}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label>Cr. Days</Label>
                  <Input type="number" min={0} value={dueDays}
                    onChange={(e) => setDueDays(parseInt(e.target.value) || 0)} className="h-9" />
                </div>
              </div>
              {bankInvoice && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <InvoiceBankLedger invoice={bankInvoice} />
                  <InvoiceTransactionButton invoice={bankInvoice} bankDetails className="border" />
                </div>
              )}
              <div className="mt-3 border-t pt-2">
                <InvoiceDisclosure label="Transport & other details">
                  <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5"><Label>Transport By</Label>
                    <Input value={transportBy} onChange={(e) => setTransportBy(e.target.value)} className="h-9" /></div>
                  <div className="space-y-1.5"><Label>Vehicle No</Label>
                    <Input value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} className="h-9" /></div>
                  <div className="space-y-1.5"><Label>L R No</Label>
                    <Input value={lrNo} onChange={(e) => setLrNo(e.target.value)} className="h-9" /></div>
                  <div className="space-y-1.5 sm:col-span-3"><Label>Note</Label>
                    <Input value={note} onChange={(e) => setNote(e.target.value)} className="h-9" /></div>
                  <div className="space-y-1.5"><Label>Sales Ledger</Label>
                    <Select value={salesLedgerName} onValueChange={setSalesLedgerName}>
                      <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent>{["GST Sales", "Sales", "Export Sales"].map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                    </Select></div>
                  <div className="space-y-1.5"><Label>Salesman</Label>
                    <Select value={salesmanName} onValueChange={setSalesmanName}>
                      <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent>{["Counter", "Field Sales"].map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                    </Select></div>
                </div>
                </InvoiceDisclosure>
              </div>
            </CardContent>
          </Card>

        </div>

        <aside aria-label="Invoice summary" className="min-w-0 xl:sticky xl:top-4">
          <Card className="gap-4 py-4">
            <CardHeader><CardTitle className="text-base">Invoice summary</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-xl border border-primary/15 bg-primary/5 px-4 py-3">
                <span className="text-sm font-medium">Grand total</span>
                {bankInvoice ? (
                  <InvoiceTransactionButton invoice={bankInvoice}
                    amount={"₹" + totals.grandTotal.toFixed(2)} className="-mr-2 px-2 text-xl font-bold tabular-nums text-primary" />
                ) : (
                  <span className="break-all text-2xl font-bold tabular-nums text-primary">₹{totals.grandTotal.toFixed(2)}</span>
                )}
              </div>

              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Item subtotal</dt>
                  <dd className="tabular-nums">₹{totals.itemSubTotal.toFixed(2)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt>
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button type="button" variant="ghost" size="sm" className="-ml-2 h-8 px-2" disabled={loadingCharges || chargesError}>
                          Extra charges{appliedCount > 0 && <span className="text-xs text-muted-foreground">({appliedCount})</span>}
                          <ChevronRight className="size-4 text-muted-foreground" />
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
                        <DialogHeader>
                          <DialogTitle>Extra charges</DialogTitle>
                          <DialogDescription>Apply or adjust the charges for this invoice.</DialogDescription>
                        </DialogHeader>
                        <div className="flex items-center gap-2">
                          <Checkbox id="appliedOnly" checked={appliedOnly} onCheckedChange={(value) => setAppliedOnly(value === true)} />
                          <Label htmlFor="appliedOnly" className="cursor-pointer text-sm">Applied only</Label>
                        </div>
                        {sortedMasters.length > 8 && (
                          <div className="relative">
                            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                            <Input placeholder="Filter charges..." value={chargeFilter}
                              onChange={(e) => setChargeFilter(e.target.value)} className="h-7 pl-7 text-xs" />
                          </div>
                        )}
                        {loadingCharges ? (
                          <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading charges…
                          </div>
                        ) : chargesError ? (
                          <div className="flex items-center justify-between gap-2 py-2">
                            <p role="alert" className="text-xs text-destructive">Could not load extra charges.</p>
                            <Button type="button" variant="outline" size="sm" aria-invalid={!!errors.charges || undefined}
                              onClick={() => retryCharges()}>Retry</Button>
                          </div>
                        ) : visibleCharges.length === 0 ? (
                          <p className="py-3 text-center text-xs text-muted-foreground">
                            {sortedMasters.length === 0
                              ? "No extra charges configured."
                              : appliedOnly && appliedCount === 0 && !chargeFilter.trim()
                                ? "No charges applied. Untick “Applied only” to add one."
                                : "No charges match."}
                          </p>
                        ) : (
                          <div className="max-h-[300px] divide-y overflow-y-auto rounded-md border">
                            {visibleCharges.map((r) => {
                              const input = chargeInputs[r.id] ?? defaultInput(r.master);
                              const isTax = r.gstKind !== null;
                              const gstRate = !isTax ? r.master.taxPercent ?? 0 : 0;
                              return (
                                <div key={r.id}
                                  className={cn("grid grid-cols-[18px_1fr_64px_84px] items-center gap-2 px-2 py-1.5",
                                    !r.enabled && "text-muted-foreground")}>
                                  <Checkbox checked={r.enabled} disabled={isTax}
                                    aria-label={`Apply ${r.master.name}`}
                                    onCheckedChange={(v) => updateCharge(r.id, { enabled: v === true })} />
                                  <div className="min-w-0 text-sm leading-tight">
                                    <div className="truncate" title={r.master.name}>{r.master.name}</div>
                                    {(isTax || gstRate > 0 || r.master.isPositiveEffect === false) && (
                                      <div className="text-[10px] text-muted-foreground">
                                        {[isTax && "auto", gstRate > 0 && `GST ${gstRate}%`, r.master.isPositiveEffect === false && "less"]
                                          .filter(Boolean).join(" · ")}
                                      </div>
                                    )}
                                  </div>
                                  {r.percentBased ? (
                                    <div className="relative">
                                      <Input type="number" min={0} step="any" value={input.percent || ""}
                                        aria-label={r.master.name + " percentage"}
                                        onChange={(e) => updateCharge(r.id, { percent: parseFloat(e.target.value) || 0 })}
                                        className="h-7 px-1.5 pr-5 text-right text-xs" />
                                      <span className="pointer-events-none absolute right-1.5 top-1.5 text-[10px] text-muted-foreground">%</span>
                                    </div>
                                  ) : <span />}
                                  {isTax || r.percentBased ? (
                                    <span className="text-right font-mono text-sm">
                                      {r.enabled && r.sign < 0 ? "−" : ""}{r.enabled ? r.amount.toFixed(2) : "0.00"}
                                    </span>
                                  ) : (
                                    <Input type="number" min={0} step="any" value={input.amount || ""}
                                      aria-label={r.master.name + " amount"}
                                      onChange={(e) => updateCharge(r.id, { amount: parseFloat(e.target.value) || 0 })}
                                      className="h-7 px-1.5 text-right text-xs" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </DialogContent>
                    </Dialog>
                  </dt>
                  <dd className="tabular-nums">₹{totals.extraSubTotal.toFixed(2)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-2">
                    <Checkbox id="isRoundOff" checked={isRoundOff} onCheckedChange={(value) => setIsRoundOff(value === true)} />
                    <Label htmlFor="isRoundOff" className="cursor-pointer text-muted-foreground">Round off</Label>
                  </dt>
                  <dd className="tabular-nums">{totals.roundOff < 0 ? "−" : ""}₹{Math.abs(totals.roundOff).toFixed(2)}</dd>
                </div>
              </dl>
              {loadingCharges && <p role="status" className="text-xs text-muted-foreground">Loading extra charges…</p>}
              {chargesError && (
                <div className="flex items-center justify-between gap-2">
                  <p role="alert" className="text-xs text-destructive">Could not load extra charges.</p>
                  <Button type="button" variant="outline" size="sm" aria-invalid={!!errors.charges || undefined}
                    onClick={() => retryCharges()}>Retry</Button>
                </div>
              )}
              {errors.charges && !chargesError && (
                <p tabIndex={-1} aria-invalid="true" className="text-sm text-destructive">{errors.charges}</p>
              )}

              <div className="space-y-1 border-t pt-3">
                <Button className="h-11 w-full"
                  onClick={handleSubmit} disabled={createMutation.isPending || loadingCharges}>
                  {createMutation.isPending ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> {editInvCode ? "Updating..." : "Creating..."}</>
                  ) : (
                    <><Save className="h-4 w-4" /> {editInvCode ? `Update ${title}` : `Create ${title}`}</>
                  )}
                </Button>
                <Button variant="ghost" className="w-full" onClick={leaveForm} disabled={createMutation.isPending}>Cancel</Button>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (leaveButton.current?.isConnected) leaveButton.current.focus();
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>Leaving this invoice will discard edits made since you opened it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              draftBaseline.current = { key: draftKey, value: draft };
              router.push(backUrl);
            }}>Discard changes</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <QuickAddLedgerDialog
        open={quickLedger.open}
        onOpenChange={(open) => setQuickLedger((q) => ({ ...q, open }))}
        supplier={supplierSide}
        initialName={quickLedger.name}
        onCreated={handleLedgerCreated}
      />
      <QuickAddItemDialog
        open={quickItem.open}
        onOpenChange={(open) => setQuickItem((q) => ({ ...q, open }))}
        initialName={quickItem.name}
        onCreated={handleQuickItemCreated}
      />
    </div>
  );
}
