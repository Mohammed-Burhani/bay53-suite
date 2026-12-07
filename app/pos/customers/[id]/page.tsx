"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import { ArrowLeft, Download, Edit, Eye, Printer, Search, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CustomerFormDialog } from "@/components/pos/CustomerFormDialog";
import { DeleteCustomerDialog } from "@/components/pos/DeleteCustomerDialog";
import {
  billStatus,
  outstandingFor,
  usePOSCustomerPrototype,
  type CustomerBill,
  type CustomerReceipt,
  type POSCustomer,
} from "@/lib/stores/pos-customer-prototype";
import { useTenant } from "@/lib/contexts/TenantContext";
import { formatCurrency } from "@/lib/store";
import { downloadReceiptPdf, printReceipt, type ReceiptData } from "@/lib/utils/pos-print";

type CustomerDocument = CustomerReceipt | CustomerBill;

const STATUS_STYLE = {
  paid: "bg-emerald-500/10 text-emerald-700",
  partial: "bg-amber-500/10 text-amber-700",
  unpaid: "bg-red-500/10 text-red-700",
};

// Hidden until the "view details" feature is built. Set to true to bring it back.
const SHOW_VIEW_DETAILS = false;

const formatDate = (iso: string) => format(new Date(iso), "MMM dd, yyyy");

export default function POSCustomerProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { tenantName } = useTenant();
  const { customers, receipts, bills } = usePOSCustomerPrototype();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CustomerDocument | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<POSCustomer | null>(null);

  const customer = customers.find((c) => c.id === id);

  if (!customer) {
    return (
      <div className="flex flex-col items-center gap-3 p-12 text-center">
        <p className="font-medium">Customer not found</p>
        <p className="text-sm text-muted-foreground">
          Prototype data resets when the page is reloaded.
        </p>
        <Button asChild variant="outline">
          <Link href="/pos/customers">Back to customers</Link>
        </Button>
      </div>
    );
  }

  const query = search.trim().toLowerCase();
  const mine = <T extends CustomerDocument>(docs: T[]) =>
    docs
      .filter((d) => d.customerId === customer.id)
      .sort((a, b) => b.dateISO.localeCompare(a.dateISO));
  const matching = <T extends CustomerDocument>(docs: T[]) =>
    docs.filter(
      (d) =>
        d.invoiceNumber.toLowerCase().includes(query) ||
        d.items.some((i) => i.name.toLowerCase().includes(query))
    );

  const myReceipts = mine(receipts);
  const myBills = mine(bills);
  const totalBusiness = [...myReceipts, ...myBills].reduce((sum, d) => sum + d.grandTotal, 0);
  const due = outstandingFor(bills, customer.id);
  const address = [customer.address, customer.city, customer.state, customer.pincode]
    .filter(Boolean)
    .join(", ");

  const toReceiptData = (doc: CustomerDocument): ReceiptData => ({
    ...doc,
    storeName: tenantName || "My Store",
    customerName: customer.name,
    customerGstin: customer.gstin || undefined,
  });

  const print = (doc: CustomerDocument) => {
    if (!printReceipt(toReceiptData(doc))) {
      toast.error("Couldn't open the print window. Please allow pop-ups for this site.");
    }
  };

  const download = async (doc: CustomerDocument) => {
    try {
      await downloadReceiptPdf(toReceiptData(doc));
      toast.success(`Downloaded ${doc.invoiceNumber} (PDF).`);
    } catch (e) {
      toast.error(`Could not generate PDF: ${(e as Error).message}`);
    }
  };

  const actions = (doc: CustomerDocument) => (
    <div className="flex items-center justify-end gap-1">
      {SHOW_VIEW_DETAILS && (
        <Button variant="ghost" size="icon" className="h-7 w-7" title="View details" onClick={() => setSelected(doc)}>
          <Eye className="h-3.5 w-3.5" />
        </Button>
      )}
      <Button variant="ghost" size="icon" className="h-7 w-7" title="Print" onClick={() => print(doc)}>
        <Printer className="h-3.5 w-3.5" />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" title="Download PDF" onClick={() => void download(doc)}>
        <Download className="h-3.5 w-3.5" />
      </Button>
    </div>
  );

  const emptyRow = (columns: number, label: string) => (
    <TableRow>
      <TableCell colSpan={columns} className="h-32 text-center text-sm text-muted-foreground">
        {query ? `No ${label} match your search` : `No ${label} for this customer yet`}
      </TableCell>
    </TableRow>
  );

  const shownReceipts = matching(myReceipts);
  const shownBills = matching(myBills);

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push("/pos/customers")} aria-label="Back to customers">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">{customer.name}</h1>
              <Badge variant="outline" className="capitalize">{customer.customer_type}</Badge>
              <Badge variant="outline">Prototype · sample data</Badge>
            </div>
            <p className="text-sm text-muted-foreground">Customer since {formatDate(customer.created_at)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={() => setFormOpen(true)}>
            <Edit className="h-4 w-4" />
            Edit
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 text-destructive hover:text-destructive"
            onClick={() => setDeleting(customer)}
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </Button>
        </div>
      </div>

      <Card className="p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Mobile" value={customer.phone} />
          <Detail label="Email" value={customer.email} />
          <Detail label="GSTIN" value={customer.gstin} />
          <Detail label="Address" value={address} />
          <Detail label="Credit Limit" value={formatCurrency(customer.credit_limit)} />
          <Detail label="Notes" value={customer.notes} />
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Business</p>
          <p className="text-2xl font-bold">{formatCurrency(totalBusiness)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Receipts / Bills</p>
          <p className="text-2xl font-bold">{myReceipts.length} / {myBills.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Outstanding</p>
          <p className={`text-2xl font-bold ${due > 0 ? "text-amber-600" : ""}`}>{formatCurrency(due)}</p>
        </Card>
      </div>

      <Tabs defaultValue="receipts">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <TabsList>
            <TabsTrigger value="receipts">Receipts ({myReceipts.length})</TabsTrigger>
            <TabsTrigger value="bills">Bills ({myBills.length})</TabsTrigger>
          </TabsList>
          <div className="relative md:w-80">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by number or item..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        <TabsContent value="receipts" className="mt-4">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Receipt No</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownReceipts.length === 0
                  ? emptyRow(5, "receipts")
                  : shownReceipts.map((r) => (
                      <TableRow key={r.invoiceNumber}>
                        <TableCell className="text-xs">{formatDate(r.dateISO)}</TableCell>
                        <TableCell className="font-mono text-xs">{r.invoiceNumber}</TableCell>
                        <TableCell className="text-xs capitalize">{r.paymentMode.replace("_", " ")}</TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(r.grandTotal)}</TableCell>
                        <TableCell className="text-right">{actions(r)}</TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="bills" className="mt-4">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Bill No</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownBills.length === 0
                  ? emptyRow(7, "bills")
                  : shownBills.map((b) => (
                      <TableRow key={b.invoiceNumber}>
                        <TableCell className="text-xs">{formatDate(b.dateISO)}</TableCell>
                        <TableCell className="font-mono text-xs">{b.invoiceNumber}</TableCell>
                        <TableCell className="text-xs">{formatDate(b.dueDateISO)}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant="secondary" className={`capitalize ${STATUS_STYLE[billStatus(b)]}`}>
                            {billStatus(b)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(b.grandTotal)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(b.grandTotal - b.amountPaid)}</TableCell>
                        <TableCell className="text-right">{actions(b)}</TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-auto">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono">{selected.invoiceNumber}</DialogTitle>
                <DialogDescription>
                  {formatDate(selected.dateISO)} · {customer.name}
                </DialogDescription>
              </DialogHeader>
              <Card className="divide-y">
                {selected.items.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3">
                    <div>
                      <p className="text-sm font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatCurrency(item.price)} × {item.quantity} {item.unit}
                      </p>
                    </div>
                    <p className="text-sm font-semibold">{formatCurrency(item.total)}</p>
                  </div>
                ))}
              </Card>
              <div className="space-y-1.5 text-sm">
                <Line label="Subtotal" value={selected.subtotal} />
                {selected.totalDiscount > 0 && <Line label="Discount" value={-selected.totalDiscount} />}
                <Line label="GST" value={selected.totalGst} />
                <Separator />
                <div className="flex justify-between text-base font-semibold">
                  <span>Total</span>
                  <span>{formatCurrency(selected.grandTotal)}</span>
                </div>
                <Line label="Paid" value={selected.amountPaid} />
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 gap-2" onClick={() => print(selected)}>
                  <Printer className="h-4 w-4" />
                  Print
                </Button>
                <Button variant="outline" className="flex-1 gap-2" onClick={() => void download(selected)}>
                  <Download className="h-4 w-4" />
                  Download PDF
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <CustomerFormDialog open={formOpen} onOpenChange={setFormOpen} customer={customer} />
      <DeleteCustomerDialog
        customer={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => router.replace("/pos/customers")}
      />
    </div>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-medium break-words">{value || "-"}</p>
    </div>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{formatCurrency(value)}</span>
    </div>
  );
}
