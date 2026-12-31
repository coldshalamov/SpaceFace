import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { createBus } from '../src/core/eventBus.js';
import { makePanel, sweepDiscVsMovingPanel } from '../src/combat/pylonShieldGeometry.js';
import { bellMirror } from '../src/combat/pylonShieldQuery.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, canonicalSystemId } from '../src/sim/schedule.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { fields } from '../src/systems/fields.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { heldShield } from '../src/systems/heldShield.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';
import { SHIELD_BELL } from '../src/data/hazardTotems.js';
import { OVERHEAD_TILT_DEG } from '../src/data/cameraFraming.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';
import { buildShieldBellVisual, updateShieldBellVisuals } from '../src/render/vfx/hazardShieldBellVfx.js';

test('a grazing round enters and exits the moving Bell between two outside samples', () => {
  const r = SHIELD_BELL.charged.reachWu, edge = r + 1;
  const from = makePanel(0, 0, 0, 0, r), to = makePanel(2, 0, 2, 0, r);
  const hit = {};
  assert.ok(sweepDiscVsMovingPanel(hit, from, to, -2, edge - 0.01, 4, edge - 0.01, 1));
  const x = -Math.sqrt(edge ** 2 - (edge - 0.01) ** 2);
  assert.ok(Math.abs(hit.t - (x + 2) / 4) < 1e-7, 'first contact, in the moving frame');
  assert.ok(Math.abs(Math.hypot(hit.x - 2 * hit.t, hit.z) - r) < 1e-7, 'contact in room coordinates');
  assert.equal(sweepDiscVsMovingPanel(hit, from, to, -2, edge + 0.01, 4, edge + 0.01, 1), false);
});

test('a clean pass outside the Bell cannot pay for crossing its imaginary centre line', () => {
  const r = SHIELD_BELL.charged.reachWu, x = r + 1.07;
  const from = makePanel(0, 0, 0, 0, r), to = makePanel(0.08, 0, 0.08, 0, r);
  const t = (3 * 6 + x * 0.08) / (36 + 0.08 ** 2);
  assert.ok(Math.hypot(x - 0.08 * t, -3 + 6 * t) > r + 1, 'outside at closest approach');
  assert.equal(sweepDiscVsMovingPanel({}, from, to, x, -3, x, 3, 1), false);
});

// The Lagrange planner supplies the live bell. Put a stock Hornet at the chosen tow length
// and let the ordinary F input and the real joint, weapon mounts and projectile sweep do the rest.
async function tow(t, gap) {
  const systems = [input, ships, spawnBudget, runSession, survivalArena, actions, heldShield,
    flightV3, weapons, physics, combat, fields, tetherGameplay];
  const byName = new Map(systems.map(sys => [canonicalSystemId(sys.name), sys]));
  const ordered = order => order.map(name => byName.get(name)).filter(Boolean);
  const sim = createSimulation({ seed: 11, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER) });
  const { state, bus, registry } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.player.combatProfile = 'crucible';
  Object.assign(state.settings.gameplay, { physicsBackend: 'rapier-dynamic', controlScheme: 'pilot' });
  const pilot = sim.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, player: state.player,
    fittings: swarmDoorFittings({ shipId: 'ship_hornet' }, 'wpn_autocannon_s'), pos: { x: 0, z: 0 } }));
  state.playerId = pilot.id;
  const arenaId = 'lagrange_crucible';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }), arenaId, wave: 1, phase: 'wave_intro' };
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 11, arenaId, wave: 1 }), tick: state.tick });
  state.run.phase = 'active';
  noteSwarmPilotAction(state);
  const bell = state.entityList.find(e => e.data?.hazardTotem === 'shield_bell');
  assert.ok(bell);
  const root = buildShieldBellVisual(bell);
  const host = { scene: new THREE.Scene(), state, bus };
  host.scene.add(root);
  t.after(() => root.userData.disposeOwned());
  const draw = () => {
    root.position.set(bell.pos.x, 0, bell.pos.z);
    root.rotation.y = -bell.rot;
    updateShieldBellVisuals(host, state.simTime, SIM_DT);
    host.scene.updateMatrixWorld(true);
  };
  Object.assign(pilot.pos, { x: bell.pos.x + gap, z: bell.pos.z });
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  draw();
  const controls = registry.get('input');
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      sim.step();
      draw();
      controls.commitFlightActions(state.tick);
      const receipts = controls.peekFlightActionReceipts();
      if (receipts?.length) controls.acknowledgeFlightActions(receipts.at(-1).sequence);
    }
  };
  const point = { x: bell.pos.x, z: bell.pos.z, active: true, screenX: 300, screenY: 360 };
  const send = e => controls.ingestLaneDomEvent(e);
  send({ type: 'pointermove', clientX: 300, clientY: 360, overFlightCanvas: true });
  send({ type: 'cursorProjection', ...point, tetherPointer: point });
  send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  send(flightKeyUpDescriptor({ code: 'KeyF' }));
  step(3);
  assert.equal(state.player.tether?.targetId, bell.id);
  const surface = bellMirror(state).bells.find(s => s.bellId === bell.id);
  assert.equal(surface.panel.h, SHIELD_BELL.charged.reachWu);
  return { sim, state, bus, pilot, bell, surface, send, step, root };
}

for (const gap of [80, 155]) test(`Wasp vs Hornet in flight with the Shield Bell at ${gap} units`, async t => {
  const { sim, state, bus, pilot, bell, surface, step, send, root } = await tow(t, gap);
  const start = { ...bell.pos };
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  step(48);
  const guards = root.getObjectByName('bell-guards');
  const sheets = root.getObjectByName('bell-sheets');
  const covered = gap < surface.panel.h;
  assert.equal(guards.count, covered ? 2 : 1);
  assert.equal(sheets.count, 0);
  const wave = materializeWaveBatch(sim, { seed: 11, wave: 1, swarm: true, ownerId: 'survival-wave:1',
    arenaId: state.run.arenaId, enemyId: 'wasp_swarmer', level: 1, count: 1,
    positions: [{ x: pilot.pos.x + 170, z: pilot.pos.z }] });
  const wasp = state.entities.get(wave.spawnedIds[0]);
  assert.ok(wasp?.data.ai.huntPlayer);
  wasp.rot = Math.PI;
  let fire = 0, blocked = 0, hit = 0, stop, flashes = 0;
  bus.on('combat:fire', p => { if (p.ownerId === wasp.id) fire++; });
  bus.on('shieldPylon:contact', p => { if (p.sourceId === wasp.id && p.bellId === bell.id) { blocked++; stop = p; } });
  bus.on('projectile:hit', p => { if (p.ownerId === wasp.id && p.targetId === pilot.id) hit++; });
  const shield = pilot.shield;
  const pool = surface.energy;
  wasp.data.intent = { fire: true, aimAngle: Math.PI };
  step();
  wasp.data.intent.fire = false;
  for (let i = 0; i < 35; i++) {
    step();
    if (stop && sheets.count > 0) {
      flashes++;
      const m = new THREE.Matrix4();
      sheets.getMatrixAt(0, m);
      const p = new THREE.Vector3().applyMatrix4(m).applyMatrix4(sheets.matrixWorld);
      assert.ok(Math.hypot(p.x - stop.x, p.z - stop.z) < 0.001, 'the flash stays where the shot died');
    }
  }
  const travel = Math.hypot(bell.pos.x - start.x, bell.pos.z - start.z);
  t.diagnostic(JSON.stringify({ gap, fire, blocked, hit, shield, after: pilot.shield, pool: surface.energy,
    travel, distance: Math.hypot(pilot.pos.x - bell.pos.x, pilot.pos.z - bell.pos.z) }));
  assert.ok(travel > 10);
  assert.equal(shield, 240);
  assert.equal(fire, 1, 'the Wasp really fired');
  assert.equal(state.player.tether.targetId, bell.id, 'still attached');
  if (covered) {
    assert.equal(blocked, 1);
    assert.ok(flashes > 3, 'the shot leaves a visible patch through subsequent travel');
    assert.ok(surface.energy < pool);
    assert.equal(hit, 0);
    assert.equal(pilot.shield, shield);
    // No steering or aim correction. The pilot can fire out of the moving surface.
    let returned = 0;
    bus.on('projectile:hit', p => { if (p.ownerId === pilot.id && p.targetId === wasp.id) returned++; });
    const cursorWorld = { ...wasp.pos, active: true, screenX: 800, screenY: 360 };
    send({ type: 'pointermove', clientX: 800, clientY: 360, overFlightCanvas: true });
    send({ type: 'cursorProjection', ...cursorWorld, tetherPointer: cursorWorld });
    send({ type: 'mousedown', button: 0, cursorWorld });
    step(15);
    assert.ok(returned > 0, 'the opening gun reached the attacker');
  } else {
    assert.equal(blocked, 0);
    assert.equal(surface.energy, pool);
    assert.equal(hit, 1);
    assert.ok(pilot.shield < shield);
    const open = guards.geometry;
    send(flightKeyDownDescriptor(state, { code: 'BracketLeft' }));
    let ticks = 0;
    while (guards.count !== 2 && ticks < 120) { step(); ticks++; }
    const span = Math.hypot(pilot.pos.x - bell.pos.x, pilot.pos.z - bell.pos.z);
    t.diagnostic(JSON.stringify({ reelTicks: ticks, span, radius: pilot.radius }));
    assert.equal(guards.count, 2, 'reeling the same line brings the Hornet under cover');
    assert.notEqual(guards.geometry, open, 'the exposed indicator repairs its gap');
    assert.ok(span + pilot.radius <= surface.panel.h);
  }
});

test('projected rails follow the tow through a full turn, then fail and return with the pool', t => {
  const bus = createBus(), scene = new THREE.Scene();
  const bell = { id: 7, pos: { x: -100, z: 640 }, occupantGeneration: 2 };
  const pilot = { id: 1, pos: { x: 0, z: 640 }, radius: 16 };
  const entities = new Map([[1, pilot], [7, bell]]);
  const host = { scene, bus, state: { playerId: 1, entities } };
  let root, guards, core;
  const rebuild = () => {
    const old = root;
    root = buildShieldBellVisual(bell);
    scene.add(root);
    if (old) { scene.remove(old); old.userData.disposeOwned(); }
    guards = root.getObjectByName('bell-guards');
    core = root.getObjectByName('bell-core');
  };
  const frame = (now) => {
    root.position.set(bell.pos.x, 0, bell.pos.z);
    root.rotation.y = now * 3.5;
    updateShieldBellVisuals(host, now, SIM_DT, { reducedMotion: true });
    scene.updateMatrixWorld(true);
  };
  rebuild();
  t.after(() => root.userData.disposeOwned());
  frame(0);
  assert.equal(guards.count, 1, 'standing outside the small dormant footprint');
  const radius = SHIELD_BELL.charged.reachWu;
  bus.emit('hazard:totemMode', { coilId: bell.id, mode: 'charged', latched: true, reachWu: radius });
  const matrix = new THREE.Matrix4(), colour = new THREE.Color();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const tilt = OVERHEAD_TILT_DEG * Math.PI / 180, zoom = SWARM_ZOOM.rope;
  let shortest = Infinity, nearest = Infinity;
  for (let step = 0; step < 24; step++) {
    const angle = step * Math.PI / 12, x = Math.cos(angle), z = Math.sin(angle);
    pilot.pos.x = bell.pos.x + 80 * x;
    pilot.pos.z = bell.pos.z + 80 * z;
    frame(step / 24);
    assert.equal(guards.count, 2);
    guards.getMatrixAt(0, matrix);
    camera.position.set(pilot.pos.x, zoom * Math.sin(tilt), pilot.pos.z - zoom * Math.cos(tilt));
    camera.lookAt(pilot.pos.x, 0, pilot.pos.z);
    camera.updateMatrixWorld();
    const rail = guards.geometry.attributes.position;
    const edge = i => {
      const p = new THREE.Vector3().fromBufferAttribute(rail, i).applyMatrix4(matrix).applyMatrix4(guards.matrixWorld);
      const dx = p.x - bell.pos.x, dz = p.z - bell.pos.z;
      assert.ok(Math.abs(Math.hypot(dx, dz) - radius) < 0.001, 'outer rail on the sim boundary');
      nearest = Math.min(nearest, Math.abs(dx * z - dz * x));
      p.project(camera);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1, 'pilot-facing wing stays on screen');
      return new THREE.Vector2(p.x * 640, p.y * 360);
    };
    for (const first of [0, rail.count / 2]) {
      shortest = Math.min(shortest, edge(first).distanceTo(edge(first + rail.count / 2 - 3)));
    }
  }
  t.diagnostic(JSON.stringify({ shortestWingPxAt720p: shortest, aimLaneHalfWidth: nearest }));
  assert.ok(shortest > 60 && nearest > pilot.radius, 'visible and clear of the ship-to-Bell sightline');
  const intact = core.geometry;
  guards.getColorAt(0, colour);
  assert.ok(colour.b > colour.r);
  const pairId = 'bell_7';
  bus.emit('shieldPylon:contact', { pairId, bellId: 7, energyFrac: 0.12, nx: 1, nz: 0 });
  frame(1);
  guards.getColorAt(0, colour);
  assert.ok(colour.r > colour.b && core.material.emissive.r > core.material.emissive.b, 'warning before overload');
  bus.emit('shieldPylon:overloaded', { pairId });
  frame(1.1);
  assert.equal(guards.count, 0);
  assert.notEqual(core.geometry, intact, 'split crest remains legible without flashing or colour');
  scene.remove(root);
  frame(2);
  frame(7.2);
  rebuild();
  frame(7.3);
  assert.equal(guards.count, 0, 'a rebuilt projector stays offline through recovery');
  bus.emit('shieldPylon:recovered', { pairId });
  frame(8.4);
  assert.equal(core.geometry, intact);
  assert.equal(guards.count, 2, 'the charged reach survived the rebuild');
  bell.occupantGeneration++;
  rebuild();
  frame(9);
  assert.equal(guards.count, 1, 'a new occupant starts dormant');
});
