import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/lib/auth";
import type { AuthSession } from "@/lib/types/auth.types";
import { clearPOSSession, preparePOSSession } from "./session";

const erpSession: AuthSession = {
  user: {
    user_ID: 1,
    first_Name: "Test",
    lastname: "User",
    email_ID: "test@example.com",
    mobileNo: "",
    isEmployee: true,
    isLedger: false,
    ledger_ID: 0,
    isBlocked: false,
    description: null,
    isDeleted: false,
    departmentId: null,
    spCode: null,
    currentSessionId: "erp-session",
  },
  company: null,
  roles: [],
  rights: [],
};

const location = { href: "/pos" };
const fetchMock = vi.fn();

beforeEach(() => {
  const storage = new Map<string, string>();
  location.href = "/pos";
  vi.stubGlobal("window", { location });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubEnv("NEXT_PUBLIC_POS_SUPABASE_URL", "https://pos.example.com");
  vi.stubEnv("NEXT_PUBLIC_POS_SUPABASE_KEY", "pos-publishable-key");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  auth.setSession(erpSession);
});

afterEach(() => {
  clearPOSSession();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POS provisioning", () => {
  it.each([
    [{ message: "Missing authorization header" }, "Supabase gateway"],
    [{ error: "Invalid or expired ERP session" }, "ERP server"],
  ])("leaves ERP signed in after a POS 401 %j", async (body, detail) => {
    fetchMock.mockResolvedValueOnce(Response.json(body, { status: 401 }));

    await expect(preparePOSSession()).rejects.toThrow(new RegExp(`HTTP 401.*${detail}`));
    expect(auth.getSession()).toEqual(erpSession);
    expect(location.href).toBe("/pos");
  });

  it("retries provisioning after a failed request", async () => {
    const posSession = {
      tenantId: "tenant-id",
      tenantName: "Test tenant",
      membershipId: "member-id",
      token: "pos-token",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    fetchMock
      .mockResolvedValueOnce(new Response("Service unreachable", { status: 503 }))
      .mockResolvedValueOnce(Response.json(posSession));

    await expect(preparePOSSession()).rejects.toThrow("HTTP 503");
    await expect(preparePOSSession()).resolves.toEqual(posSession);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
