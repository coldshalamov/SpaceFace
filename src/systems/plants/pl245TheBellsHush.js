// PL-245 The Bell's hush. A great bell hangs in empty ground with three ships about it. A tug backs off, runs at it and
// butts it. The blow goes out in a ring and rocks everybody it passes, you too; then nobody moves.
//
// Keep still through a hush with them and they all turn and give you a lamp: you belong there after that. Fire a gun in the
// quiet, and every nose comes round to you and they go, and the Bell hangs there alone. Ring it yourself, however you
// like. Tow it off and they come along behind it, and set up again wherever you leave it.
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { roadMeeting } from '../roadMeeting.js';

export const PL_245_RING_EVENT = 'plants:pl245:ring'; // the Bell's twin and Static's radio both listen for it

const FLOCK = ['listener 1', 'listener 2', 'listener 3'];
const RING = 270;
const WAVE = { wuS: 290, reach: 640, push: 34 };
const HUSH_S = 11;
const MOVED_WU = 800;

const bell = (m, pos) => m.freight('bell', pos, { type: 'beacon', radius: 14, mass: 120, hull: 4000, label: 'The Bell', plantsPl245Bell: true });
const seat = (m, i, at) => {
  const a = m.course + 0.9 + i * 1.75;
  return { x: at.x + Math.cos(a) * RING, z: at.z + Math.sin(a) * RING };
};
const back = (m, at) => ({ x: at.x - Math.cos(m.course) * 300, z: at.z - Math.sin(m.course) * 300 });

function setOut(m) {
  bell(m, m.at);
  FLOCK.forEach((role, i) => m.ship(role, i % 2 ? 'ship_drifter' : 'ship_mule', seat(m, i, m.at), m.course + 0.9 + i * 1.75 + Math.PI, { name: 'BELL WATCH' }));
  m.nextRun = m.now + 4;
  return m.ship('ringer', 'ship_hawser', back(m, m.at), m.course, { name: 'BELL TUG', archetype: 'tug' });
}

function ring(m) {
  const it = m.body('bell');
  if (!it || m.now - (m.rungAt ?? -9) < 3) return;
  m.rungAt = m.now;
  m.passed = new Set([it.id]);
  m.stirred = false;
  m.nextRun = m.now + HUSH_S + 5;
  m.spin('bell', 1.6);
  m.plant.bus.emit(PL_245_RING_EVENT, { hushUntil: m.now + HUSH_S, t: m.now });
}

/** The blow goes outward and gives everything it passes one push. */
function wave(m) {
  const it = m.body('bell'), front = (m.now - m.rungAt) * WAVE.wuS;
  if (front > WAVE.reach + 60) return;
  for (const body of m.state.entityList) {
    if (body.alive === false || !body.pos || !body.vel || !(body.mass < 1e4) || body.type === 'station' || body.type === 'projectile' || m.passed.has(body.id)) continue;
    const dx = body.pos.x - it.pos.x, dz = body.pos.z - it.pos.z, d = Math.hypot(dx, dz) || 1;
    if (d > front || d > WAVE.reach) continue;
    m.passed.add(body.id);
    const j = WAVE.push * (1 - d / WAVE.reach * 0.6) * body.mass / d;
    queuePhysicsImpulse(body, { x: dx * j, y: 0, z: dz * j }, { source: 'plants:pl245' });
  }
}

/** One turn of the round: run, butt, ring, hush. Gives back 'kept' when the pilot sat a hush out, 'broken' when he fired in it. */
function toll(m) {
  const it = m.body('bell'), since = m.now - (m.rungAt ?? -99), you = m.pilot;
  if (since < HUSH_S) {
    wave(m);
    for (const role of [...FLOCK, 'ringer']) if (m.body(role) && since > 1.6) m.fly(role, 0, 0, { accel: 26 });
    if (since > 3.5 && Math.hypot(you.vel.x, you.vel.z) > 30) m.stirred = true;
    return m.fired ? 'broken' : null;
  }
  const kept = m.passed && !m.stirred && m.gap('bell', you.pos) < 560;
  m.passed = null;
  if (kept) return 'kept';
  FLOCK.forEach((role, i) => m.goTo(role, seat(m, i, it.pos), 90, { accel: 40, face: m.gap(role, seat(m, i, it.pos)) < 40 ? m.bearing(role, 'bell') : null }));
  if (!m.body('ringer')) return null;
  if (m.held('bell') || m.now < m.nextRun) m.goTo('ringer', back(m, it.pos), 100, { accel: 60, face: m.bearing('ringer', 'bell') });
  else if (m.gap('ringer', 'bell') < 14 + 34) ring(m);
  else { const a = m.bearing('ringer', 'bell'); m.fly('ringer', Math.cos(a) * 125, Math.sin(a) * 125, { accel: 90, face: a }); }
  return null;
}

export const pl245TheBellsHush = roadMeeting({
  name: 'plantsPl245', plId: 'pl245',
  place: { sector: 'sector_ceres_belt', x: -450, z: -2700, course: 0.5, room: 330 },

  enter: (m) => !!setOut(m),

  turn(m) {
    const it = m.body('bell');
    if (!it) return scatter(m);
    if (!m.held('bell') && m.gap('bell', m.at) > MOVED_WU) return m.end('moved', { at: it.pos, stay: ['bell', 'ringer', ...FLOCK] });
    const heard = toll(m);
    if (heard === 'broken') return scatter(m);
    if (heard === 'kept') {
      FLOCK.forEach((role) => m.lamps(role, 5));
      m.end('kept', { at: it.pos, stay: ['bell', 'ringer', ...FLOCK] });
    }
  },

  struck(m, role, how) {
    if (role === 'bell') return ring(m); // that is one way of doing it
    if (how === 'shot' || how === 'killed') scatter(m);
  },

  hears: {
    'combat:fire'(m, shot) {
      if (m.passed && (shot.shooterId ?? shot.ownerId) === m.state.playerId && m.now - m.rungAt > 1.5 && m.gap('bell', m.pilot.pos) < 900) m.fired = true;
    },
  },

  after: {
    kept: setOut,
    moved: setOut,
    alone(m) { bell(m, m.at); },
  },

  lingers(m, dt, mark) {
    if (mark.ending === 'alone' || !m.body('bell')) return;
    m.fired = false;
    // One of theirs: they give you a lamp after each.
    if (toll(m) === 'kept') FLOCK.forEach((role) => m.lamps(role, 4));
  },
});

function scatter(m) {
  FLOCK.forEach((role) => m.lamps(role, 1.5));
  m.end('alone', { at: m.body('bell')?.pos || m.at, stay: ['bell'], speed: 120 });
}
