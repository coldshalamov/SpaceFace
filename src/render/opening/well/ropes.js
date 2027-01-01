import { addRope, beginRopes, createMasslineRopeMaterial, createRopeFleetSurface, endRopes, ROPE_LINES } from '../../masslineRope.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../../masslineCableSurface.js';
import { ROPE_OF } from '../../../systems/scannerReadModel.js';
import { restraints } from './rigging.js';
import { mesh } from './kit.js';

export function prisonRopes(root, site) {
  let stays = site.well && !site.hall ? restraints(root) : null;
  const surface = createRopeFleetSurface();
  const line = createMasslineCenterline();
  const material = createMasslineRopeMaterial();
  const strand = mesh(root, surface.geometry, material);
  strand.frustumCulled = false;
  const u = material.uniforms;
  let count, time;
  let live = false;
  function add(a, b, load, of, rest = 0) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (!d || count >= ROPE_LINES) return;
    const slack = Math.max(0, rest - d);
    writeMasslineCenterline(line, { ax: a.x, az: a.z, ay: 2, by: 2, dx, dz, segments: 32,
      px: -dz / d, pz: dx / d, slackBow: Math.min(.16 * d, .64 * Math.sqrt(slack * d)) * (1 - load) });
    const pilot = of === ROPE_OF.PILOT;
    const bell = pilot && !site.hall;
    if (bell && load && !site.state.settings.accessibility?.motionReduce) {
      for (let i = 1; i < line.segments; i++) {
        const t = i / line.segments;
        const wave = .24 * load * Math.sin(Math.PI * t) * Math.sin(2 * Math.PI * t - time * 46);
        line.x[i] -= dz / d * wave;
        line.z[i] += dx / d * wave;
      }
    }
    live ||= bell && load > .08;
    addRope(line, { of, plain: bell, halfWidth: bell ? .48 : pilot ? .62 : .58, load,
      fray: bell ? 0 : Math.max(0, load * 4 - 3),
      drift: time, travel: time * .33 }, count);
    u.uRopeColor.value[count].setHex(pilot ? 0x2f8dff : 0xb34a18);
    u.uRopeCore.value[count].setHex(pilot ? 0xd6f4ff : 0xffefcf);
    if (bell) {
      u.uRopeColor.value[count].setRGB(.36 - .22 * load, .35 + .27 * load, .32 + 1.5 * load);
      u.uRopeCore.value[count].setRGB(.94, .92 + .36 * load, .87 + .81 * load);
    }
    u.uRopeOf.value[count] = of;
    u.uRopeSpan.value[count] = line.length;
    u.uRopePull.value[count] = load;
    u.uRopeLight.value[count++] = .62 + load * .66;
  }
  // Warm steel is graded before the bell. Put just the loaded line's
  // blue highlight back with the bell, reusing the submitted strip.
  function highlight(renderer, camera) {
    if (!live) return;
    const cover = u.uRopeCover.value;
    for (let i = 0; i < count; i++) {
      cover[i] = u.uRopeOf.value[i] === ROPE_OF.PILOT ? .66 * u.uRopePull.value[i] : 0;
    }
    renderer.render(strand, camera);
    cover.fill(1);
  }
  function draw(now, camera) {
    live = false;
    count = 0;
    time = site.state.settings.accessibility?.motionReduce ? 0 : now;
    beginRopes(surface, camera.matrixWorld.elements);
    const p = site.pilot.pos;
    for (const { b, pull, tension, runtime } of site.lines) {
      add(p, b.pos, Math.min(1, Math.max(pull || 0, (tension || 0) / 62000)), ROPE_OF.PILOT, runtime.restLength);
    }
    if (!stays && !site.hall && (site.recall || site.guards.some(g => g.tied))) stays = restraints(root);
    stays?.(site, now, time);
    endRopes(surface);
    strand.visible = count > 0;
  }
  draw.highlight = highlight;
  return draw;
}
