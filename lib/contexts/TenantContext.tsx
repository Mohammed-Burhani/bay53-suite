"use client";

import { createContext, useContext, ReactNode } from "react";

interface TenantContextValue {
  tenantId: string;
  tenantName: string;
  membershipId: string;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export function TenantProvider({ children, ...tenant }: TenantContextValue & { children: ReactNode }) {
  return (
    <TenantContext.Provider value={tenant}>
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) throw new Error("POS tenant is unavailable");
  return context;
}
