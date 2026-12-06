#!/usr/bin/env node
// I1 (design/program/engine/INVARIANTS.md): three kinds of thread, each on an allowlist.
// The sim worker, the main thread, and asset-class workers. UI code owns no workers.
// Scans git-tracked src/**/*.{js,mjs} (comments stripped) for `new Worker(` / `new x.Worker(` /
// `new WorkerImpl(` and fails on any site that is not listed here, or any listed site that is gone.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** file -> how many `new Worker` sites it may hold. */
export const ALLOWED = Object.freeze({
  'src/core/simLaneMain.js': 1, // the sim worker
  'src/render/assetLoader.js': 1,
  'src/render/glbPrepass.js': 1,
  'src/render/renderPackageDigest.js': 1,
  'src/render/arenaSets/foundryLightBakeClient.js': 1,
  'src/save/saveSystem.js': 1,
  'src/ui/screens/flightFootageCapture.js': 1, // opt-in Capture encoder
  'src/ui/screens/footageVideoCodec.js': 1, // opt-in Capture encoder
});

/** Sites that still exist and are scheduled for deletion by another job. Stale entries fail. */
export const PENDING_DELETION = Object.freeze({
  'src/render/npu/npuFilterClient.js': 1, // del-dead-labs
});

const SITE = /new\s+(?:[\w$]+\??\.)*(?:Worker|WorkerImpl)\s*\(/g;

export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\w])\/\/[^\n]*/g, '$1');
}

export function countSites(source) {
  return (stripComments(source).match(SITE) || []).length;
}

/** @param {Record<string,string>} files path -> source */
export function checkWorkerSites(files, allowed = ALLOWED, pending = PENDING_DELETION) {
  const problems = [];
  const seen = new Map();
  for (const [path, source] of Object.entries(files)) {
    const n = countSites(source);
    if (n) seen.set(path, n);
  }
  for (const [path, n] of seen) {
    const cap = (allowed[path] || 0) + (pending[path] || 0);
    if (n > cap) problems.push(`${path}: ${n} worker site(s), ${cap} allowed (I1 allowlist)`);
  }
  for (const path of Object.keys(pending)) {
    if (!seen.has(path)) problems.push(`${path}: stale PENDING_DELETION entry (the worker site is gone; remove it)`);
  }
  for (const path of Object.keys(allowed)) {
    if (!seen.has(path) && path in files) problems.push(`${path}: stale ALLOWED entry (no worker site left; remove it)`);
  }
  return problems;
}

export function readTrackedSources(root = ROOT) {
  const list = execFileSync('git', ['ls-files', '-z', '--', 'src'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = {};
  for (const path of list.split('\0')) {
    if (!/^src\/.*\.m?js$/.test(path)) continue;
    try { files[path] = readFileSync(resolve(root, path), 'utf8'); } catch { /* deleted in the working tree */ }
  }
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const problems = checkWorkerSites(readTrackedSources());
  if (problems.length) {
    console.error('I1 worker allowlist FAILED:\n' + problems.map((p) => '  ' + p).join('\n'));
    process.exit(1);
  }
  console.log('I1 worker allowlist ok');
}
