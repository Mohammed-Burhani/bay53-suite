import PosAppShell from "@/components/PosAppShell";
import SessionChecker from "@/components/SessionChecker";
import AuthGuard from "@/components/auth/AuthGuard";
import POSAccess from "@/components/pos/POSAccess";
import { TabNavigationProvider } from "@/components/TabNavigationProvider";

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <SessionChecker />
      <TabNavigationProvider>
        <PosAppShell><POSAccess>{children}</POSAccess></PosAppShell>
      </TabNavigationProvider>
    </AuthGuard>
  );
}
