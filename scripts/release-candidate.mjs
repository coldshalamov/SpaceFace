#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

// The landing bootstrap loads this one module from a Git blob before an export
// exists. It supplies projectRoot explicitly and imports project code after export.
const ROOT = import.meta.dirname && resolve(import.meta.dirname, '..');
const BUILD_LIMIT_MS = (Number(process.env.RC_BUILD_LIMIT_MIN) || 6) * 60_000;
const VERIFY_LIMIT_MS = (Number(process.env.RC_VERIFY_LIMIT_MIN) || 15) * 60_000;
const windows = process.platform === 'win32';

// Keep the release archive and the cache key in sync. Tests and the smoke server
// consume the bundle, but changing them cannot change its bytes.
const common = ['src', 'scripts', 'styles', 'index.html', 'package.json', 'package-lock.json'];
export const BUNDLE_INPUTS = [...common, 'assets', 'vendor'];
const headless = ['test', 'design/program/engine', 'electron', 'SAVE_SCHEMA.md',
  'docs/MODULE_MAP.md', 'docs/SYSTEM_REGISTRY.md', 'docs/EVENT_ROUTING.md'];
const gatePaths = {
  // The place cook measures the committed GLBs, shared images and title plates.
  // Keep authored sources and the rest of the UI art out of the landing export.
  landing: [...headless, ...common, 'vendor', 'assets/wreck-court/variants.json', 'assets/cooked',
    'assets/ships/render-packages/pilots.json', 'assets/ships/render-packages/flight-static-v3.json',
    'assets/ships/release/release_manifest.json',
    'assets/ships/release/render-packages', 'assets/ui/generated/title', 'assets/ui/brand',
    'assets/background/foundry-props.bin',
    'assets/background/foundry-light-bake.bin', 'assets/background/foundry-light-bake.json',
    'assets/background/env/deep_space_2k.hdr', 'assets/background/env/deep_space_2k.f16.bin',
    'assets/background/env/deep_space_2k.f16.json',
    'assets/background/env/deep_space_2k.cube.bin', 'assets/background/env/deep_space_2k.cube.json',
    'assets/ships/parts/parts_manifest.json',
    'tools/blender/forge/pickups/pickup_kit.py', 'tools/blender/forge/forge.py'],
  release: [...headless, ...BUNDLE_INPUTS, 'server.js', 'vercel.json'],
};

function stopOwnedTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (windows) {
    const killed = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore', timeout: 5000, windowsHide: true,
    });
    if (killed.status !== 0) child.kill('SIGKILL');
    return;
  }
  try { process.kill(-child.pid, 'SIGKILL'); }
  catch (error) { if (error.code !== 'ESRCH') child.kill('SIGKILL'); }
}

export async function runStep(name, jobs, { deadline, capture = false, streamTar = false, log }) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error(`${name}: time limit reached before the step started`);
  console.log(`[release] ${name}`);
  const children = jobs.map(({ command, args, cwd, env }, index) => spawn(command, args, {
    cwd, env, windowsHide: true, detached: !windows,
    stdio: [streamTar && index === 1 ? 'pipe' : 'ignore',
      capture || log || (streamTar && index === 0) ? 'pipe' : 'inherit', log ? 'pipe' : 'inherit'],
  }));
  let output = '';
  if (capture) children[0].stdout.setEncoding('utf8').on('data', data => { output += data; });
  if (log) {
    children[0].stdout.on('data', log);
    children[0].stderr.on('data', log);
  }
  const stop = () => { for (const child of children) stopOwnedTree(child); };
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; stop(); }, remaining);
  const completed = children.map((child, index) => new Promise((accept, reject) => {
    child.once('error', error => { reject(error); stop(); });
    child.once('close', (code, signal) => {
      if (code === 0) accept();
      else { reject(new Error(`${jobs[index].command} exited with ${signal || code}`)); stop(); }
    });
  }));
  if (streamTar) completed.push(pipeline(children[0].stdout, children[1].stdin));
  try {
    const results = await Promise.allSettled(completed);
    if (timedOut || Date.now() >= deadline) throw new Error(`${name}: exceeded the available time limit`);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw new Error(`${name}: ${failure.reason.message}`, { cause: failure.reason });
    return output;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildCleanBundle({ root, cleanRoot, deadline, env, log }) {
  const { assertReleasePathSafe } = await import('./lib/releasePackaging.mjs');
  const { requireBundleDigest } = await import('./deploy-web.mjs');
  await runStep('Build clean bundle', [{
    command: process.execPath, args: ['scripts/build-bundle.mjs'], cwd: cleanRoot, env,
  }], { deadline, log });
  const webRoot = join(cleanRoot, 'build', 'web');
  await assertReleasePathSafe({ root, path: webRoot, label: 'clean bundle' });
  return { webRoot, digest: requireBundleDigest(webRoot) };
}

// The build-only gate and the release candidate use the same committed tree and bundler.
// Installed dependencies are resolved upwards through the checkout, never copied into the export.
export async function buildCommittedHead({
  projectRoot = ROOT,
  publish = false,
  buildTimeoutMs = BUILD_LIMIT_MS,
  // A landing owns the checks around buildCleanBundle in the same temporary export.
  checks,
  depth,
  // Product checks on disposable copies have no build, publication or shared gate receipt.
  inspect,
  // Any committed revision, e.g. origin/master when this checkout carries unpublished commits.
  revision = 'HEAD',
} = {}) {
  const root = resolve(projectRoot);
  const deadline = Date.now() + buildTimeoutMs;
  if (inspect && (checks || publish)) throw new Error('Export inspection cannot build or publish a candidate');
  if (checks && publish) throw new Error('Landing checks cannot publish a candidate');
  if (checks && !Object.hasOwn(gatePaths, depth)) throw new Error('Invalid gate depth');
  const paths = inspect ? gatePaths.landing : checks ? gatePaths[depth] : null;
  const commit = (await runStep('Resolve committed HEAD', [{ command: 'git', args: ['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`], cwd: root }],
    { deadline, capture: true })).trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw new Error('Resolve committed HEAD: invalid Git object ID');
  const short = commit.slice(0, 12);
  const buildRoot = join(root, 'build');
  // releasePackaging imports game code. The gate loads it only from the export,
  // including for the checkout's release lock. No dirty game imports at startup.
  let lock;
  if (paths) {
    await mkdir(buildRoot, { recursive: true });
    if (!(await lstat(buildRoot)).isDirectory()) throw new Error('Unsafe release build root');
  } else {
    const { acquireReleaseBuildLock } = await import('./lib/releasePackaging.mjs');
    lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot });
  }
  let staging;
  try {
    const target = join(buildRoot, `rc-${short}`);
    if (publish && existsSync(target)) throw new Error(`Publish candidate: ${target} already exists`);
    staging = await mkdtemp(join(buildRoot, `.rc-${short}-`));
    const cleanRoot = join(staging, 'source');
    await mkdir(cleanRoot);
    // Git pads the final tar block. Drain it to EOF so an extractor exiting at
    // the first zero record cannot close the pipe while Git is still writing.
    const tar = windows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await runStep(`Export ${short}`, [
      { command: 'git', args: ['archive', '--format=tar', commit, ...(paths ? ['--', ...paths] : [])], cwd: root },
      { command: tar, args: ['--ignore-zeros', '-xf', '-'], cwd: cleanRoot },
    ], { deadline, streamTar: true });
    if (inspect) return await inspect({ commit, cleanRoot });
    if (checks) {
      const fromExport = file => import(pathToFileURL(join(cleanRoot, 'scripts', file)).href);
      const { acquireReleaseBuildLock } = await fromExport('lib/releasePackaging.mjs');
      lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot });
      const { buildCleanBundle: build } = await fromExport('release-candidate.mjs');
      return await checks({ root, commit, cleanRoot, depth, fromExport,
        build: options => build({ root, cleanRoot, ...options }) });
    }
    const { webRoot, digest } = await buildCleanBundle({ root, cleanRoot, deadline });
    if (!publish) return { commit, digest };

    const { assertReleasePathSafe, renameReleasePathWithRetry } = await import('./lib/releasePackaging.mjs');
    const { assertBundleBytes, RELEASE_CANDIDATE_SCHEMA, webReleaseVerificationSteps } = await import('./deploy-web.mjs');
    const { stageReleaseHost, verifyReleaseHost } = await import('./lib/desktopReleaseHost.mjs');
    const candidate = join(staging, 'candidate');
    await mkdir(candidate);
    const { hostDigest } = await stageReleaseHost(root, cleanRoot, candidate, commit);
    const policyPath = join(cleanRoot, 'vercel.json');
    await assertReleasePathSafe({ root, path: policyPath, label: 'committed Vercel policy' });
    const policy = await readFile(policyPath);
    const verifyDeadline = Date.now() + VERIFY_LIMIT_MS;
    const verified = [{ name: 'clean bundle', outcome: 'passed' }];
    const label = basename(staging).slice(1);
    for (const { name, cwd, argv } of webReleaseVerificationSteps({
      projectRoot: root, sourceRoot: cleanRoot, webRoot, label, hostCommit: commit,
    })) {
      await runStep(name, [{ command: process.execPath, args: argv, cwd }], { deadline: verifyDeadline });
      verified.push({ name, outcome: 'passed' });
    }
    if (!policy.equals(await readFile(policyPath))) throw new Error('production headers: committed Vercel policy changed during verification');
    await assertBundleBytes(webRoot, digest);
    verified.push({ name: 'bundle digest', outcome: 'passed' });

    await verifyReleaseHost(root, candidate, { digest: hostDigest });
    await renameReleasePathWithRetry(webRoot, join(candidate, 'web'));
    const receipt = {
      schema: RELEASE_CANDIDATE_SCHEMA,
      sourceCommit: commit,
      buildDigest: digest,
      hostDigest,
      vercelConfigDigest: createHash('sha256').update(policy).digest('hex'),
      checks: verified,
      verifiedAt: new Date().toISOString(),
      webRoot: 'web',
    };
    await writeFile(join(candidate, 'vercel.json'), policy, { flag: 'wx' });
    await writeFile(join(candidate, 'release.json'), `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
    await assertReleasePathSafe({ root, path: target, label: 'release candidate', allowMissing: true });
    if (existsSync(target)) throw new Error(`Publish candidate: ${target} already exists`);
    await renameReleasePathWithRetry(candidate, target);
    return { ...receipt, target };
  } finally {
    try {
      if (staging) {
        if (!(await lstat(buildRoot)).isDirectory() || !(await lstat(staging)).isDirectory()) {
          throw new Error('Unsafe release staging path');
        }
        // Windows keeps a just-closed Electron or scanner handle on the export for a moment (EBUSY on
        // 12-14). Retry, and never let a leftover temp folder turn a verified candidate into a failure.
        try {
          await rm(staging, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
        } catch (error) {
          console.warn(`[release] could not remove ${staging} (${error.code || error.message}); leaving it for the next run`);
        }
      }
    } finally {
      await lock?.release();
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
      console.log('Usage: npm run release:candidate [-- --commit=<rev>]\nBuild and verify a committed revision (default HEAD), then write build/rc-<sha>.');
    } else {
      const commitArg = args.find(arg => arg.startsWith('--commit='));
      const extra = args.find(arg => arg !== commitArg);
      if (extra) throw new Error(`unexpected argument: ${extra}`);
      const revision = commitArg ? commitArg.slice('--commit='.length) : 'HEAD';
      if (!/^[\w./~^-]+$/.test(revision)) throw new Error(`invalid --commit: ${revision}`);
      const result = await buildCommittedHead({ publish: true, revision });
      console.log(`[release] ${result.sourceCommit} ${result.buildDigest} -> ${result.target}`);
    }
  } catch (error) {
    console.error(`[release] FAILED: ${error.message}`);
    process.exitCode = 1;
  }
}
