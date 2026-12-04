// Who may download an order's full-resolution map: anyone with the order's link, once it is paid and
// not fully refunded. (The link is the same one that opens the order page.)
export function fullFileAvailable(order: { status: string; total_cents: number; tax_cents?: number | null; refunded_cents?: number | null }) {
  return order.status === "paid" && (order.refunded_cents ?? 0) < order.total_cents + (order.tax_cents ?? 0);
}

export const fullDownloadPath = (orderId: string, key: string) => `/api/orders/${orderId}/download?key=${encodeURIComponent(key)}`;
