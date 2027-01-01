// The Cabinet from inside: the rack at the height of the men who hang in it, and the prison round it.
// Seen only while the camera is down here. Metres, +x right, +y up, +z towards the camera.
import * as T from 'three';
import { at } from '../well/kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layBoxOnSheet, STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { gate } from './gate.js';
import { below } from './below.js';
import { place, CARRY } from '../../../features/tare/cabinet.js';

const ROWS = 6, TUBE_Y = 4.5, WEST = 40, EAST = 117;
const rowZ = i => -1160 + i * 7;
const UP = new T.Vector3(0, 1, 0);

// Sodium tubes, one along each row. Worked out as the lines they are: a row of bulbs would cost six lights and look like one.
const tubes = { tube: { value: Array.from({ length: ROWS }, () => new T.Vector2()) }, tubeColor: { value: new T.Color(1, 0.46, 0.13) } };
export function underTubes(material) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, tubes);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 tubeAt;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 w = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        w = instanceMatrix*w;
      #endif
      tubeAt = (modelMatrix*w).xyz; }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 tubeAt; uniform vec2 tube[${ROWS}]; uniform vec3 tubeColor;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 n = inverseTransformDirection(normal, viewMatrix), v = normalize(cameraPosition - tubeAt), back = reflect(-v, n);
      float gloss = 1. - material.roughness, sharp = 8. + 90.*gloss*gloss;
      for (int i = 0; i < ${ROWS}; i++) {
        vec3 l = vec3(clamp(tubeAt.x, ${WEST}., ${EAST}.) - tubeAt.x, ${TUBE_Y.toFixed(1)} - tubeAt.y, tube[i].x - tubeAt.z);
        float d = length(l); l /= d;
        float e = tube[i].y*26./(3. + d*d*.5);
        reflectedLight.directDiffuse += e*(.08 + .92*max(0., dot(n, l)))*tubeColor*diffuseColor.rgb*(1. - .5*metalnessFactor);
        vec2 a = normalize(back.yz + 1e-4), b = normalize(l.yz + 1e-4);
        float line = pow(max(0., dot(a, b)), sharp)*length(back.yz);
        reflectedLight.directSpecular += e*line*(.25 + 1.6*gloss)*tubeColor*mix(vec3(.3), material.specularColor, .7);
      } }`);
  };
  material.customProgramCacheKey = () => 'tare-tubes';
  material.needsUpdate = true;
  return material;
}

// Everything that does not move, welded into one piece of steel.
function welder() {
  const parts = [], m = new T.Matrix4(), q = new T.Quaternion();
  const add = g => { const piece = g.index ? g.toNonIndexed() : g; parts.push(piece); return piece; };
  return {
    box(x, y, z, w, h, d, top = STEEL.flange, side = STEEL.rail) {
      // A long face repeats its plate; it never stretches one.
      const long = Math.max(w, d), n = Math.max(1, Math.round(long / (h * 7 + 2)));
      for (let i = 0; i < n; i++) {
        const g = layBoxOnSheet(new T.BoxGeometry(w >= d ? w / n : w, h, w >= d ? d : d / n), top, side);
        const u = (i - (n - 1) / 2) * long / n;
        add(g).translate(x + (w >= d ? u : 0), y, z + (w >= d ? 0 : u));
      }
    },
    bar(a, b, r, side = STEEL.rail) {
      const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A);
      const g = layBoxOnSheet(new T.BoxGeometry(r, d.length(), r), side, side);
      m.compose(A.add(B).multiplyScalar(0.5), q.setFromUnitVectors(UP, d.normalize()), new T.Vector3(1, 1, 1));
      add(g).applyMatrix4(m);
    },
    pipe(points, r, sides = 7) {
      const c = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
      const g = new T.TubeGeometry(c, Math.max(2, points.length * 5), r, sides);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.2 + uv.getX(i) % 0.05, 0.13 + uv.getY(i) * 0.05);
      add(g);
    },
    done() { const g = mergeGeometries(parts); for (const p of parts) p.dispose(); return g; },
  };
}

function girder(w, along, x, y, z, length, tall, wide) {
  const at = (u, v, s) => along === 'x' ? [x + u, y + v, z + s] : [x + s, y + v, z + u];
  for (const v of [-tall / 2, tall / 2]) for (const s of [-wide / 2, wide / 2]) {
    const [a, b, c] = at(0, v, s);
    w.box(a, b, c, along === 'x' ? length : 0.34, 0.3, along === 'x' ? 0.34 : length);
  }
  const n = Math.round(length / (tall * 1.15)), step = length / n;
  for (let i = 0; i < n; i++) for (const s of [-wide / 2, wide / 2]) {
    const u = -length / 2 + i * step, up = i % 2 ? 1 : -1;
    w.bar(at(u, -up * tall / 2, s), at(u + step, up * tall / 2, s), 0.17);
    w.bar(at(u, -tall / 2, s), at(u, tall / 2, s), 0.15);
  }
  for (let i = 0; i <= n; i += 2) w.bar(at(-length / 2 + i * step, tall / 2, -wide / 2), at(-length / 2 + i * step, tall / 2, wide / 2), 0.15);
}

function frame() {
  const w = welder();
  for (let i = 0; i < ROWS; i++) {
    const z = rowZ(i);
    // The rail they hang from, its cable tray and the housings of the tubes.
    w.box(78, 5.5, z, 86, 0.22, 0.9);
    w.box(78, 5.12, z, 86, 0.56, 0.2);
    w.box(78, 4.8, z, 86, 0.16, 0.74);
    w.box(78, 5.95, z - 0.75, 86, 0.1, 0.5, STEEL.strap, STEEL.strap);
    w.pipe([[35, 5.85, z + 0.62], [60, 5.8, z + 0.6], [90, 5.86, z + 0.63], [121, 5.82, z + 0.6]], 0.13);
    w.pipe([[35, 6.1, z + 0.36], [70, 6.05, z + 0.38], [121, 6.1, z + 0.35]], 0.09);
    for (let j = 0; j < 9; j++) {
      const x = 48 + j * 8;
      // A trolley on the rail, two claws and the hook they are lifted out by.
      w.box(x + 0.65, 5.2, z, 1.5, 0.5, 1.12, STEEL.hub, STEEL.ring);
      for (const s of [-1, 1]) {
        w.bar([x + 0.65 + s * 0.9, 4.9, z], [x + 0.65 + s * 1.55, 3.3, z], 0.2);
        w.bar([x + 0.65 + s * 1.55, 3.35, z], [x + 0.65 + s * 1.2, 1.7, z], 0.17);
      }
      if (j < 8) {
        w.box(x + 4.65, 4.72, z + 0.02, 3.8, 0.14, 0.62, STEEL.strap, STEEL.strap);
        for (let k = -2; k <= 2; k++) w.pipe([[x + 4.65 + k * 0.85, 4.66, z - 0.26], [x + 4.65 + k * 0.85, 4.2, z - 0.2], [x + 4.65 + k * 0.85, 4.2, z + 0.2], [x + 4.65 + k * 0.85, 4.66, z + 0.26]], 0.022, 4);
      }
    }
  }
  // Across them, girders a man could walk in, hung from the roof.
  for (const x of [36, 60, 84]) {
    girder(w, 'z', x, 8.3, -1142, 62, 2.6, 1.7);
    for (const z of [-1166, -1142, -1118]) {
      w.bar([x - 0.6, 9.6, z], [x - 0.6, 46, z], 0.13);
      w.bar([x + 0.6, 9.6, z], [x + 0.6, 46, z], 0.13);
    }
  }
  // The same rack goes on below, empty, for as far as there is light.
  for (const [k, y] of [-11, -23, -36].entries()) for (let i = 0; i < ROWS; i++) {
    w.box(78 - k * 4, y, rowZ(i) - 3 + k, 92, 0.7, 0.9);
    w.box(78 - k * 4, y + 1.1, rowZ(i) - 3 + k, 92, 0.14, 0.14);
    for (let j = 0; j < 7; j++) w.bar([40 + j * 13, y, rowZ(i) - 3 + k], [40 + j * 13, y + 1.1, rowZ(i) - 3 + k], 0.1);
  }
  for (const x of [36, 64, 92, 119]) for (const z of [-1170, -1116]) {
    for (const s of [-1, 1]) for (const r of [-1, 1]) w.box(x + s, -17, z + r, 0.36, 66, 0.36, STEEL.rail, STEEL.column);
    for (let y = -50; y < 16; y += 4) for (const s of [-1, 1]) {
      w.bar([x - 1, y, z + s], [x + 1, y + 4, z + s], 0.14);
      w.bar([x + s, y, z + 1], [x + s, y + 4, z - 1], 0.14);
    }
  }
  return w.done();
}

// One cell front: a hole in the rock with a window in it, a walkway, a rail, a pipe. People live here.
function cellFront() {
  const w = welder();
  w.box(0, -0.35, 2.6, 12.5, 0.5, 3.4, STEEL.rolled, STEEL.flange);
  w.box(0, 6.1, 0.9, 12.5, 0.8, 1.4);
  for (const s of [-1, 1]) {
    w.box(s * 5.6, 3, 0.7, 1.3, 5.6, 1.6, STEEL.column, STEEL.column);
    w.box(s * 2.95, 2.7, 0.35, 0.5, 4.5, 0.9, STEEL.column, STEEL.column);
  }
  w.box(0, 5, 0.35, 6.4, 0.5, 0.9);
  w.box(4.3, 2.3, 0.2, 2, 4.2, 0.4, STEEL.cheekSide, STEEL.cheekSide);
  w.box(-4.3, 2.3, 0.2, 2, 4.2, 0.4, STEEL.shutter, STEEL.shutter);
  for (const y of [0.55, 1.1]) w.bar([-6.25, y, 4.2], [6.25, y, 4.2], 0.09);
  for (let i = -3; i <= 3; i++) w.bar([i * 2.08, -0.1, 4.2], [i * 2.08, 1.12, 4.2], 0.08);
  for (const s of [-1, 1]) w.bar([s * 5.6, -0.6, 4], [s * 5.6, -2.3, 1.2], 0.24);
  w.pipe([[-6.25, 5.5, 1.9], [0, 5.44, 1.95], [6.25, 5.5, 1.9]], 0.16);
  w.pipe([[-6.25, 5.15, 1.75], [6.25, 5.15, 1.75]], 0.09);
  return w.done();
}

export function rack(scene, kit, people) {
  const root = new T.Group();
  at(scene, root);
  const steel = underTubes(kit.iron.clone());
  steel.color.set(0xffffff);
  steel.roughness = 0.5;
  steel.metalness = 0.3;
  const frameMesh = new T.Mesh(frame(), steel);
  root.add(frameMesh);
  const glass = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const tubeMesh = new T.InstancedMesh(new T.CylinderGeometry(0.1, 0.1, 3.4, 8).rotateZ(Math.PI / 2), glass, ROWS * 8);
  tubeMesh.frustumCulled = false;
  root.add(tubeMesh);
  const pose = new T.Object3D(), tint = new T.Color();
  for (let i = 0; i < ROWS * 8; i++) {
    pose.position.set(52.65 + (i % 8) * 8, TUBE_Y, rowZ(Math.floor(i / 8)));
    pose.updateMatrix();
    tubeMesh.setMatrixAt(i, pose.matrix);
    tubeMesh.setColorAt(i, tint.set(0));
  }

  // The walls. North has the gate in the middle, the east wall has the drawers beside you.
  const cells = [], UPTO = 8, DOWN = 9;
  for (let j = -DOWN; j < UPTO; j++) {
    for (let i = 0; i < 19; i++) { const x = -114 + i * 12.6; if (Math.abs(x) > 27) cells.push([x, j * 7 + 2, -1249, 0]); }
    for (let i = 0; i < 15; i++) cells.push([-122, j * 7 + 2, -1242 + i * 12.6, Math.PI / 2]);
    // South, round the mouth of the Weighhouse.
    for (let i = 0; i < 20; i++) { const x = -120 + i * 12.6; if (Math.abs(x) > 22 || j > 2 || j < -2) cells.push([x, j * 7 + 2, -1061, Math.PI]); }
    for (let i = 0; i < 8; i++) cells.push([126, j * 7 + 2, -1242 + i * 12.6, -Math.PI / 2]);
  }
  const wall = underTubes(kit.iron.clone());
  wall.color.set(0xffffff);
  wall.roughness = 0.7;
  const fronts = new T.InstancedMesh(cellFront(), wall, cells.length);
  const window = new T.PlaneGeometry(5.5, 4.3).translate(0, 2.65, 0.25);
  const who = new Float32Array(cells.length * 3);
  const life = new T.ShaderMaterial({ uniforms: { map: { value: people }, t: { value: 0 }, near: { value: new T.Color(0x0c0906) } },
    vertexShader: `attribute vec3 who; varying vec2 q; varying vec2 g; varying float far; uniform float t;
      void main(){ q = uv; g = who.xy; vec4 p = modelViewMatrix*instanceMatrix*vec4(position,1.); far = -p.z;
      g = vec2(who.x, who.y*(.93 + .07*sin(t*(1. + who.z*3.) + who.z*40.))); gl_Position = projectionMatrix*p; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 near; varying vec2 q; varying vec2 g; varying float far;
      void main(){ vec2 cell = vec2(mod(g.x, 4.), 3. - floor(g.x/4.)); vec3 c = texture2D(map, (cell + .06 + q*.88)*.25).rgb;
      c = pow(c, vec3(1.25))*g.y*vec3(1., .86, .68); gl_FragColor = vec4(mix(near, c, exp(-far*.0045)), 1.); }` });
  const lives = new T.InstancedMesh(window, life, cells.length);
  fronts.frustumCulled = lives.frustumCulled = false;
  cells.forEach(([x, y, z, turn], i) => {
    pose.position.set(x, y, z);
    pose.rotation.set(0, turn, 0);
    pose.updateMatrix();
    fronts.setMatrixAt(i, pose.matrix);
    lives.setMatrixAt(i, pose.matrix);
    const h = Math.abs(Math.sin(i * 127.1) * 43758.5) % 1, k = Math.abs(Math.sin(i * 311.7) * 1543.5) % 1;
    who.set([Math.floor(h * 16), k < 0.42 ? 0.03 : 0.35 + k * 0.9, h], i * 3);
    fronts.setColorAt(i, tint.setScalar(0.75 + 0.4 * h));
  });
  window.setAttribute('who', new T.InstancedBufferAttribute(who, 3));
  root.add(fronts, lives);

  // Six hundred and thirteen. A drawer like the others, shut, with nobody's name on it.
  const slot = new T.Group(), w = welder();
  const p = place(CARRY);
  slot.position.set(p.x + 2.4, 0, -p.y);
  for (const [y, h] of [[2.5, 1], [-2.5, 1]]) w.box(0, y, 0, 3, h, 8.2, STEEL.flange, STEEL.flange);
  for (const s of [-1, 1]) w.box(0, 0, s * 3.7, 3, 4.2, 0.9, STEEL.column, STEEL.column);
  w.box(0.5, 0, 0, 0.6, 4, 6.5, STEEL.cheekSide, STEEL.cheekSide);
  w.box(-0.1, 1.55, 0, 0.5, 0.25, 4.6);
  for (const s of [-1, 1]) w.bar([-0.9, -1.4, s * 2.4], [-0.9, 1.4, s * 2.4], 0.16);
  const drawer = w.done();
  slot.add(new T.Mesh(drawer, steel));
  root.add(slot);
  // It is one of a wall of them.
  const wallOf = new T.InstancedMesh(drawer, steel, 200);
  wallOf.frustumCulled = false;
  let n = 0;
  for (let j = -8; j <= 7; j++) for (let i = -4; i <= 7; i++) {
    if (!i && !j) continue;
    pose.position.set(slot.position.x + 0.5 * Math.abs(Math.sin(i * 7.3 + j * 3.1)), j * 6.1, slot.position.z + i * 8.25);
    pose.rotation.set(0, 0, 0);
    pose.updateMatrix();
    wallOf.setMatrixAt(n++, pose.matrix);
  }
  wallOf.count = n;
  root.add(wallOf);
  const open = gate(root, steel, welder), deep = below(root, steel, welder, girder);

  const air = dust();
  root.add(air.points);
  return {
    root, slot,
    /** gains: how hard each row burns, 0 to 1. */
    step(now, gains, height, lid) {
      open(now, lid);
      deep(now, lid);
      life.uniforms.t.value = now;
      air.step(now, height, gains);
      for (let i = 0; i < ROWS; i++) {
        tubes.tube.value[i].set(rowZ(i), gains[i]);
        for (let j = 0; j < 8; j++) tubeMesh.setColorAt(i * 8 + j, tint.setRGB(5.2, 2.5, 0.8).multiplyScalar(gains[i] * ((i * 8 + j) % 13 === 4 ? 0.25 + 0.35 * (Math.sin(now * 31) > 0.4) : 1)));
      }
      tubeMesh.instanceColor.needsUpdate = true;
    },
  };
}

// What hangs in the air of a place nobody airs.
function dust(n = 2600) {
  const g = new T.BufferGeometry(), pos = new Float32Array(n * 3), seed = new Float32Array(n);
  const h = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < n; i++) { pos.set([44 + 76 * h(i, 1), -9 + 19 * h(i, 2), -1168 + 66 * h(i, 3)], i * 3); seed[i] = h(i, 4); }
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('seed', new T.BufferAttribute(seed, 1));
  const u = { t: { value: 0 }, high: { value: 900 }, ...tubes };
  const points = new T.Points(g, new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `attribute float seed; uniform float t, high; uniform vec2 tube[${ROWS}]; varying float a;
      void main(){ vec3 p = position; p.x += 1.6*sin(t*.11*(1.+seed) + seed*40.); p.y += 1.2*sin(t*.17 + seed*90.) ; p.z += 1.3*cos(t*.13 + seed*60.);
      float e = .03; for (int i = 0; i < ${ROWS}; i++) { vec2 d = vec2(p.y - ${TUBE_Y.toFixed(1)}, p.z - tube[i].x); e += tube[i].y/(1. + dot(d,d)*.5); }
      vec4 v = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*v;
      float s = (.018 + .03*seed*seed)*high*1.1/-v.z; gl_PointSize = max(1.2, s*2.); a = min(1., s*1.6)*e*(.4 + .6*sin(t*(.6+seed) + seed*70.)*.5 + .3); }`,
    fragmentShader: `varying float a; void main(){ float d = length(gl_PointCoord - .5)*2.; gl_FragColor = vec4(vec3(1.,.72,.42)*a*(1. - smoothstep(.3, 1., d)), 1.); }` }));
  points.frustumCulled = false;
  return { points, step(now, height) { u.t.value = now; u.high.value = height; } };
}
