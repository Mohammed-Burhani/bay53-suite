import { describe, expect, it } from "vitest";
import { calculateGst } from "./gst";

const line = (price: number, gstRate: number, quantity = 1, discount = 0) => ({ price, gstRate, quantity, discount });

describe("calculateGst", () => {
  it("splits intra-state tax into CGST and SGST only", () => {
    const t = calculateGst([line(100, 5)], 0, { supply: "intra", rate: 18 });
    expect(t).toMatchObject({ cgst: 9, sgst: 9, igst: 0, totalGst: 18, grandTotal: 118 });
  });

  it("charges IGST only for inter-state", () => {
    const t = calculateGst([line(100, 5)], 0, { supply: "inter", rate: 40 });
    expect(t).toMatchObject({ cgst: 0, sgst: 0, igst: 40, grandTotal: 140 });
  });

  it("uses each product's rate when no rate is chosen", () => {
    const t = calculateGst([line(100, 5), line(100, 18)], 0, { supply: "intra" });
    expect(t.totalGst).toBe(23);
  });

  it("charges GST on the price after discounts", () => {
    const t = calculateGst([line(100, 18, 2, 20)], 80, { supply: "intra" });
    expect(t).toMatchObject({ taxableAmount: 100, totalGst: 18, totalDiscount: 100, grandTotal: 118 });
  });

  it("keeps CGST + SGST equal to the total on odd paise", () => {
    const t = calculateGst([line(0.05, 18, 11)], 0, { supply: "intra" });
    expect(t.cgst + t.sgst).toBeCloseTo(t.totalGst, 10);
  });

  it("never lets a discount push the bill below zero", () => {
    expect(calculateGst([line(50, 18)], 500, { supply: "intra" }).grandTotal).toBe(0);
  });
});
