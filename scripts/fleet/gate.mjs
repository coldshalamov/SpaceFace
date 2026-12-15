#!/usr/bin/env node
// npm run gate checks one Git object. Only the export bootstrap runs here.
// All selection, verification and child processes belong to the exported revision.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { hostname, release } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { verifyCandidateDeletes } from '../lib/landingDeletes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// One retail boot of Swarm, Play Again and Adventure takes 3-5 min on the owner laptop on top of ~5 min of
// export, contracts, replay and bundle; 8 min timed out a green candidate on 12-14. GATE_BUDGET_MIN overrides.
const BUDGET_MS = (Number(process.env.GATE_BUDGET_MIN) || 15) * 60_000;
const HASH = /^[a-f0-9]{64}$/;
const CONTRACTS = [
  'save-mid-flight-read-only', 'drill-charge-save', 'run-reset-production-coverage',
  'input-ring', 'tether-presented-pointer-worker', 'worker-pause-input-lifecycle',
  'frame-clock-traces', 'hud-marker-canvas', 'opening-waypoint-ownership', 'behaviour-lock-floors',
  'sim-worker-graph-no-bare-imports', 'retail-frame-recorder', 'ui-css-sidecars',
].map(name => `test/${name}.test.mjs`);
const EXPECTATION = 'test/47a.telemetry.save-v27.expected.json';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function git(root, deadline, ...args) {
  const timeout = deadline - Date.now();
  if (timeout <= 0) throw new Error('gate timed out');
  return execFileSync('git', args, { cwd: root, timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20 });
}

function writeRecord(path, record) {
  const temp = `${path}.${randomUUID()}`;
  writeFileSync(temp, JSON.stringify({ ...record, checksum: sha(JSON.stringify(record)) }, null, 2) + '\n', { flag: 'wx' });
  renameSync(temp, path);
}

function readRecord(path) {
  const { checksum, ...record } = json(path);
  if (checksum !== sha(JSON.stringify(record))) throw new Error(`Invalid gate receipt: ${path}`);
  return record;
}

function validateResult(record, commit) {
  if (record?.commit !== commit || !HASH.test(record.releaseDigest) || !HASH.test(record.lockDigest)
      || !HASH.test(record.gateDigest) || !record.host?.node || !Object.hasOwn(record, 'parent')
      || !Array.isArray(record.required) || !record.required.length || !Array.isArray(record.steps)
      || !isDeepStrictEqual(record.steps.map(step => step.name), record.required)
      || record.steps.some(step => step.outcome !== 'passed')
      || record.steps.find(step => step.name === 'retail')?.releaseDigest !== record.releaseDigest) {
    throw new Error(`Incomplete gate result for ${commit}`);
  }
}

function resolveInputs({ root, cleanRoot, commit, deadline, green }) {
  const readGit = (...args) => git(root, deadline, ...args);
  const parent = readGit('show', '-s', '--format=%P', commit).trim().split(' ')[0] || null;
  const known = new Set(readdirSync(green));
  // Exclude HEAD itself. A repeat must select the same changed files as the first run.
  const base = parent && known.size
    ? readGit('rev-list', '--first-parent', parent).split(/\r?\n/).find(id => known.has(id + '.json')) || null
    : null;
  if (base) {
    const previous = readRecord(join(green, base + '.json'));
    validateResult(previous, base);
    if (previous.verdict !== 'PASS') throw new Error(`Invalid green base ${base}`);
  }
  // Include both sides of a rename. With no base every foundation owner is affected.
  const changed = (base ? readGit('diff', '--name-only', '--no-renames', '-z', base, commit, '--')
    : readGit('ls-tree', '-r', '--name-only', '-z', commit)).split('\0').filter(Boolean);
  const identity = {
    commit, parent, base, changedDigest: sha(JSON.stringify(changed)),
    lockDigest: sha(readFileSync(join(cleanRoot, 'package-lock.json'))),
    gateDigest: sha(readGit('ls-tree', '-r', '-z', commit, '--', 'scripts', 'electron', 'package.json', ...CONTRACTS, EXPECTATION)),
    host: { machine: hostname(), os: process.platform, release: release(), arch: process.arch, node: process.version },
  };
  // `base` also sits on the gate context so the deletes stage checks the whole batch
  // since the last green receipt, not just the tip commit.
  return { base, changed, identity };
}

function npmQuick() {
  let cli = process.env.npm_execpath;
  if (!cli && process.platform === 'win32') {
    cli = [dirname(process.execPath), ...(process.env.PATH || '').split(delimiter)]
      .map(dir => join(dir.replace(/^"|"$/g, ''), 'node_modules/npm/bin/npm-cli.js')).find(existsSync);
    if (!cli) throw new Error('npm-cli.js not found');
  }
  return { command: cli ? process.execPath : 'npm', args: [...(cli ? [cli] : []), 'run', '-s', 'check:sim:quick'] };
}

function verifyQuick(output, envelope) {
  const result = JSON.parse(output);
  const criteria = envelope.acceptanceCriteria;
  const expected = criteria?.authoritativeHashByReloadAt?.['600'] ?? criteria?.authoritativeHash;
  if (result.schema !== 'spaceface.sfSimResult.v1' || result.deterministic !== true || result.command !== 'run'
      || result.scenario !== '47a' || result.seed !== 47 || result.ticks !== 720 || result.repeat !== 2
      || result.reloadAt !== 600 || result.inputTape !== 'test/47a.inputs.json'
      || envelope.seed !== result.seed || envelope.sourceInputTape !== result.inputTape) {
    throw new Error('Incomplete or wrong 47-A replay (seed 47, 720 ticks, two runs, reload 600)');
  }
  if (!HASH.test(expected) || result.sha256 !== expected) {
    throw new Error(`47-A expected ${expected}, got ${result.sha256}`);
  }
  return { sha256: result.sha256 };
}

export async function deletesStage({ root, commit, base = null, deadline, manifests }) {
  const result = verifyCandidateDeletes({ root, commit, base, deadline, ...(manifests ? { manifests } : {}) });
  if (!result.ok) throw new Error(result.failures.join('; '));
  return {
    range: result.range,
    tags: result.tags,
    verified: result.verified.map(job => ({
      id: job.id, tags: job.tags, deletes: job.deletes, ratchets: job.ratchets, landed: job.landed,
    })),
    unmatchedTags: result.unmatchedTags,
    todos: result.todos.length,
  };
}

async function contracts({ run }) {
  const output = await run({ args: ['--test', '--test-concurrency=1', '--test-reporter=tap', ...CONTRACTS] });
  const count = key => Number(output.match(new RegExp('^# ' + key + ' (\\d+)\\r?$', 'm'))?.[1]);
  if (!(count('tests') >= CONTRACTS.length) || count('pass') !== count('tests')
      || ['fail', 'cancelled', 'skipped', 'todo'].some(key => count(key) !== 0)) {
    throw new Error('Empty, skipped or incomplete foundation contracts');
  }
  return { tests: count('pass') };
}

async function replay({ cleanRoot, run }) {
  const envelope = json(join(cleanRoot, EXPECTATION));
  return verifyQuick(await run(npmQuick()), envelope);
}

const PLAYER_ROWS = [
  'TITLE', 'NO_DEV_HOOKS', 'SWARM_RUN_OVER', 'NO_CONSOLE_ERRORS',
  ...['SWARM', 'SWARM_AGAIN', 'ADVENTURE'].flatMap(door => ['FLIGHT', 'THRUST', 'CONTROL'].map(key => door + '_' + key)),
];

async function playerBundle({ cleanRoot, bundle, boot }) {
  const label = 'gate-' + randomUUID();
  await boot('scripts/probe-player-build.mjs', [`--root=${bundle.webRoot}`, `--label=${label}`]);
  const report = json(join(cleanRoot, '.devshots/play-route', label, 'report.json'));
  if (report.ok !== true || report.webRoot !== bundle.webRoot || report.sourceRoot !== false
      || report.scope !== 'player-route' || !Array.isArray(report.results) || report.results.some(row => row.pass !== true)) {
    throw new Error('Invalid player-bundle report or wrong retail root');
  }
  for (const name of PLAYER_ROWS) {
    if (report.results.filter(row => row.name === name).length !== 1) throw new Error(`Missing or duplicate player check ${name}`);
  }
  return { rows: report.results.map(row => row.name) };
}

// Keep one disposable, verified build. It is never an rc-* or the selected Play tree.
// The cache attests only to the build. Every landing still has to pass the player route.
async function retail(context) {
  const { root, cleanRoot, identity, build, env, log, run } = context;
  const { assertReleasePathSafe, renameReleasePathWithRetry, RELEASE_RECEIPT_FILE } = await import('../lib/releasePackaging.mjs');
  const { assertBundleBytes, webReleaseVerificationSteps } = await import('../deploy-web.mjs');
  const cache = join(root, 'build', 'gate-cache');
  const receipt = join(cache, 'bundle.json');
  const webRoot = join(cache, 'web');
  await assertReleasePathSafe({ root, path: cache, label: 'gate cache', allowMissing: true });
  const verify = async record => {
    await assertBundleBytes(webRoot, record.releaseDigest);
    if (sha(readFileSync(join(webRoot, RELEASE_RECEIPT_FILE))) !== record.receiptDigest) {
      throw new Error('Release build receipt changed');
    }
  };
  let record;
  if (existsSync(cache)) {
    record = readRecord(receipt);
    if (record.schema !== 'spaceface.gateBundle.v1' || record.outcome !== 'passed'
        || !HASH.test(record.releaseDigest) || !HASH.test(record.receiptDigest)) {
      throw new Error('Incomplete gate bundle receipt');
    }
    if (!isDeepStrictEqual(record.identity, identity)) record = null;
  }
  const reused = !!record;
  if (record) {
    await verify(record);
  } else {
    const fresh = await build({ env, log });
    for (const { name, argv } of webReleaseVerificationSteps({ sourceRoot: cleanRoot, includeSmoke: false })) {
      await run({ name, args: argv });
    }
    await assertBundleBytes(fresh.webRoot, fresh.digest);
    record = {
      schema: 'spaceface.gateBundle.v1', identity, outcome: 'passed', releaseDigest: fresh.digest,
      receiptDigest: sha(readFileSync(join(fresh.webRoot, RELEASE_RECEIPT_FILE))),
    };
    const staged = join(dirname(cleanRoot), 'verified');
    mkdirSync(staged);
    writeRecord(join(staged, 'bundle.json'), record);
    await renameReleasePathWithRetry(fresh.webRoot, join(staged, 'web'));
    if (existsSync(cache)) await renameReleasePathWithRetry(cache, join(dirname(cleanRoot), 'retired'));
    await renameReleasePathWithRetry(staged, cache);
  }
  context.bundle = { webRoot, verify: () => verify(record) };
  return { releaseDigest: record.releaseDigest, reused };
}

// Slots contain executable [name, check] pairs. Absent work never earns a pass.
// Owner selection receives changed paths (including deletions) from resolveInputs.
const slots = { products: [], cases: [], lockset: [], smoke: [['player-bundle', playerBundle]] };
const stages = [
  ['resolve', resolveInputs], ...slots.products,
  ['contracts', contracts], ...slots.cases,
  ['sim-47a', replay], ...slots.lockset,
  ['deletes', deletesStage],
  ['retail', retail], ...slots.smoke,
  ['bundle-digest', context => context.bundle.verify().then(() => ({}))],
];

export async function checkCandidate(context) {
  const { cleanRoot, commit, root, deadline, out, progress } = context;
  const { runStep } = await import('../release-candidate.mjs');
  // npm and test-kit can pass loader hooks and a project directory down to children.
  // The export resolves installed packages upwards, without a checkout source overlay.
  const env = { ...process.env, INIT_CWD: cleanRoot, PWD: cleanRoot };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'NODE_TEST_CONTEXT', 'npm_config_local_prefix', 'npm_package_json', 'VERCEL_URL']) delete env[key];
  context.env = env;
  const steps = [];
  for (const [name, check] of stages) {
    progress.stage = name;
    const start = Date.now();
    if (start >= deadline) throw new Error('gate timed out');
    const logPath = join(out, `gate-${name}.log`);
    const fd = openSync(logPath, 'w');
    context.log = bytes => writeSync(fd, bytes);
    context.run = ({ name: label = name, command = process.execPath, args }) =>
      runStep(label, [{ command, args, cwd: cleanRoot, env }], { deadline, capture: true, log: context.log });
    context.boot = (script, args) => context.run({ args: ['scripts/fleet/game-lock.mjs', 'run', '--', 'node', script, ...args] });
    try {
      const result = await check(context);
      if (Date.now() >= deadline) throw new Error('gate timed out');
      if (name === 'resolve') {
        Object.assign(context, result);
        progress.emit(`Candidate ${commit} base ${result.identity.base || 'all'} (${result.changed.length} paths)`);
      }
      const ms = Date.now() - start;
      steps.push({ name, outcome: 'passed', ms, ...(name === 'resolve' ? { paths: result.changed.length } : result) });
      progress.last = name;
      progress.emit(`PASS ${name} ${(ms / 1000).toFixed(1)}s${result.reused ? ' (verified cache)' : ''}`);
    } catch (error) {
      writeSync(fd, '\n' + error.stack + '\n');
      throw new Error(`${error.message} (see ${logPath})`, { cause: error });
    } finally {
      closeSync(fd);
    }
    if (name === 'resolve' || name === 'sim-47a' || name === 'retail') assertHead(root, commit, deadline);
  }
  const required = stages.map(([name]) => name);
  return { ...context.identity, releaseDigest: steps.find(step => step.name === 'retail').releaseDigest, required, steps };
}

function assertHead(root, commit, deadline) {
  const current = git(root, deadline, 'rev-parse', '--verify', 'HEAD').trim();
  if (current !== commit) throw new Error(`HEAD moved from ${commit} to ${current}`);
}

export async function runGate({ root = ROOT, budgetMs = BUDGET_MS } = {}) {
  const out = join(root, '.devshots', 'fleet');
  const green = join(out, 'gate', 'green');
  mkdirSync(green, { recursive: true });
  const start = Date.now();
  const lines = [];
  const progress = {
    stage: 'export', last: 'none',
    emit(line) {
      console.log(line);
      lines.push(line);
      writeFileSync(join(out, 'gate-last.txt'), lines.join('\n') + '\n');
    },
  };
  progress.emit('GATE RUNNING');
  try {
    const deadline = start + budgetMs;
    const commit = git(root, deadline, 'rev-parse', '--verify', 'HEAD^{commit}').trim();
    // Bootstrap from the same object as the verifier. A dirty release helper
    // (or one of its game imports) must not be able to supply a gate verdict.
    const source = git(root, deadline, 'show', commit + ':scripts/release-candidate.mjs');
    const { buildCommittedHead } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const destination = join(green, commit + '.json');
    let record;
    await buildCommittedHead({
      projectRoot: root, revision: commit, buildTimeoutMs: deadline - Date.now(),
      async checks(exported) {
        if (exported.commit !== commit) throw new Error('Wrong committed export');
        // Under the build lock, retire any earlier pass before attempting a rerun.
        if (existsSync(destination)) renameSync(destination, join(dirname(exported.cleanRoot), 'previous.json'));
        progress.last = 'export';
        progress.emit(`PASS export ${((Date.now() - start) / 1000).toFixed(1)}s ${exported.commit}`);
        const gate = await exported.fromExport('fleet/gate.mjs');
        record = await gate.checkCandidate({ ...exported, out, green, progress });
        progress.stage = 'cleanup';
      },
    });
    progress.stage = 'finalize';
    validateResult(record, commit);
    assertHead(root, commit, deadline);
    const ms = Date.now() - start;
    if (ms >= budgetMs) throw new Error('gate timed out');
    writeRecord(destination, { ...record, verdict: 'PASS', ms });
    progress.emit(`GATE PASS ${record.commit} ${record.releaseDigest} ${(ms / 1000).toFixed(1)}s`);
    return 0;
  } catch (error) {
    progress.emit(`FAIL ${progress.stage}: ${error.message} (last completed: ${progress.last})`);
    progress.emit('GATE FAIL');
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) {
    console.error('Usage: npm run gate (all landing stages are required)');
    process.exitCode = 2;
  } else {
    process.exitCode = await runGate();
  }
}
