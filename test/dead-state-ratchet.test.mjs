// Guard: the dead state burned down by packet W3-DEAD-STATE-1 stays deleted
// (waste audit W2/W9, .devshots/waste-audit-2026-12-08.md).
//
// Three fields were written for an audience of nobody:
//   - state.render.lastPresentedCallbackMs (src/core/presentationRunner.js, every presented frame)
//   - state.render.persistentSubmitUploads (src/render/renderer.js, every presented frame)
//   - state.render.persistentSubmitLanes (src/render/renderer.js, every presented frame;
//     its diagnostics() allocated a frozen object per frame)
// None had a reader in src, test, scripts or tools. The live submit-lane owner is
// `this._persistentSubmitLanes` (module src/render/persistentSubmitLanes.js) and
// consumePersistentSubmitUploads still performs the uploads; neither is dead state.
//
// Rule: a probe that truly needs one of these exposes it under __SPACEFACE_DEV__ with a
// `debug*` name. It never comes back as ordinary state. Reads source text only; no game boot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF = 'test/dead-state-ratchet.test.mjs';
const SCAN_ROOTS = ['src', 'test', 'scripts', 'tools'];
// Coarse prefilter for git grep; the exact rule below still decides every hit.
const PREFILTER = 'lastPresentedCallbackMs|persistentSubmitUploads|state\\.render\\.persistentSubmitLanes';

// persistentSubmitLanes is banned only as a state.render field: the module path,
// createPersistentSubmitLanes and the `_persistentSubmitLanes` owner keep their names.
const DEAD_STATE = /\blastPresentedCallbackMs\b|\bpersistentSubmitUploads\b|state\.render\.persistentSubmitLanes\b/;

// Debt, may only shrink. Packet W3-DEAD-STATE-1 found src/render/renderer.js dirty in the
// shared checkout, so that file's pass was skipped and reported, not edited. These are the
// exact dead writes it still owes; delete this map when that pass lands. Anything else —
// including a third persistent-submit field — fails the ratchet today.
const SKIPPED_DIRTY_FILE_PASS = new Map([
  ['src/render/renderer.js', /\bpersistentSubmitUploads\b|state\.render\.persistentSubmitLanes\b/],
]);

/** Tracked source files (and untracked new ones) that can hold one of the dead fields. */
function candidateFiles() {
  let listed = '';
  try {
    listed = execFileSync('git', ['grep', '-l', '--untracked', '-E', PREFILTER, '--', ...SCAN_ROOTS],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  } catch (error) {
    if (error.status !== 1) throw error; // git grep exits 1 when nothing matches
  }
  return listed.split('\n').filter(Boolean);
}

export function scanText(rel, text) {
  const hits = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (DEAD_STATE.test(lines[i])) hits.push(`${rel}:${i + 1}`);
  }
  return hits;
}

test('burned-down dead state stays deleted across src, test, scripts and tools', () => {
  const hits = [];
  for (const rel of candidateFiles()) {
    if (rel === SELF) continue;
    const text = readFileSync(path.join(ROOT, rel), 'utf8');
    const pending = SKIPPED_DIRTY_FILE_PASS.get(rel) || null;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (!DEAD_STATE.test(lines[i])) continue;
      if (pending && pending.test(lines[i])) continue; // the reported renderer pass still owes these
      hits.push(`${rel}:${i + 1}`);
    }
  }
  assert.deepEqual(hits, [],
    `Dead state came back: ${hits.join(', ')}. These fields have no reader — delete the write, `
    + 'or expose a real probe under __SPACEFACE_DEV__ named debug*.');
});

test('scanner catches a re-added dead write and allows the live submit-lane owner', () => {
  assert.equal(scanText('src/x.js', 'state.render.lastPresentedCallbackMs = 12;').length, 1);
  assert.equal(scanText('src/x.js', 'state.render.persistentSubmitUploads = uploads;').length, 1);
  assert.equal(scanText('src/x.js', 'state.render.persistentSubmitLanes = lanes.diagnostics();').length, 1);
  assert.deepEqual(scanText('src/render/renderer.js', [
    "import { createPersistentSubmitLanes } from './persistentSubmitLanes.js';",
    'this._persistentSubmitLanes = createPersistentSubmitLanes();',
    'consumePersistentSubmitUploads(this._persistentSubmitLanes);',
  ].join('\n')), [], 'the live submit-lane module and owner are not dead state');
});
