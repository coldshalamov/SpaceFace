// Bindings shared by the renderer host and its arena and shadow methods.
import { noteLaneFault, serviceFaultEpoch } from '../core/warnDedup.js';
import {
  shadowCasterPolicyDirtySeq,
  stampShadowCasterPolicyLodLevel,
  syncShadowCasterPolicySteps,
} from './shadowCasterPolicy.js';
import { SECTOR_BY_ID } from '../data/sectors.js';

export const _shadowLocalXZ = { x: 0, z: 0 };

/** The sector record an arena-enter event paints from: the worker mirror when present,
 * otherwise the authored catalog. `world.sectors` is a throttled leaf, so an arena switch
 * can arrive before the mirror ships the arena's sector. */
export function arenaSectorForEntry(state, sectorId) {
  if (!sectorId) return null;
  return state?.world?.sectors?.[sectorId] || SECTOR_BY_ID.get(sectorId) || null;
}

export const SECTOR_KEY_OFFSET = { x: 60, y: 140, z: 40 };

// A lone unmeasured note inside the exact-count budget still must not pay an
// unbounded subtree walk — a spaced trickle of torn hulks would ride under
// the per-pass cap while paying O(hulk) twice per pass. Past the node cap
// the count defers to the paced recount, same legal-direction serve.
export const UNMEASURED_SHADOW_NOTE_NODE_MAX = 128;

// Cook drive guard: the cook's outer try only carries a finally, so a throwing
// stepped iterator used to reject the whole cook — muting every section after
// it with no log and landing the arrival meshless. A throwing step must close
// its iterator, log once, and degrade just its own section (sync twin where one
// exists, section-skip otherwise) instead of propagating.
export function closeCookStepsIter(iter) {
  try { if (iter && typeof iter.return === 'function') iter.return(); } catch (_) { /* cleanup-only */ }
}

// Advance one sector's work until the shared slice is spent. A cancelled
// enter can never resume into the replacement scene or invoke its fallback.
export function createSectorStepRunner(state, stale, pause, due = pause.due) {
  return async function run(lane, steps, sync, partial) {
    try {
      while (!stale()) {
        let step;
        try {
          step = steps.next();
        } catch (error) {
          closeCookStepsIter(steps);
          steps = null;
          if (stale()) break;
          noteLaneFault(state, lane);
          if (!sync) {
            laneWarn(state, lane, '[render] keeping the previous opening plan', error);
            return partial;
          }
          laneWarn(state, lane, '[render] sliced work failed, retrying synchronously', error);
          try { return sync(); }
          catch (cause) {
            stormWarn('cook-sync:' + lane, '[render] keeping partial result for ' + lane, cause);
            return partial;
          }
        }
        if (step.done) {
          steps = null;
          return step.value;
        }
        if ((!due || due()) && !stale()) await pause(true);
      }
    } finally {
      if (steps) closeCookStepsIter(steps);
    }
  };
}

// Per-lane fault rollup on state.render — O(1) at fault time only. A lane that
// parks and degrades for N epochs is otherwise invisible to diagnostics (frame
// counters only cover whole-frame kills); the rollup keeps it observable.


// Console warns are themselves presented-frame cost (allocation + devtools I/O
// inside the pass they measure) — under a persistent fault storm the unlatched
// warn is the amplifier. Cap verbatim warns per lane per service epoch; the
// stamped laneFaults counters keep full truth regardless.
const LANE_WARN_BUDGET_PER_EPOCH = 8;

// laneWarn's scope-less sibling for module-level helpers with no owner/state:
// per-site storm dedup — first warns verbatim, then a suppressed count
// re-summarized on a >=1 s heartbeat.
const _stormWarnLog = new Map();

export function stormWarn(site, ...args) {
  const now = (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now() : Date.now();
  let row = _stormWarnLog.get(site);
  if (!row) {
    if (_stormWarnLog.size >= 256) {
      // Evict the oldest row instead of clearing: a cap-hit clear() re-arms
      // every storming site's verbatim budget simultaneously — the biggest
      // burst lands exactly when the storm is worst — and erases each row's
      // accrued suppressed count before its heartbeat can report it.
      const oldest = _stormWarnLog.keys().next();
      if (!oldest.done) _stormWarnLog.delete(oldest.value);
    }
    row = { logged: 0, suppressed: 0, lastWarnAt: -Infinity, heartbeatMs: 1000 };
    _stormWarnLog.set(site, row);
  }
  // Quiet-gap heal, same contract laneWarn/warnDedup/busError carry: a site
  // silent for >60 s has recovered — its next faults earn a fresh verbatim
  // budget instead of inheriting a stale storm's suppression.
  if (row.lastWarnAt !== -Infinity && now - row.lastWarnAt > 60000) {
    row.logged = 0; row.suppressed = 0; row.heartbeatMs = 1000;
  }
  if (row.logged < LANE_WARN_BUDGET_PER_EPOCH) {
    row.logged += 1;
    row.lastWarnAt = now;
    console.warn(...args);
    return;
  }
  row.suppressed += 1;
  // Backing-off heartbeat (1 s doubling to a 30 s cap — the laneWarn shape)
  // so a sustained fault's true volume stays observable without a flat ~N
  // warns/s for the whole storm.
  if (now - row.lastWarnAt >= row.heartbeatMs) {
    row.lastWarnAt = now;
    row.heartbeatMs = Math.min(row.heartbeatMs * 2, 30000);
    console.warn(`[render] '${site}' faulted ${row.suppressed} more times; latest:`, ...args);
    row.suppressed = 0;
  }
}

export function laneWarn(owner, lane, ...args) {
  // Accepts an owner with .state (renderer/boundary) or a bare state object
  // (has .render) — the cook drives only hold the latter.
  const state = owner && (owner.state || (owner.render ? owner : null));
  const render = state && state.render;
  if (!render) { console.warn(...args); return; }
  const epoch = serviceFaultEpoch(state);
  const rollup = render.laneWarns || (render.laneWarns = {});
  const row = rollup[lane]
    || (rollup[lane] = { epoch: -1, warns: 0, suppressed: 0, summarized: false, lastWarnAt: -Infinity, heartbeatMs: 1000 });
  if (row.epoch !== epoch) {
    row.epoch = epoch; row.warns = 0; row.suppressed = 0; row.summarized = false; row.heartbeatMs = 1000;
  }
  const warnNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now() : Date.now();
  // Quiet-gap heal, same contract warnDedup/busError carry: a lane silent for
  // >60 s has recovered — its next faults earn a fresh verbatim budget instead
  // of inheriting a stale epoch's suppression.
  if (row.lastWarnAt !== -Infinity && warnNow - row.lastWarnAt > 60000) {
    row.warns = 0; row.suppressed = 0; row.summarized = false; row.heartbeatMs = 1000;
  }
  row.warns += 1;
  if (row.warns <= LANE_WARN_BUDGET_PER_EPOCH) { row.lastWarnAt = warnNow; console.warn(...args); return; }
  row.suppressed += 1;
  if (!row.summarized) {
    row.summarized = true;
    row.lastWarnAt = warnNow;
    console.warn(`[render] '${lane}' faulted ${row.warns} times this epoch;`
      + ' suppressing further lane warns until the epoch flips');
    return;
  }
  // stormWarn's heartbeat shape: suppressed counts re-surface at a backing-off
  // cadence (1 s doubling to a 30 s cap, reset on epoch flip — the shape
  // tryPresentedCall's retryAt already uses) so a sustained fault's true volume
  // stays observable without paying a flat ~N warns/s for the whole storm.
  if (warnNow - row.lastWarnAt >= row.heartbeatMs) {
    row.lastWarnAt = warnNow;
    row.heartbeatMs = Math.min(row.heartbeatMs * 2, 30000);
    console.warn(`[render] '${lane}' faulted ${row.suppressed} more times; latest:`, ...args);
    row.suppressed = 0;
  }
}

// Marker stamped on a root whose dirty flag is our own post-withhold invalidation —
// the arm's identical-opts restore needs the dirty, but a queued clean root must not
// re-pay the signature collect every presented frame until its arm lands.
export const STAGE_SELF_DIRTY_KEY = '__spacefaceDepthStageSelfDirty';

// The census epoch under which the root's withhold/collect bookkeeping was last
// asserted. Stamped everywhere STAGE_SELF_DIRTY_KEY lands: a light-census flip
// kills every sfDepthMark in the scene, and a clean band-1 root (stampedSeq ==
// dirtySeq, not queued) otherwise never re-opens collectGate — its dead-marked
// casters would keep castShadow=true and link the novel-sig depth variant
// inside the next presented shadow refresh.
export const STAGE_COLLECT_EPOCH_KEY = '__spacefaceDepthCollectEpoch';

// The walk itself is also bounded — the root cap can't see a single fat
// subtree, so all collects in a pass share this node budget; a subtree that
// outruns it aborts and over-covers the same way.
export const SHADOW_DEPTH_PASS_NODE_CAP = 4096;

// Stepped policy-sync lane: a parked iterator per root lets a fat subtree's
// flag rewrite pace across presented beats instead of landing as one atomic
// leg (the apply is already per-node atomic, so a mid-walk suspend is safe —
// the policy state's dirty latch holds until the walk's own finish). Options
// bake at mint; a call under different options abandons the parked walk and
// re-collects, matching the sync path's always-fresh traverse. Returns
// true/false like the sync twin, or null while the walk stays parked.
// A persistently faulting root otherwise re-mints a fresh iterator on every
// pass the wallet admits — mint + partial-walk spend forever, plus starvation
// pressure on legitimate evals. ≥3 faults per epoch parks the root behind a
// jittered deferral serving the no-change verdict.
function notePolicyRootFault(owner, root, err) {
  const epoch = serviceFaultEpoch(owner.state);
  const map = owner._policyRootFaults || (owner._policyRootFaults = new Map());
  let rec = map.get(root);
  if (!rec || rec.epoch !== epoch) {
    rec = { epoch, faults: 0, deferUntil: 0, deferrals: 0, dirtySeq: -1 };
    map.set(root, rec);
  }
  rec.faults += 1;
  // Stamp the root's mutation generation at fault time: the park gate only
  // honours the deferral while the tree is still in the state it faulted
  // under, so ANY invalidateShadowCasterPolicy caller — renderer wrapper or
  // the partsLibrary authored-swap sites that bypass it — un-latches via the
  // dirtySeq bump without touching the rec. The escalation ladder
  // (faults/deferrals) survives: a genuinely-broken root re-dirtied by churn
  // keeps decaying instead of re-faulting at the fresh cadence forever.
  rec.dirtySeq = shadowCasterPolicyDirtySeq(root);
  if (rec.faults >= 3 && rec.deferUntil <= (owner._viewSyncSeq || 0)) {
    // Back off per heal→refault cycle: a persistently bad root was re-faulting
    // every ~0.5-1.5 s forever (each retry mints a walk + a whole-scene
    // stepped recount). Doubling per deferral preserves healing while the
    // drip decays to one retry per ~30 s.
    rec.deferrals += 1;
    const base = 30 + ((rec.faults * 7) % 60);
    rec.deferUntil = (owner._viewSyncSeq || 0) + Math.min(2048, base * (1 << (rec.deferrals - 1)));
    noteLaneFault(owner.state, 'shadowPolicyRoot');
    laneWarn(owner, 'shadowPolicyRoot',
      `[render] shadow policy root faulted x${rec.faults}; serving no-change while deferred`, err);
  }
}

export function driveShadowPolicySteps(owner, root, walkRoot, lodLevel, opts, deadlineFn) {
  const parkedMap = owner._policyStepsParked || (owner._policyStepsParked = new Map());
  const faultRec = owner._policyRootFaults && owner._policyRootFaults.get(root);
  // Parked only while ALL of: same fault epoch (a cross-epoch rec minted by a
  // prior enter can't hold the root), the deferral is still owed, and the
  // root's mutation generation hasn't advanced since the fault — any
  // invalidate, whoever called it, un-latches.
  if (faultRec
      && faultRec.epoch === serviceFaultEpoch(owner.state)
      && faultRec.deferUntil > (owner._viewSyncSeq || 0)
      && faultRec.dirtySeq === shadowCasterPolicyDirtySeq(root)) return false;
  let slot = parkedMap.get(root);
  // The sig names only verdict-changing terms: lodLevel feeds no per-node
  // verdict (the walker's visit never reads it), so a mid-walk LOD flip
  // resumes identical work instead of abandoning it.
  const sig = `${opts && opts.allowCast === false ? 0 : 1}|${walkRoot === root ? 1 : 0}`;
  let carriedDelta = 0;
  if (slot && slot.sig !== sig) {
    // An abandoned walk's applied prefix stays on the meshes — its receiver
    // flips never reach a finish, so carry the delta onto the reminted walk.
    carriedDelta = (slot.carriedDelta | 0)
      + (slot.out ? (slot.out.receiverDelta | 0) : 0);
    parkedMap.delete(root);
    slot = null;
  }
  if (!slot) {
    const out = { receiverDelta: 0 };
    try {
      slot = {
        iter: syncShadowCasterPolicySteps(walkRoot, lodLevel, { ...opts, out }),
        out,
        sig,
        carriedDelta,
      };
    } catch (mintError) {
      notePolicyRootFault(owner, root, mintError);
      laneWarn(owner, 'shadowPolicyRoot',
        '[render] shadow policy steps mint failed; root stays dirty for the next eval', mintError);
      return null;
    }
    parkedMap.set(root, slot);
  }
  for (;;) {
    let step;
    try {
      step = slot.iter.next();
    } catch (driveError) {
      // Drop the parked slot so the next eval re-mints fresh — a dead iter
      // would read done and stamp a verdict + LOD level over a half-applied
      // walk while clearing the root's dirty latch. The walk's applied prefix
      // (nodes already flipped, their receiver delta folded into slot.out)
      // never reaches a finish, so arm the dirty flag: the receiver tally's
      // conservative recount re-measures instead of trusting the dropped delta.
      parkedMap.delete(root);
      if (owner) owner._shadowReceiversDirty = true;
      notePolicyRootFault(owner, root, driveError);
      laneWarn(owner, 'shadowPolicyRoot',
        '[render] shadow policy steps drive failed; root stays dirty for the next eval', driveError);
      return null;
    }
    if (step.done) {
      parkedMap.delete(root);
      // A completed walk records the drive's live LOD — the level minted with
      // the iterator may be stale after mid-walk LOD churn.
      stampShadowCasterPolicyLodLevel(root, lodLevel);
      if (opts.out && typeof opts.out === 'object') {
        opts.out.receiverDelta = slot.out.receiverDelta + (slot.carriedDelta | 0);
        if (slot.out.preReceiverCount !== undefined) {
          opts.out.preReceiverCount = slot.out.preReceiverCount;
        }
      }
      return step.value === true;
    }
    if (typeof deadlineFn === 'function' && deadlineFn() === true) return null;
  }
}
