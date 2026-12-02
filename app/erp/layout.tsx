import ErpAppShell from "@/components/ErpAppShell";
import SessionChecker from "@/components/SessionChecker";
import AuthGuard from "@/components/auth/AuthGuard";
import { TabNavigationProvider } from "@/components/TabNavigationProvider";

export default function ErpLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <SessionChecker />
      <TabNavigationProvider>
        <ErpAppShell>{children}</ErpAppShell>
      </TabNavigationProvider>
    </AuthGuard>
  );
}
