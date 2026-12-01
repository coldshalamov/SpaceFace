#!/usr/bin/env node
// deploy-web.mjs — one command for the web show build.
//
//   node scripts/deploy-web.mjs --preview    build, verify, deploy a Vercel PREVIEW
//   node scripts/deploy-web.mjs --prod       promote the last verified preview to production
//   node scripts/deploy-web.mjs --snapshot   copy the verified build/web to build/show-<shortsha>
//
// Options: --skip-build, --skip-smoke, --yes.
//
// `--preview` builds `build/web` with the same bundler Vercel runs, verifies it with the real
// player smoke and the production-header proof, then uploads it as a PREBUILT deployment. It
// never promotes to production: the lead opens the preview, plays it, and runs `--prod`.
//
// The prebuilt output is written directly to `.vercel/output` (Build Output API v3) instead of
// letting `vercel build` reinstall node_modules in this shared, dirty checkout. Vercel only
// receives the already-verified bytes. `.vercel/` stays gitignored; no token is printed or stored.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildOutputConfig, loadVercelConfig } from './lib/vercelHeaders.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'build', 'web');
const VERCEL_OUTPUT = join(ROOT, '.vercel', 'output');
const PREVIEW_RECEIPT = join(ROOT, 'build', 'web-preview.json');
const PRODUCTION_RECEIPT = join(ROOT, 'build', 'web-production.json');

const argv = new Set(process.argv.slice(2));
const mode = argv.has('--preview') ? 'preview'
  : argv.has('--prod') ? 'prod'
    : argv.has('--snapshot') ? 'snapshot'
      : null;
const skipBuild = argv.has('--skip-build');
const skipSmoke = argv.has('--skip-smoke');

if (!mode) {
  console.error('usage: node scripts/deploy-web.mjs --preview | --prod | --snapshot  [--skip-build] [--skip-smoke] [--yes]');
  process.exit(1);
}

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

function node(script, args = [], options = {}) {
  return run(process.execPath, [join(ROOT, ...script.split('/')), ...args], options);
}

function git(...args) {
  return run('git', args, { capture: true }).trim();
}

function buildDigest() {
  try {
    const receipt = JSON.parse(readFileSync(join(WEB, 'spaceface-release-build.json'), 'utf8'));
    return receipt?.output?.digest || null;
  } catch { return null; }
}

function commit() {
  try { return git('rev-parse', '--short=7', 'HEAD'); } catch { return 'unknown'; }
}

function dirty() {
  try { return git('status', '--porcelain', '--', 'src', 'styles', 'assets', 'index.html').length > 0; } catch { return true; }
}

function assertVerifiedBundle() {
  if (!existsSync(join(WEB, 'index.html'))) throw new Error('build/web is missing — run --preview or npm run build:bundle first');
  const digest = buildDigest();
  if (!digest) throw new Error('build/web has no release receipt — rebuild before deploying');
  return digest;
}

function verify() {
  console.log('\n[deploy] verifying the player bundle…');
  node('scripts/check-asset-reachability.mjs');
  node('scripts/report-web-bundle-reachability.mjs');
  // Both checks self-lock the machine before starting a browser or the game.
  if (!skipSmoke) {
    console.log('[deploy] production headers + crossOriginIsolated…');
    node('scripts/check-web-release-headers.mjs');
    console.log('[deploy] player smoke (Swarm -> Again, Adventure New Game)…');
    node('scripts/probe-player-build.mjs');
  }
  console.log('[deploy] verification complete.');
}

function writePrebuiltOutput() {
  console.log('\n[deploy] writing prebuilt Build Output API tree…');
  const { rules } = loadVercelConfig(ROOT);
  const staticDir = join(VERCEL_OUTPUT, 'static');
  rmSync(VERCEL_OUTPUT, { recursive: true, force: true });
  mkdirSync(staticDir, { recursive: true });
  cpSync(WEB, staticDir, { recursive: true, force: true, dereference: true });
  writeFileSync(join(VERCEL_OUTPUT, 'config.json'), `${JSON.stringify(buildOutputConfig(rules), null, 2)}\n`, 'utf8');
  const files = (() => {
    let count = 0;
    const walk = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p); else count += 1;
    } };
    walk(staticDir);
    return count;
  })();
  console.log(`[deploy] prebuilt output: ${files} files -> .vercel/output/static`);
}

function deployPreview() {
  const digest = assertVerifiedBundle();
  if (!skipBuild) {
    console.log('\n[deploy] building build/web…');
    node('scripts/build-bundle.mjs');
  }
  verify();
  writePrebuiltOutput();
  console.log('\n[deploy] uploading a prebuilt PREVIEW (not production)…');
  const output = run('vercel', ['deploy', '--prebuilt', '--yes'], { capture: true });
  if (output) process.stdout.write(output);
  const urls = [...output.matchAll(/https:\/\/[^\s"'<>]+/g)].map((match) => match[0].replace(/[.,;]+$/, ''));
  const preview = urls.find((url) => /\.vercel\.app\//.test(`${url}/`) || /\.vercel\.app$/.test(url)) || urls[urls.length - 1];
  if (!preview) throw new Error('could not read the preview URL from the Vercel CLI output');
  const receipt = { schema: 'spaceface.webPreview.v1', url: preview, buildDigest: digest, commit: commit(), dirty: dirty(), at: new Date().toISOString() };
  mkdirSync(dirname(PREVIEW_RECEIPT), { recursive: true });
  writeFileSync(PREVIEW_RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  console.log(`\n[deploy] PREVIEW ${preview}`);
  console.log('[deploy] open it, play it, then run: node scripts/deploy-web.mjs --prod');
}

function promoteProduction() {
  if (!existsSync(PREVIEW_RECEIPT)) throw new Error('no verified preview recorded — run --preview first');
  const preview = JSON.parse(readFileSync(PREVIEW_RECEIPT, 'utf8'));
  if (!preview?.url) throw new Error('preview receipt has no URL');
  console.log(`\n[deploy] promoting the verified preview to production: ${preview.url}`);
  run('vercel', ['promote', preview.url, '--yes'], { capture: false });
  const receipt = { ...preview, promotedAt: new Date().toISOString() };
  writeFileSync(PRODUCTION_RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  console.log(`[deploy] PRODUCTION now points at the verified preview bytes (${preview.url}).`);
}

function snapshot() {
  const digest = assertVerifiedBundle();
  const short = commit();
  const target = join(ROOT, 'build', `show-${short}`);
  console.log(`\n[deploy] snapshot build/web -> ${relative(ROOT, target).split('\\').join('/')}`);
  rmSync(target, { recursive: true, force: true });
  cpSync(WEB, target, { recursive: true, force: true, dereference: true });
  const preview = (() => {
    try { return JSON.parse(readFileSync(PREVIEW_RECEIPT, 'utf8')); } catch { return null; }
  })();
  const manifest = {
    schema: 'spaceface.webShowSnapshot.v1',
    commit: short,
    dirty: dirty(),
    buildDigest: digest,
    previewUrl: preview?.url || null,
    at: new Date().toISOString(),
    launch: `node scripts/launch-player.mjs --web-root=build/show-${short}`,
  };
  writeFileSync(join(target, 'show.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const bytes = (() => {
    let total = 0;
    const walk = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p); else total += statSync(p).size;
    } };
    walk(target);
    return total;
  })();
  console.log(`[deploy] frozen show build ready (${(bytes / 1048576).toFixed(1)} MB).`);
  console.log(`[deploy] launch: node scripts/launch-player.mjs --web-root=build/show-${short}`);
}

try {
  if (mode === 'preview') deployPreview();
  else if (mode === 'prod') promoteProduction();
  else snapshot();
} catch (error) {
  console.error(`[deploy] FAILED: ${error && error.stack || error}`);
  process.exit(1);
}
