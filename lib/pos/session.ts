import { auth } from "@/lib/auth";
import type { AuthSession } from "@/lib/types/auth.types";

interface POSSession {
  tenantId: string;
  tenantName: string;
  membershipId: string;
  token: string;
  expiresAt: string;
}

const provisionErrors = new Map([
  ["Invalid ERP identity", "POS could not use the account details from ERP."],
  ["Invalid or expired ERP session", "POS could not verify your session with the ERP server."],
  ["POS access is disabled for this organization or user", "POS access is disabled for this organization or user."],
  ["Could not verify the session with the ERP API", "POS could not verify your session with the ERP server. Try again shortly."],
  ["Missing authorization header", "The POS service rejected the request at the Supabase gateway."],
  ["Invalid JWT", "The POS service rejected the request at the Supabase gateway."],
  ["Requested function was not found", "The POS provisioning function is unavailable on this Supabase project."],
]);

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
    }).catch((error: unknown) => {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new Error("POS provisioning timed out. Try again shortly.");
      }
      throw new Error("Could not reach the POS provisioning service. Try again shortly.");
    }).then(async (response) => {
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = provisionErrors.get(data?.error ?? data?.message) ?? "Try again shortly.";
        throw new Error(`POS provisioning failed (HTTP ${response.status}). ${detail}`);
      }
      entry.expiresAt = Date.parse(data?.expiresAt) - 15_000;
      if (!data?.tenantId || !data.token || !(entry.expiresAt > Date.now())) {
        throw new Error("The POS service returned an invalid session. Try again shortly.");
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
