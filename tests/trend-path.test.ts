import assert from "node:assert/strict";
import { test } from "node:test";
import { trendPath } from "../src/lib/trend-path";

test("chart spacing reflects elapsed time, not reading count", () => {
  const points = [0, 1, 10].map((day) => ({ measuredAt: new Date(day * 86400000), value: 5 }));
  assert.equal(trendPath(points, 0, 10, 108, 18), "M 4.0 9.0 L 14.0 9.0 L 104.0 9.0");
});
test("one reading is a dot, not a continuous trend", () => {
  assert.equal(trendPath([{ measuredAt: new Date(0), value: 5 }], 0, 10, 108, 18), "M 54.0 9.0 L 54.0 9.0");
});
