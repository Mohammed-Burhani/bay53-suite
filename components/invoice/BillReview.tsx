import { useId, useMemo, useState } from "react";
import { Check, ChevronsUpDown, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useGroupSearch, useItemSearch, useLedgersByGroup } from "@/lib/hooks/useReports";
import { useItemById } from "@/lib/hooks/useItemMaster";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { billGstinKey, emptyLine, type Bill, type BillLine, type BillParty } from "@/lib/invoices/bill";
import { billItemRecord, billParty, billPartyLedgers, partyFromLedger, type BillItemSelections, type ImportChoices, type Review } from "@/lib/invoices/bill-import";
import { billItemRate, canChooseBillItem, canCreateBillItem, productKey, type BillItemRecord, type PartyRecord } from "@/lib/invoices/bill-match";
import { isDeliveryCharge, paymentModes, type calculateBillPosting } from "@/lib/invoices/bill-posting";
import { defaultInput, gstKindOf, type ChargeInput } from "@/lib/invoices/extra-charges";
import { isPurchaseSide } from "@/lib/invoices/quick-add";
import { COSTING_ON_OPTIONS } from "@/lib/types/item.types";
import type { ExtraCharge } from "@/lib/types/master.types";
import type { Ledger } from "@/lib/types/reports.types";
import { auth } from "@/lib/auth";

const labelStyle = "grid min-w-0 gap-1.5 text-xs font-medium";
const selectStyle = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm font-normal";

function Field({ label, value, change, type = "text", required, readOnly }: {
  label: string; value: string; change: (value: string) => void; type?: string; required?: boolean; readOnly?: boolean;
}) {
  return <label className={labelStyle}>
    {label}
    <Input type={type} value={value} readOnly={readOnly} step="any" min={type === "number" ? 0 : undefined}
      aria-invalid={required && !value.trim() || undefined} className="min-w-0 font-normal"
      onChange={(event) => change(event.target.value)} />
  </label>;
}

function BillPartyPicker({ party, supplier, selected, onSelect }: {
  party: BillParty; supplier: boolean; selected?: PartyRecord; onSelect: (ledger?: Ledger) => void;
}) {
  const id = useId();
  const title = supplier ? "Supplier" : "Customer";
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ledgerQuery = useLedgersByGroup();
  const groupQuery = useGroupSearch();
  const ledgers = useMemo(() => billPartyLedgers(ledgerQuery.data ?? [], groupQuery.data ?? [], supplier),
    [ledgerQuery.data, groupQuery.data, supplier]);
  const term = search.trim().replace(/^#\s*/, "").toLowerCase();
  const gstin = billGstinKey(party.gstin);
  const name = party.name.trim().toLowerCase();
  const gstMatches = gstin ? ledgers.filter((row) => billGstinKey(row.gstNo) === gstin) : [];
  const nameMatches = name ? ledgers.filter((row) => row.name.toLowerCase().includes(name)) : [];
  const suggestions = [...new Map([...gstMatches, ...nameMatches].map((row) => [row.ledger_id, row])).values()];
  const matches = term ? ledgers.filter((row) => [
    row.name.toLowerCase(), row.gstNo?.toLowerCase() ?? "", String(row.ledger_id),
  ].some((value) => value.includes(term))) : suggestions;
  const exactId = term ? matches.find((row) => String(row.ledger_id) === term) : undefined;
  const options = exactId ? [exactId, ...matches.filter((row) => row !== exactId)] : matches;

  return <div className="space-y-1.5">
    <label htmlFor={id} className="text-xs font-medium">Existing {title.toLowerCase()}</label>
    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
      <Popover open={open} onOpenChange={(next) => {
        setOpen(next);
        if (!next) { setSearch(""); return; }
        void ledgerQuery.refetch();
        if (groupQuery.isError) void groupQuery.refetch();
      }}>
        <PopoverTrigger asChild>
          <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open}
            className="h-10 w-full min-w-0 flex-1 justify-between font-normal">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{selected?.name ?? "Choose by name, GSTIN or ID"}</span>
              {selected && <span className="shrink-0 text-xs text-muted-foreground">#{selected.ledger_id}</span>}
            </span>
            <ChevronsUpDown className="shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-w-[var(--radix-popover-content-available-width)] p-0">
          <Command shouldFilter={false}>
            <CommandInput aria-label={"Search " + title.toLowerCase() + " ledgers"}
              placeholder="Search name, GSTIN or ID" value={search} onValueChange={setSearch} />
            <CommandList>
              {ledgerQuery.isLoading || groupQuery.isLoading
                ? <p role="status" className="p-3 text-sm text-muted-foreground">Loading {title.toLowerCase()} ledgers…</p>
                : ledgerQuery.isError || groupQuery.isError
                ? <CommandEmpty>Could not load ledgers. Close and try again.</CommandEmpty>
                : <>
                  <CommandEmpty>{term ? "No matching ledgers." : "Enter a name, GSTIN or ID."}</CommandEmpty>
                  {options.slice(0, 30).map((row) => <CommandItem key={row.ledger_id} value={String(row.ledger_id)}
                    disabled={row.lock_Freeze} onSelect={() => { setOpen(false); setSearch(""); onSelect(row); }}>
                    <Check className={row.ledger_id === selected?.ledger_id ? "opacity-100" : "opacity-0"} />
                    <div className="min-w-0">
                      <div className="break-words font-medium">{row.name} · #{row.ledger_id}</div>
                      <div className="break-words text-xs text-muted-foreground">{[row.gstNo, row.address,
                        row.lock_Freeze && "Locked"].filter(Boolean).join(" · ")}</div>
                    </div>
                  </CommandItem>)}
                </>}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected && <Button type="button" size="sm" variant="ghost" onClick={() => onSelect()}>Use scanned details</Button>}
    </div>
  </div>;
}

function BillItemPicker({ line, selected, useCost, onSelect }: {
  line: BillLine; selected?: BillItemRecord; useCost: boolean; onSelect: (item?: BillItemRecord) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const term = search.trim();
  const debounced = useDebouncedValue(term);
  const numericId = /^(?:#\s*)?(\d{1,10})$/.exec(debounced)?.[1];
  const lookupId = open && term === debounced && numericId && Number(numericId) <= 2_147_483_647
    ? Number(numericId) : null;
  const byId = useItemById(lookupId);
  const byName = useItemSearch(open && !term.startsWith("#") ? term || line.name : "");
  const exactId = byId.data && lookupId ? billItemRecord(lookupId, byId.data) : undefined;
  const nameResults = open && term === debounced && !term.startsWith("#") && !byName.isPlaceholderData
    ? byName.data ?? [] : [];
  const results = exactId ? [exactId, ...nameResults.filter((item) => item.item_ID !== exactId.item_ID)] : nameResults;

  return <div className="col-span-full space-y-1.5">
    <label htmlFor={id} className="text-xs font-medium">Existing item</label>
    <div className="flex items-center gap-2">
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setSearch(""); }}>
        <PopoverTrigger asChild>
          <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open}
            className="h-10 min-w-0 flex-1 justify-between font-normal">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{selected?.name ?? "Choose a catalog item"}</span>
              {selected && <span className="shrink-0 text-xs text-muted-foreground">#{selected.item_ID}</span>}
            </span>
            <ChevronsUpDown className="shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-w-[var(--radix-popover-content-available-width)] p-0">
          <Command shouldFilter={false}>
            <CommandInput aria-label="Search catalog items" placeholder="Search item name or #ID"
              value={search} onValueChange={setSearch} />
            <CommandList>
              <CommandEmpty>{byName.isFetching || byId.isFetching || term !== debounced
                ? "Looking up items…" : byName.isError
                ? "Could not search the catalog." : term || line.name
                ? "No matching items." : "Enter an item name or #ID."}</CommandEmpty>
              {results.slice(0, 30).map((item) => {
                const price = billItemRate(item, useCost);
                return <CommandItem key={item.item_ID} value={String(item.item_ID)}
                  onSelect={() => { setOpen(false); setSearch(""); onSelect(item); }}>
                  <Check className={item.item_ID === selected?.item_ID ? "opacity-100" : "opacity-0"} />
                  <div className="min-w-0">
                    <div className="break-words font-medium">{item.name} · #{item.item_ID}</div>
                    <div className="break-words text-xs text-muted-foreground">
                      {[item.item_CodeTxt, item.hsnNo, item.std_Unit,
                        Number.isFinite(price) && "₹" + price.toFixed(2),
                        Number.isFinite(item.vatPer) && item.vatPer + "% GST"].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </CommandItem>;
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected && <Button type="button" size="sm" variant="ghost" onClick={() => onSelect()}>Clear selection</Button>}
    </div>
  </div>;
}

export function BillFields({ bill, type, change, selectedParty, selectParty, selectedItems, selectItem, posting, chargesReady }: {
  bill: Bill; type: number; change: (value: Bill) => void;
  posting: ReturnType<typeof calculateBillPosting>; chargesReady: boolean;
  selectedParty?: PartyRecord; selectParty: (row?: Ledger) => void;
  selectedItems: BillItemSelections; selectItem: (index: number, item?: BillItemRecord) => void;
}) {
  const supplier = isPurchaseSide(type);
  const scannedParty = billParty(bill, type);
  const party = selectedParty ? partyFromLedger(selectedParty) : scannedParty;
  const company = auth.getSession()?.company;
  const own = supplier ? bill.buyer : bill.seller;
  const total = posting.totals.grandTotal;
  const mismatch = party && own.gstin && company?.gstNo && billGstinKey(own.gstin) !== billGstinKey(company.gstNo);
  const patch = (values: Partial<Bill>) => change({ ...bill, ...values });
  const updateLine = (index: number, values: Partial<BillLine>) =>
    patch({ lines: bill.lines.map((line, i) => i === index ? { ...line, ...values } : line) });

  return <div className="space-y-5">
    {mismatch && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
      The document names {own.name || own.gstin} as {supplier ? "buyer" : "seller"}. You’re creating this record in {company.compName}.
    </p>}
    {bill.question && <p className="border-l-2 border-primary pl-3 text-sm">{bill.question}</p>}
    <div className="grid grid-cols-2 gap-3">
      <Field label="Bill number" value={bill.number} required change={(number) => patch({ number })} />
      <Field label="Document date" type="date" required value={bill.date} change={(date) => patch({ date })} />
      {party && <>
        <label className={labelStyle}>Tax split
          <select className={selectStyle} value={bill.supply} onChange={(e) => patch({ supply: e.target.value })}>
            <option value="">Select tax split</option><option value="intra">CGST + SGST</option><option value="inter">IGST</option>
          </select>
        </label>
        <Field label="Printed total (₹)" type="number" value={bill.total} change={(total) => patch({ total })} />
        <DeliveryFields bill={bill} posting={posting} change={change} />
        {chargesReady && posting.delivery.issue && <p className="col-span-full text-sm text-amber-700 dark:text-amber-400">
          {posting.delivery.issue}
        </p>}
      </>}
    </div>
    {party && scannedParty && <section className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">{supplier ? "Supplier" : "Customer"}</h3>
      <BillPartyPicker party={scannedParty} supplier={supplier} selected={selectedParty} onSelect={selectParty} />
      {selectedParty && billGstinKey(scannedParty.gstin) && billGstinKey(scannedParty.gstin) !== billGstinKey(selectedParty.gstNo) &&
        <div className="space-y-2 rounded-md border border-amber-300 p-3 text-sm">
          <p>The scanned GSTIN {scannedParty.gstin} differs from the selected ledger ({selectedParty.gstNo || "no GSTIN"}).</p>
          <Button type="button" variant="outline" size="sm" onClick={() => patch({
            [supplier ? "seller" : "buyer"]: { ...scannedParty, gstin: selectedParty.gstNo ?? "" },
          })}>Use ledger GSTIN</Button>
        </div>}
      <div className="grid grid-cols-2 gap-3">
        {(["name", "gstin", "address", "area", "city", "pin"] as const).map((key) =>
          <div key={key} className={key === "address" || key === "name" ? "col-span-2" : ""}>
            <Field label={{ name: "Name", address: "Billing address", city: "City", area: "Area (optional)", pin: "PIN code", gstin: "GSTIN" }[key]}
              required={!selectedParty && ["name", "address"].includes(key)} value={party[key]} readOnly={!!selectedParty}
              change={(value) => patch({ [supplier ? "seller" : "buyer"]: { ...party, [key]: value } })} />
          </div>)}
      </div>
    </section>}
    <section className="space-y-3 border-t pt-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Items ({bill.lines.length})</h3>
        <Button variant="outline" size="sm" disabled={bill.lines.length >= 200}
          onClick={() => patch({ lines: [...bill.lines, { ...emptyLine }] })}><Plus />Add item</Button>
      </div>
      {bill.lines.map((line, index) => <fieldset key={index} className="grid min-w-0 grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-4">
        <legend className="px-1 text-xs text-muted-foreground">Line {index + 1}</legend>
        <BillItemPicker line={line} selected={selectedItems[productKey(line)]?.item}
          useCost={supplier || !party} onSelect={(item) => selectItem(index, item)} />
        <div className="col-span-full flex items-end gap-2">
          <div className="flex-1 min-w-0"><Field label="Item name" required value={line.name}
            change={(name) => updateLine(index, { name })} /></div>
          <Button variant="ghost" size="icon" aria-label={"Remove line " + (index + 1)}
            onClick={() => patch({ lines: bill.lines.filter((_, i) => index !== i) })}><Trash2 /></Button>
        </div>
        <div className="col-span-full">
          <Field label="Additional description" value={line.description}
            change={(description) => updateLine(index, { description })} />
        </div>
        {(["sku", "hsn", "unit", "quantity", "rate", "discount", "gst"] as const).map((key) =>
          <div key={key} className={key === "sku" ? "sm:col-span-2" : ""}>
            <Field label={{ sku: "SKU", hsn: "HSN / SAC", unit: "Unit", quantity: "Quantity", rate: "Rate (₹)", discount: "Discount %", gst: "GST %" }[key]}
              value={line[key]} required={["unit", "quantity", "rate"].includes(key) || (!!party && key === "gst")}
              type={["quantity", "rate", "discount", "gst"].includes(key) ? "number" : "text"}
              change={(value) => updateLine(index, { [key]: value })} />
          </div>)}
      </fieldset>)}
      {party && chargesReady && !posting.delivery.issue && !posting.totals.missingGst.length && <div className="flex flex-wrap justify-between gap-2 text-sm">
        <span>Calculated with GST and extras</span><strong>₹{total.toFixed(2)}</strong>
        {bill.total && Number(bill.total) !== total && <p className="basis-full text-amber-700 dark:text-amber-400">
          Check the rates, discounts, tax and delivery. You can add other charges after checking matches.
        </p>}
      </div>}
    </section>
    <details className="border-t pt-4">
      <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">Payment, shipping and references</summary>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className={labelStyle}>Payment
          <select className={selectStyle} value={bill.payment} onChange={(e) => patch({ payment: e.target.value })}>
            <option value="">Choose in form</option>
            {paymentModes.map((mode) => <option key={mode}>{mode}</option>)}
          </select>
        </label>
        <Field label="Credit days" type="number" value={bill.dueDays} change={(dueDays) => patch({ dueDays })} />
        <Field label="Order number" value={bill.orderNumber} change={(orderNumber) => patch({ orderNumber })} />
        <Field label="Order date" type="date" value={bill.orderDate} change={(orderDate) => patch({ orderDate })} />
        <Field label="Ship to" value={bill.shipTo} change={(shipTo) => patch({ shipTo })} />
        <Field label="Shipping address" value={bill.shipAddress} change={(shipAddress) => patch({ shipAddress })} />
        <label className={labelStyle + " col-span-2"}>Notes
          <Textarea value={bill.notes} onChange={(event) => patch({ notes: event.target.value })} />
        </label>
      </div>
    </details>
  </div>;
}

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

function DeliveryFields({ bill, posting, change }: {
  bill: Bill; posting: ReturnType<typeof calculateBillPosting>; change: (bill: Bill) => void;
}) {
  const { master, choices } = posting.delivery;
  return <>
    <Field label="Delivery amount (₹)" type="number" value={bill.deliveryAmount ?? ""}
      change={(deliveryAmount) => change({ ...bill, deliveryAmount,
        ...(!deliveryAmount && { deliveryChargeId: undefined }) })} />
    {!!Number(bill.deliveryAmount) && <>
      <label className={labelStyle + " col-span-full"}>Delivery extra charge
        <select className={selectStyle} value={master?.extraCharges_ID ?? ""}
          onChange={(event) => change({ ...bill, deliveryChargeId: Number(event.target.value) })}>
          <option value="" disabled>Choose an ERP charge</option>
          {choices.map((row) => <option key={row.extraCharges_ID} value={row.extraCharges_ID}>
            {row.name}
          </option>)}
        </select>
      </label>
    </>}
  </>;
}

export function BillPostingReview({ bill, change, showPayment, perLineStock, posting, charges, inputs, setInput }: {
  bill: Bill; change: (bill: Bill) => void; showPayment: boolean; perLineStock: boolean;
  posting: ReturnType<typeof calculateBillPosting>;
  charges: ExtraCharge[]; inputs: Record<number, ChargeInput>;
  setInput: (id: number, input: ChargeInput) => void;
}) {
  const extras = charges.filter((charge) => !gstKindOf(charge));
  const added = extras.filter((charge) => inputs[charge.extraCharges_ID]?.enabled);
  const available = extras.filter((charge) => !inputs[charge.extraCharges_ID]?.enabled &&
    (!Number(bill.deliveryAmount) || (!isDeliveryCharge(charge) && charge.extraCharges_ID !== posting.delivery.master?.extraCharges_ID)));
  return <section className="space-y-3 rounded-lg border p-4">
    <h3 className="font-semibold">Invoice to create</h3>
    <p className="break-words text-sm text-muted-foreground">{bill.number} · {bill.date}</p>
    {showPayment && <label className={labelStyle}>Payment method
      <select className={selectStyle} value={posting.payment} onChange={(event) => change({ ...bill, payment: event.target.value })}>
        <option value="">Choose payment method</option>
        {paymentModes.map((mode) => <option key={mode}>{mode}</option>)}
      </select>
    </label>}
    {perLineStock && bill.lines.map((line, index) => <label key={index} className={labelStyle}>
      Stock movement for line {index + 1} · {line.name}
      <select className={selectStyle} value={line.stockDirection}
        onChange={(event) => change({
          ...bill, lines: bill.lines.map((entry, i) => i === index ? { ...entry, stockDirection: event.target.value } : entry),
        })}>
        <option value="">Choose direction</option>
        <option value="in">Add stock</option>
        <option value="out">Remove stock</option>
      </select>
    </label>)}
    {!posting.movement && <div className="grid grid-cols-2 gap-3"><DeliveryFields bill={bill} posting={posting} change={change} /></div>}
    {extras.length > 0 && <details className="space-y-3">
      <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium">Extra charges{added.length ? " (" + added.length + ")" : ""}</summary>
      {added.map((charge) => {
        const id = charge.extraCharges_ID;
        return <div key={id} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label={charge.name + " (₹)"} type="number" value={String(posting.delivery.inputs[id]?.amount ?? 0)}
              change={(value) => setInput(id, { enabled: true, percent: 0, amount: Math.max(0, Number(value) || 0) })} />
          </div>
          <Button variant="ghost" size="icon" aria-label={"Remove " + charge.name}
            onClick={() => setInput(id, { ...inputs[id], enabled: false })}><Trash2 /></Button>
        </div>;
      })}
      {available.length > 0 && <label className={labelStyle}>Add an extra charge
        <select className={selectStyle} value="" onChange={(event) => {
          const charge = available.find((entry) => entry.extraCharges_ID === Number(event.target.value));
          if (charge) setInput(charge.extraCharges_ID, { ...defaultInput(charge), percent: 0, enabled: true });
        }}>
          <option value="">Choose charge</option>
          {available.map((charge) => <option key={charge.extraCharges_ID} value={charge.extraCharges_ID}>{charge.name}</option>)}
        </select>
      </label>}
    </details>}
    <dl className="flex flex-wrap gap-x-8 gap-y-2 border-t pt-2 text-sm">
      {posting.printed !== null && <div><dt className="text-muted-foreground">Printed total</dt><dd>{money.format(posting.printed)}</dd></div>}
      <div><dt className="text-muted-foreground">Calculated total</dt><dd className="font-semibold">{money.format(posting.totals.grandTotal)}</dd></div>
    </dl>
  </section>;
}

function Picker({ label, value, options, change }: {
  label: string; value: number | null; options: { id: number; name: string; disabled?: boolean }[]; change: (id: number) => void;
}) {
  return <label className={labelStyle}>{label}
    <select className={selectStyle} value={value ?? ""} onChange={(e) => change(Number(e.target.value))}>
      <option disabled value="">Choose a match</option>
      {options.map(({ id, name, disabled }) => <option key={id} value={id} disabled={disabled}>{name}</option>)}
    </select>
  </label>;
}

export function MatchReview({ review, bill, type, choices, change }: {
  review: Review; bill: Bill; type: number; choices: ImportChoices; change: (value: ImportChoices) => void;
}) {
  const supplier = isPurchaseSide(type);
  const matched = review.parties.find(({ record }) => record.ledger_id === choices.ledger);
  const party = matched ? partyFromLedger(matched.record) : billParty(bill, type);
  const patch = (values: Partial<ImportChoices>) => change({ ...choices, ...values });
  const creating = Object.values(choices.items).includes(0);
  const postingSide = supplier ? "purchase" : "sales";
  return <div className="space-y-5">
    {party && <section className="space-y-3">
      <h3 className="font-semibold">{party.name}</h3>
      <p className="text-sm text-muted-foreground">{[party.address, party.area, party.city, party.pin, party.gstin].filter(Boolean).join(", ")}</p>
      <Picker label={supplier ? "Supplier ledger" : "Customer ledger"} value={choices.ledger}
        options={[
          ...(review.choices.ledger === 0 ? [{ id: 0, name: "Create new ledger" }] : []),
          ...review.parties.map(({ record, differences }) => ({
            id: record.ledger_id, name: "Use #" + record.ledger_id + " · " + [record.name, record.address, record.gstNo].filter(Boolean).join(" · "),
            disabled: differences.length > 0,
          })),
        ]} change={(ledger) => patch({ ledger })} />
      {review.parties.filter((row) => !row.exact).map(({ record, differences }) =>
        <p key={record.ledger_id} className="text-xs text-muted-foreground">Ledger #{record.ledger_id} differs in {differences.join(", ")}.</p>)}
      {choices.ledger === 0 && <>
        <Picker label="Account group" value={choices.group || null} options={review.groups} change={(group) => patch({ group })} />
        {!party.city.trim() ? (
          <p className="text-sm text-destructive">Go back and enter the city for the new ledger.</p>
        ) : !party.area.trim() && (
          <p className="text-sm text-muted-foreground">The ERP will save {party.city.trim()} as the area.</p>
        )}
      </>}
    </section>}
    {review.products.map(({ key, line, candidates }) => <section key={key} className="space-y-2 border-t pt-4">
      <h3 className="font-medium">{line.name}</h3>
      <p className="text-sm text-muted-foreground">{[line.sku, line.hsn, "₹" + line.rate + " / " + line.unit, line.gst && line.gst + "% GST"].filter(Boolean).join(" · ")}</p>
      <Picker label="Item master" value={choices.items[key]} options={[
        ...(canCreateBillItem(line, candidates) ? [{ id: 0, name: "Create new item" }] : []),
        ...candidates.map((candidate) => {
          const { record } = candidate;
          const rate = billItemRate(record, supplier || !party);
          return {
            id: record.item_ID, disabled: !canChooseBillItem(candidate),
            name: "Use #" + record.item_ID + " · " + [record.name, record.item_CodeTxt, record.hsnNo, record.std_Unit,
              Number.isFinite(rate) && money.format(rate),
              Number.isFinite(record.vatPer) && record.vatPer + "% GST"].filter(Boolean).join(" · "),
          };
        }),
      ]} change={(id) => patch({ items: { ...choices.items, [key]: id }, confirmedItems: { ...choices.confirmedItems, [key]: id } })} />
      {candidates.filter((row) => !row.exact).map(({ record, differences }) =>
        <p key={record.item_ID} className="text-xs text-muted-foreground">Item #{record.item_ID} differs in {differences.join(", ")}.</p>)}
      {candidates.some((row) => canChooseBillItem(row) && row.differences.includes("price")) &&
        <p className="text-xs text-muted-foreground">Using the existing item keeps the rate printed on this bill.</p>}
      {!canCreateBillItem(line, candidates) && !candidates.some(canChooseBillItem) &&
        <p className="text-sm text-destructive">This SKU already exists. Go back to check the line or select the correct item by ID.</p>}
    </section>)}
    {!creating && party && review[postingSide].length > 0 && <Picker
      label={supplier ? "Purchase posting account" : "Sales posting account"} value={choices[postingSide]}
      options={[{ id: 0, name: "Use ERP default" }, ...review[postingSide].map((row) => ({ id: row.ledger_id, name: row.name }))]}
      change={(id) => patch({ [postingSide]: id })} />}
    {creating && <section className="grid gap-3 border-t pt-4 sm:grid-cols-2">
      <h3 className="col-span-full font-semibold">New item settings</h3>
      {(["sales", "purchase"] as const).map((side) => <Picker key={side}
        label={side === "sales" ? "Sales account" : "Purchase account"} value={choices[side] || null}
        options={review[side].map((row) => ({ id: row.ledger_id, name: row.name }))}
        change={(id) => patch({ [side]: id })} />)}
      <Picker label="Costing method" value={choices.costing}
        options={COSTING_ON_OPTIONS.filter((option) => option.value > 0).map(({ value, label }) => ({ id: value, name: label }))}
        change={(costing) => patch({ costing })} />
    </section>}
  </div>;
}
