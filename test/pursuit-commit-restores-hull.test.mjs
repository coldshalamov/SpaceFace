// A hostile that shadows a pilot who will not fight is ordered in close for a while. Afterwards it
// must fly its own way again, and no other owner's order may be lost on the way.
import test from 'node:test';
import assert from 'node:assert/strict';

import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { isCorePackCandidate } from '../src/ai/core/brain.js';
import { RulesOfEngagement, activityForEncounterSpawn, setEntityDoctrine } from '../src/ai/doctrine.js';
import { GRAB_COMMIT_S } from '../src/ai/pursuitCommit.js';
import { encounterDirector, PURSUIT_RESOLVE_S } from '../src/systems/encounterDirector.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';

const PLAYER_ID = 1;

// Lawless space, so the chase resolves by coming in close rather than by a patrol.
function chase(enemyId, { ai = {}, data = {} } = {}) {
  const player = { id: PLAYER_ID, type: 'ship', team: 0, alive: true, hull: 200, hullMax: 200,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const spec = makeEnemySpawnSpec(enemyId, 3, { x: 300, z: 0 }, { startedTick: 0 });
  const hull = { ...spec, id: 7, alive: true, vel: { x: 0, z: 0 } };
  Object.assign(hull.data, data);
  Object.assign(hull.data.ai, ai);
  setEntityDoctrine(hull, { activity: activityForEncounterSpawn(
    { id: 'snare', phase: 'conflict', shapeId: 'ambush_snare', anchor: { x: 300, z: 0 } },
    { targetId: PLAYER_ID, role: 'squad' }, { tick: 0 }) });
  hull.data.combat = { ...hull.data.combat, targetId: PLAYER_ID };
  const state = {
    playerId: PLAYER_ID, entities: new Map([[PLAYER_ID, player], [7, hull]]), entityList: [player, hull],
    simTime: 0, tick: 0, mode: 'flight', run: { kind: 'adventure' }, meta: { seed: 1 },
    world: { currentSectorId: 'sector_sker_haven' }, player: { flags: {} }, ui: {},
  };
  const commits = [];
  const director = Object.create(encounterDirector);
  Object.assign(director, { state, helpers: {}, bus: {
    emit(name, payload) { if (name === 'encounter:hostileCommitted') commits.push(payload); }, on() {},
  } });
  const run = (until) => {
    while (state.simTime < until) {
      state.simTime += 1;
      state.tick += 60;
      director._tickHostilePursuitResolution({}, state, state.simTime);
    }
  };
  return { state, hull, player, commits, run };
}

const orders = ({ data: { ai } }) => structuredClone({
  doctrine: ai.combatDoctrineId, profile: ai.factionPresenceDoctrine ?? null, activity: ai.activity, roe: ai.roe,
});
const COMMITTED = PURSUIT_RESOLVE_S + 2;
const RELEASED = COMMITTED + GRAB_COMMIT_S;

test('a Lancer rams for a while, then goes back to its own range and doctrine', () => {
  const h = chase('lancer_sniper', { ai: { factionPresenceDoctrine: {
    pursuitCommitment: 0.4, preferredRange: 420, combatDoctrineId: 'ranged_disengager' } } });
  const own = orders(h.hull);
  assert.equal(own.doctrine, 'ranged_disengager');
  h.run(COMMITTED);
  assert.equal(h.commits.length, 1);
  assert.equal(h.hull.data.ai.combatDoctrineId, 'brawler_commit');
  assert.equal(h.hull.data.ai.activity.preferredRange, 60);
  assert.equal(h.hull.data.ai.factionPresenceDoctrine.preferredRange, 60);
  const revision = h.hull.data.ai.rosterRevision;
  h.run(RELEASED);
  assert.deepEqual(orders(h.hull), own);
  assert.ok(h.hull.data.ai.rosterRevision > revision, 'squad planning sees the change back');
  // A pilot who is still being shadowed is not left with a sniper out of reach for good.
  h.run(RELEASED + PURSUIT_RESOLVE_S + 2);
  assert.equal(h.commits.length, 2);
  h.run(RELEASED + PURSUIT_RESOLVE_S + 2 + GRAB_COMMIT_S);
  assert.deepEqual(orders(h.hull), own, 'a second run gives back the hull, not the first run');
});

test('a Reaver gets its Adventure pack brain back', () => {
  const h = chase('reaver_pirate');
  assert.equal(isCorePackCandidate(h.hull, h.state), true, 'the pack flies it to begin with');
  h.run(COMMITTED);
  assert.equal(isCorePackCandidate(h.hull, h.state), false, 'the order in close takes it out');
  h.run(RELEASED);
  assert.equal(isCorePackCandidate(h.hull, h.state), true);
});

test('a chase that ends early gives the hull back at once', () => {
  const lost = chase('lancer_sniper');
  const own = orders(lost.hull);
  lost.run(COMMITTED);
  lost.player.pos.x = 5000;
  lost.run(COMMITTED + 1);
  assert.deepEqual(orders(lost.hull), own, 'the pilot got away');

  const mercied = chase('lancer_sniper');
  mercied.run(COMMITTED);
  mercied.hull.data.ai.passive = true;
  mercied.run(COMMITTED + 1);
  assert.equal(mercied.hull.data.ai.combatDoctrineId, 'ranged_disengager', 'told to break off');
  assert.equal(mercied.hull.data.ai.passive, true);
  mercied.run(COMMITTED + PURSUIT_RESOLVE_S * 2);
  assert.equal(mercied.commits.length, 1, 'a hull standing down is not sent back in');
});

test("another owner's order survives the end of the chase", () => {
  const h = chase('lancer_sniper');
  const own = orders(h.hull);
  h.run(COMMITTED);
  setEntityDoctrine(h.hull, {
    activity: { kind: 'loiter', reason: 'script:hold', anchor: { x: 9, z: 9 } },
    roe: RulesOfEngagement.HOLD_FIRE, combatDoctrineId: 'escort_screen',
  });
  const theirs = orders(h.hull);
  h.run(RELEASED);
  // Only the faction profile was still the chase's to give back.
  assert.deepEqual(orders(h.hull), { ...theirs, profile: own.profile });
});

test('named aces, authored bosses and capitals are never sent in to ram', () => {
  for (const [enemyId, extra] of [
    ['lancer_sniper', { ai: { namedAceId: 'ace_one' } }],
    ['lancer_sniper', { data: { encounterBoss: true } }],
    ['dreadnought_boss', {}],
  ]) {
    const h = chase(enemyId, extra);
    const own = orders(h.hull);
    h.run(PURSUIT_RESOLVE_S * 3);
    assert.equal(h.commits.length, 0, enemyId);
    assert.deepEqual(orders(h.hull), own);
  }
});

test('Continue in the middle of the run still gives the hull back', async (t) => {
  const host = await bootSimHost({ seed: 47 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 24 });
  const { state, registry } = host;
  const pilot = state.entities.get(state.playerId);
  const spec = makeEnemySpawnSpec('lancer_sniper', 3, { x: pilot.pos.x + 350, z: pilot.pos.z },
    { factionId: 'faction_vael', startedTick: state.tick });
  spec.homeSectorId = state.world.currentSectorId;
  spec.data.ai.spawnContext = 'sg06_reinforcement';
  spec.data.ai.targetId = state.playerId;
  spec.data.patrolIntervened = true; // this chase already had its patrol
  const hull = host.runtime.getHelpers().spawnEntity(spec);
  const own = orders(hull);
  const observe = (dt) => {
    state.simTime += dt;
    registry.get('encounterDirector')._tickHostilePursuitResolution(state.encounterDirector, state, state.simTime);
  };
  observe(0);
  observe(PURSUIT_RESOLVE_S);
  assert.equal(hull.data.ai.combatDoctrineId, 'brawler_commit');
  const envelope = JSON.parse(JSON.stringify(registry.get('save').serialize('pursuit')));
  assert.ok((await host.reload(envelope)).ok);
  const recordId = envelope.data.entities.persistent.find((e) => e.id === hull.id).data.worldRecordId;
  const live = state.entityList.find((e) => e.data?.worldRecordId === recordId);
  assert.equal(live.data.ai.combatDoctrineId, 'brawler_commit');
  observe(GRAB_COMMIT_S);
  assert.deepEqual(orders(live), own);
});
