import { createGameState } from '../../core/gameState.js';
import { rooms, doors } from './rooms.js';
import { advance, body, damageService, drive, remove } from './bodies.js';
import { confine } from './rock.js';
import { rope } from './rope.js';
import { buildVug, stepVug } from './vug.js';
import { buildWell, machines, contacts } from './well.js';

import { buildCabinet, cabinetDone, flyDrawer, stepCabinet } from './cabinet.js';
import { burstNine, stepNine } from './nineOut.js';
import { buildFace, stepFace } from './face.js';
import { buildRide, stepRide } from './ridein.js';
import { buildScale, scaleDone, stepScale } from './scale.js';

import { buildClimb, climb } from './climb.js';
import { buildHall, flyHall, hallContact, afterHall } from './hall.js';

export const beats = [
  { id: 'cabinet', inbound: true, start: [112, 1125], goal: 'scale', done: cabinetDone,
    camera: 54, controls: ['flight'], build: buildCabinet },
  { id: 'scale', inbound: true, start: [0, 1062], goal: 'haulway-in', done: scaleDone,
    camera: 54, controls: ['flight', 'rope'], build: buildScale },
  { id: 'haulway-in', inbound: true, start: [0, 1004], goal: 'nine-in',
    done: s => s.pilot.pos.z > -125 && !s.pilot.line && !s.pilot.flying,
    camera: 54, controls: ['flight', 'rope'], build(site) {
      Object.assign(site.pilot, { mass: 1.9, radius: 2.4, rot: Math.PI / 2 });
      site.doors[1].open = site.doors[2].open = true;
      buildRide(site);
    } },
  { id: 'nine-in', inbound: true, start: [0, 40], done: () => false,
    camera: 54, controls: ['flight','fire','rope'], build(site) {
      site.ride = null;
      Object.assign(site.pilot, { mass: 1.9, radius: 2.4, rot: Math.PI/2 });
      buildFace(site);
    } },
  { id: 'nine-out', start: [6,21], camera: 54, controls: ['flight','rope'], build: burstNine, done: () => false },
  { id: 'well', start: [0, 143], goal: 'haulway', done: s => s.out && s.pilot.pos.z < -500,
    camera: 230, controls: ['flight', 'rope', 'shove', 'pull', 'fire'] },
  { id: 'haulway', start: [0, 510], goal: 'cabinet-out', done: s => s.pilot.pos.z < -1005,
    build(site) { site.doors[1].open = true; },
    camera: 230, controls: ['flight', 'rope', 'shove', 'pull', 'fire'] },
  { id: 'cabinet-out', start: [0, 1042], goal: 'climb', done: s => s.hall.title && s.state.simTime - s.hall.title >= 6.35, build: buildHall,
    camera: 30, controls: ['flight', 'rope', 'fire'] },
  { id: 'tow', start: [0, 2887], done: s => !!s.climb.tow?.end, build(site) {
      buildHall(site);
      buildClimb(site);
      site.pilot.pos.z=-2887;
      drive(site.pilot,0,-8);
      Object.assign(site.climb,{ quiet:-16, distance:1547, lamps:400 });
    }, camera:30, controls:['flight','rope','pull','shove','fire'] },
  { id: 'vug', start: [6, -26], camera: 14, controls: ['flight', 'rope'], done: s => s.vug.done,
    build(site) {
      Object.assign(site.pilot, { mass: 1.9, radius: 2.4 });
      buildVug(site);
      site.vug.at = site.vug.from = 8;
    } },
  { id: 'climb', start: [0, 1340], done: s => !!s.climb.done, build(site) {
      if (!site.hall) buildHall(site);
      buildClimb(site);
    },
    camera: 30, controls: ['flight', 'rope', 'fire'] },
];

export function enterTare(beatId = 'cabinet') {
  // An isolated Adventure instance. No session profile, sector population,
  // onboarding quiet window or autosave writer owns anything in this roster.
  const state = createGameState(612);
  state.mode = 'flight';
  state.world.currentSectorId = 'tare';
  const beat = beats.find(b => b.id === beatId) || beats[0];
  const site = { state, rooms, doors: doors.map(d => ({ ...d })), beat,
    damage: damageService(state), lines: [], bursts: [],
    held(b) { return this.lines.some(l => l.b === b); } };
  site.pilot = body(site, 'pilot', ...beat.start, 1899, 3.1, { hull: 20, maxHull: 20, rot: -Math.PI / 2 });
  state.playerId = site.pilot.id;
  if (!beat.inbound && !['cabinet-out', 'climb', 'tow', 'vug'].includes(beat.id)) buildWell(site);
  beat.build?.(site);
  if (beat.id === 'haulway') {
    site.out = site.caught = site.fist.end = -10;
    site.doors[2].broken = true;
  }
  return site;
}

export function leaveTare(site) {
  for (const b of site.state.entities.values()) remove(site, b);
  site.state.playerId = 0;
  site.lines.length = site.bursts.length = 0;
  site.state.mode = 'menu';
}

function fly(site, dt, input) {
  const p = site.pilot;
  const aim = input.aimWorld;
  p.rot = Math.atan2(aim.z - p.pos.z, aim.x - p.pos.x);
  if (site.returning) {
    // The second cast sweeps past the ladle, clear of its carrying foot.
    const target = site.recall.second ? 76 : 38;
    drive(p, (target-p.pos.x)*2.4, 164, .35);
    return;
  }
  if (site.fist.impulse && site.state.simTime - site.fist.end < 0.4) {
    drive(p, 0, 0, dt * 12);
    return;
  }
  const moving = Math.hypot(input.moveX, input.moveZ);
  const inside = site.beat.id === 'haulway';
  const cruise = inside ? 39 : 170;
  const rate = (input.boost ? (inside ? 65 : 420) : cruise) / Math.max(1, moving);
  let vx = input.moveX * rate, vz = input.moveZ * rate;
  // Pay out a fixed catch under thrust. The winch still takes the
  // strain, but holding a head cannot pin the pilot in both axes.
  if (site.lines.some(l => l.b.fixed)) {
    vx *= .48;
    vz *= .48;
  }
  // Round the two square shoulders into the shutter under forward thrust.
  if (!inside && input.moveZ < 0 && !input.moveX && p.pos.z < -418 && Math.abs(p.pos.x) > 15) {
    vx = -Math.sign(p.pos.x)*Math.min(rate*.64, (Math.abs(p.pos.x)-15)*6);
  }
  // Unpowered, brake the pair's drift without damping its orbit.
  if (!moving && !input.brake) {
    let m = p.mass, x = 0, z = 0;
    for (const { b } of site.lines) {
      if (b.fixed) continue;
      x += (p.vel.x - b.vel.x) * b.mass;
      z += (p.vel.z - b.vel.z) * b.mass;
      m += b.mass;
    }
    vx = x / m;
    vz = z / m;
  }
  drive(p, vx, vz, Math.min(1, dt * 23));
}

export function tickTare(site, input = site.state.input) {
  const dt = 1 / 60;
  const { state } = site;
  if (state.mode !== 'flight') return;
  state.simTime += dt;
  state.tick++;
  if (site.nine) {
    stepNine(site,dt,input);
    if (site.nine.done) {
      site.missing = new Set(site.nine.slabs.flatMap(s => s.people)
        .map(d => d.number).filter(id => !site.rescued.has(id)));
      site.nine=null;
      site.beat=beats.find(b=>b.id==='well');
      site.wellStart=state.simTime;
      drive(site.pilot,0,-25);
    }
    return;
  }
  if (site.vug) {
    if (state.simTime < site.vug.from) return;
    stepVug(site, dt, input);
    advance(site.pilot, dt);
    return;
  }
  if (site.climb) return climb(site, dt, input);
  if (site.hall?.dent && state.simTime - site.hall.dent < .5) {
    site.hall.start += dt;
    return;
  }
  if (site.hall) flyHall(site, dt, input);
  else if (site.beat.id === 'cabinet') stepCabinet(site, dt, input);
  else if (site.face) stepFace(site, dt, input);
  else if (site.ride) stepRide(site, dt, input);
  else if (site.beat.inbound) {
    flyDrawer(site, dt, input);
    if (site.beat.id === 'scale') stepScale(site, dt, input);
  } else {
    fly(site, dt, input);
    machines(site, dt, input);
    rope(site, dt, input);
  }
  for (const b of state.entities.values()) {
    if (b.gone || (b.kind === 'wagon' && site.ride)) continue;
    const steps = b.fixed || b.life != null ? 1 : Math.max(1, Math.ceil(Math.hypot(b.vel.x, b.vel.z) * dt / b.radius));
    for (let n = 0; n < steps; n++) {
      advance(b, dt / steps);
      if (site.hall) hallContact(site, b);
      else if (!(site.face && b.kind === 'guard') && !b.fixed && !b.sunk && b.life == null) confine(site, b);
    }
    if (b.life != null && !(site.hall && b.kind === 'pod')) {
      b.pos.y -= dt * 14;
      if ((b.life -= dt) <= 0) remove(site, b);
    }
  }
  if (site.hall) afterHall(site, dt);
  else if (!site.beat.inbound) contacts(site, dt);
  site.bursts = site.bursts.filter(e => state.simTime - e.at < 1);
  site.lines = site.lines.filter(l => !l.b.broken);
  if (site.beat.done(site)) {
    const next = beats.find(b => b.id === site.beat.goal);
    if (!next) return;
    if (site.beat.inbound) {
      for (const b of state.entities.values()) if (b !== site.pilot) remove(site, b);
    }
    site.beat = next;
    next.build?.(site);
  }
}
