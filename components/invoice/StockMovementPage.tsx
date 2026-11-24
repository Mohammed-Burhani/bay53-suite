"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ClipboardList, PackageMinus, PackagePlus } from "lucide-react";
import { InvoiceCreateForm } from "@/components/invoice/InvoiceCreateForm";
import { InvoiceListTable } from "@/components/invoices/InvoiceListTable";

const movements = {
  in: { invType: 13, title: "Stock In", icon: PackagePlus },
  out: { invType: 14, title: "Stock Out", icon: PackageMinus },
  adjustment: { invType: 15, title: "Stock Adjustment", icon: ClipboardList },
};

function StockMovementContent({ kind }: { kind: keyof typeof movements }) {
  const params = useSearchParams();
  const { invType, title, icon } = movements[kind];
  const backUrl = `/erp/stock/${kind}`;
  const editId = Number(params.get("edit"));
  const editInvCode = Number.isSafeInteger(editId) && editId > 0 ? editId : undefined;
  if (params.get("new") === "1" || editInvCode) {
    return <InvoiceCreateForm key={editInvCode ?? "new"} invType={invType} title={title} backUrl={backUrl} editInvCode={editInvCode} />;
  }
  return (
    <div className="flex flex-col gap-6 p-6">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      <InvoiceListTable title={title} invType={invType} icon={icon} createUrl={`${backUrl}?new=1`} hideActions />
    </div>
  );
}

export function StockMovementPage({ kind }: { kind: keyof typeof movements }) {
  return <Suspense fallback={null}><StockMovementContent kind={kind} /></Suspense>;
}
