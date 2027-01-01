// The far end of the Cabinet: two leaves that part, and the light that comes in between them.
import * as T from 'three';
import { at as put } from '../well/kit.js';

const Z = -1250, LOW = -66, HIGH = 60;

export function gate(scene, casting, far) {
  const root = new T.Group();
  put(scene, root);
  const tall = HIGH - LOW, mid = (HIGH + LOW) / 2;
  const leaves = [-1, 1].map(s => {
    const leaf = new T.InstancedMesh(far || casting.geometry, casting.material, 3);
    leaf.setColorAt(0, new T.Color(1, .66, .46));
    for (let i = 1; i < 3; i++) leaf.setColorAt(i, new T.Color(1, .66, .46));
    for (let i = 0; i < 3; i++) leaf.setMatrixAt(i, new T.Matrix4().makeTranslation(0, i * 44 - 47, 0));
    leaf.scale.x = s;
    root.add(leaf);
    return { s, leaf };
  });
  const outside = far && casing(root, far, casting.material);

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
  return (now, open, hall, eyeZ) => {
    const k = open * open * (3 - 2 * open);
    u.t.value = now;
    u.open.value = k;
    day.visible = fan.visible = k > 0.002;
    day.scale.x = Math.max(0.01, 24 * k);
    const bend = hall?.dent ? T.MathUtils.smoothstep(now - hall.dent, 0, .4) : 0;
    fan.rotation.y = bend * Math.sin((now - (hall?.dent || 0)) * 2.6) * .44;
    fan.position.set(-Z * Math.sin(fan.rotation.y), 0, Z * (1 - Math.cos(fan.rotation.y)));
    const age = hall?.open ? now - hall.open : 0;
    if (hall) day.scale.x = .35 + 56 * k;
    const reverse = hall?.open && eyeZ < -1335;
    if (outside) outside(reverse, age);
    if (reverse) {
      day.visible = fan.visible = false;
    }
    for (const { s, leaf } of leaves) {
      if (far) leaf.geometry = hall.lid.z + 78 < eyeZ ? far : casting.geometry;
      leaf.position.x = s * (hall ? .18 + 28 * k + Math.max(0, age - 1.4) * 37 : 12 * k);
      leaf.position.z = Z - age * 20 - bend * 2;
      leaf.rotation.y = s * (age * .31 - bend * .09);
    }
  };
}

// The same pressure castings wrap around the lock. The centre pair is missing.
function casing(root, geometry, steel) {
  const shell = put(root, new T.Group());
  shell.visible = false;
  const plates = put(shell, new T.InstancedMesh(geometry, steel, 64));
  const pose = new T.Object3D(), tint = new T.Color();
  plates.count = 0;
  for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
    for (let j = -2; j <= 1; j++) {
      if (!i && !j) continue;
      const cut = Math.max(0, i - 2);
      pose.position.set(side * (29 * i - cut * 2), j * 43 - 1, -1257 + cut * cut * 4);
      pose.rotation.set(0, Math.PI + side * cut * .29, side > 0 ? Math.PI : 0, 'YXZ');
      pose.updateMatrix();
      plates.setMatrixAt(plates.count, pose.matrix);
      plates.setColorAt(plates.count++, tint.setRGB(.24 + .04 * (i % 2), .17, .14));
    }
  }
  const lamps = put(shell, new T.InstancedMesh(new T.SphereGeometry(.37, 6, 4),
    new T.MeshBasicMaterial({ color: new T.Color(6, 2.4, .53) }), 360));
  pose.rotation.set(0, 0, 0);
  pose.scale.set(2.7, .75, 1);
  let n = 0;
  for (let j = -7; j < 8; j++) for (const side of [-1, 1]) for (let i = 0; i < 12; i++) {
    pose.position.set(side * (31 + i * 6), 7 * j, -1264);
    pose.updateMatrix();
    lamps.setMatrixAt(n++, pose.matrix);
  }
  const furnace = put(shell, new T.Mesh(new T.PlaneGeometry(59, 44), new T.ShaderMaterial({
    side: T.DoubleSide, uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 q;
      void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec2 q; uniform float time;
      void main(){
        vec2 p = q*2.-1.;
        float r = max(abs(p.x),abs(p.y));
        float wave = sin(9.*p.x+time*3.)*sin(6.*p.y-time*4.) + .3*cos(47.*p.x-18.*p.y+time);
        float f = pow(max(0.,1.-r+.09*wave),2.);
        gl_FragColor = vec4(vec3(.52,.043,.002)+vec3(6.,1.57,.16)*f,1.);
      }`,
  })), 0, -1, -1255);
  return (visible, age) => {
    shell.visible = !!visible;
    if (!visible) return;
    lamps.count = 24 * T.MathUtils.clamp(15 - Math.floor((age - 3) * 1.55), 0, 15);
    furnace.material.uniforms.time.value = age;
  };
}
