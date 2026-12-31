// PL-09 The recovery tug — leave a wreck on the lane long enough and the lane comes for it.
// A real working hauler, tender or salvor is leased off its route through npcJobsRuntime's own
// tow-assist seam (numeric entity ids, its own lease lifecycle, its own cleanup — the reverted
// a756f3c3 minted a bare string-id tug that bypassed npcJobs and never left; this one borrows
// the real machinery or does nothing).
// Beat the tug to the wreck and the lane hears about it (PL-111). Cut its line and the wreck
// drops free (PL-185) — and the tug goes home.

import { keep, kept, listen, liveLink, unsubscribe } from '../plantSupport.js';
const NEXT_SCAN = 'plantsPl09NextScanAt';
export const PL09_DISPATCHED_EVENT = 'plants:pl09:tugDispatched';
export const PL09_BEAT_EVENT = 'plants:pl111:beatTug';
export const PL09_CUT_EVENT = 'plants:pl185:lineCut';

export const PL09_TUNING = Object.freeze({
  plId: 'pl09',
  wreckAgeS: 12,
  leaseRangeWu: 2600,
  scanPeriodS: 2,
});

function isLooseWreck(e) {
  if (!e || e.alive === false || !e.pos) return false;
  if (e.type !== 'wreck' && !(e.data && e.data.wreck === true)) return false;
  if (!e.data || e.data.pl09Claimed === true) return false;
  // A wreck the map placed is a landmark, not litter left on the lane.
  if (e.data.placeId || e.data.worldOneOff) return false;
  return true;
}

function wreckAgeOk(state, e, now) {
  const born = Number(e.data && (e.data.spawnedAtS != null ? e.data.spawnedAtS : e.data.killedAtS));
  if (!Number.isFinite(born)) return now - 0 >= PL09_TUNING.wreckAgeS; // no birth record: treat as aged
  return now - born >= PL09_TUNING.wreckAgeS;
}

function playerClaimedWreck(state, wreck, now) {
  if (!wreck || wreck.alive === false) return true; // salvaged or destroyed — gone either way
  const d = wreck.data || {};
  if (d.claimedByPlayer === true || d.playerSalvaged === true || d.cargoPickedUp === true) return true;
  if ((d.thrownByPlayerUntil || 0) >= now) return true;
  const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (attachments && typeof attachments === 'object') {
    for (const key of Object.keys(attachments)) {
      const att = attachments[key];
      if (!liveLink(att)) continue;
      if (String(att.targetId) === String(wreck.id) && String(att.ownerId) === String(state.playerId)) return true;
    }
  }
  return false;
}

export const pl09RecoveryTug = {
  modes: ['flight'],
  name: 'plants9',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._lease = null; // { jobId, claimId, tugEntityId, wreckId, wreckPos }
    this._resolved = new Set(); // wreckIds already settled — claimed, cut or delivered; never re-dispatched
    this._nextScanAt = -Infinity;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = listen(this);
    on('save:loaded', () => {
      // NPC jobs own the live leases. Only the next search survives a load.
      // An older save or a future stamp from another timeline scans immediately.
      const due = kept(this, NEXT_SCAN);
      const now = this.state.simTime;
      this._nextScanAt = Number.isFinite(due) && due > now && due - now <= PL09_TUNING.scanPeriodS
        ? due : -Infinity;
    });
    on('tether:cut', (p) => this._onLineEvent(p, 'cut'));
    on('tether:broken', (p) => this._onLineEvent(p, 'broken'));
    on('sector:exit', () => this._releaseLease('sector_exit'));
    on('run:ended', () => this._releaseLease('run_ended'));
  },

  _npcJobs() {
    if (!this.registry || typeof this.registry.get !== 'function') return null;
    const rt = this.registry.get('npcJobsRuntime');
    return rt && typeof rt.requestTowAssist === 'function' ? rt : null;
  },

  _releaseLease(reason) {
    if (!this._lease) return;
    const rt = this._npcJobs();
    if (rt && typeof rt.releaseControl === 'function') {
      try { rt.releaseControl(this._lease.jobId, this._lease.claimId); } catch (_) { /* lease expiry is self-cleaning */ }
    }
    this._lease = null;
  },

  _onLineEvent(p, kind) {
    const s = this.state;
    if (!s || !this._lease || !p) return;
    // The tug's tow line going down frees the wreck and sends the tug home.
    const targetId = p.targetId != null ? p.targetId : (p.att && p.att.targetId);
    const ownerId = p.ownerId != null ? p.ownerId : (p.att && p.att.ownerId);
    const tugInvolved = ownerId === this._lease.tugEntityId || targetId === this._lease.tugEntityId;
    const wreckInvolved = targetId === this._lease.wreckId || ownerId === this._lease.wreckId;
    if (!tugInvolved && !wreckInvolved) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const wreckId = this._lease.wreckId;
    this._resolved.add(wreckId);
    this._releaseLease('line_cut');
    this.bus.emit(PL09_CUT_EVENT, { wreckId, kind, t: now });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    // ── Active lease: watch for the player beating the tug. ──
    if (this._lease) {
      const wreck = state.entities && state.entities.get(this._lease.wreckId);
      if (playerClaimedWreck(state, wreck, now)) {
        const wreckId = this._lease.wreckId;
        const gone = !wreck || wreck.alive === false;
        this._resolved.add(wreckId);
        this._releaseLease(gone ? 'wreck_claimed' : 'player_hauling');
        this.bus.emit(PL09_BEAT_EVENT, { wreckId, claimed: !gone, t: now });
      } else {
        // The lease lifecycle itself (delivery, timeout, hull loss) is npcJobsRuntime's own —
        // when its record clears, ours does too.
        const rt = this._npcJobs();
        if (rt && typeof rt.towAssistState === 'function'
          && rt.towAssistState(this._lease.jobId) == null) {
          // Delivered or given up: either way this wreck has had its tug.
          this._resolved.add(this._lease.wreckId);
          this._lease = null;
        }
      }
      return;
    }

    // ── No lease: scan for an aged loose wreck and dispatch, one tug per sector at a time. ──
    // A stamp more than one period ahead can only come from a rewound clock (a same-clock
    // reload or an earlier save), so the scan runs rather than waiting out the old timeline.
    if (now < this._nextScanAt && this._nextScanAt - now <= PL09_TUNING.scanPeriodS) return;
    this._nextScanAt = keep(this, NEXT_SCAN, now + PL09_TUNING.scanPeriodS);
    const rt = this._npcJobs();
    if (!rt) return;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    let wreck = null;
    for (const e of list) {
      if (this._resolved.has(e && e.id)) continue;
      if (!isLooseWreck(e)) continue;
      if (!wreckAgeOk(state, e, now)) continue;
      wreck = e;
      break;
    }
    if (!wreck) return;
    // Find a working mover in reach. requestTowAssist validates the job kind, the lease state
    // and the target's towability itself — a refusal is cheap and honest.
    let granted = null;
    let workerId = null;
    for (const e of list) {
      if (!e || e.type !== 'ship' || e.alive === false || !e.pos) continue;
      if (e.id === state.playerId || e === wreck) continue;
      // The refinery tender is mid-service at a named client; an unpaid ambient tow never pulls it off
      // that duty (towed from there it drags along the refinery's own hull).
      if (this.helpers.npcJobs?.ceresTenderOwnsFlight?.(e)) continue;
      // The Ceres miner and hauler are booked for each other; a tow would leave the ore uncollected.
      if (e.data?.ceresActivityJobOwned === true) continue;
      const d = Math.hypot(e.pos.x - wreck.pos.x, e.pos.z - wreck.pos.z);
      if (d > PL09_TUNING.leaseRangeWu) continue;
      const destPos = { x: wreck.pos.x + 400, z: wreck.pos.z + 400 };
      const out = rt.requestTowAssist(e.id, wreck.id, destPos, {
        holder: 'pl09RecoveryTug',
        missionId: null,
        feeCr: 0,
        timeoutS: 240,
      });
      if (out && out.granted === true) { granted = out; workerId = e.id; break; }
    }
    if (!granted) return;
    this._lease = {
      jobId: granted.jobId,
      claimId: granted.claimId,
      tugEntityId: workerId,
      wreckId: wreck.id,
      wreckPos: { x: wreck.pos.x, z: wreck.pos.z },
    };
    this.bus.emit(PL09_DISPATCHED_EVENT, { tugEntityId: workerId, wreckId: wreck.id, t: now });
    this.bus.emit('toast', { text: 'A recovery tug is coming for that wreck.', kind: 'info', ttl: 3.0 });
  },

  destroy() {
    unsubscribe(this);
    this._releaseLease('destroy');
    this.state = null;
    this.bus = null;
  },
};
