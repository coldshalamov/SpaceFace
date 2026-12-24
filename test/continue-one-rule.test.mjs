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

/** Press Continue on a title whose render has just read these slots; returns the slot it loads. */
function pressContinue(list, bus = null) {
  const events = [];
  const screen = Object.create(mainMenuScreen);
  screen._showContinueFade = () => {};
  screen._render = () => { screen._latestSave = latestContinueSave(slotsOf(list)); };
  screen._pick({ bus: { emit: (n, p) => { events.push({ n, p }); bus?.emit(n, p); } } }, 'continue');
  return events.find((e) => e.n === 'game:load')?.p.slot;
}

for (const [name, list] of [['a short newer session', [OLDER, SHELL]], ['a manual save older than the autosave', [MANUAL_OLD, AUTO_NEW]]]) {
  test(`the title card, Continue and the save owner agree on the newest slot: ${name}`, () => {
    const card = latestContinueSave(slotsOf(list)).slot;
    assert.equal(card, 'auto');
    assert.equal(pressContinue(list), card);
    assert.equal(selectLatestOccupiedSlot(slotsOf(list)), card);
  });
}

test('worker-loss recovery after a Continue press reopens the pressed campaign slot, including a newer short session', async () => {
  const { trackWorkerRecoverySlot } = await import('../src/core/gameStartRecovery.js');
  const handlers = {};
  const slotOf = trackWorkerRecoverySlot({ on: (n, f) => { handlers[n] = f; } });
  pressContinue([OLDER, SHELL], { emit: (n, p) => handlers[n]?.(p) });
  assert.equal(slotOf(), 'auto');
});
