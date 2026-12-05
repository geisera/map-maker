// The Prodigi dashboard page for an order. The API's ID is "ord_" plus the number the dashboard uses
// (https://dashboard.prodigi.com/orders/14933815/detail). Test-mode orders are only in Prodigi's
// sandbox, which has no dashboard link here.
export function prodigiDashboardUrl(prodigiOrderId: string | null | undefined, testMode: boolean) {
  if (!prodigiOrderId || testMode) return null;
  const number = /^(?:ord_)?(\d+)$/i.exec(prodigiOrderId.trim())?.[1];
  return number ? `https://dashboard.prodigi.com/orders/${number}/detail` : null;
}
