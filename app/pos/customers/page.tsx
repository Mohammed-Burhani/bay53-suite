"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Edit, Eye, Plus, Search, Trash2, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/context-menu";
import { CustomerFormDialog } from "@/components/pos/CustomerFormDialog";
import { DeleteCustomerDialog } from "@/components/pos/DeleteCustomerDialog";
import {
  outstandingFor,
  usePOSCustomerPrototype,
  type POSCustomer,
} from "@/lib/stores/pos-customer-prototype";
import { formatCurrency } from "@/lib/store";

export default function POSCustomersPage() {
  const router = useRouter();
  const { customers, receipts, bills } = usePOSCustomerPrototype();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [duesFilter, setDuesFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<POSCustomer | null>(null);
  const [deleting, setDeleting] = useState<POSCustomer | null>(null);

  const rows = useMemo(
    () =>
      customers.map((customer) => ({
        customer,
        due: outstandingFor(bills, customer.id),
        documents:
          receipts.filter((r) => r.customerId === customer.id).length +
          bills.filter((b) => b.customerId === customer.id).length,
      })),
    [customers, receipts, bills]
  );

  const query = search.trim().toLowerCase();
  const filtered = rows.filter(({ customer: c, due }) => {
    const matchesSearch = [c.name, c.phone, c.email, c.gstin].some((v) =>
      v?.toLowerCase().includes(query)
    );
    const matchesType = typeFilter === "all" || c.customer_type === typeFilter;
    const matchesDues = duesFilter === "all" || due > 0;
    return (query === "" || matchesSearch) && matchesType && matchesDues;
  });

  const totalDue = rows.reduce((sum, r) => sum + r.due, 0);
  const withDues = rows.filter((r) => r.due > 0).length;

  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (customer: POSCustomer) => {
    setEditing(customer);
    setFormOpen(true);
  };
  const openProfile = (customer: POSCustomer) => router.push(`/pos/customers/${customer.id}`);

  const menuFor = (customer: POSCustomer): ContextMenuItem[] => [
    { label: "View Profile", icon: Eye, onClick: () => openProfile(customer) },
    { label: "Edit", icon: Edit, onClick: () => openEdit(customer) },
    { label: "Delete", icon: Trash2, variant: "danger", onClick: () => setDeleting(customer) },
  ];

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push("/pos")} aria-label="Back to POS">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">Customers</h1>

            </div>
            <p className="text-sm text-muted-foreground">
              Add customers and check the receipts and bills linked to them
            </p>
          </div>
        </div>
        <Button onClick={openAdd} className="gap-2">
          <Plus className="h-4 w-4" />
          Add Customer
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Customers</p>
          <p className="text-2xl font-bold">{customers.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">With Pending Dues</p>
          <p className="text-2xl font-bold text-amber-600">{withDues}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Outstanding</p>
          <p className="text-2xl font-bold">{formatCurrency(totalDue)}</p>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name, mobile, email or GSTIN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex gap-2">
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="retail">Retail</SelectItem>
                <SelectItem value="wholesale">Wholesale</SelectItem>
                <SelectItem value="distributor">Distributor</SelectItem>
              </SelectContent>
            </Select>
            <Select value={duesFilter} onValueChange={setDuesFilter}>
              <SelectTrigger className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Balances</SelectItem>
                <SelectItem value="due">Pending Dues</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead>City</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-center">Receipts &amp; Bills</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Users className="h-8 w-8 opacity-30" />
                    <p className="text-sm">No customers found</p>
                    <Button variant="outline" size="sm" onClick={openAdd}>
                      Add Customer
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              filtered.map(({ customer, due, documents }) => (
                <ContextMenu key={customer.id} items={menuFor(customer)}>
                  <TableRow className="cursor-pointer" onClick={() => openProfile(customer)}>
                    <TableCell>
                      <p className="font-medium">{customer.name}</p>
                      {customer.gstin && (
                        <p className="text-xs text-muted-foreground font-mono">{customer.gstin}</p>
                      )}
                    </TableCell>
                    <TableCell>{customer.phone}</TableCell>
                    <TableCell>{customer.city || "-"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">{customer.customer_type}</Badge>
                    </TableCell>
                    <TableCell className="text-center">{documents}</TableCell>
                    <TableCell className="text-right font-semibold">
                      {due > 0 ? <span className="text-amber-600">{formatCurrency(due)}</span> : "-"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div
                        className="flex items-center justify-end gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="View profile" onClick={() => openProfile(customer)}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit" onClick={() => openEdit(customer)}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          title="Delete"
                          onClick={() => setDeleting(customer)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                </ContextMenu>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <CustomerFormDialog open={formOpen} onOpenChange={setFormOpen} customer={editing} />
      <DeleteCustomerDialog
        customer={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => setDeleting(null)}
      />
    </div>
  );
}
