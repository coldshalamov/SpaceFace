import * as THREE from 'three';
import { SWARM_SPECIALIST_TUNING } from '../data/swarmSpecialists.js';
import { worldTickFor } from './worldFrame.js';
import { drawnBody } from './frameView.js';

const NODES = Object.freeze({
  warden: ['MOTION_WARDEN_SHIELD_PORT', 'MOTION_WARDEN_SHIELD_STARBOARD'],
  jackal: ['MOTION_JACKAL_GATE_PORT', 'MOTION_JACKAL_GATE_STARBOARD'],
  anchor: ['MOTION_ANCHOR_VANE_FORE', 'MOTION_ANCHOR_VANE_PORT', 'MOTION_ANCHOR_VANE_STARBOARD'],
});
const KINDS = Object.freeze({ warden_escort: 'warden', mine_layer_jackal: 'jackal', field_anchor_controller: 'anchor' });
const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3(), POINT = new THREE.Vector3(), DELTA = new THREE.Vector3();
const U = new THREE.Vector3(), V = new THREE.Vector3(), TURN = new THREE.Quaternion();
const ROOT_INVERSE = new THREE.Matrix4();
// The ship's end of the row is long, and each stretch from one mine to the next is short.
const MINES = 3, CORNER_TICKS = 4, LANE_TICKS = [8, 3, 3];
// A place's corner ticks take this much of the row, so no lane tick crosses them.
const CORNER_REACH = 9;
const smooth = value => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
function phaseWeight(view, tick) {
  if (view.phase === 'idle') return 0;
  const start = view.phaseStartedAt, end = view.phaseEndsAt;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  const p = smooth((tick - start) / (end - start));
  return view.phase === 'windup' ? p : view.phase === 'recovery' ? 1 - p : 1;
}
// getWorldPosition refreshes the entire socket ancestry. A detached authored
// subtree or absent socket still needs a separate read of the ship boundary.
function readTellSpace(root, emitter, source) {
  if (emitter) emitter.getWorldPosition(source);
  let ancestor = emitter;
  while (ancestor && ancestor !== root) ancestor = ancestor.parent;
  if (!ancestor) root.updateWorldMatrix(true, false);
  ROOT_INVERSE.copy(root.matrixWorld).invert();
  ORIGIN.setFromMatrixPosition(root.matrixWorld);
}
const wardPose = { pos: {} }, guardPose = { pos: {} };
function localWardPoint(live, view, state, out) {
  const ward = view.targetId != null && view.targetGeneration != null
    ? drawnBody(state, view.targetId, wardPose, view.targetGeneration) : null;
  if (ward && (ward.alive === false || ward.occupantGeneration !== view.targetGeneration)) return false;
  const guard = ward && drawnBody(state, live.id, guardPose, live.occupantGeneration);
  const from = guard?.pos ?? live.pos;
  out.set(ORIGIN.x + (ward?.pos.x ?? view.targetX) - (from?.x ?? 0),
    (ward?.pos.y ?? ORIGIN.y) + .7,
    ORIGIN.z + (ward?.pos.z ?? view.targetZ) - (from?.z ?? 0)).applyMatrix4(ROOT_INVERSE);
  return true;
}
function buildLink(root) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 6 * 3), 3));
  const indices = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
    const a = i * 6 + j, b = i * 6 + (j + 1) % 6, c = a + 6, d = b + 6;
    indices.push(a, c, b, b, c, d);
  }
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x59cbbd, side: THREE.DoubleSide }));
  mesh.name = 'SF_SWARM_WARDEN_LINK'; mesh.visible = false; mesh.frustumCulled = false; root.add(mesh);
  return { mesh, source: new THREE.Vector3(), target: new THREE.Vector3() };
}
function writeLink(link, root, live, view, strength, emitter, state) {
  if (strength <= .01 || !Number.isFinite(view.targetX) || !Number.isFinite(view.targetZ)) {
    link.mesh.visible = false; return;
  }
  readTellSpace(root, emitter, link.source);
  if (emitter) link.source.applyMatrix4(ROOT_INVERSE);
  else link.source.set(0, .7, 0);
  if (!localWardPoint(live, view, state, link.target)) { link.mesh.visible = false; return; }
  DELTA.copy(link.target).sub(link.source);
  if (DELTA.lengthSq() < 1) { link.mesh.visible = false; return; }
  DELTA.normalize(); U.crossVectors(DELTA, UP);
  if (U.lengthSq() < .001) U.set(1, 0, 0);
  U.normalize(); V.crossVectors(DELTA, U).normalize();
  const positions = link.mesh.geometry.attributes.position;
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, width = (.16 + .46 * strength) * (.58 + .42 * Math.sin(Math.PI * t));
    POINT.copy(link.source).lerp(link.target, t);
    POINT.y += Math.sin(Math.PI * t) * .2;
    for (let j = 0; j < 6; j++) {
      const a = j * Math.PI / 3, u = Math.cos(a) * width, v = Math.sin(a) * width;
      positions.setXYZ(i * 6 + j, POINT.x + U.x * u + V.x * v,
        POINT.y + U.y * u + V.y * v, POINT.z + U.z * u + V.z * v);
    }
  }
  positions.needsUpdate = true;
  link.mesh.visible = true;
}
function buildWake(root) {
  const quads = MINES * CORNER_TICKS + LANE_TICKS.reduce((sum, n) => sum + n, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(quads * 4 * 3), 3));
  const indices = [];
  for (let i = 0; i < quads; i++) indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
  geometry.setIndex(indices);
  // An overlay guide like the anchor's ticks, so floor cover never hides where a mine will be.
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xff8a12,
    transparent: true, opacity: .8, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  mesh.name = 'SF_SWARM_JACKAL_MINE_WAKE'; mesh.visible = false; mesh.renderOrder = 9;
  mesh.frustumCulled = false; root.add(mesh);
  return { mesh, source: new THREE.Vector3() };
}
/** One thin floor bar centred on x,z, `half` long either way along (ux, uz). */
function writeBar(positions, quad, x, y, z, ux, uz, half) {
  const thin = .55;
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? half : -half, b = i % 2 ? thin : -thin;
    POINT.set(x + ux * a - uz * b, y, z + uz * a + ux * b).applyMatrix4(ROOT_INVERSE);
    positions.setXYZ(quad * 4 + i, POINT.x, POINT.y, POINT.z);
  }
}
/**
 * One row of ticks burning like a fuse: from the ejector to the first mine's place, then on from
 * each mine's place to the next, with a longer tick at its head. Four corner ticks close in on each
 * place meanwhile. A laid mine's stretch is gone.
 */
function writeWake(wake, root, live, view, strength, emitter, tick) {
  wake.mesh.visible = false;
  const points = view.salvoPoints;
  if (strength <= .01 || !Array.isArray(points)) return;
  readTellSpace(root, emitter, wake.source);
  if (!emitter) wake.source.copy(ORIGIN);
  const positions = wake.mesh.geometry.attributes.position, y = ORIGIN.y + .3;
  const baseX = ORIGIN.x - (Number(live?.pos?.x) || 0), baseZ = ORIGIN.z - (Number(live?.pos?.z) || 0);
  const next = view.salvoCursor || 0, beat = SWARM_SPECIALIST_TUNING.jackal.salvoSpacingTicks;
  const started = view.salvoStartedAt;
  let quads = 0;
  for (let i = next; i < Math.min(MINES, points.length); i++) {
    if (!Number.isFinite(points[i]?.x) || !Number.isFinite(points[i]?.z)) continue;
    const x = baseX + points[i].x, z = baseZ + points[i].z, from = points[i - 1];
    const fromX = from ? baseX + from.x : wake.source.x, fromZ = from ? baseZ + from.z : wake.source.z;
    const drop = view.salvoNextReleaseTick + (i - next) * beat;
    const left = ticks => ticks > 0 && Number.isFinite(drop) ? Math.max(0, Math.min(1, (drop - tick) / ticks)) : 1;
    const dx = x - fromX, dz = z - fromZ, length = Math.hypot(dx, dz) || 1;
    const ux = dx / length, uz = dz / length, corner = 4.5 + 4 * left(drop - started);
    for (let k = 0; k < CORNER_TICKS; k++) {
      const a = (k + .5) * Math.PI / 2, cx = ux * Math.cos(a) - uz * Math.sin(a), cz = uz * Math.cos(a) + ux * Math.sin(a);
      writeBar(positions, quads++, x + cx * corner, y, z + cz * corner, cx, cz, 2.2);
    }
    const start = from ? CORNER_REACH : 0, run = Math.max(0, length - start - CORNER_REACH);
    const count = LANE_TICKS[i], head = count - Math.ceil(count * left(from ? beat : drop - started));
    for (let k = head; k < count; k++) {
      const at = start + run * (k + .5) / count;
      writeBar(positions, quads++, fromX + ux * at, y, fromZ + uz * at, -uz, ux, k === head && i === next ? 3 : 1.6);
    }
  }
  positions.needsUpdate = true;
  wake.mesh.geometry.setDrawRange(0, quads * 6);
  wake.mesh.material.opacity = .6 + .4 * strength;
  wake.mesh.visible = quads > 0;
}
function buildAnchorTicksGeometry() {
  // Four crisp radial anchor corner spokes at radius 1.0 instead of a closed RingGeometry
  // (no rings around things, owner 2026-11-23).
  const verts = [];
  const indices = [];
  const inner = 0.84, outer = 1.0, halfW = 0.022;
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + Math.PI / 4;
    const ca = Math.cos(a), sa = Math.sin(a);
    const nx = -sa * halfW, nz = ca * halfW;
    const base = verts.length / 3;
    verts.push(
      ca * inner + nx, 0, sa * inner + nz,
      ca * inner - nx, 0, sa * inner - nz,
      ca * outer + nx, 0, sa * outer + nz,
      ca * outer - nx, 0, sa * outer - nz,
    );
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.setIndex(indices);
  return geometry;
}
function buildRing(root) {
  const geometry = buildAnchorTicksGeometry();
  // The four boundary spokes are a combat guide, not scenery: a Foundry bay rack stands
  // fifty world units above the play plane, so a depth-tested floor mark behind it disappears
  // at the widest zoom. Draw the thin ticks as a guide overlay (the same depth-test-off
  // treatment the Orchard work guides use) so every corner reads through cover without
  // growing the field's footprint into a fence.
  const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x71bea8,
    side: THREE.DoubleSide, forceSinglePass: true, transparent: true, opacity: .35, depthTest: false, depthWrite: false }));
  ring.name = 'SF_SWARM_ANCHOR_FIELD_EDGE'; ring.position.y = .28; ring.visible = false;
  ring.renderOrder = 9;
  ring.frustumCulled = false; root.add(ring); return ring;
}

/** Render-only phase view, attached to the stable authored-asset boundary, never its fallback. */
export function attachSwarmSpecialistVisual(root, entity) {
  const kind = entity?.data?.swarmSpecialist?.kind
    || (entity?.data?.swarmChoirSinger === true ? 'warden' : KINDS[entity?.data?.lootTableId]);
  if (!root || !NODES[kind] || root.userData.swarmSpecialistVisual) return false;
  let content = null, emitter = null, link = null, wake = null, ring = null;
  const pivots = [], rests = [];
  const emitterName = kind === 'warden' ? 'SOCKET_LINK_EMITTER' : 'SOCKET_MINE_EJECTOR';
  const clear = () => {
    if (link) link.mesh.visible = false;
    if (wake) wake.mesh.visible = false;
    if (ring) ring.visible = false;
    for (let i = 0; i < pivots.length; i++) { pivots[i].node.quaternion.copy(rests[i]); pivots[i].node.updateMatrix(); }
    // A demotion or retired tell must not retain an old authored subtree through the controller.
    content = null; emitter = null; pivots.length = 0; rests.length = 0;
  };
  const update = (live, now, state) => {
    let view = live?.data?.swarmSpecialist;
    const generation = live?.occupantGeneration;
    if (!view && Number.isSafeInteger(generation) && generation > 0) {
      // Compact combat poses carry the static recipe. The structural mirror owns the phase.
      const structural = state?.entities?.get(live.id);
      if (structural?.alive && structural.type === live.type && structural.occupantGeneration === generation) {
        view = structural.data?.swarmSpecialist;
      }
    }
    if (!view || view.kind !== kind) { clear(); return; }
    const next = root.userData.swarmVisualContentRoot || root;
    if (next !== content) {
      content = next; pivots.length = rests.length = 0; emitter = null;
      next.traverse(node => {
        const index = NODES[kind].indexOf(node.name);
        if (index >= 0) { pivots.push({ node, index }); rests.push(node.quaternion.clone()); }
        if (!emitter && node.name.toUpperCase().endsWith(emitterName)) emitter = node;
      });
    }
    // `now` runs on through a pause and never matched the sim's ticks. Only a caller with no state uses it.
    const seen = worldTickFor(state), tick = Number.isFinite(seen) ? seen : now * 60 || 0, weight = phaseWeight(view, tick);
    for (let i = 0; i < pivots.length; i++) {
      const { node, index } = pivots[i];
      const degrees = kind === 'warden' ? (index === 0 ? 35 : -35)
        : kind === 'jackal' ? (index === 0 ? 48 : -48) : (index === 1 ? 42 : -42);
      node.quaternion.copy(rests[i]).multiply(TURN.setFromAxisAngle(UP, degrees * Math.PI / 180 * weight));
      node.updateMatrix();
    }
    if (kind === 'warden') {
      link ||= buildLink(root);
      const hp = Number.isFinite(view.linkHp) && view.linkMaxHp > 0 ? Math.max(0, Math.min(1, view.linkHp / view.linkMaxHp)) : 1;
      writeLink(link, root, live, view, view.phase === 'active' ? hp : view.phase === 'windup' ? weight * .35 : 0, emitter, state);
    } else if (kind === 'jackal') {
      wake ||= buildWake(root);
      writeWake(wake, root, live, view, view.phase === 'active' ? 1 : view.phase === 'windup' ? weight : 0, emitter, tick);
    } else {
      ring ||= buildRing(root);
      const radius = Number.isFinite(view.anchorRadius) ? view.anchorRadius : 0;
      const active = view.phase === 'active' && view.anchorActive === true;
      ring.visible = radius > 0 && (active || view.phase === 'windup');
      if (ring.visible) {
        root.getWorldScale(DELTA);
        ring.scale.set(radius / Math.max(Math.abs(DELTA.x), .0001), 1, radius / Math.max(Math.abs(DELTA.z), .0001));
        ring.material.opacity = active ? .45 : .12 + .12 * weight;
      }
    }
  };
  root.userData.swarmSpecialistVisual = { kind, update, clear };
  return true;
}
