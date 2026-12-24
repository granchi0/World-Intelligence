import test from "node:test";
import assert from "node:assert/strict";
import { briefingSlot } from "../src/util";

test("briefing windows are only recognized near their local schedule", () => {
  assert.equal(briefingSlot(6, 45), "0645");
  assert.equal(briefingSlot(14, 2), "1400");
  assert.equal(briefingSlot(19, 0), "1900");
  assert.equal(briefingSlot(7, 0), null);
  assert.equal(briefingSlot(14, 20), null);
});
