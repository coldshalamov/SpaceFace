// One contract for the raw-module route, retail bundler and deployment reachability checks.
// Worker URLs are not imports: esbuild cannot discover these through the main-thread graph.
import { runtimeAssetUrl } from './runtimeAssetUrl.js';
export { runtimeAssetUrl };
export const RUNTIME_WORKERS = Object.freeze([
  Object.freeze({ id: 'prepass', source: 'src/render/glbPrepassWorker.js',
    output: 'workers/glbPrepassWorker.js', type: 'module', format: 'esm' }),
  // The whole-sim lane worker (S1): default runtime since Stage E. Same contract —
  // URL-created, invisible to the main-thread bundler, emitted as a self-contained
  // retail entry under workers/ so the deployment root resolves it.
  Object.freeze({ id: 'simLane', source: 'src/core/wholeSimBrowserWorker.js',
    output: 'workers/wholeSimBrowserWorker.js', type: 'module', format: 'esm' }),
  // Audio PCM renders (composed sector beds, bark utterances) off the main thread.
  Object.freeze({ id: 'audioPcm', source: 'src/audio/audioPcmWorker.js',
    output: 'workers/audioPcmWorker.js', type: 'module', format: 'esm' }),
  Object.freeze({ id: 'save', source: 'src/save/saveWorkerEntry.js',
    output: 'workers/saveWorkerEntry.js', type: 'module', format: 'esm' }),
]);

// Every browser worker spawn goes through this (test/worker-spawn-address.test.mjs).
// Safari blocks a worker script answered "304 Not Modified" without the
// cross-origin headers, and Vercel's 304 carries none, so every return visit on
// an iPhone failed to start the simulation and bounced back to the menu. A new
// address per spawn means there is never a cached copy to revalidate.
const pageStamp = Math.floor(globalThis.performance?.timeOrigin ?? 0).toString(36);
let spawnSerial = 0;
export function freshWorkerUrl(url, base = globalThis.document?.baseURI ?? globalThis.location?.href) {
  let fresh;
  try { fresh = new URL(String(url), base); } catch { return url; }
  // The desktop app serves itself from loopback with its own headers; keep its cached code there.
  if ((fresh.protocol !== 'https:' && fresh.protocol !== 'http:')
    || fresh.hostname === '127.0.0.1' || fresh.hostname === 'localhost') return url;
  fresh.searchParams.set('w', `${pageStamp}-${(spawnSerial++).toString(36)}`);
  return fresh.href;
}

export function runtimeWorkerUrl(id, moduleUrl, options = {}) {
  const spec = RUNTIME_WORKERS.find(entry => entry.id === id);
  if (!spec) throw new RangeError(`Unknown runtime worker: ${id}`);
  const production = options.production ?? (typeof __SPACEFACE_PRODUCTION__ !== 'undefined'
    && __SPACEFACE_PRODUCTION__ === true);
  return runtimeAssetUrl(production ? spec.output : spec.source, moduleUrl, { ...options, production });
}
