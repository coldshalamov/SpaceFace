// INF-053 / sel.targeting S2: a destroyed target has one voice (the world float over the wreck), and
// the lock itself is owned by the sim (combat/targetSelect.js). A lost track is silent and the lock
// can pass to the hostile at the pointer; a corpse or despawned lock never prints; a legal lock is left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as uiRoot from '../src/ui/uiRoot.js';
import { tickSelection } from '../src/combat/targetSelect.js';

function shipLike(id, pos, extra = {}) {
  return { id, type: 'ship', team: 1, alive: true, pos, vel: { x: 0, z: 0 }, data: { encounter: true, ...extra } };
}

function stateWith(player, entities) {
  const map = new Map(entities.map((e) => [e.id, e]));
  return {
    playerId: player.id, entities: map, entityList: entities, player,
    simTime: 1, input: {},
  };
}

test('the lock has no DESTROYED toast voice of its own any more, and no UI picker either', () => {
  assert.equal('destroyedLockToast' in uiRoot, false);
  assert.equal('targetNearestHostileToPlayer' in uiRoot, false, 'the sim owns selection now');
  assert.equal('cycleTarget' in uiRoot, false);
});

test('losing a live track at scanner range frees the guns without acquiring a different hostile', () => {
  const player = { id: 'p', team: 0, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, targetId: 'far', targetKind: 'hostile' };
  const far = shipLike('far', { x: 6000, z: 0 }); // beyond scanner range
  const near = shipLike('near', { x: 800, z: 0 });
  const state = stateWith(player, [player, far, near]);
  tickSelection(state);
  assert.equal(state.player.targetId, null);
  assert.equal(state.player.targetKind, null);
  tickSelection(state);
  assert.equal(state.player.targetId, null, 'an idle mouse stays free after losing the lock');
  const pointed = stateWith({ ...player, targetId: far.id, targetKind: 'hostile' }, [player, far, near]);
  pointed.input.aimWorld = { ...near.pos };
  tickSelection(pointed);
  assert.equal(pointed.player.targetId, near.id, 'a hostile already under the pointer can take the track');
});

test('a dead or despawned hostile lock hands off to the hostile near the pointer', () => {
  const base = { id: 'p', team: 0, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const corpse = { ...shipLike('corpse', { x: 600, z: 0 }), alive: false };
  const near = shipLike('near', { x: 800, z: 0 });
  const dead = stateWith({ ...base, targetId: 'corpse', targetKind: 'hostile' }, [base, corpse, near]);
  dead.input.aimWorld = { x: 800, z: 0 };
  tickSelection(dead);
  assert.equal(dead.player.targetId, 'near', 'feel-frame 31: the hand-off follows the pointer');
  const gone = stateWith({ ...base, targetId: 'despawned', targetKind: 'hostile' }, [base, near]);
  gone.input.aimWorld = { x: 800, z: 0 };
  tickSelection(gone);
  assert.equal(gone.player.targetId, 'near', 'a despawned hostile also hands off');
});

test('a legal lock is untouched by the tick', () => {
  const base = { id: 'p', team: 0, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const raider = shipLike('raider', { x: 900, z: 0 });
  const other = shipLike('other', { x: 300, z: 0 });
  const locked = stateWith({ ...base, targetId: 'raider', targetKind: 'hostile' }, [base, raider, other]);
  tickSelection(locked);
  assert.equal(locked.player.targetId, 'raider');
});
