import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseSelection, pricing, products, sizes, skuFor } from "../src/config/catalog.ts";
import { commerceConfig, CommerceUnavailable } from "../src/lib/commerce.ts";
import { formatCents, retailPrice, toCents } from "../src/lib/pricing.ts";
import { checkProduct, ProductUnavailable } from "../src/lib/prodigi.ts";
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

const details = (overrides = {}) => ({ outcome: "Ok", product: {
  sku: "GLOBAL-CAN-16X24", productDimensions: { width: 16, height: 24, units: "in" },
  attributes: { wrap: ["MirrorWrap", "Black", "White"] },
  variants: [{ attributes: { wrap: "Black" }, shipsTo: ["US"], printAreaSizes: { default: { horizontalResolution: 4800, verticalResolution: 7200 } } }],
  ...overrides,
} });

test("products are checked against Prodigi's details before they are quoted", () => {
  assert.deepEqual(checkProduct(details(), "GLOBAL-CAN-16X24", "canvas", "16x24", { wrap: "Black" }), { width: 4800, height: 7200 });
  assert.deepEqual(checkProduct(details({ productDimensions: { width: 40.64, height: 60.96, units: "cm" } }), "GLOBAL-CAN-16X24", "canvas", "16x24", { wrap: "Black" }), { width: 4800, height: 7200 });
  const fails = [
    [details({ sku: "GLOBAL-CAN-12X18" }), { wrap: "Black" }],
    [details({ productDimensions: { width: 16, height: 20, units: "in" } }), { wrap: "Black" }],
    [details(), { wrap: "Gold" }],
    [details(), {}],
    [details({ variants: [{ attributes: { wrap: "Black" }, shipsTo: ["GB"], printAreaSizes: { default: { horizontalResolution: 4800, verticalResolution: 7200 } } }] }), { wrap: "Black" }],
    [details({ variants: [{ attributes: { wrap: "Black" }, shipsTo: ["US"], printAreaSizes: { default: { horizontalResolution: 4800, verticalResolution: 6000 } } }] }), { wrap: "Black" }],
    [{ outcome: "Ok" }, { wrap: "Black" }],
  ];
  for (const [value, attributes] of fails)
    assert.throws(() => checkProduct(value, "GLOBAL-CAN-16X24", "canvas", "16x24", attributes), ProductUnavailable);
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
  assert.equal(commerceConfig({ ...base, COMMERCE_MODE: "test" }).prodigiBase, "https://api.sandbox.prodigi.com/v4.0");
  // Live mode ignores stand-in hosts and, while pricing is unconfirmed, refuses to start.
  assert.equal(pricing.pricingConfirmed, false);
  assert.throws(() => commerceConfig({ PRODIGI_API_KEY: "p", STRIPE_SECRET_KEY: "sk_live_x", COMMERCE_MODE: "live", PUBLIC_APP_URL: "https://x.test" }),
    /pricing has not been confirmed/);
});
