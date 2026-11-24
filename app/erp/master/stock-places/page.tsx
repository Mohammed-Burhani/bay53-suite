"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiClient } from "@/lib/api/client";
import { auth } from "@/lib/auth";
import { useStockPlaces } from "@/lib/hooks/useReports";
import { readStockPlaceDefaults, saveStockPlaceDefaults, type StockPlaceUse } from "@/lib/invoices/stock-place-defaults";
import type { StockPlace } from "@/lib/types/reports.types";
import { getApiErrorMessage } from "@/lib/utils/api-error";

const purposes = { sales: "Sales", purchase: "Purchase", stock: "Stock" } as const;
const fields = {
  name: "Name", code: "Code", address_1: "Address", address_2: "Address line 2",
  area: "Area", city: "City", state: "State", pin: "PIN code", phone: "Phone",
  locationName: "Location name",
} as const;
type TextField = keyof typeof fields;
type StockPlaceRecord = Partial<StockPlace> & {
  locationName?: string | null;
  baseCurrency?: number;
  cashLedger?: number;
  useInCompany?: boolean;
};
const blankPlace: StockPlaceRecord = { canMakeBill: true, isStockPlace: true, useInCompany: true };

function StockPlaceEditor({ id, onClose }: { id: number | "new"; onClose: () => void }) {
  const sessionId = auth.getSessionId();
  const queryClient = useQueryClient();
  const [fieldsChanged, setFieldsChanged] = useState<StockPlaceRecord>({});
  const query = useQuery({
    queryKey: ["stock-place", sessionId, id],
    enabled: !!sessionId && id !== "new",
    queryFn: () => apiClient.post<StockPlaceRecord>("/StockPlace/GetById", { id, sessionId }),
  });
  const values = { ...blankPlace, ...query.data, ...fieldsChanged };
  const save = useMutation({
    mutationFn: () => {
      if (!sessionId) throw new Error("Session expired");
      const body = Object.fromEntries(Object.keys(fields).map((key) => [key, values[key as TextField]?.trim() ?? ""]));
      return apiClient.post(id === "new" ? "/StockPlace/Create" : "/StockPlace/Update", {
        ...body, id: id === "new" ? 0 : id, sessionId,
        isStockPlace: values.isStockPlace, canMakeBill: values.canMakeBill,
        useInCompany: values.useInCompany, baseCurrency: values.baseCurrency ?? 0, cashLedger: values.cashLedger ?? 0,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-places"] }),
        queryClient.invalidateQueries({ queryKey: ["stock-place", sessionId, id] }),
      ]);
      toast.success("Stock place saved");
      onClose();
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "Could not save stock place")),
  });
  return <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{id === "new" ? "Add stock place" : "Edit stock place"}</DialogTitle>
        <DialogDescription>Set the location and whether it can be used for stock and billing.</DialogDescription>
      </DialogHeader>
      {id !== "new" && !query.data ? (
        query.isError ? <Button variant="outline" onClick={() => void query.refetch()}>Retry loading stock place</Button>
          : <p role="status">Loading stock place…</p>
      ) : <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (values.name?.trim() && values.code?.trim()) save.mutate();
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(fields) as TextField[]).map((key) => <div key={key} className="space-y-1.5">
            <Label htmlFor={`place-${key}`}>{fields[key]}</Label>
            <Input id={`place-${key}`} value={values[key] ?? ""} required={key === "name" || key === "code"}
              onChange={(event) => setFieldsChanged((current) => ({ ...current, [key]: event.target.value }))} />
          </div>)}
        </div>
        <div className="flex flex-wrap gap-4">
          {(["isStockPlace", "canMakeBill", "useInCompany"] as const).map((key, index) => <div key={key} className="flex items-center gap-2">
            <Checkbox id={key} checked={values[key] === true} onCheckedChange={(checked) => setFieldsChanged((current) => ({ ...current, [key]: checked === true }))} />
            <Label htmlFor={key}>{["Stock place", "Can bill", "Use in company"][index]}</Label>
          </div>)}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save stock place"}</Button>
        </div>
      </form>}
    </DialogContent>
  </Dialog>;
}

export default function StockPlacesPage() {
  const query = useStockPlaces();
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<number | "new" | null>(null);
  const [defaults, setDefaults] = useState(readStockPlaceDefaults);
  const rows = query.data ?? [];
  const stockPlaces = rows.filter((place) => place.isStockPlace);
  const filtered = rows.filter((place) => [place.name, place.code, place.city].some(
    (value) => value?.toLowerCase().includes(search.trim().toLowerCase()),
  ));
  return <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
    <header className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Stock places</h1>
      <Button onClick={() => setEditor("new")}>Add stock place</Button>
    </header>
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <h2 className="text-sm font-semibold">Default stock place on this device</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {(Object.keys(purposes) as StockPlaceUse[]).map((purpose) => {
          const value = defaults[purpose];
          const selected = stockPlaces.some((place) => place.sp_ID === value) ? String(value) : "none";
          return <div key={purpose} className="space-y-1.5">
            <Label htmlFor={`default-${purpose}`}>{purposes[purpose]}</Label>
            <Select value={selected} disabled={query.isLoading} onValueChange={(next) => {
              const updated = { ...defaults, [purpose]: next === "none" ? undefined : Number(next) };
              try {
                saveStockPlaceDefaults(updated);
                setDefaults(updated);
              } catch (error) {
                toast.error(getApiErrorMessage(error, "Could not save default stock place"));
              }
            }}>
              <SelectTrigger id={`default-${purpose}`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No default</SelectItem>
                {stockPlaces.map((place) => <SelectItem key={place.sp_ID} value={String(place.sp_ID)}>{place.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>;
        })}
      </div>
    </section>
    <Input aria-label="Search stock places" placeholder="Search by name, code or city" value={search} onChange={(event) => setSearch(event.target.value)} />
    {query.isError ? <Button variant="outline" onClick={() => void query.refetch()}>Retry loading stock places</Button>
      : query.isLoading ? <p role="status">Loading stock places…</p>
      : filtered.length === 0 ? <p className="text-muted-foreground">No matching stock places.</p>
      : <ul className="divide-y rounded-lg border bg-card">
        {filtered.map((place) => <li key={place.sp_ID} className="flex items-center justify-between gap-3 p-4">
          <div><p className="font-medium">{place.name}</p><p className="text-sm text-muted-foreground">{[place.code, place.city].filter(Boolean).join(" · ")}</p></div>
          <Button variant="outline" size="sm" aria-label={`Edit ${place.name}`} onClick={() => setEditor(place.sp_ID)}>Edit</Button>
        </li>)}
      </ul>}
    {editor !== null && <StockPlaceEditor key={editor} id={editor} onClose={() => setEditor(null)} />}
  </div>;
}
