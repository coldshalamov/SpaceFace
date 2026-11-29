import { Group } from 'three';
import { SWARM_DEBRIS_MAX } from '../../data/swarmArenaLayout.js';
import { SWARM_REINFORCE_SURGE_MAX } from '../../data/swarmMode.js';
import { foundryGeologyStockRecipe, planFoundryGeologyReserve, planFoundryVisualReserve } from '../../runtime/foundryVisualReservePlan.js';
import {
  clearFoundryFlightBoundaries, createFoundryFlightPreparationEntity, describeFoundryFlightStock, disposeRejectedFoundryFlightBoundary,
  hasReadyFoundryFlightGeologyTemplate, parkFoundryFlightBoundary, pumpAuthoredUpgradeQueue,
  reconcileFoundryFlightBoundaries, registerOwnerRelease,
  stageFoundryFlightBoundary, takeFoundryFlightBoundary,
} from '../partsLibrary.js';
import { authoredBoundaryPreparationSignature } from '../runtime/sectorBoundaryLifecycle.js';
import { yieldToBrowser } from '../startupGpuResidency.js';

function scheduledOpeningTarget(row) {
  // Scheduled batches can cross the first color frame only a few ticks apart.
  return Math.min(row.warmCount, row.scheduled ?? 0);
}

function* preparationTargets(rows, opening) {
  for (const row of rows) {
    const target = opening ? scheduledOpeningTarget(row) : row.openingCount;
    if (target > 0) yield [row, target, opening];
  }
  if (opening) {
    for (const row of rows) {
      if (row.openingRefillCount > 0) {
        yield [row, scheduledOpeningTarget(row) + row.openingRefillCount, true];
      }
    }
  }
  for (const row of rows) {
    if (row.burstCount > 0 || row.refillLimit > 0 || row.residentCount > 0 || row.fieldCount > 0) yield [row, 1];
  }
  const refillRows = rows.filter(row => row.refillLimit > 0);
  const refillDepth = refillRows.reduce((max, row) => Math.max(max, row.warmCount), 0);
  for (let depth = 2; depth <= refillDepth; depth++) {
    for (const row of refillRows) yield [row, depth];
  }
  for (const row of rows) if (row.scheduled > 0) yield [row, row.scheduled];
  const maxStock = rows.reduce((max, row) => Math.max(max, row.warmCount), 0);
  for (let depth = 1; depth <= maxStock; depth++) {
    for (const row of rows) yield [row, depth];
  }
}

/** Own the worker scene's idle stock. A successful take transfers ownership to the actor layer. */
export function createPictureFoundryStock({ renderer, scene, state, signal, build, onRejected = () => {} }) {
  let disposed = false;
  let generation = 0;
  let work;
  let preparation = Promise.resolve();

  function ownerIsCurrent(owner) {
    return state.run === owner.run && state.world === owner.world
      && state.world?.enterSerial === owner.enterSerial
      && state.render.admissionRunGeneration === owner.admission
      && renderer.getContext() === owner.gl && owner.gl?.isContextLost?.() !== true
      && scene.environment === owner.environment
      && authoredBoundaryPreparationSignature(renderer, state, state.contextRestoreSeq) === owner.signature;
  }

  const jobIsCurrent = job => !disposed && work === job && !job.controller.signal.aborted && ownerIsCurrent(job);

  async function stageUnit(job, group, row, id, isActive, allowGeologyTemplate) {
    const spec = createFoundryFlightPreparationEntity({ ...row.exemplar, id: `${job.specPrefix}:${job.generation}:${row.key}:${id}` });
    let boundary;
    let adopted = false;
    try {
      boundary = build(spec);
      if (!boundary?.isObject3D || typeof boundary.userData.requestAuthoredUpgrade !== 'function') {
        throw new Error('No authored stock publisher');
      }
      boundary.visible = false;
      group.add(boundary);
      const upgrade = boundary.userData.requestAuthoredUpgrade(renderer, scene, {
        signal: job.controller.signal, lodLevel: 'lod0', admissionVisible: true, residencyRole: job.role,
        foundryRosterWitness: true, deferBoundaryPublication: true, deferPackagePoolActivation: true,
        isResidencyOwnerActive: isActive, upgradeJobKey: spec.id,
      });
      pumpAuthoredUpgradeQueue(scene);
      const receipt = await upgrade;
      if (!isActive()) return null;
      adopted = await stageFoundryFlightBoundary(spec, boundary, renderer, scene, {
        capacity: row.capacity + (job.streamExtra.get(row.key) ?? 0), state, allowGeologyTemplate,
      });
      if (!adopted && isActive()) throw new Error(`Stock admission incomplete (${receipt?.status ?? 'missing receipt'})`);
      return adopted ? boundary : null;
    } finally {
      if (!adopted && boundary?.isObject3D) await disposeRejectedFoundryFlightBoundary(boundary, state);
    }
  }

  function stockGroup(job) {
    const group = new Group();
    group.name = job.role === 'adventure-flight-reserve' ? 'Adventure flight reserve' : 'Foundry flight reserve';
    group.visible = false;
    group.userData.rosterPrewarm = job.role;
    group.userData.warmBuilding = true;
    scene.add(group);
    return group;
  }

  function inventoryRows(rows, extra, preserveIdle = false, trimIdle = new Map()) {
    return rows.map(row => {
      const count = extra.get(row.key) ?? 0;
      const idle = preserveIdle ? describeFoundryFlightStock(row.exemplar, renderer, scene, state).idle ?? 0 : 0;
      const trimmed = trimIdle.get(row.key);
      return count || idle > row.warmCount || trimmed !== undefined
        ? { ...row, capacity: row.capacity + count, warmCount: trimmed ?? Math.max(idle, row.warmCount + count) } : row;
    });
  }

  async function prepareHint(job, group) {
    const hint = job.streamHint;
    if (!hint || hint === job.handledHint || job.openingStatus !== 'ready' || !jobIsCurrent(job)) return;
    job.handledHint = hint;
    const row = job.rows.find(row => row.enemyId === hint.enemyId && row.streamWeight > 0);
    if (!row) return;
    const isActive = () => jobIsCurrent(job) && job.streamHint === hint;
    let capacitiesChanged = false;
    const obsoleteIdle = [];
    for (const [key, extra] of job.streamExtra) {
      if (key === row.key) continue;
      const prior = job.rows.find(row => row.key === key);
      const { idle = 0, claimed = 0 } = describeFoundryFlightStock(prior.exemplar, renderer, scene, state);
      const stillOwned = Math.min(extra, Math.max(0, idle + claimed - prior.capacity, idle - prior.warmCount));
      const reclaimable = Math.min(stillOwned, Math.max(0, idle - prior.warmCount),
        Math.max(0, prior.capacity + stillOwned - claimed));
      if (reclaimable) obsoleteIdle.push({ key, idle, reclaimable });
      if (stillOwned === extra) continue;
      capacitiesChanged = true;
      if (stillOwned) job.streamExtra.set(key, stillOwned);
      else job.streamExtra.delete(key);
    }
    const initial = describeFoundryFlightStock(row.exemplar, renderer, scene, state);
    const deficit = Math.max(0, hint.batchLimit - (initial.reusable ?? 0));
    const unused = Math.max(0, row.capacity + (job.streamExtra.get(row.key) ?? 0) - (initial.idle ?? 0) - (initial.claimed ?? 0));
    let availableExtra = SWARM_REINFORCE_SURGE_MAX - [...job.streamExtra.values()].reduce((sum, size) => sum + size, 0);
    const needed = Math.min(Math.max(0, deficit - unused),
      Math.max(0, (row.streamCapacityGap ?? 0) - (job.streamExtra.get(row.key) ?? 0)));
    const trimIdle = new Map();
    for (const { key, idle, reclaimable } of obsoleteIdle) {
      if (availableExtra >= needed) break;
      const reclaimed = Math.min(needed - availableExtra, reclaimable);
      const remaining = job.streamExtra.get(key) - reclaimed;
      if (remaining) job.streamExtra.set(key, remaining);
      else job.streamExtra.delete(key);
      trimIdle.set(key, idle - reclaimed);
      availableExtra += reclaimed;
      capacitiesChanged = true;
    }
    const add = Math.min(availableExtra, needed);
    if (add) job.streamExtra.set(row.key, (job.streamExtra.get(row.key) ?? 0) + add);
    if (add || capacitiesChanged) {
      reconcileFoundryFlightBoundaries(renderer, scene, state, inventoryRows(job.rows, job.streamExtra, true, trimIdle));
    }
    let staged = false;
    for (let unit = 0; unit < deficit && isActive(); unit++) {
      const { reusable = 0, idle = 0, claimed = 0 } = describeFoundryFlightStock(row.exemplar, renderer, scene, state);
      if (reusable >= hint.batchLimit || idle + claimed >= row.capacity + (job.streamExtra.get(row.key) ?? 0)) break;
      try {
        if (!await stageUnit(job, group, row, `stream:${++job.streamUnit}`, isActive, false)) break;
        staged = true;
      } catch (error) {
        if (isActive()) onRejected({ wave: job.wave, stock: true, key: row.key, kind: row.exemplar.type,
          reason: String(error?.message || error) });
        break;
      }
      await yieldToBrowser();
    }
    if (staged && jobIsCurrent(job)) {
      return { key: row.key, count: describeFoundryFlightStock(row.exemplar, renderer, scene, state).idle ?? 0 };
    }
  }

  const stockFor = row => describeFoundryFlightStock(row.exemplar, renderer, scene, state);
  const terrainReady = (job, row, stock = stockFor(row)) => stock.reusable > 0 || (stock.blueprint
      && (job.liveCopies.get(row.key) ?? 0) < (job.burstLimits.get(row.key) ?? 0));
  function rejectOpeningTerrain(job, row, reason) {
    job.openingStatus = 'failed';
    onRejected({ wave: job.wave, stock: true, mandatory: true, key: row.key, kind: row.exemplar.type, reason });
  }

  async function admitOpeningTerrain(job, group, retained, isActive) {
    while (isActive()) {
      const row = job.openingTerrain.find(row => !terrainReady(job, row));
      if (!row) {
        job.openingStatus = 'ready';
        return;
      }
      const stock = stockFor(row);
      const claims = job.terrainClaims.get(row.key) ?? 0;
      const priorClaims = job.terrainPrimedAt.get(row.key);
      // Only actual held-roster claims authorize another admission attempt.
      // Trimmed, invalidated, or failed stock cannot keep retrying on its own.
      if (priorClaims != null && (claims <= priorClaims || job.terrainRepairs >= SWARM_DEBRIS_MAX * 2)) {
        rejectOpeningTerrain(job, row, 'Opening terrain has no reusable admitted entry');
        return;
      }
      if (priorClaims != null) job.terrainRepairs++;
      job.terrainPrimedAt.set(row.key, claims);
      const extra = (stock.idle ?? 0) + (stock.claimed ?? 0) >= row.capacity - row.refillLimit;
      let adopted = false;
      let reserved = false;
      try {
        if (extra) {
          if (job.physicalRefill.count >= SWARM_DEBRIS_MAX) throw new Error('Terrain refill capacity exhausted');
          job.physicalRefill.count++;
          reserved = true;
        }
        const boundary = await stageUnit(job, group, row, `opening-terrain:${claims}`, isActive, true);
        adopted = !!boundary;
        if (adopted && reserved) registerOwnerRelease(boundary, () => { job.physicalRefill.count--; });
        if (!isActive()) return;
        const stock = stockFor(row);
        if (!adopted || (!terrainReady(job, row, stock) && (job.terrainClaims.get(row.key) ?? 0) <= claims)) {
          throw new Error('Opening terrain has no reusable admitted entry');
        }
        retained.set(row.key, stock.idle);
      } catch (error) {
        if (isActive()) rejectOpeningTerrain(job, row, String(error?.message || error));
        return;
      } finally {
        if (reserved && !adopted) job.physicalRefill.count--;
      }
      await yieldToBrowser();
    }
  }

  function queueOpeningTerrainRepair(job) {
    job.openingStatus = 'pending';
    preparation = preparation.then(async () => {
      const isActive = () => jobIsCurrent(job);
      if (!isActive()) return;
      const group = stockGroup(job);
      try { await admitOpeningTerrain(job, group, new Map(), isActive); }
      finally { group.removeFromParent(); }
      if (isActive() && job.openingStatus === 'ready' && job.streamHint !== job.handledHint) kickStreamDrain(job);
    }).catch(error => {
      if (!jobIsCurrent(job)) return;
      const missing = job.openingTerrain.find(row => !terrainReady(job, row));
      if (missing) rejectOpeningTerrain(job, missing, String(error?.message || error));
      else job.openingStatus = 'failed';
    });
  }

  async function prepare(job, rows, openingRetained) {
    const { physicalRefill } = job;
    const isActive = () => jobIsCurrent(job);
    if (!isActive()) return;
    const retained = openingRetained ?? reconcileFoundryFlightBoundaries(renderer, scene, state, inventoryRows(rows, job.streamExtra));
    let openingRemaining = job.opening ? rows.reduce((sum, row) =>
      sum + Math.max(0, scheduledOpeningTarget(row) + (row.openingRefillCount ?? 0) - (retained.get(row.key) ?? 0)), 0) : 0;
    const failures = new Map();
    if (!job.opening) job.openingStatus = 'ready';
    const group = stockGroup(job);
    try {
      if (job.opening && openingRemaining === 0) {
        await admitOpeningTerrain(job, group, retained, isActive);
        if (job.openingStatus === 'failed') return;
      }
      // Honor authored arrival deadlines before adding depth to optional families.
      for (const [row, desired, mandatory] of preparationTargets(rows, job.opening)) {
        if (!isActive()) break;
        if ((failures.get(row.key) ?? 0) >= 2) continue;
        const blueprintDepth = (row.burstCount ?? 0) + (row.refillLimit ?? 0);
        const hasBlueprint = blueprintDepth > 0 && hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, row.key);
        // Keep exact reserve depth for packages whose authored draw cannot share a blueprint.
        const target = Math.min(row.warmCount - (hasBlueprint ? blueprintDepth : 0), desired);
        for (let index = retained.get(row.key) ?? 0; index < target && isActive(); index++) {
          if (!mandatory && job.openingStatus === 'ready' && job.streamHint !== job.handledHint) {
            const added = await prepareHint(job, group);
            if (!isActive()) break;
            if (added?.key === row.key) index = Math.max(index, added.count);
            else if (added) retained.set(added.key, Math.max(retained.get(added.key) ?? 0, added.count));
            if (index >= target) break;
          }
          const extraRefill = row.refillLimit > 0 && index >= row.baseWarmCount;
          if (extraRefill && (physicalRefill.count >= SWARM_DEBRIS_MAX
              || hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, row.key))) break;
          let adopted = false;
          if (extraRefill) physicalRefill.count++;
          try {
            const boundary = await stageUnit(job, group, row, index, isActive, blueprintDepth > 0);
            adopted = !!boundary;
            if (adopted && extraRefill) {
              registerOwnerRelease(boundary, () => { physicalRefill.count--; });
            }
            if (!isActive()) break;
            retained.set(row.key, index + 1);
            if (mandatory && --openingRemaining === 0) {
              await admitOpeningTerrain(job, group, retained, isActive);
              if (job.openingStatus === 'failed') return;
            }
          } catch (error) {
            if (isActive()) {
              if (mandatory) job.openingStatus = 'failed';
              onRejected({ wave: job.wave, stock: true, mandatory: mandatory === true, key: row.key, kind: row.exemplar.type,
                reason: String(error?.message || error) });
            }
            failures.set(row.key, mandatory ? 2 : (failures.get(row.key) ?? 0) + 1);
            break;
          } finally {
            if (!adopted && extraRefill) physicalRefill.count--;
          }
          await yieldToBrowser();
        }
      }
    } finally {
      group.removeFromParent();
    }
  }

  function startJob(rows, options) {
    work?.controller.abort();
    const streamExtra = options.streamExtra ?? new Map();
    // Reconcile now so arrivals cannot claim obsolete inventory before the composer resumes.
    const retained = reconcileFoundryFlightBoundaries(renderer, scene, state, inventoryRows(rows, streamExtra, options.preserveStreamIdle));
    const job = { ...options, openingStatus: 'pending',
      rows, openingTerrain: options.opening ? rows.filter(row => row.refillLimit > 0) : [],
      terrainPrimedAt: new Map(), terrainClaims: new Map(), terrainClaimedLives: new Set(), terrainRepairs: 0,
      streamExtra, streamUnit: 0,
      run: state.run, world: state.world, enterSerial: state.world?.enterSerial,
      sectorId: state.world?.currentSectorId,
      admission: state.render.admissionRunGeneration, gl: renderer.getContext(), environment: scene.environment,
      signature: authoredBoundaryPreparationSignature(renderer, state, state.contextRestoreSeq), generation: ++generation,
      controller: new AbortController() };
    work = job;
    job.promise = preparation = preparation.then(() => prepare(job, rows, job.opening ? retained : null)).catch(error => {
      if (work === job && !disposed) {
        if (job.openingStatus === 'pending') job.openingStatus = 'failed';
        onRejected({ wave: job.wave, stock: true, reason: String(error?.message || error) });
      }
    });
    return job;
  }

  function kickStreamDrain(job) {
    if (job.streamDrain) return;
    job.streamDrain = preparation.then(async () => {
      if (!jobIsCurrent(job) || job.openingStatus !== 'ready' || job.streamHint === job.handledHint) return;
      const group = stockGroup(job);
      try {
        while (jobIsCurrent(job) && job.streamHint !== job.handledHint) await prepareHint(job, group);
      } finally { group.removeFromParent(); }
    }).catch(error => {
      if (jobIsCurrent(job)) onRejected({ wave: job.wave, stock: true, reason: String(error?.message || error) });
    }).finally(() => {
      job.streamDrain = null;
      // A receipt can arrive after the drain checks its last hint but before its promise settles.
      if (jobIsCurrent(job) && job.openingStatus === 'ready' && job.streamHint !== job.handledHint) kickStreamDrain(job);
    });
    preparation = job.streamDrain;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    work?.controller.abort();
    clearFoundryFlightBoundaries(renderer, state);
  }
  signal.addEventListener('abort', dispose, { once: true });
  if (signal.aborted) dispose();

  return {
    plan(wavePlan, {
      seed, carried, carriedGeology, fieldCandidates, fieldBudget, residentCandidates, carriedSharesWaveBudget,
      terrainStock = [],
    } = {}) {
      if (disposed || typeof state.run?.arenaId !== 'string' || !state.run.arenaId || state.run.kind !== 'survival') return null;
      const visual = planFoundryVisualReserve(wavePlan, {
        arenaId: state.run.arenaId, seed, carried, carriedSharesWaveBudget,
        // This lane refills from the advertised stream hint; the batch floor belongs to the main reserve.
        coverEveryStreamFamily: false,
      });
      if (!visual) return null;
      const wave = wavePlan.swarm.wave;
      const withResidents = (residentCandidates?.length ?? 0) > 0;
      const sameOwner = work && ownerIsCurrent(work);
      // Idle stock is a visual pool once staged. A new run token starts a new logical
      // stream job, but physically compatible inventory still carries forward; the
      // hint ledger below decides how much of that depth the new stream may keep.
      const physicalOwner = work && work.sectorId === state.world?.currentSectorId
        && renderer.getContext() === work.gl && work.gl?.isContextLost?.() !== true
        && scene.environment === work.environment
        && authoredBoundaryPreparationSignature(renderer, state, state.contextRestoreSeq) === work.signature;
      if (sameOwner && (wave < work.wave
          || (wave === work.wave && (work.withResidents || !withResidents)))) return work.promise;
      const geology = planFoundryGeologyReserve(carriedGeology, { fieldCandidates, fieldBudget, residentCandidates })
        .sort((a, b) => b.residentCount - a.residentCount || b.fieldCount - a.fieldCount || b.burstCount - a.burstCount);
      const refillByPlace = new Map(terrainStock.map(({ placeId, refillLimit }) => [placeId, refillLimit]));
      const burstLimits = new Map();
      for (const row of geology) {
        row.baseWarmCount = row.warmCount;
        row.refillLimit = refillByPlace.get(row.exemplar.data.placeId) ?? 0;
        row.warmCount += row.refillLimit;
        row.capacity += row.refillLimit;
        const templateLimit = row.burstCount + row.refillLimit;
        if (templateLimit > 0) burstLimits.set(row.key, templateLimit);
      }
      const openers = visual.rows.filter(row => row.opensWave);
      const rows = [...openers, ...geology, ...visual.rows.filter(row => !row.opensWave)];
      return startJob(rows, { wave, withResidents, opening: state.mode === 'loading',
        role: 'foundry-flight-reserve', specPrefix: 'picture-foundry-stock',
        streamExtra: physicalOwner && wave === work.wave ? work.streamExtra : undefined,
        preserveStreamIdle: physicalOwner && wave === work.wave && work.streamExtra.size > 0,
        burstLimits, liveCopies: physicalOwner ? work.liveCopies : new Map(),
        // One refill batch across all families, including roots transferred to live actors.
        physicalRefill: physicalOwner ? work.physicalRefill : { count: 0 },
      }).promise;
    },
    prepareStreamHint(hint) {
      const job = work;
      const withdrawal = hint?.enemyId === null && hint.batchLimit === 0;
      if (!job || job.role !== 'foundry-flight-reserve' || !jobIsCurrent(job)
          || hint?.runToken !== state.run.retireToken || hint?.wave !== job.wave
          || !Number.isSafeInteger(hint.revision) || hint.revision < 1
          || !Number.isSafeInteger(hint.coverageTick) || hint.coverageTick < 0
          || !Number.isSafeInteger(hint.nextStreamIndex) || hint.nextStreamIndex < 0
          || (!withdrawal && (!Number.isInteger(hint.batchLimit) || hint.batchLimit < 1 || hint.batchLimit > SWARM_REINFORCE_SURGE_MAX
            || !job.rows.some(row => row.enemyId === hint.enemyId && row.streamWeight > 0)))) return false;
      const previous = job.streamHint;
      if (previous && (hint.revision <= job.streamRevision || hint.nextStreamIndex < previous.nextStreamIndex
          || hint.coverageTick < job.streamCoverageTick)) return false;
      job.streamRevision = hint.revision;
      job.streamCoverageTick = hint.coverageTick;
      if (previous && hint.nextStreamIndex === previous.nextStreamIndex
          && hint.enemyId === previous.enemyId && hint.batchLimit === previous.batchLimit) return true;
      job.streamHint = { ...hint };
      kickStreamDrain(job);
      return true;
    },
    async prepareAdventure(rows) {
      if (disposed || state.run?.kind !== 'adventure') return false;
      if (!rows.length) return true;
      const job = work && ownerIsCurrent(work) ? work : startJob(
        rows.map(row => ({ ...row, scheduled: row.warmCount })),
        { role: 'adventure-flight-reserve', specPrefix: 'picture-adventure-stock', opening: true,
          burstLimits: new Map(), liveCopies: new Map() },
      );
      await job.promise;
      return !disposed && work === job && ownerIsCurrent(job) && job.openingStatus === 'ready';
    },
    openingStatus(wavePlan) {
      if (disposed || !work || work.wave !== wavePlan?.swarm?.wave || !ownerIsCurrent(work)) return 'failed';
      if (work.openingStatus === 'ready') {
        // Roster selection can claim the last physical entry before the gate is read.
        const missing = work.openingTerrain.find(row => !terrainReady(work, row));
        if (missing) queueOpeningTerrainRepair(work);
      }
      return work.openingStatus;
    },
    take(actor) {
      if (disposed || !work || !ownerIsCurrent(work)) return null;
      const key = actor.type === 'asteroid' ? foundryGeologyStockRecipe(actor.data?.placeId)?.key : undefined;
      const { burstLimits, liveCopies } = work;
      const copies = liveCopies.get(key) ?? 0;
      const root = takeFoundryFlightBoundary(actor, renderer, scene, state, {
        allowGeologyTemplate: copies < (burstLimits.get(key) ?? 0),
      });
      if (root && state.mode === 'loading' && work.openingTerrain.some(row => row.key === key)) {
        const life = `${actor.id}/${actor.occupantGeneration}`;
        if (!work.terrainClaimedLives.has(life)) {
          work.terrainClaimedLives.add(life);
          work.terrainClaims.set(key, (work.terrainClaims.get(key) ?? 0) + 1);
        }
      }
      if (root?.userData.flightStockTemplateCopy) {
        liveCopies.set(key, copies + 1);
        registerOwnerRelease(root, () => {
          const remaining = liveCopies.get(key) - 1;
          if (remaining > 0) liveCopies.set(key, remaining);
          else liveCopies.delete(key);
        });
      }
      return root;
    },
    park(boundary) {
      if (disposed || !work || !ownerIsCurrent(work)) return false;
      return parkFoundryFlightBoundary(boundary, renderer, scene, state, state.render.worldSubmittedFrames);
    },
    dispose,
  };
}
