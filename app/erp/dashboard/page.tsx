"use client";

import { formatCurrency } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import {
  Package,
  TrendingUp,
  IndianRupee,
  Warehouse,
  FileText,
  Users,
  ShoppingCart,
  Search,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  Legend,
} from "recharts";
import { useQueries, useQuery } from "@tanstack/react-query";
import { eachDayOfInterval, endOfMonth, format, parseISO } from "date-fns";
import { useInvoices } from "@/lib/hooks/useInvoices";
import { useInvoiceTypes } from "@/lib/hooks/useReports";
import { INVOICE_TYPE_OPTIONS } from "@/lib/constants/invoice-types";
import { reportsService } from "@/lib/api/reports.service";
import { auth } from "@/lib/auth";
import { useMemo, useState } from "react";
import { LedgerSearchInput } from "@/components/reports/LedgerSearchInput";

const PARTY_GROUPS = [17, 16]; // Debtors, Creditors
const STALE_TIME = 5 * 60 * 1000;
const COMPACT_AMOUNT = new Intl.NumberFormat("en-IN", { notation: "compact" });
const STOCK_QUANTITY = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

function numeric(value: number | string | null | undefined) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

export default function DashboardPage() {
  const sessionId = auth.getSessionId();
  const [invoiceTypeId, setInvoiceTypeId] = useState(1);
  const { data: invoiceTypes = INVOICE_TYPE_OPTIONS } = useInvoiceTypes();
  const invoiceTypeOptions = invoiceTypes.map(({ invTypeId, typeName }) => ({
    value: String(invTypeId), label: typeName,
  }));
  const invoiceTypeLabel = invoiceTypes.find((type) => type.invTypeId === invoiceTypeId)?.typeName ?? "Sales Invoice";
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<number[]>([]);
  const [selectedLedgers, setSelectedLedgers] = useState<Array<{ ledger_id: number; name: string; group: string | null }>>([]);
  const [appliedLedgerIds, setAppliedLedgerIds] = useState<number[]>([]);

  const monthKey = format(new Date(), "yyyy-MM");
  const month = useMemo(() => {
    const start = parseISO(`${monthKey}-01`);
    const end = endOfMonth(start);
    return { start, end, label: format(start, "MMMM yyyy") };
  }, [monthKey]);
  const fromDate = format(month.start, "dd/MM/yyyy HH:mm:ss");
  const toDate = format(month.end, "dd/MM/yyyy HH:mm:ss");

  const invoices = useInvoices({
    pageSize: 0, pageNumber: 0, invType: invoiceTypeId, fromDate, toDate,
    invoiceNo: null, bill_No: null, spIds: [0], text: null,
  });
  const stock = useQuery({
    queryKey: ["dashboard-current-stock", sessionId],
    enabled: !!sessionId,
    staleTime: STALE_TIME,
    queryFn: ({ signal }) => {
      if (!sessionId) throw new Error("No session");
      return reportsService.getCurrentStock({
        sessionId, itemCode: null, name: null, size: null,
        material: null, quality: null, brand: null, spId: 0,
      }, { signal });
    },
  });
  const [receivables, payables] = useQueries({
    queries: PARTY_GROUPS.map((groupId) => ({
      queryKey: ["dashboard-outstanding", sessionId, groupId, fromDate, toDate, appliedLedgerIds],
      enabled: !!sessionId,
      staleTime: STALE_TIME,
      queryFn: () => {
        if (!sessionId) throw new Error("No session");
        return reportsService.getLedgerOutstandingSummary({
          sessionId, groupId, ledgers: appliedLedgerIds, fromDate, toDate,
        });
      },
    })),
  });

  const filtered = appliedLedgerIds.length > 0;
  const ledgerSelectionChanged = selectedLedgerIds.length !== appliedLedgerIds.length ||
    selectedLedgerIds.some((id) => !appliedLedgerIds.includes(id));
  const invoiceMetrics = useMemo(() => {
    const byDay = new Map(eachDayOfInterval(month).map((date) => [
      format(date, "yyyy-MM-dd"), { date: format(date, "d MMM"), count: 0, amount: 0 },
    ]));
    let count = 0;
    let amount = 0;
    for (const invoice of invoices.data?.list ?? []) {
      if (Number(invoice.inv_Type) !== invoiceTypeId ||
        (filtered && !appliedLedgerIds.includes(Number(invoice.ledger_ID)))) continue;
      const day = byDay.get(invoice.date?.slice(0, 10));
      if (!day) continue;

      const value = numeric(invoice.grandTotal);
      day.count++;
      day.amount += value;
      count++;
      amount += value;
    }
    return { count, amount, trend: Array.from(byDay.values()) };
  }, [appliedLedgerIds, filtered, invoices.data, invoiceTypeId, month]);

  const totalReceivables = (receivables.data ?? [])
    .filter((entry) => entry.DrCr?.trim().toLowerCase() === "dr")
    .reduce((total, entry) => total + Math.abs(numeric(entry["Pending Amount"])), 0);
  const totalPayables = (payables.data ?? [])
    .filter((entry) => entry.DrCr?.trim().toLowerCase() === "cr")
    .reduce((total, entry) => total + Math.abs(numeric(entry["Pending Amount"])), 0);

  const metrics = useMemo(() => {
    const stockItems = (stock.data ?? []).map((item) => ({
      name: item.itename,
      brand: item.brand?.trim() || "No brand",
      material: String(item.material || item.type || "").trim() || "Other",
      quantity: numeric(item.total),
      value: numeric(item.total) * numeric(item.stdSellRate),
    }));
    const materials = new Map<string, number>();
    const brands = new Map<string, number>();
    for (const item of stockItems) {
      materials.set(item.material, (materials.get(item.material) ?? 0) + item.quantity);
      brands.set(item.brand, (brands.get(item.brand) ?? 0) + item.quantity);
    }

    return {
      totalItems: stockItems.length,
      totalStockValue: stockItems.reduce((sum, item) => sum + item.value, 0),
      materialCount: materials.size,
      brandCount: brands.size,
      materialBreakdown: Array.from(materials, ([material, quantity]) => ({ material, quantity }))
        .filter(({ quantity }) => quantity > 0).sort((a, b) => b.quantity - a.quantity),
      brandBreakdown: Array.from(brands, ([brand, quantity]) => ({ brand, quantity }))
        .sort((a, b) => b.quantity - a.quantity).slice(0, 8),
      topItemsByValue: stockItems.sort((a, b) => b.value - a.value).slice(0, 5),
    };
  }, [stock.data]);

  const balancesFailed = (!receivables.data && receivables.isError) || (!payables.data && payables.isError);
  const invoiceFailed = !invoices.data && invoices.isError;
  const stockFailed = !stock.data && stock.isError;
  const stockLoading = stock.isLoading;
  const stockValue = (value: string) => stockFailed ? "—" : value;
  return (
    <div className="flex flex-col gap-6 p-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            {month.label} · {filtered ? `${appliedLedgerIds.length} selected ledgers` : "All ledgers"}
          </p>
        </div>
        <div className="space-y-1.5 sm:w-64">
          <Label htmlFor="dashboard-invoice-type">Invoice type</Label>
          <Combobox
            id="dashboard-invoice-type"
            options={invoiceTypeOptions}
            value={String(invoiceTypeId)}
            onValueChange={(value) => { if (value) setInvoiceTypeId(Number(value)); }}
            searchPlaceholder="Search invoice types…"
            emptyText="No matching invoice types."
          />
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              title="Total Invoices"
              value={invoiceFailed ? "—" : String(invoiceMetrics.count)}
              subtitle={invoiceTypeLabel}
              loading={invoices.isLoading}
              icon={<FileText className="h-5 w-5" />}
              iconBg="bg-blue-100"
              iconColor="text-blue-600"
              borderColor="border-l-blue-500"
            />
            <MetricCard
              title="Invoice Value"
              value={invoiceFailed ? "—" : formatCurrency(invoiceMetrics.amount)}
              subtitle={invoiceTypeLabel}
              loading={invoices.isLoading}
              icon={<IndianRupee className="h-5 w-5" />}
              iconBg="bg-emerald-100"
              iconColor="text-emerald-600"
              borderColor="border-l-emerald-500"
            />
            <MetricCard
              title="Receivables"
              value={!receivables.data && receivables.isError ? "—" : formatCurrency(totalReceivables)}
              subtitle="Customer closing balances"
              loading={receivables.isLoading}
              icon={<Users className="h-5 w-5" />}
              iconBg="bg-orange-100"
              iconColor="text-orange-600"
              borderColor="border-l-orange-500"
            />
            <MetricCard
              title="Payables"
              value={!payables.data && payables.isError ? "—" : formatCurrency(totalPayables)}
              subtitle="Supplier closing balances"
              loading={payables.isLoading}
              icon={<ShoppingCart className="h-5 w-5" />}
              iconBg="bg-red-100"
              iconColor="text-red-600"
              borderColor="border-l-red-500"
            />
      </div>
      {balancesFailed && (
        <DashboardMessage retry={() => {
          if (receivables.isError) void receivables.refetch();
          if (payables.isError) void payables.refetch();
        }}>Could not load all outstanding balances.</DashboardMessage>
      )}

      {/* Ledger/Invoice Analytics Selector */}
      <Card className="border shadow-sm">
        <CardHeader className="border-b bg-gradient-to-r from-slate-50 to-gray-50 dark:from-slate-900 dark:to-gray-900 pb-4">
          <CardTitle className="text-base font-semibold">Ledger & Invoice Analytics</CardTitle>
          <p className="text-xs text-muted-foreground">Filter this month’s invoices and balances by customer or supplier.</p>
        </CardHeader>
        <CardContent className="p-4">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1">
              <LedgerSearchInput
                selectedLedgerIds={selectedLedgerIds}
                onLedgerIdsChange={setSelectedLedgerIds}
                label="Select Ledgers"
                placeholder="Search and select ledgers..."
                required={false}
                multiSelect={true}
                groups={PARTY_GROUPS}
                selectedLedgers={selectedLedgers}
                onSelectedLedgersChange={setSelectedLedgers}
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Button
                onClick={() => setAppliedLedgerIds([...selectedLedgerIds].sort((a, b) => a - b))}
                disabled={!ledgerSelectionChanged}
                size="sm"
                className="h-9"
              >
                <Search className="h-3.5 w-3.5" />
                Apply filter
              </Button>
              {(filtered || selectedLedgerIds.length > 0) && <Button size="sm" variant="outline" className="h-9"
                onClick={() => { setSelectedLedgerIds([]); setSelectedLedgers([]); setAppliedLedgerIds([]); }}>
                Show all
              </Button>}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Invoice Trend Chart */}
      <Card className="py-4">
        <CardHeader>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <div className="rounded-lg bg-blue-100 p-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-blue-600" />
            </div>
            {invoiceTypeLabel} Trend · {month.label}
          </CardTitle>
        </CardHeader>
        <CardContent>
            {invoices.isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : invoiceFailed ? (
              <DashboardMessage retry={() => void invoices.refetch()}>Could not load invoices for {month.label}.</DashboardMessage>
            ) : invoiceMetrics.count === 0 ? (
              <DashboardMessage>No invoices for {filtered ? "the selected ledgers in " : ""}{month.label}.</DashboardMessage>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={invoiceMetrics.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="date" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="count" allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="amount" orientation="right" width={75} fontSize={12} tickLine={false} axisLine={false}
                    tickFormatter={(value: number) => `₹${COMPACT_AMOUNT.format(value)}`} />
                  <Tooltip
                    formatter={(value, name) => [
                      name === "Amount" ? formatCurrency(Number(value)) : value, name,
                    ]}
                    contentStyle={{
                      borderRadius: "8px",
                      border: "1px solid hsl(var(--border))",
                      backgroundColor: "hsl(var(--card))",
                    }}
                  />
                  <Legend />
                  <Line yAxisId="count" type="monotone" dataKey="count" stroke="#6366f1" name="Invoice Count" strokeWidth={2} dot={false} />
                  <Line yAxisId="amount" type="monotone" dataKey="amount" stroke="#10b981" name="Amount" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
        </CardContent>
      </Card>

      <h2 className="text-lg font-semibold">Current stock</h2>
      {stockFailed && <DashboardMessage retry={() => void stock.refetch()}>Could not load current stock.</DashboardMessage>}
      {/* Stock Metrics Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stockLoading ? (
          <>
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
          </>
        ) : (
          <>
            <MetricCard
              title="Total Items"
              value={stockValue(String(metrics.totalItems))}
              subtitle="in inventory"
              icon={<Package className="h-5 w-5" />}
              iconBg="bg-violet-100"
              iconColor="text-violet-600"
              borderColor="border-l-violet-500"
            />
            <MetricCard
              title="Stock Value"
              value={stockValue(formatCurrency(metrics.totalStockValue))}
              subtitle="total inventory value"
              icon={<IndianRupee className="h-5 w-5" />}
              iconBg="bg-emerald-100"
              iconColor="text-emerald-600"
              borderColor="border-l-emerald-500"
            />
            <MetricCard
              title="Materials"
              value={stockValue(String(metrics.materialCount))}
              subtitle="material types in stock"
              icon={<Warehouse className="h-5 w-5" />}
              iconBg="bg-indigo-100"
              iconColor="text-indigo-600"
              borderColor="border-l-indigo-500"
            />
            <MetricCard
              title="Brands"
              value={stockValue(String(metrics.brandCount))}
              subtitle="unique brands"
              icon={<TrendingUp className="h-5 w-5" />}
              iconBg="bg-amber-100"
              iconColor="text-amber-600"
              borderColor="border-l-amber-500"
            />
          </>
        )}
      </div>
      {!stockLoading && !stockFailed && !metrics.totalItems && (
        <DashboardMessage>No current stock records were returned.</DashboardMessage>
      )}

      {(stockLoading || metrics.totalItems > 0) && <>
      {/* Charts Row */}
      <div className="grid gap-4 lg:grid-cols-7">
        {/* Brand Distribution */}
        <Card className="lg:col-span-4 py-4">
          <CardHeader className="">
            <CardTitle className="text-base font-semibold">Stock by Brand</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[280px]">
              {stockLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-[240px] w-full" />
                  <div className="flex gap-2">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.brandBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="brand" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `${v}`}
                    />
                    <Tooltip
                      formatter={(value: number | undefined) => [`${value || 0} units`, "Quantity"]}
                      contentStyle={{
                        borderRadius: "8px",
                        border: "1px solid hsl(var(--border))",
                        backgroundColor: "hsl(var(--card))",
                      }}
                    />
                    <Bar dataKey="quantity" fill="#6366f1" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Material Breakdown */}
        <Card className="lg:col-span-3 py-4">
          <CardHeader className="">
            <CardTitle className="text-base font-semibold">Stock by Material</CardTitle>
          </CardHeader>
          <CardContent>
            {stockLoading ? (
              <Skeleton className="h-44 w-full" />
            ) : metrics.materialBreakdown.length === 0 ? (
              <DashboardMessage>No positive stock quantities by material.</DashboardMessage>
            ) : (
              <ul aria-label="Stock quantities by material" className="max-h-[280px] space-y-3 overflow-y-auto pr-2">
                {metrics.materialBreakdown.map(({ material, quantity }) => (
                  <li key={material} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-4 text-sm">
                      <span className="min-w-0 break-words font-medium">{material}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">{STOCK_QUANTITY.format(quantity)} units</span>
                    </div>
                    <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full min-w-px rounded-full bg-primary"
                        style={{ width: `${quantity / metrics.materialBreakdown[0].quantity * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row */}
      <div className="grid gap-4 lg:grid-cols-1">
        {/* Top Items by Value */}
        <Card className="py-4">
          <CardHeader className="">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <div className="rounded-lg bg-violet-100 p-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-violet-600" />
              </div>
              Top Items by Stock Value
            </CardTitle>
          </CardHeader>
          <CardContent>
            {stockLoading ? (
              <div className="space-y-2">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex items-center justify-between px-2 py-1.5">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-5 w-5 rounded-full" />
                      <Skeleton className="h-4 w-48" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-4 w-20" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {metrics.topItemsByValue.map((item, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-600">
                        {i + 1}
                      </span>
                      <span className="text-muted-foreground">{item.name}</span>
                      <span className="text-xs text-muted-foreground">({item.quantity} units)</span>
                    </div>
                    <span className="font-medium">{formatCurrency(item.value)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quick Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stockLoading ? (
          <>
            <QuickStatSkeleton />
            <QuickStatSkeleton />
            <QuickStatSkeleton />
            <QuickStatSkeleton />
          </>
        ) : (
          <>
            <QuickStat
              label="Avg Item Value"
              value={formatCurrency(metrics.totalItems > 0 ? metrics.totalStockValue / metrics.totalItems : 0)}
              icon={<IndianRupee className="h-4 w-4" />}
              bg="bg-blue-100"
              color="text-blue-600"
            />
            <QuickStat
              label="Total Materials"
              value={String(metrics.materialCount)}
              icon={<Package className="h-4 w-4" />}
              bg="bg-emerald-100"
              color="text-emerald-600"
            />
            <QuickStat
              label="Total Brands"
              value={String(metrics.brandCount)}
              icon={<Warehouse className="h-4 w-4" />}
              bg="bg-orange-100"
              color="text-orange-600"
            />
            <QuickStat
              label="Inventory Items"
              value={String(metrics.totalItems)}
              icon={<TrendingUp className="h-4 w-4" />}
              bg="bg-violet-100"
              color="text-violet-600"
            />
          </>
        )}
      </div>
      </>}
    </div>
  );
}

function MetricCard({
  title,
  value,
  subtitle,
  icon,
  iconBg,
  iconColor,
  borderColor,
  loading,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  iconBg: string;
  iconColor: string;
  borderColor: string;
  loading?: boolean;
}) {
  if (loading) return <MetricCardSkeleton />;

  return (
    <Card className={`card-hover border-l-4 ${borderColor} p-4!`}>
      <CardContent className="">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {title}
          </span>
          <div className={`rounded-xl ${iconBg} p-2 ${iconColor}`}>{icon}</div>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight">{value}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      </CardContent>
    </Card>
  );
}

function DashboardMessage({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  return (
    <div role={retry ? "alert" : "status"} className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
      {children}
      {retry && <Button variant="outline" size="sm" onClick={retry}>Retry</Button>}
    </div>
  );
}

function QuickStat({
  label,
  value,
  icon,
  bg,
  color,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  bg: string;
  color: string;
}) {
  return (
    <Card className="card-hover p-4">
      <CardContent className="flex items-center gap-3">
        <div className={`rounded-xl ${bg} p-2.5 ${color}`}>{icon}</div>
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-base font-semibold">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function MetricCardSkeleton() {
  return (
    <Card className="border-l-4 border-l-muted p-4">
      <CardContent className="">
        <div className="flex items-center justify-between">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-9 rounded-xl" />
        </div>
        <div className="mt-2">
          <Skeleton className="h-8 w-20" />
        </div>
        <Skeleton className="mt-1 h-3 w-32" />
      </CardContent>
    </Card>
  );
}

function QuickStatSkeleton() {
  return (
    <Card className="p-4">
      <CardContent className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4 w-16" />
        </div>
      </CardContent>
    </Card>
  );
}
