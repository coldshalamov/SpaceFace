// The caller owns the displayed camera and galactic origin. Keep the screen
// transform here so a press, a moving box and the gun agree, even in slow time.
export function createPointerRay(project) {
  const ndc = { x: 0, y: 0 };
  const hit = { x: 0, z: 0 };
  const sampled = { x: 0, z: 0 };
  let sampleFrame, sampleX, sampleY;
  return {
    ndc,
    // Only a draw can share a sample. Press/release and the fixed-step input
    // boundary always use the camera currently on the glass. Free aim and
    // the Line share the point under the pointer.
    screenToGround(x, y, width, height, state, physical = false, frame = undefined) {
      if (!project) return null;
      const centered = (!physical && state?.input?.autoFire) || x == null;
      ndc.x = centered || width <= 0 ? 0 : x / width * 2 - 1;
      ndc.y = centered || height <= 0 ? 0 : 1 - y / height * 2;
      if (frame !== undefined && frame === sampleFrame && ndc.x === sampleX && ndc.y === sampleY) return sampled;
      const point = project(ndc, hit);
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.z)) return null;
      if (frame === undefined) return point;
      sampleFrame = frame;
      sampleX = ndc.x;
      sampleY = ndc.y;
      sampled.x = point.x;
      sampled.z = point.z;
      return sampled;
    },
  };
}
