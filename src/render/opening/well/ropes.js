import { addRope, beginRopes, createMasslineRopeMaterial, createRopeFleetSurface, endRopes, ROPE_LINES } from '../../masslineRope.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../../masslineCableSurface.js';
import { ROPE_OF } from '../../../systems/scannerReadModel.js';
import { mesh } from './kit.js';

export function prisonRopes(root, site) {
  const surface = createRopeFleetSurface();
  const line = createMasslineCenterline();
  const material = createMasslineRopeMaterial();
  const strand = mesh(root, surface.geometry, material);
  strand.frustumCulled = false;
  const u = material.uniforms;
  let count, time;
  function add(a, b, load, of, rest = 0) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (!d || count >= ROPE_LINES) return;
    const slack = Math.max(0, rest - d);
    writeMasslineCenterline(line, { ax: a.x, az: a.z, ay: 2, by: 2, dx, dz, segments: 32,
      px: -dz / d, pz: dx / d, slackBow: Math.min(.16 * d, .64 * Math.sqrt(slack * d)) * (1 - load) });
    const pilot = of === ROPE_OF.PILOT;
    addRope(line, { of, halfWidth: pilot ? .62 : .58, load, fray: Math.max(0, load * 4 - 3),
      drift: time, travel: time * .33 }, count);
    u.uRopeColor.value[count].setHex(pilot ? 0x2f8dff : 0xb34a18);
    u.uRopeCore.value[count].setHex(pilot ? 0xd6f4ff : 0xffefcf);
    u.uRopeOf.value[count] = of;
    u.uRopeSpan.value[count] = line.length;
    u.uRopePull.value[count] = load;
    u.uRopeLight.value[count++] = .62 + load * .66;
  }
  return (now, camera) => {
    count = 0;
    time = site.state.settings.accessibility?.motionReduce ? 0 : now;
    beginRopes(surface, camera.matrixWorld.elements);
    const p = site.pilot.pos;
    for (const { b, pull, tension, runtime } of site.lines) {
      add(p, b.pos, Math.min(1, Math.max(pull || 0, (tension || 0) / 62000)), ROPE_OF.PILOT, runtime.restLength);
    }
    if (site.returning) add(p, { x: 70, z: -300 }, 1, ROPE_OF.WORKER);
    for (const b of site.guards) {
      if (!b.tied || b.broken) continue;
      add(b.pos, p, .7, ROPE_OF.ENEMY);
      add(b.pos, b.eye, .8, ROPE_OF.WORKER);
    }
    endRopes(surface);
    strand.visible = count > 0;
  };
}
