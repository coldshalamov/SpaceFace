// Compatibility adapters publish logical light requests. They never mount extra GPU lights.
// A WeakMap keeps renderer-owned objects out of scene.userData (Three clones that as JSON).
import { Color, Vector3 } from 'three';
import { NocturneRegistry } from './registry.js';

const owners = new WeakMap();
// Fixed count of real GPU point lights the dynamic pool mounts (src/render/dynamicLightPool.js);
// three bakes it into every program, so the precompile light census must equal it.
export const NOCTURNE_GPU_POINTS = 2;
export function bindNocturneScene(scene, owner) { if (scene) owners.set(scene, owner); }
export function unbindNocturneScene(scene, owner) { if (owners.get(scene) === owner) owners.delete(scene); }
export function nocturneForScene(scene) { return scene ? owners.get(scene) || null : null; }

export function eventPriorityClass(priority) {
  // VFX admission priorities are normalized to [0, 1].
  return priority >= 0.7 ? 3 : priority >= 0.3 ? 2 : 1;
}

/** PointLight-shaped, CPU-only view over a registry source; existing VFX keep their envelopes. */
export function createLogicalLight(registry, id, type = 'point', options = {}) {
  const source = registry.register(id, {
    type, color: 0xffffff, intensity: 0, range: 400, decay: 2,
    priority: 1, ...options,
  });
  if (!source) throw new Error(`NOCTURNE registry capacity exhausted for ${id}`);
  const target = { position: source.target, updateMatrixWorld() {} };
  const proxy = {
    name: id, position: source.position, color: source.color, target,
    visible: true, parent: null, _nocturneSource: source,
    removeFromParent() {},
    dispose() {
      // A retiring presenter can dispose twice after a replacement reused the same logical
      // name. The old handle must never unregister the replacement generation.
      if (registry.get(id) === source) registry.unregister(id);
    },
  };
  Object.defineProperties(proxy, {
    intensity: { get: () => source.intensity, set(value) {
      const next = Number.isFinite(value) ? Math.max(0, value) : 0;
      if ((next > 0) !== (source.intensity > 0)) registry.invalidate();
      source.intensity = next;
    } },
    distance: { get: () => source.range, set: value => { source.range = Math.max(0, Number(value) || 0); } },
    decay: { get: () => source.decay, set: value => { source.decay = Math.max(0, Number(value) || 0); } },
    angle: { get: () => source.angle, set: value => { source.angle = value; } },
    penumbra: { get: () => source.penumbra, set: value => { source.penumbra = value; } },
    castShadow: { get: () => source.shadow, set: value => { source.shadow = value === true; } },
  });
  return proxy;
}

// A small CPU light record for fixtures which deliberately run without a full renderer.
export function emptyLogicalLight() {
  return { position: new Vector3(), color: new Color(), intensity: 0, distance: 0 };
}

// A scene with no mounted runtime (unit fixtures, a renderer that has not built its pool yet) still
// gets logical lights: CPU-only records on a private registry that no GPU slot ever reads. No code
// path constructs a THREE light for them; the light count stays the pool's constant.
const detachedRegistry = new NocturneRegistry({ capacity: 256 });
/** The one way a presenter obtains a logical light. Never constructs a THREE.Light. */
export function createSceneLight(scene, id, type = 'point', options = {}) {
  const owner = nocturneForScene(scene);
  if (owner) return owner.createLight
    ? owner.createLight(id, type, options)
    : createLogicalLight(owner.registry, id, type, options);
  const existing = detachedRegistry.get(id);
  if (existing) detachedRegistry.unregister(id);
  return createLogicalLight(detachedRegistry, id, type, options);
}

/** Ask the scene's shared light pool for one flash. No runtime mounted: the request is dropped. */
export function requestSceneLight(scene, request) {
  const owner = nocturneForScene(scene);
  return owner ? owner.requestLight(request) : null;
}

// Full runtime and standalone lab mounts expose the same pool.
export function sceneLightPool(scene) {
  const owner = nocturneForScene(scene);
  return owner?.lightPool ?? owner;
}

export function advanceSceneLights(scene, dt, camera) {
  return sceneLightPool(scene)?.update(dt, camera);
}
