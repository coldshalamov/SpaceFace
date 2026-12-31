// PL-89 The hitchhiker. A pod by the roadside, out past the gate, waiting. Every so often a hauler goes by; the pod
// turns with it, hops out after it, and drops back. Nobody stops.
//
// Put it on your Rope and take it to any dock a good way off, and it gives you what it has: a little money and a place
// worth looking at. Or get a hauler to stop for it, by standing in its road or roping it back, and it is off with them and
// leaves a lamp hanging there for the next one. Shoot, and it turns its back on you after that.
import { BAR_RUMOURS } from '../../data/barRumours.js';
import { roadMeeting } from '../roadMeeting.js';

const LIFT_WU = 1300;   // not just round the corner
const DOCK_WU = 700;
const LANE_WU = 260;    // how far off the haulers go by
const EVERY_S = 17;

const pod = (m, pos) => m.freight('pod', pos, { type: 'pod', radius: 8, mass: 12, hull: 160, rot: m.course, label: 'Hitchhiker' });
const lamp = (m) => m.freight('lamp', m.spot(20, 26), { type: 'beacon', radius: 5, mass: 8, hull: 60, label: 'A lamp, for whoever is next' });

/** Look at it, and lean that way: a hop, and a hop, and back. */
function leanTo(m, to, wu) {
  const it = m.body('pod'), a = m.bearing('pod', to), hop = Math.max(0, Math.sin(m.now * 3.2)) * wu;
  const x = m.at.x + Math.cos(a) * hop, z = m.at.z + Math.sin(a) * hop;
  m.goTo('pod', { x, z }, 60, { accel: 120, room: 0 });
  const off = Math.atan2(Math.sin(a - it.rot), Math.cos(a - it.rot));
  m.spin('pod', Math.max(-3, Math.min(3, off * 3)));
}

/** Haulers go by, one way and then the other. */
function traffic(m) {
  const hauler = m.body('hauler');
  if (hauler) {
    const along = (hauler.pos.x - m.at.x) * m.lane.x + (hauler.pos.z - m.at.z) * m.lane.z;
    if (along > 950 && m.gap('hauler', m.pilot.pos) > 850) { m.drop('hauler'); m.nextAt = m.now + EVERY_S; return; }
    const you = m.pilot.pos, ahead = (you.x - hauler.pos.x) * m.lane.x + (you.z - hauler.pos.z) * m.lane.z;
    const aside = Math.abs((you.z - hauler.pos.z) * m.lane.x - (you.x - hauler.pos.x) * m.lane.z);
    m.blocked = ahead > 0 && ahead < 190 && aside < 60;
    if (m.blocked) { m.fly('hauler', 0, 0, { accel: 90 }); m.lamps('hauler', 0.4); return; }
    m.fly('hauler', m.lane.x * 95, m.lane.z * 95, { accel: 50 });
    return;
  }
  if (m.riding || m.now < m.nextAt) return;
  m.way = -(m.way || -1);
  const c = Math.cos(m.course) * m.way, s = Math.sin(m.course) * m.way;
  const from = { x: m.at.x - c * 1000 - Math.sin(m.course) * LANE_WU, z: m.at.z - s * 1000 + Math.cos(m.course) * LANE_WU };
  if (Math.hypot(from.x - m.pilot.pos.x, from.z - m.pilot.pos.z) < 850) { m.nextAt = m.now + 2; return; } // the other end, then
  m.lane = { x: c, z: s };
  m.ship('hauler', 'ship_mule', from, Math.atan2(s, c), { name: 'PASSING HAULER' });
}

const dockHere = (m) => (m.state.entityIndex?.stations || m.state.entityList).find((e) => e?.type === 'station' && e.pos
  && m.gap('pod', e.pos) < DOCK_WU + (e.radius || 0) && Math.hypot(e.pos.x - m.from.x, e.pos.z - m.from.z) > LIFT_WU);

/** A place in this sector that is really there. */
function aPlace(m) {
  const sector = m.state.world?.currentSectorId, seed = m.state.meta?.seed ?? 1;
  const rows = BAR_RUMOURS.filter((row) => row.sectorId === sector);
  return rows.length ? rows[seed % rows.length].line : 'This will do. Thank you.';
}

export const pl89Hitchhiker = roadMeeting({
  name: 'plants89', plId: 'pl89',
  place: { sector: 'sector_tethys_junction', x: -3150, z: 880, course: 1.3, room: 180 },

  enter(m) {
    m.nextAt = m.now + 3;
    m.from = { ...m.at };
    return !!pod(m, m.at);
  },

  turn(m, dt) {
    const it = m.body('pod');
    if (!it) return m.end('gone', { at: m.at, away: { all: m.course } });
    if (m.held('pod') || m.riding) {
      m.riding = true;
      m.fly('pod', 0, 0);
      traffic(m); // whoever is going by goes by
      const dock = dockHere(m);
      if (dock) {
        m.pay(180);
        m.say('HITCHHIKER', aPlace(m));
        return m.end('a lift', { at: it.pos, stay: ['pod'] });
      }
      if (!m.held('pod')) { // set down: this is as good a place to try as any
        m.riding = false;
        m.at = { x: it.pos.x, z: it.pos.z };
        m.nextAt = m.now + 6;
      }
      return;
    }
    traffic(m);
    const near = m.gap('hauler', 'pod');
    // One that stops by it, whoever stopped it.
    const stopped = near < 430 && (m.blocked || m.held('hauler'));
    m.stopS = stopped ? (m.stopS || 0) + dt : 0;
    if (m.stopS > 0.6) m.boarding = true;
    if (m.boarding && m.body('hauler')) {
      if (!m.held('hauler')) m.fly('hauler', 0, 0, { accel: 90 });
      m.goTo('pod', m.body('hauler').pos, 85, { accel: 90, room: 0 });
      if (near > 46) return;
      m.lamps('hauler', 5);
      lamp(m);
      return m.end('off with them', { at: m.at, stay: ['lamp'], away: { hauler: Math.atan2(m.lane.z, m.lane.x) }, speed: 95, trail: aboard });
    }
    if (near < 520) leanTo(m, m.body('hauler').pos, 34);
    else if (m.gap('pod', m.pilot.pos) < 620) leanTo(m, m.pilot.pos, 26);
    else leanTo(m, m.spot(0, 200), 0);
  },

  struck(m, role, how) {
    // It saw what you did to its lift.
    if (role === 'hauler' && how === 'killed') return m.end('given up', { at: m.body('pod')?.pos || m.at, stay: ['pod'] });
    if (role === 'pod' && (how === 'shot' || how === 'killed')) m.end(how === 'shot' ? 'given up' : 'gone', { at: m.at, stay: ['pod'] });
  },

  after: {
    'a lift'(m) { pod(m, m.at); },
    'off with them'(m) { lamp(m); },
    'given up'(m) { pod(m, m.at); },
  },

  lingers(m, dt, mark) {
    if (!m.body('pod') || mark.ending === 'a lift' || m.gap('pod', m.pilot.pos) > 700) return;
    // Its back to you, and a little further off if you insist.
    const a = m.bearing('pod', m.pilot.pos) + Math.PI, close = m.gap('pod', m.pilot.pos) < 260;
    m.fly('pod', close ? Math.cos(a) * 38 : 0, close ? Math.sin(a) * 38 : 0, { accel: 40 });
    const off = Math.atan2(Math.sin(a - m.body('pod').rot), Math.cos(a - m.body('pod').rot));
    m.spin('pod', Math.max(-2, Math.min(2, off * 2)));
  },
});

/** The pod rides on the hauler's quarter. */
function aboard(m) {
  const hauler = m.body('hauler');
  if (hauler) m.goTo('pod', { x: hauler.pos.x - m.lane.x * 38 + hauler.vel.x * 0.17, z: hauler.pos.z - m.lane.z * 38 + hauler.vel.z * 0.17 }, 170, { accel: 200, room: 0 });
}
