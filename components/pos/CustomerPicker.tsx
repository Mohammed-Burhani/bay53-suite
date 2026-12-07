"use client";

import { useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface PickerCustomer {
  id: string;
  name: string;
  phone?: string;
}

interface Props {
  customers: PickerCustomer[];
  value: string;
  onChange: (id: string) => void;
}

const WALK_IN: PickerCustomer = { id: "walk-in", name: "Walk-in Customer" };

/** Customer dropdown and name / phone search in a single field. */
export function CustomerPicker({ customers, value, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const options = [WALK_IN, ...customers];
  const selected = options.find((c) => c.id === value) ?? WALK_IN;

  const text = query.trim().toLowerCase();
  // Match phone numbers regardless of spaces, dashes or brackets.
  const digits = /^[\d\s+()-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  const results = options.filter(
    (c) =>
      c.name.toLowerCase().includes(text) ||
      (digits !== "" && c.phone?.replace(/\D/g, "").includes(digits))
  );

  const show = () => {
    if (open) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((c) => c.id === value)));
    setOpen(true);
  };

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.max(0, Math.min(i + step, results.length - 1)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!open) show();
      else if (results[active]) choose(results[active].id);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        role="combobox"
        aria-expanded={open}
        aria-controls="customer-picker-list"
        aria-label="Select or search customer by name or phone number"
        autoComplete="off"
        value={open ? query : selected.name}
        placeholder="Search name or phone..."
        onClick={show}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        className="h-9 cursor-pointer pl-8 pr-8 text-sm"
      />
      <ChevronDown
        className={cn(
          "pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground transition-transform",
          open && "rotate-180"
        )}
      />
      {open && (
        <ul
          id="customer-picker-list"
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {results.length === 0 ? (
            <li className="px-2 py-3 text-center text-xs text-muted-foreground">No customer found</li>
          ) : (
            results.map((c, i) => (
              <li key={c.id} role="option" aria-selected={c.id === value}>
                <button
                  type="button"
                  tabIndex={-1}
                  ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  // Keep focus on the input so blur doesn't close the list before the click lands.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(c.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left",
                    i === active && "bg-accent text-accent-foreground"
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    {c.phone && <span className="block text-xs text-muted-foreground">{c.phone}</span>}
                  </span>
                  {c.id === value && <Check className="h-4 w-4 shrink-0" />}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
