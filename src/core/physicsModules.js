import { fetchBootBytes } from '../runtime/bootFetch.js';

// The page, worker, Node and release copier agree on these exact bytes.
// A module is immutable code. Instances, memories and typed views never enter this cache.
export const PHYSICS_ASSETS = Object.freeze({
  rapier: Object.freeze({
    source: 'vendor/rapier3d-compat/rapier.wasm', destination: 'rapier.wasm',
    sha256: '1ce1c8c4036b4dcd3bde86c6efdb0f270cf5e274979b1de6ab8052947ef166c5',
  }),
  crowd: Object.freeze({
    source: 'src/core/crowdCore/crowd_core.wasm', destination: 'crowd_core.wasm',
    sha256: '5dfc25c4c9fd83e960f30c6050c0e01ff394fe1f41324729c6d186f3fca93703',
  }),
  // Built by scripts/engine/build-battle.mjs, which also writes this hash.
  battle: Object.freeze({
    source: 'src/core/battle/battle.wasm', destination: 'battle.wasm',
    sha256: 'a9e4cbd350f48acb33a346ae8d21f968d856e1149880c5da2694a11d9b29770e',
  }),
});

export const PHYSICS_BUILD = `physics-v1/${PHYSICS_ASSETS.rapier.sha256}/${PHYSICS_ASSETS.crowd.sha256}/${PHYSICS_ASSETS.battle.sha256}`;
const compiled = new Map();

async function readAsset(asset, url) {
  if (!url) {
    // Node 22+ hosts have no page. Browser workers must receive the page's
    // module, even when a clone or a CSP check failed.
    if (!import.meta.url.startsWith('file:') || typeof process === 'undefined' || !process.getBuiltinModule) {
      throw new Error(`Missing compiled physics module: ${asset.destination}`);
    }
    const fs = process.getBuiltinModule('node:fs');
    return fs.promises.readFile(new URL('../../' + asset.source, import.meta.url));
  }
  return fetchBootBytes(url, { label: asset.destination });
}

export async function verifyPhysicsBytes(asset, bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== asset.sha256) throw new Error(`Incompatible physics asset: ${asset.destination}`);
}

export function compilePhysicsAsset(asset, url) {
  const key = `${url ?? asset.source}#${asset.sha256}`;
  let promise = compiled.get(key);
  if (!promise) {
    promise = readAsset(asset, url).then(async bytes => {
      await verifyPhysicsBytes(asset, bytes);
      return WebAssembly.compile(bytes);
    });
    compiled.set(key, promise);
    promise.catch(() => compiled.delete(key)); // Retry can replace a failed fetch or compile.
  }
  return promise;
}
