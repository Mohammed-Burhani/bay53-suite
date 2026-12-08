"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Building2, CreditCard, Eye, FileText, Hash, Percent, Save, Settings } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTenant } from "@/lib/contexts/TenantContext";
import { usePOSInvoicePrototype, type BusinessDetails } from "@/lib/stores/pos-invoice-prototype";
import {
  DEFAULT_INVOICE_SETTINGS,
  GST_RATES,
  formatInvoiceNumber,
  usePOSInvoiceSettings,
  type InvoiceSettingsValues,
} from "@/lib/stores/pos-invoice-settings";

type Values = InvoiceSettingsValues;
type ToggleKey = {
  [K in keyof Values]: Values[K] extends boolean ? K : never;
}[keyof Values];

const DISPLAY_TOGGLES: { key: ToggleKey; title: string; hint: string; soon?: boolean }[] = [
  { key: "showGstin", title: "Show GSTIN", hint: "Your GST number on the printout" },
  { key: "showHsn", title: "Show HSN/SAC Codes", hint: "Item codes when viewing an invoice" },
  { key: "showItemDiscount", title: "Show Item Discount", hint: "Each item's discount on the printout" },
  { key: "showTerms", title: "Show Terms & Conditions", hint: "Terms at the bottom of the printout" },
  { key: "showLogo", title: "Show Company Logo", hint: "Your business logo", soon: true },
  { key: "showBankDetails", title: "Show Bank Details", hint: "Your bank account information", soon: true },
];

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const BUSINESS_FIELDS = [
  { key: "name", label: "Business Name *" },
  { key: "address", label: "Address *" },
  { key: "gstin", label: "GSTIN" },
  { key: "phone", label: "Phone" },
] as const;

export default function POSInvoiceSettingsPage() {
  const router = useRouter();
  const { tenantId, tenantName } = useTenant();
  const { business: businessByTenant, setBusiness } = usePOSInvoicePrototype();
  const savedBusiness: BusinessDetails = businessByTenant[tenantId] ?? {
    name: tenantName ?? "",
    address: "",
    gstin: "",
    phone: "",
  };
  const [business, setBusinessValues] = useState(savedBusiness);
  const { byTenant, save } = usePOSInvoiceSettings();
  const [values, setValues] = useState<Values>({
    ...DEFAULT_INVOICE_SETTINGS,
    ...byTenant[tenantId],
  });

  const saved = { ...DEFAULT_INVOICE_SETTINGS, ...byTenant[tenantId] };
  const businessDirty = BUSINESS_FIELDS.some(({ key }) => business[key] !== savedBusiness[key]);
  const dirty =
    businessDirty || (Object.keys(values) as (keyof Values)[]).some((k) => values[k] !== saved[k]);
  const gstinInvalid = business.gstin !== "" && !GSTIN.test(business.gstin);
  // Only checked once edited, so other settings can be saved before these are filled in.
  const businessInvalid =
    businessDirty && (!business.name.trim() || !business.address.trim() || gstinInvalid);

  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const handleSave = () => {
    const cleaned = { ...values, startNumber: Math.max(1, Math.floor(values.startNumber) || 1) };
    setValues(cleaned);
    save(tenantId, cleaned);
    if (businessDirty) setBusiness(tenantId, business);
    toast.success("Invoice settings saved");
  };

  const select = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: [string, string][]
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([v, text]) => (
            <SelectItem key={v} value={v}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const toggle = (key: ToggleKey, title: string, hint: string, soon?: boolean) => (
    <div key={key} className="flex items-center justify-between gap-4 rounded-lg border p-4">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <Label htmlFor={key}>{title}</Label>
          {soon && <Badge variant="secondary">Coming soon</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Switch id={key} checked={values[key]} onCheckedChange={(on) => set(key, on)} />
    </div>
  );

  const sampleDate = new Date();
  const formats = (["prefix-number", "prefix-year-number", "prefix-month-number", "year-prefix-number"] as const).map(
    (numberFormat): [string, string] => [
      numberFormat,
      formatInvoiceNumber({ prefix: "PREFIX", numberFormat, padding: 3 }, 1, sampleDate),
    ]
  );
  const gstOptions = GST_RATES.map((r): [string, string] => [String(r), `${r}%`]);

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push("/pos/invoices")} aria-label="Back to invoices">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
          <Settings className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Invoice Settings</h1>
          <p className="text-sm text-muted-foreground">Set up once; applies to new invoices · saved in this browser</p>
        </div>
      </div>

      <Tabs defaultValue="business" className="w-full max-w-3xl">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="business" className="gap-1.5">
            <Building2 className="h-4 w-4" />
            Business
          </TabsTrigger>
          <TabsTrigger value="numbering" className="gap-1.5">
            <Hash className="h-4 w-4" />
            Numbering
          </TabsTrigger>
          <TabsTrigger value="gst" className="gap-1.5">
            <Percent className="h-4 w-4" />
            GST
          </TabsTrigger>
          <TabsTrigger value="display" className="gap-1.5">
            <Eye className="h-4 w-4" />
            Display
          </TabsTrigger>
          <TabsTrigger value="terms" className="gap-1.5">
            <FileText className="h-4 w-4" />
            Terms &amp; Notes
          </TabsTrigger>
          <TabsTrigger value="payment" className="gap-1.5">
            <CreditCard className="h-4 w-4" />
            Payment
          </TabsTrigger>
        </TabsList>

        <TabsContent value="business" className="mt-4">
          <Card className="py-4">
            <CardHeader>
              <CardTitle>Business Details</CardTitle>
              <CardDescription>
                Printed on invoices generated from now on. Existing invoices keep their original details.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {BUSINESS_FIELDS.map(({ key, label }) => (
                <div key={key} className="space-y-2">
                  <Label htmlFor={`business-${key}`}>{label}</Label>
                  <Input
                    id={`business-${key}`}
                    value={business[key]}
                    maxLength={key === "gstin" ? 15 : 200}
                    onChange={(e) =>
                      setBusinessValues({
                        ...business,
                        [key]: key === "gstin" ? e.target.value.toUpperCase() : e.target.value,
                      })
                    }
                  />
                  {key === "gstin" && gstinInvalid && (
                    <p className="text-xs text-destructive">Enter a valid 15-character GSTIN</p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="numbering" className="mt-4">
          <Card className="py-4">
            <CardHeader>
              <CardTitle>Invoice Numbering</CardTitle>
              <CardDescription>How your invoices are numbered</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div aria-live="polite" className="rounded-lg border border-dashed bg-primary/5 p-4 text-center">
                <p className="text-xs text-muted-foreground">Your invoice numbers will look like</p>
                <p className="mt-1 font-mono text-2xl font-bold text-primary">
                  {formatInvoiceNumber(values, Math.max(1, values.startNumber || 1), sampleDate)}
                </p>
              </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="invoice-prefix">Invoice Prefix</Label>
                <Input id="invoice-prefix" maxLength={10} value={values.prefix} onChange={(e) => set("prefix", e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="invoice-start">Starting Number</Label>
                <Input
                  id="invoice-start"
                  type="number"
                  min={1}
                  value={values.startNumber || ""}
                  onChange={(e) => set("startNumber", Number(e.target.value))}
                />
              </div>
              {select("invoice-format", "Number Format", values.numberFormat, (v) => set("numberFormat", v as Values["numberFormat"]), formats)}
              {select("number-padding", "Number Padding", String(values.padding), (v) => set("padding", Number(v)), [
                ["2", "2 digits (01, 02...)"],
                ["3", "3 digits (001, 002...)"],
                ["4", "4 digits (0001, 0002...)"],
                ["5", "5 digits (00001, 00002...)"],
              ])}
            </div>
            {toggle("resetAnnually", "Reset Numbering Annually", "Start again at the beginning of each fiscal year (April)")}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="gst" className="mt-4">
          <Card className="py-4">
            <CardHeader>
              <CardTitle>GST Settings</CardTitle>
              <CardDescription>
                Used for new bills in the Billing Center. Bills already made are not changed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div role="radiogroup" aria-label="Type of sale" className="grid gap-3 md:grid-cols-2">
                {(
                  [
                    ["intra", "Intra-State (same state)", "Charges CGST + SGST"],
                    ["inter", "Inter-State (other state)", "Charges IGST only"],
                  ] as const
                ).map(([value, title, hint]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={values.gstSupply === value}
                    onClick={() => set("gstSupply", value)}
                    className={`rounded-lg border-2 p-4 text-left ${
                      values.gstSupply === value ? "border-primary bg-primary/5" : "border-border"
                    }`}
                  >
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="block text-sm text-muted-foreground">{hint}</span>
                  </button>
                ))}
              </div>
              {toggle("gstApplyToAll", "Use one GST rate for all items", "Turn off to charge each product's own GST rate")}
              {values.gstApplyToAll &&
                select("gst-rate", "GST Rate", String(values.gstRate), (v) => set("gstRate", Number(v)), gstOptions)}
              <p aria-live="polite" className="rounded-lg border border-dashed bg-primary/5 p-3 text-sm">
                New bills will charge{" "}
                <strong>
                  {values.gstApplyToAll
                    ? values.gstSupply === "intra"
                      ? `CGST ${values.gstRate / 2}% + SGST ${values.gstRate / 2}%`
                      : `IGST ${values.gstRate}%`
                    : values.gstSupply === "intra"
                      ? "CGST + SGST at each product's rate"
                      : "IGST at each product's rate"}
                </strong>
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="display" className="mt-4">
          <Card className="py-4">
            <CardHeader>
              <CardTitle>Invoice Display</CardTitle>
              <CardDescription>Choose what appears on your invoices</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {DISPLAY_TOGGLES.map((t) => toggle(t.key, t.title, t.hint, t.soon))}
              {select("invoice-template", "Invoice Template (only Standard prints for now)", values.template, (v) => set("template", v), [
                ["standard", "Standard"],
                ["modern", "Modern"],
                ["classic", "Classic"],
                ["minimal", "Minimal"],
                ["detailed", "Detailed"],
              ])}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="terms" className="mt-4">
          <Card className="py-4">
            <CardHeader>
              <CardTitle>Terms &amp; Notes</CardTitle>
              <CardDescription>Printed at the bottom of each invoice</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="terms">Terms &amp; Conditions</Label>
              <Textarea id="terms" rows={5} value={values.terms} onChange={(e) => set("terms", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Default Notes</Label>
              <Textarea id="notes" rows={3} value={values.notes} onChange={(e) => set("notes", e.target.value)} />
            </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payment" className="mt-4">
          <Card className="py-4">
            <CardHeader>
              <CardTitle>Payment Settings</CardTitle>
              <CardDescription>Saved for later; not used on invoices yet</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              {select("payment-terms", "Default Payment Terms", values.paymentTerms, (v) => set("paymentTerms", v), [
                ["0", "Due on Receipt"],
                ["7", "Net 7 Days"],
                ["15", "Net 15 Days"],
                ["30", "Net 30 Days"],
                ["45", "Net 45 Days"],
                ["60", "Net 60 Days"],
                ["90", "Net 90 Days"],
              ])}
              {select("default-payment", "Default Payment Mode", values.paymentMode, (v) => set("paymentMode", v), [
                ["cash", "Cash"],
                ["upi", "UPI"],
                ["card", "Card"],
                ["bank_transfer", "Bank Transfer"],
                ["cheque", "Cheque"],
                ["credit", "Credit"],
              ])}
            </div>
            {toggle("allowPartialPayments", "Allow Partial Payments", "Enable customers to make partial payments")}
            </CardContent>
          </Card>
        </TabsContent>

        <div className="sticky bottom-0 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 shadow-sm">
          <p aria-live="polite" className={`text-sm ${dirty ? "font-medium text-amber-600" : "text-muted-foreground"}`}>
            {businessInvalid
              ? "Check Business details: name and address are required, and the GSTIN must be valid"
              : dirty
                ? "You have unsaved changes"
                : "All changes saved"}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={!dirty}
              onClick={() => {
                setValues(saved);
                setBusinessValues(savedBusiness);
              }}
            >
              Discard
            </Button>
            <Button disabled={!dirty || businessInvalid} onClick={handleSave}>
              <Save className="mr-2 h-4 w-4" />
              Save Changes
            </Button>
          </div>
        </div>
      </Tabs>
    </div>
  );
}
