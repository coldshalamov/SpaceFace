#!/usr/bin/env node
// GATE-FRIEND-ZIP: one checked release candidate -> one zip somebody else can unzip and play.
//
//   npm run dist:friend -- build/rc-<12 letters>
//
// The zip lands in dist/friend/. build/player-release.json, the owner's own Play button, is never
// written. Afterwards all but the newest three candidates (and the ones in use) are removed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readVerifiedCandidate } from './deploy-web.mjs';
import { packCandidate } from './lib/packageCandidate.mjs';
import {
  acquireReleaseBuildLock,
  assertReleasePathSafe,
  renameReleasePathWithRetry,
} from './lib/releasePackaging.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KEPT_CANDIDATES = 3;
// The space is on purpose: every unzip then proves that a space in the path is harmless.
const GAME_FOLDER = 'SpaceFace game';

export function friendReadMe(productName) {
  return [
    'SPACEFACE',
    '',
    'To start',
    '1. Unzip the whole folder. Do not run the game from inside the zip.',
    `2. Open ${productName}.exe.`,
    '3. Windows may warn you. Choose More info, then Run anyway. It warns about any game it has not met.',
    'The first start can take half a minute.',
    '',
    'To play',
    'Press Swarm. The game teaches the rest. Mouse and keyboard, or a controller.',
    '',
    'What it needs',
    'Windows 10 or 11, 64-bit, and 8 GB of memory.',
    '',
    'Your saves',
    'They stay on this computer, in %APPDATA%\\SpaceFace\\saves. The game sends nothing anywhere.',
    '',
    'If it stops',
    'Open it again. Then tell whoever gave it to you what you were doing.',
    '',
    'To remove it',
    'Delete the folder. Delete %APPDATA%\\SpaceFace as well if you want the saves gone.',
    '',
  ].join('\r\n');
}

async function candidateTime(folder) {
  try {
    const at = Date.parse(JSON.parse(await readFile(join(folder, 'release.json'), 'utf8')).verifiedAt);
    if (Number.isFinite(at)) return at;
  } catch { /* no readable receipt: the folder's own date decides */ }
  return (await stat(folder)).mtimeMs;
}

/**
 * Keep the newest three candidates, those named in `keep`, and the ones the Play button and the web
 * preview point at. A selection file that cannot be read throws, so nothing is removed on a guess.
 */
export async function removeOldCandidates(projectRoot, { keep = [] } = {}) {
  const buildRoot = join(projectRoot, 'build');
  const kept = new Set(keep);
  for (const name of ['player-release.json', 'web-preview.json']) {
    const file = join(buildRoot, name);
    if (!existsSync(file)) continue;
    const { sourceCommit } = JSON.parse(await readFile(file, 'utf8'));
    if (typeof sourceCommit === 'string') kept.add(`rc-${sourceCommit.slice(0, 12)}`);
  }
  const candidates = [];
  for (const entry of await readdir(buildRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^rc-[a-f0-9]{12}$/.test(entry.name)) continue;
    candidates.push({ name: entry.name, at: await candidateTime(join(buildRoot, entry.name)) });
  }
  candidates.sort((a, b) => b.at - a.at);
  const removed = [];
  for (const { name } of candidates.slice(KEPT_CANDIDATES)) {
    if (kept.has(name)) continue;
    const folder = await assertReleasePathSafe({
      root: projectRoot, path: join(buildRoot, name), label: 'old release candidate',
    });
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    removed.push(name);
  }
  return removed;
}

// Git Bash's tar cannot write a zip; the one Windows ships can.
function tarBin() {
  const winTar = process.platform === 'win32' && process.env.SystemRoot
    ? join(process.env.SystemRoot, 'System32', 'tar.exe') : null;
  return winTar && existsSync(winTar) ? winTar : 'tar';
}

async function fileSha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function distFriend(folder, {
  projectRoot = ROOT, productName, edition, packer, log = console.log,
} = {}) {
  const root = resolve(projectRoot);
  const lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot: join(root, 'build') });
  try {
    const candidate = await readVerifiedCandidate(root, folder);
    const outputDir = join(root, 'dist', 'friend');
    const gameDir = join(outputDir, GAME_FOLDER);
    // Both folders are this script's own, and a run that stopped half way leaves them behind.
    const discard = async (path) => {
      await assertReleasePathSafe({ root, path, label: 'friend package folder', allowMissing: true });
      await rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    };
    await discard(join(outputDir, 'win-unpacked'));
    await discard(gameDir);

    const zip = join(outputDir, `SpaceFace-${candidate.sourceCommit.slice(0, 12)}.zip`);
    try {
      const packed = await packCandidate({ projectRoot: root, candidate, productName, edition, packer });
      await renameReleasePathWithRetry(packed.unpackedDir, gameDir, { timeoutMs: 30_000 });
      // Electron leaves its own error log beside its exe in this checkout, and the packer copies
      // that folder as it lies. A stranger must not open the game to a file of errors.
      await rm(join(gameDir, 'debug.log'), { force: true });
      await writeFile(join(gameDir, 'READ ME.txt'), friendReadMe(packed.productName), 'utf8');
      await discard(zip);
      const zipped = spawnSync(tarBin(), ['-a', '-cf', zip, '-C', outputDir, GAME_FOLDER], {
        stdio: 'inherit', windowsHide: true,
      });
      if (zipped.error || zipped.status !== 0) {
        await discard(zip);
        throw new Error(`Could not write the zip: ${zipped.error?.message || `tar exit ${zipped.status}`}`);
      }
    } finally {
      await discard(gameDir);
    }

    const bytes = (await stat(zip)).size;
    const sha256 = await fileSha256(zip);
    log(`[dist:friend] ${relative(root, zip)}`);
    log(`[dist:friend] ${(bytes / 1048576).toFixed(1)} MB`);
    log(`[dist:friend] SHA-256 ${sha256}`);
    try {
      const removed = await removeOldCandidates(root, { keep: [basename(dirname(candidate.webRoot))] });
      if (removed.length) log(`[dist:friend] removed old candidates: ${removed.join(', ')}`);
    } catch (error) {
      // The zip is made. A clean-up that cannot tell what is in use removes nothing.
      log(`[dist:friend] old candidates were kept: ${error.message}`);
    }
    return { zip, bytes, sha256 };
  } finally {
    await lock.release();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: npm run dist:friend -- build/rc-<12 letters>');
    await distFriend(process.argv[2]);
  } catch (error) {
    console.error(`[dist:friend] FAILED: ${error.message}`);
    process.exitCode = 1;
  }
}
