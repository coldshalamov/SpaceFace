// ONE WORLD CLOCK gate (scripts/check-one-world-clock.mjs). Replaces the older render-clock-hygiene
// scan: world-space render modules advance on the WorldFrame, never on the wall clock, the main
// mirror's simTime, state.timeScale or a raw frame delta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { countClockReads, scanOneWorldClock } from '../scripts/check-one-world-clock.mjs';
import { ALLOW } from '../scripts/one-world-clock-inventory.mjs';
import { FixedStepClock, SIM_DT, TICKS_PER_SECOND } from '../src/core/clock.js';
import { beginFrameRecord, frameRecordOf } from '../src/render/presentedFrameRecord.js';

test('one fixed-step clock, one alpha per frame', () => {
  // The clock owners that exist: the fixed-step clock in core, and the presented frame
  // record (wherever it lives today) carrying the frame's single interpolation alpha.
  const presentedPath = existsSync(new URL('../src/core/presentedFrameRecord.js', import.meta.url))
    ? new URL('../src/core/presentedFrameRecord.js', import.meta.url)
    : new URL('../src/render/presentedFrameRecord.js', import.meta.url);
  assert.ok(existsSync(new URL('../src/core/clock.js', import.meta.url)), 'one fixed-step clock, one alpha per frame');
  assert.ok(existsSync(presentedPath), 'one fixed-step clock, one alpha per frame');

  const clock = new FixedStepClock();
  assert.equal(TICKS_PER_SECOND, 60, 'one fixed-step clock, one alpha per frame');
  assert.equal(SIM_DT, 1 / 60, 'one fixed-step clock, one alpha per frame');
  clock.accrue(SIM_DT * 1000, 1);
  assert.equal(clock.takeSteps().steps, 1, 'one fixed-step clock, one alpha per frame');
  assert.equal(clock.takeSteps().steps, 0, 'one fixed-step clock, one alpha per frame');

  const state = { entities: new Map(), render: {} };
  const first = beginFrameRecord(state, 0.5, null, SIM_DT, SIM_DT);
  assert.equal(first.alpha, 0.5, 'one fixed-step clock, one alpha per frame');
  const second = beginFrameRecord(state, 0.25, null, SIM_DT, SIM_DT);
  assert.equal(second, first, 'one fixed-step clock, one alpha per frame: one record reused every frame');
  assert.equal(frameRecordOf(state), first, 'one fixed-step clock, one alpha per frame');
  assert.equal(first.alpha, 0.25, 'one fixed-step clock, one alpha per frame: the alpha is replaced, never joined');
  assert.equal(first.frame, 2, 'one fixed-step clock, one alpha per frame');
});

test('every allow entry carries a reason', () => {
  for (const [file, kinds] of Object.entries(ALLOW)) {
    for (const [kind, entry] of Object.entries(kinds)) {
      const reason = typeof entry === 'string' ? entry : entry.reason;
      assert.ok(typeof reason === 'string' && reason.trim().length >= 8, `${file} ${kind} needs a real reason`);
    }
  }
});

test('each forbidden clock is recognised, and comments are not', () => {
  const text = [
    'const a = performance.now();',
    'const b = Date.now();',
    'const c = state.simTime + 1;',
    'const d = this.state && this.state.simTime;',
    'const e = this.state.timeScale;',
    'const f = this._presentationFrameDt;',
    '// performance.now() in a comment is not a read',
    ' * state.simTime in a doc comment is not a read',
    'const g = frame.simTime; // a packet field, not the mirror',
  ].join('\n');
  assert.deepEqual(countClockReads(text).counts, { wall: 2, sim: 2, scale: 1, rawdt: 1 });
});

test('an inline reason excuses one line, on the line or the line above', () => {
  const text = [
    'const a = state.simTime; // one-clock: headless fallback',
    '// one-clock: receipt freshness gate',
    'const b = state.simTime;',
    'const c = state.simTime;',
  ].join('\n');
  assert.equal(countClockReads(text).counts.sim, 1);
});

test('a new mirror or wall read in a world module fails the gate', () => {
  const files = [
    { rel: 'newTrail.js', text: 'export function step(state) { return state.simTime * 2; }' },
    { rel: 'newSpin.js', text: 'export const spin = () => performance.now() * 0.001;' },
    { rel: 'clean.js', text: "import { worldDt } from './worldFrame.js';\nexport const step = () => worldDt();" },
  ];
  const result = scanOneWorldClock({ files });
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 2);
  assert.match(result.failures[0], /newTrail\.js: 1 unlisted sim read/);
  assert.match(result.failures[1], /newSpin\.js: 1 unlisted wall read/);
});

test('allow and debt are honoured, pinned, and cannot go stale', () => {
  const files = [
    { rel: 'camera.js', text: 'const t = state.simTime;' },
    { rel: 'mixed.js', text: 'const a = state.simTime;\nconst b = state.simTime;' },
    { rel: 'old.js', text: 'const a = state.simTime;' },
  ];
  const ok = scanOneWorldClock({
    files,
    allow: { 'camera.js': { sim: 'camera smoothing' }, 'mixed.js': { sim: { max: 2, reason: 'two gates' } } },
    debt: { 'old.js': { sim: 1 } },
  });
  assert.deepEqual(ok.failures, []);
  assert.equal(ok.debtTotal, 1);

  const grew = scanOneWorldClock({
    files,
    allow: { 'camera.js': { sim: 'camera smoothing' }, 'mixed.js': { sim: { max: 1, reason: 'one gate' } } },
    debt: { 'old.js': { sim: 1 } },
  });
  assert.match(grew.failures.join('\n'), /mixed\.js: 2 sim reads, ALLOW pins 1/);

  const stale = scanOneWorldClock({
    files,
    allow: { 'camera.js': { sim: 'camera smoothing', wall: 'no longer read' }, 'mixed.js': { sim: { max: 2, reason: 'two gates' } } },
    debt: { 'old.js': { sim: 3 }, 'gone.js': { sim: 1 } },
  });
  const text = stale.failures.join('\n');
  assert.match(text, /camera\.js: stale ALLOW wall/);
  assert.match(text, /old\.js: DEBT sim is 3 but only 1 remain/);
  assert.match(text, /gone\.js: DEBT names a file that is not scanned/);

  const noReason = scanOneWorldClock({ files: [files[0]], allow: { 'camera.js': { sim: '  ' } } });
  assert.match(noReason.failures.join('\n'), /ALLOW sim has no reason/);
});
