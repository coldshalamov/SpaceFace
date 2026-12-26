import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { saveErrorText, skippedSaveText } from '../src/ui/saveFeedback.js';
import { latestContinueSave, mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

// INF-091: when Continue passes over a save it cannot open, the receipt says so, loads the newest
// playable one, and leaves the unreadable bytes on disk.

async function flightWithSaves(t) {
  const flight = await campaignFlight(t);
  const base = JSON.parse(JSON.stringify(flight.save.serialize('quick')));
  // Credits tell the two saves apart after a load.
  const envelope = (credits, savedAt, version = base.version) => {
    const env = structuredClone(base);
    env.savedAt = savedAt;
    env.version = version;
    env.data.player.credits = env.data.economy.credits = credits;
    env.checksum = fnv1a(JSON.stringify(env.data));
    return env;
  };
  const file = (slot, ext) => join(flight.root, 'campaigns', 'camp1', `${slot}.${ext}`);
  return { ...flight, envelope, file };
}

// The title button itself: it names the exact slot on its face, not 'latest'.
async function pressContinue(f) {
  const _latestSave = latestContinueSave(await f.save.listSlots());
  const loaded = new Promise((resolve) => { f.bus.on('save:loaded', resolve); });
  mainMenuScreen._pick.call({ _render() {}, _showContinueFade() {}, _latestSave },
    { state: f.state, bus: f.bus, registry: f.sim.registry }, 'continue');
  return loaded;
}

const OLDER = '2026-07-12T00:10:00.000Z';
const NEWER = '2026-07-12T00:20:00.000Z';

test('INF-091 Continue past a damaged autosave loads the playable save and names the damaged one', async (t) => {
  const f = await flightWithSaves(t);
  await f.seed('camp1', 'quick', f.envelope(1111, OLDER));
  await f.seed('camp1', 'auto', f.envelope(2222, NEWER));
  await writeFile(f.file('auto', 'sfs'), 'torn');

  await pressContinue(f);
  assert.equal(f.state.player.credits, 1111);
  const loaded = f.events.find((event) => event.name === 'save:loaded');
  assert.deepEqual(loaded.payload.skippedNewer, { slot: 'camp1:auto', reason: 'damaged' });
  assert.equal(skippedSaveText(loaded.payload.skippedNewer), 'A damaged save (Autosave) could not be read');
  assert.equal(await readFile(f.file('auto', 'sfs'), 'utf8'), 'torn');
});

test('INF-091 Continue past a newer build\'s save says why it was passed over', async (t) => {
  const f = await flightWithSaves(t);
  await f.seed('camp1', 'quick', f.envelope(1111, OLDER));
  await f.seed('camp1', 'auto', f.envelope(2222, NEWER, CURRENT_VERSION + 1));

  assert.equal(await f.save.load('latest'), true);
  assert.equal(f.state.player.credits, 1111);
  const loaded = f.events.find((event) => event.name === 'save:loaded');
  assert.deepEqual(loaded.payload.skippedNewer, { slot: 'camp1:auto', reason: 'newer_version' });
  assert.equal(skippedSaveText(loaded.payload.skippedNewer),
    'Newest save (Autosave) is from a newer version of SpaceFace');
});

test('INF-091 no skip is claimed for a healthy newest save or a named load', async (t) => {
  const f = await flightWithSaves(t);
  await f.seed('camp1', 'quick', f.envelope(1111, OLDER));
  await f.seed('camp1', 'auto', f.envelope(2222, NEWER));

  assert.equal(await f.save.load('latest'), true);
  assert.equal(f.state.player.credits, 2222);
  await writeFile(f.file('auto', 'sfs'), 'torn');
  assert.equal(await f.save.load('camp1:quick'), true);
  assert.equal(f.state.player.credits, 1111);
  const receipts = f.events.filter((event) => event.name === 'save:loaded');
  assert.equal(receipts.length, 2);
  for (const receipt of receipts) assert.equal(receipt.payload.skippedNewer, undefined);
});

test('INF-091 with nothing readable Continue reports damage and leaves the flight alone', async (t) => {
  const f = await flightWithSaves(t);
  await f.seed('camp1', 'auto', f.envelope(2222, NEWER));
  await writeFile(f.file('auto', 'sfs'), 'torn');

  assert.equal(await f.save.load('latest'), false);
  assert.equal(f.state.player.credits, 2000, 'the running flight is untouched');
  assert.equal(f.state.mode, 'flight');
  assert.equal(f.events.some((event) => event.name === 'save:loaded'), false);
  const error = f.events.find((event) => event.name === 'save:error');
  assert.equal(error.payload.reason, 'damaged');
  assert.equal(saveErrorText(error.payload), 'A save is damaged. Export or delete it from Load.');
  assert.equal(await readFile(f.file('auto', 'sfs'), 'utf8'), 'torn');
});
