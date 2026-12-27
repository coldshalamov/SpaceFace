// One owner for source admission, fixed direct lights, local indirect fields, atmosphere and
// constrained exposure. Game entities and their data are read-only inputs to this adapter.
import { Color, SpotLight, Vector2, Vector3 } from 'three';
import { NocturneShadowBudget } from './shadows.js';
import { NocturneRegistry } from './registry.js';
import { DynamicLightPool } from '../dynamicLightPool.js';
import { NocturneContent } from './content.js';
import { NocturneHeadlightSources } from './headlightSources.js';
import { bowLantern, poseBowLantern } from './bowLantern.js';
import { SuspendedFragments } from './suspendedFragments.js';
import { createNocturneAtmosphere } from './atmosphere.js';
import { NOCTURNE_GPU_POINTS, bindNocturneScene, createLogicalLight, unbindNocturneScene } from './bridge.js';
import { noteShadowCensusLightMutation } from '../shadowAdmission.js';

export { NOCTURNE_GPU_POINTS };
export const NOCTURNE_QUALITY = Object.freeze({
  integrated: Object.freeze({ shadowResolution: 256, shadowHz: 10 }),
  balanced: Object.freeze({ shadowResolution: 512, shadowHz: 15 }),
  high: Object.freeze({ shadowResolution: 1024, shadowHz: 20 }),
});
const EMPTY = Object.freeze({});
const BOUNDARY_EVENTS = ['save:restoring', 'game:new', 'game:exitToMenu', 'sector:exit'];

export function resolveNocturneQuality(video = EMPTY, gpu = EMPTY) {
  const requested = video.nocturneQuality;
  if (NOCTURNE_QUALITY[requested]) return requested;
  if (video.qualityPreset === 'integrated' || video.qualityPreset === 'igpu60' || video.qualityPreset === 'low'
    || gpu.tier === 'integrated' || gpu.tier === 'software') return 'integrated';
  return video.qualityPreset === 'max' || video.qualityPreset === 'high' ? 'high' : 'balanced';
}

export class NocturneRuntime {
  constructor({ scene, renderer, state, gpu = EMPTY, bus = null }) {
    this.scene = scene; this.renderer = renderer; this.state = state; this.gpu = gpu;
    this.registry = new NocturneRegistry({ capacity: 512 });
    this.quality = resolveNocturneQuality(state?.settings?.video, gpu);
    const budget = NOCTURNE_QUALITY[this.quality];
    // The pool owns the transient local lights: a constant DYNAMIC_LIGHT_POOL_SIZE points.
    this.lightPool = new DynamicLightPool(scene, { registry: this.registry, renderer,
      shadowResolution: budget.shadowResolution, shadowUpdateHz: budget.shadowHz });
    this.pointLights = this.lightPool.lights;
    this.director = this.lightPool.director;
    this.headlights = new NocturneHeadlightSources(this.registry);
    // The player's bow lamp is the one constant cone. It is mounted before warm-up, never hidden,
    // and switched by intensity alone; NPC lamps and flashes remain logical requests to the point pool.
    const lampLook = this.headlights.look;
    this.playerHeadlight = new SpotLight(lampLook.colorHex, 0, lampLook.range, lampLook.angle, lampLook.penumbra, lampLook.decay);
    this.playerHeadlight.name = 'SF_PlayerHeadlight';
    this.playerHeadlight.visible = true;
    this.playerHeadlight.castShadow = true;
    // The light pool contains points. Its depth scheduler never sees
    // this separately mounted spot. Give the projector one paced map.
    this._projectorOptions = { enabled:false, casterEpoch:0 };
    this._projector = { kind:'spot', light:this.playerHeadlight, source:null };
    this._projectorBudget = new NocturneShadowBudget([this._projector], {
      renderer, resolution:budget.shadowResolution, movingHz:budget.shadowHz,
    });
    this.playerHeadlight.shadow.needsUpdate = false;
    this.playerHeadlight.shadow.intensity = 0;
    this.lantern = bowLantern();
    this.fragments = new SuspendedFragments();
    scene.add(this.playerHeadlight, this.playerHeadlight.target, this.lantern, this.fragments.root);
    this.shadowLight = this.playerHeadlight;
    this.shadowConfigured = true;
    this._headlightLevel = 0;
    // Pin the structural shadow sampler before any material warm-up. Settings disable work and
    // contribution, not the shader's shadow/light census.
    if (renderer?.shadowMap && this.shadowConfigured) renderer.shadowMap.enabled = true;
    this.content = new NocturneContent(this.registry);
    this.atmosphere = null;
    this.graph = null;
    this.exposure = 1;
    this.exposureBase = 1;
    this._options = { meshes: null, camera: null, playerLamp: true, npcLamps: true, reducedFlash: false };
    this._lightInputs = [this.playerHeadlight, ...this.pointLights];
    this._subscriptions = [];
    this._proxies = new Map();
    this._lastOrigin = { x: NaN, z: NaN };
    this._originScratch = { x: 0, z: 0 };
    this._focusScratch = { x: 0, z: 0 };
    // The player's headlight volume: one soft sphere in front of the bow, lit by the lamp itself.
    this._beam = { id: 'nocturne-medium:headlight-beam', center: new Vector3(), radii: new Vector3(1, 1, 1), density: 0,
      color: new Color(0xffd6a0), anisotropy: 0.5, extinction: 1, noise: 0.25, enabled: true };
    this._originGlobal = { x: 0, z: 0 };
    const video = state?.settings?.video || EMPTY;
    this.enabled = video.nocturne !== false;
    this.shadowsEnabled = this.enabled && video.nocturneShadows !== false;
    this._directorOptions = {
      enabled: this.enabled,
      shadowEnabled: this.shadowsEnabled,
      casterEpoch: 0,
      renderer,
    };
    this._diagnostics = { version: 1, enabled: this.enabled, quality: this.quality,
      backend: 'bounded-forward', composition: 'vacuum', exposure: 1,
      direct: this.director.getDiagnostics(), content: this.content.diagnostics,
      atmosphere: null, hardwareAcceptance: 'not-measured' };
    bindNocturneScene(scene, this);
    if (bus?.on) for (const event of BOUNDARY_EVENTS) {
      const callback = () => this.clear();
      const off = bus.on(event, callback);
      this._subscriptions.push(typeof off === 'function' ? off : () => bus.off?.(event, callback));
    }
    noteShadowCensusLightMutation();
  }

  createLight(id, type = 'point', options = EMPTY) {
    const existing = this._proxies.get(id);
    if (existing && existing._nocturneSource.registered) return existing;
    const proxy = createLogicalLight(this.registry, id, type, options);
    this._proxies.set(id, proxy);
    return proxy;
  }

  /** Request a transient or sustained local light from the shared pool (src/render/dynamicLightPool.js). */
  requestLight(request) { return this.lightPool.requestLight(request); }
  shiftLights(ox, oz) { this.lightPool.shiftOrigin(ox, oz); }

  attachPost(graph) {
    if (!graph?.attachAtmosphere) return false;
    this.graph = graph;
    const size = new Vector2();
    this.renderer.getDrawingBufferSize(size);
    this.atmosphere?.dispose();
    this.atmosphere = createNocturneAtmosphere(this.renderer, size.x, size.y, { quality: this.quality });
    this.atmosphere.setMedia(this.content.media);
    this.atmosphere.setLights(this._lightInputs);
    graph.attachAtmosphere(this.atmosphere);
    return true;
  }

  setExposureBase(value) { this.exposureBase = Number.isFinite(value) && value > 0 ? value : 1; }
  setEnabled(value) {
    this.enabled = value !== false;
    const video = this.state?.settings?.video || EMPTY;
    const active = this.enabled && video.nocturne !== false;
    this._directorOptions.enabled = active;
    this._directorOptions.shadowEnabled = active && video.nocturneShadows !== false;
    this.shadowsEnabled = this._directorOptions.shadowEnabled;
    this.director.invalidate();
    this._projectorBudget.invalidate();
    this.atmosphere?.setEnabled(active && video.nocturneAtmosphere !== false && video.postFx !== false);
    this.atmosphere?.invalidateHistory('lighting-toggle');
    if (!active) this.content.probes.clear();
  }

  prepare(dt, camera, membrane, meshes, playerLamp = true, keyOwnsShadows = false) {
    const video = this.state?.settings?.video || EMPTY;
    const step = Math.min(0.25, Math.max(0, Number.isFinite(dt) ? dt : 0));
    const quality = resolveNocturneQuality(video, this.gpu);
    if (quality !== this.quality) {
      this.quality = quality;
      // Keep the map allocation stable mid-flight; changing a preset adjusts cadence and the
      // volume resolution. A new renderer generation chooses the shadow texture resolution.
      this.director.shadowBudget.setMovingHz(NOCTURNE_QUALITY[quality].shadowHz);
      this._projectorBudget.setMovingHz(NOCTURNE_QUALITY[quality].shadowHz);
      this.atmosphere?.setQuality(quality);
    }
    const enabled = this.enabled && video.nocturne !== false;
    this.shadowsEnabled = !keyOwnsShadows && enabled && video.nocturneShadows !== false;
    const options = this._options;
    options.meshes = meshes; options.camera = camera; options.playerLamp = playerLamp;
    // In the Foundry (the hall that owns its key) enemy lamps would sit on the plate as round points: they face the
    // pilot, so a whole pack's pools stacked into one cream disc under the ship. Fire and shop lamps keep the seats.
    options.npcLamps = !keyOwnsShadows;
    options.reducedFlash = !!(this.state.settings?.accessibility?.flashReduce || video.flashReduce);
    camera?.updateMatrixWorld();
    this.content.probes.enabled = enabled;
    this.content.update(this.state, step, membrane, options);
    this.fragments.update(this.state, this.content, camera, membrane,
      enabled && video.nocturneAtmosphere !== false, options.reducedFlash || video.motionReduce);
    this.headlights.update(this.state, step, membrane, options);
    this._updateBeamMedium();
    if (membrane?.toLocal) {
      membrane.toLocal(this._originGlobal, this._originScratch);
      if (Number.isFinite(this._lastOrigin.x)
        && (this._lastOrigin.x !== this._originScratch.x || this._lastOrigin.z !== this._originScratch.z)) {
        this.director.invalidate(); this._projectorBudget.invalidate();
        this.atmosphere?.invalidateHistory('floating-origin');
      }
      this._lastOrigin.x = this._originScratch.x; this._lastOrigin.z = this._originScratch.z;
    }
    // The light budget favours what is near the player's hull (the action), not the high camera.
    const hero = this.state?.entities?.get?.(this.state.playerId);
    const heroRoot = hero ? meshes?.get?.(hero.id) : null;
    // The floating origin shifts XZ only. Ranking against y=0 would favour
    // a floor flash over an equally bright hit beside a climbing ship.
    const height = Number.isFinite(heroRoot?.position?.y) ? heroRoot.position.y
      : Number.isFinite(hero?.pos?.y) ? hero.pos.y : 0;
    if (heroRoot?.position) this.director.setFocus(heroRoot.position.x, height, heroRoot.position.z);
    else if (hero?.pos && membrane?.toLocal) {
      membrane.toLocal(hero.pos, this._focusScratch);
      this.director.setFocus(this._focusScratch.x, height, this._focusScratch.z);
    } else this.director.setFocus(NaN, 0, 0);
    const direct = this._directorOptions;
    direct.enabled = enabled; direct.shadowEnabled = this.shadowsEnabled;
    direct.casterEpoch = this.content.casterEpoch;
    this.director.update(step, camera, direct);
    this._updatePlayerHeadlight(step, enabled);
    this.atmosphere?.setEnabled(!keyOwnsShadows && enabled && video.nocturneAtmosphere !== false && video.postFx !== false);
    // Authored adaptation, not histogram metering: darkness never asks the camera to brighten it.
    const range = this.content.exposureRange;
    const factor = enabled ? Math.max(range[0], Math.min(range[1], this.content.exposureTarget)) : 1;
    const target = this.exposureBase * factor;
    this.exposure += (target - this.exposure) * (1 - Math.exp(-step / 2.5));
    this.graph?.setExposure(this.exposure);
    if (this.renderer) this.renderer.toneMappingExposure = this.exposure;
    const diag = this._diagnostics;
    diag.enabled = enabled; diag.quality = this.quality; diag.composition = this.content.compositionId;
    diag.exposure = this.exposure;
  }

  /** Pose the constant player cone from the logical headlight row after registry gain has ticked. */
  _updatePlayerHeadlight(step, enabled = true) {
    const light = this.playerHeadlight;
    if (!light) return;
    const playerId = this.state?.playerId;
    const row = this.headlights.rows.find((entry) => entry.entity && entry.entity.id === playerId);
    const source = row?.source || null;
    const lit = !!(enabled && source?.enabled && source.gain > 0);
    const fade = this.headlights.look.fadeSeconds > 0 ? step / this.headlights.look.fadeSeconds : 1;
    this._headlightLevel = lit ? Math.min(1, this._headlightLevel + fade) : Math.max(0, this._headlightLevel - fade);
    if (source && (lit || this._headlightLevel > 0)) {
      light.position.copy(source.position);
      light.target.position.copy(source.target);
      // No target walk here (R020): the target is a direct scene child (constructor above, added
      // beside the light) whose matrixWorld is owned by the one presented-scene walk in
      // _renderPostRoute before any draw (renderer.js updatePresentedSceneMatrices: roster
      // moving roots, lights/targets included), plus prepareNocturneShadowCamera's forced
      // light+target walk when this lamp's shadow is armed. Nothing between this copy and
      // that walk writes the target position or reads its matrixWorld for appearance.
      light.color.copy(source.color);
    }
    const eased = this._headlightLevel * this._headlightLevel * (3 - 2 * this._headlightLevel);
    light.intensity = lit || this._headlightLevel > 0
      ? Math.max(0, source?.intensity || 0) * Math.max(0, source?.gain || 0) * eased : 0;
    poseBowLantern(this.lantern, row, lit ? eased * source.gain : 0, this._options.camera);
    light.shadow.intensity = this.shadowsEnabled === true ? 1 : 0;
    this._projector.source = source;
    this._projectorOptions.enabled = this.shadowsEnabled === true;
    this._projectorOptions.casterEpoch = this.content.casterEpoch;
    this._projectorBudget.update(step, this._projectorOptions);
  }

  /** A faint warm volume ahead of the bow so the player lamp reads as light in space, not only a patch. */
  _updateBeamMedium() {
    const look = this.headlights.look.beam, row = this.headlights.rows[0], src = row?.source, beam = this._beam;
    if (!look || !(look.density > 0) || !src || !row.entity || row.entity.id !== this.state?.playerId
      || !src.enabled || !(src.gain > 0) || !(src.intensity > 0)) return;
    let dx = src.target.x - src.position.x, dz = src.target.z - src.position.z;
    const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
    const R = look.radius;
    beam.center.set(src.position.x + dx * R * look.forward, look.yCenter, src.position.z + dz * R * look.forward);
    beam.radii.set(R, look.yRadius, R);
    beam.density = look.density * Math.min(1, src.gain);
    beam.anisotropy = look.anisotropy;
    beam.color.setHex(look.colorHex);
    // Take the first of the four slots: the nearest, lit-by-me medium beats a distant composition haze.
    const media = this.content.media;
    if (media.length >= 4) media.length = 3;
    media.unshift(beam);
  }

  /** VFX runs after prepareFrame; publish its same-frame requests without advancing clocks twice. */
  flush(camera) {
    this.director.update(0, camera, this._directorOptions);
    // No slot walk here (R020): the pool's point lights are direct scene children posed by the
    // director.update above; the presented-scene walk that _renderPostRoute runs immediately
    // after flush (before every post route draws) recomposes dirty signatures and owns their
    // matrixWorld. No draw or shadow consumer reads a slot matrixWorld in between, and the
    // slot points cast no shadow.
    if (this.shadowConfigured && this.renderer?.shadowMap) {
      this.renderer.shadowMap.enabled = true;
      // The solar scheduler may just have cleared the renderer-wide
      // flag. Both the global and per-light flags must reach the draw.
      if (this.director.shadowBudget.requested
          || (this.shadowsEnabled && this.playerHeadlight.shadow.needsUpdate)) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
  }

  getDiagnostics() {
    this._diagnostics.projectorUpdates = this._projectorBudget.updates;
    this._diagnostics.atmosphere = this.atmosphere?.getDiagnostics() || null;
    return this._diagnostics;
  }
  clear() {
    this.headlights.clear(); this.content.clear(); this.director.clear();
    this.lantern.visible = false;
    this.fragments.clear();
    this._headlightLevel = this.playerHeadlight.intensity = 0;
    this._projectorBudget.invalidate();
    for (const proxy of this._proxies.values()) proxy.intensity = 0;
    this.atmosphere?.invalidateHistory('world-boundary');
    this._lastOrigin.x = NaN;
  }
  dispose({ disposeGpu = true } = {}) {
    if (this._disposed) return;
    this._disposed = true;
    for (const off of this._subscriptions) off();
    this._subscriptions.length = 0;
    this.graph?.attachAtmosphere(null);
    this.atmosphere?.dispose({ disposeGpu });
    this.atmosphere = null;
    this.content.dispose({ disposeGpu }); this.headlights.dispose();
    this._projectorBudget.dispose({ disposeGpu });
    this._projector = null;
    this.fragments.clear(disposeGpu);
    this.fragments.root.removeFromParent();
    this.lantern.removeFromParent();
    if (disposeGpu) this.lantern.geometry.dispose();
    this.lantern = null;
    if (this.playerHeadlight) {
      this.playerHeadlight.removeFromParent();
      this.playerHeadlight.target.removeFromParent();
      if (disposeGpu) this.playerHeadlight.dispose?.();
      this.playerHeadlight = null;
    }
    this.lightPool.dispose({ disposeGpu });
    this.registry.clear(); this._proxies.clear();
    unbindNocturneScene(this.scene, this);
    // The diagnostics port can outlive a renderer generation. It must not retain that world's
    // meshes, camera, scene, post graph, or disposed light objects through its old runtime.
    this._options.meshes = null; this._options.camera = null;
    this._directorOptions.renderer = null;
    this._directorOptions.enabled = false; this._directorOptions.shadowEnabled = false;
    this._lightInputs.length = 0; this.pointLights = [];
    this.shadowLight = null; this.shadowConfigured = false;
    this.enabled = false; this.shadowsEnabled = false;
    this._diagnostics.enabled = false; this._diagnostics.atmosphere = null;
    this.graph = null;
    this.scene = null; this.renderer = null; this.state = null; this.gpu = null;
  }
}
