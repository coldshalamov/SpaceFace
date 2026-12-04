import * as THREE from 'three';
import { EVENT_LIGHT_DECAY, EVENT_LIGHT_GAIN } from '../vfxColorLightDirector.js';
import { NOCTURNE_GPU_POINTS, nocturneForScene } from '../nocturne/bridge.js';

// Weapon flashes own no light. Each discharge is a request to the shared dynamic pool
// (src/render/dynamicLightPool.js), which seats the strongest requests on its constant set of
// GPU lights and fades each over its ttl. This facade only tracks how many flashes are still
// inside their life, so the presenter can tell when it is quiet.
export const WEAPON_LIGHT_POOL_SIZE = 12;

// The real visible point-light census is the pool's fixed count, whatever the logical load.
export function visiblePointLightBudget(_eventLightCount) {
  return NOCTURNE_GPU_POINTS;
}

export class WeaponLightPool {
  constructor(scene, options = {}) {
    this.scene = scene || null;
    this.capacity = Math.max(1, options.capacity || WEAPON_LIGHT_POOL_SIZE);
    // An inert group keeps the presenter's root list stable; it never holds a light.
    this.group = new THREE.Group();
    this.group.name = 'SF_WeaponLightPool';
    if (scene) scene.add(this.group);
    this._age = new Float32Array(this.capacity);
    this._life = new Float32Array(this.capacity);
    this._sources = new Array(this.capacity).fill(null);
    this._live = 0;
  }

  spawn({ x, y, z, color, intensity, distance, life, priority }) {
    const nocturne = nocturneForScene(this.scene);
    const ttl = Math.max(0.05, life || 0.12);
    const want = Number.isFinite(priority) ? priority : 0.5;
    const source = nocturne ? nocturne.requestLight({
      x: x || 0, y: Number.isFinite(y) ? y : 0.4, z: z || 0,
      color: color || '#39d0ff',
      // The pool lights in physical candela; EVENT_LIGHT_GAIN converts the authored peak.
      intensity: Math.max(0, intensity || 2) * EVENT_LIGHT_GAIN,
      range: Math.max(4, distance || 14),
      decay: EVENT_LIGHT_DECAY,
      ttl, priority: want,
    }) : null;
    if (!source) return null;
    // Track the flash for quiet detection in a fixed ring (no allocation).
    let slot = -1;
    for (let i = 0; i < this.capacity; i++) if (this._life[i] <= 0) { slot = i; break; }
    if (slot < 0) slot = 0;
    if (!(this._life[slot] > 0)) this._live++;
    this._age[slot] = 0;
    this._life[slot] = ttl;
    this._sources[slot] = source;
    return source;
  }

  update(dt) {
    if (!(this._live > 0)) return;
    for (let i = 0; i < this.capacity; i++) {
      if (!(this._life[i] > 0)) continue;
      this._age[i] += dt;
      if (this._age[i] >= this._life[i]) {
        this._life[i] = 0;
        this._live = Math.max(0, this._live - 1);
      }
    }
  }

  /** Floating-origin shift for flashes still in flight. */
  shiftOrigin(ox, oz) {
    nocturneForScene(this.scene)?.shiftLights(ox, oz);
  }

  get size() { return this.capacity; }
  get live() { return this._live; }

  clear() {
    const registry = nocturneForScene(this.scene)?.registry;
    for (let i = 0; i < this.capacity; i++) {
      const source = this._sources[i];
      if (source && registry && source.registered) registry.unregister(source.id);
      this._sources[i] = null;
    }
    this._life.fill(0);
    this._live = 0;
  }

  dispose() {
    this.clear();
    if (this.group.parent) this.group.parent.remove(this.group);
    this.scene = null;
  }
}
