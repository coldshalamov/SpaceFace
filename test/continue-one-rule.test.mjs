// One Continue rule: the slot the title card shows, the slot Continue hands the save owner,
// and the slot the owner resolves must be the same slot (newest saved slot).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mainMenuScreen, latestContinueSave } from '../src/ui/screens/mainMenu.js';
import { selectLatestOccupiedSlot } from '../src/save/saveSystem.js';

const slotsOf = (list) => Object.fromEntries(list.map((c) => [c.slot, c]));
const OLDER = { slot: '1', savedAt: '2026-10-15T10:00:00.000Z', playtimeS: 3600, sectorName: 'Helios Belt' };
const SHELL = { slot: 'auto', savedAt: '2026-10-16T10:00:00.000Z', playtimeS: 2 };
const MANUAL_OLD = { slot: '2', savedAt: '2026-10-15T09:00:00.000Z', playtimeS: 900 };
const AUTO_NEW = { slot: 'auto', savedAt: '2026-10-16T09:00:00.000Z', playtimeS: 1200 };

function pressContinue(ctx) {
  const events = [];
  const screen = Object.create(mainMenuScreen);
  screen._latestSave = undefined;
  screen._showContinueFade = () => {};
  screen._render = () => {};
  screen._pick({ ...ctx, bus: { emit: (n, p) => events.push({ n, p }) } }, 'continue');
  return events.find((e) => e.n === 'game:load')?.p.slot;
}

for (const registry of [true, false]) {
  test(`Continue (registry ${registry}) hands the slot the title card shows: newest save is offered even after a short session`, () => {
    const list = [OLDER, SHELL];
    const card = latestContinueSave(slotsOf(list)).slot;
    const sys = { name: 'save', listSlotsIndexCards: () => list };
    const values = new Map([['sf.save.index', JSON.stringify(Object.fromEntries(list.map((c) => [c.slot, c])))]]);
    const before = globalThis.localStorage;
    globalThis.localStorage = { get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
      getItem: (k) => values.get(String(k)) ?? null, setItem: (k, v) => values.set(String(k), String(v)), removeItem: (k) => values.delete(String(k)) };
    let handed;
    try { handed = pressContinue({ registry: registry ? { get: () => sys } : null }); }
    finally { if (before === undefined) delete globalThis.localStorage; else globalThis.localStorage = before; }
    const resolved = handed === 'latest' ? selectLatestOccupiedSlot(slotsOf(list)) : handed;
    assert.equal(card, 'auto');
    assert.equal(resolved, card, `Continue would load slot ${resolved} but the title card shows ${card}`);
  });
}

test('a manual save older than the autosave: card, Continue and owner agree on the newest real-progress slot', () => {
  const list = [MANUAL_OLD, AUTO_NEW];
  const card = latestContinueSave(slotsOf(list)).slot;
  const sys = { name: 'save', listSlotsIndexCards: () => list };
  const handed = pressContinue({ registry: { get: () => sys } });
  assert.equal(card, 'auto');
  assert.equal(handed, 'auto');
  assert.equal(selectLatestOccupiedSlot(slotsOf(list)), 'auto');
});

test('worker-loss recovery after a Continue press reopens the pressed campaign slot, including a newer short session', async () => {
  const { trackWorkerRecoverySlot } = await import('../src/core/gameStartRecovery.js');
  const handlers = {};
  const bus = { on: (n, f) => { handlers[n] = f; } };
  const slotOf = trackWorkerRecoverySlot(bus);
  const list = [OLDER, SHELL];
  const sys = { name: 'save', listSlotsIndexCards: () => list };
  const events = [];
  const screen = Object.create(mainMenuScreen);
  screen._latestSave = undefined; screen._showContinueFade = () => {}; screen._render = () => {};
  screen._pick({ registry: { get: () => sys }, bus: { emit: (n, p) => { events.push([n, p]); if (n === 'game:load') handlers['game:load'](p); } } }, 'continue');
  assert.equal(slotOf(), 'auto');
});
