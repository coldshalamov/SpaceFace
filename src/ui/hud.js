// Flight HUD (ARCHITECTURE §5.5, design spec "HUD LAYOUT") — always-mounted flight overlay.
//
// Layout:
//   bottom-left   : ORRERY hull / shield / armour / energy / heat / speed / ordnance Cluster
//   bottom-right  : flight minimap (chart/chartMinimap.js) with target panel (targetPanel.js) above it
//   top-center    : alert queue (alerts.js renders into #alerts directly)
//   top-right     : active objective line + off-screen objective arrow
//
// Update split (§5.5):
//   - frame path: cheap local transforms/classes only.
//   - numerics via textContent @10Hz.
//   - compositor-heavy overlays use explicit time cadences instead of implicit per-frame work.
//   - lists and contextual cargo panels rebuild only on their data events.
//
// The HUD READS state for display and never mutates sim state (§5, §0.6).

import { drawnBodyForId } from './line/model.js';
import { LINE_ENVELOPE } from '../core/constraints/masslineController.js';
import { lineBodyMassT, lineRelationWord } from './lineRelation.js';
import { adventureSenseFor, mirrorAdventureSense } from '../ai/adventureSenses.js';
import { doctrineDangerTellEnds, doctrineTellPresentationTick, isDoctrineDangerTellEnd, isRequiredDoctrineDangerTell, resolveDoctrineDangerTellSource } from '../runtime/requiredCombatOutcomes.js';
import { createFlightMinimap } from './chart/chartMinimap.js';
import { installMapParityBridge } from './map/mapParityBridge.js';
import { mountIonStormHud } from './ionStormHud.js';
import { mountTravelVectorHud } from './travelVectorHud.js';
import { createTargetPanel, projectHudContact, targetDisplayName, authoredSiteRosterDetail, isWorldSiteWorkTarget as isWorldSiteWorkTargetEntity } from './targetPanel.js';
import { createFloatingText } from './floatingText.js';
import { AVOID_SELECTORS, afterLayout, createAvoidRects, flightWarningByState, invalidateAvoidRects, setHudGeometry } from './hudAvoidRects.js';
import { createHudGeometry } from './hudGeometry.js';
import { avoidSelectedTargetObstacles, GOAL_EDGE_LABEL_MAX_WIDTH, placeGoalEdgeMarker, resolveObjectiveEdgePlacement, TARGET_EDGE_LABEL_MAX_WIDTH } from './hudEdgeMarkerPlacement.js';
export { avoidSelectedTargetObstacles };
import {
  setAttr,
  clearAttr,
  setDataEdge,
  setClass,
  setCssVar,
  setDisplay,
  setHidden,
  setHudScreenTransform,
  setLagTranslate,
  setOpacity,
  setScaleX,
  setStyle,
  setText,
  setTitle,
} from './kit/bind.js';
import { ownListener } from './kit/listeners.js';
import { HUD_RATES } from './hudRates.js';
import { createFrameTaskScheduler } from '../core/pacedSlice.js';
import { seatPhoneTell, tellBlockerRect } from './phoneTellSeat.js';
import { createDamageIndicators } from './damageIndicators.js';
import { createKillFeed, killFeedSentence } from './killFeed.js';
import { bindProgressionReceipts } from './progressionReceipts.js';
import { buildReducedMotionContactCue } from './reducedMotionInformation.js';
import { createHudMeta, HUD_META_CSS } from './hudMeta.js';
import { icon } from './station/icons.js';
import { glyphSvg, hasGlyph } from './glyphs.js';
import { suspicionLineText, wantedAlertText, wantedKindText } from './wantedReason.js';
import { formatCount } from './numberFormat.js';
import { COMMODITY_BY_ID } from '../data/commodities.js';
import { successfulPickupAmount } from '../core/pickupAcceptance.js';
import { laneInputWrite } from '../core/simLaneCommands.js';
import { laneWriteSetting } from '../core/simLaneSharedCommands.js';
import { SECTORS, SECTOR_NAME_BY_ID } from '../data/sectors.js';
import { STORY_BEATS } from '../data/missions.js';
import { CONTRACT_47A_B0_TAG } from '../systems/missionShared.js';
import { CINDER_TAG, isCinderObjectiveContact } from '../missions/cinderRoute.js';
import { PERSISTENT_CARGO } from '../data/narrative.js';
import { SHIPS } from '../data/ships.js';
import { formatDistance, travelFromPose } from './units.js';
import { BINDINGS, getPromptDevice, promptLabel } from './bindings.js';
import { plottedRouteEngageTeach, episodeRingMarkers } from './chart/chartObjective.js';
import { resolveEpisodeGoal } from './mapAuthority.js';
import { coreText } from './localizedCoreCopy.js';
import { localizeText } from '../localization/sourceText.js';
import { journeyActForBeat, journeyActLabel, journeyActStoryClosed, journeyActTrackerLabel } from '../data/journeyActs.js';
import { VENUE_SECTOR_ID as COUNTERWEIGHT_SECTOR_ID } from '../features/counterweightCircuit/definition.js';
import { isRunSealed } from '../core/runSeal.js';
import { SEMANTIC_PALETTE, getMotionReduced, getFlashReduced } from './accessibility.js';
import { enemyMindTell } from '../presentation/enemyMindTells.js';
import { resolvePlottedSeamWorkpoint, resolveObjectiveGatePresentation, resolveCrossSectorGateFix } from './navigationWaypoint.js';
import { createVisorDockCue } from './orrery/visorDockCue.js';
import { flightGuidanceKey, projectFlightGuidance, refreshFlightPose, stationDisplayName } from './berthOffer.js';
import { createFlightHelm, noteUndockForBerthOffer } from './flightHelm.js';
import { createCargoBag } from './cargoBag.js';
import { crackerRunEntryGuidance } from './crackerRunGuidance.js';
import { objectiveIsOffSector } from './objectiveSector.js';
import { contactThreatTier, contactStateWord, isHostileToPlayer, isWreckLike, wreckScanned } from '../systems/scanner.js';
import { livingWorkStatusText } from '../data/contactHail.js';
import { fuelReserveWarning } from './fuelReserveWarning.js';
import { liveFlightStopDistance } from './panels/massDelta.js';
import { verbAcceptsType } from '../data/interactionDescriptorCatalog.js';
import { entityIndexMarked, entityIndexReady } from '../core/entityIndexRead.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { contactCensus } from './contactCensus.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { presentationAllowsTargetLock } from '../core/presentationAdmission.js';
import { objectiveText } from './sim/missionRecap.js';
import { adventureDecisionHudLine } from './adventureDecisions.js';
import { mountOrreryCluster } from './orrery/hudAdapter.js';
import { championNameplateFor } from './hudBrackets.js';
import { createForkInstrument } from './forkInstrument.js';
// FB-012 — the flight HUD mounts the stunt callout layer, so a wrecking ball, a clothesline or
// a tow kill is NAMED in adventure too, not only inside a Crucible run. The layer self-gates:
// its quiet path renders nothing and drops its frame listener when there is nothing to say.
import { ensureStuntCallout, releaseStuntCallout } from './stuntCallout.js';
import { ensureFirstBeatCentre, releaseFirstBeatCentre } from './firstBeatCentre.js';
import { settle as kitSettle, cue as kitCue, reducedMotion as kitReducedMotion } from './kit/index.js';
import { createThreatHalo } from './threatHalo.js';
import { inSwarmRun, isSwarmGlass, isSwarmHudActive } from './swarmGlass.js';
import { fightGlassOn, RANGE_PIP_CLOSING_FAST, gunRangeWu, ropeReachWu, rangePipCount } from './fightGlass.js';
import { readPresentedWorldPosition } from '../render/objectHoverFeedback.js';
import { createScreenProjectionMemo, clampSelectedTargetMarkerY, flightBearingAngle, resolveFlightEdgePlacement, resolveSelectedTargetMarker, resolveTargetEdgeLockClass } from './flightViewProjection.js';
import { flightViewYaw } from '../systems/racingSteer.js';
import {
  createObjectiveRecall,
  rememberObjective,
  dismissObjective,
  recallObjective,
  objectiveVisible,
} from './objectiveRecall.js';
import {
  createTargetTruth, projectTargetTruth, SELECTION_STATUS, TARGET_REASON,
} from '../combat/targetTruth.js';
import { classifyContact, contactMark, gunLineDenial, isSurrenderedContact } from '../combat/contactClassifier.js';
import { confirm } from './confirm.js';
import { calculateHoldWorth } from './market/tradeLogic.js';
import { createHudDragController } from './hudLayout.js';
import {
  MAX_GRAVITY_MARK_OVERLAYS,
} from './gravityMarkOverlay.js';
import {
  fillActiveMassCouplingTargets,
  MAX_MOMENTUM_SINK_OVERLAYS,
  momentumSinkAttribution,
} from './momentumSinkOverlay.js';
import { MOMENTUM_SINK_STATUS_ID } from '../data/combatDefs.js';
import {
  buildCorridorOpeningWaypoint,
} from '../missions/corridorOpeningReadModel.js';
import {
  admitReceipt,
  contactRosterExpanded,
  formatRosterCount,
  hudJobFromState,
  resolveHudAttention,
  createHudQuietTracker,
  resolveHudQuiet,
  resolveHudTimeStop,
  markFirstUseHint,
  noteFirstWantedMark,
  shouldShowFirstUseHint,
  flightInstrumentRects,
  bingoFuelLine,
  awardOutranked,
  clearAwardLight,
  createAwardLight,
  noteAward,
  stepAwardLight,
  struckSide,
  masslineEnvelopeReading,
  masslineInstrumentReadout,
  masslineInstrumentVisible,
  openingInstructionSolo,
  alertVoiceChannel,
  receiptLaneRect,
  resolveVoiceSeat,
  HUD_ATTENTION_HULL_HIT_WINDOW_S,
} from './hudAttention.js';
import { getStage } from './stage.js';
import { counted, pluralWord } from './numberFormat.js';
import { verbChipKey } from './controlPrompts.js';
import { taughtLatchKey } from '../onboarding/verbSpeech.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';
import { requestUiFrame } from './uiFrameClock.js';
import { createMarkerCanvas, paintFlightMarkers, masslineMarkRecord } from './markerCanvas.js';
import {
  createHudLeanInputs, createHudLeanView, captureHudLeanInputs,
  HUD_FAMILY, HUD_SLOT, HUD_QUANTA, HUD_MISSING, quantiseHudInput,
} from './hudLeanInputs.js';
import { heldPower } from '../systems/powerVerbs.js';
import { flightClusterLive } from './orrery/flightCluster.js';


// FH2-HEAVY-HOLD: the nearest solid the overrun read measures against — a jump gate
// or a rock, by surface distance (centre distance less both radii, the same clearance
// flightTelemetry's canStopBeforeContact compares). Indexed lanes when the entity
// index is ready; the master list filtered by the same predicates otherwise.
export function nearestGateOrRock(state, p, closingOnly = false) {
  if (!state || !p || !p.pos) return null;
  const px = Number(p.pos.x) || 0;
  const pz = Number(p.pos.z) || 0;
  const ownR = Number.isFinite(p.radius) ? p.radius : 0;
  let best = null;
  const consider = (e, label) => {
    if (!e || e.alive === false || !e.pos) return;
    const dx = (Number(e.pos.x) || 0) - px;
    const dz = (Number(e.pos.z) || 0) - pz;
    // The radial component of relative velocity gives the direction of the
    // range change immediately, even for moving rocks or a new nearest body.
    if (closingOnly) {
      const vx = (p.vel?.x || 0) - (e.vel?.x || 0);
      const vz = (p.vel?.z || 0) - (e.vel?.z || 0);
      if (dx * vx + dz * vz <= 0) return;
    }
    const gap = Math.max(0, Math.hypot(dx, dz) - ownR - (Number.isFinite(e.radius) ? e.radius : 0));
    if (!best || gap < best.distance) best = { label, distance: gap, id: e.id };
  };
  for (const e of indexedTypeScan(state, 'asteroids')) {
    if (e && e.type === 'asteroid') consider(e, 'rock');
  }
  for (const e of indexedTypeScan(state, 'gates')) {
    if (e && (e.type === 'gate' || (e.data && e.data.isGate))) consider(e, 'gate');
  }
  return best;
}

/**
 * The heavy-hold tell, without words: the id of the nearest closing gate or rock your live
 * stop no longer fits before, else null. No figure prints (no units in a fight); the arrow
 * already pointing at that body turns red instead (FX-HUD-FIGHT-TIER). Null whenever the stop
 * fits or cannot be read, so a light ship or an open lane changes nothing.
 */
export function overrunHazardId(state, p) {
  if (!state || !p) return null;
  const stop = liveFlightStopDistance(p, state);
  if (!(stop > 0)) return null;
  const hazard = nearestGateOrRock(state, p, true);
  return hazard && stop > hazard.distance && hazard.id != null ? hazard.id : null;
}

// ---- Aerospace Optical G-Lag & G-LOC simulation helpers (Blueprint Category D) ----
// True when #sf-visor-utility-row is actually painted: desktop flight at >=1100x580. Mirrors the
// media rule in orrery/visorHudSkin.js that sets the row to display:none below that size.
export function visorUtilityRowShown(doc, win) {
  if (doc?.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1') return false;
  const w = Number(win?.innerWidth), h = Number(win?.innerHeight);
  if (!(w > 0 && h > 0)) return true;
  return w >= 1100 && h >= 580;
}

export function stepHudGLagSpring(spring, targetX, targetY, dt, reducedMotion = false) {
  if (!spring) return { x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0 };
  if (reducedMotion) {
    spring.x = 0;
    spring.y = 0;
    spring.vx = 0;
    spring.vy = 0;
    spring.targetX = 0;
    spring.targetY = 0;
    return spring;
  }
  const clampedDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
  spring.targetX = targetX;
  spring.targetY = targetY;

  // 2nd-order damped spring: wn = 22 rad/s, zeta = 0.78
  const wn = 22;
  const zeta = 0.78;
  const k = wn * wn;
  const c = 2 * zeta * wn;

  const fx = -k * (spring.x - targetX) - c * spring.vx;
  const fy = -k * (spring.y - targetY) - c * spring.vy;

  spring.vx += fx * clampedDt;
  spring.vy += fy * clampedDt;
  spring.x += spring.vx * clampedDt;
  spring.y += spring.vy * clampedDt;

  if (Math.abs(targetX) < 0.02 && Math.abs(targetY) < 0.02 &&
      Math.abs(spring.x) < 0.02 && Math.abs(spring.y) < 0.02 &&
      Math.abs(spring.vx) < 0.05 && Math.abs(spring.vy) < 0.05) {
    spring.x = 0;
    spring.y = 0;
    spring.vx = 0;
    spring.vy = 0;
  }
  return spring;
}

export function calculateHudGLagTarget(player, dt, lastVel, isBoosting = false) {
  if (!player) return { x: 0, y: 0 };
  const curVelX = Number.isFinite(player.vel?.x) ? player.vel.x : 0;
  const curVelZ = Number.isFinite(player.vel?.z) ? player.vel.z : 0;
  const lastVx = lastVel ? (Number.isFinite(lastVel.x) ? lastVel.x : curVelX) : curVelX;
  const lastVz = lastVel ? (Number.isFinite(lastVel.z) ? lastVel.z : curVelZ) : curVelZ;
  const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

  const accelX = (curVelX - lastVx) / safeDt;
  const accelZ = (curVelZ - lastVz) / safeDt;

  let angVel = 0;
  if (Number.isFinite(player.angVel)) {
    angVel = player.angVel;
  } else if (Number.isFinite(player.angularVelocity)) {
    angVel = player.angularVelocity;
  }

  // Linear accel: +X world (right) -> -X target (left lag)
  // Linear accel: +Z world (up/forward) -> +Y target (downward lag)
  // Angular vel: turning right (+yaw) -> -X target (left lag)
  const boostBonus = isBoosting ? 2.2 : 0;
  let tx = -accelX * 0.022 - angVel * 1.15;
  let ty = (accelZ + boostBonus) * 0.022;

  // Clamp to max bounds: 1.0 - 5.5 px
  tx = Math.max(-5.5, Math.min(5.5, tx));
  ty = Math.max(-5.5, Math.min(5.5, ty));

  return { x: tx, y: ty };
}

export function calculateGLocIntensity(sustainedTime) {
  if (!Number.isFinite(sustainedTime) || sustainedTime <= 0.6) return 0;
  return Math.min(1.0, (sustainedTime - 0.6) / 1.2);
}

// Max-rate = turning at >=75% of the hull's OWN derived yaw ceiling (the old absolute 2.2 rad/s bar
// was ~75% of the mid fleet hull's ~2.9 rad/s ceiling); boost lowers the bar to 48% of ceiling,
// today's 1.4/2.2 ratio. A missing/zero ceiling fails closed — an unknown hull never fakes the read.
export function isSustainedMaxRateTurn(turnRate, turnCeiling, isBoosting = false) {
  if (!Number.isFinite(turnRate) || !Number.isFinite(turnCeiling) || turnCeiling <= 0) return false;
  return turnRate > turnCeiling * (isBoosting ? 0.48 : 0.75);
}

// ── Mission tracker helpers ──────────────────────────────────────────────────────────────────
const MT_STATION_BY_ID = new Map();
const MT_REFUEL_STATION_IDS = new Set();
for (const sec of SECTORS) {
  for (const st of sec.stations || []) {
    MT_STATION_BY_ID.set(st.id, st.name);
    if (Array.isArray(st.services) && st.services.includes('refuel')) MT_REFUEL_STATION_IDS.add(st.id);
  }
}

// SHIFT-15: the nearest refuel berth the HUD already knows — live entityIndex station
// lanes intersected with authored sector services that include 'refuel'. Anything else
// (no ready index, no lane row, no position) names nothing; the warning falls back bare.
export function nearestKnownRefuelName(state, pos) {
  if (!state || !pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.z))) return '';
  if (!entityIndexReady(state)) return '';
  const index = state.entityIndex;
  let bestName = '';
  let bestSq = Infinity;
  for (const lane of [index.stations, index.dockStations]) {
    if (!Array.isArray(lane)) continue;
    for (const e of lane) {
      if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
      const stationId = (e.data && e.data.stationId) || e.stationId || null;
      if (!stationId || !MT_REFUEL_STATION_IDS.has(stationId)) continue;
      const dx = Number(e.pos.x) - Number(pos.x);
      const dz = Number(e.pos.z) - Number(pos.z);
      if (!Number.isFinite(dx) || !Number.isFinite(dz)) continue;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestSq) {
        bestSq = distSq;
        bestName = MT_STATION_BY_ID.get(stationId) || (e.data && e.data.name) || e.name || '';
      }
    }
  }
  return bestName;
}

// SHIFT-58: a contact is docked at the player's own berth when its docked flag is set,
// the player is docked too (`flags.docked` read as in wantedReason.js), and no known
// berth id on either side contradicts the match.
export function contactDockedAtPlayerBerth(state, contact, player) {
  if (!contact) return false;
  const contactDocked = (contact.flags && contact.flags.docked === true) || contact.docked === true
    || !!(contact.data && contact.data.docked === true);
  if (!contactDocked) return false;
  const ui = state && state.ui;
  const playerBerthId = (ui && ui.dockedStationId) || (player && player.dockedStationId) || null;
  const playerDocked = !!playerBerthId || (ui && ui.docked === true)
    || !!(player && player.flags && player.flags.docked === true);
  if (!playerDocked) return false;
  const contactBerthId = contact.dockedStationId || contact.stationId
    || (contact.data && (contact.data.dockedStationId || contact.data.stationId)) || null;
  return !(contactBerthId && playerBerthId && String(contactBerthId) !== String(playerBerthId));
}
const PERSISTENT_CARGO_BY_ID = new Map(PERSISTENT_CARGO.map((c) => [c.id, c]));
const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));

function cargoDisplayName(id) {
  const c = COMMODITY_BY_ID.get(id) || PERSISTENT_CARGO_BY_ID.get(id);
  return c?.name || 'Unidentified cargo';
}

export function manifestSummary(e) {
  const man = e && e.data && e.data.manifest;
  if (Array.isArray(man) && man.length) {
    const top = man.slice(0, 2).map((it) => `${cargoDisplayName(it.id)} ×${it.qty}`).join(', ');
    return man.length > 2 ? `${top} +${man.length - 2}` : top;
  }
  const pool = e && e.data && (e.data.salvagePool || e.data.authoredSalvagePool);
  if (pool && typeof pool === 'object') {
    const entries = Object.entries(pool).filter(([_, qty]) => Number(qty) > 0);
    if (entries.length) {
      const top = entries.slice(0, 2).map(([id, qty]) => `${cargoDisplayName(id)} ×${qty}`).join(', ');
      return entries.length > 2 ? `${top} +${entries.length - 2}` : top;
    }
  }
  return 'stripped';
}

export function targetLockChipText(target, lockProgress) {
  if (isSurrenderedContact(target)) return 'SURRENDERED';
  if (lockProgress >= 1) return 'LOCKED';
  return (lockProgress < 0.45 ? 'ACQUIRING ' : 'TRACKING ') + Math.round(lockProgress * 100) + '%';
}

function mtSectorName(id) {
  return SECTOR_NAME_BY_ID.get(id) || id || 'target sector';
}

function respawnStationName(id) {
  return MT_STATION_BY_ID.get(id) || String(id || 'safe station').replace(/^station_/, '').replace(/_/g, ' ');
}

export function respawnToastText(payload = {}) {
  // Rule (words pass): plain verbs, whole sentences, spelled-out seconds.
  const parts = ['Back at ' + respawnStationName(payload.stationId) + '.'];
  const cost = Math.max(0, Math.round(Number(payload.costCr) || 0));
  // PRO-03: locale-aware, not a pinned 'en-US'. The payload may carry the state so a settings
  // choice is honoured before the runtime locale has been applied.
  const locale = payload && payload.locale;
  if (cost > 0) parts.push('Paid ' + formatCount(cost, payload, { locale }) + ' cr.');
  if (typeof payload.insuranceStatus === 'string' && payload.insuranceStatus) {
    const status = payload.insuranceStatus.toLowerCase();
    parts.push(status.charAt(0).toUpperCase() + status.slice(1) + '.');
  }
  const refund = Math.max(0, Math.round(Number(payload.refundCr) || 0));
  if (refund > 0) parts.push('Insurance paid ' + formatCount(refund, payload, { locale }) + ' cr.');
  const cargoLostQty = Math.max(0, Math.round(Number(payload.cargoLostQty) || 0));
  if (cargoLostQty > 0) parts.push('Lost ' + cargoLostQty + ' cargo.');
  else if (payload.cargoLost) parts.push('Lost cargo.');
  const invulnS = Math.max(0, Math.round(Number(payload.invulnS) || 0));
  if (invulnS > 0) parts.push('Shields back in ' + invulnS + (invulnS === 1 ? ' second.' : ' seconds.'));
  return parts.join(' ');
}

function mtRouteGuidance(state, waypoint) {
  if (!state || !waypoint || !waypoint.sectorId) return null;
  const currentSectorId = state.world && state.world.currentSectorId;
  if (!currentSectorId || currentSectorId === waypoint.sectorId) return null;
  const route = state.nav && state.nav.route;
  const legs = route && Array.isArray(route.legs) ? route.legs : [];
  const first = legs[0];
  const last = legs[legs.length - 1];
  if (first && last && first.from === currentSectorId && last.to === waypoint.sectorId) {
    const hops = route.totalHops || legs.length;
    const fuel = Math.round(route.totalFuel || legs.reduce((sum, leg) => sum + (leg.fuel || 0), 0));
    return {
      next: `Next jump: ${mtSectorName(first.to)}`,
      destination: first.to === waypoint.sectorId ? '' : `To ${mtSectorName(waypoint.sectorId)}`,
      summary: `${counted(hops, 'hop', 'hops')} / ${fuel}F`,
    };
  }
  return {
    next: `Plot route to ${mtSectorName(waypoint.sectorId)}`,
    summary: `${BINDINGS.localmap.label} · Chart`,
  };
}

export function resolveHudNavStation(state, stationId) {
  if (!state || !stationId) return null;
  const index = state.entityIndex;
  if (entityIndexMarked(index)) {
    const byStationId = index.byStationId;
    const indexed = byStationId && byStationId.get(stationId);
    if (indexed && indexed.alive !== false && indexed.type === 'station') return indexed;
    const buckets = [index.stations, index.dockStations];
    for (const stations of buckets) {
      if (!stations || !stations.length) continue;
      for (const e of stations) {
        if (e && e.alive !== false && e.type === 'station' && e.data && e.data.stationId === stationId) return e;
      }
    }
    return null;
  }
  for (const e of state.entityList || []) {
    if (e && e.type === 'station' && e.alive !== false && e.data && e.data.stationId === stationId) return e;
  }
  return null;
}

// INF-058: one objective projection. The HUD used to run its own poorer copy of the mission log's
// objective wording — no set-piece phases, no express/open hauler variants, no survey-sample recon
// — so the same contract read differently in flight than in the log. Every surface (HUD, log,
// local map, station contracts) now speaks missionLog.objectiveText, the existing projection.
function mtObjectiveText(m) {
  return objectiveText(m);
}

function mtFmtTime(s) {
  s = Math.max(0, Math.floor(s));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}m ${sec < 10 ? '0' : ''}${sec}s`;
}

// The opening's muted-safe caption: a short tutorial line that shares the objective tracker's
// secondary line. It never replaces the actionable objective (mtObj) — it only supplements it.
export function tutorialTrackerCaptionText(state) {
  if (!state) return '';
  const gameplay = state.settings && state.settings.gameplay;
  if (gameplay && gameplay.tutorialHints === false) return '';
  const ob = state.onboarding;
  if (!ob || ob.active !== true || ob.finished === true) return '';
  if (state.mode !== 'flight') return '';
  // The Crucible's sealed HUD keeps the campaign tracker quiet at its owner.
  if (state.run && state.run.kind === 'survival' && isRunSealed(state)) return '';
  const now = Number(state.simTime) || 0;
  const captions = Array.isArray(ob.trackerCaptions) ? ob.trackerCaptions : [];
  for (const rec of captions) {
    if (!rec || typeof rec !== 'object') continue;
    const startAtS = Number(rec.startAtS);
    const endAtS = Number(rec.endAtS);
    if (!Number.isFinite(startAtS) || !Number.isFinite(endAtS)) continue;
    if (typeof rec.text !== 'string' || !rec.text) continue;
    if (startAtS <= now && now < endAtS) return rec.text;
  }
  return '';
}

// One instruction, one surface: two lines that differ only by case, trailing punctuation or
// runs of space are the same instruction.
export function isSameInstruction(a, b) {
  const norm = (v) => String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim().replace(/[\s.!?,;:]+$/, '');
  const na = norm(a);
  return na !== '' && na === norm(b);
}

export function paintTutorialTrackerCaption(element, state, objectiveText = '') {
  const text = tutorialTrackerCaptionText(state);
  // The objective is the persistent surface; a caption that only repeats it steps aside.
  if (!text || isSameInstruction(text, objectiveText)) {
    if (element) setDisplay(element, false);
    return false;
  }
  setText(element, text);
  // The deadline-urgency tone belongs to the objective, never to a tutorial caption.
  setClass(element, 'sf-mt-urgent', false);
  setDisplay(element, true);
  return true;
}

export function objectiveTravelReadout(state, wp, out = null) {
  const player = state?.entities?.get?.(state.playerId);
  return travelFromPose(player, objectiveIsOffSector(state, wp) ? null : wp?.pos, out || {});
}

// INF-019: the contacts-roster closing marker reads steady. The raw marker recomputes
// per sample and straddles its show threshold while contacts slide past, so a borderline
// value flickers the glyph on and off every sample. A freshly accepted value holds for a
// further beat: chatter inside the window keeps showing the old text, and a genuinely
// sustained change lands the moment the hold expires. Pure over the caller's clock so both
// the roster (wall time) and tests (fixed stamps) share it.
export const CLOSING_MARKER_HOLD_MS = 350;
export function steadyClosingMarker(prev, rawText, nowMs) {
  const text = prev && typeof prev.text === 'string' ? prev.text : '';
  const holdUntil = prev && Number.isFinite(prev.holdUntil) ? prev.holdUntil : 0;
  if (rawText === text) return { text, holdUntil, changed: false };
  if (nowMs < holdUntil) return { text, holdUntil, changed: false };
  return { text: rawText, holdUntil: nowMs + CLOSING_MARKER_HOLD_MS, changed: true };
}

/**
 * Eight-way bearing for the active goal. Overhead keeps the radar's fixed world orientation;
 * stern view follows the presented camera so the arrow continues to name a useful turn.
 */
export function objectiveBearingGlyph(state, wp) {
  const pos = wp && wp.pos;
  const player = state && state.entities && state.entities.get && state.entities.get(state.playerId);
  if (objectiveIsOffSector(state, wp) || !pos || !player || !player.pos) return '';
  const dx = Number(pos.x) - Number(player.pos.x);
  const dz = Number(pos.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || Math.hypot(dx, dz) < 1) return '•';
  // The live camera basis includes stern turn lag; the fixed overhead convention remains
  // screen-right = -X, screen-up = +Z, matching the radar.
  const octant = Math.round((flightBearingAngle(state, player, pos) / (Math.PI * 2)) * 8);
  return ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][(octant + 8) % 8];
}

/**
 * The same bearing as objectiveBearingGlyph, in dial degrees (0 = screen up, clockwise), for the
 * objective's bearing dial. Null when there is no bearing to show.
 */
export function objectiveBearingDeg(state, wp) {
  const pos = wp && wp.pos;
  const player = state && state.entities && state.entities.get && state.entities.get(state.playerId);
  if (objectiveIsOffSector(state, wp) || !pos || !player || !player.pos) return null;
  const dx = Number(pos.x) - Number(player.pos.x);
  const dz = Number(pos.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || Math.hypot(dx, dz) < 1) return null;
  return ((flightBearingAngle(state, player, pos) * 180) / Math.PI + 360) % 360;
}

/**
 * FB-065 — a physics contract condition says when it is pending, progressing or broken, in
 * flight. missions.js already emits the three states from the per-tick evaluator and the
 * turn-in refusal; the HUD's objective slot is the one consumer. The record is UI-owned
 * (`state.ui.missionTerms` — never a sim write), keyed by mission id, and bounded by the
 * active mission list that already owns the slot.
 */
export const MISSION_TERM_BROKEN_HOLD_S = 4;

export function noteMissionTermEvent(state, payload, kind) {
  if (!state || !payload || payload.missionId == null) return null;
  const ui = state.ui || (state.ui = {});
  const terms = ui.missionTerms || (ui.missionTerms = {});
  const missionId = String(payload.missionId);
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  const label = String(payload.label || 'contract term');
  if (kind === 'broken') {
    terms[missionId] = {
      conditionId: payload.conditionId || null,
      label,
      state: 'broken',
      onBreach: payload.onBreach || null,
      brokenAt: now,
    };
  } else if (kind === 'progress') {
    const count = Math.max(0, Math.round(Number(payload.count) || 0));
    const target = Math.max(1, Math.round(Number(payload.target) || 1));
    terms[missionId] = {
      conditionId: payload.conditionId || null,
      label,
      state: count >= target ? 'satisfied' : 'progress',
      count,
      target,
      at: now,
    };
  } else if (kind === 'satisfied') {
    terms[missionId] = {
      conditionId: payload.conditionId || null,
      label,
      state: 'satisfied',
      count: 1,
      target: 1,
      at: now,
    };
  } else {
    terms[missionId] = {
      conditionId: payload.conditionId || null,
      label,
      state: 'pending',
      remaining: Math.max(0, Math.round(Number(payload.remaining) || 0)) || null,
      at: now,
    };
  }
  return terms[missionId];
}

/**
 * The state word a live term contributes to the objective line, or null. Pending shows the
 * term; progress shows the fraction; broken swaps the word and stays for
 * MISSION_TERM_BROKEN_HOLD_S, then falls silent — the mission itself carries the consequence.
 */
export function missionTermWord(state, missionId) {
  if (!state || missionId == null) return null;
  const rec = state.ui && state.ui.missionTerms && state.ui.missionTerms[String(missionId)];
  if (!rec) return null;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  if (rec.state === 'broken') {
    if (now - (Number(rec.brokenAt) || 0) > MISSION_TERM_BROKEN_HOLD_S) return null;
    return { word: 'Broken', text: `Job rule broken: ${rec.label}`, tone: 'broken' };
  }
  if (rec.state === 'progress') {
    return {
      word: `${rec.count}/${rec.target}`,
      text: `Rule ${rec.label} — ${rec.count} of ${rec.target}`,
      tone: 'progress',
    };
  }
  if (rec.state === 'satisfied') {
    return { word: 'Met', text: `Rule ${rec.label} — met`, tone: 'met' };
  }
  return { word: 'Pending', text: `Rule ${rec.label} — pending`, tone: 'pending' };
}

/**
 * Voice the break once at mission priority (the 'objective' channel, tier 60). 'fail' terms
 * otherwise only toast; 'forfeit' terms are already voiced by missions' own comms line — so
 * this announces the unannounced half and never double-speaks a break. The `id` pins one
 * queue entry per (mission, condition) so a repeated breach can never stack the floor.
 */
export function announceTermBreak(bus, payload) {
  if (!bus || typeof bus.emit !== 'function' || !payload) return false;
  if (payload.onBreach === 'forfeit') return false;
  bus.emit('voice:say', {
    channel: 'objective',
    kind: 'missionTerm',
    id: `mission-term-broken:${payload.missionId}:${payload.conditionId || 'term'}`,
    text: `Job rule broken: ${payload.label || 'a standing rule'}.`,
    ttl: 4,
  });
  return true;
}

/** Strip stale baked-in distance suffixes ("Beacon 419 u", "Relay 1.2 km") so the objective
 *  never prints two competing distance units alongside the live metric readout. */
export function sanitizeObjectiveLabel(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const stripped = raw
    .replace(/\s*(?:[·—–-]\s*)?\b\d+(?:\.\d+)?\s*(?:k?m|wu|u)\b\s*$/i, '')
    .trim();
  return stripped || raw;
}

const OBJECTIVE_ACTION_LEAD_VERB = /^(?:reach|fly|dock|deliver|recover|return|follow|escort|defend|clear|destroy|investigate|inspect|scan|mine|salvage|hail|open|enter|leave|head|approach|hold|break|collect|pick|bring|take|meet|find|track|tow|pull|catch|stop|protect|secure|assist|support|board|land|jump|cross|race|finish|check|visit|report|claim|build|repair|refit|buy|sell|trade|extract)\b/i;

/** Ensure a navigation waypoint reads as a clear player verb ("Reach the beacon", "Fly to Helios
 *  Station") rather than a bare noun with a stale unit ("Beacon 419 u"). */
export function formatNavigationObjectiveAction(rawAction, wp = null) {
  const clean = sanitizeObjectiveLabel(rawAction);
  if (!clean) return 'Follow the marked route';
  if (OBJECTIVE_ACTION_LEAD_VERB.test(clean)) return clean;
  if (/^beacon$/i.test(clean)) return 'Reach the beacon';
  if (/^(?:jump\s+gate|gate)$/i.test(clean)) return 'Reach the jump gate';
  if (/^waypoint$/i.test(clean)) return 'Follow the marked route';
  if (wp && wp.stationId && /station|hub|depot|yard|outpost|port/i.test(clean)) {
    return `Fly to ${clean}`;
  }
  return `Fly to ${clean}`;
}

function mtObjectiveAction(action, wp, port = null) {
  const verb = sanitizeObjectiveLabel(action || 'Open the Mission Log') || 'Open the Mission Log';
  if (port) {
    const name = stationDisplayName(port);
    if (name !== 'Station') return verb.toLowerCase().includes(name.toLowerCase()) ? verb : verb + ' · ' + name;
  }
  // Prefer the physical target label; sector name is the fallback for cross-sector guidance.
  const destination = sanitizeObjectiveLabel(wp && (wp.label || wp.mapLabel || wp.sectorName) || '');
  if (!destination || /\b(to|at|near)\b/i.test(verb) || verb.toLowerCase().includes(destination.toLowerCase())) return verb;
  return `${verb} · ${destination}`;
}

/** The opening contract's one action line: every surface says the same words, whether the
 *  sample is still on the rock or already aboard. */
export const RECOVERY_47A_ACTION_LABEL = 'Bring back the 47-A sample';

function compactRecoveryAction(mission, waypoint) {
  if (mission?.storyTag === CONTRACT_47A_B0_TAG && mission.params?.sampleRecovered) {
    return localizeText(RECOVERY_47A_ACTION_LABEL);
  }
  if (mission?.storyTag === CONTRACT_47A_B0_TAG
    || (waypoint?.kind === 'mission' && waypoint.label === '47-A sample')) {
    return localizeText(RECOVERY_47A_ACTION_LABEL);
  }
  return '';
}

/**
 * Resolve the sole flight command without combining state from different navigation owners.
 * A matching mission waypoint may carry its tracked mission's timer; every other live waypoint
 * temporarily owns the command by itself while leaving mission tracking untouched.
 */
export function resolveFlightObjectiveCommand(
  state,
  waypoint = (state && state.nav && state.nav.waypoint) || buildCorridorOpeningWaypoint(state),
) {
  const trackedId = state && state.ui && state.ui.trackedMissionId;
  const active = (state && state.missions && state.missions.active) || [];
  const tracked = trackedId
    ? active.find((mission) => mission && mission.id === trackedId && mission.status === 'active')
    : null;
  const navWaypoint = state && state.nav && state.nav.waypoint;
  const course = state && state.counterweightCircuitView;
  const attempt = course && course.journal && course.journal.attempt;
  // The published attempt is temporary context, not a new navigation waypoint. An urgent
  // claim defense remains actionable, and a stale mirror cannot follow the pilot out of flight.
  if (state?.mode === 'flight' && state?.world?.currentSectorId === COUNTERWEIGHT_SECTOR_ID
    && navWaypoint?.kind !== 'claim_defense' && course?.attemptId != null
    && attempt?.eventId === course.eventId && attempt?.phase === course.phase
    && (course.phase === 'staged' || course.phase === 'running')
    && attempt.legs?.[attempt.legIndex]?.hint) {
    return { owner: 'counterweight-course', attempt, preparing: !!course.admission, waypoint: null };
  }
  const trackedOwnsWaypoint = !!(
    tracked && navWaypoint && navWaypoint.kind === 'mission' && navWaypoint.missionId === tracked.id
  );

  // Taking an episode can leave the board's sector-only story hint in nav.
  // A real course still wins, but an empty story hint has no physical fix.
  if (tracked?.params?.episodeId && navWaypoint?.kind === 'story' && !navWaypoint.pos
    && !navWaypoint.stationId && navWaypoint.targetEntityId == null) {
    return { owner: 'tracked-mission', mission: tracked, waypoint: null };
  }
  if (tracked && (!navWaypoint || trackedOwnsWaypoint)) {
    return { owner: 'tracked-mission', mission: tracked, waypoint: navWaypoint || null };
  }

  if (waypoint) return { owner: 'navigation', mission: null, waypoint };

  const candidate = active.find((mission) => mission && mission.status === 'active');
  if (candidate) return { owner: 'untracked-mission', mission: candidate, waypoint: null };
  if (state && state.story && STORY_BEATS[state.story.beatIndex]) {
    return { owner: 'story', mission: null, waypoint: null };
  }
  return null;
}

const OBJECTIVE_ARROW_LABEL_MAX_CHARS = 52;
/**
 * The objective marker's painted string, or null when the surface does not belong on this screen.
 * A live Swarm round has no open-world goal line: the run's own round/wave readout is the only
 * objective, and a leftover Adventure waypoint (a station 3.6k u away) is not a thing the arena
 * can be flown to. Owned here so the arrow, its label and its accessible name share one gate.
 */
export function objectiveMarkerLabel(label) {
  const full = sanitizeObjectiveLabel(label).toUpperCase();
  if (!full) return 'OBJECTIVE';
  if (full.length <= OBJECTIVE_ARROW_LABEL_MAX_CHARS) return full;
  // A live step longer than 52 characters wraps past two lines at 1280x720 beside the distance
  // column, so the arrow gets a whole-word short form (the objective card still carries the full
  // name). Keep the words whole; there is no ellipsis anywhere in the flight HUD (W-2).
  const cut = full.slice(0, OBJECTIVE_ARROW_LABEL_MAX_CHARS + 1);
  const breakAt = cut.lastIndexOf(' ');
  const short = (breakAt > 0 ? cut.slice(0, breakAt) : full.slice(0, OBJECTIVE_ARROW_LABEL_MAX_CHARS))
    .replace(/[\s—–\-·,;:]+$/, '').trim();
  return short || full.slice(0, OBJECTIVE_ARROW_LABEL_MAX_CHARS).trim();
}

function normalizeObjectiveStepText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').trim();
}

function objectiveMarkerMission(state) {
  const active = state && state.missions && Array.isArray(state.missions.active)
    ? state.missions.active : [];
  const trackedId = state && state.ui && state.ui.trackedMissionId;
  const live = (mission) => mission && (mission.status == null || mission.status === 'active');
  return (trackedId != null ? active.find((mission) => live(mission) && mission.id === trackedId) : null)
    || active.find(live) || null;
}

/**
 * The goal strip names the NEXT step, never the mission card's title (TIDY-3): the physical gate
 * the card says "Next: Gate → …", the plotted route's next hop, else the waypoint's own short
 * label/reason, else the mission's action from the tracker projection. Swarm is gated by the
 * caller. Pure read; returns a plain string.
 */
export function objectiveMarkerStep(state, label) {
  const waypoint = state && state.nav && state.nav.waypoint ? state.nav.waypoint : null;
  const mission = objectiveMarkerMission(state);
  const episode = !!(mission && (mission.episodeId != null
    || (mission.params && mission.params.episodeId != null) || mission.type === 'episode'));
  if (state) {
    const gateFix = resolveObjectiveGatePresentation(state);
    if (gateFix && gateFix.label) return gateFix.label;
    if (!episode) {
      const routeGuide = mtRouteGuidance(state, waypoint);
      const routeStep = routeGuide && (routeGuide.next || routeGuide.destination);
      if (routeStep) return routeStep;
    }
  }
  if (episode) {
    const step = normalizeObjectiveStepText(label)
      || normalizeObjectiveStepText(mission && (mission.name || mission.title));
    if (step) return step;
  }
  const missionWaypoint = mission && mission.waypoint && typeof mission.waypoint === 'object'
    ? mission.waypoint : null;
  const title = normalizeObjectiveStepText(mission && (mission.title || mission.name)).toLowerCase();
  const repeatsTitle = (text) => !!title && !episode
    && normalizeObjectiveStepText(text).toLowerCase() === title;
  const sources = [];
  if (waypoint) sources.push(waypoint.label, waypoint.reason, waypoint.sectorName);
  if (missionWaypoint) sources.push(missionWaypoint.label, missionWaypoint.reason);
  sources.push(label);
  for (const source of sources) {
    const step = normalizeObjectiveStepText(source);
    if (step && !repeatsTitle(step)) return step;
  }
  if (mission && !episode) {
    const action = normalizeObjectiveStepText(mtObjectiveText(mission));
    if (action && !repeatsTitle(action) && !/^(?:contract|episode|mission)$/i.test(action)) return action;
  }
  return 'OBJECTIVE';
}

function objectiveMarkerDistanceText(travel) {
  return travel && travel.distanceText != null ? String(travel.distanceText) : '—';
}

/** ETA only while the ship is closing; never the placeholder dash. */
function objectiveMarkerEtaText(travel) {
  if (!travel) return '';
  if (travel.etaS === null) return '';
  if (travel.etaS !== undefined && !(Number.isFinite(Number(travel.etaS)) && Number(travel.etaS) > 0)) return '';
  const etaText = String(travel.etaText || '').trim();
  if (!etaText || /^(?:ETA\s*)?[—–-]+$/i.test(etaText) || /^ETA$/i.test(etaText)) return '';
  return etaText;
}

export function objectiveMarkerLine(state, label, travel, parts = null) {
  if (isSwarmGlass(state)) return null;
  const name = `GOAL · ${objectiveMarkerLabel(objectiveMarkerStep(state, label))}`;
  const etaText = objectiveMarkerEtaText(travel);
  const readings = ` · ${objectiveMarkerDistanceText(travel)}${etaText ? ` · ${etaText}` : ''}`;
  if (parts) { parts.name = name; parts.readings = readings; }
  return name + readings;
}

/** Accessible name for the same step, distance and closing-only ETA the strip paints. */
export function objectiveMarkerAria(state, label, travel, fightGlass = false) {
  if (isSwarmGlass(state)) return '';
  const step = objectiveMarkerLabel(objectiveMarkerStep(state, label));
  // In a fight the spoken goal is the name only: no distance, no ETA.
  if (fightGlass) return `Current objective: ${step}`;
  const etaText = objectiveMarkerEtaText(travel);
  return `Current objective: ${step}, ${objectiveMarkerDistanceText(travel)}${etaText ? `, ${etaText}` : ''}`;
}

/**
 * The episode objective source for the marker arrow (fh2-content-first-hour-episode-goal-marker):
 * an accepted, uncleared episode has no objective op, so its authored site centre becomes the
 * goal — in-sector the arrow points at the ring, cross-sector at the first gate toward it, and
 * the label follows the fix. The records come from the one landed producer (`episodeRingMarkers`
 * on the ribbon record: shipped table rows, accepted in `missions.active`, uncleared in the
 * `missions.episodes` cleared bag), never a second episode lookup. Priority is the arrow's own
 * current-mission selection (`tracked || active[0]`): only when THAT mission is the episode does
 * a goal resolve — an untracked accepted episode never pre-empts a tracked ordinary contract.
 * Presentation only — this never arms a waypoint or plots a route.
 *
 * @returns {Readonly<object>|null} a `resolveEpisodeGoal` record, or null when no episode goal
 *   belongs on this screen (Swarm glass, not taken, cleared, or no authored centre in-sector)
 */
export function episodeObjectiveSource(state, markers) {
  if (!state || isSwarmGlass(state)) return null;
  const currentSectorId = state.world && state.world.currentSectorId;
  if (!currentSectorId) return null;
  const records = Array.isArray(markers) ? markers : episodeRingMarkers({ state });
  if (!records.length) return null;
  const active = (state.missions && state.missions.active) || [];
  const jobFor = (marker) => active.find((job) => job && (
    String(job.episodeId || (job.params && job.params.episodeId) || job.sourceOfferId || '')
    === String(marker.episodeId)));
  const trackedId = state.ui && state.ui.trackedMissionId;
  const current = trackedId ? active.find((job) => job && job.id === trackedId) : active[0];
  if (!current) return null;
  const marker = records.find((record) => jobFor(record) === current);
  if (!marker) return null;
  return resolveEpisodeGoal({
    markers: [marker],
    currentSectorId,
    legs: state.nav && state.nav.route && Array.isArray(state.nav.route.legs) ? state.nav.route.legs : null,
    gateFix: resolveCrossSectorGateFix(state, marker.sectorId),
  });
}

// Resolve the physical destination once, before the tracker, helm, bearing
// and scope diverge into their respective display cadences.
export function resolveFlightGuidance(state, command = resolveFlightObjectiveCommand(state)) {
  let waypoint = command?.waypoint;
  const mission = command?.mission;
  if (!waypoint && mission) {
    const legacy = mission.waypoint || mission.targetPos || mission.objectives?.[0]?.pos;
    if (legacy) waypoint = { pos: legacy.pos || legacy, label: mission.title || mission.name };
  }
  let view = projectFlightGuidance(state, waypoint || null);
  // A course that names no place of its own still owes the pilot a heading:
  // the accepted ring, else the gate that starts the trip.
  if (!view.goal && command?.owner !== 'counterweight-course' && !isSwarmGlass(state)
    && !objectiveIsOffSector(state, waypoint)) {
    const episode = episodeObjectiveSource(state);
    const gate = episode?.pos ? null : resolveObjectiveGatePresentation(state);
    const fallback = episode?.pos
      ? { pos: episode.pos, label: episode.gateLabel || episode.label, kind: episode.kind }
      : gate?.pos ? { pos: gate.pos, label: gate.label, kind: 'gate-fallback' } : null;
    if (fallback) view = projectFlightGuidance(state, fallback);
  }
  view.command = command;
  return view;
}

/**
 * The readings half of the destination: the bearing glyph leads, then distance, ETA and any extras,
 * joined by one separator. It is its own line under the destination, so a long destination can
 * wrap by words without ever stranding a separator at a line end or the bearing glyph alone on a
 * line (the bench caught "... ETA 13s ·" over a lone arrow). Short enough to fit one line.
 */
function mtReadingsLine(bearing, distanceText, etaText, extra = '') {
  const lead = [bearing, distanceText].map((part) => String(part || '').trim()).filter(Boolean).join(' ');
  return [lead, etaText, extra].map((part) => String(part || '').trim()).filter(Boolean).join(' · ');
}

/**
 * W1 Journey: the act is its own tracker line, never folded into the objective verb. It stays
 * hidden once the book closes (endgame/sandbox) because there is no live act to name.
 */
function journeyActTrackerLine(state) {
  const story = state && state.story;
  if (!story) return '';
  if (journeyActStoryClosed(story)) return '';
  const act = journeyActForBeat(story.beatIndex);
  return act ? localizeText(journeyActTrackerLabel(act)) : '';
}

/** Full act heading for the title/aria label (the tracker itself shows the short form). */
function journeyActTrackerFullLine(state) {
  const story = state && state.story;
  if (!story || journeyActStoryClosed(story)) return '';
  const act = journeyActForBeat(story.beatIndex);
  return act ? localizeText(journeyActLabel(act)) : '';
}

/** True while a Swarm run (any phase but inactive) owns the screen: the campaign tracker stays out of it. */
export function swarmOwnsObjective(state) {
  if (inSwarmRun(state)) return true;
  const run = state && state.run;
  if (!run || typeof run !== 'object') return false;
  if (run.phase === 'inactive') return false;
  return run.ruleset === 'swarm' || isRunSealed(state);
}

/**
 * One painted destination for the live flight tracker: where, then a line break, then the readings
 * (the tracker sets white-space:pre-line). Titles and GOAL restatements stay off. `surface: 'chart'`
 * leaves out the "open the Chart" key hints: the Chart reads this line while it is the open screen.
 */
export function flightDestinationSurface(state, command, temporaryCircuit = false, { surface = 'flight', guidance = null } = {}) {
  const keyHints = surface !== 'chart';
  const actLine = temporaryCircuit ? '' : journeyActTrackerLine(state);
  if (temporaryCircuit && command?.owner === 'story') {
    return { show: false, line: '', urgent: false, actLine };
  }
  // Swarm never shows Adventure's objective tracker or act line, however the page got here (a cold
  // Swarm start, or a Swarm run after an Adventure run on the same page): the run's door decides.
  if (swarmOwnsObjective(state)) {
    return { show: false, line: '', urgent: false, actLine: '' };
  }
  if (!command) return { show: false, line: '', urgent: false, actLine };
  if (command.owner === 'counterweight-course') {
    const title = localizeText(command.attempt.title);
    const hint = localizeText(command.attempt.legs[command.attempt.legIndex].hint);
    const line = command.preparing
      ? localizeText('{title} — preparing course', { title })
      : `${hint}\n${title}`;
    return { show: true, line, urgent: false, actLine };
  }
  const view = guidance || resolveFlightGuidance(state, command);
  const goal = view.goal;
  const port = goal?.station;
  const bearing = (wp) => port ? '' : objectiveBearingGlyph(state, wp);
  if (command.owner === 'tracked-mission') {
    const tracked = command.mission;
    const waypoint = command.waypoint;
    const action = mtObjectiveAction(waypoint && waypoint.reason || mtObjectiveText(tracked), waypoint, port);
    const gate = view.waypoint?.kind === 'gate-fallback' || view.waypoint?.kind === 'episode-gate';
    const travel = !gate && goal ? goal.travel : travelFromPose(view.pilot, null);
    let deadline = '';
    let urgent = false;
    if (tracked && tracked.deadline_s != null && Number.isFinite(tracked.deadline_s)) {
      const remaining = Math.max(0, tracked.deadline_s - (state.simTime || 0));
      deadline = mtFmtTime(remaining);
      urgent = remaining < 120;
    } else if (tracked && tracked.type === 'tender_haul' && tracked.params
      && Number.isFinite(Number(tracked.params.tenderCloseAt_s))) {
      // W-TENDER: no deadline — the desk's intake window is the clock. It re-prices the run at the
      // close rather than expiring it, so it reads as a window and never takes the urgent tone.
      // Once the close has armed the sell-out grace, the clock reads graceUntilS — the clock the
      // settle actually keeps — so a pilot holding the lot past the close always sees time left.
      const graceArmed = !!(tracked.tender && tracked.tender.windowClosedAt_s != null
        && Number.isFinite(Number(tracked.tender.graceUntilS)));
      const deadlineS = graceArmed
        ? Number(tracked.tender.graceUntilS)
        : Number(tracked.params.tenderCloseAt_s);
      const remaining = Math.max(0, deadlineS - (state.simTime || 0));
      deadline = remaining > 0
        ? `${graceArmed ? 'grace' : 'window'} ${mtFmtTime(remaining)}`
        : 'window closed';
    }
    // A cross-sector objective has no local fix — the honest answer is the gate that starts the
    // trip, with the plot step named, never a bare "ROUTE PENDING" the pilot cannot act on.
    let readings = mtReadingsLine(
      bearing(goal),
      travel.distanceText,
      // An unknown ETA is left out, not printed as a placeholder dash.
      travel.etaS == null ? '' : travel.etaText,
      deadline,
    );
    const routeGuide = mtRouteGuidance(state, waypoint);
    if (routeGuide) {
      readings = [routeGuide.next, routeGuide.destination,
        keyHints ? `${BINDINGS.localmap.label} · Chart` : '', deadline].filter(Boolean).join(' · ');
    } else if (travel.distanceText === 'ROUTE PENDING') {
      const gateFix = gate ? view.waypoint : resolveObjectiveGatePresentation(state);
      if (gateFix && gateFix.pos) {
        const gateTravel = gate && goal ? goal.travel : travelFromPose(view.pilot, gateFix.pos);
        readings = mtReadingsLine('', `Next: ${gateFix.label}`, gateTravel.distanceText, keyHints ? `${BINDINGS.localmap.label} to plot` : '');
      } else if (gateFix) {
        readings = mtReadingsLine('', `Next: ${gateFix.label}`, keyHints ? `open the ${BINDINGS.localmap.label} map to plot` : '', '');
      }
    }
    // FB-065: one state word on the same line, never a second line — the objective slot stays
    // a single line. A broken term also takes the urgent tone for its four-second hold.
    const term = missionTermWord(state, tracked && tracked.id);
    if (term) urgent = urgent || term.tone === 'broken';
    const objectiveLine = term ? `${action} · ${term.text}` : action;
    const dest = { show: true, line: readings ? `${objectiveLine}\n${readings}` : objectiveLine, urgent, actLine };
    if (port) dest.deadline = deadline;
    const compactAction = !port && !term && compactRecoveryAction(tracked, waypoint);
    if (compactAction) dest.compactAction = compactAction;
    return dest;
  }
  if (command.owner === 'navigation') {
    const wp = command.waypoint;
    const entry = crackerRunEntryGuidance(state, wp);
    if (entry) {
      const mouth = { pos: entry.mouth.pos };
      const reading = mtReadingsLine(objectiveBearingGlyph(state, mouth),
        objectiveTravelReadout(state, mouth).distanceText, '');
      const entryReading = mtReadingsLine(objectiveBearingGlyph(state, entry.entry),
        objectiveTravelReadout(state, entry.entry).distanceText, '');
      return { show: true, urgent: false, actLine,
        line: `${localizeText(entry.label)}\n${localizeText('Entry buoy')} ${entryReading} · ${localizeText('Mouth')} ${reading}\n${localizeText(entry.instruction)}` };
    }
    const localLesson = resolvePlottedSeamWorkpoint(state, wp);
    const travel = goal?.travel || travelFromPose(view.pilot, null);
    const routeGuide = mtRouteGuidance(state, wp);
    const rawAction = localLesson?.reason || (wp && (wp.reason || wp.label)) || 'Follow the marked route';
    // The rail also speaks the key. Keep that sentence (including old saved
    // bindings) out of the tracker, whose live action follows the device.
    const action = port && wp.markerId === 'onboarding:berth'
      ? 'Dock at ' + stationDisplayName(port)
      : (localLesson?.reason || wp.reason
        ? mtObjectiveAction(rawAction, wp, port)
        : formatNavigationObjectiveAction(rawAction, wp));
    const readings = routeGuide
      ? [routeGuide.next, routeGuide.destination,
        keyHints ? `${BINDINGS.localmap.label} · Chart` : ''].filter(Boolean).join(' · ')
      : mtReadingsLine(bearing(goal), travel.distanceText,
        travel.etaS == null ? '' : travel.etaText);
    const dest = {
      show: true,
      line: readings ? `${action}\n${readings}` : action,
      urgent: false,
      actLine,
    };
    // The mission waypoint can reach the HUD before the tracked mission row
    // does, or stay selected after tracking is cleared.
    const compactAction = !port && compactRecoveryAction(null, wp);
    if (compactAction) dest.compactAction = compactAction;
    return dest;
  }
  if (command.owner === 'untracked-mission') {
    const candidate = command.mission;
    return {
      show: true,
      line: coreText('trackContract', {
        key: BINDINGS.missionLog.label,
        contract: candidate.title || candidate.name || 'one contract',
      }),
      urgent: false,
      actLine,
    };
  }
  if (command.owner === 'story') {
    return {
      show: true,
      line: coreText('chooseStoryAction', { key: BINDINGS.missionLog.label }),
      urgent: false,
      actLine,
    };
  }
  return { show: false, line: '', urgent: false, actLine };
}

/**
 * The goal's words, the one source every surface that names the current goal reads (the flight
 * tracker, the Chart's goal box, the tracked job's brief): `action` is the line the tracker paints
 * (the opening contract's short "Bring back the 47-A sample" while the live line is the resolver's
 * own), `line` the full first line, `readings` the lines under it. The HUD passes its resolved
 * command and surface plus its pinned recall text; the Chart passes `surface: 'chart'`, which also
 * drops the leading bearing arrow (at reading size it passes for a tick).
 */
export function flightObjectiveWords(state, {
  command, dest = null, recallText = '', surface = 'flight', temporaryCircuit = false,
} = {}) {
  const resolved = command === undefined ? resolveFlightObjectiveCommand(state) : command;
  const surfaceDest = dest || flightDestinationSurface(state, resolved, temporaryCircuit, { surface });
  const objective = recallText || surfaceDest.line || '';
  const [line = '', ...readings] = objective.split('\n');
  const action = objective === surfaceDest.line ? (surfaceDest.compactAction || line) : line;
  if (surface === 'chart' && readings.length) readings[0] = readings[0].replace(/^[↑↗→↘↓↙←↖•]\s*/, '');
  return { action, line, readings, objective, dest: surfaceDest, command: resolved };
}

// Last resolved flight layout, keyed on the two numbers it is pure in.
let _objectiveHudLayoutMemo = null;

/**
 * Geometry contract for the persistent flight anchors. Values mirror the authored desktop CSS and
 * intentionally reserve a clear center/lower-middle playfield. Used by the objective hierarchy
 * regression to cover both the 1280x720 floor and 1920x1080 target without launching the game.
 *
 * Pure in (width, height) and called on the HUD's slow tick plus by every receipt lane placement,
 * so the previous answer is retained and handed back while the keyed viewport is unchanged. No
 * caller mutates the result (checked across hud.js, toasts.js, capitalBossOverlayMount.js and the
 * reading tests), so one object per viewport is safe to share.
 */
export function resolveObjectiveHudLayout(width, height) {
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  if (_objectiveHudLayoutMemo && _objectiveHudLayoutMemo.w === w && _objectiveHudLayoutMemo.h === h) {
    return _objectiveHudLayoutMemo.layout;
  }
  const compact = w <= 760 || h <= 620;
  // Ultrawide safe frame (A_LIST_GAPS §4 / design/frontend/RESPONSIVE_STRATEGY.md): anchored
  // instruments clamp to a centred 16:9-ish box so a 21:9 player is not asked to read the far
  // corners. At ≤16:9 the inset is exactly 0 and every coordinate is unchanged. World
  // projections still use the FULL viewport — only anchored readouts rebase.
  const safeInsetX = Math.max(0, (w - h * 16 / 9) / 2);
  const safeLeft = safeInsetX;
  const safeRight = w - safeInsetX;
  const safeWidth = safeRight - safeLeft;
  const edge = compact ? 8 : 12;
  const bottom = compact ? 96 : 12;
  const objectiveWidth = Math.min(compact ? 300 : 245, safeWidth - edge * 2);
  const objectiveHeight = compact ? 68 : 84;
  const vitalsWidth = compact ? 152 : 272;
  const vitalsHeight = compact ? 124 : 170;
  const stackGap = 8;
  const rightWidth = compact ? 150 : 198;
  const rightHeight = compact ? 320 : 410;
  const actionWidth = Math.min(compact ? 420 : 520, safeWidth - edge * 2);
  const actionHeight = compact ? 64 : 76;
  const layout = {
    viewport: { x: 0, y: 0, width: w, height: h },
    safe: { insetX: safeInsetX, left: safeLeft, right: safeRight, width: safeWidth },
    objective: {
      x: safeLeft + edge,
      y: Math.max(edge, h - bottom - vitalsHeight - stackGap - objectiveHeight),
      width: objectiveWidth,
      height: objectiveHeight,
    },
    vitals: { x: safeLeft + edge, y: h - bottom - vitalsHeight, width: vitalsWidth, height: vitalsHeight },
    action: { x: safeLeft + (safeWidth - actionWidth) / 2, y: h - (compact ? 72 : 88), width: actionWidth, height: actionHeight },
    rightDock: {
      x: safeRight - edge - rightWidth,
      y: Math.max(edge, h - bottom - rightHeight),
      width: rightWidth,
      height: rightHeight,
    },
    // The bottom-centre command deck (speed readout, fire-control strip, travel tape) floats above
    // the action row — its band is h-104..h-88 worst case plus up to ~180px of stacked instruments.
    // In ORRERY the deck is hidden but the travel tape is re-seated on this same band above the
    // receipt lane (~h-140..h-86), so the reservation still reaches the floor instruments.
    commandDeck: {
      x: safeLeft + (safeWidth - Math.min(320, Math.max(190, safeWidth - 640))) / 2,
      y: h - 74 - 220,
      width: Math.min(320, Math.max(190, safeWidth - 640)),
      height: 220,
    },
    centerSafe: {
      x: safeLeft + Math.max(objectiveWidth + edge + 32, safeWidth * 0.28),
      y: Math.max(72, h * 0.14),
      width: Math.max(0, safeWidth - Math.max(objectiveWidth + edge + 32, safeWidth * 0.28) - Math.max(rightWidth + edge + 32, safeWidth * 0.2)),
      height: Math.max(0, h * 0.56),
    },
  };
  layout.receipt = receiptLaneRect(layout);
  _objectiveHudLayoutMemo = { w, h, layout };
  return layout;
}

const EMPTY_FLIGHT_TEXT_OBSTACLES = Object.freeze([]);

/** Immutable geometry rows shared with world-anchored HUD labels. */
export function freezeFlightTextObstacles(entries = []) {
  const frozen = [];
  for (const entry of entries || []) {
    const rect = entry && entry.rect ? entry.rect : entry;
    const owner = entry && typeof entry.owner === 'string' ? entry.owner : '';
    if (!owner || !rect) continue;
    const left = Number(rect.left ?? rect.x);
    const top = Number(rect.top ?? rect.y);
    const right = Number(rect.right ?? (left + Number(rect.width)));
    const bottom = Number(rect.bottom ?? (top + Number(rect.height)));
    const width = Number(rect.width ?? (right - left));
    const height = Number(rect.height ?? (bottom - top));
    if (![left, top, right, bottom, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
    frozen.push(Object.freeze({ owner, left, top, right, bottom, width, height }));
  }
  return frozen.length ? Object.freeze(frozen) : EMPTY_FLIGHT_TEXT_OBSTACLES;
}

export function createFlightTextObstacleCache() {
  let snapshot = EMPTY_FLIGHT_TEXT_OBSTACLES;
  return Object.freeze({
    read() { return snapshot; },
    publish(entries) {
      snapshot = freezeFlightTextObstacles(entries);
      return snapshot;
    },
  });
}

/** Maximum persistent contact rows before truthful category overflow takes over. */
export function contactDisplayLimit(width, height) {
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  if (w <= 900 || h <= 650) return 3;
  if (w <= 1400 || h <= 820) return 4;
  return 5;
}

/** Selected contact and active objectives lead; threats and allies precede ambient traffic. */
export function contactDisplayBand(contact, targetId) {
  if (!contact) return 6;
  if (contact.e && contact.e.id === targetId) return 0;
  if (contact.cinderObjective) return 1;
  if (contact.hostile) return 2;
  if (contact.ally) return 3;
  if (contact.isWreck) return 4;
  return 5;
}

/** Compact, truthful receipt for contacts omitted by the responsive row cap. */
export function contactOverflowSummary(contacts, visibleCount) {
  const omitted = (contacts || []).slice(Math.max(0, visibleCount | 0));
  if (!omitted.length) return '';
  const counts = { threat: 0, ally: 0, wreck: 0, other: 0 };
  for (const contact of omitted) {
    if (contact.hostile) counts.threat++;
    else if (contact.ally) counts.ally++;
    else if (contact.isWreck) counts.wreck++;
    else counts.other++;
  }
  const parts = [];
  for (const [key, count] of Object.entries(counts)) {
    if (count) parts.push(`${count} ${pluralWord(count, key.toUpperCase(), key.toUpperCase() + 'S')}`);
  }
  if (parts.length === 1) return `+${parts[0]}`;
  return `+${omitted.length} · ${parts.join(' · ')}`;
}

/**
 * Wave G7 — automatic reveals wait for a lock. An explicit pin can open a populated
 * list before the pilot has selected a contact.
 */
export function contactRosterVisible({ locked = false, pinned = false, eligibleContactCount = 0, fight = false, opening = false } = {}) {
  // The opening rail is the one voice. Unscanned wrecks, site-collar prompts and the
  // "+N wrecks · others" census wait until that rail is finished.
  if (opening === true) return false;
  // 08 §4: scanner lists are off during a fight (the target card and the radar carry it); a
  // deliberate pin still holds. In calm flight a lock mounts the list (G7).
  if (fight === true) return pinned === true && eligibleContactCount > 0;
  return locked === true || (pinned === true && eligibleContactCount > 0);
}

/** Seat the admitted roster in front of the radar. */
export function mountContactRoster(parent, roster, radar, visible) {
  if (!parent || !roster) return false;
  if (!visible) {
    if (roster.parentNode) roster.parentNode.removeChild(roster);
    return false;
  }
  if (roster.parentNode !== parent) {
    if (radar && radar.parentNode === parent) parent.insertBefore(roster, radar);
    else parent.appendChild(roster);
  }
  return true;
}

/** Spelled-out distance. The visible unit stays m. Empty when the text is not a distance. */
export function distanceUnitSpeech(distanceText) {
  const raw = String(distanceText || '').trim();
  if (!raw || raw === 'ROUTE PENDING') return '';
  if (/\bWU\b/.test(raw)) return raw.replace(/\bWU\b/g, 'meters');
  if (/\d(?:\.\d+)?\s*km\b/i.test(raw)) return raw.replace(/(\d(?:\.\d+)?)\s*km\b/gi, '$1 kilometers');
  if (/\d(?:\.\d+)?\s*m\b/i.test(raw)) return raw.replace(/(\d(?:\.\d+)?)\s*m\b/gi, '$1 meters');
  if (/\d(?:\.\d+)?\s*u\b/i.test(raw)) return raw.replace(/(\d(?:\.\d+)?)\s*u\b/gi, '$1 meters');
  return '';
}

function cargoOccupied(cargo) {
  if (!cargo) return false;
  const items = cargo.items;
  if (items && typeof items === 'object') {
    for (const key of Object.keys(items)) {
      if (Number(items[key]) > 0) return true;
    }
  }
  return Number(cargo.usedVolume) > 0;
}

function receiptCombatNow() {
  const job = typeof document !== 'undefined' && document.body && document.body.dataset
    ? document.body.dataset.sfHudJob
    : '';
  return job === 'fight' || job === 'hurt';
}

function applyDistanceSpeech(el, distanceText) {
  const spoken = distanceUnitSpeech(distanceText);
  if (!el || !spoken) return '';
  setTitle(el, spoken);
  setAttr(el, 'aria-label', spoken);
  return spoken;
}

/**
 * Captions a Swarm fight already shows another way, or that narrate a moment the player
 * just saw. Adventure (glass off) keeps every one. Admission is the presentation-caption
 * handler below — one door, this list.
 */
export const SWARM_QUIET_CAPTIONS = Object.freeze([
  'Ship lost.',
  'Swing threat detected.',
  "Watch out — it's swinging.",
  'Line strain.',
  "Easy — she's straining.",
  'Target destroyed.',
  "That's her done.",
]);
const SWARM_QUIET_CAPTION_SET = new Set(SWARM_QUIET_CAPTIONS);

export function swarmDeniesCaption(state, text) {
  return isSwarmGlass(state) && SWARM_QUIET_CAPTION_SET.has(String(text || '').trim());
}

/** A run defeat may arrive with the ordinary combat recovery flag before results take over. */
export function deathRecoverySubtitle(state, defeat) {
  if (isSwarmGlass(state)) return '';
  if (state?.run?.kind === 'survival' && state.run.phase !== 'inactive') return 'Run over';
  if (defeat?.recoverable === false || state?.settings?.gameplay?.difficulty === 'ironman') return 'No recovery';
  return 'Emergency recovery online…';
}

/** The first cargo:changed that fills an empty hold, once per profile. Does not open the panel. */
export function noteFirstCargoLanding(state, { wasEmpty = false, cargo = null, bindingLabel = '' } = {}) {
  if (!state || !state.player || !wasEmpty || !cargoOccupied(cargo)) return '';
  const gameplay = state.settings && state.settings.gameplay;
  if (gameplay && gameplay.tutorialHints === false) return '';
  if (!shouldShowFirstUseHint(state.player.hints, 'firstCargoManifest')) return '';
  // A Swarm fight has no cargo manifest. Refuse before the hint is spent so Adventure
  // can still teach it later. Info receipts otherwise pass the glass as "system".
  if (isSwarmGlass(state)) return '';
  const key = String(bindingLabel || '').trim();
  const line = key ? `Cargo aboard. Manifest ${key}.` : 'Cargo aboard. Open the manifest.';
  if (!admitReceipt({ text: line, kind: 'info', combat: receiptCombatNow(), state }).admit) return '';
  state.player.hints = markFirstUseHint(state.player.hints, 'firstCargoManifest');
  return line;
}

/** The first plotted cross-sector route, once per profile. Does not engage it. */
export function speakPlottedRouteTeach(state, bus) {
  if (!state || !state.player) return '';
  if (state.run?.kind === 'survival' && state.run.phase !== 'inactive') return '';
  const gameplay = state.settings && state.settings.gameplay;
  if (gameplay && gameplay.tutorialHints === false) return '';
  if (!shouldShowFirstUseHint(state.player.hints, 'plottedRouteEngage')) return '';
  const nav = state.nav || {};
  const engaged = !!(nav.executor && nav.executor.engaged === true);
  const line = plottedRouteEngageTeach(nav.route, {
    engaged,
    mapHome: 'Chart',
    mapLabel: promptLabel('localmap'),
  });
  if (!line) return '';
  if (!admitReceipt({ text: line, kind: 'info', combat: receiptCombatNow() }).admit) return '';
  state.player.hints = markFirstUseHint(state.player.hints, 'plottedRouteEngage');
  if (bus && typeof bus.emit === 'function') bus.emit('toast', { text: line, kind: 'info', ttl: 6 });
  return line;
}

// Ordinary-load HUD gates, kept in lockstep with src/render/vfx.js:229-230
// (TETHER_TAUT_LOAD / TETHER_OVERLOAD_LOAD) so the cable and the status line never disagree about
// whether the Massline is working. These key off tether.load, NOT tether.strain — see the note on
// masslineTetherStatus below.
const TETHER_STATUS_LOADED_LOAD = 0.5;
const TETHER_STATUS_HIGH_LOAD = 0.88;
const MASSLINE_HEAD_LABELS = Object.freeze({
  tractor: 'TRACTOR',
  elastic_whip: 'ELASTIC WHIP',
  frame_coupler: 'FRAME COUPLER',
  monofilament_sweep: 'MONOFILAMENT',
  transverse_snare: 'TRANSVERSE SNARE',
  twin_bridle: 'TWIN BRIDLE',
});

// The rope ring and the cluster's cable gauge read the same envelope (hudAttention.js).
export { masslineEnvelopeReading };

/**
 * Resolve the truthful Massline status copy from the gameplay-owned tether mirror.
 *
 * warn is the rope ring's alarm, and it trips where the rope itself sings: the envelope reading at
 * LINE_ENVELOPE.warnRatio (three quarters of the rating), the same point the LINE pill
 * (line/model.js LINE_LOAD_WARN_ON) and the authority's tether:nearBreak cue use. It warns on ANY
 * line, not only the automaticBreakAllowed endpoints: stored load (a braced recoil, a Monofilament
 * cut) parts an ordinary line through the same envelope (masslineController.stepLineEnvelope), so a
 * ring that waited for the break flag stayed calm while the pill and the cue sang.
 *
 * WHY THE ORDINARY BRANCHES DO NOT KEY OFF tether.strain ALONE.
 *
 * tether.strain is the honest physical ratio lastTension / breakTension, and for tether_standard
 * breakTension is 10500000 (src/data/combatDefs.js:234) because the Massline is deliberately
 * near-unbreakable. Measured with scripts/probe-tether-visual-drive.mjs (640-mass asteroid latched,
 * full main thrust opposing the line for 240 ticks, line HELD) strain peaks at ~1e-4, so a strain
 * gate never fires. The working words key onto tether.load / tether.phase, the presentation signals
 * that actually vary in play (same probe: load 0 → 0.55, phase slack → capture → loaded), the same
 * read src/render/vfx.js:3337-3338 uses for the cable. The envelope reading is the upper escape
 * hatch: a line singing at its warn ratio reads HIGH LOAD whatever its phase.
 */
export function masslineTetherStatus(tether) {
  const envelope = masslineEnvelopeReading(tether);
  const singing = envelope >= LINE_ENVELOPE.warnRatio;
  // Saves written before tether.load existed degrade to the envelope read rather than reporting 0.
  const load = Number.isFinite(tether && tether.load)
    ? Math.max(0, Math.min(1, tether.load))
    : Math.min(1, envelope);
  const phase = (tether && tether.phase) || 'slack';
  const operation = tether && tether.reeling
    ? 'REELING'
    : tether && tether.payingOut
      ? 'PAYING OUT'
      : tether && tether.lineControl
        ? 'LINE CONTROL'
        : '';
  let status;
  if (tether && tether.kind === 'transverse_snare' && phase === 'deploying') status = 'DEPLOYING';
  else if (tether && tether.kind === 'transverse_snare' && phase === 'armed') status = 'ARMED';
  else if (tether && tether.kind === 'transverse_snare' && phase === 'caught') status = 'CAUGHT';
  else if (tether && tether.kind === 'twin_bridle'
      && (phase === 'overload' || load > TETHER_STATUS_HIGH_LOAD || singing)) status = 'HIGH LOAD';
  else if (tether && tether.kind === 'twin_bridle') status = 'LINKED';
  else if (phase === 'overload' || load > TETHER_STATUS_HIGH_LOAD || singing) {
    status = operation ? `${operation} · HIGH LOAD` : 'HIGH LOAD';
  } else if (phase === 'loaded' || load > TETHER_STATUS_LOADED_LOAD) {
    status = operation ? `${operation} · LOADED` : 'LOADED';
  } else status = operation || 'LOCKED';
  const headLabel = MASSLINE_HEAD_LABELS[tether && tether.headId] || '';
  return {
    text: headLabel ? `${headLabel} · ${status}` : status,
    warn: singing,
  };
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
// Preserve the threat ring's tenth-pixel endpoint grid in its 120px instrument space.
function threatArcEndpoint(angle) {
  return Math.atan2(Math.round(480 * Math.sin(angle)), Math.round(480 * Math.cos(angle)));
}
// A tracker line that ends in a real key token: words (trailing full stop dropped) + the key.
// Progress marks ('1/3') and prose asides ('Field Build') are not keys.
const TRACKER_KEY_TOKEN = '(?:[A-Z0-9]|F\\d{1,2}|RMB|LMB|MMB|Space|Tab|Shift|Ctrl|Alt|Enter|Esc)';
const TRACKER_KEY_SUFFIX = new RegExp(`^(.*?)[.\\s]*\\((${TRACKER_KEY_TOKEN}(?:\\s*\\/\\s*${TRACKER_KEY_TOKEN})*)\\)\\s*$`);
export function splitTrackerActionKey(actionLine) {
  const line = actionLine == null ? '' : String(actionLine);
  const keyed = TRACKER_KEY_SUFFIX.exec(line);
  if (!keyed) return null;
  if (/^\d+\s*\/\s*\d+$/.test(keyed[2])) return null;
  return { text: keyed[1], key: keyed[2] };
}
// Show the active Line binding even if a saved tracker line carries an older key.
const TRACKER_LATCH_LINE = /\b(?:latch|rope)\b/i;
export function resolveTrackerActionKey(state, actionLine) {
  const keyed = splitTrackerActionKey(actionLine);
  if (!keyed || !TRACKER_LATCH_LINE.test(keyed.text)) return keyed;
  const taught = taughtLatchKey(state) || verbChipKey(state, 'tether');
  return taught ? { text: keyed.text, key: taught } : keyed;
}
/** True when a world tag's subject centre already sits inside a HUD avoid rect. */
export function worldTagCenterCovered(x, y, rects) {
  if (!rects) return false;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r) continue;
    const rx = r.x ?? r.left;
    const ry = r.y ?? r.top;
    const w = r.w ?? r.width;
    const h = r.h ?? r.height;
    if (x >= rx && x <= rx + w && y >= ry && y <= ry + h) return true;
  }
  return false;
}
/** Degrees for the tell chip's chevron, or null when the chip is already the edge arrow. */
export function tellBearingMark(placement) {
  if (!placement || placement.onScreen || placement.edgeAnchored) return null;
  const deg = Number(placement.directionDeg);
  return Number.isFinite(deg) ? deg : null;
}
// M1 doctrine player-tells: map live ai:telegraph kinds (+ doctrineId fallback) to HUD tell ids.
const DOCTRINE_TELL_BY_KIND = Object.freeze({
  engine_flare: 'FLYBY',
  attach_spool: 'TETHER',
  weapon_charge: 'CHARGE',
  shield_lance: 'CHARGE',
  // S7 — the swarm sheet's cue kinds, mapped so every telegraphed cohort ability lands a
  // HUD chip as well as its in-world tell.
  pack_call: 'CALL',
  // Arena law hulls: the prow lamps and the nose dish are their own attacks, not flybys.
  prow_lamps: 'PROW',
  dish_glow: 'DISH',
  wake_mines: 'MINES',
  field_spool: 'ANCHOR',
  sensor_ghost: 'GHOST',
  detonator_fuse: 'FUSE',
  // CW-TELLS (INV-21 item 3): every live attack cue kind the action VFX paints now lands a chip
  // too — a tell that only draws in-world (or only speaks on the halo) is not a complete tell.
  broadside_charge: 'BROADSIDE',
  swarmer_vent: 'VENT',
  broadside_desperation: 'FINAL',
  pd_curtain: 'CURTAIN',
  furnace_preheat: 'FURNACE',
  mothlight_iris: 'IRIS',
  pirate_stalk: 'STALK',
  scan_sweep: 'SCAN',
  return_fire_warning: 'RETURN',
  lawful_interdict: 'SEAL',
});
const DOCTRINE_TELL_BY_ID = Object.freeze({
  interceptor_flyby: 'FLYBY',
  tether_control_raider: 'TETHER',
  ranged_disengager: 'CHARGE',
  shield_breaker: 'CHARGE',
});
// The chip is the answer, never the name of the attack: the tell itself lives on the enemy's hull
// (actionVfx's committed lanes, wind-ups and flares). Three words or fewer, sentence case.
const DOCTRINE_TELL_HINT = Object.freeze({
  FLYBY: 'Slide off',
  TETHER: 'Tow it in',
  PROW: 'Get behind it',
  DISH: 'Leave the cone',
  CHARGE: 'Get behind cover',
  LAUNCH: 'Move, mass incoming',
  INCOMING: 'Send it back',
  LOAD: 'Rope the load',
  CALL: 'Kill the caller',
  MINES: 'Keep one flank',
  ANCHOR: 'Stay outside it',
  GHOST: 'It blinks away',
  FUSE: 'Kill it far',
  BROADSIDE: 'Stay off broadside',
  VENT: 'Clear the vent',
  FINAL: 'Stay clear now',
  CURTAIN: 'Guns, not missiles',
  FURNACE: 'Off its nose',
  IRIS: 'Hit the iris',
  STALK: 'Before it calls',
  SCAN: 'Comply or run',
  RETURN: 'Keep moving',
  SEAL: 'Break the emitters',
  FLANK: 'Turn with it',
  BAIT: 'Do not chase',
  PUNISH: 'Break off chase',
  COVER: 'Push the wounded',
  PEEL: 'Hit them now',
});
/** A kind's answer shows the first this many times it attacks on a profile, then never. */
export const TELL_ANSWER_SHOWINGS = 2;
/** How many times this kind's answer chip has shown on the profile (settings.tellsAnswered). */
/** Ticks after a showing ends in which the same hull's same tell is still that attack (1.5 s). */
const TELL_SAME_ATTACK_TICKS = 90;

export function tellAnswerShowings(settings, tellId) {
  const seen = settings && settings.tellsAnswered;
  const n = seen && typeof seen === 'object' ? Number(seen[tellId]) : 0;
  return Number.isInteger(n) && n > 0 ? n : 0;
}
const DOCTRINE_TELL_ICON = Object.freeze({
  // Fallback literals carry \uFE0E (monochrome text presentation) themselves because ⚠/⛔ default
  // to color emoji on platforms that ship an emoji font; the palette's own icons are pre-fixed.
  FLYBY: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  TETHER: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  PROW: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  DISH: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  CHARGE: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  LAUNCH: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  INCOMING: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  CALL: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  MINES: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  ANCHOR: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  GHOST: SEMANTIC_PALETTE.info?.icon || '⚠\uFE0E',
  FUSE: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  BROADSIDE: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  VENT: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  FINAL: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  CURTAIN: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  FURNACE: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  IRIS: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  STALK: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  SCAN: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  RETURN: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  SEAL: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  FLANK: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  BAIT: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  PUNISH: SEMANTIC_PALETTE.danger?.icon || '⛔\uFE0E',
  COVER: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
  PEEL: SEMANTIC_PALETTE.warning?.icon || '⚠\uFE0E',
});
// The same tells, drawn: accessibility.js names each palette state's drawn equivalent in its
// `glyph` column (a station/icons.js name), so the chip renders the mark as an ELEMENT through
// the shared glyphs.js vocabulary instead of printing a font character. Names are resolved into
// glyphs.js via this alias; a name with no drawn path in the table falls back to the text icon.
const DOCTRINE_TELL_GLYPH_ALIAS = Object.freeze({
  warning: 'warn',       // the drawn triangle-and-bang
  danger: 'err',         // drawn stop mark — the palette's ⊘ prohibition mark has no path yet
  target: 'iff_target',
  info: 'info',
  chevron: 'iff_ally',
});
// Warning-family tells render the amber drawn mark; every other tell is the red danger mark.
const TELL_WARNING_KINDS = new Set([
  'TETHER', 'PROW', 'DISH', 'LAUNCH', 'CURTAIN', 'STALK', 'SCAN', 'SEAL', 'BAIT', 'COVER', 'PEEL',
]);
function tellGlyphName(tellId) {
  // Every tell is a warning about to happen, so every chip carries the drawn triangle; the family
  // is the mark's colour (red danger, amber caution — see .sf-tell__icon). The palette's danger
  // mark has no drawn path and its stand-in is an X, which a stranger reads as a close button.
  if (hasGlyph('warn')) return 'warn';
  const paletteState = TELL_WARNING_KINDS.has(tellId) ? 'warning' : 'danger';
  const named = SEMANTIC_PALETTE[paletteState] && SEMANTIC_PALETTE[paletteState].glyph;
  const name = named && DOCTRINE_TELL_GLYPH_ALIAS[named];
  return name && hasGlyph(name) ? name : null;
}
const TELL_POOL_SIZE = 3;
// CW-TELLS: the HUD chip never under-telegraphs the sim's hold-fire window — the doctrine beat
// is the design's 0.6 s floor (36 fixed ticks, 03_COMBAT §9), so the chip's fallback floor and
// default window are the same 36.
const DEFAULT_TELEGRAPH_TICKS = 36;
const TELL_VISUAL_WIDTH = 240;
const TELL_VISUAL_HEIGHT = 30;
const TELL_LAYOUT_GAP = 8;
// Every tell id that can dress a chip slot. Swap/retire paths clear the whole set so a reused
// slot never carries two kind classes at once.
const TELL_KIND_CLASSES = Object.freeze([
  'sf-tell--FLYBY', 'sf-tell--TETHER', 'sf-tell--PROW', 'sf-tell--DISH', 'sf-tell--CHARGE', 'sf-tell--LAUNCH', 'sf-tell--INCOMING',
  'sf-tell--CALL', 'sf-tell--MINES', 'sf-tell--ANCHOR', 'sf-tell--GHOST', 'sf-tell--FUSE',
  'sf-tell--BROADSIDE', 'sf-tell--VENT', 'sf-tell--FINAL', 'sf-tell--CURTAIN', 'sf-tell--FURNACE',
  'sf-tell--IRIS', 'sf-tell--STALK', 'sf-tell--SCAN', 'sf-tell--RETURN', 'sf-tell--SEAL',
  'sf-tell--FLANK', 'sf-tell--BAIT', 'sf-tell--PUNISH', 'sf-tell--COVER', 'sf-tell--PEEL',
]);
const TELL_OBSTACLE_OWNERS = new Set([
  'decision', 'vitals', 'hud-rail', 'orrery', 'radar', 'caption', 'flight-caption',
  'receipt', 'alert', 'swarm-callout', 'touch-control', 'responsive-overlay',
]);
const HALO_TAG_H = 20; // markerCanvas.js drawHaloTag plate height
const HALO_TAG_CHAR_W = 8; // generous 12px glyph advance; no canvas measure on the HUD path
const HALO_TAG_TELL_PAD = 4;

/**
 * The screen box of a visible threat-halo edge tag, from the lean record markerCanvas paints
 * (mirrors haloTagBox/drawHaloTag in markerCanvas.js). The HUD tell placer reserves it so a
 * doctrine chip never covers the tag. Pure; no layout reads.
 */
export function haloEdgeTagScreenBox(rec, pad = 0) {
  if (!rec || !rec.show || !rec.tagShow) return null;
  const x = Number(rec.x);
  const y = Number(rec.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const kind = String(rec.tagKind || '');
  // The tag plate carries the kind word only; 8 px/char over-estimates 12px bold text.
  const w = Math.ceil(8 + kind.length * HALO_TAG_CHAR_W + 8);
  const side = rec.tagSide || 'in';
  const edge = rec.edge || 'top';
  let left;
  let top;
  if (side === 'after') {
    left = x + 17;
    top = y - HALO_TAG_H / 2;
  } else if (side === 'before') {
    left = x - 17 - w;
    top = y - HALO_TAG_H / 2;
  } else if (side === 'in-after' || side === 'in-before') {
    left = side === 'in-after' ? x - 13 : x + 13 - w;
    top = edge === 'bottom' ? y - 15 - HALO_TAG_H : y + 15;
  } else if (edge === 'bottom') {
    left = x - w / 2;
    top = y - 15 - HALO_TAG_H;
  } else if (edge === 'left') {
    left = x + 17;
    top = y - HALO_TAG_H / 2;
  } else if (edge === 'right') {
    left = x - 17 - w;
    top = y - HALO_TAG_H / 2;
  } else {
    left = x - w / 2;
    top = y + 15;
  }
  const p = Math.max(0, Number(pad) || 0);
  return { x: left - p, y: top - p, width: w + p * 2, height: HALO_TAG_H + p * 2 };
}
export function doctrineTellKind(payload) {
  if (!payload) return null;
  // Hostile-hands phases specialize the shared kinds: a charging enemy's throw and the mass it
  // releases are different player decisions, so they carry different tells.
  if (payload.phase === 'body_launch') return 'LAUNCH';
  if (payload.phase === 'incoming_mass') return 'INCOMING';
  // The Tug's load is a thing to take, not a shot to hide from.
  if (payload.phase === 'load_draw') return 'LOAD';
  // CW-TELLS (INV-21 item 5): an Enemy Mind fact rides the same chip family through the pure
  // presentation mapper — the mind's decisions are player-facing tells, not debug output.
  if (payload.kind === 'mind_decision' || payload.kind === 'mind_mistake') {
    const fact = { ...payload, kind: payload.kind === 'mind_mistake' ? 'mistake' : 'decision' };
    return enemyMindTell(fact)?.tellId || null;
  }
  const byKind = DOCTRINE_TELL_BY_KIND[String(payload.kind || '')];
  if (byKind) return byKind;
  return DOCTRINE_TELL_BY_ID[String(payload.doctrineId || '')] || null;
}

const TELL_URGENCY = Object.freeze({ INCOMING: 3, LAUNCH: 2 });
/** The one tell that speaks: most urgent kind, nearest carrier; `count` = live tells of that kind. */
function doctrineTellSlotSource(state, slot) {
  return slot.dangerTell
    ? resolveDoctrineDangerTellSource(state, slot.dangerTell, drawnBodyForId(state, slot.entityId))
    : state.entities?.get?.(slot.entityId);
}

/**
 * The identity of the words a tell chip is actually carrying. The chip is seated from its measured
 * box, so a measurement taken before the lead's final sentence (or its pack count) was written is
 * a box for different words — the old bug read `COMING Sidestep…` because the width came from a
 * hint-less chip and the sentence was restored after it. Geometry is cached and refreshed under
 * this key, so the seat always describes the words on the glass.
 */
export function doctrineTellGeometryKey(tellId, hint, count = 1) {
  const n = Number.isInteger(count) && count > 1 ? count : 0;
  return `${tellId || ''}\u0000${hint || ''}\u0000${n}`;
}

export function queueDoctrineTellGeometryRead(slot, cache, doc, schedule = afterLayout) {
  const key = slot.geometryKey;
  if (!key || slot.geometryRead || cache.has(key)) return;
  const chip = slot.el;
  const compact = chip.classList.contains('is-compact');
  // A compact chip can show its warning right away. Its hidden specimen keeps the full words laid
  // out for the exact size, even if the provisional size has no full-size seat yet.
  const sample = compact ? chip.cloneNode(true) : chip;
  if (compact) {
    sample.classList.remove('is-compact', 'is-pulse');
    sample.style.visibility = 'hidden';
    chip.parentNode.appendChild(sample);
  }
  const read = () => {
    if (compact) schedule(doc, () => sample.remove(), { writes: true });
    if (slot.geometryRead !== read) return;
    slot.geometryRead = null;
    if (slot.geometryKey !== key || cache.has(key) || !sample.isConnected || sample.hidden
        || sample.style.display === 'none' || sample.classList.contains('is-compact')) return;
    const box = sample.getBoundingClientRect?.();
    if (!(box?.width > 0 && box?.height > 0)) return;
    slot.geometry = { width: box.width + 8, height: box.height + 8 };
    cache.set(key, slot.geometry);
  };
  slot.geometryRead = read;
  if (!schedule(doc, read)) {
    slot.geometryRead = null;
    if (compact) sample.remove();
  }
}

function pickLeadTell(slots, state) {
  const me = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  let best = null;
  let bestRank = -1;
  let bestD = Infinity;
  const counts = new Map();
  for (const slot of slots) {
    if (slot.age >= Infinity || (slot.dangerTell
        && doctrineTellPresentationTick(state, slot.dangerTell) > slot.expiresAtTick)) continue;
    counts.set(slot.tellId, (counts.get(slot.tellId) || 0) + 1);
    const rank = TELL_URGENCY[slot.tellId] || 1;
    const ent = doctrineTellSlotSource(state, slot);
    const d = me && me.pos && ent && ent.pos ? Math.hypot(ent.pos.x - me.pos.x, ent.pos.z - me.pos.z) : 0;
    if (rank > bestRank || (rank === bestRank && d < bestD)) { best = slot; bestRank = rank; bestD = d; }
  }
  return best ? { slot: best, count: counts.get(best.tellId) } : null;
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

/** Return true when screen coordinate (x, y) falls inside any padded HUD panel rectangle. */
export function pointInHudPanels(x, y, rects, pad = 12) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Array.isArray(rects)) return false;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r) continue;
    const left = Number(r.left ?? r.x);
    const top = Number(r.top ?? r.y);
    const right = Number.isFinite(r.right) ? r.right : left + Number(r.width ?? r.w ?? 0);
    const bottom = Number.isFinite(r.bottom) ? r.bottom : top + Number(r.height ?? r.h ?? 0);
    if (![left, top, right, bottom].every(Number.isFinite)) continue;
    if (right <= left || bottom <= top) continue;
    if (x >= left - pad && x <= right + pad && y >= top - pad && y <= bottom + pad) return true;
  }
  return false;
}

/**
 * Place one transient doctrine tell without covering the persistent objective/vitals/action/radar
 * anchors. `projected` is the authoritative worldToScreen result; the returned direction always
 * follows that original projection even when the chip yields to a reserved HUD rectangle.
 * Pass `{ edgeAnchor: true, origin }` to pin the chip to the viewport edge in the threat's
 * direction (no playfield wire across the ship).
 */
const doctrineSubjectReserved = { x: 0, y: 0, width: 0, height: 0 };

export function resolveDoctrineTellPlacement(
  width,
  height,
  projected,
  slotIndex = 0,
  extraReserved = null,
  previousOffset = null,
  dimensions = null,
  opts = null,
) {
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  const px = Number(projected && projected.x);
  const py = Number(projected && projected.y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;

  const chipWidth = Math.min(Number(dimensions?.width) || TELL_VISUAL_WIDTH, w - 16);
  const chipHeight = Math.min(Number(dimensions?.height) || TELL_VISUAL_HEIGHT, h - 16);
  const halfW = chipWidth / 2;
  const halfH = chipHeight / 2;
  const centerX = w / 2;
  const centerY = h / 2;
  const edgeAnchor = !!(opts && opts.edgeAnchor === true);
  const originX = edgeAnchor && Number.isFinite(opts?.origin?.x) ? opts.origin.x : centerX;
  const originY = edgeAnchor && Number.isFinite(opts?.origin?.y) ? opts.origin.y : centerY;
  let dx = (projected?.behind ? w - px : px) - originX;
  let dy = (projected?.behind ? h - py : py) - originY;
  const length = Math.hypot(dx, dy);
  if (length < 0.001) {
    dx = 0;
    dy = -1;
  } else {
    dx /= length;
    dy /= length;
  }
  const directionDeg = Math.atan2(dy, dx) * 180 / Math.PI;
  const onScreen = !!(projected && projected.onScreen);
  const stackOffset = Math.max(0, Math.min(TELL_POOL_SIZE - 1, Math.floor(Number(slotIndex) || 0)))
    * (chipHeight + 6);
  let x;
  let y;
  if (onScreen && !edgeAnchor) {
    x = Math.max(halfW + TELL_LAYOUT_GAP, Math.min(w - halfW - TELL_LAYOUT_GAP, px));
    y = Math.max(halfH + TELL_LAYOUT_GAP,
      Math.min(h - halfH - TELL_LAYOUT_GAP, py - 38 - stackOffset));
  } else {
    const edgePad = edgeAnchor ? 24 : TELL_LAYOUT_GAP;
    const extentX = Math.max(1, centerX - halfW - edgePad);
    const extentY = Math.max(1, centerY - halfH - edgePad);
    const tx = Math.abs(dx) > 0.001 ? extentX / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 0.001 ? extentY / Math.abs(dy) : Infinity;
    const edgeDistance = Math.min(tx, ty);
    x = centerX + dx * edgeDistance;
    y = centerY + dy * edgeDistance - stackOffset;
    x = Math.max(halfW + edgePad, Math.min(w - halfW - edgePad, x));
    y = Math.max(halfH + edgePad, Math.min(h - halfH - edgePad, y));
  }

  const layout = resolveObjectiveHudLayout(w, h);
  const reserved = [layout.objective, layout.vitals, layout.action, layout.rightDock, layout.commandDeck]
    .filter(Boolean);
  // Live-measured extras (the top-left context strip — a nominal rect cannot know when it is
  // populated or how tall content makes it, so the caller passes its measured box). Empty stays
  // unreserved, so a collapsed strip never deflects chips from open field.
  if (extraReserved) reserved.push(...[].concat(extraReserved).filter(Boolean));
  // A callout never covers the body it warns about. The caller supplies the projected hull
  // footprint; it joins the same obstacle solver as persistent HUD panels and earlier callouts.
  const subject = opts && opts.subjectRect;
  if (subject) {
    const sx = Number(subject.x ?? subject.left);
    const sy = Number(subject.y ?? subject.top);
    const sw = Number(subject.width ?? subject.w);
    const sh = Number(subject.height ?? subject.h);
    if ([sx, sy, sw, sh].every(Number.isFinite) && sw > 0 && sh > 0) {
      doctrineSubjectReserved.x = sx;
      doctrineSubjectReserved.y = sy;
      doctrineSubjectReserved.width = sw;
      doctrineSubjectReserved.height = sh;
      reserved.push(doctrineSubjectReserved);
    }
  }
  const asRect = (cx, cy) => ({
    x: cx - halfW,
    y: cy - halfH,
    width: chipWidth,
    height: chipHeight,
  });
  // Retain a valid offset from this same projected body as it moves. This avoids
  // labels swapping sides on successive frames while still yielding immediately
  // to another label or a newly opened HUD/control region.
  if (onScreen && !edgeAnchor && previousOffset && Number.isFinite(previousOffset.x) && Number.isFinite(previousOffset.y)) {
    const priorX = px + previousOffset.x, priorY = py + previousOffset.y;
    if (priorX >= halfW + TELL_LAYOUT_GAP && priorX <= w - halfW - TELL_LAYOUT_GAP
      && priorY >= halfH + TELL_LAYOUT_GAP && priorY <= h - halfH - TELL_LAYOUT_GAP
      && reserved.every((anchor) => !rectsOverlap(asRect(priorX, priorY), anchor))) {
      return { x: priorX, y: priorY, width: chipWidth, height: chipHeight, onScreen, directionDeg, edgeAnchored: false };
    }
  }
  for (let pass = 0; pass < reserved.length; pass++) {
    const collision = reserved.find((anchor) => rectsOverlap(asRect(x, y), anchor));
    if (!collision) break;
    // A corner chip can touch two stacked anchors (objective + vitals, or right dock + action).
    // Consider the outer edge of every reserved rectangle so one adjustment can clear the stack.
    const candidates = reserved.flatMap((anchor) => [
      { x, y: anchor.y - halfH - TELL_LAYOUT_GAP },
      { x, y: anchor.y + anchor.height + halfH + TELL_LAYOUT_GAP },
      { x: anchor.x - halfW - TELL_LAYOUT_GAP, y },
      { x: anchor.x + anchor.width + halfW + TELL_LAYOUT_GAP, y },
    ]).map((candidate) => ({
      x: Math.max(halfW + TELL_LAYOUT_GAP, Math.min(w - halfW - TELL_LAYOUT_GAP, candidate.x)),
      y: Math.max(halfH + TELL_LAYOUT_GAP, Math.min(h - halfH - TELL_LAYOUT_GAP, candidate.y)),
    })).filter((candidate) => reserved.every((anchor) => !rectsOverlap(asRect(candidate.x, candidate.y), anchor)));
    if (!candidates.length) {
      // A corner can require moving on both axes at once. Try the bounded set of
      // obstacle edges before giving up this frame.
      const xs = [x], ys = [y];
      for (const anchor of reserved) {
        xs.push(anchor.x - halfW - TELL_LAYOUT_GAP, anchor.x + anchor.width + halfW + TELL_LAYOUT_GAP);
        ys.push(anchor.y - halfH - TELL_LAYOUT_GAP, anchor.y + anchor.height + halfH + TELL_LAYOUT_GAP);
      }
      for (const cx of xs) for (const cy of ys) {
        const candidate = { x: Math.max(halfW + TELL_LAYOUT_GAP, Math.min(w - halfW - TELL_LAYOUT_GAP, cx)),
          y: Math.max(halfH + TELL_LAYOUT_GAP, Math.min(h - halfH - TELL_LAYOUT_GAP, cy)) };
        if (reserved.every(anchor => !rectsOverlap(asRect(candidate.x, candidate.y), anchor))) candidates.push(candidate);
      }
      if (!candidates.length) return null;
    }
    candidates.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    x = candidates[0].x;
    y = candidates[0].y;
  }

  return { x, y, width: chipWidth, height: chipHeight, onScreen, directionDeg, edgeAnchored: edgeAnchor };
}

// Crossfading text write for heading/objective updates: flips data-swap ("a" <-> "b") only when
// replacing a previously seated non-empty value, and stays instant under reduced motion.
function setTextSwap(el, text) {
  if (!el) return;
  if (el._sfText === text) return;
  const hadPrev = typeof el._sfText === 'string' && el._sfText.length > 0;
  setText(el, text);
  if (!el.dataset) return;
  const reduced = globalThis.document?.documentElement?.classList?.contains('sf-reduce-motion') === true;
  if (reduced || !text) {
    if (el.dataset.swap) delete el.dataset.swap;
  } else if (hadPrev) {
    el.dataset.swap = el.dataset.swap === 'a' ? 'b' : 'a';
  }
}

// The objective/target edge arrow's rotation used to ride --sf-arrow-angle on the whole arrow —
// a custom-property write whose recalc covered the label too. Rotate the glyph itself (the node
// that actually turns); null restores the sheet's transform for the on-screen diamond.
function setArrowAngle(el, angleRad) {
  const glyph = el && (el._sfGlyph || (el._sfGlyph = el.querySelector?.('.sf-objarrow__glyph')));
  if (glyph) setStyle(glyph, 'transform', angleRad == null ? '' : `translate(-50%,-50%) rotate(${angleRad}rad)`);
}
// World-anchored marks: a one-frame off-screen flicker (edge crossing, a late mesh admission)
// hard-blinks the mark. Writers stamp `el._sfOkAt` on every good projection; consumers keep the
// mark visible through a grace window so an edge-straddling read is a dip, not a strobe.
const WORLD_MARK_GRACE_MS = 150;
function markStillLive(el) {
  return !!el && (performance.now() - (el._sfOkAt || 0)) < WORLD_MARK_GRACE_MS;
}
function stampMarkLive(el) {
  el._sfOkAt = performance.now();
}

function injectDeathStyle() {
  if (document.getElementById('sf-death-style')) return;
  const s = document.createElement('style');
  s.id = 'sf-death-style';
  s.textContent = `
  .sf-death { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center;
    gap:8px; z-index:1500; pointer-events:none; opacity:0; }
  .sf-death[hidden] { display:none !important; }
  .sf-death.show { animation:sf-death-seq 2.4s ease forwards; }
  @keyframes sf-death-seq { 0%{opacity:0;} 8%{opacity:1;} 70%{opacity:1;} 100%{opacity:0;} }
  .sf-death__big { font-family:var(--k-display); font-weight:800; font-size:var(--dp-fs-title); line-height:.9; letter-spacing:-.02em; color:var(--k-red); }
  .sf-death__sub { font-family:var(--k-text); font-size:var(--dp-fs-read); color:var(--k-bone-62); }
  body.sf-deathflash::after { content:''; position:fixed; inset:0; z-index:1400; pointer-events:none;
    background:rgb(6 8 15 / .35); animation:sf-deathflash .7s ease forwards; }
  @keyframes sf-deathflash { 0%{opacity:0;} 15%{opacity:1;} 100%{opacity:0;} }
  `;
  document.head.appendChild(s);
}

// An anchored marker must never precede the hull it marks. state.render.meshes is the renderer's
// submitted-roots map: a registered root with mesh.visible === false is held back (runway, pending
// authored decode, publication gap) and a hull type with no root has not been admitted yet. The sim
// position still projects on-screen in both cases, which is exactly the marker-over-nothing bug.
// When the meshes map is absent entirely (headless/tests) keep the sim anchor; entities flagged
// _noMesh never own a hull and keep theirs too. The returned point is the presented pose converted
// back to world space so the marker tracks what is actually drawn, not the latest tick.
export function presentedEntityAnchorPos(state, entity, out, requireCurrentLife = false) {
  if (!entity) return null;
  const meshes = state.render && state.render.meshes;
  if (!meshes || typeof meshes.get !== 'function') return entity.pos || null;
  const mesh = entity.id != null ? meshes.get(entity.id) : null;
  if (mesh) {
    if (mesh.userData?.presentationEntityId != null && mesh.userData.presentationEntityId !== entity.id) return null;
    if ((requireCurrentLife || mesh.userData?.presentationOccupantGeneration != null)
      && mesh.userData?.presentationOccupantGeneration !== entity.occupantGeneration) return null;
    const pos = mesh.position;
    if (mesh.visible !== true || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
    if (!requireCurrentLife && mesh.userData?.asteroidInstanceBody) return readPresentedWorldPosition(state, entity, out);
    const origin = state.world && state.world.frameOrigin;
    out.x = pos.x + (origin && Number.isFinite(origin.x) ? origin.x : 0);
    out.y = requireCurrentLife && Number.isFinite(pos.y) ? pos.y + (Number.isFinite(origin?.y) ? origin.y : 0) : 0;
    out.z = pos.z + (origin && Number.isFinite(origin.z) ? origin.z : 0);
    return out;
  }
  return !requireCurrentLife && entity._noMesh === true && entity.pos ? entity.pos : null;
}

// The warning and pilot gap use the same drawn life (including instanced
// bodies) as the halo. The caller may borrow world for the radius sample.
export function projectPresentedHudAnchor(state, projections, entity, world, screen, offsetX = 0) {
  readPresentedWorldPosition(state, entity, world);
  world.x += offsetX;
  return projections.project(world, screen, entity, offsetX);
}

export function createHud(ctx, alerts, { adventure: startAdventure = true } = {}) {
  const { state, helpers } = ctx;
  const projections = createScreenProjectionMemo(helpers.worldToScreen);
  const root = document.getElementById('hud');
  // The HUD is rebuilt when the UI system is re-initialised (for example after a runtime
  // recovery). Keep every bus subscription owned by this instance so a detached HUD cannot
  // continue doing work or retain its old state through the shared bus.
  const hudUnsubscribers = [];
  // The one owner of measured HUD geometry (hudGeometry.js): every placer below reads rectangles, content
  // heights and the few computed-style words from its cache, which is filled where the browser has already
  // laid out (ResizeObserver callback, a task after paint). Nothing in a frame or a placement flush asks
  // the DOM where a plate is. A real change re-seats the lanes once through onChange.
  const geometry = createHudGeometry({ avoidSelectors: AVOID_SELECTORS, onChange: applyMeasuredHudGeometry });
  // Consume the boxes the observer just published. Requesting another survey here used to
  // re-query every avoid selector and read every plate again after each caption or panel resize.
  function applyMeasuredHudGeometry() {
    invalidateObjectiveEdgeBoxes();
    markReceiptPlacementStale();
    publishClusterReserve();
    publishLeftReserve();
    reseatGoalMarkerForLayout();
  }
  setHudGeometry(document, geometry);
  hudUnsubscribers.push(() => { setHudGeometry(document, null); geometry.destroy(); });
  // The goal caption's size follows CSS (text scale and wrapping), not a per-character guess. Read
  // its laid-out box through the geometry cache when its text or the text scale changes; the frame
  // path only reads the cached rect.
  function remeasureGoalLabel() {
    if (!arrowLabel) return;
    geometry.touch(arrowLabel);
    geometry.refreshTouched();
  }
  // Presentation input record (src/ui/hudLeanInputs.js): one per HUD; each family paints only when
  // its slice changed or its own animation is live.
  const hudLean = createHudLeanInputs();
  const hudLeanView = createHudLeanView();
  // The HUD frame is the single pre-paint placement owner. Event bursts only mark it dirty.
  let receiptLanePlacementDirty = true;
  let receiptIdleSlowTicks = 0;
  let receiptGeometryReusable = false;
  let receiptGeometryKeep = false;
  function invalidateReceiptLane(clearGeometry = true, { layout = false, captionNode = null } = {}) {
    // Content and layout edges can add or remove plates. A layout change can also move
    // a plate without resizing it (e.g. switching the touch deck's handedness).
    if (layout) geometry.refresh();
    // Captions have their own placement list. A change of words (or wrapping inside a capped
    // box) needs that node's new scroll height, not the entire world-label avoid set.
    if (captionNode) {
      geometry.touch(captionNode);
      geometry.refreshTouched();
    } else invalidateAvoidRects(document);
    staleKeptQueries();
    markReceiptPlacementStale(clearGeometry);
  }
  function markReceiptPlacementStale(clearGeometry = true) {
    receiptLanePlacementDirty = true;
    // The lane, its cards and the caption may move — even an unchanged obstacle member
    // set must re-measure on the next snapshot refresh.
    flightTextObstacleGeomStale = true;
    if (clearGeometry) {
      receiptGeometryReusable = false;
      receiptGeometryKeep = false;
    }
    if (!receiptGeometryRects) {
      // A content change before the first measured flush still asks the next flush to retain the
      // geometry it measures, so subsequent content changes can reuse it.
      if (!clearGeometry) receiptGeometryKeep = true;
      return;
    }
    if (!clearGeometry) {
      // Content-only change (toast/alert/caption text or show/hide): unrelated HUD obstacles did
      // not move, so keep their measured rects and re-measure only the lane/card/caption through
      // the style-write eviction. Keep structural selector membership and drop only dynamic keys.
      receiptGeometryReusable = true;
      receiptGeometryKeep = true;
      receiptGeometryRects.bm = null;
      receiptGeometryRects.ch = null;
      if (receiptGeometryRects.q) {
        receiptGeometryRects.q.delete('.sf-tell.is-on');
        receiptGeometryRects.q.delete('.sf-stuntcall:not([hidden])');
        receiptGeometryRects.q.delete('#alerts .sf-alert:not([hidden])');
        receiptGeometryRects.q.delete('.sf-caption.show, .sf-toast:not(.sf-toast--out)');
        receiptGeometryRects.q.delete('.sf-crun, .sf-sj__col');
      }
      return;
    }
    // A layout/settings/content invalidation makes every cached rect and selector list stale.
    // The 10 Hz busy-lane safety tick re-places through `refreshReceiptLanePlacement` instead.
    receiptGeometryRects.clear();
    receiptGeometryRects.bm = null;
    receiptGeometryRects.ch = null;
    receiptGeometryRects.q = null;
    receiptGeometryRects.resp = null;
    receiptGeometryRects.gap = null;
  }
  // The busy-lane safety tick may re-place against the last measured geometry. It never wins over a
  // real invalidation: that frame must re-measure so the placement reflects the current DOM.
  function refreshReceiptLanePlacement() {
    if (receiptLanePlacementDirty) return;
    receiptLanePlacementDirty = true;
    receiptGeometryReusable = receiptGeometryRects !== null;
    receiptGeometryKeep = true;
  }
  const on = (event, listener, opts = undefined) => {
    if (!ctx.bus || typeof ctx.bus.on !== 'function') return null;
    const unsubscribe = ctx.bus.on(event, listener, opts);
    if (typeof unsubscribe === 'function') hudUnsubscribers.push(unsubscribe);
    return unsubscribe;
  };
  root.innerHTML = '';
  const sharedMarkerCanvas = ctx.markerCanvas || null;
  const markerCanvas = sharedMarkerCanvas || createMarkerCanvas(root);
  const ownsMarkerCanvas = !sharedMarkerCanvas && !!markerCanvas;
  root.dataset.objectiveHierarchy = 'one-objective-one-action-one-threat';

  // The context rail stays separate from the ORRERY flight instrument.
  const leftContext = document.createElement('div');
  leftContext.className = 'sf-leftcontext';
  // FRONTEND_PROGRAM Wave 1: the contextual column (comms tape, log, objective, first-use card) is
  // ONE comms strip anchored top-left, and the instrument cluster owns the bottom-left. Stacked
  // together they made the screen bottom-heavy and pushed the column off the top at 1280x720.
  // Modules that adopt into the column find it by class, so its parent is free to change.
  root.appendChild(leftContext);

  // PQ-195.02: the capture-fork instrument is a TRANSIENT contextual entry, not an anchor. It
  // attaches itself into this existing column only while the SP-07 load is the player's situation
  // (towing it, or bringing it to the catcher fork) and fully detaches when it is not.
  const forkInstrument = createForkInstrument();
  const ionStormHud = mountIonStormHud(root, state);
  const travelVectorHud = mountTravelVectorHud(root, state, helpers);
  forkInstrument.mount(leftContext);

  // FB-012 — mount the stunt callout layer from the flight HUD path. Adventure now names its
  // stunts; the Crucible-only score fields stay gated inside the layer itself. Idle-quiet: the
  // layer's update returns false and stops listening for frames when nothing is on screen.
  ensureStuntCallout({ state, bus: ctx.bus, onFlightTextGeometryChange: invalidateTransientOverlayGeometry });
  ensureFirstBeatCentre({ bus: ctx.bus });

  // Reserve the active Cluster's rendered height for the comms strip. A viewport scale
  // step can change that height, so both ResizeObserver and resize publish the same value.
  const publishClusterReserve = () => {
    const occupant = orreryClusterEl;
    if (!occupant) return;
    const rect = geometry.rect(occupant);
    if (!rect) return; // the geometry owner re-publishes once the cluster has been laid out
    const h = Math.max(0, (typeof window !== 'undefined' ? window.innerHeight : 0) - rect.top);
    setCssVar(root, '--sf-cluster-h', `${Math.ceil(h)}px`);
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    hudUnsubscribers.push(ownListener(window, 'resize', publishClusterReserve));
  }
  // DSK-B8: the top-left contextual column is the layout owner for the left margin — the mission
  // tracker, objectives and nav readout stack down it. Publish its measured bottom so a panel that
  // belongs under that column (BLACKBOX RUNS, mounted by the expedition feature in #ui-root) seats
  // below it in the authored gap instead of drawing over the tracker. Published on a real geometry
  // change only; removed when the column is empty, which returns such a panel to its authored top.
  const publishLeftReserve = () => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const rect = geometry.rect(leftContext);
    const style = document.documentElement.style;
    const value = rect?.height > 1 ? `${Math.ceil(rect.bottom)}px` : '';
    // The column's left edge and width ride along, so a panel seated under it lines up with the
    // objective plate's edges instead of floating on an edge and width of its own.
    const left = value ? `${Math.round(rect.left)}px` : '';
    const width = value ? `${Math.round(rect.width)}px` : '';
    if (style.getPropertyValue?.('--sf-leftcontext-bottom') === value
      && style.getPropertyValue?.('--sf-leftcontext-left') === left
      && style.getPropertyValue?.('--sf-leftcontext-width') === width) return;
    for (const [name, v] of [['--sf-leftcontext-bottom', value], ['--sf-leftcontext-left', left], ['--sf-leftcontext-width', width]]) {
      if (v) style.setProperty(name, v);
      else style.removeProperty(name);
    }
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    hudUnsubscribers.push(ownListener(window, 'resize', publishLeftReserve));
  }
  root.classList.add('sf-hud--cluster');
  // Comms is initialized a few lines before createHud() by uiRoot. Adopt the existing feed into the
  // context rail now that its stable home exists; the module keeps an absolute fallback for boot.
  const existingComms = document.getElementById('sf-comms');
  if (existingComms) leftContext.prepend(existingComms);
  // J07 comms ribbon. The FEED was already adopted into this column; the two floating chrome
  // buttons were not -- .sf-comm-backlog-btn sat at (20,20) and #sf-contact-hail at (85,20), a
  // detached pair of boxes in the top-left corner with nothing around them.
  //
  // They are adopted into a quiet frequency tape at the head of the contextual column: one row,
  // a channel label, and the two live nodes re-parented rather than rebuilt. Re-parenting is the
  // same trick the feed above uses, and it keeps every listener those modules installed.
  // HUD-2 Item 4: unified top-right calm utility bar. Adopts Field Build, compact Overhead,
  // COMMS, HAIL, and RADIO into one aligned horizontal row right-aligned with the minimap.
  const utilityRow = document.createElement('div');
  utilityRow.id = 'sf-visor-utility-row';
  utilityRow.className = 'sf-visor-utility-row';
  utilityRow.setAttribute('role', 'toolbar');
  utilityRow.setAttribute('aria-label', 'Flight utilities');
  root.appendChild(utilityRow);

  const commsTape = document.createElement('div');
  commsTape.className = 'sf-commtape';
  commsTape.innerHTML = '<span class="sf-commtape__band">RADIO</span>'
    + '<span id="news-ticker" class="sf-commtape__news" hidden></span>'
    + '<span class="sf-commtape__slots"></span>';
  const newsTickerHost = commsTape.querySelector('#news-ticker');
  const commsTapeSlots = commsTape.querySelector('.sf-commtape__slots');
  // Order left-to-right inside the top-right utility row:
  // Field Build · Overhead · COMMS · HAIL · RADIO
  // Class lookups ride live collections (an index into a list the DOM keeps current), so the
  // once-a-second adoption pass never runs a selector scan.
  const liveByClass = (cls) => {
    let list = null;
    return () => {
      if (!list && typeof document.getElementsByClassName === 'function') list = document.getElementsByClassName(cls);
      return list ? (list[0] || null) : (document.querySelector?.(`.${cls}`) || null);
    };
  };
  const fieldBuildPill = liveByClass('fb-pill-btn');
  const commBacklogBtn = liveByClass('sf-comm-backlog-btn');
  const UTILITY_ROW_SPECS = [
    () => fieldBuildPill(),
    () => {
      const rt = document.getElementById('race-tape');
      return rt && rt.dataset?.compact === 'true' ? rt : null;
    },
    () => document.getElementById('sf-comm-backlog-btn') || commBacklogBtn(),
    () => document.getElementById('sf-contact-hail'),
    () => document.getElementById('sf-comm-trace-host'),
    () => {
      const band = document.getElementById('sf-band-hud');
      const dragged = !!(state.settings?.ui?.hudLayout?.band);
      return band && !dragged ? band : null;
    },
  ];
  let adoptCommsTicks = 0;
  const adoptCommsChrome = () => {
    // The utility row only exists on screen at desktop size (visorHudSkin hides it under 1100x580);
    // a chip adopted into a hidden row has no rect, so a small window keeps them on the comms tape.
    const host = visorUtilityRowShown(document, typeof window !== 'undefined' ? window : null) ? utilityRow : commsTapeSlots;
    if (host === utilityRow) {
      for (const resolve of UTILITY_ROW_SPECS) {
        const node = resolve();
        if (!node) continue;
        if (node.parentNode !== utilityRow) utilityRow.appendChild(node);
      }
      // Keep the left-to-right order deterministic even when controls mount asynchronously.
      let prev = null;
      for (const resolve of UTILITY_ROW_SPECS) {
        const node = resolve();
        if (!node || node.parentNode !== utilityRow) continue;
        if (prev && prev.nextSibling !== node) {
          utilityRow.insertBefore(node, prev.nextSibling);
        }
        prev = node;
      }
    } else {
      for (const id of ['sf-comm-backlog-btn', 'sf-contact-hail', 'sf-comm-trace-host']) {
        const node = document.getElementById(id) || document.querySelector('.' + id);
        if (node && node.parentNode !== commsTapeSlots) commsTapeSlots.appendChild(node);
      }
    }
    const tapeEmpty = !commsTapeSlots.childElementCount && (!newsTickerHost || newsTickerHost.hidden);
    // The tape's hidden flag is written only when it flips (a settled tick writes nothing).
    if ((commsTape.getAttribute('hidden') !== null) === tapeEmpty) return;
    if (tapeEmpty) commsTape.setAttribute('hidden', '');
    else commsTape.removeAttribute('hidden');
  };
  adoptCommsChrome();
  // adoptCommsChrome has already run once, above. The extra frame is a second pass for chrome
  // that mounts after this HUD does — a convenience, not a requirement. Calling rAF bare made
  // createHud throw outright anywhere there is no rAF, which took the entire headless contact
  // roster suite down with `ReferenceError: requestAnimationFrame is not defined` before a
  // single assertion ran. A nicety must not be able to prevent the HUD from being built.
  const _commsAdoptFrame = typeof requestAnimationFrame === 'function'
    ? requestUiFrame(adoptCommsChrome)
    : null;
  leftContext.prepend(commsTape);
  // marketNews owns the feed and may have initialized before this HUD rebuilt its tape host.
  if (ctx.bus && typeof ctx.bus.emit === 'function') ctx.bus.emit('news:render');
  // Canvas markers retain numbers in CSS pixels. Only the ring uses instrument-space angles.
  const threatRing = {
    arcs: Array.from({ length: 3 }, () => ({ bearing: NaN, start: 0, end: 0 })),
    count: 0, load: 0, threat: 'clear', tether: 'idle',
  };

  // Weak-point reveals (BP-02): a scan pulse exposes a large hostile's soft spot. We keep this UI-side
  // (keyed by entity id, expiring) rather than on the sim entity — the target panel reads it to show
  // "where to hit" for the selected target. Populated by the scanner's flag-gated scan:weakPoint cue.
  const revealedWeakPoints = new Map();
  on('scan:weakPoint', (p) => {
    if (!p || p.entityId == null) return;
    revealedWeakPoints.set(p.entityId, { label: p.label, hint: p.hint, until: p.until || 0 });
  });

  // ---- top-left: mission tracker (shows the tracked mission objective + timer) ----
  const missionTracker = document.createElement('div');
  missionTracker.className = 'sf-mission-tracker';
  missionTracker.style.display = 'none';
  // Distance changes continuously; this is a labelled region, not a live region, so assistive
  // technology does not announce the objective again on every HUD refresh.
  missionTracker.setAttribute('role', 'region');
  missionTracker.setAttribute('aria-label', 'Active objective');
  missionTracker.innerHTML =
    '<div class="sf-mt-title mono"></div>' +
    '<div class="sf-mt-obj mono"></div>' +
    '<div class="sf-mt-time mono"></div>';
  // ORRERY: the objective's bearing as a small dial beside its words -- a ring, its quarter ticks,
  // and the amber needle toward the objective (the skin shows it; the old face never does)
  const mtDial = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  mtDial.setAttribute('class', 'sf-mt-dial');
  mtDial.setAttribute('viewBox', '0 0 34 34');
  mtDial.setAttribute('aria-hidden', 'true');
  mtDial.style.display = 'none';
  mtDial.innerHTML = '<circle cx="17" cy="17" r="13" class="sf-mt-dial__ring"/>'
    + '<path d="M17 2.5 L17 6.5 M31.5 17 L27.5 17 M17 31.5 L17 27.5 M2.5 17 L6.5 17" class="sf-mt-dial__ticks"/>'
    + '<g class="sf-mt-dial__needle"><path d="M14.4 17 L17 3.8 L19.6 17 Z"/><circle cx="17" cy="17" r="2.8"/></g>';
  missionTracker.prepend(mtDial);
  const mtNeedle = mtDial.querySelector('.sf-mt-dial__needle');
  let mtNeedleDeg = null;
  leftContext.appendChild(missionTracker);   // relocated into the bottom-left contextual column
  missionTracker.style.pointerEvents = 'auto';
  const objectiveHudDrag = createHudDragController({
    state, bus: ctx.bus, element: missionTracker, key: 'objective', documentRef: document,
  });
  const mtTitle = missionTracker.querySelector('.sf-mt-title');
  const mtObj = missionTracker.querySelector('.sf-mt-obj');
  const mtTime = missionTracker.querySelector('.sf-mt-time');
  const mtDelivery = document.createElement('div');
  mtDelivery.className = 'sf-mt-delivery';
  mtDelivery.hidden = true;
  const mtDeliveryTitle = document.createElement('b');
  const mtDeliveryPlace = document.createElement('span');
  const mtDeliveryStep = document.createElement('span');
  mtDeliveryStep.className = 'sf-mt-delivery__step';
  mtDelivery.append(mtDeliveryTitle, mtDeliveryPlace, mtDeliveryStep);
  missionTracker.insertBefore(mtDelivery, mtTime);
  const mtCompact = document.createElement('div');
  mtCompact.className = 'sf-mt-compact';
  const mtAction = document.createElement('div'); mtAction.className = 'sf-mt-compact-action';
  // The opening's taught-verb line names its key in brackets ('Latch the loose rock. (F)');
  // the line prints the words and the key as a key cap, the way every other prompt shows a key.
  const mtActionText = document.createElement('span');
  const mtActionKey = document.createElement('kbd');
  mtActionKey.className = 'dp-kbd sf-mt-key';
  mtActionKey.hidden = true;
  mtAction.append(mtActionText, mtActionKey);
  const mtReadings = document.createElement('div'); mtReadings.className = 'sf-mt-compact-readings';
  mtCompact.append(mtAction, mtReadings);
  const mtDetailsButton = document.createElement('button');
  mtDetailsButton.type = 'button'; mtDetailsButton.className = 'sf-mt-details-button';
  mtDetailsButton.textContent = 'Details';
  mtDetailsButton.setAttribute('aria-controls', 'sf-objective-details');
  mtDetailsButton.setAttribute('aria-expanded', 'false');
  const mtDetails = document.createElement('section');
  mtDetails.id = 'sf-objective-details'; mtDetails.className = 'sf-mt-details'; mtDetails.hidden = true;
  mtDetails.setAttribute('aria-label', 'Objective details');
  const mtDetailsText = document.createElement('div'); mtDetailsText.className = 'sf-mt-details-text';
  mtDetailsText.setAttribute('tabindex', '0');
  const mtDetailsClose = document.createElement('button'); mtDetailsClose.type = 'button';
  mtDetailsClose.textContent = 'Close'; mtDetailsClose.className = 'sf-mt-details-close';
  mtDetails.append(mtDetailsClose, mtDetailsText);
  missionTracker.insertBefore(mtCompact, mtTime);
  missionTracker.append(mtDetailsButton, mtDetails);
  const setMissionDetails = (open, returnFocus = false) => {
    mtDetails.hidden = !open;
    mtDetailsButton.setAttribute('aria-expanded', String(open));
    if (open) mtDetailsClose.focus?.();
    else if (returnFocus) mtDetailsButton.focus?.();
    flightTextObstaclesStale = true;
    alertLanePlacementStale = true;
    invalidateReceiptLane();
  };
  // Ctrl-drag belongs to the tracker, not its interactive disclosure or scroll surface.
  const protectMissionDetailsPointer = (event) => { if (event.ctrlKey) event.stopPropagation(); };
  mtDetailsButton.addEventListener('pointerdown', protectMissionDetailsPointer);
  mtDetails.addEventListener('pointerdown', protectMissionDetailsPointer);
  mtDetailsButton.addEventListener('click', () => setMissionDetails(mtDetails.hidden));
  mtDetailsClose.addEventListener('click', () => setMissionDetails(false, true));
  mtDetails.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMissionDetails(false, true); }
  });
  // The secondary tracker line carries tutorial captions; it is a labelled line inside the
  // tracker's existing region, not a second live region.
  if (mtTime) mtTime.setAttribute('aria-label', 'Tutorial caption');
  const objectiveRecall = createObjectiveRecall();
  let lastFlightObjectiveOwner = null;
  let temporaryCircuit = false;
  if (ctx.bus) {
    // The simulation's corridor registration is local to its realm. Use the
    // same public launch and exit events as the racing HUD.
    on('game:new', opts => { temporaryCircuit = opts?.racingSession === true; });
    for (const event of ['game:load', 'save:restoring', 'game:exitToMenu']) {
      on(event, () => { temporaryCircuit = false; });
    }
    // FB-065 — the three condition states the sim already emits, surfaced on the objective
    // slot this same tracker owns. Progress never voices; the break voices once at mission
    // priority (announceTermBreak skips the already-voiced 'forfeit' half).
    on('mission:conditionPending', (p) => noteMissionTermEvent(state, p, 'pending'));
    // W-TENDER: tender_window's count of 2 is internal bookkeeping (the desk-sale stamp, then the
    // "sold before close" stamp), not a fraction the player works toward — a '1/2' would read as
    // if the premium needed two of something. Its progress tick is not surfaced; the objective
    // line keeps the desk's own count ('Sell 190u … at Forge Foundry') as the measure.
    on('mission:conditionProgress', (p) => {
      if (p && p.conditionId === 'tender_window') return;
      noteMissionTermEvent(state, p, 'progress');
    });
    on('mission:conditionSatisfied', (p) => noteMissionTermEvent(state, p, 'satisfied'));
    on('mission:conditionBroken', (p) => {
      noteMissionTermEvent(state, p, 'broken');
      announceTermBreak(ctx.bus, p);
    });
    // A settled or removed contract stops speaking — stale words must never outlive the job.
    on('mission:failed', (p) => {
      const terms = state.ui && state.ui.missionTerms;
      if (terms && p && p.missionId != null) delete terms[String(p.missionId)];
    });
    on('mission:completed', (p) => {
      const terms = state.ui && state.ui.missionTerms;
      if (terms && p && p.missionId != null) delete terms[String(p.missionId)];
    });
    on('hud:recallObjective', () => {
      guidance = null;
      if (objectiveRecall.dismissed) {
        const restored = recallObjective(objectiveRecall);
        if (restored) {
          setText(mtObj, restored);
          setDisplay(missionTracker, true);
        }
      } else {
        dismissObjective(objectiveRecall);
        setDisplay(missionTracker, false);
      }
    });
  }

  // ---- the rope ring around the ship ------------------------------------------------------------
  // The arc fills to the line's working load (the phase read) and, past that, to its load envelope,
  // so a full arc is the rating the line fails at. It turns to the danger colour where the rope
  // itself sings (masslineTetherStatus: LINE_ENVELOPE.warnRatio, on any line that can part), the
  // same point as the LINE pill and the tether:nearBreak cue.
  function updateTetherFeedback(tether, latching, ml) {
    if (latching && tether) {
      const status = masslineTetherStatus(tether);
      threatRing.tether = status.warn ? 'strain' : 'latched';
      setAttr(root, 'data-tether', threatRing.tether);
      const working = ml && Number.isFinite(ml.load) ? ml.load : 0;
      const load = Math.max(0, Math.min(1, Math.max(working, masslineEnvelopeReading(tether))));
      threatRing.load = Math.round(load * 670) / 670;
      return;
    }
    threatRing.load = 0;
    const selected = state.masslineAcquisition && state.masslineAcquisition.selected;
    threatRing.tether = selected && selected.status === 'ready' ? 'ready' : 'idle';
    setAttr(root, 'data-tether', threatRing.tether);
  }

  // ---- bottom-right: target panel + flight minimap ----
  const rightDock = document.createElement('div');
  rightDock.className = 'sf-rightdock';
  rightDock.setAttribute('tabindex', '0');
  rightDock.setAttribute('role', 'group');
  rightDock.setAttribute('aria-label', 'Contacts and flight controls');
  const targetPanel = createTargetPanel(ctx);
  let lastTargetSurrendered = false;
  
  // Overview Strip (§2)
  const elOverview = document.createElement('div');
  elOverview.className = 'sf-overview';
  
  let guidance = null;
  let trackerOwnsGoal = false;
  const minimap = createFlightMinimap(ctx, () => guidance);
  // The full chart's symbol key and objective bracket live as long as the HUD does.
  const mapParityTeardown = installMapParityBridge();
  const visorDockCue = createVisorDockCue(root);
  // HUD-2 items 12-13: the one flight-mode chip and the "[E] Fly to berth" offer + approach lane.
  // Input publishes the live range fact and owns both E and touch. A cue
  // must never manufacture a dock from a distance threshold.
  on('dock:undocked', () => noteUndockForBerthOffer(state));
  const urgentLaw = () => !!(existingSectorLaw && !existingSectorLaw.hidden
    && (existingSectorLaw.classList.contains('sf-law--danger') || existingSectorLaw.dataset.flightCritical === 'true'));
  const flightHelm = createFlightHelm(root, state, {
    worldToScreen: projections.project,
    tracker: missionTracker,
    trackerVisible: () => trackerOwnsGoal,
    interact: () => ctx.bus.emit('touch:uiAction', { action: 'dock' }),
    lawUrgent: urgentLaw,
    decisionRect: decisionDeckBox,
    attention: () => root.getAttribute('data-hud-attention') || 'calm',
  });
  if (typeof window !== 'undefined' && window.addEventListener) {
    const resizeFlightHelm = () => { projections.invalidate(); flightHelm.resize(); };
    hudUnsubscribers.push(ownListener(window, 'resize', resizeFlightHelm));
  }
  rightDock.append(targetPanel.el, elOverview, minimap.el);
  root.appendChild(rightDock);

  // ORRERY is the sole owner of the bottom-left vitals, speed and ordnance instruments.
  const orreryCluster = mountOrreryCluster(root, state, {
    bus: ctx.bus, helpers, rightDock,
    presentedAnchor: (liveState, body, out) => presentedEntityAnchorPos(liveState, body, out, true),
  });
  // The cluster's own element (the adapter appends it first into its host), read once at mount:
  // the lean power-rail gate asks it whether a socket is live.
  const orreryClusterEl = orreryCluster && orreryCluster.host ? orreryCluster.host.firstElementChild || null : null;
  if (orreryCluster) publishClusterReserve();
  // Seed the left margin's published bottom (the mission tracker mounts into the column, and its
  // ResizeObserver re-publishes through the geometry owner's onChange).
  publishLeftReserve();
  // The closing gate or rock the live stop no longer fits before (overrunHazardId), refreshed
  // on the readouts cadence. Its arrow turns red; nothing prints.
  let overrunId = null;
  let overrunPos = null;
  // Sector law is created with comms before the HUD. Moving the same live node avoids a second card
  // competing with toasts in the upper-right corner while preserving all presenter state/listeners.
  const existingSectorLaw = document.getElementById('sf-sector-law');
  if (existingSectorLaw && document.documentElement?.dataset?.sfMobile !== '1') rightDock.prepend(existingSectorLaw);

  // Center of the middle row and the three filled lengths underneath the selected hull.
  const targetBars = {
    visible: false, _sfOkAt: -Infinity, x: 0, y: 0, width: 0,
    shield: 0, armor: 0, hull: 0, signature: -1,
  };

  // floating combat text (damage numbers, ore yield, credits, kills)
  const floatingText = createFloatingText(ctx, projections);

  // Directional damage wedges retain their captured source until expiry or restore.
  const dmgInd = createDamageIndicators().bind(
    () => state.entities.get(state.playerId),
    state.playerId,
  );
  root.appendChild(dmgInd.el);
  for (const event of ['save:restoring', 'save:loaded', 'game:new', 'game:newGame']) {
    on(event, () => { projections.invalidate(); dmgInd.clear(); });
  }

  // WSA: the quiet combat kill feed — four rows max, ticked by the HUD frame. In a live Swarm
  // round the receipt lane is the one owner: kills ride it (and so they merge, queue and stay
  // below the host voice) instead of opening a second top-right column on top of the alerts.
  const killFeed = createKillFeed({
    bus: ctx.bus, state, root,
    sink: (entry) => {
      if (!isSwarmGlass(state)) return false;
      // The receipt owner must actually exist. A bench or a host page that mounts only the HUD
      // keeps the quiet feed's own rows; uiRoot's createToasts publishes the owner before #hud is
      // rebuilt, so a kill never falls back to a second column in the live game.
      const body = typeof document !== 'undefined' ? document.body : null;
      if (!body || body.dataset?.sfToastOwner !== '1') return false;
      const text = killFeedSentence(entry);
      if (!text) return true;
      ctx.bus.emit('toast', { text, kind: 'kill', ttl: 4, channel: 'combat' });
      return true;
    },
  });
  // T11: progression milestones (ship bought, module fitted, standing tier crossed, level up)
  // speak one quiet toast each — silent moments the pilot used to have to notice in a menu.
  const progressionReceipts = bindProgressionReceipts({ bus: ctx.bus, state });
  on('combat:damage', (p) => dmgInd.onDamage(p), { presentation: true });
  on('projectile:nearMiss', (p) => dmgInd.onNearMiss(p));
  on('physics:impact', (p) => {
    const other = state.entities && state.entities.get
      ? state.entities.get(p && p.aId === state.playerId ? p.bId : p && p.aId)
      : null;
    // The pooled receipt's pos object is refilled per contact — the cue must snapshot,
    // never retain it.
    const fallbackPos = p && p.pos ? { x: p.pos.x, z: p.pos.z } : null;
    const cue = buildReducedMotionContactCue({
      ...p,
      otherPos: (other && other.pos) || fallbackPos,
    }, state.playerId);
    if (cue) dmgInd.onDamage(cue);
  }, { presentation: true });

  // Shield blowout visual cue: momentary HUD glitch/flicker when player shields collapse
  let shieldBlowoutTimer = null;
  on('shieldDown', (p) => {
    if (!p || p.combatantId !== state.playerId) return;
    root.classList.add('sf-hud--blowout');
    if (shieldBlowoutTimer) clearTimeout(shieldBlowoutTimer);
    shieldBlowoutTimer = setTimeout(() => {
      root.classList.remove('sf-hud--blowout');
      shieldBlowoutTimer = null;
    }, 450);
  });

  const elDecision = document.createElement('div');
  elDecision.className = 'sf-nav-label';
  elDecision.style.display = 'none';
  leftContext.appendChild(elDecision);
  let decisionText = '';
  function updateAdventureDecisionLine() {
    const next = state.ui && state.ui.docked ? adventureDecisionHudLine(state) : '';
    if (next === decisionText) return;
    decisionText = next;
    elDecision.style.display = next ? '' : 'none';
    if (elDecision.textContent !== next) elDecision.textContent = next;
  }

  // ---- G19-02: in-flight cargo bar (HOLD 12/40 · ≈ 3,480 cr) ----
  // The line is on the glass only while the hold carries something, and never in a Swarm run (uiDoors.js).
  const elCargoBar = document.createElement('div');
  elCargoBar.className = 'sf-cargo-bar mono';
  elCargoBar.id = 'sf-cargo-bar';
  elCargoBar.setAttribute('role', 'status');
  elCargoBar.setAttribute('aria-label', 'Cargo hold worth');

  let adventure = false;
  let cargoBarUp = false;
  let lastCargoBarText = '';
  function updateFlightCargoBar() {
    const holdInfo = adventure ? calculateHoldWorth(state, ctx) : null;
    const show = !!holdInfo && (holdInfo.used > 0 || holdInfo.towedCount > 0);
    if (show && holdInfo.text !== lastCargoBarText) {
      lastCargoBarText = holdInfo.text;
      elCargoBar.textContent = holdInfo.text;
    }
    if (cargoBarUp === show) return;
    cargoBarUp = show;
    if (show) leftContext.appendChild(elCargoBar);
    else elCargoBar.remove();
  }

  // One light answers one accepted haul: it runs from the ship to the hold line that counts it.
  // Swarm's rewards belong to its own banner, and it has no hold line to light. Later listeners write
  // a pickup's accepted amount, so receipts are read on the next frame, once they are settled.
  const awardLight = createAwardLight();
  const awardReceipts = [];
  const awardFrom = { x: 0, y: 0 };
  const awardTo = { x: 0, y: 0 };
  const awardLightEl = document.createElement('div');
  awardLightEl.className = 'sf-award-light';
  awardLightEl.setAttribute('aria-hidden', 'true');
  awardLightEl.style.cssText = 'position:absolute;left:0;top:0;width:5px;height:11px;pointer-events:none;'
    + 'background:var(--dp-lamp-hot,#ffd98c);box-shadow:0 0 0 1px #07131b;';
  on('pickup:collected', (p) => {
    if (!adventure || !p || p.collectorId !== state.playerId) return;
    if (COMMODITY_BY_ID.get(p.commodityId) && awardReceipts.length < 32) awardReceipts.push(p);
  });
  function dropAwardLight() {
    awardReceipts.length = 0;
    clearAwardLight(awardLight);
    awardLightEl.remove();
  }
  function updateAwardLight(p, motionReduced, flashReduced) {
    if (!awardReceipts.length && awardLight.openedAt === null) return;
    const now = state.simTime;
    for (const receipt of awardReceipts) noteAward(awardLight, successfulPickupAmount(receipt), now);
    awardReceipts.length = 0;
    const waiting = awardLight.startedAt === null;
    const hold = waiting && cargoBarUp ? plateBox(elCargoBar) : null;
    const travel = stepAwardLight(awardLight, now, {
      outranked: awardOutranked({ seat: lastVoiceSeat, tell: anyLiveTell(), lowHull: lowHullActive,
        lineNearLimit: threatRing.tether === 'strain', lastHitAt: lastPlayerHitAt, now }),
      ready: !waiting || (!!hold && !!p && typeof helpers.worldToScreen === 'function'),
    });
    if (travel < 0) { awardLightEl.remove(); return; }
    if (waiting) {
      const ship = projections.project(presentedEntityAnchor(p) || p.pos, undefined, p);
      awardTo.x = hold.left + 4;
      awardTo.y = hold.top + hold.height / 2;
      awardFrom.x = Number.isFinite(ship && ship.x) ? ship.x : awardTo.x;
      awardFrom.y = Number.isFinite(ship && ship.y) ? ship.y : awardTo.y;
    }
    // Reduced motion shows the light already at its instrument; reduced flash halves its peak.
    const along = motionReduced ? 1 : travel * travel * (3 - 2 * travel);
    setHudScreenTransform(awardLightEl, awardFrom.x + (awardTo.x - awardFrom.x) * along,
      awardFrom.y + (awardTo.y - awardFrom.y) * along);
    setOpacity(awardLightEl, (flashReduced ? .45 : .9) * Math.min(1, (1 - travel) * 4));
    if (!awardLightEl.parentNode) root.appendChild(awardLightEl);
  }

  const arrow = document.createElement('div');
  arrow.className = 'sf-objarrow';
  arrow.style.display = 'none';
  arrow.setAttribute('role', 'img');
  arrow.setAttribute('aria-label', 'Current objective marker');
  // One glyph SVG carrying both states of the goal mark (hudStyles picks by class): the edge cue
  // is the kit's objective chevron (assets/ui/kit/assets/svg/plates/objective-chevron.svg — the
  // icon family's notched construction, ported verbatim) riding --sf-arrow-angle; the on-screen
  // mark is the GOAL diamond in the same light. Shape carries the meaning — diamond = here,
  // chevron = that way — colour only repeats it, so it survives colour-blind play.
  arrow.innerHTML =
    '<svg class="sf-objarrow__glyph" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path class="sf-objarrow__mark-bloom" d="M12 3.4 20.6 12 12 20.6 3.4 12Z"/>' +
      '<path class="sf-objarrow__mark" d="M12 3.4 20.6 12 12 20.6 3.4 12Z"/>' +
      '<path class="sf-objarrow__chev" d="M9 3.8 17.8 12 9 20.2 5.6 16.8 11 12 5.6 7.2Z"/>' +
    '</svg>' +
    '<span class="sf-objarrow__label mono"></span>';
  const arrowLabel = arrow.querySelector('.sf-objarrow__label');
  // Selected contacts keep their own named bearing when they leave the picture, including
  // unarmed targets behind the ship. Reuse the shared navigation chevron's material/shape.
  const targetEdge = document.createElement('div');
  targetEdge.className = 'sf-objarrow sf-objarrow--edge sf-target-edge';
  targetEdge.style.display = 'none';
  targetEdge.setAttribute('role', 'img');
  targetEdge.innerHTML = arrow.innerHTML;
  const targetEdgeLabel = targetEdge.querySelector('.sf-objarrow__label');
  // Only the name may elide. Keep range and ETA together even at larger HUD sizes.
  const goalName = document.createElement('span');
  const goalReadings = document.createElement('span');
  const goalParts = {};
  if (arrowLabel) {
    arrowLabel.classList.add('sf-objarrow__goal');
    arrowLabel.style.maxWidth = `min(${GOAL_EDGE_LABEL_MAX_WIDTH}px, calc(100vw - 80px))`;
    arrowLabel.appendChild(goalName);
    arrowLabel.appendChild(goalReadings);
  }
  const targetMarkerRecord = { bounds: {} };
  const targetEdgeClassify = {};
  // These edge markers are presenters, not detached model objects. They must enter the HUD tree
  // when the HUD mounts; otherwise perfect edge geometry is written into nodes nobody can see.
  root.appendChild(arrow);
  root.appendChild(targetEdge);
  // TEACH-1: first-use hints no longer draw here. The Swarm teaching lane is the one teaching
  // owner for both doors (src/ui/swarmTeaching.js): it subscribes to hud:firstUse on the bus,
  // seats one card at a time in the margin and retires it on its read clock. What used to be
  // this element's two presentations — a floating HUD string at the anchored body, or the
  // ordinary toast receipt for player-anchored lines — was a second teaching owner racing the
  // lane, and the lane's sequencing (one card at a time, never over the fight) is the rule now.
  // The ordinary navigation marker paints at the retained overlay cadence for as long as a live
  // waypoint exists. Keep its projection and presenter records with this HUD instance so the hot
  // path rewrites scalar fields rather than constructing four (on-screen) or five (edge) records.
  const objectiveProjectionWorld = { x: 0, y: 0, z: 0 };
  const guidanceShipScreen = { x: 0, y: 0, onScreen: false };
  const objectiveProjectionScreen = { x: 0, y: 0, onScreen: false };
  const objectiveEdgeRecord = { x: 0, y: 0, edge: 'top', angleRad: 0 };
  const objectiveEdgeBase = { x: 0, y: 0, edge: 'top', angleRad: 0 };

  // ---- combat HUD: lock-on ring and target lock diamond ----

  // Lock-on instrument (SVG near reticle). Shows when a homing weapon is acquiring a lock.
  // ORRERY rebuild: the kit's own lock reticle construction (assets/ui/kit/assets/svg/reticle/
  // reticle-lock.svg — corner brackets that close on a target round a centre pip) carrying the
  // kit cooldown-ring progress contract (socket-cooldown-ring.svg: full-circumference dasharray,
  // dashoffset = C·(1−progress), rotate −90) on a graduated scale ring. All strokes, no boxes;
  // states ride warm bone → paper readings → the Hand amber (hudStyles owns the state tones).
  const lockRing = document.createElement('div');
  lockRing.className = 'sf-lockring';
  // Linear lock progress bar inside the converging corner brackets (no concentric circles —
  // owner 2026-11-23). LOCK_C is the horizontal bar span (x=15..57) so stroke-dashoffset works identically.
  const LOCK_C = 42;
  lockRing.innerHTML =
    `<svg viewBox="0 0 72 72" xmlns="http://www.w3.org/2000/svg">` +
    `<line x1="15" y1="64" x2="57" y2="64" class="sf-lockring__scale"/>` +
    `<line x1="15" y1="64" x2="57" y2="64" class="sf-lockring__track"/>` +
    `<line x1="15" y1="64" x2="57" y2="64" class="sf-lockring__fill" ` +
    `stroke-dasharray="${LOCK_C}" stroke-dashoffset="${LOCK_C}"/>` +
    `<polygon points="36,31 41,36 36,41 31,36" class="sf-lockring__pip"/>` +
    `</svg>` +
    `<div class="sf-lockring__brackets" aria-hidden="true">` +
    `<svg viewBox="0 0 72 72" xmlns="http://www.w3.org/2000/svg">` +
    `<path class="sf-lockring__bracket sf-lockring__bracket--tl" d="M13 24 V13 H24"/>` +
    `<path class="sf-lockring__bracket sf-lockring__bracket--tr" d="M48 13 H59 V24"/>` +
    `<path class="sf-lockring__bracket sf-lockring__bracket--br" d="M59 48 V59 H48"/>` +
    `<path class="sf-lockring__bracket sf-lockring__bracket--bl" d="M24 59 H13 V48"/>` +
    `</svg>` +
    `</div>` +
    `<div class="sf-lockring__label"></div>`;
  const lockFill = lockRing.querySelector('.sf-lockring__fill');
  const lockLabel = lockRing.querySelector('.sf-lockring__label');
  const lockBrackets = lockRing.querySelector('.sf-lockring__brackets');
  let _wasLocked = false;   // rising-edge tracker for the lock-acquired audio cue
  // Clear-on-transition trackers: lock-ring data-stage / latch class are removed by DOM calls
  // only on the frames where the state actually leaves them, not every idle frame.
  let _lockStageApplied = false;
  let _latchApplied = false;
  // Latch animation restart token: the one-shot classes are re-armed on the next animation
  // frame instead of a `void offsetWidth` reflow (the restart forced a synchronous layout of
  // the whole HUD at the combat climax — the round-6 profile's forced-layout spike).
  let _latchToken = 0;
  lockRing.addEventListener('animationend', () => {
    lockRing.classList.remove('sf-lockring--latch');
    // The latch flag tracks both elements; the ring just cleared itself, so the flag now
    // reflects only the diamond's retained class.
    _latchApplied = !!(lockDiamond && lockDiamond.classList.contains('sf-lockdiamond--locked'));
  });

  // G-LOC peripheral vignette (tunnel vision under sustained high-G turns)
  const glocVignette = document.createElement('div');
  glocVignette.className = 'sf-gloc-vignette';
  glocVignette.setAttribute('aria-hidden', 'true');
  root.appendChild(glocVignette);

  // Split-second electronic disruption scanline static overlay (EMP / shield collapse shock)
  const glitchOverlay = document.createElement('div');
  glitchOverlay.className = 'sf-hud-glitch-overlay';
  glitchOverlay.setAttribute('aria-hidden', 'true');
  root.appendChild(glitchOverlay);

  // Aerospace Optical G-Lag & G-LOC simulation state
  const opticalGLag = { x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0 };
  // G-LOC vignette teardown: the fade-out (CSS .12s) must finish before the fullscreen layer
  // sleeps — the old instant display:none cut the vignette off at the sustained-turn boundary.
  let _glocHideTimer = null;
  let _glocFraction = 0;
  const lastPlayerVel = { x: 0, z: 0 };
  let gLocSustainedTime = 0;
  let disruptionTimeout = null;
  // One shield break is one disruption: the sim's combat:damage brokeShield event is the only caller, and
  // a re-entry inside the glitch's own 180 ms window is dropped so the cue and the words never double.
  let disruptionHeld = false;
  let disruptionHeldTimer = null;

  function triggerElectronicDisruption(cause = 'shield') {
    if (disruptionHeld) return;
    disruptionHeld = true;
    if (disruptionHeldTimer) clearTimeout(disruptionHeldTimer);
    disruptionHeldTimer = setTimeout(() => { disruptionHeld = false; disruptionHeldTimer = null; }, 180);
    const isMotionReduced = getMotionReduced() || !!(state.settings && state.settings.video && state.settings.video.motionReduce);
    const isFlashReduced = getFlashReduced() || !!(state.settings && state.settings.video && state.settings.video.flashReduce);
    const reduced = isMotionReduced || isFlashReduced;
    if (reduced) {
      // INF-100: the scanline flash stays off, but the hazard must still read as words — EMP has
      // no banner or caption anywhere else, so a muted Reduce player would otherwise lose the hit
      // entirely. A short label replaces the flash; full mode is unchanged below.
      if (ctx.bus && typeof ctx.bus.emit === 'function') {
        ctx.bus.emit('toast', {
          text: cause === 'emp' ? 'EMP HIT — systems disrupted' : 'SHIELDS COLLAPSED',
          kind: 'warn',
          ttl: 1.8,
        });
      }
      return;
    }
    root.classList.remove('sf-hud--glitch');
    if (glitchOverlay) glitchOverlay.classList.remove('active');
    // Restart the glitch animation by re-adding the class on the next animation frame
    // (a `void offsetWidth` read here forced a synchronous layout of the whole HUD).
    if (typeof requestAnimationFrame === 'function') {
      requestUiFrame(() => {
        root.classList.add('sf-hud--glitch');
        if (glitchOverlay) glitchOverlay.classList.add('active');
      });
    } else {
      root.classList.add('sf-hud--glitch');
      if (glitchOverlay) glitchOverlay.classList.add('active');
    }
    if (disruptionTimeout) clearTimeout(disruptionTimeout);
    disruptionTimeout = setTimeout(() => {
      root.classList.remove('sf-hud--glitch');
      if (glitchOverlay) glitchOverlay.classList.remove('active');
      disruptionTimeout = null;
    }, 180);
  }

  let lastPlayerHullHitAt = -Infinity;
  let lastPlayerHitAt = -Infinity; // shield or hull
  let lastObservedPlayerHull = null;
  const hudQuietTracker = createHudQuietTracker();

  // EMP / Shield collapse + hull-hit attention window listeners on event bus
  if (ctx.bus && typeof ctx.bus.on === 'function') {
    on('combat:damage', (p) => {
      if (!p) return;
      if (p.targetId === state.playerId) {
        const hullHit = (Number(p.hullDamage) > 0)
          || (Number(p.hullDelta) < 0)
          || (p.kind === 'hull')
          || (!p.shieldHit && Number(p.damage) > 0);
        if (hullHit && Number.isFinite(state.simTime)) {
          lastPlayerHullHitAt = state.simTime;
        }
        const shieldHit = Number(p.shieldDamage) > 0;
        if ((hullHit || shieldHit) && Number.isFinite(state.simTime)) lastPlayerHitAt = state.simTime;
        if (shieldHit && orreryCluster) {
          // The receipt is pooled: take the side now and keep nothing else. A contact with no point
          // of its own carries the ship's centre, so the attacker's bearing answers instead.
          const player = state.entities?.get?.(state.playerId);
          const attacker = p.attackerId != null ? state.entities?.get?.(p.attackerId) : null;
          orreryCluster.noteShieldHit(struckSide(player, p.pos) || struckSide(player, attacker && attacker.pos));
        }
      }
      if (p.targetId === state.playerId && (p.brokeShield || p.damageType === 'emp' || p.emp)) {
        triggerElectronicDisruption(p.damageType === 'emp' ? 'emp' : 'shield_collapse');
      }
    }, { presentation: true });
  }

  // FR-1: prograde (velocity-vector) tick. An always-on, unlabeled read of where inertia carries
  // the ship if thrust cuts now — projected through the authoritative worldToScreen, never a magic
  // screen anchor. It is a gauge (constant size, never animates) that fades out near rest. When it
  // and the centered sight diverge, you can read "facing vs travel" without instruments.
  const proTick = { x: 0, y: 0, rotateDeg: 0, opacity: 0 };
  let _proAlpha = 0;   // smooth-damped opacity so it eases in/out, never pops
  // The moving-flight path projects two points every visible frame. Keep both input and output
  // records per HUD instance so high-refresh play does not manufacture four short-lived objects
  // per frame; A and B must remain distinct until their screen-space delta is consumed.
  const progradeWorldA = { x: 0, y: 0, z: 0 };
  const progradeWorldB = { x: 0, y: 0, z: 0 };
  const progradeScreenA = { x: 0, y: 0, onScreen: false };
  const progradeScreenB = { x: 0, y: 0, onScreen: false };
  const defaultFuel = { current: 100, max: 100 };
  const targetPanelUpdateOptions = { slow: false, weakPoint: null };

  // Target lock sigil — follows the locked target's screen position. ORRERY rebuild: the three
  // shape variants quote the world-space selection sigil's own class emblems
  // (src/render/selectionSigil.js — hostile hexagram / friendly hexagon rosette / cargo
  // eight-point star), simplified to DOM scale, so the screen bracket and the world sigil speak
  // the same geometry. Shape carries the class; colour stays a reinforcement, never the channel.
  const lockDiamond = document.createElement('div');
  lockDiamond.className = 'sf-lockdiamond';
  lockDiamond.innerHTML =
    '<div class="sf-lockdiamond__inner">' +
    '<svg viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    // hostile: two interlocking triangles (the hexagram) framed by four corner ticks (no circle)
    '<g class="sf-lockdiamond__emblem sf-lockdiamond__emblem--hostile">' +
    '<path d="M14 4 5.34 19 22.66 19Z M14 24 22.66 9 5.34 9Z"/>' +
    '<path d="M3.5 8.5V3.5H8.5 M19.5 3.5H24.5V8.5 M24.5 19.5V24.5H19.5 M8.5 24.5H3.5V19.5"/>' +
    '</g>' +
    // friendly: the hexagon rosette — outer hexagon, six spokes, closed counter-phase hub
    '<g class="sf-lockdiamond__emblem sf-lockdiamond__emblem--friendly">' +
    '<path d="M14 4 22.66 9 22.66 19 14 24 5.34 19 5.34 9Z"/>' +
    '<path d="M14 10.2V5.4 M17.29 12.1 21.45 9.7 M17.29 15.9 21.45 18.3 M14 17.8V22.6 M10.71 15.9 6.55 18.3 M10.71 12.1 6.55 9.7"/>' +
    '<path d="M19.4 14 16.7 18.68 11.3 18.68 8.6 14 11.3 9.32 16.7 9.32Z"/>' +
    '</g>' +
    // cargo: two squares at 45 degrees — the eight-point star — around a smaller square hub
    '<g class="sf-lockdiamond__emblem sf-lockdiamond__emblem--cargo">' +
    '<path d="M14 4 24 14 14 24 4 14Z"/>' +
    '<path d="M6.93 6.93H21.07V21.07H6.93Z"/>' +
    '<path d="M14 8.5 19.5 14 14 19.5 8.5 14Z"/>' +
    '</g>' +
    '</svg></div>';
  const targetProjectionWorld = { x: 0, y: 0, z: 0 };
  const targetProjectionScreen = { x: 0, y: 0, onScreen: false };
  const targetRadiusWorld = { x: 0, y: 0, z: 0 };
  const targetRadiusScreen = { x: 0, y: 0, onScreen: false };

  function projectTargetCenter(pos, entity) {
    targetProjectionWorld.x = pos.x;
    targetProjectionWorld.y = 0;
    targetProjectionWorld.z = pos.z;
    return projections.project(targetProjectionWorld, targetProjectionScreen, entity);
  }

  // The nose's screen bearing in degrees (0 = screen right, 90 = screen down), published for play
  // checks on the player build, which has no debug hook and turns the hull with the turn keys.
  const noseProjectionWorld = { x: 0, y: 0, z: 0 };
  const noseProjectionScreen = { x: 0, y: 0, onScreen: false };
  function noseScreenBearing(p) {
    if (!p || !p.pos || !Number.isFinite(p.rot) || typeof helpers.worldToScreen !== 'function') return '';
    const anchor = presentedEntityAnchor(p) || p.pos;
    noseProjectionWorld.x = anchor.x; noseProjectionWorld.y = 0; noseProjectionWorld.z = anchor.z;
    const a = projections.project(noseProjectionWorld, noseProjectionScreen, p);
    if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return '';
    const ax = a.x, ay = a.y;
    const dx = Math.cos(p.rot) * 40, dz = Math.sin(p.rot) * 40;
    noseProjectionWorld.x = anchor.x + dx;
    noseProjectionWorld.z = anchor.z + dz;
    const b = projections.project(noseProjectionWorld, noseProjectionScreen, p, dx, dz);
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return '';
    return String(Math.round(Math.atan2(b.y - ay, b.x - ax) * 180 / Math.PI));
  }

  function targetPixelRadius(pos, worldRadius, center, entity) {
    targetRadiusWorld.x = pos.x + worldRadius;
    targetRadiusWorld.y = 0;
    targetRadiusWorld.z = pos.z;
    const edge = projections.project(targetRadiusWorld, targetRadiusScreen, entity, worldRadius);
    if (!edge.onScreen) return worldRadius * 3;
    return Math.max(1, Math.abs(edge.x - center.x));
  }

  const presentedAnchorWorld = { x: 0, y: 0, z: 0 };
  function presentedEntityAnchor(entity) {
    return presentedEntityAnchorPos(state, entity, presentedAnchorWorld);
  }

  // The two status pools share a 10 Hz collection pass. Every active seat still follows its
  // presented hull every frame, including marks on hulls other than the selected target.
  const gravityMarkOverlays = Array.from({ length: MAX_GRAVITY_MARK_OVERLAYS }, () => ({
    x: 0, y: 0, visible: false, _sfOkAt: -Infinity,
  }));
  const momentumSinkOverlays = Array.from({ length: MAX_MOMENTUM_SINK_OVERLAYS }, () => ({
    x: 0, y: 0, visible: false, _sfOkAt: -Infinity,
    seconds: -1, hostile: false, sourceText: null, label: '',
  }));
  const gravityMarkTargets = [];
  const momentumSinkTargets = [];
  let massCouplingScanTick = -Infinity;
  // Shared per-frame projection scratch for the mass-coupling overlay pools. Sequential use only.
  const overlayProjectionWorld = { x: 0, y: 0, z: 0 };
  const overlayProjectionScreen = { x: 0, y: 0, onScreen: false };

  function scanMassCouplingOverlays(player) {
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    if (player && (tick < massCouplingScanTick || tick - massCouplingScanTick >= 6)) {
      fillActiveMassCouplingTargets(
        state,
        player.id,
        gravityMarkTargets,
        momentumSinkTargets,
        gravityMarkOverlays.length,
        MAX_MOMENTUM_SINK_OVERLAYS,
      );
      massCouplingScanTick = tick;
    } else if (!player) {
      gravityMarkTargets.length = 0;
      momentumSinkTargets.length = 0;
      massCouplingScanTick = -Infinity;
    }
  }

  function projectCouplingMark(mark, entity) {
    const anchor = entity && entity.alive !== false ? presentedEntityAnchor(entity) : null;
    if (anchor && helpers.worldToScreen) {
      overlayProjectionWorld.x = anchor.x;
      overlayProjectionWorld.z = anchor.z;
      const projected = projections.project(overlayProjectionWorld, overlayProjectionScreen, entity);
      if (projected.onScreen) {
        mark.x = Math.round(projected.x * 10) / 10;
        mark.y = Math.round(projected.y * 10) / 10;
        stampMarkLive(mark);
        mark.visible = true;
        return true;
      }
    }
    if (mark.visible && !markStillLive(mark)) mark.visible = false;
    return false;
  }

  function updateMassCouplingOverlays(player) {
    scanMassCouplingOverlays(player);
    for (let i = 0; i < gravityMarkOverlays.length; i++) {
      projectCouplingMark(gravityMarkOverlays[i], gravityMarkTargets[i]);
    }
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    for (let i = 0; i < momentumSinkOverlays.length; i++) {
      const mark = momentumSinkOverlays[i];
      const entity = momentumSinkTargets[i];
      if (!projectCouplingMark(mark, entity)) continue;
      const active = state.combat?.entities?.[String(entity.id)]?.statuses?.[MOMENTUM_SINK_STATUS_ID];
      const seconds = active ? Math.max(0, Math.ceil((active.expiresTick - tick) / 60)) : 0;
      // A hostile hauler writes its own id onto the pilot's frame. Keep its name and IFF color.
      const attribution = momentumSinkAttribution(state, active, player.id);
      mark.hostile = attribution.hostile;
      if (mark.sourceText !== attribution.label || mark.seconds !== seconds) {
        mark.sourceText = attribution.label;
        mark.seconds = seconds;
        mark.label = `MOMENTUM SINK · ${attribution.label || 'YOUR FRAME'} · ${seconds}s`;
      }
    }
  }

  // Write six canvas seats directly. An offscreen enemy cannot displace a visible one. Projection
  // returns a borrowed vector.
  //
  // Only a hull whose senses moved can wear a pip, so the pass walks the hulls a sense edge named
  // (ai:senseTransition, the same edge that feeds the worker-side mirror), not every contact: a
  // fight with nobody suspicious costs nothing. Each candidate is read through adventureSenseFor
  // every frame (the authoritative answer), and leaves the set once its pip is over. A once-a-second
  // census sweep adds any hull whose senses moved without an edge this HUD heard.
  const sensePips = Array.from({ length: 6 }, () => ({ x: 0, y: 0, distSq: 0, text: '', tint: '' }));
  const sensePipCandidates = new Set();
  let sensePipSweepAtS = -Infinity;
  const SENSE_PIP_SWEEP_S = 1;
  on('ai:senseTransition', edge => {
    mirrorAdventureSense(state, edge);
    if (edge && edge.entityId != null && edge.to !== 'unaware') sensePipCandidates.add(edge.entityId);
  }, { committedPresentation: true });
  function senseWearsPip(sense) {
    if (!sense) return 0;
    if (sense.state === 'suspicious' || sense.state === 'returning') return 1;
    // A fresh spot: the "!" for 1.8 s after a hull goes from unaware or suspicious to engaged.
    return sense.state === 'engaged' && state.simTime - sense.lastTransitionS <= 1.8
      && (sense.lastTransitionFrom === 'unaware' || sense.lastTransitionFrom === 'suspicious') ? 2 : 0;
  }
  function sweepSensePipCandidates(player) {
    const simT = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (simT - sensePipSweepAtS < SENSE_PIP_SWEEP_S && simT >= sensePipSweepAtS) return;
    sensePipSweepAtS = simT;
    for (const { e, hostile } of contactCensus(state, player).rows) {
      if (hostile && e && e.id != null && !sensePipCandidates.has(e.id) && senseWearsPip(adventureSenseFor(state, e))) {
        sensePipCandidates.add(e.id);
      }
    }
  }
  function updateSensePips(player) {
    flightMarkerSource.sensePipCount = 0;
    if (!player || state.mode !== 'flight' || typeof helpers.worldToScreen !== 'function'
      || (state.run?.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive')) return;
    sweepSensePipCandidates(player);
    if (!sensePipCandidates.size || !player.pos) return;
    const entities = state.entities;
    let n = 0;
    for (const id of sensePipCandidates) {
      const e = entities && typeof entities.get === 'function' ? entities.get(id) : null;
      if (!e || e === player || e.alive === false || !e.pos) { sensePipCandidates.delete(id); continue; }
      const sense = adventureSenseFor(state, e);
      const pip = senseWearsPip(sense);
      if (!pip) { sensePipCandidates.delete(id); continue; }
      if (!isHostileToPlayer(e, player.team, state)) continue;
      const dx = e.pos.x - player.pos.x;
      const dz = e.pos.z - player.pos.z;
      const distSq = dx * dx + dz * dz;
      if (!Number.isFinite(distSq) || (n === sensePips.length && distSq >= sensePips[n - 1].distSq)) continue;
      const spot = pip === 2;
      const proj = projectTargetCenter(presentedEntityAnchor(e) || e.pos, e);
      if (!proj || proj.onScreen === false) continue;
      const x = Math.round(proj.x);
      const y = Math.round(proj.y);
      const w = spot ? 24 : sense.state === 'returning' ? 42 : 66;
      const above = worldTagClear(x - w / 2, y - 47, w, 22);
      if (!above && !worldTagClear(x - w / 2, y + 25, w, 22)) continue;
      let i = Math.min(n, sensePips.length - 1);
      const slot = sensePips[i];
      while (i > 0 && distSq < sensePips[i - 1].distSq) {
        sensePips[i] = sensePips[i - 1];
        i--;
      }
      sensePips[i] = slot;
      slot.distSq = distSq;
      slot.x = x;
      slot.y = y + (above ? -36 : 36);
      slot.text = spot ? '!' : sense.state === 'returning' ? 'RET' : `? ${Math.round(sense.suspiciousProgress * 100)}%`;
      slot.tint = spot ? '#ff5252' : sense.state === 'returning' ? '#9fb4c8' : '#ffb84d';
      if (n < sensePips.length) n++;
    }
    flightMarkerSource.sensePipCount = n;
  }
  // Packet 02 target truth. ONE projection (src/combat/targetTruth.js) says what is selected and
  // what the guns will actually address; the bracket and this tag both read it. When the
  // Massline owns the guns the effective hull can differ from the selection, and a confident
  // bracket on the selected hull would lie — so that hull wears a small GUNS tag
  // (shape + words, never colour alone).
  const targetTruth = createTargetTruth();
  // All selected-target instruments consume this frame's single identity and sensor projection.
  const frameContact = {};
  let framePlayer = null;
  const selectionWorld = { x: 0, y: 0, z: 0 };
  let selectionAnchor = null;

  const lineTargetTag = document.createElement('div');
  lineTargetTag.className = 'sf-aimtag';
  lineTargetTag.setAttribute('aria-hidden', 'true');
  lineTargetTag.innerHTML =
    '<svg class="sf-aimtag__mark" viewBox="0 0 16 10" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M0 5H9.5"/><path d="M9.5 5 12.5 2 15.5 5 12.5 8Z"/></svg>' +
    '<span class="sf-aimtag__text">GUNS</span>';
  const lineTargetText = lineTargetTag.querySelector('.sf-aimtag__text');
  // While a lock is held the Rope pill stands down and the selection sigil carries the rope
  // prompt, so the sigil's aim tag speaks the one weight scale (ANCHOR / TOW / TUG, lineRelation.js)
  // at the locked hull. The GUNS tag above is canvas-painted, this one is not, so they never
  // double-paint.
  const lockMassTag = document.createElement('div');
  lockMassTag.className = 'sf-aimtag';
  lockMassTag.setAttribute('aria-hidden', 'true');
  lockMassTag.innerHTML = '<span class="sf-aimtag__text"></span>';
  const lockMassText = lockMassTag.querySelector('.sf-aimtag__text');
  root.appendChild(lockMassTag);
  // 'No shot': beside the reticle, only while fire is held and the straight shot to the hull the
  // guns address is blocked (gunLineDenial). Nothing speaks while the trigger is off.
  const noShotTag = document.createElement('div');
  noShotTag.className = 'sf-aimtag sf-noshot';
  noShotTag.setAttribute('aria-hidden', 'true');
  noShotTag.innerHTML = '<span class="sf-aimtag__text">No shot</span>';
  root.appendChild(noShotTag);
  const noShotWorld = { x: 0, y: 0, z: 0 };
  const noShotScreen = { x: 0, y: 0, onScreen: false };
  // Where the sight is drawn: the centred combat-stick sight, the pad's projected aim point, else
  // the mouse pointer (the same order uiRoot's reticle uses). Null when there is no sight on screen.
  function reticleScreenPoint() {
    const input = state.input;
    if (!input) return null;
    const w = projections.width, h = projections.height;
    if (input.autoFire) { noShotScreen.x = w / 2; noShotScreen.y = h / 2; return noShotScreen; }
    const aim = input.aimWorld;
    if ((input.aimFromStick || input.viewAimHeld) && aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)) {
      noShotWorld.x = aim.x; noShotWorld.y = 0; noShotWorld.z = aim.z;
      const at = projections.project(noShotWorld, noShotScreen);
      if (!at || at.behind || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return null;
      // The sight pins to the glass edge when the pad aims past it (uiRoot): the words follow it.
      at.x = Math.min(Math.max(0, at.x), Math.max(0, w));
      at.y = Math.min(Math.max(0, at.y), Math.max(0, h));
      return at;
    }
    const ptr = input.pointerScreen;
    if (!ptr || !ptr.active || !Number.isFinite(ptr.x) || !Number.isFinite(ptr.y)) return null;
    noShotScreen.x = ptr.x; noShotScreen.y = ptr.y;
    return noShotScreen;
  }
  // fix-tab-select: a Tab (or Shift-Tab) that finds nothing of its kind in sensor range says so for
  // a beat under the hull, in the same aimtag voice as the lock's own tags, instead of doing
  // nothing. The sim sends the miss (targetSelect -> autoTargetAssist -> target:noneInReach).
  const TAB_CUE_MS = 1100;
  const tabCue = document.createElement('div');
  tabCue.className = 'sf-aimtag sf-tabcue';
  tabCue.setAttribute('aria-hidden', 'true');
  tabCue.innerHTML = '<span class="sf-aimtag__text"></span>';
  const tabCueText = tabCue.querySelector('.sf-aimtag__text');
  root.appendChild(tabCue);
  const tabCueWorld = { x: 0, y: 0, z: 0 };
  const tabCueScreen = {};
  let tabCueTimer = 0;
  on('target:noneInReach', (p) => {
    if (state.mode !== 'flight') return;
    const text = p && p.kind === 'object' ? 'NO ROCK OR WRECK IN RANGE' : 'NO HOSTILE IN RANGE';
    const player = state.entities && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
    const anchor = player ? presentedEntityAnchorPos(state, player, tabCueWorld) : null;
    let x = (typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280) / 2;
    let y = (typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 720) / 2;
    if (anchor && helpers && typeof helpers.worldToScreen === 'function') {
      tabCueWorld.x = anchor.x; tabCueWorld.y = 0; tabCueWorld.z = anchor.z;
      const at = projections.project(tabCueWorld, tabCueScreen, player);
      if (at && at.onScreen) { x = at.x; y = at.y; }
    }
    setText(tabCueText, text);
    setHudScreenTransform(tabCue, x, y + 46, { offset: 'translate(-50%,0)' });
    setClass(tabCue, 'visible', true);
    root.setAttribute('data-tab-cue', p && p.kind === 'object' ? 'object' : 'hostile');
    livePolite.textContent = '';
    livePolite.textContent = text.charAt(0) + text.slice(1).toLowerCase() + '.';
    clearTimeout(tabCueTimer);
    tabCueTimer = setTimeout(() => {
      setClass(tabCue, 'visible', false);
      root.removeAttribute('data-tab-cue');
    }, TAB_CUE_MS);
  });
  // A world tag's box, estimated from its words (no layout read): the mark, the gap and the
  // tracked capitals of the data face. Clear means inside the screen's safe margin and off every
  // HUD panel a world label must not sit in (the shared cached avoid snapshot: read after the
  // frame's own layout, re-read on resize and HUD invalidation, never per frame).
  const WORLD_TAG_PAD_PX = 26;
  const WORLD_TAG_CHAR_PX = 8;
  const WORLD_TAG_H_PX = 18;
  const WORLD_TAG_MARGIN_PX = 12;
  const worldTagAvoid = createAvoidRects(document);
  function worldTagClear(left, top, w, h) {
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;
    if (left < WORLD_TAG_MARGIN_PX || top < WORLD_TAG_MARGIN_PX
      || left + w > vw - WORLD_TAG_MARGIN_PX || top + h > vh - WORLD_TAG_MARGIN_PX) return false;
    const rects = worldTagAvoid.get();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (left < r.x + r.w + 4 && left + w > r.x - 4 && top < r.y + r.h + 4 && top + h > r.y - 4) return false;
    }
    return true;
  }
  let gunLineBlocked = false; // refreshed on the overlay cadence (a line-of-sight query per 30 Hz tick)
  // Minimal contact marks (packet 02): a living contact whose hull is too small on screen to read as
  // a ship by silhouette gets one restrained mark in the radar's own IFF shapes — triangle
  // (hostile), diamond (friendly), square (neutral worker); dashed when it is down, a filled core
  // when it has the player in its sights. Shape carries relation, colour only reinforces; debris
  // and the selected hull never get one. A fixed pool of the nearest few; static (no animation),
  // so reduced motion needs no variant.
  const CONTACT_MARK_POOL = 8;
  const CONTACT_MARK_RANGE_SQ = 900 * 900;
  // The marks are plain records the marker canvas paints from; no element takes a write.
  const contactMarkRecs = Array.from({ length: CONTACT_MARK_POOL }, () => ({ x: 0, y: 0, relation: 'neutral', shape: 'square', variant: '' }));
  const contactMarkNear = Array.from({ length: CONTACT_MARK_POOL }, () => ({ e: null, d2: 0 }));
  const contactMarkClass = {};
  const contactMarkWorld = { x: 0, y: 0, z: 0 };
  const contactMarkScreen = { x: 0, y: 0, onScreen: false };
  const contactMarkEdgeWorld = { x: 0, y: 0, z: 0 };
  const contactMarkEdgeScreen = { x: 0, y: 0, onScreen: false };
  const threatHalo = createThreatHalo(root, ctx.bus);
  const flightMarkerSource = {
    root,
    threatRing,
    targetBars,
    // getWorldMarkerState exposes both mounted bearings. Only their SVGs paint them.
    arrow,
    arrowLabel,
    targetEdge,
    targetEdgeLabel,
    lockRing,
    lockFill,
    lockLabel,
    lockBrackets,
    proTick,
    lockDiamond,
    gravityMarkOverlays,
    momentumSinkOverlays,
    sensePips, sensePipCount: 0,
    lineTargetTag,
    lineTargetText,
    reducedMotion: false,
    // Record families the canvas paints from.
    contactMarkRecs,
    contactMarkCount: 0,
    threatHalo: threatHalo.records || null,
    floorPads: floatingText.floorPadDots || null,
    massline: masslineMarkRecord,
    worldToScreen: (world, out) => helpers.worldToScreen(world, out),
    projections,
  };

  // ---- death / respawn feedback banner ----
  injectDeathStyle();
  const deathBanner = document.createElement('div');
  deathBanner.className = 'sf-death';
  deathBanner.hidden = true;
  deathBanner.setAttribute('aria-hidden', 'true');
  deathBanner.setAttribute('role', 'alert');
  deathBanner.innerHTML = '<div class="sf-death__big">SHIP DESTROYED</div><div class="sf-death__sub"></div>';
  root.appendChild(deathBanner);
  const deathSub = deathBanner.querySelector('.sf-death__sub');
  let deathHideTimer = 0;
  on('player:death', (defeat) => {
    const recovery = deathRecoverySubtitle(state, defeat);
    if (deathSub) {
      deathSub.textContent = recovery;
      deathSub.hidden = !recovery;
    }
    clearTimeout(deathHideTimer);
    deathBanner.hidden = false;
    deathBanner.removeAttribute('aria-hidden');
    deathBanner.classList.remove('show');
    if (typeof requestAnimationFrame === 'function') requestUiFrame(() => deathBanner.classList.add('show'));
    else deathBanner.classList.add('show');
    document.body.classList.add('sf-deathflash');
    setTimeout(() => document.body.classList.remove('sf-deathflash'), 700);
    deathHideTimer = setTimeout(() => {
      deathBanner.classList.remove('show');
      deathBanner.hidden = true;
      deathBanner.setAttribute('aria-hidden', 'true');
    }, 2500);
  });
  on('player:respawn', (payload) => {
    ctx.bus.emit('toast', {
      text: respawnToastText(payload || {}),
      kind: payload && payload.cargoLost ? 'warn' : 'good',
      ttl: 5,
    });
  });

  // ---- presentation captions (accessibility: subtitles for audio/gameplay cues) ----
  // presentationAdapters emits presentation:caption { text, assertive, shape, ... } for important
  // cues, but nothing subscribed — the events were emitted into the void. This mounts a visible
  // caption box (bottom-center, like subtitles) + an aria-live region so screen readers announce
  // the same text. The hook already carries text + an assertive flag for high-priority cues, so
  // wiring it closes the audio-caption accessibility gap for free.
  if (!document.getElementById('sf-caption-style')) {
    const cs = document.createElement('style');
    cs.id = 'sf-caption-style';
    cs.textContent = `
    .sf-caption { position:absolute; left:50%; bottom:14%; transform:translate(-50%, 8px);
      max-width:min(80vw, 640px); padding:0;
      color:var(--k-text-live); font-family:var(--k-text); font-size:var(--dp-fs-body); line-height:1.35; text-align:center;
      pointer-events:none; opacity:0; transition:opacity .18s ease, transform .18s ease;
      z-index:40; }
    .sf-caption.show { opacity:1; transform:translate(-50%, 0); }
    .sf-caption.assertive { color:var(--k-signal); }
     html.sf-reduce-motion .sf-caption { transition:opacity .18s ease; transform:translate(-50%,0); } 
    `;
    document.head.appendChild(cs);
  }
  const caption = document.createElement('div');
  caption.className = 'sf-caption';
  caption.hidden = true;
  caption.setAttribute('aria-hidden', 'true');
  root.appendChild(caption);
  // Two dedicated live regions so we never mutate aria-live on a single element.
  const livePolite = document.createElement('div');
  livePolite.className = 'sr-only';
  livePolite.setAttribute('aria-live', 'polite');
  livePolite.setAttribute('role', 'status');
  livePolite.setAttribute('aria-atomic', 'true');
  root.appendChild(livePolite);
  const liveAssertive = document.createElement('div');
  liveAssertive.className = 'sr-only';
  liveAssertive.setAttribute('aria-live', 'assertive');
  liveAssertive.setAttribute('role', 'alert');
  liveAssertive.setAttribute('aria-atomic', 'true');
  root.appendChild(liveAssertive);
  let captionHideTimer = 0;
  let captionFadeTimer = 0;
  // Restarting the fade-in needs a style flush between remove('show') and add('show'), and reading
  // offsetWidth forces a synchronous layout of the whole HUD. A burst of captions in one frame (game
  // start posts dozens) paid that flush every time - ~1 s of a 2.5 s loading freeze. The first caption of
  // a frame restarts the fade; later ones in the same frame only swap the text (the fade is already running).
  let captionFlushedThisFrame = false;
  const releaseCaptionFlush = () => { captionFlushedThisFrame = false; };
  on('presentation:caption', (p) => {
    if (!p || !p.text) return;
    // Swarm deny-list: robotic narration and the death line that repeats SHIP DESTROYED.
    if (swarmDeniesCaption(state, p.text)) return;
    clearTimeout(captionHideTimer);
    clearTimeout(captionFadeTimer);
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    // Route to the appropriate live region so screen readers get the right politeness without
    // mutating aria-live on a single element (which confuses some ATs).
    const live = p.assertive ? liveAssertive : livePolite;
    live.textContent = '';
    live.textContent = p.text;
    // Opening one-instruction rule (hudAttention): physical events are not sentences — while the
    // objective owns the first two minutes the visible caption retires. The live-region line
    // above still lands for assistive tech, which is not on screen.
    if (openingInstructionSolo(state) || (p.physical === true && p.showVisible === false)) {
      caption.classList.remove('show');
      caption.hidden = true;
      flightTextObstaclesStale = true;
      invalidateReceiptLane(false, { captionNode: caption });
      return;
    }
    caption.textContent = p.text;
    caption.hidden = false;
    caption.classList.toggle('assertive', !!p.assertive);
    // HUD-2 item 15: the fade-in restarts on the next animation frame (remove, then re-add the
    // class) instead of forcing a synchronous layout with offsetWidth inside the event handler.
    caption.classList.remove('show');
    if (!captionFlushedThisFrame) {
      captionFlushedThisFrame = true;
      const reshow = () => { releaseCaptionFlush(); if (!caption.hidden) caption.classList.add('show'); };
      if (typeof requestAnimationFrame === 'function') requestUiFrame(reshow);
      else setTimeout(reshow, 16);
    } else {
      caption.classList.add('show');
    }
    invalidateReceiptLane(false, { captionNode: caption });
    // A voice body carries its real duration — the caption outlives a long slow-register bark
    // instead of dying mid-word (assertive/polite defaults stand for non-voice captions).
    // Reading time from the words (about 58 characters a line), not a scrollHeight read that
    // forced layout right after the text write.
    const captionLines = Math.max(1, Math.ceil(String(p.text || '').length / 58));
    const readableTtl = Math.max(2400, Math.min(12000, captionLines * 900));
    const ttl = Number.isFinite(p.durationMs) && p.durationMs > 0
      ? Math.max(2400, p.durationMs)
      : Math.max(p.assertive ? 3200 : 2400, readableTtl);
    captionHideTimer = setTimeout(() => {
      caption.classList.remove('show');
      captionFadeTimer = setTimeout(() => {
        caption.hidden = true;
          externalCaptionsStale = true;
          flightTextObstaclesStale = true;
          invalidateReceiptLane(false, { captionNode: caption });
      }, 220); // let the fade-out finish before hiding
    }, ttl);
  });

  // ---- M1 doctrine player-tells (FLYBY / TETHER / CHARGE) + truthful tether prompt ownership ----
  // Max three pooled tell chips. Enemy-linked when on-screen; truthful off-screen edge chip with
  // direction (text chip — not a visor/screen-edge arc). Listens to live ai:telegraph from
  // tacticalAI combatDoctrine (engine_flare / attach_spool / weapon_charge).
  if (!document.getElementById('sf-tell-style')) {
    const ts = document.createElement('style');
    ts.id = 'sf-tell-style';
    ts.textContent = `
    .sf-tells { position:absolute; inset:0; z-index:36; pointer-events:none; overflow:hidden; }
    .sf-objarrow--overrun :is(.sf-objarrow__chev, .sf-objarrow__mark) { fill:var(--k-red, #ff2a3d); }
    .sf-objarrow--overrun .sf-objarrow__mark-bloom { stroke:var(--k-red, #ff2a3d); opacity:.4; }
    .sf-aimtag.sf-noshot { color:var(--k-red, #ff2a3d); letter-spacing:.04em; font-weight:700; }
    .sf-tell-link { position:absolute; left:0; top:0; height:1px; background:var(--k-red);
      opacity:.7; transform-origin:0 50%; pointer-events:none; }
    .sf-tell {
      position:absolute; left:0; top:0; display:none; align-items:center; gap:6px;
      max-width:min(58vw, 300px); padding:4px 9px;
      border:1px solid var(--dp-fin-border, rgb(214 232 240 / .16)); border-radius:5px;
      background:var(--dp-fin-sheen, linear-gradient(180deg, rgb(255 255 255 / .045), rgb(255 255 255 / 0) 42%, rgb(0 0 0 / .12))), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(14 18 26 / .92), rgb(8 11 18 / .94)));
      box-shadow:var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
      color:var(--k-text-live); font-family:var(--k-text);
      font-size:var(--dp-fs-data); line-height:1.2; white-space:nowrap;
      text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
      will-change:transform, opacity; opacity:0;
    }
    .sf-tell.is-on { display:inline-flex; opacity:1; }
    /* A phone tell with no room for its answer shrinks to the warning mark alone (phoneTellSeat's
       compact seat); the hull tell in the world still carries the attack. */
    .sf-tell.is-compact :is(.sf-tell__hint, .sf-tell__dir) { display:none; }
    .sf-tell__icon { font-size:var(--dp-fs-data); flex:0 0 auto; display:inline-flex; align-items:center;
      color:var(--k-red); }
    .sf-tell--TETHER .sf-tell__icon, .sf-tell--PROW .sf-tell__icon,
    .sf-tell--DISH .sf-tell__icon, .sf-tell--LAUNCH .sf-tell__icon,
    .sf-tell--CURTAIN .sf-tell__icon, .sf-tell--STALK .sf-tell__icon,
    .sf-tell--SCAN .sf-tell__icon, .sf-tell--SEAL .sf-tell__icon,
    .sf-tell--BAIT .sf-tell__icon, .sf-tell--COVER .sf-tell__icon,
    .sf-tell--PEEL .sf-tell__icon { color:var(--k-signal); }
    .sf-tell__glyph { display:block; }
    /* The chip is the answer alone: bright words beside the warning mark. */
    .sf-tell__hint { color:var(--k-text-live); font-weight:650; letter-spacing:.02em;
      overflow:hidden; text-overflow:ellipsis; }
    /* A phone's chip is narrower than the longest answer: the hint wraps to a second line
       instead of losing its last words to an ellipsis. */
    html[data-sf-mobile-flight="1"] .sf-tell { white-space:normal; }
    html[data-sf-mobile-flight="1"] .sf-tell__hint { text-overflow:clip; }
    .sf-tell__dir { color:var(--k-bone-62); margin-left:2px; flex:0 0 auto; transform-origin:50% 50%; }
    .sf-tell__dir svg { display:block; width:10px; height:10px; }
    .sf-tell.is-offscreen:not(.is-edge) .sf-tell__dir { display:inline-flex; }
    .sf-tell:not(.is-offscreen) .sf-tell__dir,
    .sf-tell.is-edge .sf-tell__dir { display:none; }
    .sf-tell.is-pulse { animation:sf-tell-pulse .45s ease-out 1; }
    @keyframes sf-tell-pulse {
      0% { filter:brightness(1.35); }
      100% { filter:brightness(1); }
    }
    html.sf-reduce-motion .sf-tell.is-pulse,
    html.sf-reduce-flash .sf-tell.is-pulse { animation:none !important; }
    
      html.sf-reduce-motion .sf-tell.is-pulse { animation:none !important; }
    
    `;
    document.head.appendChild(ts);
  }
  const tellRoot = document.createElement('div');
  tellRoot.className = 'sf-tells';
  // Visual chips are decorative for AT; a single shared assertive region announces once.
  tellRoot.setAttribute('aria-hidden', 'true');
  root.appendChild(tellRoot);
  // Reuse the existing assertive live region when present; otherwise a dedicated tell announcer.
  const tellLiveAssertive = liveAssertive || (() => {
    const el = document.createElement('div');
    el.className = 'sr-only';
    el.setAttribute('aria-live', 'assertive');
    el.setAttribute('role', 'alert');
    el.setAttribute('aria-atomic', 'true');
    root.appendChild(el);
    return el;
  })();
  const tellSlots = [];
  // Obstacles come from the shared geometry cache; layout moves and plate show/hide edges arrive
  // through invalidateAvoidRects (receipt lane, captions, panels, resize), never a TTL sweep.
  const tellPhoneAvoid = createAvoidRects(document, { exclude: (el) => !!el.closest?.('.sf-tells') });
  // updateDoctrineTells runs every frame and its blocker list only changes when a panel appears
  // or moves, so the rect rows are written into reused `{x,y,width,height}` slots instead of a
  // fresh object per obstacle per frame. The pool only grows; the live list is its prefix.
  const tellBlockerPool = [];
  const tellReservedScratch = [];
  const tellPhoneBlockers = [];
  function tellBlockerAt(index, left, top, width, height) {
    let slot = tellBlockerPool[index];
    if (!slot) slot = tellBlockerPool[index] = { x: 0, y: 0, width: 0, height: 0 };
    slot.x = left;
    slot.y = top;
    slot.width = width;
    slot.height = height;
    return slot;
  }
  for (let i = 0; i < TELL_POOL_SIZE; i++) {
    const linkEl = document.createElement('div');
    linkEl.className = 'sf-tell-link';
    linkEl.hidden = true;
    tellRoot.appendChild(linkEl);
    const el = document.createElement('div');
    el.className = 'sf-tell';
    // Non-live visual chip — no per-chip assertive region (avoids triple SR double-announce).
    el.setAttribute('aria-hidden', 'true');
    el.hidden = true;
    el.innerHTML =
      '<span class="sf-tell__icon" aria-hidden="true"></span>' +
      '<span class="sf-tell__hint"></span>' +
      '<span class="sf-tell__dir" aria-hidden="true">' +
      '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.6 7.2 5 3 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</span>';
    tellRoot.appendChild(el);
    tellSlots.push({
      el, linkEl, layoutOffset: null, geometry: { width: TELL_VISUAL_WIDTH, height: TELL_VISUAL_HEIGHT },
      geometryKey: null,
      iconEl: el.querySelector('.sf-tell__icon'),
      hintEl: el.querySelector('.sf-tell__hint'),
      dirEl: el.querySelector('.sf-tell__dir'),
      entityId: null,
      tellId: null,
      startedTick: -1,
      expiresAtTick: -1,
      age: Infinity,
      announced: '',
    });
  }
  const tellGeomCache = new Map();
  let tellGeometryScope = '';
  const tellGeometryObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const entry of entries) {
      const slot = tellSlots.find(item => item.el === entry.target);
      const rect = entry.contentRect;
      const box = entry.borderBoxSize?.[0];
      if (slot?.geometryKey && !slot.el.classList.contains('is-compact') && rect?.width > 0 && rect?.height > 0) {
        slot.geometry = {
          width: (box?.inlineSize ?? rect.width + 14) + 8,
          height: (box?.blockSize ?? rect.height + 8) + 8,
        };
        tellGeomCache.set(slot.geometryKey, slot.geometry);
      }
    }
  }) : null;
  for (const slot of tellSlots) tellGeometryObserver?.observe(slot.el, { box: 'border-box' });
  hudUnsubscribers.push(() => tellGeometryObserver?.disconnect());
  // Per-frame doctrine-tell projection scratch + shared centered-transform options (never mutated).
  const tellProjectionWorld = { x: 0, y: 0, z: 0 };
  const tellProjectionScreen = { x: 0, y: 0, onScreen: false };
  const tellSubjectScreenRect = { x: 0, y: 0, width: 0, height: 0 };
  const tellTransformCentered = Object.freeze({ center: true });
  const warning = { placement: null };
  flightWarningByState.set(state, warning);
  hudUnsubscribers.push(() => flightWarningByState.delete(state));

  // The profile keeps how often each kind's answer has shown (a first-hour profile row), written the
  // way the page writes every profile field: the page's settings, the worker's lane copy, then
  // settings:changed so the save system persists the profile.
  // The last counted showing of each kind: a second emission from the same hull inside its window
  // (a mine-layer's second drop, a re-flare) is the same attack, never a new showing.
  const tellLastShowing = new Map();
  function recordTellAnswerShown(tellId, count) {
    const settings = state.settings || (state.settings = {});
    const seen = settings.tellsAnswered && typeof settings.tellsAnswered === 'object' ? settings.tellsAnswered : {};
    settings.tellsAnswered = { ...seen, [tellId]: count };
    laneWriteSetting(state, 'settings.tellsAnswered', { ...settings.tellsAnswered });
    if (ctx.bus && typeof ctx.bus.emit === 'function') ctx.bus.emit('settings:changed', { section: null, key: 'tellsAnswered' });
  }

  function retireTell(slot) {
    if (!slot || slot.age >= Infinity) return;
    slot.entityId = null;
    slot.dangerTell = null;
    slot.tellId = null;
    slot.startedTick = -1;
    slot.expiresAtTick = -1;
    slot.age = Infinity;
    slot.announced = '';
    // The binder owns is-on/is-offscreen/is-compact on slot.el (setClass re-seats them on
    // acquire): retire through setClass so its cache cannot hold "on" after the classes came
    // off. is-pulse and the kind classes have writers outside the binder and stay direct.
    setClass(slot.el, 'is-on', false);
    setClass(slot.el, 'is-offscreen', false);
    setClass(slot.el, 'is-compact', false);
    slot.el.classList.remove('is-pulse', ...TELL_KIND_CLASSES);
    slot.el.hidden = true;
    setHidden(slot.linkEl, true); // binder-guarded: a direct `hidden =` re-set queued a mutation record a frame per live tell
    slot.layoutOffset = null;
    slot.geometryKey = null;
    slot.geometryRead = null;
    slot.pulseToken = (slot.pulseToken | 0) + 1;
    slot.iconGlyph = null;
    slot.iconEl.innerHTML = '';
    setText(slot.iconEl, '');
    setText(slot.hintEl, '');
  }

  function acquireTellSlot(entityId, generation) {
    let free = null;
    let oldest = tellSlots[0];
    for (const slot of tellSlots) {
      if (slot.entityId === entityId && slot.dangerTell?.sourceGeneration === generation && slot.age < Infinity) return slot;
      if (slot.age >= Infinity && !free) free = slot;
      if (slot.age > oldest.age) oldest = slot;
    }
    return free || oldest;
  }

  function pushDoctrineTell(payload) {
    const tellId = doctrineTellKind(payload);
    if (!tellId) return;
    const entityId = payload.entityId;
    if (entityId == null) return;
    // Only surface tells aimed at the player (or legacy emissions with no target field).
    if (payload.targetId != null && payload.targetId !== state.playerId) return;
    const tick = Number.isInteger(payload.tick) ? payload.tick
      : (Number.isInteger(state.tick) ? state.tick : 0);
    // CW-TELLS: floor to the design's 0.6 s tell beat so the HUD never under-telegraphs the sim
    // hold-fire window (03_COMBAT §9: every attack telegraphs ≥ 0.6 s).
    const durationTicks = Math.max(DEFAULT_TELEGRAPH_TICKS, Math.floor(Number(payload.durationTicks) || DEFAULT_TELEGRAPH_TICKS));
    const dangerTell = isRequiredDoctrineDangerTell(payload, state.playerId) ? payload : null;
    if (dangerTell && doctrineTellPresentationTick(state, payload) > tick + payload.durationTicks) return;
    // One showing per attack: a kind with a chip already up (a pack, a refresh) joins it. A new
    // attack of a kind already answered twice on this profile shows nothing on the glass; its hull
    // tell still plays in the world.
    // A tell from no live hull (an arena's own mines) has nothing to answer and never spends one.
    const source = state.entities?.get?.(entityId);
    if (!source || source.alive === false) return;
    if (!tellSlots.some((other) => other.age < Infinity && other.tellId === tellId)) {
      const last = tellLastShowing.get(tellId);
      const sameAttack = last && last.entityId === entityId && tick >= last.fromTick && tick <= last.untilTick;
      if (!sameAttack) {
        const shown = tellAnswerShowings(state.settings, tellId);
        if (shown >= TELL_ANSWER_SHOWINGS || !DOCTRINE_TELL_HINT[tellId]) return;
        recordTellAnswerShown(tellId, shown + 1);
        tellLastShowing.set(tellId, { entityId, fromTick: tick, untilTick: tick + durationTicks + TELL_SAME_ATTACK_TICKS });
      } else {
        last.untilTick = Math.max(last.untilTick, tick + durationTicks + TELL_SAME_ATTACK_TICKS);
      }
    }
    const generation = dangerTell?.sourceGeneration;
    const slot = acquireTellSlot(entityId, generation);
    const wasSame = slot.entityId === entityId && slot.dangerTell?.sourceGeneration === generation
      && slot.tellId === tellId && slot.age < Infinity;
    if (!wasSame) slot.layoutOffset = null;
    slot.entityId = entityId;
    slot.dangerTell = dangerTell;
    slot.tellId = tellId;
    slot.startedTick = tick;
    slot.expiresAtTick = tick + (dangerTell ? dangerTell.durationTicks : durationTicks);
    slot.age = 0;
    // Several live tells of one kind (three Fuse carriers at once) each keep their slot, but only the
    // first carries the answer: the same words stacked three times read as clutter (lead look).
    const sameKindLive = tellSlots.some((other) => other !== slot && other.age < Infinity
      && other.tellId === tellId && other.entityId !== entityId && other.hintEl && other.hintEl.textContent);
    const hint = sameKindLive ? '' : (DOCTRINE_TELL_HINT[tellId] || '');
    const icon = DOCTRINE_TELL_ICON[tellId] || '⚠';
    slot.el.classList.remove(...TELL_KIND_CLASSES);
    slot.el.classList.add(`sf-tell--${tellId}`);
    // The drawn mark renders as an element (innerHTML with internally-authored markup from
    // glyphs.js); the text icon stays a textContent write. Labels below remain text either way.
    const glyphName = tellGlyphName(tellId);
    if (glyphName) {
      if (slot.iconGlyph !== glyphName) {
        slot.iconGlyph = glyphName;
        slot.iconEl.innerHTML = glyphSvg(glyphName, 12, 'sf-tell__glyph');
      }
    } else {
      slot.iconGlyph = null;
      setText(slot.iconEl, icon);
    }
    const wordsChanged = slot.hintEl._sfText !== hint;
    setText(slot.hintEl, hint);
    slot.el.hidden = false;
    // The binder owns is-on on slot.el (retireTell resets it through setClass): write through
    // the same cache so the cached state cannot drift from the DOM.
    setClass(slot.el, 'is-on', true);
    // This event can arrive before the queued read. Reseat from the final words when the slot leads.
    if (!wasSame || wordsChanged) {
      slot.geometryKey = null;
      slot.geometryRead = null;
    }
    // Visual chips are non-live (aria-hidden); one shared assertive region announces once.
    const announce = hint;
    if (announce !== slot.announced) {
      slot.announced = announce;
      tellLiveAssertive.textContent = '';
      tellLiveAssertive.textContent = announce;
    }
    // Pulse only on fresh tell; honor reduce-motion / reduce-flash (class + runtime flags).
    const allowPulse = !getMotionReduced() && !getFlashReduced()
      && !(typeof document !== 'undefined' && document.documentElement
        && (document.documentElement.classList.contains('sf-reduce-motion')
          || document.documentElement.classList.contains('sf-reduce-flash')));
    // The pulse restart used to force a sync layout (`void offsetWidth`). Removing the class
    // now and re-adding it on the next animation frame applies the same restart without the
    // read — the same pattern as restartCreditsChipPulse. The token cancels a stale re-add.
    slot.pulseToken = (slot.pulseToken | 0) + 1;
    if (!wasSame && allowPulse) {
      slot.el.classList.remove('is-pulse');
      const token = slot.pulseToken;
      const nextFrame = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame.bind(globalThis) : (fn) => setTimeout(fn, 0);
      nextFrame(() => { if (slot.pulseToken === token) slot.el.classList.add('is-pulse'); });
    } else {
      slot.el.classList.remove('is-pulse');
    }
  }

  on('ai:telegraph', (p) => pushDoctrineTell(p || {}), { committedPresentation: true });
  on('ai:doctrinePhase', (p) => {
    if (!isDoctrineDangerTellEnd(p, state.playerId)) return;
    for (const slot of tellSlots) {
      if (slot.dangerTell && doctrineDangerTellEnds(slot.dangerTell, p)) retireTell(slot);
    }
  }, { committedPresentation: true });
  // CW-TELLS (INV-21 item 5): the Enemy Mind's facts ride the same chip machinery. Only
  // decisions aimed at the player pass pushDoctrineTell's existing target filter, and the
  // pure mapper decides which verbs earn a chip at all (press/regroup stay silent).
  on('ai:mind:decision', (p) => pushDoctrineTell({ ...(p || {}), kind: 'mind_decision' }));
  on('ai:mind:mistake', (p) => pushDoctrineTell({ ...(p || {}), kind: 'mind_mistake' }));
  const retireAllDoctrineTells = () => {
    warning.placement = null;
    tellLastShowing.clear();
    for (const slot of tellSlots) retireTell(slot);
  };
  on('run:ended', retireAllDoctrineTells);
  on('run:resultsReady', retireAllDoctrineTells);

  function updateDoctrineTells(frameDt, swarm) {
    if (!tellSlots.some(slot => slot.age < Infinity)) return;
    const canProject = typeof helpers.worldToScreen === 'function';
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    const w = projections.width;
    const h = projections.height;
    const html = document.documentElement;
    const phoneTells = html?.getAttribute?.('data-sf-mobile-flight') === '1';
    const scope = `${w}x${h}|${document.defaultView?.devicePixelRatio ?? 1}|${phoneTells}|${html?.lang || ''}|${state.settings?.locale || ''}`;
    if (tellGeometryScope !== scope) {
      tellGeometryScope = scope;
      tellGeomCache.clear();
      for (const slot of tellSlots) {
        slot.geometryKey = null;
        slot.geometryRead = null;
      }
    }
    // The tells seat against the last published obstacles; a stale set is re-read after this
    // frame's own layout pass, where the rectangles are already computed.
    if (!refreshObstaclesAfterLayout()) refreshFlightTextObstacleSnapshot();
    // The first picture seats the final words with the CSS width cap and room for wrapped text.
    // The following layout pass publishes the tighter, measured box for those same words.
    const lead = pickLeadTell(tellSlots, state);
    const leadSlot = lead ? lead.slot : null;
    if (leadSlot) {
      const hint = DOCTRINE_TELL_HINT[leadSlot.tellId] || '';
      setText(leadSlot.hintEl, hint);
      const geomKey = doctrineTellGeometryKey(leadSlot.tellId, hint);
      if (leadSlot.geometryKey !== geomKey) {
        leadSlot.geometry = tellGeomCache.get(geomKey) || { width: Math.min(w * 0.58, 300) + 28,
          height: phoneTells ? 76 : 40 };
        leadSlot.geometryKey = geomKey;
        leadSlot.geometryRead = null;
      }
    }
    // Blocker rows are written into the reused pool above: same values, same order, no per-frame
    // array plus one object literal per measured obstacle.
    const obstacles = getFlightTextObstacles();
    const reserved = tellReservedScratch;
    reserved.length = 0;
    for (let i = 0; i < obstacles.length; i++) {
      const row = obstacles[i];
      if (!TELL_OBSTACLE_OWNERS.has(row.owner)) continue;
      reserved.push(tellBlockerAt(reserved.length, row.left, row.top, row.width, row.height));
    }
    const plates = objectiveEdgeObstacles();
    if (plates.left) reserved.push(plates.left);
    if (plates.rail) reserved.push(plates.rail);
    if (plates.right) reserved.push(plates.right);
    if (targetEdge.style.display !== 'none') reserved.push(targetMarkerRecord.bounds);
    // The marker canvas paints off-screen threat tags after this pass;
    // reserve their screen boxes so a FLYBY chip sits clear of them instead of over the words.
    const haloRecords = threatHalo.records;
    if (haloRecords && Array.isArray(haloRecords.hostiles)) {
      const hostiles = haloRecords.hostiles;
      for (let i = 0; i < hostiles.length; i++) {
        const box = haloEdgeTagScreenBox(hostiles[i], HALO_TAG_TELL_PAD);
        if (box) reserved.push(tellBlockerAt(reserved.length, box.x, box.y, box.width, box.height));
      }
    }
    const floorLabelStart = reserved.length;
    const floorLabels = swarm ? floatingText.getFloorPadLabelRects() : null;
    if (floorLabels) {
      for (const label of floorLabels) {
        reserved.push(tellBlockerAt(reserved.length, label.x, label.y, label.w, label.h));
      }
    }
    // HUD-2 Item 9: ONE threat direction prompt at a time (most urgent kind, nearest carrier),
    // anchored cleanly to the viewport edge in the threat's direction — never stacking multiple
    // floating threat boxes and never drawing a red stabbing wire across the ship.
    const playerEnt = state.entities?.get?.(state.playerId);
    let playerOrigin = null;
    if (canProject && playerEnt && playerEnt.pos) {
      const pp = projectPresentedHudAnchor(state, projections, playerEnt, tellProjectionWorld, tellProjectionScreen);
      if (pp && Number.isFinite(pp.x) && Number.isFinite(pp.y)) {
        playerOrigin = { x: pp.x, y: pp.y };
        const gap = Math.max(24, targetPixelRadius(tellProjectionWorld, playerEnt.radius || 8, pp, playerEnt) + 12);
        reserved.push(tellBlockerAt(reserved.length, pp.x - gap, pp.y - gap, gap * 2, gap * 2));
      }
    }
    const phoneAvoid = phoneTells ? tellPhoneAvoid.get() : null;
    for (let slotIndex = 0; slotIndex < tellSlots.length; slotIndex++) {
      const slot = tellSlots[slotIndex];
      if (slot.age >= Infinity) continue;
      slot.age += frameDt;
      const cueTick = slot.dangerTell ? doctrineTellPresentationTick(state, slot.dangerTell) : tick;
      if (cueTick > slot.expiresAtTick) { retireTell(slot); continue; }
      const ent = doctrineTellSlotSource(state, slot);
      if (!ent || ent.alive === false || !ent.pos) { retireTell(slot); continue; }
      if (lead) {
        if (slot !== lead.slot) { setDisplay(slot.el, false); setHidden(slot.linkEl, true); continue; }
        setText(slot.hintEl, DOCTRINE_TELL_HINT[slot.tellId] || '');
      }
      if (!canProject) {
        // The shared live-region announcement remains available, but a visual chip without an
        // authoritative projection would lie about direction and therefore stays hidden.
        setDisplay(slot.el, false);
        setHidden(slot.linkEl, true); // binder-guarded: a direct `hidden =` re-set queued a mutation record a frame per live tell
        continue;
      }
      const proj = projectPresentedHudAnchor(state, projections, ent, tellProjectionWorld, tellProjectionScreen);
      let subjectRect = null;
      if (proj && Number.isFinite(proj.x) && Number.isFinite(proj.y)) {
        const worldRadius = Number.isFinite(ent.radius) && ent.radius > 0 ? ent.radius : 8;
        const radiusPx = Math.max(18, targetPixelRadius(tellProjectionWorld, worldRadius, proj, ent) + 12);
        tellSubjectScreenRect.x = proj.x - radiusPx;
        tellSubjectScreenRect.y = proj.y - radiusPx;
        tellSubjectScreenRect.width = radiusPx * 2;
        tellSubjectScreenRect.height = radiusPx * 2;
        subjectRect = tellSubjectScreenRect;
      }
      let placement;
      if (phoneTells) {
        // Phone: seat clear of the deck, shrink to the kind word, else hide (MOB-08).
        // Same list as `reserved.concat(tellPhoneAvoid.get())` produced, refilled in place.
        const avoid = phoneAvoid;
        tellPhoneBlockers.length = 0;
        for (let i = 0; i < reserved.length; i++) tellPhoneBlockers.push(reserved[i]);
        for (let i = 0; i < avoid.length; i++) tellPhoneBlockers.push(tellBlockerRect(avoid[i]));
        const blockers = tellPhoneBlockers;
        const dims = slot.geometry;
        const place = (d) => resolveDoctrineTellPlacement(w, h, proj, slotIndex, blockers, slot.layoutOffset, d,
          { subjectRect });
        let seat = seatPhoneTell(place, blockers, dims);
        if (!seat && floorLabels?.length) {
          // Preserve the danger cue if a narrow deck has no belt of space clear of the prices.
          blockers.splice(floorLabelStart, floorLabels.length);
          seat = seatPhoneTell(place, blockers, dims);
        }
        placement = seat && seat.placement;
        setClass(slot.el, 'is-compact', !!(seat && seat.compact));
      } else {
        setClass(slot.el, 'is-compact', false);
        const dims = slot.geometry;
        placement = resolveDoctrineTellPlacement(
          w, h, proj, 0, reserved, null, dims,
          { edgeAnchor: true, origin: playerOrigin, subjectRect },
        );
      }
      if (!placement) { setDisplay(slot.el, false); setHidden(slot.linkEl, true); continue; }
      reserved.push(tellBlockerAt(reserved.length,
        placement.x - placement.width / 2, placement.y - placement.height / 2,
        placement.width, placement.height));
      slot.layoutOffset = null;
      setDisplay(slot.el, true, 'inline-flex');
      setClass(slot.el, 'is-offscreen', !placement.onScreen || !!placement.edgeAnchored);
      setClass(slot.el, 'is-edge', !!placement.edgeAnchored);
      warning.placement = placement;
      setHudScreenTransform(slot.el, placement.x, placement.y, tellTransformCentered);
      setHidden(slot.linkEl, true); // binder-guarded: a direct `hidden =` re-set queued a mutation record a frame per live tell
      const bearing = tellBearingMark(placement);
      if (slot.dirEl) {
        setHidden(slot.dirEl, bearing == null);
        if (bearing != null) setStyle(slot.dirEl, 'transform', `rotate(${bearing.toFixed(1)}deg)`);
      }
      setHidden(slot.el, false);
      setClass(slot.el, 'is-on', true);
      if (slot === leadSlot) queueDoctrineTellGeometryRead(slot, tellGeomCache, document);
    }
  }

  // ---- HUD meta-arc: the three phases of complicity (STABLE LOAD, tag flicker, manifest ghost) ----
  // Mounted as a HUD sub-component (like the death banner). Driven by hud:phase / hud:tagFlicker
  // events the story system emits. Inject its CSS once, then create + tick it.
  if (!document.getElementById('sf-hudmeta-style')) {
    const ms = document.createElement('style');
    ms.id = 'sf-hudmeta-style';
    ms.textContent = HUD_META_CSS;
    document.head.appendChild(ms);
  }
  const hudMeta = createHudMeta(ctx);

  // Refresh when cargo changes. The first fill of an empty hold names the manifest key once.
  let holdWasEmpty = !cargoOccupied(state.player && state.player.cargo);
  on('cargo:changed', (payload) => {
    updateFlightCargoBar();
    const cargo = (payload && payload.cargo) || (state.player && state.player.cargo);
    const line = noteFirstCargoLanding(state, {
      wasEmpty: holdWasEmpty,
      cargo,
      bindingLabel: promptLabel('cargo'),
    });
    holdWasEmpty = !cargoOccupied(cargo);
    if (line) ctx.bus.emit('toast', { text: line, kind: 'info', ttl: 6 });
  });

  on('tether:latched', updateFlightCargoBar);
  on('tether:released', updateFlightCargoBar);
  on('navigation:waypoint', updateFlightCargoBar);
  on('navigation:cleared', updateFlightCargoBar);

  // Expose toggle/close for the input system
  // CARGO-BAG-UI: the cargo key opens the bag (cargoBag.js) — a compact slot grid at the side of
  // the screen that never pauses flight. The old full-screen manifest no longer opens from flight.
  let cargoBag = null;
  on('ui:toggleCargo', () => cargoBag?.toggle());
  on('ui:closeCargo', () => cargoBag?.close());

  function mountAdventure() {
    if (adventure) return;
    adventure = true;
    cargoBag = createCargoBag({ root, state, bus: ctx.bus, ctx });
    flightHelm.seatBerths(true);
    updateFlightCargoBar();
  }
  function unmountAdventure() {
    adventure = false;
    flightHelm.seatBerths(false);
    updateFlightCargoBar();
    dropAwardLight();
    cargoBag?.destroy();
    cargoBag = null;
  }
  hudUnsubscribers.push(unmountAdventure);
  if (startAdventure) mountAdventure();
  else unmountAdventure();

  // WANTED indicator (V2 §20b / cut-list #15): a persistent red alert when the player's heat is
  // above the lawful-engagement threshold. Event-driven from the heat system's heat:changed.
  // INF-077: the alert traces the heat to its convicting incident (see wantedReason.js) —
  // the accepted receipt's kind, affected party, and witness/jurisdiction basis. Suspicion
  // without a receipt shows no reason at all, never a witness claim.
  let wantedActive = false;
  let wantedReason = '';
  let lastWantedText = '';
  function wantedContext(packet = null) {
    if (packet && packet.zone) return { ...state, zone: packet.zone };
    return state;
  }
  // Below WANTED the red line stays silent, so the first heat rise from each crime speaks once in
  // amber (W2-CRIME-LINE). The same reason and victim stay quiet for 6 s of sim time, so a held
  // trigger is one line. The WANTED line replaces it.
  let suspicionKey = '';
  let suspicionAt = -Infinity;
  function syncSuspicionLine(packet, wanted) {
    if (wanted) { alerts.clear('suspicion'); return; }
    if (!packet || !(packet.value > packet.previousValue) || !(packet.value < packet.threshold)) return;
    const text = suspicionLineText(packet, state);
    if (!text) return;
    const now = Number(state.simTime) || 0;
    const key = `${packet.reason}|${packet.victimId ?? packet.factionId ?? ''}`;
    if (key === suspicionKey && now - suspicionAt < 6 && now >= suspicionAt) return;
    suspicionKey = key;
    suspicionAt = now;
    alerts.raise({ key: 'suspicion', sev: 'warn', text, ttl: 5 });
  }
  function syncWantedAlert(packet = null) {
    if (!alerts) return;
    const v = packet && typeof packet.value === 'number'
      ? packet.value
      : (state.player && state.player.heat) || 0;
    const wanted = v >= 0.15;
    syncSuspicionLine(packet, wanted);
    if (packet) wantedReason = wantedKindText(packet, state.player);
    else if (wanted) wantedReason = wantedKindText(null, state.player) || wantedReason;
    if (wanted) {
      const ctxForWanted = wantedContext(packet);
      if (!wantedActive) {
        const text = wantedAlertText(v, wantedReason, false, ctxForWanted);
        alerts.raise({ key: 'wanted', sev: 'danger', text, ttl: Infinity });
        wantedActive = true;
        lastWantedText = text;
        const teach = noteFirstWantedMark(state, true);
        if (teach) ctx.bus.emit('toast', { text: teach, kind: 'info', ttl: 6 });
      } else {
        // Cooling heat is never an escalation. HUNTERS copy may only come from a live
        // incoming-response fact; until one is published, the status stays plain WANTED.
        const text = wantedAlertText(v, wantedReason, false, ctxForWanted);
        if (text !== lastWantedText) {
          alerts.raise({ key: 'wanted', sev: 'danger', text, ttl: Infinity });
          lastWantedText = text;
        }
      }
    } else if (wantedActive) {
      alerts.clear('wanted');
      wantedActive = false;
      wantedReason = '';
      lastWantedText = '';
    }
  }
  if (alerts) {
    on('heat:changed', (p) => syncWantedAlert(p || {}));
    on('save:loaded', () => {
      wantedReason = '';
      syncWantedAlert(null);
    });
  }

  // No weapons:vent toast: player guns never vent (Wave B deleted player heat), and this
  // handler only ever listened for the player. NPC vent feedback keeps its own owners
  // (vfx _onWeaponVent, audioSystem's railgun sag, ships.js).

  // ---------------------------------------------------------------------------
  // Combat HUD update — lock ring + target lock diamond
  // ---------------------------------------------------------------------------
  function hideContactMarks(from = 0) {
    // The records past `from` simply stop being painted.
    flightMarkerSource.contactMarkCount = from;
  }
  // One lean contact mark: plain values at the 0.1 px the element path stored, read by the canvas.
  function writeContactMarkRec(i, mark, x, y) {
    const rec = contactMarkRecs[i];
    rec.x = Math.round(x * 10) / 10;
    rec.y = Math.round(y * 10) / 10;
    rec.relation = mark.relation || 'neutral';
    rec.shape = mark.shape || 'square';
    rec.variant = mark.variant || '';
  }

  // The Swarm round panel, resolved once and re-looked-up at most every 250 ms while absent
  // (Adventure) instead of a document-wide querySelector on every frame.
  let contactCrunEl = null;
  // survivalHud mounts the round panel into this HUD's own left context strip (else #hud),
  // so its reference comes from a walk of those two child lists, and only when one of them gained
  // or lost a child. No document lookup runs in flight.
  let leanCrunScanKey = -1;
  function leanCrunInChildren(host) {
    const kids = host && host.children;
    if (!kids) return null;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (child && child.classList && child.classList.contains('sf-crun')) return child;
    }
    return null;
  }
  function contactCrunElementLean() {
    if (contactCrunEl) {
      if (contactCrunEl.isConnected !== false
        && (contactCrunEl.parentNode === leftContext || contactCrunEl.parentNode === root)) return contactCrunEl;
      // Removed or replaced (a remount can keep the child count equal): look again now.
      contactCrunEl = null;
      leanCrunScanKey = -1;
    }
    const key = ((leftContext && leftContext.children ? leftContext.children.length : 0) * 4096)
      + (root && root.children ? root.children.length : 0);
    if (key === leanCrunScanKey) return null;
    leanCrunScanKey = key;
    contactCrunEl = leanCrunInChildren(leftContext) || leanCrunInChildren(root);
    return contactCrunEl;
  }
  function roundPanelElement() {
    return contactCrunElementLean();
  }

  // HUD-FRAME-BREADTH: which contacts earn a mark is decided by the 'contact-marks' scheduler
  // job at 15 Hz into the spec pool below; the transforms are still written every frame so
  // the marks track presented hulls at the render rate. The census scan and classification
  // never run more than 15 times a second.
  const contactMarkSpecs = [];
  for (let i = 0; i < CONTACT_MARK_POOL; i++) contactMarkSpecs.push({ e: null, cls: null });
  let contactMarkSpecCount = 0;

  function contactMarkLifeLost() {
    for (let i = 0; i < contactMarkSpecCount; i++) {
      const { e, life } = contactMarkSpecs[i];
      if (e.alive === false || e.occupantGeneration !== life || state.entities.get(e.id) !== e) return true;
    }
    return false;
  }

  function solveContactMarks() {
    contactMarkSpecCount = 0;
    const p = framePlayer;
    if (!p || !p.pos || !helpers.worldToScreen) return;
    const selectedId = targetTruth.selectedId;
    let n = 0;
    for (const row of contactCensus(state, p).rows) {
      const e = row.e;
      const d2 = row.distSq;
      if (d2 > CONTACT_MARK_RANGE_SQ) continue;
      let at = n < CONTACT_MARK_POOL ? n : CONTACT_MARK_POOL - 1;
      if (n >= CONTACT_MARK_POOL && d2 >= contactMarkNear[at].d2) continue;
      if (n < CONTACT_MARK_POOL) n += 1;
      while (at > 0 && contactMarkNear[at - 1].d2 > d2) {
        contactMarkNear[at].e = contactMarkNear[at - 1].e;
        contactMarkNear[at].d2 = contactMarkNear[at - 1].d2;
        at -= 1;
      }
      contactMarkNear[at].e = e;
      contactMarkNear[at].d2 = d2;
    }
    for (let i = 0; i < n && contactMarkSpecCount < CONTACT_MARK_POOL; i++) {
      const e = contactMarkNear[i].e;
      classifyContact(state, e, contactMarkClass, { selectedId });
      if (!contactMarkClass.living || !contactMarkClass.observed || contactMarkClass.selected) continue;
      const spec = contactMarkSpecs[contactMarkSpecCount++];
      spec.e = e;
      spec.life = e.occupantGeneration;
      spec.cls = Object.assign(spec.cls || (spec.cls = {}), contactMarkClass);
    }
  }

  function paintContactMarks(p, selectedId, effectiveId) {
    if (!p || !p.pos || !helpers.worldToScreen || !contactMarkSpecCount) { hideContactMarks(0); return; }
    const panelObstacles = objectiveEdgeObstacles();
    const markClipRects = [];
    if (panelObstacles.left) markClipRects.push(panelObstacles.left);
    if (panelObstacles.right) markClipRects.push(panelObstacles.right);
    if (panelObstacles.orrery) markClipRects.push(panelObstacles.orrery);
    if (panelObstacles.rail && panelObstacles.rail !== panelObstacles.orrery) markClipRects.push(panelObstacles.rail);
    const utilRect = utilityRow && utilityRow.style.display !== 'none' ? cachedMarkClipBox(markClipCache.util, utilityRow) : null;
    if (utilRect) markClipRects.push(utilRect);
    const deckRect = decisionDeckBox();
    if (deckRect) markClipRects.push(deckRect);
    const crunEl = roundPanelElement();
    const crunRect = crunEl && !crunEl.hidden && crunEl.style?.display !== 'none'
      ? cachedMarkClipBox(markClipCache.crun, crunEl) : null;
    if (crunRect) markClipRects.push(crunRect);

    let used = 0;
    for (let i = 0; i < contactMarkSpecCount && used < CONTACT_MARK_POOL; i++) {
      const spec = contactMarkSpecs[i];
      const e = spec.e;
      // The pip target and a fresh selection are re-judged every frame: a mark must not
      // linger the ~66 ms between solves on the hull the guns already address.
      if (!e || (effectiveId != null && e.id === effectiveId) || e.id === selectedId) continue;
      const anchor = presentedEntityAnchor(e);
      if (!anchor) continue;
      contactMarkWorld.x = anchor.x; contactMarkWorld.y = 0; contactMarkWorld.z = anchor.z;
      const c = projections.project(contactMarkWorld, contactMarkScreen, e);
      if (!c.onScreen) continue;
      const edge = projectPresentedHudAnchor(state, projections, e, contactMarkEdgeWorld, contactMarkEdgeScreen, Number(e.radius) || 8);
      const px = edge.onScreen ? Math.max(1, Math.abs(edge.x - c.x)) : 0;
      const markX = c.x;
      const markY = c.y - px - 11;
      if (pointInHudPanels(markX, markY, markClipRects, 14) || pointInHudPanels(c.x, c.y, markClipRects, 8)) continue;
      const mark = contactMark(spec.cls, px);
      if (!mark) continue;
      writeContactMarkRec(used++, mark, markX, markY);
    }
    hideContactMarks(used);
  }

  function updateCombatHud(p, slow, overlayTick) {
    if (!p) {
      setClass(lockRing, 'active', false);
      setClass(lockRing, 'locked', false);
      // sf-lockring--latch has direct writers (the latch restart below and the teardown where
      // the ring is built): keep this clear direct too — a cached false would skip a needed re-add.
      lockRing.classList.remove('sf-lockring--latch');
      if (lockDiamond) lockDiamond.classList.remove('sf-lockdiamond--locked');
      _latchApplied = false;
      _latchToken += 1; // cancel a latch re-add scheduled just before the player vanished
      setClass(lockDiamond, 'visible', false);
      setDisplay(targetEdge, false);
      setClass(lineTargetTag, 'visible', false);
      setClass(noShotTag, 'visible', false);
      setClass(lockMassTag, 'visible', false);
      lockMassTag._sfOkAt = 0;
      hideContactMarks(0);
      updateMassCouplingOverlays(null);
      threatHalo.update(null, null, null);
      return;
    }

    const combat = p.data && p.data.combat;
    const weapons = p.data && p.data.weapons;

    // ---- Lock-on progress ring ----
    // Show when the player has a lock-requiring weapon and is building/holding a lock.
    const lockProgress = combat ? (combat.lockProgress || 0) : 0;
    const isLocking = lockProgress > 0 && lockProgress < 1;
    const isLocked = lockProgress >= 1;
    if (isLocking || isLocked) {
      stampMarkLive(lockRing);
      setClass(lockRing, 'active', true);
      setClass(lockRing, 'locked', isLocked);
      const offset = LOCK_C * (1 - lockProgress);
      const offsetText = offset.toFixed(2);
      setAttr(lockFill, 'stroke-dashoffset', offsetText);
      const stage = isLocked ? 'locked' : (lockProgress < 0.45 ? 'acquiring' : 'tracking');
      setAttr(lockRing, 'data-stage', stage);
      if (lockDiamond) setAttr(lockDiamond, 'data-stage', stage);
      _lockStageApplied = true;
      const lockTarget = combat.lockTarget != null
        ? resolveWorldPresentationEntity(state, combat.lockTarget) : null;
      setText(lockLabel, targetLockChipText(lockTarget, lockProgress));
      if (isLocked) {
        if (lockBrackets) setStyle(lockBrackets, 'transform', 'scale(1)');
      } else if (stage === 'tracking') {
        if (lockBrackets) {
          const bScale = 1.4 - (lockProgress - 0.45) * 0.72;
          setStyle(lockBrackets, 'transform', `scale(${bScale.toFixed(3)})`);
        }
      } else {
        if (lockBrackets) setStyle(lockBrackets, 'transform', 'scale(1.4)');
      }
      const innerRing = lockRing._sfInner || (lockRing._sfInner = lockRing.firstElementChild);
      if (innerRing) {
        setLagTranslate(innerRing, opticalGLag.x * 0.95, opticalGLag.y * 0.95);
      }
    } else {
      // Lock progress wobbling on the cone edge must not blink the ring: hold through the
      // mark-grace window, then retire (the CSS fades opacity, visibility sleeps the layer).
      const ringLive = markStillLive(lockRing);
      setClass(lockRing, 'active', ringLive);
      setClass(lockRing, 'locked', false);
      if (!ringLive && _lockStageApplied) {
        _lockStageApplied = false;
        clearAttr(lockRing, 'data-stage');
        if (lockDiamond) clearAttr(lockDiamond, 'data-stage');
      }
      if (lockBrackets) setStyle(lockBrackets, 'transform', 'scale(1.4)');
      const innerRing = lockRing._sfInner || (lockRing._sfInner = lockRing.firstElementChild);
      if (innerRing) setLagTranslate(innerRing, 0, 0);
    }
    // Lock-acquired tone & snap-shut latch: fire on rising edge (not-locked → locked).
    if (isLocked && !_wasLocked) {
      ctx.bus.emit('audio:cue', { id: 'lock_acquired' });
      if (!getMotionReduced()) {
        // Restart the one-shot latch animations without a forced sync layout: remove the
        // classes now and re-add them on the next animation frame, the same pattern as
        // restartCreditsChipPulse / the doctrine tell pulse. A newer lock or any cleanup
        // path bumps _latchToken and cancels the stale scheduled re-add.
        const token = ++_latchToken;
        lockRing.classList.remove('sf-lockring--latch');
        if (lockDiamond) lockDiamond.classList.remove('sf-lockdiamond--locked');
        const nextFrame = typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame.bind(globalThis) : (fn) => setTimeout(fn, 0);
        nextFrame(() => {
          if (token !== _latchToken) return;
          lockRing.classList.add('sf-lockring--latch');
          if (lockDiamond) lockDiamond.classList.add('sf-lockdiamond--locked');
        });
        _latchApplied = true;
      } else if (_latchApplied) {
        _latchApplied = false;
        _latchToken += 1;
        lockRing.classList.remove('sf-lockring--latch');
        if (lockDiamond) lockDiamond.classList.remove('sf-lockdiamond--locked');
      }
    } else if (!isLocked && _latchApplied) {
      _latchApplied = false;
      _latchToken += 1;
      lockRing.classList.remove('sf-lockring--latch');
      if (lockDiamond) lockDiamond.classList.remove('sf-lockdiamond--locked');
    }
    _wasLocked = isLocked;

    // ---- Target lock diamond (world-space overlay on locked/selected target) ----
    // Packet 02: the bracket's subject is the SELECTION as target truth judges it — a recycled id,
    // a dead body or a hull the player's sensors cannot see gets no bracket (no wallhack, no
    // inheritance). A concealed/recycled hull retires at once instead of riding the mark grace.
    const truth = targetTruth;
    const tid = truth.selectedId;
    if (truth.selectedStatus === SELECTION_STATUS.CONCEALED || truth.selectedStatus === SELECTION_STATUS.RECYCLED) {
      lockDiamond._sfOkAt = 0;
    }
    const tgt = frameContact.selection;
    const tgtAnchor = selectionAnchor;
    // A known selected contact may outlive its rendered mesh. Only an offscreen cue can
    // fall back to its live position; never draw a bracket over an unpresented onscreen hull.
    const cueAnchor = tgtAnchor || (tgt && tgt.pos);
    // The locked sigil's mass tag, captured here (the projection scratch is reused below) and
    // painted after the GUNS tag so the two never seat on the same side of the hull.
    let lockMassTagText = '';
    let lockMassX = 0, lockMassY = 0, lockMassHullPx = 0;
    const lockedMass = (tgt && tgt.alive && state.player && state.player.targetId === tid
      && state.player.telekinesis?.phase !== 'aim'
      && !(state.player.tether?.active && state.player.tether.targetId === tid))
      ? lineRelationWord(tgt, lineBodyMassT(p)) : '';
    if (tgt && tgt.alive && cueAnchor && Number.isFinite(cueAnchor.x)
      && Number.isFinite(cueAnchor.z) && helpers.worldToScreen) {
      // The held target and its hull share, so play checks can prove shots land and kill.
      setAttr(root, 'data-target-id', String(tid));
      setAttr(root, 'data-target-hull', tgt.hullMax ? String(Math.round(100 * Math.max(0, Number(tgt.hull) || 0) / tgt.hullMax)) : '');
      const proj = projectTargetCenter(cueAnchor, tgt);
      // Use the camera's fit verdict for HUD insets. Until the target actually enters the
      // viewport, the pilot still needs the arrow even if the camera predicts a fit.
      const framingDiag = state.camera && typeof state.camera.zoomDiagnostics === 'function'
        ? state.camera.zoomDiagnostics() : null;
      const targetOffFrame = framingDiag && framingDiag.framing
        ? framingDiag.framing.targetOffFrame === true : undefined;
      const marker = resolveSelectedTargetMarker(p, tgt, proj, projections.width, projections.height, targetMarkerRecord, targetOffFrame);
      if (!marker || !marker.offscreen || guidance?.goal?.station === tgt || guidance?.berth?.station === tgt) {
        // Framed (or no edge placement): the world pointer (render/targetReticle.js) is the one
        // marker — the selection circle under the hull. The HUD only draws the off-frame arrow.
        setDisplay(targetEdge, false);
        setClass(lockDiamond, 'visible', false);
        // The framed target's screen point as a plain attribute (the selection circle is drawn in
        // the world, not the DOM), so play checks on the player build can aim at a held lock.
        setAttr(root, 'data-target-xy', proj.onScreen ? `${Math.round(proj.x)},${Math.round(proj.y)}` : '');
        if (lockedMass && proj.onScreen) {
          lockMassTagText = lockedMass;
          lockMassX = proj.x; lockMassY = proj.y;
          lockMassHullPx = Math.max(16, targetPixelRadius(cueAnchor, Number(tgt.radius) || 8, proj, tgt)) + 8;
        }
      } else {
        setClass(lockDiamond, 'visible', false);
        setAttr(root, 'data-target-xy', '');
        // Same presenter as the roster/panel: an unscanned wreck-like keeps its broadcast
        // callsign but never leaks its private name or scan label onto the edge ribbon.
        const fullName = String(targetDisplayName(tgt)).replace(/\s+/g, ' ').trim();
        const name = fullName.length > 26 ? `${fullName.slice(0, 25).trimEnd()}…` : fullName;
        // fh2-feel-swarm-curve-17: a selected champion's edge arrow carries its
        // trick beside its name, the same short words the hull plate wears.
        const championPlate = championNameplateFor(tgt);
        const prefix = `TARGET${marker.aft ? ' AFT' : ''} · `;
        // No units in a fight: the lock chevron drops its distance (the trick word stays).
        const suffixParts = [];
        if (championPlate) suffixParts.push(championPlate.trick);
        if (!fightGlassOn(state, root)) suffixParts.push(formatDistance(marker.distance));
        const suffix = suffixParts.length ? ` · ${suffixParts.join(' · ')}` : '';
        const text = prefix + name + suffix;
        setText(targetEdgeLabel, text);
        setAttr(targetEdge, 'aria-label', name === fullName ? text : prefix + fullName + suffix);
        setDataEdge(targetEdge, marker.edge);
        setArrowAngle(targetEdge, marker.angleRad);
        // The chevron wears the lock class (hostile red / object grey / friendly blue): the
        // selection's stamped targetKind first, then the contact classifier's relation.
        const lockClass = resolveTargetEdgeLockClass(
          state.player ? state.player.targetKind : null,
          classifyContact(state, tgt, targetEdgeClassify, { selectedId: tid }).relation);
        // A gate or rock the live stop no longer fits before reads red like a hostile.
        const overrun = overrunId != null && tid === overrunId;
        setClass(targetEdge, 'sf-target-edge--hostile', lockClass === 'hostile' || overrun);
        setClass(targetEdge, 'sf-target-edge--object', lockClass === 'object' && !overrun);
        setClass(targetEdge, 'sf-target-edge--friendly', lockClass === 'friendly');
        seatEdgeMarker(marker, text, true);
        setStyle(targetEdge, 'transform', `translate3d(${marker.x}px,${marker.y}px,0)`);
        setDisplay(targetEdge, true);
      }
    } else {
      setDisplay(targetEdge, false);
      setClass(lockDiamond, 'visible', markStillLive(lockDiamond));
      setAttr(root, 'data-target-xy', '');
      setAttr(root, 'data-target-id', '');
      setAttr(root, 'data-target-hull', '');
    }

    updateMassCouplingOverlays(p);

    // The hull the guns address (the effective target, or a selected hostile when assist is
    // off), not the selection when the line has claimed the guns. There is no DOM lead pip:
    // the world lead glyph (render/targetReticle.js) is the one lead mark.
    const leadId = truth.leadTargetId;
    const leadEnt = leadId == null ? null : (leadId === tid ? tgt : resolveWorldPresentationEntity(state, leadId));
    // Blocked at the point of intent: the straight shot to that hull, judged by the same
    // line-of-sight witness and shield-panel intercept the shot obeys (combat/contactClassifier.js).
    if (overlayTick) gunLineBlocked = !!(leadEnt && leadEnt.alive && gunLineDenial(state, p, leadEnt));
    if (!leadEnt) gunLineBlocked = false;
    const lineTagWords = 'GUNS';
    // A blocked shot speaks only while the trigger is held, beside the sight the pilot is looking at.
    const noShotAt = gunLineBlocked && state.input?.fire === true ? reticleScreenPoint() : null;
    if (noShotAt) {
      setHudScreenTransform(noShotTag, noShotAt.x + 26, noShotAt.y, { offset: 'translate(0,-50%)' });
      setClass(noShotTag, 'visible', true);
    } else {
      setClass(noShotTag, 'visible', false);
    }
    // The GUNS tag: shown only when the guns address a hull that is NOT the selection (the Rope
    // has claimed them), so the player is never left reading a confident mark on the wrong ship.
    // It sits under the hull, else over it, and never on an instrument: with neither side clear
    // it drops its words.
    let tagShown = false;
    let gunsTagSeat = null;
    const lineDivergent = truth.divergent && truth.reason === TARGET_REASON.LINE_TARGET;
    if (lineDivergent && helpers.worldToScreen) {
      const effId = truth.effectiveGunTargetId;
      const effEnt = effId === tid ? tgt : resolveWorldPresentationEntity(state, effId);
      const effAnchor = effEnt && effEnt.alive ? presentedEntityAnchor(effEnt) : null;
      if (effAnchor) {
        const effProj = projectTargetCenter(effAnchor, effEnt);
        if (effProj.onScreen) {
          const effX = effProj.x;
          const hullPx = Math.max(16, targetPixelRadius(effAnchor, Number(effEnt.radius) || 8, effProj, effEnt)) + 8;
          const tagW = WORLD_TAG_PAD_PX + lineTagWords.length * WORLD_TAG_CHAR_PX;
          const below = effProj.y + hullPx;
          const above = effProj.y - hullPx - WORLD_TAG_H_PX;
          // The hull's own centre inside an instrument (the player's schematic) drops the
          // words the same way a blocked seat does.
          const centreBlocked = worldTagCenterCovered(effX, effProj.y, worldTagAvoid.get());
          const effY = centreBlocked ? null
            : (worldTagClear(effX - tagW / 2, below, tagW, WORLD_TAG_H_PX) ? below
              : (worldTagClear(effX - tagW / 2, above, tagW, WORLD_TAG_H_PX) ? above : null));
          if (effY !== null) {
            stampMarkLive(lineTargetTag);
            setClass(lineTargetTag, 'visible', true);
            setHudScreenTransform(lineTargetTag, effX, effY, { offset: 'translate(-50%,0)' });
            gunsTagSeat = effY === below ? 'below' : 'above';
            tagShown = true;
          } else {
            lineTargetTag._sfOkAt = 0;
          }
        }
      }
    }
    if (!tagShown) setClass(lineTargetTag, 'visible', markStillLive(lineTargetTag));
    // The locked sigil's mass tag: under the locked hull, else over it, never on the GUNS
    // tag's side and never on an instrument. Weight informs; it never refuses (R12).
    let massTagShown = false;
    if (lockMassTagText) {
      const tagW = WORLD_TAG_PAD_PX + lockMassTagText.length * WORLD_TAG_CHAR_PX;
      const below = lockMassY + lockMassHullPx;
      const above = lockMassY - lockMassHullPx - WORLD_TAG_H_PX;
      const centreBlocked = worldTagCenterCovered(lockMassX, lockMassY, worldTagAvoid.get());
      const seat = centreBlocked ? null
        : (gunsTagSeat !== 'below' && worldTagClear(lockMassX - tagW / 2, below, tagW, WORLD_TAG_H_PX) ? 'below'
          : gunsTagSeat !== 'above' && worldTagClear(lockMassX - tagW / 2, above, tagW, WORLD_TAG_H_PX) ? 'above' : null);
      if (seat) {
        setText(lockMassText, lockMassTagText);
        stampMarkLive(lockMassTag);
        setClass(lockMassTag, 'visible', true);
        setHudScreenTransform(lockMassTag, lockMassX, seat === 'below' ? below : above, { offset: 'translate(-50%,0)' });
        massTagShown = true;
      } else {
        lockMassTag._sfOkAt = 0;
      }
    }
    if (!massTagShown) setClass(lockMassTag, 'visible', markStillLive(lockMassTag));
    // Project on every displayed frame. An urgent change bypasses the scheduled ranking pass.
    const reranked = threatHalo.update(p, state, helpers.worldToScreen, getFlightTextObstacles(),
      rankContacts, truth.selectedId, truth.effectiveGunTargetId, projections);
    if (rankContacts || reranked || contactMarkLifeLost()) solveContactMarks();
    rankContacts = false;
    if (overlayTick) updateSensePips(p);
    paintContactMarks(p, truth.selectedId, truth.effectiveGunTargetId);
  }

  // ---------------------------------------------------------------------------
  // 60Hz cheap path
  // ---------------------------------------------------------------------------
  let lowShieldActive = false, lowHullActive = false, lowFuelActive = false, fuelWarnArmed = false;
  let lowFuelText = '';
  let bingoFuelActive = false;
  let lastObjectiveMarkerText = '';
  let lastObjectiveSig = null;
  // Objective-arrow mode latch (on-screen diamond vs edge chevron): null until the first sample.
  let _objarrowOnscreen = null;
  let _objarrowModeStreak = 0;
  let _objarrowModeWanted = null;

  // alerts.js retires the lamps on both a death and a victory debrief. Drop
  // their hysteresis as well, even if the pilot left the entity table first.
  function resetSafetyAlerts() {
    lowHullActive = lowShieldActive = lowFuelActive = bingoFuelActive = fuelWarnArmed = false;
    lowFuelText = '';
    if (root) setClass(root, 'sf-hud--danger-quiet', false);
  }
  on('run:ended', resetSafetyAlerts);
  on('run:resultsReady', resetSafetyAlerts);

  function syncSafetyAlerts(p, hullFrac, shieldFrac, fuelFrac) {
    if (!alerts || !p) return;
    const run = state.run;
    if (run?.kind === 'survival' && (run.phase === 'ended' || run.phase === 'victory')) return;
    if (hullFrac == null) hullFrac = p.hullMax ? clamp01(p.hull / p.hullMax) : 0;
    if (shieldFrac == null) shieldFrac = p.shieldMax ? clamp01(p.shield / p.shieldMax) : 0;
    // Hysteresis: shield regen ≈ incoming DPS parks the fraction ON the 20% line and strobed the
    // pill at the top-center stack. Arm deeper than the retire boundary; same for hull.
    const lowShield = shieldFrac > 0 && shieldFrac < (lowShieldActive ? 0.24 : 0.16);
    if (lowShield && !lowShieldActive) alerts.raise({ key: 'low-shield', sev: 'warn', text: 'SHIELDS LOW', ttl: Infinity });
    if (!lowShield && lowShieldActive) alerts.clear('low-shield');
    lowShieldActive = lowShield;
    const lowHull = hullFrac > 0 && hullFrac < (lowHullActive ? 0.3 : 0.22);
    if (lowHull && !lowHullActive) alerts.raise({ key: 'low-hull', sev: 'danger', text: 'HULL CRITICAL', ttl: Infinity });
    if (!lowHull && lowHullActive) alerts.clear('low-hull');
    lowHullActive = lowHull;
    // RC-GLASS 474 — danger-quiet: while the hull is critical the tape and tracker dim so the
    // vital instruments breathe; the class releases on the same 30% retire boundary.
    if (root) setClass(root, 'sf-hud--danger-quiet', lowHull);
    // The glass preset survives reload through settings and re-reads each sync.
    const preset = state && state.settings ? String(state.settings.glassPreset || 'clean') : 'clean';
    if (root && root.dataset && root.dataset.glassPreset !== preset) root.dataset.glassPreset = preset;
    // A hidden-HUD tick calls this without a fuel sample. Leaving the lamp alone
    // keeps a menu from clearing FUEL LOW and speaking it again on the way back.
    if (fuelFrac == null) return;
    const fuel = fuelReserveWarning(
      { low: lowFuelActive },
      fuelFrac,
      fuelWarnArmed,
    );
    // SHIFT-15: name the nearest already-known refuel berth beside the warning; with
    // none known the bare words stand (empty-route fallback).
    const refuelName = fuel.low ? nearestKnownRefuelName(state, p && p.pos) : '';
    const fuelText = refuelName ? `FUEL LOW · ${refuelName}` : 'FUEL LOW';
    if (fuel.raise || (fuel.low && fuelText !== lowFuelText)) {
      alerts.raise({ key: 'low-fuel', sev: 'warn', text: fuelText, ttl: Infinity });
    }
    if (fuel.speak && ctx.bus && typeof ctx.bus.emit === 'function') {
      // Finite ttl takes the one-voice floor and the existing alert tone. The pill stays
      // until the tank climbs back out. Empty still owns OUT OF FUEL on its own event.
      ctx.bus.emit('alert', { key: 'fuel-low', sev: 'warn', text: fuelText, ttl: 3 });
    }
    if (fuel.clear) alerts.clear('low-fuel');
    lowFuelText = fuel.low ? fuelText : '';
    lowFuelActive = fuel.low;
    fuelWarnArmed = fuel.nextArmed;
    // RC-GLASS 474 — the bingo-fuel line speaks once, deeper than FUEL LOW.
    const bingoLine = bingoFuelLine(fuelFrac);
    if (bingoLine && !bingoFuelActive) alerts.raise({ key: 'bingo-fuel', sev: 'danger', text: bingoLine, ttl: Infinity });
    if (!bingoLine && bingoFuelActive) alerts.clear('bingo-fuel');
    bingoFuelActive = !!bingoLine;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[ch]);
  }

  function getIffData(e, playerTeam) {
    let iff = 'neutral';
    if (e.team === playerTeam || e.team === 0) {
      iff = e.id === state.playerId ? 'ally' : 'friendly';
    } else if (isHostileToPlayer(e, playerTeam, state)) {
      iff = 'hostile';
    }
    const isGhost = e.data && (e.data.isGhost || e.data.ghost || e.data.kind === 'unknown');
    const data = SEMANTIC_PALETTE[iff] || SEMANTIC_PALETTE.neutral;
    // Roster glyphs render through src/ui/glyphs.js (inline SVG), keyed to the same silhouettes as
    // SEMANTIC_PALETTE.shape; the dashed ghost_* variants mark unconfirmed contacts.
    const icon = isGhost ? `ghost_${iff}` : `iff_${iff}`;
    return {
      iff,
      color: `var(${data.cssVar})`,
      icon,
      isGhost
    };
  }

  // Contact-roster class glyphs — names in src/ui/glyphs.js, rendered as inline SVG. The old
  // ⚔ ⛏ ▲ ⚹ ⎔ ⌃ text stand-ins rendered at mixed weights and depended on emoji-presentation
  // workarounds; the SVG set reads as one coherent size/complexity ladder (scout..capital).
  function getClassGlyph(e) {
    if (!e) return 'unknown';
    if (e.type === 'station') return 'station';
    if (e.type === 'wreck') return 'wreck';
    if (e.type === 'asteroid') return 'asteroid';

    const def = e.data && e.data.defId ? SHIP_BY_ID.get(e.data.defId) : null;
    const family = (def && def.visuals && def.visuals.family) || '';
    const role = (e.role || (def && def.role) || '').toLowerCase();

    if (family === 'scout' || role.includes('scout') || role.includes('starter')) return 'scout';
    if (family === 'fighter' || role.includes('fighter')) return 'fighter';
    if (family === 'freighter' || role.includes('freighter') || role.includes('cargo')) return 'freighter';
    if (family === 'miner' || role.includes('miner')) return 'miner';
    if (family === 'frigate' || role.includes('frigate')) return 'frigate';
    if (family === 'capital' || role.includes('capital')) return 'capital';
    if (role.includes('gunship')) return 'gunship';

    const sClass = (e.shipClass || '').toLowerCase();
    if (sClass === 'fighter') return 'fighter';
    if (sClass === 'gunship') return 'gunship';
    if (sClass === 'frigate') return 'frigate';
    if (sClass === 'capital') return 'capital';

    return 'scout';
  }

  // Retained, keyed contact rows (PERF). The strip used to guard a full `innerHTML = ''` teardown
  // behind a signature string that embedded Math.round(dist) and Math.round(closingSpeed) per
  // contact. Those tick on nearly every 5 Hz sample while the player is flying, so the guard almost
  // never hit and the roster paid subtree teardown + HTML parse + listener rebinding + style
  // recalc five times a second, forever. Rows are now keyed by entity id, reused across samples,
  // and written field-by-field only where a value actually changed; a distance ticking 431 -> 430
  // costs exactly one textContent write.
  const overviewRows = new Map();      // entity id -> retained row record
  let overviewStamp = 0;               // marks the rows touched by the current reconcile pass
  let overviewFooter = null;           // retained overflow footer (detached when there is no overflow)
  let overviewFooterAttached = false;
  let overviewCountMode = false;       // JS-side latch for the sf-overview--count class
  const _overviewContacts = [];        // retained scratch: cleared per call, never reallocated
  const _overviewOrder = [];           // retained scratch: this sample's rows, in display order
  let _overviewIdScratch = new Set();  // retained scratch: swapped with _knownContactIds each call
  // Compact contacts roster (GDD 2.0 "Radar & Contacts"): only a lock mounts it (Wave G7), and an
  // empty sample hides it even then. While mounted, scan/threat reveals and the manual PIN
  // (state.settings.ui.overviewOpen, O key) expand it from the count line to full rows.
  const OVERVIEW_HOSTILE_REVEAL_R = 2600;   // a hostile inside this radius keeps the strip open
  const OVERVIEW_HOSTILE_DISARM_R = 2900;   // …and only an EMPTY band out here lets it stand down
  const OVERVIEW_SCAN_REVEAL_MS = 7000;     // how long a scan pulse holds the strip open
  const OVERVIEW_CONTACT_REVEAL_MS = 5000;  // how long a newly-arrived contact holds it open
  let _overviewRevealUntil = 0;
  // Threat-channel hysteresis: a hostile oscillating across the reveal radius used to flip five
  // coupled visuals (ring, arcs, lamp, data-threat, roster reveal) at the 5 Hz sample rate.
  let _threatNearLatch = false;
  let _threatNearLastAt = -1e9;
  let _overviewEmptyAllowedAt = 0;
  let _knownContactIds = new Set();
  function revealOverview(ms) {
    const until = performance.now() + ms;
    if (until > _overviewRevealUntil) _overviewRevealUntil = until;
  }
  // A scan holds the expanded roster once one is mounted.
  on('scan:completed', () => { revealOverview(OVERVIEW_SCAN_REVEAL_MS); updateOverview(); });
  on('scan:pulse', () => revealOverview(OVERVIEW_SCAN_REVEAL_MS));

  if (!state.settings) state.settings = {};
  if (!state.settings.ui) state.settings.ui = {};
  if (state.settings.ui.overviewOpen === undefined) {
    // Default to on-demand (unpinned): the strip speaks only when scanned or when a threat arrives.
    laneWriteSetting(state, 'settings.ui.overviewOpen', false);
  }

  on('ui:toggleOverview', () => {
    const pinned = !state.settings.ui.overviewOpen;
    // Settings live on the main HUD. Send the same change to the worker for saves.
    state.settings.ui.overviewOpen = pinned;
    laneWriteSetting(state, 'settings.ui.overviewOpen', pinned);
    if (pinned) revealOverview(OVERVIEW_SCAN_REVEAL_MS);
    updateOverview();
    ctx.bus.emit('toast', {
      text: pinned ? 'Contacts strip pinned' : 'Contacts strip on-demand',
      kind: 'info', ttl: 1.6,
    });
    ctx.bus.emit('audio:cue', { id: pinned ? 'ui_open' : 'ui_back' });
  });

  // One-word state → CSS class for the row's state chip + tier pips.
  const OVERVIEW_STATE_CLASS = {
    HOSTILE: 'hostile', PATROL: 'patrol', DERELICT: 'derelict', TRADER: 'trader',
    MINER: 'miner', WINGMAN: 'ally', ALLY: 'ally', NEUTRAL: 'neutral',
  };
  // Threat tier is DRAWN, never typeset: slanted segment bars, lit up to the tier — the
  // same gauge language as the vital meters. The ▰/▱ codepoints rendered as missing-glyph boxes
  // on platforms whose fallback fonts lack them (craft critic 2026-10-26), so the pips are
  // elements. Only LIT bars render: hollow unlit slots read as empty tofu squares after
  // ALLY/NEUTRAL (tier 0) and behind a HOSTILE tag alike, so tier 0 paints nothing at all.
  function paintTierSegments(el, tier) {
    const t = Number.isFinite(tier) ? Math.max(0, Math.min(3, tier)) : 0;
    if (el.childElementCount !== t) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < t; i++) {
        const seg = document.createElement('i');
        seg.classList.add('is-lit');
        frag.appendChild(seg);
      }
      el.replaceChildren(frag);
    }
    // The pips are decorative <i> elements; the word still needs to reach assistive tech, which
    // the ▰▱ text only ever read as noise. role=img makes the label announce.
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `Threat tier ${t}`);
  }


  const OVERVIEW_TIER_TITLE = 'Threat tier (mass + faction)';

  /**
   * Build one retained contact row. Structure is created with createElement/textContent rather than
   * an innerHTML template so that later updates can address individual spans; textContent supersedes
   * the old escapeHtml(...) interpolation (it is not markup, so nothing is escaped twice).
   * Every static class/style/attribute is written exactly once, here.
   */
  function createOverviewRow(entity) {
    // dp-contact: the roster row is a printed line on the plate whose IFF mark is a lamp bead.
    // The bead is a lens set into the row (deckplate); hover wakes it, a hostile tier drives it red.
    const el = document.createElement('div');
    el.className = 'sf-overview-row dp-contact';

    const left = document.createElement('div');
    left.className = 'sf-overview-row__left';
    const lampEl = document.createElement('span');
    lampEl.className = 'dp-contact__lamp';
    lampEl.setAttribute('aria-hidden', 'true');
    const iffIcon = document.createElement('span');
    iffIcon.style.setProperty('font-weight', 'bold');
    const glyphEl = document.createElement('span');
    glyphEl.style.setProperty('color', 'var(--ink-dim)');
    glyphEl.style.setProperty('font-size', '10px');
    const nameEl = document.createElement('span');
    nameEl.className = 'sf-overview-row__name';
    // The text lives one level inside __name so the element's overflow-hidden box is an ancestor
    // of the run: the visual ellipsis and every measure of the run's extent then agree — a
    // clipped name can never read as painted under the state word beside it.
    const nameTextEl = document.createElement('span');
    nameEl.appendChild(nameTextEl);
    const stateEl = document.createElement('span');
    left.append(lampEl, iffIcon, glyphEl, nameEl);

    const right = document.createElement('div');
    right.className = 'sf-overview-row__right';
    const tierEl = document.createElement('span');
    tierEl.setAttribute('title', OVERVIEW_TIER_TITLE);
    const distEl = document.createElement('span');
    const speedEl = document.createElement('span');
    speedEl.style.setProperty('width', '24px');
    speedEl.style.setProperty('text-align', 'right');
    // The state word belongs to the datum cluster, not the name lane: inside __left it stole the
    // name's only flexible width and pushed callsigns to three wrapped lines at 1080p
    // ("FIELD / COIL / CRADLE"). Beside the tier segments it keeps its fixed gap AND the name
    // gets the whole lane back (craft critic r2).
    right.append(stateEl, tierEl, distEl, speedEl);

    el.append(left, right);

    const rec = {
      id: entity.id,
      el, lampEl, iffIcon, glyphEl, nameEl, nameTextEl, stateEl, tierEl, distEl, speedEl,
      detailEl: null,
      attached: false,
      stamp: 0,
      // Last value written to each field. A write happens only when one of these changes.
      name: '', iffColor: '', icon: '', glyph: '', stateWord: '', stateCls: '',
      tier: -1, dist: null, distText: null, pipKey: null, speed: '', detail: '', selected: false, unscanned: false,
      objectiveGeneration: null,
    };

    // Bound ONCE for the life of the row. Re-binding a fresh closure per sample was part of the
    // teardown cost this rewrite removes; the record carries the live name so the toast stays current.
    // The tab-focusable dock must not take the keyboard when its pointer-only row is picked.
    el.addEventListener('mousedown', (event) => {
      if (event.button === 0) event.preventDefault();
    });
    el.addEventListener('click', (event) => {
      const contact = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(rec.id)
        : null;
      if (rec.objectiveGeneration != null && contact?.occupantGeneration !== rec.objectiveGeneration) return;
      if (!presentationAllowsTargetLock(contact, state)) return;
      if (event.detail > 0 && document.activeElement === rightDock) rightDock.blur();
      if (!state.player) state.player = {};
      laneInputWrite(state, 'player.targetId', rec.id);
      laneInputWrite(state, 'input.targetAssistDisabled', false);
      ctx.bus.emit('toast', { text: `Selected target: ${rec.name}`, kind: 'info', ttl: 2 });
      updateOverview();
    });

    return rec;
  }

  /** Write only the fields of a retained row whose value actually changed this sample. */
  function syncOverviewRow(rec, c, playerTeam, player, targetId) {
    const fight = fightGlassOn(state, root);
    const e = c.e;
    rec.objectiveGeneration = c.cinderObjective ? e.occupantGeneration : null;
    const iff = getIffData(e, playerTeam);
    const glyph = getClassGlyph(e);
    const siteDetail = authoredSiteRosterDetail(state, e, player, c.dist);
    const sword = siteDetail != null ? '' : c.ally ? 'ALLY' : contactStateWord(e, playerTeam, state);
    const stateCls = OVERVIEW_STATE_CLASS[sword] || 'neutral';
    const scannedWreck = c.isWreck && wreckScanned(e);
    const name = targetDisplayName(e, { concealWreck: c.isWreck && !scannedWreck });

    // Derelict manifest line: unscanned shows only a ghost outline; a scan resolves the manifest
    // + weak-point callout (GDD 2.0 §7.4).
    let detail = '';
    if (siteDetail != null) {
      detail = siteDetail;
    } else if (c.isWreck) {
      // data.weakPoint is a string label on wrecks (scanner.js weakPointFor) but the object
      // form ({label, arc…}) reaches wreck-likes via enemy defs — print the label, never the
      // object ("WEAK [object Object]" read as a broken screen).
      const weakWord = typeof e.data.weakPoint === 'string'
        ? e.data.weakPoint
        : (e.data.weakPoint && e.data.weakPoint.label) || '—';
      detail = scannedWreck ? `${manifestSummary(e)} · WEAK ${weakWord}` : '??? UNSCANNED';
    } else {
      // RC-NPC-READ 477: a working hull's job phase rides the detail line — HAULER · LOADING.
      const work = livingWorkStatusText(e, { depth: 'lock', state });
      if (work) detail = work;
    }

    const rvx = ((e.vel && e.vel.x) || 0) - ((player.vel && player.vel.x) || 0);
    const rvz = ((e.vel && e.vel.z) || 0) - ((player.vel && player.vel.z) || 0);
    const closingSpeed = -((rvx * c.dx + rvz * c.dz) / (c.dist || 1));
    // the bare numeral: a lone arrow glyph before it read as noise, not as a direction
    const speedIcon = '';
    const rawSpeedText = Math.abs(closingSpeed) >= 0.5 ? `${speedIcon}${Math.round(Math.abs(closingSpeed))}` : '';
    // INF-019: the per-sample marker holds a beat once accepted — no threshold flicker,
    // no digit churn, and still exactly one textContent write per accepted change.
    const speedMark = steadyClosingMarker(rec.speedMark, rawSpeedText, performance.now());
    rec.speedMark = speedMark;
    const speedText = speedMark.text;
    const dist = Math.round(c.dist);
    const unscanned = siteDetail == null && c.isWreck && !scannedWreck;
    const selected = e.id === targetId;

    if (rec.unscanned !== unscanned) { setClass(rec.el, 'unscanned', unscanned); rec.unscanned = unscanned; }
    if (rec.selected !== selected) { setClass(rec.el, 'selected', selected); rec.selected = selected; }
    if (rec.iffColor !== iff.color) {
      rec.el.style.setProperty('--iff-color', iff.color);
      rec.iffIcon.style.setProperty('color', iff.color);
      rec.lampEl.style.setProperty('color', iff.color);
      rec.lampEl.style.setProperty('background', iff.color);
      rec.iffColor = iff.color;
    }
    if (rec.icon !== iff.icon) { rec.iffIcon.innerHTML = glyphSvg(iff.icon, 11); rec.icon = iff.icon; }
    if (rec.glyph !== glyph) { rec.glyphEl.innerHTML = glyphSvg(glyph, 13); rec.glyph = glyph; }
    if (rec.name !== name) {
      // Plain name text only: the old U+2060 word-joiner after each hyphen is outside every
      // bundled HUD font subset (styles/fonts/*.woff2), so it could paint as a missing-glyph
      // box on platforms without a fallback that carries it. Hyphenated callsigns wrap after
      // the hyphen instead; rec.name keeps the raw string for the selection toast.
      rec.nameTextEl.textContent = name;
      rec.name = name;
    }
    // A contact whose only name IS its state ("Derelict" + "DERELICT") reads as a stutter;
    // keep the state class for colour, drop the duplicated word.
    const shownSword = sword && sword.toLowerCase() === String(name).toLowerCase() ? '' : sword;
    if (rec.stateWord !== shownSword) { rec.stateEl.textContent = shownSword; rec.stateWord = shownSword; }
    if (rec.stateCls !== stateCls) {
      // Rewrite the whole className: add-only would leave a stale sf-cs--<old> beside the new one.
      rec.stateEl.className = `sf-overview-row__state sf-cs--${stateCls}`;
      rec.tierEl.className = `sf-overview-row__tier sf-cs--${stateCls}`;
      rec.stateCls = stateCls;
    }
    if (rec.tier !== c.threatTier) { paintTierSegments(rec.tierEl, c.threatTier); rec.tier = c.threatTier; }
    if (fight) {
      // No units in a fight: range is pips, and no closing-speed number. Three filled pips
      // mean the guns reach it, two mean it is inside twice the Rope, one means far; the
      // pips turn red on a fast close. distText stays null so the calm path below rewrites
      // the text the moment the fight ends.
      const count = rangePipCount(c.dist, gunRangeWu(player), ropeReachWu(player, state));
      const fast = closingSpeed > RANGE_PIP_CLOSING_FAST;
      const pipKey = `${count}|${fast}`;
      if (rec.pipKey !== pipKey) {
        rec.distEl.textContent = '';
        rec.distEl.style.setProperty('color', fast ? 'var(--dp-danger, #ff5038)' : '');
        for (let i = 0; i < 3; i++) {
          const pip = document.createElement('span');
          pip.style.setProperty('display', 'inline-block');
          pip.style.setProperty('width', '6px');
          pip.style.setProperty('height', '6px');
          pip.style.setProperty('border', '1px solid currentColor');
          pip.style.setProperty('border-radius', '50%');
          pip.style.setProperty('margin-left', '2px');
          if (i < count) pip.style.setProperty('background', 'currentColor');
          rec.distEl.appendChild(pip);
        }
        setTitle(rec.distEl, '');
        setAttr(rec.distEl, 'aria-label', count === 3 ? 'In gun range' : count === 2 ? 'In Rope reach' : 'Far');
        rec.pipKey = pipKey;
      }
      rec.distText = null;
    } else {
      // Leaving a fight: drop the pips' inline danger colour so the calm distance
      // text inherits the row colour again instead of staying red.
      if (rec.pipKey !== null) {
        rec.pipKey = null;
        rec.distEl.style.setProperty('color', '');
      }
      // SHIFT-58: a contact docked at the player's own berth is not "0 m away" — drop the
      // distance suffix (and its spoken form) until it undocks. Keyed on the displayed
      // text so docking/undocking rewrites the row even at an unchanged range.
      const distText = contactDockedAtPlayerBerth(state, e, player) ? '' : formatDistance(dist);
      if (rec.distText !== distText) {
        rec.distEl.textContent = distText;
        if (distText) applyDistanceSpeech(rec.distEl, distText);
        else { setTitle(rec.distEl, ''); clearAttr(rec.distEl, 'aria-label'); }
        rec.distText = distText;
      }
    }
    rec.dist = dist;
    const shownSpeedText = fight ? '' : speedText;
    if (rec.speed !== shownSpeedText) { rec.speedEl.textContent = shownSpeedText; rec.speed = shownSpeedText; }
    if (rec.detail !== detail) {
      if (detail) {
        if (!rec.detailEl) {
          rec.detailEl = document.createElement('div');
          rec.detailEl.className = 'sf-overview-row__detail';
          rec.el.appendChild(rec.detailEl);   // always after __left/__right, as in the old template
        }
        rec.detailEl.textContent = detail;
      } else if (rec.detailEl) {
        rec.el.removeChild(rec.detailEl);
        rec.detailEl = null;
      }
      rec.detail = detail;
    }
  }

  function updateOverview() {
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const locked = !!(state.player && state.player.targetId != null);
    const swarmRound = hudLeanView.swarmGlass;
    if (!player || !player.pos) {
      mountContactRoster(rightDock, elOverview, minimap.el, false);
      return;
    }
    const playerTeam = player.team;

    // Retained scratch list: cleared and refilled, never reallocated (this runs at 5 Hz forever).
    const contacts = _overviewContacts;
    contacts.length = 0;
    const trackedId = state.ui?.trackedMissionId;
    const cinder = !swarmRound && trackedId != null && state.missions?.active?.find(m =>
      m.id === trackedId && m.storyTag === CINDER_TAG && m.destSectorId === state.world?.currentSectorId);
    const consider = (e, precalc = null) => {
      if (!e || !e.alive || e === player) return;
      // A live Swarm round lists the fight, not the campaign's set dressing: an Adventure world
      // work site (relay cradle, cargo brace…) beside the arena is not a thing to shoot, line or
      // work from here, and its roster row leaked "FIELD COIL CRADLE — Select CARGO BRACE first"
      // over a Swarm round (SWARM-LEAK-01).
      if (swarmRound && isWorldSiteWorkTargetEntity(e)) return;
      const isShip = verbAcceptsType('target', e.type); // PQ-015: shared ship|drone membership
      const isWreck = isWreckLike(e);
      if (!isShip && !isWreck) return;
      if (!e.pos) return;

      const dx = precalc ? precalc.dx : e.pos.x - player.pos.x;
      const dz = precalc ? precalc.dz : e.pos.z - player.pos.z;
      const dist = precalc ? Math.sqrt(precalc.distSq) : Math.hypot(dx, dz);
      // Retention band: a listed contact stays listed to 5500 so a ship riding the 5200 line
      // does not pop its roster row (and shift the target panel) every 5 Hz sample.
      if (dist > 5200 && !(dist <= 5500 && _knownContactIds.has(e.id))) return;

      const hostile = precalc ? precalc.hostile : isHostileToPlayer(e, playerTeam, state);
      const ally = !hostile && !isWreck && playerTeam !== 0 && e.team === playerTeam;
      contacts.push({
        e, dist, dx, dz, isWreck, hostile, ally,
        cinderObjective: cinder ? isCinderObjectiveContact(cinder, e) : false,
        threatTier: contactThreatTier(e, hostile),
      });
    };
    // Ship-like contacts ride the shared per-tick census (src/ui/contactCensus.js) so hostility
    // and distance are not re-derived here on top of the halo and contact-mark passes. Its rows
    // are the same domain both paths walked (the shipLike bucket, or entityList without an
    // index); wrecks and dressing rows keep their own buckets.
    const index = state.entityIndex;
    const indexed = !!(entityIndexReady(state)
      && Array.isArray(index.shipLike) && Array.isArray(index.wrecks));
    for (const row of contactCensus(state, player).rows) consider(row.e, row);
    if (indexed) {
      for (const e of indexedTypeScan(state, 'wrecks')) consider(e);
      const dressing = state.world && state.world.dressing;
      const dressingRows = dressing && Array.isArray(dressing.rows) ? dressing.rows : null;
      if (dressingRows) {
        for (let i = 0; i < dressingRows.length; i++) {
          const e = dressingRows[i];
          if (e && e.type === 'fx' && isWreckLike(e)) consider(e);
        }
      }
    }

    // On-demand reveal bookkeeping: a fresh hostile/derelict arriving, or a hostile closing inside
    // the reveal radius, surfaces the strip for a beat even when it isn't pinned (one-voice rule).
    const nowMs = performance.now();
    // Double-buffered id sets. _knownContactIds must stay the PREVIOUS sample's set while the
    // current one is filled, so the two are swapped rather than aliased or reallocated.
    const curIds = _overviewIdScratch;
    curIds.clear();
    let nearbyHostile = false;
    let hostileContacts = 0;
    for (const c of contacts) {
      curIds.add(c.e.id);
      if (c.hostile) hostileContacts += 1;
      if (c.hostile && c.dist < OVERVIEW_HOSTILE_REVEAL_R) nearbyHostile = true;
      if (!_knownContactIds.has(c.e.id) && (c.hostile || c.isWreck)) revealOverview(OVERVIEW_CONTACT_REVEAL_MS);
    }
    // The threat channel (FRONTEND_PROGRAM §2, option B): red is reserved for threat, so the HUD
    // publishes one state the threat lamp and the red-only marks read — clear / contact / near.
    // Latched with hysteresis (see the constants above): arm inside 2600, stand down only after a
    // full second with nobody inside 2900 — a chasing hostile oscillating across the radius must
    // not pulse the ring, arcs and lamp at sample rate.
    if (nearbyHostile) {
      _threatNearLatch = true;
      _threatNearLastAt = nowMs;
    } else {
      let stillNear = false;
      for (const c of contacts) {
        if (c.hostile && c.dist < OVERVIEW_HOSTILE_DISARM_R) { stillNear = true; break; }
      }
      if (stillNear) _threatNearLastAt = nowMs;
      if (!stillNear && nowMs - _threatNearLastAt > 1000) _threatNearLatch = false;
    }
    nearbyHostile = _threatNearLatch;
    const threatState = nearbyHostile ? 'near' : (hostileContacts ? 'contact' : 'clear');
    threatRing.threat = threatState;
    setAttr(root, 'data-threat', threatState);
    // Threat bearings: a red arc on the ring around the ship points at each near hostile. The chase
    // view has a fixed orientation (tacticalMapGrammar projectRadarPoint: a world offset dx,dz
    // lies on screen toward -dx,-dz), so bearing needs no per-contact screen projection.
    threatRing.count = 0;
    if (nearbyHostile && player.pos) {
      for (const c of contacts) {
        if (threatRing.count >= threatRing.arcs.length) break;
        if (!c.hostile || !(c.dist < OVERVIEW_HOSTILE_REVEAL_R) || !c.e || !c.e.pos) continue;
        const arc = threatRing.arcs[threatRing.count++];
        const bearing = Math.atan2(-(c.e.pos.z - player.pos.z), -(c.e.pos.x - player.pos.x));
        if (arc.bearing === bearing) continue;
        arc.bearing = bearing;
        arc.start = threatArcEndpoint(bearing - .28);
        arc.end = threatArcEndpoint(bearing + .28);
      }
    }
    _overviewIdScratch = _knownContactIds;
    _knownContactIds = curIds;

    // The target panel already identifies the selection and the ship under fire.
    if (targetPanel.el.style.display !== 'none') {
      for (let i = contacts.length - 1; i >= 0; i--) {
        const id = contacts[i].e.id;
        if (id === frameContact.subjectId || id === frameContact.engaged?.id) contacts.splice(i, 1);
      }
    }
    const pinned = state.settings?.ui?.overviewOpen === true;
    const fight = root.getAttribute('data-hud-attention') === 'fight';
    const visible = contactRosterVisible({
      locked, pinned, eligibleContactCount: contacts.length, fight,
      opening: openingQuiet(state),
    });
    if (!mountContactRoster(rightDock, elOverview, minimap.el, visible)) return;
    // A lock mounts the list (G7), but a lock on something the roster cannot list — a target that
    // died, drifted past 5200 WU, or is not a ship/derelict — leaves nothing to show. The inline
    // display below would beat the stylesheet's `:empty { display:none }`, so an empty list would
    // sit on the deck as a bare glass bar. Hide it here instead; rows stay retained while hidden
    // and the next non-empty sample reconciles them back to the truth.
    if (!contacts.length) {
      // The strip sits in a bottom-anchored column: an empty sample between two non-empty ones
      // yanked the target panel. Retire only after the roster has been empty for a beat; during
      // the hold the retained rows simply keep their last written state.
      if (nowMs > _overviewEmptyAllowedAt) {
        setDisplay(elOverview, false);
        return;
      }
      return;
    }
    _overviewEmptyAllowedAt = nowMs + 1500;

    const targetId = state.player.targetId;
    const expanded = contactRosterExpanded({
      pinned,
      nearbyHostile,
      revealActive: nowMs < _overviewRevealUntil,
      selected: targetId != null,
    });
    if (!expanded) {
      setDisplay(elOverview, true, 'flex');
      if (!overviewCountMode) {
        overviewCountMode = true;
        elOverview.classList.add('sf-overview--count');
      }
      const countText = formatRosterCount(contacts);
      if (!overviewFooter) {
        overviewFooter = document.createElement('div');
        overviewFooter.className = 'sf-overview-footer';
      }
      setText(overviewFooter, countText);
      setAttr(overviewFooter, 'data-hostile', hostileContacts ? 'true' : 'false');
      if (!overviewFooter.parentNode) elOverview.appendChild(overviewFooter);
      overviewFooterAttached = true;
      for (const rec of overviewRows.values()) {
        if (rec.attached && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        rec.attached = false;
      }
      return;
    }
    if (overviewCountMode) {
      overviewCountMode = false;
      elOverview.classList.remove('sf-overview--count');
    }
    contacts.sort((a, b) => {
      const bandDelta = contactDisplayBand(a, targetId) - contactDisplayBand(b, targetId);
      if (bandDelta) return bandDelta;
      if (a.hostile && b.hostile && a.threatTier !== b.threatTier) return b.threatTier - a.threatTier;
      return a.dist - b.dist;
    });

    const displayLimit = contactDisplayLimit(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 720,
    );
    setDisplay(elOverview, true, 'flex');

    const visibleCount = Math.min(displayLimit, contacts.length);

    // --- keyed reconcile -------------------------------------------------------------------
    // Pass 1: stamp the rows that survive into this sample, so stale rows can be dropped BEFORE
    // any reordering (index comparisons below must see only live rows).
    overviewStamp++;
    let retained = 0;
    for (let i = 0; i < visibleCount; i++) {
      const rec = overviewRows.get(contacts[i].e.id);
      if (rec) { rec.stamp = overviewStamp; retained++; }
    }
    if (overviewRows.size > retained) {
      for (const rec of overviewRows.values()) {
        if (rec.stamp === overviewStamp) continue;
        if (rec.attached) { elOverview.removeChild(rec.el); rec.attached = false; }
        overviewRows.delete(rec.id);
      }
    }

    // Pass 2: create only what is new and write only what changed.
    const order = _overviewOrder;
    order.length = 0;
    for (let i = 0; i < visibleCount; i++) {
      const c = contacts[i];
      let rec = overviewRows.get(c.e.id);
      if (!rec) {
        rec = createOverviewRow(c.e);
        rec.stamp = overviewStamp;
        overviewRows.set(rec.id, rec);
      }
      syncOverviewRow(rec, c, playerTeam, player, targetId);
      order.push(rec);
    }

    // Pass 3: ordering. Check first (a pure read) so the steady state performs zero DOM moves;
    // a genuine reorder or insert re-appends the whole run, and appendChild MOVES a live node
    // rather than recreating it.
    let inOrder = true;
    for (let i = 0; i < visibleCount; i++) {
      if (elOverview.children[i] !== order[i].el) { inOrder = false; break; }
    }
    if (!inOrder) {
      for (let i = 0; i < visibleCount; i++) {
        elOverview.appendChild(order[i].el);
        order[i].attached = true;
      }
    }

    const overflow = contactOverflowSummary(contacts, visibleCount);
    if (overflow) {
      if (!overviewFooter) {
        overviewFooter = document.createElement('div');
        overviewFooter.className = 'sf-overview-footer';
      }
      setText(overviewFooter, overflow);
      // The footer always trails the rows, so a row move can never land behind it.
      if (!overviewFooterAttached || elOverview.children[visibleCount] !== overviewFooter) {
        elOverview.appendChild(overviewFooter);
        overviewFooterAttached = true;
      }
    } else if (overviewFooterAttached) {
      elOverview.removeChild(overviewFooter);
      overviewFooterAttached = false;
    }
  }

  function updateTargetBars() {
    // Only a sensor-visible selection with a presented hull owns bars. Losing the selection
    // clears them immediately. A brief frustum crossing keeps the last good screen position.
    const tgt = frameContact.selection;
    if (!tgt?.alive || !selectionAnchor || !state.entities.get(state.playerId) || !helpers.worldToScreen) {
      targetBars.visible = false;
      return;
    }
    const center = projectTargetCenter(selectionAnchor, tgt);
    if (!center.onScreen) {
      if (!markStillLive(targetBars)) targetBars.visible = false;
      return;
    }
    const rHull = Math.round(targetPixelRadius(selectionAnchor, tgt.radius + 6, center, tgt));
    if (rHull <= 0) {
      if (!markStillLive(targetBars)) targetBars.visible = false;
      return;
    }

    stampMarkLive(targetBars);
    targetBars.visible = true;
    targetBars.x = Math.round(center.x * 10) / 10 + Math.round(opticalGLag.x * .85 * 100) / 100;
    targetBars.y = Math.round((center.y + rHull + 12) * 10) / 10 + Math.round(opticalGLag.y * .85 * 100) / 100;

    const shieldFrac = tgt.shieldMax ? Math.max(0, Math.min(1, tgt.shield / tgt.shieldMax)) : 0;
    const armorFrac = tgt.armorMax ? Math.max(0, Math.min(1, tgt.armorHp / tgt.armorMax)) : 0;
    const hullFrac = tgt.hullMax ? Math.max(0, Math.min(1, tgt.hull / tgt.hullMax)) : 0;

    const barW = Math.max(24, Math.min(84, Math.round(rHull * 1.45)));
    // Retain the same sub-visible fill steps while allowing position to move independently.
    const signature = Math.round(shieldFrac * 640)
      + Math.round(armorFrac * 640) * 1024
      + Math.round(hullFrac * 640) * 1048576
      + barW * 1073741824;
    if (signature === targetBars.signature) return;
    targetBars.signature = signature;
    targetBars.width = barW;
    targetBars.shield = shieldFrac > .001 ? barW * shieldFrac : 0;
    targetBars.armor = armorFrac > .001 ? barW * armorFrac : 0;
    targetBars.hull = hullFrac > .001 ? barW * hullFrac : 0;
  }

  function paintTargetPanel(tgtId, target, targetSurrendered, slow) {
    const player = framePlayer;
    const combatRelevant = target && (target.type === 'ship' || target.type === 'drone')
      && isHostileToPlayer(target, player ? player.team : 0, state);
    const miningRelevant = target && target.type === 'asteroid';
    const stationRelevant = target && target.type === 'station';
    const objectSelected = !!(state.ui && state.ui.objectSelection
      && state.ui.objectSelection.targetId === tgtId);
    const routeOwnsAttention = !!(state.nav && state.nav.waypoint);
    let weakPoint = null;
    if (tgtId != null && revealedWeakPoints.size) {
      const wp = revealedWeakPoints.get(tgtId);
      if (wp && (!wp.until || (state.simTime || 0) < wp.until)) weakPoint = wp;
      else if (wp) revealedWeakPoints.delete(tgtId);
    }
    targetPanelUpdateOptions.suppressed = !!(routeOwnsAttention && target && !combatRelevant && !miningRelevant && !stationRelevant
      && !targetSurrendered && !objectSelected && target.data?.worldSiteTargetable !== true);
    targetPanelUpdateOptions.slow = slow;
    targetPanelUpdateOptions.weakPoint = weakPoint;
    targetPanelUpdateOptions.contact = frameContact;
    targetPanel.update(targetPanelUpdateOptions);
  }

  // The HUD's budgeted jobs (src/core/pacedSlice.js): each has a wanted rate, the group
  // shares the frame budget, the most overdue runs first and a starving job still runs. frame() runs
  // them once, after everything that must track the picture frame for frame.
  //
  // HUD-RATE-1: the wanted rates are read from src/ui/hudRates.js, the one table that says how
  // often each part of the HUD may repaint. A scheduler job is only the carrier (it adds the time
  // budget and starvation protection); the rate itself is written down in exactly one place.
  const frameTasks = createFrameTaskScheduler({ name: 'hud' });
  let flightVisible = false;
  const hudTasks = {
    register(name, paint, spec) {
      return frameTasks.register(name, (elapsed) => {
        if (flightVisible) paint(elapsed);
      }, spec);
    },
  };
  let targetPanelSlowDue = true;
  let targetPanelRuns = 0;
  let lastBudgetedTargetId;
  const minimapTask = hudTasks.register('scope', () => { minimap.draw(); }, { hz: HUD_RATES.scope, priority: 2 });
  // Lean: a new selection or surrender still forces the paint (targetPanelSlowDue); otherwise
  // the card repaints when the target's id, condition, range or bearing moved (2 Hz floor).
  // While the subject carries timed statuses (their countdowns tick on the card) the family is
  // live and keeps the card's own cadence. A run caused by a change (or the safety refresh) paints
  // every reading, range included: under lean the next run may be far away.
  let leanCardSlow = false;
  function targetCardLeanDue() {
    if (!targetPanelSlowDue) {
      if (hudLeanView.swarmGlass && targetPanel.el.style.display === 'none') return false;
      if (!frameContact.subject && !targetPanel.holdingLoss && targetPanel.el.style.display === 'none') return false;
      const live = hudLeanView.targetStatusLive === true || targetPanel.holdingLoss;
      const moved = hudLean.changed(HUD_FAMILY.TARGET_CARD);
      if (!leanFamilyDue(HUD_FAMILY.TARGET_CARD, live)) return false;
      leanCardSlow = moved || !live;
      return true;
    }
    hudLean.ran(HUD_FAMILY.TARGET_CARD);
    leanCardSlow = true;
    return true;
  }
  const targetPanelTask = hudTasks.register('target-card', () => {
    if (!targetCardLeanDue()) return;
    const tgtId = targetTruth.selectedId;
    const target = frameContact.selection;
    // The card's own slow readings keep their old 5 Hz: every other 10 Hz run.
    const slow = targetPanelSlowDue || leanCardSlow || (++targetPanelRuns % 2 === 0);
    targetPanelSlowDue = false;
    paintTargetPanel(tgtId, target, hudLeanView.targetSurrendered, slow);
  }, { hz: HUD_RATES.targetCard, priority: 3 });
  const overviewTask = hudTasks.register('contact-roster', () => { updateOverview(); }, { hz: HUD_RATES.contactRoster, priority: 1 });
  // The two remaining DOM families (the `slow` and `overlayTick` gates below) answer to metronome
  // jobs in the shared frame scheduler: a scheduled job can never run more often than its wanted
  // hz, so at low frame rates both families stay bounded instead of collapsing into every-frame DOM
  // work. Both flags start armed so the very first frame paints a complete HUD immediately.
  let slowPassArmed = true;
  let overlayPassArmed = true;
  let overlayPassElapsed = 0;
  const slowPassTask = hudTasks.register('hud-slow-pass', () => { slowPassArmed = true; }, { hz: HUD_RATES.readouts });
  const overlayPassTask = hudTasks.register('hud-overlay-pass', () => { overlayPassArmed = true; }, { hz: HUD_RATES.overlayGeometry });
  // HUD-FRAME-BREADTH: the slow numeric
  // block splits into three small jobs — readouts, mission tracker, context row — so each pays
  // only its own cost inside the shared frame-task budget. Contact marks solve at their own rate
  // while their transforms keep being written every frame.
  const readoutsTask = hudTasks.register('hud-readouts', () => {
    runSlowReadouts();
  }, { hz: HUD_RATES.readouts });
  const missionTrackerTask = hudTasks.register('mission-tracker', () => {
    runMissionTrackerTick();
  }, { hz: HUD_RATES.missionTracker });
  const contextRowTask = hudTasks.register('context-row', () => {
    runContextRowTick();
  }, { hz: HUD_RATES.contextRow });
  let rankContacts = true;
  hudTasks.register('contact-marks', () => {
    rankContacts = true;
  }, { hz: HUD_RATES.contactMarks });

  // The bodies below are the exact statements the `slow` gate used to run inline; the jobs
  // call them so the same writes land on the scheduler's cadence inside its budget.

  function runSlowReadouts() {
    updateFlightCargoBarFamily();
    forkInstrument.update(state);
    ionStormHud.update();
    const p = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    // Lean: the power rail's ordnance read (bindings, rail model, presentation) runs while a
    // socket is live (cooldown, held, firing, running) or when its inputs moved; a settled rail
    // keeps the 2 Hz safety refresh. The per-frame cluster pass (speed, drift, flashes) is untouched.
    if (orreryCluster && typeof orreryCluster.updateSlow === 'function'
      && leanFamilyDue(HUD_FAMILY.POWER_RAIL,
        leanFamilyDue(HUD_FAMILY.ORRERY_LABELS) || flightClusterLive(orreryClusterEl))) {
      orreryCluster.updateSlow(state, p);
    }
    overrunId = p ? overrunHazardId(state, p) : null;
    overrunPos = overrunId != null ? (state.entities.get(overrunId)?.pos || null) : null;
    if (!p) return;
    runSlowTetherBlock(p);
  }

  // The family gate: true when the family's inputs moved, its own animation is live, or its safety refresh came.
  function leanFamilyDue(family, live = false) {
    if (!hudLean.due(family, live)) return false;
    hudLean.ran(family);
    return true;
  }

  function runSlowTetherBlock(p) {
    if (++adoptCommsTicks % 10 === 1) adoptCommsChrome();
    const now = Number(state.simTime);
    hudLean.put(HUD_SLOT.hullHitRecent, Number.isFinite(now) && Number.isFinite(lastPlayerHullHitAt)
      && now >= lastPlayerHullHitAt && now - lastPlayerHullHitAt <= HUD_ATTENTION_HULL_HIT_WINDOW_S ? 1 : 0);
    // The attention word is resolved on every readouts tick (as the legacy paint does) so a
    // hostile closing to weapons range flips the HUD into its fight state on time.
    const hudAttention = resolveHudAttention(state, { lastPlayerHullHitAt });
    hudLean.put(HUD_SLOT.attention, hudLean.intern(hudAttention));
    // Bottom-third calm dim: ticked here on every readouts pass (not inside the lean-gated
    // paint below) so the dim rises/falls on the slow clock, never on the lean cadence.
    setAttr(root, 'data-sf-quiet', resolveHudQuiet(state, hudQuietTracker, { lastPlayerHullHitAt }) ? '1' : '0');
    // Only a held Telekinesis cast lights its socket. Ordinary pacing keeps the HUD steady.
    setAttr(root, 'data-sf-timestop', resolveHudTimeStop(state) ? '1' : '0');
    setAttr(root, 'data-nose', noseScreenBearing(p));
    if (leanFamilyDue(HUD_FAMILY.READOUTS)) paintSlowTetherReadouts(hudAttention);
  }

  function paintSlowTetherReadouts(resolvedAttention) {
    const tether = state.player?.tether?.active ? state.player.tether : state.player?.remoteMassline;
    const hudAttention = resolvedAttention !== undefined
      ? resolvedAttention : resolveHudAttention(state, { lastPlayerHullHitAt });
    setAttr(root, 'data-hud-attention', hudAttention);
    if (document.body && document.body.dataset) {
      setAttr(document.body, 'data-hud-attention', hudAttention);
      const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 720;
      const hudLayout = resolveObjectiveHudLayout(viewportWidth, viewportHeight);
      setAttr(document.body, 'data-sf-hud-job', hudJobFromState(state, tether, hudLayout));
    }
    // Arcade fights and temporary circuits carry their own flight context.
    {
      const swarmRadioOff = !!(state.run && state.run.kind === 'survival' && state.run.phase !== 'inactive');
      // Until the first job is handed in the row waits too: its keys work, the glass asks one thing.
      // A touch pilot has only the buttons, so theirs stay.
      const lessonGlass = openingQuiet(state) && getPromptDevice() !== 'touch';
      const want = swarmRadioOff || temporaryCircuit || lessonGlass ? 'none' : '';
      if (commsTape.style.display !== want) commsTape.style.display = want;
      if (utilityRow.style.display !== want) utilityRow.style.display = want;
      // SWARM-GLANCE: a Swarm fight's first glance is the round and the instruments, not a row
      // of mode pills. Field Build, COMMS, HAIL and RADIO leave the glass, and so do the
      // Chart/Survey controls beside the scope. They are HIDDEN, never removed: M still opens
      // the chart, Shift+O still tunes the band, Hail still answers, and every key and
      // screen-reader path keeps working — only the paint goes.
      //
      // The chips this file owns (the utility row, the comms tape) are hidden above. The rest
      // are hidden here because their owner modules have no Swarm notion of their own and
      // nothing else can reach them:
      //  · .sf-flight-chart__footer — the flight minimap's footer (chart/chartMinimap.js). Its
      //    own swarm gate hides it too; this keeps the M·Chart and Survey keys out of a Swarm
      //    fight even when a skin paints the footer past that gate.
      //  · .sf-contact-hail__panel — contactHailPrompt.js mounts this on #ui-root, OUTSIDE
      //    #sf-contact-hail. Hiding the host chip (styles/crucible.css does) left a live hail
      //    card painting over the fight from its own fixed seat.
      //  · .fb-pill-btn — fieldBuildMode.js's pill keeps its own `hidden` flag, but the visor
      //    sheet paints it `display:inline-flex`, which beats the attribute in its fallback
      //    seat; this makes the Swarm answer unconditional.
      //
      // Adoption still runs during a fight so a chip mounted mid-run lands in the row (and so
      // inherits the row's display:none) instead of keeping a fallback fixed seat, and so the
      // row is already correct the moment the run ends.
      // HUD-2 item 15: adoption walks six document lookups; chips mount once per session, so
      // once a second is soon enough to pick up a late one (it was every 10 Hz tick).
      // Swarm only: a Gauntlet or Foundry block run is an Adventure-shaped run and keeps the
      // open-world chrome it has always had (this brief covers a Swarm fight). isSwarmGlass is
      // the same predicate every other Swarm rule in this file uses.
      syncSwarmGlanceChrome(hudLeanView.swarmGlass);
    }
  }

  let leanTrackerWp = null;
  function runMissionTrackerTick(force = false) {
    speakPlottedRouteTeach(state, ctx.bus);
    // The teach line above is an event and always runs; the tracker's text, dial and
    // details repaint when position, speed, nav, missions or the clock second moved (2 Hz floor).
    {
      // A reversal continues to turn the needle until the picture settles.
      hudLean.put(HUD_SLOT.trackerYaw, quantiseHudInput(leanCameraYawDeg(), HUD_QUANTA.bearingDeg));
      // The waypoint the needle last pointed at (nav, mission-owned or corridor), by position: a
      // waypoint riding a moving body keeps its identity while its place changes.
      const trackedWp = leanTrackerWp || (state.nav && state.nav.waypoint) || null;
      const trackedPos = trackedWp && typeof trackedWp === 'object' ? trackedWp.pos : null;
      hudLean.put(HUD_SLOT.navWpX, trackedPos ? quantiseHudInput(trackedPos.x, HUD_QUANTA.range) : HUD_MISSING);
      hudLean.put(HUD_SLOT.navWpZ, trackedPos ? quantiseHudInput(trackedPos.z, HUD_QUANTA.range) : HUD_MISSING);
      if (!leanFamilyDue(HUD_FAMILY.MISSION_TRACKER, force)) return;
    }
    guidance = resolveFlightGuidance(state);
    const command = guidance.command;
    const dest = flightDestinationSurface(state, command, temporaryCircuit, { guidance });
    if (lastFlightObjectiveOwner === 'counterweight-course' && command?.owner !== 'counterweight-course') {
      // Recall can be pinned or dismissed while a course runs; it must not resurrect that
      // course after the public attempt has ended or the pilot has left it.
      objectiveRecall.text = dest.line || '';
      objectiveRecall.snapshot = dest.line || '';
    }
    lastFlightObjectiveOwner = command?.owner || null;
    // the dial's needle takes the nearest way round to the objective's bearing
    leanTrackerWp = command?.waypoint || null;
    const bearingDeg = guidance.goal?.station ? null : objectiveBearingDeg(state, guidance.goal);
    if (bearingDeg != null && mtNeedle) {
      let next = bearingDeg;
      if (mtNeedleDeg != null) { while (next - mtNeedleDeg > 180) next -= 360; while (next - mtNeedleDeg < -180) next += 360; }
      if (mtNeedleDeg == null || Math.abs(next - mtNeedleDeg) > 0.5) {
        mtNeedleDeg = next;
        setStyle(mtNeedle, 'transform', `rotate(${next.toFixed(1)}deg)`);
      }
    }
    setClass(missionTracker, 'sf-mt--nobearing', bearingDeg == null);
    // mtTime's display is owned by paintTutorialTrackerCaption below; pre-hiding it here
    // flipped its inline display none -> block on every tick while a caption was up.
    if (dest.line) rememberObjective(objectiveRecall, dest.line);
    // A pinned recall must not carry an Adventure line into Swarm.
    const showObjective = !swarmOwnsObjective(state) && objectiveVisible(objectiveRecall, dest.show);
    // W1 Journey: the act is its own line above the objective, not a prefix buried in the
    // action string (which prefers the beat-specific reason). The line also survives a
    // dock-modal because the persistent `act:<n>` receipt is separate.
    const actLine = dest.show && showObjective ? String(dest.actLine || '') : '';
    setTextSwap(mtTitle, actLine);
    // The 290px nowrap field shows the short act title; the full canon heading stays on the
    // node's tooltip and accessible name so nothing is lost to the ellipsis.
    const actFull = actLine ? journeyActTrackerFullLine(state) : '';
    // Every other write here goes through a compared writer; these three did not, so an
    // unchanged act line re-wrote the tooltip and the accessible name 10×/s (and cleared the
    // label whenever the line went empty). setTitle/setAttr/clearAttr all keep their own cache.
    setTitle(mtTitle, actFull);
    if (actFull) setAttr(mtTitle, 'aria-label', actFull);
    else clearAttr(mtTitle, 'aria-label');
    setDisplay(mtTitle, !!actLine);
    // The muted-safe tutorial caption rides the tracker's secondary line. It is additive:
    // the objective's verb, distance and recall state above are untouched.
    const words = showObjective
      ? flightObjectiveWords(state, { command, dest, recallText: objectiveRecall.text })
      : { action: '', line: '', readings: [], objective: '' };
    trackerOwnsGoal = !!(showObjective && dest.show && guidance.goal && words.objective === dest.line);
    const showCaption = paintTutorialTrackerCaption(mtTime, temporaryCircuit ? null : state, words.line);
    if (!showCaption) setClass(mtTime, 'sf-mt-urgent', dest.urgent);
    if (!showObjective && !showCaption) {
      if (!mtDetails.hidden) setMissionDetails(false);
      setDisplay(missionTracker, false);
    } else {
      // A caption may be the only reason the tracker is up; never leave a stale objective
      // line sitting above it.
      // words (flightObjectiveWords) is the goal's one wording, computed above before the caption.
      const objective = words.objective;
      setText(mtObj, objective);
      const action = words.line;
      const readings = words.readings;
      const station = guidance.goal?.station;
      const destination = station?.data?.name || command?.waypoint?.label || '';
      const marker = destination && ` to ${destination}. `;
      const split = marker && /^Deliver\s/i.test(action) ? action.indexOf(marker) : -1;
      const delivery = split > 0 && document.documentElement.dataset.sfMobileFlight !== '1';
      setClass(missionTracker, 'sf-mt--port', !!station);
      setClass(missionTracker, 'sf-mt--delivery', delivery);
      setClass(missionTracker, 'sf-mt--has-caption', showCaption);
      setClass(missionTracker, 'sf-mt--caption-only', showCaption && !objective);
      setHidden(mtDelivery, !delivery);
      if (delivery) {
        setTextSwap(mtDeliveryTitle, action.slice(0, split).replace(/^(Deliver\s+[\d,.]+)u\b/i, '$1'));
        setText(mtDeliveryPlace, (station || trackerOwnsGoal) ? destination + ' · ' + guidance.goal.travel.distanceText : destination);
        setTextSwap(mtDeliveryStep, action.slice(split + marker.length).replace(/\.$/, ''));
      }
      const actionLine = words.action.replace(/\. · /g, ' — ');
      const keyed = resolveTrackerActionKey(state, actionLine);
      setTextSwap(mtActionText, keyed ? keyed.text : actionLine);
      setText(mtActionKey, keyed ? keyed.key : '');
      // Touch has no keyboard cap to show ("RMB / F"); the chip is for keyboard and controller play.
      setHidden(mtActionKey, !keyed || document.documentElement.getAttribute('data-sf-mobile-flight') === '1');
      // When the compass bearing dial (sf-mt-dial) is visible, omit the redundant leading
      // octant arrow from the compact reading line (at 14 px, ↙ reads like a checkmark on an
      // active step). The full `mtObj` line keeps the bearing glyph for non-dial surfaces.
      const compactReadings = bearingDeg != null
        ? readings.map((line, idx) => (idx === 0 ? line.replace(/^[↑↗→↘↓↙←↖•]\s*/, '') : line))
        : readings;
      // Pose still follows the overlay. Only the tracker slice formats the distance and ETA.
      const travel = guidance.goal?.travel;
      const compactTravel = trackerOwnsGoal && !delivery && travel && (station || (
        !mtRouteGuidance(state, guidance.waypoint) && !crackerRunEntryGuidance(state, guidance.waypoint)
        && !(command?.mission && (command.mission.deadline_s != null || command.mission.type === 'tender_haul'))
        && travel.distanceText !== 'ROUTE PENDING'));
      setText(mtReadings, fightGlassOn(state, root) ? '' : compactTravel
        ? mtReadingsLine('', travel.distanceText, objectiveMarkerEtaText(travel), dest.deadline || '')
        : compactReadings.join('\n'));
      setText(mtDetailsText, [actFull, objective, showCaption ? mtTime.textContent : ''].filter(Boolean).join('\n\n'));
      setDisplay(missionTracker, true);
    }
  }

  function runContextRowTick() {
    // Lean: the receipt-lane safety tick, decision line, context classes and voice seat run when
    // a card, caption, tell or decision came or went (2 Hz floor for everything else).
    if (!leanFamilyDue(HUD_FAMILY.CONTEXT_ROW)) return;
    // Idle HUD (no receipt, caption, alert or external caption on screen): geometry only changes
    // through the explicit invalidations (layout/settings/resize events), so re-placing on every
    // 10 Hz tick just re-reads rects. Keep a 2 Hz safety refresh; stay at 10 Hz while any
    // receipt-lane content is live.
    // Count cards, not children: the Stage keeps its flow column (and the watchlist and live
    // region) mounted in both lanes, so a child count read an empty lane as busy forever.
    const laneBusy = (toastsLaneEl && liveToastEls(toastsLaneEl).length > 0)
      || (alertsEl && liveAlertEls(alertsEl).length > 0)
      || externalFlightCaptions.size > 0
      || (caption && !caption.hidden && caption.classList.contains('show'));
    receiptIdleSlowTicks = laneBusy ? 0 : receiptIdleSlowTicks + 1;
    if (laneBusy) {
      // Busy lane: keep the cadence but re-place from the last measured geometry. Real content
      // and layout owners still invalidate; this tick is a safety net, not a re-measure.
      refreshReceiptLanePlacement();
    } else if (receiptIdleSlowTicks >= 5) {
      receiptIdleSlowTicks = 0;
      invalidateReceiptLane();
    }
    updateAdventureDecisionLine();
    refreshLeftContextClasses();
    seatFlightVoice();
  }

  // One voice per moment (hudAttention.resolveVoiceSeat): read which surfaces are speaking from
  // live class collections (no selector scans, no layout reads), seat the highest, and publish
  // the losers on <body> so styles/hud.css steps them aside. A card that arrives between passes
  // is matched by the same selector at once, so it never flashes over the seated voice.
  const voicePresent = { tell: false, danger: false, deck: false, speaker: false, floor: false, feed: false, dock: false, pill: false, roster: false };
  let voiceAlertCards = null;
  let voiceStageCards = null;
  let voiceToastCards = null;
  let lastVoiceYields = '';
  let lastVoiceSeat = null;
  function seatFlightVoice() {
    if (alertsEl === null) alertsEl = document.getElementById('alerts');
    if (toastsLaneEl === null) toastsLaneEl = document.getElementById('toasts');
    // Live class lists where the host has them; a partial DOM (headless harnesses) walks the lane.
    if (alertsEl && !voiceAlertCards) {
      voiceAlertCards = typeof alertsEl.getElementsByClassName === 'function'
        ? alertsEl.getElementsByClassName('sf-alert') : null;
      voiceStageCards = typeof alertsEl.getElementsByClassName === 'function'
        ? alertsEl.getElementsByClassName('sf-stage__item') : [];
    }
    if (toastsLaneEl && !voiceToastCards && typeof toastsLaneEl.getElementsByClassName === 'function') {
      voiceToastCards = toastsLaneEl.getElementsByClassName('sf-toast');
    }
    const deckWasOpen = voicePresent.deck;
    for (const k in voicePresent) voicePresent[k] = false;
    for (const slot of tellSlots) {
      if (slot.age < Infinity && slot.el.classList.contains('is-on')) { voicePresent.tell = true; break; }
    }
    if (voiceAlertCards) {
      for (let i = 0; i < voiceAlertCards.length; i++) {
        const el = voiceAlertCards[i];
        if (el.hidden || el.style.visibility === 'hidden') continue;
        // Standing lamps (ttl Infinity) are condition lights, never the danger voice.
        voicePresent[alertVoiceChannel(el.classList)] = true;
      }
      for (let i = 0; i < voiceStageCards.length; i++) {
        if (!voiceStageCards[i].hidden) { voicePresent.floor = true; break; }
      }
    }
    if (voiceToastCards) {
      for (let i = 0; i < voiceToastCards.length; i++) {
        if (!voiceToastCards[i].classList.contains('sf-toast--out')) { voicePresent.feed = true; break; }
      }
    }
    const body = document.body;
    voicePresent.deck = !!body?.classList.contains('sf-flight-decision-open');
    // The contacts roster sits in the right column above the minimap; the one-voice seat yields
    // it while a prompt-deck decision card holds that column (its CSS fade is keyed on `roster`).
    voicePresent.roster = !!(elOverview.parentNode && elOverview.style.display !== 'none');
    // On wide screens the prompt moves the row sideways without resizing it.
    if (voicePresent.deck !== deckWasOpen) {
      geometry.touch(utilityRow);
      geometry.refreshTouched();
    }
    const stage = getStage();
    voicePresent.speaker = !!(stage && stage.visible('speaker').length);
    const dialogOpen = !!((stage && stage.visible('dialog').length) || body?.classList.contains('ui-modal-open'));
    const { seat, yields } = resolveVoiceSeat(voicePresent, { dialogOpen });
    if (seat !== lastVoiceSeat) {
      lastVoiceSeat = seat;
      if (body) {
        if (seat) body.setAttribute('data-sf-voice-seat', seat);
        else body.removeAttribute('data-sf-voice-seat');
      }
    }
    let list = '';
    for (const name of yields) list = list ? `${list} ${name}` : name;
    if (list !== lastVoiceYields) {
      lastVoiceYields = list;
      if (body) {
        if (list) body.setAttribute('data-sf-voice-yields', list);
        else body.removeAttribute('data-sf-voice-yields');
      }
    }
  }

  let lastSwarmHudClass = null;
  function syncSwarmHudClass(active) {
    const next = !!active;
    if (lastSwarmHudClass === next) return;
    lastSwarmHudClass = next;
    document.body?.classList?.toggle('sf-swarm-hud', next);
    // The class moves the HUD plates: their boxes refill at the top of the next frame, while the
    // page is laid out, never by a read straight after this write.
    objectiveEdgeBoxes.stale = true;
    flightTextObstaclesStale = true;
    flightTextObstacleGeomStale = true;
    alertLanePlacementStale = true;
  }

  // SWARM-GLANCE. In a Swarm fight the round and the instruments are the first glance, so the
  // open-world chrome leaves the glass: the Field Build pill, COMMS, HAIL, RADIO, and the
  // Chart/Survey controls beside the scope.
  //
  // HIDDEN, never removed. `display:none` keeps every node, listener and key alive — M still
  // opens the chart, Shift+O still tunes the band, Hail still answers — so the controls stay
  // reachable for the keyboard and a screen reader, and appear again the instant the run ends.
  const SWARM_GLANCE_CLASSES = Object.freeze([
    'fb-pill-btn',
    'sf-comm-backlog-btn',
    'sf-contact-hail',
    'sf-band-hud',
    'sf-flight-chart__footer',
    // Mounted on #ui-root by contactHailPrompt.js, outside #sf-contact-hail, so hiding the host
    // chip alone left a live hail card painting over the fight from its own seat.
    'sf-contact-hail__panel',
  ]);
  // The hiding itself is one stylesheet rule keyed on body.sf-swarm-glance (styles/crucible.css,
  // one selector per class above — test/swarm-glance-chrome.test.mjs keeps the two lists equal).
  // This pass only moves the class when the answer changes. It used to walk the six live class
  // collections on every tick and write inline display:none; the browser re-collects a live list
  // after any DOM change and a fight changes the DOM every frame, so that was six whole-document
  // walks per tick (0.45 ms of every fight frame). The rule also covers a panel that mounts
  // mid-fight in the same frame it appears, which the polling pass could miss by a tick.
  let lastSwarmGlance = null;
  function syncSwarmGlanceChrome(active) {
    const want = !!active;
    if (lastSwarmGlance === want) return;
    lastSwarmGlance = want;
    if (typeof document !== 'undefined') document.body?.classList?.toggle('sf-swarm-glance', want);
  }
  if (ctx.bus && typeof ctx.bus.on === 'function') {
    const clearSwarmHud = () => {
      syncSwarmHudClass(false);
      // The glance class hides nodes other modules own; a run that ends
      // (or a save restore, or a return to the menu) has to hand those nodes back painted, or
      // the next Adventure flight would inherit a HUD with no chart keys and no pill.
      syncSwarmGlanceChrome(false);
    };
    hudUnsubscribers.push(ctx.bus.on('run:ended', clearSwarmHud));
    hudUnsubscribers.push(ctx.bus.on('game:exitToMenu', clearSwarmHud));
    hudUnsubscribers.push(ctx.bus.on('save:restoring', clearSwarmHud));
  }

  // ---------------------------------------------------------------------------------------------
  // Lean presentation (track D): input capture and the per-family gates. Every helper here is
  // ---------------------------------------------------------------------------------------------
  function anyLiveTell() {
    for (let i = 0; i < tellSlots.length; i++) if (tellSlots[i].age < Infinity) return true;
    return false;
  }
  function countLiveTells() {
    let n = 0;
    for (let i = 0; i < tellSlots.length; i++) if (tellSlots[i].age < Infinity) n += 1;
    return n;
  }
  // The yaw flightBearingAngle measures a stern-view bearing against, in degrees.
  function leanCameraYawDeg() {
    return flightViewYaw(state, state.entities?.get?.(state.playerId)) * 180 / Math.PI;
  }
  function captureLeanFrame(p, frameDt) {
    hudLean.tick(frameDt);
    if (Number.isFinite(p?.hull)) {
      if (lastObservedPlayerHull !== null && p.hull < lastObservedPlayerHull) {
        rankContacts = true;
        if (Number.isFinite(state.simTime)) lastPlayerHullHitAt = state.simTime;
      }
      lastObservedPlayerHull = p.hull;
    } else {
      lastObservedPlayerHull = null;
    }
    const v = hudLeanView;
    const pl = state.player;
    const localTether = pl && pl.tether;
    const remoteTether = pl && pl.remoteMassline;
    const tether = localTether && localTether.active ? localTether : remoteTether;
    const latching = !!masslineInstrumentVisible(tether);
    const selected = state.masslineAcquisition && state.masslineAcquisition.selected;
    // One code for what the tether readout paints: latched, acquisition ready, or idle.
    v.tetherActive = latching ? 1 : (selected && selected.status === 'ready' ? 2 : 0);
    v.tetherLatching = latching;
    updateTetherFeedback(tether, latching, latching ? masslineInstrumentReadout(tether) : null);

    v.tetherTarget = latching ? (tether.targetId ?? tether) : (selected || null);
    v.swarmGlass = isSwarmGlass(state);
    const index = state.entityIndex;
    v.contactVersion = index && Number.isFinite(index.version) ? index.version
      : (state.entityList && Number.isFinite(state.entityList.length) ? state.entityList.length : -1);
    v.viewportW = typeof window !== 'undefined' ? window.innerWidth : 0;
    v.viewportH = typeof window !== 'undefined' ? window.innerHeight : 0;
    v.temporaryCircuit = temporaryCircuit;
    // The card's subject is engagedContactReadout's (targetPanel.js): the live selection, else the
    // hull the guns are on when the Massline owns fire control. Same rule, read here without the
    // row text so a gun-target switch or a divergence flip is a change on the card's own clock.
    framePlayer = p;
    const truth = projectTargetTruth(state, targetTruth);
    projectHudContact(state, truth, frameContact);
    const { selection, subject: target, engaged } = frameContact;
    selectionAnchor = selection ? presentedEntityAnchorPos(state, selection, selectionWorld) : null;
    v.targetId = frameContact.subjectId;
    v.targetGunId = engaged ? truth.effectiveGunTargetId : null;
    v.targetDivergent = truth.divergent === true;
    v.targetSurrendered = isSurrenderedContact(selection);
    // Timed statuses on the subject (the card's condition chips count them down).
    let statusLive = false;
    const subjectId = v.targetId;
    const combatRuntime = subjectId != null && state.combat && state.combat.entities
      ? state.combat.entities[String(subjectId)] : null;
    const statuses = combatRuntime && combatRuntime.statuses;
    if (statuses && typeof statuses === 'object') for (const _k in statuses) { statusLive = true; break; }
    v.targetStatusLive = statusLive;
    v.heldPower = heldPower(state);
    // Count cards, not children (see runContextRowTick): the Stage mounts every card inside the
    // lane's .sf-stage__flow column, so the lane's own child count never moves.
    v.alertCards = alertsEl ? laneCardSignature(alertsEl, 'sf-alert', null) : 0;
    v.toastCards = toastsLaneEl ? laneCardSignature(toastsLaneEl, 'sf-toast', 'sf-toast--out') : 0;
    v.externalCaptions = externalFlightCaptions.size;
    v.captionShown = !!(caption && !caption.hidden && caption.classList.contains('show'));
    v.tellsLive = countLiveTells();
    const body = typeof document !== 'undefined' ? document.body : null;
    v.decisionOpen = !!(body && body.classList && body.classList.contains('sf-flight-decision-open'));
    captureHudLeanInputs(hudLean, state, p, target, v);
    if (leanFamilyDue(HUD_FAMILY.FLIGHT_TEXT)) {
      setAttr(root, 'data-speed', String(hudLean.values[HUD_SLOT.speedText]));
    }
  }
  // G-LOC: `active` 0 = no player or reduced motion (vignette off), 1 = live build-up. The slot
  // also records which side of zero the raw fraction is on (1 clear, 2 showing): a last fade frame
  // under half a quantum rounds to 0 like a clear screen, and only the flag makes the next exact
  // zero a change, so the zero branch always runs and arms the 220 ms sleep.
  function leanGlocDue(fraction, active) {
    hudLean.put(HUD_SLOT.glocFraction, quantiseHudInput(fraction, HUD_QUANTA.glocFraction));
    hudLean.put(HUD_SLOT.glocActive, active ? (fraction > 0 ? 2 : 1) : 0);
    if (!hudLean.due(HUD_FAMILY.GLOC)) return false;
    hudLean.ran(HUD_FAMILY.GLOC);
    return true;
  }
  function updateFlightCargoBarFamily() {
    if (!hudLean.due(HUD_FAMILY.CARGO_BAR)) return;
    hudLean.ran(HUD_FAMILY.CARGO_BAR);
    updateFlightCargoBar();
  }
  {
    // Inputs the record cannot read cheaply arrive as events: each bumps its family's version.
    const bumpOn = (event, slot) => on(event, () => hudLean.bump(slot));
    for (const event of ['cargo:changed', 'cargo:delivered', 'cargo:full', 'cargo:splitStack', 'cargo:sortBag']) {
      bumpOn(event, HUD_SLOT.cargoVersion);
    }
    for (const event of ['mission:updated', 'mission:accepted', 'mission:completed', 'nav:waypoint', 'nav:autopilot',
      'tutorial:say', 'tutorial:finished', 'hud:phase']) {
      bumpOn(event, HUD_SLOT.objectivesVersion);
    }
    // The rail's counts and ready/armed states move on these: the ship name, the wave, the
    // bomb rack and charges (stock, arm, detonate), and cargo (bomb stock can come from the hold).
    for (const event of ['ship:nameChanged', 'run:waveProgress',
      'bombs:stockChanged', 'bombs:rackChanged', 'bombs:armed', 'bombs:primed', 'bombs:dropped', 'bombs:released',
      'bombs:detonated', 'bombs:fieldEnded', 'bombs:cycle', 'bombs:denied',
      'charge:thrown', 'charge:armed', 'charge:stuck', 'charge:detonated', 'charge:aftDropped',
      'cargo:changed', 'cargo:delivered']) {
      bumpOn(event, HUD_SLOT.powerVersion);
    }
    for (const event of ['settings:changed', 'save:restoring', 'run:ended', 'game:exitToMenu', 'hud:firstUse']) {
      on(event, () => hudLean.invalidateAll());
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const invalidateLean = () => hudLean.invalidateAll();
      hudUnsubscribers.push(ownListener(window, 'resize', invalidateLean));
    }
  }

  function frame(dt, deferReceiptPlacement = false, visible = true, enteringHidden = true) {
    const ownFrame = !projections.active;
    if (ownFrame) projections.begin(helpers.worldToScreen, state);
    try {
      paintFrame(dt, deferReceiptPlacement, visible, enteringHidden);
    } finally {
      if (ownFrame) projections.end();
    }
  }

  function paintFrame(dt, deferReceiptPlacement, visible, enteringHidden) {
    if (visible && !flightVisible) frameTasks.rebaseDeadlines();
    flightVisible = visible;
    if (visible) paintFlight(dt);
    else tickHidden(dt, enteringHidden);
    frameTasks.run();
    if (visible && !deferReceiptPlacement) flushReceiptLane();
  }

  function paintFlight(dt) {
    // Read dirty obstacle geometry before this frame's HUD writes (the Swarm class toggle below is
    // one of them: run first it made this read lay the whole page out on the spot).
    if (objectiveEdgeBoxes.stale) objectiveEdgeObstacles();
    syncSwarmHudClass(isSwarmHudActive(state));
    const frameDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
    killFeed.tick(frameDt);
    // Budgeted cadence: the 5 Hz and 30 Hz families fire only on frames that follow a
    // metronome run (armed at the end of the previous frame), so their real rate is the jobs'
    // own — bounded at any frame rate instead of collapsing to every frame. The dt handed to
    // the overlay family is the real elapsed time between its own passes.
    overlayPassElapsed += frameDt;
    const slow = slowPassArmed;
    const overlayTick = overlayPassArmed;
    const overlayPassDt = overlayTick ? overlayPassElapsed : 0;
    if (overlayTick) overlayPassElapsed = 0;
    slowPassArmed = false;
    overlayPassArmed = false;

    const p = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    captureLeanFrame(p, frameDt);
    const guidanceChanged = !guidance || ((overlayTick || slow) && guidance.inputKey !== flightGuidanceKey(state));
    if (guidanceChanged) {
      runMissionTrackerTick(true);
      minimapTask.request();
    } else if (overlayTick && (guidance.goal || guidance.berth)) {
      refreshFlightPose(guidance, p);
    }

    // --- Optical G-force lag & G-LOC simulation (Blueprint Category D) ---
    const isMotionReduced = getMotionReduced() || !!(state.settings && state.settings.video && state.settings.video.motionReduce);
    if (!p || isMotionReduced) {
      stepHudGLagSpring(opticalGLag, 0, 0, frameDt, true);
      gLocSustainedTime = 0;
      if (glocVignette && leanGlocDue(0, 0)) {
        setOpacity(glocVignette, '0');
        // Same as the zero-fraction branch below: an invisible vignette leaves the compositor.
        setStyle(glocVignette, 'display', 'none');
      }
    } else {
      const isBoosting = !!(p.boost && p.boost.energy > 0 && state.input && state.input.actions && state.input.actions.boost);
      const target = calculateHudGLagTarget(p, frameDt, lastPlayerVel, isBoosting);
      stepHudGLagSpring(opticalGLag, target.x, target.y, frameDt, false);

      lastPlayerVel.x = Number.isFinite(p.vel && p.vel.x) ? p.vel.x : 0;
      lastPlayerVel.z = Number.isFinite(p.vel && p.vel.z) ? p.vel.z : 0;

      // G-LOC sustained turn detection
      let angVel = 0;
      if (Number.isFinite(p.angVel)) {
        angVel = p.angVel;
      } else if (Number.isFinite(p.angularVelocity)) {
        angVel = p.angularVelocity;
      }
      const turnRate = Math.abs(angVel);
      const isMaxRateTurn = isSustainedMaxRateTurn(turnRate, p.turnRate, isBoosting);
      if (isMaxRateTurn) {
        gLocSustainedTime += frameDt;
      } else {
        gLocSustainedTime = Math.max(0, gLocSustainedTime - frameDt * 2.8);
      }
      const gLocFraction = calculateGLocIntensity(gLocSustainedTime);
      _glocFraction = gLocFraction;
      // Lean: the build-up above steps every frame; the vignette paints only when its opacity
      // (to the 0.001 the style carries) moved, so a faded, sleeping layer costs nothing.
      if (glocVignette && leanGlocDue(gLocFraction, 1)) {
        if (gLocFraction > 0) {
          setStyle(glocVignette, 'display', 'block');
          if (_glocHideTimer) { clearTimeout(_glocHideTimer); _glocHideTimer = null; }
          setOpacity(glocVignette, (gLocFraction * 0.55).toFixed(3));
        } else {
          setOpacity(glocVignette, '0');
          // Let the opacity transition play out, then sleep the layer: without display:none the
          // fullscreen will-change layer stayed in the compositor forever after the first fade.
          if (!_glocHideTimer) {
            _glocHideTimer = setTimeout(() => {
              _glocHideTimer = null;
              if (glocVignette && _glocFraction <= 0) setStyle(glocVignette, 'display', 'none');
            }, 220);
          }
        }
      }
    }

    // ORRERY Cluster: ordnance on the readouts scheduler job, speed/drift every frame; its own
    // change detection means a settled frame writes nothing.
    if (orreryCluster) {
      orreryCluster.update(state, p, false,
        Number.isFinite(dt) && dt > 0 ? dt : frameDt, isMotionReduced,
        getFlashReduced() || state.settings?.video?.flashReduce === true, objectiveEdgeBoxes);
    }
    updateAwardLight(p, isMotionReduced, getFlashReduced() || state.settings?.video?.flashReduce === true);
    travelVectorHud.update(p);

    // Safety alerts stay live independently of the visual instrument owner.
    if (p) {
      const hullFrac = p.hullMax ? clamp01(p.hull / p.hullMax) : 0;
      const shieldFrac = p.shieldMax ? clamp01(p.shield / p.shieldMax) : 0;
      const fuelState = state.fuel || defaultFuel;
      const fuelFrac = fuelState.max > 0 ? clamp01(fuelState.current / fuelState.max) : 1;
      syncSafetyAlerts(p, hullFrac, shieldFrac, fuelFrac);
      if (slow && (wantedActive || ((state.player && state.player.heat) || 0) >= 0.15)) {
        syncWantedAlert();
      }

      // FR-1: prograde tick — where inertia is carrying us, projected each frame. Fades below
      // 2 wu/s so a stationary ship shows nothing (never animates at rest).
      {
        const vel = p.vel;
        const spd = vel ? Math.hypot(vel.x, vel.z) : 0;
        const wantA = spd > 2 ? 0.9 : 0;
        _proAlpha += (wantA - _proAlpha) * (1 - Math.exp(-6 * frameDt));
        if (_proAlpha <= 0.02 || !helpers.worldToScreen || !p.pos) {
          proTick.opacity = 0;
        } else {
          const k = (p.radius || 6) * 3;
          const inv = 1 / (spd || 1);
          const ux = vel.x * inv, uz = vel.z * inv;
          const pAnchor = presentedEntityAnchor(p) || p.pos;
          progradeWorldA.x = pAnchor.x;
          progradeWorldA.y = 0;
          progradeWorldA.z = pAnchor.z;
          progradeWorldB.x = pAnchor.x + ux * k;
          progradeWorldB.y = 0;
          progradeWorldB.z = pAnchor.z + uz * k;
          const A = projections.project(progradeWorldA, progradeScreenA, p);
          const B = projections.project(progradeWorldB, progradeScreenB, p, ux * k, uz * k);
          let dx = B.x - A.x, dy = B.y - A.y;
          const dl = Math.hypot(dx, dy);
          if (A.onScreen && dl > 0.001) {
            dx /= dl; dy /= dl;
            const ang = Math.atan2(dy, dx) * 180 / Math.PI;
            proTick.x = Math.round((A.x + dx * 40) * 10) / 10;
            proTick.y = Math.round((A.y + dy * 40) * 10) / 10;
            proTick.rotateDeg = Math.round(ang * 10) / 10;
            proTick.opacity = Math.round(Math.round(_proAlpha * 1000) / 10) / 100;
          } else {
            proTick.opacity = 0;
          }
        }
      }
    }

    // --- target panel: DOM/compositor surface; update on a fixed HUD cadence ---
    // Packet 02: the panel describes the selection as target truth judges it — never a concealed
    // or recycled hull. selectedId passes ledger bodies (rocks, far actors) through unchanged.
    const tgtId = targetTruth.selectedId;
    const targetSurrendered = hudLeanView.targetSurrendered;
    const surrenderChanged = targetSurrendered !== lastTargetSurrendered;
    lastTargetSurrendered = targetSurrendered;
    // A new selection or a surrender shows on the very next frame, ahead of the card's rate.
    if (surrenderChanged || tgtId !== lastBudgetedTargetId) {
      lastBudgetedTargetId = tgtId;
      targetPanelSlowDue = true;
      targetPanelTask.request();
      minimapTask.request();
    }

    // --- combat HUD: lock ring and target diamond ---
    updateCombatHud(p, slow, overlayTick);

    // --- world-space DOM overlays: batch transform/opacity writes ---
    if (overlayTick) floatingText.update(overlayPassDt || frameDt);
    // The warning yields to this frame's selected bearing and Swarm floor labels.
    warning.placement = null;
    if (anyLiveTell()) updateDoctrineTells(frameDt, hudLeanView.swarmGlass);

    // directional damage indicators advance + reposition on the overlay cadence.
    if (overlayTick && dmgInd.active()) {
      const pilot = p?.pos && helpers.worldToScreen
        ? projectPresentedHudAnchor(state, projections, p, tellProjectionWorld, tellProjectionScreen) : null;
      dmgInd.tick(overlayPassDt || frameDt, helpers, projections, pilot);
    }

    // --- off-screen objective arrow ---
    if (overlayTick || slow || guidanceChanged) updateObjectiveArrow(guidance);

    if (overlayTick && trackedDockCue) placeFlightReadouts(window.innerWidth, window.innerHeight, trackedDockCue);
    if (overlayTick || guidanceChanged) flightHelm.frame(overlayPassDt || frameDt, window.innerWidth, window.innerHeight, guidance);

    // --- toasts/alerts expiry sweep ---
    if (alerts && alerts.tick) alerts.tick();
    // --- HUD meta-arc (STABLE LOAD line, tag flicker, manifest ghost) ---
    if (overlayTick && hudMeta && hudMeta.tick) hudMeta.tick(overlayPassDt || frameDt);

    // --- Target Arcs: update every frame for smooth 3D tracking ---
    updateTargetBars();
    flightMarkerSource.reducedMotion = isMotionReduced || getFlashReduced() || !!(state.settings && state.settings.video && state.settings.video.flashReduce);
    paintFlightMarkers(markerCanvas, flightMarkerSource);

  }

  function tickHidden(dt, entering = true) {
    // Preserve damage and expiry while docked or paused. Retire visible geometry only once.
    const p = state.entities.get(state.playerId);
    syncSafetyAlerts(p);
    if (wantedActive || ((state.player && state.player.heat) || 0) >= 0.15) syncWantedAlert();
    if (alerts && alerts.tick) alerts.tick();
    if (!entering) return;
    dropAwardLight();
    flightHelm.suspend();
    // Lean: whatever changed while the flight HUD was off the glass, every family repaints on
    // the first frame back.
    hudLean.invalidateAll();
    if (markerCanvas) markerCanvas.clear();
    syncSwarmHudClass(false);
    // The flight HUD is off the glass (dock, pause, a menu): the glance pass's inline hides have
    // to be released too, or a chip the player dismissed a run with would stay invisible after
    // returning through an Adventure flight.
    syncSwarmGlanceChrome(false);
    // The seat is only recomputed while the flight HUD ticks. A yield left on <body> after
    // dock, pause, a menu or Run Over kept hiding receipts and speaker cards that arrive there.
    lastVoiceYields = '';
    lastVoiceSeat = null;
    const body = typeof document !== 'undefined' ? document.body : null;
    body?.removeAttribute('data-sf-voice-yields');
    body?.removeAttribute('data-sf-voice-seat');
  }

  function updateObjectiveArrow(view) {
    const { goal, pilot, waypoint } = view;
    const station = goal?.station;
    const dockHandoff = station && state.ui?.dockInRange
      && state.ui.dockInRangeStationId === station.data?.stationId;
    // A destination the pilot chose keeps its arrow through a hull-hit fight; an unchosen
    // station suggestion still yields. An urgent law notice yields only to an explicit target.
    const chosenStation = !!station && (
      (view.offer?.station === station && view.offer.chosen === true)
      || (view.waypoint != null && view.waypoint === state.nav?.waypoint)
      || state.player?.targetId === station.id
    );
    const fightHidesStation = !!station
      && root.getAttribute('data-hud-attention') === 'fight' && !chosenStation;
    const lawHidesStation = !!station && urgentLaw() && state.player?.targetId !== station.id;
    if (!goal || !pilot || !helpers.worldToScreen || hudLeanView.swarmGlass || dockHandoff
      || fightHidesStation || lawHidesStation) {
      setDisplay(arrow, false);
      lastObjectiveMarkerText = '';
      lastObjectiveSig = null;
      return;
    }
    // The objective is the gate the live stop no longer fits before: the arrow turns red.
    const goalOverrun = overrunId != null && (station?.id === overrunId
      || (overrunPos && goal.pos && Math.hypot(overrunPos.x - goal.pos.x, overrunPos.z - goal.pos.z) <= 80));
    setClass(arrow, 'sf-objarrow--overrun', !!goalOverrun);
    const wp = goal.pos;
    const label = waypoint.label || waypoint.reason || waypoint.sectorName || 'Waypoint';
    const travel = goal.travel;
    const bearingOnly = !!station && (trackerOwnsGoal || (goal === view.berth && !!view.offer));
    objectiveProjectionWorld.x = wp.x;
    objectiveProjectionWorld.y = station?.pos.y || 0;
    objectiveProjectionWorld.z = wp.z;
    const proj = projections.project(objectiveProjectionWorld, objectiveProjectionScreen);
    if (!proj) { setDisplay(arrow, false); return; }
    if (station && proj.onScreen) {
      const ship = projections.project(presentedEntityAnchor(pilot) || pilot.pos, guidanceShipScreen, pilot);
      if (ship?.onScreen && Math.hypot(proj.x - ship.x, proj.y - ship.y) < 36) {
        setDisplay(arrow, false);
        return;
      }
    }
    const fight = fightGlassOn(state, root);
    const objectiveSig = view.key + '|' + travel.distanceText + '|' + travel.etaText + '|' + bearingOnly + '|' + fight;
    if (objectiveSig !== lastObjectiveSig) {
      lastObjectiveSig = objectiveSig;
      setTitle(arrow, label);
      setAttr(arrow, 'aria-label', objectiveMarkerAria(state, label, travel, fight));
      setStyle(arrowLabel, 'display', bearingOnly ? 'none' : '');
      const markerText = bearingOnly ? '' : objectiveMarkerLine(state, label, travel, goalParts);
      // In a fight the arrow shows the goal's name only; shownMarkerText carries that
      // choice into the repaint guard so entering/leaving a fight repaints at once.
      const shownMarkerText = fight && markerText ? (goalParts.name || markerText) : markerText;
      if (shownMarkerText !== lastObjectiveMarkerText) {
        setText(goalName, bearingOnly ? '' : goalParts.name);
        setText(goalReadings, bearingOnly || fight ? '' : goalParts.readings);
        if (!bearingOnly && !fight) applyDistanceSpeech(arrowLabel, travel.distanceText);
        lastObjectiveMarkerText = shownMarkerText;
        remeasureGoalLabel();
      }
    }
    const w = window.innerWidth, h = window.innerHeight;
    // Mode stability: on-screen and edge render entirely different glyph shapes (diamond vs
    // chevron), so a waypoint projecting at the frustum margin swapped them frame-to-frame while
    // turning. A mode change must be wanted three frames in a row before it is believed.
    const wantOnscreen = !!proj.onScreen;
    if (_objarrowOnscreen == null) _objarrowOnscreen = wantOnscreen;
    if (wantOnscreen === _objarrowOnscreen) {
      _objarrowModeStreak = 0;
      _objarrowModeWanted = null;
    } else {
      if (_objarrowModeWanted !== wantOnscreen) {
        _objarrowModeWanted = wantOnscreen;
        _objarrowModeStreak = 0;
      }
      _objarrowModeStreak += 1;
      if (_objarrowModeStreak >= 3) {
        _objarrowOnscreen = wantOnscreen;
        _objarrowModeStreak = 0;
        _objarrowModeWanted = null;
      }
    }
    if (_objarrowOnscreen) {
      const x = Math.max(18, Math.min(w - 18, proj.x));
      const y = Math.max(18, Math.min(h - 18, proj.y));
      setClass(arrow, 'sf-objarrow--onscreen', true);
      setClass(arrow, 'sf-objarrow--edge', false);
      setClass(arrow, 'sf-objarrow--compact', true);
      setDataEdge(arrow, x > w * 0.62 ? 'right' : (y < 62 ? 'top' : 'left'));
      // The first Rope: its key rides on the rock it takes, for whichever device is in the hand.
      setAttr(arrow, 'data-key', waypoint.markerId === 'onboarding:tether' && !state.player?.tether?.active
        && getPromptDevice() !== 'touch' ? taughtLatchKey(state) || '' : '');
      setArrowAngle(arrow, null);
      setStyle(arrow, 'transform', `translate3d(${x}px,${y}px,0)`);
      setDisplay(arrow, true);
      return;
    }
    const basePlacement = resolveFlightEdgePlacement(w, h, proj, 34, objectiveEdgeBase)
      || resolveObjectiveEdgePlacement(w, h, pilot, wp, 34, objectiveEdgeBase);
    if (!basePlacement) {
      setDisplay(arrow, false);
      return;
    }
    objectiveEdgeRecord.x = basePlacement.x;
    objectiveEdgeRecord.y = basePlacement.y;
    objectiveEdgeRecord.edge = basePlacement.edge;
    objectiveEdgeRecord.angleRad = basePlacement.angleRad;
    const edgePlacement = objectiveEdgeRecord;
    setClass(arrow, 'sf-objarrow--edge', true);
    setClass(arrow, 'sf-objarrow--onscreen', false);
    // A named berth already has its reading on the tracker or the helm.
    seatEdgeMarker(edgePlacement, lastObjectiveMarkerText, false);
    setClass(arrow, 'sf-objarrow--compact', bearingOnly);
    setDataEdge(arrow, edgePlacement.edge);
    setArrowAngle(arrow, edgePlacement.angleRad);
    setDisplay(arrow, true);
    setStyle(arrow, 'transform', `translate3d(${edgePlacement.x}px,${edgePlacement.y}px,0)`);
  }

  // A settled layout change re-seats the edge strip without waiting for the next flight frame.
  // The ui-bench stills mount the HUD and stop ticking once their own setup frames end, so the
  // post-layout geometry callback is the one chance to paint the marker against the final panels.
  function reseatGoalMarkerForLayout() {
    if (!lastObjectiveSig) return;
    if (!arrow || arrow.style.display === 'none') return;
    if (!arrow.classList.contains('sf-objarrow--edge')) return;
    objectiveEdgeRecord.x = objectiveEdgeBase.x;
    objectiveEdgeRecord.y = objectiveEdgeBase.y;
    objectiveEdgeRecord.edge = objectiveEdgeBase.edge;
    objectiveEdgeRecord.angleRad = objectiveEdgeBase.angleRad;
    seatEdgeMarker(objectiveEdgeRecord, lastObjectiveMarkerText, false);
    setDataEdge(arrow, objectiveEdgeRecord.edge);
    setArrowAngle(arrow, objectiveEdgeRecord.angleRad);
    setStyle(arrow, 'transform', `translate3d(${objectiveEdgeRecord.x}px,${objectiveEdgeRecord.y}px,0)`);
  }

  // Both bearings keep the true angle while the glyph and caption clear the same live panels.
  function seatEdgeMarker(marker, text, selected) {
    const w = window.innerWidth, h = window.innerHeight;
    const boxes = objectiveEdgeObstacles();
    const { left, right } = boxes;
    const rail = boxes.orrery || boxes.rail;
    if (!selected) {
      // The goal strip is laid out against the screen edge minus every fixed HUD panel. Its own
      // row (below) still yields to transient overlays such as a decision card or touch controls.
      const labelBox = geometry.rect(arrowLabel);
      placeGoalEdgeMarker(marker, text, w, h, boxes.panels || [], labelBox);
      const transient = (getFlightTextObstacles() || []).filter((obstacle) =>
        obstacle && (obstacle.owner === 'touch-control' || obstacle.owner === 'swarm-callout'
          || obstacle.owner === 'decision'));
      avoidSelectedTargetObstacles(marker, text, transient, h, null, null,
        Math.min(GOAL_EDGE_LABEL_MAX_WIDTH, w - 80), labelBox);
      return;
    }
    if (rail && marker.x < rail.right && marker.y > rail.top - 16) {
      if (marker.edge === 'bottom') marker.x = rail.right + 18;
      else marker.y = rail.top - 32;
    } else if (left && marker.x < left.right && marker.y > left.top - 14 && marker.y < left.bottom + 14) {
      marker.x = left.right + 18;
    } else if (right && marker.x > right.left && marker.y > right.top - 14 && marker.y < right.bottom + 14) {
      marker.x = right.left - 18;
    }
    if (selected) clampSelectedTargetMarkerY(marker, h);
    const inset = Math.max(0, (w - h * 16 / 9) / 2);
    if (inset) marker.x = Math.min(Math.max(marker.x, inset + 34), w - inset - 34);
    const maxWidth = Math.min(selected ? TARGET_EDGE_LABEL_MAX_WIDTH : GOAL_EDGE_LABEL_MAX_WIDTH, w - 80);
    if (marker.edge === 'top' || marker.edge === 'bottom') {
      const half = maxWidth / 2;
      // A top caption extends left of the glyph. Keep its full width alongside the tracker.
      const minX = marker.edge === 'top' && left ? left.right + half + 4 : half;
      marker.x = Math.min(Math.max(minX, marker.x), w - half - 16);
    }
    avoidSelectedTargetObstacles(marker, text, getFlightTextObstacles(), h, right, rail, maxWidth);
  }

  // Plate boxes for the objective edge arrow. Layout is stable across settled flight; only
  // refresh on first edge use, resize, or an explicit HUD layout bump — never a 500 ms timer
  // (that forced sync layout on soft-GPU every half-second while the arrow rode an edge).
  const objectiveEdgeBoxes = {
    stale: true,
    left: null,
    right: null,
    rightEl: rightDock,
    rail: null,
    railEl: null,
    orrery: null,
    orreryEl: null,
    utility: null,
    roster: null,
    minimap: null,
    panels: [],
  };
  function plateBox(el) {
    if (!el || !el.isConnected) return null;
    const box = readReceiptRect(el);
    return box && box.width > 0 && box.height > 0 ? box : null;
  }
  function invalidateObjectiveEdgeBoxes() {
    // Invalidate derived placements only. The geometry owner handles observer delivery and
    // viewport resize. Explicit layout changes request a fresh measurement separately.
    objectiveEdgeBoxes.stale = true;
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    flightTextObstacleGeomStale = true;
    alertLanePlacementStale = true;
    if (typeof placeAlertLaneInSafeBands === 'function') {
      placeAlertLaneInSafeBands._lastSig = '';
      placeAlertLaneInSafeBands._lastAt = -Infinity;
      placeAlertLaneInSafeBands._quickSig = '';
      placeAlertLaneInSafeBands._quickAt = -Infinity;
    }
    if (typeof freeOverlayBands === 'function') {
      freeOverlayBands._staticCache = null;
      freeOverlayBands._swarmCache = null;
      freeOverlayBands._dynCache = null;
      freeOverlayBands._liveCache = null;
    }
    if (typeof refreshFlightTextObstacleSnapshot === 'function') {
      refreshFlightTextObstacleSnapshot._rootCache = null;
    }
    if (typeof responsiveOverlayObstacles === 'function') {
      responsiveOverlayObstacles._cache = null;
    }
  }
  function invalidateTransientOverlayGeometry() {
    // A fixed callout appearing/moving cannot change the structural HUD plates. Keep their
    // settled boxes, but place new text/alerts in the same pre-paint turn as before.
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    alertLanePlacementStale = true;
    invalidateReceiptLane();
  }
  function invalidateAndPlaceHudOverlays() {
    invalidateObjectiveEdgeBoxes();
    invalidateReceiptLane(true, { layout: true });
  }
  let lastRightDockLeft = '';
  function objectiveEdgeObstacles() {
    if (!objectiveEdgeBoxes.stale) return objectiveEdgeBoxes;
    objectiveEdgeBoxes.stale = false;
    // The left obstacle is the live context strip (mission tracker + nav readout + comms), not
    // the retired leftStack — under ORRERY that column stays mounted but hidden, which is why the
    // box was nulled and edge chevrons landed on the strip's text (D240). An empty strip collapses
    // to display:none, so plateBox returns null and nothing is reserved.
    objectiveEdgeBoxes.left = plateBox(leftContext);
    objectiveEdgeBoxes.right = plateBox(rightDock);
    // Caption/receipt placement shares this geometry snapshot. The rail and dock only need to be
    // read when the HUD layout changes, not on every slow presentation frame.
    const railEl = root.querySelector('.orr-hud-cluster .orr-cluster');
    objectiveEdgeBoxes.railEl = railEl;
    const orreryEl = orreryCluster ? orreryCluster.host.querySelector('.orr-cluster') : null;
    objectiveEdgeBoxes.orreryEl = orreryEl;
    objectiveEdgeBoxes.orrery = orreryCluster ? plateBox(orreryEl) : null;
    objectiveEdgeBoxes.rail = railEl === orreryEl ? objectiveEdgeBoxes.orrery : plateBox(railEl);
    // Fixed HUD panels on an edge reserve their live boxes for the edge-marker layout. The utility
    // row only counts while it is actually painted; on small windows its chips sit on the comms
    // tape, which is already part of the left context strip.
    objectiveEdgeBoxes.utility = utilityRow && utilityRow.style.display !== 'none'
      && visorUtilityRowShown(document, typeof window !== 'undefined' ? window : null)
      ? plateBox(utilityRow) : null;
    objectiveEdgeBoxes.roster = plateBox(elOverview);
    objectiveEdgeBoxes.minimap = minimap ? plateBox(minimap.el) : null;
    const panels = [];
    const addPanel = (kind, box) => {
      if (!box || !(box.width > 0) || !(box.height > 0)) return;
      panels.push({ kind, left: box.left, top: box.top, right: box.right, bottom: box.bottom,
        width: box.width, height: box.height });
    };
    addPanel('objective', objectiveEdgeBoxes.left);
    addPanel('utility', objectiveEdgeBoxes.utility);
    addPanel('roster', objectiveEdgeBoxes.roster);
    addPanel('minimap', objectiveEdgeBoxes.minimap);
    addPanel('dock', objectiveEdgeBoxes.right);
    if (railEl === orreryEl) addPanel('cluster', objectiveEdgeBoxes.rail);
    else {
      addPanel('cluster', objectiveEdgeBoxes.orrery);
      addPanel('cluster', objectiveEdgeBoxes.rail);
    }
    objectiveEdgeBoxes.panels = panels;
    // Finish the read batch before publishing a CSS variable that can dirty the HUD subtree.
    // The prompt deck anchors its right edge to this var (styles/prompt-deck.css): measured here so
    // decisions sit left of the dock column instead of growing over the target card. The dock's
    // left edge only moves with the layout step, which is exactly this box's stale lifecycle.
    if (objectiveEdgeBoxes.right && typeof document !== 'undefined'
      && document.documentElement && document.documentElement.style
      && typeof document.documentElement.style.setProperty === 'function') {
      const value = `${Math.round(objectiveEdgeBoxes.right.left)}px`;
      const style = document.documentElement.style;
      if (lastRightDockLeft !== value) {
        lastRightDockLeft = value;
        style.setProperty('--sf-rightdock-left', value);
      }
    }
    return objectiveEdgeBoxes;
  }
  // Other persistent UI owners may register a short-lived flight caption. Keep those captions in
  // this HUD's existing safe-band allocator so they share the same measured layout and cache as
  // receipts and presentation captions.
  const externalFlightCaptions = new Set();
  const externalCaptionOpacity = new Map();
  const yieldedFlightVisuals = new Map();
  function restoreYieldedFlightVisuals() {
    for (const [el, visibility] of yieldedFlightVisuals) el.style.visibility = visibility;
    yieldedFlightVisuals.clear();
  }
  function yieldFlightVisual(el) {
    if (!el?.style || yieldedFlightVisuals.has(el)) return;
    yieldedFlightVisuals.set(el, el.style.visibility || '');
    el.style.visibility = 'hidden';
  }
  const flightTextObstacleCache = createFlightTextObstacleCache();
  let externalCaptionsStale = true;
  // Receipt churn can invalidate the obstacle set many times per second and each
  // snapshot re-measures the whole DOM. A 100 ms floor bounds the layout storm and the
  // callers run every frame, so convergence needs no timer — the next call after the
  // floor republishes. Geometry-moving invalidations (receipt lane, edge plates) also
  // raise flightTextObstacleGeomStale so an unchanged member set still re-measures.
  const FLIGHT_TEXT_OBSTACLE_MIN_MS = 100;
  let flightTextObstacleSnapshotAt = -Infinity;
  let flightTextObstaclesStale = true;
  let flightTextObstacleGeomStale = true;
  let flightTextObstacleMembers = null;
  let alertLanePlacementStale = true;
  let alertLanePlacementActive = false;
  let alertLaneOriginalStyle = null;
  let lastReceiptObstacle = null;
  let lastCaptionObstacleVisible = null;

  function refreshFlightTextObstacleSnapshot(receiptCards = null) {
    if (!flightTextObstaclesStale) return;
    const nowMs = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
      ? performance.now() : Date.now();
    const sinceLast = nowMs - flightTextObstacleSnapshotAt;
    if (sinceLast < FLIGHT_TEXT_OBSTACLE_MIN_MS) return;
    const measured = objectiveEdgeObstacles();
    // Phase 1 — membership. The same cheap filters add() applies before its expensive reads
    // decide the candidate set. If the set (identity, class, inline visibility signature)
    // is unchanged and no geometry invalidation landed, the published snapshot is still
    // right: skip every computed-style and rectangle read.
    const candidates = [];
    const seen = new Set();
    const consider = (owner, el, cachedRect = null) => {
      if (!el || seen.has(el) || el.isConnected === false || el.hidden || el.style?.display === 'none') return;
      const enteringOverlay = (owner === 'receipt' && el.classList?.contains('sf-toast')
        && !el.classList.contains('sf-toast--out'))
        || (owner === 'caption' && el.classList?.contains('sf-caption')
          && el.classList.contains('show'));
      if (el.style?.visibility === 'hidden' || el.style?.visibility === 'collapse'
        || (!enteringOverlay && Number.parseFloat(el.style?.opacity) === 0)) return;
      seen.add(el);
      candidates.push({ owner, el, cachedRect,
        sig: `${el.getAttribute?.('class') ?? ''}|${el.style?.display ?? ''}|${el.style?.visibility ?? ''}|${el.style?.opacity ?? ''}` });
    };
    consider('objective', leftContext, measured.left);
    consider('utility', utilityRow);
    // The stage seats decisions beside #hud. Observe swaps and wrapping on the same deck,
    // and publish the full stack (including the last numbered reply) to the edge solvers.
    consider('decision', decisionDeckElement());
    consider('radar', rightDock, measured.right);
    consider('hud-rail', measured.railEl, measured.rail);
    consider('orrery', measured.orreryEl, measured.orrery);
    const rootGroups = [
      ['objective-text', '.sf-mt-obj, .sf-nav-label, .sf-commtape'],
      ['vitals', '.sf-vitals, .sf-status'],
      ['flight-control', '.sf-command-deck, .sf-dock-prompt, .sf-tell.is-on, #sf-tutorial-flight-card'],
      ['caption', '.sf-caption.show'],
    ];
    const canCacheSnap = typeof receiptGeometryRects === 'object' && receiptGeometryRects
      && typeof performance !== 'undefined';
    let cachedSnap = canCacheSnap && refreshFlightTextObstacleSnapshot._rootCache
      && refreshFlightTextObstacleSnapshot._rootCache.root === root
      && (nowMs - refreshFlightTextObstacleSnapshot._rootCache.at < 100)
      ? refreshFlightTextObstacleSnapshot._rootCache : null;
    if (!cachedSnap) {
      const groups = rootGroups.map(([owner, selector]) => [owner, Array.from(queryReceiptGeometry(root, selector))]);
      const stunt = Array.from(queryReceiptGeometry(document, '.sf-stuntcall:not([hidden])'));
      cachedSnap = { root, at: nowMs, groups, stunt };
      if (canCacheSnap) refreshFlightTextObstacleSnapshot._rootCache = cachedSnap;
    }
    for (const [owner, els] of cachedSnap.groups) {
      for (const el of els) consider(owner, el);
    }
    consider('caption', caption);
    // Toasts have a single mount. The placement flush already has its current membership;
    // a doctrine tell outside that flush still reads the mounted lane directly.
    const cards = receiptCards ?? liveToastEls();
    for (const el of cards) consider('receipt', el);
    const snapAlertsHost = (typeof alertsEl !== 'undefined' && alertsEl) || document.getElementById?.('alerts') || null;
    if (typeof alertsEl !== 'undefined' && !alertsEl && snapAlertsHost) alertsEl = snapAlertsHost;
    const snapHasAlerts = !snapAlertsHost || (snapAlertsHost.childElementCount ?? snapAlertsHost.children?.length ?? 1) > 0;
    if (snapHasAlerts) {
      const alertEls = liveAlertEls(snapAlertsHost);
      for (const el of alertEls) consider('alert', el);
    }
    for (const el of cachedSnap.stunt) consider('stunt', el);
    if (state.run?.ruleset === 'swarm') {
      // Reuse the band solver's owner query. Children can turn over or move inside the same
      // column without replacing its element; take their current visibility and geometry.
      const callouts = queryReceiptGeometry(document, '.sf-crun, .sf-sj__col');
      for (const el of callouts) {
        if (el.matches('.sf-sj__col')) {
          for (const child of el.children) if (!child.hidden) consider('swarm-callout', child);
        } else consider('swarm-callout', el);
      }
      const swhudEl = typeof document.getElementById === 'function' ? document.getElementById('sf-swhud') : null;
      if (swhudEl && !swhudEl.hidden && Array.isArray(swhudEl._sfObstacles)) {
        for (const el of swhudEl._sfObstacles) if (el && !el.hidden) consider('swarm-callout', el);
      }
    }
    for (const el of externalFlightCaptions) consider('flight-caption', el);
    for (const el of responsiveOverlayObstacles()) {
      consider(el.closest?.('#sf-touch-overlay') ? 'touch-control' : 'responsive-overlay', el);
    }
    if (!flightTextObstacleGeomStale && membersUnchanged(flightTextObstacleMembers, candidates)) {
      flightTextObstaclesStale = false;
      flightTextObstacleSnapshotAt = nowMs;
      return;
    }
    // Phase 2 — the reads, only when membership or geometry actually changed.
    const entries = [];
    for (const { owner, el, cachedRect } of candidates) {
      const enteringOverlay = (owner === 'receipt' && el.classList?.contains('sf-toast')
        && !el.classList.contains('sf-toast--out'))
        || (owner === 'caption' && el.classList?.contains('sf-caption')
          && el.classList.contains('show'));
      // Computed-style words come from the geometry cache (read where layout is already clean).
      const style = geometry.style(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse'
        || (!enteringOverlay && Number.parseFloat(style.opacity) === 0))) continue;
      // The dock alert's legacy readout writer runs after allocation and owns its fixed box.
      const rect = cachedRect || (owner === 'alert' || owner === 'utility' ? geometry.rect(el) : readReceiptRect(el));
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) continue;
      entries.push({ owner, rect });
    }

    flightTextObstacleCache.publish(entries);
    flightTextObstacleMembers = candidates;
    flightTextObstacleSnapshotAt = nowMs;
    flightTextObstaclesStale = false;
    flightTextObstacleGeomStale = false;
  }

  function getFlightTextObstacles() {
    return flightTextObstacleCache.read();
  }
  function membersUnchanged(prev, next) {
    if (!prev || prev.length !== next.length) return false;
    for (let i = 0; i < next.length; i++) {
      const a = prev[i], b = next[i];
      if (a.el !== b.el || a.owner !== b.owner || a.sig !== b.sig) return false;
    }
    return true;
  }
  let observedDecisionDeck = null;
  let overlayLayoutObserver = null;
  const responsiveOverlayElements = new Set();
  let touchOverlayOwner = null;
  let touchOverlayObserver = null;
  if (typeof ResizeObserver === 'function') {
    overlayLayoutObserver = new ResizeObserver(entries => {
      if (observedDecisionDeck && entries.some(entry => entry.target === observedDecisionDeck)) {
        markClipCache.deck.el = null;
      }
      if (entries.length && entries.every(entry => externalFlightCaptions.has(entry.target))) {
        invalidateTransientOverlayGeometry();
      } else invalidateAndPlaceHudOverlays();
    });
    // The permanent plates belong to the same observer that measures them. The separate
    // observer above only watches dynamic mounts with their own placement lifecycles.
    for (const el of [leftContext, rightDock, utilityRow, elOverview, minimap?.el, orreryClusterEl]) {
      if (el) geometry.rect(el);
    }
    hudUnsubscribers.push(() => overlayLayoutObserver?.disconnect());
  }
  on('hud:layoutChanged', invalidateAndPlaceHudOverlays);
  on('settings:changed', () => {
    remeasureGoalLabel();
    invalidateAndPlaceHudOverlays();
  });
  hudUnsubscribers.push(() => {
    touchOverlayObserver?.disconnect();
    responsiveOverlayElements.clear();
  });

  function responsiveOverlayObstacles() {
    // The touch HUD is a body sibling, not a child of #hud. Reserve its actual rendered
    // instruments rather than the desktop vitals rectangle that mobile flight replaces.
    if (receiptGeometryRects?.resp) return receiptGeometryRects.resp;
    const canCacheResp = typeof receiptGeometryRects === 'object' && receiptGeometryRects
      && typeof performance !== 'undefined';
    const respNowMs = canCacheResp ? (typeof performance.now === 'function' ? performance.now() : Date.now()) : 0;
    if (canCacheResp && responsiveOverlayObstacles._cache && responsiveOverlayObstacles._cache.root === root
        && respNowMs - responsiveOverlayObstacles._cache.at < 250) {
      receiptGeometryRects.resp = responsiveOverlayObstacles._cache.els;
      return responsiveOverlayObstacles._cache.els;
    }
    const touch = document.getElementById('sf-touch-overlay');
    if (touch !== touchOverlayOwner) {
      touchOverlayObserver?.disconnect();
      touchOverlayOwner = touch;
      if (touch && typeof MutationObserver === 'function') {
        touchOverlayObserver = new MutationObserver(invalidateAndPlaceHudOverlays);
        // Handedness/scale can move controls without resizing them. Only configuration
        // attributes change placement; observing live readings would invalidate every frame.
        touchOverlayObserver.observe(touch, {
          attributes: true, attributeFilter: ['data-layout', 'data-lefty', 'style'],
        });
      }
    }
    const elements = [
      ...queryReceiptGeometry(root, '#race-tape'),
      ...queryReceiptGeometry(root, '#race-tape[data-options-open="true"] .race-tape-actions, .sf-mt-details:not([hidden])'),
      ...touchOverlayAvoidEls(touch),
    ];
    const elementSet = new Set(elements);
    for (const el of responsiveOverlayElements) {
      if (!elementSet.has(el)) {
        overlayLayoutObserver?.unobserve(el);
        responsiveOverlayElements.delete(el);
      }
    }
    for (const el of elements) {
      if (!responsiveOverlayElements.has(el)) {
        responsiveOverlayElements.add(el);
        overlayLayoutObserver?.observe(el);
      }
    }
    if (receiptGeometryRects) receiptGeometryRects.resp = elements;
    if (canCacheResp) responsiveOverlayObstacles._cache = { root, at: respNowMs, els: elements };
    return elements;
  }

  // Both roots are static index.html markup: resolve each once, retrying only while absent.
  let toastsLaneEl = null;
  let alertsEl = null;
  let trackedDockCue = null;
  let alertLaneObserver = null;
  function cleanupAlertLanePlacement() {
    alertLaneObserver?.disconnect();
    if (alertLanePlacementActive) restoreAlertLanePlacement(alertsEl);
  }
  hudUnsubscribers.push(cleanupAlertLanePlacement);
  function overlaySafeSlot(layout, w, h) {
    const safe = layout && layout.centerSafe;
    const measured = objectiveEdgeObstacles();
    const rail = measured.rail;
    const dock = measured.right;
    const railVisible = rail && rail.width > 0 && rail.height > 0;
    const dockVisible = dock && dock.width > 0 && dock.height > 0;
    if (w > 760 && h <= 500 && layout?.safe) {
      // In short mobile landscape the camera/Circuits key occupies the top row beside
      // the status strip. Use the actual gap to its right and before the radar as one
      // text column; a full-width band makes that key and the radar block every row.
      const mobileFlight = document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1';
      if (!mobileFlight && document.body?.classList?.contains('sf-swarm-flight')) {
        const centre = plateBox(swarmColumnElement());
        const moment = plateBox(keptEl(keptEl(document, '#sf-stage-banner'), '.sf-discovery-plate__frame')?.parentElement);
        const left = Math.max(w * .68, (centre?.right || 0) + 12, (moment?.right || 0) + 12);
        const right = layout.safe.right - 12;
        if (right - left >= 200) return { x: left, width: right - left, wide: false };
      }
      const cameraKey = mobileFlight ? plateBox(keptEl(keptEl(document, '#race-tape'), '.race-tape-options-trigger')) : null;
      if (cameraKey && cameraKey.top < h / 3 && dockVisible) {
        const left = Math.max(layout.safe.left + 12, cameraKey.right + 8, railVisible ? rail.right + 12 : 0);
        const right = Math.min(layout.safe.right - 12, dock.left - 8);
        if (right - left >= 200) return { x: left, width: right - left, wide: false };
      }
      const left = Math.max(layout.safe.left + 12, railVisible ? rail.right + 12 : layout.safe.left + 12);
      // The right dock is tall on desktop but may sit above the actual caption/receipt band in
      // compact landscape. Let vertical obstacle measurement reserve only the rows it occupies.
      const right = layout.safe.right - 12;
      if (right - left >= 160) {
        const captionWidth = Math.max(160, Math.min(320, Math.round((railVisible ? rail.width : w * 0.42) - 24)));
        return { x: left, width: right - left, wide: false,
          captionSlot: { x: 12, width: Math.min(captionWidth, w - 24), wide: false } };
      }
    }
    // A live Swarm / Gauntlet round: the voice line takes the lane to the right of the round panel
    // (top-left), up to the right dock; the vertical bands then step it clear of the centre column
    // and the receipts. A boss line wraps inside this lane instead of running under the panel.
    if (w > 760 && h > 500 && layout?.safe && document.body?.classList?.contains('sf-run-flight')
      && document.documentElement?.getAttribute?.('data-sf-mobile-flight') !== '1') {
      const panel = plateBox(roundPanelElement());
      const left = Math.max(layout.safe.left + 12, panel ? panel.right + 12 : 0);
      const right = Math.min(layout.safe.right - 12, dockVisible ? dock.left - 12 : Infinity);
      if (right - left >= 240) return { x: left, width: Math.min(right - left, 640), wide: false };
    }
    if (w > 1180 && safe && safe.width >= 180) {
      const left = Math.max(safe.x, railVisible ? rail.right + 12 : safe.x);
      const right = Math.min(safe.x + safe.width, dockVisible ? dock.left - 12 : safe.x + safe.width);
      if (right - left >= 180) {
        return { x: left, width: right - left, wide: true };
      }
    }
    if (safe && safe.width >= 140 && h <= 620) {
      const x = safe.x;
      const width = safe.width;
      if (width >= 140) return { x, width, wide: false };
    }
    // In portrait the canonical center-safe column collapses between the corner instruments.
    // Use the full inset playfield above the dock/objective instead; those lower instruments
    // remain clear even when long copy wraps or several receipts are present.
    const x = (layout?.safe?.left || 0) + 12;
    const width = Math.max(160, (layout?.safe?.width || w) - 24);
    const slot = { x, width: Math.min(width, w - x - 12), wide: false };
    const thumb = plateBox(keptEl(document.getElementById('sf-touch-overlay'), '.mf-buttons'));
    if (w <= 760 && h > w && thumb) {
      // Use the lane opposite the actual thumb cluster, including left-handed layouts.
      // Full-width bands cannot fit a discovery between the portrait radar and touch keys.
      const left = thumb.left + thumb.width / 2 > w / 2 ? x : thumb.right + 8;
      const right = thumb.left + thumb.width / 2 > w / 2 ? thumb.left - 8 : x + slot.width;
      if (right - left >= 80) slot.captionSlot = { x: left, width: right - left, wide: false };
    }
    return slot;
  }
  // Diagnostic comparison is local to this HUD. Geometry never survives a flush. Out-of-flow
  // overlay writes invalidate their own tree, retaining unrelated settled obstacle measurements.
  let receiptGeometryRects = null;
  function queryReceiptGeometry(scope, selector) {
    if (!receiptGeometryRects) return keptGeometryQuery(scope, selector);
    const queries = receiptGeometryRects.q || (receiptGeometryRects.q = new Map());
    let hit = queries.get(selector);
    if (!hit) {
      queries.set(selector, hit = Array.from(keptGeometryQuery(scope, selector)));
    }
    return hit;
  }

  // Pattern 2 (HUD-FRAME-BREADTH): a mounted panel is
  // found once and kept while every member stays connected — the placement flush re-measures
  // element geometry anyway, so only identity has to stay fresh. Membership changes arrive
  // through the same invalidations geometry already obeys (staleKeptQueries below rides them);
  // a list that found nothing re-asks within a few hundred ms so a late mount still lands.
  const KEPT_REFIND_MS = 400;
  const KEPT_EMPTY = Object.freeze([]);
  const keptQueryScopes = new Map(); // scope (document/element) -> Map<selector, {els, stale, at}>
  function staleKeptQueries() {
    for (const bySel of keptQueryScopes.values()) {
      for (const entry of bySel.values()) entry.stale = true;
    }
  }
  // A one-class selector rides the browser's live class list instead: no selector run at all,
  // and an absent panel that mounts later is simply there on the next read.
  // A comma list of bare classes ('.sf-vitals, .sf-status') is the union of those live lists.
  const KEPT_CLASS_LIST = /^\s*\.[A-Za-z0-9_-]+(\s*,\s*\.[A-Za-z0-9_-]+)*\s*$/;
  function keptLiveClassList(scope, bySel, selector) {
    let entry = bySel.get(selector);
    if (!entry || !entry.lives) {
      const lives = selector.split(',').map((part) => scope.getElementsByClassName(part.trim().slice(1)));
      entry = { lives, raw: [], els: KEPT_EMPTY, stale: true, at: 0 };
      bySel.set(selector, entry);
    }
    const lives = entry.lives;
    const raw = entry.raw;
    let same = !entry.stale;
    let n = 0;
    for (let l = 0; same && l < lives.length; l++) {
      const live = lives[l];
      for (let i = 0; same && i < live.length; i++, n++) if (live[i] !== raw[n]) same = false;
    }
    if (same && n !== raw.length) same = false;
    if (!same) {
      raw.length = 0;
      const els = [];
      for (const live of lives) {
        for (let i = 0; i < live.length; i++) {
          raw.push(live[i]);
          if (!els.includes(live[i])) els.push(live[i]);
        }
      }
      entry.els = els.length ? els : KEPT_EMPTY;
      entry.stale = false;
    }
    return entry.els;
  }
  function keptQueryList(scope, selector) {
    if (!scope || typeof scope.querySelectorAll !== 'function') return KEPT_EMPTY;
    let bySel = keptQueryScopes.get(scope);
    if (!bySel) keptQueryScopes.set(scope, bySel = new Map());
    if (typeof scope.getElementsByClassName === 'function' && KEPT_CLASS_LIST.test(selector)) {
      return keptLiveClassList(scope, bySel, selector);
    }
    const entry = bySel.get(selector);
    const nowMs = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now() : Date.now();
    if (entry && !entry.stale) {
      let refresh = entry.els.length === 0 && nowMs - entry.at > KEPT_REFIND_MS;
      if (!refresh) {
        for (let i = 0; i < entry.els.length; i++) {
          if (entry.els[i].isConnected === false) { refresh = true; break; }
        }
      }
      if (!refresh) return entry.els;
    }
    const els = Array.from(scope.querySelectorAll(selector));
    bySel.set(selector, { els, stale: false, at: nowMs });
    return els;
  }
  function keptEl(scope, selector) { return keptQueryList(scope, selector)[0] || null; }

  // Lane children are walked live rather than kept: membership changes every placement pass
  // and the walk itself is the cheap part (no selector matching).
  // Cards shown through the Stage door sit one level down, in the slot's .sf-stage__flow column
  // inside the lane (stage.js flowFor): #toasts > .sf-stage__flow > .sf-toast. A walk of the
  // lane's own children alone found no receipts in the live game, so the solver never seated
  // the lane and its default spot printed the cards over the instrument cluster.
  function liveLaneChildren(host, cls, rejectCls, out = [], depth = 0) {
    const kids = host && host.children;
    if (kids) {
      for (let i = 0; i < kids.length; i++) {
        const el = kids[i];
        const list = el.classList;
        if (!list) continue;
        if (list.contains(cls)) {
          if (!(rejectCls && list.contains(rejectCls))) out.push(el);
        } else if (depth === 0 && list.contains('sf-stage__flow')) {
          liveLaneChildren(el, cls, rejectCls, out, 1);
        }
      }
    }
    return out;
  }
  // Allocation-free card signature for the lean context-row input: the same walk as
  // liveLaneChildren (lane children plus one level into the Stage's .sf-stage__flow column), so a
  // card mounted through the Stage door counts. Folds every card, the live ones (not fading out,
  // not hidden) and the Stage-framed ones into one number: an arrival, a departure, a fade-out or
  // a hide is a change on the context row's next tick.
  function laneCardSignature(host, cls, rejectCls, depth = 0) {
    const kids = host && host.children;
    let total = 0;
    let live = 0;
    let framed = 0;
    if (kids) {
      for (let i = 0; i < kids.length; i++) {
        const el = kids[i];
        const list = el.classList;
        if (!list) continue;
        if (list.contains(cls)) {
          total++;
          if (!(rejectCls && list.contains(rejectCls)) && !el.hidden
            && !(el.style && el.style.visibility === 'hidden')) live++;
          if (list.contains('sf-stage__item') && !el.hidden) framed++;
        } else if (list.contains('sf-stage__item')) {
          if (!el.hidden) framed++;
        } else if (depth === 0 && list.contains('sf-stage__flow')) {
          const inner = laneCardSignature(el, cls, rejectCls, 1);
          total += inner & 0xff;
          live += (inner >>> 8) & 0xff;
          framed += (inner >>> 16) & 0xff;
        }
      }
    }
    return (Math.min(total, 0xff)) | (Math.min(live, 0xff) << 8) | (Math.min(framed, 0xff) << 16);
  }
  function liveToastEls(host) {
    host = host || toastsLaneEl || (typeof document !== 'undefined' ? document.getElementById?.('toasts') : null);
    return liveLaneChildren(host, 'sf-toast', 'sf-toast--out');
  }
  function liveAlertEls(host) {
    host = host || (typeof alertsEl !== 'undefined' && alertsEl)
      || (typeof document !== 'undefined' ? document.getElementById?.('alerts') : null);
    return liveLaneChildren(host, 'sf-alert').filter((el) => !el.hidden);
  }
  // The Swarm callout column mounts and unmounts with rounds: keep it while connected and
  // re-ask at most every 250 ms while absent, the same contract as the round panel look-up.
  let swarmColumnEl = null;
  let swarmColQueriedAt = -Infinity;
  let swarmColumnList = null;
  function swarmColumnElement() {
    if (typeof document === 'undefined') return null;
    if (swarmColumnEl && swarmColumnEl.isConnected) return swarmColumnEl;
    if (!swarmColumnList && typeof document.getElementsByClassName === 'function') {
      swarmColumnList = document.getElementsByClassName('sf-sj__col');
    }
    if (swarmColumnList) return (swarmColumnEl = swarmColumnList[0] || null);
    const now = performance.now();
    if (now - swarmColQueriedAt < 250) return null;
    swarmColQueriedAt = now;
    swarmColumnEl = document.querySelector?.('.sf-sj__col') || null;
    return swarmColumnEl;
  }
  // Touch-overlay instruments: the mf-* selectors are all structural, so the kept lists filter
  // by the live hidden flag instead of re-matching :not([hidden]) every pass.
  function touchOverlayAvoidEls(touch) {
    if (!touch || typeof touch.querySelectorAll !== 'function') return KEPT_EMPTY;
    const out = [];
    for (const el of keptQueryList(touch, '.mf-status, .mf-pause, .mf-edge, .mf-buttons, .mf-dock')) out.push(el);
    for (const el of keptQueryList(touch, '.mf-ghost')) {
      if (el.hidden) continue;
      if (!el._sfAvoidKids) {
        el._sfAvoidKids = [el.querySelector('svg'), el.querySelector('.mf-ghost-label')].filter(Boolean);
      }
      for (const kid of el._sfAvoidKids) out.push(kid);
    }
    for (const el of keptQueryList(touch, '.mf-stick')) {
      if (el.hidden) continue;
      if (el._sfAvoidReadout === undefined) el._sfAvoidReadout = el.querySelector('.mf-readout');
      if (el._sfAvoidReadout) out.push(el._sfAvoidReadout);
    }
    for (const el of keptQueryList(touch, '.mf-caption')) if (!el.hidden) out.push(el);
    return out;
  }
  // Selector -> kept-list translation. State-bearing selectors (.is-on, .show, :not([hidden]))
  // become a kept structural list filtered by the live class/attribute at use time; lane child
  // lists are walked; the two lone panels keep their shared find-once handles.
  function keptGeometryQuery(scope, selector) {
    switch (selector) {
      case '.sf-tell.is-on':
        return keptQueryList(scope, '.sf-tell').filter((el) => el.classList.contains('is-on'));
      case '.sf-stuntcall:not([hidden])':
        return keptQueryList(scope, '.sf-stuntcall').filter((el) => !el.hidden);
      case '.sf-caption.show':
        return keptQueryList(scope, '.sf-caption').filter((el) => el.classList.contains('show'));
      case '.sf-caption.show, .sf-toast:not(.sf-toast--out)':
        return keptQueryList(scope, '.sf-caption')
          .filter((el) => el.classList.contains('show')).concat(liveToastEls());
      case '.sf-toast:not(.sf-toast--out)':
        return liveToastEls(scope === document ? null : scope);
      case '.sf-alert:not([hidden])':
      case '#alerts .sf-alert:not([hidden])':
        return liveAlertEls(selector.startsWith('#alerts') ? null : scope);
      case '.sf-crun, .sf-sj__col':
        return [roundPanelElement(), swarmColumnElement()].filter(Boolean);
      case '.sf-mt-details:not([hidden])':
        return keptQueryList(scope, '.sf-mt-details').filter((el) => !el.hidden);
      case '#race-tape[data-options-open="true"] .race-tape-actions, .sf-mt-details:not([hidden])': {
        const out = keptQueryList(scope, '.race-tape-actions')
          .filter((el) => el.closest('#race-tape')?.dataset?.optionsOpen === 'true');
        for (const el of keptQueryList(scope, '.sf-mt-details')) if (!el.hidden) out.push(el);
        return out;
      }
      case '.sf-command-deck, .sf-dock-prompt, .sf-tell.is-on, #sf-tutorial-flight-card':
        return keptQueryList(scope, '.sf-command-deck, .sf-dock-prompt, #sf-tutorial-flight-card')
          .concat(keptQueryList(scope, '.sf-tell').filter((el) => el.classList.contains('is-on')));
      default:
        return keptQueryList(scope, selector);
    }
  }
  function readReceiptRect(el, freshRect = null) {
    if (!el) return null;
    if (!receiptGeometryRects) return geometry.rect(el);
    if (!receiptGeometryRects.has(el)) {
      receiptGeometryRects.set(el, freshRect ?? geometry.rect(el));
      receiptGeometryRects.measured = true;
    }
    return receiptGeometryRects.get(el);
  }
  function setReceiptStyle(el, prop, value) {
    // Write through the binder (one style cache per property); the write itself is skipped
    // when the cached value already says this, and geometry is invalidated only on a change.
    const prev = el._sfStyle ? el._sfStyle[prop] : undefined;
    setStyle(el, prop, value);
    if (el._sfStyle[prop] === prev) return;
    // The write moved this plate: queue its re-read for the post-paint touched sweep.
    if (prop !== 'pointerEvents' && prop !== 'opacity') geometry.touch(el);
    if (prop !== 'pointerEvents' && prop !== 'opacity' && receiptGeometryRects) {
      // Only these absolute/fixed overlay roots are independent of sibling layout. Their
      // descendants (receipt/alert cards) and ancestors must still be measured after writes.
      const isolated = el === caption || el === toastsLaneEl || el === alertsEl
        || (externalFlightCaptions.has(el)
          && (el.style.position === 'absolute' || el.style.position === 'fixed'));
      receiptGeometryRects.bm = null;
      if (!isolated) receiptGeometryRects.clear();
      else for (const cached of receiptGeometryRects.keys()) {
        if (cached === el || el.contains?.(cached) || cached.contains?.(el)) {
          receiptGeometryRects.delete(cached);
        }
      }
    }
    el.style[prop] = value;
  }
  function freeOverlayBands(slot, h, layout, excludedElement = null, includeLiveCaptionsAndToasts = false, ignoreFlightGhost = false) {
    // Inside one flush the selector walks and the band solve are pure functions of the DOM and the
    // measured rects. Both memos live on the flush's rect Map; any geometry-changing write drops them.
    const flushCache = !(excludedElement instanceof Set)
      ? receiptGeometryRects : null;
    const memoKey = flushCache ? [slot.x, slot.width, h, includeLiveCaptionsAndToasts, ignoreFlightGhost,
      yieldedFlightVisuals.size, externalFlightCaptions.size] : null;
    if (flushCache && flushCache.bm) {
      const hit = flushCache.bm.find((m) => m.layout === layout && m.ex === excludedElement
        && m.key.every((v, n) => v === memoKey[n]));
      if (hit) return hit.bands.map((band) => ({ ...band }));
    }
    const measured = objectiveEdgeObstacles();
    const responsive = responsiveOverlayObstacles();
    const responsiveRects = new Map(responsive.map(el => [el, readReceiptRect(el)]));
    const hasTouchControls = responsive.some(el => el.closest?.('#sf-touch-overlay')
      && responsiveRects.get(el)?.width > 0 && responsiveRects.get(el)?.height > 0);
    const radarYielded = [...yieldedFlightVisuals.keys()].some(el => el.matches?.('.sf-radar-wrap'));
    const isExcluded = (el) => excludedElement instanceof Set ? excludedElement.has(el) : el === excludedElement;
    const swarmVisible = !!(document.body?.classList?.contains('sf-run-flight') || document.body?.classList?.contains('sf-swarm-flight') || document.body?.classList?.contains('sf-swarm-hud'));
    const canCacheBands = typeof receiptGeometryRects === 'object' && receiptGeometryRects
      && typeof performance !== 'undefined';
    const cacheNowMs = canCacheBands ? (typeof performance.now === 'function' ? performance.now() : Date.now()) : 0;
    let swarmCallouts;
    if (!swarmVisible) {
      swarmCallouts = [];
    } else if (canCacheBands && freeOverlayBands._swarmCache && cacheNowMs - freeOverlayBands._swarmCache.at < 100) {
      swarmCallouts = freeOverlayBands._swarmCache.els;
    } else {
      swarmCallouts = queryReceiptGeometry(document, '.sf-crun, .sf-sj__col');
      const swhudEl = typeof document.getElementById === 'function' ? document.getElementById('sf-swhud') : null;
      if (swhudEl && !swhudEl.hidden && Array.isArray(swhudEl._sfObstacles)) {
        swarmCallouts = [...swarmCallouts, ...swhudEl._sfObstacles.filter((el) => el && !el.hidden)];
      }
      if (canCacheBands) freeOverlayBands._swarmCache = { at: cacheNowMs, els: swarmCallouts };
    }
    const staticSelector = '.orr-hud-cluster .orr-cluster, .sf-rightdock, .sf-command-deck, .sf-nav-label, .sf-mt-obj, .sf-commtape, .sf-dock-prompt, #sf-prompt-deck, #sf-tutorial-flight-card';
    let staticEls;
    let hasOrrCluster;
    if (typeof performance !== 'undefined' && typeof receiptGeometryRects === 'object' && receiptGeometryRects) {
      const staticNowMs = canCacheBands ? cacheNowMs : (typeof performance.now === 'function' ? performance.now() : Date.now());
      const cachedStatic = freeOverlayBands._staticCache;
      if (cachedStatic && cachedStatic.root === root && staticNowMs - cachedStatic.at < 1000) {
        staticEls = cachedStatic.els;
        hasOrrCluster = cachedStatic.hasCluster;
      } else {
        staticEls = Array.from(keptQueryList(root, staticSelector));
        hasOrrCluster = !!keptEl(root, '.orr-hud-cluster .orr-cluster');
        freeOverlayBands._staticCache = { root, at: staticNowMs, els: staticEls, hasCluster: hasOrrCluster };
      }
    } else {
      staticEls = queryReceiptGeometry(root, staticSelector);
      hasOrrCluster = !!keptEl(root, '.orr-hud-cluster .orr-cluster');
    }
    let tellEls;
    let stuntEls;
    if (canCacheBands && freeOverlayBands._dynCache && freeOverlayBands._dynCache.root === root
        && cacheNowMs - freeOverlayBands._dynCache.at < 100) {
      tellEls = freeOverlayBands._dynCache.tells;
      stuntEls = freeOverlayBands._dynCache.stunt;
    } else {
      tellEls = queryReceiptGeometry(root, '.sf-tell.is-on');
      stuntEls = queryReceiptGeometry(document, '.sf-stuntcall:not([hidden])');
      if (canCacheBands) freeOverlayBands._dynCache = { root, at: cacheNowMs, tells: tellEls, stunt: stuntEls };
    }
    const alertsHost = (typeof alertsEl !== 'undefined' && alertsEl) || document.getElementById?.('alerts') || null;
    if (typeof alertsEl !== 'undefined' && !alertsEl && alertsHost) alertsEl = alertsHost;
    const hasAlerts = !alertsHost || (alertsHost.childElementCount ?? alertsHost.children?.length ?? 1) > 0;
    const alertEls = !hasAlerts ? [] : liveAlertEls(alertsHost);
    const candidates = [
      ...staticEls,
      ...tellEls,
      ...stuntEls,
      ...swarmCallouts,
      ...(hasTouchControls ? queryReceiptGeometry(root, '.sf-leftcontext') : []),
      ...alertEls,
      ...responsive.filter(el => !ignoreFlightGhost || !el.closest?.('.mf-ghost')),
      ...(radarYielded ? Array.from(rightDock?.children || []) : []),
    ];
    if (includeLiveCaptionsAndToasts) {
      if (canCacheBands && freeOverlayBands._liveCache && freeOverlayBands._liveCache.root === root
          && cacheNowMs - freeOverlayBands._liveCache.at < 100) {
        candidates.push(...freeOverlayBands._liveCache.els);
      } else {
        const liveEls = queryReceiptGeometry(root, '.sf-caption.show, .sf-toast:not(.sf-toast--out)');
        if (canCacheBands) freeOverlayBands._liveCache = { root, at: cacheNowMs, els: liveEls };
        candidates.push(...liveEls);
      }
    }
    const blockers = candidates.map((el) => {
      if ((radarYielded && el === measured.rightEl) || isExcluded(el) || yieldedFlightVisuals.has(el)
          || Array.from(yieldedFlightVisuals.keys()).some(parent => parent.contains?.(el))) return null;
      const rect = el === measured.railEl ? measured.rail
        : el === measured.rightEl ? measured.right
          : responsiveRects.get(el) || readReceiptRect(el);
      return rect && {
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
        width: rect.width, height: rect.height,
        topInset: el.matches?.('.orr-cluster') ? 16 : 8,
      };
    }).filter((r) => r && r.width > 0 && r.height > 0
      && r.left < slot.x + slot.width && r.right > slot.x);
    for (const el of externalFlightCaptions) {
      if (isExcluded(el) || yieldedFlightVisuals.has(el) || !el.isConnected || el.hidden || el.style?.display === 'none') continue;
      const rect = readReceiptRect(el);
      if (rect && rect.width > 0 && rect.height > 0
        && rect.left < slot.x + slot.width && rect.right > slot.x) {
        blockers.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
          width: rect.width, height: rect.height });
      }
    }
    const viewportWidth = layout?.viewport?.width
      || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    // Real mobile instruments replace these desktop corner estimates. Combining both
    // erased the remaining portrait band and sent discoveries into the top-of-screen fallback.
    const canonical = hasTouchControls ? [] : viewportWidth > 1180
      ? [layout.commandDeck, layout.action]
      : viewportWidth <= 760
        ? [layout.objective, layout.vitals, layout.rightDock, layout.action]
        : [layout.action];
    for (const rect of canonical) {
      if (rect && rect.width > 0 && rect.height > 0 && rect.x < slot.x + slot.width && rect.x + rect.width > slot.x) blockers.push({
        left: rect.x, right: rect.x + rect.width, top: rect.y, bottom: rect.y + rect.height,
      });
    }
    blockers.sort((a, b) => a.top - b.top);
    const bands = [];
    let cursor = 8;
    for (const blocker of blockers) {
      const top = Math.max(8, blocker.top - (blocker.topInset ?? 8));
      const bottom = Math.min(h - 8, blocker.bottom + 8);
      if (top > cursor + 1) bands.push({ top: cursor, bottom: top });
      cursor = Math.max(cursor, bottom);
    }
    if (cursor < h - 8) bands.push({ top: cursor, bottom: h - 8 });
    // The canonical lower corner bounds remain reserved when the DOM has not mounted them yet.
    if (!hasTouchControls && !hasOrrCluster) {
      for (const anchor of [layout.objective, layout.vitals, layout.rightDock, layout.action]) {
        if (anchor && anchor.x < slot.x + slot.width && anchor.x + anchor.width > slot.x) {
          const next = [];
          for (const band of bands) {
            if (anchor.y <= band.top || anchor.y + anchor.height >= band.bottom) { next.push(band); continue; }
            next.push({ top: band.top, bottom: anchor.y - 8 }, { top: anchor.y + anchor.height + 8, bottom: band.bottom });
          }
          bands.splice(0, bands.length, ...next.filter((band) => band.bottom - band.top > 0));
        }
      }
    }
    const result = bands.filter((band) => band.bottom - band.top >= 48).sort((a, b) => b.bottom - b.top - (a.bottom - a.top));
    if (flushCache) (flushCache.bm || (flushCache.bm = [])).push({ layout, ex: excludedElement, key: memoKey,
      bands: result.map((band) => ({ ...band })) });
    return result;
  }
  const ALERT_LANE_STYLE_KEYS = ['position', 'left', 'right', 'top', 'bottom', 'width', 'maxHeight',
    'overflowY', 'transform', 'pointerEvents', 'boxSizing'];
  const ALERT_LANE_OWNED_CSS_PROPERTIES = new Set([
    // CSSOM serializes our four inset longhand writes back to the `inset` shorthand. Treat that
    // canonical form as owned too, or MutationObserver mistakes its own write batch for outside
    // geometry and repeatedly runs the synchronous layout allocator.
    'position', 'left', 'right', 'top', 'bottom', 'inset', 'width', 'max-height', 'overflow-y',
    'transform', 'pointer-events', 'box-sizing',
  ]);
  function alertLaneStyleMutationIsOwned(record, lane) {
    if (!record || record.type !== 'attributes' || record.target !== lane
      || record.attributeName !== 'style' || !('oldValue' in record)) return false;
    const externalStyle = (styleText) => String(styleText || '').split(';').map((declaration) => {
      const colon = declaration.indexOf(':');
      if (colon < 0) return '';
      const property = declaration.slice(0, colon).trim().toLowerCase();
      return ALERT_LANE_OWNED_CSS_PROPERTIES.has(property) ? '' : `${property}:${declaration.slice(colon + 1).trim()}`;
    }).filter(Boolean).sort().join(';');
    return externalStyle(record.oldValue) === externalStyle(lane.getAttribute?.('style'));
  }
  function restoreAlertLanePlacement(lane) {
    if (!lane || !alertLanePlacementActive) return;
    const write = setReceiptStyle;
    for (const key of ALERT_LANE_STYLE_KEYS) write(lane, key, alertLaneOriginalStyle?.[key] || '');
    alertLanePlacementActive = false;
    alertLaneOriginalStyle = null;
    if (typeof placeAlertLaneInSafeBands === 'function') {
      placeAlertLaneInSafeBands._lastSig = '';
      placeAlertLaneInSafeBands._lastAt = -Infinity;
      placeAlertLaneInSafeBands._quickSig = '';
      placeAlertLaneInSafeBands._quickAt = -Infinity;
    }
  }
  function placeAlertLaneInSafeBands(layout, w, h, freshAlertRects = null) {
    if (!alertLanePlacementStale) return;
    alertLanePlacementStale = false;
    if (alertsEl === null) alertsEl = document.getElementById('alerts');
    const lane = alertsEl;
    if (!lane) { alertLanePlacementStale = true; return; }
    const mobileFlight = document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1';
    const shortSwarm = h <= 540 && document.body?.classList?.contains('sf-swarm-flight');
    const runFlight = document.body?.classList?.contains('sf-run-flight');
    if (!mobileFlight && !shortSwarm && !runFlight) { restoreAlertLanePlacement(lane); return; }
    if ((lane.childElementCount ?? lane.children?.length) === 0) {
      restoreAlertLanePlacement(lane);
      return;
    }
    const alertCards = liveLaneChildren(lane, 'sf-alert').filter((el) => !el.hidden);
    const nowMs = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now() : Date.now();
    const quickSig = `${w}x${h}|${mobileFlight ? 1 : 0}|${shortSwarm ? 1 : 0}|${runFlight ? 1 : 0}|${alertCards.length}|${alertCards[0]?.getAttribute?.('class') ?? alertCards[0]?.className ?? ''}|${alertCards[0]?.hidden ? 1 : 0}`;
    if (alertLanePlacementActive && placeAlertLaneInSafeBands._quickSig === quickSig
      && nowMs - (placeAlertLaneInSafeBands._quickAt ?? -Infinity) < 250) {
      return;
    }
    const readRect = (el, freshRect = null) => readReceiptRect(el, freshRect);
    const visibleCards = alertCards.filter((el) => {
      if (!el || el.hidden || el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
      const rect = readRect(el, freshAlertRects?.get(el));
      if (rect) return rect.width > 0 && rect.height > 0;
      const style = geometry.style(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) return false;
      return true;
    });
    if (!visibleCards.length) { restoreAlertLanePlacement(lane); return; }
    const sig = `${w}x${h}|${mobileFlight ? 1 : 0}|${alertCards.length}|${visibleCards.length}`;
    if (alertLanePlacementActive && placeAlertLaneInSafeBands._lastSig === sig
      && nowMs - (placeAlertLaneInSafeBands._lastAt ?? -Infinity) < 250) {
      placeAlertLaneInSafeBands._quickSig = quickSig;
      placeAlertLaneInSafeBands._quickAt = nowMs;
      return;
    }
    // Read before write: the lane's natural height is taken here, ahead of every style write below.
    // A lane already seated at this slot keeps that height (its width is the one that will be
    // written), so a settled re-place is one read and only the writes that changed; a lane arriving
    // or moved reads once more after its width lands, because wrapping changes with width.
    const laneHeightBefore = geometry.scrollHeight(lane);
    const slot = overlaySafeSlot(layout, w, h);
    const seatedAtSlot = !!(alertLanePlacementActive && slot && slot.width > 0 && lane.style
      && lane.style.position === 'fixed' && lane.style.left === `${Math.round(slot.x)}px`
      && lane.style.width === `${Math.round(slot.width)}px`);
    if (!alertLaneOriginalStyle) {
      alertLaneOriginalStyle = Object.fromEntries(ALERT_LANE_STYLE_KEYS.map((key) => [key, lane.style?.[key] || '']));
    }
    alertLanePlacementActive = true;
    if (!slot || !(slot.width > 0)) { restoreAlertLanePlacement(lane); return; }
    const write = setReceiptStyle;
    if (!seatedAtSlot) {
      for (const [key, value] of Object.entries({ position: 'fixed', left: `${Math.round(slot.x)}px`,
        right: 'auto', top: '0px', bottom: 'auto', width: `${Math.round(slot.width)}px`, maxHeight: 'none',
        overflowY: 'visible', transform: 'none', pointerEvents: 'none', boxSizing: 'border-box' })) {
        write(lane, key, value);
      }
    }
    const contentHeight = Math.max(48, laneHeightBefore || visibleCards.reduce((sum, el) =>
      sum + (readRect(el)?.height || 0), 0));
    const bands = freeOverlayBands(slot, h, layout, new Set(alertCards));
    const band = bands.find((candidate) => candidate.bottom - candidate.top >= contentHeight + 8) || bands[0];
    if (!band) { restoreAlertLanePlacement(lane); return; }
    const bandHeight = Math.max(48, Math.round(band.bottom - band.top - 8));
    write(lane, 'top', `${Math.round(band.top + 4)}px`);
    write(lane, 'maxHeight', `${bandHeight}px`);
    write(lane, 'overflowY', contentHeight > bandHeight ? 'auto' : 'visible');
    write(lane, 'pointerEvents', contentHeight > bandHeight ? 'auto' : 'none');
    placeAlertLaneInSafeBands._lastSig = sig;
    placeAlertLaneInSafeBands._lastAt = nowMs;
    placeAlertLaneInSafeBands._quickSig = quickSig;
    placeAlertLaneInSafeBands._quickAt = nowMs;
  }
  function placeCaptionInSafeSlot(target, layout, slot, laneRoot, band = null, measuredScrollHeight = null) {
    if (!target || target.hidden || !slot) return;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    const available = band || freeOverlayBands(slot, h, layout)[0] || { top: 8, bottom: h - 8 };
    const laneRect = laneRoot?.querySelector?.('.sf-toast:not(.sf-toast--out)') ? readReceiptRect(laneRoot) : null;
    const top = laneRect ? Math.max(available.top, laneRect.bottom + 12) : available.top;
    const maxHeight = Math.max(48, Math.round(available.bottom - top));
    // fit-content depends on available inline space as well as max-width. Keep the original
    // final read on first placement or a moved column; only a settled column can reuse height.
    const reuseHeight = measuredScrollHeight != null && target.style.position === 'absolute'
      && target.style.left === `${Math.round(slot.x)}px` && target.style.right === 'auto'
      && target.style.bottom === 'auto' && target.style.width === 'fit-content'
      && target.style.maxWidth === `${Math.round(slot.width)}px` && target.style.overflowY === 'visible'
      && target.style.textAlign === 'center' && target.style.transform === 'none';
    setReceiptStyle(target, 'position', 'absolute');
    setReceiptStyle(target, 'left', `${Math.round(slot.x)}px`);
    setReceiptStyle(target, 'right', 'auto');
    setReceiptStyle(target, 'top', `${Math.round(top)}px`);
    setReceiptStyle(target, 'bottom', 'auto');
    setReceiptStyle(target, 'width', 'fit-content');
    setReceiptStyle(target, 'maxWidth', `${Math.round(slot.width)}px`);
    setReceiptStyle(target, 'maxHeight', `${maxHeight}px`);
    // One read: a second scrollHeight after the overflowY write forced another layout, and a
    // scrollbar only makes overflowing text taller, so the pointer decision cannot change.
    const overflows = (reuseHeight ? measuredScrollHeight : (geometry.scrollHeight(target) || 0)) > maxHeight;
    setReceiptStyle(target, 'overflowY', overflows ? 'auto' : 'visible');
    setReceiptStyle(target, 'textAlign', 'center');
    setReceiptStyle(target, 'transform', 'none');
    setReceiptStyle(target, 'pointerEvents', overflows ? 'auto' : 'none');
  }
  function placeExternalFlightCaptions(layout, w, h) {
    if (!externalFlightCaptions.size || !externalCaptionsStale) return;
    externalCaptionsStale = false;
    restoreYieldedFlightVisuals();
    const slot = overlaySafeSlot(layout, w, h);
    const mobile = plateBox(document.getElementById('sf-touch-overlay')?.querySelector('.mf-buttons'));
    for (const el of externalFlightCaptions) {
      if (!el || !el.isConnected || el.hidden || el.style?.display === 'none') continue;
      const touchOwner = document.getElementById('sf-touch-overlay');
      if (el.dataset?.flightCritical === 'true') {
        receiptGeometryRects?.clear();
        touchOwner?.classList.remove('mf-notice-priority');
      }
      const slots = mobile && slot.captionSlot ? [slot.captionSlot, slot] : [slot];
      if (mobile && el.dataset?.flightCritical === 'true') {
        const width = Math.min(240, Math.max(0, w - 24));
        slots.push({ x: 12, width, wide: false }, { x: Math.round(w * .33), width: Math.min(width, Math.round(w * .27)), wide: false }, { x: Math.round((w - width) / 2), width, wide: false }, { x: w - width - 12, width, wide: false });
      }
      let placement = null;
      for (const candidate of slots) {
        // Wrapping changes height: measure only after applying this lane's actual width. A caption
        // already measured at this width in this flush keeps that height: no width write, no read.
        const memo = receiptGeometryRects
          ? (receiptGeometryRects.ch || (receiptGeometryRects.ch = new Map())) : null;
        const memoKey = Math.round(candidate.width);
        let height = memo?.get(el)?.get(memoKey);
        if (height === undefined) prepareReceiptCaptionSize(candidate, el);
        const bands = freeOverlayBands(candidate, h, layout, el, true);
        if (height === undefined) {
          height = Math.max(48, geometry.scrollHeight(el) || geometry.rect(el)?.height || 48);
          if (memo) { if (!memo.has(el)) memo.set(el, new Map()); memo.get(el).set(memoKey, height); }
        }
        const band = bands.find((available) => available.bottom - available.top >= height + 8);
        if (band) { placement = { slot: candidate, band, height }; break; }
        if ((!mobile || el.dataset?.flightCritical === 'true') && bands[0]
            && (!placement || (el.dataset?.flightCritical === 'true'
              && bands[0].bottom - bands[0].top > placement.band.bottom - placement.band.top))) {
          placement = { slot: candidate, band: bands[0], height };
        }
      }
      if (!placement && mobile && el.dataset?.flightCritical === 'true') {
        // The teaching ghost is decorative; a time-limited authority notice takes
        // priority when a small screen cannot fit both alongside the controls.
        for (const candidate of slots) {
          prepareReceiptCaptionSize(candidate, el);
          const bands = freeOverlayBands(candidate, h, layout, el, true, true);
          if (bands[0] && (!placement || bands[0].bottom - bands[0].top > placement.band.bottom - placement.band.top)) {
            placement = { slot: candidate, band: bands[0] };
          }
        }
        if (placement) {
          receiptGeometryRects?.clear();
          touchOwner?.classList.add('mf-notice-priority');
        }
      }
      if (!placement && mobile && el.dataset?.flightCritical === 'true') {
        // Yield only informational visuals, in priority order. Input controls remain
        // blockers, and their owners/state continue running while visually covered.
        const tiers = [
          [...keptGeometryQuery(root, '.sf-caption.show, .sf-toast:not(.sf-toast--out)'),
            ...Array.from(externalFlightCaptions).filter(other => other !== el && other.dataset?.flightCritical !== 'true')],
          [...keptQueryList(root, '.sf-leftcontext, .sf-mt-obj')],
          [...keptQueryList(root, '.sf-radar-wrap')],
        ];
        for (const tier of tiers) {
          for (const visual of tier) yieldFlightVisual(visual);
          for (const candidate of slots) {
            const bands = freeOverlayBands(candidate, h, layout, el, true, true);
            if (bands[0] && (!placement || bands[0].bottom - bands[0].top > placement.band.bottom - placement.band.top)) {
              placement = { slot: candidate, band: bands[0] };
            }
          }
          if (placement) break;
        }
        if (placement) {
          receiptGeometryRects?.clear();
          touchOwner?.classList.add('mf-notice-priority');
        }
      }
      if (!placement && !mobile) placement = { slot, band: { top: 8, bottom: h - 8 } };
      if (!placement) {
        if (el.dataset?.flightCritical === 'true') {
          restoreYieldedFlightVisuals();
          receiptGeometryRects?.clear();
          touchOwner?.classList.remove('mf-notice-priority');
        }
        // A low-priority visual waits within its existing lifetime, never over the controls.
        // Opacity leaves its live announcement intact; no queue or expiry clock is restarted.
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        continue;
      }
      el.style.opacity = externalCaptionOpacity.get(el) || '';
      placeCaptionInSafeSlot(el, layout, placement.slot, null, placement.band,
        el.style.maxWidth === `${Math.round(placement.slot.width)}px`
          ? placement.height ?? null : null);
    }
  }
  function clearExternalFlightCaptionPlacement(el) {
    if (!el?.style) return;
    el.style.opacity = externalCaptionOpacity.get(el) || '';
    externalCaptionOpacity.delete(el);
    for (const key of ['position', 'left', 'right', 'top', 'bottom', 'width', 'maxWidth', 'maxHeight',
      'overflowY', 'textAlign', 'transform', 'pointerEvents']) el.style[key] = '';
  }
  function registerExternalFlightCaption(el) {
    if (!el) return false;
    if (externalFlightCaptions.has(el)) return true;
    externalFlightCaptions.add(el);
    if (el.dataset?.flightCritical === 'true') overlayLayoutObserver?.observe(el);
    externalCaptionOpacity.set(el, el.style?.opacity || '');
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    invalidateReceiptLane(false, { captionNode: el });
    return true;
  }
  function refreshExternalFlightCaption(el) {
    if (!el || !externalFlightCaptions.has(el)) return false;
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    invalidateReceiptLane(false, { captionNode: el });
    return true;
  }
  function releaseExternalFlightCaption(el) {
    if (!el || !externalFlightCaptions.delete(el)) return false;
    overlayLayoutObserver?.unobserve(el);
    if (el.dataset?.flightCritical === 'true') document.getElementById('sf-touch-overlay')?.classList.remove('mf-notice-priority');
    if (el.dataset?.flightCritical === 'true') restoreYieldedFlightVisuals();
    clearExternalFlightCaptionPlacement(el);
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    invalidateReceiptLane(false, { captionNode: el });
    return true;
  }
  function placeOrdinaryCaptionInSafeBands(layout, w, h) {
    if (!caption || caption.hidden || !caption.classList.contains('show')) return;
    const slot = overlaySafeSlot(layout, w, h);
    let captionSlot = slot.captionSlot || slot;
    prepareReceiptCaptionSize(captionSlot);
    let captionBands = slot.captionSlot ? freeOverlayBands(captionSlot, h, layout) : freeOverlayBands(slot, h, layout);
    let captionScrollHeight = geometry.scrollHeight(caption) || 0;
    let captionHeight = Math.max(48, captionScrollHeight || geometry.rect(caption)?.height || 0);
    let captionBand = captionBands.find((band) => band.bottom - band.top >= captionHeight + 8);
    if (slot.captionSlot && !captionBand) {
      captionSlot = slot;
      prepareReceiptCaptionSize(captionSlot);
      captionBands = freeOverlayBands(slot, h, layout);
      captionScrollHeight = geometry.scrollHeight(caption) || 0;
      captionHeight = Math.max(48, captionScrollHeight || geometry.rect(caption)?.height || 0);
      captionBand = captionBands.find((band) => band.bottom - band.top >= captionHeight + 8);
    }
    placeCaptionInSafeSlot(caption, layout, captionSlot, null, captionBand || captionBands[0], captionScrollHeight);
  }
  // Work that reads the page's geometry (receipt and caption placement, the text-obstacle
  // snapshot) used to run inside the frame callback, straight after the frame's HUD writes, so
  // every read made the browser lay the whole page out on the spot: 5-118 ms a time in a round-6
  // Swarm fight. The main UI frame now hands it to afterLayout (hudAvoidRects.js): that queues the
  // job for the next frame's single read batch, where the layout the last frame painted is still
  // current, and its writes share that frame's one layout pass. A deferred run that has not
  // happened within POST_LAYOUT_PATIENCE_MS (hidden window, a host with no UI frame) runs in the
  // frame instead.
  const POST_LAYOUT_PATIENCE_MS = 250;
  const postLayoutNow = () => ((typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now() : Date.now());
  let receiptFlushAskedAt = -Infinity;
  let obstacleRefreshAskedAt = -Infinity;
  const runDeferredReceiptFlush = () => { receiptFlushAskedAt = -Infinity; flushReceiptLane(); };
  const runDeferredObstacleRefresh = () => {
    obstacleRefreshAskedAt = -Infinity;
    refreshFlightTextObstacleSnapshot();
  };
  /** Called by the main UI frame: place receipts and captions after this frame's layout pass. */
  function flushReceiptLaneAfterLayout() {
    if (!receiptLanePlacementDirty) return;
    if (typeof document !== 'undefined') {
      const t = postLayoutNow();
      if (receiptFlushAskedAt !== -Infinity && t - receiptFlushAskedAt < POST_LAYOUT_PATIENCE_MS) return;
      if (receiptFlushAskedAt === -Infinity && afterLayout(document, runDeferredReceiptFlush, { writes: true })) {
        receiptFlushAskedAt = t;
        return;
      }
      receiptFlushAskedAt = -Infinity;
    }
    flushReceiptLane();
  }
  /** True when a stale obstacle snapshot was handed to the post-layout slot (or needs nothing). */
  function refreshObstaclesAfterLayout() {
    if (!flightTextObstaclesStale) return true;
    if (typeof document === 'undefined') return false;
    const t = postLayoutNow();
    if (obstacleRefreshAskedAt !== -Infinity && t - obstacleRefreshAskedAt < POST_LAYOUT_PATIENCE_MS) return true;
    if (obstacleRefreshAskedAt === -Infinity && afterLayout(document, runDeferredObstacleRefresh)) {
      obstacleRefreshAskedAt = t;
      return true;
    }
    obstacleRefreshAskedAt = -Infinity;
    return false;
  }
  // The main UI frame calls flushReceiptLaneAfterLayout after its prompt, toast and caption ticks.
  // Standalone HUD users flush at the end of frame() instead. No second rAF or slow-tick delay.
  function flushReceiptLane() {
    if (!receiptLanePlacementDirty) return;
    receiptLanePlacementDirty = false;
    // Content/layout invalidations measure from scratch; the busy-lane safety tick may re-place
    // against the last measured geometry. A content-only flush keeps the measured map for the
    // next content change. The band memo is per-flush either way.
    const reuse = receiptGeometryReusable && receiptGeometryRects !== null;
    const keep = receiptGeometryKeep || reuse;
    receiptGeometryReusable = false;
    receiptGeometryKeep = false;
    if (!reuse) receiptGeometryRects = new Map();
    receiptGeometryRects.bm = null;
    receiptGeometryRects.ch = null;   // caption heights are per flush: a content-only flush keeps rects, not text heights
    receiptGeometryRects.measured = false;
    // Share Swarm membership only inside this flush. Its owners can remount between flushes.
    receiptGeometryRects.q?.delete('.sf-crun, .sf-sj__col');
    // Placement wrote lane plates through setReceiptStyle (which touches them): re-read only those
    // after the next paint, not every registered plate, every flush of a busy fight lane.
    try { placeReceiptLane(); geometry.refreshTouched(); }
    catch (error) {
      // A failed placement cannot retain a half-invalidated snapshot.
      receiptGeometryRects = null;
      receiptGeometryReusable = false;
      receiptGeometryKeep = false;
      throw error;
    }
    finally { if (!keep) receiptGeometryRects = null; }
  }
  function prepareReceiptLaneSize(laneRoot, laneWidth) {
    const write = setReceiptStyle;
    write(laneRoot, 'width', `${Math.round(laneWidth)}px`);
    // A scrolling lane narrows its cards. Measure natural content only after removing that
    // scrollbar; a settled non-scrolling lane needs no max-height reset.
    if (laneRoot.style.overflowY !== 'visible') {
      write(laneRoot, 'maxHeight', 'none');
      write(laneRoot, 'overflowY', 'visible');
    }
    write(laneRoot, 'pointerEvents', 'none');
  }
  function prepareReceiptCaptionSize(captionSlot, target = caption) {
    setReceiptStyle(target, 'width', 'fit-content');
    setReceiptStyle(target, 'maxWidth', `${Math.round(captionSlot.width)}px`);
    // Visible overflow has no scrollbar and scrollHeight still reports the full text. Keep a
    // settled cap rather than toggling it none -> px on every flush; reset a scrolling caption.
    if (target.style.overflowY !== 'visible') {
      setReceiptStyle(target, 'maxHeight', 'none');
    }
    setReceiptStyle(target, 'overflowY', 'visible');
  }
  let observedSwarmColumn = null;
  let swarmColumnObserver = null;
  if (typeof ResizeObserver === 'function') {
    swarmColumnObserver = new ResizeObserver(() => {
      alertLanePlacementStale = true;
      flightTextObstaclesStale = true;
      invalidateReceiptLane();
    });
    hudUnsubscribers.push(() => swarmColumnObserver.disconnect());
  }
  // Contact-mark clip boxes (utility row, prompt deck): one measure per 400 ms or resize.
  // The Swarm round panel rides the same cache: its box was read on every overlay tick it was up.
  // A refresh of a box that is already known waits for this frame's own layout pass (afterLayout),
  // so the read never lays the page out mid-frame; only the first read of an element is direct.
  const markClipCache = {
    util: { el: null, at: -Infinity, box: null, asked: false },
    deck: { el: null, at: -Infinity, box: null, asked: false },
    crun: { el: null, at: -Infinity, box: null, asked: false },
  };
  function decisionDeckElement() {
    if (observedDecisionDeck?.isConnected) return observedDecisionDeck;
    if (observedDecisionDeck) overlayLayoutObserver?.unobserve?.(observedDecisionDeck);
    observedDecisionDeck = document.getElementById('sf-prompt-deck');
    if (observedDecisionDeck) overlayLayoutObserver?.observe(observedDecisionDeck);
    return observedDecisionDeck;
  }
  // Decisions can open before the next throttled text snapshot. Both marks and
  // the helm need the whole reply stack from the first visible frame.
  function decisionDeckBox() {
    if (!observedDecisionDeck && !document.body?.classList?.contains('sf-flight-decision-open')) return null;
    const deck = decisionDeckElement();
    return deck && !deck.hidden ? cachedMarkClipBox(markClipCache.deck, deck) : null;
  }
  function cachedMarkClipBox(slot, el) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (slot.el !== el) { slot.el = el; slot.at = now; slot.asked = false; slot.box = plateBox(el); return slot.box; }
    if (now - slot.at > 1500) {
      if (slot.asked && now - slot.at < 1500 + POST_LAYOUT_PATIENCE_MS) return slot.box;
      if (!slot.asked && typeof document !== 'undefined'
        && afterLayout(document, () => {
          slot.asked = false;
          if (slot.el === el) { slot.at = postLayoutNow(); slot.box = plateBox(el); }
        })) {
        slot.asked = true;
        return slot.box;
      }
      slot.asked = false;
      slot.at = now;
      slot.box = plateBox(el);
    }
    return slot.box;
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    const clearMarkerClipCache = () => {
      markClipCache.util.at = -Infinity; markClipCache.deck.at = -Infinity; markClipCache.crun.at = -Infinity;
      if (caption) caption._sfLastPlaceKey = '';
    };
    hudUnsubscribers.push(ownListener(window, 'resize', clearMarkerClipCache));
  }
  let swarmColumnQueriedAt = -Infinity;
  // Swarm seats the alert lamps and the receipt lane in the same top-right column. The lamps grow
  // with their words (a host quote wraps to two lines), so the receipts' fixed seat has to follow
  // the measured foot of the stack — otherwise the next kill card is written across the quote.
  // Published as a custom property the Swarm sheets read; outside Swarm the lane keeps its own
  // measured placement.
  function publishSwarmReceiptTop() {
    if (typeof document === 'undefined') return;
    const body = document.body;
    const rootEl = document.documentElement;
    if (!body || !rootEl?.style) return;
    if (!body.classList.contains('sf-swarm-flight') && !body.classList.contains('sf-swarm-hud')) return;
    const lane = (typeof alertsEl !== 'undefined' && alertsEl) || document.getElementById?.('alerts') || null;
    const mayShare = receiptGeometryRects && alertLanePlacementStale;
    let measuredAlerts = null;
    let top = 164;
    if (lane) {
      const cards = liveAlertEls(lane);
      let bottom = 0;
      for (let i = 0; i < cards.length; i++) {
        const el = cards[i];
        if (!el || el.hidden) continue;
        const r = geometry.rect(el);
        if (r && mayShare && !receiptGeometryRects.has(el)) (measuredAlerts ||= new Map()).set(el, r);
        if (r && r.height > 1) bottom = Math.max(bottom, r.bottom);
      }
      if (bottom > 0) top = Math.round(bottom + 8);
    }
    const key = String(top);
    if (rootEl.dataset.sfSwarmReceiptTop !== key) {
      rootEl.dataset.sfSwarmReceiptTop = key;
      rootEl.style.setProperty('--sf-swarm-receipt-top', `${top}px`);
    }
    return measuredAlerts;
  }
  function placeReceiptLane(resolvedLayout = null) {
    if (toastsLaneEl === null) toastsLaneEl = document.getElementById('toasts');
    const freshAlertRects = publishSwarmReceiptTop();
    const laneRoot = toastsLaneEl;
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    const layout = resolvedLayout || resolveObjectiveHudLayout(w, h);
    if (swarmColumnObserver && state.run?.ruleset === 'swarm' && !observedSwarmColumn?.isConnected
      && performance.now() - swarmColumnQueriedAt >= 250) {
      swarmColumnQueriedAt = performance.now();
      observedSwarmColumn = swarmColumnElement();
      swarmColumnObserver.disconnect();
      if (observedSwarmColumn) swarmColumnObserver.observe(observedSwarmColumn);
    }
    // The publisher only moved the receipt lane. Use its fresh alert reads before this solver
    // writes alert geometry. Reads after those writes still go through the usual invalidation.
    placeAlertLaneInSafeBands(layout, w, h, freshAlertRects);
    // Fix the dock prompt in its flight seat before the receipt solver measures its bounds.
    placeFlightReadouts(w, h);
    if (!laneRoot || !layout.receipt) {
      placeOrdinaryCaptionInSafeBands(layout, w, h);
      placeExternalFlightCaptions(layout, w, h);
      refreshFlightTextObstacleSnapshot();
      return;
    }
    const lane = layout.receipt;
    const receiptCards = liveLaneChildren(laneRoot, 'sf-toast', 'sf-toast--out');
    const activeReceipt = receiptCards[0] || null;
    const captionVisible = caption && !caption.hidden && caption.classList.contains('show');
    if (activeReceipt !== lastReceiptObstacle || captionVisible !== lastCaptionObstacleVisible) {
      externalCaptionsStale = true;
      flightTextObstaclesStale = true;
      lastReceiptObstacle = activeReceipt;
      lastCaptionObstacleVisible = captionVisible;
    }
    if (!activeReceipt && !captionVisible) {
      placeExternalFlightCaptions(layout, w, h);
      refreshFlightTextObstacleSnapshot(receiptCards);
      return;
    }
    if (!activeReceipt) {
      // The ordinary caption owner computes these same bands. Do not measure and discard
      // both receipt/caption slots before calling it when no receipt is present.
      placeOrdinaryCaptionInSafeBands(layout, w, h);
      placeExternalFlightCaptions(layout, w, h);
      refreshFlightTextObstacleSnapshot(receiptCards);
      return;
    }
    const slot = overlaySafeSlot(layout, w, h);
    let captionSlot = slot.captionSlot || slot;
    const laneWidth = Math.min(lane.width, slot.width);
    const laneLeft = slot.x + (slot.width - laneWidth) / 2;
    // Set both wrapping constraints BEFORE the first geometry read. The old sequence
    // flushed obstacles, wrote lane width, flushed cards, then wrote/flushed the caption.
    prepareReceiptLaneSize(laneRoot, laneWidth);
    if (captionVisible) prepareReceiptCaptionSize(captionSlot);
    const bands = freeOverlayBands(slot, h, layout);
    let captionBands = slot.captionSlot ? freeOverlayBands(captionSlot, h, layout) : bands;
    if (!activeReceipt) {
      placeOrdinaryCaptionInSafeBands(layout, w, h);
      placeExternalFlightCaptions(layout, w, h);
      refreshFlightTextObstacleSnapshot(receiptCards);
      return;
    }
    const receiptGap = Math.max(0, parseFloat(geometry.style(laneRoot)?.rowGap) || 0);
    const receiptHeight = Math.max(lane.height,
      receiptCards.reduce((sum, card) => sum + (readReceiptRect(card)?.height || 0), 0)
        + Math.max(0, receiptCards.length - 1) * receiptGap);
    let captionScrollHeight = 0;
    if (captionVisible) {
      const sig = `${caption.textContent}|${caption.style?.width}|${caption.style?.maxWidth}|${caption.style?.left}|${caption.style?.overflowY}|${w}x${h}`;
      const hit = receiptGeometryRects?.measured === true
        && caption._sfScrollH && caption._sfScrollH.sig === sig;
      captionScrollHeight = hit ? caption._sfScrollH.h : (geometry.scrollHeight(caption) || 0);
      if (!hit) caption._sfScrollH = { sig, h: captionScrollHeight };
    }
    let captionHeight = captionVisible ? Math.max(48, captionScrollHeight || geometry.rect(caption)?.height || 0) : 0;
    const gap = captionVisible ? 12 : 0;
    if (captionVisible && slot.captionSlot && !captionBands.some((band) => band.bottom - band.top >= captionHeight + 8)) {
      // At compact landscape sizes an alert can consume the small left strip above the power
      // instrument. Keep the narration in the measured rail-to-dock corridor instead of falling
      // back across the instruments; overflow remains scrollable there with the receipts.
      captionSlot = slot;
      captionBands = bands;
      slot.captionSlot = null;
      prepareReceiptCaptionSize(captionSlot);
      const sig = `${caption.textContent}|${caption.style?.width}|${caption.style?.maxWidth}|${caption.style?.left}|${caption.style?.overflowY}|${w}x${h}`;
      const hit = receiptGeometryRects?.measured === true
        && caption._sfScrollH && caption._sfScrollH.sig === sig;
      captionScrollHeight = hit ? caption._sfScrollH.h : (geometry.scrollHeight(caption) || 0);
      if (!hit) caption._sfScrollH = { sig, h: captionScrollHeight };
      captionHeight = Math.max(48, captionScrollHeight || geometry.rect(caption)?.height || 0);
    }
    const splitBand = captionVisible ? ((slot.captionSlot ? captionBands : bands).find((band) => band.bottom - band.top >= captionHeight + 8)
      || (slot.captionSlot ? captionBands : bands)[0]) : null;
    const receiptBand = captionVisible && splitBand
      ? (slot.captionSlot
        ? bands.find((band) => band.bottom - band.top >= receiptHeight + 8)
        : bands.find((band) => band !== splitBand && band.bottom - band.top >= receiptHeight + 8))
      : null;
    const combinedBand = captionVisible && !receiptBand
      ? bands.find((band) => band.bottom - band.top >= receiptHeight + captionHeight + gap + 8)
      : null;
    const sharedBand = receiptBand || combinedBand || bands[0] || { top: 8, bottom: h - 8 };
    let laneTop = receiptBand ? receiptBand.top : sharedBand.top;
    let receiptMaxHeight = receiptBand ? sharedBand.bottom - sharedBand.top
      : Math.min(receiptHeight, Math.max(48, Math.floor((sharedBand.bottom - sharedBand.top) * (captionVisible ? 0.54 : 1))));
    if (captionVisible && !receiptBand) receiptMaxHeight = Math.min(receiptMaxHeight, Math.max(48, sharedBand.bottom - sharedBand.top - captionHeight - gap));
    const write = setReceiptStyle;
    write(laneRoot, 'maxHeight', `${Math.round(receiptMaxHeight)}px`);
    write(laneRoot, 'overflowY', receiptHeight > receiptMaxHeight ? 'auto' : 'visible');
    write(laneRoot, 'pointerEvents', receiptHeight > receiptMaxHeight ? 'auto' : 'none');
    write(laneRoot, 'left', `${Math.round(laneLeft)}px`);
    write(laneRoot, 'top', `${Math.round(laneTop)}px`);
    write(laneRoot, 'bottom', 'auto');
    write(laneRoot, 'right', 'auto');
    write(laneRoot, 'transform', 'none');
    geometry.note(laneRoot, { left: laneLeft, top: laneTop, width: laneWidth, height: Math.min(receiptHeight, receiptMaxHeight) });
    const captionBand = receiptBand ? splitBand : sharedBand;
    if (captionVisible) {
      if (!receiptBand) captionBand.top = laneTop + receiptMaxHeight + gap;
      placeCaptionInSafeSlot(caption, layout, captionSlot, receiptBand ? null : laneRoot, captionBand,
        captionScrollHeight);
    }
    placeExternalFlightCaptions(layout, w, h);
    refreshFlightTextObstacleSnapshot(receiptCards);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    const repositionHudOverlays = () => {
      invalidateObjectiveEdgeBoxes();
      invalidateReceiptLane();
    };
    hudUnsubscribers.push(ownListener(window, 'resize', repositionHudOverlays));
  }
  on('hud:receiptGeometryChanged', () => {
    externalCaptionsStale = true;
    flightTextObstaclesStale = true;
    invalidateReceiptLane(false);
    // The prompt deck mirrors its open state on <body> for the one-voice seat: re-seat on the
    // next frame instead of waiting for the 5 Hz context-row beat, so a decision card and the
    // contacts roster never share the right column even for one frame.
    contextRowTask.request();
  });
  if (typeof MutationObserver !== 'undefined') {
    const alertLaneOptions = {
      attributes: true, attributeFilter: ['class', 'hidden', 'style'], attributeOldValue: true,
      childList: true, subtree: true, characterData: true,
    };
    const observeAlertLane = () => {
      const alertLane = document.getElementById('alerts');
      if (!alertLane || alertLaneObserver) return false;
      let alertObserverLastInvAt = -Infinity;
      alertLaneObserver = new MutationObserver((records) => {
        if (records?.length && records.every((record) => alertLaneStyleMutationIsOwned(record, alertLane))) return;
        const emptyAlerts = (alertLane.childElementCount ?? alertLane.children?.length) === 0;
        if ((emptyAlerts || alertLanePlacementActive)
          && records?.length && records.every((record) => record.type === 'characterData')) return;
        const layoutChange = !!records?.some((record) => record.target === document.documentElement
          && record.attributeName === 'data-sf-mobile-flight');
        const hasChildListChange = !!records?.some((record) => record.type === 'childList');
        if (!layoutChange && (emptyAlerts || !hasChildListChange)) {
          const obsNowMs = (typeof performance !== 'undefined' && typeof performance.now === 'function')
            ? performance.now() : Date.now();
          const minCooldown = emptyAlerts ? 100 : 250;
          if (obsNowMs - alertObserverLastInvAt < minCooldown) return;
          alertObserverLastInvAt = obsNowMs;
        }
        alertLanePlacementStale = true;
        flightTextObstaclesStale = true;
        invalidateReceiptLane(layoutChange);
      });
      alertLaneObserver.observe(alertLane, alertLaneOptions);
      if (document.documentElement) alertLaneObserver.observe(document.documentElement, {
        attributes: true, attributeFilter: ['data-sf-mobile-flight'],
      });
      alertLanePlacementStale = true;
      invalidateReceiptLane();
      return true;
    };
    if (!observeAlertLane()) {
      const waitForAlertLane = new MutationObserver(() => {
        if (observeAlertLane()) waitForAlertLane.disconnect();
      });
      waitForAlertLane.observe(document.documentElement, { childList: true, subtree: true });
      hudUnsubscribers.push(() => waitForAlertLane.disconnect());
    }
  }

  function placeFlightBox(el, rect, tracked = false) {
    if (!el || !rect || !el.style) return;
    const write = setReceiptStyle;
    write(el, 'position', 'fixed');
    write(el, 'left', tracked ? '0' : `${Math.round(rect.x)}px`);
    write(el, 'top', tracked ? '0' : `${Math.round(rect.y)}px`);
    write(el, 'width', `${Math.round(rect.width)}px`);
    write(el, 'height', `${Math.round(rect.height)}px`);
    write(el, 'margin', '0');
    write(el, 'right', 'auto');
    write(el, 'bottom', 'auto');
    write(el, 'transform', tracked ? `translate3d(${Math.round(rect.x)}px,${Math.round(rect.y)}px,0)` : 'none');
  }

  // The dock alert element, looked up at most every 100 ms instead of two selector queries
  // (one document-wide) on every frame; a live cached element is reused while it still is one.
  let dockAlertCache = null;
  let dockAlertQueriedAt = -Infinity;
  let dockAlertList = null;
  function findDockAlert() {
    const cached = dockAlertCache;
    if (cached && cached.isConnected && cached.classList?.contains('sf-alert--dock')) return cached;
    if (alertsEl === null) alertsEl = document.getElementById('alerts');
    if (alertsEl && (alertsEl.childElementCount ?? alertsEl.children?.length ?? 1) === 0) return null;
    if (alertsEl && !dockAlertList && typeof alertsEl.getElementsByClassName === 'function') {
      dockAlertList = alertsEl.getElementsByClassName('sf-alert--dock');
    }
    if (dockAlertList) return (dockAlertCache = dockAlertList[0] || null);
    const now = performance.now();
    if (now - dockAlertQueriedAt < 500) return null;
    dockAlertQueriedAt = now;
    dockAlertCache = alertsEl
      ? (alertsEl.querySelector?.('.sf-alert--dock') || null)
      : (document.querySelector?.('.sf-alert--dock') || null);
    return dockAlertCache;
  }
  // Only the dock prompt needs a computed box; the Cluster owns its instrument layout.
  function placeFlightReadouts(w, h, followed = null) {
    if (alertsEl === null) alertsEl = document.getElementById('alerts');
    const dock = followed?.dock || findDockAlert();
    if (!dock?.isConnected || dock.hidden || !dock.classList?.contains('sf-alert--dock')) { trackedDockCue = null; visorDockCue.hide(); return; }
    // Reuse the decision bounds between receipt placements so camera tracking requires no
    // layout measurement. Losing the anchor returns the chip to the ordinary alert seat.
    const deck = followed ? null : document.getElementById('sf-prompt-deck');
    const decision = followed ? followed.decision : deck && !deck.hidden ? readReceiptRect(deck) : null;
    const resolveDockStation = (id) => {
      if (id) return resolveHudNavStation(state, id);
      const pilotEnt = state.entities?.get?.(state.playerId);
      let nearest = null;
      let bestD2 = Infinity;
      for (const ent of state.entities?.values?.() || []) {
        if (!ent || ent.alive === false || ent.type !== 'station' || ent.data?.isGate || !ent.pos) continue;
        const d2 = pilotEnt?.pos
          ? (ent.pos.x - pilotEnt.pos.x) ** 2 + (ent.pos.z - pilotEnt.pos.z) ** 2
          : 0;
        if (d2 < bestD2) { bestD2 = d2; nearest = ent; }
      }
      return nearest;
    };
    // A card in the Stage prompt slot (the hail offer) keeps its own seat; the pinned Dock tag yields to it.
    const promptCardEl = document.querySelector('#sf-stage-prompt .sf-stage__item');
    const promptCard = promptCardEl && !promptCardEl.hidden && promptCardEl.isConnected ? readReceiptRect(promptCardEl) : null;
    const stationId = dock.getAttribute('data-dock-station');
    if (w >= 840 && document.documentElement.dataset.sfMobileFlight !== '1') {
      const station = followed?.station || resolveDockStation(stationId);
      const pilot = state.entities?.get?.(state.playerId);
      const at = station ? visorDockCue.project(station, pilot, projections.project) : null;
      if (at && at.y >= 64 && at.y <= h * .80) {
        const wide = w >= 1400 && h >= 680;
        const reach = wide ? 86 : 48;
        const width = Math.min(190, (wide ? 138 : 118) + 7 * Math.max(0, (dock.getAttribute('data-dock-key') || '').length - 1));
        const x = at.x + reach + width <= w - 18 ? at.x + reach : at.x - reach - width;
        const anchorBox = { x, y: Math.max(24, at.y - (wide ? 77 : 53)), width, height: wide ? 38 : 34 };
        const obs = objectiveEdgeObstacles();
        const blockers = [obs?.left, obs?.right, obs?.orrery, obs?.rail, decision, promptCard?.height > 0 ? promptCard : null,
          utilityRow && utilityRow.style.display !== 'none' ? plateBox(utilityRow) : null].filter(Boolean);
        const clear = x >= 18 && x + width <= w - 18 && blockers.every((b) => !rectsOverlap(anchorBox, b));
        if (clear) {
          if (!followed) trackedDockCue = { dock, station, decision };
          setAttr(dock, 'data-visor-anchored', 'true');
          placeFlightBox(dock, anchorBox, true);
          visorDockCue.draw(at, anchorBox, w, h, pilot, projections.project);
          return;
        }
      }
    }
    trackedDockCue = null;
    clearAttr(dock, 'data-visor-anchored');
    visorDockCue.hide();
    const box = flightInstrumentRects(w, h).dockPrompt;
    for (const cover of [decision, promptCard]) {
      if (!(cover?.height > 0) || !rectsOverlap(box, cover)) continue;
      const gap = 12;
      const rightEdge = Math.floor(cover.left) - gap;
      if (rightEdge >= box.width + gap) {
        box.x = rightEdge - box.width;
        const objective = objectiveEdgeObstacles()?.left;
        if (objective && rectsOverlap(box, objective)) box.y = Math.ceil(objective.bottom) + gap;
      } else {
        const above = Math.floor(cover.top) - box.height - gap;
        box.y = above >= gap ? above : Math.min(h - box.height - gap, Math.ceil(cover.bottom) + gap);
      }
    }
    placeFlightBox(dock, box);
  }


  // The comms strip used to hide/show through two :has() rules on #hud; every hidden/inline-style
  // write inside it then scheduled a style invalidation over the whole HUD each frame. The same
  // states are classes now, recomputed on the slow tick (and once at mount). Semantics match the
  // old selectors exactly: empty = every direct child hidden or inline display:none (zero children
  // counts as empty); crun = a direct .sf-crun child that is not hidden.
  function refreshLeftContextClasses() {
    let empty = true;
    let crun = false;
    for (const child of leftContext.children) {
      const childHidden = child.hidden || child.style.display === 'none';
      if (!childHidden) empty = false;
      if (child.classList.contains('sf-crun') && !child.hidden) crun = true;
    }
    setClass(leftContext, 'sf-leftcontext--empty', empty);
    setClass(leftContext, 'sf-leftcontext--crun', crun);
  }

  function setVisible(v) {
    if (!v) {
      flightHelm.suspend();
      syncSwarmHudClass(false);
      syncSwarmGlanceChrome(false);
    }
    setDisplay(root, !!v, 'block');
    if (hudMeta && hudMeta.setVisible) hudMeta.setVisible(v);
  }

  function forceRefresh() {
    guidance = null;
    hudLean.invalidateAll();
    minimapTask.request();
    targetPanelSlowDue = true;
    targetPanelTask.request();
    overviewTask.request();
    readoutsTask.request();
    missionTrackerTask.request();
    contextRowTask.request();
    rankContacts = true;
    slowPassArmed = true;
    overlayPassArmed = true;
    slowPassTask.request();
    overlayPassTask.request();
    minimap.invalidate();
    if (targetPanel.forceRefresh) targetPanel.forceRefresh();
    updateFlightCargoBar();
  }

  // Moment 3 (Task B §2.3): the HUD arrives on undock. Four anchors settle 200 ms apart, each with
  // an `open` cue; under reduced motion they appear at once and one `open` plays. Positions move by
  // transform only (the kit's .k-in), so the frame-sleep contract holds.
  let arriveTimers = [];
  function arrive() {
    for (const t of arriveTimers) clearTimeout(t);
    arriveTimers = [];
    const steps = [
      [orreryCluster && orreryCluster.host, 'bottom'],
      [leftContext, 'left'],
      [rightDock, 'right'],
    ];
    if (kitReducedMotion()) {
      for (const [el, from] of steps) if (el) kitSettle(el, { from, state: 'hud:arrive' });
      kitCue('open');
      return;
    }
    steps.forEach(([el, from], i) => {
      if (!el) return;
      kitSettle(el, { from, delay: i * 200, state: 'hud:arrive' });
      if (i === 0) kitCue('open');
      else arriveTimers.push(setTimeout(() => kitCue('open'), i * 200));
    });
  }

  // Comms is mounted just before the HUD. Adopt an already-visible flight caption once this
  // allocator exists; subsequent dock/undock/visibility changes call these same idempotent APIs.
  if (state.mode === 'flight' && !(state.ui && state.ui.docked)) {
    for (const el of document.querySelectorAll?.('.sf-airlock--flight-safe, #sf-sector-law[data-flight-critical="true"]:not([hidden])') || []) {
      externalFlightCaptions.add(el);
    }
    if (externalFlightCaptions.size) invalidateReceiptLane(false);
  }

  refreshLeftContextClasses();

  return {
    frame, frameTasks, projections, flushReceiptLane, flushReceiptLaneAfterLayout, tickHidden, forceRefresh, setVisible, arrive,
    registerExternalFlightCaption, refreshExternalFlightCaption, releaseExternalFlightCaption,
    getFlightTextObstacles, mountAdventure, unmountAdventure, get cargoBag() { return cargoBag; },
    getFloorPadLabelRects: floatingText.getFloorPadLabelRects,
    getWorldMarkerState: () => ({ canvas: markerCanvas, source: flightMarkerSource }),
    getGLagOffset: () => ({ x: opticalGLag.x, y: opticalGLag.y }),
    // The presentation input record: tests and diagnostics read family stats.
    getPresentationLean: () => hudLean,
    getGLocVignetteOpacity: () => Number(glocVignette ? glocVignette.style.opacity || 0 : 0),
    triggerElectronicDisruption,
    getDisrupted: () => root.classList.contains('sf-hud--glitch'),
    destroy() {
      for (const t of arriveTimers) clearTimeout(t);
      if (shieldBlowoutTimer !== null) {
        clearTimeout(shieldBlowoutTimer);
        root.classList.remove('sf-hud--blowout');
        shieldBlowoutTimer = null;
      }
      if (disruptionTimeout) {
        clearTimeout(disruptionTimeout);
        disruptionTimeout = null;
      }
      if (disruptionHeldTimer) {
        clearTimeout(disruptionHeldTimer);
        disruptionHeldTimer = null;
      }
      objectiveHudDrag.destroy();
      // FB-012 — the flight HUD owns the stunt callout mount; releasing it here mirrors the
      // Crucible results screen's dispose (the layer re-ensures idempotently on next mount).
      releaseStuntCallout();
      releaseFirstBeatCentre();
      for (const unsubscribe of hudUnsubscribers.splice(0)) {
        try { unsubscribe(); } catch (_) { /* bus teardown is best effort */ }
      }
      for (const el of externalFlightCaptions) clearExternalFlightCaptionPlacement(el);
      restoreYieldedFlightVisuals();
      externalFlightCaptions.clear();
      document.body?.classList.remove('sf-cargo-open');
      syncSwarmHudClass(false);
      minimap.destroy();
      try { mapParityTeardown(); } catch (_) { /* observer teardown is best effort */ }
      if (floatingText && typeof floatingText.destroy === 'function') floatingText.destroy();
      if (hudMeta && typeof hudMeta.destroy === 'function') hudMeta.destroy();
      if (markerCanvas) {
        if (ownsMarkerCanvas) markerCanvas.destroy();
        else markerCanvas.clear();
      }
      if (orreryCluster) orreryCluster.dispose();
      forkInstrument.destroy();
      ionStormHud.destroy();
      travelVectorHud.destroy();
      threatHalo.destroy();
      killFeed.destroy();
      progressionReceipts.destroy();
    },
  };
}
