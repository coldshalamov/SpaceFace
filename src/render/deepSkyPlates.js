// Regional far-sky plates: the registry, and the bounded residency that loads them.
//
// A plate is one authored painted sky for one region, baked offline by
// tools/art/bake_deep_sky_plates.mjs. The runtime contract has three parts, and all three exist
// because a plate is a big resource that the whole frame samples:
//
//  1. BOUNDED RESIDENCY. At most one active plate plus one incoming. The background used to load
//     the Helios plate unconditionally in its constructor and keep it resident in every sector,
//     including the four that never sample it. Now a region's plate is requested when that region
//     is entered and the previous one is released as soon as the new one is live.
//
//  2. GATED UPLOAD. Decoding an image is the browser's problem, but the GPU upload happens on
//     whichever frame first draws with the texture bound - which can be a frame in the middle of a
//     fight. Instead the upload is performed explicitly through renderer.initTexture(), on a frame
//     that has time for it, using the same shouldStartHeavyAdmissionEventually predicate as the
//     other heavy admissions in this renderer. A run of late frames cannot park it forever.
//
//  3. NO VISIBLE PLATE BEFORE ITS UPLOAD. The sky's blend strength stays at zero until the upload
//     has actually happened, so the plate fades in from an already-resident texture instead of
//     appearing on the frame that stalls.
//
// The registry below is checked against assets/background/deep-sky/manifest.json by
// test/deep-sky-plate-pipeline.test.mjs, so a re-bake that changes a plate cannot silently
// disagree with the sizes the runtime budgets from.
import { shouldStartHeavyAdmissionEventually } from './admissionSliceBudget.js';
import { forcedFrameSpend, FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from './decodeTasks.js';
import { acquireSharedKtx2Loader, releaseSharedKtx2Loader } from './assetLoader.js';
import { dedupError } from '../core/warnDedup.js';
import { wallNowMs as now } from '../core/wallNow.js';
import { HELIOS_ORBIT } from './deepFieldDesign.js';
import { siteUrl } from '../core/runtimeAssetUrl.js';

/**
 * Root-relative URLs survive esbuild chunk relocation and use the same browser/Electron route,
 * matching paintedPlanets.js. `residentBytes` is RGBA8 including the full mip tail.
 */
export const DEEP_SKY_PLATES = Object.freeze({
  'core-lantern-shelf': Object.freeze({
    id: 'core-lantern-shelf',
    url: siteUrl('/assets/background/deep-sky/core-lantern-shelf.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  'belt-ochre-shoal': Object.freeze({
    id: 'belt-ochre-shoal',
    url: siteUrl('/assets/background/deep-sky/belt-ochre-shoal.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  'anomaly-cold-halo': Object.freeze({
    id: 'anomaly-cold-halo',
    url: siteUrl('/assets/background/deep-sky/anomaly-cold-halo.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  // Four bearings and the berth window stay within the 2K plate budget.
  'sky-helios-sunward-limb': Object.freeze({
    id: 'sky-helios-sunward-limb',
    url: siteUrl('/assets/background/deep-sky/sky-helios-sundered-orbit.png'),
    width: HELIOS_ORBIT.width,
    height: HELIOS_ORBIT.height,
    residentBytes: 11128488,
  }),
  'sky-sedna-vigil': Object.freeze({
    id: 'sky-sedna-vigil',
    url: siteUrl('/assets/background/deep-sky/sky-sedna-vigil.png'),
    width: 1672,
    height: 941,
    residentBytes: 8387888,
  }),
  // A strip mine at the edge of the dust lane, clear of the central aiming line.
  'sky-ceres-graveyard': Object.freeze({
    id: 'sky-ceres-graveyard',
    url: siteUrl('/assets/background/deep-sky/sky-ceres-graveyard.png'),
    width: 1672,
    height: 941,
    residentBytes: 8387888,
  }),
  // §22.5 C6 sector skies — five baked backdrops from vm-drop/sector-skies (set manifest:
  // assets/background/deep-sky/sector-skies/manifest.json). These are the region's BASE sky
  // image (profile background.sky), not paintedSky accent plates: they answer the darker
  // action-over-sky luminance budget (~0.013-0.017 mean), which is why they are not entries in
  // the accent-plate bake manifest above. `sky-galactic-spur` is the single galaxy-allowed
  // image and only the tethys profile binds it.
  'sky-core-trade-constellation': Object.freeze({
    id: 'sky-core-trade-constellation',
    url: siteUrl('/assets/background/deep-sky/sector-skies/sky_core_trade_constellation.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  'sky-belt-broken-dust-lane': Object.freeze({
    id: 'sky-belt-broken-dust-lane',
    url: siteUrl('/assets/background/deep-sky/sector-skies/sky_belt_broken_dust_lane.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  'sky-fringe-tidal-filament': Object.freeze({
    id: 'sky-fringe-tidal-filament',
    url: siteUrl('/assets/background/deep-sky/sector-skies/sky_fringe_tidal_filament.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  'sky-anomaly-electromagnetic-scar': Object.freeze({
    id: 'sky-anomaly-electromagnetic-scar',
    url: siteUrl('/assets/background/deep-sky/sector-skies/sky_anomaly_electromagnetic_scar.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  'sky-galactic-spur': Object.freeze({
    id: 'sky-galactic-spur',
    url: siteUrl('/assets/background/deep-sky/sector-skies/sky_galactic_spur.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  // The ice shelf is baked alongside the accent plates in bake_deep_sky_plates.mjs.
  'sky-fringe-pale-ice-shelf': Object.freeze({
    id: 'sky-fringe-pale-ice-shelf',
    url: siteUrl('/assets/background/deep-sky/sky-fringe-pale-ice-shelf.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
  // The abandoned exoskeleton in the Roaming Burn. The painting is the
  // master, as in Helios and Sedna. Keep the original aspect and mip chain.
  'sky-ashfall-burn-front': Object.freeze({
    id: 'sky-ashfall-burn-front',
    url: siteUrl('/assets/background/deep-sky/sky-ashfall-burn-front.png'),
    width: 1774,
    height: 887,
    residentBytes: 8386712,
  }),
  // The Cryo Graveyard's own base (master art/masters/cryo): split ice sheets breaking in from the
  // upper right over open dark, fading to RGB 5,8,14 across the outer 8.5% so the clamp is
  // invisible. Bound by look.js arenaLookProfile for the cryo_drift room, not by a sector profile.
  'sky-cryo-ice-shelf': Object.freeze({
    id: 'sky-cryo-ice-shelf',
    url: siteUrl('/assets/background/deep-sky/sky-cryo-ice-shelf-x3.png'),
    width: 2048,
    height: 1024,
    residentBytes: 11184812,
  }),
});

/** One active plate plus one incoming during a region transition. Nothing else may be held. */
export const DEEP_SKY_MAX_RESIDENT = 2;

export function deepSkyPlate(id) {
  return (typeof id === 'string' && DEEP_SKY_PLATES[id]) || null;
}

/**
 * Worst-case residency one channel can reach: the two largest plates, which is what a transition
 * between the two biggest regions costs for the moment both are held. The runtime owns two
 * channels (accent + sector base), so total peak is twice this.
 */
export function deepSkyPeakResidentBytes() {
  const sizes = Object.values(DEEP_SKY_PLATES).map((p) => p.residentBytes).sort((a, b) => b - a);
  return (sizes[0] || 0) + (sizes[1] || 0);
}

/**
 * Bounded, upload-gated residency for the regional sky plates.
 *
 * Deliberately not a general texture cache: it holds two entries by construction, so there is no
 * eviction policy to get wrong and no way for a long session through many regions to accumulate
 * sky memory. It owns no scene objects and writes no simulation state.
 */
export class DeepSkyPlateResidency {
  /**
   * @param {object} options
   * @param {{load:Function}} options.loader  a THREE.TextureLoader (or anything with .load)
   * @param {object} [options.renderer]       WebGLRenderer, for initTexture
   * @param {object} [options.state]          game state, read for render.lastPresentDtMs
   * @param {Function} [options.configure]    called with each freshly created texture
   */
  constructor({ loader, renderer = null, state = null, configure = null } = {}) {
    this.loader = loader || null;
    this.renderer = renderer;
    this.state = state;
    this.configure = configure;
    this.activeId = null;
    this.activeTexture = null;
    this.pendingId = null;
    this._loadSerial = 0;
    this.pendingTexture = null;
    this.pendingDecoded = false;
    this.pendingUploaded = false;
    this.uploaded = false;
    this.failedIds = new Set();
    this.lateSkips = 0;
    this.uploads = 0;
    this.uploadMs = 0;
    this.lastUploadMs = 0;
    this.disposed = false;
    // Every plate def ships a sibling `url.ktx2` (UASTC + baked mips, produced by
    // scripts/encode-world-ktx2.mjs). Transcoding on the shared pool moves the whole image
    // decode off the main thread and cuts the upload to a fraction of the RGBA payload.
    // The acquire starts now so the first request usually finds it settled; `undefined`
    // means "still coming up" and that single request takes the raster path it always did.
    this._ktx2 = renderer ? undefined : null;
    if (renderer) acquireSharedKtx2Loader(renderer).then((loader) => {
      if (this.disposed && loader) releaseSharedKtx2Loader(loader);
      else if (!this.disposed) this._ktx2 = loader;
    });
  }

  /** True while a plate is loading or waiting for its upload slot. */
  get transitioning() { return this.pendingId !== null; }

  /** The id whose pixels are actually on the GPU right now, or null. */
  get readyId() { return this.uploaded ? this.activeId : null; }

  /** Textures this object is holding. The invariant the test pins. */
  get residentCount() { return (this.activeTexture ? 1 : 0) + (this.pendingTexture ? 1 : 0); }

  get residentBytes() {
    let bytes = 0;
    if (this.activeTexture) bytes += deepSkyPlate(this.activeId)?.residentBytes || 0;
    if (this.pendingTexture) bytes += deepSkyPlate(this.pendingId)?.residentBytes || 0;
    return bytes;
  }

  // Both textures are owned by this residency object and may be detached from the visible
  // background during a transition. Expose the exact identities so context-loss cleanup can
  // remove stale Three.js listeners without walking unrelated loader state.
  contextLossResources() {
    return [this.activeTexture, this.pendingTexture].filter(Boolean);
  }

  /**
   * Ask for a region's plate. Returns true when this changed what the residency is working toward.
   * A null/unknown id releases everything: a region with no plate pays nothing for the feature.
   */
  request(id) {
    if (this.disposed) return false;
    const plate = deepSkyPlate(id);
    const wanted = plate && !this.failedIds.has(plate.id) ? plate.id : null;
    if (wanted === this.activeId && !this.pendingId) return false;
    // `this.pendingId` is null when nothing is in flight, so a bare equality test would treat
    // "release everything" as "already fetching that" and quietly keep the old plate resident.
    if (wanted !== null && wanted === this.pendingId) return false;
    // A transition that turns around mid-flight drops the plate it was fetching, not the live one.
    this._releasePending();
    if (wanted === this.activeId) return false;
    if (!wanted) {
      this._releaseActive();
      return true;
    }
    if (!this.loader) return false;
    this.pendingId = wanted;
    this.pendingDecoded = false;
    const plateDef = DEEP_SKY_PLATES[wanted];
    this._loadPlate(plateDef, wanted);
    return true;
  }

  _loadPlate(plateDef, wanted) {
    // A sector can be requested again while its cancelled decode is still in flight.
    const serial = ++this._loadSerial;
    const current = () => !this.disposed && this.pendingId === wanted && this._loadSerial === serial;
    const useRaster = () => {
      if (!current()) return;
      this.pendingTexture = this.loader.load(
        plateDef.url,
        () => { if (current()) this.pendingDecoded = true; },
        undefined,
        (error) => {
          if (!current()) return;
          // A missing plate is a quiet region, never a broken frame.
          dedupError('deep-sky-plate.load', `[background] deep-sky plate failed to load: ${wanted}`, error);
          this.failedIds.add(wanted);
          this._releasePending();
        },
      );
      if (this.pendingTexture && this.configure) this.configure(this.pendingTexture, plateDef);
    };
    const ktx2 = this._ktx2;
    if (!ktx2) { useRaster(); return; }
    try {
      ktx2.load(
        `${plateDef.url}.ktx2`,
        (texture) => {
          if (!current()) {
            // Three can coalesce requests for the same buffer into one texture.
            if (texture !== this.pendingTexture && texture !== this.activeTexture) texture?.dispose?.();
            return;
          }
          this.pendingTexture = texture;
          if (this.configure) this.configure(texture, plateDef);
          this.pendingDecoded = true;
        },
        undefined,
        (error) => {
          if (!current()) return;
          dedupError('deep-sky-plate.ktx2', `[background] deep-sky KTX2 missed, raster fallback: ${wanted}`, error);
          useRaster();
        },
      );
    } catch {
      useRaster();
    }
  }

  /**
   * Advance the transition. Call once per rendered frame, before the sky strength is computed.
   * Performs at most one GPU upload, and only on a frame that has room for it.
   * prepareOnly keeps the active plate available while a jump blends the two.
   */
  pump(options) {
    if (this.disposed || !this.pendingId || !this.pendingDecoded) return false;
    if (this.pendingUploaded) return options?.prepareOnly ? false : this._promotePending();
    const lastPresentDtMs = this.state && this.state.render
      ? this.state.render.lastPresentDtMs : undefined;
    const gate = shouldStartHeavyAdmissionEventually(lastPresentDtMs, this.lateSkips);
    // A forced start still needs room on the forced wallet — the same consult
    // the mesh-build gates got. Forced-but-broke defers without resetting the
    // skip streak, so the next frame's consult re-earns the start at once.
    const beforeFlight = options?.beforeFlight === true && this.state?.mode === 'loading';
    const startAllowed = beforeFlight || (gate.start && forcedFrameSpend() < FORCED_FRAME_BUDGET_MS);
    if (!startAllowed) {
      if (!gate.start) this.lateSkips = gate.skippedCount;
      return false;
    }
    this.lateSkips = gate.skippedCount;
    const started = now();
    if (this.renderer && typeof this.renderer.initTexture === 'function') {
      const gl = this.renderer.getContext?.();
      if (gl?.isContextLost?.()) return false;
      try {
        this.renderer.initTexture(this.pendingTexture);
      } catch {
        // Retain both the incoming decoded texture and the last valid active plate.
        noteForcedFrameSpend(Math.min(now() - started, FORCED_FRAME_BUDGET_MS));
        return false;
      }
      if (gl?.isContextLost?.()) return false;
    }
    this.lastUploadMs = Math.round((now() - started) * 100) / 100;
    this.uploadMs += this.lastUploadMs;
    this.uploads++;
    this.pendingUploaded = true;
    // The consult that released this upload honored the forced wallet — debit
    // the measured span so sibling forced lanes read this frame as spent.
    noteForcedFrameSpend(Math.min(now() - started, FORCED_FRAME_BUDGET_MS));
    return options?.prepareOnly === true || this._promotePending();
  }

  _promotePending() {
    this._releaseActive();
    this.activeId = this.pendingId;
    this.activeTexture = this.pendingTexture;
    this.uploaded = true;
    this.pendingId = null;
    this.pendingTexture = null;
    this.pendingDecoded = false;
    this.pendingUploaded = false;
    return true;
  }

  stats() {
    return {
      activePlate: this.activeId,
      incomingPlate: this.pendingId,
      residentPlates: this.residentCount,
      residentMB: Math.round((this.residentBytes / 1048576) * 10) / 10,
      uploads: this.uploads,
      lastUploadMs: this.lastUploadMs,
      totalUploadMs: Math.round(this.uploadMs * 100) / 100,
      lateFrameSkips: this.lateSkips,
    };
  }

  _releasePending() {
    if (this.pendingTexture) this.pendingTexture.dispose();
    this.pendingTexture = null;
    this.pendingId = null;
    this.pendingDecoded = false;
    this.pendingUploaded = false;
  }

  _releaseActive() {
    if (this.activeTexture) this.activeTexture.dispose();
    this.activeTexture = null;
    this.activeId = null;
    this.uploaded = false;
  }

  dispose() {
    this.disposed = true;
    this._releasePending();
    this._releaseActive();
    if (this._ktx2) releaseSharedKtx2Loader(this._ktx2);
    this._ktx2 = null;
  }
}
