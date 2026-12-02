// Headless adapter for the flight HUD and station controls used by the first job.
// The sim still owns approach, admission, job acceptance and settlement.
import { resolveDockDeny } from '../../core/dockAccess.js';
import { createDockIntent } from '../../core/dockIntent.js';
import { laneInputWrite } from '../../core/simLaneCommands.js';
import { LANE_HELIOS_CERES } from '../../data/travelLaneRoutes.js';
import { berthAnchorFor, berthOfferStation, stationDisplayName } from '../../ui/berthOffer.js';
import { commitDockedUiState } from '../../ui/dockStateCommit.js';
import { buildSystemModel, emitGalaxyMapPrimaryAction, resolveGalaxyMapPrimaryAction } from '../../ui/galaxyMap.js';
import { boardLeadOfferId, missionDossierReadiness } from '../../ui/station/screens/contracts.js';
import { commitStationUndock } from '../../ui/station/stationHubModel.js';

const HELIOS = 'station_helios';
const NO_FLIGHT_INPUT = { keys: new Set(), fire: false };
const GATE_STALL_SECONDS = 7;
const GATE_PROGRESS_WU = 60;

function flyGateByHand(player, gate, inRange) {
  const dx = gate.x - player.pos.x;
  const dz = gate.z - player.pos.z;
  const distance = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx) - player.heading;
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const approachSpeed = Math.max(22, Math.min(170, (distance - 35) * 0.45));
  const keys = new Set();
  if (inRange || speed > approachSpeed || (speed > 65 && Math.abs(turn) > 0.9)) keys.add('KeyX');
  if (!inRange) {
    if (turn > 0.12) keys.add('KeyD');
    else if (turn < -0.12) keys.add('KeyA');
    if (!keys.has('KeyX') && Math.abs(turn) < 0.55) keys.add('KeyW');
  }
  return { keys, aim: { x: gate.x, z: gate.z }, fire: false };
}

export function createAdventureFirstHour({ state, bus }) {
  const milestones = {};
  const note = (key) => { milestones[key] ??= state.simTime; };
  const ambushIds = new Set();
  let dockPrompt = null;
  let requestedOffer = null;
  let acceptedJobId = null;
  let gateApproach = null;
  let nextBerthPress = 0;
  const off = [
    bus.on('dock:range', ({ stationId, shipId, inRange }) => {
      if (shipId !== state.playerId) return;
      if (inRange) dockPrompt = stationId;
      else if (dockPrompt === stationId) dockPrompt = null;
    }),
    bus.on('dock:committed', ({ stationId }) => {
      if (stationId === HELIOS) note('heliosDock');
    }),
    bus.on('mission:accepted', ({ missionId, sourceOfferId }) => {
      if (requestedOffer == null || sourceOfferId !== requestedOffer.id || missionId == null) return;
      acceptedJobId = missionId;
      note('jobAccepted');
    }),
    bus.on('lane:disrupted', ({ laneId, encounterId }) => {
      // Published after the lane owner successfully requests its authored encounter.
      if (laneId === LANE_HELIOS_CERES.id && encounterId != null && milestones.jobUndock != null) {
        ambushIds.add(encounterId);
      }
    }),
    bus.on('encounter:resolved', ({ shape, encounterId, outcome }) => {
      if (shape !== LANE_HELIOS_CERES.ambushShapeId || !ambushIds.delete(encounterId)) return;
      if (outcome === 'cleared') note('ambushCleared');
    }),
    bus.on('mission:completed', ({ missionId, rewardCr }) => {
      if (milestones.ambushCleared != null && missionId === acceptedJobId && rewardCr > 0) note('payout');
    }),
  ];

  function pressBerth(player, stationId) {
    const berth = berthOfferStation(state)?.station;
    if (berth?.data?.stationId !== stationId) return false;
    const fix = berthAnchorFor(berth, player) || berth.pos;
    bus.emit('ui:setCourse', {
      pos: { x: fix.x, z: fix.z }, targetEntityId: berth.id, label: stationDisplayName(berth),
      waypointKind: 'local', autopilot: true, berthAutopilot: true, berthStationId: stationId,
    });
    return true;
  }

  function pressDock(player, stationId) {
    const attempt = createDockIntent(state, { stationId }, player);
    bus.emit('dock:attempt', attempt);
    if (resolveDockDeny(state, stationId)) return;
    bus.emit('dock:docked', attempt);
    // uiRoot normally commits this receipt and presents the station surface. The headless host
    // reuses that commit without the fade or DOM, then reads the same board rows as the player.
    commitDockedUiState(state, attempt, bus);
  }

  function useStationControls() {
    if (state.ui.dockedStationId !== HELIOS) return;
    if (milestones.jobAccepted != null) {
      commitStationUndock(bus, { source: 'undock', intent: 'explicit', held: true });
      laneInputWrite(state, 'ui.docked', false);
      laneInputWrite(state, 'ui.dockedStationId', null);
      note('jobUndock');
      return;
    }
    const posted = state.missions?.boards?.[HELIOS]?.slots;
    const offers = Array.isArray(posted) ? posted.filter(Boolean) : [];
    const id = boardLeadOfferId(offers, state);
    const offer = id && offers.find(row => String(row.id) === id);
    if (!offer || requestedOffer?.id === offer.id || !missionDossierReadiness(offer, state).canAccept) return;
    requestedOffer = offer;
    bus.emit('ui:acceptMission', { missionId: offer.id });
  }

  function travelToJob(player, pilot) {
    if (!requestedOffer?.destStationId || !requestedOffer.destSectorId) return null;
    const stationId = requestedOffer.destStationId;
    const destination = requestedOffer.destSectorId;
    const here = state.world?.currentSectorId;
    const jump = state.jump?.state;
    if (jump === 'CHARGING' || jump === 'JUMPING') return NO_FLIGHT_INPUT;
    if (state.simTime < nextBerthPress) {
      if (here !== destination && gateApproach?.manual) {
        return flyGateByHand(pilot, gateApproach.gate, gateApproach.inRange);
      }
      return NO_FLIGHT_INPUT;
    }
    nextBerthPress = state.simTime + 1;

    if (here === destination) {
      if (dockPrompt === stationId) pressDock(player, stationId);
      else if (state.nav?.autopilot?.active !== true) pressBerth(player, stationId);
      return NO_FLIGHT_INPUT;
    }

    const gate = buildSystemModel(state, here).points.find(point => point.kind === 'gate'
      && point.entityId != null && point.targetSectorId === destination);
    if (!gate) {
      gateApproach = null;
      return NO_FLIGHT_INPUT;
    }
    const action = resolveGalaxyMapPrimaryAction(state, gate);
    const autopilot = state.nav?.autopilot;
    const onGateCourse = autopilot?.active === true && autopilot.targetEntityId === gate.entityId;
    const distance = Math.hypot(gate.x - pilot.pos.x, gate.z - pilot.pos.z);
    if (gateApproach?.gate.entityId !== gate.entityId) {
      gateApproach = { gate, distance, advancedAt: state.simTime, manual: false, inRange: false };
    }
    gateApproach.gate = gate;
    gateApproach.inRange = action?.kind === 'jump';
    if (distance < gateApproach.distance - GATE_PROGRESS_WU || autopilot?.status !== 'avoiding') {
      gateApproach.distance = distance;
      gateApproach.advancedAt = state.simTime;
    }
    // Obstacle avoidance can keep circling the gate outside the lane. Take the helm when
    // the HUD has shown avoidance without useful closing distance for several seconds.
    const tookHelm = !gateApproach.manual && onGateCourse && autopilot.status === 'avoiding'
      && state.simTime - gateApproach.advancedAt >= GATE_STALL_SECONDS;
    if (tookHelm) {
      gateApproach.manual = true;
    }
    if (gateApproach.inRange && milestones.ambushCleared != null) {
      emitGalaxyMapPrimaryAction(bus, action);
      return NO_FLIGHT_INPUT;
    }
    if (gateApproach.manual) {
      const intent = flyGateByHand(pilot, gate, gateApproach.inRange);
      if (tookHelm) intent.log = `taking the helm to approach ${gate.name}`;
      return intent;
    }
    if (action?.kind === 'waypoint' && !onGateCourse) emitGalaxyMapPrimaryAction(bus, action);
    return NO_FLIGHT_INPUT;
  }

  return {
    milestones,
    controls(snapshot) {
      if (!snapshot.player?.alive || snapshot.hud.mode !== 'flight') return null;
      if (snapshot.hud.docked) {
        useStationControls();
        return NO_FLIGHT_INPUT;
      }
      note('initialUndock');
      if (milestones.beacon == null && snapshot.bodies.some(body => body.type === 'beacon'
        && Math.hypot(body.pos.x - snapshot.player.pos.x, body.pos.z - snapshot.player.pos.z) <= 140)) {
        note('beacon');
      }
      const player = state.entities.get(state.playerId);
      if (milestones.jobUndock != null) {
        if (ambushIds.size && snapshot.hostiles.length) return null;
        return travelToJob(player, snapshot.player);
      }
      if (milestones.heliosDock != null || snapshot.hud.tetherActive) return null;
      if (dockPrompt === HELIOS) {
        if (state.simTime >= nextBerthPress) {
          nextBerthPress = state.simTime + 1;
          pressDock(player, HELIOS);
        }
        return NO_FLIGHT_INPUT;
      }
      if (state.nav?.autopilot?.active === true) return NO_FLIGHT_INPUT;
      const target = state.entities.get(snapshot.nav?.targetEntityId);
      const heliosObjective = target?.data?.stationId === HELIOS || /helios|berth/i.test(snapshot.nav?.label || '');
      if (heliosObjective && state.simTime >= nextBerthPress && pressBerth(player, HELIOS)) {
        nextBerthPress = state.simTime + 1;
        return NO_FLIGHT_INPUT;
      }
      return null;
    },
    dispose() { for (const unsubscribe of off) unsubscribe(); },
  };
}
