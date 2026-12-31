import { clamp } from '../../core/math.js';
import {
  resolveWeaponAudioSignature, SUSTAINED_BEAM_RECIPE_IDS, resolveImpactDamageVoice,
  resolvePlayerDamageAudioSignature, killVoiceAdmitted, resolveKillMassVoice,
  ROOM_KILL_PUNCH_COLLAPSE_MS, NEAR_MISS_CRACK, resolveNearMissCrack, DEATH_CAPTION,
  RESPAWN_CAPTION, IMPACT_VOICE_WINDOW_MS, resolveChargeWhine, CHARGE_WHINE,
} from '../combatVoicePolicy.js';
import { resolveAudioCueRecipeId } from '../recipeIndex.js';
import { _collisionCueArg, resolveCollisionCue, _collisionPlayOpts, _collisionDuckArg, OPTIC_CONTACT_RECIPES, OPTIC_REKINDLE_RECIPE, COLLISION_CUE_COOLDOWN_TICKS, COLLISION_CUE_UPGRADE_RATIO, COLLISION_CUE_PAIR_CAP } from '../collisionCueAudio.js';
import { isEnvironmentalKillPayload } from '../combatJuiceCues.js';
import { combatVerbRecipe } from '../combatVerbCues.js';
import { selfHitPriorityCue } from '../cuePriorityBus.js';
import { haulAtKill } from '../feelVerbCues.js';
import { resolveVisualEventCue, visualEventAudioAllowed, weightDuckEnvelope } from '../environmentMix.js';
import { impactVoicePerformance, damageLayer, admitSelfHitVoice, layerRecipeId, admitLayerVoice } from '../hitVoice.js';
import { RAILGUN_SPOOL } from '../minimalActionAudio.js';
import { bumpAudioSessionGeneration, cancelPendingVoices, cancelQueuedNotices } from '../sessionVoices.js';
import { lockingGunBearing, resolveLockingGunCue } from '../threatEar.js';
import { opticMaterialOf, isOpticEnergyBolt, isOpticOrdnance } from '../../combat/opticField.js';
import { DOCTRINE_AUDIO_SIGNATURES, FIRST_HOUR_AUDIO_SIGNATURES } from '../../data/doctrineAudioSignatures.js';
import { swarmForgeTraits } from '../../data/swarmMods.js';
import { weaponIdentity } from '../../data/vfxProfiles.js';
import { impactMaterialForTarget, isQuietRemoval, resolveImpactAudioCue } from '../../presentation/causalVfxGrammar.js';
import { TABLE_HEARING_FAR_WU } from '../../render/tabletopPolicy.js';
import { canRepresentCombatBeam } from '../../runtime/combatBeamFrames.js';
import { weaponReceiptOwner } from '../../runtime/requiredWeaponOutcomes.js';
import { swarmForgeRecord } from '../../systems/runModifierReads.js';

const _impactVoicePerformanceScratch = { force: 1, gainScale: 1, rateScale: 1 };

export const D_FAR = TABLE_HEARING_FAR_WU;     // wu — silent / culled beyond the table

/**
 * SWARM-06 — kill-confirm pitch ladder. Each chain step raises the confirm ~1.2%, saturating at
 * +36% around chain 30: the run's climb reads in the reward voice without touching timing or gain.
 * Non-swarm runs never emit swarm:chain, so this reads exactly 1 outside the arcade.
 */
function swarmKillPitch(chain) {
  const c = Math.max(0, Number(chain) || 0);
  return Math.round((1 + Math.min(0.36, c * 0.012)) * 1000) / 1000;
}

/**
 * `_applySettings` owns master/engine/ambient/combat/ui/comms/music bus gain and used to rewrite
 * all seven every rendered frame. `rt._busGainCache` records the last tuple actually written per
 * bus so an unchanged frame can skip the write; see `_applySettings` for why that is signal-exact.
 *
 * `musicBus.gain` is the one settings-owned param with foreign writers: pause (`_onPause`) and
 * bullet time. Each of them drops the cache entry here so the next `_applySettings` re-asserts the
 * settings target. The music duck is NOT a foreign writer: `_duckMusic` only files a request, and
 * `_applySettings` folds the live duck into the music target it already writes.
 */
export function invalidateBusGainCache(rt, key) {
  const cache = rt && rt._busGainCache;
  if (cache) delete cache[key];
}

// W1: forged hero forms shift their weapon voice into a distinct register — Wrecking Ball
// cracks deeper, Pinball ticks brighter, Skewer colder, Sunlance heavier, Ricochet Saw a
// faster metallic chirp, Event Horizon a deeper sub voice. Pure presentation pitch scale.
const FORGED_VOICE_RATE = Object.freeze({
  wrecking_ball: 0.82,
  pinball: 1.12,
  skewer: 1.06,
  sunlance: 0.9,
  ricochet_saw: 1.18,
  event_horizon: 0.78,
});

function forgedVoiceRateScale(state, weaponId, ownerId) {
  if (!state || ownerId == null || ownerId !== state.playerId) return 1;
  if (!swarmForgeRecord(state, weaponId)) return 1;
  const traits = swarmForgeTraits(weaponId);
  const style = traits && traits.forgedStyle;
  return style && Number.isFinite(FORGED_VOICE_RATE[style]) ? FORGED_VOICE_RATE[style] : 1;
}

export const combatHandlers = {
  // ---- event handlers ----
  // W2: Adventure sense tells — one quiet inquisitive chirp on suspicion, one crisp sting
  // on the spot. Globally cooldown-gated so a scanning pack never machine-guns the mix.
  _onSenseTransition(p) {
    if (!p || !p.to) return;
    const rt = this.rt;
    const nowS = Number.isFinite(p.simTime) ? p.simTime : this._voiceNowS();
    if (p.to === 'suspicious') {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || nowS - (rt._senseSuspiciousAt ?? -Infinity) < 1.2) return;
      rt._senseSuspiciousAt = nowS;
      const heard = rt._senseSuspicion ||= new Map();
      const last = heard.get(p.entityId);
      const gain = last && nowS - last.at < 8 ? Math.max(0.1, last.gain * 0.55) : 0.42;
      heard.set(p.entityId, { at: nowS, gain });
      if (heard.size > 32) heard.delete(heard.keys().next().value);
      this.play('sfx_sense_suspicious', { position: { x: p.x, z: p.z }, gain });
    } else if (p.to === 'engaged' && (p.from === 'unaware' || p.from === 'suspicious')) {
      if (nowS - (rt._senseAlertAt ?? -Infinity) < 1.5) return;
      rt._senseAlertAt = nowS;
      this.play('sfx_sense_alert', { gain: 0.8, warning: true, critical: true, captionOwned: true });
      if (this.state?.settings?.accessibility?.captions !== false) {
        this._emitPresentationCaption('Spotted. Hostile lock.', { assertive: true, recipeId: 'sfx_sense_alert' });
      }
    }
  },

  _onFire(p) {
    if (!p) return;
    if (p.phase === 'update' && p.ownerId === this.state.playerId
        && this.state.render?.combatBeams?.active && canRepresentCombatBeam(p)) return;
    // The mount fired again: release its pending spool voices (the full-rate recipe below is
    // the release body) before _maybeChargeWhine schedules the next spool.
    if (p.ownerId != null && this.rt._railgunSpoolOwnerId === p.ownerId
        && this.rt._railgunSpoolWeaponId === p.weaponId) this._releaseRailgunSpool();
    const signature = resolveWeaponAudioSignature(p, this.state);
    const owner = p.ownerId != null ? weaponReceiptOwner(this.state, p) : null;
    // Sustained hitscan emitters drone as a loop keyed by owner (stopped on combat:beamStop)
    // instead of re-striking a one-shot every fire tick. INST-34 added the heavy-beam voice, so
    // this gates on the RECIPE being a sustained beam rather than on one hardcoded id — a
    // capital beam that fell through here would machine-gun its drone at the weapon's rof.
    if (SUSTAINED_BEAM_RECIPE_IDS.has(signature.recipeId)) {
      this._startBeam(p.ownerId, p.origin, owner, signature.recipeId, p.ownerGeneration);
      return;
    }
    const forgedRate = forgedVoiceRateScale(this.state, p.weaponId, p.ownerId);
    // Preserve a quiet bearing for a locked shooter beyond ordinary hearing.
    const cueOrigin = (p.origin && Number.isFinite(p.origin.x) && Number.isFinite(p.origin.z))
      ? p.origin
      : (owner && owner.pos) || null;
    const listener = owner && p.ownerId !== this.state.playerId
      ? this.state.entities?.get?.(this.state.playerId) : null;
    const bearing = listener && lockingGunBearing(listener, owner, cueOrigin, D_FAR);
    if (bearing) {
      const cue = resolveLockingGunCue({ bearing, recipeId: signature.recipeId });
      if (cue) {
        this.play(cue.recipeId, {
          position: cueOrigin,
          gain: signature.gain * cue.gainScale,
          rate: Number.isFinite(signature.rate) ? signature.rate * forgedRate : forgedRate,
          detune: signature.detune,
          pan: cue.pan,
          entity: owner,
          noDistanceCull: true,
        });
      }
      return;
    }
    const playerGun = p.ownerId != null && p.ownerId === this.state.playerId;
    // The band has stopped dead for a big release. The guns do not fill the hole.
    const hole = this.rt.band?.stopping ? 0.4 : 1;
    const family = playerGun && (weaponIdentity(p.weaponId)?.picture.family || signature.recipeId);
    const voice = this.play(signature.recipeId, {
      position: cueOrigin,
      gain: signature.gain * hole,
      rate: Number.isFinite(signature.rate) ? signature.rate * forgedRate : forgedRate,
      detune: signature.detune,
      entity: owner,
      primary: playerGun,
    });
    if (playerGun && voice && this.rt.voices) {
      // Keep the attack of each accepted discharge. Crossfade the oldest
      // decay into the new voice through the mixer's existing release lane.
      voice.gunFamily = family;
      voice.gunAttackUntil = (this.rt.ctx?.currentTime ?? 0) + .025;
      const bank = this.rt.gunTails ||= new Map();
      let tails = bank.get(family);
      if (!tails) bank.set(family, tails = []);
      const prior = tails[tails.length - 1];
      // Within a burst, every gun speaks its attack. Let only the newest
      // voice carry the family's decay past the next attack.
      const rapidIndex = prior && voice.gunAttackUntil - prior.gunAttackUntil < .05
        && prior.gunFamily === family ? this.rt.voices.indexOf(prior) : -1;
      if (rapidIndex >= 0) {
        tails.pop();
        this._dropVoiceAt(rapidIndex, Math.max(prior.gunAttackUntil, this.rt.ctx?.currentTime ?? 0));
      }
      if (tails.length === 3) {
        const old = tails.shift();
        const index = this.rt.voices.indexOf(old);
        if (index >= 0 && old.gunFamily === family) this._dropVoiceAt(index, Math.max(old.gunAttackUntil, this.rt.ctx?.currentTime ?? 0));
      }
      tails.push(voice);
    }
    if (p.volleyLayers > 0 && p.ownerId === this.state.playerId) {
      this.play(combatVerbRecipe('volley:layer'), {
        position: p.origin,
        gain: 0.34,
        playerOwned: true,
        volleyLayers: p.volleyLayers,
      });
    }
    // Heavy mounts earn their capacitor spool on the recharge tail (see _maybeChargeWhine).
    this._maybeChargeWhine(p, owner);
  },

  _onHit(p) {
    if (!p) return;
    // Ships wait for combat:damage, which knows the layer. A rock has no damage layer, so the
    // contact chip stays here as the fallback owner. When the same projectile also routed damage
    // this tick, `_onDamage` has already claimed the one voice and this handler stays silent.
    const entities = this.state && this.state.entities;
    const target = p.impactTarget || (p.targetId != null && entities && typeof entities.get === 'function'
      ? entities.get(p.targetId) : null);
    const type = target && target.type || p.type;
    const warhead = this._playWarhead(p, target, type === 'asteroid');
    if (type !== 'asteroid' || warhead) return;
    // An optic lattice cell answers a bolt or missile through `optic:contact` — the response
    // cue (thud / ping / split) IS the hit voice, so the generic rock chip would only blur
    // which answer the field gave. Kinetic rounds keep the chip: no optic response claimed
    // them. The predicate mirrors planOpticContact's own domain exactly.
    if (target && opticMaterialOf(target) && p.projectileId != null) {
      const projectile = p.bolt ? { data: { kind: p.bolt.kind, damageType: p.damageType } }
        : entities?.get?.(p.projectileId);
      if (projectile && (isOpticEnergyBolt(projectile) || isOpticOrdnance(projectile))) return;
    }
    if (!this._claimImpactVoice(
      target && target.id != null ? target.id : p.targetId,
      this._wallClockMs(),
      p.pos,
      'hit',
    )) return;
    // A receipt with no live body still knows it struck a rock; do not let a missing entity turn
    // the chip into the unknown-surface scrape.
    const materialId = impactMaterialForTarget(target || { type: 'asteroid' }, 'hull');
    const cue = resolveImpactAudioCue({ eventClass: 'pinprick', materialId });
    const voicePerformance = impactVoicePerformance(p, null, _impactVoicePerformanceScratch);
    this.play(resolveAudioCueRecipeId(cue.cueId) || 'sfx_mining_impact', {
      position: p.pos,
      gain: 0.5 * voicePerformance.gainScale,
      rate: 1.4 * voicePerformance.rateScale,
      entity: p.impactTarget ? null : target,
      velocity: p.targetVelocity || target?.vel,
      playerOwned: !!(p.ownerId != null && this.state && p.ownerId === this.state.playerId),
    });
  },

  // The charge goes off on whatever stopped it. The layer voice still says what it struck on a
  // ship; on rock the blast takes the one contact voice in place of the chip.
  _playWarhead(p, target, onRock) {
    if (p.bolt?.kind !== 'missile' || p.damageType !== 'explosive' || p.bounced || p.pierceThrough) return false;
    if (target && opticMaterialOf(target)) return false;
    if (onRock) this._claimImpactVoice(target?.id ?? p.targetId, this._wallClockMs(), p.pos, 'hit');
    const torpedo = String(p.weaponId || '').includes('torpedo');
    this.play(torpedo ? 'sfx.chargeDetonate' : 'sfx_explosion_small', {
      position: p.pos, gain: torpedo ? 1 : 0.75, rate: torpedo ? 0.85 : 1.1,
      playerOwned: p.ownerId != null && p.ownerId === this.state?.playerId,
    });
    return true;
  },

  _onDamage(p) {
    if (!p) return;
    const rt = this.rt;
    const isPlayerHit = !!(p.isPlayer || (this.state && p.targetId != null && p.targetId === this.state.playerId));
    if (isPlayerHit) { rt._lastDamageT = this.state.simTime; this._markMusicDirty(); }

    const layer = damageLayer(p);
    if (!layer) return;
    const entities = this.state && this.state.entities;
    const target = p.targetId != null && entities && typeof entities.get === 'function'
      ? entities.get(p.targetId)
      : null;
    const nowMs = this._wallClockMs();
    if (!rt._layerVoiceBook) rt._layerVoiceBook = Object.create(null);
    // fh2-mix-self-hit-layer-read: on your own hull only the dominant layer's recipe speaks,
    // gated per target (not per layer) so a repeat tick in another layer inside the gap stays
    // silent and no louder material cue outranks layer truth. Other ships keep both lanes.
    let impact = null;
    let recipeId = null;
    if (isPlayerHit) {
      const selfTargetId = p.targetId != null ? p.targetId : (this.state && this.state.playerId);
      if (!admitSelfHitVoice(rt._layerVoiceBook, selfTargetId, nowMs)) return;
      recipeId = layerRecipeId(layer);
    } else {
      impact = resolveImpactDamageVoice(p, target);
      recipeId = (impact && impact.recipeId) || layerRecipeId(layer);
      if (!recipeId) return;
      if (p.targetId != null && p.attackerId === this.state.playerId && p.weaponId) {
        const hits = rt.gunHits ||= new Map();
        const last = hits.get(p.targetId);
        if (last && last.weapon === p.weaponId && last.life === p.targetGeneration && nowMs >= last.at && nowMs - last.at < 50) return;
        if (hits.size >= 128) hits.delete(hits.keys().next().value);
        hits.set(p.targetId, { weapon: p.weaponId, life: p.targetGeneration, at: nowMs });
      }
      if (!admitLayerVoice(rt._layerVoiceBook, p.targetId, layer, nowMs)) return;
    }
    if (!recipeId) return;
    // One contact, one voice across both raw owners: the projectile chip (`_onHit`) and this
    // layer voice can see the same asteroid hit in one tick. Ships only reach this handler (and
    // `_onHit` returns for them), so only the asteroid chip needs the cross-owner claim; two
    // distinct layer contacts on a ship in one tick keep their own 40 ms gate and both speak.
    // The rock may already be gone by the time the presentation drain runs. The `_onHit` mark
    // still names the same target and contact point, so a destroyed asteroid keeps its chip voice
    // instead of falling through to a second generic layer voice.
    const onAsteroid = (!!target && target.type === 'asteroid')
      || this._impactVoiceWasRock(p.targetId, nowMs, p.pos);
    if (onAsteroid && !this._claimImpactVoice(p.targetId, nowMs, p.pos, 'damage')) return;

    const playerSignature = isPlayerHit ? resolvePlayerDamageAudioSignature(p, this.state) : null;
    const hitPosition = isPlayerHit
      ? ((playerSignature && playerSignature.position) || this._playerPos())
      : (p.pos || p.hitPoint);
    const voicePerformance = impactVoicePerformance(p, impact, _impactVoicePerformanceScratch);
    const baseGain = onAsteroid ? 0.5 : (layer === 'armor' ? 0.8 : layer === 'shield' ? 0.7 : 0.9);
    const gain = playerSignature
      ? playerSignature.gain
      : baseGain * voicePerformance.gainScale;
    const baseRate = onAsteroid ? 1.4 : 1;
    const attacker = p.attackerId != null && entities && typeof entities.get === 'function'
      ? entities.get(p.attackerId)
      : null;
    this.play(recipeId, {
      position: hitPosition,
      gain,
      rate: playerSignature ? playerSignature.rate : baseRate * voicePerformance.rateScale,
      detune: playerSignature ? playerSignature.detune : 0,
      pan: playerSignature ? playerSignature.pan : undefined,
      lockRate: !!playerSignature,
      noDistanceCull: isPlayerHit,
      primary: isPlayerHit,
      entity: isPlayerHit ? target : attacker,
      velocity: isPlayerHit ? undefined : (attacker && attacker.vel),
    });
    // After the voice plays (so the squelch window can never eat the hit itself): your own
    // engine and weapon loops bow briefly under the layer voice.
    if (isPlayerHit) this._applyPriorityCue(selfHitPriorityCue(layer));
  },

  _onCutoffScreenAudio(p) {
    if (!p?.screenPost || p.targetId !== this.state.playerId) return;
    const rt = this.rt;
    const posts = rt._screenNotes ||= new Map();
    const key = 'choir:' + p.entityId + ':' + p.sourceGeneration;
    if (p.phase === 'screen_hold') {
      if (this.state.tick >= p.tick + 120 || posts.has(key)) return;
      posts.set(key, p.tick + 120);
      this.setSustainedLoop(key, { recipeId: 'sfx_field_loop_well', position: p.screenPost,
        busName: 'combat', gain: 0.32, rate: 2.5 });
    } else if (posts.delete(key)) {
      const loop = rt.loops?.['sustained_' + key];
      if (p.phase === 'screen_broken') {
        if (loop) this._dropLoopVoice(loop);
        this.play('sfx_field_deploy_well', { position: p.screenPost, rate: 1.7, gain: 0.62 });
      } else this.setSustainedLoop(key, null);
    }
  },

  _onDoctrineTelegraphAudio(p) {
    // The Reaver pack call is unmistakable by law (W1): one ascending horn per caller per lead
    // window, ahead of the doctrine-signature gate (pack callers carry no doctrine signature row).
    if (p && p.kind === 'pack_call') {
      const nowS = Number(this.state.simTime) || 0;
      const caller = this.state.entities?.get(p.entityId);
      const pos = Number.isFinite(p.x) && Number.isFinite(p.z) ? p : caller?.pos;
      if (!pos || p.entityId == null) return;
      const heard = this.rt._packCallHorned ||= new Map();
      let nearby = false;
      for (const [id, call] of heard) {
        if (call.until <= nowS) { heard.delete(id); continue; }
        if (id === p.entityId) return;
        if (call.audible && Math.hypot(call.x - pos.x, call.z - pos.z) < 220) nearby = true;
      }
      const until = Math.max(nowS + Math.max(1, (Number(p.durationTicks) || 48) / 60), Number(caller?.data?.packCallUntil) || 0);
      const position = { x: pos.x, z: pos.z };
      heard.set(p.entityId, { ...position, until, audible: !nearby });
      if (!nearby) {
        this.play('sfx_pack_call_horn', { position, gain: 0.9, warning: true, captionOwned: true });
        this._emitPresentationCaption('Calling reinforcements.', { position, channel: 'cue' });
      }
      return;
    }
    // AUDIO-AUDIT-1: the incoming-mass tell (AL-HF-06) was visual only — an engine flare and an
    // edge chip. A body already on a collision course must be heard even when the chip is
    // off-screen. One light, fast alert per 0.8 s, in the same alarm family as the shield-down
    // voice but a much softer register; the window keeps a rock field from turning into a siren.
    if (p && p.phase === 'incoming_mass') {
      const nowS = Number(this.state.simTime) || 0;
      const until = this.rt._incomingMassWarnUntil || -1e9;
      if (nowS >= until) {
        this.rt._incomingMassWarnUntil = nowS + 0.8;
        this.play('sfx_ui_alert', { gain: 0.32, rate: 1.5 });
      }
      return;
    }
    if (p?.waspWing != null && p.targetId === this.state.playerId && !this.rt._paused && !this.rt._lifecycleSuspended) {
      const ship = this.state.entities.get(p.entityId);
      if (!ship?.pos || ship.alive === false || ship.occupantGeneration !== p.sourceGeneration) return;
      const wings = this.rt._waspPasses ||= new Map();
      const last = wings.get(p.waspWing);
      const now = this.state.simTime;
      if (!last || now < last.start || now - last.start >= 1.25 || last.pending) {
        const ear = this._playerPos();
        const d2 = (ship.pos.x - ear.x) ** 2 + (ship.pos.z - ear.z) ** 2;
        if (!last?.pending || last.d2 > d2) {
          wings.set(p.waspWing, { start: now, pending: true, d2, id: ship.id, generation: p.sourceGeneration });
        }
      }
    }
    if (!p || !DOCTRINE_AUDIO_SIGNATURES[p.doctrineId]) return;
    if (p.targetId != null && p.targetId !== this.state.playerId) return;
    const now = Number(this.state.simTime) || 0;
    this.rt._doctrineThreatUntil = Math.max(this.rt._doctrineThreatUntil || -1e9, now + 6);
    this._markMusicDirty();
    // Presentation owns the audible setup/phase family. This raw seam only keeps adaptive music
    // pressure truthful; playing here would stack a second doctrine voice under the semantic cue.
  },

  // SF-297: the committed-clear exhale. One soft authored settle (the descending filtered sine
  // already in the recipe book — no new sample, no banner, no toast): the release of pressure is
  // audible breathing room, and the settle path deliberately ducks nothing. Incoming-fire alarms
  // and priority cues keep their lanes, so a genuine clear never silences a live warning.
  _onCommittedClearRelease() {
    this.play('sfx_travel_settle', { gain: 0.5 });
  },

  /**
   * One asteroid-contact chip per target across `_onHit` and `_onDamage`. The projectile chip is
   * inline; the material layer voice is presentation-deferred, so under a catch-up frame the same
   * rock contact can arrive after `state.tick` advanced — or after the rock was destroyed and
   * removed. The claim therefore keys on TARGET + contact position + (same tick, or a short
   * wall-clock window for a deferred drain), never on a live `entity.type`. Same tick is always
   * the same contact, so scheduler delay cannot split one dispatch into two voices. Whichever
   * owner speaks first claims the target; the other yields. Ships never call this: their 40 ms
   * layer gate in `_onDamage` stays the only floor, so two different layer contacts on one hull
   * in a tick still each speak.
   */
  _claimImpactVoice(targetId, nowMs, pos, owner) {
    const rt = this.rt;
    if (!rt || targetId == null) return true;
    const now = Number.isFinite(nowMs) ? nowMs : this._wallClockMs();
    const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : -1;
    let marks = rt._impactVoiceMarks;
    if (!marks) marks = rt._impactVoiceMarks = new Map();
    const mark = marks.get(targetId);
    const sameContact = !!mark
      && (mark.tick === tick || now - mark.at < IMPACT_VOICE_WINDOW_MS)
      && this._impactVoiceSameContact(mark, pos);
    if (sameContact) {
      if (mark.owner !== owner) {
        // The other raw owner already spoke for this contact; this receipt closes the episode so
        // a genuinely new contact after it can speak again.
        marks.delete(targetId);
        return false;
      }
      // Same owner, same tick: one chip per rock per tick. A later tick is a new contact.
      if (mark.tick === tick) return false;
    }
    marks.set(targetId, {
      at: now,
      tick,
      owner,
      x: Number(pos && pos.x),
      z: Number(pos && pos.z),
    });
    if (marks.size > 64) {
      for (const [id, entry] of marks) {
        if (now - entry.at >= IMPACT_VOICE_WINDOW_MS) marks.delete(id);
      }
      if (marks.size > 64) marks.delete(marks.keys().next().value);
    }
    return true;
  },

  // Did `_onHit` already speak for this target and contact point? Used by the deferred damage
  // handler when the asteroid is no longer in `state.entities` (destroyed by the same shot).
  _impactVoiceWasRock(targetId, nowMs, pos) {
    const marks = this.rt && this.rt._impactVoiceMarks;
    if (!marks || targetId == null) return false;
    const mark = marks.get(targetId);
    if (!mark || nowMs - mark.at >= IMPACT_VOICE_WINDOW_MS) return false;
    return this._impactVoiceSameContact(mark, pos);
  },

  // The same physical contact reports the same point. A distant point on a recycled id is a
  // different contact. Missing coordinates fail open (assume same) so a stripped receipt still
  // keeps the one-voice law.
  _impactVoiceSameContact(mark, pos) {
    const fx = Number(pos && pos.x);
    const fz = Number(pos && pos.z);
    if (!Number.isFinite(mark.x) || !Number.isFinite(mark.z)
      || !Number.isFinite(fx) || !Number.isFinite(fz)) return true;
    return Math.hypot(fx - mark.x, fz - mark.z) <= 60;
  },

  // One voice per contact.
  // The pair+tick window collapses a sustained grind's repeat receipts: the same pair can
  // re-contact every tick while pinned, and re-arms only after the cooldown, unless the new
  // contact is meaningfully harder (the same escalation law the feel hit-stop uses).
  _admitCollisionCue(p) {
    if (!this._collisionCueContacts) this._collisionCueContacts = new Map();
    const tick = Number.isFinite(p && p.tick)
      ? Math.max(0, Math.trunc(p.tick))
      : Math.max(0, Math.trunc(this.state && this.state.tick || 0));
    if (Number.isFinite(this._collisionCueTick) && tick < this._collisionCueTick) {
      // A load or sim restart moved the tick backwards: old pair entries belong to the old epoch.
      this._collisionCueContacts.clear();
    }
    this._collisionCueTick = tick;
    if (p.aId == null || p.bId == null) return true;  // unidentifiable contacts stay audible
    // physics:impact carries the pre-joined pair key (same min\0max law); the collision
    // twin and any older emitter may not, so keep the local build as the fallback. The
    // self-contact check answers without stringizing when the key is already present.
    let key = typeof p.pairKey === 'string' ? p.pairKey : null;
    if (key == null) {
      const a = String(p.aId);
      const b = String(p.bId);
      if (a === b) return true;
      key = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
    } else if (p.aId === p.bId) return true;
    const dp = Number.isFinite(p.dp) ? p.dp : Number.isFinite(p.impulse) ? p.impulse : 0;
    const prev = this._collisionCueContacts.get(key);
    if (prev && tick - prev.tick < COLLISION_CUE_COOLDOWN_TICKS
      && !(dp > prev.dp * COLLISION_CUE_UPGRADE_RATIO)) {
      return false;
    }
    if (prev) {
      prev.tick = tick;
      prev.dp = dp;
      return true;
    }
    if (this._collisionCueContacts.size >= COLLISION_CUE_PAIR_CAP) {
      const oldest = this._collisionCueContacts.keys().next();
      if (!oldest.done) this._collisionCueContacts.delete(oldest.value);
    }
    this._collisionCueContacts.set(key, { tick, dp });
    return true;
  },

  _onFloorLanding(p) {
    if (!p || !(p.speed > 0) || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const cueArg = _collisionCueArg;
    const mass = Number.isFinite(p.mass) && p.mass > 0 ? p.mass : 16;
    cueArg.dp = p.speed * mass;
    cueArg.impulse = p.speed * mass;
    cueArg.massA = mass;
    cueArg.massB = null;
    cueArg.typeA = p.type;
    cueArg.typeB = 'station';
    cueArg.materialA = undefined;
    cueArg.materialB = undefined;
    cueArg.substanceA = undefined;
    cueArg.substanceB = undefined;
    cueArg.closingSpeed = p.speed;
    cueArg.hullDamage = undefined;
    const cue = resolveCollisionCue(cueArg);
    const playOpts = _collisionPlayOpts;
    playOpts.position = { x: p.x, y: Number.isFinite(p.y) ? p.y : 0, z: p.z };
    playOpts.gain = cue.gain;
    playOpts.rate = cue.rate;
    playOpts.ladderId = cue.ladderId || undefined;
    playOpts.forcePitchSpread = true;
    this.play(cue.recipeId, playOpts);
  },

  _onCollision(p) {
    if (!p) return;
    if (!this._admitCollisionCue(p)) return;
    const entities = this.state && this.state.entities;
    const a = !entities ? null
      : (typeof entities.get === 'function' ? entities.get(p.aId) : entities[p.aId]) || null;
    const b = !entities ? null
      : (typeof entities.get === 'function' ? entities.get(p.bId) : entities[p.bId]) || null;
    const cueArg = _collisionCueArg;
    cueArg.dp = p.dp;
    cueArg.impulse = p.impulse;
    // CX-066: read both masses directly from the collision event when supplied, falling back
    // to the live entity table.
    cueArg.massA = (p.massA === Infinity || (Number.isFinite(p.massA) && p.massA > 0))
      ? p.massA
      : (a && (a.mass === Infinity || (Number.isFinite(a.mass) && a.mass > 0)) ? a.mass : null);
    cueArg.massB = (p.massB === Infinity || (Number.isFinite(p.massB) && p.massB > 0))
      ? p.massB
      : (b && (b.mass === Infinity || (Number.isFinite(b.mass) && b.mass > 0)) ? b.mass : null);
    cueArg.typeA = p.typeA !== undefined ? p.typeA : (a ? a.type : undefined);
    cueArg.typeB = p.typeB !== undefined ? p.typeB : (b ? b.type : undefined);
    cueArg.materialA = p.materialA !== undefined ? p.materialA
      : (a ? (a.surfaceMaterial || (a.data && a.data.material) || (a.physicsBody && a.physicsBody.surfaceMaterial)) : undefined);
    cueArg.materialB = p.materialB !== undefined ? p.materialB
      : (b ? (b.surfaceMaterial || (b.data && b.data.material) || (b.physicsBody && b.physicsBody.surfaceMaterial)) : undefined);
    cueArg.substanceA = p.substanceA !== undefined ? p.substanceA : (a && a.data ? a.data.substance : undefined);
    cueArg.substanceB = p.substanceB !== undefined ? p.substanceB : (b && b.data ? b.data.substance : undefined);
    // The slam-vs-kiss pitch bend reads the pre-solve closing speed; the solver's per-tick dp
    // clamp must not flatten a 150 WU/s ram into a 40 WU/s answer.
    cueArg.closingSpeed = p.preSolveClosingSpeed;
    cueArg.hullDamage = Number.isFinite(p.hullDamage) ? p.hullDamage : undefined;
    const cue = resolveCollisionCue(cueArg);
    const playOpts = _collisionPlayOpts;
    playOpts.position = p.pos;
    playOpts.gain = cue.gain;
    playOpts.rate = cue.rate;
    playOpts.ladderId = cue.ladderId || undefined;
    playOpts.forcePitchSpread = true;
    const voice = this.play(cue.recipeId, playOpts);
    const aMass = Number.isFinite(cueArg.massA) ? cueArg.massA : 16;
    const bMass = Number.isFinite(cueArg.massB) ? cueArg.massB : 16;
    // The duck follows audibility: a contact beyond hearing range is culled inside play() and
    // must not bow the player's music for a sound nobody heard.
    if (voice) {
      const duck = _collisionDuckArg;
      duck.mass = Math.max(aMass, bMass);
      duck.dp = Number.isFinite(p.dp) ? p.dp : p.impulse;
      duck.importance = cue.tier === 'broadside' ? 0.9 : cue.tier === 'slam' ? 0.7 : 0.35;
      this._applyWeightDuck(duck);
    }
  },

  _onOpticContact(p) {
    if (!p) return;
    const recipeId = OPTIC_CONTACT_RECIPES[p.kind];
    // Burst collapse rides the shared `_heardRecipes` window (`_onVisualEventAudio` gates the
    // same way): a prism ring can light a whole lattice neighborhood in one tick, so the first
    // admitted voice of each kind speaks for the tick. `_noteRecipeHeard` runs here — before
    // `play()`'s own bookkeeping — so a muted/blocked cue still collapses the rest of the burst.
    if (!recipeId || this._recipeHeardThisTick(recipeId)) return;
    this._noteRecipeHeard(recipeId);
    const rays = Number.isFinite(p.rays) ? p.rays : 0;
    this.play(recipeId, {
      position: p.pos || null,
      // A bigger ring lands a little louder; absorb/reflect keep fixed voices.
      gain: p.kind === 'prism' ? clamp(0.72 + rays * 0.02, 0.72, 0.92) : p.kind === 'reflect' ? 0.7 : 0.8,
    });
  },

  _onOpticRekindled(p) {
    // A lattice healing back is a whisper under the contact family — one soft shimmer per tick
    // no matter how many cells came up, so a shelved field never announces itself as a volley.
    if (!p || this._recipeHeardThisTick(OPTIC_REKINDLE_RECIPE)) return;
    this._noteRecipeHeard(OPTIC_REKINDLE_RECIPE);
    this.play(OPTIC_REKINDLE_RECIPE, { position: p.pos || null, gain: 0.32 });
  },

  _onKilled(p, mass) {
    if (!p) return;
    const rt = this.rt, ctx = rt.ctx;
    // player:death owns the player's defeat sound. entity:killed is also emitted for NPC-vs-NPC
    // combat, which should remain physically audible but must never masquerade as player reward.
    if (p.id === this.state.playerId) return;
    const nowMs = (Number(this.state && this.state.simTime) || 0) * 1000;
    const life = p.cueTargetGeneration ?? p.targetGeneration ?? p.occupantGeneration;
    if (!killVoiceAdmitted(rt._killAdmit ||= Object.create(null), p.id, nowMs, life)) return;
    const killedByPlayer = p.killerId === this.state.playerId;
    const signature = FIRST_HOUR_AUDIO_SIGNATURES.enemyKill;
    if (killedByPlayer) {
      if (rt.gunTails) {
        for (const tails of rt.gunTails.values()) {
          for (let i = tails.length - 1; i >= 0; i--) {
            const tail = tails[i];
            if (tail.gunAttackUntil > ctx?.currentTime) continue;
            const index = rt.voices.indexOf(tail);
            if (index >= 0 && tail.gunFamily) this._dropVoiceAt(index);
            tails.splice(i, 1);
          }
        }
      }
      this._applyPriorityCue({
        id: 'combat.player.kill',
        audioId: signature.recipeId,
        importance: signature.priority,
        playerRelevance: 1,
      });
    }
    // The presented fireball releases this voice. Web Audio does not count through a hero hold.
    const body = resolveKillMassVoice({
      mass: mass ?? p.mass, type: p.type, victimClass: p.victimClass, killedByPlayer,
    });
    // With a haul up the clank keeps the count, so the kill ladder stops climbing. A ship the haul itself
    // broke sounds lower the more is aboard, never quieter; a gun's kill steps back behind it.
    const aboard = killedByPlayer ? haulAtKill(this, p) : 0;
    const brokeBy = aboard > 0 ? p.provenance?.kind : null;
    const haulKill = brokeBy === 'collision' || brokeBy === 'massline_whip';
    const ladder = haulKill ? Math.max(0.7, 1 - 0.05 * aboard) : aboard > 0 ? 1 : swarmKillPitch(rt && rt._swarmChain);
    const roomKill = body.band !== 'capital' && !haulKill && isEnvironmentalKillPayload(p, this.state.playerId);
    const signatureBundle = !roomKill && killedByPlayer && body.recipeId === 'sfx.killMedium';
    let recipeId = body.recipeId;
    let rate = body.rate;
    if (roomKill) recipeId = 'sfx_room_kill_punch';
    else if (signatureBundle) {
      recipeId = signature.recipeId;
      rate = ladder;
    } else if (killedByPlayer && (body.band === 'light' || body.band === 'heavy')) {
      recipeId = body.band === 'light' ? 'sfx.killLightConfirmed' : 'sfx.killHeavyConfirmed';
      rate *= ladder;
    }
    if (body.hush && ctx) {
      this._duckMusic(undefined, { source: 'collision' });
      this._triggerHush({ kind: body.hush, pos: p.pos });
    }
    // One bowling throw, one room boom: victims of the same throw land inside one
    // 350 ms window, so only the first fireball speaks the punch. The stamp rides the
    // sim clock `nowMs` already used for kill admission above; a backwards clock
    // (new run) re-opens the window instead of swallowing the first punch.
    if (roomKill) {
      const lastRoomPunchMs = rt ? rt._roomKillLastMs : null;
      const sinceLastPunchMs = Number.isFinite(lastRoomPunchMs) ? nowMs - lastRoomPunchMs : Infinity;
      if (sinceLastPunchMs >= 0 && sinceLastPunchMs < ROOM_KILL_PUNCH_COLLAPSE_MS) return;
      if (rt) rt._roomKillLastMs = nowMs;
    }
    this.play(recipeId, {
      position: p.presentation?.position || p.pos,
      gain: roomKill ? 0.85 : body.gain * (brokeBy === 'weapon' && body.band !== 'capital' ? 0.5 : 1),
      rate,
      critical: killedByPlayer,
      primary: killedByPlayer,
    });
  },

  _onDestroyed(p) {
    if (!p) return;
    // Roster clears (prepareRun / discardPreparedNewGameScene) emit one destroyed per entity for
    // teardown bookkeeping — they are not deaths: skip the explosion voices + station hush that
    // would otherwise burst behind the loading veil against the old player position.
    if (isQuietRemoval(p.reason) || p.reason === 'combat_killed') return;
    // The combat fireball owns its kill voice. This path covers other physical removals of
    // drones, wrecks and stations. Asteroids have their own asteroid:destroyed handler.
    if (p.type === 'drone' || p.type === 'wreck' || p.type === 'station') {
      this.play(p.type === 'station' ? 'sfx_explosion_large' : 'sfx_explosion_small', { position: p.pos, gain: 0.8 });
      if (p.type === 'station') this._triggerHush({ kind: 'structure', pos: p.pos });
    }
  },

  // =========================================================================
  // Psychoacoustic drama layer — runtime
  // =========================================================================

  /**
   * Hostile round crossed the player's near-miss tube. Physics already dedupes per projectile and
   * gates by target/team; audio owns the supersonic whip-crack layered over the wide presentation
   * whoosh. Positioned at the crossing point so the crack lands on the correct ear.
   */
  _onNearMissAudio(p) {
    if (!p || p.targetId !== this.state.playerId) return;
    const rt = this.rt;
    if (!rt || !rt.ctx || rt._paused) return;
    const nowMs = this._wallClockMs();
    if (nowMs - rt._lastWhipMs < NEAR_MISS_CRACK.minGapMs) return;
    rt._lastWhipMs = nowMs;
    const crack = resolveNearMissCrack({ distance: p.distance, speed: p.speed });
    this.play('sfx_wpn_whip_crack', {
      position: p.pos || null,
      gain: crack.gain,
      rate: crack.rate,
    });
  },

  /**
   * Capacitor anticipation: combat:fire is a post-shot receipt, so the heavy mount's spool is
   * scheduled against its fresh cooldown — the whine crests as the capacitor tops off, then a
   * small ready tick marks the trigger live again. NPC heavies get the same treatment at
   * distance. One spool at a time: a battery of heavies shares the anticipation.
   */
  _maybeChargeWhine(p, owner) {
    const rt = this.rt, ctx = rt && rt.ctx;
    if (!ctx || ctx.state !== 'running' || rt._paused) return;
    const mounts = owner && owner.data && Array.isArray(owner.data.weapons) ? owner.data.weapons : null;
    let mount = null;
    if (mounts) {
      for (const w of mounts) {
        if (w && p.hardpointIdx != null && w.slotIndex === p.hardpointIdx) { mount = w; break; }
      }
      if (!mount) {
        for (const w of mounts) {
          if (w && w.defId === p.weaponId) { mount = w; break; }
        }
      }
    }
    const plan = resolveChargeWhine({
      weaponId: p.weaponId,
      mountClass: mount && mount.mountClass,
      // A heavy defId with no runtime mount record (e.g. an NPC capital) still spools — the
      // weapon-id gate inside resolveChargeWhine keeps light mounts silent either way.
      cooldownS: mount?._shotInterval > 0 ? mount._shotInterval : mount?._cooldown > 0 ? mount._cooldown : 1.1,
      nowS: ctx.currentTime,
    });
    if (!plan) return;
    if (ctx.currentTime < rt._chargeWhineUntilS) return;
    rt._chargeWhineUntilS = plan.readyAtS;
    const isPlayer = owner && owner.id === this.state.playerId;
    const positional = isPlayer ? null : { position: p.origin || (owner && owner.pos) || null, entity: owner };
    const whineVoice = this.play('sfx_wpn_capacitor_charge', {
      gain: CHARGE_WHINE.whineGain,
      startTime: plan.whineAtS,
      ...(positional || {}),
    });
    const readyVoice = this.play('sfx_wpn_capacitor_ready', {
      gain: CHARGE_WHINE.readyGain,
      startTime: plan.readyAtS + 0.01,
      ...(positional || {}),
    });
    if (!String(p.weaponId).includes('rail')) return;
    // Spool body: the railgun recipe itself at a reduced rate under the pitch climb, so the
    // spool warns in the gun's own voice before the shot. captionOwned keeps the fire
    // caption on the full-rate release, not on the charge. Voices are tracked so the next
    // combat:fire (or a vent/dry sag) releases them instead of letting them crest stale.
    const spoolVoice = this.play(RAILGUN_SPOOL.recipeId, {
      gain: RAILGUN_SPOOL.spoolGain,
      rate: RAILGUN_SPOOL.spoolRate,
      startTime: plan.whineAtS,
      captionOwned: true,
      ...(positional || {}),
    });
    rt._railgunSpoolVoices = [whineVoice, readyVoice, spoolVoice].filter(Boolean);
    rt._railgunSpoolOwnerId = p.ownerId != null ? p.ownerId : null;
    rt._railgunSpoolWeaponId = p.weaponId || null;
  },

  _onPlayerDeath(p) {
    // FX-22 R3 (N3): bump FIRST — a cold-buffer bark/instructor admitted just
    // before the lethal tick resolves after this handler and must drop on its
    // captured generation instead of deferring into the death cam. The death
    // sting below is a direct play() (no generation guard) scheduled after the
    // bump, so it is unaffected; respawn cues capture the new generation.
    bumpAudioSessionGeneration(this.rt);
    if (this.rt) {
      this.rt._commsChatterUntilS = 0;
      this.rt._commsImmediateUntilS = 0;
    }
    // Death is not a session boundary: only the open mic and its queue close here. The
    // duck/squelch envelopes (_commsDuckUntilS/Gain/Live, _criticalSquelchUntilMs,
    // _playerCriticalSquelchUntilMs, _lastSquelchEndTime) and _commsContext deliberately
    // survive — they are decaying same-run envelopes.
    this._dropInstructorQueue();
    this._resetPitCues(true);
    // FX-22 death boundary (same run, so cooldowns survive): cues scheduled into
    // the future and notices queued before the death must not sound after respawn.
    // What is already audible keeps its authored tail under the death blast.
    cancelPendingVoices(this.rt, { stopVoiceNow: (v) => this._stopVoiceNow(v) });
    cancelQueuedNotices(this.rt);
    // Big dramatic explosion at the player's location — use the dedicated heavy recipe, no position
    // (player is always at center, full volume). Duck the music so it hits hard. The death hush
    // drains the world out SLOWLY around the blast, then holds the silence while the wreck tumbles.
    this._duckMusic(2.0, { source: 'death' });
    this._triggerHush({ kind: 'death' });
    this.play('sfx_player_death', { gain: 1.0, captionOwned: true });
    this.play('sfx_death_sting', { gain: 0.8, captionOwned: true });
    this._emitNamedCaption(DEATH_CAPTION, { assertive: true });
  },

  _onPlayerRespawn(p) {
    this.rt._pitLost = false;
    // Ascending respawn chime — bright, hopeful, tells the player they're back in the fight.
    // Slight delay so the respawn visual has a beat before the audio lands. Both offsets ride
    // _defer so a session boundary mid-sequence cancels the tail instead of echoing into it.
    // One caption rides the whole answer; the fifth-up tail does not speak a second time.
    this._emitNamedCaption(RESPAWN_CAPTION);
    this._defer(() => {
      this.play('sfx_respawn_chime', { gain: 0.7, captionOwned: true });
      // Second chime a perfect fifth up for a triumphant feel
      this._defer(() => this.play('sfx_respawn_chime', { gain: 0.5, rate: 1.5, captionOwned: true }), 180);
    }, 250);
  },

  _onVisualEventAudio(payload) {
    const eventId = payload && typeof payload === 'object'
      ? (payload.id || payload.eventId || payload.kind || payload.lane)
      : payload;
    const cue = resolveVisualEventCue(eventId);
    if (!cue) return;
    const accessibility = this.state && this.state.settings && this.state.settings.accessibility;
    const captionsOn = !accessibility || accessibility.captions !== false;
    // combat:damage already spoke the layer. The juice alias must not play it again.
    const layerAlreadySpoke = typeof eventId === 'string' && eventId.startsWith('combat.damage.');
    if (!layerAlreadySpoke && visualEventAudioAllowed(this.state && this.state.settings) && !this._recipeHeardThisTick(cue.recipeId)) {
      this.play(cue.recipeId, {
        gain: 0.55 + cue.importance * 0.3,
        critical: cue.importance >= 0.8,
        captionOwned: captionsOn && !!cue.caption,
        position: (payload && (payload.position || payload.pos)) || null,
      });
    }
    if (captionsOn) {
      const video = this.state && this.state.settings && this.state.settings.video;
      const physical = cue.recipeId === 'sfx.shieldHit'
        || cue.recipeId === 'sfx.armorHit'
        || cue.recipeId === 'sfx.hullHit'
        || cue.recipeId === 'sfx.shieldBreak'
        || cue.recipeId === 'sfx_explosion_small'
        || cue.recipeId === 'sfx.killConfirmed';
      const pictureHeld = !!(video && (video.motionReduce || video.flashReduce))
        || !!(accessibility && accessibility.flashReduce);
      this._emitPresentationCaption(cue.caption, {
        assertive: cue.importance >= 0.8,
        shape: 'flash',
        physical,
        showVisible: !physical || pictureHeld,
        position: (payload && (payload.position || payload.pos)) || null,
      });
    }
  },

  _applyWeightDuck(input) {
    const rt = this.rt;
    if (!rt) return;
    rt._weightDuckEnvelope = weightDuckEnvelope(input, this._wallClockMs());
    invalidateBusGainCache(rt, 'music');
    invalidateBusGainCache(rt, 'ambient');
  },

  _recipeHeardThisTick(recipeId) {
    const rt = this.rt;
    if (!rt || !rt._heardRecipes) return false;
    const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : -1;
    if (rt._heardAudioTick !== tick) return false;
    return rt._heardRecipes.has(recipeId);
  },
};
