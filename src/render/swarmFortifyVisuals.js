import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../data/foundryHall.js';
import { SWARM_FLOOR_WALL_GUN_RISE_S } from '../data/swarmFloor.js';

// Four finite hardware silhouettes. Resources belong to the shared visual cache, so retiring one
// structure cannot dispose geometry or materials still used by the next wave's structures.
const resources = new Map();
const colors = {
  gravity_beacon: 0x68beec,
  repulsor_pylon: 0xe89b28,
  tesla_pair: 0x8acbd1,
  kinetic_turret: 0xd8c8a2,
  reflector_fin: 0x9fd3e8,
};

function shared(resource) {
  resource.dispose = () => {};
  return resource;
}

function material(name, color, emissiveIntensity = 0) {
  return shared(stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name, color, metalness: 0.65, roughness: 0.43,
    emissive: color, emissiveIntensity,
  }), SHARED_MATERIAL_ROLE.HULL));
}

function plate(radius, depth, sides = 8, bevel = 0.025) {
  const outline = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const angle = (i + 0.5) * (Math.PI * 2 / sides);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) outline.moveTo(x, y);
    else outline.lineTo(x, y);
  }
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, {
    depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel,
    bevelSegments: 1, steps: 1,
  }).rotateX(-Math.PI / 2).translate(0, -depth / 2, 0);
}

function extrudeProfile(points, depth, { bevel = 0.015, bevelThickness = bevel, segments = 1 } = {}) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness,
    bevelSegments: segments, steps: 1,
  }).translate(0, 0, -depth / 2);
}

function bevelBox(w, h, d, bevel = 0.016) {
  const b = Math.min(bevel, w * 0.42, h * 0.42, d * 0.42);
  const hw = Math.max(0.002, w / 2 - b);
  const hh = Math.max(0.002, h / 2 - b);
  const coreD = Math.max(0.004, d - b * 2);
  return extrudeProfile([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]], coreD, { bevel: b });
}

function chamferPlateXY(w, h, cut, depth, bevel = 0.014) {
  const b = Math.min(bevel, depth * 0.4);
  const hw = Math.max(0.004, w / 2 - b);
  const hh = Math.max(0.004, h / 2 - b);
  const c = Math.min(cut, hw * 0.65, hh * 0.65);
  const coreD = Math.max(0.004, depth - b * 2);
  return extrudeProfile([
    [-hw + c, -hh], [hw - c, -hh], [hw, -hh + c], [hw, hh - c],
    [hw - c, hh], [-hw + c, hh], [-hw, hh - c], [-hw, -hh + c],
  ], coreD, { bevel: b });
}

function gearRing(innerR, outerR, teeth, depth, { toothFrac = 0.44, bevel = 0.01 } = {}) {
  const shape = new THREE.Shape();
  const rootR = outerR - Math.min(0.055, (outerR - innerR) * 0.36);
  const step = Math.PI * 2 / teeth;
  const halfTooth = step * toothFrac * 0.5;
  const taper = halfTooth * 0.72;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts = [
      [a - halfTooth, rootR],
      [a - taper, outerR],
      [a + taper, outerR],
      [a + halfTooth, rootR],
    ];
    for (let j = 0; j < pts.length; j++) {
      const px = Math.cos(pts[j][0]) * pts[j][1];
      const py = Math.sin(pts[j][0]) * pts[j][1];
      if (i === 0 && j === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
  }
  shape.closePath();
  const hole = new THREE.Path();
  const holeSegs = Math.max(16, teeth * 2);
  for (let i = 0; i < holeSegs; i++) {
    const a = -i * Math.PI * 2 / holeSegs;
    const px = Math.cos(a) * innerR;
    const py = Math.sin(a) * innerR;
    if (i === 0) hole.moveTo(px, py);
    else hole.lineTo(px, py);
  }
  hole.closePath();
  shape.holes.push(hole);
  const b = Math.min(bevel, depth * 0.38);
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, depth - b * 2),
    bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1, steps: 1,
  }).rotateX(-Math.PI / 2).translate(0, -(depth - b * 2) / 2, 0);
}

function ringArc(innerR, outerR, startAngle, endAngle, depth, { segments = 6, bevel = 0.012 } = {}) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i++) {
    const a = startAngle + (endAngle - startAngle) * (i / segments);
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segments; i >= 0; i--) {
    const a = startAngle + (endAngle - startAngle) * (i / segments);
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();
  const b = Math.min(bevel, depth * 0.35);
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, depth - b * 2),
    bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1, steps: 1,
  }).rotateX(-Math.PI / 2).translate(0, -(depth - b * 2) / 2, 0);
}

function hollowRing(innerR, outerR, depth, { segments = 20, bevel = 0.012 } = {}) {
  const shape = new THREE.Shape();
  for (let i = 0; i < segments; i++) {
    const a = i * Math.PI * 2 / segments;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const hole = new THREE.Path();
  for (let i = 0; i < segments; i++) {
    const a = -i * Math.PI * 2 / segments;
    const x = Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);
  const b = Math.min(bevel, depth * 0.35);
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, depth - b * 2),
    bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1, steps: 1,
  }).rotateX(-Math.PI / 2).translate(0, -(depth - b * 2) / 2, 0);
}

function addPedestal(add, legCount, { angleOffset = 0, legReach = 0.81, collarTeeth = 12, collarOuter = 0.44, collarFamily = 1, seatRadius = 0.33 } = {}) {
  // Stepped armored octagonal base, recessed bearing waist, toothed clockwork slewing ring.
  add(0, plate(0.55, 0.14, 8, 0.022), { y: 0.01 });
  add(0, new THREE.CylinderGeometry(0.32, 0.39, 0.15, 12), { y: 0.135 });
  add(collarFamily, gearRing(0.30, collarOuter, collarTeeth, 0.068, { bevel: 0.01 }), { y: 0.195 });
  add(collarFamily, plate(seatRadius, 0.056, 12, 0.014), { y: 0.255 });
  add(0, plate(0.28, 0.04, 8, 0.01), { y: 0.285 });

  // Splayed load-bearing legs tying the collar down into chamfered anchor footpads (bottom y = -0.175).
  const legProfile = [
    [0.24, 0.18], [0.40, 0.18], [legReach - 0.04, -0.05], [legReach + 0.02, -0.09],
    [legReach - 0.04, -0.125], [0.50, -0.09], [0.24, -0.06],
  ];
  const strapProfile = [
    [0.32, 0.205], [0.44, 0.19], [legReach - 0.02, -0.03], [legReach - 0.07, -0.065],
    [0.39, 0.145], [0.32, 0.155],
  ];
  for (let i = 0; i < legCount; i++) {
    const a = angleOffset + i * Math.PI * 2 / legCount;
    const ry = -a;
    add(0, extrudeProfile(legProfile, 0.165, { bevel: 0.016 }), { ry });
    add(1, extrudeProfile(strapProfile, 0.065, { bevel: 0.008 }), { ry });
    add(1, plate(0.145, 0.055, 8, 0.016), { x: Math.cos(a) * legReach, y: -0.131, z: Math.sin(a) * legReach, ry });
    add(0, plate(0.068, 0.036, 6, 0.008), { x: Math.cos(a) * legReach, y: -0.086, z: Math.sin(a) * legReach, ry });
  }
}

function makeHardware(deviceId) {
  const groups = [[], [], []];
  const add = (family, geometry, opts = {}) => {
    if (opts.rx) geometry.rotateX(opts.rx);
    if (opts.rz) geometry.rotateZ(opts.rz);
    if (opts.ry) geometry.rotateY(opts.ry);
    geometry.translate(opts.x || 0, opts.y || 0, opts.z || 0);
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    groups[family].push(part);
    if (part !== geometry) geometry.dispose();
  };

  if (deviceId === 'reflector_fin') {
    // OBB collider spans hx ≈ 0.943, hz ≈ 0.332; +Z is the working mirror plane,
    // -Z is the heavy buttressed armored backing. Bottom footplane stays at y = -0.21.
    // Core structural hull & recessed mirror pocket behind +Z.
    add(0, bevelBox(1.80, 0.28, 0.42, 0.022), { y: 0.22, z: -0.07 });
    add(0, bevelBox(1.74, 0.26, 0.18, 0.014), { y: 0.225, z: 0.185 });
    // Chamfered top armored deck & split hatch plates (readable overhead in play view).
    add(0, chamferPlateXY(1.84, 0.41, 0.065, 0.052, 0.014), { y: 0.372, z: -0.08, rx: -Math.PI / 2 });
    for (const side of [-1, 1]) {
      add(0, bevelBox(0.68, 0.036, 0.25, 0.011), { x: side * 0.44, y: 0.402, z: -0.10 });
      add(1, bevelBox(0.72, 0.018, 0.036, 0.006), { x: side * 0.44, y: 0.402, z: 0.07 });
      add(1, bevelBox(0.044, 0.024, 0.27, 0.007), { x: side * 0.80, y: 0.404, z: -0.09 });
      // Dark outer armored end bumpers capping the slab sides.
      add(0, bevelBox(0.058, 0.27, 0.50, 0.014), { x: side * 0.905, y: 0.225, z: 0.0 });
    }
    add(1, bevelBox(0.06, 0.028, 0.32, 0.008), { y: 0.406, z: -0.07 });
    // Rear deck seam bar & corner lifting lugs.
    add(1, bevelBox(1.66, 0.026, 0.038, 0.008), { y: 0.408, z: -0.25 });

    // Heavy sloped -Z armored backing spine (extruded side profile: local X = +Z world).
    const spineProfile = [
      [-0.275, 0.08], [-0.14, 0.08], [-0.14, 0.415], [-0.24, 0.415], [-0.305, 0.32], [-0.305, 0.14],
    ];
    add(0, extrudeProfile(spineProfile, 1.72, { bevel: 0.012 }), { y: 0.01, ry: -Math.PI / 2 });
    // Lower rear bumper beam along -Z.
    add(0, bevelBox(1.78, 0.068, 0.075, 0.014), { y: 0.095, z: -0.295 });
    add(1, bevelBox(1.68, 0.026, 0.036, 0.007), { y: 0.098, z: -0.322 });

    // Five sloped rear buttress ribs / gussets with machined spine caps on -Z.
    const ribProfile = [
      [-0.21, 0.07], [-0.325, 0.07], [-0.325, 0.16], [-0.26, 0.405], [-0.19, 0.405],
    ];
    const ribCapProfile = [
      [-0.332, 0.075], [-0.332, 0.165], [-0.268, 0.415], [-0.236, 0.415], [-0.304, 0.165], [-0.304, 0.075],
    ];
    for (const rxPos of [-0.72, -0.36, 0, 0.36, 0.72]) {
      add(0, extrudeProfile(ribProfile, 0.072, { bevel: 0.01 }), { x: rxPos, y: 0.01, ry: -Math.PI / 2 });
      add(1, extrudeProfile(ribCapProfile, 0.04, { bevel: 0.006 }), { x: rxPos, y: 0.01, ry: -Math.PI / 2 });
    }
    // Recessed industrial heat-vent louver slats between the buttresses on -Z.
    for (const bx of [-0.54, -0.18, 0.18, 0.54]) {
      add(0, bevelBox(0.24, 0.18, 0.028, 0.006), { x: bx, y: 0.245, z: -0.305 });
      for (const ly of [0.19, 0.245, 0.30]) {
        add(1, new THREE.BoxGeometry(0.22, 0.018, 0.03), { x: bx, y: ly, z: -0.312, rx: -0.38 });
      }
    }

    // +Z working mirror aperture: framed machined retention bezels, clamps, and escapement ticks.
    add(1, bevelBox(1.86, 0.062, 0.125, 0.015), { y: 0.082, z: 0.282 }); // lower sill ledge (+Z max ~0.345)
    add(0, bevelBox(1.86, 0.070, 0.135, 0.014), { y: 0.378, z: 0.18 }); // upper brow housing
    add(0, bevelBox(1.84, 0.034, 0.058, 0.009), { y: 0.345, z: 0.305 }); // slim front upper lip
    for (const side of [-1, 1]) {
      // Side retention cheeks framing the mirror plane.
      add(1, bevelBox(0.105, 0.305, 0.115, 0.015), { x: side * 0.865, y: 0.225, z: 0.278 });
      // Corner clamp brackets biting over the mirror perimeter (stays legible when shielded).
      for (const cy of [0.118, 0.33]) {
        add(1, bevelBox(0.11, 0.058, 0.054, 0.01), { x: side * 0.80, y: cy, z: 0.316 });
      }
    }
    // Three wide structural retention clamps (replacing dense grille ticks) so +Z reads as one clean mirror plane.
    for (const tx of [-0.62, 0.62]) {
      add(1, bevelBox(0.088, 0.044, 0.042, 0.009), { x: tx, y: 0.114, z: 0.314 });
      add(1, bevelBox(0.088, 0.042, 0.042, 0.009), { x: tx, y: 0.336, z: 0.314 });
    }
    for (const ex of [-0.62, 0, 0.62]) {
      add(1, new THREE.BoxGeometry(0.072, 0.026, 0.094), { x: ex, y: 0.376, z: 0.258, rx: 0.62 });
    }

    // Group 2: continuous working mirror face on +Z plus angled top optical strip for overhead play pitch.
    add(2, bevelBox(1.66, 0.224, 0.046, 0.011), { y: 0.225, z: 0.292 });
    add(2, bevelBox(1.60, 0.076, 0.028, 0.008), { y: 0.225, z: 0.318 });
    add(2, new THREE.BoxGeometry(1.66, 0.028, 0.09), { y: 0.366, z: 0.252, rx: 0.62 });

    // Braced stanchion feet & underside keel tying the buttressed spine down to y = -0.21.
    add(0, bevelBox(1.42, 0.09, 0.20, 0.015), { y: 0.04, z: -0.04 });
    const legAFrame = [
      [0.14, 0.08], [-0.18, 0.08], [-0.24, -0.15], [0.16, -0.15],
    ];
    const rearBrace = [
      [-0.17, 0.08], [-0.25, 0.08], [-0.285, -0.155], [-0.215, -0.155],
    ];
    for (const side of [-1, 1]) {
      const fx = side * 0.64;
      add(0, extrudeProfile(legAFrame, 0.16, { bevel: 0.015 }), { x: fx, ry: -Math.PI / 2 });
      add(1, extrudeProfile(rearBrace, 0.22, { bevel: 0.01 }), { x: fx, ry: -Math.PI / 2 });
      add(1, bevelBox(0.15, 0.235, 0.096, 0.009), { x: fx, y: -0.0475, z: 0.19 });
      add(1, chamferPlateXY(0.36, 0.56, 0.06, 0.052, 0.012), { x: fx, y: -0.184, z: -0.02, rx: -Math.PI / 2 });
      for (const bx of [-0.11, 0.11]) {
        for (const bz of [-0.22, 0.19]) {
          add(0, new THREE.CylinderGeometry(0.024, 0.028, 0.032, 6), { x: fx + bx, y: -0.144, z: bz });
        }
      }
    }
  } else if (deviceId === 'gravity_beacon') {
    // Heavy captured center: 3-leg anchored cradle, dark induction bowl, 3 OUTER containment vise jaws
    // hugging BELOW/OUTSIDE the ring plane so the glowing torus stays 100% unbroken around a gleaming steel core.
    addPedestal(add, 3, { legReach: 0.81, collarTeeth: 12, collarOuter: 0.42, collarFamily: 0, seatRadius: 0.30 });
    // Deep dark recessed induction well under the sphere & ring.
    add(0, new THREE.CylinderGeometry(0.49, 0.37, 0.16, 12), { y: 0.32 });
    add(0, hollowRing(0.32, 0.54, 0.11, { segments: 18, bevel: 0.014 }), { y: 0.42 });

    // Three heavy outer C-buttress jaws & steel clamp shoes tucked strictly OUTSIDE/BELOW r=0.49 (torus outer ≈ 0.483).
    const yokeArm = [
      [0.37, 0.24], [0.57, 0.26], [0.64, 0.44], [0.62, 0.56],
      [0.51, 0.56], [0.50, 0.44], [0.43, 0.35],
    ];
    const clampShoe = [
      [0.50, 0.46], [0.635, 0.46], [0.615, 0.60], [0.505, 0.59],
    ];
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      const ry = -a;
      add(0, extrudeProfile(yokeArm, 0.15, { bevel: 0.014 }), { ry });
      add(1, extrudeProfile(clampShoe, 0.17, { bevel: 0.011 }), { ry });
      add(1, bevelBox(0.068, 0.13, 0.16, 0.01), {
        x: Math.cos(a) * 0.615, y: 0.42, z: Math.sin(a) * 0.615, ry,
      });
      // Broken heavy outer containment shroud arcs strictly outside the unbroken emitter ring.
      const arcStart = a + 0.30;
      const arcEnd = a + Math.PI * 2 / 3 - 0.30;
      add(0, ringArc(0.495, 0.59, arcStart, arcEnd, 0.13, { segments: 7, bevel: 0.012 }), { y: 0.46 });
      add(1, ringArc(0.52, 0.575, arcStart + 0.10, arcEnd - 0.10, 0.036, { segments: 7, bevel: 0.007 }), { y: 0.538 });
    }

    // Group 1: clean gleaming faceted steel core sitting proudly inside the unbroken halo (no dark cap/belt).
    const core = new THREE.IcosahedronGeometry(0.265, 1);
    core.scale(1, 0.80, 1);
    add(1, core, { y: 0.545 });

    // Group 2: 100% unbroken glowing induction torus cleanly visible from all overhead angles.
    add(2, new THREE.TorusGeometry(0.415, 0.068, 8, 24), { y: 0.54, rx: Math.PI / 2 });
  } else if (deviceId === 'repulsor_pylon') {
    // Outward-facing split pressure head: 4 braced radial pistons driving twin flared split jaws
    // around a heavy capped central capacitor drum.
    addPedestal(add, 4, { legReach: 0.80, collarTeeth: 12, collarOuter: 0.44 });
    // Central armored pressure drum with compression collars and solid dark cruciform cap.
    add(0, plate(0.27, 0.56, 8, 0.018), { y: 0.52 });
    add(1, gearRing(0.21, 0.345, 8, 0.06, { bevel: 0.01 }), { y: 0.40 });
    add(1, gearRing(0.21, 0.345, 8, 0.06, { bevel: 0.01 }), { y: 0.66 });
    add(0, plate(0.30, 0.085, 8, 0.018), { y: 0.825 });
    add(1, bevelBox(0.56, 0.044, 0.075, 0.01), { y: 0.868 });
    add(1, bevelBox(0.075, 0.044, 0.56, 0.01), { y: 0.868 });
    add(0, new THREE.CylinderGeometry(0.095, 0.115, 0.06, 8), { y: 0.88 });

    // Four cardinal split pressure-shoe blast heads aligned with the 4 outrigger legs.
    const jawProfile = [
      [-0.12, -0.21], [0.05, -0.23], [0.115, -0.17], [0.115, 0.17], [0.05, 0.23], [-0.12, 0.21],
    ];
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ry = -a;
      // Twin radial piston struts linking core to recessed pressure throat backing.
      for (const py of [0.40, 0.66]) {
        add(1, new THREE.CylinderGeometry(0.056, 0.066, 0.28, 8), {
          x: ca * 0.33, y: py, z: sa * 0.33, ry, rz: -Math.PI / 2,
        });
      }
      add(0, bevelBox(0.16, 0.41, 0.26, 0.015), { x: ca * 0.41, y: 0.54, z: sa * 0.41, ry });

      // Twin splayed cheek jaws pulled slightly back and wider so they frame without occluding the emitters.
      for (const side of [-1, 1]) {
        const tx = -sa * side * 0.19;
        const tz = ca * side * 0.19;
        const bx = ca * 0.50 + tx;
        const bz = sa * 0.50 + tz;
        add(1, extrudeProfile(jawProfile, 0.062, { bevel: 0.01 }), {
          x: bx, y: 0.54, z: bz, ry: ry - side * 0.44,
        });
        add(0, bevelBox(0.14, 0.30, 0.04, 0.008), {
          x: ca * 0.46 - sa * side * 0.185, y: 0.535, z: sa * 0.46 + ca * side * 0.185,
          ry: ry - side * 0.44,
        });

        // Group 2: twin proud outward-facing amber split pressure pads + wide top-raked chevron lips.
        add(2, bevelBox(0.125, 0.39, 0.122, 0.014), {
          x: ca * 0.55 - sa * side * 0.088, y: 0.54, z: sa * 0.55 + ca * side * 0.088, ry,
        });
        add(2, new THREE.BoxGeometry(0.24, 0.056, 0.122), {
          x: ca * 0.545 - sa * side * 0.088, y: 0.748, z: sa * 0.545 + ca * side * 0.088, ry, rz: -0.56,
        });
      }
      // Subtle recessed dark splitter groove seated behind the twin proud pads for a true split-head seam.
      add(0, bevelBox(0.06, 0.36, 0.046, 0.008), { x: ca * 0.525, y: 0.54, z: sa * 0.525, ry });
    }
  } else if (deviceId === 'tesla_pair') {
    // Spawned at rot=0 with no partner vector or angle in live play (swarmFortify.js), so use a
    // heavy 360°-honest dual-ringed spark-gap crown with 4 cardinal swept contact horns: one horn
    // always opposes the partner cleanly across the gap without mis-aiming in any socket/arena.
    addPedestal(add, 4, { angleOffset: Math.PI / 4, legReach: 0.79, collarTeeth: 10, collarOuter: 0.45 });

    // Ribbed central transformer core & machined HV insulator stack.
    add(0, new THREE.CylinderGeometry(0.24, 0.28, 0.20, 10), { y: 0.38 });
    add(1, gearRing(0.19, 0.35, 12, 0.058, { bevel: 0.01 }), { y: 0.45 });
    add(0, new THREE.CylinderGeometry(0.185, 0.20, 0.44, 10), { y: 0.68 });
    add(1, hollowRing(0.18, 0.33, 0.052, { segments: 12, bevel: 0.01 }), { y: 0.61 });
    add(1, hollowRing(0.18, 0.30, 0.048, { segments: 12, bevel: 0.01 }), { y: 0.74 });
    add(0, plate(0.24, 0.072, 8, 0.015), { y: 0.89 });
    add(1, hollowRing(0.11, 0.21, 0.046, { segments: 12, bevel: 0.009 }), { y: 0.945 });

    // Dual-ringed mechanical spark-gap crown (dark/steel so gravity_beacon keeps the sole glowing halo).
    add(0, hollowRing(0.38, 0.50, 0.095, { segments: 16, bevel: 0.012 }), { y: 0.52 });
    add(1, gearRing(0.41, 0.52, 16, 0.036, { toothFrac: 0.38, bevel: 0.008 }), { y: 0.576 });
    add(0, hollowRing(0.40, 0.545, 0.078, { segments: 16, bevel: 0.011 }), { y: 0.825 });
    add(1, hollowRing(0.425, 0.57, 0.042, { segments: 16, bevel: 0.008 }), { y: 0.874 });

    // Diagonal struts & upper cross-spokes directly above the 4 splayed legs, leaving cardinal bays open.
    const strutProfile = [
      [0.34, 0.46], [0.47, 0.46], [0.55, 0.72], [0.54, 0.86],
      [0.44, 0.86], [0.44, 0.72], [0.36, 0.54],
    ];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ry = -a;
      add(0, extrudeProfile(strutProfile, 0.078, { bevel: 0.01 }), { ry });
      add(1, bevelBox(0.082, 0.06, 0.115, 0.009), { x: ca * 0.515, y: 0.69, z: sa * 0.515, ry });
      add(0, bevelBox(0.28, 0.054, 0.068, 0.009), { x: ca * 0.32, y: 0.83, z: sa * 0.32, ry });
    }

    // Four cardinal swept bus-bar contact horns & proud outward horizontal spark-tip electrodes (r <= 0.97).
    const hornProfile = [
      [0.20, 0.39], [0.49, 0.41], [0.66, 0.52], [0.79, 0.71],
      [0.79, 0.805], [0.63, 0.805], [0.58, 0.72], [0.47, 0.56], [0.20, 0.53],
    ];
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ry = -a;
      add(0, extrudeProfile(hornProfile, 0.11, { bevel: 0.012 }), { ry });
      add(1, bevelBox(0.18, 0.055, 0.19, 0.01), { x: ca * 0.705, y: 0.73, z: sa * 0.705, ry });
      add(1, bevelBox(0.42, 0.056, 0.088, 0.009), { x: ca * 0.41, y: 0.83, z: sa * 0.41, ry });
      add(1, bevelBox(0.07, 0.15, 0.18, 0.009), { x: ca * 0.60, y: 0.855, z: sa * 0.60, ry });
      for (const side of [-1, 1]) {
        add(1, bevelBox(0.23, 0.08, 0.036, 0.007), {
          x: ca * 0.735 - sa * side * 0.088, y: 0.865, z: sa * 0.735 + ca * side * 0.088, ry,
        });
      }
      // Group 2: unoccluded horizontal contact electrode resting above the horn saddle + arc ball tip.
      add(2, new THREE.CylinderGeometry(0.056, 0.066, 0.27, 10), {
        x: ca * 0.76, y: 0.88, z: sa * 0.76, ry, rz: -Math.PI / 2,
      });
      add(2, new THREE.SphereGeometry(0.074, 10, 8), { x: ca * 0.895, y: 0.88, z: sa * 0.895 });
    }

    // Small central spark exciter bead anchoring the 4-point cross without mimicking gravity_beacon's orb.
    add(2, new THREE.CylinderGeometry(0.105, 0.12, 0.12, 10), { y: 1.00 });
    const exciterCap = new THREE.SphereGeometry(0.105, 10, 6);
    exciterCap.scale(1, 0.55, 1);
    add(2, exciterCap, { y: 1.06 });
  } else {
    // Kinetic turret (+X forward muzzle): toothed slewing ring, trunnion pivot yoke,
    // stepped breech receiver, heavy rear counterweight, twin feed drums, jacketed barrel & muzzle brake.
    addPedestal(add, 4, { angleOffset: Math.PI / 4, legReach: 0.80, collarTeeth: 16, collarOuter: 0.49 });
    // Turret raceway skirt under the trunnion yoke.
    add(0, new THREE.CylinderGeometry(0.41, 0.48, 0.14, 16), { y: 0.30 });

    // Twin A-frame trunnion pivot ears & protruding horizontal hinge axle.
    const earProfile = [
      [-0.28, 0.31], [0.18, 0.31], [0.09, 0.64], [-0.04, 0.69], [-0.18, 0.64],
    ];
    for (const side of [-1, 1]) {
      add(1, extrudeProfile(earProfile, 0.072, { bevel: 0.011 }), { z: side * 0.255 });
      add(0, new THREE.CylinderGeometry(0.062, 0.068, 0.045, 8), { x: -0.04, y: 0.585, z: side * 0.35, rx: Math.PI / 2 });
    }
    add(1, new THREE.CylinderGeometry(0.105, 0.105, 0.66, 12), { x: -0.04, y: 0.585, rx: Math.PI / 2 });

    // Breech receiver & heavy stepped rear counterweight bustle (-X tail vs +X muzzle).
    add(0, bevelBox(0.56, 0.29, 0.42, 0.022), { x: -0.08, y: 0.59 });
    add(1, bevelBox(0.42, 0.068, 0.34, 0.014), { x: -0.10, y: 0.732 });
    const bustleProfile = [
      [-0.30, 0.44], [-0.57, 0.46], [-0.63, 0.58], [-0.55, 0.71], [-0.30, 0.72],
    ];
    add(0, extrudeProfile(bustleProfile, 0.48, { bevel: 0.02 }), { y: 0 });
    add(1, bevelBox(0.068, 0.062, 0.44, 0.011), { x: -0.635, y: 0.525 });

    // Twin flank ammo drums with armored end caps and angled feed chutes entering the breech.
    for (const side of [-1, 1]) {
      add(1, new THREE.CylinderGeometry(0.185, 0.185, 0.165, 14), { x: -0.20, y: 0.565, z: side * 0.415, rx: Math.PI / 2 });
      add(0, new THREE.CylinderGeometry(0.132, 0.132, 0.185, 12), { x: -0.20, y: 0.565, z: side * 0.415, rx: Math.PI / 2 });
      add(1, new THREE.CylinderGeometry(0.048, 0.048, 0.21, 8), { x: -0.20, y: 0.565, z: side * 0.415, rx: Math.PI / 2 });
      add(1, bevelBox(0.18, 0.115, 0.21, 0.012), { x: -0.15, y: 0.62, z: side * 0.27 });
    }

    // Underslung recoil cradle, twin recoil rails, jacketed barrel & flanged muzzle brake (+X).
    add(0, bevelBox(0.38, 0.14, 0.26, 0.016), { x: 0.26, y: 0.485 });
    for (const side of [-1, 1]) {
      add(1, new THREE.CylinderGeometry(0.044, 0.044, 0.40, 8), { x: 0.28, y: 0.515, z: side * 0.145, rz: -Math.PI / 2 });
    }
    add(1, new THREE.CylinderGeometry(0.132, 0.152, 0.19, 12), { x: 0.23, y: 0.59, rz: -Math.PI / 2 });
    add(0, new THREE.CylinderGeometry(0.102, 0.114, 0.34, 12), { x: 0.47, y: 0.59, rz: -Math.PI / 2 });
    for (const rxPos of [0.38, 0.485, 0.59]) {
      add(1, new THREE.CylinderGeometry(0.128, 0.128, 0.036, 12), { x: rxPos, y: 0.59, rz: -Math.PI / 2 });
    }
    add(1, new THREE.CylinderGeometry(0.072, 0.088, 0.26, 12), { x: 0.72, y: 0.59, rz: -Math.PI / 2 });
    // Muzzle brake housing with dark recessed side gas vents and dark bore.
    add(1, chamferPlateXY(0.15, 0.195, 0.034, 0.21, 0.012), { x: 0.89, y: 0.59 });
    for (const side of [-1, 1]) {
      add(0, new THREE.BoxGeometry(0.082, 0.092, 0.03), { x: 0.885, y: 0.59, z: side * 0.098 });
    }
    add(0, new THREE.CylinderGeometry(0.056, 0.056, 0.03, 10), { x: 0.958, y: 0.59, rz: -Math.PI / 2 });

    // Group 2: high-contrast dark-framed top breech status strip, side charge slits & bold rear bustle bar.
    add(0, bevelBox(0.38, 0.026, 0.24, 0.008), { x: -0.10, y: 0.768 });
    add(2, bevelBox(0.32, 0.042, 0.19, 0.009), { x: -0.10, y: 0.785 });
    add(0, bevelBox(0.04, 0.108, 0.36, 0.008), { x: -0.606, y: 0.625 });
    add(2, bevelBox(0.052, 0.086, 0.31, 0.009), { x: -0.624, y: 0.625 });
    for (const side of [-1, 1]) {
      add(2, bevelBox(0.18, 0.036, 0.034, 0.007), { x: -0.10, y: 0.71, z: side * 0.206 });
    }
  }

  const geometries = groups.map(parts => {
    const geometry = mergeCompatibleGeometries(parts);
    for (const part of parts) part.dispose();
    return shared(geometry);
  });
  return {
    geometries,
    materials: [
      material('FortifyArmoredCasing', 0x25323e),
      material('FortifyMachinedFittings', 0x82929b),
      material(`FortifyEmitter:${deviceId}`, colors[deviceId], 1.1),
    ],
    damaged: material('FortifyDamagedEmitter', 0xe38245, 0.7),
    offline: material('FortifyOfflineEmitter', 0x34414a, 0.05),
  };
}

// A player-built site Bank Plate: the same oriented slab geometry as the Reflector Fin
// (its collider is the same foundry:bank-plate OBB), re-skinned as site hardware —
// dark clockwork casing, machined fittings, and a brighter mirror face on the working
// side (+Z local, the face the proxy banks off). A shielded plate's mirror goes dark,
// matching the physics: a shielded plate does not bank at its face angle.
let siteBankPlateKit = null;
export function buildSiteBankPlateVisual(entity) {
  if (!entity?.data?.siteBankPlate) return null;
  if (!siteBankPlateKit) {
    const hardware = makeHardware('reflector_fin');
    siteBankPlateKit = {
      geometries: hardware.geometries,
      materials: [
        material('SiteBankCasing', 0x2b3440),
        material('SiteBankFittings', 0x8fa3b0),
        material('SiteBankMirror', 0x9fd3e8, 1.35),
      ],
      shielded: material('SiteBankMirrorShielded', 0x39434e, 0.1),
    };
  }
  const kit = siteBankPlateKit;
  const root = new THREE.Group();
  root.name = 'SiteBankPlate';
  for (let i = 0; i < kit.geometries.length; i++) {
    const mesh = new THREE.Mesh(kit.geometries[i], kit.materials[i]);
    mesh.name = ['SiteBankCasing', 'SiteBankFittings', 'SiteBankMirror'][i];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const radius = Math.max(1, Number(entity.radius) || 12);
  root.scale.setScalar(radius);
  root.userData.kind = 'beacon';
  root.userData.interactionKind = 'site-bank-plate';
  root.userData.visualLanguage = 'site-bank-plate';
  const mirror = root.children[2];
  root.userData.updateRuntimeState = (live) => {
    mirror.material = live && Number(live.shield) > 0 ? kit.shielded : kit.materials[2];
  };
  root.userData.updateRuntimeState(entity);
  return root;
}

export function buildSwarmFortifyVisual(entity) {
  const deviceId = entity?.data?.swarmFortify?.deviceId;
  if (!Object.hasOwn(colors, deviceId)) return null;
  let kit = resources.get(deviceId);
  if (!kit) {
    kit = makeHardware(deviceId);
    resources.set(deviceId, kit);
  }
  const root = new THREE.Group();
  root.name = `Fortify:${deviceId}`;
  for (let i = 0; i < kit.geometries.length; i++) {
    const mesh = new THREE.Mesh(kit.geometries[i], kit.materials[i]);
    mesh.name = ['FortifyCasing', 'FortifyFittings', 'FortifyEmitter'][i];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const radius = Math.max(1, Number(entity.radius) || 12);
  root.scale.setScalar(radius);
  root.userData.kind = 'beacon';
  root.userData.interactionKind = 'fortify-structure';
  root.userData.visualLanguage = `fortify-${deviceId}`;
  const emitter = root.children[2];
  root.userData.updateRuntimeState = (live, simTime) => {
    const record = live?.data?.swarmFortify;
    let deploymentTurn = 0;
    let deploying = record?.operational === false;
    if (deviceId === 'kinetic_turret' && Number.isFinite(record?.floorRiseAt)) {
      const elapsed = Number.isFinite(simTime) ? simTime - record.floorRiseAt : 0;
      const remaining = 1 - Math.max(0, Math.min(1, elapsed / SWARM_FLOOR_WALL_GUN_RISE_S));
      const riseOffset = remaining ** 2;
      const floor = (FOUNDRY_FLOOR_TOP_Y - (Number(live.pos?.y) || 0)) / radius;
      const depth = floor + 0.15 - riseOffset;
      deploymentTurn = riseOffset * 2 * Math.PI;
      deploying = remaining > 0;
      for (const mesh of root.children) mesh.position.y = depth;
    }
    if (deviceId === 'kinetic_turret' && Number.isFinite(record?.aimHeading)) {
      const heading = record.aimHeading - (Number.isFinite(live.rot) ? live.rot : 0) + deploymentTurn;
      for (const mesh of root.children) mesh.rotation.y = -heading;
    }
    const fraction = live?.hullMax > 0 ? live.hull / live.hullMax : 1;
    const unavailable = record?.offline === true || deploying
      || (deviceId === 'kinetic_turret' && record?.ammo === 0);
    emitter.material = live?.alive === false || fraction <= 0 || unavailable
      ? kit.offline : fraction <= 0.35 || record?.heat >= 80 ? kit.damaged : kit.materials[2];
  };
  root.userData.updateRuntimeState(entity);
  return root;
}
