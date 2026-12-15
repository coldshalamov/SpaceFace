// Reproducible source build of @dimforge/rapier3d-compat 0.19.3 (Track C, step C2).
//
//   node scripts/engine/build-rapier-bulk.mjs --verify
//       Checks, with no network and no toolchain, that vendor/rapier3d-compat/rapier.mjs is the npm
//       0.19.3 glue with the edits below and that the separate wasm is its bit-exact payload.
//   node scripts/engine/build-rapier-bulk.mjs --extract
//       Recreate both vendor files from the pinned local npm package.
//   node scripts/engine/build-rapier-bulk.mjs --source <rapier.js checkout outside the repo>
//       Not available yet: the source, its crates and its build tools are downloads the owner has
//       not approved (pins.json lists them). This script never fetches anything.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const pins = JSON.parse(readFileSync(root + 'engine/rapier-bulk/pins.json', 'utf8'));

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Keep wasm-bindgen's xA and its import table intact. Replace only the compat
// decoder/entry point and export the raw instance for batch I/O.
export function applyExportEdit(bundleText) {
  const { anchor, replacement } = pins.vendoredBundle.edit;
  const at = bundleText.indexOf(anchor);
  if (at < 0 || bundleText.indexOf(anchor, at + 1) >= 0) {
    throw new Error(`export edit anchor ${JSON.stringify(anchor)} must occur exactly once in the bundle`);
  }
  const start = bundleText.indexOf('function lg(');
  const end = bundleText.indexOf('function Zg()', start);
  if (start < 0 || end <= start || end >= at || !bundleText.slice(start, end).includes('yield xA(Lg.toByteArray(')) {
    throw new Error('unexpected Rapier compat decoder');
  }
  return bundleText.slice(0, start)
    + 'function dg(module){if(!(module instanceof WebAssembly.Module))throw new TypeError("Expected compiled Rapier module");return xA({module_or_path:module})}'
    + bundleText.slice(end, at).replace('tg["-".charCodeAt(0)]=62,tg["_".charCodeAt(0)]=63;', '')
    + replacement + bundleText.slice(at + anchor.length);
}

// The compat bundle inlines its wasm as one base64 string literal.
export function embeddedWasm(bundleText) {
  const m = bundleText.match(/"([A-Za-z0-9+/]{100000,}={0,2})"/);
  if (!m) throw new Error('no inlined base64 wasm found in bundle');
  return Buffer.from(m[1], 'base64');
}

export function wasmProducers(wasm) {
  let p = 8;
  const leb = () => { let r = 0, s = 0, b; do { b = wasm[p++]; r |= (b & 127) << s; s += 7; } while (b & 128); return r >>> 0; };
  const str = () => { const n = leb(); const v = wasm.subarray(p, p + n).toString('utf8'); p += n; return v; };
  while (p < wasm.length) {
    const id = wasm[p++]; const len = leb(); const end = p + len;
    if (id === 0 && str() === 'producers') {
      const out = {};
      for (let fields = leb(); fields > 0; fields--) {
        const field = str(); out[field] = {};
        for (let n = leb(); n > 0; n--) { const name = str(); out[field][name] = str(); }
      }
      return out;
    }
    p = end;
  }
  return {};
}

// Returns a list of failures (empty when the vendored bundle is exactly as pinned).
export function verifyVendored({ npmPath = root + pins.npmBundle.file, vendoredPath = root + pins.vendoredBundle.file,
  wasmPath = root + pins.embeddedWasm.file } = {}) {
  const failures = [];
  const npmBytes = readFileSync(npmPath);
  const vendoredBytes = readFileSync(vendoredPath);
  if (sha256(npmBytes) !== pins.npmBundle.sha256) failures.push(`npm bundle sha256 ${sha256(npmBytes)} is not the pinned 0.19.3 bundle`);
  if (sha256(vendoredBytes) !== pins.vendoredBundle.sha256) failures.push(`vendored bundle sha256 ${sha256(vendoredBytes)} differs from pins.json`);
  if (applyExportEdit(npmBytes.toString('utf8')) !== vendoredBytes.toString('utf8')) {
    failures.push('vendored glue differs from the pinned npm extraction');
  }
  const wasm = embeddedWasm(npmBytes.toString('utf8'));
  if (!readFileSync(wasmPath).equals(wasm)) failures.push('Rapier wasm asset differs from the embedded npm bytes');
  if (wasm.length !== pins.embeddedWasm.bytes || sha256(wasm) !== pins.embeddedWasm.sha256) {
    failures.push(`embedded wasm (${wasm.length} bytes, ${sha256(wasm)}) is not the pinned target`);
  }
  const processedBy = wasmProducers(wasm)['processed-by'] ?? {};
  if (processedBy['wasm-bindgen'] !== pins.toolchain.wasmBindgen) failures.push(`embedded wasm-bindgen ${processedBy['wasm-bindgen']} != pinned ${pins.toolchain.wasmBindgen}`);
  if (processedBy.walrus !== pins.toolchain.walrus) failures.push(`embedded walrus ${processedBy.walrus} != pinned ${pins.toolchain.walrus}`);
  return failures;
}

function main(argv) {
  if (argv.includes('--extract')) {
    const npm = readFileSync(root + pins.npmBundle.file, 'utf8');
    if (sha256(npm) !== pins.npmBundle.sha256) throw new Error('unrecognized Rapier npm bundle');
    const glue = applyExportEdit(npm);
    const wasm = embeddedWasm(npm);
    if (sha256(wasm) !== pins.embeddedWasm.sha256) throw new Error('Rapier wasm pin mismatch');
    writeFileSync(root + pins.vendoredBundle.file, glue);
    writeFileSync(root + pins.embeddedWasm.file, wasm);
  }
  if (argv.includes('--verify') || argv.includes('--extract')) {
    const failures = verifyVendored();
    if (failures.length) { for (const f of failures) console.error('FAIL', f); return 1; }
    console.log(`vendored rapier3d-compat ${pins.upstream.version}: extracted glue and wasm ${pins.embeddedWasm.sha256.slice(0, 12)} (wasm-bindgen ${pins.toolchain.wasmBindgen})`);
    return 0;
  }
  console.error([
    'Source build is blocked: it needs downloads the owner has not approved (this script never fetches):',
    ...pins.downloadsAwaitingApproval.map((d) => `  - ${d}`),
    'Once approved: fetch outside the repo, record the commit, toolchain, RUSTFLAGS and wasm-opt settings',
    'from upstream\'s own build script into engine/rapier-bulk/pins.json, run that script unchanged, then',
    'accept the output only if its embedded wasm matches pins.embeddedWasm and applyExportEdit(output)',
    'equals the vendored bundle byte for byte.',
  ].join('\n'));
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
