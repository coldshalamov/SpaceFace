// PL-110 Still even. Somebody a long way off turns straight at you, lights up, and comes on flat out. At the last moment
// she jinks. She goes past, swings round, and does it again.
//
// It is a game, and the whole of it is who moves. Hold your line for three and you have won it: she comes alongside, pays up,
// and has a go at you every time you pass that way. Swerve and it does not count. Touch her and she loses a door over it.
// Catch her on the Rope as she goes by and that settles it too.
import { roadMeeting } from '../roadMeeting.js';

const RUN = 235;
const JINK_WU = 165;
const PASSES = 6;

/** One run at him: straight in, a jink, on past, and round. Gives back 'held' or 'swerved' as each one ends. */
function runAt(m, run) {
  const her = m.body('juno'), pilot = m.pilot;
  const dx = pilot.pos.x - her.pos.x, dz = pilot.pos.z - her.pos.z, d = Math.hypot(dx, dz) || 1;
  const line = run.line;
  if (line) run.off = Math.max(run.off, Math.abs((pilot.pos.x - line.x) * line.nx + (pilot.pos.z - line.z) * line.nz));
  if (run.phase === 'in') {
    if (!line && d < 620) {
      run.off = 0;
      // His line is the way he is going; sitting still, it is the one she comes in on.
      const v = Math.hypot(pilot.vel.x, pilot.vel.z), going = v > 25;
      run.line = { x: pilot.pos.x, z: pilot.pos.z, nx: going ? -pilot.vel.z / v : -dz / d, nz: going ? pilot.vel.x / v : dx / d };
    }
    if (d < JINK_WU) { run.phase = 'by'; run.side = -(run.side || 1); run.until = m.now + 2.6; run.dx = dx / d; run.dz = dz / d; }
    else m.fly('juno', dx / d * RUN, dz / d * RUN, { accel: 260 });
    m.lamps('juno', 0.4);
  }
  if (run.phase === 'by') {
    const out = m.now < run.until - 1.9 ? 1.1 : 0.15;
    m.fly('juno', (run.dx - run.dz * out * run.side) * RUN * 0.85, (run.dz + run.dx * out * run.side) * RUN * 0.85, { accel: 620 });
    if (m.now < run.until) return null;
    run.phase = 'in';
    run.line = null;
    return run.off < 60 ? 'held' : 'swerved';
  }
  return null;
}

export const stillEvenPlant = roadMeeting({
  name: 'plants110', plId: 'pl110',

  enter(m) {
    m.run = { phase: 'in' };
    m.held3 = 0;
    m.passes = 0;
    return !!m.ship('juno', 'ship_drifter', { x: m.pilot.pos.x + Math.cos(m.course) * 1250, z: m.pilot.pos.z + Math.sin(m.course) * 1250 }, m.course + Math.PI, { name: 'JUNO CASTELLANE', archetype: 'courier' });
  },

  turn(m, dt) {
    const her = m.body('juno'), pilot = m.pilot;
    if (!her) return m.end('dented', { at: m.at });
    if (m.held('juno')) { m.caught = (m.caught || 0) + dt; m.fly('juno', 0, 0); if (m.caught > 1) m.won = m.won || m.now; return; }
    if (m.won) { // alongside, matching you, for as long as it takes to say so
      const way = Math.hypot(pilot.vel.x, pilot.vel.z) > 20 ? Math.atan2(pilot.vel.z, pilot.vel.x) : pilot.rot;
      const beside = { x: pilot.pos.x - Math.sin(way) * 95, z: pilot.pos.z + Math.cos(way) * 95 };
      m.goTo('juno', beside, 210, { accel: 170, face: way });
      if (m.gap('juno', beside) > 40 && m.now - m.won < 12) return;
      m.say('JUNO CASTELLANE', 'Still even.');
      m.lamps('juno', 5);
      m.goods('cmdty_ore_platinoid', 1, { x: (her.pos.x + pilot.pos.x) / 2, z: (her.pos.z + pilot.pos.z) / 2 }, pilot.vel);
      return m.end('even', { at: m.at, away: { juno: way }, speed: 200 });
    }
    const result = runAt(m, m.run);
    if (!result) return;
    m.passes += 1;
    if (result === 'held') { m.held3 += 1; m.lamps('juno', 2); }
    if (m.held3 >= 3) m.won = m.now;
    else if (m.passes >= PASSES) m.part({ speed: 200 });
  },

  struck(m, role, how) {
    if (how === 'shot' || how === 'killed') return m.end('dented', { at: m.body('juno')?.pos, speed: 220 });
    const her = m.body('juno');
    if (!her || m.won) return;
    m.freight('door', { x: her.pos.x + 18, z: her.pos.z }, { radius: 5, mass: 3, hull: 60, rot: 1, label: 'A door off somebody’s ship' });
    m.fly('door', her.vel.x * 0.3, her.vel.z * 0.3, { accel: 999 });
    m.spin('door', 4);
    m.say('JUNO CASTELLANE', 'That was my good door.');
    m.end('dented', { at: her.pos, stay: ['door'], speed: 90 });
  },

  after: {
    even(m) { m.ship('juno', 'ship_drifter', m.at, m.course, { name: 'JUNO CASTELLANE', archetype: 'courier' }); },
    dented(m) { m.freight('door', m.at, { radius: 5, mass: 3, hull: 60, rot: 1, label: 'A door off somebody’s ship' }); },
  },

  // Once each time you come by. She waits at her place for you to get near enough to be worth it.
  lingers(m, dt, mark) {
    if (mark.ending !== 'even' || !m.body('juno') || m.held('juno')) return;
    if (!m.run && m.gap('juno', m.pilot.pos) < 900) m.run = { phase: 'in' };
    if (m.run && !m.done) { if (runAt(m, m.run)) { m.done = true; m.lamps('juno', 3); } return; }
    m.goTo('juno', m.at, 120);
  },
});
