import { test } from 'node:test';
import assert from 'node:assert/strict';
import { censusMinimapContacts, createMinimapCensus } from '../src/ui/chart/chartMinimap.js';

test('the Crucible minimap drops sector infrastructure but retains room and wave markers', () => {
  const state = { playerId: 1, factions: {}, run: { kind: null, phase: 'inactive' } };
  const player = { id: 1, pos: { x: 0, z: 0 }, team: 0 };
  const mk = (id, type, data) => ({ id, type, data, pos: { x: id * 20, z: 0 }, alive: true, team: 0 });
  const ambientStation = mk(2, 'station', { isGate: true });
  const ambientBeacon = mk(3, 'beacon', {});
  const room = mk(4, 'station', { roomOwner: 'survival-arena' });
  const flare = mk(5, 'beacon', { swarmGateFlare: true });
  const enemy = mk(6, 'ship', { runCohort: 'survival' }); enemy.team = 2;
  const contacts = [ambientStation, ambientBeacon, room, flare, enemy];
  const census = createMinimapCensus();
  const { hostile: hostileMarks, infrastructure: infrastructureMarks, neutral: neutralMarks } = census;
  const run = () => censusMinimapContacts(census, { contacts, player, state, range: 4000, targetId: null,
    hostileOf: e => e === enemy });
  run();
  assert.ok(infrastructureMarks.some(m => m.entity === ambientStation));
  state.run = { kind: 'survival', phase: 'active' };
  run();
  assert.ok(!infrastructureMarks.some(m => m.entity === ambientStation));
  assert.ok(!neutralMarks.some(m => m.entity === ambientBeacon));
  assert.ok(infrastructureMarks.some(m => m.entity === room));
  assert.ok(neutralMarks.some(m => m.entity === flare));
  assert.ok(hostileMarks.some(m => m.entity === enemy));
  state.run.phase = 'inactive';
  run();
  assert.ok(infrastructureMarks.some(m => m.entity === ambientStation));
});
