import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { openStudio, personalize, resetServices, sql, uploadSketch } from "./support/helpers";
import { checkout, field, pay } from "./support/orders";

// Customer accounts in the Shopify pattern: no sign-up, an emailed one-time code, orders linked by email.

test.beforeEach(async ({ page }) => { await resetServices(page); sql("delete from public.map_sign_in_codes"); });

const unique = (name: string) => `${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function latestCode(page: Page, email: string) {
  let code = "";
  await expect.poll(async () => {
    const emails = await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as { to: string[]; subject: string }[];
    const match = emails.filter(item => item.to[0] === email && item.subject.startsWith("Your Worldbuilder Maps sign-in code")).at(-1);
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
  // All six digits sign in without pressing Sign in.
  await page.getByLabel("6-digit code").fill(await latestCode(page, email));
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}

test("saving a draft to an account keeps it on another device", async ({ page, browser }) => {
  const email = unique("saver");
  await openStudio(page);
  await uploadSketch(page);
  await page.getByRole("button", { name: "Confirm framing" }).click();
  await page.getByText("Personalize your map").click();
  await page.getByLabel("Map title (optional)").fill("Isle of Accounts");
  await expect(page.getByText("Draft saved to this browser.")).toBeVisible();
  // Save from the studio with an email address: the map is saved and a sign-in email is sent.
  await page.getByRole("button", { name: "Save your map" }).click();
  const dialog = page.getByRole("dialog", { name: "Save your map" });
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByRole("button", { name: "Save map" }).click();
  const check = page.getByRole("dialog", { name: "Check your email" });
  await expect(check).toContainText(`We sent a sign-in link to ${email}.`);
  const [confirmation] = (await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as { to: string[]; subject: string; text: string }[])
    .filter(item => item.to[0] === email);
  expect(confirmation.subject).toBe("Sign in to keep your map: Worldbuilder Maps");
  const savedCode = confirmation.text.match(/code in the studio: (\d{6})/)![1];
  expect(confirmation.text).toContain(`/account/sign-in?email=${encodeURIComponent(email)}&code=${savedCode}`);
  // Until they sign in, the browser is not signed in to the account.
  expect((await (await page.request.get("/api/account/session")).json())).toMatchObject({ signedIn: false, savedTo: email });
  await check.getByRole("button", { name: "Later" }).click();
  await expect(page.getByText(`Saved to ${email}. Check your email to sign in`)).toBeVisible();
  // The code typed in the studio signs this browser in.
  await page.getByRole("button", { name: "enter the code" }).click();
  await check.getByLabel("6-digit code").fill("000000");
  await expect(check.getByRole("alert")).toBeVisible();
  // A wrong code is not sent again by itself; the right one signs in as soon as it is complete.
  await check.getByLabel("6-digit code").fill(savedCode);
  await expect(check).toHaveCount(0);
  await expect(page.getByText(`Saved to your account (${email}).`)).toBeVisible();
  expect((await (await page.request.get("/api/account/session")).json())).toMatchObject({ signedIn: true, email });
  await expect(page.getByLabel("Map title (optional)")).toHaveValue("Isle of Accounts");
  await page.reload();
  await expect(page.getByText(`Saved to your account (${email}).`)).toBeVisible();
  const customer = sql(`select id from public.map_customers where email = '${email}'`);
  expect(sql(`select count(*) from public.map_projects where owner_user = '${customer}'`)).toBe("1");

  // Another device: sign in with the same email and open the map in the studio.
  const phone = await browser.newContext();
  const other = await phone.newPage();
  await signIn(other, email);
  await other.getByRole("region", { name: "Saved maps" }).getByRole("button", { name: "Open in studio" }).click();
  await other.waitForURL("**/create");
  await expect(other.getByLabel("Sketch to crop")).toBeVisible();
  // Back to Your maps: the map's buttons work again.
  await other.goBack();
  await other.waitForURL("**/account");
  await expect(other.getByRole("button", { name: "Open in studio" })).toBeEnabled();
  await expect(other.getByRole("button", { name: "Delete Isle of Accounts" })).toBeEnabled();
  // Drafts made while signed in are saved to the account straight away.
  await phone.close();

  // A saved map outlives the 30-day limit for anonymous drafts.
  sql(`update public.map_projects set updated_at = now() - interval '31 days' where owner_user = '${customer}'`);
  await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  expect(sql(`select count(*) from public.map_projects where owner_user = '${customer}'`)).toBe("1");

  // Another account cannot delete it.
  const stranger = await browser.newContext();
  const intruder = await stranger.newPage();
  await signIn(intruder, unique("stranger"));
  const project = sql(`select id from public.map_projects where owner_user = '${customer}'`);
  expect((await intruder.request.delete(`/api/account/maps/${project}`, { headers: { origin: new URL(intruder.url()).origin } })).status()).toBe(404);
  await stranger.close();

  // The owner (signed in from the studio) deletes it: the map, its versions and its images are gone.
  await page.goto("/account");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  page.once("dialog", dialog => { expect(dialog.message()).toContain("cannot be undone"); void dialog.accept(); });
  await page.getByRole("button", { name: "Delete Isle of Accounts" }).click();
  await expect(page.getByText('"Isle of Accounts" was deleted.')).toBeVisible();
  await expect(page.getByText("No saved maps yet.")).toBeVisible();
  expect(sql(`select count(*) from public.map_projects where id = '${project}'`)).toBe("0");
  expect(sql(`select count(*) from public.map_assets where project_id = '${project}'`)).toBe("0");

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
  // Each paid order offers its full-resolution map.
  const fullFile = orders.getByRole("link", { name: "Download full-resolution map" }).first();
  expect((await other.request.get((await fullFile.getAttribute("href"))!)).headers()["content-disposition"]).toMatch(/full-resolution\.jpg/);
  await expect(other.getByRole("region", { name: "Saved maps" }).getByRole("listitem").first()).toBeVisible();
  // A map that was ordered is removed from the account but kept with its order.
  other.once("dialog", dialog => { expect(dialog.message()).toContain("we keep it with that order"); void dialog.accept(); });
  await other.getByRole("region", { name: "Saved maps" }).getByRole("button", { name: /^Remove / }).first().click();
  await expect(other.getByText("was removed from your maps.")).toBeVisible();
  expect(sql(`select count(*) from public.map_projects where id = (select project_id from public.map_orders where id = '${row.id}')`)).toBe("1");
  expect(sql(`select owner_user is null from public.map_projects where id = (select project_id from public.map_orders where id = '${row.id}')`)).toBe("t");
  await expect(orders.getByRole("link", { name: row.merchant_reference })).toBeVisible();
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

test("moving between the studio and Your maps with Back keeps the studio working", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const email = unique("travel");
  // Titles unique to this run: the e2e database keeps maps from earlier runs.
  const phoneMap = `Phone map ${email}`, laptopMap = `Laptop map ${email}`;
  // A map saved from a phone.
  const phone = await browser.newContext();
  const other = await phone.newPage();
  await openStudio(other);
  await uploadSketch(other);
  await personalize(other);
  await other.getByLabel("Map title (optional)").fill(phoneMap);
  await expect.poll(() => sql(`select count(*) from public.map_projects where settings->'personalization'->>'title' = '${phoneMap}'`)).toBe("1");
  const customer = sql(`select public.ensure_map_customer('${email}')`);
  sql(`update public.map_projects set owner_user = '${customer}' where settings->'personalization'->>'title' = '${phoneMap}'`);
  await phone.close();

  // This tab has its own map open in the studio, then goes to Your maps and signs in.
  await openStudio(page);
  await uploadSketch(page);
  await personalize(page);
  await page.getByLabel("Map title (optional)").fill(laptopMap);
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  // All six digits sign in without pressing Sign in.
  await page.getByLabel("6-digit code").fill(await latestCode(page, email));

  // Open the phone's map: the studio shows it (the studio this tab had open is shown again, with its images intact).
  await page.getByRole("listitem").filter({ hasText: phoneMap }).getByRole("button", { name: "Open in studio" }).click();
  await page.waitForURL("**/create");
  await personalize(page);
  await expect(page.getByLabel("Map title (optional)")).toHaveValue(phoneMap);
  await page.goBack();
  await page.waitForURL("**/account");
  await expect(page.getByRole("listitem").filter({ hasText: laptopMap }).getByRole("button", { name: "Open in studio" })).toBeEnabled();
  await page.goBack();
  await page.waitForURL("**/create");
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();
  await expect(page.getByText("This page couldn’t load")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a signed-in customer starts a new map without a warning, and the previous map stays in Your maps", async ({ page }) => {
  const email = unique("newmap");
  await signIn(page, email);
  await openStudio(page);
  await uploadSketch(page);
  await expect(page.getByText(`Saved to your account (${email})`)).toBeVisible();
  let asked = false;
  page.on("dialog", dialog => { asked = true; void dialog.dismiss(); });
  await page.getByRole("link", { name: "New map" }).click();
  await expect(page).toHaveURL(/\/create\?new$/);
  await expect(page.getByRole("button", { name: "Upload sketch" })).toBeVisible();
  expect(asked).toBe(false);
  await page.goto("/account");
  await expect(page.getByRole("button", { name: "Open in studio" })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Start a new map" })).toHaveAttribute("href", "/create?new");
});

test("leaving the studio with an unsaved map offers to save it once; saving by email keeps later maps too", async ({ page }) => {
  const email = unique("leaver");
  await openStudio(page);
  await uploadSketch(page);
  // A link elsewhere asks first; "Not now" carries on.
  await page.getByRole("contentinfo").getByRole("link", { name: "Contact" }).click();
  const prompt = page.getByRole("dialog", { name: "Save your map before you go?" });
  await expect(prompt.getByText("Your map is only in this browser.")).toBeVisible();
  await expect(page).toHaveURL(/\/create$/);
  await prompt.getByRole("button", { name: "Not now" }).click();
  await expect(page).toHaveURL(/\/feedback$/);
  // Only once per map.
  await page.goto("/create");
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();
  await page.getByRole("contentinfo").getByRole("link", { name: "Contact" }).click();
  await expect(page).toHaveURL(/\/feedback$/);

  // A new map asks again, here when the pointer leaves the page; saving there keeps the visitor in the studio.
  await page.goto("/create?new");
  await uploadSketch(page);
  // (Phones have no pointer to leave the page, so there it is the link again.)
  const phone = test.info().project.name === "mobile";
  if (phone) await page.getByRole("contentinfo").getByRole("link", { name: "Contact" }).click();
  else await page.evaluate(() => document.documentElement.dispatchEvent(new MouseEvent("mouseleave", { clientY: 0, relatedTarget: null })));
  await expect(prompt.getByText("Your map is only in this browser.")).toBeVisible();
  await prompt.getByLabel("Email address").fill(email);
  await prompt.getByRole("button", { name: "Save map" }).click();
  // Then it asks them to sign in from the email; Continue carries on to the page they were leaving for.
  const check = page.getByRole("dialog", { name: "Check your email" });
  await check.getByRole("button", { name: phone ? "Continue" : "Later" }).click();
  await expect(page).toHaveURL(phone ? /\/feedback$/ : /\/create$/);
  if (phone) await page.goto("/create");
  await expect(page.getByText(`Saved to ${email}.`)).toBeVisible();
  const customer = sql(`select id from public.map_customers where email = '${email}'`);
  expect(sql(`select count(*) from public.map_projects where owner_user = '${customer}'`)).toBe("2");

  // Saved maps don't ask, and the next new map is saved to the same address without asking.
  await page.getByRole("contentinfo").getByRole("link", { name: "Contact" }).click();
  await expect(page).toHaveURL(/\/feedback$/);
  await page.goto("/create?new");
  await uploadSketch(page);
  await expect(page.getByText(`Saved to ${email}.`)).toBeVisible();
  expect(sql(`select count(*) from public.map_projects where owner_user = '${customer}'`)).toBe("3");
  let asked = false;
  page.on("dialog", dialog => { asked = true; void dialog.dismiss(); });
  await page.getByRole("link", { name: "New map" }).click();
  await expect(page).toHaveURL(/\/create\?new$/);
  expect(asked).toBe(false);
});

test("an account keeps at most five maps at once, and deleting one makes room", async ({ page }) => {
  const email = unique("limit");
  await signIn(page, email);
  const origin = new URL(page.url()).origin;
  const jpeg = readFileSync("tests/e2e/fixtures/illustration.jpg");
  const create = () => page.request.post("/api/projects", { headers: { origin }, multipart: {
    source: { name: "source.jpg", mimeType: "image/jpeg", buffer: jpeg }, title: "Limit test", style: "loremaster-ink",
    settings: JSON.stringify({ turns: 0, framing: "portrait-crop", crop: { top: 0, right: 0, bottom: 0, left: 0 }, directions: "", personalization: { title: "", subtitle: "" } }),
  } });
  for (let i = 0; i < 4; i++) expect((await create()).status()).toBe(201);
  await page.goto("/create?new");
  await uploadSketch(page);
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByText(`Saved to your account (${email})`)).toBeVisible();

  // The sixth is refused, from New map and from the API, and nothing is cleared.
  await page.getByRole("link", { name: "New map" }).click();
  await expect(page.locator("main [role=alert]").filter({ hasText: "You already have 5 maps saved to" })).toBeVisible();
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();
  const refused = await create();
  expect(refused.status()).toBe(409);
  expect((await refused.json()).code).toBe("map_limit");
  await page.goto("/account");
  await expect(page.getByText("5 of 5 maps. Delete one to start another.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start a new map" })).toHaveCount(0);

  // Deleting one makes room again.
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Delete Limit test" }).first().click();
  await expect(page.getByText("4 of 5 maps.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start a new map" })).toBeVisible();
  expect((await create()).status()).toBe(201);
});

test("the link in the sign-in email signs in after one press, and only once", async ({ page, browser }) => {
  const email = unique("linker");
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();
  let link = "";
  await expect.poll(async () => {
    const emails = await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as { to: string[]; text: string }[];
    link = emails.filter(item => item.to[0] === email).at(-1)?.text.match(/https?:\/\/\S+\/account\/sign-in\?\S+/)?.[0] ?? "";
    return link;
  }).not.toBe("");
  // Another browser (the phone the email was read on) opens the link: nothing happens until Sign in.
  const phone = await browser.newContext();
  const reader = await phone.newPage();
  await reader.goto(link);
  await expect(reader.getByText(`Sign in to Worldbuilder Maps as ${email}.`)).toBeVisible();
  expect((await (await reader.request.get("/api/account/session")).json())).toMatchObject({ signedIn: false });
  await reader.getByRole("button", { name: "Sign in" }).click();
  await reader.waitForURL("**/account");
  await expect(reader.getByText(`Signed in as ${email}`)).toBeVisible();
  // The code is used up.
  const again = await (await browser.newContext()).newPage();
  await again.goto(link);
  await again.getByRole("button", { name: "Sign in" }).click();
  await expect(again.locator("main [role=alert]")).toContainText("Get a new code");
  await phone.close();
});
