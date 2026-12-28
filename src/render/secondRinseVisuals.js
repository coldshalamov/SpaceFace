// Laundry machinery and moored wash on Hasp's admitted Forge hull.
// Motion reads secondRinsePresentation. It never writes the sim.

import { worldNowFor } from './worldFrame.js';
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import {
  SECOND_RINSE as C,
  whipAngle,
} from '../data/secondRinse.js';
import { secondRinsePresentation } from '../systems/secondRinse.js';

const GROUP = 'second-rinse-body';

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: extra.roughness ?? 0.6,
    metalness: extra.metalness ?? 0.2,
    emissive: extra.emissive ?? 0x000000,
    emissiveIntensity: extra.emissiveIntensity ?? 0,
    side: extra.side ?? THREE.FrontSide,
    transparent: !!extra.transparent,
    opacity: extra.opacity ?? 1,
    depthWrite: extra.depthWrite !== false,
  });
}

function box(w, h, d, color, extra) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, extra));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

// Roll the shell, seams and chipped paint into the same indexed surface. Each
// station is [radius, height, finish]. The weld stays closed across the UV seam.
const STEEL = 0x899393, RIM = 0xbec2b4, GASKET = 0x27313b, BRASS = 0xc18b48;
function vessel(profile, segments, extra = {}, fittings = []) {
  const shell = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const color = new THREE.Color();
  const parts = [shell, ...fittings];
  for (const part of parts) {
    const count = part.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const row = i % profile.length;
      const column = Math.floor(i / profile.length) % segments;
      const wear = (column * 37 + row * 17) % 23;
      color.setHex(part === shell ? profile[row][2] : GASKET)
        .multiplyScalar(wear === 0 ? .56 : .88 + wear * .01).toArray(colors, i * 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const geometry = fittings.length ? mergeCompatibleGeometries(parts) : shell;
  if (fittings.length) for (const part of parts) part.dispose();
  const finish = mat(0xffffff, { metalness: .62, roughness: .43, ...extra });
  finish.vertexColors = true;
  return new THREE.Mesh(geometry, finish);
}

function boatGeometry() {
  const positions = new Float32Array([
    -3, 0, -1, 3, 0, -1, 1.8, 0, -2.2,
    -3, 0, -1, 1.8, 0, -2.2, -1.8, 0, -2.2,
    -0.12, 0, -1, 0.12, 0, -1, 0.12, 0, 2.8,
    -0.12, 0, -1, 0.12, 0, 2.8, -0.12, 0, 2.8,
    0.3, 0, -0.5, 2.5, 0, -0.5, 0.3, 0, 2.5,
    -0.3, 0, -0.5, -0.3, 0, 1.8, -2.2, 0, -0.5,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

export function isSecondRinse(entity) {
  return entity?.data?.secondRinseId === 'hasp' && entity.data.worldRecordId === C.worldRecordId;
}

export function createSecondRinseVisualDriver(root, entity) {
  if (!isSecondRinse(entity) || !root) return null;
  const id = entity.id;
  const life = entity.occupantGeneration;
  const group = new THREE.Group();
  group.name = GROUP;
  const up = new THREE.Vector3(0, 1, 0);
  function lineBetween(a, b, thickness = 0.09) {
    const delta = new THREE.Vector3().subVectors(b, a);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(thickness, thickness, delta.length(), 6), mat(0xe7e1d4));
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, delta.normalize());
    group.add(mesh);
    return mesh;
  }

  // Pressure kettle with a reinforced belly, rolled lid and brass relief valve.
  const kettle = vessel([
    [0, -1, GASKET], [.62, -1, GASKET], [.84, -.78, STEEL], [.95, -.55, STEEL],
    [.95, .22, STEEL], [1, .25, RIM], [1, .32, GASKET], [.98, .36, GASKET],
    [1, .4, BRASS], [.93, .48, RIM], [.76, .66, STEEL], [.42, .79, STEEL],
    [.31, .79, GASKET], [.31, .87, RIM], [.17, .87, GASKET],
    [.17, 1, BRASS], [0, 1, BRASS],
  ], 16);
  kettle.name = 'second-rinse-kettle';
  kettle.scale.set(2.7, 2.1, 2.7);
  kettle.position.set(-5, 4.1, -2);
  group.add(kettle);
  const chassis = [new THREE.BoxGeometry(5.7, .6, 5.7).translate(-5, 2, -2)];

  const tumbler = new THREE.Group();
  const ribs = [];
  for (let i = 0; i < 6; i++) {
    ribs.push(new THREE.BoxGeometry(.22, 5.48, .18).translate(0, 0, 2.4).rotateY(i * Math.PI / 3));
  }
  // The bearings, drive bands and longitudinal ribs turn together about local Y.
  const end = [
    [2.4, 2.72, STEEL], [2.48, 2.79, BRASS], [2.48, 3.04, BRASS],
    [2.4, 3.1, GASKET], [2.4, 3.38, GASKET], [2.3, 3.53, RIM],
    [1.94, 3.53, RIM], [1.79, 3.39, GASKET], [.93, 3.39, GASKET],
    [.78, 3.5, STEEL], [.48, 3.5, BRASS], [.45, 3.6, GASKET], [0, 3.6, GASKET],
  ];
  const drum = vessel([...end.map(([r, y, c]) => [r, -y, c]).reverse(), ...end], 18, {}, ribs);
  drum.name = 'second-rinse-drum';
  drum.rotation.z = Math.PI / 2;
  tumbler.add(drum);
  tumbler.position.set(0, 3.2, 0);
  group.add(tumbler);
  for (const x of [-3, 3]) {
    chassis.push(new THREE.BoxGeometry(.55, 2.4, 4.4).translate(x, 1.4, 0));
  }
  // The mooring runs out to +Z. Its fairlead sits forward of the rotating ribs.
  chassis.push(new THREE.BoxGeometry(1.04, .96, .82).translate(0, .88, 3));
  group.add(new THREE.Mesh(mergeCompatibleGeometries(chassis), mat(0x263440)));
  for (const g of chassis) g.dispose();

  const mast = vessel([
    [0, -5.5, GASKET], [.55, -5.5, GASKET], [.55, -4.12, STEEL], [.32, -3.96, BRASS],
    [.29, 2.69, STEEL], [.46, 2.82, GASKET], [.46, 3.18, BRASS], [.29, 3.3, RIM],
    [.28, 4.92, STEEL], [.48, 5.03, GASKET], [.48, 5.15, RIM], [0, 5.15, GASKET],
  ], 8);
  mast.position.set(C.mast.x, 5.2, C.mast.z);
  group.add(mast);
  const truck = vessel([
    [0, -.3, GASKET], [.39, -.3, 0xc4553a], [.39, .2, 0xf46e39], [.3, .35, 0xffb26a], [0, .35, 0xffb26a],
  ], 10, { emissive: 0xe34c1b, emissiveIntensity: 1.2, metalness: .18 });
  truck.position.set(C.mast.x, 10.6, C.mast.z);
  group.add(truck);

  const orange = 0xd95b24;
  const buoy = vessel([
    [0, -1.56, GASKET], [.64, -1.56, GASKET], [.72, -1.24, BRASS],
    [1.36, -.85, orange], [1.57, -.44, orange], [1.69, -.31, GASKET],
    [1.69, -.21, GASKET], [1.7, -.16, 0xf2e7c9], [1.7, .16, 0xf2e7c9],
    [1.69, .21, GASKET], [1.69, .31, GASKET], [1.57, .44, orange],
    [1.25, .93, orange], [.67, 1.2, orange], [.65, 1.32, RIM], [0, 1.32, GASKET],
  ], 12, { metalness: .32, roughness: .61 }, [
    new THREE.TorusGeometry(.38, .115, 6, 12).translate(0, 1.44, 0),
  ]);
  buoy.name = 'second-rinse-buoy';
  buoy.position.set(C.buoy.x, 1.5, C.buoy.z);
  group.add(buoy);

  for (const c of C.whiteCenters) {
    lineBetween(new THREE.Vector3(C.mast.x, 8.2, C.mast.z), new THREE.Vector3(c.x, 7.5, c.z));
    lineBetween(new THREE.Vector3(c.x, 7.5, c.z), new THREE.Vector3(C.buoy.x, 2, C.buoy.z));
  }
  lineBetween(new THREE.Vector3(0, 1, 3), new THREE.Vector3(C.mast.x, 1, C.mast.z), 0.25);

  const whites = [];
  C.whiteCenters.forEach((center, i) => {
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(C.sheetAcross, C.sheetAlong * 0.45, 8, 8),
      mat(0xb0a899, { roughness: 0.96, metalness: 0, side: THREE.DoubleSide }),
    );
    sheet.rotation.x = Math.PI / 2;
    sheet.position.set(center.x, 7.4 - i * 0.15, center.z + C.sheetAlong * 0.225);
    group.add(sheet);
    sheet.userData.clothBase = sheet.geometry.attributes.position.array.slice();
    // A hem and two actual clips distinguish linen from a luminous screen-facing rectangle.
    for (const side of [-1, 1]) {
      const hem = box(0.18, C.sheetAlong * 0.45, 0.08, 0x696557);
      hem.position.set(side * (C.sheetAcross / 2 - 0.14), 0, -0.04);
      sheet.add(hem);
      const clip = box(0.75, 1.7, 0.34, 0x6f6343, { metalness: 0.5 });
      clip.position.set(side * (C.sheetAcross / 2 - 0.4), C.sheetAlong * 0.225 - 0.4, -0.12);
      sheet.add(clip);
    }
    whites.push(sheet);
  });

  const whip = new THREE.Group();
  whip.position.set(C.mast.x, 8.4, C.mast.z);
  const blue = new THREE.Mesh(
    new THREE.PlaneGeometry(C.sheetAcross, C.sheetAlong, 8, 16),
    mat(0x223958, { roughness: 0.94, metalness: 0, side: THREE.DoubleSide }),
  );
  blue.rotation.x = Math.PI / 2;
  blue.name = 'second-rinse-blue-sheet';
  blue.position.set(0, 0, C.sheetLead + C.sheetAlong / 2);
  // The loose leader leaves a clear flight path across the short, taut pin-cord.
  const leader = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, C.sheetLead, 6), mat(0x70829d));
  leader.rotation.x = Math.PI / 2;
  leader.position.z = C.sheetLead / 2;
  whip.add(leader);
  const boatPivot = new THREE.Group();
  const boat = new THREE.Mesh(boatGeometry(), mat(0xc5b68c, { roughness: 0.9, metalness: 0, side: THREE.DoubleSide }));
  boat.name = 'second-rinse-boat-print';
  boat.scale.setScalar(1.65);
  boat.rotation.x = -Math.PI / 2;
  boat.position.z = -0.04;
  boatPivot.add(boat);
  blue.add(boatPivot);
  whip.add(blue);
  group.add(whip);

  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, C.pinLength, 6),
    mat(0xf3e6c4, { emissive: 0xf3e6c4, emissiveIntensity: 0.25 }),
  );
  pin.rotation.x = Math.PI / 2;
  pin.position.set(C.mast.x, 9.2, C.mast.z + C.pinLength / 2);
  group.add(pin);

  const arm = new THREE.Group();
  arm.position.set(4, 3.4, C.mast.z - 2);
  lineBetween(new THREE.Vector3(C.mast.x, 1, C.mast.z), new THREE.Vector3(4, 3.4, C.mast.z - 2), 0.28);
  const upper = box(6.2, 0.4, 0.4, 0xc6a15a, { metalness: 0.45 });
  upper.position.x = 3;
  const fore = box(5.2, 0.35, 0.35, 0xc6a15a, { metalness: 0.45 });
  fore.position.set(5.6, 0, 0);
  const uPin = new THREE.Mesh(
    new THREE.TorusGeometry(1.05, 0.16, 8, 12, Math.PI),
    mat(0xf0d48a, { emissive: 0xf0d48a, emissiveIntensity: 0.35, metalness: 0.5 }),
  );
  uPin.position.set(8.2, 0, 0);
  arm.add(upper, fore, uPin);
  group.add(arm);

  // Set the canopy aft of the moving drum. The soap film follows the same
  // crown as the canvas. Neither surface cuts through the rotating barrel.
  function canopy(film) {
    const geometry = new THREE.PlaneGeometry(10.2, 6.2, film ? 1 : 6, 6).rotateX(-Math.PI / 2);
    const points = geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      points.setY(i, .65 * (1 - (points.getZ(i) / 3.1) ** 2));
    }
    geometry.computeVertexNormals();
    const surface = film ? geometry : geometry.toNonIndexed();
    const material = film
      ? mat(0xd8fff8, { side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false, roughness: .15 })
      : mat(0xffffff, { side: THREE.DoubleSide, roughness: .9, metalness: 0 });
    if (!film) {
      geometry.dispose();
      const colors = new Float32Array(surface.attributes.position.count * 3);
      const paint = new THREE.Color();
      for (let i = 0; i < colors.length; i += 18) {
        // Each canvas panel is two triangles. Keep a crisp seam in one draw.
        paint.setHex((i / 18) % 2 ? 0x68505c : 0xb7aa84);
        for (let j = i; j < i + 18; j += 3) paint.toArray(colors, j);
      }
      surface.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      material.vertexColors = true;
    }
    const part = new THREE.Mesh(surface, material);
    part.position.set(3, film ? 5.945 : 5.89, -3.1);
    group.add(part);
    return part;
  }
  canopy(false);
  // Tie both uprights and the hatch saddle into the feet below the drum.
  // Fixed joints share one draw and stay off the tumbler's rotation pivot.
  const rails = [
    new THREE.BoxGeometry(10.7, .34, .45).translate(2, .34, -1.95),
    new THREE.BoxGeometry(9.6, .34, .45).translate(1.5, .34, 1.85),
    new THREE.BoxGeometry(2.35, .34, 2.1).translate(5.25, 1, 1.25),
    new THREE.BoxGeometry(.4, .58, 3.95).translate(5.25, .64, -.1),
    new THREE.BoxGeometry(10.1, .19, .24).translate(3, 6.42, -3.1),
  ];
  function brace(a, b, radius) {
    const axis = b.clone().sub(a);
    const tube = new THREE.CylinderGeometry(radius, radius, axis.length(), 6);
    const center = a.clone().lerp(b, .5);
    rails.push(tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()))
      .translate(center.x, center.y, center.z));
  }
  for (const x of [-1.85, 7.35]) {
    const crown = new THREE.Vector3(x, 6.42, -3.1);
    brace(new THREE.Vector3(x, .34, -1.95), crown, .145);
    brace(crown, new THREE.Vector3(x, 5.8, -.08), .095);
    brace(crown, new THREE.Vector3(x, 5.8, -6.12), .095);
  }
  for (const x of [-3, 3]) brace(new THREE.Vector3(x, .62, 1.98), new THREE.Vector3(0, .98, 3), .15);
  brace(new THREE.Vector3(7.35, .34, -1.95), new THREE.Vector3(6.11, 1, 1.89), .16);
  group.add(new THREE.Mesh(mergeCompatibleGeometries(rails), mat(0x63717a, { metalness: .65, roughness: .45 })));
  for (const rail of rails) rail.dispose();
  const shell = canopy(true);
  shell.visible = false;

  // Hasp's hatch was buried inside the barrel. Keep the whole leaning pose
  // on its starboard side, inside the same hull footprint.
  const glass = vessel([
    [0, -1.2, GASKET], [1.23, -1.2, GASKET], [1.25, 0, STEEL], [1.18, .12, BRASS],
    [1, .12, RIM], [.93, 0, GASKET], [0, 0, 0x071014],
  ], 12);
  glass.position.set(5.25, 2.35, 1.25);
  group.add(glass);
  const figure = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), mat(0xc4a574, { roughness: 0.7 }));
  head.position.y = 0.55;
  const torso = box(0.55, 0.7, 0.32, 0x1c2430);
  torso.position.y = -0.05;
  const cap = box(0.5, 0.12, 0.5, 0xc4553a);
  cap.position.y = 0.9;
  figure.add(head, torso, cap);
  figure.position.copy(glass.position);
  figure.position.y += .2;
  group.add(figure);

  const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 1.1, 8), mat(0x3c4650));
  vent.position.set(-7.2, 2.4, 0);
  group.add(vent);
  // Steam spreads as it rises and disappears before the open rim.
  const plume = new THREE.CylinderGeometry(.89, .21, 3.2, 8, 5, true);
  const points = plume.attributes.position;
  const mist = new Float32Array(points.count * 4);
  for (let i = 0; i < points.count; i++) {
    const t = plume.attributes.uv.getY(i);
    points.setX(i, points.getX(i) - t * t * .68);
    mist.set([1, 1, 1, Math.min(1, 6 * t) * (1 - t) ** 2], i * 4);
  }
  plume.setAttribute('color', new THREE.BufferAttribute(mist, 4));
  const puff = new THREE.Mesh(plume,
    mat(0xe8fbff, { transparent: true, opacity: .5, depthWrite: false, emissive: 0x9fd4e0, emissiveIntensity: .4 }));
  puff.material.vertexColors = true;
  puff.position.set(-7.2, 4.6, 0);
  group.add(puff);

  const spark = new THREE.Mesh(
    new THREE.TorusGeometry(0.4, 0.05, 6, 16),
    mat(0xfff6d0, { emissive: 0xfff6d0, emissiveIntensity: 2, transparent: true, opacity: 0 }),
  );
  spark.rotation.x = Math.PI / 2;
  spark.visible = false;
  spark.position.set(C.mast.x, 9.2, C.mast.z + 1);
  group.add(spark);

  // The Forge mount freezes descendants after this driver binds. Keep only
  // local pose writers live. Ribs, hems, print and claw ride their pivots.
  for (const part of [tumbler, ...whites, whip, blue, boatPivot, arm, puff, spark, figure]) {
    part.userData.animated = true;
  }
  root.add(group);
  const cloth = blue.geometry.attributes.position;
  const clothBase = cloth.array.slice();
  const print = boat.geometry.attributes.position;
  const printBase = print.array.slice();
  let retired = false;
  // R046 derivation gates: each keys only on the inputs its writer below
  // consumes (reduced collapses time/flag/turn — under reduced motion the
  // positions are static). A clean gate skips the vertex rewrite, the
  // needsUpdate bump and computeVertexNormals; matrices stay unconditional.
  // NaN gate times never match, so a non-finite clock always rewrites.
  let sheetsGateTime = NaN, sheetsGateReduced = false;
  let clothGateTime = NaN, clothGateReduced = false, clothGateOpen = false;
  let printGateTime = NaN, printGateReduced = false, printGateOpen = false, printGateTurn = NaN;

  return {
    update(live, _now, a11y, state) {
      if (retired) return;
      const valid = live?.id === id && live.occupantGeneration === life && live.alive !== false
        && isSecondRinse(live) && state?.entities?.get(id) === live;
      if (!valid) return;
      const frame = secondRinsePresentation(state, live);
      const simTime = worldNowFor(state);
      const reduced = a11y?.reducedMotion === true;
      if (!reduced) tumbler.rotation.x = simTime * Math.PI * 2 / 2.6;
      const sheetsDirty = !(reduced === sheetsGateReduced
        && (reduced || (Number.isFinite(simTime) && Object.is(simTime, sheetsGateTime))));
      whites.forEach((sheet, i) => {
        const luff = reduced ? 0 : Math.sin(simTime * (1.1 + i * 0.17) + i) * 0.16;
        sheet.rotation.z = luff;
        if (!sheetsDirty) return;
        const points = sheet.geometry.attributes.position, base = sheet.userData.clothBase;
        for (let j = 0; j < points.count; j++) {
          const x = base[j * 3], y = base[j * 3 + 1];
          const free = Math.sin((x / C.sheetAcross + 0.5) * Math.PI);
          points.array[j * 3 + 2] = free * (0.5 + 0.55 * Math.sin(x * 0.8 + y * 0.1 + (reduced ? i : simTime * 1.2 + i)));
        }
        points.needsUpdate = true;
        sheet.geometry.computeVertexNormals();
      });
      if (sheetsDirty) { sheetsGateReduced = reduced; sheetsGateTime = simTime; }
      const flag = frame?.flag || 'open';
      const angle = whipAngle(simTime, flag);
      if (flag === 'open') {
        blue.visible = true;
        leader.visible = true;
        pin.visible = true;
        blue.position.z = C.sheetLead + C.sheetAlong / 2;
        whip.rotation.y = -angle;
        blue.rotation.x = Math.PI / 2;
        boatPivot.rotation.z = 0;
        arm.rotation.z = 0;
      } else if (flag === 'crooked') {
        blue.visible = true;
        leader.visible = true;
        pin.visible = false;
        const age = frame?.clapAt == null ? 1 : Math.min(1, (simTime - frame.clapAt) / 0.4);
        blue.position.z = C.sheetLead + C.sheetAlong / 2;
        whip.rotation.y = 0;
        blue.rotation.x = Math.PI / 2 + 0.6 * age;
        boatPivot.rotation.z = Math.PI * age;
        arm.rotation.z = -0.8 * age;
      } else {
        const age = frame?.cutAt == null ? 1 : Math.min(1, (simTime - frame.cutAt) / 0.8);
        blue.visible = age < 1;
        blue.position.z = C.sheetLead + C.sheetAlong / 2 + age * 28;
        leader.visible = age < 1;
        pin.visible = false;
        whip.rotation.y = 0;
        // a cut mid-clap must not inherit the crooked pose — the cut frame hangs the boat normal
        boatPivot.rotation.z = 0;
        arm.rotation.z = 0;
      }
      const openFlag = flag === 'open';
      const clothDirty = !(reduced === clothGateReduced
        && (reduced || (Number.isFinite(simTime) && Object.is(simTime, clothGateTime) && openFlag === clothGateOpen)));
      if (clothDirty) {
        for (let i = 0; i < cloth.count; i++) {
          const x = clothBase[i * 3], y = clothBase[i * 3 + 1];
          const loose = (C.sheetAlong / 2 - y) / C.sheetAlong;
          cloth.array[i * 3 + 2] = reduced ? 0 : Math.sin(y * 0.28 + x * 0.16 - simTime * 4) * loose * (flag === 'open' ? 0.6 : 0.12);
        }
        cloth.needsUpdate = true;
        blue.geometry.computeVertexNormals();
        clothGateReduced = reduced; clothGateTime = simTime; clothGateOpen = openFlag;
      }
      // The printed boat follows the fabric, including its turned-over saved orientation.
      const pc = Math.cos(boatPivot.rotation.z), ps = Math.sin(boatPivot.rotation.z);
      const printDirty = !(reduced === printGateReduced
        && (reduced || (Number.isFinite(simTime) && Object.is(simTime, printGateTime) && openFlag === printGateOpen
          && Object.is(boatPivot.rotation.z, printGateTurn))));
      if (printDirty) {
        for (let i = 0; i < print.count; i++) {
          const bx = printBase[i * 3] * 1.65, by = printBase[i * 3 + 2] * 1.65;
          const x = bx * pc - by * ps, y = bx * ps + by * pc;
          const loose = (C.sheetAlong / 2 - y) / C.sheetAlong;
          const displacement = reduced ? 0 : Math.sin(y * 0.28 + x * 0.16 - simTime * 4) * loose * (flag === 'open' ? 0.6 : 0.12);
          print.array[i * 3 + 1] = -displacement / 1.65;
        }
        print.needsUpdate = true;
        boat.geometry.computeVertexNormals();
        printGateReduced = reduced; printGateTime = simTime; printGateOpen = openFlag;
        printGateTurn = boatPivot.rotation.z;
      }
      const puffAge = reduced ? 0.4 : (0.35 + 0.25 * Math.sin(simTime * 5.4));
      puff.scale.y = 0.4 + puffAge;
      puff.position.y = 3.6 + puffAge;
      const soap = frame?.clapAt == null ? 0 : Math.max(0, 1 - (simTime - frame.clapAt) / 2);
      shell.material.opacity = (reduced ? 0.4 : 1) * 0.45 * soap;
      shell.visible = shell.material.opacity > 0;
      const sparkAge = frame?.clapAt == null || flag !== 'crooked' ? 0 : Math.max(0, 1 - (simTime - frame.clapAt) / 0.16);
      spark.material.opacity = sparkAge;
      spark.visible = sparkAge > 0;
      spark.scale.setScalar(0.4 + (1 - sparkAge) * 3);
      const lean = flag === 'open' ? 0 : 0.12;
      figure.rotation.z = lean;
    },
    dispose() {
      if (retired) return;
      retired = true;
      group.removeFromParent();
      group.traverse((node) => {
        node.geometry?.dispose?.();
        if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose?.());
        else node.material?.dispose?.();
      });
    },
  };
}
