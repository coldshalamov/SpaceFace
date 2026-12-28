import { Box3, BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Matrix4, Mesh, Raycaster, Vector3 } from 'three';
import { gunLensMaterial } from '../fittedGuns.js';

const bounds = new Box3(), part = new Box3();
const inverse = new Matrix4(), local = new Matrix4();
const ray = new Raycaster(), hits = [];
const towardsEye = new Vector3();

function skin(o) {
  return o.isMesh && !o.isInstancedMesh && !o.material?.transparent && o.geometry?.attributes.position
    && o.parent?.userData?.pylonFit == null;
}

// The hull child carries the bank, pitch and suspension under world yaw.
// Fit in its own axes, even if the pilot refits halfway through a turn.
export function seatBowLantern(root, seat, guns) {
  const hull = root.userData.hull;
  if (!hull?.parent || !hull.visible) return 0;
  const scale = inverse.copy(root.matrixWorld).invert().multiply(hull.matrixWorld).getMaxScaleOnAxis();
  inverse.copy(hull.matrixWorld).invert();
  bounds.makeEmpty();
  const panels = [];
  hull.traverseVisible(o => {
    if (!skin(o)) return;
    panels.push(o);
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    local.multiplyMatrices(inverse, o.matrixWorld);
    bounds.union(part.copy(o.geometry.boundingBox).applyMatrix4(local));
  });
  if (bounds.isEmpty()) return 0;
  const length = bounds.max.x - bounds.min.x;
  const height = bounds.max.y - bounds.min.y;
  if (!(length * scale > 1 && height * scale > .1)) return 0;
  ray.ray.direction.set(-1, 0, 0).transformDirection(hull.matrixWorld);
  const size = Math.min(1.32 / scale, length * .032, height * .31);
  // Clear centreline barrels. On the Kestrel this shelf is between the
  // muzzle and the mining beacon. Never bolt the boot to a removable gun.
  // A split bow may have no centre skin at either height. Try a shoulder
  // only on those misses. Keep the paired cups on one actual plate and
  // cache that mount through bank and pitch like the centreline fit.
  const shoulder = .32 * (bounds.max.z - bounds.min.z);
  for (const [attempt, offset] of [0, 0, shoulder, -shoulder].entries()) {
    const underGun = guns?.some(({tip, width}) => tip[0] > 0 && Math.abs(tip[2]-offset) < size * 1.16 + width * .25);
    const level = attempt === 1 ? .36 : underGun ? .41 : .57;
    ray.ray.origin.set(bounds.max.x + 1, bounds.min.y + height * level, offset).applyMatrix4(hull.matrixWorld);
    for (const o of panels) o.raycast(ray, hits);
    let nearest = Infinity;
    for (const hit of hits) {
      if (hit.distance >= nearest) continue;
      nearest = hit.distance;
      seat.copy(hit.point).applyMatrix4(inverse);
    }
    hits.length = 0;
    if (nearest < Infinity && seat.x > 0) {
      seat.x += .49 * size;
      return size;
    }
  }
  return 0;
}

// One opaque draw. Both faceted cups, the recessed broad lens and the
// weather lip share the position of the one shaped projector. No flare
// plane over the silhouette, and no second copy of the hull in the scene.
export function bowLantern() {
  const vertices = [], colors = [], indices = [], lenses = [];
  function ring(x, y, z, width, height, tint, connect = true) {
    const start = vertices.length / 3;
    for (let i = 0; i < 8; ++i) {
      const angle = (i + .5) * Math.PI / 4;
      const h = Math.cos(angle), w = Math.sin(angle);
      vertices.push(x, y + h * height, z + w * width);
      const shade = 1 + .4 * h;
      colors.push(tint[0] * shade, tint[1] * shade, tint[2] * shade);
      if (connect) {
        const a = start + i, b = start + (i + 1) % 8;
        indices.push(a - 8, b - 8, a, a, b - 8, b);
      }
    }
  }
  ring(-1.04, 0, 0, .93, .44, [.017, .023, .031], false);
  ring(-.35, 0, 0, 1.16, .59, [.054, .081, .11]);
  ring(-.14, 0, 0, 1.16, .59, [.21, .24, .26]);
  ring(-.11, 0, 0, .99, .48, [.008, .011, .016]);
  ring(-.11, 0, 0, 0, 0, [.008, .011, .016]);
  for (const z of [-.47, .47]) {
    ring(-.115, 0, z, .43, .39, [.16, .096, .044], false);
    ring(.025, 0, z, .415, .375, [.46, .31, .13]);
    ring(.025, 0, z, .35, .315, [.025, .07, .086]);
    lenses.push(vertices.length / 3);
    ring(-.04, 0, z, .28, .24, [.55, 1.1, 1.55]);
    ring(.046, 0, z, 0, 0, [3.1, 4.3, 4.9]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3).setUsage(DynamicDrawUsage));
  geometry.setIndex(indices);
  const lamp = new Mesh(geometry, gunLensMaterial);
  lamp.name = 'SF_BowLantern';
  lamp.visible = false;
  // The zinc hood and the gun optics are immutable. Adjust just the two
  // lens centres when a head-on view or a power change warrants it.
  let previous = 1;
  lamp.userData.setLensGain = gain => {
    if (Math.abs(previous - gain) < .01) return;
    previous = gain;
    const color = geometry.attributes.color;
    for (const start of lenses) {
      for (let i = start * 3; i < (start + 16) * 3; ++i) color.array[i] = colors[i] * gain;
    }
    color.needsUpdate = true;
  };
  return lamp;
}

export function poseBowLantern(lamp, row, power, camera) {
  const root = row?.root;
  lamp.visible = !!(row?.lampSize > 0 && root?.parent && root.visible && row.source.enabled && power > 0);
  if (!lamp.visible) return;
  row.lampPose.decompose(lamp.position, lamp.quaternion, lamp.scale);
  lamp.position.copy(row.source.position);
  lamp.scale.multiplyScalar(row.lampSize);
  let facing = 0;
  if (camera) {
    towardsEye.subVectors(camera.position, lamp.position).normalize();
    const dir = row.source.target;
    const dot = towardsEye.x * (dir.x - lamp.position.x) + towardsEye.y * (dir.y - lamp.position.y)
      + towardsEye.z * (dir.z - lamp.position.z);
    facing = Math.max(0, dot / Math.max(1, dir.distanceTo(lamp.position)));
  }
  lamp.userData.setLensGain(.06 + power * (.65 + 1.17 * facing ** 8));
}
