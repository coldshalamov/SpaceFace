import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPrecheck } from '../scripts/fleet/precheck.mjs';

function git(root, ...args) {
  return execFileSync('git', [
    '-c', 'user.name=Precheck Test', '-c', 'user.email=precheck@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'spaceface-precheck-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '--quiet', '--template=');
  mkdirSync(join(root, 'scripts', 'fleet'), { recursive: true });
  writeFileSync(join(root, 'scripts', 'fleet', 'gate.mjs'), [
    "import { execFileSync } from 'node:child_process';",
    "import { mkdirSync, writeFileSync } from 'node:fs';",
    "import { join } from 'node:path';",
    "const root = process.cwd();",
    "const mode = process.env.PRECHECK_FIXTURE || 'pass';",
    "const git = (...args) => execFileSync('git', ['-c', 'user.name=Precheck Test', '-c', 'user.email=precheck@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();",
    "if (mode.endsWith('-move')) git('commit', '--quiet', '--allow-empty', '-m', 'Concurrent agent commit');",
    "const commit = git('rev-parse', 'HEAD');",
    "const runId = `${commit.slice(0, 12)}-${process.pid}`;",
    "const runDir = join(root, '.devshots', 'fleet', 'gate-runs', runId);",
    "mkdirSync(runDir, { recursive: true });",
    "console.log(`GATE RUN ${runId}`);",
    "if (mode === 'export-fail' || mode === 'export-fail-move') {",
    "  console.log('FAIL export: fixture export failed (last completed: none)');",
    "  console.log('GATE FAIL');",
    "  process.exit(1);",
    "}",
    "console.log(`PASS export 0.2s ${commit}`);",
    "console.log('PASS resolve 0.1s');",
    "if (mode.startsWith('products-fail')) {",
    "  console.log('FAIL products: Generated products: stale fixture (last completed: resolve)');",
    "  console.log('GATE FAIL');",
    "  writeFileSync(join(runDir, 'products.log'), 'check-arch FAIL fixture\\n');",
    "  process.exit(1);",
    "}",
    "console.log('PASS products 0.1s');",
    "console.log(`GATE PASS ${commit} landing --until=products 0.3s`);",
    "writeFileSync(join(runDir, 'products.log'), '[generated] fixture OK\\n');",
  ].join('\n') + '\n');
  git(root, 'add', '--', 'scripts/fleet/gate.mjs');
  git(root, 'commit', '--quiet', '-m', 'Base commit');
  return { root, commit: git(root, 'rev-parse', 'HEAD') };
}

function withFixtureMode(mode, run) {
  const previous = process.env.PRECHECK_FIXTURE;
  process.env.PRECHECK_FIXTURE = mode;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.PRECHECK_FIXTURE;
    else process.env.PRECHECK_FIXTURE = previous;
  }
}

test('precheck names the checked commit and adds no mismatch line when HEAD did not move', (t) => {
  const f = fixture(t);
  const result = withFixtureMode('pass', () => runPrecheck({ root: f.root, commit: f.commit, waitMin: 0 }));
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.equal(result.commit, f.commit);
  assert.equal(result.checked, f.commit);
  assert.ok(result.lines.includes(`[precheck] PASS ${f.commit}`));
  assert.doesNotMatch(result.lines.join('\n'), /checked HEAD/);
});

test('precheck reports the newer HEAD the gate actually checked when HEAD moves during the lock wait', (t) => {
  const f = fixture(t);
  const result = withFixtureMode('pass-move', () => runPrecheck({ root: f.root, commit: f.commit, waitMin: 0 }));
  const moved = git(f.root, 'rev-parse', 'HEAD');
  assert.notEqual(moved, f.commit);
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.equal(result.commit, moved);
  assert.equal(result.checked, moved);
  assert.ok(result.lines.includes(`[precheck] PASS ${moved}`));
  assert.ok(!result.lines.includes(`[precheck] PASS ${f.commit}`));
  assert.ok(result.lines.includes(`checked HEAD ${moved}, which is newer than the requested ${f.commit}`));
});

test('precheck FAIL names the newer checked commit and still explains the products failure', (t) => {
  const f = fixture(t);
  const result = withFixtureMode('products-fail-move', () => runPrecheck({ root: f.root, commit: f.commit, waitMin: 0 }));
  const moved = git(f.root, 'rev-parse', 'HEAD');
  assert.equal(result.ok, false);
  assert.equal(result.checked, moved);
  assert.ok(result.lines.includes(`[precheck] FAIL ${moved}`));
  assert.ok(!result.lines.includes(`[precheck] FAIL ${f.commit}`));
  assert.ok(result.lines.includes(`checked HEAD ${moved}, which is newer than the requested ${f.commit}`));
  assert.match(result.lines.join('\n'), /FAIL products/);
});

test('precheck falls back to the GATE RUN prefix when export fails after HEAD moved', (t) => {
  const f = fixture(t);
  const result = withFixtureMode('export-fail-move', () => runPrecheck({ root: f.root, commit: f.commit, waitMin: 0 }));
  const moved = git(f.root, 'rev-parse', 'HEAD');
  const short = moved.slice(0, 12);
  assert.equal(result.ok, false);
  assert.equal(result.checked, short);
  assert.ok(result.lines.includes(`[precheck] FAIL ${short}`));
  assert.ok(result.lines.includes(`checked HEAD ${short}, which is newer than the requested ${f.commit}`));
  assert.match(result.lines.join('\n'), /FAIL export/);
});
