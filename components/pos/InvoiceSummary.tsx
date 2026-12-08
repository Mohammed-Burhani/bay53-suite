import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { extraDiscount, taxBreakdown, type InvoiceDraft } from "@/lib/stores/pos-invoice-prototype";
import { formatCurrency } from "@/lib/store";

/** Items, tax by rate and total; used for both the preview and a saved invoice. */
export function InvoiceSummary({ invoice, showHsn = true }: { invoice: InvoiceDraft; showHsn?: boolean }) {
  const taxes = taxBreakdown(invoice);
  const discount = extraDiscount(invoice);

  return (
    <div className="space-y-3">
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">GST</TableHead>
              <TableHead className="text-right">Taxable</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoice.items.map((item, i) => (
              <TableRow key={i}>
                <TableCell>
                  <p className="text-sm font-medium">{item.name}</p>
                  {showHsn && item.hsn && <p className="text-xs text-muted-foreground">HSN {item.hsn}</p>}
                </TableCell>
                <TableCell className="text-right">{item.quantity}</TableCell>
                <TableCell className="text-right">{formatCurrency(item.price)}</TableCell>
                <TableCell className="text-right">{item.gstRate}%</TableCell>
                <TableCell className="text-right">{formatCurrency(item.total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <div className="ml-auto max-w-xs space-y-1 text-sm">
        {discount > 0 && <Line label="Additional discount" value={-discount} />}
        <Line label="Taxable value" value={invoice.taxableAmount} />
        {taxes
          .filter((t) => t.tax > 0)
          .flatMap((t) =>
            t.igst > 0
              ? [<Line key={`i${t.rate}`} label={`IGST ${t.rate}%`} value={t.igst} />]
              : [
                  <Line key={`c${t.rate}`} label={`CGST ${t.rate / 2}%`} value={t.cgst} />,
                  <Line key={`s${t.rate}`} label={`SGST ${t.rate / 2}%`} value={t.sgst} />,
                ]
          )}
        <div className="flex justify-between border-t pt-2 text-base font-semibold">
          <span>Total</span>
          <span>{formatCurrency(invoice.grandTotal)}</span>
        </div>
      </div>
    </div>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <span>{label}</span>
      <span>{formatCurrency(value)}</span>
    </div>
  );
}
