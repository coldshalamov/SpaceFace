import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

const station = SECTOR_ANCHORS.sector_ceres_belt.stations.find(s => s.id === 'station_ceres');
const yard = sectorLocalToGlobalForSector(station.pos, 'sector_ceres_belt');

// The tender leaves the west berth around the disabled hull. The refinery
// fills the direct line and the Furnace Mouth anvil closes the other side.
// The outer bend clears the Echo Gallery rock (+900, -340, radius 260)
// and the working gear at (+820, -700). Choose the next leg from the live
// position so a restored crew needs no saved path cursor or new route id.
const BERTH_EXIT = [-160, -12], YARD_TURN = [-160, -270];
const GALLERY = [800, -884], SEAM_TURN = [1250, -884];

export function flyCeresBend(owner, hull, turn) {
  const intent = owner._writeIntent(hull, 0, 1, false, turn.heading);
  if (intent) intent.rendezvous = turn;
}

// The Long Berth sits beyond the weld bay. A relief hauler coming up
// from below would otherwise accelerate through the station to reach
// it. Cross to the west of the service lane, then approach off the
// wreck's shoulder. A fast head-on latch runs the salvor into the load.
export function ceresRecoveryBend(entry, hull, wreck, attachRange) {
  if (entry.control?.holder !== 'pl09RecoveryTug' || wreck.data?.oneOffId !== 'oneoff_abandoned_tug') return null;
  const x = hull.pos.x - yard.x, z = hull.pos.z - yard.z;
  if (x > 210 || x < -565 || z < -475 || z > 520) return null;
  // The original hull is movable. A displaced wreck has its own approach.
  if (Math.hypot(wreck.pos.x - yard.x + 260, wreck.pos.z - yard.z - 240) > 80) return null;
  const wx = wreck.pos.x - hull.pos.x, wz = wreck.pos.z - hull.pos.z;
  const gap = Math.hypot(wx, wz) - attachRange;
  if (gap <= 0) return null;
  const bend = (tx, tz) => {
    const dx = tx - x, dz = tz - z;
    const scale = Math.min(.8, 64 / Math.max(1, Math.hypot(dx, dz)));
    return { velocity: { x: dx * scale, z: dz * scale }, heading: Math.atan2(dz, dx) };
  };
  // Pass outside the loose payload (-380, +300), round the load, and
  // start the pull on the same side as its destination.
  if (x > -230) return z < -60 ? bend(-285, -230) : null;
  if (z < 160) return bend(-510, 215);
  if (x < -390 && z < 390) return bend(-490, 472);
  const dx = wx + 20, dz = wz + 76;
  const scale = Math.min(58, 11 + gap * .45) / Math.max(1, Math.hypot(dx, dz));
  return { velocity: { x: dx * scale, z: dz * scale }, heading: Math.atan2(wz, wx) };
}

export function ceresTenderLeaseId(incident, role) {
  return `ceres-tender-service:${incident.incidentId}:${role}`;
}

// Keep the exact leased responder on its route helm. Otherwise the squad
// pilot takes over on the frame after traffic disables the miner. The
// ordinary job must still yield its own target for the entire lease.
export function ceresTenderCalloutOwnsFlight(incident, entry, entity) {
  return entry.control?.holder === 'traffic:ceresTenderService' && !!incident
    && incident.tenderWorldRecordId === entry.worldRecordId
    && entry.control.claimedEntityId === entity.id
    && entry.control.claimId === ceresTenderLeaseId(incident, 'tender')
    && (incident.state === 'approach' || incident.state === 'holding' || incident.state === 'repair');
}

export function ceresTenderJobTarget(service, entry, entity, waypoint, binding) {
  if (service && service.tenderWorldRecordId === entry.worldRecordId
    && (service.state === 'succeeded' || service.state === 'failed')) {
    const inbound = ceresTenderLane(entity, null, entry.job.route[0].pos);
    if (inbound) return { pos: waypoint.pos, reach: 2, ready: false, inbound };
  }
  if (binding) {
    const client = binding.targetRef;
    const dx = entity.pos.x - client.pos.x, dz = entity.pos.z - client.pos.z;
    const distance = Math.hypot(dx, dz);
    const standoff = Math.max(binding.spec.standoffWU,
      Math.max(0, entity.radius || 0) + Math.max(0, client.radius || 0) + 12);
    const ux = distance > .0001 ? dx / distance : Math.cos(entity.rot || 0);
    const uz = distance > .0001 ? dz / distance : Math.sin(entity.rot || 0);
    return { pos: { x: client.pos.x + ux * standoff, z: client.pos.z + uz * standoff },
      vel: client.vel, reach: 2 };
  }
  // A missing client still has its authored fallback; no immortal stalled service job.
  return { pos: waypoint.pos, reach: 2 };
}

export function ceresTenderLane(tender, miner, berth) {
  const x = tender.pos.x - yard.x, z = tender.pos.z - yard.z;
  const leg = ([tx, tz], speed, gain = .8) => {
    const dx = tx - x, dz = tz - z;
    const scale = Math.min(gain, speed / Math.max(1, Math.hypot(dx, dz)));
    return { velocity: { x: dx * scale, z: dz * scale }, heading: Math.atan2(dz, dx) };
  };
  if (miner) {
    if (miner.pos.x <= yard.x + 1200) return null;
    if (x < -65 && x > -235 && z > -242 && z < 84) {
      return leg(x > -148 && z > -40 ? BERTH_EXIT : YARD_TURN, z > -100 ? 26 : 42, .85);
    }
    if (x >= -235 && x < 1170 && z < -210 && z > -1040) {
      return leg(x < 720 ? GALLERY : SEAM_TURN, 65);
    }
    return null;
  }
  // After the rescue, give control back to the original short-range
  // service stop only once the tender is through the bend at the yard.
  if (x > 1010 && z > -808) return leg(SEAM_TURN, 65);
  if (x > 850) return leg(GALLERY, 65);
  if (x > -125 && z < -110) return leg(YARD_TURN, 65);
  if (z < -40) return leg(BERTH_EXIT, 34);
  // The borrowed job keeps its clock. Finish the last turn from the west
  // before handing it the next client, even when that clock is already on
  // the following leg. The ordinary service run is east of the berth.
  if (berth && tender.pos.x < berth.x - 1.5) {
    // Ease into the pickup point. Carrying the speed of the straight
    // through this turn makes the resumed weld cut the berth corner.
    return leg([berth.x - yard.x, berth.z - yard.z], 20, .42);
  }
  return null;
}
