// PL-280 The window warmer. A pay window on a small boat, at closing time, and a barge coming for it with an engine that is
// not up to it: a shove, and nothing; a shove, and nothing. The window waits. Then it starts to go, a bit at a time,
// stopping to look back.
//
// Take the barge in tow and it gets there. Or stand in the window's road, or hold it by the Rope, until the barge has crawled in.
// Together, they are open late there from then on. Do nothing, and the barge sits where the window was. Fire a
// shot and the shutter is down for good.
import { roadMeeting } from '../roadMeeting.js';

const WAITS_S = 22;
const HOP = { wu: 120, everyS: 7 };
const HOPS = 5;
const IN_WU = 165;

const WHO = { window: ['ship_pelican', 'LATE WINDOW', 'courier'], barge: ['ship_ironback', 'LATE BARGE', 'hauler'] };
const put = (m, role, pos, heading) => m.ship(role, WHO[role][0], pos, heading, { name: WHO[role][1], archetype: WHO[role][2] });

export const windowWarmerPlant = roadMeeting({
  name: 'plantsPl280', plId: 'pl280',
  place: { sector: 'sector_vesta_forge', x: 150, z: 2550, course: 2.9, room: 260 },

  enter(m) {
    m.openS = 0;
    put(m, 'window', m.spot(330, 0), m.course + Math.PI);
    return !!put(m, 'barge', m.spot(-470, 0), m.course);
  },

  turn(m, dt) {
    const shop = m.body('window'), barge = m.body('barge'), you = m.pilot;
    if (!barge) return m.end('shut', { at: shop?.pos || m.at });
    if (!shop) return m.end('too late', { at: barge.pos, stay: ['barge'] });
    const d = m.gap('window', 'barge'), to = m.bearing('barge', 'window');
    if (d < IN_WU) {
      m.lamps('window', 6);
      m.lamps('barge', 6);
      m.pay(160);
      m.say('LATE BARGE', 'Still open? Still open.');
      return m.end('open late', { at: shop.pos, stay: ['window', 'barge'] });
    }
    // Nothing comes of it, either way, while you are not there to see.
    if (Math.min(m.gap('window', you.pos), m.gap('barge', you.pos)) > 850) { m.fly('barge', 0, 0); return m.fly('window', 0, 0); }

    // A shove, and nothing. On your Rope the shoves count for nothing and the pull does it all.
    const shove = m.age % 4.2 < 1.1;
    m.fly('barge', shove ? Math.cos(to) * 38 : barge.vel.x * 0.7, shove ? Math.sin(to) * 38 : barge.vel.z * 0.7, { accel: shove ? 60 : 40, face: to });
    if (shove) m.lamps('barge', 0.2);

    m.openS += dt;
    const late = m.openS - WAITS_S;
    if (late < 0 || m.now % 1.2 < 0.2) m.lamps('window', 0.1); // on, and then blinking: closing
    if (late < 0) return m.turnTo('window', to + Math.PI, 0.8);
    const away = to, c = Math.cos(away), s = Math.sin(away);
    const ahead = (you.pos.x - shop.pos.x) * c + (you.pos.z - shop.pos.z) * s;
    const aside = Math.abs((you.pos.z - shop.pos.z) * c - (you.pos.x - shop.pos.x) * s);
    if (m.held('window') || (ahead > 0 && ahead < 170 && aside < 75)) { // it cannot very well go through you
      m.openS -= dt;
      return m.fly('window', 0, 0, { accel: 90 });
    }
    const hop = Math.floor(late / HOP.everyS);
    if (hop >= HOPS) return m.end('too late', { at: barge.pos, stay: ['barge'], away: { window: away }, speed: 100 });
    const going = late % HOP.everyS < 2.6;
    if (going) m.fly('window', c * HOP.wu / 2.6, s * HOP.wu / 2.6, { accel: 60, face: away }); else m.turnTo('window', to + Math.PI, 1.4);
  },

  struck(m, role, how) {
    if (how === 'shot' || how === 'killed') m.end('shut', { at: m.body('barge')?.pos || m.at, stay: ['barge'], away: { window: m.course }, speed: 170 });
  },

  after: {
    'open late'(m) { put(m, 'window', m.at, m.course + Math.PI); put(m, 'barge', m.spot(-120, 0), m.course); },
    'too late'(m) { put(m, 'barge', m.at, m.course); },
    shut(m) { put(m, 'barge', m.at, m.course); m.freight('shutter', m.spot(90, 20), { type: 'wreck', radius: 6, mass: 8, label: 'A shutter, down' }); },
  },

  // Open. The lamp stays on, and it turns to see who it is this time.
  lingers(m, dt, mark) {
    if (mark.ending !== 'open late' || !m.body('window')) return;
    m.lamps('window', 0.4);
    if (m.gap('window', m.pilot.pos) < 600) m.turnTo('window', m.bearing('window', m.pilot.pos), 0.6);
  },
});
