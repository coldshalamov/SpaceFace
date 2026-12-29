// In-memory fixtures for scripts/engine/check-arch.mjs. No real src file is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { deleteSyntaxProblem } from '../scripts/lib/landingDeletes.mjs';
import {
  scanFile,
  evaluateRatchets,
  findPresentAbsentEntries,
  absentEntrySyntaxFailures,
  countSourceTextReads,
  countTestsReadingSource,
  measureTestsReadingSource,
  tightenRatchets,
  measureClockRow,
  measureLargeFiles,
  measurePresentationBoundary,
  measureFlightPrograms,
  measureDrawingCore,
  DRAWING_CORE_PATTERNS,
  netSourceGrowth,
  changeFailures,
  stagedPaths,
  collectCurrent,
  needsReason,
  CLOCK_ROW_IDS,
  TESTS_READING_SOURCE_ALLOW,
} from '../scripts/engine/check-arch.mjs';

test('a sim file importing three fails the empty allowlist', () => {
  const source = [
    "import * as THREE from 'three';",
    "import { Scene } from 'three/examples/scene.js';",
    'const hidden = document.hidden;',
  ].join('\n');
  const scan = scanFile('src/core/test.js', source);
  assert.ok(scan.threeDomHits.length >= 2);
  const result = evaluateRatchets(
    { threeDomHits: { 'src/core/test.js': scan.threeDomHits } },
    { threeDomAllowlist: [] },
  );
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes('src/core/test.js:1')));
  assert.ok(result.failures.some((f) => f.includes('src/core/test.js:2')));
});

test('a comment or string mentioning a clock is not a raw clock read', () => {
  const source = [
    '// Never call Math.random here; use state.rng and state.simTime.',
    '/* Also avoid Date.now and performance.now; window and document are banned. */',
    "const note = 'Math.random in a string is not a clock read';",
    'const template = `window in a template is not the DOM`;',
    'const x = 1;',
  ].join('\n');
  const scan = scanFile('src/core/test.js', source);
  assert.equal(scan.rawClockCount, 0);
  assert.equal(scan.threeDomHits.length, 0);
  const sources = { 'src/core/test.js': source, 'src/render/test.js': source, 'src/ui/test.js': source };
  for (const rowId of CLOCK_ROW_IDS) {
    assert.deepEqual(measureClockRow(rowId, sources).counts, {}, rowId);
  }
  const result = evaluateRatchets(
    { threeDomHits: {}, rows: {} },
    { threeDomAllowlist: [], coreCycles: [], rows: {} },
  );
  assert.equal(result.ok, true);
});

test('a raw clock ratchet that rises fails and a fall passes with the new value', () => {
  const grown = measureClockRow('rawClockReads', {
    'src/ui/a.js': 'const a = performance.now();\nconst b = Date.now();\nconst c = Math.random();',
  });
  assert.deepEqual(grown.counts, { 'src/ui/a.js': 3 });
  const ratchet = { rows: { rawClockReads: { kind: 'count', counts: { 'src/ui/a.js': 2 } } } };
  const failed = evaluateRatchets({ rows: { rawClockReads: grown } }, ratchet);
  assert.equal(failed.ok, false);
  assert.ok(failed.failures.some((f) => f.includes('[rawClockReads]') && f.includes('src/ui/a.js')));
  const dropped = measureClockRow('rawClockReads', { 'src/ui/a.js': 'const a = performance.now();' });
  const passed = evaluateRatchets({ rows: { rawClockReads: dropped } }, ratchet);
  assert.equal(passed.ok, true);
  const text = passed.suggestions.join('\n');
  assert.ok(text.includes('[rawClockReads]'));
  assert.ok(text.includes('src/ui/a.js 2 -> 1'));
});

test('one added raw rAF in src/ui turns the rawFramePumps row red', () => {
  const ratchet = {
    rows: { rawFramePumps: { kind: 'count', counts: { 'src/ui/clock.js': 1 } } },
  };
  const clean = measureClockRow('rawFramePumps', {
    'src/ui/clock.js': 'function loop() { requestAnimationFrame(loop); }',
  });
  assert.deepEqual(clean.counts, { 'src/ui/clock.js': 1 });
  assert.equal(evaluateRatchets({ rows: { rawFramePumps: clean } }, ratchet).ok, true);
  const added = measureClockRow('rawFramePumps', {
    'src/ui/clock.js': 'function loop() { requestAnimationFrame(loop); }\nwindow.setInterval(tick, 16);',
  });
  assert.deepEqual(added.counts, { 'src/ui/clock.js': 2 });
  const result = evaluateRatchets({ rows: { rawFramePumps: added } }, ratchet);
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes('[rawFramePumps]') && f.includes('src/ui/clock.js') && f.includes('2')));
  const newFile = measureClockRow('rawFramePumps', { 'src/ui/new.js': 'requestAnimationFrame(tick);' });
  const red = evaluateRatchets({ rows: { rawFramePumps: newFile } }, ratchet);
  assert.ok(red.failures.some((f) => f.includes('[rawFramePumps] src/ui/new.js')));
});

test('rawFramePumps counts a second title pump outside the frame host', () => {
  const sources = {
    'src/core/presentationRunner.js': 'requestAnimationFrame(tick);\nsetInterval(tick, 1);',
    'src/ui/uiFrameClock.js': 'requestAnimationFrame(tick);',
    'src/ui/titleEntry.js': [
      'clockFrame = win.requestAnimationFrame(pump);',
      "await new Promise((resolve) => win.requestAnimationFrame(resolve));",
      'win.requestAnimationFrame(stream);',
    ].join('\n'),
  };
  assert.deepEqual(measureClockRow('rawFramePumps', sources).counts, { 'src/ui/titleEntry.js': 3 });
});

test('rawClockReads folds the legacy raw clocks and exempts wallNow, gpuTimers and the frame host', () => {
  const sources = {
    'src/core/wallNow.js': 'performance.now();\nDate.now();',
    'src/render/gpuTimers.js': 'performance.now();',
    'src/core/presentationRunner.js': 'Date.now();',
    'src/ui/a.js': 'Math.random();\nnew Date();\nperformance.now();\nDate.now();',
    'src/core/simLaneMain.js': 'const t = Date.now();',
    'src/testing/lab/probe.js': 'Date.now();',
    'src/sim/copy.js': 'new Date(value.getTime());',
  };
  assert.deepEqual(measureClockRow('rawClockReads', sources).counts, {
    'src/core/simLaneMain.js': 1,
    'src/ui/a.js': 4,
  });
});

test('presentation simTime reads count lines in src/render and honour one-clock excuses', () => {
  const sources = {
    'src/render/a.js': [
      'const one = state.simTime;',
      'const two = state.simTime; // one-clock: receipt freshness gate',
      '// one-clock: headless fallback',
      'const three = state.simTime;',
      'const four = state.simTime;',
    ].join('\n'),
    'src/ui/b.js': 'const t = state.simTime;',
  };
  assert.deepEqual(measureClockRow('presentationSimTimeReads', sources).counts, { 'src/render/a.js': 2 });
});

test('render time scale and raw frame dt reads are counted', () => {
  const sources = {
    'src/render/a.js': [
      'const s = state.timeScale;',
      'const d = presentationFrame.presentElapsedS;',
      'const e = this._presentationFrameDt; // one-clock: harness fallback',
    ].join('\n'),
  };
  assert.deepEqual(measureClockRow('renderTimeScaleReads', sources).counts, { 'src/render/a.js': 1 });
  assert.deepEqual(measureClockRow('renderRawFrameDtReads', sources).counts, { 'src/render/a.js': 1 });
});

test('private dt counts (now - last) / 1000 derivations in client folders only', () => {
  const sources = {
    'src/ui/screen.js': 'const dt = Math.min(0.1, (now - last) / 1000);\nif (now - last < 500) return;',
    'src/render/host.js': 'const dt = last ? (now - this._lastTime) / 1000 : 0;',
    'src/systems/x.js': 'const dt = (now - last) / 1000;',
  };
  assert.deepEqual(measureClockRow('privateDt', sources).counts, {
    'src/render/host.js': 1,
    'src/ui/screen.js': 1,
  });
});

test('pacing scale, runner alpha and accumulator rows count their real sites', () => {
  const sources = {
    'src/core/timeEffects.js': 'export function easedPacingScale() {}\nexport function isTimedPacing() {}',
    'src/render/r.js': [
      'const a = timeEffects.easedPacingScale(state);',
      'const b = easedPacingScale(state);',
      'const c = isTimedPacing(state);',
    ].join('\n'),
    'src/core/presentationRunner.js': [
      'const alpha = simulationRunner.interpolationAlpha();',
      'const acc = Number(state.accumulator);',
      'state.accumulator = 1;',
      'const mirror = state.render?.interpolationAlpha;',
    ].join('\n'),
    'src/core/simLaneMain.js': [
      'interpolationAlpha() {',
      '  return state.accumulator / 2;',
      '}',
      'state.accumulator += 1;',
    ].join('\n'),
  };
  assert.deepEqual(measureClockRow('pacingScaleReads', sources).counts, { 'src/render/r.js': 3 });
  assert.deepEqual(measureClockRow('runnerAlphaReads', sources).counts, { 'src/core/presentationRunner.js': 1 });
  assert.deepEqual(measureClockRow('accumulatorReads', sources).counts, {
    'src/core/presentationRunner.js': 1,
    'src/core/simLaneMain.js': 1,
  });
});

test('getGamepads and global key listener rows exclude inputCapture and element listeners', () => {
  const sources = {
    'src/core/inputCapture.js': "navigator.getGamepads();\nwindow.addEventListener('keydown', onKey);",
    'src/ui/pad.js': 'const pads = navigator.getGamepads();\nconst more = nav.getGamepads?.();',
    'src/ui/keys.js': [
      "window.addEventListener('keydown', onKey);",
      "doc.addEventListener('keyup', onKey);",
      "button.addEventListener('keydown', onKey);",
      "window.removeEventListener('keydown', onKey);",
      "documentRef.addEventListener?.('keydown', onKey);",
      "document.defaultView?.addEventListener('keydown', block);",
    ].join('\n'),
  };
  assert.deepEqual(measureClockRow('getGamepads', sources).counts, { 'src/ui/pad.js': 2 });
  assert.deepEqual(measureClockRow('globalKeyListeners', sources).counts, { 'src/ui/keys.js': 4 });
});

test('an absent row fails on a planted path and a planted symbol', () => {
  const files = new Map([
    ['src/core/dead.js', 'export const DEAD = 1;'],
    ['src/core/alive.js', 'export const OLD_SYMBOL = 1;\nexport const KEPT = 2;'],
  ]);
  const entries = [
    'src/core/dead.js',
    'src/core/alive.js:OLD_SYMBOL',
    'src/core/alive.js:MISSING_SYMBOL',
    'src/core/gone.js',
  ];
  const present = findPresentAbsentEntries(entries, {
    hasPath: (file) => files.has(file),
    readFile: (file) => files.get(file) ?? null,
  });
  assert.deepEqual(present, ['src/core/dead.js', 'src/core/alive.js:OLD_SYMBOL']);
  const pruned = entries.filter((entry) => entry !== 'src/core/dead.js' && entry !== 'src/core/alive.js:OLD_SYMBOL');
  const result = evaluateRatchets(
    { rows: { cleanupRow: { present } } },
    { rows: { cleanupRow: { kind: 'absent', entries } } },
  );
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes('cleanupRow') && f.includes('src/core/dead.js')));
  assert.ok(result.failures.some((f) => f.includes('cleanupRow') && f.includes('src/core/alive.js:OLD_SYMBOL')));
  const clean = evaluateRatchets(
    {
      rows: {
        cleanupRow: {
          present: findPresentAbsentEntries(pruned, {
            hasPath: (file) => files.has(file),
            readFile: (file) => files.get(file) ?? null,
          }),
        },
      },
    },
    { rows: { cleanupRow: { kind: 'absent', entries: pruned } } },
  );
  assert.equal(clean.ok, true);
});

test('an absent entry the shared parser rejects fails with the gate syntax message, even when nothing is present', () => {
  const bad = 'src/x.js:Math.random(';
  const detail = deleteSyntaxProblem(bad).detail;
  const ratchet = { rows: { cleanupRow: { kind: 'absent', entries: [bad, 'src/core/alive.js:KEPT'] } } };
  // The file being gone cannot save an entry the shared parser rejects.
  const present = findPresentAbsentEntries(ratchet.rows.cleanupRow.entries, {
    hasPath: () => false,
    readFile: () => null,
  });
  assert.deepEqual(present, [bad]);
  assert.deepEqual(absentEntrySyntaxFailures(ratchet), [`[cleanupRow] invalid absent entry: ${detail}`]);
  for (const curPresent of [present, []]) {
    const result = evaluateRatchets({ rows: { cleanupRow: { present: curPresent } } }, ratchet);
    assert.equal(result.ok, false);
    assert.ok(result.failures.some((f) => f.includes('cleanupRow') && f.includes(detail)), result.failures.join('\n'));
    assert.ok(!result.failures.some((f) => f.includes('still present')), result.failures.join('\n'));
  }
  const valid = { rows: { cleanupRow: { kind: 'absent', entries: ['src/core/alive.js:KEPT', 'src/core/gone.js'] } } };
  assert.deepEqual(absentEntrySyntaxFailures(valid), []);
  assert.equal(evaluateRatchets({ rows: { cleanupRow: { present: [] } } }, valid).ok, true);
});

test('check-arch load and record refuse an invalid absent entry without rewriting ratchets.json', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-arch-load-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'scripts', 'engine'), { recursive: true });
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(dir, 'src', 'save'), { recursive: true });
  mkdirSync(join(dir, 'src', 'core'), { recursive: true });
  mkdirSync(join(dir, 'src', 'sim'), { recursive: true });
  copyFileSync(new URL('../scripts/engine/check-arch.mjs', import.meta.url),
    join(dir, 'scripts', 'engine', 'check-arch.mjs'));
  copyFileSync(new URL('../scripts/lib/landingDeletes.mjs', import.meta.url),
    join(dir, 'scripts', 'lib', 'landingDeletes.mjs'));
  // The connection scanner needs packages the temporary folder cannot resolve.
  writeFileSync(join(dir, 'scripts', 'lib', 'eventSurfaceScan.mjs'), 'export const deadConnections = () => [];\n');
  copyFileSync(new URL('../src/save/sectionRegistry.js', import.meta.url),
    join(dir, 'src', 'save', 'sectionRegistry.js'));
  copyFileSync(new URL('../src/core/rng.js', import.meta.url),
    join(dir, 'src', 'core', 'rng.js'));
  copyFileSync(new URL('../src/sim/schedule.js', import.meta.url),
    join(dir, 'src', 'sim', 'schedule.js'));
  const ratchetsPath = join(dir, 'scripts', 'engine', 'ratchets.json');
  const original = `${JSON.stringify({
    rows: { cleanupRow: { kind: 'absent', entries: ['src/x.js:Math.random('] } },
  }, null, 2)}\n`;
  writeFileSync(ratchetsPath, original);
  const detail = deleteSyntaxProblem('src/x.js:Math.random(').detail;
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  for (const args of [[], ['--record'], ['--tighten']]) {
    const run = spawnSync(process.execPath, [join(dir, 'scripts', 'engine', 'check-arch.mjs'), ...args], {
      cwd: dir, encoding: 'utf8', windowsHide: true, env,
    });
    assert.equal(run.status, 1, `${args.join(' ')}: ${run.stdout}${run.stderr}`);
    assert.ok(`${run.stdout}${run.stderr}`.includes(detail), `${args.join(' ')}: ${run.stdout}${run.stderr}`);
    assert.equal(readFileSync(ratchetsPath, 'utf8'), original);
  }
});

test('a count row fails on growth, including a new file', () => {
  const ratchet = {
    rows: { testsReadingSource: { kind: 'count', counts: { 'test/a.test.mjs': 2 } } },
  };
  const grown = evaluateRatchets(
    { rows: { testsReadingSource: { counts: { 'test/a.test.mjs': 3 } } } },
    ratchet,
  );
  assert.equal(grown.ok, false);
  assert.ok(grown.failures.some((f) => f.includes('testsReadingSource') && f.includes('test/a.test.mjs') && f.includes('3')));
  const added = evaluateRatchets(
    { rows: { testsReadingSource: { counts: { 'test/a.test.mjs': 2, 'test/new.test.mjs': 1 } } } },
    ratchet,
  );
  assert.equal(added.ok, false);
  assert.ok(added.failures.some((f) => f.includes('testsReadingSource') && f.includes('test/new.test.mjs')));
});

test('a count row passes on improvement and prints the --tighten command', () => {
  const ratchet = {
    rows: {
      testsReadingSource: {
        kind: 'count',
        counts: { 'test/a.test.mjs': 4, 'test/b.test.mjs': 1 },
      },
    },
  };
  const current = { rows: { testsReadingSource: { counts: { 'test/a.test.mjs': 1 } } } };
  const result = evaluateRatchets(current, ratchet);
  assert.equal(result.ok, true);
  const text = result.suggestions.join('\n');
  assert.ok(text.includes('testsReadingSource'));
  assert.ok(text.includes('test/a.test.mjs'));
  assert.ok(text.includes('4 -> 1'));
  assert.ok(text.includes('--tighten'));
  assert.ok(text.includes('node scripts/engine/check-arch.mjs --tighten'));
  const tightened = tightenRatchets(ratchet, current);
  assert.deepEqual(tightened.rows.testsReadingSource.counts, { 'test/a.test.mjs': 1 });
});

test('testsReadingSource counts a planted readFileSync of source, styles, docs and package.json', () => {
  const planted = [
    "import { readFileSync } from 'node:fs';",
    "readFileSync('src/core/planted.js', 'utf8');",
    "readFileSync(new URL('../styles/hud.css', import.meta.url), 'utf8');",
    "readFileSync('docs/CHECK.md', 'utf8');",
    "JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));",
    "readFileSync('test/fixtures/save.json', 'utf8');",
  ].join('\n');
  assert.equal(countSourceTextReads(planted), 4);
  assert.equal(countSourceTextReads("readFileSync('src/core/planted.js', 'utf8');"), 1);
  assert.equal(countSourceTextReads("// readFileSync('src/core/commented.js');\nconst x = 1;"), 0);
  const counts = countTestsReadingSource({
    'test/planted.test.mjs': planted,
    'test/clean.test.mjs': "readFileSync('test/fixtures/save.json', 'utf8');",
  }, []);
  assert.deepEqual(counts, { 'test/planted.test.mjs': 4 });
  const allowed = countTestsReadingSource(
    { 'test/planted.test.mjs': planted, 'test/owner-ruling.test.mjs': planted },
    ['test/planted.test.mjs'],
  );
  assert.deepEqual(allowed, { 'test/owner-ruling.test.mjs': 4 });
  assert.deepEqual(countTestsReadingSource({ 'test/pace-assist-x.test.mjs': planted }, ['test/pace-assist*.test.mjs']),
    {});
});

function gitFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'check-arch-row-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Arch Test', '-c', 'user.email=arch@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: dir, encoding: 'utf8', windowsHide: true }).trim();
  const write = (file, content) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  };
  git('init', '--quiet', '--template=');
  git('config', 'core.autocrlf', 'false');
  return { dir, git, write };
}

test('testsReadingSource counts committed test blobs, never uncommitted working-tree edits', (t) => {
  const { dir, git, write } = gitFixture(t);
  write('test/committed.test.mjs', "readFileSync('src/core/one.js', 'utf8');\n");
  write('test/clean.test.mjs', "readFileSync('test/fixtures/save.json', 'utf8');\n");
  git('add', '--', 'test');
  git('commit', '--quiet', '-m', 'Committed test fixtures', '--', 'test');

  // Another agent's uncommitted edits: grow an existing file and add a new one.
  write('test/committed.test.mjs', "readFileSync('src/core/one.js', 'utf8');\nreadFileSync('src/core/two.js', 'utf8');\n");
  write('test/uncommitted.test.mjs', "readFileSync('src/core/three.js', 'utf8');\n");
  const row = { kind: 'count', allow: [] };
  assert.deepEqual(measureTestsReadingSource(row, { root: dir, commit: 'HEAD' }),
    { counts: { 'test/committed.test.mjs': 1 } });

  // Once committed, the same edit is counted at the new commit; the untracked file still is not.
  git('add', '--', 'test/committed.test.mjs');
  git('commit', '--quiet', '-m', 'Grow a committed test', '--', 'test/committed.test.mjs');
  assert.deepEqual(measureTestsReadingSource(row, { root: dir, commit: 'HEAD' }),
    { counts: { 'test/committed.test.mjs': 2 } });
});

test('testsReadingSource allows the owner-ruling, plain-words and gate contract files by name', () => {
  for (const name of [
    'scripts/check-plain-words.mjs',
    'test/no-new-off-switches.test.mjs',
    'test/tab-lock.test.mjs',
    'test/f-line-toggle.test.mjs',
    'test/f-aim-over-hud.test.mjs',
    'test/pace-assist.test.mjs',
    'test/pace-assist-b.test.mjs',
    'test/pace-assist-c.test.mjs',
    'test/pace-assist-look.test.mjs',
    'test/source-entry-roots.test.mjs',
    'test/generated-inputs.test.mjs',
    'test/sim-worker-graph-no-bare-imports.test.mjs',
    'test/ui-css-sidecars.test.mjs',
  ]) {
    assert.ok(TESTS_READING_SOURCE_ALLOW.includes(name), `${name} is on the testsReadingSource allow list`);
  }
});

test('local window/document/navigator identifiers do not count as globals', () => {
  const source = [
    'function f(window) { return window.x; }',
    'const document = { hidden: true };',
    'document.hidden;',
    'let navigator = 1;',
    'navigator;',
    '{ const window = {}; window.setInterval(fn, 1); }',
    'for (const window of rows) window.x;',
    'try { throw null; } catch (window) { window.x; }',
    'obj.window;',
    'const o = { window: 1 };',
  ].join('\n');
  assert.deepEqual(scanFile('src/core/test.js', source).threeDomHits, []);
});

test('unbound window/document/navigator globals are reported on their lines', () => {
  const source = [
    'const w = window.innerWidth;',
    "if (typeof window !== 'undefined' && window.x) { use(document.body); }",
    'navigator.getGamepads();',
    'function read() { return window.location; }',
  ].join('\n');
  const hits = scanFile('src/core/test.js', source).threeDomHits;
  assert.deepEqual(
    hits.map((h) => [h.line, h.kind, h.detail]),
    [
      [1, 'window', "uses 'window'"],
      [2, 'document', "uses 'document'"],
      [2, 'window', "uses 'window'"],
      [2, 'window', "uses 'window'"],
      [3, 'navigator', "uses 'navigator'"],
      [4, 'window', "uses 'window'"],
    ],
  );
});

test('assignment, shorthand, computed access and typeof count as unbound global references', () => {
  const source = [
    'window = next;',
    'const o = { window };',
    'const v = obj[document];',
    'typeof navigator;',
  ].join('\n');
  const hits = scanFile('src/core/test.js', source).threeDomHits;
  assert.deepEqual(
    hits.map((h) => [h.line, h.kind]),
    [
      [1, 'window'],
      [2, 'window'],
      [3, 'document'],
      [4, 'navigator'],
    ],
  );
});

test('shadowing only applies inside the scope that declares the name', () => {
  const source = [
    'const before = window.innerWidth;',
    'function f(window) {',
    '  return window.x;',
    '}',
    'const after = document.body;',
    'function g() { return document.title; }',
  ].join('\n');
  const hits = scanFile('src/core/test.js', source).threeDomHits;
  assert.deepEqual(
    hits.map((h) => [h.line, h.kind]),
    [
      [1, 'window'],
      [5, 'document'],
      [6, 'document'],
    ],
  );
});

test('three module references are counted only in import, export and require positions', () => {
  const source = [
    "import * as THREE from 'three';",
    "import { Scene } from 'three/examples/scene.js';",
    "export { Mesh } from 'three';",
    "export * from 'three/src/Three.js';",
    "const dyn = import('three');",
    "const req = require('three');",
    "const s = \"import x from 'three'\";",
    "const t = 'three';",
    '// import thing from "three";',
    'const three = 1; three.toString();',
  ].join('\n');
  const hits = scanFile('src/core/test.js', source).threeDomHits;
  assert.deepEqual(
    hits.map((h) => [h.line, h.kind, h.detail]),
    [
      [1, 'three-import', "imports 'three'"],
      [2, 'three-import', "imports 'three/examples/scene.js'"],
      [3, 'three-import', "imports 'three'"],
      [4, 'three-import', "imports 'three/src/Three.js'"],
      [5, 'three-import', "imports 'three'"],
      [6, 'three-import', "imports 'three'"],
    ],
  );
});

test('comments, strings and template text mentioning DOM names do not count', () => {
  const source = [
    '// window.document.navigator',
    '/* window.document.navigator */',
    "const a = 'window.document.navigator';",
    'const b = "window";',
    'const c = `document navigator window`;',
    'const d = `prefix ${1 + 2} window`;',
    'const re = /window|document|navigator/;',
  ].join('\n');
  assert.deepEqual(scanFile('src/core/test.js', source).threeDomHits, []);
});

test('a grown giant fails the largeFiles count row, a new giant fails, and a shrink prints --tighten', () => {
  const lines = (n) => '// line\n'.repeat(n);
  assert.deepEqual(measureLargeFiles({ 'src/ui/small.js': lines(3500) }).counts, {});
  const seeded = measureLargeFiles({
    'src/render/renderer.js': lines(32214),
    'src/ui/hud.js': lines(8405),
  });
  assert.deepEqual(seeded.counts, {
    'src/render/renderer.js': 32214,
    'src/ui/hud.js': 8405,
  });
  const ratchet = { rows: { largeFiles: { kind: 'count', counts: seeded.counts } } };
  assert.equal(evaluateRatchets({ rows: { largeFiles: seeded } }, ratchet).ok, true);

  const grown = measureLargeFiles({ 'src/render/renderer.js': lines(32300), 'src/ui/hud.js': lines(8405) });
  const failed = evaluateRatchets({ rows: { largeFiles: grown } }, ratchet);
  assert.equal(failed.ok, false);
  assert.ok(failed.failures.some((f) => f.includes('[largeFiles]')
    && f.includes('src/render/renderer.js')
    && f.includes('32300')
    && f.includes('32214')), failed.failures.join('\n'));

  const newGiant = measureLargeFiles({ 'src/ui/newGiant.js': lines(3600) });
  const red = evaluateRatchets({ rows: { largeFiles: newGiant } }, ratchet);
  assert.equal(red.ok, false);
  assert.ok(red.failures.some((f) => f.includes('[largeFiles] src/ui/newGiant.js') && f.includes('no ratchet entry')));

  const shrunk = measureLargeFiles({ 'src/render/renderer.js': lines(32000), 'src/ui/hud.js': lines(8405) });
  const passed = evaluateRatchets({ rows: { largeFiles: shrunk } }, ratchet);
  assert.equal(passed.ok, true);
  const suggestion = passed.suggestions.join('\n');
  assert.ok(suggestion.includes('[largeFiles]'));
  assert.ok(suggestion.includes('src/render/renderer.js 32214 -> 32000'));
  assert.ok(suggestion.includes('node scripts/engine/check-arch.mjs --tighten'));
  const tightened = tightenRatchets(ratchet, { rows: { largeFiles: shrunk } });
  assert.deepEqual(tightened.rows.largeFiles.counts, {
    'src/render/renderer.js': 32000,
    'src/ui/hud.js': 8405,
  });
});

test('a new UI import of a registered non-glass sim system fails the presentationBoundary row', () => {
  const ratchet = { rows: { presentationBoundary: { kind: 'count', counts: {} } } };
  assert.deepEqual(measurePresentationBoundary({
    'src/ui/clean.js': "import { x } from './otherUi.js';\n",
  }).counts, {});
  assert.deepEqual(measurePresentationBoundary({
    'src/ui/clean.js': "import { x } from './masslineHud.js';\n",
  }).counts, {});

  const planted = measurePresentationBoundary({
    'src/ui/newScreen.js': "import { weaponStatsFor } from '../systems/weapons.js';\n",
  });
  assert.deepEqual(planted.counts, { 'src/ui/newScreen.js': 1 });
  const red = evaluateRatchets({ rows: { presentationBoundary: planted } }, ratchet);
  assert.equal(red.ok, false);
  assert.ok(red.failures.some((f) => f.includes('[presentationBoundary]')
    && f.includes('src/ui/newScreen.js')
    && f.includes('src/systems/weapons.js')
    && f.includes("registered non-glass system 'weapons'")), red.failures.join('\n'));

  const existing = {
    rows: { presentationBoundary: { kind: 'count', counts: { 'src/render/existing.js': 1 } } },
  };
  const grown = measurePresentationBoundary({
    'src/render/existing.js': "import { heat } from '../systems/heat.js';\n"
      + "export { weapons } from '../systems/weapons.js';\n",
  });
  const growth = evaluateRatchets({ rows: { presentationBoundary: grown } }, existing);
  assert.equal(growth.ok, false);
  assert.ok(growth.failures.some((f) => f.includes('[presentationBoundary]')
    && f.includes('src/render/existing.js')
    && f.includes('count 2 exceeds ratchet 1')), growth.failures.join('\n'));

  const dynamic = measurePresentationBoundary({
    'src/audio/loader.js': "const heat = await import('../systems/heat.js');\n",
  });
  assert.deepEqual(dynamic.counts, { 'src/audio/loader.js': 1 });

  const improved = measurePresentationBoundary({
    'src/render/existing.js': "import { heat } from '../systems/heat.js';\n",
  });
  const loose = {
    rows: { presentationBoundary: { kind: 'count', counts: { 'src/render/existing.js': 2 } } },
  };
  const passed = evaluateRatchets({ rows: { presentationBoundary: improved } }, loose);
  assert.equal(passed.ok, true);
  const suggestion = passed.suggestions.join('\n');
  assert.ok(suggestion.includes('[presentationBoundary]'));
  assert.ok(suggestion.includes('src/render/existing.js 2 -> 1'));
  assert.ok(suggestion.includes('node scripts/engine/check-arch.mjs --tighten'));
});

test('commit growth is net across source files, so a split file counts nothing', () => {
  assert.equal(netSourceGrowth('0\t400\tsrc/render/big.js\n402\t0\tsrc/render/half.js'), 2);
  assert.equal(netSourceGrowth('10\t3\tsrc/a.js\n-\t-\tsrc/render/model.png\n'), 7);
});

test('staging checks changed blobs, export catches cycles and an unchanged listener newly reached by the worker', t => {
  const { dir: root, git, write } = gitFixture(t);
  const entry = 'src/runtime/laneSimulationService.js', local = 'src/core/local.js';
  const readTest = 'test/clock.test.mjs', removed = 'src/old file.js';
  write(entry, 'export const rate = 60;');
  write('src/features/port.js', "bus.on('port:open', open);");
  write('src/ui/button.js', "bus.emit('port:open');");
  write('src/core/remote.js', "import './local.js';");
  write(local, 'export const tick = 1;');
  write(removed, 'export const retired = true;');
  git('add', '--', 'src');
  const base = git('write-tree');
  write(entry, "import '../features/port.js';");
  write(local, "import './remote.js'; export const tick = Date.now();");
  write(readTest, "readFileSync('src/core/local.js');");
  git('add', '--', entry, local, readTest);
  git('update-index', '--force-remove', '--', removed);
  const commit = git('write-tree');
  const paths = stagedPaths(root, base, commit);
  assert.deepEqual(paths.changed, new Set([entry, local, readTest, removed]));
  assert.deepEqual(new Set(paths.exportFiles.keys()), new Set([entry, local, readTest]));
  // Later working-copy edits would hide every violation.
  write(entry, ''); write(local, ''); write(readTest, '');
  const row = { kind: 'count', counts: {} };
  const limits = { rows: { rawClockReads: row, testsReadingSource: row, deadConnections: row } };
  const staged = collectCurrent(limits, { root, commit, ...paths });
  assert.deepEqual(staged.rows.rawClockReads.counts, { [local]: 1 });
  assert.deepEqual(staged.rows.testsReadingSource.counts, { [readTest]: 1 });
  assert.equal(staged.rows.deadConnections, undefined);
  assert.equal(staged.coreCycles, undefined);
  const before = collectCurrent(limits, { root, commit: base });
  assert.equal(evaluateRatchets(before, limits).ok, true);
  const full = collectCurrent(limits, { root, commit });
  const failures = evaluateRatchets(full, limits).failures.join('\n');
  assert.match(failures, /new import cycle: src\/core\/local\.js -> src\/core\/remote\.js/);
  assert.match(failures, /page-only port:open in src\/features\/port\.js/);
  assert.match(failures, /rawClockReads/);
  assert.match(failures, /testsReadingSource/);
});

test('an export checks each change at its own parent, with the same budget as the staged tree', t => {
  const { dir: root, git, write } = gitFixture(t);
  const limits = (n, changeReason) => write('scripts/engine/ratchets.json', JSON.stringify({
    threeDomAllowlist: [], coreCycles: [], rows: { largeFiles: { kind: 'count', counts: { file: n } } }, changeReason,
  }));
  const commit = () => {
    git('add', '--', 'scripts/engine/ratchets.json', 'src/example.js');
    git('commit', '--quiet', '-m', 'Fixture');
    return git('rev-parse', 'HEAD');
  };
  limits(1, 'initial');
  write('src/example.js', '');
  const base = commit();
  limits(2, ' initial ');
  write('src/example.js', 'run();\n'.repeat(301));
  git('add', '--', 'scripts/engine/ratchets.json', 'src/example.js');
  const staged = changeFailures({ root, base, candidate: git('write-tree'), indexed: true });
  assert.equal(staged.length, 2);
  const bad = commit();
  assert.equal(changeFailures({ root, candidate: bad }).length, 2);
  limits(3, 'explanation for this change');
  write('src/example.js', 'run();\n'.repeat(608));
  const explained = commit();
  write('src/example.js', '');
  const candidate = commit();
  const errors = changeFailures({ root, base, candidate });
  assert.equal(errors.length, 2);
  assert.ok(errors.every(message => message.includes(bad.slice(0, 10))));
  assert.match(errors.join('\n'), /301 net source lines/);
  assert.deepEqual(changeFailures({ root, base: bad, candidate: explained }), []);
  assert.deepEqual(changeFailures({ root, candidate }), []);
});

test('the drawing core rows count matching lines under src/render and a new one fails', () => {
  const planted = {
    'src/render/a.js': 'scene.add(x); scene.add(y);\nscene.add(z);\n// scene.add( in a comment\n',
    'src/render/b.js': 'mesh.pipelinesPending = true;\nif (mesh.pipelinesPending === true) {}\n',
    'src/ui/c.js': 'scene.add(x);\n',
  };
  assert.deepEqual(measureDrawingCore('renderSceneAdds', planted).counts, { 'src/render/a.js': 3 });
  assert.deepEqual(measureDrawingCore('renderPendingWrites', planted).counts, { 'src/render/b.js': 1 });
  const rows = JSON.parse(readFileSync(new URL('../scripts/engine/ratchets.json', import.meta.url), 'utf8')).rows;
  for (const id of Object.keys(DRAWING_CORE_PATTERNS)) assert.equal(rows[id]?.kind, 'count', `${id} is locked`);
  const result = evaluateRatchets(
    { rows: { renderSceneAdds: measureDrawingCore('renderSceneAdds', planted) } },
    { rows: { renderSceneAdds: { kind: 'count', counts: { 'src/render/a.js': 2 } } } },
  );
  assert.equal(result.ok, false);
});

test('count only flight collection entries without executing the generated module', () => {
  const row = measureFlightPrograms('throw Error(); export const collection = [{a:[1,2]},{}], effects = [1];');
  assert.deepEqual(row.counts, { 'src/render/flightPrograms.generated.js': 2 });
  assert.throws(() => measureFlightPrograms('export const collection = [...more];'));
});

test('a merge charges each incoming commit once and still checks edits made during landing', t => {
  const { dir: root, git, write } = gitFixture(t);
  const add = (name, count) => {
    write('src/' + name + '.js', 'tick();\n'.repeat(count));
    git('add', '--', 'src');
  };
  add('base', 1);
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('checkout', '-qb', 'work');
  add('first', 200);
  git('commit', '-qm', 'first');
  add('second', 220);
  git('commit', '-qm', 'second');
  const incoming = git('rev-parse', 'HEAD');
  add('oversized', 350);
  git('commit', '-qm', 'oversized');
  git('checkout', '-q', '--detach', base);
  const check = () => changeFailures({ root, base, candidate: git('write-tree'), indexed: true });
  git('merge', '--no-ff', '--no-commit', incoming);
  assert.deepEqual(check(), []);
  add('duringMerge', 301);
  assert.match(check().join('\n'), /301 net source lines/);
  git('merge', '--abort');
  git('merge', '--no-ff', '--no-commit', 'work');
  assert.match(check().join('\n'), /350 net source lines/);
});

test('a conflict charges only the resolution and any extra work, preserving the limits check', t => {
  const { dir: root, git, write } = gitFixture(t);
  const limits = 'scripts/engine/ratchets.json';
  const stage = (label, count = 0, allow = []) => {
    write('src/both.js', label + '();\n' + 'tick();\n'.repeat(count));
    write(limits, JSON.stringify({ label, rows: {}, coreCycles: [], threeDomAllowlist: allow }));
    git('add', '--', 'src', limits);
  };
  stage('original');
  git('commit', '-qm', 'original');
  git('checkout', '-qb', 'topic');
  write('src/first.js', 'first();\n'.repeat(200));
  stage('incoming');
  git('commit', '-qm', 'first');
  write('src/second.js', 'second();\n'.repeat(200));
  git('add', '--', 'src');
  git('commit', '-qm', 'second');
  git('checkout', '-q', '--detach', 'HEAD~2');
  stage('local');
  git('commit', '-qm', 'local');
  const base = git('rev-parse', 'HEAD');
  const check = () => changeFailures({ root, base, candidate: git('write-tree'), indexed: true });
  assert.throws(() => git('merge', '--no-ff', '--no-commit', 'topic'));
  stage('resolved');
  assert.deepEqual(check(), []);
  write('src/extra.js', 'extra();\n'.repeat(150));
  stage('resolved', 151);
  assert.match(check().join('\n'), /301 net source lines/);
  stage('resolved', 0, ['src/escape.js']);
  assert.match(check().join('\n'), /explain the raised limit/);
});

test('growth, new exceptions and removed limits need an explanation even when totals fall', () => {
  const limits = counts => ({ threeDomAllowlist: [], coreCycles: [], rows: { largeFiles: { kind: 'count', counts } } });
  const old = limits({ a: 8, b: 3 });
  assert.equal(needsReason(old, limits({ a: 7 })), false);
  assert.equal(needsReason(old, limits({ b: 4 })), true);
  assert.equal(needsReason(old, limits({ c: 1 })), true);
  assert.equal(needsReason(old, { ...old, rows: {} }), true);
});
