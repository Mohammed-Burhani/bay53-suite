import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/bill-upload/route";
import { maxBillBytes } from "./bill";

const { identifyCaller } = vi.hoisted(() => ({ identifyCaller: vi.fn() }));
vi.mock("@/lib/activity-log/server", () => ({ identifyCaller }));
const send = vi.fn();

function upload(body = "%PDF-1.7", length = body.length) {
  return new Request("http://localhost/api/bill-upload", {
    method: "POST", body,
    headers: { "Content-Type": "application/pdf", "Content-Length": String(length) },
  });
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GEMINI_BILL_MODEL", "");
  vi.stubGlobal("fetch", send);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  identifyCaller.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("bill upload route", () => {
  async function uploadPages(pages: Blob[]) {
    const form = new FormData();
    for (const page of pages) form.append("page", page);
    const request = new Request("http://localhost/api/bill-upload", { method: "POST", body: form });
    request.headers.set("Content-Length", String((await request.clone().arrayBuffer()).byteLength));
    return POST(request);
  }

  it("reads ordered images and PDFs together as one invoice", async () => {
    const jpeg = new Uint8Array([255, 216, 255, 1]);
    const pdf = "%PDF-page-two";
    const text = JSON.stringify({ buyer: {}, seller: {}, lines: [{ name: "First" }, { name: "Second" }] });
    send.mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }));
    const response = await uploadPages([new Blob([jpeg], { type: "image/jpeg" }), new Blob([pdf], { type: "application/pdf" })]);
    expect((await response.json()).lines.map((line: { name: string }) => line.name)).toEqual(["First", "Second"]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1].body).contents[0].parts.slice(1)).toEqual([
      { inlineData: { mimeType: "image/jpeg", data: Buffer.from(jpeg).toString("base64") } },
      { inlineData: { mimeType: "application/pdf", data: Buffer.from(pdf).toString("base64") } },
    ]);
  });

  it("rejects the entire upload if a later page is invalid", async () => {
    const response = await uploadPages(["%PDF-good", "bad"].map((page) => new Blob([page], { type: "application/pdf" })));
    expect(response.status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("requires a verified ERP session before sending a document", async () => {
    identifyCaller.mockResolvedValue({ ok: false, status: 401, error: "Expired" });
    const request = upload();
    expect((await POST(request)).status).toBe(401);
    expect(identifyCaller).toHaveBeenCalledWith(request, true);
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects mislabeled, oversized and incomplete uploads locally", async () => {
    expect((await POST(upload("plain text"))).status).toBe(400);
    expect((await POST(upload(undefined, maxBillBytes + 1))).status).toBe(413);
    expect((await POST(upload(undefined, 500))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects truncated scans and reports rate limits", async () => {
    send.mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "MAX_TOKENS" }] }));
    expect((await POST(upload())).status).toBe(422);
    send.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await POST(upload())).status).toBe(429);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("uses Flash-Lite fallback when the default model is overloaded", async () => {
    const text = JSON.stringify({ buyer: {}, seller: {}, number: "B1", lines: [{ name: "Ink" }] });
    send.mockResolvedValueOnce(new Response(null, { status: 503 }));
    send.mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }));
    expect((await POST(upload())).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toContain("/gemini-3.1-flash-lite:generateContent");
    expect(send.mock.calls[1][0]).toContain("/gemini-3.5-flash-lite:generateContent");
    expect(send.mock.calls[1][1].body).toBe(send.mock.calls[0][1].body);
  });

  it("keeps a pinned model and gives a temporary error if both attempts fail", async () => {
    vi.stubEnv("GEMINI_BILL_MODEL", "gemini-3.1-flash-lite");
    send.mockImplementation(async () => new Response(null, { status: 503 }));
    const response = await POST(upload());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain("temporarily unavailable");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toBe(send.mock.calls[0][0]);
  });

  it("reports permission errors without retrying or exposing the upstream response", async () => {
    send.mockResolvedValueOnce(Response.json({ error: { message: "Internal provider detail" } }, { status: 403 }));
    const response = await POST(upload());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain("denied access");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("returns uncached bill fields and ignores ERP identifiers from the model", async () => {
    const text = JSON.stringify({ buyer: {}, seller: {}, number: "B1", invType: 9, deliveryAmount: "100",
      deliveryGst: "18", deliveryChargeId: 111, lines: [{ name: "Ink", item_ID: 50 }] });
    send.mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }));
    const response = await POST(upload());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bill = await response.json();
    expect(bill.number).toBe("B1");
    expect(bill.deliveryAmount).toBe("100");
    expect(bill).not.toHaveProperty("deliveryGst");
    expect(bill).not.toHaveProperty("deliveryChargeId");
    expect(bill).not.toHaveProperty("invType");
    expect(bill.lines[0]).not.toHaveProperty("item_ID");
  });
});
