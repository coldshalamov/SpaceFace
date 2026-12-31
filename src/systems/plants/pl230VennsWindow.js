// PL-230 Venn's window. Six window lamps hang in a ring with nothing in the middle, and the ring goes round like the hand
// of a clock: tick, and stop. Tick, and stop.
//
// Lie in the middle and it draws in about you, goes once round in one long sweep, and opens again; ever after it opens to
// let you in. Take one off the ring and the others stop dead until it is back. Let go and it flies back to its hour. Take
// one clean away, or break one, and the clock runs on with a gap in it, and stops a beat each time the gap comes round.
import { roadMeeting } from '../roadMeeting.js';

const LAMPS = ['venn', 'lamp 1', 'lamp 2', 'lamp 3', 'lamp 4', 'lamp 5'];
const R = 165;
const TICK_S = 1.3;
const STEP = Math.PI / 12;
const TAKEN_WU = 750;
const SHOW_S = 9;

const lamp = (m, i, pos) => m.freight(LAMPS[i], pos, { type: 'beacon', radius: 7, mass: 14, hull: 90,
  label: i ? 'A window on the crescent' : 'Orla Venn’s window: first lit, last dark' });
const hour = (m, i, r) => ({ x: m.at.x + Math.cos(m.hand + i * Math.PI / 3) * r, z: m.at.z + Math.sin(m.hand + i * Math.PI / 3) * r });

function setOut(m, without = -1) {
  m.hand = m.course;
  LAMPS.forEach((role, i) => { if (i !== without) lamp(m, i, hour(m, i, R)); });
  return m.cast.size > 0;
}

/** Everybody to his hour. */
function hold(m, r, speed = 150) {
  LAMPS.forEach((role, i) => {
    if (!m.body(role)) return;
    m.goTo(role, hour(m, i, r), speed, { accel: 260, room: 0 });
  });
}

function tick(m, every = TICK_S) {
  if (m.now < (m.nextTick || 0)) return;
  m.nextTick = m.now + every;
  m.hand += STEP;
}

export const pl230VennsWindow = roadMeeting({
  name: 'plantsPl230', plId: 'pl230',
  place: { sector: 'sector_helios_prime', x: 2650, z: -1500, course: 0.2, room: 240 },
  outgrown: (data) => data.plantsPl230Window === true,

  enter: (m) => setOut(m),

  turn(m, dt) {
    const gone = LAMPS.findIndex((role) => !m.body(role));
    if (gone >= 0) return m.end('a gap', { at: m.at, stay: LAMPS, note: gone });
    const off = LAMPS.find((role) => m.held(role));
    if (off) { // they wait for it
      m.missing = off;
      for (const role of LAMPS) if (role !== off) m.fly(role, 0, 0, { accel: 200 });
      m.stillS = 0;
      return;
    }
    if (m.missing) {
      if (m.gap(m.missing, m.at) > TAKEN_WU) { const i = LAMPS.indexOf(m.missing); m.letGo(m.missing); return m.end('a gap', { at: m.at, stay: LAMPS, note: i }); }
      if (m.gap(m.missing, hour(m, LAMPS.indexOf(m.missing), R)) < 20) m.missing = null;
      return hold(m, R, 120);
    }
    const you = m.pilot, inside = Math.hypot(you.pos.x - m.at.x, you.pos.z - m.at.z) < 100;
    m.stillS = inside && Math.hypot(you.vel.x, you.vel.z) < 16 ? (m.stillS || 0) + dt : 0;
    if (m.stillS > 2.5) { // for an audience of one
      m.hand += (Math.PI * 2 / SHOW_S) * dt;
      hold(m, 118, 190);
      if (m.stillS > 2.5 + SHOW_S) {
        m.say('ORLA VENN', 'Best seat there is.');
        m.end('an audience', { at: m.at, stay: LAMPS });
      }
      return;
    }
    tick(m);
    hold(m, R);
  },

  after: {
    'an audience'(m) { setOut(m); },
    'a gap'(m, mark) { setOut(m, mark.note); },
  },

  lingers(m, dt, mark) {
    m.hand ??= m.course;
    if (mark.ending === 'an audience') {
      const near = Math.hypot(m.pilot.pos.x - m.at.x, m.pilot.pos.z - m.at.z);
      if (near < 520 && near > 130) return hold(m, R * 1.45); // it stops, and opens, and waits for you
      tick(m);
      return hold(m, R);
    }
    const at = Math.round((m.hand + mark.note * Math.PI / 3 - m.course) / STEP) % 6;
    tick(m, at === 0 ? TICK_S * 3 : TICK_S);
    hold(m, R);
  },
});
