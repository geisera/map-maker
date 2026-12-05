import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { finishedMap, illustrate, openStudio, resetServices, sql, toOrder, uploadSketch } from "./support/helpers";
import { field, pay } from "./support/orders";

// Discount codes: the admin creates them (Stripe promotion codes, stand-in here), the customer types one
// in the order form, it is checked there, and Stripe takes it off the prints (never shipping) at checkout.

const order = (page: Page) => page.getByRole("region", { name: "Order a print" });

async function signIn(page: Page) {
  sql("delete from public.map_admin_logins");
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("e2e-admin-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

async function createCode(page: Page, code: string, { percent, dollars, lastDay, oneTime }: { percent?: string; dollars?: string; lastDay?: string; oneTime?: boolean }) {
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByLabel("Discount", { exact: true }).selectOption(percent ? "percent" : "amount");
  await page.getByLabel(percent ? "Percent" : "Dollars").fill(percent ?? dollars!);
  if (lastDay) await page.getByLabel("Last day (optional)").fill(lastDay);
  if (oneTime) await page.getByRole("checkbox", { name: /One-time use/ }).check();
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${code} created` })).toBeVisible();
}

test.beforeEach(async ({ page }) => { await resetServices(page); });
test.afterEach(() => { sql("delete from public.map_admin_logins"); sql("delete from public.map_discount_checks"); });

test("the admin creates codes; a valid code typed in the order form comes off the prints at checkout", async ({ page }) => {
  await signIn(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Discount codes" }).click();
  await expect(page.getByRole("heading", { name: "Discount codes" })).toBeVisible();
  await createCode(page, "save20", { percent: "20", lastDay: "2099-12-31" });
  await createCode(page, "ONCE5", { dollars: "5", oneTime: true });
  await createCode(page, "STOPPED", { percent: "50" });
  const codes = page.getByRole("table");
  await expect(codes.getByRole("row", { name: /SAVE20/ })).toContainText("20% off the prints");
  await expect(codes.getByRole("row", { name: /ONCE5/ })).toContainText("$5.00 off the prints");
  await expect(codes.getByRole("row", { name: /ONCE5/ })).toContainText("0 of 1");
  // A code that already exists is refused; one can be deactivated.
  await page.getByLabel("Code", { exact: true }).fill("SAVE20");
  await page.getByLabel("Percent").fill("10");
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "SAVE20 already exists" })).toBeVisible();
  page.once("dialog", dialog => void dialog.accept());
  await codes.getByRole("row", { name: /STOPPED/ }).getByRole("button", { name: "Deactivate" }).click();
  await expect(codes.getByRole("row", { name: /STOPPED/ })).toContainText("Deactivated");
  const stored = await (await page.request.get(`${servicesUrl}/__stripe/promotion_codes`)).json() as { code: string; expires_at: number | null; max_redemptions: number | null }[];
  expect(stored.find(item => item.code === "SAVE20")).toMatchObject({ expires_at: Date.parse("2100-01-01T04:59:59Z") / 1000, max_redemptions: null });
  expect(stored.find(item => item.code === "ONCE5")).toMatchObject({ expires_at: null, max_redemptions: 1 });

  // The customer's order: a 12 × 18 poster, Standard delivery: $25.80 + $8.99 shipping.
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

  // Codes are checked before checkout: unknown, deactivated, then a good one (typed in lower case).
  const code = order(page).getByLabel("Discount code");
  await code.fill("NOTACODE");
  await order(page).getByRole("button", { name: "Apply" }).click();
  await expect(order(page).getByRole("alert").filter({ hasText: "That discount code isn't valid" })).toBeVisible();
  await code.fill("stopped");
  await order(page).getByRole("button", { name: "Apply" }).click();
  await expect(order(page).getByRole("alert").filter({ hasText: "That discount code can't be used." })).toBeVisible();
  await code.fill("save20");
  await order(page).getByRole("button", { name: "Apply" }).click();
  await expect(order(page).getByRole("status").filter({ hasText: "SAVE20: 20% off your prints. It will be applied at checkout." })).toBeVisible();
  await expect(order(page).getByText("Discounts apply to the prints, not shipping.")).toBeVisible();

  await order(page).getByRole("button", { name: /^Continue to checkout — \$34\.79/ }).click();
  await page.waitForURL(/__stripe\/pay\//);
  const row = JSON.parse(sql("select row_to_json(o) from public.map_orders o order by created_at desc limit 1"));
  expect(row).toMatchObject({ promotion_code: "SAVE20", discount_cents: 0, total_cents: 3479 });
  // Stripe took 20% off the $25.80 print, not the $8.99 shipping: $5.16.
  const sessions = await (await page.request.get(`${servicesUrl}/__stripe/sessions`)).json() as { id: string; amount_total: number; params: Record<string, string> }[];
  const session = sessions.find(item => item.id === row.stripe_session_id)!;
  expect(session.params["discounts[0][promotion_code]"]).toMatch(/^promo_/);
  expect(session.amount_total).toBe(3479 - 516);

  // Paid: the order records the discount and the pre-tax amount paid; printing goes ahead as usual.
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");
  expect(JSON.parse(sql(`select json_build_object('total', total_cents, 'discount', discount_cents, 'tax', tax_cents) from public.map_orders where id = '${row.id}'`)))
    .toEqual({ total: 2963, discount: 516, tax: 178 });
  // Still signed in to the admin from the start of the test.
  await page.goto(`/admin/orders/${row.id}`);
  await expect(page.getByText("After $5.16 off with SAVE20")).toBeVisible();
});

test("a one-time code works once, and an expired code is refused", async ({ page }) => {
  const stripe = (path: string, form: Record<string, string>) => page.request.post(`${servicesUrl}/v1/${path}`,
    { headers: { Authorization: "Bearer sk_test_e2e" }, form });
  const coupon = await (await stripe("coupons", { amount_off: "500", currency: "usd", duration: "once" })).json();
  await stripe("promotion_codes", { "promotion[type]": "coupon", "promotion[coupon]": coupon.id, code: "ONCE5", max_redemptions: "1" });
  await stripe("promotion_codes", { "promotion[type]": "coupon", "promotion[coupon]": coupon.id, code: "OLDCODE", expires_at: String(Math.floor(Date.now() / 1000) - 60) });
  await page.goto("/create");
  const check = async (code: string) => (await page.request.post("/api/discounts/check", { data: { code }, headers: { Origin: new URL(page.url()).origin } })).json();
  expect(await check("once5")).toEqual({ valid: true, code: "ONCE5", description: "$5.00 off your prints" });
  expect(await check("OLDCODE")).toEqual({ valid: false, message: "That discount code has expired." });
  // Its one use is taken by a paid checkout elsewhere.
  const promotions = await (await page.request.get(`${servicesUrl}/__stripe/promotion_codes`)).json() as { id: string; code: string }[];
  const once = promotions.find(item => item.code === "ONCE5")!;
  await page.request.post(`${servicesUrl}/v1/checkout/sessions`, { headers: { Authorization: "Bearer sk_test_e2e", "Idempotency-Key": `used-once-${Date.now()}` },
    form: { mode: "payment", currency: "usd", "line_items[0][quantity]": "1", "line_items[0][price_data][unit_amount]": "2580",
      "shipping_options[0][shipping_rate_data][fixed_amount][amount]": "899", "discounts[0][promotion_code]": once.id } })
    .then(response => response.json()).then(session => page.request.post(`${servicesUrl}/__stripe/complete/${session.id}`, { data: {} }));
  expect(await check("ONCE5")).toEqual({ valid: false, message: "That discount code has already been used." });

  // Ten checks an hour per visitor.
  for (let i = 0; i < 7; i++) await check("NOPE");
  expect((await page.request.post("/api/discounts/check", { data: { code: "NOPE" }, headers: { Origin: new URL(page.url()).origin } })).status()).toBe(429);
});
