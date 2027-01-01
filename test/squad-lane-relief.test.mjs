// Adventure gives a pair of hostile ships one gunner and one reserve. The reserve is ordered to keep the
// fire lane clear. A slow hull can end up parked in it all the same, and the gunner then holds fire for the
// ally in front: two dreadnoughts once sat beside a drifting pilot for half a minute without a shot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SquadCommander } from '../src/ai/squad.js';
import { ObjectiveKind } from '../src/ai/contracts.js';

const PILOT = 1, GUNNER = 10, RESERVE = 11, STRIKER = 12;
const caps = ['disable', 'drive', 'ranged', 'screen', 'sensor', 'weapon'];

function wing({ third = false } = {}) {
  const members = [{ id: GUNNER, capabilities: caps }, { id: RESERVE, capabilities: caps }];
  if (third) members.push({ id: STRIKER, capabilities: ['drive', 'ranged', 'sensor', 'weapon'] });
  const commander = new SquadCommander({ seed: 47, config: { minTacticTicks: 0, freezeResults: false } });
  commander.registerSquad({ id: 'wing', doctrine: 'scavenger', faction: 'faction_vael', members });
  const at = { [GUNNER]: { x: 0, z: 0 }, [RESERVE]: { x: 150, z: 200 }, [STRIKER]: { x: 0, z: -200 } };
  const pilot = { kind: 'ship', id: PILOT, hostile: true, alive: true, visible: true, confidence: 1, threat: 0.6,
    pos: { x: 260, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 };
  const perceptions = () => new Map(members.map(({ id }) => [id, { tick: 0, contacts: [pilot], events: [],
    self: { id, team: 1, alive: true, pos: at[id], vel: { x: 0, z: 0 }, rot: 0, radius: 60, hullFraction: 1,
      disabled: false, tethered: false, capabilities: caps, factionBehavior: null } }]));
  const run = (from, to) => {
    let result;
    for (let tick = from; tick <= to; tick++) result = commander.update('wing', tick, perceptions());
    return [...result.directives].filter(([, d]) => d.objective.kind !== ObjectiveKind.SCREEN)
      .map(([id, d]) => (assert.equal(d.objective.targetId, PILOT), id));
  };
  return { commander, at, run };
}

test('a reserve parked in its gunner\'s lane for a second takes a gun of its own', () => {
  const h = wing();
  assert.deepEqual(h.run(1, 200), [GUNNER], 'out of the lane it stays the reserve');
  h.at[RESERVE] = { x: 150, z: 0 };
  assert.deepEqual(h.run(201, 259), [GUNNER], 'crossing the lane is not enough');
  assert.deepEqual(h.run(260, 262), [GUNNER, RESERVE]);
});

test('it goes back to the reserve once the lane has stayed clear, and brief crossings never add up', () => {
  const h = wing();
  h.at[RESERVE] = { x: 150, z: 0 };
  h.run(1, 61);
  h.at[RESERVE] = { x: 150, z: 200 };
  assert.deepEqual(h.run(62, 301), [GUNNER, RESERVE], 'long enough to finish a broadside');
  assert.deepEqual(h.run(302, 304), [GUNNER]);
  for (let tick = 400; tick < 1000; tick += 60) {
    h.at[RESERVE] = { x: 150, z: 0 };
    assert.deepEqual(h.run(tick, tick + 29), [GUNNER]);
    h.at[RESERVE] = { x: 150, z: 200 };
    assert.deepEqual(h.run(tick + 30, tick + 59), [GUNNER]);
  }
});

test('the two-gun limit on one light ship still holds', () => {
  const h = wing({ third: true });
  h.at[RESERVE] = { x: 150, z: 0 };
  assert.deepEqual(h.run(1, 300).sort(), [GUNNER, STRIKER], 'both guns are taken, so the reserve waits');
});

test('a Continue made before this rule starts with no relief, and one made after keeps it', () => {
  const h = wing();
  h.at[RESERVE] = { x: 150, z: 0 };
  h.run(1, 61);
  const { laneRelief, ...older } = structuredClone(h.commander.squads.get('wing'));
  // The same two steps restoreTacticalRuntime takes.
  const load = (row) => { h.commander.registerSquad(row, false); Object.assign(h.commander.squads.get('wing'), row); };
  load({ ...older, laneRelief });
  assert.deepEqual(h.run(62, 62), [GUNNER, RESERVE]);
  load(older);
  assert.deepEqual(h.run(63, 63), [GUNNER]);
});
