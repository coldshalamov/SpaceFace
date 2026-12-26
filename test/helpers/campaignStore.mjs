import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSaveFileHost } from '../../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../../src/save/store/saveFileStore.js';
import { slotCardFromEnvelopeData } from '../../src/save/saveSystem.js';
import { adventureSaveIssue } from '../../src/save/saveSlotIdentity.js';
import { saveWriterHarness } from './save-worker-bundle.mjs';
import { checkpointFlight } from './checkpoint-flight.mjs';

// Load Undici before Rapier temporarily replaces Function during boot.
void globalThis.MessageEvent;

export async function campaignStore(t) {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-campaign-'));
  // A later hook may still be flushing into the folder; retry rather than fail the test on ENOTEMPTY.
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const { request } = createSaveFileHost(root);
  const store = createSaveFileStore(request);
  async function seed(campaignId, slot, env, generation = 1) {
    const card = slotCardFromEnvelopeData(slot, env) ?? {};
    const reason = adventureSaveIssue(env);
    if (reason) card.reason = reason;
    const header = { kind: 'campaign', campaignId, schema: env.version, gameVersion: 'fixture',
      savedAt: env.savedAt, playtime: env.playtimeS || 0, generation, card };
    await store.campaign(campaignId).write(slot, header, new TextEncoder().encode(JSON.stringify(env)));
  }
  return { root, request, store, seed };
}

// Headless flight using the same file handler, without the page worker.
export async function campaignFlight(t, extra = []) {
  const disk = await campaignStore(t);
  const flight = checkpointFlight(t, extra);
  flight.save.helpers.saveFileStore = disk.store;
  const events = [];
  for (const name of ['save:started', 'save:completed', 'save:error', 'save:recovered', 'save:backup', 'save:loaded']) {
    flight.sim.bus.on(name, payload => events.push({ name, payload }));
  }
  return { ...disk, ...flight, bus: flight.sim.bus, events };
}

export async function campaignHost(t, options = {}) {
  const { createSimTestHost } = await import('../../src/testing/simTestHost.js');
  const disk = await campaignStore(t);
  const calls = [];
  const { host, workers } = saveWriterHarness(t, { transport: request => {
    calls.push(request);
    return disk.request(request);
  } });
  const link = host.connect({ kind: 'campaigns' });
  const h = await createSimTestHost({ ...options, initExtra: { ...options.initExtra, savePort: link.port } });
  t.after(() => { h.dispose(); link.close(); });
  return { ...disk, h, save: h.registry.get('save'), calls, workers, host };
}
