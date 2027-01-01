// The far end of the Cabinet: two leaves that part, and the light that comes in between them.
import * as T from 'three';
import { at as put } from '../well/kit.js';
import { STEEL } from '../../arenaSets/foundrySteelSheet.js';

const Z = -1250, LOW = -66, HIGH = 60, HALF = 27.5;

export function gate(scene, steel, welder) {
  const root = new T.Group();
  put(scene, root);
  const w = welder(), tall = HIGH - LOW, mid = (HIGH + LOW) / 2;
  // One leaf, its closing edge at x = 0, reaching out along +x. Hull plate on knees, and a ram down the edge.
  for (let j = 0; j < 9; j++) for (let i = 0; i < 2; i++) {
    const y = LOW + (j + 0.5) * tall / 9, thick = (i + j) % 2 ? 1.6 : 2.1;
    w.box(7 + i * 13.6, y, 0, 13.3, tall / 9 - 0.35, thick, STEEL.cheekSide, (i * 3 + j) % 4 ? STEEL.column : STEEL.shutter);
  }
  for (let j = 0; j <= 9; j++) w.box(14, LOW + j * tall / 9, 1.9, 28, 1.5, 2.6, STEEL.flange, STEEL.rail);
  for (const x of [3.4, 13.8, 24.5]) w.box(x, mid, 2.7, 1.5, tall, 2.4, STEEL.flange, STEEL.rolled);
  for (let j = 0; j < 9; j++) {
    const y = LOW + j * tall / 9;
    w.bar([3.4, y + 1, 3], [13.8, y + tall / 9 - 1, 3], 0.55);
    w.bar([13.8, y + tall / 9 - 1, 3], [24.5, y + 1, 3], 0.55);
  }
  w.box(0.7, mid, 1.3, 1.4, tall, 4.4, STEEL.hub, STEEL.hub);
  const g = w.done();
  const leaves = [-1, 1].map(s => {
    const leaf = new T.Mesh(g, steel);
    leaf.rotation.y = s < 0 ? Math.PI : 0;
    // Turned round it would show its back: the other leaf is the same casting hung the other way.
    if (s < 0) { leaf.rotation.y = 0; leaf.scale.x = -1; }
    leaf.position.z = Z;
    root.add(leaf);
    return { s, leaf };
  });

  // The day outside, and the sheets of lit air it throws down the hall.
  const u = { t: { value: 0 }, open: { value: 0 } };
  const day = new T.Mesh(new T.PlaneGeometry(1, tall).translate(0, mid, 0), new T.MeshBasicMaterial({ color: new T.Color(9, 8.4, 7.2), toneMapped: false }));
  day.position.z = Z - 1.6;
  root.add(day);
  const sheets = 9, pos = [], at = [], side = [], index = [];
  for (let i = 0; i < sheets; i++) {
    const s = i / (sheets - 1) * 2 - 1, n = pos.length / 3;
    for (const [d, y] of [[0, LOW], [1, LOW], [1, HIGH], [0, HIGH]]) { pos.push(0, y, Z); at.push(d, (y - LOW) / tall); side.push(s); }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const air = new T.BufferGeometry();
  air.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  air.setAttribute('uv', new T.Float32BufferAttribute(at, 2));
  air.setAttribute('side', new T.Float32BufferAttribute(side, 1));
  air.setIndex(index);
  const fan = new T.Mesh(air, new T.ShaderMaterial({ uniforms: u, side: T.DoubleSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `attribute float side; uniform float open; varying vec2 q; varying float s;
      void main(){ q = uv; s = side; vec3 p = position; p.x = side*(open*12. + uv.x*(8. + open*22.)); p.z += uv.x*150.; p.y -= uv.x*26.; gl_Position = projectionMatrix*modelViewMatrix*vec4(p, 1.); }`,
    fragmentShader: `uniform float t, open; varying vec2 q; varying float s;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)))*43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + 1.), f.x), f.y); }
      void main(){ float dusty = .35 + .9*n(vec2(q.x*5. - t*.05, q.y*9. + s*3.))*n(vec2(q.x*13. + s, q.y*22. - t*.11)) ;
      float fall = pow(1. - q.x, 2.2)*smoothstep(0., .02, q.x)*smoothstep(0., .25, q.y)*smoothstep(1., .7, q.y)*(1. - .55*abs(s));
      gl_FragColor = vec4(vec3(1., .9, .74)*fall*dusty*open*.6, 1.); }` }));
  fan.frustumCulled = false;
  root.add(fan);
  return (now, open, hall) => {
    const k = open * open * (3 - 2 * open);
    u.t.value = now;
    u.open.value = k;
    day.visible = fan.visible = k > 0.002;
    day.scale.x = Math.max(0.01, 24 * k);
    const age = hall?.open ? now - hall.open : 0;
    if (hall) day.scale.x = .35 + 56 * k;
    for (const { s, leaf } of leaves) {
      leaf.position.x = s * (hall ? .18 + 28 * k : 12 * k);
      leaf.position.z = Z - age * 20;
      leaf.rotation.y = s * (age * .31 - (hall?.dent ? .09 : 0));
    }
  };
}
