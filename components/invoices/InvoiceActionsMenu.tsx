"use client";

import { Fragment, useRef, useState } from "react";
import { Loader2, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ContextMenuItem } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const scrollableMenu = "max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] overflow-x-hidden overflow-y-auto overscroll-contain";

function InvoiceMenuItem({ item }: { item: ContextMenuItem }) {
  const Icon = item.icon;
  const isSuccess = item.variant === "success";

  return (
    <DropdownMenuItem
      disabled={item.disabled}
      onSelect={item.onClick}
      variant={item.variant === "danger" ? "destructive" : "default"}
      className={isSuccess ? "text-emerald-600 focus:text-emerald-700 dark:text-emerald-400 dark:focus:text-emerald-300" : undefined}
    >
      {Icon && <Icon className={isSuccess ? "text-current" : undefined} />}
      {item.label}
      {item.shortcut && <DropdownMenuShortcut>{item.shortcut}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  );
}

function InvoiceActionSubmenu({ item }: { item: ContextMenuItem }) {
  const [options, setOptions] = useState(item.submenu);
  const loading = useRef(false);
  const Icon = item.icon;

  const handleOpenChange = async (open: boolean) => {
    if (!open || !item.onSubmenuOpen || loading.current) return;

    loading.current = true;
    setOptions(undefined);
    try {
      setOptions(await item.onSubmenuOpen());
    } catch (error) {
      console.error(`Failed to load ${item.label} options:`, error);
      setOptions([]);
    } finally {
      loading.current = false;
    }
  };

  return (
    <DropdownMenuSub onOpenChange={handleOpenChange}>
      <DropdownMenuSubTrigger disabled={item.disabled} className="gap-2">
        {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}
        {item.label}
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          collisionPadding={8}
          className={`w-56 min-w-0 max-w-(--radix-dropdown-menu-content-available-width) wrap-anywhere ${scrollableMenu}`}
        >
          {!options ? (
            <div role="status" className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
              Loading options…
            </div>
          ) : options.length === 0 ? (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">No options available</div>
          ) : (
            options.map((option, index) => <InvoiceMenuItem key={`${option.label}-${index}`} item={option} />)
          )}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export function InvoiceActionsMenu({
  billNumber,
  items,
}: {
  billNumber: string | number;
  items: ContextMenuItem[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={`More actions for invoice ${billNumber}`}
          title="More actions"
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={8}
        className={`w-48 sm:w-56 ${scrollableMenu}`}
      >
        {items.map((item, index) => (
          <Fragment key={item.label}>
            {item.submenu || item.onSubmenuOpen ? (
              <InvoiceActionSubmenu item={item} />
            ) : (
              <InvoiceMenuItem item={item} />
            )}
            {item.divider && index < items.length - 1 && <DropdownMenuSeparator />}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
