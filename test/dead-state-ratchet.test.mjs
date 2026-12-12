// Guard: the dead state burned down by packet W3-DEAD-STATE-1 stays deleted
// (waste audit W2/W9, .devshots/waste-audit-2026-12-08.md).
//
// Three fields were written for an audience of nobody:
//   - state.render.lastPresentedCallbackMs (src/core/loop.js, every presented frame)
//   - state.render.persistentSubmitUploads (src/render/renderer.js, every presented frame)
//   - state.render.persistentSubmitLanes (src/render/renderer.js, every presented frame;
//     its diagnostics() allocated a frozen object per frame)
// Per-instance buffers own dirty ranges at their actual submit sites.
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

const DEAD_STATE = /\blastPresentedCallbackMs\b|\bpersistentSubmitUploads\b|state\.render\.persistentSubmitLanes\b/;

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
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (!DEAD_STATE.test(lines[i])) continue;
      hits.push(`${rel}:${i + 1}`);
    }
  }
  assert.deepEqual(hits, [],
    `Dead state came back: ${hits.join(', ')}. These fields have no reader — delete the write, `
    + 'or expose a real probe under __SPACEFACE_DEV__ named debug*.');
});

test('scanner catches a re-added dead write', () => {
  assert.equal(scanText('src/x.js', 'state.render.lastPresentedCallbackMs = 12;').length, 1);
  assert.equal(scanText('src/x.js', 'state.render.persistentSubmitUploads = uploads;').length, 1);
  assert.equal(scanText('src/x.js', 'state.render.persistentSubmitLanes = lanes.diagnostics();').length, 1);
});
