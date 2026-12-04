// FROZEN-ROOT-1: the playable check and the owner-baseline probe must be able to verify the same
// frozen show build the owner is playing, exactly as scripts/launch.mjs --web-root serves
// it. This pins the one resolver all three share — both flag spellings, refusal of a directory
// that is not a player bundle, and the served-root label a receipt quotes — and drives both check
// scripts' own argument handling without booting a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  describePlayerWebRoot,
  flagValue,
  isolatedEvidencePlayerWebRootEnv,
  LIVE_TREE_LABEL,
  playerWebRootEnv,
  resolvePlayerWebRoot,
} from '../scripts/lib/playerWebRoot.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CHECKS = {
  'check-game-playable': 'scripts/check-game-playable.mjs',
  'probe-owner-baseline': 'scripts/probe-owner-baseline.mjs',
};

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'sf-player-web-root-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'frozen'));
  writeFileSync(join(root, 'frozen', 'index.html'), '<title>SpaceFace</title>\n');
  mkdirSync(join(root, 'empty'));
  return root;
}

function run(script, args) {
  // A boot would blow this budget, which is the point: the flag paths below must answer without one.
  return spawnSync(process.execPath, [join(ROOT, script), ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 45_000,
  });
}

test('--web-root reads both spellings and never swallows the next flag', () => {
  assert.equal(flagValue(['--web-root=build/show-a64baf7a'], '--web-root'), 'build/show-a64baf7a');
  assert.equal(flagValue(['--web-root', 'build/show-a64baf7a'], '--web-root'), 'build/show-a64baf7a');
  assert.equal(flagValue(['--web-root'], '--web-root'), null);
  assert.equal(flagValue(['--web-root='], '--web-root'), null);
  assert.equal(flagValue(['--other=1'], '--web-root'), null);
});

test('the served root resolves against the repo and must contain a player bundle', (t) => {
  const root = fixture(t);
  const frozen = join(root, 'frozen');
  assert.equal(resolvePlayerWebRoot({ root, argv: ['--web-root=frozen'] }), frozen);
  assert.equal(resolvePlayerWebRoot({ root, argv: ['--web-root', 'frozen'] }), frozen);
  assert.equal(resolvePlayerWebRoot({ root, argv: ['--web-root', join(root, 'frozen')] }), frozen);
  assert.equal(resolvePlayerWebRoot({ root, argv: [] }), null);
  assert.throws(() => resolvePlayerWebRoot({ root, argv: ['--web-root=missing'] }),
    /--web-root has no player bundle \(no index\.html\): .*missing/);
  assert.throws(() => resolvePlayerWebRoot({ root, argv: ['--web-root=empty'] }),
    /--web-root has no player bundle \(no index\.html\): .*empty/);
});

test('a summary names the served directory, or the live tree when nothing was overridden', (t) => {
  const root = fixture(t);
  assert.equal(describePlayerWebRoot(null, root), LIVE_TREE_LABEL);
  assert.equal(describePlayerWebRoot(join(root, 'frozen'), root), 'frozen');
  assert.equal(describePlayerWebRoot(root, root), root);
});

test('the serving env pins the choice and isolated evidence carries its own opt-in', (t) => {
  const root = fixture(t);
  const frozen = join(root, 'frozen');
  // An empty value is the servers' own spelling of "no override"; it also overrides a stray
  // SPACEFACE_WEB_ROOT inherited from the calling shell, so the summary cannot lie.
  assert.deepEqual(playerWebRootEnv(null), { SPACEFACE_WEB_ROOT: '' });
  assert.deepEqual(playerWebRootEnv(frozen), { SPACEFACE_WEB_ROOT: frozen });
  assert.deepEqual(isolatedEvidencePlayerWebRootEnv(null), {
    SPACEFACE_WEB_ROOT: '',
    SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT: '',
  });
  assert.deepEqual(isolatedEvidencePlayerWebRootEnv(frozen), {
    SPACEFACE_WEB_ROOT: frozen,
    SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT: '1',
  });
});

test('both checks default to the live tree and name it without booting', () => {
  for (const [name, script] of Object.entries(CHECKS)) {
    const result = run(script, ['--print-web-root']);
    assert.equal(result.status, 0, `${name}: ${result.stderr || result.stdout}`);
    assert.match(result.stdout, /^webRoot: live tree$/m, `${name} must report the live tree`);
    assert.doesNotMatch(result.stdout, /^webRootDir:/m, `${name} must not report a directory it is not serving`);
  }
});

test('owner baseline help exits before resolving the root or creating evidence', (t) => {
  const root = fixture(t);
  const out = join(root, 'unused-evidence');
  for (const help of ['--help', '-h']) {
    const result = run(CHECKS['probe-owner-baseline'], [
      `--web-root=${join(root, 'missing')}`, `--out=${out}`, help,
    ]);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^Usage: node scripts\/probe-owner-baseline\.mjs/);
    assert.match(result.stdout, /--print-web-root/);
    assert.equal(existsSync(out), false);
  }
});

test('both checks resolve --web-root to the frozen directory they would serve', (t) => {
  const frozen = join(fixture(t), 'frozen');
  const label = relative(ROOT, frozen).replace(/\\/g, '/');
  for (const [name, script] of Object.entries(CHECKS)) {
    const result = run(script, [`--web-root=${frozen}`, '--print-web-root']);
    assert.equal(result.status, 0, `${name}: ${result.stderr || result.stdout}`);
    assert.match(result.stdout, /^webRoot: /m, `${name} must name the served root`);
    assert.equal(result.stdout.includes(`webRoot: ${label}`), true,
      `${name} must label the repo-relative directory: ${result.stdout}`);
    assert.equal(result.stdout.includes(`webRootDir: ${frozen}`), true,
      `${name} must print the absolute directory it serves: ${result.stdout}`);
  }
});

test('both checks refuse a missing bundle before booting or taking the game lock', (t) => {
  const root = fixture(t);
  for (const [name, script] of Object.entries(CHECKS)) {
    for (const bad of ['missing', 'empty']) {
      const dir = join(root, bad);
      const result = run(script, [`--web-root=${dir}`]);
      assert.equal(result.status, 2, `${name} must exit 2 for ${bad}: ${result.stderr || result.stdout}`);
      assert.match(result.stderr, /--web-root has no player bundle \(no index\.html\)/,
        `${name} must say why ${bad} is not serveable`);
      assert.equal(result.stderr.includes(dir), true, `${name} must name the directory it refused`);
    }
  }
});

test('the player launcher refuses the same missing bundle through the same resolver', (t) => {
  const dir = join(fixture(t), 'missing');
  const result = run('scripts/launch.mjs', ['--build=player', '--shell=browser', `--web-root=${dir}`]);
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /--web-root has no player bundle \(no index\.html\)/);
  assert.equal(result.stderr.includes(dir), true);
});
