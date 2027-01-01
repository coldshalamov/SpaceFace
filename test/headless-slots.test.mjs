// Headless runs (replays, the sim check, node --test) share slots instead of the one-game lock
// (lead 2026-12-07: one builder waited 3.6 h in the game queue to check one change).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import project from '../package.json' with { type: 'json' };
import { join } from 'node:path';
import { catalogueCommitLimitMiB, isHeadlessCommand, isQuickSimPackage, sourceProbeLimitMiB, takeHeadlessSlot } from '../scripts/lib/headlessSlots.mjs';

test('only the stock quick simulation can take the packaged simulation slot', () => {
  const { scripts } = project;
  const name = 'check:sim:quick';
  const cmd = ['npm', 'run', '-s', name];
  assert.equal(isQuickSimPackage(cmd, scripts), true);
  assert.equal(isQuickSimPackage(['npm.cmd', 'run', name], scripts), true);
  assert.equal(isQuickSimPackage(['npm', 'run', '--silent', name], scripts), true);
  for (const other of [
    ['npm', 'run', 'check:sim'], ['npm', 'run', 'check:playable'],
    ['npm', 'run', '--workspace=other', name], [...cmd, '--', '--render'],
    ['node', 'run', name], ['npm', 'run', 'launch', '--', name],
  ]) assert.equal(isQuickSimPackage(other, scripts), false);
  for (const key of [name, 'pre' + name, 'post' + name]) {
    assert.equal(isQuickSimPackage(cmd, { ...scripts, [key]: 'node scripts/check-game-playable.mjs' }), false);
  }
  assert.equal(isQuickSimPackage(cmd, null), false);
});

test('a source probe stays exclusive without reserving a battle', () => {
  const probe = [process.execPath, '--input-type=module', '-e', 'const m=await import("./src/save/saveSystem.js"); console.log(Object.keys(m))'];
  assert.equal(sourceProbeLimitMiB(probe), 2048);
  assert.equal(isHeadlessCommand(probe), false);
  for (const source of ['await import("playwright")', 'await import("./src/ui/browser.js")',
    probe[3] + '; await import("node:child_process")']) {
    assert.equal(sourceProbeLimitMiB(probe.with(3, source)), 0);
  }
});

test('a localization write keeps the exclusive lock without waiting for battle memory', () => {
  for (const cmd of [
    ['npm', 'run', 'generate', '--', '--only=localization'],
    ['npm.cmd', 'run', 'generate', '--', '--only=localization'],
    [process.execPath, 'scripts/fresh.mjs', '--write', '--only=localization'],
  ]) {
    assert.equal(catalogueCommitLimitMiB(cmd), 3072);
    assert.equal(isHeadlessCommand(cmd), false);
    assert.equal(catalogueCommitLimitMiB(cmd.slice(0, -1)), 0);
    assert.equal(catalogueCommitLimitMiB([...cmd, '--head']), 0);
    assert.equal(catalogueCommitLimitMiB(cmd.with(-1, '--only=localization,archetypes')), 0);
  }
  assert.equal(catalogueCommitLimitMiB(['node', 'game.mjs', '--write', '--only=localization']), 0);
});

test('replays, the sim checks, ui-bench stills and the test runner are headless; boots, game browsers and plain scripts are not', () => {
  const yes = [
    ['node', 'scripts/fresh.mjs', '--check'],
    ['node', 'scripts/test-kit/own-tree.mjs', '--own=src/a.js', '--', 'node', 'scripts/engine/check-arch.mjs'],
    ['node', 'scripts/engine/behaviour-lock.mjs', 'check', '--jobs=2'],
    ['node', 'scripts/engine/behaviour-lock.mjs', 'record', '--jobs=2', '--dir=.devshots/lock/x'],
    ['node', '--test', 'test/a.test.mjs'],
    ['node', '--import', './scripts/test-kit/register.mjs', '--test', 'test/a.test.mjs'],
    ['npm', 'run', '-s', 'check:sim'],
    ['npm', 'run', 'check:sim'],
    ['npm', 'run', '-s', 'check:sim:quick'],
    ['node', 'scripts/ui-bench.mjs', '--shot=pause'],
    ['node', 'scripts/check-47a-tactics.mjs', '--case', 'covert_courier', '--reload'],
    ['node', 'scripts/test-kit/own-tree.mjs', '--own=src/ui/a.js', '--', 'node', 'scripts/ui-bench.mjs', '--shot=title'],
    ['node', 'scripts/test-kit/own-tree.mjs', '--own=src/a.js', '--', 'node', 'scripts/engine/behaviour-lock.mjs', 'check'],
    ['node', 'scripts/test-kit/own-tree.mjs', '--own=', '--', 'node', '--import', './scripts/test-kit/register.mjs', '--test', 't.mjs'],
    ['node', 'scripts\\engine\\behaviour-lock.mjs', 'check'],
  ];
  const no = [
    ['node', 'scripts/fresh.mjs', '--head', '--write'],
    ['node', 'scripts/engine/check-arch.mjs', '--record'],
    ['node', 'scripts/check-47a-tactics-browser.mjs'],
    ['node', 'scripts/check-game-playable.mjs'],
    ['npm', 'run', 'check:playable'],
    ['npm', 'run', 'gate:show'],
    ['node', 'scripts/ui-contrast.mjs', '--shot=pause'],
    ['node', 'scripts/capture-opening.mjs', '--test'],
    ['node', '--import', './x.mjs', 'scripts/probe.mjs', '--test'],
    ['node', 'scripts/test-kit/own-tree.mjs', '--own=src/a.js', '--', 'node', 'scripts/check-game-playable.mjs'],
    [],
  ];
  for (const cmd of yes) assert.equal(isHeadlessCommand(cmd), true, `headless: ${cmd.join(' ')}`);
  for (const cmd of no) assert.equal(isHeadlessCommand(cmd), false, `needs the game lock: ${cmd.join(' ')}`);
});

test('when every slot is held (two here), the next run waits until one is released', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'headless-slots-'));
  try {
    const a = await takeHeadlessSlot(dir, 'a', { slots: 2, pollMs: 20 });
    const b = await takeHeadlessSlot(dir, 'b', { slots: 2, pollMs: 20 });
    assert.ok(a && b && a.path !== b.path, 'the first two runs get different slots');
    const timedOut = await takeHeadlessSlot(dir, 'c', { slots: 2, pollMs: 20, waitMaxMs: 150, note: () => {} });
    assert.equal(timedOut, null, 'a third run cannot take a held slot');
    const waiting = takeHeadlessSlot(dir, 'd', { slots: 2, pollMs: 20, note: () => {} });
    a.release();
    const d = await waiting;
    assert.equal(d.path, a.path, 'the released slot goes to the waiter');
    b.release(); d.release();
    assert.deepEqual(readdirSync(dir), [], 'released slots leave no files behind');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a new arrival cannot take the only vacancy before an older waiter polls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'headless-slots-'));
  const waits = [];
  const take = label => takeHeadlessSlot(dir, label, {
    slots: 1, pollMs: 10, waitMaxMs: 5000, note: () => waits.push(label),
  });
  try {
    const first = await take('first');
    const older = take('older');
    first.release();
    // No timer has fired yet. A newcomer gets a synchronous look at the free slot.
    const newer = take('newer');
    assert.deepEqual(waits, ['older', 'newer']);
    const a = await older;
    assert.equal(a.path, first.path);
    a.release();
    const b = await newer;
    b.release();
    assert.deepEqual(readdirSync(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('two vacancies admit a second job without waiting for the first poll', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'headless-slots-'));
  const opts = { slots: 2, pollMs: 10, waitMaxMs: 5000, note() {} };
  try {
    const a = await takeHeadlessSlot(dir, 'a', opts);
    const b = await takeHeadlessSlot(dir, 'b', opts);
    const older = takeHeadlessSlot(dir, 'older', opts);
    a.release(); b.release();
    const newer = await takeHeadlessSlot(dir, 'newer', { ...opts, note: () => assert.fail('spare slot idle') });
    const first = await older;
    assert.notEqual(first.path, newer.path);
    first.release(); newer.release();
    assert.deepEqual(readdirSync(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('dead, unresponsive and abandoned partial tickets cannot strand a vacancy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'headless-slots-'));
  try {
    const old = (Date.now() - 10 * 60_000) / 1000;
    writeFileSync(join(dir, 'wait-8.json'), JSON.stringify({ pid: 2 ** 31 - 2 }));
    writeFileSync(join(dir, 'wait-9.json'), JSON.stringify({ pid: process.pid }));
    writeFileSync(join(dir, 'wait-10.json'), '{');
    for (const n of [9, 10]) utimesSync(join(dir, `wait-${n}.json`), old, old);
    const slot = await takeHeadlessSlot(dir, 'next', { slots: 1, note: () => assert.fail('dead waiter') });
    slot.release();
    assert.deepEqual(readdirSync(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a slot whose holder died or stopped beating is free', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'headless-slots-'));
  try {
    writeFileSync(join(dir, 'slot-0.json'), JSON.stringify({ pid: 2 ** 31 - 2, at: Date.now(), label: 'dead' }));
    writeFileSync(join(dir, 'slot-1.json'), JSON.stringify({ pid: process.pid, at: Date.now(), label: 'hung' }));
    const old = (Date.now() - 10 * 60_000) / 1000;
    utimesSync(join(dir, 'slot-1.json'), old, old);
    const x = await takeHeadlessSlot(dir, 'x', { pollMs: 20, waitMaxMs: 500, note: () => {} });
    const y = await takeHeadlessSlot(dir, 'y', { pollMs: 20, waitMaxMs: 500, note: () => {} });
    assert.ok(x && y, 'both the dead holder and the silent holder lose their slots');
    x.release(); y.release();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
