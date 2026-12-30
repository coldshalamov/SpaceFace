// Worker domain projections and delta publisher. Page consumers import simFacade directly.
import { projectEmergent } from './emergentProjection.js';
import {
  DOMAIN_MIRROR_KEYS, DOMAIN_COLD_BYTES, DOMAIN_COLD_TICKS, domainConfigRevision,
  activeDomainConfig, domainContainerKind, isCanonicalObject, cloneDomainValue, canonicalClone,
} from './simFacade.js';
export {
  noteMirrorLeaf, stageRunProjection, createReadModel, applyWeaponVfxProjectiles, applySpawnInfos,
  revokeCeresCradleReceipts, applyFacadePose, applyEntityVitals,
  applyCeresWorkfleetActuation, applyDestroyIds, applyAuxUpserts, applyAuxRemovals,
  DOMAIN_MIRROR_KEYS, DOMAIN_COLD_BYTES, DOMAIN_COLD_TICKS, createDomainMirroringProfile,
  configureDomainMirroring, canonicalClone, deepAssignInPlace, applyDomainPathUpdate,
  readModelDomain,
} from './simFacade.js';
import { powerGrip } from '../../systems/powerVerbs.js';
import { playerHistoryScore } from '../../data/missions.js';
import { projectIlexGreenhouse } from '../../data/ilexGreenhouse.js';
import { IRON_MAW } from '../../data/encounters/capital-boss/iron-maw.js';
import { IRON_KRAKEN_PROFILES } from '../../data/ironKraken.js';
import { LAST_SHIFT, lastShiftFactIds, lastShiftLocalReport } from '../../data/lastShift.js';
import { resolveOrchardForecast } from '../../world/anvilOrchardForecast.js';
import { ANVIL_ORCHARD } from '../../data/anvilOrchard.js';
import { isOrchardPod } from '../../data/anvilOrchardIdentity.js';
import { sha256Hex } from '../../runtime/runtimeFingerprint.js';
import { nowNs } from './simRealm.js';
import { projectNpcJobsById, projectLanternWard } from './npcJobsMirror.js';
import { latestPlayerImpactFromTrace } from '../../combat/presentationImpact.js';
import { recoveryOperationId } from '../../combat/recoveryOperation.js';
import { haulCarriedBy, haulStrengthNow, readHaul } from '../../combat/haulState.js';

/**
 * Set digest shared by both lanes: worker digests the live collect's ids, main
 * digests readModelCollectIds — equal digests prove the read-model collect
 * returns the same set. FNV-1a over the sorted id list; ids are safe-integers
 * (f64) so sort must be numeric.
 */
export function digestIds(ids) {
  const sorted = (ids || []).slice().sort((a, b) => a - b);
  let h = 0x811c9dc5;
  for (const id of sorted) {
    const s = String(id);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x2c;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Per-key canonical-serialization ship cap (report-only): any single mirrored
// value whose signature exceeds this is flagged in the run diagnostics.
export const DOMAIN_SHIP_CAP_BYTES = 256 * 1024;
const DOMAIN_ROOT_SEGMENTS = DOMAIN_MIRROR_KEYS.map((key) => key.split('.'));

function resolveDomainSegments(state, segments) {
  let node = state;
  for (const seg of segments) {
    if (node == null) return undefined;
    node = node[seg];
  }
  return node;
}

// Live-state accessor for a mirrored key. Every segment walks off the state
// root — 'world.currentSectorId' reaches state.world.currentSectorId, and the
// stage-6 leaf keys ('sectorSim.field', 'drill.scan', 'world.records.byId')
// walk their full path. A dead segment resolves to undefined: the differ then
// treats the leaf as absent rather than throwing on a missing container.
export function resolveDomainValue(state, key) {
  if (!state) return undefined;
  return key.indexOf('.') < 0 ? state[key] : resolveDomainSegments(state, key.split('.'));
}

// Path granularity: mirrored roots are diffed at leaf-path level, not whole-key.
// A whole-key diff forces a full canonical walk of the largest roots every tick
// (economy ≈ 3.9 MB, measured stage-4 census) — ~75 ms/tick. Expansion descends
// into plain-object children up to the declared depth so big roots split into
// per-leaf paths (economy.markets.<station>, combat.attachments, ...).
// Every cadence below is in simulation ticks (60 a second), not reply passes: a
// flying worker diffs about ten times a second, and each pass signs every leaf
// whose slot came up since the pass before it. A pass with no step counts as one
// tick, so cold leaves still arrive while the world is paused.
// Cadence tiers (measured stage-4 census): leaf paths > DOMAIN_COLD_BYTES
// re-sign every DOMAIN_COLD_TICKS ticks; > DOMAIN_WARM_BYTES every
// DOMAIN_WARM_TICKS; smaller leaves every pass. The probe always reports the
// last-signed digest per leaf path, so it stays consistent with the facade
// state between cold/warm re-signs (facades trail live by the tier interval
// at worst — the signed digest still describes the shipped content).
// massline2: 2 — the throw's release window (massline2.throw.solution) lasts a few ticks; as one big leaf it re-signed
// on the cold/warm cadence and the main-thread throw cue lit late or never. Split, it ships every pass.
export const DOMAIN_EXPAND = Object.freeze({ economy: 2, combat: 1, story: 1, input: 1, meta: 1, player: 1, run: 1, salvageOutfits: 2, massline2: 2, convoyRaid: 3, towjawView: 2, derelictExpeditionView: 3, stormChaseView: 3, kineticCatalystsPublic: 2 });
// player: 1 — the wallet/cargo fields the UI reads hot (player.credits,
// player.cargo) sign every pass instead of trailing the monolithic player
// leaf's cold-tier 60-tick interval: a settled trade used to leave the facade
// showing pre-trade credits for up to a full cold period.
// run: 1 — phase identity travels with the body reply; other top-level run
// values keep their existing slow cadence and nested bags remain bounded leaves.
// Path-prefix expansion overrides: a matching prefix raises the expansion
// depth for that subtree. None active — measured 2026-10: expanding
// economy.markets one more level (per-commodity rows) balloons the leaf set
// from ~150 to ~1300 and the fixed per-pass walk (~1µs/leaf) costs more than
// the ship bytes it saves. Kept as a tuning knob for stage 5+.

export const DOMAIN_WARM_BYTES = 1024;
export const DOMAIN_WARM_TICKS = 10;
// Expanded containers re-enumerate their children on this cadence instead of
// every tick (add/remove detection trails by the interval; leaf signing inside
// the known set keeps its own tier cadence). Warm leaves and enumerations are
// staggered round-robin by node slot so per-pass cost stays flat. Cold leaves
// use the same staggering: signing every market/history leaf on one pass
// stalls the worker's next pose reply even if the average cost looks small.
// The old aligned offset remains available for explicit diagnostic comparisons.
export const DOMAIN_ENUM_TICKS = 10;
export const DOMAIN_COLD_OFFSET = DOMAIN_COLD_TICKS >> 1;
// Per-domain freshness budgets: leaf paths under a listed root re-sign no more
// often than N ticks. The effective interval is max(sizeTier, cadence), so a
// cadence above 1 only ever RELAXES a leaf (small UI bags refresh ~6x/s, slow
// ones ~1-2x/s). A cadence of 1 names a value the player is watching: it signs
// on every pass, whatever its size. Roots not listed keep the size tier.
export const DOMAIN_CADENCE = Object.freeze({
  economy: 10, missions: 10, story: 10, factions: 30,
  sectorSim: 10, npcJobs: 30, 'npcJobs.revision': 1, factionPresence: 10, automation: 30,
  'npcJobs.lanternWard': 6,
  'npcJobs.ceresWorkfleet.phase': 1,
  ceresWinchingOffer: 1,
  ceresNinthMouthOffer: 1,
  'npcJobs.ceresNinthMouth': 1,
  sites: 10,
  salvageOutfits: 10,
  cinderglassJobView: 6, cinderglassJobToken: 1, cinderglassJobPresentationReady: 1,
  onboarding: 10, meta: 30, run: 30, save: 10, aceMemory: 60,
  'heroManeuverReadModel': 6, 'dockingPresentation': 1,
  'counterweightCircuitGhost': 60,
  // Native phase identity shares the body reply's clock. A paced intro label over already-live
  // field motion misrepresents the public round; history retains the run root cadence.
  'run.kind': 1, 'run.ruleset': 1, 'run.arenaId': 1, 'run.phase': 1, 'run.wave': 1, 'run.retireToken': 1,
  // The four numbers the Swarm panel paints straight from the run.
  'run.score': 1, 'run.xp': 1, 'run.level': 1, 'run.credits': 1,
  // The mining soft-lock target (mining.js _setLockTargetId writes player.miningTargetId) is
  // the page's drill cue: sign it every pass so B never reads a stale lock after a rock changes.
  'player.miningTargetId': 1,
  // The completion census is sampled alongside phase by player-truth and the HUD. Keep the
  // resolved count on the same reply as cleanup so a finished wave cannot present a stale kill
  // total after its phase has already advanced.
  'run.resolvedThreat': 1,
  // The HUD also reads the planned count while a wave is active. Ship a changed budget with the
  // next domain reply; unlike spawnedThreat this is a small plan value, not a recurring census.
  'run.threatBudget': 1,
  // The accept beat must reach the facade inside its own publish window, not the
  // missions root cadence — Mission Log / HUD / contracts render off the mirror.
  'missions.active': 1,
  'stationServices': 6,
  'world.sectors': 10, 'world.discovery': 10, 'world.records': 60,
  'world.frontierRumors': 10, 'world.scanPings': 10, 'world.activeSector': 10,
  'world.vestaOreCache': 60, 'world.pallasHiddenCache': 60,
});
// Every Nth probe ships the full slot/digest set instead of the changed-set
// delta: a periodic whole-facade re-verification that also re-checks for
// facade paths the live state no longer has.
export const DOMAIN_PROBE_SWEEP_TICKS = 60;

// Cadence keys name the mirrored root OR a dot-prefix of it — 'sectorSim' binds
// 'sectorSim.field', 'world.records' binds 'world.records.byId'. Longest prefix
// wins — a leaf entry may tighten OR relax the root it sits under.
const DOMAIN_CADENCE_KEYS = Object.keys(DOMAIN_CADENCE);
function domainCadenceFor(rootKey) {
  let ticks = 0;
  let bestLen = -1;
  for (const key of DOMAIN_CADENCE_KEYS) {
    if (key.length <= bestLen) continue;
    if (rootKey === key || rootKey.startsWith(`${key}.`)) {
      bestLen = key.length;
      ticks = DOMAIN_CADENCE[key];
    }
  }
  return ticks;
}

// Mutable mirroring profile (stage-7 item B): the differ consumes this in the
const NPC_JOBS_MIRROR_RULE = Object.freeze({ project: 'npcJobs' });
const COMBAT_TRACE_PRESENTATION_RULE = Object.freeze({ project: 'combatPause' });
const ORCHARD_FORECAST_MIRROR_RULE = Object.freeze({ project: 'orchardForecast' });
const ILEX_GREENHOUSE_MIRROR_RULE = Object.freeze({ project: 'ilexGreenhouse' });
const ORCHARD_EXPOSURE_MIRROR_RULE = Object.freeze({ project: 'orchardExposure' });
const AFTERMATH_CAUSES_MIRROR_RULE = Object.freeze({ project: 'aftermathCauses' });
// Worker scratch that lives beside readable state: lists full of live bodies, and each
// pilot's fading fixes on cloaked ships. No page code reads either, and both change every tick.
const ALIEN_ECOLOGY_MIRROR_RULE = Object.freeze({ drop: ['_machineScanCache', '_sorterTargetCache', '_faunaScanCache'] });
const WORKER_ONLY_RULE = Object.freeze({ project: 'workerOnly' });

// Find the leaf-view rule covering a leaf path, or null. leafSegs must equal
// the full segment count (rule prefix + path suffix) so a rule can't reach
// deeper into a subtree than it declared.
function builtinDomainLeafViewFor(segs) {
  if (segs.length === 2 && segs[0] === 'combat' && segs[1] === 'lastPlayerDefeat') {
    return { project: 'recoveryReport', hotPresentation: true };
  }
  // Winding up on a launch totem he turns four times a second, and a bent arrow is over the hot size.
  if (segs.length === 2 && segs[0] === 'player' && segs[1] === 'launchTotem') return { hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'world.counterweightCircuit.discovered') return { hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'passageLampView') return { hotPresentation: true };
  if (segs.length === 1 && ['dockingPresentation', 'ceresWinchingOffer', 'ceresNinthMouthOffer', 'counterweightCircuitOffer', 'counterweightCircuitView', 'breakwaterSpurOffer', 'breakwaterSpurView', 'cinderglassJobView', 'cinderglassJobToken', 'cinderglassJobPresentationReady', 'factionPresence.desk'].includes(segs[0])) return { hotPresentation: true };
  if (segs.length === 1 && ['planet.active', 'planet.siteId'].includes(segs[0])) return { hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'jump') return { project: 'jump' };
  if (segs.length === 1 && segs[0] === 'planet.player') return { project: 'planetPlayer', hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'planet.center') return { project: 'planetCenter', hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'factionPresence.servicesByStation') return { project: 'dockedFactionService', hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'economyContracts.massScale.slips') return { project: 'heliosWeightSlip', hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'missions') return { project: 'contractHistory' };
  if (segs.length === 1 && segs[0] === 'stationServices') return { project: 'stationYard' };
  if (segs.length === 1 && segs[0] === 'lawSecurity.customsWeir') return { hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'drill') return { project: 'drillPresentation', hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'lineProgression') return { project: 'lineProgression', hotPresentation: true };
  if (segs.length === 1 && segs[0] === 'masslineAcquisition') return { project: 'masslineAcquisition' };
  if (segs.length === 1 && (segs[0] === 'emergent' || segs[0] === 'massSeed' || segs[0] === 'hullBurst')) {
    return { project: segs[0], hotPresentation: true };
  }
  if (segs.length === 1 && segs[0] === 'thrownCarryBodies') return { project: 'thrownBodies', hotPresentation: true };
  if (segs.length === 1 && ['massline2', 'fields', 'gyreSnare', 'travelLanes'].includes(segs[0])) {
    return { project: segs[0], hotPresentation: true };
  }
  // massline2 is mirrored two levels deep (DOMAIN_EXPAND), so the one-root projection below never sees it:
  // the solver read leaves carry their own bounded field list.
  if (segs.length === 3 && segs[0] === 'massline2' && segs[1] === 'throw'
    && (segs[2] === 'solution' || segs[2] === 'selfSolution')) return { project: 'lineSolution', hotPresentation: true };
  if (segs.length === 2 && segs[0] === 'massline2' && segs[1] === 'cloakTracks') return WORKER_ONLY_RULE;
  if (segs.length === 1 && segs[0] === 'world.alienEcology') return ALIEN_ECOLOGY_MIRROR_RULE;
  if (segs.length === 1 && segs[0] === 'capitalBossEncounters') return { project: 'capitalBossPresentation' };
  if ((segs.length === 1 && segs[0] === 'world.lastShift')
      || (segs.length === 2 && segs[0] === 'world' && segs[1] === 'lastShift')) {
    return { project: 'lastShiftLocalReport', hotPresentation: true };
  }
  if (segs.length === 1 && segs[0] === 'ilexGreenhousePublic') return ILEX_GREENHOUSE_MIRROR_RULE;
  if (segs.length === 1 && segs[0] === 'planet.orchardForecast') return ORCHARD_FORECAST_MIRROR_RULE;
  if (segs.length === 1 && segs[0] === 'planet.ships') return ORCHARD_EXPOSURE_MIRROR_RULE;
  if (segs.length === 1 && segs[0] === 'aftermathWrecks.causes') return AFTERMATH_CAUSES_MIRROR_RULE;
  // DOMAIN_MIRROR_KEYS keeps dotted leaf paths as one logical root on the worker wire; the main
  // lane splits that segment while grafting it into state.npcJobs.byId.
  if ((segs.length === 1 && segs[0] === 'npcJobs.byId')
      || (segs.length === 2 && segs[0] === 'npcJobs' && segs[1] === 'byId')) {
    return NPC_JOBS_MIRROR_RULE;
  }
  if ((segs.length === 1 && segs[0] === 'npcJobs.lanternWard')
      || (segs.length === 2 && segs[0] === 'npcJobs' && segs[1] === 'lanternWard')) {
    return { project: 'lanternWard', hotPresentation: true };
  }
  return null;
}

function configuredDomainLeafViewFor(segs) {
  for (const rule of activeDomainConfig.leafViews) {
    if (segs.length !== rule.leafSegs) continue;
    const p = rule.segs;
    let match = true;
    for (let i = 0; i < p.length; i++) {
      if (segs[i] !== p[i]) { match = false; break; }
    }
    if (match) return rule;
  }
  return null;
}

function isNpcJobsByIdPath(segs) {
  return (segs.length === 1 && segs[0] === 'npcJobs.byId')
    || (segs.length === 2 && segs[0] === 'npcJobs' && segs[1] === 'byId');
}

// Shallow key-drop projection for a leaf-view rule. Returns a copy minus the
// dropped keys — never mutates the live value; callers sign/clone the result
// so the facade stores exactly the projected (shipped) content.
function projectMarketLive(v) {
  if (!isCanonicalObject(v)) return v;
  const commodityIds = Object.keys(v);
  let hasHistory = false;
  for (const commodityId of commodityIds) {
    const listing = v[commodityId];
    if (isCanonicalObject(listing) && Object.hasOwn(listing, 'history')) {
      hasHistory = true;
      break;
    }
  }
  if (!hasHistory) return v;
  const out = {};
  for (const commodityId of commodityIds) {
    const listing = v[commodityId];
    if (!isCanonicalObject(listing) || !Object.hasOwn(listing, 'history')) {
      out[commodityId] = listing;
      continue;
    }
    const projected = {};
    for (const key of Object.keys(listing)) {
      if (key !== 'history') projected[key] = listing[key];
    }
    out[commodityId] = projected;
  }
  return out;
}

// With no recent blow the search went through the whole 4096-row ring on every pass.
const impactReads = new WeakMap();

function projectCombatTraceForPause(v, playerId) {
  if (!isCanonicalObject(v) || !Array.isArray(v.events)) return v;
  return {
    playerId: playerId == null ? null : playerId,
    latestPlayerImpact: latestPlayerImpactFromTrace(v, playerId, impactReads),
  };
}

function projectOrchardExposure(state, records) {
  const out = {};
  if (!state?.planet?.active || state.planet.siteId !== ANVIL_ORCHARD.planetId
    || state.world?.currentSectorId !== ANVIL_ORCHARD.sectorId || !isCanonicalObject(records)) return out;
  let count = 0;
  for (const id of Object.keys(records)) {
    if (count >= ANVIL_ORCHARD.socketCount) break;
    const entity = state.entities?.get?.(Number(id));
    const rec = records[id];
    if (!entity || !isOrchardPod(entity) || entity.physicsBody.dynamic !== true
      || entity.data.masslineTetherable !== true || !Number.isSafeInteger(entity.occupantGeneration)
      || entity.occupantGeneration < 1 || rec?.occupantGeneration !== entity.occupantGeneration
      || !Number.isFinite(rec.lastThermalAt) || rec.lastThermalAt < 0 || rec.lastThermalAt > state.simTime
      || !Number.isFinite(rec.heat) || rec.heat < 0 || rec.heat > 1
      || !['outside', 'influence', 'sling', 'skim', 'danger', 'reentry'].includes(rec.region)
      || ![null, 'skim', 'commit', 'breakup', 'descent'].includes(rec.stage)) continue;
    out[id] = { occupantGeneration: rec.occupantGeneration, lotId: entity.data.worldRecordId,
      heat: rec.heat, stage: rec.stage, region: rec.region, lastThermalAt: rec.lastThermalAt };
    count++;
  }
  return out;
}

function selectPresentationFields(source, keys) {
  if (!source || typeof source !== 'object') return null;
  const out = {};
  for (const key of keys) if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
  return out;
}

const AFTERMATH_CAUSE_FIELDS = ['fingerprint', 'shapeId', 'sectorId', 'outcome',
  'createdTick', 'manifestId', 'commodityId'];

// The appraisal normalizes the class from its earned/granted inputs; the cable and HUD also
// read the owner's current verdict. Keep private, unbounded stamp history off the wire.
const LINE_PROGRESSION_FIELDS = ['schemaVersion', 'tonnageLoggedT', 'highestHeldMassT',
  'classIndex', 'grantedClassSteps', 'trialClassSteps', 'classFullControlMassT', 'overClass'];

function projectAftermathCauses(causes) {
  // aftermathWrecks owns the 24-cause cap and restore normalization. Mirror only
  // the conversation facts; an absent restored book must also clear old facade rows.
  const out = {};
  if (isCanonicalObject(causes)) {
    for (const [id, cause] of Object.entries(causes)) {
      if (isCanonicalObject(cause)) out[id] = selectPresentationFields(cause, AFTERMATH_CAUSE_FIELDS);
    }
  }
  return out;
}

const LINE_SOLUTION_FIELDS = ['valid','onSolution','errorRad','tolRad','interceptAngle','payloadSpeed',
  'clearance','decisionStale','fieldAware','degraded','turnRate','sampleTick','sampleAgeTicks',
  'sampleIntervalTicks','sampleSequence','sampled','timeToSolution','timeOfFlight','predicted',
  'projectedPath','window','relativeSpeed','missDistance','impactTime','model','decisionTick','reachable',
  'targetId','targetPos','targetKind'];
const FIELD_PRESENTATION_FIELDS = ['id','kind','sourceId','ownerId','tag','center','dir','radius','strength',
  'falloff','phase','lifecyclePhase','halfAngleRad','halfWidth','volume','palette','expireAt','engaged',
  'distortionRadius','distortionStrength','hitchedCount','edgeSoftRad','innerRadius','innerSoft','damping',
  'thermal','filters','frame','lockStrength','pitch'];
const GYRE_PRESENTATION_FIELDS = ['phase','nose','maw','coneLen','halfAngleRad','endRadius','coreId',
  'coreMaterial','coreTypeId','clumpMass','clumpRadius','absorbs','maxClumpMass','strain01','corePos',
  'coreAngVel','launchDir','members','launchedId','ballPos','ballVx','ballVz','ballAngVel','ballMass',
  'ballTtl01','ballTtlLeftS','basinCount','ballClumpRadius','launchWindup01','launchBurst01','ballGrave',
  'graves','thrownBeat','thrownTick','basinSpots','dropReason','fuseS','liveBalls','absorbDir','absorbR',
  'balls','tornId','tornPos','tornDir','tornGentle','deflectCount','deflectLane','ballOverflow','suckRadius',
  'swirlBlend','orbitSeed','ballTtlS','full','refusals','refusal','towCount','tooHeavyCount'];

// The canonical drill owner has a 28 x 45 board. Keep its presentation atomic:
// an avatar from a new session must never be paired with an old field or target life.
function projectDrillPresentation(source) {
  if (!source || typeof source !== 'object') return null;
  const fields = (value, names) => {
    if (!value || typeof value !== 'object') return null;
    const out = {};
    for (const key of names) {
      const entry = value[key];
      if (entry === null || typeof entry === 'boolean' || (typeof entry === 'number' && Number.isFinite(entry))) out[key] = entry;
      else if (typeof entry === 'string') out[key] = entry.slice(0, 128);
    }
    return out;
  };
  const point = value => fields(value, ['col', 'row']);
  const out = fields(source, ['active','asteroidId','asteroidGeneration','fieldId','boreFamily','rockBudget','rockBudgetMax',
    'drillDir','moveCooldown','drillTemp','overheated','drillEnergy','energyDepleted','gasHits',
    'tilesCleared','maxDepth','sessionElapsed','chargeArmed','chargePayload','chargeStock','chargeCooldown','chargesSet']);
  const requestId = fields(source, ['_requestId'])._requestId;
  if (requestId != null) out.requestId = requestId;
  out.avatar = fields(source.avatar, ['col','row','fromCol','fromRow','moveDuration','moveElapsed','faceDir','isDrilling','drillBlocked']);
  if (out.avatar) out.avatar.drillTarget = point(source.avatar.drillTarget);
  out.scan = fields(source.scan, ['cooldown','active','serial','contacts']);
  out.chargeAim = point(source.chargeAim);
  out.charge = fields(source.charge, ['col','row','fuse','fuseS','payload']);
  if (out.charge && Array.isArray(source.charge.pattern)) out.charge.pattern = source.charge.pattern.slice(0, 1260).map(point);
  out.cableTrail = Array.isArray(source.cableTrail) ? source.cableTrail.slice(0, 1260).map(point) : [];
  out.yieldLog = {};
  for (const key of Object.keys(source.yieldLog || {}).slice(0, 128)) {
    if (key.length <= 128 && Number.isFinite(source.yieldLog[key])) {
      Object.defineProperty(out.yieldLog, key, { value: source.yieldLog[key], enumerable: true, writable: true, configurable: true });
    }
  }
  out.field = Array.isArray(source.field) ? source.field.slice(0, 28).map(column => Array.isArray(column)
    ? column.slice(0, 45).map(tile => {
      const shown = fields(tile, ['type','hp','maxHp','ore','yieldU','hazard','tierReq','hardness','risk',
        'stratum','rich','cave','fault','cracked','rubble','fill','vented','structure']);
      if (shown && tile.structure && typeof tile.structure === 'object') shown.structure = fields(tile.structure, ['id','defId']);
      return shown;
    }) : null) : null;
  return out;
}

function projectLastShiftLocalRecord(source) {
  if (source?.schema !== 1 || source.siteId !== LAST_SHIFT.siteId) return null;
  const status = source.bodies?.recorder?.status;
  const shown = {
    schema: 1, siteId: LAST_SHIFT.siteId,
    knownClueIds: lastShiftFactIds(source.knownClueIds),
    revision: Number.isInteger(source.revision) && source.revision >= 0 && source.revision <= 16
      ? source.revision : 0,
    receipts: [],
    bodies: ['live', 'returned', 'destroyed', 'salvaged'].includes(status)
      ? { recorder: { status } } : {},
  };
  // Use the same evidence/custody validator as the actual contact reader. A new scan
  // does not silently revise the last filed report; invalid receipts reveal no report.
  const report = lastShiftLocalReport({ world: { lastShift: source } });
  if (!report) return shown;
  const receipt = source.receipts.at(-1);
  shown.receipts.push({ id: receipt.id, revision: receipt.revision,
    clueIds: lastShiftFactIds(receipt.clueIds),
    destroyedClueIds: lastShiftFactIds(receipt.destroyedClueIds),
    text: receipt.text, at: receipt.at });
  if (report.recorderReturned) {
    const returned = source.recorderReturn;
    shown.recorderReturn = { id: returned.id, bodyKey: returned.bodyKey,
      stationId: returned.stationId, at: returned.at };
  }
  return shown;
}

// The simulation keys live throws by the body itself, which cannot cross: the page gets them by id.
export function projectThrownBodies(bodies) {
  if (!bodies?.size) return null;
  const out = new Map();
  for (const [body, life] of bodies) {
    if (body.carry && body.alive !== false) out.set(body.id, { life: life ?? null, until: body.carry.expiresTick });
  }
  return out.size ? out : null;
}

function projectDomainLeaf(rule, v, state) {
  // Dead bodies can be absent from the presentation roster after a rebuild.
  // Bind the report before signing it, so even a byte-identical save reload
  // publishes the new occupant's key without changing the durable receipt.
  if (rule?.project === 'recoveryReport' && v) {
    return { ...v, recoveryOperationId: recoveryOperationId(state, v) };
  }
  if (rule?.project === 'lastShiftLocalReport') return projectLastShiftLocalRecord(v);
  // The standing desk needs the board's score, including worked fields that never cross the wire.
  if (rule?.project === 'contractHistory' && v && state.ui?.docked) {
    return { ...v, offerHistoryScore: playerHistoryScore(state) };
  }
  if (rule?.project === 'stationYard') {
    const stationId = state?.ui?.docked === true && state.ui.dockedStationId;
    const player = v?.player;
    if (!stationId || !player || player.stationId !== stationId || v._departedLatch === true) return { player: null, stations: {} };
    const jobs = Array.isArray(player.jobs) ? player.jobs : [];
    let count = 0, head = null, hasRepair = false, hasRefuel = false, repairHull = 0, repairArmor = 0, refuelBooked = 0;
    for (const job of jobs) {
      if (!job) continue;
      count++;
      if (!head) head = selectPresentationFields(job, ['type', 'status', 'total', 'applied']);
      if (job.type === 'refuel') { hasRefuel = true; refuelBooked += Math.max(0, (Number(job.total) || 0) - (Number(job.applied) || 0)); }
      if (job.type === 'repair') {
        hasRepair = true;
        const remaining = Math.max(0, (Number(job.total) || 0) - (Number(job.applied) || 0));
        const shares = job.meta?.shares;
        repairHull += remaining * (Number.isFinite(Number(shares?.hull)) ? Number(shares.hull) : 1);
        repairArmor += remaining * (Number.isFinite(Number(shares?.armor)) ? Number(shares.armor) : 0);
      }
    }
    const yard = v.stations?.[stationId];
    return { player: { stationId, padIdx: player.padIdx, _lastHoldingEmit: player._lastHoldingEmit,
      summary: { count, head, hasRepair, hasRefuel, refuelBooked, repairHull, repairArmor } },
    stations: yard ? { [stationId]: selectPresentationFields(yard, ['waitingClients', 'busyCrews']) } : {} };
  }
  if (rule?.project === 'planetPlayer') return selectPresentationFields(v,
    ['region', 'regionRank', 'heat', 'stage', 'collectorOn']);
  if (rule?.project === 'planetCenter') return state?.planet?.active === true
    && Number.isFinite(v?.x) && Number.isFinite(v?.z) ? { x: v.x, z: v.z } : null;
  if (rule?.project === 'dockedFactionService') {
    const stationId = state?.ui?.docked === true && state.ui.dockedStationId;
    const row = stationId && v?.[stationId];
    const projected = selectPresentationFields(row, ['factionId', 'services', 'requiredRep', 'closedReason']);
    return projected ? { [stationId]: projected } : {};
  }
  if (rule?.project === 'heliosWeightSlip') {
    const id = 'mass-slip:eco_mass_scale_weight_audit_station_helios:0';
    const slip = v?.[id];
    const projected = selectPresentationFields(slip, ['slipId', 'sourceOfferId', 'missionId', 'kind',
      'issuer', 'reference', 'targetSlot', 'declaredMassT', 'measuredMassT', 'issuingStationId']);
    if (!projected) return {};
    const filing = slip.filedAtStations?.station_helios;
    projected.filedAtStations = filing ? { station_helios: selectPresentationFields(filing, ['outcome']) } : {};
    return { [id]: projected };
  }
  if (rule?.project === 'lineProgression') {
    const out = selectPresentationFields(v, LINE_PROGRESSION_FIELDS);
    if (!out) return null;
    const tether = state?.player?.tether;
    const targetId = tether?.active ? tether.targetId ?? null : null;
    const body = targetId == null ? null : state?.entities?.get?.(targetId) ?? null;
    // What the page needs to say which ships letting go now would break: the haul is worker-only.
    const load = body ? readHaul(state, body) : null;
    out.presentationHold = {
      targetId,
      attachmentId: tether?.active ? tether.attachmentId ?? null : null,
      occupantGeneration: body?.occupantGeneration ?? null,
      // Let go, a haul counts more of what it carries. The Freight Train breaks anything: a finite
      // number, so it survives the trip.
      strength: load ? Math.min(Number.MAX_SAFE_INTEGER, haulStrengthNow(state, { ...load, held: false })) : null,
      lumpRadius: load ? haulCarriedBy(state, body.id, body.occupantGeneration ?? null)?.shape?.reach || body.radius : null,
      // Only a haul with ships aboard bursts at the edge of the picture.
      aboard: load ? load.count : 0,
    };
    return out;
  }
  // Unfiled Ashfall jumps keep their actual destination inside the worker.
  if (rule?.project === 'jump' && v?._unfiled) return { ...v, targetSectorId: null };
  if (rule?.project === 'emergent') return projectEmergent(v);
  if (rule?.project === 'hullBurst') return v?.phase === 'active'
    ? { phase: 'active', kind: v.kind, hits: v.hits | 0, grip: !!v.grip } : null;
  if (rule?.project === 'massSeed') {
    if (!v || v.seedId == null || v.phase === 'idle') return null;
    return selectPresentationFields(v, ['seedId', 'phase', 'lockPos', 'lockAt', 'activeAt', 'warnAt', 'expireAt']);
  }
  if (rule?.project === 'thrownBodies') return projectThrownBodies(v);
  if (rule?.project === 'aftermathCauses') return projectAftermathCauses(v);
  if (rule?.project === 'drillPresentation') return projectDrillPresentation(v);
  if (rule?.project === 'massline2') {
    if (!v || typeof v !== 'object') return null;
    const line = v.throw;
    const shown = selectPresentationFields(line, ['armed','payloadId','aimTargetId','aimSynthetic']);
    if (shown) {
      shown.releaseTarget = selectPresentationFields(line.releaseTarget, ['kind','source','targetId','pos','radius','stable']);
      shown.lastThrow = selectPresentationFields(line.lastThrow, ['tick','releaseId','payloadId']);
      shown.solution = selectPresentationFields(line.solution, LINE_SOLUTION_FIELDS);
      shown.selfSolution = selectPresentationFields(line.selfSolution, LINE_SOLUTION_FIELDS);
    }
    return { throw: shown, cloak: selectPresentationFields(v.cloak, ['active','available','energy','radius','baseRadius']) };
  }
  if (rule?.project === 'workerOnly') return null;
  if (rule?.project === 'lineSolution') return selectPresentationFields(v, LINE_SOLUTION_FIELDS);
  if (rule?.project === 'fields') {
    if (!v || typeof v !== 'object') return null;
    const deployed = {};
    for (const [id, item] of Object.entries(v.deployed || {})) deployed[id] = selectPresentationFields(item, ['fieldId','kind','emitterId','deployedAt','expireAt']);
    return { powerGrip: powerGrip(state), coneActive: v.coneActive, cooldowns: selectPresentationFields(v.cooldowns, ['well','repulsor']),
      lastDenial: selectPresentationFields(v.lastDenial, ['kind','reason','at','readyAt']), deployed,
      plow: v.plow ? { held: Array.isArray(v.plow.held)
        ? v.plow.held.map(item => selectPresentationFields(item, ['id','generation','f','l','at','mass'])) : [],
        launchedAt: v.plow.launchedAt, launchedCount: v.plow.launchedCount } : null,
      active: Array.isArray(v.active) ? v.active.map(item => selectPresentationFields(item, FIELD_PRESENTATION_FIELDS)) : [],
      snapshot: Array.isArray(v.snapshot) ? v.snapshot.map(item => selectPresentationFields(item, FIELD_PRESENTATION_FIELDS)) : [],
      familyRead: selectPresentationFields(v.familyRead, ['edge','pin','bend','breakout']),
      telemetry: selectPresentationFields(v.telemetry, ['orbitNodes']) };
  }
  if (rule?.project === 'gyreSnare') return selectPresentationFields(v, GYRE_PRESENTATION_FIELDS);
  if (rule?.project === 'travelLanes') return selectPresentationFields(v, ['manufactured','inLane','infrastructureStage','infrastructureOperational','ceilingMult']);
  if (rule?.project === 'masslineAcquisition') {
    if (!v || typeof v !== 'object') return null;
    const selected = v.selected;
    return {
      schemaVersion: v.schemaVersion, id: v.id, publishedTick: v.publishedTick,
      publishedAt: v.publishedAt, validUntil: v.validUntil, reason: v.reason,
      selected: selected ? {
        targetId: selected.targetId, occupantGeneration: selected.occupantGeneration,
        targetType: selected.targetType, targetLabel: selected.targetLabel,
        context: selected.context, intentLabel: selected.intentLabel, confidence: selected.confidence,
        status: selected.status, reason: selected.reason,
        isMassSeedTetherEligible: selected.isMassSeedTetherEligible, seedStateWord: selected.seedStateWord,
      } : null,
    };
  }
  // npcJobs.byId is authoritative in the worker but a presentation mirror on the main side.
  // Project before canonicalization so the expensive planner/cargo/sidecar fields do not enter
  // the signed string or structured-clone update.  The worker state itself is never modified.
  if (rule?.project === 'capitalBossPresentation') {
    const fights = {};
    for (const [id, fight] of Object.entries(v?.fights || {})) {
      if (!fight || fight.started !== true || fight.terminal != null) continue;
      const cast = fight.cast;
      fights[id] = { fightId: fight.fightId, mode: fight.mode, wave: fight.wave, encounterId: fight.encounterId,
        bossId: fight.bossId, targetId: fight.targetId, started: true,
        suspended: fight.suspended, terminal: null, actIndex: fight.actIndex,
        phase: fight.phase, clock: fight.clock,
        plates: Array.isArray(fight.plates) ? fight.plates.map(p => ({ id: p.id, attached: p.attached, strainTicks: p.strainTicks })) : null,
        cast: cast ? { id: cast.id, beatId: cast.beatId, startedAt: cast.startedAt,
          locked: cast.locked, fired: cast.fired === true, shapes: cast.shapes } : null };
      if (fight.recovery && (fight.encounterId === IRON_KRAKEN_PROFILES.heavy.scoreId
          || fight.encounterId === IRON_KRAKEN_PROFILES.colossus.scoreId)) {
        fights[id].recovery = selectPresentationFields(fight.recovery, ['beatId', 'startedAt', 'durationTicks', 'heading', 'cancelled']);
      }
      if (fight.mode === 'swarm' && fight.encounterId === IRON_MAW.id && fight.recovery) {
        fights[id].recovery = selectPresentationFields(fight.recovery, ['beatId', 'startedAt', 'durationTicks', 'cancelled', 'mawFed', 'mawCounter']);
      }
    }
    return { fights };
  }
  if (rule?.project === 'ilexGreenhouse') return projectIlexGreenhouse(state);
  if (rule?.project === 'orchardForecast') return resolveOrchardForecast(state);
  if (rule?.project === 'ilexGreenhouse') return projectIlexGreenhouse(state);
  if (rule?.project === 'orchardExposure') return projectOrchardExposure(state, v);
  if (rule && rule.project === 'npcJobs') return projectNpcJobsById(v);
  if (rule?.project === 'lanternWard') return projectLanternWard(v);
  if (rule && rule.project === 'marketLive') return projectMarketLive(v);
  if (rule && rule.project === 'combatPause') return projectCombatTraceForPause(v, state && state.playerId);
  if (!rule || !Array.isArray(rule.drop) || !isCanonicalObject(v)) return v;
  let has = false;
  for (const k of rule.drop) {
    if (Object.hasOwn(v, k)) { has = true; break; }
  }
  if (!has) return v;
  const out = {};
  for (const k of Object.keys(v)) if (!rule.drop.includes(k)) out[k] = v[k];
  return out;
}

function builtinExpandDepthFor(segs) {
  if (segs[0] === 'combat' && segs[1] === 'lastPlayerDefeat') return null;
  // These roots are bounded presentation projections, even when a diagnostic
  // profile expands every root. Expanding their raw sources would bypass the
  // projector, and the facade must retain the same atomic projected path.
  if (segs[0] === 'emergent' || segs[0] === 'massSeed' || segs[0] === 'hullBurst') return null;
  if (segs[0] === 'drill' || segs[0] === 'capitalBossEncounters' || segs[0] === 'planet.ships'
    || segs[0] === 'planet.orchardForecast' || segs[0] === 'ilexGreenhousePublic'
    || segs[0] === 'aftermathWrecks.causes' || segs[0] === 'lineProgression'
    || segs[0] === 'stationServices' || segs[0] === 'factionPresence.servicesByStation' || segs[0] === 'factionPresence.desk'
    || segs[0] === 'economyContracts.massScale.slips') return null;
  // One live cable changes every tick, while the bounded broken-line history is mostly static.
  // Keep the complete facade, but diff individual attachment records so that live tension does
  // not clone and transport every old cable on every pose reply.
  return segs[0] === 'combat' && segs[1] === 'attachments' ? 3 : DOMAIN_EXPAND[segs[0]] || 0;
}

function expandDepthFor(segs, depth = builtinExpandDepthFor(segs)) {
  if (depth === null) return 0;
  if (isCombatAttachmentsPath(segs)) return depth;
  for (const rule of activeDomainConfig.expandPaths) {
    const p = rule.segs;
    if (p.length >= segs.length) continue;
    let match = true;
    for (let i = 0; i < p.length; i++) {
      if (segs[i] !== p[i]) { match = false; break; }
    }
    if (match && rule.depth > depth) depth = rule.depth;
  }
  return depth;
}

function isCombatAttachmentsPath(segs) {
  return segs[0] === 'combat' && segs[1] === 'attachments';
}

// Only the full diagnostic trace benefits from a signature watermark. The
// live pause projection reads backward to its first hit and signs that tiny
// receipt directly. It never copies the history or retains evicted events.
const COMBAT_TRACE_KEYS = ['nextSeq', 'capacity', 'events', 'dropped', 'hashU32', 'digest'];

function combatTraceWatermark(trace, previous, playerId) {
  if (!isCanonicalObject(trace) || !Array.isArray(trace.events)
      || !Number.isSafeInteger(trace.nextSeq) || trace.nextSeq < 1
      || !Number.isSafeInteger(trace.capacity) || trace.capacity < 1
      || !Number.isSafeInteger(trace.dropped) || trace.dropped < 0
      || !Number.isInteger(trace.hashU32) || trace.hashU32 < 0 || trace.hashU32 > 0xffffffff
      || typeof trace.digest !== 'string' || !/^[0-9a-f]{8}$/.test(trace.digest)
      || trace.events.length > trace.capacity) return null;
  const keys = Object.keys(trace);
  if (keys.length !== COMBAT_TRACE_KEYS.length) return null;
  for (const key of keys) if (!COMBAT_TRACE_KEYS.includes(key)) return null;
  const { events, nextSeq, capacity, dropped, hashU32, digest } = trace;
  // Canonical producer events are append-only. Check every retained identity
  // so even a middle replacement with unchanged counters forces a fresh sign.
  let same = previous && previous.trace === trace && previous.events === events
    && previous.playerId === playerId && previous.nextSeq === nextSeq
    && previous.capacity === capacity && previous.dropped === dropped
    && previous.hashU32 === hashU32 && previous.digest === digest
    && previous.refs.length === events.length;
  for (let i = 0; i < events.length; i++) {
    if (same && previous.refs[i] === events[i]) continue;
    if (!isCanonicalObject(events[i])) return null;
    same = false;
  }
  return same ? previous : { trace, events, playerId, nextSeq, capacity, dropped, hashU32, digest, refs: events.slice() };
}

function isCombatTracePath(segs) {
  return segs.length === 2 && segs[0] === 'combat' && segs[1] === 'trace';
}

// sha256 hex (truncated to 64-bit) of a canonical signature string — what
// crosses the wire in the probe. 16 hex chars per path keeps the per-tick
// probe under a few KB; collision risk is nil at ~150-path scale.
export function domainSigDigest(sig) {
  return sha256Hex(sig).slice(0, 16);
}

// --- canonical signature ----------------------------------------------------
//
// Deterministic serialization of a value's canonical (transport) form:
//   numbers/bigints/strings/booleans/null → typed literal tokens
//   plain objects & class instances       → own-enumerable sorted-key tuple
//   arrays                                → elements in order
//   Map                                   → entries sorted by key signature
//   Set                                   → values sorted by signature
//   Date/RegExp                           → tagged literal
//   typed arrays                          → ctor tag + elements in order
//   functions/undefined/symbols           → '@@opaque'
//   true back-edge revisits (cycles)      → '@@cycle'
// Shared references that are NOT ancestors of the current node re-sign by
// content (the signature describes data, not sharing topology — mutate-in-place
// facades legitimately hold different identity graphs than the live objects).
// `seen` is the ancestor set: add on descend, delete on ascend.
// The same traversal shapes canonicalClone, so a facade re-signs byte-identical
// to the live value it mirrors.

const SIG_OPAQUE = '@@opaque';
const SIG_CYCLE = '@@cycle';
const NO_SIGNED_SCALAR = Symbol('no signed scalar');

function isPlainAsciiJsonString(str) {
  const len = str.length;
  if (len > 128) return false;
  for (let i = 0; i < len; i++) {
    const c = str.charCodeAt(i);
    if (c < 32 || c > 126 || c === 34 || c === 92) return false;
  }
  return true;
}

export function writeDomainSignature(value, parts, seen) {
  writeCanonical(value, { output: parts, seen, parts: [], shapes: [] });
}

// Worker replies stream straight into the hash. Probes and sorted Map/Set
// keys request the exact same tokens as text, never a second encoding.
function createDomainHashScratch() {
  // Only ancestors count as cycles. The live stack is usually two or
  // three entries, so reuse it instead of adding and deleting Set nodes.
  const stack = [];
  const seen = {
    has(value) { return stack.includes(value); },
    add(value) { stack.push(value); },
    delete() { stack.pop(); },
    clear() { stack.length = 0; },
  };
  return { h1: 0, h2: 0, h3: 0, len: 0, seen, parts: [], shapes: [], output: null };
}

function feedToken(ctx, str) {
  if (ctx.output) {
    ctx.output.push(str);
    return;
  }
  const n = str.length;
  ctx.len += n;
  let h1 = ctx.h1;
  let h2 = ctx.h2;
  let h3 = ctx.h3;
  for (let i = 0; i < n; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ ((c << 7) | (c >>> 25)), 0x85ebca6b);
    h3 = Math.imul((h3 + c + 1) | 0, 0xc2b2ae35);
  }
  ctx.h1 = h1;
  ctx.h2 = h2;
  ctx.h3 = h3;
}

function feedDomainKey(ctx, key) {
  if (isPlainAsciiJsonString(key)) {
    feedToken(ctx, '"');
    feedToken(ctx, key);
    feedToken(ctx, '"=');
  } else {
    feedToken(ctx, JSON.stringify(key));
    feedToken(ctx, '=');
  }
}

function writeCanonical(value, ctx) {
  if (value === null) {
    feedToken(ctx, 'null');
    return;
  }
  const t = typeof value;
  if (t === 'number') {
    feedToken(ctx, 'n:');
    feedToken(ctx, Object.is(value, -0) ? '-0' : String(value));
    return;
  }
  if (t === 'string') {
    if (isPlainAsciiJsonString(value)) {
      feedToken(ctx, 's:"');
      feedToken(ctx, value);
      feedToken(ctx, '"');
    } else {
      feedToken(ctx, 's:');
      feedToken(ctx, JSON.stringify(value));
    }
    return;
  }
  if (t === 'boolean') {
    feedToken(ctx, value ? 'b:true' : 'b:false');
    return;
  }
  if (t === 'bigint') {
    feedToken(ctx, 'g:');
    feedToken(ctx, String(value));
    return;
  }
  if (t !== 'object') {
    feedToken(ctx, SIG_OPAQUE);
    return;
  }
  const seen = ctx.seen;
  if (seen.has(value)) {
    feedToken(ctx, SIG_CYCLE);
    return;
  }
  const kind = domainContainerKind(value);
  if (kind === 'record' || kind === 'buffer') return writeRecordFields(value, ctx);
  if (kind === 'array') {
    seen.add(value);
    feedToken(ctx, 'a:[');
    for (let i = 0; i < value.length; i++) {
      if (i) feedToken(ctx, ',');
      writeCanonical(value[i], ctx);
    }
    feedToken(ctx, ']');
    seen.delete(value);
    return;
  }
  if (kind === 'map') {
    seen.add(value);
    const entries = [];
    const keyParts = ctx.parts;
    for (const [k, v] of value) {
      keyParts.length = 0;
      writeDomainSignature(k, keyParts, seen);
      entries.push([keyParts.join(''), v]);
    }
    entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    feedToken(ctx, 'm:{');
    for (let i = 0; i < entries.length; i++) {
      if (i) feedToken(ctx, ',');
      feedToken(ctx, entries[i][0]);
      feedToken(ctx, '=>');
      writeCanonical(entries[i][1], ctx);
    }
    feedToken(ctx, '}');
    seen.delete(value);
    return;
  }
  if (kind === 'set') {
    seen.add(value);
    const sigs = [];
    const itemParts = ctx.parts;
    for (const item of value) {
      itemParts.length = 0;
      writeDomainSignature(item, itemParts, seen);
      sigs.push(itemParts.join(''));
    }
    sigs.sort();
    feedToken(ctx, 'e:{');
    for (let i = 0; i < sigs.length; i++) {
      if (i) feedToken(ctx, ',');
      feedToken(ctx, sigs[i]);
    }
    feedToken(ctx, '}');
    seen.delete(value);
    return;
  }
  if (kind === 'date') {
    feedToken(ctx, 'd:');
    feedToken(ctx, String(value.getTime()));
    return;
  }
  if (kind === 'regexp') {
    feedToken(ctx, 'r:');
    feedToken(ctx, value.source);
    feedToken(ctx, '/');
    feedToken(ctx, value.flags);
    return;
  }
  if (kind === 'view') {
    if (value instanceof DataView) {
      feedToken(ctx, 'y:DataView:[');
      feedToken(ctx, String(value.byteLength));
      feedToken(ctx, ']');
      return;
    }
    feedToken(ctx, 'y:');
    feedToken(ctx, value.constructor.name);
    feedToken(ctx, ':[');
    for (let i = 0; i < value.length; i++) {
      if (i) feedToken(ctx, ',');
      writeCanonical(value[i], ctx);
    }
    feedToken(ctx, ']');
    return;
  }
}

function writeRecordFields(value, ctx) {
  ctx.seen.add(value);
  const fields = Object.keys(value);
  const n = fields.length;
  let keys = fields, tokens = null;
  // Different shapes of the same width recur across replies. Use a bounded
  // table keyed by width and leading field, then verify every key in order.
  // A collision misses the cache, never changes the emitted token stream.
  if (n > 0 && n <= 48) {
    const first = fields[0];
    const slot = (n * 131 + first.length * 37 + first.charCodeAt(0)) & 511;
    const shape = ctx.shapes[slot];
    let i = 0;
    if (shape && shape.fields.length === n) while (i < n && fields[i] === shape.fields[i]) i++;
    if (i === n) {
      if (!shape.tokens) {
        shape.keys = fields.sort();
        shape.tokens = fields.map((k, j) => (j ? ',' : 'o:{') + JSON.stringify(k) + '=');
      }
      keys = shape.keys;
      tokens = shape.tokens;
    } else {
      // Do not compile escaped tokens for one-off dynamic dictionaries.
      ctx.shapes[slot] = { fields: fields.slice(), keys: null, tokens: null };
    }
  }
  if (!tokens) {
    if (n > 1) keys.sort();
    feedToken(ctx, 'o:{');
  }
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    if (tokens) feedToken(ctx, tokens[i]);
    else {
      if (i) feedToken(ctx, ',');
      feedDomainKey(ctx, k);
    }
    let field;
    try { field = value[k]; } catch (_) { field = undefined; }
    writeCanonical(field, ctx);
  }
  feedToken(ctx, '}');
  ctx.seen.delete(value);
}

function hashDomainValue(value, scratch) {
  scratch.h1 = 0x811c9dc5 | 0;
  scratch.h2 = 0x9e3779b1 | 0;
  scratch.h3 = 0x27d4eb2d | 0;
  scratch.len = 0;
  scratch.seen.clear();
  writeCanonical(value, scratch);
  return scratch;
}

// Canonical signature of a value. `scratch` is a caller-retained object the
// helper fills with {parts, seen} so repeat calls allocate nothing but the
// joined result string.
export function canonicalSignature(value, scratch) {
  const ctx = scratch || {};
  const parts = ctx.parts || (ctx.parts = []);
  const seen = ctx.seen || (ctx.seen = new Set());
  parts.length = 0;
  seen.clear();
  writeDomainSignature(value, parts, seen);
  return parts.join('');
}

// --- domain path differ -----------------------------------------------------
//
// Worker-side per-pass differ. Maintains a path table: expanded (container)
// nodes enumerate their live children each pass; leaf nodes sign on their
// cadence (hot every pass, cold every DOMAIN_COLD_TICKS ticks) and ship a
// canonical clone when the signature changes. The probe is the digest set of every
// leaf path — the runner replays the same walk over its facades and compares.
//
// Node records: { leaf, kids:Map<string,node>|null, digest, bytes, lastSign, segs }.
// paths is keyed by the joined path string; segs is the segment array where
// segs[0] is the mirrored root key (which itself may contain dots, e.g.
// 'world.currentSectorId').

function domainWireChildSegs(segs, aliased, child, name) {
  return aliased || child.segs[0] !== segs[0]
    ? segs.concat(name) : child.segs;
}

function domainPathMetadata(path, segs) {
  const root = segs[0];
  return {
    ownerSnapshot: root === 'survivalDraftPublic' || root === 'survivalResultsPublic' || root === 'stormChaseView' || root === 'kineticCatalystsPublic',
    isCombatTrace: isCombatTracePath(segs),
    isCombatAttachments: isCombatAttachmentsPath(segs),
    isNpcJobsById: isNpcJobsByIdPath(segs),
    isRunSpawnedThreat: root === 'run' && segs[1] === 'spawnedThreat',
    cadence: domainCadenceFor(root === 'run' && segs.length === 2 ? path : root),
    configRevision: -1,
    expand: false, leafRule: null, observeEdge: false, trackSource: false, alwaysSign: false,
    minimum: 0, firstInterval: 1, interval: 1, phase: 0, scheduledBytes: -1,
  };
}

// Only these paths have a lifecycle edge that can bypass a scheduled sign.
// Keep the observation before the cadence gate, even on forced publications.
function observeDomainEdge(node, metadata, value, npcRevision, run, state) {
  if (metadata.isCombatTrace) {
    const watermark = node.combatTraceWatermark;
    if (!watermark) return false;
    if (watermark.trace !== value || watermark.events !== value?.events) {
      node.combatTraceWatermark = null; // release replaced graphs before a cold sign
      return false;
    }
    return watermark.playerId !== (state?.playerId ?? null);
  }
  if (metadata.isNpcJobsById && Number.isSafeInteger(npcRevision)) {
    const changed = node.npcJobsRevision !== npcRevision;
    node.npcJobsRevision = npcRevision;
    return changed;
  }
  if (metadata.isRunSpawnedThreat) {
    // The first positive census of each active wave travels with its phase.
    if (run?.phase !== 'active' || !Number.isSafeInteger(run.wave)) node.runAdmissionWave = null;
    else if (Number.isFinite(value) && value > 0 && node.runAdmissionWave !== run.wave) {
      node.runAdmissionWave = run.wave;
      return true;
    }
  }
  return false;
}

// One schedule per spelling of a wire path. A diagnostic profile can alias a
// root and a child, so share the signature, never their cadence decisions.
function configureDomainPath(metadata, path, segs) {
  metadata.expand = segs.length - 1 < expandDepthFor(segs);
  const rule = builtinDomainLeafViewFor(segs) || (metadata.isCombatTrace && activeDomainConfig.combatTraceProjection
    ? COMBAT_TRACE_PRESENTATION_RULE : configuredDomainLeafViewFor(segs));
  metadata.leafRule = rule;
  metadata.observeEdge = metadata.isCombatTrace || metadata.isNpcJobsById || metadata.isRunSpawnedThreat;
  metadata.trackSource = rule?.project === 'marketLive' || path === 'counterweightCircuitGhost';
  metadata.alwaysSign = metadata.isCombatAttachments || path === 'sites.anvilOrchard' || !!rule?.hotPresentation;
  metadata.minimum = Number.isFinite(rule?.minCadenceTicks) ? Math.max(1, Math.floor(rule.minCadenceTicks)) : 0;
  metadata.firstInterval = rule?.deferFirstSign ? Math.max(1, rule.firstSignTicks || metadata.cadence) : 1;
  metadata.scheduledBytes = -1;
  metadata.configRevision = domainConfigRevision;
}

function scheduleDomainPath(metadata, node) {
  const tier = metadata.cadence === 1 || metadata.leafRule?.project === 'capitalBossPresentation' ? 1
    : node.bytes > DOMAIN_COLD_BYTES ? DOMAIN_COLD_TICKS : node.bytes > DOMAIN_WARM_BYTES ? DOMAIN_WARM_TICKS : 1;
  const interval = Math.max(tier, metadata.cadence, metadata.minimum);
  metadata.interval = interval;
  metadata.phase = !activeDomainConfig.staggerCold && tier === DOMAIN_COLD_TICKS && interval === DOMAIN_COLD_TICKS
    ? DOMAIN_COLD_OFFSET : node.slot % interval;
  metadata.scheduledBytes = node.bytes;
}

// The latest slot of a schedule at or before a tick. A slot is due when it falls after the
// previous pass; passes that step the clock by one see exactly `tick % interval === phase`.
function latestSlot(tick, phase, interval) {
  const past = (tick - phase) % interval;
  return tick - (past < 0 ? past + interval : past);
}

// After a row or leaf survives a signing unchanged, compare its actual fields first:
// that costs a fraction of writing and hashing its canonical text. Keep the snapshot
// private: neither live writes nor an in-place mirror merge can modify it. Changing
// values never build snapshots. Unusual shapes (including cycles) fall back to the
// canonical signer, as do key order changes.
function rememberValue(value, depth = 0) {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 10) throw new RangeError('Non-tree value');
  if (Array.isArray(value)) return Array.from(value, v => rememberValue(v, depth + 1));
  if (!isCanonicalObject(value)) throw new TypeError('Non-record value');
  const keys = Object.keys(value);
  return { keys, fields: keys.map(k => rememberValue(value[k], depth + 1)) };
}

function sameAsRemembered(value, saved) {
  if (Object.is(value, saved)) return true;
  if (!value || !saved || typeof value !== 'object' || typeof saved !== 'object') return false;
  if (Array.isArray(value)) {
    if (!Array.isArray(saved) || value.length !== saved.length) return false;
    for (let i = 0; i < value.length; i++) if (!sameAsRemembered(value[i], saved[i])) return false;
    return true;
  }
  if (!saved.fields || !isCanonicalObject(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== saved.keys.length) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== saved.keys[i] || !sameAsRemembered(value[key], saved.fields[i])) return false;
  }
  return true;
}

export function createDomainDiffer(options = {}) {
  // Stage-6 instrumentation gate (item F3): the probe slot table + digest sets
  // exist only for --probe domains runs. Production ticks pass probe:false and
  // pay zero slot bookkeeping / zero probe alloc; diff updates are identical
  // either way (probe content never fed the shipped updates).
  const probeEnabled = options.probe === true;
  const paths = new Map();
  // Roots are created lazily in DOMAIN_MIRROR_KEYS order. That interleaving is
  // part of the wire cadence contract because each node's creation slot seeds
  // its staggered signing phase.
  const rootNodes = new Array(DOMAIN_MIRROR_KEYS.length);
  const rootAliasSegs = new Array(DOMAIN_MIRROR_KEYS.length);
  const sigScratch = {};
  const hashScratch = createDomainHashScratch();
  const cloneScratch = new Map();
  let nextSlot = 0;
  let lastPassTick = null;
  let slotsAfter = 0; // slots at or before this tick were served by an earlier pass
  // Probe slot table: leaf paths interned to stable integer slots so the
  // per-tick probe ships [slot, digest] pairs instead of path strings.
  // probeSlots[slot] = path (null while the slot is free). pendingAdds /
  // pendingRemovals ride the next probe reply; probeGen bumps on table churn.
  const probeSlots = [];
  const freeSlots = [];
  const pendingAdds = [];
  const pendingRemovals = [];
  let probeGen = 0;

  function assignProbeSlot(node, path) {
    const slot = freeSlots.length ? freeSlots.pop() : probeSlots.length;
    probeSlots[slot] = path;
    node.probeSlot = slot;
    pendingAdds.push([slot, node.segs]);
    probeGen++;
  }

  function releaseProbeSlot(node) {
    if (!probeEnabled || node.probeSlot == null) return;
    probeSlots[node.probeSlot] = null;
    freeSlots.push(node.probeSlot);
    pendingRemovals.push(node.probeSlot);
    node.probeSlot = null;
    probeGen++;
  }

  function dropNode(node) {
    if (!node) return;
    if (node.kids) {
      for (const child of node.kids.values()) dropNode(child);
      node.kids = null;
    }
    node.alive = false;
    releaseProbeSlot(node);
    if (paths.get(node.path) === node) paths.delete(node.path);
  }

  function createNode(path, segs) {
    const node = {
      path,
      segs,
      alive: true,
      leaf: true,
      kids: null,
      digest: null,
      urgentSign: false,
      _enumMark: 0,
      _enumSeen: 0,
      ownerSnapshotSource: undefined,
      combatTraceWatermark: null,
      signedScalar: NO_SIGNED_SCALAR,
      saved: undefined, // false: signed unchanged once; else a field snapshot of the unchanged leaf; null: cannot have one
      bytes: 0,
      h1: 0,
      h2: 0,
      h3: 0,
      lastSign: -1,
      slot: nextSlot++,
      probeSlot: null,
      probeChanged: false,
      // These values depend only on the path. Keep them on the node so the
      // hot walk does not repeatedly classify the same path.
      ...domainPathMetadata(path, segs),
    };
    paths.set(path, node);
    return node;
  }

  // A path can be discovered through an expanded parent before its dotted
  // mirror key reaches the root loop. Resolve that alias only while creating
  // a node; hot visits use the parent/root's retained node reference directly.
  function getOrCreateNode(path, segs) {
    return paths.get(path) || createNode(path, segs);
  }

  // Dotted mirror roots can revisit a node with a different segment boundary
  // after an expanded parent created it. Cache that rare alias view once so
  // metadata keeps the old walk(segs) semantics without classifying on every
  // hot visit; canonical visits use the node's creation-time metadata directly.
  function staticMetadataFor(node, segs) {
    if (segs === node.segs) return node;
    const aliasKey = `${segs[0]}\u0000${segs.length}\u0000${segs[1] ?? ''}`;
    let metadata = node.aliasMetadata && node.aliasMetadata.get(aliasKey);
    if (metadata) return metadata;
    metadata = domainPathMetadata(node.path, segs);
    if (!node.aliasMetadata) node.aliasMetadata = new Map();
    node.aliasMetadata.set(aliasKey, metadata);
    return metadata;
  }

  // Combat rows are independent. Sign on the table's original cadence and keep
  // the same full-table probe, but clone and transmit only changed combatants.
  // The first publication and explicit replays always replace the entire table.
  function signCombatRows(node, rows) {
    const fresh = !node.combatRows || node.lastSign < 0;
    const prior = fresh ? new Map() : node.combatRows;
    let bytes = 4, patch = null; // o:{}
    const ids = Object.keys(rows);
    for (const id of ids) {
      const row = rows[id];
      const old = prior.get(id);
      if (old?.saved) {
        try {
          if (sameAsRemembered(row, old.saved)) {
            bytes += (bytes === 4 ? 0 : 1) + old.keySize + old.len;
            continue;
          }
        } catch { old.saved = null; } // a throwing getter still uses canonical semantics
      }
      const { h1, h2, h3, len } = hashDomainValue(row, hashScratch);
      const keySize = old?.keySize ?? JSON.stringify(id).length + 1;
      bytes += (bytes === 4 ? 0 : 1) + keySize + len;
      if (old && old.h1 === h1 && old.h2 === h2 && old.h3 === h3 && old.len === len) {
        if (old.saved !== null && row && typeof row === 'object') {
          try { old.saved = rememberValue(row); } catch { old.saved = null; }
        }
        continue;
      }
      prior.set(id, { h1, h2, h3, len, keySize, saved: undefined });
      if (fresh) continue;
      patch ??= { segs: node.segs, v: {}, removed: [], bytes: 4 };
      patch.v[id] = cloneDomainValue(row, cloneScratch);
      patch.bytes += keySize + len + (patch.bytes === 4 ? 0 : 1);
    }
    if (prior.size > ids.length) for (const [id, old] of prior) {
      if (Object.hasOwn(rows, id)) continue;
      prior.delete(id);
      patch ??= { segs: node.segs, v: {}, removed: [], bytes: 4 };
      patch.removed.push(id);
      patch.bytes += old.keySize;
    }
    node.combatRows = prior;
    return { bytes, fresh, patch };
  }

  function walk(node, v, tick, updates, stats, npcJobsRevision, runContext, state,
    walkSegs = node.segs) {
    const path = node.path;
    const segs = walkSegs;
    const aliased = segs !== node.segs;
    const metadata = staticMetadataFor(node, segs);
    // Profiles are installed at boot, or replaced explicitly for diagnostics.
    // Resolve each wire path once per profile, including its aliased spelling.
    if (metadata.configRevision !== domainConfigRevision) configureDomainPath(metadata, path, segs);
    // These owners publish detached immutable snapshots only at settlement. A fresh result
    // or stock/hold receipt must arrive before its event opens a screen, even for a cold leaf.
    const freshOwnerSnapshot = metadata.ownerSnapshot && node.ownerSnapshotSource !== v;
    if (metadata.ownerSnapshot) node.ownerSnapshotSource = v;
    if (metadata.expand && isCanonicalObject(v)) {
      if (node.leaf) {
        releaseProbeSlot(node); // leaf -> container
        if (metadata.isCombatAttachments) {
          // Expanded paths still carry empty dictionaries and scalar-to-object resets. The
          // following child deltas fill this container without retaining an old null value.
          updates.push({ segs, v: {}, bytes: 2 });
          stats.shipBytes += 2;
          stats.ships++;
        }
        if (metadata.isCombatAttachments || (segs[0] === 'run' && segs.length === 1)) {
          // An empty dictionary or reset run supersedes a previous null.
          // Invalidate it so the next null also reaches the page.
          node.lastSign = -1;
          node.digest = null;
          node.h1 = 0;
          node.h2 = 0;
          node.h3 = 0;
        }
      }
      if (node.combatRows) node.combatRows = null;
      node.leaf = false;
      // Cable admission, cuts and history pruning must accompany this tick's bodies. Unlike
      // cold domain inventories, this bounded table cannot wait ten replies to enumerate.
      // A collapsed node has no child table and must enumerate when it expands again.
      const enumDue = metadata.isCombatAttachments || freshOwnerSnapshot || node.kids === null
        || latestSlot(tick, node.slot, DOMAIN_ENUM_TICKS) > slotsAfter;
      if (enumDue) {
        const kidsMap = node.kids || (node.kids = new Map());
        const mark = (node._enumMark = ((node._enumMark || 0) + 1) | 0 || 1);
        let seenCount = 0;
        for (const c in v) {
          if (!Object.hasOwn(v, c)) continue;
          let child = kidsMap.get(c);
          let childSegs;
          if (child) {
            childSegs = domainWireChildSegs(segs, aliased, child, c);
          } else {
            childSegs = segs.concat(c);
            child = getOrCreateNode(`${path}.${c}`, childSegs);
            kidsMap.set(c, child);
          }
          child._enumSeen = mark;
          seenCount++;
          walk(child, v[c], tick, updates, stats, npcJobsRevision, runContext, state, childSegs);
        }
        if (kidsMap.size > seenCount) {
          for (const [c, child] of kidsMap) {
            if (child._enumSeen !== mark) {
              updates.push({ segs: domainWireChildSegs(segs, aliased, child, c), del: true });
              dropNode(child);
              kidsMap.delete(c);
            }
          }
        }
      } else {
        // Between enumerations walk the known set only: absent children delete
        // eagerly (a present-undefined child will be re-discovered next enum);
        // new children wait for the enumeration pass.
        for (const [c, child] of node.kids) {
          const cv = v[c];
          if (cv === undefined) {
            updates.push({ segs: domainWireChildSegs(segs, aliased, child, c), del: true });
            dropNode(child);
            node.kids.delete(c);
          } else {
            walk(child, cv, tick, updates, stats, npcJobsRevision, runContext, state,
              domainWireChildSegs(segs, aliased, child, c));
          }
        }
      }
      return;
    }
    if (node.kids) {
      // Was expanded, value no longer a canonical object — collapse: every
      // former child path deletes, then this node diffs as a leaf.
      for (const [c, child] of node.kids) {
        updates.push({ segs: domainWireChildSegs(segs, aliased, child, c), del: true });
        dropNode(child);
      }
      node.kids = null;
      if (segs[0] === 'run' && segs.length === 1) {
        // A previously shipped null still has to replace a newer expanded run.
        node.lastSign = -1;
        node.digest = null;
        node.h1 = 0;
        node.h2 = 0;
        node.h3 = 0;
      }
    }
    node.leaf = true;
    const isCombatTrace = metadata.isCombatTrace;
    const leafRule = metadata.leafRule;
    const sourceChanged = metadata.trackSource && node.lastSign >= 0 && node.signedSource !== v;
    const edge = metadata.observeEdge && observeDomainEdge(node, metadata, v, npcJobsRevision, runContext, state);
    // A scheduled sign is stamped with its slot, not with the pass that served it, so a pass
    // that runs a few ticks late cannot push the next slot inside the configured minimum.
    let signedAt = tick;
    if (node.lastSign >= 0 && !metadata.alwaysSign && !node.urgentSign && !freshOwnerSnapshot && !edge && !sourceChanged) {
      if (metadata.scheduledBytes !== node.bytes) scheduleDomainPath(metadata, node);
      if (metadata.interval > 1) {
        signedAt = latestSlot(tick, metadata.phase, metadata.interval);
        if (signedAt <= slotsAfter) return;
        // The minimum is elapsed time as well as a phase. A market minted off
        // phase cannot be resampled before its configured minimum has elapsed.
        if (metadata.minimum > 1 && signedAt - node.lastSign < metadata.minimum) return;
      }
    } else if (!freshOwnerSnapshot && metadata.firstInterval > 1
        && latestSlot(tick, node.slot, metadata.firstInterval) <= slotsAfter) return;
    const currentCombatTraceWatermark = isCombatTrace && leafRule?.project !== 'combatPause'
      ? combatTraceWatermark(v, node.combatTraceWatermark, state?.playerId ?? null) : null;
    if (currentCombatTraceWatermark && node.lastSign >= 0 && currentCombatTraceWatermark === node.combatTraceWatermark) {
      node.lastSign = signedAt;
      return;
    }
    const pv = leafRule ? projectDomainLeaf(leafRule, v, state) : v;
    // Mutable containers still need the complete canonical walk. Identical scalar values
    // already have the exact wire text, including NaN and signed zero; mutable objects
    // use a streaming 96-bit hash + exact UTF-16 byte length to skip giant string joins
    // whenever nothing changed.
    const type = typeof pv;
    const scalar = pv === null || (type !== 'object' && type !== 'function') ? pv : NO_SIGNED_SCALAR;
    if (scalar !== NO_SIGNED_SCALAR && node.lastSign >= 0 && Object.is(scalar, node.signedScalar)
        && !isCombatTrace && !sourceChanged && (!probeEnabled || node.probeSlot != null)) {
      stats.signedBytes += node.bytes;
      node.lastSign = signedAt;
      node.urgentSign = false;
      return;
    }
    if (node.saved) {
      let same = false;
      if (node.lastSign >= 0 && scalar === NO_SIGNED_SCALAR && !sourceChanged && !currentCombatTraceWatermark
          && (!probeEnabled || node.probeSlot != null)) {
        try { same = sameAsRemembered(pv, node.saved); } catch { /* a throwing getter still uses canonical semantics */ }
      }
      if (same) {
        stats.signedBytes += node.bytes;
        node.lastSign = signedAt;
        node.urgentSign = false;
        return;
      }
      node.saved = undefined;
    }
    const roster = path === 'combat.entities' && isCanonicalObject(pv)
      ? signCombatRows(node, pv) : null;
    if (!roster) {
      if (node.combatRows) {
        node.combatRows = null;
        node.lastSign = -1;
      }
      hashDomainValue(pv, hashScratch);
    }
    const sigLen = roster ? roster.bytes : hashScratch.len;
    const changed = roster ? roster.fresh || !!roster.patch : node.lastSign < 0 || sigLen !== node.bytes
      || hashScratch.h1 !== node.h1 || hashScratch.h2 !== node.h2 || hashScratch.h3 !== node.h3;
    if (node.saved !== null) {
      // Snapshot on the second quiet signing: a leaf that changes every other pass never builds one.
      if (changed || roster || scalar !== NO_SIGNED_SCALAR) node.saved = undefined;
      else if (node.saved === undefined) node.saved = false;
      else try { node.saved = rememberValue(pv); } catch { node.saved = null; }
    }
    stats.signedBytes += sigLen;
    node.urgentSign = false;
    node.lastSign = signedAt;
    node.bytes = sigLen;
    node.h1 = hashScratch.h1;
    node.h2 = hashScratch.h2;
    node.h3 = hashScratch.h3;
    node.signedScalar = scalar;
    if (metadata.trackSource) node.signedSource = v;
    if (isCombatTrace) node.combatTraceWatermark = currentCombatTraceWatermark;
    if (probeEnabled) {
      const fresh = node.probeSlot == null;
      if (fresh) assignProbeSlot(node, path);
      if (changed || (fresh && node.digest == null)) node.digest = domainSigDigest(canonicalSignature(pv, sigScratch));
      if (changed || fresh) node.probeChanged = true;
    }
    if (changed) {
      // One clone graph per diff pass (the map is cleared at publication):
      // a live subtree shipped under two paths in this pass — the missions
      // leaf and missions.active, say — is cloned once and shared between
      // this pass's updates. The seen map never survives the pass, so
      // mutated-in-place content is re-cloned next pass and clones never
      // alias across publications; each clone stays detached from live state.
      const update = roster?.patch ?? { segs, v: cloneDomainValue(pv, cloneScratch), bytes: sigLen };
      updates.push(update);
      stats.shipBytes += update.bytes;
      stats.ships++;
      if (update.bytes > DOMAIN_SHIP_CAP_BYTES && stats.oversize.length < 32) {
        stats.oversize.push({ path, bytes: update.bytes, tick });
      }
    }
  }

  return {
    paths,
    // An owner event may require one mutable leaf before its normal cold slot. Keep the
    // previous signature: an unchanged value still ships nothing, and the next diff resumes
    // the usual cadence. A lazy leaf needs no flag before its first (already eager) sign.
    invalidateLeaf(path) {
      const node = paths.get(path);
      if (!node || !node.leaf) return false;
      node.urgentSign = true;
      return true;
    },
    // A bounded result receipt may expose several values from one native owner
    // before their staggered leaf slots are due. Urgent-sign only the existing
    // leaves under that owner; signatures remain authoritative, so equal values
    // do not ship, and the next successful sign restores the ordinary cadence.
    // Republish when the receiver discarded its previous input context, even
    // if the newest value equals the last value sent to that context.
    // Unseen children need no special treatment: their first sign is already eager.
    invalidateSubtree(path, { republish = false } = {}) {
      const node = paths.get(path);
      if (!node) return 0;
      let invalidated = 0;
      const markLeaves = (current) => {
        if (!current || !current.alive) return;
        if (!current.kids) {
          if (current.leaf) {
            current.urgentSign = true;
            if (republish) current.lastSign = -1;
            invalidated++;
          }
          return;
        }
        for (const child of current.kids.values()) markLeaves(child);
      };
      markLeaves(node);
      return invalidated;
    },
    // `tick` is the caller's cadence clock: it advances by the simulation steps since the last
    // pass, and by one when there were none.
    diff(state, tick) {
      const start = nowNs();
      slotsAfter = lastPassTick !== null && lastPassTick < tick ? lastPassTick : tick - 1;
      lastPassTick = tick;
      const updates = [];
      const stats = { shipBytes: 0, ships: 0, signedBytes: 0, oversize: [] };
      // Recover after a thrown projection as well as a normal previous reply.
      if (cloneScratch.size) cloneScratch.clear();
      const npcJobsRevision = state?.npcJobs?.revision;
      const runContext = state?.run;
      for (let rootIndex = 0; rootIndex < DOMAIN_MIRROR_KEYS.length; rootIndex++) {
        const key = DOMAIN_MIRROR_KEYS[rootIndex];
        let rootNode = rootNodes[rootIndex];
        if (!rootNode || !rootNode.alive) {
          rootNode = getOrCreateNode(key, [key]);
          rootNodes[rootIndex] = rootNode;
        }
        if (key === options.omitRoot || (options.combatDrawTransport
            && (key === 'masslineAcquisition' || key === 'emergent' || key === 'hullBurst'))) continue;
        let walkSegs = rootNode.segs;
        if (walkSegs.length !== 1 || walkSegs[0] !== key) {
          walkSegs = rootAliasSegs[rootIndex];
          if (!walkSegs) walkSegs = rootAliasSegs[rootIndex] = [key];
        }
        walk(rootNode, resolveDomainSegments(state, DOMAIN_ROOT_SEGMENTS[rootIndex]), tick, updates, stats, npcJobsRevision,
          runContext, state, walkSegs);
      }
      const sweep = latestSlot(tick, 0, DOMAIN_PROBE_SWEEP_TICKS) > slotsAfter;
      let probe = null;
      if (probeEnabled) {
        const s = [];
        const h = [];
        for (const n of paths.values()) {
          if (!n.leaf || n.probeSlot == null) continue;
          if (sweep || n.probeChanged) {
            s.push(n.probeSlot);
            h.push(n.digest);
            n.probeChanged = false;
          }
        }
        probe = {
          gen: probeGen,
          sweep,
          a: pendingAdds.splice(0),
          r: pendingRemovals.splice(0),
          s,
          h,
        };
      }
      stats.diffMs = Number(nowNs() - start) / 1e6;
      cloneScratch.clear();
      return { updates, probe, ...stats };
    },
  };
}

// Runner-side probe replay: walks the facade map with the same expansion rules
// the differ applies to live state and digests every leaf path. Set-equality of
// paths plus digest equality is gate F2.
export function facadeDomainProbe(domains, scratch) {
  const probe = {};
  for (const key of DOMAIN_MIRROR_KEYS) {
    if (!domains.has(key)) continue;
    walkFacade(domains.get(key), key, [key], probe, scratch);
  }
  return probe;
}

function walkFacade(v, path, segs, probe, scratch) {
  if (isCanonicalObject(v) && segs.length - 1 < expandDepthFor(segs)) {
    for (const k of Object.keys(v)) {
      walkFacade(v[k], `${path}.${k}`, segs.concat(k), probe, scratch);
    }
    return;
  }
  probe[path] = domainSigDigest(canonicalSignature(v, scratch));
}

// Resolve a dotted leaf path to the facade value's probe digest (undefined
// when the facade does not hold the path).
function facadeDigestAt(domains, segs, scratch) {
  let node = domains.get(segs[0]);
  for (let i = 1; i < segs.length; i++) {
    if (node == null || typeof node !== 'object') return undefined;
    node = node[segs[i]];
  }
  return domainSigDigest(canonicalSignature(node, scratch));
}

// Runner-side probe consumer: mirrors the worker's slot table from add/remove
// entries and verifies shipped digests against the facades. Between sweeps it
// re-signs only the paths the worker probed (the ones that changed); a sweep
// re-verifies every facade leaf and checks for extra facade paths.
export function createDomainProbeChecker(domains) {
  const slotSegs = [];
  const slotPath = [];
  const scratch = {};
  let gen = 0;
  return {
    consume(probe) {
      const res = { checks: 0, sweep: !!probe.sweep, events: [] };
      if (!probe) return res;
      if (Number.isSafeInteger(probe.gen) && probe.gen > gen) gen = probe.gen;
      for (const slot of probe.r || []) { slotSegs[slot] = null; slotPath[slot] = null; }
      for (const [slot, segs] of probe.a || []) {
        slotSegs[slot] = segs;
        slotPath[slot] = segs.join('.');
      }
      if (probe.sweep) {
        const facadeProbe = facadeDomainProbe(domains, scratch);
        const livePaths = new Set();
        for (const p of slotPath) if (p != null) livePaths.add(p);
        for (const path of Object.keys(facadeProbe)) {
          if (!livePaths.has(path)) {
            res.checks++;
            res.events.push({ kind: 'extra-facade-path', path });
          }
        }
        for (let i = 0; i < probe.s.length; i++) {
          const path = slotPath[probe.s[i]];
          res.checks++;
          if (path == null) {
            res.events.push({ kind: 'unbound-slot', slot: probe.s[i], liveDigest: probe.h[i] });
            continue;
          }
          const model = facadeProbe[path];
          if (model === undefined) {
            res.events.push({ kind: 'missing-facade-path', path, liveDigest: probe.h[i] });
          } else if (model !== probe.h[i]) {
            res.events.push({ kind: 'digest', path, modelDigest: model, liveDigest: probe.h[i] });
          }
        }
        return res;
      }
      for (let i = 0; i < probe.s.length; i++) {
        const segs = slotSegs[probe.s[i]];
        res.checks++;
        if (segs == null) {
          res.events.push({ kind: 'unbound-slot', slot: probe.s[i], liveDigest: probe.h[i] });
          continue;
        }
        const model = facadeDigestAt(domains, segs, scratch);
        if (model === undefined) {
          res.events.push({ kind: 'missing-facade-path', path: segs.join('.'), liveDigest: probe.h[i] });
        } else if (model !== probe.h[i]) {
          res.events.push({ kind: 'digest', path: segs.join('.'), modelDigest: model, liveDigest: probe.h[i] });
        }
      }
      return res;
    },
  };
}
