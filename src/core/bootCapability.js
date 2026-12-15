// Boot capability gate (R27). The page thread no longer runs the simulation: the only lane is a
// worker over SharedArrayBuffer, which a browser exposes only under cross-origin isolation. The
// Electron shell and the dev server always send COOP/COEP, so this fires only on a broken browser
// or a launcher that lost its headers. One plain panel, nothing starts.
//
// Hard requirements (each must be exactly true): cross-origin isolation, SharedArrayBuffer, WebGL2.
// Soft signals (wasm SIMD, AudioWorklet, the measured vsync interval) are recorded for diagnostics
// and never block boot.

/**
 * Classify a boot environment. `env` carries plain values, each of which may be undefined:
 * `{ crossOriginIsolated, hasSharedArrayBuffer, hasWebGL2, hasWasmSimd, hasAudioWorklet, vsyncMs }`.
 * `blocking` lists the failed hard requirements in a fixed order so the recovery copy cannot drift.
 * @returns {{crossOriginIsolated:boolean,sharedArrayBuffer:boolean,webgl2:boolean,wasmSimd:*,audioWorklet:*,vsyncMs:number|null,blocking:string[]}}
 */
export function readBootCapability(env) {
  const source = env && typeof env === 'object' ? env : {};
  const crossOriginIsolated = source.crossOriginIsolated === true;
  const sharedArrayBuffer = source.hasSharedArrayBuffer === true;
  const webgl2 = source.hasWebGL2 === true;
  const blocking = [];
  if (!crossOriginIsolated) blocking.push('cross-origin-isolation');
  if (!sharedArrayBuffer) blocking.push('shared-array-buffer');
  if (!webgl2) blocking.push('webgl2');
  return {
    crossOriginIsolated,
    sharedArrayBuffer,
    webgl2,
    // Soft signals are copied through for the record only; a false or unknown value never gates.
    wasmSimd: source.hasWasmSimd,
    audioWorklet: source.hasAudioWorklet,
    vsyncMs: Number.isFinite(source.vsyncMs) ? source.vsyncMs : null,
    blocking,
  };
}

/** The smallest module that validates only when the wasm engine accepts SIMD (`i32x4`). */
function wasmSimdModuleBytes() {
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
}

function safe(read) {
  try {
    return read();
  } catch (_) {
    return false;
  }
}

// Safe during module evaluation. The full boot probe below owns the only
// temporary graphics context, just before launch.
export function probeWorkerEnvironment(source) {
  return {
    crossOriginIsolated: safe(() => source.crossOriginIsolated === true),
    hasSharedArrayBuffer: safe(() => typeof source.SharedArrayBuffer === 'function'),
  };
}

function probeWebGL2(source) {
  const document = source.document;
  if (!document || typeof document.createElement !== 'function') return false;
  const canvas = document.createElement('canvas');
  if (!canvas || typeof canvas.getContext !== 'function') return false;
  const context = canvas.getContext('webgl2');
  if (context == null) return false;
  // Release the probe context at once so it cannot hold one of the browser's few WebGL slots.
  try {
    const lose = typeof context.getExtension === 'function'
      ? context.getExtension('WEBGL_lose_context')
      : null;
    if (lose && typeof lose.loseContext === 'function') lose.loseContext();
  } catch (_) { /* the probe never fails boot on cleanup */ }
  return true;
}

/**
 * Read the real environment for the boot gate. Browser-side and total: every probe is guarded,
 * so a host without a document, WebAssembly or a canvas still yields a record instead of a throw.
 * Vsync stays null here on purpose — waiting on animation frames would delay boot, and the
 * measured interval is a soft diagnostic anyway (src/core/frameTruth.js owns the live reading).
 * @returns {{crossOriginIsolated:boolean,hasSharedArrayBuffer:boolean,hasWebGL2:boolean,hasWasmSimd:boolean,hasAudioWorklet:boolean,vsyncMs:null}}
 */
export function probeBootEnvironment(host) {
  const source = host && (typeof host === 'object' || typeof host === 'function') ? host : {};
  return {
    ...probeWorkerEnvironment(source),
    hasWebGL2: safe(() => probeWebGL2(source)),
    hasWasmSimd: safe(() => {
      const wasm = source.WebAssembly;
      return !!wasm && typeof wasm.validate === 'function' && wasm.validate(wasmSimdModuleBytes()) === true;
    }),
    hasAudioWorklet: safe(() => typeof source.AudioWorkletNode === 'function'),
    vsyncMs: null,
  };
}
