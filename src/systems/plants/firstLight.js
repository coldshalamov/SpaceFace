// PL-294 First light. A rookie on his first tow comes the other way all over the road: he swings left to save it, the pod
// swings right, he swings right to save that.
//
// Put your Rope on the pod, or on him, and hold it steady a moment, and he has got it: straight as a rule, then and ever
// after. Or go ahead of him, slow and straight, and he falls in behind and learns it off you. Walk off with his pod and he
// goes round looking for it. Bump him or shoot and he drops the lot and runs.
import { roadMeeting } from '../roadMeeting.js';

const PACE = 66;
const LEAD_WU = 330;

const pod = (m, role, pos) => m.freight(role, pos, { type: 'pod', radius: 8, mass: 13, hull: 120, label: 'First tow' });
const rookie = (m, pos, way) => m.ship('rookie', 'ship_kestrel', pos, way, { name: 'ROOKIE', archetype: 'courier' });

/** The pod on its line behind him, or the next one behind that. */
function tow(m, role, ahead, slack) {
  const it = m.body(role), him = m.body(ahead);
  if (!it || !him) return;
  const dx = him.pos.x - it.pos.x, dz = him.pos.z - it.pos.z, d = Math.hypot(dx, dz) || 1, pull = (d - slack) * 1.3;
  m.fly(role, him.vel.x + dx / d * pull, him.vel.z + dz / d * pull, { accel: 110 });
}

export const firstLightPlant = roadMeeting({
  name: 'plants294', plId: 'pl294',

  enter(m) {
    m.way = m.course + Math.PI * 0.8;
    const from = m.spot(520, -520);
    pod(m, 'pod', { x: from.x - Math.cos(m.way) * 75, z: from.z - Math.sin(m.way) * 75 });
    return !!rookie(m, from, m.way);
  },

  turn(m, dt) {
    const him = m.body('rookie'), it = m.body('pod'), you = m.pilot;
    if (!him) return m.end('dropped', { at: it?.pos || m.at, stay: ['pod'] });
    if (!it || (m.held('pod') && m.gap('rookie', 'pod') > 420)) {
      const at = { x: him.pos.x, z: him.pos.z };
      m.letGo('pod'); // that is yours, then
      return m.end('lost it', { at, stay: ['rookie'] });
    }
    // Steadied: your Rope on either of them, or you ahead of him with somewhere to be.
    const c = Math.cos(m.way), s = Math.sin(m.way);
    const ahead = (you.pos.x - him.pos.x) * c + (you.pos.z - him.pos.z) * s, aside = Math.abs((you.pos.z - him.pos.z) * c - (you.pos.x - him.pos.x) * s);
    const v = Math.hypot(you.vel.x, you.vel.z);
    const lead = ahead > 40 && ahead < LEAD_WU && aside < 130 && v > 30 && v < 150 && (you.vel.x * c + you.vel.z * s) / v > 0.85;
    m.steadyS = m.roped('pod') || m.roped('rookie') || lead ? (m.steadyS || 0) + dt : 0;
    if (m.steadyS > 3) {
      m.pay(90);
      m.lamps('rookie', 4);
      m.say('ROOKIE', 'Oh. It wants to go straight.');
      return m.end('got it', { at: him.pos, away: { rookie: m.way }, speed: 85, note: m.way, trail: (all) => tow(all, 'pod', 'rookie', 75) });
    }
    if (m.held('pod')) { m.fly('rookie', him.vel.x * 0.9, him.vel.z * 0.9, { face: m.bearing('rookie', 'pod') }); return m.lamps('rookie', 0.4); }

    const calm = m.steadyS > 0 ? 0.25 : 1; // you can see it working
    const swing = Math.sin(m.age * 1.15) * 0.95 * calm, a = m.way + swing;
    m.fly('rookie', Math.cos(a) * PACE, Math.sin(a) * PACE, { accel: 110 });
    tow(m, 'pod', 'rookie', 75);
    const push = Math.cos(m.age * 1.15) * 34 * calm; // and the pod goes the other way
    if (!m.held('pod')) m.fly('pod', it.vel.x - Math.sin(a) * push, it.vel.z + Math.cos(a) * push, { accel: 60 });
    if (m.gap('rookie', m.at) > 1250) m.part({ away: { rookie: m.way }, speed: PACE, trail: (all) => tow(all, 'pod', 'rookie', 75) });
  },

  struck(m, role, how) {
    if (role === 'rookie' || how === 'killed') m.end('dropped', { at: m.body('pod')?.pos || m.at, stay: ['pod'], speed: 170 });
  },

  after: {
    'got it'(m, mark) {
      const c = Math.cos(mark.note), s = Math.sin(mark.note);
      rookie(m, m.at, mark.note);
      pod(m, 'pod', { x: m.at.x - c * 75, z: m.at.z - s * 75 });
      pod(m, 'second pod', { x: m.at.x - c * 135, z: m.at.z - s * 135 });
    },
    'lost it'(m) { rookie(m, m.at, m.course); },
    dropped(m) { pod(m, 'pod', m.at); },
  },

  // Two of them on the line now, up the road and back, not a wobble. Or going round and round where he lost the one.
  lingers(m, dt, mark) {
    const him = m.body('rookie');
    if (!him) return;
    if (mark.ending === 'lost it') {
      const a = m.now * 0.35;
      return m.goTo('rookie', { x: m.at.x + Math.cos(a) * 150, z: m.at.z + Math.sin(a) * 150 }, 60);
    }
    const c = Math.cos(mark.note), s = Math.sin(mark.note), along = (him.pos.x - m.at.x) * c + (him.pos.z - m.at.z) * s;
    if (along > 420) m.back = true; else if (along < -420) m.back = false;
    m.goTo('rookie', { x: m.at.x + c * (m.back ? -560 : 560), z: m.at.z + s * (m.back ? -560 : 560) }, 85, { accel: 40 });
    tow(m, 'pod', 'rookie', 75);
    tow(m, 'second pod', 'pod', 60);
  },
});
