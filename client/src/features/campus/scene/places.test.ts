// Where the campus's fixed things stand (places.ts): the belt of trees beyond the road leaves room for the bus stop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { beltSpots, busStop } from "./places.ts";

test("the belt of trees leaves 7 m clear round the bus stop, on a lot of any size", () => {
  for (const half of [42, 51, 60, 78]) {
    const [sx, sz] = busStop(half).pos;
    const spots = beltSpots(half);
    assert.ok(spots.length > 0, "a belt of trees");
    for (const [x, z] of spots) {
      const away = Math.hypot(x - sx, z - sz);
      assert.ok(away >= 7, `a tree ${away.toFixed(1)} m from the stop on a lot ${half * 2} m wide`);
    }
  }
});
