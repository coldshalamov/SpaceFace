// Every tin has a lamp on its head, and the air is dirty: what you see of a man is where he is looking.
import * as T from 'three';
import { at } from '../well/kit.js';
import { CARRY, YOU, place } from '../../../features/tare/cabinet.js';

const MOST = 56;

export function beams(scene) {
  const quad = new T.InstancedBufferGeometry();
  quad.setAttribute('position', new T.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const make = (name, size) => {
    const a = new T.InstancedBufferAttribute(new Float32Array(MOST * size), size);
    a.setUsage(T.DynamicDrawUsage);
    quad.setAttribute(name, a);
    return a;
  };
  const from = make('from', 3), to = make('to', 3), mood = make('mood', 2); // how bright, how far along a nod
  const u = { t: { value: 0 }, high: { value: 900 } };
  const common = { uniforms: u, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, blending: T.AdditiveBlending };
  const cones = new T.Mesh(quad, new T.ShaderMaterial({ ...common,
    vertexShader: `attribute vec3 from, to; attribute vec2 mood; varying vec3 q; varying vec3 at; varying float m;
      void main(){ vec3 d = to - from; float len = length(d); d /= len;
      vec3 side = normalize(cross(d, cameraPosition - from)); float u = position.x;
      float wide = .16 + len*.105*u; vec3 p = from + d*len*u + side*wide*position.y;
      q = vec3(u, position.y, len); at = p; m = mood.x; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`,
    fragmentShader: `uniform float t; varying vec3 q; varying vec3 at; varying float m;
      float n(vec3 p){ return sin(p.x*1.7 + sin(p.y*2.3 + t*.3))*sin(p.y*2.1 + sin(p.z*1.9 - t*.23))*sin(p.z*1.3 + t*.17); }
      void main(){ float across = exp(-3.2*q.y*q.y)*(1. - smoothstep(.8, 1., abs(q.y)));
      float along = pow(1. - q.x, 1.6)/(.35 + q.x*q.z*.22);
      float murk = .78 + .32*n(at*.9) + .18*n(at*2.7);
      gl_FragColor = vec4(vec3(1., .86, .62)*across*along*murk*m*1.1, 1.); }` }));
  const eyes = new T.Mesh(quad, new T.ShaderMaterial({ ...common, depthTest: true,
    vertexShader: `attribute vec3 from, to; attribute vec2 mood; uniform float high; varying vec2 q; varying float m, face;
      void main(){ vec4 v = viewMatrix*vec4(from, 1.); vec3 d = normalize(to - from);
      face = .5 + .5*dot(d, normalize(cameraPosition - from));
      float least = 3.2*-v.z/high; q = vec2(position.x*2. - 1., position.y);
      v.xy += q*max(.62 + .5*face, least*2.); v.z += .3; m = mood.x; gl_Position = projectionMatrix*v; }`,
    fragmentShader: `varying vec2 q; varying float m, face; void main(){ float d = length(q);
      float core = exp(-d*d*130.), halo = exp(-d*d*9.)*(.16 + .5*face*face), flare = exp(-abs(q.y)*26.)*exp(-q.x*q.x*5.)*.25*face;
      vec3 c = vec3(1., .93, .78)*core*2.2 + vec3(1., .74, .42)*(halo + flare);
      gl_FragColor = vec4(c*(1. - smoothstep(.9, 1., d))*m, 1.); }` }));
  cones.frustumCulled = eyes.frustumCulled = false;
  cones.renderOrder = 990;
  eyes.renderOrder = 991;
  const root = new T.Group();
  root.add(cones, eyes);
  at(scene, root);
  const spot = new T.SpotLight(0xffe2b4, 0, 90, 0.2, 0.75, 1.1);
  at(scene, spot);
  at(scene, spot.target);
  const a = new T.Vector3(), b = new T.Vector3(), f = new T.Vector3();
  return { root, spot,
    /** lens: id to { at, ahead }, from the tins. hand: the point under the pointer. */
    step(site, now, height, lens, hand, gain) {
      const c = site.cabinet;
      root.visible = gain > 0 && !!c;
      spot.intensity = 0;
      if (!root.visible) return;
      u.t.value = now;
      u.high.value = height;
      let n = 0;
      const put = (bright) => { from.setXYZ(n, a.x, a.y, a.z); to.setXYZ(n, b.x, b.y, b.z); mood.setXY(n++, bright * gain, 0); };
      for (const { id, lamp, drone } of c.people.values()) {
        if (drone?.gone) continue;
        if (id === CARRY) {
          const since = now - (c.roll?.nods.get(CARRY) ?? -10), on = T.MathUtils.smoothstep(since, 0, 0.12) * (1 - T.MathUtils.smoothstep(since, 1.3, 2.6));
          if (on <= 0) continue;
          const home = place(CARRY), you = lens.get(YOU);
          a.set(home.x + 1.1, 0.5, -home.y);
          b.copy(you?.at ?? a).add(f.set(-7, -0.4, 1.2));
          b.y -= Math.sin(Math.min(1, since / 0.34) * Math.PI) * 5;
          put(on * 1.7);
          continue;
        }
        const eye = lens.get(id), home = place(id);
        if (!eye) { a.set(home.x - 1, 0.8, -home.y); f.set(-1, 0, 0); } else { a.copy(eye.at); f.copy(eye.ahead); }
        if (id === YOU) {
          b.copy(hand);
          put(1.25);
          spot.position.copy(a);
          spot.target.position.copy(b);
          spot.intensity = 260 * gain;
          continue;
        }
        const dx = lamp.x - home.x, dy = lamp.y - home.y, still = !drone || Math.hypot(drone.pos.x - home.x, drone.pos.z + home.y) < 4;
        b.copy(a).addScaledVector(f, 9);
        // What the lamp does on paper, as a look: up, down and across.
        if (still) { b.z -= dy * 1.6; b.y += dx * 1.1 + 0.5 * Math.sin(id * 3.7); }
        b.y -= 0.7 + lamp.dip * 7.5;
        b.x += lamp.dip * 3.4;
        put(0.62 + lamp.dip * 1.5 + 0.12 * Math.sin(id * 9.1));
      }
      quad.instanceCount = n;
      from.needsUpdate = to.needsUpdate = mood.needsUpdate = true;
    },
  };
}
