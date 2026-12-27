// Tether cable event pictures. VFX retains the cable pools, event wiring, and frame lifecycle.
import { swingTraceGradeColor } from '../masslineSwingTrace.js';
import { addShieldContact } from '../weapons/shieldContacts.js';
import { LINE_SHIELD_BREAK_STRENGTH, resolveLatchShieldBite } from './lineShieldBite.js';
import { representativeActorForId } from '../representativeCombatActors.js';

export function createTetherCableEventMethods({
  clearMasslineReleaseTarget,
  clamp01Finite,
  masslineChainNoteRelease,
  releaseClassification,
  sameTetherIdentity,
}) {
  function endpointMatchesGeneration(entity, generation) {
    return !!entity && (generation == null || entity.occupantGeneration === generation);
  }

  function receiptMatchesGenerations(receipt, cable) {
    const sourceGeneration = receipt?.sourceGeneration ?? receipt?.ownerGeneration;
    const targetGeneration = receipt?.targetGeneration;
    return (sourceGeneration == null || cable.lastSourceGeneration == null
      || sourceGeneration === cable.lastSourceGeneration)
      && (targetGeneration == null || cable.lastTargetGeneration == null
        || targetGeneration === cable.lastTargetGeneration);
  }

  function partLine(fx, cable, target, ending) {
    // Never solve the endpoints again after the joint has been removed. In
    // particular the fallback radial socket is not the last displayed bite.
    if (ending && target && cable.mesh?.visible && fx._apexFlare?.unload(cable, target, fx._t, ending)) {
      fx._wakeVfx?.('apexFlare');
    }
    cable.fade = 0;
    cable.wasActive = false;
    if (cable.mesh) cable.mesh.visible = false;
  }

  return {
    _tetherBreakMatchesCable(p, cable = this._tetherCable) {
      if (!p || !cable || !(cable.wasActive || cable.fade > 0.001)) return false;
      if (cable.lastSourceId == null || cable.lastTargetId == null) return false;
      if (!receiptMatchesGenerations(p, cable)) return false;
      if (p.targetId != null && !sameTetherIdentity(p.targetId, cable.lastTargetId)) return false;
      // actorId names the controller that cut the attachment; it is not necessarily the rendered
      // remote source. Only an explicitly published source/owner id may constrain that endpoint.
      const receiptSourceId = p.sourceId != null ? p.sourceId : (p.ownerId != null ? p.ownerId : null);
      if (receiptSourceId != null && !sameTetherIdentity(receiptSourceId, cable.lastSourceId)) return false;

      const receiptAttachmentId = p.attachmentId;
      const retainedAttachmentId = cable.lastAttachmentId;
      if (receiptAttachmentId != null || retainedAttachmentId != null) {
        return receiptAttachmentId != null && retainedAttachmentId != null
          && sameTetherIdentity(receiptAttachmentId, retainedAttachmentId);
      }
      // Legacy presentation receipts did not carry attachmentId. Target identity is the narrowest
      // safe fallback; a receipt without either identity cannot claim the retained cable.
      return p.targetId != null && sameTetherIdentity(p.targetId, cable.lastTargetId);
    },

    _onTetherSnap(p) {
      // Attachment cuts report through tether:broken before tetherGameplay publishes the semantic
      // ordinary-release pair. A player `tether_cut` must therefore skip the violent snap grammar.
      // The default cut reason and a plain release are the same let-go; only a real break snaps.
      // A bridle or a snare publishes no such pair: its cut ends the drawn line right here.
      const cable = this._tetherCable;
      if (p?.reason === 'tether_cut' && !cable?.lastRemote) return false;
      if (!cable || !this._scene || !this._tetherBreakMatchesCable(p, cable)) return false;
      this._resetMasslineReleaseArc();
      if (p.reason === 'cut' || p.reason === 'release' || p.reason === 'tether_cut') {
        const target = this._ent(cable.lastTargetId);
        partLine(this, cable, endpointMatchesGeneration(target, cable.lastTargetGeneration) ? target : null, 'detach');
        return true;
      }
      if (['accepted', 'target_lost', 'endpoint_lost', 'sector_exit', 'game_reset'].includes(p.reason)) {
        partLine(this, cable, null, null);
        return true;
      }
      const source = this._ent(cable.lastSourceId);
      const target = this._ent(cable.lastTargetId);
      const exactEndpoints = endpointMatchesGeneration(source, cable.lastSourceGeneration)
        && endpointMatchesGeneration(target, cable.lastTargetGeneration);
      // The membrane feels the line let go hardest at the break (inf-line-shield-bite): one
      // full-strength bite as the cable tears free of a shielded hull. A clean release is a
      // deliberate let-go — the shell closing is the shell's own business, no break bite.
      if (exactEndpoints && source.pos) {
        const breakBite = resolveLatchShieldBite(
          target, cable.endpointScratch?.bx ?? source.pos.x, cable.endpointScratch?.bz ?? source.pos.z,
          this._lineShieldBiteScratch || (this._lineShieldBiteScratch = {}),
          LINE_SHIELD_BREAK_STRENGTH * (this._isReduced() ? 0.5 : 1), cable.endpointScratch?.by ?? source.pos.y,
        );
        if (breakBite.live) addShieldContact(target.id, breakBite.dirX, breakBite.dirY, breakBite.dirZ, breakBite.strength, breakBite);
      }
      partLine(this, cable, exactEndpoints ? target : null, 'snap');
      this._emitJuiceCue('presentation.tether.break', p, 1.5);
      return true;
    },

    _onTetherRelease(p) {
      const cable = this._tetherCable;
      // The worker's committed cut can reach the picture a frame before this receipt; the fading line
      // is still the one being let go.
      if (!(cable?.wasActive || cable?.fade > 0.001) || !this._scene || cable.lastSourceId == null || cable.lastTargetId == null) return false;
      if (!p || p.targetId == null || !sameTetherIdentity(p.targetId, cable.lastTargetId)) return false;
      if (!receiptMatchesGenerations(p, cable)) return false;
      const source = this._ent(cable.lastSourceId);
      const target = this._ent(cable.lastTargetId);
      if (!endpointMatchesGeneration(source, cable.lastSourceGeneration)
        || !endpointMatchesGeneration(target, cable.lastTargetGeneration)) return false;
      if (p.sourceId != null && !sameTetherIdentity(p.sourceId, source.id)) return false;
      if (p.attachmentId != null && !sameTetherIdentity(p.attachmentId, cable.lastAttachmentId)) return false;
      this._resetMasslineReleaseToken();
      const tether = this.state.player?.tether;
      const phase = tether?.targetId === target.id ? tether.phase : null;
      const loaded = phase === 'loaded' || phase === 'overload'
        || (phase == null && cable.profile?.taut === true);
      partLine(this, cable, target, loaded ? 'loaded' : 'detach');
      const last = this._lastMasslineReleaseVfx;
      last.stage = 'release';
      last.ending = loaded ? 'loaded' : 'detach';
      last.targetId = target.id;
      last.endpointCount = 2;
      last.classification = null;
      last.releaseScore = 0;
      last.velocityAxisX = 0;
      last.velocityAxisZ = 0;
      last.cameraTargetRequested = false;
      const arc = this._masslineReleaseArc;
      if (arc) {
        const captured = this.state.massline2 && this.state.massline2.throw
          && this.state.massline2.throw.releaseTarget;
        const postTarget = arc.postTarget;
        clearMasslineReleaseTarget(postTarget);
        // The captured frame anchors to the resolved holder at release — the seeded targetId can
        // name a recycled slot by then; only an unstamped bind still trusts its seed id.
        const throwRuntime = this.state.massline2 && this.state.massline2.throw;
        const liveId = throwRuntime && throwRuntime.aimTargetId != null
          ? throwRuntime.aimTargetId
          : (captured && !captured.stable ? captured.targetId : null);
        const capturedEntity = liveId != null
          ? this._ent(liveId)
          : null;
        if (captured && capturedEntity && capturedEntity.alive !== false && capturedEntity.pos
          && Number.isFinite(capturedEntity.pos.x) && Number.isFinite(capturedEntity.pos.z)) {
          postTarget.kind = captured.kind || (captured.targetId != null ? 'entity' : 'point');
          postTarget.source = captured.source || 'release-target';
          postTarget.targetId = captured.targetId;
          // Freeze the accepted release frame: stamp where the target entity was at the
          // moment of release, so the post-release annulus stays anchored to that
          // historical point instead of following the still-moving entity (NXI-197).
          postTarget.rot = capturedEntity.rot;
          postTarget.pos.x = capturedEntity.pos.x;
          postTarget.pos.y = capturedEntity.pos.y ?? 0;
          postTarget.pos.z = capturedEntity.pos.z;
          postTarget.radius = Number.isFinite(captured.radius)
            ? Math.max(0, captured.radius)
            : Math.max(0, Number.isFinite(capturedEntity.radius) ? capturedEntity.radius : 0);
        } else if (captured && captured.pos
          && Number.isFinite(captured.pos.x) && Number.isFinite(captured.pos.z)) {
          postTarget.kind = captured.kind || 'point';
          postTarget.source = captured.source || 'release-target';
          postTarget.pos.x = captured.pos.x;
          postTarget.pos.y = captured.pos.y ?? 0;
          postTarget.pos.z = captured.pos.z;
          postTarget.radius = Number.isFinite(captured.radius) ? Math.max(0, captured.radius) : 0;
        }
      }
      const token = this._masslineReleaseToken;
      token.active = true;
      token.loaded = loaded;
      token.targetGeneration = target.occupantGeneration;
      token.sourceGeneration = source.occupantGeneration;
      token.targetId = target.id;
      token.sourceId = source.id;
      token.tick = Number.isFinite(this.state && this.state.tick) ? this.state.tick : null;
      return true;
    },

    _onTetherReleaseRated(p) {
      const token = this._masslineReleaseToken;
      if (!token || !token.active) return false;
      const tick = Number.isFinite(this.state && this.state.tick) ? this.state.tick : null;
      const matches = !!(p && p.targetId != null && p.sourceId != null
        && token.tick != null && tick === token.tick
        && sameTetherIdentity(p.targetId, token.targetId)
        && sameTetherIdentity(p.sourceId, token.sourceId));
      if (token.tick !== tick) {
        this._resetMasslineReleaseToken();
        return false;
      }
      if (!matches || !receiptMatchesGenerations(p, this._tetherCable || {})) return false;
      const loaded = token.loaded !== false;
      this._resetMasslineReleaseToken();
      if (!loaded || p.deliberate === false
        || (token.sourceGeneration != null && !endpointMatchesGeneration(this._ent(p.sourceId), token.sourceGeneration))
        || !endpointMatchesGeneration(this._ent(p.targetId), token.targetGeneration)) return false;
      const trace = this._masslineSwingTrace?.trace;
      if (trace?.targetId != null && sameTetherIdentity(trace.targetId, p.targetId)
        && sameTetherIdentity(p.sourceId, this.state?.playerId)) {
        trace.releaseColor = swingTraceGradeColor(p.classification);
      }
      this._wakeVfx?.('masslineChainReadout', 'masslineReleaseArc');
      const target = this._ent(p.targetId);
      if (!target || target.alive === false || !target.pos || !target.vel
        || !Number.isFinite(target.vel.x) || !Number.isFinite(target.vel.z)) return false;
      const speed = Math.hypot(target.vel.x, target.vel.z);
      const score = clamp01Finite(p.releaseScore);
      const classification = releaseClassification(p.classification);
      const axisX = speed > 1e-6 ? target.vel.x / speed : 0;
      const axisZ = speed > 1e-6 ? target.vel.z / speed : 0;

      // NXB-050 chain readout: the accepted release opens one bounded ancestry. The node
      // sits on the thrown body's real release position — a captured world point that
      // never drifts with the live entity after the cut.
      const chain = this._masslineChainReadout;
      if (chain) {
        masslineChainNoteRelease(chain.record, {
          thrownId: target.id,
          x: target.pos.x, y: target.pos.y, z: target.pos.z,
          dirX: target.vel.x, dirY: target.vel.y, dirZ: target.vel.z,
          nowS: this._t,
        });
      }

      // The rating enriches the same wake without restarting its clock.
      const wake = this._apexFlare;
      if (wake?.active && wake.body === target && wake.ending === 'loaded') {
        wake.score = score;
        wake.chain = chain?.record ?? null;
        wake.releaseState = this.state;
        wake.carry = target.carry ?? null;
      } else if (p.releasedAtApex === true) {
        this._triggerApexFlare(target, score);
        // I1 (FX-34 landing): a freshly triggered apex wake must carry the same chain/state/carry
        // as the enriched wake above, or _liveChainContact rejects its first contact forever
        // (release() never sets them). Guarded: _triggerApexFlare is a no-op without a wake.
        if (this._apexFlare) {
          this._apexFlare.chain = chain?.record ?? null;
          this._apexFlare.releaseState = this.state;
          this._apexFlare.carry = target.carry ?? null;
        }
      }
      if (p.releasedAtApex === true) {
        this.bus.emit('audio:cue', { id: 'massline.slingshotApex' });
      }

      const last = this._lastMasslineReleaseVfx;
      last.stage = 'rated';
      last.targetId = target.id;
      last.classification = classification;
      last.releaseScore = score;
      last.velocityAxisX = axisX;
      last.velocityAxisZ = axisZ;
      last.cameraTargetRequested = false;
      const arc = this._masslineReleaseArc;
      if (arc) {
        const destinationEntity = arc.postTarget.targetId != null
          ? this._ent(arc.postTarget.targetId)
          : null;
        const hasDestination = !!(destinationEntity && destinationEntity.alive !== false
          && destinationEntity.pos
          && Number.isFinite(destinationEntity.pos.x) && Number.isFinite(destinationEntity.pos.z))
          || (Number.isFinite(arc.postTarget.pos.x) && Number.isFinite(arc.postTarget.pos.z));
        if (hasDestination) {
          arc.ratingAge = 0;
          arc.ratingLife = 0.24 + score * 0.24;
          arc.ratingTargetId = target.id;
          arc.ratingClassification = classification;
          arc.ratingScore = score;
        } else {
          arc.ratingAge = Infinity;
          arc.ratingLife = 0;
          arc.ratingTargetId = null;
          arc.ratingClassification = null;
          arc.ratingScore = 0;
        }
      }
      return true;
    },

    _onTetherLatch(p) {
      const ownerGeneration = p?.ownerGeneration ?? p?.sourceGeneration;
      const targetGeneration = p?.targetGeneration;
      const view = this.state?.render?.combatLine;
      const current = p?.attachmentId != null && view?.tether?.attachmentId === p.attachmentId ? view.tether : null;
      const historical = p?.presentationCommitted === true && view?.managed === true && !current;
      const sourceId = p?.actorId ?? this.state?.playerId;
      const legacyTarget = p?.targetId != null ? this._ent(p.targetId) : null;
      const legacyOwner = p?.actorId != null ? this._ent(p.actorId)
        : (this.helpers?.player ? this.helpers.player() : this._ent(this.state?.playerId));
      const latchEndpoint = (entity, id, generation) => {
        if (generation == null || (endpointMatchesGeneration(entity, generation) && entity.alive !== false)) return entity;
        const represented = representativeActorForId(this.state, id);
        return endpointMatchesGeneration(represented, generation) ? represented : null;
      };
      const target = latchEndpoint(legacyTarget, p?.targetId, targetGeneration) ?? current?.target;
      const owner = latchEndpoint(legacyOwner, sourceId, ownerGeneration) ?? current?.source;
      if (historical || (targetGeneration != null && (!endpointMatchesGeneration(target, targetGeneration) || target.alive === false))
        || (ownerGeneration != null && (!endpointMatchesGeneration(owner, ownerGeneration) || owner.alive === false))) {
        return;
      }
      if (!owner?.pos || !target?.pos || owner.alive === false || target.alive === false) return;
      if (sourceId !== this.state.playerId && !current && target.id !== this._apexFlare?.targetId
        && target.id !== this._masslineChainReadout?.record.thrownId) return;
      this._resetApexFlare();
      this._resetMasslineChainReadout();
      this._resetMasslineReleaseArc();
      // A new hitch starts a fresh sweep history — the previous body's arc must never bleed in.
      this._resetMasslineSwingTrace(); this._resetMonofilamentBlade();
      this._emitJuiceCue('presentation.tether.attach', p, 1);
      if (!this._scene) return;
      // The ribbon supplies the travelling light. Only a live membrane
      // receives another signal, at the accepted attachment on its surface.
      const seated = Number.isFinite(p.targetX) && Number.isFinite(p.targetZ)
        && Math.hypot(p.targetX - target.pos.x, p.targetZ - target.pos.z,
          Number.isFinite(p.targetY) ? p.targetY - (target.pos.y ?? 0) : 0) > 1e-6;
      const bite = resolveLatchShieldBite(target,
        seated ? p.targetX : owner.pos.x, seated ? p.targetZ : owner.pos.z,
        this._lineShieldBiteScratch || (this._lineShieldBiteScratch = {}),
        this._isReduced() ? 0.5 : 1, seated ? p.targetY : owner.pos.y);
      if (bite.live) {
        addShieldContact(target.id, bite.dirX, bite.dirY, bite.dirZ, bite.strength, bite);
        this._lineShieldBiteAt = this._causeNow();
      }
    },
  };
}
