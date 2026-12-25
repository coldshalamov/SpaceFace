import { getPaletteClassName } from './bedMixPolicy.js';
import { isPriorityDuckTarget } from './cuePriorityBus.js';

export const musicHandoffUpdates = {
  /** Apply cue-priority envelope gains to continuous engine + weapon loops each frame. */
  _updatePriorityDuckGains() {
    const rt = this.rt;
    if (!rt || !rt._priorityBus) return;
    const nowMs = this._wallClockMs();
    rt._priorityDuckEngine = rt._priorityBus.gainFor(rt._priorityEngineProbe, nowMs);
    rt._priorityDuckWeapon = rt._priorityBus.gainFor(rt._priorityWeaponProbe, nowMs);

    // Scale active beam/weapon loops without touching music/critical one-shots.
    const wDuck = rt._priorityDuckWeapon;
    if (rt.loops) {
      for (const key in rt.loops) {
        const v = rt.loops[key];
        if (!v || !v.gain || !v.gain.gain) continue;
        const isWeaponLoop = key.startsWith('beam_') || v.role === 'weaponLoop'
          || (v.busName === 'combat' && v.loop);
        // Tracked loops belong to _updateLoopPositions, which already composes
        // _priorityDuckWeapon with the distance attenuation — a second writer on the same
        // AudioParam would push the un-attenuated product and re-boost culled loops.
        if (!isWeaponLoop || v.trackId != null) continue;
        const base = v._baseGain != null ? v._baseGain : (v.callGain != null ? v.callGain : 0.5);
        this._setParam(v.gain.gain, Math.max(0.0001, base * wDuck), rt.ctx.currentTime, 0.04);
      }
      for (const key in rt.loops) {
        const v = rt.loops[key];
        if (!v || !v.gain || !v.gain.gain || v.trackId != null || v.critical) continue;
        const isWeaponLoop = key.startsWith('beam_') || v.role === 'weaponLoop'
          || (v.busName === 'combat' && v.loop);
        if (isWeaponLoop) continue;
        if (!isPriorityDuckTarget({
          busName: v.busName, role: v.role, loop: true, category: v.category, critical: v.critical,
        })) continue;
        const base = v._baseGain != null ? v._baseGain : (v.callGain != null ? v.callGain : 0.5);
        this._setParam(v.gain.gain, Math.max(0.0001, base * wDuck), rt.ctx.currentTime, 0.04);
      }
    }
  },

  _updateSectorCues(now) {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx || this._isMuted()) return;

    const currentSectorId = this.state.world && this.state.world.currentSectorId;
    const sector = this.state.world && this.state.world.sectors && this.state.world.sectors[currentSectorId];
    const targetClass = getPaletteClassName(sector);
    
    const docked = !!(rt._docked || (this.state.ui && this.state.ui.docked));

    // Sound-only place accents opt out of generic captions; semantic anomaly evidence below
    // keeps its authored caption. The same policy applies to machinery/traffic in _updatePlaceContext.
    // Sector identity keeps its sparse bells/ticks/swells. The old always-on four-oscillator pad
    // duplicated the adaptive music graph and was the audible startup drone, so it has no runtime
    // route here.
    if (!docked && !rt._paused) {
      if (targetClass === 'core') {
        if (ctx.currentTime - (rt._lastBellTime || 0) >= 45) {
          rt._lastBellTime = ctx.currentTime;
          this.play('sfx_core_bell', { gain: 0.25, captionOwned: true });
        }
      } else if (targetClass === 'fringe') {
        const nextTickDelay = rt._nextRadioTickTime || 0;
        if (ctx.currentTime >= nextTickDelay) {
          rt._nextRadioTickTime = ctx.currentTime + 2.0 + Math.random() * 4.0;
          this.play('sfx_fringe_tick', { gain: 0.15, captionOwned: true });
        }
      }
      this._updateAnomalyEvidence();
    }
  },

  _updateStationMurmur(now) {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx || !rt._docked || rt._paused) return;
    if (this._motionReduced()) return;

    if (now - (rt._lastMurmurTime || 0) >= 8 + Math.random() * 10) {
      rt._lastMurmurTime = now;
      this._playPAMurmur();
    }
  },

  /**
   * Restrained place accents: sparse station machinery when docked and quiet Helios traffic blips
   * in calm undocked flight. Silence discipline keeps both accents rare and finite.
   */
  _updatePlaceContext(now) {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx || rt._paused || this._motionReduced()) return;
    if (rt.threat != null && rt.threat >= 0.35) return; // combat owns the mix

    if (rt._docked) {
      if (now - (rt._lastMachineryAt || 0) >= 6 + Math.random() * 8) {
        rt._lastMachineryAt = now;
        this.play('sfx_station_machinery', { gain: 0.12, captionOwned: true });
      }
      return;
    }

    const sectorId = this.state.world && this.state.world.currentSectorId;
    const isHelios = sectorId && String(sectorId).includes('helios');
    if (!isHelios) return;
    if (rt.musicState === 'combat' || rt.musicState === 'tense') return;

    if (now - (rt._lastTrafficBlipAt || 0) >= 14 + Math.random() * 18) {
      rt._lastTrafficBlipAt = now;
      this.play('sfx_traffic_blip', { gain: 0.08, rate: 0.9 + Math.random() * 0.25, captionOwned: true });
    }
  },

  _playPAMurmur() {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx) return;

    const syllables = 4 + Math.floor(Math.random() * 5);
    let time = ctx.currentTime;
    // Helios PA sits slightly brighter (still unintelligible).
    const sectorId = this.state.world && this.state.world.currentSectorId;
    const isHelios = sectorId && String(sectorId).includes('helios');
    const base = isHelios ? 390 : 350;
    const peak = isHelios ? 0.012 : 0.015;

    for (let i = 0; i < syllables; i++) {
      const freq = base + Math.random() * 250;
      const dur = 0.08 + Math.random() * 0.12;
      
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = isHelios ? 700 : 600;
      filter.Q.value = 2.0;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(peak, time + 0.01);
      g.gain.setValueAtTime(peak, time + dur - 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      o.connect(filter);
      filter.connect(g);
      g.connect(rt.ambientBus);

      try {
        o.start(time);
        o.stop(time + dur + 0.02);
      } catch (_) {}

      o.onended = () => {
        try {
          o.disconnect();
          filter.disconnect();
          g.disconnect();
        } catch (_) {}
      };

      time += dur + 0.03;
    }
  },
};
