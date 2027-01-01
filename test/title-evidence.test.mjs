// The same route verdict survives a missing picture or a later door crashing. No browser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import { PNG } from 'pngjs';

const blank = PNG.sync.write({ width: 2, height: 1, data: Buffer.from([4, 7, 11, 255, 4, 7, 11, 255]) });
const visible = PNG.sync.write({ width: 2, height: 1, data: Buffer.from([4, 7, 11, 255, 8, 98, 206, 255]) });
import { lookup } from '../scripts/ci/evidence/catalog.mjs';
import { flightPictureIssue } from '../scripts/ci/evidence/flight-picture.mjs';
import { liveMoments, MOMENTS_MS } from '../scripts/ci/evidence/live-moments.mjs';
import { clickMenu, readHeldFlight, readScene, titleEvidence } from '../scripts/ci/title-evidence.mjs';

const env = { TITLE_TO_FLIGHT_ATTEMPT: '3', GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '2', GITHUB_SHA: 'a'.repeat(40) };
const proof = { key: 'KeyW', simTime: 14, x: 5, z: 6, uncoveredAt: 12 };
function fixture(t, modes) {
  const out = mkdtempSync(join(tmpdir(), 'sf-title-evidence-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const read = () => JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  const page = {
    async screenshot({ path }) { writeFileSync(path, visible); },
    async evaluate() { return { tick: 121, wave: 2, simTime: 15 }; },
  };
  return { out, read, page, visits: titleEvidence(out, modes, env) };
}

test('only a proved, still-held key adds a pose and the draft and reversal outcomes pass through', t => {
  const held = { code: 'KeyW', result: true, start: { simTime: 14, x: 5, z: 6, stop: {} } };
  const previous = globalThis.window;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  globalThis.window = { __sfTitleKey: held };
  assert.equal(readHeldFlight('KeyS'), false);
  assert.deepEqual(readHeldFlight('KeyW'), { key: 'KeyW', simTime: 14, x: 5, z: 6 });
  held.released = true;
  assert.equal(readHeldFlight('KeyW'), false);
  held.released = false;
  for (const result of [false, { pick: true }, { backAway: true }, { stop: {} }, { failed: 'blocked' }]) {
    held.result = result;
    assert.equal(readHeldFlight('KeyW'), result);
  }
});

test('a refused game file keeps its status and path without logging browser data', t => {
  const { read, visits: [visit] } = fixture(t, ['swarm']);
  visit.finish({ ok: false }, proof, new Set([
    '404 http://localhost:5300/src/ui/lineRelation.js?private#private',
    '404 http://localhost:5301/src/ui/lineRelation.js',
    '404 http://localhost:5300/__spaceface/save/private',
    'net::ERR_FAILED http://localhost:5300/src/private.js',
    '404 http://localhost:5300/src/../private',
  ]));
  assert.deepEqual(read().doors[0].missingFiles, ['404 src/ui/lineRelation.js']);
  assert.doesNotMatch(JSON.stringify(read()), /localhost|private/);
});

test('menu readiness uses the existing click deadline while screenshot time is excluded', async t => {
  const { page, read, visits: [visit] } = fixture(t, ['continue']);
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const clickTimeouts = [];
  const button = {
    async waitFor() { now += 2500; },
    async click({ timeout }) { clickTimeouts.push(timeout); },
  };
  const capture = page.screenshot;
  page.screenshot = async options => { now += 400; await capture(options); };
  await clickMenu(page, button, 'continue-choice', 180_000, visit);
  assert.equal(visit.captureMs, 400);
  assert.equal(read().doors[0].shots[0].file, 'continue-continue-choice.png');
  button.waitFor = async () => { now += 10_000; throw new Error('late'); };
  await clickMenu(page, button, 'late', 180_000, visit);
  assert.deepEqual(read().doors[0].missingShots, ['late']);
  await clickMenu(page, button, 'local', 180_000);
  assert.deepEqual(clickTimeouts, [177_500, 170_000, 180_000]);
});

test('one attempt includes only its selected routes and the SHA actually checked out', async t => {
  const { page, read, out, visits: [visit] } = fixture(t, ['swarm']);
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const start = read();
  assert.equal(start.schema, 1);
  assert.equal(start.sha, head);
  assert.match(start.sha, /^[a-f0-9]{40}$/);
  assert.equal(start.attempt, 3);
  assert.equal(start.runId, '123456');
  assert.equal(start.runAttempt, 2);
  assert.equal(start.status, 'partial');
  assert.deepEqual(start.doors.map(d => d.mode), ['swarm']);
  visit.at('title');
  await visit.shot(page, 'title');
  await visit.shot(page, 'draft');
  await visit.shot(page, 'draft');
  visit.finish({ ok: true, requests: 72, seconds: 5, input: { status: 'submitted', latencyMs: 40, extra: 'private' } }, proof);
  await visit.shot(page, 'flight');
  const result = read();
  const [door] = result.doors;
  assert.equal(result.status, 'pass');
  assert.equal(door.status, 'pass');
  assert.equal(door.stage, 'flight');
  assert.deepEqual(door.proof, proof);
  assert.equal(door.requests, 72);
  assert.deepEqual(door.input, { status: 'submitted', latencyMs: 40 });
  assert.ok(Number.isFinite(Date.parse(result.capturedAt)));
  assert.deepEqual(door.shots.map(s => s.file), ['swarm-title.png', 'swarm-draft.png', 'swarm-flight.png']);
  assert.equal(door.shots.at(-1).scene.tick, 121);
  for (const shot of door.shots) assert.ok(Number.isFinite(Date.parse(shot.capturedAt)));
  assert.deepEqual(readdirSync(out).sort(), ['manifest.json', ...door.shots.map(s => s.file)].sort());
});

test('a Swarm launch starts one picture during W and retries a compositor clear at the final checkpoint', async t => {
  for (const [frames, count, missed] of [[[blank, visible], 2, false], [[visible], 1, false], [[blank, blank], 2, true]]) {
    const { page, read, out, visits: [visit] } = fixture(t, ['swarm']);
    let calls = 0;
    page.screenshot = async ({ path }) => { writeFileSync(path, frames[calls++]); };
    visit.beginFlight(page);
    visit.beginFlight(page);
    visit.finish({ ok: true }, proof);
    await visit.shot(page, 'flight');
    const door = read().doors[0];
    assert.equal(calls, count);
    assert.equal(door.status, 'pass');
    assert.deepEqual(door.proof, proof);
    assert.equal(door.shots.length, missed ? 0 : 1);
    assert.deepEqual(door.missingShots || [], missed ? ['flight'] : []);
    assert.equal(door.discarded?.length || 0, frames.filter(f => f === blank).length);
    if (missed) assert.deepEqual(readdirSync(out), ['manifest.json']);
    else assert.deepEqual(readFileSync(join(out, 'swarm-flight.png')), visible);
  }
});

test('a held world retries after movement and keeps the key proof even if the cover stays up', async t => {
  for (const stays of [false, true]) {
    const { page, read, visits: [visit] } = fixture(t, ['swarm']);
    let pictures = 0;
    page.screenshot = async ({ path }) => { pictures++; writeFileSync(path, visible); };
    page.evaluate = async () => ({ hold: !pictures || stays, veil: false, tick: 2172 });
    visit.beginFlight(page);
    visit.finish({ ok: true }, proof);
    await visit.shot(page, 'flight');
    const [door] = read().doors;
    assert.equal(pictures, 2);
    assert.equal(door.discarded[0].issue, 'world picture held');
    assert.equal(door.shots.length, stays ? 0 : 1);
    assert.deepEqual(door.missingShots || [], stays ? ['flight'] : []);
    assert.deepEqual(door.proof, proof);
    assert.equal(door.status, 'pass');
  }
});

test('an old flight capture can contain the Loading meter even if the page answered after it cleared', t => {
  const { out } = fixture(t, ['swarm']);
  const path = join(out, 'frame.png');
  const width = 1280, height = 720;
  const data = Buffer.alloc(width * height * 4, 255);
  for (let i = 0; i < data.length; i += 4) data.set([8, 14, 20], i);
  const draw = (step) => {
    for (let y = 377; y < 385; y++) for (let x = 568; x < 712; x++) {
      data.set((x - 568) % step < 2 ? [89, 71, 33] : [8, 14, 20], (y * width + x) * 4);
    }
    writeFileSync(path, PNG.sync.write({ width, height, data }));
    return flightPictureIssue(path, { after: true, hold: false });
  };
  assert.equal(draw(12), 'world picture held');
  assert.equal(draw(10), null, 'a different row of gold dashes stays visible');
  assert.equal(flightPictureIssue(path, { veil: true }), 'loading veil');
  assert.equal(flightPictureIssue(path, { contextLost: true }), 'graphics context lost');
});

test('a blank picture says which screen was up, even when the page was too busy to answer first', async t => {
  const { page, read, visits: [visit] } = fixture(t, ['swarm']);
  const over = { screen: 'crucibleResults', veil: false, phase: 'ended', hull: 0 };
  let asked = 0;
  page.evaluate = async () => { if (!asked++) throw new Error('private stall'); return { ...over }; };
  page.screenshot = async ({ path }) => writeFileSync(path, blank);
  visit.finish({ ok: true }, proof);
  await visit.shot(page, 'flight');
  const door = read().doors[0];
  assert.deepEqual(door.missingShots, ['flight']);
  assert.deepEqual(door.discarded[0].scene, { ...over, after: true });
  assert.doesNotMatch(JSON.stringify(door), /private/);
});

test('a screen that opened between the first answer and a blank picture is still named', async t => {
  const { page, read, visits: [visit] } = fixture(t, ['swarm']);
  const fight = { screen: null, veil: false, phase: 'active', hull: 9 };
  const over = { screen: 'crucibleResults', veil: false, phase: 'ended', hull: 0 };
  let drawn = false;
  page.evaluate = async () => ({ ...(drawn ? over : fight) });
  page.screenshot = async ({ path }) => { drawn = true; writeFileSync(path, blank); };
  visit.finish({ ok: true }, proof);
  await visit.shot(page, 'flight');
  const [drop] = read().doors[0].discarded;
  assert.deepEqual(drop.scene, fight);
  assert.deepEqual(drop.later, over);
});

test('the page names the top screen, the loading veil, the run and the pilot behind a picture', t => {
  const before = ['window', 'document', 'getComputedStyle'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => { for (const [k, d] of before) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const pilot = { hull: 0, pos: { x: 1, z: 2 } };
  put('window', { SF: { state: { mode: 'flight', playerId: 1, run: { wave: 1, phase: 'ended' }, entities: new Map([[1, pilot]]) } } });
  let opacity = '0';
  put('getComputedStyle', () => ({ display: 'block', opacity }));
  let hidden = true;
  put('document', {
    body: { dataset: { kScreen: 'crucibleResults' } },
    getElementById: id => id === 'boot-overlay' ? { classList: { contains: () => hidden } }
      : id === 'gl-canvas' ? { getContext: () => ({ isContextLost: () => true }) }
        : { getAttribute: () => null },
  });
  const scene = readScene();
  assert.equal(scene.screen, 'crucibleResults');
  assert.equal(scene.veil, false);
  assert.equal(scene.hold, false, 'the plate starts invisible during the CSS delay');
  opacity = '0.9';
  assert.equal(readScene().hold, true);
  assert.equal(scene.contextLost, true);
  assert.equal(scene.phase, 'ended');
  assert.equal(scene.hull, 0);
  assert.equal(scene.screensHidden, false);
  hidden = false;
  document.body.dataset.kScreen = '';
  assert.equal(readScene().veil, true);
  assert.equal(readScene().screen, null);
});

test('a nearly flat backing is blank, and dark space behind a thin HUD is a picture', t => {
  const { out } = fixture(t, ['swarm']);
  const path = join(out, 'frame.png');
  const issue = paint => {
    const width = 128, height = 72, data = Buffer.alloc(width * height * 4, 255);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
    writeFileSync(path, PNG.sync.write({ width, height, data }));
    return flightPictureIssue(path);
  };
  assert.equal(issue(() => [4, 7, 11]), 'one color');
  assert.equal(issue(x => (x < 64 ? [4, 7, 11] : [5, 7, 12])), 'one color', 'a shaded half is not a game');
  assert.equal(issue((x, y) => (y === 66 && x > 8 && x < 28 ? [90, 200, 220] : [2, 3, 6])), null);
});

test('a skipped input sample keeps its code without storing a browser error', t => {
  const { read, visits } = fixture(t, ['swarm', 'continue']);
  visits[0].finish({ ok: true, input: { status: 'unattempted', reason: 'world-picture-held' } });
  visits[1].finish({ ok: false, input: { status: 'unavailable', reason: 'private' } });
  assert.equal(read().doors[0].input.reason, 'world-picture-held');
  assert.deepEqual(read().doors[1].input, { status: 'unavailable' });
});

test('an interrupted flight carries the last pose and missing action without page or save details', t => {
  const { read, visits: [visit] } = fixture(t, ['swarm']);
  visit.at('flight');
  visit.interrupted('W movement', { wave: 2, phase: 'ended', tick: 4806, hull: 0, ships: 7,
    x: -2318, z: -2274, saveError: 'private', held: { start: { x: -2202, z: -2272, simTime: 49.4, stop: 'private' } } });
  visit.finish({ ok: false });
  const receipt = read().doors[0];
  assert.deepEqual(receipt.interrupted, { step: 'W movement', wave: 2, phase: 'ended', tick: 4806, hull: 0,
    ships: 7, x: -2318, z: -2274, from: { x: -2202, z: -2272, simTime: 49.4 } });
  assert.equal(receipt.proof, undefined);
  assert.doesNotMatch(JSON.stringify(receipt), /private/);
});

test('a missing picture keeps the pass, a subsequent failure keeps its original PNG and no private error', async t => {
  const { page, read, visits: [first, next, last] } = fixture(t, ['adventure', 'swarm', 'continue']);
  first.finish({ ok: true }, proof);
  await first.shot({ ...page, async screenshot() { throw new Error('screenshot failed'); } }, 'flight');
  next.at('flight');
  assert.equal(read().status, 'partial');
  assert.deepEqual(read().doors.map(d => d.status), ['pass', 'partial', 'partial']);
  assert.deepEqual(read().doors[0].missingShots, ['flight']);
  assert.deepEqual(read().doors[0].shots, []);
  next.finish({ ok: false, why: 'private failure' }, proof);
  assert.equal(read().status, 'fail');
  await next.shot(page, 'failure');
  last.at('reload');
  last.finish({ ok: false, why: 'private save' });
  const result = read();
  assert.equal(result.doors[1].stage, 'verification', 'a shader or page error after movement is still a failure');
  assert.equal(result.doors[1].shots[0].file, 'swarm.png');
  assert.equal(result.doors[2].stage, 'reload');
  assert.equal(result.doors[2].proof, undefined);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

// A stand-in for the launched game: the page answers by asking which function it was handed.
function launched(t, page, { broken = false, blank: black = false, bare = '', hidden = '' } = {}) {
  let clock = 0, screen = 'flight';
  const stages = [], zooms = [], films = [];
  // Each frame the browser draws carries its number in the corner, as evidence/live-powers.mjs asks of the page.
  const log = [];
  const frame = () => {
    const n = log.length + 1, data = Buffer.from([...[n >> 8, n >> 4, n].map(v => (v & 15) * 16 + 8), 255, 8, 98, 206, 255]);
    log.push({ n, at: clock, step: n * 10, x: 905 });
    films.forEach(film => film({ data: PNG.sync.write({ width: 2, height: 1, data }).toString('base64'), sessionId: 1 }));
  };
  const facts = { bomb: 'drift', primed: 'warning', mineArmed: true, chargeOn: true, chargeArmed: true, kills: 3, scars: 1 };
  Object.assign(page, {
    now: () => clock,
    keyboard: { async down() { if (broken) throw Error('gone'); }, async up() {}, async press() {} },
    mouse: { async move() {}, async down() {}, async up() {} },
    context: () => ({ async newCDPSession() { return { on(_, film) { films.push(film); }, async send() {}, async detach() { films.length = 0; } }; } }),
    async waitForTimeout(ms) { clock += ms; frame(); },
    async screenshot({ path }) { clock += 500; writeFileSync(path, black ? blank : visible); },
    workers: () => (broken ? [] : [{ url: () => 'http://localhost/src/core/wholeSimBrowserWorker.js', async evaluate(_, stage) {
      if (Array.isArray(stage)) {
        const [power] = stage, at = { x: 0, z: 0 };
        stages.push(power);
        return power === 'setPower' ? { step: log.length * 10, pilot: at, foes: [8, 7], rocks: [9], crates: [10] } : power === 'follow' ? { from: log.length * 10 }
          : power === 'readPower' ? { seen: {}, alive: 1, of: 2, fastest: 90, held: true, lock: true } : true;
      }
      stages.push(stage);
      if (stage === 'killPilot') screen = page.over;
      if (stage === 'readTrick') return { tick: 21, speed: 300, kick: { tick: 20 }, sling: { tick: 20, grade: 1 }, ram: { tick: 20 } };
      return stage === 'stageFight' ? { ids: { foe: 9 } } : stage === 'readFight' ? facts : true;
    } }]),
    async evaluate(fn, arg) {
      if (broken) throw Error('gone');
      const text = String(fn);
      if (text.includes('film.log.slice')) {
        for (const [step, frames] = arg, to = log.length + frames; step != null ? !(log.at(-1)?.step >= step) : log.length < to;) { clock += 200; frame(); }
        return { log: log.slice(-60), screen, at: arg[4].map(() => ({ x: 400, y: 300 })) };
      }
      if (text.includes('onScreen')) return hidden;
      if (text.includes('worldToScreen')) return { x: -1, z: 0 };
      if (text.includes('top:')) return { speed: 98, top: 100 };
      if (text.includes('camera:zoom')) return void zooms.push(arg);
      if (text.includes('Object.keys(named)')) return bare;
      if (text.includes('ids.every')) return !bare;
      if (text.includes('livingHull')) return { ...facts, scars: 0 };
      if (text.includes('screensHidden')) return { tick: 1, screen };
      if (text.includes('kScreen')) return typeof arg === 'string' ? screen === arg : screen;
      return true;
    },
  });
  return { stages, zooms };
}

test('a passed door adds its staged pictures, names a fact the page lost and keeps a black screen on the record', async t => {
  const { page, read, visits: [visit] } = fixture(t, ['adventure']);
  page.over = 'gameOver';
  const { stages } = launched(t, page, { blank: true });
  visit.finish({ ok: true }, proof);
  await liveMoments(page, 'adventure', visit, page);
  const door = read().doors[0];
  assert.equal(door.status, 'pass');
  assert.deepEqual(stages.filter((s, i) => s !== 'readTrick' && s !== 'handsOff' || s !== stages[i - 1]).filter(s => s !== 'readTrick'),
    ['readyKick', 'kick', 'handsOff', 'windSling', 'letSling', 'handsOff', 'stageMarks', 'readFight', 'stageFight', 'primeBomb', 'readFight', 'runUpAtlas', 'setRow', 'handsOff', 'killPilot']);
  assert.deepEqual(door.shots.map(s => s.file), lookup('adventure').shots.map(s => s + '.png'), 'every indexed name, and no other');
  assert.deepEqual(door.shots[0].staged, { speed: 98, top: 100 });
  const staged = stage => door.shots.find(s => s.stage === stage).staged;
  assert.deepEqual(staged('hull-marks'), { kills: 3, scars: 0, lost: 'scars' });
  assert.deepEqual(staged('sling-1'), { step: 1, speed: 300, grade: 1 });
  assert.equal(door.shots.at(-1).issue, 'one color');
  assert.equal(door.missingShots, undefined);
});

test('a model that never arrives, or a body out of sight, is named under the pictures and costs neither of them', async t => {
  const { page, read, visits: [visit] } = fixture(t, ['adventure']);
  page.over = 'gameOver';
  launched(t, page, { bare: 'hauler charge', hidden: 'mine' });
  visit.finish({ ok: true }, proof);
  await liveMoments(page, 'adventure', visit, page);
  const door = read().doors[0];
  assert.equal(door.missingShots, undefined);
  assert.equal(door.shots.find(s => s.stage === 'ordnance').staged.modelsLoading, 'hauler charge');
  assert.equal(door.shots.find(s => s.stage === 'ordnance').staged.outOfFrame, 'mine');
  assert.ok(door.shots.some(s => s.stage === 'hull-marks'));
});

test('the powers and the swarm are photographed, then Run Over opening and settled', async t => {
  const { page, read, visits: [visit] } = fixture(t, ['swarm']);
  page.over = 'crucibleResults';
  launched(t, page);
  visit.finish({ ok: true }, proof);
  await liveMoments(page, 'swarm', visit, page);
  const files = read().doors[0].shots.map(s => s.file), names = key => lookup(key).shots.map(s => s + '.png');
  assert.deepEqual(files.slice(0, -2).sort(), [...names('powers'), ...names('powers-motion')].sort(), 'every indexed name, and no other');
  assert.deepEqual(files.slice(-2), names('swarm'));
  assert.equal(read().doors[0].missingShots, undefined);
});

test('a game that stops answering costs its extra pictures, never the door or the job', async t => {
  // Was 90 s. The kick, the sling, the ram and the powers came on 31 December, the films of the swarm on 1 January. The job
  // has thirty minutes and took ten to twenty before the films.
  assert.ok(MOMENTS_MS.adventure + MOMENTS_MS.swarm < 480_000, 'both doors together stay under eight minutes');
  for (const [mode, broken] of [['adventure', true], ['swarm', true], ['adventure', false]]) {
    const { page, read, visits: [visit] } = fixture(t, [mode]);
    page.over = 'flight'; // the pilot dies and no screen ever opens
    launched(t, page, { broken });
    visit.finish({ ok: true }, proof);
    await liveMoments(page, mode, visit, page);
    const door = read().doors[0];
    assert.equal(door.status, 'pass');
    const names = [...(mode === 'swarm' ? [...lookup('powers-motion').shots, ...lookup('powers').shots] : []), ...lookup(mode).shots];
    assert.deepEqual(door.missingShots, names.map(s => s.slice(mode.length + 1)).slice(broken ? 0 : 12));
    assert.ok(page.now() <= MOMENTS_MS[mode] + 1000);
  }
  const { page, read, visits: [visit] } = fixture(t, ['continue']);
  await liveMoments(page, 'continue', visit);
  assert.deepEqual(read().doors[0].shots, [], 'Continue stays as short as it was');
});

test('a local timing run or an overlay cannot create attributed CI evidence', () => {
  assert.equal(titleEvidence(null, ['adventure'], {}), null);
  assert.equal(titleEvidence(null, ['adventure'], { ...env, TITLE_TO_FLIGHT_OVERLAY: 'other sources' }), null);
});

test('the existing one or five attempts each publish only pictures and their own manifest, even on failure', () => {
  const job = load(readFileSync(new URL('../.github/workflows/boot.yml', import.meta.url), 'utf8')).jobs.boot;
  assert.equal(job.strategy['fail-fast'], false);
  assert.match(job.strategy.matrix.attempt, /\[1,2,3,4,5\].*\[1\]/);
  const runs = job.steps.filter(step => step.run?.includes('title-to-flight.mjs'));
  assert.equal(runs.length, 1);
  assert.equal(runs[0].env.TITLE_TO_FLIGHT_ATTEMPT, '${{ matrix.attempt }}');
  assert.equal(runs[0].env.DOORS, '${{ inputs.doors }}');
  const upload = job.steps.find(step => step.uses?.startsWith('actions/upload-artifact'));
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with.name, 'title-to-flight-${{ matrix.attempt }}');
  assert.equal(upload.with['include-hidden-files'], true);
  assert.deepEqual(upload.with.path.trim().split('\n'), ['.devshots/title-to-flight/manifest.json', '.devshots/title-to-flight/*.png']);
  assert.ok(upload.with['retention-days'] > 0 && upload.with['retention-days'] <= 7);
});
