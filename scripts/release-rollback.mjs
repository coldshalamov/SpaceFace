#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertBundleBytes, candidatePreviewReceiptPath, promotablePreview, readVerifiedCandidate } from './deploy-web.mjs';
import { acquireReleaseBuildLock, assertReleasePathSafe, renameReleasePathWithRetry } from './lib/releasePackaging.mjs';
import { verifyReleaseHost } from './lib/desktopReleaseHost.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELECTION_SCHEMA = 'spaceface.playerReleaseSelection.v1';
const COMMIT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

function selectionFile(root) {
  return join(root, 'build', 'player-release.json');
}

function launchPair(root, candidate) {
  const { webRoot, sourceCommit, hostRoot, hostDigest } = candidate;
  return { webRoot, sourceCommit, hostRoot: hostRoot || root, hostDigest, legacy: !hostDigest };
}

// An arbitrary --web-root is data, never an executable directory. Only canonical
// release candidates with their host checked against local Git may override cwd.
export async function explicitReleasePair(projectRoot, webRoot) {
  const root = resolve(projectRoot);
  const folder = dirname(webRoot);
  if (basename(webRoot) !== 'web' || dirname(folder) !== join(root, 'build') || !/^rc-[a-f0-9]{12}$/.test(basename(folder))) {
    return { webRoot, hostRoot: root };
  }
  const candidate = await readVerifiedCandidate(root, folder);
  if (candidate.hostDigest) await verifyReleaseHost(root, folder, { digest: candidate.hostDigest, commit: candidate.sourceCommit });
  return launchPair(root, candidate);
}

export async function readSelectedDesktopPair(projectRoot) {
  const root = resolve(projectRoot);
  const file = selectionFile(root);
  await assertReleasePathSafe({ root, path: file, label: 'desktop release selection' });
  const selected = JSON.parse(await readFile(file, 'utf8'));
  if (selected?.schema !== SELECTION_SCHEMA || typeof selected.sourceCommit !== 'string' || !COMMIT_ID.test(selected.sourceCommit)) {
    throw new Error(`Invalid desktop release selection: ${file}`);
  }
  const candidate = await readVerifiedCandidate(root, `build/rc-${selected.sourceCommit.slice(0, 12)}`);
  // Selection checked the full bundle. Read only the release identity at launch so startup does
  // not hash every model again. Candidate folders are immutable outputs of release:candidate.
  if (candidate.sourceCommit !== selected.sourceCommit || candidate.buildDigest !== selected.buildDigest
    || candidate.vercelConfigDigest !== selected.vercelConfigDigest || candidate.hostDigest !== selected.hostDigest) {
    throw new Error(`Desktop release selection no longer matches its verified candidate: ${file}`);
  }
  return launchPair(root, candidate);
}

export async function readSelectedDesktopRelease(projectRoot) {
  return (await readSelectedDesktopPair(projectRoot)).webRoot;
}

async function webRollbackCommand(root, candidate) {
  const files = [
    candidatePreviewReceiptPath(root, candidate.sourceCommit),
    join(root, 'build', 'web-production.json'),
    join(root, 'build', 'web-preview.json'),
  ];
  for (const file of files) {
    let preview;
    try {
      await assertReleasePathSafe({ root, path: file, label: 'web release receipt' });
      preview = promotablePreview(JSON.parse(await readFile(file, 'utf8')));
    } catch { continue; }
    if (!preview || preview.sourceCommit !== candidate.sourceCommit || preview.buildDigest !== candidate.buildDigest
      || preview.vercelConfigDigest !== candidate.vercelConfigDigest) continue;
    const url = new URL(preview.url);
    if (!/^[a-z0-9][a-z0-9-]*\.vercel\.app$/i.test(url.hostname) || url.username || url.password || url.port
      || url.pathname !== '/' || url.search || url.hash) continue;
    return `vercel promote ${url.origin}`;
  }
  return null;
}

export async function selectDesktopRelease(revision, projectRoot = ROOT) {
  if (typeof revision !== 'string' || !/^[a-f0-9]{7,64}$/i.test(revision)) {
    throw new Error('usage: npm run release:rollback -- <sha> (at least seven hexadecimal characters)');
  }
  const prefix = revision.toLowerCase();
  const root = resolve(projectRoot);
  const buildRoot = join(root, 'build');
  const lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot });
  try {
    const matches = (await readdir(buildRoot, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && /^rc-[a-f0-9]{12}$/.test(entry.name)
        && entry.name.startsWith(`rc-${prefix.slice(0, 12)}`));
    if (!matches.length) throw new Error(`No release candidate matches ${prefix}`);
    if (matches.length > 1) throw new Error(`More than one release candidate matches ${prefix}. Use a longer SHA.`);
    const candidate = await readVerifiedCandidate(root, join(buildRoot, matches[0].name));
    if (!candidate.sourceCommit.startsWith(prefix)) throw new Error(`No release candidate matches ${prefix}`);
    if (candidate.hostDigest) await verifyReleaseHost(root, dirname(candidate.webRoot), {
      digest: candidate.hostDigest, commit: candidate.sourceCommit,
    });
    await assertBundleBytes(candidate.webRoot, candidate.buildDigest);
    const webCommand = await webRollbackCommand(root, candidate);

    const selected = { schema: SELECTION_SCHEMA, sourceCommit: candidate.sourceCommit,
      buildDigest: candidate.buildDigest, vercelConfigDigest: candidate.vercelConfigDigest, hostDigest: candidate.hostDigest };
    const file = selectionFile(root);
    await assertReleasePathSafe({ root, path: file, label: 'desktop release selection', allowMissing: true });
    const staged = `${file}.staging-${randomUUID()}`;
    try {
      await writeFile(staged, `${JSON.stringify(selected, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', flush: true });
      await renameReleasePathWithRetry(staged, file);
    } finally {
      await rm(staged, { force: true });
    }
    return { ...launchPair(root, candidate), webCommand };
  } finally {
    await lock.release();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: npm run release:rollback -- <sha>');
    const selected = await selectDesktopRelease(process.argv[2]);
    console.log(`[rollback] Next default desktop launch: ${selected.sourceCommit} (${selected.webRoot})`);
    if (selected.legacy) console.warn('[rollback] Legacy web-only release. The checkout host may use a different save format.');
    if (selected.webCommand) console.log(selected.webCommand);
    else console.log('[rollback] No matching verified web preview recorded.');
  } catch (error) {
    console.error(`[rollback] FAILED: ${error.message}`);
    process.exitCode = 1;
  }
}
