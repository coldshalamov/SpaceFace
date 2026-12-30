import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSaveFileHost } from '../../scripts/lib/saveFileHost.cjs';
import { createRunTransitionGuard } from '../../src/core/runTransitionGuard.js';
import { createTimeEffects } from '../../src/core/timeEffects.js';
import { bootMark } from '../../src/core/bootTimeline.js';
import { resetCombatInputMode } from '../../src/core/newGameBoot.js';
import { laneCommandSink, laneSetMode } from '../../src/core/simLaneCommands.js';
import { GameStartReadinessError, describeGameStartFailure } from '../../src/core/newGameStartTransition.js';
import { afterPresent } from '../../src/core/pacedSlice.js';
import { holdOpeningPresentationUntilPaint } from '../../src/render/pipelineReadiness.js';
import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { slotCardFromEnvelopeData } from '../../src/save/saveSystem.js';
import { createSaveFileStore } from '../../src/save/store/saveFileStore.js';
import { getLoadSession } from '../../src/core/loadSession.js';

// Same source-execution seam as worker-continue-finalizer/continue-gpu-handover.
// The save owner, main's routing/finalizer/mode functions, native physics and all
// Node-safe production systems are real. Storage is a disposable SFS campaign folder behind
// the real file host; paint and graphics verdicts are test ports. Nothing here is installed
// in production or proves a GPU frame.
const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
function section(first, next) {
  const a = main.indexOf(first), b = main.indexOf(next, a);
  assert.ok(a >= 0 && b > a, `current main owner contains ${first}`);
  return main.slice(a, b);
}
// The slice ends before main's own `const _loadingClearColor`, which the fixture injects as a port.
const finalizerBody = section('async function finalizeLoadedGame(', '\nconst _loadingClearColor = ');
const modeSource = section('function enterLoadingMode(', '\nasync function waitForAuthoredPartLibrary');
const flightMarkSource = section('let flightFrameMarkPending = false;', '\nfunction noteFlightFrameMarks(');
// 635c7809a1 ([FND:LIFE-35]) made finalizeLoadedGame await nextRunFrame, defined far above
// the extracted slice in main.js; include the real function and port only the frame source.
const nextRunFrameSource = section('function nextRunFrame(', '\nasync function startNewGame(');
const routingSource = section('    helpers.deferLoadedGameRestore =', '    helpers.finalizeLoadedGame =');
// The campaign the title's Continue card names. Saves address `<campaign>:<slot>`; the
// localStorage `sf.save.<slot>` keys this fixture used to seed are no longer read by anything.
const CAMPAIGN_ID = 'production-continue';
export const nextHostTurn = () => new Promise(resolve => setImmediate(resolve));
export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

export async function productionContinueFixture({
  picture = async () => true,
  inputEnvelope = null,
  ruckusWarm = () => Promise.resolve(),
} = {}) {
  // Page-profile preferences still read a Storage-shaped port; Adventure saves never do.
  const priorStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(String(k)) ?? null,
    setItem: (k, v) => { values.set(String(k), String(v)); },
    removeItem: k => { values.delete(String(k)); },
  };
  const saveRoot = mkdtempSync(join(tmpdir(), 'spaceface-continue-'));
  const helpers = { saveFileStore: createSaveFileStore(createSaveFileHost(saveRoot).request) };
  const guard = createRunTransitionGuard();
  let runtime;
  const errors = [], events = [], loadCalls = [];
  // Isolate real boot marks from the host's global timeline. The source-executed
  // frame-arm function remains real; no headless fixture claims a painted GPU frame.
  const bootHost = { performance };
  const testConsole = { ...console, error: (...args) => errors.push(args) };
  const deps = {
    resetCombatInputMode, createTimeEffects, laneCommandSink, laneSetMode, getLoadSession,
    bootMark: (name, detail) => bootMark(name, detail, bootHost),
    GameStartReadinessError, describeGameStartFailure, holdOpeningPresentationUntilPaint,
    // Production imports captured by the extracted finalizer. Locale preparation and accessibility
    // are outside this fixture's contract, so provide deterministic ports instead of omitting the bindings.
    ensureLocaleReady: async () => true, startupLocale: 'en-US', applyAccessibility() {},
    // Presentation ports, deliberately outside the Node manifest.
    releaseUiStage() {}, _loadingClearColor: {}, afterPresent,
    nowMs: () => performance.now(),
    startLoadingGatePulse: () => () => {}, INITIAL_AUTHORED_VISUAL_TIMEOUT_MS: 20000,
    waitForAuthoredPartLibrary: async () => true,
    authoredCriticalVisualReadiness: () => ({ openingPending: [] }),
    waitForInitialAuthoredVisualsWithRetry: async () => true,
    // The real wait completes the load requirement enterFlightMode checks via
    // preparedForRun (fe5cf962d5 [FND:LOAD-17]); the picture port only gates the
    // wait, so prepare the requirement under the live admission key on resolve.
    waitForRequiredOpeningPicture: async (state, isActive) => {
      const ready = await picture(state, isActive);
      const generation = state.render?.admissionRunGeneration;
      if (ready === false || !Number.isSafeInteger(generation)) return ready;
      const key = { generation, arrival: state.world?.currentSectorId, contextEpoch: state.contextRestoreSeq };
      const session = getLoadSession(state.render);
      if (session.aborted || session.disposed) return ready;
      let requirement = session.currentRequirement?.();
      if (!requirement?.matchesKey?.(key)) {
        requirement = session.beginRequirement({ ...key, units: [{ id: 'picture' }], frozen: true });
      }
      for (const unit of requirement.pendingUnitIds?.() || []) {
        const id = typeof unit === 'string' ? unit.replace(/:(pending|failed)$/, '') : unit.id;
        requirement.completeUnit(id, key);
      }
      requirement.markAttached(key);
      requirement.noteGpuReceipt(key);
      return ready;
    }, SF_DEBUG: false, console: testConsole,
    dedupError: (_site, ...args) => testConsole.error(...args),
    // Keep main's authored deadline; its losing timer must not retain Node.
    setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return timer; },
    requestAnimationFrame: (fn) => setImmediate(fn),
    cancelAnimationFrame: (ticket) => clearImmediate(ticket),
  };
  const finalize = new Function(...Object.keys(deps),
    `${flightMarkSource}\n${modeSource}\n${nextRunFrameSource}\n${finalizerBody}\nreturn finalizeLoadedGame;`)(...Object.values(deps));
  const close = () => {
    guard.begin('headless-fixture-close');
    runtime?.state.render?.cancelOpeningPresentationHold?.();
    runtime?.dispose();
    if (priorStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = priorStorage;
    rmSync(saveRoot, { recursive: true, force: true });
  };
  try {
    runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 424214, helpers });
    const { state, bus } = runtime;
    const registry = { get: name => runtime.getSystem(name) };
    new Function('helpers', 'bus', 'state', 'runTransitionGuard', 'afterPresent', 'warmRuckusModel', 'console', 'dedupError', routingSource)(
      helpers, bus, state, guard, afterPresent, ruckusWarm, testConsole, deps.dedupError,
    );
    let finalizerPromise = null, finalizerCalls = 0;
    helpers.finalizeLoadedGame = payload => {
      finalizerCalls++;
      assert.equal(state.mode, 'loading');
      // A cold Continue starts physics here. Adoption is required before flight,
      // while a warm restore can bind the native records before this callback.
      finalizerPromise = finalize(state, bus, registry, guard, payload).then(result => {
        if (state.mode === 'flight') {
          assert.equal(registry.get('physics')._nativeRestorePending, false,
            'a successful Continue must finish native adoption before returning control');
        }
        return result;
      });
      return finalizerPromise;
    };
    for (const name of ['save:loaded', 'save:error', 'game:startFailed', 'ui:closeAll', 'game:loadingProgress']) {
      bus.on(name, payload => events.push({ name, tick: state.tick, mode: state.mode,
        payload: Object.fromEntries(['slot', 'reason', 'error', 'code', 'stage', 'region', 'id', 'visualGatePending']
          .filter(k => payload?.[k] !== undefined).map(k => [k, payload[k]])) }));
    }
    // Separate production-authored test setup. It does not modify or continue an
    // accepted runtime checkpoint, and makes no earning/refill/navigation claim.
    const saves = registry.get('save');
    // The save owner resolves its store lazily from its own helpers bag.
    if (saves.helpers) saves.helpers.saveFileStore = helpers.saveFileStore;
    let envelope = inputEnvelope;
    if (!envelope) {
      state.mode = 'flight';
      const player = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
        isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, fittings: [],
      }));
      state.playerId = player.id;
      const world = registry.get('world');
      world.enterSector('sector_tethys_junction');
      world.relocatePlayerInSector({ x: 15700, z: 6500 }, { reason: 'test:production-continue' });
      assert.equal(await registry.get('physics').prepareBackend(state), true);
      runtime.step(); // one setup tick, not an accepted checkpoint or route segment
      envelope = saves.serialize('production-continue');
      assert.equal(envelope.data.chronicler.schemaVersion, 1);
      assert.ok(envelope.data.sites.anvilOrchard);
    }
    const loadStarted = deferred();
    let loadPromise;
    const originalLoad = saves.load;
    saves.load = function (...args) {
      loadCalls.push(args);
      loadPromise = Promise.resolve(originalLoad.apply(this, args));
      loadStarted.resolve();
      return loadPromise;
    };
    return {
      runtime, state, bus, registry, saves, envelope, events, errors, loadCalls, close,
      bootMarks: () => bootHost.__SF_BOOT_TIMELINE__?.marks.map(mark => mark.name) ?? [],
      finalizerCalls: () => finalizerCalls,
      finalization: () => finalizerPromise,
      async load(data = envelope) {
        // The real campaign writer files the envelope (fresh checksum, SFS header and card),
        // exactly as a Quick Save would, so a deliberately edited body reaches the restore
        // owner instead of being refused for a stale checksum.
        const { data: body, checksum: _checksum, ...rest } = data;
        const descriptor = { ...rest, slot: 'quick' };
        const write = await saves._campaignRequest({ op: 'write', campaignId: CAMPAIGN_ID, slot: 'quick',
          descriptor, data: body, card: slotCardFromEnvelopeData('quick', { ...descriptor, data: body }), options: {} });
        assert.equal(write?.ok, true, `fixture campaign write: ${write?.reason}`);
        // The title's Continue card emits this same public event with its qualified slot.
        // The real main defer hook makes save.load choose its paced Continue path.
        bus.emit('game:load', { slot: `${CAMPAIGN_ID}:quick`, savedAt: descriptor.savedAt, continued: true });
        await loadStarted.promise;
        return loadPromise;
      },
    };
  } catch (error) { close(); throw error; }
}
