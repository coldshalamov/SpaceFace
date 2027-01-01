import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../ai/doctrine.js';
import { occupantGenerationOf } from '../core/entity.js';
import { queryLane, queryTypes, syncEntityTags } from '../core/entityQuery.js';
import { buildCargoManifest } from '../economy/freightCausality.js';
import { isBlindPass, stageBlindPass, steerBlindPass } from '../missions/starterWaspRoute.js';
import { syncSlateCore } from '../missions/slateCoreWorksite.js';
import { isWeighingOperation, isWeighingTarget, weighingSpawnPosition, stampWeighingTarget, observeWeighingScene, WEIGHING_WORKSITE } from '../missions/weighingWorksite.js';
import { syncMawWorksite } from '../missions/mawWorksite.js';
import { registerMassScaleTow } from './cargoCustody.js';
import { authoredStarterSite, registerStarterBuoyTow, isGlassFreight, stageGlassRaider, holdGlassFreight, glassFreightPay } from '../missions/starterWorkday.js';
import { authoredCinderRoute, cinderTargetOwner, cinderAvailableSlots, cinderWaspPosition, stampCinderWasp, observeCinderEscape } from '../missions/cinderRoute.js';
import { fleeOrderActive, EGRESS_DISTANCE_WU, EGRESS_FADE_S } from '../ai/egressExit.js';
import { resolveClearSpawnPos } from './spawnClearance.js';
import { MERIDIAN_CONVOY } from './faction_meridian.js';
import { syncFurnaceWorksite } from '../missions/furnaceWorksiteRuntime.js';
import { spawnJettisonedCargoPod } from './lootShards.js';
import {
  ensureSpineBreakWorksite,
  isSpineBreakOperation,
  noteSpineBreakDisposition,
  spineBreakContainerIdentity,
  spineBreakContainerLayout,
  spineBreakSpineId,
  spineBreakTugIdentity,
  SPINE_BREAK_CONFIG,
  SPINE_BREAK_CONTAINER_COUNT,
  SPINE_BREAK_CONTAINER_VALUE_CR,
  SPINE_BREAK_HEAD_LINKED,
  SPINE_BREAK_MAX_RETRIES,
  spineBreakOutcome,
} from '../missions/spineBreakWorksite.js';
// Row 413 extraction — methods moved verbatim out of missions.js;
// spread back onto the missions object, so `this` still binds to the system at call time.
import { MARK_HAIL_RANGE_WU, bountyMarkHail, markArchetypePoolFor } from '../data/bountyMarks.js';
import { capitalBossEncounter } from '../data/encounters/capital-boss.js';
import { bumpCollidesFlipEpoch, forEachFieldRock, forEachJobInteractable, forEachLivingWorldActor } from '../world/livingWorldViews.js';
import { protectedStationAt } from '../ai/engagementAuthority.js';
import { hash32 } from '../core/rng.js';
import { makeEnemySpawnSpec } from './combat.js';
import { spawnReckoning } from '../missions/reckoningRuntime.js';
import { promotedPilotIdentity } from '../data/pilotCallsigns.js';
import { CLEAN_CYLINDER } from '../data/cleanCylinder.js';
import { pointContaminationAt } from '../data/alienEcology.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { QUIET_PASSAGE, evaluatePassengerHeatProximity } from '../data/heatLure.js';
import { ESCORT_TURN_DELAY_S, PHYSICAL_ROLE, PHYSICAL_TYPE_SET, SECTOR_BY_ID, authoredDefinitionOf, authoredEncounterOf, b2RescueActorCount, b2RescueActorForRole, b2RescueActorIdentity, b2RescueActorIndexFromEntity, completedMissionTargetSlots, contractClaimSiteMission, convoyWreckPocket, driveDisabledRuntime, ensureB2RescueActorOutcomes, isCampaign47aB2Rescue, isMutationRecovery, lowestVacantSlot, missionHostileSpawnPos, missionStoryTargetSpawnPos, mulberryLocal, physicalRoleOf, stableEntityId, wrapAngleLocal } from './missionShared.js';
import { RECORD_KIND, ensureWorldRecords, missionIdentityOf, stableRecordId } from '../world/worldRecords.js';
import { isFirstBoardBuoy, starterRamHail } from '../data/starterJobs.js';
import { QUIET_BERTH_TYPE, SPLIT_MANIFEST_TYPE } from '../data/yardContracts.js';
import { AUTHORED_SET_PIECE_TYPE, CAPITAL_BOSS_TYPE } from '../data/missions.js';
import { QUIET_APPROACH_RANGE_WU } from '../data/missionConditions.js';
import { syncEntityCollisionIndexMembership, syncEntitySectorMembership } from '../core/entityIndex.js';
import { setEntityType } from '../core/entityQuery.js';
import { registerEntityWorldRecordId } from '../world/livingWorldViews.js';
import { CONTRACT_47A_B2_TAG, isStagedAuthoredPiece, missionTargetSlotOf } from './missionShared.js';
import { authoredTenderHaul, isTenderRivalHull, spawnTenderRivals } from '../missions/tenderHaul.js';

function stampSpineTug(state, tug, spineId) {
  const d = tug.data;
  if (d.spineId === spineId && d.spineIndex === 0) return;
  d.spineId = spineId;
  d.spineIndex = 0;
  syncEntityTags(state, tug);
}

export const missionSpawningOps = {
  // =========================================================================================
  // MISSION-TARGET SPAWNING (lazy, deterministic, no spawn:request consumer exists)
  // =========================================================================================
  /**
   * Enemy-catalog archetypes a target-spawning mission can roll at its destination. The exact
   * roster is rolled at spawn, but the POOL is fixed at accept — warming the pool (≤4 unique
   * hulls) covers every roll, plus the escort/claim hauler, claim-site/rescue wasp crews,
   * ghost-pack nest ids, and set-piece/capital encounter actors.
   */
  _missionTargetArchetypes(m) {
    if (isWeighingOperation(m)) return [WEIGHING_WORKSITE.archetype];
    if (authoredCinderRoute(m)) return ['wasp_swarmer'];
    const archetypes = new Set(markArchetypePoolFor(m && m.riskTier));
    if (m && m.storyTarget && m.storyTarget.archetype) archetypes.add(m.storyTarget.archetype);
    if (m && (m.type === 'escort' || m.type === 'salvage_retrieval')) archetypes.add('mule_trader');
    // W-TENDER: the rival queue is two civilian mules holding the Tally scan face — the render
    // lane must pre-decode them like any other placed hull set.
    if (m && authoredTenderHaul(m)) archetypes.add('mule_trader');
    if (m && m.params && m.params.ghostConvoy) { archetypes.add('reaver_pirate'); archetypes.add('wasp_swarmer'); }
    // The restore stub covers these crews' hulls; the live jump projection must name them
    // too or claim-site/rescue spawns decode at the glass.
    if (contractClaimSiteMission(m)) archetypes.add('wasp_swarmer');
    if (m && m.type === 'rescue_under_fire') archetypes.add('wasp_swarmer');
    // Set pieces and capital contracts spawn their encounter's ship actors — same
    // archetype-or-fallback pick as the spawn sites and the restore stub.
    if (m && (m.type === 'authored_set_piece' || m.type === 'capital_boss')) {
      const encounter = m.type === 'capital_boss'
        ? capitalBossEncounter(m.params && m.params.encounterId)
        : authoredEncounterOf(authoredDefinitionOf(m));
      const fallback = m.type === 'capital_boss' ? 'bruiser_brawler' : 'wasp_swarmer';
      for (const actor of (encounter && encounter.actors) || []) {
        if (actor && actor.kind === 'ship') archetypes.add(actor.archetype || fallback);
      }
    }
    return [...archetypes];
  },

  /** Publish the hull set a mission will need so the render lane decodes it before arrival. */
  _emitMissionTargetProjection(m) {
    if (!m || !m.needsTargets) return;
    const archetypes = this._missionTargetArchetypes(m);
    if (!archetypes.length) return;
    this.bus.emit('mission:targetsProjected', {
      missionId: m.id, destSectorId: m.destSectorId || null, archetypes,
    });
  },

  /** On jump intent, project every active mission whose targets live at the charge target. */
  _projectMissionTargetDecodes(targetSectorId) {
    const active = (this.state.missions && this.state.missions.active) || [];
    for (const m of active) {
      if (!m || m.status !== 'active' || !m.needsTargets) continue;
      // W-TENDER: the queue lives at the Customs Gate sector, not at the desk's.
      const liveSectorId = authoredTenderHaul(m)
        ? (m.params && m.params.gateSectorId) || m.destSectorId
        : m.destSectorId;
      if (String(liveSectorId || '') !== String(targetSectorId || '')) continue;
      this._emitMissionTargetProjection(m);
    }
  },

  /** Spawn bounty/patrol hostiles or the escortee if the player is in the mission's target sector. */
  _ensureMissionTargets(m) {
    if (m.params?.mercyIncidentId || m.params?.wreckCourtCaseId) { m.needsTargets = false; return; }
    if (!m.needsTargets) return;
    // A completed tow can remain active until its reporting leg. The periodic
    // repair path must respect the same completion gate as sector entry.
    if (m.type === 'tow_recovery' && m.objectiveTarget > 0 && m.objectiveProgress >= m.objectiveTarget) return;
    // W-TENDER: the run's placed content is the rival queue at the Customs Gate — the target
    // sector for the deferred spawn lifecycle is the gate sector, not the desk's.
    const targetSectorId = authoredTenderHaul(m)
      ? (m.params && m.params.gateSectorId) || m.destSectorId
      : m.destSectorId;
    if (this.state.world.currentSectorId !== targetSectorId) return; // defer until the player arrives
    m.targetEntityIds = (m.targetEntityIds || []).filter((id) => {
      const entity = this.state.entities.get(id);
      return entity && entity.alive !== false;
    });
    // _spawnTargetsFor leads with the same adopt + capital-cast reattach pair — calling them
    // here too paid a second living-actor scan per ensure for identical, idempotent output.
    this._spawnTargetsFor(m);
    this._refreshTrackedMissionNav(m);
  },

  /**
   * Adopt live entities rematerialized from world.records (or still alive with missionTag)
   * into m.targetEntityIds so Continue never double-spawns mission targets.
   * World rematerializes before missions restore; mission deserialize clears targetEntityIds.
   */
  _adoptLiveMissionTargets(m, passLists = null) {
    if (!m || !m.id) return 0;
    const existing = new Set(m.targetEntityIds || []);
    const follow = m.params && m.params.poiSignalFollowup;
    // Race gates are beacons, so they deliberately sit outside the living ship/actor view used
    // by ordinary mission targets. Keep their exact durable identities in the beacon domain or a
    // 15-gate course will look empty on every retry and spawn another 15 physical bodies.
    if (m.type === 'race' && !follow) return this._adoptRaceGateTargets(m, existing);
    // Campaign 47-A B2 uses the existing authored rescue-capsule payload. Adopt it through the
    // cargo-interactable view on Continue instead of respawning the capsule. Authored starter
    // buoys are payloads too; the living-actor view deliberately excludes that type.
    const starterBuoy = m.type === 'tow_recovery' && m.params?.starterJobId === 'starter_pelican' && authoredStarterSite(m);
    const claimBuoy = m.source === 'firstBoard' && isFirstBoardBuoy(m);
    const claimKey = claimBuoy && `mission:${m.id}:0`;
    const claimRecord = claimBuoy && stableRecordId(this.state.meta?.seed || 1, m.destSectorId, RECORD_KIND.MISSION_TARGET, claimKey);
    // Split Manifest's two nets are payloads too. Keep the same live pair when
    // the sector-enter pass follows acceptance or the driver ensures the cast.
    const useJobView = isCampaign47aB2Rescue(m) || starterBuoy || claimBuoy || m.type === SPLIT_MANIFEST_TYPE;
    // Single-pass producer join (chunked restore only): the sector pass walks each
    // view and the rock domain once and buckets bodies by durable mission identity,
    // so this adopt filters only its own bucket instead of re-walking every living
    // actor per mission. The buckets ride the pass object and die with the pass —
    // no retained cache. Callers outside the chunked pass pass nothing and keep
    // the direct walk. Bucket order is snapshot order, so every sort below still
    // chooses the same winner as the full-list filter did.
    let baseList = [];
    let followBase = null;
    if (passLists) {
      const viewKey = useJobView ? 'job' : 'living';
      if (!passLists[viewKey]) {
        const snap = [];
        (useJobView ? forEachJobInteractable : forEachLivingWorldActor)(this.state, (e) => { snap.push(e); });
        const byOwner = new Map();
        for (const e of snap) {
          const mid = missionIdentityOf(e);
          if (mid == null) continue;
          const bucket = byOwner.get(mid);
          if (bucket) bucket.push(e); else byOwner.set(mid, [e]);
        }
        passLists[viewKey] = { snap, byOwner };
      }
      const snapshot = passLists[viewKey];
      followBase = snapshot.snap;
      baseList = (snapshot.byOwner.get(String(cinderTargetOwner(m))) || []).slice();
      // A body spawned for this mission between pass slices (the periodic ensure)
      // is already named in targetEntityIds but absent from the snapshot: merge
      // those live incumbents back so the pass never double-spawns over them.
      for (const id of existing) {
        const e = this.state.entities.get(id);
        if (e && e.alive && !baseList.includes(e)) baseList.push(e);
      }
    } else {
      (useJobView ? forEachJobInteractable : forEachLivingWorldActor)(this.state, (e) => { baseList.push(e); });
    }
    // Tow-recovery cores belong to the rock domain, outside the living-actor view.
    // Only the current promoted mission/slot occupant can survive this adoption boundary.
    // A staged piece parks its rocks on its lane (the rack's balls and reef). The living-actor
    // view never yields asteroids and the cast is never re-issued, so a reload must adopt them
    // here through the rock domain or the lane comes back without its rocks.
    const rockHits = [];
    if (m.type === 'tow_recovery' || isStagedAuthoredPiece(m)) {
      let rockSnap = null;
      if (passLists) {
        if (!passLists.rocks) {
          passLists.rocks = [];
          forEachFieldRock(this.state, (e) => { passLists.rocks.push(e); });
        }
        rockSnap = passLists.rocks;
      }
      const visitRocks = (fn) => {
        if (rockSnap) { for (const e of rockSnap) fn(e); }
        else forEachFieldRock(this.state, fn);
      };
      if (m.type === 'tow_recovery') visitRocks((entity) => {
        if (!entity || entity.alive === false || entity.type !== 'asteroid'
            || this.state.entities.get(entity.id) !== entity
            || physicalRoleOf(entity) !== PHYSICAL_ROLE.SLAG_CORE
            || String(missionIdentityOf(entity)) !== String(m.id)
            || missionTargetSlotOf(entity, m.id) == null) return;
        rockHits.push(entity);
      });
      if (isStagedAuthoredPiece(m)) visitRocks((entity) => {
        if (!entity || entity.alive === false || entity.type !== 'asteroid'
            || this.state.entities.get(entity.id) !== entity
            || String(missionIdentityOf(entity)) !== String(m.id)
            || missionTargetSlotOf(entity, m.id) == null) return;
        rockHits.push(entity);
      });
    }
    // The pass merge above can re-add a tow/staged rock already named in
    // targetEntityIds (rocks never enter the living bucket), so the same body
    // would arrive twice and promote its second copy to a vacant slot.
    // rockHits owns that body at its tail position, exactly as the direct
    // walk placed it; surviving merge order is unchanged.
    if (passLists && rockHits.length) {
      const rockBodies = new Set(rockHits);
      baseList = baseList.filter((e) => !rockBodies.has(e));
    }
    const list = baseList.concat(rockHits);
    if (follow) {
      const exact = (followBase || baseList).concat(rockHits).filter((e) => e && e.alive && !e.isPlayer && e.data
        && e.data.worldRecordId === follow.targetRecordId);
      exact.sort((a, b) => {
        const an = Number(a.id), bn = Number(b.id);
        if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
        const as = String(a.id), bs = String(b.id);
        return as < bs ? -1 : (as > bs ? 1 : 0);
      });
      const retained = exact.find((e) => e.id === follow.entityId)
        || exact.find((e) => existing.has(e.id))
        || exact[0]
        || null;
      m.targetEntityIds = [];
      if (!retained) {
        follow.entityId = null;
        return 0;
      }
      for (const e of exact) {
        if (e !== retained) e.alive = false;
      }
      this._stampMissionTargetIdentity(retained, m, 0);
      this._configurePoiSignalTarget(retained, m);
      m.targetEntityIds.push(retained.id);
      return existing.has(retained.id) ? 0 : 1;
    }
    const candidates = list.filter((e) => {
      if (!e || !e.alive || e.isPlayer) return false;
      if (isWeighingOperation(m) && !isWeighingTarget(this.state, m, e, missionTargetSlotOf(e, m.id))) return false;
      // W-TENDER: the rival haulers are civilian world content, not the run's targets. They are
      // tracked only on the module's own ledger (m.tender.rivals), so the map never marks them
      // as objectives to engage — by the runtime stamp on a fresh spawn, or by the durable
      // mission identity a rematerialized hull keeps after reload (capture drops tenderRivalOf).
      if (isTenderRivalHull(e, m)) return false;
      if (isSpineBreakOperation(m) && e.data?.escortee === 'lead') {
        const worksite = ensureSpineBreakWorksite(m);
        const data = e.data;
        const unboundLegacy = worksite.tugId == null && data.spineBreakMissionId == null
          && data.spineBreakTug !== true && String(data.missionTag) === String(m.id);
        const sameId = e.id === worksite.tugId || (this._spineBreakSaveRestorePending === true
          && data.spineBreakTugId === worksite.tugId);
        if (!unboundLegacy && (!sameId || data.spineBreakTug !== true
            || data.spineBreakTugIdentity !== worksite.tugIdentity
            || String(data.spineBreakMissionId) !== String(m.id)
            || data.spineBreakAttempt !== worksite.attempt || data.spineId !== worksite.spineId
            || data.spineBreakTugGeneration !== worksite.tugGeneration
            || (this._spineBreakSaveRestorePending !== true
              && (e.occupantGeneration ?? null) !== worksite.tugGeneration))) return false;
      }
      if (starterBuoy && (e.type !== 'payload' || e.data?.physicalRole !== PHYSICAL_ROLE.SLAG_CORE
        || e.data?.starterWorkdayVersion !== m.params.starterWorkdayVersion
        || e.data?.starterJobId !== m.params.starterJobId || e.data?.starterStep !== m.params.starterStep)) return false;
      if (claimBuoy && (e.type !== 'payload' || e.data?.physicalRole !== PHYSICAL_ROLE.SLAG_CORE
        || e.data.firstBoardId !== m.params.firstBoardId || e.data.claimBuoyVersion !== m.params.claimBuoyVersion
        || e.data.identityKey !== claimKey || e.data.worldRecordId !== claimRecord
        || missionTargetSlotOf(e, m.id) !== 0 || e.data.starterJobId
        || [e.homeSectorId, e.sectorId, e.data.homeSectorId, e.data.sectorId].some(id => id && id !== m.destSectorId))) return false;
      const mid = missionIdentityOf(e);
      return mid != null && String(mid) === String(cinderTargetOwner(m));
    });
    candidates.sort((a, b) => {
      const aSlot = missionTargetSlotOf(a, cinderTargetOwner(m));
      const bSlot = missionTargetSlotOf(b, cinderTargetOwner(m));
      if (aSlot != null && bSlot != null && aSlot !== bSlot) return aSlot - bSlot;
      if (aSlot != null) return -1;
      if (bSlot != null) return 1;
      return stableEntityId(a.id).localeCompare(stableEntityId(b.id));
    });
    let adopted = 0;
    const usedSlots = new Set();
    const b2Outcomes = isCampaign47aB2Rescue(m) ? ensureB2RescueActorOutcomes(m) : null;
    const usedB2ActorIndices = new Map();
    const ordered = [];
    for (const e of candidates) {
      let slot = missionTargetSlotOf(e, cinderTargetOwner(m));
      // A Weighing hull keeps its exact authored slot. Do not repair a duplicate or
      // completed survivor into a new target and thereby fabricate a fresh formation.
      if (isWeighingOperation(m) && (usedSlots.has(slot) || completedMissionTargetSlots(m).has(slot))) {
        // Only an authenticated exact-owned stale duplicate reaches this branch.
        // Disarm its detector stamp; never promote it to a fourth quarry.
        e.data.helixFalseFlag = false;
        continue;
      }
      if (authoredCinderRoute(m) && (!Number.isInteger(slot) || slot < 0 || slot >= 3
        || usedSlots.has(slot) || completedMissionTargetSlots(m).has(slot))) {
        // Same finite cast only: never rename a duplicate/cleared survivor to a fourth Wasp.
        // These exact-owned stale duplicates have no new kill, reward or replacement slot.
        if (Number.isInteger(slot) && slot >= 0 && slot < 3) e.alive = false;
        continue;
      }
      if (claimBuoy && usedSlots.has(slot)) continue;
      if (m.params?.rescueFrameId && (usedSlots.has(slot) || completedMissionTargetSlots(m).has(slot))) continue;
      if (slot == null || usedSlots.has(slot)) slot = lowestVacantSlot(usedSlots);
      usedSlots.add(slot);
      // Re-stamp durable mission identity if rematerialize omitted a field. Never compact a
      // survivor merely because a lower slot is absent; its mission+slot identity is the save seam.
      this._stampMissionTargetIdentity(e, m, slot);
      stampCinderWasp(m, e, slot);
      stampWeighingTarget(this.state, m, e, slot);
      if (b2Outcomes) {
        const role = physicalRoleOf(e);
        const actor = role === PHYSICAL_ROLE.POD
          ? b2RescueActorForRole(m, PHYSICAL_ROLE.POD)
          : role === PHYSICAL_ROLE.ESCORT
            ? b2RescueActorForRole(m, PHYSICAL_ROLE.ESCORT) : null;
        if (actor) {
          const count = b2RescueActorCount(m, actor,
            role === PHYSICAL_ROLE.POD ? 'podCount' : 'escortCount');
          const used = usedB2ActorIndices.get(role) || new Set();
          let actorIndex = b2RescueActorIndexFromEntity(m, e, actor, role);
          const savedActorId = e.data && e.data.missionActorId;
          if (savedActorId && actorIndex >= 0
            && b2Outcomes[b2RescueActorIdentity(m, actor, actorIndex)]) {
            e.alive = false;
            continue;
          }
          if (savedActorId && actorIndex >= 0 && used.has(actorIndex)) {
            // Duplicate persistent copies of one authored actor must never become a second cast
            // member merely because Continue materialized both records.
            e.alive = false;
            continue;
          }
          const available = (index) => index >= 0 && index < count
            && !used.has(index)
            && !b2Outcomes[b2RescueActorIdentity(m, actor, index)];
          if (!available(actorIndex)) {
            actorIndex = -1;
            for (let index = 0; index < count; index++) {
              if (available(index)) { actorIndex = index; break; }
            }
          }
          if (actorIndex < 0) {
            // A terminal actor from an older save has no live work left to own.
            e.alive = false;
            continue;
          }
          used.add(actorIndex);
          usedB2ActorIndices.set(role, used);
          e.data.missionActorId = b2RescueActorIdentity(m, actor, actorIndex);
        }
      }
      ordered.push({ id: e.id, slot });
      if (!existing.has(e.id)) adopted++;
      if (e.data && e.data.escortee === 'lead') {
        m._escorteeId = e.id;
        m._escorteeGeneration = occupantGenerationOf(e);
        m._escorteeArrived = !!m._escorteeArrived;
      }
    }
    ordered.sort((a, b) => a.slot - b.slot || stableEntityId(a.id).localeCompare(stableEntityId(b.id)));
    m.targetEntityIds = ordered.map((entry) => entry.id);
    if (isSpineBreakOperation(m)) adopted += this._adoptSpineBreakContainers(m);
    return adopted;
  },

  _adoptSpineBreakContainers(m) {
    if (!isSpineBreakOperation(m)) return 0;
    const existing = new Set(m.targetEntityIds || []);
    const missionId = String(m.id);
    const worksite = ensureSpineBreakWorksite(m);
    if (!worksite) return 0;
    const savedTugId = worksite.tugId;
    const savedTugGeneration = worksite.tugGeneration;
    const tug = m._escorteeId != null && this.state.entities.get(m._escorteeId);
    if (tug && tug.alive !== false && tug.data?.escortee === 'lead'
        && String(tug.data?.missionTag) === missionId) {
      const tugIdentity = spineBreakTugIdentity(m, worksite.attempt);
      const tugIdMatches = worksite.tugId === tug.id
        || (this._spineBreakSaveRestorePending === true && tug.data?.spineBreakTugId === savedTugId);
      const recorded = worksite.tugId === tug.id
        || (this._spineBreakSaveRestorePending === true && tugIdMatches);
      const recordedIdentity = worksite.tugIdentity === tugIdentity
        && tug.data?.spineBreakTugIdentity === tugIdentity
        && String(tug.data?.spineBreakMissionId) === missionId
        && tug.data?.spineBreakAttempt === worksite.attempt
        && tug.data?.spineId === worksite.spineId
        && tug.data?.spineBreakTugGeneration === savedTugGeneration
        && (worksite.tugGeneration === (tug.occupantGeneration ?? null)
          || this._spineBreakSaveRestorePending === true);
      const unbound = worksite.tugId == null && !tug.data?.spineBreakMissionId;
      const current = recorded && recordedIdentity
        ? tug.data?.spineBreakTug === true
          && String(tug.data?.spineBreakMissionId) === missionId
          && tug.data?.spineBreakAttempt === worksite.attempt
          && tug.data?.spineId === worksite.spineId
        : unbound;
      if (current) {
        worksite.tugId = tug.id;
        worksite.tugGeneration = tug.occupantGeneration ?? null;
        tug.flags = tug.flags || {};
        tug.flags.persistent = true;
        tug.data.spineBreakTug = true;
        tug.data.spineBreakTugId = tug.id;
        tug.data.spineBreakTugIdentity = tugIdentity;
        tug.data.spineBreakMissionId = missionId;
        tug.data.spineBreakAttempt = worksite.attempt;
        tug.data.spineBreakTugGeneration = worksite.tugGeneration;
        stampSpineTug(this.state, tug, worksite.spineId);
      }
    }
    const byIndex = new Map();
    forEachJobInteractable(this.state, (entity) => {
      if (!entity || entity.alive === false || entity.type !== 'payload') return;
      const data = entity.data || {};
      if (data.spineBreakContainer !== true || String(data.spineBreakMissionId) !== missionId) return;
      const slot = Number(data.spineBreakIndex);
      const identity = Number.isInteger(slot) ? spineBreakContainerIdentity(m, slot, worksite.attempt) : null;
      const saved = worksite.containers.find((row) => row.index === slot);
      const savedIdentityMatches = saved?.identity === identity
        && (saved.id === entity.id || this._spineBreakSaveRestorePending === true)
        && (saved.id === entity.id || data.spineBreakTugId === savedTugId);
      const current = Number.isInteger(slot) && slot >= 0 && slot < SPINE_BREAK_CONTAINER_COUNT
        && data.spineBreakAttempt === worksite.attempt
        && data.spineBreakIdentity === identity
        && data.spineBreakTugIdentity === worksite.tugIdentity
        && (data.spineId === worksite.spineId
          || (data.spineLoose === true && data.lostFromSpineId === worksite.spineId))
        && worksite.tugId != null
        && data.spineBreakTugId === savedTugId
        && data.spineBreakTugGeneration === savedTugGeneration
        && savedIdentityMatches
        && (saved.generation == null || saved.generation === (entity.occupantGeneration ?? null)
          || this._spineBreakSaveRestorePending === true);
      if (!current) {
        const remove = this.helpers?.removeEntity;
        if (typeof remove === 'function') remove(entity.id, { immediate: true, reason: 'spine_break_stale_cast' });
        else entity.alive = false;
        return;
      }
      const found = byIndex.get(slot);
      if (!found) byIndex.set(slot, entity);
    });
    const ordered = [...byIndex.entries()].sort((a, b) => a[0] - b[0]);
    for (const saved of worksite.containers) {
      if (!byIndex.has(saved.index)) noteSpineBreakDisposition(m, saved.index, 'lost');
    }
    const keep = new Set(ordered.map(([, entity]) => entity.id));
    forEachJobInteractable(this.state, (entity) => {
      if (!entity || entity.alive === false || entity.type !== 'payload') return;
      const data = entity.data || {};
      if (data.spineBreakContainer !== true || String(data.spineBreakMissionId) !== missionId
          || data.spineBreakAttempt !== worksite.attempt
          || (data.spineId !== worksite.spineId
            && !(data.spineLoose === true && data.lostFromSpineId === worksite.spineId))) return;
      if (keep.has(entity.id)) return;
      const remove = this.helpers?.removeEntity;
      if (typeof remove === 'function') remove(entity.id, { immediate: true, reason: 'spine_break_duplicate_cast' });
      else entity.alive = false;
    });
    worksite.containers = [];
    for (const [slot, entity] of ordered) {
      entity.data.meridianMissionOwnedCargo = true;
      entity.data.spineBreakIdentity = spineBreakContainerIdentity(m, slot, worksite.attempt);
      entity.data.spineBreakTugIdentity = worksite.tugIdentity;
      entity.data.spineBreakTugId = worksite.tugId;
      entity.data.spineBreakTugGeneration = worksite.tugGeneration;
      worksite.containers.push({ index: slot, id: entity.id,
        generation: entity.occupantGeneration ?? null,
        identity: spineBreakContainerIdentity(m, slot, worksite.attempt),
        attempt: worksite.attempt, spineId: worksite.spineId });
      this._stampMissionTargetIdentity(entity, m, 100 + slot);
      if (!existing.has(entity.id)) m.targetEntityIds.push(entity.id);
    }
    return ordered.filter(([, entity]) => !existing.has(entity.id)).length;
  },

  _ensureSpineBreakWorksite(m) {
    if (!isSpineBreakOperation(m)) return 0;
    const state = this.state;
    const helpers = this.helpers;
    const worksite = ensureSpineBreakWorksite(m);
    const tug = m._escorteeId != null && state.entities.get(m._escorteeId);
    if (!worksite || !tug || tug.alive === false) return 0;

    const tugData = tug.data || (tug.data = {});
    const tugIdentity = spineBreakTugIdentity(m, worksite.attempt);
    const savedTugId = worksite.tugId;
    const tugIdMatches = worksite.tugId === tug.id
      || (this._spineBreakSaveRestorePending === true && tugData.spineBreakTugId === savedTugId);
    const recorded = tugIdMatches
      && worksite.tugIdentity === tugIdentity
      && tugData.spineBreakTugIdentity === tugIdentity
      && String(tugData.spineBreakMissionId) === String(m.id)
      && tugData.spineBreakAttempt === worksite.attempt
      && tugData.spineId === worksite.spineId
      && tugData.spineBreakTugGeneration === worksite.tugGeneration
      && (worksite.tugGeneration === (tug.occupantGeneration ?? null)
        || this._spineBreakSaveRestorePending === true);
    const unbound = worksite.tugId == null && !tugData.spineBreakMissionId
      && tugData.escortee === 'lead' && String(tugData.missionTag) === String(m.id);
    const current = recorded
      ? tugData.spineBreakTug === true && String(tugData.spineBreakMissionId) === String(m.id)
        && tugData.spineBreakAttempt === worksite.attempt && tugData.spineId === worksite.spineId
      : unbound;
    if (!current) {
      m._escorteeId = null;
      m._escorteeArrived = false;
      m.needsTargets = true;
      return 0;
    }
    if (recorded && this._spineBreakSaveRestorePending === true
        && (worksite.tugId !== tug.id
          || worksite.tugGeneration !== (tug.occupantGeneration ?? null))) {
      this._adoptSpineBreakContainers(m);
      if (worksite.tugId !== tug.id
          || worksite.tugGeneration !== (tug.occupantGeneration ?? null)) {
        m._escorteeId = null;
        m._escorteeArrived = false;
        m.needsTargets = true;
        return 0;
      }
    }
    worksite.tugId = tug.id;
    worksite.tugGeneration = tug.occupantGeneration ?? null;
    const tugFlags = tug.flags || (tug.flags = {});
    // The operation's one convoy lead is also the spine tug. Persist that exact hull with its
    // mission-owned payload so Continue restores one cast instead of replacing its tow authority.
    tugFlags.persistent = true;
    tugData.spineBreakTug = true;
    tugData.spineBreakTugId = tug.id;
    tugData.spineBreakTugGeneration = worksite.tugGeneration;
    tugData.spineBreakTugIdentity = tugIdentity;
    tugData.spineBreakMissionId = String(m.id);
    tugData.spineBreakAttempt = worksite.attempt;
    stampSpineTug(state, tug, worksite.spineId);

    const present = this._adoptSpineBreakContainers(m);
    const byIndex = new Set(worksite.containers.map((row) => row.index));
    const forbidden = new Set([...(worksite.lostIndices || []), ...(worksite.stolenIndices || [])]);
    const hash = typeof helpers.hash32 === 'function' ? helpers.hash32 : hash32;
    const seed = hash((state.meta && state.meta.seed) || 1, m.id, 'spine-break', worksite.attempt);
    const rng = helpers.mulberry32 ? helpers.mulberry32(seed) : mulberryLocal(seed);
    let spawned = 0;
    for (let slot = 0; slot < SPINE_BREAK_CONTAINER_COUNT; slot++) {
      if (byIndex.has(slot) || forbidden.has(slot)) continue;
      const layout = spineBreakContainerLayout(tug.pos || { x: 0, z: 0 }, slot, rng, SPINE_BREAK_CONFIG);
      const pod = spawnJettisonedCargoPod(state, {
        pos: layout.pos,
        vel: layout.vel,
        commodityId: 'cmdty_electronics',
        amount: 6,
        unitMass: 6,
        ownerName: 'Meridian Trade Syndicate',
        factionId: 'faction_mts',
      }, helpers);
      if (!pod) continue;
      pod.data = pod.data || {};
      pod.data.spineBreakContainer = true;
      pod.data.spineBreakIdentity = spineBreakContainerIdentity(m, slot, worksite.attempt);
      pod.data.spineBreakTugIdentity = worksite.tugIdentity;
      pod.data.spineBreakMissionId = String(m.id);
      pod.data.spineBreakIndex = slot;
      pod.data.spineBreakAttempt = worksite.attempt;
      pod.data.meridianMissionOwnedCargo = true;
      pod.data.spineBreakTugId = tug.id;
      pod.data.spineBreakTugGeneration = worksite.tugGeneration;
      pod.data.spineId = worksite.spineId;
      pod.data.spineIndex = slot + 1;
      pod.data.cargoValueCr = SPINE_BREAK_CONTAINER_VALUE_CR - slot * 150;
      pod.data.authoredLoose = slot >= SPINE_BREAK_HEAD_LINKED;
      pod.data.encounterId = `mission:${m.id}:attempt:${worksite.attempt}`;
      syncEntityTags(state, pod);
      worksite.containers.push({ index: slot, id: pod.id,
        generation: pod.occupantGeneration ?? null,
        identity: spineBreakContainerIdentity(m, slot, worksite.attempt),
        attempt: worksite.attempt, spineId: worksite.spineId });
      this._stampMissionTargetIdentity(pod, m, 100 + slot);
      m.targetEntityIds.push(pod.id);
      byIndex.add(slot);
      spawned++;
    }
    if (byIndex.size + forbidden.size >= SPINE_BREAK_CONTAINER_COUNT) worksite.status = 'active';
    if (spawned || present) this.bus.emit('mission:updated', { missionId: m.id, spineBreakContainers: byIndex.size });
    return spawned;
  },

  _refreshSpineBreakProgress(m) {
    if (!isSpineBreakOperation(m)) return null;
    const outcome = spineBreakOutcome(this.state, m);
    const worksite = ensureSpineBreakWorksite(m);
    if (!worksite) return outcome;
    const changed = m.objectiveProgress !== outcome.recoupled
      || m.objectiveTarget !== outcome.goal;
    m.objectiveTarget = outcome.goal;
    m.objectiveProgress = outcome.recoupled;
    if (outcome.status === 'unrecoverable') worksite.status = 'unrecoverable';
    else if (outcome.status === 'spine_recoupled') worksite.status = 'ready';
    else if (worksite.status !== 'retrying' && worksite.status !== 'completed') worksite.status = 'active';
    if (changed) {
      this._refreshTrackedMissionNav(m);
      this.bus.emit('mission:updated', { missionId: m.id, objectiveProgress: outcome.recoupled,
        objectiveTarget: outcome.goal, spineBreakOutcome: outcome.status });
    }
    return outcome;
  },

  _retireSpineBreakContainers(m) {
    if (!isSpineBreakOperation(m)) return 0;
    const missionId = String(m.id);
    const rows = queryLane(this.state, 'payloads', this._spineBreakRetireScratch || (this._spineBreakRetireScratch = []), 'list');
    let retired = 0;
    for (let i = 0; i < rows.length; i++) {
      const entity = rows[i];
      if (!entity || entity.alive === false || entity.type !== 'payload') continue;
      const data = entity.data || {};
      if (data.spineBreakContainer !== true || String(data.spineBreakMissionId) !== missionId) continue;
      const remove = this.helpers && this.helpers.removeEntity;
      if (typeof remove === 'function') remove(entity.id, { immediate: true, reason: 'spine_break_retry' });
      else entity.alive = false;
      retired++;
    }
    rows.length = 0;
    return retired;
  },

  _retrySpineBreakAttempt(m, destroyed) {
    if (!isSpineBreakOperation(m)) return false;
    const worksite = ensureSpineBreakWorksite(m);
    if (!worksite || worksite.retries >= SPINE_BREAK_MAX_RETRIES) return false;
    const oldTugId = m._escorteeId;
    const oldTug = oldTugId != null && this.state.entities.get(oldTugId);
    worksite.attemptHistory.push({
      attempt: worksite.attempt,
      spineId: worksite.spineId,
      status: 'retrying',
      reason: destroyed?.reason || 'worksite_lost',
      lostIndices: [...worksite.lostIndices],
      stolenIndices: [...worksite.stolenIndices],
      endedAt: Number(this.state.simTime) || 0,
    });
    worksite.attemptHistory = worksite.attemptHistory.slice(-SPINE_BREAK_MAX_RETRIES - 1);
    this._retireSpineBreakContainers(m);
    if (oldTug && oldTug.alive !== false && oldTug.data?.spineBreakTug === true
        && String(oldTug.data.spineBreakMissionId) === String(m.id)
        && oldTug.data.spineBreakAttempt === worksite.attempt) {
      const remove = this.helpers && this.helpers.removeEntity;
      if (typeof remove === 'function') remove(oldTug.id, { immediate: true, reason: 'spine_break_retry' });
      else oldTug.alive = false;
    }
    worksite.retries++;
    worksite.attempt++;
    worksite.spineId = spineBreakSpineId(m, worksite.attempt);
    worksite.status = 'retrying';
    worksite.tugId = null;
    worksite.tugGeneration = null;
    worksite.tugIdentity = spineBreakTugIdentity(m, worksite.attempt);
    worksite.containers = [];
    worksite.lostIndices = [];
    worksite.stolenIndices = [];
    m.targetEntityIds = (m.targetEntityIds || []).filter((id) => id !== destroyed?.id && id !== oldTugId
      && this.state.entities.get(id)?.alive !== false
      && this.state.entities.get(id)?.data?.spineBreakContainer !== true);
    m._escorteeId = null;
    m._escorteeArrived = false;
    m.needsTargets = true;
    m.params = m.params || {};
    m.params.convoyTotal = 0;
    m.params.convoyLost = 0;
    this._nextMissionSpawnRetryTick = 0;
    this.bus.emit('comms:popup', {
      id: `spine_break_retry_${m.id}_${worksite.attempt}`,
      sender: 'MERIDIAN TRADE SYNDICATE', category: 'mission', ttl: 7,
      text: 'Tug lost. Meridian has sent a replacement train with a fresh manifest. Re-couple three boxes to close the operation.',
    });
    this.bus.emit('mission:updated', { missionId: m.id, spineBreakRetry: worksite.retries });
    return true;
  },

  /**
   * Reattach authored race buoys from the entityList beacon domain. Race markers are visual
   * mission furniture, not actors, and therefore cannot be recovered through
   * forEachLivingWorldActor. Existing target ids win per gate slot so Continue preserves the
   * canonical identity; only exact same-mission gate duplicates are retired.
   */
  _adoptRaceGateTargets(m, existing = new Set()) {
    const params = m.params || {};
    const gates = Array.isArray(params.gates) ? params.gates : [];
    if (!gates.length) return 0;
    const closedFinal = params.racingContractId && params.closedCircuit ? gates.length - 1 : -1;
    const validSlot = (slot) => Number.isInteger(slot) && slot >= 0 && slot < gates.length
      && slot !== closedFinal;
    const state = this.state;
    const list = queryTypes(state, 'beacon', this._raceGateScratch || (this._raceGateScratch = []), 'list');
    const targetOrder = new Map((Array.isArray(m.targetEntityIds) ? m.targetEntityIds : [])
      .map((id, index) => [id, index]));
    const bySlot = new Map();
    const retire = [];
    const ownedGate = (entity) => {
      if (!entity || entity.alive === false || entity.isPlayer || entity.type !== 'beacon') return false;
      const data = entity.data;
      return !!(data && data.physicalRole === PHYSICAL_ROLE.GATE
        && data.missionTag != null && String(data.missionTag) === String(m.id));
    };
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (!ownedGate(entity)) continue;
      const slot = Number(entity.data && entity.data.raceGateIndex);
      if (!validSlot(slot)) {
        // A closed-circuit finish marker or a slot from an older course revision cannot be a
        // current target. It is safe to retire only with both exact mission and gate-role proof.
        retire.push(entity);
        continue;
      }
      const rows = bySlot.get(slot) || [];
      rows.push({ entity, existing: existing.has(entity.id) });
      bySlot.set(slot, rows);
    }
    list.length = 0;
    const canonical = new Map();
    const stableCandidateOrder = (a, b) => {
      if (a.existing !== b.existing) return a.existing ? -1 : 1;
      const ao = targetOrder.get(a.entity.id);
      const bo = targetOrder.get(b.entity.id);
      if (ao != null && bo != null && ao !== bo) return ao - bo;
      if (ao != null) return -1;
      if (bo != null) return 1;
      return stableEntityId(a.entity.id).localeCompare(stableEntityId(b.entity.id));
    };
    for (const [slot, rows] of bySlot) {
      rows.sort(stableCandidateOrder);
      const keeper = rows[0];
      canonical.set(slot, keeper.entity);
      for (let i = 1; i < rows.length; i++) retire.push(rows[i].entity);
    }
    // Remove only exact-owned duplicate markers. Foreign beacons at the same gate index remain
    // untouched, as do malformed rows without an exact mission identity.
    const remove = this.helpers && this.helpers.removeEntity;
    const retired = new Set();
    for (const entity of retire) {
      if (!ownedGate(entity) || retired.has(entity.id)) continue;
      retired.add(entity.id);
      if (typeof remove === 'function') {
        if (!remove(entity.id, { immediate: true, reason: 'race_gate_duplicate' })) entity.alive = false;
      } else {
        entity.alive = false;
      }
    }
    let adopted = 0;
    const ordered = [];
    for (let slot = 0; slot < gates.length; slot++) {
      const entity = canonical.get(slot);
      if (!entity || entity.alive === false) continue;
      // Gate markers are presentation-owned and must stay out of the native physics body set,
      // including Continue-adopted rows authored before this explicit contract was added.
      entity.physicsBody = false;
      this._stampMissionTargetIdentity(entity, m, slot);
      ordered.push({ slot, id: entity.id });
      if (!existing.has(entity.id)) adopted++;
    }
    m.targetEntityIds = ordered.map((entry) => entry.id);
    return adopted;
  },

  _configurePoiSignalTarget(ent, m) {
    const follow = m && m.params && m.params.poiSignalFollowup;
    if (!ent || !follow) return false;
    ent.team = 2;
    ent.factionId = null;
    setEntityType(this.state, ent, follow.targetType);
    if (ent.collides !== false) bumpCollidesFlipEpoch();
    ent.collides = false;
    // The flip leaves a permanent stale member otherwise: the entity stays alive as the scan
    // objective, so the collidables/spatial buckets it was appended under carry it forever.
    syncEntityCollisionIndexMembership(this.state && this.state.entityIndex, ent);
    ent.data = ent.data || {};
    ent.data.poiType = follow.targetType;
    ent.data.kind = follow.targetType;
    ent.data.scanLabel = follow.targetLabel;
    ent.data.durable = true;
    delete ent.data.ai;
    follow.entityId = ent.id;
    return true;
  },

  _retireRescueSlot(m, actor) {
    const slot = missionTargetSlotOf(actor, m.id);
    if (slot == null) return;
    const spent = completedMissionTargetSlots(m);
    spent.add(slot);
    m.completedTargetSlots = [...spent].sort((a, b) => a - b);
  },

  /**
   * Stamp homeSectorId + missionId/missionTag/missionPinned + stable worldRecordId before
   * first demotion so capture/kill/Continue keep one mission-target identity.
   */
  _stampMissionTargetIdentity(ent, m, seq) {
    if (!ent || !m) return;
    if (!ent.data) ent.data = {};
    // W-TENDER: the run's placed hulls are the rival queue at the Customs Gate, so they (and their
    // world records) are filed under the gate sector, not the desk's destSectorId.
    const missionSectorId = authoredTenderHaul(m)
      ? (m.params && m.params.gateSectorId) || m.destSectorId
      : m.destSectorId;
    const sectorId = missionSectorId
      || ent.homeSectorId
      || ent.data.homeSectorId
      || (this.state.world && this.state.world.currentSectorId);
    const targetOwner = cinderTargetOwner(m);
    // World records retain mission/slot identity, not optional story dressing. Authenticate
    // the existing record BEFORE the generic identity writer below can repair its owner tags.
    const b2Key = `mission:${m.id}:0`;
    const restoreB2Mark = m.status === 'active' && m.storyTag === CONTRACT_47A_B2_TAG
      && m.type === 'bounty_hunt' && m.storyTarget?.id === 'npc_elroy'
      && m.storyTarget?.role === 'register_mark' && seq === 0
      && ent.type === 'ship' && ent.alive !== false
      && ent.data.missionId === m.id
      && missionTargetSlotOf(ent, m.id) === 0 && ent.data.identityKey === b2Key
      && ent.data.worldRecordId === stableRecordId((this.state.meta && this.state.meta.seed) || 1,
        m.destSectorId, RECORD_KIND.MISSION_TARGET, b2Key)
      && [ent.homeSectorId, ent.data.homeSectorId, ent.data.sectorId]
        .every(id => id == null || id === m.destSectorId);
    // Registry names a civilian holding for inspection, not a swarmer assault. Authenticate
    // fresh authoring or the exact durable slot before generic stamping can repair owner tags.
    const registryContract = m.storyTag === CONTRACT_47A_B2_TAG
      && m.type === 'bounty_hunt' && m.destSectorId === 'sector_charon_expanse'
      && m.storyTarget?.id === 'npc_elroy' && m.storyTarget?.role === 'register_mark';
    const registryHold = registryContract && m.status === 'active' && seq === 0
      && ent.type === 'ship' && ent.alive !== false
      // Only an authenticated durable slot can override a divergent legacy
      // tag. On a fresh hull that tag may be the only ownership evidence.
      && (ent.data.missionTag == null || ent.data.missionTag === m.id || restoreB2Mark)
      && (ent.data.missionId == null || ent.data.missionId === m.id)
      && (ent.data.missionTargetSlot == null || ent.data.missionTargetSlot === 0)
      && (ent.data.identityKey == null || ent.data.identityKey === b2Key)
      && (ent.data.worldRecordId == null || ent.data.worldRecordId === stableRecordId(
        (this.state.meta && this.state.meta.seed) || 1, m.destSectorId, RECORD_KIND.MISSION_TARGET, b2Key))
      && [ent.homeSectorId, ent.data.homeSectorId, ent.data.sectorId]
        .every(id => id == null || id === m.destSectorId)
      && (ent.data.storyTargetId === 'npc_elroy' && ent.data.storyTargetRole === 'register_mark'
        || restoreB2Mark
          && (ent.data.storyTargetId == null || ent.data.storyTargetId === 'npc_elroy')
          && (ent.data.storyTargetRole == null || ent.data.storyTargetRole === 'register_mark'));
    // Do not manufacture Registry eligibility by overwriting a foreign owner/slot on the
    // first pass and accepting it on the next. Leave rejected provenance untouched. This is
    // the single authored civilian only; ordinary contracts retain their generic stamping.
    if (registryContract && !registryHold) return;
    // Physical actors have an authored identity as well as a salvage verb. Restore the
    // label from the accepted encounter on both spawn and Continue; salvageActions keeps
    // authoredScanLabel while refreshing its canonical action and remaining stock.
    if (ent.type === 'wreck' && ent.data.missionTag === targetOwner) {
      const actor = authoredEncounterOf(authoredDefinitionOf(m))?.actors
        ?.find(row => row.role === ent.data.physicalRole);
      if (actor && actor.kind !== 'ship' && actor.kind !== 'asteroid') {
        ent.data.authoredScanLabel = actor.scanLabel || actor.role;
        ent.data.scanLabel = ent.data.authoredScanLabel;
      }
    }
    ent.data.missionTag = targetOwner;
    ent.data.missionId = targetOwner;
    ent.data.missionPinned = true;
    const combatTarget = m.type === 'bounty_hunt' || m.type === 'patrol_clear';
    const physicalTarget = PHYSICAL_TYPE_SET.has(m.type);
    const durableSlot = (combatTarget || physicalTarget)
      ? Math.max(0, seq | 0)
      : (missionTargetSlotOf(ent, m.id) ?? Math.max(0, seq | 0));
    if (combatTarget || physicalTarget) {
      ent.data.missionTargetSlot = durableSlot;
    }
    // Accepted combat contracts are the authored authority that makes their tagged quarry a
    // legal hostile. Stamp the existing scanner/engagement context here so fresh spawns and
    // Continue-adopted targets agree, without widening ambient team mismatch into hostility.
    // Lawful actors still resolve through scanner's earlier WANTED/securityTargetId gate.
    if ((m.type === 'bounty_hunt' || m.type === 'patrol_clear') && ent.data.ai) {
      const ai = ent.data.ai;
      const playerId = this.state.playerId;
      const player = this.state.entities && this.state.entities.get(playerId);
      ai.spawnContext = 'mission';
      ai.squadId = `mission:${targetOwner}`;
      ai.preferredRole = 'attack';
      ai.motive = 'accepted_combat_contract';
      ai.engagementTrigger = 'accepted_warrant';
      ai.zoneId = ent.data.storyTargetZoneId || m.storyTarget && m.storyTarget.zoneId || ai.zoneId;
      if (player && player.team != null) {
        ai.hostileTeams = [player.team];
      }
      // Re-stamp person identity from the mission record: Continue-adopted hosts restore
      // `ai.name` through the durable record but not `data.name`/`scanLabel`, so a rematerialized
      // mark (or ghost-pack anchor) must be re-dressed here to keep its face on the scanner. Only
      // the mark's own host takes the identity — pack-mates sharing the mission tag stay anonymous,
      // and a stale label on a rematerialized host is overwritten to match.
      if (m.storyTarget && m.storyTarget.name
        && (durableSlot === 0 || ent.data.storyTargetId === m.storyTarget.id)) {
        if (restoreB2Mark) {
          // A conflicting identity is evidence, not an omission: leave it for the waypoint
          // validator to reject. Fresh spawns already carry these fields.
          ent.data.storyTargetId ??= m.storyTarget.id;
          ent.data.storyTargetRole ??= m.storyTarget.role;
        }
        ent.data.name = m.storyTarget.name;
        ent.data.scanLabel = m.storyTarget.label || m.storyTarget.name;
        ent.data.ai.name = m.storyTarget.name;
      }
    }
    if (registryHold && ent.data.ai) {
      const ai = ent.data.ai;
      // Existing passive authority suppresses offensive fire and AI propulsion only. The
      // ordinary hull, collision body, damage and Line remain live; no pose or vitals change.
      ai.passive = true;
      ai.allowPassiveManeuver = false;
      ai.roe = RulesOfEngagement.HOLD_FIRE;
      ai.motive = 'registry_writ_hold';
      ai.engagementTrigger = 'await_registry_scan';
      ai.hostileTeams = [];
      ai.postureBaseActivity = null;
      if (ai.activity?.kind !== ActivityKind.HAIL_HOLD || ai.activity?.reason !== 'registry_writ_hold') {
        ai.activity = normalizeActivity({ kind: ActivityKind.HAIL_HOLD, reason: 'registry_writ_hold',
          anchor: ent.pos, leashRadius: 60, startedTick: this.state?.tick, targetId: null });
      }
      if (ent.data.combat) ent.data.combat.targetId = null;
    }
    ent.flags = ent.flags || {};
    ent.flags.missionPinned = true;
    if (sectorId) {
      ent.homeSectorId = sectorId;
      ent.data.homeSectorId = sectorId;
      if (ent.data.sectorId == null) ent.data.sectorId = sectorId;
      syncEntitySectorMembership(this.state && this.state.entityIndex, ent);
    }
    if (ent.data.worldRecordId || !sectorId) {
      registerStarterBuoyTow(this.state,ent,m);
      registerMassScaleTow(this.state,ent,m);
      return;
    }
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    const key = `mission:${targetOwner}:${durableSlot}`;
    ent.data.worldRecordId = stableRecordId(seed, sectorId, RECORD_KIND.MISSION_TARGET, key);
    ent.data.identityKey = key;
    ent.data.durable = true;
    ent.data.recordCreatedTick = this.state?.tick | 0;
    // Post-spawn stamp — register it so byWorldRecordId/count answer O(1) (the contender path
    // proves a single carrier) and the per-tick miss-memos see the new carrier immediately.
    registerEntityWorldRecordId(this.state && this.state.entityIndex, ent);
    registerStarterBuoyTow(this.state,ent,m);
    registerMassScaleTow(this.state,ent,m);
  },

  /**
   * Acceptance makes the quarry legally hostile, but does not make it chase a player out of a
   * station berth. Once the player crosses beyond lawful protection, bind the accepted mission's
   * exact live target into the tactical activity/combat seam. This is deliberately mission-owned:
   * ambient ships and unaccepted lookalikes never receive this lock.
   */
  _armAcceptedCombatTargets(m, state = this.state) {
    observeWeighingScene(this, m, state);
    if (!m || m.status !== 'active' || (m.type !== 'bounty_hunt' && m.type !== 'patrol_clear')) return 0;
    const player = state && state.entities && state.entities.get(state.playerId);
    if (!player || player.alive === false || protectedStationAt(state, player)) return 0;
    if (m.params?.starterEncounter === 'blind_pass') steerBlindPass(this, m, player);
    let armed = 0;
    for (const id of m.targetEntityIds || []) {
      const ent = state.entities.get(id);
      const data = ent && ent.data;
      const ai = data && data.ai;
      if (!ent || ent.alive === false || !ai || ai.lawful || ai.passive) continue;
      if (String(missionIdentityOf(ent)) !== String(cinderTargetOwner(m))) continue;
      const activity = ai.activity;
      if (activity && activity.targetId !== player.id) {
        ai.activity = Object.freeze({ ...activity, targetId: player.id });
      }
      const combat = data.combat || (data.combat = {});
      if (combat.targetId !== player.id) combat.targetId = player.id;
      armed++;
    }
    return armed;
  },

  /**
   * Egress-exit parity for a contract-owned mark (PQ-206.02's bound deliberately cannot take
   * mission hulls — their exit is the contract's to make). A fleeing Cinder Wasp drives at
   * travel speed (~470 WU/s) while the player's ship tops out lower, so beyond the bound the
   * chase is mathematically dead and the contract would park forever with the slot stuck
   * issued-but-uncompletable. Same answer the bound gives: sustained flee + separation for the
   * fade means the escape landed. A lane-clearance contract counts it as a lane clearance —
   * observeCinderEscape records the slot, and this releases the hull to the ordinary bound,
   * which stamps its own exit on the next pass. Re-closing inside the bound cancels the
   * escape exactly like the ambient path's stamp release.
   */
  _resolveEscapedCinderTargets(m, state = this.state) {
    if (!authoredCinderRoute(m) || m.status !== 'active') return 0;
    const player = state && state.entities && state.entities.get(state.playerId);
    if (!player || player.alive === false || !player.pos) return 0;
    const bound2 = EGRESS_DISTANCE_WU * EGRESS_DISTANCE_WU;
    const now = Number(state.simTime) || 0;
    let resolved = 0;
    for (const id of [...(m.targetEntityIds || [])]) {
      const ent = state.entities.get(id);
      const data = ent && ent.data;
      if (!ent || ent.alive === false || !data || !ent.pos) continue;
      const dx = ent.pos.x - player.pos.x;
      const dz = ent.pos.z - player.pos.z;
      const separated = dx * dx + dz * dz >= bound2;
      if (!fleeOrderActive(data.ai) || !separated) {
        if (Number.isFinite(data._cinderEscapeAt)) delete data._cinderEscapeAt;
        continue;
      }
      if (!Number.isFinite(data._cinderEscapeAt)) {
        data._cinderEscapeAt = now + EGRESS_FADE_S;
        continue;
      }
      if (now < data._cinderEscapeAt) continue;
      if (!observeCinderEscape(this, ent)) continue;
      // world.records preserves prior mission identity when a recapture sees the live stamps
      // cleared. Retire that mission-owned row at the escape handoff so the still-live escapee
      // can be captured again as ordinary NPC traffic, without reappearing as a completed mark.
      const recordId = data.worldRecordId;
      if (recordId && state.world) {
        const records = ensureWorldRecords(state.world);
        const record = records.byId[recordId];
        if (record && String(record.missionId || record.missionTag || '') === String(cinderTargetOwner(m))) {
          delete records.byId[recordId];
        }
      }
      // Release the hull to the ambient egress bound — contract identity stripped, the next
      // scan stamps despawnAt on it like any other escapee.
      data.missionPinned = false;
      data.missionId = null;
      data.missionTag = null;
      delete data.missionTargetSlot;
      if (ent.flags) ent.flags.missionPinned = false;
      if (data.flags) data.flags.missionPinned = false;
      delete data._cinderEscapeAt;
      resolved++;
    }
    return resolved;
  },

  /**
   * The board mark speaks once: when the player closes inside the approach band on the spawned
   * writ target, the person behind the posting acknowledges the board that sent the hull. One
   * shot per mission — `_markHailed` rides the ordinary active-mission serialization, so a save
   * mid-stalk does not replay the line. Only `board_writ` roles speak this register — authored
   * career and legacy writs keep their own fiction.
   */
  _maybeMarkHail(m, state) {
    if (!m || !m.storyTarget || m.storyTarget.role !== 'board_writ'
      || !m.storyTarget.name || m._markHailed) return;
    const targetId = (m.targetEntityIds || [])[0];
    const mark = targetId != null && state.entities && state.entities.get(targetId);
    const player = state.entities && state.entities.get(state.playerId);
    if (!mark || mark.alive === false || !player || !mark.pos || !player.pos) return;
    const dx = mark.pos.x - player.pos.x;
    const dz = mark.pos.z - player.pos.z;
    if (dx * dx + dz * dz > MARK_HAIL_RANGE_WU * MARK_HAIL_RANGE_WU) return;
    m._markHailed = true;
    const text = starterRamHail(m.params)
      || bountyMarkHail((state.meta && state.meta.seed) || 1, m.id);
    const voice = this.helpers && this.helpers.voice;
    // A line the arbiter already voiced stays out of the live feed — `_viaVoice` logs it to the
    // backlog only, so the player never reads the same hail twice.
    const said = !!(voice && typeof voice.say === 'function'
      && voice.say({ channel: 'comms', text, kind: 'bountyMark', ttl: 4, id: `bountyMark:${m.id}` }));
    this.bus.emit('comms:popup', { sender: m.storyTarget.name, text, category: 'personal', ttl: 6, _viaVoice: said });
  },

  _spawnTargetsFor(m, passLists = null) {
    if (syncSlateCore(this, m)) return;
    if (syncFurnaceWorksite(this, m)) return;
    if (syncMawWorksite(this, m, sectorLocalToGlobalForSector)) return;
    // Prefer live rematerialized hosts (Continue) over fresh spawns. Adoption repairs
    // mission/actor links without spawning, so it must run even where the spawn seam is absent
    // and a durable subject can be re-found without minting new bodies (NXI-146).
    this._adoptLiveMissionTargets(m, passLists);
    const helpers = this.helpers;
    if (!helpers || !helpers.spawnEntity) return;
    // W-TENDER: the rival queue is the run's placed content — two rival haulers holding the
    // Customs Gate scan face on authored dwells, issued once per durable slot (the module owns
    // the ledger; this seam only gives it the spawn ports).
    if (authoredTenderHaul(m)) {
      spawnTenderRivals(this, m);
      return;
    }
    // The adopt view never yields asteroids: re-attach the authored capital cast by durable key
    // BEFORE the finite-ledger spawn pass decides what is still owed.
    this._reattachCapitalBossCastTargets(m);
    const player = helpers.player ? helpers.player() : this.state.entities.get(this.state.playerId);
    const px = player ? player.pos.x : 0, pz = player ? player.pos.z : 0;
    const nextRng = (durableSlot = null) => {
      const hash = typeof helpers.hash32 === 'function' ? helpers.hash32 : hash32;
      const seed = durableSlot == null
        ? hash(this.state.meta.seed, m.id, this._spawnSeq++)
        : hash(this.state.meta.seed, m.id, 'mission-target-slot', durableSlot);
      return helpers.mulberry32 ? helpers.mulberry32(seed) : mulberryLocal(seed);
    };
    const sector = SECTOR_BY_ID.get(m.destSectorId);
    const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];

    const follow = m.params && m.params.poiSignalFollowup;
    if (follow) {
      if (m.targetEntityIds.length > 0) return;
      const rng = nextRng();
      const spec = {
        type: follow.targetType,
        factionId: null,
        team: 2,
        pos: { x: follow.targetPos.x, z: follow.targetPos.z },
        vel: { x: 0, z: 0 },
        rot: rng() * Math.PI * 2,
        radius: follow.targetType === 'anomaly' ? 24 : 18,
        mass: follow.targetType === 'anomaly' ? 1 : 50,
        hull: 1,
        hullMax: 1,
        collides: false,
        flags: { noInterp: true, missionPinned: true, durable: true },
        data: {
          worldRecordId: follow.targetRecordId,
          identityKey: `mission:${m.id}:poi-signal`,
          homeSectorId: m.destSectorId,
          sectorId: m.destSectorId,
          durable: true,
          missionId: m.id,
          missionTag: m.id,
          missionPinned: true,
          poiType: follow.targetType,
          kind: follow.targetType,
          scanLabel: follow.targetLabel,
        },
      };
      resolveClearSpawnPos(this.state, spec);
      const ent = helpers.spawnEntity(spec);
      if (ent) {
        this._stampMissionTargetIdentity(ent, m, 0);
        this._configurePoiSignalTarget(ent, m);
        m.targetEntityIds.push(ent.id);
        this.bus.emit('mission:updated', { missionId: m.id, targetEntityId: ent.id });
      }
      return;
    }

    if (m.type === 'bounty_hunt' || m.type === 'patrol_clear') {
      const cinder = authoredCinderRoute(m);
      const weighing = isWeighingOperation(m);
      // Spawn only the targets still owed (objectiveTarget - progress) so a mid-mission save/load or
      // partial clear doesn't re-spawn already-killed hostiles and leave an orphan.
      // Adopted rematerialized hosts count toward the remaining quota.
      // Ghost-convoy bounties owe the whole nest (anchor + cutters), not a single mark.
      const ghostPack = !!(m.params && m.params.ghostConvoy);
      const remaining = Math.max(0, (m.objectiveTarget || 1) - (m.objectiveProgress || 0));
      const adopted = (m.targetEntityIds || []).length;
      const want = (m.type === 'patrol_clear' || ghostPack || m.params?.ramCount) ? remaining : Math.min(1, remaining);
      const knownSlots = new Set((m.targetEntityIds || []).map(id => missionTargetSlotOf(this.state.entities.get(id), cinderTargetOwner(m))));
      const cinderSlots = cinderAvailableSlots(m, knownSlots);
      const n = cinder ? cinderSlots.length : Math.max(0, want - adopted);
      if (n <= 0) {
        if (isBlindPass(m)) stageBlindPass(this, m, this.state.entities.get(m.targetEntityIds[0]), player);
        if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
        return;
      }
      const budget = helpers.spawnBudget;
      const requester = `mission:${m.id}`;
      const grant = budget && typeof budget.request === 'function'
        ? budget.request(n, requester)
        : n;
      if (grant < n) this._noteMissionSpawnDeferred(m, n, grant);
      if (grant <= 0) return;
      const occupiedSlots = new Set((m.targetEntityIds || []).map((id) => (
        missionTargetSlotOf(this.state.entities.get(id), cinderTargetOwner(m))
      )).filter((slot) => slot != null));
      const completedSlots = completedMissionTargetSlots(m);
      const vacantSlots = cinder ? cinderSlots : [];
      for (let slot = 0; !cinder && vacantSlots.length < n; slot++) {
        if (!occupiedSlots.has(slot) && !completedSlots.has(slot)) vacantSlots.push(slot);
      }
      // Early boards must not roll mid-tier corsairs. Risk-tier pools keep first-hour TTK fair
      // with the starter Pulse Laser S; higher risk opens tougher hulls.
      const riskTier = Math.max(0, Math.round(Number(m.riskTier) || 0));
      // Single source with the board-writ hull pick so a named mark's implied hull is always one
      // this table could roll.
      const pool = markArchetypePoolFor(riskTier);
      let spawned = 0;
      let packLead = null;
      for (let i = 0; i < grant; i++) {
        const durableSlot = vacantSlots[i];
        const rng = nextRng(durableSlot);
        const storyTarget = durableSlot === 0 && m.storyTarget ? m.storyTarget : null;
        // Nest composition mirrors the live scavenger-ambush doctrine (020/215): one reaver anchor
        // holding the seam, wasp cutters working around it. Ordinary bounties keep their tier pool.
        const typeId = weighing ? WEIGHING_WORKSITE.archetype : cinder ? 'wasp_swarmer' : storyTarget && storyTarget.archetype
          || (ghostPack
            ? (durableSlot === 0 ? 'reaver_pirate' : 'wasp_swarmer')
            : pool[Math.floor(rng() * pool.length)]);
        const level = Math.round(lvLo + (lvHi - lvLo) * (0.4 + rng() * 0.6));
        // The whole ghost pack rings the storyTarget anchor (the authored lane feature the rumor
        // pointed at) so the nest is a PLACE; fall back to the player ring if the anchor fails to
        // resolve — an unresolvable anchor must never silently void the spawn.
        let pos = weighing ? weighingSpawnPosition(m, durableSlot) : cinder ? cinderWaspPosition(durableSlot) : null;
        // A blind pass needs a clean approach outside the port's no-fire ring.
        // A procedural mark can otherwise inherit an anchor inside that ring.
        if (storyTarget && !isBlindPass(m)) pos = missionStoryTargetSpawnPos(m, storyTarget, rng);
        if (!pos && ghostPack && m.storyTarget) pos = missionStoryTargetSpawnPos(m, m.storyTarget, rng);
        // Ships you are asked to ram together arrive together: 48 WU off the first, well inside
        // the Snarl's 120 WU reach, instead of one from each side of the sky.
        if (!pos && packLead) {
          const a = i * Math.PI * 2 / 3;
          pos = { x: packLead.x + Math.cos(a) * 48, z: packLead.z + Math.sin(a) * 48 };
        }
        if (!pos) pos = missionHostileSpawnPos(this.state, { x: px, z: pz }, rng);
        if (!pos) continue;
        const spec = makeEnemySpawnSpec(typeId, level, pos, {
          factionId: weighing ? 'faction_reach' : storyTarget && storyTarget.factionId,
          startedTick: this.state?.tick,
        });
        spec.data = spec.data || {};
        spec.data.missionTag = m.id; // attribution helper (kill resolver matches by entity id below)
        if (ghostPack && durableSlot === 0 && !spec.data.scanLabel) {
          // The hull the lane news pointed at: a scanner read should name it as the nest's anchor.
          spec.data.scanLabel = 'Raider nest-anchor';
        }
        if (storyTarget) {
          spec.data.storyTargetId = storyTarget.id || null;
          spec.data.storyTargetRole = storyTarget.role || null;
          spec.data.storyTargetZoneId = storyTarget.zoneId || null;
          spec.data.registry = storyTarget.registry || null;
          spec.data.name = storyTarget.name || null;
          spec.data.scanLabel = storyTarget.label || storyTarget.name || 'UNKNOWN';
          if (storyTarget.lastRegisteredOwner) {
            spec.data.lastRegisteredOwner = storyTarget.lastRegisteredOwner;
          }
          if (storyTarget.salvageCargo) {
            spec.data.salvageCargo = storyTarget.salvageCargo;
          }
          spec.data.ai = spec.data.ai || {};
          spec.data.ai.name = storyTarget.name || storyTarget.label || null;
        }
        // B5 paperwork plant: first proving-chain hostile always carries Vale Holdings salvage,
        // including embodied patrol captains that ship a named storyTarget.
        if (durableSlot === 0 && m.storyTag && String(m.storyTag).startsWith('campaign47a:b5:')) {
          if (!spec.data.lastRegisteredOwner) spec.data.lastRegisteredOwner = 'VALE HOLDINGS LLC';
          if (!spec.data.salvageCargo) {
            spec.data.salvageCargo = 'ADMINISTRATIVE RECORDS — 3 YEARS / SEALED';
          }
          if (!spec.data.registry || spec.data.registry === storyTarget?.registry) {
            // Prefer owner stamp for inspect; keep scan label identity from captain if present.
            if (!storyTarget) spec.data.registry = 'VALE HOLDINGS LLC';
          }
        }
        let ent;
        try {
          resolveClearSpawnPos(this.state, spec);
          ent = helpers.spawnEntity(spec);
        } catch (error) {
          if (budget && typeof budget.releaseSome === 'function') {
            budget.releaseSome(requester, grant - spawned);
          }
          throw error;
        }
        if (ent) {
          if (m.params?.ramCount && !packLead) packLead = { x: ent.pos.x, z: ent.pos.z };
          if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
          this._stampMissionTargetIdentity(ent, m, durableSlot);
          stampCinderWasp(m, ent, durableSlot);
          stampWeighingTarget(this.state, m, ent, durableSlot);
          m.targetEntityIds.push(ent.id);
          if (isBlindPass(m)) stageBlindPass(this, m, ent, player);
          spawned++;
          if (storyTarget && storyTarget.namedCaptainId) {
            this.bus.emit('encounter:namedCaptainBound', {
              captainId: storyTarget.namedCaptainId, entityId: ent.id,
              missionId: m.id, sectorId: m.destSectorId,
            });
          }
        }
      }
      if (budget && typeof budget.releaseSome === 'function' && spawned < grant) {
        budget.releaseSome(requester, grant - spawned);
      }
      if (spawned === n && this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
    } else if (m.type === 'escort') {
      // Already adopted a live convoy from world.records — do not double-spawn.
      if (m._escorteeId != null && this.state.entities.get(m._escorteeId)) {
        if (isSpineBreakOperation(m)) {
          this._ensureSpineBreakWorksite(m);
          if (m._escorteeId != null) return;
        } else return;
      }
      if (isSpineBreakOperation(m) && ensureSpineBreakWorksite(m)?.tugId != null) {
        // A previously bound lead went missing or failed its durable identity check.
        // It is a real attempt loss, not permission to mint an unbound lead on every tick.
        if (!this._retrySpineBreakAttempt(m, { reason: 'tug_missing_or_invalid' })) {
          const index = this.state.missions.active.indexOf(m);
          if (index >= 0) this._failMission(m, index, 'spine_break_tug_lost');
        }
        return;
      }
      if (!isSpineBreakOperation(m) && (m.targetEntityIds || []).length > 0) return;
      const budget = helpers.spawnBudget;
      const requester = `mission:${m.id}`;
      // The convoy: a named lead hauler plus wing haulers (070-convoy shape — mules in a column).
      // Old rows accepted before convoy params existed keep their single-hull behavior.
      const glass = isGlassFreight(m);
      const pickup = glass ? this._liveStation(m.destStationId)?.pos || player?.pos : null;
      const convoySize = Math.max(1, Math.min(3, (m.params && m.params.convoySize) || 1));
      const convoyGrant = budget && typeof budget.request === 'function'
        ? budget.request(convoySize, requester)
        : convoySize;
      if (convoyGrant <= 0) {
        this._noteMissionSpawnDeferred(m, convoySize, 0);
        return;
      }
      const rng = nextRng();
      // Deterministic lead identity: the same mission always crews the same convoy.
      const pilot = promotedPilotIdentity(0, m.id);
      const level = Math.min(6, Math.max(1, Math.round((lvLo + lvHi) / 2)));
      const ang = rng() * Math.PI * 2, r = 60 + rng() * 40;
      const wingOffset = [{ a: 0.28, dr: 14 }, { a: -0.28, dr: -8 }];
      let spawned = 0;
      for (let i = 0; i < convoyGrant; i++) {
        const isLead = i === 0;
        const off = isLead ? { a: 0, dr: 0 } : wingOffset[(i - 1) % wingOffset.length];
        let pos = {
          x: px + Math.cos(ang + off.a) * (r + off.dr),
          z: pz + Math.sin(ang + off.a) * (r + off.dr),
        };
        if (m.params?.cleanCylinder) pos = this._cleanCylinderGlobal(m.params.cleanCylinder.pose || CLEAN_CYLINDER.entry);
        if (pickup) pos = { x: pickup.x, z: pickup.z + 2200 };
        // Real haulers: friendly (team 0) ships that TRAVEL toward the destination. The lead must
        // survive (mission fails if it dies — _onEntityDestroyed) and arrive (gates completion).
        const spec = makeEnemySpawnSpec('mule_trader', level, pos, { startedTick: this.state?.tick });
        spec.team = 0; spec.factionId = m.factionId; // player team (won't be auto-attacked by allies)
        spec.data = spec.data || {};
        spec.data.missionTag = m.id;
        spec.data.escortee = isLead ? 'lead' : true;
        spec.data.name = isLead ? pilot.name : null;
        spec.data.scanLabel = isLead ? `${pilot.crew} — convoy lead` : `${pilot.crew} — hauler`;
        if (glass) {
          spec.rot = -Math.PI / 2;
          spec.data.scanLabel = 'Glass freight — paid by hull remaining';
          spec.data.cargoManifest = buildCargoManifest({ seed: this.state.meta.seed, freighterKey: m.id,
            role: 'hauler', marketKeys: ['cmdty_crystal_silica'], capacity: 12 });
          m.params.glassLoaded = spec.data.cargoManifest.totalQty;
        }
        if (m.params?.cleanCylinder) {
          spec.homeSectorId = m.destSectorId;
          spec.data.cleanCylinderOf = String(m.id);
          spec.data.machine = { kind: 'shepherd' };
          spec.data.suppressionOffline = true;
          spec.data.name = 'Shepherd-class charge';
          spec.data.scanLabel = 'SHEPHERD CHARGE — MATCH VELOCITY';
          const pose = m.params.cleanCylinder.pose;
          if (pose) { spec.vel = { x: pose.vx || 0, z: pose.vz || 0 }; spec.rot = pose.rot || 0; }
        }
        // No data.ai → the AI system skips it (it requires data.ai); WE steer it via data.intent in
        // update() so it runs the lane instead of dogfighting. Seed a neutral intent.
        delete spec.data.ai;
        spec.data.intent = { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: 0 };
        if (glass) spec.data.intent.aimAngle = spec.rot;
        let ent;
        try {
          resolveClearSpawnPos(this.state, spec);
          ent = helpers.spawnEntity(spec);
        } catch (error) {
          if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, convoyGrant - spawned);
          throw error;
        }
        if (ent) {
          if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
          this._stampMissionTargetIdentity(ent, m, i);
          if (isLead) {
            m._escorteeId = ent.id;
            // Match the adoption path. A recycled id can still have a loss in the queue.
            m._escorteeGeneration = occupantGenerationOf(ent);
            m._escorteeArrived = false;
          }
          m.targetEntityIds.push(ent.id);
          spawned++;
        }
      }
      if (spawned > 0) {
        m.params = m.params || {};
        m.params.convoyTotal = spawned;
        m.params.convoyLost = 0;
        if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
      }
      if (budget && typeof budget.releaseSome === 'function' && spawned < convoyGrant) {
        budget.releaseSome(requester, convoyGrant - spawned);
      }
      // The ambush: a raider wing already working the lane between the convoy and the berth.
      // Placed on the approach line so the escort has a place to stand, not a ring around the
      // player. Stamped escortAmbushOf (never missionTag) so adopt/cleanup treat them as what
      // they are — ordinary raiders this contract happened to spring, not objective targets.
      if (spawned > 0 && m._escorteeId != null) {
        const ambushWant = Math.max(0, Math.min(4,
          isSpineBreakOperation(m) ? Math.max(2, (m.params && m.params.ambushSize) || 0)
            : (m.params && m.params.ambushSize) || 0));
        const ambushGrant = ambushWant > 0 && budget && typeof budget.request === 'function'
          ? budget.request(ambushWant, requester)
          : ambushWant;
        if (ambushGrant > 0) {
          const destEnt = this._liveStation(m.destStationId);
          const lead = this.state.entities.get(m._escorteeId);
          if (destEnt && lead && destEnt.pos && lead.pos) {
            const riskTier = Math.max(0, Math.round(Number(m.riskTier) || 0));
            const pool = markArchetypePoolFor(riskTier);
            const dx = destEnt.pos.x - lead.pos.x, dz = destEnt.pos.z - lead.pos.z;
            const len = Math.hypot(dx, dz) || 1e-4;
            const ux = dx / len, uz = dz / len; // approach direction convoy → berth
            const t = 0.42 + rng() * 0.18;
            let sprung = 0;
            for (let i = 0; i < ambushGrant; i++) {
              const side = i % 2 === 0 ? 1 : -1;
              const spread = 26 + 20 * rng() + 14 * Math.floor(i / 2);
              // The cutter crosses the inbound lane from port. Its line to the
              // hauler leaves a Mule-length pocket off the glass truck's flank.
              const pos = glass ? {
                x: lead.pos.x + ux * 180 + uz * 520,
                z: lead.pos.z + uz * 180 - ux * 520,
              } : {
                x: lead.pos.x + dx * t - uz * spread * side,
                z: lead.pos.z + dz * t + ux * spread * side,
              };
              const archetype = pool[Math.floor(rng() * pool.length)];
              const raiderLevel = Math.round(lvLo + (lvHi - lvLo) * (0.4 + rng() * 0.6));
              const spec = makeEnemySpawnSpec(archetype, raiderLevel, pos, { startedTick: this.state?.tick });
              spec.data = spec.data || {};
              spec.data.escortAmbushOf = String(m.id);
              let ent;
              try {
                resolveClearSpawnPos(this.state, spec);
                ent = helpers.spawnEntity(spec);
              } catch (error) {
                if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, ambushGrant - sprung);
                throw error;
              }
              if (ent) {
                if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
                if (glass) stageGlassRaider(m, ent);
                sprung++;
              }
            }
            if (budget && typeof budget.releaseSome === 'function' && sprung < ambushGrant) {
              budget.releaseSome(requester, ambushGrant - sprung);
            }
            if (sprung > 0 && !m._ambushSprung) {
              m._ambushSprung = true;
              this.bus.emit('comms:popup', {
                sender: pilot.name,
                text: glass ? 'Glass truck at the approach. Come alongside to start the run. Every crack comes out of your pay.'
                  : `${pilot.crew} to escort: raiders on the final leg — stay with the haulers.`,
                category: 'personal',
                ttl: 7,
              });
            }
          }
        }
      }
      if (isSpineBreakOperation(m)) this._ensureSpineBreakWorksite(m);
    } else if (m.type === 'salvage_retrieval' && isMutationRecovery(m)) {
      // INF-068: the convoy-wreck pocket. One unstable drifting wreck holding the contract
      // cargo, spawned where the hull actually died. Tow it clear or vent it (safe), or race
      // its core (fast) — the burst takes the cargo with it, so the tradeoff is real, and both
      // answers end in the same canonical credit-plus-dock settlement. No respawn once the
      // armed core's clock has run out: the wreck had its chance.
      m.targetEntityIds = (m.targetEntityIds || []).filter((id) => {
        const e = this.state.entities.get(id);
        return e && e.alive !== false;
      });
      const nowS = Number(this.state?.simTime) || 0;
      const armedDueAt = Number(m.params && m.params.convoyWreckDueAt);
      const clockOut = Number.isFinite(armedDueAt) && armedDueAt <= nowS;
      if (!m.targetEntityIds.length && !clockOut) {
        const budget = helpers.spawnBudget;
        const requester = `mission:${m.id}`;
        if (budget && typeof budget.request === 'function' && budget.request(1, requester) <= 0) {
          this._noteMissionSpawnDeferred(m, 1, 0);
        } else {
          const rng = nextRng();
          const pocket = convoyWreckPocket(m, {
            nowS,
            ringAngle: rng() * Math.PI * 2,
            driftAngle: rng() * Math.PI * 2,
            currentSectorId: this.state.world && this.state.world.currentSectorId,
          });
          let ent = null;
          try {
            if (pocket && pocket.spec) resolveClearSpawnPos(this.state, pocket.spec);
            ent = pocket && helpers.spawnEntity ? helpers.spawnEntity(pocket.spec) : null;
          } catch (error) {
            if (budget && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
            throw error;
          }
          if (ent) {
            if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(ent.id, requester);
            this._stampMissionTargetIdentity(ent, m, 0);
            m.targetEntityIds.push(ent.id);
            m.params = m.params || {};
            m.params.lostWreckPos = { x: pocket.spec.pos.x, z: pocket.spec.pos.z };
            m.params.convoyWreckDueAt = pocket.dueAt;
            this.bus.emit('mission:updated', { missionId: m.id, targetEntityId: ent.id });
            if (this._missionBudgetDeferrals) this._missionBudgetDeferrals.delete(String(m.id));
          } else if (budget && typeof budget.releaseSome === 'function') {
            budget.releaseSome(requester, 1);
          }
        }
      }
    } else if (contractClaimSiteMission(m)) {
      // WF-08 claim-stake salvage: the board row's physical content — a filed wreck with a
      // working claim crew parked on the destination approach. Its own scene, spawned here.
      this._spawnContractClaimSite(m, nextRng, px, pz);
    } else if (m.type === SPLIT_MANIFEST_TYPE) {
      // SF-139: two caught cargo nets + the stripped freighter hull, around the yard sink.
      this._spawnSplitManifestSite(m, nextRng);
    } else if (m.type === QUIET_BERTH_TYPE) {
      // SF-142: the dead yard lighter wedged off the west berth + the yard's hireable tug.
      this._spawnQuietBerthSite(m, nextRng);
    } else if (m.type === 'race') {
      this._spawnRaceGateTargets(m);
    } else if (m.type === AUTHORED_SET_PIECE_TYPE) {
      this._spawnAuthoredSetPieceTargets(m, nextRng, px, pz);
    } else if (m.type === CAPITAL_BOSS_TYPE) {
      this._spawnCapitalBossTargets(m, nextRng, px, pz);
    } else if (PHYSICAL_TYPE_SET.has(m.type)) {
      this._spawnPhysicalTargetsFor(m, nextRng, px, pz);
    }
    spawnReckoning(this, m);
    if (m.targetEntityIds.length) this.bus.emit('mission:updated', { missionId: m.id });
  },

  _noteMissionSpawnDeferred(m, requested, granted) {
    const key = String(m && m.id);
    const signature = `${requested | 0}:${granted | 0}`;
    const deferrals = this._missionBudgetDeferrals || (this._missionBudgetDeferrals = new Map());
    if (deferrals.get(key) === signature) return;
    deferrals.set(key, signature);
    this.bus.emit('mission:spawnDeferred', {
      missionId: m && m.id,
      type: m && m.type,
      sectorId: m && m.destSectorId,
      requested: requested | 0,
      granted: granted | 0,
      reason: 'spawn_cap',
    });
  },

  _cleanCylinderGlobal(pos) {
    const world = this.registry?.get('world');
    return world?._toGlobal ? world._toGlobal(pos) : { x: pos.x, z: pos.z };
  },

  _snapshotCleanCylinder(m) {
    const c = m.params?.cleanCylinder;
    const lead = c && this.state.entities.get(m._escorteeId);
    if (!lead?.alive) return;
    const world = this.registry?.get('world');
    const local = world?._toLocal ? world._toLocal(lead.pos) : lead.pos;
    c.pose = { x: local.x, z: local.z, vx: lead.vel?.x || 0, vz: lead.vel?.z || 0, rot: lead.rot || 0 };
  },

  // M30 is a leg of the ordinary physical escort, with durable condition and route state.
  // Repair is a selected, close, velocity-matched hold using the charge's onboard purge supply.
  _driveCleanCylinder(m, index, state, dt) {
    const c = m.params.cleanCylinder;
    const lead = state.entities.get(m._escorteeId);
    const player = state.entities.get(state.playerId);
    if (!lead?.alive || !player?.alive || state.world.currentSectorId !== m.destSectorId) return;
    const t = CLEAN_CYLINDER;
    const entry = this._cleanCylinderGlobal(t.entry), exit = this._cleanCylinderGlobal(t.exit);
    const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const gap = distance(player.pos, lead.pos);
    const relativeSpeed = Math.hypot((player.vel?.x || 0) - (lead.vel?.x || 0), (player.vel?.z || 0) - (lead.vel?.z || 0));
    c.matched = gap <= t.pocketRadius && relativeSpeed <= t.matchSpeed;
    if (!c.joined && c.matched) c.joined = true;
    if (c.joined && c.phase === 'crossing') c.crossingS += dt;
    const faultAge = c.crossingS - t.faultAtS;
    const warning = faultAge >= 0 && faultAge < t.warningS && !c.faultRepaired;
    const fault = faultAge >= t.warningS && faultAge < t.warningS + t.faultS && !c.faultRepaired;
    if (warning && !c.faultWarned) {
      c.faultWarned = true;
      this.bus.emit('comms:popup', { sender: 'Shepherd charge', category: 'mission', ttl: 8,
        text: 'Suppression spike in six seconds. Target and match close to repair, or turn back toward the entry refuge; I will follow your retreat.' });
    }
    // A player visibly moving back along the lane chooses retreat; no hidden UI intent or
    // abandon-to-success conversion. Both live hulls must reach the actual entry refuge.
    const backX = entry.x - lead.pos.x, backZ = entry.z - lead.pos.z;
    const backD = Math.hypot(backX, backZ) || 1;
    const backOffset = ((player.pos.x - lead.pos.x) * backX + (player.pos.z - lead.pos.z) * backZ) / backD;
    const backSpeed = ((player.vel?.x || 0) * backX + (player.vel?.z || 0) * backZ) / backD;
    if (c.joined && c.phase !== 'retreat' && (warning || fault || c.exposure >= t.foulAt)
      && gap <= t.pocketRadius && backD > 160 && backOffset > 100 && backSpeed > 4) c.retreatS += dt;
    else c.retreatS = 0;
    if (c.retreatS >= 2) {
      c.phase = 'retreat';
      this.bus.emit('comms:popup', { sender: 'Shepherd charge', category: 'mission', ttl: 6,
        text: 'Following you back to the entry refuge. Return together for the 25% recovery fee; this is not a clean delivery.' });
    }
    const repairing = c.joined && state.player.targetId === lead.id;
    const holdRepair = repairing && gap <= t.repairRadius && relativeSpeed <= t.repairSpeed
      && (c.exposure > 0 || warning || fault);
    if (holdRepair) c.repairS += dt;
    else c.repairS = 0;
    if (c.repairS >= t.repairS) {
      c.exposure = 0; c.repairS = 0; c.repairs = (c.repairs || 0) + 1;
      if (warning || fault) c.faultRepaired = true;
      this.bus.emit('comms:popup', { sender: 'Shepherd charge', category: 'mission', ttl: 5,
        text: 'Purge cycle complete. Cylinder clean; suppression restored. Continue passage or return to refuge.' });
    }
    lead.data.suppressionOffline = !c.joined || !c.matched || (fault && !c.faultRepaired);
    if (c.joined && c.phase === 'crossing' && lead.data.suppressionOffline) {
      const world = this.registry?.get('world');
      const local = world?._toLocal ? world._toLocal(lead.pos) : lead.pos;
      c.exposure = Math.min(1, c.exposure + pointContaminationAt(state, m.destSectorId, local.x, local.z) * 0.06 * dt);
    }
    c.fouled = c.exposure >= t.foulAt;
    const status = c.phase === 'retreat' ? 'RETREAT TO ENTRY REFUGE'
      : holdRepair ? `REPAIR ${Math.floor(c.repairS)}/${t.repairS}s`
        : c.fouled ? 'FOULED — TARGET AND MATCH CLOSE TO REPAIR'
          : lead.data.suppressionOffline ? 'SUPPRESSION DOWN — MATCH OR REPAIR'
            : c.phase === 'delivery' ? 'CLEAN — ESCORT TO BERTH' : 'CLEAN — MATCH THE POCKET';
    const objective = `${status} · exposure ${Math.round(c.exposure * 100)}%`;
    lead.data.scanLabel = `SHEPHERD CHARGE — ${objective}`;
    if (c.objective !== objective) {
      c.objective = objective;
      this.bus.emit('mission:updated', { missionId: m.id, exposure: c.exposure, phase: c.phase });
    }
    const station = this._liveStation(m.destStationId);
    if (c.phase === 'crossing' && distance(lead.pos, exit) <= 100 && c.joined) c.phase = 'delivery';
    const target = c.phase === 'retreat' ? entry : c.phase === 'delivery' ? station?.pos : exit;
    const intent = lead.data.intent || (lead.data.intent = {});
    intent.moveX = 0; intent.boost = false; intent.fire = false; intent.fireGroup = null;
    if (target) intent.aimAngle = Math.atan2(target.z - lead.pos.z, target.x - lead.pos.x);
    const speed = Math.hypot(lead.vel?.x || 0, lead.vel?.z || 0);
    intent.moveZ = !c.joined || holdRepair || !target || distance(lead.pos, target) <= 80
      ? 0 : Math.max(0, Math.min(1, (t.speed - speed) / t.speed));
    intent.brake = !c.joined || holdRepair || !target || distance(lead.pos, target) <= 80;
    m._escorteeArrived = c.phase === 'delivery' && !!station
      && distance(lead.pos, station.pos) <= ((station.data?.dockRadius || 80) + 40);
    this._snapshotCleanCylinder(m);
    if (c.phase === 'retreat' && distance(lead.pos, entry) <= 120 && distance(player.pos, entry) <= 160) {
      this._settleEscortConvoyPay(m);
      this._completeMission(m, index);
    }
  },

  /**
   * M12 — Quiet passage: drive the heat-sensitive passenger transport toward the Customs Gate checkpoint.
   * Near the transport, player heat signature (low heat, cold coast) preserves comfort and full fee;
   * a hot approach (high WANTED heat, high burn speed) spooks the transport and visibly degrades fee.
   */
  _driveQuietPassage(m, index, state, dt) {
    if ((state.world && state.world.currentSectorId) !== m.destSectorId) return;
    const p = m.params && m.params.quietPassage;
    if (!p) return;
    // Older offers and saves stored the authored sector-local pose without its frame.
    const localPose = p.poseSpace !== 'galaxy';
    if (localPose) {
      if (p.pose) p.pose = sectorLocalToGlobalForSector(p.pose, QUIET_PASSAGE.sectorId);
      p.poseSpace = 'galaxy';
    }

    let transport = m._transportId != null && state.entities ? state.entities.get(m._transportId) : null;
    if (transport?.data?.quietPassageOf !== String(m.id)) transport = null;
    if (!transport || transport.alive === false) {
      if (state.entities) {
        const ships = queryLane(state, 'ships', this._quietPassageShipScratch || (this._quietPassageShipScratch = []), 'map');
        for (let i = 0; i < ships.length; i++) {
          const e = ships[i];
          if (e && e.alive !== false && e.data?.quietPassageOf === String(m.id)) {
            transport = e;
            m._transportId = e.id;
            break;
          }
        }
        ships.length = 0;
      }
    }

    if (localPose && transport) {
      const pose = sectorLocalToGlobalForSector(transport.pos, QUIET_PASSAGE.sectorId);
      transport.pos.x = pose.x;
      transport.pos.z = pose.z;
    }

    if (!transport && this.helpers && typeof this.helpers.spawnEntity === 'function') {
      const pose = p.pose || QUIET_PASSAGE.transportStartPos;
      const transportSpec = {
        type: 'ship',
        team: 0,
        pos: { x: pose.x, z: pose.z },
        vel: { x: 0, z: 0 },
        radius: 16,
        hull: 150,
        hullMax: 150,
        data: {
          defId: 'ship_mule',
          shipName: 'Vance Liner',
          quietPassageOf: String(m.id),
          physicalRole: 'passenger_transport',
          factionId: 'faction_free',
          intent: { moveX: 0, moveZ: 0, boost: false, fire: false, aimAngle: 0 },
        },
      };
      resolveClearSpawnPos(this.state, transportSpec);
      transport = this.helpers.spawnEntity(transportSpec);
      if (transport) {
        m._transportId = transport.id;
        m.targetEntityIds = [transport.id];
      }
    }

    if (!transport || transport.alive === false) {
      if (transport && transport.alive === false) {
        this._failMission(m, index, 'passenger_transport_destroyed');
      }
      return;
    }

    // Steer transport toward checkpoint
    const checkpoint = QUIET_PASSAGE.checkpointPos;
    const dx = checkpoint.x - transport.pos.x;
    const dz = checkpoint.z - transport.pos.z;
    const distToCheckpoint = Math.hypot(dx, dz);

    if (distToCheckpoint > 20) {
      const angle = Math.atan2(dz, dx);
      transport.rot = angle;
      const speed = QUIET_PASSAGE.transportSpeed;
      transport.vel.x = Math.cos(angle) * speed;
      transport.vel.z = Math.sin(angle) * speed;
      transport.pos.x += transport.vel.x * dt;
      transport.pos.z += transport.vel.z * dt;
      if (transport.data?.intent) {
        transport.data.intent.aimAngle = angle;
        transport.data.intent.moveZ = 1;
      }
    }

    p.pose = { x: transport.pos.x, z: transport.pos.z };

    // Player heat & proximity evaluation
    const player = state.entities && state.playerId != null ? state.entities.get(state.playerId) : null;
    if (player && player.alive !== false) {
      const playerHeat = state.player?.heat ?? player.heat ?? 0;
      const reading = evaluatePassengerHeatProximity(player, transport, playerHeat);
      if (reading.inRange) {
        if (reading.isHot && !p.spooked) {
          p.spooked = true;
          p.comfort = 0;
          p.alarm = 'spooked';
          m.reward_cr = QUIET_PASSAGE.degradedRewardCr;
          if (this.bus && this.bus.emit) {
            this.bus.emit('toast', {
              text: 'Passenger transport alarmed: hot approach compromised quiet passage. Fee docked.',
              kind: 'warn',
              ttl: 4,
            });
            this.bus.emit('mission:updated', { missionId: m.id, twist: 'spooked' });
          }
        } else if (!p.spooked) {
          p.comfort = 1;
          p.alarm = 'calm';
        }
      }
    }

    // Checkpoint passage
    if (distToCheckpoint <= QUIET_PASSAGE.checkpointRadius) {
      p.passedCheckpoint = true;
      m.objectiveProgress = 1;
      const spooked = p.spooked === true;
      if (this.bus && this.bus.emit) {
        this.bus.emit('toast', {
          text: spooked
            ? 'Degraded passage: transport cleared the checkpoint, but the fee was docked.'
            : 'Quiet passage: transport cleared the checkpoint cold. Full fee paid.',
          kind: spooked ? 'warn' : 'success',
          ttl: 4,
        });
      }
      this._completeMission(m, index);
    }
  },

  /** Drive the convoy toward the destination station (or sector centre). Writes data.intent
   *  which flight consumes; marks m._escorteeArrived when the LEAD reaches the dock ring —
   *  wings run the lane in trail formation and do not gate completion. Deterministic
   *  (pure geometry — no RNG). */
  _steerEscortee(m, state, dt) {
    const spine = isSpineBreakOperation(m);
    if (spine) this._refreshSpineBreakProgress(m);
    const lead = state.entities.get(m._escorteeId);
    // NXB-038: a drive-disabled convoy hull is a recoverable loss with a real continuation —
    // a taut tow line repairs a friendly drive — but only if the player is TOLD it went dead.
    // Say it once per contract (params.* rides the save), then let the sim decide the rest.
    if (!m.params || m.params.helperDisabledSaid !== true) {
      let deadHull = null;
      if (lead && lead.alive && driveDisabledRuntime(state, lead.id)) deadHull = lead;
      if (!deadHull) {
        for (const id of m.targetEntityIds || []) {
          if (id === m._escorteeId) continue;
          const e = state.entities.get(id);
          if (e && e.alive && e.data && e.data.escortee === true && driveDisabledRuntime(state, e.id)) {
            deadHull = e;
            break;
          }
        }
      }
      if (deadHull) {
        m.params = m.params || {};
        m.params.helperDisabledSaid = true;
        const pilot = promotedPilotIdentity(0, m.id);
        this.bus.emit('comms:popup', {
          sender: pilot.name,
          text: lead === deadHull
            ? `${pilot.crew}: my drive is dead — put a line on the hull or this leg dies out here.`
            : `${pilot.crew}: a wing hauler is dead in the water — tow her or we settle short.`,
          category: 'mission',
          ttl: 6,
        });
      }
    }
    if (m.params?.cleanCylinder) return; // M30 steers the same hull through its corridor/refuge legs.
    // Destination point shared by the whole convoy: the dest station entity if it's loaded in
    // the current sector, else the player (so the convoy tags along until the player jumps it
    // into the destination sector).
    let dest = null;
    const inDestSector = state.world.currentSectorId === m.destSectorId;
    if (inDestSector) {
      const byStationId = state.entityIndex && state.entityIndex.byStationId;
      dest = byStationId && m.destStationId ? byStationId.get(m.destStationId) : null;
      if (!dest || !dest.alive || dest.type !== 'station') {
        const stations = queryLane(state, 'stations', this._convoyStationScratch || (this._convoyStationScratch = []), 'list');
        dest = null;
        for (let i = 0; i < stations.length; i++) {
          const cand = stations[i];
          if (cand.alive && cand.type === 'station' && cand.data && cand.data.stationId === m.destStationId) { dest = cand; break; }
        }
        stations.length = 0;
      }
    }
    if (!dest) {
      const player = state.entities.get(state.playerId);
      dest = player && player.alive ? player : null;
    }
    if (!dest) return;

    // Shared throttle/heading write. True when inside arriveR (eases to a hover).
    const headTo = (e, target, arriveR) => {
      const intent = e.data.intent || (e.data.intent = { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: 0 });
      intent.fire = false; intent.fireGroup = null;
      const dx = target.pos.x - e.pos.x, dz = target.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz) || 1e-4;
      const aim = Math.atan2(dz, dx);
      intent.aimAngle = aim;
      if (spine && e === lead && e.data.spineBreakTug === true) {
        // This escort tows real freight. Full ship throttle outruns the couplers,
        // so use the Meridian tug's cruise speed and let Flight brake at the ring.
        const guidance = intent.rendezvous ??= { velocity: { x: 0, z: 0 }, heading: aim };
        const speed = dist <= arriveR ? 0 : MERIDIAN_CONVOY.speed;
        guidance.velocity.x = dx / dist * speed;
        guidance.velocity.z = dz / dist * speed;
        guidance.heading = aim;
        intent.moveZ = 0; intent.moveX = 0; intent.boost = false;
        return dist <= arriveR;
      }
      if (e.data.spineBreakTug) intent.rendezvous = undefined;
      if (dist <= arriveR) {
        // arrived: ease to a hover near the dock
        intent.moveZ = 0; intent.moveX = 0; intent.boost = false;
        return true;
      }
      // head straight in; boost to close a large gap so it keeps pace with the player
      const off = Math.abs(wrapAngleLocal(aim - e.rot));
      intent.moveZ = off < 1.2 ? 1 : 0.35;   // throttle down while still turning to face the line
      intent.moveX = 0;
      intent.boost = dist > 700 && off < 0.6;
      return false;
    };

    if (lead && lead.alive) {
      const arriveR = (dest.type === 'station' ? (dest.data && dest.data.dockRadius) || 80 : 140) + 40;
      const glass = isGlassFreight(m);
      if (glass && holdGlassFreight(this, m, lead, state)) return;
      const arrived = headTo(lead, dest, arriveR);
      if (arrived && inDestSector && dest.type === 'station') {
        m._escorteeArrived = true; // gates player-dock completion
        if (!m._convoyArrivedSaid) {
          m._convoyArrivedSaid = true;
          const pilot = promotedPilotIdentity(0, m.id);
          if (glass) this._refreshTrackedMissionNav(m);
          this.bus.emit('comms:popup', {
            sender: pilot.name,
            text: glass ? `Glass is in. Dock at Helios for ${glassFreightPay(lead, m)} cr at current hull.`
              : `${pilot.crew} docked. Good flying — the desk pays on arrivals.`,
            category: 'personal',
            ttl: 6,
          });
        }
      }
      // Wings run the lane in trail formation: staggered back and to the sides of the lead,
      // measured against the lead→berth line so the column holds through the whole approach.
      let wing = 0;
      for (const id of m.targetEntityIds || []) {
        if (id === m._escorteeId) continue;
        const e = state.entities.get(id);
        if (!e || e.alive === false || !(e.data && e.data.escortee)) continue;
        const back = 42 + wing * 18, side = wing % 2 === 0 ? 30 : -30;
        let ux = dest.pos.x - lead.pos.x, uz = dest.pos.z - lead.pos.z;
        const ul = Math.hypot(ux, uz) || 1e-4; ux /= ul; uz /= ul;
        headTo(e, { pos: { x: lead.pos.x - ux * back - uz * side, z: lead.pos.z - uz * back + ux * side } }, 60);
        wing++;
      }
    } else {
      // Lead gone but the fail sweep has not settled the row yet: the remaining haulers still
      // run for the berth so the lane reads alive for the seconds in between.
      for (const id of m.targetEntityIds || []) {
        const e = state.entities.get(id);
        if (!e || e.alive === false || !(e.data && e.data.escortee)) continue;
        headTo(e, dest, 200);
      }
    }
  },

  /**
   * PQ-152.03 — the escort turns mid-run. Only when the contract carries escort_turns.
   * Near the drop or after a held delay they flip hostile; the tick term then mutates
   * the job into a hunt instead of voiding it.
   */
  _maybeTurnEscort(m, state) {
    if (!m || m.type !== 'escort' || m._escorteeId == null) return;
    if (!this._missionConditions(m).some((condition) => condition && condition.id === 'escort_turns')) {
      return;
    }
    const entity = state.entities && state.entities.get(m._escorteeId);
    if (!entity || entity.alive === false) return;
    if (entity.data && entity.data.escortTurned) return;
    const now = Number(state.simTime) || 0;
    const acceptedAt = Number(m.acceptedAt_s) || 0;
    const destPos = this._missionBerthPos(m);
    const nearDest = !!(destPos && entity.pos && Math.hypot(
      (entity.pos.x || 0) - (destPos.x || 0),
      (entity.pos.z || 0) - (destPos.z || 0),
    ) <= QUIET_APPROACH_RANGE_WU);
    if (!nearDest && (now - acceptedAt) < ESCORT_TURN_DELAY_S) return;
    entity.team = 1;
    entity.data = entity.data || {};
    entity.data.escortTurned = true;
    entity.data.escortee = false;
    const intent = entity.data.intent || (entity.data.intent = {
      moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: 0,
    });
    intent.fire = true;
    this.bus.emit('mission:updated', { missionId: m.id, twist: 'escort_turns' });
  },
};
