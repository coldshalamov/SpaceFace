// PL-50 The lost drone. A drone no bigger than a crate goes round and round a dead post in the belt. Come near and it
// takes you for the way home: it falls in beside you and does what you do. You turn, it turns. You stop, it stops.
//
// Lead it to any dock in the belt, or tow it there, and it knows where it is: it shoots off ahead and tucks itself in, and
// is there to fly beside you whenever you come. Shoot at it and it goes back to its post, and keeps the post between you
// for good. Fly off without it and it goes back to going round.
import { roadMeeting } from '../roadMeeting.js';

export const PL50_HOME_EVENT = 'plants:pl50:returnedHome'; // PL-84 counts it as a good turn

const NOTICES_WU = 430;
const DOCK_WU = 750;

const drone = (m, pos) => m.ship('drone', 'ship_kestrel', pos, m.course, { name: 'LOST DRONE', archetype: 'courier', radius: 5, mass: 5 });
const post = (m) => m.freight('post', m.at, { type: 'beacon', radius: 6, mass: 24, hull: 120, label: 'A dead post' });

/** Round a point, close and quick, with its nose out in front. */
function circle(m, at, r, speed) {
  const it = m.body('drone'), a = Math.atan2(it.pos.z - at.z, it.pos.x - at.x) + 0.7;
  m.goTo('drone', { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r }, speed, { accel: 220 });
}

/** Abeam of the pilot on whichever side it is, doing what he does, the wrong way round. */
function mirror(m, wu) {
  const it = m.body('drone'), you = m.pilot, c = Math.cos(you.rot || 0), s = Math.sin(you.rot || 0);
  const across = -(it.pos.x - you.pos.x) * s + (it.pos.z - you.pos.z) * c, side = across < 0 ? -1 : 1;
  const x = you.pos.x - s * wu * side, z = you.pos.z + c * wu * side;
  const dx = x - it.pos.x, dz = z - it.pos.z, d = Math.hypot(dx, dz) || 1, close = Math.min(150, d * 1.6);
  m.fly('drone', you.vel.x + dx / d * close, you.vel.z + dz / d * close, { accel: 300, face: d < 90 ? you.rot : Math.atan2(dz, dx) });
}

const dockNear = (m, wu) => (m.state.entityIndex?.stations || m.state.entityList)
  .find((e) => e?.type === 'station' && e.pos && !e.data?.isGate && !e.data?.isWormhole && m.gap('drone', e.pos) < wu + (e.radius || 0));

export const pl50LostDrone = roadMeeting({
  name: 'plants50', plId: 'pl50',
  place: { sector: 'sector_ceres_belt', x: 2800, z: -650, course: 2 },

  enter(m) {
    post(m);
    return !!drone(m, m.spot(60, 0));
  },

  turn(m) {
    const it = m.body('drone');
    if (!it) return m.end('broken', { at: m.at, stay: ['post'] });
    if (m.dock) { // it can see it from here
      const dx = it.pos.x - m.dock.pos.x, dz = it.pos.z - m.dock.pos.z, d = Math.hypot(dx, dz) || 1, r = (m.dock.radius || 60) + 75;
      m.goTo('drone', { x: m.dock.pos.x + dx / d * r, z: m.dock.pos.z + dz / d * r }, 260, { accel: 240 });
      if (d > r + 45) return;
      m.lamps('drone', 6);
      m.pay(240);
      m.say('DOCK HAND', 'That is ours. Where was it?');
      m.plant.bus.emit(PL50_HOME_EVENT, { droneId: it.id, t: m.now });
      return m.end('home', { at: it.pos, stay: ['drone'] });
    }
    if (m.held('drone')) { m.fly('drone', 0, 0); m.with = true; return; }
    m.dock = m.with && dockNear(m, DOCK_WU);
    const near = m.gap('drone', m.pilot.pos);
    if (!m.with && near < NOTICES_WU) { m.with = true; m.lamps('drone', 2); }
    if (m.with && near > 1100) m.with = false;
    if (m.with) mirror(m, 85);
    else circle(m, m.body('post')?.pos || m.at, 62, 74);
  },

  struck(m, role, how) {
    if (role === 'drone' && (how === 'shot' || how === 'killed')) m.end(how === 'shot' ? 'shy' : 'broken', { at: m.at, stay: ['post', 'drone'] });
  },

  after: {
    home(m) { drone(m, m.at); },
    shy(m) { post(m); drone(m, m.spot(60, 0)); },
    broken(m) { post(m); m.freight('bits', m.spot(40, 20), { type: 'wreck', radius: 4, mass: 4, label: 'Half a drone' }); },
  },

  lingers(m, dt, mark) {
    if (!m.body('drone')) return;
    const near = Math.hypot(m.pilot.pos.x - m.at.x, m.pilot.pos.z - m.at.z);
    if (mark.ending === 'home') {
      if (near < 620) mirror(m, 85); else m.goTo('drone', m.at, 150);
      return;
    }
    const at = m.body('post')?.pos || m.at;
    if (near > 520) return circle(m, at, 62, 74);
    const a = Math.atan2(at.z - m.pilot.pos.z, at.x - m.pilot.pos.x); // the post between the two of you
    m.goTo('drone', { x: at.x + Math.cos(a) * 60, z: at.z + Math.sin(a) * 60 }, 190, { accel: 260, face: a + Math.PI });
  },
});
