// PL-231 Marsh's line. A yard of odd pieces laid out in two neat rows, a long way from anything. They will not stay neat:
// they creep. Marsh's tug goes from one to the next and nudges it straight, and by then the first has crept again.
//
// Put your Rope on a piece and she drops everything and comes along with you, lamps going, until you let go; then she puts
// it back. Get clear away with it and it is yours, and there is a hole in the row. Bring her something she has not got and
// she gives it a place of its own and shoves you a crate for it; not if it is a load
// somebody is waiting for. Shoot, and she pulls the whole yard in close about her.
import { roadMeeting } from '../roadMeeting.js';
import { freeForTheTaking } from '../sceneGround.js';

const LABELS = ['Not salvage yet', 'Not salvage yet either', 'Someone’s, probably', 'Nearly a pump', 'Two halves of a door', 'Do not ask'];
const PIECES = LABELS.map((_, i) => `piece ${i + 1}`);
const ALL = [...PIECES, 'new piece'];
const TAKEN_WU = 850;
const YARD_WU = 230;

const slot = (m, i) => (i < 6 ? m.spot((i % 3 - 1) * 105, i < 3 ? -58 : 58) : m.spot(0, 0));
const piece = (m, i, pos = slot(m, i)) => m.freight(ALL[i], pos, { type: i % 3 === 2 ? 'cargo' : 'wreck', radius: 9 + i % 3 * 2, mass: 14 + i * 2, hull: 900, rot: i * 1.3, label: LABELS[i] || 'Yours, once' });
const marsh = (m, pos) => m.ship('marsh', 'ship_hawser', pos, m.course, { name: 'TALLY MARSH', archetype: 'tug' });
const inRow = (m) => ALL.filter((role) => m.body(role));

/** Everything creeps, and she goes round putting it straight. */
function tend(m) {
  for (const role of inRow(m)) {
    const i = ALL.indexOf(role), home = slot(m, i), wu = m.gap(role, home), it = m.body(role);
    if (m.held(role)) continue;
    if (m.job === role && m.gap('marsh', role) < 62) { // she has it by the edge
      m.goTo(role, home, 42, { accel: 60, room: 0 });
      m.spin(role, 0);
      if (wu < 7) m.job = null;
    } else if (wu < 34) {
      const a = i * 2.3 + Math.floor(m.now / 40);
      m.fly(role, Math.cos(a) * 1.4, Math.sin(a) * 1.4, { accel: 40 });
      m.spin(role, 0.05);
    } else m.fly(role, it.vel.x * 0.9, it.vel.z * 0.9, { accel: 30 });
  }
  if (!m.body('marsh')) return;
  if (!m.body(m.job) || m.held(m.job)) m.job = null;
  // The one that has got furthest from where she wants it.
  m.job ??= inRow(m).filter((role) => !m.held(role)).sort((a, b) => m.gap(b, slot(m, ALL.indexOf(b))) - m.gap(a, slot(m, ALL.indexOf(a))))[0] || null;
  if (!m.job) return m.goTo('marsh', m.at, 60);
  // From behind it, so that the shove is towards its place.
  const at = m.body(m.job).pos, home = slot(m, ALL.indexOf(m.job)), d = Math.hypot(at.x - home.x, at.z - home.z) || 1;
  m.goTo('marsh', { x: at.x + (at.x - home.x) / d * 48, z: at.z + (at.z - home.z) / d * 48 }, 110, { accel: 90, room: 40, others: inRow(m), face: m.bearing('marsh', m.job) });
}

export const pl231MarshsLine = roadMeeting({
  name: 'plantsPl231', plId: 'pl231',
  place: { sector: 'sector_ceres_belt', x: -2400, z: 600, course: 1.4, room: 260 },

  enter(m) {
    PIECES.forEach((_, i) => piece(m, i));
    return !!marsh(m, m.spot(0, 0));
  },

  turn(m) {
    if (!m.body('marsh')) return m.end('untended', { at: m.at, stay: PIECES });
    const off = PIECES.find((role) => m.held(role) && m.gap(role, slot(m, PIECES.indexOf(role))) > 45);
    if (off) {
      m.job = off;
      const at = m.body(off).pos, her = m.body('marsh').pos, d = m.gap('marsh', at) || 1;
      m.goTo('marsh', { x: at.x + (her.x - at.x) / d * 125, z: at.z + (her.z - at.z) / d * 125 }, 175, { accel: 150, face: m.bearing('marsh', at) });
      m.lamps('marsh', 0.4);
      if (m.gap('marsh', off) < 260) m.say('TALLY MARSH', 'That is not salvage yet.');
    }
    const out = PIECES.filter((role) => m.body(role) && m.gap(role, slot(m, PIECES.indexOf(role))) > TAKEN_WU);
    if (out.length) { // one may have dragged another out with it
      out.forEach((role) => m.letGo(role));
      return m.end('a hole in the row', { at: m.at, stay: ['marsh', ...PIECES], note: out.map((role) => PIECES.indexOf(role)) });
    }
    if (off) return;

    // Something of yours, brought into the yard and let go of. A job's load or another scene's thing is not hers to have.
    const yours = m.stranger();
    if (yours && yours.mass < 400 && Math.hypot(yours.pos.x - m.at.x, yours.pos.z - m.at.z) < YARD_WU) {
      if (freeForTheTaking(yours)) m.brought = yours;
      else if (yours.type !== 'ship' && yours.type !== 'drone') m.say('TALLY MARSH', 'That one is spoken for.');
    }
    const gift = m.brought && yours !== m.brought && m.state.entities.get(m.brought.id) === m.brought
      && Math.hypot(m.brought.pos.x - m.at.x, m.brought.pos.z - m.at.z) < YARD_WU + 60 ? m.brought : m.offered('marsh', 300);
    if (gift && freeForTheTaking(gift)) {
      m.adopt('new piece', gift);
      const her = m.body('marsh').pos, d = m.gap('marsh', m.pilot.pos) || 1;
      m.goods('cmdty_salvage_electronics', 3, her, { x: (m.pilot.pos.x - her.x) / d * 42, z: (m.pilot.pos.z - her.z) / d * 42 });
      m.say('TALLY MARSH', 'Now that is salvage.');
      return m.end('a place in the row', { at: m.at, stay: ['marsh', ...ALL] });
    }
    tend(m);
  },

  struck(m, role, how) {
    if (role === 'marsh' && how === 'killed') return m.end('untended', { at: m.at, stay: PIECES });
    if (how === 'shot' || how === 'killed') m.end('shut', { at: m.at, stay: ['marsh', ...PIECES] });
  },

  after: {
    'a hole in the row'(m, mark) { PIECES.forEach((_, i) => { if (![mark.note].flat().includes(i)) piece(m, i); }); marsh(m, m.spot(0, 0)); },
    'a place in the row'(m) { ALL.forEach((_, i) => piece(m, i)); marsh(m, m.spot(-60, 0)); },
    shut(m) { PIECES.forEach((_, i) => piece(m, i, close(m, i))); marsh(m, m.at); },
    untended(m) { PIECES.forEach((_, i) => piece(m, i, { x: slot(m, i).x + Math.cos(i * 2.3) * 60, z: slot(m, i).z + Math.sin(i * 2.3) * 60 })); },
  },

  lingers(m, dt, mark) {
    if (mark.ending === 'untended') return;
    if (mark.ending !== 'shut') return tend(m);
    PIECES.forEach((role, i) => { if (m.body(role)) m.goTo(role, close(m, i), 55, { accel: 60, room: 0 }); });
    if (!m.body('marsh')) return;
    if (m.gap('marsh', m.at) > 30) m.goTo('marsh', m.at, 90); else m.turnTo('marsh', m.bearing('marsh', m.pilot.pos), 1);
  },
});

/** Drawn up tight all round her. */
function close(m, i) {
  const a = m.course + i * Math.PI / 3;
  return { x: m.at.x + Math.cos(a) * 62, z: m.at.z + Math.sin(a) * 62 };
}
