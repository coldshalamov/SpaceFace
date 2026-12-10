#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

import { acquireReleaseBuildLock, assertReleasePathSafe, renameReleasePathWithRetry } from './lib/releasePackaging.mjs';
import { assertBundleBytes, RELEASE_CANDIDATE_SCHEMA, requireBundleDigest, webReleaseVerificationSteps } from './deploy-web.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD_LIMIT_MS = (Number(process.env.RC_BUILD_LIMIT_MIN) || 6) * 60_000;
const VERIFY_LIMIT_MS = (Number(process.env.RC_VERIFY_LIMIT_MIN) || 15) * 60_000;
const windows = process.platform === 'win32';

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

async function runStep(name, jobs, { deadline, capture = false, streamTar = false }) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error(`${name}: time limit reached before the step started`);
  console.log(`[release] ${name}`);
  const children = jobs.map(({ command, args, cwd }, index) => spawn(command, args, {
    cwd, windowsHide: true, detached: !windows,
    stdio: [streamTar && index === 1 ? 'pipe' : 'ignore',
      capture || (streamTar && index === 0) ? 'pipe' : 'inherit', 'inherit'],
  }));
  let output = '';
  if (capture) children[0].stdout.setEncoding('utf8').on('data', data => { output += data; });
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
    if (timedOut) throw new Error(`${name}: exceeded the available time limit`);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw new Error(`${name}: ${failure.reason.message}`, { cause: failure.reason });
    return output.trim();
  } finally {
    clearTimeout(timer);
  }
}

function nodeJob(cwd, script, args = []) {
  return { command: process.execPath, args: [join(cwd, 'scripts', script), ...args], cwd };
}

// The build-only gate and the release candidate use the same committed tree and bundler.
// Installed dependencies are resolved upwards through the checkout, never copied into the export.
export async function buildCommittedHead({
  projectRoot = ROOT,
  publish = false,
  buildTimeoutMs = BUILD_LIMIT_MS,
  // Any committed revision, e.g. origin/master when this checkout carries unpublished commits.
  revision = 'HEAD',
} = {}) {
  const root = resolve(projectRoot);
  const deadline = Date.now() + buildTimeoutMs;
  const commit = await runStep('Resolve committed HEAD', [{ command: 'git', args: ['rev-parse', '--verify', `${revision}^{commit}`], cwd: root }],
    { deadline, capture: true });
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw new Error('Resolve committed HEAD: invalid Git object ID');
  const short = commit.slice(0, 12);
  const buildRoot = join(root, 'build');
  // The bundler runs inside a unique export with its own lock. Reserve the checkout's
  // release lane as well so competing callers fail before staging or launching a build.
  const lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot });
  let staging;
  try {
    const target = join(buildRoot, `rc-${short}`);
    if (publish && existsSync(target)) throw new Error(`Publish candidate: ${target} already exists`);
    staging = await mkdtemp(join(buildRoot, `.rc-${short}-`));
    const cleanRoot = join(staging, 'source');
    await mkdir(cleanRoot);
    await runStep(`Export ${short}`, [
      { command: 'git', args: ['archive', '--format=tar', commit], cwd: root },
      { command: 'tar', args: ['-xf', '-', '-C', cleanRoot], cwd: root },
    ], { deadline, streamTar: true });
    await runStep('Build clean bundle', [nodeJob(cleanRoot, 'build-bundle.mjs')], { deadline });

    const webRoot = join(cleanRoot, 'build', 'web');
    await assertReleasePathSafe({ root, path: webRoot, label: 'clean bundle' });
    const digest = requireBundleDigest(webRoot);
    if (!publish) return { commit, digest };

    const policyPath = join(cleanRoot, 'vercel.json');
    await assertReleasePathSafe({ root, path: policyPath, label: 'committed Vercel policy' });
    const policy = await readFile(policyPath);
    const verifyDeadline = Date.now() + VERIFY_LIMIT_MS;
    const checks = [{ name: 'clean bundle', outcome: 'passed' }];
    const label = basename(staging).slice(1);
    for (const { name, cwd, argv } of webReleaseVerificationSteps({ projectRoot: root, sourceRoot: cleanRoot, webRoot, label })) {
      await runStep(name, [{ command: process.execPath, args: argv, cwd }], { deadline: verifyDeadline });
      checks.push({ name, outcome: 'passed' });
    }
    if (!policy.equals(await readFile(policyPath))) throw new Error('production headers: committed Vercel policy changed during verification');
    await assertBundleBytes(webRoot, digest);
    checks.push({ name: 'bundle digest', outcome: 'passed' });

    const candidate = join(staging, 'candidate');
    await mkdir(candidate);
    await renameReleasePathWithRetry(webRoot, join(candidate, 'web'));
    const receipt = {
      schema: RELEASE_CANDIDATE_SCHEMA,
      sourceCommit: commit,
      buildDigest: digest,
      vercelConfigDigest: createHash('sha256').update(policy).digest('hex'),
      checks,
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
        await assertReleasePathSafe({ root: buildRoot, path: staging, label: 'release staging' });
        await rm(staging, { recursive: true, force: true });
      }
    } finally {
      await lock.release();
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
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
