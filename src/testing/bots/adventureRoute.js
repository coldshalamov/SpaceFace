// Headless adapter for the flight HUD and station controls used by the first job.
// The sim still owns approach, admission, job acceptance and settlement.
import { solveLeadAngle } from '../../combat/leadAngle.js';
import { concealedFromPlayer, LAST_KNOWN_TTL_S } from '../../combat/targetIdentity.js';
import { resolveDockDeny } from '../../core/dockAccess.js';
import { createDockIntent } from '../../core/dockIntent.js';
import { presentationAllowsTargetLock } from '../../core/presentationAdmission.js';
import { laneInputWrite } from '../../core/simLaneCommands.js';
import { CONTACT_HAIL_RANGE } from '../../data/contactHailConstants.js';
import { LANE_HELIOS_CERES } from '../../data/travelLaneRoutes.js';
import { SHIPPED_WEAPONS } from '../../data/weapons.js';
import { berthAnchorFor, berthOfferStation, stationDisplayName } from '../../ui/berthOffer.js';
import { commitDockedUiState } from '../../ui/dockStateCommit.js';
import { buildSystemModel, emitGalaxyMapPrimaryAction, resolveGalaxyMapPrimaryAction } from '../../ui/chart/chartScreen.js';
import { boardLeadOfferId, missionDossierReadiness } from '../../ui/station/screens/contracts.js';
import { commitStationUndock } from '../../ui/station/stationHubModel.js';
import { WARM_CARGO_SOURCE } from '../../ui/station/stationMissionModel.js';

const HELIOS = 'station_helios';
const NO_FLIGHT_INPUT = { keys: new Set(), fire: false };
const GATE_STALL_SECONDS = 7;
const GATE_PROGRESS_WU = 60;
const GATE_MIN_APPROACH_SPEED = 22;
const AMBUSH_LINE_SECONDS = 8;
const LINE_RELEASE_RETRY_SECONDS = 0.75;
const STARTER_PULSE = SHIPPED_WEAPONS.find(weapon => weapon.id === 'wpn_pulse_laser_s');
const MANUAL_ALIGNMENT_RAD = 0.32;
const AMBUSH_SEARCH_ARRIVAL_WU = 80;

function manualHelmKeys(turn, brake, advance) {
  const keys = new Set();
  if (brake) keys.add('KeyX');
  // The default Helm Assist scheme uses A/D to strafe. Its steering arrows yaw when
  // coasting and strafe under forward thrust, so turn first, then release the arrow.
  if (Math.abs(turn) > MANUAL_ALIGNMENT_RAD) keys.add(turn > 0 ? 'ArrowRight' : 'ArrowLeft');
  else if (!brake && advance) keys.add('KeyW');
  return keys;
}

function nearestFightContact(state, snapshot) {
  let contact = null;
  let nearest = CONTACT_HAIL_RANGE;
  for (const hostile of snapshot.hostiles) {
    const distance = Math.hypot(hostile.pos.x - snapshot.player.pos.x, hostile.pos.z - snapshot.player.pos.z);
    if (distance > nearest) continue;
    const body = state.entities.get(hostile.id);
    if (!presentationAllowsTargetLock(body, state) || concealedFromPlayer(state, body)) continue;
    nearest = distance;
    contact = hostile;
  }
  return contact;
}

function flyGunPass(player, target, classicAim) {
  const dx = target.pos.x - player.pos.x;
  const dz = target.pos.z - player.pos.z;
  const distance = Math.hypot(dx, dz);
  const range = STARTER_PULSE.range;
  const lead = solveLeadAngle(player, target, STARTER_PULSE.projSpeed);
  const turn = Math.atan2(Math.sin(lead - player.heading), Math.cos(lead - player.heading));
  const closingSpeed = ((player.vel.x - target.vel.x) * dx + (player.vel.z - target.vel.z) * dz)
    / Math.max(1, distance);
  const preferredRange = range * 0.55;
  const approachSpeed = Math.max(0, Math.min(130, distance - preferredRange));
  return {
    keys: manualHelmKeys(turn, closingSpeed > approachSpeed + 20, distance > preferredRange),
    aim: { x: player.pos.x + Math.cos(lead) * distance, z: player.pos.z + Math.sin(lead) * distance },
    fire: distance <= range && (!classicAim || Math.abs(turn) <= MANUAL_ALIGNMENT_RAD),
    targetId: target.id,
  };
}

export function createAdventureFirstHour({ state, bus }) {
  const milestones = {};
  const note = (key) => { milestones[key] ??= state.simTime; };
  const ambushIds = new Set();
  let dockPrompt = null;
  let requestedOffer = null;
  let acceptedJobId = null;
  let gateApproach = null;
  let lastManualGateApproach = null;
  let nextBerthPress = 0;
  let ambushCombat = null;
  let firstHaulEncounter = null;
  let lastContactFix = null;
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
      if (laneId === LANE_HELIOS_CERES.id && encounterId != null && milestones.jobUndock != null && !ambushIds.has(encounterId)) {
        ambushIds.add(encounterId);
        lastContactFix = null;
        firstHaulEncounter = { encounterId, startedAt: state.simTime,
          lastContactId: null, lastContactAt: null, noContactSince: null, standDown: null, resolvedAt: null, outcome: null };
      }
    }),
    bus.on('pirateDisengage:triggered', ({ squadId, reason, outcome }) => {
      // This is the producer of the audible break-off or surrender. It describes the squad's
      // stance, while the encounter director still owns the clear receipt.
      if (!ambushIds.has(squadId) || firstHaulEncounter?.encounterId !== squadId
        || (outcome !== 'fled' && outcome !== 'surrendered')) return;
      firstHaulEncounter.standDown ??= { at: state.simTime, reason, outcome };
    }),
    bus.on('encounter:resolved', ({ shape, encounterId, outcome }) => {
      if (shape !== LANE_HELIOS_CERES.ambushShapeId || typeof outcome !== 'string' || !outcome || !ambushIds.delete(encounterId)) return;
      if (firstHaulEncounter?.encounterId === encounterId) {
        firstHaulEncounter.outcome = outcome;
        firstHaulEncounter.resolvedAt = state.simTime;
      }
      if (!ambushIds.size) ambushCombat = null;
      if (outcome === 'cleared') note('ambushCleared');
    }),
    bus.on('mission:completed', ({ missionId, rewardCr }) => {
      if (milestones.ambushCleared != null && missionId === acceptedJobId && rewardCr > 0) note('payout');
    }),
  ];

  function fightAmbush(snapshot, target) {
    const now = snapshot.simTime;
    ambushCombat ??= { lineUntil: now + AMBUSH_LINE_SECONDS, nextRelease: now, switched: false };
    if (now < ambushCombat.lineUntil) return null;

    const classicAim = state.settings?.gameplay?.controlScheme === 'classic';
    const intent = flyGunPass(snapshot.player, target, classicAim);
    if (!ambushCombat.switched) {
      ambushCombat.switched = true;
      intent.log = 'switching to the starter Pulse Laser for the first-haul ambush';
    }
    if (snapshot.hud.tetherActive) {
      intent.fire = false;
      if (now >= ambushCombat.nextRelease) {
        ambushCombat.nextRelease = now + LINE_RELEASE_RETRY_SECONDS;
        intent.verbPress = 'KeyF';
        intent.verb = 'throw';
      }
    }
    return intent;
  }

  function searchLastContact(snapshot) {
    const fix = lastContactFix;
    if (!fix || firstHaulEncounter.standDown || snapshot.simTime - firstHaulEncounter.lastContactAt > LAST_KNOWN_TTL_S) return null;
    const pilot = snapshot.player;
    const dx = fix.x - pilot.pos.x;
    const dz = fix.z - pilot.pos.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= AMBUSH_SEARCH_ARRIVAL_WU) {
      lastContactFix = null;
      return null;
    }
    const angle = Math.atan2(dz, dx) - pilot.heading;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    const speed = Math.hypot(pilot.vel.x, pilot.vel.z);
    const brake = (speed > 65 && Math.abs(turn) > 0.9) || speed > Math.max(65, distance * 0.6);
    const intent = { keys: manualHelmKeys(turn, brake, true), aim: fix, fire: false };
    if (snapshot.simTime === firstHaulEncounter.noContactSince) intent.log = 'searching the last seen first-haul contact';
    return intent;
  }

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
    // This route flies the Helios -> Ceres Ice Volatiles haul and its lane ambush. A New Game's
    // board leads with the pilot's own starter job (a mining cut), so the haul is taken by its
    // source; the board's lead is the fallback for a board that does not post it.
    const haul = offers.find(row => row.source === WARM_CARGO_SOURCE);
    const id = haul ? String(haul.id) : boardLeadOfferId(offers, state);
    const offer = id && offers.find(row => String(row.id) === id);
    if (!offer || requestedOffer?.id === offer.id || !missionDossierReadiness(offer, state).canAccept) return;
    requestedOffer = offer;
    bus.emit('ui:acceptMission', { missionId: offer.id });
  }

  function flyGateByHand(snapshot, gate, inRange) {
    const pilot = snapshot.player;
    const dx = gate.x - pilot.pos.x;
    const dz = gate.z - pilot.pos.z;
    const distance = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx) - pilot.heading;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    const speed = Math.hypot(pilot.vel.x, pilot.vel.z);
    const courseLength = Math.max(1, distance);
    const closingSpeed = (pilot.vel.x * dx + pilot.vel.z * dz) / courseLength;
    const lateralSpeed = Math.abs(pilot.vel.x * dz - pilot.vel.z * dx) / courseLength;
    const offCourse = Math.max(lateralSpeed, -closingSpeed) > Math.max(GATE_MIN_APPROACH_SPEED, closingSpeed);
    const approachSpeed = Math.max(GATE_MIN_APPROACH_SPEED, Math.min(170, (distance - 35) * 0.45));
    const brake = speed > approachSpeed || offCourse || (speed > 65 && Math.abs(turn) > 0.9);
    const keys = inRange ? new Set(['KeyX']) : manualHelmKeys(turn, brake, true);
    const aim = { x: gate.x, z: gate.z };

    // Keep one receipt using this tick's public snapshot and the control already computed.
    const observation = lastManualGateApproach ??= {};
    observation.simTime = snapshot.simTime;
    observation.pos = pilot.pos;
    observation.vel = pilot.vel;
    observation.heading = pilot.heading;
    observation.gateEntityId = gate.entityId;
    observation.gatePosition = aim;
    observation.distance = distance;
    observation.inRange = inRange;
    observation.course = snapshot.nav;
    observation.turnErrorRad = turn;
    observation.closingSpeed = closingSpeed;
    observation.lateralSpeed = lateralSpeed;
    observation.requestedKeys = keys;
    return { keys, aim, fire: false };
  }

  function travelToJob(player, snapshot) {
    if (!requestedOffer?.destStationId || !requestedOffer.destSectorId) return null;
    const stationId = requestedOffer.destStationId;
    const destination = requestedOffer.destSectorId;
    const here = state.world?.currentSectorId;
    const jump = state.jump?.state;
    if (jump === 'CHARGING' || jump === 'JUMPING') return NO_FLIGHT_INPUT;
    if (state.simTime < nextBerthPress) {
      if (here !== destination && gateApproach?.manual) {
        return flyGateByHand(snapshot, gateApproach.gate, gateApproach.inRange);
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
    const distance = Math.hypot(gate.x - snapshot.player.pos.x, gate.z - snapshot.player.pos.z);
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
      const intent = flyGateByHand(snapshot, gate, gateApproach.inRange);
      if (tookHelm) intent.log = `taking the helm to approach ${gate.name}`;
      return intent;
    }
    if (action?.kind === 'waypoint' && !onGateCourse) emitGalaxyMapPrimaryAction(bus, action);
    return NO_FLIGHT_INPUT;
  }

  return {
    milestones,
    get firstHaulEncounter() {
      if (!firstHaulEncounter) return null;
      const { standDown } = firstHaulEncounter;
      return { ...firstHaulEncounter, standDown: standDown && { ...standDown } };
    },
    get failureReason() {
      // The lane has already fired this authored encounter. A terminal escape/abort cannot
      // acquire a new target or satisfy the clear gate by waiting longer in this run.
      const outcome = firstHaulEncounter?.outcome;
      if (outcome == null || milestones.ambushCleared != null || ambushIds.size) return null;
      return `first-haul-${outcome.replace(/[:_]/g, '-')}`;
    },
    get lastManualGateApproach() {
      return lastManualGateApproach && {
        ...lastManualGateApproach,
        requestedKeys: [...lastManualGateApproach.requestedKeys],
      };
    },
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
        const contact = ambushIds.size ? nearestFightContact(state, snapshot) : null;
        if (firstHaulEncounter && ambushIds.has(firstHaulEncounter.encounterId)) {
          if (contact) {
            firstHaulEncounter.lastContactId = contact.id;
            firstHaulEncounter.lastContactAt = snapshot.simTime;
            firstHaulEncounter.noContactSince = null;
            lastContactFix = contact.pos;
          } else {
            firstHaulEncounter.noContactSince ??= snapshot.simTime;
            const search = searchLastContact(snapshot);
            if (search) return search;
          }
        }
        if (contact) return fightAmbush(snapshot, contact);
        return travelToJob(player, snapshot);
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
