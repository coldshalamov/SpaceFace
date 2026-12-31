// PL-123 Someone's course. Five posts stand in a zigzag with nothing else near them. A small ship goes in and out between
// them, end to end, stops, thinks about it, and does it again.
//
// Fly it as he does, one side and then the other and no slower than he is, and he puts up a sixth post. He flies whatever
// is there: drag a post somewhere else and he goes round it there. Take one right away, or break one, and he packs up,
// and what is left of his course stands there with nobody on it.
import { roadMeeting } from '../roadMeeting.js';

const POSTS = ['post 1', 'post 2', 'post 3', 'post 4', 'post 5', 'post 6'];
const SPACE = 165;
const NEAR = 135;     // how close to a post counts as going round it
const RUN_S = 13;
const HIS_WU_S = 128;
const AWAY_WU = 720;

const spotOf = (m, i) => m.spot((i - 2) * SPACE, i % 2 ? 26 : -26);
const post = (m, i, pos = spotOf(m, i)) => m.freight(POSTS[i], pos, { type: 'beacon', radius: 6, mass: 10, hull: 45, label: 'A planted post' });
const builder = (m) => m.ship('builder', 'ship_wasp', m.spot(-2.9 * SPACE, 0), m.course, { name: 'THE BUILDER', archetype: 'courier' });
const standing = (m) => POSTS.filter((role) => m.body(role));

/** In and out between the posts, wherever they are now, to the end; a breather; and back. */
function fly(m) {
  const row = standing(m), c = Math.cos(m.course), s = Math.sin(m.course);
  if (!row.length || !m.body('builder')) return;
  if (m.leg == null) { m.leg = 0; m.way = 1; m.restUntil = m.now + 2; }
  if (m.now < m.restUntil) return m.turnTo('builder', m.course + (m.way > 0 ? 0 : Math.PI), 1.5);
  const past = m.leg >= row.length || m.leg < 0;
  const by = m.body(row[Math.max(0, Math.min(row.length - 1, m.leg))]).pos;
  const side = (m.leg % 2 ? 1 : -1) * 62;
  const to = past ? { x: by.x + c * SPACE * 0.8 * m.way, z: by.z + s * SPACE * 0.8 * m.way } : { x: by.x - s * side, z: by.z + c * side };
  if (m.gap('builder', to) > 46) {
    const a = m.bearing('builder', to);
    return m.fly('builder', Math.cos(a) * HIS_WU_S, Math.sin(a) * HIS_WU_S, { accel: 330 });
  }
  if (!past) { m.leg += m.way; return; }
  m.way = -m.way;
  m.leg += m.way;
  m.restUntil = m.now + 3;
}

/** The pilot's own go at it: every post in turn, a different side each time. True when he has done it. */
function run(m) {
  const row = standing(m).map((role) => m.body(role).pos), you = m.pilot.pos;
  const c = Math.cos(m.course), s = Math.sin(m.course);
  const along = (p) => p.x * c + p.z * s, across = (p) => -p.x * s + p.z * c;
  const was = m.youWere || you;
  m.youWere = { x: you.x, z: you.z };
  for (let i = 0; i < row.length; i += 1) {
    const before = along(was) - along(row[i]), after = along(you) - along(row[i]);
    if (before * after > 0 || before === after) continue;
    const off = across(you) - across(row[i]), way = after > before ? 1 : -1, side = Math.sign(off);
    const go = m.go;
    const first = i === (way > 0 ? 0 : row.length - 1);
    if (Math.abs(off) > NEAR) { m.go = null; continue; }
    if (go && go.way === way && go.next === i && side !== go.side && m.now - go.from < RUN_S) {
      go.side = side;
      go.next += way;
      if (go.next < 0 || go.next >= row.length) { m.go = null; return row.length >= 4; }
    } else m.go = first ? { way, side, next: i + way, from: m.now } : null;
  }
  return false;
}

export const someonesCoursePlant = roadMeeting({
  name: 'plantsPl123', plId: 'pl123',
  place: { sector: 'sector_helios_prime', x: -2150, z: 500, course: 1.1, room: 420 },

  enter(m) {
    for (let i = 0; i < 5; i += 1) post(m, i);
    return !!builder(m);
  },

  turn(m) {
    const him = m.body('builder');
    if (!him) return packUp(m);
    for (const role of standing(m)) {
      if (m.held(role)) {
        // Somebody has hold of one of his. He comes and keeps an eye on it.
        const at = m.body(role).pos, d = m.gap('builder', at) || 1;
        m.goTo('builder', { x: at.x + (him.pos.x - at.x) / d * 150, z: at.z + (him.pos.z - at.z) / d * 150 }, 150, { face: m.bearing('builder', at) });
        m.lamps('builder', 0.4);
        m.go = null;
        if (m.gap(role, m.at) > AWAY_WU + 200) packUp(m, role);
        return;
      }
      if (m.gap(role, m.at) > AWAY_WU) return packUp(m, role);
    }
    if (run(m)) {
      m.say('THE BUILDER', 'Clean. That earns a harder one.');
      m.pay(150);
      post(m, 5);
      m.lamps('builder', 6);
      return m.end('clean', { at: m.at, stay: [...POSTS, 'builder'] });
    }
    fly(m);
  },

  struck(m, role, how) {
    if (role === 'builder' ? how === 'shot' : how === 'killed') packUp(m, how === 'killed' ? role : null);
  },

  after: {
    clean(m) { for (let i = 0; i < 6; i += 1) post(m, i); builder(m); },
    'packed up'(m, mark) { // an older save says how many were left, not which
      for (const i of Array.isArray(mark.note) ? mark.note : Array(mark.note || 0).keys()) post(m, i);
    },
  },

  lingers(m, dt, mark) { if (mark.ending === 'clean') fly(m); },
});

function packUp(m, lost) {
  if (lost) m.letGo(lost); // yours, or nobody's
  m.end('packed up', { at: m.at, stay: POSTS, away: { builder: m.course + Math.PI }, speed: 150, note: standing(m).map((role) => POSTS.indexOf(role)) }); // which, not how many
}
