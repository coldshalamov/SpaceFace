// The far end of the Cabinet: two leaves that part, and the light that comes in between them.
import * as T from 'three';
import { at as put } from '../well/kit.js';
import { survivor } from '../well/fallingIron.js';

const Z = -1250, LOW = -66, HIGH = 60;

export function gate(scene, casting, lod) {
  const far = lod?.gate;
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
  const outside = far && casing(root, lod, casting.material);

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
    if (hall) {
      day.scale.x = hall.white ? 110 : .35 + 14 * k;
      if (hall.open && !hall.white) day.material.color.setRGB(1.15, 1.06, .9);
      else day.material.color.setRGB(9, 8.4, 7.2);
    }
    const reverse = hall?.outside;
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
function casing(root, lod, steel) {
  const shell = put(root, new T.Group());
  shell.visible = false;
  const plates = put(shell, new T.InstancedMesh(lod.gate, steel, 64));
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
  const furnace = breach(shell, lod, steel);
  return (visible, age) => {
    shell.visible = !!visible;
    if (!visible) return;
    lamps.count = 24 * T.MathUtils.clamp(15 - Math.floor((age - 3) * 1.55), 0, 15);
    furnace.material.uniforms.time.value = age;
  };
}

function breach(shell, lod, steel) {
  const pose = new T.Object3D(), tint = new T.Color();
  function row(name, geometry, count, material = steel) {
    const m = put(shell, new T.InstancedMesh(geometry, material, count));
    m.name = 'breach-' + name;
    m.count = 0;
    return (x, y, z, yaw, roll, sx, sy, sz, light) => {
      pose.position.set(x, y, z);
      pose.rotation.set(0, yaw, roll, 'YXZ');
      pose.scale.set(sx, sy, sz);
      pose.updateMatrix();
      m.setMatrixAt(m.count, pose.matrix);
      m.setColorAt(m.count++, tint.setRGB(light, light * .46, light * .2));
    };
  }
  const cell = row('cells', lod.cellFar0, 144);
  const deck = row('decks', lod['stock-grating'], 100);
  const beam = row('truss', lod.length1, 4);
  const lip = row('layers', lod['stock-door'], 112);
  const glow = row('lamps', lod['stock-pipe'], 176, new T.MeshBasicMaterial());
  for (const side of [-1, 1]) {
    const yaw = -side * Math.PI / 2;
    for (let i = 0; i < 9; i++) {
      const z = -1244 + 12.6 * i, light = .12 + .075 * i;
      for (let j = -4; j < 4; j++) {
        const y = 7 * j, x = 31 * side;
        cell(x, y, z, yaw, 0, 1, 1, 1, light);
        if ((i + j) % 3) glow(x - side * 1.3, y + 4, z, yaw, 0, .32, 1, 1, 2 * light);
        if (j % 2 === 0) deck(x - side * 5, y, z, yaw, .15 * Math.sin(i + j), 1, 1, 2, light);
      }
    }
    // The ribs stop short of the skin. A few sheared ends still carry heat.
    for (let i = 0; i < 10; i++) for (let k = 0; k < 2; k++) {
      const jitter = Math.sin(19 * i + k * 8 + side), z = -1261 + 4 * k;
      const x = side * (28 + jitter), y = -21 + i * 4.7;
      lip(x, y, z, yaw, .24 * jitter, 2, 1.06, 2, .16);
      lip(-27 + 6 * i, side * (21 + jitter), z, 0, .18 * jitter, 3, .72, 2, .2);
      if (jitter > .4) glow(x - side, y, z, yaw, jitter, .23, .5, .5, 1.6);
    }
  }
  for (let i = 0; i < 3; i++) beam(20 - 19 * i, 16 - i * 8, -1232, .07, .41, 1, 1, 1, .27);
  // Sight lines through the gaps in one floor end at a different depth on the next.
  const pipe = row('risers', lod['stock-pipe'], 42);
  const worker = survivor();
  const stand = row('watch', worker.geometry, 2, worker.material);
  const floors = [[-14,-1242,.13], [-6,-1198,-.09], [3,-1220,.05], [12,-1240,-.12], [21,-1170,.17]];
  floors.forEach(([y,z,slope], j) => {
    for (let i = -2; i <= 2; i++) {
      if (i === (j % 3) - 1) continue;
      const x = 12.5*i, h = y + slope*x, lean = slope + .085*Math.sin(i*7+j);
      deck(x,h,z,0,lean,1,1.4,1.8,.06);
      lip(x,h-1.5,z,0,Math.PI/2+lean,1.35,2.58,2,.052);
      if (j < 2 && i === 1) stand(x,h+1.95,z-3,Math.PI,lean,1,1,1,.2);
      for (let k = 0; k < 2; k++) {
        const tilt = .22*Math.cos(j+i*3+k);
        pipe(x-4+k,h-5,z+1,0,Math.PI/2+tilt,.74+.3*tilt,3+k*2,3+k*2,.08);
      }
    }
  });
  // A lift hangs between floors on two remaining risers.
  for (const x of [-7,-1]) pipe(x,6,-1248,0,Math.PI/2,2,3,3,.06);
  for (let i = 0; i < 3; i++) lip(-6+2*i,-6-.14*i,-1248,0,-.07,1,1.3,6,.09);
  // The fire is a hundred metres down the passage, behind the steel.
  return put(shell, new T.Mesh(new T.PlaneGeometry(90, 100), new T.ShaderMaterial({
    side: T.DoubleSide, uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 q;
      void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec2 q; uniform float time;
      void main(){
        vec2 p = q*2.-1.;
        float r = length((p-vec2(.19,-.78))*vec2(.94,.85));
        float wave = sin(9.*p.x+time*3.)*sin(6.*p.y-time*4.) + .3*cos(47.*p.x-18.*p.y+time);
        wave += .36*sin(32.*p.x+sin(19.*p.y-time*2.))*cos(24.*p.y-time);
        float f = clamp(1.-r+.125*wave,0.,1.);
        gl_FragColor = vec4(vec3(.025,.006,.002)+vec3(1.7,.2,.012)*f*f+vec3(9.,3.,.4)*pow(f,14.),1.);
      }`,
  })), 0, 0, -1134);
}
