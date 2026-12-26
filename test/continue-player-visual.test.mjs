// Continue loads under an opaque cover: no frame runs, yet the restore picture already gives ships to
// their combat packet actors. The pilot's hull must still end up on the presented pilot, or the loading
// gate reads it as "missing" and the launch is thrown away.
//
// A real New Game writes a real save; fresh pages Continue it through the staged worker lane. The mesh
// drain, the bind, the packet-actor ledger and the readiness verdict are the renderer's own; only the
// hull builder is a stand-in. Each frame is the loop's covered path: pose read, then the load service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import * as THREE from 'three';

import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { getLoadSession } from '../src/core/loadSession.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { laneRpc, laneSetMode } from '../src/core/simLaneCommands.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { playerFlightFitKey } from '../src/runtime/adventurePlayerPictureRecipe.js';
import { SimWorkerHost, resolveWorkerIntent } from '../src/runtime/simWorkerChannel.js';
import { playerFlightPackageBlocker } from '../src/render/flightReadySet.js';
import { stageOpeningMeshes } from '../src/render/openingAdmission.js';
import { authoredCriticalVisualReadiness, isInitialAuthoredCompositionEntity } from '../src/render/partsLibrary.js';
import { createOpeningLoadingAdmission } from '../src/render/pipelineReadiness.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { enqueueMissingMeshBuildsSteps, openingAuthoredRoot, render } from '../src/render/renderer.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { representativeActorForId, syncRepresentativeCombatActors } from '../src/render/representativeCombatActors.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

const wait =(ms) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (done, label, ms = 60_000) => {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await wait(10);
  }
};

class BrowserWorker extends Worker {
  constructor() {
    const entry = new URL('./fixtures/whole-sim-browser-worker-thread.mjs', import.meta.url);
    super(`void globalThis.MessageEvent; import(${JSON.stringify(entry.href)})`, { eval: true });
    this.on('message', data => this.onmessage?.({ data }));
    this.on('error', error => this.onerror?.({ error }));
  }
}

function openPage(host, { deferInit = false, helpers = {} } = {}) {
  const page = new SimWorkerHost(host);
  page.start({ WorkerImpl: BrowserWorker });
  const bus = createBus();
  const state = createGameState(4242);
  state.timeScale = 0;
  const lane = createSimLaneRuntime({ host: page, state, registry: {}, bus, deferInit,
    flags: { lane: 'worker', warnings: [], sab: true }, helpers: Object.assign(helpers, { scenarioContract }) });
  return { page, bus, state, lane, async close() { page.dispose(); await wait(200); } };
}

async function writeSave(host) {
  const session = openPage(host);
  const pump = setInterval(() => session.lane.runner.prepareWithoutAdvance(), 10);
  try {
    const completed = [];
    session.bus.on('save:completed', row => completed.push(row));
    assert.equal((await laneRpc('newGameBoot', { opts: { seed: 4242 }, newGamePlus: null })).ok, true);
    laneSetMode(session.state, session.bus, 'flight');
    await wait(400);
    session.bus.emit('game:save', { slot: 'quick', label: 'Continue me' });
    await until(() => completed.length, 'the save file receipt');
  } finally {
    clearInterval(pump);
    await session.close();
  }
}

/** The renderer's own object with nothing on the GPU: real drain, bind, actor ledger and resolver. */
function coveredRenderer(state, builds) {
  const owner = Object.create(render);
  Object.assign(owner, {
    state, scene: new THREE.Scene(), _meshes: new Map(), _meshBuildQueue: [], _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(), _meshesVersion: 0, _presentationWorld: createPresentationWorld(),
    _presentationHandleScratch: {}, _entityFrame: createRenderEntityFrame(), _despawnDisposeQueue: [],
    _frameMembrane: { origin: { x: 0, y: 0, z: 0 }, toLocal(pos, out) { out.x = pos.x; out.z = pos.z; return out; } },
    vf: {
      build(entity) {
        const root = new THREE.Group();
        root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()));
        root.userData.authoredAssetState = 'authored';
        if (entity.isPlayer === true) {
          // The assembler stamps the pilot's hull with the fit it was built for; the gate re-reads it.
          root.userData.loadoutFingerprint = 'stand-in';
          root.userData.playerFlightPackage = { fingerprint: 'stand-in', sockets: [],
            metadata: { fitKey: playerFlightFitKey(entity), required: [] } };
        }
        builds.push({ id: entity.id, entity, root });
        return root;
      },
    },
    submitOpeningPicture() { throw new Error('a frame was presented under the loading cover'); },
    // Shadow-map bookkeeping is GPU work; it has no say in which body owns the hull.
    _syncShadowCasterPolicyChecked() {}, _noteShadowMeshAdded() {},
  });
  state.render.resolveAuthoredReadinessRoot = entity => openingAuthoredRoot(owner, entity);
  return owner;
}

/**
 * Continue the save in a fresh page. `order` is which arrives first under the cover: the restore
 * picture that gives the pilot to a packet actor, or the built hull. Both happen in the game.
 */
async function continueUnderCover(host, order) {
  const helpers = {};
  const session = openPage(host, { deferInit: true, helpers });
  const { bus, state, lane, page } = session;
  const guard = createRunTransitionGuard();
  helpers.resolveLoadIntent = request => resolveWorkerIntent(state, request, 'flight', () => 7, true);
  // main.js at the press: a fresh admission generation, and the candidate bound as this run's worker.
  helpers.reserveWorkerContinueTransition = (identity, request) => {
    const token = guard.begin('load');
    state.render.admissionRunGeneration = token.generation;
    state.render.continueRestoreLoadingGeneration = token.generation;
    if (!page.current?.acceptsNative(identity) || !page.bindRun(guard, token, {
      kind: 'continue', source: request?.slot || 'latest', state, bus, readWorld: () => null,
    })) throw new Error('Continue worker retired');
    return token.generation;
  };
  state.render = { ...(state.render || {}), admissionRunGeneration: 0, renderer: null };
  const builds = [];
  const owner = coveredRenderer(state, builds);
  let frames = null;
  try {
    let committed = false;
    const entries = [];
    bus.on('sector:enter', ({ sectorId, sector, enterEpoch }) => {
      entries.push({ mode: state.mode, sectorId, enterEpoch, serial: state.world?.enterSerial,
        current: state.world?.currentSectorId, installed: !!sector && sector === state.world?.sectors?.[sectorId],
        pilot: state.entities.has(state.playerId), committed });
    });
    bus.on('save:restoreCommitted', () => { committed = true; });
    frames = setInterval(() => {
      if (lane.runner.isClosed()) return;
      lane.runner.prepareWithoutAdvance({ deferPoseProjection: true });
      // presentationRunner's covered path: no world frame, only the load session's service.
      getLoadSession(state).serviceFrame(state, owner);
    }, 16);
    getLoadSession(state).veil.opaque = true;
    bus.emit('game:load', { slot: 'latest' });
    await until(() => committed, 'the restore to commit');
    assert.deepEqual(entries, [{ mode: 'loading', sectorId: state.world.currentSectorId,
      enterEpoch: state.world.enterSerial, serial: state.world.enterSerial, current: state.world.currentSectorId,
      installed: true, pilot: true, committed: false }], 'the page opens the installed sector before finalizing');
    // main.js's enterLoadingMode: the restored world waits behind the cover.
    laneSetMode(state, bus, 'loading', undefined, state.render.admissionRunGeneration);
    await until(() => state.mode === 'loading', 'the loading mode to mirror back');
    const pilot = state.entities.get(state.playerId);
    assert.ok(pilot, 'the save put the pilot back');

    // Hold the picture back while the opening census is taken (and, for hull-first, while it builds):
    // in the game it can land at any time after the restore commits.
    const view = state.render.combatActors;
    assert.ok(view, 'the staged lane publishes its packet actors to the page');
    state.render.combatActors = undefined;
    syncRepresentativeCombatActors(state, owner);
    const cohort = createOpeningLoadingAdmission({ entities: state.entityList, isActive: () => true,
      isRequired: entity => isInitialAuthoredCompositionEntity(entity, state) });
    getLoadSession(state).opening.loadingAdmission = cohort;
    const build = () => {
      const cast = cohort.entities();
      return stageOpeningMeshes(owner, cast, new Set(cast.map(entity => entity.id)),
        enqueueMissingMeshBuildsSteps, () => {}, async () => {});
    };
    const pictureArrives = async () => {
      state.render.combatActors = view;
      await until(() => representativeActorForId(state, state.playerId), 'the packet to own the pilot');
    };
    if (order === 'hull-first') {
      await build();
      await pictureArrives();
    } else {
      await pictureArrives();
      await build();
    }
    await wait(100); // covered frames

    const built = builds.filter(row => row.id === state.playerId);
    assert.equal(built.length, 1, 'the pilot hull is requested, once');
    const { root, entity } = built[0];
    assert.equal(entity === pilot, order === 'hull-first', `${order}: the drain built for the expected owner`);
    const actor = representativeActorForId(state, state.playerId);
    // Identity checks stay assert.ok: a failed assert.equal would print the whole scene graph.
    assert.ok(openingAuthoredRoot(owner, pilot) === root, `${order}: the loading gate finds the built hull`);
    const readiness = authoredCriticalVisualReadiness(state);
    assert.equal(readiness.playerStatus, 'authored', `${order}: the pilot is not "missing"`);
    // One hull has to fit both readers: the gate asks the restored pilot, the GPU admission asks the packet
    // actor. A mismatch on either side waits on a refit that nothing does.
    assert.deepEqual(readiness.flightReadyBlockers.map(row => row.metadata?.failedKey || row.role), [],
      `${order}: nothing holds the launch`);
    assert.equal(playerFlightPackageBlocker(actor, root), null, `${order}: the hull fits the presented pilot`);
    // The GPU admission that follows accepts a ship only when the presented owner carries its root.
    assert.ok(actor.mesh === root && actor.view?.root === root, `${order}: the packet actor carries the hull`);
    assert.ok(root.parent === owner.scene, `${order}: the hull is in the scene`);
    // The rope hardware mounts from the pilot entity, not the actor.
    assert.ok(pilot.view?.root === root, `${order}: the pilot entity holds its hull, as after a New Game`);
  } finally {
    if (frames) clearInterval(frames);
    await session.close();
  }
}

test('Continue puts the loaded pilot hull on the presented pilot while the cover is still up', { timeout: 240_000 }, async t => {
  const { request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  // The page builds its staged Continue candidate from the global Worker, as in the browser.
  const original = globalThis.Worker;
  globalThis.Worker = BrowserWorker;
  t.after(() => { if (original === undefined) delete globalThis.Worker; else globalThis.Worker = original; });

  await writeSave(host);
  await continueUnderCover(host, 'packet-first');
  await continueUnderCover(host, 'hull-first');
});
