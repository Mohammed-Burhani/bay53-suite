import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
const edgeEnv: Record<string, string> = {
  ERP_API_BASE_URL: "https://erp.example.com/api",
  SUPABASE_URL: "https://pos.example.com",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
};
let handleRequest: (request: Request) => Promise<Response>;

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("Deno", {
    env: { get: (name: string) => edgeEnv[name] },
    serve: (handler: typeof handleRequest) => {
      handleRequest = handler;
    },
  });
  await import("@/supabase/functions/pos-provision/index");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function provision() {
  return handleRequest(new Request("https://pos.example.com/functions/v1/pos-provision", {
    method: "POST",
    body: JSON.stringify({
      userId: 1,
      sessionId: "erp-session",
      organizationKey: "user:1",
      organizationName: "Test tenant",
      userName: "Test User",
    }),
  }));
}

describe("POS Edge Function ERP verification", () => {
  it("denies a session that ERP explicitly rejects", async () => {
    fetchMock.mockResolvedValueOnce(new Response("Invalid Session or Session Expired"));

    const response = await provision();
    expect(response.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([200, 401, 403])("reports an upstream verification failure for an unexpected ERP HTTP %s", async (status) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(new Response("Unexpected ERP response", { status }));

    const response = await provision();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Could not verify the session with the ERP API" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["Session is valid", JSON.stringify("Session is valid"), JSON.stringify({ message: "Session is valid" })])(
    "provisions POS when ERP confirms the session with %s",
    async (body) => {
      fetchMock.mockResolvedValueOnce(new Response(body)).mockResolvedValueOnce(Response.json([{
        tenant_id: "tenant-id",
        tenant_name: "Test tenant",
        membership_id: "member-id",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      }]));

      const response = await provision();
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ tenantId: "tenant-id", membershipId: "member-id" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
});
