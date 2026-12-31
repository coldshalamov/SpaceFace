// PL-124 The parked light. Two posts a long way apart and a small ship that goes from one to the other as hard as it can,
// stops dead, and looks round for somebody.
//
// Stop beside it and its lamps go three times and it is off. Get to the far post first, twice, any way you can. After that
// it parks there with everything out beside a little heap of parts, and has nothing more to prove. It will race to
// wherever the post is. Break its ship's temper with a gun, or carry off a post, and it goes, and leaves one post standing.
import { roadMeeting } from '../roadMeeting.js';

const LEG = 1050;
const RACE = { speed: 212, accel: 105 };
const ALONE = { speed: 170, accel: 120 };
const AT_WU = 125;
const WINS = 2;

const POSTS = ['near post', 'far post'];
const postAt = (m, i) => m.spot((i - 0.5) * LEG, 0);
const post = (m, i, pos = postAt(m, i)) => m.freight(POSTS[i], pos, { type: 'beacon', radius: 7, mass: 22, hull: 90, label: 'A racing post' });
const light = (m, pos) => m.ship('light', 'ship_wasp', pos, m.course, { name: 'NO MARKINGS', archetype: 'courier' });
const beside = (m, i, wu = 60) => {
  const at = m.body(POSTS[i])?.pos || postAt(m, i);
  return { x: at.x - Math.sin(m.course) * wu, z: at.z + Math.cos(m.course) * wu };
};
const heap = (m, i) => m.freight(`part ${i}`, { x: m.at.x + Math.cos(i * 2.1) * 26 + Math.cos(m.course) * 50, z: m.at.z + Math.sin(i * 2.1) * 26 + Math.sin(m.course) * 50 },
  { type: 'wreck', radius: 5 + i, mass: 6 + i * 2, rot: i, label: 'Racing parts' });

/** Flat out for a post, wherever it is, and a dead stop. True on the turn it is there. */
function dash(m, i, { speed, accel }) {
  const to = beside(m, i);
  m.goTo('light', to, speed, { accel, room: 60 });
  const you = m.pilot.pos, inHisPlace = Math.hypot(you.x - to.x, you.z - to.z) < 100;
  return m.gap('light', to) < (inHisPlace ? 160 : 45);
}

export const pl124ParkedLight = roadMeeting({
  name: 'plantsPl124', plId: 'pl124',
  place: { sector: 'sector_tethys_junction', x: -2600, z: -1150, course: 0.75, room: 200 },

  enter(m) {
    post(m, 0);
    post(m, 1);
    m.on = 0; // the post it is at, or making for
    m.phase = 'there';
    m.goAt = m.now + 4;
    m.wins = 0;
    return !!light(m, beside(m, 0));
  },

  turn(m) {
    const it = m.body('light'), you = m.pilot;
    const gone = POSTS.find((role) => !m.body(role) || (!m.held(role) && m.gap(role, m.at) > LEG));
    if (!it || gone) return off(m, gone);
    if (POSTS.some((role) => m.held(role))) { m.phase = 'there'; m.goAt = m.now + 3; return m.goTo('light', beside(m, m.on), 120); }
    if (m.phase === 'go') {
      const far = m.body(POSTS[m.on]).pos;
      const first = Math.hypot(you.pos.x - far.x, you.pos.z - far.z) < AT_WU;
      const there = dash(m, m.on, RACE);
      if (!first && !there) return;
      m.phase = 'there';
      m.goAt = m.now + 6;
      if (!first) return m.lamps('light', 1);
      m.wins += 1;
      m.lamps('light', 0.5 + m.wins);
      if (m.wins >= WINS) m.phase = 'beaten';
      return;
    }
    if (m.phase === 'beaten') { // it comes in after you, and that is that
      if (!dash(m, m.on, ALONE)) return;
      m.at = beside(m, m.on);
      for (let i = 0; i < 3; i += 1) heap(m, i);
      m.goods('cmdty_ore_platinoid', 1, m.spot(80, 0));
      return m.end('parked', { at: m.at, stay: ['light', 'part 0', 'part 1', 'part 2', ...POSTS], note: m.on });
    }
    if (m.phase === 'alone') { if (dash(m, m.on, ALONE)) { m.phase = 'there'; m.goAt = m.now + 5; } return; }

    // Beside its post. Somebody has stopped next to it: three lamps, and go.
    const willing = m.gap('light', you.pos) < 230 && Math.hypot(you.vel.x, you.vel.z) < 70 && !m.held('light');
    const to = m.bearing('light', beside(m, 1 - m.on));
    if (m.gap('light', beside(m, m.on)) > 40) m.goTo('light', beside(m, m.on), ALONE.speed, { accel: ALONE.accel }); else m.turnTo('light', to, 1.6);
    if (m.phase === 'ready') {
      if (!willing && m.gap('light', you.pos) > 330) { m.phase = 'there'; m.goAt = m.now + 3; return; }
      if ((m.goAt - m.now) % 1 > 0.8) m.lamps('light', 0.1);
      if (m.now >= m.goAt) { m.phase = 'go'; m.on = 1 - m.on; }
      return;
    }
    if (willing) { m.phase = 'ready'; m.goAt = m.now + 3; return; }
    if (m.now >= m.goAt) { m.phase = 'alone'; m.on = 1 - m.on; }
  },

  struck(m, role, how) {
    if (role === 'light' && how === 'shot') off(m); else if (how === 'killed') off(m, role);
  },

  after: {
    parked(m, mark) {
      const c = Math.cos(m.course), s = Math.sin(m.course), way = mark.note ? 1 : -1; // it stands by this one
      post(m, mark.note, { x: m.at.x + s * 60, z: m.at.z - c * 60 });
      post(m, 1 - mark.note, { x: m.at.x + s * 60 - c * LEG * way, z: m.at.z - c * 60 - s * LEG * way });
      light(m, m.at);
      for (let i = 0; i < 3; i += 1) heap(m, i);
    },
    'called off'(m, mark) { if (mark.note !== 'none') post(m, mark.note || 0, m.at); }, // an older save does not say which
  },

  // Once, as you go by.
  lingers(m, dt, mark) {
    if (mark.ending !== 'parked' || m.nodded || m.gap('light', m.pilot.pos) > 300) return;
    m.nodded = true;
    m.lamps('light', 0.6);
  },
});

function off(m, lost) {
  if (lost && POSTS.includes(lost)) m.letGo(lost);
  const left = POSTS.find((role) => m.body(role));
  m.end('called off', { at: m.body(left)?.pos || m.at, stay: POSTS, speed: 210, note: left ? POSTS.indexOf(left) : 'none' });
}
