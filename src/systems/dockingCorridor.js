// Docking corridor system (PQ-008 / SF-08 → F18).
//
// Truthful exterior docking for stations that declare a collisionProxyManifest with a `docking`
// block (today: Helios trade hub). The manifest owns the geometry; this system owns the runtime:
//
//   1. Classifies the player against the corridor/capture volumes each tick (pure math from the
//      manifest module — speed/heading gates, berth proximity).
//   2. Inside the capture volume, applies a BOUNDED PD capture assist toward the berth through the
//      physics-command membrane (queuePhysicsImpulse). Never a teleport, never a direct velocity
//      write, never control seizure: the assist is an additive, clamped impulse that fades as the
//      pilot's own input grows (player input always blends), and it is exactly zero at the berth.
//   3. Publishes a readout (state.dockingCorridor) for HUD/debug consumers, plus the sim-side
//      proxy geometry on state.physicsRuntime.collisionProxies — the debug-overlay data seam.
//      Renderer-lease paths are untouched (STEP 7 forbidden list); a render-side overlay consumes
//      this surface in the integration step.
//
// Determinism: no rng, no wall time. Golden-safety: this system is NOT in the sf-sim curated
// harness list, so the 47a golden never executes it; stations without a manifest are skipped and
// legacy radius docking is untouched (physics.updateDockRange owns the dock:range gate).

import {
  berthFitsHull,
  computeCaptureAssist,
  corridorStateFor,
  effectiveCorridorBearingDeg,
  proxyWorldPrimitives,
  resolveBerthWorld,
  resolveCollisionProxyManifest,
} from '../data/collisionProxyManifests.js';
import { dockApproachFor } from '../core/dockRange.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';

// SIM-WASTE-1: a per-cache rebuild counter with the reason (dev builds only). The Adventure
// capture's "geometry cache rebuilt ~144x per 30 s" had no named owner; if the docking proxy
// cache is the source, this names which station input moved and how often.

export const DOCKING_CORRIDOR_SCHEMA_VERSION = 1;

// Far latch skips the station corridor walk + publish.
/** Rescan while latched (0.5 s @ 60 Hz) so a creeping approach still wakes. */
const DOCKING_CORRIDOR_FAR_RESCAN_TICKS = 30;
/** Wake when the player moves this far from the armed pose (WU²). */
const DOCKING_CORRIDOR_FAR_WAKE_MOVE2 = 100 * 100;
/**
 * Far arm radius = max(floor, mouthRadius * scale * mult). Beyond this the corridor
 * readout is approach-only noise — latch skips the station walk + proxy publish.
 * Mouth*4 keeps a comfortable approach band before the latch drops.
 */
const DOCKING_CORRIDOR_FAR_MOUTH_MULT = 4;
const DOCKING_CORRIDOR_FAR_FLOOR_WU = 600;

function publishDockingCorridorQuiet(state, latched) {
  const world = state && state.world;
  if (!world) return;
  const rt = world.dockingCorridorRuntime || (world.dockingCorridorRuntime = {});
  rt.quietLatched = !!latched;
}

export const dockingCorridor = {
  name: 'dockingCorridor',

  init(ctx) {
    this.bus = ctx && ctx.bus || null;
    this._state = ctx && ctx.state || null;
    // Cache static proxy geometry per station object. Entity ids can be reused after a load.
    // only recomputes when the station record actually changes (sector entry), never per frame.
    this._proxyGeometryCache = new Map();
    this._proxyCacheDiag = (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) ? {
      rebuilds: 0, reasons: Object.create(null), windowStartTick: -1, windowRebuilds: 0,
    } : null;
    this._farQuiet = null;
    for (const unsub of this._farQuietUnsubs || []) {
      try { unsub(); } catch (_) { /* ignore */ }
    }
    this._farQuietUnsubs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      const clear = () => {
        this._farQuiet = null;
        if (this._state) this._state.dockingPresentation = null;
      };
      this._farQuietUnsubs = [
        this.bus.on('sector:exit', clear),
        this.bus.on('sector:enter', clear),
        this.bus.on('game:new', clear),
        this.bus.on('save:loaded', clear),
      ];
    }
  },

  destroy() {
    if (this._state) this._state.dockingPresentation = null;
    this._state = null;
    if (this._proxyGeometryCache) this._proxyGeometryCache.clear();
    this._farQuiet = null;
    for (const unsub of this._farQuietUnsubs || []) {
      try { unsub(); } catch (_) { /* ignore */ }
    }
    this._farQuietUnsubs = [];
  },

  _manifestFor(station) {
    // The resolver already caches against the entity's current model/physics identity.
    // A second id-only cache hid replacement entities and authored proxy revisions.
    return resolveCollisionProxyManifest(station);
  },

  update(dt, state) {
    if (!state || !state.entities) return;
    this._state = state;
    const player = state.playerId != null ? state.entities.get(state.playerId) : null;
    if (!player || !player.alive || state.mode !== 'flight'
      || (player.flags && player.flags.docked) || (state.ui && state.ui.docked === true)) {
      this._farQuiet = null;
      publishDockingCorridorQuiet(state, false);
      this._publish(state, null, null, null);
      return;
    }

    const tick = state.tick | 0;
    const membership = state.entityIndex && Number.isFinite(state.entityIndex.version)
      ? state.entityIndex.version
      : -1;
    const quiet = this._farQuiet;
    if (quiet
      && quiet.membership === membership
      && ((tick - (quiet.armedTick | 0)) < DOCKING_CORRIDOR_FAR_RESCAN_TICKS)) {
      const px = finite(player.pos && player.pos.x);
      const pz = finite(player.pos && player.pos.z);
      const mdx = px - quiet.x;
      const mdz = pz - quiet.z;
      if (mdx * mdx + mdz * mdz <= quiet.wakeMove2) {
        publishDockingCorridorQuiet(state, true);
        return;
      }
    }

    // Nearest manifest station wins — only one corridor can reasonably engage at a time.
    // One station walk serves both the capture classification below and the proxy
    // diagnostics publish in this same synchronous update; the next update walks
    // again, so a changed station/berth is always re-read.
    const stations = (state.entityIndex && (state.entityIndex.dockStations || state.entityIndex.stations)) || state.entityList || [];
    const stationRows = [];
    let best = null;
    let farArmR = DOCKING_CORRIDOR_FAR_FLOOR_WU;
    for (const station of stations) {
      if (!station || !station.alive || station.type !== 'station') continue;
      const manifest = this._manifestFor(station);
      if (!manifest) continue;
      stationRows.push({ station, manifest });
      if (!manifest.docking) continue;
      const corridor = corridorStateFor(manifest, station, player.pos, player.vel);
      if (!corridor) continue;
      if (!best || corridor.distCenter < best.corridor.distCenter) {
        best = { station, manifest, corridor };
        const scale = corridorScale(manifest, station);
        const mouth = (manifest.docking.corridor.mouthRadius || 1) * scale;
        farArmR = Math.max(DOCKING_CORRIDOR_FAR_FLOOR_WU, mouth * DOCKING_CORRIDOR_FAR_MOUTH_MULT);
      }
    }

    // Pilot input magnitude for the assist blend. Read-only over the sim input contract.
    const input = state.input || {};
    const inputMag = Math.max(
      Math.abs(finite(input.moveX)),
      Math.abs(finite(input.moveZ)),
      Math.abs(finite(input.turnIntent)),
      input.brake ? 1 : 0,
    );

    // Bounded PD capture assist through the physics-command membrane. computeCaptureAssist owns
    // the engagement gates (inside the capture volume, speed gate, heading gate) and covers BOTH
    // the capture and berthed phases — gating on phase === 'capture' here would cut the assist
    // exactly when the ship gets close and let it coast into the core deck. The impulse is
    // additive on the membrane: the pilot's own thrust command is never overwritten, only
    // supplemented.
    let assistApplied = null;
    // SF-130: the assist targets the deck berth. A hull too deep for the pocket moors at the
    // corridor-axis standoff instead; pulling it toward a berth its envelope cannot clear
    // would grind it against the station's own proxy, so the tug is withheld entirely.
    // HARMONY-FIX 6 (R23): one assist at the berth. While the nav autopilot is flying the approach
    // the corridor's capture tug defers - two hands on the same hull in one tick is the clash.
    const autopilotFlying = !!(state.nav && state.nav.autopilot && state.nav.autopilot.active === true);
    if (best && dt > 0 && !autopilotFlying && berthFitsHull(best.manifest, best.station, player)) {
      const assist = computeCaptureAssist(best.manifest, best.station, player.pos, player.vel, inputMag);
      if (assist && (assist.x !== 0 || assist.z !== 0)) {
        const mass = positive(player.physicsBody && player.physicsBody.mass, positive(player.mass, 1));
        queuePhysicsImpulse(player, { x: assist.x * mass * dt, y: 0, z: assist.z * mass * dt });
        assistApplied = { ax: assist.x, az: assist.z };
      }
    }

    // The dock gate's own approach, at the same anchor the prompt measures: the onboarding
    // correction and the guide can never point at a different berth or speed than acceptance.
    const dockFact = best ? dockApproachFor(best.manifest, best.station, player, this._corridorDock ||= {}) : null;
    this._publish(state, best, assistApplied, dockFact, stationRows);

    // Quiet far latch: after a probe shows the nearest docking station is beyond the
    // approach band, skip the station walk + proxy publish until the player moves,
    // membership bumps, or the 0.5 s rescan fires. Approach/capture/berthed never latch.
    const far = !best || best.corridor.distCenter > farArmR;
    if (far) {
      this._farQuiet = {
        armedTick: tick,
        membership,
        x: finite(player.pos && player.pos.x),
        z: finite(player.pos && player.pos.z),
        wakeMove2: DOCKING_CORRIDOR_FAR_WAKE_MOVE2,
        farArmR,
      };
      publishDockingCorridorQuiet(state, true);
    } else {
      this._farQuiet = null;
      publishDockingCorridorQuiet(state, false);
    }
  },

  _publish(state, best, assistApplied, dockFact, stationRows = null) {
    const corridor = best && best.corridor;
    // Retained readout: consumers read fields synchronously; every field is rewritten each tick.
    const berth = this._corridorBerth || (this._corridorBerth = { x: 0, z: 0 });
    const out = this._corridorReadout || (this._corridorReadout = {
      schemaVersion: DOCKING_CORRIDOR_SCHEMA_VERSION,
      stationId: null, proxyId: null, phase: 'none', distToBerth: null, distCenter: null,
      speed: null, speed01: null, headingOk: null, inCorridor: false, inCapture: false,
      berthed: false, berth: null, assist: null, dock: null,
    });
    out.stationId = best ? best.station.data && best.station.data.stationId || null : null;
    out.proxyId = best ? best.manifest.id : null;
    out.phase = corridor ? corridor.phase : 'none';
    out.distToBerth = corridor ? corridor.distToBerth : null;
    out.distCenter = corridor ? corridor.distCenter : null;
    out.speed = corridor ? corridor.speed : null;
    // The picture's speed read is normalized here, where the authored gates live: 1.0 is the
    // capture gate (the lane's own "you are flying it hot" reference), so the cradle never
    // re-derives a gate number that a manifest edit would silently outdate.
    out.speed01 = corridor
      ? clamp01(corridor.speed / positive(
        best && best.manifest && best.manifest.docking && best.manifest.docking.capture
          ? best.manifest.docking.capture.speedGate : 0, 26))
      : null;
    out.headingOk = corridor ? corridor.headingOk : null;
    out.inCorridor = corridor ? corridor.inCorridor : false;
    out.inCapture = corridor ? corridor.inCapture : false;
    out.berthed = corridor ? corridor.berthed : false;
    // berth stays null outside a corridor — dockingCradle reads `!!readout.berth` as engagement.
    if (corridor) {
      berth.x = corridor.berth.x;
      berth.z = corridor.berth.z;
      out.berth = berth;
    } else {
      out.berth = null;
    }
    out.assist = assistApplied;
    out.dock = dockFact;
    state.dockingCorridor = out;
    this._publishProxyDiagnostics(state, stationRows);
  },

  // Sim-side debug publication: proxy primitives, berth, and corridor volumes in world space on
  // the physicsRuntime diagnostics surface. The existing render-side debug overlay seam can draw
  // this without any renderer-lease edits (STEP 7: publish data, reuse the existing drawing seam).
  _publishProxyDiagnostics(state, stationRows = null) {
    const runtime = state.physicsRuntime || (state.physicsRuntime = {});
    // Callers that already walked the stations this pass hand their rows over;
    // a standalone publish (or the docked stand-down) walks here, once.
    const diagRows = stationRows || (() => {
      const stations = (state.entityIndex && (state.entityIndex.dockStations || state.entityIndex.stations)) || state.entityList || [];
      const collected = [];
      for (const station of stations) {
        if (!station || !station.alive || station.type !== 'station') continue;
        const manifest = this._manifestFor(station);
        if (!manifest) continue;
        collected.push({ station, manifest });
      }
      return collected;
    })();
    // Reuse the publish scratch and compare geometry inputs without rebuilding string keys.
    const out = this._proxyDiagOut || (this._proxyDiagOut = []);
    out.length = 0;
    const seen = this._proxyDiagSeen || (this._proxyDiagSeen = new Set());
    seen.clear();
    for (const { station, manifest } of diagRows) {
      const data = station.data || {};
      const px = finite(station.pos && station.pos.x);
      const pz = finite(station.pos && station.pos.z);
      const rot = finite(station.rot);
      const bearing = data.corridorBearingDeg;
      const scale = corridorScale(manifest, station);
      let entry = this._proxyGeometryCache.get(station);
      if (!entry || entry.manifest !== manifest || entry.px !== px || entry.pz !== pz
        || entry.rot !== rot || entry.bearing !== bearing || entry.scale !== scale
        || entry.stationId !== data.stationId || entry.generation !== station.occupantGeneration) {
        if (entry && this._proxyCacheDiag) {
          const diag = this._proxyCacheDiag;
          diag.rebuilds++;
          const tick = state.tick | 0;
          if (diag.windowStartTick < 0) { diag.windowStartTick = tick; diag.windowRebuilds = 0; }
          diag.windowRebuilds++;
          if (tick - diag.windowStartTick >= 1800) {
            diag.windowStartTick = tick;
            diag.windowRebuilds = 0;
          }
          if (entry.manifest !== manifest) diag.reasons.manifest = (diag.reasons.manifest | 0) + 1;
          if (entry.px !== px || entry.pz !== pz) diag.reasons.pose = (diag.reasons.pose | 0) + 1;
          if (entry.rot !== rot) diag.reasons.rot = (diag.reasons.rot | 0) + 1;
          if (entry.bearing !== bearing) diag.reasons.bearing = (diag.reasons.bearing | 0) + 1;
          if (entry.scale !== scale) diag.reasons.scale = (diag.reasons.scale | 0) + 1;
          if (entry.stationId !== data.stationId) diag.reasons.stationId = (diag.reasons.stationId | 0) + 1;
          if (entry.generation !== station.occupantGeneration) diag.reasons.generation = (diag.reasons.generation | 0) + 1;
        }
        entry = {
          manifest, px, pz, rot, bearing, scale, stationId: data.stationId, generation: station.occupantGeneration,
          frozen: Object.freeze({
            entityId: station.id,
            generation: station.occupantGeneration ?? null,
            stationId: data.stationId || null,
            proxyId: manifest.id,
            flags: manifest.flags,
            pos: { x: px, z: pz },
            rot,
            corridorBearingDeg: manifest.docking ? effectiveCorridorBearingDeg(manifest, station) : null,
            berth: manifest.docking ? resolveBerthWorld(station, manifest) : null,
            corridor: manifest.docking ? Object.freeze({
              mouthRadius: manifest.docking.corridor.mouthRadius * scale,
              halfWidthDeg: manifest.docking.corridor.halfWidthDeg,
              speedGate: manifest.docking.corridor.speedGate,
              headingGateDeg: manifest.docking.corridor.headingGateDeg,
              captureOuterRadius: manifest.docking.capture.outerRadius * scale,
              captureHalfWidth: manifest.docking.capture.halfWidth * scale,
              captureSpeedGate: manifest.docking.capture.speedGate,
            }) : null,
            primitives: Object.freeze(proxyWorldPrimitives(station, manifest)),
          }),
        };
        this._proxyGeometryCache.set(station, entry);
      }
      seen.add(station);
      out.push(entry.frozen);
    }
    for (const id of this._proxyGeometryCache.keys()) {
      if (!seen.has(id)) this._proxyGeometryCache.delete(id);
    }
    runtime.collisionProxies = out;
    if (this._proxyCacheDiag) {
      const diag = this._proxyCacheDiag;
      runtime.dockingProxyCache = {
        rebuilds: diag.rebuilds,
        windowRebuilds: diag.windowRebuilds,
        reasons: { ...diag.reasons },
        size: this._proxyGeometryCache.size,
      };
    }
    // Presentation receives only nearby docking geometry, never collision primitives.
    // Each entry is tied to the current station object and regenerated with its proxy.
    const player = state.playerId != null && state.entities?.get?.(state.playerId);
    const rows = this._dockingPresentationRows || (this._dockingPresentationRows = []);
    rows.length = 0;
    const projections = this._dockingPresentationCache || (this._dockingPresentationCache = new WeakMap());
    if (player?.alive && state.mode === 'flight' && !player.flags?.docked && !state.ui?.docked
      && Number.isFinite(player.pos?.x) && Number.isFinite(player.pos?.z)) {
      for (const row of out) {
        if (!row.stationId || !row.berth || !row.corridor) continue;
        const dx = row.pos.x - player.pos.x, dz = row.pos.z - player.pos.z;
        if (dx * dx + dz * dz > 1400 * 1400) continue;
        let projected = projections.get(row);
        if (!projected) {
          projected = { entityId: row.entityId, generation: row.generation, stationId: row.stationId, proxyId: row.proxyId,
            pos: row.pos, rot: row.rot, corridorBearingDeg: row.corridorBearingDeg,
            berth: row.berth, corridor: { mouthRadius: row.corridor.mouthRadius,
              captureOuterRadius: row.corridor.captureOuterRadius,
              captureHalfWidth: row.corridor.captureHalfWidth } };
          projections.set(row, projected);
        }
        if (rows.length < 4) rows.push(projected);
        else if (row.stationId === state.dockingCorridor?.stationId) rows[3] = projected;
      }
    }
    const readout = state.dockingCorridor;
    const view = this._dockingPresentation || (this._dockingPresentation = { sectorId: null, rows, readout: null });
    const publicReadout = this._dockingPublicReadout || (this._dockingPublicReadout = {});
    view.sectorId = state.world?.currentSectorId ?? null;
    view.rows = rows;
    if (readout) {
      publicReadout.stationId = readout.stationId;
      publicReadout.proxyId = readout.proxyId;
      publicReadout.phase = readout.phase;
      publicReadout.berth = readout.berth;
      // POLISH-2: the cradle's approach preview fades in with the berth in range, so the mirrored
      // readout carries the distance the sim already classified (it was sim-only before).
      publicReadout.distToBerth = readout.distToBerth;
      // SHIFT-23: distance from the station centre the sim classified, so the approach
      // beacons can break their guide pattern at the actual berth mouth (mouthRadius).
      publicReadout.distCenter = readout.distCenter;
      // The cradle's own-motion read consumes the same gates truth the sim classified with:
      // lane membership + speed + heading, normalized against the capture gate (speed01).
      publicReadout.speed = readout.speed;
      publicReadout.speed01 = readout.speed01;
      publicReadout.headingOk = readout.headingOk;
      publicReadout.inCorridor = readout.inCorridor;
      publicReadout.inCapture = readout.inCapture;
      view.readout = publicReadout;
    } else view.readout = null;
    state.dockingPresentation = view;
  },
};

function corridorScale(manifest, station) {
  const data = station && station.data || {};
  const reference = manifest.referenceRadius === 'dockRadius' ? data.dockRadius : null;
  return positive(reference, positive(station && station.radius, 1));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp01(value) {
  return Number.isFinite(value) ? (value < 0 ? 0 : value > 1 ? 1 : value) : 0;
}

export default dockingCorridor;
