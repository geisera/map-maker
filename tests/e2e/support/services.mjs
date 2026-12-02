// One local origin standing in for Supabase and OpenAI during end-to-end runs:
//   /rest/v1/*     proxied to PostgREST on the e2e database
//   /storage/v1/*  private object storage kept in memory
//   /openai/v1/*   moderation that always passes and an image edit that returns a fixture
//   /prodigi/v5    catalogue variants and order quotes for the catalogue's SKUs (Prodigi v5 sandbox stand-in)
//   /v1/*          Stripe Checkout Session creation (Stripe test-mode stand-in), /__stripe/* to inspect
// Tests steer failures and timing through /__control and read what happened from /__log.
import http from "node:http";
import { readFileSync } from "node:fs";
import { ports, serviceRoleKey } from "./env.mjs";

const illustration = readFileSync(new URL("../fixtures/illustration.jpg", import.meta.url));
const defaults = { imageDelayMs: 1500, failImages: 0, failPatches: 0, failUploads: 0, unavailableSkus: [] };
let control = { ...defaults };
let log = [];
const objects = new Map();
const sessions = new Map();

// ---- Prodigi stand-in: SKUs look like GLOBAL-CAN-24X36. Costs are deterministic for assertions. ----
const productOptions = { "GLOBAL-CFPM": { color: ["black", "white", "natural"] }, "GLOBAL-CAN": { wrap: ["MirrorWrap", "ImageWrap", "Black", "White"] }, "GLOBAL-FAP": {} };
const shippingCosts = { Budget: "5.99", Standard: "8.99", Express: "19.99" };
function parseSku(sku) {
  const match = /^(GLOBAL-(?:FAP|CFPM|CAN))-(\d+)X(\d+)$/i.exec(sku);
  return match ? { prefix: match[1].toUpperCase(), short: Number(match[2]), long: Number(match[3]) } : null;
}
const unitCostCents = ({ prefix, short, long }) => Math.round(short * long * 5) + (prefix === "GLOBAL-CFPM" ? 2000 : prefix === "GLOBAL-CAN" ? 1000 : 0);
const dollars = cents => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

// Prodigi API v5 shapes: GET /catalogue/variants/{sku} and POST /quotes/order (see src/lib/prodigi.ts).
function prodigi(path, body, response) {
  log.push(`prodigi ${path}`);
  const variant = /^\/catalogue\/variants\/(.+)$/.exec(path);
  if (variant) {
    const sku = decodeURIComponent(variant[1]);
    const parsed = parseSku(sku);
    if (!parsed || control.unavailableSkus.includes(sku.toUpperCase())) return send(response, 404, { type: "not_found", message: "Variant not found" });
    const inches = n => ({ mm: n * 25.4, cm: Math.round(n * 254) / 100, in: n });
    return send(response, 200, { data: {
      id: sku.toUpperCase(), sku: sku.toUpperCase(), name: `Stand-in ${sku}`, attributes: {},
      dimensions: { width: inches(parsed.short), height: inches(parsed.long) },
      printAreas: [{ name: "default", required: true, widthMm: parsed.short * 25.4, heightMm: parsed.long * 25.4, recommendedDpi: 300 }],
      shipsTo: ["Worldwide"], attributeOptions: productOptions[parsed.prefix],
    } });
  }
  if (path === "/quotes/order") {
    const request = JSON.parse(body.toString());
    const item = request.items?.[0];
    const parsed = parseSku(item?.catalogueVariantId ?? "");
    const address = request.shippingAddress ?? {};
    if (!parsed || control.unavailableSkus.includes(String(item.catalogueVariantId).toUpperCase()))
      return send(response, 400, { type: "validation_error", message: "Unknown catalogue variant" });
    if (address.countryCode !== "US" || !/^\d{5}/.test(address.postalOrZipCode ?? "") || !address.line1 || !address.townOrCity)
      return send(response, 400, { type: "validation_error", message: "Invalid shipping address" });
    const usd = cents => ({ amount: dollars(cents), currency: request.currencyCode ?? "GBP" });
    const method = request.shippingMethod ?? "budget";
    const shipping = Math.round(Number(shippingCosts[method[0].toUpperCase() + method.slice(1)] ?? "5.99") * 100);
    const items = unitCostCents(parsed) * item.quantity;
    return send(response, 200, { data: {
      items: usd(items), shipping: usd(shipping), tax: usd(0), total: usd(items + shipping),
      shippingOptions: [{ method, cost: usd(shipping), items: usd(items), tax: usd(0), total: usd(items + shipping) }],
      lineItems: [{ catalogueVariantId: item.catalogueVariantId, quantity: item.quantity, unitPrice: usd(unitCostCents(parsed)), lineTotal: usd(items) }],
      warnings: [{ code: "us_sales_tax_excluded", message: "US sales tax is not estimated." }],
    } });
  }
  send(response, 404, { type: "not_found", message: "No such route" });
}

// ---- Stripe stand-in: Checkout Session creation with idempotency keys, as the stripe SDK sends it. ----
function stripeCreateSession(request, body, response) {
  const key = request.headers["idempotency-key"];
  if (key && sessions.has(key)) return send(response, 200, sessions.get(key));
  const form = new URLSearchParams(body.toString());
  const unit = Number(form.get("line_items[0][price_data][unit_amount]"));
  const quantity = Number(form.get("line_items[0][quantity]"));
  const shipping = Number(form.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"));
  const id = `cs_test_${sessions.size + 1}${Date.now()}`;
  const session = {
    id, object: "checkout.session", mode: form.get("mode"), currency: form.get("currency"),
    amount_total: unit * quantity + shipping, client_reference_id: form.get("client_reference_id"),
    url: `http://127.0.0.1:${ports.services}/__stripe/pay/${id}`, status: "open", payment_status: "unpaid",
    params: Object.fromEntries(form),
  };
  sessions.set(key ?? id, session);
  log.push(`stripe create ${id}`);
  send(response, 200, session);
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

async function openai(path, request, response) {
  log.push(`openai ${path}`);
  if (path === "/moderations") return send(response, 200, { results: [{ flagged: false }] });
  if (path !== "/images/edits") return send(response, 404, {});
  let closed = false;
  response.on("close", () => { if (!response.writableEnded) closed = true; });
  await new Promise(resolve => setTimeout(resolve, control.imageDelayMs));
  if (closed) { log.push("openai /images/edits aborted"); return; }
  if (control.failImages > 0) { control.failImages--; return send(response, 500, { error: { message: "test failure" } }); }
  send(response, 200, { data: [{ b64_json: illustration.toString("base64") }] });
}

function storage(path, method, body, response) {
  if (method === "POST") {
    if (control.failUploads > 0) { control.failUploads--; return send(response, 503, { error: "test failure" }); }
    const key = path.replace(/^map-assets\//, "");
    if (objects.has(key)) return send(response, 409, { error: "Duplicate" });
    objects.set(key, body);
    return send(response, 200, { Key: path });
  }
  if (method === "GET") {
    const key = path.replace(/^authenticated\/map-assets\//, "");
    return objects.has(key) ? send(response, 200, objects.get(key), "image/jpeg") : send(response, 400, { error: "not_found" });
  }
  if (method === "DELETE") {
    for (const key of JSON.parse(body.toString()).prefixes) objects.delete(key);
    return send(response, 200, []);
  }
  send(response, 405, {});
}

async function rest(path, url, request, body, response) {
  if (request.method === "PATCH" && path.startsWith("map_projects") && control.failPatches > 0) {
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
  send(response, upstream.status, text, upstream.headers.get("content-type") || "application/json");
}

http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const body = await readBody(request);
  try {
    if (url.pathname === "/__health") return send(response, 200, { ok: true });
    if (url.pathname === "/__log") return send(response, 200, log);
    if (url.pathname === "/__control") {
      control = { ...defaults, ...JSON.parse(body.toString() || "{}") };
      log = [];
      return send(response, 200, control);
    }
    if (url.pathname.startsWith("/openai/v1/")) return await openai(url.pathname.slice(10), request, response);
    if (url.pathname.startsWith("/prodigi/v5/")) {
      if (request.headers["x-api-key"] !== "sandbox_e2e-prodigi") return send(response, 401, { type: "unauthorized", message: "Invalid API key" });
      return prodigi(url.pathname.slice(11), body, response);
    }
    if (url.pathname === "/v1/checkout/sessions" && request.method === "POST") {
      if (request.headers.authorization !== "Bearer sk_test_e2e") return send(response, 401, { error: { type: "invalid_request_error" } });
      return stripeCreateSession(request, body, response);
    }
    if (url.pathname === "/__stripe/sessions") return send(response, 200, [...sessions.values()]);
    if (url.pathname.startsWith("/__stripe/pay/")) {
      const session = [...sessions.values()].find(item => item.id === url.pathname.slice(14));
      if (!session) return send(response, 404, "No such session", "text/plain");
      return send(response, 200, `<!doctype html><title>Stand-in checkout</title><h1>Stand-in Stripe Checkout</h1><p>Total $${dollars(session.amount_total)}</p>`, "text/html");
    }
    if (request.headers.authorization !== `Bearer ${serviceRoleKey}`) return send(response, 401, { message: "Invalid service key" });
    if (url.pathname.startsWith("/storage/v1/object/"))
      return storage(decodeURIComponent(url.pathname.slice(19)), request.method, body, response);
    if (url.pathname.startsWith("/rest/v1/")) return await rest(url.pathname.slice(9), url, request, body, response);
    send(response, 404, { message: "No such route" });
  } catch (error) {
    send(response, 500, { message: String(error) });
  }
}).listen(ports.services, "127.0.0.1", () => console.log(`e2e services on ${ports.services}`));
