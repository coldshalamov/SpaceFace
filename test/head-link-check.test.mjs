import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('../scripts/fleet/head-link-check.mjs', import.meta.url));

function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
}

function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function commit(dir, msg, paths) {
  git(dir, ['add', '--', ...paths]);
  git(dir, ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', msg]);
}

function repo(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'head-link-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ['init', '-q']);
  writeFiles(dir, files);
  commit(dir, 'fixture', Object.keys(files));
  return dir;
}

function runCheck(dir, rev) {
  return spawnSync(process.execPath, [checker, ...(rev ? [rev] : [])], { cwd: dir, encoding: 'utf8' });
}

test('clean closure passes and ignores unrelated scripts', (t) => {
  const dir = repo(t, {
    'src/entry.js': `import { direct, viaReexport, viaStar } from '../outside/bridge.mjs';
import { local } from './local.js';
import data from '../data/meta.json' with { type: 'json' };
import('./dyn-ok.js').then((m) => m.notAnExport);
import('../outside/dyn-only.mjs');
const name = 'chunk';
const specVar = './dynamic.js';
const part = 'joined';
import(\`./chunks/\${name}.js\`);
import(specVar);
import('./' + part);
import('bare-pkg');
console.log(direct, viaReexport, viaStar, local, data);
`,
    'src/local.js': `export const local = 1;
// café — 漢字 — 𝄞
`,
    'src/dyn-ok.js': `export const onlyReal = 1;
`,
    'outside/bridge.mjs': `export const direct = 1;
export { viaReexport } from './leaf.js';
export * from './star.mjs';
`,
    'outside/leaf.js': `export const viaReexport = 1;
const label = 'αβγ — 𝄞';
console.log(label);
`,
    'outside/star.mjs': `export const viaStar = 1;
`,
    'outside/dyn-only.mjs': `import { brokenInDynOnly } from './nowhere.js';
console.log(brokenInDynOnly);
`,
    'data/meta.json': '{"ok":true}\n',
    'scripts/unrelated.mjs': `import { ghost } from './does-not-exist.js';
console.log(ghost);
`,
  });
  const r = runCheck(dir);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.equal(r.stdout.trim(), 'head-link-check HEAD: 6 files link');
});

test('src module importing a missing name from outside src fails', (t) => {
  const dir = repo(t, {
    'src/entry.js': `import { ok, missingFromOutside } from '../outside/lib.mjs';
console.log(ok, missingFromOutside);
`,
    'outside/lib.mjs': `export const ok = 1;
`,
  });
  const r = runCheck(dir);
  assert.equal(r.status, 1, r.stderr || r.stdout);
  assert.ok(r.stdout.includes('head-link-check HEAD: 1 broken link(s)'), r.stdout);
  assert.ok(r.stdout.includes('src/entry.js: outside/lib.mjs has no export "missingFromOutside"'), r.stdout);
});

test('transitive outside-src closure module checks missing imports and re-exports', (t) => {
  const dir = repo(t, {
    'src/entry.js': `import { helper } from '../outside/mid.mjs';
console.log(helper);
`,
    'outside/mid.mjs': `import { goneName } from './leaf.js';
export { alsoGone } from './leaf.js';
export const helper = 1;
console.log(goneName);
`,
    'outside/leaf.js': `export const present = 1;
`,
  });
  const r = runCheck(dir);
  assert.equal(r.status, 1, r.stderr || r.stdout);
  assert.ok(r.stdout.includes('head-link-check HEAD: 2 broken link(s)'), r.stdout);
  assert.ok(r.stdout.includes('outside/mid.mjs: outside/leaf.js has no export "goneName"'), r.stdout);
  assert.ok(r.stdout.includes('outside/mid.mjs: re-exports "alsoGone" that outside/leaf.js does not export'), r.stdout);
});

test('missing plain-string dynamic imports fail inside src and closure modules', (t) => {
  const dir = repo(t, {
    'src/entry.js': `import { run } from '../outside/helper.mjs';
import('./gone.js');
console.log(run);
`,
    'outside/helper.mjs': `export const run = 1;
import('./missing-dyn.js');
`,
  });
  const r = runCheck(dir);
  assert.equal(r.status, 1, r.stderr || r.stdout);
  assert.ok(r.stdout.includes('head-link-check HEAD: 2 broken link(s)'), r.stdout);
  assert.ok(r.stdout.includes('src/entry.js: missing module ./gone.js'), r.stdout);
  assert.ok(r.stdout.includes('outside/helper.mjs: missing module ./missing-dyn.js'), r.stdout);
});

test('explicit rev checks the committed tree and ignores working-tree edits', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'head-link-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ['init', '-q']);
  const cleanEntry = `import { ok } from '../outside/lib.mjs';
console.log(ok);
`;
  writeFiles(dir, {
    'src/entry.js': cleanEntry,
    'outside/lib.mjs': `export const ok = 1;
`,
  });
  commit(dir, 'clean', ['src/entry.js', 'outside/lib.mjs']);
  writeFiles(dir, {
    'src/entry.js': `${cleanEntry}import('./gone.js');
`,
  });
  commit(dir, 'broken', ['src/entry.js']);
  writeFiles(dir, { 'src/entry.js': cleanEntry });

  const head = runCheck(dir);
  assert.equal(head.status, 1, head.stderr || head.stdout);
  assert.ok(head.stdout.includes('src/entry.js: missing module ./gone.js'), head.stdout);

  const prior = runCheck(dir, 'HEAD~1');
  assert.equal(prior.status, 0, prior.stderr || prior.stdout);
  assert.equal(prior.stdout.trim(), 'head-link-check HEAD~1: 2 files link');
});
