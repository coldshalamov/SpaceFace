// Guard: a feature lands switched ON and wired into the game, or it does not land (owner 12-08).
// Inventories every default-off feature switch under src/ and compares against a baseline that
// may only shrink. Reads source text only; no game boot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = path.join(ROOT, 'test/fixtures/off-switch-baseline.json');

// Dev-only / debug switches, excluded on purpose (name -> reason).
export const EXCLUDED = {
  combatTraceDigest: 'debug trace digest in the sim-core flag table; not a player feature (catalog "not findings")',
};
// Any top-level all-caps constant whose name says it is a debug/probe/test toggle.
const DEBUG_NAME = /(^|_)(DEBUG|VERIFY|PROBE|TRACE|CHAOS|BENCH|TELEMETRY_LOG)(_|$)/;

/** Returns [{ name, file }] for the default-off switches found in `text` of `file`. */
export function scanSource(file, text) {
  const out = [];
  const seen = new Set();
  const add = (name) => {
    if (seen.has(name) || EXCLUDED[name] || DEBUG_NAME.test(name)) return;
    seen.add(name);
    out.push({ name, file });
  };
  // (a) false keys in the frozen flag table of simCoreFlags.js
  if (file.split(String.fromCharCode(92)).join('/').endsWith('src/core/simCoreFlags.js')) {
    const m = text.match(/const DEFAULTS = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
    if (m) for (const k of m[1].matchAll(/^\s+([A-Za-z0-9_]+)\s*:\s*false\b/gm)) add(k[1]);
  }
  // (b) *_DEFAULT / *_DEFAULT_ON / *_ENABLED = false
  for (const k of text.matchAll(/\b([A-Z0-9_]*(?:DEFAULT|DEFAULT_ON|_ENABLED))\s*=\s*false\b/g)) add(k[1]);
  // (c) any other top-level all-caps constant defaulting to false (SHIPPED, ON_SALE, REACH_RUN ...)
  for (const k of text.matchAll(/^(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*false\b/gm)) add(k[1]);
  return out;
}

// Prefilter with git grep (seconds) so only files that can hold a switch are read.
const PREFILTER = '^(export )?const [A-Z][A-Z0-9_]* *= *false|(DEFAULT|DEFAULT_ON|_ENABLED) *= *false';

export function scanTree() {
  const found = {};
  let listed = '';
  try {
    listed = execFileSync('git', ['grep', '-l', '--untracked', '-E', PREFILTER, '--', 'src'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  } catch (e) {
    if (e.status !== 1) throw e; // git grep exits 1 when nothing matches
  }
  const files = new Set(listed.split('\n').filter(Boolean));
  files.add('src/core/simCoreFlags.js');
  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    if (!/\.(m?js|cjs)$/.test(rel) || !fs.existsSync(abs)) continue;
    for (const { name, file } of scanSource(rel, fs.readFileSync(abs, 'utf8'))) found[name] = file;
  }
  return found;
}

export function newSwitches(found, baseline) {
  return Object.keys(found).filter((n) => !(n in baseline)).map((n) => ({ name: n, file: found[n] }));
}

// The baseline as of 2026-12-08. Entries may be deleted from the fixture; none may be added.
const FROZEN_BASELINE = [
  'HAZARD_TOTEMS_DEFAULT_ON',
  'CULTURE_FACES_SHIPPED',
  'PHOTO_FILTERS_DEFAULT',
  'BODIES_LEAN_DEFAULT',
  'PASSES_LEAN_DEFAULT',
  'EFFECTS_LEAN_DEFAULT',
  'DECAY_POSITIVE',
  'SWARM_PERKS_REACH_RUN',
  'SWARM_WEAPON_LEVELS_ON_SALE',
  'PRESENTATION_LEAN_DEFAULT',
  'telemetryDemand',
  'floorGravity',
];

test('no new default-off feature switches', () => {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const found = scanTree();
  const added = newSwitches(found, baseline);
  assert.deepEqual(added.map((a) =>
    `New default-off feature switch ${a.name} in ${a.file}. A feature lands ON and wired into the game, or it does not land (owner 12-08). If it must stay off, it is not done.`), []);
  const notFrozen = Object.keys(baseline).filter((n) => !FROZEN_BASELINE.includes(n));
  assert.deepEqual(notFrozen.map((n) => `${n} is not in the frozen off-switch list. The baseline only shrinks: switch the feature on or delete it, never add to the baseline.`), []);
  const gone = Object.keys(baseline).filter((n) => !(n in found));
  console.log(`off-switch baseline: ${Object.keys(baseline).length} entries, ${Object.keys(found).length} still off, ${gone.length} now on or removed${gone.length ? ` (${gone.join(', ')})` : ''}. The baseline can shrink: delete those entries from test/fixtures/off-switch-baseline.json.`);
});

test('scanner catches a new default-off switch', () => {
  const hit = scanSource('src/x.js', 'export const FOO_DEFAULT = false;\nconst BAR_ENABLED = false;\nconst OK_DEFAULT = true;\n');
  assert.deepEqual(hit.map((h) => h.name).sort(), ['BAR_ENABLED', 'FOO_DEFAULT']);
  assert.equal(newSwitches({ FOO_DEFAULT: 'src/x.js' }, {}).length, 1);
  assert.equal(scanSource('src/x.js', 'const SF_DEBUG_DEFAULT = false;').length, 0);
});
