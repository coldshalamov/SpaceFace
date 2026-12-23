// Moved whole out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO): engineBeds handlers/passes.
// Zero behaviour change — bodies are verbatim with the host passed in as `host`
// (this -> host); audioSystem keeps one-line delegating methods and the subscribe
// table below is what those delegations call.

import { combatPressureThreat, pressureBedGainForThreat, PRESSURE_MIX, resolveBreachState, HULL_BREACH_MIX, resolveDryFireReadiness, DRY_FIRE } from './audioSystem.js';
import { captionRefusal } from './combatVerbCues.js';
import { readPublishedThrottle } from './elementaryVoices.js';
import { getNoiseBuffer } from './synth.js';
import { stepCueGain, CUE_GAIN } from '../presentation/throttleAnswer.js';
import { fuelReserveWarning, FUEL_LOW_FRACTION } from '../ui/fuelReserveWarning.js';

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export function updatePressureLayer(host) {
    const rt = host.rt, ctx = rt && rt.ctx;
    if (!ctx || rt._paused || !rt._pressureGain) return;
    const docked = !!(rt._docked || (host.state && host.state.ui && host.state.ui.docked));
    const threat = combatPressureThreat(rt.threatContext, docked);
    const now = ctx.currentTime;
    const gain = pressureBedGainForThreat(threat);
    const freq = PRESSURE_MIX.bedBaseHz + threat * PRESSURE_MIX.bedSpanHz;
    const sub = Math.max(0.0001,
      Math.pow(clamp((threat - PRESSURE_MIX.subAt) / (1 - PRESSURE_MIX.subAt), 0, 1), 2) * PRESSURE_MIX.subGain);
    const cache = rt._bedTargetCache || (rt._bedTargetCache = Object.create(null));
    if (cache.pressureGainNode !== rt._pressureGain || cache.pressureGain !== gain) {
      cache.pressureGainNode = rt._pressureGain;
      cache.pressureGain = gain;
      rt._pressureGain.gain.setTargetAtTime(gain, now, 0.12);
    }
    rt._pressureGain.gainValue = gain;
    if (cache.pressureFilterNode !== rt._pressureFilter || cache.pressureFreq !== freq) {
      cache.pressureFilterNode = rt._pressureFilter;
      cache.pressureFreq = freq;
      rt._pressureFilter.frequency.setTargetAtTime(freq, now, 0.15);
    }
    if (cache.pressureSubNode !== rt._pressureSubGain || cache.pressureSub !== sub) {
      cache.pressureSubNode = rt._pressureSubGain;
      cache.pressureSub = sub;
      rt._pressureSubGain.gain.setTargetAtTime(sub, now, 0.18);
    }
    rt._pressureSubGain.gainValue = sub;
  }

export function updateHullBreach(host, now, dt) {
    const rt = host.rt, ctx = rt && rt.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const player = host.state && host.state.entities && typeof host.state.entities.get === 'function'
      ? host.state.entities.get(host.state.playerId)
      : null;
    const hullPct = player && player.hullMax > 0 ? clamp(player.hull / player.hullMax, 0, 1) : 1;
    const alive = !!(player && player.alive);
    const docked = !!((player && player.flags && player.flags.docked)
      || rt._docked
      || (host.state && host.state.ui && host.state.ui.docked));
    const input = rt._breachInput || (rt._breachInput = {});
    input.hullPct = hullPct; input.alive = alive; input.docked = docked; input.active = rt._breachActive;
    const st = resolveBreachState(input, rt._breachScratch || (rt._breachScratch = {}));
    rt._breachActive = st.active;
    if (st.edge === 'enter') {
      host._ensureBreachBed();
      host.play('sfx_hull_decompress', { gain: 0.75 });
      rt._breachNextGroanS = now + 1.4;
    } else if (st.edge === 'exit' && !st.exitSilent) {
      host.play('sfx_hull_repressurize', { gain: 0.5 });
    }
    // A rebuilt AudioContext drops the bed without a new enter edge — rebuild while breached.
    if (st.active && !rt._breachBed) host._ensureBreachBed();

    const k = 1 - Math.exp(-(Number.isFinite(dt) && dt > 0 ? dt : 0.016) / HULL_BREACH_MIX.intensityTauS);
    rt._breachIntensity += (st.intensity - rt._breachIntensity) * k;
    if (!st.active && rt._breachIntensity < 0.005) rt._breachIntensity = 0;
    const intensity = rt._breachIntensity;

    // Pull the world buses into a hollow low-pass while breached.
    const cutHz = HULL_BREACH_MIX.openHz * Math.pow(HULL_BREACH_MIX.minCutHz / HULL_BREACH_MIX.openHz, intensity);
    if (Math.abs(cutHz - rt._breachCutHz) / Math.max(1, rt._breachCutHz) > 0.02) {
      for (const f of rt._breachFilters) {
        try { f.frequency.setTargetAtTime(cutHz, now, HULL_BREACH_MIX.filterTauS); } catch (_) {}
      }
      rt._breachCutHz = cutHz;
    }

    // Conduction bed — the ship's rumble arriving through the seat instead of the air.
    const bed = rt._breachBed;
    if (bed) {
      const bedTarget = intensity * HULL_BREACH_MIX.bedPeak;
      const subTarget = Math.pow(intensity, 1.6) * HULL_BREACH_MIX.subPeak;
      if (Math.abs(bedTarget - (rt._breachBedGainW || 0)) > 0.0008) {
        try { bed.noiseGain.gain.setTargetAtTime(Math.max(0.0001, bedTarget), now, 0.12); } catch (_) {}
        rt._breachBedGainW = bedTarget;
      }
      if (Math.abs(subTarget - (rt._breachSubGainW || 0)) > 0.0008) {
        try { bed.subGain.gain.setTargetAtTime(Math.max(0.0001, subTarget), now, 0.12); } catch (_) {}
        rt._breachSubGainW = subTarget;
      }
    }

    // The frame arguing with the vacuum — randomized spacing is cosmetic only.
    if (st.active && now >= rt._breachNextGroanS) {
      host.play('sfx_hull_stress_groan', { gain: 0.28 + 0.3 * intensity });
      rt._breachNextGroanS = now + HULL_BREACH_MIX.groanMinS + Math.random() * HULL_BREACH_MIX.groanVarS;
    }
  }

export function ensureBreachBed(host) {
    const rt = host.rt, ctx = rt && rt.ctx;
    const out = rt && (rt.breachBus || rt.sfxBus);
    if (!ctx || rt._breachBed || !out) return;
    try {
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx, rt._caches);
      noise.loop = true;
      try { noise.playbackRate.value = 0.5; } catch (_) {}
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.value = 240;
      noiseFilter.Q.value = 0.6;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.0001;
      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      // breachBus carries the sliders and joins downstream of the breach low-pass stage — the bed is
      // conducted, not airborne, so it stays present while the world outside muffles away.
      noiseGain.connect(out);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = 34;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.0001;
      sub.connect(subGain);
      subGain.connect(out);
      noise.start();
      sub.start();
      rt._breachBed = { noise, noiseFilter, noiseGain, sub, subGain };
      rt._breachBedGainW = 0.0001;
      rt._breachSubGainW = 0.0001;
    } catch (_) {}
  }

export function updateDryFire(host) {
    const rt = host.rt;
    const input = host.state && host.state.input;
    const held = !!(input && input.fire);
    const was = rt._fireHeldPrev;
    rt._fireHeldPrev = held;
    if (!held || was) return;
    const player = host.state && host.state.entities && typeof host.state.entities.get === 'function'
      ? host.state.entities.get(host.state.playerId)
      : null;
    if (!player || player.alive === false) return;
    if ((player.flags && player.flags.docked) || rt._docked
      || (host.state.ui && host.state.ui.docked)) return;
    const readiness = resolveDryFireReadiness(player, host.state);
    if (!readiness.clack) return;
    if (readiness.needsLock) captionRefusal(host, 'no_target');
    host.play(readiness.needsLock ? 'sfx_refusal_target' : 'sfx_wpn_dry_fire', {
      gain: DRY_FIRE.gain, captionOwned: readiness.needsLock,
    });
    // A dry press on a spooling player railgun sags the charge flat instead of letting the
    // scheduled spool crest into a ready tick for a shot that never released.
    host._sagRailgunSpool({ ownerId: host.state.playerId, weaponId: rt._railgunSpoolWeaponId, phase: 'dry' });
  }

export function updateCruiseLoop(host, dt) {
    const rt = host.rt;
    const voice = rt && rt.loops && rt.loops.cruise;
    if (!voice || !voice.gain || !rt.ctx) return;
    const entities = host.state && host.state.entities;
    const player = entities && typeof entities.get === 'function' ? entities.get(host.state.playerId) : null;
    const input = (host.state && host.state.input) || {};
    const throttle = readPublishedThrottle({
      frame: player && player._flightFrame,
      moveZ: input.moveZ,
      moveX: input.moveX,
    });
    const stepped = stepCueGain(rt._cruiseGain == null ? 0 : rt._cruiseGain, throttle, dt);
    rt._cruiseGain = stepped.gain;
    const loud = CUE_GAIN.loud || 1;
    const scale = loud > 0 ? stepped.gain / loud : 0;
    const base = voice._baseGain != null ? voice._baseGain : 0.35;
    host._setParam(voice.gain.gain, Math.max(0.0001, base * scale), rt.ctx.currentTime, 0.05);
  }

export function updateFuelVoice(host) {
    const rt = host.rt;
    const fuel = host.state && host.state.fuel;
    if (!rt || !fuel) return;
    const max = Number(fuel.max) || 0;
    const current = Number(fuel.current);
    const fraction = max > 0 && Number.isFinite(current) ? current / max : 1;
    const armed = rt._fuelVoiceArmed === true;
    const edge = fuelReserveWarning(rt._fuelPrevWarn, fraction, armed);
    rt._fuelPrevWarn = edge;
    rt._fuelVoiceArmed = true;
    if (edge.speak) host._startFuelReserve();
    if (edge.clear || (rt._fuelThin != null && rt._fuelThin < 1 && fraction >= FUEL_LOW_FRACTION)) {
      host._stopFuelReserve();
      rt._fuelThin = 1;
      rt._fuelEmptyStung = false;
    }
  }

export function startFuelReserve(host) {
    const rt = host.rt;
    if (!rt || !rt.loops || rt.loops.fuelReserve) return;
    const voice = host._startLoopVoice('sfx_fuel_reserve', null, 0.4);
    if (!voice) return;
    rt.loops.fuelReserve = voice;
    host._emitPresentationCaption('Fuel reserve.', { channel: 'fuel' });
  }

export function stopFuelReserve(host) {
    const rt = host.rt;
    const voice = rt && rt.loops && rt.loops.fuelReserve;
    if (!voice) return;
    host._endLoopVoice(voice);
    delete rt.loops.fuelReserve;
  }

export function updateSlipstreamHiss(host) {
    const rt = host.rt;
    if (!rt || !rt.loops) return;
    const slip = host.state && host.state.render && host.state.render.slipstream;
    const active = !!(slip && slip.active) && !rt._paused;
    if (!active) {
      const current = rt.loops.slipstream;
      if (current) {
        host._endLoopVoice(current);
        delete rt.loops.slipstream;
      }
      return;
    }
    const ctx = rt.ctx;
    if (!ctx || ctx.state !== 'running') return;
    let voice = rt.loops.slipstream;
    if (!voice) {
      voice = host._startLoopVoice('sfx_rcs_hiss', null, 0.12);
      if (!voice) return;
      voice.role = 'engineLoop';
      voice.busName = 'engine';
      rt.loops.slipstream = voice;
    }
    const intensity = Math.max(0, Math.min(1, Number(slip.intensity) || 0));
    const targetGain = 0.03 + 0.1 * intensity;
    if (voice.gain && voice.gain.gain) {
      host._setParam(voice.gain.gain, targetGain, ctx.currentTime, 0.06);
    }
  }

export function updateBrakeHiss(host, dt) {
    const rt = host.rt, ctx = rt.ctx;
    if (!ctx || rt._paused) return;
    if (!rt.brakeGain) host._ensureBrakeHiss();
    if (!rt.brakeGain) return;

    const player = host.state.entities.get(host.state.playerId);
    const speed = player && player.vel ? Math.hypot(player.vel.x, player.vel.z) : 0;
    const actions = host.state.input && host.state.input.actions;
    const braking = !!(actions && actions.brake) || !!(host.state.input && host.state.input.brake);
    // U7: the brake's rising edge gets a one-shot bite — the bed below is the sustain, this is
    // the onset. Exactly one cue per press.
    if (braking && !rt._brakeWasHeld) {
      host.play('sfx_brake_bite', { gain: 0.7 });
    }
    rt._brakeWasHeld = braking;

    let decel = 0;
    if (rt._prevSpeed !== undefined) {
      decel = Math.max(0, rt._prevSpeed - speed) / Math.max(0.001, dt);
    }
    rt._prevSpeed = speed;

    let targetGain = 0.0001;
    if (braking && speed > 20) {
      targetGain = Math.min(0.25, Math.max(0.04, decel * 0.04));
    }

    // setTargetAtTime is memoryless: re-issuing the same (target, timeConstant) from the curve's
    // own current value reproduces the identical exponential, so a frame whose targets are
    // unchanged may skip the write with no effect at all on the audible signal. Everything above
    // — including `rt._prevSpeed` — still runs every frame, and a changed target is written on the
    // very frame it appears, so a brake onset is never delayed, dropped or re-levelled.
    const now = ctx.currentTime;
    const rate = rt._bulletTimePitch || 1;
    const cache = rt._bedTargetCache || (rt._bedTargetCache = Object.create(null));
    if (rt.brakeNoise && rt.brakeNoise.playbackRate
      && (cache.brakeNoiseNode !== rt.brakeNoise || cache.brakeRate !== rate)) {
      cache.brakeNoiseNode = rt.brakeNoise;
      cache.brakeRate = rate;
      rt.brakeNoise.playbackRate.setTargetAtTime(rate, now, 0.05);
    }
    if (cache.brakeGainNode !== rt.brakeGain || cache.brakeGain !== targetGain) {
      cache.brakeGainNode = rt.brakeGain;
      cache.brakeGain = targetGain;
      rt.brakeGain.gain.setTargetAtTime(targetGain, now, 0.05);
    }
  }

export const engineBedUpdates = {
  _updatePressureLayer: updatePressureLayer,
  _updateHullBreach: updateHullBreach,
  _ensureBreachBed: ensureBreachBed,
  _updateDryFire: updateDryFire,
  _updateCruiseLoop: updateCruiseLoop,
  _updateFuelVoice: updateFuelVoice,
  _startFuelReserve: startFuelReserve,
  _stopFuelReserve: stopFuelReserve,
  _updateSlipstreamHiss: updateSlipstreamHiss,
  _updateBrakeHiss: updateBrakeHiss,
};
