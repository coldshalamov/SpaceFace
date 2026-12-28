import { isChaseFlight } from './flight/chaseFlight.js';

// The caller owns the displayed camera and galactic origin. Keep the screen
// transform here so a press, a moving box and the gun agree, even in slow time.
export function createPointerRay(project) {
  const ndc = { x: 0, y: 0 };
  const hit = { x: 0, z: 0 };
  const sampled = { x: 0, z: 0 };
  let sampleFrame, sampleX, sampleY, sampleSpatial;
  return {
    ndc,
    // Aim and the Line can share a ray only for the same displayed frame,
    // exact pointer and helm. A view switch or contract can change whether
    // a ground hit carries height before the next picture arrives.
    screenToGround(x, y, width, height, state, physical = false, frame = undefined) {
      if (!project) return null;
      const centered = (!physical && state?.input?.autoFire) || x == null;
      ndc.x = centered || width <= 0 ? 0 : x / width * 2 - 1;
      ndc.y = centered || height <= 0 ? 0 : 1 - y / height * 2;
      const spatial = frame !== undefined && isChaseFlight(state);
      if (frame !== undefined && frame === sampleFrame && ndc.x === sampleX && ndc.y === sampleY
          && spatial === sampleSpatial) return sampled;
      const point = project(ndc, hit);
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.z)) return null;
      if (frame === undefined) return point;
      sampleFrame = frame;
      sampleSpatial = spatial;
      sampleX = ndc.x;
      sampleY = ndc.y;
      sampled.x = point.x;
      sampled.z = point.z;
      if (Number.isFinite(point.y)) sampled.y = point.y;
      else if ('y' in sampled) delete sampled.y;
      return sampled;
    },
  };
}

function samePixel(p, cursor) {
  return p && 'pickId' in p && Number.isFinite(p.screenX)
    && Math.floor(p.screenX) === Math.floor(cursor.x) && Math.floor(p.screenY) === Math.floor(cursor.y);
}

// The mark on the glass owns this press. A move since the last picture
// carries its own sample. Never run another pick against a newer camera.
export function displayedPointerPick(cursor, mark, edge, frame) {
  const picked = mark?.active === true && samePixel(mark, cursor) ? mark
    : edge?.frame === frame && samePixel(edge, cursor) ? edge : null;
  if (!picked) return null;
  const out = { pickId: picked.pickId ?? null, pickGeneration: picked.pickGeneration ?? null };
  if (Number.isFinite(picked.pickDistance)) out.pickDistance = picked.pickDistance;
  return out;
}
