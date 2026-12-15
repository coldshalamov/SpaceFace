// FND-STRUCT-10 — the target panel and dock arrival read data/read models, not simulation writers.
//
// 1. IDENTITY_WING_ROLE is owned by src/data/aiBehaviours.js; targetPanel reads it from data and
//    src/ai/squad.js no longer forwards it.
// 2. Wing labels and composition role order are unchanged for the player.
// 3. The weekly digest selection is a pure read model in src/chronicler/digestReadModel.js;
//    dockArrival and the chronicler writer both use it, week rollover and citations unchanged.
// 4. The screens do not import those writer systems.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { IDENTITY_WING_ROLE as dataWingRole } from '../src/data/aiBehaviours.js';
import * as squad from '../src/ai/squad.js';
import { resolveWingComposition } from '../src/ai/squad.js';
import { wingLineFor } from '../src/ui/targetPanel.js';
import {
  CHRONICLER_DIGEST_WEEK_S, chroniclerDigestWeek, selectWeeklyDigest,
} from '../src/chronicler/digestReadModel.js';
import { createSimulation } from '../src/core/sim.js';
import { chronicler } from '../src/systems/chronicler.js';
import {
  buildDockArrival, weeklyDigestLine, weeklyDigestSelection, noteWeeklyDigestDocked,
} from '../src/ui/dockArrival.js';

const source = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const STATION = { id: 'station_helios', name: 'Helios Station', services: ['trade', 'repair', 'refuel'] };

test('wing labels stay in data and the target panel no longer imports the squad writer', () => {
  assert.deepEqual({ ...dataWingRole }, {
    swarm_pack: 'flank',
    ranged_disengager: 'kite',
    mine_layer_wake: 'area_denial',
    shield_breaker: 'shield_breaker',
    escort_screen: 'screen',
    field_anchor_controller: 'screen',
  });
  assert.equal(Object.isFrozen(dataWingRole), true, 'the wing labels stay immutable');
  assert.equal('IDENTITY_WING_ROLE' in squad, false, 'squad.js no longer re-exports the data table');
  const targetPanel = source('src/ui/targetPanel.js');
  assert.match(targetPanel, /import \{ IDENTITY_WING_ROLE \} from '\.\.\/data\/aiBehaviours\.js';/);
  assert.doesNotMatch(targetPanel, /from '\.\.\/ai\/squad\.js'/);
  const squadSource = source('src/ai/squad.js');
  assert.doesNotMatch(squadSource, /export\s*\{\s*IDENTITY_WING_ROLE\s*\}/);
  assert.match(squadSource, /import \{ IDENTITY_WING_ROLE \} from '\.\.\/data\/aiBehaviours\.js';/);
});

test('wing labels and role order are unchanged for the player', () => {
  const roleLabel = (doctrine) => (dataWingRole[doctrine] || 'press').replace(/_/g, ' ').toUpperCase();
  for (const doctrine of [...Object.keys(dataWingRole), 'brawler_commit']) {
    const member = { id: 11, data: { ai: { squadId: 'wolfpack-3', combatDoctrineId: doctrine } } };
    const line = wingLineFor(member, 1);
    assert.ok(line.includes(`· ${roleLabel(doctrine)}`), `${doctrine} reads its role: ${line}`);
  }
  const noIdentity = { id: 11, data: { ai: { squadId: 'wolfpack-3', combatDoctrineId: 'unmapped_doctrine' } } };
  assert.match(wingLineFor(noIdentity, 1), /PRESS/, 'a mapped-but-unlisted doctrine still presses');
  const noDoctrine = { id: 11, data: { ai: { squadId: 'wolfpack-3' } } };
  assert.ok(!wingLineFor(noDoctrine, 1).includes('PRESS'), 'no doctrine invents no role');
  const members = [
    { id: 1, combatDoctrineId: 'ranged_disengager' },
    { id: 2, combatDoctrineId: 'ranged_disengager' },
    { id: 3, combatDoctrineId: 'brawler_commit' },
    { id: 4, combatDoctrineId: 'swarm_pack' },
  ];
  const composition = resolveWingComposition('kite-pack', members, 1);
  assert.equal(composition.grammarId, 'kite_and_bait');
  assert.deepEqual(Object.fromEntries(composition.roles), {
    1: 'kite', 2: 'kite', 3: 'press', 4: 'flank',
  }, 'role assignment order is unchanged');
});

test('the digest read model owns week rollover and leaves the state untouched', () => {
  assert.equal(CHRONICLER_DIGEST_WEEK_S, 4200);
  assert.equal(chroniclerDigestWeek(-4200), 0);
  assert.equal(chroniclerDigestWeek(0), 0);
  assert.equal(chroniclerDigestWeek(4199), 0);
  assert.equal(chroniclerDigestWeek(4200), 1);
  assert.equal(chroniclerDigestWeek(8399), 1);
  assert.equal(chroniclerDigestWeek(8400), 2);
  assert.equal(chroniclerDigestWeek(Number.NaN), 0);
  assert.equal(chroniclerDigestWeek(undefined), 0);

  const sim = createSimulation({ seed: 4242, systems: [chronicler] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.simTime = CHRONICLER_DIGEST_WEEK_S + 100;
  state.tick = Math.round(state.simTime * 60);
  bus.emit('economy:tradeCompleted', {
    side: 'sell', commodityId: 'cmdty_food', stationId: 'station_helios',
    qty: 5, total: 500, receiptId: 'trade_read_model',
  });
  bus.emit('distress:rescued', {
    distressId: 'pod_read_model', targetId: 'ship_read_model', name: 'Readmodel Hauler',
  });
  sim.step();
  sim.step();
  const before = JSON.stringify(state);
  const selection = selectWeeklyDigest(state);
  assert.equal(JSON.stringify(state), before, 'selecting the digest never mutates state');
  assert.ok(selection, 'a fresh week has a digest selection');
  assert.deepEqual(Object.keys(selection).sort(), ['factId', 'score', 'storyId', 'summary', 'title', 'week']);
  assert.equal(selection.week, 1);
  assert.match(selection.summary, /Readmodel Hauler/, 'the bigger rescue outranks the sale');
  assert.equal(weeklyDigestSelection(state).factId, selection.factId);
});

test('dock arrival reads the same weekly digest from the pure model, once per week', () => {
  const sim = createSimulation({ seed: 4242, systems: [chronicler] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.simTime = CHRONICLER_DIGEST_WEEK_S + 100;
  state.tick = Math.round(state.simTime * 60);
  bus.emit('distress:rescued', {
    distressId: 'pod_dock_read_model', targetId: 'ship_dock_read_model', name: 'Dockread Hauler',
  });
  sim.step();
  sim.step();
  const selection = selectWeeklyDigest(state);
  assert.ok(selection);
  const view = buildDockArrival(state, STATION);
  assert.match(view.digest, /^WEEKLY DIGEST: /);
  assert.ok(view.digest.includes(`[${selection.factId}]`), `the line cites the selection: ${view.digest}`);
  assert.equal(view.digestLine, view.digest);
  assert.equal(weeklyDigestLine(state), view.digest);
  assert.equal(noteWeeklyDigestDocked(state, selection), selection.factId);
  assert.equal(selectWeeklyDigest(state), null, 'the same week stays silent after the dock');
  assert.equal(weeklyDigestLine(state), null);
  assert.equal(buildDockArrival(state, STATION).digest, null);

  state.simTime = 2 * CHRONICLER_DIGEST_WEEK_S + 100;
  state.tick = Math.round(state.simTime * 60);
  bus.emit('distress:rescued', {
    distressId: 'pod_dock_read_model_2', targetId: 'ship_dock_read_model_2', name: 'Secondread Hauler',
  });
  sim.step();
  sim.step();
  const second = selectWeeklyDigest(state);
  assert.ok(second, 'the next week with history has a new digest');
  assert.equal(second.week, 2);
  assert.notEqual(second.factId, selection.factId, 'old cited facts never replay');
  assert.match(second.summary, /Secondread Hauler/);
});

test('the dock and target screens read data and read models, not writer systems', () => {
  const dockArrival = source('src/ui/dockArrival.js');
  assert.match(dockArrival, /from '\.\.\/chronicler\/digestReadModel\.js'/);
  assert.doesNotMatch(dockArrival, /from '\.\.\/systems\/chronicler\.js'/);
  const chroniclerSource = source('src/systems/chronicler.js');
  assert.match(chroniclerSource, /import \{ priority \} from '\.\.\/chronicler\/digestReadModel\.js';/);
  assert.doesNotMatch(chroniclerSource,
    /(?:export\s+)?(?:const|function)\s+(?:CHRONICLER_DIGEST_WEEK_S|chroniclerDigestWeek|selectWeeklyDigest)\b/,
    'the writer no longer owns the digest selection');
  const readModel = source('src/chronicler/digestReadModel.js');
  assert.doesNotMatch(readModel, /from '\.\.\/systems\//, 'the read model never imports a simulation writer');
  assert.doesNotMatch(readModel, /Math\.random|Date\.now|performance\.now/);
});
