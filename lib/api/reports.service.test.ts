import { afterEach, describe, expect, it, vi } from "vitest";
import { INVOICE_TYPE_OPTIONS } from "@/lib/constants/invoice-types";
import { reportsService } from "./reports.service";

const payload = { sessionId: "test-session" };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("reportsService.searchInvoiceTypes", () => {
  it.each(["", "Not Found"])("uses the built-in types without logging a 404 error (body %j)", async (body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 404 })));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(reportsService.searchInvoiceTypes(payload)).resolves.toEqual(INVOICE_TYPE_OPTIONS);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("uses the built-in types when the response has no content", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));

    await expect(reportsService.searchInvoiceTypes(payload)).resolves.toEqual(INVOICE_TYPE_OPTIONS);
  });

  it("merges server-provided invoice types with the built-in types", async () => {
    const list = [
      { invTypeId: 1, typeName: " Custom Sales Invoice " },
      { invTypeId: 99, typeName: "Custom Invoice" },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ list })));

    await expect(reportsService.searchInvoiceTypes(payload)).resolves.toEqual([
      { invTypeId: 1, typeName: "Custom Sales Invoice" },
      ...INVOICE_TYPE_OPTIONS.slice(1),
      { invTypeId: 99, typeName: "Custom Invoice" },
    ]);
  });

  it("still logs and rejects unexpected HTTP errors", async () => {
    const body = "Server unavailable";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 500 })));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(reportsService.searchInvoiceTypes(payload)).rejects.toMatchObject({
      name: "ApiError",
      status: 500,
      data: body,
    });
    expect(consoleError).toHaveBeenCalledWith(
      "API Error Response:",
      expect.objectContaining({ status: 500, data: body }),
    );
  });
});
