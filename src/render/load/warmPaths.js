// Methods installed on the live renderer. The opening cook and its callbacks stay with their owners.
import { waitForBootInput } from '../../core/bootScheduler.js';
import { normalizeLivingHull } from '../../core/livingHull.js';
import { ASTEROIDS } from '../../data/mining.js';
import { SWARM_DROP_DEFS } from '../../data/swarmDrops.js';
import { foundryLevelOf, foundryStagesOfRound } from '../../data/foundryStages.js';
import { rockSubstanceForSlot, ROCK_PLACE_SUBSTANCES, ROCK_SIZE_CLASSES } from '../../data/rockSubstances.js';
import * as THREE from 'three';
import { survivalRunHoldsArena } from '../runtime/residencyAdmissionQueries.js';
import {
  asteroidVisualExemplarSpecs,
  combatSpawnableExemplarSpecs,
  hulkExemplarSpecsForShips,
  optimizeStaticBatchesForRoot,
  wreckVisualExemplarSpecs,
} from '../visualFactory.js';
import {
  disposePreparedAuthoredBoundary,
  swarmRosterShipExemplarSpecs,
  describeFoundryFlightStock,
  clearFoundryFlightBoundaries,
  buildPlacePropRootSteps,
  disposeDetachedObject,
  disposeDetachedObjectSteps,
  spawnableShipArchetypePrewarmUrls,
  resolvePlaceFileForEntity,
  PQ_193_05_WRECK_PACKAGED_FILES,
  PQ_193_05_DRONE_PACKAGED_FILE,
  PQ_193_05_GATE_PACKAGED_FILE,
  OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID,
  PART_LIBRARY_CONTRACT,
  queuePacedDetachedTeardown,
} from '../partsLibrary.js';
import { scriptedOnboardingRosterRows } from '../scriptedOnboardingRoster.js';
import { loadAuthoredPart, authoredPartCacheKey } from '../assetLoader.js';
import { planFoundryGeologyReserve } from '../../runtime/foundryVisualReservePlan.js';
import { FOUNDRY_ARENA_ID, survivalArenaById } from '../../data/survivalArenas.js';
import { collectWaveHullDecodeKeys, makeWaveHullDecodeStub, noteWaveHullRunwayKeys } from '../../world/presentationSources.js';
import { createLateCombatPipelineWarmupGroup } from '../precompile.js';
import { warmHullHitFlash } from '../hullHitFlash.js';
import { WEAPONS } from '../../data/weapons.js';
import { SWARM_REINFORCE_SURGE_MAX, SWARM_RULESET } from '../../data/swarmMode.js';
import { planOrdinarySwarmRound } from '../../runtime/survivalRoundPlan.js';
import { lawArenaBossDressing } from '../../systems/waveMaterialization.js';
import { swarmOpeningFamilies } from '../contentManifest.js';
import { doorSwarmRoundForecast } from '../../data/swarmDoorRound.js';
import { countShadowReceivers } from '../shadowReceiverTally.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { createSlicedYield, observePipelineAdmission } from '../pipelineReadiness.js';
import { HULL_RESERVE_BUDGET_MS } from '../instanceLayer/bodyArchetypes.js';
import { getLoadSession } from '../../core/loadSession.js';
import { wallNowMs } from '../../core/wallNow.js';
import { isSwarmRun } from '../../core/runState.js';
import {
  afterPresent, notePacedFrameSpend, pacedFrameSpend, PACED_FRAME_BUDGET_MS, yieldForLoadWork as yieldToBrowser,
} from '../../core/pacedSlice.js';
import { rehydrateDetachedGeometries, retainPackageGeometryCpu } from '../packageCpuDetach.js';
import { UNMEASURED_SHADOW_NOTE_NODE_MAX, stormWarn, laneWarn } from '../rendererShared.js';
import {
  crucibleLivePlayerShipHasMeshBoundary,
  cruciblePlayerShipExemplarSpec,
  foundryCourse,
  openingWarmShipSpecsForState,
  requestAuthoredUpgrade,
  sharedWarmRequest,
  warmShipPreloadRequest,
  swarmWarmOutcomeClaims,
  warmHullFilesForSpecs,
  warmSaveEnvelopeEntityDecode,
} from './warmShared.js';

// A warm root's residency owners (the root hook plus each nested authored boundary) die
// with the root, not with the paced subtree-disposal drain. Release every hook as soon as
// the root is detached so queued geometry teardown cannot pin packages for whole sectors.
function releaseWarmTreeResidency(root, reason) {
  const release = (node) => {
    const hook = node?.userData?.releaseAuthoredAssetResidency;
    if (typeof hook !== 'function') return;
    try { hook.call(node, reason); } catch (_) { /* teardown is best-effort */ }
  };
  if (typeof root?.traverse === 'function') root.traverse(release);
  else release(root);
}

/**
 * Lane C Choice B — on run:wavePlanned, decode the wave's real hull keys before
 * materialize. Soft-GPU still skips pipeline precompile; this only warms the
 * authored GLB library via preloadAuthoredAssetsForEntity (same helper kickDecode
 * uses). Works in loading (wave 1 plans during the shell) and in flight.
 */
function kickWaveHullDecodeAssets(owner, hullKeys) {
  const state = owner && owner.state;
  const renderer = owner && owner.renderer;
  if (!state || !renderer || !renderer.domElement) return 0;
  if (state.mode !== 'flight' && state.mode !== 'loading') return 0;
  const list = Array.isArray(hullKeys) ? hullKeys : [];
  const sectorId = (state.world && state.world.currentSectorId) || null;
  // Only newly requested hulls count against the burst allowance.
  let started = 0;
  for (let i = 0; i < list.length && started < 12; i++) {
    const key = list[i];
    if (!key || typeof key.key !== 'string') continue;
    const stub = makeWaveHullDecodeStub(key);
    if (!stub) continue;
    if (warmShipPreloadRequest(owner, stub, {
      residencyRole: 'wave-hull-decode-runway', sectorId,
    })) started += 1;
  }
  return started;
}

// Park-only route: no cook compile pass consumes late warm attaches, so only a short settle.
const UNCLAIMED_WARM_SETTLE_DEADLINE_MS = 1500;

function swarmRosterWarmWave(run) {
  if (!Number.isInteger(run?.wave)) return null;
  // The opening equipment screen holds the counter one below the launch
  // wave. A checkpoint carries its actual entry wave in telemetry.
  const checkpoint = run.telemetry?.startWave;
  return Math.max(1, run.wave, Number.isInteger(checkpoint) ? checkpoint : 1);
}

/**
 * The equipment signature of a player-ship exemplar spec: hull + fitted equipment + appearance.
 * A door-staged warm is only valid for a launch whose signature still matches — changing the
 * starter hull or its fit after the title staged the warm must not quietly adopt the old
 * exemplar (its compose would warm the wrong programs); the launch re-begins instead.
 * Canonicalization (applied identically at mint and at check): trailing empty fitting slots
 * are trimmed (a bare owned record's `[]` and a live entity's padded `[null × 7]` are the same
 * empty fit, not an equipment change), and the living hull is normalized to its canonical
 * record (absent vs default are the same hull, not a change). A genuinely different fitted
 * entry — including the legacy weapon backfill the live spawn adds to an empty slot — still
 * differs and reads stale (the safe direction: discard, decodes reuse, redo behind the veil).
 */
export function warmPlayerSpecKey(spec) {
  if (!spec) return null;
  try {
    const fittings = Array.isArray(spec.data?.fittings) ? [...spec.data.fittings] : [];
    while (fittings.length > 0 && fittings[fittings.length - 1] == null) fittings.pop();
    return JSON.stringify({
      defId: spec.data?.defId || null,
      fittings,
      appearance: spec.data?.appearance || null,
      livingHull: normalizeLivingHull(spec.data?.livingHull || null, 0),
    });
  } catch (_) {
    return String(spec.data?.defId || '');
  }
}

/**
 * True when a STAMPED warm's player exemplar no longer matches the currently selected
 * ship+equipment. Shared by the adoption/reuse branches (survival staged, both Adventure
 * opening claims, and the two menu-stage guards) so no branch can adopt stale player work
 * from a stamped warm: a present stamp whose current spec resolves to a different key — or
 * to no spec at all — is stale.
 *
 * Scope is stamped warms only. A warm with NO stamp (minted before stamping existed, or
 * minted with no player spec — a fresh title's empty ownedShips, a meshed-live player) is
 * never stale by this check and keeps its previous adoption behavior. That is benign: the
 * opening/survival casts always carry the fixed starter stubs, the cook-time boundary
 * composes the picked ship itself, and survival self-heals a missed player hull via topUp.
 */
function warmPlayerSpecStale(warm, state) {
  if (!warm || warm.playerSpecKey == null) return false;
  return warmPlayerSpecKey(cruciblePlayerShipExemplarSpec(state)) !== warm.playerSpecKey;
}

// The ordinary opening warm cohort asset tags: spawn-family exemplars and opening-warm ship
// specimens. The species warm root has its own lifecycle and is matched separately.
export function isOrdinaryOpeningWarmCohortTag(tag) {
  return typeof tag === 'string'
    && (tag.startsWith('opening-spawn-warm:') || tag.startsWith('opening-warm:'));
}

/** The loading cook's bounded warm roots (see render._parkBoundedWarmRoots). */
function isBoundedWarmRoot(root) {
  const tag = root && root.userData && root.userData.rosterPrewarm;
  return tag === 'bounded-cook' || tag === 'opening-species-warm' || tag === 'deferred-warm'
    // Per-exemplar warm boundaries (the launch cohort mounts one per hull/hulk spec as a direct
    // scene child). They exist only to link programs and upload buffers; PERF-HOT-03 measured
    // nine invisible kestrel admission kits — 351 meshes, ~353k triangles, all off camera —
    // still resident from t≈60 s through the Armory because no park sweep recognised their tag.
    || (root.userData.rosterPrewarmExemplar === true);
}

function addHull(into, run, enemyId, count, role) {
  if (!enemyId || !(count > 0)) return;
  const dressing = lawArenaBossDressing(run.arenaId, enemyId, role);
  const key = dressing ? enemyId + ':' + dressing.kind : enemyId;
  let fit = into.get(key);
  if (!fit) into.set(key, fit = { enemyId, dressing, count: 0 });
  fit.count += count;
}

/** What one round's plan needs ready to draw. `late` is a staged Foundry round's spare ships. */
export function roundHulls(run, round) {
  const fits = new Map();
  let seats = round.swarm?.concurrent || 0;
  for (const row of round.schedule?.length ? round.schedule : round.packages || []) {
    const count = row.count ?? 1;
    addHull(fits, run, row.enemyId, count, row.role);
    seats -= count;
  }
  for (const row of round.swarm?.late || []) addHull(fits, run, row.enemyId, row.count);
  const stream = round.swarm?.roster || [];
  const surge = Math.min(round.swarm?.concurrent || 0, SWARM_REINFORCE_SURGE_MAX);
  const weight = stream.reduce((sum, row) => sum + (row.weight || 1), 0);
  for (const row of stream) {
    addHull(fits, run, row.enemyId, Math.max(1, surge, Math.ceil(seats * (row.weight || 1) / weight)), row.role);
  }
  return fits;
}

// Schedule rows already expand the package list. Count it once, then divide
// the remaining concurrent seats between reinforcement families. A law boss
// can have a different authored hull from its ordinary enemy id. Seats are
// reused between rounds, so the window reserves the peak per ship type (the
// largest single-round demand), never the sum across rounds. A reinforcement
// batch lands as one ship type, so each streamed type holds a full surge.
export function hullWindow(run, wave, plan) {
  const fits = new Map();
  function peak(into) {
    for (const [key, fit] of into) {
      const held = fits.get(key);
      if (!held) fits.set(key, fit);
      else held.count = Math.max(held.count, fit.count);
    }
  }
  for (const round of [plan || planOrdinarySwarmRound(run, wave), planOrdinarySwarmRound(run, wave + 1)]) {
    if (round && round.ok !== false) peak(roundHulls(run, round));
  }
  // The freight string can deliver two riders outside the schedule. A staged Foundry round has no such string.
  const level = foundryLevelOf(run);
  if (foundryCourse(run) && [wave, wave + 1].some((round) => !foundryStagesOfRound(level, round).length)) addHull(fits, run, 'wasp_swarmer', 2);
  return fits;
}

// The bounded cook and the rolling roster own these actual graphs. Keep the
// lookup on the graph so discarding a speculative warm discards its fits too.
const hullWitnesses = new WeakMap();
const PLAYER_HULL_WITNESS = Symbol('playerHullWitness');

// A roster family still decoding when its window closes is left to live
// growth; it never holds loading or a wave. The cook passes what is left of
// its own settle cap; the recook and in-flight waves get this much.
const HULL_WITNESS_WAIT_MS = 8000;

// Wait for work in short slices: true once it settles, false at the deadline
// or as soon as the owner goes stale (Back, a superseded cook, a new wave).
function settleWithin(work, end, isActive) {
  return new Promise(resolve => {
    let timer = null;
    let done = false;
    const finish = (settled) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(settled);
    };
    Promise.resolve(work).then(() => finish(true), () => finish(true));
    // Even a spent window gives already-settled work one task to land.
    const watch = () => {
      const left = end - wallNowMs();
      if (left <= 0 || !isActive()) finish(false);
      else timer = setTimeout(watch, Math.min(250, left));
    };
    timer = setTimeout(watch, Math.min(250, Math.max(0, end - wallNowMs())));
  });
}

export const warmPaths = {
  _noteHullWitness(owner, root, spec, ready) {
    if (spec.type !== 'ship') return;
    if (!spec.isPlayer && !spec.data?.lootTableId) return;
    let fits = hullWitnesses.get(owner);
    if (!fits) hullWitnesses.set(owner, fits = new Map());
    // Only a settled chain has its whole fitted graph to read.
    const witness = { root, ready, settled: !ready };
    if (ready) Promise.resolve(ready).finally(() => { witness.settled = true; }).catch(() => null);
    if (spec.isPlayer) {
      fits.set(PLAYER_HULL_WITNESS, witness);
      return;
    }
    const id = spec.data.lootTableId;
    // A dressing from the enemy definition is already part of its default
    // recipe. Only a law override needs a second witness for the same id.
    const kind = spec.data.bossDressing?.law && spec.data.bossDressing.kind;
    fits.set(kind ? id + ':' + kind : id, witness);
  },

  _releaseHullRoster() {
    this._hullWindow?.pending?.release();
    this._hullWindow = null;
    this._hullRoster?.release();
    this._hullRoster = null;
    this._plannedHulls = null;
    this._adventureSector?.hulls?.release();
  },

  async _prepareHullRoster(isActive, yieldToMain = yieldToBrowser, {
    waitMs = HULL_WITNESS_WAIT_MS, reserveMs = HULL_RESERVE_BUDGET_MS,
  } = {}) {
    const { state, _crowdDraw: crowd } = this;
    const run = state?.run;
    if (!crowd?.prepareHulls || run?.ruleset !== SWARM_RULESET || !isActive()) return;
    this._hullWindow?.pending?.release();
    const window = this._hullWindow = {};
    const { world, contextRestoreSeq } = state;
    const serial = world?.enterSerial;
    const current = () => this._hullWindow === window && this._crowdDraw === crowd
      && this.state === state && state.run === run && state.world === world && world?.enterSerial === serial
      && state.contextRestoreSeq === contextRestoreSeq && !this._contextLost && isActive();
    const waitEnd = wallNowMs() + Math.max(0, waitMs);
    const announced = this._plannedHulls;
    const wave = announced?.wave ?? swarmRosterWarmWave(run) ?? 1;
    const fits = hullWindow(run, wave, announced?.plan);
    const witnesses = new Map();
    const collect = () => {
      for (const owner of this._rosterPrewarmRoots || []) {
        for (const [key, witness] of hullWitnesses.get(owner) || []) witnesses.set(key, witness);
      }
    };
    collect();
    // Again can skip the broad cook. A newly selected arena can also request
    // a dressed champion that the ordinary enemy template cannot stand in for.
    const missing = [];
    for (const [key, fit] of fits) {
      if (witnesses.has(key)) continue;
      const [spec] = swarmRosterShipExemplarSpecs('runway:ship:', { enemyIds: new Set([fit.enemyId]) });
      if (!spec) continue;
      spec.id = 'runway:ship:' + key;
      if (fit.dressing) spec.data.bossDressing = fit.dressing;
      missing.push(spec);
    }
    if (missing.length && this._rosterPrewarmIds) {
      this._admitSurvivalRosterPrewarm({ specs: missing }, { scope: 'wave' });
      await settleWithin(this._rosterPrewarmCohortDrain, waitEnd, current);
      if (!current()) return;
      collect();
    }
    const pending = [];
    for (const key of fits.keys()) {
      const witness = witnesses.get(key);
      if (witness && !witness.settled) pending.push(witness.ready);
    }
    const hasLivePlayer = state.playerId != null && !!this._meshes?.get(state.playerId);
    const playerWitness = !hasLivePlayer ? witnesses.get(PLAYER_HULL_WITNESS) : null;
    if (playerWitness && !playerWitness.settled) pending.push(playerWitness.ready);
    if (pending.length) await settleWithin(Promise.allSettled(pending), waitEnd, current);
    // Untinted stand-ins would not match the stored-light fittings in play.
    const foundry = this._foundrySet;
    if (foundry?.ready && !(await settleWithin(foundry.ready, waitEnd, current))) return;
    if (!current()) return;
    const entries = [];
    if (playerWitness?.settled && !(state.playerId != null && this._meshes?.get(state.playerId))) {
      entries.push({
        root: playerWitness.root,
        count: 1,
        player: true,
        allowCast: this._shadowDepthEnabled?.() === true,
      });
    }
    for (const [key, { count }] of fits) {
      const witness = witnesses.get(key);
      if (witness?.settled) entries.push({ root: witness.root, count });
    }
    const ticket = window.pending = crowd.prepareHulls(entries, {
      isActive: current, world: state.world, run, foundry,
      yieldToMain: createSlicedYield(yieldToMain, { sliceMs: 4 }), budgetMs: reserveMs,
    });
    const reserved = await ticket.ready;
    if (!reserved || !current()) {
      ticket.release();
      if (window.pending === ticket) window.pending = null;
      if (ticket.error) stormWarn('swarm-hull-reserve-failed', '[render] swarm hull reservation failed', ticket.error);
      // A pin blocks live growth. A window that ran out of time also hands
      // the previous round's families back instead of capping them there.
      if (current()) {
        this._hullRoster?.release();
        this._hullRoster = null;
      }
      return;
    }
    this._hullRoster?.release();
    this._hullRoster = ticket;
    window.pending = null;
  },

  // A cartridge has one grouped shell and a different shared lens for each
  // drop. Reserve the real carriers through the same queue as live repeats,
  // outside the launch hold. The detached root owns only its private pulse.
  async _warmCombatDropCarriers(yieldAfterPresent = afterPresent) {
    const { state, vf, _crowdDraw: crowd } = this;
    if (state?.run?.ruleset !== SWARM_RULESET || !crowd || !vf) return;
    const { run, world, contextRestoreSeq } = state;
    const serial = world?.enterSerial;
    const generation = state.render?.admissionRunGeneration;
    // One carrier staging per run/crowd/device scope: concurrent reveal calls share the
    // in-flight staging, and a completed staging is not rebuilt on a recook or Play Again
    // reveal in the same run. A staging cut short by a generation change reports incomplete,
    // evicts, and the next reveal retries. The mid-loop guards below still abort stale work.
    await sharedWarmRequest(this, '_warmCarrierLedger', 'combat-drop-carriers', async () => {
      try {
        for (const { id } of SWARM_DROP_DEFS) {
          if (await yieldAfterPresent({ signal: state.render?.loadSession?.signal }) === null) return false;
          if (this.state !== state || this._crowdDraw !== crowd || this.vf !== vf
              || this._contextLost || state.contextRestoreSeq !== contextRestoreSeq
              || state.mode !== 'flight' || state.run !== run || state.world !== world
              || world?.enterSerial !== serial || state.render?.admissionRunGeneration !== generation) return false;
          const root = vf.build({
            id: 'warm:swarm-drop:' + id, type: 'pickup', radius: 2.6, alive: true,
            data: { kind: 'swarm_drop', swarmDrop: true, dropId: id },
          });
          if (!root) continue;
          try { crowd.warm(root); }
          finally { disposeDetachedObject(root, state); }
        }
        return true;
      } catch (error) {
        stormWarn('swarm-drop-warm-failed', '[render] Swarm drop carrier warm failed', error);
        return false;
      }
    }, {
      scopeExtra: { crowd, vf, run, generation },
    });
  },

  _kickWaveHullDecodeRunway(payload) {
    const plan = payload && payload.plan;
    const keys = collectWaveHullDecodeKeys(plan);
    noteWaveHullRunwayKeys(this.state, keys);
    return kickWaveHullDecodeAssets(this, keys);
  },

  // The save system's envelope prepare names the saved sector: the sector loader decodes its
  // whole closed stack (hulls, stations, gates, fields, traffic) during the menu dwell, the same
  // load a jump charge starts. Only the saved player's hull is warmed by hand: it is the one body
  // the first frame must show and it is not in any sector's stack.
  _prefetchSaveEnvelopeVisuals(payload) {
    const data = payload && payload.data;
    if (!data || !this.renderer) return;
    const entities = data.entities;
    const savedSectorId = data.world && data.world.currentSectorId != null
      ? String(data.world.currentSectorId) : null;
    const bank = this._sectorArchetypeBank;
    // L06 destination-switch release (B-lite): the bank lease self-retargets in
    // loadSector and arrival re-derives the cast live, so the before-code defect
    // was retention of the previous destination's pin. Release that lease on a
    // switch (also when loadSector is skipped: dest == live sector). Ledger
    // entries are ~0.5KB descriptors only ({scope,sectorId,assetKeys,settled,
    // promise->boolean}, warmShared.js:114); the loader owns decoded records
    // (assetLoader.js admitAuthoredAssetTask runtime.assets:266-308), so deleting
    // descriptors frees no bytes — no sweep. Retention is bounded by distinct
    // content keys posted in one title dwell (this seam posts preload+hulk per
    // preview): re-posts overwrite/join in place by key (sector check
    // warmShared.js:75 -> fresh ledger.set:114-115 on mismatch; settled joins
    // re-peek loader residency:91-95), and sector enter clears all three
    // ledgers wholesale (renderer.js clearDecodeRunwayDedupe:5992-5998).
    // Null-destination previews are retained until that enter-clear. No generation read.
    const previousDest = this._savedSectorPreviewDest || null;
    if (previousDest && savedSectorId !== previousDest) {
      if (bank && typeof bank.releaseSector === 'function') {
        try { bank.releaseSector(previousDest, { owner: 'continue' }); }
        catch (_) { /* lease release is best-effort; loadSector retargets below */ }
      }
    }
    if (bank && savedSectorId) if (savedSectorId !== String(this.state?.world?.currentSectorId || '')) bank.loadSector(savedSectorId, { owner: 'continue', state: this.state });
    // Serialized records carry the live `isPlayer` flag the warm skips, so strip it for the
    // file-level decode (the spawned entity still takes the authored-hero path, onto a warm cache).
    if (entities && entities.player && typeof entities.player === 'object') {
      warmSaveEnvelopeEntityDecode(this, Object.assign({}, entities.player, { isPlayer: false }), savedSectorId);
    }
    this._savedSectorPreviewDest = savedSectorId;
  },

  // New-game menu dwell warms only the fixed launch cast. Sector recipe stubs have no live poses,
  // so this optional speculation cannot apply the opening-composition selector faithfully; the
  // materialized launch and FlightReadySet own actual opening membership. Save/Continue and sector
  // arrival keep their separate full-enumeration warmers, while distant places stream on demand.
  _prefetchEmbarkVisuals(payload) {
    const { state, renderer } = this;
    if (!payload || !renderer) return;
    const sectorId = typeof payload.sectorId === 'string' && payload.sectorId
      ? payload.sectorId
      : null;
    if (!sectorId) return;
    const seed = Number.isFinite(payload.seed) ? payload.seed : null;
    const arenaOnly = payload.swarmArenaOnly === true;
    // A title forecast can still own a Swarm lease when New Game emits its first
    // selection. Only explicit arena selections can retarget its menu work.
    if (!arenaOnly) {
      this._menuSwarmSpec = null;
      if (this._menuSwarmSceneWarm) this._discardMenuSwarmSceneWarm();
    } else if (state?.mode === 'menu') {
      this._menuSwarmSpec = { sectorId, seed };
      if (this._titleSwarmLoad) this._armMenuSwarmSceneWarm(this._menuSwarmSpec);
    }
    const stage = arenaOnly && state?.mode === 'menu' && state.ui?.screenStack?.at(-1) === 'crucible'
      ? state.ui.stageRequest : null;
    // Sector alone is ambiguous: Lagrange and the Foundry both live in Helios Prime.
    const selectedArena = typeof payload.arenaId === 'string' ? payload.arenaId : null;
    // Every emitter path (seed keystrokes, starter re-picks, onShow, sandbox card hover)
    // re-posts the full enumeration + ~60–100 warm requests; a same-signature arm inside the
    // re-pin window is pure repeat work. 2 s preserves spaced re-arms whose real purpose is
    // re-pinning evicted warms while collapsing gesture-burst duplicates.
    const sig = `${sectorId}|${seed == null ? '' : seed}|${typeof payload.shipDefId === 'string' ? payload.shipDefId : ''}|${arenaOnly}|${selectedArena ?? ''}`;
    const now = wallNowMs();
    const latch = this._embarkSpecLatch || (this._embarkSpecLatch = { sig: null, at: -Infinity });
    const generation = this._rendererGeneration;
    const admission = state?.render?.admissionRunGeneration;
    const context = state?.contextRestoreSeq;
    // The arena retarget lands ahead of suppression: a live geology attempt reads
    // latch.arenaId in its active check, so this event must publish it even when the
    // recipe-stub call below is collapsed as a gesture-burst duplicate.
    latch.arenaId = selectedArena;
    // The latch suppresses only the recipe-stub call, and only for the full signature
    // on the same renderer/device/load scope. A replacement stage, restored context,
    // new renderer generation or new admission run must re-prepare immediately, so it
    // falls through to the per-stage geology ownership check below instead of
    // returning here; that check (not this latch) dedupes work for one stage.
    const suppressed = latch.sig === sig && latch.renderer === renderer
      && latch.generation === generation && latch.context === context && latch.admission === admission
      && now - latch.at < 2000;
    if (!suppressed) {
      latch.sig = sig;
      latch.at = now;
      latch.renderer = renderer;
      latch.generation = generation;
      latch.context = context;
      latch.admission = admission;
      // The opening scene's cast is compile-constant: wasp/mule hulls via the ship lane, the
      // carrier hulk + evidence spindle through their packaged-prop resolution (a wreck-typed
      // stub would take the hash-picked residue table instead of the authored slice files).
      const shipStubs = arenaOnly ? [] : [
        { type: 'ship', factionId: 'faction_reavers', data: { defId: 'ship_wasp' } },
        { type: 'ship', factionId: 'faction_free', data: { defId: 'ship_mule' } },
      ];
      const placeStubs = arenaOnly ? [] : [
        { type: 'payload', alive: true, data: { packagedPropFile: 'pods/pod_47a_evidence_spindle.glb', packagedPropSlot: 'pod' } },
        { type: 'payload', alive: true, data: { packagedPropFile: 'places/place_dead_hulk.glb', packagedPropSlot: 'place' } },
      ];
      // The picked starter hull is the one body the first frame must show.
      if (typeof payload.shipDefId === 'string' && payload.shipDefId) {
        shipStubs.push({ type: 'ship', data: { defId: payload.shipDefId } });
      }
      // Keep the scripted onboarding cohort (raid raider + claims patrol); its faction resolution
      // matches makeEnemySpawnSpec. Ordinary sector membership is admitted after materialization.
      const roster = arenaOnly ? [] : scriptedOnboardingRosterRows();
      this._warmSectorRecipeStubs(placeStubs, shipStubs, roster, sectorId);
    }

    if (!stage || selectedArena !== FOUNDRY_ARENA_ID || sectorId !== survivalArenaById(FOUNDRY_ARENA_ID)?.sectorId) return;
    const attempts = this._embarkGeologyWarmAttempts ??= new WeakMap();
    const previous = attempts.get(stage);
    if (previous && previous.renderer === renderer && previous.generation === generation
        && previous.admission === admission && previous.context === context) return;
    const attempt = { renderer, generation, admission, context };
    attempts.set(stage, attempt);
    const active = () => this.state === state && this.renderer === renderer
      && this._rendererGeneration === generation && this._rendererResourcesDisposed !== true
      && this._contextLost !== true && state.contextRestoreSeq === context
      && state.render?.admissionRunGeneration === admission && state.mode === 'menu'
      && state.ui?.stageRequest === stage && state.ui.screenStack?.at(-1) === 'crucible'
      && latch.arenaId === FOUNDRY_ARENA_ID && attempts.get(stage) === attempt;
    const releaseRoot = PART_LIBRARY_CONTRACT.releaseRoot;
    const warmGeology = async () => {
      let complete = false;
      try {
        // The reserve always asks for these recipe families. Give the selected starter the
        // first turn, then let one optional decode at a time share the setup's visible frames.
        // A null record is a failed decode, not a warm: keep warming the remaining
        // independent files, but leave this attempt incomplete so the exact-attempt
        // guard below releases it and the next external speculation can reoffer it.
        // No timer or self-retry is queued here.
        let everyRecord = true;
        for (const { exemplar } of planFoundryGeologyReserve()) {
          if (await afterPresent({ isCurrent: active, signal: state.render?.loadSession?.signal }) === null) return;
          if (!active()) return;
          const record = await loadAuthoredPart(`${releaseRoot}places/${exemplar.data.placeId}.glb`, {
            renderer, slot: 'place', optional: true, decodeOnly: true,
            residencyRole: 'swarm-embark-geology-warm',
            isResidencyOwnerActive: active,
          });
          if (record == null) everyRecord = false;
        }
        complete = everyRecord && active();
      } finally {
        if (!complete && attempts.get(stage) === attempt) attempts.delete(stage);
      }
    };
    observePipelineAdmission(warmGeology());
  },

  // Admit upcoming hulls and their weapons through production composition.
  // Hidden roots retain linked variants until run:ended.
  _admitSurvivalRosterPrewarm(payload, options = {}) {
    const specs = payload && payload.specs;
    // The ordinary opening cook owns generic intro families. This event requests only
    // its two scripted hulls and weapons, not the survival catalog or another generic warm.
    const wave = options.scope === 'wave';
    const includeGenericWarm = !wave && options.scope !== 'onboarding';
    const state = this.state;
    if (!Array.isArray(specs) || !this.vf || !this.scene || !this.renderer) return;
    const compilePipelines = (subject) => (
      state && state.render && typeof state.render.compileObjectPipelines === 'function'
        ? state.render.compileObjectPipelines(subject, {
          explicit: true,
          // Survival's hidden exemplars are load-time precompile work, not optional ambient
          // warm-up: without the opening hold their final lighting/environment variants can
          // still link after the veil even though the exemplar was mounted during loading.
          openingRequired: state.mode === 'loading' && options.scope !== 'onboarding',
        })
        : Promise.resolve({ skipped: true })
    );
    // The ruleset also spawns wrecks: every kill lands one, and the packaged body is picked by
    // hashId(id) across the whole variant table. The renderer owns that family (there is no
    // enemyId), so the wreck exemplars are minted here through the same production build.
    // New Game's onboarding scope still needs the packaged wreck family: the opening's aftermath
    // wreck (wreck_PackagedBody) is the first owner of the shared forge-v1 double-sided program and
    // otherwise links it after lift (~220-490 ms). Its exemplars build here behind the veil, the
    // same way the survival scope does; the generic combat/asteroid catalog stays out.
    const exemplarSpecs = includeGenericWarm ? specs.concat(
      wreckVisualExemplarSpecs(),
      combatSpawnableExemplarSpecs(),
      // Asteroid field records promote into entities on approach; one real build per canonical
      // type warms the leaf + detail material family the promotion can ever draw.
      asteroidVisualExemplarSpecs(),
    ) : specs.concat(wave ? hulkExemplarSpecsForShips(specs, 'runway:hulk:')
      : wreckVisualExemplarSpecs('onboarding-roster-prewarm:wreck:'));
    // A re-emit with nothing new must queue zero census-hold work — the same
    // dedupe the per-spec ledger gives inside the drain, applied at mint time:
    // every exemplar/weapon already ledgered and the leaf + catalog legs already
    // attempted means there is genuinely nothing for a drain to do.
    let needsWork = includeGenericWarm
      && (!this._rosterPrewarmLeafWarmed || !this._rosterPrewarmCatalogAttempted);
    if (!needsWork) {
      for (const spec of exemplarSpecs) {
        if (!spec || spec.id == null || spec.type === 'fx' || spec.type === 'projectile') continue;
        if (!this._rosterPrewarmIds.has(spec.id)
            && !(this._meshes && this._meshes.has(spec.id))) { needsWork = true; break; }
      }
    }
    if (!needsWork) {
      for (const spec of specs) {
        const weapons = spec && spec.data && spec.data.weapons;
        if (!Array.isArray(weapons)) continue;
        for (const w of weapons) {
          const weaponId = w && (w.defId || w.id);
          if (typeof weaponId === 'string' && weaponId.length > 0
              && !(this._rosterPrewarmWeaponIds && this._rosterPrewarmWeaponIds.has(weaponId))) {
            needsWork = true;
            break;
          }
        }
        if (needsWork) break;
      }
    }
    if (!needsWork) return;
    // The cohort used to mount inside one emit task — ~40-60 whole-boundary
    // vf.build+scene.add runs plus a synchronous countShadowReceivers per mount
    // froze the loading shell's rAF. It now drives as a paced drain that yields
    // between ~8ms slices, with the drain itself in _rosterPrewarmPending so the
    // cook's shell hold still covers the full cohort.
    if (this._rosterPrewarmCohortDrain) {
      // A drain is in flight: fold the emit's payload into the pending spec
      // map instead of queuing a second serial drain. Coverage dedupes at
      // push, the consume-time merge dedupes the 3-family exemplar concat
      // across emits, and the drive re-drains ONCE per burst — a same-payload
      // re-emit costs a few map writes, never another full-universe walk.
      const specQueue = this._rosterPrewarmSpecQueue
        || (this._rosterPrewarmSpecQueue = new Map());
      // null cannot be a spec id. Retain the full-scope tail independently: a caller
      // can need its catalog even when every hull is covered, or its spec list is empty.
      if (includeGenericWarm) specQueue.set(null, { compilePipelines, exemplarSpecs, includeGenericWarm: true });
      // Onboarding's wreck tail must survive a fold even when every payload hull is covered.
      else if (!wave) specQueue.set('onboarding-roster-prewarm:wreck-tail', { compilePipelines, exemplarSpecs, includeGenericWarm: false });
      for (const spec of specs) {
        if (!spec || spec.id == null || spec.type === 'fx' || spec.type === 'projectile') continue;
        if (specQueue.has(spec.id)) continue;
        if (this._rosterPrewarmIds.has(spec.id)
            || (this._meshes && this._meshes.has(spec.id))) {
          // A covered hull is a no-row unless it still owns a never-warmed
          // weapon id — the consume's weapon pass scans mergedSpecs for those.
          const weapons = spec.data && spec.data.weapons;
          const newWeapon = Array.isArray(weapons) && weapons.some((w) => {
            const weaponId = w && (w.defId || w.id);
            return typeof weaponId === 'string' && weaponId.length > 0
              && !(this._rosterPrewarmWeaponIds && this._rosterPrewarmWeaponIds.has(weaponId));
          });
          if (!newWeapon) continue;
        }
        specQueue.set(spec.id, { spec, compilePipelines, exemplarSpecs, includeGenericWarm });
      }
      return;
    }
    // The drive chain covers this mint plus every tail-folded re-emit under one
    // pending entry — the census hold sees queued specs too. runSeq pins the
    // run epoch: a mid-drive release bumps it and both the loop and the drain's
    // per-spec walk bail instead of re-mounting exemplars into the next run's
    // ledgers.
    const runSeq = this._rosterPrewarmRunSeq | 0;
    const drive = (async () => {
      for (let emit = { specs, compilePipelines, exemplarSpecs, includeGenericWarm }; emit;) {
        const list = emit.exemplarSpecs || emit.specs;
        try {
          await this._drainRosterPrewarmCohort(list, emit.specs, emit.compilePipelines, runSeq, emit.includeGenericWarm);
        } catch (error) {
          stormWarn('survival-roster-prewarm-drain-failed', '[render] survival roster prewarm drain failed', error);
        }
        if ((this._rosterPrewarmRunSeq | 0) !== runSeq) break;
        // Consume the coalesced spec map as ONE merged emit: payload specs
        // dedupe by id at push and the exemplar concats union by spec id
        // here (coverage re-verify), so a burst re-drains a single pass
        // instead of a serial pass per queued emit.
        const specQueue = this._rosterPrewarmSpecQueue;
        if (!specQueue || specQueue.size === 0) break;
        const mergedSpecs = [];
        const mergedExemplars = [];
        const seenExemplarIds = new Set();
        let mergedCompile = compilePipelines;
        let mergedGenericWarm = false;
        for (const [id, row] of specQueue) {
          specQueue.delete(id);
          if (!row) continue;
          if (row.spec) mergedSpecs.push(row.spec);
          mergedGenericWarm ||= row.includeGenericWarm === true;
          mergedCompile = row.compilePipelines || mergedCompile;
          for (const exemplar of row.exemplarSpecs || []) {
            const key = exemplar && exemplar.id;
            if (key == null || seenExemplarIds.has(key)) continue;
            seenExemplarIds.add(key);
            if (this._rosterPrewarmIds.has(key)
                || (this._meshes && this._meshes.has(key))) continue;
            mergedExemplars.push(exemplar);
          }
        }
        if (mergedSpecs.length === 0 && mergedExemplars.length === 0
            && !(mergedGenericWarm && (!this._rosterPrewarmLeafWarmed || !this._rosterPrewarmCatalogAttempted))) break;
        // Payload hulls warm ahead of the deduped family tail — a late
        // emit's front-row wave no longer waits behind the first emit's
        // exemplar concat. Coverage/order semantics otherwise unchanged.
        const mergedIds = new Set();
        for (const spec of mergedSpecs) if (spec && spec.id != null) mergedIds.add(spec.id);
        emit = {
          specs: mergedSpecs,
          compilePipelines: mergedCompile,
          includeGenericWarm: mergedGenericWarm,
          exemplarSpecs: mergedSpecs.concat(
            mergedExemplars.filter((e) => !(e && mergedIds.has(e.id))),
          ),
        };
      }
      // The stamp clear is synchronous with the last consume, so an emit
      // either lands in the map above or finds a null stamp and mints its
      // own drive — nothing strands on an exited chain. Identity-guard the
      // clear: a stale drive's settle must not wipe a newer drive's stamp
      // (the run-epoch machinery already retired its work — but an unguarded
      // null would let the next emit mint a concurrent third drive).
      if (this._rosterPrewarmCohortDrain === drive) this._rosterPrewarmCohortDrain = null;
    })();
    this._rosterPrewarmCohortDrain = drive;
    const drain = drive.catch((error) => {
      stormWarn('survival-roster-prewarm-drive-failed', '[render] survival roster prewarm drive failed', error);
    });
    if (this._rosterPrewarmPending) {
      this._rosterPrewarmPending.add(drain);
      observePipelineAdmission(drain.finally(() => {
        if (this._rosterPrewarmPending) this._rosterPrewarmPending.delete(drain);
      }));
    }
  },

  /**
   * PQ-210.00 — the bounded form of the roster warm, built on the live cook path with no bus
   * event and no contract sweep. The receipt (design/program/roadmap/receipts/
   * PQ-210.00-REPORT.md) measured the wired emitter as a launch regression because the part
   * catalog decoded ~140 files and promoted ~4000 pool roots; this instead warms the authored
   * surface the sector already paid to decode — the preload plan retains exactly the spawnable
   * archetype hulls plus the place/part files live entities resolve — plus the few packaged
   * bodies a round can mint without an entity plan (wreck variants by hashId, custody pod,
   * drone, gate, hulk/debris dressing). Procedural families (pickups, mines, projectiles, the
   * ship fallback a hostile draws while its package composes) come from real vf.build
   * exemplars.
   *
   * Two profiles share the machinery: 'crucible' (survival arena cook) adds the wave roster's
   * enemy hull exemplars and the player hull that only spawns at the flight transition;
   * 'opening' (ordinary New Game / Continue) covers the scripted-intro species manifest —
   * the rescue cast's drone/wreck/payload/beacon plus lane freighters — without the roster
   * ship compose jobs the 20 s shell could not settle before flight (jobs that drain late
   * would link inside measured frames, recreating the very defect this pass removes).
   *
   * Two phases because decodes settle late: begin() mounts exemplars and starts the explicit
   * decodes before the buffer census; finish() runs just before the cook snapshots compile
   * roots so records decoded DURING the cook (the upgrade queue still held pending jobs when
   * its idle wait timed out) are instantiated into the root in time for the compile batch and
   * the end-of-cook scene residency census. One package plan supplies direct and instanced
   * specimens and promotes missing pool chunks. The hidden Crucible root stays for the run and
   * releases through _releaseSurvivalRosterPrewarm; an ordinary opening root releases after the
   * first playable picture through _releaseOrdinaryOpeningWarm.
   */
  _beginCrucibleBoundedRosterWarm(options = {}) {
    const { renderer, scene, state } = this;
    if (!renderer || !scene || !this.vf) return null;
    const profile = options.profile === 'opening' ? 'opening' : 'crucible';
    const specPrefix = profile === 'opening' ? 'opening-warm:' : 'crucible-warm:';
    const warm = {
      root: new THREE.Group(),
      decodes: [],
      pendingAttachments: [],
      // Unit on the root -> the promise that brings its real body; the title's compile reader
      // waits for it, so it never links a stand-in.
      unitReady: new Map(),
      boundaryKicks: [],
      building: true,
      profile,
      // The opening root may reach first paint while finish() is still walking decoded records.
      // Keep the lifecycle state on the warm so the settle arm cannot tear down its scene root
      // before the census has installed the residency owner and completed its last async yield.
      censusActive: false,
      censusSettled: false,
      censusFinished: false,
      residencyHookInstalled: false,
      residencyReleased: false,
      packageInstances: [],
      warmPackageResidency: null,
      // Explicit warm decodes retain under this owner rather than the session runtime cache so
      // the root's teardown hook can release every speculative lease with the warm lifetime.
      decodeResidencyOwner: Object.freeze({ type: 'crucible-roster-warm-decode', profile }),
    };
    const root = warm.root;
    // Install the residency owner and teardown hook before any explicit decode starts so
    // begin failures, early discards and ordinary first-paint release all drain the same owner.
    if (typeof this._ensureCrucibleWarmResidencyTeardown === 'function') {
      this._ensureCrucibleWarmResidencyTeardown(warm);
    }
    root.name = profile === 'opening' ? 'SF_OpeningSpeciesWarm' : 'SF_CrucibleBoundedWarm';
    root.visible = false;
    root.userData.rosterPrewarm = profile === 'opening' ? 'opening-species-warm' : 'bounded-cook';
    // Still building: _parkBoundedWarmRoots must skip this root — parked boundaries
    // fail boundaryBelongsToScene, so a queued attach/upgrade job would drop silently.
    root.userData.warmBuilding = true;
    root.userData.warmCensusManaged = true;
    root.userData.warmCensusActive = false;
    root.userData.warmCensusSettled = false;
    root.userData.warmCensusFinished = false;
    root.userData.warmResidencyHookInstalled = false;
    // Mount immediately: queue-lane boundary requests refuse detached roots
    // (boundaryBelongsToScene), and the ship kicks below run through that check. The caller
    // re-adds the root after begin() returns — re-adding to the same parent is a no-op.
    if (root.parent !== scene) {
      scene.add(root);
      this._noteShadowMeshAdded?.(root);
    }
    const sectorId = (state && state.world && state.world.currentSectorId) || null;
    // The '-decode-runway' suffix rides both classifiers: WARM_PURPOSE_RESIDENCY_ROLE
    // ('runway') keeps the soft-lease/evict-last warm accounting, and the deadline regex
    // promotes every posted decode ahead of ambient warm inside the shared decode budget.
    const decodeRole = options.decodeDeadline === true
      ? 'crucible-roster-decode-runway'
      : 'crucible-roster-warm';
    const track = (promise, label = 'warm') => this._trackRosterPrewarm(promise, label);

    // Hoisted so the outer catch can reach it (it was block-scoped inside the try).
    let teardownWarm = null;
    try {
    // The procedural hulls a hostile draws while its authored package composes — Group:ship
    // linked inside the fight when a wave spawn presented before its boundary resolved. One
    // exemplar per swarm-roster enemy carries that enemy's (defId, silhouette, factionId) so
    // the built fallback is the same program family the live spawn draws — a generic kestrel
    // misses the drone_swarm/bruiser_armor/dreadnought families entirely. Opening profile
    // skips this block: the scripted intro spawns no roster ships, and sixteen whole-ship
    // compose jobs queued behind the live entities' upgrades could not settle inside the
    // 20 s shell — their late drain would link inside measured frames instead.
    // Swarm forecasts three rounds of actual ship and wreck compositions. The full
    // manifest stays decoded. Alternate schedules and restores keep their full set.
    const liveRuleset = survivalRunHoldsArena(state) ? state.run.ruleset : SWARM_RULESET;
    const swarmScoped = liveRuleset === SWARM_RULESET;
    warm.swarmScoped = swarmScoped;
    const waveBase = swarmScoped ? swarmRosterWarmWave(state?.run) ?? 1 : 1;
    // The scope rides the warm so an adopt site can tell a same-ruleset staged
    // warm minted for another wave (door-staged at wave 1, adopted by a wave-N
    // restore) apart from one minted for this launch.
    warm.waveBase = waveBase;
    warm.courseWindow = profile === 'crucible' && swarmScoped && waveBase === 1
      && (!survivalRunHoldsArena(state) || foundryCourse(state.run));
    const shipSpecs = profile === 'crucible' ? swarmRosterShipExemplarSpecs(`${specPrefix}ship:`, {
      enemyIds: warm.courseWindow ? swarmOpeningFamilies(waveBase, FOUNDRY_ARENA_ID) : null,
    }) : [];
    warm.shipSpecs = profile === 'opening' ? openingWarmShipSpecsForState(state) : shipSpecs;
    warm.broodBodies = [];
    if (profile === 'crucible' && swarmScoped) {
      // The ledger ref-counts coverage (id -> owner count): a second begin unions into
      // the same rows instead of replacing them, so a still-live earlier warm keeps its
      // claim and a failed begin unmarks only what it stamped on top.
      const covered = this._swarmWarmCoveredEnemyIds || (this._swarmWarmCoveredEnemyIds = new Map());
      // Mark post-resolution like the deferred lane: only ids that produced a
      // ship spec earn a row — an eligible id with no resolvable spec would
      // mint a permanent claim with no kick and no settle to release it.
      const markedIds = new Set();
      for (const spec of shipSpecs) {
        const enemyId = spec && spec.data && spec.data.lootTableId;
        if (enemyId != null) markedIds.add(enemyId);
      }
      for (const enemyId of markedIds) covered.set(enemyId, (covered.get(enemyId) || 0) + 1);
      // Keep the stamped list on the warm so a throwing begin can unmark exactly
      // the rows it counted.
      warm.coveredEnemyIds = markedIds;
      // The marks landed on THIS Map instance — late async settles decrement it,
      // not whatever map a later run mints.
      warm.coveredMap = covered;
    }
    const unmarkWarmCoverage = (enemyId) => {
      // Idempotent per warm: the coverage ledger ref-counts, and a ship kick's
      // failure plus its derived hulk kick's failure release the row only once.
      const coveredNow = warm.coveredMap;
      const failedCoverage = warm.failedCoverageMarks
        || (warm.failedCoverageMarks = new Set());
      if (enemyId == null || !coveredNow || failedCoverage.has(enemyId)) return;
      failedCoverage.add(enemyId);
      const count = coveredNow.get(enemyId) || 0;
      if (count > 1) coveredNow.set(enemyId, count - 1);
      else coveredNow.delete(enemyId);
    };
    // A kick that settles a retriable outcome never warmed the family — release
    // the coverage row so the next armory dwell retries the archetype instead
    // of its first live spawn paying the in-round compose + program link.
    const unmarkOnRetriableOutcome = (result, enemyId) => {
      const status = result && typeof result === 'object' ? result.status : result;
      if (!swarmWarmOutcomeClaims(status)) {
        unmarkWarmCoverage(enemyId);
      }
    };
    // The player hull joins the set: its live entity only spawns at the flight transition,
    // so without an exemplar its authored compose (the GLTFKit_ship_wasp cluster) runs inside
    // the round. The enemy roster never reaches the defId-resolved wasp file — hostiles map
    // to ashline_dart/ashline_lode via lootTableId — so the player record needs its own row.
    // (Opening profile skips it too: the ordinary route's player entity already exists at the
    // cook and its own boundary runs the same compose through the _meshes kick below.)
    if (profile === 'crucible') {
      const playerShipSpec = cruciblePlayerShipExemplarSpec(state);
      if (playerShipSpec) {
        shipSpecs.push(playerShipSpec);
        warm.playerSpecDefId = playerShipSpec.data && playerShipSpec.data.defId;
      }
    }
    // Stamp the player exemplar's equipment signature on either profile (the opening profile
    // carries its player spec inside warm.shipSpecs): a later title/launch guard compares it
    // against the then-selected ship+fit and re-begins instead of adopting stale work.
    {
      const playerSpec = (profile === 'opening' ? warm.shipSpecs : shipSpecs)
        .find((spec) => spec && spec.isPlayer === true);
      if (playerSpec) warm.playerSpecKey = warmPlayerSpecKey(playerSpec);
    }
    // Shared teardown for a failed begin or a failed build continuation: unmark
    // the coverage rows this warm stamped (the deferred lane treats them as
    // already-warmed and would never rebuild what a failed begin dropped), drop
    // both building latches, and detach the root — a stranded mounted root with
    // warmBuilding stuck is skipped by every park sweep forever and its decode
    // leases stay pinned live for the run. The ledger ref-counts coverage rows
    // (id -> owner count), so only drop a row this warm held the last claim on.
    const unmarkBeginCoverage = () => {
      // The mints landed on THIS run's captured map — decrement it, never the
      // live ledger a superseding run may have minted afresh.
      const coveredNow = warm.coveredMap;
      if (warm.coveredEnemyIds && coveredNow) {
        const failedMarks = warm.failedCoverageMarks;
        // coveredEnemyIds is a Set (swarmEligibleEnemyIds) — iterate it directly.
        for (const enemyId of warm.coveredEnemyIds) {
          // A per-spec failure already returned this warm's claim — skipping it
          // here keeps a co-claiming warm's row intact instead of decrementing
          // twice into its claim.
          if (failedMarks && failedMarks.has(enemyId)) continue;
          const count = coveredNow.get(enemyId) || 0;
          if (count > 1) coveredNow.set(enemyId, count - 1);
          else coveredNow.delete(enemyId);
        }
      }
    };
    teardownWarm = () => {
      unmarkBeginCoverage();
      warm.building = false;
      root.userData.warmBuilding = false;
      const prewarmRoots = this._rosterPrewarmRoots;
      const prewarmIndex = Array.isArray(prewarmRoots) ? prewarmRoots.indexOf(root) : -1;
      if (prewarmIndex >= 0) prewarmRoots.splice(prewarmIndex, 1);
      // A continuation failure lands after callers stored the warm — leave no
      // handle pointing at a dead root behind.
      if (this._earlyCrucibleWarm === warm) {
        this._earlyCrucibleWarm = null;
        }
      try {
        const wasMounted = !!root.parent;
        if (root.parent) root.parent.remove(root);
        if (this._contextLost === true) {
          if (wasMounted) this._noteShadowMeshRemoved?.(root);
          // Same flag as the sibling teardowns: the inline note settles the
          // tally, so a root that ever re-queued can't be double-counted.
          if (root.userData) root.userData.sfDespawnNoted = true;
          return;
        }
        releaseWarmTreeResidency(root, `${warm.profile || 'crucible'}-roster-warm-teardown`);
        // An installed authored disposer keeps its own teardown contract; the
        // plain disposeObject fallback rides the bounded drain which settles
        // the receiver note from its own measured walk. Unmounted roots ride
        // the same paced lane — a fat composed tree released before its first
        // mount used to pay the atomic O(subtree) teardown inline; the
        // pre-stamped sfDespawnNoted just tells the drain its measured note
        // nets to nothing (never mounted = never counted).
        if (!disposePreparedAuthoredBoundary(root)) {
          if (!this._warmDisposeQueue) { this._warmDisposeQueue = []; this._warmDisposeHead = 0; }
          if (!wasMounted && root.userData) root.userData.sfDespawnNoted = true;
          this._warmDisposeQueue.push(root);
        } else if (wasMounted) {
          this._noteShadowMeshRemoved?.(root);
        }
      } catch (_) { /* teardown is best-effort */ }
    };
    // The exemplar build loops used to run as one synchronous ~120-250 ms block
    // inside the launch path — the same class the deferred lane's buildReady
    // continuation already slices. begin() keeps its synchronous shell contract
    // (callers only need the mounted root and the coverage ledger); the builds
    // pace on the shared ledger exactly like the deferred lane, and finish()
    // joins warm.buildsReady inside a bounded wait ahead of the decode snapshot
    // so kicks minted during builds still land in the allSettled.
    const buildYieldStep = typeof options.yieldToMain === 'function'
      ? options.yieldToMain : yieldToBrowser;
    const buildExemplars = async () => {
      const run = state?.run;
      const retireToken = run?.retireToken;
      const admission = state?.render?.admissionRunGeneration;
      const context = state?.contextRestoreSeq;
      const canReuseOpeningStock = profile === 'crucible' && swarmScoped && waveBase === 1
        && state?.mode === 'loading' && run?.arenaId === FOUNDRY_ARENA_ID && run?.telemetry?.circuit == null;
      const buildStartedAt = wallNowMs();
      let buildSliceAt = buildStartedAt;
      let buildLastDebitAt = buildStartedAt;
      const ownsRoot = () => warm.building && root.parent === scene && this.scene === scene
        && this.renderer === renderer && this.state === state && this._contextLost !== true;
      const paceIfDue = async () => {
        const buildTick = wallNowMs();
        // The title draws a still scene and can spare 8 ms; loading and flight keep 4.
        const sliceMs = state?.mode === 'menu' ? 8 : 4;
        if (buildTick - buildSliceAt > sliceMs || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) {
          notePacedFrameSpend(buildTick - buildLastDebitAt);
          await buildYieldStep();
          buildSliceAt = wallNowMs();
          buildLastDebitAt = buildSliceAt;
        }
        // Asked last, right before the unit, so input that arrived during the yield goes first.
        // Time spent stepping back is not work and is not charged to the frame.
        if (state?.mode !== 'menu') return;
        const askedAt = wallNowMs();
        await waitForBootInput({ isActive: () => state?.mode === 'menu' });
        const waited = wallNowMs() - askedAt;
        buildSliceAt += waited;
        buildLastDebitAt += waited;
      };
      try {
        const lateCombatWarm = createLateCombatPipelineWarmupGroup();
        lateCombatWarm.visible = false;
        root.add(lateCombatWarm);
        // Procedural spawnables: pickups (gem / credit chip / custody-pod canister), mines and
        // vector mines — the same exemplar spec table the dormant roster path used. Wreck
        // exemplars ride along too: every kill mints a wreck entity and its procedural shell
        // draws until (or instead of) the authored body attaches.
        for (const spec of combatSpawnableExemplarSpecs(`${specPrefix}spawnable:`)
          .concat(wreckVisualExemplarSpecs(`${specPrefix}wreck:`))) {
          if (warm.courseWindow && (spec.data?.distressBeacon || spec.data?.rescueExit)) continue;
          await paceIfDue();
          if (!ownsRoot()) return false;
          try {
            const mesh = this.vf.build(spec);
            if (!mesh) continue;
            mesh.visible = false;
            root.add(mesh);
            if (spec.data?.broodRemain || mesh.userData?.broodRemainKind) warm.broodBodies.push(mesh);
            if (spec.type === 'pickup' && this._crowdDraw) {
              try { this._crowdDraw.warm(mesh); } catch (error) {
                stormWarn('credit-chip-batch-warm-failed', '[render] credit chip batch warm failed', error);
              }
            }
            // Packaged bodies (the custody pod's capsule) attach through the boundary hook once a
            // renderer exists; calling it here mounts the authored body inside the warm root, and
            // finish() awaits the attach ahead of the compile batch.
            if (typeof mesh.userData?.requestAuthoredUpgrade === 'function') {
              const attach = track(mesh.userData.requestAuthoredUpgrade(renderer, scene, {
                residencyRole: decodeRole,
                residencyOwnerRole: decodeRole,
                sectorId,
                isResidencyOwnerActive: () => warm.building === true,
              }), `attach:${spec && spec.id}`);
              warm.pendingAttachments.push(attach);
              warm.unitReady.set(mesh, attach);
            }
          } catch (error) {
            stormWarn('crucible-warm-spawnable-build-failed', '[render] crucible warm spawnable build failed', spec && spec.id, error);
          }
        }
        for (const spec of shipSpecs) {
          await paceIfDue();
          if (!ownsRoot()) return false;
          try {
            const ship = this.vf.build(spec);
            if (!ship) {
              // A build that yields no boundary dispatches no kick — its coverage
              // mark would pin for the whole run with no settle to release it
              // (the deferred lane skips ledger-marked ids forever). Same
              // release the catch below pays.
              unmarkWarmCoverage(spec && spec.data && spec.data.lootTableId);
              continue;
            }
            ship.visible = false;
            root.add(ship);
            warmHullHitFlash(ship);
            // Whole-ship exemplars build a zero-draw substrate: the fallback above warms nothing
            // for them. Kick the boundary through the production upgrade queue so the composed
            // clone compiles and uploads behind the shell — a live spawn's identical compose then
            // finds the record's program family already linked. upgradeJobKey keeps each exemplar
            // job distinct from both its siblings and the live entity's later request.
            if (typeof ship.userData?.requestAuthoredUpgrade === 'function') {
              const enemyId = spec.data?.lootTableId;
              // The player exemplar's spec is minted before the live flight entity mounts.
              // If that live boundary exists by the time the paced build reaches the player row,
              // its own admission already owns the same whole-ship compose; re-check here rather
              // than trusting the stale spec-time decision.
              if (spec.isPlayer === true && crucibleLivePlayerShipHasMeshBoundary(this.state)) continue;
              // An exact reusable stock body has already passed the final attached draw.
              // Keep this exemplar's fallback and the separate hulk warm.
              if (canReuseOpeningStock && enemyId != null && !spec.isPlayer && warm.building
                  && this.state === state && this.renderer === renderer && this.scene === scene
                  && this._contextLost !== true && state.mode === 'loading' && state.run === run
                  && run.retireToken === retireToken && state.contextRestoreSeq === context
                  && state.render?.admissionRunGeneration === admission
                  && describeFoundryFlightStock(spec, renderer, scene, state).reusable > 0) continue;
              const entry = { id: spec.id, boundary: ship, result: undefined };
              warm.boundaryKicks.push(entry);
              const kickShip = (attempt) => track(requestAuthoredUpgrade(ship, renderer, scene, {
                residencyRole: decodeRole,
                residencyOwnerRole: decodeRole,
                foundryRosterWitness: profile === 'crucible' && spec.data?.swarmCharacter != null,
                sectorId,
                upgradeJobKey: `${specPrefix}job:${spec.id}${attempt > 0 ? `:r${attempt}` : ''}`,
                isResidencyOwnerActive: () => warm.building === true,
              }), `ship:${spec.id}${attempt > 0 ? `:r${attempt}` : ''}`);
              const kick = kickShip(0);
              this._noteHullWitness(root, ship, spec, kick);
              kick.then((result) => {
                entry.result = result;
                unmarkOnRetriableOutcome(result, enemyId);
                this._noteBodyFamilyWarmed(spec, result);
                // A retriable settle landing after finish()'s collect census still earns
                // the same bounded strike — otherwise the released row stays unwarmed
                // until the next dwell. The park latch (userData.warmBuilding) is the
                // window: while it stands the settle arm re-arms on pushes, and once it
                // drains the root can park so no re-kick is possible anyway.
                const lateStatus = result && typeof result === 'object' ? result.status : result;
                if (root.userData && root.userData.warmBuilding === true
                    && !swarmWarmOutcomeClaims(lateStatus)) {
                  this._mintWarmReKick(warm, { entry, enemyId, kick: kickShip });
                }
              });
              warm.pendingAttachments.push(kick);
              warm.unitReady.set(ship, kick);
              // Retriable outcomes get one same-window re-kick inside finish() —
              // the deferred lane's two-strike contract, which this launch warm
              // predates (its kicks used to release with no retry).
              (warm.retriableKicks || (warm.retriableKicks = []))
                .push({ entry, enemyId, kick: kickShip });
            } else {
              this._noteHullWitness(root, ship, spec);
              // A built boundary carrying no upgrade hook dispatches no kick —
              // same never-settles mark leak as the !ship branch above.
              unmarkWarmCoverage(spec && spec.data && spec.data.lootTableId);
            }
          } catch (error) {
            stormWarn('crucible-warm-ship-build-failed', '[render] crucible warm ship build failed', spec && spec.id, error);
            // A failed exemplar must not stay coverage-claimed: decrement the row its spec
            // stamped (once — a shared hulk file's failure doesn't double-decrement the
            // same warm's claim) so a later deferred warm retries the archetype instead of
            // its first live spawn paying the in-round compose + program link.
            unmarkWarmCoverage(spec && spec.data && spec.data.lootTableId);
          }
        }
        // A kill's dead hulk is the victim's own authored hull under the 'place' slot — a second
        // blueprint the live hull's 'hull' decode never produces, dead-material clones the live
        // program sweep never sees. One exemplar per roster ship runs the real attach → deaden →
        // fit → pipeline path so the first mid-round kill finds blueprint, programs and buffers
        // already resident instead of linking inside the fight (the +4 wreck_PackagedBody links).
        // Opening: no whole-hulk minting (it cost ~4.7 s of load and still missed keys when
        // the freighter wasn't in the opening cast); _warmOpeningHulkProgramKeys compiles
        // the exact double-sided hulk programs instead.
        const hulkShipSpecs = profile === 'opening' ? [] : shipSpecs;
        for (const spec of hulkExemplarSpecsForShips(hulkShipSpecs, `${specPrefix}hulk:`)) {
          await paceIfDue();
          if (!ownsRoot()) return false;
          try {
            const hulk = this.vf.build(spec);
            if (!hulk) {
              unmarkWarmCoverage(spec && spec.data
                && spec.data.hulkVisual && spec.data.hulkVisual.lootTableId);
              continue;
            }
            hulk.visible = false;
            root.add(hulk);
            // Same boundary hook the live kill triggers — attachPackagedBody's admission stages
            // the packaged group detached, preps its pipelines, then mounts under the warm root.
            if (typeof hulk.userData?.requestAuthoredUpgrade === 'function') {
              const hulkEnemyId = spec && spec.data
                && spec.data.hulkVisual && spec.data.hulkVisual.lootTableId;
              const kickHulk = (attempt) => track(
                hulk.userData.requestAuthoredUpgrade(renderer, scene, {
                  residencyRole: decodeRole,
                  residencyOwnerRole: decodeRole,
                  sectorId,
                  isResidencyOwnerActive: () => warm.building === true,
                }),
                `hulk:${spec.id}${attempt > 0 ? `:r${attempt}` : ''}`,
              );
              const hulkEntry = { id: `hulk:${spec.id}`, boundary: hulk, result: undefined };
              const hulkKick = kickHulk(0);
              hulkKick.then((result) => {
                hulkEntry.result = result;
                unmarkOnRetriableOutcome(result, hulkEnemyId);
                const lateStatus = result && typeof result === 'object' ? result.status : result;
                if (root.userData && root.userData.warmBuilding === true
                    && !swarmWarmOutcomeClaims(lateStatus)) {
                  this._mintWarmReKick(warm, { entry: hulkEntry, enemyId: hulkEnemyId, kick: kickHulk });
                }
              });
              warm.pendingAttachments.push(hulkKick);
              warm.unitReady.set(hulk, hulkKick);
              (warm.retriableKicks || (warm.retriableKicks = []))
                .push({ entry: hulkEntry, enemyId: hulkEnemyId, kick: kickHulk });
            } else {
              unmarkWarmCoverage(spec && spec.data
                && spec.data.hulkVisual && spec.data.hulkVisual.lootTableId);
            }
          } catch (error) {
            stormWarn('crucible-warm-hulk-build-failed', '[render] crucible warm hulk build failed', spec && spec.id, error);
            // Same per-spec unmark as the ship exemplars — a roster hulk's authored attach
            // would otherwise stay claimed-and-unwarmed until the first in-round kill.
            unmarkWarmCoverage(spec && spec.data
              && spec.data.hulkVisual && spec.data.hulkVisual.lootTableId);
          }
        }
        // One hidden bolt per weapon id — same exemplar shape the roster path used — so a gun the
        // roster fields mid-round never links its tracer program inside the fight.
        for (const weapon of WEAPONS) {
          await paceIfDue();
          if (!ownsRoot()) return false;
          if (!weapon || !weapon.id) continue;
          try {
            const mesh = this.vf.build({
              id: `${specPrefix}projectile:${weapon.id}`, type: 'projectile', team: 0,
              radius: weapon.size === 'L' ? 1.1 : weapon.size === 'M' ? 0.85 : 0.65,
              pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
              rot: 0, flags: {},
              data: {
                weaponId: weapon.id,
                damageType: weapon.damageType || 'energy',
                kind: weapon.tracking === 'homing' || /missile|torpedo/i.test(weapon.id) ? 'missile' : 'bullet',
              },
            });
            if (mesh) { mesh.visible = false; root.add(mesh); }
          } catch (error) {
            stormWarn('crucible-warm-projectile-build-failed', '[render] crucible warm projectile build failed', weapon.id, error);
          }
        }
      } catch (error) {
        stormWarn('crucible-roster-warm-builds-failed', '[render] crucible roster warm builds failed', error);
        teardownWarm();
        return false;
      } finally {
        notePacedFrameSpend(wallNowMs() - buildLastDebitAt);
      }
      return true;
    };
    // Invoked, not awaited — the first ~4 ms slice still runs inside begin()
    // synchronously, matching the pre-sliced shape; the tail paces over yields
    // and finish() joins it inside the bounded decode wait.
    warm.buildsReady = buildExemplars().catch((error) => {
      stormWarn('crucible-roster-warm-builds-failed', '[render] crucible roster warm builds failed', error);
      teardownWarm();
      return false;
    });
    // The producer yields before issuing the first attachment. A census that
    // starts then must still own every request the producer adds on resumption.
    warm.pendingAttachments.push(warm.buildsReady);
    // Approach-triggered authored upgrades: place/poi/wr: component boundaries only start their
    // compose on first render — under the shell nothing renders them, so they composed at +22 s
    // inside the fight (the wr:world_site_*/GLTFKit_place_* link cluster). Every meshable arena
    // entity already passed isEntityAuthoredUpgradeRelevant during loading; kick any boundary
    // still awaiting admission now and the queue drain + post-opening pipeline steps compose and
    // compile it behind the shell instead.
    try {
      for (const [, mesh] of this._meshes || []) {
        const data = mesh && mesh.userData;
        if (!data || typeof data.requestAuthoredUpgrade !== 'function') continue;
        if (data.authoredAssetState !== 'awaiting-authored-admission') continue;
        try {
          // The module wrapper re-stamps canonical surface program keys on the composed clone —
          // calling the boundary hook raw would skip that dedupe.
          const kick = requestAuthoredUpgrade(mesh, renderer, scene, {
            residencyRole: decodeRole,
            residencyOwnerRole: decodeRole,
            sectorId,
          });
          // Backstop for boundaries mounted after the pre-drain kick: finish() awaits these
          // completions (budget-guarded) so a late mount still composes before the batch.
          if (kick) warm.pendingAttachments.push(track(kick, `kick:${mesh.name || 'mesh'}`));
        } catch (_) { /* a refused request leaves the live trigger armed */ }
      }
    } catch (error) {
      stormWarn('crucible-warm-boundary-kick-failed', '[render] crucible warm boundary kick failed', error);
    }
    // World-site fixtures mint a fresh MeshBasicMaterial per socket on first approach — the
    // additive/transparent/no-tonemap program family is identical across them, so one exemplar
    // mesh links the variant every beacon/pin/dressing fixture will draw.
    try {
      const fixture = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        }),
      );
      fixture.name = 'SF_CrucibleWarm_SiteFixture';
      fixture.visible = false;
      root.add(fixture);
    } catch (error) {
      stormWarn('crucible-warm-site-fixture-build-failed', '[render] crucible warm site fixture build failed', error);
    }
    // Swarm circuit holds materialize a procedural beacon ring only when the event starts.
    // One radius-independent exemplar links its illustrated emissive band behind the veil.
    try {
      const circuit = this.vf && typeof this.vf.build === 'function' ? this.vf.build({
        id: `${specPrefix}circuit-zone`, type: 'beacon', team: 0, radius: 8,
        pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
        rot: 0, flags: {},
        data: { circuitMark: true, ringRadius: 120 },
      }) : null;
      if (circuit) { circuit.visible = false; root.add(circuit); }
    } catch (error) {
      stormWarn('crucible-warm-circuit-zone-build-failed', '[render] crucible warm circuit zone build failed', error);
    }
    // Explicit decodes: the bodies that materialize mid-round without an entity plan entry.
    // Slot choice matters — the authored cache keys on url::slot and a mismatched slot decodes
    // a second blueprint whose materials the production attach never reuses. These resolve
    // through finish()'s await — a cache hit where the sector preload already decoded them,
    // and the bounded substitute for the swept catalog where not.
    const releaseRoot = (PART_LIBRARY_CONTRACT && PART_LIBRARY_CONTRACT.releaseRoot)
      || 'assets/ships/release/parts/';
    // The whole-ship decode list follows the same eligibility as the profile's opening picture.
    // Swarm covers the whole course. Adventure carries its first-flight and embark cast.
    const scopedHullFiles = profile === 'crucible' && swarmScoped === true
      ? warmHullFilesForSpecs(shipSpecs)
      : null;
    const openingHullFiles = profile === 'opening' ? warmHullFilesForSpecs(warm.shipSpecs) : null;
    // An empty Crucible-scoped set means selection resolution produced nothing usable — fall back
    // to the full catalog. Opening keeps its (possibly empty) explicit set so it never expands the
    // entire spawnable catalog while the live first-flight cook remains authoritative.
    const launchHullFiles = profile === 'opening'
      ? openingHullFiles
      : scopedHullFiles && scopedHullFiles.size > 0 ? scopedHullFiles : null;
    warm.launchHullFiles = launchHullFiles;
    // Deferred place props are part of the arena's first fight, not optional scenery. The
    // post-picture specimen lane can start too late to hold the veil, so decode the bounded
    // place files the sector can actually mount into the crucible census itself. This mirrors
    // the first-picture specimen census: explicit geology rows cover rocks materialized at the
    // loading seam; the entity scan covers props already present when the warm begins.
    const cruciblePlaceFiles = [];
    const seenCruciblePlaceFiles = new Set();
    if (profile === 'crucible' && swarmScoped === true) {
      const normalizeCruciblePlaceFile = (file) => {
        const path = String(file || '').replaceAll(String.fromCharCode(92), '/');
        return path.startsWith('./') ? path.slice(2) : path;
      };
      const addCruciblePlaceFile = (file) => {
        const normalized = normalizeCruciblePlaceFile(file);
        if (!normalized || seenCruciblePlaceFiles.has(normalized)) return;
        seenCruciblePlaceFiles.add(normalized);
        cruciblePlaceFiles.push(normalized);
      };
      const scanWarmEntity = (entity) => {
        if (!entity || entity.alive === false) return;
        try { addCruciblePlaceFile(resolvePlaceFileForEntity(entity)); } catch (_) { /* best-effort census */ }
      };
      if (state.entities && typeof state.entities.values === 'function') {
        for (const entity of state.entities.values()) scanWarmEntity(entity);
      }
      for (const entity of state.entityList || []) scanWarmEntity(entity);
      const geoSector = (state.world && state.world.sectors
          && state.world.sectors[state.world.currentSectorId])
        || (state.world && state.world.currentSector) || null;
      const geoSeed = state.meta && state.meta.seed;
      for (const fdef of (geoSector && geoSector.fields) || []) {
        const def = fdef && ASTEROIDS.find((a) => a && a.id === fdef.type);
        if (!def || !def.authoredPlaceId) continue;
        const substance = rockSubstanceForSlot(geoSeed, fdef.id, 0);
        if (!ROCK_PLACE_SUBSTANCES.includes(substance)) continue;
        const [szLo, szHi] = def.sizeRange || [6, 14];
        const classes = new Set();
        if (szLo < 14) classes.add('pebble');
        if (szLo < 24 && szHi >= 14) classes.add('boulder');
        if (szHi >= 24) classes.add('monolith');
        for (const sizeClass of classes) addCruciblePlaceFile(`places/place_rock_${substance}_${sizeClass}.glb`);
      }
    }
    const explicitFiles = [
      ...PQ_193_05_WRECK_PACKAGED_FILES.map((file) => ({ file, slot: 'place' })),
      { file: PQ_193_05_DRONE_PACKAGED_FILE, slot: 'place' },
      // The scripted rescue intro's packaged bodies — packagedPropSpec maps a
      // distressBeacon/rescuePriority payload to the capsule and a rescueExit beacon to the
      // lane buoy. Custody drops mint the same capsule under survival, so both profiles
      // decode it. Decoding ahead of the boundary kicks lets finish() instantiate the
      // records into the warm root in the same cook.
      { file: 'places/place_47a_rescue_capsule.glb', slot: 'place' },
      { file: 'places/place_lane_beacon.glb', slot: 'place' },
      // The Adventure opening's harbour landmark and taught latch rock. At the title these
      // decode during dwell; at the cook they are already cache witnesses instead of new work.
      ...(profile === 'opening' ? [
        { file: 'places/place_station_trade_hub.glb', slot: 'place' },
        { file: 'places/place_rock_metallic_ore_boulder.glb', slot: 'place' },
      ] : []),
      ...cruciblePlaceFiles.slice(0, 14).map((file) => ({ file, slot: 'place' })),
      // Swarm's arena gates are room toys; the world transit ring belongs to campaign scenes.
      ...(profile === 'crucible' && swarmScoped ? [] : [{ file: PQ_193_05_GATE_PACKAGED_FILE, slot: 'place' }]),
      // Gun bodies mount when a fitted ship first appears, not when its hull package decodes.
      // The closed weapon kit is six bounded files; instantiate them in the same warm census so
      // railgun/pulse/turret material families never wait for the first trigger pull or spawn.
      ...(PART_LIBRARY_CONTRACT.slots.weapon || []).map((file) => ({ file, slot: 'weapon' })),
      // authoredPayloadSlotForEntity: 'pod' for the custody capsule, 'place' for the spindle.
      { file: 'pods/pod_cargo_container.glb', slot: 'pod' },
      // Shipbreaking and dock interiors are campaign reserves. A live arena prop
      // still enters through cruciblePlaceFiles or its own boundary request.
      ...(warm.courseWindow ? [] : [
        { file: 'places/place_breakaway_sp07.glb', slot: 'place' },
        ...Object.values(OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID).map((file) => ({ file, slot: 'place' })),
      ]),
      ...(launchHullFiles ? [...launchHullFiles] : spawnableShipArchetypePrewarmUrls())
        .map((file) => ({ file, slot: 'hull' })),
    ];
    const cruciblePlaceDecodePromises = new Map();
    const requests = warm.requestKeys = new Set();
    for (const { file, slot } of explicitFiles) {
      const key = authoredPartCacheKey(releaseRoot + file, slot);
      if (requests.has(key)) continue;
      requests.add(key);
      // Each warm is a separate lifetime. The loader joins shared work, tracks
      // active consumers and re-admits released or evicted package generations.
      const rawDecodePromise = loadAuthoredPart(releaseRoot + file, {
        renderer,
        slot,
        optional: true,
        residencyOwner: warm.decodeResidencyOwner,
        residencyRole: decodeRole,
        sectorId,
        isResidencyOwnerActive: () => warm.building === true,
      });
      const decodePromise = track(rawDecodePromise, `decode:${file}`);
      warm.decodes.push(decodePromise);
      if (slot === 'place') cruciblePlaceDecodePromises.set(file, decodePromise);
    }
    // The deferred-mount specimen lane in the first-picture path can still be composing when
    // the veil becomes ready; until it calls compileObjectPipelines there is no opening-required
    // work for the veil to wait on. Run the same production root build here, at crucible-begin
    // time, for the bounded Swarm place set. The compile is then registered as opening work
    // instead of becoming a +90 s duplicate link (the measured COLLISION_HULL family).
    if (profile === 'crucible' && swarmScoped === true && cruciblePlaceFiles.length > 0
        && typeof buildPlacePropRootSteps === 'function') {
      const placeSpecimenTask = (async () => {
        const compileFlights = [];
        for (const placeFile of cruciblePlaceFiles.slice(0, 14)) {
          if (warm.building !== true) break;
          const decodePromise = cruciblePlaceDecodePromises.get(placeFile);
          if (!decodePromise) continue;
          const record = await decodePromise.catch(() => null);
          if (!record || warm.building !== true) continue;
          const placeId = String(placeFile).replace(/^places\//, '').replace(/\.glb$/, '');
          const sizeMatch = /_((?:pebble)|(?:boulder)|(?:monolith))$/.exec(placeId);
          const radius = sizeMatch && ROCK_SIZE_CLASSES[sizeMatch[1]]
            ? ROCK_SIZE_CLASSES[sizeMatch[1]].radius : 24;
          const entity = {
            id: `warm:crucible-place:${placeId}`,
            type: placeId.startsWith('place_rock_') ? 'asteroid' : 'place',
            team: 0,
            radius,
            placeTargetRadius: radius,
            data: {
              placeId,
              placeTargetRadius: radius,
              authoredGeologySkin: placeId.startsWith('place_rock_'),
            },
          };
          const specimen = new THREE.Group();
          specimen.name = 'SF_CruciblePlacePropSpecimenWarm';
          let builtRoot = null;
          try {
            const sourceGeometries = [record].flatMap((source) => (source.primitives || [])
              .map((primitive) => primitive.geometry));
            const releaseCpu = retainPackageGeometryCpu(sourceGeometries);
            try {
              await rehydrateDetachedGeometries(sourceGeometries);
              const steps = buildPlacePropRootSteps(entity, record, scene, specimen,
                { layoutEntity: entity });
              for (;;) {
                const step = steps.next();
                if (step.done) { builtRoot = step.value && step.value.root || null; break; }
                if (warm.building !== true) break;
                await yieldToBrowser();
              }
              try { steps.return?.(); } catch (_) { /* generator teardown is best-effort */ }
            } finally {
              try { releaseCpu(); } catch (_) { /* CPU release is best-effort */ }
            }
          } catch (_) { /* specimen construction is best-effort */ }
          if (!builtRoot || builtRoot.isObject3D !== true) continue;
          if (builtRoot !== specimen && !builtRoot.parent) specimen.add(builtRoot);
          const warmRoot = builtRoot.parent === specimen ? specimen : builtRoot;
          try { optimizeStaticBatchesForRoot(warmRoot); } catch (_) { /* static merge is best-effort */ }
          try { canonicalizeObjectSurfaceProgramKeys(warmRoot); } catch (_) { /* key canonicalization is best-effort */ }
          const exactPairs = [];
          const seenPairs = new Set();
          warmRoot.traverse((object) => {
            if (!object || !object.isMesh || !object.geometry || !object.material
                || Array.isArray(object.material)) return;
            const pairKey = `${object.geometry.uuid}:${object.material.uuid}`;
            if (seenPairs.has(pairKey)) return;
            seenPairs.add(pairKey);
            exactPairs.push({
              geometry: object.geometry,
              material: object.material,
              castShadow: object.castShadow === true,
              receiveShadow: object.receiveShadow === true,
            });
          });
          if (typeof this._runKeyedAsteroidSpecimenWarm === 'function') {
            compileFlights.push(Promise.resolve(this._runKeyedAsteroidSpecimenWarm(exactPairs, {
              isActive: () => warm.building === true,
              compileActive: () => warm.building === true,
            })).catch(() => { /* instanced specimen warm is best-effort */ }));
          }
          warmRoot.traverse((node) => { if (node && node.visible === false) node.visible = true; });
          specimen.position.set(0, -1e9, 0);
          specimen.updateMatrixWorld(true);
          scene.add(specimen);
          compileFlights.push(Promise.resolve(state.render.compileObjectPipelines(warmRoot, {
            explicit: true,
            joinOutstanding: true,
            openingRequired: state.mode === 'loading',
            debugBy: 'crucible-place-prop-specimen',
            isActive: () => warm.building === true,
          })).catch(() => { /* specimen compile is best-effort */ })
            .finally(() => {
              try { scene.remove(specimen); } catch (_) { /* detach is best-effort */ }
              try {
                if (!queuePacedDetachedTeardown(specimen, disposeDetachedObjectSteps(specimen, state))) {
                  disposeDetachedObject(specimen, state);
                }
              } catch (_) { /* specimen teardown is best-effort */ }
            }));
        }
        await Promise.allSettled(compileFlights);
      })();
      warm.pendingAttachments.push(track(placeSpecimenTask, 'crucible-place-specimens'));
    }
    } catch (error) {
      stormWarn('crucible-roster-warm-begin-failed', '[render] crucible roster warm begin failed', error);
      if (teardownWarm) teardownWarm();
      else { warm.building = false; root.userData.warmBuilding = false; }
      return null;
    }
    if (profile === 'opening') this._touchOpeningBargeFamilyUnderShell(root, warm);
    if (profile === 'opening') this._touchOpeningEffectFamilyUnderShell();
    if (profile === 'opening') this._warmOpeningHulkProgramKeys();
    return warm;
  },

  /**
   * Crucible launches stage the survival run at game:scenePrepared, while the route is still
   * inside the loading shell — well before prepareLiveSectorBeforeFlight's cook. Beginning the
   * bounded warm here starts its explicit GLB decodes and queues its boundary kicks during the
   * ordinary loading window (the upgrade queue's readable-ship lane passes the first-flight
   * hold; the rest drain the moment prepare lifts the publication holds). The cook's finish()
   * then measures an instantiate instead of a decode wait. Never sim work: exemplars build
   * through visualFactory and kicks go through the real requestAuthoredUpgrade path, exactly
   * as the cook-time begin() does.
   */
  _beginEarlyCrucibleRosterWarm() {
    const { scene, state } = this;
    if (!scene || !state) return;
    // New Game and Continue never use the title's Swarm load: its lease goes (the decoded files
    // stay cached for the next Swarm door); a Swarm launch joins it.
    const launchingSwarm = survivalRunHoldsArena(state) && isSwarmRun(state.run);
    if (!launchingSwarm) {
      this._cancelTitleSwarmLoad();
      this._menuSwarmSpec = null;
    }
    // A finished title scene belongs only to the Swarm door. Adventure
    // may start without another menu forecast to revoke it.
    if (this._menuSwarmSceneWarm && (!launchingSwarm || this._menuSwarmSceneWarm.building === true)) {
      // A scene/rock warm still decoding when the veil takes the screen would ride into the
      // cook as extra hidden roots and pending admissions; its finished programs are already
      // in the driver cache, so stop the remainder here instead of charging the launch for it.
      this._discardMenuSwarmSceneWarm(this._menuSwarmSceneWarm);
    }
    // A Swarm launch has no use for the title's Adventure opening warm. Drop it before the staged
    // Swarm warm is adopted (that branch returns early), so its census never rides into the Swarm
    // veil and its root never reaches the Swarm censuses.
    if (survivalRunHoldsArena(state)) this._discardMenuAdventureOpeningWarm();
    const staged = this._earlyCrucibleWarm;
    if (staged) {
      // A door-staged warm belongs to THIS launch when the staged run is the survival one —
      // the roster profile is fixed, so its decodes and kicks stay valid. A launch that is
      // not the Crucible leaves it orphaned: discard it now so its hidden root never reaches
      // the ordinary cook's censuses.
      if (!survivalRunHoldsArena(state)) {
        // A door-staged crucible warm belongs to no launch the player took. Adventure instead
        // claims its own title-staged opening warm; the cook finishes it through the same
        // bounded census as a warm begun inside the loading window.
        this._discardEarlyCrucibleWarm();
        const openingWarm = this._menuAdventureOpeningWarm;
        if (openingWarm && openingWarm.root && !warmPlayerSpecStale(openingWarm, state)) {
          this._menuAdventureOpeningWarm = null;
          this._earlyCrucibleWarm = openingWarm;
        } else if (openingWarm) {
          // The title minted this opening warm for a different starter hull/fit than the one
          // now launching (the New Game starter dial never re-fires the menu guards): discard
          // it instead of adopting a stale player exemplar into the ordinary cook's census.
          this._discardMenuAdventureOpeningWarm?.();
          this._menuAdventureOpeningWarm = null;
        }
      } else if (!isSwarmRun(state.run) || (staged.courseWindow && !foundryCourse(state.run))) {
        // Staged for the default ruleset's cast; another ruleset can field the whole roster.
        this._discardEarlyCrucibleWarm();
      } else if (staged.swarmScoped === true
          && !(Number.isInteger(staged.waveBase) && staged.waveBase === swarmRosterWarmWave(state.run))) {
        // A swarm-scoped warm only serves the run whose wave it was minted for.
        this._discardEarlyCrucibleWarm();
      } else if (warmPlayerSpecStale(staged, state)) {
        // The selected ship or its equipment changed after the title staged this warm (or no
        // player spec resolves anymore): its player exemplar composed the wrong hull/fit.
        // The new selection can still reuse resident files through the loader.
        this._discardEarlyCrucibleWarm();
      } else {
        // The title's program cache already linked this run's cast: the launch owns it now.
        staged.menuStaged = false;
        this._topUpEarlyCrucibleWarmPlayerSpec(staged);
        return;
      }
    }
    if (!survivalRunHoldsArena(state) && !this._earlyCrucibleWarm && this._menuAdventureOpeningWarm?.root) {
      const openingWarm = this._menuAdventureOpeningWarm;
      if (warmPlayerSpecStale(openingWarm, state)) {
        // Same stale-starter guard as the staged branch above: never claim a title opening
        // warm minted for a different hull/fit than the launching selection.
        this._discardMenuAdventureOpeningWarm?.();
        this._menuAdventureOpeningWarm = null;
      } else {
        this._menuAdventureOpeningWarm = null;
        this._earlyCrucibleWarm = openingWarm;
      }
    }
    if (state.mode !== 'loading' || !survivalRunHoldsArena(state)) return;
    // The same-sector recook keeps its resident scene and linked programs: nothing to compile.
    if (this._sessionLiveSectorCookedId != null
        && this._sessionLiveSectorCookedId === state.world?.currentSectorId && this._contextLost !== true) return;
    this._stageSwarmProgramCache(yieldToBrowser);
  },

  /**
   * The Crucible door/draft screens open while the player is still deciding — the roster is
   * already fixed at that point (fixed 'crucible' profile), so the warm's GLB decodes and
   * boundary kicks can spend the menu dwell instead of the launch window. The run itself is
   * not staged yet: the warm reads only the profile and the player's owned hull, exactly what
   * the door already knows. Nothing sim-side is touched — exemplars and kicks go through the
   * same visualFactory/requestAuthoredUpgrade path the cook uses.
   */
  /**
   * Adventure's opening uses the same bounded species warm as its cook, but the title starts
   * the decodes during menu dwell. The Swarm stock keeps its lead; once that lead is staged,
   * both doors' remaining work rides the same shared decode/admission lanes rather than posting
   * duplicate launch-time work.
   */
  _beginMenuAdventureOpeningWarm() {
    const { scene, state } = this;
    // A handle whose root was released elsewhere (detached and gone from the prewarm roots) is
    // dead: drop it and warm again rather than let the next New Game claim a disposed root.
    const held = this._menuAdventureOpeningWarm;
    if (held && (!held.root || (!held.root.parent && !(this._rosterPrewarmRoots || []).includes(held.root)))) {
      this._menuAdventureOpeningWarm = null;
    }
    if (!scene || !state || state.mode !== 'menu') return;
    if (this._menuAdventureOpeningWarm) {
      // Reuse the held warm while the selected starter hull+fit still matches the exemplar it
      // was minted for. A selection change (equipment included) discards it so the re-begin
      // below mints the current signature instead of adopting stale player work.
      if (!warmPlayerSpecStale(this._menuAdventureOpeningWarm, state)) {
        return this._menuAdventureOpeningWarm.menuCensusPromise;
      }
      this._discardMenuAdventureOpeningWarm?.();
      this._menuAdventureOpeningWarm = null;
    }
    // A Continue save already has its own envelope-driven sector warm. The fixed harbour
    // opening cast is the wrong working set for that click and only competes with it.
    if (state.menuContinueSavePresent === true) return;
    const warm = this._beginCrucibleBoundedRosterWarm({
      yieldToMain: () => (this._dwellYield ? this._dwellYield('adventure') : yieldToBrowser()),
      profile: 'opening',
    });
    if (!warm || !warm.root) return;
    if (warm.root.parent !== scene) {
      scene.add(warm.root);
      this._noteShadowMeshAdded?.(warm.root);
    }
    this._rosterPrewarmRoots.push(warm.root);
    this._menuAdventureOpeningWarm = warm;
    warm.menuCensusPromise = (async () => {
      try {
        await this._finishCrucibleBoundedRosterWarm(warm, {
          yieldToMain: () => (this._dwellYield ? this._dwellYield('adventure') : yieldToBrowser()),
          // Menu dwell owns this budget; the launch joins the same promise instead of
          // starting a second instantiation pass.
          budgetRemainingMs: () => 60000,
        });
        if (this.state === state && state.mode === 'menu' && warm.root.parent === scene) {
          await this._compileMenuOpeningWarm(warm, { gate: 'adventure', debugBy: 'adventure-opening-menu-warm' });
        }
      } catch (error) {
        stormWarn('menu-adventure-opening-census-failed', '[render] menu Adventure opening census failed', error);
      }
    })();
    return warm.menuCensusPromise;
  },

  _beginMenuCrucibleRosterWarm() {
    const { scene, state } = this;
    if (!scene || !state) return;
    // A live survival run already carries its load; mid-run draft/refit screens share the
    // crucible screen ids, so both guards are needed, not just the screen name.
    if (state.mode === 'flight' || survivalRunHoldsArena(state)) return;
    // The door's cast is one RUNWAY load of the run's manifest (the launch joins and promotes it);
    // the same dwell also warms the picked arena's sector scene (LOAD-03): the authored bodies,
    // traffic hulls and instanced rock families the first survival cook otherwise links behind the
    // veil. The remembered door press names the room, its sector and its authored seed.
    if (this._earlyCrucibleWarm) {
      // Reuse the staged warm while the selected ship+equipment still matches its player
      // exemplar; a changed selection discards it so the staging below mints the current fit.
      // (Launch adoption re-checks the same signature — this keeps the menu stage honest too.)
      if (!warmPlayerSpecStale(this._earlyCrucibleWarm, state)) return;
      this._discardEarlyCrucibleWarm?.();
      this._earlyCrucibleWarm = null;
    }
    try {
      this._warmTitleSwarmRun();
      this._stageSwarmProgramCache(() => (this._dwellYield ? this._dwellYield('roster') : yieldToBrowser()), { menu: true });
      if (!this._menuSwarmSpec) {
        const forecast = doorSwarmRoundForecast();
        if (forecast && forecast.sectorId) {
          this._menuSwarmSpec = {
            sectorId: forecast.sectorId, seed: forecast.seed,
          };
        }
      }
      this._armMenuSwarmSceneWarm(this._menuSwarmSpec);
    } catch (error) {
      stormWarn('menu-crucible-roster-warm-begin-failed', '[render] menu swarm door warm failed', error);
    }
  },

  // The title owns shared arena rock programs and post resources only. The
  // actual sector cast belongs to its live bank with the player's approach.
  _beginMenuSwarmSceneWarm(spec) {
    const { renderer, scene, state } = this;
    if (!renderer || !scene || !state || !this.vf) return null;
    const sectorId = spec && typeof spec.sectorId === 'string' && spec.sectorId
      ? spec.sectorId : null;
    if (!sectorId) return null;
    // A live run owns its scene: mid-run crucible screens share the door ids, so the menu
    // cohort refuses to mint behind flight the same way the roster warm refuses.
    if (state.mode !== 'menu' || survivalRunHoldsArena(state) || this._contextLost === true) return null;
    // Identical in-flight/resident work is shared, never minted twice: a second begin for the
    // same sector+seed returns the live warm instead of orphaning a duplicate root.
    const heldSceneWarm = this._menuSwarmSceneWarm;
    if (heldSceneWarm && heldSceneWarm.root && heldSceneWarm.sectorId === sectorId
        && (heldSceneWarm.seed ?? null) === (spec.seed ?? null)
        && Array.isArray(this._rosterPrewarmRoots) && this._rosterPrewarmRoots.includes(heldSceneWarm.root)) {
      return heldSceneWarm;
    }
    const warm = {
      root: new THREE.Group(),
      sectorId,
      seed: spec.seed ?? null,
      building: true,
    };
    const root = warm.root;
    root.name = 'SF_MenuSwarmSceneWarm';
    root.visible = false;
    root.userData.rosterPrewarm = 'menu-swarm-scene-warm';
    // Building latch: the parked-root sweep skips boundaries still admitting, and every
    // queued admission resolves its owner through warm.building.
    root.userData.warmBuilding = true;
    scene.add(root);
    this._noteShadowMeshAdded?.(root);
    // Same ownership lane as the roster/leaf warms: bare→PBR reskin sweeps, the cook's
    // census visit and the run-end release all reach it through this list.
    this._rosterPrewarmRoots.push(root);
    this._menuSwarmSceneWarm = warm;
    const run = Promise.resolve()
      .then(() => this._runMenuSwarmSceneWarm(warm, spec))
      .catch((error) => {
        stormWarn('menu-swarm-scene-warm-failed', '[render] menu swarm scene warm failed', error);
        try { this._discardMenuSwarmSceneWarm(warm); } catch (_) { /* best-effort */ }
      });
    observePipelineAdmission(run);
    return warm;
  },

  /**
   * Ordinary Adventure's opening warm only owns the loading picture. Once that picture has
   * appeared, release its root and residency lease instead of retaining it until a survival
   * `run:ended` (ordinary Adventure does not emit that event on menu return). Crucible and other
   * bounded roots remain in the shared roster list for their existing run-end release.
   *
   * The helper is intentionally gated by the first-playable stamp and the warm's settle flag:
   * shared authored package owners may still be attaching while the first paint latch fires, and
   * disposing that root early would turn a late attach into a cold live boundary. The settle arm
   * calls this again after `warmBuilding` drops.
   */
  _releaseOrdinaryOpeningWarm(reason = 'opening-first-playable') {
    const state = this.state;
    const render = state && state.render;
    if (!state || state.mode !== 'flight' || !render
        || !Number.isFinite(getLoadSession(render).paint.firstPlayableFrameAt)) {
      return { released: 0, pending: 0 };
    }
    const roots = Array.isArray(this._rosterPrewarmRoots) ? this._rosterPrewarmRoots : [];
    let released = 0;
    let pending = 0;
    for (let index = roots.length - 1; index >= 0; index--) {
      const root = roots[index];
      const tag = root?.userData?.rosterPrewarm;
      const ordinaryOpening = tag === 'opening-species-warm'
        || isOrdinaryOpeningWarmCohortTag(tag);
      if (!ordinaryOpening) continue;
      if (root.userData && root.userData.warmBuilding === true) {
        pending += 1;
        continue;
      }
      // A managed opening warm has an async finish/census owner. Its first-paint release can
      // happen while that owner is still awaiting decoded records, so require both lifecycle
      // latches before detaching. Roots created by older/skip paths without the managed marker
      // retain the original best-effort release behavior.
      if (root.userData && root.userData.warmCensusManaged === true
          && (root.userData.warmCensusActive === true
            || root.userData.warmCensusSettled !== true
            || root.userData.warmCensusFinished !== true
            || root.userData.warmResidencyHookInstalled !== true)) {
        pending += 1;
        continue;
      }
      roots.splice(index, 1);
      const parked = render.parkedWarmRoots;
      if (Array.isArray(parked)) {
        const parkedIndex = parked.indexOf(root);
        if (parkedIndex >= 0) parked.splice(parkedIndex, 1);
      }
      if (this._earlyCrucibleWarm && this._earlyCrucibleWarm.root === root) {
        this._earlyCrucibleWarm = null;
      }
      if (this._rosterPrewarmIds && typeof tag === 'string' && tag !== 'opening-species-warm') {
        this._rosterPrewarmIds.delete(tag);
      }
      try {
        const wasMounted = !!root.parent;
        if (root.parent) {
          root.parent.remove(root);
          // The ordinary warm can still be mounted when the settle arm wins the race with the
          // first-paint park. A parked root was already counted out by _parkBoundedWarmRoots.
          if (this._contextLost === true) {
            this._noteShadowMeshRemoved?.(root);
            if (root.userData) root.userData.sfDespawnNoted = true;
          }
        }
        // A lost context already owns these buffers; detach only, matching the existing
        // survival-roster release contract. Live contexts use the authored disposer when one
        // exists, otherwise the paced warm teardown queue owns the subtree walk.
        if (this._contextLost === true) {
          released += 1;
          continue;
        }
        // Detached roots no longer draw; release the root and every nested boundary's
        // residency leases immediately rather than leaving decoded packages pinned behind
        // paced subtree disposal that busy software frames may defer. All hooks are idempotent.
        releaseWarmTreeResidency(root, 'opening-warm-released');
        if (!disposePreparedAuthoredBoundary(root)) {
          if (!this._warmDisposeQueue) {
            this._warmDisposeQueue = [];
            this._warmDisposeHead = 0;
          }
          if (!wasMounted && root.userData) root.userData.sfDespawnNoted = true;
          this._warmDisposeQueue.push(root);
        } else if (wasMounted) {
          this._noteShadowMeshRemoved?.(root);
        }
        released += 1;
      } catch (error) {
        stormWarn('ordinary-opening-warm-release-failed',
          '[render] ordinary opening warm release failed', reason, error);
      }
    }
    if (released > 0) {
      // Active touch sessions own their snapshot; only drop the renderer's cache reference.
      this._touchDrawableCensus = null;
      render.openingWarmReleased = {
        reason,
        released,
        pending,
      };
    }
    return { released, pending };
  },

  /**
   * Park-only / late present leg: nothing will ever claim or finish the early opening warm
   * (only the live cook does), so its root would stay mounted with warmBuilding === true for
   * the whole run and _parkBoundedWarmRoots() would skip it. Mirror the cook's over-budget
   * path — claim it, drop `building`, arm the bounded settle (short deadline: no compile pass
   * will consume late attaches on this route) — then park once the settle lands and the
   * loading shell no longer owns the picture (the barge-family touch reads the root under it).
   */
  _settleAndParkUnclaimedOpeningWarm() {
    const invocationToken = Symbol('opening-warm-park');
    this._openingWarmParkInvocationToken = invocationToken;
    const state = this.state;
    const world = state && state.world;
    const render = state && state.render;
    const nativeRenderer = this.renderer;
    const renderer = render && render.renderer;
    const context = state && state.contextRestoreSeq;
    const generation = render ? render.admissionRunGeneration : undefined;
    const warmRoots = this._rosterPrewarmRoots;
    const warm = this._earlyCrucibleWarm || null;
    const warmRoot = warm && warm.root;
    const warmOwner = warm;
    const current = () => this.state === state
      && this._openingWarmParkInvocationToken === invocationToken
      && (!state || state.world === world)
      && (!state || state.render === render)
      && this.renderer === nativeRenderer
      && (!render || render.renderer === renderer)
      && (!state || state.contextRestoreSeq === context)
      && (!render || render.admissionRunGeneration === generation)
      && this._rosterPrewarmRoots === warmRoots
      && (!warmRoot || (Array.isArray(warmRoots) && warmRoots.includes(warmRoot)))
      // The early slot is cleared below. A later warm claiming it means this callback is stale.
      && (!warmOwner || !this._earlyCrucibleWarm || this._earlyCrucibleWarm === warmOwner);
    const parkWhenReleased = (attempt = 0) => {
      if (!current()) return;
      if (state && state.mode === 'loading') {
        if (attempt >= 240) return;
        setTimeout(() => parkWhenReleased(attempt + 1), 250);
        return;
      }
      if (!current()) return;
      try { this._parkBoundedWarmRoots(); } catch (_) { /* parking is best-effort */ }
    };
    if (warm && warm.root) {
      this._earlyCrucibleWarm = null;
      warm.building = false;
      if (!Number.isFinite(warm.settleDeadlineAt)) warm.settleDeadlineAt = Date.now() + UNCLAIMED_WARM_SETTLE_DEADLINE_MS;
      this._armCrucibleWarmBuildingSettle(warm, () => parkWhenReleased());
    }
    parkWhenReleased();
  },

  _parkBoundedWarmRoots() {
    let roots = 0;
    let nodes = 0;
    // The detach+measure runs inside presented flight frames — debit the paced
    // ledger per root so sibling slicers see the spend mid-walk, and break to a
    // deferred continuation once the ledger is spent rather than paying every
    // root's subtree traverse inside one task.
    const parkStartedAt = wallNowMs();
    let lastDebitAt = parkStartedAt;
    for (const root of this._rosterPrewarmRoots || []) {
      // Still-building or still-censused roots keep their mount: a parked boundary fails
      // boundaryBelongsToScene and its queued attach/upgrade jobs drop silently. The census latch
      // stays active after attachments settle so first paint cannot detach the root while the
      // decoded-record pass is still appending authored package instances.
      if (!isBoundedWarmRoot(root) || !root.parent
          || (root.userData && (root.userData.warmBuilding === true
            || root.userData.warmCensusActive === true))) continue;
      try {
        // One walk feeds both the diagnostic node count and the receiver tally's
        // exact settle — the tally's own recount would re-traverse the same subtree.
        const measure = { nodes: 0 };
        const receivers = countShadowReceivers(root, measure, UNMEASURED_SHADOW_NOTE_NODE_MAX);
        nodes += measure.nodes;
        root.parent.remove(root);
        // A cap-aborted walk (-1) must not settle as a receiver count — let the
        // note's unmeasured path land it on the paced recount.
        this._noteShadowMeshRemoved?.(root, receivers < 0 ? null : receivers);
        roots += 1;
        // Diagnostics only: probes audit which program keys the warm compiled; parked roots are
        // off the scene graph, so they are published here instead of found by a scene walk.
        const render = this.state && this.state.render;
        if (render) {
          if (!Array.isArray(render.parkedWarmRoots)) render.parkedWarmRoots = [];
          if (!render.parkedWarmRoots.includes(root)) render.parkedWarmRoots.push(root);
        }
      } catch (error) {
        laneWarn(this, 'warmRootPark', '[render] bounded warm root park failed', root.name, error);
      }
      const debitAt = wallNowMs();
      notePacedFrameSpend(debitAt - lastDebitAt);
      lastDebitAt = debitAt;
      // Roots are independent and the loop skips anything already detached, so a
      // spent ledger defers the tail one macrotask instead of paying it here.
      if (roots >= 1 && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) {
        if (this._warmRootParkContinuation !== true) {
          this._warmRootParkContinuation = true;
          afterPresent({
            isCurrent: () => this.state?.mode !== 'loading' && !this._rendererResourcesDisposed,
          }).then((deadline) => {
            this._warmRootParkContinuation = false;
            // Same gate every synchronous call site carries: a mode flip inside
            // the macrotask gap (death -> reload, warp) must not detach roots a
            // live cook's coverage sweeps expect mounted.
            if (deadline === null || (this.state && this.state.mode === 'loading')) return;
            try { this._parkBoundedWarmRoots(); } catch (_) { /* parking is best-effort */ }
          }).catch(() => { this._warmRootParkContinuation = false; });
        }
        break;
      }
    }
    return { roots, nodes };
  },

  _releaseWarmTreeResidency(root, reason) {
    releaseWarmTreeResidency(root, reason);
  },

  _releaseSurvivalRosterPrewarm(reason) {
    this._releaseHullRoster?.();
    this._touchDrawableCensus = null;
    this._foundryDeferredReserve = null;
    this._foundryCalmEffectWarm = null;
    // Keep proven idle flight stock across run_ended so Again reuses it immediately;
    // menu exit, context loss, renderer teardown and sector/scope changes still clear it.
    if (reason !== 'run_ended') clearFoundryFlightBoundaries(this.renderer, this.state);
    const roots = Array.isArray(this._rosterPrewarmRoots) ? this._rosterPrewarmRoots : [];
    this._rosterPrewarmRoots = [];
    if (this.state && this.state.render) this.state.render.parkedWarmRoots = [];
    if (this._rosterPrewarmIds) this._rosterPrewarmIds.clear();
    if (this._rosterPrewarmWeaponIds) this._rosterPrewarmWeaponIds.clear();
    if (this._rosterPrewarmPending) this._rosterPrewarmPending.clear();
    // Queued re-emits and the in-flight stamp die with the run: a fresh run
    // mints its own drive rather than consuming emits under the old chain.
    // The seq bump also retires a still-running async drive — the drain's
    // per-spec epoch check bails instead of mounting exemplars into the new
    // run's roots/ids ledgers.
    this._rosterPrewarmSpecQueue = new Map();
    this._rosterPrewarmCohortDrain = null;
    this._rosterPrewarmRunSeq = (this._rosterPrewarmRunSeq | 0) + 1;
    if (this._rosterPartCatalogRoot) {
      const catalog = this._rosterPartCatalogRoot;
      this._rosterPartCatalogRoot = null;
      try {
        const catalogMounted = !!catalog.parent;
        if (catalog.parent) catalog.parent.remove(catalog);
        // The catalog accumulated receiveShadow parts while mounted — settle
        // the tally exactly like the sibling warm roots do: measured note via
        // the bounded drain (authored disposer first if one was installed).
        if (this._contextLost === true) {
          if (catalogMounted) this._noteShadowMeshRemoved?.(catalog);
          if (catalog.userData) catalog.userData.sfDespawnNoted = true;
        } else {
          releaseWarmTreeResidency(catalog, 'roster-part-catalog-released');
          if (!disposePreparedAuthoredBoundary(catalog)) {
            if (!this._warmDisposeQueue) { this._warmDisposeQueue = []; this._warmDisposeHead = 0; }
            if (!catalogMounted && catalog.userData) catalog.userData.sfDespawnNoted = true;
            this._warmDisposeQueue.push(catalog);
          } else if (catalogMounted) {
            this._noteShadowMeshRemoved?.(catalog);
          }
        }
      } catch (error) {
        stormWarn('roster-part-catalog-release-failed', '[render] roster part catalog release failed', reason, error);
      }
    }
    for (const root of roots) {
      if (!root) continue;
      try {
        const wasMounted = !!root.parent;
        if (wasMounted) {
          root.parent.remove(root);
          // Queued corpses settle the tally from the teardown's own measured
          // walk; a contextLost corpse never queues, so it notes inline — and
          // flags the mesh so the drain can't double-count it.
          if (this._contextLost === true) {
            this._noteShadowMeshRemoved?.(root);
            if (root.userData) root.userData.sfDespawnNoted = true;
          }
        }
        // A lost context already owns those buffers: detach the root but never invoke the
        // old context's disposers (the same abandon contract the rest of teardown obeys).
        if (this._contextLost === true) continue;
        // Whole composed warm trees pace across the despawn drain's parked
        // per-corpse iterators instead of paying an atomic teardown inside the
        // run:ended emit — never-mounted roots ride the same lane with
        // sfDespawnNoted pre-stamped (no mount-time note to settle), so the
        // paced contract covers them instead of the inline O(subtree) walk.
        releaseWarmTreeResidency(root, `survival-roster-prewarm-released:${reason || 'released'}`);
        if (!disposePreparedAuthoredBoundary(root)) {
          if (!this._warmDisposeQueue) { this._warmDisposeQueue = []; this._warmDisposeHead = 0; }
          if (!wasMounted && root.userData) root.userData.sfDespawnNoted = true;
          this._warmDisposeQueue.push(root);
        } else if (wasMounted) {
          this._noteShadowMeshRemoved?.(root);
        }
      } catch (error) {
        stormWarn('survival-roster-prewarm-release-failed', '[render] survival roster prewarm release failed', reason, error);
      }
    }
  },
};
