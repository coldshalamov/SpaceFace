import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { load } from 'js-yaml';
import { selectWorldStills } from '../scripts/engine/world-stills.mjs';
import { listShotIds } from '../scripts/lib/uiBenchCatalog.mjs';
import { catalog, lookup, pilots, scenes, screens, viewports } from '../scripts/ci/evidence/catalog.mjs';
import { collect, rowsFrom } from '../scripts/ci/evidence/collect.mjs';
import { bootLog, checkoutSha, publishSample, resolveSample } from '../scripts/ci/evidence/github.mjs';
import { describe, formatReport } from '../scripts/ci/evidence/report.mjs';
import { findQuestions, look, parseOptions } from '../scripts/ci/look.mjs';

const sha = '4'.repeat(40);
const stamp = '2026-12-31T03:00:00Z';
const env = { GITHUB_RUN_ID: '33', GITHUB_RUN_ATTEMPT: '2' };
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const file = (dir, name, bytes) => {
  const path = join(dir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
};
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sf-game-evidence-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('shared flights separate the kill payout, the surviving pieces and a command that missed', () => {
  const printed = formatReport({ local: {}, pictures: [], entries: [{ id: 'maw', status: 'pass', results: [
    { phase: 'cleanup', tick: 3194, pilot: 20, awards: [[5, 25]], halves: [], jaw: null, follow: { death: { break: { reason: 'step budget' } } } },
    { wave: 2, ticks: 240, waveDamage: 0, waveShots: 0, minHull: 250, minShield: 10, phase: 'active',
      duel: { tick: 80, pops: [{}, {}], blasts: [{ hit: false }] } },
    { play: 'cross', stuck: [[17, 5, 'ship']], preview: ['cable', 4], pops: [], comparison: true, matches: [] },
  ] }] });
  assert.match(printed, /0 hull halves · no loose jaw · step budget · \+25 Scrap/);
  assert.match(printed, /2 detonation attempts · 0 of 1 blasts hit/);
  assert.match(printed, /preview cable 4 · stuck to ship 5 at tick 17 · no burst · ship check missed/);
});

function source(slot, values = {}) {
  const run = { id: 33, path: '.github/workflows/' + slot.workflow + '.yml', head_sha: sha, event: 'push',
    head_branch: 'foundation/integration', head_repository: { full_name: 'coldshalamov/SpaceFace' },
    status: 'completed', conclusion: 'failure', updated_at: stamp, run_attempt: 2, ...values };
  const art = { id: 416, name: slot.artifact, expired: false, size_in_bytes: 1270, created_at: stamp,
    workflow_run: { id: run.id, head_sha: run.head_sha, head_branch: run.head_branch, repository_id: 56, head_repository_id: 56 } };
  return { run, art };
}

test('the question list and local command search need neither GitHub nor a game', async () => {
  assert.equal(new Set(catalog.map(s => s.id)).size, catalog.length);
  for (const row of screens) for (const shot of row.shots) {
    assert.ok(row.views || listShotIds().includes(shot), shot);
    assert.equal(lookup(shot).part, row.id);
  }
  for (const row of pilots) {
    assert.ok(existsSync(new URL('../test/helpers/' + row.helper + '.mjs', import.meta.url)), row.helper);
    assert.equal(lookup(row.id).artifact, 'game-pilots');
  }
  for (const scene of scenes) for (const id of scene.shots) {
    assert.equal(lookup(id).kind, 'scenes');
    assert.deepEqual(selectWorldStills('show', new Set([id])).map(s => s.id), [id]);
    if (id.startsWith('shop-')) assert.equal(selectWorldStills('check', new Set([id])).length, 0);
  }
  const press = selectWorldStills('show', new Set(scenes.find(s => s.id === 'press').shots));
  assert.deepEqual(press.map(s => s.look.press), [null, 'warning', 'fire']);
  for (const s of press) {
    assert.ok(s.shopPose && s.oneDraw);
    assert.deepEqual([s.tick, s.replay, s.look.pilotAt], [300, 'swarm-r1', press[0].look.pilotAt]);
  }
  assert.match(await look([]), /first-flight/);
  assert.ok((await findQuestions('camera-shake-scope')).some(r => r.id === 'feel' && r.matches?.includes('check-camera-shake-scope')));
  assert.ok((await findQuestions('47a')).some(r => r.group === 'campaign'));
  assert.ok((await findQuestions('market')).some(r => r.id === 'station'));
  assert.ok((await findQuestions('swarm-round-ledger')).some(r => r.tests?.includes('test/swarm-round-ledger.test.mjs')));
  assert.throws(() => parseOptions(['test/../secret.test.mjs']));
  assert.throws(() => parseOptions(['doors', '--attempt=6']));
  assert.throws(() => parseOptions(['doors', '--run=../123']));
  assert.throws(() => parseOptions(['doors', '--branch=topic']));
  assert.throws(() => parseOptions(['../escape']));
  assert.throws(() => parseOptions(['doors', '--offline', '--refresh']));
});

test('a file lookup filters the combined failure list and never infers a pass from silence', t => {
  const dir = temporary(t);
  const a = 'test/battle-core/zones.test.mjs', b = 'test/swarm-round-ledger.test.mjs';
  file(dir, 'all.jsonl', JSON.stringify({ file: a, name: 'test A', message: 'unexpected contact' }) + '\n'
    + JSON.stringify({ file: 'test/zones.test.mjs', name: 'another route' }) + '\n');
  const show = name => formatReport({ ...describe(lookup(name), { dir }), local: { relation: 'unknown' } });
  assert.equal(lookup(a).artifact, 'failures-all');
  assert.match(show(a), /test A\s+unexpected contact/);
  assert.doesNotMatch(show(a), /another route/);
  assert.match(show(b), /cannot confirm/);
  assert.match(show('failures'), /another route/);
});

test('game evidence runs bounded, named recipes and publishes only the intended files', () => {
  const action = load(readFileSync(new URL('../.github/workflows/game-evidence.yml', import.meta.url), 'utf8'));
  assert.deepEqual(action.permissions, { contents: 'read' });
  assert.deepEqual(action.on.push.branches, ['foundation/integration', 'master']);
  assert.deepEqual(action.on.workflow_dispatch.inputs.lane.options, ['usual', 'pilots', 'screens', 'scenes']);
  assert.equal(action.on.pull_request, undefined);
  const job = action.jobs.collect;
  assert.equal(job.strategy['fail-fast'], false);
  assert.ok(job.env.SOURCE_PATHS.split('\n').includes('/tools/agentic/a6OpeningSlice.mjs'),
    'the Adventure raid uses the same helm as the long opening test');
  assert.ok(job.strategy.matrix.lane.includes("github.ref_name == 'foundation/integration' && '[\"pilots\",\"screens\",\"scenes\"]'"));
  assert.ok(job['timeout-minutes'] > 0);
  assert.equal(job.steps.find(s => s.uses?.startsWith('actions/checkout')).with['persist-credentials'], false);
  assert.ok(job.steps.every(s => !s.run?.includes('inputs.')));
  const upload = job.steps.find(s => s.uses?.startsWith('actions/upload-artifact'));
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with['retention-days'], 7);
  for (const path of upload.with.path.trim().split('\n')) assert.match(path, /^scratch\/game-evidence\/(manifest\.json|\*\/(report\.json|rows\.json|(\*\/)?\*\.png))$/);
});

test('worker data preserves actual outcomes, argv and partial progress if a later probe fails', async t => {
  const out = temporary(t);
  const summary = join(temporary(t), 'step_summary');
  t.mock.method(console, 'error', () => {});
  const names = [];
  const result = await collect({ lane: 'pilots', out, sha, env: { ...env, GITHUB_STEP_SUMMARY: summary }, execute(args, lane, key) {
    assert.equal(lane, 'pilots');
    assert.equal(json(join(out, 'manifest.json')).entries[names.length].status, 'running');
    names.push(key);
    if (key === 'delivery') return { status: 0, stdout: '{"wave":12,"seed":4,"play":"tow"}\n{truncated' };
    if (key === 'large-bills') return { status: 0, stdout: '{"wave":17,"seed":4,"play":"gun"}\n{"wave":17,"seed":5,"play":"tow"}' };
    const comparison = pilots.find(p => p.id === key && p.plays);
    if (comparison) return { status: 0, stdout: comparison.plays.map(play =>
      JSON.stringify({ wave: comparison.wave, seed: 4, play, earned: false })).join('\n') };
    return { status: key === 'bomb' ? 1 : 0, stdout: '[save] test profile\n{"wave":2,"alive":false}\n',
      stderr: 'AssertionError [ERR_ASSERTION]: private data\n    at carry (file:///private/test/helpers/swarmBombCarry.mjs:100:12)' };
  } });
  assert.deepEqual(names, pilots.map(p => p.id));
  assert.equal(result.status, 'fail');
  assert.equal(result.entries.find(e => e.id === 'bomb').status, 'fail');
  assert.ok(result.entries.find(e => e.id === 'ace').command.includes('--clear'));
  assert.equal(result.entries.find(e => e.id === 'delivery').status, 'fail');
  assert.equal(json(join(out, 'delivery', 'rows.json')).length, 1);
  assert.match(result.entries.find(e => e.id === 'large-bills').problem, /same-seed R17/);
  assert.equal(result.entries.find(e => e.id === 'wasp-wall').status, 'pass', 'two complete flights can miss the award');
  assert.deepEqual(json(join(out, 'chain-gang', 'rows.json')).map(r => r.play), ['gun', 'swing']);
  const failure = describe(lookup('bomb'), { dir: out, run: 33, runAttempt: 2, runSha: sha });
  assert.equal(failure.entries[0].problem, 'assertion at test/helpers/swarmBombCarry.mjs:100');
  assert.doesNotMatch(JSON.stringify(result), /private/);
  const printed = formatReport({ ...failure, local: { relation: 'unknown' } });
  assert.match(printed, /Ran node --import=.*swarmBombCarry\.mjs/);
  assert.match(printed, /group fail/);
  assert.equal(result.entries.at(-1).status, 'pass');
  const report = describe(lookup('big-delay'), { dir: out, run: 33, runAttempt: 2, runSha: sha });
  assert.ok(report.entries[0].command.includes('--big') && report.entries[0].command.includes('--turn-after=23'));
  assert.deepEqual(report.entries[0].results, [{ wave: 2, alive: false }]);
  assert.equal(report.capture, 'fail');
  assert.equal(report.entries[0].status, 'pass');
  const compare = parseOptions(['bomb', 'aim', 'bomb', '--run=33']).slot;
  const pair = describe(compare, { dir: out, run: 33, runAttempt: 2, runSha: sha });
  assert.deepEqual(pair.entries.map(e => [e.id, e.status]), [['bomb', 'fail'], ['aim', 'pass']]);
  assert.equal(formatReport({ ...pair, local: {} }).split('"alive":false').length, 3);
  assert.throws(() => parseOptions(['aim', 'swarm']), /named pilots/);
  assert.throws(() => describe({ ...compare, parts: ['aim', 'newer'] },
    { dir: out, run: 33, runAttempt: 2, runSha: sha }), /no newer/);
  assert.match(readFileSync(summary, 'utf8'), /look.mjs pilots --run=33/);
  assert.deepEqual(rowsFrom('human line\n{truncated\n {"ok":true}\n'), [{ ok: true }]);
  await assert.rejects(() => collect({ lane: 'pilots', out, sha }), /already in use/);
  await assert.rejects(() => collect({ lane: 'toString', out, sha }));
  assert.throws(() => describe(lookup('bomb'), { dir: out, run: 33, runAttempt: 1, runSha: sha }), /does not match/);
  assert.throws(() => describe(lookup('bomb'), { dir: out, run: 33, runAttempt: 2, runSha: '8'.repeat(40) }), /does not match/);
});

test('Actions overlaps exactly two independent pilots and keeps one ordered result per question', async t => {
  const out = temporary(t), started = [], finished = [];
  let active = 0, peak = 0;
  const data = await collect({ lane: 'pilots', out, sha, env: { ...env, GITHUB_ACTIONS: 'true' },
    async execute(args, lane, key) {
      started.push(key);
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setImmediate(resolve));
      if (key === pilots[0].id) await new Promise(resolve => setImmediate(resolve));
      active--;
      finished.push(key);
      const item = pilots.find(p => p.id === key);
      return { status: 0, stdout: (item.plays || ['control']).map(play =>
        JSON.stringify({ wave: item.wave, seed: 9, play })).join('\n') };
    },
  });
  assert.equal(peak, 2);
  assert.equal(finished[0], pilots[1].id);
  assert.deepEqual(started, pilots.map(p => p.id));
  assert.equal(data.status, 'pass');
  assert.deepEqual(json(join(out, 'manifest.json')).entries.map(e => e.id), started);
});

test('the wreck holds are drawn by their own bench page', async () => {
  const { recipe } = await import('../scripts/ci/evidence/collect.mjs');
  const row = screens.find(r => r.id === 'holds'), hall = screens.find(r => r.id === 'hall');
  assert.ok(recipe('screens', row, 'out').includes('--page=hold-bench'));
  assert.ok(!recipe('screens', hall, 'out').some(arg => arg.startsWith('--page')));
  const page = readFileSync(new URL('../tools/hold-bench.js', import.meta.url), 'utf8');
  for (const view of row.views) assert.match(page, new RegExp("^ {2}'?" + view + "'?: \\{ sector:", 'm'));
  assert.equal(lookup('ward-nine-dive').part, 'holds');
  assert.equal(lookup('orcus-tide').part, 'frontier');
});

test('one picture question selects only its two sizes, missing images make a partial capture visible', async t => {
  const out = temporary(t);
  const result = await collect({ lane: 'screens', out, sha, env, execute(args, lane, key) {
    if (key === 'hall' || key === 'holds' || key === 'creature') return { status: 1 };
    const dir = args.find(arg => arg.startsWith('--out=')).slice(6);
    const shots = args.find(arg => arg.startsWith('--shot=')).slice(7).split(',');
    const cells = [];
    for (const shot of shots) for (const view of viewports) {
      cells.push({ id: shot });
      if (shot === 'pause' && view === viewports[1]) continue;
      file(dir, view + '/' + shot + '.png', 'test');
    }
    file(dir, 'report.json', JSON.stringify({ gameBoots: 0, ok: true, cells }));
    return { status: 0 };
  } });
  const sample = { dir: out, run: 33, runAttempt: 2, runSha: sha };
  assert.equal(result.status, 'fail');
  assert.deepEqual(describe(lookup('station-market'), sample).pictures.sort(),
    viewports.map(view => 'station/' + view + '/station-market.png').sort());
  const menu = describe(lookup('menus'), sample);
  assert.equal(menu.entries[0].status, 'fail');
  assert.deepEqual(menu.entries[0].missing, [viewports[1] + '/pause.png']);
});

test('world replay copies only indexed pictures from its renderer folder', async t => {
  const out = temporary(t);
  const source = temporary(t);
  file(source, 'other.png', 'not a registered shot');
  const result = await collect({ lane: 'scenes', out, sha, env, source, execute(args) {
    assert.equal(args[1], 'show');
    assert.ok(args.includes('--evidence'));
    const ids = new Set(['boss-iron-maw-t800', 'maw-jaw']);
    const [boss, jaw] = selectWorldStills('show', ids, { evidence: true });
    assert.equal(boss.oneDraw, true);
    assert.equal(jaw.stage, 'maw-jaw');
    assert.ok(!selectWorldStills('show', ids)[0].oneDraw);
    assert.ok(!selectWorldStills('check', ids, { evidence: true })[0].oneDraw);
    const shots = args[2].slice('--only='.length).split(',');
    for (const shot of shots) file(source, shot + '.png', PNG.sync.write({
      width: 2, height: 1, data: Buffer.from([4, 7, 11, 255, 8, 98, 206, 255]),
    }));
    const stdout = shots[0] + ': pop a n=12 settled=false frames=20 draw: 1 fallbacks=2 ms={}\n'
      + shots.map(shot => shot + ': pop ab n=12 settled=true frames=30 draw: 1 fallbacks=0 ms={}').join('\n');
    return { status: 0, stdout };
  } });
  assert.equal(result.status, 'pass');
  const report = describe(lookup('shop-strike'), { dir: out, run: 33, runAttempt: 2, runSha: sha });
  assert.deepEqual(report.pictures, ['press/shop-strike.png']);
  assert.equal(report.entries[0].frames.length, 3);
  assert.ok(!report.files.some(f => f.endsWith('other.png')));
});

test('a missing staged jaw names the failed decision without copying the runner stack', async t => {
  const source = temporary(t), out = temporary(t);
  const { entries } = await collect({ lane: 'scenes', source, out, sha, env, execute() {
    return { status: 1, stdout: 'maw-jaw: ERROR page.evaluate: Error: No loose Maw jaw (no clear space) at /private' };
  } });
  assert.equal(entries[0].problem, 'no Maw jaw · no clear space');
  assert.equal(entries[1].problem, 'incomplete');
  assert.doesNotMatch(JSON.stringify(entries), /private/);
});

test('a slow world renderer shares the job deadline and cannot hand in a blank or truncated picture', async t => {
  const source = temporary(t), out = temporary(t);
  let time = 0;
  const limits = [];
  const { entries } = await collect({ lane: 'scenes', source, out, sha, env, now: () => time,
    execute(args, lane, id, minutes) {
      limits.push(minutes);
      time += minutes * 60_000;
      if (id === 'world') {
        file(source, 'maw-jaw.png', PNG.sync.write({ width: 2, height: 1, data: Buffer.alloc(8, 100) }));
        file(source, 'boss-iron-maw-t800.png', 'broken');
        file(source, 'foundry-r12-t300.png', PNG.sync.write({
          width: 2, height: 1, data: Buffer.from([4, 7, 11, 255, 8, 98, 206, 255]),
        }));
      }
      return { status: null, error: { code: 'ETIMEDOUT' },
        stdout: 'foundry-r12-t300: pop abc n=10 settled=true frames=60 draw: 1 fallbacks=0 ms={}\n' };
    } });
  assert.deepEqual(limits, [17, 7]);
  assert.deepEqual(entries.map(e => [e.id, e.status, e.problem]), [['world', 'fail', 'time limit'], ['press', 'fail', 'time limit'],
    ['frontier', 'fail', 'not started, the items before it used its time']]);
  assert.deepEqual(entries[0].pictures, ['world/foundry-r12-t300.png']);
  assert.deepEqual(entries[0].frames, [{ shot: 'foundry-r12-t300', settled: true, fallbacks: 0 }]);
  assert.deepEqual(entries[0].discarded.map(d => d.issue).sort(), ['one color', 'unreadable']);
  assert.equal(existsSync(join(out, 'world/maw-jaw.png')), false);
});

test('every group gets first use of the scenes deadline with stable report order', async t => {
  for (const [number, first] of [['7', 'world'], ['8', 'frontier'], ['9', 'press'], ['10', 'world']]) {
    const ran = [], { entries } = await collect({ lane: 'scenes', source: temporary(t), out: temporary(t), sha,
      env: { ...env, GITHUB_RUN_NUMBER: number }, execute(args, lane, id) { ran.push(id); return { status: 1 }; } });
    assert.equal(ran[0], first);
    assert.deepEqual([...ran].sort(), ['frontier', 'press', 'world']);
    assert.deepEqual(entries.map(e => e.id), ['world', 'press', 'frontier'], 'the report keeps one order');
  }
});

test('five Continue flights use one checkout and require a real forward leg on every attempt', async t => {
  const cache = temporary(t), slot = lookup('continue');
  const { run, art } = source(slot, { conclusion: 'success', event: 'workflow_dispatch' });
  const artifacts = [1, 2, 3, 4, 5].map(n => ({ ...art, id: 500 + n, name: 'title-to-flight-' + n }));
  let requests = 0;
  const proof = { key: 'KeyW', x: 1, z: 9, simTime: 10, end: { x: 1, z: 80, simTime: 11 } };
  const save = (dir, attempt, row, runAttempt = 2) => file(dir, 'manifest.json', JSON.stringify({
    schema: 1, sha, runId: '33', runAttempt, attempt, capturedAt: stamp, status: row.status,
    doors: [{ mode: 'continue', ...row, shots: [] }],
  }));
  const services = { root: cache, cache, client: {
    api(path) { requests++; return path.includes('artifacts') ? { artifacts } : run; },
    download(id, name, dir) { save(dir, Number(name.at(-1)), { status: 'pass', proof }); },
  } };
  const args = ['continue', '--run=33', '--attempt=all'];
  const read = async () => JSON.parse(await look([...args, '--json'], services));
  assert.throws(() => parseOptions(['continue', '--attempt=all']), /run/);
  assert.throws(() => parseOptions(['swarm', '--run=33', '--attempt=all']), /continue/);
  const all = await read();
  assert.equal(requests, 2);
  assert.equal(all.status, 'pass');
  assert.equal(all.passed, 5);
  assert.equal(all.attempts[4].distance, 71);
  assert.match(await look([...args, '--offline'], services), /5\/5 proved/);
  const last = join(cache, '505');
  save(last, 5, { status: 'pass', proof: { ...proof, end: { ...proof.end, z: 9 } } });
  assert.equal((await read()).status, 'unknown', 'a stationary pilot cannot count');
  save(last, 5, { status: 'pass', proof }, 1);
  assert.equal((await read()).passed, 4, 'a stale attempt cannot fill the gap');
  save(last, 5, { status: 'fail', interrupted: { step: 'W movement' } });
  assert.equal((await read()).status, 'fail');
  rmSync(join(last, 'manifest.json'));
  assert.equal((await read()).status, 'unknown');
});

test('a retained boot picture belongs to its exact route, checkout, run and matrix attempt', t => {
  const dir = temporary(t);
  const sample = { dir, run: 33, runAttempt: 2, runSha: sha };
  file(dir, 'manifest.json', JSON.stringify({ schema: 1, sha, runId: '33', runAttempt: 2, attempt: 4,
    capturedAt: stamp, status: 'partial', doors: [
      { mode: 'swarm', status: 'pass', proof: { key: 'KeyW' }, shots: [{ stage: 'flight', file: 'swarm-flight.png' }] },
      { mode: 'continue', status: 'fail', shots: [{ stage: 'title', file: 'continue-title.png' }],
        stopped: [{ x: 1401.5, z: -375.5, bodies: [{ what: 'place_parts_rack', fixed: true, distance: 12.9, ahead: 12.8, right: 1.4 }] }] },
    ] }));
  file(dir, 'swarm-flight.png', PNG.sync.write({
    width: 4, height: 4, data: Buffer.alloc(64, 0xff),
  }));
  file(dir, 'continue.png', 'test');
  const swarm = describe(lookup('swarm'), sample, 4);
  assert.deepEqual(swarm.pictures, []);
  assert.deepEqual(swarm.doors[0].missingShots, ['flight']);
  assert.equal(swarm.doors[0].discarded[0].issue, 'one color');
  assert.equal(swarm.doors[0].status, 'pass');
  const report = describe(lookup('continue'), sample, 4);
  assert.deepEqual(report.pictures, ['continue.png']);
  assert.deepEqual(report.doors[0].missingShots, ['title']);
  assert.equal(report.doors[0].status, 'fail');
  assert.match(formatReport({ ...report, local: { relation: 'unknown' } }),
    /FAULT · W held and the ship stopped at 1401\.5, -375\.5: place_parts_rack \(fixed\) 12\.9 WU away/);
  assert.throws(() => describe(lookup('doors'), sample, 2), /attempt/);
  assert.throws(() => describe(lookup('adventure'), sample, 4), /did not record/);
});

test('a staged picture is found by its own name, with what the page knew and what was wrong with it', t => {
  const dir = temporary(t);
  file(dir, 'manifest.json', JSON.stringify({ schema: 1, sha, runId: '33', runAttempt: 2, attempt: 1, capturedAt: stamp, status: 'pass', doors: [
    { mode: 'adventure', status: 'pass', stage: 'flight', laterErrors: 2, shots: [
      { stage: 'ordnance', file: 'adventure-ordnance.png', staged: { kills: 3, lost: 'scars' } },
      { stage: 'ship-lost', file: 'adventure-ship-lost.png', staged: {}, issue: 'one color', scene: { screen: 'gameOver' } }] }] }));
  for (const name of ['adventure-ordnance.png', 'adventure-ship-lost.png']) file(dir, name, 'picture');
  const data = describe(lookup('adventure-ordnance'), { dir, run: 33, runAttempt: 2, runSha: sha }, 1);
  assert.deepEqual(data.pictures, ['adventure-ordnance.png']);
  data.local = { relation: 'same commit' };
  const text = formatReport(data);
  assert.match(text, /Staged adventure-ordnance\.png · kills 3, lost scars/);
  assert.match(text, /Staged adventure-ship-lost\.png · ONE COLOR · gameOver on top/);
  assert.match(text, /2 page errors after the pass/);
});

test('a legacy success with no artifact beats a stale failure screenshot and cannot invent an input measurement', t => {
  const slot = lookup('swarm');
  const { run } = source(slot, { conclusion: 'success' });
  const log = stamp + ' ok   swarm: title to flight in 33 s, no page errors, 68 shader programs, 211 textures, 4908 requests\n'
    + stamp + ' Swarm input (software graphics): {"status":"unattempted","reason":"world-picture-held"}';
  const client = {
    api(path) {
      if (path.startsWith('workflows/boot.yml')) return { workflow_runs: [{ ...run, id: 34, status: 'in_progress' }, run, { ...run, id: 32 }] };
      if (path.startsWith('runs/33/artifacts')) return { artifacts: [] };
      if (path.startsWith('runs/33/jobs')) return { jobs: [{ id: 1, run_attempt: 2, name: 'boot (1)' }] };
      assert.fail(path);
    },
    log: () => log,
  };
  const sample = resolveSample(slot, {}, { cache: temporary(t), client });
  const report = describe(slot, sample);
  assert.equal(sample.pending, 34);
  assert.equal(sample.run, 33);
  assert.deepEqual(report.pictures, []);
  assert.equal(report.doors.length, 1);
  assert.equal(report.doors[0].input.status, 'unattempted');
  assert.match(formatReport({ ...report, local: { relation: 'unknown' } }), /No picture/);
  assert.deepEqual(bootLog('job failed before navigation'), []);
});

test('brief Windows locks retry the handoff and permanent file errors surface', () => {
  const codes = ['EPERM', 'EACCES', 'EBUSY'];
  let calls = 0;
  publishSample('stage', 'final', (source, dest) => {
    assert.deepEqual([source, dest], ['stage', 'final']);
    const code = codes[calls++];
    if (code) throw Object.assign(Error(code), { code });
  });
  assert.equal(calls, 4);
  assert.throws(() => publishSample('stage', 'final', () => {
    throw Object.assign(Error('missing'), { code: 'ENOENT' });
  }), /missing/);
});

test('a pinned copy also serves offline readers and failures leave no claim or partial data', t => {
  const cache = temporary(t), slot = lookup('pilots');
  const { run, art } = source(slot);
  let ready = false;
  const client = {
    api(path) { return path.includes('artifacts') ? { artifacts: [art] } : run; },
    download(id, name, dir) {
      file(dir, 'manifest.json', '{}');
      if (!ready) throw Error('interrupted');
    },
  };
  const local = { cache, client: {} };
  const pin = { run: run.id, branch: run.head_branch };
  assert.throws(() => resolveSample(slot, pin, { cache, client }), /interrupted/);
  assert.equal(existsSync(join(cache, art.id + '.fetching')), false);
  assert.equal(existsSync(join(cache, String(art.id))), false);
  ready = true;
  const copy = resolveSample(slot, pin, { cache, client });
  assert.equal(resolveSample(slot, { offline: true }, local).dir, copy.dir);
  assert.equal(resolveSample(slot, { offline: true, run: run.id }, local).run, run.id);
  assert.throws(() => resolveSample(slot, { offline: true, run: run.id + 1 }, local), /No local/);
  assert.throws(() => resolveSample(slot, { offline: true, branch: 'master' }, local), /No local/);
});

test('offline boot prefers a complete push over a newer pinned Continue visit', t => {
  const cache = temporary(t), slot = lookup('doors');
  const services = { cache, client: {} };
  for (const [run, event] of [[33, 'push'], [34, 'workflow_dispatch']]) {
    file(cache, 'title-to-flight-1-any-' + run + '.json', JSON.stringify({
      artifact: 'title-to-flight-1', run, event, branch: 'foundation/integration',
    }));
  }
  assert.equal(resolveSample(slot, { offline: true }, services).run, 33);
  assert.equal(resolveSample(slot, { offline: true, run: 34 }, services).run, 34);
});

test('overview keeps different builds apart, shows the last real shot and survives a missing job', async t => {
  const cache = temporary(t), services = { cache, root: cache, client: {} };
  const save = (key, id, rev, report) => {
    const artifact = lookup(key).artifact;
    const meta = { artifact, artifactId: id, run: id, runAttempt: 1, runSha: rev, sha: rev,
      branch: 'foundation/integration', checkedAt: stamp, url: 'https://github.com/coldshalamov/SpaceFace/actions/runs/' + id };
    file(cache, artifact + '-any-latest.json', JSON.stringify(meta));
    file(cache, id + '/manifest.json', JSON.stringify({ schema: 1, runId: id, runAttempt: 1,
      capturedAt: stamp, sha: rev, lane: key, ...report }));
  };
  const doorAlias = lookup('doors').artifact + '-any-';
  for (const id of [99, 100]) {
    save('doors', id, 'd'.repeat(40), { attempt: 1, status: 'pass', doors: [
      { mode: 'swarm', status: 'pass', proof: { key: 'KeyW' },
        shots: [{ stage: 'flight', file: 'swarm-flight.png', scene: { hold: id === 100 } }] },
    ] });
    file(cache, id + '/swarm-flight.png', PNG.sync.write({
      width: 2, height: 1, data: Buffer.from([4, 7, 11, 255, 8, 98, 206, 255]),
    }));
    file(cache, doorAlias + id + '.json', readFileSync(join(cache, doorAlias + 'latest.json')));
  }
  save('doors', 101, sha, { attempt: 1, status: 'partial', doors: [
    { mode: 'swarm', status: 'fail', interrupted: { wave: 2, step: 'W movement' },
      shots: [{ stage: 'draft', file: 'swarm-draft.png' }, { stage: 'failure', file: 'missing.png' }] },
  ] });
  file(cache, '101/swarm-draft.png', 'picture');
  save('pilots', 102, 'a'.repeat(40), { status: 'partial', entries: [
    { id: 'aim', status: 'pass', file: 'aim/rows.json', rows: 2 }, { id: 'maw', status: 'fail' },
  ] });
  file(cache, '102/aim/rows.json', '[{},{}]');
  save('scenes', 103, 'b'.repeat(40), { status: 'fail', entries: [
    { id: 'world', status: 'fail', frames: [{ shot: 'maw-jaw', settled: true, fallbacks: 0 },
      { shot: 'boss-iron-maw-t800', settled: true, fallbacks: 2 }] },
  ] });
  for (const shot of ['maw-jaw', 'boss-iron-maw-t800', 'foundry-r12-t300']) file(cache, '103/world/' + shot + '.png', 'picture');
  const lines = await look(['overview', '--offline'], services);
  assert.match(lines, /swarm · fail · R2 · waiting for W movement · draft · swarm-draft.png/);
  assert.doesNotMatch(lines, /missing.png/);
  assert.match(lines, /1\/2 groups passed · 2 observations · check maw/);
  assert.match(lines, /screens · unavailable/);
  const [doors, pilots, screens, worlds] = JSON.parse(await look(['overview', '--offline', '--json'], services));
  assert.deepEqual(worlds.examples, ['world/maw-jaw.png']);
  assert.equal(worlds.diagnostic, 2);
  assert.doesNotMatch(lines, /boss-iron-maw-t800|foundry-r12-t300/);
  assert.equal(doors.sha, sha);
  assert.equal(doors.routes[0].picture, 'swarm-draft.png');
  assert.equal(doors.routes[0].status, 'fail');
  assert.equal(doors.earlier.run, 99, 'skip a covered picture even on a successful run');
  assert.deepEqual(doors.earlier.examples, ['swarm-flight.png']);
  assert.match(lines, /Earlier pictures only · d{12}/);
  assert.equal(pilots.sha, 'a'.repeat(40));
  assert.match(screens.unavailable, /No local copy/);
  const alias = lookup('scenes').artifact + '-any-';
  file(cache, alias + '103.json', readFileSync(join(cache, alias + 'latest.json')));
  save('scenes', 104, 'c'.repeat(40), { status: 'fail', entries: [{ id: 'world', status: 'fail', frames: [] }] });
  const latest = JSON.parse(await look(['overview', '--offline', '--json'], services)).at(-1);
  assert.equal(latest.run, 104);
  assert.equal(latest.pictures, 0);
  assert.equal(latest.earlier.run, 103);
  assert.deepEqual(latest.earlier.examples, ['world/maw-jaw.png']);
  assert.match(await look(['overview', '--offline'], services), /Earlier pictures only · b{12}/);
  const asked = await look(['maw-jaw', '--offline'], services);
  assert.match(asked, /No picture for this question\.[^]*Earlier pictures only · b{12}[^]*world\/maw-jaw\.png/);
  assert.doesNotMatch(await look(['foundry-r12-t300', '--offline'], services), /Earlier/, 'a frame that never finished loading is not offered');
  await assert.rejects(look(['overview', '--run=101'], services), /Pin a single topic/);
});

test('two agents opening different pilots share one complete download', async t => {
  const cache = temporary(t), { run, art } = source(lookup('pilots'));
  const counts = new Int32Array(new SharedArrayBuffer(8));
  const reader = async () => {
    const { parentPort, workerData } = await import('node:worker_threads');
    const { readFileSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { cache, run, art, slot, counts, moduleUrl } = workerData;
    const { resolveSample } = await import(moduleUrl);
    const client = {
      api(path) {
        if (!path.includes('artifacts')) return run;
        // Both readers see the same artifact before either can publish it.
        if (Atomics.add(counts, 0, 1) === 0) Atomics.wait(counts, 0, 1, 5000);
        else Atomics.notify(counts, 0);
        return { artifacts: [art] };
      },
      download(id, name, dir) {
        Atomics.add(counts, 1, 1);
        const path = join(dir, 'manifest.json');
        writeFileSync(path, 'partial');
        Atomics.wait(counts, 1, 1, 160);
        writeFileSync(path, 'complete');
      },
    };
    const sample = resolveSample(slot, { run: run.id }, { cache, client });
    parentPort.postMessage(readFileSync(join(sample.dir, 'manifest.json'), 'utf8'));
  };
  const moduleUrl = new URL('../scripts/ci/evidence/github.mjs', import.meta.url).href;
  const read = id => new Promise((resolve, reject) => {
    const workerData = { cache, run, art, slot: lookup(id), counts, moduleUrl };
    const worker = new Worker('(' + reader + ')()', { eval: true, execArgv: [], workerData });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => reject(Error('reader exited without a result (' + code + ')')));
  });
  assert.deepEqual(await Promise.all(['bomb', 'aim'].map(read)), ['complete', 'complete']);
  assert.deepEqual([...counts], [2, 1]);
  assert.equal(existsSync(join(cache, art.id + '.fetching')), false);
});

test('artifact lookup rejects expired, forked, PR and wrong-job samples, reuses a download and honors offline', t => {
  const slot = lookup('motion-blood');
  const { run, art } = source(slot, { event: 'workflow_dispatch' });
  let downloads = 0;
  const log = stamp + ' [command]/usr/bin/git log -1 --format=%H\n' + stamp + ' ' + '7'.repeat(40) + '\n';
  const candidate = id => ({ ...art, id, workflow_run: { ...art.workflow_run, id } });
  const client = {
    api(path) {
      if (path.startsWith('artifacts?name=motion-blood')) return { artifacts: [
        { ...art, expired: true }, { ...art, workflow_run: { ...art.workflow_run, head_repository_id: 5 } },
        candidate(48), candidate(42), art,
      ] };
      if (path === 'runs/48') return { ...run, id: 48, event: 'pull_request' };
      if (path === 'runs/42') return { ...run, id: 42, path: '.github/workflows/other.yml' };
      if (path === 'runs/33') return run;
      if (path.startsWith('runs/33/jobs')) return { jobs: [{ name: 'draw (blood)', id: 899, run_attempt: 2 }] };
      assert.fail(path);
    },
    log: () => log,
    download(id, name, dir) {
      assert.equal(id, 33);
      assert.equal(name, 'motion-blood');
      downloads++;
      file(dir, 'motion-blood.png', 'test');
    },
  };
  const cache = temporary(t);
  const one = resolveSample(slot, {}, { cache, client });
  assert.equal(one.sha, '7'.repeat(40), 'actual checkout can differ from dispatch');
  assert.equal(checkoutSha(log + log), null);
  assert.equal(checkoutSha('no checkout'), null);
  const two = resolveSample(slot, {}, { cache, client: {} });
  assert.equal(two.cached, true);
  const later = { cache, client, now: Date.now() + 600_000 };
  assert.equal(resolveSample(slot, { offline: true }, later).dir, one.dir);
  assert.equal(resolveSample(slot, { run: 33, offline: true }, { cache, client: {} }).dir, one.dir);
  assert.equal(resolveSample(slot, { refresh: true }, later).dir, one.dir);
  assert.equal(downloads, 1);
  assert.throws(() => resolveSample(slot, { run: 42 }, later), /another source/);
  assert.throws(() => resolveSample(slot, { run: 48 }, later), /another source/);
  assert.throws(() => resolveSample(slot, { branch: 'master', offline: true }, later), /No local/);
});

test('one named check reads its own output and refuses a stale job assignment', async t => {
  const cache = temporary(t), dir = join(cache, '416');
  const id = 'check-camera-shake-scope';
  const report = { group: 'feel', ok: false, commandCount: 2, results: [
    { id, command: 'node camera.mjs', ok: true, durationMs: 37, stdoutTail: 'two camera views' },
    { id: 'another', ok: false, stderrTail: 'a different problem' },
  ] };
  const sample = { artifactId: 416, checkedAt: stamp, runSha: sha, sha, run: 33, conclusion: 'failure' };
  file(cache, 'check-report-feel-any-33.json', JSON.stringify(sample));
  file(dir, 'run/report.json', JSON.stringify(report));
  file(dir, 'run/' + id + '.log', 'a full log');
  const read = () => look([id, '--offline', '--run=33'], { cache, root: cache });
  const text = await read();
  assert.match(text, /capture pass/);
  assert.match(text, /two camera views/);
  assert.match(text, /37 ms/);
  assert.match(text, /Full log run\/check-camera-shake-scope.log/);
  assert.doesNotMatch(text, /a different problem/);
  report.results[0] = { id, ok: false, stderrTail: 'expected movement' };
  file(dir, 'run/report.json', JSON.stringify(report));
  assert.match(await read(), /expected movement/);
  report.results[0].id = 'moved';
  file(dir, 'run/report.json', JSON.stringify(report));
  await assert.rejects(read(), /No unique result/);
  await assert.rejects(look(['made-up-check-no-match', '--offline'], { cache }), /--find=/);
});

test('a passing check group stays separate from a failing workflow, and cannot impersonate a missing shard', t => {
  const dir = temporary(t);
  const sample = { dir, conclusion: 'failure' };
  const report = { group: 'sim', shard: { index: 2, total: 4 }, ok: true, commandCount: 1, results: [{ id: 'one', ok: true }] };
  file(dir, '2026-01-01T12-33-00Z/report.json', JSON.stringify(report));
  const evidence = describe(lookup('sim-2'), sample);
  assert.equal(evidence.conclusion, 'failure');
  assert.equal(evidence.capture, 'pass');
  assert.throws(() => describe(lookup('sim-1'), sample), /mismatched/);
});
