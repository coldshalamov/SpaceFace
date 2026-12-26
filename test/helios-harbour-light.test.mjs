import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { CELL, DEPTH_SPAN, HARBOUR_PATH, ORIGIN, RIGHT, SIDE, SUN, UP, readHarbourStamp }
  from '../src/render/nocturne/harbourStamp.js';

test('the harbour shades the market below the wheel and leaves the open approach in sunlight', async () => {
  const stamp = await readHarbourStamp(readFileSync(new URL('../' + HARBOUR_PATH, import.meta.url)));
  const { data, width, height } = stamp.image;
  assert.equal(width, SIDE);
  assert.equal(height, SIDE);
  assert.equal(stamp.generateMipmaps, false);
  const origin = new Vector3(...ORIGIN);
  function at(x, y, z) {
    const p = new Vector3(x, y, z).sub(origin);
    const tap = dir => Math.floor((p.dot(dir) / DEPTH_SPAN + .5) * SIDE);
    const i = 4 * (tap(RIGHT) + SIDE * tap(UP));
    const shade = (data[i] * 256 + data[i + 1]) / 65535 * DEPTH_SPAN - DEPTH_SPAN/2 - p.dot(SUN);
    const k = Math.floor(p.y / CELL + 32);
    const u = Math.floor(p.x / CELL + 64) + (k % 8) * 128;
    const v = Math.floor(p.z / CELL + 64) + Math.floor(k / 8) * 128;
    return { shade, occlusion: data[4 * (u + v*SIDE) + 2] };
  }
  const market = at(14,10,25), open = at(65,25,0);
  assert.ok(market.shade > 5 && market.occlusion > 160);
  assert.ok(open.shade < 0 && open.occlusion < 32);
  assert.ok(at(0,52,0).shade < 0, 'the sky above the harbour master stays clear');
  let windows = 0;
  for (let i=3; i<data.length; i+=4) if (data[i] > 32) windows++;
  assert.ok(windows > 0 && windows < SIDE * SIDE * .1, 'local light is confined to the working bays');
  stamp.dispose();
});
