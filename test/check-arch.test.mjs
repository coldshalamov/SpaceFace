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

test('a comment mentioning Math.random passes', () => {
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
  const result = evaluateRatchets(
    { threeDomHits: {}, rawClockPerFile: {} },
    { threeDomAllowlist: [], rawClockPerFile: {}, largeFiles: [], coreCycles: [] },
  );
  assert.equal(result.ok, true);
});

test('a ratchet number that rises fails', () => {
  const result = evaluateRatchets(
    {
      threeDomHits: {},
      rawClockPerFile: { 'src/core/a.js': 4 },
      rawClockHits: { 'src/core/a.js': [{ line: 3, pattern: 'Math.random' }] },
    },
    { threeDomAllowlist: [], rawClockPerFile: { 'src/core/a.js': 2 }, largeFiles: [], coreCycles: [] },
  );
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes('src/core/a.js')));
  assert.ok(result.failures.some((f) => f.includes('src/core/a.js:3')));
});

test('a number that falls passes and reports the new value', () => {
  const result = evaluateRatchets(
    { threeDomHits: {}, rawClockPerFile: { 'src/core/a.js': 3 } },
    { threeDomAllowlist: [], rawClockPerFile: { 'src/core/a.js': 5 }, largeFiles: [], coreCycles: [] },
  );
  assert.equal(result.ok, true);
  const text = result.suggestions.join('\n');
  assert.ok(text.includes('src/core/a.js'));
  assert.ok(text.includes('3'));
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
  copyFileSync(new URL('../scripts/engine/check-arch.mjs', import.meta.url),
    join(dir, 'scripts', 'engine', 'check-arch.mjs'));
  copyFileSync(new URL('../scripts/lib/landingDeletes.mjs', import.meta.url),
    join(dir, 'scripts', 'lib', 'landingDeletes.mjs'));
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

test('testsReadingSource counts committed test blobs, never uncommitted working-tree edits', (t) => {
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
