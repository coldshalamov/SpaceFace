// PL-156 The ticking crate. A crate sits in the road and hops: tick. tick. Its hauler is backing away from it, stopping,
// backing away again.
//
// Take it off his hands, gently, and once it is well clear he pays you for it; it goes on ticking wherever you put it down.
// Every hard knock makes it tick faster. The third one, or one hard throw, or a shot, and it goes off and throws everything
// near it: him, you, or whoever you threw it at. That is so before he has paid you, after it, and on any later day.
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../../core/physicsAuthority.js';
import { actor } from '../plantLane.js';
import { roadMeeting } from '../roadMeeting.js';

const KNOCKS = 3;
const BLAST = { wu: 270, push: 85 };
const SLAM_WU_S = 110; // met at that speed, one knock is all three: thrown, or rammed. The impulse is no guide, it is capped
const CLEAR_WU = 620;

const ticking = (m) => tick(m, 1.1 / (1 + (m.knocks || 0)));
const crateAt = (m, pos) => m.freight('crate', pos, { radius: 9, mass: 13, hull: 900, label: 'Ticking crate' });

/** A hop to each tick, unless you have hold of it. */
function tick(m, every) {
  const crate = m.body('crate');
  if (!crate || m.held('crate') || m.now < (m.nextTick || 0)) return;
  m.nextTick = m.now + every;
  m.side = -(m.side || 1);
  queuePhysicsTorqueImpulse(crate, { x: 0, y: m.side * crate.mass * 90, z: 0 }, { source: 'plants:pl156' });
}

function goOff(m) {
  const crate = actor(m.state, m.cast.get('crate'));
  if (m.gone) return;
  m.gone = true;
  const at = { x: crate?.pos.x ?? m.at.x, z: crate?.pos.z ?? m.at.z };
  if (crate?.alive !== false && crate) m.take(crate);
  for (const body of m.state.entityList) {
    if (body === crate || body.alive === false || !body.pos || !body.vel || body.type === 'station') continue;
    const dx = body.pos.x - at.x, dz = body.pos.z - at.z, d = Math.hypot(dx, dz);
    if (d > BLAST.wu || d < 1 || !(body.mass < 1e4)) continue;
    const j = BLAST.push * (1 - d / BLAST.wu) * body.mass / d;
    queuePhysicsImpulse(body, { x: dx * j, y: 0, z: dz * j }, { source: 'plants:pl156' });
  }
  for (let i = 0; i < 3; i += 1) {
    const a = i * 2.1 + 0.4;
    m.goods(i ? 'cmdty_ore_iron' : 'cmdty_ore_platinoid', 1, { x: at.x + Math.cos(a) * 14, z: at.z + Math.sin(a) * 14 }, { x: Math.cos(a) * 46, z: Math.sin(a) * 46 });
  }
  m.letGo('crate');
  if (m.ending || m.standing) m.turnsInto('went off', { at }); else m.end('went off', { at, speed: 150 });
}

function knock(m, met) {
  if (met > SLAM_WU_S) return goOff(m);
  if (m.now - (m.knockedAt ?? -9) < 0.7) return; // the frames of one knock are one knock
  m.knockedAt = m.now;
  m.knocks = (m.knocks || 0) + 1;
  if (m.knocks >= KNOCKS) goOff(m);
}

export const tickingCratePlant = roadMeeting({
  name: 'plants156', plId: 'pl156', neverOver: true,

  enter(m) {
    const at = m.spot(380, 60);
    crateAt(m, at);
    return !!m.ship('hauler', 'ship_mule', { x: at.x + Math.cos(m.course) * 70, z: at.z + Math.sin(m.course) * 70 }, m.course + Math.PI, { name: 'CLOCK HAULER' });
  },

  turn(m) {
    const crate = m.body('crate'), hauler = m.body('hauler');
    if (!crate) return goOff(m);
    ticking(m);
    if (!hauler) return m.end('taken away', { at: crate.pos, stay: ['crate'], trail: ticking });
    const d = m.gap('hauler', 'crate') || 1;
    if (m.held('crate') || m.touched) {
      m.touched = true;
      if (d > CLEAR_WU) {
        m.lamps('hauler', 4);
        m.pay(160);
        return m.end('taken away', { at: crate.pos, stay: ['crate'], trail: ticking });
      }
    }
    if (m.gap('crate', m.pilot.pos) < 430) m.say('CLOCK HAULER', 'It ticks. Take it. Gently.');
    // Back a bit. Stop. Back a bit more. He never turns his back on it.
    const x = (hauler.pos.x - crate.pos.x) / d, z = (hauler.pos.z - crate.pos.z) / d;
    const pace = d < 130 ? 70 : d < 330 && m.age % 3.4 < 1.3 ? 34 : 0;
    m.fly('hauler', x * pace, z * pace, { accel: 70, face: Math.atan2(-z, -x) });
  },

  struck(m, role, how) {
    if (role === 'crate' && (how === 'shot' || how === 'killed')) goOff(m);
    // A crate that ticks and somebody shooting: it is all yours. It sits where he left it.
    else if (role === 'hauler' && how === 'shot') m.end('left', { at: m.body('crate')?.pos, stay: ['crate'], speed: 170, trail: ticking });
  },

  hears: {
    'physics:impact'(m, hit) {
      const crate = m.body('crate');
      if (!crate || (hit.aId !== crate.id && hit.bId !== crate.id)) return;
      if ((hit.impulse || hit.dp || 0) > crate.mass * 14) knock(m, hit.preSolveClosingSpeed || 0);
    },
  },

  after: {
    'taken away'(m) { crateAt(m, m.at); },
    left(m) { crateAt(m, m.at); },
    'went off'(m) { for (let i = 0; i < 4; i += 1) m.freight(`scrap ${i}`, m.spot(Math.cos(i * 1.7) * 60, Math.sin(i * 1.7) * 60), { type: 'wreck', radius: 5 + i, mass: 6, rot: i, label: 'Bits of a clock' }); },
  },

  lingers(m, dt, mark) { if (mark.ending !== 'went off') ticking(m); },
});
