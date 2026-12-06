// One local origin standing in for Supabase and OpenAI during end-to-end runs:
//   /rest/v1/*     proxied to PostgREST on the e2e database
//   /storage/v1/*  private object storage kept in memory
//   /openai/v1/*   moderation that always passes and an image edit that returns a fixture
//   /prodigi/v4.0  product details and quotes for the catalogue's SKUs (Prodigi v4 sandbox stand-in)
//   /prodigi/v4.0  also order creation and lookup; /__prodigi/* to inspect and ship orders (calls back the app)
//   /v1/*          Stripe Checkout Session creation and retrieval (Stripe test-mode stand-in), /__stripe/* to inspect and pay
//   /resend/emails email sending (Resend stand-in), /__resend/emails to inspect
// Tests steer failures and timing through /__control and read what happened from /__log.
import { createHash } from "node:crypto";
import http from "node:http";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { ports, serviceRoleKey } from "./env.mjs";

const illustration = readFileSync(new URL("../fixtures/illustration.jpg", import.meta.url));
const defaults = { imageDelayMs: 1500, failImages: 0, failPatches: 0, failUploads: 0, unavailableSkus: [], quoteSurchargeCents: 0, failOrders: 0, refuseCancel: false, slowSaveMs: 0,
  // Image sizes the stand-in refuses with HTTP 400, as a model would if a size were over its limits.
  refuseImageLongEdgeOver: 0,
  // Answers inbox reads as Resend does for a sending-only API key.
  inboxRestricted: false };
// The requested size of each image edit, for tests to check.
const imageSizes = [];
const illustrationAt = new Map();
let control = { ...defaults };
let log = [];
const objects = new Map();
const sessions = new Map();
// Stripe coupons and promotion codes (discount codes), by id.
const coupons = new Map();
const promotionCodes = new Map();
const prodigiOrders = new Map();
const refunds = new Map();
const emails = [];
// The Resend inbox stand-in: threads by id, each with its emails, folder and read state.
const inboxThreads = new Map();
// Unsent drafts by id, and the idempotency keys already answered (key → response body).
const inboxDrafts = new Map();
const inboxKeys = new Map();

function inbox(url, request, body, response) {
  if (request.headers.authorization !== "Bearer re_e2e") return send(response, 401, { message: "Invalid API key" });
  if (control.inboxRestricted) return send(response, 401, { name: "restricted_api_key", message: "This API key is restricted to only send emails" });
  const [, , , address, kind, threadId, sub, emailId, action] = url.pathname.split("/");
  if (decodeURIComponent(address) !== "orders@example.test") return send(response, 404, { name: "not_found" });
  if (kind === "drafts" && request.method === "POST") {
    const key = request.headers["idempotency-key"];
    if (key && inboxKeys.has(key)) return send(response, 200, inboxKeys.get(key));
    const draftId = threadId;
    if (!draftId) {
      const input = JSON.parse(body.toString());
      const draft = { id: `drf_${inboxDrafts.size + 1}`, to: input.to ?? [], subject: input.subject ?? "", text: input.text ?? null, sent: false };
      inboxDrafts.set(draft.id, draft);
      const result = { object: "inbox_draft", id: draft.id };
      if (key) inboxKeys.set(key, result);
      return send(response, 201, result);
    }
    const draft = inboxDrafts.get(draftId);
    if (!draft || sub !== "send") return send(response, 404, { name: "not_found" });
    if (draft.sent) return send(response, 409, { name: "conflict", message: "Draft already sent" });
    if (!draft.to.length || !draft.subject || !draft.text) return send(response, 422, { name: "validation_error", message: "Missing to, subject or body" });
    draft.sent = true;
    const id = `thr_${inboxThreads.size + 1}`;
    inboxThreads.set(id, { id, folder: "sent", read: true, subject: draft.subject, emails: [{
      id: `${id}_1`, direction: "outbound", from: "Worldbuilder Maps <orders@example.test>", to: draft.to, cc: [], bcc: [], reply_to: [],
      subject: draft.subject, message_id: null, html: null, text: draft.text, attachments: [], read: true, received_at: new Date().toISOString(), idempotencyKey: key }] });
    const result = { id: `${id}_1` };
    if (key) inboxKeys.set(key, result);
    return send(response, 200, result);
  }
  if (kind !== "threads") return send(response, 404, { name: "not_found" });
  const summary = thread => {
    const last = thread.emails[thread.emails.length - 1], first = thread.emails[0];
    return { id: thread.id, subject: thread.subject, from: first.from, to: first.to, cc: [], bcc: [], labels: [], email_count: thread.emails.length,
      has_attachment: false, has_draft: false, read: thread.read, received_at: last.received_at, folder: thread.folder };
  };
  if (!threadId && request.method === "GET") {
    const folders = (url.searchParams.get("folders") ?? "inbox").split(",");
    const read = url.searchParams.get("read");
    const data = [...inboxThreads.values()].reverse()
      .filter(thread => folders.includes(thread.folder) && (read === null || String(thread.read) === read)).map(summary);
    return send(response, 200, { object: "list", has_more: false, data });
  }
  const thread = inboxThreads.get(threadId);
  if (!thread) return send(response, 404, { name: "not_found" });
  if (!sub && request.method === "PATCH") {
    const change = JSON.parse(body.toString());
    if (typeof change.read === "boolean") { thread.read = change.read; thread.emails.forEach(email => { email.read = change.read; }); }
    if (change.folder) thread.folder = change.folder;
    return send(response, 200, { object: "inbox_thread", id: thread.id, subject: thread.subject, folder: thread.folder, labels: [], read: thread.read });
  }
  if (sub === "emails" && !emailId && request.method === "GET") return send(response, 200, { object: "list", has_more: false, data: thread.emails });
  if (sub === "emails" && action === "reply" && request.method === "POST") {
    const original = thread.emails.find(email => email.id === emailId);
    if (!original) return send(response, 404, { name: "not_found" });
    const key = request.headers["idempotency-key"];
    const replayed = thread.emails.find(email => email.idempotencyKey && email.idempotencyKey === key);
    if (replayed) return send(response, 200, { id: replayed.id });
    const input = JSON.parse(body.toString());
    const reply = { id: `${thread.id}_${thread.emails.length + 1}`, direction: "outbound", from: "Worldbuilder Maps <orders@example.test>",
      to: original.reply_to.length ? original.reply_to : [original.from], cc: [], bcc: [], reply_to: [], subject: `Re: ${thread.subject}`,
      message_id: null, html: null, text: input.text, attachments: [], read: true, received_at: new Date().toISOString(), idempotencyKey: key };
    thread.emails.push(reply);
    return send(response, 200, { id: reply.id });
  }
  return send(response, 404, { name: "not_found" });
}

// ---- Prodigi stand-in: SKUs look like GLOBAL-CAN-24X36. Costs are deterministic for assertions. ----
const productOptions = { "GLOBAL-CFPM": { color: ["black", "white", "natural"] }, "GLOBAL-CAN": { wrap: ["MirrorWrap", "ImageWrap", "Black", "White"] }, "GLOBAL-FAP": {} };
const shippingCosts = { Budget: "5.99", Standard: "8.99", Express: "19.99" };
function parseSku(sku) {
  const match = /^(GLOBAL-(?:FAP|CFPM|CAN))-(\d+)X(\d+)$/i.exec(sku);
  return match ? { prefix: match[1].toUpperCase(), short: Number(match[2]), long: Number(match[3]) } : null;
}
const unitCostCents = ({ prefix, short, long }) => Math.round(short * long * 5) + (prefix === "GLOBAL-CFPM" ? 2000 : prefix === "GLOBAL-CAN" ? 1000 : 0);
const dollars = cents => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

// Prodigi API v4.0 shapes: GET /products/{sku} and POST /quotes (see src/lib/prodigi.ts).
function prodigi(path, body, response) {
  log.push(`prodigi ${path}`);
  const product = /^\/products\/(.+)$/.exec(path);
  if (product) {
    const sku = decodeURIComponent(product[1]);
    const parsed = parseSku(sku);
    if (!parsed || control.unavailableSkus.includes(sku.toUpperCase())) return send(response, 404, { outcome: "NotFound" });
    const options = productOptions[parsed.prefix];
    const [name] = Object.keys(options);
    const variants = (name ? options[name].map(value => ({ [name]: value })) : [{}]).map(attributes => ({
      attributes, shipsTo: ["US", "GB", "DE"],
      printAreaSizes: { default: { horizontalResolution: parsed.short * 300, verticalResolution: parsed.long * 300 } },
    }));
    return send(response, 200, { outcome: "Ok", product: {
      sku: sku.toUpperCase(), description: `Stand-in ${sku}`,
      productDimensions: { width: parsed.short, height: parsed.long, units: "in" },
      attributes: options, printAreas: { default: { required: true } }, variants,
    } });
  }
  if (path === "/quotes") {
    const request = JSON.parse(body.toString());
    const item = request.items?.[0];
    const parsed = parseSku(item?.sku ?? "");
    if (!parsed || control.unavailableSkus.includes(String(item.sku).toUpperCase()) || request.destinationCountryCode !== "US")
      return send(response, 400, { outcome: "ValidationFailed", failures: { items: [{ code: "InvalidValue" }] } });
    const usd = cents => ({ amount: dollars(cents), currency: request.currencyCode ?? "GBP" });
    const quotes = Object.entries(shippingCosts).map(([method, shipping]) => ({
      shipmentMethod: method,
      costSummary: { items: usd((unitCostCents(parsed) + control.quoteSurchargeCents) * item.copies), shipping: usd(Math.round(Number(shipping) * 100)) },
      shipments: [], items: [{ sku: item.sku, copies: item.copies, unitCost: usd(unitCostCents(parsed)) }],
    }));
    return send(response, 200, { outcome: "Created", quotes: request.shippingMethod ? quotes.filter(q => q.shipmentMethod === request.shippingMethod) : quotes });
  }
  if (path === "/orders") return prodigiCreateOrder(body, response);
  const cancel = /^\/orders\/([^/]+)\/actions\/cancel$/.exec(path);
  if (cancel) {
    const found = prodigiOrders.get(decodeURIComponent(cancel[1]));
    if (!found) return send(response, 404, { outcome: "NotFound" });
    if (control.refuseCancel || found.order.status.stage !== "InProgress")
      return send(response, 200, { outcome: "FailedToCancel", order: found.order });
    found.order.status = { ...found.order.status, stage: "Cancelled" };
    log.push(`prodigi cancel ${found.order.id}`);
    return send(response, 200, { outcome: "Cancelled", order: found.order });
  }
  const existing = /^\/orders\/(.+)$/.exec(path);
  if (existing) {
    const found = prodigiOrders.get(decodeURIComponent(existing[1]));
    return found ? send(response, 200, { outcome: "Ok", order: found.order }) : send(response, 404, { outcome: "NotFound" });
  }
  send(response, 404, { outcome: "NotFound" });
}

async function prodigiCreateOrder(body, response) {
  const request = JSON.parse(body.toString());
  if (control.failOrders > 0) { control.failOrders--; return send(response, 500, { outcome: "InternalServerError" }); }
  const duplicate = [...prodigiOrders.values()].find(item => item.request.idempotencyKey === request.idempotencyKey);
  if (duplicate) return send(response, 200, { outcome: "AlreadyExists", order: duplicate.order });
  const item = request.items?.[0];
  if (!parseSku(item?.sku ?? "") || !request.recipient?.address?.line1) return send(response, 400, { outcome: "ValidationFailed" });
  // Download the print file the way Prodigi would, and check it against the checksum sent with it.
  const asset = await fetch(item.assets[0].url);
  const bytes = Buffer.from(await asset.arrayBuffer());
  const md5 = createHash("md5").update(bytes).digest("hex");
  // Prodigi fetches a per-order packing slip from its URL too; keep it for the tests to inspect.
  const slipUrl = request.branding?.packing_slip_bw?.url;
  const slipResponse = slipUrl ? await fetch(slipUrl) : null;
  const slip = slipResponse ? { status: slipResponse.status, type: slipResponse.headers.get("content-type"), base64: Buffer.from(await slipResponse.arrayBuffer()).toString("base64") } : null;
  const id = `ord_${prodigiOrders.size + 1}${Date.now()}`;
  const order = { id, merchantReference: request.merchantReference, created: new Date().toISOString(),
    status: { stage: "InProgress", issues: [], details: { downloadAssets: "NotStarted", printReadyAssetsPrepared: "NotStarted",
      allocateProductionLocation: "NotStarted", inProduction: "NotStarted", shipping: "NotStarted" } },
    shipments: [], recipient: request.recipient, items: request.items,
    // Prodigi bills an order once it accepts it: one charge for the prints and delivery.
    charges: [{ id: `chg_${prodigiOrders.size + 1}`, prodigiInvoiceNumber: `INV-${1000 + prodigiOrders.size}`,
      totalCost: { amount: dollars((unitCostCents(parseSku(item.sku)) + control.quoteSurchargeCents) * item.copies + Math.round(Number(shippingCosts[request.shippingMethod] ?? 0) * 100)), currency: "USD" },
      totalTax: { amount: "0.00", currency: "USD" },
      items: [
        { id: "chi_1", description: `${item.sku} × ${item.copies}`, itemSku: item.sku, cost: { amount: dollars((unitCostCents(parseSku(item.sku)) + control.quoteSurchargeCents) * item.copies), currency: "USD" } },
        { id: "chi_2", description: `${request.shippingMethod} shipping`, itemSku: null, cost: { amount: shippingCosts[request.shippingMethod] ?? "0.00", currency: "USD" } },
      ] }] };
  prodigiOrders.set(id, { request, order, asset: { status: asset.status, bytes: bytes.length, md5Matches: md5 === item.assets[0].md5Hash }, slip });
  log.push(`prodigi order ${id} ${request.merchantReference}`);
  send(response, 200, { outcome: "Created", order });
}

// Marks a stand-in Prodigi order as shipped and sends its callback, as Prodigi does.
async function prodigiShip(id, response) {
  const found = prodigiOrders.get(id);
  if (!found) return send(response, 404, {});
  found.order.status = { stage: "Complete", issues: [], details: { downloadAssets: "Complete", printReadyAssetsPrepared: "Complete",
    allocateProductionLocation: "Complete", inProduction: "Complete", shipping: "Complete" } };
  found.order.shipments = [{ id: "shp_1", status: "Shipped", carrier: { name: "USPS", service: "Priority Mail" },
    tracking: { number: "9400100000000000000000", url: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000" },
    dispatchDate: new Date().toISOString(), items: [{ itemId: "ori_1" }], fulfillmentLocation: { countryCode: "US", labCode: "us1" } }];
  const callback = found.request.callbackUrl
    ? await fetch(found.request.callbackUrl, { method: "POST", headers: { "Content-Type": "application/cloudevents+json" },
      body: JSON.stringify({ specversion: "1.0", type: "com.prodigi.order.status.stage.changed#Complete", source: "http://api.prodigi.com/v4.0/Orders/",
        id: `evt_${Date.now()}`, time: new Date().toISOString(), datacontenttype: "application/json", data: { order: found.order }, subject: id }) })
      .then(result => result.status, () => 0)
    : null;
  send(response, 200, { callback });
}

// ---- Stripe stand-in: Checkout Session creation with idempotency keys, as the stripe SDK sends it. ----
function stripeCreateSession(request, body, response) {
  const key = request.headers["idempotency-key"];
  if (key && sessions.has(key)) return send(response, 200, sessions.get(key));
  const form = new URLSearchParams(body.toString());
  const unit = Number(form.get("line_items[0][price_data][unit_amount]"));
  const quantity = Number(form.get("line_items[0][quantity]"));
  // A digital file has no shipping option.
  const shipping = Number(form.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]") ?? 0);
  const id = `cs_test_${sessions.size + 1}${Date.now()}`;
  // A promotion code comes off the line items (never shipping), as Stripe applies it.
  const promotion = promotionCodes.get(form.get("discounts[0][promotion_code]") ?? "");
  if (form.get("discounts[0][promotion_code]") && (!promotion || !promotion.active || (promotion.expires_at && promotion.expires_at * 1000 <= Date.now())
    || (promotion.max_redemptions != null && promotion.times_redeemed >= promotion.max_redemptions)))
    return send(response, 400, { error: { type: "invalid_request_error", message: "This promotion code cannot be redeemed." } });
  const coupon = promotion ? coupons.get(promotion.promotion.coupon) : null;
  const items = unit * quantity;
  const discount = !coupon ? 0 : coupon.percent_off != null ? Math.round(items * coupon.percent_off / 100) : Math.min(items, coupon.amount_off);
  const session = {
    id, object: "checkout.session", mode: form.get("mode"), currency: form.get("currency"),
    amount_total: items - discount + shipping, client_reference_id: form.get("client_reference_id"),
    total_details: { amount_tax: 0, amount_shipping: shipping, amount_discount: discount }, promotion_code_id: promotion?.id ?? null,
    url: `http://127.0.0.1:${ports.services}/__stripe/pay/${id}`, status: "open", payment_status: "unpaid",
    params: Object.fromEntries(form),
  };
  sessions.set(key ?? id, session);
  log.push(`stripe create ${id}`);
  send(response, 200, session);
}

// Completes a stand-in Checkout Session as Stripe would after a successful card payment.
function stripePay(id, body, response) {
  const session = [...sessions.values()].find(item => item.id === id);
  if (!session) return send(response, 404, {});
  const details = JSON.parse(body.toString() || "{}");
  Object.assign(session, {
    status: "complete", payment_status: "paid", livemode: false, payment_intent: `pi_${id}`,
    metadata: { order_id: session.params["metadata[order_id]"], merchant_reference: session.params["metadata[merchant_reference]"],
      ...(session.params["metadata[kind]"] ? { kind: session.params["metadata[kind]"] } : {}) },
    customer_details: { email: details.email ?? "ada@example.com", name: "Ada Lovelace", phone: null,
      address: { line1: null, line2: null, city: null, state: null, postal_code: "17101", country: details.country ?? "US" } },
    // Stand-in Stripe Tax: 6% of goods and shipping when automatic tax is on.
    ...(() => {
      const base = session.total_details?.amount_tax ? session.amount_total - session.total_details.amount_tax : session.amount_total;
      const tax = session.params["automatic_tax[enabled]"] === "true" ? Math.round(base * 0.06) : 0;
      return { amount_total: base + tax, total_details: { amount_tax: tax, amount_shipping: 0, amount_discount: session.total_details?.amount_discount ?? 0 } };
    })(),
    // Checkout collects a delivery address only when it offers shipping (not for a digital file).
    collected_information: session.params["shipping_options[0][shipping_rate_data][fixed_amount][amount]"] === undefined ? null
      : { shipping_details: { name: "Ada Lovelace", address: { line1: "1 Market St", line2: null, city: "Harrisburg", state: "PA", postal_code: "17101", country: "US" } } },
  });
  const redeemed = promotionCodes.get(session.promotion_code_id ?? "");
  if (redeemed) redeemed.times_redeemed += 1;
  send(response, 200, session);
}

// Coupons and promotion codes, as the stripe SDK sends them (form-encoded bodies; list filters in the query).
function stripeDiscounts(url, request, body, response) {
  const form = new URLSearchParams(body.toString());
  const expanded = promotion => ({ ...promotion, promotion: { type: "coupon", coupon: coupons.get(promotion.promotion.coupon) ?? null } });
  if (url.pathname === "/v1/coupons" && request.method === "POST") {
    const id = `cpn_${coupons.size + 1}${Date.now()}`;
    const coupon = { id, object: "coupon", name: form.get("name"), duration: form.get("duration"), valid: true, applies_to: null,
      percent_off: form.get("percent_off") ? Number(form.get("percent_off")) : null,
      amount_off: form.get("amount_off") ? Number(form.get("amount_off")) : null, currency: form.get("currency"), metadata: {} };
    coupons.set(id, coupon);
    return send(response, 200, coupon);
  }
  if (url.pathname === "/v1/promotion_codes" && request.method === "POST") {
    const code = form.get("code");
    if ([...promotionCodes.values()].some(item => item.active && item.code.toUpperCase() === code.toUpperCase()))
      return send(response, 400, { error: { type: "invalid_request_error", message: "An active promotion code with that code already exists." } });
    const id = `promo_${promotionCodes.size + 1}${Date.now()}`;
    const promotion = { id, object: "promotion_code", code, active: true, created: Math.floor(Date.now() / 1000), customer: null, customer_account: null,
      expires_at: form.get("expires_at") ? Number(form.get("expires_at")) : null, livemode: false,
      max_redemptions: form.get("max_redemptions") ? Number(form.get("max_redemptions")) : null, metadata: {},
      promotion: { type: "coupon", coupon: form.get("promotion[coupon]") }, restrictions: {}, times_redeemed: 0 };
    promotionCodes.set(id, promotion);
    return send(response, 200, promotion);
  }
  if (url.pathname === "/v1/promotion_codes" && request.method === "GET") {
    const code = url.searchParams.get("code"), active = url.searchParams.get("active");
    const data = [...promotionCodes.values()].reverse()
      .filter(item => (!code || item.code.toUpperCase() === code.toUpperCase()) && (active === null || String(item.active) === active))
      .slice(0, Number(url.searchParams.get("limit") ?? 10)).map(expanded);
    return send(response, 200, { object: "list", data, has_more: false, url: "/v1/promotion_codes" });
  }
  const one = /^\/v1\/promotion_codes\/([^/]+)$/.exec(url.pathname);
  if (one && request.method === "POST") {
    const promotion = promotionCodes.get(decodeURIComponent(one[1]));
    if (!promotion) return send(response, 404, { error: { type: "invalid_request_error", message: "No such promotion code" } });
    if (form.get("active") === "false") promotion.active = false;
    return send(response, 200, expanded(promotion));
  }
  return send(response, 404, { error: { type: "invalid_request_error", message: "No such route" } });
}

const readBody = request => new Promise(resolve => {
  const chunks = [];
  request.on("data", chunk => chunks.push(chunk));
  request.on("end", () => resolve(Buffer.concat(chunks)));
});

function send(response, status, payload, type = "application/json") {
  response.writeHead(status, { "Content-Type": type });
  response.end(Buffer.isBuffer(payload) || typeof payload === "string" ? payload : JSON.stringify(payload));
}

async function openai(path, request, body, response) {
  log.push(`openai ${path}`);
  if (path === "/moderations") return send(response, 200, { results: [{ flagged: false }] });
  if (path !== "/images/edits") return send(response, 404, {});
  const form = await new Response(body, { headers: { "content-type": request.headers["content-type"] } }).formData();
  const size = String(form.get("size") ?? "1024x1536");
  imageSizes.push({ size, compression: form.get("output_compression") });
  const [width, height] = size.split("x").map(Number);
  if (control.refuseImageLongEdgeOver && Math.max(width, height) > control.refuseImageLongEdgeOver)
    return send(response, 400, { error: { message: `Invalid size '${size}'.`, param: "size" } });
  let closed = false;
  response.on("close", () => { if (!response.writableEnded) closed = true; });
  await new Promise(resolve => setTimeout(resolve, control.imageDelayMs));
  if (closed) { log.push("openai /images/edits aborted"); return; }
  if (control.failImages > 0) { control.failImages--; return send(response, 500, { error: { message: "test failure" } }); }
  // The fixture illustration, at the size asked for (as the model returns it).
  if (!illustrationAt.has(size)) illustrationAt.set(size, await sharp(illustration).resize(width, height, { fit: "fill" }).jpeg({ quality: 90 }).toBuffer());
  send(response, 200, { data: [{ b64_json: illustrationAt.get(size).toString("base64") }] });
}

// Objects are kept as "bucket/key". Buckets enforce their size limits as Supabase does.
const bucketLimits = { "map-assets": 20_000_000, "map-prints": 52_428_800 };
function storage(path, method, body, response, headers = {}) {
  if (method === "POST") {
    if (control.failUploads > 0) { control.failUploads--; return send(response, 503, { error: "test failure" }); }
    if (path.startsWith("sign/")) {
      const object = path.slice(5);
      if (!objects.has(object)) return send(response, 400, { error: "not_found" });
      return send(response, 200, { signedURL: `/object/sign/${object}?token=e2e-${encodeURIComponent(object)}` });
    }
    const [name] = path.split("/");
    if (!(name in bucketLimits)) return send(response, 400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
    if (body.length > bucketLimits[name]) return send(response, 400, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
    if (objects.has(path) && headers["x-upsert"] !== "true") return send(response, 409, { error: "Duplicate" });
    objects.set(path, body);
    return send(response, 200, { Key: path });
  }
  if (method === "GET" && path.startsWith("info/")) {
    const object = path.replace(/^info\/authenticated\//, "");
    return objects.has(object) ? send(response, 200, { name: object, size: objects.get(object).length }) : send(response, 400, { error: "not_found" });
  }
  if (method === "GET") {
    const object = path.replace(/^authenticated\//, "");
    return objects.has(object) ? send(response, 200, objects.get(object), "image/jpeg") : send(response, 400, { error: "not_found" });
  }
  if (method === "DELETE") {
    const name = path.split("/")[0];
    for (const key of JSON.parse(body.toString()).prefixes) objects.delete(`${name}/${key}`);
    return send(response, 200, []);
  }
  send(response, 405, {});
}

async function rest(path, url, request, body, response) {
  // Draft saves: the save_map_draft function (and plain PATCHes of map_projects).
  const draftSave = (request.method === "PATCH" && path.startsWith("map_projects")) || path === "rpc/save_map_draft";
  if (draftSave && control.failPatches > 0) {
    control.failPatches--;
    return send(response, 503, { message: "test failure" });
  }
  const headers = Object.fromEntries(Object.entries(request.headers)
    .filter(([name]) => !["host", "content-length", "connection"].includes(name)));
  const upstream = await fetch(`http://127.0.0.1:${ports.postgrest}/${path}${url.search}`, {
    method: request.method, headers, body: ["GET", "HEAD"].includes(request.method) ? undefined : body,
  });
  const text = await upstream.text();
  if (!upstream.ok) log.push(`rest ${request.method} /${path} ${upstream.status} ${text}`);
  // Holds a draft save's response after the database has applied it, so the browser sees it still in flight.
  if (draftSave && control.slowSaveMs > 0) {
    log.push(`rest slow save ${upstream.status}`);
    await new Promise(resolve => setTimeout(resolve, control.slowSaveMs));
  }
  send(response, upstream.status, text, upstream.headers.get("content-type") || "application/json");
}

http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const body = await readBody(request);
  try {
    if (url.pathname === "/__health") return send(response, 200, { ok: true });
    if (url.pathname === "/__log") return send(response, 200, log);
    if (url.pathname === "/__control") {
      const next = JSON.parse(body.toString() || "{}");
      // A bare reset (no settings) also forgets stand-in Prodigi orders and sent emails.
      if (!Object.keys(next).length) { prodigiOrders.clear(); emails.length = 0; refunds.clear(); imageSizes.length = 0; inboxThreads.clear(); inboxDrafts.clear(); inboxKeys.clear(); coupons.clear(); promotionCodes.clear(); }
      control = { ...defaults, ...next };
      log = [];
      return send(response, 200, control);
    }
    if (url.pathname.startsWith("/openai/v1/")) return await openai(url.pathname.slice(10), request, body, response);
    if (url.pathname.startsWith("/prodigi/v4.0/")) {
      if (request.headers["x-api-key"] !== "e2e-prodigi") return send(response, 401, { outcome: "NotAuthenticated" });
      return prodigi(url.pathname.slice(13), body, response);
    }
    if (url.pathname === "/v1/checkout/sessions" && request.method === "POST") {
      if (request.headers.authorization !== "Bearer sk_test_e2e") return send(response, 401, { error: { type: "invalid_request_error" } });
      return stripeCreateSession(request, body, response);
    }
    if (url.pathname === "/__stripe/sessions") return send(response, 200, [...sessions.values()]);
    if (url.pathname.startsWith("/__stripe/complete/")) return stripePay(url.pathname.slice(19), body, response);
    if (url.pathname.startsWith("/v1/checkout/sessions/") && request.method === "GET") {
      if (request.headers.authorization !== "Bearer sk_test_e2e") return send(response, 401, { error: { type: "invalid_request_error" } });
      const session = [...sessions.values()].find(item => item.id === decodeURIComponent(url.pathname.slice(22)));
      return session ? send(response, 200, session) : send(response, 404, { error: { type: "invalid_request_error" } });
    }
    if (url.pathname === "/__prodigi/orders") return send(response, 200, [...prodigiOrders.values()]);
    if (url.pathname.startsWith("/v1/") && request.headers.authorization !== "Bearer sk_test_e2e")
      return send(response, 401, { error: { type: "invalid_request_error" } });
    if (url.pathname.startsWith("/v1/coupons") || url.pathname.startsWith("/v1/promotion_codes")) return stripeDiscounts(url, request, body, response);
    if (url.pathname === "/__stripe/promotion_codes") return send(response, 200, [...promotionCodes.values()]);
    if (url.pathname === "/v1/refunds" && request.method === "POST") {
      const key = request.headers["idempotency-key"];
      if (key && refunds.has(key)) return send(response, 200, refunds.get(key));
      const form = new URLSearchParams(body.toString());
      const session = [...sessions.values()].find(item => item.payment_intent === form.get("payment_intent"));
      if (!session) return send(response, 400, { error: { type: "invalid_request_error", message: "No such payment_intent" } });
      const refund = { id: `re_${refunds.size + 1}`, object: "refund", amount: session.amount_total - (session.amount_refunded ?? 0),
        status: "succeeded", payment_intent: session.payment_intent, metadata: { order_id: form.get("metadata[order_id]") } };
      session.amount_refunded = session.amount_total;
      refunds.set(key ?? refund.id, refund);
      log.push(`stripe refund ${refund.id} ${refund.amount}`);
      return send(response, 200, refund);
    }
    if (url.pathname === "/__stripe/refunds") return send(response, 200, [...refunds.values()]);
    if (url.pathname.startsWith("/v1/payment_intents/") && request.method === "GET") {
      const id = decodeURIComponent(url.pathname.slice(20));
      const session = [...sessions.values()].find(item => item.payment_intent === id);
      return session ? send(response, 200, { id, object: "payment_intent", metadata: session.metadata ?? {} }) : send(response, 404, { error: { type: "invalid_request_error" } });
    }
    if (url.pathname.startsWith("/v1/charges/") && request.method === "GET") {
      const id = decodeURIComponent(url.pathname.slice(12));
      const session = [...sessions.values()].find(item => `ch_${item.payment_intent}` === id);
      return session ? send(response, 200, { id, object: "charge", payment_intent: session.payment_intent, amount: session.amount_total,
        amount_refunded: session.amount_refunded ?? 0 }) : send(response, 404, { error: { type: "invalid_request_error" } });
    }
    // Simulates a refund made in the Stripe dashboard.
    if (url.pathname.startsWith("/__stripe/dashboard_refund/")) {
      const session = [...sessions.values()].find(item => item.id === url.pathname.slice(27));
      if (!session) return send(response, 404, {});
      session.amount_refunded = Math.min(session.amount_total, (session.amount_refunded ?? 0) + JSON.parse(body.toString()).amount);
      return send(response, 200, { charge: `ch_${session.payment_intent}`, amount_refunded: session.amount_refunded });
    }
    if (url.pathname.startsWith("/__prodigi/ship/")) return await prodigiShip(url.pathname.slice(16), response);
    if (url.pathname === "/resend/emails" && request.method === "POST") {
      if (request.headers.authorization !== "Bearer re_e2e") return send(response, 401, { message: "Invalid API key" });
      const email = { ...JSON.parse(body.toString()), id: `email_${emails.length + 1}`, idempotencyKey: request.headers["idempotency-key"] };
      emails.push(email);
      return send(response, 200, { id: email.id });
    }
    if (url.pathname === "/__resend/emails") return send(response, 200, emails);
    if (url.pathname.startsWith("/resend/inboxes/")) return inbox(url, request, body, response);
    // Puts a thread in the stand-in inbox: { from, subject, text, replyTo? } (an email "arriving").
    if (url.pathname === "/__inbox/receive" && request.method === "POST") {
      const input = JSON.parse(body.toString());
      const id = `thr_${inboxThreads.size + 1}`;
      inboxThreads.set(id, { id, folder: "inbox", read: false, subject: input.subject, emails: [{
        id: `${id}_1`, direction: "inbound", from: input.from, to: [input.to ?? "orders@example.test"], cc: [], bcc: [],
        reply_to: input.replyTo ? [input.replyTo] : [], subject: input.subject, message_id: null, html: input.html ?? null, text: input.text ?? null,
        attachments: [], read: false, received_at: new Date().toISOString() }] });
      return send(response, 200, { id });
    }
    if (url.pathname === "/__inbox/state") return send(response, 200, [...inboxThreads.values()]);
    if (url.pathname === "/__openai/sizes") return send(response, 200, imageSizes);
    // Signed download links work without the service key, as Supabase's do.
    if (url.pathname.startsWith("/storage/v1/object/sign/") && request.method === "GET") {
      const object = decodeURIComponent(url.pathname.slice(24));
      if (url.searchParams.get("token") !== `e2e-${object}` || !objects.has(object)) return send(response, 400, { error: "invalid_signature" });
      // ?download=name saves the file under that name, as Supabase's signed links do.
      const name = url.searchParams.get("download");
      response.writeHead(200, { "Content-Type": object.endsWith(".png") ? "image/png" : "image/jpeg",
        ...(name ? { "Content-Disposition": `attachment; filename="${name}"` } : {}) });
      return response.end(objects.get(object));
    }
    if (url.pathname.startsWith("/__stripe/pay/")) {
      const session = [...sessions.values()].find(item => item.id === url.pathname.slice(14));
      if (!session) return send(response, 404, "No such session", "text/plain");
      return send(response, 200, `<!doctype html><title>Stand-in checkout</title><h1>Stand-in Stripe Checkout</h1><p>Total $${dollars(session.amount_total)}</p>`, "text/html");
    }
    if (request.headers.authorization !== `Bearer ${serviceRoleKey}`) return send(response, 401, { message: "Invalid service key" });
    if (url.pathname.startsWith("/storage/v1/object/"))
      return storage(decodeURIComponent(url.pathname.slice(19)), request.method, body, response, request.headers);
    if (url.pathname.startsWith("/rest/v1/")) return await rest(url.pathname.slice(9), url, request, body, response);
    send(response, 404, { message: "No such route" });
  } catch (error) {
    send(response, 500, { message: String(error) });
  }
}).listen(ports.services, "127.0.0.1", () => console.log(`e2e services on ${ports.services}`));
