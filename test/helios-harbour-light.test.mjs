import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { stationSightlineDip } from '../src/render/cameraClearanceGuard.js';
import { APPROACH_YAW, bindHarbourRoof, CELL, DEPTH_SPAN, HARBOUR_PATH, ORIGIN, RIGHT, SIDE, SUN, UP, readHarbourStamp }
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

test('Helios clears only the steel along the actual flight path, including a translated berth', async () => {
  const stamp = await readHarbourStamp(readFileSync(new URL('../' + HARBOUR_PATH, import.meta.url)));
  const station = new Group(), market = new Group();
  station.position.set(1280, 0, -420);
  market.position.x = 1.875;
  market.rotation.y = APPROACH_YAW;
  bindHarbourRoof(market, 1.44237, stamp.userData.harbourRoof);
  station.add(market);
  const data = station.userData;
  data.kind = 'station';
  data.cameraClearanceBox = {
    assetState:'', compositionId:'', posX:1280, posY:0, posZ:-420, box:{maxY:76.6254},
  };
  const above = (x,z) => stationSightlineDip(station,
    {x:1280+x, y:145, z:-420+z}, {x:1280+x, y:0, z:-420+z}, 8);
  assert.equal(above(98,-70), 0, 'the open ingress ahead of the wheel is empty');
  assert.ok(above(33,-22)>47 && above(33,-22)<56, 'only the lower market crosses this lane');
  assert.ok(above(52,-36)>84, 'the high spur still fully clears the hull');
  assert.ok(stationSightlineDip(station, {x:1290, y:22, z:-421}, {x:1378, y:0, z:-490}, 8)>60,
    'the high spur counts between ship and camera as well as at either endpoint');
  const before = data.cameraRoof(1313,-442);
  station.position.add(new Vector3(-400,-39,180));
  assert.equal(data.cameraRoof(913,-262),before-39);
  const spare = new Group();
  spare.add(market);
  assert.equal(data.cameraRoof, undefined, 'a released boundary reverts to the ordinary query');
  assert.equal(typeof spare.userData.cameraRoof, 'function');
  stamp.dispose();
});
