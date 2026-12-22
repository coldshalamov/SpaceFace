// GATE-FRIEND-ZIP: turns one checked release candidate into a Windows folder another computer can
// open. Every file packed comes from the candidate; the checkout supplies only the packer, the
// Electron runtime and the fuses. The working folder is never packed.
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { assertBundleBytes } from '../deploy-web.mjs';
import { digestTree } from './releasePackaging.mjs';

const require = createRequire(import.meta.url);
const WEB_PREFIX = 'build/web/';

// Both candidate trees, hashed once: where each packed file comes from and what it must still be.
async function readCandidate(candidate) {
  if (!candidate?.hostRoot || !candidate.hostDigest) {
    throw new Error('This candidate has no desktop files. Build it again.');
  }
  const host = await digestTree(candidate.hostRoot);
  const web = await digestTree(candidate.webRoot);
  const files = new Map();
  const add = (path, root, file) => files.set(path, { source: join(root, file.path), sha256: file.sha256 });
  // package.json is written for the package; everything else travels as it was checked.
  for (const file of host.files) if (file.path !== 'package.json') add(file.path, candidate.hostRoot, file);
  for (const file of web.files) add(WEB_PREFIX + file.path, candidate.webRoot, file);
  return { hostDigest: host.digest, files };
}

/** Packed path -> candidate file, for every desktop and web file of a verified candidate. */
export async function candidateFileMap(candidate) {
  const { files } = await readCandidate(candidate);
  return new Map([...files].map(([path, { source }]) => [path, source]));
}

/**
 * Stage a candidate outside the checkout, prove the copy, and pack it. `candidate` is what
 * readVerifiedCandidate (scripts/deploy-web.mjs) returns. The packer sees the stage only while it
 * runs; the stage is removed afterwards, also when packing fails.
 */
export async function packCandidate({
  projectRoot,
  candidate,
  distribution = 'friend',
  edition = 'whole',
  productName = 'SpaceFace',
  appId = 'com.spaceface.game',
  output = 'dist/friend',
  packer = packWindowsFolder,
} = {}) {
  const root = resolve(projectRoot);
  const { hostDigest, files } = await readCandidate(candidate);
  if (hostDigest !== candidate.hostDigest) {
    throw new Error('The desktop files of this candidate changed after it was checked. Build it again.');
  }
  const rootPackage = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const electron = JSON.parse(await readFile(join(root, 'node_modules', 'electron', 'package.json'), 'utf8'));

  const stage = await mkdtemp(join(tmpdir(), 'spaceface-friend-'));
  try {
    for (const [path, { source }] of files) {
      const target = join(stage, path);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(source, target);
    }
    const staged = await digestTree(stage);
    const wrong = staged.files.find(file => files.get(file.path)?.sha256 !== file.sha256);
    if (wrong || staged.files.length !== files.size) {
      throw new Error(`The staged copy does not match the candidate${wrong ? `: ${wrong.path}` : ''}`);
    }
    await assertBundleBytes(join(stage, 'build', 'web'), candidate.buildDigest);

    const manifest = JSON.parse(await readFile(join(candidate.hostRoot, 'package.json'), 'utf8'));
    delete manifest.scripts;
    delete manifest.build;
    delete manifest.devDependencies;
    delete manifest.optionalDependencies;
    // No node_modules travel: the one outside module, electron-updater, is never loaded by a friend build.
    Object.assign(manifest, {
      dependencies: {}, productName, spacefaceDistribution: distribution, spacefaceEdition: edition,
    });
    await writeFile(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    const outputDir = resolve(root, output);
    const paths = [...files.keys()];
    const config = {
      appId,
      productName,
      // Named one by one: given "**/*", electron-builder leaves out its own "build" folder and the
      // exe opens with no game in it.
      files: [`${WEB_PREFIX}**`, ...paths.filter(path => !path.startsWith(WEB_PREFIX)), 'package.json'],
      electronDist: join(root, 'node_modules', 'electron', 'dist'),
      electronVersion: electron.version,
      npmRebuild: false,
      directories: { output: outputDir },
      win: { icon: 'assets/brand/exports/spaceface.ico' },
      electronFuses: rootPackage.build.electronFuses,
    };
    await packer({ projectRoot: root, projectDir: stage, config, paths, distribution, edition });
    return { outputDir, unpackedDir: join(outputDir, 'win-unpacked'), productName };
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

async function packWindowsFolder({ projectRoot, projectDir, config, paths, distribution, edition }) {
  const builder = require(require.resolve('electron-builder', { paths: [projectRoot] }));
  await builder.build({
    projectDir,
    targets: builder.Platform.WINDOWS.createTarget('dir', builder.Arch.x64),
    publish: 'never',
    config,
  });
  assertPackedFolder({
    projectRoot,
    unpackedDir: join(config.directories.output, 'win-unpacked'),
    productName: config.productName,
    paths,
    distribution,
    edition,
  });
}

/** The packed folder holds the exe, every candidate file inside app.asar, and both stamps. */
export function assertPackedFolder({ projectRoot, unpackedDir, productName, paths, distribution, edition }) {
  const archive = join(unpackedDir, 'resources', 'app.asar');
  for (const file of [join(unpackedDir, `${productName}.exe`), archive]) {
    if (!existsSync(file)) throw new Error(`The packed game is incomplete: ${file} is missing`);
  }
  const asar = require(require.resolve('@electron/asar', {
    paths: [require.resolve('app-builder-lib', { paths: [projectRoot] })],
  }));
  const packed = new Set(asar.listPackage(archive).map(path => path.replace(/\\/g, '/').replace(/^\//, '')));
  const missing = paths.filter(path => !packed.has(path));
  if (missing.length) throw new Error(`The packed game is missing ${missing.length} file(s), first: ${missing[0]}`);
  const manifest = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'));
  if (manifest.spacefaceDistribution !== distribution || manifest.spacefaceEdition !== edition) {
    throw new Error(`The packed package.json is not stamped ${distribution}/${edition}`);
  }
}
