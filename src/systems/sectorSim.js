// sectorSim — runtime adapter for the deterministic offscreen world field.
//
// The simulation kernel lives in dangerModel.js and is pure/headless. This file owns only
// state.sectorSim, translates authored/runtime state into kernel inputs, and projects model outputs
// through sanctioned contracts:
//   • danger -> effectiveSectorFor()/effectiveDangerFor() -> world spawns + automation risk
//   • price pressure -> economy:applyTradePressure intents
//   • influence -> factions.addOffscreenTension() -> existing territory-flip single writer
//   • transit exposure -> projectile:hit intent -> combat remains the sole health writer
//   • embodiment recipes -> sectorsim:embodiment intents for world C2 rematerialize (no live entities)
//
// No agent population is simulated. Complexity is O((V + E) * factions) per coarse field step.
import { SECTORS, SECTOR_BY_ID, SORTED_SECTOR_IDS, dangerIndex, dangerTier } from '../data/sectors.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { replayWorldConsequences } from '../story/endings/worldAfter.js';
import { FACTION_META, FACTION_BY_ID } from '../data/factions.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { dedupError } from '../core/warnDedup.js';
import {
  SECTOR_FIELD_VERSION,
  buildSectorGraph,
  createSectorField,
  stepSectorField,
  readSectorField,
  sectorFieldDigest,
} from './dangerModel.js';
import {
  EMBODIMENT_SCHEMA_ID,
  projectFieldEmbodiment,
  projectSectorEmbodiment,
  filterNewEmbodimentIntents,
  mergeAppliedIntentIds,
  isFullFieldSectorList,
  nextEmbodimentAuditDigests,
} from '../sim/sector/embodiment.js';
import {
  pressureShareRecipe,
  abstractBaselineVolume,
  liveVolumeForSector,
  scaleVolume,
  FREIGHT_CAUSE,
} from '../economy/freightCausality.js';
import { volatileClassOf } from '../data/commodityVolatileClasses.js';
import { oreTableForAsteroidType, oreTableByWeight } from '../data/mining.js';
import { readRecentImpulseProvenance } from '../combat/impulseKernel.js';

const FACTION_IDS = FACTION_META.map((f) => f.id).sort();
const STATION_TO_SECTOR = new Map();
for (const sector of SECTORS) for (const station of (sector.stations || [])) STATION_TO_SECTOR.set(station.id, sector.id);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const DAY_SECONDS = 600;                 // core time contract
const MODEL_STEP_SECONDS = 60;           // accumulate at 60 Hz; integrate the graph once per sim-minute
const MARKET_CADENCE_DAYS = 0.25;        // stock intents are batched; no event-bus spray every frame
const RISK_CADENCE_DAYS = 1;
const OFFLINE_CAP_SEC = 14400;
const OFFLINE_EFF = 0.6;
/** Max simulated days a single offline catch-up may integrate (cap wall→days mapping). */
const OFFLINE_CAP_DAYS = Math.max(1, Math.floor((OFFLINE_CAP_SEC * OFFLINE_EFF) / DAY_SECONDS));
const SECURITY_MIN = 0.02, SECURITY_MAX = 0.99;
const DENSITY_MIN = 0, DENSITY_MAX = 0.80;
const MAX_IMPULSES = 256;
// One field impulse may not move danger by more than this. Mining noise and every other
// caller share the clamp in injectImpulse — a louder ask is cut down, never stored raw.
export const SECTOR_IMPULSE_DANGER_CAP = 0.35;
const MAX_INTEL_ALERTS = 3;
const MAX_APPLIED_EMBODIMENT_IDS = 4096;

// Lane attrition — real freight outcomes become field impulses (see _onFreightLoss/_onFreightSpill).
// Sized so ONE hauler death is a blip the kernel decays (~0.24/day price decay), while sustained
// predation over a day pushes a lane past route_scarcity (0.12) and toward the scarcity-contract
// threshold (0.25) — the "strangle a supply line" read the board can then act on.
const FREIGHT_LOSS_PRESSURE_BASE = 0.018;   // pricePressure floor for any manifested shipment lost
const FREIGHT_LOSS_PRESSURE_PER_UNIT = 0.0012;
const FREIGHT_LOSS_PRESSURE_MAX = 0.06;
const FREIGHT_LOSS_DANGER_BASE = 0.012;     // a hull died on the lane
const FREIGHT_LOSS_DANGER_PER_UNIT = 0.0003;
const FREIGHT_LOSS_DANGER_MAX = 0.028;
const FREIGHT_EMPTY_LOSS_DANGER = 0.02;     // law hull / empty manifest: violence, not scarcity
const FREIGHT_SPILL_DANGER_BASE = 0.007;    // cargo dumped under fire — the lane is being worked
const FREIGHT_SPILL_DANGER_PER_UNIT = 0.0002;
const FREIGHT_SPILL_DANGER_MAX = 0.018;
const FREIGHT_VOLATILE_DANGER_MULT = 1.6;   // volatile freight burning/loose on a lane is worse
// §15.6 C6 — a berth with a hull through its ring. Small: the fine and the outage are the
// player's bill; this is the lane noticing.
const DOCK_SLAM_DANGER = 0.02;
const DOCK_SLAM_PRESSURE = 0.02;
const DOCK_SLAM_INFLUENCE = -0.01;
// §15.6 C8 — ore flood. One shattered rock's loose fragments depress the local price of that ore:
// a 10 u rock dips -0.07 (visible on the chart), a 25 u rock crosses route_surplus (-0.12) so the
// board posts a surplus haul-out, a 60 u rich seam saturates at -0.25. Decays under the kernel.
export const ORE_FLOOD_PRESSURE_BASE = 0.03;
export const ORE_FLOOD_PRESSURE_PER_U = 0.004;
export const ORE_FLOOD_PRESSURE_MAX = 0.25;
export const ORE_FLOOD_MIN_U = 2;              // dust is not a flood
const STATION_GOODS = Object.freeze({
  refinery: ['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_fuel_cells'],
  mine: ['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_scrap_metal'],
  mining: ['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_scrap_metal'],
  trade_hub: ['cmdty_food', 'cmdty_fuel_cells', 'cmdty_scrap_metal'],
  fab: ['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_scrap_metal'],
  shipyard: ['cmdty_ore_iron', 'cmdty_fuel_cells', 'cmdty_scrap_metal'],
  blackmarket: ['cmdty_fuel_cells', 'cmdty_scrap_metal', 'cmdty_food'],
  research: ['cmdty_fuel_cells', 'cmdty_ore_copper', 'cmdty_food'],
  station: ['cmdty_food', 'cmdty_fuel_cells', 'cmdty_scrap_metal'],
});
const DEFAULT_GOODS = ['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_food', 'cmdty_fuel_cells', 'cmdty_scrap_metal'];

export const sectorSim = {
  name: 'sectorSim',
  saveSnapshotOwned: true,

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._graph = buildSectorGraph(SECTORS);
    this._diagAccum = 0;

    this._ensureState();
    this._initRng();
    this._ensureField();

    // Runtime integration is driven by the existing fixed-step registry. The per-frame hook only
    // accumulates elapsed simulated time; graph work occurs at MODEL_STEP_SECONDS boundaries.
    this.bus.on('day:tick', (p) => this._guard('day:tick', () => this._onDayTick(p)));
    this.bus.on('sector:exit', (p) => this._guard('sector:exit', () => this._onSectorExit(p)));
    this.bus.on('sector:enter', (p) => this._guard('sector:enter', () => this._onSectorEnter(p)));
    // F2: offline catch-up must not advance from wall-clock. save:loaded only runs
    // catch-up when an explicit offline elapsed was injected into meta (sim-authored).
    this.bus.on('save:loaded', () => this._guard('save:loaded', () => this.runOfflineCatchup()));
    this.bus.on('game:started', () => this._guard('game:started', () => this._seedCurrentSector()));

    // Event-to-field boundary. These are impulses, not random walks: player/NPC outcomes become
    // bounded sources which then diffuse/decay under the same deterministic kernel.
    this.bus.on('sectorsim:impulse', (p) => this.injectImpulse(p));
    this.bus.on('postEndingReplay:cycleCompleted', () => {
      const field = this._ensureField();
      this._projectLegacyDrift(field);
    });
    this.bus.on('economy:tradeCompleted', (p) => this._onTradeCompleted(p));
    this.bus.on('interdiction:triggered', (p) => this.injectImpulse({
      kind: 'interdiction', sectorId: p && p.sectorId, danger: 0.035,
    }));
    this.bus.on('entity:killed', (p) => this._onEntityKilled(p));
    this.bus.on('conflict:flip', (p) => this._onConflictFlip(p));
    // Freight attrition: manifested shipments dying or dumping cargo mark the lane they died on.
    // The emitters (traffic, encounterDirector, claims convoys) already book destination stock and
    // news; this is the route-level half — the field that drives sectorSignalFor, field-born
    // contracts, demand prose, and intel thresholds.
    this.bus.on('freight:loss', (p) => this._guard('freight:loss', () => this._onFreightLoss(p)));
    this.bus.on('freight:cargoSpilled', (p) => this._guard('freight:cargoSpilled', () => this._onFreightSpill(p)));
    // §15.6 C6 — a hull put through a berth's ring (economy's station:slammed receipt) marks the
    // sector: a station that cannot weld for ten minutes and had its ring cleared is a place where
    // traffic hesitates and prices firm up a little.
    this.bus.on('station:slammed', (p) => this._guard('station:slammed', () => this._onStationSlammed(p)));
    // §15.6 C8 — a shattered rock floods the lane with loose ore. environmentMaterials emits
    // environment:fractured when an impact or heat reaction bursts a rock into ore-bearing
    // fragments; that ore is suddenly on the market's doorstep, so local pressure goes negative
    // (the kernel's route_surplus band: prices dip, the board posts a haul-out, haulers come).
    this.bus.on('environment:fractured', (p) => this._guard('environment:fractured', () => this._onEnvironmentFractured(p)));

    // Transit consequence path: sectorSim computes exposure; combat applies damage through its
    // existing single-writer pipeline. Speed lowers incident probability; armor/hull absorb impact.
    this.bus.on('jump:start', (p) => this._onJumpStart(p));
    this.bus.on('jump:arrive', (p) => this._onJumpArrive(p));

    this._installDiagnostics();
  },

  update(dt, state) {
    if (state) this.state = state;
    try {
      const ss = this._ensureState();
      const simT = Number(this.state.simTime) || 0;
      const elapsed = simT - (Number(ss.meta.lastTickSimT) || 0);
      if (elapsed >= MODEL_STEP_SECONDS) {
        this._advanceModel(elapsed / DAY_SECONDS, 'fixed_step');
        ss.meta.lastTickSimT = simT;
      }

      this._diagAccum += Math.max(0, Number(dt) || 0);
      if (this._diagAccum >= 1) {
        this._diagAccum = 0;
        this._refreshDiagnostics();
      }
    } catch (err) {
      dedupError('sectorSim/update', '[sectorSim] update', err);
    }
  },

  // ------------------------------------------------------------------------------------------
  // Determinism + owned state.
  // ------------------------------------------------------------------------------------------

  _ensureState() {
    const state = this.state;
    if (!state.sectorSim || typeof state.sectorSim !== 'object') state.sectorSim = {};
    const ss = state.sectorSim;
    if (!ss.sectors || typeof ss.sectors !== 'object') ss.sectors = {};
    if (!Array.isArray(ss.impulses)) ss.impulses = [];
    if (!ss.meta || typeof ss.meta !== 'object') ss.meta = {};
    const m = ss.meta;
    if (!Number.isFinite(m.rngSeed)) m.rngSeed = 0;
    if (!Number.isFinite(m.lastTickSimT)) m.lastTickSimT = 0;
    // F2: lastWallT is legacy/non-authoritative; keep zeroed for save compat only.
    if (!Number.isFinite(m.lastWallT)) m.lastWallT = 0;
    if (!Number.isFinite(m.lastCatchupSimT)) m.lastCatchupSimT = 0;
    if (m.pendingOfflineElapsedSec !== null && !Number.isFinite(m.pendingOfflineElapsedSec)) {
      m.pendingOfflineElapsedSec = null;
    }
    if (!Array.isArray(m.lossLog)) m.lossLog = [];
    if (!Number.isFinite(m.nextImpulseSeq)) m.nextImpulseSeq = 1;
    if (!Number.isFinite(m.transitCounter)) m.transitCounter = 0;
    if (!Number.isFinite(m.marketAccumulatorDays)) m.marketAccumulatorDays = 0;
    if (!Number.isFinite(m.riskAccumulatorDays)) m.riskAccumulatorDays = 0;
    if (!Number.isFinite(m.modelVersion)) m.modelVersion = SECTOR_FIELD_VERSION;
    if (!m.lastIntel || typeof m.lastIntel !== 'object') m.lastIntel = {};
    // Embodiment idempotency bag: tracks which recipe intentIds were already emitted for the
    // current field epoch quantum so continuous enter / re-project never double-applies.
    if (!ss.embodiment || typeof ss.embodiment !== 'object') ss.embodiment = {};
    const emb = ss.embodiment;
    if (!Number.isFinite(emb.epochKey)) emb.epochKey = -1;
    if (!Array.isArray(emb.appliedIds)) emb.appliedIds = [];
    // lastDigest = last full-field canonical embodiment digest (audit continuity).
    // lastSubsetDigest = last continuous-enter / partial projection digest only.
    if (!Number.isFinite(emb.lastDigest)) emb.lastDigest = 0;
    if (!Number.isFinite(emb.lastSubsetDigest)) emb.lastSubsetDigest = 0;
    if (!Number.isFinite(emb.lastEmitSimT)) emb.lastEmitSimT = 0;
    return ss;
  },

  _initRng() {
    const ss = this._ensureState();
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    const h = hash32(seed, 'sectorSim') >>> 0;
    ss.meta.rngSeed = h;
    this.rng = mulberry32(h);
  },

  _sectorStream(sectorId, counter) {
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    return mulberry32(hash32(seed, sectorId, 'sectorSim', counter) >>> 0);
  },

  _rng() {
    if (!this.rng) this._initRng();
    return this.rng();
  },

  _graphFor() {
    if (!this._graph) this._graph = buildSectorGraph(SECTORS);
    return this._graph;
  },

  _ownerBySector() {
    const out = Object.create(null);
    const runtime = this.state.world && this.state.world.sectors;
    for (const sec of SECTORS) out[sec.id] = (runtime && runtime[sec.id] && runtime[sec.id].owner) || sec.factionId;
    return out;
  },

  _factionPower() {
    const out = Object.create(null);
    const factions = this.state.factions || {};
    for (const id of FACTION_IDS) out[id] = factions[id] && Number.isFinite(factions[id].power) ? factions[id].power : 10;
    return out;
  },

  _ensureField() {
    const ss = this._ensureState();
    if (!ss.field || !ss.field.nodes) {
      ss.field = createSectorField({
        graph: this._graphFor(), factionMeta: FACTION_META,
        ownerBySector: this._ownerBySector(), seed: (this.state.meta && this.state.meta.seed) || 1,
      });
      // Migration bridge: old saves stored only security/density drift. Preserve their danger as the
      // initial condition instead of silently resetting the world.
      for (const id of Object.keys(ss.sectors)) {
        const rec = ss.sectors[id];
        const base = SECTOR_BY_ID.get(id);
        const node = ss.field.nodes[id];
        if (base && node && rec && rec.drift) {
          node.danger = dangerIndex({ ...base, security: rec.drift.security, enemyDensity: rec.drift.enemyDensity });
        }
      }
    }
    this._applyReplayConsequences(ss.field);
    return ss.field;
  },

  _applyReplayConsequences(field) {
    // Permanent signed bounds, applied by the existing danger writer. Never accumulate a new
    // impulse each day: protection remains protection and a black channel remains dangerous.
    for (const row of replayWorldConsequences(this.state)) {
      const node = field?.nodes?.[row.sectorId];
      const base = SECTOR_BY_ID.get(row.sectorId);
      if (!node || !base) continue;
      const target = clamp(dangerIndex(base) + row.danger, 0, 1);
      node.danger = row.danger >= 0 ? Math.max(node.danger, target) : Math.min(node.danger, target);
      node.pricePressure = row.pricePressure >= 0
        ? Math.max(node.pricePressure, row.pricePressure) : Math.min(node.pricePressure, row.pricePressure);
      node.driver = { ...node.driver, danger: 'post_ending_route', pricePressure: 'post_ending_route' };
    }
  },

  _sectorRec(sectorId) {
    const ss = this._ensureState();
    let rec = ss.sectors[sectorId];
    if (!rec) {
      rec = { drift: null, lastEnterSimT: this.state.simTime || 0, lastDay: 0 };
      ss.sectors[sectorId] = rec;
    }
    return rec;
  },

  // ------------------------------------------------------------------------------------------
  // Pure-kernel integration and consequence projection.
  // ------------------------------------------------------------------------------------------

  _onDayTick(p) {
    if (!this.state || !this.state.world) return;
    const ss = this._ensureState();
    const simT = Number(this.state.simTime) || 0;
    const sinceLast = Math.max(0, simT - (Number(ss.meta.lastTickSimT) || 0));
    // `days` in the payload is the absolute calendar index, never a delta — only `elapsed`
    // carries the advance, so it is the sole fallback before the default.
    const payloadDays = p && Number.isFinite(p.elapsed) ? p.elapsed : 1;
    const days = sinceLast > 1e-6 ? sinceLast / DAY_SECONDS : Math.max(0, payloadDays);
    const result = this._advanceModel(days, 'day_tick');
    ss.meta.lastTickSimT = sinceLast > 1e-6 ? simT : (Number(ss.meta.lastTickSimT) || 0) + days * DAY_SECONDS;
    this.bus.emit('sectorsim:tick', {
      days,
      sectorsTicked: SECTORS.length,
      losses: result.losses,
      dayCounter: Math.floor((ss.field && ss.field.epochDays) || 0),
      digest: ss.meta.lastDigest || 0,
    });
  },

  _advanceModel(days, source) {
    days = Math.max(0, Number(days) || 0);
    const ss = this._ensureState();
    const before = this._ensureField();
    if (!(days > 0) && ss.impulses.length === 0) return { losses: 0, alerts: 0 };

    const pending = ss.impulses.slice();
    const next = stepSectorField({
      graph: this._graphFor(),
      field: before,
      factionMeta: FACTION_META,
      ownerBySector: this._ownerBySector(),
      factionPower: this._factionPower(),
      impulses: pending,
      seed: (this.state.meta && this.state.meta.seed) || 1,
      dtDays: days,
    });

    // Commit only after the pure step succeeds. An exception never consumes queued world events.
    this._applyReplayConsequences(next);
    ss.field = next;
    if (pending.length) ss.impulses.splice(0, pending.length);
    ss.meta.modelVersion = SECTOR_FIELD_VERSION;
    ss.meta.lastDigest = sectorFieldDigest(next);
    this._projectLegacyDrift(next);

    ss.meta.marketAccumulatorDays += days;
    const marketQuanta = Math.floor((ss.meta.marketAccumulatorDays + 1e-9) / MARKET_CADENCE_DAYS);
    if (marketQuanta > 0) {
      const marketDays = marketQuanta * MARKET_CADENCE_DAYS;
      ss.meta.marketAccumulatorDays -= marketDays;
      this._emitEconomyPressure(marketDays);
    }

    let losses = 0, alerts = 0;
    ss.meta.riskAccumulatorDays += days;
    const riskDays = Math.floor((ss.meta.riskAccumulatorDays + 1e-9) / RISK_CADENCE_DAYS);
    if (riskDays > 0) {
      ss.meta.riskAccumulatorDays -= riskDays * RISK_CADENCE_DAYS;
      losses = this._rollAssetLosses(riskDays);
      this._injectConflictTension(riskDays);
      alerts = this._emitStrategicIntel(before, next, riskDays);
    }

    // Scalar→record recipes for all stable sectors (idempotent by intentId + epoch quantum).
    const emb = this._projectAndEmitEmbodiment({ source, sectorIds: null });

    this.bus.emit('sectorsim:fieldAdvanced', {
      source, days, epochDays: next.epochDays, digest: ss.meta.lastDigest,
      impulseCount: pending.length, losses, alerts,
      embodimentCount: emb.emitted,
      embodimentDigest: emb.digest,
    });
    return { losses, alerts, embodiment: emb };
  },

  _projectLegacyDrift(field) {
    const currentId = this.state.world && this.state.world.currentSectorId;
    for (const sec of SECTORS) {
      if (sec.id === currentId) continue; // compatibility: current live sector is not rewritten by the offscreen overlay
      const node = field.nodes[sec.id];
      if (!node) continue;
      const rec = this._sectorRec(sec.id);
      rec.drift = projectNodeToSector(sec, node);
      rec.lastDay = Math.floor(field.epochDays || 0);
      rec.lastModelEpoch = field.epochDays || 0;
    }
  },

  _emitEconomyPressure(days) {
    const field = this._ensureField();
    for (const sec of SECTORS) {
      const node = field.nodes[sec.id];
      if (!node || !sec.stations || !sec.stations.length) continue;
      // Positive pricePressure means scarcity. Danger adds a smaller transport-loss term, so a Reach
      // spike can propagate into prices even before local stocks visibly collapse.
      const lanePressure = clamp(node.pricePressure + (node.danger - dangerIndex(sec)) * 0.18 + (node.danger - 0.45) * 0.035, -1, 1);
      if (Math.abs(lanePressure) < 0.002) continue;

      // ECON-P2 conservation: live freighter volume + abstract pressure ≤ old abstract baseline.
      // Live traffic only exists in the current sector; offscreen sectors keep full abstract share.
      const liveVol = liveVolumeForSector(this.state, sec.id);

      for (const station of sec.stations) {
        if (!station || !station.id) continue;
        const goods = STATION_GOODS[station.type] || DEFAULT_GOODS;
        const baseline = abstractBaselineVolume({
          lanePressure,
          days,
          goodsCount: goods.length,
        });
        if (baseline <= 0) continue;
        const recipe = pressureShareRecipe({
          baselineVolume: baseline,
          liveVolume: liveVol,
        });
        if (recipe.abstractShare <= 0 || recipe.abstractScale <= 0) continue;

        const sign = lanePressure > 0 ? -1 : 1; // economy vol<0 drains stock -> price rises
        // Old per-good share, then scale by abstractScale so sum(|vol|) == abstractShare (± rounding).
        const rawShare = Math.max(1, Math.round((Math.round(Math.abs(lanePressure) * 72 * days)) / goods.length));
        for (let i = 0; i < goods.length; i++) {
          const vol = scaleVolume(sign * rawShare, recipe.abstractScale);
          if (vol === 0) continue;
          this.bus.emit('economy:applyTradePressure', {
            stationId: station.id,
            good: goods[i],
            vol,
            sectorId: sec.id,
            source: recipe.liveShare > 0 ? FREIGHT_CAUSE.PRESSURE_SHARE : FREIGHT_CAUSE.ABSTRACT_LANE,
            cause: recipe.cause,
            pressure: lanePressure,
            pressureShare: {
              baselineVolume: recipe.baselineVolume,
              liveShare: recipe.liveShare,
              abstractShare: recipe.abstractShare,
              abstractScale: recipe.abstractScale,
            },
          });
        }
      }
    }
  },

  _rollAssetLosses(days) {
    const auto = this.registry && this.registry.get && this.registry.get('automation');
    if (!auto || typeof auto.offscreenRiskPass !== 'function') return 0;
    try {
      return auto.offscreenRiskPass(days, (sectorId) => this.effectiveDanger(sectorId)) || 0;
    } catch (err) {
      dedupError('sectorSim/offscreenRiskPass', '[sectorSim] offscreenRiskPass', err);
      return 0;
    }
  },

  _injectConflictTension(days) {
    const factions = this.registry && this.registry.get && this.registry.get('factions');
    if (!factions || typeof factions.addOffscreenTension !== 'function' || typeof factions.contestedSectorFor !== 'function') return;
    try {
      // One signal build per contested sector per pass: nothing mutates the
      // sector field during this synchronous loop, so reuse is exact.
      const signalBySector = new Map();
      for (let i = 0; i < FACTION_IDS.length; i++) {
        for (let j = i + 1; j < FACTION_IDS.length; j++) {
          const a = FACTION_IDS[i], b = FACTION_IDS[j];
          const pairKey = `${a}:${b}`;
          const sectorId = factions.contestedSectorFor(pairKey);
          if (!sectorId) continue;
          let signal = signalBySector.get(sectorId);
          if (signal === undefined) {
            signal = this.signal(sectorId);
            signalBySector.set(sectorId, signal);
          }
          if (!signal) continue;
          const ia = signal.influence[a] || 0, ib = signal.influence[b] || 0;
          const presence = clamp(ia + ib, 0, 1);
          const parity = presence > 1e-6 ? 1 - Math.abs(ia - ib) / presence : 0;
          const contest = presence * parity;
          const pa = (this.state.factions[a] && this.state.factions[a].power) || 0;
          const pb = (this.state.factions[b] && this.state.factions[b].power) || 0;
          const powerImbalance = Math.min(1, Math.abs(pa - pb) / 30);
          const tension = days * (0.20 + signal.danger * 1.55 + contest * 2.10 + powerImbalance * 0.35);
          if (tension > 0.01) factions.addOffscreenTension(pairKey, tension, 'sector_field');
        }
      }
    } catch (err) {
      dedupError('sectorSim/injectConflictTension', '[sectorSim] injectConflictTension', err);
    }
  },

  _emitStrategicIntel(before, after, days) {
    const candidates = [];
    for (const sec of SECTORS) {
      const oldNode = before && before.nodes && before.nodes[sec.id];
      const newNode = after && after.nodes && after.nodes[sec.id];
      if (!newNode) continue;
      const oldDangerBand = oldNode ? Math.floor(oldNode.danger * 5) : -1;
      const newDangerBand = Math.floor(newNode.danger * 5);
      const oldMarketBand = oldNode ? pressureBand(oldNode.pricePressure) : 0;
      const newMarketBand = pressureBand(newNode.pricePressure);
      const factionChanged = !!oldNode && oldNode.dominantFactionId !== newNode.dominantFactionId;
      if (oldDangerBand === newDangerBand && oldMarketBand === newMarketBand && !factionChanged) continue;
      const severity = Math.abs(newDangerBand - oldDangerBand) * 2
        + Math.abs(newMarketBand - oldMarketBand)
        + (factionChanged ? 3 : 0);
      candidates.push({ sectorId: sec.id, severity });
    }
    candidates.sort((a, b) => (b.severity - a.severity) || a.sectorId.localeCompare(b.sectorId));
    const emit = candidates.slice(0, MAX_INTEL_ALERTS);
    for (const item of emit) this._emitIntel(item.sectorId, 'threshold_crossing', days);
    return emit.length;
  },

  // ------------------------------------------------------------------------------------------
  // Field impulses: real outcomes become deterministic sources, then flow over the graph.
  // ------------------------------------------------------------------------------------------

  injectImpulse(raw) {
    if (!raw || !raw.sectorId || !SECTOR_BY_ID.has(raw.sectorId)) return false;
    const ss = this._ensureState();
    const impulse = {
      seq: ss.meta.nextImpulseSeq++,
      kind: String(raw.kind || 'external'),
      sectorId: raw.sectorId,
      danger: clamp(Number(raw.danger) || 0, -SECTOR_IMPULSE_DANGER_CAP, SECTOR_IMPULSE_DANGER_CAP),
      pricePressure: clamp(Number(raw.pricePressure) || 0, -0.60, 0.60),
    };
    if (raw.influence && typeof raw.influence === 'object') {
      impulse.influence = {};
      for (const fid of FACTION_IDS) if (Number(raw.influence[fid])) impulse.influence[fid] = clamp(Number(raw.influence[fid]), -0.60, 0.60);
    } else if (raw.factionId && FACTION_BY_ID.has(raw.factionId)) {
      impulse.factionId = raw.factionId;
      impulse.influenceDelta = clamp(Number(raw.influenceDelta) || 0, -0.60, 0.60);
    }
    ss.impulses.push(impulse);
    if (ss.impulses.length > MAX_IMPULSES) ss.impulses.splice(0, ss.impulses.length - MAX_IMPULSES);
    return true;
  },

  _onTradeCompleted(p) {
    if (!p || !p.stationId) return;
    const sectorId = STATION_TO_SECTOR.get(p.stationId);
    if (!sectorId) return;
    const side = p.side === 'sell' ? -1 : 1; // player buy drains stock -> scarcity
    const magnitude = clamp(0.008 + Math.log1p(Math.abs(Number(p.total) || Number(p.qty) || 0)) / 180, 0.008, 0.10);
    this.injectImpulse({ kind: 'trade', sectorId, pricePressure: side * magnitude });
  },

  _onEntityKilled(p) {
    // The aggregate model does not replay every NPC skirmish. It records player-caused outcomes as
    // bounded field impulses, so clearing pirates or destroying infrastructure survives sector unload.
    if (!p || p.killerId !== this.state.playerId) return;
    const sectorId = p.sectorId || (this.state.world && this.state.world.currentSectorId);
    if (!sectorId) return;
    const influence = {};
    if (p.factionId && FACTION_BY_ID.has(p.factionId)) {
      influence[p.factionId] = p.type === 'station' ? -0.16 : -0.012;
    }
    if (p.type === 'station') {
      // A pirate base dying is not infrastructure loss: the pocket it raided from loses
      // danger and the outfit loses a foothold. base_destroyed is the classified kind.
      if (p.baseKind === 'pirate_base') {
        this.injectImpulse({ kind: 'base_destroyed', sectorId, danger: -0.05, influence });
      } else {
        this.injectImpulse({ kind: 'infrastructure_loss', sectorId, danger: 0.11, pricePressure: 0.055, influence });
      }
    } else if (p.factionLawful) {
      this.injectImpulse({ kind: 'lawful_kill', sectorId, danger: 0.022, pricePressure: 0.006, influence });
    } else {
      this.injectImpulse({ kind: 'hostile_kill', sectorId, danger: -0.012, influence });
    }
  },

  _onConflictFlip(p) {
    if (!p || !p.sectorId || !p.newOwner) return;
    this.injectImpulse({
      kind: 'territory_flip', sectorId: p.sectorId,
      danger: 0.08, pricePressure: 0.04,
      factionId: p.newOwner, influenceDelta: 0.34,
    });
  },

  /**
   * A manifested shipment died on a lane (traffic kill, encounter convoy loss, claim convoy).
   * The emitters already book the destination's stock drain and the headline; this is the missing
   * route-level half — the sector where the freight died carries a bounded scarcity + danger mark,
   * so sustained predation reads as route_scarcity downstream (contracts, demand prose, intel).
   * Scales with the lost volume; volatile freight dying marks the lane as more dangerous.
   */
  _onFreightLoss(p) {
    if (!p || typeof p !== 'object') return false;
    const sectorId = (typeof p.sectorId === 'string' && p.sectorId)
      || STATION_TO_SECTOR.get(p.stationId)
      || (this.state.world && this.state.world.currentSectorId)
      || null;
    if (!sectorId || !SECTOR_BY_ID.has(sectorId)) return false;
    const qty = Math.max(0, Math.round(Number(p.totalQty) || 0));
    if (!(qty > 0)) {
      // No sellable freight aboard (law hull / empty manifest): still violence on the lane, but
      // there is no lost shipment to price. Annotate through the shipped lawful_kill semantics.
      return this.injectImpulse({ kind: 'lawful_kill', sectorId, danger: FREIGHT_EMPTY_LOSS_DANGER });
    }
    const volatileKlass = volatileClassOf(p.primaryCommodityId || p.commodityId);
    const pricePressure = clamp(
      FREIGHT_LOSS_PRESSURE_BASE + qty * FREIGHT_LOSS_PRESSURE_PER_UNIT,
      FREIGHT_LOSS_PRESSURE_BASE,
      FREIGHT_LOSS_PRESSURE_MAX,
    );
    const danger = clamp(
      (FREIGHT_LOSS_DANGER_BASE + qty * FREIGHT_LOSS_DANGER_PER_UNIT)
        * (volatileKlass ? FREIGHT_VOLATILE_DANGER_MULT : 1),
      FREIGHT_LOSS_DANGER_BASE,
      FREIGHT_LOSS_DANGER_MAX,
    );
    return this.injectImpulse({ kind: 'freight_loss', sectorId, danger, pricePressure });
  },

  /**
   * Cargo dumped loose under fire is the lane being worked — even though the pods are recoverable
   * and may still be scooped and sold. Danger marks the violence; the price axis stays honest
   * through freight:loss (goods actually destroyed) and the reduced manifest's smaller arrival,
   * never through a spill that can still be recovered.
   */
  _onFreightSpill(p) {
    if (!p || typeof p !== 'object') return false;
    // Spills are live-sector events: ambient traffic and running encounters only exist in the
    // sector the player is in, so the current sector is the lane when none is carried.
    const sectorId = (typeof p.sectorId === 'string' && p.sectorId)
      || (this.state.world && this.state.world.currentSectorId)
      || null;
    if (!sectorId || !SECTOR_BY_ID.has(sectorId)) return false;
    const qty = Math.max(0, Math.round(Number(p.qty) || 0));
    const volatileKlass = volatileClassOf(p.commodityId);
    const danger = clamp(
      (FREIGHT_SPILL_DANGER_BASE + qty * FREIGHT_SPILL_DANGER_PER_UNIT)
        * (volatileKlass ? FREIGHT_VOLATILE_DANGER_MULT : 1),
      FREIGHT_SPILL_DANGER_BASE,
      FREIGHT_SPILL_DANGER_MAX,
    );
    return this.injectImpulse({ kind: 'freight_spill', sectorId, danger });
  },

  /** §15.6 C6 — economy's station:slammed receipt marks the lane (danger/pressure up, influence down). */
  _onStationSlammed(p) {
    if (!p || typeof p !== 'object') return false;
    const sectorId = (typeof p.sectorId === 'string' && p.sectorId)
      || (this.state.world && this.state.world.currentSectorId)
      || null;
    if (!sectorId || !SECTOR_BY_ID.has(sectorId)) return false;
    return this.injectImpulse({
      kind: 'dock_slam', sectorId,
      danger: DOCK_SLAM_DANGER, pricePressure: DOCK_SLAM_PRESSURE,
      influence: p.factionId ? { [p.factionId]: DOCK_SLAM_INFLUENCE } : undefined,
    });
  },

  /**
   * §15.6 C8 — a shattered rock's loose ore floods the local market. Yield is read from the
   * fragments environmentMaterials just spawned (their asteroidSlotId is `<parent slot>:shard:<i>`),
   * falling back to the parent record; the dominant commodity comes from the parent's ore table.
   * Emits `economy:oreFlood` (schemaVersion 1) for the board/barks and a negative price impulse.
   */
  _onEnvironmentFractured(p) {
    if (!p || typeof p !== 'object' || !p.id) return false;
    const state = this.state;
    const sectorId = (state.world && state.world.currentSectorId) || null;
    if (!sectorId || !SECTOR_BY_ID.has(sectorId)) return false;
    const parent = (state.entities && state.entities.get(p.id))
      || (state.entityList || []).find((e) => e && e.id === p.id)
      || null;
    const pd = (parent && parent.data) || {};
    const slot = pd.asteroidSlotId ?? p.id;
    const prefix = `${slot}:shard:`;
    let yieldU = 0;
    let fragments = 0;
    for (const e of state.entityList || []) {
      if (!e || e.alive === false || !e.data || !e.data.materialFragment) continue;
      if (typeof e.data.asteroidSlotId !== 'string' || !e.data.asteroidSlotId.startsWith(prefix)) continue;
      yieldU += Math.max(0, Number(e.data.yieldU) || 0);
      fragments++;
    }
    if (fragments === 0) {
      // Fragments may have been budget-deferred; fall back to what the rock had left.
      yieldU = Math.max(0, Number(pd.yieldMaxU ?? pd.yieldU) || 0) * (1 - Math.min(1, Number(pd.pctEjected) || 0));
    }
    if (yieldU < ORE_FLOOD_MIN_U) return false;
    const mix = oreTableByWeight(oreTableForAsteroidType(pd.typeId));
    const commodityId = mix.length ? mix[0].commodityId : null;
    const prov = parent ? readRecentImpulseProvenance(parent, state.tick) : null;
    const actorId = (prov && prov.actorId) || null;
    const pricePressure = -clamp(
      ORE_FLOOD_PRESSURE_BASE + yieldU * ORE_FLOOD_PRESSURE_PER_U,
      ORE_FLOOD_PRESSURE_BASE,
      ORE_FLOOD_PRESSURE_MAX,
    );
    const receipt = {
      schemaVersion: 1,
      sectorId, bodyId: p.id, material: p.material || pd.material || null,
      commodityId, yieldU: Math.round(yieldU * 10) / 10, fragments,
      actorId, byPlayer: !!actorId && actorId === state.playerId,
      pricePressure, x: Number(p.x) || 0, z: Number(p.z) || 0,
      tick: state.tick | 0,
    };
    this.bus.emit('economy:oreFlood', receipt);
    this.injectImpulse({ kind: 'ore_flood', sectorId, pricePressure });
    return receipt;
  },

  // ------------------------------------------------------------------------------------------
  // Transit outcome contract. The formula is exported below for UI/headless forecast parity.
  // ------------------------------------------------------------------------------------------

  _onJumpStart(p) {
    const ss = this._ensureState();
    ss.meta.pendingTransit = {
      from: p && p.from,
      to: p && p.to,
      via: p && p.via || 'gate',
    };
  },

  _onJumpArrive(p) {
    const ss = this._ensureState();
    const pending = ss.meta.pendingTransit || {};
    const to = (p && p.sectorId) || pending.to;
    if (!to) return;
    const via = pending.via || 'gate';
    const forecast = forecastTransitFor(this.state, to, { fromSectorId: pending.from, via });
    const counter = ss.meta.transitCounter++;
    const stream = this._sectorStream(`transit:${pending.from || '?'}>${to}:${via}`, counter);
    const incident = stream() < forecast.incidentChance;
    let damage = 0;
    if (incident && forecast.expectedDamage > 0) {
      damage = Math.max(1, Math.round(forecast.expectedDamage * (0.78 + stream() * 0.44)));
      const player = resolvePlayerEntity(this.state);
      if (player) {
        const at = p?.toPos || player.pos;
        const pos = { x: at?.x || 0, z: at?.z || 0 };
        this.bus.emit('projectile:hit', {
          targetId: player.id,
          ownerId: null,
          damage,
          damageType: 'transit_hazard',
          pos,
          damagePacket: scalarHitToDamagePacket({ damage, damageType: 'transit_hazard', pos }),
          origin: { kind: 'transit_hazard', id: via },
        });
      }
      this.injectImpulse({ kind: 'transit_incident', sectorId: to, danger: 0.018, pricePressure: 0.012 });
    }
    ss.meta.pendingTransit = null;
    this.bus.emit('sectorsim:transitOutcome', { sectorId: to, via, incident, damage, forecast });
    if (incident && damage > 0) {
      this.bus.emit('toast', {
        text: `The ${via} crossing bit the hull — ${damage} damage.`,
        kind: 'warn', ttl: 5,
      });
    }
  },

  // ------------------------------------------------------------------------------------------
  // View boundary/reconciliation, offline catch-up, save/load.
  // ------------------------------------------------------------------------------------------

  _onSectorExit(p) {
    const id = p && p.sectorId;
    if (!id) return;
    const continuous = !!(p && (p.continuous || p.noTeleport));
    this._sectorRec(id).lastEnterSimT = this.state.simTime || 0;
    // F2: do not stamp wall-clock into authoritative meta. Offline catch-up uses
    // explicit pendingOfflineElapsedSec / serialized simTime only.
    if (!continuous) {
      this._ensureState().meta.lastExitSimT = this.state.simTime || 0;
    }
  },

  _onSectorEnter(p) {
    const id = p && p.sectorId;
    if (!id) return;
    const continuous = !!(p && (p.continuous || p.noTeleport));
    const rec = this._sectorRec(id);
    // This listener runs inside the drained emit tail — state.simTime has already advanced
    // past the enter that minted this payload, so stamping/elapsing off the live clock makes
    // both values wobble by the drain window. enterSimTime is the emit's own clock.
    const enterSimT = Number.isFinite(p && p.enterSimTime) ? p.enterSimTime : (this.state.simTime || 0);
    const elapsed = Math.max(0, enterSimT - (rec.lastEnterSimT || 0));
    rec.lastEnterSimT = enterSimT;

    // Project recipes for rematerialize consumers. Never advances the field; idempotent so a
    // continuous Voronoi handoff cannot re-apply the same epoch's economy/embodiment twice.
    this._projectAndEmitEmbodiment({
      source: continuous ? 'continuous_enter' : 'sector_enter',
      sectorIds: [id],
    });

    // Hard enter only: long absence reconcile + entry intel. Continuous is a soft membership edge.
    if (!continuous) {
      if (elapsed > DAY_SECONDS) {
        this.bus.emit('sectorsim:reconcile', {
          sectorId: id,
          // Same contract as sectorsim:intel (_emitIntel): carry the display name so the
          // "while away" line never prints a raw sector id.
          sectorName: (SECTOR_BY_ID.get(id) || {}).name || id,
          elapsedSimT: elapsed, signal: this.signal(id), continuous: false,
        });
      }
      this._emitIntel(id, 'sector_entry', elapsed / DAY_SECONDS);
    }
    this._refreshDiagnostics();
  },

  _seedCurrentSector() {
    const id = this.state.world && this.state.world.currentSectorId;
    if (id) this._sectorRec(id).lastEnterSimT = this.state.simTime || 0;
  },

  /**
   * Advance the sector field after a load only from *explicit* offline elapsed input.
   * F2: never call Date.now() / performance.now() — wall-clock must not drive authoritative sim.
   *
   * Sources (first match wins):
   *   1. opts.offlineElapsedSec — injected by host/test
   *   2. ss.meta.pendingOfflineElapsedSec — serialized or pre-set before save:loaded
   *   3. otherwise zero (no catch-up) — deterministic default for identical seed/input loads
   *
   * @param {{ offlineElapsedSec?: number }} [opts]
   */
  runOfflineCatchup(opts = {}) {
    const ss = this._ensureState();
    let elapsed = 0;
    if (Number.isFinite(opts.offlineElapsedSec)) {
      elapsed = clamp(opts.offlineElapsedSec, 0, OFFLINE_CAP_SEC);
    } else if (Number.isFinite(ss.meta.pendingOfflineElapsedSec)) {
      elapsed = clamp(ss.meta.pendingOfflineElapsedSec, 0, OFFLINE_CAP_SEC);
    }
    // Consume pending so a second save:loaded cannot double-apply.
    ss.meta.pendingOfflineElapsedSec = null;
    // A plain save load supplies no elapsed time. Preserve the serialized bookkeeping exactly so
    // loading cannot manufacture a sector-state mutation (or a false save-equivalence failure).
    if (elapsed <= 0) return;
    // Bookkeeping only — never used to derive elapsed.
    ss.meta.lastCatchupSimT = this.state.simTime || 0;
    if (elapsed < DAY_SECONDS) return;
    const days = clamp(Math.max(1, Math.floor((elapsed * OFFLINE_EFF) / DAY_SECONDS)), 1, OFFLINE_CAP_DAYS);
    const result = this._advanceModel(days, 'offline');
    this.bus.emit('sectorsim:offlineSummary', {
      elapsedSec: Math.round(elapsed), days, losses: result.losses,
      embodimentCount: result.embodiment && result.embodiment.emitted || 0,
    });
    this.bus.emit('toast', {
      text: `While away (${(elapsed / 3600).toFixed(1)}h): sector field advanced ${days} days`,
      kind: 'info', ttl: 6,
    });
  },

  newGame() {
    this.state.sectorSim = {
      sectors: {},
      impulses: [],
      field: null,
      embodiment: { epochKey: -1, appliedIds: [], lastDigest: 0, lastSubsetDigest: 0, lastEmitSimT: 0 },
      meta: {
        // F2: no wall-clock stamps in authoritative meta.
        rngSeed: 0, lastTickSimT: this.state.simTime || 0, lastCatchupSimT: 0,
        pendingOfflineElapsedSec: null, lossLog: [],
        nextImpulseSeq: 1, transitCounter: 0, marketAccumulatorDays: 0,
        riskAccumulatorDays: 0, modelVersion: SECTOR_FIELD_VERSION, lastIntel: {},
      },
    };
    this._initRng();
    this._ensureField();
  },

  serialize() {
    const ss = this._ensureState();
    return {
      sectors: clonePlain(ss.sectors),
      field: clonePlain(this._ensureField()),
      impulses: clonePlain(ss.impulses.slice(-MAX_IMPULSES)),
      embodiment: {
        epochKey: Number.isFinite(ss.embodiment.epochKey) ? ss.embodiment.epochKey : -1,
        appliedIds: (ss.embodiment.appliedIds || []).slice(-MAX_APPLIED_EMBODIMENT_IDS),
        lastDigest: ss.embodiment.lastDigest || 0,
        lastSubsetDigest: ss.embodiment.lastSubsetDigest || 0,
        lastEmitSimT: ss.embodiment.lastEmitSimT || 0,
      },
      meta: {
        rngSeed: ss.meta.rngSeed || 0,
        lastTickSimT: ss.meta.lastTickSimT || 0,
        // F2: serialize simTime bookkeeping only — never Date.now() wall stamps.
        lastCatchupSimT: ss.meta.lastCatchupSimT || 0,
        lastExitSimT: ss.meta.lastExitSimT || 0,
        // Explicit offline elapsed may be authored into the save; wall-derived elapsed is forbidden.
        pendingOfflineElapsedSec: Number.isFinite(ss.meta.pendingOfflineElapsedSec)
          ? ss.meta.pendingOfflineElapsedSec
          : null,
        lossLog: clonePlain((ss.meta.lossLog || []).slice(-50)),
        nextImpulseSeq: ss.meta.nextImpulseSeq || 1,
        transitCounter: ss.meta.transitCounter || 0,
        marketAccumulatorDays: ss.meta.marketAccumulatorDays || 0,
        riskAccumulatorDays: ss.meta.riskAccumulatorDays || 0,
        modelVersion: SECTOR_FIELD_VERSION,
        lastDigest: ss.meta.lastDigest || 0,
        lastIntel: clonePlain(ss.meta.lastIntel || {}),
      },
    };
  },

  deserialize(data) {
    for (const _ of this.deserializeChunked(data)) { /* sync lane: every batch inline */ }
  },

  // Generator twin so the async restore lane can paint between the bag sections — the
  // sector ledger adoption is the bulk of this span on a long campaign. Yields sit only
  // between bags; assignment order is the sync lane's, so the run stays bit-identical.
  *deserializeChunked(data) {
    const ss = this._ensureState();
    ss.sectors = data && data.sectors || {};
    ss.field = data && data.field || null;
    ss.impulses = data && Array.isArray(data.impulses) ? data.impulses.slice(-MAX_IMPULSES) : [];
    yield 'sector-sim-sectors';
    const emb = data && data.embodiment || {};
    ss.embodiment = {
      epochKey: Number.isFinite(emb.epochKey) ? emb.epochKey : -1,
      appliedIds: Array.isArray(emb.appliedIds) ? emb.appliedIds.slice(-MAX_APPLIED_EMBODIMENT_IDS) : [],
      lastDigest: emb.lastDigest || 0,
      lastSubsetDigest: emb.lastSubsetDigest || 0,
      lastEmitSimT: emb.lastEmitSimT || 0,
    };
    const m = data && data.meta || {};
    ss.meta = {
      rngSeed: m.rngSeed || 0,
      lastTickSimT: m.lastTickSimT || 0,
      // F2: ignore legacy lastWallT for authoritative catch-up (wall-clock is non-authoritative).
      lastCatchupSimT: m.lastCatchupSimT || 0,
      lastExitSimT: m.lastExitSimT || 0,
      pendingOfflineElapsedSec: Number.isFinite(m.pendingOfflineElapsedSec)
        ? m.pendingOfflineElapsedSec
        : null,
      lossLog: m.lossLog || [],
      nextImpulseSeq: m.nextImpulseSeq || 1,
      transitCounter: m.transitCounter || 0,
      marketAccumulatorDays: m.marketAccumulatorDays || 0,
      riskAccumulatorDays: m.riskAccumulatorDays || 0,
      modelVersion: m.modelVersion || SECTOR_FIELD_VERSION,
      lastDigest: m.lastDigest || 0,
      lastIntel: m.lastIntel || {},
      pendingTransit: null,
    };
    this._initRng();
  },

  // ------------------------------------------------------------------------------------------
  // Read/diagnostic contract.
  // ------------------------------------------------------------------------------------------

  effectiveSector(sectorId) { return effectiveSectorFor(this.state, sectorId); },
  effectiveDanger(sectorId) { return effectiveDangerFor(this.state, sectorId); },
  signal(sectorId) { return sectorSignalFor(this.state, sectorId); },
  transitForecast(sectorId, opts) { return forecastTransitFor(this.state, sectorId, opts); },

  /**
   * Project scalar field → embodiment intents and emit only new ones.
   * Does not create entities. Does not write credits/cargo/rep/hull.
   *
   * Audit digests: embodiment.lastDigest is the last *full-field* canonical digest only.
   * Continuous-enter / subset reprojects store their digest on lastSubsetDigest and must
   * never corrupt full-field audit continuity (even on no-op reproject).
   *
   * @param {{ source?: string, sectorIds?: string[]|null }} opts
   * @returns {{ emitted: number, total: number, digest: number, projectedDigest: number, fullField: boolean, epochKey: number, intents: object[] }}
   */
  _projectAndEmitEmbodiment(opts = {}) {
    const ss = this._ensureState();
    const field = this._ensureField();
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    // null/empty sectorIds ⇒ full field; explicit list may be full or a continuous-enter subset.
    // The full-field path reuses the frozen load-time list — no per-advance map/sort/copy.
    // Explicit caller lists keep their sorted-copy semantics (caller array never mutated).
    const sectorIds = Array.isArray(opts.sectorIds) && opts.sectorIds.length
      ? opts.sectorIds.slice().sort((a, b) => a.localeCompare(b))
      : SORTED_SECTOR_IDS;
    const fullField = isFullFieldSectorList(sectorIds, SORTED_SECTOR_IDS);

    const projected = projectFieldEmbodiment({
      field,
      sectorIds,
      sectorsById: SECTOR_BY_ID,
      seed,
      baseDangerFor: (id) => {
        const base = SECTOR_BY_ID.get(id);
        return base ? dangerIndex(base) : 0.35;
      },
    });

    // Epoch quantum roll-forward clears applied ids so a new epoch can emit fresh recipes.
    if (ss.embodiment.epochKey !== projected.epochKey) {
      ss.embodiment.epochKey = projected.epochKey;
      ss.embodiment.appliedIds = [];
    }

    const fresh = filterNewEmbodimentIntents(projected.intents, ss.embodiment.appliedIds);
    // Full-field digests update lastDigest; subset digests only touch lastSubsetDigest.
    const audit = nextEmbodimentAuditDigests(
      ss.embodiment,
      projected.digest,
      { fullField },
    );
    ss.embodiment.lastDigest = audit.lastDigest;
    ss.embodiment.lastSubsetDigest = audit.lastSubsetDigest;

    if (fresh.length) {
      ss.embodiment.appliedIds = mergeAppliedIntentIds(
        ss.embodiment.appliedIds, fresh, MAX_APPLIED_EMBODIMENT_IDS,
      );
      ss.embodiment.lastEmitSimT = Number(this.state.simTime) || 0;
      this.bus.emit('sectorsim:embodiment', {
        schemaId: EMBODIMENT_SCHEMA_ID,
        source: opts.source || 'field',
        epochDays: projected.epochDays,
        epochKey: projected.epochKey,
        // Payload digest describes the projected list (may be subset). Audit bag lastDigest
        // remains full-field-only; consumers that need continuity should read state bag.
        digest: projected.digest,
        fullField,
        lastFullFieldDigest: ss.embodiment.lastDigest,
        sectorIds,
        intents: fresh,
        // Explicit non-authority note for consumers (world C2 / traffic later).
        createsEntities: false,
        writesCredits: false,
        writesCargo: false,
        writesRep: false,
        writesHull: false,
      });
    }

    return {
      emitted: fresh.length,
      total: projected.intents.length,
      // Return value digest stays the projection digest (callers comparing emit material).
      digest: projected.digest,
      projectedDigest: projected.digest,
      lastFullFieldDigest: ss.embodiment.lastDigest,
      fullField,
      epochKey: projected.epochKey,
      intents: fresh,
    };
  },

  /** Read-only pure projection for a single sector (tests / diagnostics). */
  projectEmbodiment(sectorId) {
    const field = this._ensureField();
    const node = field && field.nodes && field.nodes[sectorId];
    if (!node) return [];
    const base = SECTOR_BY_ID.get(sectorId);
    return projectSectorEmbodiment({
      sectorId,
      sector: base,
      node,
      seed: (this.state.meta && this.state.meta.seed) || 1,
      epochDays: field.epochDays || 0,
      baseDanger: base ? dangerIndex(base) : 0.35,
    });
  },

  _emitIntel(sectorId, reason, elapsedDays) {
    const signal = this.signal(sectorId);
    const base = SECTOR_BY_ID.get(sectorId);
    if (!signal || !base) return;
    this.bus.emit('sectorsim:intel', {
      reason,
      elapsedDays: Math.max(0, Number(elapsedDays) || 0),
      sectorId,
      sectorName: base.name,
      signal,
      transit: forecastTransitFor(this.state, sectorId, { via: 'drive' }),
    });
  },

  _installDiagnostics() {
    if (typeof window === 'undefined') return;
    window.__SF_SECTORSIM__ = {
      perSector: {}, _sys: this,
      getReport() { return this._sys._buildReport(); },
      inject(p) { return this._sys.injectImpulse(p); },
    };
  },

  _buildReport() {
    const perSector = {};
    for (const sec of SECTORS) {
      const signal = this.signal(sec.id);
      const eff = this.effectiveSector(sec.id);
      const rec = this.state.sectorSim.sectors[sec.id];
      perSector[sec.id] = {
        name: sec.name,
        security: eff ? eff.security : sec.security,
        enemyDensity: eff ? eff.enemyDensity : sec.enemyDensity || 0,
        ...signal,
        lastEnterSimT: rec && rec.lastEnterSimT || 0,
      };
    }
    return {
      perSector,
      simTime: this.state.simTime || 0,
      epochDays: this.state.sectorSim.field && this.state.sectorSim.field.epochDays || 0,
      rngSeed: this.state.sectorSim.meta.rngSeed || 0,
      digest: this.state.sectorSim.meta.lastDigest || 0,
    };
  },

  _refreshDiagnostics() {
    if (typeof window === 'undefined' || !window.__SF_SECTORSIM__) return;
    const report = this._buildReport();
    window.__SF_SECTORSIM__.perSector = report.perSector;
    window.__SF_SECTORSIM__.rngSeed = report.rngSeed;
    window.__SF_SECTORSIM__.digest = report.digest;
  },

  _guard(label, fn) {
    try { return fn(); }
    catch (err) { dedupError(`sectorSim/guard/${label}`, `[sectorSim] ${label}`, err); return undefined; }
  },
};

export default sectorSim;

/**
 * Read-only projection consumed by world.js. The field is authoritative; legacy `drift` is only the
 * save/back-compat mirror. Returning a new object keeps authored data immutable.
 */
export function effectiveSectorFor(state, sectorId) {
  const base = SECTOR_BY_ID.get(sectorId);
  if (!base) return null;
  const fieldNode = state && state.sectorSim && state.sectorSim.field
    && state.sectorSim.field.nodes && state.sectorSim.field.nodes[sectorId];
  if (fieldNode) return { ...base, ...projectNodeToSector(base, fieldNode) };
  const rec = state && state.sectorSim && state.sectorSim.sectors && state.sectorSim.sectors[sectorId];
  return rec && rec.drift ? { ...base, security: rec.drift.security, enemyDensity: rec.drift.enemyDensity } : base;
}

export function effectiveDangerFor(state, sectorId) {
  const node = state && state.sectorSim && state.sectorSim.field
    && state.sectorSim.field.nodes && state.sectorSim.field.nodes[sectorId];
  if (node && Number.isFinite(node.danger)) return clamp(node.danger, 0, 1);
  const sector = effectiveSectorFor(state, sectorId);
  return sector ? dangerIndex(sector) : 0;
}

export function effectiveDangerTierFor(state, sectorId) {
  const sector = effectiveSectorFor(state, sectorId);
  return sector ? dangerTier(sector) : 0;
}

/** Stable legibility contract: every modeled quantity and its causal/trend metadata in one packet. */
export function sectorSignalFor(state, sectorId) {
  const base = SECTOR_BY_ID.get(sectorId);
  if (!base) return null;
  const field = state && state.sectorSim && state.sectorSim.field;
  const read = readSectorField(field, sectorId);
  const runtimeOwner = state && state.world && state.world.sectors && state.world.sectors[sectorId]
    && state.world.sectors[sectorId].owner;
  const ownerId = runtimeOwner || base.factionId || null;
  if (!read) {
    return {
      sectorId, ownerId,
      danger: dangerIndex(base),
      pricePressure: 0,
      influence: ownerId ? { [ownerId]: 1 } : {},
      dominantFactionId: ownerId,
      dominantInfluence: ownerId ? 1 : 0,
      contestMargin: ownerId ? 1 : 0,
      trend: { danger: 0, pricePressure: 0, influence: 0 },
      driver: { danger: 'structural_baseline', pricePressure: 'market_balance', influence: 'territorial_anchor' },
      encounterLoad: 0.65 + 1.35 * dangerIndex(base),
      marketFlowUnitsPerDay: 0,
    };
  }
  const lanePressure = clamp(read.pricePressure + (read.danger - dangerIndex(base)) * 0.18 + (read.danger - 0.45) * 0.035, -1, 1);
  return {
    sectorId, ownerId,
    ...read,
    encounterLoad: 0.65 + 1.35 * read.danger,
    marketFlowUnitsPerDay: -Math.round(lanePressure * 72),
  };
}

/**
 * Pure forecast shared by the UI and the actual jump-arrival resolver. A faster ship spends less time
 * exposed; a thicker shield/armor/hull stack has a larger survival margin. No hidden UI-only math.
 */
export function forecastTransitFor(state, sectorId, opts = {}) {
  const via = opts.via === 'drive' ? 'drive' : 'gate';
  const destination = sectorSignalFor(state, sectorId);
  const source = opts.fromSectorId ? sectorSignalFor(state, opts.fromSectorId) : null;
  const danger = clamp(Math.max(destination ? destination.danger : 0, source ? source.danger * 0.72 : 0), 0, 1);
  const player = resolvePlayerEntity(state);
  const maxSpeed = Math.max(0, Number(player && player.maxSpeed) || Number(state && state.player && state.player.maxSpeed) || 100);
  const threatSpeed = 78 + danger * 122;
  const speedRatio = maxSpeed / Math.max(1, threatSpeed);
  const speedMitigation = clamp((speedRatio - 0.42) * 0.58, 0, 0.72);
  const routeFactor = via === 'drive' ? 1 : 0.30;
  const incidentChance = clamp((danger - 0.10) * 1.08 * routeFactor * (1 - speedMitigation), 0, 0.92);
  const expectedDamage = Math.max(0, Math.round((16 + danger * 92) * routeFactor * (1 - speedMitigation * 0.55)));
  const effectiveHp = Math.max(0,
    (Number(player && player.shield) || 0)
    + (Number(player && player.armorHp) || 0)
    + (Number(player && player.hull) || 0));
  return {
    sectorId, via, danger, maxSpeed, threatSpeed,
    speedMitigation, incidentChance, expectedDamage,
    effectiveHp, survivalMargin: effectiveHp - expectedDamage,
  };
}

function projectNodeToSector(base, node) {
  const desiredDanger = clamp(Number(node.danger) || dangerIndex(base), 0, 1);
  const invert = 1 - (desiredDanger - 0.05 - 0.22 * (base.tier || 0)) / 0.25;
  // Blend the exact inverse with baseline-relative drift. The inverse preserves danger semantics in
  // low tiers; the delta term stays useful where high-tier dangerIndex is structurally saturated.
  const delta = desiredDanger - dangerIndex(base);
  const security = clamp(Number.isFinite(invert) ? invert : (base.security - delta * 0.70), SECURITY_MIN, SECURITY_MAX);
  const density = clamp((base.enemyDensity || 0) + delta * 0.82 + Math.max(0, node.pricePressure || 0) * 0.05, DENSITY_MIN, DENSITY_MAX);
  return { security, enemyDensity: density };
}

function resolvePlayerEntity(state) {
  if (!state) return null;
  if (state.entities && typeof state.entities.get === 'function') return state.entities.get(state.playerId) || null;
  if (Array.isArray(state.entityList)) return state.entityList.find((e) => e && e.id === state.playerId) || null;
  return null;
}

function pressureBand(v) { return v > 0.18 ? 1 : v < -0.18 ? -1 : 0; }

function clonePlain(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(clonePlain);
  const out = {};
  for (const key of Object.keys(value)) out[key] = clonePlain(value[key]);
  return out;
}
