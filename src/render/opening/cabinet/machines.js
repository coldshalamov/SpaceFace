import * as T from 'three';
import { teague } from './teague.js';
import { distantDrones, morningTin, weldStock } from './rackDrones.js';
import { berthMeter, meterAngle } from './rackParts.js';
import { at, block, mesh, lit, paint } from '../well/kit.js';
import { place, YOU, CARRY } from '../../../features/tare/cabinet.js';

const smooth = T.MathUtils.smoothstep;
// Machines are assembled before the suspended steel. Scope the rendezvous to this room.
const sets = new WeakMap();
export const machineSet = room => sets.get(room);
const lampStock = [[1,1,1], [.92,1.28,.92], [1.15,.96,.84], [.89,1.14,1.07], [1.07,.82,1.07]]
  .map(v => new T.Vector3(...v));
const wear = [0xffe8c9, 0xd9c3ae, 0xcc9471, 0xaca5a2, 0xe4ac82, 0xfff5de].map(v => new T.Color(v));

// One batch per part, including the drawer's repairs. Only the owner's docket says 612.
export function machines(scene, kit, site, drawer, owner) {
  at(scene, owner.root);
  drawer.update(0, 0);
  drawer.root.updateMatrixWorld(true);
  function instances({ geometry, material }) {
    const batch = at(scene, new T.InstancedMesh(geometry, material, 54));
    batch.frustumCulled = false;
    return { batch, local: new T.Matrix4() };
  }
  const levels = [0, 1].map(i => distantDrones(drawer.root, i).map(instances));
  for (const far of [false, true]) levels.push([instances(morningTin(drawer.root, far))]);
  const batches = levels[0];
  drawer.root.traverseVisible(m => {
    if (!m.isMesh || m.name.startsWith('LOD0_') || m.geometry.type === 'CircleGeometry') return;
    const plate = m.geometry.type === 'PlaneGeometry';
    const { batch } = instances(m);
    const bezel = m.geometry.type === 'CylinderGeometry';
    batches.push({ batch, local: m.matrixWorld.clone(), plate, bezel });
  });
  const poses = new Map(), lens = new Map();
  const pose = new T.Object3D(), matrix = new T.Matrix4(), shade = new T.Color();
  const details = new Map();
  function detail(id) {
    const root = at(scene, new T.Group());
    details.set(id, root);
    return root;
  }
  const film = detail(611);
  block(film, paint(0xacc8d9), -1.84, 0.68, 0, 0.57, 0.1, 1.25);
  block(film, kit.white, -1.63, 0.8, 0.48, 0.23, 0.04, 0.27).rotation.z = 0.6;
  const ines = detail(603);
  for (let i = -3; i <= 3; i++) block(ines, paint(i % 2 ? 0xb08d5f : 0xe4caa1), -2, 0.55, i * 0.2, 0.9, 0.13, 0.2);
  const eyes = detail(594);
  for (const side of [-1, 1]) {
    mesh(eyes, new T.CylinderGeometry(0.24, 0.25, 0.04), paint(0xc89967), 1.19, 0.75, side * 0.53);
    block(eyes, kit.dark, 1.22, 0.78, side * 0.53, 0.18, 0.05, 0.17);
  }
  const broom = detail(140);
  for (const root of [film, ines, eyes]) {
    root.updateMatrixWorld(true);
    const { geometry, material } = weldStock(root.children);
    root.clear();
    at(root, new T.Mesh(geometry, material));
  }
  block(broom, kit.iron, 3, 0, 0, 6, 0.12, 0.12);
  block(broom, kit.yellow, 6, 0, 0, 0.4, 0.2, 2.4);
  // A rubbed edge, a fresh strap, or a patch, never in the same place twice.
  const repairs = at(scene, new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), paint(0xffffff), 54));
  repairs.frustumCulled = false;
  const patch = new T.Object3D();
  const tray = new T.Group();
  block(tray, paint(0x65432b), 0, -1.56, 0, 5.75, 0.54, 7.25);
  block(tray, kit.wall, 0, -1.23, 0, 5.2, 0.15, 7.1);
  for (const side of [-1, 1]) {
    block(tray, kit.iron, side * 2.7, -1.17, 0, 0.23, 0.43, 6.5);
    block(tray, kit.dark, side * 1.7, -1.13, 0, 0.13, 0.1, 6);
    block(tray, kit.yellow, side * 2.67, -0.92, 2.75, 0.26, 0.1, 0.52);
  }
  tray.updateMatrixWorld(true);
  const trays = [kit.wall, kit.iron].map((stock, i) => {
    const pieces = tray.children.filter(m => Number(m.material === kit.iron || m.material === kit.yellow) === i);
    return instances(weldStock(pieces, stock.clone()));
  });
  function stamp(list, id, light) {
    pose.updateMatrix();
    shade.copy(wear[id % 6]).multiplyScalar(light);
    for (const { batch, local, plate, bezel } of list) {
      if (plate && id !== YOU) continue;
      matrix.multiplyMatrices(pose.matrix, local);
      if (bezel && id !== YOU) matrix.scale(lampStock[id % lampStock.length]);
      batch.setMatrixAt(batch.count, matrix);
      batch.setColorAt(batch.count++, shade);
    }
  }
  const all = [...levels.flat(), ...trays];
  let meters;
  // The director supplies the same mill used by the rack so there is only one set of maps.
  const view = new T.Frustum(), bounds = new T.Sphere(new T.Vector3(), 5);
  let camera;
  async function fitBerths(mill, slot, eye) {
    if (meters) return;
    camera = eye;
    const parts = await berthMeter(mill);
    meters = counterBatches(scene, slot, parts);
    await machineSet(scene)?.fitBus?.(parts.meter.material);
  }
  function release(now) {
    const c = site.cabinet;
    if (!c || c.phase === 'dark' || c.phase === 'lamps') return 0;
    return c.phase === 'vacate' ? (now - c.at) * 2 : 1;
  }
  const draw = now => {
    for (const { batch } of batches) batch.castShadow = !!site.ride && site.pilot.pos.z > -495;
    const c = site.beat.id === 'cabinet' && site.cabinet;
    const t = c ? now - c.at : 0;
    for (const { batch } of all) batch.count = 0;
    for (const root of details.values()) root.visible = false;
    if (camera) view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    owner.root.visible = false;
    poses.clear();
    repairs.count = 0;
    meters?.begin(now, c);
    if (c) {
      for (const { id, drone } of c.people.values()) {
        if (id > YOU || drone?.gone) continue;
        const age = c.phase === 'lamps' ? t - Math.floor((id - 559) / 9) * 0.15 : 2;
        if (age < 0) continue;
        const light = age < 0.11 ? (age < 0.055 ? 0.4 : 0.045) : 1;
        const fall = c.phase === 'vacate' ? t - (id === 580 ? 0.48 : 0) : 2;
        const fold = c.phase === 'lamps' ? 0 : smooth(fall, 0.05, 0.9);
        if (fold < 1) {
          const home = place(id);
          pose.position.set(home.x + 0.65, -fold * 5, -home.y - fold * 3);
          pose.rotation.set(-fold * 1.45, Math.PI / 2, 0, 'ZXY');
          pose.scale.set(1, 1, 1 - fold * 0.96);
          stamp(trays, id, light * 0.44);
        }
        if (drone) poses.set(id, { drone, light: light * ((id - 558) % 9 ? 1 : 0.55), fall });
      }
    } else {
      poses.set(YOU, { drone: site.pilot });
      const ride = site.ride;
      if (ride) {
        ride.riders.forEach((drone,i) => {
          if (!drone.gone) poses.set(600+i,{ drone });
        });
        poses.set(611,{ drone: ride.wick });
        poses.set(577,{ drone: ride.third });
      }
      if (site.face) for (const drone of site.face.miners) poses.set(drone.number,{ drone });
      const s = !ride && !site.face && site.scale;
      if (s) for (const [id, drone] of [[610, s.lead], [611, s.wick], [140, s.sump]]) {
        if (drone && !drone.gone) poses.set(id, { drone });
      }
    }
    pose.scale.setScalar(1);
    for (const [id, { drone, light = 1, fall = 2 }] of poses) {
      const drop = Math.sin(Math.PI * smooth(fall, 0, 0.72));
      const racked = 1 - smooth(fall, 0.1, 0.85);
      pose.position.copy(drone.pos);
      pose.position.x += 0.65 * racked;
      pose.position.y -= drop * (id === YOU ? 0.6 : 0.4);
      let lean = id === YOU ? -0.12 - drop * 0.21 : 0.035 * Math.sin(id + now * (1 + id % 5 * 0.15));
      if (id === 594 && now > 14 && now < 16) lean += Math.sin((now - 14) * Math.PI / 2) * 0.42;
      if (site.face && (drone.shaking || (id === YOU && site.face.shaking))) {
        pose.position.z += .14*Math.sin(now*64+id);
        lean += .083*Math.sin(now*49+id);
      }
      const yaw = T.MathUtils.lerp(-drone.rot, -Math.PI, racked) + Math.sin(id * 73) * 0.037;
      pose.rotation.set(lean, yaw + (id === YOU ? drop * 0.21 : 0), drop * 0.1, 'YXZ');
      if (site.ride && drone.caught) {
        const age = now-drone.caught;
        const snap = Math.sin(Math.min(1,age/.48)*Math.PI)*Math.exp(-age);
        const swing = drone.line ? Math.atan2(drone.vel.x,Math.max(12,drone.vel.z)) : 0;
        pose.rotation.z += snap*.68;
        pose.rotation.x += .57*swing + .31*snap*Math.sin(24*age);
        pose.position.y += snap*.76;
      }
      // Hold the tier through the whole move to avoid a pop during roll call.
      const home = c && place(id);
      const range = (site.ride || site.face) && camera ? pose.position.distanceTo(camera.position) : home ? Math.hypot(118 - home.x, home.y - 1115.5) : 0;
      const tier = id === YOU || range < 20 ? 0 : range < 30 ? 1 : range < 60 ? 2 : 3;
      bounds.center.copy(pose.position);
      const visible = !camera || view.intersectsSphere(bounds);
      if (visible && id === YOU) {
        pose.updateMatrix();
        owner.root.visible = true;
        owner.root.position.copy(pose.position);
        owner.root.quaternion.copy(pose.quaternion);
        owner.update(now, 0, 0, !!site.face?.shaking);
        owner.light(.043 * light, light);
      } else if (visible) stamp(levels[tier]?.length ? levels[tier] : batches, id, light);
      else pose.updateMatrix();
      let eye = lens.get(id);
      if (!eye) lens.set(id, eye = { at: new T.Vector3(), ahead: new T.Vector3() });
      eye.at.set(0.66, 0.92, 0).applyMatrix4(pose.matrix);
      eye.ahead.set(1, 0, 0).transformDirection(pose.matrix);
      if (!visible) continue;
      meters?.put(pose.matrix, id === YOU, light);
      if (id === YOU) continue;
      patch.position.set(-1.45 + (id * 13 % 11) / 9, 0.62, id % 2 ? 0.64 : -0.64);
      patch.scale.set(0.25 + (id * 19 % 9) / 10, 0.045, id % 3 ? 0.075 : 0.32);
      patch.rotation.y = 0.18 * Math.sin(id * 29);
      patch.updateMatrix();
      repairs.setMatrixAt(repairs.count, matrix.multiplyMatrices(pose.matrix, patch.matrix));
      repairs.setColorAt(repairs.count++, shade.setHex(id % 4 ? 0x9c876b : 0x33302b).multiplyScalar(light));
      const root = details.get(id);
      if (root) {
        root.visible = true;
        root.position.copy(pose.position);
        root.quaternion.copy(pose.quaternion);
      }
    }
    meters?.finish();
    repairs.instanceMatrix.needsUpdate = true;
    if (repairs.instanceColor) repairs.instanceColor.needsUpdate = true;
    for (const { batch } of all) {
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
  };
  sets.set(scene, { fitBerths, release });
  return Object.assign(draw, { fitBerths, lens, materials: [...new Set([...all.map(v => v.batch.material), ...owner.root.children.map(m => m.material)])], trays: trays.map(v => v.batch) });
}

function counterBatches(scene, slot, parts) {
  if (!slot) {
    const home = place(CARRY);
    slot = new T.Object3D();
    slot.position.set(home.x + 2.4, 0, -home.y);
  }
  function batch({ geometry, material }, count) {
    const m = at(scene, new T.InstancedMesh(geometry, material, count));
    m.frustumCulled = false;
    m.count = 0;
    return m;
  }
  const meter = batch(parts.meter, 2), units = batch(parts.units, 2), far = batch(parts.meterFar, 54);
  const all = [meter, units, far];
  const face = new T.Matrix4(), turn = new T.Matrix4(), tint = new T.Color();
  const back = new T.Matrix4().makeRotationY(-Math.PI/2)
    .multiply(new T.Matrix4().makeRotationX(-.78)).setPosition(-1.34, .76, .48);
  const blank = new T.Matrix4().makeRotationY(-Math.PI/2).setPosition(-1.31, 1.47, 2.03);
  let elapsed = 0;
  function stamp(m, light) {
    m.setMatrixAt(m.count, face);
    m.setColorAt(m.count++, tint.setScalar(light));
  }
  function click(seconds, light) {
    stamp(meter, light);
    face.multiply(turn.makeRotationX(meterAngle(seconds)));
    stamp(units, light);
  }
  return {
    begin(now, cabinet) {
      for (const m of all) m.count = 0;
      if (cabinet && cabinet.phase !== 'file') elapsed = now;
      if (cabinet && slot) {
        slot.updateMatrix();
        face.multiplyMatrices(slot.matrix, blank);
        click(now + .73, 1);
      }
    },
    put(matrix, mine, light) {
      face.multiplyMatrices(matrix, back);
      if (mine) click(elapsed, light);
      else stamp(far, light);
    },
    finish() {
      for (const m of all) {
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    },
  };
}

// The Cabinet supplies its existing mill when it fits the suspended berths.
export function bus(scene, k) {
  const root = at(scene, new T.Group());
  root.visible = false;
  const flash = k.pool(root, 0xffe0a8, 3.94, 5.87, 3.02, 12);
  let tug;
  machineSet(scene).fitBus = async steel => {
    tug = await teague(steel);
    tug.root.rotation.y = Math.PI / 2;
    root.add(tug.root);
    steel.addEventListener('dispose', tug.dispose);
  };
  return b => {
    root.visible = !!b;
    if (!b) return;
    root.position.copy(b.pos);
    const target = b.low && b.bumps.length ? Math.PI / 2 : -Math.atan2(b.vel.z, b.vel.x);
    root.rotation.y += Math.atan2(Math.sin(target - root.rotation.y), Math.cos(target - root.rotation.y)) * .21;
    const blink = b.backs > 30;
    flash.material.opacity = blink ? 1 : .17;
    if (!tug) return;
    const home = b.bumps.length ? place(b.bumps[0]) : null;
    const angle = home ? Math.atan2(home.x - b.pos.x, -home.y - b.pos.z) - root.rotation.y - Math.PI / 2 : 0;
    const range = home ? Math.hypot(home.x - b.pos.x, -home.y - b.pos.z) : 24;
    tug.point(T.MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -1.1, 1.1),
      Math.atan2(5.87, range), blink);
  };
}
