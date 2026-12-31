// PL-274 The coffee hatch. A tug lies in the middle of a ring of small ships and serves them: it comes round to one,
// a mug sails across, the ship hops out to catch it, and it comes round to the next. There is a place free in the ring.
//
// Take the place, or any place, and lie still, and you get yours: the place is kept for you after that. Tow the tug and the whole
// ring comes along round it, still being served; let it go somewhere else and that is where they are from then on.
// Shoot, or pinch the mugs, and the hatch bangs shut and everybody goes, and nothing is left of it but empties.
import { roadMeeting } from '../roadMeeting.js';

const REGULARS = ['regular 1', 'regular 2', 'regular 3', 'regular 4'];
const RING = 235;
const MOVED_WU = 700;
const EVERY_S = 3.6;

/** Places round the ring, a fifth of the way apart. The last one is free. */
const seat = (m, i, r = RING) => {
  const at = m.body('hatch')?.pos || m.at, a = m.course + i * Math.PI * 0.4;
  return { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r };
};

function setOut(m) {
  const hatch = m.ship('hatch', 'ship_hawser', m.at, m.course, { name: 'COFFEE HATCH', archetype: 'tug' });
  REGULARS.forEach((role, i) => m.ship(role, 'ship_kestrel', seat(m, i), m.course + i * Math.PI * 0.4 + Math.PI, { name: 'REGULAR', archetype: 'commuter' }));
  return hatch;
}

const toss = (m, role, to, label) => {
  const hatch = m.body('hatch'), a = m.bearing('hatch', to), at = { x: hatch.pos.x + Math.cos(a) * 34, z: hatch.pos.z + Math.sin(a) * 34 };
  const mug = m.freight(role, at, { radius: 3, mass: 2, hull: 20, rot: a, label });
  if (!mug) return;
  m.fly(role, hatch.vel.x + Math.cos(a) * 78, hatch.vel.z + Math.sin(a) * 78, { accel: 9999 });
  m.spin(role, 4);
};

const waiting = (m) => {
  const you = m.pilot;
  return m.gap('hatch', you.pos) < RING + 110 && Math.hypot(you.vel.x, you.vel.z) < 30 && !m.held('hatch');
};

/** One round of the ring. Gives back 'yours' on the turn the pilot's own mug is on its way. */
function serve(m) {
  if (!m.body('hatch')) return null;
  REGULARS.forEach((role, i) => {
    if (m.turnOf === role && m.body('mug')) return;
    const at = seat(m, i);
    m.goTo(role, at, 135, { room: 60, face: m.gap(role, at) < 40 ? m.bearing(role, 'hatch') : null });
  });
  const mug = m.body('mug');
  if (mug) {
    if (m.held('mug')) { m.letGo('mug'); m.pinched = (m.pinched || 0) + 1; return null; } // yours now
    if (!m.body(m.turnOf)) { m.letGo('mug'); return null; }
    m.goTo(m.turnOf, { x: mug.pos.x + mug.vel.x * 0.4, z: mug.pos.z + mug.vel.z * 0.4 }, 95, { room: 0, accel: 120, face: m.bearing(m.turnOf, 'mug') });
    if (m.gap(m.turnOf, 'mug') < 30) { m.take(mug); m.cast.delete('mug'); m.lamps(m.turnOf, 1); }
    return null;
  }
  const there = REGULARS.filter((role) => m.body(role));
  const round = [...there, ...(waiting(m) && !m.yours ? ['you'] : [])];
  m.next ??= m.now + EVERY_S;
  const role = round[(m.count || 0) % round.length];
  if (!role) return null;
  const to = role === 'you' ? m.pilot.pos : m.body(role).pos;
  if (!m.held('hatch')) m.turnTo('hatch', m.bearing('hatch', to), 1.4);
  if (m.now < m.next) return null;
  m.next = m.now + EVERY_S;
  m.count = (m.count || 0) + 1;
  if (role === 'you') { m.yours = true; toss(m, 'your mug', to, 'A mug that clips to the dash'); return 'yours'; }
  m.turnOf = role;
  toss(m, 'mug', to, 'A mug, half full');
  return null;
}

export const coffeeHatchPlant = roadMeeting({
  name: 'plantsPl274', plId: 'pl274',
  place: { sector: 'sector_helios_prime', x: 620, z: 1950, course: 0.4, room: 320 },
  outgrown: (data) => data.plantsPl274Hatch === true || data.plantsPl274Mug === true,

  enter: (m) => !!setOut(m),

  turn(m) {
    const hatch = m.body('hatch');
    if (!hatch) return shut(m);
    if (!m.held('hatch') && m.gap('hatch', m.at) > MOVED_WU) return m.end('moved', { at: hatch.pos, stay: ['hatch', ...REGULARS] });
    if (serve(m) === 'yours') {
      m.say('COFFEE HATCH', 'That place is yours, then.');
      return m.end('regular', { at: hatch.pos, stay: ['hatch', ...REGULARS, 'your mug'] });
    }
    if (m.pinched > 2) shut(m);
  },

  struck(m, role, how) { if (role !== 'mug' && (how === 'shot' || how === 'killed')) shut(m); },

  after: {
    regular: setOut,
    moved: setOut,
    shut(m) { for (let i = 0; i < 4; i += 1) m.freight(`empty ${i}`, seat(m, i, 40 + i * 14), { radius: 3, mass: 2, hull: 20, rot: i, label: 'An empty mug' }); },
  },

  lingers(m, dt, mark) { if (mark.ending !== 'shut') serve(m); },
});

const shut = (m) => m.end('shut', { at: m.body('hatch')?.pos || m.at, speed: 150 });
