#!/usr/bin/env node
// The release journey copies this directory into an empty save root. Never open a player store.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { encodeSfs, readSfsHeader } from '../src/save/store/sfsCodec.js';

const root = resolve(import.meta.dirname, '..');
const output = join(root, 'test/fixtures/landing-profile');
const campaignId = 'helios';
// At the replay's reload (450) the wing can be locked but only the passive raider
// survives a save. Ten normal steps later both ships are durable combat participants.
// The save is taken at the first tick from there on where Continue has something to do: a hostile
// in lock range and a Rope target ready (a pilot already holding a line has none). The bot's route
// timing moves with the opening, so a fixed tick went stale (lead, 21 Dec).
const MIN_TICK = 460;
const MAX_TICK = 1500;
const slots = ['auto', 'quick'];
const campaignFile = slot => `campaigns/${campaignId}/${slot}.sfs`;
const settingsFile = 'profile/settings.sfs';
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));

async function check() {
  const manifest = await readJson(join(output, 'manifest.json'));
  if (manifest.saveVersion !== CURRENT_VERSION) {
    throw new Error(`stale landing profile: save version ${manifest.saveVersion}, expected ${CURRENT_VERSION}`);
  }
  assert.equal(manifest.campaignId, campaignId);
  assert.deepEqual(manifest.slots, slots);
  assert.match(manifest.sourceCommit, /^[a-f0-9]{40}$/);
  for (const slot of slots) {
    const header = await readSfsHeader(await readFile(join(output, campaignFile(slot))));
    assert.equal(header.schema, CURRENT_VERSION);
    assert.equal(header.campaignId, campaignId);
    assert.equal(header.card.slot, slot);
  }
  const settings = await readSfsHeader(await readFile(join(output, settingsFile)));
  assert.equal(settings.kind, 'profile');
  assert.equal(settings.card.name, 'settings');
}

async function capture(dir, spec) {
  // Load Node's web APIs for the SFS codec before Rapier installs its Function wrapper.
  void globalThis.Response;
  const { bootSimHost } = await import('./test-kit/simHost.mjs');
  const { createAdventureFirstHour } = await import('../src/testing/bots/adventureRoute.js');
  const { BotInputBridge } = await import('../src/testing/bots/harness.js');
  const { createPilotBot, createBotWorldSnapshot } = await import('../src/testing/bots/pilotBot.js');
  const { collectSelectable } = await import('../src/combat/targetSelect.js');
  const { buildSystemModel, resolveCourseTarget } = await import('../src/ui/chart/chartScreen.js');
  const { createSaveFileHost } = await import('./lib/saveFileHost.cjs');
  const { createSaveFileStore } = await import('../src/save/store/saveFileStore.js');
  const { openPlayerProfile } = await import('../src/save/store/playerProfile.js');
  const { CREDITS } = await import('../src/data/credits.js');
  const { campaignIo } = await import('../src/save/store/saveIoWorker.js');
  const { slotCardFromEnvelopeData } = await import('../src/save/saveSystem.js');
  const store = createSaveFileStore(createSaveFileHost(dir).request);
  const profile = openPlayerProfile(store, CREDITS.version);
  await profile.ready;
  const seed = spec.boot.seed;
  const host = await bootSimHost({ seed });
  const { state, bus, registry } = host;
  const route = createAdventureFirstHour(host);
  try {
    await host.enterFlight();
    const save = registry.get('save');
    // Persist the untouched settings before the first onboarding step.
    bus.emit('settings:changed', { section: 'gameplay', key: 'gameSpeed', value: state.settings.gameplay.gameSpeed });
    const drained = await save.drainProfileWrites();
    assert.ok(drained.ok, drained.reason);
    const settings = await store.profile().read('settings');
    const bot = createPilotBot({ persona: spec.driver.persona, seed });
    const bridge = new BotInputBridge({ state, getSystem: name => registry.get(name) });
    const ropeReady = () => state.masslineAcquisition?.selected?.status === 'ready';
    // A passing hostile the save would drop is not one the player finds on loading.
    const kept = hostiles => {
      if (!hostiles.length) return false;
      const rows = save.serialize('auto').data.entities.persistent;
      return hostiles.some(({ e }) => rows.some(row => row.id === e.id));
    };
    const ready = () => state.tick >= MIN_TICK && ropeReady()
      && state.entities.get(state.playerId)?.alive && !state.ui.dockedStationId
      && kept(collectSelectable(state, 'hostile'));
    let released = false;
    for (let step = 0; step < MAX_TICK && !ready(); step++) {
      const snapshot = createBotWorldSnapshot(state);
      // Leave the player a free line. The route pilot may otherwise keep reeling
      // or shooting until the last contact is gone. Use the same inputs as Continue.
      // Start lining up as soon as the contact appears. Waiting until the
      // capture window lets the pilot kill it before the save can keep it.
      const rock = !snapshot.hud.docked && collectSelectable(state, 'hostile').length
        && collectSelectable(state, 'object').find(({ e }) => e.type === 'asteroid')?.e;
      const intent = rock ? { aim: rock.pos } : route.controls(snapshot) ?? bot.decide(snapshot);
      if (rock && snapshot.hud.tetherActive && !released) {
        bridge.pressOneShot('KeyF');
        released = true;
      }
      if (intent?.verbPress) bridge.pressOneShot(intent.verbPress);
      bridge.apply(intent);
      await host.step(1);
      bridge.drainActionReceipts();
    }
    assert.ok(ready(), `no tick in ${MIN_TICK}-${MAX_TICK} with a hostile in range and a ready rope target`);
    assert.equal(state.mode, 'flight');
    assert.ok(state.entities.get(state.playerId)?.alive && !state.ui.dockedStationId);
    // The tutorial diamond is transient. Plot the real station as a manual course
    // through the chart and world owners so Continue keeps it and leaves the helm free.
    const chart = buildSystemModel(state, state.world.currentSectorId);
    const helios = chart.points.find(point => point.stationId === 'station_helios');
    const course = resolveCourseTarget(helios);
    assert.ok(course?.pos, 'Helios is missing from the chart');
    bus.emit('ui:setCourse', { ...course, autopilot: false });
    assert.equal(state.nav.waypoint?.kind, 'nav');
    assert.equal(state.nav.autopilot.active, false);
    assert.equal(state.masslineAcquisition?.selected?.status, 'ready', 'no ready rope target');

    // Only calendar metadata is canonicalized, on detached records before checksumming.
    const stamp = Date.UTC(2026, 0, 1) + Math.round(state.simTime * 1000);
    const defaults = JSON.parse(new TextDecoder().decode(settings.payload));
    defaults.updatedAt = new Date(stamp).toISOString();
    const bytes = await encodeSfs({ ...settings.header, savedAt: defaults.updatedAt }, new TextEncoder().encode(JSON.stringify(defaults)));
    await writeFile(join(dir, settingsFile), bytes);
    const { data, checksum, ...base } = save.serialize('auto');
    for (const slot of slots) {
      // Continue selects the autosave. F9 reads the same moment from the quick slot.
      const savedAt = new Date(slot === 'auto' ? stamp : stamp - 1).toISOString();
      data.meta.lastSavedAt = savedAt;
      const descriptor = { ...base, slot, savedAt };
      const card = slotCardFromEnvelopeData(slot, { ...descriptor, data });
      const result = await campaignIo(store, { op: 'write', campaignId, slot, descriptor, data, card, options: {} });
      assert.ok(result.ok, result.reason);
      assert.equal(result.slot, slot);
    }
    return state.tick;
  } finally {
    route.dispose();
    host.dispose();
  }
}

async function write() {
  // An exported candidate has no .git. Its parent checkout may already be on another commit.
  const sourceCommit = process.env.SPACEFACE_SOURCE_COMMIT
    || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  assert.match(sourceCommit, /^[a-f0-9]{40}$/);
  const { replays } = await readJson(join(root, 'design/program/engine/replays/manifest.json'));
  const spec = replays.find(row => row.id === 'adv-sector-traffic');
  assert.equal(spec.boot.kind, 'adventure');
  assert.equal(spec.driver.kind, 'route');
  // An empty store gives every rebuild generation one, with no backups or autosave rotation.
  const dir = await mkdtemp(join(tmpdir(), 'spaceface-landing-'));
  try {
    const tick = await capture(dir, spec);
    for (const path of [...slots.map(campaignFile), settingsFile]) {
      await mkdir(dirname(join(output, path)), { recursive: true });
      await copyFile(join(dir, path), join(output, path));
    }
    const manifest = { saveVersion: CURRENT_VERSION, sourceCommit, campaignId, slots,
      replay: spec.id, seed: spec.boot.seed, tick };
    await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  } finally {
    // The Swarm profile's background write can still land in dir after the host is disposed (Windows ENOTEMPTY).
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

if (process.argv[2] === '--write') await write();
else if (process.argv[2] !== '--check') throw new Error('Expected --check or --write');
await check();
