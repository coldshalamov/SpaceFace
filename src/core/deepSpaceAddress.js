// Deep-space addressing — ADR D4: "deep space is data sparsity with retained addressing, never absence."
//
// The player must never be spatially undefined. Between charted places the chart goes blank today and
// there is no readout at all. The fix is cheap because every input already exists:
//
//   * `sectorMembershipAtGlobal()` (src/data/sectorCoordinates.js) already resolves the Voronoi cell.
//     There is ALWAYS exactly one, everywhere on the lattice, so a sector id is never absent.
//   * The sector discs (`worldRadius`) and origins are already authored and frozen.
//   * `buildAtlasIndex()` (src/core/atlasIndex.js) already carries every routable place in ONE frame.
//
// This module derives an address and label from the shared atlas.
//
// FRAME CONTRACT (ADR D2.1). Every position this module accepts and every position it returns is
// GLOBAL (`global_v1`). There is no sector-local value anywhere in this file and no `drawPos`.
// Projection to a draw frame is the caller's job, at the caller's boundary, with the caller's camera.
// Helios Prime sits at (0,0) and is the starting sector, which is why frame bugs survive there; the
// tests drive Tethys (12288, 8192) and Ceres (-12288, 8192) so a sign or an offset error cannot hide.
//
// Purity: no DOM, no rendering, no Math.random, no Date.now, no UPDATE_ORDER registration, nothing
// ticks. Distances use Math.sqrt rather than Math.hypot because ECMAScript only specifies hypot as
// implementation-approximated, and a chart distance that differs between engines is a route-planner
// bug waiting to happen (same reasoning as atlasIndex.js).

import { buildAtlasIndex } from './atlasIndex.js';
import {
  CORRIDOR_SECTOR_IDS,
  sectorGlobalOrigin,
  sectorMembershipAtGlobal,
} from '../data/sectorCoordinates.js';

const DEEP_SPACE_ADDRESS_SCHEMA = 'deep_space_address_v1';

const ADDRESS_KIND = Object.freeze({
  /** Inside a sector's authored disc. The address is the place. */
  SECTOR: 'sector',
  /** Outside every disc. The address is a position along the chord between the two nearest origins. */
  TRANSIT: 'transit',
});

/**
 * Fallback disc radius for a sector with no authored `worldRadius`. Matches the default in
 * `corridorPlayableBounds`. A NaN radius would make every comparison false and report TRANSIT while
 * the player sits on a station, so this defaults rather than propagating the hole.
 */
const DEFAULT_SECTOR_RADIUS_WU = 4000;

// ---------------------------------------------------------------------------------------------
// small numeric helpers
// ---------------------------------------------------------------------------------------------

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function hasXZ(p) {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.z);
}

function round2(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function dist(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function frozenXZ(x, z) {
  return Object.freeze({ x: finite(x), z: finite(z) });
}

// ---------------------------------------------------------------------------------------------
// atlas access
// ---------------------------------------------------------------------------------------------

// Memoized because buildAtlasIndex walks every authored sector and the address is read every frame.
// The atlas is frozen and derived from frozen authored data, so one instance is safe to share; tests
// and checks inject their own through `options.atlas` rather than mutating this.
let cachedAtlas = null;

function defaultAtlas() {
  if (!cachedAtlas) cachedAtlas = buildAtlasIndex();
  return cachedAtlas;
}

function atlasOf(options) {
  const injected = options && options.atlas;
  return injected && typeof injected.getNode === 'function' ? injected : defaultAtlas();
}

/**
 * The short, all-caps call sign used in a transit readout: "HELIOS", "TETHYS", "CERES".
 * First token of the authored name, because "HELIOS PRIME <-> TETHYS JUNCTION TRANSIT" is a
 * paragraph, not an instrument reading. Verified unique across all 24 authored sectors.
 */
function sectorCallSign(sectorId, name) {
  if (typeof name === 'string' && name.trim()) {
    return name.trim().split(/\s+/)[0].toUpperCase();
  }
  if (typeof sectorId === 'string' && sectorId) {
    return sectorId.replace(/^sector_/, '').split('_')[0].toUpperCase();
  }
  return 'UNCHARTED';
}

/**
 * Everything the readout needs about one sector, sourced from the atlas where possible so the address
 * and the chart agree on names and extents by construction rather than by coincidence.
 */
function sectorFacts(atlas, sectorId) {
  const node = atlas.getNode(sectorId);
  const origin = node && node.hasPosition ? node.globalPos : sectorGlobalOrigin(sectorId);
  const name = node && node.name ? node.name : sectorId;
  const radius = node && Number.isFinite(node.radiusWU) ? node.radiusWU : DEFAULT_SECTOR_RADIUS_WU;
  return {
    sectorId,
    name,
    callSign: sectorCallSign(sectorId, node && node.name),
    globalPos: frozenXZ(origin.x, origin.z),
    radiusWU: radius,
  };
}

/**
 * Candidate sectors ranked by distance, tie-broken lexicographically by id.
 *
 * The tiebreak MUST match `sectorMembershipAtGlobal`'s. If the two disagreed, a player sitting on a
 * bisector could be reported as inside sector A while the transit chord was drawn from sector B —
 * the readout would contradict itself at exactly the position where it matters most.
 */
function rankSectors(px, pz, candidates) {
  const list = Array.isArray(candidates) && candidates.length ? candidates : CORRIDOR_SECTOR_IDS;
  const ranked = [];
  for (const id of list) {
    if (typeof id !== 'string' || !id) continue;
    const o = sectorGlobalOrigin(id);
    ranked.push({ id, d: dist(px, pz, o.x, o.z) });
  }
  ranked.sort((a, b) => (a.d - b.d) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ranked;
}

// ---------------------------------------------------------------------------------------------
// 1. ADDRESSING
// ---------------------------------------------------------------------------------------------

/**
 * Resolve the player's address anywhere on the lattice. NEVER returns null and never returns an
 * empty label — that is the entire contract. Outside every sector disc the address becomes a
 * position along the chord between the two nearest sector origins:
 *
 *     HELIOS <-> TETHYS TRANSIT - 62%, 340 WU off-axis
 *
 * `progress` runs from `transit.from` to `transit.to`. Those endpoints are ordered by sector id, NOT
 * by proximity. Proximity ordering looks natural for about one second and then betrays you twice:
 * the nearest origin is by definition the one you are under 50% away from, so progress could never
 * exceed 50%, and the label would swap ends mid-crossing as you passed the midpoint. A canonical
 * order makes 62% mean the same thing on the way out and on the way back. Pass
 * `options.orientFromSectorId` (the anchor you departed) when the caller knows the direction of
 * travel and wants the readout to count up toward the destination.
 *
 * @param {{x:number,z:number}|null|undefined} globalPos GLOBAL position (`global_v1`).
 * @param {{atlas?:object, candidates?:ReadonlyArray<string>, orientFromSectorId?:string}} [options]
 * @returns {Readonly<object>} address record; `kind` is 'sector' | 'transit'.
 */
export function resolveDeepSpaceAddress(globalPos, options = {}) {
  const atlas = atlasOf(options);
  const px = hasXZ(globalPos) ? globalPos.x : 0;
  const pz = hasXZ(globalPos) ? globalPos.z : 0;
  const candidates = options && options.candidates;

  const ranked = rankSectors(px, pz, candidates);

  // Take membership from the shipped Voronoi resolver so this module cannot drift from the one the
  // world/residency systems already obey. The ranked list only supplies the SECOND endpoint.
  const membershipId = sectorMembershipAtGlobal({ x: px, z: pz }, candidates)
    || (ranked[0] ? ranked[0].id : null);

  if (!membershipId) {
    // No candidate sectors at all — only reachable with a deliberately empty synthetic set. Still
    // answer with a real, non-empty readout rather than a null the caller would have to special-case.
    return Object.freeze({
      schema: DEEP_SPACE_ADDRESS_SCHEMA,
      kind: ADDRESS_KIND.TRANSIT,
      globalPos: frozenXZ(px, pz),
      sectorId: null,
      sectorName: null,
      callSign: 'UNCHARTED',
      inSector: false,
      distanceFromOriginWU: 0,
      sectorRadiusWU: 0,
      transit: null,
      label: 'UNCHARTED SPACE',
    });
  }

  const home = sectorFacts(atlas, membershipId);
  const distanceFromOrigin = dist(px, pz, home.globalPos.x, home.globalPos.z);
  const inSector = distanceFromOrigin <= home.radiusWU;

  const base = {
    schema: DEEP_SPACE_ADDRESS_SCHEMA,
    globalPos: frozenXZ(px, pz),
    sectorId: home.sectorId,
    sectorName: home.name,
    callSign: home.callSign,
    distanceFromOriginWU: round2(distanceFromOrigin),
    sectorRadiusWU: round2(home.radiusWU),
  };

  if (inSector) {
    return Object.freeze({
      ...base,
      kind: ADDRESS_KIND.SECTOR,
      inSector: true,
      transit: null,
      label: home.name.toUpperCase(),
    });
  }

  // Outside the disc: find the other end of the chord — the nearest candidate that is not home.
  const otherRank = ranked.find((entry) => entry.id !== membershipId) || null;
  if (!otherRank) {
    // A single-sector universe. Honest sparse readout instead of a fabricated chord.
    return Object.freeze({
      ...base,
      kind: ADDRESS_KIND.SECTOR,
      inSector: false,
      transit: null,
      label: `${home.callSign} APPROACH - ${Math.round(distanceFromOrigin)} WU FROM ORIGIN`,
    });
  }

  const other = sectorFacts(atlas, otherRank.id);

  // Canonical endpoint order (see the doc comment), overridable by the caller's known origin.
  const orientFrom = options && options.orientFromSectorId;
  let from = home;
  let to = other;
  if (orientFrom === other.sectorId) {
    from = other;
    to = home;
  } else if (orientFrom !== home.sectorId) {
    const homeFirst = home.sectorId < other.sectorId;
    from = homeFirst ? home : other;
    to = homeFirst ? other : home;
  }

  const dx = to.globalPos.x - from.globalPos.x;
  const dz = to.globalPos.z - from.globalPos.z;
  const chordLength = Math.sqrt(dx * dx + dz * dz);

  if (!(chordLength > 0)) {
    // Two distinct sector ids authored at the identical origin. Degenerate, but do not divide by it.
    return Object.freeze({
      ...base,
      kind: ADDRESS_KIND.SECTOR,
      inSector: false,
      transit: null,
      label: `${home.callSign} APPROACH - ${Math.round(distanceFromOrigin)} WU FROM ORIGIN`,
    });
  }

  const rx = px - from.globalPos.x;
  const rz = pz - from.globalPos.z;
  // Along-chord projection (the dot product D4 promised) and the perpendicular residual, which is
  // the 2D cross product. Both normalized by the chord length once.
  const rawProgress = (rx * dx + rz * dz) / (chordLength * chordLength);
  const cross = (dx * rz) - (dz * rx);
  const offAxis = Math.abs(cross) / chordLength;
  const progress = clamp01(rawProgress);

  const transit = Object.freeze({
    from: Object.freeze({
      sectorId: from.sectorId,
      name: from.name,
      callSign: from.callSign,
      globalPos: from.globalPos,
    }),
    to: Object.freeze({
      sectorId: to.sectorId,
      name: to.name,
      callSign: to.callSign,
      globalPos: to.globalPos,
    }),
    chordLengthWU: round2(chordLength),
    progress,
    /** Unclamped projection: < 0 or > 1 means the player is beyond an endpoint, not between them. */
    rawProgress,
    alongWU: round2(progress * chordLength),
    remainingWU: round2((1 - progress) * chordLength),
    offAxisWU: round2(offAxis),
    /** +1 left of the from→to axis, -1 right of it, 0 exactly on it. Shape, never colour alone. */
    offAxisSign: cross > 0 ? 1 : cross < 0 ? -1 : 0,
  });

  const address = {
    ...base,
    kind: ADDRESS_KIND.TRANSIT,
    inSector: false,
    transit,
  };
  address.label = formatAddressLabel(address);
  return Object.freeze(address);
}

/**
 * Preformatted single-line readout. Both the HUD and the chart consume the SAME string so the two
 * instruments can never disagree about where the player is — which is the failure mode the whole
 * addressing layer exists to remove.
 *
 * ASCII by default because that is the form the packet specifies and it survives any font; pass
 * `{ glyphs: 'unicode' }` for the typographic form the ADR writes (HELIOS ↔ TETHYS TRANSIT — 62%).
 *
 * @param {object} address a record from `resolveDeepSpaceAddress`
 * @param {{glyphs?:'ascii'|'unicode'}} [options]
 * @returns {string} never empty
 */
export function formatAddressLabel(address, options = {}) {
  if (!address) return 'UNCHARTED SPACE';
  const unicode = options && options.glyphs === 'unicode';
  const arrow = unicode ? '↔' : '<->';
  const dash = unicode ? '—' : '-';

  if (address.kind !== ADDRESS_KIND.TRANSIT || !address.transit) {
    if (address.label) return address.label;
    return address.sectorName ? String(address.sectorName).toUpperCase() : 'UNCHARTED SPACE';
  }

  const t = address.transit;
  const pct = Math.round(clamp01(t.progress) * 100);
  const off = Math.round(Number.isFinite(t.offAxisWU) ? t.offAxisWU : 0);
  return `${t.from.callSign} ${arrow} ${t.to.callSign} TRANSIT ${dash} ${pct}%, ${off} WU off-axis`;
}

