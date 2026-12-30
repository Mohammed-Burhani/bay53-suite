// Called directly by the browser. Proves the caller holds a live ERP session through the ERP
// API's /Auth/CheckSession, then provisions a short-lived POS token for that user.
// Deploy with gateway JWT verification disabled: the ERP session is the credential.

const erpApiBaseUrl = (Deno.env.get("ERP_API_BASE_URL") ?? "https://bayservices.bay53.in/backend/api").replace(/\/$/, "");
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const encoder = new TextEncoder();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: object, status = 200) => Response.json(body, {
  status,
  headers: { ...corsHeaders, "Cache-Control": "no-store" },
});
const positiveId = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const validText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
// company:<shortCode>, ledger:<ledger_ID> or user:<user_ID>; the database enforces the same pattern.
const validOrganizationKey = (value: unknown) =>
  typeof value === "string" && /^(company|ledger|user):\S{1,190}$/.test(value);
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Accept a session only when the ERP explicitly confirms it. */
async function checkErpSession(userId: number, sessionId: string): Promise<"valid" | "invalid" | "unknown"> {
  try {
    const response = await fetch(`${erpApiBaseUrl}/Auth/CheckSession`, {
      method: "POST",
      headers: { "Content-Type": "application/json", accept: "*/*", Authorization: sessionId },
      body: JSON.stringify({ id: userId, sessionId }),
      signal: AbortSignal.timeout(5000),
    });
    const text = (await response.text()).trim();
    let message: unknown = text;
    try {
      const body = JSON.parse(text) as string | { message?: unknown } | null;
      message = typeof body === "string" ? body : body?.message;
    } catch {
      // plain-text answer
    }
    const result = typeof message === "string" ? message.trim().toLowerCase() : "";
    if (result === "invalid session or session expired" || result === "invalid session id") return "invalid";
    if (response.ok && result === "session is valid") return "valid";
    console.warn("Unexpected ERP session check response", response.status);
    return "unknown";
  } catch {
    console.warn("Could not reach the ERP session check endpoint");
    return "unknown";
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (!supabaseUrl || !serviceKey) return reply({ error: "POS provisioning is unavailable" }, 503);

  const identity = await request.json().catch(() => null);
  if (!identity || !positiveId(identity.userId) || !validText(identity.sessionId, 200)
    || !validOrganizationKey(identity.organizationKey) || !validText(identity.organizationName, 200)
    || !validText(identity.userName, 200)) {
    return reply({ error: "Invalid ERP identity" }, 400);
  }

  const erpSession = await checkErpSession(identity.userId, identity.sessionId);
  if (erpSession === "invalid") return reply({ error: "Invalid or expired ERP session" }, 401);
  if (erpSession === "unknown") return reply({ error: "Could not verify the session with the ERP API" }, 503);

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))));
  try {
    const result = await fetch(`${supabaseUrl}/rest/v1/rpc/provision_erp_session`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        "Content-Profile": "pos",
      },
      body: JSON.stringify({
        organization_key: identity.organizationKey,
        organization_name: identity.organizationName,
        user_id: identity.userId,
        user_name: identity.userName,
        session_hash: tokenHash,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) {
      console.error("POS membership RPC failed", result.status, await result.text());
      return reply({ error: "POS provisioning is unavailable" }, 503);
    }
    const [membership] = await result.json();
    if (!membership) return reply({ error: "POS access is disabled for this organization or user" }, 403);
    return reply({
      tenantId: membership.tenant_id,
      tenantName: membership.tenant_name,
      membershipId: membership.membership_id,
      expiresAt: membership.expires_at,
      token,
    });
  } catch {
    return reply({ error: "POS provisioning is unavailable" }, 503);
  }
});
