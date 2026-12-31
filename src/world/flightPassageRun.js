import { PASSAGE_APPROACH, PASSAGE_BEAM, PASSAGE_BY_SECTOR, PASSAGE_ENTRY, PASSAGE_EXIT, PASSAGE_REFILL, passageBest, passageFreight } from '../data/flightPassages.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { VAULT_BY_SECTOR } from '../data/wreckVaults.js';
import { bodyMassT } from '../data/lineProgression.js';
import { isRacingCorridorSession } from './racingCorridor.js';
import { getDressingRow, markDressingRowYawDirty } from './dressingTable.js';

// An attempt belongs to the currently mounted structure and this life only.
// A reload midway through a pass doesn't pay the exit. Either end is a start.
const attempts = new WeakMap();
const awards = new WeakMap();
const MOUTH = 72;
const WINDOW = 16;
const RECHARGE = 12;

export function openPassage(active, site, first, vault) {
  // Gather once at mount, never walk the sector dressing for a beam tick.
  const rows = active.dressing.filter(d => d.passageId === site.id || (vault && d.passageId === vault.id));
  attempts.set(active, { site, first, vault, rows, lastAward: -Infinity, dir: 0 });
}

function currentAttempt(state) {
  const bag = state.world?.activeSector;
  const a = bag && attempts.get(bag);
  return a && a.first.alive !== false && a.site.sectorId === state.world.currentSectorId ? a : null;
}

// At the end of a charted approach the bearing from the station can point
// directly away from the wreck. Use the hull's normal heading and lateral
// thrusters to line up thirty-eight units outside the lights. No position
// writes or view changes. Unrelated waypoints still stop on their own terms.
export function passageFinalApproach(state, ship, target, speed) {
  const a = currentAttempt(state);
  if (!a || target.entity != null) return null;
  const site = a.site.name === target.label ? a.site : a.vault?.name === target.label ? a.vault : null;
  if (!site) return null;
  const { cos, sin, rot, offset = 0 } = site;
  const x = a.first.pos.x + offset * cos - PASSAGE_ENTRY * sin;
  const z = a.first.pos.z + offset * sin + PASSAGE_ENTRY * cos;
  if ((target.x - x) ** 2 + (target.z - z) ** 2 > 1) return null;
  const dx = x + sin * 38 - ship.pos.x, dz = z - cos * 38 - ship.pos.z;
  const d = Math.hypot(dx, dz), heading = rot + Math.PI / 2;
  if (d < 6 && speed < 4 && Math.cos(ship.rot - heading) > 0.9998 && Math.abs(ship.angVel || 0) < 0.06) return null;
  const gain = Math.min(1.1, 34 / Math.max(d, 1));
  return { velocity: { x: dx * gain, z: dz * gain }, heading };
}

export function mountedPassageRows(state, center, radius) {
  const a = currentAttempt(state);
  if (!a || state.mode !== 'flight' || isRacingCorridorSession(state)
    || (state.run?.kind === 'survival' && state.run.phase !== 'inactive')) return null;
  if (center) {
    const dx = center.x - a.first.pos.x, dz = center.z - a.first.pos.z;
    const reach = radius + PASSAGE_APPROACH + Math.abs(a.vault?.offset || 0);
    if (dx * dx + dz * dz > reach * reach) return null;
  }
  return a.rows;
}

// The loaded pit switch turns the live conveyor aside for this visit. The
// end nearest the load swings toward the exit, away from the cargo hook.
// Move the same dressing row seen by the renderer, the Rope and gunfire.
export function swingQuarryArm(state) {
  const a = currentAttempt(state), vault = a?.vault;
  if (vault?.swingArm == null) return null;
  if (a.arm) return a.arm;
  const key = vault.id + '/structure/' + vault.swingArm;
  for (const ref of a.rows) {
    if (ref.passageId !== vault.id) continue;
    const row = getDressingRow(state, ref.id);
    if (row?.data.worldRecordId === key && row.alive && row.data.passageKeel > 0) {
      a.arm = { row, yaw: row.rot, start: state.simTime, open: false };
      return a.arm;
    }
  }
  return null;
}

function moveConveyor(state, arm) {
  if (getDressingRow(state, arm.row.id) !== arm.row || !arm.row.alive) return;
  const t = Math.min(1, Math.max(0, (state.simTime - arm.start) / 1.6));
  arm.row.rot = arm.yaw - t * t * (3 - 2*t) * Math.PI / 2;
  markDressingRowYawDirty(state, arm.row.id);
  if (t === 1) arm.open = true;
}

// Keep a pilot who lets go of pitch or changes view from being levelled
// into the structure, whether coasting under a beam or skimming the top.
// A deliberate pitch input always wins.
//
// The camera and guns on the page ask this too, and the worker's attempt does
// not exist there. Read only the charted site and the mirrored dressing refs.
// Never consult the steering view here: the view itself depends on the answer.
export function holdPassageHeight(state, ship) {
  if (!(Math.abs(ship.pos.y) > 25)) return false;
  const site = PASSAGE_BY_SECTOR[state.world?.currentSectorId];
  if (!site) return false;
  const vault = VAULT_BY_SECTOR[site.sectorId];
  const { cos, sin, spans } = site;
  const origin = sectorGlobalOrigin(site.sectorId);
  const dx = ship.pos.x - origin.x - site.center[0], dz = ship.pos.z - origin.z - site.center[1];
  const x = dx * cos + dz * sin, z = dz * cos - dx * sin;
  const covered = (vault && Math.abs(x - vault.offset) < 229 && Math.abs(z) < 233)
    || (Math.abs(x) < 130 && (ship.pos.y > 0 ? Math.abs(z) < 192
      : z > spans[0][2] - 80 && z < spans[spans.length - 1][2] + 80));
  return covered && !!state.world.activeSector?.dressing?.some(d => d.passageId === site.id);
}

// Only the current synchronous crossing can supply credit, to one owner.
// A recorded event played again after the bus returns has no authority.
export function takePassageCredit(state, event, resource) {
  const award = awards.get(state);
  if (!event || award?.event !== event || event.resource !== resource) return 0;
  awards.delete(state);
  return award.fraction;
}

function level(pilot, resource) {
  if (resource === 'boost') return pilot.boost?.energy;
  return resource === 'charge' ? pilot.cap : pilot.shield;
}

function finish(state, bus, a, route) {
  a.dir = 0;
  const cs = Math.round((state.simTime - a.start) * 100);
  const best = passageBest(state, a.site, route);
  const improved = cs > 0 && (!best || cs < best);
  if (improved && state.story?.flags) state.story.flags[a.site.id + '_' + route + '_cs'] = cs;
  const resource = a.site.tactic;
  const before = level(a.pilot, resource);
  // Pay at the pilot's exit if both bodies cleared the arm on the same
  // live Line. The trailing load still has to reach the exit to post a time.
  const lift = a.site.freightLift && route === 'dive' && a.tow?.beams === a.site.spans.length;
  if (state.simTime - a.lastAward >= RECHARGE) {
    a.lastAward = state.simTime;
    const event = { id: a.site.id, route, resource, playerId: state.playerId };
    awards.set(state, { event, fraction: lift ? 1 : PASSAGE_REFILL[route] });
    try { bus.emit('flight:passage', event); }
    finally { awards.delete(state); }
  }
  const bonus = level(a.pilot, resource) > before;
  const title = route === 'crest' ? 'Crest' : route === 'dive' ? 'Dive' : 'Flank';
  const result = bonus ? ' +' + resource : improved ? ' best' : '';
  const time = (cs / 100).toFixed(2) + 's';
  bus.emit('toast', { kind:'stunt', channel:'stunt', ttl:2.6,
    text:lift && bonus ? 'Full boost ' + time : title + ' ' + time + result });
}

function segmentNear(a, x, z, px, pz, radius) {
  const dx = x - a.x, dz = z - a.z;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return (px - a.x - dx * t) ** 2 + (pz - a.z - dz * t) ** 2 <= radius * radius;
}

// The worker counts the actual crossings. The lamp batch only needs an
// update at a gate, even if presentation skipped the whole crossing.
function signalLamps(state, a) {
  const prior = state.passageLampView;
  const tow = a?.tow;
  if (!tow && (!a?.dir || !(a.beams || a.turns || a.hoops))) {
    if (prior) state.passageLampView = null;
    return;
  }
  const { site, beams, turns, hoops } = a;
  const dir = a.dir || tow.dir;
  if (prior?.id === site.id && prior.dir === dir && prior.beams === beams
      && prior.turns === turns && prior.hoops === hoops && prior.load?.beams === tow?.beams
      && prior.load?.turns === tow?.turns && prior.load?.hoops === tow?.hoops) return;
  state.passageLampView = { id: site.id, dir, beams, turns, hoops };
  if (tow) state.passageLampView.load = { beams:tow.beams, turns:tow.turns, hoops:tow.hoops };
}

function missedGate(bus, a) {
  // Count from the end the pilot entered. A crossing in ordinary open
  // flight is quiet unless they already took a gate or clipped its edge.
  // At some wrecks a climb starts on the same axis as the level path.
  // Taking that first hoop is stronger evidence than crossing a shared turn.
  const word = a.hoops && a.hoops >= a.beams ? 'hoop' : a.beams ? 'beam'
    : a.turns ? 'turn' : a.near;
  if (!word) return;
  const n = word === 'turn' ? a.turns : word === 'hoop' ? a.hoops : a.beams;
  bus.emit('toast', { kind:'stunt', channel:'stunt', ttl:2.2, text:'Missed ' + word + ' ' + (n + 1) });
}

// Fixed sim observations, never render frames. Test the swept crossing of
// every physical beam so a high-speed pass can't skip the hard one.
export function observePassage(state, bus) {
  const a = currentAttempt(state);
  if (a) samplePassage(state, bus, a);
  if (a?.dir || state.passageLampView) signalLamps(state, a);
}

function samplePassage(state, bus, a) {
  if (a.arm && !a.arm.open) moveConveyor(state, a.arm);
  const p = state.entities.get(state.playerId);
  if (!p?.alive || !p.pos || p.flags?.docked || state.mode !== 'flight'
    || state.jump?.state === 'JUMPING' || state.nav?.autopilot?.active || state.player?.autopilot?.active) {
    a.tow = null;
    a.dir = 0;
    return;
  }
  const dx = p.pos.x - a.first.pos.x, dz = p.pos.z - a.first.pos.z;
  if (dx * dx + dz * dz > 380 * 380) { a.dir = 0; a.tow = null; return; }
  const { cos, sin } = a.site;
  const x = dx * cos + dz * sin, z = dz * cos - dx * sin, y = p.pos.y || 0;
  const now = state.simTime;
  if ((a.dir || a.tow) && (p !== a.pilot || p.occupantGeneration !== a.life || now - a.start > WINDOW
    || now < a.time || now - a.time > 0.2 || (x - a.x) ** 2 + (z - a.z) ** 2 > 130 ** 2)) {
    a.dir = 0;
    a.tow = null;
  }
  if (!a.dir && a.tow) {
    trackFreight(state, a);
    if (a.tow?.crossed) finishFreight(state, bus, a);
    if (a.tow) {
      a.time = now;
      a.x = x;
      a.z = z;
      return;
    }
  }
  if (!a.dir) {
    const at = z < 0 ? PASSAGE_ENTRY : PASSAGE_EXIT;
    if (x * x + (z - at) ** 2 > MOUTH * MOUTH) return;
    a.dir = z < 0 ? 1 : -1;
    a.pilot = p;
    a.life = p.occupantGeneration;
    a.start = now;
    a.beams = a.turns = a.hoops = 0;
    a.near = null;
    if (state.player?.tether?.active) trackFreight(state, a);
  } else {
    const forward = a.dir === 1;
    // The approach is a staging area. Changing views or choosing a line
    // here shouldn't run down the clock. Time only the gap between gates.
    const start = forward ? PASSAGE_ENTRY : PASSAGE_EXIT;
    if (!a.beams && !a.turns && !a.hoops && x * x + (z - start) ** 2 <= MOUTH * MOUTH) a.start = now;
    if (a.tow || a.start === now) trackFreight(state, a);
    const crossing = sampleGates(a, x, y, z);
    if (crossing === 'miss') {
      missedGate(bus, a);
      a.dir = 0;
      a.tow = null;
    } else if (crossing) {
      finish(state, bus, a, crossing);
      if (a.tow) {
        a.tow.route = crossing;
        if (a.tow.crossed) finishFreight(state, bus, a);
      }
    }
  }
  a.x = x;
  a.y = y;
  a.z = z;
  a.time = now;
}

// Sweep the same lights in the same direction for each body independently.
function sampleGates(a, x, y, z) {
  const { spans, flank, crest } = a.site, forward = a.dir === 1;
  const span = spans[forward ? a.beams : spans.length - a.beams - 1];
  if (span && (a.z - span[2]) * a.dir < 0 && (z - span[2]) * a.dir >= 0) {
    const t = (span[2] - a.z) / (z - a.z);
    const side = Math.abs(a.x + (x - a.x) * t), depth = -(a.y + (y - a.y) * t);
    if (side <= PASSAGE_BEAM.halfWidth && depth >= PASSAGE_BEAM.minDepth) a.beams++;
    else if (side < 62 && depth > 20) a.near = 'beam';
  }
  const turn = flank[forward ? a.turns : flank.length - a.turns - 1];
  if (turn && Math.abs(y) <= 20 && segmentNear(a, x, z, turn[0], turn[1], 48)) a.turns++;
  // The ship centre must pierce each light in its own plane. A near pass
  // in the flat map or a flight along the ceiling cannot collect the line.
  const hoop = crest && crest[forward ? a.hoops : crest.length - a.hoops - 1];
  if (hoop && (a.z - hoop[0]) * a.dir < 0 && (z - hoop[0]) * a.dir >= 0) {
    const t = (hoop[0] - a.z) / (z - a.z);
    const side = a.x + (x - a.x) * t, rise = a.y + (y - a.y) * t - hoop[1];
    if (side * side + rise * rise <= hoop[2] * hoop[2]) a.hoops++;
    else if (side * side + rise * rise < (hoop[2] + 18) ** 2) a.near = 'hoop';
  }
  if (!segmentNear(a, x, z, 0, forward ? PASSAGE_EXIT : PASSAGE_ENTRY, MOUTH)) return null;
  if (crest && a.hoops === crest.length) return 'crest';
  if (a.beams === spans.length) return 'dive';
  if (a.turns === flank.length) return 'flank';
  return 'miss';
}

// Both bodies start in the same opening on one live rope. A replacement
// attachment or a reused entity id cannot pick up the previous load's turns.
function trackFreight(state, a) {
  const rope = state.player?.tether;
  const line = rope?.active && state.combat?.attachments?.byId?.[rope.attachmentId];
  const body = line && state.entities.get(rope.targetId);
  const f = a.tow;
  if (!body?.alive || body === a.pilot || !body.physicsBody || body.physicsBody.dynamic === false
      || !Number.isSafeInteger(body.occupantGeneration) || line.state !== 'active' || line.id !== rope.attachmentId
      || line.ownerId !== a.pilot.id || line.ownerGeneration !== a.life || line.targetId !== body.id
      || line.targetGeneration !== body.occupantGeneration
      || (f && (body !== f.load || body.occupantGeneration !== f.life || line !== f.line))) {
    a.tow = null;
    return;
  }
  const { cos, sin } = a.site;
  const dx = body.pos.x - a.first.pos.x, dz = body.pos.z - a.first.pos.z;
  const x = dx * cos + dz * sin, z = dz * cos - dx * sin, y = body.pos.y || 0;
  if (!f) {
    if (body.type !== 'wreck' && body.type !== 'asteroid' && body.type !== 'debris') return;
    const start = a.dir === 1 ? PASSAGE_ENTRY : PASSAGE_EXIT;
    const tons = Math.floor(bodyMassT(body));
    if (tons >= 15 && x * x + (z - start) ** 2 <= MOUTH * MOUTH) {
      a.tow = { site:a.site, dir:a.dir, load:body, life:body.occupantGeneration, line,
        tons, x, y, z, beams:0, hoops:0, turns:0 };
    }
    return;
  }
  if (!((x - f.x) ** 2 + (z - f.z) ** 2 <= 130 ** 2) || !Number.isFinite(y)
      || Math.floor(bodyMassT(body)) !== f.tons) {
    a.tow = null;
    return;
  }
  if (!f.crossed) f.crossed = sampleGates(f, x, y, z);
  f.x = x;
  f.y = y;
  f.z = z;
}

// The last body through stops the freight clock. A heavier load wins,
// then time breaks a tie. The pilot's ordinary refill is never paid twice.
function finishFreight(state, bus, a) {
  const f = a.tow;
  a.tow = null;
  if (f.crossed !== f.route) {
    const gate = f.route === 'crest' ? f.hoops : f.route === 'dive' ? f.beams : f.turns;
    bus.emit('toast', { kind:'stunt', channel:'stunt', ttl:2.6, text:'Tow missed ' + (gate + 1) });
    return;
  }
  const flags = state.story?.flags;
  const cs = Math.round((state.simTime - a.start) * 100);
  if (!flags || !(cs > 0)) return;
  const best = passageFreight(state, a.site, f.route);
  const improved = !best || f.tons > best.tons || (f.tons === best.tons && cs < best.cs);
  if (improved) {
    const key = a.site.id + '_' + f.route + '_tow';
    flags[key + '_t'] = f.tons;
    flags[key + '_cs'] = cs;
  }
  bus.emit('toast', { kind:'stunt', channel:'stunt', ttl:3,
    text:'Tow ' + (cs / 100).toFixed(2) + 's' + (improved ? ' best' : '') });
}
