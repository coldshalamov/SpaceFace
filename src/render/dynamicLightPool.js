// The one pool of local lights. Exactly DYNAMIC_LIGHT_POOL_SIZE real THREE.PointLights are created
// once at scene setup and live in the scene, visible, for the renderer's lifetime. three bakes the
// light count into every lit program, so the count never changes: a light is switched by
// intensity, never added, removed or hidden. Every transient and sustained local light in the game
// (muzzle flashes, impacts, explosions, engine and plume glow, headlights, the hero rim, the
// marrow searchlight, authored fixtures) is a *request*; each selection tick the pool seats the
// strongest requests on its lights and fades the rest out. A request that loses a seat keeps the
// emissive/sprite glow its owner already draws.
//
// Seating is NocturneDirector's (src/render/nocturne/director.js): score = projected size x
// energy (intensity x luminance) x priority class x importance, divided by a falloff that measures
// distance from the action point (the player's hull) rather than from the high camera, with
// hysteresis for the current resident and a fast fade-in for priority >= 3. Ties resolve in
// registry order, so the same requests always produce the same seating.
//
//   pool.requestLight({ x, y, z, color, intensity, range, ttl, priority })
//     priority  0..1 (the VFX admission scale; 0.7+ is an "event", 0.3+ "secondary").
//     ttl       seconds the light lives. It holds briefly, then fades to zero by ttl.
//     id        optional. A repeated id refreshes one sustained light (plume, lamp) instead of
//               admitting a new one; when the owner stops asking it fades over ttl.
//     tx,ty,tz  optional aim point: a spot-like fixture is posed as a point part-way along the beam.
import * as THREE from 'three';
import { NocturneRegistry } from './nocturne/registry.js';
import { NocturneDirector } from './nocturne/director.js';
import { NOCTURNE_GPU_POINTS, eventPriorityClass, bindNocturneScene, unbindNocturneScene, nocturneForScene } from './nocturne/bridge.js';
import { noteShadowCensusLightMutation } from './shadowAdmission.js';
import { finiteOr } from '../core/math.js';

export const DYNAMIC_LIGHT_POOL_SIZE = NOCTURNE_GPU_POINTS;
// Six logical VFX requests compete with weapons and fixtures for the two GPU seats.
// Sustained effects leave two admissions available for flashes.
export const EVENT_LIGHT_BUDGET = 6;
export const EVENT_LIGHT_TRANSIENT_RESERVE = 2;
const DEFAULT_TTL = 0.12;
// A request holds this share of its ttl at full strength, then decays to ~1% by the end.
const HOLD_SHARE = 0.15;
const FADE_TO_ONE_PERCENT = Math.log(100);
const REQUEST_ID_WRAP = 1 << 20;

export class DynamicLightPool {
  constructor(scene, { registry = new NocturneRegistry({ capacity: 512 }), renderer = null,
    shadowResolution = 512, shadowUpdateHz = 15, size = DYNAMIC_LIGHT_POOL_SIZE } = {}) {
    this.scene = scene || null;
    this.registry = registry;
    this.lights = Array.from({ length: Math.max(1, Math.floor(size)) }, (_, i) => {
      const light = new THREE.PointLight(0xffffff, 0, 400, 2);
      light.name = `SF_DynamicLight_${i}`;
      light.castShadow = false;
      light.visible = true;
      if (scene) scene.add(light);
      return light;
    });
    this.director = new NocturneDirector(scene, { registry, pointLights: this.lights, renderer,
      shadowCount: 0, shadowResolution, shadowUpdateHz });
    this.effects = new Set(); // registry index only, no separate clock or envelope
    this._seq = 0;
    this.requested = 0;
    noteShadowCensusLightMutation();
  }

  get size() { return this.lights.length; }

  activeEffects(owner, out) {
    let count = 0;
    for (const source of this.effects) {
      if (!source.registered) this.effects.delete(source);
      else if (!owner || source.effectOwner === owner) {
        count++;
        out?.push(source);
      }
    }
    return count;
  }

  releaseEffect(source) {
    if (!this.effects.delete(source) || this.registry.get(source.id) !== source) return false;
    // Lab resets can render before another tick. Extinguish only this generation.
    for (const slot of this.director.slots) if (slot.source === source) slot.light.intensity = 0;
    return this.registry.unregister(source.id);
  }

  releaseEffects(owner) {
    for (const source of this.effects) if (source.effectOwner === owner) this.releaseEffect(source);
  }

  _admitEffect(request, priority) {
    const full = this.activeEffects() >= EVENT_LIGHT_BUDGET;
    let sustained = 0;
    for (const source of this.effects) if (source.effectRole) sustained++;
    const reserved = request.effectRole && sustained >= EVENT_LIGHT_BUDGET - EVENT_LIGHT_TRANSIENT_RESERVE;
    if (!full && !reserved) return true;
    // Relevance precedes distance. Among equal flashes replace the oldest.
    let weakest = null;
    for (const source of this.effects) {
      if (reserved && !source.effectRole) continue;
      if (!weakest || source.admissionPriority < weakest.admissionPriority) weakest = source;
    }
    if (!weakest || priority < weakest.admissionPriority
        || (request.effectRole && priority === weakest.admissionPriority)) return false;
    return this.releaseEffect(weakest);
  }

  /** Admit or refresh one local light. Returns the logical source, or null when the registry is full. */
  requestLight(request) {
    if (!request) return null;
    const ttl = Math.max(0.02, finiteOr(request.ttl, DEFAULT_TTL));
    const normalized = Math.max(0, Math.min(1, finiteOr(request.priority, 0.5)));
    const sustained = request.id != null;
    const id = sustained ? request.id : `dyn:${this._seq = (this._seq + 1) % REQUEST_ID_WRAP}`;
    const existing = sustained ? this.registry.get(id) : null;
    if (existing && existing.registered) {
      if (existing.effectOwner !== request.effectOwner) return null;
      return this._refresh(existing, request, ttl, normalized);
    }
    if (request.effectOwner && !this._admitEffect(request, normalized)) return null;
    const hold = ttl * HOLD_SHARE;
    const patch = {
      type: request.type || (request.tx !== undefined ? 'spot' : 'point'),
      position: { x: finiteOr(request.x, 0), y: finiteOr(request.y, 0.4), z: finiteOr(request.z, 0) },
      color: request.color == null ? 0xffffff : request.color,
      intensity: Math.max(0, finiteOr(request.intensity, 0)),
      range: Math.max(1, finiteOr(request.range, 14)),
      decay: finiteOr(request.decay, 2),
      priority: eventPriorityClass(normalized),
      importance: 1 + normalized,
      ttl, age: 0,
      envelope: { attack: 0, hold, decay: FADE_TO_ONE_PERCENT / Math.max(0.01, ttl - hold) },
      enabled: true,
    };
    if (request.tx !== undefined) {
      patch.target = { x: finiteOr(request.tx, 0), y: finiteOr(request.ty, 0), z: finiteOr(request.tz, 0) };
    }
    const source = this.registry.register(id, patch);
    if (source && request.effectOwner) {
      source.effectOwner = request.effectOwner;
      source.effectRole = request.effectRole ?? null;
      source.admissionPriority = normalized;
      this.effects.add(source);
    }
    if (source) this.requested++;
    return source;
  }

  // A sustained light is re-requested every frame: poke its record in place and only tell the
  // director when it flips on or off, so seating keeps its slow selection cadence.
  _refresh(source, request, ttl, priority) {
    if (source.importance !== 1 + priority) {
      source.priority = eventPriorityClass(priority);
      source.importance = 1 + priority;
      this.registry.invalidate();
    }
    if (source.effectOwner) source.admissionPriority = priority;
    source.hold = ttl * HOLD_SHARE;
    source.envelopeDecay = FADE_TO_ONE_PERCENT / Math.max(0.01, ttl - source.hold);
    source.gain = 1;
    const intensity = Math.max(0, finiteOr(request.intensity, 0));
    if ((intensity > 0) !== (source.intensity > 0)) this.registry.invalidate();
    source.intensity = intensity;
    source.position.set(finiteOr(request.x, 0), finiteOr(request.y, 0.4), finiteOr(request.z, 0));
    if (request.tx !== undefined) source.target.set(finiteOr(request.tx, 0), finiteOr(request.ty, 0), finiteOr(request.tz, 0));
    if (request.color != null) source.color.set(request.color);
    source.range = Math.max(1, finiteOr(request.range, source.range));
    source.ttl = ttl;
    source.age = 0;
    this.requested++;
    return source;
  }

  /** Floating-origin shift: anonymous requests are world-fixed flashes and move with the world. */
  shiftOrigin(ox, oz) {
    for (const source of this.registry.sources) {
      if (typeof source.id !== 'string' || !source.id.startsWith('dyn:')) continue;
      source.position.x += ox;
      source.position.z += oz;
      source.target.x += ox;
      source.target.z += oz;
    }
  }

  shiftLights(ox, oz) { this.shiftOrigin(ox, oz); }
  setFocus(x, y, z) { this.director.setFocus(x, y, z); }
  update(dt, camera, options) { return this.director.update(dt, camera, options); }
  clear() {
    for (const source of this.effects) this.releaseEffect(source);
    this.director.clear();
  }
  getDiagnostics() { return this.director.getDiagnostics(); }

  dispose({ disposeGpu = true } = {}) {
    this.clear();
    unbindNocturneScene(this.scene, this);
    this.director.dispose({ disposeGpu });
    for (const light of this.lights) {
      light.removeFromParent();
      if (disposeGpu) light.dispose?.();
    }
    this.lights.length = 0;
    this.scene = null;
  }
}

// Lab presenters use child groups as their scene. Share the parent mount across groups.
const labMounts = new WeakMap();
export function mountLabLights(scene, root) {
  let mount = labMounts.get(scene);
  if (!mount) {
    const existing = nocturneForScene(scene);
    const owner = existing || new DynamicLightPool(scene);
    mount = { owner, owned: !existing, users: 0 };
    labMounts.set(scene, mount);
    if (!existing) bindNocturneScene(scene, owner);
  }
  mount.users++;
  bindNocturneScene(root, mount.owner);
  return () => {
    unbindNocturneScene(root, mount.owner);
    if (--mount.users === 0) {
      if (mount.owned) mount.owner.dispose();
      labMounts.delete(scene);
    }
  };
}
