import * as lifecycle from '../plantLifecycle.js';
import {
  WORLD_EVENT_SECTORS, worldEventLeadPos, worldEventOccurrence, worldEventPathHeading, worldEventsForSector,
} from '../../data/worldEvents.js';
import { makeWorldEventKit } from '../worldEvents/kit.js';

const LAMP = Object.freeze({ color: 0xF2E6C8, pattern: 'slow' });
const FACTION = 'faction_scn';

function spawnLead(kit, occ, hull, faction) {
  const row = occ.row;
  occ.mem.lead = kit.ship(hull, faction, kit.at(worldEventLeadPos(row, kit.now())), {
    scanLabel: row.name.toUpperCase(), lamp: LAMP,
  });
  return occ.mem.lead;
}

function followUp(kit, occ, spec) {
  const leader = occ.mem.lead;
  if (!leader) return null;
  const body = spec.payload
    ? kit.payload(spec.payload, { pos: leader.pos, mass: spec.mass ?? 40, radius: spec.radius ?? 9 })
    : kit.ship(spec.hull, FACTION, leader.pos, { scanLabel: occ.row.name.toUpperCase(), lamp: LAMP });
  if (body) (occ.mem.followers ||= []).push({ body, gap: spec.gap });
  return body;
}

// A convoy on the row's path: the lead flies the timetable line, followers string out behind it.
function pathConvoy(leadHull, faction, followers = []) {
  return {
    start(kit, occ) {
      spawnLead(kit, occ, leadHull, faction);
      for (const spec of followers) followUp(kit, occ, spec);
    },
    update(kit, occ) {
      if (occ.mem.lead) kit.track(occ.mem.lead, occ.row);
      for (const f of occ.mem.followers || []) if (f.body.alive && occ.mem.lead) kit.follow(f.body, occ.mem.lead, f.gap);
    },
  };
}

function giveWayNearLead(kit, occ, radius) {
  const lead = occ.mem.lead;
  if (!lead) return;
  for (const t of kit.traffic()) {
    if (!kit.givenWay.has(t.id) && kit.dist(t, lead.pos) < radius) kit.giveWay(t);
  }
}

// Ships that take station around an anchored row and hold it for the live window.
function anchorHolders(ships) {
  return {
    start(kit, occ) {
      const a = kit.at(occ.row.anchor);
      occ.mem.holders = [];
      for (const s of ships) {
        const body = kit.ship(s.hull, FACTION, { x: a.x + s.dx, z: a.z + s.dz }, {
          scanLabel: occ.row.name.toUpperCase(), lamp: LAMP,
        });
        if (body) occ.mem.holders.push({ body, x: a.x + s.dx, z: a.z + s.dz });
      }
    },
    update(kit, occ) {
      for (const h of occ.mem.holders || []) if (h.body.alive) kit.hold(h.body, h, 30);
    },
  };
}

// A body that lives at the anchor between occurrences (dead freighter, Mill watch, forge stacks).
function residentAt(kind, opts = {}) {
  return (kit, row) => {
    if (kit.residentsOf(row.id).length) return;
    const pos = kit.at(row.anchor);
    if (kind === 'ship') {
      kit.ship(opts.hull, FACTION, pos, { resident: row.id, scanLabel: row.name.toUpperCase(), lamp: LAMP });
    } else {
      kit.wreck({ resident: row.id, pos, mass: opts.mass ?? 200, radius: opts.radius ?? 24 });
    }
  };
}

const candleBarge = pathConvoy('ship_atlas', FACTION, [
  { payload: 'world_event_casket', mass: 40, radius: 9, gap: 90 },
  { hull: 'ship_hawser', gap: 190 },
]);
const customsComb = pathConvoy('ship_warden', FACTION, [
  { hull: 'ship_wasp', gap: 140 },
  { hull: 'ship_wasp', gap: 280 },
]);
const ingotTrain = pathConvoy('ship_atlas', FACTION, [
  { payload: 'world_event_sled', mass: 60, radius: 10, gap: 70 },
  { payload: 'world_event_sled', mass: 60, radius: 10, gap: 140 },
  { payload: 'world_event_sled', mass: 60, radius: 10, gap: 210 },
  { payload: 'world_event_sled', mass: 60, radius: 10, gap: 280 },
]);
const ioWake = pathConvoy('ship_colossus', FACTION, [
  { hull: 'ship_bastion', gap: 220 },
  { hull: 'ship_hornet', gap: 380 },
]);

// The timetable's rows, staged for real: every announced event puts bodies in the sector.
export const WORLD_EVENT_STAGERS = Object.freeze({
  helios_candle_barge: {
    ...candleBarge,
    start(kit, occ) {
      candleBarge.start(kit, occ);
      occ.mem.casket = occ.mem.followers?.[0]?.body ?? null;
    },
    onImpact(kit, occ, p) {
      if (occ.mem.casket && (p.aId === occ.mem.casket.id || p.bId === occ.mem.casket.id)) {
        kit.sayOnce('casket', occ.row.sender, "Mind the casket — it's lit for the Array.");
      }
    },
  },
  helios_customs_comb: {
    ...customsComb,
    update(kit, occ, dt) {
      customsComb.update(kit, occ, dt);
      giveWayNearLead(kit, occ, 700);
    },
  },
  helios_spine_grab: {
    resident: residentAt('wreck', { mass: 320, radius: 30 }),
    ...anchorHolders([
      { hull: 'ship_hornet', dx: -260, dz: -160 },
      { hull: 'ship_hornet', dx: 240, dz: 180 },
    ]),
  },
  ceres_long_change: {
    resident: residentAt('ship', { hull: 'ship_pelican' }),
    ...anchorHolders([{ hull: 'ship_pelican', dx: 200, dz: -140 }]),
    onEvent(kit, occ, name) {
      if (name === 'mill:ground' && occ?.row.id === 'ceres_long_change') {
        kit.sayOnce('grind', occ.row.sender, "Mill's grinding unwatched. Watch is off till the turn.");
      }
    },
  },
  ceres_rock_rain: {
    start(kit, occ) { occ.mem.next = 0; occ.mem.n = 0; },
    update(kit, occ, dt) {
      occ.mem.next -= dt;
      if (occ.mem.next > 0) return;
      occ.mem.next = 4;
      const row = occ.row;
      const heading = worldEventPathHeading(row, kit.now()) || { x: 0, z: 1 };
      const radii = [8, 12, 10, 14];
      const rock = kit.rock({
        radius: radii[occ.mem.n++ % radii.length],
        pos: kit.at(worldEventLeadPos(row, kit.now())),
        vel: { x: heading.x * row.speedWuS, z: heading.z * row.speedWuS },
      });
      // Rain that has fallen stays fallen: the stones outlive the announcement.
      if (rock) kit.disown(rock.id);
    },
  },
  ceres_walkout: {
    resident: residentAt('wreck', { mass: 260, radius: 28 }),
    ...anchorHolders([
      { hull: 'ship_mule', dx: -220, dz: 0 },
      { hull: 'ship_hawser', dx: 220, dz: -120 },
      { hull: 'ship_pelican', dx: 0, dz: 240 },
    ]),
  },
  vesta_ingot_train: ingotTrain,
  vesta_blow_down: {
    resident: residentAt('wreck', { mass: 400, radius: 34 }),
    start(kit, occ) {
      const a = kit.at(occ.row.anchor);
      const player = kit.player();
      for (const b of kit.near(a, 500)) {
        if (!kit.loose(b) || (player && b.id === player.id)) continue;
        const dx = b.pos.x - a.x;
        const dz = b.pos.z - a.z;
        const d = Math.hypot(dx, dz) || 1;
        kit.push(b, dx / d * 30, dz / d * 30);
      }
      occ.mem.next = 10;
    },
    update(kit, occ, dt) {
      occ.mem.next -= dt;
      if (occ.mem.next > 0) return;
      occ.mem.next = 15;
      const a = kit.at(occ.row.anchor);
      kit.payload('world_event_vent', { pos: a, vel: { x: 0, z: -24 }, mass: 12, radius: 7 });
    },
  },
  vesta_scrap_bell: {
    resident: residentAt('wreck', { mass: 340, radius: 32 }),
    ...anchorHolders([
      { hull: 'ship_hawser', dx: -180, dz: 120 },
      { hull: 'ship_pelican', dx: 200, dz: -100 },
    ]),
    onImpact(kit, occ, p) {
      const freighter = kit.residentsOf(occ.row.id)[0];
      if (freighter && (p.aId === freighter.id || p.bId === freighter.id)) {
        kit.sayOnce('bell', occ.row.sender, 'That bell\'s paid plate. Tow it clean, it\'s yours.');
        // Pay-once must survive a save taken after the pay: gate on the durable
        // story flag (serialized whole), not per-occurrence mem. Rolling back to
        // a pre-pay save restores the flag too, so the bell can pay again there.
        const flagKey = 'scrapPaid:' + occ.key;
        if (!kit.flag(flagKey)) {
          kit.setFlag(flagKey, true);
          kit.pay(250, 'world_event:vesta_scrap_bell');
        }
      }
    },
  },
  io_the_wake: {
    ...ioWake,
    update(kit, occ, dt) {
      ioWake.update(kit, occ, dt);
      giveWayNearLead(kit, occ, 900);
    },
  },
});

export const worldEventsPlant = {
  modes: ['flight'],
  sectors: WORLD_EVENT_SECTORS,
  name: 'worldEvents',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.kit = makeWorldEventKit(this);
    this.stagers = WORLD_EVENT_STAGERS;
    this._sector = null;
    this._live = null;
    this._spoke = new Set();
    this._unsubs = [];
    const on = lifecycle.listen(this);
    on('sector:exit', () => this._leave());
    on('save:loaded', () => {
      const sector = this.state.world?.currentSectorId;
      if (!WORLD_EVENT_SECTORS.includes(sector)) return;
      // Reclaim the resident before the first orphan sweep. A timed occurrence
      // is rebuilt separately and never takes ownership of a resident.
      const tags = new Set(worldEventsForSector(sector)
        .filter(row => this.stagers[row.id]?.resident).map(row => 'resident:' + row.id));
      for (const body of this.state.entities.values()) {
        if (body.alive === false || body.data?.transientSector !== true
          || !tags.delete(body.data.worldEvent)) continue;
        this.kit.residents.set(body.id, body);
      }
      this._sector = this.kit.sectorId = sector;
      this.kit.sweepOrphans();
    });
    on('physics:impact', p => this._live?.stager?.onImpact?.(this.kit, this._live.occ, p));
    on('mill:ground', p => {
      // A resident watch can respond even outside its own change of shift.
      for (const row of worldEventsForSector(this.state.world?.currentSectorId)) {
        const occ = this._live?.row === row ? this._live.occ : null;
        this.stagers[row.id]?.onEvent?.(this.kit, occ, 'mill:ground', p);
      }
    });
  },

  update(dt, state) {
    if (state?.mode !== 'flight' || state.run?.kind === 'survival') return;
    const sector = state.world?.currentSectorId;
    if (!WORLD_EVENT_SECTORS.includes(sector) || !state.entities?.get(state.playerId)) return;
    const kit = this.kit;
    kit.dt = dt;
    if (this._sector !== sector) {
      this._leave();
      kit.sweepOrphans();
      this._sector = sector;
      kit.sectorId = sector;
    }

    const now = state.simTime;
    this._stampAnnounceClock(now);
    for (const row of worldEventsForSector(sector)) {
      const stager = this.stagers[row.id];
      stager?.resident?.(kit, row, dt);
      const occ = worldEventOccurrence(row, now);
      if (!occ) continue;
      // K5: a time jump past the live window (or into another occurrence)
      // must retire the staged cast — 'after' only ends the SAME key, so
      // a jumped-over cast would otherwise be orphaned forever.
      if (this._live && this._live.row === row && this._live.key !== occ.key) this._end(false);
      if (now >= occ.liveStartT - row.announceS && now < occ.liveEndT && this._first(occ.key + ':a') && this._notAnnouncedDurably(occ.key, now)) {
        kit.say(row.sender, row.announce);
        // The radio call is sector-wide and lanes run thousands of world units:
        // positional voices are culled past ~1140wu, so the bell is cued at the
        // pilot or the common case never hears it.
        kit.cue(row.cue, kit.player()?.pos ?? kit.at(row.path ? row.path[0] : row.anchor));
      }
      if (occ.phase === 'live') {
        if (this._live?.key !== occ.key) {
          this._end(false);
          this._start(row, occ, stager);
        }
        const live = this._live.occ;
        live.elapsedS = now - live.liveStartT;
        stager?.update(kit, live, dt);
      } else if (occ.phase === 'after' && this._live?.key === occ.key) {
        this._end(true);
      }
    }
  },

  // K5: the announce latch must survive a same-interval load (plants
  // restart transiently) without suppressing a genuine rollback
  // re-announce. The durable record stamps the spoken occurrence AND the
  // last clock the runner saw: suppressed only while now has not gone
  // backwards past that clock (same-interval load / forward jump);
  // a reboot at an earlier time is a rollback and may speak again.
  _stampAnnounceClock(now) {
    const prior = this.kit.flag('worldEventAnnounceState');
    // Monotonic within a life: never lower the clock here — the announce
    // check must still see the pre-reboot clock to detect a rollback.
    if (prior && Number.isFinite(prior.clock) && prior.clock >= now) return;
    this.kit.setFlag('worldEventAnnounceState', {
      key: prior && prior.key ? prior.key : null,
      at: prior && Number.isFinite(prior.at) ? prior.at : null,
      clock: now,
    });
  },

  _notAnnouncedDurably(key, now) {
    const prior = this.kit.flag('worldEventAnnounceState');
    if (prior && prior.key === key && Number.isFinite(prior.at) && prior.at <= now
      && Number.isFinite(prior.clock) && prior.clock <= now) return false;
    this.kit.setFlag('worldEventAnnounceState', { key, at: now, clock: now });
    return true;
  },

  _first(key) {
    if (this._spoke.has(key)) return false;
    // Keep the current line marked even when rolling over the history.
    if (this._spoke.size >= 64) this._spoke.clear();
    this._spoke.add(key);
    return true;
  },

  _start(row, occ, stager) {
    this.kit.begin(row.id, occ.key, row.sectorId);
    const { key, day, liveStartT, liveEndT, elapsedS } = occ;
    this._live = {
      key, row, stager,
      occ: { row, day, key, liveStartT, liveEndT, elapsedS, mem: {} },
    };
    stager?.start(this.kit, this._live.occ);
  },

  _end(finished) {
    if (!this._live) return;
    const { key, row, stager, occ } = this._live;
    stager?.stop?.(this.kit, occ);
    this.kit.retireAll();
    if (finished && this._first(key + ':z')) this.kit.say(row.sender, row.after);
    this._live = null;
  },

  _leave() {
    this._end(false);
    this.kit?.retireResidents();
    this._sector = null;
  },

  destroy() {
    for (const off of this._unsubs || []) off();
    this._unsubs = [];
    this._leave();
    this.kit = this.state = this.bus = this.helpers = null;
  },
};
