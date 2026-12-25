// Hasp keeps one skiff in a wash pocket off the Helios–Ceres chord.
// Sim only. The sheet is a rectangle, not an entity, and it is never cargo.

import { makeShipEntitySpec } from './shipSpec.js';
import { indexedWorldRecordEntity } from '../world/livingWorldViews.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import {
  LINES,
  SECOND_RINSE as C,
  blueSheetLocal,
  circleHitsPoly,
  localToWorld,
  localsToWorld,
  normalizeSecondRinse,
  pinCordLocal,
  secondRinsePocket,
  secondRinseResolve,
  sweptCircleHitsPoly,
  sweptCircleHitsSegment,
  whiteSheetLocal,
} from '../data/secondRinse.js';

const owners = new WeakMap();

function playerOf(state) {
  return state?.entities?.get(state.playerId) || null;
}

export const secondRinseEncounter = Object.freeze({
  fire(d, live, state) {
    const owner = owners.get(state);
    if (owner) owner.place();
    if (typeof d.resolve === 'function') d.resolve(live, 'strung', { speak: false });
  },
  tick() {},
});

export const secondRinse = {
  name: 'secondRinse',
  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._unsubs = [];
    this._memory = normalizeSecondRinse(this.state.secondRinse);
    this.state.secondRinse = this._memory;
    this._wasOnBlue = false;
    this._wasOnWhite = false;
    this._inPocket = false;
    this._said = { tuesday: false, boat: false, hover: false, white: false, stay: false };
    this._clapAt = null;
    this._cutAt = null;
    this._prev = null;
    this._lastVoice = -Infinity;
    owners.set(this.state, this);
    const on = (event, fn) => this._unsubs.push(this.bus.on(event, fn));
    on('sector:exit', () => this._shelf());
    on('sector:enter', () => this._resetContact());
    on('world:playerRelocated', () => this._resetContact());
    on('save:restoring', () => this._shelf());
    on('save:loaded', () => this._resetContact());
    on('entity:killed', (p) => this._onLost(p));
    on('entity:destroyed', (p) => this._onLost(p));
    on('game:newGame', () => this.newGame());
  },
  update(_dt, state) {
    if (state.mode !== 'flight' || state.ui?.docked || state.timeScale === 0) { this._resetContact(); return; }
    if (!this._home()) { this._shelf(); return; }
    const skiff = this.place();
    if (!skiff) return;
    this._tickContact(skiff);
    if (!Object.hasOwn(skiff, 'secondRinseMotionFrame')) {
      Object.defineProperty(skiff, 'secondRinseMotionFrame', { writable: true, configurable: true });
    }
    skiff.secondRinseMotionFrame = encodeSecondRinseMotionFrame(skiff, secondRinsePresentation(state, skiff));
  },
  place() {
    const state = this.state;
    if (!this._home() || isRacingCorridorSession(state)) return null;
    const existing = indexedWorldRecordEntity(state, C.worldRecordId);
    if (existing) return existing;
    const pocket = secondRinsePocket();
    if (!pocket || !this.helpers?.spawnEntity) return null;
    const spec = makeShipEntitySpec(C.shipId, {
      team: 2,
      factionId: C.factionId,
      pos: { x: pocket.x, z: pocket.z },
      rot: pocket.rot,
      ai: { passive: true, allowPassiveManeuver: false, archetype: 'fleeing_trader' },
    });
    spec.radius = C.hullRadius;
    spec.vel = { x: 0, z: 0 };
    spec.angVel = 0;
    spec.flags = { ...(spec.flags || {}), persistent: true, invuln: true };
    // The wash is moored, not a disguised Kestrel collision skin that can sail away.
    spec.physicsBody = { dynamic: false, shape: 'ball', radius: C.hullRadius, useMeasuredSkin: false, material: 'ship' };
    spec.data = {
      ...spec.data,
      weapons: [],
      name: C.name,
      callsign: C.callsign,
      role: 'laundry',
      worldRecordId: C.worldRecordId,
      persistenceOwner: C.persistenceOwner,
      secondRinseId: 'hasp',
      visualRadius: 110,
      scannerSignalKind: 'anomaly',
      scanLabel: 'Second Rinse · loose blue sheet · short mast cord',
      homeSectorId: C.sectorId,
      sectorId: C.sectorId,
      transientSector: true,
      intent: { moveZ: 0, moveX: 0, turn: 0, brake: true },
    };
    const actor = this.helpers.spawnEntity(spec);
    if (actor) this._memory.introduced = true;
    return actor || null;
  },
  _onLost(payload) {
    const id = payload?.entityId ?? payload?.id ?? payload?.targetId;
    const e = id != null ? this.state.entities.get(id) : payload?.entity;
    const lost = payload?.entity ?? e;
    if (lost && Object.hasOwn(lost, 'secondRinseMotionFrame')) lost.secondRinseMotionFrame = null;
    if (e?.data?.worldRecordId !== C.worldRecordId) return;
    if (this.helpers?.removeEntity && e.alive !== false) this.helpers.removeEntity(e.id);
  },
  _shelf() {
    const e = indexedWorldRecordEntity(this.state, C.worldRecordId);
    if (e && Object.hasOwn(e, 'secondRinseMotionFrame')) e.secondRinseMotionFrame = null;
    if (e && this.helpers?.removeEntity) this.helpers.removeEntity(e.id);
    this._resetContact();
  },
  _home() {
    const kind = this.state?.run?.kind;
    return (!kind || kind === 'adventure' || kind === 'campaign') && this.state?.world?.currentSectorId === C.sectorId;
  },
  _resetContact() {
    this._prev = null;
    this._wasOnBlue = false;
    this._wasOnWhite = false;
    this._inPocket = false;
  },
  _speak(key) {
    const text = LINES[key];
    if (!text) return;
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      voice.say({ id: `second-rinse:${key}`, channel: 'comms', priority: 28, text, kind: 'encounter', factionId: C.factionId, ttl: 7 });
    } else {
      this.bus?.emit?.('toast', { text, kind: 'info', ttl: 7 });
    }
    this._lastVoice = this.state.simTime || 0;
  },
  _cue(id) {
    const e = indexedWorldRecordEntity(this.state, C.worldRecordId);
    this.bus?.emit?.('audio:cue', { id, position: e ? { x: e.pos.x, z: e.pos.z } : undefined });
  },
  _tickContact(skiff) {
    const player = playerOf(this.state);
    if (!player?.pos || player.alive === false) { this._resetContact(); return; }
    const origin = skiff.pos;
    const rot = skiff.rot || 0;
    const radius = player.radius || 8;
    const flag = this._memory.flag;
    const simTime = this.state.simTime || 0;
    // Sector entry, Continue, player replacement and time discontinuities are placements, not flight.
    const prior = this._prev;
    const continuous = prior?.player === player && prior?.skiff === skiff
      // Tolerance covers the cadenced 0.1 s beat ([6] in SYSTEM_CADENCE_TICKS) with float
      // headroom — a gap that size is still flight, not a placement discontinuity.
      && simTime >= prior.time && simTime - prior.time <= 0.25;
    const prev = continuous ? prior.pos : player.pos;
    // Every sheet and the cord lie inside the hail radius for every heading and whip phase.
    // Even when both endpoints are outside, a fast pass through the pocket still tests contact.
    const reach = C.hailRadius + Math.abs(radius);
    const testContact = flag === 'open'
      && Math.min(prev.x, player.pos.x) <= origin.x + reach
      && Math.max(prev.x, player.pos.x) >= origin.x - reach
      && Math.min(prev.z, player.pos.z) <= origin.z + reach
      && Math.max(prev.z, player.pos.z) >= origin.z - reach;
    let onBlue = false;
    let sweptBlue = false;
    let onWhite = false;
    let cordCut = false;
    if (testContact) {
      const blue = localsToWorld(origin, rot, blueSheetLocal(simTime, flag));
      onBlue = circleHitsPoly(player.pos.x, player.pos.z, radius, blue);
      sweptBlue = continuous && sweptCircleHitsPoly(prev, player.pos, radius, blue);
      for (let i = 0; i < 3; i++) {
        const sheet = localsToWorld(origin, rot, whiteSheetLocal(i));
        if (circleHitsPoly(player.pos.x, player.pos.z, radius, sheet)
          || (continuous && sweptCircleHitsPoly(prev, player.pos, radius, sheet))) { onWhite = true; break; }
      }
      if (continuous) {
        const pin = pinCordLocal();
        const a = localToWorld(origin, rot, pin.a);
        const b = localToWorld(origin, rot, pin.b);
        cordCut = sweptCircleHitsSegment(prev, player.pos, radius, a, b);
      }
    }
    const hit = continuous ? secondRinseResolve(flag, {
      overlapsBlue: onBlue || sweptBlue,
      wasOnBlue: this._wasOnBlue,
      overlapsWhite: onWhite,
      wasOnWhite: this._wasOnWhite,
      cordCut,
    }) : null;
    const here = Math.hypot(player.pos.x - origin.x, player.pos.z - origin.z) < C.hailRadius;
    if (!hit && here && !this._inPocket) {
      if (flag === 'open' && !this._said.tuesday) { this._speak('tuesday'); this._said.tuesday = true; }
      else if (flag === 'crooked') this._speak('crookedAgain');
      else if (flag === 'cut') this._speak('cutAgain');
    }
    if (!hit && here && flag === 'open' && this._said.tuesday && !this._said.boat && simTime - this._lastVoice >= C.voiceInterval) {
      this._speak('boat');
      this._said.boat = true;
    } else if (!hit && here && flag === 'open' && this._said.boat && !this._said.hover && simTime - this._lastVoice >= C.voiceInterval) {
      this._speak('hover');
      this._said.hover = true;
    }
    if (hit === 'cut') {
      this._memory.flag = 'cut';
      this._cutAt = simTime;
      this._cue('sfx.secondRinse.pin');
      this._speak('cut');
    } else if (hit === 'crooked') {
      this._memory.flag = 'crooked';
      this._clapAt = simTime;
      this._speak('shut');
      this._cue('sfx.secondRinse.clap');
      this._cue('sfx.secondRinse.pin');
      this._cue('sfx.secondRinse.steam');
    } else if (hit === 'white' && !this._said.white) {
      this._said.white = true;
      this._speak('white');
    }
    if (!here && this._inPocket && (this._memory.flag === 'crooked' || this._memory.flag === 'cut') && !this._said.stay) {
      this._speak('stay');
      this._said.stay = true;
    }
    this._inPocket = here;
    this._wasOnBlue = onBlue;
    this._wasOnWhite = onWhite;
    this._prev = { player, skiff, time: simTime, pos: { x: player.pos.x, z: player.pos.z } };
    skiff.data.scanLabel = this._memory.flag === 'open' ? 'Second Rinse · catch the loose blue end · mind the mast cord'
      : this._memory.flag === 'crooked' ? 'Second Rinse · blue boat clipped upside down' : 'Second Rinse · empty blue pin · white wash still hung';
    this.state.secondRinse = this._memory;
  },
  serialize() {
    return normalizeSecondRinse(this._memory);
  },
  deserialize(raw) {
    this._memory = normalizeSecondRinse(raw);
    this.state.secondRinse = this._memory;
    this._resetContact();
    this._said = { tuesday: false, boat: false, hover: false, white: false, stay: false };
    this._lastVoice = -Infinity;
    this._clapAt = null;
    this._cutAt = null;
  },
  afterContinue() { this._resetContact(); },
  newGame() {
    this._shelf();
    this._memory = normalizeSecondRinse(null);
    this.state.secondRinse = this._memory;
    this._said = { tuesday: false, boat: false, hover: false, white: false, stay: false };
    this._clapAt = null;
    this._cutAt = null;
    this._lastVoice = -Infinity;
  },
  destroy() {
    for (const off of this._unsubs || []) off?.();
    this._unsubs = [];
    if (this.state) owners.delete(this.state);
  },
};

export function secondRinsePresentation(state, entity) {
  if (!owners.has(state)) return readSecondRinseMotionFrame(state, entity);
  if (!entity || entity.data?.secondRinseId !== 'hasp' || entity.alive === false) return null;
  const mem = state?.secondRinse;
  if (!mem || state.mode !== 'flight') return null;
  const owner = owners.get(state);
  return {
    flag: mem.flag === 'crooked' || mem.flag === 'cut' ? mem.flag : 'open',
    simTime: state.simTime || 0,
    tick: state.tick,
    clapAt: owner?._clapAt ?? null,
    cutAt: owner?._cutAt ?? null,
  };
}

function encodeSecondRinseMotionFrame(actor, frame) {
  if (!frame) return null;
  const raw = JSON.stringify({ v: 1, actorId: actor.id, ownerLife: actor.occupantGeneration,
    tick: frame.tick, flag: frame.flag, clapAt: frame.clapAt, cutAt: frame.cutAt });
  return raw.length <= 4096 ? raw : null;
}

function readSecondRinseMotionFrame(state, entity) {
  if (state?.mode !== 'flight' || !entity?.alive) return null;
  const raw = entity.secondRinseMotionFrame;
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const { v, actorId, ...frame } = JSON.parse(raw);
    const age = state.tick - frame.tick;
    if (v !== 1 || actorId !== entity.id || frame.ownerLife !== entity.occupantGeneration
      || !Number.isSafeInteger(frame.tick) || !(age >= 0 && age <= 8)
      || entity.data?.secondRinseId !== 'hasp' || !['open', 'crooked', 'cut'].includes(frame.flag)) return null;
    return { flag: frame.flag, tick: state.tick, simTime: state.simTime, clapAt: frame.clapAt, cutAt: frame.cutAt };
  } catch { return null; }
}
