#!/usr/bin/env node
// Builds src/core/battle/battle.wasm and battleLayout.js from engine/battle with the pinned Blood tools.
// The wasm is committed, so only someone changing a .blood file needs the tools.
//
//   node scripts/engine/build-battle.mjs               rebuild, record the hashes, pin the new wasm in physicsModules.js
//   node scripts/engine/build-battle.mjs --warm        same outputs using the compiler store from --dev
//   node scripts/engine/build-battle.mjs --check       rebuild in a temp folder; fail if the committed files differ
//   node scripts/engine/build-battle.mjs --check-hash  no tools: fail if a .blood change was not rebuilt
//   node scripts/engine/build-battle.mjs --dev [test/x.test.mjs ...]
//       quick build from a kept store, then run those tests on it; writes no committed file
//
// Tools: <folder>/blood and <folder>/wasi, from SPACEFACE_BLOOD_TOOLS or the default below.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { layoutSource } from '../../engine/battle/gen-layout.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEFAULT_TOOLS = 'C:/Users/93rob/Documents/GitHub/SpaceFace-battle-race/toolchain';
const PATHS = (root) => ({
  engine: join(root, 'engine/battle'),
  wasm: join(root, WASM_SOURCE),
  layout: join(root, 'src/core/battle/battleLayout.js'),
  record: join(root, 'engine/battle/BUILD.json'),
  registry: join(root, 'src/core/physicsModules.js'),
});
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Git may check text out with CRLF on Windows. Hashes and the compiler both see LF.
const text = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const sources = (engine) => readdirSync(engine).filter((name) => name.endsWith('.blood')).sort();
const WASM_SOURCE = 'src/core/battle/battle.wasm';
const REGISTRY_ROW = /(destination: 'battle\.wasm',\s*sha256: ')([0-9a-f]{64})'/;

export function sourceHash(engine) {
  const hash = createHash('sha256');
  // Names are part of the input: a renamed or added file is a different package.
  for (const name of sources(engine)) hash.update(`${name}\0${text(join(engine, name))}\0`);
  return hash.digest('hex');
}

/** No tools needed. Returns a list of what is stale; empty means the committed files match the sources. */
export function checkHash(root = ROOT) {
  const at = PATHS(root), record = JSON.parse(readFileSync(at.record, 'utf8')), wrong = [];
  if (sourceHash(at.engine) !== record.sources) wrong.push('a .blood file changed since battle.wasm was built');
  const wasm = sha(readFileSync(at.wasm));
  if (wasm !== record.wasm) wrong.push('battle.wasm is not the file the build recorded');
  if (REGISTRY_ROW.exec(readFileSync(at.registry, 'utf8'))?.[2] !== wasm) wrong.push('PHYSICS_ASSETS.battle does not pin this battle.wasm');
  if (text(at.layout) !== layoutSource(text(join(at.engine, 'layout.blood')))) wrong.push('battleLayout.js does not match layout.blood');
  return wrong;
}

async function fileSha(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Refuses any tool that is not byte for byte the pinned one. */
export async function verifyTools(folder, pins) {
  const found = {};
  for (const [name, pin] of Object.entries(pins.tools)) {
    const file = resolve(folder, pin.path);
    const actual = await fileSha(file).catch(() => {
      throw new Error(`${name} not found at ${file}. Set SPACEFACE_BLOOD_TOOLS to the tool folder.`);
    });
    if (actual !== pin.sha256) throw new Error(`${name} is not the pinned tool: ${file}\n  wanted ${pin.sha256}\n  got    ${actual}`);
    const version = execFileSync(file, ['--version'], { encoding: 'utf8' }).split('\n')[0];
    if (!version.startsWith(pin.version)) throw new Error(`${name} says "${version}", wanted "${pin.version}"`);
    found[name] = file;
  }
  return found;
}

const localStore = () => join(tmpdir(), `battle-dev-${sha(ROOT).slice(0, 12)}`);

// Blood binds its database to the first source directory. A kept store MUST
// get a fresh copy at that same path or it can rebuild yesterday's sources.
function compile(engine, tools, work, flags = []) {
  const src = join(work, 'src');
  // Only the copy is replaced, so a renamed or deleted file cannot linger in a kept folder.
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  for (const name of sources(engine)) writeFileSync(join(src, name), text(join(engine, name)));
  execFileSync(tools.blood, ['build', 'battle', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', '3', ...flags, '-o', 'battle.wasm'], {
    cwd: src, stdio: 'inherit',
    env: { ...process.env, BLOOD_DB: join(work, 'store'), LOCALAPPDATA: join(work, 'cache'), BLOOD_CC: tools.clang, BLOOD_WASM_LD: tools['wasm-ld'] },
  });
  return join(src, 'battle.wasm');
}

/**
 * Puts a core and its layout in place of the committed ones for Node, at the module loader: every test reads them
 * the way the game does, through PHYSICS_ASSETS and battleLayout.js. Returns the environment that turns it on.
 */
export function devOverlay(dir, wasm, layout, root = ROOT) {
  const file = join(dir, 'battle.wasm'), modules = {
    'src/core/battle/battleLayout.js': layout,
    'src/core/physicsModules.js': readFileSync(PATHS(root).registry, 'utf8')
      .replace(REGISTRY_ROW, `$1${sha(wasm)}'`)
      .replace(`'${WASM_SOURCE}'`, JSON.stringify(pathToFileURL(file).href))
      // The temp folder can be on another drive, which no path relative to the checkout reaches.
      .replace("new URL('../../' + asset.source, import.meta.url)", "new URL(asset.source, new URL('../../', import.meta.url))"),
  };
  writeFileSync(file, wasm);
  for (const [name, source] of Object.entries(modules)) {
    mkdirSync(dirname(join(dir, 'tree', name)), { recursive: true });
    writeFileSync(join(dir, 'tree', name), source);
  }
  writeFileSync(join(dir, 'files.json'), JSON.stringify(Object.keys(modules)));
  const hook = pathToFileURL(join(root, 'scripts/test-kit/ownTreeRegister.mjs')).href;
  return { OWNTREE_DIR: dir, OWNTREE_ROOT: root, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${hook}`.trim() };
}

/** Builds with the names of the functions kept (the code bytes are the same), then runs the tests on that core. */
function dev(engine, tools, tests) {
  const work = localStore(), started = performance.now();
  const built = compile(engine, tools, work, ['--symbols']);
  console.log(`built ${built} in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  if (!tests.length) return;
  // Each run has its own copy: another --dev may rebuild while these tests are loading.
  const run = mkdtempSync(join(tmpdir(), 'battle-dev-run-'));
  try {
    const env = devOverlay(run, readFileSync(built), layoutSource(text(join(engine, 'layout.blood'))));
    const { status } = spawnSync(process.execPath,
      ['--import=./scripts/test-kit/register.mjs', '--test', '--test-concurrency=1', ...tests],
      { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
    process.exitCode = status ?? 1;
  } finally {
    rmSync(run, { recursive: true, force: true });
  }
}

async function main(mode, ...tests) {
  const at = PATHS(ROOT);
  if (mode === '--check-hash') {
    const wrong = checkHash();
    if (wrong.length) throw new Error(`battle core is stale: ${wrong.join('; ')}. Run node scripts/engine/build-battle.mjs`);
    console.log('battle core: committed files match the sources');
    return;
  }
  if (mode && !['--check', '--dev', '--warm'].includes(mode)) throw new Error(`unknown option ${mode}`);
  const pins = JSON.parse(readFileSync(join(at.engine, 'TOOLS.json'), 'utf8'));
  const tools = await verifyTools(process.env.SPACEFACE_BLOOD_TOOLS || DEFAULT_TOOLS, pins);
  if (mode === '--dev') return dev(at.engine, tools, tests);
  const work = mode === '--warm' ? localStore() : mkdtempSync(join(tmpdir(), 'battle-build-'));
  try {
    const started = performance.now();
    const compiled = sourceHash(at.engine);
    const built = compile(at.engine, tools, work);
    const wasm = readFileSync(built), layout = layoutSource(text(join(dirname(built), 'layout.blood')));
    if (compiled !== sourceHash(dirname(built)) || compiled !== sourceHash(at.engine)) {
      throw new Error('battle sources changed during compilation. Rebuild before writing the core.');
    }
    console.log(`battle core: ${mode === '--warm' ? 'cached' : 'clean'} build in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    if (mode === '--check') {
      const wrong = checkHash();
      const committed = readFileSync(at.wasm);
      if (!wasm.equals(committed)) wrong.push(`rebuilt battle.wasm differs (${sha(wasm)} built, ${sha(committed)} committed)`);
      if (wrong.length) throw new Error(`battle core check failed: ${wrong.join('; ')}`);
      console.log(`battle core: rebuilt ${wasm.length} bytes, identical to the committed file`);
      return;
    }
    const registry = readFileSync(at.registry, 'utf8');
    if (!REGISTRY_ROW.test(registry)) throw new Error('no battle row in PHYSICS_ASSETS');
    writeFileSync(at.wasm, wasm);
    writeFileSync(at.layout, layout);
    writeFileSync(at.registry, registry.replace(REGISTRY_ROW, `$1${sha(wasm)}'`));
    writeFileSync(at.record, `${JSON.stringify({ sources: compiled, wasm: sha(wasm) }, null, 2)}\n`);
    console.log(`wrote ${at.wasm} ${wasm.length} bytes ${sha(wasm)}`);
  } finally {
    if (mode !== '--warm') rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(...process.argv.slice(2)).catch((error) => { console.error(error.message); process.exit(1); });
}
