// PL-159 The tanker's wake. The great tanker crosses in front of you and does not turn for anything. Its bulk drags a
// tail of loose crates along behind it.
//
// Hang on to it with the Rope and be carried. Pick its tail over and keep what you pull out. Stand in its way and it
// tells you, once, that it cannot stop. It goes on either way; what fell out of its wake lies along its road afterwards.
import { roadMeeting } from '../roadMeeting.js';

const PACE = 46;
const TAIL = ['tail 1', 'tail 2', 'tail 3', 'tail 4'];
const RIDE_S = 9;

/** It is over for you; not for the tanker. The tail comes loose and drifts. */
function goesOn(m, ending) {
  const tanker = m.body('tanker');
  for (const role of TAIL) m.letGo(role);
  m.end(ending, { at: tanker?.pos, away: { tanker: m.heading }, speed: PACE });
}

export const tankerWakePlant = roadMeeting({
  name: 'plants159', plId: 'pl159',

  enter(m) {
    m.heading = m.course + Math.PI / 2;
    m.rideS = 0;
    const tanker = m.ship('tanker', 'ship_atlas', m.spot(0, -720), m.heading, { name: 'GREAT TANKER', archetype: 'tanker' });
    if (!tanker) return false;
    TAIL.forEach((role, i) => m.adopt(role, m.goods('cmdty_ore_iron', 1, m.spot((i % 2 ? 1 : -1) * 26, -870 - i * 60))));
    return true;
  },

  turn(m, dt) {
    const tanker = m.body('tanker'), pilot = m.pilot;
    if (!tanker) return m.end('broken', { at: m.at });
    const c = Math.cos(m.heading), s = Math.sin(m.heading);
    m.fly('tanker', c * PACE, s * PACE, { accel: 12, face: m.heading });

    let taken = false;
    TAIL.forEach((role, i) => {
      const body = m.body(role);
      if (!body) { taken = true; return; }
      if (m.held(role)) { m.fly(role, 0, 0); if (m.gap(role, 'tanker') > 420) taken = true; return; }
      const back = 150 + i * 60, side = (i % 2 ? 26 : -26) * Math.cos(m.age * 0.5 + i);
      const x = tanker.pos.x - c * back - s * side, z = tanker.pos.z - s * back + c * side;
      // Flung well clear of the wake, it is nobody's.
      if (Math.hypot(x - body.pos.x, z - body.pos.z) > 320) { taken = true; return; }
      m.fly(role, tanker.vel.x + (x - body.pos.x) * 0.5, tanker.vel.z + (z - body.pos.z) * 0.5, { accel: 40 });
      m.spin(role, 0.5 + i * 0.2);
    });

    m.rideS = m.roped('tanker') ? m.rideS + dt : 0;
    if (m.rideS > 0) m.lamps('tanker', 0.4);
    if (m.rideS > RIDE_S) {
      m.say('GREAT TANKER', 'Comfortable back there?');
      m.goods('cmdty_ore_platinoid', 1, { x: tanker.pos.x - c * 120, z: tanker.pos.z - s * 120 }, { x: c * 20, z: s * 20 });
      return goesOn(m, 'rode');
    }
    if (taken) return goesOn(m, 'gleaned');

    const dx = pilot.pos.x - tanker.pos.x, dz = pilot.pos.z - tanker.pos.z;
    const ahead = dx * c + dz * s, aside = Math.abs(dz * c - dx * s);
    if (ahead > 0 && ahead < 340 && aside < 70) { m.lamps('tanker', 0.4); m.say('GREAT TANKER', 'Cannot stop. Never could.'); }
    if (m.gap('tanker', m.at) > 1500) m.part({ away: { tanker: m.heading }, speed: PACE });
  },

  after: {
    rode(m) { for (let i = 0; i < 5; i += 1) m.freight(`fallen ${i}`, m.spot((i % 2) * 40, i * 110), { radius: 6 + i % 3, mass: 14, rot: i, label: 'Fallen from the great tanker' }); },
    gleaned(m) { for (let i = 0; i < 2; i += 1) m.freight(`fallen ${i}`, m.spot(i * 40, i * 160), { radius: 7, mass: 14, rot: i, label: 'Fallen from the great tanker' }); },
  },
});
