import test from 'node:test';
import { readFileSync } from "node:fs";
import assert from 'node:assert/strict';
import { hazardArcAccessPolicy } from '../src/render/vfx/hazardArcVfx.js';

test('reduce-flashing dims the arcs but keeps them moving; reduce-motion is the reverse', () => {
  assert.deepEqual(hazardArcAccessPolicy({ reducedFlash: true }), { motionReduced: false, flashReduced: true });
  assert.deepEqual(hazardArcAccessPolicy({ reducedMotion: true }), { motionReduced: true, flashReduced: false });
  assert.deepEqual(hazardArcAccessPolicy({}), { motionReduced: false, flashReduced: false });
  assert.deepEqual(hazardArcAccessPolicy(null), { motionReduced: false, flashReduced: false });
});

test("call sites: motion flag drives bolts and swirls, dim drives glow only", () => {
  const src = readFileSync(new URL("../src/render/vfx/hazardArcVfx.js", import.meta.url), "utf8");
  assert.match(src, /tickBolts\(f, now, motionReduced\)/);
  assert.match(src, /tickCoil\(root, now, motionReduced, dim,/);
  assert.match(src, /[(]dim [?] 2[.]2 : 1[)]/);
});
