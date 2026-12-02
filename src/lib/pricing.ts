// Integer-cent pricing shared by the quote route and tests. No floating-point money.

export function toCents(amount: unknown) {
  if (typeof amount !== "string" && typeof amount !== "number") throw new Error("Invalid amount");
  const text = String(amount).trim();
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Invalid amount ${text}`);
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

export function formatCents(cents: number, currencyCode = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currencyCode }).format(cents / 100);
}

export type Price = {
  unitCostCents: number; shippingCostCents: number; unitMarkupCents: number;
  unitPriceCents: number; shippingPriceCents: number; totalCents: number; copies: number;
};

// Retail = supplier unit cost + markup per copy; shipping passes through at cost.
export function retailPrice(itemsCostCents: number, copies: number, shippingCostCents: number, unitMarkupCents: number): Price {
  if (!Number.isInteger(copies) || copies < 1) throw new Error("Invalid copies");
  if (itemsCostCents % copies !== 0) throw new Error("Supplier item cost does not divide evenly by copies");
  const unitCostCents = itemsCostCents / copies;
  const unitPriceCents = unitCostCents + unitMarkupCents;
  return {
    unitCostCents, shippingCostCents, unitMarkupCents, unitPriceCents,
    shippingPriceCents: shippingCostCents,
    totalCents: unitPriceCents * copies + shippingCostCents,
    copies,
  };
}
