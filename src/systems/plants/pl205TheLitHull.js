// PL-205 The lit hull. Out on empty ground lies one old hull with its lamps on and nobody aboard, turning slowly. Come near
// and it stops, and comes round with you as you go, always with the same side to you.
//
// Lie beside it for a bit, quite still, and it puts a small lamp out for you; it is there from then on, and turns its nose
// to you when you come. Tow it off a little way and let go, and it goes home by itself. Take it further than that and it
// gives up: the lamps go out, and there it stays. So they do at the second shot. It never says a word.
import { roadMeeting } from '../roadMeeting.js';

const GIVES_UP_WU = 900;
const BESIDE = 170;
const COMPANY_S = 9;

const hull = (m, pos) => m.ship('hull', 'ship_ironback', pos, m.course, { name: 'LIT HULL' });
const lamp = (m, pos) => m.freight('lamp', pos, { type: 'beacon', radius: 5, mass: 8, hull: 60, label: 'A lamp somebody left on' });

export const pl205TheLitHull = roadMeeting({
  name: 'plantsPl205', plId: 'pl205',
  place: { sector: 'sector_helios_prime', x: -250, z: -2250, course: 0.6 },
  outgrown: (data) => data.plantsPl205Hull === true,

  enter(m) {
    m.keptS = 0;
    m.shots = 0;
    m.darkUntil = 0;
    return !!hull(m, m.at);
  },

  turn(m, dt) {
    const it = m.body('hull'), pilot = m.pilot;
    if (!it) return m.end('dark', { at: m.at, note: 'broken' });
    const from = m.gap('hull', m.at);
    if (m.now > m.darkUntil) m.lamps('hull', 0.4);
    if (m.held('hull')) { m.carried = true; m.keptS = 0; return m.fly('hull', 0, 0); }
    if (m.carried && from > GIVES_UP_WU) return m.end('dark', { at: it.pos, stay: ['hull'] });
    if (from > 25) return m.goTo('hull', m.at, 46, { accel: 14 }); // home, with nobody at the stick
    m.carried = false;

    // It turns by itself, slowly, until it has seen you.
    if (m.gap('hull', pilot.pos) > 620) return m.turnTo('hull', it.rot + 1, 0.22);
    m.turnTo('hull', m.bearing('hull', pilot.pos) + Math.PI / 2, 0.5);
    const still = m.gap('hull', pilot.pos) < BESIDE && Math.hypot(pilot.vel.x, pilot.vel.z) < 14 && m.now > m.darkUntil;
    m.keptS = still ? m.keptS + dt : 0;
    if (m.keptS < COMPANY_S) return;
    const a = m.bearing('hull', pilot.pos), d = m.gap('hull', pilot.pos);
    lamp(m, { x: it.pos.x + Math.cos(a) * d * 0.5, z: it.pos.z + Math.sin(a) * d * 0.5 });
    m.end('company', { at: it.pos, stay: ['hull', 'lamp'] });
  },

  struck(m, role, how) {
    if (how === 'killed') return m.end('dark', { at: m.at, note: 'broken' });
    if (how !== 'shot' || m.now - (m.burstAt ?? -9) < 0.8) return; // one burst is one shot
    m.burstAt = m.now;
    m.shots += 1;
    if (m.shots > 1) return m.end('dark', { at: m.body('hull').pos, stay: ['hull'] });
    m.darkUntil = m.now + 12; // out, all of them; and one by one, on again
  },

  after: {
    company(m) { hull(m, m.at); lamp(m, m.spot(0, 85)); },
    dark(m, mark) {
      if (mark.note !== 'broken') return hull(m, m.at);
      for (let i = 0; i < 3; i += 1) m.freight(`piece ${i}`, m.spot(i * 34 - 34, (i % 2) * 30), { type: 'wreck', radius: 9, mass: 18, rot: i, label: 'What is left of an old hull' });
    },
  },

  // It knows you. It comes round to look, and the lamps go twice.
  lingers(m, dt, mark) {
    if (mark.ending !== 'company' || !m.body('hull')) return;
    if (m.gap('hull', m.pilot.pos) < 650) m.turnTo('hull', m.bearing('hull', m.pilot.pos), 0.6);
    m.lamps('hull', 0.4);
  },
});
