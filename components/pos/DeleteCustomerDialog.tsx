"use client";

import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  outstandingFor,
  usePOSCustomerPrototype,
  type POSCustomer,
} from "@/lib/stores/pos-customer-prototype";
import { formatCurrency } from "@/lib/store";

interface Props {
  customer: POSCustomer | null;
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeleteCustomerDialog({ customer, onClose, onDeleted }: Props) {
  const { bills, deleteCustomer } = usePOSCustomerPrototype();
  const due = customer ? outstandingFor(bills, customer.id) : 0;

  return (
    <AlertDialog open={!!customer} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {due > 0 ? "Customer has pending dues" : `Delete ${customer?.name}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {due > 0
              ? `${customer?.name} still owes ${formatCurrency(due)}. Clear the pending bills before deleting.`
              : "This removes the customer from your list. This action cannot be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{due > 0 ? "Close" : "Cancel"}</AlertDialogCancel>
          {due === 0 && (
            <AlertDialogAction
              className="bg-destructive"
              onClick={() => {
                if (!customer) return;
                deleteCustomer(customer.id);
                toast.success("Customer deleted");
                onDeleted?.();
              }}
            >
              Delete
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
