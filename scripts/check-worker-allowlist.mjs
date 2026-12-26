#!/usr/bin/env node
// I1 (design/program/engine/INVARIANTS.md): three kinds of thread, each on an allowlist.
// The sim worker, the main thread, and asset-class workers (including opt-in capture).
// Scans git-tracked src/**/*.{js,mjs} (comments stripped) for `new Worker(` / `new x.Worker(` /
// `new WorkerImpl(` and fails on any site that is not listed here, or any listed site that is gone.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** file -> how many `new Worker` sites it may hold. */
export const ALLOWED = Object.freeze({
  'src/runtime/simWorkerChannel.js': 1,
  'src/audio/audioPcmWorkerClient.js': 1,
  'src/render/assetLoader.js': 1,
  'src/render/glbPrepass.js': 1,
  'src/save/pageSaveHost.js': 1,
  'src/ui/screens/footageVideoCodec.js': 1, // opt-in Capture encoder
});

/** Sites that still exist and are scheduled for deletion by another job. Stale entries fail. */
export const PENDING_DELETION = Object.freeze({});

const SITE = /new\s+(?:[\w$]+\??\.)*(?:Worker|WorkerImpl)\s*\(/g;

export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\w])\/\/[^\n]*/g, '$1');
}

export function countSites(source) {
  return (stripComments(source).match(SITE) || []).length;
}

/** @param {Iterable<[string,string]> | Record<string,string>} files path/source pairs or a fixture */
export function checkWorkerSites(files, allowed = ALLOWED, pending = PENDING_DELETION) {
  const problems = [];
  const seen = new Set();
  for (const [path, source] of files[Symbol.iterator] ? files : Object.entries(files)) {
    const n = countSites(source);
    if (!n) continue;
    seen.add(path);
    const cap = (allowed[path] || 0) + (pending[path] || 0);
    if (n > cap) problems.push(`${path}: ${n} worker site(s), ${cap} allowed (I1 allowlist)`);
  }
  for (const path of Object.keys(pending)) {
    if (!seen.has(path)) problems.push(`${path}: stale PENDING_DELETION entry (the worker site is gone; remove it)`);
  }
  for (const path of Object.keys(allowed)) {
    if (!seen.has(path)) problems.push(`${path}: stale ALLOWED entry (no worker site left; remove it)`);
  }
  return problems;
}

export function* readTrackedSources(root = ROOT) {
  const list = execFileSync('git', ['ls-files', '-z', '--', 'src'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  for (const path of list.split('\0')) {
    if (!/^src\/.*\.m?js$/.test(path)) continue;
    try { yield [path, readFileSync(resolve(root, path), 'utf8')]; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const problems = checkWorkerSites(readTrackedSources());
  if (problems.length) {
    console.error('I1 worker allowlist FAILED:\n' + problems.map((p) => '  ' + p).join('\n'));
    process.exit(1);
  }
  console.log('I1 worker allowlist ok');
}
