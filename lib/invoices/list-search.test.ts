import { afterEach, describe, expect, it, vi } from "vitest";
import { searchInvoiceListWithDeadline } from "./list-search";

describe("invoice list search deadline", () => {
  afterEach(() => vi.useRealTimers());

  it("aborts a stalled search and gives the list a retryable error", async () => {
    vi.useFakeTimers();
    const request = vi.fn<(signal: AbortSignal) => Promise<never>>(() => new Promise(() => {}));
    const search = searchInvoiceListWithDeadline(request);
    const failure = expect(search).rejects.toThrow("Invoice search timed out.");
    const signal = request.mock.calls[0][0];

    await vi.advanceTimersByTimeAsync(19_999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await failure;
    expect(signal.aborted).toBe(true);
  });

  it("returns results from a completed search and cancels its deadline", async () => {
    vi.useFakeTimers();
    const results = { list: [{ bill_No: "TC/2022-23/684110" }] };

    await expect(searchInvoiceListWithDeadline(async () => results)).resolves.toBe(results);
    expect(vi.getTimerCount()).toBe(0);
  });
});
