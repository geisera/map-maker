import { expect, test, type Page } from "@playwright/test";
import { resetServices, sql } from "./support/helpers";

// Finding orders by order number in the admin.

const ids = { a: "aaaaaaaa-0000-4000-8000-000000000001", b: "aaaaaaaa-0000-4000-8000-000000000002", c: "aaaaaaaa-0000-4000-8000-000000000003" };
const order = (id: string, reference: string, status: string, name: string) =>
  `('${id}', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), '${reference}', '${status}', 'USD', 4395, 'not_started', '{"name":"${name}","email":"${name.toLowerCase()}@example.com"}')`;

async function signIn(page: Page) {
  sql("delete from public.map_admin_logins");
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("e2e-admin-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await resetServices(page);
  // Bare order rows (their quote, proof and map aren't needed to list them), so foreign keys are skipped.
  sql(`set session_replication_role = replica; delete from public.map_orders where id in ('${ids.a}', '${ids.b}', '${ids.c}');
    insert into public.map_orders (id, project_id, quote_id, proof_id, merchant_reference, status, currency, total_cents, fulfilment_status, customer) values
    ${order(ids.a, "MMA-ABC123000001", "paid", "Ada")}, ${order(ids.b, "MMA-ABC123000002", "pending_payment", "Grace")}, ${order(ids.c, "MMA-FED987000003", "paid", "Mary")}`);
});
test.afterEach(() => {
  sql(`set session_replication_role = replica; delete from public.map_orders where id in ('${ids.a}', '${ids.b}', '${ids.c}')`);
  sql("delete from public.map_admin_logins");
});

test("the admin finds orders by all or part of the order number, and a full number opens the order", async ({ page }) => {
  await signIn(page);
  const search = page.getByRole("search").getByLabel("Order number");
  const find = page.getByRole("search").getByRole("button", { name: "Find" });
  const rows = page.getByRole("table").getByRole("row");

  // Part of a number, in any case and without MMA-: every match, unpaid ones too.
  await search.fill("abc123");
  await find.click();
  await expect(page.getByText("Orders matching ABC123")).toBeVisible();
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("link", { name: "MMA-ABC123000001" })).toBeVisible();
  await expect(page.getByRole("row", { name: /MMA-ABC123000002/ })).toContainText("Not paid");
  await expect(page.getByRole("link", { name: "MMA-FED987000003" })).toHaveCount(0);

  await search.fill("mma-0000ff");
  await find.click();
  await expect(page.getByText("No order number contains 0000FF.")).toBeVisible();
  await search.fill("not an order");
  await find.click();
  await expect(page.locator("main [role=alert]")).toContainText("Order numbers look like MMA-");

  await page.getByRole("button", { name: "Show all orders" }).click();
  await expect(page.getByRole("navigation", { name: "Show" })).toBeVisible();

  // A complete number goes straight to the order.
  await search.fill("mma-fed987000003");
  await find.click();
  await page.waitForURL(`**/admin/orders/${ids.c}`);
  // Back returns to the orders list and stays there.
  await page.goBack();
  await page.waitForURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe("/admin");
  await expect(page.getByRole("navigation", { name: "Show" })).toBeVisible();

  // Also after a partial search: Back from an order returns to the matches.
  await search.fill("abc123");
  await find.click();
  await expect(rows).toHaveCount(3);
  await page.getByRole("link", { name: "MMA-ABC123000001" }).click();
  await page.waitForURL(`**/admin/orders/${ids.a}`);
  await page.goBack();
  await page.waitForURL(/\/admin$/);
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe("/admin");
});

test("the admin tool bar is on every admin page and marks the one shown", async ({ page }) => {
  await signIn(page);
  const toolbar = page.getByRole("navigation", { name: "Admin" });
  for (const [path, current] of [["/admin", "Orders"], ["/admin/inbox", "Inbox"], ["/admin/customers", "Customers"],
    ["/admin/catalogue", "Print catalogue"], [`/admin/orders/${ids.a}`, "Orders"], [`/admin/orders/${ids.a}/print`, "Orders"]] as const) {
    await page.goto(path);
    await expect(toolbar).toBeVisible();
    for (const name of ["Orders", "Inbox", "Customers", "Print catalogue", "Sample packing slip"])
      await expect(toolbar.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
    await expect(toolbar.getByRole("link", { name: new RegExp(`^${current}`) })).toHaveAttribute("aria-current", "page");
    await expect(toolbar.locator("[aria-current=page]")).toHaveCount(1);
  }
  await expect(toolbar.getByRole("link", { name: "Sample packing slip" })).toHaveAttribute("target", "_blank");
  await toolbar.getByRole("link", { name: "Customers" }).click();
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await toolbar.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Admin password")).toBeVisible();
  await expect(toolbar).toHaveCount(0);
});

test("unpaid and test-mode orders can be deleted from the table; real sales can't", async ({ page }) => {
  // MMA-ABC123000001 is paid live, …0002 unpaid, MMA-FED987000003 paid in test mode.
  sql(`update public.map_orders set stripe_session_id = 'cs_live_real' where id = '${ids.a}';
    update public.map_orders set stripe_session_id = 'cs_test_e2e' where id = '${ids.c}';
    insert into public.map_order_events (order_id, kind, detail) values ('${ids.c}', 'paid', '{}')`);
  await signIn(page);
  const search = page.getByRole("search").getByLabel("Order number");
  await search.fill("ABC123");
  await page.getByRole("search").getByRole("button", { name: "Find" }).click();
  await expect(page.getByRole("button", { name: "Delete MMA-ABC123000002" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete MMA-ABC123000001" })).toHaveCount(0);

  page.once("dialog", dialog => { expect(dialog.message()).toContain("Delete unpaid order MMA-ABC123000002?"); void dialog.dismiss(); });
  await page.getByRole("button", { name: "Delete MMA-ABC123000002" }).click();
  expect(sql(`select count(*) from public.map_orders where id = '${ids.b}'`)).toBe("1");
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Delete MMA-ABC123000002" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deleted MMA-ABC123000002." })).toBeVisible();
  await expect(page.getByRole("link", { name: "MMA-ABC123000002" })).toHaveCount(0);
  expect(sql(`select count(*) from public.map_orders where id = '${ids.b}'`)).toBe("0");

  await search.fill("FED987");
  await page.getByRole("search").getByRole("button", { name: "Find" }).click();
  page.once("dialog", dialog => { expect(dialog.message()).toContain("Delete test-mode order MMA-FED987000003?"); void dialog.accept(); });
  await page.getByRole("button", { name: "Delete MMA-FED987000003" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deleted MMA-FED987000003." })).toBeVisible();
  expect(sql(`select count(*) from public.map_order_events where order_id = '${ids.c}'`)).toBe("0");

  // The server refuses a real sale even if asked directly.
  const refused = await page.request.delete(`/api/admin/orders/${ids.a}`, { headers: { origin: new URL(page.url()).origin } });
  expect(refused.status()).toBe(409);
  expect(sql(`select count(*) from public.map_orders where id = '${ids.a}'`)).toBe("1");
});

test("orders sort by date placed, newest or oldest first", async ({ page }) => {
  sql(`update public.map_orders set created_at = now() - interval '3 days' where id = '${ids.a}';
    update public.map_orders set created_at = now() - interval '2 days' where id = '${ids.b}';
    update public.map_orders set created_at = now() - interval '1 day' where id = '${ids.c}'`);
  await signIn(page);
  await page.getByRole("search").getByLabel("Order number").fill("000");
  await page.getByRole("search").getByRole("button", { name: "Find" }).click();
  const references = () => page.getByRole("table").getByRole("link").allTextContents();
  const ours = (list: string[]) => list.filter(reference => ["MMA-ABC123000001", "MMA-ABC123000002", "MMA-FED987000003"].includes(reference));
  await expect.poll(async () => ours(await references())).toEqual(["MMA-FED987000003", "MMA-ABC123000002", "MMA-ABC123000001"]);
  const placed = page.getByRole("columnheader", { name: /Placed/ });
  await expect(placed).toHaveAttribute("aria-sort", "descending");

  await placed.getByRole("button").click();
  await expect(placed).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(async () => ours(await references())).toEqual(["MMA-ABC123000001", "MMA-ABC123000002", "MMA-FED987000003"]);
  // The order stays when the list changes.
  await page.getByRole("button", { name: "Show all orders" }).click();
  await page.getByRole("navigation", { name: "Show" }).getByRole("button", { name: "All paid" }).click();
  await expect(page.getByRole("columnheader", { name: /Placed/ })).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(async () => ours(await references())).toEqual(["MMA-ABC123000001", "MMA-FED987000003"]);
});

test("a date range on the date paid narrows the list, totals it and exports it", async ({ page }) => {
  // …0001 paid 40 days ago, …0003 paid yesterday (test mode), …0002 never paid. Quotes give the costs.
  sql(`set session_replication_role = replica;
    update public.map_orders set paid_at = now() - interval '40 days', created_at = now() - interval '40 days', tax_cents = 264, refunded_cents = 0 where id = '${ids.a}';
    update public.map_orders set paid_at = now() - interval '1 day', created_at = now() - interval '1 day', tax_cents = 100, refunded_cents = 500,
      stripe_session_id = 'cs_test_e2e' where id = '${ids.c}'`);
  await signIn(page);
  await page.getByRole("search").getByLabel("Order number").fill("0000"); // The three fixtures; random order numbers from other tests rarely contain it.
  await page.getByRole("search").getByRole("button", { name: "Find" }).click();
  const totals = page.getByRole("region", { name: "Totals" });
  const stat = (label: string) => totals.getByRole("definition").filter({ has: page.locator(`xpath=preceding-sibling::dt[normalize-space()="${label}"]`) });
  await expect(totals).toContainText("All time");
  await expect(stat("Orders")).toHaveText("2 paid · 1 unpaid");
  // The table scrolls inside its box on a phone; the page itself doesn't scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(stat("Sales (excl. tax)")).toHaveText("$87.90");

  await page.getByLabel("Paid").selectOption("last7");
  await expect(page.getByRole("link", { name: "MMA-FED987000003" })).toBeVisible();
  await expect(page.getByRole("link", { name: "MMA-ABC123000001" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "MMA-ABC123000002" })).toHaveCount(0);
  await expect(stat("Orders")).toHaveText("1");
  await expect(stat("Sales (excl. tax)")).toHaveText("$43.95");
  await expect(stat("Sales tax")).toHaveText("$1.00");
  await expect(stat("Refunds")).toHaveText("$5.00");
  await expect(totals).toContainText("Paid ");

  // A custom range around the older order only.
  await page.getByLabel("Paid").selectOption("custom");
  const day = (daysAgo: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() - daysAgo * 86400000));
  await page.getByLabel("From", { exact: true }).fill(day(45));
  await page.getByLabel("To", { exact: true }).fill(day(35));
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: "MMA-ABC123000001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "MMA-FED987000003" })).toHaveCount(0);
  await expect(totals).toContainText(`Paid ${day(45)} to ${day(35)}`);

  // The export is the same orders, as CSV.
  const href = await totals.getByRole("link", { name: "Export CSV" }).getAttribute("href");
  const response = await page.request.get(href!);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["content-disposition"]).toContain(`worldbuilder-orders-${day(45)}-to-${day(35)}.csv`);
  const lines = (await response.text()).trim().split("\r\n");
  expect(lines[0]).toContain("Order,Placed (ET),Paid (ET)");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatch(/^MMA-ABC123000001,/);

  // The filters still work inside the range.
  await page.getByRole("button", { name: "Show all orders" }).click();
  await page.getByRole("navigation", { name: "Show" }).getByRole("button", { name: "All paid" }).click();
  await expect(page.getByRole("link", { name: "MMA-ABC123000001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "MMA-FED987000003" })).toHaveCount(0);
});
