// Every ship's trick draws one mark of its own, on the frame it happens: cut brass and neon laid in
// the world where the force went, never a glow round the ship. All of it is short streaks from the
// shared pool. With reduced motion the marks stand still and fade together.
import { Color } from 'three';
import { readPresentedPose } from '../presentedFrameRecord.js';

const fromPose = { x: 0, y: 0, z: 0, rot: 0 };
const toPose = { ...fromPose };
const CYAN = '#74e4ff', BRASS = '#ffc24a', HOT = '#fff3d6', MAGENTA = '#ff5fd2', RED = '#ff5a3c';
const PRIORITY = 1;
// The same inks driven past white, so that they burn: for the instant of a kick, a sling dead on time and a ram.
const WHITE_HOT = new Color(HOT).multiplyScalar(3.2), CYAN_HOT = new Color(CYAN).multiplyScalar(2.2), jetInk = new Color();

/** One cut mark centred on x,z, lying along `a`, drifting along the unit vector dx,dz. */
function mark(owner, view, y, x, z, a, length, width, life, color, drift = 0, dx = 0, dz = 0, vy = 0, axisY = 0) {
  const v = view.still ? 0 : drift;
  owner._spawnProjectileTrailStreak(x, y + 0.5, z, view.still ? 0.4 : life, width, length, view.opacity, color,
    dx * v, dz * v, Math.cos(a), Math.sin(a), PRIORITY, view.still ? 0 : vy, axisY);
}

/** Hitch: the catch. The arc of a gear wheel cut on the swing it is flung round, teeth out, ticking away ahead. */
export function presentCatch(owner, view, ship, anchor, dv) {
  const hub = anchor.pos;
  const x = ship.pos.x - hub.x, z = ship.pos.z - hub.z;
  const radius = Math.hypot(x, z);
  if (!(radius > 1) || !dv) return;
  const y = readPresentedPose(ship, owner.state, fromPose).y;
  const side = Math.sign(dv), from = Math.atan2(z, x);
  const teeth = 6 + Math.round(Math.min(1, Math.abs(dv) / 60) * 4);
  const step = Math.min(0.3, 19 / radius);
  for (let i = 0; i < teeth; i++) {
    const a = from + side * step * (i + 1.2), x0 = Math.cos(a), z0 = Math.sin(a), life = 0.26 + i * 0.05;
    mark(owner, view, y, hub.x + x0 * radius, hub.z + z0 * radius, a + Math.PI / 2,
      step * radius * 1.12, 3.4, life, CYAN);
    mark(owner, view, y, hub.x + x0 * (radius + 7), hub.z + z0 * (radius + 7), a, 13, 10, life, BRASS);
  }
}

/** Shiv: the burn. A ruled rail down the locked course, with the divisions still ahead of it. */
export function presentBurn(owner, view, ship, heading) {
  const dx = Math.cos(heading), dz = Math.sin(heading), start = (ship.radius || 10) + 8;
  const { x, y, z } = readPresentedPose(ship, owner.state, fromPose);
  for (const half of [-1, 1]) {
    const off = half * 7;
    mark(owner, view, y, x + dx * (start + 150) - dz * off, z + dz * (start + 150) + dx * off, heading, 300, 2.6, 0.5, MAGENTA);
  }
  for (let i = 0; i < 9; i++) {
    const at = start + 12 + i * 34, long = i % 2 === 0;
    mark(owner, view, y, x + dx * at, z + dz * at, heading + Math.PI / 2, long ? 26 : 14, long ? 5 : 3,
      0.22 + i * 0.04, long ? HOT : MAGENTA);
  }
}

/** Hornet: the let-go. Hazard chevrons punched into the air where it was standing, points forward. */
export function presentFling(owner, view, ship, vx, vz, launchDv) {
  const { x, y, z } = readPresentedPose(ship, owner.state, fromPose);
  const speed = Math.hypot(vx, vz);
  if (!(speed > 0)) return;
  const dx = vx / speed, dz = vz / speed, heading = Math.atan2(dz, dx);
  const size = 15 + Math.min(1, launchDv / 90) * 15, start = (ship.radius || 14) + 4;
  for (let i = 0; i < 4; i++) {
    const back = start + i * size * 0.62;
    for (const half of [-1, 1]) {
      const a = heading + half * 2.36, reach = size * 0.5;
      mark(owner, view, y, x - dx * back + Math.cos(a) * reach, z - dz * back + Math.sin(a) * reach, a,
        size * 1.1, 5.2 - i * 0.7, 0.5 - i * 0.07, i % 2 ? HOT : BRASS, speed * 0.25, dx, dz);
    }
  }
}

/** The sling: what was thrown and what threw it, blown apart. A fan of cut bars behind each, pointing away from the
 *  other, and a hot ring across each path. Together it is wide, long and white; late or early it is a few thin ones. */
export function presentSling(owner, view, body, heading, grade, dv) {
  const { x, y, z } = readPresentedPose(body, owner.state, fromPose);
  const seen = { still: view.still, opacity: view.opacity * (0.3 + 0.7 * grade) }, hot = grade > 0.95 ? 1 : 0;
  const start = (body.radius || 10) + 3, bars = grade > 0.95 ? 7 : grade > 0.5 ? 5 : 3, long = (24 + Math.min(1, dv / 250) * 60) * (0.4 + 0.6 * grade);
  for (let i = 0; i < bars; i++) {
    const off = i - (bars - 1) / 2, a = heading + Math.PI + off * 0.2, dx = Math.cos(a), dz = Math.sin(a), reach = long * (1 - Math.abs(off) * 0.16);
    mark(owner, seen, y, x + dx * (start + reach / 2), z + dz * (start + reach / 2), a, reach, 2 + 4 * grade + 2 * hot, 0.2 + 0.25 * grade,
      off === 0 || Math.abs(off) <= hot ? (hot ? WHITE_HOT : HOT) : i % 2 ? (hot ? CYAN_HOT : CYAN) : BRASS, dv * 0.5, dx, dz);
  }
  mark(owner, seen, y, x, z, heading + Math.PI / 2, start * (2 + 4 * grade), 2 + 5 * grade, 0.14 + 0.14 * grade, hot ? WHITE_HOT : HOT);
}

/** The kick: hot bars slammed out of the side opposite the way the ship is thrown, and the cut across the hull they came
 *  from. They stay where it was hit from while it leaves. The last of the tank gives two thin ones.
 *  They burn in the drive's own colour. */
export function presentKick(owner, view, ship, heading, power, drive = CYAN) {
  const { x, y, z } = readPresentedPose(ship, owner.state, fromPose);
  const p = Math.max(0, Math.min(1, power)), r = ship.radius || 10, bars = p < 0.5 ? 2 : 5, long = r * (0.9 + 2.6 * p);
  jetInk.set(drive).multiplyScalar(0.6 + 1.6 * p);
  for (let i = 0; i < bars; i++) {
    const off = i - (bars - 1) / 2, a = heading + Math.PI + off * 0.07, dx = Math.cos(a), dz = Math.sin(a);
    const reach = long * (1 - Math.abs(off) * 0.24), from = r * 0.8, slide = off * r * 0.2;
    mark(owner, view, y, x + dx * (from + reach / 2) - dz * slide, z + dz * (from + reach / 2) + dx * slide, a, reach,
      1.2 + (off === 0 ? 3.4 : 1.6) * p, 0.1 + 0.12 * p, off === 0 ? WHITE_HOT : jetInk, 70 * p, dx, dz);
  }
  if (p >= 0.5) {
    mark(owner, view, y, x - Math.cos(heading) * r, z - Math.sin(heading) * r, heading + Math.PI / 2, r * 1.7, 2.6, 0.08, WHITE_HOT);
  }
}

/** Mule: the bowl. Three plates sheared off the bow with the ship it threw, or a crumpled stack where it stopped. All
 *  of it is as big as what was hit (ramPicture.js, 0 to 1). */
export function presentBowl(owner, view, at, nx, nz, side, stopped, weight = 0.4) {
  const y = Number.isFinite(at.y) ? at.y : readPresentedPose(view.ship, owner.state, fromPose).y;
  const dx = -nx, dz = -nz, heading = Math.atan2(dz, dx), size = 0.65 + 0.85 * weight;
  if (stopped) {
    for (let i = 0; i < 5; i++) {
      mark(owner, view, y, at.x - dx * i * 5 * size, at.z - dz * i * 5 * size, heading + Math.PI / 2 + (i % 2 ? 0.16 : -0.16),
        (40 - i * 5) * size, 3.6 * size, 0.55 - i * 0.05, i ? RED : WHITE_HOT);
    }
    return;
  }
  // The plough's own V goes with them, point first.
  for (const half of [-1, 1]) {
    const a = heading + half * 2.2;
    mark(owner, view, y, at.x + (dx * 14 + Math.cos(a) * 19) * size, at.z + (dz * 14 + Math.sin(a) * 19) * size, a, 42 * size, 5 * size, 0.2, WHITE_HOT, 190, dx, dz);
  }
  for (let i = -1; i <= 1; i++) {
    const a = heading + (side || 0) * 0.4 + i * 0.5, ax = Math.cos(a), az = Math.sin(a);
    mark(owner, view, y, at.x + ax * 34 * size, at.z + az * 34 * size, a + Math.PI / 2, 20 * size, 13 * size, 0.4, BRASS, 230, ax, az);
  }
}

/** Swarm's Plating 3: the plough held out off the bow for as long as boost is, toothed, riding with the ship. */
export function presentPlate(owner, view, ship, fresh, bow = false) {
  if (view.still && !fresh) return;
  const { x, y, z, rot } = readPresentedPose(ship, owner.state, fromPose);
  const vx = ship.vel?.x || 0, vz = ship.vel?.z || 0, speed = Math.hypot(vx, vz) || 1;
  const heading = bow && (vx || vz) ? Math.atan2(vz, vx) : rot;
  const dx = Math.cos(heading), dz = Math.sin(heading);
  const r = ship.radius || 14, tip = bow ? r * 1.12 : r + 13, wing = bow ? r : r * 1.25;
  if (bow) {
    // Two thin cyan edges and a white leading point, advected with the hull.
    // Share the short-lived streak pool and the existing reduced-motion path.
    for (const half of [-1, 1]) {
      const a = heading + half * 2.17;
      mark(owner, view, y, x + dx * tip + Math.cos(a) * wing / 2, z + dz * tip + Math.sin(a) * wing / 2,
        a, wing, fresh ? 4 : 2.5, 0.11, CYAN, speed, vx / speed, vz / speed, ship.vel?.y || 0);
    }
    mark(owner, view, y, x + dx * tip, z + dz * tip, heading, 4, 3, 0.1, HOT, speed, vx / speed, vz / speed, ship.vel?.y || 0);
    return;
  }
  for (const half of [-1, 1]) {
    const a = heading + half * 2.05, ax = Math.cos(a), az = Math.sin(a);
    mark(owner, view, y, x + dx * tip + ax * wing * 0.5, z + dz * tip + az * wing * 0.5, a,
      wing * (fresh ? 1.35 : 1.1), 5.5, 0.15, HOT, speed, vx / speed, vz / speed, ship.vel?.y || 0);
    for (let i = 0; i < 3; i++) {
      const at = wing * (0.2 + i * 0.33);
      mark(owner, view, y, x + dx * (tip + 5) + ax * at, z + dz * (tip + 5) + az * at, heading,
        9, 5, 0.15, BRASS, speed, vx / speed, vz / speed, ship.vel?.y || 0);
    }
  }
}

/** Hawser: the trawl. Two barbs either side of what the line has picked up, dragged along with it. */
export function presentTrawl(owner, view, p) {
  const y = Number.isFinite(p.y) ? p.y : readPresentedPose(owner._ent?.(p.targetId), owner.state, fromPose).y;
  const heading = Math.atan2(p.dz, p.dx), reach = 20 + Math.min(14, p.mass * 0.2);
  for (const half of [-1, 1]) {
    const x = p.x - p.dz * half * reach, z = p.z + p.dx * half * reach;
    mark(owner, view, y, x, z, heading, 34, 4.5, 0.55, CYAN, p.speed, p.dx, p.dz);
    mark(owner, view, y, x + p.dx * 15 - p.dz * half * 6, z + p.dz * 15 + p.dx * half * 6, heading + half * 2.3, 17, 6, 0.55, BRASS, p.speed, p.dx, p.dz);
  }
  mark(owner, view, y, p.x - p.dx * 16, p.z - p.dz * 16, heading + Math.PI / 2, reach * 2, 3, 0.4, HOT, p.speed, p.dx, p.dz);
}

/** Ironback: the anchor. Four flukes bitten into the deck round it, and the scrape it stopped in. */
export function presentAnchor(owner, view, ship, p) {
  if (!view.still) owner.state?.render?.meshes?.get(ship.id)?.getObjectByName?.('MOTION_HULL_CORE')?.userData?.dropIronbackAnchor?.(p.speed);
  const y = 0; // Deck scrape, independent of hull lift.
  const heading = Math.atan2(p.dz, p.dx), reach = (ship.radius || 24) + 13, hard = Math.min(1, p.speed / 150);
  for (let i = 0; i < 4; i++) {
    const a = heading + Math.PI / 4 + i * Math.PI / 2, x = p.x + Math.cos(a) * reach, z = p.z + Math.sin(a) * reach;
    mark(owner, view, y, x, z, a, 26 + hard * 12, 9, 0.75, BRASS);
    for (const half of [-1, 1]) {
      mark(owner, view, y, x + Math.cos(a) * 13 + Math.cos(a + half * 2.2) * 9, z + Math.sin(a) * 13 + Math.sin(a + half * 2.2) * 9,
        a + half * 2.2, 22, 6, 0.75, HOT);
    }
  }
  for (const half of [-1, 1]) {
    mark(owner, view, y, p.x - p.dx * 48 - p.dz * half * 15, p.z - p.dz * 48 + p.dx * half * 15, heading, 40 + hard * 50, 4, 0.5, RED);
  }
}

/** Atlas: the broadside. A stencilled fan blown out of the side away from the shot, as big as the kick. */
export function presentBroadside(owner, view, ship, p) {
  const y = Number.isFinite(p.y) ? p.y : readPresentedPose(ship, owner.state, fromPose).y;
  const heading = Math.atan2(p.dz, p.dx), size = 0.35 + 0.65 * p.charge, start = (ship.radius || 30) + 10;
  const rays = p.charge > 0.5 ? 5 : 3;
  for (let i = 0; i < rays; i++) {
    const a = heading + (i - (rays - 1) / 2) * 0.36, far = start + 34 * size;
    mark(owner, view, y, p.x + Math.cos(a) * far, p.z + Math.sin(a) * far, a, 66 * size, 9 * size, 0.2 + 0.25 * p.charge,
      i % 2 ? HOT : BRASS, 260 * size, Math.cos(a), Math.sin(a));
  }
  if (p.charge > 0.5) {
    for (const half of [-1, 1]) {
      const a = heading + half * 0.9;
      mark(owner, view, y, p.x + Math.cos(a) * (start + 22), p.z + Math.sin(a) * (start + 22), a + Math.PI / 2, 40, 6, 0.36, RED, 170, Math.cos(a), Math.sin(a));
    }
  }
}

/** Ranger: the mark. Four cut corners closed on the target, ticking for as long as it is marked. */
export function presentMark(owner, view, target, fresh) {
  const center = readPresentedPose(target, owner.state, fromPose), y = center.y;
  const reach = (target.radius || 12) + (fresh ? 17 : 11), vx = target.vel?.x || 0, vz = target.vel?.z || 0;
  const speed = Math.hypot(vx, vz), dx = speed ? vx / speed : 0, dz = speed ? vz / speed : 0;
  const life = fresh ? 0.6 : 0.5, color = fresh ? HOT : BRASS;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = center.x + sx * reach, z = center.z + sz * reach;
      mark(owner, view, y, x - sx * 5, z, 0, 13, 3.4, life, color, speed, dx, dz, target.vel?.y || 0);
      mark(owner, view, y, x, z - sz * 5, Math.PI / 2, 13, 3.4, life, color, speed, dx, dz, target.vel?.y || 0);
    }
  }
}

/** ...and the throw it has just sent there: a rule laid from the thing let go to the ship it wants. */
export function presentCurve(owner, view, body, target) {
  // The release span still sets admission and tick count. Place those ticks
  // on the two displayed endpoints, even during the first interpolation.
  const far = Math.hypot(target.pos.x - body.pos.x, target.pos.z - body.pos.z);
  if (!(far > 1)) return;
  const start = readPresentedPose(body, owner.state, fromPose);
  const goal = readPresentedPose(target, owner.state, toPose);
  const dx = goal.x - start.x, dy = goal.y - start.y, dz = goal.z - start.z;
  const axisY = dy ? dy / Math.hypot(dx, dy, dz) : 0;
  const n = Math.min(12, Math.max(3, Math.round(far / 30))), heading = Math.atan2(dz, dx);
  for (let i = 1; i < n; i++) {
    mark(owner, view, start.y + dy * i / n, start.x + dx * i / n, start.z + dz * i / n, heading + (i % 3 ? Math.PI / 2 : 0), i % 3 ? 9 : 18, 3,
      0.2 + i * 0.04, i % 3 ? BRASS : HOT, 0, 0, 0, 0, i % 3 ? 0 : axisY);
  }
}
