// The Mine Garden's well search reads the fieldEmitter type lane, and the opening raid's
// "carrier escaped intact" manifest comparison no longer rebuilds a string each tick. Both
// must answer exactly what the old full walk and the old JSON.stringify comparison answered.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GARDEN, runtime } from '../src/data/encounters/1204-the-mine-garden.js';
import { manifestLinesMatchEscape } from '../src/data/encounters/344-opening-hauler-raid.js';

function gardenState(extra) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const list = [player, { id: 5, type: 'ship', alive: true, pos: { x: 0, z: 1 }, hull: 100, hullMax: 100 }];
  for (let i = 0; i < 200; i++) list.push({ id: 10 + i, type: i % 2 ? 'asteroid' : 'ship', alive: true, pos: { x: i, z: i } });
  for (const e of extra || []) list.push(e);
  return {
    playerId: 1, player, entityList: list,
    entities: new Map(list.map((e) => [e.id, e])),
  };
}
function gardenLive() {
  return {
    phase: 'sown', deadlineAt: 1e9,
    data: { garden: { settled: false, podIds: [], mineIds: [], edge: { x: 100, z: 100 }, wellSeen: false, freighterId: 5, layerId: 6, freighterHull: 1 } },
  };
}
const well = (over = {}) => ({
  id: 900, type: 'fieldEmitter', alive: true, pos: { x: 100 + 10, z: 100 }, data: { fieldKind: 'well', ownerId: 1 }, ...over,
});
function run(state, live, ticks) {
  for (let i = 0; i < ticks; i++) runtime.tick({}, live, state, i);
}

test('mine garden: wellSeen flips only for the player\'s well within reach', () => {
  const stubD = {};
  for (const [name, e] of [
    ['none', null],
    ['other owner', well({ data: { fieldKind: 'well', ownerId: 77 } })],
    ['too far', well({ pos: { x: 100 + GARDEN.wellReachWu + 50, z: 100 } })],
    ['wrong kind', well({ data: { fieldKind: 'push', ownerId: 1 } })],
    ['dead', well({ alive: false })],
  ]) {
    const state = gardenState(e ? [e] : []);
    const live = gardenLive();
    run(state, live, 600);
    assert.equal(live.data.garden.wellSeen, false, name);
  }
  const state = gardenState([]);
  const live = gardenLive();
  run(state, live, 300);
  assert.equal(live.data.garden.wellSeen, false);
  const e = well();
  state.entityList.push(e); state.entities.set(e.id, e);
  runtime.tick(stubD, live, state, 301);
  assert.equal(live.data.garden.wellSeen, true);
  assert.equal(live.phase, 'swept');
});

const oldIntact = (lines, escape) => JSON.stringify(lines.map((l) => [l.commodityId, l.qty])) === escape.lines;

test('raid: manifest comparison equals the old stringify answer on every change', () => {
  const lines = [{ commodityId: 'cmdty_a', qty: 5 }, { commodityId: 'cmdty_b', qty: 3 }];
  const escape = { lines: JSON.stringify(lines.map((l) => [l.commodityId, l.qty])) };
  for (let i = 0; i < 100; i++) {
    assert.equal(manifestLinesMatchEscape(escape, lines), oldIntact(lines, escape));
    assert.equal(manifestLinesMatchEscape(escape, lines), true);
  }
  const steps = [
    () => { lines[1].qty = 2; },
    () => { lines[1].qty = 3; },
    () => { lines.pop(); },
    () => { lines.push({ commodityId: 'cmdty_c', qty: 3 }); },
    () => { lines[1].commodityId = 'cmdty_b'; },
    () => { lines[0].qty = 6; },
  ];
  for (const step of steps) {
    step();
    for (let k = 0; k < 3; k++) assert.equal(manifestLinesMatchEscape(escape, lines), oldIntact(lines, escape));
  }
  escape.lines = JSON.stringify([['cmdty_a', 6], ['cmdty_b', 3]]);
  assert.equal(manifestLinesMatchEscape(escape, lines), oldIntact(lines, escape));
  assert.equal(manifestLinesMatchEscape(escape, lines), true);
});
