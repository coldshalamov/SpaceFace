import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  FOUNDRY_EVENT_CAP,
  foundryGroundEventSpec,
} from '../src/render/arenaSets/foundryEventLight.js';
import { eventPass as createFoundryEventLight } from './fixtures/foundryEventPass.mjs';
import { createFoundryOccupancy } from '../src/render/arenaSets/foundryOccupancy.js';

function sourceFor(spec, x = 0, z = 0, priority = 3) {
  return { ground: spec, priority, intensity: 1, position: { x, z } };
}

function registry(sources) {
  return { sources };
}

function centrePixel(field) {
  return field.sample(0, 0);
}

test('the arrival lens sees light under the distant pilot and the muzzle, including a shifted hall origin', t => {
  const field = createFoundryEventLight();
  t.after(() => field.dispose());
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 2000);
  camera.position.set(988, 192, -2514);
  camera.lookAt(988, 0, -2214);
  camera.updateMatrixWorld();
  const toHall = new THREE.Matrix4().makeTranslation(-1024, 0, 2048);
  const pilot = sourceFor(foundryGroundEventSpec('pilot_feed'), 1024, -2048);
  const gun = sourceFor(foundryGroundEventSpec('muzzle'), 1040, -2048);
  field.warm();
  const result = field.update(1 / 60, registry([pilot, gun]), camera, toHall);
  assert.equal(result.uploaded, true, 'the eye itself would put both sources outside the map');
  assert.ok(Math.abs(result.centerZ + 128) <= 8);
  assert.ok(centrePixel(field)[2] > 1.6 && field.sample(16, 0)[0] > 0.35);
  // The normalized texture lookup for a snapped sample must land on a
  // texel centre. Half a texel would displace the highlight four units.
  const { x, y, z, w } = field.rect;
  const { width, height } = field.texture.image;
  assert.ok(Math.abs((-x * z * width) % 1 - .5) < 1e-6);
  assert.ok(Math.abs((-y * w * height) % 1 - .5) < 1e-6);
  camera.lookAt(988, 192, -3000);
  camera.position.y = 6;
  camera.updateMatrixWorld();
  const away = field.update(.02, registry([pilot, gun]), camera, toHall);
  assert.ok(Math.abs(away.centerZ + 466) < 64, 'a grazing view still covers the near floor');
  assert.deepEqual(centrePixel(field), [0, 0, 0]);
  const solo = field.update(0, registry([pilot]), null, toHall);
  assert.deepEqual([solo.centerX, solo.centerZ], [0, 0], 'the hall transform applies once');
});

test('Foundry event splats warm the deck immediately and fade out', () => {
  const field = createFoundryEventLight();
  const spec = foundryGroundEventSpec('explosion', null, { distance: 100 });
  const sources = [sourceFor(spec)];
  const camera = { position: { x: 0, z: 0 } };

  field.warm();
  const version = field.texture.version;
  assert.ok(field.texture.isRenderTargetTexture);
  const first = field.update(0, registry(sources), camera, null);
  assert.equal(first.active, 1);
  assert.equal(first.uploaded, true);
  const [r, g, b] = centrePixel(field);
  assert.ok(Math.abs(r - 1.2) < 0.01 && Math.abs(g - 1.2 * 210 / 255) < 0.01 && Math.abs(b - 1.2 * 160 / 255) < 0.01,
    `the splat map is half float and does not clip: one 1.2 blast reads 1.2 times its colour, got ${[r, g, b]}`);

  field.update(spec.ttl * 0.5, registry(sources), camera, null);
  const halfway = centrePixel(field);
  assert.ok(Math.abs(halfway[0] - r * 0.5) < 1e-5, `the kill splat fades inside its ttl, got ${halfway[0]}`);

  field.update(spec.ttl, registry(sources), camera, null);
  assert.deepEqual(centrePixel(field), [0, 0, 0]);
  const quiet = field.update(1 / 60, registry([]), camera, null);
  assert.equal(field.texture.version, version, 'lighting never publishes a CPU texture');
  assert.equal(quiet.uploaded, false, 'a quiet field does not upload every frame');
  field.dispose();
});

test('Foundry event admission excludes decorative and sustained light kinds', () => {
  assert.equal(foundryGroundEventSpec('thrust', null, { distance: 140 }), null);
  assert.equal(foundryGroundEventSpec('tether', null), null, 'no persistent wash under a swing');
  const cut = foundryGroundEventSpec('tether', 'release', { distance: 168 });
  assert.ok((cut.colorHex & 255) > (cut.colorHex >> 16) && cut.radius > 80 && cut.ttl <= 0.32);
  const blast = foundryGroundEventSpec('explosion', 'burst');
  assert.ok((blast.colorHex & 255) < (blast.colorHex >> 16), 'a burning charge spills amber');
  assert.equal(foundryGroundEventSpec('cue', null, { distance: 120 }), null);
  assert.equal(foundryGroundEventSpec('collision', null, { distance: 120 }), null,
    'ordinary collisions stay out; the crush severity names the deck event');
  const crush = foundryGroundEventSpec('collision', 'crush', { distance: 160 });
  assert.equal(crush.colorHex, 0xffb070);
  assert.equal(crush.radius, 80);
  assert.equal(crush.intensity, 1.4);
  assert.equal(crush.ttl, 0.2);
  assert.equal(foundryGroundEventSpec('explosion', 'beat', { distance: 130, groundSize: 'small-kill' }).radius, 55);
  assert.equal(foundryGroundEventSpec('explosion', 'beat-rupture', { distance: 180, groundSize: 'large-kill' }).radius, 110);
  assert.equal(foundryGroundEventSpec('explosion', 'beat', { distance: 130, groundSize: 'small-kill', intensityScale: 0.5 }).intensity, 0.6);
});

test('Foundry event splats cap at the weakest-evicted bound', () => {
  const field = createFoundryEventLight();
  const sources = [];
  for (let i = 0; i < FOUNDRY_EVENT_CAP + 1; i++) {
    sources.push(sourceFor(foundryGroundEventSpec('explosion', null, { distance: 100 }), i * 4, 0));
  }
  const result = field.update(0, registry(sources), { position: { x: 0, z: 0 } }, null);
  assert.equal(result.active, FOUNDRY_EVENT_CAP);
  field.dispose();
});

test('buried and distant flashes leave room for visible pools and clear the deck only once', t => {
  const field = createFoundryEventLight();
  const grid = createFoundryOccupancy({ minX: -200, minZ: -200, maxX: 200, maxZ: 200, width: 80, height: 80 });
  t.after(() => { field.dispose(); grid.dispose(); });
  grid.setStatic([[112, 0, 10, 10]]);
  grid.flush();
  field.setOccupancy(grid);
  field.warm();
  const hidden = Array.from({ length: FOUNDRY_EVENT_CAP }, (_, i) =>
    sourceFor(foundryGroundEventSpec('explosion', 'capital'), i % 2 ? 112 : 900));
  const muzzle = sourceFor(foundryGroundEventSpec('muzzle'));
  const frame = (sources, x = 0) => field.update(0, registry(sources), { position: { x, z: 0 } }, null);
  frame([...hidden, muzzle]);
  assert.ok(centrePixel(field)[0] > 0.34, 'the weaker muzzle flash still lights the deck');
  assert.equal(frame(hidden).uploaded, true, 'erase the last visible flash');
  assert.deepEqual(centrePixel(field), [0, 0, 0]);
  assert.equal(frame(hidden).uploaded, false, 'the empty target is already clear');
  assert.equal(frame(hidden, 904).uploaded, true, 'a pan picks up the still-live explosions');
  assert.ok(field.sample(904, 0)[0] > 1);
});

test('a kill flashes the deck once, not again every ttl while its light slot decays', () => {
  const field = createFoundryEventLight();
  const spec = foundryGroundEventSpec('explosion', null, { distance: 100 });
  const sources = [sourceFor(spec)];
  const camera = { position: { x: 0, z: 0 } };
  let wentDark = false;
  for (let frame = 0; frame < 40; frame++) {
    field.update(1 / 60, registry(sources), camera, null);
    const red = centrePixel(field)[0];
    if (wentDark) assert.equal(red, 0, `frame ${frame} re-lit the deck after the splat faded`);
    if (red === 0) wentDark = true;
  }
  assert.ok(wentDark, 'the splat fades out inside 40 frames');
  field.dispose();
});

test('the splat map is half float and does not clip: eight overlapping hot blasts exceed the old 2.0 ceiling', () => {
  const field = createFoundryEventLight();
  assert.equal(field.texture.type, THREE.HalfFloatType, 'the splat map is RGBA16F');
  const big = { colorHex: 0xffffff, intensity: 1.6, ttl: 1, radius: 60 };
  const sources = Array.from({ length: 8 }, () => sourceFor({ ...big }));
  field.update(0, registry(sources), { position: { x: 0, z: 0 } }, null);
  const [r] = centrePixel(field);
  assert.ok(r > 10, `eight 1.6 blasts stack to about 12.8 at the centre instead of clipping at 2.0, got ${r}`);
  field.dispose();
});

test('a pool stops at a wall: texels behind a solid row stay dark, texels in front keep their falloff', () => {
  const field = createFoundryEventLight();
  const wallZ = 40; // a solid row of cells 40 WU south of the source, across the whole map
  const grid = { minX: -400, minZ: -400, maxX: 400, maxZ: 400, width: 200, height: 200 };
  const occupancy = createFoundryOccupancy(grid);
  occupancy.setStatic([[0, wallZ, 400, 4, 0]]);
  occupancy.flush();
  field.setOccupancy(occupancy);
  const spec = { colorHex: 0xffffff, intensity: 1, ttl: 5, radius: 100 };
  field.update(0, registry([sourceFor(spec)]), { position: { x: 0, z: 0 } }, null);
  const texel = dz => field.sample(0, dz * 8)[0];
  assert.ok(texel(-3) > 0.1, 'in front of the wall (the source side) the pool keeps its usual falloff');
  assert.equal(texel(7), 0, 'behind the wall row (56 WU out) nothing arrives from this source');
  field.dispose();

  const inside = createFoundryEventLight();
  const everywhere = createFoundryOccupancy({ minX: -400, minZ: -400, maxX: 400, maxZ: 400, width: 200, height: 200 });
  everywhere.setStatic([[0, 0, 400, 400, 0]]);
  everywhere.flush();
  inside.setOccupancy(everywhere);
  inside.warm();
  const result = inside.update(0, registry([sourceFor(spec)]), { position: { x: 0, z: 0 } }, null);
  assert.equal(inside.sample(0, 0)[0], 0, 'a source inside a solid is dropped entirely');
  assert.equal(result.active, 1);
  assert.equal(result.uploaded, false, 'a buried source does not repaint the cleared field');
  inside.dispose();
});

test('fire keeps the deck lit: a sustained furnace splat outlives 600 frames, a muzzle flash fades inside its ttl, one source is one splat', () => {
  const field = createFoundryEventLight();
  field.setSustained([{ x: 0, z: 0, radius: 80, colorHex: 0xff8439, intensity: 0.4 }]);
  const camera = { position: { x: 0, z: 0 } };
  for (let frame = 0; frame < 600; frame++) field.update(1 / 60, registry([]), camera, null);
  assert.ok(centrePixel(field)[0] > 0.3, 'a furnace mouth is still lit after ten seconds: sustained splats never age out');
  field.setSustainedGain(2);
  field.update(1 / 60, registry([]), camera, null);
  assert.ok(centrePixel(field)[0] > 0.7, 'the live gain (the flare dial) swells a sustained splat');
  field.setSustained([]);

  const muzzle = foundryGroundEventSpec('muzzle', null, { distance: 80 });
  const slag = foundryGroundEventSpec('slag', null, { distance: 80 });
  assert.ok(muzzle && slag, 'muzzle and slag are deck event kinds');
  assert.ok(muzzle.ttl === 0.12 && muzzle.intensity === 0.35 && muzzle.radius <= 60, 'a muzzle flash is short and small');
  const spit = foundryGroundEventSpec('slagSpit', null, { distance: 100 });
  assert.ok(spit && spit.ttl === 0.5 && (spit.colorHex >> 16) === 0xff, 'a slag spit is an orange half-second pool');
  field.pulse(0, 0, spit);
  assert.equal(field.update(0, registry([]), camera, null).active, 1, 'a furnace spit pulse writes one splat');
  field.update(0.6, registry([]), camera, null);
  assert.equal(centrePixel(field)[0], 0, 'the spit pool is gone after its ttl');
  const lowPriority = { ground: muzzle, priority: 2, intensity: 1, position: { x: 0, z: 0 } };
  const result = field.update(0, registry([lowPriority]), camera, null);
  assert.equal(result.active, 1, 'one source writes exactly one splat, whatever its priority');
  field.update(muzzle.ttl * 1.5, registry([lowPriority]), camera, null);
  assert.equal(centrePixel(field)[0], 0, 'the muzzle splat is gone after its ttl');
  field.dispose();
});

test('the haul lights the deck: a white weld for four frames, and a burst bluer than it is red', () => {
  const weld = foundryGroundEventSpec('haul_weld', undefined, { distance: 90 });
  assert.deepEqual(weld, { colorHex: 0xffffff, intensity: 0.9, ttl: 0.06, radius: 44 });
  const burst = foundryGroundEventSpec('haul_burst', undefined, { distance: 420 });
  assert.deepEqual(burst, { colorHex: 0x9fd2ff, intensity: 1.8, ttl: 0.35, radius: 110 });
  const field = createFoundryEventLight();
  const sources = registry([sourceFor(burst)]), camera = { position: { x: 0, z: 0 } };
  field.update(0, sources, camera, null);
  const [r, g, b] = centrePixel(field);
  assert.ok(b > g && g > r && r > 0, `blue-white, got ${[r, g, b]}`);
  field.update(0.36, sources, camera, null);
  assert.deepEqual(centrePixel(field), [0, 0, 0]);
  field.dispose();
});
