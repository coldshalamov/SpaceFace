// fh2-gap-save-backup-continue: the last good save survives, the slot header says
// what is in the save, a broken slot offers Restore + Export, and Delete is a hold.
// Run: node --test test/gap-save-backup-continue.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { slotCardFromEnvelopeData } from '../src/save/saveSystem.js';
import { bindDeleteHold, slotSummaryLines } from '../src/ui/screens/saveLoad.js';
import { loadFailureLine } from '../src/ui/screens/saveNotices.js';

function makeData(credits, playtimeS) {
  return {
    meta: { seed: 47, playtimeS, createdAt: '2026-07-12T00:00:00.000Z', lastSavedAt: '2026-07-12T00:00:00.000Z' },
    player: { credits, activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }] },
    cargo: { items: {}, capVolume: 40, capMass: 40 },
    economy: {},
    factions: {},
    world: {
      currentSectorId: 'sector_helios_prime',
      sectors: { sector_helios_prime: { id: 'sector_helios_prime', name: 'Helios Prime' } },
    },
    entities: {
      player: {
        id: 'saved-player', type: 'ship', defId: 'ship_kestrel',
        pos: { x: 10, z: 20 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
        hull: 100, shield: 100, cap: 100, flags: {}, data: {},
      },
      persistent: [], simTime: playtimeS, tick: playtimeS * 60,
    },
    missions: { active: [], completed: [], story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 } },
    automation: {},
    settings: { gameplay: {}, video: {}, audio: {}, controls: {} },
  };
}

async function savedFlight(t) {
  const h = await campaignFlight(t);
  h.state.player.credits = 4200;
  h.state.meta.playtimeS = 900;
  assert.ok(await h.save.saveAsync('quick'));
  const [id] = await h.store.campaignIds();
  return { ...h, id, handle: h.store.campaign(id) };
}

test('Adventure header summary and rotation retain the previous flight without a Swarm round', async t => {
  const { save, state, handle, id } = await savedFlight(t);
  const first = await handle.read('quick');
  assert.equal(first.header.card.summary.credits, 4200);
  state.player.credits = 9100;
  state.meta.playtimeS = 1500;
  assert.ok(await save.saveAsync('quick'));
  assert.deepEqual((await handle.readBackup('quick')).payload, first.payload);
  assert.equal(JSON.parse(await save.exportSlotAsync('quick')).summary.minutes, 25);
  const card = (await save.listSlots())[id + ':quick'];
  assert.equal(card.summary.credits, 9100);
  assert.equal(card.round, null);
  assert.equal(card.minutes, 25);
  const lines = slotSummaryLines(card);
  assert.doesNotMatch(lines.detail, /Round/);
  assert.match(lines.detail, /25m played/);
  assert.match(lines.detail, /9,100 cr/);
});

test('an old envelope with no header summary still lists, deriving the card from its data', () => {
  const data = makeData(777, 600);
  const env = {
    fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt: '2026-07-12T00:00:00.000Z',
    playtimeS: 600, slot: 'quick', checksum: fnv1a(JSON.stringify(data)), data,
  };
  const card = slotCardFromEnvelopeData('quick', env, null);
  assert.ok(card, 'the old slot still produces a card');
  assert.deepEqual(card.summary, { round: null, build: 'ship_kestrel', credits: 777, minutes: 10 });
  const lines = slotSummaryLines(card);
  assert.match(lines.detail, /777 cr/, 'credits fall back to the derived summary, never blank');
  assert.doesNotThrow(() => slotSummaryLines({ ...card, summary: undefined }));
});

test('a newer-build file refuses a write or ordinary load but its older backup is playable', async t => {
  const { save, state, handle, id, seed, events } = await savedFlight(t);
  const first = await handle.read('quick');
  const newer = save.serialize('quick');
  newer.version = CURRENT_VERSION + 1;
  await seed(id, 'quick', newer, 2);
  const protectedBytes = await handle.raw('quick');
  state.player.credits = 1;
  assert.equal(await save.saveAsync('quick'), false);
  assert.equal(events.at(-1).payload.reason, 'newer_version');
  assert.deepEqual(await handle.raw('quick'), protectedBytes);
  assert.equal(await save.load('quick'), false);
  assert.equal(state.player.credits, 1);
  assert.ok(await save.restoreBackup('quick'));
  assert.equal(state.player.credits, 4200);
  assert.deepEqual(await handle.raw('quick'), protectedBytes);
  assert.deepEqual((await handle.readBackup('quick')).payload, first.payload);
});

test('Restore backup loads the previous good save and keeps broken bytes exportable', async t => {
  const { save, state, root, id, events } = await savedFlight(t);
  state.player.credits = 9100;
  assert.ok(await save.saveAsync('quick'));
  const broken = '{corrupt-primary';
  await writeFile(join(root, 'campaigns', id, 'quick.sfs'), broken);
  assert.ok(await save.restoreBackup('quick'));
  assert.equal(state.player.credits, 4200);
  assert.equal(state.save.currentSlot, 'quick');
  assert.equal(new TextDecoder().decode(await save.exportBrokenSlot('quick')), broken);
  const receipt = events.find(e => e.name === 'save:recovered');
  assert.equal(receipt.payload.source, 'previous_generation');
  assert.equal(receipt.payload.promoted, false);
});

test('Delete needs the full 1.2 s hold: taps and single Enter presses never fire', () => {
  globalThis.document ??= {
    createElement: (tag) => ({
      tag, className: '', textContent: '',
      style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
      setAttribute() {},
      appendChild(n) { (this.children ||= []).push(n); return n; },
    }),
  };
  const listeners = new Map();
  const children = [];
  const button = {
    children,
    dataset: {},
    appendChild(n) { children.push(n); return n; },
    querySelector(sel) { return children.find((c) => c.className === sel.slice(1)) || null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch(type, event = {}) {
      for (const fn of (listeners.get(type) || [])) fn({ preventDefault() {}, stopPropagation() {}, ...event });
    },
  };
  let t = 0;
  let fired = 0;
  const bound = bindDeleteHold(button, { onFire: () => { fired += 1; }, now: () => t });
  try {
    button.dispatch('pointerdown', { button: 0 });
    t = 1100;
    button.dispatch('pointerup', { button: 0 });
    assert.equal(fired, 0, 'a pointer hold released at 1.1 s does not delete');

    t = 2000;
    button.dispatch('pointerdown', { button: 0 });
    t = 3200;
    button.dispatch('pointerup', { button: 0 });
    assert.equal(fired, 1, 'a full 1.2 s pointer hold deletes exactly once');
    button.dispatch('click', {});
    assert.equal(fired, 1, 'the click the release produces is swallowed, not a second delete');

    t = 4000;
    button.dispatch('keydown', { key: 'Enter' });
    t = 4100;
    button.dispatch('keyup', { key: 'Enter' });
    assert.equal(fired, 1, 'one Enter press alone never deletes');

    t = 5000;
    button.dispatch('keydown', { key: 'Enter' });
    t = 6200;
    button.dispatch('keyup', { key: 'Enter' });
    assert.equal(fired, 2, 'holding Enter for the full 1.2 s deletes');
  } finally { bound.dispose(); }
});

test('the load-failure plate line names the slot and the reason', () => {
  const line = loadFailureLine({ slot: 'quick', reason: 'parse_failed', recoveryReason: 'parse_failed' });
  assert.ok(line);
  assert.equal(line.slot, 'quick');
  assert.match(line.text, /could not be read/i);
  assert.match(line.text, /Quick/, 'the plate names the slot in player words');
});
