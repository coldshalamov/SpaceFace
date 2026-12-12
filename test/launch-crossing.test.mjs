import test from 'node:test';
import assert from 'node:assert/strict';
import { getLoadSession, replaceLoadSession } from '../src/core/loadSession.js';
import { render, isEntityRenderRelevant } from '../src/render/renderer.js';

function crossing() {
  const pilot = { type: 'ship', alive: true, id: 7, occupantGeneration: 2, pos: { x: 0, z: 0 } };
  const crate = { type: 'payload', alive: true, id: 8, occupantGeneration: 3, pos: { x: 0, z: 8200 } };
  const line = { state: 'active', ownerId: 7, targetId: 8, ownerGeneration: 2, targetGeneration: 3 };
  const state = {
    entityList: [pilot, crate], entities: new Map([[7, pilot], [8, crate]]),
    playerId: 7, player: { tether: { active: true, targetId: 8, attachmentId: 'rope' } },
    mode: 'paused', world: { currentSectorId: 'port', enterSerial: 41 }, render: {},
    combat: { attachments: { byId: { rope: line } } },
  };
  const owner = { state, _reserveArrivalAsteroidCapacity() {} };
  const session = getLoadSession(owner);
  session.armSectorAdmission(state, 41);
  return { state, owner, session, pilot, crate };
}

test('the paused crossing retains the far end once, and rejects recycled freight', () => {
  const { state, session, pilot, crate } = crossing();
  assert.equal(isEntityRenderRelevant(crate, state), true);
  const rows = [pilot], seen = new Set([pilot.id]);
  session.bindSectorRoster(state, seen, rows);
  assert.equal(session.roster.liveSectorFirstFlightIds, seen);
  assert.deepEqual(rows, [pilot, crate]);
  state.entities.set(crate.id, { ...crate, occupantGeneration: 4 });
  session.armSectorAdmission(state, ++state.world.enterSerial);
  assert.deepEqual([...session.roster.liveSectorFirstFlightIds], [pilot.id]);
  assert.equal(state.mode, 'paused');
});

test('the sliced roster publishes only for its own arrival even across a same-sector replacement', () => {
  const { state, owner, session } = crossing();
  const departed = render._publishArrivalRosterSteps.call(owner, 'port', 1);
  assert.equal(departed.next().done, false);
  const next = replaceLoadSession(owner, state);
  assert.equal(session.holds.sectorShellAdmission, false);
  assert.equal(departed.next().value, null);
  assert.equal(next.roster.arrivalIds, null);
  const incoming = render._publishArrivalRosterSteps.call(owner, 'port', 1);
  for (const _ of incoming) { /* drive the real sliced arrival */ }
  assert.ok(next.roster.arrivalIds.has(state.playerId));
  assert.equal(state.mode, 'paused');
});
