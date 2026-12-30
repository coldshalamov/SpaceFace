// Calm Adventure flight checkpoints the campaign every thirty seconds.
// The shell also asks for a final durable checkpoint before accepting quit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';

function hostile(id, x, z = 0) {
  return {
    id, alive: true, type: 'ship', team: 3, factionId: 'faction_pirates',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 9, hull: 50, hullMax: 50,
    flags: {}, data: { defId: 'ship_raider', encounter: { id: 'enc' } },
  };
}

async function withHarness(t, fn) {
  const h = await campaignFlight(t);
  const { state, save } = h;
  state.tick = 72_000;
  state.simTime = state.meta.playtimeS = 1200;
  state.settings.gameplay.autosaveIntervalS = 120;
  save._lastAutosavePlaytime = 1150;
  const tasks = [];
  save._scheduleAutosaveWork = task => tasks.push(task);
  await fn({ ...h, async drain() { while (tasks.length) await tasks.shift()(); },
    completed: () => h.events.filter(e => e.name === 'save:completed').map(e => e.payload) });
}

test('unload-home: calm flight pushes a verified autosave snapshot 30 s of playtime after the last write', t => withHarness(t, async h => {
  const { save } = h;
  // Anchor: the first update only anchors the cadence at the current playtime.
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'anchoring must not queue a push');

  h.state.meta.playtimeS = 1229;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, '29 s after the anchor is too soon for a push');
  assert.deepEqual(await save.listSlots(), {}, 'nothing written before the push is due');

  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'the due push queues as unload-home');
  await h.drain();

  const raw = await save.exportSlotAsync('auto');
  assert.ok(raw, 'the push lands in the autosave slot through the ordinary writer');
  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, true, 'the pushed bytes pass the writer/reader envelope gate (checksum, bounds)');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.fmt, 'spaceface-save');
  assert.equal(envelope.slot, 'auto');
  assert.ok(envelope.checksum, 'the envelope carries its checksum');
  const completed = h.completed().filter((p) => p && p.reason === 'unload-home');
  assert.equal(completed.length, 1, 'exactly one unload-home completion');
  assert.equal(Object.keys(await save.listSlots()).length, 1, 'the slot index lists the pushed autosave, so Continue sees it');
}));

test('unload-home: the push is throttled to one per 30 s of playtime and respects an interval Off', t => withHarness(t, async h => {
  const { save } = h;
  save.update(1 / 60, h.state); // anchor at 1200
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  await h.drain();
  assert.equal(h.completed().filter((p) => p?.reason === 'unload-home').length, 1);

  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'no second push at the same playtime');
  h.state.meta.playtimeS = 1259;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'no push 29 s after the landed push');
  h.state.meta.playtimeS = 1260;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'the next push is due 30 s later');
  await h.drain();
  assert.equal(h.completed().filter((p) => p?.reason === 'unload-home').length, 2);

  // The player turned periodic autosave Off: no periodic pushes (the unload-time exit save
  // on the main lane is a separate, setting-independent path).
  h.state.settings.gameplay.autosaveIntervalS = 0;
  h.state.meta.playtimeS = 1400;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'interval Off disables the periodic unload-home push');
}));

test('unload-home: quiet flight replaces its own saves and keeps the milestone saves', t => withHarness(t, async h => {
  const { save } = h;
  const autosave = async (reason, playtimeS) => {
    h.state.meta.playtimeS = playtimeS;
    assert.ok(save.requestAutosave(reason, { force: true }));
    await h.drain();
  };
  await autosave('dock', 1200);
  await autosave('mission', 1210);
  for (let i = 1; i <= 5; i++) await autosave(i % 2 ? 'unload-home' : 'interval', 1210 + i * 30);
  const times = async () => Object.values(await save.listSlots()).map(c => c.playtimeS).sort((a, b) => a - b);
  assert.deepEqual(await times(), [1200, 1210, 1360], 'both milestones survive beside the latest timer save');

  await autosave('jump', 1370);
  await autosave('unload-home', 1400);
  assert.deepEqual(await times(), [1210, 1370, 1400], 'a new milestone replaces the oldest milestone');
}));

test('unload-home: a timer that joins a waiting milestone leaves it a milestone', t => withHarness(t, async h => {
  const { save } = h;
  assert.ok(save.requestAutosave('mission'));
  assert.ok(save.requestAutosave('unload-home', { force: true }));
  assert.equal(save._autosavePending.reason, 'mission');
}));

test('unload-home: a hostile in calm range keeps the push from queueing mid-fight', t => withHarness(t, async h => {
  const { save } = h;
  save.update(1 / 60, h.state); // anchor at 1200, calm
  const foe = hostile(50, 400);
  h.state.entities.set(50, foe);
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'mid-fight the push never queues');
  await h.drain();
  assert.deepEqual(await save.listSlots(), {}, 'mid-fight nothing is written');

  foe.alive = false;
  h.state.meta.playtimeS = 1231; // the calm scan retries at most once per second of playtime
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'the first calm second after the fight queues the push');
  await h.drain();
  assert.ok(await save.exportSlotAsync('auto'), 'the delayed push lands once calm');
}));

test('unload-home: a load that rewinds playtime re-anchors the cadence instead of inheriting the old attempt stamp', t => withHarness(t, async h => {
  const { save } = h;
  save.update(1 / 60, h.state); // anchor at 1200
  save._lastAutosavePlaytime = 4950; // a milestone write 50 s ago: interval not due, home push due
  h.state.meta.playtimeS = 5000;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'calm push accepted at 5000 (anchor and attempt stamp move there)');
  await h.drain();

  const foe = hostile(50, 400);
  h.state.entities.set(50, foe);
  h.state.meta.playtimeS = 5100;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'the due attempt at 5100 is blocked by the calm gate');

  // Load an older save: restore stamps _lastAutosavePlaytime with the loaded playtime (1200)
  // and the loaded run is calm. The re-anchor branch must drop the 5100 attempt stamp, or the
  // once-per-second attempt guard rejects every push until playtime climbs back past 5100.
  foe.alive = false;
  h.state.meta.playtimeS = 1200;
  save._lastAutosavePlaytime = 1200;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'the rewound timeline re-anchors without queueing');
  h.state.meta.playtimeS = 1229;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'too soon on the loaded timeline');
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'push queues at rewind+30, not at the old attempt stamp');
  await h.drain();
  assert.ok(await save.exportSlotAsync('auto'), 'the rewound-timeline push lands');
}));

test('a deleted checkpoint stays gone on a menu quit', async t => {
  const { save, state, bus } = await campaignFlight(t);
  const deleted = [];
  bus.on('save:deleted', e => deleted.push(e.slot));
  assert.ok(await save.requestExitAutosave({ paced: true }));
  const [key] = Object.keys(await save.listSlots());
  assert.ok(await save.deleteSlot(key));
  assert.deepEqual(deleted, [key]);
  state.mode = 'menu';
  assert.ok((await save.prepareForQuit()).ok);
  assert.deepEqual(await save.listSlots(), {});
});

test('a supported prior shape and the fresh shell exit both pass the Continue reader', async t => {
  const { save, state } = await campaignFlight(t);
  const prior = fs.readFileSync(new URL('./fixtures/saves/continue-v26-free.json', import.meta.url), 'utf8');
  assert.ok(save._prepareEnvelopeString(prior).ok);
  state.player.credits = 7312;
  assert.ok((await save.prepareForQuit()).ok);
  const raw = await save.exportSlotAsync('auto');
  assert.ok(save._prepareEnvelopeString(raw).ok);
  assert.equal(JSON.parse(raw).data.player.credits, 7312);
});
