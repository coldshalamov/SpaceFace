// stationServices.js — the station YARD: berths, service crews, and the queue discipline that
// makes docking cost time. Docking a ship is cheap; getting worked on is not.
//
//   * Service pads and yard crews per station size (S/M/L). Pads are where a hull sits; crews are
//     how many jobs the yard works at once (crews <= pads).
//   * NPC clients arrive and depart on a SEEDED per-station-day schedule — same discipline as
//     stationSideEventDirector's planner (mulberry32(hash32(seed, ...))) — so the rhythm is
//     deterministic, needs no persisted progress, and never draws state.rng.
//   * The player's repair/refuel is a timed JOB, not an instant fill: economy.handleService stays
//     the price/credit authority and hands the DELIVERY here via registryGet('stationServices')
//     when a live production dock exists (state.ui.docked). Harnesses that emit ui:service without
//     the production latch keep the legacy instant apply — nothing about them changes.
//   * Jobs progress from state.simTime, scale with damage by construction (total units = missing
//     hull/fuel), run slower on bigger hulls (yard handles a heavy frame per-point slower), and
//     run faster with faction standing (a friendly yard squeezes you in + works quicker).
//   * Inert off the dock path: no docked station → early return, no state writes, no rng draws —
//     non-station determinism hashes cannot move.
//
// Single-writer contract: this file never writes credits. economy charges up front when the job
// is booked; the yard only delivers hull/fuel over time and fires service:completed when the work
// is actually done (ships.js living-hull bookkeeping keys off that event's restored totals).

import { hash32, mulberry32 } from '../core/rng.js';
import { SECTORS } from '../data/sectors.js';
import { stationYardRateMult } from '../economy/stationConditions.js';
import { removeCargo, sellableCargoQty } from './cargo.js';

const DAY_SECONDS = 600;                 // sector-day contract (mirrors encounterDirector)
const REFUEL_U_PER_S = 4;                // pump rate for a mid tank at a neutral yard
const REPAIR_HP_PER_S = 6;               // weld rate for a mid frame at a neutral yard
const REFUEL_RATE_ANCHOR = 100;          // tank size where the base pump rate applies
const REPAIR_RATE_ANCHOR = 140;          // frame size where the base weld rate applies
const PROGRESS_EMIT_S = 1;               // cadence for service:progress + fuel:changed while pumping
const YARD_CHANGED_EMIT_S = 1;

const PADS_BY_SIZE = { S: 3, M: 5, L: 7 };
const CREWS_BY_SIZE = { S: 1, M: 2, L: 3 };
const CLIENTS_PER_DAY = { S: [2, 4], M: [3, 6], L: [5, 9] };
const CLIENT_KINDS = ['hauler', 'barge', 'cutter', 'liner', 'patrol'];
const CLIENT_SERVICES = ['refuel', 'repair', 'transfer'];

// Self-serve decant (U5): carried cmdty_fuel_cells burned into the tank by the pilot's own
// labor at any berth — including one with no refuel service. At the base cell price (~97 cr)
// 24 tank units per cell reads ~4.0 cr/unit against the pump's 3, so decant is the emergency
// and short-credits path, never the deal. Whole cells only; a hard per-pass cap keeps the
// verb a decision, not a held key.
const FUEL_UNITS_PER_CELL = 24;
const DECANT_MAX_CELLS_PER_PASS = 8;

// Station catalog lookup — same source economy.stationInfo reads (SECTORS graph + live content
// registry), duplicated as a small pure function so this file never reaches into economy.
const STATION_INFO = new Map();
for (const sec of SECTORS) {
  for (const st of sec.stations || []) {
    STATION_INFO.set(st.id, {
      size: st.size || 'M', factionId: st.factionId || null,
      sectorId: sec.id, services: Array.isArray(st.services) ? st.services.slice() : [],
    });
  }
}

export function stationServiceProfile(state, stationId) {
  const reg = state && state.content && state.content.sectors;
  if (reg) {
    const list = Array.isArray(reg) ? reg : Object.values(reg);
    for (const sec of list) {
      for (const st of sec.stations || []) {
        if (st.id === stationId) {
          return {
            size: st.size || 'M', factionId: st.factionId || null,
            sectorId: sec.id, services: Array.isArray(st.services) ? st.services.slice() : [],
          };
        }
      }
    }
  }
  return STATION_INFO.get(stationId) || null;
}

export function yardPadsFor(size) { return PADS_BY_SIZE[size] || 4; }
export function yardCrewsFor(size) { return CREWS_BY_SIZE[size] || 1; }

/**
 * One station-day of yard clients, seeded like the side-event planner. A visit is
 * { id, kind, service, arriveAt, serviceS, departAt } — serviceS is how long the crew is on the
 * hull; the client then lingers dwellS before freeing the pad. Deterministic per
 * (seed, sectorId, day, stationId): pure projection, no persisted progress.
 */
export function planYardClients(seed, sectorId, dayIndex, stationId, sizeKey) {
  const size = sizeKey || 'M';
  const [minN, maxN] = CLIENTS_PER_DAY[size] || CLIENTS_PER_DAY.M;
  const rng = mulberry32(hash32(
    seed == null ? 0 : seed, 'stationYard', String(sectorId), dayIndex | 0, String(stationId),
  ));
  const count = minN + Math.floor(rng() * (maxN - minN + 1));
  const dayStart = dayIndex * DAY_SECONDS;
  // Yard traffic arrives in 1-3 rush windows, not an even convoy — a busy hub saturates its
  // crews in waves and is quiet between them, which is exactly the congestion the queue needs.
  const waves = 1 + Math.floor(rng() * 3);
  const centers = [];
  for (let w = 0; w < waves; w++) {
    centers.push(dayStart + ((w + 0.5 + rng() * 0.4) / waves) * DAY_SECONDS);
  }
  const visits = [];
  for (let i = 0; i < count; i++) {
    const center = centers[i % waves];
    // Clustered around the wave center (~3 min spread); clamp keeps the visit inside the day.
    const arriveAt = Math.min(dayStart + DAY_SECONDS - 5,
      Math.max(dayStart, center + (rng() * 2 - 1) * 95));
    const serviceS = 25 + rng() * 85;
    const dwellS = 10 + rng() * 70;
    visits.push({
      id: `${stationId}#${dayIndex | 0}#${i}`,
      kind: CLIENT_KINDS[Math.floor(rng() * CLIENT_KINDS.length)],
      service: CLIENT_SERVICES[Math.floor(rng() * CLIENT_SERVICES.length)],
      arriveAt,
      serviceS,
      departAt: arriveAt + serviceS + dwellS,
    });
  }
  visits.sort((a, b) => a.arriveAt - b.arriveAt);
  return visits;
}

/**
 * Today's seeded clients plus any hauler from the previous day still inside its departure.
 * A day plan by itself drops that hull at midnight even though departAt is still ahead.
 */
export function yardVisitsCovering(seed, sectorId, stationId, sizeKey, now) {
  const day = Math.floor(now / DAY_SECONDS);
  const today = planYardClients(seed, sectorId, day, stationId, sizeKey);
  if (day <= 0) return today;
  const prev = planYardClients(seed, sectorId, day - 1, stationId, sizeKey);
  const dayStart = day * DAY_SECONDS;
  const carry = prev.filter((v) => v && v.departAt > dayStart);
  if (!carry.length) return today;
  return carry.concat(today).sort((a, b) => a.arriveAt - b.arriveAt);
}

/**
 * Occupancy of a station's pads/crews at `now`, from the seeded schedule. Clients berth in
 * arrival order on pads the player has not already reserved; when every remaining pad is taken,
 * later arrivals wait off-pad (occupant of nothing, still hangar traffic the player waits behind).
 * busyCrews counts berthed clients still inside their service window, capped at the crew count —
 * a crew-limited yard is what a player job queues on. Omit reservedPad and the old assignment stands.
 */
export function yardOccupancy(visits, pads, crews, now, reservedPad = -1) {
  const active = (visits || [])
    .filter((v) => v && v.arriveAt <= now && now < v.departAt)
    .sort((a, b) => a.arriveAt - b.arriveAt);
  const hold = Number.isInteger(reservedPad) && reservedPad >= 0 && reservedPad < pads;
  const open = [];
  for (let i = 0; i < pads; i++) if (!hold || i !== reservedPad) open.push(i);
  const berthed = [];
  const waiting = [];
  for (const v of active) {
    if (berthed.length < open.length) berthed.push({ ...v, padIdx: open[berthed.length] });
    else waiting.push(v);
  }
  const busyCrews = Math.min(crews, berthed.filter((v) => now < v.arriveAt + v.serviceS).length);
  return { berthed, waiting, busyCrews };
}

/**
 * Delivery rate for a player job. Bigger pools are slower per unit (a heavy frame takes the crew
 * longer per hull point), and standing with the station's faction tilts the yard.
 */
export function serviceRatePerS(type, poolMax, rep) {
  const base = type === 'refuel' ? REFUEL_U_PER_S : REPAIR_HP_PER_S;
  const anchor = type === 'refuel' ? REFUEL_RATE_ANCHOR : REPAIR_RATE_ANCHOR;
  const sizeFactor = Math.sqrt(anchor / Math.max(20, Number(poolMax) || anchor));
  let repFactor = 1;
  if (rep >= 100) repFactor = 1.2;
  else if (rep <= -50) repFactor = 0.8;
  return Math.max(0.5, base * sizeFactor * repFactor);
}

function playerRepFor(state, factionId) {
  if (!factionId) return 0;
  const f = state && state.factions && state.factions[factionId];
  return Number(f && f.rep) || 0;
}

function playerEntity(state) {
  return state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
}

function activeOwnedHull(state) {
  const player = state && state.player;
  return player && Array.isArray(player.ownedShips)
    ? player.ownedShips[player.activeShipIndex] || null : null;
}

function jobMatchesHull(job, state) {
  const owned = activeOwnedHull(state);
  if (job._ownedHull) return job._ownedHull === owned;
  const defId = owned && owned.defId || playerEntity(state)?.data?.defId || null;
  return (!Number.isInteger(job.hullIndex) || job.hullIndex === state.player?.activeShipIndex)
    && (!job.hullDefId || job.hullDefId === defId);
}

function isProductionDocked(state) {
  return !!(state && state.ui && state.ui.docked === true
    && typeof state.ui.dockedStationId === 'string' && state.ui.dockedStationId);
}

/** Pure: booked-but-undelivered refuel units the paid pump already owns. Same read as the
 *  pendingPlayerService refuel branch, expressed state-only so the pre-commit quote (which has
 *  no `this`) and the verb agree by construction. */
function pendingRefuelUnits(state) {
  const player = state && state.stationServices && state.stationServices.player;
  if (!isProductionDocked(state) || !player || player.stationId !== state.ui.dockedStationId) return 0;
  // The main thread holds the projection, which ships no queue (an unbounded job list must not
  // cross the wire): the yard's booked refuel total rides its summary instead. The worker keeps
  // the real queue and reads it exactly as before.
  if (!Array.isArray(player.jobs)) return Math.max(0, Number(player.summary?.refuelBooked) || 0);
  let units = 0;
  for (const job of player.jobs || []) {
    if (!job || job.type !== 'refuel') continue;
    units += Math.max(0, (Number(job.total) || 0) - (Number(job.applied) || 0));
  }
  return units;
}

/**
 * Pure pre-commit read (inf-decant-quote): what one Decant press would move, and why it would
 * refuse. Mirrors decantFuelCells in the same order with the same constants — the verb stays the
 * only writer and remains authoritative; the dock key reads this so it can name the fuel before
 * the press (the repair-points law: a verb names what it will do, not only what it did).
 */
export function decantQuote(state) {
  if (!state || !isProductionDocked(state) || state.stationServices?._departedLatch === true) {
    return { ok: false, reason: 'not_docked', cells: 0, units: 0 };
  }
  const cargo = state.player && state.player.cargo;
  const fuel = state.fuel;
  if (!cargo || !fuel) return { ok: false, reason: 'unavailable', cells: 0, units: 0 };
  const held = cargo.items ? Math.floor(Number(cargo.items.cmdty_fuel_cells) || 0) : 0;
  if (held <= 0) return { ok: false, reason: 'no_cells', cells: 0, units: 0, held };
  const booked = pendingRefuelUnits(state);
  const room = Math.max(0, (fuel.max || 0) - (fuel.current || 0) - booked);
  if (room < FUEL_UNITS_PER_CELL) {
    return {
      ok: false, reason: booked > 0 ? 'pump_owns_tank' : 'tank_room', cells: 0, units: 0, held,
      left: Math.max(0, Math.floor((fuel.max || 0) - (fuel.current || 0))),
      booked: Math.floor(booked),
      cellUnits: FUEL_UNITS_PER_CELL,
    };
  }
  // The same custody reader as sale, jettison and flight Crack protects sealed manifests.
  const free = Math.floor(sellableCargoQty(state, 'cmdty_fuel_cells'));
  if (free <= 0) return { ok: false, reason: 'cells_sealed', cells: 0, units: 0, held };
  const cells = Math.min(free, DECANT_MAX_CELLS_PER_PASS, Math.floor(room / FUEL_UNITS_PER_CELL));
  if (cells <= 0) {
    return { ok: false, reason: 'tank_room', cells: 0, units: 0, held, cellUnits: FUEL_UNITS_PER_CELL };
  }
  return { ok: true, reason: 'decanted', cells, units: cells * FUEL_UNITS_PER_CELL, held, cellUnits: FUEL_UNITS_PER_CELL };
}

/**
 * Units the job actually put aboard — the number the money settles against. `applied` is the
 * WORK meter: it advances at ratePerS whether or not the destination pool had room (a tank
 * topped off by self-serve decant, a hull/armor max shrunk by a refit). Paying work that never
 * landed is a silent credit leak, so refunds and the completion receipt read this, not applied.
 * Jobs that predate the counter (old saves, harness-injected rows) fall back to `applied`, the
 * proxy they were billed under.
 */
function jobDeliveredUnits(job) {
  const total = Number(job && job.total) || 0;
  if (!(total > 0)) return 0;
  if (job.type === 'refuel') {
    const fuel = Number(job.deliveredFuel);
    return Math.min(total, Number.isFinite(fuel) ? fuel : Math.max(0, Number(job.applied) || 0));
  }
  const hull = Number(job.deliveredHull);
  const armor = Number(job.deliveredArmor);
  if (Number.isFinite(hull) || Number.isFinite(armor)) {
    return Math.min(total, Math.max(0, Number.isFinite(hull) ? hull : 0)
      + Math.max(0, Number.isFinite(armor) ? armor : 0));
  }
  return Math.min(total, Math.max(0, Number(job.applied) || 0));
}

// The yard's clock: simTime plus the wall seconds spent frozen-docked (see update()). Job
// timestamps and occupancy gates all read this so a docked session is one continuous schedule.
function yardNow(state) {
  const s = state && state.stationServices;
  return (Number(state && state.simTime) || 0) + (Number(s && s.dockedElapsed) || 0);
}

function freshState() {
  return { seq: 0, player: null, stations: {}, _viewStamp: null, dockedElapsed: 0 };
}

export function ensureStationServicesState(state) {
  if (!state.stationServices || typeof state.stationServices !== 'object'
    || Array.isArray(state.stationServices)) {
    state.stationServices = freshState();
  }
  const s = state.stationServices;
  if (!Number.isFinite(s.seq)) s.seq = 0;
  if (!s.stations || typeof s.stations !== 'object' || Array.isArray(s.stations)) s.stations = {};
  if (s.player && !Array.isArray(s.player.jobs)) s.player.jobs = [];
  return s;
}

function freshPlayer(stationId, now) {
  return { stationId, padIdx: -1, dockedAt: now, jobs: [], _lastHoldingEmit: -Infinity };
}

export const stationServices = {
  name: 'stationServices',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || (ctx.helpers = {});
    this._registry = ctx.registry || null;
    ensureStationServicesState(this.state);
    if (this.bus && typeof this.bus.on === 'function') {
      this._onDocked = (p) => this._onPlayerDocked(p);
      this._onUndocked = () => this._onPlayerUndocked();
      this._onExit = () => this._onSectorExit();
      // The save owner has captured rollback state before this event. Discard outgoing yard
      // jobs before restoring the wallet and hull, where ship:statsChanged would refund them
      // into the incoming balance. Restore or rollback rehydrates its own paid jobs later.
      this._onRestoring = () => this.deserialize(null);
      this._onHullChanged = () => {
        const player = this.state.stationServices?.player;
        if (player) this._abortForeignHullJobs(player);
      };
      this.bus.on('dock:docked', this._onDocked);
      this.bus.on('dock:undocked', this._onUndocked);
      this.bus.on('sector:exit', this._onExit);
      this.bus.on('save:restoring', this._onRestoring);
      this.bus.on('ship:statsChanged', this._onHullChanged);
      this._onDecantRequest = () => {
        const result = this.decantFuelCells();
        if (result.reason === 'no_free_cells') {
          // audio:false — the refusal rides the capacity-refusal voice (see decantFuelCells);
          // the toast keeps the words and must not stack a toast tone on top of it.
          this.bus.emit('toast', {
            text: 'No unreserved whole fuel cells are available to decant.', kind: 'warn', ttl: 4, audio: false,
          });
          this.bus.emit('audio:cue', { id: 'service.decantRefused' });
        }
      };
      this.bus.on('service:decantRequest', this._onDecantRequest);
    }
  },

  newGame() {
    this.state.stationServices = freshState();
  },

  // ── dock lifecycle ───────────────────────────────────────────────────────────────────────
  _onPlayerDocked(p) {
    const stationId = p && p.stationId;
    if (!stationId) return;
    const s = ensureStationServicesState(this.state);
    s._departedLatch = false;      // a real dock reopens the yard's booking window
    const now = yardNow(this.state);
    if (s.player && s.player.stationId === stationId) {
      // Re-dock at the same yard (harnesses re-emit): keep jobs, keep the pad.
      s.player.dockedAt = now;
      return;
    }
    if (s.player && s.player.stationId && s.player.stationId !== stationId) {
      // Docked somewhere new with live jobs left at the old yard: they cannot continue — a yard
      // only works on a hull sitting on its pad. Abort them before resetting.
      this._abortJobs(s.player, 'station_changed');
    }
    s.player = freshPlayer(stationId, now);
    this._materializeStation(stationId, now, true);
  },

  _onPlayerUndocked() {
    const s = ensureStationServicesState(this.state);
    // The UI clears ui.docked only after the undock fade (~a fade beat AFTER this event), so a
    // service click landing in the gap would charge for a job that then parks at a yard the
    // pilot already left — queued behind a latch nobody is waiting on. Latch the berth departed
    // for exactly that window; the next dock:docked clears it. Only meaningful while the latch
    // still reads docked, so arm it only then.
    if (isProductionDocked(this.state)) s._departedLatch = true;
    if (s.player) {
      this._abortJobs(s.player, 'undock');
      s.player = null;
      s._viewStamp = null;
      // The view cadence belongs to the discharged berth session (same law as
      // deserialize): a re-entry inside the old 1 Hz window must still refresh
      // its pads on the first tick, or the returning player reads the pre-pad view.
      delete s._viewNextT;
    }
  },

  _onSectorExit() {
    const s = ensureStationServicesState(this.state);
    s.stations = {};
    s._viewStamp = null;
    delete s._viewNextT;
    if (s.player) { this._abortJobs(s.player, 'sector_exit'); s.player = null; }
  },

  _abortJobs(player, reason) {
    if (!player || !Array.isArray(player.jobs) || player.jobs.length === 0) return;
    // Drop the hold before the refund emit. A listener that cancels again must see an
    // empty queue, or the same undelivered charge is granted twice.
    const jobs = player.jobs;
    player.jobs = [];
    const count = jobs.length;
    // The price was charged in full at booking, so paid work the yard never delivers comes
    // straight back — an abort that kept the credits would be a silent money leak. The same
    // pro-rata share releases undelivered note debt (FB-101 hardship fuel filed on the note).
    // DELIVERED units are the measure, not applied: work the meter counted but the pool could
    // not hold is money the player never received.
    let refundCr = 0;
    let releaseCr = 0;
    for (const job of jobs) {
      const settled = this._settleUndelivered(job);
      refundCr += settled.refundCr;
      releaseCr += settled.releaseCr;
    }
    const money = refundCr > 0 && releaseCr > 0
      ? ` ${refundCr} cr refunded; the ${releaseCr} cr note was released.`
      : refundCr > 0
        ? ` ${refundCr} cr refunded for the undelivered work.`
        : releaseCr > 0
          ? ` The ${releaseCr} cr note was released with it.`
          : '';
    if (this.bus) {
      for (const job of jobs) {
        this.bus.emit('service:aborted', {
          jobId: job.id, type: job.type, stationId: job.stationId,
          applied: job.applied, total: job.total, reason,
          source: 'stationServices',
          ...(job.meta?.emergencyRepairDay != null ? {
            emergencyRepairDay: job.meta.emergencyRepairDay,
            undeliveredEmergencyHull: Math.max(0, job.total - jobDeliveredUnits(job)),
          } : {}),
        });
        // The completion toast's mirror: the service was paid up front, so an abort destroyed
        // paid work — the refund above hands the undelivered share back and the toast names it.
        if (job === jobs[0]) {
          const label = job.type === 'refuel' ? 'refuel' : 'repair';
          const pct = job.total > 0 && job.applied > 0
            ? Math.round(Math.max(0, Math.min(1, job.applied / job.total)) * 100)
            : 0;
          const head = reason === 'undock' ? 'Undocked' : 'The yard released the job';
          const text = pct > 0
            ? `${head} — ${label} stopped at ${pct}%. The rest of the paid job was cancelled.`
            : `${head} — the paid ${label} job was cancelled before the yard started it.`;
          const more = count > 1 ? ` ${count - 1} more queued job${count > 2 ? 's' : ''} cancelled with it.` : '';
          this.bus.emit('toast', { text: text + money + (more ? ' ' + more : ''), kind: 'warn', ttl: 5 });
        }
      }
    }
  },

  _abortForeignHullJobs(player) {
    const jobs = player.jobs || [];
    const foreign = jobs.filter((job) => !jobMatchesHull(job, this.state));
    if (!foreign.length) return;
    const retained = jobs.filter((job) => jobMatchesHull(job, this.state));
    player.jobs = foreign;
    this._abortJobs(player, 'ship_changed');
    player.jobs = retained;
  },

  /**
   * Return the paid share the yard never put aboard — the single money law behind both the
   * abort refund and the completion settle. cost releases pro-rata through
   * economy:grantCredits; a note-filed job releases through economy:releaseDebt instead.
   * delivered (not applied) is the measure, so work the pool could not hold is never kept.
   */
  _settleUndelivered(job) {
    const out = { refundCr: 0, releaseCr: 0 };
    const total = Number(job && job.total) || 0;
    if (!(total > 0) || !this.bus) return out;
    const undelivered = Math.max(0, total - jobDeliveredUnits(job));
    if (!(undelivered > 0)) return out;
    const paidCr = Number(job.meta && job.meta.cost) || 0;
    const debtCr = Number(job.meta && job.meta.debtCr) || 0;
    if (paidCr > 0) {
      const refund = Math.round(paidCr * (undelivered / total));
      if (refund > 0) {
        out.refundCr = refund;
        this.bus.emit('economy:grantCredits', {
          amount: refund, reason: `service:refund:${job.type}:${job.stationId}`,
        });
      }
    }
    if (debtCr > 0) {
      const release = Math.round(debtCr * (undelivered / total));
      if (release > 0) {
        out.releaseCr = release;
        this.bus.emit('economy:releaseDebt', {
          amount: release, reason: `service:undelivered:${job.type}:${job.stationId}`,
        });
      }
    }
    return out;
  },

  // ── the seam economy.handleService calls (registryGet('stationServices')) ──────────────────
  /**
   * Queue a player service job. Returns false when there is no live production dock — callers
   * (economy) keep the legacy instant apply then, which is what harness paths without uiRoot get.
   * spec: { type:'refuel'|'repair', units, stationId, meta } — meta fields pass through to the
   * completion receipt (cost, beforeProtection, restored* targets for repair).
   */
  enqueuePlayerJob(spec) {
    const state = this.state;
    if (!isProductionDocked(state)) return false;
    const stationId = spec && spec.stationId;
    if (!stationId || state.ui.dockedStationId !== stationId) return false;
    const type = spec.type === 'refuel' || spec.type === 'repair' ? spec.type : null;
    const units = Number(spec && spec.units);
    if (!type || !Number.isFinite(units) || !(units > 0)) return false;

    const s = ensureStationServicesState(state);
    // The undock commit gap: dock:undocked already ran but the UI latch still reads docked for
    // the fade. A job taken now would sit paid-and-parked at a yard the pilot already left —
    // refuse so the caller's instant path settles the service honestly instead.
    if (s._departedLatch === true) return false;
    if (s.player && s.player.stationId && s.player.stationId !== stationId) {
      this._abortJobs(s.player, 'station_changed');
      s.player = null;
    }
    if (!s.player) s.player = freshPlayer(stationId, yardNow(state));
    const profile = stationServiceProfile(state, stationId);
    // A station without the matching service can't take the job (refuel needs 'refuel', repair
    // needs 'repair' in its services list — same contract the UI quote layer enforces).
    const need = type === 'refuel' ? 'refuel' : 'repair';
    if (profile && Array.isArray(profile.services) && profile.services.length
      && !profile.services.includes(need)) return false;

    const job = {
      id: `job:${stationId}:${++s.seq}`,
      type,
      stationId,
      total: units,
      applied: 0,
      lastApplied: 0,
      status: 'queued',
      queuedAt: yardNow(state),
      startedAt: null,
      ratePerS: 0,
      meta: spec.meta && typeof spec.meta === 'object' ? spec.meta : {},
      hullIndex: Number.isInteger(state.player?.activeShipIndex) ? state.player.activeShipIndex : null,
      hullDefId: activeOwnedHull(state)?.defId || playerEntity(state)?.data?.defId || null,
      _ownedHull: activeOwnedHull(state),
      ...(type === 'repair' ? { deliveredHull: 0, deliveredArmor: 0 } : {}),
      ...(type === 'refuel' ? { deliveredFuel: 0 } : {}),
    };
    s.player.jobs.push(job);
    if (this.bus) {
      this.bus.emit('service:queued', {
        jobId: job.id, type, stationId, units,
        position: s.player.jobs.length - 1,
      });
    }
    return true;
  },

  /** Work already sold at this berth, before economy prices another request. Read only.
   *  One booked-work read for both shapes: the worker queue (total - applied per job)
   *  and the main-thread projection summary, which carries the same totals because
   *  the queue itself never crosses the wire. */
  pendingPlayerService(type) {
    const player = this.state.stationServices?.player;
    const out = { units: 0, hull: 0, armor: 0 };
    if (!isProductionDocked(this.state) || player?.stationId !== this.state.ui.dockedStationId) return out;
    if (!Array.isArray(player.jobs)) {
      const summary = player.summary || {};
      if (type === 'refuel') out.units = Math.max(0, Number(summary.refuelBooked) || 0);
      if (type === 'repair') {
        out.hull = Math.max(0, Number(summary.repairHull) || 0);
        out.armor = Math.max(0, Number(summary.repairArmor) || 0);
      }
      return out;
    }
    if (type === 'refuel') { out.units = pendingRefuelUnits(this.state); return out; }
    for (const job of player.jobs || []) {
      if (job.type !== type) continue;
      const remaining = Math.max(0, (Number(job.total) || 0) - (Number(job.applied) || 0));
      out.units += remaining;
      if (type === 'repair') {
        const shares = job.meta?.shares;
        out.hull += remaining * (Number.isFinite(shares?.hull) ? shares.hull : 1);
        out.armor += remaining * (Number.isFinite(shares?.armor) ? shares.armor : 0);
      }
    }
    return out;
  },

  /**
   * U5 self-serve decant: burn carried fuel cells into the tank while docked at ANY berth.
   * No yard job and no credits — the pilot is the crew. Needs no station service, so a
   * fuel-less outpost notice (dock card, chart) now has a play attached. Refuses honestly
   * with a reason word the UI can speak; never burns a partial cell and never overfills.
   */
  decantFuelCells() {
    const state = this.state;
    // One computation for the quote and the verb: the dock key reads decantQuote to name the
    // fuel before the press; this verb resolves the same quote into the real move.
    const quote = decantQuote(state);
    if (quote.ok) {
      const removed = removeCargo(state, 'cmdty_fuel_cells', quote.cells);
      if (removed <= 0) return { ok: false, reason: 'no_cells', cells: 0, units: 0 };
      const units = removed * FUEL_UNITS_PER_CELL;
      const fuel = state.fuel;
      fuel.current = Math.min(fuel.max, (fuel.current || 0) + units);
      if (this.bus) {
        this.bus.emit('fuel:changed', { current: fuel.current, max: fuel.max });
        this.bus.emit('service:decanted', { cells: removed, units, stationId: state.ui && state.ui.dockedStationId });
      }
      return { ok: true, reason: 'decanted', cells: removed, units };
    }
    // Legacy reason words the request listener and harnesses know, mapped from the quote.
    if (quote.reason === 'not_docked' || quote.reason === 'unavailable' || quote.reason === 'no_cells') {
      return { ok: false, reason: quote.reason, cells: 0, units: 0 };
    }
    if (quote.reason === 'cells_sealed') return { ok: false, reason: 'no_free_cells', cells: 0, units: 0 };
    // The dock button stays up while the tank shows leftover room that cannot hold a whole
    // cell, and while a paid pump already owns that room. Say which, or the click is silence.
    // audio:false — the refusal speaks on the capacity-refusal voice; the toast keeps words.
    const text = quote.reason === 'pump_owns_tank'
      ? `The pump already owns ${quote.booked} of this tank — no room to decant a cell.`
      : `The tank has ${quote.left} left — a fuel cell needs ${quote.cellUnits}.`;
    if (this.bus) {
      this.bus.emit('toast', { text, kind: 'warn', ttl: 2.8, audio: false });
      this.bus.emit('audio:cue', { id: 'service.decantRefused' });
    }
    return { ok: false, reason: 'tank_full', cells: 0, units: 0, text };
  },

  // ── tick ────────────────────────────────────────────────────────────────────────────────
  update(dt, state) {
    const s = state.stationServices;
    if (!s || !s.player || !s.player.stationId) return;   // inert off the dock path
    const player = s.player;
    const stationId = player.stationId;

    // Shipworks can activate another hull while the player stays on the same pad.
    // Work was sold for the outgoing hull; return its undelivered share before any
    // repair/fuel delta can reach the incoming one (including same-model hulls).
    this._abortForeignHullJobs(player);

    // The yard only works on a hull sitting on its pad. A saved mid-job record restores
    // undocked (the save layer clears ui.docked): the job stays PARKED at the yard until the
    // player re-docks here — it does not weld a ship nobody is holding. Same for harness docks
    // that only set the combat latch.
    const dockedHere = isProductionDocked(state)
      ? state.ui.dockedStationId === stationId
      : !!(playerEntity(state) && playerEntity(state).flags && playerEntity(state).flags.docked);
    if (!dockedHere) return;
    // A production dock freezes the world clock (ui:pausing-screen pins timeScale at 0), so this
    // tick's dt is wall-frame time. The seeded client schedule must keep arriving and departing
    // on that same wall clock — a congestion snapshot taken at the dock instant never drains
    // otherwise, and a paid job would queue forever then abort unpaid on undock. Fold the frozen
    // seconds into the yard clock; simTime + dockedElapsed is the real wall time since epoch
    // (unfrozen ticks advance simTime 1:1, frozen ticks advance dockedElapsed 1:1). A harness
    // that steps an unfrozen world keeps the pure-simTime reading: no double-advance.
    const scale = Number(state.timeScale);
    if (Number.isFinite(scale) && scale <= 0) {
      s.dockedElapsed = (Number(s.dockedElapsed) || 0) + Math.max(0, Number(dt) || 0);
    }
    const now = (Number(state.simTime) || 0) + (Number(s.dockedElapsed) || 0);
    const profile = stationServiceProfile(state, stationId);
    const sizeKey = (profile && profile.size) || 'M';
    const pads = yardPadsFor(sizeKey);
    const crews = yardCrewsFor(sizeKey);
    const rep = playerRepFor(state, profile && profile.factionId);

    // Seeded yard traffic for this station-day, plus a hauler from yesterday still
    // on the clock. The plan is a pure function of the day, so it is cached on the
    // station record rather than rebuilt per tick.
    const day = Math.floor(now / DAY_SECONDS);
    const seed = state.meta && state.meta.seed;
    const sectorId = (profile && profile.sectorId)
      || (state.world && state.world.currentSectorId) || 'sector';
    const st = s.stations[stationId] || (s.stations[stationId] = {});
    if (!st._plan || st._plan.day !== day) {
      st._plan = { day, visits: yardVisitsCovering(seed, sectorId, stationId, sizeKey, now) };
    }
    const visits = st._plan.visits;
    const reservedPad = Number.isInteger(player.padIdx) && player.padIdx >= 0 ? player.padIdx : -1;
    const occ = yardOccupancy(visits, pads, crews, now, reservedPad);

    // Pad assignment: a holding player takes the first pad no client occupies.
    if (player.padIdx < 0) {
      const taken = new Set(occ.berthed.map((v) => v.padIdx));
      let idx = -1;
      for (let i = 0; i < pads; i++) { if (!taken.has(i)) { idx = i; break; } }
      if (idx >= 0) {
        player.padIdx = idx;
        if (this.bus) this.bus.emit('station:berthAssigned', { stationId, padIdx: idx, clientId: 'player' });
      } else if (now - (player._lastHoldingEmit || -Infinity) >= PROGRESS_EMIT_S) {
        player._lastHoldingEmit = now;
        if (this.bus) {
          this.bus.emit('station:holding', {
            stationId, waitingClients: occ.waiting.length,
          });
        }
      }
    }

    // Job queue: the head job starts once the player is berthed and a crew is free. Standing
    // rep >= 100 squeezes the player in one crew over the posted limit.
    const effCrews = crews + (rep >= 100 ? 1 : 0);
    let active = player.jobs.find((j) => j.status === 'active') || null;
    if (!active && player.jobs.length && player.padIdx >= 0 && occ.busyCrews < effCrews) {
      const job = player.jobs[0];
      job.status = 'active';
      job.startedAt = now;
      // THE WORLD REMEMBERS: a strike at this berth slows the crews (1 when nothing is live).
      job.ratePerS = serviceRatePerS(job.type, this._jobPoolMax(state, job), rep) * stationYardRateMult(state, stationId);
      if (this.bus) this.bus.emit('service:started', { jobId: job.id, type: job.type, stationId });
      active = job;
    }

    if (active) {
      // Continue can park a paid job while the pilot flies and the station's strike
      // expires. Work at today's pool/standing/crew rate, rather than preserving a
      // temporary slowdown from the original booking forever. Its paid price stays fixed.
      active.ratePerS = serviceRatePerS(active.type, this._jobPoolMax(state, active), rep)
        * stationYardRateMult(state, stationId);
      active.applied = Math.min(active.total, active.applied + active.ratePerS * dt);
      this._applyJobDelta(state, active, active.applied - active.lastApplied);
      active.lastApplied = active.applied;
      if (now - (active._lastProgressEmit || -Infinity) >= PROGRESS_EMIT_S) {
        active._lastProgressEmit = now;
        if (this.bus) {
          this.bus.emit('service:progress', {
            jobId: active.id, type: active.type, stationId,
            applied: active.applied, total: active.total,
          });
          if (active.type === 'refuel' && state.fuel) {
            this.bus.emit('fuel:changed', { current: state.fuel.current, max: state.fuel.max });
          }
        }
      }
      if (active.applied >= active.total - 1e-9) {
        player.jobs.shift();
        // The work meter ran to the order, but the pool may have stopped taking it (the tank
        // topped off by another hand, a refit that shrank the pool). Paid units that never
        // landed come back — charged-but-undelivered is a leak whether the job ends or aborts.
        const settled = this._settleUndelivered(active);
        this._emitJobCompleted(state, active, now);
        if ((settled.refundCr > 0 || settled.releaseCr > 0) && this.bus) {
          const label = active.type === 'refuel' ? 'refuel' : 'repair';
          const money = settled.refundCr > 0 && settled.releaseCr > 0
            ? `${settled.refundCr} cr refunded and ${settled.releaseCr} cr of the note released`
            : settled.refundCr > 0
              ? `${settled.refundCr} cr refunded`
              : `${settled.releaseCr} cr of the note released`;
          this.bus.emit('toast', {
            text: `The ${label} took less than the paid job — ${money}.`,
            kind: 'info', ttl: 4, audio: false,
          });
        }
      }
    }

    // Materialized berth view refreshes on a 1 Hz cadence — occupancy transitions happen on
    // seeded client arrivals/departures, not per tick.
    if (now - (s._viewNextT || -Infinity) >= YARD_CHANGED_EMIT_S) {
      s._viewNextT = now;
      this._materializeStation(stationId, now, false, { pads, occ });
    }
  },

  _jobPoolMax(state, job) {
    if (job.type === 'refuel') {
      const fuel = state.fuel || {};
      return Number.isFinite(fuel.max) && fuel.max > 0 ? fuel.max : REFUEL_RATE_ANCHOR;
    }
    const e = playerEntity(state);
    const pool = e ? (Number(e.hullMax) || 0) + (Number(e.armorMax) || 0) : 0;
    return pool > 0 ? pool : REPAIR_RATE_ANCHOR;
  },

  _applyJobDelta(state, job, delta) {
    if (!(delta > 0)) return;
    if (job.type === 'refuel') {
      const fuel = state.fuel || (state.fuel = { current: 0, max: 100 });
      const before = Number(fuel.current) || 0;
      fuel.current = Math.min(fuel.max, before + delta);
      // applied counts pumped work; deliveredFuel counts what the tank actually took. The gap
      // between them is paid work nobody received — _settleUndelivered hands it back.
      job.deliveredFuel = (Number(job.deliveredFuel) || 0) + Math.max(0, fuel.current - before);
      return;
    }
    const e = playerEntity(state);
    if (!e) return;
    const shares = job.meta && job.meta.shares;
    const hullShare = shares && Number.isFinite(shares.hull) ? shares.hull : 1;
    const armorShare = shares && Number.isFinite(shares.armor) ? shares.armor : 0;
    if (hullShare > 0 && Number.isFinite(e.hullMax)) {
      const before = Number(e.hull) || 0;
      e.hull = Math.min(e.hullMax, before + delta * hullShare);
      job.deliveredHull = (Number(job.deliveredHull) || 0) + Math.max(0, e.hull - before);
    }
    if (armorShare > 0 && Number.isFinite(e.armorMax)) {
      const before = Number(e.armorHp) || 0;
      e.armorHp = Math.min(e.armorMax, before + delta * armorShare);
      job.deliveredArmor = (Number(job.deliveredArmor) || 0) + Math.max(0, e.armorHp - before);
    }
  },

  _emitJobCompleted(state, job, now) {
    if (!this.bus) return;
    if (job.type === 'repair') {
      const e = playerEntity(state);
      const meta = job.meta || {};
      this.bus.emit('service:completed', {
        jobId: job.id,
        type: 'repair',
        cost: meta.cost,
        restoredHull: job.deliveredHull || 0,
        restoredArmor: job.deliveredArmor || 0,
        ...(meta.debtCr > 0 ? { debtCr: meta.debtCr } : {}),
        hullMax: e ? e.hullMax : meta.hullMax,
        armorMax: e ? e.armorMax : meta.armorMax,
        beforeProtection: meta.beforeProtection,
        stationId: job.stationId,
        atT: now,
      });
      // audio:false — service:completed above already plays the berth's confirm chime.
      this.bus.emit('toast', { text: 'Repair complete', kind: 'success', ttl: 2, audio: false });
    } else {
      if (state.fuel) {
        this.bus.emit('fuel:changed', { current: state.fuel.current, max: state.fuel.max });
      }
      this.bus.emit('service:completed', {
        jobId: job.id,
        type: 'refuel',
        cost: job.meta && job.meta.cost,
        units: jobDeliveredUnits(job),
        stationId: job.stationId,
        atT: now,
      });
      this.bus.emit('toast', { text: 'Refuel complete', kind: 'success', ttl: 2, audio: false });
    }
  },

  /** Materialized yard view on state — surfaces read berths/occupancy straight from the bag. */
  _materializeStation(stationId, now, force, cached) {
    const s = ensureStationServicesState(this.state);
    const rec = cached && cached.occ
      ? cached
      : (() => {
        const profile = stationServiceProfile(this.state, stationId);
        const sizeKey = (profile && profile.size) || 'M';
        const day = Math.floor(now / DAY_SECONDS);
        const seed = this.state.meta && this.state.meta.seed;
        const sectorId = (profile && profile.sectorId)
          || (this.state.world && this.state.world.currentSectorId) || 'sector';
        const st = s.stations[stationId] || (s.stations[stationId] = {});
        if (!st._plan || st._plan.day !== day) {
          st._plan = { day, visits: yardVisitsCovering(seed, sectorId, stationId, sizeKey, now) };
        }
        const padsN = yardPadsFor(sizeKey);
        const docked = s.player;
        const reservedPad = docked && Number.isInteger(docked.padIdx) && docked.padIdx >= 0 ? docked.padIdx : -1;
        return { pads: padsN, occ: yardOccupancy(st._plan.visits, padsN, yardCrewsFor(sizeKey), now, reservedPad) };
      })();
    const player = s.player;
    const padsArr = [];
    for (let i = 0; i < rec.pads; i++) {
      const client = rec.occ.berthed.find((v) => v.padIdx === i);
      padsArr.push({
        occupant: client ? client.id : (player && player.padIdx === i ? 'player' : null),
        kind: client ? client.kind : (player && player.padIdx === i ? 'player' : null),
      });
    }
    const view = {
      pads: padsArr,
      busyCrews: rec.occ.busyCrews,
      waitingClients: rec.occ.waiting.length,
      updatedAt: now,
    };
    const stamp = JSON.stringify(view.pads) + '|' + view.busyCrews + '|' + view.waitingClients;
    const st = s.stations[stationId] || (s.stations[stationId] = {});
    st.pads = view.pads;
    st.busyCrews = view.busyCrews;
    st.waitingClients = view.waitingClients;
    st.updatedAt = now;
    if (force || stamp !== s._viewStamp) {
      s._viewStamp = stamp;
      if (this.bus) {
        this.bus.emit('station:yardChanged', {
          stationId,
          pads: view.pads.map((p) => ({ occupant: p.occupant, kind: p.kind })),
          busyCrews: view.busyCrews,
          waitingClients: view.waitingClients,
          queueLen: player && Array.isArray(player.jobs) ? player.jobs.length : 0,
        });
      }
    }
  },

  // ── persistence — the player block survives a save; client traffic is re-derived ──────────
  serialize() {
    const s = this.state.stationServices;
    if (!s) return {};
    const dockedElapsed = Number(s.dockedElapsed) || 0;
    if (!s.player) return { dockedElapsed };
    return {
      seq: s.seq,
      dockedElapsed,
      player: {
        stationId: s.player.stationId,
        padIdx: s.player.padIdx,
        dockedAt: s.player.dockedAt,
        jobs: s.player.jobs.map((j) => ({
          id: j.id, type: j.type, stationId: j.stationId,
          total: j.total, applied: j.applied, lastApplied: j.lastApplied,
          status: j.status, queuedAt: j.queuedAt, startedAt: j.startedAt,
          ratePerS: j.ratePerS, meta: j.meta && typeof j.meta === 'object' ? j.meta : {},
          hullIndex: j._ownedHull && Array.isArray(this.state.player?.ownedShips)
            ? this.state.player.ownedShips.indexOf(j._ownedHull) : j.hullIndex,
          hullDefId: j.hullDefId || null,
          ...(j.type === 'repair' ? { deliveredHull: j.deliveredHull || 0, deliveredArmor: j.deliveredArmor || 0 } : {}),
          ...(j.type === 'refuel' ? { deliveredFuel: Number(j.deliveredFuel) || 0 } : {}),
        })),
      },
    };
  },

  deserialize(data) {
    const s = ensureStationServicesState(this.state);
    // Continue replaces this yard's clock. A legacy save predates dockedElapsed and
    // starts at its own sim time; it must not inherit seconds from the later session.
    s.dockedElapsed = Number.isFinite(data && data.dockedElapsed)
      ? Math.max(0, Number(data.dockedElapsed)) : 0;
    // The view cadence belongs to the discarded session too. A future refresh deadline
    // would hide all seeded client arrivals until an earlier save catches back up.
    delete s._viewNextT;
    s._viewStamp = null;
    if (!data || typeof data !== 'object' || !data.player) {
      s.player = null;
      s.stations = {};
      s._departedLatch = false;
      return;
    }
    const p = data.player;
    s.seq = Number.isFinite(data.seq) ? data.seq : 0;
    s.player = {
      stationId: typeof p.stationId === 'string' ? p.stationId : null,
      padIdx: Number.isFinite(p.padIdx) ? p.padIdx : -1,
      dockedAt: Number(p.dockedAt) || 0,
      jobs: Array.isArray(p.jobs) ? p.jobs.map((j) => ({
        id: String(j.id || `job:${p.stationId}:r${++s.seq}`),
        type: j.type === 'refuel' ? 'refuel' : 'repair',
        stationId: typeof j.stationId === 'string' ? j.stationId : p.stationId,
        total: Math.max(0, Number(j.total) || 0),
        applied: Math.max(0, Number(j.applied) || 0),
        lastApplied: Math.max(0, Number(j.lastApplied) || 0),
        status: j.status === 'active' ? 'active' : 'queued',
        queuedAt: Number(j.queuedAt) || 0,
        startedAt: Number.isFinite(j.startedAt) ? j.startedAt : null,
        ratePerS: Math.max(0, Number(j.ratePerS) || 0),
        meta: j.meta && typeof j.meta === 'object' ? j.meta : {},
        hullIndex: Number.isInteger(j.hullIndex) ? j.hullIndex : null,
        hullDefId: typeof j.hullDefId === 'string' ? j.hullDefId : null,
        _ownedHull: Number.isInteger(j.hullIndex) && Array.isArray(this.state.player?.ownedShips)
          ? this.state.player.ownedShips[j.hullIndex] || null : null,
        ...(j.type === 'repair' ? {
          deliveredHull: Math.max(0, Number(j.deliveredHull ?? ((Number(j.applied) || 0) * (j.meta?.shares?.hull ?? 1))) || 0),
          deliveredArmor: Math.max(0, Number(j.deliveredArmor ?? ((Number(j.applied) || 0) * (j.meta?.shares?.armor ?? 0))) || 0),
        } : {}),
        // A pre-counter save holds no deliveredFuel: read applied (the proxy the job was billed
        // under) so a mid-job restore neither double-refunds nor evaporates delivered fuel.
        ...(j.type === 'refuel' ? {
          deliveredFuel: Math.max(0, Number(j.deliveredFuel ?? j.applied) || 0),
        } : {}),
      })) : [],
      _lastHoldingEmit: -Infinity,
    };
    if (!s.player.stationId) s.player = null;
    s.stations = {};
    s._viewStamp = null;
    s._departedLatch = false;      // a restore opens a fresh berth session, not an undock fade
  },

  destroy() {
    if (this.bus && this.bus.off) {
      if (this._onDocked) this.bus.off('dock:docked', this._onDocked);
      if (this._onUndocked) this.bus.off('dock:undocked', this._onUndocked);
      if (this._onExit) this.bus.off('sector:exit', this._onExit);
      if (this._onRestoring) this.bus.off('save:restoring', this._onRestoring);
      if (this._onHullChanged) this.bus.off('ship:statsChanged', this._onHullChanged);
      if (this._onDecantRequest) this.bus.off('service:decantRequest', this._onDecantRequest);
    }
    this._onDocked = this._onUndocked = this._onExit = this._onRestoring = this._onHullChanged = this._onDecantRequest = null;
  },
};

export default stationServices;
