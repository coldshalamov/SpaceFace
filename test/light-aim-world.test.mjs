// The pilot's lock on a swarm body inside the production sim host: locked by id, sought by a real missile,
// carried across a grab and back, ended by its death.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { WEAPONS } from '../src/data/weapons.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { resolveAimPoint } from '../src/combat/aimPoint.js';
import { bodyOf, lightGrabOf } from '../src/core/battle/lightGrab.js';
import * as L from '../src/core/battle/battleLayout.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state;
const player = () => state.entities.get(state.playerId);
const table = () => h.runtime.getHelpers().lightTable();
const send = async (n) => { player().flags.invuln = true; await h.send(n); };

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies >= 24); i++) await send(4);
});
after(() => h?.dispose());

/** One wasp row straight ahead of the nose, the rest of the swarm cleared away. */
async function oneAhead(distance) {
  const pack = h.runtime.getHelpers().pack;
  const p = player();
  pack.strike({ pos: { x: p.pos.x, z: p.pos.z }, radius: 4000, damage: 1e6, ownerId: state.playerId });
  await send(2);
  const at = { x: p.pos.x + Math.cos(p.rot) * distance, z: p.pos.z + Math.sin(p.rot) * distance };
  pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, ...at });
  await send(2);
  const t = table();
  const row = lightGrabOf(state).nearestHostile(at.x, at.z, 200);
  assert.ok(row, 'the row was born');
  const slot = Number(row.id.split(':')[1]);
  return { id: row.id, slot, t, at };
}

function hold({ t, slot }, distance, hull, aside = 0) {
  const p = player(), w = t.world;
  const c = Math.cos(p.rot), s = Math.sin(p.rot);
  w.body.X[slot] = p.pos.x + c * distance - s * aside - t.origin.x;
  w.body.Z[slot] = p.pos.z + s * distance + c * aside - t.origin.z;
  w.body.VX[slot] = w.body.VZ[slot] = 0;
  if (hull != null) { w.body.HULL[slot] = w.body.HULLMAX[slot] = hull; w.body.SHIELD[slot] = 0; }
}

function lock(x, z) {
  state.input.selectEdges = [{ kind: 'pick', x, z }];
  tickSelection(state);
  state.input.selectEdges = [];
}

/** The arena's crates and pebbles near the pilot: one sat on the launch line and took the round meant for the row. */
function clearLane() {
  const { removeEntity } = h.runtime.getHelpers(), p = player();
  const loose = state.entityList.filter((e) => ['prop', 'asteroid', 'debris', 'wreck'].includes(e.type)
    && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 500);
  for (const e of loose) removeEntity(e.id);
  // The setup strike also made physical shards outside entityList. One can
  // kill the target before the rack locks, just like a full-size wreck.
  const t = table();
  for (let i = 0; i < t.world.h[L.H_BHIGH]; i++) {
    if (t.world.mark.CLASS[i] === L.PIECE && Math.hypot(t.x(i) - p.pos.x, t.z(i) - p.pos.z) < 500) t.free(i);
  }
}

const missile = () => WEAPONS.find((w) => w.tracking === 'homing' && !w.swarmSeekers);

test('a locked row is aimed at, locked by the rack, sought and killed by a real missile', async () => {
  const target = await oneAhead(260);
  clearLane();
  hold(target, 260, 4);
  await send(1);
  const row = bodyOf(state, target.id);
  lock(row.pos.x, row.pos.z);
  assert.equal(state.player.targetId, target.id);
  assert.equal(state.player.targetKind, 'hostile');
  assert.equal(resolveAimPoint(state).kind, 'hostile');

  const def = missile();
  const p = player();
  const weapons = h.registry.get('weapons');
  const mount = { ...p.data.weapons[0], defId: def.id, tracking: 'homing', lockTimeS: 0.2, range: 900, _cooldown: 0, facing: 'front' };
  p.data.weapons = [mount];
  p.data.cap = p.data.capMax = 1e6;
  for (let i = 0; i < 40 && !(p.data.combat.lockProgress >= 1); i++) { hold(target, 260); await send(1); }
  assert.equal(p.data.combat.lockTarget, target.id);
  assert.ok(p.data.combat.lockProgress >= 1, 'the rack locked the row');

  hold(target, 260);
  weapons._serviceShip(p, true, true, 1 / 60, state, p.rot, null, null);
  const round = state.entityList.find((e) => e.type === 'projectile' && e.data?.targetId === target.id);
  assert.ok(round, 'the missile left homing on the row');
  // Step the row well off the launch line: only a round that steers after it can reach it there.
  p.data.weapons = [];
  const gen = Number(target.id.split(':')[2]);
  const side = { x: -Math.sin(p.rot), z: Math.cos(p.rot) };
  let turned = 0, last = null;
  for (let i = 0; i < 180 && target.t.live(target.slot, gen); i++) {
    hold(target, 260, null, 110);
    await send(1);
    if (!round.alive) continue;
    turned = Math.max(turned, round.vel.x * side.x + round.vel.z * side.z);
    last = { x: round.pos.x, z: round.pos.z };
  }
  assert.ok(turned > 40, `the round steered after the row, sideways ${turned}`);
  assert.equal(bodyOf(state, target.id), null, 'the missile killed it');
  const gone = Math.hypot(last.x - target.t.x(target.slot), last.z - target.t.z(target.slot));
  assert.ok(gone < 60, `the round ended on the row, ${gone} away`);
  await send(2);
  assert.notEqual(state.player.targetId, target.id, 'the lock ended with it');
});

test('a grab moves the lock and the missiles to the full body, and settling moves them back', async () => {
  player().data.weapons = []; // nothing shoots it: a hit body tumbles, and a tumbling body stays a body
  const target = await oneAhead(300);
  hold(target, 300, 500);
  await send(1);
  const row = bodyOf(state, target.id);
  lock(row.pos.x, row.pos.z);
  assert.equal(state.player.targetId, target.id);
  const bodies = lightGrabOf(state);
  const made = bodies.take(target.id);
  assert.ok(made, 'grabbed');
  assert.equal(state.player.targetId, made.id);
  await send(1);
  assert.equal(state.player.targetId, made.id, 'the next step does not read the grab as a kill');
  // Whatever the earlier fight left in the air may knock it tumbling; a tumbling body stays a body until it rights.
  for (let i = 0; i < 900 && bodies.isHeld(made.id); i++) await send(1);
  assert.equal(bodies.isHeld(made.id), false, 'a locked body still settles back');
  assert.equal(state.player.targetId, target.id);
  await send(1);
  assert.equal(state.player.targetId, target.id);
});

test('emptying the table ends a lock on a row', async () => {
  const target = await oneAhead(300);
  const row = bodyOf(state, target.id);
  lock(row.pos.x, row.pos.z);
  assert.equal(state.player.targetId, target.id);
  h.registry.get('battle').reset();
  assert.equal(state.player.targetId, null);
});
