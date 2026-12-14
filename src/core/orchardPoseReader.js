// Physics owns registration; presentation only reads the current native pose.
// Weak keys preserve the lifetime of both the state and its current reader.
const poseReaders = new WeakMap();
const mirroredPoses = new WeakMap();

export function registerOrchardPoseReader(state, reader) {
  poseReaders.set(state, reader);
}

export function isCurrentOrchardPoseReader(state, reader) {
  return poseReaders.get(state) === reader;
}

export function readOrchardNativePose(state, entity) {
  const reader = poseReaders.get(state);
  if (reader) return reader.readOrchardFramePose(entity) ?? null;
  const raw = entity?.orchardFramePosePublic;
  if (typeof raw !== 'string' || raw.length > 1024 || !Number.isSafeInteger(state?.tick)) return null;
  let frame = mirroredPoses.get(entity);
  if (frame?.raw !== raw) {
    try {
      const { actorId, ownerLife, tick, ...pose } = JSON.parse(raw);
      if (!Number.isSafeInteger(tick) || !Number.isSafeInteger(ownerLife) || ownerLife < 1
        || !Array.isArray(pose.progress) || pose.progress.length !== 3) return null;
      Object.freeze(pose.progress);
      frame = { raw, actorId, ownerLife, tick, pose: Object.freeze(pose) };
      mirroredPoses.set(entity, frame);
    } catch { return null; }
  }
  // Recheck the life and age even when the decoded pose hasn't changed.
  const age = state.tick - frame.tick;
  return frame.actorId === entity.id && frame.ownerLife === entity.occupantGeneration
    && age >= 0 && age <= 3 ? frame.pose : null;
}
