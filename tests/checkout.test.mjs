import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseDeliveryArea, parseSelection, pricing, products, sizes, skuFor } from "../src/config/catalog.ts";
import { commerceConfig, CommerceUnavailable, describeKey, prodigiKeyFor } from "../src/lib/commerce.ts";
import { formatCents, retailPrice, toCents } from "../src/lib/pricing.ts";
import { checkProduct, ProductUnavailable, quoteRequest, readQuote, SupplierUnavailable } from "../src/lib/prodigi.ts";
import { jpegSize, proofTransform } from "../src/lib/proof.ts";

test("supplier amounts convert to exact cents", () => {
  assert.equal(toCents("53.2"), 5320);
  assert.equal(toCents("0.07"), 7);
  assert.equal(toCents("19.99"), 1999);
  assert.equal(toCents(12), 1200);
  for (const bad of ["", "1.234", "-1.00", "1e3", "abc", null]) assert.throws(() => toCents(bad));
  assert.equal(formatCents(15639), "$156.39");
});

test("retail price is unit cost plus markup per copy, with shipping at cost", () => {
  assert.deepEqual(retailPrice(10640, 2, 1999, 1500), {
    unitCostCents: 5320, shippingCostCents: 1999, unitMarkupCents: 1500, unitPriceCents: 6820,
    shippingPriceCents: 1999, totalCents: 15639, copies: 2,
  });
  assert.throws(() => retailPrice(1001, 2, 0, 0));
  assert.throws(() => retailPrice(1000, 0, 0, 0));
});

test("selections map to SKUs and Prodigi attributes, and reject anything else", () => {
  assert.deepEqual(parseSelection({ product: "canvas", size: "24x36", option: "Black" }),
    { product: "canvas", size: "24x36", option: "Black", sku: "GLOBAL-CAN-24X36", attributes: { wrap: "Black" } });
  assert.deepEqual(parseSelection({ product: "poster", size: "12x18", option: null }).attributes, {});
  for (const bad of [null, { product: "mug", size: "12x18" }, { product: "poster", size: "11x14", option: null },
    { product: "framed", size: "16x24", option: "gold" }, { product: "framed", size: "16x24" }, { product: "poster", size: "16x24", option: "black" }])
    assert.equal(parseSelection(bad), null);
  for (const product of Object.keys(products)) for (const size of Object.keys(sizes)) assert.match(skuFor(product, size), /^GLOBAL-[A-Z]+-\d+X\d+$/);
});

test("proof transforms cover the print, keep orientation and report resolution", () => {
  const exact = proofTransform(1536, 1024, "canvas", "16x24", { width: 4800, height: 7200 });
  assert.equal(exact.orientation, "landscape");
  assert.deepEqual(exact.crop, { x: 0, y: 0, width: 1, height: 1 });
  assert.deepEqual(exact.trimIn, { width: 24, height: 16 });
  assert.deepEqual(exact.printAreaPx, { width: 7200, height: 4800 });
  assert.equal(exact.effectiveDpi, 64);
  assert.equal(exact.bleedIn, products.canvas.bleedIn);

  const square = proofTransform(1000, 1000, "poster", "12x18", { width: 3600, height: 5400 });
  assert.equal(square.crop.width, 1);
  assert.ok(Math.abs(square.crop.height - 2 / 3) < 1e-6 && Math.abs(square.crop.y - 1 / 6) < 1e-6);

  const portrait = proofTransform(1024, 1536, "framed", "24x36", { width: 7200, height: 10800 });
  assert.equal(portrait.orientation, "portrait");
  assert.deepEqual(portrait.trimIn, { width: 24, height: 36 });
  assert.throws(() => proofTransform(0, 10, "poster", "12x18", { width: 1, height: 1 }));
});

test("JPEG dimensions are read from the frame header", () => {
  assert.deepEqual(jpegSize(new Uint8Array(readFileSync("tests/e2e/fixtures/illustration.jpg"))), { width: 1024, height: 1536 });
  assert.equal(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), null);
});

// A Prodigi v5 catalogue variant (GET /catalogue/variants/{sku} → data).
const variant = (overrides = {}) => ({
  id: "GLOBAL-CAN-16X24", sku: "GLOBAL-CAN-16X24", name: "Canvas 16x24",
  dimensions: { width: { mm: 406.4, cm: 40.64, in: 16 }, height: { mm: 609.6, cm: 60.96, in: 24 } },
  printAreas: [{ name: "default", required: true, widthMm: 406.4, heightMm: 609.6, recommendedDpi: 300 }],
  shipsTo: ["Worldwide"],
  attributeOptions: { wrap: ["MirrorWrap", "Black", "White"] },
  ...overrides,
});

test("products are checked against Prodigi's v5 catalogue before they are quoted", () => {
  assert.deepEqual(checkProduct(variant(), "GLOBAL-CAN-16X24", "16x24", { wrap: "black" }),
    { printArea: { width: 4800, height: 7200 }, attributes: { wrap: "Black" } });
  // Single-value options are filled in; names and values match Prodigi's spelling.
  assert.deepEqual(checkProduct(variant({ attributeOptions: { Wrap: ["MirrorWrap", "Black"], glaze: ["Acrylic / Perspex"] } }),
    "global-can-16x24", "16x24", { wrap: "MirrorWrap" }).attributes, { Wrap: "MirrorWrap", glaze: "Acrylic / Perspex" });
  // Millimetres only, a region list, and country codes that include the US all pass.
  assert.ok(checkProduct(variant({ dimensions: { width: { mm: 406.4 }, height: { mm: 609.6 } }, shipsTo: ["US", "GB"] }), "GLOBAL-CAN-16X24", "16x24", { wrap: "Black" }));
  const fails = [
    [variant({ sku: "GLOBAL-CAN-12X18" }), { wrap: "Black" }],
    [variant({ dimensions: { width: { in: 16 }, height: { in: 20 } } }), { wrap: "Black" }],
    [variant(), { wrap: "Gold" }],
    [variant(), { colour: "Black" }],
    [variant(), {}],
    [variant({ attributeOptions: { wrap: ["Black"], glaze: ["Gloss", "Matte"] } }), { wrap: "Black" }],
    [variant({ combinations: [{ attributes: { wrap: "White" } }] }), { wrap: "Black" }],
    [variant({ shipsTo: ["GB", "DE"] }), { wrap: "Black" }],
    [variant({ printAreas: [{ name: "default", widthMm: 406.4, heightMm: 508, recommendedDpi: 300 }] }), { wrap: "Black" }],
    [variant({ printAreas: [] }), { wrap: "Black" }],
    [{}, { wrap: "Black" }],
  ];
  for (const [value, attributes] of fails)
    assert.throws(() => checkProduct(value, "GLOBAL-CAN-16X24", "16x24", attributes), ProductUnavailable);
});

test("order quotes are requested for a ZIP code and read in exact cents", () => {
  assert.deepEqual(parseDeliveryArea(" 17101 ", "PA"), { postalCode: "17101", state: "PA" });
  assert.deepEqual(parseDeliveryArea("99501-1234", "AK"), { postalCode: "99501-1234", state: "AK" });
  for (const [zip, state] of [["1710", "PA"], ["17101", "XX"], ["ABCDE", "PA"], [17101, "PA"], ["17101", "pa"]])
    assert.equal(parseDeliveryArea(zip, state), null);

  assert.deepEqual(quoteRequest("GLOBAL-CAN-24X36", { wrap: "Black" }, 2, "Express", { postalCode: "17101", state: "PA" }), {
    items: [{ catalogueVariantId: "GLOBAL-CAN-24X36", quantity: 2, attributes: { wrap: "Black" }, assets: [{ printArea: "default" }] }],
    shippingAddress: { line1: "Delivery address to follow", townOrCity: "PA", stateOrCounty: "PA", postalOrZipCode: "17101", countryCode: "US" },
    shippingMethod: "express", currencyCode: "USD",
  });

  const usd = amount => ({ amount, currency: "USD" });
  const body = { data: { items: usd("106.40"), shipping: usd("19.99"), tax: usd("0.00"), total: usd("126.39"),
    shippingOptions: [{ method: "express" }], warnings: [{ code: "us_sales_tax_excluded" }] } };
  assert.deepEqual(readQuote(body, "Express"),
    { itemsCostCents: 10640, shippingCostCents: 1999, taxCents: 0, warnings: ["us_sales_tax_excluded"] });
  // The cheapest method was priced instead of the one asked for.
  assert.throws(() => readQuote({ data: { ...body.data, shippingOptions: [{ method: "budget" }] } }, "Express"), ProductUnavailable);
  assert.throws(() => readQuote({ data: { ...body.data, shipping: { amount: "5.00", currency: "GBP" } } }, "Express"), SupplierUnavailable);
  assert.throws(() => readQuote({ data: { items: usd("1.00") } }, "Express"), SupplierUnavailable);
});

test("checkout is off by default and only runs with keys that match the mode", () => {
  const base = { PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "sk_test_x" };
  assert.throws(() => commerceConfig({}), CommerceUnavailable);
  assert.throws(() => commerceConfig({ COMMERCE_MODE: "test" }), CommerceUnavailable);
  assert.throws(() => commerceConfig({ ...base, COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "sk_live_x" }), CommerceUnavailable);
  assert.throws(() => commerceConfig({ ...base, COMMERCE_MODE: "live", PUBLIC_APP_URL: "https://x.test" }), CommerceUnavailable);
  const test = commerceConfig({ ...base, COMMERCE_MODE: "test", PRODIGI_API_BASE: "http://127.0.0.1:1/p/", STRIPE_API_BASE: "http://127.0.0.1:2" });
  assert.equal(test.prodigiBase, "http://127.0.0.1:1/p");
  assert.deepEqual(test.stripeHost, { host: "127.0.0.1", port: 2, protocol: "http" });
  // Prodigi v5: one host; the key prefix picks sandbox or live, and is added when the dashboard key has none.
  assert.equal(commerceConfig({ ...base, COMMERCE_MODE: "test" }).prodigiBase, "https://api.prodigi.com/v5");
  assert.equal(commerceConfig({ ...base, COMMERCE_MODE: "test" }).prodigiKey, "sandbox_p");
  assert.equal(prodigiKeyFor("test", " sandbox_abc "), "sandbox_abc");
  assert.equal(prodigiKeyFor("live", "abc"), "live_abc");
  assert.equal(prodigiKeyFor("test", "live_abc"), null);
  assert.equal(prodigiKeyFor("live", "sandbox_abc"), null);
  assert.equal(prodigiKeyFor("test", "test_abc"), null);
  assert.throws(() => commerceConfig({ ...base, PRODIGI_API_KEY: "live_abc", COMMERCE_MODE: "test" }), /needs a sandbox key/);
  // Live mode ignores stand-in hosts and, while pricing is unconfirmed, refuses to start.
  assert.equal(pricing.pricingConfirmed, false);
  assert.throws(() => commerceConfig({ PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "sk_live_x", COMMERCE_MODE: "live", PUBLIC_APP_URL: "https://x.test" }),
    /confirmed retail pricing/);
});

test("checkout settings are cleaned, and a disabled checkout names the setting at fault without revealing keys", () => {
  const code = (env) => { try { commerceConfig(env); return "ok"; } catch (error) { return error.code; } };
  const message = (env) => { try { commerceConfig(env); return ""; } catch (error) { return error.message; } };
  const keys = { PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "sk_test_secret123" };
  assert.equal(code({ ...keys }), "mode_off");
  assert.equal(code({ ...keys, COMMERCE_MODE: "off" }), "mode_off");
  assert.equal(code({ ...keys, COMMERCE_MODE: "sandbox" }), "mode_invalid");
  // Whitespace, quotes and capitals pasted into a dashboard are tolerated.
  assert.equal(code({ COMMERCE_MODE: ' "Test"\n', PRODIGI_API_KEY: " p\n", STRIPE_SECRET_KEY: "'sk_test_secret123' " }), "ok");
  assert.equal(commerceConfig({ COMMERCE_MODE: "test ", PRODIGI_API_KEY: " p", STRIPE_SECRET_KEY: "sk_test_x\n" }).stripeKey, "sk_test_x");
  assert.equal(code({ COMMERCE_MODE: "test", PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "  " }), "keys_missing");
  assert.match(message({ COMMERCE_MODE: "test" }), /STRIPE_SECRET_KEY and PRODIGI_API_KEY are not set/);
  assert.match(message({ COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "sk_test_x" }), /PRODIGI_API_KEY is not set/);
  assert.equal(code({ ...keys, COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "pk_test_publishable" }), "stripe_key_mode");
  assert.match(message({ ...keys, COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "pk_test_publishable" }), /starts with pk_test_/);
  assert.equal(code({ ...keys, COMMERCE_MODE: "test", PRODIGI_API_KEY: "live_abc" }), "prodigi_key_mode");
  assert.equal(code({ ...keys, COMMERCE_MODE: "test", STRIPE_API_BASE: "not a url" }), "stand_in_invalid");
  for (const env of [{ ...keys, COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "pk_test_publishable" }, { ...keys, COMMERCE_MODE: "test", PRODIGI_API_KEY: "live_secret9" }])
    for (const value of Object.values(env).filter((v) => v.length > 8)) assert.ok(!message(env).includes(value));
  assert.equal(describeKey(undefined), "is not set");
  assert.equal(describeKey("whsec_abc"), "starts with whsec_");
  assert.equal(describeKey("abc"), "has no recognised prefix");
});
