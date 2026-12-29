// Temporary display goal, with no effect on E, the Line, autopilot or the
// player's course. A live pilot pulse lights exactly one beacon in a sector.
import { queryTypes } from '../core/entityQuery.js';
import { finiteXZ } from '../core/math.js';
import { PASSAGE_BY_SECTOR } from '../data/flightPassages.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { FUNNEL_RETURN, passageJobFor, SHIFT_START_RADIUS } from '../data/passageJobs.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { VAULT_BY_SECTOR } from '../data/wreckVaults.js';
import { activeRaceMission } from '../systems/racingSteer.js';
import { discoveredPassageSite } from './passageLoadGuidance.js';

const lights = [];
function jobHere(state) {
  const id = state?.world?.currentSectorId;
  if (id === FUNNEL_RETURN.sectorId) return FUNNEL_RETURN;
  return passageJobFor(PASSAGE_BY_SECTOR[id]) || passageJobFor(VAULT_BY_SECTOR[id]);
}

// A charted entrance remains plotted while the pilot works. Use the shift
// title on its own moving marker instead of reusing that old entrance label.
export function isPassageJobTitle(state, label) {
  return !!label && jobHere(state)?.name === label;
}

function sameEntrance(course, site, job) {
  if (!site || course.kind !== 'zone' || course.label !== site.name || course.targetEntityId != null
      || course.missionId || course.courseMissionId || passageJobFor(site) !== job) return false;
  const entry = sectorLocalToGlobalForSector(site.entry, site.sectorId);
  return Math.hypot(entry.x - course.pos?.x, entry.z - course.pos?.z) < 1;
}

function wardHint(d) {
  const speed = d.passagePace === 'quiet' ? 'below 150' : d.passagePace === 'loud' ? '150+' : 'below 150 or 150+';
  return `Deck ${d.passageDeck}/3 · ${speed} m/s`;
}

export function passageJobWaypoint(state, course) {
  const job = jobHere(state);
  if (!job || state.mode !== 'flight' || state.nav?.autopilot?.active || state.nav?.autoTravel
      || state.ui?.docked || state.run?.kind === 'survival' || activeRaceMission(state)) return null;
  const id = state.world.currentSectorId, site = PASSAGE_BY_SECTOR[id];
  if (course && !sameEntrance(course, site, job) && !sameEntrance(course, VAULT_BY_SECTOR[id], job)) return null;
  const pilot = state.entities?.get?.(state.playerId);
  if (!pilot?.alive || !pilot.occupantGeneration) return null;
  const light = queryTypes(state, 'beacon', lights, 'list').find(e => e.data?.passageShift
    && e.data.homeSectorId === id && e.data.passagePilotId === pilot.id
    && e.data.passagePilotLife === pilot.occupantGeneration && e.data.scanLabel === job.name);
  lights.length = 0;
  // Someone who plotted this exact entrance can see how to start the
  // shift after handoff, even if tutorial quieting held the offer toast.
  if (!light && course && !state.player?.tether?.active && !pilot.flags?.docked
      && state.jump?.state !== 'JUMPING'
      && Math.hypot(pilot.pos.x - course.pos.x, pilot.pos.z - course.pos.z) <= SHIFT_START_RADIUS) {
    const pulse = resolveActionLabel(state, 'scanPulse', { empty: 'Scan' });
    return { ...course, reason: `${pulse} start ${job.name}` };
  }
  if (!light || !finiteXZ(light.pos) || state.entities.get(light.id) !== light) return null;
  let mark = light;
  const d = light.data;
  const cargo = d.passagePickupId == null ? null : state.entities.get(d.passagePickupId);
  const pickup = cargo && cargo.occupantGeneration === d.passagePickupLife && discoveredPassageSite(state, cargo);
  if (pickup && passageJobFor(pickup) === job) mark = cargo;
  const action = mark !== light ? `${resolveActionLabel(state, 'tether')} latch ${pickup.load[4]}`
    : id === 'sector_nereid_shoal' ? `${resolveActionLabel(state, 'scanPulse')} pulse inside gold`
    : id === 'sector_io_reach' ? wardHint(d)
    : d.vaultHint ? d.vaultHint
    : id === 'sector_pallas_drift' ? 'Find the hopper inside the spiral'
    : id === FUNNEL_RETURN.sectorId ? d.funnelHint
    : id === 'sector_eris_margin' ? `${resolveActionLabel(state, 'tether')} cut slack inside gold`
    : id === 'sector_phoebe_echo' ? 'Strike any drum with the load'
    : id === 'sector_hyperion_cut' ? 'Throw a weight through gold' : 'Hold the tow inside gold';
  return {
    kind: 'passage-shift', label: job.name, reason: action, sectorId: id,
    presentationEntityId: mark.id, presentationEntityGeneration: mark.occupantGeneration,
    pos: { x: mark.pos.x, z: mark.pos.z },
  };
}
