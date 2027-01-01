import * as T from 'three';
import { CARRY, YOU } from '../../../features/tare/cabinet.js';

// One pass in glass coordinates. The pilot never goes through a projection round trip.
export function lamps() {
  const data = new T.BufferGeometry();
  const pos = new T.BufferAttribute(new Float32Array(60 * 3), 3);
  const info = new T.BufferAttribute(new Float32Array(60 * 3), 3);
  data.setAttribute('position', pos);
  data.setAttribute('info', info);
  const material = new T.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `
      attribute vec3 info;
      varying vec3 v;
      void main() {
        gl_Position = vec4(position.xy,0.,1.);
        gl_PointSize = position.z;
        v = info;
      }`,
    fragmentShader: `
      varying vec3 v;
      void main() {
        vec2 d = (gl_PointCoord-.5)*10.;
        float r = length(d);
        float core = 1.-smoothstep(.84,1.12,r);
        if (v.x > .5 && d.x > .38 && abs(d.y-d.x*.58)<.18) core = 0.;
        float halo = exp(-r*1.05)*v.y;
        gl_FragColor = vec4(mix(vec3(1.,.66,.30),vec3(1.,.95,.84),core),
          v.z*min(1.,core+halo)*step(.5, v.x));
      }`,
  });
  const dots = new T.Points(data, material);
  dots.frustumCulled = false;
  dots.renderOrder = 1000;
  const v = new T.Vector3();
  return { dots, draw(site, camera, x, y, now, width = innerWidth, height = innerHeight) {
    let n = 0;
    const c = site.cabinet;
    const size = Math.max(26, height / 24);
    function add(id, lamp, gain = 1, alpha = 1) {
      const dip = lamp.dip || 0;
      if (id === YOU) v.set(2 * x / width - 1, 1 - 2 * y / height, 0);
      else v.set(lamp.x, 0, -lamp.y + dip * 1.15).project(camera);
      pos.setXYZ(n, v.x, v.y, size * (1 + dip * 0.48) * gain);
      info.setXYZ(n++, id === YOU ? 1 : 0, 0.8 + dip * 2.8, alpha);
    }
    if (site.beat.id === 'cabinet') {
      for (const { id, lamp, drone } of c.people.values()) {
        if (id === CARRY || drone?.gone) continue;
        add(id, lamp);
      }
      if (c.phase !== 'dark') {
        const lamp = c.people.get(CARRY).lamp;
        const since = now - (c.roll?.nods.get(CARRY) ?? -10);
        const flare = 1 - T.MathUtils.smoothstep(since, 0.34, 1.12);
        add(CARRY, lamp, 0.43 + flare * 0.86, (c.roll ? 0.19 : 0.28) + flare * 0.81);
      }
    } else {
      add(YOU, {});
      const s = site.scale;
      if (s) for (const b of [s.lead, s.wick, s.sump]) {
        if (!b || b.gone) continue;
        add(0, { x: b.pos.x + (b === s.sump ? s.waved ? 0 : 2 * Math.sin(now * 4) : 0), y: -b.pos.z - 1 });
      }
    }
    data.setDrawRange(0, n);
    pos.needsUpdate = info.needsUpdate = true;
  } };
}
