import { clamp } from '../../core/math.js';
import { AUDIO_RECIPE_BY_ID } from '../recipeIndex.js';
import {
  discoveryMotifVoices, PLANET_EVENT_AUDIO, PLANET_PLUNGE_VOICE, TRADE_REFUSAL_WORD,
  resolveCeresWorkAudioCue, CLAIM_RAID_WARNING_GAIN, SERVICE_BERTH_CUES,
  SERVICE_BERTH_REGISTERS, serviceDecantCue, serviceMomentCaption, serviceCompletedCue,
  factionStandingCue, FACTION_STANDING_WINDOW_S, UNIQUE_LOOT_CUES,
  BUILD_IDENTITY_REVEAL_CUE, wantedHeatCaption, FUEL_THIN_GAIN,
} from '../worldVoicePolicy.js';
import { stationIdentNotes } from '../outputMix.js';
import { wantedMotifRate } from '../themeMatrix.js';
import { pickupHoldIsFull, successfulPickupAmount } from '../../core/pickupAcceptance.js';
import { hash32 } from '../../core/rng.js';
import { isRunSealed } from '../../core/runSeal.js';
import { MINE_CAP_REFUSAL_RECIPE } from '../../data/audioCueRecipes.js';
import { slotUnitsFit, unitsPerSlotForDef } from '../../data/cargoSlots.js';
import { COMMODITY_BY_ID } from '../../data/commodities.js';
import { supplyRackName } from '../../data/supplyRacks.js';
import { ceresActivityActorWorldRecordId } from '../../data/trafficPresentationReads.js';
import { engineIdleCue } from '../../presentation/throttleAnswer.js';
import { blowStrength } from '../../render/vfx/crushRead.js';
import { leftoverMechanicLines } from '../../story/mechanicVoice.js';
import { heatLevelFor } from '../../systems/heat.js';
import { indexedWorldRecordEntity } from '../../world/livingWorldViews.js';

// Pocket beat wake (WF-13): a staged causal-chain beat is heard from its actor out to this
// radius — inside the tabletop distance model's own far cull, so position carries the rest.
// One wake per POCKET_BEAT_MIN_GAP_S keeps two same-tick starts (the chain cap allows two live
// links) from stacking, and the rate varies inside authored bounds so a repeated watch never
// loops the same chirp. The stream is derived from stable identities, never the shared state
// rng — a cosmetic voice must not move the replay hash (stationBroadcast's law).
const POCKET_BEAT_HEARING_WU = 900;

// LOOK-6: the presses are heard across the room, not across the sector.
export const FOUNDRY_PRESS_HEARING_WU = 600;

const FOUNDRY_PRESS_CUES = Object.freeze({
  // sfx_salvage_plate is the clamps' hydraulic release hiss under a panel clunk.
  warning: Object.freeze({ recipeId: 'sfx_salvage_plate', rate: 0.7, gain: 0.55, caption: 'Press about to drop.' }),
  // sfx_kill_sine is the 60 Hz sine thump (5 ms attack, ~0.12 s audible tail); the heavy station
  // impact sample (sampleLibrary ladder_station_heavy) rides it as the clang at its asset gain.
  surge: Object.freeze({ recipeId: 'sfx_kill_sine', gain: 1, ladderId: 'ladder_station_heavy' }),
});

// fh2-feel-environment-environment-verb-sounds: the machine that took the hull names its voice.
// Keyed by the crushing toy's id on the combat:crushed receipt (survivalArena._crushBody) — the
// same id vocabulary swarmJuice's machine-kill words read. Check order matters: the start-press
// ram's id carries both words.
function machineCrushRecipe(toyId) {
  const id = String(toyId || '').toLowerCase();
  if (!id) return null;
  if (id.includes('billet')) return 'billet_land';
  if (id.includes('press')) return 'press_slam';
  if (id.includes('furnace') || id.includes('throat')) return 'furnace_swallow';
  if (id.includes('crush')) return 'crusher_bite';
  return null;
}

function machineEventPosition(p) {
  if (!p) return null;
  const at = p.position && Number.isFinite(p.position.x) && Number.isFinite(p.position.z) ? p.position
    : p.origin && Number.isFinite(p.origin.x) && Number.isFinite(p.origin.z) ? p.origin
      : Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
  return at ? { x: at.x, z: at.z } : null;
}

export const POCKET_BEAT_MIN_GAP_S = 6;

const POCKET_BEAT_GAIN = 0.45;

const POCKET_BEAT_RATE_LO = 0.92;

const POCKET_BEAT_RATE_HI = 1.08;

// Cargo scoop combo ladder — consecutive pickups climb a pentatonic-ish rise so a chain of scoops
// plays an ascending melody rather than the same note eight times.
const SCOOP_CHIME_RATES = Object.freeze([1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0]);

export const worldHandlers = {
  _onDiscoveryUnlocked(p) {
    if (!p || !p.sectorId || !p.poiId) return;
    this._duckMusic(1.1, { source: 'alarm' });
    const rt = this.rt;
    const now = rt && rt.ctx ? rt.ctx.currentTime : Math.max(0, Number(this.state && this.state.simTime) || 0);
    const grid = rt ? this._stuntGridTime(now) : now;
    const sixteenth = this._scoreStepS();
    const recipe = AUDIO_RECIPE_BY_ID.sfx_discovery_plate_note;
    const base = recipe && recipe.baseFreq > 0 ? recipe.baseFreq : 523;
    const voices = discoveryMotifVoices((note, oct) => this._noteFreq(note, oct), grid, sixteenth, base);
    for (const voice of voices) this.play(voice.recipeId, voice);
  },

  // The historic-wreck bearing fix is the discovery loop's payoff beat — the rumor bought, the
  // ring swept, the position fixed — and its HISTORIC WRECK LOCATED plate was silent while the
  // same plate's POI path answered with the motif. The wreck fix is that plate, so it speaks
  // with the same voice: reuse the plate motif rather than a second discovery fanfare. Same
  // never-repeat discipline as _onPoiDiscovered: the emitter gates on the record phase, this
  // Set keeps a re-emitted row from re-ringing.
  _onUniqueWreckBearingFixed(p) {
    const rt = this.rt;
    if (!rt || !p || !p.wreckId) return;
    const heard = rt._wreckBearingHeard || (rt._wreckBearingHeard = new Set());
    if (heard.has(p.wreckId)) return;
    heard.add(p.wreckId);
    this._onDiscoveryUnlocked({ sectorId: p.sectorId, poiId: `uniqueWreck:${p.wreckId}` });
  },

  // INST-18: a point of interest resolving on the scope is the authored wonder beat — the
  // fifth-sweep recipe was bound and never once played. Emitters already gate once-per-POI on
  // the persisted discovery record; this Set is the listener's own never-repeat so a re-emitted
  // row cannot re-ring. One reveal per tick coalesces a survey sweep into a single find. A POI
  // whose record already shows an identification or investigation belongs to the bigger plate
  // motif (world.js sets those flags before it emits), so the reveal yields rather than stacks.
  _onPoiDiscovered(p) {
    const rt = this.rt;
    if (!rt || !p || p.poiId == null) return;
    const heard = rt._poiRevealHeard || (rt._poiRevealHeard = new Set());
    const key = `${p.sectorId || ''}:${p.poiId}`;
    if (heard.has(key)) return;
    heard.add(key);
    const state = this.state;
    const sectorId = p.sectorId || (state && state.world && state.world.currentSectorId);
    const disc = sectorId && state.world && state.world.discovery && state.world.discovery[sectorId];
    const rec = disc && disc.pois && disc.pois[p.poiId];
    if (rec && (rec.identified || rec.investigated)) return;
    const tick = (state && state.tick) | 0;
    if (rt._wonderTick === tick) return;
    rt._wonderTick = tick;
    this.play('sfx_discovery_reveal', { gain: 0.7 });
  },

  // Hull-burst overhaul slice A (combat.arcadeLoot): combat ore a full hold refuses pays credits
  // instead of floating. It has no accepted pickup:collected to chime on, so it rides the SAME
  // ladder: refused-ore payouts in a row climb the scoop chime exactly like accepted pickups do.
  _onOverflowConverted(p) {
    if (!p || !(p.credits > 0)) return;
    this._onPickupCollected({
      collectorId: this.state && this.state.playerId,
      acceptedAmount: p.credits,
      amount: p.credits,
      pos: p.pos,
    });
  },

  _holdCommodityDef(commodityId) {
    const registry = this.state?.content?.commodities;
    return (Array.isArray(registry) ? registry.find(c => c.id === commodityId)
      : registry?.[commodityId]) || COMMODITY_BY_ID.get(commodityId);
  },

  // "Hold full" means nothing more stacks: every slot claimed and every stack at its cap.
  // Opening the last slot is not full yet. A refused ore latches separately below.
  _holdIsPacked(cargo) {
    if (!pickupHoldIsFull(cargo)) return false;
    return !(cargo.slots || []).some(
      (s) => s.qty < unitsPerSlotForDef(this._holdCommodityDef(s.commodityId)));
  },

  // A hold can refuse an ore before every stack is packed. Remember which one until a cargo
  // change makes room for it; refusal receipts and cue aliases share one latch.
  _onPickupHoldChanged(refusal = null) {
    if (!this.rt) return;
    const cargo = this.state?.player?.cargo;
    // Slot law (CARGO-BUILD-1): a refusal latches as the commodity it was for and clears the
    // moment the bag can stack one unit of it again. Holds without slot data keep the volume latch.
    const slotted = !!(cargo && (Array.isArray(cargo.slots) || Number.isFinite(cargo.slotCount)));
    const valid = !slotted && cargo && Number.isFinite(cargo.capVolume) && cargo.capVolume > 0
      && Number.isFinite(cargo.usedVolume);
    const free = valid ? cargo.capVolume - cargo.usedVolume : Infinity;
    let unit = this.rt._pickupHoldRefusedUnit || 0;
    let refusedId = this.rt._pickupHoldRefusedCommodity || null;
    if (slotted) {
      if (unit > 0 && refusedId
          && slotUnitsFit(cargo.slots || [], cargo.slotCount, refusedId, unitsPerSlotForDef(this._holdCommodityDef(refusedId))) >= 1) {
        unit = 0;
        refusedId = null;
      } else if (!refusedId) unit = 0;
    } else if (free >= unit) unit = 0;
    if (refusal?.commodityId && (slotted || valid)) {
      const def = this._holdCommodityDef(refusal.commodityId);
      if (slotted) {
        if (unit === 0
            && slotUnitsFit(cargo.slots || [], cargo.slotCount, refusal.commodityId, unitsPerSlotForDef(def)) < 1) {
          unit = 1;
          refusedId = refusal.commodityId;
        }
      } else {
        const refusedUnit = def?.volPerU > 0 ? def.volPerU : 1;
        if (free < refusedUnit) unit = Math.max(unit, refusedUnit);
      }
    }
    this.rt._pickupHoldRefusedUnit = unit;
    this.rt._pickupHoldRefusedCommodity = refusedId;
    const full = this._holdIsPacked(cargo) || unit > 0;
    const crossed = full && !this.rt._pickupHoldFull;
    this.rt._pickupHoldFull = full;
    if (crossed && !this._mineOwnsEar()) this.play('sfx_mining_cargo_full', { gain: 0.3 });
  },

  // Cargo scoop magnet-latch: every collected pickup seats with a thunk-whir, and pickups caught
  // in a row climb a stepped chime ladder (bloop… bleep… ting). The ladder lives on rt so tab
  // switches cannot wedge a stale high note; it resets after a short quiet, not on a wall clock.
  _onPickupCollected(p) {
    if (successfulPickupAmount(p) <= 0) return;
    const isPlayer = !p || p.collectorId == null
      || (this.state && p.collectorId === this.state.playerId);
    this._playScoop(p && p.pos, isPlayer, false);
  },

  _onRewardLanded(p) {
    if (!this.rt || p?.playerId !== this.state?.playerId) return;
    // A chain kill can seat a whole fan at once. Give it one clean
    // rising chime. The cargo-bay latch belongs to physical freight.
    this._playScoop(null, true, true);
  },

  _playScoop(pos, isPlayer, reward) {
    const nowS = this.rt && this.rt.ctx
      ? this.rt.ctx.currentTime
      : Math.max(0, Number(this.state && this.state.simTime) || 0);
    if (reward) {
      if (nowS >= this.rt._rewardAt && nowS - this.rt._rewardAt < .085) return;
      this.rt._rewardAt = nowS;
    }
    const combo = this.rt && (this.rt._scoopCombo || (this.rt._scoopCombo = { count: 0, lastAt: -Infinity }));
    if (combo && nowS - combo.lastAt <= 2.4) combo.count += 1;
    else if (combo) combo.count = 0;
    if (combo) combo.lastAt = nowS;
    if (!reward) this.play('sfx_cargo_seat', { position: pos, gain: 0.8 });
    if (isPlayer && combo) {
      const step = Math.min(combo.count, SCOOP_CHIME_RATES.length - 1);
      this.play('sfx_pickup_chime', {
        position: pos,
        gain: reward ? 0.49 : 0.55,
        rate: SCOOP_CHIME_RATES[step],
      });
    }
  },

  // FB-142 — the planet verbs' voices (PLANET_EVENT_AUDIO). Off-transitions speak in the same
  // voice closing down (rate/gain dropped), the plunge ring climbs its stage ladder, and a
  // foreign ship's plunge answers positionally at its hull — never the player's local alarm.
  // Denial rides the capacity-refusal recipe; it never borrows a toast tone.
  _onPlanetVerb(name, p) {
    const row = PLANET_EVENT_AUDIO[name];
    if (!row) return;
    let gain = row.gain, rate = 1;
    const on = !p || p.on !== false;
    if ((name === 'planet:collector' || name === 'planet:recoveryBurn') && !on) {
      gain *= 0.55;
      rate = 0.78;
    }
    let position = null;
    if (name === 'planet:plungeStage') {
      const voice = PLANET_PLUNGE_VOICE[p && p.stage] || null;
      if (voice) { gain = voice.gain; rate = voice.rate; }
      if (p && p.isPlayer === false && this.state && this.state.entities
        && typeof this.state.entities.get === 'function') {
        const ent = this.state.entities.get(p.id);
        const pos = ent && ent.pos;
        if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
          position = { x: pos.x, z: pos.z };
          gain *= 0.5;
        }
      }
    }
    this.play(row.recipeId, { position, gain, rate });
  },

  // ECON-03 — `economy:tradeFailed` (economy.js handleTrade) is the one refusal event the counter
  // speaks. A stable id per reason means rapid re-presses REPLACE the line on the voice floor
  // instead of stacking refusals.
  _onTradeFailed(p) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const reason = typeof p.reason === 'string' && p.reason ? p.reason : 'invalid';
    const rack = reason === 'cargo_full' && supplyRackName(p.commodityId);
    const word = rack ? rack.toLowerCase() + ' full' : TRADE_REFUSAL_WORD[reason] || 'cannot complete';
    this.bus.emit('voice:say', {
      channel: 'comms',
      id: `economy:tradeFailed:${reason}`,
      text: `Refused — ${word}.`,
      ttl: 3,
    });
  },

  // CX-181 §6 — the gatehouse door reveal's three receipts, one authored voice per phase:
  // `lamp` the two-note klaxon, `grind` the heavy 0.9 s slide, `open` the leaves' seat-thud.
  // `position` carries distance attenuation, hearing cull, occlusion and the shared camera-frame pan.
  _onFoundryGate(p) {
    if (!p) return;
    const recipeId = p.phase === 'lamp' ? 'sfx_foundry_gate_klaxon'
      : p.phase === 'grind' ? 'sfx_foundry_gate_grind'
        : p.phase === 'open' ? 'sfx_foundry_gate_seat'
          : null;
    if (!recipeId) return;
    const position = Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : null;
    this.play(recipeId, {
      position, warning: true, gain: p.phase === 'grind' ? 0.85 : 0.95,
    });
  },

  // LOOK-6 — the start press (and the round crusher) speaks on its own phase edges. Warning: the
  // hydraulic release hiss, pitched down into a heavy machine. Surge: the heavy station impact
  // sample at its asset gain riding a 60 Hz sine thump, as one voice. Calm is silent. Positional
  // at the press, heard within FOUNDRY_PRESS_HEARING_WU, and one voice per press at a time: a new
  // edge cuts the press's previous voice instead of stacking on it.
  _onFoundryPress(p) {
    if (!p || p.id == null || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
    const cue = FOUNDRY_PRESS_CUES[p.phase];
    if (!cue) return null;
    const position = { x: p.x, z: p.z };
    const player = this._playerPos();
    if (Math.hypot(position.x - player.x, position.z - player.z) > FOUNDRY_PRESS_HEARING_WU) return null;
    const rt = this.rt;
    if (!rt) return null;
    const voices = rt._foundryPressVoices || (rt._foundryPressVoices = new Map());
    const key = String(p.id);
    const previous = voices.get(key);
    if (previous) {
      voices.delete(key);
      const idx = Array.isArray(rt.voices) ? rt.voices.indexOf(previous) : -1;
      if (idx >= 0) this._dropVoiceAt(idx);
    }
    // The borrowed recipes would caption themselves as a salvage plate and a kill; the press
    // owns its words instead (only the warning, the beat a player can act on).
    const voice = this.play(cue.recipeId, {
      position, warning: true, gain: cue.gain, captionOwned: true,
      ...(cue.rate != null ? { rate: cue.rate } : {}),
      ...(cue.ladderId ? { ladderId: cue.ladderId } : {}),
    });
    if (voice) {
      voices.set(key, voice);
      if (cue.caption && !p.shop && this.state?.settings?.accessibility?.captions !== false) {
        this._emitPresentationCaption(cue.caption, { channel: 'cue', position });
      }
    }
    return voice;
  },

  // fh2-feel-environment-environment-verb-sounds: the crushing machine speaks on the kill
  // receipt, at the victim. combat:crushed (survivalArena._crushBody) carries the toy id and
  // nothing else positional, so the voice sits on the victim's own point. A receipt from a toy
  // that is no killing machine (a plate the player slammed) keeps the generic room-kill voice.
  _onMachineCrushed(p) {
    if (!p || p.bounceSpeed > 0) return null;
    const recipeId = machineCrushRecipe(p.toyId);
    if (!recipeId) return null;
    const entity = p.entityId != null && this.state && this.state.entities
      && typeof this.state.entities.get === 'function' ? this.state.entities.get(p.entityId) : null;
    const position = entity && entity.pos && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z)
      ? { x: entity.pos.x, z: entity.pos.z }
      : machineEventPosition(p);
    return this.play(recipeId, { position, gain: 0.9 });
  },

  /** A bank rings the plate it hit: louder and deeper with the blow. */
  _onWallBank(p) {
    if (!p?.pos) return null;
    const s = blowStrength(p.mass, p.speed);
    return this.play('wall_bank_ring', { position: p.pos, gain: 0.45 + 0.5 * s, rate: 1.22 - 0.42 * s });
  },

  // The crane siren warns for the 2 s the amber drop-zone light burns — the sound is the cue to
  // time a throw (or leave the zone). Warning-class so it cuts the mix like the gate klaxon.
  _onCraneWarning(p) {
    return this.play('crane_siren', { position: machineEventPosition(p), gain: 0.8, warning: true });
  },

  // The billet lands: a deep thud with the floor ringing, at the drop point.
  _onCraneDrop(p) {
    return this.play('billet_land', { position: machineEventPosition(p), gain: 0.95 });
  },

  // The trolley pushes out of the hoist house with the next load: its whistle runs toward the drop.
  _onCraneLoad(p) {
    const drop = p && Number.isFinite(p.dropX) && Number.isFinite(p.dropZ) ? { x: p.dropX, z: p.dropZ } : p;
    return this.play('crane_trolley', { position: machineEventPosition(drop), gain: 0.7 });
  },

  // A billet past the crane's deck limit melts where it lies: the furnace's roar, quieter.
  _onBilletReclaimed(p) {
    return this.play('furnace_swallow', { position: machineEventPosition(p), gain: 0.5 });
  },

  // One electric crack per Arc Coil discharge. Charged (on the pilot's line) is the full strike;
  // dormant is the same crack pitched down and quieter, as the borrowed shield voices were.
  _onCoilStrike(p) {
    if (!p) return null;
    const charged = p.charged === true;
    return this.play('coil_strike', {
      position: machineEventPosition(p),
      gain: charged ? 0.55 : 0.4,
      rate: charged ? 1 : 0.85,
    });
  },

  // The rock calving's two audible beats, keyed off the chain's own receipts. One family: groan
  // (the seam flexing before the split) and calve (the split). The chain announces phase 0 through
  // the event_start receipt and later phases through phase transitions, so both kinds map here.
  // Everything else the chain emits stays on the lamp/text channels.
  _onCeresCausalChain(p) {
    if (!p || p.schema !== 'spaceface.ceresCausalChain.v1') return;
    if (p.kind !== 'event_start' && p.kind !== 'phase') return;
    if (p.eventId !== 'ev_rock_calving') return;
    const recipeId = p.phase === 'groan' ? 'sfx_ambient_rock_groan'
      : p.phase === 'calve' ? 'sfx_ambient_rock_calve'
        : null;
    if (!recipeId) return;
    const position = this._ceresCausalActorPosition(p.actorSlotIds);
    if (!position) return;
    this.play(recipeId, { position, gain: p.phase === 'calve' ? 1 : 0.8 });
  },

  _ceresCausalActorPosition(actorSlotIds) {
    const slotId = Array.isArray(actorSlotIds) ? actorSlotIds[0] : null;
    if (typeof slotId !== 'string' || !slotId) return null;
    const state = this.state;
    // Activity slots bind 1:1 — the freighter ledger and the cast's durable world-record
    // cover every actor traffic spawns, so the O(entityList) walk only remains for a
    // stamped entity outside both (activity-adopted strays). Same resolution order as
    // traffic's _ceresCausalActorBySlot.
    const freighters = state && state.traffic && state.traffic.freighters;
    if (Array.isArray(freighters)) {
      for (let i = 0; i < freighters.length; i++) {
        const rec = freighters[i];
        if (!rec || rec.activityActorSlotId !== slotId) continue;
        const candidate = state.entities && state.entities.get && state.entities.get(rec.id);
        if (candidate && candidate.alive !== false && candidate.data
          && candidate.data.activityActorSlotId === slotId && candidate.pos) {
          return { x: candidate.pos.x, z: candidate.pos.z };
        }
      }
    }
    const worldRecordId = ceresActivityActorWorldRecordId(state, slotId);
    const bound = worldRecordId && indexedWorldRecordEntity(state, worldRecordId);
    if (bound && bound.alive !== false && bound.data
      && bound.data.activityActorSlotId === slotId && bound.pos) {
      return { x: bound.pos.x, z: bound.pos.z };
    }
    const entityList = state && state.entityList;
    if (Array.isArray(entityList)) {
      for (let i = 0; i < entityList.length; i++) {
        const candidate = entityList[i];
        if (candidate && candidate.alive !== false && candidate.data
          && candidate.data.activityActorSlotId === slotId && candidate.pos) {
          return { x: candidate.pos.x, z: candidate.pos.z };
        }
      }
    }
    return null;
  },

  _onCeresWorkAction(p) {
    const cue = resolveCeresWorkAudioCue(p, this.state);
    if (!cue) return;
    this.play(cue.recipeId, { position: cue.position, gain: cue.gain, rate: cue.rate });
  },

  /** Cue entry point: arbitration first, then one synthesized voice. */
  _onMineCue(key, payload, opts) {
    const rt = this.rt;
    if (!rt || !rt._mineArbiter) return null;
    if (!this._mineOwnsEar()) return null;
    // Arbitrate only once the graph can actually speak, or a refusal raised while audio is still
    // locked would burn its 5 s window and silence the first one the player could have heard.
    const ctx = rt.ctx;
    if (!ctx || ctx.state !== 'running' || !rt._mineCueGain) return null;
    const verdict = rt._mineArbiter.admit(key, this._wallClockMs());
    if (!verdict.ok) return verdict;
    const t = ctx.currentTime;
    this._synthMineCue(key, t, verdict.gain, { ...(opts || {}), payload: payload || {} });
    return verdict;
  },

  /**
   * One branch per law §5 "what you hear" phrase. Everything is procedural: no sample files, no
   * manifest entry, no licensing. Peaks are the cue table's, already ducked by the arbiter, and
   * they land on the ambient bus, so they sit in the same window as the shipped mining recipes.
   */
  _synthMineCue(key, t, gain, opts) {
    const p = (opts && opts.payload) || {};
    const rate = Number(opts && opts.rate) || 1;
    switch (key) {
      case 'oreTick': // soft mineral tick, pitch up with value
        this._mineTone(t, { type: 'sine', f0: 1180 * rate, dur: 0.10, peak: gain, attack: 0.004 });
        this._mineTone(t + 0.004, { type: 'sine', f0: 1772 * rate, dur: 0.07, peak: gain * 0.42, attack: 0.003 });
        this._mineNoise(t, { filter: 'bandpass', f0: 2700 * rate, Q: 4, dur: 0.045, peak: gain * 0.3 });
        break;
      case 'boreBite': // a bite is a heavier strike than the grind
        this._mineTone(t, { type: 'triangle', f0: 118, f1: 58, dur: 0.16, peak: gain, attack: 0.003 });
        this._mineNoise(t, { filter: 'bandpass', f0: 940, f1: 380, Q: 1.2, dur: 0.085, peak: gain * 0.7 });
        break;
      case 'rockBreak': // the cell gives way
        this._mineNoise(t, { filter: 'lowpass', f0: 900, f1: 220, Q: 0.8, dur: 0.34, peak: gain });
        this._mineTone(t, { type: 'sine', f0: 74, f1: 44, dur: 0.28, peak: gain * 0.8, attack: 0.004 });
        break;
      case 'gasBreach': // sharp hiss-boom, then fading hiss
        this._mineNoise(t, { filter: 'highpass', f0: 1250, Q: 0.7, dur: 0.19, peak: gain, attack: 0.004 });
        this._mineTone(t + 0.02, { type: 'sine', f0: 62, f1: 33, dur: 0.46, peak: gain * 0.95, attack: 0.006 });
        this._mineNoise(t + 0.14, { filter: 'bandpass', f0: 2300, f1: 900, Q: 1.4, dur: 1.7, peak: gain * 0.42, attack: 0.05 });
        break;
      case 'lockRefusal': // dull clank — damped, no ring
        this._mineTone(t, { type: 'square', f0: 188, f1: 168, dur: 0.24, peak: gain, attack: 0.004, filter: 'lowpass', filterHz: 520, filterQ: 0.9 });
        this._mineNoise(t, { filter: 'bandpass', f0: 620, Q: 2.2, dur: 0.07, peak: gain * 0.55 });
        break;
      case 'rigStall': { // strained stall whine — the bore refuses, not the law
        const dry = p && p.reason === 'capacitor';
        this._mineTone(t, {
          type: 'sawtooth', f0: dry ? 240 : 380, f1: dry ? 190 : 500,
          dur: 0.42, peak: gain, attack: 0.02,
          filter: 'bandpass', filterHz: dry ? 700 : 1100, filterQ: 3.4,
        });
        this._mineNoise(t + 0.05, { filter: 'bandpass', f0: dry ? 900 : 1600, Q: 2.6, dur: 0.12, peak: gain * 0.4 });
        break;
      }
      case 'hopperFull': // wooden thock
        this._mineTone(t, { type: 'triangle', f0: 226, f1: 196, dur: 0.17, peak: gain, attack: 0.002, filter: 'bandpass', filterHz: 400, filterQ: 3 });
        this._mineNoise(t, { filter: 'bandpass', f0: 1150, Q: 3, dur: 0.035, peak: gain * 0.45 });
        break;
      case 'heatCritical': // rising whine
        this._mineTone(t, { type: 'sawtooth', f0: 610, f1: 1460, dur: 0.95, peak: gain, attack: 0.16, filter: 'bandpass', filterHz: 1500, filterQ: 4.5 });
        break;
      case 'ventRelief': // relief hiss
        this._mineNoise(t, { filter: 'bandpass', f0: 3000, f1: 720, Q: 1.1, dur: 0.95, peak: gain, attack: 0.02 });
        break;
      case 'machinePlaced': // firm mechanical seat
        this._mineTone(t, { type: 'triangle', f0: 132, f1: 96, dur: 0.16, peak: gain, attack: 0.003 });
        this._mineNoise(t + 0.075, { filter: 'bandpass', f0: 1650, Q: 4.5, dur: 0.075, peak: gain * 0.6 });
        break;
      case 'chargeSet': // the puck clamps on — seat clunk, then the short rising arm chirp
        this._mineTone(t, { type: 'triangle', f0: 164, f1: 118, dur: 0.13, peak: gain, attack: 0.003 });
        this._mineNoise(t + 0.02, { filter: 'bandpass', f0: 1500, Q: 3.5, dur: 0.055, peak: gain * 0.5 });
        this._mineTone(t + 0.1, { type: 'sine', f0: 820, f1: 1140, dur: 0.11, peak: gain * 0.42, attack: 0.012 });
        break;
      case 'chargeBlast': // deeper than rockBreak, meaner than gasBreach — the cut arriving at once
        this._mineNoise(t, { filter: 'lowpass', f0: 1350, f1: 170, Q: 0.6, dur: 0.5, peak: gain, attack: 0.004 });
        this._mineTone(t, { type: 'sine', f0: 56, f1: 29, dur: 0.62, peak: gain * 0.6, attack: 0.005 });
        this._mineNoise(t + 0.07, { filter: 'bandpass', f0: 430, f1: 150, Q: 0.9, dur: 0.65, peak: gain * 0.35, attack: 0.02 });
        break;
      case 'chargeTick': // fuse clock — a dry click, quiet enough to layer under the strobe lamp
        this._mineNoise(t, { filter: 'bandpass', f0: 2400, Q: 6, dur: 0.03, peak: gain });
        break;
      case 'rockCreak': // the roof beam groaning under a widening span — once, low
        this._mineTone(t, { type: 'sawtooth', f0: 96, f1: 62, dur: 0.9, peak: gain, attack: 0.12, filter: 'lowpass', filterHz: 320, filterQ: 1.1 });
        this._mineNoise(t + 0.15, { filter: 'bandpass', f0: 380, f1: 190, Q: 1.6, dur: 0.7, peak: gain * 0.5, attack: 0.08 });
        break;
      case 'caveIn': // the drop: low slam, then rubble settling
        this._mineTone(t, { type: 'sine', f0: 68, f1: 38, dur: 0.5, peak: gain, attack: 0.004 });
        this._mineNoise(t + 0.03, { filter: 'lowpass', f0: 700, f1: 160, Q: 0.7, dur: 0.55, peak: gain * 0.8 });
        this._mineNoise(t + 0.3, { filter: 'bandpass', f0: 300, f1: 140, Q: 0.9, dur: 0.7, peak: gain * 0.4, attack: 0.06 });
        break;
      case 'machineStarved': // single soft chime, once per transition
        this._mineTone(t, { type: 'sine', f0: 662, dur: 0.72, peak: gain, attack: 0.022 });
        this._mineTone(t + 0.012, { type: 'sine', f0: 992, dur: 0.5, peak: gain * 0.36, attack: 0.02 });
        break;
      case 'courierLaunch': // soft launch thump
        this._mineTone(t, { type: 'sine', f0: 46, f1: 92, dur: 0.3, peak: gain, attack: 0.012 });
        this._mineNoise(t + 0.03, { filter: 'bandpass', f0: 320, f1: 1450, Q: 0.9, dur: 0.55, peak: gain * 0.45, attack: 0.06 });
        break;
      case 'assayPing': // quiet sonar blip
        this._mineTone(t, { type: 'sine', f0: 1324, dur: 0.28, peak: gain, attack: 0.005 });
        this._mineTone(t + 0.006, { type: 'sine', f0: 1986, dur: 0.16, peak: gain * 0.36, attack: 0.004 });
        break;
      case 'rockDepleted': // two dull descending thuds — this rock is done paying
        this._mineTone(t, { type: 'sine', f0: 152, f1: 128, dur: 0.2, peak: gain, attack: 0.005, filter: 'lowpass', filterHz: 400 });
        this._mineTone(t + 0.16, { type: 'sine', f0: 112, f1: 92, dur: 0.26, peak: gain * 0.7, attack: 0.005, filter: 'lowpass', filterHz: 340 });
        break;
      default:
        // Unknown key: stay silent rather than guess. The routing test enumerates every law row
        // against this switch, so a missing branch is a red check, never a mystery beep.
        return false;
    }
    if (p && p.critical) this._applyPriorityCue({ id: `mine.${key}`, importance: 0.9, playerRelevance: 1 });
    return true;
  },

  _onMiningStart(p) {
    const rt = this.rt;
    if (!p) return;
    rt._wantMining = { minerId: p.minerId, targetId: p.targetId };
    const ctx = rt.ctx;
    // Paused sessions keep the desire but never start the drone — _frame resurrects on resume.
    if (!ctx || ctx.state !== 'running' || rt._paused) return;
    if (rt.loops.mining) return;
    const entity = p.targetId != null && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(p.targetId) : null;
    const v = this._startLoopVoice('sfx_mining_beam', p.position, 0.6, { entity });
    if (v) { v.trackId = p.targetId; rt.loops.mining = v; this._markLoopPositionDirty(); }
  },

  _onMiningStop(p) {
    const rt = this.rt;
    rt._wantMining = null;
    if (rt.loops.mining) { this._endLoopVoice(rt.loops.mining); delete rt.loops.mining; }
    this._markLoopPositionDirty();
  },

  _onMiningTick(p) {
    // Keep hardness/contact inside the existing continuous cutter voice. Spawning a one-shot every
    // 80 ms masked seam rewards and inflated the voice floor; the semantic lane owns transitions.
    const rt = this.rt;
    const voice = rt.loops.mining;
    const filter = voice && voice.filter;
    const ctx = rt.ctx;
    if (!filter || !ctx) return;
    const targetHz = p && p.seamHit ? 1520 : 940;
    try { filter.frequency.setTargetAtTime(targetHz, ctx.currentTime, 0.045); } catch (_) {}
  },

  _onDocked(p) {
    // Docking sequence: metallic clunk impact + confirmation chime + place mood
    this.play('sfx_dock_clunk', { gain: 0.9 });
    // input.js emits audio:cue ui_dock on the same dispatch right after dock:docked, and that
    // cue maps to this same clunk recipe — stamp the tick so _onCue drops the echo instead of
    // stacking a second clunk on top of this one.
    this.rt._dockClunkTick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : -1;
    // Slight delay on the confirmation chime so it feels like clunk-then-lock — deferred through
    // the tracked helper so a boundary between clunk and chime cancels the chime.
    this._defer(() => this.play('sfx_ui_confirm', { gain: 0.6, rate: 0.7 }), 180);
    this.rt._docked = true;
    this.rt._dockStationId = p && p.stationId ? p.stationId : null;
    const identNow = this.rt.ctx ? this.rt.ctx.currentTime : 0;
    stationIdentNotes(this.rt._dockStationId).forEach((note, i) => this.play('sfx_stunt_link', {
      gain: 0.19, rate: this._noteFreq(note, 5) / 880, lockRate: true, startTime: identNow + 0.22 + i * 0.14,
    }));
    this._syncEnvironmentMix(true);
    this._markMusicDirty();
    // Start ambient station hum loop (faction-tinted when possible)
    this._startStationHum(p);
    const hullLines = leftoverMechanicLines(this.state);
    // A stock graze is a lie when this hull has nothing filed. Silence beats an invented scar —
    // and a verbatim rerun reads as a broken radio, so the mechanic speaks the first line he
    // hasn't said this session (the berth card still lists the full set).
    const said = this.rt._mechanicDockSaid instanceof Set
      ? this.rt._mechanicDockSaid : (this.rt._mechanicDockSaid = new Set());
    const mechanicLine = hullLines && hullLines.find((line) => line && !said.has(line));
    if (mechanicLine) {
      said.add(mechanicLine);
      this._onBarkVoice({ mechanic: true, kind: 'mechanic', text: mechanicLine, line: mechanicLine });
    }
  },

  _onUndocked() {
    this.rt._docked = false;
    this.rt._dockStationId = null;
    this._syncEnvironmentMix(false);
    this._markMusicDirty();
    // Soft release whoosh then stop station hum — undock is decompress, not another clunk.
    this.play('sfx_undock_release', { gain: 0.55 });
    const idle = engineIdleCue({ undockIdle: true, throttle: 0 });
    if (idle.play) this.play(idle.recipe, { gain: Math.pow(10, idle.db / 20) });
    this._stopStationHum();
  },

  // A claim raid warning borrows the wanted-alert recipe at a fixed low gain.
  // Below the heat-flip voice, and it never ducks music.
  _onClaimRaidWarning(payload) {
    if (!payload) return;
    this.play('sfx_wanted_alert', { gain: CLAIM_RAID_WARNING_GAIN });
  },

  // WF-13 pocket beat: the living world's staged beats were the one family of world moments
  // with no voice — the surveyor could lay a probe line beside you in total silence. A beat
  // STARTING within earshot gets one low work-bell wake positioned on its primary hull; phase
  // ticks and cycle bookkeeping stay silent. Reads as "the pocket's work just woke over there",
  // never as an alarm and never as chatter.
  _onPocketChainBeat(payload) {
    if (!payload || payload.kind !== 'event_start') return;
    const slotIds = payload.actorSlotIds;
    if (!Array.isArray(slotIds) || !slotIds.length) return;
    const state = this.state;
    if (!state || state.mode !== 'flight') return;
    const player = state.entities && state.playerId != null && state.entities.get
      ? state.entities.get(state.playerId)
      : null;
    if (!player || !player.pos) return;
    let actor = null;
    const entities = state.entityList;
    if (Array.isArray(entities)) {
      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e && e.alive !== false && e.pos && e.data
          && e.data.activityActorSlotId === slotIds[0]) { actor = e; break; }
      }
    }
    if (!actor) return;
    const dx = actor.pos.x - player.pos.x;
    const dz = actor.pos.z - player.pos.z;
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance) || distance > POCKET_BEAT_HEARING_WU) return;
    const rt = this.rt || (this.rt = {});
    const now = Number(state.simTime) || 0;
    // A restored save or new run can rewind sim time while the audio runtime survives. Treat
    // that boundary as a fresh watch; otherwise a later old-timeline stamp silences beats until
    // the new clock catches up to it.
    if (Number.isFinite(rt._pocketBeatAt) && now < rt._pocketBeatAt) rt._pocketBeatAt = -Infinity;
    if (now - (rt._pocketBeatAt != null ? rt._pocketBeatAt : -Infinity) < POCKET_BEAT_MIN_GAP_S) return;
    rt._pocketBeatAt = now;
    const roll = (hash32(String(payload.sectorId || ''), String(payload.eventId || ''),
      payload.cycle | 0) >>> 0) / 4294967296;
    const rate = POCKET_BEAT_RATE_LO + roll * (POCKET_BEAT_RATE_HI - POCKET_BEAT_RATE_LO);
    this.play('sfx_pocket_beat_wake', {
      gain: POCKET_BEAT_GAIN,
      rate,
      position: { x: actor.pos.x, z: actor.pos.z },
    });
  },

  _onServiceBerthCue(which) {
    const id = SERVICE_BERTH_CUES[which];
    if (!id) return;
    const register = SERVICE_BERTH_REGISTERS[which] || {};
    this.play(id, { gain: register.gain != null ? register.gain : 0.35, rate: register.rate || 1 });
  },

  // The self-serve decant: the pilot's own pump moves fuel cell by cell (docked, so like the
  // berth chime this is not gated on pause). An empty receipt is a receipt, not a pour.
  _onServiceDecanted(payload) {
    const cue = serviceDecantCue(payload);
    if (!cue) return;
    this.play(cue.id, { gain: cue.gain, rate: cue.rate });
    this._emitNamedCaption(serviceMomentCaption('service:decanted'));
  },

  // The yard hands the hull or tank back. Not gated on pause: docking IS a pause (screenManager
  // sends sim:pause for any docked state) and every berth job finishes at the dock.
  _onServiceCompleted(payload) {
    const cue = serviceCompletedCue(payload, this.state && this.state.fuel && this.state.fuel.max);
    if (!cue) return;
    this.play(cue.id, { gain: cue.gain });
  },

  // Rank change on the standing ladder. Same pause rule as the berth: a rank-up from a mission
  // turn-in lands while docked, which is a pause, so only the title/loading screens and a sealed
  // Crucible run (which never moves standing) are quiet. One cue per window, on the audio clock
  // (sim time freezes at the dock, so it cannot meter a dock visit).
  _onFactionRepChanged(payload) {
    const cue = factionStandingCue(payload);
    if (!cue) return;
    const state = this.state;
    const mode = state && state.mode;
    if (mode === 'menu' || mode === 'loading' || isRunSealed(state)) return;
    const rt = this.rt;
    if (!rt) return;
    const now = rt.ctx && Number.isFinite(rt.ctx.currentTime)
      ? rt.ctx.currentTime
      : Math.max(0, Number(state && state.simTime) || 0);
    const last = rt._standingCueAt;
    // A clock that went backwards (restore, new run on a fresh context) is a new window.
    if (Number.isFinite(last) && now >= last && now - last < FACTION_STANDING_WINDOW_S) return;
    rt._standingCueAt = now;
    this.play(cue.id, { gain: cue.gain });
  },

  _onUniqueLootCue(eventName) {
    const id = UNIQUE_LOOT_CUES[eventName];
    if (!id) return;
    this.play(id, { gain: 0.5 });
  },

  _onBuildIdentityRevealed(payload) {
    if (!payload || payload.entityId == null) return;
    const rt = this.rt || (this.rt = {});
    const heard = rt._buildIdentityHeard || (rt._buildIdentityHeard = new Set());
    const key = String(payload.entityId);
    if (heard.has(key)) return;
    heard.add(key);
    this.play(BUILD_IDENTITY_REVEAL_CUE, { gain: 0.45 });
  },

  _onMineCapReached(payload) {
    this.play(MINE_CAP_REFUSAL_RECIPE, { gain: 0.65, captionOwned: true });
    const cap = payload && Number.isFinite(payload.cap) ? payload.cap : 6;
    this._emitPresentationCaption(`Mine Cap Reached (${cap})`, {
      assertive: true,
      shape: 'arc',
      channel: 'refusal',
      cap,
    });
  },

  // WANTED heat family, keyed on the authoritative heat:changed packet (heat.js is the single
  // writer). Fully packet-driven: every emit carries previousValue, so each verdict derives from
  // the packet itself and no cross-run or post-load transient can stale it. Only edges speak:
  // the WANTED flip and band climbs play the rising alarm (pitched up per band); dropping clean
  // plays the clear sting; chips inside a band and decay-without-clear stay silent.
  _onHeatChanged(p) {
    if (!p) return;
    const level = Number.isFinite(p.level) ? p.level : 0;
    if (this.rt) {
      this.rt._scoreHeatLevel = p.wanted === false ? 0 : level;
      this.rt._musicDirty = true;
    }
    const cap = wantedHeatCaption(p);
    if (p.wantedCrossed && !p.wanted) {
      // importance 0.8 = critical voice: the relief sting survives a combat squelch window,
      // mirroring the escalation alarm's immunity.
      this._onCue({
        id: p.reason === 'lost them' ? 'escape_bell' : 'wanted_clear',
        gain: 0.7, importance: 0.8, captionOwned: !!cap,
      });
      if (cap) this._emitNamedCaption(cap.text, { assertive: cap.assertive });
      return;
    }
    // The producer now carries previousLevel on the packet (non-enumerable). Read it when present;
    // only legacy/synthetic packets without it fall back to re-deriving the band from the scalar.
    const prevLevel = Number.isFinite(p.previousLevel)
      ? p.previousLevel
      : (Number.isFinite(p.previousValue) ? heatLevelFor(p.previousValue) : null);
    const escalated = level > 0
      && ((p.wantedCrossed && p.wanted) || (prevLevel != null && level > prevLevel));
    if (!escalated) return;
    // Band scale mirrors HEAT_LEVEL_COUNT in src/systems/heat.js; bands 1..5. The per-band rate
    // step (0.12 ≈ 2 semitones) keeps the escalation ladder audible; gain steps add on top.
    const band = Math.max(1, Math.min(5, level));
    this._onCue({
      id: 'wanted_escalate',
      gain: clamp(0.55 + band * 0.06, 0.55, 0.9),
      rate: clamp(wantedMotifRate(band), 1, 1.6),
      // The flip owns the ear (duck, like fuel:empty). Climbs speak at 0.75 — and either way the
      // recipe's 'alert' id already grants squelch immunity (see _isPriorityVoice).
      importance: p.wantedCrossed ? 0.9 : 0.75,
      duck: !!p.wantedCrossed,
      captionOwned: !!cap,
    });
    if (cap) this._emitNamedCaption(cap.text, { assertive: cap.assertive });
  },

  _onFuelEmpty() {
    const rt = this.rt;
    if (!rt || rt._fuelEmptyStung) return;
    rt._fuelEmptyStung = true;
    rt._fuelThin = FUEL_THIN_GAIN;
    const voice = this.play('sfx_fuel_empty', { gain: 0.8, critical: true, warning: true, captionOwned: true });
    if (voice) this._emitPresentationCaption('Fuel empty.', { assertive: true, channel: 'fuel' });
  },
};
