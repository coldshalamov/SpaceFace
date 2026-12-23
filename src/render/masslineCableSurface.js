// Massline cable surface — the resident centreline and strip every Rope is drawn on.
//
// WHAT THIS OWNS. One shared centreline sampled at a curvature-chosen span count, and the strip
// buffer masslineRope.js lays ropes along.
//
// WHAT THIS DOES NOT OWN. Endpoints, interpolation, frame-local projection, load telemetry,
// accessibility and materials all stay with the cable's owner.
// Every position handed in here is already the RENDERED attachment pose — commit 331349884 put both
// anchors at the drawn hull's moment rather than the sim tick, and nothing in this file re-derives
// a pose or reads GameState. There is no clock here either: all travelling phase arrives as a
// caller-supplied, accessibility-gated time, so reduced motion is a zero, not a slower animation.
//
// ALLOCATION. Every buffer is created once and reused. The writers only ever move floats and the
// draw range; they never resize, never allocate and never replace a typed array.
import * as THREE from 'three';
import { commitDynamicBufferOwner, markDynamicBufferItems } from './dynamicBufferRanges.js';
import { MASSLINE_CABLE_SEGMENT_CAPACITY } from './masslinePresentation.js';

/** One source of truth: the planner clamps to the same number this file allocates. */
export { MASSLINE_CABLE_SEGMENT_CAPACITY };

/* -------------------------------------------------------------------------- */
/* Centreline                                                                  */
/* -------------------------------------------------------------------------- */

/** Allocate the shared centreline scratch. Call once at init; never from a frame. */
export function createMasslineCenterline(capacity = MASSLINE_CABLE_SEGMENT_CAPACITY) {
  const spans = clampInt(capacity, 1, 4096);
  const stations = spans + 1;
  return {
    capacity: spans,
    segments: 0,
    count: 0,
    x: new Float32Array(stations),
    z: new Float32Array(stations),
    along: new Float32Array(stations),
    arc: new Float32Array(stations),
    length: 0,
    frame: {
      ax: 0, az: 0, dx: 0, dz: 0, px: 0, pz: 1, chord: 0,
      segments: 1,
      slackBow: 0,
    },
  };
}

/**
 * Sample the loaded curve into the shared centreline.
 *
 * `frame` carries the chord basis and the slack bow.
 *
 * Station 0 and station N land EXACTLY on the supplied endpoints: the envelope `sin(pi*t)` is zero
 * at both ends, so no amount of bow can detach a drawn end from its attachment.
 */
export function writeMasslineCenterline(line, frame) {
  if (!line || !frame) return line;
  line.ay = finite(frame.ay, 0);
  line.dy = finite(frame.by, 0) - line.ay;
  const segments = clampInt(frame.segments, 1, line.capacity);
  const ax = finite(frame.ax, 0);
  const az = finite(frame.az, 0);
  const dx = finite(frame.dx, 0);
  const dz = finite(frame.dz, 0);
  const px = finite(frame.px, 0);
  const pz = finite(frame.pz, 0);
  const slackBow = finite(frame.slackBow, 0);

  const xs = line.x;
  const zs = line.z;
  const along = line.along;
  const arc = line.arc;
  let total = 0;
  let previousX = 0;
  let previousZ = 0;
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const offset = slackBow * Math.sin(Math.PI * t);
    const x = ax + dx * t + px * offset;
    const z = az + dz * t + pz * offset;
    xs[i] = x;
    zs[i] = z;
    if (i > 0) total += Math.hypot(x - previousX, z - previousZ);
    arc[i] = total;
    previousX = x;
    previousZ = z;
  }
  // Pin the endpoints despite float32 rounding of the accumulated distances.
  along[0] = 0;
  for (let i = 1; i < segments; i++) along[i] = total > 1e-6 ? arc[i] / total : i / segments;
  along[segments] = 1;
  line.segments = segments;
  line.count = segments + 1;
  line.length = total;
  return line;
}

/* -------------------------------------------------------------------------- */
/* The strip                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * One resident ribbon draw: a two-vertex-wide strip with the Massline shader's `aAlong` / `aSide`.
 *
 * `aSide` is static (-1 / +1 forever). `aAlong` is dynamic because the span count is chosen per
 * frame — a static `i / SEG` would strand the shader's travelling pulse on part of the line the
 * moment the tessellation moved.
 */
export function createMasslineRibbonSurface(capacity = MASSLINE_CABLE_SEGMENT_CAPACITY) {
  const spans = clampInt(capacity, 1, 4096);
  const stations = spans + 1;
  const vertices = stations * 2;
  const positions = new Float32Array(vertices * 3);
  const along = new Float32Array(vertices);
  const side = new Float32Array(vertices);
  const indices = new Uint16Array(spans * 6);
  for (let i = 0; i < stations; i += 1) {
    side[i * 2] = -1;
    side[i * 2 + 1] = 1;
  }
  for (let i = 0; i < spans; i += 1) {
    const a = i * 2;
    const offset = i * 6;
    indices[offset] = a;
    indices[offset + 1] = a + 1;
    indices[offset + 2] = a + 2;
    indices[offset + 3] = a + 1;
    indices[offset + 4] = a + 3;
    indices[offset + 5] = a + 2;
  }
  const geometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(positions, 3);
  const alongAttribute = new THREE.BufferAttribute(along, 1);
  const sideAttribute = new THREE.BufferAttribute(side, 1);
  positionAttribute.usage = THREE.DynamicDrawUsage;
  alongAttribute.usage = THREE.DynamicDrawUsage;
  sideAttribute.usage = THREE.StaticDrawUsage;
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('aAlong', alongAttribute);
  geometry.setAttribute('aSide', sideAttribute);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, 0);
  return {
    geometry,
    positions,
    along,
    side,
    indices,
    capacity: spans,
    vertexCount: 0,
    indexCount: 0,
    // Set by the scene owner at construction (vfx _initTetherCable registers binding 0 =
    // position, binding 1 = aAlong). Null when no dynamic-buffer coordinator owns the scene
    // (bare test scenes, warm-up draws, the other ships' ropes): commit then marks the live prefix
    // on the attributes themselves.
    dynamicBufferOwner: null,
  };
}

/**
 * Commit one written surface exactly once. With a registered owner (binding 0 = position,
 * binding 1 = aAlong) only the live vertex prefix is marked and the coordinator uploads just
 * that range at the next presented frame — an inactive surface commits a zero count and
 * uploads nothing, and unpublished edits survive hidden draws. Without an owner the same prefix is
 * marked on the attributes, and never on an empty draw.
 */
export function commitMasslineSurface(surface) {
  const owner = surface.dynamicBufferOwner;
  if (!owner) {
    if (surface.vertexCount > 0) {
      markPrefix(surface.geometry.attributes.position, surface.vertexCount * 3);
      markPrefix(surface.geometry.attributes.aAlong, surface.vertexCount);
    }
    return;
  }
  if (surface.vertexCount > 0) {
    markDynamicBufferItems(owner, 0, 0, surface.vertexCount);
    markDynamicBufferItems(owner, 1, 0, surface.vertexCount);
  }
  commitDynamicBufferOwner(owner, surface.vertexCount);
}

function markPrefix(attribute, count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count);
  attribute.needsUpdate = true;
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clampInt(value, min, max) {
  const n = Number.isFinite(value) ? Math.trunc(value) : min;
  return Math.max(min, Math.min(max, n));
}
