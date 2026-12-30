import { applyCounterplayPhysical } from '../ai/counterplay/adapterPatch.js';
import { sampleWeighSlip } from './kesslerScaleWorksite.js';
import { registryWritContact, registryWritCustody, registryWritForce, registryWritTow } from '../missions/registryWrit.js';
import { isSlateCore, slateCoreAtReceiver, prepareSlateReceipt } from '../missions/slateCoreWorksite.js';
import { isWeighingOperation, isWeighingCasualty } from '../missions/weighingWorksite.js';
import { isMawWorksite, acceptMawImpact, loseMawBody, hasMawReceiving, mawAtReceiver, prepareMawReceipt } from '../missions/mawWorksite.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { landmarkRecoveryRef } from '../data/landmarkMissions.js';
import { authoredStarterSite, starterBuoySpec, starterMiningReceiptMatches, isOriginalStarterBuoyTow, playerHoldsStarterBuoy, rememberClaimBuoyGrip, playerReleasedClaimBuoy, reeledYardPod } from '../missions/starterWorkday.js';
import { authoredCinderRoute, observeCinderKill, cinderExtrasSatisfied, acceptCinderRookReceipt, driveCinderRoute } from '../missions/cinderRoute.js';
import { recordFurnaceAftermathFact, prepareFurnaceSettlement } from '../missions/furnaceWorksiteRuntime.js';
import { resolveClearSpawnPos } from './spawnClearance.js';
import { authoredFurnaceWorksite, furnaceAccounting, isFurnaceOwnedLot, furnaceLots, furnaceReceiptMatches, furnaceLotCallout, newFurnaceCasingRecord } from '../missions/furnaceWorksite.js';
// Row 413 extraction — methods moved verbatim out of missions.js;
// spread back onto the missions object, so `this` still binds to the system at call time.
import { releasableContractUnits } from './cargoReservations.js';
import { reckoningKilled } from '../missions/reckoningRuntime.js';
import { b2RescueActorCount, mutationRecoveryTarget } from './missionShared.js';
import { compactKillCausality, killCauseFamily } from '../combat/killCausality.js';
import { maxFittedModuleMod } from '../core/fittedModules.js';
import { protectedStationAt } from '../ai/engagementAuthority.js';
import { playerWreckMarker } from './aftermathWrecks.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { makeEnemySpawnSpec } from './combat.js';
import { setPieceFacilityWorldPos } from './heistFacilities.js';
import { capitalBossEncounter } from '../data/encounters/capital-boss.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { aroundBerth, authoredRescuePosition, rescuePodSpec, BULK_HAUL_TYPE, CAPITAL_SUBSYSTEM_ORDER, CHOIR_RETURN_RADIUS_WU, CLEAN_PHYSICAL_RELEASE, CONTRACT_47A_B0_TAG, CONTRACT_47A_B2_CUSTODY_REEL_WU, CONTRACT_47A_B2_SCAN_RADIUS_WU, CONTRACT_47A_B2_TAG, CONTRACT_47A_SAMPLE_ID, LONG_READ_RUMOR_EVENT, MISSION_WRECK_COLLISION_MASK, PHYSICAL_BERTH_WU, PHYSICAL_ROLE, PHYSICAL_TYPE_SET, SECTOR_BY_ID, SET_PIECE_DISPOSITION_OBJECTIVES, SET_PIECE_RECOVERY_OBJECTIVES, STATION_INFO, STORY_LATCH_DOCK_SLACK_WU, THROWN_MASS_SUBSYSTEM_DAMAGE, ashfallBlockadeDoorPos, ashfallCacheApproachPos, authoredDefinitionOf, authoredEncounterOf, authoredMethodFor, b2RescueActorForRole, b2RescueActorIdentity, b2RescueActorIndexFromEntity, b6DeploymentPayload, bountyTargetLost, campaign47aOutcomeKey, campaign47aRouteKind, capitalBossAdjustedPlacement, capitalSubsystemWorldPos, completedMissionTargetSlots, convoyClientVoice, distSq, ensureB2RescueActorOutcomes, escortLossSite, externalTargetLoss, isCampaign47aB2Rescue, isCapitalBossMission, isMutationRecovery, missionHostileSpawnPos, missionObservesClauseEvent, mutationWreckRouting, outsideBerth, outsideMissionPortSafety, physicalRoleOf, setPieceCauseOf } from './missionShared.js';
import { findLivingWorldActorStation } from '../missions/corridorOpeningReadModel.js';
import { activeOwnedShip, isFirstBoardBuoy, shipCarriesModule, starterJobForShip, starterRamKill } from '../data/starterJobs.js';
import { isBlindPass } from '../missions/starterWaspRoute.js';
import { YARD_WRIT, yardWritFor, yardWritObjective } from '../careers/origins/hunterOriginData.js';
import { HITCH_CLAIM_STAGE } from '../data/claimableBodies.js';
import { AUTHORED_SET_PIECE_TYPE, CAPITAL_BOSS, ONE_LOAD_CARGO_TYPES, WRECK_BOUND_SET_PIECE_OBJECTIVES } from '../data/missions.js';
import { heistMissionRuntime } from '../missions/heistMissionRuntime.js';
import { authoredTenderHaul, onGraderDeclared } from '../missions/tenderHaul.js';
import { missionIdentityOf } from '../world/worldRecords.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { RESEARCH_FIRSTS_CAP, RESEARCH_GRANTS } from '../data/researchGrants.js';
import { getEmpireSeedProgram } from '../story/campaign47a/index.js';
import { spawnWorkingBattlefield, workingBattlefieldKilled } from './workingBattlefieldRuntime.js';
import { capitalBossBallastPosition, spawnCapitalActorOnce } from '../missions/capitalBossSpawn.js';
import { SET_PIECE_FOLLOW_ON_SOURCE, setPieceFollowOnBody, setPieceFollowOnOffer } from '../data/sandboxSetPieceFollowOns.js';
import { recordBeatStep } from '../story/campaign47a/index.js';
import { decorateCapitalBossSpawnSpec } from '../missions/capitalBossSpawn.js';
import { missionTargetSlotOf } from './missionShared.js';
import { ensureSpineBreakWorksite, isSpineBreakOperation, noteSpineBreakDisposition,
  spineBreakOutcome } from '../missions/spineBreakWorksite.js';
import { hasExplicitPickupAcceptance, finiteWholePickupAmount } from '../core/pickupAcceptance.js';
import { counted } from '../core/numberFormat.js';
import { readSurveySite } from '../missions/surveySites.js';
import {
  RACK_PIN_ROLE, laneFrom, lanePoint, laneReachWu, rackBowlBallThrown,
  rackBowlGunsFired, rackBowlHold, rackBowlOf, rackBowlPins, rackBowlRockOnRack, rackBowlTally,
  rackBowlWake, stagedShipActor,
} from '../missions/rackBowl.js';
import { trySpawn } from '../core/warnDedup.js';

// Hoisted out of _onEntityDestroyed: a destroyed receipt used to allocate this Set on every
// corpse in a burst. One frozen module-level row is identical — the membership test is all
// the call site ever needed.
const IGNORED_SPINE_BREAK_REMOVAL_REASONS = new Set([
  'run_reset', 'save_restore', 'spine_break_retry',
  'spine_break_stale_cast', 'spine_break_duplicate_cast',
]);

// fh2-passage-boulder: boundary removals are not destruction. The sector/save
// producers own recovery (durable adopt, else a fresh cast on re-entry), so a
// transient receipt neither fails the rope leg nor reissues a second boulder.
const ROPE_BOULDER_TRANSIENT_REMOVAL_REASONS = new Set([
  'run_reset', 'save_restore', 'sector_residency', 'evict', 'strip_full', 'serialize',
]);


// fh2-content-first-hour-hitch-iron-then-rope: `rope_deliver` stage derivation, module-level
// so the spawn branch can read it without depending on the caller's method set. Returns null
// for every mission that is not the Hitch rope leg (checked first, before any data import use).
function ropeDeliverStageFor(m) {
  if (!m || m.type !== 'tow_recovery' || !m.params) return null;
  if (m.params.starterJobId !== 'starter_hitch') return null;
  const job = starterJobForShip('ship_kestrel');
  const step = job && job.steps.find((row) => row && row.objectiveOp === 'rope_deliver');
  if (!step) return null;
  if (!HITCH_CLAIM_STAGE || step.claimBodyId !== HITCH_CLAIM_STAGE.claimBodyId) return null;
  return HITCH_CLAIM_STAGE;
}

export const missionObjectiveOps = {
  // Only surrenderRecovery can commit the live custody record. A copied
  // law receipt, duplicate tow or old mark from a reissued writ cannot pay.
  onHunterRecovery(entity, record, holderId) {
    const m = yardWritFor(this.state, entity);
    if (!m || m.id !== record.hunterWritId || record.entityId !== entity.id
      || record !== this.state.surrenderRecovery?.records?.[record.id]) return;
    const index = this.state.missions.active.indexOf(m);
    if (record.resolved && record.phase === 'custody') {
      if (holderId !== this.state.playerId || record.stationId !== YARD_WRIT.stationId) {
        this._failMission(m, index, 'rival_custody');
        return;
      }
      m.reward_cr = record.rewardCr;
      m.params.completionMethod = 'hunter_custody';
      m.objectiveProgress = m.objectiveTarget;
      this._completeMission(m, index);
      return;
    }
    if (record.phase === 'escaped') {
      this._failMission(m, index, 'prisoner_escaped');
      return;
    }
    if (record.phase === 'secured') m.params.yardCustody = 'secured';
    else if (record.recoveryKind === 'surrendered') m.params.yardCustody = 'yielded';
    else if (m.params.yardCustody) {
      delete m.params.yardCustody;
      m.reward_cr = m.params.yardDeadFee;
      delete m.params.yardDeadFee;
    }
    else return;
    if (m.params.yardCustody) {
      m.params.yardDeadFee ??= m.reward_cr;
      m.reward_cr = record.rewardCr;
    }
    m.mapLabel = yardWritObjective(m);
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id });
  },

  // The shadow uses the same physical latch as the counterplay raider. The mission owns
  // the contest clock; the attachment service owns the rope and its physics.
  _stepBlackLineTug(state, mission, escort, player, sample) {
    const now = Number(state.simTime) || 0;
    const tug = mission.params.blackLineTug || (mission.params.blackLineTug = { phase: 'watching', since: now });
    if (tug.phase === 'won' || tug.phase === 'lost') return tug.phase;
    if (!sample || !player.pos || !escort.pos) return 'watching';
    const towing = state.player?.tether?.active && state.player.tether.targetId === sample.id;
    if (!towing && (tug.phase === 'watching' || tug.phase === 'approaching')) return 'watching';
    if (tug.phase === 'watching' && now - tug.since < 3) return 'watching';
    const ctx = { state, bus: this.bus, helpers: this.helpers, registry: this.registry };
    if (tug.phase === 'watching' || tug.phase === 'approaching') {
      tug.phase = 'approaching';
      const result = applyCounterplayPhysical({ ctx, entity: escort,
        sensed: [{ id: sample.id, role: 'prize' }],
        decision: { verb: { kind: 'latch', targetRole: 'prize', maxRange: 180, restScale: 0.9 } } });
      if (!result.ok) return 'approaching';
      tug.phase = 'pulling';
      tug.lineId = result.attachment.id;
      tug.startedAt = now;
      tug.lastAt = now;
      tug.leadingFor = 0;
    }
    const line = state.combat?.attachments?.byId?.[tug.lineId];
    if (!line || line.state !== 'active') {
      tug.phase = 'won';
    } else {
      const pull = (hull, mass) => {
        const dx = hull.pos.x - sample.pos.x, dz = hull.pos.z - sample.pos.z;
        const length = Math.hypot(dx, dz);
        return length ? mass * (Math.cos(hull.rot || 0) * dx + Math.sin(hull.rot || 0) * dz) / length : 0;
      };
      const mass = Math.max(0, Number(player.mass) || Number(player.physicsBody?.mass) || 1);
      const elapsed = Math.max(0, now - tug.lastAt);
      tug.lastAt = now;
      tug.leadingFor = towing && pull(player, mass) > pull(escort, mass * 1.4) ? tug.leadingFor + elapsed : 0;
      if (tug.leadingFor >= 20) tug.phase = 'won';
      else if (now - tug.startedAt >= 20) tug.phase = 'lost';
    }
    if (tug.phase === 'won' || tug.phase === 'lost') {
      if (line?.state === 'active') applyCounterplayPhysical({ ctx, entity: escort,
        decision: { verb: { kind: 'cut', attachmentId: tug.lineId } } });
      if (tug.phase === 'lost' && towing) {
        const id = state.player.tether.attachmentId;
        const held = state.combat?.attachments?.byId?.[id];
        if (held?.state === 'active' && held.ownerId === player.id && held.targetId === sample.id) {
          applyCounterplayPhysical({ ctx, entity: player, decision: { verb: { kind: 'cut', attachmentId: id } } });
        }
      }
      tug.finishedAt = now;
      this.bus.emit(`tug:${tug.phase}`, { missionId: mission.id, playerId: player.id, escortId: escort.id, targetId: sample.id });
    }
    return tug.phase;
  },
  // =========================================================================================
  // OBJECTIVE TRACKING (event resolvers)
  // =========================================================================================
  _onTrade(p) {
    if (!p || !p.commodityId) return;
    // W-TENDER: a BUY at the desk market is tallied so the desk never counts its own ore bought
    // and sold straight back. Buys settle nothing else here.
    if (p.side === 'buy') { this._onTenderDeskBuy(p); this._onRefineryDeskBuy(p); return; }
    if (p.side !== 'sell') return;
    const stationId = p.stationId;
    const soldQty = Math.max(0, Math.floor(Number(p.qty) || 0));
    // fh2-u-ore-purity (fix round): desk-bought refined units sit at the FRONT of the
    // hold (first-in), so this sale spends them first and only the remainder can
    // progress a refinery supply order. Other bulk_trade orders keep the full qty.
    const refineryCountableQty = this._refinerySupplyCountableQty(p, soldQty);
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active' || m.type !== 'bulk_trade') continue;
      if (m.params.cmdtyId !== p.commodityId) continue;
      if (m.destStationId && stationId && m.destStationId !== stationId) continue; // sell at the named buyer
      const isRefinerySupply = m.source === 'refinerySupply'
        || !!(m.params && m.params.refinerySupply === true);
      const creditQty = isRefinerySupply ? refineryCountableQty : soldQty;
      if (creditQty <= 0) continue; // desk-bought units sold back: the refinery order does not progress
      m.objectiveProgress = Math.min(m.objectiveTarget, m.objectiveProgress + creditQty);
      if (m.objectiveProgress >= m.objectiveTarget) this._completeMission(m, i);
      else { this._refreshTrackedMissionNav(m); this.bus.emit('mission:updated', { missionId: m.id }); }
    }
    this._onTenderTrade(p, stationId);
    this._clearCompletedTradeWaypoint(p);
    // B1 now advances through its authored board mission, not an unrelated market sale.
  },

  /**
   * W-TENDER — the desk's count scores through the same trade event as bulk_trade's quota. The
   * completing sale races THIS system's own settlement (missions registers ahead of the clause
   * observer on the same bus), so the "sold before close" stamp the tender_window premium reads is
   * written HERE, before _completeMission settles the contract. The receipt's bend words stamp
   * from the trade payload's priceImpactPct; partial sales keep scoring until the lot completes.
   * A desk sale first pays down the ore bought at the desk market since accept
   * (m.tender.deskBoughtUnits) — only ore the pilot brought to the Forge counts toward the lot.
   */
  _onTenderTrade(p, stationId) {
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active' || !authoredTenderHaul(m)) continue;
      if (m.params.cmdtyId !== p.commodityId) continue;
      if (m.destStationId && stationId && m.destStationId !== stationId) continue; // sell at the desk
      const now = Number(this.state.simTime) || 0;
      const closeAt = Number(m.tender && m.tender.closeAtS);
      const soldQty = Math.max(0, Math.floor(Number(p.qty) || 0));
      const boughtAtDesk = m.tender ? Math.max(0, Math.floor(Number(m.tender.deskBoughtUnits) || 0)) : 0;
      if (m.tender && boughtAtDesk > 0) m.tender.deskBoughtUnits = Math.max(0, boughtAtDesk - soldQty);
      const countable = Math.max(0, soldQty - boughtAtDesk);
      if (countable <= 0) continue; // desk ore sold back to the desk: nothing the lot can count
      const impact = Number(p.priceImpactPct);
      if (Number.isFinite(impact)) m.params.deskBuyImpactPct = impact;
      m.objectiveProgress = Math.min(m.objectiveTarget, m.objectiveProgress + countable);
      if (m.objectiveProgress >= m.objectiveTarget) {
        const soldBeforeClose = Number.isFinite(closeAt) ? now <= closeAt : false;
        m.params.tenderSoldBeforeClose = soldBeforeClose;
        m.params.windowSpareS = Number.isFinite(closeAt) ? Math.max(0, closeAt - now) : null;
        if (!m._clauseState) m._clauseState = {};
        const runtime = m._clauseState.tender_window
          || (m._clauseState.tender_window = { count: 0 });
        if (!(runtime.satisfied || runtime.breached)) {
          runtime.count = 2;
          runtime.at = now;
          runtime.satisfied = soldBeforeClose === true;
        }
        this._completeMission(m, i);
      } else {
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id });
      }
    }
  },

  /**
   * W-TENDER — tally the contract ore the pilot BUYS at the desk market while the run is live, on
   * the run's own durable record. The next desk sales pay it down before they count, so the desk
   * market cannot fill its own lot. Buys anywhere else (the Tethys market top-off) are untouched.
   */
  _onTenderDeskBuy(p) {
    if (!p || p.side !== 'buy' || !p.commodityId || !p.stationId) return false;
    const qty = Math.max(0, Math.floor(Number(p.qty) || 0));
    if (qty <= 0) return false;
    let tallied = false;
    for (const m of this.state.missions.active || []) {
      if (!m || m.status !== 'active' || !authoredTenderHaul(m) || !m.tender) continue;
      if (m.params.cmdtyId !== p.commodityId) continue;
      if (!m.destStationId || m.destStationId !== p.stationId) continue;
      m.tender.deskBoughtUnits = Math.max(0, Math.floor(Number(m.tender.deskBoughtUnits) || 0)) + qty;
      tallied = true;
    }
    return tallied;
  },

  /**
   * fh2-u-ore-purity (fix round) — the money loop: a refinery supply order pays 1.6x
   * base for refined metals, and the same desk sells refined metals, so buy-at-desk /
   * sell-back / collect-reward farmed forever with no mining. Close it with the tender
   * guard's own mechanism, widened to the player ledger: every refined unit BOUGHT at
   * any station market lands in `state.player.deskBought` (per-good, created lazily —
   * a hold that never buys refined metals carries no field and no replay moves).
   * The counter predates any order, so buying first and accepting second helps nobody.
   * Only the refinery-supply good is tallied; every other market keeps its behaviour.
   */
  _onRefineryDeskBuy(p) {
    if (!p || p.side !== 'buy' || !p.commodityId || !p.stationId) return false;
    if (p.commodityId !== 'cmdty_refined_metals') return false;
    const qty = Math.max(0, Math.floor(Number(p.qty) || 0));
    if (qty <= 0) return false;
    const player = this.state && this.state.player;
    if (!player) return false;
    const ledger = player.deskBought && typeof player.deskBought === 'object'
      && !Array.isArray(player.deskBought)
      ? player.deskBought : (player.deskBought = {});
    ledger[p.commodityId] = Math.max(0, Math.floor(Number(ledger[p.commodityId]) || 0)) + qty;
    return true;
  },

  /**
   * fh2-u-ore-purity (fix round) — spend the desk-bought counter first-in against a
   * sale and return how much of the sale is countable toward a refinery supply
   * order: units the player mined/refined (or salvaged), never units bought at a
   * desk at any station. Runs on every refined sale at any station, so desk units
   * leave the hold's front of the queue whichever desk they are sold back to.
   * The counter is clamped to what the hold held before this sale (cargo is
   * already removed when the trade event lands), so units that left by another
   * route (jettison, a claim delivery) cannot haunt a later honest sale.
   */
  _refinerySupplyCountableQty(p, soldQty) {
    const qty = Math.max(0, Math.floor(Number(soldQty) || 0));
    if (!p || p.commodityId !== 'cmdty_refined_metals' || qty <= 0) return qty;
    const player = this.state && this.state.player;
    if (!player) return qty;
    const ledger = player.deskBought && typeof player.deskBought === 'object'
      && !Array.isArray(player.deskBought) ? player.deskBought : null;
    if (!ledger || !(Number(ledger[p.commodityId]) > 0)) return qty;
    const heldNow = Math.max(0, Math.floor(Number(
      player.cargo && player.cargo.items && player.cargo.items[p.commodityId]) || 0));
    const desk = Math.min(Math.max(0, Math.floor(Number(ledger[p.commodityId]) || 0)), heldNow + qty);
    const consumed = Math.min(desk, qty);
    const left = desk - consumed;
    if (left > 0) ledger[p.commodityId] = left; else delete ledger[p.commodityId];
    return qty - consumed;
  },

  _clearCompletedTradeWaypoint(p) {
    if (!p || p.side !== 'sell' || !p.stationId || !p.commodityId) return;
    const state = this.state;
    const nav = state.nav;
    const waypoint = nav && nav.waypoint;
    if (!waypoint || waypoint.kind !== 'trade') return;
    if (waypoint.stationId !== p.stationId || waypoint.commodityId !== p.commodityId) return;
    const cargoItems = state.player && state.player.cargo && state.player.cargo.items || {};
    if ((Number(cargoItems[p.commodityId]) || 0) > 0) return;
    nav.waypoint = null;
    nav.route = null;
    nav.autoTravel = false;
    this.bus.emit('nav:waypoint', null);
  },

  _onStarterCutCollected(p) {
    if (!p || p.collectorId !== this.state.playerId || !(p.acceptedAmount > 0)) return;
    const chip = this.state.entities.get(p.pickupId)?.data;
    if (!chip?.cutTicket || chip.commodityId !== p.commodityId) return;
    this._onMiningYield({ cutTicket: chip.cutTicket, minerId: p.collectorId,
      commodityId: p.commodityId, qty: 0, acceptedAmount: p.acceptedAmount });
  },

  _onMiningYield(p) {
    if (!p || !p.commodityId) return;
    // Ambient cutters publish the same yield facts. Only the player earns their contracts;
    // omitted identity remains compatible with legacy/headless player receipts.
    if (p.minerId === null || (p.minerId != null && p.minerId !== this.state.playerId)) return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (p.cutTicket && p.cutTicket !== m.id) continue;
      if (m.status === 'active' && m.type === 'recon_scan'
        && m.params && m.params.originSurveySample && m.params.surveyComplete) {
        const playerMined = p.minerId == null || p.minerId === this.state.playerId;
        const inSurveySector = this.state.world.currentSectorId === m.destSectorId;
        if (playerMined && inSurveySector && p.commodityId === m.params.sampleCmdtyId) {
          m.objectiveProgress = Math.min(m.objectiveTarget, m.objectiveProgress + Math.max(0, p.qty || 0));
          if (m.objectiveProgress >= m.objectiveTarget) this._completeMission(m, i);
          else { this._refreshTrackedMissionNav(m); this.bus.emit('mission:updated', { missionId: m.id }); }
          continue;
        }
      }
      if (m.status !== 'active' || m.type !== 'mining_quota') continue;
      if (m.params.cmdtyId !== p.commodityId) continue;
      // A starter cut pays only while the mining laser is fitted. The Drill Amp an older ticket
      // names is not asked for: Kessler's Swing Drive takes that mount.
      if (!starterMiningReceiptMatches(m, p, this.state)) continue;
      if (m.params.starterJobId) {
        if (!shipCarriesModule(activeOwnedShip(this.state), 'mod_mining_laser_s')) continue;
      }
      const collected = m.params.starterWorkdayVersion && m.params.starterJobId === 'starter_hitch'
        ? (p.acceptedAmount ?? p.qty) : p.qty;
      if (!Number.isFinite(collected) || collected < 0) continue;
      m.objectiveProgress = Math.min(m.objectiveTarget, m.objectiveProgress + collected);
      if (m.objectiveProgress >= m.objectiveTarget) this._completeMission(m, i);
      else { this._refreshTrackedMissionNav(m); this.bus.emit('mission:updated', { missionId: m.id }); }
    }
    if (!p.cutTicket && !(this.state.missions.active || []).some((m) => m.status === 'active' && m.storyTag === CONTRACT_47A_B0_TAG)) this._storyTrigger('mine', p);
  },

  _onBulkHaulDelivered(p) {
    if (!p || !p.stationId) return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active' || m.type !== BULK_HAUL_TYPE) continue;
      if (m.destStationId && m.destStationId !== p.stationId) continue;
      const massU = Math.max(0, Number(p.massU) || 0);
      m.objectiveProgress = Math.min(m.objectiveTarget, m.objectiveProgress + massU);
      if (m.objectiveProgress >= m.objectiveTarget) this._completeMission(m, i);
      else { this._refreshTrackedMissionNav(m); this.bus.emit('mission:updated', { missionId: m.id }); }
    }
  },

  _onSalvageCompleted(p) {
    if (!p || p.wreckId == null) return false;
    const wreck = this.state.entities && this.state.entities.get(p.wreckId);
    if (!wreck || wreck.type !== 'wreck') return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active' || m.type !== 'salvage_retrieval') continue;
      if (!m.params || m.params.setPieceObjective !== 'investigation_recover_box') continue;
      if (this.state.world.currentSectorId !== m.destSectorId) continue;
      // G1: the black box comes out of the chain's OWN placed wreck. A wreck bound to the offer
      // must be the authored hull (entity.data.uniqueWreckId); unbound legacy offers keep the
      // sector-wide rule. Any random scrap wreck no longer settles the story stage.
      const boundWreckId = m.params.wreckId || m.wreckId || (m.cause && m.cause.wreckId) || null;
      if (boundWreckId) {
        const wreckData = wreck && wreck.data;
        if (!wreckData || wreckData.uniqueWreckId !== boundWreckId) continue;
      }
      m.params.recoveredWreckId = p.wreckId;
      m.objectiveProgress = m.objectiveTarget;
      this._completeMission(m, i);
      return true;
    }
    // INF-066: mutation-successor recovery legs credit real salvage work. Loot the player's own
    // beam pulled from a wreck in the loss sector counts toward the contract commodity — the
    // goods are fungible scrap, so sector + commodity is the honest bound, and the dock
    // settlement below still requires the goods to be aboard before anything pays.
    if (p.loot && typeof p.loot === 'object') {
      const sectorNow = this.state.world && this.state.world.currentSectorId;
      for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
        const m = this.state.missions.active[i];
        if (!m || m.status !== 'active' || m.type !== 'salvage_retrieval') continue;
        if (!isMutationRecovery(m)) continue;
        const routing = mutationWreckRouting(m, sectorNow);
        if (!routing.sectorId || routing.sectorId !== sectorNow) continue;
        const cmdtyId = m.params && m.params.cmdtyId;
        const got = cmdtyId ? Math.max(0, Math.floor(Number(p.loot[cmdtyId]) || 0)) : 0;
        if (got <= 0) continue;
        const target = mutationRecoveryTarget(m.params);
        const before = m.objectiveProgress || 0;
        m.objectiveProgress = Math.min(target, before + got);
        if (m.objectiveProgress !== before) {
          this._refreshTrackedMissionNav(m);
          this.bus.emit('mission:updated', {
            missionId: m.id,
            objectiveProgress: m.objectiveProgress,
            salvageRecovered: true,
          });
          // INF-069: the client's reaction to the player's approach — once, on the first real
          // credit, persisted on the mission so Continue never repeats it.
          if (before <= 0 && m.params && !m.params.convoyClientReacted) {
            m.params.convoyClientReacted = true;
            const voice = convoyClientVoice(m, 'recovering', this._stationName(m.destStationId));
            if (voice) {
              this.bus.emit('comms:popup', {
                sender: voice.sender,
                text: voice.text,
                category: 'personal',
                ttl: 8,
              });
            }
          }
        }
      }
    }
    return false;
  },

  _onKill(p) {
    if (!p) return;
    observeCinderKill(this, p);
    recordFurnaceAftermathFact(this, p, 'lost');
    // Only an actual kill loses a disposal lot; residency despawn is not destruction.
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!authoredFurnaceWorksite(m)) continue;
      const body = this.state.entities?.get(p.id);
      if (!body || (p.entity && p.entity !== body) || body.alive !== false) continue;
      if (body?.id !== p.id || !isFurnaceOwnedLot(body, this.state) || body.data.furnaceMissionId !== m.id || body._furnaceTaken) continue;
      const lot = furnaceLots(m).find(row => row.entityId === p.id && row.slot === body.data.furnaceLotSlot && !row.received);
      if (!lot) continue;
      lot.lost = true;
      if (authoredFurnaceWorksite(m)) {
        m.params.furnaceLosses = furnaceAccounting(m).lost;
        delete m._extrasAnnounced;
        this.bus.emit('mission:updated', { missionId: m.id, furnaceLosses: m.params.furnaceLosses });
        this._sayStoryLine(`Disposal cargo lost: ${m.params.furnaceLosses}/3. Clear the site and account for the remaining pods; lost cargo earns no disposal pay.`, 6);
        if (m.objectiveProgress >= m.objectiveTarget && this._bookExtrasSatisfied(m)) {
          prepareFurnaceSettlement(this, m);
          this._completeMission(m, i);
        }
      } else this._failMission(m, i, 'payload_destroyed');
    }
    const byPlayer = p.killerId === this.state.playerId;
    if (!byPlayer) { this._voidLostBountyTargets(p); return; } // mission kills only count for the player
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active') continue;
      if (m.type !== 'bounty_hunt' && m.type !== 'patrol_clear') continue;
      // contractClauses observes this same synchronous event after missions. Never let the kill
      // objective pay/complete first; the observer will emit the one canonical breach intent.
      if (missionObservesClauseEvent(m, 'entity:killed')) continue;
      this._settleBountyTargetKill(m, i, p);
    }
  },

  /**
   * RC-34: a named board_writ mark is a person, not a template — once the hull dies
   * (player's guns, a rival hunter, or a void-for-lost-mark) the name goes on the
   * graveyard ledger and `rollBountyMark` never deals it again. Ledger lives on
   * `state.missions` so it saves/loads with the rest of the contract slice; absent
   * on old saves, minted lazily.
   */
  _recordBountyMarkDeath(m) {
    const name = m && m.storyTarget && m.storyTarget.role === 'board_writ' ? m.storyTarget.name : null;
    if (!name) return;
    const missions = this.state.missions;
    const ledger = Array.isArray(missions.killedMarkNames)
      ? missions.killedMarkNames
      : (missions.killedMarkNames = []);
    if (!ledger.includes(name)) ledger.push(name);
  },

  /**
   * Objective settlement for a bounty/patrol target kill. Called directly from the entity:killed
   * loop for clause-free missions, and via `contract:clauseSettledKill` for clause-observing ones
   * after contractClauses has judged the kill — a kill no clause fails must still complete.
   */
  _settleBountyTargetKill(m, i, p) {
    if (isWeighingOperation(m) && !isWeighingCasualty(this.state, m, p)) return;
    // Versioned refinery work is a cleared-place predicate, not fabricated kill credit.
    if (authoredFurnaceWorksite(m) || authoredCinderRoute(m)) return;
    if (!Array.isArray(m.targetEntityIds) || !m.targetEntityIds.includes(p.id)) return;
    if (m.storyTag === YARD_WRIT.storyTag && m.params?.yardCustody) {
      this._failMission(m, i, 'prisoner_lost');
      return;
    }
    if (m.params && m.params.requiredModule === 'mod_ram_plate') {
      if (!shipCarriesModule(activeOwnedShip(this.state), 'mod_ram_plate')) return;
      if (!isBlindPass(m) && !starterRamKill(p, this.state.playerId)) return;
    }
    if (m.storyTag === CONTRACT_47A_B2_TAG) {
      if (!registryWritForce(this.state, m, p)) return;
      this._resolveContract47aB2(m, i, 'force', p.id);
      return;
    }
    this._recordBountyMarkDeath(m);
    const defeated = this.state.entities && this.state.entities.get(p.id);
    const defeatedSlot = missionTargetSlotOf(defeated, m.id);
    if (defeatedSlot != null) {
      const completed = completedMissionTargetSlots(m);
      completed.add(defeatedSlot);
      m.completedTargetSlots = [...completed].sort((a, b) => a - b);
    }
    m.targetEntityIds = m.targetEntityIds.filter((id) => id !== p.id);
    m.objectiveProgress = Math.min(m.objectiveTarget, m.objectiveProgress + 1);
    if (m.objectiveProgress >= m.objectiveTarget && this._bookExtrasSatisfied(m)) this._completeMission(m, i);
    else {
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id });
      this._announceBookExtrasPending(m);
    }
  },

  /**
   * W-BOOKS-0-2 (§34.7): Book contract physical extras — the infested hauler's ore pods
   * into the CR-FEED intake (`furnaceFeedsNeeded`), the cinder mark's wreck into Rook's
   * booth ring (`rookDeliveryNeeded`). Kills alone do not settle a contract whose authored
   * disposal leg is still owed; the extras count through their own live signals and the
   * mission completes when BOTH halves stand.
   */
  _bookExtrasSatisfied(m) {
    const p = (m && m.params) || {};
    if (authoredFurnaceWorksite(m)) {
      const accounted = furnaceAccounting(m);
      if (accounted.received + accounted.lost < 3) return false;
    } else if (Number(p.furnaceFeedsNeeded) > 0 && (p.furnaceFeeds | 0) < p.furnaceFeedsNeeded) return false;
    if (authoredCinderRoute(m)) {
      if (!cinderExtrasSatisfied(m, this.state)) return false;
    } else if (Number(p.rookDeliveryNeeded) > 0 && (p.rookDeliveries | 0) < p.rookDeliveryNeeded) return false;
    // W-BOOKS-3-4: Feed the Maw — the maw must be stunned with hot slag before the tow
    // can leave the lane; a thrashing maw does not ride a Line out.
    if (Number(p.mawStunsNeeded) > 0 && (p.mawStuns | 0) < p.mawStunsNeeded) return false;
    return true;
  },

  _bookExtrasPending(m) {
    const p = (m && m.params) || {};
    const rows = [];
    if (Number(p.furnaceFeedsNeeded) > 0) {
      const accounted = authoredFurnaceWorksite(m) ? furnaceAccounting(m) : null;
      const left = Math.max(0, p.furnaceFeedsNeeded - (accounted ? accounted.received + accounted.lost : (p.furnaceFeeds | 0)));
      if (left > 0) rows.push(`feed ${left} more to the CR-FEED intake`);
    }
    if (Number(p.rookDeliveryNeeded) > 0) {
      const left = Math.max(0, p.rookDeliveryNeeded - (p.rookDeliveries | 0));
      if (left > 0) rows.push(`tow ${left} more wreck into Rook's booth ring`);
    }
    if (Number(p.mawStunsNeeded) > 0) {
      const left = Math.max(0, p.mawStunsNeeded - (p.mawStuns | 0));
      if (left > 0) rows.push(`stun the maw ${counted(left, 'more time', 'more times')} with hot slag`);
    }
    return rows;
  },

  _announceBookExtrasPending(m) {
    if (!m || m.objectiveProgress < m.objectiveTarget) return;
    const rows = this._bookExtrasPending(m);
    if (!rows.length || m._extrasAnnounced === rows.join('|')) return;
    m._extrasAnnounced = rows.join('|');
    this._sayStoryLine(`Kills cleared — still owed: ${rows.join('; ')}.`, 6);
  },

  _onFurnaceFed(p) {
    if (!p) return;
    if (recordFurnaceAftermathFact(this, p, 'received')) return;
    const sectorId = (this.state.world && this.state.world.currentSectorId) || null;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active' || !m.params || !(Number(m.params.furnaceFeedsNeeded) > 0)) continue;
      if (m.destSectorId && sectorId && m.destSectorId !== sectorId) continue;
      // A furnace can burn anything; this disposal contract pays only for its own lots.
      if (authoredFurnaceWorksite(m)) {
        if (!furnaceReceiptMatches(m, p, this.state.entities?.get(p.entityId))) continue;
        furnaceLots(m)[p.lotSlot].received = true;
        // The owner stamps the casing entitlement at the third validated receipt; the
        // intake-side reconciler only reads the worksite record this writes. An invalid
        // saved ledger is paused cargo — it entitles nothing.
        if (!m.params.furnaceLedgerInvalid && !m.params.furnaceCasing
          && furnaceLots(m).every(lot => lot.received === true)) {
          m.params.furnaceCasing = newFurnaceCasingRecord();
        }
      }
      m.params.furnaceFeeds = Math.min(m.params.furnaceFeedsNeeded, (m.params.furnaceFeeds | 0) + 1);
      delete m._extrasAnnounced;
      const callout = authoredFurnaceWorksite(m) ? furnaceLotCallout(m, p.lotSlot) : null;
      if (callout) this._sayStoryLine(callout, 4);
      if (m.objectiveProgress >= m.objectiveTarget && this._bookExtrasSatisfied(m)) {
        prepareFurnaceSettlement(this, m);
        this._completeMission(m, i);
      } else {
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id, furnaceFeeds: m.params.furnaceFeeds });
        if (!callout) this._sayStoryLine(`CR-FEED intake: ${m.params.furnaceFeeds}/${m.params.furnaceFeedsNeeded}`, 4);
      }
      return;
    }
  },

  _onRookWreckDelivered(p) {
    // The book counts Rook's pad only — the rival laundry ring does not settle
    // a "tow it to Rook's booth" contract. Legacy emitters carry no standId.
    if (!p || (p.standId != null && p.standId !== 'rook')) return;
    const sectorId = (this.state.world && this.state.world.currentSectorId) || null;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active' || !m.params || !(Number(m.params.rookDeliveryNeeded) > 0)) continue;
      if (m.destSectorId && sectorId && m.destSectorId !== sectorId) continue;
      if (authoredCinderRoute(m)) {
        if (!acceptCinderRookReceipt(this, m, p)) continue;
        delete m._extrasAnnounced;
        this._sayStoryLine(m.objectiveProgress >= m.objectiveTarget
          ? 'Rook logged the marked Cinder hull. All three lane clearances are filed.'
          : 'Rook logged the marked Cinder hull. The remaining lane clearances are still owed.', 5);
        driveCinderRoute(this, m);
        return;
      }
      m.params.rookDeliveries = (m.params.rookDeliveries | 0) + 1;
      delete m._extrasAnnounced;
      if (m.objectiveProgress >= m.objectiveTarget && this._bookExtrasSatisfied(m)) {
        this._completeMission(m, i);
      } else {
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id, rookDeliveries: m.params.rookDeliveries });
        this._sayStoryLine(`Rook's book: wreck logged ${m.params.rookDeliveries}/${m.params.rookDeliveryNeeded}`, 4);
      }
      return;
    }
  },

  /**
   * A kill contractClauses judged clean — no clause failed, so the mission owes whatever the
   * entity:killed loop would have done with it. Same dispatch as _onKill: non-player kills
   * take the INF-067 fair-void half (deposit back, never credited), and only bounty/patrol
   * targets settle — an escortee also sits in targetEntityIds and must never "complete".
   */
  _onClauseSettledKill(p) {
    if (!p || !p.missionId) return;
    const byPlayer = p.killerId === this.state.playerId;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.id !== p.missionId || m.status !== 'active') continue;
      if (!byPlayer) {
        const gone = (id) => {
          const e = this.state.entities && this.state.entities.get(id);
          if (!e || e.alive === false) return true;
          return !!(p.entity && id === p.entityId && e !== p.entity);
        };
        if (bountyTargetLost(m, p.entityId, gone)) { this._recordBountyMarkDeath(m); this._failMission(m, i, 'target_lost'); }
        else if (externalTargetLoss(m, p.entityId, gone)) this._settleExternalTargetLoss(m, i, p);
        continue;
      }
      if (m.type !== 'bounty_hunt' && m.type !== 'patrol_clear') continue;
      this._settleBountyTargetKill(m, i, { ...p, id: p.entityId });
    }
  },

  /**
   * INF-067 + FB-068: a tagged contract target destroyed by someone else. When the mark is gone
   * with the objective unmet, the contract voids fairly (no penalty, deposit back) instead of
   * stranding the player in a mission whose destination no longer exists. Never respawns the
   * target. A bounty keeps its own reason word; every other contract type whose objective just
   * became physically unreachable settles through 'failed_external' with the cause named.
   */
  _voidLostBountyTargets(p) {
    if (!p || p.id == null) return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (authoredCinderRoute(m)) continue;
      if (missionObservesClauseEvent(m, 'entity:killed')) continue;
      if (isWeighingOperation(m)) {
        // A finite lane clearance observes real destruction, including terrain or
        // another actor. Keep the actual killer unchanged: this is mission progress,
        // never a fabricated player kill or an extra bounty payment. Missing or
        // merely unloaded bodies do not qualify, and a dead slot never respawns.
        if (isWeighingCasualty(this.state, m, p)) this._settleBountyTargetKill(m, i, p);
        continue;
      }
      // A runner that flies into the pilot's plate is rammed, not lost to somebody else.
      if (m.params?.requiredModule === 'mod_ram_plate' && p.impactorId === this.state.playerId
        && m.type === 'bounty_hunt') {
        this._settleBountyTargetKill(m, i, p);
        continue;
      }
      const gone = (id) => {
        const e = this.state.entities && this.state.entities.get(id);
        if (!e || e.alive === false) return true;
        return !!(p.entity && id === p.id && e !== p.entity);
      };
      if (bountyTargetLost(m, p.id, gone)) {
        this._recordBountyMarkDeath(m);
        this._failMission(m, i, 'target_lost');
      } else if (externalTargetLoss(m, p.id, gone)) {
        this._settleExternalTargetLoss(m, i, p);
      }
    }
  },

  /**
   * FB-068: honest settlement for a contract objective destroyed by a non-player actor. The
   * contract voids — deposit refunded, no rep penalty — and the receipt names what took it down
   * (gunnery / an explosive / the rocks / a collision) from the shared kill-causality vocabulary.
   * The loss-site stamp routes the recovery successor to where the objective actually died.
   */
  _settleExternalTargetLoss(m, i, p) {
    if (!m || m.status !== 'active') return;
    // Authored chains own their own failure branches — a third-party kill on a campaign 47-A
    // leg, a heist objective, or an authored set piece is the chain's call to make, never a
    // generic void. Mirrors the refusal set _mutateInsteadOfFail already honors. Career legs
    // carry a storyTag but are ordinary physical contracts and settle here like any other.
    if (m.heist || m.type === AUTHORED_SET_PIECE_TYPE || setPieceCauseOf(m)
      || m.campaign47aBeat != null
      || String(m.storyTag || '').startsWith('campaign47a:')) return;
    const causal = compactKillCausality(p, this.state.playerId);
    const CAUSE_LABEL = {
      kinetic: 'gunnery',
      explosive: 'an explosive',
      terrain_collision: 'the rocks',
      ship_collision: 'a collision',
      generic: 'another crew',
    };
    m.params = m.params || {};
    m.params.externalCause = causal.cause;
    m.params.externalCauseFamily = killCauseFamily(causal.cause);
    m.params.externalKillerId = p && p.killerId != null ? p.killerId : null;
    m.params.externalCauseLabel = `the objective went down to ${CAUSE_LABEL[causal.cause] || CAUSE_LABEL.generic}`;
    this._recordBountyMarkDeath(m);
    this._stampPhysicalLossSite(m, p);
    this._failMission(m, i, 'failed_external');
  },

  _resolveSpineBreakCargoLoss(m, index, entity, kind) {
    if (!isSpineBreakOperation(m) || !entity || entity.data?.spineBreakContainer !== true
        || String(entity.data.spineBreakMissionId) !== String(m.id)) return false;
    const worksite = ensureSpineBreakWorksite(m);
    if (!worksite || entity.data.spineBreakAttempt !== worksite.attempt
        || entity.data.spineId !== worksite.spineId
          && !(entity.data.spineLoose === true && entity.data.lostFromSpineId === worksite.spineId)
        || entity.data.spineBreakTugId !== worksite.tugId
        || entity.data.spineBreakTugGeneration !== worksite.tugGeneration) return false;
    const row = worksite.containers.find((entry) => entry.id === entity.id
      && entry.attempt === worksite.attempt && entry.spineId === worksite.spineId
      && (entry.generation == null || entry.generation === entity.occupantGeneration));
    if (!row) return false;
    noteSpineBreakDisposition(m, row.index, kind);
    const outcome = this._refreshSpineBreakProgress(m) || spineBreakOutcome(this.state, m);
    if (outcome.status === 'unrecoverable') {
      if (this._retrySpineBreakAttempt(m, { reason: `manifest_${kind}` })) {
        this.bus.emit('toast', {
          text: 'Too much of the manifest is gone. Meridian has sent one fresh train and six new boxes.',
          kind: 'warn', ttl: 5,
        });
      } else {
        worksite.status = 'failed';
        this._failMission(m, index, `spine_break_${kind}_unrecoverable`);
      }
    }
    this.bus.emit('mission:updated', { missionId: m.id, spineBreakDisposition: kind, index: row.index });
    return true;
  },

  _onSpineBreakCargoCollected(p) {
    if (!p || p.pickupId == null) return;
    if (hasExplicitPickupAcceptance(p) && !(finiteWholePickupAmount(p.acceptedAmount) > 0)) return;
    const entity = this.state.entities && this.state.entities.get(p.pickupId);
    if (!entity || entity.data?.spineBreakContainer !== true) return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!isSpineBreakOperation(m) || m.status !== 'active') continue;
      this._resolveSpineBreakCargoLoss(m, i, entity, 'stolen');
    }
  },

  _onEntityDestroyed(p) {
    if (!p || p.id == null) return;
    // PQ-019C: a destroyed capsule is a `payload_destroyed` CANDIDATE, arbitrated against whatever
    // else happened this tick — not an immediate failure. It is stamped from the live tick because
    // this listener runs synchronously with the destruction that caused it.
    this._heistEach((h) => heistMissionRuntime.onEntityDestroyed(this._heistCtx(), h, p.id));
    // The Book 4 mission owns its train and retries one complete cast before it can fail.
    // Do not treat Continue cleanup or the owner's retry retirement as a real loss.
    const ignoredSpineBreakRemoval = IGNORED_SPINE_BREAK_REMOVAL_REASONS.has(p.reason);
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!isSpineBreakOperation(m) || m.status !== 'active' || ignoredSpineBreakRemoval) continue;
      const worksite = ensureSpineBreakWorksite(m);
      const destroyed = p.entity;
      if (!worksite || !destroyed || destroyed.id !== p.id) continue;
      if (m._escorteeId === p.id) {
        if (destroyed.occupantGeneration !== worksite.tugGeneration
            || destroyed.data?.spineBreakTug !== true
            || String(destroyed.data?.spineBreakMissionId) !== String(m.id)
            || destroyed.data?.spineBreakAttempt !== worksite.attempt
            || destroyed.data?.spineId !== worksite.spineId) continue;
        if (this._retrySpineBreakAttempt(m, { ...p, reason: p.reason || 'tug_lost' })) continue;
        worksite.status = 'failed';
        this._failMission(m, i, 'spine_break_tug_lost');
        continue;
      }
      if (destroyed.data?.spineBreakContainer === true) {
        this._resolveSpineBreakCargoLoss(m, i, destroyed, 'lost');
        continue;
      }
    }

    // Escort fail: the escortee entity died. Stamp the loss site first (INF-066) — the
    // destroy payload's last pos is the only pointer to the hull, and the entity row is
    // already deleted, so the salvage successor routes to the true wreck from this stamp.
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (isSpineBreakOperation(m)) continue; // handled by the mission-owned retry above
      if (m.status !== 'active' || m.type !== 'escort') continue;
      // The id can have recycled onto a replacement escortee before this queued receipt
      // flushes: the destroyed occupant must still be the hull this mission bound, not
      // merely whatever held the id. A mission stamped before generations existed keeps
      // the plain id match (generation == null fails open).
      const escortReceiptIsOurs = m._escorteeId != null && m._escorteeId === p.id
        && (p.entity == null || m._escorteeGeneration == null
          || p.entity.occupantGeneration === m._escorteeGeneration);
      if (escortReceiptIsOurs) {
        const site = escortLossSite(p.pos, this.state.world && this.state.world.currentSectorId);
        if (site) {
          m._escorteeSectorId = site.sectorId;
          m._escorteeWreckPos = site.wreckPos;
          // params.* rides serialize for anything that reads the failing row after a save;
          // the successor's own lostSectorId/lostWreckPos are minted off this stamp anyway.
          m.params = m.params || {};
          m.params.lostSectorId = site.sectorId;
          m.params.lostWreckPos = site.wreckPos;
        }
        this._failMission(m, i, 'escortee_lost');
      } else if (p.data && p.data.escortee === true && String(missionIdentityOf(p)) === String(m.id)) {
        // A wing hauler of this convoy died: the job survives, but the fee settles short at dock.
        m.params = m.params || {};
        m.params.convoyLost = (m.params.convoyLost || 0) + 1;
        this.bus.emit('toast', { text: 'Convoy hauler down — the fee settles short at dock', kind: 'warn', ttl: 4 });
      }
    }
    this._onPhysicalEntityDestroyed(p);
  },

  _onScan(p) {
    this._identifyContract47aB2(p || {});
    // Sensor Array L (and any future scanRpBonus module): ordinary freeflight scan pulses grant
    // research points through the missions researchPoints writer — the module flag was previously dead.
    this._grantFittedScanRpBonus(p || {});
    // recon_scan: one pulse fired close to an unread survey site is one unit of progress.
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active' || m.type !== 'recon_scan') continue;
      if (m.params?.mercyIncidentId || m.params?.wreckCourtCaseId) continue;
      // Wreck-bound set-piece scans (long_read rumor survey + the four D13-D16 chain openings)
      // are aimed at one placed authored hull. A generic sector pulse must never finish them;
      // completion arrives from uniqueWreck:bearingFixed when the placed wreck is actually scanned.
      if (m.params && WRECK_BOUND_SET_PIECE_OBJECTIVES.has(m.params.setPieceObjective)) continue;
      // Authored landmark probes settle only from scanner's exact physical signal result below.
      // A generic sector pulse must never finish a job aimed at one named hull.
      if (m.params && m.params.landmarkProbe) continue;
      // POI causal recon is not a pulse counter. Scanner must first classify, then track, then
      // physically investigate the exact durable mission entity via signal:investigated.
      if (m.params && m.params.poiSignalFollowup) continue;
      // only count if the player is in the mission's target sector
      if (this.state.world.currentSectorId !== m.destSectorId) continue;
      if (m.params && m.params.originSurveySample) {
        if (m.params.surveyComplete) continue;
        const targetId = p && p.targetId;
        const target = targetId != null && this.state.entities && this.state.entities.get(targetId);
        const asteroidReading = !!(p && p.found && Number(p.found.asteroids) > 0)
          || !!(target && target.type === 'asteroid');
        if (!asteroidReading) continue;
        m.params.surveyComplete = true;
        m.objectiveProgress = Math.max(1, m.params.scanTargets || 1);
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', {
          missionId: m.id,
          objectiveProgress: m.objectiveProgress,
          surveyComplete: true,
        });
        continue;
      }
      const read = readSurveySite(this.state, m);
      if (read === m.objectiveProgress) continue;
      m.objectiveProgress = read;
      if (m.objectiveProgress >= m.objectiveTarget) this._completeMission(m, i);
      else { this._refreshTrackedMissionNav(m); this.bus.emit('mission:updated', { missionId: m.id }); }
    }
  },

  /**
   * Ambient freeflight scan RP from fitted modules (`mods.scanRpBonus`). Only fires when the pulse
   * actually found something (asteroid/wreck/anomaly/signal), so empty spam does not mint RP.
   * Missions remains the sole positive researchPoints writer for this seam.
   */
  _grantFittedScanRpBonus(payload) {
    const state = this.state;
    if (!state || !state.player) return 0;
    const bonus = Math.max(0, Math.round(maxFittedModuleMod(state, 'scanRpBonus', 0)));
    if (!(bonus > 0)) return 0;
    const found = payload && payload.found && typeof payload.found === 'object' ? payload.found : null;
    const signalCount = Math.max(0, Number(payload && payload.signalCount) || 0);
    const foundCount = found
      ? Math.max(0, Number(found.asteroids) || 0)
        + Math.max(0, Number(found.wrecks) || 0)
        + Math.max(0, Number(found.anomalies) || 0)
      : 0;
    if (foundCount + signalCount <= 0) return 0;
    state.player.researchPoints = (state.player.researchPoints || 0) + bonus;
    if (this.bus) {
      this.bus.emit('research:pointsChanged', {
        researchPoints: state.player.researchPoints,
        source: 'scan_rp_bonus',
        granted: bonus,
      });
    }
    return bonus;
  },

  /**
   * Bounded one-time-firsts ledger under state.player.researchFirsts. Each key is
   * `${scope}:${durableId}` → simTime of the grant. Absent on older saves; created lazily so
   * the golden save shape is unchanged until a first actually pays.
   */
  _ensureResearchFirsts(state) {
    const player = state && state.player;
    if (!player) return null;
    if (!player.researchFirsts || typeof player.researchFirsts !== 'object'
        || Array.isArray(player.researchFirsts)) {
      player.researchFirsts = {};
    }
    return player.researchFirsts;
  },

  /**
   * Pay one entry of RESEARCH_GRANTS for `eventName` once per durable discovery record.
   * Returns the RP granted (0 when deduped or the payload lacks its dedup field).
   */
  _grantResearchFirst(eventName, payload) {
    const spec = RESEARCH_GRANTS[eventName];
    const state = this.state;
    if (!spec || !state || !state.player) return 0;
    // A repeatable contract row must not become a first, even if something emits it.
    if (spec.repeatable === true) return 0;
    const rawId = payload ? payload[spec.field] : null;
    if (rawId == null || rawId === '') return 0;
    const firsts = this._ensureResearchFirsts(state);
    const key = `${spec.scope}:${rawId}`;
    if (firsts[key] != null) return 0;
    const keys = Object.keys(firsts);
    if (keys.length >= RESEARCH_FIRSTS_CAP) {
      // Evict the oldest stamp so a brand-new first still pays; the cap bounds save size.
      let oldestKey = null;
      let oldestAt = Infinity;
      for (const k of keys) {
        const at = Number(firsts[k]);
        if (Number.isFinite(at) && at < oldestAt) { oldestAt = at; oldestKey = k; }
      }
      if (oldestKey) delete firsts[oldestKey];
    }
    firsts[key] = Math.max(0, Number(state.simTime) || 0);
    const rp = Math.max(0, Math.round(spec.rp) || 0);
    if (!(rp > 0)) return 0;
    state.player.researchPoints = (state.player.researchPoints || 0) + rp;
    this.bus.emit('research:pointsChanged', {
      researchPoints: state.player.researchPoints,
      source: `first:${eventName}`,
      scope: spec.scope,
      granted: rp,
    });
    return rp;
  },

  /**
   * After the one-time firsts ledger is full, a completed research contract still
   * pays the RESEARCH_GRANTS `research:contract` row, at most dailyCap times per
   * sim-day. The day count is not a researchFirsts key, so dedupe and the 256 cap
   * stay intact. Kills and bounty settlements are not this row.
   */
  _grantCappedResearchContract(mission) {
    const spec = RESEARCH_GRANTS['research:contract'];
    const state = this.state;
    if (!spec || spec.repeatable !== true || !state || !state.player || !mission) return 0;
    const types = spec.types;
    if (!Array.isArray(types) || types.includes(mission.type) !== true) return 0;
    const firsts = state.player.researchFirsts;
    const filled = firsts && typeof firsts === 'object' ? Object.keys(firsts).length : 0;
    if (filled < RESEARCH_FIRSTS_CAP) return 0;
    const cap = Math.max(0, Math.round(Number(spec.dailyCap)) || 0);
    if (!(cap > 0)) return 0;
    const rp = Math.max(0, Math.round(Number(spec.rp)) || 0);
    if (!(rp > 0)) return 0;
    const dayKey = this._dayKey();
    const ledger = state.player.researchContractDay;
    const count = ledger && ledger.dayKey === dayKey ? (Number(ledger.count) || 0) : 0;
    if (count >= cap) return 0;
    state.player.researchContractDay = { dayKey, count: count + 1 };
    state.player.researchPoints = (state.player.researchPoints || 0) + rp;
    this.bus.emit('research:pointsChanged', {
      researchPoints: state.player.researchPoints,
      source: 'research:contract',
      scope: spec.scope,
      granted: rp,
      dayKey,
      dailyCount: count + 1,
      dailyCap: cap,
    });
    return rp;
  },

  /**
   * The fighter's and miner's RP faucet. A completed contract whose type matches a repeatable
   * RESEARCH_GRANTS row that names a `requiresNode` (research:bounty, research:mining) pays
   * `rp + perRiskTier * riskTier`, at most `dailyCap` times per sim-day, counted per row in
   * state.player.researchGrantDays. Nothing is paid until the player already owns the row's
   * first-node (the stranding guard: RP must never pull a pilot into the entry purchase, and
   * the entry node costs no RP). Returns the RP granted across rows (0 when guarded or capped).
   */
  _grantCareerContractResearch(mission) {
    const state = this.state;
    if (!state || !state.player || !mission) return 0;
    const owned = Array.isArray(state.player.researchedNodes) ? state.player.researchedNodes : [];
    let total = 0;
    for (const rowKey of Object.keys(RESEARCH_GRANTS)) {
      const spec = RESEARCH_GRANTS[rowKey];
      if (!spec || spec.repeatable !== true || !spec.requiresNode) continue;
      if (!Array.isArray(spec.types) || spec.types.includes(mission.type) !== true) continue;
      if (owned.includes(spec.requiresNode) !== true) continue;
      const cap = Math.max(0, Math.round(Number(spec.dailyCap)) || 0);
      if (!(cap > 0)) continue;
      const tier = Math.max(0, Math.min(4, Math.round(Number(mission.riskTier)) || 0));
      const rp = Math.max(0, Math.round(Number(spec.rp) + (Number(spec.perRiskTier) || 0) * tier) || 0);
      if (!(rp > 0)) continue;
      const dayKey = this._dayKey();
      let ledgers = state.player.researchGrantDays;
      if (!ledgers || typeof ledgers !== 'object' || Array.isArray(ledgers)) {
        ledgers = {};
        state.player.researchGrantDays = ledgers;
      }
      const ledger = ledgers[rowKey];
      const count = ledger && typeof ledger === 'object' && ledger.dayKey === dayKey
        ? Math.max(0, Math.floor(Number(ledger.count)) || 0) : 0;
      if (count >= cap) continue;
      ledgers[rowKey] = { dayKey, count: count + 1 };
      state.player.researchPoints = (state.player.researchPoints || 0) + rp;
      // SHIFT-18: a bounty grant names its quarry when the settled contract carries one.
      // storyTarget.name is the mark stamped on the hull at spawn, read off the mission
      // being granted — never minted here. Absent on unnamed writs and the mining row.
      const quarryName = rowKey === 'research:bounty'
        && mission.storyTarget && typeof mission.storyTarget.name === 'string'
        && mission.storyTarget.name.trim()
        ? mission.storyTarget.name.trim() : null;
      this.bus.emit('research:pointsChanged', {
        researchPoints: state.player.researchPoints,
        source: rowKey,
        scope: spec.scope,
        granted: rp,
        dayKey,
        dailyCount: count + 1,
        dailyCap: cap,
        ...(quarryName ? { quarryName } : {}),
      });
      total += rp;
    }
    return total;
  },

  _onLandmarkProbeScan(payload) {
    if (!payload || !Array.isArray(payload.signals) || !payload.sectorId) return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const mission = this.state.missions.active[i];
      const probe = mission && mission.params && mission.params.landmarkProbe;
      if (!mission || mission.status !== 'active' || mission.type !== 'recon_scan' || !probe) continue;
      if (payload.sectorId !== mission.destSectorId || probe.sectorId !== mission.destSectorId) continue;
      if (this.state.world.currentSectorId !== probe.sectorId) continue;

      const target = this._livePoiEntity(probe.sectorId, probe.poiId);
      const player = this.state.entities && this.state.entities.get(this.state.playerId);
      if (!target || !player || !target.pos || !player.pos) continue;
      const maxRangeWu = Math.max(1, Math.min(300, Number(probe.maxRangeWu) || 300));
      const signalKind = typeof probe.signalKind === 'string' && probe.signalKind ? probe.signalKind : 'archive';
      if (distSq(target.pos, player.pos) > maxRangeWu * maxRangeWu) continue;
      const signal = payload.signals.find((row) => row
        && String(row.entityId) === String(target.id)
        && row.sourceKind === signalKind
        && Number(row.stage) >= 3
        && Number(row.distance) <= maxRangeWu);
      if (!signal) continue;

      const artifact = probe.artifact;
      if (!artifact || !artifact.id || !artifact.title || !artifact.body) return false;
      const returnedAt = Number(this.state.simTime) || 0;
      probe.returned = true;
      probe.returnedAt = returnedAt;
      probe.signalId = signal.id || null;
      mission.objectiveProgress = mission.objectiveTarget;
      this.bus.emit('landmark:artifactRecovered', {
        questId: probe.questId || mission.sourceOfferId,
        missionId: mission.id,
        sectorId: probe.sectorId,
        poiId: probe.poiId,
        targetRef: landmarkRecoveryRef(probe),
        signalId: signal.id || null,
        artifact: { ...artifact },
        returnedAt,
      });
      this._completeMission(mission, i);
      return true;
    }
    return false;
  },

  /**
   * G1: reconcile a wreck-bound set-piece stage at accept time. If the chain's hull is already
   * known (a repeat run over a scanned/salvaged wreck, or a free-roam scan before accepting),
   * the stage completes against the durable bearing instead of demanding new world work — the
   * same reconcile precedent long_read's known-bearing opening follows.
   */
  _startWreckBoundStageObjective(mission) {
    const params = mission && mission.params;
    if (!mission || mission.status !== 'active' || !params) return false;
    const objective = params.setPieceObjective;
    const wreckId = params.wreckId || mission.wreckId || (mission.cause && mission.cause.wreckId);
    if (!wreckId) return false;
    const own = this.state.player && this.state.player.uniqueWrecks;
    const bearing = own && own.bearings && own.bearings[wreckId];
    if (!bearing) return false;

    if (WRECK_BOUND_SET_PIECE_OBJECTIVES.has(objective)) {
      // Only 'rumored' still owes the scan; fixed/decision/salvaged proves the hull was read.
      if (bearing.phase === 'rumored') return false;
      return this._onLongReadBearingFixed({
        wreckId,
        sectorId: mission.destSectorId,
        phase: bearing.phase,
      });
    }

    if (objective === 'investigation_recover_box') {
      // The box already left the hull: decision pending or fully salvaged proves the recovery.
      if (bearing.phase !== 'decision' && bearing.phase !== 'salvaged') return false;
      const index = this.state.missions.active.indexOf(mission);
      if (index < 0) return false;
      params.recoveredWreckId = wreckId;
      mission.objectiveProgress = mission.objectiveTarget;
      this._completeMission(mission, index);
      return true;
    }
    return false;
  },

  _startLongReadObjective(mission) {
    const params = mission && mission.params;
    if (!mission || mission.status !== 'active' || !params) return false;
    const objective = params.setPieceObjective;
    const wreckId = params.wreckId || mission.wreckId || mission.cause && mission.cause.wreckId;
    const isLongReadFamily = String(objective || '').startsWith('long_read_')
      || String(objective || '').startsWith('choir_');
    if (!wreckId || !isLongReadFamily) return false;
    const own = this.state.player && this.state.player.uniqueWrecks;
    const bearing = own && own.bearings && own.bearings[wreckId];

    if (objective === 'long_read_rumor_survey') {
      if (bearing) {
        params.rumorPurchased = true;
        mission.objectiveProgress = Math.max(1, mission.objectiveProgress || 0);
        if (bearing.phase === 'fixed' || bearing.phase === 'decision' || bearing.phase === 'salvaged') {
          this._onLongReadBearingFixed({ wreckId, sectorId: mission.destSectorId, phase: bearing.phase });
        } else {
          this._refreshTrackedMissionNav(mission);
          this.bus.emit('mission:updated', { missionId: mission.id, objectiveProgress: mission.objectiveProgress });
        }
        return true;
      }
      const eventName = LONG_READ_RUMOR_EVENT[params.channelId || mission.channelId];
      if (!eventName) return false;
      // mission:accepted was the native Pale-Coil carrier immediately above this hook. If the
      // unique-wreck owner is absent, do not recursively publish a second lifecycle event.
      if (eventName === 'mission:accepted') return false;
      this.bus.emit(eventName, {
        sourceRef: params.sourceRef || mission.sourceRef,
        wreckId,
        channelId: params.channelId || mission.channelId,
        text: mission.summary || `Purchased bearing source for ${params.wreckName || wreckId}.`,
        sender: 'DRIFT BROKER',
        kind: 'mission_rumor_purchase',
      });
      return true;
    }

    if (SET_PIECE_RECOVERY_OBJECTIVES.has(objective)) {
      if (this._longReadComplicationObserved(mission)) params.complicationObserved = true;
      if (bearing && (bearing.phase === 'decision' || bearing.phase === 'salvaged')) {
        this._onLongReadDecisionReady({ wreckId, sectorId: mission.destSectorId, phase: bearing.phase });
      } else {
        this._refreshTrackedMissionNav(mission);
        this.bus.emit('mission:updated', {
          missionId: mission.id,
          complicationObserved: !!params.complicationObserved,
        });
      }
      return true;
    }

    if (SET_PIECE_DISPOSITION_OBJECTIVES.has(objective) && params.wreckChoiceId) {
      if (bearing && bearing.phase === 'salvaged') {
        if (bearing.choiceId !== params.wreckChoiceId) return false;
        return this._onLongReadResolved({
          wreckId,
          choiceId: bearing.choiceId,
          outcome: bearing.outcome || null,
          reconciled: true,
        });
      }
      this.bus.emit('uniqueWreck:choose', {
        wreckId,
        choiceId: params.wreckChoiceId,
        missionId: mission.id,
        chainId: mission.cause && mission.cause.chainId || null,
      });
      return true;
    }
    return false;
  },

  _longReadComplicationObserved(mission) {
    const params = mission && mission.params || {};
    const wreckId = params.wreckId || mission && mission.wreckId
      || mission && mission.cause && mission.cause.wreckId;
    const own = this.state.player && this.state.player.uniqueWrecks;
    if (!wreckId || !own) return !!params.complicationObserved;
    const complications = own.complications && Object.values(own.complications) || [];
    if (complications.some((record) => record && record.wreckId === wreckId
      && record.status !== 'scheduled')) return true;
    const bearing = own.bearings && own.bearings[wreckId];
    return !!params.complicationObserved
      || !!(params.hasReactorComplication && bearing && bearing.reactorDueAt != null)
      // Reaching the decision phase proves the live salvage crossed the wreck's authored hazard
      // context/approach gate. That is the complication for wrecks without a separate encounter.
      || !!(params.hasHazardComplication && bearing
        && (bearing.phase === 'decision' || bearing.phase === 'salvaged'));
  },

  _reconcilePostedLongReadOpening(wreckId, phase = 'rumored') {
    if (!wreckId) return false;
    let changed = false;
    for (const [stationId, board] of Object.entries(this.state.missions.boards || {})) {
      if (!board || !Array.isArray(board.slots)) continue;
      let boardChanged = false;
      for (const offer of board.slots) {
        const cause = setPieceCauseOf(offer);
        const params = offer && offer.params;
        // Wreck-bound chain openings reconcile the same way: a bearing already in the ledger
        // is the durable fact, whatever epoch originally posted the survey stage.
        if (!cause || (cause.archetypeId !== 'long_read' && cause.archetypeId !== 'choir_vigil')
          || cause.stageIndex !== 0 || !params
          || (cause.wreckId || offer.wreckId || params.wreckId) !== wreckId) continue;
        const wreckName = params.wreckName || cause.wreckName || 'Known Wreck';
        params.rumorAlreadyKnown = true;
        params.rumorPurchased = true;
        params.bearingFixed = phase === 'fixed' || phase === 'decision' || phase === 'salvaged';
        offer.upfrontCostCr = 0;
        offer.title = `Check her bearing: ${wreckName}`;
        offer.summary = `${wreckName} is already in your book. Check where she lies, then fetch her.`;
        changed = true;
        boardChanged = true;
      }
      if (boardChanged) this.bus.emit('mission:updated', { missionId: null, stationId, wreckId });
    }
    return changed;
  },

  _onLongReadRumorRecorded(payload) {
    if (!payload || !payload.wreckId) return false;
    let changed = this._reconcilePostedLongReadOpening(payload.wreckId, payload.phase || 'rumored');
    for (const mission of [...(this.state.missions.active || [])]) {
      const params = mission && mission.params;
      if (!mission || mission.status !== 'active' || !params
        || params.setPieceObjective !== 'long_read_rumor_survey'
        || params.wreckId !== payload.wreckId) continue;
      params.rumorPurchased = true;
      mission.objectiveProgress = Math.max(1, mission.objectiveProgress || 0);
      this._refreshTrackedMissionNav(mission);
      this.bus.emit('mission:updated', {
        missionId: mission.id,
        objectiveProgress: mission.objectiveProgress,
        rumorPurchased: true,
      });
      changed = true;
    }
    return changed;
  },

  _onLongReadBearingFixed(payload) {
    if (!payload || !payload.wreckId) return false;
    const postedChanged = this._reconcilePostedLongReadOpening(payload.wreckId, payload.phase || 'fixed');
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const mission = this.state.missions.active[i];
      const params = mission && mission.params;
      // G1: every wreck-bound set-piece scan stage (long_read's rumor survey and the four
      // D13-D16 chain openings) completes when ITS placed wreck's bearing is actually fixed.
      if (!mission || mission.status !== 'active' || !params
        || !WRECK_BOUND_SET_PIECE_OBJECTIVES.has(params.setPieceObjective)
        || params.wreckId !== payload.wreckId) continue;
      params.rumorPurchased = true;
      params.bearingFixed = true;
      mission.objectiveProgress = mission.objectiveTarget;
      this._completeMission(mission, i);
      return true;
    }
    return postedChanged;
  },

  _onLongReadComplication(payload) {
    if (!payload || !payload.wreckId) return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const mission = this.state.missions.active[i];
      const params = mission && mission.params;
      if (!mission || mission.status !== 'active' || !params
        || !SET_PIECE_RECOVERY_OBJECTIVES.has(params.setPieceObjective)
        || params.wreckId !== payload.wreckId) continue;
      params.complicationObserved = true;
      if (params.salvageDecisionReady) {
        mission.objectiveProgress = mission.objectiveTarget;
        this._completeMission(mission, i);
      } else {
        this._refreshTrackedMissionNav(mission);
        this.bus.emit('mission:updated', { missionId: mission.id, complicationObserved: true });
      }
      return true;
    }
    return false;
  },

  _onLongReadDecisionReady(payload) {
    if (!payload || !payload.wreckId) return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const mission = this.state.missions.active[i];
      const params = mission && mission.params;
      if (!mission || mission.status !== 'active' || !params
        || !SET_PIECE_RECOVERY_OBJECTIVES.has(params.setPieceObjective)
        || params.wreckId !== payload.wreckId) continue;
      params.salvageDecisionReady = true;
      if (!params.complicationObserved && this._longReadComplicationObserved(mission)) {
        params.complicationObserved = true;
      }
      if (!params.complicationObserved) {
        this._refreshTrackedMissionNav(mission);
        this.bus.emit('mission:updated', { missionId: mission.id, salvageDecisionReady: true });
        return false;
      }
      mission.objectiveProgress = mission.objectiveTarget;
      this._completeMission(mission, i);
      return true;
    }
    return false;
  },

  _onLongReadResolved(payload) {
    if (!payload || !payload.wreckId || !payload.choiceId) return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const mission = this.state.missions.active[i];
      const params = mission && mission.params;
      if (!mission || mission.status !== 'active' || !params
        || params.wreckId !== payload.wreckId) continue;
      const objective = params.setPieceObjective;
      if (objective === 'long_read_fence' && params.wreckChoiceId === payload.choiceId) {
        mission.objectiveProgress = mission.objectiveTarget;
        this._completeMission(mission, i);
        return true;
      }
      // SF-149: the third visit does not complete on the filing — the filed outcome is only
      // the durable fact the return trip must go and read. A mismatched filed disposition is
      // an honest failure: the site will never carry the outcome this stage promised.
      if (objective === 'choir_what_remains') {
        if (params.wreckChoiceId === payload.choiceId) {
          params.outcomeFiled = true;
          this._refreshTrackedMissionNav(mission);
          this.bus.emit('mission:updated', {
            missionId: mission.id, outcomeFiled: true,
            wreckId: payload.wreckId, choiceId: payload.choiceId,
          });
        } else {
          this._failMission(mission, i, 'disposition_filed');
        }
        return true;
      }
    }
    let changed = false;
    for (const board of Object.values(this.state.missions.boards || {})) {
      if (!board || !Array.isArray(board.slots)) continue;
      const before = board.slots.length;
      board.slots = board.slots.filter((offer) => {
        const params = offer && offer.params;
        const wreckId = params && params.wreckId || offer && offer.wreckId
          || offer && offer.cause && offer.cause.wreckId;
        return !(params && SET_PIECE_DISPOSITION_OBJECTIVES.has(params.setPieceObjective)
          && wreckId === payload.wreckId && params.wreckChoiceId !== payload.choiceId);
      });
      if (board.slots.length !== before) changed = true;
    }
    if (changed) this.bus.emit('mission:updated', { missionId: null, wreckId: payload.wreckId });
    return changed;
  },

  /**
   * SF-149 — the third visit's per-tick predicate. Accepting `choir_what_remains` already
   * filed the named disposition into the durable bearing (or reconciled an outcome the site
   * was already wearing); the stage's remaining job is physical: be inside the recovered
   * site's sector and stand close enough to read the placard. A wreckless coordinate still
   * works — the place is the fixedPos, not the hull.
   */
  _driveChoirWhatRemainsReturn(m, index, state) {
    const params = m && m.params || {};
    const wreckId = params.wreckId || m.wreckId || (m.cause && m.cause.wreckId);
    const own = state && state.player && state.player.uniqueWrecks;
    const bearing = own && own.bearings && own.bearings[wreckId];
    if (!bearing || bearing.phase !== 'salvaged') return false;
    if (!state || !state.world || state.world.currentSectorId !== m.destSectorId) return false;
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    if (!player || !player.pos) return false;
    const site = bearing.fixedPos || bearing.exactPos;
    if (!site) return false;
    const r = CHOIR_RETURN_RADIUS_WU;
    if (distSq(player.pos, site) > r * r) return false;
    m.objectiveProgress = m.objectiveTarget;
    this._completeMission(m, index);
    return true;
  },

  // NXI-180 — a revised observation qualifies only the course it concerns. When a scan stales
  // out or contradicts a filed clue (NXB-045's book keeps the superseded reading), the LIVE
  // course — when missions authored it for the TRACKED job — has its suggestion sentence
  // re-qualified through the clue's route advice, so the old advice does not keep sending the
  // player at a bearing the evidence has already revised. The gate is the same navigation-
  // versus-tracking check the local map draws (NXI-215): the waypoint's missionId must be the
  // tracked mission's id, so a course parked for an active-but-untracked job (reachable via
  // _trackedOrFirstActiveMission) is never rewritten for evidence it has no relation to.
  // Unrelated tracked jobs, board rows, and the tracked-mission selection are untouched, and
  // nothing is auto-accepted: no accept/track call sits on this path. A scanner-laid signal
  // course (no missionId) stays the scanner's to move.
  _onClueRouteRevision(payload) {
    const state = this.state;
    const wp = state && state.nav && state.nav.waypoint;
    const trackedId = state && state.ui && state.ui.trackedMissionId;
    if (!wp || !wp.missionId || wp.missionId !== trackedId) return false;
    const signals = payload && Array.isArray(payload.signals) ? payload.signals : [];
    const scannedAt = Number(payload && payload.scannedAt);
    let clue = null;
    for (const row of signals) {
      const c = row && row.clue;
      if (!c || !Array.isArray(c.history) || !c.history.length) continue;
      // Only a reading filed by THIS pulse qualifies; an older superseded clue already spoke.
      if (Number.isFinite(scannedAt) && Number(c.observedAt) !== scannedAt) continue;
      clue = c;
      break;
    }
    if (!clue || !clue.route || !clue.route.reason) return false;
    if (wp.reason === clue.route.reason) return false;
    wp.reason = String(clue.route.reason).slice(0, 160);
    this.bus.emit('nav:waypoint', wp);
    return true;
  },

  _onSignalInvestigated(p) {
    if (!p || p.entityId == null || !p.signalId) return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      const follow = m && m.params && m.params.poiSignalFollowup;
      if (!m || m.status !== 'active' || !follow) continue;
      if (this.state.world.currentSectorId !== m.destSectorId) continue;
      if (follow.destSectorId !== m.destSectorId) continue;
      if (follow.entityId == null || p.entityId !== follow.entityId) continue;
      if (!m.targetEntityIds.includes(p.entityId)) continue;
      if (p.signalId !== `signal:entity:${p.entityId}`) continue;
      const target = this.state.entities && this.state.entities.get(p.entityId);
      if (!target || target.alive === false || !target.data
        || target.data.worldRecordId !== follow.targetRecordId) continue;
      m.params.investigatedSignalId = p.signalId;
      m.params.investigatedTargetRecordId = follow.targetRecordId;
      m.objectiveProgress = m.objectiveTarget;
      this._completeMission(m, i);
      return true;
    }
    return false;
  },

  _identifyContract47aB2(p) {
    const m = (this.state.missions.active || []).find((mission) => (
      mission && mission.status === 'active'
      && mission.storyTag === CONTRACT_47A_B2_TAG
      && mission.type === 'bounty_hunt'
    ));
    if (!m || m.params?.investigationStage) return false;
    const selectedId = p && p.targetId != null ? p.targetId : this.state.player && this.state.player.targetId;
    const contact = registryWritContact(this.state, m, selectedId);
    if (!contact || contact.distance > CONTRACT_47A_B2_SCAN_RADIUS_WU) return false;

    m.params = m.params || {};
    m.params.investigationStage = 'identified';
    m.params.identifiedBy = 'scanner';
    this._ensureCampaignSidecar();
    recordBeatStep(this.state, 'scan:completed', {
      missionId: m.id,
      targetId: selectedId,
      storyTargetId: m.storyTarget && m.storyTarget.id || 'npc_elroy',
    }, this.state.simTime || 0);
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id, investigationStage: 'identified' });
    this._sayStoryLine('Civilian maintenance. Reel Elroy within 60 m for a live tow to Expanse Refinery. Or fire to close the writ.', 10);
    return true;
  },

  _onContract47aB2TetherReel(p) {
    if (!p || p.actorId !== this.state.playerId || p.targetId == null) return false;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active' || m.storyTag !== CONTRACT_47A_B2_TAG || m.type !== 'bounty_hunt') continue;
      if (!registryWritCustody(this.state, m, p, CONTRACT_47A_B2_CUSTODY_REEL_WU)) continue;
      this._setRegistryTowStage(m, 'towing');
      this._tickRegistryTow(m, i);
      return true;
    }
    return false;
  },

  _setRegistryTowStage(m, stage) {
    if (m.params.investigationStage === stage) return;
    m.params.investigationStage = stage;
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id, investigationStage: stage });
    this._sayStoryLine(stage === 'towing'
      ? 'Kill order withdrawn. Tow Elroy alive into the Expanse Refinery berth. Keep the Line on.'
      : 'Line lost. Reattach to Elroy to finish the tow. The berth is still open.', 8);
  },

  _tickRegistryTow(m, index) {
    const stage = m.params?.investigationStage;
    if (m.status !== 'active' || (stage !== 'towing' && stage !== 'recover')) return false;
    // The stage travels in the existing investigation record. Only a live Line can
    // deliver it. A cut, including a lost attachment on Continue, keeps the scan.
    const tow = registryWritTow(this.state, m);
    this._setRegistryTowStage(m, tow ? 'towing' : 'recover');
    if (!tow) return false;
    const berth = this._liveStation('station_expanse');
    if (!berth?.pos) return false;
    const { player, target } = tow.contact;
    if (!(Math.hypot(target.pos.x - berth.pos.x, target.pos.z - berth.pos.z) <= PHYSICAL_BERTH_WU
      && Math.hypot(player.pos.x - berth.pos.x, player.pos.z - berth.pos.z) <= PHYSICAL_BERTH_WU)) return false;
    return this._resolveContract47aB2(m, index, 'custody', target.id);
  },

  _resolveContract47aB2(m, index, outcome, entityId) {
    if (!m || m.status !== 'active' || m.storyTag !== CONTRACT_47A_B2_TAG || m.type !== 'bounty_hunt') return false;
    m.params = m.params || {};
    if (m.params.investigationOutcome) return false;
    if (!m.params.investigationStage) {
      m.params.investigationStage = 'identified';
      m.params.identifiedBy = 'wreck_registry';
      this._ensureCampaignSidecar();
      recordBeatStep(this.state, 'entity:killed', {
        missionId: m.id,
        targetId: entityId,
        storyTargetId: m.storyTarget && m.storyTarget.id || 'npc_elroy',
      }, this.state.simTime || 0);
    }
    m.params.investigationOutcome = outcome;
    this.state.story.flags = this.state.story.flags || {};
    this.state.story.flags.elroy_outcome = outcome;
    this.bus.emit('story:elroyResolved', {
      entityId,
      missionId: m.id,
      storyTargetId: m.storyTarget && m.storyTarget.id || 'npc_elroy',
      outcome,
      identifiedBy: m.params.identifiedBy || null,
    });
    // §34.7 Book 2 — the terminal register: UNKNOWN resolves to a filed civilian hull for
    // one dropped frame, then the bounty posts. The second kill-feed line appears and is
    // overwritten in the same second (R11). No music, no joke — the register speaks.
    const register = (m.storyTarget && m.storyTarget.registry) || 'CIVILIAN VESSEL — REGISTERED';
    this.bus.emit('comms:popup', {
      id: `b2_elroy_register_${m.id}`, sender: 'IFF REGISTER', category: 'story', ttl: 8,
      persist: true,
      text: `IFF: ${register} — ${outcome === 'custody' ? 'TAKEN INTO CUSTODY' : 'BOUNTY COLLECTED'}. THEY WERE CARRYING MEDICINE.`,
    });
    this._sayStoryLine(outcome === 'custody'
      ? 'Expanse Refinery has Elroy alive. Registry discrepancy preserved.'
      : 'Elroy destroyed. Registry discrepancy recorded.', 6);
    m.objectiveProgress = m.objectiveTarget;
    this._completeMission(m, index);
    return true;
  },

  /**
   * The lawful post behind a contraband scan, when the packet lets it be resolved: a berth or
   * lawful-inspection packet stamps the owning checkpoint's stationId; a patrol hull resolves
   * through its assigned jurisdiction zone or the lawful protection bubble it (or the scanned
   * ship) was standing in. Returns null when nothing truthful resolves — callers keep the
   * legacy origin/destination fallback rather than mint an unrelated station.
   */
  _bustedJurisdictionStationId(p) {
    if (!p) return null;
    if (typeof p.stationId === 'string' && STATION_INFO.get(p.stationId)) return p.stationId;
    const entities = this.state.entities;
    const patrol = p.patrolId != null && entities && typeof entities.get === 'function'
      ? entities.get(p.patrolId) : null;
    const zoneId = patrol && patrol.data && patrol.data.ai && patrol.data.ai.zoneId;
    if (typeof zoneId === 'string' && zoneId.startsWith('jurisdiction:')) {
      const stationId = zoneId.slice('jurisdiction:'.length);
      if (STATION_INFO.get(stationId)) return stationId;
    }
    const jurisdiction = (patrol && protectedStationAt(this.state, patrol))
      || protectedStationAt(this.state, entities && entities.get(this.state.playerId));
    if (jurisdiction && jurisdiction.stationId && STATION_INFO.get(jurisdiction.stationId)) {
      return jurisdiction.stationId;
    }
    return null;
  },

  _onScannedByPatrol(p) {
    if (!p || !p.hasContraband) return;
    // An evaded sweep (the engine rolled `detected:false`) read nothing and confiscated nothing:
    // the run is not busted. A packet with no `detected` key is a hand-emitted bust and stands.
    if (p.detected === false) return;
    // Any active smuggling run is busted (the law penalty itself is applied by economy/customs).
    // One jurisdiction read per sweep: every run caught by the same scan answers to the same
    // lawful post, whether it settles here as `busted` or through its own scan clause.
    const jurisdictionStationId = this._bustedJurisdictionStationId(p);
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active' || m.type !== 'smuggling_run') continue;
      if (jurisdictionStationId) {
        m.params = m.params || {};
        m.params.bustedStationId = jurisdictionStationId;
      }
      // A scan clause observes this same event after missions. Let its one clauseBroken intent own
      // settlement so the run cannot be failed once as "busted" and again as a clause breach.
      if (missionObservesClauseEvent(m, 'player:scannedByPatrol')) continue;
      this._failMission(m, i, 'busted');
    }
  },

  /** Boarded salvage/communicator offer for one salvage point (stable point id rides the params). */
  _salvageOfferByPoint(salvagePointId) {
    if (!salvagePointId) return null;
    const boards = (this.state.missions && this.state.missions.boards) || {};
    for (const board of Object.values(boards)) {
      const offer = (board && board.slots || []).find((o) => o && o.source === 'salvage' && (
        o.salvagePointId === salvagePointId
        || (o.params && (o.params.salvagePointId === salvagePointId || o.params.survivorPodId === salvagePointId))
      ));
      if (offer) return offer;
    }
    return null;
  },

  /**
   * BP-01.1: an authored wreck choice arrived from the deck adapter. Missions owns the offer, so
   * the pick stamps wreckChoiceId on the boarded offer's params and runs the canonical accept —
   * the option label/blurb ride `wreckMission:choiceApplied` so downstream systems (and tests)
   * can settle differently on the committed disposition without re-reading the deck.
   */
  _onWreckMissionChoice(payload) {
    if (!payload) return false;
    const offerId = payload.offerId || payload.missionId;
    const choiceId = payload.choiceId || payload.optionId || null;
    if (!offerId) return false;
    const { offer } = this._findOffer(offerId);
    if (!offer || offer.source !== 'salvage') return false;
    // A survivor pod's rescue/strip is survivorPod's own physical choice — not a contract option.
    if (offer.params && offer.params.survivorPodId) return false;
    const options = offer.choice && Array.isArray(offer.choice.options) ? offer.choice.options : [];
    const option = choiceId ? options.find((o) => o && o.id === choiceId) : null;
    if (options.length && (!option || !choiceId)) return false;
    if (option) {
      offer.params = offer.params || {};
      offer.params.wreckChoiceId = option.id;
    }
    const accepted = this.acceptMission(offer.id);
    if (accepted) {
      this.bus.emit('wreckMission:choiceApplied', {
        offerId: offer.id,
        wreckMissionId: offer.wreckMissionId || (offer.params && offer.params.wreckMissionId) || null,
        choiceId: option ? option.id : null,
        salvagePointId: offer.salvagePointId || (offer.params && offer.params.salvagePointId) || null,
        source: payload.source || 'prompt',
      });
      this.bus.emit('comms:log', {
        from: offer.giver || 'Derelict',
        text: option && option.blurb
          ? `Choice logged — ${option.label}. ${option.blurb}`
          : `Claim filed: ${offer.title}.`,
        kind: 'salvage',
      });
    }
    return accepted;
  },

  /** Rescue committed (pod already on the line): the boarded passenger contract goes live. */
  _onSurvivorRescueSelected(payload) {
    const pointId = payload && payload.salvagePointId;
    if (!pointId) return false;
    const offer = this._salvageOfferByPoint(pointId);
    if (!offer || offer.type !== 'passenger_transport') return false;
    // The survivor owner re-read its price at commit time: the board row's stamped reward can
    // only move DOWN to the quote the oxygen decay clock now pays, never up. A refused accept
    // restores the stamped number — the row still advertises it for the retry.
    const previous = offer.reward_cr;
    const quoted = payload.reward_cr;
    const reprice = Number.isFinite(quoted) && quoted >= 0
      && Number.isFinite(previous) && quoted < previous;
    if (reprice) offer.reward_cr = quoted;
    const accepted = this.acceptMission(offer.id);
    if (!accepted && reprice) offer.reward_cr = previous;
    return accepted;
  },

  /**
   * A stripped pod is terminal: remove any boarded offer for it, and a live rescue contract
   * fails into residue (pods_lost → recovery salvage) instead of dangling.
   */
  _onSurvivorPodStripped(payload) {
    const pointId = payload && payload.salvagePointId;
    if (!pointId) return;
    const boards = (this.state.missions && this.state.missions.boards) || {};
    let withdrew = false;
    for (const [stationId, board] of Object.entries(boards)) {
      if (!board || !Array.isArray(board.slots)) continue;
      const kept = board.slots.filter((o) => !(o && o.source === 'salvage' && (
        o.salvagePointId === pointId
        || (o.params && (o.params.salvagePointId === pointId || o.params.survivorPodId === pointId))
      )));
      if (kept.length !== board.slots.length) { board.slots = kept; withdrew = true; }
    }
    if (withdrew) this.bus.emit('mission:updated', { missionId: null });
    // The stripped pod's own drift is the loss site (INF-066): resolve it from the salvage point
    // record — global XZ stamped at plan time — or the just-killed entity, never a rumor.
    const point = ((this.state.salvage && this.state.salvage.points) || [])
      .find((entry) => entry && entry.id === pointId);
    const podEntity = payload && payload.entityId != null
      && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(payload.entityId) : null;
    const site = escortLossSite(
      (point && point.pos) || (podEntity && podEntity.pos),
      (point && point.sectorId)
        || (podEntity && this.state.world && this.state.world.currentSectorId)
        || null,
    );
    const active = this.state.missions.active;
    for (let i = active.length - 1; i >= 0; i--) {
      const m = active[i];
      if (!m || m.status !== 'active' || !m.params || m.params.survivorPodId !== pointId) continue;
      if (site) {
        m.params.lostSectorId = site.sectorId;
        m.params.lostWreckPos = site.wreckPos;
      }
      this._failMission(m, i, 'pods_lost');
    }
  },

  /**
   * BP-01.1 + INF-066: a player death while contract cargo is aboard fails the affected legs
   * (the manifest went down with the ship) and the mutation seam posts a recovery successor at
   * the durable player-wreck marker — the hull the pilot actually left behind, never a rumored
   * position. Recovery-only deaths (ironman, already-empty holds) stay silent.
   */
  _onPlayerDeathMissions(p) {
    if (!p || p.recoverable === false) return;
    for (const m of this.state.missions.active) {
      if (m.params?.towHome && (m.params.latchedTargetId != null || m.id === this.state.ui?.trackedMissionId)) {
        this._offerTowRetry(m, this.state.entities.get(m.targetEntityIds[0]), 'Ship lost');
      }
    }
    const cargo = this.state.player && this.state.player.cargo;
    const items = cargo && cargo.items;
    if (!items) return;
    const losses = p.recovery && Array.isArray(p.recovery.cargoLosses) ? p.recovery.cargoLosses : null;
    // The recovery berth will take exactly these units out of the hold (combat applies the plan
    // verbatim), so a failing contract's sealed freight is first charged against that loss.
    const lossBudget = new Map();
    for (const row of losses || []) {
      if (!row || typeof row.commodityId !== 'string') continue;
      const qty = Math.max(0, Math.floor(Number(row.qty) || 0));
      if (qty > 0) lossBudget.set(row.commodityId, (lossBudget.get(row.commodityId) || 0) + qty);
    }
    const persistent = this.state.story && Array.isArray(this.state.story.persistentCargo)
      ? this.state.story.persistentCargo : [];
    const marker = playerWreckMarker(this.state);
    const site = escortLossSite(
      (marker && marker.pos) || p.pos,
      (marker && marker.sectorId) || (this.state.world && this.state.world.currentSectorId),
    );
    const active = this.state.missions.active;
    const survivorClaims = new Map();
    for (let i = active.length - 1; i >= 0; i--) {
      const m = active[i];
      if (!m || m.status !== 'active' || !ONE_LOAD_CARGO_TYPES.has(m.type)) continue;
      const cmdtyId = m.params && m.params.cmdtyId;
      if (!cmdtyId || persistent.includes(cmdtyId)) continue;
      // An accounted seal can already have delivered some or all of its original manifest.
      const remaining = Number(m.params.sealedRemaining);
      const need = m.preloadedCargo === true && m.params.sealAccounted === true && Number.isFinite(remaining)
        ? Math.max(0, Math.floor(remaining))
        : Math.max(1, Math.floor(Number(m.params.qty) || 1));
      if (need === 0) continue;
      const have = Math.max(0, Math.floor(Number(items[cmdtyId]) || 0));
      // Recovery halves a non-persistent hold (playerDefeat.buildRecoveryPlan); when the receipt
      // is not present in this payload the same floor-half rule applies for the contract check.
      const lost = losses
        ? Math.max(0, Math.floor(Number((losses.find((l) => l && l.commodityId === cmdtyId) || {}).qty) || 0))
        : Math.floor(have * 0.5);
      // Survivors cover this manifest only after the sibling contracts of the same good that
      // already kept their rows have taken their share: two 10-unit manifests cannot both be
      // backed by the same 10 surviving units.
      const claimed = survivorClaims.get(cmdtyId) || 0;
      if (lost <= 0 || have - lost - claimed >= need) {
        survivorClaims.set(cmdtyId, claimed + need);
        continue;
      }
      if (site) {
        m._escorteeSectorId = site.sectorId;
        m._escorteeWreckPos = site.wreckPos;
        // params.* is the durable twin — the same site the successor's pocket co-locates on
        // (playerWreckSite) survives a save between death and recovery.
        m.params = m.params || {};
        m.params.lostSectorId = site.sectorId;
        m.params.lostWreckPos = site.wreckPos;
      }
      m._shipLostQty = lost;
      // Settle the wreck's loss and the failed reservation together. The sealed units the wreck
      // takes are the ones the recovery plan removes; failing the contract must only remove the
      // reserved freight that SURVIVES the loss, or recovery then applies the same loss again to
      // what is left and eats the pilot's own units of that commodity.
      if (m.preloadedCargo === true && lossBudget.size) {
        const left = lossBudget.get(cmdtyId) || 0;
        const absorbed = Math.min(left, releasableContractUnits(this.state, m));
        if (absorbed > 0) {
          lossBudget.set(cmdtyId, left - absorbed);
          m._lossAbsorbedQty = absorbed;
        }
      }
      this._failMission(m, i, 'ship_lost');
    }
    // GAP-MISSION-FAIL-RETRY (generic arm): every other Adventure mission the death did not
    // already settle (tow retry above, cargo-loss successors in the leg above) rests the same
    // way a tow does — progress reset, deadline banked, first miss free — instead of silently
    // riding on untouched. Story missions keep their own owner; wreck claims keep their race.
    for (const m of this.state.missions.active) {
      if (m && m.status === 'active') this._offerMissionRetry(m, 'Ship lost');
    }
  },

  // Generic twin of _offerTowRetry for missions without a physical tow body: the ticket stays
  // active in its slot, only the attempt rests. Reward: first miss free, −10% from the second
  // (absolute from the pre-retry ticket price, never compounded — same rule as the tow arm).
  _offerMissionRetry(m, reason) {
    const p = m.params;
    if (!p || p.towHome || p.retryState?.phase === 'retryable' || m.status !== 'active'
      || m.type === 'wreck_recovery' || m.storyTag
      || m.objectiveProgress >= m.objectiveTarget) return false;
    const now = this.state.simTime;
    const misses = (p.retryState?.misses || 0) + 1;
    if (misses === 2) m.reward_cr = Math.floor(m.reward_cr * 0.9);
    p.retryState = { phase: 'retryable', misses,
      remaining: Number.isFinite(m.deadline_s) ? Math.max(1, m.deadline_s - now) : null };
    m.deadline_s = null;
    p.latchedTargetId = p.latchedRole = null;
    m.objectiveProgress = 0;
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id, reason });
    this.bus.emit('comms:popup', {
      id: 'mission_retry', sender: 'DISPATCH', category: 'story', ttl: 8, persist: true,
      text: `${reason} · Job kept open. Track it in Jobs to fly it again · ${m.reward_cr} cr${misses > 1 ? ' (−10%)' : ''}.`,
    });
    return true;
  },

  _resumeMissionRetry(m) {
    const retry = m.params?.retryState;
    if (retry?.phase !== 'retryable') return;
    retry.phase = 'running';
    if (retry.remaining != null) m.deadline_s = this.state.simTime + retry.remaining;
  },

  _onConditionSatisfied(payload) {
    const missionId = payload && payload.missionId;
    // W-TENDER: the declare latching at the Tally stamps the weigh — duty over unmanifested mass
    // at the moment of the weigh, +1 Concord through the secondary channel. Stamped before the
    // blocking-refusal gate, which this non-blocking premium never passes.
    if (missionId && payload.conditionId === 'grader_declared') {
      const m = (this.state.missions.active || []).find((candidate) => (
        candidate && candidate.id === missionId && candidate.status === 'active'
      ));
      if (m && authoredTenderHaul(m)) onGraderDeclared(this, m);
    }
    if (!missionId || payload.blocking !== true) return false;
    const index = this.state.missions.active.findIndex((m) => (
      m && m.id === missionId && m.status === 'active' && m._settlePending === true
    ));
    if (index < 0) return false;
    const mission = this.state.missions.active[index];
    if (this._blockedByConditions(mission)) return false;
    this._completeMission(mission, index);
    return true;
  },

  _onContractClauseBroken(payload) {
    const missionId = payload && payload.missionId;
    const clauseId = payload && payload.clauseId;
    if (!missionId || !clauseId) return false;
    const index = this.state.missions.active.findIndex((mission) => (
      mission && mission.id === missionId && mission.status === 'active'
    ));
    if (index < 0) return false;
    const mission = this.state.missions.active[index];
    if (!Array.isArray(mission.clauses)
      || !mission.clauses.some((clause) => clause && clause.id === clauseId)) return false;
    this._failMission(mission, index, `clause_broken:${clauseId}`);
    return true;
  },

  _onContract47aB3ShipPurchased(p) {
    const story = this.state && this.state.story;
    if (!story || story.beatIndex !== 3) {
      this._storyTrigger('ship_purchased', p || {});
      return false;
    }
    // PQ-032.00: Bigger Boat is the long tow. A hull buy cannot settle it.
    return false;
  },

  _onContract47aB3Docked(_stationId) {
    return false;
  },

  _onContract47aB6AssetDeployed(p) {
    const story = this.state && this.state.story;
    if (story && story.beatIndex === 7 && story.flags && story.flags.deep_reach_asset_lost) {
      if (!p || p.kind !== 'drone' || p.id == null) return false;
      story.flags.empire_seed_pending_id = p.id;
      story.flags.empire_seed_pending_def = p.defId || null;
      this._refreshNavigation({ forceStory: true, silent: true });
      this._sayStoryLine('Replacement deployed. Restore the seed program.', 5);
      return true;
    }
    if (!story || story.beatIndex !== 6) {
      this._storyTrigger('asset_deployed', p || {});
      return false;
    }
    story.flags = story.flags || {};
    const deployment = b6DeploymentPayload(p);
    if (!deployment) return false;
    if (campaign47aRouteKind(this.state) === 'legacy') {
      this._storyTrigger('asset_deployed', deployment);
      return story.beatIndex !== 6;
    }
    if (deployment.kind !== 'drone') {
      story.flags.empire_seed_complete = true;
      story.flags.empire_seed_variant = deployment.kind;
      story.flags.empire_seed_asset_id = deployment.id;
      delete story.flags.empire_seed_pending_id;
      delete story.flags.empire_seed_pending_def;
      this._storyTrigger('asset_deployed', deployment);
      if (story.beatIndex === 6) {
        delete story.flags.empire_seed_complete;
        delete story.flags.empire_seed_variant;
        delete story.flags.empire_seed_asset_id;
        return false;
      }
      return true;
    }
    story.flags.empire_seed_pending_id = deployment.id;
    story.flags.empire_seed_pending_def = deployment.defId || null;
    this._refreshNavigation({ forceStory: true, silent: true });
    this._sayStoryLine('Drone deployed. Assign the marked program.', 5);
    return true;
  },

  _onContract47aB6ProgramAssigned(p) {
    const story = this.state && this.state.story;
    if (story && story.beatIndex === 7 && story.flags && story.flags.deep_reach_asset_lost) {
      const program = getEmpireSeedProgram(campaign47aOutcomeKey(this.state));
      if (!p || p.kind !== 'drone' || p.id !== story.flags.empire_seed_pending_id) return false;
      if (p.templateId !== program.templateId) return false;
      story.flags.empire_seed_asset_id = p.id;
      story.flags.empire_seed_variant = program.id;
      delete story.flags.empire_seed_pending_id;
      delete story.flags.empire_seed_pending_def;
      delete story.flags.deep_reach_asset_lost;
      this._refreshEmbodiedStoryBoards();
      this._refreshNavigation({ forceStory: true, silent: true });
      this._sayStoryLine('Seed rebound. Deep Reach operation reposted.', 5);
      return true;
    }
    if (!story || story.beatIndex !== 6 || !story.flags) return false;
    const program = getEmpireSeedProgram(campaign47aOutcomeKey(this.state));
    if (!p || p.kind !== 'drone' || p.id !== story.flags.empire_seed_pending_id) return false;
    if (p.templateId !== program.templateId) {
      this._sayStoryLine(`Assign ${program.templateId.replace(/_/g, ' ')} to this drone.`, 5);
      return false;
    }
    const assetId = p.id;
    story.flags.empire_seed_complete = true;
    story.flags.empire_seed_variant = program.id;
    story.flags.empire_seed_asset_id = assetId;
    delete story.flags.empire_seed_pending_id;
    delete story.flags.empire_seed_pending_def;
    this._storyTrigger('asset_deployed', {
      kind: 'drone', id: assetId, defId: p.defId || null,
      sectorId: p.sectorId || null, templateId: p.templateId, programmed: true,
    });
    if (story.beatIndex === 6) {
      delete story.flags.empire_seed_complete;
      delete story.flags.empire_seed_variant;
      delete story.flags.empire_seed_asset_id;
      return false;
    }
    return true;
  },

  _onContract47aB6AssetLost(p) {
    const story = this.state && this.state.story;
    if (story && story.beatIndex === 7 && story.flags
      && !story.flags.deep_reach_operation_complete
      && p && p.kind === 'drone' && p.id === story.flags.empire_seed_asset_id) {
      story.flags.deep_reach_asset_lost = true;
      delete story.flags.empire_seed_asset_id;
      for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
        const m = this.state.missions.active[i];
        if (m && m.status === 'active' && String(m.storyTag || '').startsWith('campaign47a:b7:')) {
          this._failMission(m, i, 'seed_asset_lost');
        }
      }
      this._refreshNavigation({ forceStory: true, silent: true });
      this._sayStoryLine('Deep Reach seed lost. Deploy a replacement.', 5);
      return true;
    }
    if (!story || story.beatIndex !== 6 || !story.flags) return false;
    if (!p || p.kind !== 'drone' || p.id !== story.flags.empire_seed_pending_id) return false;
    delete story.flags.empire_seed_pending_id;
    delete story.flags.empire_seed_pending_def;
    this._refreshNavigation({ forceStory: true, silent: true });
    this._sayStoryLine('Seed lost. Deploy a replacement drone.', 5);
    return true;
  },

  _spawnPhysicalTargetsFor(m, nextRng, px, pz) {
    const helpers = this.helpers;
    if (!helpers || !helpers.spawnEntity || !m) return;
    if (m.params?.workingBattlefield) { spawnWorkingBattlefield(this, m); return; }
    // A starter ticket's bodies stand at its own marked place, not round the berth it was taken at.
    const starterSite = m.type === 'demolition' || m.type === 'rescue_under_fire' ? authoredStarterSite(m) : null;
    if (starterSite) ({ x: px, z: pz } = sectorLocalToGlobalForSector(starterSite.pos, m.destSectorId));
    const b2RescueDefinition = isCampaign47aB2Rescue(m) ? authoredDefinitionOf(m) : null;
    const b2Rescue = !!b2RescueDefinition;
    const frame = starterSite?.rescue && m.source === 'starterJob' && m.params.variant === 'open_pull'
      && m.params.rescueFrameId === starterSite.rescue.poiId ? starterSite.rescue : null;
    if (frame) {
      const hulk = this._livePoiEntity(m.destSectorId, frame.poiId);
      if (hulk?.pos) ({ x: px, z: pz } = hulk.pos);
    }
    const rescueEncounter = b2Rescue ? authoredEncounterOf(b2RescueDefinition) : null;
    const rescuePodActor = rescueEncounter && rescueEncounter.actors
      ? rescueEncounter.actors.find((actor) => actor.role === PHYSICAL_ROLE.POD) : null;
    const rescueEscortActor = rescueEncounter && rescueEncounter.actors
      ? rescueEncounter.actors.find((actor) => actor.role === PHYSICAL_ROLE.ESCORT) : null;
    const rescueActorOutcomes = b2Rescue ? ensureB2RescueActorOutcomes(m) : null;
    const have = this._countPhysicalRoles(m);
    const wantCore = m.type === 'tow_recovery'
      && m.params?.frontierBarnRaisingVersion !== 1 ? 1 : 0;
    const wantTower = m.type === 'demolition' ? 1 : 0;
    const configuredPodCount = Math.max(1, Number(m.params && m.params.podCount) || 2);
    // B2 actor outcomes are a per-cast durable ledger; the counters remain as compact HUD/save
    // compatibility fields. The two named yard pods and their guards use
    // those counts so a return to the frame cannot reverse a casualty.
    const podsLost = b2Rescue ? Math.max(
      Math.max(0, Math.floor(Number(m.params && m.params.podsLost) || 0)),
      Object.values(rescueActorOutcomes).filter((outcome) => outcome === 'lost').length,
    ) : frame ? Math.max(0, Math.floor(Number(m.params.podsLost) || 0)) : 0;
    const wantPods = m.type === 'rescue_under_fire'
      ? Math.max(0, configuredPodCount - podsLost) : 0;
    // escortCount is a variant field on any type; rescue defaults to 2, every other type to none.
    const configuredEscortCount = m.type === 'rescue_under_fire'
      ? Math.max(0, (m.params && m.params.escortCount != null ? m.params.escortCount : 2))
      : Math.max(0, (m.params && m.params.escortCount) || 0);
    const escortsDown = b2Rescue ? Math.max(
      Math.max(0, Math.floor(Number(m.params && m.params.escortsDown) || 0)),
      Object.values(rescueActorOutcomes).filter((outcome) => outcome === 'cleared').length,
    ) : frame ? Math.max(0, Math.floor(Number(m.params.escortsDown) || 0)) : 0;
    const wantEscorts = Math.max(0, configuredEscortCount - escortsDown);
    const need = Math.max(0, wantCore - have.core)
      + Math.max(0, wantTower - have.tower)
      + Math.max(0, wantPods - have.pods)
      + Math.max(0, wantEscorts - have.escorts);
    if (need <= 0) return;
    const occupied = new Set((m.targetEntityIds || []).map((id) => (
      missionTargetSlotOf(this.state.entities.get(id), m.id)
    )).filter((slot) => slot != null));
    if (frame) for (const slot of completedMissionTargetSlots(m)) occupied.add(slot);
    const nextSlot = () => {
      let slot = 0;
      while (occupied.has(slot)) slot += 1;
      occupied.add(slot);
      return slot;
    };
    const spawnAt = (durableSlot, spec, yard = null) => {
      resolveClearSpawnPos(this.state, spec, yard ? { candidateAt: aroundBerth(spec.pos, yard) } : undefined);
      const ent = helpers.spawnEntity(spec);
      if (!ent) return null;
      this._stampMissionTargetIdentity(ent, m, durableSlot);
      if (m.type === 'tow_recovery' && !m.storyTag && !m.params?.workingBattlefield
        && !ropeDeliverStageFor(m) && m.source !== 'blackLineRecovery' && physicalRoleOf(ent) === PHYSICAL_ROLE.SLAG_CORE) {
        m.params.towHome ||= { x: ent.pos.x, z: ent.pos.z };
      }
      m.targetEntityIds.push(ent.id);
      return ent;
    };
    if (m.type === 'tow_recovery' && have.core < wantCore) {
      const durableSlot = nextSlot();
      const rng = nextRng(durableSlot);
      const ang = rng() * Math.PI * 2;
      const r = 220 + rng() * 80;
      const bodyRadius = Math.max(8, Number(m.params && m.params.bodyRadius) || 16);
      const cachePos = ashfallCacheApproachPos(m, -200);
      const buoy = starterBuoySpec(m, sectorLocalToGlobalForSector);
      const ropeStage = ropeDeliverStageFor(m);
      // An ordinary tow pays on docking anywhere in the yard; a story tow pays only at the hull.
      const berth = this._missionBerthPos(m), yard = berth && !this._usesStoryDestDock(m) ? berth : null;
      if (ropeStage) {
        // Offset toward the hopper so the mission copy never lands on the pinned boulder at the centre.
        const toHopperX = ropeStage.hopperLocal.x - ropeStage.centreLocal.x;
        const toHopperZ = ropeStage.hopperLocal.z - ropeStage.centreLocal.z;
        const toHopperLen = Math.hypot(toHopperX, toHopperZ) || 1;
        const spawnLocal = {
          x: ropeStage.centreLocal.x + (toHopperX / toHopperLen) * ropeStage.spawnOffsetWu,
          z: ropeStage.centreLocal.z + (toHopperZ / toHopperLen) * ropeStage.spawnOffsetWu,
        };
        const park = m.params?.ropeBoulderPark || null;
        const spawnedBoulder = spawnAt(durableSlot, {
          type: 'asteroid',
          team: 2,
          pos: park ? { ...park.pos } : sectorLocalToGlobalForSector(spawnLocal, ropeStage.sectorId),
          vel: park ? { ...park.vel } : { x: 0, z: 0 },
          rot: park ? park.rot : 0,
          radius: ropeStage.radiusWu,
          mass: ropeStage.massU,
          hull: park && Number.isFinite(park.hull) ? park.hull : 220,
          hullMax: 220,
          collides: true,
          physicsBody: { radius: asteroidColliderRadius(null, ropeStage.radiusWu), mass: ropeStage.massU },
          data: {
            missionTag: m.id,
            physicalRole: PHYSICAL_ROLE.SLAG_CORE,
            claimBodyId: ropeStage.claimBodyId,
            name: 'Claim boulder',
            scanLabel: 'CLAIM BOULDER',
            tetherable: true,
          },
        });
        if (spawnedBoulder && park) delete m.params.ropeBoulderPark;
      } else if (buoy) {
        if (m.params?.hazardLane) {
          const field = SECTOR_BY_ID.get(m.destSectorId)?.fields?.find((row) => row.id === 'f_helios_starter');
          if (field?.center && field.clusterRadius) {
            const center = sectorLocalToGlobalForSector(field.center, m.destSectorId);
            const dx = buoy.pos.x - center.x;
            const dz = buoy.pos.z - center.z;
            const length = Math.hypot(dx, dz) || 1;
            buoy.pos = { x: center.x + dx / length * field.clusterRadius * 0.7,
              z: center.z + dz / length * field.clusterRadius * 0.7 };
          }
        }
        buoy.data.physicalRole = PHYSICAL_ROLE.SLAG_CORE;
        spawnAt(durableSlot, buoy);
      } else spawnAt(durableSlot, {
        type: m.source === 'blackLineRecovery' ? 'wreck' : 'asteroid',
        team: 2,
        pos: outsideBerth(cachePos || { x: px + Math.cos(ang) * r, z: pz + Math.sin(ang) * r }, yard, r - 220),
        vel: { x: 0, z: 0 },
        rot: rng() * Math.PI * 2,
        radius: bodyRadius,
        mass: m.source === 'blackLineRecovery' ? m.params.massU * 1.8 : Math.max(40, m.params && m.params.massU || 36),
        hull: 220,
        hullMax: 220,
        collides: true,
        physicsBody: { radius: asteroidColliderRadius(null, bodyRadius) },
        data: {
          missionTag: m.id,
          physicalRole: PHYSICAL_ROLE.SLAG_CORE,
          scanLabel: (m.params && m.params.scanLabel) || 'SLAG CORE',
          tetherable: true,
          ...(m.params && m.params.tetherPayload ? { tetherPayload: true } : {}),
          // Feed the Maw: the "core" is a living maw, so scanners and scars read it as fauna.
          ...(m.params && m.params.furnaceMaw === true ? { furnaceMaw: true } : {}),
        },
      }, yard);
    }
    if (m.type === 'demolition' && have.tower < wantTower) {
      const durableSlot = nextSlot();
      const rng = nextRng(durableSlot);
      const ang = rng() * Math.PI * 2;
      const r = 260 + rng() * 90;
      const cachePos = ashfallCacheApproachPos(m, 260);
      spawnAt(durableSlot, {
        type: 'wreck',
        team: 2,
        pos: cachePos || { x: px + Math.cos(ang) * r, z: pz + Math.sin(ang) * r },
        vel: { x: 0, z: 0 },
        rot: rng() * Math.PI * 2,
        radius: 26,
        mass: 180,
        hull: 160,
        hullMax: 160,
        collides: true,
        collisionMask: MISSION_WRECK_COLLISION_MASK,
        // SFQ-B025: the named mass is the body's own mass, not a density re-derive.
        physicsBody: { shape: 'capsule', mass: 180 },
        data: {
          missionTag: m.id,
          physicalRole: PHYSICAL_ROLE.TOWER,
          proportions: WRECK_COLLIDER_PROPORTIONS,
          scanLabel: starterSite ? starterSite.label.toUpperCase() : 'DEAD TOWER',
          tetherable: true,
        },
      });
      // Something to throw. Plain loose rock: nobody's target, and it stays whether or not it is used.
      for (let i = 0; starterSite && i < 3; i++) {
        const a = ang + (i + 1) * Math.PI / 2;
        const rock = {
          type: 'asteroid', team: 2, radius: 11, mass: 34, hull: 220, hullMax: 220, collides: true,
          pos: { x: px + Math.cos(ang) * r + Math.cos(a) * 130, z: pz + Math.sin(ang) * r + Math.sin(a) * 130 },
          vel: { x: 0, z: 0 }, rot: a,
          physicsBody: { radius: asteroidColliderRadius(null, 11) },
          data: { scanLabel: 'LOOSE ROCK', tetherable: true },
        };
        resolveClearSpawnPos(this.state, rock);
        helpers.spawnEntity(rock);
      }
    }
    if (m.type === 'rescue_under_fire') {
      // FB-067 pocket_pull: the variant's podSpreadWu is the pocket's own radius — a tight
      // cluster of pods reads as one problem under heavy cover, not a scattered field.
      const podSpread = Number.isFinite(m.params && m.params.podSpreadWu)
        ? Math.max(40, m.params.podSpreadWu) : null;
      const activeActorIds = b2Rescue ? new Set((m.targetEntityIds || []).map((id) => {
        const entity = this.state.entities && this.state.entities.get(id);
        return entity && entity.data && entity.data.missionActorId;
      }).filter(Boolean)) : null;
      const podIndices = b2Rescue
        ? Array.from({ length: configuredPodCount }, (_, index) => index).filter((index) => {
          const actorId = b2RescueActorIdentity(m, rescuePodActor, index);
          return !rescueActorOutcomes[actorId] && !activeActorIds.has(actorId);
        })
        : Array.from({ length: Math.max(0, wantPods - have.pods) }, (_, offset) => have.pods + offset);
      for (const i of podIndices) {
        const durableSlot = b2Rescue ? i : nextSlot();
        const rng = nextRng(durableSlot);
        const ang = rng() * Math.PI * 2;
        const r = podSpread != null
          ? podSpread * (0.6 + rng() * 0.5)
          : 180 + rng() * 70;
        const podActor = rescuePodActor || {};
        const defaultPos = { x: px + Math.cos(ang) * r, z: pz + Math.sin(ang) * r };
        const berth = frame?.pods[durableSlot];
        const pos = berth ? { x: px + berth.x, z: pz + berth.z }
          : authoredRescuePosition(this.state, px, pz, b2Rescue && podActor, i, defaultPos);
        spawnAt(durableSlot, rescuePodSpec(m, podActor, i, pos, rng() * Math.PI * 2, berth));
      }
    }
    // FB-067: picket/escort bodies spawn for ANY type whose variant rows them in. A demolition
    // picket screens the TOWER (anchored on the live body, falling back to the player ring);
    // a rescue escort screens the pod pocket as before.
    if (wantEscorts > have.escorts) {
      const sector = SECTOR_BY_ID.get(m.destSectorId);
      const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
      const tower = m.type === 'demolition' ? this._physicalTargetOf(m, PHYSICAL_ROLE.TOWER) : null;
      const anchor = tower && tower.pos ? { x: tower.pos.x, z: tower.pos.z } : { x: px, z: pz };
      const activeActorIds = b2Rescue ? new Set((m.targetEntityIds || []).map((id) => {
        const entity = this.state.entities && this.state.entities.get(id);
        return entity && entity.data && entity.data.missionActorId;
      }).filter(Boolean)) : null;
      const escortIndices = b2Rescue
        ? Array.from({ length: configuredEscortCount }, (_, index) => index).filter((index) => {
          const actorId = b2RescueActorIdentity(m, rescueEscortActor, index);
          return !rescueActorOutcomes[actorId] && !activeActorIds.has(actorId);
        })
        : Array.from({ length: Math.max(0, wantEscorts - have.escorts) }, (_, offset) => have.escorts + offset);
      for (const i of escortIndices) {
        const durableSlot = b2Rescue ? configuredPodCount + i : nextSlot();
        const rng = nextRng(durableSlot);
        const ang = rng() * Math.PI * 2;
        const defaultPos = tower
          ? { x: anchor.x + Math.cos(ang) * (120 + rng() * 60), z: anchor.z + Math.sin(ang) * (120 + rng() * 60) }
          : starterSite
            ? { x: px + Math.cos(ang) * (300 + rng() * 100), z: pz + Math.sin(ang) * (300 + rng() * 100) }
            : (missionHostileSpawnPos(this.state, anchor, rng) || { x: px + 400, z: pz + 200 });
        const escortActor = rescueEscortActor || {};
        const flank = frame?.escorts[durableSlot - configuredPodCount];
        const holding = flank && { x: px + flank.x, z: pz + flank.z };
        const pos = holding && outsideMissionPortSafety(this.state, holding)
          ? holding : authoredRescuePosition(this.state, px, pz, b2Rescue && escortActor, i, defaultPos);
        const spec = makeEnemySpawnSpec(escortActor.archetype || 'wasp_swarmer', Math.round((lvLo + lvHi) / 2), pos, {
          startedTick: this.state?.tick,
        });
        spec.data = spec.data || {};
        spec.data.missionTag = m.id;
        spec.data.physicalRole = PHYSICAL_ROLE.ESCORT;
        spec.data.scanLabel = m.type === 'demolition' ? 'TOWER PICKET' : (escortActor.scanLabel || 'RESCUE ESCORT');
        if (b2Rescue) spec.data.missionActorId = b2RescueActorIdentity(m, escortActor, i);
        spawnAt(durableSlot, spec);
      }
    }
  },

  _spawnAuthoredSetPieceTargets(m, nextRng, px, pz) {
    const helpers = this.helpers;
    const definition = authoredDefinitionOf(m);
    const encounter = authoredEncounterOf(definition);
    if (!helpers || !helpers.spawnEntity || !encounter) return;
    if (encounter.lane && this._spawnStagedSetPieceTargets(m, encounter, nextRng, px, pz)) return;
    const have = this._countAuthoredRoles(m);
    const occupied = new Set((m.targetEntityIds || []).map((id) => (
      missionTargetSlotOf(this.state.entities.get(id), m.id)
    )).filter((slot) => slot != null));
    const nextSlot = () => {
      let slot = 0;
      while (occupied.has(slot)) slot += 1;
      occupied.add(slot);
      return slot;
    };
    const facilityPos = definition.facilityRole
      && this.state.world && this.state.world.currentSectorId === 'sector_tethys_junction'
      && m.destSectorId !== 'sector_ashfall_reach'
      ? setPieceFacilityWorldPos(definition.facilityRole)
      : null;
    const doorPos = ashfallBlockadeDoorPos(this, m, definition);
    const sector = SECTOR_BY_ID.get(m.destSectorId);
    const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
    for (const actor of encounter.actors || []) {
      const want = Math.max(1, actor.count || 1);
      const haveCount = have[actor.role] || 0;
      for (let i = haveCount; i < want; i++) {
        const durableSlot = nextSlot();
        const rng = nextRng(durableSlot);
        const ang = rng() * Math.PI * 2;
        const r = 180 + rng() * 90;
        const pos = doorPos && (actor.role === definition.primaryRole || actor.hostile)
          ? {
            x: doorPos.x + (actor.hostile ? Math.cos(ang) * 70 : 0),
            z: doorPos.z + (actor.hostile ? Math.sin(ang) * 70 : 0),
          }
          : facilityPos && actor.role === definition.primaryRole
          ? {
            x: facilityPos.x + Math.cos(ang) * 40,
            z: facilityPos.z + Math.sin(ang) * 40,
          }
          : actor.hostile
            ? (missionHostileSpawnPos(this.state, { x: px, z: pz }, rng) || {
              x: px + 400, z: pz + 200,
            })
            : { x: px + Math.cos(ang) * r, z: pz + Math.sin(ang) * r };
        let spec;
        if (actor.kind === 'ship') {
          spec = makeEnemySpawnSpec(actor.archetype || 'wasp_swarmer', Math.round((lvLo + lvHi) / 2), pos, {
            startedTick: this.state?.tick,
          });
          spec.data = spec.data || {};
          if (Number.isFinite(actor.hull)) {
            spec.hull = actor.hull;
            spec.hullMax = actor.hull;
          }
        } else {
          spec = {
            type: actor.kind === 'asteroid' ? 'asteroid' : 'wreck',
            team: 2,
            pos,
            vel: { x: 0, z: 0 },
            rot: rng() * Math.PI * 2,
            radius: actor.radius || 12,
            mass: actor.mass || 40,
            hull: actor.hull || 80,
            hullMax: actor.hull || 80,
            collides: true,
            data: { tetherable: actor.tetherable !== false },
          };
        }
        spec.data = spec.data || {};
        spec.data.missionTag = m.id;
        spec.data.physicalRole = actor.role;
        spec.data.scanLabel = actor.scanLabel || actor.role;
        if (spec.type === 'wreck') spec.collisionMask = MISSION_WRECK_COLLISION_MASK;
        if (actor.tetherable) spec.data.tetherable = true;
        resolveClearSpawnPos(this.state, spec);
        const ent = helpers.spawnEntity(spec);
        if (!ent) continue;
        this._stampMissionTargetIdentity(ent, m, durableSlot);
        m.targetEntityIds.push(ent.id);
      }
    }
  },

  /**
   * A staged piece (encounter.lane): one finite cast along one lane. Every role/index is issued
   * once and never topped up — a bowled pin stays down — and the lane is chosen once and kept on
   * the contract. Returns false when no lane clears the port, and the caller falls back to the
   * ordinary scatter.
   */
  _spawnStagedSetPieceTargets(m, encounter, nextRng, px, pz) {
    const helpers = this.helpers;
    const state = this.state;
    // A cast that went through a world record (a sector round trip) comes back with its tag and
    // its AI but without its authored role. Put the role back before anything reads the cast:
    // an unrecognised pin still holds its slot with guns cold while the pilot shoots at it.
    const shipActor = stagedShipActor(encounter);
    if (shipActor) {
      for (const id of m.targetEntityIds || []) {
        const entity = state.entities.get(id);
        if (!entity || entity.alive === false || entity.type !== 'ship' || physicalRoleOf(entity)) continue;
        const data = entity.data || (entity.data = {});
        data.physicalRole = shipActor.role;
        data.scanLabel = shipActor.scanLabel || shipActor.role;
      }
    }
    m.params = m.params || {};
    const stage = (m.params.laneStage ??= { lane: null, issued: {} });
    if (!stage.lane) {
      const rng = nextRng('lane');
      const reach = laneReachWu(encounter);
      for (let attempt = 0; attempt < 8 && !stage.lane; attempt++) {
        const centre = missionHostileSpawnPos(state, { x: px, z: pz }, rng);
        if (!centre) break;
        const lane = laneFrom({ x: px, z: pz }, centre);
        // The reef stands behind the rack: the whole lane clears the port, not only its centre.
        if (lane && outsideMissionPortSafety(state, lanePoint(lane, reach, 0))) stage.lane = lane;
      }
      if (!stage.lane) return false;
    }
    const sector = SECTOR_BY_ID.get(m.destSectorId);
    const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
    const level = Math.round((lvLo + lvHi) / 2);
    let slot = 0;
    for (const actor of encounter.actors || []) {
      const want = Math.max(1, actor.count || 1);
      for (let index = 0; index < want; index++, slot++) {
        const key = `${actor.role}/${index}`;
        if (Object.hasOwn(stage.issued, key)) continue;
        const rng = nextRng(key);
        const offset = actor.stagingByIndex[index];
        const pos = lanePoint(stage.lane, offset.forwardWu, offset.sideWu);
        let spec;
        if (actor.kind === 'ship') {
          spec = makeEnemySpawnSpec(actor.archetype || 'wasp_swarmer', level, pos, {
            startedTick: state?.tick,
          });
          spec.data = spec.data || {};
          if (Number.isFinite(actor.hull)) {
            spec.hull = actor.hull;
            spec.hullMax = actor.hull;
          }
          if (Number.isFinite(actor.shield)) {
            spec.shield = actor.shield;
            spec.shieldMax = actor.shield;
          }
          // The wedge faces back up the lane, at the approach.
          spec.rot = Math.atan2(-stage.lane.uz, -stage.lane.ux);
          if (actor.held) Object.assign(spec.data.ai, rackBowlHold(pos, state?.tick));
        } else {
          spec = {
            type: actor.kind === 'asteroid' ? 'asteroid' : 'wreck',
            team: 2,
            pos,
            vel: { x: 0, z: 0 },
            rot: rng() * Math.PI * 2,
            radius: actor.radius || 12,
            mass: actor.mass || 40,
            hull: actor.hull || 80,
            hullMax: actor.hull || 80,
            collides: true,
            data: { tetherable: actor.tetherable !== false },
          };
          if (actor.fixed) {
            // Fixed rock is the lane's furniture (the reef): the solver never moves it.
            spec.physicsBody = {
              schemaVersion: 1, shape: 'ball', dynamic: false,
              radius: spec.radius, mass: spec.mass, material: 'asteroid', revision: 0,
            };
            spec.data.isLandmark = true;
          }
        }
        spec.data = spec.data || {};
        spec.data.missionTag = m.id;
        spec.data.physicalRole = actor.role;
        spec.data.scanLabel = actor.scanLabel || actor.role;
        if (spec.type === 'wreck') spec.collisionMask = MISSION_WRECK_COLLISION_MASK;
        if (actor.tetherable) spec.data.tetherable = true;
        // The cast is authored: its own members are the formation, not obstacles to each other.
        // The calm-world clearance still holds against everything else — a field rock or a
        // hauler parked on a slot walks that one body aside, never the whole lane.
        resolveClearSpawnPos(this.state, spec, {
          rng,
          ignore: (row) => !!(row && row.data && row.data.missionTag === m.id),
        });
        const ent = helpers.spawnEntity(spec);
        if (!ent) continue; // denied this pass: not issued, so the next ensure retries it
        // Only "issued or not" is ever read: entity ids are remapped by a load.
        stage.issued[key] = true;
        this._stampMissionTargetIdentity(ent, m, slot);
        m.targetEntityIds.push(ent.id);
      }
    }
    return true;
  },

  /**
   * The rack settles through its own step (driveRackBowl). A contact only keeps the tally
   * current: a reported kill is a pin down, and mass striking a pin opens the strike window and
   * wakes the wedge. Nothing completes here.
   */
  _rackBowlContact(m, on, role) {
    const tally = rackBowlTally(m);
    if (on === 'kill') {
      tally.pending = (Number(tally.pending) || 0) + 1;
    } else if (role === RACK_PIN_ROLE && on === 'whip') {
      rackBowlRockOnRack(tally, Number(this.state.simTime) || 0);
      this._wakeRack(m);
    }
    return false;
  },

  /** Something touched a pin: every pin still holding breaks off and fights where it stands. */
  _wakeRack(m) {
    rackBowlWake(rackBowlPins(this, m), this.state.tick | 0);
  },

  /** The pilot opened fire: the rack is the guns' work until mass touches it again. */
  _onRackBowlFire(p) {
    if (!p || p.ownerId !== this.state.playerId) return;
    for (const m of this.state.missions.active || []) {
      if (m.status === 'active' && rackBowlOf(m)) rackBowlGunsFired(rackBowlTally(m));
    }
  },

  /** Damage to a pin wakes the rack, whatever dealt it — a bullet, a hull, a thrown rock. */
  _onRackBowlDamage(p) {
    if (!p || p.targetId == null) return;
    const target = this.state.entities.get(p.targetId);
    if (!target || !target.data || target.data.physicalRole !== RACK_PIN_ROLE) return;
    for (const m of this.state.missions.active || []) {
      if (m.status === 'active' && rackBowlOf(m) && target.data.missionTag === m.id) this._wakeRack(m);
    }
  },

  _spawnCapitalBossTargets(m, nextRng, px, pz) {
    const helpers = this.helpers;
    const encounterId = m && m.params && m.params.encounterId;
    const encounter = capitalBossEncounter(encounterId);
    if (!helpers || !helpers.spawnEntity || !encounter) return;
    const state = this.state;
    m.params = m.params || {};
    // Finite cast: the ledger is the durable issuance record serialized with mission params.
    // Keys are authored role slots `missionId/role/index`. A spent, dead or consumed actor keeps
    // its issued slot forever; only a genuinely denied spawn (null, slot never created) may retry.
    const actorLedger = (m.params.capitalActorLedger ??= {});
    const sector = SECTOR_BY_ID.get(m.destSectorId);
    const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
    // Stable authored indices 0..count-1, never haveCount..want: a count of alive rocks cannot
    // distinguish "never spawned" from "spent", so the old count-based loop would replenish
    // ammunition after consumption or reload.
    const orderedActors = [
      ...(encounter.actors || []).filter((a) => a && a.role === PHYSICAL_ROLE.CAPITAL),
      ...(encounter.actors || []).filter((a) => a && a.role !== PHYSICAL_ROLE.CAPITAL),
    ];
    // The capital's placed pose anchors the authored ballast layout. This is INITIAL layout for
    // this spawn batch only — never a per-tick formation constraint or a teleport of a live rock.
    let bossPose = null;
    const liveBoss = this._physicalTargetOf(m, PHYSICAL_ROLE.CAPITAL);
    if (liveBoss && liveBoss.alive !== false) {
      bossPose = { pos: { x: liveBoss.pos.x, z: liveBoss.pos.z }, rot: liveBoss.rot || 0 };
    }

    for (const actor of orderedActors) {
      const want = Math.max(1, actor.count || 1);
      const isCapital = actor.role === PHYSICAL_ROLE.CAPITAL;
      for (let actorIndex = 0; actorIndex < want; actorIndex++) {
        const actorKey = `${m.id}/${actor.role}/${actorIndex}`;
        if (Object.hasOwn(actorLedger, actorKey)) continue;
        const rng = nextRng(actorKey);
        const rot = rng() * Math.PI * 2;
        let pos;
        if (isCapital) {
          pos = missionHostileSpawnPos(state, { x: px, z: pz }, rng) || { x: px + 360, z: pz + 180 };
        } else if (bossPose) {
          const anchored = capitalBossBallastPosition(encounter, bossPose, actorIndex);
          pos = { x: anchored.x, z: anchored.z };
        } else {
          // Boss not placed yet this pass (denial is retryable): hold the ballast on the mission
          // ring rather than inventing a boss pose.
          const ang = rng() * Math.PI * 2;
          const r = 200 + rng() * 80;
          pos = { x: px + Math.cos(ang) * r, z: pz + Math.sin(ang) * r };
        }
        let spec;
        if (actor.kind === 'ship') {
          spec = makeEnemySpawnSpec(actor.archetype || 'bruiser_brawler', Math.round((lvLo + lvHi) / 2), pos, {
            startedTick: state?.tick,
            motive: 'capital_interdiction',
            engagementTrigger: 'capital_boss_contract',
          });
          spec.data = spec.data || {};
          delete spec.data.reinforcements;
          // Hull, shield, armour, mass, radius and speed come from the score's own actor in
          // decorateCapitalBossSpawnSpec below — the same stamp Swarm uses.
          spec.rot = rot;
        } else {
          spec = {
            type: actor.kind === 'asteroid' ? 'asteroid' : 'wreck',
            team: 2,
            pos,
            vel: { x: 0, z: 0 },
            rot,
            radius: actor.radius || 12,
            mass: actor.mass || 40,
            hull: actor.hull || 80,
            hullMax: actor.hull || 80,
            collides: true,
            data: { tetherable: actor.tetherable !== false },
          };
        }
        spec.data = spec.data || {};
        spec.data.missionTag = m.id;
        spec.data.physicalRole = actor.role;
        spec.data.scanLabel = actor.scanLabel || actor.role;
        if (spec.type === 'wreck') spec.collisionMask = MISSION_WRECK_COLLISION_MASK;
        spec.data.capitalSubsystemRoles = { ...(encounter.subsystemRoles || CAPITAL_BOSS.subsystemRoles) };
        spec.data.capitalImmunity = false;
        if (actor.tetherable) spec.data.tetherable = true;
        // Instance missionTag is kept (mission ownership); the decorator assigns the explicit
        // DEFINITION doctrine in data.ai.combatDoctrineId and stamps persistence/save identity.
        decorateCapitalBossSpawnSpec(spec, actor, encounter, { missionId: m.id, index: actorIndex });
        const entity = spawnCapitalActorOnce({
          ledger: actorLedger,
          spec,
          spawnEntity: (owned) => this.spawnOwnedCapitalBossActor(m, owned),
        });
        if (entity && isCapital) {
          bossPose = { pos: { x: entity.pos.x, z: entity.pos.z }, rot: entity.rot || rot };
        }
      }
    }
    // The whole initial cast exists (or its denials are ledgered): start the authored score
    // synchronously so stock fire is closed before the capital's first AI decision tick.
    if (Object.hasOwn(actorLedger, `${m.id}/${PHYSICAL_ROLE.CAPITAL}/0`)) {
      const boss = this._physicalTargetOf(m, PHYSICAL_ROLE.CAPITAL);
      if (boss) {
        this.bus.emit('capitalBoss:start', {
          encounterId: encounter.id,
          fightId: m.id,
          bossId: boss.id,
          targetId: state.playerId,
          mirror: 1,
        });
      }
    }
  },

  /**
   * The ONE mission-owned spawn boundary for a capital boss cast (and wing members). Enforces the
   * native spawn budget, adjusts an authored placement that would overlap the player, another live
   * body or a protected area (the authored offset is a desire, not a bypass of native placement
   * safety), stamps durable mission identity on the owner's numeric target slot, and registers the
   * returned id. A null/throwing native spawn never leaks a budget grant.
   */
  spawnOwnedCapitalBossActor(m, spec) {
    const helpers = this.helpers;
    if (!m || !helpers || typeof helpers.spawnEntity !== 'function') {
      throw new Error('Capital boss owned spawn requires the mission spawn owner');
    }
    if (!spec || !spec.pos) return null;
    const state = this.state;
    const jitterKey = (spec.data && (spec.data.capitalBossActorKey || spec.data.capitalBossWingKey)) || m.id;
    spec.pos = capitalBossAdjustedPlacement(
      state,
      spec.pos,
      Number.isFinite(spec.radius) ? spec.radius : 12,
      jitterKey,
    );
    if (!spec.pos) return null; // hard safety floor violated: denied, retryable, nothing issued
    const budget = helpers.spawnBudget;
    const requester = `mission:${m.id}`;
    if (budget && typeof budget.request === 'function' && budget.request(1, requester) <= 0) {
      return null;
    }
    let ent = null;
    try {
      resolveClearSpawnPos(this.state, spec);
      ent = helpers.spawnEntity(spec);
    } catch (error) {
      if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
      throw error;
    }
    if (!ent) {
      if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
      return null;
    }
    if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
    this._stampMissionTargetIdentity(ent, m, this._nextCapitalBossTargetSlot(m));
    m.targetEntityIds.push(ent.id);
    return ent;
  },

  /** Mission owner's numeric durable-slot allocator. Separate from authored role indices. */
  _nextCapitalBossTargetSlot(m) {
    const occupied = new Set((m.targetEntityIds || []).map((id) => (
      missionTargetSlotOf(this.state.entities.get(id), m.id)
    )).filter((slot) => slot != null));
    let slot = 0;
    while (occupied.has(slot)) slot += 1;
    return slot;
  },

  /**
   * The living-world adopt view is shipLike/wrecks by design ("never rocks or FX"), so the capital
   * cast's mission-pinned BALLAST bodies (asteroids) silently fall out of targetEntityIds on every
   * adopt pass. Under the old count-based spawner that shed turned into the renewable-ammunition
   * fountain; under the finite ledger it must instead be repaired by CONTENT: durable actor/wing
   * keys re-attach their live bodies, and issued slots never mint replacements.
   */
  _reattachCapitalBossCastTargets(m, liveByKey = null) {
    if (!isCapitalBossMission(m)) return 0;
    const prefix = `${m.id}/`;
    const have = new Set(m.targetEntityIds || []);
    let reattached = 0;
    const castIndex = this.state.entityIndex;
    const cast = entityIndexMarked(castIndex) && castIndex.ready === true
      && castIndex.capitalBossCast instanceof Set ? castIndex.capitalBossCast : this.state.entityList || [];
    for (const e of cast) {
      if (!e) continue;
      const key = e.data && (e.data.capitalBossActorKey || e.data.capitalBossWingKey);
      // Optional single-pass sink for reconcileCapitalBossOwner: the same walk
      // records the last live body per durable key it repoints ledger slots at
      // (last-wins, exactly as its separate scan did), so a restore reconcile
      // no longer walks the cast twice.
      if (liveByKey && key && e.alive !== false) liveByKey.set(String(key), e);
      if (e.alive === false) continue;
      if (!key || !String(key).startsWith(prefix) || have.has(e.id)) continue;
      m.targetEntityIds.push(e.id);
      have.add(e.id);
      reattached += 1;
    }
    return reattached;
  },

  /**
   * Restore-side owner reconciliation for one restored fight: re-adopt live rematerialized
   * targets (durable mission+slot identity is the save seam), re-attach the authored cast by
   * durable key (the adopt view never yields asteroids), and re-point issuance ledger entity ids
   * at their durable-key rematerializations. Issued slots are never re-minted and spent/denied
   * slots are preserved; an absent entity keeps its issued slot (it may be temporarily unloaded —
   * absence is not permission to respawn).
   */
  reconcileCapitalBossOwner(record) {
    const fightId = record && record.fightId;
    if (fightId == null) return 0;
    const m = (this.state.missions.active || []).find((row) => (
      row && row.id === fightId && isCapitalBossMission(row)
    ));
    if (!m) return 0;
    this._adoptLiveMissionTargets(m);
    let repointed = 0;
    const liveByKey = new Map();
    this._reattachCapitalBossCastTargets(m, liveByKey);
    const repoint = (ledger) => {
      for (const [slot, entry] of Object.entries(ledger || {})) {
        if (!entry || entry.entityId == null) continue;
        const live = liveByKey.get(String(slot));
        if (live && live.id !== entry.entityId) {
          entry.entityId = live.id;
          repointed += 1;
        }
      }
    };
    repoint(m.params && m.params.capitalActorLedger);
    repoint(m.params && m.params.capitalWingLedger);
    return repointed;
  },

  _countAuthoredRoles(m) {
    const counts = {};
    for (const id of m && m.targetEntityIds || []) {
      const e = this.state.entities.get(id);
      if (!e || e.alive === false) continue;
      const role = physicalRoleOf(e);
      if (!role) continue;
      counts[role] = (counts[role] || 0) + 1;
    }
    return counts;
  },

  _countPhysicalRoles(m) {
    const counts = { core: 0, tower: 0, pods: 0, escorts: 0 };
    for (const id of m && m.targetEntityIds || []) {
      const e = this.state.entities.get(id);
      if (!e || e.alive === false) continue;
      const role = physicalRoleOf(e);
      if (role === PHYSICAL_ROLE.SLAG_CORE) counts.core += 1;
      else if (role === PHYSICAL_ROLE.TOWER) counts.tower += 1;
      else if (role === PHYSICAL_ROLE.POD) counts.pods += 1;
      else if (role === PHYSICAL_ROLE.ESCORT) counts.escorts += 1;
    }
    return counts;
  },

  _physicalTargetOf(m, role) {
    for (const id of m && m.targetEntityIds || []) {
      const e = this.state.entities.get(id);
      if (e && e.alive !== false && physicalRoleOf(e) === role) return e;
    }
    return null;
  },

  // Called after the save owner has validated the attachment's two occupant
  // generations. Rebinding is silent: a replayed latch would score the leg twice.
  restoreTowCustody(target) {
    if (!target || physicalRoleOf(target) !== PHYSICAL_ROLE.SLAG_CORE) return;
    for (const m of this.state.missions.active || []) {
      if (m.type !== 'tow_recovery' || m.status !== 'active' || !m.params
        || m.id !== target.data?.missionId || m.id !== target.data?.missionTag
        || m.objectiveProgress >= m.objectiveTarget || !m.targetEntityIds.includes(target.id)) continue;
      m.params.latchedTargetId = target.id;
      m.params.latchedRole = PHYSICAL_ROLE.SLAG_CORE;
      if (m.source === 'firstBoard' && isFirstBoardBuoy(m)) rememberClaimBuoyGrip(this.state, target);
      this._refreshTrackedMissionNav(m);
      return;
    }
  },

  _playerLatchedTo(m, role) {
    const tether = this.state.player && this.state.player.tether;
    const fromTether = tether && tether.targetId != null ? tether.targetId : null;
    const fromMission = m.params && m.params.latchedTargetId;
    const targetId = fromTether != null ? fromTether : fromMission;
    if (targetId == null) return null;
    const e = this.state.entities.get(targetId);
    if (!e || e.alive === false || physicalRoleOf(e) !== role) return null;
    if (!m.targetEntityIds || !m.targetEntityIds.includes(e.id)) return null;
    if (((m.params?.starterWorkdayVersion === 1 && m.params.starterJobId === 'starter_pelican')
      || (m.source === 'firstBoard' && isFirstBoardBuoy(m)))
      && (!isOriginalStarterBuoyTow(this.state, e) || !playerHoldsStarterBuoy(this.state, e))) return null;
    return e;
  },

  _entityNearDestBerth(entity, m) {
    if (!entity || !entity.pos) return false;
    const berth = this._missionBerthPos(m);
    if ((m.source === 'blackLineRecovery' || (m.source === 'firstBoard' && isFirstBoardBuoy(m)))
      && (!berth || this.state.world?.currentSectorId !== m.destSectorId)) return false;
    if (!berth) return this.state.world && this.state.world.currentSectorId === m.destSectorId;
    return Math.hypot((entity.pos.x || 0) - (berth.x || 0), (entity.pos.z || 0) - (berth.z || 0))
      <= PHYSICAL_BERTH_WU;
  },

  _storyDestStation(m) {
    const live = this._liveStation(m && m.destStationId);
    if (live && live.pos) return live;
    const destId = m && m.destStationId;
    if (!destId) return null;
    return findLivingWorldActorStation(this.state, destId);
  },

  _entityAtStoryDestDock(entity, m) {
    if (isSlateCore(m)) return slateCoreAtReceiver(this, m, entity);
    if (hasMawReceiving(m)) return mawAtReceiver(this, m, entity);
    if (!entity || !entity.pos) return false;
    const station = this._storyDestStation(m);
    if (!station || !station.pos) return false;
    const hullR = Number(station.radius);
    const dockR = Number(station.data && station.data.dockRadius);
    const berthR = Math.max(
      Number.isFinite(hullR) && hullR > 0 ? hullR : 0,
      Number.isFinite(dockR) && dockR > 0 ? dockR : 0,
    );
    if (!(berthR > 0)) return false;
    const cargoR = Number.isFinite(entity.radius) && entity.radius > 0 ? entity.radius : 0;
    const limit = berthR + cargoR + STORY_LATCH_DOCK_SLACK_WU;
    const dist = Math.hypot(
      (entity.pos.x || 0) - (station.pos.x || 0),
      (entity.pos.z || 0) - (station.pos.z || 0),
    );
    return dist <= limit;
  },

  _usesStoryDestDock(m) {
    const tag = m && m.storyTag;
    if (typeof tag !== 'string') return false;
    // Story B2–B4 dest-dock (latch-dock, throw, sling) uses the tightened
    // station-hull + slack gate, not the leftover 700 WU berth radius — covers the
    // legacy single-contract tags (b2:elroy, b3:bigger_boat) and the W-BOOKS-3-4
    // book tags (b3:berth, b3:maw, b4:operation).
    return (
      tag.startsWith('campaign47a:b2:')
      || tag.startsWith('campaign47a:b3:')
      || tag === 'campaign47a:b4:operation'
    );
  },

  _completePhysical(m, index, method) {
    if (!m || m.status !== 'active') return false;
    // B4 v1 is settled only by the Frontier owner's live six-slot weld receipt. The inherited
    // tow-recovery paths remain intact for old accepted jobs without this version marker.
    if (m.params?.frontierBarnRaisingVersion === 1) return false;
    // W-BOOKS-3-4: a book contract whose authored extra is still owed refuses the settle —
    // the maw stays on the lane until the slag has knocked it stupid. Only contracts that
    // carry an extras param are affected; every other physical completion path is unchanged.
    if (!this._bookExtrasSatisfied(m)) {
      const rows = this._bookExtrasPending(m);
      if (rows.length) this._sayStoryLine(`Still owed: ${rows.join('; ')}.`, 5);
      return false;
    }
    if (!prepareSlateReceipt(this, m, method) || !prepareMawReceipt(this, m, method)) return false;
    m.params = m.params || {};
    m.params.completionMethod = method;
    if (isCampaign47aB2Rescue(m)) {
      // Settlement rescues the remaining cohort; destroyed pods are never counted.
      const count = b2RescueActorCount(m, b2RescueActorForRole(m, PHYSICAL_ROLE.POD), 'podCount');
      const lost = Object.values(ensureB2RescueActorOutcomes(m)).filter(value => value === 'lost').length;
      this.state.story.flags.reckoning_b2_saved_pods = Math.max(0, count - lost);
    }
    m.objectiveProgress = m.objectiveTarget;
    this._completeMission(m, index);
    this._offerSetPieceFollowOn(m);
    return true;
  },

  /** B7: a finished convoy, heist, or disabled ship posts the next contract. Never a fail. */
  _offerSetPieceFollowOn(m) {
    // Authored 47-A work is a story contract, not a sandbox set piece — finishing the
    // Deep Reach blockade must not post the generic frigate-tow follow-on (PQ-032.02).
    if (m && (m.campaign47aBeat != null
      || String(m.storyTag || '').startsWith('campaign47a:'))) return false;
    const pieceId = m && m.params && m.params.authoredSetPieceId;
    const offer = setPieceFollowOnOffer(pieceId, m, this._epoch());
    if (!offer) return false;
    const boarded = this._onExternalBoardOffer(offer);
    if (!boarded) return false;
    this._spawnSetPieceFollowOnBody(m, pieceId);
    const text = offer.title;
    const voice = this.helpers && this.helpers.voice;
    const said = voice && typeof voice.say === 'function'
      ? voice.say({ channel: 'news', text, kind: 'info', ttl: 4, id: offer.id })
      : false;
    if (!said && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('toast', { text, kind: 'info', ttl: 4, source: SET_PIECE_FOLLOW_ON_SOURCE });
    }
    return true;
  },

  _spawnSetPieceFollowOnBody(m, pieceId) {
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (typeof spawn !== 'function') return null;
    const player = this.state && this.state.entities && this.state.entities.get
      ? this.state.entities.get(this.state.playerId)
      : null;
    const origin = player && player.pos ? { x: player.pos.x, z: player.pos.z } : { x: 0, z: 0 };
    const spec = setPieceFollowOnBody(pieceId, m, origin);
    if (!spec) return null;
    return trySpawn('set piece follow-on', () => spawn(spec));
  },

  _authoredRoleClear(m, role, ignoreId = null) {
    if (!role) return true;
    for (const id of m.targetEntityIds || []) {
      if (id === ignoreId) continue;
      const e = this.state.entities.get(id);
      if (e && e.alive !== false && physicalRoleOf(e) === role) return false;
    }
    return true;
  },

  _tryCompleteAuthored(m, index, on, role, entity = null) {
    if (!m || m.type !== AUTHORED_SET_PIECE_TYPE || m.status !== 'active') return false;
    const definition = authoredDefinitionOf(m);
    if (!definition) return false;
    if (entity && m.targetEntityIds && !m.targetEntityIds.includes(entity.id)) return false;
    // The rack is a finite cast settled from its own bodies (driveRackBowl); a contact only
    // opens its strike window.
    if (rackBowlOf(m)) return this._rackBowlContact(m, on, role);

    const reelClear = authoredMethodFor(definition, 'reel_clear', role);
    if (on === 'reel' && reelClear) {
      const hook = definition.methodHooks[reelClear];
      if (this._authoredRoleClear(m, hook && hook.clearRole)) {
        return this._completePhysical(m, index, reelClear);
      }
      return false;
    }

    const hostiles = authoredMethodFor(definition, 'hostiles_clear', role);
    if ((on === 'kill' || on === 'whip') && hostiles) {
      if (this._authoredRoleClear(m, role, entity && entity.id)) {
        return this._completePhysical(m, index, hostiles);
      }
      return false;
    }

    if (on === 'throw' || on === 'release_berth') {
      const berthMethod = authoredMethodFor(definition, 'throw_berth', role)
        || authoredMethodFor(definition, 'release_berth', role);
      if (berthMethod && entity) {
        const storyDock = this._usesStoryDestDock(m);
        const atBerth = storyDock
          ? this._entityAtStoryDestDock(entity, m)
          : this._entityNearDestBerth(entity, m);
        if (atBerth) return this._completePhysical(m, index, berthMethod);
        if (storyDock) return false;
      }
    }

    const method = authoredMethodFor(definition, on, role);
    if (!method) return false;
    if (on === 'latch_dock') {
      const latched = entity || this._playerLatchedTo(m, role);
      if (!latched || !(this._usesStoryDestDock(m)
        ? this._entityAtStoryDestDock(latched, m)
        : this._entityNearDestBerth(latched, m))) return false;
    }
    return this._completePhysical(m, index, method);
  },

  _noteCapitalBossPhysics(m, capital, on) {
    if (!isCapitalBossMission(m) || !capital) return false;
    m.params = m.params || {};
    m.params.physicsHits = (m.params.physicsHits || 0) + 1;
    m.params.lastPhysicsOn = on;
    m.params.gunHits = m.params.gunHits || 0;
    this._routeCapitalBossThrownMass(m, capital);
    return true;
  },

  _routeCapitalBossThrownMass(m, capital) {
    if (!capital || !capital.pos) return null;
    const roles = (capital.data && capital.data.capitalSubsystemRoles)
      || CAPITAL_BOSS.subsystemRoles
      || {};
    const order = [
      roles.thrusters || CAPITAL_SUBSYSTEM_ORDER[0],
      roles.turrets || CAPITAL_SUBSYSTEM_ORDER[1],
      roles.bays || CAPITAL_SUBSYSTEM_ORDER[2],
    ];
    const hits = Math.max(0, (m.params && m.params.physicsHits || 1) - 1);
    const subsystemId = order[hits % order.length];
    const packet = scalarHitToDamagePacket({
      damage: THROWN_MASS_SUBSYSTEM_DAMAGE,
      damageType: 'kinetic',
      pos: capitalSubsystemWorldPos(capital, subsystemId),
      subsystemShare: 1,
      source: { kind: 'thrown_mass', subsystemId },
    });
    packet.hit = { ...(packet.hit || {}), subsystemId, pos: packet.hit && packet.hit.pos };
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    this.bus.emit('combat:routeDamage', {
      attackerId: this.state.playerId,
      targetId: capital.id,
      packet,
      origin: { kind: 'thrown_mass', id: capital.id, subsystemId },
    });
    const hurt = Array.isArray(m.params.subsystemsHurtByMass) ? m.params.subsystemsHurtByMass : [];
    if (!hurt.includes(subsystemId)) hurt.push(subsystemId);
    m.params.subsystemsHurtByMass = hurt;
    return subsystemId;
  },

  _onCapitalBossGunHit(p) {
    if (!p || p.targetId == null) return;
    if (p.ownerId != null && p.ownerId !== this.state.playerId) return;
    const target = this.state.entities.get(p.targetId);
    if (!target || physicalRoleOf(target) !== PHYSICAL_ROLE.CAPITAL) return;
    for (const m of this.state.missions.active || []) {
      if (!isCapitalBossMission(m) || m.status !== 'active') continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.targetId)) continue;
      m.params = m.params || {};
      m.params.gunHits = (m.params.gunHits || 0) + 1;
    }
  },

  _onCapitalBossTumbled(p) {
    if (!p || p.victimId == null) return;
    const victim = this.state.entities.get(p.victimId);
    if (!victim || physicalRoleOf(victim) !== PHYSICAL_ROLE.CAPITAL) return;
    for (const m of this.state.missions.active || []) {
      if (!isCapitalBossMission(m) || m.status !== 'active') continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.victimId)) continue;
      m.params = m.params || {};
      m.params.tumbleCount = (m.params.tumbleCount || 0) + 1;
      const roles = victim.data && victim.data.capitalSubsystemRoles || CAPITAL_BOSS.subsystemRoles;
      m.params.tumbledSubsystems = Object.keys(roles || {});
    }
  },

  _completeCapitalBossFromKill(m, index) {
    if (!isCapitalBossMission(m) || m.status !== 'active') return false;
    m.params = m.params || {};
    const guns = m.params.gunHits || 0;
    const physics = m.params.physicsHits || 0;
    const method = physics > 0 && guns === 0
      ? 'throw_the_capital'
      : guns > 0 && physics === 0
        ? 'outgun_the_capital'
        : physics > 0 ? 'throw_the_capital' : 'outgun_the_capital';
    if (guns > 0 && physics > 0) m.params.mixedKill = true;
    return this._completePhysical(m, index, method);
  },

  // fh2-content-first-hour-hitch-iron-then-rope: the `rope_deliver` objective op. The board
  // injection copies only the starter ids onto the offer, so the op derives its stage from the
  // landed chain row (the starter_hitch tow) against the claim data — one definition, no second
  // copy on the mission. Complete when the stamped claim boulder (latched, in the reel/latch/
  // release receipts below) enters the hopper radius; the landed tow dock settle stays as the
  // fallback route home in _tryPhysicalDockComplete.
  _ropeDeliverStage(m) {
    return ropeDeliverStageFor(m);
  },

  // fh2-passage-boulder: the stamped claim copy only — never the pinned field rock
  // (authoredBoulderId, no missionTag) and never the 47-A sample (different mission).
  _ropeBoulderProven(m, stage, victim) {
    return !!(stage && victim && victim.data && victim.data.missionTag === m.id
      && victim.data.claimBodyId === stage.claimBodyId
      && physicalRoleOf(victim) === PHYSICAL_ROLE.SLAG_CORE);
  },

  // fh2-passage-boulder park: on a hard sector exit the stamped claim copy is
  // snapshotted into params (the slate/maw boundary-park seam) instead of being
  // retired to a claim-offset respawn. Global pose/vel/rot ride the existing
  // params bag — no new save key. Returns false for every non-rope mission.
  _parkRopeBoulder(m) {
    const stage = this._ropeDeliverStage(m);
    if (!stage) return false;
    const proven = (m.targetEntityIds || [])
      .map((id) => this.state.entities.get(id))
      .filter((e) => this._ropeBoulderProven(m, stage, e));
    // A corpse killed same-tick (removal receipt still queued) is never parked:
    // return false so the generic retire lane owns it and re-entry reissues fresh.
    const body = proven.find((e) => e.alive !== false && e.hull > 0);
    if (!body) return false;
    m.params = m.params || {};
    m.params.ropeBoulderPark = {
      pos: { x: body.pos.x, z: body.pos.z },
      vel: { x: body.vel?.x || 0, z: body.vel?.z || 0 },
      rot: body.rot || 0,
      hull: body.hull,
    };
    // Retire every proven body, not only the pose donor — a second stamped copy
    // left live would coexist with the parked respawn (generic retire / slate kill-all).
    for (const e of proven) {
      e.alive = false;
      this.helpers?.spawnBudget?.releaseEntity?.(e.id);
      if (m.params.latchedTargetId === e.id) {
        m.params.latchedTargetId = null;
        m.params.latchedRole = null;
      }
    }
    m.targetEntityIds = [];
    return true;
  },

  // Retire the lost boulder's objective id and stage exactly one replacement through
  // the ordinary spawn path (_spawnTargetsFor adopts live bodies first, then casts the
  // rope-deliver boulder at the claim offset). No credit: a lost boulder pays nothing.
  _reissueRopeBoulder(m, p) {
    m.targetEntityIds = (m.targetEntityIds || []).filter((id) => id !== p.id);
    if (m.params && m.params.latchedTargetId === p.id) {
      m.params.latchedTargetId = null;
      m.params.latchedRole = null;
    }
    if (this._skillTow && this._skillTow.targetId === p.id) this._skillTow = null;
    if (this.state.world && this.state.world.currentSectorId === m.destSectorId) {
      this._spawnTargetsFor(m);
    }
    const staged = m.targetEntityIds.length > 0;
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id, boulderReissued: staged });
    this._sayStoryLine?.(staged
      ? 'Lost the rock. There’s another heavy at the Inner claim.'
      : 'Lost the rock. Return to the Inner claim for another.', 6);
  },

  // Provenance for rope receipts: a latch payload naming any hand but the player's is foreign
  // (flail payloads name none and pass). Reel receipts are stricter — see _onPhysicalTetherReel.
  _ropeLatchFromPlayer(p) {
    const ids = [p && p.sourceId, p && p.ownerId, p && p.actorId, p && p.controllerId]
      .filter((value) => value != null);
    return ids.every((id) => id === this.state.playerId);
  },

  _ropeBodyInHopper(m, stage, entity) {
    if (!entity || !entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return false;
    if (this.state.world && this.state.world.currentSectorId !== stage.sectorId) return false;
    if (m && m.destSectorId && stage.sectorId !== m.destSectorId) return false;
    const hopper = sectorLocalToGlobalForSector(stage.hopperLocal, stage.sectorId);
    return Math.hypot(entity.pos.x - hopper.x, entity.pos.z - hopper.z) <= stage.hopperRadiusWu;
  },

  _ropeDeliveryDetails(entity, via) {
    const tow = this._skillTow;
    return {
      targetId: entity.id,
      speed: Math.hypot(Number(entity.vel?.x) || 0, Number(entity.vel?.z) || 0),
      cleanTow: !!tow && tow.targetId === entity.id && !tow.contacted,
      via,
    };
  },

  _onRopeTowImpact(p) {
    const tow = this._skillTow;
    if (!tow || !p) return;
    if (p.aId === tow.targetId || p.bId === tow.targetId
        || p.aId === this.state.playerId || p.bId === this.state.playerId) tow.contacted = true;
  },

  _tryRopeDeliver(m, index, entity, via) {
    const stage = this._ropeDeliverStage(m);
    if (!stage || !entity || entity.alive === false) return false;
    if (!entity.data || entity.data.claimBodyId !== stage.claimBodyId) return false;
    if (!this._ropeBodyInHopper(m, stage, entity)) return false;
    if (!this._completePhysical(m, index, 'rope_delivered')) return false;
    this.bus.emit('objective:rope_delivered', {
      missionId: m.id,
      claimBodyId: stage.claimBodyId,
      ...this._ropeDeliveryDetails(entity, via || 'hopper'),
      at: this.state.simTime || 0,
    });
    return true;
  },

  _tryPhysicalDockComplete(m, index) {
    if (m.type === AUTHORED_SET_PIECE_TYPE) {
      const definition = authoredDefinitionOf(m);
      const role = definition && definition.primaryRole;
      if (!role) return false;
      return this._tryCompleteAuthored(m, index, 'latch_dock', role, this._playerLatchedTo(m, role));
    }
    if (m.type === 'tow_recovery') {
      const ropeStage = this._ropeDeliverStage(m);
      if (ropeStage) {
        const latched = this._playerLatchedTo(m, PHYSICAL_ROLE.SLAG_CORE);
        if (!latched) return false;
        if (this._tryRopeDeliver(m, index, latched, 'hopper')) return true;
        // Landed fallback: the tow settles at the Helios berth latched, as every tow_recovery
        // does — the hopper check rides the reel/latch/release receipts for the field route.
        if (this._entityNearDestBerth(latched, m)) {
          if (!this._completePhysical(m, index, 'rope_delivered')) return false;
          this.bus.emit('objective:rope_delivered', {
            missionId: m.id,
            claimBodyId: ropeStage.claimBodyId,
            ...this._ropeDeliveryDetails(latched, 'dock'),
            at: this.state.simTime || 0,
          });
          return true;
        }
        return false;
      }
      if (m.params && m.params.requiredModule === 'mod_winch_hd') {
        if (!shipCarriesModule(activeOwnedShip(this.state), 'mod_winch_hd')) return false;
        const winched = this._playerLatchedTo(m, PHYSICAL_ROLE.SLAG_CORE);
        if (winched && this._entityNearDestBerth(winched, m)) {
          return this._completePhysical(m, index, 'tow_in');
        }
        return false;
      }
      const core = this._playerLatchedTo(m, PHYSICAL_ROLE.SLAG_CORE);
      const storyDock = this._usesStoryDestDock(m);
      if (core) {
        if (storyDock ? this._entityAtStoryDestDock(core, m) : this._entityNearDestBerth(core, m)) {
          return this._completePhysical(m, index, 'tow_in');
        }
        if (storyDock) return false;
      }
      const loose = this._physicalTargetOf(m, PHYSICAL_ROLE.SLAG_CORE);
      // A cut outside the yard can still coast home. A never-handled drifting
      // beacon in the berth (or a stale tether mirror) is not such a delivery.
      if (m.source === 'firstBoard' && isFirstBoardBuoy(m)
        && (!loose || !isOriginalStarterBuoyTow(this.state, loose)
          || m.params.claimBuoyReleased !== loose.data.worldRecordId)) return false;
      if (loose && (storyDock
        ? this._entityAtStoryDestDock(loose, m)
        : this._entityNearDestBerth(loose, m))) {
        return this._completePhysical(m, index, 'sling_in');
      }
      return false;
    }
    if (m.type === 'rescue_under_fire') {
      const pod = this._playerLatchedTo(m, PHYSICAL_ROLE.POD);
      const storyDock = this._usesStoryDestDock(m);
      if (pod && (storyDock ? this._entityAtStoryDestDock(pod, m) : this._entityNearDestBerth(pod, m))) {
        return this._completePhysical(m, index, 'stage_tow');
      }
      return false;
    }
    return false;
  },

  _onPhysicalTetherLatched(p) {
    if (!p || p.targetId == null) return;
    const target = this.state.entities.get(p.targetId);
    const sampleMission = (this.state.missions.active || []).find((m) => m.status === 'active'
      && m.storyTag === CONTRACT_47A_B0_TAG && target?.data?.contract47aSample === true
      && target.data.missionTag === m.id && p.sourceId === this.state.playerId);
    if (sampleMission) {
      (this._sample47aLatchPending ||= new Set()).add(target.id);
      const firstWeigh = sampleMission.params.sampleRecoveredAt == null && sampleWeighSlip(target, sampleMission.params.massAcceptT);
      sampleMission.params.sampleRecovered = true;
      sampleMission.params.sampleRecoveredAt = this.state.simTime || 0;
      sampleMission.objectiveProgress = 1;
      this._storyTrigger('mine', p);
      this._refreshTrackedMissionNav(sampleMission);
      this.bus.emit('mission:updated', { missionId: sampleMission.id, objectiveProgress: 1 });
      if (firstWeigh) this.bus.emit('comms:popup', {
        id: 'b0_tare', sender: 'KESSLER', category: 'story', ttl: 8, persist: true,
        text: `47-A reads ${firstWeigh.scale} t? Already corrected it to ${firstWeigh.ticket}. Tow it to Helios.`,
      });
      else this._sayStoryLine('47-A on the Line. Tow it to Helios.', 5);
    }
    const role = physicalRoleOf(target);
    if (!role) return;
    for (const m of this.state.missions.active || []) {
      if (!m || m.status !== 'active' || !PHYSICAL_TYPE_SET.has(m.type)) continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.targetId)) continue;
      m.params = m.params || {};
      if (isSlateCore(m) && m.params.slateCore?.entityId === target.id
          && (p.sourceId === this.state.playerId || p.ownerId === this.state.playerId || p.actorId === this.state.playerId || p.controllerId === this.state.playerId)) {
        m.params.slateCore.handled = true;
        this._sayStoryLine('Slate: Miss the drum. East beacon, dead slow.', 8);
      }
      if (hasMawReceiving(m) && m.params.mawStuns === 3
          && m.params.mawBodies?.[0]?.entityId === target.id
          && (p.sourceId === this.state.playerId || p.ownerId === this.state.playerId || p.actorId === this.state.playerId || p.controllerId === this.state.playerId)) {
        m.params.mawHandledAfterStun = true;
        this._sayStoryLine('Ceres traffic: West beacon, dead slow. Stay clear when you cut loose.', 8);
      }
      // A foreign latch never stamps a rope leg: _playerLatchedTo falls back to this stamp when
      // the player tether is null, so stamping it would let a foreign latch deliver via dock.
      const ropeForeignLatch = (m.params.towHome || m.params.rescueFrameId || this._ropeDeliverStage(m))
        && !this._ropeLatchFromPlayer(p);
      if (m.source === 'firstBoard' && isFirstBoardBuoy(m)) {
        delete m.params.claimBuoyReleased;
        if (!ropeForeignLatch) rememberClaimBuoyGrip(this.state, target);
      }
      if (!ropeForeignLatch && m.params.towRetry) {
        this._resumeTow(m);
        m.params.towRetry.returnAt = null;
      }
      if (!ropeForeignLatch) {
        m.params.latchedRole = role;
        m.params.latchedTargetId = p.targetId;
      }
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id, latchedRole: role });
      if (m.type === AUTHORED_SET_PIECE_TYPE) {
        const index = this.state.missions.active.indexOf(m);
        if (index >= 0) this._tryCompleteAuthored(m, index, 'latch', role, target);
      }
      if (this._ropeDeliverStage(m) && this._ropeLatchFromPlayer(p)) {
        this._skillTow = { targetId: target.id, contacted: false };
        const index = this.state.missions.active.indexOf(m);
        if (index >= 0) this._tryRopeDeliver(m, index, target, 'latched');
      }
    }
  },

  // Keep the outer row active: the saved objective, its physical target and the
  // existing Track/Abandon routes all use that identity. Only the attempt rests.
  _offerTowRetry(m, body, reason) {
    const p = m.params;
    if (!p?.towHome || p.towRetry?.phase === 'retryable' || m.status !== 'active'
      || m.objectiveProgress >= m.objectiveTarget || !body?.alive || body.data?.missionTag !== m.id) return false;
    const now = this.state.simTime;
    const misses = (p.towRetry?.misses || 0) + 1;
    if (misses === 2) m.reward_cr = Math.floor(m.reward_cr * 0.9);
    p.towRetry = { phase: 'retryable', misses, returnAt: now + 120,
      remaining: Number.isFinite(m.deadline_s) ? Math.max(1, m.deadline_s - now) : null };
    m.deadline_s = null;
    p.latchedTargetId = p.latchedRole = null;
    m.objectiveProgress = 0;
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id, reason });
    this.bus.emit('comms:popup', {
      id: 'tow_retry', sender: 'YARD', category: 'story', ttl: 8, persist: true,
      text: `${reason} · Hook it here for 120 s, then back at pickup. Jobs → Try again · ${m.reward_cr} cr${misses > 1 ? ' (−10%)' : ''}.`,
    });
    return true;
  },

  _resumeTow(m) {
    const retry = m.params?.towRetry;
    if (retry?.phase !== 'retryable') return;
    retry.phase = 'running';
    if (retry.remaining != null) m.deadline_s = this.state.simTime + retry.remaining;
  },

  _returnDroppedTow(m) {
    const retry = m.params.towRetry;
    if (retry.returnAt == null || this.state.simTime < retry.returnAt) return;
    const core = this.state.entities.get(m.targetEntityIds[0]);
    if (!core?.alive || core.data?.missionTag !== m.id || physicalRoleOf(core) !== PHYSICAL_ROLE.SLAG_CORE) return;
    retry.returnAt = null;
    // An older save's pickup may sit inside the delivery yard, where docking alone pays.
    const { x, z } = outsideBerth(m.params.towHome, starterBuoySpec(m, sectorLocalToGlobalForSector) ? null : this._missionBerthPos(m), 0);
    Object.assign(core.pos, { x, z });
    if (core.prevPos) Object.assign(core.prevPos, { x, z });
    Object.assign(core.vel, { x: 0, z: 0 });
    this._refreshTrackedMissionNav(m);
    this.bus.emit('mission:updated', { missionId: m.id, targetEntityId: core.id });
    this.bus.emit('comms:popup', { id: 'tow_retry', sender: 'YARD', category: 'story', ttl: 5,
      text: 'Yard crew brought your tow back to pickup. Your ticket is still good.' });
  },

  _onPhysicalTetherDetached(p) {
    if (!p || p.targetId == null) return;
    const ownerId = p.ownerId != null ? p.ownerId : p.actorId;
    if (ownerId != null && ownerId !== this.state.playerId && p.controllerId !== this.state.playerId) return;
    this._sample47aLatchPending?.delete(p.targetId);
    const sample = this.state.entities.get(p.targetId);
    const mission = (this.state.missions.active || []).find((m) => m.status === 'active'
      && m.storyTag === CONTRACT_47A_B0_TAG && sample?.data?.contract47aSample === true
      && sample.data.missionTag === m.id);
    if (mission && !(Number(this.state.player?.cargo?.items?.[CONTRACT_47A_SAMPLE_ID]) > 0)) {
      mission.params.sampleRecovered = false;
      mission.objectiveProgress = 0;
      this._refreshTrackedMissionNav(mission);
      this.bus.emit('mission:updated', { missionId: mission.id, objectiveProgress: 0 });
    }
    for (const m of this.state.missions.active || []) {
      if (!m || m.status !== 'active' || !m.params || m.params.latchedTargetId !== p.targetId) continue;
      m.params.latchedTargetId = null;
      m.params.latchedRole = null;
      if (m.params.towHome && !ROPE_BOULDER_TRANSIENT_REMOVAL_REASONS.has(p.reason)
        && !['tether_cut', 'cut', 'release', 'throw', 'dock', 'docked', 'handoff'].includes(p.reason)) {
        this._offerTowRetry(m, sample, 'Line lost');
      }
      // fh2-passage-boulder: an early release (or a parted line) keeps the same boulder
      // and the same objective id — the pilot chases the dropped heavy. Refresh the
      // tracked destination from its current position instead of leaving the marker
      // where the latch happened.
      if (this._ropeDeliverStage(m)) {
        if (this._skillTow && this._skillTow.targetId === p.targetId) this._skillTow = null;
      } else if (!m.params.rescueFrameId && !(m.source === 'firstBoard' && isFirstBoardBuoy(m))) {
        continue;
      }
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id, targetEntityId: p.targetId });
    }
  },

  _onPhysicalReleaseRated(p) {
    if (!p) return;
    const targetId = p.targetId != null ? p.targetId : p.sourceId;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active') continue;
      if (m.type === AUTHORED_SET_PIECE_TYPE) {
        const target = this.state.entities.get(targetId);
        if (this._tryCompleteAuthored(m, i, 'release_berth', physicalRoleOf(target), target)) continue;
      }
      if (this._ropeDeliverStage(m)) {
        const body = this.state.entities.get(targetId);
        if (body && m.targetEntityIds && m.targetEntityIds.includes(targetId)) {
          const clean = !p.classification || CLEAN_PHYSICAL_RELEASE.has(p.classification);
          const fromPlayer = !(p.sourceId != null && p.sourceId !== this.state.playerId);
          if (clean && fromPlayer) this._tryRopeDeliver(m, i, body, 'release');
          continue; // a rope leg never settles through the generic tow release below
        }
      }
      if (m.type !== 'tow_recovery') continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(targetId)) continue;
      const core = this.state.entities.get(targetId);
      if (!core || physicalRoleOf(core) !== PHYSICAL_ROLE.SLAG_CORE) continue;
      if (m.source === 'firstBoard' && isFirstBoardBuoy(m)) {
        if (!playerReleasedClaimBuoy(this.state, core, p)) continue;
        m.params.claimBuoyReleased = core.data.worldRecordId;
        if (this._entityNearDestBerth(core, m)) this._completePhysical(m, i, 'sling_in');
        continue;
      }
      const clean = !p.classification || CLEAN_PHYSICAL_RELEASE.has(p.classification);
      const storyDock = this._usesStoryDestDock(m);
      const atBerth = storyDock
        ? this._entityAtStoryDestDock(core, m)
        : this._entityNearDestBerth(core, m);
      if (clean && atBerth) {
        this._completePhysical(m, i, 'sling_in');
      }
    }
  },

  _onPhysicalThrow(p) {
    if (!p || p.payloadId == null) return;
    const now = Number(this.state.simTime) || 0;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active') continue;
      // The rack counts any mass the pilot releases, not only the iron it staged: after a sector
      // round trip the lane's own rocks are gone, and a swung field rock is the same verb.
      if (rackBowlOf(m)) rackBowlBallThrown(rackBowlTally(m), now);
      if (m.type === AUTHORED_SET_PIECE_TYPE) {
        const payload = this.state.entities.get(p.payloadId);
        const aim = p.aimTargetId != null ? this.state.entities.get(p.aimTargetId) : null;
        const payloadRole = physicalRoleOf(payload);
        const aimRole = physicalRoleOf(aim);
        if (this._tryCompleteAuthored(m, i, 'throw', payloadRole, payload)) continue;
        if (aim && this._tryCompleteAuthored(m, i, 'throw', aimRole, aim)) continue;
      }
      if (isCapitalBossMission(m)) {
        const payload = this.state.entities.get(p.payloadId);
        const aim = p.aimTargetId != null ? this.state.entities.get(p.aimTargetId) : null;
        const capital = this._physicalTargetOf(m, PHYSICAL_ROLE.CAPITAL);
        const hit = capital && (
          p.aimTargetId === capital.id
          || p.payloadId === capital.id
          || physicalRoleOf(aim) === PHYSICAL_ROLE.CAPITAL
          || physicalRoleOf(payload) === PHYSICAL_ROLE.CAPITAL
        );
        if (hit && capital) this._noteCapitalBossPhysics(m, capital, 'throw');
        continue;
      }
      if (m.type === 'tow_recovery') {
        if (!m.targetEntityIds || !m.targetEntityIds.includes(p.payloadId)) continue;
        // The rated release above names the exact occupant. An unqualified
        // throw receipt cannot settle a second, unrelated recovery.
        if (m.source === 'firstBoard' && isFirstBoardBuoy(m)) continue;
        const core = this.state.entities.get(p.payloadId);
        if (!core || physicalRoleOf(core) !== PHYSICAL_ROLE.SLAG_CORE) continue;
        const storyDock = this._usesStoryDestDock(m);
        if (storyDock) {
          if (this._entityAtStoryDestDock(core, m)) this._completePhysical(m, i, 'sling_in');
          continue;
        }
        if (this._entityNearDestBerth(core, m)) {
          this._completePhysical(m, i, 'sling_in');
        }
        continue;
      }
    }
  },

  _onPhysicalWhipImpact(p) {
    if (!p || p.victimId == null) return;
    const rating = p.rating;
    if (rating && rating !== 'solid' && rating !== 'crushing') return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active') continue;
      if (m.type === AUTHORED_SET_PIECE_TYPE) {
        const victim = this.state.entities.get(p.victimId);
        if (m.storyOperation === 'ashfall_blockade') {
          const hulk = this.state.entities.get(p.targetId);
          // The native receipt names the moving mass as target, not victim. Both
          // bodies must belong to this contract; callback ballast is not its hulk.
          // Damage subscribers can already have killed the wedge this same emit.
          const playerImpact = ['actorId', 'ownerId', 'controllerId', 'sourceId']
            .every(key => p[key] == null || p[key] === this.state.playerId);
          if ((rating === 'solid' || rating === 'crushing') && playerImpact
            && hulk && victim && hulk.id !== victim.id
            && m.targetEntityIds?.includes(hulk.id) && m.targetEntityIds.includes(victim.id)
            && hulk.data?.missionTag === m.id && victim.data?.missionTag === m.id
            && physicalRoleOf(hulk) === 'jam_hulk' && physicalRoleOf(victim) === 'approach_wedge') {
            this._tryCompleteAuthored(m, i, 'whip', 'jam_hulk', hulk);
          }
          continue;
        }
        if (this._tryCompleteAuthored(m, i, 'whip', physicalRoleOf(victim), victim)) continue;
      }
      if (isCapitalBossMission(m)) {
        const victim = this.state.entities.get(p.victimId);
        if (victim && physicalRoleOf(victim) === PHYSICAL_ROLE.CAPITAL) {
          this._noteCapitalBossPhysics(m, victim, 'whip');
        }
        continue;
      }
      // W-BOOKS-3-4: Feed the Maw — hot slag through the whip is the stun. Solid and
      // crushing hits on the maw's own body count toward the stun gate that keeps the
      // tow honest; the maw itself is the contract's slag-core body.
      if (m.params && Number(m.params.mawStunsNeeded) > 0) {
        if (!m.targetEntityIds || !m.targetEntityIds.includes(p.victimId)) continue;
        if (isMawWorksite(m)) {
          if (!acceptMawImpact(this, m, p)) continue;
        } else {
          // Old accepted jobs keep their real core and earned progress, but a targetless
          // synthetic event is not a hit. Their original route has no proven slag provenance.
          const mass = this.state.entities.get(p.targetId);
          const victim = this.state.entities.get(p.victimId);
          if (!mass || mass.alive === false || mass.id === p.victimId
            || !victim || victim.alive === false || physicalRoleOf(victim) !== PHYSICAL_ROLE.SLAG_CORE
            || (p.rating !== 'solid' && p.rating !== 'crushing')) continue;
          m.params.mawStuns = Math.min(m.params.mawStunsNeeded, (m.params.mawStuns | 0) + 1);
        }
        delete m._extrasAnnounced;
        this._sayStoryLine(m.params.mawStuns >= m.params.mawStunsNeeded
          ? (hasMawReceiving(m) ? 'Three hits. Rope the Maw. Pull west, slow and steady.' : 'The maw is stunned. Latch its body and tow it to Ceres yard, or sling it into the berth.')
          : `Maw hit ${m.params.mawStuns}/${m.params.mawStunsNeeded}.${isMawWorksite(m) ? ' Use another marked hot-slag pod.' : ''}`, 6);
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id });
        continue;
      }
      if (m.type !== 'demolition') continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.victimId)) continue;
      const tower = this.state.entities.get(p.victimId);
      if (!tower || physicalRoleOf(tower) !== PHYSICAL_ROLE.TOWER) continue;
      if (!m.params?.workingBattlefield) this._completePhysical(m, i, 'wrecking_ball');
    }
  },

  _onPhysicalTetherReel(p) {
    if (!p || p.targetId == null) return;
    if (p.actorId != null && p.actorId !== this.state.playerId) return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active') continue;
      if (m.type === AUTHORED_SET_PIECE_TYPE) {
        const target = this.state.entities.get(p.targetId);
        if (this._tryCompleteAuthored(m, i, 'reel', physicalRoleOf(target), target)) continue;
      }
      if (this._ropeDeliverStage(m)) {
        const body = this.state.entities.get(p.targetId);
        // Reel receipts must name the player: an actorless reel never delivers the boulder.
        if (body && p.actorId === this.state.playerId && this._tryRopeDeliver(m, i, body, 'reel')) continue;
      }
      if (m.type !== 'rescue_under_fire') continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.targetId)) continue;
      const pod = this.state.entities.get(p.targetId);
      if (!pod || physicalRoleOf(pod) !== PHYSICAL_ROLE.POD) continue;
      if (m.params?.rescueFrameId && !reeledYardPod(this.state, pod, p)) continue;
      if (!this._rescueEscortsClear(m)) continue;
      this._completePhysical(m, i, 'corridor_pull');
    }
  },

  _rescueEscortsClear(m) {
    for (const id of m.targetEntityIds || []) {
      const e = this.state.entities.get(id);
      if (e && e.alive !== false && physicalRoleOf(e) === PHYSICAL_ROLE.ESCORT) return false;
    }
    return true;
  },

  _recordB2RescueActorOutcome(m, entity, outcome) {
    if (!isCampaign47aB2Rescue(m) || !entity || !entity.data) return false;
    const role = physicalRoleOf(entity);
    if (role !== PHYSICAL_ROLE.POD && role !== PHYSICAL_ROLE.ESCORT) return false;
    const actor = b2RescueActorForRole(m, role);
    const index = b2RescueActorIndexFromEntity(m, entity, actor, role);
    if (index < 0) return false;
    const actorId = b2RescueActorIdentity(m, actor, index);
    const outcomes = ensureB2RescueActorOutcomes(m);
    if (!actorId || outcomes[actorId]) return false;
    outcomes[actorId] = outcome;
    return true;
  },

  _onPhysicalKill(p) {
    if (!p || p.id == null) return;
    const byPlayer = p.killerId === this.state.playerId;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active' || !PHYSICAL_TYPE_SET.has(m.type)) continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.id)) continue;
      const victim = this.state.entities.get(p.id);
      const role = physicalRoleOf(victim) || p.physicalRole || null;
      if (reckoningKilled(m, victim)) continue;
      if (m.params?.workingBattlefield) { workingBattlefieldKilled(this, m, p, victim); continue; }
      if (m.type === AUTHORED_SET_PIECE_TYPE) {
        this._tryCompleteAuthored(m, i, 'kill', role, victim);
        continue;
      }
      if (isCapitalBossMission(m) && role === PHYSICAL_ROLE.CAPITAL) {
        this._completeCapitalBossFromKill(m, i);
        continue;
      }
      if (m.type === 'demolition' && role === PHYSICAL_ROLE.TOWER) {
        // The knock-down objective going down under the PLAYER's guns is the job done; under
        // anyone else's it is gone before the player could do it — FB-068 voids fairly with
        // cause. (Role-gated: guarded-course pickets are mission targets too, and dropping a
        // picket must not settle the tower's row.)
        if (byPlayer) this._completePhysical(m, i, 'cut_down');
        else this._settleExternalTargetLoss(m, i, p);
        continue;
      }
      // fh2-passage-boulder: a killed claim boulder never voids the opening ticket on
      // this lane — the destroyed lane below proves the loss and reissues one boulder.
      if (m.type === 'tow_recovery' && role === PHYSICAL_ROLE.SLAG_CORE) {
        const ropeStage = this._ropeDeliverStage(m);
        if (ropeStage && this._ropeBoulderProven(m, ropeStage, victim)) continue;
      }
      if (m.type === 'tow_recovery' && role === PHYSICAL_ROLE.SLAG_CORE && !byPlayer) {
        // FB-068: a third party blew the objective core apart — same honest void as a patrol
        // mark lost to another hunter. A player-caused core death keeps the 'core_lost' word;
        // it arrives on the destroyed lane where legacy callers already settled it.
        this._settleExternalTargetLoss(m, i, p);
        continue;
      }
      if (m.type === 'rescue_under_fire' && role === PHYSICAL_ROLE.POD) {
        // FB-068: record who brought this pod down. Counting stays in the destroyed lane, which
        // reads this ledger when the last pod falls to pick 'pods_lost' vs 'failed_external'.
        m.params = m.params || {};
        const causes = m.params.podLossCauses || (m.params.podLossCauses = {});
        if (!causes[p.id]) {
          const causal = compactKillCausality(p, this.state.playerId);
          causes[p.id] = {
            byPlayer,
            cause: causal.cause,
            killerId: p.killerId != null ? p.killerId : null,
          };
        }
        if (isCampaign47aB2Rescue(m) && this._recordB2RescueActorOutcome(m, victim, 'lost')) {
          m.params.podsLost = Math.max(0, Math.floor(Number(m.params.podsLost) || 0)) + 1;
        }
        continue;
      }
      if (m.type === 'rescue_under_fire' && role === PHYSICAL_ROLE.ESCORT) {
        m.params = m.params || {};
        const firstB2Clear = isCampaign47aB2Rescue(m)
          ? this._recordB2RescueActorOutcome(m, victim, 'cleared') : true;
        if (firstB2Clear) {
          m.params.escortsDown = Math.max(0, Math.floor(Number(m.params.escortsDown) || 0)) + 1;
          if (m.params.rescueFrameId) this._retireRescueSlot(m, victim);
        }
        m.targetEntityIds = m.targetEntityIds.filter((id) => id !== p.id);
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id, escortsDown: m.params.escortsDown });
      }
    }
  },

  /**
   * INF-066 durable loss-site stamp for the physical failures: the destroy payload's last pos is
   * the only pointer to the wreck (the entity row is already gone), and the successor's recovery
   * pocket routes from it. params.* — not _escortee* — so the stamp survives serialization.
   */
  _stampPhysicalLossSite(m, p) {
    const site = escortLossSite(p && p.pos, this.state.world && this.state.world.currentSectorId);
    if (!site) return;
    m.params = m.params || {};
    m.params.lostSectorId = site.sectorId;
    m.params.lostWreckPos = site.wreckPos;
  },

  _onPhysicalEntityDestroyed(p) {
    if (!p || p.id == null) return;
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (!m || m.status !== 'active' || !PHYSICAL_TYPE_SET.has(m.type)) continue;
      if (!m.targetEntityIds || !m.targetEntityIds.includes(p.id)) continue;
      // The destroy payload carries the victim row itself. If that id was already recycled,
      // the map row is a different occupant — the loss belongs to the corpse, not the heir.
      const mapped = this.state.entities && this.state.entities.get(p.id);
      const victim = (p.entity && mapped !== p.entity) ? p.entity : (mapped || p.entity || null);
      const role = physicalRoleOf(victim);
      if (loseMawBody(this, m, { ...p, entity: victim })) {
        this._sayStoryLine('Ceres traffic: worksite lost. The job is void; return to the board for a fresh detail.', 7);
        this._failMission(m, i, role === PHYSICAL_ROLE.SLAG_CORE ? 'core_lost' : 'maw_slag_lost');
        continue;
      }
      if (m.params?.workingBattlefield) continue; // Retirement is not demolition.
      if (m.type === 'tow_recovery' && role === PHYSICAL_ROLE.SLAG_CORE) {
        const ropeStage = this._ropeDeliverStage(m);
        if (ropeStage && this._ropeBoulderProven(m, ropeStage, victim)) {
          const transient = ROPE_BOULDER_TRANSIENT_REMOVAL_REASONS.has(p.reason);
          // A delayed destroy for a recycled id must not retire its replacement.
          const gone = victim.alive === false && mapped !== victim;
          if (!transient && gone && !this._ropeBoulderProven(m, ropeStage, mapped)) {
            this._reissueRopeBoulder(m, p);
          }
          continue; // the opening rope leg never fails on a lost boulder receipt
        }
      }
      if ((m.type === 'tow_recovery' || (m.type === AUTHORED_SET_PIECE_TYPE && role === PHYSICAL_ROLE.SLAG_CORE))
        && role === PHYSICAL_ROLE.SLAG_CORE) {
        // A kill-event settlement (player 'core_lost' is impossible here — kills arrive on the
        // killed lane first — but an external kill already settled failed_external and changed
        // status) leaves nothing to do; a core destroyed with no kill record keeps the legacy word.
        this._stampPhysicalLossSite(m, p);
        this._failMission(m, i, 'core_lost');
        continue;
      }
      if (m.type === 'demolition' && role === PHYSICAL_ROLE.TOWER) {
        // Backstop only: real kills settled on the killed lane (player → cut_down, external →
        // failed_external). Reaching here means the tower vanished without a kill attribution —
        // swept by something other than the player's work — which voids the contract fairly.
        this._stampPhysicalLossSite(m, p);
        this._settleExternalTargetLoss(m, i, p);
        continue;
      }
      if ((m.type === 'rescue_under_fire' || m.type === AUTHORED_SET_PIECE_TYPE) && role === PHYSICAL_ROLE.POD) {
        m.params = m.params || {};
        const firstB2Loss = isCampaign47aB2Rescue(m)
          ? this._recordB2RescueActorOutcome(m, victim, 'lost') : true;
        if (firstB2Loss) {
          m.params.podsLost = Math.max(0, Math.floor(Number(m.params.podsLost) || 0)) + 1;
          if (m.params.rescueFrameId) this._retireRescueSlot(m, victim);
        }
        m.targetEntityIds = m.targetEntityIds.filter((id) => id !== p.id);
        this._stampPhysicalLossSite(m, p);
        const remaining = m.type === AUTHORED_SET_PIECE_TYPE
          ? (this._countAuthoredRoles(m).life_pod || 0)
          : this._countPhysicalRoles(m).pods;
        if (remaining <= 0) {
          // FB-068: an all-external pod loss voids fairly with the cause named. Any pod the
          // player put down keeps the authored 'pods_lost' penalty — mixed blame is player fault.
          const causes = m.params.podLossCauses || {};
          const anyByPlayer = Object.keys(causes).some((id) => causes[id] && causes[id].byPlayer);
          const last = causes[p.id] || null;
          if (m.type !== AUTHORED_SET_PIECE_TYPE && !anyByPlayer && last && !last.byPlayer) {
            this._settleExternalTargetLoss(m, i, {
              ...p,
              killerId: last.killerId,
              cause: last.cause,
              presentation: null,
            });
          } else {
            this._failMission(m, i, 'pods_lost');
          }
        }
        continue;
      }
      if (isCampaign47aB2Rescue(m) && role === PHYSICAL_ROLE.ESCORT) {
        m.params = m.params || {};
        if (this._recordB2RescueActorOutcome(m, victim, 'cleared')) {
          m.params.escortsDown = Math.max(0, Math.floor(Number(m.params.escortsDown) || 0)) + 1;
        }
        m.targetEntityIds = m.targetEntityIds.filter((id) => id !== p.id);
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id, escortsDown: m.params.escortsDown });
      }
    }
  },
};
