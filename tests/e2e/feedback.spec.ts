import { expect, test } from "@playwright/test";
import { resetServices, sql } from "./support/helpers";
import { emails } from "./support/orders";

// The contact form the packing slip links to.

test.beforeEach(async ({ page }) => { await resetServices(page); });

test("a message is stored and forwarded to the operator, with the order number from the packing slip's link", async ({ page }) => {
  sql("delete from public.map_feedback");
  await page.goto("/");
  await page.getByRole("navigation", { name: "Help and policies" }).getByRole("link", { name: "Contact" }).click();
  await expect(page.getByRole("heading", { name: "Get in touch" })).toBeVisible();

  await page.goto("/feedback?order=mma-0123456789ab");
  await expect(page.getByLabel("Order number (optional)")).toHaveValue("MMA-0123456789AB");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("main [role=alert]")).toHaveText("Enter a valid email address so we can reply.");

  await page.getByLabel("Name (optional)").fill("Ada Lovelace");
  await page.getByLabel("Email").fill("Ada@Example.com");
  await page.getByLabel("Message").fill("The canvas looks wonderful. Could I order a second copy for my brother?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status")).toContainText("your message is on its way");

  const row = JSON.parse(sql("select row_to_json(f) from public.map_feedback f order by created_at desc limit 1"));
  expect(row).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com", order_reference: "MMA-0123456789AB", emailed: "sent" });
  const [forwarded] = await emails(page);
  // It goes into the shop inbox, from the contact-form address, so a reply from the inbox reaches Ada.
  expect(forwarded).toMatchObject({ from: "Worldbuilder Maps contact form <contact-form@example.test>", to: ["orders@example.test"],
    reply_to: "ada@example.com", subject: "Message about MMA-0123456789AB" });
  expect(forwarded.text).toContain("Could I order a second copy for my brother?");
});

test("the form refuses bad order numbers, ignores bots and limits how often one visitor can send", async ({ page }) => {
  sql("delete from public.map_feedback");
  await page.goto("/feedback");
  const post = (data: Record<string, string>) => page.request.post("/api/feedback", { data, headers: { Origin: new URL(page.url()).origin } });
  const bad = await post({ email: "a@example.com", message: "Hi", orderReference: "12345" });
  expect(bad.status()).toBe(400);
  expect((await bad.json()).error).toContain("Order numbers look like MMA-");
  expect((await post({ email: "bot@example.com", message: "Buy now", website: "https://spam.example" })).status()).toBe(200);
  expect(sql("select count(*) from public.map_feedback")).toBe("0");
  expect((await page.request.post("/api/feedback", { data: { email: "a@example.com", message: "Hi" } })).status()).toBe(403);
  for (let index = 0; index < 5; index++) expect((await post({ email: "a@example.com", message: `Message ${index}` })).status()).toBe(200);
  const limited = await post({ email: "a@example.com", message: "One more" });
  expect(limited.status()).toBe(429);
  sql("delete from public.map_feedback");
});

test("an optional topic goes with the message, and help with an order needs the order number", async ({ page }) => {
  sql("delete from public.map_feedback");
  await page.goto("/feedback");
  await page.getByLabel("Email").fill("grace@example.com");
  await page.getByLabel("Message").fill("My poster hasn't arrived yet.");
  const order = page.getByRole("textbox", { name: /^Order number/ });
  await expect(order).not.toHaveAttribute("required", "");

  await page.getByLabel("Topic (optional)").selectOption({ label: "Help with an order" });
  await expect(page.getByLabel("Order number", { exact: true })).toHaveAttribute("required", "");
  await expect(page.getByText("Needed for help with an order.")).toBeVisible();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("main [role=alert]")).toContainText("Enter your order number so we can find your order.");
  expect(sql("select count(*) from public.map_feedback")).toBe("0");

  await order.fill("mma-0123456789ab");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status")).toContainText("your message is on its way");
  const row = JSON.parse(sql("select row_to_json(f) from public.map_feedback f order by created_at desc limit 1"));
  expect(row).toMatchObject({ category: "order", order_reference: "MMA-0123456789AB" });
  const [forwarded] = await emails(page);
  expect(forwarded.subject).toBe("Help with an order: message about MMA-0123456789AB");
  expect(forwarded.text).toContain("Topic: Help with an order");

  // Other topics leave the order number optional; an unknown topic is refused.
  const post = (data: Record<string, string>) => page.request.post("/api/feedback", { data, headers: { Origin: new URL(page.url()).origin } });
  expect((await post({ email: "a@example.com", message: "Love it", category: "feedback" })).status()).toBe(200);
  expect((await post({ email: "a@example.com", message: "Hi", category: "billing" })).status()).toBe(400);
  expect((await post({ email: "a@example.com", message: "Hi", category: "order" })).status()).toBe(400);
  sql("delete from public.map_feedback");
});
