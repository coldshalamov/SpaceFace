// Relics are bolted to their power: one table (src/data/relics.js), one grant
// ledger (state.world.alienEcology.uniqueGrants), no inventory slot. A freed
// relic body creeps to the ship and is taken on touch (src/systems/relicLedger.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELICS,
  relicById,
  hasRelic,
  relicCount,
  relicsForPower,
  grantRelic,
} from '../src/data/relics.js';
import {
  relicBodySpec,
  spawnAtHeight,
  steerBodyToward,
  tickRelicBody,
} from '../src/systems/relicLedger.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';

function makeBus() {
  const emits = [];
  return { emits, bus: { emit: (type, p) => emits.push({ type, p }) } };
}

function relicBody(id, x, z, y = 0) {
  return {
    type: 'debris', alive: true,
    pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 },
    radius: 6, mass: 3,
    data: { relicId: id },
  };
}

function stateWithPlayer(px, pz) {
  const player = relicBody('__player__', px, pz);
  player.id = 1;
  player.type = 'player';
  delete player.data;
  const state = { world: {}, simTime: 7, playerId: 1, entities: new Map([[1, player]]) };
  return { state, player };
}

test('the relic table: eight rows, two per power, no shouting', () => {
  assert.equal(RELICS.length, 8);
  assert.equal(new Set(RELICS.map((r) => r.id)).size, 8, 'relic ids are unique');
  assert.deepEqual(RELICS.map((r) => r.rung), [1, 2, 3, 4, 5, 6, 7, 8], 'rows are in rung order');
  for (const power of ['rope', 'pin', 'pull', 'telekinesis']) {
    assert.equal(RELICS.filter((r) => r.power === power).length, 2, `exactly two ${power} relics`);
  }
  for (const row of RELICS) {
    assert.ok(Object.isFrozen(row), `${row.id} row is frozen`);
    assert.ok(!row.line.includes('!'), `${row.id} line has no '!': ${row.line}`);
    assert.equal(relicById(row.id), row);
  }
  assert.equal(relicById('relic_nope'), null);
  assert.ok(Object.isFrozen(RELICS));
});

test('grantRelic writes the ledger once, at simTime 0 included, and emits relic:fitted', () => {
  const state = { world: {}, simTime: 0 };
  const { emits, bus } = makeBus();
  assert.equal(grantRelic(state, bus, 'relic_eye', 't'), true);
  assert.equal(state.world.alienEcology.uniqueGrants.relic_eye, 0, 'a grant at t=0 is still a grant');
  assert.equal(emits.length, 1);
  assert.equal(emits[0].type, 'relic:fitted');
  assert.equal(emits[0].p.relicId, 'relic_eye');
  assert.equal(emits[0].p.power, 'rope');
  assert.equal(emits[0].p.name, 'The Eye');
  assert.equal(emits[0].p.via, 't');

  assert.equal(grantRelic(state, bus, 'relic_eye', 't'), false, 'second grant is refused');
  assert.equal(emits.length, 1, 'second grant emits nothing');

  assert.equal(grantRelic(state, bus, 'relic_nope', 't'), false, 'unknown id is refused');
  assert.equal(emits.length, 1);
});

test('hasRelic is a pure read: it never creates ecology state', () => {
  const state = { world: {} };
  assert.equal(hasRelic(state, 'relic_eye'), false);
  assert.equal('alienEcology' in state.world, false, 'world gained no alienEcology key');
  assert.equal(relicCount(state), 0);
  assert.deepEqual(relicsForPower(state, 'rope'), []);
  assert.equal('alienEcology' in state.world, false, 'count/reads still create nothing');
});

test('relicsForPower returns owned rows in rung order', () => {
  const state = { world: {}, simTime: 3 };
  grantRelic(state, null, 'relic_eye', 'test'); // rung 8, rope
  grantRelic(state, null, 'mod_resonant_massline_m', 'test'); // rung 1, rope
  grantRelic(state, null, 'relic_seal', 'test'); // pin, not asked for
  assert.deepEqual(
    relicsForPower(state, 'rope').map((r) => r.id),
    ['mod_resonant_massline_m', 'relic_eye'],
    'rope relics come back in rung order, owned only',
  );
  assert.equal(relicCount(state), 3);
});

test('relicBodySpec is an invulnerable story prop at the authored height', () => {
  const spec = relicBodySpec('relic_counterweight', { x: 10, y: -140, z: 20 }, 'sector_dione_lane');
  assert.equal(spec.type, 'debris');
  assert.deepEqual(spec.pos, { x: 10, y: -140, z: 20 });
  assert.equal(spec.radius, 6);
  assert.equal(spec.mass, 3);
  assert.equal(spec.hull, 400);
  assert.equal(spec.flags.invuln, true, 'the damage router gate keeps a relic from being destroyed');
  assert.equal(spec.homeSectorId, 'sector_dione_lane');
  assert.equal(spec.data.relicId, 'relic_counterweight');
  assert.equal(spec.data.parentType, 'story_prop');
  assert.equal(spec.data.callsign, 'OLD SIGNATURE');
  assert.equal(spec.data.scanLabel, 'The Counterweight — old signature');
  assert.equal(spec.data.scannerSignalKind, 'anomaly');
});

test('spawnAtHeight restores the y the live spawn drops', () => {
  const spec = relicBodySpec('relic_eye', { x: 1, y: -140, z: 2 }, 'sector_pallas_drift');
  const stubSpawn = () => ({ pos: { x: 1, y: 0, z: 2 } });
  const e = spawnAtHeight(stubSpawn, spec);
  assert.equal(e.pos.y, -140);
  assert.equal(spawnAtHeight(() => null, spec), null, 'a failed spawn stays null');
});

test('a freed relic 100 wu out creeps toward the player and queues one impulse', () => {
  const { state } = stateWithPlayer(100, 0);
  const body = relicBody('relic_eye', 0, 0);
  assert.equal(tickRelicBody(state, null, body, 1 / 60), 'creeping');
  const command = consumePhysicsCommand(body);
  assert.ok(command, 'one physics command is queued');
  assert.equal(command.impulses.length, 1);
  assert.ok(command.impulses[0].x > 0, 'the impulse points at the player');
});

test('a freed relic at 10 wu is taken on touch and lands in the ledger', () => {
  const { state } = stateWithPlayer(10, 0);
  const { emits, bus } = makeBus();
  const body = relicBody('relic_eye', 0, 0);
  assert.equal(tickRelicBody(state, bus, body, 1 / 60), 'taken');
  assert.equal(hasRelic(state, 'relic_eye'), true, 'the ledger holds the id');
  assert.equal(emits.filter((e) => e.type === 'relic:fitted').length, 1);
  // Already owned: the next tick still reports taken (caller removes the body).
  assert.equal(tickRelicBody(state, bus, relicBody('relic_eye', 0, 0), 1 / 60), 'taken');
});

test('an un-freed relic is held and queues nothing', () => {
  const { state } = stateWithPlayer(100, 0);
  const body = relicBody('relic_eye', 0, 0);
  assert.equal(tickRelicBody(state, null, body, 1 / 60, { free: false }), 'held');
  assert.equal(consumePhysicsCommand(body), null, 'nothing queued');
  assert.equal(hasRelic(state, 'relic_eye'), false);
  // Out of creep range it is held too; a dead body is gone.
  assert.equal(tickRelicBody(state, null, relicBody('relic_eye', 500, 0), 1 / 60), 'held');
  assert.equal(tickRelicBody(state, null, null, 1 / 60), 'gone');
  assert.equal(tickRelicBody(state, null, { ...relicBody('relic_eye', 0, 0), alive: false }, 1 / 60), 'gone');
});

test('steerBodyToward stops inside 2 wu', () => {
  const body = relicBody('relic_eye', 0, 0);
  body.vel = { x: 8, y: 0, z: 0 };
  assert.equal(steerBodyToward(body, { x: 1, y: 0, z: 0 }, 8, 1 / 60), true);
  const command = consumePhysicsCommand(body);
  assert.ok(command && command.impulses.length === 1);
  assert.ok(command.impulses[0].x < 0, 'the stop impulse opposes the velocity');
});
