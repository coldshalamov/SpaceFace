import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function fakeWindow() {
  const storage = new Map();
  const handlers = {};
  const registrations = { doc: [], win: [] };
  const doc = {
    visibilityState: 'visible',
    addEventListener(t, h) { registrations.doc.push(t); handlers[`doc:${t}`] = h; },
    removeEventListener() {},
  };
  const localStorageFake = {
    get length() { return storage.size; },
    key: (i) => [...storage.keys()][i] ?? null,
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  const win = {
    document: doc,
    localStorage: localStorageFake,
    addEventListener(t, h) { registrations.win.push(t); handlers[t] = h; },
    removeEventListener() {},
  };
  return { win, doc, storage, handlers, registrations };
}

test('a synthetic player session writes one proof record through the real hitch write path', async () => {
  const { ensureHitchRecorder, WAVE_PROOF_SCHEMA, HITCH_RING_KEY_PREFIX } = await import('../src/core/hitchRecorder.js');
  const { bootLedger } = await import('../src/core/loadSession.js');
  const { formatWaveProof } = await import('../scripts/engine/read-proof.mjs');

  // The player-build frame truth is an inert stub; the proof must not need it.
  const frameTruth = { noteEvent() {}, exportJSON() { return {}; } };
  const { win, doc, storage, handlers, registrations } = fakeWindow();
  const saved = [];
  const shell = {
    saveHitchReport(payload) {
      saved.push(payload);
      return Promise.resolve({ ok: true });
    },
  };
  const drawMisses = { popIn: 2, overflow: 1, lateBuild: 3, lateCompile: 4 };
  const state = { frameTruth, entities: new Map(), render: { drawMisses } };
  let now = 1000;
  const recorder = ensureHitchRecorder(state, { frameTruth, windowTarget: win, shell, nowMs: () => now, devTooling: false });

  // The existing write path only: visibilitychange / beforeunload / pagehide, nothing new.
  assert.deepEqual(registrations.doc, ['visibilitychange']);
  assert.deepEqual(registrations.win, ['beforeunload', 'pagehide']);

  bootLedger.begin('waveProofTestStage', 100);
  bootLedger.end('waveProofTestStage', 350);

  const hitch = (sample, tick) => {
    now += 16;
    recorder.observeFrame({ tick, steps: 1, programCount: 10, ...sample }, now);
  };
  hitch({ rawFrameDtMs: 16.7, callbackMs: 8 }, 0);
  hitch({ rawFrameDtMs: 40, callbackMs: 10, compileMs: 35 }, 1);
  hitch({ rawFrameDtMs: 40, callbackMs: 10, uploadMs: 35 }, 2);
  hitch({ rawFrameDtMs: 40, callbackMs: 10, gcMs: 35 }, 3);
  hitch({ rawFrameDtMs: 40, callbackMs: 10, stallMs: 40 }, 4);
  hitch({ rawFrameDtMs: 40, callbackMs: 10, steps: 4 }, 5);
  hitch({ rawFrameDtMs: 40, callbackMs: 10 }, 6);

  // The live counters move after the session starts; the proof reads them at write time.
  drawMisses.lateBuild++;

  doc.visibilityState = 'hidden';
  handlers['doc:visibilitychange']();
  try {
    assert.equal(saved.length, 1, 'the shell copy of the session log was written');
    assert.match(saved[0].filename, /^hitch-ring-.*\.json$/);
    const report = JSON.parse(saved[0].json);
    assert.equal(report.schema, 'spaceface.hitchRing.v1');
    assert.equal(report.reason, 'visibilitychange');

    const proof = report.proof;
    assert.equal(proof.schema, WAVE_PROOF_SCHEMA);
    assert.equal(proof.sessionId, report.sessionId);
    assert.equal(proof.frames, 7);
    assert.equal(proof.framesOver25ms, 6);
    assert.equal(proof.worstMs, 40);
    assert.deepEqual(proof.classCounts, { other: 1, compile: 1, upload: 1, gc: 1, catchUp: 1, workerStall: 1, autosave: 0 });
    assert.deepEqual(proof.classCounts, report.classCounts);
    assert.deepEqual(proof.drawMisses, { popIn: 2, lateFirstDraw: 0, disappeared: 0, lodJump: 0,
      overflow: 1, lateBuild: 4, lateCompile: 4, plumeFrames: 0, plumeWithoutHull: 0, hiddenAgain: null });
    const span = proof.bootSpans.find((row) => row.name === 'waveProofTestStage');
    assert.ok(span, 'the begun and ended boot stage is in the proof');
    assert.equal(span.ms, 250);
    assert.ok(!('paceAssist' in proof), 'no invented pace-assist field');
    assert.deepEqual(proof.bootSpans, report.boot.spans);

    // The localStorage copy of the same write carries the same proof.
    const index = JSON.parse(storage.get(`${HITCH_RING_KEY_PREFIX}index`));
    const stored = JSON.parse(storage.get(`${HITCH_RING_KEY_PREFIX}${index[0]}`));
    assert.deepEqual(stored.proof, proof);

    // The reader prints this record: as a whole session log, extracted, and via the CLI.
    const text = formatWaveProof(report);
    assert.match(text, /hitch classes: other=1 compile=1 upload=1 gc=1 catchUp=1 workerStall=1/);
    assert.match(text, /drawMisses: popIn=2 overflow=1 lateBuild=4 lateCompile=4/);
    assert.match(text, /waveProofTestStage \(compute\): 250ms/);
    assert.match(formatWaveProof(proof), new RegExp(proof.sessionId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    const dir = mkdtempSync(path.join(tmpdir(), 'sf-wave-proof-'));
    try {
      const file = path.join(dir, 'hitch-ring-test.json');
      writeFileSync(file, saved[0].json);
      const run = spawnSync(process.execPath, ['scripts/engine/read-proof.mjs', file], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(run.status, 1, 'the reader fails a session that recorded a pop-in or a late compile');
      assert.match(run.stderr, /session recorded a late compile or pop-in/);
      const out = run.stdout;
      assert.match(out, /Wave proof:/);
      assert.match(out, /drawMisses: popIn=2 overflow=1 lateBuild=4 lateCompile=4/);
      assert.match(out, /waveProofTestStage \(compute\): 250ms/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    recorder.destroy();
  }
});

test('without renderer draw-miss counters on state, the proof says not recorded', async () => {
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const { formatWaveProof } = await import('../scripts/engine/read-proof.mjs');
  const frameTruth = { noteEvent() {}, exportJSON() { return {}; } };
  const recorder = ensureHitchRecorder(
    { frameTruth, entities: new Map() },
    { frameTruth, windowTarget: null, nowMs: () => 5000, devTooling: false },
  );
  try {
    recorder.observeFrame({ rawFrameDtMs: 40, callbackMs: 10, compileMs: 35, tick: 1, steps: 1 }, 5000);
    const written = recorder.writeRing('test');
    assert.ok(written, 'the write path produced the session log');
    assert.equal(written.proof.classCounts.compile, 1);
    assert.equal(written.proof.drawMisses, null, 'absent counters stay absent, never invented');
    assert.match(formatWaveProof(written), /drawMisses: not recorded/);
  } finally {
    recorder.destroy();
  }
});
