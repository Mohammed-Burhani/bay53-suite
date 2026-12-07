import { auth } from "@/lib/auth";
import type { AuthSession } from "@/lib/types/auth.types";

interface POSSession {
  tenantId: string;
  tenantName: string;
  membershipId: string;
  token: string;
  expiresAt: string;
}

let current: {
  erpSessionId: string;
  request: Promise<POSSession>;
  expiresAt: number;
} | undefined;

/**
 * The ERP login carries no numeric organization id (company.id is null), so tenants are keyed by
 * the most specific identity it does have. The prefix keeps the three id spaces from colliding.
 */
function erpOrganization(company: AuthSession["company"], user: AuthSession["user"], userName: string) {
  const shortCode = company?.shortCode?.trim().toLowerCase();
  if (shortCode && company?.compName) return { key: `company:${shortCode.replace(/\s+/g, "-")}`, name: company.compName };
  if (user.ledger_ID > 0) return { key: `ledger:${user.ledger_ID}`, name: userName };
  // No company or ledger: the user gets a private tenant that only they can see.
  return { key: `user:${user.user_ID}`, name: userName };
}

export function clearPOSSession() {
  current = undefined;
}

export async function preparePOSSession(session: AuthSession | null = auth.getSession()): Promise<POSSession> {
  const user = session?.user;
  const erpSessionId = user?.currentSessionId;
  if (!user || !erpSessionId) throw new Error("Sign in again to enable POS access");

  if (current?.erpSessionId === erpSessionId && Date.now() < current.expiresAt) {
    return current.request;
  }

  const posUrl = process.env.NEXT_PUBLIC_POS_SUPABASE_URL;
  const posKey = process.env.NEXT_PUBLIC_POS_SUPABASE_KEY;
  if (!posUrl || !posKey) throw new Error("POS Supabase credentials not configured");
  const userName = `${user.first_Name} ${user.lastname}`.trim() || user.email_ID || `User ${user.user_ID}`;
  const organization = erpOrganization(session?.company ?? null, user, userName);

  const entry = {
    erpSessionId,
    expiresAt: Infinity,
    // The edge function re-checks the ERP session itself; the organization comes from the login.
    request: fetch(`${posUrl.replace(/\/$/, "")}/functions/v1/pos-provision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: posKey },
      body: JSON.stringify({
        userId: user.user_ID,
        sessionId: erpSessionId,
        organizationKey: organization.key,
        organizationName: organization.name,
        userName,
      }),
      signal: AbortSignal.timeout(15000),
    }).then(async (response) => {
      if (response.status === 401) {
        // Same handling as the ERP API client: an expired ERP session ends the login.
        auth.clearSession();
        if (typeof window !== "undefined") window.location.href = "/login";
        throw new Error("Your ERP session has expired. Sign in again to open POS.");
      }
      if (response.status === 403) throw new Error("POS access is disabled for this organization or user.");
      if (!response.ok) throw new Error("POS provisioning is unavailable. Try again shortly.");
      const data = await response.json();
      entry.expiresAt = Date.parse(data.expiresAt) - 15_000;
      if (!data.tenantId || !data.token || !(entry.expiresAt > Date.now())) {
        throw new Error("Could not establish a POS session");
      }
      return data as POSSession;
    }).catch((error: unknown) => {
      if (current === entry) clearPOSSession();
      throw error;
    }),
  };
  current = entry;
  return entry.request;
}
