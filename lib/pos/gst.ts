/** GST calculation for POS bills. */

export type GstSupply = "intra" | "inter";

export interface GstChoice {
  supply: GstSupply;
  /** Rate to charge on every item; omit to use each product's own rate. */
  rate?: number;
}

interface GstLine {
  quantity: number;
  price: number;
  discount: number;
  gstRate: number;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Intra-state bills carry CGST + SGST (half each); inter-state bills carry IGST
 * only. A bill-level discount lowers the taxable value of every line in
 * proportion, so GST is charged on what the customer actually pays.
 */
export function calculateGst(lines: GstLine[], billDiscount: number, choice: GstChoice) {
  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.price, 0);
  const itemDiscounts = lines.reduce((sum, l) => sum + l.discount, 0);
  const afterItems = subtotal - itemDiscounts;
  const extra = Math.min(Math.max(billDiscount, 0), Math.max(afterItems, 0));
  const share = afterItems > 0 ? (afterItems - extra) / afterItems : 0;

  const totalGst = round(
    lines.reduce(
      (sum, l) => sum + ((l.quantity * l.price - l.discount) * share * (choice.rate ?? l.gstRate)) / 100,
      0
    )
  );
  const taxableAmount = round(afterItems - extra);
  const intra = choice.supply === "intra";
  const cgst = intra ? round(totalGst / 2) : 0;

  return {
    subtotal,
    totalDiscount: itemDiscounts + extra,
    taxableAmount,
    cgst,
    sgst: intra ? round(totalGst - cgst) : 0,
    igst: intra ? 0 : totalGst,
    totalGst,
    grandTotal: round(taxableAmount + totalGst),
  };
}
