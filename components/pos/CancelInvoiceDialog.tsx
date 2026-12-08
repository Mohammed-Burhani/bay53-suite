"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Props {
  invoiceNumber: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export function CancelInvoiceDialog({ invoiceNumber, onClose, onConfirm }: Props) {
  const [reason, setReason] = useState("");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel {invoiceNumber}?</DialogTitle>
          <DialogDescription>
            It stays in the list marked Cancelled, and its receipts can be invoiced again.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="cancel-reason" className="text-sm font-medium">Reason *</label>
          <Textarea
            id="cancel-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Wrong receipts selected"
            rows={2}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Keep Invoice</Button>
          <Button variant="destructive" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim())}>
            Cancel Invoice
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
