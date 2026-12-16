import { representativeActorForId } from './representativeCombatActors.js';
import { worldRasterPlan } from '../core/videoSettingsDefaults.js';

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
  if (!out.pos) out.pos = { x: 0, z: 0 };
  out.id = entity.id;
  out.alive = entity.alive;
  out.radius = entity.radius;
  out.vel = entity.vel;
  out.data = entity.data;
  out.occupantGeneration = entity.occupantGeneration;
  out.pos.x = entity.pos.x;
  out.pos.z = entity.pos.z;
  out.rot = entity.rot;
  const rec = packetLife ? null : frameViewOf(state);
  if (rec) {
    const pose = rec.presented(id, _drawnPose);
    if (pose && Number.isFinite(pose.x) && Number.isFinite(pose.z)) {
      out.pos.x = pose.x;
      out.pos.z = pose.z;
      if (Number.isFinite(pose.rot)) out.rot = pose.rot;
    }
  }
  return out;
}
const _drawnPose = { x: 0, z: 0, rot: 0 };
