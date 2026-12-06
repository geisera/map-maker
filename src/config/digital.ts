// The digital file sold on its own (no print): the full-resolution, unmarked map as JPEG and PNG.
// It is recorded like a print order (proof, quote, order) with product "digital" and delivery "Digital",
// so payment, discounts, accounts, refunds and the admin work the same way; nothing goes to Prodigi.
export const digitalFile = {
  product: "digital", size: "original", sku: "DIGITAL", shippingMethod: "Digital",
  priceCents: 700, currency: "USD",
  label: "Digital file", description: "High-resolution digital map (JPEG + PNG)",
} as const;

export const isDigital = (product: string | null | undefined) => product === digitalFile.product;
