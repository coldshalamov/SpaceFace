// PL-184 The outrider. Two heavy haulers go by nose to tail with one quick ship beside them. It peels off, comes over and
// flies a ring round you, looking.
//
// Sit still for it and you are waved in: the haulers open a gap between them and hold it for you. Come at them and it puts
// itself in your way while they close up. Cut one out with the Rope and it drops its load to be let go. Rope the outrider,
// and the haulers pull up, and one of them pays to have it back. It remembers which of those you did.
import { roadMeeting } from '../roadMeeting.js';

const PACE = 52;
const LOAD = ['hauler 1', 'hauler 2'];
const RING = 165;

/** The two of them in line, this far apart. */
function convoy(m, apart) {
  const c = Math.cos(m.way), s = Math.sin(m.way), first = m.body(LOAD[0]), second = m.body(LOAD[1]);
  if (first && !m.held(LOAD[0])) m.fly(LOAD[0], c * PACE, s * PACE, { face: m.way });
  if (!second || m.held(LOAD[1])) return;
  if (!first) { m.fly(LOAD[1], c * PACE, s * PACE, { face: m.way }); return; }
  const x = first.pos.x - c * apart - second.pos.x, z = first.pos.z - s * apart - second.pos.z;
  m.fly(LOAD[1], c * PACE + x * 0.35, s * PACE + z * 0.35, { face: m.way });
}

export const outriderPlant = roadMeeting({
  name: 'plants184', plId: 'pl184',

  enter(m) {
    m.way = m.course + Math.PI / 2;
    m.swept = 0;
    m.waved = 0;
    m.cutS = 0;
    LOAD.forEach((role, i) => m.ship(role, 'ship_mule', m.spot(120, -720 - i * 130), m.way, { name: 'CONVOY' }));
    return !!m.ship('outrider', 'ship_wasp', m.spot(40, -790), m.way, { name: 'OUTRIDER', archetype: 'escort' }) && !!m.body(LOAD[1]);
  },

  turn(m, dt) {
    const rider = m.body('outrider'), pilot = m.pilot;
    const cut = LOAD.find((role) => m.roped(role));
    const caught = rider && !cut && m.roped('outrider');
    if (!caught) convoy(m, m.waved ? 330 : cut || m.pressed ? 75 : 130);

    if (cut) {
      const him = m.body(cut);
      m.cutS += dt;
      if (rider) m.goTo('outrider', { x: (him.pos.x + pilot.pos.x) / 2 + 70, z: (him.pos.z + pilot.pos.z) / 2 }, 160, { accel: 120, face: Math.atan2(pilot.pos.z - rider.pos.z, pilot.pos.x - rider.pos.x) });
      m.lamps(cut, 0.4);
      if (m.cutS > 3) {
        for (let i = 0; i < 2; i += 1) m.goods('cmdty_ore_platinoid', 1, { x: him.pos.x + (i ? 24 : -24), z: him.pos.z + 26 }, { x: i ? 9 : -9, z: 12 });
        m.say('CONVOY', 'Take the load. Let go.');
        m.end('cut out', { at: him.pos, away: { all: m.way }, speed: 95 });
      }
      return;
    }
    m.cutS = 0;
    if (caught) { // the quick one, on a line: they will not go on without it
      m.fly('outrider', 0, 0);
      for (const role of LOAD) m.fly(role, 0, 0, { accel: 30, face: m.bearing(role, 'outrider') });
      m.lamps('outrider', 0.4);
      m.lamps(LOAD[0], 0.4);
      m.riderS = (m.riderS || 0) + dt;
      if (m.riderS < 3) return;
      const payer = m.body(LOAD[0]) || m.body(LOAD[1]);
      if (payer) {
        const d = Math.hypot(pilot.pos.x - payer.pos.x, pilot.pos.z - payer.pos.z) || 1;
        m.goods('cmdty_ore_platinoid', 1, payer.pos, { x: (pilot.pos.x - payer.pos.x) / d * 55, z: (pilot.pos.z - payer.pos.z) / d * 55 });
        m.say('CONVOY', 'Here. Let our rider go.');
      }
      return m.end('cut out', { at: rider.pos, away: { all: m.way }, speed: 95 });
    }
    m.riderS = 0;
    const heading = m.body(LOAD[0]) || m.body(LOAD[1]);
    if (!heading) return m.end('cut out', { at: m.at });
    if (!rider) return m.end('cut out', { at: m.at, away: { all: m.way }, speed: 95 });

    if (m.waved) { // the gap is yours, for as long as it takes them to go by
      m.goTo('outrider', { x: heading.pos.x - Math.cos(m.way) * 165 + Math.sin(m.way) * 110, z: heading.pos.z - Math.sin(m.way) * 165 - Math.cos(m.way) * 110 }, 190, { accel: 120 });
      const gap = { x: heading.pos.x - Math.cos(m.way) * 165, z: heading.pos.z - Math.sin(m.way) * 165 };
      if (Math.hypot(pilot.pos.x - gap.x, pilot.pos.z - gap.z) < 90) {
        for (const role of [...LOAD, 'outrider']) m.lamps(role, 5);
        m.say('OUTRIDER', 'Ride with us a while.');
        m.goods('cmdty_ore_platinoid', 1, { x: heading.pos.x - Math.cos(m.way) * 50, z: heading.pos.z - Math.sin(m.way) * 50 }, { x: heading.vel.x * 0.5, z: heading.vel.z * 0.5 });
        return m.end('rode along', { at: pilot.pos, away: { all: m.way }, speed: PACE });
      }
      if (m.now - m.waved > 40) m.end('waved', { at: m.at, away: { all: m.way }, speed: PACE });
      return;
    }

    // Coming at them, and quickly: it gets between.
    const near = Math.min(m.gap(LOAD[0], pilot.pos), m.gap(LOAD[1], pilot.pos));
    const speed = Math.hypot(pilot.vel.x, pilot.vel.z);
    if (near < 330 && speed > 50) m.pressed = m.now;
    if (m.pressed && m.now - m.pressed < 6) {
      const d = m.gap(LOAD[0], pilot.pos) || 1;
      m.goTo('outrider', { x: pilot.pos.x + (heading.pos.x - pilot.pos.x) / d * 120, z: pilot.pos.z + (heading.pos.z - pilot.pos.z) / d * 120 }, 230, { accel: 160, face: Math.atan2(pilot.pos.z - rider.pos.z, pilot.pos.x - rider.pos.x) });
      m.lamps('outrider', 0.3);
      m.swept = 0;
      return;
    }
    m.pressed = 0;
    if (m.age < 3) return m.fly('outrider', Math.cos(m.way) * PACE, Math.sin(m.way) * PACE, { face: m.way });

    // Round you once, nose on you. It is counted from where it started, and moving starts it again.
    const dx = rider.pos.x - pilot.pos.x, dz = rider.pos.z - pilot.pos.z, a = Math.atan2(dz, dx), d = Math.hypot(dx, dz);
    if (d < RING * 1.5) {
      if (m.was != null) m.swept += Math.abs(Math.atan2(Math.sin(a - m.was), Math.cos(a - m.was)));
      m.was = a;
      if (speed > 45) m.swept = 0;
    }
    if (m.swept > Math.PI * 1.9) { m.waved = m.now; m.lamps('outrider', 3); return; }
    if (near > 1100) return m.part({ away: { all: m.way }, speed: 110 });
    const lead = d < RING * 1.5 ? a + 0.7 : a;
    m.goTo('outrider', { x: pilot.pos.x + Math.cos(lead) * RING, z: pilot.pos.z + Math.sin(lead) * RING }, 210, { accel: 170, face: d < RING * 1.5 ? a + Math.PI : null });
  },

  struck(m, role, how) {
    if (how === 'shot' || how === 'killed') m.end('cut out', { at: m.body(role)?.pos, away: { all: m.way }, speed: 120 });
  },

  after: {
    'rode along'(m) { m.ship('outrider', 'ship_wasp', m.at, m.course, { name: 'OUTRIDER', archetype: 'escort' }); },
    waved(m) { m.ship('outrider', 'ship_wasp', m.at, m.course, { name: 'OUTRIDER', archetype: 'escort' }); },
    'cut out'(m) { m.ship('outrider', 'ship_wasp', m.at, m.course, { name: 'OUTRIDER', archetype: 'escort' }); },
  },

  // A friend gets lamps. The other sort gets a ship that keeps its nose on him and keeps its distance.
  lingers(m, dt, mark) {
    const rider = m.body('outrider'), pilot = m.pilot;
    if (!rider) return;
    const d = m.gap('outrider', pilot.pos) || 1;
    if (d > 700) return void m.goTo('outrider', m.at, 60);
    const face = Math.atan2(pilot.pos.z - rider.pos.z, pilot.pos.x - rider.pos.x);
    if (mark.ending !== 'cut out') { m.lamps('outrider', 0.4); m.fly('outrider', 0, 0, { face }); return; }
    const x = (rider.pos.x - pilot.pos.x) / d, z = (rider.pos.z - pilot.pos.z) / d;
    m.goTo('outrider', { x: pilot.pos.x + x * 260, z: pilot.pos.z + z * 260 }, 170, { face });
  },
});
