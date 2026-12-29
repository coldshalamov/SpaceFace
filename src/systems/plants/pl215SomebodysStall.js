// PL-215 Somebody's stall — "Kepler | Somebody's stall. One stall at the Scar sells a single item a
// night, and the item is always somebody's lost thing | Buy it back for its owner; or wonder how it
// keeps getting lost | DRAFT 2026-11-11"
//
// SEAM NOTE (honest): the Scar is sector_kepler_scar / station_kepler_scar — Scar Bazaar
// (verified in src/data/frontierRegions/west.js, which already carries a Price Post stall POI).
// The night stall exists only in the row, so it is a story-prop post (swarmFloorPad label —
// floatingText.js pad shape) stocking ONE persistent crate per deterministic day (type 'payload',
// flags.persistent, physicsBody.mass, data.masslineTetherable — the verified crate contract).
// Take the crate on the Line to hear the price, then pulse to buy it
// back for its owner or release it to pass. Fly-bys are free.
//
// Invariants:
// - Deterministic: state.simTime / state.tick only. No Math.random(), no Date.now().
// - No Three.js, no DOM imports.
// - Session state on `this`; destroy()/sector:exit withdraw the owned crate and post.
// - A single saved night number prevents repeats on a sector hop or Continue.
// - Items come from a fixed lost-things table keyed by day hash.

import * as encounter from '../plantSupport.js';
import { hash32 } from '../../core/rng.js';
import { resolveActionLabel } from '../../data/inputBindingLabels.js';
import { plantRoomBodies, plantStationById } from '../plantEntityViews.js';

export const PL_215_STOCKED_EVENT = 'plants:pl215:stocked';
export const PL_215_BOUGHT_BACK_EVENT = 'plants:pl215:boughtBack';
export const PL_215_LOST_AGAIN_EVENT = 'plants:pl215:lostAgain';
export const PL_215_SHORT_EVENT = 'plants:pl215:short';

export const STALL_SENDER = 'SCAR STALL';
export const LOST_AGAIN_LINE = 'It keeps getting lost.';

export const LOST_THINGS = Object.freeze([
  Object.freeze({ thing: "a cutter's left glove", owner: 'the tally post' }),
  Object.freeze({ thing: 'a tuning fork', owner: 'the choir shed' }),
  Object.freeze({ thing: 'half a star chart', owner: 'a runner' }),
  Object.freeze({ thing: "somebody's lucky bolt", owner: 'the enforcers' }),
  Object.freeze({ thing: 'a scratched name plate', owner: 'the Flight Deck crew' }),
]);

export const STALL_TUNING = Object.freeze({
  sectorId: 'sector_kepler_scar',
  stationId: 'station_kepler_scar',
  stallOffsetWu: 300,
  dayS: 240,                   // one item a night
  buyRadiusWu: 60,
  basePriceCr: 80,
  priceSpreadCr: 220,
  crateMass: 12,
});

const { finite } = encounter;
const PAID = 'pl215BoughtBackNight';
const key = (s, action, empty) => resolveActionLabel(s, action, { empty });
const distance = (a, b) => Math.hypot(encounter.distance(a, b), (a?.y || 0) - (b?.y || 0));

/** Deterministic item for a night: always somebody's lost thing. */
export function itemForDay(dayIndex, things = LOST_THINGS) {
  const h = hash32('plantsPl215item', Math.floor(finite(dayIndex)));
  const pick = things[h % things.length];
  const price = STALL_TUNING.basePriceCr + (hash32('plantsPl215price', Math.floor(finite(dayIndex))) % STALL_TUNING.priceSpreadCr);
  return { ...pick, priceCr: price };
}

/** Deterministic stall mooring off the Bazaar. */
export function stallPosition(stationPos, sectorId = STALL_TUNING.sectorId) {
  const h = hash32('plantsPl215pos', String(sectorId));
  const bearing = (h % 3600) / 3600 * Math.PI * 2;
  return {
    x: finite(stationPos?.x) + Math.cos(bearing) * STALL_TUNING.stallOffsetWu,
    z: finite(stationPos?.z) + Math.sin(bearing) * STALL_TUNING.stallOffsetWu,
  };
}

export const pl215SomebodysStall = {
  modes: ['flight'],
  name: 'plantsPl215',

  ...encounter.localVisit(STALL_TUNING, (plant) => plant._withdraw()),

  init(ctx) {
    encounter.beginVisit(this, ctx);
    this._acc = 0;
    this._postId = null;
    this._crateId = null;
    this._stockedDay = -1;
    this._lastShortAt = -Infinity;
    this._scanner = ctx.registry?.get?.('scanner');
    encounter.bindLocalVisit(this);
    const on = encounter.listenIfPresent(this);
    on('tether:latched', e => this._quotePrice(e));
    on('scan:pulse', e => this._confirmPulse(e));
  },

  destroy() {
    encounter.unsubscribeSafely(this);
    this._withdraw();
    this.state = null;
    this.bus = null;
    this.helpers = {};
    this._scanner = null;
  },

  _withdraw() {
    this._dropCrate();
    const post = this.state?.entities?.get?.(this._postId);
    if (post?.data?.pl215Stall && post === this._post && post.occupantGeneration === this._postLife) {
      this.helpers?.removeEntity?.(post.id);
    }
    this._post = null;
    this._postId = null;
    this._stockedDay = -1;
    this._checked = false;
  },

  _now: encounter.timeOf,

  _station(s) {
    return plantStationById(s, STALL_TUNING.stationId);
  },

  _ensurePost(s, now) {
    const spawn = this.helpers?.spawnEntity;
    const station = this._station(s);
    if (typeof spawn !== 'function' || !station?.pos) return null;
    const pos = stallPosition(station.pos);
    if (this._postId != null) return pos;
    const ent = spawn({
      type: 'beacon',
      pos, vel: { x: 0, z: 0 },
      radius: 5,
      mass: 1e6,
      hull: 1,
      hullMax: 1,
      homeSectorId: STALL_TUNING.sectorId,
      data: {
        parentType: 'story_prop',
        scanLabel: "Somebody's stall — one item a night",
        storyPropKind: 'night_stall',
        pl215Stall: true,
        swarmFloorPad: { label: "SOMEBODY'S STALL" },
        tetherable: true,
        masslineTetherable: true,
        homeSectorId: STALL_TUNING.sectorId,
      },
    });
    if (ent && ent.id != null) {
      this._postId = ent.id;
      this._post = ent;
      this._postLife = ent.occupantGeneration;
    }
    return pos;
  },

  _stockCrate(s, now, day, pos) {
    const spawn = this.helpers?.spawnEntity;
    if (typeof spawn !== 'function' || pos == null) return;
    const item = itemForDay(day);
    const ent = spawn({
      type: 'payload',
      pos: { x: pos.x + 18, z: pos.z + 6 },
      vel: { x: 0, z: 0 },
      radius: 6,
      mass: STALL_TUNING.crateMass,
      hull: 30,
      hullMax: 30,
      physicsBody: { mass: STALL_TUNING.crateMass },
      flags: { persistent: true },
      homeSectorId: STALL_TUNING.sectorId,
      data: {
        masslineTetherable: true,
        scanLabel: `Lost · ${item.thing} · ${item.priceCr} cr · rope for terms`,
        pl215Item: { day, thing: item.thing, owner: item.owner, priceCr: item.priceCr },
        homeSectorId: STALL_TUNING.sectorId,
      },
    });
    if (ent && ent.id != null) {
      this._adopt(ent);
      this.bus?.emit(PL_215_STOCKED_EVENT, { crateId: ent.id, day, thing: item.thing, owner: item.owner, priceCr: item.priceCr, t: now });
    }
  },

  _adopt(ent) {
    this._body = ent;
    this._crateId = ent.id;
    this._life = ent.occupantGeneration;
    this._stockedDay = ent.data.pl215Item.day;
    this._announced = false;
  },

  _live() {
    const e = this._body;
    return e?.alive !== false && e?.data?.pl215Item && e.occupantGeneration === this._life
      && this.state.entities.get(this._crateId) === e ? e : null;
  },

  _dropCrate() {
    if (this._live()) this.helpers?.removeEntity?.(this._crateId);
    this._body = this._crateId = this._quote = null;
  },

  _say(id, text) {
    this.bus?.emit('comms:popup', {
      id: 'plants:pl215:' + id, sender: STALL_SENDER, category: 'traffic', text, ttl: 7, persist: false,
    });
  },

  _quotePrice(e) {
    if (!e || e.sourceId !== this.state.playerId) return;
    this._quote = null;
    if (e.targetId !== this._crateId || e.attachmentId == null) return;
    const live = this._live(), s = this.state;
    if (!live || live.occupantGeneration !== e.targetGeneration || s.world.currentSectorId !== STALL_TUNING.sectorId) return;
    const { thing, owner, priceCr, day } = live.data.pl215Item;
    this._quote = { joint: e.attachmentId, at: s.simTime, pulse: this._scanner?._pulseSeq || 0 };
    this._say('offer:' + day, `${thing} for ${owner} · ${priceCr} cr. Within 60 m, `
      + key(s, 'scanPulse', 'pulse') + ' buys it back. ' + key(s, 'tether', 'Release') + ' to pass.');
  },

  _confirmPulse(e) {
    const q = this._quote;
    if (!q || e?.source !== 'player-scanner' || e.seq !== this._scanner?._pulseSeq || !(e.seq > q.pulse)) return;
    const s = this.state, p = s.entities.get(s.playerId), now = this._now(s);
    if (!p?.alive || s.mode !== 'flight' || s.world?.currentSectorId !== STALL_TUNING.sectorId
      || s.ui?.docked || p.flags?.docked || s.nav?.autopilot?.active || s.player?.autopilot?.active
      || e.scannerId !== p.id || e.scannerGeneration !== p.occupantGeneration || e.simTime !== now
      || now < q.at || e.pos?.x !== p.pos.x || e.pos.z !== p.pos.z) return;
    const line = s.player?.tether, live = this._live();
    if (!live || !line?.active || line.targetId !== live.id || line.attachmentId !== q.joint) return;
    const { day, thing, owner, priceCr } = live.data.pl215Item;
    if (day !== Math.floor(now / STALL_TUNING.dayS) || encounter.kept(this, PAID) === day + 1) return;
    const lot = itemForDay(day);
    if (lot.priceCr !== priceCr || lot.owner !== owner || lot.thing !== thing) return;
    q.pulse = e.seq;
    if (now - q.at < .5) {
      this._say('read', `Nothing charged. Pulse again for ${priceCr} cr or cut the line to pass.`);
      return;
    }
    if (distance(p.pos, live.pos) > STALL_TUNING.buyRadiusWu) {
      this._say('range', 'Bring the crate within 60 m and pulse again.');
      return;
    }
    const credits = s.player.credits;
    if (!(credits >= priceCr)) return this._short(priceCr, credits, now);
    const request = {
      amount: priceCr, reason: 'pl215_somebodys_stall', requireFull: true, expectedCredits: credits,
      commit: () => {
        if (this._quote !== q || this._live() !== live || encounter.kept(this, PAID) === day + 1) return false;
        encounter.keep(this, PAID, day + 1);
        this._quote = null;
        return true;
      },
    };
    this.bus.emit('economy:chargeCredits', request);
    if (request.result !== true) return;
    this.bus.emit(PL_215_BOUGHT_BACK_EVENT, { crateId: live.id, thing, owner, priceCr, t: now });
    this._say('bought:' + day, `Sold. It goes back to ${owner}.`);
    this.bus.emit('audio:cue', { id: 'confirm', position: { ...live.pos }, gain: .5, rate: 1 });
    // The scanner may still be walking the roster. The next plant turn
    // retires the sold piece, including after a save on this exact tick.
  },

  _short(priceCr, credits, now) {
    if (now - this._lastShortAt < STALL_TUNING.dayS / 12) return;
    this._lastShortAt = now;
    this.bus?.emit(PL_215_SHORT_EVENT, { priceCr, credits, t: now });
    this.bus?.emit('audio:cue', { id: 'ui_deny', position: null, gain: .4, rate: 1 });
    this._say('short', `The buy-back costs ${priceCr} cr. Nothing charged.`);
  },

  _visit(s, dt) {
    const now = this._now(s);
    const t = STALL_TUNING;
    const pos = this._ensurePost(s, now);
    const player = s.entities?.get?.(s.playerId);
    if (!pos || player?.alive === false || !player?.pos) return;

    if (!this._checked) {
      this._checked = true;
      for (const e of plantRoomBodies(s)) {
        if (e?.alive && e.type === 'payload' && e.data?.pl215Item && e.data.homeSectorId === t.sectorId) {
          this._adopt(e);
          break;
        }
      }
    }
    const sold = encounter.kept(this, PAID);
    if (this._body && sold === this._stockedDay + 1) this._dropCrate();
    if (!encounter.visitSecond(this, dt)) return;

    const day = Math.floor(now / t.dayS);
    if (this._live() && this._stockedDay !== day) {
      this.bus?.emit(PL_215_LOST_AGAIN_EVENT, { crateId: this._crateId, day: this._stockedDay, t: now });
      this._say('lost:' + this._stockedDay, LOST_AGAIN_LINE);
      this._dropCrate();
    }
    if (sold === day + 1) return;
    if (this._stockedDay !== day) this._stockCrate(s, now, day, pos);

    const live = this._live();
    if (!live?.pos || this._announced || distance(player.pos, live.pos) > 170) return;
    this._announced = true;
    const { thing, priceCr } = live.data.pl215Item;
    this._say('stall:' + day, `Lost · ${thing} · ${priceCr} cr · ` + key(s, 'tether', 'Line') + ' on the crate for terms.');
  },
};
