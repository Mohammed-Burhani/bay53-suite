"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import { auth } from "@/lib/auth";
import { useExtraCharges, useTncSearch } from "@/lib/hooks/useInvoices";
import { getApiErrorMessage } from "@/lib/utils/api-error";

export default function InvoiceDefaultsPage() {
  const charges = useExtraCharges();
  const terms = useTncSearch();
  const queryClient = useQueryClient();
  const [term, setTerm] = useState<{ id: number; text: string } | null>(null);
  const save = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => {
      const sessionId = auth.getSessionId();
      if (!sessionId) throw new Error("Session expired");
      return apiClient.post(id ? "/Tnc/Update" : "/Tnc/Create", { id, sessionId, tncText: text.trim() });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tnc-search"] });
      setTerm(null);
      toast.success("Term saved");
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "Could not save term")),
  });
  return <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
    <h1 className="text-2xl font-bold">Invoice charges & terms</h1>
    <Tabs defaultValue="charges">
      <TabsList><TabsTrigger value="charges">Extra charges</TabsTrigger><TabsTrigger value="terms">Terms</TabsTrigger></TabsList>
      <TabsContent value="charges" className="mt-3">
        {charges.isError ? <Button variant="outline" onClick={() => void charges.refetch()}>Retry loading extra charges</Button>
          : charges.isLoading ? <p role="status">Loading extra charges…</p>
          : !charges.data?.length ? <p>No extra charges configured.</p>
          : <ul className="divide-y rounded-lg border bg-card">
            {charges.data.map((charge) => <li key={charge.extraCharges_ID} className="flex justify-between gap-3 p-4">
              <div><p className="font-medium">{charge.name}</p>{charge.description && <p className="text-sm text-muted-foreground">{charge.description}</p>}</div>
              <span className="text-sm tabular-nums text-muted-foreground">{charge.percentBased
                ? `${charge.fixedPercent ?? 0}%` : `₹${Number(charge.fixedAmount ?? 0).toFixed(2)}`}</span>
            </li>)}
          </ul>}
      </TabsContent>
      <TabsContent value="terms" className="mt-3 space-y-3">
        <Button onClick={() => setTerm({ id: 0, text: "" })}>Add term</Button>
        {terms.isError ? <Button variant="outline" onClick={() => void terms.refetch()}>Retry loading terms</Button>
          : terms.isLoading ? <p role="status">Loading terms…</p>
          : !terms.data?.length ? <p>No terms configured.</p>
          : <ul className="divide-y rounded-lg border bg-card">
            {terms.data.map((row) => <li key={row.tncID} className="flex items-start justify-between gap-3 p-4">
              <p className="whitespace-pre-wrap break-words">{row.text ?? row.description ?? row.name}</p>
              <Button variant="outline" size="sm" onClick={() => setTerm({ id: row.tncID, text: row.text ?? row.description ?? row.name })}>Edit</Button>
            </li>)}
          </ul>}
      </TabsContent>
    </Tabs>
    <Dialog open={term !== null} onOpenChange={(open) => { if (!open && !save.isPending) setTerm(null); }}>
      {term && <DialogContent>
        <DialogHeader>
          <DialogTitle>{term.id ? "Edit term" : "Add term"}</DialogTitle>
          <DialogDescription>Use this term on sales and purchase invoices.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          if (term.text.trim()) save.mutate(term);
        }}>
          <Label htmlFor="master-term-text">Term</Label>
          <Textarea id="master-term-text" required value={term.text} onChange={(event) => setTerm({ ...term, text: event.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setTerm(null)}>Cancel</Button>
            <Button type="submit" disabled={!term.text.trim() || save.isPending}>{save.isPending ? "Saving…" : "Save term"}</Button>
          </div>
        </form>
      </DialogContent>}
    </Dialog>
  </div>;
}
