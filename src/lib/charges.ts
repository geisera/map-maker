// Prodigi's charges for an order, as the admin shows them, and the margin they leave.

export type Charge = {
  id: string; invoiceNumber: string | null; currency: string; totalCents: number; taxCents: number;
  items: { id: string; description: string; sku: string | null; shipmentId: string | null; costCents: number }[];
};

// The margin is the customer's pre-tax payment, less refunds, less what Prodigi billed. It leaves out
// Stripe's fees, and is only shown when Prodigi billed in the order's currency.
export function margin(order: { total_cents: number; tax_cents: number; refunded_cents: number; currency: string }, charges: Charge[]) {
  if (!charges.length || charges.some(charge => charge.currency.toUpperCase() !== order.currency.toUpperCase())) return null;
  const billed = charges.reduce((sum, charge) => sum + charge.totalCents, 0);
  // Refunds include sales tax; only their pre-tax share comes off what was received.
  const paid = order.total_cents + order.tax_cents;
  const refundedPreTax = paid ? Math.round(order.refunded_cents * order.total_cents / paid) : 0;
  return { billed, received: order.total_cents - refundedPreTax, margin: order.total_cents - refundedPreTax - billed };
}
