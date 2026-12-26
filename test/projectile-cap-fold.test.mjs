// fh2-feel-swarm-curve-13 — Hundreds of bolts, capped and folded into damage at spawn.
// Past PLAYER_PROJECTILE_FOLD_CAP live player rows a new player bullet folds into the YOUNGEST
// live row of the same weapon instead of spawning a body: the damage total is conserved (packet
// channels rescaled to the new total), the row's foldCount counts the shots sharing it, NPC fire
// is untouched, and two runs on the same seed fold identically.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { checkPoolCaps } from '../src/core/poolCaps.js';
import { PROJECTILE_LIVE_CAP, reserveProjectileCapacity } from '../src/combat/projectileFlight.js';
import { combat } from '../src/systems/combat.js';
import { foldShotIntoYoungestPlayerRow, PLAYER_PROJECTILE_FOLD_CAP, weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';

function pulseDef() {
  return WEAPONS.find((row) => row.id === 'wpn_pulse_laser_s');
}

function foldFixture(t) {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -45, z: 0 } });
  state.playerId = player.id;
  const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 },
    radius: 3, hull: 800, hullMax: 800, collides: true });
  const owner = registry.get('weapons');
  const def = pulseDef();
  const fireFrom = (shooter) => owner._spawnProjectile(
    shooter || player, { ...def, defId: def.id }, def, 0, target, false, state, {},
  );
  return { sim, state, registry, owner, player, target, def, fireFrom };
}

function livePlayerRows(state) {
  return state.entityIndex.projectiles.filter(
    (row) => row.alive !== false && row.type === 'projectile' && row.ownerId === state.playerId,
  );
}

function channelTotal(packet) {
  if (!packet || !packet.channels) return 0;
  let sum = 0;
  for (const channel in packet.channels) sum += packet.channels[channel] || 0;
  return sum;
}

test('mixed volleys stop counting once the incoming shot fits, while pool counts remain exact', () => {
  let reads = 0;
  const lane = Array.from({ length: Math.max(PLAYER_PROJECTILE_FOLD_CAP, PROJECTILE_LIVE_CAP) }, (_, i) => ({
    type: 'projectile', alive: true, data: { kind: 'bullet', weaponId: 'pulse' },
    get ownerId() { reads++; return i === 0 ? 1 : 2; },
  }));
  const state = { playerId: 1, entityList: lane.slice(0, PLAYER_PROJECTILE_FOLD_CAP) };
  assert.equal(foldShotIntoYoungestPlayerRow(state, 1, 'pulse', 5, 'kinetic'), null);
  assert.equal(reads, 1, 'a single opposing row rules out a player fold');
  state.entityList = lane.slice(0, PROJECTILE_LIVE_CAP);
  reads = 0;
  assert.equal(reserveProjectileCapacity(state, 1), 0);
  assert.equal(reads, 1, 'the first friendly row leaves a hostile seat');
  assert.equal(checkPoolCaps(state).bolts.count, PROJECTILE_LIVE_CAP - 1);
  assert.equal(reserveProjectileCapacity(state, 2), 1);
  assert.equal(lane[0].alive, true);
  assert.equal(lane[1].alive, false, 'the oldest hostile still yields first');
});

test('500 spawns leave 400 rows and the damage total is conserved', (t) => {
  const { state, def, fireFrom } = foldFixture(t);
  const shotDamage = def.dmg;
  for (let i = 0; i < 500; i++) fireFrom();

  const rows = livePlayerRows(state);
  assert.equal(rows.length, PLAYER_PROJECTILE_FOLD_CAP, 'the fold cap bounds the live rows');
  let scalar = 0;
  let channels = 0;
  let folds = 0;
  for (const row of rows) {
    scalar += row.data.damage || 0;
    channels += channelTotal(row.data.damagePacket);
    folds += row.data.foldCount | 0;
  }
  const expected = 500 * shotDamage;
  assert.ok(Math.abs(scalar - expected) < 1e-6, `scalar damage ${scalar} conserves ${expected}`);
  assert.ok(Math.abs(channels - expected) < 1e-6, `packet channels ${channels} conserve ${expected}`);
  assert.equal(folds, 500 - PLAYER_PROJECTILE_FOLD_CAP, 'every shot past the cap folds');
});

test('the fold lands on the youngest live row of the same weapon, never the oldest', (t) => {
  const { state, def, fireFrom } = foldFixture(t);
  for (let i = 0; i < 500; i++) fireFrom();
  const rows = livePlayerRows(state);
  const oldest = rows[0];
  const youngest = rows[rows.length - 1];
  assert.ok(!oldest.data.foldCount, 'the oldest row took no fold (its damage dies with its clock)');
  assert.ok(Math.abs(oldest.data.damage - def.dmg) < 1e-9, 'the oldest row keeps its own damage');
  assert.equal(youngest.data.foldCount, 500 - PLAYER_PROJECTILE_FOLD_CAP,
    'the youngest row absorbs every fold');
  assert.ok(Math.abs(youngest.data.damage - (def.dmg * (1 + youngest.data.foldCount))) < 1e-6,
    'the folded row carries the summed damage');
  assert.ok(Math.abs(channelTotal(youngest.data.damagePacket) - youngest.data.damage) < 1e-6,
    'the folded row channels stay equal to the row damage');
});

test('NPC fire neither folds nor counts toward the player cap', (t) => {
  const { sim, state, player, fireFrom } = foldFixture(t);
  const npc = sim.spawn({ type: 'ship', team: 1, pos: { x: 45, z: 0 } });
  for (let i = 0; i < PLAYER_PROJECTILE_FOLD_CAP; i++) fireFrom(npc);
  const npcRows = state.entityIndex.projectiles.filter(
    (row) => row.alive !== false && row.type === 'projectile' && row.ownerId !== player.id,
  );
  assert.equal(npcRows.length, PLAYER_PROJECTILE_FOLD_CAP, 'NPC shots spawn without a fold cap');
  assert.ok(npcRows.every((row) => !row.data.foldCount), 'no NPC row is folded');
});

test('missiles never fold: at a full player cap a missile still spawns', (t) => {
  const { state, owner, player, fireFrom } = foldFixture(t);
  const missile = WEAPONS.find((row) => row.id === 'wpn_missile_rack_m');
  for (let i = 0; i < PLAYER_PROJECTILE_FOLD_CAP; i++) fireFrom();
  assert.equal(livePlayerRows(state).length, PLAYER_PROJECTILE_FOLD_CAP, 'the cap is full');
  owner._spawnProjectile(player, { ...missile, defId: missile.id }, missile, 0, null, true, state, {});
  const rows = livePlayerRows(state);
  assert.equal(rows.length, PLAYER_PROJECTILE_FOLD_CAP + 1, 'the missile spawns, it does not fold');
  assert.equal(rows.at(-1).data.kind, 'missile');
  assert.equal(rows.at(-1).data.foldCount, undefined);
});

test('two runs on the same seed fold identically', (t) => {
  const summary = (t2) => {
    const { state, fireFrom } = foldFixture(t2);
    for (let i = 0; i < 500; i++) fireFrom();
    return livePlayerRows(state).map((row) => JSON.stringify({
      id: row.id,
      damage: row.data.damage,
      foldCount: row.data.foldCount | 0,
      x: row.pos.x,
      z: row.pos.z,
    }));
  };
  assert.deepEqual(summary(t), summary(t), 'same seed, same folds, byte for byte');
});
