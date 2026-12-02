import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { openStudio, resetServices, sql, uploadSketch } from "./support/helpers";
import { checkout, field, pay } from "./support/orders";

// Customer accounts in the Shopify pattern: no sign-up, an emailed one-time code, orders linked by email.

test.beforeEach(async ({ page }) => { await resetServices(page); sql("delete from public.map_sign_in_codes"); });

const unique = (name: string) => `${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function latestCode(page: Page, email: string) {
  let code = "";
  await expect.poll(async () => {
    const emails = await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as { to: string[]; subject: string }[];
    const match = emails.filter(item => item.to[0] === email && item.subject.startsWith("Your Map Maker sign-in code")).at(-1);
    code = match?.subject.slice(-6) ?? "";
    return code;
  }).toMatch(/^\d{6}$/);
  return code;
}

async function signIn(page: Page, email: string) {
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();
  await page.getByLabel("6-digit code").fill(await latestCode(page, email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}

test("saving a draft to an account keeps it on another device", async ({ page, browser }) => {
  const email = unique("saver");
  await openStudio(page);
  await uploadSketch(page);
  await page.getByLabel("Map title (optional)").fill("Isle of Accounts");
  await expect(page.getByText("Draft saved to this browser.")).toBeVisible();
  await page.getByRole("link", { name: "Keep this map on any device" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("6-digit code").fill(await latestCode(page, email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The map in this browser is now saved to your account.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Saved maps" }).getByRole("listitem")).toHaveCount(1);
  const customer = sql(`select id from public.map_customers where email = '${email}'`);
  expect(sql(`select count(*) from public.map_projects where owner_user = '${customer}'`)).toBe("1");

  // Another device: sign in with the same email and open the map in the studio.
  const phone = await browser.newContext();
  const other = await phone.newPage();
  await signIn(other, email);
  await other.getByRole("region", { name: "Saved maps" }).getByRole("button", { name: "Open in studio" }).click();
  await other.waitForURL("**/create");
  await expect(other.getByLabel("Map title (optional)")).toHaveValue("Isle of Accounts");
  // Drafts made while signed in are saved to the account straight away.
  await phone.close();

  // A saved map outlives the 30-day limit for anonymous drafts.
  sql(`update public.map_projects set updated_at = now() - interval '31 days' where owner_user = '${customer}'`);
  await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  expect(sql(`select count(*) from public.map_projects where owner_user = '${customer}'`)).toBe("1");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  expect((await page.request.get("/api/account")).status()).toBe(401);
});

test("orders paid with an email appear when that email signs in", async ({ page, browser }) => {
  const row = await checkout(page);
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");
  // The stand-in Stripe session pays as ada@example.com; the payment creates the account and links the map.
  await expect.poll(() => sql("select count(*) from public.map_customers where email = 'ada@example.com'")).toBe("1");
  const confirmation = (await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as { subject: string; text: string }[])
    .find(item => item.subject.includes("is confirmed"))!;
  expect(confirmation.text).toContain("/account (sign in with ada@example.com)");

  const laptop = await browser.newContext();
  const other = await laptop.newPage();
  await signIn(other, "ada@example.com");
  const orders = other.getByRole("region", { name: "Orders" });
  await expect(orders.getByRole("link", { name: row.merchant_reference })).toBeVisible();
  await expect(orders.getByText("Sent to printer").first()).toBeVisible();
  await expect(other.getByRole("region", { name: "Saved maps" }).getByRole("listitem").first()).toBeVisible();
  // The order link opens the order page on this device.
  await orders.getByRole("link", { name: row.merchant_reference }).click();
  await expect(other.getByText("Your print has been sent to our print partner.")).toBeVisible();
  await expect(other.getByRole("heading", { name: "Your order" })).toBeVisible();
  await laptop.close();
});

test("codes are single-use, expire after five wrong guesses, and requests are throttled", async ({ page }) => {
  const email = unique("guard");
  await page.goto("/account");
  const origin = new URL(page.url()).origin;
  const post = (path: string, data: unknown, headers: Record<string, string> = { origin }) => page.request.post(path, { data, headers });

  expect((await post("/api/account/code", { email }, { origin: "https://evil.example" })).status()).toBe(403);
  expect((await post("/api/account/code", { email: "not-an-email" })).status()).toBe(400);
  expect((await post("/api/account/code", { email })).status()).toBe(200);
  const code = await latestCode(page, email);
  const wrong = code === "000000" ? "111111" : "000000";
  for (let attempt = 0; attempt < 5; attempt++)
    expect((await post("/api/account/session", { email, code: wrong })).status()).toBe(401);
  // Five wrong guesses use the code up.
  expect((await post("/api/account/session", { email, code })).status()).toBe(401);

  expect((await post("/api/account/code", { email })).status()).toBe(200);
  const fresh = await latestCode(page, email).then(async first => first === code ? latestCode(page, email) : first);
  expect((await post("/api/account/session", { email, code: fresh })).status()).toBe(200);
  // Used once only.
  expect((await post("/api/account/session", { email, code: fresh })).status()).toBe(401);

  // Five codes per address per hour.
  for (let index = 0; index < 3; index++) expect((await post("/api/account/code", { email })).status()).toBe(200);
  expect((await post("/api/account/code", { email })).status()).toBe(429);
});
