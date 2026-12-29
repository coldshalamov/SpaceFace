// What a Brood body shows on the page: paint and mood, rings, warnings and landing marks at the size that hurts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm, LIGHT_MARK_RGB } from '../src/render/lightSwarm.js';
import { broodLook } from '../src/render/broodShapes.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { RENDER_LIGHT_STRIDE as S, RENDER_LIGHT_SHOT_STRIDE as SS } from '../src/core/renderTable.js';
import { LIGHT_SKIN } from '../src/data/lightSkins.js';
import { battle } from '../src/systems/battle.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';

const bytes = await ensureLightHullBytes();
await preloadBattleCore();
const body = ({ slot = 0, x = 0, z = 0, skin = LIGHT_SKIN['brood:mite'], phase = 0, pattern = 0, mood = 0, hull = 1,
  burn = 0, warn = 0, tx = 0, tz = 0, radius = 3, reach = 0 } = {}) =>
  [slot, 0, x, z, 1, 0, skin, 1 + 8 * phase + 64 * pattern + 16384 * mood, hull, 0, warn, tx, tz, 0, burn, radius, 0, reach, 0, 0];
const tick = (simTime, bodies, shots = []) => ({ simTime, epoch: 1, lifecycleGeneration: 1, lightOriginX: 0, lightOriginZ: 0,
  lightCount: bodies.length, lightShotCount: shots.length, light: new Float32Array(bodies.flat()), lightShots: new Float32Array(shots.flat()) });
const draw = (swarm, rows, { shots = [], time = 1, calm = false } = {}) => {
  assert.ok(rows.every((r) => r.length === S) && shots.every((r) => r.length === SS));
  const t = tick(time, rows, shots);
  swarm.update({ slotA: t, slotB: t, alpha: 1 }, { x: 0, z: 0 }, false, calm);
};
const make = () => createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
const paint = (swarm, name, i = 0) => Array.from(swarm.batches.bodies[LIGHT_SKIN[name]].colors.subarray(i * 3, i * 3 + 3));
const marks = (batch) => Array.from({ length: batch.count }, (_, i) => {
  const m = batch.matrices, o = i * 16;
  return { x: m[o + 12], z: m[o + 14], ux: m[o] / Math.hypot(m[o], m[o + 2]), uz: m[o + 2] / Math.hypot(m[o], m[o + 2]),
    length: Math.hypot(m[o], m[o + 2]), width: Math.hypot(m[o + 8], m[o + 10]), rgb: Array.from(batch.colors.subarray(i * 3, i * 3 + 3)) };
});
const close = (a, b, eps = 1e-3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps);

test('each family and strain wears its own paint, dulled by wounds; a calm pack is exactly that paint', () => {
  const swarm = make();
  draw(swarm, [body(), body({ slot: 1, skin: LIGHT_SKIN['brood:spitter'], hull: 0.5 })]);
  assert.ok(close(paint(swarm, 'brood:mite'), broodLook('brood:mite').rgb));
  assert.ok(close(paint(swarm, 'brood:spitter'), broodLook('brood:spitter').rgb.map((v) => v * 0.775)));
  assert.ok(!close(broodLook('brood:mite').rgb, broodLook('brood:mite:volatile').rgb, 0.05));
});

test('one body panicking flares the whole pack; anger runs red, grief dims; reduced motion holds still', () => {
  const swarm = make();
  const see = (mood, time = 1, calm = false) => {
    draw(swarm, [body({ mood }), body({ slot: 1 })], { time, calm });
    return paint(swarm, 'brood:mite', 1);
  };
  const plain = see(0);
  assert.ok(see(1)[1] > plain[1] * 1.3, 'flare');
  assert.ok(see(2)[0] > see(2)[1] * 1.8, 'red');
  assert.ok(!close(see(3), plain, 0.02));
  assert.ok(!close(see(2, 1), see(2, 1.13), 0.01), 'it pulses');
  assert.ok(close(see(2, 1, true), see(2, 1.13, true)), 'and holds with reduced motion');
});

test('the Brood wear the hull life: flash and burn reach their shader and their instances', () => {
  const swarm = make();
  const batch = () => swarm.batches.bodies[LIGHT_SKIN['brood:glassback']];
  const skin = LIGHT_SKIN['brood:glassback'];
  draw(swarm, [body({ skin, burn: 0.8 })], { time: 1 });
  assert.ok(batch().life[2] > 0.79, 'burn');
  draw(swarm, [body({ skin, hull: 0.4 })], { time: 1.02 });
  assert.ok(batch().life[1] > 0.5, 'flash');
  const material = batch().mesh.material;
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  for (const needle of ['attribute vec4 aLife;', 'vLife = aLife;', 'vShield = aShield;']) assert.ok(shader.vertexShader.includes(needle), needle);
  for (const needle of ['diffuseColor.rgb *= 1.0 - 0.5 * vLife.z', 'totalEmissiveRadiance += vLife.y']) assert.ok(shader.fragmentShader.includes(needle), needle);
  assert.match(material.customProgramCacheKey(), /sf-light-life/);
});

test('a commander, a linker and a magnet stand in rings of their reach', () => {
  const swarm = make();
  for (const [name, radius] of [['brood:mite:commander', 64], ['brood:shield_linker', 90], ['brood:magnet_sentry', 34]]) {
    draw(swarm, [body({ skin: LIGHT_SKIN[name], x: 5 })]);
    const [ring, ...rest] = marks(swarm.batches.marks.jaws);
    assert.equal(rest.length, 0);
    assert.ok(Math.abs(ring.length - radius) < 1e-3 && ring.x === 5, `${name} ${ring.length}`);
    assert.ok(close(ring.rgb, LIGHT_MARK_RGB.aura));
  }
  draw(swarm, [body()]);
  assert.equal(marks(swarm.batches.marks.jaws).length, 0);
});

test('a lone Brood sweep reappears after idle and clears on the first empty worker frame', t => {
  const swarm = make();
  t.after(() => swarm.dispose());
  const lane = swarm.batches.marks.lane;
  const beam = body({ skin: LIGHT_SKIN['brood:beam_turret'], pattern: L.P_BEAM, phase: L.STRIKE, tx: 80, reach: 5 });
  for (const [i, active] of [false, false, true, true, false, false, true].entries()) {
    draw(swarm, active ? [beam] : [], { time: 1 + i / 60 });
    assert.equal(lane.mesh.count, Number(active), 'frame ' + i);
    assert.equal(lane.mesh.visible, active);
  }
});

test('a beam warns with the two edges of its sweep, then burns at its hit width; a welder marks its wreck', () => {
  const swarm = make(), skin = LIGHT_SKIN['brood:beam_turret'];
  draw(swarm, [body({ skin, pattern: 8, phase: 1, tx: 130, tz: 0, reach: 11 })]);
  const edges = marks(swarm.batches.marks.lane);
  assert.equal(edges.length, 2);
  for (const e of edges) assert.ok(Math.abs(e.length - 130) < 0.01 && Math.abs(Math.acos(e.ux) - 0.85) < 1e-3);
  assert.ok(edges[0].uz * edges[1].uz < 0);
  draw(swarm, [body({ skin, pattern: 8, phase: 2, tx: 100, tz: 0, reach: 11 })]);
  const [burning] = marks(swarm.batches.marks.lane);
  assert.ok(Math.abs(burning.width - 22) < 1e-3 && Math.abs(burning.length - 100) < 1e-3);
  draw(swarm, [body({ skin: LIGHT_SKIN['brood:repair_drone'], pattern: 9, phase: 1, warn: 0, tx: 40, tz: 9 })]);
  const [jaw] = marks(swarm.batches.marks.jaws);
  // Halfway along the span, long enough that the teeth close over the welder and the wreck.
  assert.ok(jaw.x === 20 && jaw.z === 4.5 && Math.abs(jaw.length - Math.hypot(40, 9) * Math.SQRT1_2) < 1e-3);
});

test("the table publishes what really hurts: spit and pool on half the pilot's width, a burst at its radius, the mood", () => {
  battle.destroy();
  const pilot = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400 };
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 },
    run: Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 }),
    entities: new Map([[1, pilot]]), entityList: [pilot], settings: { gameplay: {} } };
  const helpers = { routeCombatDamage: () => {} };
  battle.init({ state, bus: createBus(), helpers, registry: { get: () => null } });
  const spit = helpers.broodRows.spawn('spitter', 150, 0);
  const lantern = helpers.broodRows.spawn('lantern_cyst', 0, 250);
  const step = () => { state.tick++; state.simTime += 1 / 60; battle.update(1 / 60, state); };
  step();
  const table = helpers.lightTable(), w = table.world;
  const picture = (ticket) => {
    w.call.publish();
    for (let at = 0; at < w.h[L.H_PN] * L.P_W; at += L.P_W) if (w.p[at] === ticket.slot) return w.p.subarray(at, at + L.P_W);
  };
  const splash = battle.kinds().rows[battle.kinds().broodIndexOf('spitter')];
  assert.equal(picture(spit)[17], splash.BLAST + 4);
  assert.equal(picture(lantern)[17], 90);
  w.body.AGGR[spit.slot] = 1;
  assert.equal(picture(spit)[7] >> 14, 2);
  let lob = -1, pool = -1;
  for (let i = 0; i < 900 && (lob < 0 || pool < 0); i++) {
    step();
    w.call.publish();
    for (let s = 0; s < w.h[L.H_QN]; s++) {
      const at = w.caps.picture * L.P_W + s * L.PS_W;
      if (w.p[at + 5] === 2) lob = w.p[at + 8];
      if (w.p[at + 5] === 3) pool = w.p[at + 8];
    }
  }
  assert.equal(lob, splash.BLAST + 4, 'landing mark');
  assert.equal(pool, splash.POOLR + 4, 'pool');
  const swarm = make();
  draw(swarm, [], { shots: [[0, 0, 0, 0, 1, 3, 1, 18, 22, 0]] });
  assert.ok(marks(swarm.batches.marks.ring).every((m) => m.length === 22));
});
