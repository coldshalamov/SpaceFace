// What is under you when you leave the rack: bridges, cars on wires, and far down the light of the works in its own smoke.
import * as T from 'three';
import { STEEL } from '../../arenaSets/foundrySteelSheet.js';

const BRIDGES = [[-27, -1214, 244], [-44, -1141, 244], [-33, -1088, 244]];

export function below(root, steel, welder, girder) {
  const w = welder();
  const lamps = [], random = i => { const v = Math.sin(i * 91.7) * 4375.85; return v - Math.floor(v); };
  BRIDGES.forEach(([y, z, length], b) => {
    girder(w, 'x', 0, y, z, length, 3.4, 4.6);
    w.box(0, y + 1.9, z, length, 0.16, 3.6, STEEL.rolled, STEEL.flange);
    for (let i = 0; i < 13; i++) {
      const x = -114 + i * 19;
      if (random(i + b * 20) < 0.3) continue;
      w.bar([x, y + 1.9, z + 1.8], [x, y + 5, z + 1.8], 0.16);
      lamps.push([x, y + 5, z + 1.8, 0.45 + 0.55 * random(i * 3 + b)]);
    }
  });
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) w.box(-100 + i * 25, -52, -1160 + s * 84, 5, 46, 5, STEEL.column, STEEL.column);
  const mesh = new T.Mesh(w.done(), steel);
  root.add(mesh);

  const pose = new T.Object3D();
  const u = { t: { value: 0 }, open: { value: 0 } };
  // Each lamp is a bulb with its own piece of dirty air round it.
  const halo = new T.InstancedMesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `varying vec2 q; varying vec3 c; void main(){ q = uv*2. - 1.; c = instanceColor; vec4 v = modelViewMatrix*instanceMatrix*vec4(0., 0., 0., 1.); v.xy += position.xy*9.; gl_Position = projectionMatrix*v; }`,
    fragmentShader: `varying vec2 q; varying vec3 c; void main(){ float d = length(q); gl_FragColor = vec4(c*(.9*exp(-d*d*260.)*6. + .2*exp(-d*7.)*(1. - smoothstep(.7, 1., d))), 1.); }` }), lamps.length + 14);
  halo.frustumCulled = false;
  const tint = new T.Color();
  lamps.forEach(([x, y, z, k], i) => {
    pose.position.set(x, y, z);
    pose.updateMatrix();
    halo.setMatrixAt(i, pose.matrix);
    halo.setColorAt(i, tint.setRGB(1, 0.62, 0.27).multiplyScalar(k));
  });
  root.add(halo);
  const car = (() => { const b = welder(); b.box(0, -0.9, 0, 3.4, 1.9, 2.3, STEEL.cheekSide, STEEL.column); b.box(0, 0.3, 0, 2.6, 0.3, 1.5); b.bar([0, 0.3, 0], [0, 2.1, 0], 0.2); return b.done(); })();
  const cars = new T.InstancedMesh(car, steel, 14);
  cars.frustumCulled = false;
  root.add(cars);

  // The bottom. Nobody sees it, only what it does to the smoke.
  const sea = new T.Mesh(new T.PlaneGeometry(250, 196).rotateX(-Math.PI / 2), new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec3 w; void main(){ w = (modelMatrix*vec4(position, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.); }`,
    fragmentShader: `uniform float t, open; varying vec3 w;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)))*43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + 1.), f.x), f.y); }
      float s(vec2 p){ return .5*n(p) + .28*n(p*2.1 + 7.) + .15*n(p*4.3 - 3.) + .07*n(p*9.); }
      void main(){ vec2 p = w.xz*.021; vec2 bend = vec2(s(p + t*.013), s(p + 31. - t*.011));
      float f = s(p*1.4 + bend*1.7 + vec2(t*.008, 0.)); f = smoothstep(.3, .82, f);
      float fire = smoothstep(.42, .8, s(p*.8 + 11. + bend*.5))*(.85 + .15*sin(t*1.7 + w.x*.05));
      vec3 c = vec3(.021, .018, .015)*(.4 + 1.5*f) + vec3(.5, .15, .028)*fire*f*.62;
      c += vec3(.5, .45, .37)*open*f*exp(-length((w.xz - vec2(0., -1232.))*vec2(.03, .016)));
      gl_FragColor = vec4(c, .96); }` }));
  sea.position.set(0, -58, -1156);
  root.add(sea);
  return (now, open) => {
    u.t.value = now;
    u.open.value = open;
    for (let i = 0; i < 14; i++) {
      const [y, z] = BRIDGES[i % BRIDGES.length], way = i % 2 ? 1 : -1;
      const x = ((random(i) * 260 + now * way * (3.5 + 3 * random(i + 50))) % 260 + 260) % 260 - 130;
      pose.position.set(x, y - 2.6, z + way * 3.4);
      pose.updateMatrix();
      cars.setMatrixAt(i, pose.matrix);
      pose.position.x += way * 1.9;
      pose.updateMatrix();
      halo.setMatrixAt(lamps.length + i, pose.matrix);
      halo.setColorAt(lamps.length + i, tint.setRGB(0.9, 0.82, 0.66));
    }
    cars.instanceMatrix.needsUpdate = halo.instanceMatrix.needsUpdate = halo.instanceColor.needsUpdate = true;
  };
}
