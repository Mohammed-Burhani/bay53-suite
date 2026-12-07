"use client";

import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  usePOSCustomerPrototype,
  type CustomerFormValues,
  type POSCustomer,
} from "@/lib/stores/pos-customer-prototype";

const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const makeSchema = (customers: POSCustomer[], editingId?: string) =>
  Yup.object({
    name: Yup.string().trim().required("Name required").min(2, "Name is too short"),
    phone: Yup.string()
      .required("Mobile number required")
      .matches(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number")
      .test(
        "phone-unique",
        "A customer with this number already exists",
        (value) => !customers.some((c) => c.phone === value && c.id !== editingId)
      ),
    email: Yup.string().email("Enter a valid email"),
    gstin: Yup.string().matches(GSTIN_PATTERN, {
      message: "Enter a valid 15-character GSTIN",
      excludeEmptyString: true,
    }),
    pincode: Yup.string().matches(/^\d{6}$/, {
      message: "Pincode must be 6 digits",
      excludeEmptyString: true,
    }),
    credit_limit: Yup.number().typeError("Enter an amount").min(0, "Cannot be negative"),
  });

const EMPTY: CustomerFormValues = {
  name: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  gstin: "",
  customer_type: "retail",
  credit_limit: 0,
  is_active: true,
  notes: "",
};

const toFormValues = (c: POSCustomer): CustomerFormValues => ({
  ...EMPTY,
  name: c.name,
  phone: c.phone ?? "",
  email: c.email ?? "",
  address: c.address ?? "",
  city: c.city ?? "",
  state: c.state ?? "",
  pincode: c.pincode ?? "",
  gstin: c.gstin ?? "",
  customer_type: c.customer_type,
  credit_limit: c.credit_limit,
  is_active: c.is_active,
  notes: c.notes ?? "",
});

const INPUT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Customer being edited; omit to add a new one. */
  customer?: POSCustomer | null;
  onSaved?: (customer: POSCustomer) => void;
}

export function CustomerFormDialog({ open, onOpenChange, customer, onSaved }: Props) {
  const { customers, addCustomer, updateCustomer } = usePOSCustomerPrototype();

  const handleSubmit = (values: CustomerFormValues) => {
    const cleaned = { ...values, name: values.name.trim(), credit_limit: Number(values.credit_limit) || 0 };
    if (customer) {
      updateCustomer(customer.id, cleaned);
      toast.success("Customer updated");
      onSaved?.({ ...customer, ...cleaned });
    } else {
      const created = addCustomer(cleaned);
      toast.success(`${created.name} added`);
      onSaved?.(created);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{customer ? "Edit Customer" : "Add Customer"}</DialogTitle>
          <DialogDescription>
            Only name and mobile number are required. The rest can be filled in later.
          </DialogDescription>
        </DialogHeader>
        <Formik
          initialValues={customer ? toFormValues(customer) : EMPTY}
          validationSchema={makeSchema(customers, customer?.id)}
          onSubmit={handleSubmit}
        >
          {({ values, setFieldValue }) => (
            <Form className="space-y-5" noValidate>
              <Section title="Contact">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField name="name" label="Name *" placeholder="Person or business name" autoFocus />
                  <FormField
                    name="phone"
                    label="Mobile Number *"
                    placeholder="10-digit number"
                    inputMode="numeric"
                    maxLength={10}
                    onChange={(e) => setFieldValue("phone", e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <FormField name="email" label="Email" type="email" />
              </Section>

              <Section title="Address">
                <FormField name="address" label="Street Address" />
                <div className="grid gap-4 sm:grid-cols-3">
                  <FormField name="city" label="City" />
                  <FormField name="state" label="State" />
                  <FormField name="pincode" label="Pincode" inputMode="numeric" maxLength={6} />
                </div>
              </Section>

              <Section title="Business &amp; Credit">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label htmlFor="customer_type" className="text-sm font-medium">Customer Type</label>
                    <Field as="select" id="customer_type" name="customer_type" className={INPUT_CLASS}>
                      <option value="retail">Retail</option>
                      <option value="wholesale">Wholesale</option>
                      <option value="distributor">Distributor</option>
                    </Field>
                  </div>
                  <FormField
                    name="gstin"
                    label="GSTIN"
                    maxLength={15}
                    value={values.gstin}
                    onChange={(e) => setFieldValue("gstin", e.target.value.toUpperCase())}
                  />
                  <FormField name="credit_limit" label="Credit Limit (₹)" type="number" min={0} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="notes" className="text-sm font-medium">Notes</label>
                  <Field
                    as="textarea"
                    id="notes"
                    name="notes"
                    rows={2}
                    placeholder="Preferences, delivery instructions…"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>
              </Section>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit">{customer ? "Update" : "Add Customer"}</Button>
              </div>
            </Form>
          )}
        </Formik>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function FormField({
  name,
  label,
  ...inputProps
}: { name: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={name} className="text-sm font-medium">{label}</label>
      <Field id={name} name={name} className={INPUT_CLASS} {...inputProps} />
      <ErrorMessage name={name} component="p" className="text-xs text-destructive" />
    </div>
  );
}
