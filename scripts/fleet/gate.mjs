#!/usr/bin/env node
// npm run gate checks one Git object. Only the export bootstrap runs here.
// All selection, verification and child processes belong to the exported revision.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { hostname, release } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { DELETES_CLEAR_GUIDANCE, verifyCandidateDeletes } from '../lib/landingDeletes.mjs';
import { selectOwnerCases } from '../test-kit/ownerCases.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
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
  if (timeout <= 0) throw new Error('stage time limit exceeded');
  return execFileSync('git', args, { cwd: root, timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20 });
}

function writeRecord(path, record) {
  const temp = `${path}.${randomUUID()}`;
  writeFileSync(temp, JSON.stringify({ ...record, checksum: sha(JSON.stringify(record)) }, null, 2) + '\n', { flag: 'wx' });
  renameSync(temp, path);
}

function writeAtomicFile(path, content) {
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, content);
  renameSync(temp, path);
}

function readRecord(path) {
  const { checksum, ...record } = json(path);
  if (checksum !== sha(JSON.stringify(record))) throw new Error(`Invalid gate receipt: ${path}`);
  return record;
}

export function validateResult(record, commit, depth = record?.depth, until = null) {
  let required = checksFor(depth).map(([name]) => name);
  if (until !== null) {
    const index = required.indexOf(until);
    if (index < 0) throw new Error(`Invalid --until stage for ${depth} gate: ${until}`);
    required = required.slice(0, index + 1);
    if (record?.until !== until) throw new Error(`Incomplete gate result for ${commit}`);
  }
  const retail = record?.steps?.find(step => step.name === 'retail');
  if (record?.commit !== commit || record.depth !== depth || !HASH.test(record.lockDigest)
      || !HASH.test(record.gateDigest) || !record.host?.node || !Object.hasOwn(record, 'parent')
      || !isDeepStrictEqual(record.required, required) || !Array.isArray(record.steps)
      || !isDeepStrictEqual(record.steps.map(step => step.name), required)
      || record.steps.some(step => step.outcome !== 'passed' || step.commit !== commit)
      || (depth === 'release' && (!HASH.test(record.releaseDigest) || retail?.releaseDigest !== record.releaseDigest))) {
    throw new Error(`Incomplete gate result for ${commit}`);
  }
}

// A previous green receipt is judged by its own definition: it was checksummed and
// validated when written, so a later candidate filling an empty stage slot must not
// rewrite what the older receipt had to pass. Always-present stages guard against a
// receipt that dropped its core checks.
const PREVIOUS_REQUIRED_STAGES = ['resolve', 'deletes'];

export function validatePreviousReceipt(record, commit) {
  const required = record?.required;
  const steps = record?.steps;
  if (record?.commit !== commit || !Object.hasOwn(record ?? {}, 'depth')
      || !Array.isArray(required) || !Array.isArray(steps)
      || !isDeepStrictEqual(steps.map(step => step.name), required)
      || steps.some(step => step.outcome !== 'passed' || step.commit !== commit)
      || PREVIOUS_REQUIRED_STAGES.some(name => !required.includes(name))
      || record.verdict !== 'PASS') {
    throw new Error(`Incomplete gate result for ${commit}`);
  }
}

function resolveInputs({ root, cleanRoot, commit, deadline, green }) {
  const readGit = (...args) => git(root, deadline, ...args);
  const parent = readGit('show', '-s', '--format=%P', commit).trim().split(' ')[0] || null;
  const known = new Set(existsSync(green) ? readdirSync(green) : []);
  // Exclude HEAD itself. A repeat must select the same changed files as the first run.
  let base = null;
  if (parent && known.size) {
    for (const id of readGit('rev-list', '--first-parent', parent).split(/\r?\n/)) {
      if (!known.has(id + '.json')) continue;
      const previous = readRecord(join(green, id + '.json'));
      if (!Object.hasOwn(previous, 'depth')) continue; // pre-depth receipts cannot certify this gate
      // Keep the whole first batch in the deletion range; the receipt is judged by the
      // stages its own commit wrote and passed, not by this candidate's stage table.
      validatePreviousReceipt(previous, id);
      base = id;
      break;
    }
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
  if (!result.ok) throw new Error(`${result.failures.join('; ')}; ${DELETES_CLEAR_GUIDANCE}`);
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

function tapCounts(output) {
  return key => Number(output.match(new RegExp('^# ' + key + ' (\\d+)\\r?$', 'm'))?.[1]);
}

async function contracts({ run }) {
  const output = await run({ args: ['--test', '--test-concurrency=1', '--test-reporter=tap', ...CONTRACTS] });
  const count = tapCounts(output);
  if (!(count('tests') >= CONTRACTS.length) || count('pass') !== count('tests')
      || ['fail', 'cancelled', 'skipped', 'todo'].some(key => count(key) !== 0)) {
    throw new Error('Empty, skipped or incomplete foundation contracts');
  }
  return { tests: count('pass') };
}

// The landing cases stage runs the candidate's own focused owner cases for the
// paths changed since the last green receipt. Boot-only journeys stay isolated
// in the route tier, so this stage never starts a game or a browser.
async function casesStage({ cleanRoot, changed = [], run, env: baseEnv = {} }) {
  const selection = selectOwnerCases(changed);
  if (selection.gameBoots !== 0 || selection.cases.some(item => item.boot)) {
    throw new Error('Owner cases selected a game boot');
  }
  const testCases = [];
  const seen = new Set();
  const missing = [];
  for (const item of selection.cases) {
    if (item.kind !== 'node-test' || !item.path) continue;
    if (!existsSync(join(cleanRoot, item.path))) { missing.push(item.path); continue; }
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    testCases.push(item.path);
  }
  if (missing.length) throw new Error(`Selected owner cases are missing: ${missing.join(', ')}`);
  const selected = selection.cases.map(item => ({ id: item.id, command: item.command, risk: item.risk }));
  const result = { cases: selected.length, tests: 0, selected, owners: selection.owners, risk: selection.risk, gameBoots: 0 };
  if (!testCases.length) return result;
  const register = join(cleanRoot, 'scripts/test-kit/register.mjs');
  const stageEnv = existsSync(register)
    ? { ...baseEnv, NODE_OPTIONS: `--import=${pathToFileURL(register).href}` }
    : baseEnv;
  const output = await run({ name: 'owner cases', args: ['--test', '--test-concurrency=1', '--test-reporter=tap', ...testCases], env: stageEnv });
  const count = tapCounts(output);
  if (!(count('tests') >= testCases.length) || count('pass') !== count('tests')
      || ['fail', 'cancelled', 'skipped', 'todo'].some(key => count(key) !== 0)) {
    throw new Error('Empty, skipped or incomplete owner cases');
  }
  result.tests = count('pass');
  return result;
}

async function replay({ cleanRoot, run }) {
  const envelope = json(join(cleanRoot, EXPECTATION));
  return verifyQuick(await run(npmQuick()), envelope);
}

const PLAYER_ROWS = [
  'CHROMIUM_HARDWARE', 'TITLE', 'NO_DEV_HOOKS', 'SWARM_RUN_OVER', 'NO_CONSOLE_ERRORS',
  ...['SWARM', 'SWARM_AGAIN', 'ADVENTURE'].flatMap(door => ['FLIGHT', 'THRUST', 'CONTROL'].map(key => door + '_' + key)),
];

async function playerBundle({ cleanRoot, bundle, boot }) {
  const label = 'gate-' + randomUUID();
  await boot('scripts/probe-player-build.mjs', [`--root=${bundle.webRoot}`, `--label=${label}`, '--chromium-hardware']);
  const report = json(join(cleanRoot, '.devshots/play-route', label, 'report.json'));
  if (report.ok !== true || report.webRoot !== bundle.webRoot || report.sourceRoot !== false
      || report.chromiumHardware !== true || report.chromiumSoftware !== false
      || report.scope !== 'player-route' || !Array.isArray(report.results) || report.results.some(row => row.pass !== true)) {
    throw new Error('Invalid player-bundle report or wrong retail root');
  }
  for (const name of PLAYER_ROWS) {
    if (report.results.filter(row => row.name === name).length !== 1) throw new Error(`Missing or duplicate player check ${name}`);
  }
  return { rows: report.results.map(row => row.name) };
}

// Keep one disposable, verified build. It is never an rc-* or the selected Play tree.
// The cache attests only to the build. Every release still has to pass the player route.
async function retail(context) {
  const { root, cleanRoot, commit, deadline, build, env, log, run } = context;
  const { BUNDLE_INPUTS } = await import('../release-candidate.mjs');
  // ls-tree gives one object id per input root, including the locked dependencies.
  // Include the installed tools too, in case node_modules changed under the same lockfile.
  const tools = ['esbuild', 'rollup'].map(name => {
    const path = join(root, 'node_modules', name, 'package.json');
    return [name, existsSync(path) ? json(path).version : null];
  });
  // git archive applies .gitattributes eol rules to the exported bytes, so the
  // attributes are part of the cache key even though they are not bundled.
  const inputDigest = sha(JSON.stringify({
    tree: git(root, deadline, 'ls-tree', '-z', commit, '--', ...BUNDLE_INPUTS, '.gitattributes'),
    node: process.version, os: process.platform, arch: process.arch, tools,
  }));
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
  // A bad cache is a cache miss, never a gate failure: unreadable, schema-bad
  // or checksum-bad receipts and byte mismatches rebuild below, retiring the
  // old cache as part of staging the fresh one.
  let record = null;
  const discardCache = (error) => {
    record = null;
    log(`gate cache unusable (${String(error?.message || error).replace(/\s*\n\s*/g, ' ')}); rebuilding\n`);
  };
  if (existsSync(cache)) {
    try {
      record = readRecord(receipt);
      if (record.schema !== 'spaceface.gateBundle.v1' || record.outcome !== 'passed'
          || !HASH.test(record.releaseDigest) || !HASH.test(record.receiptDigest)) {
        throw new Error('Incomplete gate bundle receipt');
      }
      if (record.inputDigest !== inputDigest) record = null;
    } catch (error) {
      discardCache(error);
    }
  }
  if (record) {
    try {
      await verify(record);
    } catch (error) {
      discardCache(error);
    }
  }
  const reused = !!record;
  if (!record) {
    const fresh = await build({ env, log, deadline });
    for (const { name, argv } of webReleaseVerificationSteps({ sourceRoot: cleanRoot, includeSmoke: false })) {
      await run({ name, args: argv });
    }
    await assertBundleBytes(fresh.webRoot, fresh.digest);
    record = {
      schema: 'spaceface.gateBundle.v1', inputDigest, outcome: 'passed', releaseDigest: fresh.digest,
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
  return { inputDigest, releaseDigest: record.releaseDigest, reused };
}

// Measured once on this machine at HEAD (2026-12-15): generated --check 74 s,
// check-arch --export-commit 61 s, source reachability 41 s. Each product check
// gets about twice its measured time; the stage is their sum so one slow check
// cannot starve the next.
export const PRODUCT_STEP_MS = { generated: 150_000, architecture: 125_000, reachability: 85_000 };
const PRODUCT_STAGE_MS = PRODUCT_STEP_MS.generated + PRODUCT_STEP_MS.architecture + PRODUCT_STEP_MS.reachability;

// Release includes every landing check. Empty slots earn no pass. The bootstrap
// owns export, cleanup and finalize on either side of the committed checks.
async function checkSource({ run, commit, deadline: stageDeadline = Infinity }) {
  const step = (name, args, ms) => run({
    name, args, deadline: Math.min(Date.now() + ms, stageDeadline),
  });
  await step('Generated products', ['scripts/generated.mjs', '--check'], PRODUCT_STEP_MS.generated);
  await step('Architecture', ['scripts/engine/check-arch.mjs', '--export-commit=' + commit], PRODUCT_STEP_MS.architecture);
  await step('Source reachability', ['scripts/check-src-reachability.mjs', '--commit=' + commit], PRODUCT_STEP_MS.reachability);
  return {};
}

const stages = {
  export:          { depth: 'landing', ms: 480_000 },
  resolve:         { depth: 'landing', ms: 60_000, check: resolveInputs },
  products:        { depth: 'landing', ms: PRODUCT_STAGE_MS, check: checkSource },
  contracts:       { depth: 'landing', ms: 180_000, check: contracts },
  // A batch selects about 75 test files and they run one at a time (machine safety):
  // 6 minutes on the lead's laptop.
  cases:           { depth: 'landing', ms: 900_000, check: casesStage },
  'sim-47a':       { depth: 'landing', ms: 180_000, check: replay },
  lockset:         { depth: 'landing', ms: 300_000, check: null },
  deletes:         { depth: 'landing', ms: 300_000, check: deletesStage },
  retail:          { depth: 'release', ms: 360_000, check: retail },
  'player-bundle': { depth: 'release', ms: 540_000, check: playerBundle },
  'bundle-digest': { depth: 'release', ms: 90_000, check: async ({ bundle }) => { await bundle.verify(); return {}; } },
  cleanup:         { depth: 'landing', ms: 180_000 },
  finalize:        { depth: 'landing', ms: 30_000 },
};

export function checksFor(depth) {
  if (depth !== 'landing' && depth !== 'release') throw new Error(`Invalid gate depth: ${depth}`);
  return Object.entries(stages).filter(([, stage]) => stage.check && (depth === 'release' || stage.depth === depth));
}

// --until=<stage> (GATE-3E): the check stages in their usual order, stopping after the named
// one. A partial run is a report, never a green receipt: runGate writes no record for it.
export function checksThrough(depth, until) {
  const selected = checksFor(depth);
  if (!until) return selected;
  const index = selected.findIndex(([name]) => name === until);
  if (index < 0) throw new Error(`Invalid --until stage for ${depth} gate: ${until} (stages: ${selected.map(([name]) => name).join(', ')})`);
  return selected.slice(0, index + 1);
}

// One definition per candidate (GATE-3D): runGate is only the launcher. The required-stage
// list, validateResult and stage limits that judge a candidate come from the exported gate
// module of that candidate's own commit — never from this working-tree file, which another
// agent may have mid-edit (adding a stage here once made a passed gate fail finalize with
// "Incomplete gate result" for a candidate that had no such stage).
export function stageLimitMs(name) {
  return stages[name]?.ms;
}

export async function checkCandidate(context) {
  const { cleanRoot, commit, root, depth, runDir, progress, until } = context;
  const { runStep } = await import('../release-candidate.mjs');
  // npm and test-kit can pass loader hooks and a project directory down to children.
  // The export resolves installed packages upwards, without a checkout source overlay.
  const env = { ...process.env, INIT_CWD: cleanRoot, PWD: cleanRoot };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'NODE_TEST_CONTEXT', 'npm_config_local_prefix', 'npm_package_json', 'VERCEL_URL']) delete env[key];
  context.env = env;
  const steps = [];
  const selected = checksThrough(depth, until);
  for (const [name, stage] of selected) {
    const { start, deadline } = progress.begin(name, stage.ms);
    context.deadline = deadline;
    const logPath = join(runDir, `${name}.log`);
    const fd = openSync(logPath, 'w');
    context.log = bytes => writeSync(fd, bytes);
    context.run = ({ name: label = name, command = process.execPath, args, env: childEnv = env, deadline: stepDeadline = deadline }) =>
      runStep(label, [{ command, args, cwd: cleanRoot, env: childEnv }], { deadline: stepDeadline, capture: true, log: context.log });
    if (stage.depth === 'release') context.boot = (script, args) => context.run({
      args: ['scripts/fleet/game-lock.mjs', 'run', '--', 'node', script, ...args],
      env: { ...env, SPACEFACE_EVIDENCE_HARDWARE_GPU: '1' },
    });
    try {
      const result = await stage.check(context);
      // Every check reads the exported tree of `commit`; the record names that commit. Other agents
      // committing meanwhile cannot change what was checked, so a moving HEAD is not a failure.
      progress.checkTime();
      if (name === 'resolve') {
        Object.assign(context, result);
        progress.emit(`Candidate ${commit} base ${result.identity.base || 'all'} (${result.changed.length} paths)`);
      }
      const ms = Date.now() - start;
      steps.push({ name, commit, outcome: 'passed', ms, ...(name === 'resolve' ? { paths: result.changed.length } : result) });
      progress.last = name;
      progress.emit(`PASS ${name} ${(ms / 1000).toFixed(1)}s${result.reused ? ' (verified cache)' : ''}`);
    } catch (error) {
      writeSync(fd, '\n' + error.stack + '\n');
      throw new Error(`${error.message} (see ${logPath})`, { cause: error });
    } finally {
      closeSync(fd);
    }
  }
  const required = selected.map(([name]) => name);
  return { ...context.identity, depth, ...(until ? { until } : {}), releaseDigest: steps.find(step => step.name === 'retail')?.releaseDigest, required, steps };
}

export async function runGate({ root = ROOT, depth = 'landing', limits = {}, until = null, waitMin = null } = {}) {
  const out = join(root, '.devshots', 'fleet');
  const green = join(out, 'gate', 'green');
  const ci = process.env.CI === 'true';
  const records = ci ? join(out, 'gate', 'artifacts') : green;
  mkdirSync(records, { recursive: true });
  const waitMinutes = waitMin ?? 20;
  if (!Number.isFinite(waitMinutes) || waitMinutes < 0) throw new Error('--wait-min must be a non-negative number');
  // The exported releasePackaging module reads this when it acquires the build lock.
  process.env.SPACEFACE_RELEASE_BUILD_LOCK_WAIT_MIN = String(waitMinutes);
  const start = Date.now();
  const lines = [];
  let commit = null;
  let runId = null;
  let runDir = null;
  let status = 1;
  let failure = null;
  const progress = {
    last: 'none',
    begin(name, ms = stages[name].ms) {
      this.stage = name;
      this.start = Date.now();
      this.deadline = this.start + Math.min(ms, limits[name] ?? ms);
      return this;
    },
    checkTime() {
      if (Date.now() >= this.deadline) throw new Error(`${this.stage} exceeded its time limit`);
    },
    emit(line) {
      console.log(line);
      lines.push(line);
    },
  };
  progress.emit(`GATE RUNNING ${depth}${until ? ` --until=${until}` : ''}`);
  try {
    if (until) checksThrough(depth, until);
    const { deadline } = progress.begin('export');
    commit = git(root, deadline, 'rev-parse', '--verify', 'HEAD^{commit}').trim();
    runId = `${commit.slice(0, 12)}-${process.pid}`;
    runDir = join(out, 'gate-runs', runId);
    mkdirSync(runDir, { recursive: true });
    progress.emit(`GATE RUN ${runId}`);
    // Bootstrap from the same object as the verifier. A dirty release helper
    // (or one of its game imports) must not be able to supply a gate verdict.
    const source = git(root, deadline, 'show', commit + ':scripts/release-candidate.mjs');
    const { buildCommittedHead } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const destination = join(records, commit + '.json');
    let record;
    let exportedGate = null;
    await buildCommittedHead({
      projectRoot: root, revision: commit, depth, buildTimeoutMs: deadline - Date.now(),
      async checks(exported) {
        if (exported.commit !== commit) throw new Error('Wrong committed export');
        // Waiting for a live lock owner happens inside the export helper; it belongs to
        // the wait, not the export build, so refresh the export deadline once the lock
        // is ours.
        progress.deadline = Date.now() + Math.min(stages.export.ms, limits.export ?? stages.export.ms);
        // Under the build lock, retire any earlier pass before attempting a rerun. A partial
        // (--until) run writes no receipt, so it must not retire one either (GATE-3E).
        if (!until && existsSync(destination)) renameSync(destination, join(dirname(exported.cleanRoot), 'previous.json'));
        const gate = await exported.fromExport('fleet/gate.mjs');
        exportedGate = gate;
        progress.checkTime();
        progress.last = 'export';
        progress.emit(`PASS export ${((Date.now() - start) / 1000).toFixed(1)}s ${exported.commit}`);
        record = await gate.checkCandidate({ ...exported, out, runDir, green, progress, until });
        if (until) {
          // Fail closed when the candidate predates --until: its gate would ignore the
          // request and run every stage, and a short precheck must never look like that.
          const exportedRequired = gate.checksFor?.(depth)?.map(([name]) => name);
          const untilIndex = exportedRequired?.indexOf(until) ?? -1;
          const expected = untilIndex >= 0 ? exportedRequired.slice(0, untilIndex + 1) : null;
          if (!expected || record.until !== until || !isDeepStrictEqual(record.required, expected)) {
            throw new Error(`Exported gate at ${commit} does not support --until=${until}; land GATE-3E first`);
          }
        }
        progress.begin('cleanup', gate.stageLimitMs?.('cleanup'));
      },
    });
    progress.checkTime();
    progress.emit(`PASS cleanup ${((Date.now() - progress.start) / 1000).toFixed(1)}s`);
    progress.last = 'cleanup';
    progress.begin('finalize', exportedGate?.stageLimitMs?.('finalize'));
    // Judge the record by the candidate's own gate definition (GATE-3D): the exported
    // module that ran the stages also supplies validateResult, so a working-tree
    // gate.mjs mid-edit can neither add a required stage nor drop one.
    if (!exportedGate?.validateResult) throw new Error('Exported gate module unavailable for finalize');
    // Older exported gates still take the removed beforeProducts slot before `until`.
    if (exportedGate.validatePreviousReceipt) exportedGate.validateResult(record, commit, depth, until);
    else exportedGate.validateResult(record, commit, depth, false, until);
    progress.checkTime();
    const ms = Date.now() - start;
    if (!until) writeRecord(destination, { ...record, verdict: 'PASS', ms });
    progress.emit(until
      ? `GATE PASS ${record.commit} ${depth} --until=${until} ${(ms / 1000).toFixed(1)}s`
      : `GATE PASS ${record.commit} ${depth} ${record.releaseDigest || ''} ${(ms / 1000).toFixed(1)}s`);
    status = 0;
  } catch (error) {
    failure = { stage: progress.stage, message: error.message };
    progress.emit(`FAIL ${progress.stage}: ${error.message} (last completed: ${progress.last})`);
    progress.emit('GATE FAIL');
    status = 1;
  }
  const finishedAt = Date.now();
  if (runDir && commit) {
    const passedStages = [];
    const stageResults = {};
    for (const line of lines) {
      const pass = /^PASS (\S+) /.exec(line);
      if (pass) {
        if (!passedStages.includes(pass[1])) passedStages.push(pass[1]);
        stageResults[pass[1]] = 'passed';
        continue;
      }
      const fail = /^FAIL ([^:\s]+):/.exec(line);
      if (fail) stageResults[fail[1]] = 'failed';
    }
    const runRecord = {
      schema: 'spaceface.gateRun.v1',
      id: runId,
      commit,
      pid: process.pid,
      depth,
      until,
      verdict: status === 0 ? 'PASS' : 'FAIL',
      stages: stageResults,
      productsPassed: passedStages.includes('products') && stageResults.products === 'passed',
      lastCompleted: progress.last,
      failedStage: failure?.stage ?? null,
      error: failure?.message ?? null,
      startedAt: start,
      finishedAt,
    };
    try {
      writeAtomicFile(join(runDir, 'run.json'), JSON.stringify(runRecord, null, 2) + '\n');
    } catch (error) {
      console.error(`[gate] could not write run record: ${error.message}`);
    }
  }
  // gate-last.txt points at the last finished run and is replaced atomically at the end.
  try {
    mkdirSync(out, { recursive: true });
    const pointer = runId ? [`run-dir: .devshots/fleet/gate-runs/${runId}`, ...lines] : lines;
    writeAtomicFile(join(out, 'gate-last.txt'), pointer.join('\n') + '\n');
  } catch (error) {
    console.error(`[gate] could not write gate-last.txt: ${error.message}`);
  }
  return status;
}

// --export-only=<dir> (GATE-3E): a clean export of HEAD at <dir>, made by the same
// exporter the gate uses (buildCommittedHead in inspect mode), so stale generated
// products can be regenerated inside the export and copied back without leaking
// other agents' uncommitted working-tree edits into a checked-in product.
export async function exportHead({ root = ROOT, dir } = {}) {
  if (!dir) throw new Error('--export-only=<dir> needs a non-empty directory');
  const destination = resolve(root, dir);
  if (destination === resolve(root)) throw new Error('--export-only=<dir> must not be the checkout root');
  if (existsSync(destination) && readdirSync(destination).length) {
    throw new Error(`--export-only destination is not empty: ${destination}`);
  }
  const deadline = Date.now() + stages.export.ms;
  const commit = git(root, deadline, 'rev-parse', '--verify', 'HEAD^{commit}').trim();
  const source = git(root, deadline, 'show', commit + ':scripts/release-candidate.mjs');
  const { buildCommittedHead } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  mkdirSync(destination, { recursive: true });
  await buildCommittedHead({
    projectRoot: root, revision: commit, depth: 'landing', buildTimeoutMs: deadline - Date.now(),
    async inspect({ cleanRoot }) {
      cpSync(cleanRoot, destination, { recursive: true });
    },
  });
  console.log(`EXPORT PASS ${commit} -> ${destination}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const exportArgs = args.filter(arg => arg.startsWith('--export-only='));
  const untilArgs = args.filter(arg => arg.startsWith('--until='));
  const waitArgs = args.filter(arg => arg.startsWith('--wait-min='));
  const releaseArgs = args.filter(arg => arg === '--release');
  const rest = args.filter(arg => !arg.startsWith('--export-only=') && !arg.startsWith('--until=')
    && !arg.startsWith('--wait-min=') && arg !== '--release');
  const depth = releaseArgs.length ? 'release' : 'landing';
  const until = untilArgs.length === 1 ? untilArgs[0].slice('--until='.length) : null;
  const waitValue = waitArgs.length === 1 ? waitArgs[0].slice('--wait-min='.length) : '';
  const waitMin = waitArgs.length === 1 && /^\d+(?:\.\d+)?$/.test(waitValue) ? Number(waitValue) : null;
  const usage = () => console.error(
    'Usage: npm run gate [-- --release] [--until=<stage>] [--wait-min=N] | node scripts/fleet/gate.mjs --export-only=<dir>');
  if (rest.length || releaseArgs.length > 1 || untilArgs.length > 1 || exportArgs.length > 1 || waitArgs.length > 1
      || (exportArgs.length && (releaseArgs.length || untilArgs.length || waitArgs.length))
      || (untilArgs.length && !until) || (exportArgs.length && !exportArgs[0].slice('--export-only='.length))
      || (waitArgs.length && (waitMin === null || !Number.isFinite(waitMin)))) {
    usage();
    process.exitCode = 2;
  } else if (exportArgs.length) {
    try {
      process.exitCode = await exportHead({ dir: exportArgs[0].slice('--export-only='.length) });
    } catch (error) {
      console.error(`FAIL export-only: ${error.message}`);
      process.exitCode = 1;
    }
  } else if (untilArgs.length) {
    try {
      checksThrough(depth, until);
      process.exitCode = await runGate({ depth, until, waitMin });
    } catch (error) {
      console.error(error.message);
      usage();
      process.exitCode = 2;
    }
  } else {
    process.exitCode = await runGate({ depth, waitMin });
  }
}
