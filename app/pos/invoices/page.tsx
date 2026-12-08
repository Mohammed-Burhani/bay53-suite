"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth, subDays, subMonths, startOfDay } from "date-fns";
import { toast } from "sonner";
import {
  ArrowLeft,
  Ban,
  FileSpreadsheet,
  Calendar,
  Camera,
  CreditCard,
  Download,
  Eye,
  FileText,
  Layers,
  ListChecks,
  Printer,
  Receipt,
  RotateCcw,
  Search,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GenerateInvoiceDialog, type ReceiptRow } from "@/components/pos/GenerateInvoiceDialog";
import {
  combineReceipts,
  usePOSInvoicePrototype,
  type InvoiceDraft,
  type POSInvoice,
} from "@/lib/stores/pos-invoice-prototype";
import { useTenant } from "@/lib/contexts/TenantContext";
import { DEFAULT_INVOICE_SETTINGS, usePOSInvoiceSettings } from "@/lib/stores/pos-invoice-settings";
import { posService } from "@/lib/services/pos.service";
import { formatCurrency } from "@/lib/store";
import { downloadReceiptPdf, printReceipt, type ReceiptData } from "@/lib/utils/pos-print";
import { InvoiceSummary } from "@/components/pos/InvoiceSummary";
import Link from "next/link";
import { CancelInvoiceDialog } from "@/components/pos/CancelInvoiceDialog";

type DateFilter = "all" | "today" | "week" | "month";

function inRange(iso: string, filter: DateFilter) {
  const date = new Date(iso);
  const today = startOfDay(new Date());
  if (filter === "today") return date >= today;
  if (filter === "week") return date >= subDays(today, 7);
  if (filter === "month") {
    const thisMonth = startOfMonth(today);
    return date >= subMonths(thisMonth, 1) && date < thisMonth;
  }
  return true;
}

export default function POSInvoicesPage() {
  // useSearchParams needs a Suspense boundary.
  return (
    <Suspense>
      <Invoices />
    </Suspense>
  );
}

function Invoices() {
  const linkedId = useSearchParams().get("invoice");
  const router = useRouter();
  const { tenantId, tenantName } = useTenant();
  const { invoices: allInvoices, business, addInvoice, cancelInvoice, restoreInvoice } = usePOSInvoicePrototype();
  const savedSettings = usePOSInvoiceSettings((s) => s.byTenant[tenantId]);
  const settings = { ...DEFAULT_INVOICE_SETTINGS, ...savedSettings };
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [mode, setMode] = useState<"today" | "select" | null>(null);
  // A link from the Receipts page opens that invoice.
  const [selectedId, setSelectedId] = useState<string | null>(linkedId);
  const [cancelling, setCancelling] = useState<POSInvoice | null>(null);

  const { data: transactions = [], isLoading, isError } = useQuery({
    queryKey: ["pos-transactions", tenantId, "history"],
    queryFn: () => posService.getTransactions(tenantId, { status: "completed", limit: 500 }),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const invoices = allInvoices.filter((i) => i.tenantId === tenantId);
  const active = invoices.filter((i) => !i.cancelled);
  const invoicedIds = new Set(active.flatMap((i) => i.receipts.map((r) => r.id)));
  const selected = invoices.find((i) => i.id === selectedId) ?? null;
  const seller = business[tenantId];
  const pending: ReceiptRow[] = transactions
    .filter((t) => !invoicedIds.has(t.id))
    .map((t) => ({
      id: t.id,
      number: t.transaction_number,
      dateISO: t.transaction_date,
      customerName: t.customer_name,
      customerKey: t.customer_id || t.customer_name,
      grandTotal: Number(t.grand_total),
    }));

  const query = search.trim().toLowerCase();
  const filtered = invoices.filter(
    (i) =>
      inRange(i.dateISO, dateFilter) &&
      (i.invoiceNumber.toLowerCase().includes(query) ||
        i.customerName.toLowerCase().includes(query) ||
        i.receipts.some((r) => r.number.toLowerCase().includes(query)))
  );
  const counted = filtered.filter((i) => !i.cancelled);
  const total = counted.reduce((sum, i) => sum + i.grandTotal, 0);

  const loadReceipt = async (
    row: ReceiptRow,
    hsnByProduct: Map<string, string | undefined>
  ): Promise<ReceiptData & { items: InvoiceDraft["items"] }> => {
    const detail = await posService.getTransactionById(row.id);
    if (!detail) throw new Error(`Receipt ${row.number} could not be loaded`);
    const { transaction: t, items } = detail;
    return {
      storeName: tenantName || "My Store",
      invoiceNumber: t.transaction_number,
      dateISO: t.transaction_date,
      customerName: t.customer_name,
      paymentMode: t.payment_mode,
      items: items.map((it) => ({
        name: it.product_name,
        sku: it.product_sku,
        hsn: hsnByProduct.get(it.product_id),
        quantity: Number(it.quantity),
        unit: it.unit,
        price: Number(it.unit_price),
        discount: Number(it.discount),
        gstRate: Number(it.gst_rate),
        total: Number(it.total),
      })),
      subtotal: Number(t.subtotal),
      totalDiscount: Number(t.total_discount),
      taxableAmount: Number(t.taxable_amount),
      cgst: Number(t.cgst),
      sgst: Number(t.sgst),
      igst: Number(t.igst),
      totalGst: Number(t.total_gst),
      grandTotal: Number(t.grand_total),
      amountPaid: Number(t.amount_paid),
    };
  };

  const buildDraft = async (rows: ReceiptRow[]): Promise<InvoiceDraft> => {
    const products = await posService.getProducts(tenantId);
    const hsn = new Map(products.map((p) => [p.id, p.hsn_code]));
    const receipts = await Promise.all(rows.map((row) => loadReceipt(row, hsn)));
    return { ...combineReceipts(receipts), storeName: seller?.name || tenantName || "My Store" };
  };

  const generate = (draft: InvoiceDraft, rows: ReceiptRow[]) => {
    try {
      const invoice = addInvoice({
        ...draft,
        storeAddress: seller?.address,
        storeGstin: seller?.gstin,
        storePhone: seller?.phone,
        tenantId,
        receipts: rows.map((r) => ({ id: r.id, number: r.number, grandTotal: r.grandTotal })),
      });
      toast.success(`Invoice ${invoice.invoiceNumber} generated`);
      setMode(null);
      setSearch("");
      setDateFilter("all");
    } catch (e) {
      toast.error(`Could not generate invoice: ${(e as Error).message}`);
    }
  };

  const printable = (invoice: POSInvoice): ReceiptData => ({
    ...invoice,
    storeGstin: settings.showGstin ? invoice.storeGstin : undefined,
    items: settings.showItemDiscount ? invoice.items : invoice.items.map((i) => ({ ...i, discount: 0 })),
    footerNote: [
      // A cancelled invoice must say so on paper too.
      invoice.cancelled ? "*** CANCELLED INVOICE ***" : "",
      settings.notes,
      settings.showTerms ? settings.terms : "",
    ]
      .filter((text) => text.trim())
      .join("\n"),
  });

  const print = (invoice: POSInvoice) => {
    if (!printReceipt(printable(invoice))) {
      toast.error("Couldn't open the print window. Please allow pop-ups for this site.");
    }
  };

  const download = async (invoice: POSInvoice) => {
    try {
      await downloadReceiptPdf(printable(invoice));
      toast.success(`Downloaded ${invoice.invoiceNumber} (PDF).`);
    } catch (e) {
      toast.error(`Could not generate PDF: ${(e as Error).message}`);
    }
  };

  const restore = (invoice: POSInvoice) => {
    try {
      restoreInvoice(invoice.id);
      toast.success(`${invoice.invoiceNumber} is active again`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const exportCsv = () => {
    const headers = ["Date", "Invoice No", "Status", "Customer", "Receipts", "Taxable", "CGST", "SGST", "IGST", "Total", "Cancel Reason"];
    const rows = filtered.map((i) => [
      format(new Date(i.dateISO), "yyyy-MM-dd HH:mm"),
      i.invoiceNumber,
      i.cancelled ? "Cancelled" : "Active",
      i.customerName,
      i.receipts.map((r) => r.number).join(" "),
      i.taxableAmount.toFixed(2),
      i.cgst.toFixed(2),
      i.sgst.toFixed(2),
      i.igst.toFixed(2),
      i.grandTotal.toFixed(2),
      i.cancelled?.reason ?? "",
    ]);
    const cell = (value: string) => {
      // Stop spreadsheet apps from running typed text as a formula.
      const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [headers, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pos-invoices-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const stats = [
    { label: "Total Invoiced", value: formatCurrency(total), icon: FileText, style: "bg-emerald-500/10 text-emerald-600" },
    { label: "Invoices", value: counted.length, icon: Receipt, style: "bg-blue-500/10 text-blue-600" },
    { label: "Receipts Waiting", value: isLoading ? "…" : pending.length, icon: CreditCard, style: "bg-violet-500/10 text-violet-600" },
  ];

  return (
    <div className="flex h-screen flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push("/pos")} aria-label="Back to billing">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <FileText className="h-4 w-4 text-primary" />
            </div>
            <h1 className="text-lg font-semibold">Invoice Listing</h1>
          </div>
        </div>
        <Button variant="outline" size="sm" className="gap-2" onClick={() => router.push("/pos/bill-upload")}>
          <Camera className="h-4 w-4" />
          Bill Upload
        </Button>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {isError && <p className="text-sm text-destructive">Could not load receipts. Reload the page to try again.</p>}

        {!(seller?.name && seller.address && seller.gstin) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm">
            <span>Add your business name, address and GSTIN so they print on invoices.</span>
            <Button asChild variant="outline" size="sm">
              <Link href="/pos/invoices/settings">Add in Invoice Settings</Link>
            </Button>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          {stats.map((s) => (
            <Card key={s.label} className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                  <p className="text-2xl font-semibold mt-1">{s.value}</p>
                </div>
                <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${s.style}`}>
                  <s.icon className="h-5 w-5" />
                </div>
              </div>
            </Card>
          ))}
        </div>

        <Card className="p-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by customer, invoice or receipt number..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={dateFilter} onValueChange={(v: DateFilter) => setDateFilter(v)}>
              <SelectTrigger className="w-[190px]">
                <Calendar className="h-4 w-4 mr-2" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">Last 7 Days</SelectItem>
                <SelectItem value="month">Previous Month</SelectItem>
              </SelectContent>
            </Select>
          </div>
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={exportCsv} disabled={filtered.length === 0}>
            <FileSpreadsheet className="h-4 w-4" />
            Export CSV
          </Button>
          <Button size="sm" className="gap-2" disabled={isLoading || isError} onClick={() => setMode("today")}>
            <Layers className="h-4 w-4" />
            Generate Today&apos;s Receipts
          </Button>
          <Button variant="outline" size="sm" className="gap-2" disabled={isLoading || isError} onClick={() => setMode("select")}>
            <ListChecks className="h-4 w-4" />
            Select &amp; Generate Receipts
          </Button>
        </div>
        </Card>

        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice No</TableHead>
                <TableHead className="text-center">Receipts</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Actions</TableHead>
                <TableHead className="w-[150px] text-right">Date &amp; Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center">
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <FileText className="h-8 w-8 opacity-30" />
                      <p className="text-sm">
                        {invoices.length === 0
                          ? "No invoices yet. Use the buttons above to create one."
                          : "No invoices found"}
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((invoice) => (
                  <TableRow key={invoice.id} className={invoice.cancelled ? "text-muted-foreground" : undefined}>
                    <TableCell>
                      <p className="text-xs text-muted-foreground font-mono">{invoice.invoiceNumber}</p>
                      {invoice.cancelled && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <button type="button" className="mt-1 block cursor-pointer" title="Click to see the reason">
                              <Badge variant="destructive">Cancelled</Badge>
                            </button>
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-64">
                            <p className="text-xs font-medium text-muted-foreground">Cancellation reason</p>
                            <p className="mt-1 text-sm break-words">{invoice.cancelled.reason}</p>
                            <p className="mt-2 text-xs text-muted-foreground">
                              {format(new Date(invoice.cancelled.atISO), "MMM dd, yyyy 'at' hh:mm a")}
                            </p>
                            <Button variant="outline" size="sm" className="mt-3 w-full gap-2" onClick={() => restore(invoice)}>
                              <RotateCcw className="h-4 w-4" />
                              Restore Invoice
                            </Button>
                          </PopoverContent>
                        </Popover>
                      )}
                    </TableCell>
                    <TableCell className="text-center">{invoice.receipts.length}</TableCell>
                    <TableCell className={`text-right font-semibold ${invoice.cancelled ? "line-through" : ""}`}>
                      {formatCurrency(invoice.grandTotal)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="View details" onClick={() => setSelectedId(invoice.id)}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Print" onClick={() => print(invoice)}>
                          <Printer className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Download PDF" onClick={() => void download(invoice)}>
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                        {invoice.cancelled ? (
                          <Button variant="ghost" size="icon" className="h-7 w-7" title="Restore invoice" onClick={() => restore(invoice)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            title="Cancel invoice"
                            onClick={() => setCancelling(invoice)}
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium text-xs">
                      {format(new Date(invoice.dateISO), "MMM dd, yyyy")}
                      <br />
                      <span className="text-muted-foreground">{format(new Date(invoice.dateISO), "hh:mm a")}</span>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      </div>

      {mode && (
        <GenerateInvoiceDialog
          mode={mode}
          receipts={pending}
          buildDraft={buildDraft}
          onClose={() => setMode(null)}
          onGenerate={generate}
        />
      )}

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-auto">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono">{selected.invoiceNumber}</DialogTitle>
                <DialogDescription>
                  {format(new Date(selected.dateISO), "MMMM dd, yyyy")} · {selected.customerName}
                </DialogDescription>
              </DialogHeader>
              {selected.cancelled && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  Cancelled on {format(new Date(selected.cancelled.atISO), "MMM dd, yyyy")}: {selected.cancelled.reason}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Combined from: {selected.receipts.map((r) => r.number).join(", ")}
              </p>
              <InvoiceSummary invoice={selected} showHsn={settings.showHsn} />
            </>
          )}
        </DialogContent>
      </Dialog>

      {cancelling && (
        <CancelInvoiceDialog
          invoiceNumber={cancelling.invoiceNumber}
          onClose={() => setCancelling(null)}
          onConfirm={(reason) => {
            cancelInvoice(cancelling.id, reason);
            setCancelling(null);
            toast.success("Invoice cancelled");
          }}
        />
      )}
    </div>
  );
}
