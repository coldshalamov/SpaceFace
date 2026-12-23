// RATCHET: one simulation owner for the bench, its machines and work orders.
// All decisions arrive through promptDeck; movement and contacts stay with native physics.
import { workshopAftermath, workshopNextWork } from './aftermath.js';
import { installRelayCargoImpacts } from './cargoImpact.js';
import { PART_LIST, PARTS, MOUNTS } from './parts.js';
import { createRigPhysicsAdapter, connectedPartIds } from './physics.js';
import { createWorkshopJobs, RIG_JOB_DEFS, rigJobAvailability } from './jobs.js';
import { captureRigWorkshop, restoreRigWorkshop } from './persistence.js';
import { explainWorkshopReason, PART_BUTTONS } from './text.js';
import { isRacingCorridorSession } from '../../world/racingCorridor.js';
import { isGuidedOnboardingActive, isOpeningSettling } from '../../onboarding/opportunityAdmission.js';
import { readTensionSensors } from '../../systems/tensionDirector.js';
import { WANTED_TIER, wantedTierFor } from '../../systems/heat.js';



const owners = new WeakMap();
const dist = (a, b) => Math.hypot((a?.x || 0) - (b?.x || 0), (a?.z || 0) - (b?.z || 0));
const clone = value => JSON.parse(JSON.stringify(value));
const finite = n => typeof n === 'number' && Number.isFinite(n);
const at = e => e && e.alive !== false && e.pos;
const speed = e => Math.hypot(e?.vel?.x || 0, e?.vel?.z || 0);
const BENCH_RADIUS = 150;
const cleanName = name => String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32);

const wanted = state => wantedTierFor(state.player?.heat) !== WANTED_TIER.NONE;

function missionStillOwnsForeground(state) {
  // The opening keeps the glass for the first job; a wanted pilot has other business.
  if (isOpeningSettling(state) || wanted(state)) return true;
  const active = state.missions?.active;
  if (!Array.isArray(active)) return false;
  const now = state.simTime || 0;
  const trackedId = state.ui?.trackedMissionId;
  const course = state.nav?.waypoint;
  const routeId = course?.kind === 'mission' ? course.missionId : null;
  if (trackedId == null && routeId == null) return false;
  return active.some(mission => mission?.status === 'active' && finite(mission.deadline_s)
    && mission.deadline_s > now && mission.id != null && (mission.id === trackedId || mission.id === routeId));
}

function encounterStillOwnsForeground(state) {
  const live = state?.encounterDirector?.live;
  if (!live || typeof live !== 'object' || Array.isArray(live)) return false;
  const sectorId = state.world?.currentSectorId;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  const timedChoice = Object.values(live).some(encounter => encounter && encounter.phase === 'offer'
    && encounter.offerConsumed !== true
    && (!encounter.sectorId || encounter.sectorId === sectorId)
    && Number.isFinite(encounter.deadlineAt) && encounter.deadlineAt > now
    && Array.isArray(encounter.shape?.choices) && encounter.shape.choices.length > 0);
  if (timedChoice) return true;

  // A live combat record may persist after its ships have moved across the sector. Reuse the
  // canonical tension read model so only an actual nearby exchange holds this optional intro.
  return readTensionSensors(state).nearbyCombat > 0;
}

export function freshRigWorkshop(state) {
  return { version: 1, schemaVersion: 1, ownerId: `rig-workshop:${state.meta?.seed ?? state.seed ?? state.run?.seed ?? 0}`,
    bench: null, rigs: [], activeRigId: null, stock: 8, jobs: {}, activeJobId: null, receipts: [],
    introduced: false, templatesSeeded: false, signatureDone: false, preview: null, undo: null,
    introPending: false, prompt: null, revision: 0, declinedUntil: 0 };
}

export function isWorkshopAdventure(state) {
  return state.mode === 'flight' && !state.ui?.docked && state.timeScale !== 0
    && (!state.run?.kind || ['adventure', 'campaign'].includes(state.run.kind))
    && !state.survival?.active && !state.racing?.active && !state.race?.active
    && !state.orbitalGallery?.active
    && !state.tutorial?.active && !state.replay?.active && !state._ephemeralRacing
    && !state.physicsVenueSession && !state.physicsVenue?.active && !isRacingCorridorSession(state);
}

/** The director and guaranteed ordinary-flight approach use the same owner, never duplicate yards. */
export const rigWorkshopEncounter = Object.freeze({
  fire(director, live, state) {
    const owner = owners.get(state);
    if (!owner?.discover()) {
      if (typeof director?.abort === 'function') director.abort(live, 'workshop_unavailable');
      return;
    }
    if (typeof director?.resolve === 'function') director.resolve(live, 'workshop_charted', { speak: false });
  },
  tick() {},
});

export function createRigWorkshopSystem() {
  return {
    name: 'rigWorkshop',
    init(ctx) {
      const sequenceFloor = Math.max(this._sequence || 0, owners.get(ctx.state)?._sequence || 0,
        ctx.state.rigWorkshop?.prompt?.revision || 0);
      this.destroy();
      const prior = owners.get(ctx.state);
      if (prior && prior !== this) prior.destroy();
      this.ctx = ctx; this.state = ctx.state; this.bus = ctx.bus; this.helpers = ctx.helpers || {};
      this.state.rigWorkshop ||= freshRigWorkshop(this.state);
      this.physics = createRigPhysicsAdapter(ctx);
      this.jobs = createWorkshopJobs({ state: this.state, bus: this.bus, physics: this.physics,
        feedback: (kind, text, position) => this.feedback(kind, text, position) });
      this._unsubs = [installRelayCargoImpacts(ctx)]; this._actions = new Map(); this._sequence = sequenceFloor;
      this._lastRefresh = -Infinity; this._near = false; this._wasFlying = false; this._farPromptOffered = false;
      const on = (name, fn) => this._unsubs.push(this.bus.on(name, fn));
      on('rigWorkshop:choose', payload => this.choose(payload));
      on('rigWorkshop:edited', payload => {
        this.feedback('edit', payload?.text || 'Connection made; the new mass is real.');
        this._showBench();
      });
      on('rigWorkshop:failed', payload => { this.feedback('reject', explainWorkshopReason(payload?.reason || 'Connection did not seat; no stock spent.')); this._showBench(); });
      on('rigWorkshop:strain', () => this.feedback('warning', 'Connection straining — ease thrust or shorten the lever.'));
      on('rigWorkshop:jointBroken', () => this.feedback('warning', 'A joint let go; recover the loose part.'));
      on('entity:killed', receipt => this.jobs.recordLoss(this.workshop, receipt));
      on('sector:exit', () => this._close());
      on('player:docked', () => this._close());
      on('save:restoring', () => this._close());
      on('save:loaded', () => { this._near = false; this._lastRefresh = -Infinity; this._close(); });
      on('game:newGame', () => this.newGame());
      owners.set(this.state, this);
    },

    get workshop() { return this.state.rigWorkshop; },
    get activeRig() { return this.workshop.rigs.find(r => r.id === this.workshop.activeRigId) || this.workshop.rigs[0] || null; },
    get player() { return this.state.entities?.get(this.state.playerId); },
    _home() { return this.workshop.bench?.sectorId === this.state.world?.currentSectorId; },
    _returningToBench() {
      const sectorId = this.workshop.bench?.sectorId;
      return !!sectorId && !this._home() && this.state.nav?.route?.legs?.at(-1)?.to === sectorId;
    },
    _atBench() { return this._home() && at(this.player) && dist(this.player.pos, this.workshop.bench.pos) <= BENCH_RADIUS; },
    _alongside() {
      const pos = this.player?.pos;
      return pos && this.activeRig?.partIds.some(id => {
        const part = this.state.entities.get(id);
        return at(part) && dist(part.pos, pos) < BENCH_RADIUS;
      });
    },
    _rigAtBench() {
      const rig = this.activeRig;
      return !!rig && rig.partIds.every(id => {
        const e = this.state.entities?.get(id);
        return !e || e.alive === false || dist(e.pos, this.workshop.bench.pos) <= BENCH_RADIUS + 50;
      });
    },
    _editable() {
      if (!this._atBench()) return 'Return to the physical bench to change a rig.';
      if (this.activeRig?.power) return 'Cut mover power before changing this rig.';
      if (!this._rigAtBench()) return 'The selected rig is still outside the yard. Recover and tow it back first.';
      if (speed(this.player) > 8) return 'Brake before changing connections.';
      return null;
    },

    discover() {
      if (!isWorkshopAdventure(this.state) || isGuidedOnboardingActive(this.state)) return false;
      this.place();
      if (!this.workshop.bench) return false;
      if (missionStillOwnsForeground(this.state) || encounterStillOwnsForeground(this.state) || this._returningToBench()) {
        this._deferIntro();
      } else if (this._atBench()) {
        this.workshop.introPending = false;
        this.workshop.introduced = true;
        this._showBench();
      } else this._showIntro();
      return true;
    },

    place() {
      const w = this.workshop;
      if (!w.bench) {
        const player = this.player, sectorId = this.state.world?.currentSectorId;
        if (!at(player) || !sectorId) return false;
        // A stable physical pocket near the first ordinary approach, found once and then saved.
        // We never chase the player with a moving workshop.
        const candidates = [];
        for (let ring = 0; ring < 3; ring += 1) for (let i = 0; i < 12; i += 1) {
          const angle = i * Math.PI / 6, radius = 190 + ring * 110;
          candidates.push({ x: player.pos.x + Math.cos(angle) * radius, z: player.pos.z + Math.sin(angle) * radius });
        }
        const clear = p => !(this.state.entityList || []).some(e => e.alive !== false && e.collides !== false
          && e.id !== this.state.playerId && dist(e.pos, p) < (e.radius || 1) + 110);
        const pos = candidates.find(clear);
        if (!pos) return false; // retry after the player leaves the crowded start pocket
        w.bench = { sectorId, pos, entityId: null };
      }
      if (!this._home()) return false;
      if (!w.bench.entityId) {
        const p = w.bench.pos;
        const e = this.physics.spawnBody({ type: 'payload', pos: { x: p.x, z: p.z + 90 },
          radius: 22, mass: 100000, hull: 10000, hullMax: 10000, collides: true,
          flags: { persistent: true, invuln: true },
          physicsBody: { schemaVersion: 1, dynamic: false, shape: 'ball', radius: 22, mass: 100000, material: 'wreck', revision: 0 },
          data: { name: 'RATCHET · Physical Rig Workshop', placeId: 'place_maintenance_gantry', placeTargetRadius: 22,
            poi: true, rigWorkshopOwner: w.ownerId, rigWorkshopRole: 'bench', persistenceOwner: 'rigWorkshop',
            sectorId: w.bench.sectorId, homeSectorId: w.bench.sectorId, transientSector: false, salvagePool: {}, payloadType: 'rig_workshop' } });
        if (e) w.bench.entityId = e.id;
      }
      // The physics adapter owns a durable creation latch. Re-entry cannot copy the loan machines.
      this.physics.ensureTemplates(w);
      if (!w.activeRigId && w.rigs.length) w.activeRigId = w.rigs[0].id;
      return true;
    },

    update(dt, state = this.state) {
      if (state !== this.state || !finite(dt) || dt <= 0) return;
      const flying = isWorkshopAdventure(state);
      if (!flying) { if (this._wasFlying) this._close(); this._wasFlying = false; this._near = false; return; }
      this._wasFlying = true;
      const offersDeferred = isGuidedOnboardingActive(state);
      // Retained machinery and work keep running; only a new automatic yard waits for the guide.
      if (this.workshop.bench || !offersDeferred) this.place();
      this.physics.update(dt, this.workshop);
      this.jobs.update(this.workshop);
      if (wanted(state)) {
        this._yieldToHeat();
        return;
      }
      const now = state.simTime || 0;
      const near = this._atBench();
      if (!offersDeferred) {
        const alongside = !near && this._alongside();
        if (!alongside) this._dismissedRig = null;
        if (near) { this._farPromptOffered = false; this._usedBench = true; }
        const foregroundBusy = missionStillOwnsForeground(state) || encounterStillOwnsForeground(state);
        if (foregroundBusy) this._deferIntro();
        const canOffer = !foregroundBusy && !this._returningToBench() && now >= (this.workshop.declinedUntil || 0);
        if (near && !this._near && canOffer) {
          this.workshop.introPending = false;
          this.workshop.introduced = true;
          this._showBench();
        } else if ((!this.workshop.introduced || this.workshop.introPending) && !this.workshop.prompt
          && this.workshop.bench && canOffer) {
          this._showIntro();
        } else if (!near && this._near && this._page !== 'intro') {
          this.physics.cancelPreview(this.workshop);
          this._close();
        }
        this._near = !foregroundBusy && near;
        // Field verbs stay reachable through the same deck once the bench falls behind.
        if (!near && this.activeRig && !this.workshop.prompt && canOffer) {
          if (alongside) {
            this._farPromptOffered = false;
            if (this._dismissedRig !== this.activeRig || now - this._lastRefresh >= 0.75) {
              this._lastRefresh = now;
              this._showField(false, true);
            }
          } else if (!this._farPromptOffered && (this._usedBench || this.workshop.activeJobId || !this._rigAtBench())) {
            this._farPromptOffered = true; this._showAway();
          }
        }
      } else if (!this.workshop.prompt) return;
      if (now - this._lastRefresh >= 0.75) {
        this._lastRefresh = now;
        if (this._page === 'field') this._showField();
        else if (this._page === 'bench') this._showBench();
        else if (this._page === 'preview') {
          const preview = this.workshop.preview;
          if (preview) this.physics.previewEdit(this.workshop, preview);
          this._showPreview();
        }
      }
    },

    choose(payload) {
      const prompt = this.workshop.prompt;
      if (!prompt || payload?.promptId !== prompt.id || payload.revision !== prompt.revision) return false;
      if (wanted(this.state)) { this._yieldToHeat(); return false; }
      if (this._page === 'intro' && missionStillOwnsForeground(this.state)) {
        this._deferIntro();
        return false;
      }
      const action = this._actions.get(payload.choiceId);
      if (!action) return false;
      this._actions.clear(); // consume before action; repeated taps cannot commit twice
      action();
      // A refusal may occur between showing a choice and pressing it (the rig
      // moved, power changed, or the player crossed the yard edge). The deck has
      // consumed that page; always leave the pilot another usable route.
      if (this.workshop.prompt && !this._actions.size) {
        if (!isWorkshopAdventure(this.state)) { this._close(); this._near = false; }
        else this._atBench() ? this._showBench() : this._showField();
      }
      return true;
    },

    dispatch(action, args = {}) {
      if (!isWorkshopAdventure(this.state)) return { ok: false, reason: 'Workshop controls are available during Adventure flight.' };
      const w = this.workshop;
      const rig = this.activeRig;
      const previousNotice = w.notice;
      const editActions = new Set(['part', 'preview', 'commit', 'undo', 'repair', 'rename']);
      if (editActions.has(action)) {
        const reason = this._editable();
        if (reason) { this.feedback('reject', reason); this._showBench(); return { ok: false, reason }; }
      }
      let result = { ok: true };
      if (action === 'open') {
        this.place();
        this._dismissedRig = null;
        if (this._atBench()) this._showBench();
        else if (this._alongside()) this._showField();
        else this._showIntro();
      }
      else if (action === 'visit') { w.introPending = !this._home(); this.jobs.guide(w, 'bench'); this._close(); }
      else if (action === 'later' || action === 'close') {
        if (this._page === 'intro') w.introPending = false;
        else if (!this._atBench() && this._alongside()) {
          this._dismissedRig = this.activeRig;
          this._dismissedAction = this._fieldAction;
        }
        this.physics.cancelPreview(w); w.declinedUntil = (this.state.simTime || 0) + 20; this._close();
      } else if (action === 'selectRig') {
        if (!w.rigs.some(r => r.id === args.rigId)) return { ok: false, reason: 'That rig is not in your workshop.' };
        this.physics.cancelPreview(w); w.activeRigId = args.rigId; this._atBench() ? this._showBench() : this._showField();
      } else if (action === 'part') {
        this._part = args.partType;
        if (rig && !rig.partIds.length && this._part === 'frame') {
          this._parent = null;
          result = this.physics.previewEdit(w, { rigId: rig.id, partType: 'frame', mount: 'front' });
          this._showPreview();
        } else this._showParents();
      }
      else if (action === 'preview') {
        result = this.physics.previewEdit(w, { rigId: rig?.id, partType: args.partType || this._part,
          parentId: args.parentId ?? this._parent, mount: args.mount || 'front' });
        this._showPreview();
      } else if (action === 'commit') { result = this.physics.commitPreview(w); this._showBench(); }
      else if (action === 'cancel') { result = this.physics.cancelPreview(w) || { ok: true }; this._showBench(); }
      else if (action === 'undo') { result = this.physics.undoEdit(w); if (result.ok) this.feedback('undo', 'Edit undone; the part is back on the bench.'); this._showBench(); }
      else if (action === 'repair') { result = this.physics.repair(w, rig?.id); if (result.ok) this.feedback('repair', 'Repair recorded; broken connections reseat.'); this._showBench(); }
      else if (action === 'couple') { result = this.physics.coupleShip(w, rig?.id); this._atBench() ? this._showBench() : this._showField(); }
      else if (action === 'release') { result = this.physics.releaseShip(w, rig?.id); this._atBench() ? this._showBench() : this._showField(); }
      else if (action === 'power') { result = this.physics.setPower(w, rig?.id, args.on ?? !rig?.power); this._atBench() ? this._showBench() : this._showField(); }
      else if (action === 'jobs') this._showJobs();
      else if (action === 'acceptJob') {
        if (!this._atBench()) return { ok: false, reason: 'Accept a work order at the bench.' };
        result = this.jobs.accept(w, args.id); this._showField();
      } else if (action === 'capture') {
        const job = w.jobs[w.activeJobId], candidates = this._captureCandidates();
        const rigBodies = (rig?.partIds || []).map(id => this.state.entities.get(id)).filter(e => at(e));
        const cargo = args.cargoId ? candidates.find(e => e.id === args.cargoId) : candidates
          .filter(e => !(w.rigs || []).some(r => this.physics.isCargoSecured(w, r.id, e.id)))
          .sort((a, b) => Math.min(...rigBodies.map(p => dist(p.pos, a.pos))) - Math.min(...rigBodies.map(p => dist(p.pos, b.pos))))[0];
        result = cargo ? this.physics.captureCargo(w, rig?.id, cargo.id) : { ok: false, reason: job
          ? 'No unsecured originals; mark them or bring a loose payload.'
          : 'Approach a loose payload you own, or take a job at the bench.' };
        if (result.ok) { this.jobs.update(w); this.feedback('edit', 'Cargo secured; its mass pulls through your connections.'); }
        this._showField();
      } else if (action === 'releaseCargo') {
        const cargoId = args.cargoId ?? rig?.cargoIds?.[rig.cargoIds.length - 1];
        result = this.physics.releaseCargo(w, rig?.id, cargoId); this._showField();
      } else if (action === 'deliver') { result = this.jobs.deliver(w, args.jobId || w.activeJobId, args.selection || null); this._showField(); }
      else if (action === 'finishPartial') { result = this.jobs.settlePartial(w); this._showJobs(); }
      else if (action === 'guide') {
        if (!args.target && w.activeJobId) this._showGuide();
        else { result = this.jobs.guide(w, args.target, args.selection || null); this._showField(); }
      }
      else if (action === 'recover') {
        const broken = (rig?.connections || []).find(c => c.state === 'broken' || c.state === 'detached');
        const joined = rig ? connectedPartIds(rig) : new Set();
        const loose = (rig?.partIds || []).map(id => this.state.entities.get(id))
          .filter(e => at(e) && !joined.has(e.id)).sort((a, b) => dist(a.pos, this.player?.pos) - dist(b.pos, this.player?.pos));
        const body = loose[0] || this.state.entities.get(broken?.childId ?? rig?.partIds?.[0]);
        const recovered = this.physics.recover?.(w, rig?.id);
        if (recovered?.ok) result = recovered;
        else if (body && body.alive !== false) {
          this.bus.emit('ui:setCourse', { pos: { x: body.pos.x, z: body.pos.z }, label: `${rig.name} · RECOVERY`,
            reason: 'Couple to the surviving assembly and tow it back.', waypointKind: 'local', autopilot: false, targetEntityId: body.id });
          this.feedback('recover', 'Marked the survivor; recovery moves the same machine.');
        } else result = { ok: false, reason: 'No part survived; fit a new keel from reclaimed stock.' };
        this._atBench() ? this._showBench() : this._showField();
      } else if (action === 'rename') {
        const name = cleanName(args.name);
        if (!rig || !name) return { ok: false, reason: 'Give the rig a readable name.' };
        rig.name = name; rig.revision = (rig.revision || 0) + 1; this._showBench();
      } else return { ok: false, reason: 'Unknown workshop action.' };
      if (result?.ok === false) this.feedback('reject', explainWorkshopReason(result.reason));
      else if (w.notice && w.notice !== previousNotice && ['commit', 'couple', 'power', 'recover'].includes(action))
        this.feedback(action === 'recover' ? 'recover' : 'edit', w.notice);
      w.revision = (w.revision || 0) + 1;
      this.bus.emit('rigWorkshop:changed', { revision: w.revision, action });
      return result || { ok: true };
    },

    feedback(kind, text, position) {
      this.bus.emit('rigWorkshop:feedback', { id: `rig-feedback:${++this._sequence}`, kind, text,
        ...(position ? { position: { x: position.x, z: position.z } } : {}) });
      this.workshop.lastFeedback = { kind, text, time: this.state.simTime || 0 };
    },
    _yieldToHeat() {
      if (this._page === 'intro') this._deferIntro();
      else if (this.workshop.prompt) { this.physics.cancelPreview(this.workshop); this._close(); }
      this._near = this._farPromptOffered = false;
    },
    _show(page, title, detail, options, status = null) {
      if (wanted(this.state)) { this._yieldToHeat(); return false; }
      if (!isWorkshopAdventure(this.state)) return false;
      const signature = JSON.stringify({ page, title, detail, status, options: options.map(({ id, label, disabled, cancel }) => ({ id, label, disabled, cancel })) });
      if (this._promptSignature === signature && this.workshop.prompt && this._actions.size) return true;
      this._page = page; this._promptSignature = signature;
      const revision = ++this._sequence;
      this._actions = new Map(options.filter(o => !o.disabled).map(o => [o.id, o.run]));
      this.workshop.prompt = { id: 'rig-workshop', title, detail, status, revision,
        options: options.map(({ run, ...spec }) => spec) };
      this.bus.emit('rigWorkshop:prompt', clone(this.workshop.prompt));
      return true;
    },
    _option(id, label, action, args, extra = {}) { return { id, label, run: () => this.dispatch(action, args), ...extra }; },
    _close() {
      if (this.workshop?.prompt) this.bus.emit('rigWorkshop:promptClosed', { id: this.workshop.prompt.id });
      if (this.workshop) this.workshop.prompt = null;
      this._actions?.clear(); this._page = null; this._promptSignature = null;
    },
    _deferIntro() {
      if (this._page !== 'intro') return;
      this.workshop.introduced = false;
      this._close();
    },
    _showIntro() {
      const offered = this._show('intro', 'Ratchet', '', [
          this._option('visit', this._home() ? 'Mark bench' : 'Plot course', 'visit'),
          this._option('later', 'Not now', 'later', {}, { cancel: true }),
        ]);
      if (offered) {
        this.workshop.introPending = true;
        this.workshop.introduced = true;
      }
      return offered;
    },
    _showBench() {
      if (wanted(this.state)) { this._yieldToHeat(); return; }
      if (!this._atBench()) { this._showField(); return; }
      this.workshop.introPending = false;
      this.workshop.introduced = true;
      const w = this.workshop, rig = this.activeRig;
      if (!rig) { this._show('bench', 'RATCHET · Bringing the rigs out', 'The bodies are entering the yard; hold position.', [this._option('close', 'Keep flying', 'close', {}, { cancel: true })]); return; }
      const live = rig.partIds.map(id => this.state.entities.get(id)).filter(e => at(e));
      const mass = Math.round(live.reduce((sum, e) => sum + (e.mass || 0), 0));
      const damaged = live.filter(e => e.hull < e.hullMax).length;
      this._show('bench', `${rig.name} · ${rig.partIds.length} parts`,
        `${mass} t · ${w.stock} spares${damaged ? ` · ${damaged} damaged` : ''}`,
        [
          { id: 'edit', label: 'Build · six parts', run: () => this._showParts() },
          this._option('couple', 'Couple ship', 'couple'),
          this._option('release', 'Release tow', 'release'),
          this._option('power', rig.power ? 'Cut mover power' : 'Enable movers', 'power'),
          { id: 'care', label: 'Repair · undo · name', run: () => this._showCare() },
          { id: 'rigs', label: 'Choose machine', run: () => this._showRigs() },
          this._option('jobs', 'Outside jobs', 'jobs'),
          this._option('close', 'Take a test pull', 'close', {}, { cancel: true }),
        ]);
    },
    _showParts() {
      const empty = !this.activeRig?.partIds.length;
      this._show('parts', empty ? 'A new keel · the same name' : 'Six parts · one honest machine',
        empty ? 'The machine was lost; fit a new keel — its name and history stay.'
          : 'Choose a part, a parent, a mount; stock is spent only when it seats.',
        [...PART_LIST.map(p => this._option(`part:${p.id}`, PART_BUTTONS[p.id], 'part', { partType: p.id }, { disabled: empty && p.id !== 'frame' })),
          this._option('cancel', 'Back to rig', 'cancel', {}, { cancel: true })]);
    },
    _showParents() {
      const rig = this.activeRig, part = PARTS[this._part];
      if (!part || !rig) return this._showParts();
      this._show('parent', `${part.label} · choose a connection`, part.cue || part.purpose,
        [...rig.partIds.map((id, i) => ({ id: `parent:${id}`, label: `${i + 1}. ${PARTS[this.state.entities.get(id)?.data?.rigWorkshop?.partType]?.label || 'Surviving part'}`,
          run: () => { this._parent = id; this._showMounts(); } })), this._option('cancel', 'Cancel', 'cancel', {}, { cancel: true })]);
    },
    _showMounts() {
      const mounts = Array.isArray(MOUNTS) ? MOUNTS : Object.keys(MOUNTS).filter(m => !['left', 'right'].includes(m));
      this._show('mount', 'Where should it sit?', 'Front and rear keep the load in line; reach costs leverage.',
        [...mounts.map(m => this._option(`mount:${typeof m === 'string' ? m : m.id}`, typeof m === 'string' ? ({ front: 'Front', rear: 'Rear', port: 'Left', starboard: 'Right', reach: 'Extended reach' }[m] || m) : m.label,
          'preview', { parentId: this._parent, mount: typeof m === 'string' ? m : m.id })), this._option('cancel', 'Cancel', 'cancel', {}, { cancel: true })]);
    },
    _showPreview() {
      const p = this.workshop.preview;
      if (!p) return this._showBench();
      this._show('preview', `${p.valid ? 'Connection preview' : 'Cannot connect here'} · ${PARTS[p.partType]?.label || 'Part'}`,
        p.valid ? `${(p.warnings || []).join(' ') || 'The outline shows the real footprint.'} One reclaimed part after it seats.` : explainWorkshopReason(p.reason),
        [this._option('commit', 'Fit this part', 'commit', {}, { disabled: !p.valid }),
          { id: 'mounts', label: p.seed ? 'Choose a part' : 'Try another position', run: () => p.seed ? this._showParts() : this._showMounts() },
          this._option('cancel', 'Cancel · spend nothing', 'cancel', {}, { cancel: true })],
        p.valid ? 'Preview · no stock spent' : 'Invalid · no stock spent');
    },
    _showCare() {
      this._show('care', `${this.activeRig?.name || 'Rig'} · keep it working`,
        'Undo hits the last fitting; repair or recovery keeps its scars.', [
          this._option('undo', 'Undo last workshop fit', 'undo', {}, { disabled: !this.workshop.undo }),
          this._option('repair', 'Repair · reseat parts', 'repair'),
          this._option('recover', 'Recover originals', 'recover'),
          { id: 'name', label: 'Name this machine', run: () => this._show('name', 'Name your machine', 'Its name survives damage, repair, and Continue.',
            ['Little Mule', 'Bad Idea, Improved', 'The Patient Argument'].map(name => this._option(`name:${name}`, name, 'rename', { name })).concat(this._option('cancel', 'Keep current name', 'cancel', {}, { cancel: true }))) },
          this._option('back', 'Back to bench', 'cancel', {}, { cancel: true }),
        ]);
    },
    _showRigs() {
      this._show('rigs', 'Two originals · both yours to alter', 'Choosing never spawns a copy; the other stays parked.',
        this.workshop.rigs.map(r => this._option(`rig:${r.id}`, `${r.name}${r.modified ? ' · modified' : ''}`, 'selectRig', { rigId: r.id })).concat(this._option('back', 'Back', 'cancel', {}, { cancel: true })));
    },
    _showJobs() {
      const w = this.workshop;
      this._show('jobs', 'RATCHET · useful trouble outside the yard',
        w.activeJobId ? 'One order at a time.' : 'Settle both local orders with a surviving original to earn the relay.',
        [...RIG_JOB_DEFS.map(d => ({ id: `job:${d.id}`, label: `${d.title}${w.jobs[d.id]?.settled ? ' · done' : !rigJobAvailability(w, d.id).ok ? ' · earn crew trust' : ''}`, disabled: false,
          run: () => w.jobs[d.id]?.settled ? this._showAftermath(d.id) : this._show('offer', d.title, `${d.description} ${d.lesson} ${rigJobAvailability(w, d.id).reason || ''} Up to ${d.pay * d.count} cr, per surviving original.`,
            [this._option('accept', 'Accept this work order', 'acceptJob', { id: d.id }, { disabled: !!w.activeJobId || !rigJobAvailability(w, d.id).ok }),
              this._option('refuse', 'Leave it on the board', 'cancel', {}, { cancel: true })]) })),
          ...(w.activeJobId ? [this._option('guide', 'Mark a destination', 'guide'),
            { id: 'partial', label: 'Settle partial work', run: () => this._show('close-order', 'Settle the work done?', 'You keep recorded payments; undelivered cargo cannot pay later.',
              [this._option('finish', 'Close remaining work', 'finishPartial'), this._option('cancel', 'Keep recovering cargo', 'cancel', {}, { cancel: true })]) }] : []),
          this._option('back', 'Back to rig', 'cancel', {}, { cancel: true }),
        ]);
    },
    _showAftermath(id) {
      const w = this.workshop, view = workshopAftermath(this.state, w, id);
      if (!view) { this._showJobs(); return; }
      const receiverGeneration = view.receiver?.occupantGeneration;
      const mark = (original = null) => {
        const current = workshopAftermath(this.state, this.workshop, id);
        const line = original && current?.originals.find(o => o.id === original.id && o.generation === original.generation && o.token === original.token);
        const target = original ? line && this.state.entities.get(line.id) : current?.receiver;
        if (!isWorkshopAdventure(this.state) || this.workshop !== w || current?.job !== view.job || !target || (original && !current.nearby) || (!original && (target !== view.receiver || target.occupantGeneration !== receiverGeneration))) {
          this.feedback('reject', 'That receiving site changed; read the ticket again.');
          this._showAftermath(id); return;
        }
        this.bus.emit('ui:setCourse', { pos: { x: target.pos.x, z: target.pos.z }, targetEntityId: target.id,
          sectorId: current.job.sectorId, autopilot: false, waypointKind: 'local', arrivalRadius: 65,
          label: original ? line.name : `${current.title} · RECEIVING CREW`,
          reason: 'Return to the receiving site; the cargo is theirs.' });
        this._close();
      };
      this._show('aftermath', `${view.title} · ${view.nearby ? 'receiving crew' : 'settled ticket'}`,
        view.nearby ? view.detail : 'Return to the original gantry for the account.', [
          { id: 'return', label: 'Mark original receiving gantry', disabled: !view.receiver, run: () => mark() },
          ...(view.nearby ? view.originals.map(o => ({ id: `received:${o.id}`, label: `${o.name} · ${o.integrity}% · crew custody`, run: () => mark(o) })) : []),
          { id: 'next-work', label: 'Ask the crew what work follows', disabled: !view.nearby, run: () => this._showWorkHandoff(id) },
          { id: 'read', label: 'Read current receiving account', disabled: !view.nearby, run: () => this._showAftermath(id) },
          { id: 'back', label: 'Back to work board', run: () => this._showJobs() },
          this._option('leave', 'Leave the crew to work', 'close', {}, { cancel: true }),
        ], view.account);
    },
    _showWorkHandoff(id) {
      const w = this.workshop, view = workshopAftermath(this.state, w, id);
      if (!isWorkshopAdventure(this.state) || !view?.nearby) { this._showAftermath(id); return; }
      const next = workshopNextWork(w);
      const stillHere = () => {
        const current = workshopAftermath(this.state, this.workshop, id);
        return isWorkshopAdventure(this.state) && this.workshop === w && current?.job === view.job
          && current.nearby && current.receiver === view.receiver;
      };
      const proceed = action => {
        if (!stillHere()) { this.feedback('reject', 'Return to the receiving crew to continue.'); this._showAftermath(id); return; }
        // Re-read after an interruption; a new order must not inherit an old card's advice.
        const current = workshopNextWork(w);
        if (current.kind !== next.kind || current.id !== next.id) { this._showWorkHandoff(id); return; }
        action();
      };
      this._show('work-handoff', next.title, next.detail, [
        ...(next.kind === 'active' ? [{ id: 'current-order', label: 'Read current order destinations', run: () => proceed(() => this._showGuide()) }] : []),
        { id: 'bench-return', label: 'Mark original workshop bench · no autopilot', run: () => proceed(() => { this.jobs.guide(w, 'bench'); this._close(); }) },
        { id: 'back', label: 'Back to receiving account', run: () => this._showAftermath(id) },
        this._option('leave', 'Leave the crew to work', 'close', {}, { cancel: true }),
      ]);
    },
    _showGuide() {
      const job = this.workshop.jobs[this.workshop.activeJobId];
      if (!job) { this.jobs.guide(this.workshop, 'bench'); this._showField(); return; }
      this._show('guide', 'Destination', '', [
        { id: 'pickup', label: 'Choose remaining original', run: () => this._showOriginalCourses() },
        this._option('receiver', 'Receiving gantry', 'guide', { target: 'receiver' }),
        this._option('bench', 'Workshop bench', 'guide', { target: 'bench' }),
        this._option('back', 'Back to rig', 'cancel', {}, { cancel: true }),
      ]);
    },
    _showOriginalCourses() {
      const lines = this.jobs.remainingCourses(this.workshop);
      this._show('original-courses', 'Which load next?',
        'Choose a surviving original; the course follows it.',
        [...lines.map(line => this._option(`original:${line.id}:${line.generation}`,
          `${line.name} · ${Math.round(line.mass * 10) / 10} t · ${line.integrity}% · ${line.distance} WU`,
          'guide', { target: 'pickup', selection: { jobId: line.jobId, id: line.id, generation: line.generation, token: line.token } })),
          this._option('receiver', 'Mark receiving gantry', 'guide', { target: 'receiver' }),
          { id: 'back', label: 'Back to destinations', run: () => this._showGuide() }],
        lines.length ? 'Original bodies, not replacement stock' : 'No loose surviving originals here');
    },
    _showAway() {
      if (!this.activeRig) return;
      this._show('away', this.activeRig.name, '', [
        this._option('recover', 'Recover rig', 'recover'),
        { id: 'more', label: 'More', run: () => this._show('courses', this.activeRig.name, '', [
          this._option('bench', 'Mark bench', 'guide', { target: 'bench' }),
          ...(this.workshop.activeJobId ? [this._option('guide', 'Mark cargo', 'guide', { target: 'pickup' })] : []),
          this._option('close', 'Dismiss', 'close', {}, { cancel: true }),
        ]) },
        this._option('close', 'Dismiss', 'close', {}, { cancel: true }),
      ]);
    },
    _captureCandidates() {
      const w = this.workshop, job = w.jobs[w.activeJobId];
      const originalIds = new Set((job?.cargo || []).filter(c => !c.paid && !c.lost).map(c => c.id));
      return (this.state.entityList || []).filter(e => {
        if (!at(e) || e.type !== 'payload' || e.data?.rigWorkshop || e.physicsBody?.dynamic === false
          || e.data?.rigWorkshopCargo?.delivered || e.data?.rigWorkshopDelivered) return false;
        if (originalIds.has(e.id)) return true;
        const owner = e.data?.rigWorkshopCargo?.ownerId ?? e.data?.ownerId ?? e.ownerId;
        return !e.data?.rigWorkshopJob && (owner === w.ownerId || owner === this.state.playerId);
      });
    },
    _nearbyCargo(rig, w) {
      const holders = rig.partIds.map(id => this.state.entities.get(id))
        .filter(e => at(e) && PARTS[e.data?.rigWorkshop?.partType]?.cargoCapacity);
      return this._captureCandidates().filter(e => Number.isInteger(e.occupantGeneration) && e.occupantGeneration > 0
        && !w.rigs.some(r => this.physics.isCargoSecured(w, r.id, e.id))
        && holders.some(holder => dist(holder.pos, e.pos) <= PARTS[holder.data.rigWorkshop.partType].captureRadius));
    },
    _showCargoCapture(page = 0) {
      const rig = this.activeRig, w = this.workshop;
      if (!rig) return this._showField();
      const cargo = this._nearbyCargo(rig, w);
      const current = Math.max(0, Math.min(Math.floor(page) || 0, Math.max(0, Math.ceil(cargo.length / 5) - 1)));
      const choices = cargo.slice(current * 5, current * 5 + 5).map(body => {
        const generation = body.occupantGeneration;
        const mass = Number.isFinite(body.physicsBody?.mass) ? body.physicsBody.mass : body.mass;
        return { id: `capture:${body.id}:${generation}`, label: `${body.data?.name || 'Owned cargo'} · ${Number.isFinite(mass) ? Math.round(mass * 10) / 10 : '?'} t`,
          run: () => {
            if (this.activeRig !== rig || this.state.entities.get(body.id) !== body || body.occupantGeneration !== generation
              || !this._captureCandidates().includes(body)) {
              this.feedback('reject', 'That load changed; choose a current one.');
              this._promptSignature = null; this._showCargoCapture(current); return;
            }
            this.dispatch('capture', { cargoId: body.id });
          } };
      });
      if (current > 0) choices.push({ id: 'previous', label: 'Previous loads', run: () => this._showCargoCapture(current - 1) });
      if ((current + 1) * 5 < cargo.length) choices.push({ id: 'next', label: 'More loads', run: () => this._showCargoCapture(current + 1) });
      choices.push({ id: 'back', label: 'Back to the rig', run: () => this._showField() },
        this._option('close', 'Keep flying · clamp nothing', 'close', {}, { cancel: true }));
      this._show(`capture-cargo:${current}`, `${rig.name} · choose a load`,
        'Only loads within a collector or cradle’s reach are listed.',
        choices, cargo.length ? `Nearby loads · page ${current + 1}/${Math.ceil(cargo.length / 5)}` : 'Bring owned loose cargo inside a collector or cradle');
    },
    _showCargoRelease() {
      const rig = this.activeRig, w = this.workshop;
      if (!rig) return this._showField();
      const cargo = (rig.cargoIds || []).map(id => this.state.entities.get(id))
        .filter(body => body?.alive && Number.isInteger(body.occupantGeneration) && body.occupantGeneration > 0
          && this.physics.isCargoSecured(w, rig.id, body.id));
      this._show('release-cargo', `${rig.name} · choose a load to set loose`,
        'Release one restraint; the load keeps its momentum.',
        [...cargo.map((body, index) => {
          const generation = body.occupantGeneration;
          const mass = Number.isFinite(body.physicsBody?.mass) ? body.physicsBody.mass : body.mass;
          return { id: `release:${body.id}:${generation}`,
            label: `${index + 1}. ${body.data?.name || 'Secured cargo'} · ${Number.isFinite(mass) ? Math.round(mass * 10) / 10 : '?'} t`,
            run: () => {
              if (this.activeRig !== rig || this.state.entities.get(body.id) !== body
                || body.occupantGeneration !== generation || !this.physics.isCargoSecured(w, rig.id, body.id)) {
                this.feedback('reject', 'That secured load changed; choose a current restraint.');
                this._promptSignature = null; this._showCargoRelease(); return;
              }
              this.dispatch('releaseCargo', { cargoId: body.id });
            } };
        }),
          { id: 'back', label: 'Back to the rig', run: () => this._showField() },
          this._option('close', 'Keep flying · release nothing', 'close', {}, { cancel: true })],
        cargo.length ? 'Only current native restraints' : 'No secured cargo to release');
    },
    _showDelivery() {
      const w = this.workshop, job = w.jobs[w.activeJobId];
      if (!job) { this._showField(); return; }
      const quote = this.jobs.deliveryQuote(w);
      const options = quote.accepted.map(line => {
        const body = this.state.entities.get(line.id), generation = body?.occupantGeneration;
        return { id: `handover:${line.id}:${generation}`, label: `${body?.data?.name || 'Original cargo'} · ${line.amount} cr`,
          run: () => {
            if (w.jobs[w.activeJobId] !== job || this.state.entities.get(line.id) !== body) {
              this.feedback('reject', 'That original or order changed; inspect again.');
              this._promptSignature = null; this._showDelivery(); return;
            }
            this.dispatch('deliver', { jobId: job.id, selection: { id: line.id, generation, token: line.token, amount: line.amount } });
          } };
      });
      this._show('delivery', `${job.title} · gantry handover`,
        'Hand over originals; releasing the restraint transfers custody.',
        [...options, ...(quote.ok ? [{ id: 'all', label: 'Deliver all currently eligible originals', run: () => {
            if (w.jobs[w.activeJobId] !== job) {
              this.feedback('reject', 'That order changed; inspect again.');
              this._promptSignature = null; this._showDelivery(); return;
            }
            this.dispatch('deliver', { jobId: job.id });
          } }] : []),
          { id: 'back', label: 'Keep the loads · Back', run: () => this._showField() },
          this._option('close', 'Keep flying · hand over nothing', 'close', {}, { cancel: true })],
        quote.reason || `${quote.accepted.length} ready · ${quote.rejected.length} not ready`);
    },
    _showField(more = false, automatic = false) {
      const rig = this.activeRig, w = this.workshop, job = w.jobs[w.activeJobId];
      if (!rig || !isWorkshopAdventure(this.state)) return;
      const close = this._option('close', 'Dismiss', 'close', {}, { cancel: true });
      const tow = rig.towAttachmentId ? this._option('release', 'Release tow', 'release')
        : this._option('couple', 'Couple ship', 'couple');
      const power = this._option('power', rig.power ? 'Cut movers' : 'Enable movers', 'power');
      const capture = { id: 'capture', label: 'Secure cargo', run: () => this._showCargoCapture() };
      const deliver = { id: 'deliver', label: 'Hand over cargo', run: () => this._showDelivery() };
      const recover = this._option('recover', 'Recover rig', 'recover');
      const home = this._option('bench', 'Mark bench', 'guide', { target: 'bench' });
      const guide = this._option('guide', 'Mark destination', 'guide');
      if (more) {
        this._show('field-care', rig.name, '', [tow, power,
          ...(rig.cargoIds?.length ? [{ id: 'releaseCargo', label: 'Release cargo', run: () => this._showCargoRelease() }] : []),
          capture, recover, ...(job ? [deliver, guide, this._option('jobs', 'Work orders', 'jobs')] : [home]), close]);
        return;
      }
      const broken = rig.detachedCount || rig.connections.some(c => ['broken', 'detached'].includes(c.state));
      let next = tow;
      if (job && this.jobs.deliveryQuote(w).accepted.length) next = deliver;
      else if (broken) next = rig.towAttachmentId ? home : recover;
      else if (this._nearbyCargo(rig, w).length) next = capture;
      else if (rig.towAttachmentId && job) next = job.id === 'kiln' && !rig.power ? power : guide;
      if (automatic && this._dismissedRig === rig && this._dismissedAction === next.id) return;
      this._dismissedRig = null;
      this._fieldAction = next.id;
      this._show('field', rig.name, '', [next,
        { id: 'more', label: 'More', run: () => this._showField(true) }, close], broken ? 'Broken joint' : null);
    },

    serialize() { return captureRigWorkshop(this.state, this.workshop); },
    deserialize(raw, options = {}) {
      this._close();
      const result = restoreRigWorkshop(this.state, raw, this.physics, options);
      if (result?.ok === false) return result;
      if (result?.workshop) this.state.rigWorkshop = result.workshop;
      else if (result?.version) this.state.rigWorkshop = result;
      else if (!this.state.rigWorkshop) this.state.rigWorkshop = freshRigWorkshop(this.state);
      // The prompt DOM is intentionally transient in saves. Restore its decision
      // as pending so Continue can re-offer it after any active encounter clears.
      if (this.workshop.introPending === true) this.workshop.introduced = false;
      this._near = false; this._lastRefresh = -Infinity; this._farPromptOffered = false;
      return { ok: true };
    },
    newGame() {
      this._close(); this.physics?.destroy?.({ removeBodies: true });
      this.state.rigWorkshop = freshRigWorkshop(this.state);
      this.physics = createRigPhysicsAdapter(this.ctx);
      this.jobs = createWorkshopJobs({ state: this.state, bus: this.bus, physics: this.physics, feedback: (kind, text, pos) => this.feedback(kind, text, pos) });
      this._near = false; this._lastRefresh = -Infinity; this._farPromptOffered = false;
    },
    destroy() {
      if (this.state) { this._close(); if (owners.get(this.state) === this) owners.delete(this.state); }
      for (const off of this._unsubs || []) if (typeof off === 'function') off();
      this._unsubs = []; this.physics?.destroy?.(); this._actions?.clear();
    },
  };
}

export const rigWorkshop = createRigWorkshopSystem();
export default rigWorkshop;
