// Shadow camera, caster policy, light census and receiver tracking. Installed on render.
import { noteLaneFault } from '../core/warnDedup.js';
import * as THREE from 'three';
import { liveShadowCastRadius } from './runtime/residencyAdmissionQueries.js';
import {
  allowRealtimeShadowCast,
  invalidateShadowCasterPolicy,
  shadowCasterPolicyNeedsSync,
  shadowCasterPolicyDirtySeq,
  SHADOW_MAP_SIZE,
  SHADOW_ORTHO_EXTENT,
  shadowCastAxisDistance,
  shadowCasterBand,
  shadowTexelWorldSize,
  syncShadowCasterPolicy,
} from './shadowCasterPolicy.js';
import { prepareNocturneShadowCamera } from './nocturne/shadows.js';
import { FOUNDRY_LIGHT } from '../data/lookMoods.js';
import { countShadowReceivers } from './shadowReceiverTally.js';
import {
  casterDepthMarkCurrent,
  collectPotentialShadowCastSubjectsSteps,
  collectUnstagedShadowCastersFlag,
  lightCensusSignature,
  lightCensusSignatureSteps,
  noteShadowCensusLightMutation,
  shadowCensusEpoch,
  isUnstagedCollectOverCover,
} from './residencyManager.js';
import {
  forcedFrameSpend,
  FORCED_FRAME_BUDGET_MS,
  noteForcedFrameSpend,
  notePacedFrameSpend,
  pacedFrameSpend,
  paceEpochNow,
  PACED_FRAME_BUDGET_MS,
} from './decodeTasks.js';
import {
  _shadowLocalXZ,
  SECTOR_KEY_OFFSET,
  UNMEASURED_SHADOW_NOTE_NODE_MAX,
  closeCookStepsIter,
  laneWarn,
  STAGE_SELF_DIRTY_KEY,
  STAGE_COLLECT_EPOCH_KEY,
  SHADOW_DEPTH_PASS_NODE_CAP,
  driveShadowPolicySteps,
} from './rendererShared.js';

const _allowCastScratch = {
  isPlayer: false,
  lodLevel: 'lod0',
  distanceSq: 0,
  axisDistance: 0,
  castRadius: 0,
  castBand: null,
};

// The first few unmeasured notes per view-sync pass keep exact counting — a
// lone LOD swap (one removed + one added) never pays a scene recount. Past the
// cap the tally marks dirty instead: every _shadowReceiverCount consumer is
// boolean (>0) and the paced recount re-measures scene truth, so the deferred
// serve errs conservative-on — exactly the churn-frame brick class the tally
// exists to prevent.
const UNMEASURED_SHADOW_NOTE_EXACT_PER_PASS = 2;

// One collect is one subtree walk — a mass ortho-entry or packaged burst can
// re-dirty tens of roots in a single entity-view pass and pay one walk each
// inside the presented frame. Past the cap the sync over-covers: withhold the
// whole subtree via allowCast:false (the same band-0 stamp queued parked roots
// carry, free to re-stamp while dirty) and let the arm's own collect re-derive
// the genuinely-unstaged set behind the frame.
const SHADOW_DEPTH_PASS_COLLECT_CAP = 8;

// Whole-root flag traverses stack per dirty root in the view pass: a
// packaged-swap burst (split debris, mount chains, rebuild bridges) leaves K
// roots dirty after their scoped graft syncs, and every one re-paid the whole
// traverse in the same presented frame. Past the cap the sync defers a pass —
// the root stays dirty and re-enters; only unscoped syncs count since a scoped
// graft traverse is already narrowed to the added subtree.
const SHADOW_ROOT_SYNC_PASS_CAP = 8;

// Pass-level wall budget shared by every stepped policy sync in one presented
// pass (resumes included) — roots beyond the budget stay dirty and resume
// under the next pass's wallet.
const SHADOW_POLICY_PASS_MS = 4;

export const rendererShadows = {
  // Center the key light and its shadow camera on the player, preserving the rig's direction
  // as the origin translates so shadows stay in the local frustum.
  _updateShadowFollow(commit = true) {
    if (!this._keyLight) return false;
    if (!this.renderer.shadowMap || !this.renderer.shadowMap.enabled) return false;
    const p = this.state.playerId ? (this.state.entities && this.state.entities.get(this.state.playerId)) : null;
    let px = 0;
    let pz = 0;
    const focus = this._foundrySet?.center || p?.pos;
    if (focus && this._frameMembrane) {
      const local = this._frameMembrane.toLocal(focus, _shadowLocalXZ);
      px = local.x;
      pz = local.z;
    }
    const rig = this._sectorPaletteRig;
    const off = rig?.lookKeyOffset || this._keyLightOffset || rig?.keyOffset || SECTOR_KEY_OFFSET;
    const { x: ox, y: oy, z: oz } = off;
    const texel = shadowTexelWorldSize(
      this._shadowOrthoExtent,
      this._keyLight.shadow?.mapSize?.x,
    );
    // Snap the follow point on the shadow camera's own lattice, not world XZ: the key light is
    // angled, so an axis-aligned world snap leaves the camera's u/v coordinates drifting under a
    // smooth pan and depth texels crawl across hulls. All THREE camera-space coords are snapped
    // (u, v, and the look-axis w) so the follow point is a fixed lattice cell — sub-cell player
    // motion moves nothing at all, and a crossing steps exactly one texel in camera space.
    const oLen = Math.hypot(ox, oy, oz) || 1;
    const zx = ox / oLen;
    const zy = oy / oLen;
    const zz = oz / oLen;
    const xLen = Math.hypot(zz, zx) || 1e-6;
    const xx = zz / xLen;
    const xz = -zx / xLen;
    const yx = zy * xz;
    const yy = zz * xx - zx * xz;
    const yz = -zy * xx;
    const uq = Math.round((px * xx + pz * xz) / texel);
    const vq = Math.round((px * yx + pz * yz) / texel);
    const wq = Math.round((px * zx + pz * zz) / texel);
    // The key is the lattice CELL, not the reconstructed point: rebuilding F' reintroduces ~1e-14
    // float noise between identical cells, which would read as a move and re-fire the depth pass.
    // Numeric fields, not a template string — this ran once per frame and allocated every time.
    const du = uq * texel - (px * xx + pz * xz);
    const dv = vq * texel - (px * yx + pz * yz);
    const dw = wq * texel - (px * zx + pz * zz);
    const fx = px + xx * du + yx * dv + zx * dw;
    const fy = yy * dv + zy * dw;
    const fz = pz + xz * du + yz * dv + zz * dw;
    if (this._shadowFollowKeyU === uq && this._shadowFollowKeyV === vq && this._shadowFollowKeyW === wq
        && this._shadowFollowKeyOX === ox && this._shadowFollowKeyOY === oy
        && this._shadowFollowKeyOZ === oz) return false;
    if (commit !== true) return true;
    this._shadowFollowKeyU = uq;
    this._shadowFollowKeyV = vq;
    this._shadowFollowKeyW = wq;
    this._shadowFollowKeyOX = ox;
    this._shadowFollowKeyOY = oy;
    this._shadowFollowKeyOZ = oz;
    this._keyLight.position.set(fx + ox, fy + oy, fz + oz);
    this._keyLight.target.position.set(fx, fy, fz);
    return true;
  },

  /**
   * Local directional shadow-map membership for one ship/station root. Shadows stay enabled
   * globally; only casters outside the local ortho / low LOD drop out of the depth pass.
   */
  _shadowPolicyOptions(entity, mesh) {
    // Retained scratch: syncEntityViews calls this per ship/station root per frame, and
    // syncShadowCasterPolicy reads allowCast synchronously — nothing retains the object.
    const out = this._shadowPolicyScratch || (this._shadowPolicyScratch = { allowCast: true });
    out.allowCast = true;
    const lodLevel = mesh && mesh.userData && mesh.userData.lod
      ? mesh.userData.lod.level
      : 'lod0';
    if (!entity) return out;
    if (entity.id === this.state.playerId) return out;
    // Player frame-local XZ is computed once per syncEntityViews pass; the build-queue and
    // authored-swap callers outside that pass fall back to resolving it here.
    let playerLocalX = 0;
    let playerLocalZ = 0;
    if (this._framePlayerLocalValid === true) {
      playerLocalX = this._framePlayerLocalX;
      playerLocalZ = this._framePlayerLocalZ;
    } else {
      const player = this.state.playerId
        ? (this.state.entities && this.state.entities.get(this.state.playerId))
        : null;
      if (player && player.pos && this._frameMembrane) {
        const local = this._frameMembrane.toLocal(player.pos, _shadowLocalXZ);
        playerLocalX = local.x;
        playerLocalZ = local.z;
      }
    }
    const axisDistance = shadowCastAxisDistance(
      mesh && mesh.position,
      playerLocalX,
      playerLocalZ,
    );
    const castRadius = Number.isFinite(this._frameShadowCastRadius)
      ? this._frameShadowCastRadius
      : liveShadowCastRadius(this.state);
    _allowCastScratch.isPlayer = false;
    _allowCastScratch.lodLevel = lodLevel;
    _allowCastScratch.distanceSq = 0;
    _allowCastScratch.axisDistance = axisDistance;
    _allowCastScratch.castRadius = castRadius;
    // The root's last applied cast band is the hysteresis input: inside the ±10 WU deadband the
    // previous decision stands instead of re-traversing the root every boundary crossing.
    _allowCastScratch.castBand = shadowCasterBand(mesh);
    out.allowCast = allowRealtimeShadowCast(_allowCastScratch);
    return out;
  },

  /**
   * Policy sync + promotion hook: when a root's cast membership flips on (ortho entry or a
   * mount-time pass landing inside it), its depth variant must link somewhere other than the
   * live shadow pass — a post-release joiner's ortho entry used to link it inside the first
   * presented shadow refresh. Queue a deferred micro-stage; the signature gate keeps it to
   * only roots with genuinely unlinked variants. A band promotion whose depth
   * signature was never staged must NOT flip castShadow inside this frame — the
   * flip re-mints the shadow pose and the same frame's dirty refresh would draw
   * the unlinked variant live (the stage resolves only after the next present, so
   * it cannot beat that draw). Withhold the cast flag until the stage marks the
   * signature; the stage's completion re-sync restores the live policy. Gated on
   * `shadowCasterBand(root) !== 1` — the promotion class — so same-band per-frame
   * syncs never pay the signature walk.
   */
  // Every hierarchy/material invalidation the renderer drives also un-latches the
  // root's fault park: the dirtySeq bump IS explicit evidence the tree changed, so a
  // rec serving stale no-change from a transient mid-rebind fault must clear — the
  // next eval retries for real instead of sitting out the deferral. The rec itself
  // survives: faults/deferrals carry the heal→refault escalation a genuinely-broken
  // root needs (the dirtySeq-cover in driveShadowPolicySteps un-latches for the
  // invalidate callers that never reach this wrapper — e.g. partsLibrary's authored
  // swap sites — so the clear here is belt, not the load-bearing mechanism).
  _invalidateShadowPolicy(root) {
    const invalidated = invalidateShadowCasterPolicy(root);
    const faultRec = this._policyRootFaults && this._policyRootFaults.get(root);
    if (faultRec) faultRec.deferUntil = 0;
    return invalidated;
  },

  _syncShadowCasterPolicyChecked(root, lodLevel, entity, extra = null) {
    // A remounted mid-teardown despawn corpse carries partially-written
    // castShadow flags (disposeObjectNode clears them per visited node) that
    // the dirtySeq early-outs below would wrongly skip — force one re-traverse.
    if (root && root.userData && root.userData.sfDespawnPartialTeardown === true) {
      delete root.userData.sfDespawnPartialTeardown;
      this._invalidateShadowPolicy(root);
      // A mid-teardown light drop never reached the census mutation hook —
      // re-mint the lightSig memo unconditionally on remount so the remounted
      // tree's lights can't serve a stale signature.
      noteShadowCensusLightMutation();
    }
    const opts = this._shadowPolicyOptions(entity, root);
    // A packaged mount passes syncScope=addedSubtree: the flag traverse and the
    // unstaged collect cover only the new subtree (the rest of the root carries
    // flags its own mount already minted), while every bookkeeping structure —
    // parked/queued/withheld sets, dirtySeq stamps — stays keyed by the entity
    // root so the arm's restores and the ordinary sync cadence still converge.
    const syncScope = extra && extra.syncScope ? extra.syncScope : root;
    const scopedSync = syncScope !== root;
    const band = shadowCasterBand(root);
    const dirtySeq = shadowCasterPolicyDirtySeq(root);
    const parkedMap = this._parkedDepthStageRoots;
    const parkedEntry = parkedMap ? parkedMap.get(root) : undefined;
    const parked = !!(parkedMap && parkedMap.has(root));
    // The recheck cadence ticks before the release chain so the census compare
    // below only runs on its ticks — a lightSig-carrying park evaluated every
    // presented frame would otherwise re-mint a whole-scene light census walk
    // per frame (the memo's seq key refreshes once a frame by design).
    let parkedRecheck = false;
    if (parked && parkedEntry) {
      parkedEntry.recheck = (parkedEntry.recheck || 0) - 1;
      if (parkedEntry.recheck <= 0) {
        // Re-arm on a per-stamp counter — size%32 reads identically for every
        // root expiring in one pass, which re-synchronized the cohort it was
        // meant to stagger. The cadence re-derives the mint formula's terms:
        // the earned cycles backoff keeps escalating for chronic parks, and
        // the ortho-adjacency halving tracks the live position — a minted
        // glass-adjacent root that drifted far stops paying the 2x burn, and
        // vice versa. The cadence is a best-effort backstop for silent
        // drawability flips, not a correctness deadline.
        this._parkedRecheckStamp = (this._parkedRecheckStamp | 0) + 1;
        const recheckCycles = ((root.userData && root.userData.sfDepthUndrawableCycles) | 0) || 1;
        const recheckGlassAdj = root.position
          && shadowCastAxisDistance(root.position,
            this._framePlayerLocalX || 0, this._framePlayerLocalZ || 0)
            <= ((this._shadowOrthoExtent || 1) / 2);
        parkedEntry.recheck = Math.ceil((96 + (this._parkedRecheckStamp % 32))
          * Math.min(8, 1 << (recheckCycles - 1)) * (recheckGlassAdj ? 0.5 : 1));
        parkedRecheck = true;
      }
    }
    // A genuine re-dirty on a parked root (mesh attach, packaged swap, pool
    // reuse) must reach the collect — the park stored this generation for
    // exactly that compare. Parked roots stamp castBand=0 on their next sync,
    // so without this early unpark the band!==1 collect gate can never open
    // and a re-dirtied parked root would wedge withheld forever.
    // A narrowed collect only covers syncScope — releasing the park here would
    // restore cast flags on withheld meshes the walk never visited.
    let parkedRelease = false;
    // Drift releases (light census re-sign, ortho cell move) differ from the
    // dirtySeq release: under a new census every mark is stale, so the park's
    // casters must re-collect now — restoring live cast flags on unlinked depth
    // variants would link them inside the next presented shadow refresh.
    let parkedReleaseOnDrift = false;
    // The verdict-release classes (drift, band flip) carry the park's earned
    // depthNodeScale into the re-collect — a bare re-dirt does not: a mass
    // dirtySeq release would otherwise mint a private ≤32768-node wallet per
    // root and stack 8×32k atomic visits inside one pass.
    let parkedReleaseScaled = false;
    // A pending stepped mint serves the DEAD epoch's sig — any park-side
    // compare against it is decided against a light set the frame never had.
    // Both consults below hold while the mint is in flight: an unprovable
    // park is just kept (fail-closed direction — transient shadow loss beats
    // releasing withheld bookkeeping mid-window).
    const parkedServeFresh = !!(this._shadowCensusMemo
      && this._shadowCensusMemo.epoch === shadowCensusEpoch()
      && !this._shadowCensusMemo.pendingIter);
    // A null lightSig stamp is the unsigned direction, not a verdict — the
    // entry minted before the stepped census mint landed, so the drift clause
    // below can never fire for it. Re-consult the memo each eval: once a real
    // signature exists the entry re-keys and drift-compares normally.
    if (parkedEntry && parkedEntry.lightSig == null) {
      const liveParkedSig = parkedServeFresh ? this._shadowCensusForFrame() : null;
      if (liveParkedSig != null) {
        if (parkedEntry.lightSigEpoch !== shadowCensusEpoch()) {
          // The unsigned window spanned a real census flip: re-keying to the
          // live epoch would stamp this park "evaluated under" a light set its
          // withheld casters never saw, and the drift clause below could never
          // fire (sig AND epoch would both already match). Release instead —
          // the re-collect re-verifies under the live census.
          parkedRelease = parkedReleaseOnDrift = parkedReleaseScaled = true;
        } else {
          parkedEntry.lightSig = liveParkedSig;
          // The served sig's real epoch: a pending stepped mint still serves
          // the previous epoch's sig — stamping the live epoch would pair an
          // E-1 sig with 'evaluated under E' and hide the drift the
          // release prefilter exists to catch.
          parkedEntry.lightSigEpoch = this._shadowCensusMemo
            ? this._shadowCensusMemo.epoch : shadowCensusEpoch();
        }
      }
    }
    if (scopedSync) {
      // Keep the park: only a whole-root collect may release it.
    } else if (parkedEntry && dirtySeq > parkedEntry.seq) parkedRelease = true;
    else if (parkedEntry && parkedEntry.lightSig != null
        && parkedEntry.lightSigEpoch !== shadowCensusEpoch()
        && parkedServeFresh && parkedEntry.lightSig !== this._shadowCensusForFrame()) {
      // The census epoch prefilter is O(1) — only a noted light mutation bumps
      // it, so quiet frames never compare the sig string. On a bump the
      // memoized sig compare decides cosmetic-vs-real drift and the release
      // fires on the very next eval instead of waiting out the recheck tick.
      parkedRelease = parkedReleaseOnDrift = parkedReleaseScaled = true;
    } else if (parkedEntry && parkedEntry.oqX != null && this._keyLight && this._keyLight.target) {
      const cell = (this._shadowOrthoExtent || 1) / 2;
      const t = this._keyLight.target.position;
      if (Math.round(t.x / cell) !== parkedEntry.oqX
          || Math.round(t.z / cell) !== parkedEntry.oqZ) {
        parkedRelease = parkedReleaseOnDrift = parkedReleaseScaled = true;
      }
    } else if (parkedEntry && parkedEntry.denied === true && opts.allowCast === true
        && parkedEntry.deniedAllowCast !== true) {
      // A denied root that turned castable — entity motion inside the cast
      // radius, a plain-LOD level flip, a drawability repair on a withheld
      // member — changes no release term the park stores, so it would wait
      // out the recheck backstop. Plain release (not onDrift): the collect
      // re-verifies drawability under the live census and simply re-parks
      // with cycles+1 if the verdict stands. The deniedAllowCast stamp keeps
      // mint-time-castable parks out of this clause — they were already
      // castable when denied, so every eval would fire it tautologically and
      // pay an uncapped atomic withhold traverse per drain cycle; they exit
      // via the arm's empty re-collect release or the recheck instead.
      parkedRelease = true;
    } else if (parkedEntry && parkedEntry.castBand != null
        && shadowCasterBand(root) !== parkedEntry.castBand) {
      // A cast-band regime flip touches none of the park's stored terms —
      // a root parked under one band would keep serving that verdict under
      // the other until the recheck backstop. Plain release: the collect
      // re-verifies under the live band and re-parks if it stands.
      parkedRelease = parkedReleaseScaled = true;
    }
    if (parkedRelease && parkedReleaseOnDrift && opts.allowCast === false) {
      // Out-of-ortho drift has no promotable follow-on — the withheld subtree
      // is already cold and outside the draw volume. Keep the park (and the
      // escalation it earned) instead of deleting it and paying an exempt
      // whole-subtree traverse; re-key the record to the live census/cell so
      // the release doesn't re-evaluate every sync — a drift back inside the
      // ortho releases and re-collects normally.
      parkedEntry.seq = dirtySeq;
      parkedEntry.lightSig = this._shadowCensusForFrame();
      parkedEntry.lightSigEpoch = this._shadowCensusMemo
        ? this._shadowCensusMemo.epoch : shadowCensusEpoch();
      parkedEntry.castBand = shadowCasterBand(root);
      if (this._keyLight && this._keyLight.target) {
        const cell = (this._shadowOrthoExtent || 1) / 2;
        const target = this._keyLight.target.position;
        parkedEntry.oqX = Math.round(target.x / cell);
        parkedEntry.oqZ = Math.round(target.z / cell);
      }
      // Re-arm the recheck through the mint formula too: the kept entry's
      // armed cadence was minted under the position that parked it — a root
      // that drifted out of the ortho keeps burning the halved cadence only
      // if the cadence is never re-derived.
      this._parkedRecheckStamp = (this._parkedRecheckStamp | 0) + 1;
      const rekeyCycles = ((root.userData && root.userData.sfDepthUndrawableCycles) | 0) || 1;
      const rekeyGlassAdj = root.position
        && shadowCastAxisDistance(root.position,
          this._framePlayerLocalX || 0, this._framePlayerLocalZ || 0)
          <= ((this._shadowOrthoExtent || 1) / 2);
      parkedEntry.recheck = Math.ceil((96 + (this._parkedRecheckStamp % 32))
        * Math.min(8, 1 << (rekeyCycles - 1)) * (rekeyGlassAdj ? 0.5 : 1));
      // The keep verdict is the same denial the mint stamped — preserve the
      // release trigger for the next castable flip. Re-claimed under
      // allowCast === false, so the clause sees a genuine flip next eval.
      // Only a mint-time denial earns this — an over-cap park re-keyed here
      // would otherwise acquire a release trigger it never earned.
      if (parkedEntry.parkKind === 'denied') {
        parkedEntry.denied = true;
        parkedEntry.deniedAllowCast = false;
      }
      parkedRelease = parkedReleaseOnDrift = parkedReleaseScaled = false;
    }
    if (parkedRelease) {
      parkedMap.delete(root);
      if (this._withheldDepthCasters) this._withheldDepthCasters.delete(root);
      // sfDepthUndrawableCycles survives the release — it is the denial memory
      // the recheck escalation escalates on re-park. Only a re-collect that
      // proves the root drawable/empty (below) clears it.
    }
    // A released root no longer counts as queued-by-park: reading the stale
    // `parked` flag here keeps the band<1 collect gate closed on the very eval
    // the release fired, deferring the promised re-verify a full pass.
    const queued = !!(this._pendingDepthStageRoots && this._pendingDepthStageRoots.has(root))
      || (parked && !parkedRelease);
    const stampedSeq = (root.userData && typeof root.userData[STAGE_SELF_DIRTY_KEY] === 'number')
      ? root.userData[STAGE_SELF_DIRTY_KEY] : -1;
    // The census epoch the root's collect bookkeeping last proved under — a
    // novel census sig kills every sfDepthMark in the scene, and a CLEAN
    // band-1 root (stampedSeq == dirtySeq, not queued, no band flip) would
    // otherwise keep its dead-marked casters live into the next presented
    // refresh: the exact cold-link mass the staging machinery exists to
    // prevent. The clause opens only on a fresh serve — during pendingIter
    // there is no honest sig to prove against, so the root simply stays clean
    // one more eval.
    const stampedCollectEpoch = (root.userData
      && typeof root.userData[STAGE_COLLECT_EPOCH_KEY] === 'number')
      ? root.userData[STAGE_COLLECT_EPOCH_KEY] : -1;
    const censusEpochNow = shadowCensusEpoch();
    const censusFreshNow = !!(this._shadowCensusMemo
      && this._shadowCensusMemo.epoch === censusEpochNow
      && !this._shadowCensusMemo.pendingIter);
    const cleanRootCensusDrift = band === 1 && !queued
      && stampedCollectEpoch !== censusEpochNow && censusFreshNow;
    // The stamp records the invalidation generation our own bookkeeping produced —
    // a genuine re-dirty landing while the root waits queued bumps the generation
    // past the stamp, so the collect re-runs and the fresh meshes join the withhold.
    const selfDirty = stampedSeq >= 0 && dirtySeq === stampedSeq;
    // A parked root also re-collects on its recheck cadence above: drawability
    // flips that never invalidate the policy (visible toggle, LOD swap, drifting
    // inside the shadow ortho) otherwise keep its withheld casters dark
    // indefinitely.
    // The signature walk runs on first withhold only: a queued (or parked) band<1
    // root is already withheld whole-tree (its collect returns the identical unstaged
    // set every frame until the arm lands — pure burn), and a queued band-1 root
    // re-collects only on a genuine policy dirty, not our own post-withhold
    // invalidation. The collect is the flag twin — per-mesh mark tuples discriminate
    // staged-vs-unstaged with zero signature mints inside the presented frame.
    const collectGate = (opts.allowCast === true && this._shadowDepthEnabled()
        && this.renderer && this.scene && this._keyLight
        && (parkedRecheck || parkedReleaseOnDrift || parkedRelease || cleanRootCensusDrift
          || (band !== 1 ? !queued : (dirtySeq > stampedSeq && dirtySeq > 0))));
    // A completed band-zero walk already switched every caster off. Recollecting
    // its potential casters each frame was a second subtree walk even when
    // policy, LOD and cast band all matched. Pose dirtiness stays independent.
    if (!scopedSync && !collectGate && !queued && !parked && !extra?.preCountRoot
        && !this._policyStepsParked?.has(root) && !this._coverageCollectParked?.has(root)
        && !shadowCasterPolicyNeedsSync(root, lodLevel, opts)) return false;
    // Bound the collects one pass pays: a mass ortho-entry or packaged burst can
    // re-dirty tens of roots in one presented frame and each collect is a subtree
    // walk. Past the cap the root over-covers below instead of paying the walk.
    const collectSeq = this._viewSyncSeq || 0;
    if (this._depthCollectPassSeq !== collectSeq) {
      this._depthCollectPassSeq = collectSeq;
      this._depthCollectPassCount = 0;
      this._depthCollectNodesLeft = SHADOW_DEPTH_PASS_NODE_CAP;
      this._depthCollectScaledPassCount = 0;
      this._shadowRootSyncPassCount = 0;
      // One wall budget for the pass's whole policy lane: a fresh 4ms per root
      // would let mints plus parked resumes stack unbounded on one presented
      // frame. Spent roots stay parked — each call still makes ≥1 slice of
      // progress — and resume order is park order (the Map is insertion-ordered).
      this._policyPassDeadlineAt = (typeof performance !== 'undefined'
        && typeof performance.now === 'function' ? performance.now() : Date.now())
        + SHADOW_POLICY_PASS_MS;
    }
    let overCovered = collectGate
      && ((this._depthCollectPassCount | 0) >= SHADOW_DEPTH_PASS_COLLECT_CAP
        || (this._depthCollectNodesLeft | 0) <= 0);
    let unstaged = null;
    if (collectGate && !overCovered) {
      this._depthCollectPassCount = (this._depthCollectPassCount | 0) + 1;
      // A parked root's recheck (or release) earns the node budget its park
      // already earned — the shared base budget guarantees over-cover on every
      // scaled root, which re-queues and burns the abort cycle it just paid.
      // parkedEntry still references the released entry after the map delete,
      // so its scale carries into this eval's collect.
      const parkedScale = (parkedRecheck || (parkedRelease && parkedReleaseScaled)) && parkedEntry
        && (parkedEntry.depthNodeScale | 0) > 1
        ? parkedEntry.depthNodeScale : 0;
      // One scaled collect per pass: each parked scale mints a private wallet of
      // CAP×scale that never debits the shared ledger, so N lightSig/oq-keyed
      // releases in one pass would stack N private budgets atomically — the exact
      // storm the shared cap exists to prevent. Extras defer to the arm's paced
      // drain (the requeue carries the earned scale) as an ordinary over-cover.
      if (parkedScale > 0 && (this._depthCollectScaledPassCount | 0) >= 1) {
        overCovered = true;
      } else {
        if (parkedScale > 0) {
          this._depthCollectScaledPassCount = (this._depthCollectScaledPassCount | 0) + 1;
        }
        const nodeBudget = {
          remaining: parkedScale > 0
            ? SHADOW_DEPTH_PASS_NODE_CAP * parkedScale
            : (this._depthCollectNodesLeft | 0),
        };
        const collectMemo = this._shadowCensusMemo;
        const collectServeLive = !!(collectMemo
          && collectMemo.epoch === shadowCensusEpoch() && !collectMemo.pendingIter);
        // A stale serve classifies marks under the dead epoch — wrong in both
        // directions (false keep → cold link, false withhold → pop-out). Skip
        // the consult and leave `unstaged` unset: the dirty stamp below only
        // lands on a real evaluation, so the root re-proves under the live sig.
        const found = collectServeLive ? collectUnstagedShadowCastersFlag(
          [syncScope], this._shadowCensusForFrame(), nodeBudget, this.cam && this.cam.obj) : null;
        if (found === null) {
          // Unprovable this pass — unstaged stays null, dirty state preserved.
        } else {
          if (parkedScale <= 0) this._depthCollectNodesLeft = nodeBudget.remaining;
          if (isUnstagedCollectOverCover(found)) {
            // The walk outran the shared node budget mid-traverse — a partial set
            // can't be trusted, so over-cover exactly like the root-cap overflow.
            overCovered = true;
          } else {
            unstaged = found;
          }
        }
      }
    }
    // The collect evaluated this generation — stamp it even when empty so an
    // unstageable dirty (or a post-arm band-1 root) doesn't re-pay the whole-subtree
    // walk every frame. A later invalidate bumps past the stamp and recollects.
    // A narrowed collect only proved the scope: stamping the root's seq here
    // would claim a whole-root evaluation the walk never ran.
    if (!scopedSync && unstaged !== null && root.userData) {
      // A completed unscoped collect proves the root against the serve it ran under —
      // re-key the drift epoch at ANY band so a clean band<1 collect doesn't leave
      // stampedCollectEpoch at -1 and re-pay the whole-subtree walk on the next eval's
      // drift re-open. The self-dirty stamp stays band-1-only: a band<1 collect gated
      // on !queued never consulted the dirtySeq compare the stamp would claim to settle.
      root.userData[STAGE_COLLECT_EPOCH_KEY] = censusEpochNow;
      if (band === 1) root.userData[STAGE_SELF_DIRTY_KEY] = dirtySeq;
    }
    let syncOpts = opts;
    let withheldMeshes = null;
    if (unstaged && unstaged.length > 0) {
      // Promotions and in-band adds share the per-mesh withhold — only the genuinely
      // unstaged casters wait for the arm; staged siblings and the band stamp stay live.
      withheldMeshes = unstaged;
    } else if (!scopedSync && parked && unstaged !== null && unstaged.length === 0) {
      // A parked root's fresh re-collect came back empty — every caster is marked
      // (or gone), so the withheld set is stale. Release the park; the normal sync
      // below restores live cast flags under current policy.
      parkedMap.delete(root);
      if (this._withheldDepthCasters) this._withheldDepthCasters.delete(root);
      if (root.userData) delete root.userData.sfDepthUndrawableCycles;
    } else if (overCovered) {
      // Over the pass cap: withhold the whole subtree now. The stamped band-0 is
      // the same state queued parked roots carry — subsequent syncs early-out on
      // identical opts while the queued arm re-derives the genuinely-unstaged set
      // and its restore re-enables the staged remainder behind the frame.
      syncOpts = { ...opts, allowCast: false };
    } else if (band !== 1 && queued) {
      syncOpts = { ...opts, allowCast: false };
    } else if (band === 1 && selfDirty && queued && this._withheldDepthCasters) {
      const cached = this._withheldDepthCasters.get(root);
      if (cached) {
        // Policy state is already exactly what the first withhold left — the dirty bit
        // stays set so the arm's restore re-runs the full sync, but paying the O(subtree)
        // traverse here every frame was pure burn. Re-stamp the withheld flags only.
        // Soundness rests on every subtree attach/detach under this root bumping
        // dirtySeq through an invalidate seam (whole-ship LOD swapTo included) —
        // a silent attach would dodge the re-collect and cast with a stale set.
        for (const mesh of cached) {
          if (mesh) mesh.castShadow = false;
        }
        return false;
      }
      // The cache was consumed (a park release stripped it) or never minted — a
      // queued band-1 root's casters are by definition still unstaged, so it must
      // never reach the live sync below. Withhold again; the arm re-derives.
      syncOpts = { ...opts, allowCast: false };
    } else if (queued) {
      // Catch-all: a queued root with no withhold state still counts — queued
      // alone means its depth signatures were never marked, so a live restore
      // here would draw unlinked depth variants inside the presented refresh.
      syncOpts = { ...opts, allowCast: false };
    } else if (collectGate && !censusFreshNow) {
      // The collect consult was unprovable this pass — the census memo serves a
      // stale epoch while its stepped re-mint pends — and the root isn't already
      // withheld or queued. A live sync would re-enable cast flags on meshes
      // never marked under the new census: the presented-frame variant compile
      // the staging lane exists to kill. Withhold whole-subtree like the
      // unsigned-window admission twin; no dirty stamp lands (unstaged stays
      // null), so the root re-proves under the live sig next pass at no cost.
      syncOpts = { ...opts, allowCast: false };
    }
    // Over the whole-root traverse cap for this pass: skip only the traverse —
    // the withhold bookkeeping below still lands (deferred unstaged casters
    // must keep castShadow=false and queue for the arm, or the next pass's
    // collectGate would close on the stamp and restore live flags on unlinked
    // depth variants). The root stays dirty and re-enters next pass; a pass
    // needing no withhold simply pays its traverse a frame later. Verdict
    // traverses join the same cap: past it the root stays dirty and the verdict
    // re-mints next pass — a withhold's per-mesh flags and queue marks still
    // land below, so the deferral is fail-open (castShadow stays true on
    // already-staged rows a pass longer) rather than a cold-link exposure.
    // Scoped graft syncs stay uncapped (their walk is already narrowed to the
    // added subtree).
    // A pure drift release whose collect ran skips the policy traverse: the
    // parked subtree is already withheld cold, and the collect+withhold
    // bookkeeping above re-stamps whatever the new census changes — otherwise a
    // single census re-sign or ortho cell crossing pays N exempt whole-subtree
    // syncs inside one presented pass.
    const skipTraverseOnDrift = !scopedSync && parkedReleaseOnDrift === true && collectGate;
    // A suspended stepped walk owns this root until it finishes — resumes pass
    // the traverse cap (the minting pass already spent a slot on it) and the
    // defer gates: a parked walk frozen behind a cap that counts fresh
    // traverses would hold its half-applied flags indefinitely.
    const hadParkedWalk = !!(this._policyStepsParked && this._policyStepsParked.get(root));
    // A caller needing a synchronous out-param (preCountRoot) can't wait out a
    // cap: deferring it skips both lanes, and its swap seam pays the same
    // unbounded subtree count walk the cap exists to bound — pure inversion.
    const needsAtomicOut = !!(extra && extra.preCountRoot);
    // The walker's early-out makes a nothing-to-write call a no-op traverse —
    // it must not bill the cap (clean callers in slot order would otherwise
    // starve every late-slot dirty root) and it skips the stepped mint below
    // wholesale. needsAtomicOut stays forced: its caller needs the out-param
    // bookkeeping even when no flags change.
    const traverseWouldSync = needsAtomicOut
      || shadowCasterPolicyNeedsSync(root, lodLevel, syncOpts);
    // A withhold verdict may defer only when its unstaged casters already
    // carry flags — a deferred uncovered withhold leaves them casting through
    // the presented shadow refresh. withheldMeshes non-null means the subset
    // collect completed (flags land synchronously below); the withheld cache
    // proves a prior applied withhold's flags stand.
    const withholdCoverageKnown = syncOpts.allowCast !== false
      || withheldMeshes != null
      || !!(this._withheldDepthCasters && this._withheldDepthCasters.has(root));
    // An uncovered withhold used to pay the atomic whole-subtree verdict inside
    // this presented pass. A parked stepped collect derives the same
    // potential-caster set across beats instead; while it parks the flags hold
    // their last-known state (suppressed or previously-linked — both the safe
    // direction), so skipping the traverse is fail-closed, never fail-open.
    let coverageWalkInFlight = false;
    if (!scopedSync && !withholdCoverageKnown && syncOpts.allowCast === false) {
      const parkedCov = this._coverageCollectParked
        || (this._coverageCollectParked = new Map());
      let cov = parkedCov.get(root);
      const covSeq = shadowCasterPolicyDirtySeq(root);
      if (cov && cov.seq !== covSeq) {
        // Supersede-capped: a dirtySeq storm would livelock the walk (every
        // re-mint discards progress and coverageWalkInFlight pins forever —
        // the withhold would never land on a first-touch root). Past the cap
        // the walk re-keys and keeps its progress; the measured-but-stale
        // set still applies below and the deferred-gate recheck re-verifies
        // under the live seq. (The census epoch is deliberately NOT a key:
        // the candidate set is light-independent, so a bump only discards
        // progress.)
        if ((cov.superseded | 0) < 4) {
          cov.superseded = (cov.superseded | 0) + 1;
          if (typeof cov.iter.return === 'function') { try { cov.iter.return(); } catch (_) { /* discard */ } }
          parkedCov.delete(root);
          cov = undefined;
        } else {
          cov.seq = covSeq;
        }
      }
      const covResuming = cov != null;
      if (!cov) {
        cov = {
          iter: collectPotentialShadowCastSubjectsSteps([syncScope],
            { remaining: SHADOW_DEPTH_PASS_NODE_CAP * 8 }),
          seq: covSeq,
          superseded: 0,
        };
        parkedCov.set(root, cov);
      }
      const covNow = () => (typeof performance !== 'undefined'
        && typeof performance.now === 'function' ? performance.now() : Date.now());
      const covDeadline = this._policyPassDeadlineAt != null
        ? this._policyPassDeadlineAt : covNow() + SHADOW_POLICY_PASS_MS;
      // A parked resume on a spent wallet must still step: zero-slice evals would
      // pin coverageWalkInFlight forever under sustained saturation and hold an
      // uncovered withhold's flags stale (unstaged first-touch casters keep
      // castShadow=true → depth variants link inside the next presented refresh).
      // Bounded to ≤1 forced slice per pass via the mint starvation rotation
      // (class 'v') so a burst of parked collects can't stack slices.
      let covForceStep = false;
      if (covResuming && covNow() >= covDeadline) {
        if (this._policyMintStarvedSeq !== collectSeq || !this._policyMintStarvedClasses) {
          this._policyMintStarvedSeq = collectSeq;
          this._policyMintStarvedClasses = new Set();
        }
        const covFair = this._policyMintStarveFair
          || (this._policyMintStarveFair = new Map());
        let covClassFair = covFair.get('v');
        if (!covClassFair) {
          covClassFair = { winner: null, blocked: false };
          covFair.set('v', covClassFair);
        }
        if (!this._policyMintStarvedClasses.has('v')) {
          if (covClassFair.winner === root && covClassFair.blocked !== true) {
            covClassFair.blocked = true;
          } else {
            this._policyMintStarvedClasses.add('v');
            covForceStep = true;
            covClassFair.winner = root;
            covClassFair.blocked = false;
          }
        }
      }
      let covStep = null;
      let covAborted = false;
      let covSlices = 0;
      while (covNow() < covDeadline || (covForceStep && covSlices === 0)) {
        try {
          covStep = cov.iter.next();
        } catch (_) {
          covAborted = true;
          break;
        }
        covSlices += 1;
        if (!covStep || covStep.done) break;
      }
      if (covAborted) {
        // Budget abort: the parked walk is dead — fall through to the atomic
        // lane this eval exactly like the pre-stepped behavior, and re-mint
        // fresh next eval rather than resuming a thrown generator.
        parkedCov.delete(root);
      } else if (covStep && covStep.done === true) {
        parkedCov.delete(root);
        // Same unstaged filter collectUnstagedShadowCastersFlag applies: a
        // caster that can't mint a signature can't draw; a mark-current caster
        // isn't pending.
        const covCasting = Array.isArray(covStep.value) ? covStep.value : [];
        const covSig = this._shadowCensusForFrame();
        const covMemo = this._shadowCensusMemo;
        // Same stale-serve guard as the flag collects: classifying this walk's
        // casters under the dead epoch's sig is wrong both directions — treat
        // the completed walk as unprovable (walk re-mints next eval under the
        // live sig) instead of withholding or releasing on dead marks.
        const covServeLive = !!(covMemo
          && covMemo.epoch === shadowCensusEpoch() && !covMemo.pendingIter);
        const covCam = this.cam && this.cam.obj;
        const covUnstaged = [];
        for (const caster of covCasting) {
          if (!covServeLive) break;
          const covMaterials = Array.isArray(caster.material) ? caster.material : [caster.material];
          let covCapable = false;
          for (const material of covMaterials) {
            if (material && material.uuid && material.visible !== false) { covCapable = true; break; }
          }
          if (!covCapable) continue;
          if (!casterDepthMarkCurrent(caster, covSig, covCam)) covUnstaged.push(caster);
        }
        if (covUnstaged.length > 0) withheldMeshes = covUnstaged;
        else if (!covServeLive) coverageWalkInFlight = true;
      } else {
        coverageWalkInFlight = true;
      }
    }
    const traverseDeferred = traverseWouldSync
      && !scopedSync
      && !skipTraverseOnDrift
      && !hadParkedWalk
      && !needsAtomicOut
      && withholdCoverageKnown
      && (this._shadowRootSyncPassCount | 0) >= SHADOW_ROOT_SYNC_PASS_CAP;
    if (!scopedSync && !traverseDeferred && !coverageWalkInFlight && !skipTraverseOnDrift && !hadParkedWalk && traverseWouldSync) {
      this._shadowRootSyncPassCount = (this._shadowRootSyncPassCount | 0) + 1;
    }
    const receiverOut = { receiverDelta: 0 };
    let changed = false;
    if (!traverseDeferred && !coverageWalkInFlight && !skipTraverseOnDrift && traverseWouldSync) {
      if (!scopedSync && !needsAtomicOut) {
        // Whole-root verdicts ride the stepped lane — castable flips AND covered
        // withholds: a withhold reaching this gate has already suppressed its
        // unstaged subset synchronously via withheldMeshes (uncovered withholds
        // park under coverageWalkInFlight upstream and never arrive), so the
        // walk's remaining writes are band-0 stamps on mark-current rows —
        // deferral-safe across a suspend. The drive's sig keys allowCast, so a
        // pending castable walk on this root dies on the sig mismatch and folds
        // its applied prefix forward as carriedDelta — the stomp the atomic
        // bypass existed to prevent. A fat subtree's rewrite thus paces inside a
        // small wall budget per call instead of one atomic leg. A mid-walk
        // return (null→false here) leaves the policy dirty latch set — the root
        // re-enters and resumes next sync.
        const policyNow = () => (typeof performance !== 'undefined'
          && typeof performance.now === 'function' ? performance.now() : Date.now());
        const policyDeadlineAt = this._policyPassDeadlineAt != null
          ? this._policyPassDeadlineAt : policyNow() + SHADOW_POLICY_PASS_MS;
        // The mint gate's aging floor: one starvation slot per pass per caller
        // class — the first spent-wallet skip mints anyway, so sustained churn
        // ahead in id order can't defer a root indefinitely (a skipped root
        // does zero work per pass otherwise). The frame pass and the commit
        // paths (authored swap, prepared mount, packaged graft) each get their
        // own slot per seq: a commit-path call between passes can no longer
        // consume the frame's single forced mint. Bounded at ≤1 forced slice
        // per class per seq.
        const walletSpent = policyNow() >= policyDeadlineAt;
        let starvationSlot = false;
        if (this._policyMintStarvedSeq !== collectSeq || !this._policyMintStarvedClasses) {
          this._policyMintStarvedSeq = collectSeq;
          this._policyMintStarvedClasses = new Set();
        }
        const starvationClass = extra && extra.framePass === true ? 'f' : 'c';
        // Within a class the grant rotates: the previous winner parks once
        // before re-claiming, so the chronically-first dirty root in eval
        // order can't monopolize the slot under sustained wallet pressure —
        // a lone candidate still forces on alternating passes.
        const starveFair = this._policyMintStarveFair
          || (this._policyMintStarveFair = new Map());
        let classFair = starveFair.get(starvationClass);
        if (!classFair) {
          classFair = { winner: null, blocked: false };
          starveFair.set(starvationClass, classFair);
        }
        if (walletSpent && !hadParkedWalk && !this._policyMintStarvedClasses.has(starvationClass)) {
          if (classFair.winner === root && classFair.blocked !== true) {
            classFair.blocked = true;
          } else {
            this._policyMintStarvedClasses.add(starvationClass);
            starvationSlot = true;
            classFair.winner = root;
            classFair.blocked = false;
          }
        }
        if (!hadParkedWalk && walletSpent && !starvationSlot) {
          // A spent wallet parks fresh mints unpaid — the root stays dirty and
          // re-enters under next pass's wallet instead of paying slice-1 on a
          // dead clock. Parked resumes keep their min-1 slice below (the drive
          // steps before it checks).
        } else {
          const policyStartedAt = policyNow();
          changed = driveShadowPolicySteps(this, root, syncScope, lodLevel, {
            ...syncOpts,
            ...(extra || {}),
            // Same re-apply as the atomic lane — a caller's extras can never
            // re-open the cold depth-link seam a withhold verdict closes.
            ...(syncOpts.allowCast === false ? { allowCast: false } : {}),
            out: receiverOut,
          }, () => policyNow() >= policyDeadlineAt) === true;
          // The arm's restore leg debits this same ledger — the presented-pass
          // leg is unmetered otherwise and later slicers stack on a ~zero wallet.
          notePacedFrameSpend(policyNow() - policyStartedAt);
        }
      } else {
        // A withhold verdict (or scoped graft, or a sync-out-param caller)
        // out-ranks any parked castable walk: its atomic traverse writes
        // castShadow=false the resumed walk would later stomp, so the parked
        // iterator dies here. Its applied prefix's flips still count — the
        // atomic walk won't re-flip them — so carry its delta forward.
        let carriedDelta = 0;
        if (this._policyStepsParked) {
          const parked = this._policyStepsParked.get(root);
          if (parked) {
            carriedDelta = (parked.carriedDelta | 0)
              + (parked.out ? (parked.out.receiverDelta | 0) : 0);
          }
          this._policyStepsParked.delete(root);
        }
        // The atomic lane debits the same ledger the stepped lane does — an
        // unmetered verdict/graft burst would read ~zero spend to the sibling
        // slicers and stack behind a false wallet.
        const atomicStartedAt = (typeof performance !== 'undefined'
          && typeof performance.now === 'function' ? performance.now() : Date.now());
        changed = syncShadowCasterPolicy(
          syncScope, lodLevel, {
            ...syncOpts,
            ...(extra || {}),
            // A withhold verdict lands in syncOpts.allowCast=false — reapply it
            // after the extra spread so a caller's extras can never re-open the
            // cold depth-link seam this gate exists to keep closed.
            ...(syncOpts.allowCast === false ? { allowCast: false } : {}),
            out: receiverOut,
          });
        const atomicElapsed = (typeof performance !== 'undefined'
          && typeof performance.now === 'function' ? performance.now() : Date.now()) - atomicStartedAt;
        if (atomicElapsed > 0) notePacedFrameSpend(atomicElapsed);
        if (carriedDelta !== 0) receiverOut.receiverDelta += carriedDelta;
      }
    }
    if (withheldMeshes && withheldMeshes.length > 0) {
      for (const mesh of withheldMeshes) {
        if (mesh) mesh.castShadow = false;
      }
      const cache = this._withheldDepthCasters
        || (this._withheldDepthCasters = new Map());
      // withheldMeshes is always a freshly-verified unstaged set here — from the
      // whole-root collect or the coverage-path covUnstaged filter — so record
      // regardless of which collect minted it. Without the coverage-path write,
      // a queued coverage withhold re-mints a fresh parked collect every eval
      // (the arm's collect can never reuse the withheld set). A genuine
      // re-collect inside the queue window unions — the first withhold's meshes
      // still wait for the same arm.
      const withheldSet = cache.get(root);
      if (withheldSet) {
        for (const mesh of withheldMeshes) withheldSet.add(mesh);
      } else {
        cache.set(root, new Set(withheldMeshes));
      }
      // The arm's restore re-runs identical opts — re-dirty so its traverse can't
      // early-out on the state this sync just stamped, and stamp the generation so
      // only a *subsequent* invalidation re-collects. Under a narrowed scope the
      // rest of the root was never evaluated — skip the stamp so the next
      // whole-root sync still collects it.
      this._invalidateShadowPolicy(root);
      if (!scopedSync) {
        root.userData[STAGE_SELF_DIRTY_KEY] = shadowCasterPolicyDirtySeq(root);
        root.userData[STAGE_COLLECT_EPOCH_KEY] = shadowCensusEpoch();
      }
      // Fresh unstaged meshes — a parked root's park no longer describes it.
      if (parked && this._parkedDepthStageRoots) this._parkedDepthStageRoots.delete(root);
      this._queueShadowDepthStage(root, lodLevel, entity,
        parkedEntry && parkedEntry.depthNodeScale
          ? { depthNodeScale: parkedEntry.depthNodeScale } : null);
    }
    if (overCovered) {
      // Join the same drain the precise withhold rides — no per-mesh set: the
      // arm's collect derives it, and the restore's castBand 0→1 change means
      // its identical-opts traverse can't early-out (no invalidate needed).
      if (parked && this._parkedDepthStageRoots) this._parkedDepthStageRoots.delete(root);
      this._queueShadowDepthStage(root, lodLevel, entity,
        parkedEntry && parkedEntry.depthNodeScale
          ? { depthNodeScale: parkedEntry.depthNodeScale } : null);
    }
    // Callers settling the receiver tally need the traverse's own measured delta —
    // carry it on the result instead of a boolean so truthiness checks still work.
    return changed === true ? {
      changed: true,
      receiverDelta: receiverOut.receiverDelta,
      preReceiverCount: receiverOut.preReceiverCount,
    } : false;
  },

  // The live scene's light census, memoized per census epoch: every sanctioned
  // signature-term mutation (mount/teardown, castShadow config, fog) bumps
  // shadowCensusEpoch — signature fields are deliberately frozen post-mount
  // because any drift re-keys every lit program — so an unchanged epoch means
  // the rendered set is identical and the traverse only re-runs on real drift.
  _shadowCensusForFrame() {
    let memo = this._shadowCensusMemo;
    const scene = this.scene;
    const epoch = shadowCensusEpoch();
    if (memo && memo.scene === scene && memo.epoch === epoch && !memo.pendingIter) {
      return memo.sig;
    }
    if (!memo || memo.scene !== scene) {
      if (memo && memo.pendingIter && typeof memo.pendingIter.return === 'function') {
        try { memo.pendingIter.return(); } catch (_) { /* discard */ }
      }
      memo = this._shadowCensusMemo = { scene, sig: null, epoch, pendingIter: null, pendingEpoch: -1, superseded: 0, stormEpoch: -1 };
    }
    // The re-mint pays its whole-scene walk in small slices across caller
    // invocations (every site above reads this several times a presented pass)
    // while serving the last signature in flight — the epoch compare is
    // conservative direction: a stale sig reads identical-or-older, never
    // ahead. A mid-walk light mutation bumps the epoch, so the pending walk
    // abandons and re-mints rather than stamping a signature mixed across the
    // mutation. A sustained mutation storm would livelock that re-mint
    // (unbounded mint+discard per call): past the supersede cap the memo pins
    // the storming epoch and serves the last signature — already the
    // conservative direction — until a fresh bump re-arms the mint.
    if (!memo.pendingIter || memo.pendingEpoch !== epoch) {
      if (memo.stormEpoch !== -1 && memo.stormEpoch !== epoch) {
        // A pin names the epoch that earned it: across a real flip the fresh
        // epoch must get a mint attempt and re-earn a pin through new
        // supersedes — inheriting the supersede count would re-pin every
        // later epoch sight-unseen, so a quieted storm kept serving the stale
        // signature ~1 s+ with no mint ever tried for the new epoch.
        memo.stormEpoch = -1;
        memo.superseded = 0;
      }
      if (memo.pendingIter && typeof memo.pendingIter.return === 'function') {
        try { memo.pendingIter.return(); } catch (_) { /* discard */ }
        memo.pendingIter = null;
        memo.superseded = (memo.superseded | 0) + 1;
      }
      if (memo.stormEpoch === epoch) {
        // Bounded storm re-arm: a pinned epoch otherwise serves unsigned for
        // the rest of the sector — every flag consult withholding capable
        // casters plus the per-consult collect traverses the unsigned window
        // amplifies. One mint retry per ~1 s while pinned; a fresh supersede
        // storm re-keys the pin via the superseded cap.
        const stormNow = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        if (stormNow >= (memo.stormRetryAt || 0)) {
          memo.stormEpoch = -1;
          memo.superseded = 0;
        }
      }
      if (memo.stormEpoch !== epoch) {
        if ((memo.superseded | 0) >= 4) {
          memo.stormEpoch = epoch;
          memo.stormRetryAt = (typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now() : Date.now()) + 1000;
        } else {
          memo.pendingIter = typeof lightCensusSignatureSteps === 'function'
            ? lightCensusSignatureSteps(scene) : null;
          memo.pendingEpoch = epoch;
        }
      }
    }
    if (memo.pendingIter) {
      // ~15 call sites consult this per presented pass — the drain wallet must
      // be per PASS, not per call site, or a mid-walk light storm pays ~4 ms
      // × every site inside one frame. The first site per sync pass drives;
      // later sites serve the in-flight signature (the memo's conservative
      // direction already).
      if (memo.lastDrainSeq === this._viewSyncSeq) {
        return memo.sig;
      }
      memo.lastDrainSeq = this._viewSyncSeq;
      const startedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now() : Date.now();
      // The first-ever mint shares the per-pass bound too: serve-null is the
      // memo's legal direction and the sync fallback below stays once-per-pass,
      // so an unbounded drain here is never the right call inside a presented
      // frame — a faulting census would otherwise pay ~6 O(scene) walks in one.
      const deadline = startedAt + 4;
      let step = null;
      while ((typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()) < deadline) {
        // A spent pass serves the in-flight signature instead of stepping.
        if (memo.sig != null && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) break;
        try {
          step = memo.pendingIter.next();
        } catch (censusError) {
          // A torn signature walk must not rethrow through a presented call
          // (and a dead iter left parked would read done next call, paying the
          // whole-scene sync traverse it exists to amortize). Count the abandon
          // toward the storm cap and serve the last signature — already the
          // memo's conservative direction.
          closeCookStepsIter(memo.pendingIter);
          memo.pendingIter = null;
          memo.superseded = (memo.superseded | 0) + 1;
          noteLaneFault(this.state, 'shadowCensus');
          laneWarn(this, 'shadowCensus',
            '[render] shadow light-census drive faulted; serving last signature', censusError);
          break;
        }
        if (step.done) break;
      }
      if (step && step.done === true) {
        memo.pendingIter = null;
        if (shadowCensusEpoch() === memo.pendingEpoch) {
          memo.sig = step.value;
          memo.epoch = memo.pendingEpoch;
          memo.superseded = 0;
          memo.stormEpoch = -1;
        } else {
          memo.superseded = (memo.superseded | 0) + 1;
        }
      }
      notePacedFrameSpend(
        (typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()) - startedAt);
    }
    if (memo.sig == null) {
      // Eval-harness envs lack the Steps twin — the sync walk is the fallback,
      // and only theirs: inside a real presented frame (paceEpochNow() >= 0)
      // the stepped mint's whole point is avoiding this atomic O(scene) walk,
      // so the first consult after each scene swap serves null (unsigned — the
      // memo's conservative direction, same as a parked sig) until the paced
      // mint completes instead of paying the walk the pacing exists to avoid.
      const sigEpochNow = shadowCensusEpoch();
      const sigParked = memo.sigFaultEpoch === sigEpochNow && (memo.sigFaults | 0) >= 3;
      // At most one whole-scene sync traverse per presented pass — under a
      // persistent census fault ~15 consult sites would each retry it.
      if (!sigParked && memo.sigFallbackSeq !== this._viewSyncSeq
          && paceEpochNow() < 0
          && forcedFrameSpend() < FORCED_FRAME_BUDGET_MS) {
        memo.sigFallbackSeq = this._viewSyncSeq;
        const sigStart = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        try {
          memo.sig = lightCensusSignature(scene);
          memo.sigFaults = 0;
          // Pair the signature with the epoch it was actually minted under:
          // callers read (sig, epoch), and serving a stale sig stamped with
          // the live epoch lies in the optimist direction.
          memo.epoch = sigEpochNow;
        } catch (sigError) {
          if (memo.sigFaultEpoch !== sigEpochNow) memo.sigFaults = 0;
          memo.sigFaultEpoch = sigEpochNow;
          memo.sigFaults = (memo.sigFaults | 0) + 1;
          noteLaneFault(this.state, 'shadowCensus');
          // A double fault serves null (every caller treats an unsigned frame
          // conservatively) rather than aborting the presented call.
          laneWarn(this, 'shadowCensus',
            '[render] shadow light-census signature walk faulted', sigError);
        }
        const sigElapsed = (typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()) - sigStart;
        if (sigElapsed > 0) noteForcedFrameSpend(sigElapsed);
      }
    }
    return memo.sig;
  },

  // lightSig consults inside the unsigned window used to pay a synchronous
  // whole-scene lightCensusSignature traverse PER CALL — the chunked collect
  // sites, the arm's per-root loop and the retry legs each minted their own
  // (N traverses inside one presented pass), and the null override defeated
  // the ceremony's held-session reuse. Mint once per syncEntityViews pass and
  // share: the sig is a live-scene string, so the shared mint is fresher than
  // the memo's stepped walk while it pends, and a real override lets a staging
  // session survive across drives. A spent forced wallet serves null — the
  // callee's own paced mint takes over exactly as before.
  _depthCollectLightSig(scene) {
    const memoSig = this._shadowCensusForFrame();
    // The memo deliberately serves its previous signature while the stepped
    // re-mint pends — the conservative direction for mark VERDICTS (a mark
    // minted under the older census is still honest evidence). An arm that
    // PINNED the stale sig, though, labels every mark it mints dead the
    // moment the pending walk lands the new one — the stage + held-session
    // ceremony then re-runs once per census drift. Serve the memo only while
    // its epoch is live; a lagging memo falls through to the fresh-mint path
    // (or null inside a presented frame → an unsigned arm, which is
    // first-class and cheaper than staging under a sig already dead).
    if (memoSig && this._shadowCensusMemo
        && this._shadowCensusMemo.epoch === shadowCensusEpoch()) return memoSig;
    const cache = this._depthCollectSigCache || (this._depthCollectSigCache = {
      seq: -1, sig: null, epoch: -1,
    });
    // The seq term alone can't cover the mintable window: paceEpochNow() < 0
    // means no view syncs run, so _viewSyncSeq stands still — a mid-window
    // light mutation would otherwise serve the pre-mutation sig all window.
    const sigEpoch = shadowCensusEpoch();
    if (cache.seq === this._viewSyncSeq && cache.epoch === sigEpoch) return cache.sig;
    if (!scene || paceEpochNow() >= 0
        || forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS) return null;
    const mintStart = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now();
    const sig = typeof lightCensusSignature === 'function' ? lightCensusSignature(scene) : null;
    const mintElapsed = (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now()) - mintStart;
    if (mintElapsed > 0) noteForcedFrameSpend(mintElapsed);
    cache.seq = this._viewSyncSeq;
    cache.sig = sig;
    cache.epoch = sigEpoch;
    return sig;
  },

  // The tally contract: every scene add/remove of a subtree carrying minted
  // receiveShadow flags must route through these (or a dirty mark). Skipping
  // them makes the next noteAdded/noteRemoved call diverge from the scene —
  // and count clamps at 0, so an under-count silently freezes shadow-map
  // refreshes until an unrelated recount heals it.
  _noteShadowMeshAdded(root, measuredReceivers = null) {
    if (this._shadowReceiverTally) {
      // Root-scoped either way: a pending stepped recount records the delta under
      // the root's visit stamp instead of superseding — note storms converge in
      // one walk. A caller-measured delta skips the tally's own subtree count.
      // An unmeasured note arriving while dirty can't beat the recount already
      // being paid — mark and let that walk settle the subtree instead of
      // stacking an inline O(subtree) count on the churn frame.
      if (!Number.isFinite(measuredReceivers)) {
        // Quiet-tally storm gate: the first K unmeasured notes of this pass
        // count exactly; the K-th+ defers to the paced recount instead of
        // stacking another inline countShadowReceivers walk on the churn frame.
        if (this._shadowReceiverTally.dirty
            || this._unmeasuredShadowNotePass() > UNMEASURED_SHADOW_NOTE_EXACT_PER_PASS) {
          this._shadowReceiverTally.markDirty();
        } else {
          const measured = countShadowReceivers(root, null, UNMEASURED_SHADOW_NOTE_NODE_MAX);
          if (measured < 0) this._shadowReceiverTally.markDirty();
          else this._shadowReceiverTally.noteAdded(root, measured);
        }
      } else {
        this._shadowReceiverTally.noteAdded(root, measuredReceivers);
      }
    } else this._shadowReceiversDirty = true;
  },

  _noteShadowMeshRemoved(root, measuredReceivers = null) {
    if (this._shadowReceiverTally) {
      // A caller that already walked the subtree settles exactly — paying the
      // tally's second countShadowReceivers traverse just re-measures the same set.
      // Under a dirty tally the settled count is already superseded — mark and
      // let the in-flight recount absorb the removal instead of counting inline.
      if (!Number.isFinite(measuredReceivers)) {
        if (this._shadowReceiverTally.dirty
            || this._unmeasuredShadowNotePass() > UNMEASURED_SHADOW_NOTE_EXACT_PER_PASS) {
          this._shadowReceiverTally.markDirty();
        } else {
          const measured = countShadowReceivers(root, null, UNMEASURED_SHADOW_NOTE_NODE_MAX);
          if (measured < 0) this._shadowReceiverTally.markDirty();
          else this._shadowReceiverTally.noteRemoved(root, measured);
        }
      } else {
        this._shadowReceiverTally.noteRemoved(root, measuredReceivers);
      }
    } else this._shadowReceiversDirty = true;
  },

  // Counts unmeasured shadow-mesh notes inside the current view-sync pass —
  // the window key resets each time syncEntityViews bumps _viewSyncSeq, and
  // notes landing between passes keep accumulating under the latest seq so a
  // sustained storm across one long frame still trips the threshold.
  _unmeasuredShadowNotePass() {
    const seq = this._viewSyncSeq || 0;
    if (this._unmeasuredShadowNoteSeq !== seq) {
      this._unmeasuredShadowNoteSeq = seq;
      this._unmeasuredShadowNoteCount = 0;
    }
    const count = (this._unmeasuredShadowNoteCount || 0) + 1;
    this._unmeasuredShadowNoteCount = count;
    return count;
  },

  _markShadowReceiversDirty() {
    this._shadowReceiversDirty = true;
    this._shadowMapDirty = true;
    if (this._shadowReceiverTally) this._shadowReceiverTally.markDirty();
  },

  _shadowDepthEnabled() {
    return this._shadowSettingOn === true
      || (this._nocturne?.shadowConfigured === true && this._nocturne?.shadowsEnabled === true);
  },

  _shadowDepthLight() {
    return this._shadowSettingOn === true ? this._keyLight
      : (this._nocturne?.shadowLight || this._keyLight);
  },

  _prepareNocturneShadowCamera() {
    const lighting = this._nocturne;
    // Instance submission needs the new spot frustum BEFORE the depth pass. Between depth
    // refreshes keep its previous matrix: the cached map was rendered from that exact pose.
    return prepareNocturneShadowCamera(this.renderer, lighting?.shadowLight,
      lighting?.enabled && lighting?.shadowsEnabled);
  },

  _syncShadowMapEnabled() {
    if (!this._keyLight || !this.renderer.shadowMap) return;
    if (!this._shadowSettingOn) {
      this.renderer.shadowMap.enabled = this._nocturne?.shadowConfigured === true;
      // castShadow is a census-signature term — a real flip must bump the epoch or a
      // suspended depth census would mark casters under a sig the staged set never had.
      if (this._keyLight.castShadow === true) {
        this._keyLight.castShadow = false;
        noteShadowCensusLightMutation();
      }
      // A live staging session is useless while the map is off and would otherwise
      // keep cloned lights + the buffer capture parked until the next drain.
      if (!this._nocturne?.shadowConfigured) this._killDepthStageSession?.();
      return;
    }
    if (this._shadowReceiverTally) {
      // Every dirty signal routes through the tally so resolve can pace the
      // recount inside its bounded slice — an atomic traverse here lands on the
      // same churn frames the tally exists to protect.
      if (this._shadowReceiversDirty && !this._shadowReceiverTally.dirty) {
        this._shadowReceiverTally.markDirty();
      }
      if (this._shadowReceiverTally.dirty) {
        this._shadowReceiverCount = this._shadowReceiverTally.resolve(this.scene, {
          spendGate: () => pacedFrameSpend() < PACED_FRAME_BUDGET_MS,
          debit: notePacedFrameSpend,
        });
        this._shadowReceiversDirty = false;
      } else {
        this._shadowReceiverCount = this._shadowReceiverTally.count;
      }
    } else if (this._shadowReceiversDirty) {
      // Fixture/custom envs without the tally pay the atomic traverse — wire
      // it into the forced wallet like every other epoch-gated rescue walk so
      // a dirty-flag storm can't stack unbounded O(scene) traverses inside one
      // presented frame. A spent wallet keeps the flag armed and serves the
      // last count (conservative: stale-high only over-works the map).
      if (forcedFrameSpend() < FORCED_FRAME_BUDGET_MS) {
        const tallyStart = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        let receivers = 0;
        this.scene.traverse((o) => { if (o && o.receiveShadow) receivers++; });
        this._shadowReceiverCount = receivers;
        this._shadowReceiversDirty = false;
        const tallyElapsed = (typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()) - tallyStart;
        if (tallyElapsed > 0) noteForcedFrameSpend(tallyElapsed);
      }
    }
    // shadowMap.enabled and castShadow are baked into every lit material's program key
    // (shadowMapEnabled and numDirLightShadows). Flapping them with the receiver tally rekeyed
    // the whole scene at every 0/N boundary, and the first draw under the new state linked the
    // missing variant inside the presented frame — the mid-flight bloom brick. Keep the
    // key-visible flags pinned while the setting is on; _shadowReceiverCount still gates the
    // actual depth pass through shadowMapActive/shadow.needsUpdate, so zero receivers cost no
    // map work and non-receivers never sample the map (receiveShadow is a per-object uniform).
    this.renderer.shadowMap.enabled = true;
    if (this._keyLight.castShadow === false) {
      this._keyLight.castShadow = true;
      noteShadowCensusLightMutation();
    }
  },

  _syncKeyLightShadowFrustum(radius) {
    const key = this._keyLight;
    if (!key || !key.shadow || !key.shadow.camera) return false;
    const numeric = Number(radius);
    const extent = this._foundrySet ? FOUNDRY_LIGHT.shadowExtent : Math.max(
      80,
      Math.min(SHADOW_ORTHO_EXTENT, Math.round(Number.isFinite(numeric) ? numeric : SHADOW_ORTHO_EXTENT)),
    );
    if (this._shadowOrthoExtent === extent) return false;
    const camera = key.shadow.camera;
    camera.left = -extent;
    camera.right = extent;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
    this._shadowOrthoExtent = extent;
    return true;
  },

  _ensureKeyLightShadows() {
    const key = this._keyLight;
    const renderer = this.renderer;
    if (!key || !renderer || !renderer.shadowMap) return false;
    // PCFShadowMap is the soft sampler in r184 — the soft-PCF enum is deprecated upstream and
    // falls back here anyway (it warns on every assignment). Do not reintroduce it.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const foundry = !!this._foundrySet;
    const tier = this.state.render?.gpu?.tier;
    const mapSize = foundry && (tier === 'integrated' || tier === 'software') ? 1024 : SHADOW_MAP_SIZE;
    if (!key.userData.spacefaceShadowConfigured || this._foundryShadowConfigured !== foundry) {
      if (key.shadow.mapSize.x !== mapSize) {
        key.shadow.map?.dispose();
        key.shadow.map = null;
        key.shadow.mapSize.set(mapSize, mapSize);
      }
      const camera = key.shadow.camera;
      camera.near = 10;
      camera.far = foundry ? FOUNDRY_LIGHT.shadowFar : 600;
      this._shadowOrthoExtent = null;
      this._syncKeyLightShadowFrustum(SHADOW_ORTHO_EXTENT);
      // normalBias tracks the shadow texel (~0.59 WU at the capped extent): the old 0.04 was an
      // order of magnitude under one texel, so depth acne crawled across hulls.
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.5;
      if (key.target && !key.target.parent && this.scene) this.scene.add(key.target);
      key.userData.spacefaceShadowConfigured = true;
      this._foundryShadowConfigured = foundry;
      this._shadowMapDirty = true;
    }
    if (!this._shadowSettingOn) {
      renderer.shadowMap.enabled = this._nocturne?.shadowConfigured === true;
      // Change-gated like _syncShadowMapEnabled — this write can land the real
      // true→false flip first, and a census-mutation epoch bump is what lets a
      // suspended depth census observe it.
      if (key.castShadow === true) {
        key.castShadow = false;
        noteShadowCensusLightMutation();
      }
    }
    return true;
  },
};
