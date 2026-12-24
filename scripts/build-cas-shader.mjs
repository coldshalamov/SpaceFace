// Regenerates src/render/casHeaders.generated.js from vendor/fidelityfx-cas/.
// The driver needs the GLSL FP32 entry and its helpers. Keep CPU setup,
// HLSL, packed-half, debug and alternate quality modes in the vendor files.
//
//   node scripts/build-cas-shader.mjs            rewrite the generated module
//   node scripts/build-cas-shader.mjs --check    exit non-zero if it is stale
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_DIR = join(root, 'vendor', 'fidelityfx-cas');
const OUT_PATH = join(root, 'src', 'render', 'casHeaders.generated.js');

// The game has always used the default (no CAS_* defines) filter. Strip
// inactive lines without rewriting any arithmetic, load or branch.
function defaultFilter(header) {
  const start = header.indexOf(' void CasFilter(');
  const end = header.indexOf('\n#endif', start);
  if (start < 0 || end < 0) throw new Error('Missing FP32 CasFilter');
  const modes = [];
  const active = [];
  for (const raw of header.slice(start, end).split('\n')) {
    const line = raw.split('//')[0].trimEnd();
    if (!line) continue;
    const directive = line.trimStart();
    if (/^#ifn?def CAS_(DEBUG_CHECKER|BETTER_DIAGONALS|GO_SLOWER|SLOW)$/.test(directive)) {
      modes.push(directive.startsWith('#ifndef'));
    } else if (directive === '#else' && modes.length) modes[modes.length - 1] = !modes.at(-1);
    else if (directive === '#endif' && modes.length) modes.pop();
    else if (directive.startsWith('#')) throw new Error('Unknown CAS switch ' + directive);
    else if (modes.every(Boolean)) active.push(line);
  }
  if (modes.length || active.at(-1).trim() !== '}') throw new Error('Truncated FP32 CasFilter');
  return active.join('\n');
}

export function renderCasHeadersModule(ffxA, ffxCas) {
  const filter = defaultFilter(ffxCas);
  const source = ffxA.slice(ffxA.indexOf('#if defined(A_GLSL) && defined(A_GPU)'));
  // GLSL is the first GPU backend, followed by HLSL and then the common
  // approximation functions. Retain the first definition of each dependency.
  const names = new Set([...filter.matchAll(/\bA\w+/g)].map(match => match[0]));
  for (const name of ['AU1', 'AU1_AF1', 'AU1_', 'AU1_x', 'AF1_x']) names.add(name);
  const license = ffxA.slice(ffxA.indexOf('// Copyright'), ffxA.indexOf('//---', ffxA.indexOf('// ARISING FROM')));
  const helpers = [license.trimEnd()];
  for (const raw of source.split('\n')) {
    const name = /^\s*(?:#define|AF1|AU1)\s+(A\w+)\b/.exec(raw)?.[1];
    if (names.delete(name)) helpers.push(raw.trim());
  }
  if (names.size) throw new Error('Missing CAS helpers: ' + [...names]);
  return [
    '// Generated from vendor/fidelityfx-cas by scripts/build-cas-shader.mjs.',
    'export const FFX_A_H = `' + helpers.join('\n') + '`;',
    'export const FFX_CAS_H = `' + filter + '`;',
    '',
  ].join('\n');
}

export function buildCasHeadersModule({ vendorDir = VENDOR_DIR } = {}) {
  const ffxA = readFileSync(join(vendorDir, 'ffx_a.h'), 'utf8').replaceAll('\r\n', '\n');
  const ffxCas = readFileSync(join(vendorDir, 'ffx_cas.h'), 'utf8').replaceAll('\r\n', '\n');
  return renderCasHeadersModule(ffxA, ffxCas);
}

const invokedAsScript = !!process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedAsScript) {
  const next = buildCasHeadersModule();
  if (process.argv.includes('--check')) {
    let current = null;
    try { current = readFileSync(OUT_PATH, 'utf8'); } catch { /* missing counts as stale */ }
    if (current !== next) {
      console.error('[cas-shader] src/render/casHeaders.generated.js is stale — run node scripts/build-cas-shader.mjs');
      process.exit(1);
    }
    console.log('[cas-shader] generated module matches vendor headers');
  } else {
    writeFileSync(OUT_PATH, next);
    console.log('[cas-shader] wrote src/render/casHeaders.generated.js');
  }
}
