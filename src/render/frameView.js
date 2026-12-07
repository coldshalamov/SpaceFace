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
