// A replay re-record can no longer silently erase a boss fight [fh2:x-replay-floors].
//
// Every replay in design/program/engine/replays/manifest.json promises events (`mustHappen`: event ->
// minimum count). behaviour-lock's per-replay judge fails `check` and refuses to write on `record` when a
// run falls short. These tests feed that judge real behaviour-lock result documents, never hand-set
// counts: the Iron Maw golden that e1d5427edb8 recorded (the fight had lost its encounter phase and its
// reinforcement call) and the same golden from just before that re-record, when it still had both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeGaps, floorGaps, judgeReplay } from '../scripts/engine/behaviour-lock.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPLAYS = join(ROOT, 'design', 'program', 'engine', 'replays');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const manifest = readJson(join(REPLAYS, 'manifest.json'));

// An expected file holds its run's result fields plus the spec it was recorded under.
const runOf = (doc) => {
  const { spec, reload, reloadRun, ...run } = doc;
  return run;
};
const BOSS_FLOORS = { 'ai:encounterPhase': 1, 'ai:reinforcementScheduled': 1 };
const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bl-floors-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// The Iron Maw golden as e1d5427edb8 recorded it (no encounter phase, no reinforcement call) and as it was
// one commit earlier (both). Read from history, so later re-records of the shared file never change them.
const shown = new Map();
function ironMawAt(rev) {
  if (!shown.has(rev)) {
    const r = spawnSync('git', ['show', `${rev}:design/program/engine/replays/boss-iron_maw.expected.json`],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    shown.set(rev, r.status === 0 ? r.stdout : null);
  }
  return shown.get(rev);
}
const docAt = (rev) => { const text = ironMawAt(rev); return text ? JSON.parse(text) : null; };
const ERASED = 'e1d5427edb8';
const BEFORE = 'e1d5427edb8^';
const needHistory = (t) => {
  if (ironMawAt(ERASED) && ironMawAt(BEFORE)) return true;
  t.skip('e1d5427edb8 is not in this clone');
  return false;
};
const specOf = (doc) => ({ ...doc.spec, mustHappen: BOSS_FLOORS });

test('check fails a boss replay whose promised phase vanished, even though every digest still matches its file', (t) => {
  if (!needHistory(t)) return;
  const dir = scratch(t);
  writeFileSync(join(dir, 'boss-iron_maw.expected.json'), ironMawAt(ERASED));
  const erased = docAt(ERASED);
  const run = runOf(erased);

  const plain = judgeReplay('check', { ...erased.spec, mustHappen: {} }, run, null, null, { dir });
  assert.equal(plain.ok, true, `without floors the run matches its own file: ${plain.line}`);

  const verdict = judgeReplay('check', specOf(erased), run, null, null, { dir });
  assert.equal(verdict.ok, false, verdict.line);
  assert.match(verdict.line, /^FAIL boss-iron_maw /);
  assert.match(verdict.line, /ai:encounterPhase 0 < 1/);
  assert.match(verdict.line, /ai:reinforcementScheduled 0 < 1/);
});

test('record refuses to write a re-record that would erase a promised event, and the old file stays byte-for-byte', (t) => {
  if (!needHistory(t)) return;
  const dir = scratch(t);
  const file = join(dir, 'boss-iron_maw.expected.json');
  const kept = ironMawAt(BEFORE);
  writeFileSync(file, kept);
  const erased = docAt(ERASED);

  const verdict = judgeReplay('record', specOf(erased), runOf(erased), null, null, { dir });
  assert.equal(verdict.ok, false, verdict.line);
  assert.match(verdict.line, /^FAIL boss-iron_maw +NOT RECORDED/);
  assert.match(verdict.line, /ai:encounterPhase 0 < 1/);
  assert.equal(readFileSync(file, 'utf8'), kept, 'the golden on disk was not touched');

  const fresh = scratch(t);
  judgeReplay('record', specOf(erased), runOf(erased), null, null, { dir: fresh });
  assert.equal(existsSync(join(fresh, 'boss-iron_maw.expected.json')), false, 'no file appears for a refused record');
});

test('the Iron Maw fight that still phased and called its screen records and checks clean under the same floors', (t) => {
  if (!needHistory(t)) return;
  const before = docAt(BEFORE);
  const spec = specOf(before);
  assert.deepEqual(floorGaps(spec, before.eventsByName), []);
  const dir = scratch(t);
  const rec = judgeReplay('record', spec, runOf(before), null, null, { dir });
  assert.equal(rec.ok, true, rec.line);
  const written = readJson(join(dir, 'boss-iron_maw.expected.json'));
  assert.equal(written.eventsByName['ai:encounterPhase'], 1);
  assert.deepEqual(written.spec.mustHappen, BOSS_FLOORS, 'the recorded file notes the floors it was judged under');
  const chk = judgeReplay('check', spec, runOf(before), null, null, { dir });
  assert.equal(chk.ok, true, chk.line);
});

test('every replay promises its events in the manifest, through one floor system', () => {
  for (const spec of manifest.replays) {
    assert.equal('require' in spec, false, `${spec.id}: the old require list moved into mustHappen`);
    const floors = Object.entries(spec.mustHappen || {});
    assert.ok(floors.length > 0, `${spec.id} promises no event`);
    for (const [event, min] of floors) {
      assert.ok(Number.isInteger(min) && min >= 1, `${spec.id} ${event} floor ${min} is not a positive count`);
    }
  }
  for (const spec of manifest.replays.filter((s) => s.id.startsWith('boss-'))) {
    for (const event of ['swarm:announce', 'swarm:bossHp', 'run:waveMaterialized', 'combat:damage']) {
      assert.ok(spec.mustHappen[event] >= 1, `${spec.id} must promise ${event}`);
    }
  }
});

test('each recorded golden at its manifest length meets the floors the manifest promises', () => {
  const stale = [];
  for (const spec of manifest.replays) {
    const golden = readJson(join(REPLAYS, `${spec.id}.expected.json`));
    if (golden.spec.ticks !== spec.ticks) { stale.push(spec.id); continue; } // awaiting a re-record at the new length
    const gaps = floorGaps(spec, golden.eventsByName);
    assert.deepEqual(gaps, [], `${spec.id}: ${describeGaps(gaps)}`);
  }
  assert.ok(stale.length < manifest.replays.length, 'at least the unchanged replays are judged');
});
