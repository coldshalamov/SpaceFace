import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { FOUNDRY_BILLET } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_GATE_BACK_X, FOUNDRY_GATEHOUSE, FOUNDRY_HALL_HALF_Z } from '../src/data/foundryHall.js';
import { STEEL, steelSheetUv } from '../src/render/arenaSets/foundrySteelSheet.js';
import { createFoundryEscapementGeometry } from '../src/render/arenaSets/foundryEscapementGeometry.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { foundryCoreColor } from '../src/render/look.js';
import {
  FOUNDRY_GRATE_TOP_Y, FOUNDRY_LEVEL_PLAN, FOUNDRY_WALL_EDGE_H, FOUNDRY_WALL_FOOT_H, LEVEL_COLORS, buildFoundryLevelRows,
  foundryOccupancyBoxes,
} from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { eventPass } from './fixtures/foundryEventPass.mjs';
import { createFoundryOccupancy } from '../src/render/arenaSets/foundryOccupancy.js';
import {
  FOUNDRY_DECK_FILL_RATIO, FOUNDRY_HEMI_FILL, FOUNDRY_HEMI_GROUND, FOUNDRY_HEMI_SKY,
  FOUNDRY_HALL_LIGHTS_STRIPPED, FOUNDRY_LIGHT_RAMP, FOUNDRY_POOL_PEAK_IRRADIANCE,
  createFoundryStoredLight, makeFoundryStoredLightMaterial,
} from '../src/render/arenaSets/foundryStoredLightMaterial.js';
import {
  FOUNDRY_DECK_ALBEDO_LINEAR, FOUNDRY_GRATING_ALBEDO_LINEAR, FOUNDRY_GROUT_ALBEDO_LINEAR, FOUNDRY_WORN_STEEL_MEAN,
  createFoundrySet, foundryDeckAlbedoFinishes,
} from '../src/render/arenaSets/foundrySet.js';

const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('the Escapement carries a full steel surface down every tooth, spoke and hub', t => {
  const gear = createFoundryEscapementGeometry();
  t.after(() => gear.dispose());
  const uv = gear.attributes.foundryIsland;
  for (let i = 0; i < gear.index.count; i += 3) {
    const [a, b, c] = gear.index.array.subarray(i, i + 3);
    const area2 = (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a))
      - (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a));
    assert.ok(Math.abs(area2) > 1e-9, `triangle ${i / 3} must cover more than a line on the steel sheet`);
  }
});

function lighting(t) {
  const bake = {
    minX: -40, minZ: -40, maxX: 40, maxZ: 40, width: 2, height: 2, layers: new Uint8Array(16),
  };
  return createFoundryStoredLight(bake, texture => { t.after(() => texture.dispose()); return texture; });
}

test('the deck is never black: the cool fill is at least 18 percent of the brightest pool', () => {
  assert.ok(FOUNDRY_HEMI_FILL >= FOUNDRY_DECK_FILL_RATIO * FOUNDRY_POOL_PEAK_IRRADIANCE,
    'fill irradiance must be at least 18 percent of the pool peak so unlit deck reads as steel');
  assert.ok(FOUNDRY_HEMI_SKY[2] > FOUNDRY_HEMI_SKY[0], 'the shadow fill is cool (bluer than red)');
  const cool = FOUNDRY_HEMI_SKY[2] / FOUNDRY_HEMI_SKY[0];
  assert.ok(FOUNDRY_HEMI_SKY[0] < FOUNDRY_HEMI_SKY[1] && FOUNDRY_HEMI_SKY[1] < FOUNDRY_HEMI_SKY[2]
    && cool > 1.5 && cool < 2.5, `a blue-grey clerestory, with red detail left in shadow (${cool})`);
  assert.ok(FOUNDRY_LIGHT_RAMP.fire.high[0] > FOUNDRY_LIGHT_RAMP.fire.high[2], 'the key pools are warm');
  assert.ok(lum(FOUNDRY_HEMI_GROUND) < lum(FOUNDRY_HEMI_SKY), 'the floor bounce is darker than the fill from above');
});

test('structure the pilot steers around is authored a step above the deck, hazard trim higher still', () => {
  const albedo = key => lum(new THREE.Color(LEVEL_COLORS[key]).toArray());
  for (const key of ['wall', 'wallDark', 'cap', 'leaf', 'pressBase', 'pressTop', 'concrete', 'pillarCap', 'bed']) {
    assert.ok(albedo(key) > FOUNDRY_DECK_ALBEDO_LINEAR, `${key} stands off the plate`);
  }
  for (const key of ['wall', 'wallDark', 'leaf', 'pressBase']) {
    assert.ok(albedo('hazard') > albedo(key), `hazard paint outshines ${key}`);
  }
});

test('deck albedo reads as worn steel in the dark: plating 0.10 to 0.14 linear once the worn map multiplies it', () => {
  const finishes = foundryDeckAlbedoFinishes();
  const mean = finishes.reduce((sum, hex) => {
    const c = new THREE.Color(hex);
    return sum + lum([c.r, c.g, c.b]);
  }, 0) / finishes.length;
  const plate = mean * FOUNDRY_WORN_STEEL_MEAN;
  assert.ok(plate >= 0.10 && plate <= 0.14, `plate luminance ${plate} stays within 0.10 to 0.14 of ${FOUNDRY_DECK_ALBEDO_LINEAR}`);
});

test('Foundry work lights sit below warnings and the crane hands off the same hot-edged billet', async t => {
  const set = createFoundrySet(new THREE.Scene());
  t.after(() => set.dispose());
  await set.ready;
  const find = name => set.root.getObjectByName('Foundry ' + name);
  const workMesh = find('work-lamp lenses');
  const warningMesh = find('blast door lamps');
  assert.equal(workMesh.material, warningMesh.material, 'work and warning lenses share the one unlit material');
  for (const name of ['bank marker lenses', 'press lamps', 'press tell bars', 'live hearth and mouths', 'escapement pit']) {
    assert.equal(find(name).material, workMesh.material, `${name} shares the one unlit material`);
  }
  const lensTint = mesh => new THREE.Color().fromBufferAttribute(mesh.geometry.attributes.color, 4)
    .multiplyScalar(1 / 2.85).multiply(mesh.material.color);
  const work = lensTint(workMesh);
  const warning = lensTint(warningMesh);
  const core = foundryCoreColor();
  assert.ok(work.r < 1 && warning.r > 1 && core.r > warning.r);
  const drop = find('billet drop zone');
  assert.equal(drop.material.customProgramCacheKey(), warningMesh.material.customProgramCacheKey());
  assert.ok(drop.material.transparent && !drop.material.depthWrite);
  const { position, color } = drop.geometry.attributes;
  set.warnCrane({ entityId: 5, x: 150, z: 280, radius: 40, releaseAt: 2 });
  const start = position.getX(0);
  const initial = color.array.slice();
  set.frame(.016, null, { simTime: 1.2 });
  assert.ok(position.getX(0) < start, 'the shadow advances under the suspended load');
  assert.notDeepEqual(color.array, initial, 'the lenses chase');
  set.frame(.016, null, { simTime: 1.4, flashReduce: true });
  const steady = color.array.slice();
  set.frame(.016, null, { simTime: 1.7, flashReduce: true });
  assert.deepEqual(color.array, steady);
  set.releaseCrane({ entityId: 5 });
  assert.equal(drop.visible, false);
  const factory = createVisualFactory();
  const billet = factory.build({
    type: FOUNDRY_BILLET.entityType, radius: FOUNDRY_BILLET.radius,
    data: { roomOwner: 'survival-arena', propRole: FOUNDRY_BILLET.propRole },
  });
  const furnace = factory.build({ type: 'station', radius: 24, data: { roomOwner: 'survival-arena', roomKind: 'furnace' } });
  const proxy = find('crane load');
  assert.ok(new THREE.Box3().setFromObject(proxy).equals(new THREE.Box3().setFromObject(billet)));
  for (const body of [proxy, billet, furnace]) {
    const steel = body.children.find(m => m.material?.isMeshStandardMaterial);
    const ember = body.children.find(m => m.material?.isMeshBasicMaterial);
    assert.equal(steel.material.emissive.getHex(), 0, 'the steel takes room and event light');
    assert.ok(ember.material.color.equals(core), 'only the hot edges and openings carry furnace light');
  }
});

test('nothing in the hall is unlit except lamps and signs', t => {
  const lit = lighting(t);
  const source = new THREE.MeshBasicMaterial({ color: 0x888888 });
  for (const options of [{ floor: true }, { wornSteel: null }, { instanceTint: true }, { floor: true, lambert: true }]) {
    const material = makeFoundryStoredLightMaterial(source, lit, options);
    t.after(() => material.dispose());
    assert.ok(!(material instanceof THREE.MeshBasicMaterial), 'every stored-light surface is a lit material');
  }
  // Emissive by design (they are the light, not something lit), each with its reason.
  const EMISSIVE_ALLOW = {
    'hot:': 'the furnace core is a light source',
    'lamp:': 'lamp lenses are light sources',
    'const heatMaterial': 'live hearth and furnace-mouth glow is a light source',
    'const pressLampMaterial': 'press lamps are light sources',
    'const material = own(new THREE.MeshBasicMaterial({ map: texture': 'the scoreboard sign stays unlit',
  };
  const lines = ['foundrySet.js', 'foundryStoredLightMaterial.js', 'foundryTallyBoard.js']
    .flatMap(f => readFileSync(new URL(`../src/render/arenaSets/${f}`, import.meta.url), 'utf8').split('\n').map(l => l.replace(/\r$/, '')))
    .filter(line => /new THREE\.MeshBasicMaterial/.test(line) && !/^\s*\/\//.test(line));
  for (const line of lines) {
    assert.ok(Object.keys(EMISSIVE_ALLOW).some(key => line.trim().startsWith(key)),
      `an unlit material outside the lamps-and-signs allow list: ${line.trim()}`);
  }
  source.dispose();
});

test('only the floor paint program cuts holes, and it cuts before the lights', t => {
  const lit = lighting(t);
  const source = new THREE.MeshBasicMaterial();
  const build = options => {
    const material = makeFoundryStoredLightMaterial(source, lit, { floor: true, lambert: true, ...options });
    t.after(() => material.dispose());
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
    material.onBeforeCompile(shader);
    return { key: material.customProgramCacheKey(), glsl: shader.fragmentShader };
  };
  t.after(() => source.dispose());
  const paint = build({ floorLightResponse: 0.35 });
  for (const floorLightResponse of [0.8, 1, 1.9]) {
    const solid = build({ floorLightResponse });
    // The alpha-test chunk compiles to nothing for a material without an alpha test.
    assert.doesNotMatch(solid.glsl, /\bdiscard\b/);
    assert.notEqual(solid.key, paint.key);
  }
  const cut = paint.glsl.indexOf('discard;');
  assert.ok(cut > paint.glsl.indexOf('fwidth(foundryDeckXZ)'), 'the footprint is taken before any pixel is cut');
  assert.ok(cut < paint.glsl.indexOf('#include <lights_fragment_end>'), 'a chipped pixel pays for no lighting');
});

test('the shader keeps its contract: hemisphere, ramp, event, no rig, no fixed ambient', t => {
  assert.equal(FOUNDRY_HALL_LIGHTS_STRIPPED, true, 'the rig, ambient and spot-light (headlamp, hero rake) loops are stripped from the hall light chunk: the deck is furnace-lit, never a cream disc under every hull');
  const lit = lighting(t);
  const source = new THREE.MeshBasicMaterial();
  const a = makeFoundryStoredLightMaterial(source, lit, { floor: true });
  const b = makeFoundryStoredLightMaterial(source, lit, { floor: true, floorLightResponse: 1 });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  a.onBeforeCompile(shader);
  t.after(() => { a.dispose(); b.dispose(); source.dispose(); });
  assert.match(shader.fragmentShader, /foundryHemisphere\(/);
  assert.match(shader.fragmentShader, /foundryEventLit\(foundryDeckXZ, foundryOccHere\)/);
  assert.match(shader.fragmentShader, /if \( pointLight.color != vec3\(0.0\) \) \{\s*getPointLightInfo/);
  assert.match(shader.fragmentShader, /if \( directLight.visible \) \{\s*RE_Direct/);
  assert.doesNotMatch(shader.fragmentShader, /vec3\(0\.02\)/);
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
});

// Every row top of the level at HEAD before the edge bands (recorded with a one-off node one-liner). The hearth's
// bars stand 2.4 over the deck. The start press's solid die bed (top -23.22) left the steel rows for the slat grates, which keep that top. The top wall's cap
// lost its catwalk (67.5), rail posts (78), rail (79) and amber marker housings (52.1): the far works skyline stands
// there now, and they cut across it. The freight strip's dashes (top -23.4) became tape in the floor paint batch.
// The ingot skid and binding sit 9.2 and 18.9 above the deck. The top of the load is unchanged.
// The presses' yellow band (top 0.5) sat flush in their own foot, all but 1 WU of it behind the flight-plane band. It pays
// for the cages over the partition lamps. A door's stripes lap over its lintel: 15.4 and 45.4 where they were 14.5 and 44.5.
const HEAD_ROW_TOPS = [-23, -22, -21.6, -21, -20, -16, -13, -3.4, 2, 3.2,
  8, 9.2, 12, 12.5, 13.65, 14, 14.4, 14.8, 15.4, 16.6, 18, 23.65, 24, 26.5, 26.6, 29, 38, 38.5, 41, 43.65, 44, 44.1,
  // The old 52.5 marks were painted teeth. The actual header remains at 52.8.
  // The quench vessels (previously 76 and 80) are checked outside the hall below.
  44.4, 44.8, 45.4, 46, 51.35, 51.65, 52, 52.4, 52.8, 53.3, 58, 62, 96, 125.1, 126, 131,
  145, 153];

test('T7 structural steel keeps its heights and the new crossed patches stay below the sightline', () => {
  const { blocks, breaches } = buildFoundryLevelRows();
  const patched = new Set();
  for (const { piece, start, end } of breaches) {
    for (let i = start; i < end; i++) {
      assert.ok(blocks[i][1] + blocks[i][4] / 2 <= piece.top + 3.1);
      patched.add(i);
    }
  }
  // Five shutter uprights, the lintel and the two lamp seats are surface
  // detail. They can neither break the roof nor intrude into the doorway.
  const g = FOUNDRY_GATEHOUSE;
  const backingX = FOUNDRY_GATE_BACK_X - g.dir * g.wall;
  const trims = blocks.filter(([x, , z]) => {
    const depth = (backingX - x) * g.dir;
    return depth > 0 && depth < 3 && Math.abs(z - g.z) < g.doorHalfWidth;
  });
  assert.equal(trims.length, 8);
  for (const [x, y, z, w, h, d] of trims) {
    assert.ok(Math.abs(x - backingX) + w * 0.5 < 6);
    assert.ok(y + h * 0.5 <= g.top);
    assert.ok(Math.abs(z - g.z) + d * 0.5 <= g.doorHalfWidth);
  }
  // The three buffer rails carry four replaceable stops apiece.
  // The plate tops sit nine units above the deck, below the flight plane.
  const stops = blocks.filter(b => b[8] === STEEL.toothOchre && b[9] === STEEL.foot && b[4] === 1.2);
  assert.equal(stops.length, 12);
  for (const [x, y, z, w, h, d] of stops) {
    assert.equal(y + h / 2, -15);
    if (w === 8) {
      assert.equal(Math.abs(z - g.z), g.hz - g.wall / 2);
      assert.ok(Math.abs(x - g.x) + w / 2 < g.hx);
    } else {
      assert.equal(x, FOUNDRY_GATE_BACK_X - g.dir * g.wall / 2);
      assert.ok(Math.abs(z - g.z) + d / 2 < g.hz - g.wall);
    }
  }
  // The stepped crowns and vent stacks sit behind the north gutter. Even
  // the closest pipe has to clear the entire flight space and the gutter.
  const quench = blocks.filter(b => b[2] < -FOUNDRY_HALL_HALF_Z - 160);
  assert.ok(quench.every(b => b[2] + b[5] * .5 < -FOUNDRY_HALL_HALF_Z - 160));
  const tanks = quench.filter(b => b[8] === STEEL.shutter);
  assert.equal(tanks.length, 9);
  assert.equal(new Set(tanks.map(b => b[4])).size, 5);
  const tops = new Set(blocks.filter((b, i) => !patched.has(i) && !trims.includes(b) && !stops.includes(b) && !quench.includes(b))
    .map(b => Math.round((b[1] + b[4] / 2) * 1000) / 1000));
  for (const top of HEAD_ROW_TOPS) assert.ok(tops.has(top), `a row top at ${top} is gone: walls and machines keep their heights`);
  assert.equal(Math.round(FOUNDRY_GRATE_TOP_Y * 1000) / 1000, -23.22, 'the slatted die beds sit where the solid bed did');
  const foot = -24 + FOUNDRY_WALL_FOOT_H;
  const wallTops = [24, 44, 62, 80, 96, 125.1, 34, 153, 52, 58, 76, 67.5, 46, 41, 38, 29, 26.5, 14, 12, 18, 16.6, 44.4, 44.5, 44.8, 52.4, 52.5, 52.8];
  // The sawn columns add their collar and the dark hollow inside it.
  // The partition lamps add their pan (44.9) and the bars over them (46.4).
  const allowed = new Set([foot, 35.2, 34.4, 44.9, 46.4, ...wallTops.map(t => Math.round((t + FOUNDRY_WALL_EDGE_H) * 1000) / 1000)]);
  const added = [...tops].filter(t => !HEAD_ROW_TOPS.includes(t));
  assert.ok(added.every(t => (t > 0 && t < 2) || allowed.has(t) || HEAD_ROW_TOPS.includes(Math.round((t - FOUNDRY_WALL_EDGE_H) * 1000) / 1000)),
    `only the flight-plane bands, the wall foot and the cap edge strip are new, got ${added}`);
});

test('blast doors get the full right panel without moving the machine islands into it', () => {
  const { blocks } = buildFoundryLevelRows();
  assert.ok(blocks.some(row => row[9] === STEEL.shutter && row[4] > 70));
  for (const island of Object.values(STEEL)) {
    const [left, top] = steelSheetUv(island, 0, 0), [right, bottom] = steelSheetUv(island, 1, 1);
    assert.ok(bottom > 0 && top < 1 && top > bottom);
    if (island === STEEL.shutter) assert.ok(left > 0.5 && right < 1 && right - left > 0.49);
    else assert.ok(left > 0 && right < 0.5);
  }
});

test('T6 a source on one side of a wall contributes nothing on the far side, and the splat write uses that same test', () => {
  const bounds = { minX: -100, minZ: -100, maxX: 100, maxZ: 100, width: 50, height: 50 };
  const occ = createFoundryOccupancy(bounds);
  occ.setStatic([[0, 0, 4, 40, 0]]); // a wall along z, 8 WU thick, at x = 0
  occ.flush();
  assert.equal(occ.segmentBlocked(-30, 0, 30, 0), true, 'a segment through the wall is blocked');
  assert.equal(occ.segmentBlocked(-30, 0, -10, 20), false, 'a segment on one side is clear');
  assert.equal(occ.segmentBlocked(-30, 60, 30, 60), false, 'past the wall end the way is open');
  const light = eventPass();
  light.setOccupancy(occ);
  light.setSustained([{ x: -30, z: 0, radius: 80, colorHex: 0xffffff, intensity: 1 }]);
  light.update(0.016, { sources: [] }, { position: { x: 0, z: 0 } }, null);
  const read = (x, z) => {
    const col = Math.floor((x - light.rect.x) * light.rect.z * 96);
    const row = Math.floor((z - light.rect.y) * light.rect.w * 78);
    return light.sample(light.rect.x + (col + .5) * 8, light.rect.y + (row + .5) * 8)[0];
  };
  assert.ok(read(-30, 0) > 0.5, 'the near side is lit');
  assert.equal(read(24, 0), 0, 'the far side of the wall gets zero from a source on the other side');
  light.dispose();
  occ.dispose();
});

test('the occupancy grid marks walls solid, rotates banks, and softens the deck beside them', () => {
  const occ = createFoundryOccupancy({ minX: -100, minZ: -100, maxX: 100, maxZ: 100, width: 40, height: 40 });
  occ.setStatic([[0, 0, 20, 5, 0]]);
  occ.setBanks([{ x: 60, z: 0, hx: 20, hz: 5, yaw: Math.PI / 2 }]);
  occ.flush();
  assert.equal(occ.solidAt(0, 0), true);
  assert.equal(occ.solidAt(0, 30), false);
  assert.equal(occ.solidAt(60, 15), true, 'a bank turned a quarter runs along z');
  assert.equal(occ.solidAt(75, 0), false);
  const g = (x, z) => occ.texture.image.data[(Math.floor((z + 100) / 5) * 40 + Math.floor((x + 100) / 5)) * 2 + 1];
  assert.ok(g(0, 12) > 0 && g(0, 12) > g(0, 30), 'the contact shadow is strongest right beside a wall and fades out');
  assert.equal(g(0, 0), 0, 'inside the solid the deck is not shaded (it is hidden)');
  occ.dispose();
  assert.ok(foundryOccupancyBoxes(FOUNDRY_LEVEL_PLAN).length > 100, 'the hall plan yields its wall and machine footprints');
});

test('Foundry bank shadows match a clamped 7×7 footprint at the edges, on overlap and after a wave clears', () => {
  const width = 22, height = 17;
  const occ = createFoundryOccupancy({ minX: 0, minZ: 0, maxX: width, maxZ: height, width, height });
  occ.setStatic([[7, 3, 1, 1], [0, 16, 2, 2, .62]]);
  const a = { x: 1, z: 0, hx: 4, hz: 2, yaw: .21 };
  const b = { x: 3, z: 1, hx: 7, hz: 1, yaw: -.71 };
  const c = { x: 20, z: 15.5, hx: 3, hz: 1, yaw: .59 };
  function check(banks) {
    occ.setBanks(banks);
    occ.flush();
    const mask = occ.texture.image.data;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      let count = 0;
      for (let y = j - 3; y <= j + 3; y++) for (let x = i - 3; x <= i + 3; x++) {
        if (occ.solidAt(Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y)))) count++;
      }
      const index = (j * width + i) * 2;
      const solid = occ.solidAt(i, j);
      assert.equal(mask[index], solid ? 255 : 0);
      assert.equal(mask[index + 1], solid ? 0 : Math.min(255, Math.round(459 * count / 49)));
    }
  }
  check([]);
  const empty = occ.texture.image.data.slice();
  check([a, b]); check([b, c]);
  const version = occ.texture.version;
  check([c, b, b]);
  assert.equal(occ.texture.version, version, 'the same occupied cells need no new GPU upload');
  check([c]); check([]);
  assert.deepEqual(occ.texture.image.data, empty);
  occ.dispose();
});

test('ships near a blast light up: the hull tint reads the splat and its program key moved on', async t => {
  const { makeFoundryBodyLightMaterial, FOUNDRY_BODY_LIGHT_PROGRAM } =
    await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
  assert.match(FOUNDRY_BODY_LIGHT_PROGRAM, /-v4$/);
  const lit = lighting(t);
  const source = new THREE.MeshStandardMaterial();
  const tint = makeFoundryBodyLightMaterial(source, lit);
  t.after(() => { tint.dispose(); source.dispose(); });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  tint.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /foundryEventAt\(hallSeat\)/);
  assert.match(shader.fragmentShader, /foundryBodyFlare/);
  assert.match(tint.customProgramCacheKey(), /spaceface-foundry-body-tint-v4$/);
});

test('T4 albedo bands: plate 0.10-0.14, grating 0.06, grout 35 percent under plate and never below 0.03', () => {
  assert.ok(FOUNDRY_DECK_ALBEDO_LINEAR >= 0.10 && FOUNDRY_DECK_ALBEDO_LINEAR <= 0.14);
  assert.equal(FOUNDRY_GRATING_ALBEDO_LINEAR, 0.06);
  assert.ok(FOUNDRY_GROUT_ALBEDO_LINEAR >= 0.03);
  assert.ok(FOUNDRY_GROUT_ALBEDO_LINEAR <= FOUNDRY_DECK_ALBEDO_LINEAR * 0.65 + 1e-9, 'grout is at least 35 percent darker than plate');
});

test('T5 every deck, paint and grout material is a lit material', () => {
  const src = readFileSync(new URL('../src/render/arenaSets/foundrySet.js', import.meta.url), 'utf8');
  for (const name of ['paint', 'grout', 'stencil', 'floor']) {
    const at = src.indexOf(`const ${name} = `);
    assert.ok(at >= 0, `${name} material is declared`);
    assert.ok(!/MeshBasicMaterial/.test(src.slice(at, at + 160)), `${name} must be lit, not MeshBasicMaterial`);
  }
});
