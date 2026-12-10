// Station berth floodlights — the fixtures on the hull become real light.
//
// The assets job modelled the lamps: every berth of the Helios trade hub carries a
// floodlight mast whose lens node is named `Light_Berth_<n>_Beacon_Amber_floodlamp`
// (LOD0/LOD1 variants) and a green lane-beacon post beside it. The lane beacons stay
// signage (`dockApproachBeacons.js`); this layer makes the modelled floodlight lenses
// light the world:
//
//   one lamp, one light  each live fixture claims ONE sustained slot from the existing
//                        event-light pool through the `berthFlood` preset row in
//                        vfxColorLightDirector.js (0xffc890, peak 3.2, distance 140,
//                        priority 0.5 — below every combat/impact row, so a busy pool
//                        evicts the farthest berth light first). No new lights, no new
//                        shader variants; the lens glow itself is the model's emissive
//                        floodlamp surface, not a billboard card.
//   one deck pool        ONE soft elliptical splat under each lit mast, written into a
//                        single shared mesh (the apronFloodlights fan-quad contract:
//                        bright centre vertex, dark corners, additive). The old sodium
//                        rig cards in apronFloodlights.js are deleted for stations that
//                        carry these fixtures — the modelled mast replaces the card.
//   nearest first        at most BERTH_FLOOD_MAX_LIVE fixtures are lit, nearest the
//                        player first; the pool's own sustained-resident cap and the
//                        farthest-first eviction below keep combat cues fed.
//
// Pure decision (selection, envelope, splat buffers) plus a thin census adapter over
// station view roots, in the stationNightLights.js habit: a 1 s traverse finds the
// fixture nodes, per-frame reads are plain getWorldPosition calls on the ≤4 selected.
// Nothing here writes sim state; fixture identity comes from node names the assets
// job publishes, and a station without `Light_Berth_<n>` nodes simply has no fixtures.
import * as THREE from 'three';

import { presetFor } from './vfxColorLightDirector.js';

/** At most this many berth floods are live at once — nearest to the player first. */
export const BERTH_FLOOD_MAX_LIVE = 4;
/** Ramps in when a fixture enters the live set, out when it leaves (seconds). */
export const BERTH_FLOOD_RAMP_IN_S = 0.4;
export const BERTH_FLOOD_RAMP_OUT_S = 0.25;
/** Fixtures farther than this from the player are dark — the light would land nowhere seen. */
export const BERTH_FLOOD_RANGE_WU = 600;
/** Census cadence for finding fixture nodes on station roots (seconds, world clock). */
export const BERTH_FLOOD_CENSUS_S = 1;

/** Deck splat geometry: one fan quad per lit fixture, centre vertex bright, corners dark. */
export const BERTH_SPLAT_RADIUS_X_WU = 28;
export const BERTH_SPLAT_RADIUS_Z_WU = 18;
export const BERTH_SPLAT_Y = 0.6;
export const BERTH_SPLAT_VERTICES_PER_QUAD = 5;
export const BERTH_SPLAT_INDICES_PER_QUAD = 12;
export const BERTH_SPLAT_CAP = 16;
/** Splat tint follows the preset row's colour (0xffc890). */
export const BERTH_SPLAT_HEX = 0xffc890;

/** The authored preset row this layer lights through. */
export function berthFloodPreset() {
  return presetFor('berth', 'flood');
}

const FIXTURE_NAME = /Light_Berth_(\d+)/;

/** Berth number named by a GLB node, or 0 when the node is not a berth fixture. */
export function berthFixtureNumber(nodeName) {
  const m = FIXTURE_NAME.exec(String(nodeName || ''));
  return m ? Number.parseInt(m[1], 10) : 0;
}

/** Stable sustained-slot key for one fixture: one lamp, one slot, re-found every frame. */
export function berthFixtureKey(stationId, berth) {
  return `berth-flood:${stationId}:${berth}`;
}

/**
 * Rank one berth's candidate nodes (LOD0/LOD1 × mast parts sharing the `Light_Berth_<n>`
 * prefix): the floodlamp lens is the lamp head we light from; LOD0 beats LOD1 when the
 * scene somehow carries both. Higher wins.
 */
function fixtureNodeScore(name) {
  let score = 0;
  if (name.includes('floodlamp')) score += 4;
  if (name.includes('LOD0')) score += 2;
  return score;
}

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

/**
 * Pure selection: nearest fixtures to (cx, cz) within range, at most `maxLive`.
 * `fixtures` rows are { key, stationId, berth, x, z } in frame-local XZ. Returns a new
 * array nearest-first; ties keep input order (stable enough at fixture counts ≤ 16).
 */
export function selectBerthFixtures(fixtures, cx, cz, maxLive = BERTH_FLOOD_MAX_LIVE) {
  const out = [];
  if (!Array.isArray(fixtures) || !Number.isFinite(cx) || !Number.isFinite(cz)) return out;
  const cap = Math.max(0, Math.trunc(finite(maxLive, BERTH_FLOOD_MAX_LIVE)));
  const range2 = BERTH_FLOOD_RANGE_WU * BERTH_FLOOD_RANGE_WU;
  const scored = [];
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
    const dx = f.x - cx, dz = f.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 <= range2) scored.push({ f, d2, i });
  }
  scored.sort((a, b) => (a.d2 - b.d2) || (a.i - b.i));
  for (let i = 0; i < scored.length && i < cap; i++) out.push(scored[i].f);
  return out;
}

/** Steady-light envelope: ramp in over 0.4 s, out over 0.25 s. Pure; dt from the frame clock. */
export function berthFloodEnvelope(level, wantOn, dt) {
  const step = Math.max(0, finite(dt));
  let next = finite(level);
  if (wantOn) next += step / BERTH_FLOOD_RAMP_IN_S;
  else next -= step / BERTH_FLOOD_RAMP_OUT_S;
  return next < 0 ? 0 : next > 1 ? 1 : next;
}

/**
 * Combat eviction: an incoming cue at `incomingPriority` may take a berth slot when it
 * outranks the berth row (0.5) — combat and impact cues are 0.8 and above. Returns the
 * farthest live berth key to evict (the caller retires its slot and re-claims), or null
 * when the newcomer does not outrank berth light. `liveNearestFirst` is the selection
 * order from selectBerthFixtures, so the eviction candidate is its last entry.
 */
export function berthEvictionCandidate(liveNearestFirst, incomingPriority) {
  const preset = berthFloodPreset();
  const floor = preset ? preset.priority : 0.5;
  if (!Number.isFinite(incomingPriority) || incomingPriority <= floor) return null;
  if (!Array.isArray(liveNearestFirst) || !liveNearestFirst.length) return null;
  return liveNearestFirst[liveNearestFirst.length - 1].key || null;
}

/** Scratch buffers for the shared splat mesh — same fan-quad contract as apronFloodlights. */
export function createBerthSplatGeometry(capacity = BERTH_SPLAT_CAP) {
  const cap = Math.max(1, Math.trunc(finite(capacity, BERTH_SPLAT_CAP)));
  const positions = new Float32Array(cap * BERTH_SPLAT_VERTICES_PER_QUAD * 3);
  const colors = new Float32Array(positions.length);
  const indices = new Uint16Array(cap * BERTH_SPLAT_INDICES_PER_QUAD);
  for (let q = 0; q < cap; q++) {
    const firstVertex = q * BERTH_SPLAT_VERTICES_PER_QUAD;
    const firstIndex = q * BERTH_SPLAT_INDICES_PER_QUAD;
    for (let corner = 0; corner < 4; corner++) {
      const offset = firstIndex + corner * 3;
      indices[offset] = firstVertex + corner;
      indices[offset + 1] = firstVertex + (corner + 1) % 4;
      indices[offset + 2] = firstVertex + 4;
    }
  }
  return { positions, colors, indices, indexCount: 0, quadCapacity: cap };
}

/**
 * Write one soft elliptical pool per lit fixture into the shared splat pool. `lit` rows
 * are { x, z, level } in frame-local XZ (the adapter's mesh lives in scene space, so no
 * global→local conversion happens here). Corners fade to zero; the centre carries
 * level × gain. Returns the pool total in indices.
 */
export function writeBerthSplatGeometry(out, lit, opts = {}) {
  if (!out) return out;
  out.indexCount = 0;
  if (!out.quadCapacity || !Array.isArray(lit)) return out;
  const gain = Math.min(1, Math.max(0, finite(opts.gain, 1)));
  if (!(gain > 0)) return out;
  const cr = ((BERTH_SPLAT_HEX >> 16) & 255) / 255;
  const cg = ((BERTH_SPLAT_HEX >> 8) & 255) / 255;
  const cb = (BERTH_SPLAT_HEX & 255) / 255;
  let emitted = 0;
  for (let i = 0; i < lit.length && emitted < out.quadCapacity; i++) {
    const f = lit[i];
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
    const bright = Math.min(1, Math.max(0, finite(f.level))) * gain;
    if (!(bright > 0.005)) continue;
    const o = emitted * BERTH_SPLAT_VERTICES_PER_QUAD * 3;
    const p = out.positions, c = out.colors;
    const x = f.x, z = f.z, y = BERTH_SPLAT_Y;
    const rx = BERTH_SPLAT_RADIUS_X_WU, rz = BERTH_SPLAT_RADIUS_Z_WU;
    p[o] = x - rx; p[o + 1] = y; p[o + 2] = z - rz;
    p[o + 3] = x + rx; p[o + 4] = y; p[o + 5] = z - rz;
    p[o + 6] = x + rx; p[o + 7] = y; p[o + 8] = z + rz;
    p[o + 9] = x - rx; p[o + 10] = y; p[o + 11] = z + rz;
    p[o + 12] = x; p[o + 13] = y; p[o + 14] = z;
    for (let v = 0; v < BERTH_SPLAT_VERTICES_PER_QUAD; v++) {
      const value = v < 4 ? 0 : bright;
      c[o + v * 3] = cr * value;
      c[o + v * 3 + 1] = cg * value;
      c[o + v * 3 + 2] = cb * value;
    }
    emitted += 1;
  }
  out.indexCount = emitted * BERTH_SPLAT_INDICES_PER_QUAD;
  return out;
}

/**
 * Thin census adapter: finds `Light_Berth_<n>` fixture nodes under station view roots
 * (1 s traverse, stationNightLights habit) and reports their frame-local world positions.
 * Holds node references only — never writes sim state, never creates scene objects.
 */
export class StationBerthLightLayer {
  constructor() {
    this.slots = new Map(); // station entity -> { root, fixtures, nextScan }
    this._world = new THREE.Vector3();
    this._visitSlot = null;
    this._visit = (node) => this._collect(this._visitSlot, node);
  }

  _collect(slot, node) {
    if (!slot || !node) return;
    const berth = berthFixtureNumber(node.name);
    if (!berth) return;
    const score = fixtureNodeScore(String(node.name));
    const previous = slot.byBerth.get(berth);
    if (!previous || score > previous.score) {
      slot.byBerth.set(berth, { berth, node, score });
    }
  }

  /** Refresh fixture node references at census cadence; drops stations that left the sector. */
  census(stations, now) {
    const t = finite(now);
    const seen = new Set();
    if (Array.isArray(stations)) {
      for (let i = 0; i < stations.length; i++) {
        const entity = stations[i];
        if (!entity || entity.type !== 'station' || entity.alive === false) continue;
        const root = entity.view?.root;
        if (!root?.traverse) continue;
        const stationId = entity.data?.stationId ?? entity.id;
        seen.add(entity);
        let slot = this.slots.get(entity);
        if (slot && slot.root !== root) { this.slots.delete(entity); slot = null; }
        if (!slot) {
          slot = { root, stationId, byBerth: new Map(), nextScan: -Infinity };
          this.slots.set(entity, slot);
        }
        slot.stationId = stationId;
        if (t >= slot.nextScan || t < slot.nextScan - BERTH_FLOOD_CENSUS_S) {
          slot.byBerth.clear();
          this._visitSlot = slot;
          root.traverse(this._visit);
          this._visitSlot = null;
          slot.nextScan = t + BERTH_FLOOD_CENSUS_S;
        }
      }
    }
    for (const entity of this.slots.keys()) {
      if (!seen.has(entity)) this.slots.delete(entity);
    }
  }

  /** True when this station carries modelled berth fixtures (its apron cards are deleted). */
  hasBerthFixtures(stationId) {
    for (const slot of this.slots.values()) {
      if (slot.stationId === stationId && slot.byBerth.size > 0) return true;
    }
    return false;
  }

  /** Live fixture reads in frame-local space: [{ key, stationId, berth, x, y, z }]. */
  readFixtures(out = []) {
    out.length = 0;
    for (const slot of this.slots.values()) {
      for (const fixture of slot.byBerth.values()) {
        const node = fixture.node;
        if (!node?.getWorldPosition) continue;
        node.getWorldPosition(this._world);
        if (!Number.isFinite(this._world.x) || !Number.isFinite(this._world.z)) continue;
        out.push({
          key: berthFixtureKey(slot.stationId, fixture.berth),
          stationId: slot.stationId,
          berth: fixture.berth,
          x: this._world.x,
          y: this._world.y,
          z: this._world.z,
        });
      }
    }
    return out;
  }

  clear() {
    this.slots.clear();
  }

  dispose() {
    this.clear();
  }
}
