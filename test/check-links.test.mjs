// scripts/fleet/check-links.mjs reads a commit, not the shared folder: another agent's unsaved half of a
// job must neither hide a broken landing nor blame a sound one. Runs in a throwaway repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { brokenLinks } from '../scripts/fleet/check-links.mjs';

function repo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'spaceface links test '));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
  const write = (path, text) => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), text); };
  git('init', '--quiet');
  return { cwd, write, git, commit: (msg) => { git('add', '-A'); git('commit', '--quiet', '-m', msg); return git('rev-parse', 'HEAD').trim(); } };
}

test('a stale startup list still requests a moved file after all imports have been fixed', async t => {
  const r = repo(t);
  r.write('src/main.js', "import './core/rule.js';");
  r.write('src/core/rule.js', 'export const value = 1;');
  const list = names => r.write('src/ui/gameGraphModules.js',
    'export const GAME_GRAPH_MODULES = Object.freeze([\n' + names.map(n => '  "' + n + '",\n').join('') + ']);\n');
  list(['rule.js', '../core/rule.js']);
  const stale = r.commit('moved the rule');
  list(['../core/rule.js']);
  assert.match((await brokenLinks({ cwd: r.cwd, rev: stale })).join(' '), /prefetch target src\/ui\/rule\.js is missing/);
  assert.deepEqual(await brokenLinks({ cwd: r.cwd, folder: true }), []);
});

test('a file missing from the dirty list cannot leak another builder’s import into a committed graph', async t => {
  const r = repo(t);
  r.write('src/main.js', "import { turn } from './flight.js'; turn();");
  r.write('src/flight.js', 'export function turn() {}');
  const rev = r.commit('playable');
  // Reproduce the view when a builder saves between git diff and the linker reading the module.
  r.git('update-index', '--assume-unchanged', 'src/flight.js');
  r.write('src/flight.js', "import './unfinished.js'; export function turn() {}");
  assert.equal(r.git('diff', '--name-only', rev), '');
  assert.match((await brokenLinks({ cwd: r.cwd, folder: true })).join(' '), /unfinished\.js/);
  assert.deepEqual(await brokenLinks({ cwd: r.cwd, rev }), []);
});

test('a landing that calls a helper it left behind is named; the unsaved helper does not hide it', async (t) => {
  const r = repo(t);
  r.write('src/main.js', "import * as THREE from 'three';\nimport { blow } from './hit.js';\nblow(THREE);\n");
  r.write('src/hit.js', 'export const blow = () => {};\n');
  const sound = r.commit('sound');
  r.write('src/main.js', "import { blow, strength } from './hit.js';\nblow(strength);\n");
  const half = r.commit('a helper left behind');
  r.write('src/hit.js', 'export const blow = () => {};\nexport const strength = 1;\n');
  assert.deepEqual(await brokenLinks({ cwd: r.cwd, rev: sound }), [], 'the older commit links, whatever the folder holds');
  assert.match((await brokenLinks({ cwd: r.cwd, rev: half })).join('\n'), /src\/main\.js:1 .*"src\/hit\.js".*"strength"/);
  assert.deepEqual(await brokenLinks({ cwd: r.cwd, folder: true }), [], 'the folder itself has both halves');

  r.commit('the helper');
  r.write('src/main.js', "import { blow } from './hit.js';\nimport './gone.js';\nblow();\n");
  const fileless = r.commit('a file left behind');
  r.write('src/gone.js', '');
  assert.match((await brokenLinks({ cwd: r.cwd, rev: fileless })).join('\n'), /src\/main\.js:2 .*\.\/gone\.js is not there/);
});

test('names passed on through another module are found, and a missing one is still named', async (t) => {
  const r = repo(t);
  r.write('src/main.js', "import { own, kept, direct, all } from './door.js';\nconst late = () => import('./late.js');\n");
  r.write('src/door.js', "import { kept } from './a.js';\nexport { kept };\nexport { direct } from './a.js';\nexport * from './b.js';\nexport const own = 1;\n");
  r.write('src/a.js', 'export const kept = 1, direct = 2;\n');
  r.write('src/b.js', 'export function all() {}\n');
  r.write('src/late.js', "import { lost } from './b.js';\n");
  const rev = r.commit('through a door');
  const broken = await brokenLinks({ cwd: r.cwd, rev });
  assert.equal(broken.length, 1, broken.join('\n'));
  assert.match(broken[0], /src\/late\.js:1 .*"lost"/);
});
