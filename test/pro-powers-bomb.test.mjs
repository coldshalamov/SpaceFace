import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import { BOMB_LAMP_COLOR, BOMB_LAMP_PERIOD, BOMB_LAMP_RADIUS, BOMB_LIGHT_SECONDS,
  BOMB_SCORCH_SECONDS, bombFireballRadius, bombLampBrightness } from '../src/render/vfx/kit/powerPinBomb.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkLook.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { mining } from '../src/systems/mining.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { haul } from '../src/systems/haul.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { combat } from '../src/systems/combat.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { createRunState } from '../src/core/runState.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { deliverPhysicalImpulse } from '../src/combat/physicalEffects.js';

function fixture(foundryDeck = true) {
  const body = { id: 7, type: 'ship', alive: true, radius: 14, pos: { x: 70, z: 0 }, vel: { x: 13, z: -9 } };
  const charge = { id: 8, type: 'charge', alive: true, radius: 1.2, pos: { x: 70, z: 0 },
    vel: { x: 0, z: 0 }, data: { hostId: 7, armed: true } };
  const state = { tick: 0, simTime: 0, settings: {}, entities: new Map([[7, body], [8, charge]]),
    entityList: [body, charge], fields: { active: [] } };
  const scene = new THREE.Scene(), lights = new Map();
  const fx = new PowerFx(scene, { foundryDeck,
    setPowerLight(key, value) { lights.set(key, { ...value }); return true; },
    releasePowerLight(key) { lights.delete(key); } });
  fx.update(0, state);
  return { scene, lights, fx, state, body, charge };
}

function detonate(f) {
  f.charge.alive = false;
  f.fx.bomb(70, 0, 130, 8, { cast: true, hostRadius: 14, velocity: { ...f.body.vel } });
}

test('P7 Bomb builds with existing instanced depth-tested programs and a single host lamp', () => {
  const f = fixture(), before = JSON.stringify(f.state.entityList);
  const mockRenderer = { compile(root) { let meshes = 0; root.traverse(node => {
    if (!node.isMesh) return;
    assert.ok(node.isInstancedMesh || node.geometry.isInstancedBufferGeometry);
    assert.equal(node.material.depthTest, true);
    meshes++;
  }); return meshes; } };
  assert.ok(mockRenderer.compile(f.scene) <= 5, 'the ordinary kit has at most five prepared meshes');
  assert.deepEqual(f.fx.sheets.batches.map(batch => batch.geometry.instanceCount), [1, 0, 0, 0],
    'the armed charge only submits its sustained sheet');
  assert.equal(mockRenderer.compile(createPowerFxPrecompileGroup()), 6, 'the kit and asteroid material are prewarmed');
  assert.equal(f.lights.size, 1);
  assert.equal(f.lights.get('bomb:8').color, '#ff5a3c');
  assert.equal(f.lights.get('bomb:8').radius, 40);
  assert.equal(BOMB_LAMP_COLOR, '#ff5a3c');
  assert.equal(BOMB_LAMP_RADIUS, 40);
  assert.equal(BOMB_LAMP_PERIOD, 0.5);
  assert.equal(bombLampBrightness(0.125), bombLampBrightness(0.625));
  assert.ok(bombLampBrightness(0.125) > bombLampBrightness(0.375));
  assert.equal(JSON.stringify(f.state.entityList), before);
  f.fx.dispose();
});

test('P7 detonation reuses its charge light for .25 s and sizes fire from the carrying body', () => {
  const f = fixture();
  detonate(f);
  assert.equal(bombFireballRadius(14), 42);
  assert.equal(bombFireballRadius(40), 120);
  assert.equal(f.lights.size, 1, 'the host lamp and room pulse share one source lease');
  assert.equal(f.lights.get('bomb:8').until, BOMB_LIGHT_SECONDS);
  assert.ok(f.lights.get('bomb:8').radius >= 300);
  const [, B, C, D] = f.fx.sheets.arrays;
  const lobes = [];
  for (let i = 0; i < f.fx.sheets.capacity; i++) {
    const o = i * 4;
    if (D[o + 3] === SHEET_KIND.PLUME_SHEET && B[o + 3] > 0 && B[o + 3] < 0.47) lobes.push(C[o + 1]);
  }
  assert.equal(lobes.length, 7);
  assert.ok(lobes.every(width => Math.abs(width - 42 * 1.04) < 1e-4), 'the 130-WU force radius does not enlarge the fireball');
  for (let tick = 1; tick <= 15; tick++) {
    f.state.simTime = tick / 60; f.state.tick = tick; f.fx.update(1 / 60, f.state);
  }
  assert.equal(f.lights.size, 0);
  f.fx.dispose();
});

test('P7 darts, cook-offs and loose charges use force range only for the outward shock', () => {
  // Dart and cook-off receipts omit hostRadius. Zero explicitly releases
  // a cached host, even if that charge was still aboard in the last draw.
  for (const [radius, id, hostRadius] of [[96, 362], [36, 357], [130, 8, 0]]) {
    const f = fixture();
    f.fx.bomb(70, 0, radius, id, { hostRadius, shoves: [] });
    const [A, B, C, D, , F] = f.fx.sheets.arrays;
    let core = 0, fronts = 0;
    for (let o = 0; o < B.length; o += 4) {
      if (B[o + 3] <= 0 || D[o + 3] !== SHEET_KIND.PLUME_SHEET) continue;
      if (F[o + 2] < 0) {
        core++;
        assert.ok(Math.abs(C[o + 1] - bombFireballRadius(12) * 1.04) < 1e-4,
          `a ${radius}-unit damage radius cannot size the fuel`);
      } else if (A[o + 1] < -20) {
        fronts++;
        assert.equal(B[o + 2], radius);
      }
    }
    assert.ok(core >= 3 && fronts === 8);
    assert.equal(f.lights.get(`bomb:${id}`).radius, 300);
    f.fx.dispose();
  }
});

test('P7 a foreground blast sheds fire and smoke fill while its sparks and deck front keep their kick', () => {
  function picture(pixelSize) {
    const f = fixture();
    f.fx.host.wuPerPx = () => pixelSize;
    detonate(f);
    const [A, B, C, D, , F] = f.fx.sheets.arrays;
    const result = { sparks: f.fx.sparks.highWater };
    for (let o = 0; o < B.length; o += 4) {
      if (B[o + 3] <= 0 || D[o + 3] !== SHEET_KIND.PLUME_SHEET) continue;
      if (F[o + 2] < 0) {
        result.fire = F[o];
        result.width = C[o + 1];
      } else if (A[o + 1] < -20) result.front = F[o];
      else result.smoke = F[o];
    }
    f.fx.dispose();
    return result;
  }
  const wide = picture(.5), close = picture(.05);
  assert.ok(close.fire > 0 && close.fire < wide.fire * .3);
  assert.ok(close.smoke > 0 && close.smoke < wide.smoke * .3);
  assert.equal(close.width, wide.width);
  assert.ok(close.front > 0 && close.front === wide.front);
  assert.equal(close.sparks, wide.sparks);
});

test('P7 the Foundry shock stays on plating and the scorch fades for six seconds', () => {
  for (const foundry of [true, false]) {
    const f = fixture(foundry); detonate(f);
    const [A, B, , D] = f.fx.sheets.arrays;
    let scorch = 0, surfaceFronts = 0;
    for (let i = 0; i < f.fx.sheets.capacity; i++) {
      const o = i * 4;
      if (B[o + 3] <= 0) continue;
      assert.notEqual(D[o + 3], SHEET_KIND.BOW_WALL, 'no closed blast wall or ring');
      if (D[o + 3] === SHEET_KIND.HEAT_SHIMMER) {
        scorch++; assert.equal(B[o + 3], BOMB_SCORCH_SECONDS);
        assert.ok(Math.abs(A[o + 1] - FOUNDRY_FLOOR_TOP_Y - 0.04) < 1e-4);
      }
      if (D[o + 3] === SHEET_KIND.PLUME_SHEET && A[o + 1] < -20) surfaceFronts++;
    }
    assert.equal(scorch, foundry ? 1 : 0);
    assert.equal(surfaceFronts, foundry ? 8 : 0);
    f.fx.dispose();
  }
});

test('P7 kicked fragments retain host momentum and ignition has no halo sprite', () => {
  const f = fixture(); detonate(f);
  const [, V, S, C0] = f.fx.sparks.attrs;
  let fragments = 0, ignition = 0;
  for (let i = 0; i < f.fx.sparks.highWater; i++) {
    assert.notEqual(C0.getW(i), SPARK_SHAPE.GLOW);
    if (C0.getW(i) === SPARK_SHAPE.CHIP) {
      fragments++; assert.equal(S.getZ(i), 0, 'no drag destroys thrown momentum');
      assert.ok(Math.hypot(V.getX(i) - 13, V.getZ(i) + 9) >= 89.99);
      assert.ok(V.getW(i) >= 2);
    }
    if (C0.getX(i) >= 12) { ignition++; assert.ok(V.getW(i) <= 0.08); assert.ok(S.getX(i) <= 3); }
  }
  assert.equal(fragments, 24); assert.equal(ignition, 1);
  f.fx.dispose();
});

test('overlapping charge fireballs shed smoke before shape and respect reduced flash', () => {
  const f = fixture(false);
  f.fx.host.wuPerPx = () => 0.5;
  f.state.settings.video = { flashReduce: true };
  f.state.tick++; f.state.simTime += 1 / 60;
  f.fx.update(1 / 60, f.state);
  const count = () => {
    const [, B, , D] = f.fx.sheets.arrays;
    let n = 0;
    for (let i = 0; i < f.fx.sheets.capacity * 4; i += 4) {
      if (D[i + 3] === SHEET_KIND.PLUME_SHEET && B[i + 3] > 0) n++;
    }
    return n;
  };
  detonate(f);
  const first = count();
  assert.ok(f.lights.get('bomb:8').intensity < 14);
  f.state.tick += 16; f.state.simTime += 16 / 60;
  f.fx.update(16 / 60, f.state);
  assert.equal(f.fx._bombBursts.size, 0, 'the first light has already retired');
  f.fx.bomb(72, 0, 130, 9, { cast: true, hostRadius: 14, light: false });
  const second = count() - first;
  assert.ok(second >= 4 && second < first);
  f.fx.dispose();
});

test('the player’s own charge is the friend: no lamp housing, no fire, no smoke, only its light and what it breaks off', () => {
  const f = fixture();
  f.state.playerId = 1; f.charge.data.ownerId = 1;
  f.state.tick++; f.state.simTime += 1 / 60; f.fx.update(1 / 60, f.state);
  assert.equal(f.fx.sheets.sustainedCursor, 0);
  assert.equal(f.lights.get('bomb:8').color, '#b9a2ff');
  detonate(f);
  const [, B, , D] = f.fx.sheets.arrays;
  for (let o = 0; o < B.length; o += 4) if (B[o + 3] > 0) assert.equal(D[o + 3], SHEET_KIND.HEAT_SHIMMER, 'the scorch on the deck is all the kit lays down');
  const look = f.fx.sparks.attrs[3];
  let chips = 0;
  for (let i = 0; i < f.fx.sparks.highWater; i++) { assert.notEqual(look.getW(i), SPARK_SHAPE.STREAK); if (look.getW(i) === SPARK_SHAPE.CHIP) chips++; }
  assert.equal(chips, 24);
  f.fx.dispose();
});

// ---- SIM-BOMB-WORTH-A-KEY simulation section: the grown Bomb in the live round. ----

async function bombBoot(t, spawn) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage,
    survivalRewards, mining, haul, heroBeat, impulseCharges] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  state.player.cargo = { items: { cmdty_impulse_charge: 99 }, usedVolume: 0, usedMass: 0, capVolume: 999, capMass: 999 };
  ensureFoundryHall(state);
  const enemy = (kind, x, z, vel = { x: 0, z: 0 }) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = vel;
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    const feel = swarmFeel(state);
    return sim.spawn(feel ? applySwarmFeelSpec(spec, kind, feel) : spec);
  };
  const crate = (x, z, vel) => sim.spawn({ type: 'payload', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 7, mass: 10, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const rock = (x, z) => sim.spawn({ type: 'asteroid', pos: { x: start.x + x, z: start.z + z }, vel: { x: 0, z: 0 },
    radius: 14, mass: 40, hull: 900, hullMax: 900,
    physicsBody: { schemaVersion: 1, mass: 40, radius: 14, inertiaY: 3920, material: 'asteroid', dynamic: true, ccd: true, revision: 0 },
    data: {} });
  const wall = (x, z, radius = 40) => sim.spawn({ type: 'station', pos: { x: start.x + x, z: start.z + z },
    vel: { x: 0, z: 0 }, radius, mass: 0, hull: 99999, hullMax: 99999,
    physicsBody: { schemaVersion: 1, mass: 0, radius, inertiaY: 1, material: 'station', dynamic: false, ccd: false, revision: 0 },
    data: {} });
  const waspAt = (x, z) => sim.spawn(makeShipEntitySpec('ship_wasp', {
    team: 1, pos: { x: start.x + x, z: start.z + z }, vel: { x: 0, z: 0 },
  }));
  const looseWreck = (x, z) => sim.spawn({ type: 'wreck', pos: { x: start.x + x, z: start.z + z }, vel: { x: 0, z: 0 },
    radius: 9, mass: 27, hull: 300, hullMax: 300,
    physicsBody: { schemaVersion: 1, mass: 27, radius: 9, inertiaY: 729, material: 'wreck', dynamic: true, ccd: true, revision: 0 },
    data: {} });
  const bodies = spawn({ enemy, crate, rock, wall, looseWreck, waspAt });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  const detonated = [], bursts = [];
  bus.on('charge:detonated', p => detonated.push({ ...p, tick: state.tick }));
  bus.on('haul:burst', p => bursts.push({ ...p, tick: state.tick }));
  const press = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  };
  const tap = body => {
    press(body);
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    send(flightKeyDownDescriptor(state, { code: 'BracketRight' }, () => null));
    step();
    send(flightKeyUpDescriptor({ code: 'BracketRight' }));
  };
  const key = (code, pressed, point = null) => {
    if (point) send({ type: 'cursorProjection', ...point });
    send(pressed ? flightKeyDownDescriptor(state, { code }, () => point) : flightKeyUpDescriptor({ code }));
  };
  const aimLock = target => {
    state.player.targetId = target.id;
    state.player.targetKind = target.type === 'ship' ? 'ship' : 'object';
    send({ type: 'cursorProjection', ...target.pos });
  };
  const charges = () => [...state.entities.values()].filter(e => e.type === 'charge' && e.alive !== false);
  const resetCd = () => {
    const ps = registry.get('impulseCharges').state?.charges?.[pilot.id];
    if (ps) ps.throwCdT = 0;
  };
  const throwAt = target => {
    resetCd();
    aimLock(target);
    key('Digit4', true, { ...target.pos });
    step();
    key('Digit4', false);
    step();
    return charges().at(-1);
  };
  const pressAgain = () => { key('Digit4', true); step(); key('Digit4', false); step(); };
  const throwAtPoint = point => {
    resetCd();
    state.player.targetId = null;
    key('Digit4', true, { ...point });
    step();
    key('Digit4', false);
    step();
    return charges().at(-1);
  };
  const run = ticks => { for (let i = 0; i < ticks; i++) step(); };
  return { state, bus, registry, ctx: registry.ctx, pilot, start, step, run, tap, throwAt, throwAtPoint, pressAgain, charges,
    detonated, bursts, ...bodies };
}

test('sim: a Bomb stuck to a rock kills a fresh Wasp 90 WU away and leaves a Bruiser alive', { timeout: 180_000 }, async t => {
  const h = await bombBoot(t, ({ enemy, rock }) => {
    const rockBody = rock(170, 0);
    // The Bomb sticks on the surface facing the pilot (west side); 90 WU from that point
    // (84 from the rock surface: the stick triggers a stick-radius out from the surface).
    const stickX = 170 - 14 - 1.2;
    return { rockBody, wasp: enemy('wasp_swarmer', stickX + 84, 0), bruiser: enemy('bruiser', stickX, 90) };
  });
  h.wasp.hull = 110; h.wasp.hullMax = 110; h.wasp.shield = 0; h.wasp.shieldMax = 0;
  h.bruiser.hull = 600; h.bruiser.hullMax = 600; h.bruiser.shield = 0; h.bruiser.shieldMax = 0;
  const charge = h.throwAt(h.rockBody);
  assert.ok(charge, 'the Bomb is thrown');
  for (let i = 0; i < 240 && charge.data.hostId !== h.rockBody.id; i++) h.step();
  assert.equal(charge.data.hostId, h.rockBody.id, 'the Bomb sticks to the rock');
  const bruiserHull = h.bruiser.hullMax;
  h.pressAgain();
  h.run(10);
  assert.equal(h.detonated.some(d => d.id === charge.id), true, 'the Bomb goes off');
  assert.equal(h.wasp.alive, false, 'a fresh Wasp 90 WU away dies to full damage');
  assert.equal(h.bruiser.alive, true, 'the Bruiser lives');
  assert.ok(h.bruiser.hull < bruiserHull, 'the Bruiser takes its wound and lives');
});

test('sim: the pilot at the centre of their own Bomb loses no more than 10', { timeout: 180_000 }, async t => {
  const h = await bombBoot(t, ({ rock }) => ({ rockBody: rock(170, 0) }));
  const charge = h.throwAt(h.rockBody);
  for (let i = 0; i < 240 && charge.data.hostId !== h.rockBody.id; i++) h.step();
  assert.equal(charge.data.hostId, h.rockBody.id);
  h.pilot.shield = 0; h.pilot.shieldMax = 0;
  h.pilot.pos.x = h.rockBody.pos.x; h.pilot.pos.z = h.rockBody.pos.z;
  h.pilot.prevPos.x = h.pilot.pos.x; h.pilot.prevPos.z = h.pilot.pos.z;
  h.pilot.vel.x = 0; h.pilot.vel.z = 0;
  const before = h.pilot.hull;
  h.pressAgain();
  h.run(10);
  assert.ok(before - h.pilot.hull > 0, 'the Bomb went off under the pilot');
  assert.ok(before - h.pilot.hull <= 10, `own Bomb costs at most 10 hull (lost ${before - h.pilot.hull})`);
});

test('sim: a Bomb on the haul core survives five breaks by swing, then goes off within 12 ticks of the burst', { timeout: 300_000 }, async t => {
  const h = await bombBoot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 0 }),
    // Leave each row beyond the previous one's cookoff so the swing breaks all five.
    wasps: [[157, 0], [183, 0], [157, 95], [183, 95], [170, 190]].map(([x, z]) => enemy('wasp_swarmer', x, z)),
  }));
  for (const w of h.wasps) { w.hull = 55; w.hullMax = 55; w.shield = 0; w.shieldMax = 0; }
  h.step();
  h.tap(h.core);
  assert.equal(h.state.player.tether.targetId, h.core.id, 'the crate is on the Rope');
  const charge = h.throwAt(h.core);
  for (let i = 0; i < 240 && charge.data.hostId !== h.core.id; i++) h.step();
  assert.equal(charge.data.hostId, h.core.id, 'the Bomb rides the core');
  for (let i = 0; i < 300 && h.state.haul.ships.length < 5; i++) {
    // Steer back onto the line after each pair's blast.
    if (i % 10 === 0) {
      const mass = h.core.physicsBody.mass;
      deliverPhysicalImpulse(h.state, h.core, {
        x: mass * (2 * (h.start.x + 170 - h.core.pos.x) - h.core.vel.x),
        z: mass * (120 - h.core.vel.z),
      });
    }
    h.step();
  }
  assert.equal(h.state.haul.ships.length, 5, 'five ships broken by the swing climbed aboard');
  assert.equal(charge.alive, true, 'no knock spent the Bomb mid-swing');
  assert.equal(charge.data.armed, true, 'still armed after five breaks');
  assert.equal(charge.data.hostId, h.core.id, 'still riding the core');
  h.tap(h.wasps[0]);
  for (let i = 0; i < 1500 && !h.bursts.length; i++) h.step();
  assert.equal(h.bursts.length, 1, 'the flying haul bursts');
  for (let i = 0; i < 40 && !h.detonated.some(d => d.trigger === 'haul_burst'); i++) h.step();
  const boom = h.detonated.find(d => d.trigger === 'haul_burst');
  assert.ok(boom, 'the Bomb goes off on the burst fuse');
  assert.ok(boom.tick - h.bursts[0].tick <= 12,
    `within 12 ticks of the burst (burst ${h.bursts[0].tick}, boom ${boom.tick})`);
});

test('sim: a second press sets the haul Bomb off mid-swing', { timeout: 180_000 }, async t => {
  const h = await bombBoot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 0 }),
    wasp: enemy('wasp_swarmer', 170, 0),
  }));
  h.wasp.hull = 55; h.wasp.hullMax = 55; h.wasp.shield = 0; h.wasp.shieldMax = 0;
  h.step();
  h.tap(h.core);
  const charge = h.throwAt(h.core);
  for (let i = 0; i < 240 && charge.data.hostId !== h.core.id; i++) h.step();
  assert.equal(charge.data.hostId, h.core.id, 'the Bomb rides the core');
  deliverPhysicalImpulse(h.state, h.core, { x: 0, z: h.core.mass * 120 });
  for (let i = 0; i < 300 && h.state.haul.ships.length === 0; i++) h.step();
  assert.equal(h.state.haul.ships.length, 1, 'one ship aboard');
  h.pressAgain();
  h.run(10);
  assert.equal(h.detonated.some(d => d.id === charge.id), true, 'the second press sets it off');
  assert.equal(charge.alive, false, 'the Bomb is spent');
});

test('sim: a Bomb thrown at a dead ship aboard the haul rides the core', { timeout: 180_000 }, async t => {
  const h = await bombBoot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }),
    wasp: enemy('wasp_swarmer', 170, 0),
  }));
  h.wasp.hull = 55; h.wasp.hullMax = 55; h.wasp.shield = 0; h.wasp.shieldMax = 0;
  h.step();
  h.tap(h.core);
  for (let i = 0; i < 300 && h.state.haul.ships.length === 0; i++) h.step();
  assert.equal(h.state.haul.ships.length, 1, 'one ship aboard');
  h.run(10);
  const aboard = h.state.entities.get(h.state.haul.ships[0].id);
  const stray = [...h.state.entities.values()]
    .filter(e => (e.type === 'wreck' || e.type === 'debris') && !e._haul
      && Math.hypot(e.pos.x - h.core.pos.x, e.pos.z - h.core.pos.z) < 60)
    .map(e => e.id);
  for (const id of stray) h.ctx.helpers.removeEntity(id, { reason: 'test' });
  deliverPhysicalImpulse(h.state, h.core, { x: -h.core.mass * h.core.vel.x, z: -h.core.mass * h.core.vel.z });
  h.step(); h.step();
  const charge = h.throwAtPoint({ ...aboard.pos });
  for (let i = 0; i < 300 && charge.data.hostId !== h.core.id; i++) h.step();
  assert.equal(charge.data.hostId, h.core.id, 'stuck to the core at the point by the ship aboard');
});

test('sim: a Bomb sticks to a loose wreck and to the crate on the Rope, and never to a wall', { timeout: 180_000 }, async t => {
  const wreckBoot = await bombBoot(t, ({ looseWreck }) => ({ wreck: looseWreck(170, 0) }));
  const atWreck = wreckBoot.throwAt(wreckBoot.wreck);
  for (let i = 0; i < 240 && atWreck.data.hostId !== wreckBoot.wreck.id; i++) wreckBoot.step();
  assert.equal(atWreck.data.hostId, wreckBoot.wreck.id, 'the Bomb sticks to a loose wreck');

  const spill = await bombBoot(t, ({ crate }) => ({ core: crate(170, -70, { x: 0, z: 0 }) }));
  spill.step();
  spill.tap(spill.core);
  assert.equal(spill.state.player.tether.targetId, spill.core.id, 'the spill crate is on the Rope');
  const atCrate = spill.throwAt(spill.core);
  for (let i = 0; i < 240 && atCrate.data.hostId !== spill.core.id; i++) spill.step();
  assert.equal(atCrate.data.hostId, spill.core.id, 'the Bomb sticks to the crate on the Rope');

  const wallBoot = await bombBoot(t, ({ wall }) => ({ wallBody: wall(170, 0) }));
  const atWall = wallBoot.throwAt(wallBoot.wallBody);
  wallBoot.run(90);
  assert.equal(atWall.data.hostId, null, 'the Bomb never sticks to a wall');
});

test('sim: a ship knocked into a wall with a Bomb still goes off at once when it is no part of a haul', { timeout: 180_000 }, async t => {
  const h = await bombBoot(t, ({ enemy, wall }) => ({
    wasp: enemy('wasp_swarmer', 170, 0),
    wallBody: wall(340, 0),
  }));
  const charge = h.throwAt(h.wasp);
  for (let i = 0; i < 240 && charge.data.hostId !== h.wasp.id; i++) h.step();
  assert.equal(charge.data.hostId, h.wasp.id, 'the Bomb rides the ship');
  deliverPhysicalImpulse(h.state, h.wasp, { x: h.wasp.mass * 300, z: 0 });
  for (let i = 0; i < 240 && !h.detonated.some(d => d.id === charge.id); i++) h.step();
  assert.equal(h.detonated.some(d => d.id === charge.id && d.trigger === 'slam'), true,
    'the knock into the wall sets it off at once');
});
