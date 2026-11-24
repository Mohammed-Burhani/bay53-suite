"use client";

import { useState, type ReactNode } from "react";
import { format, parseISO, subYears } from "date-fns";
import { History, Landmark, Link2, ReceiptText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useInvoiceById, useInvoiceReferences, useInvoiceTransactions, usePastInvoiceRates } from "@/lib/hooks/useInvoices";
import { useLedgersByGroup } from "@/lib/hooks/useReports";
import type { InvoiceItemDetail, InvoiceSearchItem } from "@/lib/types/invoice.types";
import { invoiceBankPayments, ledgerInstrumentType, purchaseReferenceTypes, salesReferenceTypes, type InvoiceTransactionContext } from "@/lib/invoices/lookups";

function displayDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = parseISO(value);
  return Number.isNaN(date.getTime()) ? value : format(date, "dd MMM yyyy");
}

function LookupContent({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <DialogContent className="max-h-[85dvh] overflow-y-auto p-4 sm:max-w-2xl sm:p-6 print:hidden">
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
    </DialogContent>
  );
}

function LookupResults({ query, empty, children }: {
  query: { isFetching: boolean; isError: boolean; data?: unknown[]; refetch: () => unknown };
  empty: string;
  children: ReactNode;
}) {
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-destructive">Could not load results.</span>
        <Button type="button" variant="outline" size="sm" onClick={() => query.refetch()}>Retry</Button>
      </div>
    );
  }
  if (!query.data && query.isFetching) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  if (!query.data?.length) return <p role="status" className="text-sm text-muted-foreground">{empty}</p>;
  return children;
}

interface RateHistoryProps {
  ledgerId: number;
  itemId: number;
  itemName: string;
  partyName: string;
  date: string;
  purchaseSide: boolean;
  editId?: number;
  invType: number;
  className?: string;
  triggerId?: string;
  onApply?: (rate: number) => void;
}

export function RateHistoryButton({ onApply, ...props }: RateHistoryProps) {
  const [open, setOpen] = useState(false);
  const disabled = !props.ledgerId || !props.itemId;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button id={props.triggerId} type="button" variant="outline" className={props.className ?? "h-11"} disabled={disabled}
          title={disabled ? "Select a party and item to see past rates" : undefined}>
          <History /> Past rates
        </Button>
      </DialogTrigger>
      {open && (
        <LookupContent title="Past rates" description={`${props.itemName} · ${props.partyName}`}>
          <RateHistory {...props} onApply={onApply && ((rate) => { onApply(rate); setOpen(false); })} />
        </LookupContent>
      )}
    </Dialog>
  );
}

function RateHistory({ ledgerId, itemId, date, purchaseSide, editId, invType, onApply }: RateHistoryProps) {
  const [toDate, setToDate] = useState(date || format(new Date(), "yyyy-MM-dd"));
  const [fromDate, setFromDate] = useState(() => format(subYears(parseISO(toDate), 1), "yyyy-MM-dd"));
  const query = usePastInvoiceRates({ ledgerId, itemId, fromDate, toDate, purchaseSide, editId, invType });
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="history-from-date">From date</Label>
          <Input id="history-from-date" type="date" max={toDate} value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="history-to-date">To date</Label>
          <Input id="history-to-date" type="date" min={fromDate} value={toDate} onChange={(event) => setToDate(event.target.value)} />
        </div>
      </div>
      <LookupResults query={query} empty="No past invoice rates found for this party and item in the selected dates.">
        <div className="min-w-0 rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Net rate</TableHead>
                {onApply && <TableHead><span className="sr-only">Action</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data?.map((row, index) => (
                <TableRow key={`${row.TypeId}-${row.Invcode}-${index}`}>
                  <TableCell className="font-medium">{row.BillNo}</TableCell>
                  <TableCell>{displayDate(row.BillDate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{(purchaseSide ? row.Received : row.Issued) ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.Rate}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.NetRate ?? "—"}</TableCell>
                  {onApply && <TableCell>
                    <Button type="button" variant="outline" size="sm" disabled={row.Rate == null || !Number.isFinite(Number(row.Rate))}
                      onClick={() => onApply(Number(row.Rate))}>Use rate</Button>
                  </TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </LookupResults>
    </>
  );
}

interface ReferenceProps {
  ledgerId: number;
  partyName: string;
  refNo: string;
  purchaseSide: boolean;
  editId?: number;
  invType: number;
  onSelect: (number: string, date: string, items?: InvoiceItemDetail[]) => void;
  allowItems?: boolean;
  triggerId?: string;
}

export function InvoiceReferenceButton({ onSelect, ...props }: ReferenceProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button id={props.triggerId} type="button" variant="outline" className="h-11 shrink-0" disabled={!props.ledgerId}
          title={!props.ledgerId ? "Select a party to browse references" : undefined}>
          <Link2 /> Find reference
        </Button>
      </DialogTrigger>
      {open && (
        <LookupContent title="Invoice references" description={`Browse this month’s source documents for ${props.partyName || "the selected party"}.`}>
          <ReferenceResults {...props} onSelect={(number, date, items) => {
            onSelect(number, date, items);
            setOpen(false);
          }} />
        </LookupContent>
      )}
    </Dialog>
  );
}

function ReferenceResults({ ledgerId, refNo, purchaseSide, editId, invType, onSelect, allowItems }: ReferenceProps) {
  const types = purchaseSide ? purchaseReferenceTypes : salesReferenceTypes;
  const [sourceType, setSourceType] = useState(types[0].id);
  const [input, setInput] = useState(refNo);
  const [billNo, setBillNo] = useState(refNo.trim());
  const [source, setSource] = useState<InvoiceSearchItem | null>(null);
  const query = useInvoiceReferences({ ledgerId, sourceType, purchaseSide, billNo, editId, invType });
  if (source) {
    return <ReferenceItems key={source.invCode} source={source} onBack={() => setSource(null)} onSelect={onSelect} />;
  }
  return (
    <>
      <form className="grid gap-3 sm:grid-cols-[1fr_1.25fr]" onSubmit={(event) => {
        event.preventDefault();
        setBillNo(input.trim());
      }}>
        <div className="space-y-1.5">
          <Label htmlFor="reference-source-type">Document type</Label>
          <Select value={String(sourceType)} onValueChange={(value) => setSourceType(Number(value))}>
            <SelectTrigger id="reference-source-type" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {!purchaseSide && <SelectItem value="0">All document types</SelectItem>}
              {types.map((type) => <SelectItem key={type.id} value={String(type.id)}>{type.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="reference-bill-no">Document number</Label>
          <div className="flex items-center gap-2">
            <Input id="reference-bill-no" value={input} placeholder="Optional" onChange={(event) => setInput(event.target.value)} />
            <Button type="submit" variant="outline" size="icon" aria-label="Search references"><Search /></Button>
          </div>
        </div>
      </form>
      <LookupResults query={query} empty="No matching documents found for this party this month.">
        <ul className="divide-y rounded-md border">
          {query.data?.map((row) => (
            <li key={row.invCode}>
              <button type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => allowItems ? setSource(row) : onSelect(row.bill_No, row.date)}>
                <span>
                  <span className="block font-medium">{row.bill_No}</span>
                  <span className="text-xs text-muted-foreground">{types.find(({ id }) => id === Number(row.inv_Type))?.label}</span>
                </span>
                <span className="text-muted-foreground">{displayDate(row.date)}</span>
              </button>
            </li>
          ))}
        </ul>
      </LookupResults>
    </>
  );
}

function ReferenceItems({ source, onBack, onSelect }: {
  source: InvoiceSearchItem;
  onBack: () => void;
  onSelect: ReferenceProps["onSelect"];
}) {
  const query = useInvoiceById(source.invCode, Number(source.inv_Type));
  const [selected, setSelected] = useState<number[]>([]);
  const items = (query.data?.invoiceItemDetail ?? [])
    .filter((item) => item.item_ID > 0 && item.std_Qty > 0);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>Back to results</Button>
        <span className="text-sm font-medium">{source.bill_No}</span>
      </div>
      <LookupResults query={{ ...query, data: query.isSuccess ? items : undefined }} empty="This document has no items to copy.">
        <ul className="divide-y rounded-md border">
          {items.map((item, index) => (
            <li key={index}>
              <label className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm">
                <input type="checkbox" checked={selected.includes(index)} onChange={(event) => {
                  setSelected((current) => event.target.checked ? [...current, index] : current.filter((entry) => entry !== index));
                }} />
                <span className="flex-1">{item.mfrItemName || item.itemDescription || `Item ${item.item_ID}`}</span>
                <span className="tabular-nums">{item.std_Qty} × ₹{item.std_Rate}</span>
              </label>
            </li>
          ))}
        </ul>
      </LookupResults>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => onSelect(source.bill_No, source.date)}>Use reference only</Button>
        <Button type="button" disabled={!query.isSuccess || !selected.length}
          onClick={() => onSelect(source.bill_No, source.date, items.filter((_, index) => selected.includes(index)))}>
          Copy selected lines
        </Button>
      </div>
    </div>
  );
}

function useBankPayments(invoice: InvoiceTransactionContext) {
  const query = useInvoiceTransactions(invoice, true);
  const ledgers = useLedgersByGroup();
  const payments = invoiceBankPayments(invoice, query.data ?? [], ledgers.data ?? []);
  return { query, payments, isFetching: query.isFetching || ledgers.isFetching };
}

export function InvoiceBankLedger({ invoice }: { invoice: InvoiceTransactionContext }) {
  const { payments, isFetching } = useBankPayments(invoice);
  const names = [...new Set(payments
    .map(({ ledgerName, bankName }) => ledgerName ?? bankName)
    .filter(Boolean))];

  return (
    <div className="text-sm">
      <span className="text-muted-foreground">Bank ledger</span>{" "}
      <span className="font-medium">{names.length ? names.join(", ") : isFetching ? "Loading…" : "—"}</span>
    </div>
  );
}

export function InvoiceTransactionButton({ invoice, amount, bankDetails = false, className }: {
  invoice: InvoiceTransactionContext;
  amount?: string;
  bankDetails?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const showBank = bankDetails || amount !== undefined;
  const title = showBank ? "Bank payment details" : "Payment info";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" className={`h-11 ${className ?? ""}`}
          title={title} aria-label={amount !== undefined ? `View bank details for ${amount}` : undefined}
          onContextMenu={amount !== undefined ? (event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          } : undefined}>
          {showBank ? <><Landmark />{amount ?? title}</> : <><ReceiptText />{title}</>}
        </Button>
      </DialogTrigger>
      {open && (
        <LookupContent title={title} description={showBank
          ? `Recorded bank payments for invoice ${invoice.billNo}`
          : `This month’s transactions for invoice ${invoice.billNo}`}>
          {showBank ? <BankPaymentResults invoice={invoice} /> : <TransactionResults invoice={invoice} />}
        </LookupContent>
      )}
    </Dialog>
  );
}

function BankPaymentResults({ invoice }: { invoice: InvoiceTransactionContext }) {
  const { query, payments, isFetching } = useBankPayments(invoice);
  return (
    <LookupResults query={{
      ...query, data: payments.length ? payments : undefined, isFetching,
      isError: query.isError && payments.length === 0,
    }} empty="No bank payment details were returned for this invoice.">
      <ul className="space-y-2">
        {payments.map((payment, index) => (
          <li key={index} className="rounded-md border p-3">
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              {[
                ["Receipt from", payment.receiptFrom],
                ["Transaction type", payment.type],
                ["Amount", payment.amount],
                ["Instrument no.", payment.instrumentNo],
                ["Instrument date", displayDate(payment.instrumentDate)],
                ["Bank name", payment.ledgerName ?? payment.bankName],
                ...(payment.ledgerName && payment.bankName && payment.ledgerName !== payment.bankName
                  ? [["Instrument bank", payment.bankName]]
                  : []),
                ["Branch", payment.branch],
                ["Voucher type", payment.voucherType],
                ["Voucher", payment.voucherNo],
              ].map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="break-words text-right font-medium">{value ?? "—"}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </LookupResults>
  );
}

function TransactionResults({ invoice }: { invoice: InvoiceTransactionContext }) {
  const query = useInvoiceTransactions(invoice, true);
  return (
    <>
      {invoice.recBy && <p className="text-sm">Payment mode <strong>{invoice.recBy}</strong></p>}
      <LookupResults query={query} empty="No ledger transactions found for this invoice this month.">
        <ul className="space-y-2">
          {query.data?.map(({ row, isInvoice, allocations }, index) => {
            const instrumentTypes = [...new Set(row.bankDetails?.map(
              (detail) => ledgerInstrumentType(detail.instrumentType, detail.instrumentNo),
            ).filter(Boolean))];
            return (
              <li key={`${row.invVchType}-${row.invVchId}-${index}`} className="space-y-2 rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{row.type || (isInvoice ? "Invoice posting" : "Linked transaction")} {row.billNo}</span>
                  <span className="text-muted-foreground">{displayDate(row.billDate)}</span>
                </div>
                {instrumentTypes.length > 0 && <p>Instrument <span className="font-medium">{instrumentTypes.join(", ")}</span></p>}
                {allocations.length ? allocations.map((allocation, allocationIndex) => (
                  <p key={allocationIndex}>Applied to invoice <span className="font-mono">{allocation.amount} {String(allocation.iscr) === "1" ? "Cr" : "Dr"}</span></p>
                )) : (
                  <p>Posted amount <span className="font-mono">{row.credit ?? row.debit ?? "—"} {row.drCr}</span></p>
                )}
              </li>
            );
          })}
        </ul>
      </LookupResults>
    </>
  );
}
