// PL-108 Moving house. A tug goes by with everything somebody owns strung out behind it. The chair comes off the end and
// tumbles away. The tug flies on a while, notices, turns round, and looks for it in all the wrong places.
//
// Bring the chair back, by Rope or with your nose. Or keep it. Or take more off the string, and be followed about by a
// sad tug. Whoever they are, they set up house near there afterwards, with a chair or with a gap where it should be.
import { roadMeeting } from '../roadMeeting.js';

const RACK = ['stove', 'cupboard', 'bed'];
const PACE = 62;
const LOOKS_S = 55;

const piece = (m, role, pos, i) => m.freight(role, pos, { radius: role === 'chair' ? 5 : 8 + i, mass: role === 'chair' ? 6 : 12 + i * 3, hull: 90,
  rot: i, label: role === 'chair' ? 'A chair' : `Household goods: ${role}` });

/** Home, such as it is: the tug, and what is left set out round it. */
function home(m, things) {
  m.ship('tug', 'ship_hawser', m.at, m.course, { name: 'MOVING TUG', archetype: 'tug' });
  const all = [...RACK, 'chair'];
  for (const role of things) {
    const i = all.indexOf(role), a = m.course + 0.8 + i * 1.3;
    piece(m, role, { x: m.at.x + Math.cos(a) * 85, z: m.at.z + Math.sin(a) * 85 }, i);
  }
}

/** Everything still on the string follows the piece ahead of it. */
function pull(m) {
  let ahead = m.body('tug');
  let slackAt = 62;
  for (const role of m.string) {
    const body = m.body(role);
    if (!body || !ahead) continue;
    const dx = ahead.pos.x - body.pos.x, dz = ahead.pos.z - body.pos.z, d = Math.hypot(dx, dz) || 1, slack = (d - slackAt) * 1.2;
    m.fly(role, ahead.vel.x + dx / d * slack, ahead.vel.z + dz / d * slack, { accel: 90 });
    ahead = body;
    slackAt = 40;
  }
}

export const movingHousePlant = roadMeeting({
  name: 'plants108', plId: 'pl108',

  enter(m) {
    m.heading = m.course + Math.PI / 2 + 0.25;
    const c = Math.cos(m.heading), s = Math.sin(m.heading), from = m.spot(60, -800);
    const tug = m.ship('tug', 'ship_hawser', from, m.heading, { name: 'MOVING TUG', archetype: 'tug' });
    if (!tug) return false;
    [...RACK, 'chair'].forEach((role, i) => piece(m, role, { x: from.x - c * (70 + i * 42), z: from.z - s * (70 + i * 42) }, i));
    m.string = [...RACK, 'chair'];
    m.lostAt = null;
    m.sadS = 0;
    return true;
  },

  turn(m, dt) {
    const tug = m.body('tug'), pilot = m.pilot, chair = m.body('chair');
    if (!tug) return m.end('nobody home', { at: m.at, stay: [...RACK, 'chair'] });
    // In bits: there is nothing to look for. They go on without it, and quicker.
    if (!chair) return m.end('lost', { at: m.spot(420, 380), away: { all: m.heading }, speed: 100, trail: pull });
    // The end of the string goes as it passes you.
    if (m.string.includes('chair') && chair && (m.gap('chair', pilot.pos) < 560 || m.age > 12) && m.age > 4) {
      m.string.pop();
      m.fly('chair', tug.vel.x * 0.15 + (pilot.pos.x - chair.pos.x) * 0.03, tug.vel.z * 0.15 + (pilot.pos.z - chair.pos.z) * 0.03, { accel: 999 });
      m.spin('chair', 2.2);
      m.lostAt = m.now;
      m.noticed = { x: tug.pos.x, z: tug.pos.z };
    }
    if (m.held('chair')) m.brought = true;
    // What you have hold of has come off the string.
    for (const role of [...m.string]) {
      if (!m.held(role)) continue;
      m.string.splice(m.string.indexOf(role), 1);
      if (role !== 'chair') { m.robbed = role; continue; }
      m.lostAt = m.now;
      m.noticed = { x: tug.pos.x, z: tug.pos.z };
    }
    pull(m);

    // Anything of theirs that comes back near the tug goes back on.
    for (const role of [...RACK, 'chair']) {
      if (m.string.includes(role) || !m.body(role) || m.gap(role, 'tug') > 105 || (role !== 'chair' && m.held(role))) continue;
      if (role === 'chair') {
        if (!m.brought) continue;
        m.string.push(role);
        m.pay(120);
        m.lamps('tug', 4);
        m.say('MOVING TUG', 'That was my grandmother’s chair.');
        return m.end('returned', { at: m.spot(420, 380), away: { all: m.heading }, speed: PACE, trail: pull });
      }
      m.string.push(role);
      m.robbed = null;
      m.sadS = 0;
    }

    const taken = m.robbed && m.body(m.robbed);
    if (taken) { // it trails after you, not too close
      m.sadS += dt;
      const d = m.gap('tug', taken.pos) || 1;
      m.goTo('tug', { x: taken.pos.x + (tug.pos.x - taken.pos.x) / d * 170, z: taken.pos.z + (tug.pos.z - taken.pos.z) / d * 170 }, 95, { face: Math.atan2(taken.pos.z - tug.pos.z, taken.pos.x - tug.pos.x) });
      if (d > 700 || m.sadS > 45) m.end('robbed', { at: m.spot(420, 380), stay: [m.robbed], away: { tug: m.heading }, speed: PACE, note: m.robbed, trail: pull });
      return;
    }
    if (m.lostAt == null || m.now - m.lostAt < 5) return m.fly('tug', Math.cos(m.heading) * PACE, Math.sin(m.heading) * PACE, { accel: 30 });
    const looking = m.now - m.lostAt - 5;
    if (looking > LOOKS_S) return m.end('lost', { at: m.spot(420, 380), stay: ['chair'], away: { all: m.heading }, speed: PACE, trail: pull });
    // Back and forth over where it last had it, nose swinging.
    const turn = Math.floor(looking / 9), a = m.heading + Math.PI + turn * 2.1, r = 120 + turn * 25;
    const there = { x: m.noticed.x + Math.cos(a) * r, z: m.noticed.z + Math.sin(a) * r };
    if (m.gap('chair', there) < 280) { there.x -= Math.cos(a) * r * 2; there.z -= Math.sin(a) * r * 2; }
    // The wrong place, always: it would sooner hold still than see it.
    if (!m.brought && m.gap('chair', tug.pos) < 230) { there.x = tug.pos.x * 2 - chair.pos.x; there.z = tug.pos.z * 2 - chair.pos.z; }
    m.goTo('tug', there, 44, { accel: 30, face: a + Math.sin(looking * 1.3) * 0.8 });
    if (looking % 3 < 0.2) m.lamps('tug', 0.8);
  },

  struck(m, role, how) {
    if (role === 'chair') m.brought = true;
    if (role === 'tug' && how === 'shot') m.end('robbed', { at: m.spot(420, 380), stay: ['chair'], away: { all: m.heading }, speed: 120, note: 'chair', trail: pull });
  },

  after: {
    returned(m) { home(m, [...RACK, 'chair']); },
    lost(m) { home(m, RACK); },
    'nobody home'(m) { [...RACK, 'chair'].forEach((role, i) => piece(m, role, m.spot(i * 45 - 60, (i % 2) * 40), i)); },
    robbed(m, mark) { home(m, [...RACK, 'chair'].filter((role) => role !== mark.note)); },
  },
});
