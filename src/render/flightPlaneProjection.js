import { Plane, Raycaster, Vector2, Vector3 } from 'three';

const flightPlane = new Plane(new Vector3(0, 1, 0), 0);

export function createFlightPlaneProjection() {
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const contact = new Vector3();

  return (camera, ndc, origin, out = {}, spatial = false) => {
    if (!camera || !Number.isFinite(ndc?.x) || !Number.isFinite(ndc?.y)) return null;
    pointer.set(ndc.x, ndc.y);
    raycaster.setFromCamera(pointer, camera);
    const ray = raycaster.ray;
    const hit = ray.intersectPlane(flightPlane, contact);
    const reach = Number.isFinite(camera.far) && camera.far > 0 ? camera.far : 14000;
    const miss = !hit || Math.hypot(contact.x - ray.origin.x, contact.z - ray.origin.z) > reach;
    if (miss) {
      // Above the horizon, keep the horizontal bearing and cap the reach.
      const length = Math.hypot(ray.direction.x, ray.direction.z);
      const scale = length > 1e-8 ? reach / length : 0;
      contact.x = ray.origin.x + ray.direction.x * scale;
      contact.z = ray.origin.z + ray.direction.z * scale;
    } else if (spatial) {
      // Height zero is a real intercept. A ray into open sky has only a
      // bearing and lets the pilot fly the guns with the nose.
      out.y = 0;
    }
    if ((!spatial || miss) && 'y' in out) delete out.y;
    out.x = contact.x + (origin?.x ?? 0);
    out.z = contact.z + (origin?.z ?? 0);
    return out;
  };
}
