#!/usr/bin/env node
// Builds src/core/battle/battle.wasm and battleLayout.js from engine/battle with the pinned Blood tools.
// The wasm is committed, so only someone changing a .blood file needs the tools.
//
//   node scripts/engine/build-battle.mjs               rebuild, record the hashes, pin the new wasm in physicsModules.js
//   node scripts/engine/build-battle.mjs --check       rebuild in a temp folder; fail if the committed files differ
//   node scripts/engine/build-battle.mjs --check-hash  no tools: fail if a .blood change was not rebuilt
//
// Tools: <folder>/blood and <folder>/wasi, from SPACEFACE_BLOOD_TOOLS or the default below.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { layoutSource } from '../../engine/battle/gen-layout.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEFAULT_TOOLS = 'C:/Users/93rob/Documents/GitHub/SpaceFace-battle-race/toolchain';
const PATHS = (root) => ({
  engine: join(root, 'engine/battle'),
  wasm: join(root, 'src/core/battle/battle.wasm'),
  layout: join(root, 'src/core/battle/battleLayout.js'),
  record: join(root, 'engine/battle/BUILD.json'),
  registry: join(root, 'src/core/physicsModules.js'),
});
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Git may check text out with CRLF on Windows. Hashes and the compiler both see LF.
const text = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const sources = (engine) => readdirSync(engine).filter((name) => name.endsWith('.blood')).sort();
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

/** Compiles a copy of the sources with a store of its own, so no earlier build can leak into the bytes. */
function compile(engine, tools, work) {
  const src = join(work, 'src');
  mkdirSync(src);
  for (const name of sources(engine)) writeFileSync(join(src, name), text(join(engine, name)));
  execFileSync(tools.blood, ['build', 'battle', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', '3', '--lto', 'full', '-o', 'battle.wasm'], {
    cwd: src, stdio: 'inherit',
    env: { ...process.env, BLOOD_DB: join(work, 'store'), LOCALAPPDATA: join(work, 'cache'), BLOOD_CC: tools.clang, BLOOD_WASM_LD: tools['wasm-ld'] },
  });
  return join(src, 'battle.wasm');
}

async function main(mode) {
  const at = PATHS(ROOT);
  if (mode === '--check-hash') {
    const wrong = checkHash();
    if (wrong.length) throw new Error(`battle core is stale: ${wrong.join('; ')}. Run node scripts/engine/build-battle.mjs`);
    console.log('battle core: committed files match the sources');
    return;
  }
  if (mode && mode !== '--check') throw new Error(`unknown option ${mode}`);
  const pins = JSON.parse(readFileSync(join(at.engine, 'TOOLS.json'), 'utf8'));
  const tools = await verifyTools(process.env.SPACEFACE_BLOOD_TOOLS || DEFAULT_TOOLS, pins);
  const work = mkdtempSync(join(tmpdir(), 'battle-build-'));
  try {
    const built = compile(at.engine, tools, work);
    const wasm = readFileSync(built), layout = layoutSource(text(join(at.engine, 'layout.blood')));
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
    copyFileSync(built, at.wasm);
    writeFileSync(at.layout, layout);
    writeFileSync(at.registry, registry.replace(REGISTRY_ROW, `$1${sha(wasm)}'`));
    writeFileSync(at.record, `${JSON.stringify({ sources: sourceHash(at.engine), wasm: sha(wasm) }, null, 2)}\n`);
    console.log(`wrote ${at.wasm} ${wasm.length} bytes ${sha(wasm)}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv[2]).catch((error) => { console.error(error.message); process.exit(1); });
}
