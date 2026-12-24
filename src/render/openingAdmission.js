// Finite identity-bound opening GPU admission.
//
// Continue / New Game / sector entry must compile and upload only the exact critical roots captured
// at the handoff watermark. Later traffic or combat roots use the ordinary per-root gate and cannot
// grow the blocking set. Timeouts and "wait for whatever is pending" are not a substitute.

import { playerFlightPackageBlocker } from './flightReadySet.js';
import { beginBootWork } from '../core/bootWork.js';
import { currentResidencyContextGeneration } from './gpuResidency.js';
import { isLiveFirstFlightEffect } from './residencyManager.js';
import { getLoadSession } from '../core/loadSession.js';
import { captureFittedLife } from './appearanceAdmissionReceipt.js';
import { createOpeningResourceRoster } from './openingSubmissionPlan.js';

const resourcesBySession = new WeakMap();

export function releaseOpeningResourceRoster(session) {
  const roster = resourcesBySession.get(session);
  if (!roster) return;
  roster.unsubscribe?.();
  roster.release();
  resourcesBySession.delete(session);
}

// Both doors share this owner. A retained renderer can outlive the world,
// the GPU context and even the target it originally prepared.
export function openingResourceRosterFor(owner, state, scene, resolveEntity) {
  const session = getLoadSession(state);
  const prior = resourcesBySession.get(session);
  if (prior?.current() && prior.scene === scene && prior.owner === owner) return prior;
  if (prior) {
    prior.invalidate();
    releaseOpeningResourceRoster(session);
  }
  const generation = state.render?.admissionRunGeneration;
  const device = currentResidencyContextGeneration();
  const target = owner._renderGraph?.sceneTarget;
  const texture = target?.texture;
  const samples = target?.samples;
  const format = texture?.format;
  const type = texture?.type;
  const colorSpace = texture?.colorSpace;
  // A resize or fullscreen toggle reallocates the scene target at the same
  // format. Programs and buffers stay valid, so only a changed format retires
  // the roster; a replaced object of the same shape must not fail a launch.
  const sameTargetConfig = (live) => !live === !target && live?.samples === samples
    && live?.texture?.format === format && live?.texture?.type === type
    && live?.texture?.colorSpace === colorSpace;
  const run = state.run;
  const world = state.world;
  const enter = world?.enterSerial;
  const context = state.contextRestoreSeq;
  const roster = createOpeningResourceRoster({
    scene, isEffect: isLiveFirstFlightEffect,
    current: () => getLoadSession(state) === session && !session.aborted
      && state.render?.admissionRunGeneration === generation && state.world === world && state.run === run
      && world?.enterSerial === enter && state.contextRestoreSeq === context
      && currentResidencyContextGeneration() === device && sameTargetConfig(owner._renderGraph?.sceneTarget),
    captureLife(root) {
      const id = root.userData?.presentationEntityId;
      if (id == null) return null;
      const life = captureFittedLife(state, root, resolveEntity);
      const mounted = owner._meshes?.get(id) === root;
      return { current: () => (!mounted || owner._meshes.get(id) === root) && life.current() };
    },
  });
  resourcesBySession.set(session, Object.assign(roster, { scene, owner }));
  roster.unsubscribe = session.onAbort?.(() => releaseOpeningResourceRoster(session));
  return roster;
}

export function normalizeAdmissionIdentity(value) {
  if (value == null) return '';
  return String(value);
}

/** Stable identity for a compile/upload subject on the opening cohort. */
export function openingSubjectIdentity(subject) {
  if (subject == null) return '';
  if (typeof subject === 'string' || typeof subject === 'number') return normalizeAdmissionIdentity(subject);
  const userData = subject.userData || {};
  const entityId = userData.entityId ?? userData.sfEntityId ?? userData.id;
  if (entityId != null && entityId !== '') return `entity:${entityId}`;
  if (subject.uuid) return `uuid:${subject.uuid}`;
  if (subject.id != null && subject.id !== '') return `id:${subject.id}`;
  if (subject.name) return `name:${subject.name}`;
  return '';
}

export function shouldAdmitOpeningSubject(cohort, subject) {
  if (!cohort) return true;
  if (cohort.frozen !== true) return true;
  const id = openingSubjectIdentity(subject);
  if (!id) return false;
  return cohort.admits(id);
}

export function createOpeningAdmissionCohort(options = {}) {
  const identities = new Set();
  let frozen = options.frozen === true;
  // A frozen cohort's identity set is immutable, so its sorted snapshot is built
  // once and handed back by reference instead of re-sorting on every read.
  let frozenSnapshot = null;
  const createdAtMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : 0;

  function capture(list) {
    if (frozen) return snapshot();
    for (const item of list || []) {
      const id = normalizeAdmissionIdentity(item);
      if (id) identities.add(id);
    }
    frozen = true;
    return snapshot();
  }

  function snapshot() {
    if (frozen && frozenSnapshot) return frozenSnapshot;
    const result = Object.freeze({
      frozen,
      size: identities.size,
      identities: Object.freeze([...identities].sort()),
      createdAtMs,
    });
    if (frozen) frozenSnapshot = result;
    return result;
  }

  return {
    capture,
    admits(identity) {
      const id = normalizeAdmissionIdentity(identity);
      if (!id) return false;
      if (!frozen) return true;
      return identities.has(id);
    },
    extendBlocked(identity) {
      // Late roots must never enlarge a frozen opening watermark.
      if (frozen) return false;
      const id = normalizeAdmissionIdentity(identity);
      if (!id) return false;
      identities.add(id);
      return true;
    },
    get frozen() { return frozen; },
    get size() { return identities.size; },
    snapshot,
  };
}

export function openingSliceWithinBudget(durationMs, limits = {}) {
  const duration = Number(durationMs);
  const target = Number.isFinite(Number(limits.targetMs)) ? Number(limits.targetMs) : 8;
  const hard = Number.isFinite(Number(limits.hardMs)) ? Number(limits.hardMs) : 12;
  if (!Number.isFinite(duration) || duration < 0) {
    return { ok: false, targetMet: false, hardMet: false, durationMs: 0 };
  }
  return {
    ok: duration <= hard,
    targetMet: duration <= target,
    hardMet: duration <= hard,
    durationMs: duration,
    targetMs: target,
    hardMs: hard,
  };
}

// A finite lookahead hides independent model I/O behind the preceding actor.
// Keep the strict GPU pass and boundary publication single-file, in roster order.
// The ordinary decoder and residency queues still own the resource limits.
export async function prepareOpeningActors(actors, {
  width, scene, meshes, requiresExactLife, resolve, active, request, retryable,
  yieldToBrowser, admit, publish, renderer, opening,
}) {
  const window = Math.max(1, width | 0);
  const device = currentResidencyContextGeneration();
  const pending = new Array(actors.length);
  // Capture pooled identity synchronously, before any earlier actor can suspend the lane.
  const lives = actors.map(entity => ({ entity, generation: entity.occupantGeneration, exact: requiresExactLife(entity) }));
  const progress = renderer && actors.length ? beginBootWork(renderer, 'actors', actors.length * 2) : null;
  const actorPrograms = new Set();
  let completed = 0;
  let ticket;
  let cancelled = false;
  const ownsDevice = () => !cancelled && active() && currentResidencyContextGeneration() === device;
  function assertActive() {
    if (!ownsDevice()) throw new Error('opening first-flight actor admission superseded');
  }

  async function prepare({ entity, exact, generation }) {
    assertActive();
    const { id } = entity;
    const current = () => {
      const live = resolve(id, exact);
      return entity.alive !== false && entity.occupantGeneration === generation && live != null && live.alive !== false
        && (exact && generation != null ? live.occupantGeneration === generation : live === entity);
    };
    if (!current()) return null;
    const root = meshes.get(id);
    // The required-mesh pass has already waited for this exact boundary.
    // Its resident hull participates in the picture like any other drawable.
    if (opening?.loadingAdmission?.usesResidentShip?.(root)) return null;
    const isActive = () => ownsDevice() && current() && meshes.get(id) === root
      && (!exact || (root?.parent === scene && root.userData.presentationEntityId === id
        && root.userData.presentationOccupantGeneration === generation));
    const options = { admissionVisible: true, isResidencyOwnerActive: isActive };
    // The required-mesh pass can already have mounted this exact traffic life.
    // Its subsequent strict GPU admission still owns residency, touch and publication.
    if (exact && isActive() && (root.userData.authoredAssetState === 'authored'
        || root.userData.authoredAssetState === 'authored-with-cleanup-error')) {
      return { id, entity, exact, current, root, isActive };
    }
    let result = await request(root, options);
    if (exact && isActive() && retryable(root.userData.authoredAssetState)) {
      await yieldToBrowser();
      assertActive();
      if (isActive()) result = await request(root, options);
    }
    return { id, entity, exact, current, root, result, isActive };
  }

  try {
    let started = 0;
    // Each free decoder immediately takes the next ship. A slow first hull
    // may delay showing the others, but cannot leave decoder slots idle.
    function startNext() {
      if (started >= actors.length || cancelled) return;
      const index = started++;
      pending[index] = prepare(lives[index]).then(row => {
        if (ownsDevice()) progress?.update(++completed);
        if (window > 1) startNext();
        return { row };
      }, error => ({ error }));
    }
    while (started < Math.min(actors.length, window)) startNext();
    for (let index = 0; index < actors.length; index++) {
      assertActive();
      // Name the actor blocking ordered publication, even while later decodes finish.
      const actor = actors[index];
      const head = { id: actor.id, type: actor.type, leg: 'model' };
      if (opening) opening.currentActor = ticket = head;
      // On memory-limited devices finish the previous upload before decoding.
      if (window === 1 && index > 0) startNext();
      const slot = await pending[index];
      pending[index] = null;
      if ('error' in slot) throw slot.error;
      assertActive();
      if (!slot.row || !slot.row.current()) {
        // The life retired. Its slot has been resolved without publishing a replacement.
        progress?.update(++completed);
        continue;
      }
      const { id, entity, exact, root, result, isActive } = slot.row;
      if (!isActive() || !['authored', 'authored-prepared', 'authored-with-cleanup-error']
        .includes(root?.userData?.authoredAssetState)) {
        const reason = root?.userData?.authoredFailureReason;
        throw new Error(`opening first-flight authored actor ${id} (${entity.type}) is unavailable`
          + ` [${root?.userData?.authoredAssetState || 'no-root'}, ${result?.status || 'no-verdict'}]`
          + (reason ? ' ' + String(reason).slice(0, 320) : ''));
      }
      const playerPackage = root.userData.playerFlightPackage;
      const checkFit = () => {
        if (!playerPackage && !root.userData.playerFlightPackage) return;
        const failedKey = playerFlightPackageBlocker(resolve(id, exact), root);
        if (failedKey || root.userData.playerFlightPackage !== playerPackage) {
          throw new Error(`opening actor ${id} lost ${failedKey || 'player-package-generation'}`);
        }
      };
      checkFit();
      head.leg = 'pipeline';
      await admit(root, { openingRequired: true, strict: true, urgent: true, isActive, actorPrograms,
        onPreparationLeg(leg) { head.leg = leg; } });
      assertActive();
      checkFit();
      head.leg = 'publish';
      if (!isActive() || (exact && root.userData.authoredAssetState === 'authored-prepared'
        && publish(root) !== true)) {
        throw new Error(`opening actor ${id} lost its authored boundary before publication`);
      }
      progress?.update(++completed);
    }
  } catch (error) {
    cancelled = true;
    if (ticket && error instanceof Error && Object.getOwnPropertyDescriptor(error, 'message')?.writable) {
      error.message += ` [opening ${ticket.type} ${ticket.id}, ${ticket.leg}]`;
    }
    throw error;
  } finally {
    if (opening && opening.currentActor === ticket) opening.currentActor = null;
  }
}

// Loading owns a finite cast. Streaming can reorder or compact its queue during
// any browser yield, so a prefix of that queue cannot represent the cast.
export async function stageOpeningMeshes(owner, entities, ids, enqueue, assertActive, yieldToBrowser) {
  let sliceAt = performance.now();
  const drive = async steps => {
    try {
      for (;;) {
        assertActive();
        if (steps.next().done) break;
        if (performance.now() - sliceAt >= 4) {
          await yieldToBrowser();
          sliceAt = performance.now();
        }
      }
    } finally { steps.return?.(); }
  };
  const openingQueue = [];
  function* enqueueOpeningMeshes() {
    // A quick Again can retire before every staged ship has a combat packet. Those
    // roots never entered the actor retirement ledger. A mounted id alone would
    // cause both enqueue and the build drain to skip its new occupant.
    const { state } = owner;
    if (state?.mode === 'loading' && state.run?.kind === 'survival') {
      for (const ship of entities) {
        if (state.render.combatActors?.active) break; // packet ownership has taken over
        if (ship.type !== 'ship' || ship.alive === false || state.entities.get(ship.id) !== ship) continue;
        const root = owner._meshes.get(ship.id);
        if (!root) continue;
        if (root.parent === owner.scene && root.userData.presentationOccupantGeneration === ship.occupantGeneration) {
          if (ship.mesh === root && ship.view?.root === root) continue;
          if (owner._bindPresentationMesh(ship, root)) continue;
        }
        owner._detachDestroyedEntityMesh(ship.id, root);
        yield;
      }
    }
    yield* enqueue(entities, owner._meshes, new Set(), openingQueue);
  }
  await drive(enqueueOpeningMeshes());
  assertActive();
  const queue = owner._meshBuildQueue;
  const head = owner._meshBuildQueueHead;
  let write = head;
  for (let i = head; i < queue.length; i++) {
    const id = queue[i];
    if (ids.has(id)) owner._meshBuildQueuedIds.delete(id);
    else queue[write++] = id;
  }
  queue.length = write;
  if (!openingQueue.length) return;
  await drive(owner._drainMeshBuildQueueSteps(Infinity, { openingQueue, skipSweptDiscovery: true }));
  assertActive();
}
