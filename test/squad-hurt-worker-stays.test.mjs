// The Fleet's candle tenders carry a fighting hull's retreat order. A drifting wreck cracked one on its
// mark, nobody was shooting, and it flew out of the sector at full speed while the other four waited.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SquadCommander } from '../src/ai/squad.js';
import { ObjectiveKind } from '../src/ai/contracts.js';

const SHIP = 10;
const behavior = { pursuitCommitment: 0.5, preferredRange: 440, liveFormation: 'line', retreatHullFraction: 0.38,
  combatDoctrineId: 'ranged_disengager', destroyTarget: true, disableChance: 0.3, disableThenRun: false,
  firstFire: false, stationDefenseAggression: 0 };

function order({ roe, hostile = false }) {
  const commander = new SquadCommander({ seed: 47, config: { minTacticTicks: 0, freezeResults: false } });
  commander.registerSquad({ id: 'wing', faction: 'faction_scn', members: [{ id: SHIP, capabilities: ['drive', 'weapon'],
    factionBehavior: behavior }] });
  const contacts = hostile ? [{ kind: 'ship', id: 1, hostile: true, alive: true, visible: true, confidence: 1,
    threat: 0.6, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 }] : [];
  let result;
  for (let tick = 1; tick <= 5; tick++) {
    result = commander.update('wing', tick, new Map([[SHIP, { tick, contacts, events: [], self: { id: SHIP, team: 2,
      alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 21, hullFraction: 0.29, disabled: false,
      tethered: false, capabilities: ['drive', 'weapon'], roe, factionBehavior: behavior } }]]));
  }
  return result.directives.get(SHIP).objective.kind;
}

test('a hurt worker with nobody to run from stays at its post', () => {
  assert.notEqual(order({ roe: 'hold_fire' }), ObjectiveKind.RETREAT);
});

test('it still runs from an enemy, and a hurt fighter still breaks off', () => {
  assert.equal(order({ roe: 'hold_fire', hostile: true }), ObjectiveKind.RETREAT);
  assert.equal(order({ roe: 'weapons_free' }), ObjectiveKind.RETREAT);
});
