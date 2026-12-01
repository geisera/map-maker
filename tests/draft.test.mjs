import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings, downloadName, isJpeg, isUuid, parseSettings, parseTitle } from "../src/lib/draft.ts";

test("draft settings accept saved framing and reject out-of-range values", () => {
  const saved = { turns: 3, framing: "portrait", crop: { top: 10, right: 5, bottom: 20, left: 0 }, directions: "Blue water." };
  assert.deepEqual(parseSettings(saved), saved);
  assert.deepEqual(parseSettings(defaultSettings), defaultSettings);
  for (const invalid of [
    null, [], { ...saved, turns: 4 }, { ...saved, turns: 1.5 }, { ...saved, framing: "panorama" },
    { ...saved, directions: "x".repeat(801) }, { ...saved, crop: { ...saved.crop, top: -1 } },
    { ...saved, crop: { ...saved.crop, left: 91 } }, { ...saved, crop: { top: 50, bottom: 50, left: 0, right: 0 } },
    { ...saved, crop: { ...saved.crop, right: "5" } }, { ...saved, crop: { ...saved.crop, top: Number.NaN } },
  ]) assert.equal(parseSettings(invalid), null);
});

test("titles, file names and identifiers are sanitized", () => {
  assert.equal(parseTitle("  Reed\u0000water.png "), "Reedwater.png");
  assert.equal(parseTitle(42), "");
  assert.equal(parseTitle("x".repeat(300)).length, 200);
  assert.equal(downloadName("Reed water/../map.png", "v2-illustrated"), "Reed-water-..-map-v2-illustrated.jpg");
  assert.equal(downloadName('"";', "original"), "map-original.jpg");
  assert.ok(isUuid(crypto.randomUUID()));
  assert.ok(!isUuid("1 or 1=1"));
});

test("only JPEG signatures are accepted", () => {
  assert.ok(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])));
  assert.ok(!isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])));
  assert.ok(!isJpeg(new Uint8Array([0xff, 0xd8])));
});
