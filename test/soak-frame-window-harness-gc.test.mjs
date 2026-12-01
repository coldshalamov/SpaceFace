// HITCH-HUNT-2: SOAK-1 reported "1 very long frame in first post-veil window" on every Swarm control.
// That frame was the harness's own: sample() forced HeapProfiler.collectGarbage and THEN read the
// last 10 s of frames, so every sample (title, control, after-60s alike) carried one 150-400 ms
// frame that scaled with the JS heap. The true post-veil windows in the same run had none.
// These tests pin the fix: the window is read before the forced GC, the GC frame is measured on
// its own, and it is dropped so no later window counts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installSoakFrameRecorder } from '../scripts/lib/soakFrameRecorder.mjs';

function fakeHost() {
  let now = 0;
  let pending = null;
  const host = {
    performance: { now: () => now },
    requestAnimationFrame(fn) { pending = fn; return 1; },
  };
  const frame = (dt) => { now += dt; const fn = pending; pending = null; fn(now); };
  return { host, frame, at: () => now };
}

test('a harness stall is measured on its own and never lands in a later frame window', () => {
  const { host, frame, at } = fakeHost();
  assert.equal(installSoakFrameRecorder(host), true);
  assert.equal(installSoakFrameRecorder(host), false, 'installs once');
  frame(16.7);
  for (let i = 0; i < 300; i++) frame(16.7);
  const before = host.__soakFrames.snapshot(10000);
  assert.equal(before.veryLongFrames, 0);

  const gcStart = at();
  frame(310); // the forced full collection blocks one frame
  const gc = host.__soakFrames.snapshotRange(gcStart, at());
  assert.equal(gc.maxMs, 310, 'the stall is still measured, as the harness GC frame');
  host.__soakFrames.dropRange(gcStart, at());

  const lift = at();
  frame(41.2); // the first frame after a veil lift is reported on its own, in order
  for (let i = 0; i < 60; i++) frame(16.7); // the next sample comes about a second later
  assert.deepEqual(host.__soakFrames.firstFrames(lift, 3), [41.2, 16.7, 16.7]);
  assert.deepEqual(host.__soakFrames.longFrameOwners(0, at()), [], 'no LoAF source in this host: no owners, no throw');
  const later = host.__soakFrames.snapshot(10000);
  assert.equal(later.veryLongFrames, 0, 'the next window does not inherit the harness frame');
  assert.ok(later.maxMs < 50, `later window max ${later.maxMs}`);
});

test('sample() reads its frame window before forcing the collection', () => {
  const src = readFileSync(new URL('../scripts/soak-runloop.mjs', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async function sample(step) {'));
  const read = body.indexOf('snapshot(10000)');
  const gc = body.indexOf("'HeapProfiler.collectGarbage'");
  assert.ok(read > 0 && gc > 0, 'both steps are present in sample()');
  assert.ok(read < gc, 'the window is read before the forced GC');
  assert.ok(body.indexOf('dropRange(') > gc, 'the GC frame is dropped after it is measured');
  // The post-veil note reads the transition's own control window, not a later sample.
  assert.match(src, /for \(const t of report\.transitions\)[\s\S]*first post-veil window/);
});
