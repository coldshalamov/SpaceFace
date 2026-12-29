#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { cpus, release, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { formatVmLaneReport } from './lib/vmLaneReport.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tape = 'design/program/vm-fixtures/reference-round12-seed73311-600.json';
const tapeDigest = '9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b';
const jobs = {
  'cx-002-foundry-launch-pair': {
    lane: '1', baseline: '372b72acf163f892db64c78b4ceed86fba8d010b',
    candidate: 'f135badfa38bb4383b470c128f7dc2bfa99ee333',
    paths: ['src/render/residencyManager.js', 'src/render/renderer.js'],
  },
  'cx-024-again-soak': { lane: '1' },
  'cx-001-round12-flight-pair': {
    lane: '2', baseline: '1d6c53cfa21584a38dcff5697ed34a316a8738b9',
    candidate: '372b72acf163f892db64c78b4ceed86fba8d010b',
    paths: ['src/render/arenaSets/foundrySet.js', 'src/systems/aiPorts.js'],
  },
  'cx-001-nocturne-local-light-pair': {
    lane: '2', baseline: '331c45688f507b165985441a91afb69c317f713b',
    candidate: '0d64b3450ee3a972da48a39a6a2cf8f0d52367a7',
    paths: ['src/render/illustratedSurface.js'],
  },
};

const { values } = parseArgs({ options: {
  lane: { type: 'string' }, job: { type: 'string' }, backend: { type: 'string' },
  pairs: { type: 'string' }, label: { type: 'string' }, 'dry-run': { type: 'boolean' },
  resume: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
} });

if (values.help) {
  console.log(`node scripts/run-vm-lane.mjs --lane=1|2 --backend=d3d11|software [--pairs=3] [--label=<id>] [--dry-run]
Resume an interrupted job with the same options, an explicit --label, and --resume.
Lane 1 measures cold Foundry launches. Lane 2 measures the recorded Round 12 fight.
Lane 1 dwell arms hold 6 s on the title plus 4 s of setup before the one door press, then launch;
the dash arms press the door immediately.
Use --job=cx-024-again-soak for repeated restarts in one session on the current checkout.
Use --job=cx-001-nocturne-local-light-pair for the isolated point and spot shader comparison.
Software is a one-pair functional smoke by default. Hardware runs default to three matched pairs.`);
  process.exit(0);
}

if (values.lane && !['1', '2'].includes(values.lane)) throw new Error('Choose --lane=1 or --lane=2');
const job = values.job ?? Object.keys(jobs).find(key => jobs[key].lane === values.lane);
if (!job || !Object.hasOwn(jobs, job)) throw new Error('Choose a known --job or --lane');
const { lane, baseline, candidate, paths } = jobs[job];
const againSoak = job === 'cx-024-again-soak';
if (values.lane && lane !== values.lane) throw new Error(`${job} belongs to lane ${lane}`);
const backend = values.backend;
if (!['d3d11', 'software'].includes(backend)) throw new Error('Choose --backend=d3d11 or --backend=software');
if (againSoak && values.pairs !== undefined) throw new Error('--pairs is for comparisons, not the Again soak');
const pairs = againSoak ? undefined : Number(values.pairs ?? (backend === 'd3d11' ? 3 : 1));
if (!againSoak && (!Number.isInteger(pairs) || pairs < 1 || pairs > 10)) {
  throw new Error('--pairs must be an integer from 1 to 10');
}
const againCycles = againSoak ? (backend === 'd3d11' ? 10 : 2) : undefined;
if (values.resume && !values.label) throw new Error('--resume requires the original --label');
const label = values.label ?? `${job}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(label)) throw new Error('Choose a label with letters, digits, underscores, or hyphens');

const output = `.devshots/vm-lanes/${label}`;
const steps = [];
function add(name, script, args, game = false, report) {
  steps.push({ name, script, args, game, ...(report ? { report } : {}) });
}
for (const [arm, sha] of Object.entries({ baseline, candidate })) {
  if (!sha) continue;
  add(`${arm}-source`, 'scripts/create-source-baseline.mjs', [
    `--commit=${sha}`, ...paths.map(path => `--path=${path}`), `--out=${output}/${arm}.json.gz`,
  ]);
}

function addLaunch(name, arm, titleMs, setupMs) {
  const capture = `${label}-${name}`;
  add(name, 'scripts/probe-player-build.mjs', [
    '--route-only', '--swarm-launch-only', backend === 'd3d11' ? '--chromium-hardware' : '--chromium-software',
    `--baseline-source=${output}/${arm}.json.gz`, `--title-dwell-ms=${titleMs}`, `--setup-dwell-ms=${setupMs}`,
    `--label=${capture}`,
  ], true, `.devshots/play-route/${capture}/report.json`);
}

if (againSoak) {
  const capture = `${label}-again`;
  add('again-soak', 'scripts/probe-player-build.mjs', [
    '--route-only', '--swarm-again-only', `--again-cycles=${againCycles}`,
    backend === 'd3d11' ? '--chromium-hardware' : '--chromium-software', `--label=${capture}`,
  ], true, `.devshots/play-route/${capture}/report.json`);
} else if (lane === '1') {
  // Dwell arms: a 6 s title dwell and a 4 s setup dwell both sit on the title before the one door
  // press, so the measured launch starts from a settled title. Dash arms press the door immediately.
  for (let pair = 1; pair <= pairs; pair++) {
    const order = pair % 2 === 1 ? ['baseline', 'candidate'] : ['candidate', 'baseline'];
    for (const arm of order) addLaunch(`dwell-${pair}-${arm}`, arm, 6000, 4000);
  }
  if (backend === 'd3d11') {
    for (const arm of ['baseline', 'candidate']) addLaunch(`dash-${arm}`, arm, 0, 0);
  }
} else {
  for (let pair = 1; pair <= pairs; pair++) {
    const dest = `${output}/round12-${pair}`;
    add(`round12-${pair}`, 'scripts/probe-adaptive-combat-pace.mjs', [
      `--tape=${tape}`, '--transfer', '--delivery-trace',
      ...(backend === 'd3d11' ? ['--hardware'] : []), ...(pair % 2 === 0 ? ['--reverse'] : []),
      ...(job === 'cx-001-nocturne-local-light-pair' && backend === 'd3d11' ? ['--gpu-color-witness'] : []),
      `--baseline-source=${output}/baseline.json.gz`, `--candidate-source=${output}/candidate.json.gz`, `--out=${dest}`,
    ], true, `${dest}/report.json`);
  }
  addLaunch('ordinary-foundry', 'candidate', 0, 0);
  add('adventure-authority', 'scripts/bench-sim-fight.mjs', [
    '--scene=adventure', '--steps=360', '--warm=60', '--ordinary-replies', '--hash', '--rounds=1',
    `--source-baseline=${baseline}`, '--source-modules=src/systems/aiPorts.js', `--out=${output}/adventure-authority.json`,
  ], false, `${output}/adventure-authority.json`);
}

const plan = { schema: 'spaceface.vm-lane.v1', job, lane, label, backend, pairs, baseline, candidate, paths, output, steps,
  ...(againSoak ? { againCycles } : {}) };
if (values['dry-run']) {
  console.log(JSON.stringify({ ...plan, resume: values.resume === true }, null, 2));
  process.exit(0);
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
}

if (git(['status', '--porcelain', '--untracked-files=no'])) throw new Error('Run measurements from a clean VM checkout');
const checkout = git(['rev-parse', 'HEAD']);
execFileSync(process.execPath, ['scripts/check-committed-boot-dependencies.mjs', checkout], {
  cwd: root, stdio: 'inherit', windowsHide: true,
});
for (const sha of [baseline, candidate]) {
  if (!sha) continue;
  try { git(['--no-lazy-fetch', 'cat-file', '-e', `${sha}^{commit}`]); }
  catch { throw new Error(`Fetch the pinned source before running: git fetch --depth=1 origin ${sha}`); }
}
if (lane === '2') {
  const bytes = await readFile(resolve(root, tape));
  if (createHash('sha256').update(bytes).digest('hex') !== tapeDigest) throw new Error('Round 12 input tape checksum differs');
  if (git(['diff', '--name-only', candidate, 'HEAD', '--', 'src/systems/aiPorts.js'])) {
    throw new Error('The working Adventure AI differs from the pinned candidate. Use a clean checkout with the candidate AI.');
  }
}

const adapters = [];
if (process.platform === 'win32') {
  const rows = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion | ConvertTo-Json -Compress'],
  { encoding: 'utf8', timeout: 10_000, windowsHide: true }).trim();
  if (rows) adapters.push(...[JSON.parse(rows)].flat());
}
if (backend === 'd3d11' && !adapters.some(row => /NVIDIA.*T4\b/i.test(row.Name ?? '') && row.DriverVersion)) {
  throw new Error('D3D11 measurement needs the NVIDIA T4 Windows driver. Use --backend=software for a route smoke.');
}

const browsers = [process.env.SF_CHROMIUM, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].filter(Boolean);
let chrome;
for (const path of browsers) {
  try { await access(path); chrome = path; break; }
  catch { /* Playwright falls back to its installed Chromium. */ }
}
const host = { platform: process.platform, osRelease: release(), cpu: cpus()[0]?.model, cores: cpus().length,
  ramGiB: Math.round(totalmem() / 2 ** 30), node: process.version, adapters, browser: chrome ?? 'Playwright Chromium' };
const manifest = resolve(root, output, 'run.json');
const results = values.resume ? JSON.parse(await readFile(manifest, 'utf8')) : null;
if (results && (results.checkout !== checkout || JSON.stringify(results.plan) !== JSON.stringify(plan)
    || JSON.stringify(results.host) !== JSON.stringify(host))) {
  throw new Error('Resume requires the same checkout, plan, and host graphics setup. Start a new label if they changed.');
}
if (!results) {
  await mkdir(resolve(root, '.devshots/vm-lanes'), { recursive: true });
  await mkdir(resolve(root, output));
}
const run = results ?? { plan, checkout, host, startedAt: new Date().toISOString(), steps: {} };

async function checkpoint() {
  await writeFile(`${manifest}.tmp`, `${JSON.stringify(run, null, 2)}\n`);
  await rename(`${manifest}.tmp`, manifest);
}

function execute(step, args) {
  const command = [step.script, ...args];
  const child = spawn(process.execPath, step.game ? ['scripts/fleet/game-lock.mjs', 'run', '--', process.execPath, ...command] : command, {
    cwd: root, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, ...(chrome ? { SF_CHROMIUM: chrome } : {}), SPACEFACE_TEST_VISIBLE: '0' },
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0 || (code === 1 && step.name === 'again-soak')) resolve(code);
      else reject(new Error(`Process exited ${code ?? signal}`));
    });
  });
}

async function verifyReport(step, reportFile, exitCode) {
  const report = JSON.parse(await readFile(resolve(root, reportFile), 'utf8'));
  let renderers = [];
  if (step.name === 'again-soak') {
    const soak = report.swarmAgainSoak;
    if (report.scope !== 'swarm-again' || soak?.requested !== againCycles || soak.runs?.length !== againCycles) {
      throw new Error('Again route ended before it measured every restart');
    }
    const failures = report.results?.filter(row => !row.pass);
    if (exitCode && (!failures?.length || failures.some(row => row.name !== 'SWARM_AGAIN_TO_CONTROL'))) {
      throw new Error('Again route failed a non-timing check; see the raw report');
    }
    renderers = soak.runs.map((run, index) => {
      const picture = report.resolutionEvidence?.captures?.[run.capture];
      if (run.cycle !== index + 1 || run.error || run.evidence?.status !== 'submitted'
        || !Number.isFinite(run.evidence.againToFirstControlMs) || run.evidence.againToFirstControlMs < 0
        || picture?.worldRaster?.width !== 1280 || picture?.worldRaster?.height !== 720) {
        throw new Error(`Again ${index + 1} is missing a controlled 1280×720 capture`);
      }
      return picture.gpu?.renderer;
    });
  } else if (step.script === 'scripts/probe-player-build.mjs') {
    const expected = step.name.endsWith('-baseline') ? baseline : candidate;
    if (report.sourceOverlay?.sourceCommit !== expected || report.sourceOverlay?.fileCount !== paths.length) {
      throw new Error('Launch report does not identify the expected scoped source overlay');
    }
    const picture = report.resolutionEvidence?.captures?.['02-swarm-reveal.png'];
    if (picture?.worldRaster?.width !== 1280 || picture?.worldRaster?.height !== 720) {
      throw new Error('Launch did not capture a 1280×720 world raster');
    }
    renderers = [picture?.gpu?.renderer];
  } else if (step.script === 'scripts/probe-adaptive-combat-pace.mjs') {
    if (report.tapeSha256 !== tapeDigest || report.arms?.length !== 2) throw new Error('Round 12 report is missing a pinned tape arm');
    if (report.viewport?.width !== 1280 || report.viewport?.height !== 720 || report.deviceScaleFactor !== 1) {
      throw new Error('Round 12 did not use the fixed 1280×720 viewport');
    }
    renderers = report.arms.map(arm => arm.backend);
  }
  if (step.game && backend === 'd3d11' && !renderers.every(name => /\bT4\b/i.test(name ?? ''))) {
    throw new Error(`Chrome did not report the expected T4 renderer: ${renderers.join(', ') || 'unavailable'}`);
  }
}

let failed = false;
for (const step of steps) {
  const previous = run.steps[step.name];
  if (previous?.status === 'complete') continue;
  const attempt = (previous?.attempt ?? 0) + 1;
  let report = step.report;
  const args = step.args.map(arg => {
    if (attempt === 1 || !report) return arg;
    if (arg.startsWith('--label=')) {
      const oldLabel = arg.slice('--label='.length);
      report = report.replace(`/${oldLabel}/`, `/${oldLabel}-try${attempt}/`);
      return `${arg}-try${attempt}`;
    }
    if (arg.startsWith('--out=')) {
      const oldPath = arg.slice('--out='.length);
      const newPath = oldPath.endsWith('.json') ? oldPath.replace(/\.json$/, `-try${attempt}.json`) : `${oldPath}-try${attempt}`;
      report = report.replace(oldPath, newPath);
      return `--out=${newPath}`;
    }
    return arg;
  });
  const receipt = { attempt, status: 'running', startedAt: new Date().toISOString(), report };
  run.steps[step.name] = receipt;
  await checkpoint();
  console.log(`VM lane ${lane} · ${step.name}`);
  try {
    const exitCode = await execute(step, args);
    if (report) await verifyReport(step, report, exitCode);
    receipt.status = 'complete';
  } catch (error) {
    receipt.status = 'failed';
    receipt.error = error.message;
    failed = true;
  }
  receipt.endedAt = new Date().toISOString();
  await checkpoint();
  if (failed) break;
}

await writeFile(resolve(root, output, 'summary.md'), await formatVmLaneReport(run, root));
console.log(`Result: ${output}/summary.md`);
if (failed) process.exitCode = 1;
