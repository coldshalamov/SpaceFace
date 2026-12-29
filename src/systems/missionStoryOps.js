import { applyCounterplayPhysical } from '../ai/counterplay/adapterPatch.js';
import { releaseGlassRaider } from '../missions/starterWorkday.js';
import { releaseBlindPass } from '../missions/starterWaspRoute.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { entityListPosition, queryLane } from '../core/entityQuery.js';
import { isSlateCore, snapshotSlateCore, restoreSlateCore, retireSlateCore, parkSlateCore, materializeSlateAftermath, validSlateAftermath } from '../missions/slateCoreWorksite.js';
import { isWeighingOperation, weighingEvidence, WEIGHING_OPENING } from '../missions/weighingWorksite.js';
import { isMawWorksite, snapshotMawWorksite, restoreMawWorksite, parkMawWorksite, hasMawReceiving, retireMawWorksite, materializeMawAftermath, validMawAftermath } from '../missions/mawWorksite.js';
import { authoredCinderRoute, retainCinderRetry } from '../missions/cinderRoute.js';
import { isTenderRivalHull, isTenderRivalRecord, releaseTenderRivalHull } from '../missions/tenderHaul.js';
import { isSpineBreakOperation } from '../missions/spineBreakWorksite.js';
import { snapshotFurnaceWorksite, retireFurnaceWorksite, syncFurnaceWorksite, snapshotFurnaceAftermath, restoreFurnaceAftermath, normalizeFurnaceAftermath, materializeFurnaceAftermath } from '../missions/furnaceWorksiteRuntime.js';
import { authoredFurnaceWorksite } from '../missions/furnaceWorksite.js';
import { kesslerPlateRead, kesslerTrueRead } from '../characters/kesslerRules.js';
import { furnaceCableSliver, furnaceSettlementFromMission } from '../story/campaign47a/campaignReceipts.js';
import { ALLOY_SEAL } from '../story/campaign47a/embodiedMissions.js';
// Row 413 extraction — methods moved verbatim out of missions.js;
// spread back onto the missions object, so `this` still binds to the system at call time.
import { CIVILIAN_MANIFEST_PAYLOAD_TYPE } from './lootShards.js';
import { trackedOpeningTicket } from '../onboarding/rescueOpening.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { proxyOuterRadiusWu, resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { makeEnemySpawnSpec } from './combat.js';
import { spawnPayloadEntity } from '../combat/industrialBeam.js';
import { entityIndexVersion, isLivingWorldActor } from '../world/livingWorldViews.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { EGRESS_DISTANCE_WU, EGRESS_FADE_S, fleeOrderActive } from '../ai/egressExit.js';
import { hash32 } from '../core/rng.js';
import { counted } from '../core/numberFormat.js';
import { addCargo } from './cargo.js';
import { normalizeBlackFlagJobs } from '../missions/blackFlagMissions.js';
import { normalizeJunoRivalCreditedIds, normalizeJunoRivalLedger } from '../missions/junoRivalLedger.js';
import { normalizeChampionBountyLedger } from '../missions/championBountyLedger.js';
import { normalizeLanternWardReward } from '../missions/lanternWardStory.js';
import { normalizeLanternWardConversation } from '../missions/lanternWardConversation.js';
import { normalizeStandingOrders } from './captainStandingOrders.js';
import { ADVENTURE_SPEED_CONTRACTS } from '../data/adventureSpeedContracts.js';
import { RED_KITE } from '../data/redKite.js';
import { shedNestScrap } from './nestVisit.js';
import { nestOutcomeReceipt } from '../data/nestVisit.js';
import { BEAT_HINT, BEAT_TRIGGER, BRANCH_CHAIN_COUNT, BRANCH_CHAIN_TYPE, BRANCH_FACTION, BRANCH_INTRO_BY_BRANCH, CONTRACT_47A_B0_TAG, CONTRACT_47A_B1_TAG, CONTRACT_47A_B2_TAG, CONTRACT_47A_B3_TAG, CONTRACT_47A_SAMPLE_ID, CONTRACT_CLAIM_CUT_PERIOD_S, CONTRACT_CLAIM_FLEE_RANGE_WU, CONTRACT_CLAIM_ORBIT_RAD_PER_S, CONTRACT_CLAIM_PLAYER_RANGE_WU, CONTRACT_CLAIM_SCAN_LABEL, CONTRACT_CLAIM_WORK_RANGE_WU, HOME_FACTION, MISSION_WRECK_COLLISION_MASK, SECTOR_BY_ID, STATION_INFO, STORY_SIGNAL_BY_KIND, TYPE_BY_ID, campaign47aOutcomeKey, campaign47aRouteKind, contractClaimSiteMission, isCapitalBossMission, isStoryBranchIntroOffer, missionHostileSpawnPos, mulberryLocal, normalizeMissionReceipts, normalizeSetPieceSettlements, salvagePoolUnits, setPieceCauseOf, setPieceEventFields, CONTRACT_47A_REWARD_CR } from './missionShared.js';
import { crucibleScreenIsLive } from '../missions/corridorOpeningReadModel.js';
import { QUIET_BERTH_TUNING, QUIET_BERTH_TYPE, SPLIT_MANIFEST_LOTS, SPLIT_MANIFEST_TUNING, SPLIT_MANIFEST_TYPE, YARD_CUES, splitManifestNetOffset, splitManifestWreckOffset, yardSinkPos } from '../data/yardContracts.js';
import { missionIdentityOf } from '../world/worldRecords.js';
import { passengerBeatLine } from '../data/barks.js';
import { MISSION_TUNING, STORY_BEATS, STORY_BRANCH_INTRO_TAG } from '../data/missions.js';
import { activeOwnedShip } from '../data/starterJobs.js';
import { STORY_PARTS, storyPartRows } from '../data/storyParts.js';
import { applyFirstHourDefaults, firstHourRowsFor } from '../data/firstHourProfileKeys.js';
import { journeyActForBeat, journeyActLabel, journeyActsThroughBeat, journeyActStoryClosed, journeyActRecord } from '../data/journeyActs.js';
import { counterweightRuntime, heistMissionRuntime } from '../missions/heistMissionRuntime.js';
import { snapshotWorkingBattlefield } from './workingBattlefieldRuntime.js';
import { snapshotReckoning } from '../missions/reckoningRuntime.js';
import { CAMPAIGN_BEATS } from '../story/campaign47a/campaignData.js';
import { buildMissionBoardContract, completeBeatStepsForLegacy, commsForBeat, getBeatStepStatus, getDeepReachOperation, getEmbodiedLocation, getPickSideStake, isBeatStepsComplete, recordBeatStep, recoveryCommsForBeat } from '../story/campaign47a/index.js';
import { CAMPAIGN_INTERLUDES, CAMPAIGN_INTERLUDE_ENCOUNTER_PREFIX, interludeByEncounterId, interludeEligible, interludeSeen } from '../story/campaign47a/interludes.js';
import { pushCampaignHistory, pushChoiceLog } from '../story/campaign47a/index.js';
import { CONTRACT_47A_B0_BODY, THREAD_B_FRAGMENT_ID, GRAFFITI } from '../data/narrative.js';
import { forEachJobInteractable, forEachLivingWorldActor } from '../world/livingWorldViews.js';
import { ensureCampaign47aState, failEncounter, initCampaignSidecar, syncObservedBeat } from '../story/campaign47a/index.js';
import { resetRacingGhostSession } from './racingGhosts.js';
import { steerIntentToward } from './missionShared.js';
import { STORY_INSTALLED_MISSION_SOURCE } from '../onboarding/openingQuiet.js';
import { playerWreckOffer, WRECK_REEL_WU } from '../data/wreckMissions.js';
import { occupantGenerationOf } from '../core/entity.js';
import { localizeText } from '../localization/sourceText.js';

const CONTRACT_47A_SKIM_MASS_T = 12.4;
const INTERLUDE_SCAN_S = 4;
const INTERLUDE_RETRY_S = 45;

// W-BOOKS-3-4 (§34.7 Books 3–4): VARIANCE ADJUSTMENT's Hawser seam reads honest — three
// strain spikes hold, the fourth lets go. The counter runs on the live tether:strain
// envelope while the delivered hull is under load: an excursion above SPIKE latches one
// spike; the line must drop back under RESET before the next one counts.
const VARIANCE_SEAM_SPIKE_RATIO = 0.5;
const VARIANCE_SEAM_RESET_RATIO = 0.15;
const VARIANCE_SEAM_FAIL_AT = 4;
// The doubled interdiction contract (Book 4's free choice) is a plain board tag —
// its consequence arrives six days later on the airlock wall.
export const CONTRACT_47A_B4_DOUBLED_TAG = 'campaign47a:b4:doubled';
export const CONTRACT_47A_DOUBLED_WALL_S = 6 * 600; // six sim-days

export const missionStoryOps = {
  // Combat has already settled the deductible. The wreck can return part of it once.
  _beginWreckRecovery(receipt, marker) {
    const { state } = this;
    if (crucibleScreenIsLive(state) || !Number.isFinite(receipt?.wreckStakeCr)) return;
    const active = state.missions.active;
    const previous = active.findIndex(m => m.type === 'wreck_recovery' && m.status === 'active');
    if (previous >= 0) this._finishWreckRace(active[previous], previous, 'wreck_replaced');
    if (!marker?.pos || !marker.sectorId || receipt.wreckStakeCr <= 0
      || this._onboardingOwnsOpeningNav() || !this.registry.get('survivorPod')?.playerWreckPod) return;
    const offer = playerWreckOffer(marker, receipt, state.ui?.trackedMissionId || null);
    const mission = this._instanceFromOffer(offer);
    mission.objectiveTarget = 1;
    active.push(mission);
    this._driveWreckRace(mission, active.length - 1);
    if (mission.status === 'active') this.trackMission(mission.id);
  },

  _finishWreckRace(m, index, reason) {
    const resume = this.state.ui?.trackedMissionId === m.id && m.params.priorMissionId;
    if (reason) this._failMission(m, index, reason);
    else {
      m.objectiveProgress = 1;
      this._completeMission(m, index);
    }
    if (resume) this.trackMission(resume, { silent: true });
    const result = reason === 'salvor_claimed' ? 'Salvor beat you to the pod.'
      : reason === 'wreck_expired' ? 'Claim expired.' : 'Pod lost.';
    this.bus.emit('comms:popup', {
      id: 'wreck_claim', sender: 'CLAIMS', category: 'story', ttl: 6, persist: true,
      text: reason ? `${result} ${m.reward_cr} cr left with the wreck. No further charge.`
        : `Pod recovered. ${m.reward_cr} cr of your berth fee returned.`,
    });
  },

  _spawnWreckSalvor(m, player) {
    const budget = this.helpers.spawnBudget;
    const requester = `mission:${m.id}`;
    if (budget && !budget.request(1, requester)) return null;
    // Start off the pilot's beam, never between the ship and the pod.
    const dx = this._wreckPod.pos.x - player.pos.x, dz = this._wreckPod.pos.z - player.pos.z;
    const lateral = Math.atan2(dz, dx) + Math.PI / 2;
    const pos = m.params.salvorPos || { x: player.pos.x + Math.cos(lateral) * 180, z: player.pos.z + Math.sin(lateral) * 180 };
    const spec = makeEnemySpawnSpec('mule_trader', 1, pos, { startedTick: this.state?.tick });
    spec.team = player.team;
    spec.factionId = 'faction_free';
    spec.data.ai.passive = true;
    spec.data.scanLabel = 'FIRST DIBS · SALVOR';
    spec.data.wreckClaim = m.id;
    const speed = (player.maxSpeed || player.combatSpeed || spec.maxSpeed) * 0.9;
    spec.maxSpeed = spec.combatSpeed = speed;
    if (spec.propulsion) spec.propulsion = { ...spec.propulsion, maxSpeed: speed, combatSpeed: speed };
    if (spec.data.derived?.propulsion) spec.data.derived.propulsion = { ...spec.data.derived.propulsion, maxSpeed: speed, combatSpeed: speed };
    if (m.params.salvorVel) spec.vel = { ...m.params.salvorVel };
    const ship = this.helpers.spawnEntity(spec);
    if (!ship) { budget?.releaseSome?.(requester, 1); return null; }
    m.targetEntityIds[0] = ship.id;
    budget?.bindEntity?.(ship.id, requester);
    return ship;
  },

  _driveWreckRace(m, index) {
    const { state } = this;
    if (state.simTime >= m.deadline_s) return this._finishWreckRace(m, index, 'wreck_expired');
    const player = state.entities.get(state.playerId);
    if (!player?.alive || state.world.currentSectorId !== m.destSectorId) return;
    if (!this._wreckPod) {
      this._wreckPod = this.registry.get('survivorPod')?.playerWreckPod();
      if (this._wreckPod) this._refreshTrackedMissionNav(m);
    }
    const pod = this._wreckPod;
    if (!pod?.alive || !pod.data?.playerWreck || state.entities.get(pod.id) !== pod) {
      return this._finishWreckRace(m, index, 'wreck_lost');
    }
    // A shortened live rope counts when the body arrives, even if the pilot let go
    // of the reel button before the spring finished pulling it in.
    const tether = state.player?.tether;
    if (tether?.active && tether.targetId === pod.id) {
      const line = state.combat.attachments?.byId?.[tether.attachmentId];
      if (line?.state === 'active' && line.defId === 'tether_standard' && line.physicsHandle != null
        && line.ownerId === player.id && line.targetId === pod.id && line.reelRevision > 0
        && line.ownerGeneration === occupantGenerationOf(player) && line.targetGeneration === occupantGenerationOf(pod)
        && line.restLength <= WRECK_REEL_WU && Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= WRECK_REEL_WU) {
        return this._finishWreckRace(m, index);
      }
    }
    if (m.params.salvorGone) return;
    const id = m.targetEntityIds[0];
    const rival = id == null ? this._spawnWreckSalvor(m, player) : state.entities.get(id);
    if (!rival?.alive || rival.data?.wreckClaim !== m.id) {
      if (id != null) m.params.salvorGone = true;
      return;
    }
    if (Math.hypot(rival.pos.x - pod.pos.x, rival.pos.z - pod.pos.z) <= 36) {
      return this._finishWreckRace(m, index, 'salvor_claimed');
    }
    steerIntentToward(rival, pod.pos.x, pod.pos.z, 30);
  },
  // =========================================================================================
  // WF-08 CLAIM-STAKE SALVAGE — a board salvage row is a contested wreck site.
  // Spawn: one drifting dead hauler (the contract manifest as its real salvagePool) plus a
  // passive working crew — a 'mule_trader' hauler lead that siphons units into its own
  // cargoManifest while the player is on scene, and 'wasp_swarmer' cutters that hold fire.
  // Touch the claim and the scene turns: mining's claim-jump protest runs the law report,
  // the cutters spring, and the hauler runs for open space with whatever it already cut.
  // Killing the passive hauler drops its manifest as a real takeable pod via lootShards'
  // civilian-payload path; the claim lapses when nobody is left on site to hold it.
  // =========================================================================================

  /** The live contested hull, or null — it is the only entity carrying contractClaimSiteOf. */
  _contractClaimWreck(m) {
    for (const id of (m && m.targetEntityIds) || []) {
      const e = this.state.entities.get(id);
      if (e && e.alive !== false && e.data && e.data.contractClaimSiteOf === m.id) return e;
    }
    return null;
  },

  /** Live crew hulls stamped by this contract's site. They are lane life, not targets —
   *  tracked by their contractClaimCrewOf stamp so settlement can release them. */
  _contractClaimCrew(m) {
    const out = [];
    if (!m) return out;
    const stamp = String(m.id);
    const entities = this.state && this.state.entities;
    // Cached ids resolve O(1) each and self-prune on re-verify (a dead, released,
    // recycled, or stamp-cleared row fails the stamp check). The first resolution scans
    // once to seed it; the spawn path below appends — callers only read membership
    // (find/some/filter/iterate), never order.
    let justScanned = false;
    if (!Array.isArray(m._crewEntityIds)) {
      m._crewEntityIds = [];
      justScanned = true;
      forEachLivingWorldActor(this.state, (e) => {
        if (e && e.data && String(e.data.contractClaimCrewOf) === stamp) m._crewEntityIds.push(e.id);
      });
    }
    if (m._crewEntityIds.length) {
      const kept = [];
      for (const id of m._crewEntityIds) {
        const e = entities && entities.get ? entities.get(id) : null;
        if (!e || e.alive === false || !e.data || String(e.data.contractClaimCrewOf) !== stamp) continue;
        kept.push(id);
        out.push(e);
      }
      if (kept.length !== m._crewEntityIds.length) m._crewEntityIds = kept;
    }
    // An empty resolve can't distinguish "all released" from ids reminted by a restore —
    // one rescan covers it, tombstoned on this runtime (transient: a deserialized mission
    // is a fresh key, so post-load always rescans) so a persistent empty stays O(1).
    const tomb = this._claimCrewEmptyTomb || (this._claimCrewEmptyTomb = new WeakMap());
    if (out.length === 0 && !justScanned && !tomb.has(m)) {
      forEachLivingWorldActor(this.state, (e) => {
        if (e && e.data && String(e.data.contractClaimCrewOf) === stamp) {
          m._crewEntityIds.push(e.id);
          out.push(e);
        }
      });
      if (out.length === 0) tomb.set(m, true);
    }
    return out;
  },

  _contractClaimLead(m) {
    const crew = this._contractClaimCrew(m);
    return crew.find((e) => e.data && e.data.claimRole === 'lead') || null;
  },

  /** The pod lootShards spilled when the claim hauler died loaded — the manifest body that
   *  still physically carries this contract's goods. Returns null once it is drained or gone. */
  _contractClaimPod(m) {
    const manifestId = `claim-manifest:${m && m.id}`;
    let pod = null;
    forEachJobInteractable(this.state, (e) => {
      if (pod || !e || e.alive === false || !e.data) return;
      if (e.data.payloadType !== CIVILIAN_MANIFEST_PAYLOAD_TYPE) return;
      if (e.data.manifestId !== manifestId) return;
      if (salvagePoolUnits(e.data.salvagePool) <= 0) return;
      pod = e;
    });
    return pod;
  },

  /** Units the crew already lifted onto a hull's manifest (the takeable cargo the lead carries). */
  _contractClaimManifestUnits(entity) {
    const lines = entity && entity.data && entity.data.cargoManifest
      && entity.data.cargoManifest.lines;
    if (!Array.isArray(lines)) return 0;
    let total = 0;
    for (const line of lines) total += Math.max(0, Math.floor(Number(line && line.qty) || 0));
    return total;
  },

  _contractClaimToast(m, text) {
    this.bus.emit('comms:popup', {
      sender: 'Claim Crew',
      text,
      category: 'personal',
      ttl: 6,
    });
    this.bus.emit('mission:updated', { missionId: m.id });
  },

  /**
   * Materialize the contested site: the hull + its crew, placed outside port safety off the
   * destination station (the contract's own lane), with the player-ring fallback every other
   * hostile spawn uses. Wreck idempotence is durable-slot 0; the crew are stamped lane actors
   * (contractClaimCrewOf), swept/released like escort ambushers rather than mission targets.
   */
  _spawnContractClaimSite(m, nextRng, px, pz) {
    const helpers = this.helpers;
    if (!helpers || !helpers.spawnEntity) return;
    const params = m.params || (m.params = {});
    m.targetEntityIds = (m.targetEntityIds || []).filter((id) => {
      const e = this.state.entities.get(id);
      return e && e.alive !== false;
    });
    let wreck = this._contractClaimWreck(m);
    const rng = nextRng(0);
    const budget = helpers.spawnBudget;
    const requester = `mission:${m.id}`;

    if (!wreck && !params.contractWreckGone) {
      const grant = budget && typeof budget.request === 'function' ? budget.request(1, requester) : 1;
      if (grant <= 0) {
        this._noteMissionSpawnDeferred(m, 1, 0);
        return;
      }
      // The hull went down on the destination's own approach: port-safe ring around the
      // destination station, falling back to the shared hostile ring off the player when the
      // berth isn't materialized (uncharted sector, distant contract).
      const destEnt = this._liveStation(m.destStationId);
      const sitePos = (destEnt && missionHostileSpawnPos(this.state, destEnt.pos, rng))
        || missionHostileSpawnPos(this.state, { x: px, z: pz }, rng)
        || { x: px + 1900, z: pz + 900 };
      // Respawn conserves the pool: whatever the player (or the crew) already cut stays cut.
      const pool = params.contractWreckPool && typeof params.contractWreckPool === 'object'
        ? { ...params.contractWreckPool }
        : {
          [params.cmdtyId]: Math.max(1, Math.floor(Number(params.qty) || 1)),
          cmdty_scrap_metal: 2 + Math.floor(rng() * 4),
        };
      params.contractClaimId = params.contractClaimId || `claim:${m.id}`;
      let ent = null;
      try {
        ent = helpers.spawnEntity({
          type: 'wreck',
          team: 2,
          pos: { x: sitePos.x, z: sitePos.z },
          vel: { x: (rng() - 0.5) * 5, z: (rng() - 0.5) * 5 },
          rot: rng() * Math.PI * 2,
          radius: 22,
          mass: 160,
          hull: 150,
          hullMax: 150,
          collides: true,
          collisionMask: MISSION_WRECK_COLLISION_MASK,
          physicsBody: { shape: 'capsule', mass: 160 },
          data: {
            contractClaimSiteOf: m.id,
            proportions: WRECK_COLLIDER_PROPORTIONS,
            scanLabel: CONTRACT_CLAIM_SCAN_LABEL,
            tetherable: true,
            salvagePool: pool,
            // A foreign-looking claim id ambient salvors/tugs already respect (they refuse
            // claimed bodies); mining's protest resolves the crew through salvorClaimId.
            ...(params.contractCrewGone ? {} : { salvorClaimedBy: params.contractClaimId }),
          },
        });
      } catch (error) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
        throw error;
      }
      if (!ent) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
        return;
      }
      if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
      this._stampMissionTargetIdentity(ent, m, 0);
      m.targetEntityIds.push(ent.id);
      params.contractSiteSeen = true;
      wreck = ent;
      this.bus.emit('mission:updated', { missionId: m.id, targetEntityId: ent.id });
      if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
    }
    if (!wreck || params.contractCrewGone) return;

    // The claim crew: one hauling lead plus 1–3 cutters scaled by the contract's risk tier.
    // Passive means unrostered and non-hostile both ways — the sanctioned "menace that holds
    // fire" state — until the player touches the claim. Top up to the full complement only;
    // confirmed kills (any killer — the lane is dangerous) are never quietly replaced.
    const sector = SECTOR_BY_ID.get(m.destSectorId);
    const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
    const cuttersWant = 1 + Math.min(2, Math.max(0, Math.floor(Number(m.riskTier) / 2) | 0));
    const casualties = params.contractClaimCasualties || {};
    const crew = this._contractClaimCrew(m);
    const haveLead = crew.some((e) => e.data && e.data.claimRole === 'lead');
    const haveCutters = crew.filter((e) => e.data && e.data.claimRole === 'cutter').length;
    const want = ((!haveLead && !(casualties.lead > 0)) ? 1 : 0)
      + Math.max(0, cuttersWant - haveCutters - (casualties.cutter | 0));
    if (want <= 0) return;
    const grant = budget && typeof budget.request === 'function' ? budget.request(want, requester) : want;
    if (grant <= 0) { this._noteMissionSpawnDeferred(m, want, 0); return; }
    let spawned = 0;
    let crewIndex = crew.length;
    for (let i = 0; i < grant; i++) {
      // The hauling lead comes first — a crew of cutters with nobody to hold the take is
      // an ambush, not a claim site.
      const role = (!haveLead && !(casualties.lead > 0) && spawned === 0) ? 'lead' : 'cutter';
      const archetype = role === 'lead' ? 'mule_trader' : 'wasp_swarmer';
      const a = rng() * Math.PI * 2;
      const r = role === 'lead' ? 34 + rng() * 20 : 62 + rng() * 46 + 14 * crewIndex;
      const pos = {
        x: wreck.pos.x + Math.cos(a) * r,
        z: wreck.pos.z + Math.sin(a) * r,
      };
      const level = Math.round(lvLo + (lvHi - lvLo) * rng());
      const spec = makeEnemySpawnSpec(archetype, level, pos, { startedTick: this.state?.tick });
      spec.data = spec.data || {};
      spec.data.ai = spec.data.ai || {};
      spec.data.ai.passive = true;
      spec.data.contractClaimCrewOf = String(m.id);
      spec.data.claimRole = role;
      spec.data.salvorClaimId = params.contractClaimId;
      spec.data.scanLabel = role === 'lead' ? 'CLAIM HAULER' : 'CLAIM CUTTER';
      if (role === 'lead') {
        spec.data.cargoManifest = {
          manifestId: `claim-manifest:${m.id}`,
          ownerName: 'Claim Hauler',
          role: 'salvor',
          lines: [],
        };
      }
      let ent = null;
      try {
        ent = helpers.spawnEntity(spec);
      } catch (error) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, grant - spawned);
        throw error;
      }
      if (ent) {
        if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
        if (!Array.isArray(m._crewEntityIds)) m._crewEntityIds = [];
        m._crewEntityIds.push(ent.id);
        if (this._claimCrewEmptyTomb) this._claimCrewEmptyTomb.delete(m);
        spawned++;
        crewIndex++;
      }
    }
    if (budget && typeof budget.releaseSome === 'function' && spawned < grant) {
      budget.releaseSome(requester, grant - spawned);
    }
    if (spawned > 0) this.bus.emit('mission:updated', { missionId: m.id });
  },

  /**
   * Per-tick scene drive — runs only while the player is in the destination sector with a live
   * site. The passive crew mills the hull (deterministic orbit, pure simTime), the lead siphons
   * a unit every CONTRACT_CLAIM_CUT_PERIOD_S into its own manifest while the player is close
   * enough to watch, and the filed claim lapses the moment no living crew hull is near it.
   */
  _driveContractClaimSite(m, state, dt) {
    if (!contractClaimSiteMission(m)) return;
    if ((state.world && state.world.currentSectorId) !== m.destSectorId) return;
    const params = m.params || (m.params = {});
    const wreck = this._contractClaimWreck(m);
    if (!wreck) return;
    const crew = this._contractClaimCrew(m);
    const player = state.entities && state.entities.get(state.playerId);
    const now = Number(state.simTime) || 0;

    // Claim lapse: nobody left on site to hold it — the wreck reads unclaimed, so the strip
    // that follows protests to nobody. This is the payoff for clearing the crew first. The
    // flag may already be set (the spring's empty-crew early-out marks the crew extinct the
    // moment the last hull dies); the filed claim itself still clears here, on the live hull.
    if (wreck.data && wreck.data.salvorClaimedBy) {
      const anyOnSite = crew.some((e) => e.pos && wreck.pos && Math.hypot(
        e.pos.x - wreck.pos.x, e.pos.z - wreck.pos.z,
      ) <= CONTRACT_CLAIM_FLEE_RANGE_WU);
      if (!anyOnSite) {
        if (!params.contractCrewGone) {
          this.bus.emit('toast', {
            text: 'The claim crew is gone — the hull reads unclaimed.',
            kind: 'info', ttl: 4,
          });
        }
        params.contractCrewGone = true;
        delete wreck.data.salvorClaimedBy;
        this._refreshTrackedMissionNav(m);
      }
    }

    // Deterministic mill: each passive hull holds a slow ring around the wreck. Index in the
    // live crew array sets phase/ring, so a thinned crew naturally re-spaces itself.
    let slot = 0;
    for (const e of crew) {
      const ai = e.data && e.data.ai;
      if (!ai || ai.passive !== true) continue;
      const isLead = e.data.claimRole === 'lead';
      if (isLead && params.contractCrewSprung && wreck.pos && player && player.pos) {
        // The hauler runs with whatever it already cut — away from the player, off the hull.
        const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z;
        const len = Math.hypot(dx, dz) || 1e-4;
        steerIntentToward(e,
          e.pos.x + (dx / len) * 1600,
          e.pos.z + (dz / len) * 1600, 60);
        continue;
      }
      const ring = isLead ? 40 : 68 + 18 * slot;
      const a = now * CONTRACT_CLAIM_ORBIT_RAD_PER_S + slot * 2.13 + (isLead ? 0 : 1.4);
      steerIntentToward(e,
        wreck.pos.x + Math.cos(a) * ring,
        wreck.pos.z + Math.sin(a) * ring, 18);
      slot++;
    }

    // The working claim: the lead physically moves one unit a beat from the hulk into its own
    // hold while the player is close enough to see it. When the pool is gone the contract's
    // goods live on the hauler — the waypoint already follows them there.
    const lead = crew.find((e) => e.data && e.data.claimRole === 'lead');
    const pool = wreck.data && wreck.data.salvagePool;
    if (lead && pool && player && player.pos && wreck.pos) {
      const playerNear = Math.hypot(player.pos.x - wreck.pos.x, player.pos.z - wreck.pos.z)
        <= CONTRACT_CLAIM_PLAYER_RANGE_WU;
      const leadOnHull = Math.hypot(lead.pos.x - wreck.pos.x, lead.pos.z - wreck.pos.z)
        <= CONTRACT_CLAIM_WORK_RANGE_WU;
      if (playerNear && leadOnHull && now - (Number(params.contractClaimCutAt) || 0) >= CONTRACT_CLAIM_CUT_PERIOD_S) {
        const takeId = (pool[params.cmdtyId] | 0) > 0
          ? params.cmdtyId
          : Object.keys(pool).find((id) => (pool[id] | 0) > 0) || null;
        if (takeId) {
          params.contractClaimCutAt = now;
          pool[takeId] = (pool[takeId] | 0) - 1;
          if (pool[takeId] <= 0) delete pool[takeId];
          const manifest = lead.data.cargoManifest || (lead.data.cargoManifest = {
            manifestId: `claim-manifest:${m.id}`, ownerName: 'Claim Hauler', role: 'salvor', lines: [],
          });
          const line = manifest.lines.find((l) => l && l.commodityId === takeId);
          if (line) line.qty = (line.qty | 0) + 1;
          else manifest.lines.push({ commodityId: takeId, qty: 1 });
          if (salvagePoolUnits(pool) === 0 && !params.contractPoolEmptied) {
            params.contractPoolEmptied = true;
            this.bus.emit('toast', {
              text: 'The claim crew finished the hull — the manifest is aboard their hauler.',
              kind: 'warn', ttl: 5,
            });
            this._refreshTrackedMissionNav(m);
          }
        }
      }
    }
  },

  /**
   * The scene turns: cutters go hostile on the player (they hold the claim), the hauler runs.
   * Idempotent — the sprung flag and the one-line broadcast happen once per mission.
   */
  _springContractClaimCrew(m, trigger) {
    const params = m.params || (m.params = {});
    const crew = this._contractClaimCrew(m);
    if (!crew.length) { params.contractCrewGone = true; return false; }
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    params.contractCrewSprung = true;
    for (const e of crew) {
      const data = e.data || (e.data = {});
      const ai = data.ai || (data.ai = {});
      if (data.claimRole === 'lead') continue;        // the hauler bolts; it never joins the guns
      ai.passive = false;
      ai.spawnContext = 'mission';
      ai.squadId = `mission:${m.id}:claim`;
      ai.motive = 'claim_defense';
      ai.engagementTrigger = trigger || 'claim_contested';
      if (player && player.team != null) ai.hostileTeams = [player.team];
      ai.forcePlayerTarget = true;
      ai.retaliationTargetId = this.state.playerId;
      const combat = data.combat || (data.combat = {});
      combat.targetId = this.state.playerId;
      const intent = data.intent;
      if (intent) { intent.moveX = 0; intent.moveZ = 0; intent.fire = false; }
    }
    if (!params.contractCrewSprungAnnounced) {
      params.contractCrewSprungAnnounced = true;
      this._contractClaimToast(m, 'Claim crew is going loud — they mean to keep the hull.');
    }
    return true;
  },

  /** The first beam touch on a filed hull earns one warning before the first unit counts. */
  _onContractClaimBeamStart(p) {
    if (!p || p.targetId == null) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      const wreck = this._contractClaimWreck(m);
      if (!wreck || wreck.id !== p.targetId) continue;
      const params = m.params;
      if (params.contractClaimWarned || params.contractCrewGone) continue;
      if (!wreck.data || !wreck.data.salvorClaimedBy) continue;
      params.contractClaimWarned = true;
      this._contractClaimToast(m, 'Filed claim, stranger. Cut that hull and we cut you.');
      this._refreshTrackedMissionNav(m);
      return;
    }
  },

  /** The protest mining already emitted — the law report and the crew's guns are one moment. */
  _onContractClaimJumped(p) {
    if (!p || p.wreckId == null) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      const wreck = this._contractClaimWreck(m);
      if (!wreck || wreck.id !== p.wreckId) continue;
      this._springContractClaimCrew(m, 'claim_jumped');
      return;
    }
  },

  /** Latching the filed hull is touching the claim — the crew answers physically. */
  _onContractClaimLatch(p) {
    if (!p || p.targetId == null) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      const wreck = this._contractClaimWreck(m);
      if (!wreck || wreck.id !== p.targetId) continue;
      const params = m.params;
      if (params.contractCrewGone) return;
      if (!params.contractClaimLatchWarned) {
        params.contractClaimLatchWarned = true;
        this._contractClaimToast(m, 'Hands off the claim. Cut that line or we cut you.');
      }
      this._springContractClaimCrew(m, 'claim_latched');
      return;
    }
  },

  /** Shooting the crew (or being the crew's victim) springs the defense. Only the player's
   *  fire counts — ambient predation on the crew is the lane's own business. */
  _onContractClaimDamage(p) {
    if (!p || p.targetId == null) return;
    if (p.attackerId !== this.state.playerId) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      const e = this.state.entities.get(p.targetId);
      if (!e || !e.data || String(e.data.contractClaimCrewOf) !== String(m.id)) continue;
      this._springContractClaimCrew(m, 'crew_fired_on');
      return;
    }
  },

  _onContractClaimKill(p) {
    if (!p || p.id == null) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      const params = m.params || (m.params = {});
      if ((m.targetEntityIds || []).includes(p.id)) {
        params.contractWreckGone = 'destroyed';
        this._refreshTrackedMissionNav(m);
        this.bus.emit('mission:updated', { missionId: m.id, wreckGone: 'destroyed' });
        return;
      }
      const e = this.state.entities.get(p.id);
      if (e && e.data && String(e.data.contractClaimCrewOf) === String(m.id)) {
        // Crew deaths are remembered on the contract — a thinned crew stays thinned across
        // sector exit/re-entry, and a dead hauler is never quietly replaced by a fresh one.
        const casualties = params.contractClaimCasualties
          || (params.contractClaimCasualties = { lead: 0, cutter: 0 });
        casualties[e.data.claimRole === 'lead' ? 'lead' : 'cutter']++;
        if (p.killerId === this.state.playerId) this._springContractClaimCrew(m, 'crew_killed');
        // A loaded hauler going down moves the goods into the spilled pod — the marker
        // follows the cargo, not the wreck or the grave.
        this._refreshTrackedMissionNav(m);
        return;
      }
    }
  },

  _onContractClaimDestroyed(p) {
    if (!p || p.id == null) return;
    if (p.reason === 'save_restore') return; // a restore sweep is not a kill
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      // entity:destroyed is QUEUED — ids recycle before the receipt flushes, so the bare id
      // can name a fresh occupant. The payload carries the corpse object itself: its own
      // site stamp is the identity. Publishers without an entity ref fall back to the id.
      if (p.entity) {
        if (!p.entity.data || p.entity.data.contractClaimSiteOf !== m.id) continue;
      } else if (!(m.targetEntityIds || []).includes(p.id)) continue;
      const params = m.params || (m.params = {});
      params.contractWreckGone = 'destroyed';
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id, wreckGone: 'destroyed' });
      return;
    }
  },

  /** lootShards emits this AFTER the spilled manifest pod exists — the moment the marker can
   *  truthfully re-target the cargo (the kill handler runs before the pod is spawned). */
  _onContractClaimPodSpilled(p) {
    if (!p || p.payloadId == null) return;
    const pod = this.state.entities && this.state.entities.get(p.payloadId);
    if (!pod || !pod.data || pod.data.payloadType !== CIVILIAN_MANIFEST_PAYLOAD_TYPE) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      if (pod.data.manifestId !== `claim-manifest:${m.id}`) continue;
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id });
      return;
    }
  },

  /** The player finished the cut — the site is done regardless of what the crew wants. */
  _onContractClaimSalvageCompleted(p) {
    if (!p || p.wreckId == null) return;
    for (const m of this.state.missions.active || []) {
      if (!contractClaimSiteMission(m)) continue;
      if (!(m.targetEntityIds || []).includes(p.wreckId)) continue;
      const params = m.params || (m.params = {});
      params.contractWreckGone = 'drained';
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id, wreckGone: 'drained' });
      return;
    }
  },

  // =========================================================================================
  // PB-MIS-E — FORGE YARD CONTRACTS
  //
  // Two authored one-shot station jobs posted on the depot3 board by _syncYardContractOffers.
  // Both scenes settle on PHYSICAL FACTS only: a body's position and its salvagePool. Nobody
  // pays for a flag, a registry, or a selection — the lot counts when it physically crosses
  // the yard's ring, whoever dragged it there (player tether, hired tug, or a shove).
  // =========================================================================================

  /** Live yard sink position — the materialized station first, authored offset as fallback. */
  _yardSinkPos(m) {
    const sink = this._liveStation(m && m.destStationId);
    if (sink && sink.pos && Number.isFinite(sink.pos.x)) return { x: sink.pos.x, z: sink.pos.z };
    return yardSinkPos();
  },

  _yardBerthPos(m) {
    const sink = this._yardSinkPos(m);
    if (!sink) return null;
    return { x: sink.x + QUIET_BERTH_TUNING.berthOffset.x, z: sink.z + QUIET_BERTH_TUNING.berthOffset.z };
  },

  /** The live scene body for a slot key ('urgent' | 'heavy' | 'wreck' | 'lighter'). */
  _yardBody(m, slotKey) {
    for (const id of (m && m.targetEntityIds) || []) {
      const e = this.state.entities.get(id);
      if (e && e.alive !== false && e.data && e.data.yardSlotKey === slotKey) return e;
    }
    return null;
  },

  /** Waypoint focus: nearest unresolved net, else the lighter, else null → dock marker. */
  _yardWorkFocus(m) {
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    if (m.type === QUIET_BERTH_TYPE) {
      const lighter = this._yardBody(m, 'lighter');
      if (!lighter || (m.params && m.params.yardLighterState && m.params.yardLighterState !== 'pending')) return null;
      return { id: lighter.id, pos: lighter.pos, reason: 'Park the lighter at the west berth — tow it, drag it, or hire the tug' };
    }
    const lots = (m.params && m.params.yardLotStates) || {};
    let best = null;
    let bestD2 = Infinity;
    for (const lot of (m.params && m.params.lots) || []) {
      if (lots[lot.key] && lots[lot.key] !== 'pending') continue;
      const net = this._yardBody(m, lot.key);
      if (!net || !net.pos) continue;
      if (salvagePoolUnits(net.data && net.data.salvagePool) <= 0) continue;
      const d2 = player && player.pos
        ? (net.pos.x - player.pos.x) ** 2 + (net.pos.z - player.pos.z) ** 2 : 0;
      if (d2 < bestD2) { bestD2 = d2; best = net; }
    }
    if (best) {
      return {
        id: best.id, pos: best.pos,
        reason: 'Land the nets on the yard pad — urgent first, or work both',
      };
    }
    const wreck = this._yardBody(m, 'wreck');
    if (wreck && salvagePoolUnits(wreck.data && wreck.data.salvagePool) > 0) {
      return { id: wreck.id, pos: wreck.pos, reason: 'The spill is clear — strip the wreck or let it go' };
    }
    return null;
  },

  /**
   * SF-139 — the split manifest. Two real payload bodies (one light urgent net, one dense
   * heavy net) plus the stripped freighter hull as free salvage. Only PENDING bodies spawn;
   * delivered and lost lots are durable on params and never rematerialize — the same
   * conservation rule the claim site follows for its wreck pool.
   */
  _spawnSplitManifestSite(m, nextRng) {
    const helpers = this.helpers;
    if (!helpers || !helpers.spawnEntity) return;
    const params = m.params || (m.params = {});
    const sinkPos = this._yardSinkPos(m);
    if (!sinkPos) return;
    m.targetEntityIds = (m.targetEntityIds || []).filter((id) => {
      const e = this.state.entities.get(id);
      return e && e.alive !== false;
    });
    const lots = params.yardLotStates || (params.yardLotStates = {});
    const pools = params.yardPools || {};
    const want = (params.lots || []).filter((lot) => (
      (!lots[lot.key] || lots[lot.key] === 'pending') && !this._yardBody(m, lot.key)
    )).length + ((params.yardWreckGone || this._yardBody(m, 'wreck')) ? 0 : 1);
    if (want <= 0) return;
    const budget = helpers.spawnBudget;
    const requester = `mission:${m.id}`;
    const grant = budget && typeof budget.request === 'function' ? budget.request(want, requester) : want;
    if (grant <= 0) { this._noteMissionSpawnDeferred(m, want, 0); return; }
    const rng = nextRng(0);
    let spawned = 0;
    let slotIndex = 0;
    const bind = (ent, slotKey) => {
      if (!ent) return false;
      if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
      ent.data = ent.data || {};
      ent.data.yardWorkOf = String(m.id);
      ent.data.yardSlotKey = slotKey;
      this._stampMissionTargetIdentity(ent, m, slotIndex++);
      ent.data.missionTargetSlot = slotIndex - 1;
      m.targetEntityIds.push(ent.id);
      spawned++;
      return true;
    };
    for (const lot of params.lots || []) {
      if ((lots[lot.key] && lots[lot.key] !== 'pending') || this._yardBody(m, lot.key)) continue;
      if (spawned >= grant) break;
      const tuning = SPLIT_MANIFEST_LOTS[lot.key] || SPLIT_MANIFEST_LOTS.heavy;
      const off = splitManifestNetOffset(lot.key);
      const pool = pools[lot.key] && typeof pools[lot.key] === 'object'
        ? { ...pools[lot.key] }
        : { [lot.cmdtyId]: Math.max(1, Math.floor(Number(lot.qty) || 1)) };
      let ent = null;
      try {
        ent = spawnPayloadEntity(this.state, {
          pos: { x: sinkPos.x + off.x + (rng() - 0.5) * 40, z: sinkPos.z + off.z + (rng() - 0.5) * 40 },
          vel: { x: (rng() - 0.5) * 3, z: (rng() - 0.5) * 3 },
          radius: tuning.radius,
          mass: tuning.mass,
          hull: 60,
          hullMax: 60,
          payloadType: 'yard_net',
          salvagePool: pool,
          ownerId: 'yard',
          factionId: 'faction_dmc',
          transientSector: false,
          physicsBody: { shape: 'capsule', mass: tuning.mass },
        }, helpers);
      } catch (error) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, grant - spawned);
        throw error;
      }
      if (ent) {
        ent.data.scanLabel = tuning.label;
        ent.data.towable = true;
        ent.data.tetherable = true;
        bind(ent, lot.key);
      } else if (budget && typeof budget.releaseSome === 'function') {
        budget.releaseSome(requester, 1);
      }
    }
    // The stripped freighter: free salvage leftovers, recoverable later or ignored.
    if (!params.yardWreckGone && !this._yardBody(m, 'wreck') && spawned < grant) {
      const off = splitManifestWreckOffset();
      let ent = null;
      try {
        ent = helpers.spawnEntity({
          type: 'wreck',
          team: 2,
          pos: { x: sinkPos.x + off.x + (rng() - 0.5) * 30, z: sinkPos.z + off.z + (rng() - 0.5) * 30 },
          vel: { x: (rng() - 0.5) * 4, z: (rng() - 0.5) * 4 },
          rot: rng() * Math.PI * 2,
          radius: 20,
          mass: 120,
          hull: 140,
          hullMax: 140,
          collides: true,
          collisionMask: MISSION_WRECK_COLLISION_MASK,
          physicsBody: { shape: 'capsule', mass: 120 },
          data: {
            proportions: WRECK_COLLIDER_PROPORTIONS,
            scanLabel: 'BROKEN FREIGHTER · LEFTOVERS',
            tetherable: true,
            towable: true,
            salvagePool: pools.wreck && typeof pools.wreck === 'object'
              ? { ...pools.wreck }
              : { cmdty_scrap_metal: 3, [SPLIT_MANIFEST_LOTS.urgent.cmdtyId]: 1 },
          },
        });
      } catch (error) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, grant - spawned);
        throw error;
      }
      if (ent) bind(ent, 'wreck');
      else if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
    }
    if (spawned > 0) {
      if (params.yardContactAt == null) params.yardContactAt = Number(this.state.simTime) || 0;
      if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
      this.bus.emit('mission:updated', { missionId: m.id });
    }
  },

  /**
   * SF-142 — the quiet berth. One dead lighter wedged off the west berth plus the yard's own
   * tug working the apron — hirable through the ordinary contact-hail tow seam. No combat
   * wave, no timer: solve it by looking, then by pulling.
   */
  _spawnQuietBerthSite(m, nextRng) {
    const helpers = this.helpers;
    if (!helpers || !helpers.spawnEntity) return;
    const params = m.params || (m.params = {});
    const sinkPos = this._yardSinkPos(m);
    if (!sinkPos) return;
    m.targetEntityIds = (m.targetEntityIds || []).filter((id) => {
      const e = this.state.entities.get(id);
      return e && e.alive !== false;
    });
    params.yardLighterState = params.yardLighterState || 'pending';
    const want = (params.yardLighterState === 'pending' && !this._yardBody(m, 'lighter') ? 1 : 0)
      + (this._yardBody(m, 'tug') ? 0 : 1);
    if (want <= 0) return;
    const budget = helpers.spawnBudget;
    const requester = `mission:${m.id}`;
    const grant = budget && typeof budget.request === 'function' ? budget.request(want, requester) : want;
    if (grant <= 0) { this._noteMissionSpawnDeferred(m, want, 0); return; }
    const rng = nextRng(0);
    const berth = this._yardBerthPos(m) || sinkPos;
    let spawned = 0;
    let slotIndex = 0;
    // The lighter: drive-dead under load, wedged between the apron and the berth ring.
    if (params.yardLighterState === 'pending' && !this._yardBody(m, 'lighter') && spawned < grant) {
      const pools = params.yardPools || {};
      const loadPool = pools.lighter && typeof pools.lighter === 'object'
        ? { ...pools.lighter }
        : { [params.loadCmdtyId || QUIET_BERTH_TUNING.load.cmdtyId]:
            Math.max(1, Math.floor(Number(params.loadQty) || QUIET_BERTH_TUNING.load.qty)) };
      let ent = null;
      try {
        ent = helpers.spawnEntity({
          type: 'wreck',
          team: 2,
          pos: {
            x: sinkPos.x + QUIET_BERTH_TUNING.spawnOffset.x + (rng() - 0.5) * 20,
            z: sinkPos.z + QUIET_BERTH_TUNING.spawnOffset.z + (rng() - 0.5) * 20,
          },
          vel: { x: 0, z: 0 },
          rot: rng() * Math.PI * 2,
          radius: QUIET_BERTH_TUNING.radius,
          mass: QUIET_BERTH_TUNING.mass,
          hull: 120,
          hullMax: 120,
          collides: true,
          collisionMask: MISSION_WRECK_COLLISION_MASK,
          physicsBody: { shape: 'capsule', mass: QUIET_BERTH_TUNING.mass },
          data: {
            proportions: WRECK_COLLIDER_PROPORTIONS,
            scanLabel: QUIET_BERTH_TUNING.scanLabel,
            tetherable: true,
            towable: true,
            salvagePool: loadPool,
          },
        });
      } catch (error) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, grant - spawned);
        throw error;
      }
      if (ent) {
        if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
        ent.data.yardWorkOf = String(m.id);
        ent.data.yardSlotKey = 'lighter';
        this._stampMissionTargetIdentity(ent, m, slotIndex++);
        ent.data.missionTargetSlot = slotIndex - 1;
        m.targetEntityIds.push(ent.id);
        spawned++;
      } else if (budget && typeof budget.releaseSome === 'function') {
        budget.releaseSome(requester, 1);
      }
    }
    // The yard tug: an ordinary worker hull on a two-point apron shuttle, hirable by hail.
    if (!this._yardBody(m, 'tug') && spawned < grant) {
      let ent = null;
      const a = { x: berth.x - 120, z: berth.z + 80 };
      const b = { x: sinkPos.x + 60, z: sinkPos.z - 160 };
      try {
        ent = helpers.spawnEntity({
          type: 'ship',
          team: 2,
          pos: { x: a.x, z: a.z },
          vel: { x: 0, z: 0 },
          rot: rng() * Math.PI * 2,
          radius: 10,
          mass: 14,
          hull: 80,
          hullMax: 80,
          collides: true,
          data: {
            worldRecordId: `yard-tug:${m.id}`,
            sectorId: m.destSectorId,
            trafficRole: 'tug',
            scanLabel: 'YARD TUG',
            ai: { passive: true, roe: 'hold_fire' },
          },
        });
      } catch (error) {
        if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, grant - spawned);
        throw error;
      }
      if (ent) {
        if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
        // The hull is mission-owned scenery for cleanup/adopt, but its JOB belongs to the
        // ordinary npcJobs runtime — a hired tow lease is the SF-138 door.
        ent.data.yardWorkOf = String(m.id);
        ent.data.yardSlotKey = 'tug';
        this._stampMissionTargetIdentity(ent, m, slotIndex++);
        ent.data.missionTargetSlot = slotIndex - 1;
        m.targetEntityIds.push(ent.id);
        const npcJobs = helpers.npcJobs;
        if (npcJobs && typeof npcJobs.assign === 'function') {
          npcJobs.assign(ent, {
            kind: 'hauler',
            sectorId: m.destSectorId,
            speed: 20,
            commissionS: 0.2,
            loadS: 0.2,
            departS: 0.4,
            approachS: 0.2,
            unloadS: 0.2,
            route: [
              { id: 'yard-tug:apron', pos: { x: a.x, z: a.z }, label: 'Apron' },
              { id: 'yard-tug:depot', pos: { x: b.x, z: b.z }, label: 'Depot' },
            ],
          });
        }
        spawned++;
      } else if (budget && typeof budget.releaseSome === 'function') {
        budget.releaseSome(requester, 1);
      }
    }
    if (spawned > 0) {
      if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
      this.bus.emit('mission:updated', { missionId: m.id });
    }
  },

  /** Per-tick: a pending net inside the dock ring is delivered; a stripped one is lost.
   *  Every lot resolved settles the contract on the shares actually landed. */
  _driveSplitManifest(m, index, state) {
    if ((state.world && state.world.currentSectorId) !== m.destSectorId) return;
    const params = m.params || (m.params = {});
    const sinkPos = this._yardSinkPos(m);
    if (!sinkPos) return;
    const lots = params.yardLotStates || (params.yardLotStates = {});
    const now = Number(state.simTime) || 0;
    for (const lot of params.lots || []) {
      const st = lots[lot.key] || (lots[lot.key] = 'pending');
      if (st !== 'pending') continue;
      const net = this._yardBody(m, lot.key);
      if (!net) continue; // not materialized (or already swept) — spawn handles re-entry
      const units = salvagePoolUnits(net.data && net.data.salvagePool);
      if (units <= 0) {
        // Drained by the strip: the goods are aboard the player's hold, not the pad.
        lots[lot.key] = 'stripped';
        this.bus.emit('toast', {
          text: `${lot.key === 'urgent' ? 'The urgent net' : 'The heavy net'} is stripped — the manifest closes on what's left.`,
          kind: 'warn', ttl: 4,
        });
        this._refreshTrackedMissionNav(m);
        continue;
      }
      const d = Math.hypot(net.pos.x - sinkPos.x, net.pos.z - sinkPos.z);
      if (d > SPLIT_MANIFEST_TUNING.dockRange) continue;
      const fast = lot.key !== 'urgent'
        || (now - (Number(params.yardContactAt) || now)) <= (Number(params.fastWindowS) || SPLIT_MANIFEST_LOTS.urgent.fastWindowS);
      lots[lot.key] = lot.key === 'urgent' && !fast ? 'delivered_late' : 'delivered';
      params[`yardUnits_${lot.key}`] = units;
      m.objectiveProgress = (m.objectiveProgress || 0) + 1;
      // The yard takes the net: the body leaves play, the units are the delivery.
      net.data.yardWorkOf = null;
      net.alive = false;
      const budget = this.helpers && this.helpers.spawnBudget;
      if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(net.id);
      this.bus.emit('toast', {
        text: lot.key === 'urgent'
          ? (fast ? 'Urgent net on the pad — still cold.' : 'The urgent net came in late — partial rate.')
          : 'Heavy net on the pad.',
        kind: 'info', ttl: 4,
      });
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', {
        missionId: m.id, objectiveProgress: m.objectiveProgress, [`yard_${lot.key}`]: lots[lot.key],
      });
    }
    const states = (params.lots || []).map((lot) => lots[lot.key]);
    if (states.length === 0 || states.some((st) => !st || st === 'pending')) return;
    // Every lot resolved — pay the shares that physically landed.
    const urgent = lots.urgent;
    const heavy = lots.heavy;
    let pay = 0;
    if (urgent === 'delivered') pay += SPLIT_MANIFEST_TUNING.shareUrgentFastCr;
    else if (urgent === 'delivered_late') pay += SPLIT_MANIFEST_TUNING.shareUrgentLateCr;
    if (heavy === 'delivered') pay += SPLIT_MANIFEST_TUNING.shareHeavyCr;
    if (pay > 0) {
      m.reward_cr = pay;
      const cue = pay >= SPLIT_MANIFEST_TUNING.rewardFullCr
        ? YARD_CUES.splitManifest.settleFull
        : urgent === 'delivered_late' ? YARD_CUES.splitManifest.settleLate
        : YARD_CUES.splitManifest.settlePartial;
      this.bus.emit('toast', { text: cue, kind: 'info', ttl: 5 });
      this._completeMission(m, index);
    } else {
      this._failMission(m, index, 'all_lots_lost');
    }
  },

  /** Per-tick: the lighter parked inside the berth ring settles the contract. */
  _driveQuietBerth(m, index, state) {
    if ((state.world && state.world.currentSectorId) !== m.destSectorId) return;
    const params = m.params || (m.params = {});
    if (params.yardLighterState && params.yardLighterState !== 'pending') return;
    const lighter = this._yardBody(m, 'lighter');
    if (!lighter) return;
    const berth = this._yardBerthPos(m);
    if (!berth) return;
    if (Math.hypot(lighter.pos.x - berth.x, lighter.pos.z - berth.z) > QUIET_BERTH_TUNING.berthRange) return;
    params.yardLighterState = 'berthed';
    m.objectiveProgress = 1;
    m.reward_cr = QUIET_BERTH_TUNING.rewardCr;
    this._completeMission(m, index);
  },

  /** Yard scene bodies die through entity:killed/entity:destroyed like every hull. The corpse
   *  object (or its surviving data) carries the stamps — a queued id alone is not trusted. */
  _onYardWorkEntityLost(p) {
    if (!p || p.id == null) return;
    if (p.reason === 'save_restore') return;
    const entity = (p.entity && p.entity.data ? p.entity : null)
      || (this.state.entities ? this.state.entities.get(p.id) : null);
    const data = entity && entity.data;
    const missionId = data && data.yardWorkOf;
    if (!missionId) return;
    const i = (this.state.missions.active || []).findIndex((m) => (
      m && m.status === 'active' && String(m.id) === String(missionId)
    ));
    if (i < 0) return;
    const m = this.state.missions.active[i];
    if (m.type !== SPLIT_MANIFEST_TYPE && m.type !== QUIET_BERTH_TYPE) return;
    const params = m.params || (m.params = {});
    const key = data.yardSlotKey;
    if (m.type === QUIET_BERTH_TYPE) {
      // The yard tug is replaceable ambient crew; the lighter IS the contract.
      if (key === 'lighter' && (!params.yardLighterState || params.yardLighterState === 'pending')) {
        params.yardLighterState = 'destroyed';
        this.bus.emit('toast', {
          text: 'The lighter is scrap. The berth is clear — and so is the contract.',
          kind: 'warn', ttl: 5,
        });
        this._failMission(m, i, 'hull_destroyed');
      }
      return;
    }
    if (key === 'tug') return;
    if (key === 'wreck') {
      params.yardWreckGone = 'destroyed';
      this._refreshTrackedMissionNav(m);
      return;
    }
    const lots = params.yardLotStates || (params.yardLotStates = {});
    if (key && (!lots[key] || lots[key] === 'pending')) {
      lots[key] = 'lost';
      this.bus.emit('toast', {
        text: `${key === 'urgent' ? 'The urgent net' : 'The heavy net'} is gone — save what's left.`,
        kind: 'warn', ttl: 4,
      });
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id, [`yard_${key}`]: 'lost' });
      // A zero-share settle is checked on the next drive tick, when the world has settled too.
    }
  },

  _onYardTowAssistLost(p) {
    if (!p || p.targetId == null) return;
    const entity = this.state.entities && this.state.entities.get(p.targetId);
    const data = entity && entity.data;
    if (!data || data.yardWorkOf == null) return;
    const label = p.reason === 'hull_lost' ? 'The hired tug is gone — the load drifts free.'
      : p.reason === 'timeout' ? 'The hired tug gave up the haul — the load drifts free.'
      : 'The hired tow was released — the load drifts free.';
    this.bus.emit('toast', { text: label, kind: 'warn', ttl: 4 });
  },

  /**
   * The tow-hire destination hook (scanner's HIRE TOW choice). A yard body answers with its
   * own sink: the lighter wants the berth ring, a net wants the dock pad. Anything else —
   * including claim-site wrecks and loose salvage — gets no mission hint and falls back to
   * the caller's default, so the hire stays honest for every body in the world.
   */
  towAssistDestFor(entityId) {
    const e = this.state.entities && this.state.entities.get(entityId);
    const data = e && e.data;
    if (!data || data.yardWorkOf == null) return null;
    const m = (this.state.missions.active || []).find((x) => (
      x && x.status === 'active' && String(x.id) === String(data.yardWorkOf)
    ));
    if (!m) return null;
    if (m.type === QUIET_BERTH_TYPE && data.yardSlotKey === 'lighter') {
      const pos = this._yardBerthPos(m);
      return pos ? { pos, missionId: m.id, deliverW: QUIET_BERTH_TUNING.berthRange } : null;
    }
    if (m.type === SPLIT_MANIFEST_TYPE && data.yardSlotKey !== 'lighter') {
      const pos = this._yardSinkPos(m);
      return pos ? { pos, missionId: m.id, deliverW: SPLIT_MANIFEST_TUNING.dockRange } : null;
    }
    return null;
  },

  /** Mark mission target entities dead when the mission settles (avoid orphans). */
  _cleanupTargets(m) {
    if (m.type === 'wreck_recovery') {
      this._wreckPod = null;
      const rival = this.state.entities.get(m.targetEntityIds[0]);
      if (rival?.data?.wreckClaim === m.id) {
        this.helpers.spawnBudget?.releaseEntity?.(rival.id);
        rival.alive = false;
      }
      return;
    }
    if (m.params?.starterEncounter === 'blind_pass') releaseBlindPass(this, m);
    if (m.params?.starterEncounter === 'glass_freight') releaseGlassRaider(m, this.state);
    if (retireSlateCore(this, m) || retireMawWorksite(this, m)) return;
    if (retainCinderRetry(this, m)) return;
    if (m?.storyTag === 'campaign47a:b1:infested' && m.params?.furnaceWorksiteVersion === 1) {
      // Ecology owns these living actors and its permanent clearance ledger. Settlement
      // releases borrowed references; it is neither a kill nor permission to delete fauna.
      retireFurnaceWorksite(this, m);
      return;
    }
    // Capital boss contracts hand the authored score back at the settlement boundary. The detach
    // is DEFERRED to this system's next update tick: settlement can land synchronously inside the
    // kill event, before the score's fixed-tick step has emitted capitalBoss:ended with its final
    // voice/telemetry. Between settlement and the flush the cast is already swept (or terminal),
    // so no living capital is ever ungated.
    if (isCapitalBossMission(m)) {
      this._pendingCapitalBossDetaches = this._pendingCapitalBossDetaches || new Set();
      this._pendingCapitalBossDetaches.add(String(m.id));
    }
    const follow = m.params && m.params.poiSignalFollowup;
    const world = this.registry && this.registry.get && this.registry.get('world');
    const targetIds = new Set(m.targetEntityIds || []);
    // Custody retires the mission's world slot, not its witness's life. Use the existing
    // terminal 'defeated' latch (save-normalized and never rematerialized), with explicit
    // custody provenance in the record's preserved extra. No kill event or wreck is made.
    const registryCustody = m.status === 'completed' && m.storyTag === 'campaign47a:b2:elroy'
      && m.type === 'bounty_hunt' && m.storyTarget?.id === 'npc_elroy'
      && m.storyTarget?.role === 'register_mark' && m.params?.investigationOutcome === 'custody';
    const retirementOutcome = registryCustody ? 'defeated' : 'destroyed';
    const noteCustody = (rec) => {
      if (registryCustody && rec) rec.extra = { ...(rec.extra || {}),
        custodyOutcome: 'registry_custody', custodyMissionId: m.id };
    };
    if (follow) {
      // O(1) holder arm under a proven single count — the walk predicate pins the same
      // recordId plus living-actor membership, so a counted unique holder is the only
      // possible match. Ambiguous/absent counts keep the lane walk (multi-carrier rows).
      const wrIndex = this.state && this.state.entityIndex;
      const holder = entityIndexMarked(wrIndex) && wrIndex.ready === true
        && wrIndex.byWorldRecordId instanceof Map && wrIndex.byWorldRecordIdCount instanceof Map
        && wrIndex.byWorldRecordIdCount.get(follow.targetRecordId) === 1
        ? wrIndex.byWorldRecordId.get(follow.targetRecordId)
        : null;
      if (holder) {
        if (isLivingWorldActor(holder)) targetIds.add(holder.id);
      } else {
        forEachLivingWorldActor(this.state, (e) => {
          if (e && e.data && e.data.worldRecordId === follow.targetRecordId) targetIds.add(e.id);
        });
      }
    }
    // NXI-145: a shared subject belongs to every live contract chasing it — settling this one
    // releases this mission's claim but must not sweep a body the other contract still needs.
    const sharedIds = new Set();
    const sharedRecordIds = new Set();
    for (const other of this.state.missions.active) {
      if (other === m || other.status !== 'active') continue;
      for (const id of other.targetEntityIds || []) {
        sharedIds.add(id);
        const e = this.state.entities.get(id);
        if (e && e.data && e.data.worldRecordId != null) sharedRecordIds.add(e.data.worldRecordId);
      }
      const otherFollow = other.params && other.params.poiSignalFollowup;
      if (otherFollow && otherFollow.targetRecordId != null) sharedRecordIds.add(otherFollow.targetRecordId);
      // M3: a durable reference held only in params, or a bag row stamped with
      // the other contract, is a shared claim even when no live occupant
      // currently resolves the numeric target id.
      const otherParams = other.params && typeof other.params === 'object' ? other.params : {};
      for (const key of ['targetRecordId', 'worldRecordId', 'subjectRecordId']) {
        if (otherParams[key] != null) sharedRecordIds.add(otherParams[key]);
      }
      const otherRecords = this.state.world && this.state.world.records && this.state.world.records.byId;
      if (otherRecords) {
        for (const rec of Object.values(otherRecords)) {
          if (rec && String(rec.missionId || rec.missionTag || '') === String(other.id)) sharedRecordIds.add(rec.recordId);
        }
      }
    }
    // M3: numeric target ids recycle. When another live contract shares a
    // departing target id whose current occupant carries no durable record
    // (the recycled heir), the other contract's subject identity is
    // unresolvable from the occupant — defer destroying the departing
    // mission's records until that contract settles too.
    const departingRecordIds = new Set();
    {
      const bagById = this.state.world && this.state.world.records && this.state.world.records.byId;
      if (bagById) {
        for (const rec of Object.values(bagById)) {
          if (rec && String(rec.missionId || rec.missionTag || '') === String(m.id)) departingRecordIds.add(rec.recordId);
        }
      }
      if (follow && follow.targetRecordId != null) departingRecordIds.add(follow.targetRecordId);
      for (const other of this.state.missions.active) {
        if (other === m || other.status !== 'active') continue;
        const overlap = (other.targetEntityIds || []).filter((id) => targetIds.has(id));
        const ambiguous = overlap.some((id) => {
          const occupant = this.state.entities && this.state.entities.get(id);
          return !occupant || occupant.data?.worldRecordId == null;
        });
        if (ambiguous) for (const rid of departingRecordIds) sharedRecordIds.add(rid);
      }
    }
    if (follow && !sharedRecordIds.has(follow.targetRecordId)
        && world && typeof world.markWorldRecordDestroyed === 'function') {
      world.markWorldRecordDestroyed(follow.targetRecordId, {
        outcome: m.status === 'completed' ? 'investigated' : 'destroyed',
        reason: 'mission_settled',
      });
    }
    const releasedRecordIds = new Set();
    if (sharedRecordIds.size) {
      forEachLivingWorldActor(this.state, (e) => {
        if (e && e.data && sharedRecordIds.has(e.data.worldRecordId)) sharedIds.add(e.id);
      });
    }
    // Spring-wing raiders are not objective targets: settlement RELEASES them to ordinary lane
    // life (unpinned, unstamped) rather than sweeping them — the fight the contract started
    // stays in the sky, which is exactly what a stranger remembers about an escort gone loud.
    forEachLivingWorldActor(this.state, (e) => {
      if (!e || !e.data) return;
      if (e.data.escortAmbushOf === String(m.id)) {
        e.data.escortAmbushOf = null;
        const budget = this.helpers && this.helpers.spawnBudget;
        if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(e.id);
      }
      // WF-08: a claim-stake crew outlives its contract the same way — the hauler keeps
      // whatever it already loaded (a real manifest payload if it dies later), and sprung
      // cutters stay the hostile lane actors the fight made them.
      if (e.data.contractClaimCrewOf === String(m.id)) {
        e.data.contractClaimCrewOf = null;
        e.data.salvorClaimId = null;
        e.data.claimRole = null;
        const budget = this.helpers && this.helpers.spawnBudget;
        if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(e.id);
      }
      // NXI-150: surviving convoy wings outlive a lost lead the same way — a FAILED escort
      // releases them to lane life (unpinned, unstamped) rather than despawning bodies the
      // contract no longer owns. A later kill still drops the real manifest they were hauling.
      // Completion is different: the convoy docked, and the sweep reads as the crew dispersing.
      if (m.status !== 'completed'
          && e.data.escortee === true && String(missionIdentityOf(e)) === String(m.id)) {
        e.data.escortee = null;
        e.data.missionTag = null;
        e.data.missionId = null;
        e.data.missionPinned = false;
        if (e.flags) e.flags.missionPinned = false;
        if (e.data.flags) e.data.flags.missionPinned = false;
        if (e.data.worldRecordId != null) releasedRecordIds.add(e.data.worldRecordId);
        if (e.data.intent) { e.data.intent.moveX = 0; e.data.intent.moveZ = 0; e.data.intent.boost = false; }
        targetIds.delete(e.id);
        const budget = this.helpers && this.helpers.spawnBudget;
        if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(e.id);
      }
      // W-TENDER: the rival queue's hulls outlive their run the same way a failed escort's wings
      // do — settlement releases them to lane life (unpinned, unstamped, budget unbound, world
      // record's mission claim cleared) with the tally-run scan label retired to a standing-off
      // line, so a Gate checkpoint never reads HOLDING FOR COUNT after the run has settled.
      // The durable identity (isTenderRivalHull) matches a hull rematerialized mid-run too — a
      // reload drops the runtime tenderRivalOf stamp, and the generic sweep below would kill
      // FLAT RATE and COLDER LEDGER at settle though the player never fired on them.
      if (isTenderRivalHull(e, m) && releaseTenderRivalHull(e, m)) {
        if (e.data.worldRecordId != null) releasedRecordIds.add(e.data.worldRecordId);
        const budget = this.helpers && this.helpers.spawnBudget;
        if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(e.id);
      }
    });
    // J2: a Continue crossing can restore the carrier body while the runtime
    // target list is empty (the durable record carries the claim). Sweep those
    // live carriers too when their record is departing and still stamped with
    // this mission; released hulls above were unstamped, and shared records
    // belong to a surviving contract.
    forEachLivingWorldActor(this.state, (e) => {
      if (!e || !e.data || e.data.worldRecordId == null) return;
      if (!departingRecordIds.has(e.data.worldRecordId)) return;
      if (sharedRecordIds.has(e.data.worldRecordId) || releasedRecordIds.has(e.data.worldRecordId)) return;
      if (String(missionIdentityOf(e)) !== String(m.id)) return;
      targetIds.add(e.id);
    });
    for (const id of targetIds) {
      if (sharedIds.has(id)) continue; // another live contract still owns this subject
      const e = this.state.entities.get(id);
      // M3: the numeric id may have recycled to an unrelated heir. Sweep
      // only a body that still carries this mission's stamp or one of its
      // departing durable records — never an unstamped occupant.
      if (e && e.alive && e.id !== this.state.playerId
          && String(missionIdentityOf(e)) !== String(m.id)
          && !(e.data && e.data.worldRecordId != null && departingRecordIds.has(e.data.worldRecordId))) continue;
      if (e && e.alive && e.id !== this.state.playerId) {
        if (!registryCustody && this._handoffFleeingTarget(e)) {
          if (e.data.worldRecordId != null) releasedRecordIds.add(e.data.worldRecordId);
          const budget = this.helpers && this.helpers.spawnBudget;
          if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(e.id);
          continue;
        }
        // Fresh mission targets can carry durable identity before save/demotion has made
        // their first record. Capture through the world owner while the witness is still
        // live, then apply the same canonical terminal custody disposition below.
        if (registryCustody && e.data?.worldRecordId != null
          && !sharedRecordIds.has(e.data.worldRecordId)
          && !this.state.world?.records?.byId?.[e.data.worldRecordId]
          && typeof world?.upsertWorldRecord === 'function') {
          world.upsertWorldRecord(e);
        }
        e.alive = false; // swept end-of-step
        // A silent sweep must retire durable memory too, or re-entry resurrects the target.
        if (e.data && e.data.worldRecordId != null && !sharedRecordIds.has(e.data.worldRecordId)
          && world && typeof world.markWorldRecordDestroyed === 'function') {
          noteCustody(world.markWorldRecordDestroyed(e.data.worldRecordId, {
            outcome: retirementOutcome, reason: registryCustody ? 'registry_custody' : 'mission_settled',
          }));
        }
        const budget = this.helpers && this.helpers.spawnBudget;
        if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(e.id);
      }
    }
    const records = this.state.world && this.state.world.records && this.state.world.records.byId;
    for (const rec of Object.values(records || {})) {
      if (!rec || String(rec.missionId || rec.missionTag || '') !== String(m.id)
          || sharedRecordIds.has(rec.recordId)) continue;
      // W-TENDER: a rival queue record releases with the run even when its hull was never live
      // here — the player can settle at the desk while the Gate sector is demoted, so FLAT RATE
      // and COLDER LEDGER exist only as records. Their durable identityKey is the queue slot
      // (isTenderRivalRecord); destroying the record would kill hulls the player never fired on.
      if (releasedRecordIds.has(rec.recordId) || isTenderRivalRecord(rec, m)) {
        rec.missionId = null;
        rec.missionTag = null;
        if (rec.kind === 'mission_target') rec.kind = 'npc';
      } else if (world && typeof world.markWorldRecordDestroyed === 'function') {
        noteCustody(world.markWorldRecordDestroyed(rec.recordId, { outcome: retirementOutcome, reason: registryCustody ? 'registry_custody' : 'mission_settled' }));
      } else {
        rec.alive = false;
        rec.outcome = retirementOutcome;
        noteCustody(rec);
      }
    }
    m.targetEntityIds = [];
    m._escorteeId = null;
    if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
  },

  /**
   * A target already under a flee order leaves on the existing egress exit
   * instead of vanishing at settlement. True means the body stays alive for
   * that path. Exclusions match stepEgressExits so a hull that path will not
   * take is still swept.
   */
  _handoffFleeingTarget(entity) {
    const data = entity && entity.data;
    if (!data || !fleeOrderActive(data.ai)) return false;
    const ai = data.ai || {};
    if (ai.moraleImmune === true) return false;
    if (data.runCohort === 'survival') return false;
    if (data.encounter) return false;
    const state = this.state;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (player && entity.team != null && player.team != null && entity.team === player.team) return false;
    const live = state.encounterDirector && state.encounterDirector.live;
    if (live && typeof live === 'object') {
      for (const id of Object.keys(live)) {
        const row = live[id];
        if (row && row.phase !== 'done' && Array.isArray(row.ids) && row.ids.includes(entity.id)) return false;
      }
    }
    data.missionPinned = false;
    if (entity.flags) entity.flags.missionPinned = false;
    if (data.flags) data.flags.missionPinned = false;
    data.missionTag = null;
    data.missionId = null;
    const ours = Number.isFinite(data._egressExitAt) && data.despawnAt === data._egressExitAt;
    if (ours || data.despawnAt != null) return true;
    if (!player || !player.pos || !entity.pos) return true;
    const dx = entity.pos.x - player.pos.x;
    const dz = entity.pos.z - player.pos.z;
    if (dx * dx + dz * dz < EGRESS_DISTANCE_WU * EGRESS_DISTANCE_WU) return true;
    const now = Number(state.simTime) || 0;
    data.despawnAt = now + EGRESS_FADE_S;
    data._egressExitAt = data.despawnAt;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('ai:egressExit', {
        entityId: entity.id,
        reason: ai.fsm === 'flee' ? 'fsm:flee' : (ai.forceFlee === true ? 'forceFlee' : 'activity'),
        factionId: entity.factionId || data.factionId || null,
        separation: Math.round(Math.sqrt(dx * dx + dz * dz)),
        t: now,
      });
    }
    return true;
  },

  _onSectorEnter(p) {
    for (const _ of this._onSectorEnterSteps(p)) { /* inline */ }
  },

  *_onSectorEnterSteps(p) {
    const sectorId = p && p.sectorId;
    if (!sectorId) return;
    // A tail-drained emit carries the epoch of the enter that minted it: a replayed
    // payload whose enterEpoch no longer matches the world's serial is stale — spawning
    // its mission targets mints bodies keyed to the departed sector. Synthetic payloads
    // carry no epoch and always run.
    if (p && p.enterEpoch != null && this.state && this.state.world
        && this.state.world.enterSerial != null
        && p.enterEpoch !== this.state.world.enterSerial) return;
    yield* this.spawnTargetsForSectorChunked(sectorId);
    this._reconcileLandmarkQuestOffers({ sectorId });
    this._emitSetPieceTravelLine(sectorId);
    this._onPassengerSectorEnter(sectorId);
    this._refreshNavigation({ preferStory: true });
    this._storyTrigger('sector', { sectorId });
  },

  _emitSetPieceTravelLine(sectorId) {
    for (const mission of this.state.missions.active || []) {
      const cause = setPieceCauseOf(mission);
      if (!cause || cause.archetypeId !== 'witness_run' || cause.stageIndex < 1) continue;
      if (mission.status !== 'active' || mission.destSectorId !== sectorId) continue;
      if (!cause.travelText || cause.travelLineSpoken) continue;
      // The once flag lives in the normal active cause and therefore survives the ordinary mission
      // save path without a witness-run sidecar.
      cause.travelLineSpoken = true;
      // FB-137: the durable fact the route-ribbon presentation reads — which berth the spoken
      // line points at. Same save path as the flag above; the ribbon resolves it live.
      cause.travelLineTo = mission.destStationId || null;
      this.bus.emit('comms:popup', {
        sender: cause.witnessName || 'Witness',
        text: cause.travelText,
        category: 'personal',
        ttl: 8,
      });
    }
  },

  // =========================================================================================
  // PASSENGERS ARE PEOPLE (A1) — a fare the run makes real, on existing seams
  //
  // The passenger is minted per offer (params.passenger — name + why-line, hash-derived from
  // the world seed and the offer id, so save/load is stable and no rng draw is spent). They
  // speak three times: the boarding line on dock:undocked, one mid-run line at the route
  // midpoint on the sim clock (or sooner if the player crosses into the destination sector),
  // and an arrival line quoted back in the settlement receipt. Line picks are hash-derived
  // from (seed, mission id) — never ambient randomness.
  // =========================================================================================

  /** One beat line for this mission's passenger, deterministically picked and interpolated. */
  _passengerBeatLine(m, kind) {
    const pax = m && m.params && m.params.passenger;
    if (!pax || !pax.name) return '';
    const seed = (this.state.meta && this.state.meta.seed) || 0;
    const idx = hash32(seed >>> 0, String(m.id || pax.name), 'pax-beat', kind);
    return passengerBeatLine(kind, idx)
      .replace(/\{name\}/g, pax.name)
      .replace(/\{dest\}/g, this._destName(m));
  },

  _speakPassenger(m, kind) {
    const pax = m && m.params && m.params.passenger;
    const text = this._passengerBeatLine(m, kind);
    if (!pax || !pax.name || !text) return;
    this.bus.emit('comms:popup', { sender: pax.name, text, category: 'personal', ttl: 7 });
  },

  /** Undock: the boarding line, plus the mid-run beat scheduled at the route midpoint. */
  _onPassengerUndock() {
    const state = this.state;
    for (const m of (state.missions && state.missions.active) || []) {
      if (!m || m.status !== 'active' || m.type !== 'passenger_transport') continue;
      if (!(m.params && m.params.passenger)) continue;
      if (!m._paxBoardSpoken) {
        m._paxBoardSpoken = true;
        this._speakPassenger(m, 'board');
      }
      // Route midpoint at the reference cruise speed, clamped so the line never lands at the
      // umbilical nor waits out the whole run. A faster player crosses into the destination
      // sector first and speaks it there (see _onPassengerSectorEnter).
      if (m._paxMidrunAt == null) {
        const etaMidS = (Math.max(0, Number(m.distance) || 0) / 2)
          / (MISSION_TUNING.cruiseSpeedRef || 140);
        m._paxMidrunAt = (Number(state.simTime) || 0) + Math.min(Math.max(etaMidS, 45), 240);
      }
      break; // one passenger voice per undock
    }
  },

  /** A destination-sector crossing speaks the mid-run beat early. */
  _onPassengerSectorEnter(sectorId) {
    for (const m of (this.state.missions && this.state.missions.active) || []) {
      if (!m || m.status !== 'active' || m.type !== 'passenger_transport') continue;
      if (m._paxMidrunSpoken || !(m.params && m.params.passenger)) continue;
      if (m.destSectorId !== sectorId) continue;
      m._paxMidrunSpoken = true;
      this._speakPassenger(m, 'midrun');
      break;
    }
  },

  /** Per-tick: the scheduled mid-run beat for runs that never cross a sector boundary. */
  _drivePassengerBeats(state) {
    for (const m of (state.missions && state.missions.active) || []) {
      if (!m || m.status !== 'active' || m.type !== 'passenger_transport') continue;
      if (m._paxMidrunAt == null || m._paxMidrunSpoken) continue;
      if ((Number(state.simTime) || 0) < m._paxMidrunAt) continue;
      m._paxMidrunSpoken = true;
      this._speakPassenger(m, 'midrun');
    }
  },

  spawnTargetsForSector(sectorId) {
    for (const _ of this.spawnTargetsForSectorChunked(sectorId)) { /* sync lane: inline */ }
  },

  // Generator twin: each mission's adopt/spawn is atomic, so yields sit only between missions.
  *spawnTargetsForSectorChunked(sectorId) {
    if (!sectorId) return;
    materializeFurnaceAftermath(this, sectorId);
    materializeSlateAftermath(this);
    materializeMawAftermath(this);
    // Clearance and delivery are separate legs: completed kill quota must not suppress pods.
    for (const mission of this.state.missions.active || []) {
      if (authoredFurnaceWorksite(mission)) syncFurnaceWorksite(this, mission);
    }
    // Continue runs this pass twice — restore step 13 and the save:loaded navigation refresh —
    // each O(missions × living-actors) via _adoptLiveMissionTargets. When the mission fields the
    // body reads and the entity index both sit unchanged since the previous pass, a repeat can
    // only reach the same adopt/spawn decisions, so it is skipped. The signature deliberately
    // excludes targetEntityIds (the pass itself grows it); the version latch records the index
    // state AFTER the pass so the pass's own spawns do not invalidate the dedupe.
    const active = this.state.missions && this.state.missions.active;
    let passKey = null;
    if (Array.isArray(active)) {
      let sig = '';
      for (const m of active) {
        if (m.status !== 'active' || !m.needsTargets || m.destSectorId !== sectorId) continue;
        sig += `${m.id}:${m.objectiveProgress}:${m.objectiveTarget}|`;
      }
      passKey = {
        sectorId,
        count: active.length,
        sig,
        version: entityIndexVersion(this.state),
      };
      const prev = this._spawnTargetsPassKey;
      if (prev && Number.isFinite(passKey.version)
          && prev.sectorId === passKey.sectorId && prev.count === passKey.count
          && prev.sig === passKey.sig && prev.version === passKey.version) {
        return;
      }
      // Not stored yet: a pass that stops early must not leave a
      // key that reads like a completed pass — the next invocation would skip on the stale
      // latch while missions this pass never reached stay unevaluated.
    }
    // Spawn (or re-spawn after load) deferred targets for any active mission keyed to this sector.
    // Continue order: world rematerializes mission_target records first; adopt those live IDs
    // before any fresh spawn so targetEntityIds (cleared on deserialize) do not duplicate.
    // Producer-owned single-pass join: _adoptLiveMissionTargets normally re-walks every
    // living actor per mission (O(missions × actors) over a just-restored populated
    // sector). This pass instead walks each view once and buckets by durable mission
    // identity; the buckets die with the pass (no retained cache) and the entity-index
    // version rebuilds them if anything spawned or left between slices — including
    // this pass's own earlier spawns. An aborted pass (iterator.return) discards the
    // object with its frame, and passKey below is still never stored for it.
    let passLists = null;
    for (const m of (this.state.missions.active || []).slice()) {
      if (m.status !== 'active' || !m.needsTargets) continue;
      if (m.destSectorId !== sectorId) continue;
      m.targetEntityIds = m.targetEntityIds.filter((id) => {
        const e = this.state.entities.get(id); return e && e.alive;
      });
      // _spawnTargetsFor re-runs the adopt + cast-reattach itself — the explicit adopt
      // here duplicated its living-actor scan for identical output.
      if (m.objectiveProgress < m.objectiveTarget || isSpineBreakOperation(m)) {
        const version = entityIndexVersion(this.state);
        if (!passLists || passLists._v !== version) passLists = { _v: version };
        this._spawnTargetsFor(m, passLists);
      }
      yield 'mission-targets';
    }
    if (passKey) {
      passKey.version = entityIndexVersion(this.state);
      this._spawnTargetsPassKey = passKey;
    }
  },

  _onSectorExit(p) {
    const sectorId = p && p.sectorId;
    if (!sectorId) return;
    for (const m of this.state.missions.active || []) {
      if (m.destSectorId !== sectorId) continue;
      snapshotFurnaceWorksite(this, m);
      snapshotMawWorksite(this, m);
      snapshotSlateCore(this, m);
      // Borrowed fauna stay ecology-owned. Held/gyre/stunt/custody pods remain live under
      // their current owner on every exit; reentry adopts them rather than cloning.
      if (authoredFurnaceWorksite(m)) m.targetEntityIds = [];
    }
    if (this.state.missions.slateCoreAftermath && sectorId === this.state.missions.slateCoreAftermath.destSectorId)
      parkSlateCore(this, this.state.missions.slateCoreAftermath);
    if (this.state.missions.mawWorksiteAftermath && sectorId === this.state.missions.mawWorksiteAftermath.destSectorId)
      parkMawWorksite(this, this.state.missions.mawWorksiteAftermath);
    // PQ-019C: mark the run BEFORE any continuous-handoff early-return below. `entity:destroyed` is
    // the generic "left the world" event, so without this a player who simply flew out of Tethys
    // would be told the capsule was destroyed rather than lost. See heistMissionRuntime.onSectorExit.
    this._heistEach((h) => heistMissionRuntime.onSectorExit(this._heistCtx(), h, sectorId));
    // SF-143: an armed yard watch parks at the boundary — the scene's own body snapshot carries
    // the manifest; the mission's window clock waits for the return.
    this._counterweightEach((record) => counterweightRuntime.onSectorExit(this._heistCtx(), record, sectorId));
    // Continuous free-flight membership handoff: keep escorts, target ids, and escortee links.
    // World residency may still demote RECORD_ONLY entities; enter re-spawns missing targets.
    // Hard teardown only for intentional jump / load / non-continuous boundaries (M2-C1).
    if (p && (p.continuous || p.noTeleport)) return;

    // Escort abandoned (hard boundary only): live dest-sector rule — if the player intentionally
    // leaves the escort destination while an escortee is in flight, the contract is voided.
    for (let i = this.state.missions.active.length - 1; i >= 0; i--) {
      const m = this.state.missions.active[i];
      if (m.status !== 'active' || m.type !== 'escort') continue;
      if (m._escorteeId != null && m.destSectorId === sectorId) {
        this._failMission(m, i, 'escort_abandoned');
      }
    }
    // Hard leave retires mission-pinned targets explicitly; world correctly refuses to evict them.
    for (const m of this.state.missions.active) {
      // Cinder and capitals are finite casts, not respawn quotas. Existing persistent,
      // mission-pinned ownership retains survivors while their encounter is suspended.
      // A hard exit is not destruction or permission to replenish issued slots.
      if (authoredCinderRoute(m) || isCapitalBossMission(m)) continue;
      if (m.destSectorId === sectorId && parkSlateCore(this, m)) continue;
      if (m.destSectorId === sectorId && parkMawWorksite(this, m)) continue;
      if (m.destSectorId === sectorId && this._parkRopeBoulder?.(m)) continue;
      if (m.needsTargets && m.destSectorId === sectorId) {
        if (m.params?.workingBattlefield) snapshotWorkingBattlefield(this, m);
        snapshotReckoning(this, m);
        for (const id of m.targetEntityIds || []) {
          const entity = this.state.entities.get(id);
          if (!entity || entity.id === this.state.playerId) continue;
          // WF-08: a claim-stake wreck that is swept mid-strip keeps its real remaining pool —
          // the respawn must not quietly refill the hold the player or the crew already cut.
          if (entity.data && entity.data.contractClaimSiteOf === m.id) {
            m.params = m.params || {};
            m.params.contractWreckPool = {
              ...(entity.data.salvagePool && typeof entity.data.salvagePool === 'object'
                ? entity.data.salvagePool : {}),
            };
            // Sweep ≠ destruction: drop the site stamp now so the queued entity:destroyed
            // receipt cannot misread this leave as the hull being killed.
            entity.data.contractClaimSiteOf = null;
          }
          // PB-MIS-E: same conservation for yard bodies — a swept net/lighter keeps its real
          // remaining pool in params; the stamp drops so the queued destroyed receipt cannot
          // misread the leave as a destroyed lot.
          if (entity.data && entity.data.yardWorkOf === m.id) {
            m.params = m.params || {};
            const pools = m.params.yardPools || (m.params.yardPools = {});
            const slotKey = entity.data.yardSlotKey;
            if (slotKey && entity.data.salvagePool && typeof entity.data.salvagePool === 'object') {
              pools[slotKey] = { ...entity.data.salvagePool };
            }
            entity.data.yardWorkOf = null;
          }
          entity.alive = false;
          const budget = this.helpers && this.helpers.spawnBudget;
          if (budget && typeof budget.releaseEntity === 'function') budget.releaseEntity(id);
        }
        m.targetEntityIds = [];
        m._escorteeId = null;
        if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
      }
    }
  },

  // =========================================================================================
  // CHAINING (store seeds, not live instances — survives save/load)
  // =========================================================================================
  _tryChain(m) {
    const def = TYPE_BY_ID.get(m.type);
    if (!def || !def.chainable || m.chainNextSeed == null) return;
    const originInfo = STATION_INFO.get(m.stationId) || STATION_INFO.get(m.destStationId);
    if (!originInfo) return;
    const board = this.ensureBoard(originInfo.id);
    if (!board) return;
    const rng = this.helpers.mulberry32 ? this.helpers.mulberry32(m.chainNextSeed >>> 0) : mulberryLocal(m.chainNextSeed >>> 0);
    // Bounty chains lock to the finished mark's sector and ask at most its risk: the follow-up
    // targets the same field the hunter is already working, at a standing reach the parent's
    // acceptance already proved (the other chainable types keep their free re-roll — freight
    // and mining chains are not sector-bound work).
    const next = this._rollOffer(m.type, originInfo, rng, board.refreshEpoch, board.slots.length,
      m.type === 'bounty_hunt'
        ? {
          ...(m.destSectorId ? { sectorLockSectorId: m.destSectorId } : {}),
          ...(Number.isFinite(m.riskTier) ? { maxRiskTier: m.riskTier } : {}),
        }
        : undefined);
    if (next) {
      next.id = `${next.id}_chain`;
      board.slots.push(next);
      this.bus.emit('toast', { text: 'Follow-up contract available', kind: 'info', ttl: 3 });
      this.bus.emit('mission:updated', { missionId: null });
    }
  },

  // =========================================================================================
  // STORY SPINE — 8-beat FSM advanced by first-X triggers (+ credit/net-worth gates).
  // =========================================================================================
  /** A gameplay event happened that may satisfy the current story beat's trigger. */
  _storyTrigger(kind, data) {
    const story = this.state.story;
    if (!story) return;
    this._ensureCampaignSidecar();
    const beat = STORY_BEATS[story.beatIndex];
    if (!beat) return; // past the end → sandbox

    // Sidecar step/fail recovery observer (never advances beatIndex itself).
    const signal = STORY_SIGNAL_BY_KIND[kind];
    const stepResult = signal
      ? recordBeatStep(this.state, signal, data || {}, this.state?.simTime || 0)
      : null;

    // B0 is ordered AND: mining:yield then dock:docked — gate on isBeatStepsComplete.
    if (beat.beat === 0) {
      if (isBeatStepsComplete(this.state, 0)) this._advanceStory(beat);
      return;
    }

    const want = BEAT_TRIGGER[beat.beat];
    if (!want) return;
    // B1–B3 are embodied PQ-152 set pieces and advance in _advanceEmbodiedStoryMission.
    if (beat.beat === 1 || beat.beat === 2 || beat.beat === 3) return;
    // Discrete first-X triggers (B3/B6). B4/B5/B7 handled elsewhere.
    if (want === kind && stepResult && stepResult.ok
        && isBeatStepsComplete(this.state, beat.beat)) {
      this._advanceStory(beat);
    }
  },

  // The berth reads approach velocity before the station parks the hull, just as cargo
  // does on a hot arrival. A cracked seal costs the premium, never an extra crate.
  _settleAlloySeal(m) {
    const v = this.state.entities.get(this.state.playerId)?.vel;
    const rough = Math.hypot(v?.x || 0, v?.z || 0) > ALLOY_SEAL.safeSpeed;
    m.params.completionMethod = rough ? 'partial_settle' : 'sealed_delivery';
    if (rough) m.reward_cr = Math.round(m.reward_cr * ALLOY_SEAL.damagedPay / ALLOY_SEAL.fullPay);
    // cargo:delivered has seated this crate, but the pilot has yet to visit the plate.
    const crate = this.state.entityList.find(e => e.alive && e.data?.kesslerDelivered && !e.data.kesslerRead);
    const tip = crate ? ` Stamp ${kesslerTrueRead(crate.mass).toFixed(1)} t. Scale 4 will show ${kesslerPlateRead(crate.mass).toFixed(1)} t. Watch.` : '';
    this.bus.emit('comms:popup', { id: 'alloy_seal_' + m.id, sender: 'KESSLER', category: 'story',
      text: `${rough ? 'Cracked seal' : 'Seal intact'}. Kessler paid ${m.reward_cr} cr.${tip}`,
      ttl: 7, persist: true });
  },

  /** Complete B1–B4 only through the authored 47-A contracts. Sidecar observes first;
   * missions remains the sole cursor and reward authority.
   *
   * W-BOOKS-0-2 (§34.7): each Book beat is an ordered script list. A posted book contract
   * (`contractId` on the step) records its own step and the beat advances only when the
   * whole list is satisfied. A pre-list contract — the old B1 cargo leg, the B2
   * pod-rescue set piece, the B3 tow — still settles the entire beat at once: it fills the
   * step log through completeBeatStepsForLegacy. B2's register contract shares the legacy
   * elroy tag, so the legacy set piece is distinguished by mission type
   * (rescue_under_fire / pod_rescue), never by tag alone.
   *
   * W-BOOKS-3-4 (§34.7): B4 joins the same machinery — the door's operation contract
   * (`campaign47a:b4:operation`) is the step that closes Pick a Side after the branch
   * intro settled the door through _settleContract47aB4Branch. */
  _advanceEmbodiedStoryMission(m) {
    // Cold Start's pay line rides the ticket's own settlement, not the beat: a tug won in the
    // lane plus a Helios dock can close the beat while the ticket is still open and unpaid.
    const tug = m?.storyTag === CONTRACT_47A_B0_TAG ? m.params?.blackLineTug?.phase : null;
    if (tug === 'lost' || tug === 'won') {
      this.bus.emit('comms:popup', {
        id: 'b0_47a_payment', sender: 'HELIOS', category: 'story', ttl: 9, persist: true,
        text: tug === 'lost'
          ? `Kessler paid ${m.reward_cr} CR for the report only. Sample stolen. Helios Jobs → tow 47-A to Ceres Refinery.`
          : `Kessler paid ${m.reward_cr} CR in full. Helios received the 12.4 t sample.`,
      });
    }
    const story = this.state && this.state.story;
    const beat = story && STORY_BEATS[story.beatIndex];
    if (!beat || beat.beat < 1 || beat.beat > 4 || !m || !m.storyTag) return false;
    const canon = CAMPAIGN_BEATS[beat.beat];
    const bookTags = new Set();
    for (const step of (canon && canon.steps) || []) {
      if (step && step.contractId) bookTags.add(step.contractId);
    }
    const legacyTag = beat.beat === 1 ? CONTRACT_47A_B1_TAG
      : beat.beat === 2 ? CONTRACT_47A_B2_TAG
        : beat.beat === 3 ? CONTRACT_47A_B3_TAG : null;
    if (!bookTags.has(m.storyTag) && m.storyTag !== legacyTag) return false;
    const legacySetPiece = m.storyTag === legacyTag
      && (beat.beat !== 2
        ? !bookTags.has(m.storyTag)
        : (m.type === 'rescue_under_fire' || (m.params && m.params.authoredSetPieceId === 'pod_rescue')));
    this._ensureCampaignSidecar();
    // Leftover Continue bounty B2: stamp the old force meaning so later leftover stakes stay valid.
    // The book's register contract always resolves through _resolveContract47aB2 first, which
    // stamps investigationOutcome — so this block can never stamp it legacy mid-route.
    if (beat.beat === 2 && m.type === 'bounty_hunt' && !(m.params && m.params.investigationOutcome)) {
      m.params = m.params || {};
      m.params.investigationStage = 'identified';
      m.params.identifiedBy = 'legacy_wreck_registry';
      m.params.investigationOutcome = 'force';
      story.flags = story.flags || {};
      story.flags.elroy_outcome = 'force';
      story.flags.elroy_outcome_legacy = true;
    }
    // PQ-032.02: the live pod rescue intentionally leaves Elroy unresolved, so absence of an
    // outcome cannot distinguish this save from a legacy one. The embodied_route mark — written
    // only when an authored B1–B3 contract settles without an outcome stamp — is the durable
    // positive evidence B4–B7 classify on. The bounty block above must run first so its legacy
    // stamp keeps the old route classified legacy.
    story.flags = story.flags || {};
    if (!story.flags.elroy_outcome && !story.flags.elroy_outcome_legacy) {
      story.flags.embodied_route = (m.params && m.params.bookScene) ? 'book' : 'rescue';
    }
    if (legacySetPiece) {
      const filled = completeBeatStepsForLegacy(this.state, beat.beat,
        this.state.simTime || 0, `legacy:${m.storyTag}`, {
          physicalVerb: m.params && m.params.physicalVerb || beat.headlineVerb || null,
          completionMethod: m.params && m.params.completionMethod || null,
        });
      if (!filled || !filled.ok || !isBeatStepsComplete(this.state, beat.beat)) return false;
      this._advanceStory(beat, { skipCredits: true });
      return true;
    }
    // Terminal mission settlement records only the method the native scene supplied.
    // Clearing the three marked targets is still the mission owner's predicate.
    if (isWeighingOperation(m)) {
      m.params.completionMethod = weighingEvidence(m) ? 'break_the_pattern' : 'hold_the_weir';
    }
    const furnaceSettlement = furnaceSettlementFromMission(m, beat.beat, 'infested', 'mission:completed');
    const observed = recordBeatStep(this.state, 'mission:completed', {
      missionId: m.id,
      storyTag: m.storyTag,
      storyTargetId: m.storyTarget && m.storyTarget.id || null,
      physicalVerb: m.params && m.params.physicalVerb || beat.headlineVerb || null,
      completionMethod: m.params && m.params.completionMethod || null,
      ...(furnaceSettlement || {}),
    }, this.state.simTime || 0);
    if (!observed || !observed.ok) return false;
    // Only the newly accepted furnace step can spend the filed sliver.
    if (observed.stepId === 'infested' && observed.receipt?.furnaceMissionId === String(m.id)) {
      const sliver = furnaceCableSliver(this.state);
      if (sliver) {
        const gift = this.registry?.get?.('runSession')?.fitStoryGrip?.(observed.stepId) || '';
        this.bus.emit('comms:popup', {
          id: 'furnace_grip_' + m.id, sender: 'CR-FEED', category: 'story', ttl: 9, persist: true,
          text: sliver + '.' + gift,
        });
      }
    }
    // The recorded alloy handoff, not the raw delivery event, owns Mira's one-line
    // pointer — the authored line rides the same comms seam as every step handoff.
    if (beat.beat === 1 && observed.stepId === 'alloy_run') {
      const handoff = commsForBeat(1, { variant: 'step_handoff' })
        .find((entry) => entry.id === 'comms.47a.b1.alloy_handoff');
      if (handoff) this.bus.emit('comms:popup', {
        id: handoff.id, sender: handoff.sender, category: 'story', ttl: 8, persist: false,
        text: handoff.text,
      });
    }
    // FND-CONTENT-STORY-PAYS: Rook's part lands at the cinder_board step, not at the book's
    // end (the beat-advance grant in _advanceStory stays flag-guarded so Elroy never hands
    // it over twice).
    if (beat.beat === 2 && observed.stepId === 'cinder_board') {
      this._grantStoryPart(STORY_BEATS[2].reward.part, 'story:first_blood:cinder_board');
    }
    // §34.7 B1: the sealed manifest re-categorizes silent — the HUD does not notify, but
    // LOG notes it anyway, flatly. The recode is the visible lie the Scale 4 weigh answers.
    if (m.params && m.params.silentRecat === true) {
      this.bus.emit('comms:popup', {
        id: `b1_silent_recat_${m.id}`, sender: 'TYCHO MANIFEST', category: 'story', ttl: 8,
        persist: true,
        text: `MANIFEST RE-CODED: ${m.params.manifestName || 'SEALED ALLOYS'} → HOUSEHOLD MINERALS. LOGGED.`,
      });
      m.params.silentRecatDone = true;
    }
    // W-BOOKS-3-4: the book scenes land their canon consequences on completion —
    // the slag-core delivery arms the live-tether counter; maw and Foreman close their
    // legs; the B4 door operations file their receipts.
    const bookScene = m.params && m.params.bookScene;
    if (bookScene === 'variance_delivery') {
      story.flags.variance_delivered = true;
      story.flags.variance_seam_spikes = story.flags.variance_seam_spikes | 0;
      this.bus.emit('comms:popup', {
        id: `b3_variance_berth_${m.id}`, sender: 'SLATE', category: 'story', ttl: 9, persist: true,
        text: 'Core received at Ceres. The Furnace maw still blocks the reactor approach; land three hot-slag stuns, then drag it off the lane.',
      });
    } else if (bookScene === 'feed_the_maw') {
      story.flags.maw_fed = true;
      this.bus.emit('comms:popup', {
        id: `b3_maw_${m.id}`, sender: 'LANE TRAFFIC', category: 'story', ttl: 7, persist: true,
        text: hasMawReceiving(m) ? 'Ceres traffic has logged the Maw at the exterior receiver. It still drifts; keep clear. Next is the Foreman at Vesta Forge. Refuel at Ceres before departure.' : 'The maw leaves the reactor approach stunned and off the lane. It will den somewhere it can afford to be hungry.',
      });
    } else if (bookScene === 'foreman_feud') {
      story.flags.foreman_settled = true;
      const gift = this.registry?.get?.('runSession')?.fitStoryGrip?.(observed.stepId) || '';
      this.bus.emit('comms:popup', {
        id: `b3_foreman_${m.id}`, sender: 'YARD FEED', category: 'story', ttl: 7, persist: true,
        text: 'FOREMAN DOWN.' + gift + ' Next stop is Helios. Forge can repair your hull. Vesta’s Refuel Depot can fill the tank.',
      });
    } else if (bookScene === 'spine_break') {
      story.flags.spine_break_done = true;
      this.bus.emit('comms:popup', {
        id: `b4_spine_${m.id}`, sender: 'MERIDIAN TICKER', category: 'story', ttl: 7, persist: true,
        text: 'The spine holds. The board moves the price: your door keeps its entry. Coupler Head rating posted to your record.',
      });
    } else if (bookScene === 'too_perfect_pack') {
      const authored = isWeighingOperation(m), evidence = authored && weighingEvidence(m);
      if (!authored || evidence) story.flags.helix_unmasked = true;
      if (authored) story.flags.weighing_receipt = {
        version: 1, missionId: m.id, at: this.state.simTime || 0,
        outcome: evidence ? 'unmasked_and_cleared' : 'cleared_unverified',
        packId: evidence?.packId || null, exposedAt: evidence?.at ?? null,
      };
      this.bus.emit('comms:popup', {
        id: `b4_pack_${m.id}`, sender: 'IFF REGISTER', category: 'story', ttl: 10, persist: true,
        text: !authored
          ? 'IFF RESOLVES: HELIX PROVISIONING — NOT REACH. The pack was flawless; flawless is a signature too.'
          : evidence
            ? 'WEIR CLEARED. Three live transponders resolved to Helix before the fight. Concord keeps the registry evidence.'
            : 'WEIR CLEARED. The marked hulls are down; no live pack exposure was verified. Concord records the clearance, not an accusation.',
      });
    } else if (bookScene === 'barn_raising') {
      if (m.params?.frontierBarnRaisingVersion === 1 && m.params?.frontierReceipt?.version === 1) {
        story.flags.barn_raised = true;
        this.bus.emit('comms:popup', {
          id: `b4_barn_${m.id}`, sender: 'IO HOMESTEAD', category: 'story', ttl: 7, persist: true,
          text: 'The six marked modules are welded to the Io frame. The Nereid gate audit keeps its separate place on the board; this receipt belongs to the homestead crew.',
        });
      } else {
        // Existing saves may carry an accepted one-body tow from before the B4 versioned
        // worksite existed. Let that already accepted contract close the book, but never
        // fabricate a six-module Frontier receipt from its generic tow completion.
        story.flags.barn_raising_legacy_complete = true;
        this.bus.emit('comms:popup', {
          id: `b4_barn_legacy_${m.id}`, sender: 'IO HOMESTEAD', category: 'story', ttl: 7, persist: true,
          text: 'The earlier tow record is settled. No new six-module worksite receipt was filed; existing homesteads remain on the chart.',
        });
      }
    }
    if (!isBeatStepsComplete(this.state, beat.beat)) {
      // A mid-list contract settled — the beat stays open and the board may post the next
      // book job (or nothing, when world work is next).
      this._refreshEmbodiedStoryBoards();
      this._refreshNavigation({ forceStory: true, silent: true });
      return true;
    }
    this._advanceStory(beat, { skipCredits: true });
    return true;
  },

  /**
   * W-BOOKS-0-2 (§34.7): the Books 0–2 book-list world signals. The systems named on each
   * canonical step emit them — the skim scene, Kessler's scale pad, Understory gardens, the
   * furnace intake, Rook's booth, the encounter director — and missions records them into
   * the sidecar's ordered step log. When the last pending step of the current beat lands,
   * missions advances the live spine here; otherwise the board refreshes so the next book
   * contract (if any) can post.
   */
  _recordCampaignBookSignal(signal, p) {
    const story = this.state && this.state.story;
    if (!story) return false;
    const beat = STORY_BEATS[story.beatIndex];
    // W-BOOKS-3-4: beat 4 also records (the door's operation + the Nereid audit step).
    if (!beat || beat.beat < 0 || beat.beat > 4) return false;
    this._ensureCampaignSidecar();
    const res = recordBeatStep(this.state, signal, p || {}, this.state?.simTime || 0);
    if (!res || !res.ok) return false;
    if (res.stepsComplete === true && isBeatStepsComplete(this.state, beat.beat)) {
      this._advanceStory(beat, { skipCredits: beat.beat !== 0 });
      return true;
    }
    if (res.stepId) {
      this._refreshEmbodiedStoryBoards();
      this._refreshNavigation({ forceStory: true, silent: true });
      // The accepted ordered step, not a raw growth event or proximity, owns this
      // handback. Stored growth may be reconciled away from the garden on Continue.
      if (beat.beat === 1 && res.stepId === 'scale_4') {
        // Only the ordered Scale 4 variance receipt points Book 1 to its existing Ceres job.
        const handoff = commsForBeat(1, { variant: 'step_handoff' })[0];
        const { plateRead, trueRead } = res.receipt;
        const slip = Number.isFinite(plateRead) && Number.isFinite(trueRead)
          ? `Scale 4 · ${plateRead.toFixed(1)} t against ${trueRead.toFixed(1)} t stamped. ` : '';
        if (handoff) this.bus.emit('comms:popup', {
          id: handoff.id, sender: handoff.sender, category: 'story', ttl: 10, persist: true,
          text: slip + handoff.text,
        });
        // FND-CONTENT-STORY-PAYS: Kessler hands six frag charges with the furnace job
        // this weigh posts next — the charges are in ship stores before the brief asks.
        this._grantStoryFragCharges(6);
      } else if (beat.beat === 2 && res.stepId === 'compost') {
        this.bus.emit('comms:popup', {
          id: 'b2_compost_nest_handoff', sender: 'ROOK', category: 'story', ttl: 10, persist: true,
          text: 'Your garden growth is on the books. The paid 240t run is optional. Next: the Nest in the south radiation lane. Approach from the east; fight or withdraw alive.',
        });
      } else if (beat.beat === 2 && res.stepId === 'nest') {
        const receipt = nestOutcomeReceipt(this.state);
        const outcome = {
          carrier_down: 'The Nest carrier went down.',
          carrier_gutted: "The Nest carrier's launch couplings were breached.",
          nest_emptied: 'The Nest launched its last Wasp; both blast baffles were torn away.',
          carrier_escapes: 'Contact broke. The surviving carrier remains a Reach threat.',
        }[receipt?.outcome];
        if (!outcome) return true;
        const gift = this.registry?.get?.('runSession')?.fitStoryGrip?.(res.stepId) || '';
        const practice = gift && shedNestScrap(this.state, this.helpers) ? ' Try the loose plates east of the Nest.' : '';
        this.bus.emit('comms:popup', {
          id: 'b2_nest_registry_handoff', sender: 'ROOK', category: 'story', ttl: 10, persist: true,
          text: `${outcome}${gift}${practice} Tethys has the Registry Writ. Dock and read it; scan the named ship before choosing force or custody.`,
        });
      }
    }
    return true;
  },

  // =========================================================================================
  // W-CANON (§34.7 row 537) — THE SIX INTERLUDES AS QUIET SCENES.
  // The interludes in docs/worldbuilding/story/THE-STORYLINE.md are authored vignette
  // encounters (src/data/encounters/926–931, gates.externalOnly) that the day planner
  // never rolls. This stepper is their only caller: once the book cursor has crossed an
  // interlude's boundary and the player is in flight in the authored sector, it requests
  // the scene through encounterDirector.requestAuthoredEncounter — the same deterministic
  // authored-forcing seam the campaign already uses, not a parallel system. A scene that
  // aborts unseen retries; a scene the player stood in marks story.flags[def.flag] forever.
  // =========================================================================================

  // Presentation-only shadow: the sample's latch starts the escort on the live flight path.
  story_spawn_escort(state) {
    const mission = (state.missions?.active || []).find(m => m?.storyTag === CONTRACT_47A_B0_TAG && m.status === 'active');
    const tug = mission?.params?.blackLineTug;
    const finished = tug?.phase === 'won' || tug?.phase === 'lost';
    if (!mission || (!mission.params?.sampleRecovered && tug?.phase !== 'pulling' && !finished)) return;
    const player = state.entities?.get(state.playerId);
    if (!player?.pos) return;
    let escort = this._blackLineEscortId != null ? state.entities.get(this._blackLineEscortId) : null;
    if (this._blackLineEscortId != null && (!escort || escort.alive === false)) {
      this._blackLineEscortId = null;
      return;
    }
    if (!escort && finished) return;
    if (!escort) {
      const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: player.pos.x + 240, z: player.pos.z + 160 });
      spec.team = 2;
      spec.mass = (Number(player.mass) || Number(player.physicsBody?.mass) || 1) * 1.4;
      if (spec.physicsBody) spec.physicsBody.mass = spec.mass;
      spec.data.ai.passive = true;
      spec.data.ai.activity = { kind: 'escort', targetId: player.id };
      spec.data.weapons = [];
      spec.data.fittings = [];
      spec.data.appearance = { hullColor: '#11151c', accentColor: '#303a48', finish: 'satin', wear: 0, decalId: 'none' };
      spec.data.scanLabel = 'UNIDENTIFIED SHIP';
      escort = this.helpers?.spawnEntity?.(spec);
      if (!escort) return;
      this._blackLineEscortId = escort.id;
      this.bus.emit('comms:popup', { sender: 'LANE TRAFFIC', category: 'story', ttl: 7,
        text: 'Unidentified ship on your line. It is keeping its distance.' });
      this._refreshTrackedMissionNav(mission);
    }
    const sample = this._contract47aSampleBody(mission);
    const previousPhase = tug?.phase;
    const phase = this._stepBlackLineTug(state, mission, escort, player, sample);
    if (phase === 'pulling' && previousPhase !== phase) this._refreshTrackedMissionNav(mission);
    if ((phase === 'won' || phase === 'lost') && !mission.params.skimResolved) {
      state.story.flags = state.story.flags || {};
      state.story.flags.contract_47a_tug_outcome = phase;
      if (phase === 'lost') {
        if (sample) this.helpers?.removeEntity?.(sample.id);
        mission.params.sampleRecovered = false;
        mission.objectiveProgress = 0;
        mission.title = '47-A · Report the loss at Helios';
        mission.brief = 'The black ship escaped with the sample. Report at Helios for 60% pay and the Ceres recovery ticket.';
      }
      this._resolveContract47aSkim(mission, 'lane');
      this._refreshTrackedMissionNav(mission);
      this.bus.emit('mission:updated', { missionId: mission.id });
    }
    if (phase === 'won' || phase === 'lost') {
      if ((Number(state.simTime) || 0) - tug.finishedAt >= 3) {
        this.helpers?.removeEntity?.(this._blackLineEscortId);
        this._blackLineEscortId = null;
      } else {
        const dx = escort.pos.x - player.pos.x, dz = escort.pos.z - player.pos.z;
        const length = Math.hypot(dx, dz) || 1;
        steerIntentToward(escort, escort.pos.x + dx / length * 400, escort.pos.z + dz / length * 400, 20);
      }
      return;
    }
    if (sample && phase === 'approaching') {
      steerIntentToward(escort, sample.pos.x, sample.pos.z, 100);
      return;
    }
    if (sample && phase === 'pulling') {
      const dx = escort.pos.x - sample.pos.x, dz = escort.pos.z - sample.pos.z;
      const length = Math.hypot(dx, dz) || 1;
      steerIntentToward(escort, escort.pos.x + dx / length * 400, escort.pos.z + dz / length * 400, 20);
      return;
    }
    const angle = player.rot || 0;
    steerIntentToward(escort, player.pos.x - Math.cos(angle) * 200 - Math.sin(angle) * 150,
      player.pos.z - Math.sin(angle) * 200 + Math.cos(angle) * 150, 45);
  },

  _stepCampaign47aInterludes(state) {
    this.story_spawn_escort(state);
    const story = state && state.story;
    if (!story || !Array.isArray(CAMPAIGN_INTERLUDES)) return false;
    const now = state.simTime || 0;
    // A deadline beyond its full window belongs to the clock before a rewind.
    if (now < this._interludeScanAt && this._interludeScanAt - now <= INTERLUDE_SCAN_S) return false;
    this._interludeScanAt = now + INTERLUDE_SCAN_S;
    const director = this.registry && this.registry.get && this.registry.get('encounterDirector');
    if (!director || typeof director.requestAuthoredEncounter !== 'function') return false;
    // The quiet stage holds one interlude at a time — but lane violence never blocks a
    // log object: it waits off to the side for the pilot to come read it, and a cadence
    // backstop or ambient scene must not starve the route's owed quiet.
    const dirState = state.encounterDirector;
    if (dirState && dirState.live) {
      for (const liveId of Object.keys(dirState.live)) {
        if (liveId.startsWith(CAMPAIGN_INTERLUDE_ENCOUNTER_PREFIX)) return false;
      }
    }
    const sectorId = state.world && state.world.currentSectorId;
    if (!sectorId) return false;
    const player = state.entities && state.playerId != null ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos) return false;
    this._interludeRetryAt = this._interludeRetryAt || {};
    for (const def of CAMPAIGN_INTERLUDES) {
      const eligible = interludeEligible(state, def);
      if (!eligible.ok) continue;
      // The scene lands beside the authored station when the pilot is in its home
      // sector; otherwise it rides the lane a quiet distance off the player's bow —
      // the log object is lane furniture, and the lane is wherever the pilot is.
      let anchor = null;
      if (!eligible.roaming && def.stationId) {
        const station = this._liveStation(def.stationId);
        if (station && station.pos && eligible.ok) {
          anchor = { x: station.pos.x + def.anchorOffset.x, z: station.pos.z + def.anchorOffset.z };
        }
      }
      if (!anchor) anchor = { x: player.pos.x + def.anchorOffset.x, z: player.pos.z + def.anchorOffset.z };
      const requestAt = this._interludeRetryAt[def.id] || 0;
      if (now < requestAt && requestAt - now <= INTERLUDE_RETRY_S) continue;
      const res = director.requestAuthoredEncounter({
        shapeId: def.shapeId,
        encounterId: `${CAMPAIGN_INTERLUDE_ENCOUNTER_PREFIX}${def.id}`,
        sectorId,
        anchor,
        zoneType: 'trade_lane',
        zoneName: 'INTERLUDE',
        force: true,
        data: { interlude: def.id, citation: def.citation },
      });
      if (!res || !res.ok) {
        this._interludeRetryAt[def.id] = now + INTERLUDE_RETRY_S;
        continue;
      }
      if (res.reused !== true) {
        this.bus.emit('comms:popup', {
          id: `interlude_ping_${def.id}`,
          sender: 'LANE RECORD',
          category: 'story',
          ttl: 9,
          persist: true,
          text: `Something quiet broadcasts off the lane. ${def.citation ? `[${def.citation.split('·')[1] ? def.citation.split('·')[1].trim() : def.citation}]` : ''}`.trim(),
        });
      }
      return true; // one quiet scene at a time — the stage stays empty until this one closes
    }
    return false;
  },

  /** Durable receipt: standing in the scene marks the story flag + the sidecar ledger.
   *  Aborted resolutions (the pilot burned past, the prop died) mark nothing — the
   *  scene stays owed and the stepper re-requests it on a later quiet pass. */
  _observeCampaign47aInterludeResolved(p) {
    const def = p && p.encounterId ? interludeByEncounterId(p.encounterId) : null;
    if (!def) return false;
    const outcome = String(p.outcome || '');
    if (outcome.startsWith('aborted')) return false;
    if (interludeSeen(this.state, def)) return true;
    const story = this.state.story;
    if (!story) return false;
    story.flags = story.flags || {};
    story.flags[def.flag] = true;
    this._ensureCampaignSidecar();
    const own = ensureCampaign47aState(this.state);
    const simTime = this.state.simTime || 0;
    pushChoiceLog(own, {
      kind: 'campaign_interlude',
      id: def.id,
      encounterId: p.encounterId,
      outcome,
      sectorId: p.sectorId || null,
      citation: def.citation,
    }, simTime);
    pushCampaignHistory(own, {
      kind: 'campaign_interlude_seen',
      id: def.id,
      outcome,
      citation: def.citation,
    }, simTime);
    return true;
  },

  // =========================================================================================
  // Book Zero's Skim resolves at delivery, before the ordered dock story step.
  // The sample is a physical tow, so latching it is not yet recovery.
  /** The Skim resolves inline when the player reaches the Pit. Runs
   *  before the dock story trigger so the ordered 'skim' step lands before 'dock'. A dock
   *  before the mine step is recorded (no sample aboard, or an inconsistent save) must not
   *  latch the skim: the recorder would reject the out-of-order signal and the step could
   *  never be landed later. */
  _resolveContract47aSkimForDock(stationId) {
    const m = (this.state.missions.active || []).find((row) => row
      && row.storyTag === CONTRACT_47A_B0_TAG
      && row.params && row.params.sampleRecovered === true
      && row.params.skimResolved !== true
      && row.destStationId === stationId) || null;
    if (!m) return false;
    const sample = this._contract47aSampleBody(m);
    const tether = this.state.player?.tether;
    const towing = sample && tether?.active && tether.targetId === sample.id;
    const legacyCargo = Number(this.state.player?.cargo?.items?.[CONTRACT_47A_SAMPLE_ID]) > 0;
    if (!towing && !legacyCargo) return false;
    const status = getBeatStepStatus(this.state, 0);
    let mineDone = !!(status && (status.steps || []).some((s) => s.id === 'mine' && s.done));
    if (!mineDone) {
      // A save written by an older build can carry `sampleRecovered: true` without the sidecar's
      // mine step. The physical sample aboard IS proof the mine happened; backfill the ordered
      // step before the guard so the dock cannot consume the sample and leave the spine at 0.
      const backfill = recordBeatStep(this.state, 'mining:yield', {
        missionId: m.id,
        commodityId: CONTRACT_47A_SAMPLE_ID,
        qty: 1,
        sampleRecovered: true,
        source: 'save_backfill',
      }, this.state?.simTime || 0);
      mineDone = !!(backfill && backfill.ok);
    }
    if (!mineDone) return false;
    const tug = m.params.blackLineTug;
    if (towing && tug && tug.phase !== 'won' && tug.phase !== 'lost') {
      const escort = this.state.entities?.get(this._blackLineEscortId);
      const player = this.state.entities?.get(this.state.playerId);
      const line = this.state.combat?.attachments?.byId?.[tug.lineId];
      if (escort && line?.state === 'active') applyCounterplayPhysical({
        ctx: { state: this.state, bus: this.bus, helpers: this.helpers, registry: this.registry },
        entity: escort, decision: { verb: { kind: 'cut', attachmentId: tug.lineId } },
      });
      tug.phase = 'won';
      tug.finishedAt = Number(this.state.simTime) || 0;
      this.state.story.flags = this.state.story.flags || {};
      this.state.story.flags.contract_47a_tug_outcome = 'won';
      this.bus.emit('tug:won', { missionId: m.id, playerId: player?.id, escortId: escort?.id, targetId: sample.id });
    }
    if (this._blackLineEscortId != null) {
      this.helpers?.removeEntity?.(this._blackLineEscortId);
      this._blackLineEscortId = null;
    }
    return this._resolveContract47aSkim(m, 'dock');
  },

  _resolveContract47aSkim(m, where) {
    if (!m || (m.params && m.params.skimResolved === true)) return false;
    m.params.skimResolved = true;
    m.params.skimMassT = CONTRACT_47A_SKIM_MASS_T;
    m.params.skimWhere = where;
    const story = this.state.story;
    story.flags = story.flags || {};
    story.flags.contract_47a_skimmed = true;
    const outcome = m.params.blackLineTug?.phase;
    // The ticket carries the pay now: a lost tug settles at the same 60% the
    // completion receipt displays (CONTRACT_47A_REWARD_CR * 0.6).
    if (outcome === 'lost') m.reward_cr = Math.round(CONTRACT_47A_REWARD_CR * 0.6);
    const salvageWreckCount = outcome ? 0 : this._spawnContract47aSkimWrecks(m, where);
    // The sample has reached the berth; the strain reading gives its recovered mass.
    this.bus.emit('comms:popup', {
      id: 'b0_skim_killfeed', sender: 'LANE TRAFFIC', category: 'story', ttl: 10, persist: true,
      text: outcome === 'lost' ? 'The black ship took the sample. Its trail leads back to Helios.' : 'The 47-A sample is yours. Return to Helios.',
    });
    this.bus.emit('comms:popup', {
      id: 'b0_skim_strain', sender: 'LINE STRAIN', category: 'story', ttl: 9, persist: true,
      text: outcome === 'lost' ? 'Sample lost: 12.4 t. Return to Helios for the lead.' : 'Recovered sample: 12.4 t on the line.',
    });
    const salvageCue = salvageWreckCount > 0
      ? ` ${counted(salvageWreckCount, 'wreck', 'wrecks')} ${where === 'lane' ? 'ahead' : 'nearby'} to salvage, 1 alloy${salvageWreckCount === 1 ? '' : ' each'}.`
      : '';
    this.bus.emit('toast', {
      text: outcome === 'lost' ? 'The black ship took the sample. Return to Helios for the lead.' : `The 47-A sample was recovered.${salvageCue}`, 
      kind: 'warn', ttl: 7,
    });
    this.bus.emit('story:skimResolved', {
      missionId: m.id, massT: CONTRACT_47A_SKIM_MASS_T, where,
      sectorId: this.state.world && this.state.world.currentSectorId || null,
    });
    return true;
  },

  /** The station a docked hull is alongside: the one the UI names, else the nearest station body.
   *  Used to keep the dock-variant Skim casualties outside the station's own hull. */
  _nearestStationTo(pos) {
    const state = this.state;
    if (!pos || !state) return null;
    const dockedId = state.ui && state.ui.dockedStationId;
    const byStationId = state.entityIndex && state.entityIndex.byStationId;
    if (dockedId && byStationId && typeof byStationId.get === 'function') {
      const named = byStationId.get(dockedId);
      if (named && named.alive !== false && named.type === 'station' && named.pos) return named;
    }
    let best = null;
    let bestD = Infinity;
    const stations = queryLane(state, 'stations', this._nearestStationScratch || (this._nearestStationScratch = []), 'map');
    for (let i = 0; i < stations.length; i++) {
      const entity = stations[i];
      if (!entity || entity.alive === false || entity.type !== 'station' || !entity.pos) continue;
      if (dockedId && !(entity.data && entity.data.stationId === dockedId)) continue;
      const d = Math.hypot(entity.pos.x - pos.x, entity.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = entity; }
    }
    stations.length = 0;
    return best;
  },

  /** The ambush site's receipt: the escort wrecks and the cargo drone stay behind as
   *  salvageable hulls (§34.7 — "the ambush site keeps its escort wrecks"). Deterministic
   *  offsets from the meta seed + mission id — no wall clock, no Math.random. */
  /** Returns the count of unique, live, map-and-list-backed one-alloy wrecks. A failed
   *  prop spawn is isolated so it cannot strand the already-latched story receipt. */
  _spawnContract47aSkimWrecks(m, where = 'lane') {
    const state = this.state;
    const entities = state && state.entities;
    if (!this.helpers || typeof this.helpers.spawnEntity !== 'function'
      || !entities || typeof entities.values !== 'function' || typeof entities.get !== 'function') return 0;
    const player = state.playerId != null ? entities.get(state.playerId) : null;
    if (!player || !player.pos) return 0;
    const seed = (state.meta && state.meta.seed) >>> 0;
    const sectorId = state.world && state.world.currentSectorId || null;
    // In front of the pilot, not around them: the fan opens along the ship's travel (its nose when
    // it is still). The flight camera shows about 64 m ahead at rest and more at speed, so the
    // three sit 44-93 m ahead and 27-61 m either side of the flight line (seen, and never in the
    // ship's path). It used to be a ring 140-210 m out at seeded bearings, so the Skim usually
    // landed off screen and read as a line of all-caps text.
    //
    // That close fan is only honest in the LANE variant, where the ship is in open space. In the
    // DOCK variant the hull is berthed at the station, so the same fan put three 40,000-mass
    // wrecks inside a size-L hub's own hull (its proxy reaches ~0.9 of a 90 m dock radius). The
    // dock variant keeps the old outward ring instead: the wrecks are casualties left around the
    // berth, at a range that clears the station whatever hull it is.
    const docked = where === 'dock';
    const vx = Number(player.vel && player.vel.x) || 0;
    const vz = Number(player.vel && player.vel.z) || 0;
    const heading = Math.hypot(vx, vz) > 5 ? Math.atan2(vz, vx) : (Number.isFinite(player.rot) ? player.rot : 0);
    const rows = [
      { name: 'ESCORT-01', label: 'Escort wreck — lane casualty', r: 60, ringR: 140, spread: -0.65 },
      { name: 'ESCORT-02', label: 'Escort wreck — lane casualty', r: 75, ringR: 175, spread: 0.6 },
      { name: 'CARGO DRONE 03', label: 'Cargo drone wreck — cargo gone', r: 80, ringR: 210, spread: 0.45 },
    ];
    const blast = !docked && this.bus && typeof this.bus.emit === 'function';
    // The berth a dock-variant Skim leaves its casualties around: the station the ship is berthed
    // at, else the nearest one. Its hull extent (proxy reach, or its authored dock radius when the
    // resolved proxy is a smaller measured skin) plus a margin is the ring's floor.
    const dockStation = docked ? this._nearestStationTo(player.pos) : null;
    let dockClearR = 0;
    if (dockStation) {
      // A body with no resolved proxy (a station from an older save, or an encounter body) must
      // not throw here: the Skim is already latched as resolved before the spawn, so a throw would
      // consume it with no wrecks and no receipt. Fall back to the authored radii.
      const manifest = resolveCollisionProxyManifest(dockStation);
      const hullR = Math.max(
        manifest ? proxyOuterRadiusWu(manifest, dockStation) : 0,
        Number(dockStation.data && dockStation.data.dockRadius) || 0,
        Number(dockStation.radius) || 0,
      );
      dockClearR = hullR + 60;
    }
    const ringCentre = dockStation ? dockStation.pos : player.pos;
    const hasLiveWreck = (row) => {
      const label = `${row.name} — WRECK`;
      const wrecks = queryLane(state, 'wrecks', this._skimWreckScratch || (this._skimWreckScratch = []), 'map');
      for (let i = 0; i < wrecks.length; i++) {
        const entity = wrecks[i];
        if (!entity || entity.alive === false || entity.type !== 'wreck'
          || entities.get(entity.id) !== entity
          || entityListPosition(state.entityList, entity) < 0) continue;
        const data = entity.data;
        if (data && data.contract47aSkim === true && data.scanLabel === label
          && data.salvagePool && Number(data.salvagePool.cmdty_alloys) === 1) {
          wrecks.length = 0;
          return true;
        }
      }
      wrecks.length = 0;
      return false;
    };
    rows.forEach((row, idx) => {
      // An uncertain prior spawn must not mint another copy of the same one-alloy wreck.
      if (hasLiveWreck(row)) return;
      let angle;
      let dist;
      let from;
      if (docked) {
        // A seeded bearing around the berth station, outside its own hull: a casualty ring off the
        // dock, never the three blasts the lane variant plays in front of a moving ship.
        angle = ((hash32(seed, 4747, idx) % 360) * Math.PI) / 180;
        dist = Math.max(row.ringR + (hash32(seed, 4751, idx) % 30), dockClearR);
        from = ringCentre;
      } else {
        angle = heading + row.spread + (((hash32(seed, 4747, idx) % 21) - 10) / 100);
        dist = row.r + (hash32(seed, 4751, idx) % 20);
        from = player.pos;
      }
      const at = { x: from.x + Math.cos(angle) * dist, z: from.z + Math.sin(angle) * dist };
      // The kill itself, where the wreck will lie (a presentation receipt: no damage, no owner).
      if (blast) this.bus.emit('environment:detonated', { pos: { x: at.x, z: at.z }, radius: 22, source: 'campaign47aSkim' });
      try {
        this.helpers.spawnEntity({
          type: 'wreck',
          pos: at,
          vel: { x: 0, z: 0 },
          radius: 9, mass: 40000, hull: 1, hullMax: 1,
          homeSectorId: sectorId,
          flags: { persistent: true },
          data: {
            homeSectorId: sectorId,
            parentType: 'ship',
            wreckClass: 'battlefield',
            wreckClassLabel: row.label,
            persistenceOwner: 'campaign47aSkim',
            contract47aSkim: true,
            salvagePool: { cmdty_alloys: 1 },
            salvageTimeLeft: 60,
            scanLabel: `${row.name} — WRECK`,
            killedAt: state.simTime || 0,
          },
        });
      } catch (_) {
        // A wreck failure must not suppress the already-latched story receipt or later wrecks.
      }
    });
    return rows.filter(hasLiveWreck).length;
  },

  /** B5 branch-chain progress: completing a branch mission ticks chainProgress toward the goal. */
  _advanceStoryChain(m) {
    const story = this.state.story;
    const beat = STORY_BEATS[story.beatIndex];
    if (!beat || beat.beat !== 5 || !story.branch) return;
    const wantType = BRANCH_CHAIN_TYPE[story.branch];
    const wantCount = BRANCH_CHAIN_COUNT[story.branch];
    const expectedTag = `campaign47a:b5:${story.branch}:`;
    const route = getEmbodiedLocation(5, story.branch);
    // Exact-route compatibility keeps pre-tag Continue missions viable without restoring the old
    // type-only shortcut: faction, origin, and destination must all match the authored leg.
    const legacyExactRoute = !m.storyTag && route
      && m.factionId === BRANCH_FACTION[story.branch]
      && m.stationId === route.stationId
      && m.destStationId === route.destStationId
      && m.destSectorId === route.destSectorId;
    if (m.type !== wantType || !(m.storyTag && m.storyTag.startsWith(expectedTag)) && !legacyExactRoute) return;
    const nextProgress = (story.chainProgress || 0) + 1;
    // Gate canonical chain progress through the sidecar failure/recovery state first.
    // The sidecar still never advances the live cursor or grants a reward.
    this._ensureCampaignSidecar();
    const observed = recordBeatStep(this.state, 'mission:completed', {
      missionType: m.type,
      branch: story.branch,
      chainProgress: nextProgress,
      physicalVerb: m.params && m.params.physicalVerb || null,
    }, this.state.simTime || 0);
    if (!observed || !observed.ok) return;
    story.chainProgress = nextProgress;
    if (story.chainProgress >= wantCount) {
      story.flags = story.flags || {};
      story.flags.proving_ground_complete = true;
      // The live route has no outcome token — the branch door carries its flavour.
      const outcomeKey = campaign47aOutcomeKey(this.state);
      story.flags.proving_ground_variant = outcomeKey === 'custody' && story.branch === 'patrol'
        ? 'custody_patrol'
        : outcomeKey === 'force' && story.branch === 'traders'
          ? 'force_manifest'
          : `legacy_${story.branch}`;
      story.chainProgress = 0;
      this._advanceStory(beat);
    }
    else {
      this._refreshEmbodiedStoryBoards();
      this._refreshNavigation({ forceStory: true, silent: true });
      this.bus.emit('toast', { text: `Proving Ground: ${story.chainProgress}/${wantCount}`, kind: 'info', ttl: 3 });
    }
  },

  /** B4: accepting a live intro commits the stake; live player routes settle on completion. */
  _maybeSetBranch(inst) {
    const story = this.state.story;
    const beat = STORY_BEATS[story.beatIndex];
    if (!beat || beat.beat !== 4 || story.branch) return;
    if (!isStoryBranchIntroOffer(inst, this.state)) return;
    const branch = inst.storyBranch || Object.keys(BRANCH_FACTION).find((b) => BRANCH_FACTION[b] === inst.factionId);
    if (!branch || BRANCH_FACTION[branch] !== inst.factionId || !BRANCH_INTRO_BY_BRANCH.has(branch)) return;
    // PQ-032.02: only an outcome-pinned save is locked to the one stake door. The live
    // route earns its branch by actually finishing whichever introduction it chose;
    // legacy saves keep the instant settle.
    const kind = campaign47aRouteKind(this.state);
    const stake = kind === 'pinned' ? getPickSideStake(story.flags && story.flags.elroy_outcome) : null;
    if (stake && (branch !== stake.branch || inst.factionId !== stake.factionId || inst.type !== stake.type)) return;
    // Sidecar observes/gates the live intro accept before canonical branch/reward mutation.
    this._ensureCampaignSidecar();
    const observed = recordBeatStep(this.state, 'mission:accepted', {
      storyTag: STORY_BRANCH_INTRO_TAG,
      type: inst.type,
      factionId: inst.factionId,
      branch,
      storyBranch: branch,
      physicalVerb: inst.params && inst.params.physicalVerb || null,
    }, this.state.simTime || 0);
    // W-BOOKS-3-4: the intro step is the only gate here — the door's operation stays
    // pending behind it, so isBeatStepsComplete(4) is intentionally NOT the check.
    if (!observed || !observed.ok || observed.stepId !== 'branch_intro_accept') return;
    inst.storyTag = STORY_BRANCH_INTRO_TAG;
    inst.storyBranch = branch;
    if (kind === 'legacy') {
      this._settleContract47aB4Branch(inst, branch, true);
      return;
    }
    story.flags = story.flags || {};
    story.flags.pick_a_side_pending = branch;
    story.flags.pick_a_side_stake = stake ? stake.id : `intro_${branch}`;
    inst.storyStake = story.flags.pick_a_side_stake;
    this._sayStoryLine('Contract accepted. Complete it before the branch settles.', 6);
  },

  _completeContract47aB4Intro(m) {
    const story = this.state && this.state.story;
    if (!story || story.beatIndex !== 4 || story.branch || !m) return false;
    if (m.storyTag !== STORY_BRANCH_INTRO_TAG || !m.storyBranch) return false;
    if (!story.flags || story.flags.pick_a_side_pending !== m.storyBranch) return false;
    return this._settleContract47aB4Branch(m, m.storyBranch, false);
  },

  _settleContract47aB4Branch(m, branch, legacy) {
    const story = this.state && this.state.story;
    const beat = story && STORY_BEATS[story.beatIndex];
    if (!beat || beat.beat !== 4 || story.branch) return false;
    if (!branch || BRANCH_FACTION[branch] !== m.factionId || !BRANCH_INTRO_BY_BRANCH.has(branch)) return false;
    if (!legacy && (!story.flags || story.flags.pick_a_side_pending !== branch)) return false;
    story.branch = branch;
    story.flags = story.flags || {};
    delete story.flags.pick_a_side_pending;
    if (!story.flags.pick_a_side_stake) {
      story.flags.pick_a_side_stake = story.flags.elroy_outcome
        ? getPickSideStake(story.flags.elroy_outcome).id
        : `intro_${branch}`;
    }
    // B4 reward: chosen faction +15, opposing -10 through canonical faction intents.
    this.bus.emit('faction:repDelta', { factionId: m.factionId, delta: 15, reason: 'story_branch' });
    const opposing = branch === 'patrol' ? 'faction_free' : (branch === 'free' ? 'faction_scn' : 'faction_dmc');
    this.bus.emit('faction:repDelta', { factionId: opposing, delta: -10, reason: 'story_branch_opposing' });
    if (legacy) {
      // Pre-operation saves settle the whole book at the door. Fill the step log so the
      // sidecar reads the played verb — then keep the old instant advance.
      completeBeatStepsForLegacy(this.state, 4, this.state.simTime || 0, 'legacy:branch_intro', {
        physicalVerb: m.params && m.params.physicalVerb || null,
        completionMethod: m.params && m.params.completionMethod || null,
      });
      this._advanceStory(beat);
      return true;
    }
    // W-BOOKS-3-4 (§34.7 Book 4): the door is settled, the book is not — the door's own
    // operation (Spine Break / the Weighing / Barn Raising) posts next and the book
    // closes on its completion through _advanceEmbodiedStoryMission.
    this._refreshEmbodiedStoryBoards();
    this._refreshNavigation({ forceStory: true, silent: true });
    this._sayStoryLine('The door is yours. Its operation is on the board.', 6);
    return true;
  },

  _completeContract47aB7Operation(m) {
    const story = this.state && this.state.story;
    const beat = story && STORY_BEATS[story.beatIndex];
    if (!beat || beat.beat !== 7 || !m || story.flags && story.flags.deep_reach_operation_complete) return false;
    if (!String(m.storyTag || '').startsWith('campaign47a:b7:')) return false;
    const assetId = m.params && m.params.assetId;
    if (!assetId || !story.flags || assetId !== story.flags.empire_seed_asset_id) return false;
    const op = getDeepReachOperation(campaign47aOutcomeKey(this.state), story.branch);
    if (m.storyOperation !== op.id || m.type !== op.type) return false;
    story.flags.deep_reach_operation_complete = true;
    story.flags.deep_reach_variant = op.id;
    story.flags.deep_reach_asset_id = assetId;
    this._advanceStory(beat);
    return true;
  },

  /** Credit / net-worth gated beats: show a hint while unmet, advance once met (never hard-block). */
  _checkStoryGates() {
    const story = this.state.story;
    const beat = STORY_BEATS[story.beatIndex];
    if (!beat) return;
    const credits = this.state.player.credits | 0;
    if (beat.beat === 7) {
      // PQ-032.02: the net-worth/rep gate is the LEGACY endgame. A live-route save reaches
      // the ending through the authored Deep Reach operation, not the old soft lock.
      if (campaign47aRouteKind(this.state) !== 'legacy') return;
      // North star: 100k net worth AND rep>=50 with chosen faction.
      const netWorth = this._netWorth();
      const facRep = story.branch ? this._repOf(BRANCH_FACTION[story.branch]) : this._maxRep();
      if (netWorth >= 100000 && facRep >= 50) this._advanceStory(beat);
    }
    // B3 (long tow) advances through _advanceEmbodiedStoryMission. B6 (deploy asset) still uses
    // the discrete asset_deployed trigger. The precredits is only a soft hint (handled at advance).
  },

  /**
   * Story-beat part grant (FND-CONTENT-STORY-PAYS): the set in src/data/storyParts.js picks a
   * part for the hull in use, ships issues it (and fits it, for a set that says so) once per
   * save, and the discovery plate names it with one line from the giver.
   */
  _grantStoryPart(setId, reason) {
    const story = this.state && this.state.story;
    const set = STORY_PARTS[setId];
    if (!story || !set) return false;
    story.flags = story.flags || {};
    const grantFlag = `story_part_${set.id}`;
    // An older save was paid a fixed part at this beat: it keeps that and is not paid again.
    if (story.flags[grantFlag] || story.flags[`part_granted_${set.legacyDefId}`]) return false;
    const ships = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('ships') : null;
    const ship = activeOwnedShip(this.state);
    const rows = storyPartRows(set, ship && ship.defId);
    const part = (ships ? rows.find((row) => ships.canIssuePart(row.defId)) : null) || rows[0];
    if (!part) return false;
    let issued = { fitted: false, displacedName: null };
    if (ships) {
      issued = ships.issuePart({ defId: part.defId, reason, giver: set.giver,
        fit: set.fit, replaces: part.replaces });
      if (!issued) return false;
    } else {
      this.bus.emit('ships:grantModule', { defId: part.defId, reason });
    }
    story.flags[grantFlag] = part.defId;
    const note = !issued.fitted ? 'Saved in Shipworks. Choose a slot to fit it.'
      : issued.displacedName ? `Fitted. ${issued.displacedName} is safe in Shipworks.` : 'Fitted.';
    this.bus.emit('story:partGranted', { defId: part.defId, giver: set.giver, line: part.line, note, reason });
    return true;
  },

  /** Kessler's six frag charges with the Book 1 furnace detail (FND-CONTENT-STORY-PAYS):
   *  hangar stock on the bomb rack's own bag, once per save. */
  _grantStoryFragCharges(qty = 6) {
    const story = this.state && this.state.story;
    if (!story) return false;
    story.flags = story.flags || {};
    if (story.flags.frag_charges_book1) return false;
    const n = Math.max(0, Math.floor(Number(qty)) || 0);
    if (!n) return false;
    const bombsState = (this.state.bombs ||= {});
    if (!bombsState.stock || typeof bombsState.stock !== 'object' || Array.isArray(bombsState.stock)) {
      bombsState.stock = {};
    }
    bombsState.stock.bomb_frag = (Math.floor(Number(bombsState.stock.bomb_frag)) || 0) + n;
    story.flags.frag_charges_book1 = true;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('bombs:stockChanged', { payloadId: 'bomb_frag', stock: bombsState.stock.bomb_frag, delta: n });
      this.bus.emit('comms:popup', {
        id: 'b1_frag_charges', sender: 'KESSLER', category: 'story', ttl: 9, persist: true,
        text: 'Six frag charges in ship stores. Load them in Shipworks.',
      });
    }
    return true;
  },

  _advanceStory(beat, options = {}) {
    const story = this.state.story;
    if (story.beatIndex !== beat.beat) return; // already advanced
    if (beat.next == null && story.flags?.[`beat_${beat.beat}_done`]) return;
    const fromIndex = story.beatIndex;
    // Grant beat reward (credits + rep + research + unlock flag).
    if (beat.reward) {
      // Beat 0 pays on the ticket itself now (reward_cr = CONTRACT_47A_REWARD_CR
      // at install; the tug-lost 60% scales there too). Posting the story
      // grant as well paid the first job twice. Its pay line posts when the ticket
      // settles (_advanceEmbodiedStoryMission).
      if (beat.reward.credits && !options.skipCredits && beat.beat !== 0) {
        this.bus.emit('economy:grantCredits', { amount: beat.reward.credits, reason: `story:${beat.id}` });
      }
      if (beat.reward.rp && !options.skipCredits) {
        // Missions is the sole positive RP writer — beat 0's field sample is the tutorial's
        // first research income (PQ-155 follow-on: closes the first-upgrade canyon).
        const rp = Math.max(0, Math.round(Number(beat.reward.rp) || 0));
        if (rp > 0) {
          this.state.player.researchPoints = (this.state.player.researchPoints || 0) + rp;
          this.bus.emit('research:pointsChanged', {
            researchPoints: this.state.player.researchPoints,
            source: `story:${beat.id}`,
            granted: rp,
          });
        }
      }
      if (beat.reward.rep) {
        const rep = beat.reward.rep;
        if (rep.faction) {
          const fac = rep.faction === 'home' ? HOME_FACTION : rep.faction;
          this.bus.emit('faction:repDelta', { factionId: fac, delta: rep.amount || 0, reason: `story:${beat.id}` });
        }
        // (B4's chosen/opposing handled in _maybeSetBranch so it isn't double-applied here.)
      }
      if (beat.reward.part) this._grantStoryPart(beat.reward.part, `story:${beat.id}`);
    }
    story.flags[`beat_${beat.beat}_done`] = true;
    const toIndex = beat.next != null ? beat.next : story.beatIndex; // null next → stay (sandbox)
    story.beatIndex = beat.next != null ? beat.next : story.beatIndex;
    if (beat.next == null) story.flags.endgame = true;

    this.bus.emit('story:beatAdvanced', { fromIndex, toIndex, branch: story.branch || undefined });
    if (toIndex === 4) this._refreshStoryBranchIntroBoards();
    this._refreshEmbodiedStoryBoards();
    // Sidecar observes canonical advance (clears fail context for new beat; never writes rewards).
    this._syncCampaignSidecarAfterAdvance();
    // Direction toast: tell the player what the NEW current beat wants.
    // NOTE: the sandbox fallback (past B7) deliberately does NOT grant a title. Per
    // ENDGAME-B7-REDESIGN.md, "None of these choices is rewarded with a title." The story system
    // (src/systems/story.js) presents the five endgame choices on the B7 gate; this line is only the
    // spine's terminal state, kept neutral so the endgame overlay owns the disposition.
    const nextBeat = STORY_BEATS[story.beatIndex];
    this._refreshNavigation({ forceStory: true, silent: true });
    const dir = (nextBeat && story.beatIndex !== fromIndex) ? BEAT_HINT[nextBeat.beat] : 'The contracts continue. The count never ends.';
    // W1 Journey framing: an act turn opens the act by name, once, on the beat where it turns.
    // Past the spine (sandbox fallback) no act exists and the line stays neutral as before.
    const fromAct = journeyActForBeat(fromIndex);
    const toAct = journeyActForBeat(story.beatIndex);
    // Carry the previous act's unresolved canon line into the turn so the new act does not arrive
    // as a bare heading. The act table arranges existing graffiti; it does not author a new hook.
    const actLine = (fromAct && toAct && fromAct.num !== toAct.num)
      ? `${localizeText(journeyActLabel(toAct))}. ${localizeText(fromAct.line || '')} ` : '';
    if (fromAct && toAct && fromAct.num !== toAct.num) this._announceJourneyAct(toAct);
    if (dir) this._sayStoryLine(actLine + localizeText(dir), actLine ? 8 : 6);
    this.bus.emit('mission:updated', { missionId: null });
  },

  /**
   * W1 Journey: the act line needs a surface that survives a dock modal, an Adventure-side comms
   * gate, a feed eviction and a save/load. The durable destination is `state.story.journeyActs`
   * (the Codex, Journal and HUD all read the beat from the same state); the `comms:popup` is the
   * immediate receipt. The moved flag is only set AFTER that durable record exists, so a dropped
   * popup can never suppress the act forever.
   */
  _announceJourneyAct(act) {
    if (!act) return false;
    const story = this.state && this.state.story;
    if (!story) return false;
    const record = journeyActRecord(story);
    if (!record) return false;
    // History is append-only and complete through the live beat: a jumped beat still knows the
    // acts it passed rather than claiming the player skipped straight from I to IV.
    for (const row of journeyActsThroughBeat(story.beatIndex)) {
      if (!record.seen.includes(row.num)) record.seen.push(row.num);
    }
    if (!record.seen.includes(act.num)) record.seen.push(act.num);
    record.current = act.num;
    story.flags = story.flags || {};
    const key = `journey_act_${act.num}_announced`;
    if (story.flags[key]) return false;
    story.flags[key] = true;
    this._publishJourneyAct(act);
    return true;
  },

  /** Emit the transient act receipt. `state.story.journeyActs` is the durable surface; this
   *  line only marks the turn and is TTL-swept or evicted like any other feed entry. */
  _publishJourneyAct(act) {
    if (!act) return false;
    const line = `${localizeText(journeyActLabel(act))}. ${localizeText(act.goal || '')}`.trim();
    this.bus.emit('comms:popup', {
      id: `act:${act.num}`,
      sender: 'THE BOOK',
      category: 'story',
      ttl: 10,
      storyReceipt: true,
      text: line,
    });
    return true;
  },

  /**
   * Continue can land mid-act on a save written before W1 (no journeyActs record) or on a save
   * that never announced the act. Backfill every act through the current beat as seen, and publish
   * one recovery receipt only when that backfill actually filled a missing announced flag. A save
   * that already announced the act republishes nothing: `state.story.journeyActs` is the durable
   * record, so a repeated Continue cannot keep stacking transient lines onto the live feed. A
   * closed book keeps history but names no live act.
   */
  _reconcileJourneyAct() {
    const story = this.state && this.state.story;
    if (!story) return false;
    const record = journeyActRecord(story);
    if (!record) return false;
    const act = journeyActForBeat(story.beatIndex);
    if (!act || journeyActStoryClosed(story)) {
      record.current = null;
      return false;
    }
    const through = journeyActsThroughBeat(story.beatIndex);
    let recovered = false;
    for (const row of through) {
      if (!record.seen.includes(row.num)) record.seen.push(row.num);
      story.flags = story.flags || {};
      const key = `journey_act_${row.num}_announced`;
      if (!story.flags[key]) {
        story.flags[key] = true;
        recovered = true;
      }
    }
    record.current = act.num;
    if (recovered) this._publishJourneyAct(act);
    return recovered;
  },

  /** Lazily attach campaign47a sidecar under state.story (meta only). */
  _ensureCampaignSidecar() {
    const state = this.state;
    if (!state.story) state.story = { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 };
    ensureCampaign47aState(state);
  },

  /** Sync observedBeatIndex after missions advances the live spine. */
  _syncCampaignSidecarAfterAdvance() {
    const state = this.state;
    this._ensureCampaignSidecar();
    syncObservedBeat(state, state?.simTime || 0);
  },

  /**
   * Story-relevant mission failure → namespaced sidecar fail (no beat advance, no director receipt).
   * Recovery is via dock/reoffer signals through recordBeatStep → recoverEncounter cooldown.
   */
  _recordStoryMissionFailure(m, reason) {
    const story = this.state && this.state.story;
    if (!story) return;
    const bi = story.beatIndex | 0;
    if (bi < 0 || bi > 7) return;
    // B7 is observe-only metadata. Losing the bound seed fails/reposts the physical mission, but
    // must not strand the ending sidecar in a failed state after the replacement is rebound.
    if (bi === 7 && reason === 'seed_asset_lost') return;
    // Relevant when tagged story contract, branch chain, or any active spine beat.
    const tagged = !!(m && (m.storyTag || m.storyBranch));
    const chainType = story.branch ? BRANCH_CHAIN_TYPE[story.branch] : null;
    const onChain = !!(chainType && m && m.type === chainType);
    if (!tagged && !onChain) return;
    this._ensureCampaignSidecar();
    failEncounter(this.state, reason || 'mission_failed', this.state.simTime || 0, {
      encounterId: m && m.id != null ? String(m.id) : null,
    });
    const line = recoveryCommsForBeat(bi);
    if (line) {
      this.bus.emit('comms:popup', {
        sender: line.sender,
        text: line.text,
        category: 'story',
        ttl: 7,
        persist: false,
        id: `${line.id}:${m && m.id || 'mission'}`,
      });
    }
  },

  // =========================================================================================
  // small read helpers
  // =========================================================================================
  _repOf(factionId) {
    const rec = factionId && this.state.factions ? this.state.factions[factionId] : null;
    return rec ? (rec.rep || 0) : 0;
  },
  _maxRep() {
    let m = 0; const f = this.state.factions || {};
    for (const id in f) m = Math.max(m, f[id].rep || 0);
    return m;
  },
  /** Net worth ≈ credits (cheap approximation for the B7 north star; ship/asset value omitted). */
  _netWorth() {
    return this.state.player.credits | 0;
  },
  _sayStoryLine(text, ttl = 6) {
    if (!text) return false;
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      const said = voice.say({ channel: 'story', text, kind: 'story', ttl });
      if (said) return true;
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('toast', { text, kind: 'story', ttl });
      return true;
    }
    return false;
  },

  _findOffer(missionId) {
    const boards = this.state.missions.boards;
    for (const sid in boards) {
      const b = boards[sid];
      const offer = (b.slots || []).find((o) => o.id === missionId);
      if (offer) return { offer, board: b };
    }
    return { offer: null, board: null };
  },

  // =========================================================================================
  // newGame / save-load (§4.5 — missions + story serialize; live target ids do NOT)
  // =========================================================================================
  _installThreadBFragment() {
    const state = this.state;
    if (!state || !state.player || !state.player.cargo) return;
    state.story = state.story || {};
    const locked = state.story.persistentCargo || (state.story.persistentCargo = []);
    if (!locked.includes(THREAD_B_FRAGMENT_ID)) locked.push(THREAD_B_FRAGMENT_ID);
    const have = Number(state.player.cargo.items && state.player.cargo.items[THREAD_B_FRAGMENT_ID]) || 0;
    if (have < 1) addCargo(state, THREAD_B_FRAGMENT_ID, 1);
  },

  _withdrawContract47aColdStartForCrucible() {
    const missions = this.state && this.state.missions;
    if (!missions || !Array.isArray(missions.active)) return false;
    const idx = missions.active.findIndex((m) => m && m.storyTag === CONTRACT_47A_B0_TAG
      && !(m.params && m.params.sampleRecovered));
    if (idx < 0) return false;
    const mission = missions.active[idx];
    this._clearMissionNav(mission.id);
    missions.active.splice(idx, 1);
    if (this.state.ui && this.state.ui.trackedMissionId === mission.id) this.state.ui.trackedMissionId = null;
    this.bus.emit('mission:updated', { missionId: mission.id, tracked: false, source: 'crucible:launch' });
    return true;
  },

  _installContract47aColdStart() {
    if ((this.state.missions.active || []).some((m) => m && m.storyTag === CONTRACT_47A_B0_TAG)) return;
    const offer = {
      id: 'contract_47a_b0_recovery',
      type: 'salvage_retrieval',
      stationId: 'station_helios',
      factionId: null,
      params: {
        cmdtyId: CONTRACT_47A_SAMPLE_ID,
        qty: 1,
        sampleRecovered: false,
        samplePos: null,
        massAcceptT: CONTRACT_47A_B0_BODY.massAcceptT,
        massDeliverT: CONTRACT_47A_B0_BODY.massDeliverT,
        authorization: CONTRACT_47A_B0_BODY.authorization,
        code: CONTRACT_47A_B0_BODY.code,
        contractId: CONTRACT_47A_B0_BODY.contractId,
      },
      // FND-PLAY-ONE-OPENER: the first ticket pays. The figure's one source is
      // the story table (STORY_BEATS[0].reward.credits via CONTRACT_47A_REWARD_CR);
      // the beat-0 story grant no longer posts it a second time (_advanceStory).
      reward_cr: CONTRACT_47A_REWARD_CR,
      collateral_cr: 0,
      riskTier: 0,
      destStationId: 'station_helios',
      destSectorId: 'sector_helios_prime',
      distance: 600,
      storyTag: CONTRACT_47A_B0_TAG,
      // The story put this job here; the pilot never took it. The opening grace (no hunters, no
      // hostiles, a bump is an accident) lasts until the pilot accepts a job of their own.
      source: STORY_INSTALLED_MISSION_SOURCE,
      campaign47aBeat: 0,
      title: CONTRACT_47A_B0_BODY.title,
      summary: CONTRACT_47A_B0_BODY.summary,
      description: CONTRACT_47A_B0_BODY.fullText,
      authorization: CONTRACT_47A_B0_BODY.authorization,
    };
    const mission = this._instanceFromOffer(offer);
    mission.chainNextSeed = null;
    mission.description = CONTRACT_47A_B0_BODY.fullText;
    mission.authorization = CONTRACT_47A_B0_BODY.authorization;
    this.state.missions.active.push(mission);
    this.state.ui = this.state.ui || {};
    this.state.ui.trackedMissionId = mission.id;
    // OPENING-1: bind the recovery source on the first frame — the mark (and the tutorial seam
    // lesson) point at the bound rock from spawn instead of waiting for tutorial:finished.
    const source = this._resolveContract47aSampleSource(mission);
    const waypoint = this.state.nav?.waypoint;
    const binding = mission.params.sampleSource;
    const replaceOwnFix = waypoint?.kind === 'mission' && waypoint.missionId === mission.id && !waypoint.onboarding
      && (
        (source?.data?.contract47aSample === true && source.id != null
          && (waypoint.targetEntityId !== source.id || !waypoint.stable || !!waypoint.recoverySource))
        || (source?.type === 'asteroid' && binding && waypoint.recoverySource
          && (waypoint.targetEntityId !== source.id || ['sectorId', 'fieldId', 'slotId', 'resourceSlotId']
            .some(key => waypoint.recoverySource[key] !== binding[key])))
      );
    // Track the cold-start contract, but leave nav free while the staged tutorial owns the opening
    // waypoint (onboarding builds markerId/onboarding:true). After tutorial:finished, release
    // restores mission/story navigation ownership. The scene can admit a better source between
    // preparation and flight, so replace a stale 47-A marker already published by this owner.
    if (replaceOwnFix || !this._tutorialOwnsOpening()) {
      this._refreshTrackedMissionNav(mission, { allowOnboardingOverride: replaceOwnFix === true });
    }
    this.bus.emit('mission:updated', { missionId: mission.id, tracked: true, source: CONTRACT_47A_B0_TAG });
  },

  // =========================================================================================
  // W-BOOKS-3-4 — VARIANCE ADJUSTMENT, the doubled contract, the wall line (§34.7).
  //
  // The slag-core delivery arms a live-tether counter; the fourth spike files a
  // failure in Slate's column. The counter runs on the live tether:strain envelope —
  // a player-actionable signal, not a script timer — and closes with the column record.
  // =========================================================================================
  _onBookVarianceStrain(p) {
    const story = this.state && this.state.story;
    const flags = story && story.flags;
    if (!flags || flags.variance_delivered !== true) return false;
    if (flags.slate_column_entry === true) return false;
    const ratio = Number(p && p.ratio) || 0;
    if (ratio < VARIANCE_SEAM_RESET_RATIO) {
      this._varianceStrainArmed = false;
      return false;
    }
    if (ratio < VARIANCE_SEAM_SPIKE_RATIO || this._varianceStrainArmed === true) return false;
    this._varianceStrainArmed = true;
    const spikes = (flags.variance_seam_spikes | 0) + 1;
    flags.variance_seam_spikes = spikes;
    const lines = [
      null,
      'STRAIN SPIKE 1 — Slate logs the live-line reading.',
      'STRAIN SPIKE 2 — the line groans. The gauge still reads true.',
      'STRAIN SPIKE 3 — the line sings. One more high reading marks a failure.',
    ];
    if (spikes < VARIANCE_SEAM_FAIL_AT) {
      this.bus.emit('comms:popup', {
        id: `b3_seam_${spikes}`, sender: 'LINE STRAIN', category: 'story', ttl: 6, persist: true,
        text: lines[spikes] || `STRAIN SPIKE ${spikes} — the live line holds.`,
      });
      return true;
    }
    flags.variance_seam_failed = true;
    flags.variance_seam_spikes = 0;
    this._varianceStrainArmed = false;
    this.bus.emit('comms:popup', {
      id: 'b3_seam_fail', sender: 'LINE STRAIN', category: 'story', ttl: 10, persist: true,
      text: 'FOURTH SPIKE — your tether hit Slate\u2019s limit. She files the strain failure; dock at Tethys or Forge to close the column entry.',
    });
    this.bus.emit('story:varianceSeamFailed', { spikes: VARIANCE_SEAM_FAIL_AT });
    return true;
  },

  /** Slate's column entry: after a live-line failure, docking at Tethys or Forge closes
   *  the failure record and keeps the mark; this prose does not describe hull repair. */
  _resolveVarianceSeamWeld(stationId) {
    const story = this.state && this.state.story;
    const flags = story && story.flags;
    if (!flags || flags.variance_seam_failed !== true) return false;
    if (stationId !== 'station_tethys' && stationId !== 'station_forge') return false;
    flags.variance_seam_failed = false;
    flags.variance_seam_spikes = 0;
    flags.slate_column_entry = true;
    this.bus.emit('comms:popup', {
      id: 'b3_seam_weld', sender: 'SLATE', category: 'story', ttl: 9, persist: true,
      text: 'Failure filed. Your strain mark stays in Slate\u2019s column.',
    });
    return true;
  },

  /**
   * The doubled interdiction contract (06: "in plain type on the board: DOUBLED") is a
   * free player choice beside the door — never a book step. Completion pays double now
   * and files the wall line for six days later, canon only when the job was taken.
   */
  _resolveContract47aB4Doubled(m) {
    if (!m || m.storyTag !== CONTRACT_47A_B4_DOUBLED_TAG) return false;
    const story = this.state && this.state.story;
    if (!story) return false;
    story.flags = story.flags || {};
    story.flags.doubled_contract_taken = true;
    story.flags.doubled_wall_at = (this.state.simTime || 0) + CONTRACT_47A_DOUBLED_WALL_S;
    this.bus.emit('comms:popup', {
      id: `b4_doubled_paid_${m.id}`, sender: 'BOUNTY REGISTER', category: 'story', ttl: 7, persist: true,
      text: 'BOUNTY COLLECTED — FEE PAID DOUBLE. The register closes the tag without a remark.',
    });
    return true;
  },

  /** Six days after the doubled job the airlock answers: the canon wall line, only
   *  when the doubled contract was actually taken. Runs in missions.update. */
  _stepBookDoubledWall(state) {
    const story = this.state && this.state.story;
    const flags = story && story.flags;
    const at = flags && flags.doubled_wall_at;
    if (!at || (state.simTime || 0) < at) return false;
    delete flags.doubled_wall_at;
    flags.doubled_wall_shown = true;
    // Aimed a little less steady for a while: the wall reads you back.
    this.bus.emit('graffiti:show', {
      line: GRAFFITI.YOU_READ_THE_TAG, where: 'airlock', author: 'unknown',
    });
    this.bus.emit('comms:popup', {
      id: 'b4_doubled_wall', sender: 'AIRLOCK', category: 'story', ttl: 10, persist: true,
      text: `Airlock wall, fresh weld paint, hand-lettered: ${GRAFFITI.YOU_READ_THE_TAG} Nobody logged the write.`,
    });
    return true;
  },

  /** Accept-time flavor for the Books 3–4 board rows — Slate's handover, the maw's
   *  appetite, the Foreman's claim, the doubled tag's plain type. */
  _onBookContractAccepted(inst) {
    // The furnace brief says the charges are in ship stores. A save that weighed the crate before
    // they were handed over gets them here; the once-per-save flag stops a second lot.
    if (inst?.storyTag === 'campaign47a:b1:infested') this._grantStoryFragCharges(6);
    const scene = inst && inst.params && inst.params.bookScene;
    if (!scene) return false;
    const popup = (sender, text, ttl = 7) => this.bus.emit('comms:popup', {
      id: `b34_accept_${scene}_${inst.id}`, sender, category: 'story', ttl, persist: true, text,
    });
    if (scene === 'cinder_board' && authoredCinderRoute(inst)) {
      popup('ROOK', 'Clear all three Wasps. Bring one hull to my ring at Expanse. I don’t buy stories about wrecks.', 10);
      return true;
    }
    if (scene === 'variance_delivery' && isSlateCore(inst)) {
      const custody = this.state.story?.flags?.elroy_outcome === 'custody';
      popup('SLATE', `${custody ? 'They’ve got Elroy. ' : ''}Core’s northwest of Ceres Refinery. Swing wide of the drum. Brake early for the east beacon.`, 10);
      return true;
    }
    if (scene === 'variance_delivery') {
      popup('SLATE', 'Ceres yard needs that slag core. Keep it on the line or sling it clean. After the drop, I\u2019ll tally each strain spike on your tether.', 8);
      return true;
    }
    if (scene === 'feed_the_maw' && hasMawReceiving(inst)) {
      popup('CERES TRAFFIC', 'Hit the Maw once with each pod. Lose one and you’re out. Watch for the Foreman’s tug.', 10);
      return;
    }
    if (scene === 'feed_the_maw') {
      popup('CERES TRAFFIC', 'Hit the Maw once with each pod. Lose one and you’re out. Tow it stunned to Ceres yard.', 7);
      return true;
    }
    if (scene === 'foreman_feud') {
      const method = this.state.missions?.slateCoreAftermath?.params?.slateReceipt?.method;
      const call = method === 'sling_in' ? 'You slung that core. Try it with ballast.'
        : method === 'tow_in' ? 'Make the Foreman chase that turn you took at Ceres.' : '';
      popup('YARD FEED', [call, 'Cross the charge. Hit the stern and clear the vent.'].filter(Boolean).join(' '), 10);
      return true;
    }
    if (scene === 'spine_break') {
      popup('MERIDIAN TICKER', 'The spine is already bleeding containers. Re-couple the train under fire or hold it long enough to count.', 7);
      return true;
    }
    if (scene === 'too_perfect_pack') {
      popup('CONCORD WEIR', isWeighingOperation(inst) ? WEIGHING_OPENING : 'The pack on the weir flies Reach colors with no slag on the welds. Run the Weighing honest; the pattern will tell on itself.', 12);
      return true;
    }
    if (scene === 'barn_raising') {
      popup('IO HOMESTEAD', 'Io Reach has six marked modules around a fresh frame. The first snap starts the 240-second E-21 window; the crew can restock a lost module or reset a missed window. Nereid’s audit runs on its own clock.', 7);
      return true;
    }
    if (scene === 'doubled_interdiction') {
      popup('BOUNTY REGISTER', 'TAG: HOSTILE (REGISTERED CIVILIAN — FILED AS HOSTILE). Fee paid double. The board asks no questions in plain type.', 7);
      return true;
    }
    return false;
  },

  /**
   * W-BOOKS-0-2: the departure rail hands the player the beat's NEXT posted job — the
   * book's pending contract is resolved from the sidecar step log (so an active legacy
   * contract still tracks, and a world-work gap in the list posts nothing).
   */
  _activateBookContractOnDeparture(beatIndex, departedStationId = null) {
    const story = this.state && this.state.story;
    if (!story || story.beatIndex !== beatIndex) return false;
    const prefix = `campaign47a:b${beatIndex}:`;
    const missions = this.state.missions.active || [];
    const active = missions.find((m) => m && m.status === 'active'
      && typeof m.storyTag === 'string' && m.storyTag.startsWith(prefix));
    // Book 1 can dispatch sealed cargo while leaving Helios. Keep the course for work
    // the pilot just chose from Jobs, even when the story contract sails alongside it.
    const trackedId = this.state.ui?.trackedMissionId;
    const preserveTrackedMission = beatIndex === 1 && trackedId !== active?.id
      && missions.some((m) => m?.status === 'active' && m.id === trackedId);
    if (active) {
      if (!preserveTrackedMission) this.trackMission(active.id, { silent: true });
      return true;
    }
    const offer = buildMissionBoardContract(beatIndex, {
      seed: this.state.meta && this.state.meta.seed || 1,
      epoch: this._epoch(),
      branch: story.branch || null,
      chainStep: story.chainProgress | 0,
      state: this.state,
      elroyOutcome: campaign47aOutcomeKey(this.state),
      assetId: story.flags && story.flags.empire_seed_asset_id,
      operationComplete: !!(story.flags && story.flags.deep_reach_operation_complete),
      legacy: campaign47aRouteKind(this.state) === 'legacy',
    });
    if (!offer || !offer.stationId) return false;
    const registryOffer = offer.storyTag === 'campaign47a:b2:elroy' && offer.type === 'bounty_hunt';
    if ((authoredCinderRoute(offer) || registryOffer) && departedStationId !== offer.stationId) return false;
    const board = this.ensureBoard(offer.stationId);
    let row = board && board.slots && board.slots.find((c) => c && c.storyTag === offer.storyTag);
    if (!row) return false;
    // Refresh only the unaccepted board row, never an already active legacy job.
    if (isSlateCore(offer) && !isSlateCore(row)) {
      row.brief = offer.brief;
      row.params = { ...offer.params };
    }
    if (hasMawReceiving(offer) && !hasMawReceiving(row)) {
      const fresh = { ...row, brief: offer.brief, params: { ...offer.params } };
      board.slots = board.slots.map(candidate => candidate === row ? fresh : candidate);
      row = fresh;
    }
    // A saved unaccepted row keeps its identity and terms, but receives the current
    // preparation. Never rewrite a live contract or mutate a possibly frozen board row.
    if (offer.storyTag === 'campaign47a:b3:foreman' && offer.params?.foremanBriefVersion === 1
        && row.params?.foremanBriefVersion !== 1) {
      const fresh = { ...row, brief: offer.brief,
        params: { ...row.params, foremanBriefVersion: 1 } };
      board.slots = board.slots.map(candidate => candidate === row ? fresh : candidate);
      row = fresh;
    }
    return this.acceptMission(row.id, { preserveTrackedMission });
  },

  _activateContract47aB1OnDeparture() {
    return this._activateBookContractOnDeparture(1);
  },

  _activateContract47aB2OnDeparture(departedStationId = null) {
    return this._activateBookContractOnDeparture(2, departedStationId);
  },

  _activateContract47aB3OnDeparture() {
    // W-BOOKS-3-4: the Book 3 list resolves through the same pending-step rail as
    // B1/B2 — an active legacy `campaign47a:b3:*` contract still tracks first.
    return this._activateBookContractOnDeparture(3);
  },

  _activateContract47aB4OnDeparture() {
    // W-BOOKS-3-4: once the door is settled the operation contract posts like any
    // book job; while the intro is still open the intro-kind marker has no
    // stationId, so this is a safe no-op on the door's own board flow.
    return this._activateBookContractOnDeparture(4);
  },

  newGame({ campaign = !this.state.world?.swarmArenaOnly } = {}) {
    this._racingOpponents?.stop('new_game');
    this._racingSetPieces?.stop('new_game');
    resetRacingGhostSession(this.state);
    const state = this.state;
    const racingSession = isRacingCorridorSession(state);
    state.missions.boards = {};
    state.missions.active = [];
    state.missions.completedLog = [];
    state.missions.receipts = [];
    delete state.missions.cinderRetry;
    delete state.missions.furnaceWorksiteAftermath;
    delete state.missions.slateCoreAftermath;
    delete state.missions.mawWorksiteAftermath;
    delete state.missions.blackFlagJobs;
    delete state.missions.redKiteFirstReward;
    delete state.missions.ilexArkReward;
    delete state.missions.lanternWardReward;
    delete state.missions.lanternWardConversation;
    delete state.missions.setPieceSettlements;
    delete state.missions.adventureSpeedCompleted;
    delete state.missions.standingOrders;
    delete state.missions.captainOrderCycles;
    for (const row of firstHourRowsFor('mission_save')) delete state.missions[row.key];
    state.missions.nextId = 1;
    state.missions.config = MISSION_TUNING;
    // fh2-content-first-hour-profile-keys-one-owner — a new game starts with the one table's
    // defaults, same as boot and load, so a future episode runner never reads an undefined bag.
    state.missions = applyFirstHourDefaults('mission_save', state.missions);
    // Clear story spine + any prior campaign47a sidecar (nested under state.story).
    state.story = { beatIndex: 0, branch: null, flags: {}, chainProgress: 0, persistentCargo: [], journeyActs: { seen: [], current: null } };
    if (campaign && !racingSession) {
      initCampaignSidecar(state, state.simTime || 0);
      // Act I owns a durable receipt even while the tutorial owns opening direction.
      this._announceJourneyAct(journeyActForBeat(state.story.beatIndex));
      this._installThreadBFragment();
      this._installContract47aColdStart();
    }
    this._spawnSeq = 0;
    if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.clear();
    this._nextMissionSpawnRetryTick = 0;
    this._navRefreshT = 0;
    this._lastWaypointRouteKey = null;
    this._lastWaypointRouteAt = 0;
    this._interludeScanAt = 0;
    this._interludeRetryAt = {};
    // Session latch — the dock:undocked clear never runs across a quit-while-docked New Game.
    this._lastDockedStation = null;
    if (!campaign || racingSession) return;
    const tutorialOwnsOpening = this._tutorialOwnsOpening();
    if (!tutorialOwnsOpening) {
      this._refreshNavigation({ forceStory: true, silent: true });
    }
    // Direction toast for the opening beat (guard against the double newGame call: save.newGame()
    // then game:started both fire it → only toast once).
    const toastKey = state.meta && state.meta.seed;
    if (this._newGameToastSeed !== toastKey) {
      this._newGameToastSeed = toastKey;
      const b0 = STORY_BEATS[state.story.beatIndex];
      if (!tutorialOwnsOpening && b0 && BEAT_HINT[b0.beat]) this._sayStoryLine(BEAT_HINT[b0.beat], 6);
    }
  },

  _tutorialOwnsOpening() {
    const gameplay = this.state && this.state.settings && this.state.settings.gameplay;
    if (gameplay && gameplay.tutorialHints === false) return false;
    const ob = this.state && this.state.onboarding;
    return !ob || (ob.active && !ob.finished) || ob.finished === false;
  },

  // The mission log prints "15m left" from deadline_s - simTime. Parking already
  // takes the row off the expiry walk. Shift the deadline with simTime so that
  // window does not shrink, and does not expire, while the swarm match is the screen.
  _holdParkedContractClocks(state) {
    const parked = state && state.missions && state.missions._swarmParkedActive;
    if (!Array.isArray(parked)) return;
    const now = Number(state.simTime);
    if (!Number.isFinite(now)) return;
    for (const mission of parked) {
      if (!mission || !Number.isFinite(Number(mission.deadline_s))) continue;
      if (!Number.isFinite(mission._swarmClockParkedAt)) {
        mission._swarmClockParkedAt = now;
        mission._swarmClockDeadline = mission.deadline_s;
      }
      mission.deadline_s = mission._swarmClockDeadline + (now - mission._swarmClockParkedAt);
    }
  },

  // A Crucible run boots a full Helios game, so the starter contract would stay tracked
  // and, once untracked, the corridor idle objective would say "Dock at Helios Station".
  // Park the live list and clear both waypoint kinds. The mission status stays active.
  // Restore when the match is over, including a quit straight to the menu (run phase
  // inactive). Idempotent: missions.update calls this every tick.
  // The HUD's next owner after this is the story beat ("choose the next story action").
  // Hiding that line, and the RADIO / COMMS / HAIL tape, is the crucible-focus stylesheet.
  _releaseCampaignNavForSwarm(state = this.state) {
    const bag = state && state.missions;
    if (!crucibleScreenIsLive(state)) {
      if (bag && Array.isArray(bag._swarmParkedActive)) {
        this._holdParkedContractClocks(state);
        const parked = bag._swarmParkedActive;
        bag._swarmParkedActive = null;
        if (!Array.isArray(bag.active)) bag.active = [];
        for (const mission of parked) {
          if (!mission) continue;
          delete mission._swarmClockParkedAt;
          delete mission._swarmClockDeadline;
          if (!bag.active.includes(mission)) bag.active.push(mission);
        }
      }
      return false;
    }
    if (state.ui && state.ui.trackedMissionId) state.ui.trackedMissionId = null;
    const nav = state.nav;
    const wp = nav && nav.waypoint;
    if (wp && (wp.kind === 'mission' || wp.kind === 'corridor')) {
      nav.waypoint = null;
      if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('nav:waypoint', null);
    }
    if (bag && Array.isArray(bag.active) && bag.active.length) {
      if (!Array.isArray(bag._swarmParkedActive)) bag._swarmParkedActive = [];
      for (const mission of bag.active) {
        if (mission && !bag._swarmParkedActive.includes(mission)) bag._swarmParkedActive.push(mission);
      }
      bag.active = [];
    }
    this._holdParkedContractClocks(state);
    return true;
  },

  /** True only while the staged tutorial is actively teaching — not the pre-init / unfinished-flag
   *  breadth of _tutorialOwnsOpening. Used to suppress mission/story nav claims without breaking
   *  headless harnesses that never materialize an onboarding subtree. */
  _onboardingOwnsOpeningNav() {
    const gameplay = this.state && this.state.settings && this.state.settings.gameplay;
    if (gameplay && gameplay.tutorialHints === false) return false;
    const ob = this.state && this.state.onboarding;
    // OPENING-1: no teaching beat hands nav ownership to missions. The old tether-lesson yield
    // keyed `currentBeat === 0`; with the story-first rail that index is the flight drill, and
    // onboarding now self-fills the 47-A mark during any yield — one writer, one diamond, the
    // bound sample's site, from the first frame.
    // Once B4's authored delivery is accepted, that physical mission must own its route. The
    // tutorial remains active only to await completion and present B5; keeping the Helios marker
    // here would strand the player at the origin with a tracked job pointing nowhere.
    // A starter ticket taken at an early berth guides immediately, even while
    // the rope and raider lessons are still available.
    const legacyB4Delivery = !!(ob && ob.recommendedMissionId && ob.deferredMissionId == null);
    return !!(ob && ob.active && !ob.finished && !legacyB4Delivery && !trackedOpeningTicket(this.state));
  },

  serialize() {
    const m = this.state.missions;
    // A live swarm parks the campaign off `active`. Snapshot the parked list so a
    // mid-run save does not drop the contract. The key stays `active`.
    const source = Array.isArray(m._swarmParkedActive) && m._swarmParkedActive.length
      ? m._swarmParkedActive
      : (m.active || []);
    // Strip transient runtime fields (entity ids) from active missions.
    const active = source.map((a) => {
      snapshotFurnaceWorksite(this, a);
      snapshotMawWorksite(this, a);
      snapshotSlateCore(this, a);
      if (a.params?.cleanCylinder) this._snapshotCleanCylinder(a);
      if (a.params?.workingBattlefield) snapshotWorkingBattlefield(this, a);
      snapshotReckoning(this, a);
      const { targetEntityIds, _escorteeId, _escorteeSectorId, _escorteeArrived, _crewEntityIds, _swarmClockParkedAt, _swarmClockDeadline, ...rest } = a;
      const row = { ...rest, targetEntityIds: [], needsTargets: a.needsTargets };
      if (a.type === 'wreck_recovery') {
        const rival = this.state.entities.get(targetEntityIds[0]);
        if (rival?.alive && rival.data?.wreckClaim === a.id) {
          row.params = { ...a.params, salvorPos: { ...rival.pos }, salvorVel: { ...rival.vel } };
        } else if (targetEntityIds.length) row.params = { ...a.params, salvorGone: true };
      }
      // The attachment record owns towing. These are hints for a live mission's
      // latch/release handlers and cannot identify a body in another run.
      if (a.type === 'tow_recovery' && a.params?.latchedTargetId != null) {
        row.params = { ...a.params, latchedTargetId: null, latchedRole: null };
      }
      if (isMawWorksite(a)) {
        row.params = { ...a.params };
        // Four authored slots; a fifth preserves invalid-length detection without
        // copying an unbounded malformed ledger. Runtime entity IDs are not save state.
        if (Array.isArray(a.params.mawBodies)) row.params.mawBodies = a.params.mawBodies.slice(0, 5)
          .map(body => {
            if (!body || typeof body !== 'object') return body;
            const { entityId, ...savedBody } = body;
            return { ...savedBody, pos: { ...body.pos }, vel: { ...body.vel } };
          });
      }
      // PQ-019C: canonical, order-stable snapshot of the heist subrecord. It rides INSIDE the active
      // entry this owner already serializes, so there is no new top-level save key and no schema
      // bump. Live entity ids inside it are transient and are dropped on restore, not here.
      if (a.heist) row.heist = heistMissionRuntime.serialize(a.heist);
      // SF-143: same inside-the-active-entry precedent — durable manifest ledger, no new save key.
      if (a.counterweight) row.counterweight = counterweightRuntime.serialize(a.counterweight);
      return row;
    });
    snapshotFurnaceAftermath(this);
    if (m.slateCoreAftermath) snapshotSlateCore(this, m.slateCoreAftermath);
    if (m.mawWorksiteAftermath) snapshotMawWorksite(this, m.mawWorksiteAftermath);
    const serialized = {
      boards: m.boards, active, completedLog: m.completedLog, receipts: normalizeMissionReceipts(m.receipts),
      nextId: m.nextId, config: m.config || MISSION_TUNING,
      story: this.state.story,
    };
    // fh2-content-first-hour-profile-keys-one-owner — the mission bag's additive first-hour
    // rows (episodes, castSeen) travel in the bag; the one table in firstHourProfileKeys.js
    // owns their shape and defaults on load.
    for (const row of firstHourRowsFor('mission_save')) {
      const value = m[row.key];
      if (value && typeof value === 'object' && !Array.isArray(value)) serialized[row.key] = value;
    }
    if (m.furnaceWorksiteAftermath) serialized.furnaceWorksiteAftermath = m.furnaceWorksiteAftermath;
    if (m.slateCoreAftermath) serialized.slateCoreAftermath = JSON.parse(JSON.stringify(m.slateCoreAftermath));
    if (m.mawWorksiteAftermath) serialized.mawWorksiteAftermath = JSON.parse(JSON.stringify(m.mawWorksiteAftermath));
    if (m.cinderRetry) serialized.cinderRetry = JSON.parse(JSON.stringify(m.cinderRetry));
    if (m.blackFlagJobs) serialized.blackFlagJobs = normalizeBlackFlagJobs(m.blackFlagJobs);
    if (m.redKiteFirstReward) serialized.redKiteFirstReward = { ...m.redKiteFirstReward };
    if (m.ilexArkReward) serialized.ilexArkReward = { ...m.ilexArkReward, deliveredVaultIds: [...m.ilexArkReward.deliveredVaultIds] };
    const wardReward = normalizeLanternWardReward(m.lanternWardReward);
    if (wardReward) serialized.lanternWardReward = wardReward;
    const wardConversation = normalizeLanternWardConversation(m.lanternWardConversation);
    if (wardConversation) serialized.lanternWardConversation = wardConversation;
    if (m.starterJobStep && Object.keys(m.starterJobStep).length) {
      serialized.starterJobStep = { ...m.starterJobStep };
    }
    if (m.adventureSpeedCompleted && Object.keys(m.adventureSpeedCompleted).length) {
      serialized.adventureSpeedCompleted = { ...m.adventureSpeedCompleted };
    }
    const setPieceSettlements = normalizeSetPieceSettlements(m.setPieceSettlements, m.receipts);
    if (Object.keys(setPieceSettlements).length) serialized.setPieceSettlements = setPieceSettlements;
    // PB-MIS-E: the retired yard-contract ledger. Preserves absence like setPieceSettlements —
    // materializing an empty key only after reload would change sim hashes.
    if (m.yardContracts && Object.keys(m.yardContracts).length) {
      serialized.yardContracts = { ...m.yardContracts };
    }
    // W-TENDER: the durable tender settlement ledger. Preserves absence like yardContracts — only a
    // filed ledger reaches the save payload, so saves without a settled tender stay byte-identical.
    if (m.tenderTally && typeof m.tenderTally === 'object' && m.tenderTally.missionId) {
      serialized.tenderTally = { ...m.tenderTally };
    }
    // Optional extension state must preserve absence for reduced headless registries that do not
    // register careerContracts; materializing a null key only after reload changes sim hashes.
    if (m.careerContracts) {
      serialized.careerContracts = JSON.parse(JSON.stringify(m.careerContracts));
    }
    if (m.postEndingReplay) {
      serialized.postEndingReplay = JSON.parse(JSON.stringify(m.postEndingReplay));
    }
    if (m.standingOrders?.length) serialized.standingOrders = normalizeStandingOrders(m.standingOrders);
    if (m.captainOrderCycles) serialized.captainOrderCycles = JSON.parse(JSON.stringify(m.captainOrderCycles));
    // RC-34: the dead-mark graveyard ledger. Preserves absence like yardContracts — an empty
    // ledger rolls identically to none, so only a live ledger reaches the save payload.
    if (Array.isArray(m.killedMarkNames) && m.killedMarkNames.length) {
      serialized.killedMarkNames = [...m.killedMarkNames];
    }
    // fh2-u-juno-rival: Juno's expiry ledger + dedupe list. Preserves absence
    // like killedMarkNames — no credit yet, no key, so untouched saves stay
    // byte-identical; a live ledger (capped at the newest 60) round-trips.
    if (Array.isArray(m.junoRivalLedger) && m.junoRivalLedger.length) {
      serialized.junoRivalLedger = normalizeJunoRivalLedger(m.junoRivalLedger)
        .map((row) => ({ ...row }));
    }
    if (Array.isArray(m.junoRivalCreditedIds) && m.junoRivalCreditedIds.length) {
      serialized.junoRivalCreditedIds = normalizeJunoRivalCreditedIds(m.junoRivalCreditedIds);
    }
    // fh2-u-champion-bounties (fix): the champion bounty completion ledger.
    // Preserves absence like junoRivalLedger — no completed bounty, no key, so
    // untouched saves stay byte-identical; a live ledger (known ids only)
    // round-trips so a finished bounty never re-posts after a reload.
    const championBountyLedger = normalizeChampionBountyLedger(m.championBountyLedger);
    if (Object.keys(championBountyLedger).length) {
      serialized.championBountyLedger = championBountyLedger;
    }
    return serialized;
  },

  deserialize(data) {
    for (const _ of this.deserializeChunked(data)) { /* sync lane: every batch inline */ }
  },

  // Generator twin so the async restore lane can paint between boards/active sections — a
  // long campaign's boards + active list is the heaviest ledger left on this stretch. Yields
  // sit only at section boundaries; per-row heist restore keeps the sync lane's order, so the
  // run stays bit-identical.
  *deserializeChunked(data) {
    this._racingOpponents?.stop('load');
    this._racingSetPieces?.stop('load');
    resetRacingGhostSession(this.state);
    if (!data) return;
    const state = this.state;
    restoreFurnaceAftermath(this, data.furnaceWorksiteAftermath);
    delete state.missions.slateCoreAftermath;
    delete state.missions.mawWorksiteAftermath;
    if (isSlateCore(data.slateCoreAftermath) && data.slateCoreAftermath.status === 'completed'
        && data.slateCoreAftermath.params?.slateReceipt?.missionId === data.slateCoreAftermath.id) {
      const aftermath = JSON.parse(JSON.stringify(data.slateCoreAftermath));
      restoreSlateCore(aftermath);
      if (validSlateAftermath(aftermath)) state.missions.slateCoreAftermath = aftermath;
    }
    if (hasMawReceiving(data.mawWorksiteAftermath) && data.mawWorksiteAftermath.status === 'completed') {
      const aftermath = JSON.parse(JSON.stringify(data.mawWorksiteAftermath));
      restoreMawWorksite(aftermath);
      if (validMawAftermath(aftermath)) state.missions.mawWorksiteAftermath = aftermath;
    }
    if (authoredCinderRoute(data.cinderRetry)) state.missions.cinderRetry = JSON.parse(JSON.stringify(data.cinderRetry));
    else delete state.missions.cinderRetry;
    state.missions.boards = data.boards || {};
    state.missions.completedLog = data.completedLog || [];
    state.missions.receipts = normalizeMissionReceipts(data.receipts);
    // The first-hour rows (episodes, castSeen) keep their saved values; a garbled or absent bag is left
    // for the save:loaded normalizer, which applies the one table's defaults and shape.
    for (const row of firstHourRowsFor('mission_save')) {
      const value = data[row.key];
      state.missions[row.key] = value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
    }
    const blackFlagJobs = normalizeBlackFlagJobs(data.blackFlagJobs);
    if (blackFlagJobs) state.missions.blackFlagJobs = blackFlagJobs;
    else delete state.missions.blackFlagJobs;
    const speedCompleted = {};
    for (const definition of ADVENTURE_SPEED_CONTRACTS) {
      if (data.adventureSpeedCompleted?.[definition.id] === true) speedCompleted[definition.id] = true;
    }
    if (Object.keys(speedCompleted).length) state.missions.adventureSpeedCompleted = speedCompleted;
    else delete state.missions.adventureSpeedCompleted;
    const relay = data.redKiteFirstReward;
    if (relay && relay.courseVersion === RED_KITE.courseVersion
      && typeof relay.receiptId === 'string' && relay.receiptId.startsWith(`${RED_KITE.courseId}:run:`)
      && Number.isInteger(relay.creditedCr) && relay.creditedCr >= 0 && relay.creditedCr <= RED_KITE.firstRewardCr
      && Number.isFinite(relay.at) && relay.at >= 0) state.missions.redKiteFirstReward = { ...relay };
    else delete state.missions.redKiteFirstReward;
    const arkReward = data.ilexArkReward;
    if (arkReward && arkReward.receiptId === 'ilex:seed-ark:v1:outcome'
      && Array.isArray(arkReward.deliveredVaultIds) && arkReward.deliveredVaultIds.length <= 6
      && new Set(arkReward.deliveredVaultIds).size === arkReward.deliveredVaultIds.length
      && arkReward.deliveredVaultIds.every(id => /^vault_[1-6]$/.test(id))
      && Number.isInteger(arkReward.creditedCr) && arkReward.creditedCr >= 0 && arkReward.creditedCr <= 3000
      && Number.isFinite(arkReward.at) && arkReward.at >= 0) {
      state.missions.ilexArkReward = { ...arkReward, deliveredVaultIds: [...arkReward.deliveredVaultIds] };
    } else delete state.missions.ilexArkReward;
    const wardReward = normalizeLanternWardReward(data.lanternWardReward);
    if (wardReward) state.missions.lanternWardReward = wardReward;
    else delete state.missions.lanternWardReward;
    const wardConversation = normalizeLanternWardConversation(data.lanternWardConversation);
    if (wardConversation) state.missions.lanternWardConversation = wardConversation;
    else delete state.missions.lanternWardConversation;
    const setPieceSettlements = normalizeSetPieceSettlements(data.setPieceSettlements, state.missions.receipts);
    if (Object.keys(setPieceSettlements).length) state.missions.setPieceSettlements = setPieceSettlements;
    else delete state.missions.setPieceSettlements;
    if (data.yardContracts && typeof data.yardContracts === 'object') {
      state.missions.yardContracts = { ...data.yardContracts };
    } else {
      delete state.missions.yardContracts;
    }
    if (data.tenderTally && typeof data.tenderTally === 'object' && !Array.isArray(data.tenderTally)
      && data.tenderTally.missionId) {
      state.missions.tenderTally = { ...data.tenderTally };
    } else {
      delete state.missions.tenderTally;
    }
    if (data.starterJobStep && typeof data.starterJobStep === 'object' && !Array.isArray(data.starterJobStep)) {
      state.missions.starterJobStep = { ...data.starterJobStep };
    } else {
      delete state.missions.starterJobStep;
    }
    state.missions.nextId = data.nextId || 1;
    const standingOrders = normalizeStandingOrders(data.standingOrders);
    if (standingOrders.length) state.missions.standingOrders = standingOrders;
    else delete state.missions.standingOrders;
    if (data.captainOrderCycles && typeof data.captainOrderCycles === 'object' && !Array.isArray(data.captainOrderCycles)) {
      state.missions.captainOrderCycles = Object.fromEntries(Object.entries(data.captainOrderCycles).slice(-24)
        .map(([id, row]) => [id, { cycle: Math.max(0, Math.floor(Number(row?.cycle) || 0)),
          dueAtS: Math.max(0, Number(row?.dueAtS) || 0) }]));
    } else delete state.missions.captainOrderCycles;
    state.missions.config = data.config || MISSION_TUNING;
    if (Object.prototype.hasOwnProperty.call(data, 'careerContracts')) {
      state.missions.careerContracts = data.careerContracts
        ? JSON.parse(JSON.stringify(data.careerContracts)) : null;
    } else {
      delete state.missions.careerContracts;
    }
    if (Object.prototype.hasOwnProperty.call(data, 'postEndingReplay')) {
      state.missions.postEndingReplay = data.postEndingReplay
        ? JSON.parse(JSON.stringify(data.postEndingReplay)) : null;
    } else {
      delete state.missions.postEndingReplay;
    }
    // RC-34: restore the graveyard so a killed board_writ mark stays undealt after a reload.
    // Absent on legacy saves — the ledger is minted lazily on the next mark death.
    if (Array.isArray(data.killedMarkNames) && data.killedMarkNames.length) {
      state.missions.killedMarkNames = [...data.killedMarkNames];
    } else {
      delete state.missions.killedMarkNames;
    }
    // fh2-u-juno-rival: restore Juno's ledger + dedupe so a credited job is
    // never credited twice after a reload. Absent on old saves — the fields
    // stay absent (read as empty) until the next credit materialises them.
    if (Array.isArray(data.junoRivalLedger) && data.junoRivalLedger.length) {
      state.missions.junoRivalLedger = normalizeJunoRivalLedger(data.junoRivalLedger)
        .map((row) => ({ ...row }));
    } else {
      delete state.missions.junoRivalLedger;
    }
    if (Array.isArray(data.junoRivalCreditedIds) && data.junoRivalCreditedIds.length) {
      state.missions.junoRivalCreditedIds = normalizeJunoRivalCreditedIds(data.junoRivalCreditedIds);
    } else {
      delete state.missions.junoRivalCreditedIds;
    }
    // fh2-u-champion-bounties (fix): restore the champion bounty ledger so a
    // completed bounty stays completed after a reload. Absent on old saves —
    // the field stays absent (reads as {}) until the next completion stamps it.
    const championBountyLedger = normalizeChampionBountyLedger(data.championBountyLedger);
    if (Object.keys(championBountyLedger).length) {
      state.missions.championBountyLedger = championBountyLedger;
    } else {
      delete state.missions.championBountyLedger;
    }
    yield 'missions-scalars';
    // Stale-target GC: clear live entity ids; targets re-spawn when the player (re-)enters the sector.
    const heistRestoreTick = state.tick | 0;
    this._wreckPod = null;
    const restoredActive = [];
    for (const a of data.active || []) {
      const row = {
        ...a, targetEntityIds: [], _escorteeId: null, _escorteeArrived: false,
        status: a.status || 'active',
      };
      // Saves from before the fair start carry the story-installed 47-A cold-start job with no
      // source. It is the only producer of that tag, so stamp it: a mid-opening save keeps its grace.
      if (row.storyTag === CONTRACT_47A_B0_TAG && row.source == null) row.source = STORY_INSTALLED_MISSION_SOURCE;
      // Migration (FND-PLAY-ONE-OPENER): saves written while the cold-start
      // ticket carried reward_cr 0 gain the paying figure on restore — the
      // story grant that used to post it no longer fires for beat 0. A lost
      // tug keeps its 60%.
      if (row.storyTag === CONTRACT_47A_B0_TAG && !(Number(row.reward_cr) > 0)) {
        row.reward_cr = Math.round(CONTRACT_47A_REWARD_CR
          * (row.params?.blackLineTug?.phase === 'lost' ? 0.6 : 1));
      }
      if (row.type === 'tow_recovery') {
        // Old tickets can lack the deferred-spawn bit and carry the previous
        // run's raw latch handle. Reconstruct the job, never infer a delivery.
        row.params = { ...row.params, latchedTargetId: null, latchedRole: null };
        if (row.needsTargets == null) row.needsTargets = this._typeSpawnsTargets(row.type, row);
      }
      restoreMawWorksite(row);
      restoreSlateCore(row);
      if (authoredFurnaceWorksite(row) && Array.isArray(row.params?.furnaceLots)) {
        const ledger = normalizeFurnaceAftermath({ version: 1, missionId: row.id, lots: row.params.furnaceLots });
        row.params = ledger ? { ...row.params, furnaceLots: ledger.lots,
          furnaceFeeds: ledger.lots.filter(lot => lot.received).length,
          furnaceLosses: ledger.lots.filter(lot => lot.lost && !lot.received).length }
          : { ...row.params, furnaceLots: [], furnaceLedgerInvalid: true };
      }
      // PQ-019C: rebuild the arbiter and reconcile against a world that does not remember the
      // capsule. `state.heistFacilities` and `state.lawSecurity` are NOT in the save capture plan
      // (PQ-019B §4) and the capsule is a transient entity, so after a load there is no schedule, no
      // capsule and no custody record. The rule is explicit in heistMissionRuntime.restore: resume a
      // decided receipt, re-request a never-launched schedule, and otherwise reach
      // `unresolved_absent`. Never fabricate a capsule and never fabricate a payout.
      if (a && a.heist) row.heist = heistMissionRuntime.restore(a.heist, { tick: heistRestoreTick });
      // SF-143: the yard watch restores its durable ledger, drops live entity/session flags, and
      // re-arms the scene through requestCounterweightScene on its next drive — the persistent
      // bodies are re-linked by stableId, never doubled.
      if (a && a.counterweight) {
        row.counterweight = counterweightRuntime.restore(a.counterweight, { tick: heistRestoreTick });
      }
      restoredActive.push(row);
      if (restoredActive.length % 8 === 0) yield 'missions-active-batch';
    }
    state.missions.active = restoredActive;
    // The same roster and entity-index version can belong to a different slot.
    // Its fresh mission objects still need the post-sector adoption pass.
    this._spawnTargetsPassKey = null;
    if (data.story) state.story = data.story;
    // Sidecar lives inside already-serialized state.story — migrate/init without save schema change.
    ensureCampaign47aState(state);
    syncObservedBeat(state, state.simTime || 0);
    // Drop active missions whose destination no longer resolves (soft-lock guard).
    state.missions.active = state.missions.active.filter((m) => {
      // A settled row (a ghost a pre-fix throw left between the status flip and the removal)
      // has already paid and reported; it must not keep a mission slot across a reload.
      if (m.status !== 'active') return false;
      if (m.destStationId && !STATION_INFO.get(m.destStationId) && m.destStationId !== m.stationId) {
        // unresolved dest station — but sector-only objectives still fine; keep if sector resolves
        return !!SECTOR_BY_ID.get(m.destSectorId);
      }
      return true;
    });
    this._refreshNavigation({ forceStory: true, silent: true });
  },
};
