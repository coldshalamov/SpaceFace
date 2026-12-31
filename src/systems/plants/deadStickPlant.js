// PL-249 Dead stick. An old ship glides by without a light on it, engine dead, straight as a ruler. Across the way a
// friend is waiting to catch it, lamps going quicker as it comes, and creeping sideways far too slowly: it is going to miss.
//
// A nudge does it, or a moment on the Rope, or a shot in its old tanks, which vent and push it. Stop it and the friend comes
// over. Put the two of them together and they are still sitting side by side there the next time. Miss, and the friend is left with its nose pointing the way the other one went.
import { roadMeeting } from '../roadMeeting.js';

const GLIDE = 40;
const CAUGHT = 105;

export const deadStickPlant = roadMeeting({
  name: 'plants249', plId: 'pl249',

  enter(m) {
    m.way = m.course + Math.PI / 2;
    const from = m.spot(120, -700);
    m.ship('friend', 'ship_mule', m.spot(400, 640), m.way + Math.PI, { name: 'WAITING FRIEND' });
    return !!m.ship('glider', 'ship_drifter', from, m.way, { name: 'OLD PILOT', archetype: 'glider' });
  },

  turn(m) {
    const glider = m.body('glider'), friend = m.body('friend');
    if (!glider || !friend) return m.end('missed', { at: (friend || glider)?.pos, stay: ['friend'], note: m.way });
    // It goes the way it is going. Whatever you do to it is all the steering it has.
    const v = Math.hypot(glider.vel.x, glider.vel.z);
    if (v > 4) m.way = Math.atan2(glider.vel.z, glider.vel.x);
    const keep = m.age < 2 ? GLIDE : v;
    m.fly('glider', Math.cos(m.way) * keep, Math.sin(m.way) * keep, { accel: 200, face: glider.rot });

    const dx = glider.pos.x - friend.pos.x, dz = glider.pos.z - friend.pos.z, d = Math.hypot(dx, dz) || 1;
    if (d < CAUGHT) {
      m.lamps('friend', 5);
      m.lamps('glider', 5);
      m.say('OLD PILOT', 'Never needed a hand before.');
      return m.end('home', { at: friend.pos, stay: ['glider', 'friend'] });
    }
    // Stopped, wherever it is: nothing left to miss. The friend comes over to it.
    if (v < 7 && m.age > 2 && !m.held('glider')) {
      m.goTo('friend', { x: glider.pos.x - dx / d * 70, z: glider.pos.z - dz / d * 70 }, 32, { accel: 14, face: Math.atan2(dz, dx) });
      if (m.age % 1.6 < 0.2) m.lamps('friend', 0.4);
      return;
    }
    // The friend shuffles across towards where it will go by.
    const c = Math.cos(m.way), s = Math.sin(m.way), before = -(dx * c + dz * s), aside = dz * c - dx * s;
    const step = Math.min(2.6, Math.abs(aside)) * Math.sign(aside);
    m.fly('friend', -s * step, c * step, { accel: 12, face: Math.atan2(dz, dx) });
    if (m.age % (d < 300 ? 1 : 2) < 0.2) m.lamps('friend', 0.2);
    if (before < -330 && !m.held('glider')) {
      if (m.gap('friend', m.pilot.pos) > 1300) return m.part({ away: { glider: m.way } });
      m.end('missed', { at: friend.pos, stay: ['friend'], away: { glider: m.way }, speed: GLIDE, note: m.way });
    }
  },

  struck(m, role, how) {
    if (how !== 'shot') return;
    if (role === 'friend') { // nobody waits about for that
      m.end('missed', { at: m.body('friend')?.pos, away: { glider: m.way }, speed: 60, note: m.way });
      return;
    }
    // Its old tanks vent where you hit it, and that is a push: rough steering, from where you are.
    const glider = m.body('glider');
    if (!glider || m.held('glider')) return;
    const d = m.gap('glider', m.pilot.pos) || 1;
    m.fly('glider', glider.vel.x + (glider.pos.x - m.pilot.pos.x) / d * 7, glider.vel.z + (glider.pos.z - m.pilot.pos.z) / d * 7, { accel: 999, face: glider.rot });
    m.lamps('glider', 0.6);
  },

  after: {
    home(m) {
      m.ship('friend', 'ship_mule', m.at, 0.4, { name: 'WAITING FRIEND' });
      m.ship('glider', 'ship_drifter', { x: m.at.x + 20, z: m.at.z + 62 }, 0.4, { name: 'OLD PILOT', archetype: 'glider' });
    },
    missed(m, mark) { m.ship('friend', 'ship_mule', m.at, mark.note || 0, { name: 'WAITING FRIEND' }); },
  },

  lingers(m, dt, mark) {
    if (!m.body('friend')) return;
    if (mark.ending === 'missed') { m.fly('friend', 0, 0, { face: mark.note || 0 }); return; }
    const beat = m.now % 4; // one, and then the other
    if (beat < 0.2) m.lamps('friend', 0.8); else if (beat > 2 && beat < 2.2) m.lamps('glider', 0.8);
  },
});
