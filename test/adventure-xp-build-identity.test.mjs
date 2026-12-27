import assert from 'node:assert/strict';
import test from 'node:test';
import { adventureXpForLevel, normalizeAdventurePilot } from '../src/data/pilotAdventure.js';
import { runSession } from '../src/systems/runSession.js';

function sessionFor(pilot) {
  const events = [];
  const state = { playerId: 5, player: { pilot }, run: { kind: 'adventure', phase: 'active' } };
  const session = Object.assign(Object.create(runSession), { state, _emit: (id, value) => events.push([id, value]) });
  return { session, state, events };
}

test('kill XP crosses a level without invalidating the fitted weapons or trained skills', () => {
  const before = normalizeAdventurePilot({ xp: adventureXpForLevel(3) - 1, nodes: ['gunner_rapid_fire'],
    points: { gunner: 1 }, fitted: { gunner_bounce: 1 } });
  const { session, state, events } = sessionFor(before);
  assert.equal(session.awardAdventureXp({ xp: 1, source: 'kill' }), true);
  const next = state.player.pilot;
  assert.notEqual(next, before);
  assert.equal(next.nodes, before.nodes);
  assert.equal(next.fitted, before.fitted);
  assert.equal(before.level, 2);
  assert.equal(next.level, 3);
  assert.equal(next.banked, 1);
  assert.deepEqual(events.map(([id]) => id), ['pilot:xpAwarded', 'pilot:levelUp', 'toast']);
  assert.deepEqual(events[1][1], { door: 'adventure', level: 3, previousLevel: 2, banked: 1, entityId: 5 });
  session.awardAdventureXp({ xp: 1, source: 'kill' });
  assert.equal(state.player.pilot.nodes, before.nodes);
  assert.equal(state.player.pilot.fitted, before.fitted);
  assert.equal(events.length, 4);
});

test('XP still normalizes damaged records and derives the previous level from XP', () => {
  for (const raw of [undefined, null, [], {
    xp: adventureXpForLevel(2) - .5, level: 75, points: { gunner: 9 },
    nodes: ['gunner_rapid_fire', null, 'gunner_rapid_fire'], fitted: { gunner_bounce: 99, unknown: 2 },
  }]) {
    const { session, state, events } = sessionFor(raw);
    const before = normalizeAdventurePilot(raw);
    const expected = normalizeAdventurePilot({ ...before, xp: before.xp + 1 });
    session.awardAdventureXp({ xp: 1.9 });
    assert.deepEqual(state.player.pilot, expected);
    if (raw?.fitted) {
      assert.notEqual(state.player.pilot.nodes, raw.nodes);
      assert.notEqual(state.player.pilot.fitted, raw.fitted);
      assert.equal(events[1][1].previousLevel, before.level);
      assert.equal(events[1][1].banked, 0);
    }
  }
});
