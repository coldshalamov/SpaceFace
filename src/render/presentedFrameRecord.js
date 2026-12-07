// The frame record: what "now" is for this drawn frame, written once by the renderer and read by
// every presenter (uf.unified-frame, build step R2-1).
//
// The renderer opens the record the moment the snapshot fence has chosen the frame's moment
// (beginFrameRecord) and seals it once the camera has been solved on that same alpha
// (sealFrameRecord). In between, `presented(id, out)` answers "where is this body drawn" through
// presentedAnchor's representative path (fence rows, packet-owned combat actors, Line roots), so a
// circle, a camera or a gun that reads it sits exactly under the hull the player sees.
//
// Shape of state.render.frameRecord (one object, mutated in place, never reallocated):
//   frame        monotonically increasing drawn-frame counter
//   alpha        the ONE interpolation alpha of the frame (fence alpha, else the loop alpha);
//                the camera follow and every hull pose use this value
//   sequence     snapshot fence sequence the alpha belongs to (-1 without a fence)
//   presentedTimeS  the fence's presented sim time (NaN without a fence)
//   worldDt      the world step this frame advanced (0 while the world is held)
//   wallDt       the unscaled present step
//   cameraSolved true after the camera followed on `alpha` this frame
//   camX, camZ   the camera position that solve produced (frame-local units)
//   presented(id, out) -> out | null   {x, z, rot} drawn position of a live body, or null

import { presentedAnchorXZ, presentedAnchorRot } from './presentedAnchor.js';

function readPresented(rec, id, out) {
  const state = rec._state;
  const entity = state && state.entities && state.entities.get(id);
  if (!entity || entity.alive === false) return null;
  presentedAnchorXZ(entity, rec.alpha, out, -1, state);
  out.rot = presentedAnchorRot(entity, rec.alpha, -1, state);
  return out;
}

/** The record for this state's renderer; created once, reused every frame. */
export function frameRecordOf(state) {
  const render = state && state.render;
  if (!render) return null;
  let rec = render.frameRecord;
  if (!rec) {
    rec = {
      frame: 0, alpha: 1, sequence: -1, presentedTimeS: NaN, worldDt: 0, wallDt: 0,
      cameraSolved: false, camX: 0, camZ: 0, _state: state,
      presented: null,
    };
    rec.presented = (id, out) => readPresented(rec, id, out);
    render.frameRecord = rec;
  }
  rec._state = state;
  return rec;
}

/** Call site 1: the fence has chosen this frame's moment and its alpha. */
export function beginFrameRecord(state, alpha, fence, worldDt, wallDt) {
  const rec = frameRecordOf(state);
  if (!rec) return null;
  rec.frame++;
  rec.alpha = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
  rec.sequence = fence && Number.isFinite(fence.sequence) ? fence.sequence : -1;
  rec.presentedTimeS = fence && Number.isFinite(fence.presentedTimeS) ? fence.presentedTimeS : NaN;
  rec.worldDt = Number.isFinite(worldDt) ? worldDt : 0;
  rec.wallDt = Number.isFinite(wallDt) ? wallDt : 0;
  rec.cameraSolved = false;
  return rec;
}

/** Call site 2: the camera has followed on the record's alpha. */
export function sealFrameRecord(state, cameraObject) {
  const rec = state && state.render && state.render.frameRecord;
  if (!rec) return null;
  const position = cameraObject && cameraObject.position;
  rec.camX = position && Number.isFinite(position.x) ? position.x : 0;
  rec.camZ = position && Number.isFinite(position.z) ? position.z : 0;
  rec.cameraSolved = true;
  return rec;
}
