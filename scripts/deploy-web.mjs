#!/usr/bin/env node
// deploy-web.mjs — one command for the web show build.
//
//   node scripts/deploy-web.mjs --preview --candidate=build/rc-<sha>
//   node scripts/deploy-web.mjs --prod       promote the last candidate preview to production
//   node scripts/deploy-web.mjs --snapshot --candidate=build/rc-<sha>
//
// Options: --skip-build, --skip-smoke, --yes.
//
// A candidate has passed the player smoke and production-header proof. `--preview` stages
// and uploads those exact bytes. The legacy `--preview --skip-build` route verifies the
// current build/web for diagnostics; without source provenance it cannot be promoted.
//
// The prebuilt output is written directly to `.vercel/output` (Build Output API v3) instead of
// letting `vercel build` reinstall node_modules in this shared, dirty checkout. Vercel only
// receives the already-verified bytes. `.vercel/` stays gitignored; no token is printed or stored.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { buildOutputConfig, loadVercelConfig } from './lib/vercelHeaders.mjs';
import {
  acquireReleaseBuildLock,
  assertReleasePathSafe,
  digestTree,
  RELEASE_BUILD_RECEIPT,
  RELEASE_RECEIPT_FILE,
  renameReleasePathWithRetry,
} from './lib/releasePackaging.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'build', 'web');
const VERCEL_OUTPUT = join(ROOT, '.vercel', 'output');
const PREVIEW_RECEIPT = join(ROOT, 'build', 'web-preview.json');
const PRODUCTION_RECEIPT = join(ROOT, 'build', 'web-production.json');
const PREVIEW_SCHEMA = 'spaceface.webPreview.v2';
export const RELEASE_CANDIDATE_SCHEMA = 'spaceface.releaseCandidate.v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

const argv = new Set(process.argv.slice(2));
const mode = argv.has('--preview') ? 'preview'
  : argv.has('--prod') ? 'prod'
    : argv.has('--snapshot') ? 'snapshot'
      : null;
const skipBuild = argv.has('--skip-build');
const skipSmoke = argv.has('--skip-smoke');
const candidateOption = [...argv].find(arg => arg.startsWith('--candidate='));
const candidatePath = candidateOption?.slice('--candidate='.length);

function run(command, args, { cwd = ROOT, env = {}, capture = false, shell = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    windowsHide: true,
    shell: shell || (process.platform === 'win32' && command === 'vercel'),
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = capture ? `\n${result.stdout || ''}${result.stderr || ''}`.trim().slice(-3000) : '';
    throw new Error(`${command} ${args.join(' ')} failed (exit ${result.status})${detail}`);
  }
  return capture ? `${result.stdout || ''}${result.stderr || ''}` : '';
}

export function requireBundleDigest(webRoot) {
  if (!existsSync(join(webRoot, 'index.html'))) throw new Error(`Missing index.html under ${webRoot}`);
  const receipt = JSON.parse(readFileSync(join(webRoot, RELEASE_RECEIPT_FILE), 'utf8'));
  const digest = receipt?.output?.digest;
  if (receipt?.schema !== RELEASE_BUILD_RECEIPT || typeof digest !== 'string' || !SHA256.test(digest)) {
    throw new Error(`Missing or invalid release digest under ${webRoot}`);
  }
  return digest;
}

export async function assertBundleBytes(webRoot, digest) {
  const recorded = requireBundleDigest(webRoot);
  if (recorded !== digest) throw new Error(`Release receipt changed during verification at ${webRoot}`);
  const tree = await digestTree(webRoot, { exclude: new Set([RELEASE_RECEIPT_FILE]) });
  if (tree.digest !== digest) throw new Error(`Release bytes do not match the verified digest at ${webRoot}`);
  return tree;
}

// A preview can only attest to the byte identity it actually staged. The retail receipt
// contains no Git provenance, so current HEAD cannot identify an externally built bundle.
export function verifiedPreviewForBundle(preview, digest = preview?.buildDigest) {
  if (preview?.schema !== PREVIEW_SCHEMA || preview.smokeVerified !== true
    || typeof digest !== 'string' || !SHA256.test(digest) || preview.buildDigest !== digest) return null;
  return typeof preview.url === 'string' && URL.canParse(preview.url) && new URL(preview.url).protocol === 'https:'
    ? preview : null;
}

export function promotablePreview(preview) {
  const verified = verifiedPreviewForBundle(preview);
  if (!verified || typeof verified.sourceCommit !== 'string' || !COMMIT_ID.test(verified.sourceCommit)
    || typeof verified.vercelConfigDigest !== 'string' || !SHA256.test(verified.vercelConfigDigest)) return null;
  const url = new URL(verified.url);
  return /^[a-z0-9][a-z0-9-]*\.vercel\.app$/i.test(url.hostname) && !url.username && !url.password
    && !url.port && url.pathname === '/' && !url.search && !url.hash ? verified : null;
}

export function candidatePreviewReceiptPath(projectRoot, sourceCommit) {
  if (typeof sourceCommit !== 'string' || !COMMIT_ID.test(sourceCommit)) throw new Error('Invalid preview source commit');
  return join(projectRoot, 'build', 'web-previews', `${sourceCommit}.json`);
}

async function recordCandidatePreview(preview) {
  const target = candidatePreviewReceiptPath(ROOT, preview.sourceCommit);
  await assertReleasePathSafe({ root: ROOT, path: target, label: 'candidate preview receipt', allowMissing: true });
  mkdirSync(dirname(target), { recursive: true });
  const staged = `${target}.staging-${randomUUID()}`;
  try {
    writeFileSync(staged, `${JSON.stringify(preview, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', flush: true });
    await renameReleasePathWithRetry(staged, target);
  } finally {
    rmSync(staged, { force: true });
  }
}

export async function readVerifiedCandidate(projectRoot, folder) {
  const buildRoot = join(projectRoot, 'build');
  const root = resolve(projectRoot, folder);
  const name = basename(root);
  if (dirname(root) !== buildRoot || !/^rc-[a-f0-9]{12}$/.test(name)) {
    throw new Error('Select a candidate under build/rc-<sha>');
  }
  const webRoot = join(root, 'web');
  const receiptFile = join(root, 'release.json');
  const policyFile = join(root, 'vercel.json');
  for (const path of [webRoot, receiptFile, policyFile]) {
    await assertReleasePathSafe({ root: projectRoot, path, label: 'release candidate' });
  }
  const receipt = JSON.parse(readFileSync(receiptFile, 'utf8'));
  const { sourceCommit, buildDigest, vercelConfigDigest } = receipt ?? {};
  const required = ['clean bundle', ...webReleaseVerificationSteps().map(check => check.name), 'bundle digest'];
  if (receipt?.schema !== RELEASE_CANDIDATE_SCHEMA || receipt.webRoot !== 'web'
    || typeof sourceCommit !== 'string' || !COMMIT_ID.test(sourceCommit) || name !== `rc-${sourceCommit.slice(0, 12)}`
    || !Array.isArray(receipt.checks) || !required.every(name => receipt.checks.some(check => check?.name === name && check.outcome === 'passed'))
    || buildDigest !== requireBundleDigest(webRoot)) {
    throw new Error(`Candidate has no matching committed revision, digest, and full verification: ${root}`);
  }
  const policy = readFileSync(policyFile);
  const { config, rules } = loadVercelConfig(root);
  if (createHash('sha256').update(policy).digest('hex') !== vercelConfigDigest
    || !isDeepStrictEqual(config, JSON.parse(policy))) throw new Error(`Candidate Vercel policy changed: ${root}`);
  let host;
  if (Object.hasOwn(receipt, 'hostDigest')) {
    if (typeof receipt.hostDigest !== 'string' || !SHA256.test(receipt.hostDigest)) throw new Error('Invalid desktop host digest');
    const { verifyReleaseHost } = await import('./lib/desktopReleaseHost.mjs');
    host = await verifyReleaseHost(projectRoot, root, { digest: receipt.hostDigest });
  } else if (existsSync(join(root, 'host'))) {
    throw new Error('Candidate desktop host has no digest');
  }
  return { webRoot, sourceCommit, buildDigest, vercelConfigDigest, rules, ...host };
}

export async function readPromotionPreview(projectRoot = ROOT) {
  const root = resolve(projectRoot);
  const latestPath = join(root, 'build', 'web-preview.json');
  await assertReleasePathSafe({ root, path: latestPath, label: 'latest preview receipt' });
  const preview = promotablePreview(JSON.parse(readFileSync(latestPath, 'utf8')));
  if (!preview) throw new Error('the recorded preview lacks verified candidate provenance; preview a release candidate first');

  const historyPath = candidatePreviewReceiptPath(root, preview.sourceCommit);
  await assertReleasePathSafe({ root, path: historyPath, label: 'candidate preview history' });
  const history = promotablePreview(JSON.parse(readFileSync(historyPath, 'utf8')));
  if (!history || history.url !== preview.url || history.sourceCommit !== preview.sourceCommit
    || history.buildDigest !== preview.buildDigest || history.vercelConfigDigest !== preview.vercelConfigDigest) {
    throw new Error('the latest preview does not match its candidate preview history');
  }

  const candidate = await readVerifiedCandidate(root, `build/rc-${preview.sourceCommit.slice(0, 12)}`);
  if (candidate.sourceCommit !== preview.sourceCommit || candidate.buildDigest !== preview.buildDigest
    || candidate.vercelConfigDigest !== preview.vercelConfigDigest) {
    throw new Error('the verified candidate does not match the preview revision, bytes and policy');
  }
  await assertBundleBytes(candidate.webRoot, preview.buildDigest);
  return preview;
}

export function webReleaseVerificationSteps({
  projectRoot = ROOT,
  sourceRoot = projectRoot,
  webRoot = join(sourceRoot, 'build', 'web'),
  includeSmoke = true,
  label = null,
  hostCommit = null,
} = {}) {
  const step = (name, cwd, file, args = []) => ({ name, cwd, argv: [join(cwd, 'scripts', file), ...args] });
  const checks = [
    step('asset reachability', sourceRoot, 'check-asset-reachability.mjs'),
    step('bundle reachability', sourceRoot, 'report-web-bundle-reachability.mjs'),
  ];
  if (!includeSmoke) return checks;
  // Both browser checks use the main checkout's game lock. The source export must not
  // start a browser with its independent, empty lock directory.
  const selectedBundle = sourceRoot !== projectRoot || webRoot !== join(projectRoot, 'build', 'web');
  checks.push(step('production headers', projectRoot, 'check-web-release-headers.mjs',
    selectedBundle ? [`--root=${webRoot}`, `--config-root=${sourceRoot}`] : []));
  const playerArgs = selectedBundle ? [`--root=${webRoot}`] : [];
  if (label) playerArgs.push(`--label=${label}`);
  if (hostCommit) {
    playerArgs.push('--host-commit=' + hostCommit);
    // A Windows desktop candidate must exercise the native graphics path.
    // The player check verifies the D3D11 adapter and rejects software fallback.
    if (process.platform === 'win32') playerArgs.push('--chromium-hardware');
  }
  checks.push(step('player smoke', projectRoot, 'probe-player-build.mjs', playerArgs));
  return checks;
}

function verify() {
  for (const { name, argv, cwd } of webReleaseVerificationSteps({ includeSmoke: !skipSmoke })) {
    console.log(`[deploy] ${name}…`);
    run(process.execPath, argv, { cwd });
  }
  console.log('[deploy] verification complete.');
}

async function writePrebuiltOutput(webRoot, digest, rules) {
  console.log('\n[deploy] writing prebuilt Build Output API tree…');
  const staticDir = join(VERCEL_OUTPUT, 'static');
  await assertReleasePathSafe({ root: ROOT, path: VERCEL_OUTPUT, label: 'Vercel prebuilt output', allowMissing: true });
  rmSync(VERCEL_OUTPUT, { recursive: true, force: true });
  mkdirSync(staticDir, { recursive: true });
  cpSync(webRoot, staticDir, { recursive: true });
  const tree = await assertBundleBytes(staticDir, digest);
  writeFileSync(join(VERCEL_OUTPUT, 'config.json'), `${JSON.stringify(buildOutputConfig(rules), null, 2)}\n`, 'utf8');
  console.log(`[deploy] prebuilt output: ${tree.files.length + 1} files -> .vercel/output/static`);
}

async function deployPreview(candidate) {
  const webRoot = candidate?.webRoot ?? WEB;
  const digest = candidate?.buildDigest ?? requireBundleDigest(webRoot);
  if (!candidate) verify();
  await writePrebuiltOutput(webRoot, digest, candidate?.rules ?? loadVercelConfig(ROOT).rules);
  console.log('\n[deploy] uploading a prebuilt PREVIEW (not production)…');
  const output = run('vercel', ['deploy', '--prebuilt', '--yes'], { capture: true });
  if (output) process.stdout.write(output);
  const urls = [...output.matchAll(/https:\/\/[^\s"'<>]+/g)].map((match) => match[0].replace(/[.,;]+$/, ''));
  const preview = urls.find((url) => /\.vercel\.app\//.test(`${url}/`) || /\.vercel\.app$/.test(url)) || urls[urls.length - 1];
  if (!preview) throw new Error('could not read the preview URL from the Vercel CLI output');
  const receipt = {
    schema: PREVIEW_SCHEMA,
    url: preview,
    buildDigest: digest,
    sourceCommit: candidate?.sourceCommit ?? null,
    vercelConfigDigest: candidate?.vercelConfigDigest ?? null,
    smokeVerified: !!candidate || !skipSmoke,
    at: new Date().toISOString(),
  };
  if (candidate) await recordCandidatePreview(receipt);
  mkdirSync(dirname(PREVIEW_RECEIPT), { recursive: true });
  writeFileSync(PREVIEW_RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  console.log(`\n[deploy] PREVIEW ${preview}`);
  if (candidate) console.log('[deploy] open it, play it, then run: node scripts/deploy-web.mjs --prod');
  else console.log('[deploy] legacy diagnostic preview has unknown source provenance and cannot be promoted');
}

async function promoteProduction() {
  const preview = await readPromotionPreview();
  // Phones loop back to the menu when the host breaks this; only the live host can show it.
  console.log(`\n[deploy] checking that returning phone players can start the game on ${preview.url}`);
  run(process.execPath, [join(ROOT, 'scripts', 'check-deployed-workers.mjs'), preview.url]);
  console.log(`\n[deploy] promoting the verified preview to production: ${preview.url}`);
  run('vercel', ['promote', preview.url, '--yes'], { capture: false });
  const receipt = { ...preview, promotedAt: new Date().toISOString() };
  writeFileSync(PRODUCTION_RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  console.log(`[deploy] PRODUCTION now points at the verified preview bytes (${preview.url}).`);
}

async function snapshot(candidate) {
  const webRoot = candidate?.webRoot ?? WEB;
  const digest = candidate?.buildDigest ?? requireBundleDigest(webRoot);
  const name = candidate ? `show-${candidate.sourceCommit.slice(0, 12)}` : `show-bundle-${digest.slice(0, 12)}`;
  const target = join(ROOT, 'build', name);
  await assertReleasePathSafe({ root: ROOT, path: target, label: 'show snapshot', allowMissing: true });
  if (existsSync(target)) throw new Error(`Frozen snapshot already exists: ${target}`);
  const targetPath = relative(ROOT, target).split('\\').join('/');
  console.log(`\n[deploy] snapshot ${relative(ROOT, webRoot)} -> ${targetPath}`);
  const preview = (() => {
    try {
      const match = verifiedPreviewForBundle(JSON.parse(readFileSync(PREVIEW_RECEIPT, 'utf8')), digest);
      if (candidate && (match?.sourceCommit !== candidate.sourceCommit
        || match?.vercelConfigDigest !== candidate.vercelConfigDigest)) return null;
      return match;
    } catch { return null; }
  })();
  const launch = `node scripts/launch.mjs --build=player --shell=browser --web-root=${targetPath}`;
  const manifest = {
    schema: 'spaceface.webShowSnapshot.v2',
    sourceCommit: candidate?.sourceCommit ?? null,
    vercelConfigDigest: candidate?.vercelConfigDigest ?? null,
    buildDigest: digest,
    previewUrl: preview?.url || null,
    smokeVerified: !!candidate || preview !== null,
    at: new Date().toISOString(),
    launch,
  };
  const staging = mkdtempSync(`${target}.staging-`);
  try {
    cpSync(webRoot, staging, { recursive: true });
    const tree = await assertBundleBytes(staging, digest);
    writeFileSync(join(staging, 'show.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await renameReleasePathWithRetry(staging, target);
    console.log(`[deploy] frozen show build ready (${(tree.bytes / 1048576).toFixed(1)} MB).`);
    console.log(`[deploy] launch: ${launch}`);
  } finally {
    await assertReleasePathSafe({ root: ROOT, path: staging, label: 'snapshot staging', allowMissing: true });
    rmSync(staging, { recursive: true, force: true });
  }
}

async function main() {
  if (!mode) throw new Error('usage: node scripts/deploy-web.mjs --preview | --prod | --snapshot [--candidate=build/rc-<sha>] [--skip-build] [--skip-smoke] [--yes]');
  if (candidateOption && (!candidatePath || mode === 'prod' || skipSmoke)) {
    throw new Error('--candidate requires a directory and applies only to preview or snapshot with full verification');
  }
  if (mode === 'preview' && !candidatePath && !skipBuild) {
    throw new Error('Select --candidate=build/rc-<sha> or explicitly use --skip-build for a legacy diagnostic preview');
  }
  const lock = await acquireReleaseBuildLock({ projectRoot: ROOT, buildRoot: join(ROOT, 'build') });
  try {
    const candidate = candidatePath ? await readVerifiedCandidate(ROOT, candidatePath) : null;
    if (!candidate && mode !== 'prod') await assertReleasePathSafe({ root: ROOT, path: WEB, label: 'web bundle' });
    if (mode === 'preview') await deployPreview(candidate);
    else if (mode === 'prod') await promoteProduction();
    else await snapshot(candidate);
  } finally {
    await lock.release();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(); }
  catch (error) {
    console.error(`[deploy] FAILED: ${error && error.stack || error}`);
    process.exitCode = 1;
  }
}
