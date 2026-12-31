// PL-109 Own fault. A hotshot comes up from behind on full boost, goes past your nose much too close, circles you once to
// be sure you saw, and loses it: end over end, crates everywhere.
//
// Put the Rope on him and the spin comes off; he gathers up his pride and flies like a good boy, there and ever after.
// Help yourself to his crates instead and he will not forget it. Do nothing and he sorts himself out and slinks off.
import { roadMeeting } from '../roadMeeting.js';

export const ownFaultPlant = roadMeeting({
  name: 'plants109', plId: 'pl109',

  enter(m) {
    const back = m.pilot.pos, c = Math.cos(m.course), s = Math.sin(m.course);
    m.heldS = 0;
    m.phase = 'show off';
    m.swept = 0;
    return !!m.ship('hotshot', 'ship_wasp', { x: back.x - c * 900 - s * 120, z: back.z - s * 900 + c * 120 }, m.course, { name: 'HOTSHOT', archetype: 'courier' });
  },

  turn(m, dt) {
    const him = m.body('hotshot'), pilot = m.pilot;
    if (!him) return m.end('broken', { at: m.at });

    if (m.phase === 'show off') {
      if (m.held('hotshot')) { m.phase = 'tumbling'; m.fellAt = m.now; m.spilt = []; return; }
      const dx = him.pos.x - pilot.pos.x, dz = him.pos.z - pilot.pos.z, d = Math.hypot(dx, dz) || 1, a = Math.atan2(dz, dx);
      if (m.was != null && d < 320) m.swept += Math.abs(Math.atan2(Math.sin(a - m.was), Math.cos(a - m.was)));
      m.was = a;
      if (m.age > 25) return m.part({ speed: 200 });
      if (m.swept < Math.PI * 2.1) { // round you, close, and faster than is sensible
        const lead = d < 260 ? a + 0.75 : a, r = d < 260 ? 130 : 120;
        m.goTo('hotshot', { x: pilot.pos.x + Math.cos(lead) * r, z: pilot.pos.z + Math.sin(lead) * r }, 330, { accel: 420 });
        return;
      }
      m.phase = 'tumbling';
      m.fellAt = m.now;
      const v = Math.hypot(him.vel.x, him.vel.z) || 1;
      m.fly('hotshot', him.vel.x / v * 70, him.vel.z / v * 70, { accel: 900, face: him.rot });
      m.spilt = [0, 1, 2].map((i) => m.goods(i ? 'cmdty_ore_iron' : 'cmdty_ore_platinoid', 1,
        { x: him.pos.x + Math.cos(i * 2.1) * 26, z: him.pos.z + Math.sin(i * 2.1) * 26 },
        { x: him.vel.x * 0.15 + Math.cos(i * 2.1) * 16, z: him.vel.z * 0.15 + Math.sin(i * 2.1) * 16 })?.id);
      m.lamps('hotshot', 20);
      return;
    }

    if (m.held('hotshot')) { // your Rope takes the spin out of him
      m.heldS += dt;
      m.fly('hotshot', 0, 0);
      if (m.heldS > 2.5) {
        m.say('HOTSHOT', 'My boost. My fault.');
        m.pay(80);
        m.end('steadied', { at: him.pos, away: { hotshot: m.course }, speed: 55 });
      }
      return;
    }
    m.heldS = 0;
    const down = m.now - m.fellAt;
    if (down < 26) { m.fly('hotshot', him.vel.x * 0.94, him.vel.z * 0.94, { face: him.rot + 2.6 }); return; } // round and round
    const gone = m.spilt.filter((id) => !m.state.entities.get(id)).length;
    if (gone) return m.end('robbed', { at: him.pos, away: { hotshot: m.course + Math.PI }, speed: 80 });
    m.part({ away: { hotshot: m.course + Math.PI }, speed: 60 });
  },

  struck(m, role, how) {
    if (how !== 'killed' && m.phase === 'show off') { m.swept = 9; }
  },

  after: {
    steadied(m) { m.ship('hotshot', 'ship_wasp', m.at, m.course, { name: 'HOTSHOT', archetype: 'courier' }); },
    robbed(m) { [0, 1, 2].forEach((i) => m.freight(`empty ${i}`, m.spot(Math.cos(i * 2.1) * 40, Math.sin(i * 2.1) * 40), { radius: 5, mass: 4, rot: i, label: 'Empty crate' })); },
  },

  // He falls in off your quarter as you go through, exactly the proper distance, and lets you go.
  lingers(m, dt, mark) {
    const him = m.body('hotshot'), pilot = m.pilot;
    if (mark.ending !== 'steadied' || !him) return;
    const near = Math.hypot(pilot.pos.x - m.at.x, pilot.pos.z - m.at.z) < 700;
    const way = Math.hypot(pilot.vel.x, pilot.vel.z) > 20 ? Math.atan2(pilot.vel.z, pilot.vel.x) : pilot.rot;
    const spot = near ? { x: pilot.pos.x - Math.cos(way) * 90 - Math.sin(way) * 110, z: pilot.pos.z - Math.sin(way) * 90 + Math.cos(way) * 110 } : m.at;
    m.goTo('hotshot', spot, 190, { face: near ? way : m.course });
  },
});
