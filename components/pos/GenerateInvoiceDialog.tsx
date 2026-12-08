"use client";

import { useState } from "react";
import { endOfDay, format, isToday, startOfDay, subDays } from "date-fns";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InvoiceSummary } from "@/components/pos/InvoiceSummary";
import type { InvoiceDraft } from "@/lib/stores/pos-invoice-prototype";
import { formatCurrency } from "@/lib/store";

export interface ReceiptRow {
  id: string;
  number: string;
  dateISO: string;
  customerName: string;
  /** Customer id when the sale has one, otherwise the name. */
  customerKey: string;
  grandTotal: number;
}

interface Props {
  /** "today" combines every receipt from today; "select" lets the user pick. */
  mode: "today" | "select";
  /** Receipts not yet on any invoice. */
  receipts: ReceiptRow[];
  /** Combines the chosen receipts for review before anything is saved. */
  buildDraft: (receipts: ReceiptRow[]) => Promise<InvoiceDraft>;
  onClose: () => void;
  onGenerate: (draft: InvoiceDraft, receipts: ReceiptRow[]) => void;
}

type Period = "all" | "today" | "week" | "custom";

export function GenerateInvoiceDialog({ mode, receipts, buildDraft, onClose, onGenerate }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const selecting = mode === "select";

  const [customer, setCustomer] = useState("all");
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ draft: InvoiceDraft; rows: ReceiptRow[] } | null>(null);

  const customers = [...new Map(receipts.map((r) => [r.customerKey, r.customerName]))];

  const matches = (r: ReceiptRow, who: string, when: Period, start: string, end: string) => {
    if (who !== "all" && r.customerKey !== who) return false;
    const date = new Date(r.dateISO);
    if (when === "today") return isToday(date);
    if (when === "week") return date >= subDays(startOfDay(new Date()), 7);
    if (when === "custom") {
      if (start && date < startOfDay(new Date(`${start}T00:00`))) return false;
      if (end && date > endOfDay(new Date(`${end}T00:00`))) return false;
    }
    return true;
  };

  // Changing customer or dates restarts the selection, so nothing hidden is
  // invoiced by accident. Picking a customer ticks all of their receipts.
  const applyFilter = (next: { customer?: string; period?: Period; from?: string; to?: string }) => {
    const f = { customer, period, from, to, ...next };
    setCustomer(f.customer);
    setPeriod(f.period);
    setFrom(f.from);
    setTo(f.to);
    const auto =
      f.customer === "all"
        ? []
        : receipts.filter((r) => matches(r, f.customer, f.period, f.from, f.to));
    setPicked(new Set(auto.map((r) => r.id)));
  };

  const query = search.trim().toLowerCase();
  const filtered = receipts.filter((r) => matches(r, customer, period, from, to));
  const shown = selecting
    ? filtered.filter(
        (r) => r.number.toLowerCase().includes(query) || r.customerName.toLowerCase().includes(query)
      )
    : receipts.filter((r) => isToday(new Date(r.dateISO)));
  const chosen = selecting ? filtered.filter((r) => picked.has(r.id)) : shown;
  const total = chosen.reduce((sum, r) => sum + r.grandTotal, 0);
  const allShownPicked = shown.length > 0 && shown.every((r) => picked.has(r.id));

  const setPickedFor = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const preview = async () => {
    setBusy(true);
    try {
      setReview({ draft: await buildDraft(chosen), rows: chosen });
    } catch (e) {
      toast.error(`Could not load receipts: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  if (review) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>Review Invoice</DialogTitle>
            <DialogDescription>
              {review.draft.customerName} · {review.rows.length} receipt(s). Nothing is saved yet.
            </DialogDescription>
          </DialogHeader>
          <InvoiceSummary invoice={review.draft} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReview(null)}>
              Back
            </Button>
            <Button onClick={() => onGenerate(review.draft, review.rows)}>Generate Invoice</Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{selecting ? "Select & Generate Receipts" : "Generate Today's Receipts"}</DialogTitle>
          <DialogDescription>
            {selecting
              ? "Tick the receipts to include in one invoice."
              : "All of today's receipts that are not yet invoiced go into one invoice."}
          </DialogDescription>
        </DialogHeader>

        {selecting && (
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Customer"
              value={customer}
              onChange={(e) => applyFilter({ customer: e.target.value })}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="all">All customers</option>
              {customers.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="Date range"
              value={period}
              onChange={(e) => applyFilter({ period: e.target.value as Period })}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="all">All dates</option>
              <option value="today">Today</option>
              <option value="week">Last 7 days</option>
              <option value="custom">Custom range</option>
            </select>
            {period === "custom" && (
              <>
                <Input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => applyFilter({ from: e.target.value })} />
                <Input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => applyFilter({ to: e.target.value })} />
              </>
            )}
          </div>
        )}

        {selecting && (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by customer or bill number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
        )}

        {shown.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            {selecting
              ? receipts.length > 0
                ? "No receipts match your filters"
                : "There are no receipts left to invoice"
              : "No receipts from today are waiting to be invoiced"}
          </p>
        ) : (
          <div className="rounded-lg border">
            {selecting && (
              <label className="flex cursor-pointer items-center gap-3 border-b bg-muted/30 px-3 py-2 text-xs font-medium">
                <Checkbox
                  checked={allShownPicked}
                  onCheckedChange={(on) => setPickedFor(shown.map((r) => r.id), on === true)}
                />
                Select all ({shown.length})
              </label>
            )}
            <ul className="max-h-64 divide-y overflow-auto">
              {shown.map((r) => (
                <li key={r.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                    {selecting && (
                      <Checkbox
                        checked={picked.has(r.id)}
                        onCheckedChange={(on) => setPickedFor([r.id], on === true)}
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.customerName}</span>
                      <span className="block text-xs text-muted-foreground">
                        {r.number} · {format(new Date(r.dateISO), "MMM dd, hh:mm a")}
                      </span>
                    </span>
                    <span className="text-sm font-semibold">{formatCurrency(r.grandTotal)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{chosen.length} receipt(s)</span>
          <span className="text-base font-semibold">{formatCurrency(total)}</span>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void preview()} disabled={busy || chosen.length === 0}>
            {busy ? "Loading…" : "Preview Invoice"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
