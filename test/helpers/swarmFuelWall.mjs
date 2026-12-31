// The staged Foundry fixture uses Rapier, a fixed starting mark and a
// replenished hull. It measures the cast and the throw, never survival.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { FOUNDRY_WALLS } from '../../src/data/foundryStages.js';
import { DT, bootFoundrySwarm, steer } from './foundryHallRuntime.mjs';

const SEED = 4242;
const fuel = FOUNDRY_WALLS.find(w => w.id === 'fuel_wall');

export async function startStage(startWave, place = null) {
  const game = await bootFoundrySwarm({ startWave, seed: SEED, request: { foundryStages: 4 } });
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  const ships = () => state.entityList.filter((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival' && e.data.lootTableId);
  const landed = ships().map((e) => ({ enemyId: e.data.lootTableId, count: 1, s: 0 }));
  const start = state.simTime;
  const now = () => state.simTime - start;
  bus.on('run:waveMaterialized', (p) => { if (p.admitted) landed.push({ enemyId: p.enemyId, count: p.admitted, s: now(), at: p.arrival }); });
  if (place) {
    Object.assign(player.pos, { x: hall.at.x + place[0], z: hall.at.z + place[1] });
    Object.assign(player.prevPos ?? {}, player.pos);
    (player.flags ??= {}).noInterp = true;
    runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  }
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  runtime.step(DT);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  const step = (seconds, each = null) => { for (let i = 0; i < seconds * 60; i++) { player.hull = player.hullMax; runtime.step(DT); each?.(); } };
  return { ...game, hall, landed, ships, step, now };
}

export async function throwAtFuelWall({ start = -300, release = -535, boost = false } = {}) {
  const h = await startStage(3, [start, fuel.z]);
  const { runtime, state, player, hall, bus } = h;
  try {
    const [dart] = h.ships();
    const out = { seed: SEED, wave: 3, start, release, boost, kind: dart?.data?.lootTableId,
      dartId: dart?.id, wall: [], blasts: [], path: [] };
    if (out.kind !== 'detonator_dart') return out;
    const x = e => e.pos.x - hall.at.x;
    const z = e => e.pos.z - hall.at.z;
    const secs = () => +h.now().toFixed(3);
    const pose = e => [x(e), z(e), e.vel.x, e.vel.z].map(Math.round);
    const sample = () => ({ t: secs(), pilot: pose(player), dart: pose(dart),
      held: state.player.tether?.active ? state.player.tether.targetId : null, alive: dart.alive });
    bus.on('foundry:wall', p => out.wall.push([p.wallId, p.to, p.bodyId, p.byPilot]));
    bus.on('detonator:detonated', p => out.blasts.push({ t: secs(), id: p.entityId,
      by: p.killerId, x: Math.round(p.pos.x - hall.at.x), z: Math.round(p.pos.z - hall.at.z) }));
    bus.on('entity:killed', p => {
      if (p.id === dart.id) out.lost = { t: secs(), kind: p.provenance?.kind, other: p.impactorId };
    });
    const press = () => {
      state.input.actions.tetherFire = true;
      h.step(DT);
      state.input.actions.tetherFire = false;
      state.input.tetherPointer = null;
    };
    const far = () => Math.hypot(dart.pos.x - player.pos.x, dart.pos.z - player.pos.z);
    for (let i = 0; i < 600 && far() > 200 && dart.alive; i++) h.step(DT);
    out.approach = sample();
    if (!dart.alive) return out;
    state.input.tetherPointer = { x: dart.pos.x, z: dart.pos.z, active: true, screenX: 545, screenY: 348 };
    press();
    h.step(DT);
    out.catch = sample();
    if (out.catch.held !== dart.id) return out;
    for (let i = 0; i < 600 && x(player) > release; i++) {
      steer(state, player, -1, (fuel.z - z(player)) / 200, { boost });
      h.step(DT);
      if (i % 20 === 0) out.path.push(sample());
      if (!dart.alive || out.wall.length) break;
    }
    out.cut = sample();
    if (out.cut.held === dart.id) press();
    out.free = sample();
    for (let i = 0; i < 180 && !out.wall.length; i++) {
      steer(state, player, 1, -1);
      h.step(DT);
      if (dart.alive && i % 12 === 0) out.path.push(sample());
    }
    out.end = sample();
    return out;
  } finally { runtime.dispose(); }
}

export function checkThrow(out) {
  const detail = () => JSON.stringify(out);
  assert.equal(out.kind, 'detonator_dart');
  assert.ok(out.approach.t > 3, 'time to catch the first Dart ' + detail());
  assert.equal(out.catch?.held, out.dartId, detail());
  assert.equal(out.cut?.held, out.dartId, detail());
  assert.equal(out.free?.held, null, detail());
  assert.deepEqual(out.wall, [['fuel_wall', 'open', out.dartId, true]], detail());
  assert.ok(out.blasts.length <= 1, 'no second Dart reached the pilot first ' + detail());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const row = await throwAtFuelWall();
  console.log(JSON.stringify(row));
  checkThrow(row);
}
