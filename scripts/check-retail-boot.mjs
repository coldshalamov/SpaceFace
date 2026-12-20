// scripts/check-retail-boot.mjs - "it opened on my machine" gate for the RETAIL bundle (O24).
//
//   node scripts/check-retail-boot.mjs                  build the retail bundle, then fly it
//   node scripts/check-retail-boot.mjs --use-existing   skip the build; fly the build/web already on disk
//   node scripts/check-retail-boot.mjs --dir=<path>     fly some other prebuilt retail folder (implies no build)
//   node scripts/check-retail-boot.mjs --dry-run        validate arguments, print the plan, launch nothing
//
// WHY THIS EXISTS. Every source check boots the raw-ES-module dev route (node server.js, importmap,
// window.SF exposed). The route players actually receive is the esbuild bundle in build/web: minified,
// code-split into hashed chunks, module workers rewritten, SF_DEBUG_ONLY statements dropped. A bundle that
// builds green but throws on its first line, 404s a chunk, or serves an empty page is invisible to every
// other gate. This one builds exactly what Vercel builds (npm run build:bundle), checks the bundle's
// shape, then flies the shipped route.
//
// ONE JOURNEY. The flying itself is the shared player journey, not a route of this script's own:
// scripts/probe-player-build.mjs runs title -> Swarm (starter yard, pause/resume, focus loss, lost
// graphics context, retire, Again) -> title return -> Adventure in one session on the built root, and
// scripts/lib/playerJourney.mjs judges the report (the same contract the fleet gate and gate:show
// use). This script is the adapter around it: it owns the build and the bundle-shape isolation checks,
// spawns the journey once, and translates its verdict. `--mode` stays accepted for compatibility; the
// journey flies both doors in one session, which covers either single-door request as a superset.
// The journey contract requires the hardware Chromium path, so on Windows this runs
// --chromium-hardware; elsewhere it asks for software Chromium and the shared judge refuses the
// report rather than pass a route the contract does not cover (fail closed, with the reason named).
//
// Checks (one PASS/FAIL line each; exit 1 if any fails, exit 2 on bad arguments):
//   build           scripts/build-bundle.mjs exits 0                       (skipped with --use-existing / --dir)
//   bundle-shape    index.html loads ./main.js, no importmap / ./src/ refs, hashed chunks + release receipt exist
//   player-journey  the shared journey report passes on this root (every row once, no failed row,
//                   no dev hooks, no console errors; see scripts/lib/playerJourney.mjs)
//
// DELIBERATE CHOICES.
//  * build-bundle.mjs publishes only to build/web (lock + atomic swap + path guards, Vercel-critical), so the
//    default mode builds THERE; evidence (report.json here, journey report + screenshots under
//    .devshots/play-route/<label>/) goes to ignored folders. Nothing here edits or redirects the builder.
//  * The journey probe serves the bundle itself (production server.js: the shared gameServer core with
//    vercel.json's COOP/COEP pair, because the web entry is gated on crossOriginIsolated), acquires the
//    game lock when it does not inherit one, and owns its budgets. This script keeps no second server
//    and no second browser route to drift from it.
//  * Do NOT set VERCEL_URL when running this: it would pin chunk URLs to /_releases/<deployment>/ (see
//    scripts/lib/vercelReleaseBase.mjs) and the local server has no such rewrite. The build and journey
//    children both run with it removed.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import staticCachePolicy from './lib/staticCachePolicy.cjs';
import { validatePlayerJourneyReport } from './lib/playerJourney.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEFAULT_WEB_ROOT = join(ROOT, 'build', 'web');
const DEFAULT_OUT_DIR = join(ROOT, '.devshots', 'retail-boot');
const DEFAULT_BUILD_TIMEOUT_MS = 1_800_000;
const JOURNEY_TIMEOUT_MS = 1_800_000;

export const CHECK_NAMES = Object.freeze([
  'build', 'bundle-shape', 'player-journey',
]);

export class UsageError extends Error {}

const USAGE = [
  'usage: node scripts/check-retail-boot.mjs [options]',
  '  --mode=adventure|swarm   door to cover (default adventure); the shared journey flies both doors in one session',
  '  --use-existing           skip the build and fly the build/web already on disk',
  '  --dir=<path>             fly this prebuilt retail folder instead of build/web (implies --use-existing)',
  '  --out=<path>             evidence folder (default .devshots/retail-boot)',
  `  --build-timeout-ms=<n>   give the bundle build this long (default ${DEFAULT_BUILD_TIMEOUT_MS})`,
  '  --dry-run                validate arguments and print the plan; build, serve and launch nothing',
  '  --help                   this text',
].join('\n');

function positiveInt(flag, raw) {
  if (!/^\d+$/.test(String(raw))) throw new UsageError(`${flag} needs a whole number of milliseconds, got "${raw}"`);
  const value = Number(raw);
  if (value < 1000) throw new UsageError(`${flag} must be at least 1000 ms, got ${value}`);
  return value;
}

function pathFlag(flag, raw) {
  if (!raw) throw new UsageError(`${flag} needs a path`);
  return isAbsolute(raw) ? resolve(raw) : resolve(process.cwd(), raw);
}

/** Parse argv (without node + script). Throws UsageError on anything unknown or malformed. */
export function parseArgs(argv) {
  const options = {
    dryRun: false, help: false, build: true, mode: 'adventure', webRoot: DEFAULT_WEB_ROOT, outDir: DEFAULT_OUT_DIR,
    buildTimeoutMs: DEFAULT_BUILD_TIMEOUT_MS,
  };
  for (const arg of argv) {
    const eq = arg.indexOf('=');
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const value = eq === -1 ? null : arg.slice(eq + 1);
    const bare = (name) => {
      if (value !== null) throw new UsageError(`${name} takes no value`);
    };
    switch (flag) {
      case '--dry-run': bare(flag); options.dryRun = true; break;
      case '--help': case '-h': bare(flag); options.help = true; break;
      case '--use-existing': bare(flag); options.build = false; break;
      case '--mode':
        if (value !== 'adventure' && value !== 'swarm') throw new UsageError('--mode must be adventure or swarm');
        options.mode = value;
        break;
      case '--dir': options.webRoot = pathFlag(flag, value); options.build = false; break;
      case '--out': options.outDir = pathFlag(flag, value); break;
      case '--build-timeout-ms': options.buildTimeoutMs = positiveInt(flag, value); break;
      default: throw new UsageError(`unknown argument "${arg}"`);
    }
  }
  return options;
}

const display = (path) => {
  const rel = relative(ROOT, path);
  return (rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : path).split(sep).join('/');
};

// One flag computation for the plan text and the real spawn, so the printed
// plan can never name a Chromium mode the run did not use.
const journeyChromiumFlag = () => (process.platform === 'win32' ? '--chromium-hardware' : '--chromium-software');

/** The lines --dry-run prints (and a real run prints as its header). Pure: touches nothing. */
export function buildPlan(options) {
  return [
    `mode: ${options.build ? 'build then fly' : 'fly an existing bundle (no build)'}`,
    options.build
      ? `build: node scripts/build-bundle.mjs -> build/web (about 900 MB, several minutes; limit ${options.buildTimeoutMs} ms)`
      : 'build: skipped',
    'bundle-shape: index.html -> ./main.js, no importmap or ./src/ refs, hashed chunks and release receipt present',
    `journey: shared player journey (node scripts/probe-player-build.mjs --root=<bundle> ${journeyChromiumFlag()}) on ${display(options.webRoot)}`,
    `route: title -> Swarm (starter yard, pause/resume, focus, graphics recovery, Again) -> title return -> Adventure in one session; covers the requested ${options.mode} door and the other`,
    'judged by: scripts/lib/playerJourney.mjs (every journey row once, no failed row, no dev hooks, no console errors)',
    'fails on: build error, a bundle-shape problem, a failed/missing/duplicate journey row, or a report for the wrong root',
    `evidence: ${display(options.outDir)}/report.json + the journey report and screenshots under .devshots/play-route/<label>/`,
    `checks: ${CHECK_NAMES.join(', ')}`,
  ];
}

// ---------------------------------------------------------------------------------------------
// Static bundle-shape check (no browser)
// ---------------------------------------------------------------------------------------------

/** Cheap structural facts about a retail folder. Returns the list of problems (empty = fine). */
export async function bundleShapeProblems(webRoot) {
  const problems = [];
  const indexPath = join(webRoot, 'index.html');
  if (!existsSync(indexPath)) return [`${display(indexPath)} is missing`];
  const html = await readFile(indexPath, 'utf8');
  if (!html.includes('<script type="module" src="./main.js"></script>')) {
    problems.push('index.html does not load the bundled ./main.js entry');
  }
  if (/importmap/i.test(html)) problems.push('index.html still carries an importmap (dev route leaked into retail)');
  if (/["'(]\s*\.\/src\//.test(html)) problems.push('index.html still references the raw ./src/ tree');
  if (!existsSync(join(webRoot, 'main.js'))) problems.push('main.js is missing');
  if (!existsSync(join(webRoot, 'spaceface-release-build.json'))) problems.push('spaceface-release-build.json (release receipt) is missing');
  const names = await readdir(webRoot);
  if (!names.some((name) => staticCachePolicy.isHashedChunkPath(name))) {
    problems.push('no content-hashed chunk (<name>-<hex hash>.js) found - not a code-split retail build');
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------------

function runBuild(timeoutMs) {
  return new Promise((resolveBuild) => {
    const env = { ...process.env };
    delete env.VERCEL_URL;        // would pin chunk URLs to /_releases/<deployment>/
    const child = spawn(process.execPath, [join(ROOT, 'scripts', 'build-bundle.mjs')], { cwd: ROOT, env, stdio: 'inherit' });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.once('error', (error) => { clearTimeout(timer); resolveBuild({ ok: false, detail: `could not start the builder: ${error.message}` }); });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (timedOut) resolveBuild({ ok: false, detail: `build exceeded ${timeoutMs} ms and was stopped` });
      else if (code === 0) resolveBuild({ ok: true, detail: 'build/web produced by scripts/build-bundle.mjs' });
      else resolveBuild({ ok: false, detail: `build-bundle.mjs failed (${signal ? `signal ${signal}` : `exit ${code}`})` });
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Shared player journey (the probe owns the session; this adapter owns the spawn and the verdict)
// ---------------------------------------------------------------------------------------------

/**
 * Judge a journey report through the one shared contract. Failed rows are named
 * from the report itself; a clean-looking report still has to pass
 * validatePlayerJourneyReport (root, flags, every row exactly once).
 */
export function judgePlayerJourneyReport(report, webRoot, exitCode = 0) {
  if (!report || typeof report !== 'object') {
    return { ok: false, detail: `journey probe produced no report (exit ${exitCode})` };
  }
  const failedRows = (Array.isArray(report.results) ? report.results : [])
    .filter((row) => row?.pass !== true).map((row) => row?.name || '(unnamed)');
  if (failedRows.length) {
    return { ok: false, detail: `journey failed rows: ${failedRows.join(', ')}` };
  }
  // Fail closed on the probe's own verdict: a nonzero exit (timeout kill,
  // spawn error, early death) means any report on disk may be stale, however
  // clean it looks. The siblings refuse the same way before judging.
  if (exitCode !== 0) {
    return { ok: false, detail: `journey probe exited ${exitCode} without a clean run; report not trusted` };
  }
  try {
    const judged = validatePlayerJourneyReport(report, { webRoot });
    return { ok: true, detail: `shared player journey passed ${judged.rows.length} rows on this bundle`, journey: judged };
  } catch (error) {
    return { ok: false, detail: error.message };
  }
}

function runJourneyProbe(webRoot, timeoutMs) {
  // Unique per run (the fleet gate's randomUUID label, plus pid): the probe
  // creates this folder fresh, so a stale report from an earlier run can
  // never sit where this run reads it.
  const label = `retail-boot-${process.pid}-${randomUUID()}`;
  const reportPath = join(ROOT, '.devshots', 'play-route', label, 'report.json');
  const modeFlag = journeyChromiumFlag();
  const probePath = join(ROOT, 'scripts', 'probe-player-build.mjs');
  return new Promise((resolveRun) => {
    const env = { ...process.env };
    delete env.VERCEL_URL;        // would pin chunk URLs to /_releases/<deployment>/
    const child = spawn(process.execPath,
      [probePath, `--root=${webRoot}`, `--label=${label}`, modeFlag],
      { cwd: ROOT, env, windowsHide: true });
    let out = '';
    let settled = false;
    const onData = (data) => {
      out += data.toString();
      if (out.length > 4_000_000) out = out.slice(-2_000_000);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const finishRun = async (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let report = null;
      try { report = JSON.parse(await readFile(reportPath, 'utf8')); } catch { /* verdict names the missing report */ }
      resolveRun({ code, out, label, reportPath, report });
    };
    const timer = setTimeout(() => { out += `\n[journey probe exceeded ${timeoutMs} ms and was stopped]`; child.kill(); }, timeoutMs);
    child.once('error', (error) => { out += `\n[journey probe spawn error: ${error.message}]`; void finishRun(-1); });
    child.once('close', (code) => void finishRun(code ?? -1));
  });
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------

export async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
    if (options.help) { console.log(USAGE); return 0; }
    if (!options.build && !existsSync(join(options.webRoot, 'index.html'))) {
      throw new UsageError(`no retail bundle at ${display(options.webRoot)} (index.html missing); run "npm run build:bundle" or drop --use-existing/--dir`);
    }
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`[retail-boot] ${error.message}`);
    console.error(USAGE);
    return 2;
  }

  for (const line of buildPlan(options)) console.log(`[retail-boot] plan ${line}`);
  if (options.dryRun) {
    console.log('[retail-boot] dry-run OK: arguments valid, nothing built, served or launched');
    return 0;
  }

  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
    console.log(`[retail-boot] ${ok ? 'PASS' : 'FAIL'} ${name} - ${detail}`);
  };
  const startedAt = Date.now();
  let artifact = null;
  let journey = null;
  try {
    if (options.build) {
      const built = await runBuild(options.buildTimeoutMs);
      record('build', built.ok, built.detail);
      if (!built.ok) return finish(results, options, startedAt, null, null);
    } else {
      console.log('[retail-boot] SKIP build - flying the bundle already on disk');
    }

    const problems = await bundleShapeProblems(options.webRoot);
    record('bundle-shape', problems.length === 0, problems.length ? problems.join('; ') : 'index.html -> ./main.js, no importmap, hashed chunks and release receipt present');
    if (problems.length) return finish(results, options, startedAt, null, null);
    const releaseReceipt = await readFile(join(options.webRoot, 'spaceface-release-build.json'));
    const receipt = JSON.parse(releaseReceipt);
    artifact = { receiptSha256: createHash('sha256').update(releaseReceipt).digest('hex'),
      schema: receipt.schema ?? null, outputDigest: receipt.output?.digest ?? null };

    const run = await runJourneyProbe(options.webRoot, JOURNEY_TIMEOUT_MS);
    journey = { label: run.label, reportPath: display(run.reportPath), exitCode: run.code };
    const judged = judgePlayerJourneyReport(run.report, options.webRoot, run.code);
    record('player-journey', judged.ok, judged.ok
      ? `${judged.detail} (report: ${journey.reportPath})`
      : `${judged.detail} (probe exit ${run.code}; report: ${journey.reportPath})`);
    if (judged.ok) journey.rows = judged.journey.rows;
    if (!judged.ok && run.out) {
      const tail = run.out.trim().split(/\r?\n/).slice(-5).join(' | ');
      if (tail) console.log(`[retail-boot] journey log tail: ${tail.slice(0, 600)}`);
    }
  } catch (error) {
    record('harness', false, String(error && error.stack || error).split('\n').slice(0, 3).join(' | '));
  }
  return finish(results, options, startedAt, journey, artifact);
}

async function finish(results, options, startedAt, journey, artifact = null) {
  const failed = results.filter((entry) => !entry.ok);
  try {
    await mkdir(options.outDir, { recursive: true });
    await writeFile(join(options.outDir, 'report.json'), `${JSON.stringify({
      pass: failed.length === 0, elapsedMs: Date.now() - startedAt, webRoot: display(options.webRoot),
      built: options.build, mode: options.mode, artifact, journey, results,
    }, null, 2)}\n`, 'utf8');
  } catch { /* evidence is best-effort; the verdict stands without it */ }
  console.log(failed.length
    ? `[retail-boot] FAIL ${failed.length} of ${results.length} check(s): ${failed.map((entry) => entry.name).join(', ')}`
    : `[retail-boot] PASS all ${results.length} checks in ${Math.round((Date.now() - startedAt) / 1000)}s`);
  return failed.length ? 1 : 0;
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().then((code) => process.exit(code), (error) => {
    console.error('[retail-boot] FAILED:', error);
    process.exit(1);
  });
}
