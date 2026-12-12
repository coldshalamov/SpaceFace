// The receiver paints two short strokes on the target shoulders. The cable
// owns a simple hold. No target geometry is needed until a shot is lined up.
const aim = [0.49, 0.89, 1];
const ratings = Object.freeze({
  messy: [1, 0.42, 0.36],
  good: [1, 0.7, 0.36],
  clean: aim,
  razor: [0.92, 1, 1],
});

export function createMasslineReleaseArcPlan() {
  return {
    visible: false, reason: 'inactive', stage: null, quality: null,
    targetKind: null, targetId: null, centerX: 0, centerZ: 0, radius: 0,
    y: 0, startAngle: 0, reducedMotion: false, reducedFlash: false,
    windowOpen: false, proximity: 0, colorR: 0, colorG: 0, colorB: 0,
  };
}

export function resolveMasslineReleaseArcPlan(out, input) {
  if (!out) return out;
  out.visible = false;
  out.stage = out.targetId = out.targetKind = out.quality = null;
  if (!input?.active) return fail(out, 'inactive');
  const rawQuality = input.classification ?? input.quality;
  const hasQuality = rawQuality != null && rawQuality !== '';
  const predictor = input.predictor;
  if (!hasQuality && predictor?.valid !== true) {
    return fail(out, input.held ? 'held' : 'no-live-predictor');
  }
  if (hasQuality && !Object.hasOwn(ratings, rawQuality)) return fail(out, 'unsupported-quality');
  const color = hasQuality ? ratings[rawQuality] : aim;

  const releaseTarget = input.releaseTarget;
  const liveTarget = input.liveTarget;
  const explicitCenter = input.center;
  let centerX = NaN;
  let centerZ = NaN;

  if (finitePoint(explicitCenter)) {
    centerX = explicitCenter.x;
    centerZ = explicitCenter.z;
  } else if (hasQuality) {
    // Post-release (NXI-197): mark the release point. Freeze it to the
    // captured release frame — releaseTarget.pos was stamped at the release moment —
    // and only fall back to the live entity when that record has no frozen point.
    if (releaseTarget && finitePoint(releaseTarget.pos)) {
      centerX = releaseTarget.pos.x;
      centerZ = releaseTarget.pos.z;
    } else if (liveTarget && liveTarget.alive !== false && finitePoint(liveTarget.pos)) {
      centerX = liveTarget.pos.x;
      centerZ = liveTarget.pos.z;
    }
  } else if (liveTarget && liveTarget.alive !== false && finitePoint(liveTarget.pos)) {
    centerX = liveTarget.pos.x;
    centerZ = liveTarget.pos.z;
  } else if (releaseTarget && finitePoint(releaseTarget.pos)) {
    centerX = releaseTarget.pos.x;
    centerZ = releaseTarget.pos.z;
  }
  if (!Number.isFinite(centerX) || !Number.isFinite(centerZ)) return fail(out, 'no-world-target');

  const targetRadius = positive(
    input.targetRadius,
    positive(liveTarget && liveTarget.radius, positive(releaseTarget && releaseTarget.radius, 0)),
  );
  const padding = Math.max(0, finite(input.radiusPadding, 3));
  const radius = Math.max(1, targetRadius + padding);
  const reducedMotion = input.reducedMotion === true;
  const reducedFlash = input.reducedFlash === true;
  const windowOpen = !!(predictor && predictor.valid === true && predictor.onSolution === true);
  const proximity = predictor && predictor.valid === true
    ? predictorProximity(predictor)
    : clamp01(input.releaseScore);

  out.visible = true;
  out.reason = 'ready';
  out.stage = hasQuality ? 'released' : 'approaching';
  out.quality = hasQuality ? rawQuality : null;
  out.targetKind = releaseTarget && releaseTarget.kind
    ? releaseTarget.kind
    : (liveTarget ? 'entity' : 'point');
  out.targetId = releaseTarget && releaseTarget.targetId != null
    ? releaseTarget.targetId
    : (liveTarget && liveTarget.id != null ? liveTarget.id : null);
  out.centerX = centerX;
  out.centerZ = centerZ;
  out.radius = radius;
  out.y = finite(input.y, 1.5);
  out.startAngle = finite(input.startAngle, 0);
  out.reducedMotion = reducedMotion;
  out.reducedFlash = reducedFlash;
  out.windowOpen = windowOpen;
  out.proximity = proximity;
  out.colorR = color[0];
  out.colorG = color[1];
  out.colorB = color[2];
  return out;
}

function predictorProximity(predictor) {
  const error = Math.abs(finite(predictor && predictor.errorRad, Math.PI));
  const tolerance = Math.max(0.001, Math.abs(finite(predictor && predictor.tolRad, 0)));
  return clamp01(1 - error / (tolerance * 6));
}

function fail(out, reason) {
  if (out) out.reason = reason;
  return out;
}

function finitePoint(point) {
  return !!(point && Number.isFinite(point.x) && Number.isFinite(point.z));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function positive(value, fallback = 0) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, finite(value, min)));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}
