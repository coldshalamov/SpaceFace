// fh2-gap-save-backup-continue: the last good save survives, the slot header says
// what is in the save, a broken slot offers Restore + Export, and Delete is a hold.
// Run: node --test test/gap-save-backup-continue.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { save, slotCardFromEnvelopeData } from '../src/save/saveSystem.js';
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

function makeStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    getItem(key) { key = String(key); return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    clear() { values.clear(); },
  };
}

function installHarness(storage) {
  const previousStorage = globalThis.localStorage;
  const original = {
    state: save.state, bus: save.bus, serializeData: save.serializeData,
    restore: save._restore, hasPlayer: save._hasPlayerEntity,
  };
  const events = [];
  globalThis.localStorage = storage;
  save.state = {
    meta: { playtimeS: 900, seed: 47, lastSavedAt: '' },
    save: { currentSlot: 'quick' },
    player: { credits: 4200, activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }] },
    run: { kind: 'survival', phase: 'active', wave: 2 },
    world: {
      currentSectorId: 'sector_helios_prime',
      sectors: { sector_helios_prime: { id: 'sector_helios_prime', name: 'Helios Prime' } },
    },
    nav: {}, missions: { active: [] }, story: { beatIndex: 0 }, ui: {}, mode: 'flight',
    jump: { state: 'IDLE' },
  };
  save.bus = { emit(name, payload) { events.push({ name, payload }); } };
  save._hasPlayerEntity = () => true;
  return {
    events,
    setRunData(credits, playtimeS, wave) {
      save.state.meta.playtimeS = playtimeS;
      save.state.player.credits = credits;
      save.state.run.wave = wave;
      // A scored card needs the legacy run in its data. Campaign saves omit it.
      save.serializeData = () => ({ ...makeData(credits, playtimeS), run: { ...save.state.run } });
    },
    restore() {
      save.state = original.state;
      save.bus = original.bus;
      save.serializeData = original.serializeData;
      save._restore = original.restore;
      save._hasPlayerEntity = original.hasPlayer;
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
    },
  };
}

test('real serialize stamps the header summary, the write rotates the last good copy, and the card lists it', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    h.setRunData(4200, 900, 2);
    const env1 = save.serialize('quick');
    assert.deepEqual(env1.summary, { round: 3, build: 'ship_kestrel', credits: 4200, minutes: 15 });
    assert.equal(save._writeSlot('quick', env1).ok, true);
    const firstRaw = storage.getItem('sf.save.quick');
    assert.ok(firstRaw, 'the first save landed in the real store');
    assert.equal(JSON.parse(firstRaw).summary.credits, 4200, 'the stored header carries the summary');

    h.setRunData(9100, 1500, 4);
    const env2 = save.serialize('quick');
    assert.equal(save._writeSlot('quick', env2).ok, true);
    assert.equal(storage.getItem('sf.recovery.quick'), firstRaw,
      'the previous good generation rotated to the backup before the overwrite');
    assert.equal(JSON.parse(storage.getItem('sf.save.quick')).summary.minutes, 25);

    const card = save.listSlots().quick;
    assert.ok(card, 'the slot still lists');
    assert.equal(card.summary.credits, 9100);
    assert.equal(card.round, 5);
    assert.equal(card.minutes, 25);
    const lines = slotSummaryLines(card);
    assert.match(lines.detail, /Round 5/, 'the slot line names the round from the header summary');
    assert.match(lines.detail, /25m played/, 'the slot line names the minutes played');
    assert.match(lines.detail, /9,100 cr/, 'the slot line names the credits');
  } finally { h.restore(); }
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

test('a newer-build save refuses the write and the rotation never touches it or its backup', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    h.setRunData(4200, 900, 2);
    const good = save.serialize('quick');
    save._writeSlot('quick', good);
    const goodRaw = storage.getItem('sf.save.quick');
    const newerData = makeData(1, 60);
    const newer = {
      fmt: 'spaceface-save', version: CURRENT_VERSION + 1, savedAt: '2027-01-01T00:00:00.000Z',
      playtimeS: 60, slot: 'quick', checksum: fnv1a(JSON.stringify(newerData)), data: newerData,
    };
    const newerRaw = JSON.stringify(newer);
    storage.setItem('sf.save.quick', newerRaw);

    h.setRunData(5000, 960, 3);
    const result = save._writeSlot('quick', save.serialize('quick'));
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'newer_version');
    assert.equal(storage.getItem('sf.save.quick'), newerRaw, 'the newer save was not overwritten');
    assert.equal(storage.getItem('sf.recovery.quick'), null,
      'no rotation ran: the newer bytes never became the backup');
    assert.ok(goodRaw.length > 0);
  } finally { h.restore(); }
});

test('Restore backup loads the previous good save over a corrupt primary, and the broken bytes export raw', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    h.setRunData(4200, 900, 2);
    save._writeSlot('quick', save.serialize('quick'));
    const firstRaw = storage.getItem('sf.save.quick');
    h.setRunData(9100, 1500, 4);
    save._writeSlot('quick', save.serialize('quick'));
    assert.equal(storage.getItem('sf.recovery.quick'), firstRaw);

    storage.setItem('sf.save.quick', '{corrupt-primary');
    assert.equal(save.exportBrokenSlot('quick'), '{corrupt-primary',
      'the broken primary exports exactly as stored, never the backup in its place');

    let restored = null;
    save._restore = (data, slot) => { restored = { credits: data.player.credits, slot }; };
    assert.equal(save.restoreBackup('quick'), true);
    assert.deepEqual(restored, { credits: 4200, slot: 'quick' },
      'Restore backup loads the previous generation, not the corrupt primary');
    assert.equal(storage.getItem('sf.save.quick'), firstRaw, 'the restored generation self-heals the primary');
    const receipt = h.events.find((event) => event.name === 'save:recovered');
    assert.equal(receipt?.payload.failedReason, 'manual_restore');
    assert.equal(receipt?.payload.promoted, true);
  } finally { h.restore(); }
});

test('a newer-build primary refuses the ordinary load but Restore backup still reaches the last good copy', () => {
  const storage = makeStorage();
  const h = installHarness(storage);
  try {
    h.setRunData(4200, 900, 2);
    save._writeSlot('quick', save.serialize('quick'));
    const goodRaw = storage.getItem('sf.save.quick');
    h.setRunData(9100, 1500, 4);
    save._writeSlot('quick', save.serialize('quick'));
    const newerData = makeData(1, 60);
    storage.setItem('sf.save.quick', JSON.stringify({
      fmt: 'spaceface-save', version: CURRENT_VERSION + 1, savedAt: '2027-01-01T00:00:00.000Z',
      playtimeS: 60, slot: 'quick', checksum: fnv1a(JSON.stringify(newerData)), data: newerData,
    }));

    let restored = null;
    save._restore = (data) => { restored = data.player.credits; };
    assert.equal(save.load('quick'), false, 'the ordinary load refuses a newer-build save');
    assert.equal(restored, null);
    assert.equal(save.restoreBackup('quick'), true, 'the explicit Restore reaches the backup the load refused');
    assert.equal(restored, 4200);
    assert.equal(storage.getItem('sf.save.quick'), goodRaw);
  } finally { h.restore(); }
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
