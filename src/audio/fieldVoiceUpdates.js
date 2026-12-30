import { clamp } from '../core/math.js';
import { entityNeedsExactAudio } from './audioActiveSet.js';
import { originShiftReset, resolveAnomalyEvidenceCue, voiceInheritsOwner } from './bedMixPolicy.js';
import { AUDIO_RECIPE_BY_ID } from './recipeIndex.js';
import { planGateThroat, admitGateThroatCaption, GATE_THROAT_GAIN_FLOOR, GATE_THROAT_PEAK } from './gateThroatVoice.js';
import { D_FAR } from './handlers/combat.js';
import { cameraFramePan } from './handlers/ui.js';
import { dopplerFactor } from './hitVoice.js';
import { emitAdmittedRecipeCaption } from './recipeCaptions.js';
import { createWreckCoolingMemory, planWreckCooling } from './wreckCoolingVoice.js';
import { weaponOwnerForLife } from '../runtime/requiredWeaponOutcomes.js';

// Sync-read options for the 0.1 s / 0.05 s cadence loops — entityNeedsExactAudio reads
// fields synchronously, so one shared options object serves every call site.
export const _exactAudioOpts = { playerId: null };

export function remoteEngineNeedsExactAudio(entity, options) {
  const projectedThrottle = entity.remoteEngineThrottle;
  return projectedThrottle === undefined
    ? entityNeedsExactAudio(entity, options)
    : entity.alive !== false && Number.isFinite(projectedThrottle);
}

// --- positional model (ARCHITECTURE / spec) ---
export const D_NEAR = 40;     // wu — full volume within this

// Undocked station approach bed (WF-13): the swell reaches the player inside this radius and
// peaks well under the docked hum — you hear the place before you reach the ring.
const APPROACH_HUM_FAR_WU = 620;

const APPROACH_HUM_PEAK = 0.028;

// Whose place it is, at hum scale: the room-tone layer colors the sector pedal by faction
// ("Concord rests on a fifth, Reach leans a half-step, Choir hangs a raised fourth") — the
// approach bed leans the same directions at a few percent, enough that the ear reads a
// different place before the ring. Unlisted houses keep the rest rate.
const APPROACH_HUM_FACTION_RATE = Object.freeze({
  faction_scn: 1.0,
  faction_reach: 0.94,
  faction_choir: 1.06,
});

// Wreck cooling voice (inf-wreck-cooling-voice): aftermath only — the same "combat owns the
// mix" line the place accents hold, so a hulk's ticking waits out the fight that made it.
const WRECK_COOL_THREAT_HOLD = 0.35;

const LOOP_HEARING_RELEASE_S = 0.5;  // grace before a culled loop releases its node graph

export const fieldVoiceUpdates = {
  /**
   * THE PLACE ANSWERS WF-13 — undocked, the nearest dockable station's hum answers proximity.
   * One unpositioned ambient loop (the docked bed's own recipe) whose gain is the distance falloff
   * the positioned voices use; the docked hum owns the berth, so this stays silent while docked.
   * Read-only over state; the loop is a resident sample body, so a station sounds like a place
   * before the player ever reaches the ring.
   */
  _updateApproachHum(now) {
    const rt = this.rt;
    if (!rt || !rt.loops) return;
    const stop = () => {
      if (!rt.loops.approachHum) return;
      this._endLoopVoice(rt.loops.approachHum);
      delete rt.loops.approachHum;
    };
    if (rt._docked || rt._paused || rt._lifecycleSuspended || !this.state) { stop(); return; }
    const station = this._nearestDockableStation();
    const pp = station ? this._playerPos() : null;
    const target = station && pp
      ? this._approachHumGain(Math.hypot(station.pos.x - pp.x, station.pos.z - pp.z))
      : 0;
    if (target <= 0.0004) { stop(); return; }
    // The hum speaks for the station's house: a faction change re-voices the bed (next tick).
    const factionId = (station.data && station.data.factionId) || null;
    let voice = rt.loops.approachHum;
    if (voice && voice._approachFaction !== factionId) { stop(); return; }
    if (!voice) {
      const amp = this._ampFor(AUDIO_RECIPE_BY_ID.sfx_station_hum) || 1;
      voice = this._startLoopVoice('sfx_station_hum', null, APPROACH_HUM_PEAK / amp,
        { busName: 'ambient', rate: APPROACH_HUM_FACTION_RATE[factionId] || 1 });
      if (!voice) return;
      voice._approachFaction = factionId;
      rt.loops.approachHum = voice;
    }
    // Smooth seconds-scale ramp: the approach is a swell, not a fader snap.
    try { voice.gain.gain.setTargetAtTime(target, rt.ctx.currentTime, 0.35); } catch (_) {}
  },

  _approachHumGain(distanceWu) {
    const frac = clamp(1 - (distanceWu - D_NEAR) / (APPROACH_HUM_FAR_WU - D_NEAR), 0, 1);
    return frac * frac * APPROACH_HUM_PEAK;
  },

  /** Nearest live dockable station body (read-only; dockless platforms and gates run no hum). */
  _nearestDockableStation() {
    const state = this.state;
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos) return null;
    const listener = this._playerPos();
    const list = (state.entityIndex && state.entityIndex.stations) || state.entityList || [];
    let best = null;
    let bestD2 = Infinity;
    for (const e of list) {
      if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
      if (e.data && e.data.dockless === true) continue;
      // Gates spawn as station bodies (data.isGate, wormholes included) but are no berth: they
      // sing their own throat (_updateGateThroat) instead of a docking station's bed.
      if (e.data && (e.data.isGate === true || e.data.isWormhole === true)) continue;
      const d2 = (e.pos.x - listener.x) * (e.pos.x - listener.x)
        + (e.pos.z - listener.z) * (e.pos.z - listener.z);
      if (d2 < bestD2) { bestD2 = d2; best = e; }
    }
    return best;
  },

  /**
   * inf-gate-throat-voice (WF-13) — a jump gate sounds like a gate. The nearest live gate inside
   * hearing sings its own throat (ring-hum for a jump gate, a sagging moan for a wormhole): one
   * ambient loop panned on the gate's bearing, swelling with distance, detuned across the same
   * 400 wu spin-up radius the picture's swirl winds up on. Silent docked, paused, suspended or
   * off flight; bows under a live fight and the critical-cue duck; re-voices on a new gate; one
   * authored caption per gate visit. Read-only over state; the planner owns the decision.
   */
  _updateGateThroat() {
    const rt = this.rt;
    if (!rt || !rt.loops) return;
    const stop = () => {
      const held = rt.loops.gateThroat;
      if (!held) return;
      this._endLoopVoice(held);
      delete rt.loops.gateThroat;
    };
    const state = this.state;
    if (!state || rt._docked || rt._paused || rt._lifecycleSuspended
      || (state.mode != null && state.mode !== 'flight')) { stop(); return; }
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos) { stop(); return; }
    const gates = state.entityIndex && state.entityIndex.gates;
    const listener = this._playerPos();
    const plan = planGateThroat(gates, listener, rt.threat,
      rt._gateThroatPlan || (rt._gateThroatPlan = {}));
    if (!plan) { rt._hearingGate = null; stop(); return; }
    if (rt._hearingGate !== plan.gateId || rt._hearingKind !== plan.kind) {
      rt._hearingGate = plan.gateId;
      rt._hearingKind = plan.kind;
      if (admitGateThroatCaption(rt._gateThroatCaption ||= {}, plan.kind + ':' + plan.gateId, this._voiceNowS())) {
        emitAdmittedRecipeCaption(this, plan.recipeId, AUDIO_RECIPE_BY_ID[plan.recipeId],
          { position: { x: plan.x, z: plan.z } }, 'ambient');
      }
    }
    if (!(plan.gain > GATE_THROAT_GAIN_FLOOR) || this._isMuted()) { stop(); return; }
    let voice = rt.loops.gateThroat;
    // A different gate (or a recycled id that is now a wormhole) re-voices on the next tick.
    if (voice && (voice._gateId !== plan.gateId || voice.recipeId !== plan.recipeId)) { stop(); return; }
    if (!voice) {
      const recipe = AUDIO_RECIPE_BY_ID[plan.recipeId];
      const amp = this._ampFor(recipe) || 1;
      voice = this._startLoopVoice(plan.recipeId, null, GATE_THROAT_PEAK / amp,
        { busName: 'ambient', rate: plan.rate, follow: true });
      if (!voice) return;
      voice._gateId = plan.gateId;
      rt.loops.gateThroat = voice;
    }
    const t = rt.ctx ? rt.ctx.currentTime : 0;
    const duck = Number.isFinite(rt._priorityDuckWeapon) ? rt._priorityDuckWeapon : 1;
    // The duck pass composes _baseGain with the critical-cue duck; keep it on the distance read.
    voice._baseGain = plan.gain;
    this._setParam(voice.gain && voice.gain.gain, plan.gain * duck, t, 0.35);
    if (voice._panner && voice._panner.pan) {
      this._setParam(voice._panner.pan, cameraFramePan(plan.x, listener.x), t, 0.25);
    }
    this._detuneGateThroat(voice, plan.spinCents, t);
  },

  /** Glide every source of the throat voice to `cents` (the spin-up rides detune, not rate). */
  _detuneGateThroat(voice, cents, t) {
    if (!voice || voice._spinCents === cents) return;
    voice._spinCents = cents;
    const apply = (sources) => {
      if (!sources) return;
      for (let i = 0; i < sources.length; i++) {
        const detune = sources[i] && sources[i].detune;
        if (detune && typeof detune.setTargetAtTime === 'function') {
          try { detune.setTargetAtTime(cents, t, 0.6); } catch (_) {}
        }
      }
    };
    apply(voice.sources);
    if (voice.subVoices) {
      for (let i = 0; i < voice.subVoices.length; i++) apply(voice.subVoices[i] && voice.subVoices[i].sources);
    }
  },

  /**
   * inf-wreck-cooling-voice (WF-13) — the hulks you just made sound their cooling. A sim-stamped
   * fresh wreck ticks and groans on the same clock its fire and smoke read (wreckAftermathState),
   * positioned on the hulk, densest just after the flame gutters, silent once cold; unstamped
   * set dressing never speaks. Aftermath only: held while combat owns the mix, silent docked,
   * paused or off the flight mode. Read-only over state; the planner owns the bounded clocks.
   */
  _updateWreckCooling() {
    const rt = this.rt;
    const state = this.state;
    if (!rt || !state || rt._docked || rt._paused || rt._lifecycleSuspended) return 0;
    if (state.mode != null && state.mode !== 'flight') return 0;
    if (rt.threat != null && rt.threat >= WRECK_COOL_THREAT_HOLD) return 0;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos) return 0;
    const memory = rt._wreckCooling || (rt._wreckCooling = createWreckCoolingMemory());
    const rows = rt._wreckCoolingRows || (rt._wreckCoolingRows = []);
    const wrecks = (state.entityIndex && state.entityIndex.wrecks) || state.entityList || null;
    const count = planWreckCooling(wrecks, this._playerPos(), Number(state.simTime) || 0, memory, rows);
    for (let i = 0; i < count; i++) {
      const row = rows[i];
      // The first voice a hulk speaks carries its authored caption (bearing included); the rest
      // of its cooling stays caption-owned so a ticking wreck never floods the caption floor.
      this.play(row.recipeId, {
        gain: row.gain,
        rate: row.rate,
        position: row.position,
        captionOwned: !row.first,
      });
    }
    return count;
  },

  _updateAnomalyEvidence() {
    const state = this.state;
    const entities = state && state.entities;
    if (!entities || typeof entities.get !== 'function') return;
    const rt = this.rt;
    const simTime = Number(state.simTime) || 0;
    const book = rt._anomalyHeard || (rt._anomalyHeard = Object.create(null));
    const heardIds = Object.keys(book);
    for (let i = 0; i < heardIds.length; i++) {
      const key = heardIds[i];
      const numeric = Number(key);
      const ent = entities.get(key) || (Number.isFinite(numeric) ? entities.get(numeric) : null);
      if (!ent || ent.alive === false) delete book[key];
    }
    const ring = rt._anomalyCandidates;
    if (!ring || ring.length === 0) return;
    let played = false;
    for (let i = 0; i < ring.length; i++) {
      if (played) break;
      const ent = entities.get(ring[i]);
      if (!ent || ent.alive === false) continue;
      const data = ent.data || {};
      const cue = resolveAnomalyEvidenceCue({
        type: ent.type,
        poiType: data.poiType,
        scanned: data.scanned === true,
        perceived: data.perceived === true || data.contacted === true,
        hostile: !!(data.ai && data.ai.combatant) && data.scanned !== true && data.perceived !== true,
      });
      if (!cue.play) continue;
      const id = ent.id;
      const last = Number(book[id]) || 0;
      if (simTime - last < 12) continue;
      book[id] = simTime;
      const voice = this.play(cue.recipeId, { gain: cue.gain, position: ent.pos || null, captionOwned: true });
      if (voice) this._emitPresentationCaption(cue.caption, { channel: 'cue' });
      played = true;
    }
  },

  // Track positional loop voices toward their target's current position AND refresh every loop's
  // live audibility score. 20 Hz is plenty: this is the ranking the next steal reads.
  _updateLoopPositions(now) {
    const rt = this.rt;
    const entities = this.state && this.state.entities;
    if (!rt || !entities || typeof entities.get !== 'function') return;
    const world = this.state.world;
    const seq = world && world.frameOriginSeq;
    const origin = world && world.frameOrigin;
    if (originShiftReset(rt._audioOriginSeq, seq)) {
      const prev = rt._audioOrigin;
      const ox = Number(origin && origin.x);
      const oz = Number(origin && origin.z);
      const shifted = prev && Number.isFinite(ox) && Number.isFinite(oz);
      const dx = shifted ? ox - prev.x : 0;
      const dz = shifted ? oz - prev.z : 0;
      for (const k in rt.loops) {
        const voice = rt.loops[k];
        if (!voice) continue;
        voice._audioGainTarget = undefined;
        voice._audioPanTarget = undefined;
        // A stored fixed position is in frame-local coordinates too; carry it across the rebase.
        if (shifted && voice.trackId == null && voice._loopPos) {
          voice._loopPos.x += dx;
          voice._loopPos.z += dz;
        }
      }
      rt._audioOrigin = Number.isFinite(ox) && Number.isFinite(oz) ? { x: ox, z: oz } : null;
    } else if (!rt._audioOrigin && origin
      && Number.isFinite(Number(origin.x)) && Number.isFinite(Number(origin.z))) {
      rt._audioOrigin = { x: Number(origin.x), z: Number(origin.z) };
    }
    if (Number.isFinite(Number(seq))) rt._audioOriginSeq = Number(seq);
    const pp = this._playerPos();
    _exactAudioOpts.playerId = this.state && this.state.playerId;
    // One voice can be keyed twice for a frame; score each voice once.
    const seen = rt._loopScanSeen || (rt._loopScanSeen = new Set());
    seen.clear();
    for (const k in rt.loops) {
      const v = rt.loops[k];
      if (!v || seen.has(v)) continue;
      seen.add(v);
      this._applyLoopPosition(v, rt, entities, pp, now);
    }
    for (const v of rt.loopVoices || []) {
      if (!v || seen.has(v)) continue;
      seen.add(v);
      this._applyLoopPosition(v, rt, entities, pp, now);
    }
  },

  _applyLoopPosition(v, rt, entities, pp, now) {
    if (!v) return;
    // A loop already in its authored release must not have its gain re-targeted by this pass.
    if (v._stopped) return;
    const tracked = v.trackId != null;
    let e = null;
    if (tracked) {
      e = v._trackOwnerGeneration != null
        ? weaponOwnerForLife(this.state, v.trackId, v._trackOwnerGeneration) : entities.get(v.trackId);
      if (e && !voiceInheritsOwner(v, e)) {
        for (const k in rt.loops) {
          if (rt.loops[k] !== v) continue;
          this._endLoopVoice(v);
          delete rt.loops[k];
        }
        return;
      }
      if (e && v._trackEntity == null) v._trackEntity = e;
      if (!e || !e.pos || !Number.isFinite(e.pos.x) || !Number.isFinite(e.pos.z)) {
        // The tracked entity is gone (destroyed or despawned across a boundary): a positional
        // loop that can never be re-anchored would drone at its frozen gain forever. Release it,
        // drop the map entry, and clear any stale desire flag so _frame cannot resurrect it.
        for (const k in rt.loops) {
          if (rt.loops[k] !== v) continue;
          if (k.startsWith('beam_') && rt._wantBeam) {
            delete rt._wantBeam[k.slice(5)];
            if (rt._wantBeamLife) delete rt._wantBeamLife[k.slice(5)];
          }
          else if (k === 'mining') rt._wantMining = null;
          this._endLoopVoice(v);
          delete rt.loops[k];
        }
        return;
      }
    }
    const pos = tracked ? e.pos : v._loopPos;
    const envelope = Number.isFinite(v._fieldEnvelope) ? v._fieldEnvelope : 1;
    const statusScale = Number.isFinite(v._statusScale) ? v._statusScale : 1;
    const base = Number.isFinite(v._audibilityBase)
      ? v._audibilityBase
      : (Number(v._baseGain) || Number(v.callGain) || 0);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
      // A non-positional bed (station room tone, fuel alarm) is ranked by its authored level.
      v.dist = 0;
      v._audibility = Math.max(0, base * envelope * statusScale
        * (v._audioResidencyActive === false ? 0 : 1));
      return;
    }
    const d = Math.hypot(pos.x - pp.x, pos.z - pp.z);
    v.dist = d;
    let att = clamp(1 - (d - D_NEAR) / (D_FAR - D_NEAR), 0, 1); att *= att;
    const needsExact = v._remoteEngine ? remoteEngineNeedsExactAudio : entityNeedsExactAudio;
    const exact = !tracked || needsExact(e, _exactAudioOpts);
    const preserveRemote = v.busName === 'ui' || v.busName === 'combat';
    const floor = () => {
      v._audibility = 0;
      if (v._audioResidencyActive !== false) {
        try { v.gain.gain.setTargetAtTime(0.0001, now, 0.05); } catch (_) {}
        v._audioResidencyActive = false;
        v._audioGainTarget = 0.0001;
      }
    };
    if (!preserveRemote && exact !== true) { floor(); return; }
    if (!preserveRemote && d > D_FAR) { floor(); return; }
    if (preserveRemote && d > D_FAR) {
      // Combat/UI loops skip the residency mute, so a beam carried past hearing would hold
      // its node graph at the gain floor forever. Hold the floor briefly, then release it —
      // want flags survive, and _frame re-arms through _startLoopVoice (a cheap no-op while
      // still out of range) the moment the source crosses back inside hearing.
      v._audibility = 0;
      if (v._audioCulledSince == null) {
        v._audioCulledSince = now;
      } else if (now - v._audioCulledSince >= LOOP_HEARING_RELEASE_S) {
        for (const k in rt.loops) {
          if (rt.loops[k] !== v) continue;
          this._endLoopVoice(v);
          delete rt.loops[k];
        }
        return;
      }
      if (v._audioResidencyActive !== false) {
        try { v.gain.gain.setTargetAtTime(0.0001, now, 0.05); } catch (_) {}
        v._audioResidencyActive = false;
        v._audioGainTarget = 0.0001;
      }
      return;
    }
    v._audioCulledSince = null;
    v._audioResidencyActive = true;
    const pan = cameraFramePan(pos.x, pp.x);
    const t = now == null ? rt.ctx.currentTime : now;
    const isWeaponLoop = v.role === 'weaponLoop'
      || (v.busName === 'combat' && v.loop);
    const priorityDuck = isWeaponLoop
      ? (rt._priorityDuckWeapon == null ? 1 : rt._priorityDuckWeapon)
      : 1;
    const gainTarget = Math.max(0.0001, (v._baseGain || 0.3) * att * priorityDuck * envelope * statusScale);
    // Its own level, before the brief critical-cue duck: that must not cost the loop its seat,
    // nor let the ambience swell back while the cue is speaking.
    v._audibility = Math.max(0, base * att * envelope * statusScale);
    if (!Number.isFinite(v._audioGainTarget) || Math.abs(v._audioGainTarget - gainTarget) > 1e-5) {
      try { v.gain.gain.setTargetAtTime(gainTarget, t, 0.05); } catch (_) {}
      v._audioGainTarget = gainTarget;
    }
    if (v._panner && (!Number.isFinite(v._audioPanTarget) || Math.abs(v._audioPanTarget - pan) > 1e-5)) {
      try { v._panner.pan.setTargetAtTime(pan, t, 0.05); } catch (_) {}
      v._audioPanTarget = pan;
    }
    if (v._remoteEngine && e) {
      const playerEnt = this.state && this.state.playerId != null ? entities.get(this.state.playerId) : null;
      const factor = dopplerFactor(pp, playerEnt && playerEnt.vel, e.pos, e.vel);
      const baseRate = Number.isFinite(v.baseRate) ? v.baseRate : 1;
      this._setVoiceRate(v, baseRate * factor);
    }
  },
};
