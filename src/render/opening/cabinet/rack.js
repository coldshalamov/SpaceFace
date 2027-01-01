// The Cabinet from inside: the rack at the height of the men who hang in it, and the prison round it.
// Seen only while the camera is down here. Metres, +x right, +y up, +z towards the camera.
import * as T from 'three';
import { at } from '../well/kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layBoxOnSheet, STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { hallCells } from '../../../features/tare/hallLayout.js';
import { fittings } from './fittings.js';
import { gate } from './gate.js';
import { below } from './below.js';

const ROWS = 6, TUBE_Y = 4.5, WEST = 40, EAST = 117;
const rowZ = i => -1160 + i * 7;
const UP = new T.Vector3(0, 1, 0);

// Sodium tubes, one along each row. Worked out as the lines they are: a row of bulbs would cost six lights and look like one.
const tubes = { outbound: { value: false }, tube: { value: Array.from({ length: ROWS }, () => new T.Vector2()) }, tubeColor: { value: new T.Color(1, 0.46, 0.13) } };
const fire = new T.Vector4(), alarm = new T.Vector4();
tubes.ventFire = { value: fire };
tubes.alarmSweep = { value: alarm };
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
      varying vec3 tubeAt; uniform bool outbound; uniform vec2 tube[${ROWS}]; uniform vec3 tubeColor;
      uniform vec4 ventFire, alarmSweep;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 n = inverseTransformDirection(normal, viewMatrix), v = normalize(cameraPosition - tubeAt), back = reflect(-v, n);
      float gloss = 1. - material.roughness, sharp = 8. + 90.*gloss*gloss;
      if (outbound) {
        vec3 f = ventFire.xyz - tubeAt, a = alarmSweep.xyz - tubeAt;
        float clear = smoothstep(0.,20.,length(cameraPosition - tubeAt));
        float red = alarmSweep.w / (180. + dot(a,a));
        float firelight = ventFire.w / (260. + dot(f,f));
        vec3 spill = vec3(1.,.12,.008)*min(.8,firelight) + vec3(1.,.006,.001)*red;
        reflectedLight.directDiffuse += clear * min(vec3(.2),spill * diffuseColor.rgb * (.35 + .65*abs(n.z)));
        vec3 slit = vec3(-tubeAt.x,0.,-1250.-tubeAt.z);
        float edge = max(0.,dot(n,normalize(slit+1e-4)));
        float glint = pow(max(0.,-back.z),64.);
        reflectedLight.directSpecular += vec3(1.,.98,.93) * (glint*1.6 + edge*.16)
          * (1.-smoothstep(4.,32.,abs(tubeAt.x))) * smoothstep(-1250.,-1246.,tubeAt.z);
      }
      for (int i = 0; i < ${ROWS}; i++) {
        if (tube[i].y <= 0.) continue;
        vec3 l = vec3(clamp(tubeAt.x, ${WEST}., ${EAST}.) - tubeAt.x, ${TUBE_Y.toFixed(1)} - tubeAt.y, tube[i].x - tubeAt.z);
        if (outbound) l = vec3(17.5 - float(i)*7. - tubeAt.x, l.y, clamp(tubeAt.z,-1161.,-1097.) - tubeAt.z);
        // Two or three tubes light any one spot. The others cost as much and give nothing.
        if (abs(l.z) > 15.) continue;
        float d = max(.001,length(l)), e = tube[i].y*26./(3. + d*d*.5)*smoothstep(15.,9.,abs(l.z)); l /= d;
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

function foundations() {
  const w = welder();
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

export async function rack(scene, kit, people, camera, site) {
  const root = new T.Group();
  at(scene, root);
  const steel = underTubes(kit.iron.clone());
  steel.color.set(0xffffff);
  steel.roughness = 0.5;
  steel.metalness = 0.3;
  if (!site) root.add(new T.Mesh(foundations(), steel));
  const cells = hallCells();
  const update = await fittings(root, camera, cells, site, underTubes);
  const glass = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const tubeMesh = new T.InstancedMesh(new T.CylinderGeometry(0.1, 0.1, 3.4, 8).rotateZ(Math.PI / 2), glass, ROWS * 8);
  tubeMesh.frustumCulled = false;
  root.add(tubeMesh);
  const pose = new T.Object3D(), tint = new T.Color();
  for (let i = 0; i < ROWS * 8; i++) {
    if (site) {
      pose.position.set(17.5 - Math.floor(i / 8) * 7, TUBE_Y, -1101 - i % 8 * 8);
      pose.rotation.y = Math.PI / 2;
    } else pose.position.set(52.65 + (i % 8) * 8, TUBE_Y, rowZ(Math.floor(i / 8)));
    pose.updateMatrix();
    tubeMesh.setMatrixAt(i, pose.matrix);
    tubeMesh.setColorAt(i, tint.set(0));
  }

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
  lives.frustumCulled = false;
  cells.forEach(([x, y, z, turn], i) => {
    pose.position.set(x, y, z);
    pose.rotation.set(0, turn, 0);
    pose.updateMatrix();
    lives.setMatrixAt(i, pose.matrix);
    const h = Math.abs(Math.sin(i * 127.1) * 43758.5) % 1, k = Math.abs(Math.sin(i * 311.7) * 1543.5) % 1;
    const block = Math.sin(Math.floor(x / 35) * 17 + Math.floor(y / 20) * 41 + Math.floor(z / 36) * 11);
    const lamp = k < .42 ? .03 : .35 + k * .9;
    who.set([Math.floor(h * 16), site ? lamp * (block < -.2 ? .14 : .92 + block * .8) : lamp, h], i * 3);
  });
  window.setAttribute('who', new T.InstancedBufferAttribute(who, 3));
  root.add(lives);

  const open = gate(root, update.leaf, update.lod);
  const pit = at(root, new T.Group()), deep = below(pit, steel, welder, girder);

  const air = dust(site);
  root.add(air.points);
  return {
    root, lod: update.lod, dispose: update.dispose,
    /** gains: how hard each row burns, 0 to 1. */
    step(now, gains, height, lid) {
      tubes.outbound.value = !!site;
      if (site) {
        const h = site.hall, vent = h.vents.at(-1);
        alarm.set(90 * Math.sin(now * 2.4), 12, site.pilot.pos.z - 32, h.release && !h.open ? 3800 : 0);
        if (vent) fire.set(vent.x * .85, vent.y + 4, vent.z + 8,
          (4400 + 1100 * Math.sin(now * 27)) * Math.exp((vent.at - now) * .4));
        else fire.w = 0;
      }
      update.draw(now, lives);
      open(now, lid, site?.hall, camera.position.z);
      pit.visible = lives.visible = tubeMesh.visible = !site?.hall?.outside;
      if (pit.visible) deep(now, lid);
      life.uniforms.t.value = now;
      air.step(now, height, gains);
      for (let i = 0; i < ROWS; i++) {
        tubes.tube.value[i].set(rowZ(i), gains[i]);
        for (let j = 0; j < 8; j++) tubeMesh.setColorAt(i * 8 + j, tint.setRGB(5.2, 2.5, 0.8).multiplyScalar((site?.hall.bays[i * 9 + j].failing ? 0 : gains[i]) * ((i * 8 + j) % 13 === 4 ? 0.25 + 0.35 * (Math.sin(now * 31) > 0.4) : 1)));
      }
      tubeMesh.instanceColor.needsUpdate = true;
    },
  };
}

// What hangs in the air of a place nobody airs.
function dust(site, n = site ? 12500 : 2600) {
  const g = new T.BufferGeometry(), pos = new Float32Array(n * 3), seed = new Float32Array(n);
  const h = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < n; i++) { pos.set(site ? [(h(i, 1) - .5) * 205, -26 + 59 * h(i, 2), -1249 + 209 * h(i, 3)] : [44 + 76 * h(i, 1), -9 + 19 * h(i, 2), -1168 + 66 * h(i, 3)], i * 3); seed[i] = h(i, 4); }
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('seed', new T.BufferAttribute(seed, 1));
  const u = { eye: { value: new T.Vector3() }, wind: { value: 0 }, t: { value: 0 }, high: { value: 900 }, ...tubes };
  const points = new T.Points(g, new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `attribute float seed; uniform float t, high, wind; uniform bool outbound; uniform vec3 eye; varying vec3 tint; uniform vec2 tube[${ROWS}]; varying float a;
      void main(){ vec3 p = position; p.x += 1.6*sin(t*.11*(1.+seed) + seed*40.); p.y += 1.2*sin(t*.17 + seed*90.) ; p.z += 1.3*cos(t*.13 + seed*60.);
      float e = .03; for (int i = 0; i < ${ROWS}; i++) { vec2 d = vec2(p.y - ${TUBE_Y.toFixed(1)}, p.z - tube[i].x); e += tube[i].y/(1. + dot(d,d)*.5); }
      tint = vec3(1.,.72,.42);
      if (outbound) {
        vec3 toGate = vec3(0.,0.,-1249.) - p;
        float travel = wind*(.65 + seed*.7) * 96. / (24. + length(toGate));
        p += toGate * min(.88,travel);
        p.xy += max(0.,travel-1.) * 5. * vec2(sin(seed*654.),cos(seed*654.));
        p.z -= max(0., travel-1.)*45.;
        float r = length(eye - p);
        float pulse = exp(-abs(r-14.)*.14);
        float light = 1. / (1. + r*r*.003);
        tint = tint*(.15+light*3.) + vec3(.09,.54,1.)*pulse*3. + min(1.,wind)*vec3(2.4,2.2,1.8);
        e = .3 + .55*light + pulse*.6;
      }
      vec4 v = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*v;
      float s = (.018 + .03*seed*seed)*high*1.1/-v.z; gl_PointSize = max(1.2, s*2.); a = min(1., s*1.6)*e*(.4 + .6*sin(t*(.6+seed) + seed*70.)*.5 + .3); }`,
    fragmentShader: `varying vec3 tint; varying float a; void main(){ float d = length(gl_PointCoord - .5)*2.; gl_FragColor = vec4(tint*a*(1. - smoothstep(.3, 1., d)), 1.); }` }));
  points.frustumCulled = false;
  return { points, step(now, height) {
    u.t.value = now;
    u.high.value = height;
    if (site) {
      const { dent, open } = site.hall;
      u.eye.value.copy(site.pilot.pos);
      u.wind.value = open ? .09 + now - open : dent ? Math.min(.09, (now - dent) * .09) : 0;
    }
  } };

}
