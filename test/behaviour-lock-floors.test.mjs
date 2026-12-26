// A replay re-record can no longer silently erase a boss fight, a reload can no longer continue wrongly
// the same way twice, and a run can no longer pass without proving what it promises [fh2:x-replay-floors]
// [FND:W1-replay-floors].
//
// Every replay in design/program/engine/replays/manifest.json promises events (`mustHappen`: event ->
// minimum count), an order for some of them (`mustHappenInOrder`) and, for a reload, what the player
// holds across it (`custody`). behaviour-lock's per-replay judge fails `check` and refuses to write on
// `record` when a run falls short. Reload windows are compared with the uninterrupted child.
// These tests feed that judge real behaviour-lock
// result documents, never hand-set counts: the Iron Maw golden that e1d5427edb8 recorded (the fight had
// lost its encounter phase and its reinforcement call), the same golden from just before that
// re-record, when it still had both, and the committed reload runs, event ticks and holds that the
// replay children recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VOLATILE_FIELDS, beginReloadWindow, custodyGaps, custodySnapshot, describeGaps, describeOrderGaps, diffContinuation, floorGaps,
  judgeReplay, orderGaps, runChildProcess, selectReplays, sfSim47aArgs, sfSim47aResultFromSpawn,
} from '../scripts/engine/behaviour-lock.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPLAYS = join(ROOT, 'design', 'program', 'engine', 'replays');
const SCRIPT = join(ROOT, 'scripts', 'engine', 'behaviour-lock.mjs');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const manifest = readJson(join(REPLAYS, 'manifest.json'));
const goldenOf = (id) => readJson(join(REPLAYS, `${id}.expected.json`));
const clone = (v) => JSON.parse(JSON.stringify(v));

// An expected file holds its run's result fields plus the spec it was recorded under.
const runOf = (doc) => {
  const { spec, reload, reloadRun, continuation, ...run } = doc;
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

test('every replay promises its events in the manifest, through one floor system, and every boss proves an outcome', () => {
  for (const spec of manifest.replays) {
    assert.equal('require' in spec, false, `${spec.id}: the old require list moved into mustHappen`);
    const floors = Object.entries(spec.mustHappen || {});
    assert.ok(floors.length > 0, `${spec.id} promises no event`);
    for (const [event, min] of floors) {
      assert.ok(Number.isInteger(min) && min >= 1, `${spec.id} ${event} floor ${min} is not a positive count`);
    }
    for (const [field, known] of [['mustHappenInOrder', null], ['custody', ['tow', 'cargo', 'drillCharge']]]) {
      if (spec[field] == null) continue;
      assert.ok(Array.isArray(spec[field]) && spec[field].length > 0, `${spec.id} ${field} must be a non-empty list`);
      for (const name of spec[field]) assert.ok(typeof name === 'string' && (!known || known.includes(name)),
        `${spec.id} ${field} names "${name}", which is not one of ${known ? known.join(', ') : 'the event names'}`);
    }
    if (spec.custody) {
      assert.ok(Number.isInteger(spec.reloadAt), `${spec.id} promises custody but has no reloadAt`);
      assert.equal(spec.kind, undefined, `${spec.id}: an external replay cannot be asked for custody, its state is not observable here`);
    }
  }
  for (const spec of manifest.replays.filter((s) => s.id.startsWith('boss-'))) {
    for (const event of ['swarm:announce', 'swarm:bossHp', 'run:waveMaterialized', 'combat:damage']) {
      assert.ok(spec.mustHappen[event] >= 1, `${spec.id} must promise ${event}`);
    }
    // An announcement, a health bar, a wave and some damage are not an outcome: the fight must phase or fall.
    assert.ok(spec.mustHappen['ai:encounterPhase'] >= 1 || spec.mustHappen['swarm:bossDown'] >= 1,
      `${spec.id} proves no outcome: promise ai:encounterPhase or swarm:bossDown`);
  }
  assert.deepEqual(manifest.replays.find((s) => s.id === 'swarm-restart').mustHappenInOrder,
    ['player:death', 'run:ended', 'run:resultsReady', 'game:newGame', 'run:started', 'run:waveStarted', 'run:waveMaterialized'],
    'Swarm Again is proven in order: death, run over, results, new game, a run, round 1');
});

// What the swarm-restart child recorded (2026-12-14): each promised-ordered event as [loopTick, index in
// the locked event log]. The reboot emits its whole sequence in loop step 400, so order lives in the index.
const RESTART_EVENT_TICKS = {
  'run:waveMaterialized': [[231, 312], [232, 378], [401, 1985], [631, 2305], [632, 2351], [633, 2364]],
  'player:death': [[301, 879]],
  'run:ended': [[301, 881]],
  'run:resultsReady': [[337, 918]],
  'game:newGame': [[401, 1277]],
  'run:started': [[401, 1603]],
  'run:waveStarted': [[401, 1978]],
};

test('the restart proves its steps in order: death, run over, results, new game, then round 1 comes back after the reboot', (t) => {
  const spec = manifest.replays.find((s) => s.id === 'swarm-restart');
  assert.deepEqual(orderGaps(spec, RESTART_EVENT_TICKS), []);
  const run = { ...runOf(goldenOf('swarm-restart')), eventTicks: RESTART_EVENT_TICKS };
  const dir = scratch(t);
  const rec = judgeReplay('record', spec, run, null, null, { dir });
  assert.equal(rec.ok, true, rec.line);
  assert.match(rec.line, /^REC {2}swarm-restart /);
  const chk = judgeReplay('check', spec, run, null, null, { dir });
  assert.equal(chk.ok, true, chk.line);

  // Every count still holds and the digests still match; only the order is wrong: the New Game route
  // never ran, so nothing after the results screen is proven to follow from it.
  const noNewGame = { ...RESTART_EVENT_TICKS };
  delete noNewGame['game:newGame'];
  assert.equal(describeOrderGaps(orderGaps(spec, noNewGame)), 'game:newGame never after tick 337');
  const stuck = { ...run, eventTicks: noNewGame };
  const failed = judgeReplay('check', spec, stuck, null, null, { dir });
  assert.equal(failed.ok, false, failed.line);
  assert.match(failed.line, /^FAIL swarm-restart {2}matches its recorded file but promised events are out of order: {2}out of order: game:newGame never after tick 337/);

  // The wave events all fired before the death: round 1 never came back after the New Game.
  const neverCameBack = { ...run, eventTicks: { ...RESTART_EVENT_TICKS, 'run:waveMaterialized': RESTART_EVENT_TICKS['run:waveMaterialized'].slice(0, 2) } };
  assert.equal(describeOrderGaps(orderGaps(spec, neverCameBack.eventTicks)), 'run:waveMaterialized never after tick 401');
  const lost = judgeReplay('record', spec, neverCameBack, null, null, { dir: scratch(t) });
  assert.equal(lost.ok, false, lost.line);
  assert.match(lost.line, /^FAIL swarm-restart {2}NOT RECORDED, promised events are out of order: {2}out of order: run:waveMaterialized never after tick 401/);
});

test('reload exclusions can only shrink from the transient physics allocation handle', () => {
  assert.deepEqual(VOLATILE_FIELDS.filter(key => key !== 'physicsIslandId'), []);
});

// Use real save and tick producers for the dense continuation fixture. A
// copy of that same run is the equality control for the judge's negative cases.
import { boot } from './fixtures/save-capture-scenarios.mjs';
const TRAFFIC = goldenOf('adv-sector-traffic');
const sim = boot(4747);
const from = sim.state.tick;
const track = beginReloadWindow(sim, from, 3);
for (let i = 1; i <= 3; i++) { sim.runTicks(1); track.sample(from + i); }
sim.dispose();
const withWindow = doc => {
  const run = clone(runOf(doc));
  const offset = doc.spec.reloadAt - from;
  run.window = clone(track.window);
  run.window.from += offset;
  for (const point of run.window.at) { point.tick += offset; point.simTick += offset; }
  return run;
};
const trafficRun = () => withWindow(TRAFFIC);
const trafficReload = () => {
  const run = trafficRun();
  const hold = { cargo: { holder: 'player', items: run.final.cargo } };
  return { ...run, reloaded: { ok: true, tick: TRAFFIC.spec.reloadAt }, custodyBefore: hold, custodyAfter: hold };
};
const afterReload = (run, atTick) => run.checkpoints.filter((c) => c.tick > atTick);
// Keep the strict controls independent of any temporary marker in a recorded spec.
function exactSpec(doc) {
  const { reloadExact, ...spec } = clone(doc.spec);
  return { ...spec, reloadTicks: 3 };
}
const trafficSpec = () => exactSpec(TRAFFIC);

test('a reload repeat that continues differently fails check and is not recorded', (t) => {
  const spec = trafficSpec();
  const rel = trafficReload();
  const rel2 = trafficReload();
  afterReload(rel2, spec.reloadAt)[1].state = '0000000000000000'; // tick 600, the second run's world left the first's
  const chk = judgeReplay('check', spec, trafficRun(), rel, rel2, { dir: REPLAYS });
  assert.equal(chk.ok, false, chk.line);
  assert.match(chk.line, /^FAIL adv-sector-traffic {2}first diverging tick 600 \(reload\) reload@450 continuation moved run-to-run at tick 600 \(state\)/);

  const fresh = scratch(t);
  const rec = judgeReplay('record', spec, trafficRun(), rel, rel2, { dir: fresh });
  assert.equal(rec.ok, false, rec.line);
  assert.match(rec.line, /^FAIL adv-sector-traffic {2}NOT RECORDED, the reload repeat disagrees: {2}divergence at tick 600 \(state\)/);
  assert.equal(existsSync(join(fresh, 'adv-sector-traffic.expected.json')), false, 'no file appears for a refused record');

  const same = judgeReplay('record', spec, trafficRun(), trafficReload(), trafficReload(), { dir: scratch(t) });
  assert.equal(same.ok, true, same.line);
});

test('two identical reloads cannot establish their own baseline or hide a different tick', t => {
  const spec = trafficSpec(), dir = scratch(t);
  const judge = (mode, run) => judgeReplay(mode, spec, trafficRun(), run, clone(run), { dir });
  assert.equal(judge('record', trafficReload()).ok, true);
  const file = join(dir, 'adv-sector-traffic.expected.json');
  const doc = readJson(file);
  assert.equal(doc.schema, 'spaceface.behaviourLock.expected.v3');
  assert.equal('reloadRun' in doc || 'continuation' in doc, false);
  assert.match(judge('check', trafficReload()).line, /reload == straight for 3 ticks/);
  for (const change of [
    point => { point.state = 'different'; },
    point => { point.ev.n++; },
    point => { point.pop.n++; },
    point => { point.entropy = 'different'; },
    point => { point.births = 'different'; },
  ]) {
    const bug = trafficReload();
    change(bug.window.at[1]);
    for (const mode of ['record', 'check']) {
      const verdict = judge(mode, bug);
      assert.equal(verdict.ok, false);
      assert.match(verdict.line, /differs from straight at tick 452/);
    }
    assert.deepEqual(readJson(file), doc);
  }
  const late = trafficReload();
  late.window.at.push({ ...late.window.at.at(-1), tick: 600, simTick: 600 });
  const uninterrupted = clone(late);
  late.window.at.at(-1).state = 'different';
  assert.deepEqual(diffContinuation(uninterrupted.window, late.window, 450, 3), { tick: 600, fields: ['state'] });
  const old = { ...doc, schema: 'spaceface.behaviourLock.expected.v2', continuation: trafficReload().window };
  writeFileSync(file, JSON.stringify(old));
  const missing = trafficReload();
  missing.window.at.pop();
  assert.match(judge('check', missing).line, /differs from straight at tick 453/);
  const failed = trafficReload();
  failed.reloaded.ok = false;
  assert.equal(judge('record', failed).ok, false);
  assert.equal(judgeReplay('check', spec, trafficRun(), null, null, { dir }).ok, false);
});

test('an open reloadExact job excuses only the straight comparison and pins the recorded continuation', t => {
  const dir = scratch(t);
  const spec = { ...trafficSpec(), reloadExact: { todo: 'LIFE-W10' } };
  const main = trafficRun(), rel = trafficReload();
  rel.window.at[0].pop.n--;
  const options = { dir, jobStatus: id => id === 'LIFE-W10' ? 'open' : 'unknown' };
  const judge = (mode, run = rel, repeat = clone(run)) => judgeReplay(mode, spec, main, run, repeat, options);
  for (const mode of ['record', 'check']) {
    const verdict = judge(mode);
    assert.equal(verdict.ok, true, verdict.line);
    assert.match(verdict.line, /^TODO LIFE-W10: adv-sector-traffic reload@450 differs from straight at tick 451 \(pop\)$/m);
    assert.doesNotMatch(verdict.line, /reload == straight/);
  }
  const moved = clone(rel);
  moved.window.at[1].entropy = 'different';
  const drift = judge('check', moved);
  assert.equal(drift.ok, false, drift.line);
  assert.match(drift.line, /recorded continuation at tick 452 \(entropy\)/);
  const late = clone(rel);
  afterReload(late, spec.reloadAt)[1].state = 'different';
  assert.match(judge('check', late).line, /recorded continuation at tick 600 \(state\)/);
  for (const mode of ['check', 'record']) {
    assert.equal(judge(mode, rel, moved).ok, false, 'even the dense repeat must agree');
    const failed = clone(rel);
    failed.reloaded.ok = false;
    assert.equal(judge(mode, rel, failed).ok, false, 'the repeat must actually load');
    const truncated = clone(rel);
    truncated.window.at.pop();
    assert.equal(judge(mode, truncated).ok, false, 'the same missing tick twice cannot pass');
  }
  main.checkpoints[0].state = 'different';
  assert.match(judge('check').line, /^FAIL adv-sector-traffic +first diverging tick 100 \(state\)/);
});

test('landed and unknown reloadExact jobs fail even when reload equals straight', t => {
  const dir = scratch(t);
  for (const mode of ['record', 'check']) {
    const judge = (todo, jobStatus) => judgeReplay(mode, { ...trafficSpec(), reloadExact: { todo } },
      trafficRun(), trafficReload(), trafficReload(), { dir, jobStatus });
    const expired = judge('LIFE-W10', () => 'landed');
    assert.equal(expired.ok, false);
    assert.match(expired.line, /^FAIL .*LIFE-W10.*landed.*delete.*reloadExact/);
    const unknown = judge('LIFE-NO-SUCH-JOB', () => 'unknown');
    assert.equal(unknown.ok, false);
    assert.match(unknown.line, /^FAIL .*unknown.*LIFE-NO-SUCH-JOB/);
  }
  assert.equal(existsSync(join(dir, 'adv-sector-traffic.expected.json')), false);
});

test('a reload with no valid continuation cannot record', t => {
  const run = trafficReload();
  for (const ticks of [0, 4, undefined]) {
    const spec = { ...trafficSpec(), reloadTicks: ticks };
    const verdict = judgeReplay('record', spec, trafficRun(), run, run, { dir: scratch(t) });
    assert.equal(verdict.ok, false);
    assert.match(verdict.line, /NOT RECORDED/);
  }
});

// What the adv-econ-mining child held the instant its save was taken and the instant it was back (reload@350,
// 2026-12-14): three food bought at the station, two silicate mined, one composite the scenario starts with.
const HELD = { cargo: { holder: 'player', items: { cmdty_food: 3, cmdty_silicate: 2, cmdty_unclassified_composite: 1 } } };
const ECON = goldenOf('adv-econ-mining');
const econReload = () => ({  ...withWindow(ECON), reloaded: { ok: true, tick: ECON.spec.reloadAt }, custodyBefore: clone(HELD), custodyAfter: clone(HELD) });
const econSpec = () => ({ ...exactSpec(ECON), custody: ['cargo'] });

test('saved custody holds: the hold at the save is the hold after the load, or check fails and nothing is recorded', (t) => {
  const spec = econSpec();
  const dir = scratch(t);
  assert.equal(judgeReplay('record', spec, withWindow(ECON), econReload(), econReload(), { dir }).ok, true);
  const kept = judgeReplay('check', spec, withWindow(ECON), econReload(), econReload(), { dir });
  assert.equal(kept.ok, true, kept.line);
  assert.match(kept.line, /custody cargo held/);

  const lostIt = { ...econReload(), custodyAfter: {} };
  const lostLine = 'cargo lost: {"holder":"player","items":{"cmdty_food":3,"cmdty_silicate":2,"cmdty_unclassified_composite":1}}';
  assert.deepEqual(custodyGaps(spec, lostIt.custodyBefore, lostIt.custodyAfter), [lostLine]);
  const lost = judgeReplay('check', spec, withWindow(ECON), lostIt, lostIt, { dir });
  assert.equal(lost.ok, false, lost.line);
  assert.equal(lost.line, `FAIL adv-econ-mining  first diverging tick - (reload) reload@350 saved custody broken: reload: ${lostLine}; repeat: ${lostLine}  -s`);
  const fresh = scratch(t);
  const refused = judgeReplay('record', spec, withWindow(ECON), lostIt, lostIt, { dir: fresh });
  assert.equal(refused.ok, false, refused.line);
  assert.equal(refused.line, `FAIL adv-econ-mining  NOT RECORDED, saved custody is broken across the reload:  reload: ${lostLine}; repeat: ${lostLine}  -s`);
  assert.equal(existsSync(join(fresh, 'adv-econ-mining.expected.json')), false, 'a refused record writes no file');

  // Two of the three food came back: a hold that shrinks is broken too.
  const short = econReload();
  short.custodyAfter.cargo.items.cmdty_food = 2;
  assert.match(judgeReplay('check', spec, withWindow(ECON), short, short, { dir }).line, /reload@350 saved custody broken: reload: cargo changed: .*"cmdty_food":3.* -> .*"cmdty_food":2/);

  // Only the second repeat loses it.
  assert.match(judgeReplay('check', spec, withWindow(ECON), econReload(), lostIt, { dir }).line, /saved custody broken: repeat: cargo lost/);

  // A promise the replay does not keep is a failure, not a vacuous pass.
  const tow = { ...spec, custody: ['tow'] };
  const notHeld = 'tow is not held when the save is taken';
  assert.equal(judgeReplay('check', tow, withWindow(ECON), econReload(), econReload(), { dir }).line,
    `FAIL adv-econ-mining  first diverging tick - (reload) reload@350 saved custody broken: reload: ${notHeld}; repeat: ${notHeld}  -s`);
  assert.equal(judgeReplay('record', tow, withWindow(ECON), econReload(), econReload(), { dir: scratch(t) }).line,
    `FAIL adv-econ-mining  NOT RECORDED, saved custody is broken across the reload:  reload: ${notHeld}; repeat: ${notHeld}  -s`);
  assert.deepEqual(custodyGaps(tow, econReload().custodyBefore, econReload().custodyAfter), [notHeld]);
});

test("a hold is named by the body's stable identity, so a reload that renumbers ids keeps it and a line moved to another rock does not", () => {
  const BOULDER = { authoredBoulderId: 'b1' };
  // The player's ship is body 2; the line is on `rockId`; a paid charge sits on the same rock.
  const held = (rockId, rockData = BOULDER, lineOn = rockId) => {
    const rocks = new Map([[rockId, { id: rockId, type: 'asteroid', alive: true, data: rockData }]]);
    if (lineOn !== rockId) rocks.set(lineOn, { id: lineOn, type: 'asteroid', alive: true, data: {} });
    return {
      playerId: 2,
      entities: new Map([[2, { id: 2, type: 'ship', alive: true }], ...rocks]),
      player: { tether: lineOn == null ? null : { active: true, targetId: lineOn }, cargo: { items: { cmdty_food: 3, cmdty_ore: 0 } } },
      drill: { asteroidId: rockId, charge: { col: 3, row: 4, payload: 'blast' } },
    };
  };
  const kinds = { custody: ['tow', 'cargo', 'drillCharge'] };
  const before = custodySnapshot(held(7));
  assert.deepEqual(before, {
    tow: { holder: 'player', body: 'asteroid:boulder:b1' },
    cargo: { holder: 'player', items: { cmdty_food: 3 } },
    drillCharge: { holder: 'asteroid:boulder:b1', col: 3, row: 4, payload: 'blast' },
  });
  assert.deepEqual(custodyGaps(kinds, before, custodySnapshot(held(91))), [], 'ids 7 -> 91: the same bodies');
  assert.equal(custodySnapshot(held(91)).drillCharge.holder, 'asteroid:boulder:b1');
  const away = held(91, BOULDER, 55);
  assert.equal(custodySnapshot(away).tow.body, 'asteroid:#55', 'a rock with no stable identity is only its number');
  assert.deepEqual(custodyGaps(kinds, before, custodySnapshot(away)), [
    'tow changed: {"holder":"player","body":"asteroid:boulder:b1"} -> {"holder":"player","body":"asteroid:#55"}',
  ]);
  assert.deepEqual(custodyGaps(kinds, before, custodySnapshot(held(91, BOULDER, null))), [
    'tow lost: {"holder":"player","body":"asteroid:boulder:b1"}',
  ]);
  const gone = held(91);
  gone.entities.get(91).alive = false;
  assert.equal(custodySnapshot(gone).tow.body, '#91 gone');
  assert.deepEqual(custodySnapshot({ player: { cargo: { items: { cmdty_ore: 0 } } }, entities: new Map() }), {}, 'an empty hold is not custody');
  assert.deepEqual(custodySnapshot({}), {});
});

test("--only that names nothing the manifest knows fails instead of running a smaller or empty selection", () => {
  const ids = manifest.replays.map((s) => s.id);
  assert.equal(selectReplays(manifest.replays, undefined).specs.length, manifest.replays.length);
  assert.deepEqual(selectReplays(manifest.replays, 'swarm-r2').specs.map((s) => s.id), ['swarm-r2']);
  const part = selectReplays(manifest.replays, ' swarm-r2 , nobody ');
  assert.deepEqual(part.specs.map((s) => s.id), ['swarm-r2'], 'the known id is still selected');
  assert.deepEqual(part.unknown, ['nobody'], 'and the unknown one is still reported');
  assert.deepEqual(selectReplays(manifest.replays, 'nobody'), { specs: [], unknown: ['nobody'], bare: false });
  assert.deepEqual(selectReplays(manifest.replays, ''), { specs: [], unknown: [], bare: false });
  assert.equal(selectReplays(manifest.replays, true).bare, true);

  // The command itself: nothing is replayed, and the exit code and the reason are both named.
  for (const [mode, args, reason] of [
    ['check', ['--only=nobody'], /FAIL --only names no known replay: "nobody" \(check refuses an unknown id\)/],
    ['record', ['--only=nobody'], /FAIL --only names no known replay: "nobody" \(record refuses an unknown id\)/],
    ['check', ['--only='], /FAIL --only selects no replay \(check refuses an empty selection\)/],
    ['record', ['--only='], /FAIL --only selects no replay \(record refuses an empty selection\)/],
    ['check', ['--only'], /FAIL --only takes =id,id \(check refuses a selection that names nothing\)/],
  ]) {
    const run = spawnSync(process.execPath, [SCRIPT, mode, ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(run.status, 2, `${mode} ${args}: exit ${run.status}`);
    assert.match(run.stderr, reason);
    assert.match(run.stderr, new RegExp(`known replays: ${ids.join(', ')}`));
    assert.doesNotMatch(run.stdout, /PASS|REC /, `${mode} ${args} replayed something`);
  }
});

test('each recorded golden at its manifest length meets the floors the manifest promises', () => {
  const stale = [];
  for (const spec of manifest.replays) {
    const golden = goldenOf(spec.id);
    if (golden.spec.ticks !== spec.ticks) { stale.push(spec.id); continue; } // awaiting a re-record at the new length
    const gaps = floorGaps(spec, golden.eventsByName);
    assert.deepEqual(gaps, [], `${spec.id}: ${describeGaps(gaps)}`);
    // Event ticks and holds are written by the same re-record that stores the continuation; until the
    // lead makes it, the live `check` judges those two for a v1 file.
    if (spec.reloadAt) assert.ok(spec.reloadTicks > 0 && spec.reloadAt + spec.reloadTicks <= spec.ticks);
    if (golden.schema === 'spaceface.behaviourLock.result.v1') continue;
    const order = orderGaps(spec, golden.eventTicks);
    assert.deepEqual(order, [], `${spec.id}: ${describeOrderGaps(order)}`);
    if (golden.reloadRun && spec.custody) assert.deepEqual(custodyGaps(spec, golden.reloadRun.custodyBefore, golden.reloadRun.custodyAfter), []);
  }
  assert.ok(stale.length < manifest.replays.length, 'at least the unchanged replays are judged');
});

// One real reload through the real producers, in the real child command: the Adventure boot, the berth's
// own dock path, the market's own buy intent, the save owner's envelope and the sim host's reload. The
// hold the snapshot reports is the hold the game itself kept, and the continuation is read off the run.
test('a real save and reload keeps the hold, seen through the snapshot and continuation the replay child writes', (t) => {
  const dir = scratch(t);
  const spec = {
    id: 'live-custody', ticks: 40, interval: 20, reloadAt: 30, reloadTicks: 10, custody: ['cargo'],
    boot: { kind: 'adventure', seed: 73311 }, driver: { kind: 'idle' },
    script: [
      { tick: 5, op: 'dock', stationId: 'station_helios' },
      { tick: 8, op: 'trade', side: 'buy', commodityId: 'cmdty_food', qty: 5 },
    ],
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ schema: 'spaceface.behaviourLock.manifest.v1', replays: [spec] }));
  const out = join(dir, 'reload.json');
  const child = spawnSync(process.execPath,
    [SCRIPT, 'child', `--manifest=${join(dir, 'manifest.json')}`, '--id=live-custody', '--variant=reload', `--out=${out}`],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180000 });
  assert.equal(child.status, 0, `the replay child failed: ${(child.stderr || '').slice(-600)}`);
  const run = readJson(out);
  assert.deepEqual(run.reloaded, { ok: true, tick: 30 });
  assert.ok(run.custodyBefore.cargo.items.cmdty_food >= 5, `the market's own buy path filled the hold: ${JSON.stringify(run.custodyBefore)}`);
  assert.deepEqual(run.custodyAfter, run.custodyBefore, 'the load gave back the hold the save took');
  assert.deepEqual(custodyGaps(spec, run.custodyBefore, run.custodyAfter), []);
  assert.deepEqual(run.window.at.map(point => point.tick), [31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
  assert.equal(run.window.at.at(-1).state, run.checkpoints.at(-1).state);
  assert.equal(diffContinuation(run.window, run.window, 30, 10), null);
});

// Replay child boundary: synthetic spawn doubles only — no replay executes. The double writes
// (or does not write) the --out file and drives stdout/stderr/exit/error/close through the
// same runChildProcess path the parent uses, so stale, crashed or interrupted children can
// never reach judgeReplay as if they had succeeded.
const BOUND_SPEC = { id: 'boundary-replay', ticks: 100 };
const boundResult = (overrides = {}) => ({
  schema: 'spaceface.behaviourLock.result.v1', id: 'boundary-replay', variant: 'main', ticks: 100,
  checkpoints: [{ tick: 50, simTick: 50 }, { tick: 100, simTick: 96 }].map(point => ({
    ...point, state: 'digest', pop: { digest: 'pop', n: 2 }, ev: { digest: 'events', n: 3 },
  })),
  pulses: 'abc,def',
  // final.tick/simTick deliberately disagree with spec.ticks: docked time may stop, so only
  // checkpoint.tick proves the loop reached spec.ticks.
  final: { tick: 42, simTick: 42 }, eventsByName: { 'combat:damage': 3 },
  ...overrides,
});
function boundChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
}
const boundOutPath = (args) => args.find((a) => a.startsWith('--out=')).slice('--out='.length);
function boundSpawn(captured, act) {
  return (_cmd, args) => {
    captured.push(args);
    const child = boundChild();
    setImmediate(() => act(child, args));
    return child;
  };
}
const boundWrite = (args, value) => writeFileSync(boundOutPath(args), typeof value === 'string' ? value : JSON.stringify(value));
async function boundRun(t, act, { id = 'boundary-replay', variant = 'main', spec = BOUND_SPEC, captured = [] } = {}) {
  const dir = scratch(t);
  const row = await runChildProcess(id, variant, spec, { spawn: boundSpawn(captured, act), workDir: dir });
  return { row, dir, captured };
}

test('replay child boundary: a complete matching successful child reaches the caller and its temp is removed', async (t) => {
  const captured = [];
  const { row, dir } = await boundRun(t, (child, args) => {
    boundWrite(args, boundResult());
    child.emit('close', 0, null);
  }, { captured });
  assert.equal(row.id, 'boundary-replay');
  assert.equal(row.variant, 'main');
  assert.equal(row.error, null);
  assert.equal(typeof row.ms, 'number');
  assert.deepEqual(row.result, boundResult());
  assert.equal(captured.length, 1);
  const args = captured[0];
  assert.ok(args.includes('--id=boundary-replay'), args.join(' '));
  assert.ok(args.includes('--variant=main'), args.join(' '));
  assert.ok(args.some((a) => a.startsWith('--manifest=') && a.endsWith('manifest.json')), args.join(' '));
  const out = boundOutPath(args);
  assert.ok(out.startsWith(dir), `${out} is under the temp work dir ${dir}`);
  assert.equal(existsSync(out), false, 'only this invocation temp is removed after consuming it');
});

test('replay child boundary: exit followed by late stderr and close keeps the throwing frame and names the variant', async (t) => {
  const { row } = await boundRun(t, (child) => {
    child.emit('exit', 1, null);
    child.stderr.emit('data', Buffer.from('Error: late boom\n    at crashSite (child.js:7:3)\n    at runner (child.js:9:1)\n'));
    child.emit('close', 1, null);
  }, { variant: 'reload' });
  assert.equal(row.variant, 'reload');
  assert.equal(row.result, null);
  assert.match(row.error, /reload/);
  assert.match(row.error, /late boom/);
  assert.match(row.error, /crashSite/);
});

test('replay child boundary: noisy failures keep bounded diagnostics and the last exception', async t => {
  const { row } = await boundRun(t, child => {
    child.stdout.emit('data', Buffer.from('verbose '.repeat(16000)));
    child.emit('close', 1, null);
  });
  assert.ok(row.error.length < 34000);
  const { row: late } = await boundRun(t, child => {
    child.stdout.emit('data', Buffer.from('verbose '.repeat(16000)));
    child.stderr.emit('data', Buffer.from('\nError: failed at final tick\n    at settle (child.js:7:3)\n'));
    child.emit('close', 1, null);
  });
  assert.match(late.error, /failed at final tick.*settle/);
});

test('replay child boundary: error followed by close settles once as a named failure', async (t) => {
  const { row } = await boundRun(t, (child) => {
    child.emit('error', new Error('spawn fake ENOENT'));
    child.stderr.emit('data', Buffer.from('Error: spawn diagnostic\n    at diagSite (child.js:3:3)\n'));
    child.emit('close', -2, null);
  }, { variant: 'reload' });
  assert.equal(row.variant, 'reload');
  assert.equal(row.result, null);
  assert.match(row.error, /reload/);
  assert.match(row.error, /spawn fake ENOENT/);
});

test('replay child boundary: a signal settles as a named failure even when a result file was written', async (t) => {
  const { row } = await boundRun(t, (child, args) => {
    boundWrite(args, boundResult({ variant: 'reload' }));
    child.emit('close', null, 'SIGTERM');
  }, { variant: 'reload' });
  assert.equal(row.result, null);
  assert.match(row.error, /reload/);
  assert.match(row.error, /SIGTERM/);
});

test('replay child boundary: zero exit without output is a missing-output failure', async (t) => {
  const { row } = await boundRun(t, (child) => { child.emit('close', 0, null); });
  assert.equal(row.variant, 'main');
  assert.equal(row.result, null);
  assert.match(row.error, /main/);
  assert.match(row.error, /missing result output/);
});

test('replay child boundary: bad JSON settles as a named failure instead of throwing out of the callback', async (t) => {
  const { row } = await boundRun(t, (child, args) => {
    boundWrite(args, '{not json');
    child.emit('close', 0, null);
  }, { variant: 'reload2' });
  assert.equal(row.variant, 'reload2');
  assert.equal(row.result, null);
  assert.match(row.error, /reload2/);
  assert.match(row.error, /malformed JSON/);
});

test('replay child boundary: mismatched identity never reaches the judge', async (t) => {
  const wrongId = await boundRun(t, (child, args) => {
    boundWrite(args, boundResult({ id: 'someone-else' }));
    child.emit('close', 0, null);
  });
  assert.equal(wrongId.row.result, null);
  assert.match(wrongId.row.error, /mismatched id/);
  assert.match(wrongId.row.error, /someone-else/);

  const wrongVariant = await boundRun(t, (child, args) => {
    boundWrite(args, boundResult({ variant: 'reload2' }));
    child.emit('close', 0, null);
  });
  assert.equal(wrongVariant.row.result, null);
  assert.match(wrongVariant.row.error, /mismatched variant/);
  assert.match(wrongVariant.row.error, /reload2/);
});

test('replay child boundary: truncated checkpoints fail against spec.ticks even when final.tick claims the end', async (t) => {
  const { row } = await boundRun(t, (child, args) => {
    boundWrite(args, boundResult({
      checkpoints: [{ tick: 50, simTick: 50 }, { tick: 90, simTick: 100 }],
      final: { tick: 100, simTick: 100 },
    }));
    child.emit('close', 0, null);
  });
  assert.equal(row.result, null);
  assert.match(row.error, /checkpoints end at tick 90/);
  assert.match(row.error, /spec\.ticks 100/);
});

test('replay child boundary: an incomplete earlier checkpoint never reaches the comparison', async (t) => {
  const { row } = await boundRun(t, (child, args) => {
    const payload = boundResult();
    delete payload.checkpoints[0].pop;
    boundWrite(args, payload);
    child.emit('close', 0, null);
  });
  assert.equal(row.result, null);
  assert.match(row.error, /incomplete checkpoint 0/);
});

test('replay child boundary: a synchronous spawn exception settles as a named failure and removes its temp', async (t) => {
  const dir = scratch(t);
  const captured = [];
  const row = await runChildProcess('boundary-replay', 'reload2', BOUND_SPEC, {
    workDir: dir,
    spawn: (_cmd, args) => { captured.push(args); throw new Error('sync spawn boom'); },
  });
  assert.equal(row.variant, 'reload2');
  assert.equal(row.result, null);
  assert.match(row.error, /reload2/);
  assert.match(row.error, /sync spawn boom/);
  assert.equal(existsSync(boundOutPath(captured[0])), false, 'the failed invocation leaves no temp behind');
});

test('replay child boundary: preexisting files cannot satisfy a new invocation', async (t) => {
  const dir = scratch(t);
  // The old predictable path (id + variant + parent pid), holding a perfectly valid result.
  const stale = join(dir, `boundary-replay.main.${process.pid}.json`);
  writeFileSync(stale, JSON.stringify(boundResult()));
  const staleText = readFileSync(stale, 'utf8');

  const firstCaptured = [];
  const ok = await runChildProcess('boundary-replay', 'main', BOUND_SPEC, {
    workDir: dir,
    spawn: boundSpawn(firstCaptured, (child, args) => { boundWrite(args, boundResult()); child.emit('close', 0, null); }),
  });
  assert.equal(ok.error, null, ok.error);
  const firstOut = boundOutPath(firstCaptured[0]);
  assert.notEqual(firstOut, stale, 'a fresh path independent of id/PID reuse is used');
  assert.equal(existsSync(firstOut), false, 'the consumed fresh temp is removed');
  assert.equal(readFileSync(stale, 'utf8'), staleText, 'the preexisting file is neither consumed nor deleted');

  const secondCaptured = [];
  const miss = await runChildProcess('boundary-replay', 'main', BOUND_SPEC, {
    workDir: dir,
    spawn: boundSpawn(secondCaptured, (child) => { child.emit('close', 0, null); }),
  });
  assert.equal(miss.result, null, 'the stale file must not satisfy the new invocation');
  assert.match(miss.error, /missing result output/);
  const secondOut = boundOutPath(secondCaptured[0]);
  assert.notEqual(secondOut, firstOut, 'each invocation gets its own fresh path');
  assert.notEqual(secondOut, stale);
  assert.equal(readFileSync(stale, 'utf8'), staleText, 'only the new invocation temp is ever removed');
});

// 47-A subprocess receipt: synthetic spawnSync responses only — no sim runs. The converter
// under test is the one runSfSim47a uses before writing outPath, so a receipt that does not
// prove the requested seed/ticks/tape/repeat/hash/reload tick throws here and can never
// become a result document (least of all a reloaded.ok success) in the real adapter.
const SPEC47A = manifest.replays.find((s) => s.id === 'adv-47a');
const MAIN_HASH = 'a'.repeat(64);
const RELOAD_HASH = 'b'.repeat(64);
const sf47Payload = (overrides = {}) => ({
  schema: 'spaceface.sfSimResult.v1', deterministic: true, command: 'run', scenario: '47a',
  seed: SPEC47A.seed, ticks: SPEC47A.ticks, inputTape: SPEC47A.inputs.replace(/\\/g, '/'),
  repeat: 1, reloadAt: SPEC47A.reloadAt, sha256: RELOAD_HASH,
  persistentAtCanonical: { marker: 'canonical' }, persistentAtReload: { marker: 'reload' },
  window: { from: SPEC47A.reloadAt, marker: 'window' },
  metrics: { marker: 'metrics' }, traceSummary: { types: { 'combat:damage': 2 } },
  ...overrides,
});
const sf47Main = (overrides = {}) => sf47Payload({ reloadAt: null, sha256: MAIN_HASH, ...overrides });
const sf47Spawn = (payload, extra = {}) => ({
  status: 0, signal: null, error: null,
  stdout: typeof payload === 'string' ? payload : JSON.stringify(payload), stderr: '', ...extra,
});
const digest16 = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

test('47a subprocess receipt: valid main produces the unchanged result document', () => {
  const payload = sf47Main();
  const result = sfSim47aResultFromSpawn(SPEC47A, 'main', sf47Spawn(payload));
  assert.equal(result.schema, 'spaceface.behaviourLock.result.v1');
  assert.equal(result.id, 'adv-47a');
  assert.equal(result.variant, 'main');
  assert.equal(result.ticks, SPEC47A.ticks);
  assert.equal(result.external, 'sf-sim-47a');
  assert.deepEqual(result.checkpoints, [{
    tick: SPEC47A.ticks, state: MAIN_HASH.slice(0, 16),
    pop: { digest: 'external', n: 0 }, ev: { digest: 'external', n: 0 },
  }]);
  assert.equal(result.pulses, '');
  assert.deepEqual(result.final, {
    sha256: MAIN_HASH,
    metricsDigest: digest16(payload.metrics),
    traceDigest: digest16(payload.traceSummary),
  });
  assert.deepEqual(result.eventsByName, payload.traceSummary.types);
  assert.equal(result.reloaded, null);
  assert.deepEqual(result.window, payload.window);
  assert.deepEqual(result.persistentAtReload, payload.persistentAtCanonical, 'main keeps the canonical mapping');
  assert.deepEqual(result.notes, []);
});

test('47a subprocess receipt: valid reload and reload2 derive the reloaded tick from the validated output', () => {
  for (const variant of ['reload', 'reload2']) {
    const payload = sf47Payload();
    const result = sfSim47aResultFromSpawn(SPEC47A, variant, sf47Spawn(payload));
    assert.equal(result.variant, variant);
    assert.deepEqual(result.checkpoints, [{
      tick: SPEC47A.ticks, state: RELOAD_HASH.slice(0, 16),
      pop: { digest: 'external', n: 0 }, ev: { digest: 'external', n: 0 },
    }]);
    assert.deepEqual(result.final, { sha256: RELOAD_HASH }, `${variant}: no metrics/trace digests off main`);
    assert.deepEqual(result.eventsByName, payload.traceSummary.types);
    assert.deepEqual(result.reloaded, { ok: true, tick: payload.reloadAt },
      `${variant}: the tick comes from the validated reloadAt echo, which pinned it to spec.reloadAt`);
    assert.equal(result.reloaded.tick, SPEC47A.reloadAt);
    assert.deepEqual(result.window, payload.window);
    assert.deepEqual(result.persistentAtReload, payload.persistentAtReload, `${variant} keeps the reload mapping`);
  }
});

test('47a subprocess receipt: argv is preserved exactly, canonicalize on main and reload-at on both reloads', () => {
  const head = ['scripts/sf-sim.mjs', 'run', '47a', '--seed', String(SPEC47A.seed), '--ticks', String(SPEC47A.ticks),
    '--inputs', SPEC47A.inputs, '--hash', '--reload-ticks', String(SPEC47A.reloadTicks)];
  assert.deepEqual(sfSim47aArgs(SPEC47A, 'main'), [...head, '--canonicalize-at', String(SPEC47A.reloadAt)]);
  for (const variant of ['reload', 'reload2']) {
    const args = sfSim47aArgs(SPEC47A, variant);
    assert.deepEqual(args, [...head, '--reload-at', String(SPEC47A.reloadAt)], variant);
    assert.equal(args.includes('--canonicalize-at'), false, `${variant} never canonicalizes`);
    assert.equal(args.includes('--repeat'), false, 'the adapter invokes run once per child; repeat stays the CLI default 1');
  }
  assert.equal(sfSim47aArgs(SPEC47A, 'main').includes('--reload-at'), false, 'main never reloads');
});

test('47a subprocess receipt: swapping main and reload payloads is rejected before any success is constructed', () => {
  // A straight run (reloadAt null) handed to either reload variant must not yield reloaded.ok.
  for (const variant of ['reload', 'reload2']) {
    assert.throws(
      () => sfSim47aResultFromSpawn(SPEC47A, variant, sf47Spawn(sf47Main())),
      (e) => {
        assert.match(e.message, /adv-47a/);
        assert.match(e.message, new RegExp(`variant ${variant}`));
        assert.match(e.message, /reloadAt null does not match requested reloadAt 600/);
        return true;
      },
      `${variant}: straight run supplied as a reload`,
    );
  }
  // And a reload run handed back as main is the mirror image.
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'main', sf47Spawn(sf47Payload())),
    /reloadAt 600 does not match requested reloadAt null/,
  );
});

test('47a subprocess receipt: each altered contract field is rejected individually', () => {
  const cases = [
    ['schema', { schema: 'spaceface.sfSimResult.v2' }, /schema "spaceface\.sfSimResult\.v2" is not spaceface\.sfSimResult\.v1/],
    ['deterministic', { deterministic: false }, /deterministic false is not true/],
    ['command', { command: 'compare' }, /command "compare" is not run/],
    ['scenario', { scenario: '47b' }, /scenario "47b" is not 47a/],
    ['seed', { seed: SPEC47A.seed + 1 }, /seed 48 does not match requested seed 47/],
    ['ticks', { ticks: SPEC47A.ticks - 1 }, /ticks 719 does not match requested ticks 720/],
    ['inputTape', { inputTape: 'test/other.inputs.json' }, /inputTape "test\/other\.inputs\.json" does not match requested inputs/],
    ['repeat', { repeat: 2 }, /repeat 2 is not 1/],
    ['repeat as string', { repeat: '1' }, /repeat "1" is not 1/],
    ['reload tick', { reloadAt: SPEC47A.reloadAt - 1 }, /reloadAt 599 does not match requested reloadAt 600/],
    ['reload tick null', { reloadAt: null }, /reloadAt null does not match requested reloadAt 600/],
    ['sha256 non-hex', { sha256: 'g'.repeat(64) }, /sha256 .* is not a 64-hex sha256/],
    ['sha256 short', { sha256: 'abc' }, /sha256 "abc" is not a 64-hex sha256/],
    ['sha256 missing', { sha256: undefined }, /sha256 undefined is not a 64-hex sha256/],
  ];
  for (const [label, overrides, pattern] of cases) {
    assert.throws(
      () => sfSim47aResultFromSpawn(SPEC47A, 'reload', sf47Spawn(sf47Payload(overrides))),
      pattern,
      label,
    );
  }
  // The same gate guards main: nothing but reloadAt null may pass as the straight run.
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'main', sf47Spawn(sf47Main({ repeat: 2 }))),
    /repeat 2 is not 1/,
  );
});

test('47a subprocess receipt: inputTape is compared in the writer normalized form', () => {
  // scripts/sf-sim-cli.mjs writes inputTape with backslashes replaced by slashes; a spec
  // naming the tape with backslashes therefore expects the forward-slash echo, and only it.
  const spec = { ...SPEC47A, inputs: 'test\\47a.inputs.json' };
  const result = sfSim47aResultFromSpawn(spec, 'reload', sf47Spawn(sf47Payload()));
  assert.deepEqual(result.reloaded, { ok: true, tick: SPEC47A.reloadAt });
  assert.throws(
    () => sfSim47aResultFromSpawn(spec, 'reload', sf47Spawn(sf47Payload({ inputTape: 'test\\47a.inputs.json' }))),
    /inputTape .* does not match requested inputs "test\/47a\.inputs\.json"/,
  );
});

test('47a subprocess receipt: a spawn error with null stdout/stderr preserves its original message', () => {
  const original = 'spawn fake ENOENT: sf-sim executable missing';
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'reload', {
      status: null, signal: null, error: new Error(original), stdout: null, stderr: null,
    }),
    (e) => {
      assert.match(e.message, /adv-47a/);
      assert.match(e.message, /variant reload/);
      assert.ok(e.message.includes(original), `original spawn message preserved: ${e.message}`);
      return true;
    },
  );
});

test('47a subprocess receipt: signal, nonzero exit, missing output and invalid JSON are named failures', () => {
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'reload2', {
      status: null, signal: 'SIGTERM', error: null, stdout: null, stderr: null,
    }),
    /adv-47a variant reload2: terminated by signal SIGTERM/,
  );
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'main', sf47Spawn('', {
      status: 1, stderr: 'Error: boom at crashSite\n    at runner (child.js:9:1)\n',
    })),
    /adv-47a variant main: sf-sim failed: Error: boom at crashSite/,
  );
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'main', {
      status: 1, signal: null, error: null, stdout: null, stderr: null,
    }),
    /sf-sim failed: exit 1/,
    'null streams on a nonzero exit fail with the exit code, never a TypeError',
  );
  for (const stdout of [null, '', '  \n']) {
    assert.throws(
      () => sfSim47aResultFromSpawn(SPEC47A, 'reload', {
        status: 0, signal: null, error: null, stdout, stderr: '',
      }),
      /adv-47a variant reload: missing output/,
      `stdout ${JSON.stringify(stdout)}`,
    );
  }
  assert.throws(
    () => sfSim47aResultFromSpawn(SPEC47A, 'reload2', sf47Spawn('{not json')),
    /adv-47a variant reload2: invalid JSON output/,
  );
  for (const stdout of ['null', '[]', '"run"']) {
    assert.throws(
      () => sfSim47aResultFromSpawn(SPEC47A, 'main', sf47Spawn(stdout)),
      /output is not an object/,
      `non-object JSON ${stdout}`,
    );
  }
});
