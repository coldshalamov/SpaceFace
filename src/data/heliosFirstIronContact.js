// Read-only, request-time advice from the actual working cutter. Navigation, mining,
// cargo and mission settlement keep their existing owners.
import { activeOwnedShip, shipCarriesModule } from './starterJobs.js';
import { pluralWord } from '../core/numberFormat.js';
import { ASTEROIDS } from './mining.js';
import { beamRangeFor, isBeamTargetEligible } from '../systems/miningBeamTargetingRead.js';
import { nearestMiningResourceFace } from '../missions/starterWorkday.js';
import { forEachFieldRock } from '../world/livingWorldViews.js';
import { modelTruthPlanarRadius } from './modelTruth.js';
import { playerBearingHyphen } from '../core/playerCompass.js';
import { sellableCargoQuantity } from '../systems/cargoReservations.js';
import { CONTACT_HAIL_RANGE } from './contactHailConstants.js';

const SECTOR = 'sector_helios_prime';
const finite = p => Number.isFinite(p?.x) && Number.isFinite(p?.z);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const radius = e => Math.max(Number(e?.radius) || 0, modelTruthPlanarRadius(e) || 0);

function workingCutterIdentity(s, e) {
  const p = s?.entities?.get(s.playerId), d = e?.data, entry = s?.npcJobs?.byId?.[d?.jobId], job = entry?.job;
  if (s?.mode !== 'flight' || s.ui?.docked || s.player?.flags?.docked || s.save?.restoring || s.physicsVenue?.active
    || (s.run?.kind && !['adventure', 'campaign'].includes(s.run.kind))
    || s.world?.currentSectorId !== SECTOR || s.player?.targetId !== e?.id
    || !p?.alive || !e?.alive || e.team !== 2 || e.type !== 'ship' || s.entities.get(e.id) !== e
    || !Number.isSafeInteger(e.occupantGeneration) || e.occupantGeneration < 1
    || !['helios_seam_miner', 'helios_starter_cutter'].includes(d?.activityActorSlotId)
    || typeof d.worldRecordId !== 'string' || d.jobId !== `job:${d.worldRecordId}`
    || entry?.entityId !== e.id || entry.worldRecordId !== d.worldRecordId || job?.id !== d.jobId
    || job.kind !== 'miner' || !job.materialized || job.corrupt || job.phase === 'flee' || entry.control || entry.towAssist
    || !finite(p.pos) || !finite(e.pos) || distance(p.pos, e.pos) > CONTACT_HAIL_RANGE
    || [p, e].some(body => [body.homeSectorId, body.sectorId, body.data?.homeSectorId, body.data?.sectorId]
      .some(id => id && id !== SECTOR))) return null;
  return { worldRecordId: d.worldRecordId, generation: e.occupantGeneration,
    playerId: p.id, playerGeneration: p.occupantGeneration };
}

function homeboundReceipt(state) {
  // The iron ticket is the Hitch's second job; older saves settled it first.
  const done = state.missions?.starterJobStep?.starter_hitch;
  if (!(done === 1 || done === 2)
    || state.missions?.active?.some(m => m.status === 'active' && m.params?.starterJobId === 'starter_hitch')
    || !(sellableCargoQuantity(state, 'cmdty_ore_iron') > 0)) return null;
  const rows = (state.missions?.receipts || []).filter(r => r.source === 'starterJob'
    && r.sourceOfferId === `starter-starter_hitch-${done}` && r.type === 'mining_quota'
    && r.outcome === 'completed' && r.stationId === 'station_helios' && r.destSectorId === SECTOR
    && typeof r.missionId === 'string' && r.missionId.length > 0
    && Number.isFinite(r.at_s) && r.at_s >= 0 && r.at_s <= state.simTime);
  return rows.length === 1 ? rows[0] : null;
}

function ironBuyer(state) {
  const buyers = [...(state.entities?.values?.() || [])].filter(e => e.alive && e.type === 'station'
    && e.data?.stationId === 'station_helios' && finite(e.pos)
    && Number.isSafeInteger(e.occupantGeneration) && e.occupantGeneration > 0
    && ![e.homeSectorId, e.sectorId, e.data?.homeSectorId, e.data?.sectorId].some(id => id && id !== SECTOR));
  return buyers.length === 1 ? buyers[0] : null;
}

export function firstIronContactIdentity(state, worker) {
  const identity = workingCutterIdentity(state, worker), ship = activeOwnedShip(state);
  if (!identity || !Number.isSafeInteger(identity.playerGeneration) || identity.playerGeneration < 1
    || ship?.defId !== 'ship_kestrel' || !shipCarriesModule(ship, 'mod_mining_laser_s')) return null;
  const missions = (state.missions?.active || []).filter(m => m.status === 'active'
    && m.source === 'starterJob' && m.type === 'mining_quota' && m.destSectorId === SECTOR
    && m.params?.starterJobId === 'starter_hitch'
    && m.params.starterWorkdayVersion === 1 && m.params.cmdtyId === 'cmdty_ore_iron');
  if (missions.length === 1) return { ...identity, missionId: missions[0].id,
    enterSerial: state.world.enterSerial ?? 0 };
  const receipt = homeboundReceipt(state), station = receipt && ironBuyer(state);
  return station ? { ...identity, missionId: receipt.missionId, phase: 'homebound',
    buyerId: station.id, buyerGeneration: station.occupantGeneration,
    // Advice describes free stock, not merely a nonempty hold. Bind the quantity
    // so removal, reservation or pickup invalidates a queued offer or reply.
    freeIronQuantity: sellableCargoQuantity(state, 'cmdty_ore_iron'),
    enterSerial: state.world.enterSerial ?? 0 } : null;
}

// A ship under way (a hauler passing, a tumbling hull) clears a spot on its own within seconds;
// only bodies that stay put can block a working position.
function underWay(body) {
  const vel = body.vel;
  return body.type === 'ship' && !!vel && Number.isFinite(vel.x) && Number.isFinite(vel.z)
    && Math.hypot(vel.x, vel.z) > 20;
}

// The cutter keeps its own beam line: a spot on it parks the pilot inside the cutter's cut.
function onCutterBeamLine(pos, worker, face, clearance) {
  const dx = face.pos.x - worker.pos.x, dz = face.pos.z - worker.pos.z, length2 = dx * dx + dz * dz;
  const t = length2 > 0
    ? Math.max(0, Math.min(1, ((pos.x - worker.pos.x) * dx + (pos.z - worker.pos.z) * dz) / length2)) : 0;
  return distance(pos, { x: worker.pos.x + t * dx, z: worker.pos.z + t * dz }) < clearance;
}

// How decisively the ordinary aimed beam locks the face from `pos`; above zero the face wins.
// Unless the pilot's cursor rests on a rock (stick and touch aim never do), mining's free aim scan
// (src/systems/mining.js _acquireTarget) locks the beam-eligible body within beam range plus its
// own radius that scores best on 2 x cos(angle off the aim) - distance / range. Aimed at its
// centre, the face scores 2 - distance / range; any rival scoring as high takes the beam (a tie
// goes to scan order, so zero counts as lost). No rival in reach: Infinity.
function faceLockMargin(pos, face, rivals, range) {
  const toFace = distance(pos, face.pos), scale = Math.max(1, range);
  if (!(toFace > 0)) return -Infinity;
  const aimX = (face.pos.x - pos.x) / toFace, aimZ = (face.pos.z - pos.z) / toFace;
  let rival = -Infinity;
  for (const body of rivals) {
    const dx = body.pos.x - pos.x, dz = body.pos.z - pos.z, d = Math.hypot(dx, dz);
    if (d > range + (Number(body.radius) || 0)) continue;
    const inv = 1 / (d || 1);
    rival = Math.max(rival, (dx * inv * aimX + dz * inv * aimZ) * 2 - d / scale);
  }
  return 2 - toFace / scale - rival;
}

// What a working position is judged against, gathered once per request.
function workingSite(state, player) {
  const bodies = [...(state.entityList || []), ...(state.world?.dressing?.rows || [])];
  forEachFieldRock(state, rock => { if (rock.fieldResident) bodies.push(rock); });
  return {
    player, range: beamRangeFor(player, state) || 240, hullRadius: radius(player),
    // Bodies that leave no room to hold station.
    solids: bodies.filter(e => e !== player && e?.alive !== false && e.collides !== false
      && e.physicsBody !== false && finite(e.pos) && !['pickup', 'projectile'].includes(e.type)
      && !underWay(e)),
    // Bodies the ordinary beam could lock instead of the face. Hulls use the beam's hold rule (any
    // damage), stricter than the scan's limping bar: a scratched hull in the cone rejects the spot
    // rather than let a weld steal the cut.
    beamBodies: bodies.filter(e => e?.alive && finite(e.pos) && !underWay(e) && isBeamTargetEligible(e, state)),
  };
}

// Candidate spots sit 15 degrees apart on rings 15 wu apart, finer than a hull's clearance, so a
// gap between two loose rocks is not stepped over.
const SLOTS_PER_RING = 24, RING_STEP = 15;
// A face that wins the beam by this much (24 wu of distance on the 240 wu beam, or a few degrees of
// stick aim toward a rock beside it) holds the lock as surely as any; past it, tighter is better.
const DECISIVE_LOCK = 0.1;

// The spot, from the tight stand-off out to the beam's reach, where the pilot fits and the ordinary
// aimed beam locks this face: the first spot tried (tighter ring first, then round from the pilot's
// side) that wins it decisively, else the one that wins it by the most. A crowded seam still has one
// when a wider ring clears the loose rock.
function workingPosition(site, face, worker = null) {
  const { player, range, hullRadius } = site;
  const standOff = radius(face) + hullRadius + 35, reach = range + (Number(face.radius) || 0) - 20;
  if (!Number.isFinite(standOff) || standOff > reach) return null;
  const solids = site.solids.filter(e => e !== face
    && distance(e.pos, face.pos) < reach + radius(e) + hullRadius + 20);
  const rivals = site.beamBodies.filter(e => e !== face
    && distance(e.pos, face.pos) <= reach + range + (Number(e.radius) || 0));
  const occupied = pos => solids.some(e => distance(pos, e.pos) < radius(e) + hullRadius + 20);
  const bearing = Math.atan2(player.pos.z - face.pos.z, player.pos.x - face.pos.x);
  let best = null, bestMargin = 0;
  for (let ring = 0; standOff + ring * RING_STEP <= reach; ring++) {
    const ringRadius = standOff + ring * RING_STEP;
    for (let i = 0; i < SLOTS_PER_RING; i++) {
      const angle = bearing + i * 2 * Math.PI / SLOTS_PER_RING;
      const pos = { x: face.pos.x + Math.cos(angle) * ringRadius, z: face.pos.z + Math.sin(angle) * ringRadius };
      if ((worker && onCutterBeamLine(pos, worker, face, hullRadius + 35)) || occupied(pos)) continue;
      const margin = faceLockMargin(pos, face, rivals, range);
      if (margin >= DECISIVE_LOCK) return pos;
      if (margin > bestMargin) { best = pos; bestMargin = margin; }
    }
  }
  return best;
}

export function firstIronWorkingPosition(state, worker) {
  const player = state.entities?.get(state.playerId);
  if (!finite(player?.pos) || !finite(worker?.pos)) return null;
  const current = state.entities?.get(worker.data?.minerShiftRockId);
  const entry = state.npcJobs?.byId?.[worker.data?.jobId];
  const site = workingSite(state, player);
  // Prefer the actual live cut, whose published owner yields to real extraction.
  // Reading a face never starts a reservation or interrupts the worker.
  if (current && entry?.job?.phase === 'work' && !entry.heliosShiftStopped) {
    let place;
    const { face } = nearestMiningResourceFace(state, { sectorId: SECTOR, center: current.pos,
      commodityId: 'cmdty_ore_iron' }, ASTEROIDS, candidate => {
      if (candidate !== current || candidate.fieldResident || distance(candidate.pos, worker.pos) > 240 + radius(candidate)) return false;
      place = workingPosition(site, candidate, worker); return !!place;
    });
    if (face) return { pos: place, facePos: { x: face.pos.x, z: face.pos.z }, sharedFace: true,
      faceId: face.id, faceGeneration: face.occupantGeneration };
  }
  let pos;
  const { face } = nearestMiningResourceFace(state, { sectorId: SECTOR,
    center: player.pos, commodityId: 'cmdty_ore_iron' }, ASTEROIDS, candidate => {
    if (candidate === current || distance(candidate.pos, worker.pos) > 900) return false;
    const place = workingPosition(site, candidate);
    if (!place) return false;
    pos = place; return true;
  });
  return face ? { pos, facePos: { x: face.pos.x, z: face.pos.z },
    faceId: face.id, faceGeneration: face.occupantGeneration ?? null } : null;
}

export function firstIronContactReply(state, worker, offer) {
  const identity = firstIronContactIdentity(state, worker), offered = offer?.firstIronHail;
  if (!identity || !offered || Object.keys(identity).some(k => identity[k] !== offered[k])
    || !(offer.expiresAt > state.simTime) || !offer.actions?.some(a => a.id === 'route')) return null;
  if (identity.phase === 'homebound') {
    const station = ironBuyer(state), qty = identity.freeIronQuantity;
    const reason = `${qty} ${pluralWord(qty, 'unit')} of unsealed iron aboard. Helios Market buys it — separate from your ticket pay.`;
    return { lines: ['SEAM CUTTER · Cut is paid. That iron is yours.', reason],
      firstIronCourse: { ...identity, pos: { x: station.pos.x, z: station.pos.z }, sectorId: SECTOR,
        targetEntityId: station.id, label: 'Helios · sell held iron', reason, autopilot: false } };
  }
  const fix = firstIronWorkingPosition(state, worker);
  if (!fix) return { lines: ['SEAM CUTTER · No clear position right now.',
    'Scoop the iron you cut at Helios.'] };
  const bearing = playerBearingHyphen(fix.facePos.x - fix.pos.x, fix.facePos.z - fix.pos.z);
  const mission = state.missions.active.find(row => row.id === identity.missionId);
  const target = Number(mission?.objectiveTarget), progress = Number(mission?.objectiveProgress);
  const tally = Number.isFinite(target) && target > 0 && Number.isFinite(progress) && progress >= 0
    ? ` Ticket: ${Math.min(target, progress)}/${target} iron cut. A small face may run out. Track the ticket for another.` : '';
  const reason = `Brake there. Aim ${bearing}. Hold the beam and scoop your chips.${tally}`;
  return { lines: [fix.sharedFace
      ? 'SEAM CUTTER · My side yields. Take the iron.'
      : 'SEAM CUTTER · Iron close. Here is a position.', reason],
    firstIronCourse: { ...identity, ...fix, sectorId: SECTOR,
      label: 'First iron · cutter’s working position', reason, autopilot: false } };
}

// A route is a snapshot, not a lease. Recheck it at the presentation/intent boundary
// so a queued reply cannot mark a replaced/depleted face or a newly occupied stand-off.
export function firstIronCourseCurrent(state, worker, course) {
  const identity = firstIronContactIdentity(state, worker);
  if (!identity || !course || Object.keys(identity).some(k => course[k] !== identity[k])) return false;
  if (identity.phase === 'homebound') {
    const buyer = ironBuyer(state);
    return course.targetEntityId === buyer?.id && finite(course.pos) && distance(course.pos, buyer.pos) < .01;
  }
  const current = firstIronWorkingPosition(state, worker);
  return !!(current && current.faceId === course.faceId && current.faceGeneration === course.faceGeneration
    && !!current.sharedFace === !!course.sharedFace && finite(course.pos) && finite(course.facePos)
    && distance(current.pos, course.pos) < .01 && distance(current.facePos, course.facePos) < .01);
}
