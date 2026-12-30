"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { TenantProvider } from "@/lib/contexts/TenantContext";
import { preparePOSSession } from "@/lib/pos/session";
import { Button } from "@/components/ui/button";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function readAccount() {
  const session = auth.getSession();
  return session?.user?.currentSessionId ? `${session.company?.id}:${session.user.user_ID}` : null;
}
const readServerAccount = () => null;

export default function POSAccess({ children }: { children: ReactNode }) {
  const account = useSyncExternalStore(subscribe, readAccount, readServerAccount);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["pos-access", account],
    queryFn: async () => {
      const { tenantId, tenantName, membershipId } = await preparePOSSession();
      return { tenantId, tenantName, membershipId };
    },
    enabled: Boolean(account),
    retry: false,
    staleTime: 60_000,
    gcTime: 0,
  });

  if (!account || error || !data) {
    return (
      <div className="space-y-4 p-6" aria-live="polite">
        <p>{!account ? "Sign in again to enable POS access." : error?.message || "Setting up POS access…"}</p>
        {!account && <Button asChild><Link href="/login">Sign in</Link></Button>}
        {error && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void refetch()} disabled={isFetching}>Retry</Button>
            <Button asChild variant="outline"><Link href="/erp/dashboard">Back to ERP</Link></Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <TenantProvider key={data.membershipId} {...data}>
      {children}
    </TenantProvider>
  );
}
