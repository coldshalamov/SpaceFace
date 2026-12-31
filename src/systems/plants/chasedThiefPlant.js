// PL-158 The chased thief. A laden skiff comes across your bow with two haulers behind it, and uses you as cover: it
// keeps you between itself and them, round and round, until somebody loses patience.
//
// Put the Rope on the skiff and the haulers catch up, take back what is theirs and pay you; the empty skiff stays there.
// Get in a hauler's face, or on his tail with the Rope, and they give it up; the thief throws you a crate, and lies low
// near there from then on. Do neither and the chase goes on without you.
import { roadMeeting } from '../roadMeeting.js';

const HAULERS = ['hauler a', 'hauler b'];
const WAIT_S = 50;

function gotAway(m) {
  const thief = m.body('thief'), pilot = m.pilot;
  if (!thief) return;
  const d = m.gap('thief', pilot.pos) || 1;
  m.goods('cmdty_ore_platinoid', 1, thief.pos, { x: (pilot.pos.x - thief.pos.x) / d * 60, z: (pilot.pos.z - thief.pos.z) / d * 60 });
  m.say('SKIFF', 'Obliged.');
  m.end('got away', { at: m.spot(260, 420), speed: 170 });
}

export const chasedThiefPlant = roadMeeting({
  name: 'plants158', plId: 'pl158',

  enter(m) {
    const down = m.course + Math.PI / 2;
    m.faceS = 0;
    m.caughtS = 0;
    HAULERS.forEach((role, i) => m.ship(role, 'ship_mule', m.spot(60 + i * 90, -1150 - i * 60), down, { name: 'ANGRY HAULER' }));
    const thief = m.ship('thief', 'ship_drifter', m.spot(0, -860), down, { name: 'SKIFF', archetype: 'courier' });
    if (thief) thief.data.loaded = true;
    return !!thief;
  },

  turn(m, dt) {
    const thief = m.body('thief'), pilot = m.pilot;
    const chasers = HAULERS.map((role) => m.body(role)).filter(Boolean);
    if (!thief) return m.part();
    if (!chasers.length) return gotAway(m);

    // The haulers go for him, round you and not through you.
    let closest = Infinity;
    for (const role of HAULERS) {
      const hauler = m.body(role);
      if (!hauler) continue;
      closest = Math.min(closest, m.gap(role, 'thief'));
      const dx = thief.pos.x - hauler.pos.x, dz = thief.pos.z - hauler.pos.z, d = Math.hypot(dx, dz) || 1;
      m.goTo(role, { x: thief.pos.x - dx / d * 130, z: thief.pos.z - dz / d * 130 }, 118, { room: 190, face: Math.atan2(dz, dx) });
    }

    // Nose to nose with one of them, or the Rope on him: that is taking sides.
    const faced = HAULERS.some((role) => m.gap(role, pilot.pos) < 120 || m.roped(role));
    m.faceS = faced && !m.held('thief') ? m.faceS + dt : 0;
    if (m.faceS > 2) return gotAway(m);

    if (m.held('thief')) {
      m.fly('thief', 0, 0);
      m.caughtS = closest < 210 ? m.caughtS + dt : 0;
      if (m.caughtS > 1.5) {
        thief.data.loaded = false;
        m.pay(300);
        m.say('ANGRY HAULER', 'That is ours. Thank you.');
        m.plant.bus.emit('plants:chasedThief', { kind: 'lined', thiefId: thief.id, podId: null, t: m.now });
        m.end('caught', { at: thief.pos, stay: ['thief'], away: { all: m.course - Math.PI / 2 }, speed: 80 });
      }
      return;
    }
    if (m.age > WAIT_S) return m.part({ away: { all: m.course + Math.PI / 2 }, speed: 130 });

    // The thief keeps you between himself and the nearest of them.
    const hx = chasers[0].pos.x - pilot.pos.x, hz = chasers[0].pos.z - pilot.pos.z, h = Math.hypot(hx, hz) || 1;
    m.goTo('thief', { x: pilot.pos.x - hx / h * 240, z: pilot.pos.z - hz / h * 240 }, 150, { accel: 90, room: 170 });
  },

  struck(m, role, how) {
    if (role === 'thief') { if (how === 'killed') m.end('dead', { at: m.at }); return; }
    gotAway(m);
  },

  after: {
    caught(m) { m.ship('thief', 'ship_drifter', m.at, m.course + 0.7, { name: 'EMPTY SKIFF', archetype: 'courier' }); },
    'got away'(m) { m.ship('thief', 'ship_drifter', m.at, m.course, { name: 'SKIFF', archetype: 'courier' }); },
  },

  // He knows you. A wink of the lamps, and he turns to watch you go by.
  lingers(m, dt, mark) {
    if (mark.ending !== 'got away' || m.gap('thief', m.pilot.pos) > 420) return;
    const at = m.body('thief').pos;
    m.fly('thief', 0, 0, { face: Math.atan2(m.pilot.pos.z - at.z, m.pilot.pos.x - at.x) });
    m.lamps('thief', 0.4);
  },
});
