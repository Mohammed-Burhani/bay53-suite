"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getProducts,
  getParties,
  addInvoice,
  formatCurrency,
} from "@/lib/store";
import { InvoiceItem } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { ProductThumbnail } from "@/components/pos/ProductThumbnail";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  CreditCard,
  Smartphone,
  Banknote,
  Building2,
  Receipt,
  User,
  History,
  X,
  Printer,
  Download,
  CheckCircle2,
  Camera,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useTenant } from "@/lib/contexts/TenantContext";
import { usePOSProducts, usePOSCustomers, useCreatePOSTransaction } from "@/lib/hooks/usePOSInventory";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { printReceipt, downloadReceiptPdf, type ReceiptData } from "@/lib/utils/pos-print";
import { CustomerFormDialog } from "@/components/pos/CustomerFormDialog";
import { CustomerPicker } from "@/components/pos/CustomerPicker";
import { usePOSCustomerPrototype } from "@/lib/stores/pos-customer-prototype";
import { DEFAULT_INVOICE_SETTINGS, usePOSInvoiceSettings } from "@/lib/stores/pos-invoice-settings";
import { calculateGst, type GstChoice } from "@/lib/pos/gst";

interface CartItem extends InvoiceItem {
  maxStock: number;
  sku: string;
}

const USE_SUPABASE = !!process.env.NEXT_PUBLIC_POS_SUPABASE_URL;

export default function POSPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { tenantId, tenantName, membershipId } = useTenant();
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState<string>("walk-in");
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card" | "bank_transfer">("cash");
  const [discount, setDiscount] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [lastSale, setLastSale] = useState<ReceiptData | null>(null);

  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const prototypeCustomers = usePOSCustomerPrototype((s) => s.customers);
  const addPrototypeReceipt = usePOSCustomerPrototype((s) => s.addReceipt);

  // GST follows Invoice Settings: one supply type, and optionally one rate.
  const savedGst = usePOSInvoiceSettings((s) => s.byTenant[tenantId]);
  const gstSettings = { ...DEFAULT_INVOICE_SETTINGS, ...savedGst };
  const gstChoice: GstChoice = {
    supply: gstSettings.gstSupply,
    rate: gstSettings.gstApplyToAll ? gstSettings.gstRate : undefined,
  };
  const rateFor = (productRate: number) => gstChoice.rate ?? productRate;

  // Supabase or Zustand fallback
  const { data: supabaseProducts } = usePOSProducts();
  const { data: supabaseCustomers } = usePOSCustomers(tenantId);
  const createTransaction = useCreatePOSTransaction(tenantId);

  // Fallback to Zustand
  const { data: zustandProducts = [] } = useQuery({
    queryKey: ["products"],
    queryFn: getProducts,
    enabled: !USE_SUPABASE,
  });

  const { data: zustandCustomers = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: () => getParties("customer"),
    enabled: !USE_SUPABASE,
  });

  // Use Supabase if configured, else Zustand
  const products = USE_SUPABASE && supabaseProducts ? 
    supabaseProducts.map(p => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      category: p.category,
      brand: p.brand,
      unit: p.unit,
      sellingPrice: Number(p.selling_price),
      mrp: Number(p.mrp || p.selling_price),
      stock: p.stock,
      gstRate: Number(p.gst_rate),
      hsnCode: p.hsn_code,
      imageUrl: p.image_url,
      isActive: p.is_active,
    })) : 
    zustandProducts;

  const savedCustomers = USE_SUPABASE && supabaseCustomers ?
    supabaseCustomers.map(c => ({
      id: c.id,
      name: c.name,
      phone: c.phone || '',
      email: c.email,
      gstin: c.gstin,
    })) :
    zustandCustomers;

  // Prototype: sample and newly added customers are selectable next to saved ones.
  // They don't exist in the database, so they are never sent as customer_id.
  const newCustomers = prototypeCustomers
    .map((c) => ({ id: c.id, name: c.name, phone: c.phone || "", email: c.email, gstin: c.gstin || undefined }));
  const customers = [...newCustomers, ...savedCustomers];
  const isPrototypeCustomer = prototypeCustomers.some((c) => c.id === selectedPartyId);

  const linkToPrototypeCustomer = (receipt: ReceiptData) => {
    if (isPrototypeCustomer) addPrototypeReceipt({ ...receipt, customerId: selectedPartyId });
  };

  const categories = useMemo(() => {
    const cats = new Set(products.filter(p => p.stock > 0).map(p => p.category));
    return ["all", ...Array.from(cats)];
  }, [products]);

  const filteredProducts = products.filter(
    (p) =>
      p.stock > 0 &&
      (categoryFilter === "all" || p.category === categoryFilter) &&
      (p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.sku.toLowerCase().includes(search.toLowerCase()) ||
        (p.barcode && p.barcode.includes(search)))
  );

  const addToCart = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    if (product.isActive === false) {
      toast.error("This product is inactive.");
      return;
    }

    setCart((prev) => {
      const existing = prev.find((item) => item.productId === productId);
      if (existing) {
        if (existing.quantity >= product.stock) {
          toast.error("Not enough stock");
          return prev;
        }
        return prev.map((item) =>
          item.productId === productId
            ? {
                ...item,
                quantity: item.quantity + 1,
                total: (item.quantity + 1) * item.price - item.discount,
              }
            : item
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          quantity: 1,
          unit: product.unit,
          price: product.sellingPrice,
          discount: 0,
          gstRate: product.gstRate,
          total: product.sellingPrice,
          maxStock: product.stock,
          sku: product.sku,
        },
      ];
    });
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;
          if (newQty > item.maxStock) {
            toast.error("Not enough stock");
            return item;
          }
          return { ...item, quantity: newQty, total: newQty * item.price - item.discount };
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const updateItemDiscount = (productId: string, disc: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, discount: disc, total: item.quantity * item.price - disc }
          : item
      )
    );
  };

  const totals = calculateGst(cart, discount, gstChoice);

  const buildReceiptFromCart = (
    invoiceNumber: string,
    customerName: string,
    customerGstin: string | undefined
  ): ReceiptData => ({
    storeName: tenantName || "My Store",
    invoiceNumber,
    dateISO: new Date().toISOString(),
    customerName,
    customerGstin,
    paymentMode,
    items: cart.map((item) => ({
      name: item.productName,
      sku: item.sku,
      quantity: item.quantity,
      unit: item.unit,
      price: item.price,
      discount: item.discount,
      gstRate: rateFor(item.gstRate),
      total: item.total,
    })),
    subtotal: totals.subtotal,
    totalDiscount: totals.totalDiscount,
    taxableAmount: totals.taxableAmount,
    cgst: totals.cgst,
    sgst: totals.sgst,
    igst: totals.igst,
    totalGst: totals.totalGst,
    grandTotal: totals.grandTotal,
    amountPaid: totals.grandTotal,
  });

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast.error("Cart is empty");
      return;
    }

    const party = customers.find((c) => c.id === selectedPartyId);
    const customerName = party ? party.name : "Walk-in Customer";

    if (USE_SUPABASE) {
      const registerProductIds = new Set(
        supabaseProducts
          ?.filter((product) => product.tenant_id === tenantId && product.is_active !== false)
          .map((product) => product.id)
      );
      if (cart.some((item) => !registerProductIds.has(item.productId))) {
        toast.error("Some products in this cart cannot be sold at this register.");
        return;
      }

      // Use Supabase
      try {
        const tx = await createTransaction.mutateAsync({
          tenant_id: tenantId,
          cashier_id: membershipId,
          customer_id: selectedPartyId === "walk-in" || isPrototypeCustomer ? undefined : selectedPartyId,
          customer_name: customerName,
          payment_mode: paymentMode,
          items: cart.map((item) => ({
            product_id: item.productId,
            product_name: item.productName,
            product_sku: item.sku,
            quantity: item.quantity,
            unit: item.unit,
            unit_price: item.price,
            discount: item.discount,
            gst_rate: rateFor(item.gstRate),
            total: item.total,
          })),
          subtotal: totals.subtotal,
          total_discount: totals.totalDiscount,
          taxable_amount: totals.taxableAmount,
          cgst: totals.cgst,
          sgst: totals.sgst,
          igst: totals.igst,
          total_gst: totals.totalGst,
          grand_total: totals.grandTotal,
          amount_paid: totals.grandTotal,
        });

        const receipt = buildReceiptFromCart(tx.transaction_number, customerName, party?.gstin);
        linkToPrototypeCustomer(receipt);
        setLastSale(receipt);
        setCart([]);
        setDiscount(0);
        setSelectedPartyId("walk-in");
        setCategoryFilter("all");
        setSearch("");
      } catch (error) {
        console.error("Checkout error:", error);
      }
    } else {
      // Use Zustand fallback
      const newInvoice = addInvoice({
        type: "sale",
        partyId: selectedPartyId === "walk-in" ? "walk-in" : selectedPartyId,
        partyName: customerName,
        partyGstin: party?.gstin,
        items: cart.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unit: item.unit,
          price: item.price,
          discount: item.discount,
          gstRate: rateFor(item.gstRate),
          total: item.total,
        })),
        subtotal: totals.subtotal,
        totalDiscount: totals.totalDiscount,
        taxableAmount: totals.taxableAmount,
        cgst: totals.cgst,
        sgst: totals.sgst,
        igst: totals.igst,
        totalGst: totals.totalGst,
        grandTotal: totals.grandTotal,
        amountPaid: totals.grandTotal,
        paymentMode,
        status: "paid",
        date: new Date().toISOString(),
        invoiceDate: new Date().toISOString(),
      });

      toast.success(`Sale of ${formatCurrency(totals.grandTotal)} completed!`);
      const receipt = buildReceiptFromCart(newInvoice.invoiceNumber, customerName, party?.gstin);
      linkToPrototypeCustomer(receipt);
      setLastSale(receipt);
      setCart([]);
      setDiscount(0);
      setSelectedPartyId("walk-in");
      setCategoryFilter("all");
      setSearch("");
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    }
  };

  const printLastSale = () => {
    if (!lastSale) return;
    if (!printReceipt(lastSale)) {
      toast.error("Couldn't open the print window. Please allow pop-ups for this site.");
    }
  };

  const downloadLastSale = async () => {
    if (!lastSale) return;
    try {
      await downloadReceiptPdf(lastSale);
      toast.success("Receipt downloaded (PDF).");
    } catch (e) {
      toast.error(`Could not generate PDF: ${(e as Error).message}`);
    }
  };

  const clearCart = () => {
    setCart([]);
    setDiscount(0);
  };

  return (
    <div className="flex h-screen flex-col">
      {/* Header Bar */}
      <div className="flex items-center justify-between border-b border-border px-6 py-3">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <ShoppingCart className="h-4 w-4 text-primary" />
            </div>
            <h1 className="text-lg font-semibold">Billing Center</h1>
          </div>
          <Separator orientation="vertical" className="h-6" />
          <Badge variant="secondary" className="gap-1">
            <div className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push("/pos/bill-upload")}
            className="gap-2"
          >
            <Camera className="h-4 w-4" />
            Bill Upload
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push("/pos/customers")}
            className="gap-2"
          >
            <Users className="h-4 w-4" />
            Customers
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push("/pos/history")}
            className="gap-2"
          >
            <History className="h-4 w-4" />
            Receipts
          </Button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Product Grid */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b border-border px-6 py-4 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Scan barcode or search products..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-10 pl-9 pr-9"
                autoFocus
              />
              {search && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7"
                  onClick={() => setSearch("")}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            <div className="flex gap-2 overflow-x-auto scrollbar-hide">
              {categories.map((cat) => (
                <Button
                  key={cat}
                  variant={categoryFilter === cat ? "default" : "outline"}
                  size="sm"
                  onClick={() => setCategoryFilter(cat)}
                  className="shrink-0"
                >
                  {cat === "all" ? "All Products" : cat}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-auto p-6">
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {filteredProducts.map((product) => (
                <button
                  key={product.id}
                  onClick={() => addToCart(product.id)}
                  className="group relative flex flex-col rounded-lg border border-border bg-card p-3 text-left transition-all hover:border-primary hover:shadow-sm active:scale-[0.98]"
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <Badge variant="outline" className="text-[10px] font-normal shrink-0">
                      {product.category.split(" ")[0]}
                    </Badge>
                    <Badge 
                      variant={product.stock < 10 ? "destructive" : "secondary"} 
                      className="text-[10px] shrink-0"
                    >
                      {product.stock}
                    </Badge>
                  </div>
                  <ProductThumbnail url={product.imageUrl} className="mb-2 aspect-[4/3] w-full" />
                  <p className="text-sm font-medium leading-tight line-clamp-2 mb-1">{product.name}</p>
                  {product.brand && (
                    <p className="text-xs text-muted-foreground truncate">{product.brand}</p>
                  )}
                  <div className="mt-auto pt-2">
                    <p className="text-base font-semibold">
                      {formatCurrency(product.sellingPrice)}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      GST {rateFor(product.gstRate)}%
                    </p>
                  </div>
                  <div className="absolute inset-0 rounded-lg border-2 border-primary opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
                </button>
              ))}
            </div>
            {filteredProducts.some((product) => product.imageUrl) && (
              <a
                href="/pos/grocery-photo-credits.html"
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-block text-xs text-muted-foreground underline"
              >
                Photo credits
              </a>
            )}
            {filteredProducts.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                <ShoppingCart className="h-10 w-10 mb-3 opacity-30" />
                <p className="text-sm font-medium">No products found</p>
                <p className="text-xs mt-1">Try adjusting your search or filter</p>
              </div>
            )}
          </div>
        </div>

        {/* Cart Panel */}
        <div className="flex w-full flex-col border-l border-border lg:w-[420px]">
          <div className="border-b border-border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">Current Bill</h2>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs">{cart.length}</Badge>
                {cart.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearCart}
                    className="h-7 gap-1 text-xs text-destructive hover:text-destructive"
                  >
                    <X className="h-3 w-3" />
                    Clear
                  </Button>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <CustomerPicker customers={customers} value={selectedPartyId} onChange={setSelectedPartyId} />
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0"
                title="Add new customer"
                aria-label="Add new customer"
                onClick={() => setAddCustomerOpen(true)}
              >
                <UserPlus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Cart Items */}
          <div className="flex-1 overflow-auto p-4">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="rounded-full bg-muted p-4 mb-3">
                  <ShoppingCart className="h-8 w-8 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium">Cart is empty</p>
                <p className="text-xs text-muted-foreground mt-1">Select products to start billing</p>
              </div>
            ) : (
              <div className="space-y-2">
                {cart.map((item, idx) => (
                  <Card key={item.productId} className="p-3">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded bg-muted text-[10px] font-medium shrink-0">
                            {idx + 1}
                          </span>
                          <p className="text-sm font-medium leading-tight truncate">
                            {item.productName}
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 ml-7">
                          {formatCurrency(item.price)} × {item.quantity} = {formatCurrency(item.quantity * item.price)}
                        </p>
                        {item.discount > 0 && (
                          <p className="text-xs text-emerald-600 ml-7">
                            Discount: -{formatCurrency(item.discount)}
                          </p>
                        )}
                      </div>
                      <p className="text-sm font-semibold whitespace-nowrap">
                        {formatCurrency(item.total)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center rounded-md border border-border">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 rounded-r-none"
                          onClick={() => updateQuantity(item.productId, -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <div className="flex h-7 w-10 items-center justify-center border-x border-border">
                          <span className="text-sm font-medium">{item.quantity}</span>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 rounded-l-none"
                          onClick={() => updateQuantity(item.productId, 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          placeholder="₹ Disc"
                          className="h-7 w-20 text-xs"
                          value={item.discount || ""}
                          onChange={(e) =>
                            updateItemDiscount(item.productId, Number(e.target.value) || 0)
                          }
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => removeFromCart(item.productId)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>

          {/* Totals & Checkout */}
          {cart.length > 0 && (
            <div className="border-t border-border p-4 space-y-4">
              {/* Extra Discount */}
              <div className="flex items-center justify-between text-sm">
                <label htmlFor="extra-discount" className="text-muted-foreground">Extra Discount</label>
                <Input
                  id="extra-discount"
                  type="number"
                  className="h-8 w-24 text-xs text-right"
                  value={discount || ""}
                  onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                  placeholder="₹0"
                />
              </div>
              <Separator />
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span>{formatCurrency(totals.subtotal)}</span>
                </div>
                {totals.totalDiscount > 0 && (
                  <div className="flex justify-between text-emerald-600">
                    <span>Discount</span>
                    <span>-{formatCurrency(totals.totalDiscount)}</span>
                  </div>
                )}
                {(gstChoice.supply === "intra"
                  ? [
                      ["CGST", totals.cgst],
                      ["SGST", totals.sgst],
                    ]
                  : [["IGST", totals.igst]]
                ).map(([label, amount]) => (
                  <div key={label} className="flex justify-between text-muted-foreground">
                    <span>
                      {label}
                      {gstChoice.rate !== undefined &&
                        ` ${gstChoice.supply === "intra" ? gstChoice.rate / 2 : gstChoice.rate}%`}
                    </span>
                    <span>+{formatCurrency(Number(amount))}</span>
                  </div>
                ))}
                <Separator className="my-2" />
                <div className="flex justify-between text-lg font-semibold">
                  <span>Total</span>
                  <span>{formatCurrency(totals.grandTotal)}</span>
                </div>
              </div>

              {/* Payment Mode */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">Payment Method</label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { mode: "cash" as const, icon: Banknote, label: "Cash" },
                    { mode: "upi" as const, icon: Smartphone, label: "UPI" },
                    { mode: "card" as const, icon: CreditCard, label: "Card" },
                    { mode: "bank_transfer" as const, icon: Building2, label: "Bank" },
                  ].map(({ mode, icon: Icon, label }) => (
                    <Button
                      key={mode}
                      variant={paymentMode === mode ? "default" : "outline"}
                      className="flex-col gap-1.5 h-auto py-2.5"
                      onClick={() => setPaymentMode(mode)}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="text-xs">{label}</span>
                    </Button>
                  ))}
                </div>
              </div>

              <Button 
                className="w-full h-11 text-base font-semibold gap-2" 
                onClick={handleCheckout}
              >
                <Receipt className="h-4 w-4" />
                Charge {formatCurrency(totals.grandTotal)}
              </Button>
            </div>
          )}
        </div>
      </div>

      <CustomerFormDialog
        open={addCustomerOpen}
        onOpenChange={setAddCustomerOpen}
        onSaved={(customer) => setSelectedPartyId(customer.id)}
      />

      {/* Post-sale receipt dialog */}
      <Dialog open={!!lastSale} onOpenChange={(open) => !open && setLastSale(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Sale Completed
            </DialogTitle>
            <DialogDescription className="font-mono">{lastSale?.invoiceNumber}</DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border bg-muted/30 p-4 text-center">
            <p className="text-xs text-muted-foreground">Amount charged</p>
            <p className="text-3xl font-bold">{lastSale ? formatCurrency(lastSale.grandTotal) : ""}</p>
            <p className="mt-1 text-xs capitalize text-muted-foreground">
              {lastSale?.paymentMode.replace("_", " ")} · {lastSale?.items.length} item(s)
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="gap-2" onClick={printLastSale}>
              <Printer className="h-4 w-4" />
              Print
            </Button>
            <Button variant="outline" className="gap-2" onClick={() => void downloadLastSale()}>
              <Download className="h-4 w-4" />
              Download
            </Button>
          </div>
          <Button className="w-full" onClick={() => setLastSale(null)}>
            New Sale
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
