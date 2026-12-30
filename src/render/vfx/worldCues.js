// Station and berth world cues (FX-23-WORLD): station night lights, beacon lamp life,
// customs weir lines, the docking cradle, berth splat/floodlights, the salvage lamp and
// engine wash in one factory, spread into the vfx object. Bodies are the former vfx.js
// implementations verbatim (delegates keep their updates-module targets); retained buffers
// and lights stay on the host (this._dockingCradle, this._berthSplat, ...), light/coverage
// reservations and wake membership ride the bodies, and the dispose methods run once from
// the shell's scene-replacement teardown.
import { updateDockingCradle as updateDockingCradlePass, updateStationNightLights, updateBeaconLampLife,
  updateCustomsWeirLines, initDockingCradle, initBerthSplat, initSalvageLamp, updateSalvageLamp } from './updates/worldUpdates.js';
import { updateEngineWash } from './updates/trailUpdates.js';
import { cueChanged, hideCue, publishCue, scaleTint } from './handlers/shared.js';
import { worldNowFor } from '../worldFrame.js';
import { indexedTypeScan } from '../../world/livingWorldViews.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { liveDockingReadout, releaseDockingCradle, resetDockingCradle } from '../dockingCradle.js';
import { BERTH_FLOOD_MAX_LIVE, StationBerthLightLayer, berthFloodEnvelope, berthFloodPreset,
  writeBerthSplatGeometry } from '../stationBerthLights.js';
import { sceneLightPool } from '../nocturne/bridge.js';
import { EVENT_LIGHT_GAIN } from '../vfxColorLightDirector.js';
import { EVENT_LIGHT_BUDGET } from '../dynamicLightPool.js';
import { HELIOS_STATION_ID } from '../../runtime/adventureArrival.js';

export function createWorldCueMethods() {
  return {
  // The released station owns these emissive window and navigation surfaces.
  _updateStationNightLights(...a) { return updateStationNightLights(this, ...a); },

  _stationNightLightsDispose() {
    this._stationNightLights?.dispose();
    this._stationNightLights = null;
  },

  // Beacon lamp life (inf-beacon-lamp): world beacons — a claim buoy holding a paid-for safe
  // zone, a permanent route buoy — carry a working lamp read. Bead slots ride the beacon view
  // roots. Beacons have no typed index lane, so the scan walks radarContacts (falling back to
  // the fat entityList) and the layer keeps the beacon predicate in both modes. Runs every
  // frame: the warn double-flash's pulses are shorter than any sane scan cadence.
  _updateBeaconLampLife(...a) { return updateBeaconLampLife(this, ...a); },

  _beaconLampLifeDispose() {
    this._beaconLampLife?.dispose();
    this._beaconLampLife = null;
  },

  // Two edges, not a disc: Helios is a corridor, Tethys is a cone, Dione is a funnel.
  // Brighter while you are inside.
  _updateCustomsWeirLines(...a) { return updateCustomsWeirLines(this, ...a); },

  _initDockingCradle(...a) { return initDockingCradle(this, ...a); },

  _releaseDockingCradle() {
    this._wakeVfx('dockingCradle');
    const dc = this._dockingCradle;
    if (!dc) return;
    releaseDockingCradle(dc.cradle);
    // A quiet-latched cradle would otherwise skip the whole beat — wake it for the fade.
    this._dockingCradleQuietHidden = false;
  },

  _resetDockingCradle() {
    const dc = this._dockingCradle;
    if (!dc) return;
    resetDockingCradle(dc.cradle);
    hideCue(dc);
    this._dockingCradleQuietHidden = false;
  },

  // Cheap dirty wake for quiet cradle latch — corridor phase/berth only.
  // False-wake falls through to one full update and re-latches when faded.
  _dockingCradleQuietMaybeAwake(readout) {
    if (!readout) return false;
    const phase = readout.phase || 'none';
    if (phase === 'none') return false;
    return !!(readout.berth);
  },

  _updateDockingCradle(...a) { return updateDockingCradlePass(this, ...a); },

  _initBerthSplat(...a) { return initBerthSplat(this, ...a); },

  _hideBerthSplat() {
    hideCue(this._berthSplat);
  },

  _syncStationBerthLights(now, gain) {
    if (!this.state) return false;
    const layer = this._berthLayer || (this._berthLayer = new StationBerthLightLayer());
    const t = Number.isFinite(now) ? now : 0;
    const dt = Math.min(0.1, Math.max(0, t - this._berthLastNow));
    this._berthLastNow = t;
    const pp = this._playerPos();
    layer.census(indexedTypeScan(this.state, 'stations'), t, pp);
    if (this.state.render) this.state.render.stationApron = layer.nearestApron(pp);
    const fixtures = layer.currentFixtures();
    const envelopes = this._berthEnvelopes || (this._berthEnvelopes = new Map());
    if (!this._scene) {
      this._hideBerthSplat();
      return false;
    }
    // No fixtures anywhere (new sector, station left): retire at once — a boundary,
    // not a selection exit, so no ramp-out frames are owed.
    if (!fixtures.length) {
      for (const key of envelopes.keys()) this._disposeFixture(key);
      envelopes.clear();
      this._hideBerthSplat();
      return false;
    }
    const accessibility = resolveVfxAccessibilityProfile(this.state.settings);
    gain ??= accessibility.flashOpacityScale;
    const scratchLocal = this._berthLocalScratch || (this._berthLocalScratch = { x: 0, z: 0 });
    const pl = this._toLocalXZ(pp.x, pp.z, scratchLocal);
    layer.guideApproach(liveDockingReadout(this.state), pp, pl, dt,
      worldNowFor(this.state), accessibility.id.includes('motion'));
    const selected = layer.nearestFixtures(pl.x, pl.z);
    let arrivalAge = Infinity;
    const arrival = this.state.render?.heliosArrival;
    if (arrival && arrival.enterEpoch === this.state.world?.enterSerial) {
      if (this.state.mode === 'flight') arrival.lightStartS ??= t;
      arrivalAge = t - (arrival.lightStartS ?? Infinity);
    }
    const isSelected = (key) => {
      for (let i = 0; i < selected.length; i++) if (selected[i].key === key) return true;
      return false;
    };

    // Fixtures leaving the live set ramp out over 0.25 s, then retire their slot.
    let held = 0;
    for (const [key, level] of envelopes) {
      const lamp = this._fixtureLights?.get(key);
      if (isSelected(key)) {
        if (lamp) held++;
        continue;
      }
      const next = berthFloodEnvelope(level, false, dt);
      if (next <= 0.001) {
        this._disposeFixture(key);
        envelopes.delete(key);
      } else {
        envelopes.set(key, next);
        if (lamp) {
          lamp.intensity *= next / level;
          held++;
        }
      }
    }

    const pools = this._berthLitScratch ??= [];
    pools.length = 0;
    // Reduce the whole bank under real pool pressure.
    const pool = sceneLightPool(this._scene);
    const berthCeiling = pool && (pool.activeEffects() >= EVENT_LIGHT_BUDGET
      || pool.registry.size >= pool.registry.capacity) ? 0.44 : 1;
    let live = 0;
    for (let i = 0; i < selected.length; i++) {
      const fixture = selected[i];
      const preset = berthFloodPreset(fixture.ownerClass);
      let lamp = this._fixtureLights?.get(fixture.key);
      const level = berthFloodEnvelope(lamp ? envelopes.get(fixture.key) || 0 : 0, true, dt,
        fixture.stationId === HELIOS_STATION_ID ? arrivalAge : Infinity, fixture.berth, berthCeiling);
      if (level === 0) {
        if (lamp) {
          this._disposeFixture(fixture.key);
          held--;
        }
        envelopes.delete(fixture.key);
        continue;
      }
      if (!lamp) {
        lamp = held < BERTH_FLOOD_MAX_LIVE ? this._fixture(fixture.key, preset.priority) : null;
        // Let departing lights finish fading. A refused light must not
        // accumulate hidden gain and then switch on at full brightness.
        if (!lamp) {
          envelopes.delete(fixture.key);
          continue;
        }
        held++;
      }
      envelopes.set(fixture.key, level);
      const base = fixture.berth % 2 === 1 ? 0.84 : 0.48;
      const strength = level * (base + (1 - base) * (fixture.approach?.[fixture.berth-1] || 0));
      const peak = preset.peak * strength * accessibility.eventLightPeakScale;
      const y = fixture.deckY != null ? fixture.y
        : Number.isFinite(fixture.y) ? Math.min(42, Math.max(6, fixture.y)) : 12;
      lamp.position.set(fixture.x, y, fixture.z);
      lamp.color.set(preset.color);
      lamp.distance = preset.distance;
      lamp.intensity = peak * EVENT_LIGHT_GAIN;
      live += 1;
      if (level > 0.02 && fixture.poolRadius !== 0 && strength * gain *
          (fixture.ownerClass === 'yard' || fixture.ownerClass === 'outlaw' ? .38 : 1) > .005) {
        fixture.level = strength;
        pools.push(fixture);
      }
    }

    const bs = this._berthSplat || (this._initBerthSplat(), this._berthSplat);
    if (bs) {
      // Fixture nodes are already in the render frame. Compare against the
      // reprojected anchor so a shifted station root leaves the strip intact.
      if (!pools.length) this._hideBerthSplat();
      else {
        const fields = bs.spareKey ??= [];
        fields.length = 0;
        // Distance ties can flip during a rebase. Keep selected fixtures in stable strip order.
        pools.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
        const anchor = bs.mesh.position;
        const x = pools[0].poolX ?? pools[0].x, z = pools[0].poolZ ?? pools[0].z;
        for (const f of pools) fields.push(f.key, f.ownerClass, f.poolRadius, f.deckY,
          Math.fround((f.poolX ?? f.x) - x), Math.fround((f.poolZ ?? f.z) - z));
        if (Math.abs(anchor.x - x) > 1e-7 || Math.abs(anchor.z - z) > 1e-7) bs.key = null;
        const dirty = cueChanged(this, bs, fields, x, z, true);
        if (dirty) {
          bs.spareKey = null; // cueChanged retained fields as the new key.
          writeBerthSplatGeometry(bs.scratch, pools.map(f => ({ ...f, level: 1,
            poolX: (f.poolX ?? f.x) - x, poolZ: (f.poolZ ?? f.z) - z })));
          bs.tint = bs.scratch.colors.slice(0, pools.length * 12);
          bs.mesh.geometry.setDrawRange(0, bs.scratch.indexCount);
        }
        const levels = bs.levels ??= [];
        let recolor = dirty;
        for (let i = 0; i < pools.length; i++) {
          const level = pools[i].level * gain;
          if (!dirty && levels[i] === level) continue;
          levels[i] = level;
          scaleTint(bs, i * 12, i * 12 + 12, level);
          recolor = true;
        }
        publishCue(bs, pools.length * 4, dirty, Math.min(.85, gain), recolor);
      }
    }
    return live > 0 || envelopes.size > 0;
  },

  _initSalvageLamp(...a) { return initSalvageLamp(this, ...a); },

  _updateSalvageLamp(...a) { return updateSalvageLamp(this, ...a); },

  _updateEngineWash(...a) { return updateEngineWash(this, ...a); },
  };
}
