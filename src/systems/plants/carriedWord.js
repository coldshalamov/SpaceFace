// PL-302 The carried word. A big hauler goes across and cannot stop. A little ship is chasing it with all its lamps going,
// losing ground, and then its engine gives out. The hauler throws something back for it, and throws it wide.
//
// It is a small canister, tumbling away from the only one who wants it. Bring it to the little ship: tow it, shove it,
// or throw it, she will catch it. Then the hauler finds it can stop after all. Break the canister, or let it go, and she
// is there with one lamp lit whenever you pass.
import { roadMeeting } from '../roadMeeting.js';

const PACE = 118;
const DRIFT = 15;

export const carriedWordPlant = roadMeeting({
  name: 'plants302', plId: 'pl302',

  enter(m) {
    m.way = m.course + Math.PI / 2;
    m.tossed = false;
    m.waitedS = 0;
    m.ship('hauler', 'ship_hawser', m.spot(90, -720), m.way, { name: 'PASSING HAULER' });
    return !!m.ship('small one', 'ship_kestrel', m.spot(60, -900), m.way, { name: 'LITTLE SHIP', archetype: 'courier' });
  },

  turn(m, dt) {
    const her = m.body('small one'), hauler = m.body('hauler'), pilot = m.pilot;
    if (!her) return m.end('lost', { at: m.at, away: { hauler: m.way } });
    const c = Math.cos(m.way), s = Math.sin(m.way);
    if (hauler && !m.held('hauler')) m.fly('hauler', c * PACE * (m.shotAt ? 1.4 : 1), s * PACE * (m.shotAt ? 1.4 : 1), { face: m.way });

    if (!m.tossed) {
      const pace = PACE - 14 - m.age * 3;
      m.fly('small one', c * pace, s * pace, { face: m.way });
      if (m.age % 0.9 < 0.2) m.lamps('small one', 0.4);
      const abreast = hauler && (hauler.pos.x - pilot.pos.x) * c + (hauler.pos.z - pilot.pos.z) * s > 60;
      if (!abreast && m.age < 14 && !m.shotAt) return;
      m.tossed = true;
      const from = hauler?.pos || her.pos, d = Math.hypot(pilot.pos.x - from.x, pilot.pos.z - from.z) || 1;
      m.freight('canister', { x: from.x - c * 40, z: from.z - s * 40 }, { radius: 4, mass: 4, hull: 30, rot: 1, label: 'A letter, by the weight of it' });
      m.fly('canister', (pilot.pos.x - from.x) / d * 34 + c * 14, (pilot.pos.z - from.z) / d * 34 + s * 14, { accel: 999 });
      m.spin('canister', 3);
      if (hauler) { m.lamps('hauler', 3); m.say('PASSING HAULER', 'For her. I cannot stop.'); }
      return;
    }

    const letter = m.body('canister');
    if (!letter) return m.end('lost', { at: her.pos, stay: ['small one'], away: { hauler: m.way } });
    if (!m.held('small one')) {
      if (m.gap('canister', her.pos) < 85) {
        m.take(letter);
        m.lamps('small one', 6);
        m.pay(140);
        return m.end('delivered', { at: her.pos, stay: ['small one'], away: { hauler: m.way } });
      }
      // What is left of her engine: a push, and nothing, and a push. It is always further off than that.
      const dx = letter.pos.x - her.pos.x, dz = letter.pos.z - her.pos.z, d = Math.hypot(dx, dz) || 1;
      const push = m.age % 3 < 0.8 && !m.held('canister') ? 13 : 0;
      m.fly('small one', dx / d * push, dz / d * push, { accel: 24, face: Math.atan2(dz, dx) });
      if (m.age % 1.5 < 0.2) m.lamps('small one', 0.5);
      if (Math.hypot(letter.vel.x, letter.vel.z) > DRIFT && !m.held('canister')) m.fly('canister', letter.vel.x * 0.9, letter.vel.z * 0.9);
    }
    if (m.held('canister')) m.waitedS = 0; else m.waitedS += dt;
    if (m.waitedS > 70) m.end('lost', { at: her.pos, stay: ['small one', 'canister'], away: { hauler: m.way } });
  },

  struck(m, role, how) {
    if (role === 'hauler' && (how === 'shot' || how === 'killed')) m.shotAt = true; // throws it now, while it still can, and runs
    if (role === 'small one' && how === 'shot') m.end('lost', { at: m.body(role)?.pos, stay: ['canister'], away: { hauler: m.way }, speed: 60 });
  },

  after: {
    delivered(m) {
      m.ship('small one', 'ship_kestrel', m.at, 0.3, { name: 'LITTLE SHIP', archetype: 'courier' });
      m.ship('hauler', 'ship_hawser', { x: m.at.x - 25, z: m.at.z + 80 }, 0.3, { name: 'PASSING HAULER' });
    },
    lost(m) { m.ship('small one', 'ship_kestrel', m.at, m.course, { name: 'LITTLE SHIP', archetype: 'courier' }); },
  },

  lingers(m, dt, mark) {
    if (mark.ending === 'delivered') {
      const beat = m.now % 3; // the two of them, still talking
      if (beat < 0.2) m.lamps('small one', 0.5); else if (beat > 1.4 && beat < 1.6) m.lamps('hauler', 0.5);
    } else if (m.body('small one') && m.gap('small one', m.pilot.pos) < 500) m.lamps('small one', 0.4);
  },
});
