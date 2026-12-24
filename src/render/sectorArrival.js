import {
  FIRST_FLIGHT_ROCK_COOK_CAP, asteroidFirstFlightCookKey, collectFirstFlightCookEntities,
  collectFirstFlightCookEntitiesSteps, firstFlightRockCookRadiusWu,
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
import { closeCookStepsIter, laneWarn, stormWarn } from './rendererShared.js';
import {
  collectMeshPresentationEntities, collectMeshPresentationEntitiesChunked, warmNearbyLedgerRows,
  warmNearbyLedgerRowsSteps,
} from '../world/presentationSources.js';
import { drainDeferredEnterMaterializers } from '../core/sectorEnterDefer.js';
import { entityWithinPlayerRadiusScan, makeHoldExemptScanContext } from './runtime/residencyAdmissionQueries.js';
import { getLoadSession } from '../core/loadSession.js';
import { laneCommandSink } from '../core/simLaneCommands.js';
import { noteLaneFault } from '../core/warnDedup.js';
import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import { promoteAsteroidFieldRock, queryAsteroidFieldNearestSteps } from '../world/asteroidField.js';
import { releaseAsteroidInstancesForEntity } from './instanceLayer/instanceLayer.js';
import { yieldForLoadWork as yieldToBrowser } from '../core/pacedSlice.js';

/** Own the live sector-entry materialization while using the renderer's scene services. */
export function createSectorEnterMaterializer({
  RUNTIME_MESH_BUILD_BUDGET, armSectorArrivalPublishRelease, captureLiveSectorCookStale,
  disposeObjectSteps, enqueueMissingMeshBuilds, enqueueMissingMeshBuildsSteps,
  freezeOpeningGraphPublication, isEntityRenderRelevant, noteShadowMeshRemoved,
  recordAuthoredAdmissionBlockingSlice, renderer, rendererGenerationIsActive,
  resolveWorldPresentationEntity, runCookSyncTwin, scene, state,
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
        drainDeferredEnterMaterializers(state, sector);
        return { skipped: true, reason: 'not-flight' };
      }
      if (getLoadSession(state).holds.sectorShellAdmission !== true) {
        drainDeferredEnterMaterializers(state, sector);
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
        // providerYield seams inherit it through the shared yield helper.
        // Unfreeze rides too: the depart sweep's hide wave + the new sector's
        // bound restores queue re-show rows the whole cook long.
        this._drainHiddenFreezeQueue?.();
        this._drainHiddenUnfreezeQueue?.();
        this._drainFoundryEnvPending?.();
      };
      state.render.liveSectorGpuAdmission = true;
      // A second sector:enter inside a yield gap makes this cook stale: it captured S1 while
      // the world moved to S2 — the stale census's provider calls then run cleanup/mint under
      // the wrong sector (traffic._cookProvider's dedupe fails on the sector OBJECT, so its
      // _cleanup wipes S2's roster and re-mints S1 hulls into live space stamped with S2's
      // epoch). Generations plus a currentSectorId re-check at every yield bail the stale
      // cook; the newest invocation owns the shared queues, flags, and its own finally tail.
      this._liveSectorCookGeneration = (this._liveSectorCookGeneration || 0) + 1;
      const touchCensusGeneration = this._liveSectorCookGeneration;
      if (cookOwner) cookOwner.generation = this._liveSectorCookGeneration;
      const cookStale = captureLiveSectorCookStale();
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
          const jumpEnvBindIter = bindEnvironmentToStandardMaterialsSteps(scene, scene.environment);
          for (;;) {
            let envStep;
            try {
              envStep = jumpEnvBindIter.next();
            } catch (driveError) {
              closeCookStepsIter(jumpEnvBindIter);
              noteLaneFault(state, 'envBindSteps');
              laneWarn(state, 'envBindSteps', '[render] env-bind steps drive failed; running the sync twin', driveError);
              runCookSyncTwin('env-bind', () =>
                bindEnvironmentToStandardMaterials(scene, scene.environment));
              break;
            }
            if (envStep.done) break;
            if (cookStale()) return cookSuperseded;
            await jumpEnvBindYield(false);
          }
        }
        const player = state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(state.playerId)
          : null;
        if (player && player.pos && !laneCommandSink()) {
          const px = Number(player.pos.x) || 0;
          const pz = Number(player.pos.z) || 0;
          const rockCookRadius = firstFlightRockCookRadiusWu(state);
          // Ring-ascending emit instead of collect-all + O(H log H) sort (F9
          // parity): the promote consumes the stream directly so a dense field
          // no longer pays a whole in-radius collect + unsuspendable sort.
          const rockHits = [];
          const rockEmit = queryAsteroidFieldNearestSteps(state, player.pos, rockHits,
            1024, rockCookRadius);
          const seenRockKeys = new Set();
          let rockCursor = 0;
          let rockDone = false;
          let rockPromotesSinceYield = 0;
          while (!rockDone && seenRockKeys.size < FIRST_FLIGHT_ROCK_COOK_CAP) {
            try {
              if (rockEmit.next().done) rockDone = true;
            } catch (driveError) {
              // A throwing emit abandons its tail — the collected prefix is a
              // legal partial promotion set (unpromoted rocks stay instanced).
              closeCookStepsIter(rockEmit);
              stormWarn('rock-emit-drive-failed-promoting-the-collected-p', '[render] rock emit drive failed; promoting the collected prefix', driveError);
              rockDone = true;
            }
            for (; rockCursor < rockHits.length
                && seenRockKeys.size < FIRST_FLIGHT_ROCK_COOK_CAP; rockCursor += 1) {
              const rec = rockHits[rockCursor];
              const dx = rec.pos.x - px;
              const dz = rec.pos.z - pz;
              const reach = rockCookRadius + (Number(rec.radius) || 0);
              if (dx * dx + dz * dz > reach * reach) continue;
              const key = asteroidFirstFlightCookKey(rec);
              if (seenRockKeys.has(key)) continue;
              const promoted = promoteAsteroidFieldRock(state, rec.id, this._simHelpers, 'first-flight-cook');
              if (!promoted) continue;
              seenRockKeys.add(key);
              // A promote fans a synchronous entity:spawned emit to ~24 listeners —
              // pace the burst or the cook's slice clock parks for the whole tail.
              if ((++rockPromotesSinceYield % 4) === 0) {
                if (cookStale()) return cookSuperseded;
                await yieldLiveSectorGpu();
              }
            }
            if (rockDone) break;
            if (cookStale()) return cookSuperseded;
            await yieldLiveSectorGpu();
          }
        }
        // Deterministic population arm: systems that materialize bodies on sector:enter
        // (the vesper ensemble, wingmen, aftermath markers, missions, uniqueWrecks, traffic,
        // intervention, factionPresence, heistFacilities, asteroidSites, salvage, automation)
        // register here so their spawn lands inside this census rather than on listener
        // registration order or the emit slice boundary. A NON-provider enter materializer
        // is only covered when its listener registers before 'render' in
        // PRODUCTION_INIT_ORDER — render's own handler sits in the drained tail past the
        // SECTOR_ENTER_LISTENER_BUDGET slice, so anything registered later (or spawned past
        // the drain window) mounts post-census. Route new enter-time materializers through
        // sectorCookProviders instead of relying on that ordering.
        const cookProviders = this._simHelpers && this._simHelpers.sectorCookProviders;
        if (cookStale()) return cookSuperseded;
        const providerNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
        const queue = state.render?.deferredEnterMaterializers;
        const liveEpoch = state.world?.enterSerial;
        const censusProviders = [];
        let deferred = null;
        if (Array.isArray(queue) && queue.length) {
          // Keep emit order and the last emit stamp for each provider. Never replay
          // its registered twin: that would spawn a second cohort during the jump.
          deferred = new Map();
          for (const entry of queue.splice(0)) {
            const provider = entry?.provider;
            if (typeof provider === 'function'
                && (entry.epoch == null || liveEpoch == null || entry.epoch === liveEpoch)) {
              censusProviders.push(provider);
              deferred.set(provider, { clock: entry.clock, tick: entry.tick });
            }
            // Both live and superseded entries restart from scratch on the next enter.
            try { entry?.iterator?.return?.(); }
            catch (error) {
              try {
                recordOpeningCookStep(state.render, 'jump.deferredEnterSplice', providerNow(),
                  'return-failed', { reason: String(error?.message || error) });
              } catch { /* diagnostics only */ }
            }
          }
        }
        if (Array.isArray(cookProviders)) {
          for (const provider of cookProviders) {
            if (!deferred?.has(provider)) censusProviders.push(provider);
          }
        }
        let providerSliceStart = providerNow();
        // The debit gate captures the mode the slice opened under — a mid-slice
        // mode flip must not forfeit the slice's posted spend.
        let providerSliceModeArmed = state.mode === 'flight';
        // This cook runs while real flight frames present, so its slices ride the
        // shared wallet too: yield early when a sibling lane already spent the
        // frame, and post the slice's own spend on the way out.
        const providerSliceDue = () => providerNow() - providerSliceStart >= 8
          || (state.mode === 'flight' && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS);
        const providerYield = async () => {
          if (providerSliceModeArmed) notePacedFrameSpend(providerNow() - providerSliceStart);
          await yieldLiveSectorGpu();
          providerSliceStart = providerNow();
          providerSliceModeArmed = state.mode === 'flight';
          if (cookStale()) return cookSuperseded;
          return null;
        };
        // A callback may remove its own registration. Always walk the snapshot.
        for (const provider of censusProviders) {
          if (cookStale()) return cookSuperseded;
          const entry = deferred?.get(provider);
          const deferredEnterClock = entry?.clock;
          const deferredEnterTick = entry?.tick;
          const providerRender = state.render;
          const prevDeferredEnterClock = providerRender._deferredEnterClock;
          const prevDeferredEnterTick = providerRender._deferredEnterTick;
          const pinDeferredEnter = () => {
            if (deferredEnterClock != null) providerRender._deferredEnterClock = deferredEnterClock;
            if (deferredEnterTick != null) providerRender._deferredEnterTick = deferredEnterTick;
          };
          const unpinDeferredEnter = () => {
            providerRender._deferredEnterClock = prevDeferredEnterClock;
            providerRender._deferredEnterTick = prevDeferredEnterTick;
          };
          let iterator = null;
          let iteratorDone = false;
          let yieldedSuperseded = null;
          try {
            pinDeferredEnter();
            iterator = provider(sector);
            // Chunked providers return an iterator the census drives serially to completion
            // before the next provider starts (cross-provider adoption order holds), yielding
            // between atomic items on the same slice clock. The pin only covers synchronous
            // provider code — each awaited yield restores it so a yielded frame can't leak
            // the entry's emit clock to live-path callers of the pin helpers.
            if (iterator && typeof iterator.next === 'function') {
              for (;;) {
                // Staleness is consulted per atomic item too: a continuous membership
                // flip mid-drive must not mint into a sector the cook no longer owns.

                if (cookStale()) break;
                const step = iterator.next();
                if (step.done) { iteratorDone = true; break; }
                if (providerSliceDue()) {
                  unpinDeferredEnter();
                  let superseded = null;
                  try { superseded = await providerYield(); } finally { pinDeferredEnter(); }
                  if (superseded) { yieldedSuperseded = superseded; break; }
                }
              }
            }
          } catch (providerError) {
            if (cookStale()) return cookSuperseded;
            try {
              recordOpeningCookStep(state.render, 'jump.sectorCookProvider', providerSliceStart,
                'failed', { reason: String(providerError && providerError.message || providerError) });
            } catch { /* ledger bookkeeping only */ }
            if (cookStale()) return cookSuperseded;
            continue;
          } finally {

            // Close a truncated provider while its emit clock is still pinned —
            // a provider finally doing durable-clock work inside return() must see
            // the entry's own clock, not the restored outer one. A throwing
            // return() rides here instead of inside the provider try so it can't
            // be recorded as a provider failure or swallow the supersession (after
            // the last provider there is no loop-head recheck).
            if (iterator && !iteratorDone && typeof iterator.return === 'function') {
              try {
                iterator.return();
              } catch (returnError) {
                try {
                  recordOpeningCookStep(state.render, 'jump.sectorCookProvider', providerSliceStart,
                    'return-failed', { reason: String(returnError && returnError.message || returnError) });
                } catch { /* ledger bookkeeping only */ }
              }
            }
            // Restore the previous pin — a suspended outer driver (another drain,
            // a superseded cook's own provider window) may still be holding one.
            // Restore lands on the captured render object, not a replacement
            // that may have been installed while this provider was suspended.
            providerRender._deferredEnterClock = prevDeferredEnterClock;
            providerRender._deferredEnterTick = prevDeferredEnterTick;
          }
          if (cookStale() || yieldedSuperseded) {
            return yieldedSuperseded || cookSuperseded;
          }
          if (providerSliceDue()) {
            const superseded = await providerYield();
            if (superseded) return superseded;
          }
        }
        // The entity collect and teardown ride the SAME clock as the provider drive — a
        // fresh clock would let the last provider slice + collect + the first teardown
        // slice run ~16ms+ contiguous between GPU yields.
        if (providerSliceDue()) {
          const superseded = await providerYield();
          if (superseded) return superseded;
        }
        const firstFlightEntitiesIter = typeof collectFirstFlightCookEntitiesSteps === 'function'
          ? collectFirstFlightCookEntitiesSteps(state) : null;
        let firstFlightEntities = null;
        if (firstFlightEntitiesIter) {
          for (;;) {
            if (cookStale()) {
              if (typeof firstFlightEntitiesIter.return === 'function') { try { firstFlightEntitiesIter.return(); } catch { /* cleanup-only */ } }
              return cookSuperseded;
            }
            let censusStep;
            try {
              censusStep = firstFlightEntitiesIter.next();
            } catch (driveError) {
              closeCookStepsIter(firstFlightEntitiesIter);
              noteLaneFault(state, 'firstFlightCensus');
              laneWarn(state, 'firstFlightCensus', '[render] first-flight census drive failed; running the sync twin', driveError);
              firstFlightEntities = runCookSyncTwin('first-flight census',
                () => collectFirstFlightCookEntities(state), []);
              break;
            }
            if (censusStep.done) { firstFlightEntities = censusStep.value; break; }
            if (providerSliceDue()) {
              const superseded = await providerYield();
              if (superseded) return superseded;
            }
          }
        } else {
          firstFlightEntities = collectFirstFlightCookEntities(state);
        }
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
          // chunked twin on the provider slice clock, and keep the array LOCAL: a
          // suspended walk's out buffer spans beats, so sharing it with another
          // walk's collect would silently drop rows either side writes.
          const presentation = [];
          // The refill's corridor walk segments on the provider slice clock;
          // each memo key still commits only when its walk completes.
          if (typeof warmNearbyLedgerRowsSteps === 'function') {
            const warmIterator = warmNearbyLedgerRowsSteps(state);
            for (;;) {
              if (cookStale()) {
                if (typeof warmIterator.return === 'function') { try { warmIterator.return(); } catch { /* cleanup-only */ } }
                return cookSuperseded;
              }
              let warmStep;
              try {
                warmStep = warmIterator.next();
              } catch (driveError) {
                closeCookStepsIter(warmIterator);
                noteLaneFault(state, 'warmLedgerRefill');
                laneWarn(state, 'warmLedgerRefill', '[render] warm ledger refill drive failed; running the sync twin', driveError);
                runCookSyncTwin('warm ledger refill', () => warmNearbyLedgerRows(state));
                break;
              }
              if (warmStep.done) break;
              if (providerSliceDue()) {
                const superseded = await providerYield();
                if (superseded) {
                  if (typeof warmIterator.return === 'function') { try { warmIterator.return(); } catch { /* cleanup-only */ } }
                  return superseded;
                }
              }
            }
          } else {
            warmNearbyLedgerRows(state);
          }
          const jumpWidenScan = makeHoldExemptScanContext(state);
          {
            const collectIterator = collectMeshPresentationEntitiesChunked(state, presentation);
            let collectDone = false;
            try {
            for (;;) {
              if (cookStale()) {

                if (typeof collectIterator.return === 'function') { try { collectIterator.return(); } catch { /* cleanup-only */ } }
                return cookSuperseded;
              }
              let step;
              try {
                step = collectIterator.next();
              } catch (driveError) {
                collectDone = true;
                noteLaneFault(state, 'presentationCollect');
                laneWarn(state, 'presentationCollect', '[render] presentation collect drive failed; running the sync twin', driveError);
                runCookSyncTwin('presentation collect',
                  () => collectMeshPresentationEntities(state, presentation));
                break;
              }
              if (step.done) { collectDone = true; break; }
              if (providerSliceDue()) {
                const superseded = await providerYield();
                if (superseded) {

                  if (typeof collectIterator.return === 'function') { try { collectIterator.return(); } catch { /* cleanup-only */ } }
                  return superseded;
                }
              }
            }
            } finally {
              if (!collectDone && typeof collectIterator.return === 'function') {
                try { collectIterator.return(); } catch { /* preserve the original failure */ }
              }
            }
          }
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
            if (providerSliceDue()) {
              const superseded = await providerYield();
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
        this._meshReleaseBatchBegin?.();
        try {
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
              if (providerSliceDue()) {
                const superseded = await providerYield();
                if (superseded) return superseded;
              }
            }
            noteShadowMeshRemoved(this, mesh, departTorn ? null : departMeasure.receivers);
            if (providerSliceDue()) {
              const superseded = await providerYield();
              if (superseded) return superseded;
            }
          }
        } finally {
          this._meshReleaseBatchEnd?.();
        }
        const providerEnqueueIter = enqueueMissingMeshBuildsSteps(
          firstFlightEntities,
          this._meshes,
          this._meshBuildQueuedIds,
          this._meshBuildQueue,
        );
        for (;;) {
          let enqueueStep;
          try {
            enqueueStep = providerEnqueueIter.next();
          } catch (driveError) {
            closeCookStepsIter(providerEnqueueIter);
            noteLaneFault(state, 'meshBuildEnqueue');
            laneWarn(state, 'meshBuildEnqueue', '[render] mesh-build enqueue drive failed; running the sync twin', driveError);
            runCookSyncTwin('mesh-build enqueue', () => enqueueMissingMeshBuilds(
              firstFlightEntities,
              this._meshes,
              this._meshBuildQueuedIds,
              this._meshBuildQueue,
            ));
            break;
          }
          if (enqueueStep.done) break;
          if (providerSliceDue()) {
            const superseded = await providerYield();
            if (superseded) return superseded;
          }
        }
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
          // Ride the provider slice clock like the legs above: a sibling-spent
          // frame yields before this pass's drain, not after it.
          if (providerSliceDue()) {
            const superseded = await providerYield();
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
        // Entry replacement can supersede this cook without minting another generation.
        if (!cookStale()) {
        state.render.liveSectorGpuAdmission = false;
        getLoadSession(state).roster.liveSectorFirstFlightIds = null;
        holdAuthoredUpgradeQueueForFirstFlight(scene, { loading: state.mode === 'loading' });
        freezeOpeningGraphPublication(this);
        try { console.info(formatOpeningCookLedger(jumpLedger)); } catch { /* diagnostics only */ }
        // A jump stays in flight, so it explicitly re-arms the publication release.
        armSectorArrivalPublishRelease(this);
        }
      }
    };
}
