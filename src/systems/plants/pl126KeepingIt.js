// PL-126 Keeping it. Late Benny's bus is after a hat. Each time it gets close enough, the wash of the bus blows the hat on a bit
// further, over and over, and the bus sits down on its brakes, and goes after it again.
//
// Hold the hat still for him with the Rope, or get your ship behind it so that it has nowhere to go, and he has it: it
// rides on the nose of the bus from then on. Or fly off with it. He stops, and looks at you a long while, and there he is
// the next time, without a hat.
import { roadMeeting } from '../roadMeeting.js';

const WASH_WU = 88;
const KEPT_WU = 800;
const GROUND_WU = 300; // he has not the whole evening: it goes round, not away

const hat = (m, pos) => m.freight('hat', pos, { radius: 4, mass: 3, hull: 40, label: 'A hat' });
const bus = (m, pos) => m.ship('bus', 'ship_pelican', pos, m.course, { name: 'LATE BENNY', archetype: 'commuter' });

/** On the nose of the bus, where a hat goes. */
function wear(m) {
  const it = m.body('bus');
  if (!it || !m.body('hat')) return;
  const x = it.pos.x + Math.cos(it.rot) * 26 + it.vel.x * 0.17, z = it.pos.z + Math.sin(it.rot) * 26 + it.vel.z * 0.17;
  m.goTo('hat', { x, z }, 190, { accel: 400, room: 0 });
}

export const pl126KeepingIt = roadMeeting({
  name: 'plantsPl126', plId: 'pl126',
  place: { sector: 'sector_tethys_junction', x: 2300, z: 1600, course: 2.6, room: 300 },

  enter(m) {
    hat(m, m.at);
    m.sitUntil = 0;
    m.puffs = 0;
    return !!bus(m, m.spot(-260, 0));
  },

  turn(m, dt) {
    const it = m.body('hat'), him = m.body('bus'), you = m.pilot.pos;
    if (!him) return m.end('nobody', { at: m.at });
    if (!it) return lost(m); // shot, and there it goes
    const d = m.gap('bus', 'hat'), held = m.held('hat');
    if (held && (d > KEPT_WU || Math.hypot(it.pos.x - m.at.x, it.pos.z - m.at.z) > KEPT_WU + 300)) {
      m.say('LATE BENNY', 'Keeping it, then.');
      m.letGo('hat');
      return lost(m);
    }
    const stopped = held || m.gap('hat', you) < 85; // your hold on it, or your hull behind it
    if (d < 62 && stopped) {
      m.hasS = (m.hasS || 0) + dt;
      m.fly('bus', 0, 0, { accel: 120 });
      if (m.hasS < 0.8) return;
      m.lamps('bus', 5);
      m.pay(110);
      m.say('LATE BENNY', 'There it is. There it is.');
      m.at = { x: him.pos.x, z: him.pos.z };
      return m.end('on the nose', { at: m.at, stay: ['bus', 'hat'] });
    }
    m.hasS = 0;
    const blow = m.now >= m.sitUntil && d < WASH_WU && !stopped;
    if (!held && !blow) { // a hat on the loose slows, turning
      m.fly('hat', it.vel.x * 0.93, it.vel.z * 0.93, { accel: 80 });
      m.spin('hat', Math.hypot(it.vel.x, it.vel.z) * 0.05);
    }
    if (m.now < m.sitUntil) { m.fly('bus', 0, 0, { accel: 70 }); if (m.puffs % 3 === 2) m.lamps('bus', 0.4); return; }
    if (blow) {
      m.puffs += 1;
      m.sitUntil = m.now + 2.4;
      // Ahead of him and off to a side; back towards the middle when it has got too far out.
      const out = Math.hypot(it.pos.x - m.at.x, it.pos.z - m.at.z) > GROUND_WU;
      const a = out ? Math.atan2(m.at.z - it.pos.z, m.at.x - it.pos.x) : m.bearing('bus', 'hat') + (m.puffs % 2 ? 0.7 : -0.5);
      m.fly('hat', Math.cos(a) * 135, Math.sin(a) * 135, { accel: 9999 });
      return;
    }
    m.goTo('bus', it.pos, held ? 80 : 95, { accel: 60, room: 45, face: m.bearing('bus', 'hat') });
  },

  struck(m, role, how) {
    if (role === 'bus' ? how === 'shot' : how === 'killed') lost(m);
  },

  after: {
    'on the nose'(m) { bus(m, m.at); hat(m, m.spot(26, 0)); },
    'without a hat'(m) { bus(m, m.at); },
  },

  lingers(m, dt, mark) {
    const him = m.body('bus');
    if (!him) return;
    if (mark.ending === 'on the nose') { // his round, hat first
      const a = m.now * 0.16;
      m.goTo('bus', { x: m.at.x + Math.cos(a) * 240, z: m.at.z + Math.sin(a) * 240 }, 60, { accel: 40 });
      return wear(m);
    }
    if (m.gap('bus', m.pilot.pos) < 800) m.turnTo('bus', m.bearing('bus', m.pilot.pos), 0.4);
  },
});

const lost = (m) => m.end('without a hat', { at: m.body('bus')?.pos || m.at, stay: ['bus'] });
