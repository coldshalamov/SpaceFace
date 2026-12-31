// PL-220 The stalled string. Three containers sit dead across the lane. Small ships come up to them one after another,
// stop, edge about, blink at each other and wait.
//
// Shove the containers off the line, tow them, ram them, throw them: the moment there is a gap the queue goes through it,
// one behind the other, lamps going, and the first of them throws you something. The containers stay where you put them.
// Leave it, and after a while they turn round and go home, and the lane stays shut.
import { roadMeeting } from '../roadMeeting.js';

const STRING = ['container 1', 'container 2', 'container 3'];
const QUEUE = ['commuter 1', 'commuter 2', 'commuter 3', 'commuter 4'];
const GAP_WU = 95;    // clear water either side of the line they fly
const PATIENCE_S = 75;

const box = (m, role, pos, rot) => m.freight(role, pos, { radius: 15, mass: 34, hull: 260, rot, label: 'Dead container' });

/** How far a body lies off the line the queue wants to fly, and how far along it. */
function onLine(m, body) {
  const dx = body.pos.x - m.jam.x, dz = body.pos.z - m.jam.z, c = Math.cos(m.lane), s = Math.sin(m.lane);
  return { along: dx * c + dz * s, across: Math.abs(dz * c - dx * s) };
}

function lineUp(m) {
  m.jam = m.spot(460, 0);
  m.lane = m.course + Math.PI / 2;
}

export const stalledStringPlant = roadMeeting({
  name: 'plants220', plId: 'pl220',

  enter(m) {
    lineUp(m);
    STRING.forEach((role, i) => box(m, role, { x: m.jam.x + Math.cos(m.course) * (i - 1) * 46, z: m.jam.z + Math.sin(m.course) * (i - 1) * 46 }, m.course + (i - 1) * 0.4));
    const c = Math.cos(m.lane), s = Math.sin(m.lane);
    QUEUE.forEach((role, i) => m.ship(role, 'ship_kestrel', { x: m.jam.x - c * (620 + i * 170), z: m.jam.z - s * (620 + i * 170) }, m.lane,
      { name: 'COMMUTER', archetype: 'commuter' }));
    m.nearS = 0;
    return !!m.body(STRING[0]) && !!m.body(QUEUE[0]);
  },

  turn(m, dt) {
    const c = Math.cos(m.lane), s = Math.sin(m.lane);
    const shut = STRING.map((role) => m.body(role)).filter((body) => {
      if (!body) return false;
      const { along, across } = onLine(m, body);
      return Math.abs(along) < 330 && across < GAP_WU;
    });
    if (!shut.length) {
      const first = QUEUE.map((role) => m.body(role)).find(Boolean);
      if (first) {
        const d = m.gap(m.roleOf(first.id), m.pilot.pos) || 1;
        m.goods('cmdty_ore_platinoid', 1, first.pos, { x: (m.pilot.pos.x - first.pos.x) / d * 45, z: (m.pilot.pos.z - first.pos.z) / d * 45 });
        m.say('COMMUTER', 'Road is open. Thank you.');
      }
      QUEUE.forEach((role) => m.lamps(role, 8));
      return m.end('cleared', { at: m.jam, stay: STRING, away: { all: m.lane }, speed: 150, note: m.lane });
    }

    // They pull up in turn, a length apart, and cannot keep still.
    QUEUE.forEach((role, i) => {
      if (!m.body(role)) return;
      const fidget = Math.sin(m.age * 0.7 + i * 2) * 14, back = 120 + i * 80 - Math.max(0, Math.sin(m.age * 0.35 - i * 0.8)) * 26;
      m.goTo(role, { x: m.jam.x - c * back - s * fidget, z: m.jam.z - s * back + c * fidget }, 130, { face: m.lane + fidget * 0.02 });
      if (Math.floor(m.age * 1.4) % 5 === i) m.lamps(role, 0.5);
    });
    // Waiting only counts while you are there to see it.
    if (m.gap(STRING[0], m.pilot.pos) < 900) m.nearS += dt;
    if (m.nearS > PATIENCE_S) giveUp(m);
  },

  struck(m, role, how) {
    if (role.startsWith('commuter') && (how === 'shot' || how === 'killed')) giveUp(m);
  },

  after: {
    cleared(m, mark) {
      const c = Math.cos(mark.note), s = Math.sin(mark.note);
      STRING.forEach((role, i) => box(m, role, { x: m.at.x - s * 130 + c * i * 44, z: m.at.z + c * 130 + s * i * 44 }, mark.note));
      m.ship('commuter 1', 'ship_kestrel', { x: m.at.x - c * 900, z: m.at.z - s * 900 }, mark.note, { name: 'COMMUTER', archetype: 'commuter' });
    },
    'turned back'(m, mark) { STRING.forEach((role, i) => box(m, role, { x: m.at.x + Math.sin(mark.note) * (i - 1) * 46, z: m.at.z - Math.cos(mark.note) * (i - 1) * 46 }, i)); },
  },

  // The lane is in use: somebody small goes up and down it.
  lingers(m, dt, mark) {
    if (mark.ending !== 'cleared' || !m.body('commuter 1')) return;
    const c = Math.cos(mark.note), s = Math.sin(mark.note), body = m.body('commuter 1');
    const along = (body.pos.x - m.at.x) * c + (body.pos.z - m.at.z) * s;
    if (along > 900) m.way = -1; else if (along < -900) m.way = 1;
    m.goTo('commuter 1', { x: m.at.x + c * 1000 * (m.way || 1), z: m.at.z + s * 1000 * (m.way || 1) }, 90);
  },
});

function giveUp(m) {
  m.end('turned back', { at: m.jam, stay: STRING, away: { all: m.lane + Math.PI }, speed: 110, note: m.lane });
}
