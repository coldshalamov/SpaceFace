// A break leaves a load path. The spar and its loose hoses are part of
// the mechanical plate, with the same texture, pose and ember clock. All
// points are in the local fracture frame of ashlineWreck, in half lengths.
import { Vector3 } from 'three';

const point = (x, y, z) => new Vector3(x, y, z);

export function exposeKeel(values, indices, family, hullWidth = 3) {
  const { position, normal, tangent, uv, sfHullPosition, color } = values;
  const axis = point(0, 0, 0), right = point(0, 0, 0), up = point(0, 0, 0);
  const ray = point(0, 0, 0);
  // A single swept section shared between adjacent pipe segments. Turn
  // the section with the tangent; collar rings protect the crimped ends.
  function tube(path, radii, sides = 5, tint = 0.76) {
    let at = position.length / 3, run = 0;
    for (let i = 0; i < path.length; ++i) {
      if (i) run += path[i].distanceTo(path[i-1]);
      axis.subVectors(path[Math.min(i+1, path.length-1)], path[Math.max(i-1, 0)]).normalize();
      if (!i) up.set(0, 1, 0);
      right.crossVectors(up, axis).normalize();
      up.crossVectors(axis, right).normalize();
      for (let k = 0; k < sides; ++k) {
        const angle = (k + 0.5) * Math.PI * 2 / sides;
        ray.copy(right).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
        const { x, y, z } = path[i], rad = radii[i];
        position.push(x + rad * ray.x, y + rad * ray.y, z + rad * ray.z);
        normal.push(ray.x, ray.y, ray.z);
        if (tangent) tangent.push(axis.x, axis.y, axis.z, -1);
        if (sfHullPosition) {
          sfHullPosition.push(x, y, z);
          // The broken ends weren't part of the intact hull's occlusion bake.
          if (hullWidth === 4) sfHullPosition.push(0);
        }
        if (uv) uv.push(0.3 + run, 0.12 + 0.09 * k / sides);
        if (color) color.push(tint, tint * 0.89, tint * 0.82);
        if (i) {
          const a = at+k, b = at+(k+1)%sides;
          indices.push(a-sides, b-sides, a, b-sides, b, a);
        }
      }
      at += sides;
    }
    for (let j = 1; j < sides-1; j++) indices.push(at-sides, at-sides+j, at-sides+j+1);
  }

  // The cross members have torn away from one bracket. On the loader the
  // upper beam still carries the gun's weight. The winch has two broken rails.
  const loader = family.includes('LODE'), rig = family.includes('RIG'), hook = family.endsWith('_HOOK');
  const end = loader ? 0.39 : hook ? 0.147 : rig ? 0.169 : 0.206;
  const level = loader ? 0.091 : hook ? 0.042 : 0.003;
  const port = (z, y = 0) => point(-0.51 * z - 0.065, level+y, z);
  const star = (z, y = 0) => point(0.17 * z + 0.061, level+y, z);
  const low = 0.026;
  tube([port(low,-0.018), point(-0.013,0.017,0.054), star(0.081,0.016)],
    [0.032, 0.019, 0.027], 6);
  tube([port(end,-0.038), point(-0.205*end,level-0.026,end*0.83), star(end*0.77,0.005)],
    [0.026,0.018,0.027], 4);
  tube([port(end*0.52,-0.02), star(end*0.77,-0.024)], [0.011,0.008], 4, 0.42);
  if (loader) {
    tube([port(0.45,-0.01), point(-0.14,0.056,0.428), point(0.016,0.072,0.425), star(0.42,0.01)],
      [0.029,0.021,0.024,0.034], 6);
    tube([port(0.33,-0.01), point(-0.14,0.056,0.428), star(0.375,0.01)], [0.018,0.016,0.017], 4);
  }
  // Two organic hanging curves above a kinked hydraulic and a snapped
  // pressure line. The split tapers to hairline points inside the opening.
  for (let i = 0; i < 2; i++) {
    const z = end * (0.76 + i*0.23);
    const from = port(z, -0.013 + i*0.024), to = star(z*0.65, 0.026 - i*0.013);
    const path = [], widths = [];
    for (let j = 0; j <= 6; j++) {
      const u = j/6, sag = Math.sin(Math.PI*u);
      const p = from.clone().lerp(to, u);
      p.z += sag * (0.079 - i*0.037);
      p.y += sag * (Math.sin(u * 4.6) * 0.025 + i*0.061 - 0.041);
      path.push(p); widths.push((0.0062 - i*0.001) * (j === 1 || j === 5 ? 1.65 : 1));
    }
    tube(path, widths, 5, 0.78 - 0.36*i);
  }
  tube([port(end*0.56,0.018), point(-end*0.28,level+0.039,end*0.59),
    point(-end*0.22,level+0.089,end*0.76)], [0.022,0.014,0.003],4);
  tube([star(end*0.94,-0.014), point(end*0.16,level-0.032,end),
    point(end*0.04,level-0.062,end*1.18)], [0.019,0.012,0.002],4);
}
