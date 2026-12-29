// The traffic desk lives on top of the floodlight housings. Four yaw races
// and their independently tilting receivers share two draws per nearby port.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { standardMaterial } from './ships/shipKit.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { hash32 } from '../core/rng.js';

const steel = 0x455467, enamel = 0xe9d6ab, ochre = 0xdf8029, rim = 0x277a80;
const PIN = 2.85;
const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(0, 0, 1);

function paint(part, hex) {
  const color = new THREE.Color(hex);
  const attribute = new THREE.Float32BufferAttribute(new Float32Array(part.attributes.position.count * 3), 3);
  for (let i = 0; i < attribute.count; i++) attribute.setXYZ(i, color.r, color.g, color.b);
  part.setAttribute('color', attribute);
  return part;
}

function assemble(parts) {
  const geometry = mergeCompatibleGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

export function createReceiverKit() {
  const yoke = [
    paint(new THREE.CylinderGeometry(.62, .78, .52, 10).translate(0, .14, 0), steel),
    paint(new THREE.CylinderGeometry(.72, .72, .14, 10).translate(0, .36, 0), ochre),
    paint(new THREE.BoxGeometry(.69, .34, 4.55).translate(0, .57, 0), steel),
  ];
  for (const side of [-1, 1]) {
    yoke.push(
      paint(new THREE.BoxGeometry(.54, 2.45, .3).translate(0, 1.7, side * 2.14), rim),
      paint(new THREE.CylinderGeometry(.36, .36, .65, 8).rotateX(Math.PI / 2)
        .translate(0, PIN, side * 2.07), ochre),
    );
  }
  // Face along +X. At zero elevation the bottom lip still clears the crossbar.
  const bowl = new THREE.LatheGeometry([
    [.01, -.33], [.73, -.26], [1.78, .1], [1.91, .24], [1.91, .38],
    [1.78, .3], [.73, -.08], [.01, -.15],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 16).rotateZ(-Math.PI / 2);
  const dish = [
    paint(bowl, enamel),
    paint(new THREE.TorusGeometry(1.9, .078, 4, 16).rotateY(Math.PI / 2).translate(.35, 0, 0), rim),
    paint(new THREE.CylinderGeometry(.15, .15, 4, 6).rotateX(Math.PI / 2), steel),
    paint(new THREE.CylinderGeometry(.36, .6, .55, 8).rotateZ(Math.PI / 2).translate(-.48, 0, 0), ochre),
    paint(new THREE.CylinderGeometry(.16, .28, 1.64, 6).rotateZ(-Math.PI / 2).translate(.67, 0, 0), steel),
    paint(new THREE.CylinderGeometry(.27, .27, .38, 8).rotateZ(-Math.PI / 2).translate(1.53, 0, 0), ochre),
  ];
  return {
    yoke: assemble(yoke), dish: assemble(dish),
    material: stampSharedMaterialRole(standardMaterial(0xffffff, .49, .37, { vertexColors: true }),
      SHARED_MATERIAL_ROLE.STATION),
  };
}

function instances(root, geometry, material, name) {
  const mesh = new THREE.InstancedMesh(geometry, material, 4);
  mesh.name = name;
  mesh.userData.borrowedGeometryMaterial = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Bound every possible orientation about its pin, including the feed
  // horn. Culling never needs to rescan the instances as the heads turn.
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  mesh.boundingSphere = new THREE.Sphere();
  root.add(mesh);
  return mesh;
}

export function createReceiverBank(slot, kit) {
  return {
    yokes: instances(slot.root, kit.yoke, kit.material, 'Berth receiver yokes'),
    dishes: instances(slot.root, kit.dish, kit.material, 'Berth receiver dishes'),
    axes: [], seed: (hash32(String(slot.stationId)) & 255) / 23, last: null,
  };
}

export function removeReceiverBank(bank) {
  if (!bank) return;
  for (const mesh of [bank.yokes, bank.dishes]) {
    mesh.removeFromParent();
    mesh.dispose();
  }
}

// Critically damped rotary servo. Integrating the closed form keeps the
// heavy head moving through a reversal. The small elevation motor leads.
function servo(axis, target, dt, rate) {
  const delta = axis.angle - target;
  const error = Math.atan2(Math.sin(delta), Math.cos(delta));
  const e = Math.exp(-rate * dt), kick = axis.speed + rate * error;
  axis.angle += (error + kick * dt) * e - error;
  axis.speed = (axis.speed - rate * kick * dt) * e;
}

const point = new THREE.Vector3(), scale = new THREE.Vector3();
const yaw = new THREE.Quaternion(), pitch = new THREE.Quaternion();
const matrix = new THREE.Matrix4(), inverse = new THREE.Matrix4();
const sweep = new THREE.Sphere();

function fitSweep(mesh, pose) {
  const bound = mesh.geometry.boundingSphere;
  sweep.center.setFromMatrixPosition(pose);
  sweep.radius = (bound.radius + bound.center.length()) * pose.getMaxScaleOnAxis();
  mesh.boundingSphere.union(sweep);
}

export function aimReceiverBank(slot, assignment, pilot, now, reduced) {
  const bank = slot.receivers;
  const { yokes, dishes, axes, last } = bank;
  yokes.visible = dishes.visible = true;
  const reset = last == null || last > now;
  const fitting = bank.seats !== slot.seats;
  if (!reset && !fitting && (last === now || (reduced && bank.reduced))) {
    bank.last = now;
    return;
  }
  const dt = reset ? 0 : Math.min(now - last, .1);
  bank.last = now;
  bank.reduced = reduced;
  bank.seats = slot.seats;
  if (fitting) {
    yokes.boundingSphere.makeEmpty();
    dishes.boundingSphere.makeEmpty();
  }
  inverse.copy(slot.root.matrixWorld).invert();
  const centre = slot.root.matrixWorld.elements;
  let count = 0;
  for (const f of slot.seats) {
    if (!f.receiverScale || count === 4) continue;
    const size = f.receiverScale;
    const axis = axes[f.berth] ??= {
      yaw: { angle: 0, speed: 0 }, pitch: { angle: 0, speed: 0 },
      home: Math.atan2(centre[14] - f.z, f.x - centre[12]),
    };
    // Stagger watch sectors. Pause to listen between slews, then turn to
    // the incoming ship only on the berth chosen by the corridor.
    const cycle = (now + bank.seed + f.berth * 3.47) % 11;
    const u = Math.min(1, (cycle % 5.5) / 2.65);
    const scan = (cycle < 5.5 ? 1 : -1) * (2 * u * u * (3 - 2 * u) - 1);
    const dx = pilot.x - f.x, dz = pilot.z - f.z;
    const tracking = assignment === f && !reduced;
    const bearing = tracking
      ? dx * dx + dz * dz < 1 ? axis.yaw.angle : Math.atan2(-dz, dx)
      : axis.home + (reduced ? 0 : scan * .84);
    const height = f.y + f.receiverLift + PIN * size;
    const elevation = tracking
      ? Math.max(-.64, Math.atan2(-height, Math.hypot(dx, dz)))
      : .58 + (reduced ? 0 : scan * .31);
    if (reset || reduced) {
      axis.yaw.angle = bearing;
      axis.pitch.angle = elevation;
      axis.yaw.speed = axis.pitch.speed = 0;
    } else if (dt > 0) {
      servo(axis.yaw, bearing, dt, 4.7);
      servo(axis.pitch, elevation, dt, 7);
    }
    scale.setScalar(size);
    point.set(f.x, f.y + f.receiverLift, f.z);
    yaw.setFromAxisAngle(UP, axis.yaw.angle);
    yokes.setMatrixAt(count, matrix.compose(point, yaw, scale).premultiply(inverse));
    if (fitting) fitSweep(yokes, matrix);
    point.y = height;
    yaw.multiply(pitch.setFromAxisAngle(SIDE, axis.pitch.angle));
    dishes.setMatrixAt(count++, matrix.compose(point, yaw, scale).premultiply(inverse));
    if (fitting) fitSweep(dishes, matrix);
  }
  yokes.count = dishes.count = count;
  yokes.instanceMatrix.needsUpdate = dishes.instanceMatrix.needsUpdate = true;
}
