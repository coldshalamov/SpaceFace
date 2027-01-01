// Every ship's trick draws one mark of its own, on the frame it happens: cut brass and neon laid in
// the world where the force went, never a glow round the ship. All of it is short streaks from the
// shared pool. With reduced motion the marks stand still and fade together. The kick, the sling, the ram and an armed
// bow are not marks: they are the drive's own burn, light, hot plating and solid pieces. No bars, no arrowheads.
import { clamp01 } from '../../core/math.js';
import { hash32 } from '../../core/rng.js';
import { Matrix4 } from 'three';
import { hullHitFlashBook, unflashedMaterial } from '../hullHitFlash.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { worldNowFor } from '../worldFrame.js';
import { worldSizeForPixels } from '../weapons/pixelFloor.js';
import { HIT_TONE_ARMOR } from './bodyHitRead.js';
import { getEngineProfileBase } from '../vfxProfiles.js';
import { spawnImpactSparks } from './combatContactVfx.js';
import { PLAYER_FACING_CONTACT_PRIORITY_FLOOR as MATTERS, SPR_FLASH } from './handlers/shared.js';

const fromPose = { x: 0, y: 0, z: 0, rot: 0 };
const toPose = { ...fromPose }, shedAt = { x: 0, z: 0 }, shedMotion = { vx: 0, vz: 0 };
const CYAN = '#74e4ff', BRASS = '#ffc24a', HOT = '#fff3d6', MAGENTA = '#ff5fd2', RED = '#ff5a3c';
const PRIORITY = 1;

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

/** The sling: each body burns its own way out (slingWake.js). Dead on time the line goes off like a shot where it
 *  parted: a white point, the drive's colour blooming off both hulls, and whatever the load was made of torn loose.
 *  Late it only lets go. */
export function presentSling(owner, view, p, load) {
  const ship = view.ship, grade = p.grade, onTime = grade > 0.95;
  const { plumeCore: core = CYAN, plumeHalo: halo = core } = getEngineProfileBase(owner._profileIdForRow?.(ship));
  owner._wakeVfx?.('slingWake');
  owner._slingWake?.ship.light(ship, grade, p.shipDv, core, halo);
  if (onTime) owner._plumeDashPending = true; // the main jet goes with it, as it does for a kick
  if (!load) return;
  owner._slingWake?.load.light(load, grade, p.loadDv, core, halo);
  const a = readPresentedPose(ship, owner.state, fromPose), b = readPresentedPose(load, owner.state, toPose);
  const far = Math.hypot(a.x - b.x, a.z - b.z) || 1, r = load.radius || 8, size = clamp01(p.loadDv / 220);
  const x = b.x + (a.x - b.x) / far * r, z = b.z + (a.z - b.z) / far * r, y = b.y + r * 0.6;
  const heat = onTime ? 1 : 0.35 * grade, still = view.still ? 0.4 : 1;
  owner._spawnSprite(SPR_FLASH, x, y, z, 0.07 + 0.07 * heat, 6 + 16 * heat, 10 + 34 * heat, view.opacity, 0, onTime ? HOT : core, 0, 0, 1, 0, MATTERS);
  if (onTime) {
    owner._spawnSprite(SPR_FLASH, x, y - 1, z, 0.18, 20 + 16 * size, 36 + 36 * size, 0.45 * view.opacity, 0, core, 0, 0, 1, 0, MATTERS);
    owner._eventLight({ x, y, z }, 'tetherSnap', { color: core, peak: 5 + 3 * size, decay: 7, distance: 150 + 90 * size, height: 14 });
  }
  const pool = owner._leanEffects, solids = pool?.fragments;
  if (!solids || view.still) return;
  // The side of the load the line pulled on is the side that gives: it sheds back along the way it came.
  const local = owner._toLocalXZ(x, z, shedAt), back = p.loadHeading + Math.PI, bx = Math.cos(back), bz = Math.sin(back);
  const seed = hash32(p.targetId | 0, Math.round(p.loadDv * 16));
  shedMotion.vx = (load.vel?.x || 0) * 0.45; shedMotion.vz = (load.vel?.z || 0) * 0.45;
  solids.spawnShed(local.x, y, local.z, bx, bz, load, Math.round(3 + 13 * heat * (0.5 + 0.5 * size)), seed, shedMotion);
  spawnImpactSparks(pool, local.x, y, local.z, back, onTime ? 1.1 : 0.7, 40, 70 + 190 * heat * still, 3 + 17 * heat, seed, 0.6 + 0.9 * heat);
}

/** The kick: the jets that threw the ship blow one short burst straight away from the push (slingWake.js), which lights
 *  the plating it left and stays in space where it was fired while the ship goes. All of it is as big as the kick was:
 *  the last of the tank is a cough. */
export function presentKick(owner, view, ship, heading, angle, power) {
  const p = clamp01(power), { plumeCore: core = CYAN, plumeHalo: halo = core } = getEngineProfileBase(owner._profileIdForRow?.(ship));
  owner._wakeVfx?.('slingWake');
  owner._slingWake?.kick.blow(ship, heading, angle, p, core, halo, view.opacity);
  const { x, y, z } = readPresentedPose(ship, owner.state, fromPose), r = ship.radius || 10;
  const dx = -Math.cos(heading), dz = -Math.sin(heading), mx = x + dx * r, mz = z + dz * r;
  owner._eventLight?.({ x: mx, y, z: mz }, 'collision', { color: core, peak: 8 * p * p, decay: 8, distance: 40 + r * 7 * p, height: 9 });
  const pool = owner._leanEffects;
  if (!pool || view.still || p < 0.2) return;
  const at = owner._toLocalXZ(mx, mz, shedAt), seed = hash32(ship.id | 0, Math.round(mx * 8), Math.round(mz * 8));
  spawnImpactSparks(pool, at.x, y + 1, at.z, heading + Math.PI, 0.55, 60, 110 + 190 * p, 1 + 11 * p * p, seed, 0.5 + 0.7 * p);
}

// How much faster than the ship the metal leaves: under this it drops behind at once and is only litter in the wake.
const CARRIED = 1.24;
const PLATE_PX = 15, PLATE_MOST = 1.15; // a torn plate on screen, and the most of the struck hull's radius it may be

/** A ram: metal meets metal. The struck hull folds where it was hit (bodyImpactCompression.js), its plating goes on ahead
 *  of the bow the way of the blow, both faces glow and one light falls on both hulls. The ship loses nothing.
 *  What stops it throws it all back. Everything is as big as what was hit (ramPicture.js, 0 to 1). */
export function presentRam(owner, view, hit) {
  const w = hit.weight, ship = view.ship, { pos, dx, dz, stopped } = hit, { state } = owner;
  const body = hit.targetId == null ? null : owner._ent?.(hit.targetId), size = body?.radius || 18;
  const base = Number.isFinite(pos.y) ? pos.y : readPresentedPose(ship, state, fromPose).y, top = base + (ship.radius || 10) * 0.9;
  // Between the two hulls, and off the face of whatever stopped the ship. No flash sprite: from the play camera that is a
  // white ball on top of the hull that is folding.
  const off = stopped ? -14 : 6;
  owner._eventLight({ x: pos.x + dx * off, y: top, z: pos.z + dz * off }, 'collision', { color: '#ffc98a', peak: 3 + 3.5 * w, decay: 7, distance: 90 + 130 * w, priority: 0.9, height: 16 });
  if (!stopped && body) state.render?.bodyImpactCompression?.record?.(hit.targetId, 'rammed', hit, state, view.still, pos);
  heatBow(owner, ship, 0.35 + 0.45 * w, Math.atan2(dz, dx));
  const pool = owner._leanEffects, solids = pool?.fragments;
  if (!solids || view.still) return;
  const at = owner._toLocalXZ(pos.x, pos.z, shedAt), way = Math.atan2(dz, dx) + (hit.side || 0) * 0.3, out = stopped ? way + Math.PI : way;
  const seed = hash32(Math.round(pos.x * 8), Math.round(pos.z * 8)), carry = stopped ? 0 : CARRIED;
  shedMotion.vx = (ship.vel?.x || 0) * carry; shedMotion.vz = (ship.vel?.z || 0) * carry;
  const camera = state.render?.camera, shown = state.render?.viewport?.height;
  const least = camera?.position && shown > 0
    ? worldSizeForPixels(Math.hypot(camera.position.x - at.x, camera.position.y - base, camera.position.z - at.z), PLATE_PX * (0.55 + 0.45 * w) * shown / 1080, camera.fov, shown) : 0;
  solids.spawnPlating(at.x, base + 3, at.z, out, seed, w, shedMotion, least, size * PLATE_MOST);
  solids.spawnShearedMetal(at.x, at.z, way, seed, w > 0.5, base + 2);
  // The ship comes on behind all this at its own speed. Anything slower only ever shows up as litter in its wake.
  const pace = Math.hypot(shedMotion.vx, shedMotion.vz);
  spawnImpactSparks(pool, at.x, base + 3, at.z, out, stopped ? 2.2 : 0.9, pace + 60, pace * 1.3 + 200 + 240 * w, 7 + 17 * w, seed, 1.2);
}

// A ship that dies by being run into is held in the picture for a moment like any other (vfx.js, holdKillPicture), but it
// has been hit by tons of metal: the held copy goes with the blow and folds along it. Standing still it would be a
// picture of a ship that is no longer there, and lit it would be a white ghost.
const FOLD = 0.5, FOLD_S = 0.07;       // how short it gets, and how fast
const folding = new Matrix4();

/** `input` is the kill's own frozen account (explosionPresentationVfx.js), or null for a kill that was no collision. */
export function foldKillPicture(owner, rec, input, now) {
  const v = input?.targetVelocity, way = v && Math.hypot(v.x, v.z) > 1 ? v : input?.normal;
  const len = way ? Math.hypot(way.x, way.z) : 0;
  rec.fold = 0; rec.foldAt = now;
  if (!(len > 0)) return;
  rec.fold = 1;
  rec.foldX = way.x / len; rec.foldZ = way.z / len;
  for (let part = rec.first; part; part = part.nextHeld) part.material = unflashedMaterial(part.material);
}

/** One drawn frame of every held hull that is folding, on the world's clock: a hold slows it with everything else. */
export function stepKillFolds(owner) {
  const list = owner._pendingDetonations, now = worldNowFor(owner.state) || 0;
  for (let i = 0; i < owner._detonationCount; i++) {
    const rec = list[i], dt = now - rec.foldAt;
    if (!rec.fold || !rec.first || !(dt > 0)) continue;
    rec.foldAt = now;
    const v = rec.p?.destructionInput?.targetVelocity, { foldX: ax, foldZ: az } = rec;
    const least = 1 - FOLD * (owner._isReduced?.() ? 0.5 : 1), next = Math.max(least, rec.fold - dt / FOLD_S * (1 - least));
    const k = next / rec.fold - 1;
    rec.fold = next;
    // The middle of what is drawn is what it folds about.
    let cx = 0, cz = 0, n = 0;
    for (let part = rec.first; part; part = part.nextHeld) { cx += part.matrix.elements[12]; cz += part.matrix.elements[14]; n++; }
    cx /= n; cz /= n;
    const along = (cx * ax + cz * az) * k;
    folding.set(
      1 + k * ax * ax, 0, k * ax * az, (v?.x || 0) * dt - along * ax,
      0, 1, 0, 0,
      k * ax * az, 0, 1 + k * az * az, (v?.z || 0) * dt - along * az,
      0, 0, 0, 1);
    for (let part = rec.first; part; part = part.nextHeld) { part.matrix.premultiply(folding); part.matrixWorldNeedsUpdate = true; }
  }
}

// An armed bow is hot metal. The plating that leads comes up the moment it arms, holds while the simulation goes on
// saying so, and cools when it stops. It is painted on the hull itself, so it turns and banks with the ship.
const HEAT_HOLD_S = 0.13;    // the receipts come every five or six steps
const HEAT_COOL_S = 0.4;
const heatSpot = { x: 0, z: 0, r: 0, tone: HIT_TONE_ARMOR };

const heatOf = (owner) => owner._bowHeat ??= { ship: null, life: 0, level: 0, rest: 0, until: -1, way: 0 };
function heatShip(owner, ship) {
  const heat = heatOf(owner);
  if (heat.ship !== ship || heat.life !== ship.occupantGeneration) { heat.level = 0; heat.until = -1; }
  heat.ship = ship; heat.life = ship.occupantGeneration;
  owner._wakeVfx?.('bowHeat');
  return heat;
}

/** A blow taken on the plating: hot where it met, then cooling. `heading` is the way the blow went. */
function heatBow(owner, ship, level, heading) {
  const heat = heatShip(owner, ship);
  heat.level = Math.max(heat.level, level);
  heat.way = heading - (ship.rot || 0);
}

/** The bow is armed: a starter bow on boost or a launch (`bow`, whichever side leads), the Mule's plow at the end of its
 *  run-up, or Plating 3 for as long as boost is held. A plate glows hotter than a bare bow. */
export function presentPlate(owner, view, ship, fresh, bow = false) {
  const heat = heatShip(owner, ship), vx = ship.vel?.x || 0, vz = ship.vel?.z || 0;
  heat.way = bow && (vx || vz) ? Math.atan2(vz, vx) - (ship.rot || 0) : 0;
  heat.rest = bow ? 0.14 : 0.45;
  // The first receipt is the instant it arms, and for the Mule the only one.
  heat.level = Math.max(heat.level, fresh && !view.still ? (bow ? 0.4 : 0.8) : heat.rest);
  heat.until = (worldNowFor(owner.state) || 0) + HEAT_HOLD_S;
  if (fresh && !bow) {
    const { x, y, z, rot } = readPresentedPose(ship, owner.state, fromPose), r = (ship.radius || 14) * 1.1;
    owner._eventLight?.({ x: x + Math.cos(rot) * r, y, z: z + Math.sin(rot) * r }, 'collision', { color: '#ffb060', peak: 3, decay: 6, distance: 90, height: 10 });
  }
}

/** One drawn frame of that heat. False when the metal is cold. */
export function stepBowHeat(owner, dt) {
  const heat = owner._bowHeat, ship = heat?.ship;
  if (!ship) return false;
  const now = worldNowFor(owner.state) || 0, held = now <= heat.until;
  heat.level -= dt / HEAT_COOL_S;
  if (held && heat.level < heat.rest) heat.level = heat.rest;
  // An `until` far ahead is another world's: its clock went back.
  if (!(heat.level > 0.02) || ship.alive === false || ship.occupantGeneration !== heat.life || now < heat.until - 1) { heat.ship = null; heat.level = 0; return false; }
  // A real hit is brighter, so it keeps the hull until it has faded.
  if (hullHitFlashBook.level(ship.id, now, false, heat.life) > heat.level * 0.13) return true;
  const r = ship.radius || 12, way = readPresentedPose(ship, owner.state, fromPose).rot + heat.way;
  heatSpot.x = Math.cos(way) * r * 0.75; heatSpot.z = Math.sin(way) * r * 0.75; heatSpot.r = r * 0.65;
  hullHitFlashBook.noteHit(ship.id, now, heat.level, heat.life, heatSpot);
  return true;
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
