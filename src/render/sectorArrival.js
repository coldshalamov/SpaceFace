import {
  collectFirstFlightCookEntities, collectFirstFlightCookEntitiesSteps,
  holdAuthoredUpgradeQueueForFirstFlight, resumeAuthoredUpgradeQueueForLoadingHulls,
} from './partsLibrary.js';
import { PACED_FRAME_BUDGET_MS, notePacedFrameSpend, pacedFrameSpend } from './decodeTasks.js';
import {
  beginOpeningCookLedger, createSlicedYield, formatOpeningCookLedger, recordOpeningCookStep,
} from './pipelineReadiness.js';
import {
  bindEnvironmentToStandardMaterials, bindEnvironmentToStandardMaterialsSteps,
  collectUnresidentInstancedDrawables, collectUnresidentInstancedDrawablesSteps,
  prepareStartupGpuResidency,
} from './residencyManager.js';
import { clearEntityMeshReference } from './entityMeshReference.js';
import { createSectorStepRunner, stormWarn } from './rendererShared.js';
import {
  collectMeshPresentationEntities, collectMeshPresentationEntitiesChunked, warmNearbyLedgerRows,
  warmNearbyLedgerRowsSteps,
} from '../world/presentationSources.js';
import { entityWithinPlayerRadiusScan, makeHoldExemptScanContext } from './runtime/residencyAdmissionQueries.js';
import { getLoadSession } from '../core/loadSession.js';
import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import { releaseAsteroidInstancesForEntity } from './instanceLayer/instanceLayer.js';
import { yieldForLoadWork as yieldToBrowser } from '../core/pacedSlice.js';

/** Own the live sector-entry materialization while using the renderer's scene services. */
export function createSectorEnterMaterializer({
  RUNTIME_MESH_BUILD_BUDGET, armSectorArrivalPublishRelease, captureLiveSectorCookStale,
  disposeObjectSteps, enqueueMissingMeshBuilds, enqueueMissingMeshBuildsSteps,
  freezeOpeningGraphPublication, isEntityRenderRelevant, noteShadowMeshRemoved,
  recordAuthoredAdmissionBlockingSlice, renderer, rendererGenerationIsActive,
  resolveWorldPresentationEntity, scene, state,
}) {
  return async (sector, enterEpoch, cookOwner) => {
      if (!rendererGenerationIsActive() || this.state !== state) {
        return { skipped: true, reason: 'sector-superseded' };
      }
      // A queued emit's evicted tail can deliver this listener's call inside a newer enter's
      // live window (pendingSlicedEmits cap force-drains the stale emit whole). The stale
      // sector object fails currentSectorId immediately; a same-sector restore only differs
      // by enterSerial — the payload's enterEpoch carries the emit's own serial, so a
      // mismatched one must bail BEFORE minting: minting would supersede the live cook and
      // this call's finally would strip the latch the live cook owns.
      const cookSectorId = String(sector && sector.id || '');
      if ((!!cookSectorId && !!state.world && !!state.world.currentSectorId
          && state.world.currentSectorId !== cookSectorId)
        || (enterEpoch != null && !!state.world
          && state.world.enterSerial !== enterEpoch)) {
        return { skipped: true, reason: 'stale-enter-superseded' };
      }
      if (state.mode !== 'flight' && state.mode !== 'paused') {
        return { skipped: true, reason: 'not-flight' };
      }
      if (getLoadSession(state).holds.sectorShellAdmission !== true) {
        return { skipped: true, reason: 'no-sector-shell' };
      }
      const yieldLiveSectorGpu = async () => {
        await new Promise((resolve) => {
          const raf = globalThis.requestAnimationFrame;
          let fired = false;
          const finish = () => {
            if (fired) return;
            fired = true;
            try {
              const gl = renderer.getContext && renderer.getContext();
              if (gl && typeof gl.flush === 'function') gl.flush();
            } catch { /* context may already be lost */ }
            // Resolving inline would resume the next leg inside this rAF/timer
            // task — post-present at background priority, bounded, like
            // composeYield's fire() (a presented frame's timer arm must not
            // land the whole next leg mid-frame).
            postTaskAtBackgroundPriorityBounded(resolve);
          };
          if (typeof raf === 'function') {
            raf(finish);
            // A starved rAF — occluded or minimized window — must not park the
            // cook until the outer budget trips; same unstick the resume lane
            // uses in armCallbackAfterPresent.
            setTimeout(finish, 48);
          } else setTimeout(finish, 16);
        });
        await yieldToBrowser();
        const gl = renderer.getContext && renderer.getContext();
        if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
          throw new Error('webgl-context-lost-during-live-sector-cook');
        }
        // Same drain-ride as the opening cook — the departed-sector sweep's
        // yieldCookSlice seams inherit it through the shared yield helper.
        // Unfreeze rides too: the depart sweep's hide wave + the new sector's
        // bound restores queue re-show rows the whole cook long.
        this._drainHiddenFreezeQueue?.();
        this._drainHiddenUnfreezeQueue?.();
        this._drainFoundryEnvPending?.();
      };
      state.render.liveSectorGpuAdmission = true;
      // A second sector:enter inside a yield gap makes this cook stale: it captured S1 while
      // the world moved to S2, so anything it still built or tore down would land in the
      // wrong sector. Generations plus a currentSectorId re-check at every yield bail the
      // stale cook; the newest invocation owns the shared queues, flags, and its own finally
      // tail.
      this._liveSectorCookGeneration = (this._liveSectorCookGeneration || 0) + 1;
      const touchCensusGeneration = this._liveSectorCookGeneration;
      if (cookOwner) cookOwner.generation = this._liveSectorCookGeneration;
      const entryStale = captureLiveSectorCookStale();
      const cookStale = captureLiveSectorCookStale({ admission: true });
      const cookSuperseded = { skipped: true, reason: 'sector-superseded', sectorId: cookSectorId || null };
      let jumpLedger = null;
      try {
        jumpLedger = beginOpeningCookLedger(state.render, 'jump');
        // Minted-stale cooks exist: a second sliced enter force-drains the first emit's
        // deferred tail after currentSectorId already flipped, so this cook can start
        // out superseded — check before the prefix pays it (pure boolean, no yield).
        if (cookStale()) return cookSuperseded;
        if (!scene.environment) this._bakeEnv({ force: true });
        if (scene.environment) {
          const jumpEnvBindYield = createSlicedYield(yieldLiveSectorGpu, {
            shouldYield: () => state.mode === 'flight' && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS,
            debit: notePacedFrameSpend, debitGate: () => state.mode === 'flight',
          });
          const bind = createSectorStepRunner(state, cookStale, jumpEnvBindYield);
          await bind('envBindSteps', bindEnvironmentToStandardMaterialsSteps(scene, scene.environment),
            () => bindEnvironmentToStandardMaterials(scene, scene.environment));
          if (cookStale()) return cookSuperseded;
        }
        const now = () => performance.now();
        let sliceStart = now();
        // The debit gate captures the mode the slice opened under — a mid-slice
        // mode flip must not forfeit the slice's posted spend.
        let sliceModeArmed = state.mode === 'flight';
        // This cook runs while real flight frames present, so its slices ride the
        // shared wallet too: yield early when a sibling lane already spent the
        // frame, and post the slice's own spend on the way out.
        const sliceDue = () => now() - sliceStart >= 8
          || (state.mode === 'flight' && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS);
        const yieldCookSlice = async () => {
          if (sliceModeArmed) notePacedFrameSpend(now() - sliceStart);
          await yieldLiveSectorGpu();
          sliceStart = now();
          sliceModeArmed = state.mode === 'flight';
          if (cookStale()) return cookSuperseded;
          return null;
        };
        const run = createSectorStepRunner(state, cookStale, yieldCookSlice, sliceDue);
        const firstFlightEntities = await run('firstFlightCensus', collectFirstFlightCookEntitiesSteps(state),
          () => collectFirstFlightCookEntities(state), []);
        if (cookStale()) return cookSuperseded;
        // Same widening the opening census applies (PQ-210.02): the ledger mount paths —
        // dressing-resident rows and far-resident actors — produce visible bodies on arrival
        // that have no member in the entityList collect. Under the shell latch they aren't
        // render-relevant, so without this union they can't enqueue, drain, or build until
        // the latch releases + a residency poll + a sliced drain (~1.75 s of late mount
        // behind the veil). The collected presentation set through the ordinary relevance
        // policy with the shell gates bypassed answers the same question the post-release
        // reconcile does — the spatial-key-memoized grid walk the poll already pays.
        {
          const cookSeen = new Set();
          for (const entity of firstFlightEntities) {
            if (entity && entity.id != null) cookSeen.add(entity.id);
          }
          // The collect seam (journal walk + ledger scratch loops + this union walk) ran
          // ~5-12 ms atomic between GPU yields — visible inside the transition. Drive the
          // chunked twin on the shared slice clock, and keep the array LOCAL: a
          // suspended walk's out buffer spans beats, so sharing it with another
          // walk's collect would silently drop rows either side writes.
          const presentation = [];
          await run('warmLedgerRefill', warmNearbyLedgerRowsSteps(state), () => warmNearbyLedgerRows(state));
          if (cookStale()) return cookSuperseded;
          const jumpWidenScan = makeHoldExemptScanContext(state);
          await run('presentationCollect', collectMeshPresentationEntitiesChunked(state, presentation),
            () => collectMeshPresentationEntities(state, presentation));
          if (cookStale()) return cookSuperseded;
          for (const entity of presentation) {
            if (!entity || entity.id == null || cookSeen.has(entity.id)) continue;
            // Field-rock records keep their own deliberate coverage (variant-key cook cap
            // + proximity promote + the prewarmed instanced pool); widening them here
            // would build standalone meshes the pool contract never expects.
            if (entity.type === 'asteroid') continue;
            if (!isEntityRenderRelevant(entity, state, null, { bypassShellGates: true, scan: jumpWidenScan })
                && !entityWithinPlayerRadiusScan(entity, state, jumpWidenScan.prefetchRadius, jumpWidenScan)) continue;
            cookSeen.add(entity.id);
            firstFlightEntities.push(entity);
            if (sliceDue()) {
              const superseded = await yieldCookSlice();
              if (superseded) return superseded;
            }
          }
          presentation.length = 0;
          // Publish the census we just built, including any retained tow,
          // before releasing the old scene. A delayed cook must stamp nothing.
          if (cookStale()) return cookSuperseded;
          getLoadSession(state).bindSectorRoster(state, cookSeen, firstFlightEntities);
        }
        // Departing a dense sector sweeps hundreds of mounted meshes through GL dispose —
        // the same brick class the build drain below slices, so it rides the same clock.
        for (const [id, mesh] of this._meshes) {
          const entity = resolveWorldPresentationEntity(state, id);
          if (entity && isEntityRenderRelevant(entity, state)) continue;
          this._unbindPresentationMesh(id, mesh, true);
          releaseAsteroidInstancesForEntity(this._asteroidInstancePool, id);
          this.scene.remove(mesh);
          // Row bookkeeping before the first teardown yield — same race as
          // the leftover sweep: a suspended corpse must not stay addressable
          // for a double despawn push or an id-reissue delete.
          this._meshes.delete(id);
          this._meshesVersion += 1;
          clearEntityMeshReference(entity, mesh);
          const departMeasure = { receivers: 0 };
          const departDispose = disposeObjectSteps(mesh, departMeasure, this.state);
          let departTorn = false;
          for (;;) {
            let departDone = false;
            try {
              departDone = departDispose.next().done === true;
            } catch (error) {
              // Per-corpse catch (despawn-lane contract): flag the torn subtree
              // for remount re-arm, settle the tally via dirty recount (null),
              // and keep the depart sweep alive for the corpses behind it.
              stormWarn('depart-dispose-iterator-step-failed', '[render] depart dispose iterator step failed', error);
              if (mesh && mesh.userData) mesh.userData.sfDespawnPartialTeardown = true;
              departTorn = true;
              departDone = true;
            }
            if (departDone) break;
            if (sliceDue()) {
              const superseded = await yieldCookSlice();
              if (superseded) return superseded;
            }
          }
          noteShadowMeshRemoved(this, mesh, departTorn ? null : departMeasure.receivers);
          if (sliceDue()) {
            const superseded = await yieldCookSlice();
            if (superseded) return superseded;
          }
        }
        const args = [firstFlightEntities, this._meshes, this._meshBuildQueuedIds, this._meshBuildQueue];
        await run('meshBuildEnqueue', enqueueMissingMeshBuildsSteps(...args),
          () => enqueueMissingMeshBuilds(...args));
        if (cookStale()) return cookSuperseded;
        const jumpBuildsStarted = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        // The whole destination cohort's procedural builds used to drain unbounded inside this
        // same task — the last un-sliced brick on the enter path, visible as a hard freeze of the
        // jump-transition visuals. Bounded slices + a frame yield between them keep the transition
        // presenting; same builds, same order. A refused late-present start is the only
        // zero-progress outcome (every call the gate admits consumes ≥1 head), and the gate's
        // own skip counter force-starts after HEAVY_ADMISSION_EVENTUAL_SKIP refusals — so the
        // loop terminates on bounded slices alone and an unbounded tail drain never runs inside
        // the veil (the veil still lifts on pipelinePrecompile, so the first live frame is
        // identical either way).
        let jumpBuilt = 0;
        while (this._meshBuildQueueHead < this._meshBuildQueue.length) {
          // Ride the shared slice clock like the legs above: a sibling-spent
          // frame yields before this pass's drain, not after it.
          if (sliceDue()) {
            const superseded = await yieldCookSlice();
            if (superseded) return superseded;
          }
          jumpBuilt += this._drainMeshBuildQueue(RUNTIME_MESH_BUILD_BUDGET) || 0;
          if (this._meshBuildQueueHead >= this._meshBuildQueue.length) break;
          await yieldLiveSectorGpu();
          if (cookStale()) return cookSuperseded;
        }
        recordOpeningCookStep(state.render, 'jump.meshBuilds', jumpBuildsStarted, 'resolved', {
          built: jumpBuilt,
          firstFlightEntities: firstFlightEntities.length,
        });
        // The arrival's files: the loader's prefetch started at the charge and the tunnel joined it;
        // the GPU legs below need the destination's hulls decoded, so wait for the load to settle
        // (decoded or counted failed, never a timer). The veil is the only thing that waits.
        if (cookOwner && cookOwner.loadReady) {
          try { await cookOwner.loadReady; } catch (_) { /* a failed load keeps the procedural boundary */ }
          if (cookStale()) return cookSuperseded;
        }
        // Helios leftover FX (entity:fx:77/81) is still compiling when the Ceres
        // jump shell starts. Flushing that queue then 1x1ing firstFlightRoots
        // TDR'd Intel in prepareStartupGpuResidency (headed sector-entry run70).
        resumeAuthoredUpgradeQueueForLoadingHulls(scene);
        const cook = await state.render.cookLiveSceneGpu({
          present: true,
          skipBuffers: true,
          holdLeftoverFx: true,
          yieldToMain: yieldLiveSectorGpu,
        });
        if (cookStale()) return cookSuperseded;
        // The fenced touch draw ran: the loader's readiness for this arrival epoch.
        if (cookOwner && cookOwner.sectorId && this._sectorArchetypeBank) {
          this._sectorArchetypeBank.noteTouchDraw(cookOwner.sectorId, cookOwner.enterEpoch);
        }
        await this._admitAdventureFlightStock(() => !cookStale() && getLoadSession(state).holds.sectorShellAdmission === true,
          yieldLiveSectorGpu, 'jump');
        if (cookStale()) return cookSuperseded;
        // cook.buffers stays skipped for the run70 TDR, but scene-level instance pools have no
        // per-subject admission owner: chunks published during this window would otherwise first
        // upload inside a presented post-jump bloomScene — the same brick class the opening
        // census exists to prevent. Seal only what is still unstamped: a bounded, yielded sweep
        // over instanced drawables, a fraction of the full-scene buffer pass.
        const poolSealStarted = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        let poolSeal = null;
        try {
          let unresidentPools;
          if (typeof collectUnresidentInstancedDrawablesSteps === 'function') {
            const poolIt = collectUnresidentInstancedDrawablesSteps(scene);
            // Census checkpoints share a frame while there is CPU budget left.
            // The upload below still yields on the actual GPU admission clock.
            const pacePoolCensus = createSlicedYield(yieldLiveSectorGpu, {
              shouldYield: () => pacedFrameSpend() >= PACED_FRAME_BUDGET_MS,
              debit: notePacedFrameSpend,
              debitGate: () => state.mode === 'flight',
            });
            for (;;) {
              const poolStep = poolIt.next();
              if (poolStep.done) { unresidentPools = poolStep.value; break; }
              await pacePoolCensus();
              if (cookStale()) return cookSuperseded;
            }
          } else {
            unresidentPools = collectUnresidentInstancedDrawables(scene);
          }
          poolSeal = unresidentPools.length > 0
            ? await prepareStartupGpuResidency(renderer, unresidentPools, {
              yieldToMain: yieldLiveSectorGpu,
              includeEmpty: true,
              onBlockingSlice: recordAuthoredAdmissionBlockingSlice,
            })
            : { skipped: true, reason: 'no-unresident-instances' };
        } catch (error) {
          poolSeal = { skipped: true, reason: String(error && error.message || error) };
        }
        if (cookStale()) return cookSuperseded;
        recordOpeningCookStep(state.render, 'jump.instancePoolSeal', poolSealStarted,
          poolSeal && poolSeal.skipped === true ? 'skipped' : 'resolved', {
            reason: poolSeal && poolSeal.reason,
          });
        const leftover = { skipped: true, reason: 'jump-hold-leftover-fx' };
        return {
          skipped: false,
          liveScene: true,
          sectorId: sector && sector.id || null,
          cook,
          leftover,
        };
      } finally {
        if (this._touchDrawableCensus?.generation === touchCensusGeneration) this._touchDrawableCensus = null;
        // A GPU reset or retry can cancel this admission without replacing the
        // sector. Retire our work, but only freeze what our submission can release.
        if (!entryStale()) {
          state.render.liveSectorGpuAdmission = false;
          getLoadSession(state).roster.liveSectorFirstFlightIds = null;
          if (!cookStale()) {
            holdAuthoredUpgradeQueueForFirstFlight(scene, { loading: state.mode === 'loading' });
            freezeOpeningGraphPublication(this);
            try { console.info(formatOpeningCookLedger(jumpLedger)); } catch { /* diagnostics only */ }
            armSectorArrivalPublishRelease(this);
          }
        }
      }
    };
}
