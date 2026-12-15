// Seed a probe's isolated userData before boot. The player store is a source
// only. Both sides go through the same checked SFS handles as the game.
import { join } from 'node:path';
import { createSaveFileStore } from '../../src/save/store/saveFileStore.js';
import { browserSaveRoots, createSaveFileHost } from './saveFileHost.cjs';

export const playerSaveRoot = browserSaveRoots(process.env, ['--player-saves']).saveRoot;

function open(root) {
  return createSaveFileStore(createSaveFileHost(root).request);
}

export function probeStore(userDataDir) {
  const root = join(userDataDir, 'saves');
  if (root === playerSaveRoot) throw new Error('Expected isolated probe saves');
  return open(root);
}

export function playerStore() { return open(playerSaveRoot); }

export async function readSettings(store = playerStore()) {
  const entry = await store.profile().read('settings');
  return entry ? JSON.parse(new TextDecoder().decode(entry.payload)) : null;
}

export async function seedSettings(userDataDir, profile) {
  if (!profile) return false;
  const store = probeStore(userDataDir);
  const handle = store.profile();
  const current = await handle.read('settings');
  const text = JSON.stringify(profile);
  if (current && new TextDecoder().decode(current.payload) === text) return false;
  const generation = current?.header.generation ?? null;
  await handle.write('settings', {
    kind: 'profile', campaignId: null, schema: 1, gameVersion: 'probe',
    savedAt: Date.now(), generation: (generation ?? 0) + 1, playtime: 0, card: {},
  }, new TextEncoder().encode(text), generation);
  return true;
}

export async function copyCampaigns(userDataDir, { dir = playerSaveRoot, slotFilter, settings } = {}) {
  const source = open(dir);
  const target = probeStore(userDataDir);
  const versions = {};
  for (const id of await source.campaignIds()) {
    const campaign = source.campaign(id);
    for (const { slot } of await campaign.list()) {
      const key = id + ':' + slot;
      if (slotFilter && slotFilter !== key && slotFilter !== slot) continue;
      const { header, payload } = await campaign.read(slot);
      await target.campaign(id).write(slot, header, payload, null);
      versions[key] = header.schema;
    }
  }
  const slots = Object.keys(versions);
  if (!slots.length) throw new Error('No matching Adventure saves in ' + dir);
  if (settings) await seedSettings(userDataDir, await readSettings(source));
  return { dir, slots, versions };
}
