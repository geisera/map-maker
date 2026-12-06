import { expect, type Page } from "@playwright/test";
import Stripe from "stripe";
import { servicesUrl } from "./env.mjs";
import { finishedMap, illustrate, openStudio, sql, toOrder, uploadSketch } from "./helpers";

// Placing and paying test orders, shared by the fulfilment and admin suites.

const order = (page: Page) => page.getByRole("region", { name: "Order a print" });
const stripe = new Stripe("sk_test_e2e");
export type Row = Record<string, unknown> & { id: string; merchant_reference: string; stripe_session_id: string };

export async function checkout(page: Page) {
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  await toOrder(page);
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  await order(page).getByRole("radio", { name: "Fine art poster" }).check();
  await order(page).getByRole("radio", { name: "12 × 18 in" }).check();
  await order(page).getByRole("radio", { name: "Standard" }).check();
  await order(page).getByLabel("Where should we ship it? (ZIP)").fill("17101");
  await order(page).getByRole("checkbox", { name: "Looks good, print it exactly as shown." }).check();
  await order(page).getByRole("button", { name: /^Continue to checkout — \$/ }).click();
  await page.waitForURL(/__stripe\/pay\//);
  return JSON.parse(sql("select row_to_json(o) from public.map_orders o order by created_at desc limit 1")) as Row;
}

// Pays the stand-in session and delivers Stripe's signed checkout.session.completed event.
// The customer's email defaults to ada@example.com, the billing country to US.
export async function pay(page: Page, row: Row, customer: { email?: string; country?: string } = {}) {
  const session = await (await page.request.post(`${servicesUrl}/__stripe/complete/${row.stripe_session_id}`, { data: customer })).json();
  const payload = JSON.stringify({ id: `evt_${Date.now()}`, object: "event", type: "checkout.session.completed", livemode: false,
    data: { object: session } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_e2e" });
  return page.request.post("/api/webhooks/stripe", { data: payload, headers: { "stripe-signature": signature, "Content-Type": "application/json" } });
}

export const field = (id: string, column: string) => sql(`select ${column} from public.map_orders where id = '${id}'`);
export const prodigiOrders = async (page: Page) => (await (await page.request.get(`${servicesUrl}/__prodigi/orders`)).json()) as {
  request: Record<string, unknown> & { items: { sku: string; copies: number; assets: { url: string }[] }[] };
  order: { id: string; charges: { prodigiInvoiceNumber: string; totalCost: { amount: string } }[] }; asset: { status: number; bytes: number; md5Matches: boolean };
  slip: { status: number; type: string | null; base64: string } | null;
}[];
export const emails = async (page: Page) => (await (await page.request.get(`${servicesUrl}/__resend/emails`)).json()) as
  { from: string; subject: string; to: string[]; text: string; idempotencyKey: string; reply_to?: string }[];


// Signs a Stripe event for the app's webhook, as Stripe would.
export function signedEvent(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: `evt_${Date.now()}`, object: "event", type, livemode: false, data: { object } });
  return { payload, signature: stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_e2e" }) };
}
