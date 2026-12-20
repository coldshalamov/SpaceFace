// The reference tier declaration (GATE-8): test/tiers/reference.txt is the
// list of commands that guard replay/golden recordings. This test proves the
// declaration itself is sound — every entry resolves to something real, no
// entry runs twice, and the known 47-A fixture appears exactly once as a
// behaviour-lock case (never as a direct sf-sim run, never as the sole job).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TIER_FILE = join(ROOT, 'test/tiers/reference.txt');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

function tierEntries() {
  return readFileSync(TIER_FILE, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function entryResolves(entry) {
  const tokens = entry.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  if (tokens[0] === 'npm' && tokens[1] === 'run') {
    return typeof readJson('package.json').scripts?.[tokens[2]] === 'string';
  }
  if (tokens[0] === 'node') {
    const rest = tokens[1] === '--test' ? tokens.slice(2) : tokens.slice(1);
    const target = rest.find((token) => !token.startsWith('-'));
    if (!target || !existsSync(join(ROOT, target))) return false;
    const only = rest.find((token) => token.startsWith('--only='));
    if (only && target.endsWith('behaviour-lock.mjs')) {
      const ids = new Set(readJson('design/program/engine/replays/manifest.json')
        .replays.map((spec) => spec.id));
      return only.slice('--only='.length).split(',').every((id) => ids.has(id));
    }
    return true;
  }
  return false;
}

test('reference tier exists, is non-trivial and has no duplicate entries', () => {
  assert.ok(existsSync(TIER_FILE), 'test/tiers/reference.txt must exist (GATE-8)');
  const entries = tierEntries();
  assert.ok(entries.length > 1, 'the tier must hold more than the one known fixture');
  assert.equal(new Set(entries).size, entries.length, `duplicate tier entries: ${entries.join(' | ')}`);
});

test('every reference tier entry resolves to a real command', () => {
  for (const entry of tierEntries()) {
    assert.ok(entryResolves(entry), `tier entry does not resolve: ${entry}`);
  }
});

test('the known 47-A fixture is one behaviour-lock case, never a direct sf-sim run', () => {
  const entries = tierEntries();
  const fixture = entries.filter((entry) => entry.includes('behaviour-lock.mjs'));
  assert.deepEqual(fixture, ['node scripts/engine/behaviour-lock.mjs check --only=adv-47a'],
    'adv-47a must be the single behaviour-lock case in the reference tier');
  const direct = entries.filter((entry) => /(?:^|\s)scripts\/sf-sim\.mjs(?:\s|$)/.test(entry));
  assert.deepEqual(direct, [], 'the reference tier must not run scripts/sf-sim.mjs directly (GATE-8 owner move)');
});
