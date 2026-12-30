// Only these files from the committed export can enter the Node/Electron host.
// The web directory, the candidate receipt and CLI flags never supply an entry point.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { assertReleasePathSafe, digestTree } from './releasePackaging.mjs';

const LEGACY_HOST_FILES = Object.freeze([
  'package.json', 'server.js',
  ...['main', 'preload', 'autoUpdate', 'cacheSwitches', 'releaseIdentity', 'steamworks',
    'windowState', 'workshopMods'].map(name => `electron/${name}.cjs`),
  'electron/steamAchievements.json',
  ...['electronLaunchProtocol', 'gameServer', 'playerPresence', 'processScheduling', 'saveFileHost',
    'staticCachePolicy', 'storeWriter', 'userContentStore'].map(name => `scripts/lib/${name}.cjs`),
  'src/save/storageKeys.json', 'src/save/store/saveFileStore.js', 'src/save/store/sfsCodec.js',
  'assets/brand/exports/spaceface.ico', 'assets/brand/exports/spaceface-launcher-256.png',
]);
const CLOCK_HOST_FILES = Object.freeze([...LEGACY_HOST_FILES, 'src/core/wallNow.js']);
export const HOST_FILES = Object.freeze([...CLOCK_HOST_FILES,
  'electron/chaseTrackpad.cjs', 'electron/sessionLog.cjs', 'src/core/errorText.js']);

// Existing desktop releases predate some of the files a newer shell loads.
// Keep them selectable without permitting a missing dependency in newer hosts.
async function hostFilesAt(root) {
  const { build } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  if (build?.files?.includes('electron/sessionLog.cjs')) return HOST_FILES;
  const store = await readFile(join(root, 'src/save/store/saveFileStore.js'), 'utf8');
  return store.includes('core/wallNow.js') ? CLOCK_HOST_FILES : LEGACY_HOST_FILES;
}

// At publication and selection, compare executable files with the Git objects,
// independently of any digest in the candidate. Git archive can export CRLF.
async function verifySource(root, hostRoot, commit, files) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw new Error('Invalid host revision');
  const listing = execFileSync('git', ['--no-replace-objects', 'ls-tree', '-rz', commit, '--', ...files],
    { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 15000 });
  const blobs = new Map();
  for (const item of listing.split('\0')) {
    const match = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/.exec(item);
    if (match) blobs.set(match[2], match[1]);
  }
  const blobId = bytes => createHash(commit.length === 40 ? 'sha1' : 'sha256')
    .update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  for (const file of files) {
    const bytes = await readFile(join(hostRoot, file));
    const id = blobs.get(file);
    if (blobId(bytes) === id) continue;
    if (!/\.(?:png|ico)$/.test(file) && blobId(Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'))) === id) continue;
    throw new Error(`Desktop host does not match commit ${commit}: ${file}`);
  }
}

export async function verifyReleaseHost(root, candidate, { digest, commit } = {}) {
  const hostRoot = join(candidate, 'host');
  await assertReleasePathSafe({ root, path: hostRoot, label: 'desktop host' });
  // Third-party packages resolve upwards to the project's installed dependencies.
  // Reject shadow packages in intermediate build or candidate directories.
  for (let dir = dirname(hostRoot); dir !== resolve(root); dir = dirname(dir)) {
    if (dir === dirname(dir)) throw new Error('Desktop host must be below the project root');
    const local = await lstat(join(dir, 'node_modules')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (local) throw new Error(`Unexpected desktop host dependencies in ${dir}`);
  }
  const tree = await digestTree(hostRoot);
  const files = await hostFilesAt(hostRoot);
  if (tree.files.length !== files.length || tree.files.some(file => !files.includes(file.path))
      || (digest !== undefined && digest !== tree.digest)) throw new Error('Desktop host files or digest changed');
  const pkg = JSON.parse(await readFile(join(hostRoot, 'package.json'), 'utf8'));
  if (pkg.main !== 'electron/main.cjs' || pkg.type !== 'module') throw new Error('Invalid desktop host entry point');
  if (commit) await verifySource(root, hostRoot, commit, files);
  return { hostRoot, hostDigest: tree.digest };
}

export async function stageReleaseHost(root, cleanRoot, candidate, commit) {
  for (const file of await hostFilesAt(cleanRoot)) {
    const source = join(cleanRoot, file);
    await assertReleasePathSafe({ root: cleanRoot, path: source, label: 'committed desktop host' });
    const dest = join(candidate, 'host', file);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(source, dest);
  }
  return verifyReleaseHost(root, candidate, { commit });
}

// The primary checkout owns the game lock. The smoke still starts the staged
// server. Infer its location from the export layout, never a caller's cwd flag.
export async function stagedProbeHost(root, webRoot, commit) {
  const staging = resolve(webRoot, '../../..');
  if (dirname(staging) !== resolve(root, 'build') || !basename(staging).startsWith(`.rc-${commit.slice(0, 12)}-`)
      || webRoot !== join(staging, 'source', 'build', 'web')) throw new Error('Invalid staged release root');
  return verifyReleaseHost(root, join(staging, 'candidate'), { commit });
}
