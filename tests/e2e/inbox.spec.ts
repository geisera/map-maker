import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { resetServices, sql, steer } from "./support/helpers";
import { emails } from "./support/orders";

// The shop inbox in the admin, backed by Resend's Inboxes API (a stand-in here).

const receive = async (page: Page, input: { from: string; subject: string; text?: string; html?: string; replyTo?: string }) =>
  (await (await page.request.post(`${servicesUrl}/__inbox/receive`, { data: input })).json()).id as string;
const state = async (page: Page) => (await (await page.request.get(`${servicesUrl}/__inbox/state`)).json()) as
  { id: string; folder: string; read: boolean; emails: { direction: string; to: string[]; text: string | null; idempotencyKey?: string }[] }[];

async function signIn(page: Page) {
  sql("delete from public.map_admin_logins");
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("e2e-admin-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test.beforeEach(async ({ page }) => { await resetServices(page); });
test.afterEach(() => { sql("delete from public.map_admin_logins"); });

test("the admin reads, replies to, archives and restores inbox conversations, showing email only as text", async ({ page }) => {
  await receive(page, { from: "Grace Hopper <grace@example.com>", subject: "Older question", text: "Do you ship to Alaska?" });
  await receive(page, { from: "Worldbuilder Maps contact form <contact-form@example.test>", replyTo: "ada@example.com",
    subject: "Message about MMA-0123456789AB", html: "<p>The canvas is <b>wonderful</b>.</p><script>alert(1)</script><p>Second copy?</p>" });
  await signIn(page);
  const inboxLink = page.getByRole("link", { name: /^Inbox/ });
  await expect(inboxLink).toContainText("2");
  await inboxLink.click();
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await expect(page.getByText("orders@example.test")).toBeVisible();

  const conversations = page.getByRole("navigation", { name: "Conversations" });
  await conversations.getByRole("button", { name: /Message about MMA-0123456789AB/ }).click();
  const conversation = page.getByRole("article", { name: "Conversation" });
  await expect(conversation.getByRole("heading", { name: "Message about MMA-0123456789AB" })).toBeVisible();
  // HTML-only mail is shown as text: tags and scripts are dropped, nothing is rendered.
  await expect(conversation).toContainText("The canvas is wonderful.");
  await expect(conversation).toContainText("Second copy?");
  await expect(conversation).not.toContainText("alert(1)");
  await expect(conversation).toContainText("replies go to ada@example.com");
  await expect.poll(async () => (await state(page)).find(thread => thread.emails[0].text === null)?.read).toBe(true);

  // A reply goes to the Reply-To address, once, from the inbox.
  await conversation.getByLabel("Reply to ada@example.com").fill("Thank you! Yes, order another copy from Your maps.");
  await conversation.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reply sent." })).toBeVisible();
  await expect(conversation.getByText("Thank you! Yes, order another copy from Your maps.")).toBeVisible();
  const replied = (await state(page)).find(thread => thread.emails.length === 2)!;
  expect(replied.emails[1]).toMatchObject({ direction: "outbound", to: ["ada@example.com"], text: "Thank you! Yes, order another copy from Your maps." });
  expect(replied.emails[1].idempotencyKey).toMatch(/^admin-reply\//);

  await conversation.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Archived." })).toBeVisible();
  await expect(conversations.getByRole("button", { name: /Message about/ })).toHaveCount(0);
  expect((await state(page)).find(thread => thread.id === replied.id)?.folder).toBe("archive");
  await page.getByRole("navigation", { name: "Folders" }).getByRole("button", { name: "Archive" }).click();
  await conversations.getByRole("button", { name: /Message about/ }).click();
  await conversation.getByRole("button", { name: "Move to inbox" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Moved to the inbox." })).toBeVisible();
  expect((await state(page)).find(thread => thread.id === replied.id)?.folder).toBe("inbox");
});

test("a sending-only API key is explained, and new inbox mail alerts the operator only with a valid signature", async ({ page }) => {
  await steer(page, { inboxRestricted: true });
  await signIn(page);
  await page.goto("/admin/inbox");
  await expect(page.locator("main [role=alert]")).toContainText("Give RESEND_API_KEY full access in Resend to read the inbox.");

  const body = JSON.stringify({ type: "inbox.email.received", data: { inbox_id: "inb_1", thread_id: "thr_1", email_id: "em_42",
    email: { from: "Ada Lovelace <ada@example.com>", subject: "Where is my map?" } } });
  const id = "msg_e2e", timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", Buffer.from("e2e-resend-webhook-secret")).update(`${id}.${timestamp}.${body}`).digest("base64");
  const post = (sig: string) => page.request.post("/api/webhooks/resend", { data: body, headers: {
    "content-type": "application/json", "svix-id": id, "svix-timestamp": timestamp, "svix-signature": sig } });
  expect((await post("v1,AAAA")).status()).toBe(400);
  expect((await post(`v1,${signature}`)).status()).toBe(200);
  const [alert] = await emails(page);
  expect(alert).toMatchObject({ to: ["ops@example.test"], subject: "[Worldbuilder Maps] New email from Ada Lovelace <ada@example.com>" });
  expect(alert.text).toContain("Subject: Where is my map?");
  expect(alert.text).toContain("/admin/inbox");
});

test("a customer's address on an order opens a new email to them, sent once from the inbox", async ({ page }) => {
  await signIn(page);
  // The order page links the customer's email here with the address and order in the subject.
  await page.goto(`/admin/inbox?${new URLSearchParams({ to: "ada@example.com", subject: "Your Worldbuilder Maps order MMA-0123456789AB" })}`);
  const compose = page.getByRole("region", { name: "New email" });
  await expect(compose.getByLabel("To")).toHaveValue("ada@example.com");
  await expect(compose.getByLabel("Subject")).toHaveValue("Your Worldbuilder Maps order MMA-0123456789AB");
  await expect(compose.getByLabel("Message")).toBeFocused();
  await compose.getByLabel("Message").fill("Your print shipped today.");
  await compose.getByRole("button", { name: "Send email" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Email sent to ada@example.com." })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/inbox$/);
  await expect(page.getByRole("navigation", { name: "Conversations" }).getByRole("button", { name: /Your Worldbuilder Maps order MMA-0123456789AB/ })).toBeVisible();
  const sent = (await state(page)).filter(thread => thread.folder === "sent");
  expect(sent).toHaveLength(1);
  expect(sent[0].emails[0]).toMatchObject({ direction: "outbound", to: ["ada@example.com"], text: "Your print shipped today." });
  expect(sent[0].emails[0].idempotencyKey).toMatch(/^admin-new-send\//);

  // New email starts blank; a bad address is refused by the server too.
  await page.getByRole("button", { name: "New email" }).click();
  await expect(compose.getByLabel("To")).toHaveValue("");
  const refused = await page.request.post("/api/admin/inbox/send", { headers: { Origin: new URL(page.url()).origin },
    data: { to: "ada@example.com, eve@example.com", subject: "Hi", text: "Hello" } });
  expect(refused.status()).toBe(400);
  await compose.getByRole("button", { name: "Discard" }).click();
  await expect(compose).toHaveCount(0);
});
