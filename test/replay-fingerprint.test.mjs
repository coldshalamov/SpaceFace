// Replay closure fingerprint (GATE-9): scripts/engine/replayFingerprint.mjs.
//
// Fixture commands only — a tiny fake tree (entry modules, a literal dynamic
// import, a declared worker entry, a manifest with tape + golden + expected
// files). Each mutation case changes ONE input class and proves reuse dies:
// transitive module, dynamic-import target, worker module, tape, golden,
// playback setting, runtime. An unrelated edit must NOT move the digest, a
// non-literal import must make the fingerprint incomplete, and an incomplete
// run must never be recorded or matched.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checksFor } from '../scripts/fleet/gate.mjs';

import {
  computeReplayFingerprint, readReplayFingerprintRecord,
  replayFingerprintMatches, writeReplayFingerprintRecord,
} from '../scripts/engine/replayFingerprint.mjs';

function fixtureRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'sf-replay-fingerprint-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (rel, body) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  };
  write('package.json', '{"name":"fixture"}\n');
  write('package-lock.json', '{"lockfileVersion":3}\n');
  write('scripts/engine/behaviour-lock.mjs', [
    "import { deep } from '../lib/deep.js';",
    "export async function load() { return import('./dyn.js'); }",
    'export const x = deep;',
    '',
  ].join('\n'));
  write('scripts/engine/dyn.js', 'export const dyn = 1;\n');
  write('scripts/lib/deep.js', 'export const deep = 1;\n');
  write('scripts/sf-sim.mjs', "await import('./sf-sim-cli.mjs');\n");
  write('scripts/sf-sim-cli.mjs', 'export const cli = true;\n');
  write('src/core/runtimeWorkerUrls.js', "export const WORKERS = [{ id: 'w', source: 'src/workerEntry.js' }];\n");
  write('src/workerEntry.js', "import './core/physicsModules.js';import { wd } from './workerDeep.js';\nexport const w = wd;\n");
  write('src/core/physicsModules.js', [
    "const asset = { source: 'vendor/physics.wasm' };",
    "new URL('../../' + asset.source, import.meta.url);",
  ].join('\n'));
  write('vendor/physics.wasm', new Uint8Array([0, 97, 115, 109]));
  write('src/workerDeep.js', 'export const wd = 1;\n');
  write('test/tape.json', '{"commands":[]}\n');
  write('test/tape2.json', '{"commands":[]}\n');
  write('test/golden.json', '{"hash":"a"}\n');
  write('src/data/scenarios/47a.scenario.json', '{"events":[]}\n');
  write('unrelated.txt', 'nothing in the closure\n');
  const manifest = (ticks) => JSON.stringify({
    schema: 'spaceface.behaviourLock.manifest.v1',
    replays: [
      { id: 'fx-47a', kind: 'sf-sim-47a', ticks, seed: 47, inputs: 'test/tape.json', golden: 'test/golden.json', reloadAt: 600 },
      { id: 'fx-plain', ticks: 10, boot: { kind: 'swarm', seed: 1 }, driver: { kind: 'tape', tape: 'test/tape2.json' } },
    ],
  }, null, 1);
  write('design/program/engine/replays/manifest.json', manifest(720));
  write('design/program/engine/replays/fx-47a.expected.json', '{"id":"fx-47a"}\n');
  write('design/program/engine/replays/fx-plain.expected.json', '{"id":"fx-plain"}\n');
  return { root, write, manifest };
}

const fingerprint = (root, extra = {}) => computeReplayFingerprint({ root, ...extra });

test('closure covers static, dynamic, worker and manifest inputs; digest is stable', (t) => {
  const { root } = fixtureRoot(t);
  const first = fingerprint(root);
  assert.equal(first.complete, true, `unresolved: ${JSON.stringify(first.unresolved)}`);
  const paths = first.inputs.map((row) => row.path);
  for (const expected of [
    'scripts/engine/behaviour-lock.mjs', 'scripts/engine/dyn.js', 'scripts/lib/deep.js',
    'scripts/sf-sim.mjs', 'scripts/sf-sim-cli.mjs', 'src/workerEntry.js', 'src/workerDeep.js',
    'test/tape.json', 'test/tape2.json', 'test/golden.json', 'src/data/scenarios/47a.scenario.json',
    'design/program/engine/replays/manifest.json',
    'design/program/engine/replays/fx-47a.expected.json', 'package-lock.json',
  ]) assert.ok(paths.includes(expected), `missing closure input ${expected}`);
  assert.equal(fingerprint(root).digest, first.digest, 'same inputs, same digest');
});

test('each input class invalidates reuse independently', (t) => {
  const cases = [
    ['transitive module', 'scripts/lib/deep.js', 'export const deep = 2;\n'],
    ['dynamic import target', 'scripts/engine/dyn.js', 'export const dyn = 2;\n'],
    ['worker module', 'src/workerDeep.js', 'export const wd = 2;\n'],
    ['physics asset bytes', 'vendor/physics.wasm', new Uint8Array([0, 97, 115, 109, 1])],
    ['sim CLI module', 'scripts/sf-sim-cli.mjs', 'export const cli = false;\n'],
    ['input tape', 'test/tape.json', '{"commands":[{"tick":1}]}\n'],
    ['golden fixture', 'test/golden.json', '{"hash":"b"}\n'],
    ['external scenario', 'src/data/scenarios/47a.scenario.json', '{"events":[1]}\n'],
    ['expected result', 'design/program/engine/replays/fx-plain.expected.json', '{"id":"fx-plain","moved":true}\n'],
  ];
  for (const [label, rel, body] of cases) {
    const { root, write } = fixtureRoot(t);
    const before = fingerprint(root);
    write(rel, body);
    const after = fingerprint(root);
    assert.equal(after.complete, true, `${label}: still complete`);
    assert.notEqual(after.digest, before.digest, `${label} edit must invalidate reuse`);
  }
});

test('a playback setting edit invalidates reuse', (t) => {
  const { root, write, manifest } = fixtureRoot(t);
  const before = fingerprint(root);
  write('design/program/engine/replays/manifest.json', manifest(721));
  assert.notEqual(fingerprint(root).digest, before.digest, 'ticks 720 -> 721 must invalidate reuse');
});

test('an unrelated text edit does not invalidate reuse', (t) => {
  const { root, write } = fixtureRoot(t);
  const before = fingerprint(root);
  write('unrelated.txt', 'edited, but nothing imports it\n');
  assert.equal(fingerprint(root).digest, before.digest);
});

test('a runtime version change invalidates reuse', (t) => {
  const { root } = fixtureRoot(t);
  const before = fingerprint(root);
  const other = fingerprint(root, { runtime: { node: 'v0.0.0-fixture', platform: 'fixture', arch: 'fixture' } });
  assert.notEqual(other.digest, before.digest);
});

test('a non-literal dynamic import is incomplete and never matches or records', (t) => {
  const { root, write } = fixtureRoot(t);
  const good = fingerprint(root);
  write('scripts/engine/behaviour-lock.mjs', [
    "const name = './dyn.js';",
    'export async function load() { return import(name); }',
    '',
  ].join('\n'));
  const bad = fingerprint(root);
  assert.equal(bad.complete, false, `unresolved: ${JSON.stringify(bad.unresolved)}`);
  assert.equal(replayFingerprintMatches(
    { digest: good.digest, complete: true, outcome: 'passed' }, bad), false,
  'an incomplete current fingerprint must never reuse a recorded pass');
  const recordPath = join(root, 'record.json');
  assert.equal(writeReplayFingerprintRecord(recordPath, { fingerprint: bad }), false,
    'an incomplete run is never recorded');
});

test('a recorded pass reuses only on an exact match; tampering reads as no record', (t) => {
  const { root, write } = fixtureRoot(t);
  const recordPath = join(root, 'gate-cache/replay-fingerprint.json');
  assert.equal(writeReplayFingerprintRecord(recordPath, { fingerprint: fingerprint(root), replays: 2 }), true);
  const recorded = readReplayFingerprintRecord(recordPath);
  assert.equal(replayFingerprintMatches(recorded, fingerprint(root)), true);

  write('scripts/lib/deep.js', 'export const deep = 2;\n');
  assert.equal(replayFingerprintMatches(recorded, fingerprint(root)), false,
    'a changed transitive module must not reuse the recorded pass');

  const fresh = fixtureRoot(t).root;
  writeReplayFingerprintRecord(join(fresh, 'record.json'), { fingerprint: fingerprint(fresh), replays: 2 });
  const tampered = join(fresh, 'record.json');
  writeFileSync(tampered, readFileSync(tampered, 'utf8').replace('"passed"', '"passXd"'));
  assert.equal(readReplayFingerprintRecord(tampered), null, 'a tampered record must read as none');
});

test('module syntax follows real edges and rejects incomplete closure instead of guessing', t => {
  const { root, write } = fixtureRoot(t);
  write('scripts/engine/behaviour-lock.mjs', [
    "// import('bogus') and require(notLiteral) are comments",
    "const msg = \"import('missing')\";",
    "async function loadFs() { const fs = 'node:' + 'fs/promises'; return import(fs); }",
    "import'./side.js';export*from'../lib/deep.js';",
    "export const load = () => import(/* module */ `./dyn.js`);",
    "new Worker(new URL('worker.js', import.meta.url));",
  ].join('\n'));
  write('scripts/engine/side.js', 'export const side = true;');
  write('scripts/engine/worker.js', 'export const worker = true;');
  const result = fingerprint(root);
  assert.equal(result.complete, true, JSON.stringify(result.unresolved));
  for (const name of ['side.js', 'deep.js', 'dyn.js', 'worker.js']) {
    assert.ok(result.inputs.some(row => row.path.endsWith('/' + name)), name);
  }
  for (const source of [
    "import('./dyn' + ext)", "require('./dyn' + ext)", 'new Worker(new URL(path, import.meta.url))',
    'import {', "import './side'", "import 'unknown-package'",
  ]) {
    write('scripts/engine/side.js', source);
    assert.equal(fingerprint(root).complete, false, source);
  }
  write('scripts/engine/side.js', '');
  write('src/core/runtimeWorkerUrls.js', 'export const WORKERS = [{ id: "w", source: chooseWorker() }];');
  assert.equal(fingerprint(root).complete, false, 'a dynamic worker source cannot reuse a recorded pass');
});

test('headless closure includes UI module code and its imports without reading browser art or decode workers', t => {
  const { root, write } = fixtureRoot(t);
  write('src/core/runtimeWorkerUrls.js', `export const workers = [
    { id: 'prepass', source: 'src/browserDecoder.js' },
    { id: 'simLane', source: 'src/workerEntry.js' },
  ];`);
  write('src/workerDeep.js', "import './ui/presentation.js';");
  write('src/ui/presentation.js', [
    "import './helper.js';",
    "export function icon(name) { return new URL('../../assets/ui/' + name, import.meta.url).href; }",
  ].join('\n'));
  write('src/ui/helper.js', 'export const helper = 1;');
  const first = fingerprint(root);
  assert.equal(first.complete, true, JSON.stringify(first.unresolved));
  write('src/ui/helper.js', 'export const helper = 2;');
  assert.notEqual(fingerprint(root).digest, first.digest);
});

test('a scoped seat predicate is not a loader, and only a guarded GPU compiler is unreachable', t => {
  const { root, write } = fixtureRoot(t);
  write('src/workerDeep.js', [
    "import './render/residencyManager.js';",
    'export function fits(seat, condition) {',
    '  const require = condition ? item => item.open : null;',
    '  return !require || require(seat);',
    '}',
  ].join('\n'));
  const manager = 'src/render/residencyManager.js';
  const source = `export async function upload(renderer, direct) {
    return !direct && typeof renderer.compileAsync === 'function'
      ? await import('./pipelineReadiness.js') : null;
  }`;
  write(manager, source);
  assert.equal(fingerprint(root).complete, true);
  write(manager, source.replace('renderer.compileAsync', 'renderer.prepare'));
  assert.equal(fingerprint(root).complete, false, 'a different guard must not bypass a missing dependency');
  write(manager, source + "\nimport './pipelineReadiness.js';");
  assert.equal(fingerprint(root).complete, false, 'an unconditional edge still requires the module');
});

const stages = Object.fromEntries(checksFor('landing'));
const summary = replays => JSON.stringify({
  schema: 'spaceface.behaviourLock.summary.v1', mode: 'check', ok: true, failures: 0, replays,
});

test('the lockset reuses only a complete selection, runs CI, and rejects omitted rows', async t => {
  const { root, write } = fixtureRoot(t);
  const calls = [];
  const context = { root, cleanRoot: root, commit: '1'.repeat(40), env: {}, run: async ({ args }) => {
    calls.push(args);
    assert.ok(args.includes('--jobs=1'));
    assert.ok(args.includes('--only=fx-47a,fx-plain'));
    return summary([{ id: 'fx-47a', ok: true }, { id: 'fx-plain', ok: true }]);
  } };
  assert.equal((await stages.lockset.check(context)).reused, false);
  assert.equal((await stages.lockset.check(context)).reused, true);
  assert.equal(calls.length, 1);
  assert.equal((await stages.lockset.check({ ...context, env: { CI: 'true' } })).reused, false);
  write('scripts/engine/dyn.js', 'export const dyn = 2;');
  await assert.rejects(stages.lockset.check({ ...context,
    run: async () => summary([{ id: 'fx-47a', ok: true }]),
  }), /Incomplete behaviour-lock/);
  assert.equal((await stages.lockset.check(context)).reused, false);
  write('scripts/engine/dyn.js', 'import(name);');
  for (let i = 0; i < 2; i++) assert.equal((await stages.lockset.check(context)).complete, false);
  assert.equal(calls.length, 5);
});

test('gate pins the exact 47-A case and independently checks the main and reload digests', async t => {
  const { root, write } = fixtureRoot(t);
  const spec = { id: 'adv-47a', kind: 'sf-sim-47a', seed: 47, ticks: 720, reloadAt: 600,
    inputs: 'test/47a.inputs.json', golden: 'test/47a.telemetry.save-v27.expected.json' };
  const dir = 'design/program/engine/replays/';
  const main = 'a'.repeat(64), reload = 'b'.repeat(64);
  write(dir + 'manifest.json', JSON.stringify({ replays: [spec] }));
  write(dir + 'adv-47a.expected.json', JSON.stringify({ final: { sha256: main } }));
  write(spec.golden, JSON.stringify({ seed: 47, sourceInputTape: spec.inputs,
    sourceScenarioContract: 'src/data/scenarios/47a.scenario.json',
    acceptanceCriteria: { authoritativeHash: main, authoritativeHashByReloadAt: { 600: reload } } }));
  const check = (mainSha256, reloadSha256) => stages['sim-47a'].check({
    cleanRoot: root, commit: '0'.repeat(40), run: async ({ args }) => {
      assert.ok(args.includes('--only=adv-47a'));
      return summary([{ id: spec.id, ok: true, mainSha256, reloadSha256 }]);
    },
  });
  assert.equal((await check(main, reload)).reloadSha256, reload);
  await assert.rejects(check(main, main), /47-A reload expected/);
  await assert.rejects(check(reload, reload), /47-A main expected/);
  write(dir + 'manifest.json', JSON.stringify({ replays: [{ ...spec, seed: 48 }] }));
  await assert.rejects(check(main, reload), /wrong 47-A/);
});
