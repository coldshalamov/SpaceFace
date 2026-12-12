// The caller owns the displayed camera and galactic origin. Keep the screen
// transform here so a press, a moving box and the gun agree, even in slow time.
export function pointerSensitivity(mouse) {
  const value = mouse?.sensitivity;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function createPointerRay(project) {
  const ndc = { x: 0, y: 0 };
  const hit = { x: 0, z: 0 };
  const sampled = { x: 0, z: 0 };
  let sampleFrame, sampleX, sampleY;
  return {
    ndc,
    // Only a draw can share a sample. Press/release and the fixed-step input
    // boundary always use the camera currently on the glass. The Line uses
    // the physical cursor, independent of aim assist and mouse calibration.
    screenToGround(x, y, width, height, state, physical = false, frame = undefined) {
      if (!project) return null;
      const mouse = state?.settings?.controls?.mouse;
      const sensitivity = physical ? 1 : pointerSensitivity(mouse);
      const centered = (!physical && state?.input?.autoFire) || x == null;
      ndc.x = centered || width <= 0 ? 0 : (x / width * 2 - 1) * sensitivity;
      ndc.y = centered || height <= 0 ? 0 : (1 - y / height * 2) * sensitivity * (!physical && mouse?.invertY ? -1 : 1);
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
