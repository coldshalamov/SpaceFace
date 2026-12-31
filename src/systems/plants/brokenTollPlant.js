// PL-131 The broken toll. A raider whose gun is dead plants himself in your way beside a hand-painted sign. He cannot
// stop anybody and everybody knows it: wherever you turn he gets in front of you again, backing off as you come.
//
// Leave him a crate and he takes it and stands aside for good. Take his sign and he trails after it, then goes home;
// the sign stays wherever you let it go. Knock him about and he runs, and only the sign is left. Shoot the sign to bits and he is out
// of business.
import { roadMeeting } from '../roadMeeting.js';

const POST = { ahead: 170, across: 34 }; // he stands this far in front of you, the sign beside him

const atThePost = (m) => { m.ship('raider', 'ship_wasp', m.spot(0, 0), m.course + Math.PI, { name: 'TOLL RAIDER', archetype: 'pirate' }); };
const sign = (m, pos) => m.freight('sign', pos, { type: 'beacon', radius: 5, mass: 5, hull: 40, label: 'TOLL, hand-painted' });

/** The sign goes where he goes, just off his wing. Caught on something, it is worked off sideways, further each time. */
function carry(m) {
  const raider = m.body('raider'), board = m.body('sign');
  if (!raider || !board) return;
  const dx = raider.pos.x - board.pos.x, dz = raider.pos.z - board.pos.z, d = Math.hypot(dx, dz) || 1;
  if (d < 130) m.tries = 0;
  else if (Math.hypot(board.vel.x, board.vel.z) < 15 && m.now > (m.worryUntil || 0)) {
    m.tries = (m.tries || 0) + 1;
    m.worryUntil = m.now + 1 + m.tries * 0.7;
  }
  if (d > 130 && m.now < (m.worryUntil || 0)) {
    const side = m.tries % 2 ? 1 : -1;
    m.fly('sign', (-dz * side - dx * 0.3) / d * 90, (dx * side - dz * 0.3) / d * 90, { accel: 160 });
    return;
  }
  const c = Math.cos(raider.rot), s = Math.sin(raider.rot);
  m.goTo('sign', { x: raider.pos.x + s * POST.across, z: raider.pos.z - c * POST.across }, 200, { accel: 160, room: 0 });
}

export const brokenTollPlant = roadMeeting({
  name: 'plants131', plId: 'pl131',

  enter(m) {
    const from = m.spot(340, 860);
    m.blockedS = 0;
    m.robbedS = 0;
    sign(m, { x: from.x + 30, z: from.z });
    return !!m.ship('raider', 'ship_wasp', from, m.course - Math.PI / 2, { name: 'TOLL RAIDER', archetype: 'pirate' });
  },

  turn(m, dt) {
    const raider = m.body('raider'), board = m.body('sign'), pilot = m.pilot;
    if (!raider) return m.end('run off', { at: board?.pos, stay: ['sign'] });
    if (m.roped('raider')) { m.caught = true; return m.fly('raider', 0, 0); }
    if (m.caught) return m.end('run off', { at: board?.pos, stay: ['sign'], speed: 190 });

    const crate = m.offered('raider', 220);
    if (crate) {
      m.goTo('raider', crate.pos, 90);
      if (m.gap('raider', crate.pos) < 24 + crate.radius) {
        m.take(crate);
        m.lamps('raider', 3);
        m.say('TOLL RAIDER', 'Toll paid. Fair passage.');
        m.end('paid', { stay: ['raider', 'sign'], at: raider.pos });
      }
      return;
    }

    if (m.held('sign')) m.robbed = true;
    if (board && m.robbed) {
      // That is his whole business you have there.
      m.robbedS += dt;
      m.goTo('raider', { x: board.pos.x + (raider.pos.x > board.pos.x ? 90 : -90), z: board.pos.z }, 110);
      if (Math.floor(m.age) % 2 === 0) m.lamps('raider', 0.3);
      if (!m.held('sign') && m.gap('raider', 'sign') < 130) { m.robbed = false; m.robbedS = 0; }
      else if (m.robbedS > 20) m.end('sign gone', { at: board.pos, stay: ['sign'] });
      return;
    }

    if (m.blockedS > 45) return m.part({ away: { all: m.course + 1.8 }, speed: 70, trail: carry }); // he knows when he is beaten
    const speed = Math.hypot(pilot.vel.x, pilot.vel.z);
    const way = speed > 20 ? Math.atan2(pilot.vel.z, pilot.vel.x) : Math.atan2(raider.pos.z - pilot.pos.z, raider.pos.x - pilot.pos.x);
    const c = Math.cos(way), s = Math.sin(way), ahead = POST.ahead + speed * 0.6;
    const post = { x: pilot.pos.x + c * ahead, z: pilot.pos.z + s * ahead };
    const facing = Math.atan2(pilot.pos.z - raider.pos.z, pilot.pos.x - raider.pos.x);
    // Without the sign he is nobody: he goes back for it when it falls behind.
    const behind = board && m.gap('raider', 'sign') > 160;
    m.goTo('raider', behind ? { x: board.pos.x + Math.sign(raider.pos.x - board.pos.x || 1) * 70, z: board.pos.z } : post, Math.min(170, 110 + speed * 0.5),
      { accel: 90, face: facing });
    carry(m);
    if (m.gap('raider', pilot.pos) < 260) {
      m.blockedS += dt;
      m.lamps('raider', 0.4);
      if (m.blockedS > 1) m.say('TOLL RAIDER', 'Toll. Please. It is painted.');
    }
  },

  struck(m, role, how) {
    if (role !== 'raider' && how !== 'killed') return;
    m.end('run off', { at: m.body('sign')?.pos || m.body('raider')?.pos, stay: ['sign'], speed: 190 });
  },

  after: {
    paid(m) { atThePost(m); sign(m, m.spot(0, POST.across)); },
    'sign gone'(m) { sign(m, m.at); },
    'run off'(m) { sign(m, m.at); },
  },

  // You are a customer. He makes room, and says so with his lamps.
  lingers(m, dt, mark) {
    if (mark.ending !== 'paid' || !m.body('raider')) return;
    const near = m.gap('raider', m.pilot.pos) < 320;
    m.goTo('raider', m.spot(0, near ? 110 : 0), 50, { face: m.course + Math.PI });
    if (near) m.lamps('raider', 0.4);
  },
});
