// PL-132 The dark stretch. A lone hauler at the edge of an empty reach where two hulks lie. He starts across, stops,
// backs off, looks at you, starts again.
//
// Fly beside him and he goes. Get too far ahead and he waits; leave him and he creeps back. Take him over on the Rope if
// you like. On the other side he lights a buoy, and the stretch has lamps from then on. Frighten him and he goes home,
// and is still sitting at the edge the next time you come by.
import { roadMeeting } from '../roadMeeting.js';

const LENGTH = 1250;
const BESIDE = 300;

const along = (m, wu, aside = 0) => ({ x: m.from.x + Math.cos(m.way) * wu - Math.sin(m.way) * aside, z: m.from.z + Math.sin(m.way) * wu + Math.cos(m.way) * aside });
const hulk = (m, role, wu, aside, rot) => m.freight(role, along(m, wu, aside), { type: 'wreck', radius: 16, mass: 60, hull: 200, rot, label: 'Old hulk' });
const buoy = (m, role, wu) => m.freight(role, along(m, wu, 40), { type: 'beacon', radius: 5, mass: 8, hull: 60, label: 'Somebody’s lamp' });

export const darkStretchPlant = roadMeeting({
  name: 'plants132', plId: 'pl132', reach: LENGTH + 400,

  enter(m) {
    m.from = m.spot(400, 0);
    m.way = m.course + 0.7;
    m.aloneS = 0;
    hulk(m, 'hulk 1', 430, 150, 0.6);
    hulk(m, 'hulk 2', 860, -140, 2.4);
    return !!m.ship('hauler', 'ship_mule', m.from, m.way, { name: 'LONE HAULER' });
  },

  turn(m, dt) {
    const hauler = m.body('hauler');
    if (!hauler) return m.end('lost', { at: m.from, stay: ['hulk 1', 'hulk 2'], note: m.way });
    const c = Math.cos(m.way), s = Math.sin(m.way);
    const done = (hauler.pos.x - m.from.x) * c + (hauler.pos.z - m.from.z) * s;
    const him = m.pilot.pos, d = m.gap('hauler', him);
    const toYou = Math.atan2(him.z - hauler.pos.z, him.x - hauler.pos.x);

    if (done > LENGTH) {
      buoy(m, 'lamp 3', LENGTH);
      m.lamps('hauler', 6);
      m.goods('cmdty_ore_platinoid', 1, hauler.pos, { x: (him.x - hauler.pos.x) / (d || 1) * 40, z: (him.z - hauler.pos.z) / (d || 1) * 40 });
      m.say('LONE HAULER', 'Did not feel so far.');
      return m.end('across', { at: m.from, stay: ['hulk 1', 'hulk 2', 'lamp 3'], away: { hauler: m.way }, note: m.way });
    }
    if (m.held('hauler')) return m.fly('hauler', 0, 0);

    if (d < BESIDE) {
      m.aloneS = 0;
      // He goes when you go, a little ahead of you or a little behind, and never faster than he dares.
      const lead = done - ((him.x - m.from.x) * c + (him.z - m.from.z) * s);
      const pace = Math.max(26, Math.min(92, 78 - lead * 0.25));
      const aside = -(hauler.pos.x - m.from.x) * s + (hauler.pos.z - m.from.z) * c;
      return m.fly('hauler', c * pace + s * aside * 0.4, s * pace - c * aside * 0.4, { accel: 40, face: m.way });
    }
    m.aloneS += dt;
    // Nobody with him: out a bit, back a bit, a look at you.
    const nerve = Math.sin(m.age * 0.55);
    const pace = m.aloneS > 6 && done > 60 ? -30 : nerve * 30;
    if (nerve < -0.6) m.lamps('hauler', 0.4);
    m.fly('hauler', c * pace, s * pace, { accel: 30, face: nerve > 0 ? m.way : toYou });
  },

  struck(m, role, how) {
    if (role === 'hauler' && how !== 'killed') m.end('turned back', { at: m.from, stay: ['hulk 1', 'hulk 2'], away: { hauler: m.way + Math.PI }, speed: 130, note: m.way });
  },

  after: {
    across(m, mark) { set(m, mark); buoy(m, 'lamp 1', 60); buoy(m, 'lamp 2', 640); buoy(m, 'lamp 3', LENGTH); },
    lost(m, mark) { set(m, mark); },
    'turned back'(m, mark) { set(m, mark); m.ship('hauler', 'ship_mule', m.from, m.way, { name: 'LONE HAULER' }); },
  },

  // Once frightened, he watches you all the way past.
  lingers(m) {
    const hauler = m.body('hauler');
    if (hauler && m.gap('hauler', m.pilot.pos) < 600) m.fly('hauler', 0, 0, { face: Math.atan2(m.pilot.pos.z - hauler.pos.z, m.pilot.pos.x - hauler.pos.x) });
  },
});

function set(m, mark) {
  m.from = m.at;
  m.way = mark.note;
  hulk(m, 'hulk 1', 430, 150, 0.6);
  hulk(m, 'hulk 2', 860, -140, 2.4);
}
