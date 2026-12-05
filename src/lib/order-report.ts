import { addDays, easternMidnight, isDay } from "./eastern-dates.ts";
import { orderSearch } from "./order-search.ts";
import type { OrderQuery, OrderRecord } from "./storage.ts";

// Reads an admin order list's query: ?filter=, ?search=, ?sort=, and ?from= / ?to= (inclusive New York
// days, matched against when the order was paid).
export function readOrderQuery(params: URLSearchParams): OrderQuery | { error: string } {
  const query: OrderQuery = { sort: params.get("sort") === "asc" ? "asc" : "desc" };
  if (params.has("search")) {
    const search = orderSearch(params.get("search") ?? "");
    if (!search) return { error: "Order numbers look like MMA-1A2B3C4D5E6F. Search with all or part of one." };
    query.search = search;
  } else {
    const filter = params.get("filter");
    query.filter = filter === "active" || filter === "all" ? filter : "attention";
  }
  const from = params.get("from"), to = params.get("to");
  if ((from && !isDay(from)) || (to && !isDay(to))) return { error: "Dates look like 2026-12-31." };
  if (from && to && from > to) return { error: "The start date is after the end date." };
  if (from) query.paidFrom = easternMidnight(from);
  if (to) query.paidBefore = easternMidnight(addDays(to, 1));
  return query;
}

// Prodigi's quoted cost for an order at checkout: the prints and the shipping.
const quotedCost = (order: OrderRecord) => order.map_quotes ? order.map_quotes.copies * order.map_quotes.unit_cost_cents + order.map_quotes.shipping_cost_cents : 0;

// Money totals cover paid orders only; unpaid checkouts are counted but took no money.
export function orderTotals(orders: OrderRecord[]) {
  const paid = orders.filter(order => order.status === "paid");
  const sum = (pick: (order: OrderRecord) => number) => paid.reduce((total, order) => total + pick(order), 0);
  // total_cents is what was paid before tax: a discount code's amount is already taken off.
  const sales = sum(order => order.total_cents), tax = sum(order => order.tax_cents), refunds = sum(order => order.refunded_cents ?? 0);
  const discounts = sum(order => order.discount_cents ?? 0);
  const costs = sum(quotedCost);
  const currencies = [...new Set(paid.map(order => order.currency))];
  return {
    orders: orders.length, paid: paid.length, currency: currencies[0] ?? "USD", mixedCurrencies: currencies.length > 1,
    salesCents: sales, taxCents: tax, refundedCents: refunds, discountCents: discounts, quotedCostCents: costs, marginCents: sales - costs - refunds,
  };
}
export type OrderTotals = ReturnType<typeof orderTotals>;

const easternTime = (iso: string | null) => iso ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit",
  day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(",", "") : "";
const dollars = (cents: number) => (cents / 100).toFixed(2);
// A spreadsheet runs a cell that starts with = + - @ (or a tab or return) as a formula, so those are quoted.
const cell = (value: string | number) => {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && typeof value === "string") text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// The orders as CSV, one row each, times in New York, amounts in the order's currency.
export function ordersCsv(orders: OrderRecord[]) {
  const header = ["Order", "Placed (ET)", "Paid (ET)", "Payment", "Fulfilment", "Customer", "Email", "Product", "Size", "Copies", "Shipping",
    "Discount code", "Discount", "Sales (excl. tax)", "Sales tax", "Total charged", "Refunded", "Quoted print and shipping cost", "Estimated margin", "Currency", "Test mode"];
  const rows = orders.map(order => {
    const paid = order.status === "paid";
    const cost = quotedCost(order);
    return [order.merchant_reference, easternTime(order.created_at), easternTime(order.paid_at), order.status, order.fulfilment_status,
      order.customer?.name ?? "", order.customer?.email ?? "", order.map_proofs?.product ?? "", order.map_proofs?.size ?? "",
      order.map_quotes?.copies ?? "", order.map_quotes?.shipping_method ?? "",
      order.promotion_code ?? "", dollars(order.discount_cents ?? 0), dollars(order.total_cents), dollars(order.tax_cents), dollars(order.total_cents + order.tax_cents), dollars(order.refunded_cents ?? 0),
      dollars(cost), paid ? dollars(order.total_cents - cost - (order.refunded_cents ?? 0)) : "", order.currency,
      order.stripe_session_id?.startsWith("cs_test_") ? "yes" : "no"];
  });
  return [header, ...rows].map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
