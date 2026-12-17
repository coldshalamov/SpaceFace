import { CINDERGLASS_JOB_PHASES as P, CINDERGLASS_JOB_CUSTODY as C, CINDERGLASS_JOB_OUTCOMES as O,
  CINDERGLASS_JOB_TEXT as T, CINDERGLASS_JOB_SECTOR_ID, CINDERGLASS_JOB_ROLES,
  CINDERGLASS_JOB_CARRIER_ID, CINDERGLASS_JOB_POINTS, CINDERGLASS_JOB_SERVICE_SECONDS,
  CINDERGLASS_JOB_BEACON_SOURCE, cinderglassJobPaidText } from './definition.js';
import { createCinderglassJobState, cinderglassJobOfferEligible, cinderglassJobOfferOpen,
  cinderglassJobMakeOffer, cinderglassJobDecline, cinderglassJobClose, rememberFact, recordReceipt } from './operation.js';
import { cinderglassJobAdmit, cinderglassJobStepConvoy, cinderglassJobDismissConvoy } from './convoy.js';
import { cinderglassJobEnsureLatchMount, cinderglassJobCohortReady, cinderglassJobBodyMatches } from './physical.js';
import { attachments, podEntity, carrierEntity, cinderglassJobEnsureClamp,
  cinderglassJobObserveCustody, cinderglassJobReleasePod, cinderglassJobStepHandoff,
  cinderglassJobReceiveQuote, nativeCinderglassAttachment, nativeCinderglassPose } from './custody.js';
import { cinderglassJobProposalAvailable, cinderglassJobNearCarrier, cinderglassJobPropose, cinderglassJobDaskRelease, cinderglassJobExtensionAvailable, cinderglassJobRequestExtension } from './negotiation.js';
import { cinderglassJobObserveScan, cinderglassJobObserveMarkings, cinderglassJobServiceGate,
  cinderglassJobServiceProgress, cinderglassJobServiceAbort } from './interception.js';
import { cinderglassJobApplyClosingMemory, cinderglassJobApplyConsequences } from './consequences.js';
import { cinderglassJobRevisit } from './contact.js';
import { restoreCinderglassJob, installCinderglassJobSave, uninstallCinderglassJobSave } from './persistence.js';
import { publishCinderglassJobReadModel } from './readModel.js';
import { nextCinderglassLife, currentRole, bindRole, exactRoleEvent } from './identity.js';
import { emitCommissionCue } from '../../audio/commissionCues.js';
import { entityIndexFresh } from '../../core/entityQuery.js';

const jobRoles = Object.entries(CINDERGLASS_JOB_ROLES);
const roleByRecord = new Map(jobRoles.map(([key, def]) => [def.worldRecordId, key]));

export const cinderglassJobSystem = {
  name: 'cinderglassJob',
  init(ctx) {
    this.destroy();
    Object.assign(this, { state: ctx.state, bus: ctx.bus, registry: ctx.registry, helpers: ctx.helpers || {},
      _subs: [], _bindings: new Map(), _destroying: false, _restoring: false, _needsRebind: true,
      _presentationReady: false, _serviceActionId: null, _promptSignature: null, _factsEmitted: new Set() });
    this._cg = ensureCinderglassJobState(this.state);
    this._invalidateLife();
    const on = (name, fn) => this._subs.push(this.bus.on(name, fn));
    on('cinderglassJob:action', p => this._onAction(p));
    on('cinderglassJob:presentationReady', p => this._onPresentationReady(p));
    // Mission settlement writes the canonical 47-A step before this event.
    // Docking can pause the sim immediately afterwards, so the normal idle
    // update may never get a chance to publish the newly available contact.
    on('mission:completed', () => {
      if (!this._restoring && !this._destroying && cinderglassJobOfferEligible(this.state)
        && !this.state.cinderglassJobView?.contacts?.length) this._publish();
    });
    on('credits:changed', p => {
      const settlement = this._cg?.settlement;
      if (!this._restoring && !this._destroying && this.state.world?.currentSectorId === CINDERGLASS_JOB_SECTOR_ID
        && settlement && p?.reason === settlement.key && p.delta === settlement.creditedCr && p.delta > 0) {
        emitCommissionCue(this.bus, 'commission.cinderglass.settlement', settlement.key, CINDERGLASS_JOB_SECTOR_ID, this.state.tick);
      }
    });
    on('scan:pulse', p => { if (!this._restoring) cinderglassJobObserveScan(this, this.state, p); });
    for (const name of ['entity:killed', 'entity:destroyed']) on(name, p => this._onEntityKilled(p));
    on('npcjobs:complete', p => this._onRouteComplete(p));
    on('save:restoring', () => { this._restoring = true; this._invalidateLife(); this._bindings.clear(); });
    on('save:loaded', () => { this._restoring = false; this._needsRebind = true; });
    for (const name of ['player:death', 'player:respawn']) on(name, () => {
      this._invalidateLife(); this._cg.serviceActive = false; this._cg.serviceProgressS = 0;
      this._needsRebind = true; this._closePrompts();
    });
    on('sector:exit', () => { this._invalidateLife(); this._serviceActionId = null; this._cg.serviceActive = false; this._closePrompts(); });
    on('sector:enter', () => { this._needsRebind = true; this._presentationReady = false; });
    installCinderglassJobSave(this);
  },
  token() { return this._lifeToken; },
  _invalidateLife() {
    if (!this.state) return;
    this._lifeToken = nextCinderglassLife(this.state);
    this._cgScanSeq = -1; this._serviceActionId = null; this._presentationReady = false;
    this._promptSignature = null; this._factsEmitted = new Set();
    this._leftAvailability = null; this._lastViewKey = null; this._nextActiveViewAt = 0;
    if (this._cg) { this._cg.serviceActive = false; this._cg.serviceProgressS = 0; }
    this.state.cinderglassJobToken = this.token();
    this.state.cinderglassJobPresentationReady = false;
    this.state.cinderglassJobOffer = null;
  },
  newGame() {
    this._retirePhysical();
    this._cg = resetCinderglassJobState(this.state);
    this._needsRebind = true; this._restoring = false; this._invalidateLife(); this._closePrompts();
  },
  reset() { this.newGame(); },
  update(dt, state) {
    if (this._destroying || this._restoring || this.registry?.get('save')?._restoring) return;
    const st = this._cg = ensureCinderglassJobState(state);
    installCinderglassJobSave(this);
    if (this._needsRebind) this._rebind(state);
    if (this._pendingJobs) this._rebindJobs(state);
    if (st.phase === P.OFFER || st.outcome === O.DECLINED) {
      if (cinderglassJobOfferOpen(st, state)) this._openOffer();
      this._publish(false); return;
    }
    if (st.phase === P.CLOSED) {
      this._stepClosure(state);
      cinderglassJobApplyClosingMemory(this, state); cinderglassJobApplyConsequences(this, state);
      this._publishFacts(); this._publish(false); return;
    }
    if (state.world?.currentSectorId !== CINDERGLASS_JOB_SECTOR_ID) {
      // A drifting original can cross ordinary sector membership. Its live native
      // recovery Line remains a custody observation, without advancing convoy work.
      if (st.phase === P.RECOVERY && nativeCinderglassPose(this, state, podEntity(this, state))) {
        cinderglassJobObserveCustody(this, state);
        this._publishApproachPrompts();
      }
      this._publish(false); return;
    }
    if (st.phase === P.DISPATCH) {
      if (state.mode !== 'flight' || state.player?.docked || state.ui?.docked) { this._publish(false); return; }
      const admitted = cinderglassJobAdmit(this, state);
      this._rebind(state);
      const clamp = cinderglassJobEnsureClamp(this, state);
      if (admitted && clamp && this._presentationReady && cinderglassJobCohortReady(this, state)) {
        st.cohortAdmitted = true; st.phase = P.RECON;
        rememberFact(st, state.simTime, 'convoy_out', T.scanHint);
      }
      this._publishApproachPrompts(); this._publish(false); return;
    }
    if (!this._presentationReady) {
      // A native cargo-radio reply is knowledge, not permission to start jobs or
      // handle unseen hardware. Keep that recovery action reachable during Continue.
      if (st.phase === P.RECOVERY) this._publishApproachPrompts();
      this._publish(false); return;
    }
    if (st.custody === C.CARRIED) cinderglassJobEnsureClamp(this, state);
    cinderglassJobStepConvoy(this, state);
    cinderglassJobObserveCustody(this, state);
    cinderglassJobObserveMarkings(this, state);
    if (this._serviceActionId != null) {
      const r = cinderglassJobServiceProgress(this, state, this._serviceActionId, dt);
      if (r.status !== 'running') {
        const serviceId = this._serviceActionId;
        this._serviceActionId = null; st.serviceActive = false;
        if (r.status === 'interrupted') {
          cinderglassJobServiceAbort(this, state, r.reason);
          emitCommissionCue(this.bus, 'commission.cinderglass.interrupted', `${this.token()}:${st.operationId}:${serviceId}`, CINDERGLASS_JOB_SECTOR_ID, state.tick);
          this._refuseAction(null, r.reason);
        }
        st.promptRevision++;
      }
    }
    if (!st.outcome) cinderglassJobDaskRelease(this, state);
    cinderglassJobStepHandoff(this, state);
    this._stepClosure(state);
    cinderglassJobApplyClosingMemory(this, state); cinderglassJobApplyConsequences(this, state);
    this._publishApproachPrompts(); this._publishFacts(); this._publish(false);
  },
  _openOffer() {
    const st = this._cg;
    const offer = cinderglassJobMakeOffer(st, this.state);
    offer.token = this.token(); offer.operationId = st.operationId; offer.revision = ++st.promptRevision;
    st.offer.spec = offer;
    this.state.cinderglassJobOffer = offer;
    this.bus.emit('cinderglassJob:offer', offer);
  },
  _rebind(state) {
    this._needsRebind = false;
    const st = this._cg;
    if (!st.operationId) return;
    const index = state.entityIndex;
    // A duplicate record can still have a single valid owner for this operation.
    // Only those ambiguous records or a stale index need the full adoption pass.
    const direct = entityIndexFresh(state) && index._indexedIds.size === state.entities?.size
      && index.byWorldRecordId instanceof Map && index.byWorldRecordIdCount instanceof Map
      && jobRoles.every(([, def]) => {
        const count = index.byWorldRecordIdCount.get(def.worldRecordId) || 0;
        if (!count) return true;
        const hit = index.byWorldRecordId.get(def.worldRecordId);
        return count === 1 && hit?.data?.worldRecordId === def.worldRecordId && state.entities.get(hit.id) === hit;
      });
    const matches = direct ? null : new Map();
    if (!direct) {
      for (const entity of state.entities?.values() || []) {
        const key = roleByRecord.get(entity.data?.worldRecordId);
        if (key && cinderglassJobBodyMatches(entity, CINDERGLASS_JOB_ROLES[key], st.operationId)) {
          matches.set(key, matches.has(key) ? null : entity);
        }
      }
    }
    for (const [key, def] of jobRoles) {
      const entity = direct ? index.byWorldRecordId.get(def.worldRecordId) : matches.get(key);
      if (cinderglassJobBodyMatches(entity, def, st.operationId)) bindRole(this, key, entity);
      else {
        this._bindings.delete(key);
        st.entities[key] = null;
        if (entity === null) st.bindingConflict = key;
      }
    }
    this._rebindJobs(state);
    const svc = attachments(this), pod = podEntity(this, state);
    for (const [bodyKey, jointKey] of [['carrierId','clampAttachmentId'], ['cradleId','cradleAttachmentId'], ['brokerId','brokerAttachmentId']]) {
      const owner = currentRole(this, state, bodyKey);
      const joint = owner && pod && svc?.listForEntity(owner.id).find(a => a.state === 'active'
        && a.defId === 'attachment_transport_clamp' && a.ownerId === owner.id && a.targetId === pod.id
        && a.ownerGeneration === owner.occupantGeneration && a.targetGeneration === pod.occupantGeneration);
      st.entities[jointKey] = joint?.id ?? null;
    }
    if (st.custody === C.CARRIED && st.entities.clampAttachmentId != null) st.entities.pendingClamp = false;
    if (currentRole(this, state, 'latchId')) cinderglassJobEnsureLatchMount(this, state);
  },
  _rebindJobs(state) {
    const st = this._cg;
    for (const [bodyKey, jobKey] of [['carrierId','carrierJobId'], ['escortAId','escortAJobId'], ['escortBId','escortBJobId']]) {
      const e = currentRole(this, state, bodyKey), id = `job:${CINDERGLASS_JOB_ROLES[bodyKey].worldRecordId}`;
      const entry = state.npcJobs?.byId?.[id];
      st.entities[jobKey] = e && entry?.job?.id === id && entry.worldRecordId === e.data.worldRecordId
        && entry.entityId === e.id && e.data.jobId === id ? id : null;
    }
    this._pendingJobs = st.cohortAdmitted && !st.cohortRetired && !st.runFinished && st.captainAlive && !st.entities.carrierJobId;
  },
  _onPresentationReady(p) {
    if (!p || p.token !== this.token() || p.operationId !== this._cg.operationId || !Array.isArray(p.bodies)) return;
    this._rebind(this.state);
    const bodies = [...this._bindings.values()].map(b => b.entity).filter(e => e.alive !== false);
    const ids = new Map(p.bodies.map(b => [b.id, b.generation]));
    if (ids.size !== bodies.length || p.bodies.length !== bodies.length || !bodies.length
      || bodies.some(e => ids.get(e.id) !== e.occupantGeneration)) return;
    this._presentationReady = true; this.state.cinderglassJobPresentationReady = true;
  },
  _onEntityKilled(p) {
    if (this._restoring || this._destroying) return;
    const st = this._cg, state = this.state;
    // Only the canonical kill attribution makes the release the player's violent
    // approach. Third-party fire still frees the physical pod; it does not brand
    // the player or spend their one approach record.
    const playerCaused = state.playerId != null && p?.killerId === state.playerId;
    if (exactRoleEvent(this, state, 'latchId', p)) {
      st.latchDestroyed = true;
      const out = cinderglassJobReleasePod(this, state, { actorId: playerCaused ? state.playerId : p?.killerId ?? null, reason: 'cinderglass_latch_destroyed' });
      if (out.ok || st.custody !== C.CARRIED) {
        if (playerCaused) { st.approach = 'violent'; st.forceUnlawful = true; }
        st.phase = P.RECOVERY;
        rememberFact(st, state.simTime, playerCaused ? 'released_violent' : 'latch_lost',
          playerCaused ? T.releasedViolent : p?.killerId != null
            ? 'The rack latch was destroyed by other fire. The pod is adrift.'
            : 'The rack latch was destroyed. The pod is adrift; the cause is unconfirmed.');
      }
    }
    if (exactRoleEvent(this, state, 'carrierId', p)) {
      st.captainAlive = false; st.actors.dask.alive = false; st.actors.dask.knowsTheft = true;
      rememberFact(st, state.simTime, 'carrier_lost', 'Oren Dask died on the route. Surviving crew can report what they witnessed.');
      if (!st.outcome) {
        if (playerCaused) st.approach ||= 'violent';
        st.phase = P.RECOVERY;
        // The native attachment owner may have broken the endpoint before this receipt.
        const a = attachments(this)?.get(st.entities.clampAttachmentId);
        if (!a || a.state !== 'active') { st.custody = C.RELEASED; st.entities.pendingClamp = false; }
      }
    }
    if (exactRoleEvent(this, state, 'podId', p) && !st.outcome) {
      st.custody = C.DESTROYED; cinderglassJobClose(st, state.simTime, O.DESTROYED);
      rememberFact(st, state.simTime, 'pod_destroyed', T.podDestroyed);
    }
  },
  _onRouteComplete(p) {
    const st = this._cg, state = this.state, carrier = carrierEntity(this, state);
    if (!carrier || p?.jobId !== `job:${CINDERGLASS_JOB_CARRIER_ID}` || st.outcome) return;
    const entry = state.npcJobs?.byId?.[p.jobId];
    if (!entry || entry.entityId !== carrier.id || entry.worldRecordId !== carrier.data.worldRecordId
      || entry.job?.phase !== 'complete' || entry.job.routeIndex !== entry.job.route.length - 1
      || carrier.data.jobId !== p.jobId) return;
    const pose = nativeCinderglassPose(this, state, carrier), dest = CINDERGLASS_JOB_POINTS.marshal;
    if (!pose || Math.hypot(pose.pos.x - dest.x, pose.pos.z - dest.z) > 20 || Math.hypot(pose.vel.x, pose.vel.z) >= 3.5) return;
    st.runFinished = true;
    recordReceipt(st, state.simTime, { kind: 'route_completed', jobId: p.jobId });
  },
  _stepClosure(state) {
    const st = this._cg;
    if (st.outcome) { if (!st.cohortRetired) { cinderglassJobDismissConvoy(this, state); st.cohortRetired = true; } return; }
    if (st.runFinished && st.custody === C.CARRIED) {
      cinderglassJobClose(st, state.simTime, O.CONSIGNMENT_DELIVERED);
      rememberFact(st, state.simTime, 'convoy_left', T.convoyLeftLine);
      cinderglassJobDismissConvoy(this, state); st.cohortRetired = true;
    } else if (st.runFinished && !st.cohortRetired) { cinderglassJobDismissConvoy(this, state); st.cohortRetired = true; }
  },
  _publishApproachPrompts() {
    const st = this._cg, state = this.state, choices = [];
    let headline = 'Choose how to recover the original controller.', detail = 'Force is unlawful; normal damage and witness rules apply.';
    if (st.phase === P.DISPATCH) {
      headline = 'Preparing the original convoy hardware.';
      detail = st.admissionReason ? `Waiting for ${st.admissionReason.replaceAll('_', ' ')}. No deposit has been charged.` : 'Preparing the eight original hulls and receiving sites. Track the convoy while they prepare; no deposit has been charged.';
      choices.push({ id: 'track', markerId: 'cinderglassJob:marshal', label: 'Track Dask convoy' },
        { id: 'retryAdmission', label: 'Retry preparation' }, { id: 'abandon', label: 'Abandon this recovery' });
    } else if (st.serviceActive) {
      headline = `Servicing the external latch · ${Math.floor(st.serviceProgressS / CINDERGLASS_JOB_SERVICE_SECONDS * 100)}%`;
      detail = `Hold close, matched drift and clear sightlines for ${CINDERGLASS_JOB_SERVICE_SECONDS} seconds.`;
      choices.push({ id: 'serviceAbort', label: 'Abort service' });
    } else if ([P.RECON, P.DECIDE].includes(st.phase)) {
      // Communicate the physical stop's deadline without rebuilding controls on
      // every simulation tick. This reads the lease; it never extends or pauses it.
      if (st.atLayby && st.laybyHoldActive && Number.isFinite(st.laybyRemainingS) && st.laybyRemainingS > 0) {
        const window = st.laybyRemainingS <= 5 ? 'five seconds or less'
          : st.laybyRemainingS <= 15 ? 'fifteen seconds or less'
            : st.laybyRemainingS <= 30 ? 'thirty seconds or less' : 'more than thirty seconds';
        headline = `Dask · inspection stop · ${window}`;
        detail = st.actors.dask.inspectionExtensionUsed === true
          ? 'Your extra thirty seconds are already included; the clock keeps running.'
          : st.suspicion >= 3
            ? 'Dask is not releasing CG-7 on those terms; the clock keeps running.'
            : 'The clock keeps running — if CG-7 stays aboard, Dask resumes the paid delivery.';
      }
      if (cinderglassJobExtensionAvailable(this, state)) choices.push({ id: 'extendInspection', label: 'Ask Dask for 30 more seconds · once, no fee' });
      if (cinderglassJobProposalAvailable(this, state)) choices.push({ id: 'propose', label: 'Post the quoted 150CR inspection deposit' });
      const service = cinderglassJobServiceGate(this, state);
      if (service.ok) choices.push({ id: 'serviceStart', label: 'Quietly service the latch · five seconds' });
      else if (st.scanDone && st.custody === C.CARRIED && st.atLayby && st.laybyHoldActive
        && cinderglassJobNearCarrier(this, state)) {
        // Explain this physical opportunity without granting it. A hidden button
        // made watched/fast/occluded approaches look like the route did not exist.
        // Nearby scanned hardware authorizes the hint, not an unseen witness name.
        const guidance = {
          range: ['Move closer to the external latch', 'Close on the scanned external latch, not the Mule’s centre.'],
          too_fast: ['Match the Mule’s drift', 'Match the Mule’s drift before the five-second service.'],
          obstructed: ['Find a clear approach to the latch', 'A solid body blocks the latch — move to a clear side.'],
          watched: ['Break sightlines before quiet service', 'The approach is watched; waiting does not guarantee a gap.'],
        }[service.reason];
        if (guidance) {
          choices.push({ id: 'serviceStart', label: `Quiet service · ${guidance[0]}`, disabled: true, reason: guidance[1] });
          detail += ` Quiet service: ${guidance[1]}`;
        }
      }
    } else if (st.phase === P.RECOVERY && st.receiveQuote) {
      const q = st.receiveQuote;
      headline = `${q.recipient === 'tala' ? 'Tala' : 'Khand'} offers ${q.amount}CR for this ${q.condition} original.`;
      detail = `${q.baseCr}CR payment${q.refundCr ? ' + 150CR paid deposit refund' : ''}. Acceptance transfers this original into the receiving clamp.`;
      choices.push({ id: q.recipient === 'tala' ? 'receiveTala' : 'receiveBroker', label: `Accept physical ${q.recipient === 'tala' ? 'return' : 'unlawful sale'}`, quoteId: q.quoteId, recipient: q.recipient });
    }
    if (st.phase === P.RECOVERY && [C.RELEASED, C.TETHERED].includes(st.custody)) {
      if (!st.receiveQuote) {
        headline = 'Recover the original CG-7 pod.';
        detail = st.beaconFix ? 'The last beacon fix stays where it was received. The pod is still drifting; request a fresh fix as you close.'
          : 'Tune the CG-7 cargo beacon for a current radio fix, then track that fix and tow the original to Tala.';
      }
      choices.push({ id: 'tuneBeacon', label: st.beaconFix ? 'Request fresh CG-7 beacon fix' : 'Tune CG-7 cargo beacon' });
      if (st.beaconFix) choices.push({ id: 'track', markerId: 'cinderglassJob:pod', label: 'Track last CG-7 fix' });
      if (st.custody === C.TETHERED && !st.receiveQuote) choices.push({ id: 'autopilotCradle', label: 'Autopilot to Tala cradle' });
    }
    if (choices.length && !st.serviceActive) choices.push({ id: 'leave', label: 'Leave this conversation' });
    const availability = JSON.stringify(choices);
    if (!choices.length) this._leftAvailability = null;
    const spec = choices.length && !st.outcome && availability !== this._leftAvailability ? { id: 'cinderglassJob:approach', headline, detail,
      choices, token: this.token(), operationId: st.operationId, revision: st.promptRevision } : null;
    const sig = JSON.stringify(spec);
    if (sig !== this._promptSignature) { this._promptSignature = sig; st.approachPrompt = spec; this.bus.emit('cinderglassJob:servicePrompt', spec); }
  },
  _onAction(p) {
    const st = this._cg, state = this.state;
    if (!p || p.token !== this.token() || this._restoring || this._destroying) return this._refuseAction(p, 'stale_life');
    const action = p.action;
    if (action === 'contact') {
      if (!cinderglassJobOfferEligible(state)) return this._refuseAction(p, 'contact_unavailable');
      if (st.outcome && st.outcome !== O.DECLINED || ![P.OFFER,P.CLOSED].includes(st.phase)) return this._refuseAction(p, 'operation_in_progress');
      st.publicRequested = true;
      if (!st.offer && Number(state.simTime) >= st.nextOfferAtS) this._openOffer();
      p.result = { ok: true }; this._publish(); return;
    }
    if (action === 'revisit') {
      if (!cinderglassJobOfferEligible(state)) return this._refuseAction(p, 'contact_unavailable');
      const r = cinderglassJobRevisit(st, p.actor);
      this.bus.emit('cinderglassJob:fact', { id: 'revisit', text: r.line }); p.result = { ok: true }; return;
    }
    if (action === 'accept' || action === 'decline') {
      if (!st.offer?.open || p.offerEpoch !== st.offerEpoch || !cinderglassJobOfferEligible(state)) return this._refuseAction(p, 'stale_offer');
      if (action === 'decline') cinderglassJobDecline(st, state);
      else { st.offer = null; st.publicRequested = false; st.phase = P.DISPATCH; st.runId++;
        st.operationId = `cg:${state.meta?.seed ?? 0}:${st.runId}`; recordReceipt(st, state.simTime, { kind: 'accepted' }); }
      this.state.cinderglassJobOffer = null; this._closePrompts(); p.result = { ok: true }; this._publish(); return;
    }
    if (p.operationId !== st.operationId) return this._refuseAction(p, 'stale_operation');
    if (action === 'track') {
      const marker = this.state.cinderglassJobView?.navigation?.find(m => m.id === p.markerId);
      if (!marker || !Number.isFinite(marker.pos?.x) || !Number.isFinite(marker.pos?.z)) return this._refuseAction(p, 'stale_marker');
      this.bus.emit('ui:setCourse', { pos: { ...marker.pos }, label: marker.label,
        targetEntityId: marker.followId ?? null, autopilot: false, arrivalRadius: 60, source: 'cinderglassJob' });
      p.result = { ok: true };
    } else if (action === 'autopilotCradle') {
      if (p.revision !== st.promptRevision) return this._refuseAction(p, 'stale_recovery_view');
      const player = state.entities?.get(state.playerId), pod = podEntity(this, state);
      const line = pod && attachments(this)?.listForEntity(pod.id).find(a => a.state === 'active'
        && a.ownerId === player?.id && a.targetId === pod.id
        && a.ownerGeneration === player?.occupantGeneration && a.targetGeneration === pod.occupantGeneration
        && nativeCinderglassAttachment(this, state, a));
      const marker = state.cinderglassJobView?.navigation?.find(m => m.id === 'cinderglassJob:cradle');
      if (st.outcome || st.phase !== P.RECOVERY || st.custody !== C.TETHERED
        || player?.alive !== true || state.player?.docked || state.ui?.docked || !line
        || !cinderglassJobBodyMatches(pod, CINDERGLASS_JOB_ROLES.podId, st.operationId) || !(pod.hull > 0)
        || !nativeCinderglassPose(this, state, pod) || !nativeCinderglassPose(this, state, player)
        || !marker || !Number.isFinite(marker.pos?.x) || !Number.isFinite(marker.pos?.z)) {
        return this._refuseAction(p, 'recovery_course_unavailable');
      }
      // This explicit flight command uses the already public receiving fix. Track
      // remains a preview; the ordinary course owner alone engages and flies it.
      this.bus.emit('ui:setCourse', { pos: { ...marker.pos }, label: marker.label,
        autopilot: true, arrivalRadius: 50, source: 'cinderglassJob' });
      p.result = { ok: true };
    } else if (action === 'tuneBeacon') {
      if (p.revision !== st.promptRevision) return this._refuseAction(p, 'stale_beacon_view');
      if (st.outcome || st.phase !== P.RECOVERY || ![C.RELEASED, C.TETHERED].includes(st.custody)
        || state.entities?.get(state.playerId)?.alive !== true) return this._refuseAction(p, 'beacon_unavailable');
      const pod = podEntity(this, state);
      if (!cinderglassJobBodyMatches(pod, CINDERGLASS_JOB_ROLES.podId, st.operationId) || !(pod.hull > 0)) return this._refuseAction(p, 'beacon_no_original');
      const pose = nativeCinderglassPose(this, state, pod);
      if (!pose || !Number.isFinite(pose.pos.x) || !Number.isFinite(pose.pos.z)) return this._refuseAction(p, 'beacon_unavailable');
      const seq = Number.isSafeInteger(st.beaconFix?.seq) && st.beaconFix.seq < Number.MAX_SAFE_INTEGER ? st.beaconFix.seq + 1 : 1;
      // The original itself answers now. This is new communication knowledge, not
      // an invented earlier sighting or a read-model peek at a remote body.
      st.beaconFix = { source: CINDERGLASS_JOB_BEACON_SOURCE, operationId: st.operationId,
        worldRecordId: pod.data.worldRecordId, podId: pod.id, generation: pod.occupantGeneration,
        atS: state.simTime, seq, pos: { ...pose.pos } };
      recordReceipt(st, state.simTime, { kind: 'beacon_fix', seq, podId: pod.id,
        generation: pod.occupantGeneration, pos: { ...pose.pos } });
      rememberFact(st, state.simTime, 'beacon_fix', 'CG-7 cargo beacon replied. Track the last-received fix; request a fresh fix as the original drifts.');
      this._publishFacts();
      p.result = { ok: true, seq };
    } else if (action === 'retryAdmission' && st.phase === P.DISPATCH) {
      st.admissionReason = null; p.result = { ok: true };
    } else if (action === 'abandon' && st.phase === P.DISPATCH) {
      cinderglassJobClose(st, state.simTime, O.LOST);
      rememberFact(st, state.simTime, 'abandoned', 'The recovery was abandoned during preparation. No deposit or reward was paid; no replacement original will be created.');
      this._stepClosure(state); p.result = { ok: true };
    } else if (action === 'extendInspection') {
      if (p.revision !== st.promptRevision) return this._refuseAction(p, 'stale_inspection_view');
      p.result = cinderglassJobRequestExtension(this, state);
      if (!p.result.ok) this._refuseAction(p, p.result.reason);
    } else if (action === 'propose') {
      p.result = cinderglassJobPropose(this, state, p);
      if (!p.result.ok) this._refuseAction(p, p.result.reason);
    } else if (action === 'serviceStart') {
      const gate = this._presentationReady ? cinderglassJobServiceGate(this, state) : { ok: false, reason: 'admission_pending' };
      if (!gate.ok) return this._refuseAction(p, gate.reason);
      this._serviceActionId = ++st.serviceAttemptId; st.serviceActive = true; st.serviceProgressS = 0; p.result = { ok: true };
    } else if (action === 'serviceAbort') {
      cinderglassJobServiceAbort(this, state, 'aborted'); this._serviceActionId = null; st.serviceActive = false; p.result = { ok: true };
    } else if (action === 'receiveTala' || action === 'receiveBroker') {
      const recipient = action === 'receiveTala' ? 'tala' : 'broker';
      const q = cinderglassJobReceiveQuote(this, state, recipient);
      if (!q || q.quoteId !== p.quoteId) return this._refuseAction(p, 'quote_changed');
      p.result = this.registry?.get('cargo')?.receiveCinderglassPod?.(st.operationId, p.quoteId, p.token)
        || { ok: false, reason: 'cargo_owner_unavailable' };
      if (!p.result.ok) this._refuseAction(p, p.result.reason);
    } else if (action === 'leave') { this._leftAvailability = JSON.stringify(st.approachPrompt?.choices || []); st.promptRevision++; st.approachPrompt = null; this._promptSignature = null; this._closePrompts(); p.result = { ok: true }; }
    else if (action === 'keep') { st.keepAcknowledged = true; rememberFact(st, state.simTime, 'kept', 'You still physically possess the original. The recovery is unpaid and remains unfinished.'); p.result = { ok: true }; }
    else return this._refuseAction(p, 'unknown_action');
    st.promptRevision++; this._publish();
  },
  _refuseAction(p, reason) {
    const st = this._cg;
    if (p) p.result = { ok: false, reason };
    if (st && !this._destroying) {
      st.lastRefusal = { reason, revision: ++st.promptRevision };
      if (reason === 'dask_refused') st.actors.dask.dealRefused = true;
      this.bus?.emit('cinderglassJob:refused', st.lastRefusal); this._publish();
    }
    return p?.result || { ok: false, reason };
  },
  receiveAuthorization(operationId, quoteId, token) {
    if (operationId !== this._cg.operationId || token !== this.token() || !this._presentationReady || this._restoring) return null;
    return ['tala','broker'].map(r => cinderglassJobReceiveQuote(this, this.state, r)).find(q => q?.quoteId === quoteId) || null;
  },
  acceptReceive(receipt, joint) {
    const st = this._cg;
    if (st.custodyReceipt || receipt.operationId !== st.operationId || !nativeCinderglassAttachment(this, this.state, joint)) return false;
    st.custodyReceipt = { ...receipt }; st.pendingReceive = null;
    st.custody = receipt.recipient === 'tala' ? C.RECEIVED : C.BROKERED;
    st.entities[receipt.recipient === 'tala' ? 'cradleAttachmentId' : 'brokerAttachmentId'] = joint.id;
    st.phase = P.HANDOFF; st.promptRevision++;
    return true;
  },
  settlementAuthorization(operationId, receiptId) {
    const st = this._cg, r = st.custodyReceipt, pod = podEntity(this, this.state), recipient = r?.recipient;
    const receiver = currentRole(this, this.state, recipient === 'tala' ? 'cradleId' : 'brokerId');
    const joint = attachments(this)?.get(st.entities[recipient === 'tala' ? 'cradleAttachmentId' : 'brokerAttachmentId']);
    if (!r || st.settlement || operationId !== st.operationId || r.receiptId !== receiptId
      || r.source !== 'cargo:cinderglass' || !pod || pod.hull <= 0 || !receiver
      || pod.data.cinderglassReceiveReceipt !== receiptId || joint?.ownerId !== receiver.id || joint.targetId !== pod.id
      || !nativeCinderglassAttachment(this, this.state, joint)) return null;
    const baseCr = recipient === 'broker' ? r.condition === 'intact' ? 300 : 0 : r.condition === 'intact' ? 450 : 300;
    const refundCr = recipient === 'tala' && st.depositPaid && st.depositReceipt?.amount === 150 && !st.depositRefunded ? 150 : 0;
    if (!baseCr || r.baseCr !== baseCr || r.refundCr !== refundCr || r.amount !== baseCr + refundCr) return null;
    return { recipient, amount: baseCr + refundCr, baseCr, refundCr };
  },
  acceptSettlement(result) {
    const st = this._cg, auth = this.settlementAuthorization(result.operationId, result.receiptId);
    if (!auth || auth.amount !== result.creditedCr || auth.refundCr !== result.refundCr || auth.recipient !== result.recipient) return false;
    st.settlement = { ...result }; st.depositRefunded = auth.refundCr === 150;
    st.actors[auth.recipient].paid = true;
    cinderglassJobClose(st, this.state.simTime, auth.recipient === 'broker' ? O.SOLD_BROKER
      : auth.baseCr === 450 ? O.RETURNED_TALA : O.RETURNED_DAMAGED, { paidCr: result.creditedCr });
    rememberFact(st, this.state.simTime, 'paid', auth.recipient === 'broker' ? T.brokerPaid : cinderglassJobPaidText(st));
    return true;
  },
  settlementMatches(r) { const own = this._cg.settlement; return !!own && ['operationId','receiptId','recipient','creditedCr','baseCr','refundCr','key'].every(k => own[k] === r[k]); },
  _publishFacts() {
    for (const f of this._cg.rememberedFacts) if (!this._factsEmitted.has(f.id + f.text)) { this._factsEmitted.add(f.id + f.text); this.bus.emit('cinderglassJob:fact', f); }
  },
  _publish(force = true) {
    const st = this._cg, idle = [P.OFFER, P.CLOSED].includes(st.phase);
    const key = `${this.token()}:${st.phase}:${st.promptRevision}:${st.rememberedFacts.length}:${this.state.world?.currentSectorId}:${cinderglassJobOfferEligible(this.state)}:${this.state.ui?.dockedStationId}`;
    if (!force && idle && key === this._lastViewKey) return;
    if (!force && !idle && this.state.simTime < this._nextActiveViewAt) return;
    this._lastViewKey = key; this._nextActiveViewAt = this.state.simTime + 0.125;
    this.state.cinderglassJobToken = this.token(); this.state.cinderglassJobPresentationReady = this._presentationReady;
    this.state.cinderglassJobOffer = this._cg.offer?.spec || null;
    const view = publishCinderglassJobReadModel(this.state);
    this.bus?.emit('cinderglassJob:view', view);
  },
  _closePrompts() { this._cg.approachPrompt = null; this.bus?.emit('cinderglassJob:servicePrompt', null); this.bus?.emit('cinderglassJob:close', {}); },
  restoreFeatureState(data) {
    this._cg = restoreCinderglassJob(this.state, data); this._bindings.clear();
    this._needsRebind = true; this._invalidateLife(); this._closePrompts();
    this._factsEmitted = new Set(this._cg.rememberedFacts.map(f => f.id + f.text));
  },
  _retirePhysical() {
    if (!this.state || !this._cg || !this._bindings) return;
    this._destroying = true;
    cinderglassJobDismissConvoy(this, this.state);
    const svc = attachments(this), exact = [...this._bindings.entries()].map(([k]) => currentRole(this, this.state, k, true)).filter(Boolean);
    for (const e of exact) for (const a of svc?.listForEntity(e.id) || []) if (a.state === 'active'
      && (a.ownerId === e.id && a.ownerGeneration === e.occupantGeneration || a.targetId === e.id && a.targetGeneration === e.occupantGeneration)) svc.cut(a.id, null, 'cinderglass_teardown');
    for (const e of exact) if (this.state.entities?.get(e.id) === e) this.helpers.removeEntity?.(e.id);
    this._bindings.clear(); this._destroying = false;
  },
  destroy() {
    if (!this.state) return;
    this._retirePhysical();
    for (const off of this._subs || []) if (typeof off === 'function') off();
    this._subs = []; this._serviceActionId = null; this._closePrompts(); uninstallCinderglassJobSave(this);
    this.state.cinderglassJobOffer = null; this.state.cinderglassJobView = null;
  },
};
export function createCinderglassJobSystem() { return Object.create(cinderglassJobSystem); }
export function ensureCinderglassJobState(state) {
  state.world ||= {};
  if (state.world.cinderglassJob?.version !== 1) state.world.cinderglassJob = createCinderglassJobState();
  return state.world.cinderglassJob;
}
export function resetCinderglassJobState(state) { state.world ||= {}; return state.world.cinderglassJob = createCinderglassJobState(); }
export function createCinderglassJobSystemFactory() { return createCinderglassJobSystem; }
