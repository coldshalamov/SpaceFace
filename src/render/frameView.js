import * as THREE from 'three';
import { representativeActorForId } from './representativeCombatActors.js';
import { worldRasterPlan } from '../core/videoSettingsDefaults.js';
import { isChaseFlight } from '../core/flight/chaseFlight.js';
import { createFlightPlaneProjection } from './flightPlaneProjection.js';

// CSS coordinates belong to the camera, HUD and pointer. The display buffer and
// scene target are integer rasters, so dividing them back by DPR loses pixels.
// Reuse the plan (and the CSS object) until a size input actually changes.
export function frameExtent(view, state, previous = null) {
  const width = view?.innerWidth, height = view?.innerHeight;
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null;
  const dpr = view.devicePixelRatio || 1;
  const video = state?.settings?.video;
  const cap = video?.pixelRatioCap, resolution = video?.resolution;
  const override = state?.render?.renderScaleOverride;
  const ratioScale = Number.isFinite(override) ? Math.max(0.5, Math.min(2, override)) : 1;
  const dynamic = state?.render?.dynResScale;
  const dynScale = Number.isFinite(dynamic) ? Math.max(0.2, Math.min(1, dynamic)) : 1;
  const sameCss = previous?.viewport.width === width && previous.viewport.height === height;
  if (sameCss && previous.dpr === dpr && previous.cap === cap && previous.resolution === resolution
      && previous.ratioScale === ratioScale && previous.dynScale === dynScale) return previous;

  const plan = worldRasterPlan(width, height, dpr, cap, resolution, ratioScale);
  const renderScale = Math.max(0.2, plan.scale * dynScale);
  return {
    viewport: sameCss ? previous.viewport : { width, height },
    dpr, cap, resolution, ratioScale, dynScale, renderScale,
    ratio: plan.ratio, bufferWidth: plan.bufferWidth, bufferHeight: plan.bufferHeight, scale: plan.scale,
  };
}

// FrameView: the one small read API over the frame record (presentedFrameRecord.js) for render
// consumers that need "where is this body drawn this frame" and nothing else. The circle, and later
// the camera, read through here so they all agree with the hull the player sees.

/** The sealed-or-open record of the current drawn frame, or null before the first frame. */
export function frameViewOf(state) {
  const rec = state && state.render && state.render.frameRecord;
  return rec && rec.frame > 0 ? rec : null;
}

// ---- presented camera snapshot ------------------------------------------------------------
// Input edges between draws must read the camera and origin of the frame the player is actually
// looking at, not a camera prepared for a picture that has not been submitted yet. The snapshot
// is copied when a picture is submitted (one reusable record per state, no per-frame garbage),
// and the picker / pointer ray read it through this module so aim, hover and F agree on the
// displayed frame even if the renderer has already moved the live camera.
const presentedCameras = new WeakMap();
const projectPresentedPlane = createFlightPlaneProjection();

function presentedFrameNumber(state) {
  const rec = state?.render?.frameRecord;
  if (rec && rec.frame > 0) return rec.frame;
  const submitted = state?.render?.worldSubmittedFrames;
  return Number.isFinite(submitted) && submitted >= 0 ? submitted : 0;
}

function presentedSnapshot(state) {
  let snap = presentedCameras.get(state);
  if (snap) return snap;
  const matrixWorld = new THREE.Matrix4();
  const matrixWorldInverse = new THREE.Matrix4();
  const projectionMatrix = new THREE.Matrix4();
  const projectionMatrixInverse = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const view = {
    isCamera: true, type: 'PresentedCamera',
    isPerspectiveCamera: false, isOrthographicCamera: false,
    matrixWorld, matrixWorldInverse, projectionMatrix, projectionMatrixInverse, position,
    near: 1, far: 14000, fov: 50, aspect: 1, zoom: 1, top: 0, bottom: 0, left: 0, right: 0,
  };
  snap = { valid: false, frame: 0, origin: { x: 0, z: 0 }, view };
  presentedCameras.set(state, snap);
  return snap;
}

/**
 * Copy the camera that just drew the submitted picture into the per-state presented snapshot.
 * Called after a successful flight submit, before any HUD pick or input edge for that picture.
 */
export function capturePresentedCamera(state) {
  const camera = state?.render?.camera;
  if (!camera || !camera.matrixWorld || !camera.projectionMatrix) return null;
  const snap = presentedSnapshot(state);
  const rec = frameViewOf(state);
  snap.valid = true;
  snap.frame = presentedFrameNumber(state);
  snap.origin.x = Number.isFinite(rec?.origin?.x) ? rec.origin.x : 0;
  snap.origin.z = Number.isFinite(rec?.origin?.z) ? rec.origin.z : 0;
  const view = snap.view;
  view.matrixWorld.copy(camera.matrixWorld);
  view.matrixWorldInverse.copy(camera.matrixWorld).invert();
  view.projectionMatrix.copy(camera.projectionMatrix);
  view.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  view.position.setFromMatrixPosition(camera.matrixWorld);
  view.isPerspectiveCamera = camera.isPerspectiveCamera === true;
  view.isOrthographicCamera = camera.isOrthographicCamera === true;
  view.near = Number.isFinite(camera.near) ? camera.near : 1;
  view.far = Number.isFinite(camera.far) ? camera.far : 14000;
  view.fov = Number.isFinite(camera.fov) ? camera.fov : 50;
  view.aspect = Number.isFinite(camera.aspect) ? camera.aspect : 1;
  view.zoom = Number.isFinite(camera.zoom) ? camera.zoom : 1;
  view.top = Number.isFinite(camera.top) ? camera.top : 0;
  view.bottom = Number.isFinite(camera.bottom) ? camera.bottom : 0;
  view.left = Number.isFinite(camera.left) ? camera.left : 0;
  view.right = Number.isFinite(camera.right) ? camera.right : 0;
  return view;
}

/** The camera-like view of the presented picture, or null before the first captured submit. */
export function presentedCamera(state) {
  const snap = presentedCameras.get(state);
  return snap && snap.valid ? snap.view : null;
}

/** The presented picture id the snapshot belongs to, or undefined when none was captured. */
export function presentedFrameId(state) {
  const snap = presentedCameras.get(state);
  return snap && snap.valid ? snap.frame : undefined;
}

/** Project an NDC point onto the flight plane from the presented picture's camera and origin. */
export function presentedRaycast(state, ndc, out) {
  const snap = presentedCameras.get(state);
  if (!snap || !snap.valid) return null;
  const hit = projectPresentedPlane(snap.view, ndc, snap.origin, out || { x: 0, z: 0 }, isChaseFlight(state));
  return hit && Number.isFinite(hit.x) && Number.isFinite(hit.z) ? hit : null;
}

/**
 * The drawn position of `subject` (an entity-like body with `.id` and `.pos`) this frame.
 * Writes {x, z} into `out` and returns it, or returns null when the body is not drawn
 * (dead, removed, or no longer a live entity), so the caller drops its mark at once.
 *
 * Ordinary entities answer from the frame record's presented(id): the pose the hull was drawn at.
 * Bodies that are not in state.entities (field rocks, dressing, far actors) have no per-frame
 * pose, so their own position is the drawn one. Before the first frame there is no record and the
 * body's position is used.
 */
export function presentedXZ(state, subject, out) {
  if (!subject || !subject.pos) return null;
  const rec = frameViewOf(state);
  const live = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(subject.id) : null;
  // A 3D output opts into altitude. Seed it for older records that only supply XZ.
  if ('y' in out) out.y = subject.pos.y || 0;
  if (rec && live && live === subject) {
    const p = rec.presented(subject.id, out);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
    return out;
  }
  if (live && live !== subject && live.alive === false) return null;
  out.x = subject.pos.x;
  out.z = subject.pos.z;
  return out;
}

/**
 * A live body as drawn this frame: the entity's own fields (id, alive, radius, vel, data,
 * occupantGeneration) with `pos` and `rot` replaced by the frame record's presented(id) pose, so an
 * effect spawned from it sits on the hull the player sees. `out` is caller-owned scratch with a
 * `pos` object; it is overwritten on every call and must not be retained. Returns null when the
 * body is not a live entity. Before the first frame (no record) the entity's own pose is used.
 */
export function drawnBody(state, id, out, generation = null) {
  const live = id != null && state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(id) : null;
  // A life that only the packet owner still holds (the structural mirror was replaced by a new life
  // of the same id) answers from that packet body, which is already the pose drawn for it.
  const actor = id != null && state ? representativeActorForId(state, id) : null;
  const packetLife = actor && actor.pos && (generation == null || actor.occupantGeneration === generation)
    && (!live || live.occupantGeneration !== actor.occupantGeneration) ? actor : null;
  const entity = packetLife || live;
  if (!entity || !entity.pos) return null;
  if (!out.pos) out.pos = { x: 0, y: 0, z: 0 };
  out.id = entity.id;
  out.alive = entity.alive;
  out.radius = entity.radius;
  out.vel = entity.vel;
  out.data = entity.data;
  out.occupantGeneration = entity.occupantGeneration;
  out.pos.x = entity.pos.x;
  out.pos.y = entity.pos.y || 0;
  out.pos.z = entity.pos.z;
  out.rot = entity.rot;
  const rec = packetLife ? null : frameViewOf(state);
  if (rec) {
    _drawnPose.y = out.pos.y;
    const pose = rec.presented(id, _drawnPose);
    if (pose && Number.isFinite(pose.x) && Number.isFinite(pose.z)) {
      out.pos.x = pose.x;
      if (Number.isFinite(pose.y)) out.pos.y = pose.y;
      out.pos.z = pose.z;
      if (Number.isFinite(pose.rot)) out.rot = pose.rot;
    }
  }
  return out;
}
const _drawnPose = { x: 0, y: 0, z: 0, rot: 0 };
