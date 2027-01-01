import { startTow, tow } from './climbTow.js';
import { buildQueue, queue } from './climbBarges.js';
import { buildCrane, crane } from './climbCrane.js';
import { advance, drive, remove } from './bodies.js';
import { createBreakage } from './breakage.js';

export function buildClimb(site) {
  const { state, pilot } = site;
  for (const b of state.entities.values()) if (b !== pilot) remove(site, b);
  site.lines.length = 0;
  site.bursts.length = 0;
  pilot.pos.set(0, 0, -1340);
  pilot.rot = -Math.PI / 2;
  pilot.angVel = 0;
  drive(pilot, 0, -15);
  const w = createBreakage(state.rng);
  const towers = [-1, 1].map(side => w.add({ make: 'leg', x: side*32, y: 0, z: -1560 + side*33, half: [4,24,4] }));
  site.climb = { start: state.simTime, w, towers, lamps: 0, distance: 0 };
  buildCrane(site.climb);
  buildQueue(site.climb);
}

export function climb(site, dt, input) {
  const { pilot: p, climb: c } = site;
  if (c.tow) return tow(site,dt,input);
  c.now = site.state.simTime;
  const x = p.pos.x;
  const edge = Math.max(0, Math.abs(x)-47);
  drive(p, 21*input.moveX - Math.sign(x)*edge*3, c.quiet ? -8 : -15 + 5*input.moveZ, dt*4);
  advance(p, dt);
  c.distance = -p.pos.z - 1340;
  for (const t of c.towers) {
    if (t.at===null && Math.hypot(t.x-x,t.z-p.pos.z) < 12) {
      c.hit=c.now;
      c.w.hurt(t, 5000, p.pos, p.vel);
    }
  }
  crane(c,p,input,dt);
  queue(c,p,dt);
  c.w.step(dt);
  if (c.distance >= 1440) {
    c.quiet ??= site.state.simTime;
    const seconds = site.state.simTime-c.quiet;
    c.lamps = Math.min(400, Math.floor(Math.max(0, seconds-2)*30));
    if (seconds >= 18) {
      c.done = site.state.simTime;
      startTow(site);
    }
  }
}
