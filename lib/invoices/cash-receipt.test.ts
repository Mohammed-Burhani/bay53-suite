import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureCashReceipt, isCashSalesInvoice } from "./cash-receipt";

vi.mock("@/lib/auth", () => ({ auth: { getSessionId: () => "test-session", getSession: () => null } }));

const invoice = { id: 701, inv_Type: 1, recBy: "Cash", date: "2026-01-20T00:00:00", bill_No: "TEST/701",
  grandTotal: 119.18, ledger_ID: 30, spCode: 3 };
const pending = [{ inV_TYPE: 1, invcode: 701, grandtotal: 119.18 }];
const confirmed = { invCode: 802, bill_No: "RV/802" };
const generatedReceipt = { billNo: "RV/801", madeFromInvoice: true, invVchType: 18,
  billDetails: [{ name: invoice.bill_No, subType: "2" }] };

let responses: Record<string, unknown>;
const fetchErp = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async (url) => {
  const endpoint = new URL(url).pathname.split("/api").at(-1)!;
  if (!Object.hasOwn(responses, endpoint)) throw new Error(`Unexpected ERP request ${endpoint}`);
  const response = responses[endpoint];
  if (response instanceof Error) throw response;
  return Response.json(response);
});

beforeEach(() => {
  responses = {
    "/Invoice/GetById": invoice,
    "/Report/LedgerRegister": { list: [] },
    "/Voucher/PendingVoucher": pending,
    "/StockPlace/GetById": { cashLedger: 11, useInCompany: true },
    "/Voucher/Create": confirmed,
  };
  fetchErp.mockClear();
  vi.stubGlobal("fetch", fetchErp);
});

afterEach(() => vi.unstubAllGlobals());

const posts = () => fetchErp.mock.calls.filter(([url]) => url.endsWith("/Voucher/Create"));

describe("cash sales receipts", () => {
  it("applies only to cash sales invoices with a positive total", () => {
    expect(isCashSalesInvoice(1, " Cash ", 119.18)).toBe(true);
    expect(isCashSalesInvoice(1, "Credit", 119.18)).toBe(false);
    expect(isCashSalesInvoice(2, "Cash", 119.18)).toBe(false);
    expect(isCashSalesInvoice(1, "Cash", 0)).toBe(false);
  });

  it("posts one balanced type-18 voucher against the full saved invoice", async () => {
    const [first, second] = await Promise.all([
      ensureCashReceipt("test-session", 701), ensureCashReceipt("test-session", 701),
    ]);

    expect(first).toEqual({ created: true, billNo: "RV/802" });
    expect(second).toEqual(first);
    expect(posts()).toHaveLength(1);
    const [, request] = posts()[0];
    expect(JSON.parse(String(request.body))).toMatchObject({
      type: 18, ledgerID: 30, spId: 3, amount: 119.18, date: "2026-01-20T00:00:00",
      ledgerDetails: [
        { ledger_ID: 30, amount: 119.18, isCredit: true, subDetails: [
          { subDetail_Type: 2, invCode: 701, name: "TEST/701", amount: 119.18, isCredit: true },
        ] },
        { ledger_ID: 11, amount: 119.18, isCredit: false, subDetails: [
          { subDetail_Type: 3, invCode: 0, amount: 119.18, isCredit: false },
        ] },
      ],
    });
  });

  it.each([generatedReceipt, { ...generatedReceipt, madeFromInvoice: false }])(
    "reuses an existing receipt allocated to the bill",
    async (existing) => {
      responses["/Report/LedgerRegister"] = { list: [existing] };
      await expect(ensureCashReceipt("test-session", 701)).resolves.toEqual({ created: false, billNo: "RV/801" });
      expect(posts()).toHaveLength(0);
    },
  );

  it("leaves an ambiguous write for reconciliation and checks for it on retry", async () => {
    responses["/Voucher/Create"] = new Error("Connection interrupted");
    await expect(ensureCashReceipt("test-session", 701)).rejects.toThrow("Connection interrupted");

    responses["/Report/LedgerRegister"] = { list: [generatedReceipt] };
    await expect(ensureCashReceipt("test-session", 701)).resolves.toMatchObject({ created: false });
    expect(posts()).toHaveLength(1);
  });

  it("stops when the ERP cannot confirm the full open balance", async () => {
    responses["/Voucher/PendingVoucher"] = [{ ...pending[0], grandtotal: 19.18 }];
    await expect(ensureCashReceipt("test-session", 701)).rejects.toThrow("full invoice amount");
    expect(posts()).toHaveLength(0);
  });

  it("requires the stock place’s cash ledger before posting", async () => {
    responses["/StockPlace/GetById"] = { cashLedger: 0 };
    await expect(ensureCashReceipt("test-session", 701)).rejects.toThrow("cash ledger configured");
    expect(posts()).toHaveLength(0);
  });
});
