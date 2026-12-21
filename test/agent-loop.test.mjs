// Fast, dependency-free regressions. Browser doubles prove lifecycle/reporting, NOT visual quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { parseOptions, failureKey, insideRoot, aggregateRows } from '../scripts/lib/agentLoopPlan.mjs';
import { OWNER_CASES, ownersForFile, planForFiles, selectOwnerCases, tierCases, validateOwnerCases } from '../scripts/test-kit/ownerCases.mjs';
import { summarizeTrace, compareHandling, handlingHtml } from '../scripts/lib/labTraceReport.mjs';
import { parseBenchArgs, runUiBenchBatch } from '../scripts/lib/uiBenchBatch.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
function temp(t) { const dir = mkdtempSync(join(tmpdir(), 'sf-loop-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
const sample = (tick, x = tick, vx = 1, rot = 0) => ({ tick, playerX: x, playerZ: 0, playerVelX: vx, playerVelZ: 0, playerRot: rot });
const traced = trace => ({ trace, scenarioId: 'test', seed: 47, scenarioDigest: 'scenario', inputDigest: 'input', evidenceClass: 'focused-fixture' });

for (const args of [['--bad'], ['--runs'], ['--runs', '--trace'], ['--trace=true'], ['--runs=1', '--runs=2']]) {
  test(`reject malformed options ${args.join(' ')}`, () => assert.throws(() => parseOptions(args, { runs: 'value', trace: 'boolean' })));
}
test('options support equals, whitespace, positional and declared repeatable arguments', () => {
  const p = parseOptions(['--runs=3', 'flight', '--shot', 'pause', '--shot=settings'], { runs: 'value', shot: 'list' });
  assert.equal(p.options.runs, '3'); assert.deepEqual(p.options.shot, ['pause', 'settings']); assert.deepEqual(p.positional, ['flight']);
});
test('planner names unmapped paths instead of claiming coverage', () => {
  const p = planForFiles(['src/data/novel.js', 'styles/pause.css']);
  assert.deepEqual(p.unmapped, ['src/data/novel.js']); assert.equal(p.gameBoots, 0); assert.equal(p.nonPromoting, true);
  assert.match(p.unresolved.join(' '), /not silently covered/);
});
test('empty/doc plans never request a game boot', () => {
  assert.equal(planForFiles([]).advice.length, 0);
  assert.deepEqual(planForFiles(['docs/A.md']).advice.map(a => a.command), ['git diff --check']);
});
// Rule (front door, 12-13): builders boot nothing; wiring is tested through the live producer and the
// lead boots the landed batch once. The planner must never order a builder onto the public route.
test('runtime and asset changes test the live producer and leave the boot to the lead', () => {
  for (const path of ['src/runtime/createAuthoritativeRuntime.js', 'assets/ships/render.glb', 'electron/main.cjs']) {
    const plan = planForFiles([path]);
    assert.deepEqual(plan.advice.map(a => a.id), ['wiring']);
    assert.equal(plan.gameBoots, 0);
    assert.match(plan.unresolved.join(' '), /live producer/);
    assert.match(plan.unresolved.join(' '), /lead boots/);
    assert.doesNotMatch(plan.unresolved.join(' ') + plan.advice[0].reason, /public route|public-route|player-truth/);
  }
});
test('renderer, input, simulation and docs changes select focused headless owner cases from one table', () => {
  const samples = {
    renderer: ['src/render/renderer.js', 'styles/hud.css'],
    input: ['src/input/textEntry.js', 'src/core/inputCapture.js'],
    simulation: ['src/sim/step.js', 'src/systems/flightV3.js'],
    docs: ['docs/ARCHITECTURE.md'],
  };
  for (const [owner, paths] of Object.entries(samples)) {
    const selection = selectOwnerCases(paths);
    assert.ok(selection.cases.length > 0, owner);
    assert.equal(selection.gameBoots, 0, owner);
    assert.equal(selection.unmapped.length, 0, owner);
    assert.ok(selection.cases.every(item => item.boot === false && item.focus === true), owner);
    assert.ok(selection.cases.every(item => !/ui-bench|check:playable|game-lock/.test(item.command)), owner);
    assert.ok(selection.cases.length < OWNER_CASES.length, `${owner} must not select the whole suite`);
    assert.ok(selection.risk && ['low', 'normal', 'high'].includes(selection.risk), owner);
    assert.ok(selection.tests.every(file => existsSync(join(ROOT, file))), owner);
    // Calling with duplicate paths or through the CLI plan gives the same cases.
    assert.deepEqual(selectOwnerCases([...paths, ...paths]).cases, selection.cases);
    const plan = planForFiles(paths);
    assert.deepEqual(plan.cases, selection.cases, `${owner} plan uses the same table`);
    assert.equal(plan.risk, selection.risk);
  }
  assert.ok(selectOwnerCases(['docs/ARCHITECTURE.md']).commands.includes('git diff --check'));
});
// GT04: leanTransport/leanTurnPublish matched only the wiring rule (which owns no
// focused cases), so transport-only edits selected zero focused tests. The exact-path
// transport rule must select the two real worker-transport checks once, while the
// sim-prefixed transport files keep their prior simulation checks additively.
test('lean transport files select exactly the two focused transport cases; sim-prefixed files keep simulation checks', () => {
  const transportTests = ['test/lane-reply-binary-vitals.test.mjs', 'test/sim-gameplay-fact-channel.test.mjs'];
  const leanFiles = ['src/core/leanTransport.js', 'src/core/leanTurnPublish.js'];
  const simFiles = ['src/core/simGameplayFactChannel.js', 'src/core/simEventRing.js'];
  const priorSimulationTest = 'test/event-bus-contract.test.mjs';
  const assertCleanSelection = (selection, plan, label) => {
    assert.equal(selection.nonPromoting, true, label);
    assert.equal(selection.gameBoots, 0, label);
    assert.equal(selection.bootOnly.length, 0, label);
    assert.equal(plan.gameBoots, 0, label);
    assert.deepEqual(plan.cases, selection.cases, `${label} plan/selection parity`);
    assert.deepEqual(plan.testFiles, selection.tests, `${label} plan testFiles parity`);
    assert.equal(new Set(selection.tests).size, selection.tests.length, `${label} duplicate test`);
    assert.equal(new Set(selection.commands).size, selection.commands.length, `${label} duplicate command`);
    assert.equal(new Set(selection.cases.map(item => item.id)).size, selection.cases.length, `${label} duplicate case`);
    assert.ok(selection.cases.every(item => item.boot === false && item.focus === true), `${label} boot or non-focused case entered selection`);
    assert.ok(selection.commands.every(command => /^node --test test\/[^\s]+\.test\.mjs$/.test(command)), `${label} manual or boot command entered selection`);
    assert.ok(!selection.commands.some(command => /ui-bench|check:playable|game-lock|agent-loop|Read docs/.test(command)), `${label} manual/boot command entered selection`);
    assert.ok(selection.tests.every(file => existsSync(join(ROOT, file))), label);
  };
  for (const file of leanFiles) {
    assert.deepEqual(ownersForFile(file), ['transport', 'wiring'], file);
    const selection = selectOwnerCases([file]);
    const plan = planForFiles([file]);
    assertCleanSelection(selection, plan, file);
    assert.deepEqual(selection.tests, transportTests, `${file} must select exactly the two transport cases`);
    assert.deepEqual(selection.commands, transportTests.map(item => `node --test ${item}`), file);
    assert.equal(selection.cases.length, 2, file);
    assert.equal(selection.risk, 'high', file);
    assert.ok(selection.owners.includes('transport') && selection.owners.includes('wiring'), file);
    assert.ok(plan.advice.some(item => item.id === 'wiring'), `${file} general wiring advice intact`);
    for (const transportTest of transportTests) {
      const fastCase = tierCases('fast').find(item => item.path === transportTest);
      assert.ok(fastCase, `${transportTest} in fast tier table`);
      assert.equal(fastCase.kind, 'node-test', transportTest);
      assert.equal(fastCase.risk, 'high', transportTest);
      assert.deepEqual([...fastCase.owners], ['transport'], transportTest);
      assert.equal(fastCase.boot, false, transportTest);
      assert.equal(fastCase.focus, true, transportTest);
    }
    const duplicate = selectOwnerCases([file, file, file.replaceAll('/', '\\'), `./${file}`]);
    assert.deepEqual(duplicate.files, [file], `${file} duplicate/Windows inputs normalize once`);
    assert.deepEqual(duplicate.cases, selection.cases, `${file} duplicate/Windows inputs select once`);
    assert.deepEqual(planForFiles([file, file.replaceAll('/', '\\')]).cases, selection.cases, `${file} plan duplicate/Windows parity`);
  }
  const pair = selectOwnerCases(leanFiles);
  assert.deepEqual(pair.tests, transportTests, 'lean pair selects each transport case once');
  assert.equal(pair.cases.length, 2, 'lean pair selects exactly two cases');
  assert.deepEqual(planForFiles(leanFiles).cases, pair.cases, 'lean pair plan/selection parity');
  for (const file of simFiles) {
    assert.deepEqual(ownersForFile(file), ['simulation', 'transport', 'wiring'], file);
    const selection = selectOwnerCases([file]);
    const plan = planForFiles([file]);
    assertCleanSelection(selection, plan, file);
    for (const transportTest of transportTests) assert.ok(selection.tests.includes(transportTest), `${file} missing ${transportTest}`);
    assert.ok(selection.tests.includes(priorSimulationTest), `${file} lost prior simulation check ${priorSimulationTest}`);
    assert.ok(selection.cases.length > transportTests.length, `${file} simulation checks remain additive`);
    assert.ok(selection.cases.some(item => item.owners.includes('simulation')), `${file} simulation-owned case present`);
    assert.ok(selection.cases.some(item => item.owners.includes('transport')), `${file} transport-owned case present`);
    assert.ok(plan.advice.some(item => item.id === 'wiring'), `${file} general wiring advice intact`);
    const duplicate = selectOwnerCases([file.replaceAll('/', '\\'), file, file]);
    assert.deepEqual(duplicate.files, [file], `${file} duplicate/Windows inputs normalize once`);
    assert.deepEqual(duplicate.cases, selection.cases, `${file} duplicate/Windows inputs select once`);
    assert.deepEqual(planForFiles([file.replaceAll('/', '\\')]).cases, selection.cases, `${file} plan Windows parity`);
  }
  const unrelated = 'src/core/spatialQuery.js';
  assert.deepEqual(ownersForFile(unrelated), ['wiring'], unrelated);
  const unrelatedSelection = selectOwnerCases([unrelated]);
  const unrelatedPlan = planForFiles([unrelated]);
  assert.deepEqual(unrelatedPlan.cases, unrelatedSelection.cases, `${unrelated} plan/selection parity`);
  assert.deepEqual(unrelatedSelection.tests, [], `${unrelated} selects neither transport case`);
  assert.equal(unrelatedSelection.gameBoots, 0, unrelated);
  assert.ok(unrelatedPlan.advice.some(item => item.id === 'wiring'), `${unrelated} general wiring advice intact`);
  const nearMiss = 'src/core/leanTransportExtra.js';
  assert.ok(!ownersForFile(nearMiss).includes('transport'), `${nearMiss} is not an exact transport path`);
  assert.ok(!selectOwnerCases([nearMiss]).tests.some(item => transportTests.includes(item)), `${nearMiss} selects no transport case`);
});
test('boot-only journeys stay isolated and owner tiers are deduplicated', () => {
  const route = tierCases('route');
  const fast = tierCases('fast');
  assert.ok(fast.length >= 36);
  assert.equal(fast.some(item => item.path === 'test/test-tiers.test.mjs'), false);
  assert.ok(route.length > 0);
  assert.ok(route.filter(item => !item.tiers.includes('fast')).every(item => item.boot === true && item.focus === false));
  const all = tierCases('all');
  assert.equal(new Set(all.map(item => item.id)).size, all.length, 'no duplicate case ids');
  assert.equal(new Set(all.map(item => item.command)).size, all.length, 'no duplicate case commands');
  assert.equal(all.filter(item => item.boot).every(item => !item.focus), true);
  assert.ok(route.some(item => item.command.includes('scripts/ui-bench.mjs') && item.command.includes('--walk') && item.boot));
  assert.deepEqual(validateOwnerCases(), { ok: true, errors: [], cases: OWNER_CASES.length,
    tiers: { fast: fast.length, route: route.length, reference: tierCases('reference').length } });
});
test('file boundary rejects traversal and symlink escape', t => {
  const root = temp(t), external = temp(t); writeFileSync(join(external, 'x'), 'x');
  assert.throws(() => insideRoot(root, join(external, 'x')));
  try { symlinkSync(join(external, 'x'), join(root, 'escape')); } catch (e) { if (e.code === 'EPERM') return; throw e; }
  assert.throws(() => insideRoot(root, 'escape'));
});
test('failure key tracks bytes, missing files, invocation and environment', t => {
  const root = temp(t); writeFileSync(join(root, 'x'), 'abc');
  const k = () => failureKey(root, ['x'], { command: 'sim' });
  const before = k(); writeFileSync(join(root, 'x'), 'def'); assert.notEqual(k(), before);
  assert.notEqual(k(), failureKey(root, ['x'], { command: 'ui' }));
  assert.notEqual(k(), failureKey(root, ['x'], { command: 'sim' }, { browser: 'changed' }));
  rmSync(join(root, 'x')); assert.doesNotThrow(k); assert.notEqual(k(), before);
});
test('partial/empty batches and internal arms cannot pass', () => {
  const ok = { ok: true, exitClass: 0, nonPromoting: false };
  assert.equal(aggregateRows([ok], 2).ok, false); assert.equal(aggregateRows([], 0).ok, false);
  assert.equal(aggregateRows([{ ...ok, nonPromoting: true }], 1).ok, false);
  assert.equal(aggregateRows([ok, ok], 2).status, 'focused-checks-passed');
  assert.equal(aggregateRows([ok, ok], 2).nonPromoting, true);
});
test('diagnostic capture cannot hide a failed oracle', () => {
  const row = { diagnostic: true, captureOk: true, exitClass: 4 };
  assert.equal(aggregateRows([row], 1).status, 'diagnostic-complete');
  assert.notEqual(aggregateRows([{ ...row, exitClass: 1 }], 1).status, 'diagnostic-complete');
  assert.notEqual(aggregateRows([{ ...row, captureOk: false }], 1).status, 'diagnostic-complete');
});
test('trace summary uses tick deltas, not wall time or sample indices', () => {
  const r = summarizeTrace(traced([sample(0, 0, 0), sample(2, 1, 2), sample(4, 4, 4)]), { dt: .5 });
  assert.equal(r.available, true); assert.equal(r.metrics.observedSeconds, 2);
  assert.equal(r.metrics.sampledPathLength, 4); assert.equal(r.metrics.peakVectorAcceleration, 2);
  assert.equal(r.metrics.maxSampleGapTicks, 2); assert.match(r.warnings.join(' '), /decimated/);
});
test('wrapped yaw does not invent a full turn at the branch cut', () => {
  const r = summarizeTrace(traced([sample(0, 0, 1, Math.PI - .1), sample(1, 1, 1, -Math.PI + .1)]), { dt: 1 });
  assert.ok(Math.abs(r.metrics.peakAbsoluteYawRate - .2) < 1e-12);
});
for (const invalid of [[], [sample(1), sample(0)], [sample(0), sample(0)], [sample(-1)], [{ ...sample(0), playerX: null }], [{ ...sample(0), playerVelZ: NaN }]]) {
  test(`missing/nonfinite/unordered observations are not zero-valued success ${JSON.stringify(invalid)}`, () => {
    assert.equal(summarizeTrace(traced(invalid)).available, false);
  });
}
test('one sample measures no derivative or elapsed interval', () => {
  const r = summarizeTrace(traced([sample(0)])); assert.equal(r.metrics.observedSeconds, 0);
  assert.equal(r.metrics.peakVectorAcceleration, null); assert.equal(r.metrics.peakAbsoluteYawRate, null);
});
test('large traces do not overflow the JS argument stack', () => {
  const r = summarizeTrace(traced(Array.from({ length: 150000 }, (_, i) => sample(i))));
  assert.equal(r.metrics.sampleCount, 150000); assert.equal(r.metrics.peakSpeed, 1);
});
test('handling comparison refuses different or unknown scenario/input identity', () => {
  const a = summarizeTrace(traced([sample(0), sample(1)]));
  assert.equal(compareHandling(a, a).comparable, true);
  assert.equal(compareHandling(a, { ...a, inputDigest: 'different' }).comparable, false);
  assert.equal(compareHandling(a, { ...a, scenarioDigest: null }).comparable, false);
  assert.equal(compareHandling(a, { ...a, dt: 1 }).comparable, false);
});
test('static HTML escapes hostile labels and embeds no external runtime', () => {
  const r = summarizeTrace({ ...traced([sample(0), sample(1)]), scenarioId: '<script>alert(1)</script>' });
  const html = handlingHtml(r, [sample(0), sample(1)], [{ tick: 0, key: '<img onerror=alert(1)>' }]);
  assert.ok(html.includes('&lt;script&gt;')); assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('src=')); assert.match(html, /Recorded XZ trajectory/);
});
test('viewport parser preserves phone/default/single and adds a deduplicated matrix', () => {
  assert.deepEqual(parseBenchArgs(['--phone']).viewport, { width: 390, height: 844 });
  const a = parseBenchArgs(['--shot=pause', '--shot=settings', '--viewports=960x540,1920x1080,960x540']);
  assert.equal(a.viewports.length, 2); assert.deepEqual(a.shots, ['pause', 'settings']);
  assert.equal(parseBenchArgs(['--shot=pause', '--baseline-source=.devshots/baseline/report.json'])['baseline-source'], '.devshots/baseline/report.json');
  assert.throws(() => parseBenchArgs(['--viewport=0x600']));
  assert.throws(() => parseBenchArgs(['--viewport=960x540', '--viewports=1920x1080']));
  assert.throws(() => parseBenchArgs(['--timeout-ms=Infinity']));
  const media = parseBenchArgs(['--reduced-motion=reduce', '--forced-colors=active']);
  assert.equal(media['reduced-motion'], 'reduce');
  assert.equal(media['forced-colors'], 'active');
  assert.throws(() => parseBenchArgs(['--reduced-motion=yes']));
  assert.throws(() => parseBenchArgs(['--forced-colors=yes']));
});

function rig(t, { launchError = false, closeError = false, cancelOnClose = false } = {}) {
  const root = temp(t), events = [], pages = [];
  const browser = {
    async newContext() {
      const page = new EventEmitter(); page.setDefaultTimeout = () => {}; pages.push(page);
      events.push('context');
      return { async newPage() { return page; }, async close() {
        events.push('context-close');
        if (cancelOnClose) page.emit('requestfailed', { url: () => '/pending.glb', failure: () => ({ errorText: 'cancelled' }) });
      } };
    },
    async close() { events.push('browser-close'); if (closeError) throw new Error('close failure'); },
  };
  const options = { root, args: parseBenchArgs(['--shot=pause,settings', '--viewports=960x540,1920x1080', '--timeout-ms=1000']),
    startServer: async () => { events.push('server'); return { baseUrl: 'http://127.0.0.1:9000/', close: async () => events.push('server-close') }; },
    loadPlaywright: async () => ({ chromium: { launch: async () => { events.push('browser'); if (launchError) throw new Error('launch failure'); return browser; } } }),
    shoot: async () => ({ ok: true }) };
  return { root, events, pages, options };
}
test('UI matrix launches one browser, isolates all cells, and closes owned resources', async t => {
  const r = rig(t), result = await runUiBenchBatch(r.options);
  assert.equal(result.ok, true); assert.equal(result.browserLaunches, 1); assert.equal(result.gameBoots, 0);
  assert.equal(new Set(r.pages).size, 4); assert.equal(r.events.filter(e => e === 'context-close').length, 4);
  assert.equal(r.events.filter(e => e === 'browser').length, 1); assert.deepEqual(r.events.slice(-2), ['browser-close', 'server-close']);
  assert.equal(JSON.parse(readFileSync(join(r.root, '.devshots/ui-bench/report.json'))).cells.length, 4);
});
test('browser launch failure closes server and produces a red report', async t => {
  const r = rig(t, { launchError: true }), result = await runUiBenchBatch(r.options);
  assert.equal(result.ok, false); assert.equal(result.browserLaunches, 0); assert.equal(r.events.at(-1), 'server-close');
});
test('one broken UI cell does not hide independent remaining cells', async t => {
  const r = rig(t); let n = 0;
  r.options.shoot = async () => { if (++n === 1) throw new Error('broken screen'); return { ok: true }; };
  const result = await runUiBenchBatch(r.options);
  assert.equal(result.ok, false); assert.equal(result.cells.length, 4); assert.equal(result.cells[1].ok, true);
});
test('page/HTTP errors cannot be reported as successful capture', async t => {
  const r = rig(t);
  r.options.shoot = async page => { page.emit('pageerror', new Error('render failed')); page.emit('response', { url: () => '/screen.js', status: () => 404 }); return { ok: true }; };
  const result = await runUiBenchBatch(r.options);
  assert.equal(result.ok, false); assert.equal(result.cells[0].errors.length, 2);
});
test('expected cancellation during context teardown is not a product failure', async t => {
  const r = rig(t, { cancelOnClose: true }); assert.equal((await runUiBenchBatch(r.options)).ok, true);
});
test('incomplete walks and failed cleanup are not green', async t => {
  const r = rig(t, { closeError: true }); r.options.shoot = async () => ({ ok: false, walk: { complete: false, untried: 10 } });
  const result = await runUiBenchBatch(r.options);
  assert.equal(result.ok, false); assert.match(result.errors.join(' '), /close failure/);
});
test('cell deadline closes context and keeps completed/remaining evidence', async t => {
  const r = rig(t); r.options.args.timeoutMs = 10; let n = 0;
  r.options.shoot = () => ++n === 1 ? new Promise(() => {}) : Promise.resolve({ ok: true });
  const result = await runUiBenchBatch(r.options);
  assert.equal(result.cells.length, 4); assert.equal(result.cells[0].ok, false); assert.equal(result.cells[1].ok, true);
  assert.match(result.cells[0].errors[0].message, /exceeded/);
});
test('only same-origin root metadata/favicon requests are exempt from bench errors', async t => {
  const r = rig(t);
  const response = (url, status = 404, method = 'GET') => ({
    url: () => url, status: () => status, request: () => ({ method: () => method }),
  });
  r.options.shoot = async page => {
    page.emit('response', response('http://127.0.0.1:9000/spaceface-release-build.json'));
    page.emit('response', response('http://127.0.0.1:9000/favicon.ico'));
    page.emit('console', {
      type: () => 'error',
      text: () => 'Failed to load resource: the server responded with a status of 404 (Not Found)',
      location: () => ({ url: 'http://127.0.0.1:9000/spaceface-release-build.json' }),
    });
    return { ok: true };
  };
  assert.equal((await runUiBenchBatch(r.options)).ok, true);
  r.options.shoot = async page => {
    page.emit('response', response('https://cdn.example/spaceface-release-build.json'));
    return { ok: true };
  };
  assert.equal((await runUiBenchBatch(r.options)).ok, false);
});

test('player-store 404 exemption requires same-origin GET evidence and exact console provenance', async t => {
  const store = 'http://127.0.0.1:9000/__spaceface_player_store';
  const response = (url, status = 404, method) => ({
    url: () => url, status: () => status,
    ...(method === undefined ? {} : { request: () => ({ method: () => method }) }),
  });
  const console404 = url => ({
    type: () => 'error', text: () => 'Failed to load resource: the server responded with a status of 404 (Not Found)',
    location: () => ({ url }),
  });
  const run = async (tcase, shoot) => {
    const r = rig(t); r.options.shoot = shoot;
    const result = await runUiBenchBatch(r.options);
    assert.equal(result.ok, tcase.ok, tcase.name);
    if (tcase.kind) assert.ok(result.cells[0].errors.some(error => error.kind === tcase.kind), tcase.name);
  };

  await run({ name: 'console-before-response is matched by exact GET 404', ok: true }, async page => {
    page.emit('console', console404(store));
    page.emit('response', response(store, 404, 'GET'));
    return { ok: true };
  });
  await run({ name: 'PUT 404 remains fatal', ok: false, kind: 'http' }, async page => {
    page.emit('response', response(store, 404, 'PUT'));
    return { ok: true };
  });
  await run({ name: 'unknown method remains fatal', ok: false, kind: 'http' }, async page => {
    page.emit('response', response(store));
    return { ok: true };
  });
  await run({ name: 'wrong status remains fatal', ok: false, kind: 'http' }, async page => {
    page.emit('response', response(store, 500, 'GET'));
    return { ok: true };
  });
  await run({ name: 'different same-origin path remains fatal', ok: false, kind: 'http' }, async page => {
    page.emit('response', response(`${store}/probe`, 404, 'GET'));
    return { ok: true };
  });
  await run({ name: 'unmatched optional console remains fatal', ok: false, kind: 'console' }, async page => {
    page.emit('console', console404(store));
    return { ok: true };
  });
  await run({ name: 'unrelated 404 is never globally suppressed', ok: false, kind: 'http' }, async page => {
    page.emit('response', response('http://127.0.0.1:9000/assets/missing.js', 404, 'GET'));
    return { ok: true };
  });
});

test('UI bench request diagnostics remain bounded per page', async t => {
  const r = rig(t);
  r.options.shoot = async page => {
    for (let i = 0; i < 12_000; i++) page.emit('request', { url: () => `/asset-${i}.glb` });
    return { ok: true };
  };
  const result = await runUiBenchBatch(r.options);
  assert.equal(result.ok, true);
  assert.ok(result.cells.every(cell => cell.requests <= 10_000));
});
