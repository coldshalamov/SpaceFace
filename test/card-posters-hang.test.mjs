import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { BRANCH_PRINT, PRINTS, pilotCardPosterId } from '../src/ui/pilotCardPosters.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import { SWARM_TUMBLER_OFFER } from '../src/data/swarmDraft.js';

test('every hanging print ships as a small square with a source sheet', () => {
  const dir = new URL('../assets/ui/generated/card-posters/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
  const listed = new Set(Object.values(manifest.sheets).flat());
  const ids = new Set([...PRINTS, ...Object.values(BRANCH_PRINT)]);
  assert.equal(pilotCardPosterId(SWARM_TUMBLER_OFFER), 'tumbler');
  assert.deepEqual(new Set(readdirSync(dir)), new Set([
    'manifest.json', ...Array.from(ids, id => id + '.webp'),
  ]));
  for (const id of ids) {
    assert.ok(listed.has(id), id);
    const bytes = readFileSync(new URL(id + '.webp', dir));
    assert.ok(bytes.length < 70 * 1024, id);
    assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ', id);
    assert.equal(bytes.readUInt16LE(26) & 0x3fff, 480, id);
    assert.equal(bytes.readUInt16LE(28) & 0x3fff, 480, id);
  }
});

test('work and Adventure picks have distinct posters even without a branch fallback', () => {
  const ids = [...PILOT_LIVE_NODE_IDS].filter(id => /^(trader|prospector|builder)_/.test(id));
  ids.push('gunner_ricochet', 'gunner_bounce', 'gunner_gold_thread', 'gunner_pierce',
    'conjurer_telekinesis', 'conjurer_strong_mind');
  const posters = ids.map(id => pilotCardPosterId({ id }));
  assert.ok(posters.every(Boolean));
  assert.equal(new Set(posters).size, ids.length);
});
