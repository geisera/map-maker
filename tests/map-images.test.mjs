import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

// The on-screen banner: across the right and bottom thirds, semi-transparent, the rest untouched.
for (const [width, height] of [[3504, 2336], [2336, 3504]]) {
  test(`the screen copy of a ${width} × ${height} map carries the diagonal banner`, async () => {
    const { bannerCopy, bannerGeometry, screenLongEdge } = await import("../src/lib/map-images.ts");
    const flat = await sharp({ create: { width, height, channels: 3, background: { r: 200, g: 180, b: 140 } } }).jpeg().toBuffer();
    const marked = await bannerCopy(new Uint8Array(flat));
    const meta = await sharp(marked).metadata();
    assert.equal(Math.max(meta.width, meta.height), screenLongEdge);
    const { data, info } = await sharp(marked).raw().toBuffer({ resolveWithObject: true });
    const at = (x, y) => { const i = (Math.round(y) * info.width + Math.round(x)) * info.channels; return data[i]; };
    const geometry = bannerGeometry(info.width, info.height);
    // On the banner, off the lettering: a quarter of the way along its centre line, nudged off the centre.
    const onBand = { x: geometry.from.x + (geometry.to.x - geometry.from.x) * 0.15 + geometry.across.x * geometry.thickness * 0.35,
      y: geometry.from.y + (geometry.to.y - geometry.from.y) * 0.15 + geometry.across.y * geometry.thickness * 0.35 };
    assert.ok(at(onBand.x, onBand.y) < 200 - 25, "the banner darkens the map");
    assert.ok(at(onBand.x, onBand.y) > 60, "the banner is semi-transparent");
    // The rest of the map is untouched: top-left, top-right corner, bottom-right corner beyond the band.
    for (const [x, y] of [[info.width * 0.25, info.height * 0.25], [info.width * 0.9, info.height * 0.08], [info.width * 0.98, info.height * 0.98]])
      assert.ok(Math.abs(at(x, y) - 200) <= 4, `untouched at ${Math.round(x)},${Math.round(y)}`);
    // The lettering shows near the band's middle: some light pixels along the centre line.
    let light = 0;
    for (let t = 0.3; t <= 0.7; t += 0.005) {
      const x = geometry.from.x + (geometry.to.x - geometry.from.x) * t, y = geometry.from.y + (geometry.to.y - geometry.from.y) * t;
      if (at(x, y) > 200) light++;
    }
    assert.ok(light > 5, "the address is written along the banner");
  });
}

test("the print proof copy is unmarked and preview-size", async () => {
  const { proofCopy, proofLongEdge } = await import("../src/lib/map-images.ts");
  const flat = await sharp({ create: { width: 3504, height: 2336, channels: 3, background: { r: 200, g: 200, b: 200 } } }).jpeg().toBuffer();
  const proof = await proofCopy(new Uint8Array(flat));
  const { data, info } = await sharp(proof).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.equal(Math.max(info.width, info.height), proofLongEdge);
  for (let index = 0; index < data.length; index += 97) assert.ok(Math.abs(data[index] - 200) <= 4, "no banner anywhere");
});
