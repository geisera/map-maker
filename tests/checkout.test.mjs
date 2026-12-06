import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { costRiseAllowed, parseDeliveryArea, parseSelection, pricing, products, sizes, skuFor } from "../src/config/catalog.ts";
import { commerceConfig, CommerceUnavailable, describeKey, prodigiHosts } from "../src/lib/commerce.ts";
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
    { product: "framed", size: "16x24", option: "black" }, { product: "canvas", size: "16x24", option: "gold" }, { product: "poster", size: "16x24", option: "black" }])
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

  const portrait = proofTransform(1024, 1536, "poster", "24x36", { width: 7200, height: 10800 });
  assert.equal(portrait.orientation, "portrait");
  assert.deepEqual(portrait.trimIn, { width: 24, height: 36 });
  assert.throws(() => proofTransform(0, 10, "poster", "12x18", { width: 1, height: 1 }));
});

test("JPEG dimensions are read from the frame header", () => {
  assert.deepEqual(jpegSize(new Uint8Array(readFileSync("tests/e2e/fixtures/illustration.jpg"))), { width: 1024, height: 1536 });
  assert.equal(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), null);
});

// Prodigi v4.0 product details (GET /products/{sku} → product).
const variant = (overrides = {}) => ({
  sku: "GLOBAL-CAN-16X24", description: "Canvas 16x24",
  productDimensions: { width: 16, height: 24, units: "in" },
  attributes: { wrap: ["MirrorWrap", "Black", "White"] },
  printAreas: { default: { required: true } },
  variants: ["MirrorWrap", "Black", "White"].map(wrap => ({
    attributes: { wrap }, shipsTo: ["US", "GB"], printAreaSizes: { default: { horizontalResolution: 4800, verticalResolution: 7200 } },
  })),
  ...overrides,
});

test("products are checked against Prodigi's v4 product details before they are quoted", () => {
  assert.deepEqual(checkProduct(variant(), "GLOBAL-CAN-16X24", "16x24", { wrap: "black" }),
    { printArea: { width: 4800, height: 7200 }, attributes: { wrap: "Black" } });
  // Single-value options are filled in; names and values match Prodigi's spelling.
  assert.deepEqual(checkProduct(variant({ attributes: { Wrap: ["MirrorWrap", "Black"], glaze: ["Acrylic / Perspex"] },
    variants: [{ attributes: { Wrap: "MirrorWrap" }, shipsTo: ["US"], printAreaSizes: { default: { horizontalResolution: 4800, verticalResolution: 7200 } } }] }),
    "global-can-16x24", "16x24", { wrap: "MirrorWrap" }).attributes, { Wrap: "MirrorWrap", glaze: "Acrylic / Perspex" });
  // Dimensions in centimetres pass.
  assert.ok(checkProduct(variant({ productDimensions: { width: 40.64, height: 60.96, units: "cm" } }), "GLOBAL-CAN-16X24", "16x24", { wrap: "Black" }));
  const fails = [
    [variant({ sku: "GLOBAL-CAN-12X18" }), { wrap: "Black" }],
    [variant({ productDimensions: { width: 16, height: 20, units: "in" } }), { wrap: "Black" }],
    [variant({ productDimensions: { width: 16, height: 24 } }), { wrap: "Black" }],
    [variant(), { wrap: "Gold" }],
    [variant(), { colour: "Black" }],
    [variant(), {}],
    [variant({ attributes: { wrap: ["Black"], glaze: ["Gloss", "Matte"] } }), { wrap: "Black" }],
    [variant({ variants: variant().variants.filter(item => item.attributes.wrap !== "Black") }), { wrap: "Black" }],
    [variant({ variants: variant().variants.map(item => ({ ...item, shipsTo: ["GB", "DE"] })) }), { wrap: "Black" }],
    [variant({ variants: variant().variants.map(item => ({ ...item, printAreaSizes: { default: { horizontalResolution: 4800, verticalResolution: 6000 } } })) }), { wrap: "Black" }],
    [variant({ variants: variant().variants.map(item => ({ ...item, printAreaSizes: {} })) }), { wrap: "Black" }],
    [{}, { wrap: "Black" }],
  ];
  for (const [value, attributes] of fails)
    assert.throws(() => checkProduct(value, "GLOBAL-CAN-16X24", "16x24", attributes), ProductUnavailable);
});

test("quotes are requested for US delivery and read in exact cents", () => {
  assert.deepEqual(parseDeliveryArea(" 17101 ", "PA"), { postalCode: "17101", state: "PA" });
  assert.deepEqual(parseDeliveryArea("99501-1234", "AK"), { postalCode: "99501-1234", state: "AK" });
  for (const [zip, state] of [["1710", "PA"], ["17101", "XX"], ["ABCDE", "PA"], [17101, "PA"], ["17101", "pa"]])
    assert.equal(parseDeliveryArea(zip, state), null);

  assert.deepEqual(quoteRequest("GLOBAL-CAN-24X36", { wrap: "Black" }, 2, "Express"), {
    shippingMethod: "Express", destinationCountryCode: "US", currencyCode: "USD",
    items: [{ sku: "GLOBAL-CAN-24X36", copies: 2, attributes: { wrap: "Black" }, assets: [{ printArea: "default" }] }],
  });

  const usd = amount => ({ amount, currency: "USD" });
  const body = { outcome: "Created", quotes: [
    { shipmentMethod: "Budget", costSummary: { items: usd("106.40"), shipping: usd("5.99") } },
    { shipmentMethod: "Express", costSummary: { items: usd("106.40"), shipping: usd("19.99") } },
  ] };
  assert.deepEqual(readQuote(body, "Express"), { itemsCostCents: 10640, shippingCostCents: 1999, taxCents: 0, warnings: [] });
  assert.equal(readQuote({ quotes: [{ shipmentMethod: "Express", costSummary: { items: usd("1.00"), shipping: usd("2.00"), totalTax: usd("0.31") } }] }, "Express").taxCents, 31);
  assert.throws(() => readQuote({ quotes: [body.quotes[0]] }, "Express"), ProductUnavailable);
  assert.throws(() => readQuote({ quotes: [{ shipmentMethod: "Express", costSummary: { items: usd("1.00"), shipping: { amount: "5.00", currency: "GBP" } } }] }, "Express"), SupplierUnavailable);
  assert.throws(() => readQuote({ quotes: [{ shipmentMethod: "Express", costSummary: { items: usd("1.00") } }] }, "Express"), SupplierUnavailable);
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
  // Prodigi v4.0: the mode picks the sandbox or production host; the key is sent as given.
  assert.deepEqual(prodigiHosts, { test: "https://api.sandbox.prodigi.com/v4.0", live: "https://api.prodigi.com/v4.0" });
  assert.equal(commerceConfig({ ...base, COMMERCE_MODE: "test" }).prodigiBase, "https://api.sandbox.prodigi.com/v4.0");
  assert.equal(commerceConfig({ ...base, COMMERCE_MODE: "test", PRODIGI_API_KEY: " test_abc\n" }).prodigiKey, "test_abc");
  // Live mode uses the production Prodigi host, ignores stand-in hosts and needs PUBLIC_APP_URL.
  assert.deepEqual(pricing, { unitMarkupCents: 1500, pricingConfirmed: true });
  const live = commerceConfig({ PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "sk_live_x", COMMERCE_MODE: "live", PUBLIC_APP_URL: "https://worldbuildermaps.com/",
    PRODIGI_API_BASE: "http://127.0.0.1:1", STRIPE_API_BASE: "http://127.0.0.1:2" });
  assert.equal(live.prodigiBase, "https://api.prodigi.com/v4.0");
  assert.equal(live.stripeHost, null);
  assert.equal(live.appUrl, "https://worldbuildermaps.com");
  assert.throws(() => commerceConfig({ PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "sk_live_x", COMMERCE_MODE: "live" }), /PUBLIC_APP_URL/);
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
  assert.equal(code({ ...keys, COMMERCE_MODE: "test", STRIPE_API_BASE: "not a url" }), "stand_in_invalid");
  for (const env of [{ ...keys, COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "pk_test_publishable" }, { ...keys, COMMERCE_MODE: "test", STRIPE_SECRET_KEY: "sk_live_secret9" }])
    for (const value of Object.values(env).filter((v) => v.length > 8)) assert.ok(!message(env).includes(value));
  assert.equal(describeKey(undefined), "is not set");
  assert.equal(describeKey("whsec_abc"), "starts with whsec_");
  assert.equal(describeKey("abc"), "has no recognised prefix");
});

test("a small rise in Prodigi's cost is absorbed; a larger one is not", () => {
  // The first sandbox order rose by 3 cents on $34.70.
  assert.ok(costRiseAllowed(3470, 3473));
  assert.ok(costRiseAllowed(3470, 3570));
  assert.ok(!costRiseAllowed(3470, 3571));
  // 2% of $100 is $2, which is more than $1.
  assert.ok(costRiseAllowed(10000, 10200));
  assert.ok(!costRiseAllowed(10000, 10201));
  assert.ok(costRiseAllowed(3470, 3000));
});

test("a ZIP code gives its state, and territories, military and malformed codes give none", async () => {
  const { stateForZip } = await import("../src/lib/zip.ts");
  const cases = { "17101": "PA", "10001": "NY", "00501": "NY", "02108": "MA", "05501": "MA", "05401": "VT", "20001": "DC",
    "20166": "VA", "20500": "DC", "56901": "DC", "73301": "TX", "88510": "TX", "73102": "OK", "90210": "CA", "96813": "HI",
    "99501": "AK", "83702": "ID", "89501": "NV", "39201": "MS", "39813": "GA", "34102": "FL", "17101-1234": "PA" };
  for (const [zip, state] of Object.entries(cases)) assert.equal(stateForZip(zip), state, zip);
  for (const zip of ["00901", "09012", "96910", "34001", "1710", "abcde", ""]) assert.equal(stateForZip(zip), null, zip);
});

test("a quote request without a delivery speed asks Prodigi for every speed", async () => {
  const { quoteRequest } = await import("../src/lib/prodigi.ts");
  const { transitDays, products, sizes, skuFor } = await import("../src/config/catalog.ts");
  assert.equal("shippingMethod" in quoteRequest("GLOBAL-FAP-12X18", {}, 1), false);
  assert.equal(quoteRequest("GLOBAL-FAP-12X18", {}, 1, "Express").shippingMethod, "Express");
  // Every SKU on sale has transit days for every speed.
  for (const product of Object.keys(products)) for (const size of Object.keys(sizes)) {
    assert.deepEqual(Object.keys(transitDays[skuFor(product, size)]).sort(), ["Budget", "Express", "Standard"]);
    assert.deepEqual(transitDays[skuFor(product, size)].Standard, [4, 6]);
    assert.deepEqual(transitDays[skuFor(product, size)].Budget, [6, 10]);
  }
});
