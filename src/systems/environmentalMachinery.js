import { entityIndexReady } from '../core/entityIndexRead.js';
import { TRITON_WAKE } from '../data/tritonWake.js';
import { KEPLER_DECK } from '../data/keplerDeck.js';
import { leaveKeplerDeck, updateKeplerDeck } from './keplerDeck.js';
import { offerWakeFoil, releaseWakeFoil, retireWake, updateTritonWake } from './tritonWake.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';
import { syncEntitySectorMembership } from '../core/entityIndex.js';
import { consumePlayerOrchardFeedReceipt, readPlayerOrchardFeed } from './planetRuntime.js';
import { stableEntityKey } from '../data/interactionDescriptorCatalog.js';
import { ANVIL_ORCHARD, normalizeOrchardRecord, orchardHistoryFitsTick, orchardPhase, orchardLotId } from '../data/anvilOrchard.js';
import { ORCHARD_GEOMETRY as ORCHARD_G, orchardPodBodySpec } from '../data/anvilOrchardBody.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
// The Tethys Switchyard (fh2-u-switchyard) is an environmental-machinery row:
// it runs inside this one registered system (manifest environmentalMachinery),
// not a separate native system — there is no tethysSwitchyard registry entry.
// PQ-027 / SF-22 — Cinder Sluice runtime adapter, three Ceres kill machines, the
// Pallas Drift debris reef, Veil/Vesta weather, and the Ceres hangar aperture jam.
// World Site receipts are the durable Cinder Sluice state. The rest is authored furniture
// derived from the saved sim clock plus live occupancy for the jam. This adapter owns no
// saved timer: seasonal meteor lots retain their ore and observed pose, while physics alone
// advances motion. This adapter registers volumes into the ONE field kernel and
// emits hazard-language boundaries. The field kernel/physics membrane remains the only
// force writer. Death is the slam-law payoff against anvils or pinballed mass — never a
// hull-drain aura. The hangar jam holds reinforcements by moving mass, not by a spawn flag.

import { scalarHitToDamagePacket } from '../combat/damage.js';
import {
  ANVIL_ORCHARD_GUST_PROFILE,
  anvilOrchardGustGeometry,
  CINDER_SLUICE_FIELD,
  CINDER_SLUICE_SECTOR_ID,
  CINDER_SLUICE_SITE_ID,
  RIFT_FISSURE_CRACKER,
  STARTER_FIELD_MACHINE,
  ALL_KILL_MACHINES,
  ALL_KILL_MACHINE_BY_ID,
  MACHINERY_STORM_INTENSITY,
  PALLAS_REEF_FIELD,
  PALLAS_REEF_SECTOR_ID,
  PALLAS_REEF_SITE_ID,
  APERTURE_FIELDS,
  APERTURE_ID,
  APERTURE_MOUTH,
  APERTURE_PLUG,
  APERTURE_RECEIVER,
  METRONOME_BEAM_DPS,
  METRONOME_FIELD,
  METRONOME_POI_ID,
  METRONOME_SECTOR_ID,
  aperturePoint,
  WEATHER_SECTOR_IDS,
  VESTA_ORE_WINNOW,
  vestaWinnowPhase,
  aperturePhase,
  cinderSluicePhase,
  isApertureOccupant,
  killMachineFieldCenter,
  killMachineFieldDir,
  killMachinePhase,
  killMachinesForSector,
  metronomeBeamDir,
  metronomeBeamEtaAt,
  pallasReefPhase,
  pointInsideAperture,
  pointInsideApertureMouth,
  pointInsideCinderSluice,
  pointInsideKillMachine,
  pointInsideMetronomeBeam,
  pointInsidePallasReef,
  pointInsideWeatherVolume,
  weatherPhase,
  weatherVolumesForSector,
  ionStormBlackout,
  ALL_WEATHER_VOLUMES,
  ROCK_STREAM_FIELD,
  ROCK_STREAM_HEADING,
  WEATHER_FRONT_TABLE,
  pointInsideRockStreamBand,
  rockStreamFrontAt,
  rockStreamKey,
  rockStreamRockSlots,
  TETHYS_SWITCHYARD,
  TETHYS_SWITCHYARD_ID,
  TETHYS_SWITCHYARD_SECTOR_ID,
  TETHYS_SWITCHYARD_LOOP_BY_ID,
  SWITCHYARD_CARS,
  SWITCHYARD_CAR_BY_ID,
  SWITCHYARD_CREW,
  SWITCHYARD_CREW_BY_ID,
  SWITCHYARD_TRUSS_ROWS,
  freshSwitchyardRecord,
  normalizeSwitchyardRecord,
  switchyardLoopPoint,
  switchyardAheadDistance,
  SWITCHYARD_TUGS,
  THE_MILL,
  THE_MILL_GLOBAL_POS,
  THE_MILL_SECTOR_ID,
  theMillSlotAngle,
} from '../data/environmentalMachinery.js';
import { makeShipEntitySpec } from './ships.js';
import { spawnJettisonedCargoPod } from './lootShards.js';
import { getDressingRow } from '../world/dressingTable.js';
import { updateAdventureArenaSites } from './adventureArenaSites.js';
import { updateStageKillers } from './stageKillers.js';
import { hasStepSpatialQuery, queryNearbyEntities } from '../core/spatialQuery.js';
import { updateWeatherMeteors, retireWeatherMeteor } from './weatherMeteors.js';
import { writePickupRemainder } from '../core/pickupAcceptance.js';
import { SECTOR_PHYSICAL_LAW_BY_ID } from '../data/sectorPhysicalLaws.js';
import { SECTOR_WONDER_BY_ID } from '../data/sectorWonders.js';
import { NEAR_EXIT_PAD_WU } from '../world/activityClassification.js';
import {
  choosePowerPriority,
  commitReceiverAcceptance,
  createIndustryLedger,
  evaluateReceiverAcceptance,
  judgeKillMachineCollateral,
  offerSortingJob,
  openOutage,
  projectIndustrySiteResult,
  redirectFullDepot,
  reserveRepairOrder,
  resolveSortingJob,
  stepPowerPriority,
} from './worldSiteRuntime.js';

const PLAYER_ORCHARD_FEED_CAPABILITY = Symbol('player-orchard-feed');

const HAZARD_TYPE = 'debris_current';

// The jam occupancy read only needs entities whose centers sit inside the small mouth rectangle.
// One circle covering that rectangle is the whole candidate set; the spatial hash answers it
// without walking the sector list, and the unchanged predicate keeps the exact semantics.
const APERTURE_MOUTH_QUERY = (() => {
  const alongMid = (APERTURE_MOUTH.alongMin + APERTURE_MOUTH.alongMax) * 0.5;
  const center = aperturePoint(alongMid, 0);
  const radius = Math.hypot((APERTURE_MOUTH.alongMax - APERTURE_MOUTH.alongMin) * 0.5, APERTURE_MOUTH.halfWidth) + 4;
  return Object.freeze({ x: center.x, z: center.z, radius });
})();
// The plug disk is round and offset from the mouth rectangle — a body can sit inside the
// disk without reading as a mouth occupant. The door holds off driving home into it.
const APERTURE_PLUG_QUERY = Object.freeze({
  x: APERTURE_PLUG.pos.x,
  z: APERTURE_PLUG.pos.z,
  radius: APERTURE_PLUG.radius + 96,
});
const APERTURE_PLUG_SCRATCH = [];
const APERTURE_OCCUPANT_SCRATCH = [];
const KILL_COLLATERAL_SCRATCH = [];
const EMPTY_LIST = [];
const _machineryAnvilSurveyScratch = [];
const _machineryAnvilVisitScratch = [];
const _machineryOrchardFrameScratch = [];
const _machineryOrchardPodFrameScratch = [];
const _machineryApertureScratch = [];
const _machineryHullBlockerScratch = [];
const _machinerySwitchyardBodyScratch = [];
const _machinerySwitchyardShipScratch = [];
const APERTURE_OCCUPANT_TYPES = Object.freeze(['ship', 'wreck', 'asteroid']);
const SWITCHYARD_BODY_TYPES = Object.freeze(['payload', 'ship']);
const KILL_MACHINE_SHUTDOWN_WORDS = Object.freeze({
  operator_died: 'stopped; its operator is down.',
  player_shutdown: 'switched off.',
  tower_destroyed: 'stopped; its control tower was destroyed.',
  machine_destroyed: 'stopped; its breaking plate was destroyed.',
});
// Verdict-flap embargo (L-2): a load dancing on the lip can re-derive a refusal sentence
// every few ticks. Warnings throttle to this sim-time gap; a committed delivery's success
// line is a booked fact and always speaks.
const APERTURE_WARN_TOAST_GAP_S = 3;

function apertureDeliveryBody(entity) {
  if (!entity || entity.alive === false || !entity.pos) return false;
  if (entity.data && entity.data.aperturePlugId) return false;
  const amount = Math.floor(Number(entity.data && entity.data.amount));
  if (!(Number.isFinite(amount) && amount > 0)) return false;
  return pointInsideAperture(entity.pos);
}

function industryContactRole(state, entity) {
  if (!entity) return 'unknown';
  if (state && entity.id === state.playerId) return 'player';
  if (entity.type === 'pickup' || entity.type === 'payload') return 'cargo';
  const data = entity.data || {};
  if (entity.type === 'ship' && (data.hostile === true || data.role === 'attacker')) return 'attacker';
  if (entity.type === 'ship' && (data.trafficRole || data.role === 'worker')) return 'worker';
  return 'unknown';
}

// Stable-id order matching the step grid's candidate order, so the cold roster
// walk and the published gather judge identical occupant sequences.
function compareOccupantIds(a, b) {
  const left = a && a.id;
  const right = b && b.id;
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  const leftKey = String(left);
  const rightKey = String(right);
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function apertureOccupantIsLive(state, entity) {
  if (!entity || entity.alive === false) return false;
  const entities = state && state.entities;
  if (entities && typeof entities.get === 'function' && entity.id != null) {
    if (entities.get(entity.id) === entity) return true;
  }
  const list = (state && state.entityList) || EMPTY_LIST;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === entity) return true;
  }
  const index = state && state.entityIndex;
  if (!entityIndexReady(state)) return false;
  const buckets = [index.ships, index.wrecks, index.asteroids];
  for (let b = 0; b < buckets.length; b++) {
    const bucket = buckets[b];
    if (!bucket) continue;
    for (let i = 0; i < bucket.length; i++) {
      if (bucket[i] === entity) return true;
    }
  }
  return false;
}

function simTimeOf(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : Math.max(0, Number(state && state.tick) || 0) / 60;
}

// The Mill only lives while the pilot is in Ceres within its retire radius:
// the halves are spawned bodies, and an unobserved ring must not pay for itself.
function millPilotNear(state) {
  const p = state.entities && state.entities.get(state.playerId);
  return !!(p && p.alive !== false && p.pos
    && Math.hypot(p.pos.x - THE_MILL_GLOBAL_POS.x, p.pos.z - THE_MILL_GLOBAL_POS.z) <= THE_MILL.retireRadius);
}

function acknowledgeRedirectWorker(ledger) {
  const worker = ledger && ledger.worker;
  if (!worker || worker.stage !== 'redirect' || !worker.ownerNotCalled) return ledger;
  const next = { ...worker };
  delete next.ownerNotCalled;
  return { ...ledger, worker: next };
}

function acknowledgeRepairOrder(ledger) {
  const repair = ledger && ledger.repair;
  if (!repair || repair.spawned === true) return ledger;
  const trafficIntent = { ...(repair.trafficIntent || {}) };
  delete trafficIntent.ownerNotCalled;
  return {
    ...ledger,
    repair: { ...repair, spawned: true, trafficIntent },
  };
}

// Only consumed data cells are retained. Unsupported accessors refuse without invocation;
// unrelated worker state stays under its existing owner.
function orchardCells(object,keys){
 if(!object)return null;const cells=[];
 for(const key of keys){const d=Object.getOwnPropertyDescriptor(object,key);if(!d || !('value' in d))return null;cells.push([key,d]);}
 return {values:Object.fromEntries(cells.map(([key,d])=>[key,d.value])),current:()=>cells.every(([key,d])=>{const n=Object.getOwnPropertyDescriptor(object,key);return n && 'value' in n && n.value===d.value && n.writable===d.writable && n.configurable===d.configurable && n.enumerable===d.enumerable;})};
}
function orchardTree(value,seen=new Set()){
 if(value===null || ['number','string','boolean','undefined'].includes(typeof value))return ()=>true;
 if(!value || typeof value!=='object' || seen.has(value) || Object.getPrototypeOf(value)!==(Array.isArray(value)?Array.prototype:Object.prototype))return null;
 seen.add(value);const keys=Reflect.ownKeys(value),cells=orchardCells(value,keys),children=[];if(!cells)return null;
 for(const key of keys){if(typeof key!=='string')return null;const child=orchardTree(cells.values[key],seen);if(!child)return null;children.push(child);}
 seen.delete(value);return ()=>Reflect.ownKeys(value).length===keys.length && cells.current() && children.every(check=>check());
}

export const environmentalMachinery = {
  name: 'environmentalMachinery',

  init(ctx) {
    for (const unsub of this._unsubs || []) unsub();
    this._unsubs = [];
    this.state = ctx.state;
    this._orchardHelpers=ctx.helpers;
    this._weatherHelpers = ctx.helpers;
    this._orchardEpoch=(this._orchardEpoch||0)+1;
    this.bus = ctx.bus;
    this.registry = ctx.registry || null;
    this._phaseOut = {};
    this._killPhaseOut = {};
    this._fieldPatch = { strength: 0 };
    this._fieldRegistered = false;
    this._fieldStrength = null;
    this._playerInside = false;
    this._lastPhase = null;
    this._lastRegulated = null;
    this._killFieldStrength = new Map();
    this._killPlayerInside = new Set();
    this._anvilsEnsured = new Set();
    this._mouthIds = new Map();
    this._fissureVisit = null;
    this._wakeRig = null;
    this._deck = this._deckAdvice = null;
    this._reefPhaseOut = {};
    this._reefFieldPatch = { strength: 0 };
    this._reefFieldRegistered = false;
    this._reefFieldStrength = null;
    this._reefPlayerInside = false;
    this._reefEnsured = false;
    this._weatherFieldStrength = new Map();
    this._weatherPlayerInside = new Set();
    this._weatherPhaseOut = {};
    this._weatherLastPhase = new Map();
    // Rock-stream front (fh2-u-weather-front): twelve tracked bodies per pass, keyed by
    // pass+slot. The map is the whole census — retiring a pass iterates it alone.
    this._rockStreamRocks = new Map();
    this._rockStreamSpawnedAt = new Map();
    this._rockStreamPhase = null;
    this._rockStreamAnnouncedCycle = null;
    this._rockStreamPlayerInside = false;
    this._rockStreamFrontOut = { center: { x: 0, z: 0 } };
    this._rockStreamFieldPatch = { center: { x: 0, z: 0 }, strength: 0 };
    // Tethys Switchyard (fh2-u-switchyard): tracked live bodies only — the durable
    // yard lives in the sector discovery ledger, these maps are this visit's census.
    this._switchyardCars = new Map();
    this._switchyardCrew = new Map();
    this._switchyardTugs = new Map();
    this._switchyardRails = new Map();
    this._switchyardTrussEnsured = new Set();
    this._switchyardPointOut = { x: 0, z: 0, dirX: 1, dirZ: 0, rot: 0 };
    this._winnowPhaseOut = {};
    this._winnowLastPhase = null;
    this._winnowBanksEnsured = new Set();
    this._winnowBankSlots = new Map();
    this._aperturePhaseOut = {};
    this._apertureFieldStrength = new Map();
    this._aperturePlayerInside = false;
    this._apertureJammedAtS = null;
    this._aperturePlugEnsured = false;
    this._apertureLastPhase = null;
    this._apertureLastOccupant = null;
    this._apertureDeliveryCandidate = null;
    this._apertureLastWarnToastAt = null;
    this._apertureJamAnnounced = false;
    this._industryLedger = null;
    this._industrySiteResult = null;
    this._killCollateral = new Map();
    this._orchardGeometry = { center: { x: 0, z: 0 }, dir: { x: 1, z: 0 } };
    this._orchardFieldPatch = { center: this._orchardGeometry.center, dir: this._orchardGeometry.dir };
    this._orchardFieldRegistered = false;
    this._orchardLastPhase = null;
    // The Metronome (Eris Margin): a rotating denial cone registered per-tick via one
    // dir patch — the field kernel renormalizes it, presentation reads field.dir live.
    this._metronomeRegistered = false;
    this._metronomePlayerInside = false;
    this._metronomeDirOut = { x: 1, z: 0 };
    this._metronomePatch = { dir: { x: 1, z: 0 } };
    this._machineSector = undefined; // first update reconciles any existing fields
    this._fieldSource = null;
    if (this.bus && typeof this.bus.on === 'function') {
      const clear = (why) => this._clear(why);
      this._unsubs = [
        this.bus.on('scan:pulse', e => { if (this._wakeRig) offerWakeFoil(this, e); }),
        this.bus.on('tether:cut', e => { if (this._wakeRig) releaseWakeFoil(this, e); }),
        this.bus.on('sectorWonder:secured', (receipt) => {
          const manifest = SECTOR_WONDER_BY_ID[receipt?.siteId];
          const record = manifest && this.state.sites?.worldById?.[manifest.id];
          const final = manifest?.operations.find(op => op.consequenceIds.includes('wonder_secured'));
          if (record?.completedOperations?.[final?.id]
            && manifest.consequences[0].intents[0].payload.machineId === receipt.machineId) {
            this.shutdownKillMachine(receipt.machineId, 'player_shutdown');
          }
        }),
        this.bus.on('entity:destroyed', (receipt) => this._onOrchardPodDestroyed(receipt)),
        this.bus.on('physics:impact', (payload) => this._onSwitchyardImpact(payload)),
        this.bus.on('combat:damage', (payload) => this._onSwitchyardDamage(payload)),
        this.bus.on('entity:killed', (receipt) => this._onKillMachineDeath(receipt)),
        this.bus.on('asteroid:destroyed', (receipt) => this._onKillMachineDeath(receipt)),
        this.bus.on('sector:exit', () => clear('sector_exit')),
        this.bus.on('game:new', () => clear('new_game')),
        this.bus.on('save:restoring', () => clear('save_restoring')),
        this.bus.on('save:loaded', () => clear('save_loaded')),
      ];
    }
  },

  destroy() {
    this._clear('destroy');
    for (const unsub of this._unsubs || []) unsub();
    this._unsubs = [];
  },

  newGame() {
    this._clear('new_game');
  },

  /** Fixed insertion consumer. Frame acquisition and the harvest producer must be enabled
   * together only after their migration/physical release contracts are complete. */
  acceptOrchardNewPod(worker,options={}) {return this.acceptOrchardHarvest(worker,{...options,newOnly:true});},

  acceptOrchardHarvest(worker, options = {}) { return this._acceptOrchardHarvest(worker, options); },

  acceptPlayerOrchardHarvest(player, options = {}) {
    const { frame, socket, qty, receipt } = options;
    if (!consumePlayerOrchardFeedReceipt(receipt, this.state, player, frame, socket, qty)) return 0;
    return this._acceptOrchardHarvest(player, options, PLAYER_ORCHARD_FEED_CAPABILITY);
  },

  _acceptOrchardHarvest(worker,{frame,socket,commodityId,qty,newOnly=false}={},capability=null) {
    if(capability!==null && capability!==PLAYER_ORCHARD_FEED_CAPABILITY)return 0;
    const playerFeed=capability===PLAYER_ORCHARD_FEED_CAPABILITY;
    const systemCells=orchardCells(this,['state','_orchardEpoch','_orchardHelpers','registry']);if(!systemCells)return 0;
    const state=systemCells.values.state,epoch=systemCells.values._orchardEpoch,helpers=systemCells.values._orchardHelpers;
    const stateCells=orchardCells(state,['mode','tick','entities','sites','world']);
    const workerCells=orchardCells(worker,['id','occupantGeneration','alive','hull','data','physicsBody']);
    const workerBody=workerCells && orchardTree(workerCells.values.physicsBody);
    const frameCells=orchardCells(frame,['id','occupantGeneration','alive','hull','data','pos','rot']);
    if(!stateCells || !workerCells || !workerBody || !frameCells || state.mode!=='flight' || !Number.isSafeInteger(state.tick) || state.tick<0
      || commodityId!==ANVIL_ORCHARD.commodityId || !Number.isSafeInteger(qty) || qty<=0)return 0;
    const {entities,sites,world}=stateCells.values,rowCells=orchardCells(sites,['anvilOrchard']),worldCells=orchardCells(world,['currentSectorId']);
    const workerData=orchardCells(worker.data,['anvilSlingWitness','itinerary']),itinerary=workerData && orchardCells(workerData.values.itinerary,['kind','role','phase']);
    if(!rowCells || !worldCells || world.currentSectorId!==ANVIL_ORCHARD.sectorId)return 0;
    if(playerFeed){
      if(state.playerId!==worker.id || state.input?.actions?.siteBeam!==true || state.player?.targetId!==frame.id
        || state.ui?.componentSelection?.targetId!==frame.id || state.ui.componentSelection.stableKey!==stableEntityKey(frame)
        || state.ui.componentSelection.componentId!==`orchard_socket_${socket}`
        || !readPlayerOrchardFeed(state,frame,socket).eligible)return 0;
    }else if(!workerData || !itinerary || workerData.values.anvilSlingWitness!==true || itinerary.values.kind!=='anvil_work' || itinerary.values.role!=='collector' || itinerary.values.phase!=='collect')return 0;
    const prior=rowCells.values.anvilOrchard,tree=orchardTree(prior);if(!tree)return 0;
    const row=normalizeOrchardRecord(prior);
    if(socket===undefined && row)socket=row.sockets.find(s=>!newOnly && s.status==='stowed' && row.lots.find(l=>l.id===s.lotId)?.units<4 && row.lots.find(l=>l.id===s.lotId)?.contributor!=='player')?.socket
      ?? row.sockets.find(s=>['empty','delivered','lost'].includes(s.status) && s.operation==='closed' && s.progress===0 && s.cycle<4)?.socket;
    const slot=Number.isInteger(socket) && socket>=0 && socket<3?row?.sockets[socket]:null,filling=!newOnly && slot?.status==='stowed';
    if(!row || !orchardHistoryFitsTick(row,state.tick) || row.frameStatus!=='intact' || orchardPhase(row,state.tick)?.phase!=='calm'
      || !slot || (!filling && !['empty','delivered','lost'].includes(slot.status)) || slot.operation!=='closed' || slot.progress!==0 || (!filling && slot.cycle>=4) || row.sourceRemaining<=0)return 0;
    if(filling && (row.lots.find(l=>l.id===slot.lotId)?.contributor==='player')!==playerFeed)return 0;
    const ledgerSlot=Object.getOwnPropertyDescriptor(sites,'anvilOrchard');if(!ledgerSlot?.writable)return 0;
    let nativeCurrent=()=>true;
    const current=()=>nativeCurrent() && systemCells.current() && this.state===state && this._orchardEpoch===epoch && this._orchardHelpers===helpers && stateCells.current() && worldCells.current() && rowCells.current() && tree()
      && workerCells.current() && workerBody() && (playerFeed ? state.playerId===worker.id && state.input?.actions?.siteBeam===true
        && state.player?.targetId===frame.id && state.ui?.componentSelection?.targetId===frame.id
        && state.ui.componentSelection.stableKey===stableEntityKey(frame) && state.ui.componentSelection.componentId===`orchard_socket_${socket}` && readPlayerOrchardFeed(state,frame,socket).eligible
        : workerData.current() && itinerary.current()) && frameCells.current()
      && worker.alive===true && Number.isFinite(worker.hull) && worker.hull>0 && frame.alive===true && Number.isFinite(frame.hull) && frame.hull>0
      && Map.prototype.get.call(entities,worker.id)===worker && Map.prototype.get.call(entities,frame.id)===frame;
    if(!current())return 0;
    let facade;try{facade=systemCells.values.registry?.get?.('physics');}catch(_){return 0;}
    if(!current())return 0;
    const facadeCells=orchardCells(facade,['_sg02']),owner=facadeCells?.values._sg02;
    const ownerCells=orchardCells(owner,['world','records','_colliderOwners','_eventQueue']);if(!ownerCells)return 0;
    const nativeWorker=Map.prototype.get.call(ownerCells.values.records,workerCells.values.id),nativeCells=orchardCells(nativeWorker,['entity','body','spec','collider','colliders','revision']);
    if(!nativeCells || nativeCells.values.entity!==worker || !Array.isArray(nativeCells.values.colliders))return 0;
    const members=orchardCells(nativeCells.values.colliders,Reflect.ownKeys(nativeCells.values.colliders)),nativeSpec=orchardTree(nativeCells.values.spec);if(!members || !nativeSpec)return 0;
    const authoredBody=workerCells.values.physicsBody,resolvedBody=nativeCells.values.spec;
    if(!authoredBody || typeof authoredBody!=='object' || !resolvedBody || typeof resolvedBody!=='object' || authoredBody.enabled===false || !Number.isSafeInteger(authoredBody.revision) || authoredBody.revision<0
      || nativeCells.values.revision!==authoredBody.revision || resolvedBody.revision!==authoredBody.revision
      || !['schemaVersion','dynamic','mass','inertiaY','radius','shape','material','ccd'].every(key=>authoredBody[key]===resolvedBody[key]))return 0;
    nativeCurrent=()=>ownerCells.current() && nativeCells.current() && nativeSpec() && members.current() && Map.prototype.get.call(ownerCells.values.records,workerCells.values.id)===nativeWorker;
    if(!facadeCells || !current() || !owner || !facade.readOrchardFramePose(frame) || !current() || !facadeCells.current())return 0;
    const collars=frame.data.orchardCollars;
    if(!collars || collars.cycles[socket]!==slot.cycle || collars.progress[socket]!==0)return 0;
    if(filling){
      const lot=row.lots.find(l=>l.id===slot.lotId),accepted=Math.min(qty,ANVIL_ORCHARD.unitsPerPod-(lot?.units??4),row.sourceRemaining);if(!(accepted>0))return 0;
      let pod=null;
      for(const e of Map.prototype.values.call(entities)){const d=orchardCells(e,['data']);if(!d)continue;const identity=orchardCells(d.values.data,['worldRecordId']);if(identity?.values.worldRecordId===slot.lotId){if(pod)return 0;pod=e;}}
      const podCells=orchardCells(pod,['id','occupantGeneration','alive','data']),podData=podCells && orchardCells(podCells.values.data,['amount','commodityId']);
      const fillCurrent=()=>current() && facadeCells.current() && podCells?.current() && podData?.current() && Map.prototype.get.call(entities,podCells.values.id)===pod;
      if(!podCells || !podData || !fillCurrent() || podData.values.amount!==lot.units || podData.values.commodityId!==ANVIL_ORCHARD.commodityId)return 0;
      const next=normalizeOrchardRecord(prior);next.sourceRemaining-=accepted;next.lots.find(l=>l.id===slot.lotId).units+=accepted;if(!normalizeOrchardRecord(next))return 0;
      let prepared;
      try{prepared=owner.prepareOrchardPodFill(frame,pod,socket,accepted,state);
        if(!prepared || !fillCurrent() || !prepared.preflight() || !fillCurrent()){prepared?.abort();return 0;}
        if(!prepared.commit()){prepared.abort();return 0;}
        return accepted;
      }catch(_){if(prepared?.committed)return accepted;prepared?.abort();return 0;}
    }
    const accepted=Math.min(qty,ANVIL_ORCHARD.unitsPerPod,row.sourceRemaining),lotId=orchardLotId(socket,slot.cycle+1);
    const next=normalizeOrchardRecord(prior);next.sourceRemaining-=accepted;
    next.lots.push({id:lotId,socket,cycle:slot.cycle+1,units:accepted,outcome:'retained',...(playerFeed?{contributor:'player'}:{})});
    next.sockets[socket]={socket,cycle:slot.cycle+1,lotId,status:'stowed',operation:'closed',progress:0,handoff:'fixed',targetRevision:null,acceptedTick:null,completedTick:null,openedTick:null,readyTick:null,mountLostWork:0,mountLostTick:null};
    if(!normalizeOrchardRecord(next))return 0;
    const source=ORCHARD_G.pods[socket],c=Math.cos(frame.rot),s=Math.sin(frame.rot);
    let stage,prepared;
    try {
      stage=helpers.stageEntitySpawn({type:'payload',pos:{x:frame.pos.x+c*source.pos.x-s*source.pos.z,z:frame.pos.z+s*source.pos.x+c*source.pos.z},rot:frame.rot+source.yaw,
        radius:ORCHARD_G.pod.radius,hull:100,hullMax:100,flags:{persistent:true},physicsBody:orchardPodBodySpec(),data:{orchardId:ANVIL_ORCHARD.id,orchardKind:'pod',masslineTetherable:false,
        worldRecordId:lotId,identityKey:lotId,authoredAssetId:ORCHARD_G.pod.assetId,authoredPayloadAssetId:ORCHARD_G.pod.assetId,commodityId,amount:accepted,...(playerFeed?{orchardContributor:'player'}:{})}});
      if(!current() || !facadeCells.current()){stage.abort();return 0;}
      prepared=owner.prepareOrchardPodInsertion(frame,stage.entity,socket,state);
      if(!prepared || !current() || !facadeCells.current()){prepared?.abort();stage.abort();return 0;}
      stage.commit({preflight:()=>current() && facadeCells.current() && prepared.preflight() && current() && facadeCells.current(),
        commit:()=>{if(!current() || !facadeCells.current() || !prepared.commit())return false;
          // No callback after native commit: the retained ledger cell is the finite debit.
          return true;},abort:prepared.abort});
      return stage.committed?accepted:0;
    } catch(error) {
      // A presentation callback may throw after committed native/core/finite publication.
      // Accepted custody remains authoritative; never retry it as a refused harvest.
      if(stage?.committed)return accepted;
      prepared?.abort();stage?.abort();return 0;
    }
  },

  /** Accepted interaction entry. Interaction reach/offer wiring remains in its existing owner. */
  requestOrchardRelease(frame,socket) {
    const system=orchardCells(this,['state','_orchardEpoch','registry']);if(!system)return false;
    const state=system.values.state,cells=orchardCells(state,['mode','tick','entities','sites','world']);
    const actor=orchardCells(frame,['id','occupantGeneration','alive','hull','data','physicsBody']);
    const source=actor && orchardTree(actor.values.physicsBody);
    const current=()=>system.current() && cells?.current() && actor?.current() && source?.()
      && Map.prototype.get.call(cells.values.entities,actor.values.id)===frame;
    if(!cells || !actor || !source || !current())return false;
    let facade;try{facade=system.values.registry?.get?.('physics');}catch(_){return false;}
    if(!current())return false;
    const native=orchardCells(facade,['_sg02']);if(!native)return false;
    try{if(!facade.readOrchardFramePose(frame) || !current() || !native.current())return false;
      return native.values._sg02.requestOrchardFiniteRelease(frame,socket,state);
    }catch(_){return false;}
  },

  update(_dt, state) {
    // The yard and mill own physical bodies even without an active field.
    if (state?.mode === 'flight' && state.world?.currentSectorId === TETHYS_SWITCHYARD_SECTOR_ID) this._updateSwitchyard(_dt, state);
    else this._retireSwitchyardBodies();
    updateAdventureArenaSites(state, this.bus, _dt, this._weatherHelpers);
    updateStageKillers(state, this.bus, _dt, this._weatherHelpers);
    this._industryDt = Number.isFinite(_dt) ? _dt : 0;
    const sectorId = state?.mode === 'flight' ? state.world?.currentSectorId : null;
    if (sectorId === KEPLER_DECK.sectorId) updateKeplerDeck(this, state, _dt);
    else if (this._deck) leaveKeplerDeck(this);
    if (sectorId === TRITON_WAKE.sectorId) updateTritonWake(this, state, _dt);
    else if (this._wakeRig && state?.world?.currentSectorId !== TRITON_WAKE.sectorId) retireWake(this);
    const inOrchard = sectorId === ANVIL_ORCHARD.sectorId;
    const inCeres = sectorId === CINDER_SLUICE_SECTOR_ID;
    const inPallas = sectorId === PALLAS_REEF_SECTOR_ID;
    const inWeather = WEATHER_SECTOR_IDS.has(sectorId);
    const sectorMachines = killMachinesForSector(sectorId);
    const inKill = sectorMachines.length > 0;
    if (sectorId !== RIFT_FISSURE_CRACKER.sectorId) this._fissureVisit = null;
    const inMetronome = sectorId === METRONOME_SECTOR_ID;
    if (sectorId === THE_MILL_SECTOR_ID && millPilotNear(state)) this._updateMill(_dt, state);
    else this._retireMillBodies();
    if (!(inCeres || inPallas || inWeather || inKill || inMetronome || inOrchard)) {
      if (this._machineSector !== null) this._clear('inactive_route');
      return;
    }

    // Only a change of sector or field owner can bring back another region's
    // equipment. Keep every active phase, contact and force on its normal tick.
    const fields = this._fieldsSystem();
    const source = fields?._kernel ?? fields;
    const entering = this._machineSector !== sectorId || this._fieldSource !== source;
    this._machineSector = sectorId;
    this._fieldSource = source;

    if (inOrchard) this._updateOrchard(state);
    else if (entering) this._clearOrchard();

    if (inCeres) {
      this._updateCinder(state);
      this._updateAperture(state);
    } else if (entering) {
      this._clearCinder('wrong_sector');
      this._clearAperture('wrong_sector');
    }
    if (inKill) this._updateKillMachines(state, sectorMachines, entering);
    else if (entering) this._clearKillMachines('wrong_sector');

    if (inPallas) this._updateReef(state);
    else if (entering) this._clearReef('wrong_sector');

    if (inWeather) this._updateWeather(state);
    else if (entering) this._clearWeather('wrong_sector');
    if (sectorId === VESTA_ORE_WINNOW.sectorId) this._updateWinnow(state);
    else if (entering) this._clearWinnow();

    if (inMetronome) this._updateMetronome(_dt, state);
    else if (entering) this._clearMetronome('wrong_sector');
  },

  // The Metronome beam: one rotating denial cone. The sweep is pure simTime math —
  // the kernel patch turns the beam, hazard boundaries speak on edge, and the wedge
  // burns the player through the combat kernel's hazard-radiation origin while the
  // field's own force carries mass out of the sweep. NPC ships and projectiles take
  // the shove through the same field candidates — baiting a patrol into the beam is
  // the authored counterplay; hull burn is player-only, same as every hazard zone.
  _updateMetronome(dt, state) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const simTime = simTimeOf(state);
    const dir = metronomeBeamDir(simTime, this._metronomeDirOut);
    if (this._metronomeRegistered !== true || system.hasExternal(METRONOME_FIELD.id) !== true) {
      system.registerEnvironmental({
        ...METRONOME_FIELD,
        dir: { x: dir.x, z: dir.z },
        createdAt: simTime,
      });
      this._metronomeRegistered = true;
    } else if (typeof system.updateExternal === 'function') {
      const patch = this._metronomePatch;
      patch.dir.x = dir.x;
      patch.dir.z = dir.z;
      system.updateExternal(METRONOME_FIELD.id, patch);
    }
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const inside = !!(player && player.alive !== false && player.pos
      && pointInsideMetronomeBeam(player.pos, simTime));
    if (inside !== this._metronomePlayerInside) {
      this._emitHazardBoundary(inside, HAZARD_TYPE, METRONOME_FIELD.id, METRONOME_POI_ID, undefined, {
        phase: 'sweep',
        intensity: MACHINERY_STORM_INTENSITY.metronome,
        remainingS: inside ? 0
          : (player && player.pos ? metronomeBeamEtaAt(player.pos, simTime) : null),
      });
      this._metronomePlayerInside = inside;
    }
    if (inside) this._applyMetronomeBurn(state, player, dt);
  },

  // The authored "radiation damage through the hazard system": a thermal burn with a
  // hazard_radiation origin so the death log names the beam, through the combat
  // kernel's single damage writer. No kernel, no burn — a stub fields system in a
  // probe still gets the sweep without needing combat.
  _applyMetronomeBurn(state, player, dt) {
    const damage = METRONOME_BEAM_DPS * (Number(dt) || 0);
    if (!(damage > 0) || !player || player.alive === false) return;
    const combat = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('combat')
      : null;
    // Parity with the world radiation route: only route through a kernel bound to THIS state —
    // a divergent combat.state would silently reject the packet as target_missing.
    const live = state || this.state;
    if (!combat || combat.state !== live || typeof combat.ensureKernel !== 'function') return;
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'thermal',
      pos: player.pos,
      source: { kind: 'hazard_radiation', hazardId: METRONOME_FIELD.id },
    });
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    combat.ensureKernel().routeDamage({
      attackerId: null,
      targetId: player.id,
      packet,
      origin: { kind: 'hazard_radiation', id: METRONOME_FIELD.id },
    });
  },

  _clearMetronome(why) {
    const system = this._fieldsSystem();
    if (system && typeof system.hasExternal === 'function' && system.hasExternal(METRONOME_FIELD.id)
        && typeof system.unregisterExternal === 'function') {
      system.unregisterExternal(METRONOME_FIELD.id);
    }
    this._metronomeRegistered = false;
    if (this._metronomePlayerInside) {
      this._emitHazardBoundary(false, HAZARD_TYPE, METRONOME_FIELD.id, METRONOME_POI_ID, why,
        { intensity: MACHINERY_STORM_INTENSITY.metronome });
      this._metronomePlayerInside = false;
    }
  },

  _updateWinnow(state) {
    const machine = VESTA_ORE_WINNOW;
    const phase = vestaWinnowPhase(simTimeOf(state), this._winnowPhaseOut);
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    for (let i = 0; i < machine.fields.length; i++) {
      const field = machine.fields[i];
      const active = i === 0 ? phase.phase === 'gather'
        : phase.phase === 'warning' || phase.phase === 'discharge';
      const strength = phase.phase === 'warning' ? 0 : field.strength;
      if (!active) {
        if (system.hasExternal(field.id)) system.unregisterExternal(field.id);
      } else if (!system.hasExternal(field.id)) {
        system.registerEnvironmental({ ...field, strength, createdAt: simTimeOf(state) });
      } else if (this._winnowLastPhase !== phase.phase) {
        system.updateExternal(field.id, { strength });
      }
    }
    if (this._winnowLastPhase !== phase.phase) {
      this._emitPhaseChanged({ siteId: machine.id, kind: 'winnow',
        previous: this._winnowLastPhase, phase: phase.phase, remainingS: phase.remainingS });
      this._winnowLastPhase = phase.phase;
    }
    const active = state.world.activeSector;
    for (const bank of machine.furniture) {
      if (this._winnowBanksEnsured.has(bank.id) || !this.bus?.emit) continue;
      this.bus.emit('environmentalMachinery:ensureAnvil', {
        id: bank.id, machineId: machine.id, pos: bank.pos, radius: bank.radius, mass: 12000,
      });
      this._winnowBanksEnsured.add(bank.id);
    }
    const sector = state.world.sectors && state.world.sectors[machine.sectorId];
    const world = this.registry && this.registry.get('world');
    if (!active || state.world.currentSectorId !== machine.sectorId || !sector || !world?._spawnPlaceProp) return;
    // The active sector owns the rows. Remember their positions, never their
    // presence. A removal or reorder invalidates a hint at the very next tick.
    const dressing = active.dressing || [];
    const slots = this._winnowBankSlots;
    let indexed = false;
    for (const bank of machine.furniture) {
      if (!indexed && dressing[slots.get(bank.id)]?.environmentalMachineryId !== bank.id) {
        slots.clear();
        for (let i = 0; i < dressing.length; i++) {
          const tag = dressing[i]?.environmentalMachineryId;
          if (tag != null) slots.set(tag, i);
        }
        indexed = true;
      }
      if (slots.has(bank.id)) continue;
      const entity = world._spawnPlaceProp(active, sector, bank.placeId, bank.pos, {
        rot: bank.rot, radius: bank.radius, name: 'Ore Winnow', worldOneOff: true,
      });
      if (entity) {
        const i = active.dressing.findIndex(item => item?.id === entity.id);
        if (i >= 0) {
          active.dressing[i].environmentalMachineryId = bank.id;
          slots.set(bank.id, i);
        }
      }
    }
  },

  _clearWinnow() {
    const system = this._fieldsSystem();
    for (const field of VESTA_ORE_WINNOW.fields) {
      if (system && system.hasExternal(field.id)) system.unregisterExternal(field.id);
    }
    this._winnowLastPhase = null;
    this._winnowBanksEnsured.clear();
    this._winnowBankSlots.clear();
  },

  diagnostics(state = this.state) {
    const record = state && state.sites && state.sites.worldById
      && state.sites.worldById[CINDER_SLUICE_SITE_ID];
    const simTime = simTimeOf(state);
    const machines = ALL_KILL_MACHINES.map((machine) => {
      const phase = this._killMachinePhase(machine, state);
      const collateral = this._killCollateral && this._killCollateral.get(machine.id);
      return Object.freeze({
        id: machine.id,
        phase: phase.phase,
        fieldActive: phase.fieldActive,
        remainingS: phase.remainingS,
        playerInside: this._killPlayerInside.has(machine.id),
        ...(collateral ? { collateral } : {}),
      });
    });
    if (!record) {
      return Object.freeze({
        siteId: null,
        phase: null,
        machines,
        reef: this._reefDiagnostics(simTime),
        weather: this._weatherDiagnostics(state, simTime),
        aperture: this._apertureDiagnostics(state, simTime),
        metronome: this._metronomeDiagnostics(simTime),
        switchyard: this._switchyardDiagnostics(state, simTime),
      });
    }
    const phase = cinderSluicePhase(record, simTime);
    return Object.freeze({
      siteId: CINDER_SLUICE_SITE_ID,
      phase: phase.phase,
      regulated: phase.regulated,
      remainingS: phase.remainingS,
      fieldRegistered: this._fieldRegistered,
      playerInside: this._playerInside,
      machines,
      reef: this._reefDiagnostics(simTime),
      weather: this._weatherDiagnostics(state, simTime),
      aperture: this._apertureDiagnostics(state, simTime),
      metronome: this._metronomeDiagnostics(simTime),
      switchyard: this._switchyardDiagnostics(state, simTime),
    });
  },

  _metronomeDiagnostics(simTime) {
    const dir = metronomeBeamDir(simTime, this._metronomeDirOut);
    return Object.freeze({
      id: METRONOME_FIELD.id,
      beamBearingDeg: Math.round((Math.atan2(dir.z, dir.x) * 180 / Math.PI) * 10) / 10,
      fieldRegistered: this._metronomeRegistered === true,
      playerInside: this._metronomePlayerInside === true,
    });
  },

  _reefDiagnostics(simTime) {
    const phase = pallasReefPhase(simTime);
    return Object.freeze({
      siteId: PALLAS_REEF_SITE_ID,
      phase: phase.phase,
      fieldActive: phase.fieldActive,
      remainingS: phase.remainingS,
      fieldRegistered: this._reefFieldRegistered,
      playerInside: this._reefPlayerInside,
    });
  },

  _apertureDiagnostics(state, simTime) {
    const phase = aperturePhase(simTime, {
      occupied: this._apertureOccupied(state),
      jammedAtS: this._apertureJammedAtS,
    });
    return Object.freeze({
      id: APERTURE_ID,
      phase: phase.phase,
      fieldActive: phase.fieldActive,
      remainingS: phase.remainingS,
      fieldRegistered: this._apertureFieldStrength.size > 0,
      playerInside: this._aperturePlayerInside,
      jammedAtS: this._apertureJammedAtS,
      occupied: phase.occupied,
      ...(this._industrySiteResult ? { industry: this._industrySiteResult } : {}),
    });
  },

  _weatherDiagnostics(state, simTime) {
    const sectorId = state && state.world && state.world.currentSectorId;
    return Object.freeze(weatherVolumesForSector(sectorId).map((volume) => {
      const phase = weatherPhase(volume, simTime);
      return Object.freeze({
        id: volume.id,
        role: volume.role,
        phase: phase.phase,
        fieldActive: phase.fieldActive,
        remainingS: phase.remainingS,
        playerInside: this._weatherPlayerInside.has(volume.id),
      });
    }));
  },

  _fieldsSystem() {
    return this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('fields')
      : null;
  },

  _updateCinder(state) {
    const record = state && state.sites && state.sites.worldById
      && state.sites.worldById[CINDER_SLUICE_SITE_ID];
    if (!record) {
      this._clearCinder('site_missing');
      return;
    }

    const phase = cinderSluicePhase(record, simTimeOf(state), this._phaseOut);
    if (phase.fieldActive) this._upsertField(phase);
    else this._removeField();
    this._updatePlayerBoundary(state, phase.fieldActive);
    this._publishPhaseTransition(phase);
  },

  // Observation only: never advance the clock, spawn furniture, or register a force here.
  // A projected phase is not admission. Require a current owner pass and its actual live
  // furniture/kernel, or the existing durable shutdown receipt (whose furniture may be gone).
  readFissureSurvey(player) {
    const state = this.state, machine = RIFT_FISSURE_CRACKER, visit = this._fissureVisit;
    const active = state?.world?.activeSector;
    if (state?.mode !== 'flight' || !visit
      || state.world?.currentSectorId !== machine.sectorId || visit.active !== active
      || visit.epoch !== state.world.enterSerial || !Number.isFinite(state.tick)
      || state.tick < visit.tick || state.tick - visit.tick > 1
      || simTimeOf(state) < visit.atS || simTimeOf(state)-visit.atS > 1/30
      || !player || player.id !== state.playerId || player.alive === false
      || state.entities?.get(player.id) !== player || player.flags?.docked || state.ui?.docked
      || !Number.isFinite(player.pos?.x) || !Number.isFinite(player.pos?.z)
      || !Number.isFinite(player.radius) || player.radius <= 0) return null;
    const phase = this._killMachinePhase(machine, state);
    const fieldOwner = this._fieldsSystem();
    if (!fieldOwner || fieldOwner !== visit.fieldOwner || !fieldOwner._kernel
      || fieldOwner._kernel !== visit.kernel || typeof fieldOwner.kernelList !== 'function') return null;
    const liveFields = fieldOwner.kernelList();
    if (!Array.isArray(liveFields)) return null;
    let bound = Math.max(machine.hazardRadius, machine.mouth.radius,
      Math.hypot(machine.anvil.pos.x-machine.globalPos.x, machine.anvil.pos.z-machine.globalPos.z)+machine.anvil.radius);
    for (const field of machine.fields) {
      const center = killMachineFieldCenter(machine, field);
      bound = Math.max(bound, Math.hypot(center.x-machine.globalPos.x, center.z-machine.globalPos.z)+field.radius);
      const live = liveFields.find(item => item.id === field.id);
      if (phase.fieldActive) {
        const dir = killMachineFieldDir(machine, field);
        if (!live || live.sourceId !== machine.id || live.kind !== field.kind
          || live.radius !== field.radius || live.strength !== field.strength*phase.fieldStrengthScale
          || live.center?.x !== center.x || live.center?.z !== center.z
          || live.dir?.x !== dir.x || live.dir?.z !== dir.z) return null;
      } else if (live) return null;
    }
    if (phase.phase !== 'shutdown') {
      const mouthId = this._mouthIds.get(machine.id);
      const mouth = getDressingRow(state, mouthId);
      const dressing = active?.dressing?.find(row => row.id === mouthId && row.environmentalMachineryId === machine.id);
      const anvilRows = queryLane(state, 'asteroids', _machineryAnvilSurveyScratch, 'list');
      let anvil = null;
      for (let i = 0; i < anvilRows.length; i++) {
        const entity = anvilRows[i];
        if (entity && entity.alive !== false
          && entity.data?.killMachineAnvilId === machine.anvil.id
          && entity.data?.killMachineId === machine.id) { anvil = entity; break; }
      }
      _machineryAnvilSurveyScratch.length = 0;
      if (!dressing || !mouth || mouth !== visit.mouth || mouth.alive === false
        || mouth.data?.placeId !== machine.placeId || mouth.data?.sectorId !== machine.sectorId
        || !anvil || anvil !== visit.anvil
        || state.entities.get(anvil.id) !== anvil || anvil.type !== 'asteroid'
        || !Number.isFinite(anvil.hull) || anvil.hull <= 0) return null;
      for (const body of [mouth, anvil]) {
        if (!Number.isFinite(body.pos?.x) || !Number.isFinite(body.pos?.z)
          || !Number.isFinite(body.radius) || body.radius <= 0) return null;
        bound = Math.max(bound, Math.hypot(body.pos.x-machine.globalPos.x, body.pos.z-machine.globalPos.z)+body.radius);
      }
    }
    // A circle containing the whole cone is intentionally conservative: 14+96=110 WU.
    // Expand by the pilot's actual hull radius and a 2 WU exterior gap; no point-only safety.
    const hullRadius = Math.max(player.radius, Number.isFinite(player.physicsBody?.radius) ? player.physicsBody.radius : 0);
    const safeRadius = bound + hullRadius + 2;
    if (Math.hypot(player.pos.x-machine.globalPos.x, player.pos.z-machine.globalPos.z) <= safeRadius) return null;
    return Object.freeze({ machineId: machine.id, phase: phase.phase, remainingS: phase.remainingS,
      safeRadius, generation: visit.generation, shutdownCause: this._killMachineShutdown(machine, state)?.cause || null });
  },

  _killMachineShutdown(machine, state = this.state) {
    const record = state?.world?.discovery?.[machine.sectorId]?.machineShutdowns?.[machine.id];
    return record && Object.hasOwn(KILL_MACHINE_SHUTDOWN_WORDS, record.cause) ? record : null;
  },

  _killMachinePhase(machine, state, out = null) {
    const phase = killMachinePhase(machine, simTimeOf(state), out);
    if (this._killMachineShutdown(machine, state)) {
      phase.phase = 'shutdown';
      phase.fieldActive = false;
      phase.fieldStrengthScale = 0;
      phase.remainingS = 0;
    }
    return phase;
  },

  // The world discovery overlay already survives sector retirement and Continue. Keep the
  // stop there, rather than in visit-local field bookkeeping that clear() deliberately drops.
  shutdownKillMachine(machineId, cause) {
    const state = this.state;
    if (!Object.hasOwn(ALL_KILL_MACHINE_BY_ID, machineId)
      || !Object.hasOwn(KILL_MACHINE_SHUTDOWN_WORDS, cause) || state?.mode !== 'flight') return false;
    const machine = ALL_KILL_MACHINE_BY_ID[machineId];
    if (state.world?.currentSectorId !== machine.sectorId || this._killMachineShutdown(machine)) return false;
    const previous = killMachinePhase(machine, simTimeOf(state)).phase;
    const discovery = state.world.discovery || (state.world.discovery = {});
    const sector = discovery[machine.sectorId] || (discovery[machine.sectorId] = {
      discovered: false, visitedCount: 0, pois: {},
    });
    const shutdowns = sector.machineShutdowns || (sector.machineShutdowns = {});
    shutdowns[machine.id] = { cause, atS: simTimeOf(state) };
    this._removeKillMachineFields(machine);
    this._updateKillMachinePlayerBoundary(state, machine, null, false);
    this._killCollateral.delete(machine.id);
    this._emitPhaseChanged({ siteId: machine.id, kind: 'killMachine', previous,
      phase: 'shutdown', remainingS: 0, cause });
    this.bus?.emit('toast', {
      text: `${machine.mouth?.name || 'Industrial machine'} ${KILL_MACHINE_SHUTDOWN_WORDS[cause]}`,
      kind: 'success', ttl: 4,
    });
    return true;
  },

  _onKillMachineDeath(receipt) {
    const entity = this.state?.entities?.get(receipt?.id);
    retireWeatherMeteor(this.state, entity);
    const machine = ALL_KILL_MACHINE_BY_ID[entity?.data?.killMachineId];
    // Mining publishes before setting alive=false; depleted HP is the shared death fact.
    // An unrelated death or a sector unload must never be interpreted as a power cut.
    if (!machine || entity?.type !== 'asteroid' || !Number.isFinite(entity.hull) || entity.hull > 0
      || entity.data.killMachineAnvilId !== machine.anvil.id) return false;
    return this.shutdownKillMachine(machine.id, 'machine_destroyed');
  },

  _updateKillMachines(state, machines, entering) {
    const rule = SECTOR_PHYSICAL_LAW_BY_ID[state.world?.currentSectorId];
    if (rule && this._announcedSectorLaw !== rule.id) {
      this._announcedSectorLaw = rule.id;
      this.bus.emit('toast', { text: `${rule.mouth.name} · ${rule.rule}`, kind: 'info', ttl: 5 });
      this.bus.emit('sector:physicalLaw', { sectorId: rule.sectorId, machineId: rule.id, rule: rule.rule });
    }
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (entering) this._retireKillMachinesOutside(machines);
    for (const machine of machines) {
      const phase = this._killMachinePhase(machine, state, this._killPhaseOut);
      if (phase.fieldActive) this._upsertKillMachineFields(machine, phase);
      else this._removeKillMachineFields(machine);
      if (phase.phase !== 'shutdown') {
        this._ensureAnvil(machine);
        this._ensureMachineMouth(machine);
      }
      this._updateKillMachinePlayerBoundary(state, machine, player, phase.fieldActive);
      this._noteKillCollateral(state, machine, player, phase);
      if (machine === RIFT_FISSURE_CRACKER) {
        const previous = this._fissureVisit;
        const fieldOwner = this._fieldsSystem();
        const sameVisit = previous?.active === state.world?.activeSector && previous?.epoch === state.world?.enterSerial
          && previous?.fieldOwner === fieldOwner && previous?.kernel === fieldOwner?._kernel;
        let anvil = (sameVisit && previous.anvil) || null;
        if (!anvil) {
          const anvilRows = queryLane(state, 'asteroids', _machineryAnvilVisitScratch, 'list');
          for (let i = 0; i < anvilRows.length; i++) {
            const entity = anvilRows[i];
            if (entity && entity.alive !== false
              && entity.data?.killMachineAnvilId === machine.anvil.id
              && entity.data?.killMachineId === machine.id) { anvil = entity; break; }
          }
          _machineryAnvilVisitScratch.length = 0;
        }
        this._fissureVisit = {
          active: state.world?.activeSector, epoch: state.world?.enterSerial, tick: state.tick, atS: simTimeOf(state),
          fieldOwner, kernel: fieldOwner?._kernel, generation: sameVisit ? previous.generation : {},
          // Retain admitted object identity across ticks; reused numeric IDs are not admission.
          mouth: (sameVisit && previous.mouth) || getDressingRow(state, this._mouthIds.get(machine.id)) || null,
          anvil,
        };
      }
    }
  },

  _retireKillMachinesOutside(live) {
    for (const machine of ALL_KILL_MACHINES) {
      if (live.includes(machine)) continue;
      this._removeKillMachineFields(machine);
      if (this._killPlayerInside.has(machine.id)) {
        this._emitHazardBoundary(false, machine.hazardType, machine.id, machine.id, 'wrong_sector',
          { intensity: MACHINERY_STORM_INTENSITY.killMachine });
        this._killPlayerInside.delete(machine.id);
      }
      this._mouthIds.delete(machine.id);
    }
  },

  // The jaw is an existing kit body. World already knows how to place one; this adapter
  // asks once per visit for any machine that names a `mouth`, so Ceres mouths stay as they
  // are (their shells come from occupationalYardDressing.js, not this path).
  _ensureMachineMouth(machine) {
    if (!machine || !machine.mouth || this._mouthIds.has(machine.id)) return;
    const world = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('world')
      : null;
    const active = this.state && this.state.world && this.state.world.activeSector;
    const sector = this.state && this.state.world && this.state.world.sectors
      ? this.state.world.sectors[machine.sectorId]
      : null;
    if (!world || typeof world._spawnPlaceProp !== 'function' || !active || !sector) return;
    if (this.state.world.currentSectorId !== machine.sectorId) return;
    // A bare activeSector (headless harnesses and pre-entry boots hand the default gameState
    // bag, which carries no dressing table) is not a materialized visit — the mouth prop has no
    // live sector bag to track, so asking world to place it would orphan the row and crash on
    // the bag's missing dressing list. Reads below already tolerate the bare shape.
    if (!Array.isArray(active.dressing)) return;
    const existing = (active.dressing || []).find((row) => row.environmentalMachineryId === machine.id);
    if (existing) {
      this._mouthIds.set(machine.id, existing.id);
      return;
    }
    const ent = world._spawnPlaceProp(active, sector, machine.placeId, {
      x: machine.globalPos.x,
      z: machine.globalPos.z,
    }, {
      rot: machine.rot,
      name: machine.mouth.name,
      radius: machine.mouth.radius,
      worldOneOff: true,
    });
    if (ent && ent.id != null) {
      this._mouthIds.set(machine.id, ent.id);
      const row = (active.dressing || []).find((item) => item.id === ent.id);
      if (row) row.environmentalMachineryId = machine.id;
    }
  },

  _updateAperture(state) {
    const simTime = simTimeOf(state);
    const occupied = this._apertureOccupied(state);
    if (occupied) {
      if (this._apertureJammedAtS == null) this._apertureJammedAtS = simTime;
    } else if (this._apertureJammedAtS != null) {
      const hold = aperturePhase(simTime, {
        occupied: false,
        jammedAtS: this._apertureJammedAtS,
      });
      if (hold.phase !== 'jam') this._apertureJammedAtS = null;
    }
    const phase = aperturePhase(simTime, {
      occupied,
      jammedAtS: this._apertureJammedAtS,
    }, this._aperturePhaseOut);
    if (phase.fieldActive) this._upsertApertureFields(phase);
    else this._removeApertureFields();
    const wantPlug = phase.fieldActive && phase.fieldStrengthScale > 0 && !occupied;
    // The door drives home only into an empty throat: spawning the plug mass into a
    // live body made the solver eject it through the exit — the bite read as the door
    // throwing the jam, or a transiting reinforcement, out the wrong side.
    if (wantPlug) {
      if (this._aperturePlugThroatClear(state)) this._ensureAperturePlug();
    } else {
      this._releaseAperturePlug();
    }
    this._publishAperturePhase(phase);
    this._updateAperturePlayerBoundary(state, phase);
    this._publishApertureIndustry(state, phase);
  },

  _apertureOccupied(state) {
    // The hash only holds activity-classified bodies, and the mouth is a fixed world point:
    // when the player is far enough away that the mouth lies outside the classify bubble, a
    // parked occupant is dormant and absent from the hash. Gate the query on coverage —
    // mouth circle inside the classify circle — and scan occupant-type buckets when it is not.
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const reach = state && state.activityRuntime && Number.isFinite(state.activityRuntime.physicsReachWu)
      ? state.activityRuntime.physicsReachWu + NEAR_EXIT_PAD_WU
      : 0;
    const mouthDist = player && player.pos
      ? Math.hypot(player.pos.x - APERTURE_MOUTH_QUERY.x, player.pos.z - APERTURE_MOUTH_QUERY.z)
      : Infinity;
    const covered = mouthDist + APERTURE_MOUTH_QUERY.radius <= reach;
    this._apertureDeliveryCandidate = null;
    if (covered) {
      const nearby = queryNearbyEntities(
        state,
        APERTURE_MOUTH_QUERY,
        APERTURE_MOUTH_QUERY.radius,
        APERTURE_OCCUPANT_SCRATCH,
      );
      let occupant = null;
      for (let i = 0; i < nearby.length; i++) {
        const entity = nearby[i];
        if (!occupant && isApertureOccupant(entity)) occupant = entity;
        if (!this._apertureDeliveryCandidate && apertureDeliveryBody(entity)) {
          this._apertureDeliveryCandidate = entity;
        }
      }
      this._apertureLastOccupant = occupant;
      return !!occupant;
    }
    // Off-hash: a parked occupant is dormant and missing from the classify bubble.
    // Do not walk rocks, FX, or projectiles — only the three occupant types.
    const last = this._apertureLastOccupant;
    if (last && isApertureOccupant(last) && apertureOccupantIsLive(state, last)) return true;
    this._apertureLastOccupant = null;
    const rows = queryTypes(state, APERTURE_OCCUPANT_TYPES, _machineryApertureScratch, 'list');
    for (let i = 0; i < rows.length; i++) {
      const entity = rows[i];
      if (isApertureOccupant(entity)) {
        this._apertureLastOccupant = entity;
        _machineryApertureScratch.length = 0;
        return true;
      }
    }
    _machineryApertureScratch.length = 0;
    return false;
  },

  _upsertApertureFields(phase) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const createdAt = simTimeOf(this.state);
    for (const field of APERTURE_FIELDS) {
      const strength = field.strength * phase.fieldStrengthScale;
      const live = typeof system.hasExternal === 'function'
        ? system.hasExternal(field.id)
        : this._apertureFieldStrength.has(field.id);
      if (!live) {
        system.registerEnvironmental({
          ...field,
          driven: true, // the hangar mouth pins a wreck in it; idle drift would not
          strength,
          createdAt,
        });
        this._apertureFieldStrength.set(field.id, strength);
        continue;
      }
      if (this._apertureFieldStrength.get(field.id) === strength) continue;
      if (typeof system.updateExternal === 'function') {
        system.updateExternal(field.id, { strength });
      }
      this._apertureFieldStrength.set(field.id, strength);
    }
  },

  _removeApertureFields() {
    const system = this._fieldsSystem();
    for (const field of APERTURE_FIELDS) {
      const live = system && typeof system.hasExternal === 'function'
        ? system.hasExternal(field.id)
        : this._apertureFieldStrength.has(field.id);
      if (live && typeof system.unregisterExternal === 'function') {
        system.unregisterExternal(field.id);
      }
      this._apertureFieldStrength.delete(field.id);
    }
  },

  _aperturePlugThroatClear(state) {
    const nearby = queryNearbyEntities(
      state,
      APERTURE_PLUG_QUERY,
      APERTURE_PLUG_QUERY.radius,
      APERTURE_PLUG_SCRATCH,
    );
    for (let i = 0; i < nearby.length; i++) {
      const entity = nearby[i];
      if (!entity || entity.alive === false || entity.collides === false || !entity.pos) continue;
      if (entity.data && entity.data.aperturePlugId) continue;
      const radius = Number.isFinite(entity.radius) ? entity.radius : 0;
      const reach = APERTURE_PLUG.radius + radius;
      const dx = entity.pos.x - APERTURE_PLUG.pos.x;
      const dz = entity.pos.z - APERTURE_PLUG.pos.z;
      if (dx * dx + dz * dz < reach * reach) return false;
    }
    return true;
  },

  _ensureAperturePlug() {
    if (this._aperturePlugEnsured) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('environmentalMachinery:ensureAperturePlug', {
      id: APERTURE_PLUG.id,
      pos: APERTURE_PLUG.pos,
      radius: APERTURE_PLUG.radius,
      mass: APERTURE_PLUG.mass,
    });
    this._aperturePlugEnsured = true;
  },

  _releaseAperturePlug() {
    if (!this._aperturePlugEnsured) return;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('environmentalMachinery:releaseAperturePlug', { id: APERTURE_PLUG.id });
    }
    this._aperturePlugEnsured = false;
  },

  _updateAperturePlayerBoundary(state, phase) {
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const watching = !!(player && player.alive !== false && pointInsideAperture(player.pos)
      && (phase.fieldActive || phase.phase === 'open' || phase.phase === 'jam'));
    if (watching === this._aperturePlayerInside) return;
    this._aperturePlayerInside = watching;
    this._emitHazardBoundary(watching, HAZARD_TYPE, APERTURE_ID, APERTURE_ID, undefined, {
      intensity: MACHINERY_STORM_INTENSITY.aperture,
      remainingS: phase.remainingS,
      phase: phase.phase,
    });
  },

  // One haul request for a new redirect or a new unspawned repair. Traffic fills `receipt`
  // only after a hauler job and its actor exist; a missed dispatch leaves the ledger marker.
  _emitIndustryHaul(spec) {
    if (!this.bus || typeof this.bus.emit !== 'function' || !spec) return null;
    const sourceId = typeof spec.sourceId === 'string' ? spec.sourceId : '';
    const destinationId = typeof spec.destinationId === 'string' ? spec.destinationId : '';
    const commodityId = typeof spec.commodityId === 'string' ? spec.commodityId : '';
    const qty = Math.floor(Number(spec.qty));
    if (!sourceId || !destinationId || !commodityId || !Number.isSafeInteger(qty) || qty <= 0) return null;
    const receipt = { jobId: null, entityId: null };
    this.bus.emit('industry:haulRequested', {
      kind: spec.kind,
      sourceId,
      destinationId,
      commodityId,
      qty,
      orderId: typeof spec.orderId === 'string' ? spec.orderId : null,
      workerId: typeof spec.workerId === 'string' ? spec.workerId : null,
      receipt,
    });
    if (typeof receipt.jobId !== 'string' || !receipt.jobId || receipt.entityId == null) return null;
    return receipt;
  },

  // Site-side receiver result for the hangar mouth. A jam records a repair-parts offer and a
  // sorting job; it does not spawn a hull. traffic.js remains the only convoy writer.
  _publishApertureIndustry(state, phase) {
    if (!phase) return;
    const jammed = phase.phase === 'jam';
    if (!jammed) this._apertureJamAnnounced = false;
    const pendingSort = !!(this._industryLedger && this._industryLedger.sorting
      && this._industryLedger.sorting.status === 'open');
    const candidate = jammed
      ? (this._apertureLastOccupant || this._apertureDeliveryCandidate)
      : this._apertureDeliveryCandidate;
    if (!candidate && !jammed && !pendingSort) return;
    if (!this._industryLedger) {
      this._industryLedger = createIndustryLedger({
        capacity: APERTURE_RECEIVER.capacity,
        powerBudget: APERTURE_RECEIVER.powerBudget,
        refineDemand: APERTURE_RECEIVER.refineDemand,
        sortDemand: APERTURE_RECEIVER.sortDemand,
        simTime: simTimeOf(state),
      });
    }
    let ledger = this._industryLedger;
    const data = candidate && candidate.data || {};
    const entered = !!(candidate && candidate.pos && pointInsideApertureMouth(candidate.pos));
    const inVolume = !!(candidate && candidate.pos && pointInsideAperture(candidate.pos));
    const contact = evaluateReceiverAcceptance({
      phase: phase.phase,
      occupied: jammed || phase.occupied === true,
      entered,
      lipContact: inVolume && !entered,
      relativeSpeed: candidate && candidate.vel
        ? Math.hypot(Number(candidate.vel.x) || 0, Number(candidate.vel.z) || 0)
        : 0,
      bodyRadius: Number(candidate && candidate.radius) || 0,
      mouthHalfWidth: APERTURE_MOUTH.halfWidth,
      damaged: data.damagedEnvelope === true,
      damagedHalfWidthScale: APERTURE_RECEIVER.damagedHalfWidthScale,
      quantity: data.amount,
      capacity: APERTURE_RECEIVER.capacity,
      stored: ledger.stored,
      cargoClass: data.cargoClass || null,
      acceptsClasses: APERTURE_RECEIVER.classes,
      intakeClass: APERTURE_RECEIVER.intakeClass,
      obstructClass: APERTURE_RECEIVER.obstructClass,
      commodityId: data.commodityId || null,
      alternateDestinationId: APERTURE_RECEIVER.repairSourceId,
      mass: candidate && candidate.mass,
      maxRelativeSpeed: APERTURE_RECEIVER.maxRelativeSpeed,
      lot: data.lot || null,
      payloadPos: candidate && candidate.pos,
    });
    let committedDelivery = false;
    if (candidate && candidate.id != null) {
      const committed = commitReceiverAcceptance(ledger, contact, candidate.id);
      if (committed.committed) {
        committedDelivery = true;
        ledger = committed.ledger;
        const data = candidate.data;
        if (data && !Object.isFrozen(data)) {
          const left = Math.max(0, Math.floor(Number(data.amount) || 0) - committed.acceptedQty);
          writePickupRemainder(data, left);
          if (left <= 0 && (candidate.type === 'pickup' || candidate.type === 'payload')) {
            candidate.alive = false;
          }
        }
      }
    }
    if (contact.redirect && (!ledger.worker || ledger.worker.stage !== 'redirect')) {
      const redirected = redirectFullDepot(ledger, contact);
      ledger = redirected.ledger;
      if (redirected.redirected && redirected.worker) {
        const assigned = this._emitIndustryHaul({
          kind: 'redirect',
          sourceId: APERTURE_ID,
          destinationId: redirected.worker.destinationId,
          commodityId: redirected.worker.commodityId,
          qty: redirected.worker.qty,
          workerId: redirected.worker.id,
        });
        if (assigned) ledger = acknowledgeRedirectWorker(ledger);
      }
    }
    if (!jammed && ledger.sorting && ledger.sorting.status === 'open' && !this._apertureLastOccupant) {
      const resolved = resolveSortingJob(ledger, {
        action: 'remove',
        cargoClass: ledger.sorting.obstructClass,
        receiptId: 'occupancy-cleared',
      });
      ledger = resolved.ledger;
    }
    if (jammed) {
      if (!ledger.repair) {
        const reserved = reserveRepairOrder(ledger, {
          orderId: 'aperture-repair',
          commodityId: APERTURE_RECEIVER.repairCommodityId,
          qty: APERTURE_RECEIVER.repairQty,
          sourceId: APERTURE_RECEIVER.repairSourceId,
          destId: APERTURE_ID,
          simTime: simTimeOf(state),
        });
        ledger = reserved.ledger;
        if (!reserved.duplicate && reserved.order && reserved.order.spawned !== true) {
          const assigned = this._emitIndustryHaul({
            kind: 'repair-parts',
            sourceId: reserved.order.sourceId,
            destinationId: reserved.order.destId,
            commodityId: reserved.order.commodityId,
            qty: reserved.order.qty,
            orderId: reserved.order.orderId,
          });
          if (assigned) ledger = acknowledgeRepairOrder(ledger);
        }
      }
      if (!ledger.sorting) {
        ledger = offerSortingJob(ledger, {
          workerId: 'aperture-hauler',
          obstructClass: APERTURE_RECEIVER.obstructClass,
          validClass: APERTURE_RECEIVER.intakeClass,
          obstructionId: candidate && candidate.id != null ? String(candidate.id) : 'aperture-obstruction',
        }).ledger;
      }
      if (!ledger.shortage) {
        ledger = openOutage(ledger, {
          cause: 'receiver-jam',
          missingCommodity: APERTURE_RECEIVER.intakeClass,
          remedy: 'sort-or-repair-parts',
        }).ledger;
      }
    }
    if (ledger.power && ledger.power.priorityId) {
      ledger = { ...ledger, power: stepPowerPriority(ledger.power, Number(this._industryDt) || 0) };
    }
    this._industryLedger = ledger;
    this._industrySiteResult = projectIndustrySiteResult(ledger, contact);
    if (!candidate?.data || Object.isFrozen(candidate.data) || !contact.scanSentence) return;
    const changed = candidate.data.scanSentence !== contact.scanSentence;
    if (changed) candidate.data.scanSentence = contact.scanSentence;

    // The bay can jam offscreen and different bodies can take turns blocking the same
    // opening. Keep their scan stamps, but give the pilot one warning on approach.
    if (jammed) {
      if (this._apertureJamAnnounced) return;
      const pilot = state?.entities?.get(state.playerId);
      if (!pilot?.pos || pilot.alive === false || pilot.flags?.docked || state.ui?.docked) return;
      const bay = APERTURE_PLUG_QUERY;
      if (!(Math.hypot(pilot.pos.x - bay.x, pilot.pos.z - bay.z) <= bay.radius)) return;
    } else if (!changed) return;

    // A duplicate remainder can read "Accepted N" even when its ledger receipt was
    // already spent. Only real commits speak, and only warnings share the flap embargo.
    if ((contact.successCredit && !committedDelivery) || typeof this.bus?.emit !== 'function') return;
    if (contact.reason) {
      const now = simTimeOf(state);
      if (now - (this._apertureLastWarnToastAt ?? -Infinity) < APERTURE_WARN_TOAST_GAP_S) return;
      this._apertureLastWarnToastAt = now;
      if (jammed) this._apertureJamAnnounced = true;
    }
    this.bus.emit('toast', { text: contact.scanSentence, kind: contact.reason ? 'warn' : 'success', ttl: 4 });
  },

  chooseAperturePower(priorityId) {
    if (!this._industryLedger) {
      this._industryLedger = createIndustryLedger({
        capacity: APERTURE_RECEIVER.capacity,
        powerBudget: APERTURE_RECEIVER.powerBudget,
        refineDemand: APERTURE_RECEIVER.refineDemand,
        sortDemand: APERTURE_RECEIVER.sortDemand,
      });
    }
    this._industryLedger = {
      ...this._industryLedger,
      power: choosePowerPriority(this._industryLedger.power, priorityId),
    };
    this._industrySiteResult = projectIndustrySiteResult(
      this._industryLedger,
      this._industrySiteResult && this._industrySiteResult.contact,
    );
    return this._industryLedger.power.priorityId;
  },

  // Names who is already inside the working volume. Force and anvil contact stay the
  // damage path; this record grants no credit and does not despawn collateral.
  _noteKillCollateral(state, machine, player, phase) {
    if (!player || player.alive === false || !player.pos || !phase || phase.phase !== 'surge') return;
    if (!pointInsideKillMachine(machine, player.pos)) return;
    const occupants = [];
    const published = hasStepSpatialQuery(state);
    // Only a published step grid signals the broadphase; cold or standalone worlds
    // keep the roster walk (read-only — the borrowed list is never mutated or
    // reordered here, and the player stays the seeded first occupant).
    let found;
    if (published) {
      // A hazard disc centred on the player can miss far corners of the field
      // volume, so centre the published gather on the machine and bound every
      // field volume: centre offset from the machine origin plus the field's
      // extent from its own centre (sheet corners reach hypot(radius,
      // halfWidth); cone, well and repulsor fields reach field.radius). The
      // exact pointInsideKillMachine filter below still decides membership.
      let boundingRadius = 0;
      for (const field of machine.fields) {
        const center = killMachineFieldCenter(machine, field);
        const extent = field.kind === 'sheet'
          ? Math.hypot(field.radius, field.halfWidth)
          : field.radius;
        boundingRadius = Math.max(boundingRadius,
          Math.hypot(center.x - machine.globalPos.x, center.z - machine.globalPos.z) + extent);
      }
      found = queryNearbyEntities(state, machine.globalPos, boundingRadius, KILL_COLLATERAL_SCRATCH);
    } else {
      found = state?.entityList || [];
    }
    for (let i = 0; i < found.length; i++) {
      const entity = found[i];
      if (!entity || entity === player || entity.alive === false || !entity.pos) continue;
      if (!pointInsideKillMachine(machine, entity.pos)) continue;
      occupants.push({ id: entity.id, role: industryContactRole(state, entity), inside: true });
    }
    // The grid already returns stable id order.
    if (!published) occupants.sort(compareOccupantIds);
    occupants.unshift({ id: player.id, role: 'player', inside: true });
    if (!this._killCollateral) this._killCollateral = new Map();
    this._killCollateral.set(machine.id, judgeKillMachineCollateral({
      phase: phase.phase, occupants,
    }));
  },

  _updateReef(state) {
    const phase = pallasReefPhase(simTimeOf(state), this._reefPhaseOut);
    if (phase.fieldActive) this._upsertReefField(phase);
    else this._removeReefField();
    this._ensureReef();
    this._updateReefPlayerBoundary(state, phase.fieldActive);
  },

  _upsertReefField(phase) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const live = typeof system.hasExternal === 'function'
      ? system.hasExternal(PALLAS_REEF_FIELD.id)
      : this._reefFieldRegistered;
    if (!live) {
      system.registerEnvironmental({
        ...PALLAS_REEF_FIELD,
        driven: true, // a surge that pinballs the mine string, not idle drift
        strength: phase.fieldStrength,
        createdAt: simTimeOf(this.state),
      });
      this._reefFieldRegistered = true;
      this._reefFieldStrength = phase.fieldStrength;
      return;
    }
    this._reefFieldRegistered = true;
    if (this._reefFieldStrength === phase.fieldStrength) return;
    this._reefFieldPatch.strength = phase.fieldStrength;
    if (typeof system.updateExternal === 'function') {
      system.updateExternal(PALLAS_REEF_FIELD.id, this._reefFieldPatch);
    }
    this._reefFieldStrength = phase.fieldStrength;
  },

  _removeReefField() {
    const system = this._fieldsSystem();
    const live = system && typeof system.hasExternal === 'function'
      ? system.hasExternal(PALLAS_REEF_FIELD.id)
      : this._reefFieldRegistered;
    if (live && typeof system.unregisterExternal === 'function') {
      system.unregisterExternal(PALLAS_REEF_FIELD.id);
    }
    this._reefFieldRegistered = false;
    this._reefFieldStrength = null;
  },

  _ensureReef() {
    if (this._reefEnsured) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('environmentalMachinery:ensureReef', {
      siteId: PALLAS_REEF_SITE_ID,
      sectorId: PALLAS_REEF_SECTOR_ID,
    });
    this._reefEnsured = true;
  },

  _updateReefPlayerBoundary(state, fieldActive) {
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const inside = !!(fieldActive && player && player.alive !== false
      && pointInsidePallasReef(player.pos));
    if (inside === this._reefPlayerInside) return;
    this._reefPlayerInside = inside;
    this._emitHazardBoundary(inside, HAZARD_TYPE, PALLAS_REEF_FIELD.id, PALLAS_REEF_SITE_ID, undefined,
      { intensity: MACHINERY_STORM_INTENSITY.pallasReef });
  },

  _upsertField(phase) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const live = typeof system.hasExternal === 'function'
      ? system.hasExternal(CINDER_SLUICE_FIELD.id)
      : this._fieldRegistered;
    if (!live) {
      system.registerEnvironmental({
        ...CINDER_SLUICE_FIELD,
        strength: phase.fieldStrength,
        createdAt: phase.anchorS,
      });
      this._fieldRegistered = true;
      this._fieldStrength = phase.fieldStrength;
      return;
    }
    this._fieldRegistered = true;
    if (this._fieldStrength === phase.fieldStrength) return;
    this._fieldPatch.strength = phase.fieldStrength;
    system.updateExternal(CINDER_SLUICE_FIELD.id, this._fieldPatch);
    this._fieldStrength = phase.fieldStrength;
  },

  _removeField() {
    const system = this._fieldsSystem();
    const live = system && typeof system.hasExternal === 'function'
      ? system.hasExternal(CINDER_SLUICE_FIELD.id)
      : this._fieldRegistered;
    if (live && typeof system.unregisterExternal === 'function') {
      system.unregisterExternal(CINDER_SLUICE_FIELD.id);
    }
    this._fieldRegistered = false;
    this._fieldStrength = null;
  },

  _upsertKillMachineFields(machine, phase) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const createdAt = simTimeOf(this.state);
    for (const field of machine.fields) {
      const strength = field.strength * phase.fieldStrengthScale;
      const live = typeof system.hasExternal === 'function'
        ? system.hasExternal(field.id)
        : this._killFieldStrength.has(field.id);
      if (!live) {
        system.registerEnvironmental({
          id: field.id,
          kind: field.kind,
          center: killMachineFieldCenter(machine, field),
          dir: killMachineFieldDir(machine, field),
          radius: field.radius,
          strength,
          falloff: field.falloff,
          halfAngleRad: field.halfAngleRad,
          edgeSoftRad: field.edgeSoftRad,
          halfWidth: field.halfWidth,
          sourceId: machine.id,
          team: null,
          createdAt,
          driven: true,
        });
        this._killFieldStrength.set(field.id, strength);
        continue;
      }
      if (this._killFieldStrength.get(field.id) === strength) continue;
      if (typeof system.updateExternal === 'function') {
        system.updateExternal(field.id, { strength });
      }
      this._killFieldStrength.set(field.id, strength);
    }
  },

  _removeKillMachineFields(machine) {
    const system = this._fieldsSystem();
    for (const field of machine.fields) {
      const live = system && typeof system.hasExternal === 'function'
        ? system.hasExternal(field.id)
        : this._killFieldStrength.has(field.id);
      if (live && typeof system.unregisterExternal === 'function') {
        system.unregisterExternal(field.id);
      }
      this._killFieldStrength.delete(field.id);
    }
  },

  _ensureAnvil(machine) {
    const anvilId = machine.anvil.id;
    if (this._anvilsEnsured.has(anvilId)) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('environmentalMachinery:ensureAnvil', {
      id: anvilId,
      machineId: machine.id,
      pos: machine.anvil.pos,
      radius: machine.anvil.radius,
      mass: machine.anvil.mass,
    });
    this._anvilsEnsured.add(anvilId);
  },

  _updatePlayerBoundary(state, fieldActive) {
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const inside = !!(fieldActive && player && player.alive !== false
      && pointInsideCinderSluice(player.pos));
    if (inside === this._playerInside) return;
    this._playerInside = inside;
    this._emitHazardBoundary(inside, HAZARD_TYPE, CINDER_SLUICE_FIELD.id, CINDER_SLUICE_SITE_ID, undefined,
      { intensity: MACHINERY_STORM_INTENSITY.cinderSluice });
  },

  _updateKillMachinePlayerBoundary(state, machine, player, fieldActive) {
    const inside = !!(fieldActive && player && player.alive !== false
      && pointInsideKillMachine(machine, player.pos));
    const wasInside = this._killPlayerInside.has(machine.id);
    if (inside === wasInside) return;
    if (inside) this._killPlayerInside.add(machine.id);
    else this._killPlayerInside.delete(machine.id);
    this._emitHazardBoundary(inside, machine.hazardType, machine.id, machine.id, undefined,
      { intensity: MACHINERY_STORM_INTENSITY.killMachine });
  },

  // Every boundary this adapter measures is the player's hull: each _update*PlayerBoundary
  // caller resolves state.playerId and tests that hull against the field, and the shutdown /
  // sector-exit clears only fire when the player was inside. Name the hull on the receipt —
  // the picture's storm read (vfx, resolveStormCrossingBeat / resolveStormDepartureBeat) and
  // the HUD pill guard both drop an anonymous receipt as "not mine", which is exactly how a
  // machine's kill field used to stay silent on the hull while the identical chart storm
  // spoke. `intensity` is the family's authored severity (MACHINERY_STORM_INTENSITY) so the
  // field edge and its charted approach circle read as one storm, never a downgrade.
  _emitHazardBoundary(inside, zoneType, zoneId, siteId, why, extras) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const entityId = this.state && this.state.playerId != null ? this.state.playerId : null;
    const intensity = extras && Number.isFinite(extras.intensity) ? extras.intensity : null;
    if (inside) {
      this.bus.emit('hazard:enter', {
        entityId,
        zoneType,
        zoneId,
        siteId,
        intensity,
        remainingS: extras && Number.isFinite(extras.remainingS) ? extras.remainingS : null,
        phase: extras && extras.phase ? extras.phase : null,
      });
      return;
    }
    this.bus.emit('hazard:exit', { entityId, zoneType, zoneId, siteId, why, intensity });
  },

  _publishPhaseTransition(phase) {
    if (phase.phase === this._lastPhase && phase.regulated === this._lastRegulated) return;
    const previous = this._lastPhase;
    this._lastPhase = phase.phase;
    this._lastRegulated = phase.regulated;
    this._emitPhaseChanged({
      siteId: CINDER_SLUICE_SITE_ID,
      kind: 'current',
      previous,
      phase: phase.phase,
      regulated: phase.regulated,
      remainingS: phase.remainingS,
    });
  },

  _publishWeatherPhase(volume, phase) {
    const previous = this._weatherLastPhase.get(volume.id);
    if (previous === phase.phase) return;
    this._weatherLastPhase.set(volume.id, phase.phase);
    // Inactive seasons are not a local weather event. Otherwise their initial calm receipt
    // overwrites a real storm's HUD clock, despite carrying no force or blackout here.
    if (volume.seasonal && phase.phase === 'calm' && previous !== 'surge' && previous !== 'warning') return;
    this._emitPhaseChanged({
      siteId: volume.id,
      kind: 'weather',
      role: volume.role,
      previous: previous || null,
      phase: phase.phase,
      remainingS: phase.remainingS,
    });
  },

  _publishAperturePhase(phase) {
    if (this._apertureLastPhase === phase.phase) return;
    const previous = this._apertureLastPhase;
    this._apertureLastPhase = phase.phase;
    this._emitPhaseChanged({
      siteId: APERTURE_ID,
      kind: 'aperture',
      previous,
      phase: phase.phase,
      remainingS: phase.remainingS,
      occupied: phase.occupied,
    });
  },

  _emitPhaseChanged(payload) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('environmentalMachinery:phaseChanged', payload);
  },

  _clearCinder(why) {
    this._removeField();
    if (this._playerInside) {
      this._emitHazardBoundary(false, HAZARD_TYPE, CINDER_SLUICE_FIELD.id, CINDER_SLUICE_SITE_ID, why,
        { intensity: MACHINERY_STORM_INTENSITY.cinderSluice });
    }
    this._playerInside = false;
    this._lastPhase = null;
    this._lastRegulated = null;
  },

  _clearKillMachines(why) {
    this._fissureVisit = null;
    for (const machine of ALL_KILL_MACHINES) {
      this._removeKillMachineFields(machine);
      if (this._killPlayerInside.has(machine.id)) {
        this._emitHazardBoundary(false, machine.hazardType, machine.id, machine.id, why,
          { intensity: MACHINERY_STORM_INTENSITY.killMachine });
      }
    }
    this._killPlayerInside.clear();
    this._killFieldStrength.clear();
    this._anvilsEnsured.clear();
    this._mouthIds.clear();
  },

  _clearAperture(why) {
    this._removeApertureFields();
    this._releaseAperturePlug();
    if (this._aperturePlayerInside) {
      this._emitHazardBoundary(false, HAZARD_TYPE, APERTURE_ID, APERTURE_ID, why,
        { intensity: MACHINERY_STORM_INTENSITY.aperture });
    }
    this._aperturePlayerInside = false;
    this._apertureJammedAtS = null;
    this._apertureLastPhase = null;
    this._apertureJamAnnounced = false;
    this._apertureLastWarnToastAt = null;
  },

  _clearReef(why) {
    this._removeReefField();
    if (this._reefPlayerInside) {
      this._emitHazardBoundary(false, HAZARD_TYPE, PALLAS_REEF_FIELD.id, PALLAS_REEF_SITE_ID, why,
        { intensity: MACHINERY_STORM_INTENSITY.pallasReef });
    }
    this._reefPlayerInside = false;
    this._reefEnsured = false;
  },

  _updateWeather(state) {
    const simTime = simTimeOf(state);
    const sectorId = state && state.world && state.world.currentSectorId;
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    for (const volume of weatherVolumesForSector(sectorId)) {
      const phase = weatherPhase(volume, simTime, this._weatherPhaseOut);
      updateWeatherMeteors(this, volume, phase);
      if (phase.fieldActive) this._upsertWeatherField(volume, phase);
      else this._removeWeatherField(volume);
      this._publishWeatherPhase(volume, phase);
      this._updateWeatherPlayerBoundary(volume, player, phase);
    }
    const blackout = ionStormBlackout(state, player);
    if (blackout !== this._ionStormBlackout) {
      this._ionStormBlackout = blackout;
      this.bus?.emit('weather:ionBlackout', { active: blackout, sectorId });
      if (blackout) this.bus?.emit('audio:cue', { id: 'sfx_travel_interdiction', gain: 0.35 });
    }
    // The front table steps the stream: the rock_stream row IS the source of its sector,
    // path, speed, band and cadence. No row, no stream.
    const rockRow = WEATHER_FRONT_TABLE.find((row) => row.kind === 'rock_stream');
    if (rockRow && sectorId === rockRow.sectorId) this._updateRockStream(state, rockRow);
    else this._retireRockStreamBodies();
  },

  // The rock-stream front: one weather front among the volumes above, not a second system.
  // Warning draws the leading edge — the same environmental sheet the ion storm registers,
  // riding at warning strength ahead of the rocks — and announces the heading and the lane
  // arrival. Surge flows the pass of hazard rock bodies in along that edge and registers the
  // full sheet. Calm drops the sheet but lets the rocks coast out; they retire only once
  // they have left the lane's reach, never on screen at calm.
  _updateRockStream(state, row) {
    const simTime = simTimeOf(state);
    const front = rockStreamFrontAt(simTime, this._rockStreamFrontOut, row);
    if (front.phase !== this._rockStreamPhase) {
      const previous = this._rockStreamPhase;
      this._rockStreamPhase = front.phase;
      this._emitPhaseChanged({
        siteId: row.id, kind: 'weather', role: 'rock_stream',
        previous, phase: front.phase, remainingS: front.remainingS,
      });
      if (front.phase === 'warning' && this._rockStreamAnnouncedCycle !== front.cycleIndex) {
        this._rockStreamAnnouncedCycle = front.cycleIndex;
        const laneInS = front.centerAlong < 0 ? -front.centerAlong / row.speed : 0;
        this.bus?.emit('toast', {
          text: `Rock stream crossing the ${row.laneName} heading ${ROCK_STREAM_HEADING}`
            + ` — reaches the lane in ${Math.ceil(laneInS)} seconds.`,
          kind: 'info', ttl: 6,
        });
      }
    }
    if (front.phase === 'warning') {
      this._upsertRockStreamField(front, row, row.warningFieldStrength);
      this._retireExitedRockStreamRocks(state, row);
    } else if (front.phase === 'surge') {
      this._ensureRockStreamRocks(state, front, row);
      this._upsertRockStreamField(front, row, ROCK_STREAM_FIELD.strength);
    } else {
      this._removeRockStreamField();
      this._retireExitedRockStreamRocks(state, row);
    }
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const inside = front.phase === 'surge' && !!(player && player.alive !== false
      && pointInsideRockStreamBand(player.pos, simTime));
    if (inside !== this._rockStreamPlayerInside) {
      this._rockStreamPlayerInside = inside;
      this._emitHazardBoundary(inside, 'debris_current', row.id,
        row.id, undefined, {
          intensity: MACHINERY_STORM_INTENSITY.weather,
          remainingS: front.remainingS, phase: front.phase,
        });
    }
  },

  // Rocks are hazard bodies (hazard + hazardKind, the markers isContactHazardBody reads), so
  // a rock flown or towed into a ship deals full contact damage and can kill — and a kill on
  // a hostile that engaged the player is credited to the player by collisionConsequences.
  // Rocks carry no persistent/stable identity: a save drops them, and a load remints the
  // front fresh from the saved clock. There is no adoption scan because there is nothing
  // restored to adopt.
  _ensureRockStreamRocks(state, front, row) {
    const rocks = this._rockStreamRocks;
    if (!rocks) return;
    const spawn = this._weatherHelpers?.spawnEntity;
    if (typeof spawn !== 'function') return;
    const simTime = simTimeOf(state);
    const surgeElapsedS = front.elapsedS - row.cycle.warningS;
    const stepS = row.spawnStaggerS / Math.max(1, row.rockCount);
    const slots = rockStreamRockSlots(front.cycleIndex);
    for (let i = 0; i < slots.length; i++) {
      const key = rockStreamKey(front.cycleIndex, i);
      if (rocks.has(key)) continue; // live or spent this pass: never reminted mid-pass
      if (surgeElapsedS < i * stepS) break; // the pass flows in along the edge, rock by rock
      const slot = slots[i];
      const pos = this._rockStreamSpawnPos(state, front, slot);
      const entity = spawn({
        type: 'asteroid',
        pos,
        vel: { x: front.dir.x * front.speed, z: front.dir.z * front.speed },
        radius: slot.radius,
        mass: row.rockMass,
        hull: row.rockHull,
        hullMax: row.rockHull,
        collides: true,
        homeSectorId: row.sectorId,
        physicsBody: {
          schemaVersion: 1, dynamic: true, mass: row.rockMass,
          radius: slot.radius, inertiaY: Math.round(slot.radius * slot.radius * 2),
          material: 'rock', shape: 'ball', revision: 0,
        },
        data: {
          typeId: 'ast_rock', tier: 1, tierCap: 2, oreHP: row.rockHull,
          oreHPMax: row.rockHull, yieldU: 14, size: Math.round(slot.radius),
          pctEjected: 0, isChunk: false, fieldId: row.id,
          hazard: true, hazardKind: 'rock_stream',
          rockStreamKey: key, rockStreamId: row.id,
          sectorId: row.sectorId, masslineTetherable: true,
        },
      });
      if (entity) {
        rocks.set(key, entity);
        this._rockStreamSpawnedAt.set(key, simTime);
      }
    }
  },

  // A slot a hull already sits on is shifted along the edge (perp) until it clears the hull,
  // so no rock spawns inside a ship. Bounded: at most eight shifts, then the last candidate.
  _rockStreamSpawnPos(state, front, slot) {
    let across = slot.across;
    for (let attempt = 0; attempt < 8; attempt++) {
      const pos = {
        x: front.center.x + front.dir.x * slot.along + front.perp.x * across,
        z: front.center.z + front.dir.z * slot.along + front.perp.z * across,
      };
      const blocker = this._rockStreamHullBlocker(state, pos, slot.radius);
      if (!blocker) return pos;
      const away = (pos.x - blocker.pos.x) * front.perp.x + (pos.z - blocker.pos.z) * front.perp.z;
      across += (away >= 0 ? 1 : -1) * (slot.radius + (Number(blocker.radius) || 0) + 12);
    }
    return {
      x: front.center.x + front.dir.x * slot.along + front.perp.x * across,
      z: front.center.z + front.dir.z * slot.along + front.perp.z * across,
    };
  },

  _rockStreamHullBlocker(state, pos, radius) {
    const rows = queryLane(state, 'shipLike', _machineryHullBlockerScratch, 'list');
    let blocker = null;
    for (let i = 0; i < rows.length; i++) {
      const entity = rows[i];
      if (!entity || entity.alive === false) continue;
      if (!entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) continue;
      const reach = radius + (Number(entity.radius) || 0) + 4;
      const dx = entity.pos.x - pos.x;
      const dz = entity.pos.z - pos.z;
      if (dx * dx + dz * dz < reach * reach) { blocker = entity; break; }
    }
    _machineryHullBlockerScratch.length = 0;
    return blocker;
  },

  _upsertRockStreamField(front, row, strength) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const patch = this._rockStreamFieldPatch;
    patch.center.x = front.center.x - front.dir.x * (row.bandDepth / 2);
    patch.center.z = front.center.z - front.dir.z * (row.bandDepth / 2);
    patch.strength = strength;
    const live = typeof system.hasExternal === 'function'
      ? system.hasExternal(ROCK_STREAM_FIELD.id) : false;
    if (!live) {
      system.registerEnvironmental({
        ...ROCK_STREAM_FIELD,
        strength,
        center: { x: patch.center.x, z: patch.center.z },
        dir: { x: front.dir.x, z: front.dir.z },
        createdAt: simTimeOf(this.state),
      });
      return;
    }
    if (typeof system.updateExternal === 'function') system.updateExternal(ROCK_STREAM_FIELD.id, patch);
  },

  // Coast-out retirement: a rock leaves the tracked pass only once it has flown past the
  // lane-side end of its travel (plus the row's outbound margin) or has been aloft longer
  // than the row allows. Iterates the tracked map only.
  _retireExitedRockStreamRocks(state, row) {
    const rocks = this._rockStreamRocks;
    if (!rocks || !rocks.size) return;
    const simTime = simTimeOf(state);
    const remove = this._weatherHelpers?.removeEntity;
    const retireAlong = row.travelAlong + row.outboundMargin;
    for (const [key, entity] of rocks) {
      if (!entity || entity.alive === false) {
        rocks.delete(key);
        this._rockStreamSpawnedAt.delete(key);
        continue;
      }
      const dx = (Number(entity.pos && entity.pos.x) || 0) - row.globalCenter.x;
      const dz = (Number(entity.pos && entity.pos.z) || 0) - row.globalCenter.z;
      const along = dx * row.dir.x + dz * row.dir.z;
      const spawnedAt = this._rockStreamSpawnedAt.get(key);
      const aloftTooLong = spawnedAt != null && simTime - spawnedAt > row.outboundMaxS;
      if (along <= retireAlong && !aloftTooLong) continue;
      if (typeof remove === 'function') remove(entity.id, { immediate: true });
      else entity.alive = false;
      rocks.delete(key);
      this._rockStreamSpawnedAt.delete(key);
    }
  },

  _removeRockStreamField() {
    const system = this._fieldsSystem();
    if (system && typeof system.hasExternal === 'function'
      && system.hasExternal(ROCK_STREAM_FIELD.id)
      && typeof system.unregisterExternal === 'function') {
      system.unregisterExternal(ROCK_STREAM_FIELD.id);
    }
  },

  // Retire the pass: every tracked body, the sheet, and the boundary receipt. Iterates the
  // tracked map only. Called when the front passes, the sector changes, or weather clears.
  _retireRockStreamBodies() {
    const rocks = this._rockStreamRocks;
    if (rocks && rocks.size) {
      const remove = this._weatherHelpers?.removeEntity;
      for (const entity of rocks.values()) {
        if (!entity || entity.alive === false) continue;
        if (typeof remove === 'function') remove(entity.id, { immediate: true });
        else entity.alive = false;
      }
      rocks.clear();
    }
    if (this._rockStreamSpawnedAt) this._rockStreamSpawnedAt.clear();
    this._removeRockStreamField();
    if (this._rockStreamPlayerInside) {
      this._emitHazardBoundary(false, 'debris_current', ROCK_STREAM_FIELD.sourceId,
        ROCK_STREAM_FIELD.sourceId, 'front_passed', { intensity: MACHINERY_STORM_INTENSITY.weather });
      this._rockStreamPlayerInside = false;
    }
  },

  _clearRockStream(why) {
    this._retireRockStreamBodies();
    this._rockStreamPhase = null;
    this._rockStreamAnnouncedCycle = null;
    void why;
  },

  // Orchard weather follows only the existing durable row and resident frame. The gust is a
  // temporary field-kernel cone; calm/forecast have no registered force volume, and no saved
  // timer or direct velocity/impulse writer is introduced here.
  _updateOrchard(state) {
    const row = normalizeOrchardRecord(state?.sites?.anvilOrchard);
    if (!row || row.frameStatus === 'destroyed' || !orchardHistoryFitsTick(row, state.tick)) {
      this._removeOrchardField();
      this._orchardLastPhase = null;
      return;
    }
    const phase = orchardPhase(row, state.tick);
    const entities = state.entities;
    let frame = null;
    const residentId = state.planet?.orchardFrameId;
    if (entities && typeof entities.get === 'function' && residentId != null) frame = entities.get(residentId);
    if (!frame || frame.alive === false || !isOrchardFrame(frame)) {
      frame = null;
      const frameRows = queryLane(state, 'wrecks', _machineryOrchardFrameScratch, 'map');
      for (let i = 0; i < frameRows.length; i++) {
        const candidate = frameRows[i];
        if (candidate?.alive !== false && isOrchardFrame(candidate)
          && candidate.data?.worldRecordId === ORCHARD_G.worldRecordId) {
          frame = candidate;
          break;
        }
      }
      _machineryOrchardFrameScratch.length = 0;
    }
    const exactFrame = frame && frame.data?.worldRecordId === ORCHARD_G.worldRecordId;
    if (exactFrame && phase?.phase === 'calm') {
      // Re-arm a native close only after ordinary service admission. This deliberately lives on
      // the normal route tick (never a deserialize/restore hook), so native owner validation sees
      // the current exact frame, finite row, and socket pose before it creates an intent.
      let facade;
      try { facade = this.registry?.get?.('physics'); } catch (_) { facade = null; }
      const nativeOwner = facade?._sg02;
      if (typeof nativeOwner?.requestOrchardFiniteClose === 'function') {
        for (const socket of row.sockets) {
          if ((socket.status === 'delivered' || socket.status === 'lost') && socket.handoff === 'ready'
            && (socket.operation === 'open' || socket.operation === 'closing')) {
            try { nativeOwner.requestOrchardFiniteClose(frame, socket.socket, state); } catch (_) {}
          }
        }
      }
    }
    if (phase?.phase === 'gust' && exactFrame) {
      this._upsertOrchardField(frame);
    } else {
      this._removeOrchardField();
    }
    this._orchardLastPhase = phase?.phase || null;
  },

  _upsertOrchardField(frame) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const geometry = anvilOrchardGustGeometry(frame, this._orchardGeometry);
    if (!geometry) { this._removeOrchardField(); return; }
    const id = ANVIL_ORCHARD_GUST_PROFILE.id;
    const live = typeof system.hasExternal === 'function'
      ? system.hasExternal(id)
      : this._orchardFieldRegistered;
    if (!live) {
      system.registerEnvironmental({
        id,
        kind: ANVIL_ORCHARD_GUST_PROFILE.kind,
        center: { x: geometry.center.x, z: geometry.center.z },
        dir: { x: geometry.dir.x, z: geometry.dir.z },
        radius: ANVIL_ORCHARD_GUST_PROFILE.radius,
        strength: ANVIL_ORCHARD_GUST_PROFILE.strength,
        falloff: ANVIL_ORCHARD_GUST_PROFILE.falloff,
        halfAngleRad: ANVIL_ORCHARD_GUST_PROFILE.halfAngleRad,
        edgeSoftRad: ANVIL_ORCHARD_GUST_PROFILE.edgeSoftRad,
        sourceId: ANVIL_ORCHARD_GUST_PROFILE.sourceId,
        team: ANVIL_ORCHARD_GUST_PROFILE.team,
        createdAt: simTimeOf(this.state),
      });
      this._orchardFieldRegistered = typeof system.hasExternal === 'function'
        ? system.hasExternal(id) : true;
      return;
    }
    this._orchardFieldRegistered = true;
    this._orchardFieldPatch.center.x = geometry.center.x;
    this._orchardFieldPatch.center.z = geometry.center.z;
    this._orchardFieldPatch.dir.x = geometry.dir.x;
    this._orchardFieldPatch.dir.z = geometry.dir.z;
    if (typeof system.updateExternal === 'function') system.updateExternal(id, this._orchardFieldPatch);
  },

  _removeOrchardField() {
    const system = this._fieldsSystem();
    const id = ANVIL_ORCHARD_GUST_PROFILE.id;
    const live = system && typeof system.hasExternal === 'function'
      ? system.hasExternal(id) : this._orchardFieldRegistered;
    if (live && typeof system?.unregisterExternal === 'function') system.unregisterExternal(id);
    this._orchardFieldRegistered = false;
  },

  _clearOrchard() {
    this._removeOrchardField();
    this._orchardLastPhase = null;
  },

  _onOrchardPodDestroyed(receipt) {
    const entity = receipt?.entity;
    const data = entity?.data;
    const parts = typeof data?.worldRecordId === 'string' ? data.worldRecordId.split(':') : [];
    // Destruction is a positive lifecycle receipt; never infer loss from a missing resident.
    // Native owner still validates the current exact lease, saved lot, and destroyed entity.
    if (!entity || receipt.id !== entity.id || entity.alive !== false || entity.type !== 'payload'
      || data?.orchardId !== ANVIL_ORCHARD.id || data?.orchardKind !== 'pod'
      || data.identityKey !== data.worldRecordId || parts.length !== 3 || parts[0] !== ANVIL_ORCHARD.id
      || !['0', '1', '2'].includes(parts[1]) || !['1', '2', '3', '4'].includes(parts[2])
      || data.authoredAssetId !== ORCHARD_G.pod.assetId
      || data.authoredPayloadAssetId !== ORCHARD_G.pod.assetId) return false;
    const state = this.state;
    let frame = state?.entities?.get?.(state?.planet?.orchardFrameId);
    if (!frame || frame.alive === false || !isOrchardFrame(frame)) {
      frame = null;
      const frameRows = queryLane(state, 'wrecks', _machineryOrchardPodFrameScratch, 'map');
      for (let i = 0; i < frameRows.length; i++) {
        const candidate = frameRows[i];
        if (candidate?.alive !== false && isOrchardFrame(candidate)
          && candidate.data?.worldRecordId === ORCHARD_G.worldRecordId) { frame = candidate; break; }
      }
      _machineryOrchardPodFrameScratch.length = 0;
    }
    if (!frame) return false;
    let facade;
    try { facade = this.registry?.get?.('physics'); } catch (_) { return false; }
    const owner = facade?._sg02;
    if (typeof owner?.commitOrchardPodLoss !== 'function') return false;
    try { return owner.commitOrchardPodLoss(frame, entity, state, receipt) === true; } catch (_) { return false; }
  },

  _upsertWeatherField(volume, phase) {
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const field = volume.field;
    const strength = field.strength * phase.fieldStrengthScale;
    const live = typeof system.hasExternal === 'function'
      ? system.hasExternal(field.id)
      : this._weatherFieldStrength.has(field.id);
    if (!live) {
      system.registerEnvironmental({
        ...field,
        strength,
        createdAt: simTimeOf(this.state),
      });
      this._weatherFieldStrength.set(field.id, strength);
      return;
    }
    if (this._weatherFieldStrength.get(field.id) === strength) return;
    if (typeof system.updateExternal === 'function') {
      system.updateExternal(field.id, { strength });
    }
    this._weatherFieldStrength.set(field.id, strength);
  },

  _removeWeatherField(volume) {
    const system = this._fieldsSystem();
    const fieldId = volume.field.id;
    const live = system && typeof system.hasExternal === 'function'
      ? system.hasExternal(fieldId)
      : this._weatherFieldStrength.has(fieldId);
    if (live && typeof system.unregisterExternal === 'function') {
      system.unregisterExternal(fieldId);
    }
    this._weatherFieldStrength.delete(fieldId);
  },

  _updateWeatherPlayerBoundary(volume, player, phase) {
    const inside = !!(phase.fieldActive && player && player.alive !== false
      && pointInsideWeatherVolume(volume, player.pos));
    const wasInside = this._weatherPlayerInside.has(volume.id);
    if (inside === wasInside) return;
    if (inside) this._weatherPlayerInside.add(volume.id);
    else this._weatherPlayerInside.delete(volume.id);
    this._emitHazardBoundary(inside, volume.hazardType, volume.id, volume.id, undefined, {
      intensity: MACHINERY_STORM_INTENSITY.weather,
      remainingS: phase.remainingS,
      phase: phase.phase,
    });
  },

  _clearWeather(why) {
    for (const volume of ALL_WEATHER_VOLUMES) {
      this._removeWeatherField(volume);
      if (this._weatherPlayerInside.has(volume.id)) {
        this._emitHazardBoundary(false, volume.hazardType, volume.id, volume.id, why,
          { intensity: MACHINERY_STORM_INTENSITY.weather });
      }
    }
    this._weatherPlayerInside.clear();
    this._weatherFieldStrength.clear();
    this._weatherLastPhase.clear();
    this._clearRockStream(why);
    if (this._ionStormBlackout) this.bus?.emit('weather:ionBlackout', { active: false });
    this._ionStormBlackout = false;
  },

  // ── Tethys Switchyard (fh2-u-switchyard) ────────────────────────────────────
  // Two rail loops of real freight bodies north-west of station_tethys. Cars are
  // payload bodies advanced along their loop every tick with loop spacing, so a
  // derailed car (shot or rammed) blocks its loop and the cars behind queue up
  // nose-to-tail. A derailed car drifts free, spills its cargo as an ordinary
  // owned jettison pod, and the crew ships fly to the fault; after the re-rail
  // delay the crew tows it back onto its frozen slot. Durable state is the
  // sector discovery ledger row; live bodies are this visit's census only, so
  // sector exit, save and load can never duplicate or orphan one.
  _switchyardRecord(state) {
    const discovery = state && state.world && state.world.discovery;
    if (!discovery) return null;
    const sectorId = TETHYS_SWITCHYARD_SECTOR_ID;
    const sector = discovery[sectorId] || (discovery[sectorId] = {
      discovered: false, visitedCount: 0, pois: {},
    });
    const record = normalizeSwitchyardRecord(sector.switchyard);
    sector.switchyard = record;
    return record;
  },

  _switchyardLoopCars(record, loopId) {
    const rows = [];
    for (const spec of SWITCHYARD_CARS) {
      if (spec.loopId !== loopId) continue;
      const row = record.cars[spec.id];
      if (row) rows.push(row);
    }
    return rows;
  },

  // Position a car the ledger says is off its loop, for (re)spawn: the synced
  // drift pose while derailed, the tow lerp while rerailling.
  _switchyardSpawnPose(row, simTime, ptOut) {
    const loop = TETHYS_SWITCHYARD_LOOP_BY_ID[row.loopId];
    if (row.state === 'derailed' && row.pos) {
      return { x: row.pos.x, z: row.pos.z, velX: row.vel ? row.vel.x : 0, velZ: row.vel ? row.vel.z : 0, rot: ptOut.rot };
    }
    const pt = switchyardLoopPoint(loop, row.s, ptOut);
    if (row.state === 'rerailling' && row.towFrom && row.towAtS != null) {
      const t = Math.min(1, Math.max(0, (simTime - row.towAtS) / TETHYS_SWITCHYARD.reRailTowS));
      const e = t * t * (3 - 2 * t);
      return {
        x: row.towFrom.x + (pt.x - row.towFrom.x) * e,
        z: row.towFrom.z + (pt.z - row.towFrom.z) * e,
        velX: (pt.x - row.towFrom.x) / TETHYS_SWITCHYARD.reRailTowS,
        velZ: (pt.z - row.towFrom.z) / TETHYS_SWITCHYARD.reRailTowS,
        rot: pt.rot,
      };
    }
    return { x: pt.x, z: pt.z, velX: pt.dirX * (loop ? loop.speed : 0), velZ: pt.dirZ * (loop ? loop.speed : 0), rot: pt.rot };
  },

  // Off-sector / across-load fast-forward on the saved clock: railed cars keep
  // circulating (modulo their loop, spacing re-resolved), a derailed car keeps
  // its damped drift and re-rails on schedule. Bounded work: one pass per car.
  _switchyardFastForward(record, simTime) {
    if (record.updatedAtS === 0) { record.updatedAtS = simTime; return; }
    const elapsed = simTime - record.updatedAtS;
    if (!(elapsed > 0.5)) return;
    const yard = TETHYS_SWITCHYARD;
    for (const loop of yard.loops) {
      const rows = this._switchyardLoopCars(record, loop.id);
      for (const row of rows) {
        if (row.state === 'railed') {
          row.s = ((row.s + loop.speed * elapsed) % loop.length + loop.length) % loop.length;
        } else if (row.state === 'derailed') {
          if (row.reRailAtS != null && simTime >= row.reRailAtS) {
            row.state = 'railed'; row.pos = null; row.vel = null;
            row.derailedAtS = null; row.reRailAtS = null; row.spilled = false;
            row.hull = yard.carHull; // re-railed off-sector: whole again
          } else if (row.pos && row.vel) {
            const decay = Math.exp(-elapsed / yard.driftTauS);
            const travel = yard.driftTauS * (1 - decay);
            row.pos = { x: row.pos.x + row.vel.x * travel, z: row.pos.z + row.vel.z * travel };
            row.vel = { x: row.vel.x * decay, z: row.vel.z * decay };
          }
        } else if (row.state === 'rerailling') {
          if (row.towAtS != null && simTime >= row.towAtS + yard.reRailTowS) {
            row.state = 'railed'; row.towFrom = null; row.towAtS = null; row.spilled = false;
            row.hull = yard.carHull;
          }
        }
      }
      // Re-resolve queue spacing after the jump: a follower that would sit inside
      // the gap behind the car ahead is pushed back behind it, a few passes bound it.
      for (let pass = 0; pass < 3; pass++) {
        for (const row of rows) {
          let ahead = Infinity;
          for (const other of rows) {
            if (other === row) continue;
            ahead = Math.min(ahead, switchyardAheadDistance(row.s, other.s, loop.length));
          }
          if (ahead < yard.minGap) {
            row.s = ((row.s - (yard.minGap - ahead)) % loop.length + loop.length) % loop.length;
          }
        }
      }
    }
  },

  _ensureSwitchyardTruss(state) {
    if (this._switchyardTrussEnsured.size >= SWITCHYARD_TRUSS_ROWS.length) return;
    const world = this.registry && typeof this.registry.get === 'function' ? this.registry.get('world') : null;
    const active = state && state.world && state.world.activeSector;
    const sector = state && state.world && state.world.sectors
      ? state.world.sectors[TETHYS_SWITCHYARD_SECTOR_ID] : null;
    if (!world || typeof world._spawnPlaceProp !== 'function' || !active || !sector) return;
    if (!Array.isArray(active.dressing)) return;
    // One presence pass per call instead of rescanning dressing per truss
    // row. Built only while rows are missing (the ensured check above
    // returns first once the yard is complete) and discarded on return, so
    // a row removed before the next build is respawned, never masked by a
    // stale index.
    const present = new Set();
    for (const item of active.dressing) {
      if (item) present.add(item.environmentalMachineryId);
    }
    for (const row of SWITCHYARD_TRUSS_ROWS) {
      if (this._switchyardTrussEnsured.has(row.id)) continue;
      if (present.has(row.id)) { this._switchyardTrussEnsured.add(row.id); continue; }
      const ent = world._spawnPlaceProp(active, sector, 'place_conveyor_truss', { x: row.pos.x, z: row.pos.z }, {
        rot: row.rot, name: 'Switchyard Rail', radius: row.radius, worldOneOff: true,
      });
      if (ent) {
        this._switchyardTrussEnsured.add(row.id);
        const dress = active.dressing.find((item) => item.id === ent.id);
        if (dress) { dress.environmentalMachineryId = row.id; present.add(row.id); }
      }
    }
  },

  _switchyardFindBody(key, tracked) {
    const live = tracked.get(key);
    if (live && live.alive !== false) return live;
    tracked.delete(key);
    if (!this.state) return null;
    const list = queryTypes(this.state, SWITCHYARD_BODY_TYPES, _machinerySwitchyardBodyScratch, 'list');
    let found = null;
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (!entity || entity.alive === false) continue;
      if (entity.data && (entity.data.switchyardCarId === key || entity.data.switchyardCrewId === key
        || entity.data.switchyardTugId === key)) {
        tracked.set(key, entity);
        found = entity;
        break;
      }
    }
    _machinerySwitchyardBodyScratch.length = 0;
    return found;
  },

  _ensureSwitchyardCar(state, record, spec, simTime) {
    const existing = this._switchyardFindBody(spec.id, this._switchyardCars);
    if (existing) return existing;
    const spawn = this._weatherHelpers && this._weatherHelpers.spawnEntity;
    if (typeof spawn !== 'function') return null;
    const row = record.cars[spec.id];
    const yard = TETHYS_SWITCHYARD;
    // A (re)spawned car is whole again: a killed or retired body never carries
    // its damaged hull into the next visit (fh2-u-switchyard-F item 4).
    row.hull = yard.carHull;
    const pose = this._switchyardSpawnPose(row, simTime, this._switchyardPointOut);
    const entity = spawn({
      type: 'payload',
      pos: { x: pose.x, z: pose.z },
      vel: { x: pose.velX, z: pose.velZ },
      rot: pose.rot,
      radius: yard.carRadius,
      mass: yard.carMass,
      hull: Math.max(1, Number(row.hull) || yard.carHull),
      hullMax: yard.carHull,
      collides: true,
      homeSectorId: TETHYS_SWITCHYARD_SECTOR_ID,
      physicsBody: {
        schemaVersion: 1, dynamic: true, mass: yard.carMass,
        radius: yard.carRadius, inertiaY: Math.round(yard.carRadius * yard.carRadius * 2),
        material: 'pod', shape: 'ball', revision: 0,
      },
      data: {
        switchyardCarId: spec.id,
        switchyardLoopId: spec.loopId,
        switchyardDerailed: row.state !== 'railed',
        payloadType: 'switchyard_freight',
        commodityId: spec.commodityId,
        amount: spec.amount,
        ownerId: yard.ownerId,
        originId: yard.originId,
        destinationId: yard.destinationId,
        salvagePool: { [spec.commodityId]: spec.amount },
        masslineTetherable: true,
        sectorId: TETHYS_SWITCHYARD_SECTOR_ID,
      },
    });
    if (entity) this._switchyardCars.set(spec.id, entity);
    return entity || null;
  },

  _ensureSwitchyardCrew(state, record, spec) {
    const replacingLostShip = this._switchyardCrew.get(spec.id)?.alive === false;
    const existing = this._switchyardFindBody(spec.id, this._switchyardCrew);
    if (existing) return existing;
    const spawn = this._weatherHelpers && this._weatherHelpers.spawnEntity;
    if (typeof spawn !== 'function') return null;
    const yard = TETHYS_SWITCHYARD;
    const row = record.crew[spec.id];
    const fault = row.mode === 'respond' && record.cars[row.targetCarId];
    // A rematerialized crew resumes its flight. A replacement for a destroyed
    // ship or a job already completed off-sector still launches from home.
    const resume = !replacingLostShip && fault && fault.state !== 'railed' && row.pos;
    let entity = null;
    try {
      const shipSpec = makeShipEntitySpec(yard.crewShipId, {
        team: 2,
        factionId: yard.crewFactionId,
        pos: { ...(resume || spec.homeGlobal) },
        rot: resume ? row.rot : 0,
        ai: { passive: true, archetype: 'civilian', roe: 'hold_fire' },
      });
      if (resume && row.vel) shipSpec.vel = { ...row.vel };
      entity = spawn(shipSpec);
    } catch (_) {
      entity = null;
    }
    if (!entity) return null;
    entity.data = entity.data || {};
    entity.data.switchyardCrewId = spec.id;
    entity.data.role = 'worker';
    entity.data.jobId = `switchyard:${spec.id}`;
    // The yard crew are the authored facility witnesses the law door reads: a
    // witnessed theft at the yard is judged, an unwitnessed one is not.
    entity.data.lawWitness = true;
    entity.data.intent = entity.data.intent || { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: entity.rot || 0 };
    if (entity.data.ai) entity.data.ai.passive = true;
    else entity.data.ai = { passive: true, archetype: 'civilian', roe: 'hold_fire' };
    entity.homeSectorId = TETHYS_SWITCHYARD_SECTOR_ID;
    syncEntitySectorMembership(state && state.entityIndex, entity);
    this._switchyardCrew.set(spec.id, entity);
    return entity;
  },

  _derailSwitchyardCar(state, record, row, cause, kickVel) {
    if (!record || !row || row.state !== 'railed') return false;
    const entity = this._switchyardCars.get(row.id);
    const loop = TETHYS_SWITCHYARD_LOOP_BY_ID[row.loopId];
    if (!entity || !loop) return false;
    const simTime = simTimeOf(state);
    const pt = switchyardLoopPoint(loop, row.s, this._switchyardPointOut);
    // Throw the car off the rail line, outward from the loop centre, at the
    // derail kick; a ram adds the other hull's shove.
    const outX = pt.x - loop.globalCenter.x;
    const outZ = pt.z - loop.globalCenter.z;
    const outLen = Math.hypot(outX, outZ) || 1;
    const perpX = -pt.dirZ, perpZ = pt.dirX;
    const side = (outX * perpX + outZ * perpZ) >= 0 ? 1 : -1;
    const yard = TETHYS_SWITCHYARD;
    const velX = (Number(entity.vel && entity.vel.x) || pt.dirX * loop.speed)
      + perpX * side * yard.derailKick + (kickVel ? kickVel.x * 0.35 : 0);
    const velZ = (Number(entity.vel && entity.vel.z) || pt.dirZ * loop.speed)
      + perpZ * side * yard.derailKick + (kickVel ? kickVel.z * 0.35 : 0);
    row.state = 'derailed';
    row.derailedAtS = simTime;
    row.reRailAtS = simTime + yard.reRailAfterS;
    row.pos = { x: entity.pos.x, z: entity.pos.z };
    row.vel = { x: velX, z: velZ };
    entity.vel.x = velX;
    entity.vel.z = velZ;
    if (entity.data) entity.data.switchyardDerailed = true;
    // Robbery is the shipped door: the cargo spills as an ordinary owned
    // jettison pod, and lawSecurity judges scooping it through payload_theft.
    if (!row.spilled) {
      row.spilled = true;
      const spec = SWITCHYARD_CAR_BY_ID[row.id];
      if (spec && typeof spawnJettisonedCargoPod === 'function') {
        spawnJettisonedCargoPod(state, {
          pos: { x: entity.pos.x + perpX * side * 24, z: entity.pos.z + perpZ * side * 24 },
          vel: { x: velX * 0.6, z: velZ * 0.6 },
          amount: spec.amount,
          commodityId: spec.commodityId,
          ownerId: yard.ownerId,
          originId: yard.originId,
          destinationId: yard.destinationId,
          factionId: yard.crewFactionId,
        }, this._weatherHelpers);
      }
    }
    // Nearest idle crew takes the fault.
    let best = null;
    let bestDist = Infinity;
    for (const crewSpec of SWITCHYARD_CREW) {
      const crewRow = record.crew[crewSpec.id];
      if (!crewRow || crewRow.mode !== 'hold') continue;
      const crewEnt = this._switchyardCrew.get(crewSpec.id);
      const d = crewEnt && entity.pos
        ? Math.hypot(crewEnt.pos.x - entity.pos.x, crewEnt.pos.z - entity.pos.z) : 0;
      if (d < bestDist) { bestDist = d; best = crewRow; }
    }
    if (best) { best.mode = 'respond'; best.targetCarId = row.id; }
    if (this.bus && typeof this.bus.emit === 'function') {
      const hailText = `Switchyard crew — freight car ${row.id} is off the rail on the ${loop.id} loop. Crew responding; loop held.`;
      this.bus.emit('toast', {
        text: hailText,
        kind: 'info', ttl: 7,
      });
      // Speak the hail through the real bark director admission (traffic-radio
      // pattern: _admitBark with this run's state — mode tag, ten-minute line
      // memory, speaker gap, telegraph lull). The toast above always lands; a
      // refused bark simply stays text.
      const voice = this._weatherHelpers && this._weatherHelpers.voice;
      const crewEnt = best ? this._switchyardCrew.get(best.id) : null;
      if (voice && typeof voice.say === 'function') {
        const speakerId = crewEnt ? crewEnt.id : null;
        const request = {
          channel: 'bark',
          id: `switchyardHail:${row.id}:${Math.round(simTime)}`,
          text: hailText,
          kind: 'barkDirector',
          situation: 'switchyard-hail',
          ttl: 7,
          factionId: yard.crewFactionId,
          register: 'worker',
          speakerId,
          speakerKey: speakerId != null ? `entity:${speakerId}` : `switchyard-crew:${loop.id}`,
          event: `switchyard-derail:${row.id}`,
          importance: 0.5,
          valid: () => {
            const cur = speakerId != null && state.entities && typeof state.entities.get === 'function'
              ? state.entities.get(speakerId) : null;
            return speakerId == null || (!!cur && cur.alive !== false);
          },
        };
        try {
          const director = this.registry?.get?.('barkDirector');
          const admit = (req) => director?._admitBark ? director._admitBark(req, voice) : voice.say(req);
          admit(request);
        } catch (_) { /* flavour voice never breaks the derail */ }
      }
      this.bus.emit('tethysSwitchyard:derailed', {
        carId: row.id, loopId: row.loopId, cause, atS: simTime,
        pos: { x: entity.pos.x, z: entity.pos.z },
      });
    }
    return true;
  },

  _onSwitchyardDamage(payload) {
    if (!this._switchyardCars || this._switchyardCars.size === 0) return;
    const state = this.state;
    if (!state || state.mode !== 'flight' || !state.world
      || state.world.currentSectorId !== TETHYS_SWITCHYARD_SECTOR_ID) return;
    const targetId = payload && payload.targetId;
    if (targetId == null) return;
    const entity = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(targetId) : null;
    const carId = entity && entity.data && entity.data.switchyardCarId;
    if (!carId || !SWITCHYARD_CAR_BY_ID[carId]) return;
    // Only a real attack derails: the packet must name an attacker that is a
    // ship (any team) or the player. A rock, mine, weather or other inert
    // impactor (attackerId null or a non-ship body) never tears a car off.
    const attackerId = payload && payload.attackerId;
    const attacker = attackerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(attackerId) : null;
    const playerWeapon = attackerId != null && attackerId === state.playerId;
    if (!playerWeapon && (!attacker || attacker.type !== 'ship')) return;
    const record = this._switchyardRecord(state);
    const row = record && record.cars[carId];
    if (row) this._derailSwitchyardCar(state, record, row, 'shot', null);
  },

  _onSwitchyardImpact(payload) {
    if (!this._switchyardCars || this._switchyardCars.size === 0 || !payload) return;
    const state = this.state;
    if (!state || state.mode !== 'flight' || !state.world
      || state.world.currentSectorId !== TETHYS_SWITCHYARD_SECTOR_ID) return;
    const resolve = (id) => (id != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(id) : null);
    const a = resolve(payload.aId);
    const b = resolve(payload.bId);
    const carOf = (e) => (e && e.data && e.data.switchyardCarId) || null;
    const carEnt = carOf(a) ? a : carOf(b) ? b : null;
    const other = carEnt === a ? b : a;
    if (!carEnt || !other || other.type !== 'ship') return;
    let closing = Number(payload.preSolveClosingSpeed);
    if (!Number.isFinite(closing)) {
      const dvx = (Number(other.vel && other.vel.x) || 0) - (Number(carEnt.vel && carEnt.vel.x) || 0);
      const dvz = (Number(other.vel && other.vel.z) || 0) - (Number(carEnt.vel && carEnt.vel.z) || 0);
      closing = Math.hypot(dvx, dvz);
    }
    if (closing < TETHYS_SWITCHYARD.ramDerailSpeed) return;
    const record = this._switchyardRecord(state);
    const row = record && record.cars[carEnt.data.switchyardCarId];
    if (row) {
      this._derailSwitchyardCar(state, record, row, 'ram', {
        x: Number(other.vel && other.vel.x) || 0,
        z: Number(other.vel && other.vel.z) || 0,
      });
    }
  },

  _ensureSwitchyardTug(state, spec) {
    const existing = this._switchyardFindBody(spec.id, this._switchyardTugs);
    if (existing) return existing;
    const spawn = this._weatherHelpers && this._weatherHelpers.spawnEntity;
    if (typeof spawn !== 'function') return null;
    const yard = TETHYS_SWITCHYARD;
    const start = spec.dir > 0 ? spec.laneWest : spec.laneEast;
    let entity = null;
    try {
      const shipSpec = makeShipEntitySpec(yard.tugShipId || yard.crewShipId, {
        team: 2,
        factionId: yard.crewFactionId,
        pos: { x: start.x, z: spec.trackZ },
        rot: spec.dir > 0 ? 0 : Math.PI,
        ai: { passive: true, archetype: 'civilian', roe: 'hold_fire' },
      });
      entity = spawn(shipSpec);
    } catch (_) { entity = null; }
    if (!entity) return null;
    entity.data = entity.data || {};
    entity.data.switchyardTugId = spec.id;
    entity.data.switchyardTugDir = spec.dir;
    entity.data.switchyardHold = false;
    entity.data.role = 'worker';
    entity.data.jobId = `switchyard-tug:${spec.id}`;
    entity.data.lawWitness = true;
    entity.data.intent = entity.data.intent || { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: entity.rot || 0 };
    if (entity.data.ai) entity.data.ai.passive = true;
    else entity.data.ai = { passive: true, archetype: 'civilian', roe: 'hold_fire' };
    entity.homeSectorId = TETHYS_SWITCHYARD_SECTOR_ID;
    syncEntitySectorMembership(state && state.entityIndex, entity);
    this._switchyardTugs.set(spec.id, entity);
    return entity;
  },

  // Real ships queue: the yard tugs shuttle the main-loop centreline and hold
  // short of the stop line while a main-loop car is off its rail; ordinary
  // traffic approaching the same stop lines takes the existing zero-intent
  // hold (ceresCausalDisabled, read by npcJobsRuntime._drive). Both resume
  // the tick the rail is clear. A ship already inside the loop rectangle
  // when the blockage lands is let out the far side, never held on the rails.
  _updateSwitchyardTugs(state, record) {
    const mainBlocked = SWITCHYARD_CARS.some((spec) => spec.loopId === 'main'
      && record.cars[spec.id] && record.cars[spec.id].state !== 'railed');
    for (const spec of SWITCHYARD_TUGS) {
      const entity = this._ensureSwitchyardTug(state, spec);
      if (!entity || entity.alive === false || !entity.data || !entity.pos) continue;
      let dir = Number(entity.data.switchyardTugDir);
      if (dir !== 1 && dir !== -1) dir = spec.dir;
      let tx = dir > 0 ? spec.laneEast.x : spec.laneWest.x;
      const tz = spec.trackZ;
      let holding = false;
      const approachingStop = mainBlocked && (dir > 0 ? entity.pos.x < spec.loopWestX : entity.pos.x > spec.loopEastX);
      if (approachingStop) {
        tx = dir > 0 ? spec.stopWest.x : spec.stopEast.x;
        holding = Math.abs(entity.pos.x - tx) < 42 && Math.abs(entity.pos.z - tz) < 60;
      }
      // The tug track crosses the loop's two end rails. It waits short of a crossing while a car is on it.
      const gap = spec.stopEast.x - spec.loopEastX;
      const past = entity.pos.x * dir + gap / 2;
      const rail = [spec.loopWestX, spec.loopEastX].filter((x) => x * dir > past).sort((a, b) => (a - b) * dir)[0];
      let waiting = false;
      if (!approachingStop && rail !== undefined) for (const car of this._switchyardCars.values()) {
        if (car?.alive === false || !car?.pos || car.data?.switchyardLoopId !== 'main') continue;
        if (Math.abs(car.pos.x - rail) < gap) { waiting = true; tx = rail - dir * gap; break; }
      }
      const dx = tx - entity.pos.x;
      const dz = tz - entity.pos.z;
      const dist = Math.hypot(dx, dz);
      if (!holding && !waiting && dist < 40) {
        dir = -dir;
        entity.data.switchyardTugDir = dir;
      }
      entity.data.switchyardHold = holding;
      const intent = entity.data.intent || (entity.data.intent = {
        moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: entity.rot || 0,
      });
      if (dist > 12 && !(waiting && dx * dir < 24)) intent.aimAngle = Math.atan2(dz, dx);
      // A loaded Mule at lane speed needs about 100 WU to stop. Aim
      // for the near edge of the marker, leaving room to turn under braking.
      // Only set the hold once the tug has actually reached the queue.
      const laneBrakeAccel = 90;
      const closing = (entity.vel?.x || 0) * dir;
      const brakeForLine = (approachingStop || waiting) && closing > 0
        && dx * dir < 24 + closing * closing / (2 * laneBrakeAccel);
      intent.brake = holding || brakeForLine || dist <= 24 || (waiting && dx * dir < 24);
      intent.moveZ = intent.brake ? 0 : Math.min(0.65, dist / 180);
      intent.moveX = 0;
      intent.boost = false;
      intent.fire = false;
    }
    // Ordinary ships whose course crosses a stop line take the same hold.
    let held = 0;
    const geo = SWITCHYARD_TUGS[0];
    if (geo) {
      const list = queryLane(state, 'ships', _machinerySwitchyardShipScratch, 'list');
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (!entity || entity.alive === false || !entity.pos || !entity.data) continue;
        if (entity.id === state.playerId) continue;
        const d = entity.data;
        if (d.switchyardCrewId || d.switchyardTugId || d.switchyardCarId) continue;
        const velX = Number(entity.vel && entity.vel.x) || 0;
        const inBand = Math.abs(entity.pos.z - geo.laneZ) <= geo.halfZ + 40;
        const approachingWest = inBand && velX > 2 && entity.pos.x >= geo.stopWest.x - 340 && entity.pos.x < geo.loopWestX;
        const approachingEast = inBand && velX < -2 && entity.pos.x <= geo.stopEast.x + 340 && entity.pos.x > geo.loopEastX;
        if (mainBlocked && (approachingWest || approachingEast)) {
          d.ceresCausalDisabled = true;
          d.switchyardHold = true;
          held += 1;
        } else if (d.switchyardHold === true) {
          delete d.ceresCausalDisabled;
          delete d.switchyardHold;
        }
      }
      _machinerySwitchyardShipScratch.length = 0;
    }
    this._switchyardHeldCount = held;
    return mainBlocked;
  },

  _ensureSwitchyardRails(state) {
    const spawn = this._weatherHelpers && this._weatherHelpers.spawnEntity;
    if (typeof spawn !== 'function') return;
    let total = 0;
    for (const loop of TETHYS_SWITCHYARD.loops) total += loop.segments.length;
    if (this._switchyardRails.size >= total) return;
    for (const loop of TETHYS_SWITCHYARD.loops) {
      loop.segments.forEach((seg, i) => {
        const key = `${loop.id}_seg_${i}`;
        if (this._switchyardRails.has(key)) return;
        const midX = (seg.from.x + seg.to.x) / 2;
        const midZ = (seg.from.z + seg.to.z) / 2;
        const entity = spawn({
          type: 'payload',
          pos: { x: midX, z: midZ },
          vel: { x: 0, z: 0 },
          rot: Math.atan2(seg.dirZ, seg.dirX),
          radius: 13,
          mass: 900,
          hull: 9999,
          hullMax: 9999,
          collides: false,
          homeSectorId: TETHYS_SWITCHYARD_SECTOR_ID,
          // Drawn strips only. A body here was an unseen lump in the middle of every rail, and tugs ran into it.
          physicsBody: false,
          data: {
            switchyardRailId: key,
            payloadType: 'switchyard_rail',
            railLength: seg.length,
            // Presence envelope = half the drawn strip: activity classification
            // otherwise sees a 13 WU dot at the segment midpoint and classes
            // most of the loop unloaded even while its lines cross the screen.
            visualRadius: seg.length / 2,
            sectorId: TETHYS_SWITCHYARD_SECTOR_ID,
          },
        });
        if (entity) this._switchyardRails.set(key, entity);
      });
    }
  },

  _retireSwitchyardBodies(why) {
    const cars = this._switchyardCars;
    const crew = this._switchyardCrew;
    const tugs = this._switchyardTugs;
    const rails = this._switchyardRails;
    const truss = this._switchyardTrussEnsured;
    if ((!cars || cars.size === 0) && (!crew || crew.size === 0)
      && (!tugs || tugs.size === 0) && (!rails || rails.size === 0)
      && (!truss || truss.size === 0)) return;
    const remove = this._weatherHelpers && this._weatherHelpers.removeEntity;
    const retire = (tracked) => {
      if (!tracked) return;
      for (const entity of tracked.values()) {
        if (!entity) continue;
        // Restore reclaims saved ids and generations before queued destruction
        // receipts drain. The old car's retirement must not cut the resumed line.
        if (typeof remove === 'function') remove(entity.id, why === 'save_restoring'
          ? { immediate: true, reason: 'save_restore' } : { immediate: true });
        else entity.alive = false;
      }
      tracked.clear();
    };
    retire(cars);
    retire(crew);
    retire(tugs);
    retire(rails);
    if (truss) truss.clear();
  },

  // The Mill (SIM-THE-MILL): six rock halves on one sim-clock ring. Position
  // authority every tick, like the switchyard cars; the bodies retire when the
  // pilot leaves Ceres or the retire radius.
  _retireMillBodies() {
    if (!this._millHalves || this._millHalves.size === 0) return;
    const remove = this._weatherHelpers && this._weatherHelpers.removeEntity;
    for (const entity of this._millHalves.values()) {
      if (!entity) continue;
      if (typeof remove === 'function') remove(entity.id, { immediate: true });
      else entity.alive = false;
    }
    this._millHalves.clear();
    if (this._millPinch) this._millPinch.clear();
    // Pinch progress retires with the ring: clear the saved mirror too, so a
    // rock carried out of Ceres does not resume half-ground on return.
    const list = this.state && this.state.entityList;
    if (Array.isArray(list)) {
      for (const e of list) {
        if (e && e.data && e.data.millPinchS != null) delete e.data.millPinchS;
      }
    }
  },

  _ensureMillHalves(state) {
    this._millHalves ||= new Map();
    for (const [k, entity] of this._millHalves) {
      if (!entity || entity.alive === false) this._millHalves.delete(k);
    }
    // First tick (or after a save load dropped the Map): adopt any halves the
    // world already holds instead of spawning a second ring beside them.
    if (this._millHalves.size === 0 && state && Array.isArray(state.entityList)) {
      for (const entity of state.entityList) {
        if (entity && entity.alive !== false && entity.data && entity.data.millId === THE_MILL.id) {
          this._millHalves.set(Number(entity.data.millHalf), entity);
        }
      }
    }
    const spawn = this._weatherHelpers && this._weatherHelpers.spawnEntity;
    if (typeof spawn !== 'function') return;
    const t = Number(state && state.simTime) || 0;
    const omega = 2 * Math.PI / THE_MILL.periodS;
    for (let k = 0; k < THE_MILL.halves; k++) {
      if (this._millHalves.has(k)) continue;
      const a = theMillSlotAngle(k, t);
      // Collider radius is halfRadius exactly: scaling it up (the asteroid
      // collider table) would close every seam the ring is built around.
      const entity = spawn({
        type: 'asteroid',
        homeSectorId: THE_MILL_SECTOR_ID,
        pos: {
          x: THE_MILL_GLOBAL_POS.x + Math.cos(a) * THE_MILL.ringRadius,
          z: THE_MILL_GLOBAL_POS.z + Math.sin(a) * THE_MILL.ringRadius,
        },
        vel: {
          x: -Math.sin(a) * omega * THE_MILL.ringRadius,
          z: Math.cos(a) * omega * THE_MILL.ringRadius,
        },
        rot: a,
        radius: THE_MILL.halfRadius,
        mass: THE_MILL.halfMass,
        angVel: 0,
        hull: 1e9,
        hullMax: 1e9,
        collides: true,
        physicsBody: {
          schemaVersion: 1,
          radius: THE_MILL.halfRadius,
          mass: THE_MILL.halfMass,
          inertiaY: 120000,
          dynamic: true,
          ccd: false,
          material: 'asteroid',
          // The ring math assumes an exact halfRadius ball (6 wu seams, 68.5 wu
          // vault gap). The measured common-rock skin resolves ~99 wu outer and
          // would narrow the entrance to ~53 wu, so the skin stays off.
          useMeasuredSkin: false,
          revision: 0,
        },
        data: {
          typeId: 'ast_common_rock',
          tier: 0,
          tierCap: 0,
          size: THE_MILL.halfRadius,
          // siteAnchored: the mining beam locks on and mines nothing, so a
          // half is never an endless ore rock.
          siteAnchored: true,
          millHalf: k,
          millId: THE_MILL.id,
          sectorId: THE_MILL_SECTOR_ID,
        },
      });
      if (entity) this._millHalves.set(k, entity);
    }
  },

  _updateMill(dt, state) {
    this._ensureMillHalves(state);
    const t = Number(state.simTime) || 0;
    const omega = 2 * Math.PI / THE_MILL.periodS;
    const ringR = THE_MILL.ringRadius;
    for (let k = 0; k < THE_MILL.halves; k++) {
      const e = this._millHalves.get(k);
      if (!e || !e.pos || !e.vel) continue;
      const a = theMillSlotAngle(k, t);
      e.pos.x = THE_MILL_GLOBAL_POS.x + Math.cos(a) * ringR;
      e.pos.z = THE_MILL_GLOBAL_POS.z + Math.sin(a) * ringR;
      e.vel.x = -Math.sin(a) * omega * ringR;
      e.vel.z = Math.cos(a) * omega * ringR;
      e.rot = a;
      if (e.activity) e.activity.lastExactT = t;
    }
    this._millScratch ||= [];
    this._millPinch ||= new Map();
    const nearby = queryNearbyEntities(state, THE_MILL_GLOBAL_POS, ringR + THE_MILL.halfRadius + 40, this._millScratch);
    const halves = this._millHalves;
    // Collect first, mutate after: grinding removes a rock and spawns pods,
    // and neither may disturb the walk over the scratch list.
    const pinchedRocks = [];
    let pinchedPlayer = null;
    for (let i = 0; i < nearby.length; i++) {
      const b = nearby[i];
      if (!b || b.alive === false || !b.pos || !(Number(b.radius) > 0)) continue;
      if (b.data && b.data.millId === THE_MILL.id) continue;
      // Distance is tested here: off the step query, `nearby` is every entity.
      if (Math.hypot(b.pos.x - THE_MILL_GLOBAL_POS.x, b.pos.z - THE_MILL_GLOBAL_POS.z) > ringR + THE_MILL.halfRadius + 40) {
        this._millPinch.delete(b.id);
        if (b.data) delete b.data.millPinchS;
        continue;
      }
      // Pinched = within reach of BOTH halves of an adjacent pair. Pairs run
      // k and k+1 only (0..4): the open pair 5-0 never grinds.
      let pinched = false;
      const reach = THE_MILL.halfRadius + Number(b.radius) + 2;
      for (let k = 0; k < THE_MILL.halves - 1 && !pinched; k++) {
        const h0 = halves.get(k);
        const h1 = halves.get(k + 1);
        if (!h0 || !h1 || !h0.pos || !h1.pos) continue;
        pinched = Math.hypot(b.pos.x - h0.pos.x, b.pos.z - h0.pos.z) <= reach
          && Math.hypot(b.pos.x - h1.pos.x, b.pos.z - h1.pos.z) <= reach;
      }
      if (!pinched) {
        this._millPinch.delete(b.id);
        if (b.data) delete b.data.millPinchS;
        continue;
      }
      // Seed from the rock's saved pinch seconds (the map dies on Continue; the
      // field rides the saved entity row, and old saves have none → 0), then
      // mirror the running total back onto the rock so a save keeps it.
      const savedPinchS = b.data ? Number(b.data.millPinchS) : 0;
      const priorS = this._millPinch.get(b.id) ?? (Number.isFinite(savedPinchS) && savedPinchS > 0 ? savedPinchS : 0);
      const pinchS = priorS + dt;
      this._millPinch.set(b.id, pinchS);
      if (b.type === 'asteroid' && b.data) b.data.millPinchS = pinchS;
      if (b.id === state.playerId) pinchedPlayer = b;
      else if (b.type === 'asteroid' && !(b.data && b.data.killMachineAnvilId) && !(b.data && b.data.terrainAnchor)) pinchedRocks.push(b);
    }
    for (const b of pinchedRocks) {
      if ((this._millPinch.get(b.id) || 0) < THE_MILL.pinchS) continue;
      const rockId = b.id;
      const px = b.pos.x;
      const pz = b.pos.z;
      const n = Math.max(THE_MILL.orePerRock.min, Math.min(THE_MILL.orePerRock.max, Math.round(Number(b.radius) / 4)));
      let ux = px - THE_MILL_GLOBAL_POS.x;
      let uz = pz - THE_MILL_GLOBAL_POS.z;
      const ulen = Math.hypot(ux, uz);
      if (ulen > 0) { ux /= ulen; uz /= ulen; } else { ux = 1; uz = 0; }
      const remove = this._weatherHelpers && this._weatherHelpers.removeEntity;
      if (typeof remove === 'function') remove(rockId, { immediate: true });
      else b.alive = false;
      let pods = 0;
      for (let i = 0; i < n; i++) {
        const pod = spawnJettisonedCargoPod(state, {
          commodityId: THE_MILL.orePerRock.commodityId,
          amount: 3,
          pos: { x: px + Math.cos(2 * Math.PI * i / n) * 8, z: pz + Math.sin(2 * Math.PI * i / n) * 8 },
          vel: { x: ux * 20, z: uz * 20 },
          radius: 6,
          ownerId: THE_MILL.id,
          originId: THE_MILL.id,
          factionId: 'faction_dmc',
        }, this._weatherHelpers);
        if (pod) pods++;
      }
      this._millPinch.delete(rockId);
      this.bus.emit('mill:ground', { rockId, pos: { x: px, z: pz }, pods, ore: pods * 3 });
    }
    if (pinchedPlayer) {
      this._applyMillGrind(state, pinchedPlayer, dt);
      if (t - (this._millGrindSaidAt ?? -Infinity) >= 1) {
        this.bus.emit('mill:grinding', { pos: { x: pinchedPlayer.pos.x, z: pinchedPlayer.pos.z } });
        this._millGrindSaidAt = t;
      }
    }
  },

  // The player caught in a seam: kinetic grind damage through the combat
  // kernel's hazard writer, a copy of _applyMetronomeBurn with the Mill's
  // numbers. No kernel bound to this state, no burn.
  _applyMillGrind(state, player, dt) {
    const damage = THE_MILL.grindHullPerS * (Number(dt) || 0);
    if (!(damage > 0) || !player || player.alive === false) return;
    const combat = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('combat')
      : null;
    const live = state || this.state;
    if (!combat || combat.state !== live || typeof combat.ensureKernel !== 'function') return;
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'kinetic',
      pos: player.pos,
      source: { kind: 'hazard_debris', hazardId: THE_MILL.id },
    });
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    combat.ensureKernel().routeDamage({
      attackerId: null,
      targetId: player.id,
      packet,
      origin: { kind: 'hazard_debris', id: THE_MILL.id },
    });
  },

  _updateSwitchyard(dt, state) {
    const helpers = this._weatherHelpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function') return;
    const record = this._switchyardRecord(state);
    if (!record) return;
    const simTime = simTimeOf(state);
    this._switchyardFastForward(record, simTime);
    this._ensureSwitchyardTruss(state);
    const yard = TETHYS_SWITCHYARD;
    const dtS = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    for (const spec of SWITCHYARD_CARS) this._ensureSwitchyardCar(state, record, spec, simTime);
    for (const spec of SWITCHYARD_CREW) this._ensureSwitchyardCrew(state, record, spec);
    this._ensureSwitchyardRails(state);

    // Railed movement with loop spacing: each car advances toward the car ahead
    // but never inside the gap, so a blocked loop visibly queues.
    for (const loop of yard.loops) {
      const rows = this._switchyardLoopCars(record, loop.id);
      for (const row of rows) {
        const entity = this._switchyardCars.get(row.id);
        if (!entity || entity.alive === false) continue;
        // The yard positions every car itself each tick, even while the pilot is far away,
        // so a dormant car is never ballistic. Keep its last-exact clock current or activity
        // promotion (a shot pins the car exact) adds a second ballistic catch-up drift on top.
        if (entity.activity) entity.activity.lastExactT = simTime;
        if (row.state === 'railed') {
          // Hull poll tracks the ledger only. It never derails on its own:
          // inert hull loss (rock, mine, weather) is not an attack — derails
          // come from the attacker-gated combat:damage door or the ram door.
          const hullNow = Number(entity.hull);
          if (Number.isFinite(hullNow)) row.hull = Math.max(1, Math.min(yard.carHull, hullNow));
          if (row.state !== 'railed') continue;
          let ahead = Infinity;
          for (const other of rows) {
            if (other === row) continue;
            ahead = Math.min(ahead, switchyardAheadDistance(row.s, other.s, loop.length));
          }
          const allowance = Math.max(0, ahead - yard.minGap);
          const advance = Math.min(loop.speed * dtS, allowance);
          row.s = ((row.s + advance) % loop.length + loop.length) % loop.length;
          const pt = switchyardLoopPoint(loop, row.s, this._switchyardPointOut);
          const speedNow = advance / dtS;
          entity.pos.x = pt.x;
          entity.pos.z = pt.z;
          entity.vel.x = pt.dirX * speedNow;
          entity.vel.z = pt.dirZ * speedNow;
          entity.rot = pt.rot;
          if (entity.data) delete entity.data.switchyardDerailed;
        } else if (row.state === 'derailed') {
          // Free drift, braking to rest beside the rail.
          const decay = Math.exp(-dtS / yard.driftTauS);
          entity.vel.x = (Number(entity.vel.x) || 0) * decay;
          entity.vel.z = (Number(entity.vel.z) || 0) * decay;
          row.pos = { x: entity.pos.x, z: entity.pos.z };
          row.vel = { x: entity.vel.x, z: entity.vel.z };
          // The tow starts on schedule once a crew ship is at the fault.
          if (row.reRailAtS != null && simTime >= row.reRailAtS) {
            let crewNear = false;
            for (const crewSpec of SWITCHYARD_CREW) {
              const crewRow = record.crew[crewSpec.id];
              if (!crewRow || crewRow.targetCarId !== row.id) continue;
              const crewEnt = this._switchyardCrew.get(crewSpec.id);
              if (crewEnt && crewEnt.alive !== false && crewEnt.pos
                && Math.hypot(crewEnt.pos.x - entity.pos.x, crewEnt.pos.z - entity.pos.z) <= 140) {
                crewNear = true;
                break;
              }
            }
            if (crewNear) {
              row.state = 'rerailling';
              row.towAtS = simTime;
              row.towFrom = { x: entity.pos.x, z: entity.pos.z };
            }
          }
        } else if (row.state === 'rerailling') {
          const t = Math.min(1, Math.max(0, (simTime - (row.towAtS || simTime)) / yard.reRailTowS));
          const e = t * t * (3 - 2 * t);
          const pt = switchyardLoopPoint(loop, row.s, this._switchyardPointOut);
          const from = row.towFrom || { x: pt.x, z: pt.z };
          entity.pos.x = from.x + (pt.x - from.x) * e;
          entity.pos.z = from.z + (pt.z - from.z) * e;
          entity.vel.x = pt.dirX * loop.speed * 0.5;
          entity.vel.z = pt.dirZ * loop.speed * 0.5;
          entity.rot = pt.rot;
          row.pos = { x: entity.pos.x, z: entity.pos.z };
          row.vel = { x: entity.vel.x, z: entity.vel.z };
          if (t >= 1) {
            row.state = 'railed';
            row.derailedAtS = null;
            row.reRailAtS = null;
            row.towFrom = null;
            row.towAtS = null;
            row.pos = null;
            row.vel = null;
            row.spilled = false;
            row.hull = yard.carHull; // a re-railed car is whole again
            entity.hull = yard.carHull;
            entity.hullMax = yard.carHull;
            if (entity.data) delete entity.data.switchyardDerailed;
            for (const crewSpec of SWITCHYARD_CREW) {
              const crewRow = record.crew[crewSpec.id];
              if (crewRow && crewRow.targetCarId === row.id) {
                crewRow.mode = 'hold';
                crewRow.targetCarId = null;
              }
            }
            if (this.bus && typeof this.bus.emit === 'function') {
              this.bus.emit('toast', {
                text: `Switchyard crew — car ${row.id} is back on the ${loop.id} loop.`,
                kind: 'success', ttl: 5,
              });
              this.bus.emit('tethysSwitchyard:rerailed', {
                carId: row.id, loopId: row.loopId, atS: simTime,
                pos: { x: entity.pos.x, z: entity.pos.z },
              });
            }
          }
        }
      }
    }

    // Crew flight: hold station at home, or fly to the fault car and hold there.
    // Intent goes through the flight owner like every other working hull.
    for (const spec of SWITCHYARD_CREW) {
      const crewRow = record.crew[spec.id];
      const entity = this._switchyardCrew.get(spec.id);
      if (!crewRow || !entity || entity.alive === false || !entity.data) continue;
      let tx = spec.homeGlobal.x;
      let tz = spec.homeGlobal.z;
      if (crewRow.mode === 'respond' && crewRow.targetCarId) {
        const targetRow = record.cars[crewRow.targetCarId];
        const targetEnt = this._switchyardCars.get(crewRow.targetCarId);
        if (targetRow && targetRow.state !== 'railed') {
          // The world save carries this ledger, not the visit's crew entities.
          crewRow.pos = { x: entity.pos.x, z: entity.pos.z };
          crewRow.vel = { x: entity.vel.x, z: entity.vel.z };
          crewRow.rot = entity.rot;
          const tp = targetEnt && targetEnt.pos ? targetEnt.pos : targetRow.pos;
          if (tp) { tx = tp.x; tz = tp.z; }
        } else {
          crewRow.mode = 'hold';
          crewRow.targetCarId = null;
        }
      }
      if (crewRow.mode !== 'respond' && crewRow.pos) {
        delete crewRow.pos;
        delete crewRow.vel;
        delete crewRow.rot;
      }
      const dx = tx - (entity.pos && entity.pos.x || tx);
      const dz = tz - (entity.pos && entity.pos.z || tz);
      const dist = Math.hypot(dx, dz);
      const intent = entity.data.intent || (entity.data.intent = {
        moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, aimAngle: entity.rot || 0,
      });
      if (dist > 12) intent.aimAngle = Math.atan2(dz, dx);
      intent.moveZ = dist <= 24 ? 0 : Math.min(1, dist / 160);
      intent.moveX = 0;
      intent.boost = false;
      intent.fire = false;
      intent.brake = dist <= 24;
      intent.switchyardFaultId = crewRow.mode === 'respond' ? crewRow.targetCarId : null;
    }
    this._updateSwitchyardTugs(state, record);
    record.updatedAtS = simTime;
  },

  _switchyardDiagnostics(state, simTime) {
    const raw = state && state.world && state.world.discovery
      && state.world.discovery[TETHYS_SWITCHYARD_SECTOR_ID]
      && state.world.discovery[TETHYS_SWITCHYARD_SECTOR_ID].switchyard;
    const record = normalizeSwitchyardRecord(raw);
    const cars = SWITCHYARD_CARS.map((spec) => {
      const row = record.cars[spec.id];
      const entity = this._switchyardCars && this._switchyardCars.get(spec.id);
      return Object.freeze({
        id: spec.id,
        loopId: spec.loopId,
        state: row.state,
        hull: row.hull,
        live: !!(entity && entity.alive !== false),
        queued: row.state === 'railed' && (() => {
          const loop = TETHYS_SWITCHYARD_LOOP_BY_ID[row.loopId];
          let ahead = Infinity;
          for (const otherSpec of SWITCHYARD_CARS) {
            if (otherSpec.loopId !== row.loopId || otherSpec.id === spec.id) continue;
            ahead = Math.min(ahead, switchyardAheadDistance(row.s, record.cars[otherSpec.id].s, loop.length));
          }
          return ahead <= TETHYS_SWITCHYARD.minGap + 1;
        })(),
      });
    });
    void simTime;
    const tugs = SWITCHYARD_TUGS.map((spec) => {
      const entity = this._switchyardTugs && this._switchyardTugs.get(spec.id);
      return Object.freeze({
        id: spec.id,
        live: !!(entity && entity.alive !== false),
        holding: !!(entity && entity.data && entity.data.switchyardHold === true),
      });
    });
    return Object.freeze({
      id: TETHYS_SWITCHYARD_ID,
      sectorId: TETHYS_SWITCHYARD_SECTOR_ID,
      cars: Object.freeze(cars),
      tugs: Object.freeze(tugs),
      heldTraffic: Number(this._switchyardHeldCount) || 0,
      crewResponding: SWITCHYARD_CREW.filter((spec) => record.crew[spec.id].mode === 'respond').length,
    });
  },

  _clear(why) {
    if (this._deck && why !== 'inactive_route') leaveKeplerDeck(this);
    if (why !== 'inactive_route') this._deckAdvice = null;
    if (why === 'save_loaded') this._wakeRig = null;
    else if (this._wakeRig && why !== 'inactive_route') retireWake(this);
    this._announcedSectorLaw = null;
    if(['new_game','destroy','save_restoring','save_loaded','sector_exit'].includes(why))this._orchardEpoch=(this._orchardEpoch||0)+1;
    this._clearOrchard();
    this._clearWinnow();
    this._clearCinder(why);
    this._clearKillMachines(why);
    this._clearAperture(why);
    this._clearReef(why);
    this._clearWeather(why);
    this._clearMetronome(why);
    this._retireSwitchyardBodies(why);
    this._retireMillBodies();
    if (why === 'new_game' || why === 'destroy') {
      this._industryLedger = null;
      this._industrySiteResult = null;
      if (this._killCollateral) this._killCollateral.clear();
    }
    this._machineSector = null;
    this._fieldSource = null;
  },
};

export default environmentalMachinery;
