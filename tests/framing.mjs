import assert from "node:assert/strict";
import test from "node:test";
import { centeredFrame, frameRatios } from "../src/lib/framing.ts";

test("fixed frames retain the center and fit both orientations", () => {
  for (const [width, height] of [[800, 1200], [1200, 800], [500, 500]]) {
    for (const ratio of Object.values(frameRatios)) {
      const crop = centeredFrame(width, height, ratio);
      assert.equal(crop.left, crop.right);
      assert.equal(crop.top, crop.bottom);
      assert.equal(Math.min(crop.top, crop.left), 0);
      const result = width * (100 - 2 * crop.left) / (height * (100 - 2 * crop.top));
      assert.ok(Math.abs(result - ratio) < 1e-10);
    }
  }
});
