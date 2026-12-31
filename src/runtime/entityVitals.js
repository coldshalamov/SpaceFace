// The worker sends cold facts alongside render-table poses. Full and scheduled replies share the same field readers.
import { entityNeedsExactAudio } from '../audio/audioActiveSet.js';
import { readExternalPhysicsFeedback } from '../core/physicsAuthority.js';
import { machineKindById } from '../data/precursorMachines.js';
import { swarmSpecialistKind } from '../data/swarmSpecialists.js';
import { swarmSpecialistPresentationFrame } from '../data/swarmSpecialistPresentation.js';
import { isOrchardPod } from '../data/anvilOrchardIdentity.js';
import { keyBits } from '../core/entityQuery.js';
import { bagFacts, closeBag, openBag } from '../core/bagFacts.js';
import { characterControls } from '../sim/runtime/characterPoseMirror.js';
import { readOrchardNativePose } from '../core/orchardPoseReader.js';
import { ANVIL_ORCHARD } from '../data/anvilOrchard.js';
import { isIntactMawWorksiteBody } from '../missions/mawWorksite.js';
import { isPhysicalMachinery, machineryEffectivePublic } from '../core/machineryPresentation.js';
import { projectileSkipsVisualFactoryMesh } from '../data/vfxProfiles.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { liveDataRows, writeLiveData, writeMounts, writePlayerFit, writePlayerFlight } from '../sim/runtime/liveEntityData.js';
import { LANTERN_WARD_VITAL_KEYS, lanternWardPresentationLife, lanternWardVitalValue } from '../sim/runtime/npcJobsMirror.js';
import { NINTH_MOUTH_LIGHT_VITAL_KEYS, ninthMouthLightLife, ninthMouthLightVitalValue } from '../sim/runtime/ceresNinthMouthMirror.js';

// Missing wire values must stay absent even for partially initialized bodies.
function finite(value) {
  return Number.isFinite(value) ? value : undefined;
}

const VITAL_FIELDS = [
  'hull', 'hullMax', 'shield', 'shieldMax', 'cap', 'capMax', 'fuel', 'fuelMax', 'heat', 'heatMax',
  'rot', 'bank', 'pitch', 'angVel', 'radius', 'mass', 'team', 'collides', 'alive', 'ttl',
  'isPlayer', 'physicsSleeping',
];

const SURVEYOR_SCAN_DEPLOY_AT = (machineKindById('surveyor_prism')?.scanPeriodS || 14) * 0.55;

// These are presentation selectors, not simulation state. Send only changes;
// the surveyor's continuously advancing clock crosses the wire as one edge.
function faunaVisualLife(e) {
  return e.type === 'fauna' && e.data?.ecology && Number.isSafeInteger(e.occupantGeneration)
    && e.occupantGeneration > 0 ? e.occupantGeneration : null;
}

function machineVisualLife(e) {
  return e.type === 'machine' && e.data?.machine && Number.isSafeInteger(e.occupantGeneration)
    && e.occupantGeneration > 0 ? e.occupantGeneration : null;
}

function machineVisualScanning(machine) {
  return machine.kind === 'surveyor_prism' && typeof machine.sweepT === 'number'
    && machine.sweepT > SURVEYOR_SCAN_DEPLOY_AT;
}

// Native effects are replaced on deployment; their wire identity must survive clones.
const countermeasureEffectIds = new WeakMap();

let nextCountermeasureEffectId = 0;

function countermeasureEffectId(effect) {
  if (!countermeasureEffectIds.has(effect)) countermeasureEffectIds.set(effect, ++nextCountermeasureEffectId);
  return countermeasureEffectIds.get(effect);
}

// Any scene lights a ship by writing data.lampsFlashing and data.lampFlashUntil on its own body. This is where that
// reaches the page, for all of them. The drawing (computeNearMissLampFlash) reads only the end time: two flashes at the
// start of the last 2 s, held bright before that. So a shorter ask is given its 2 s here, a flag with no end time is
// one ask and not a light left on, and an ask that would blink again within the second is let go. A scene that asks
// every turn simply stays lit.
const LAMP_FLASH_S = 2, LAMP_DARK_FROM_S = 1.78, LAMP_AGAIN_S = 1, LAMP_HELD_S = 2.6;
const lampAsks = new WeakMap(); // the ship's data -> { asked, until, from }

function lampsUntilValue(data, now) {
  let row = lampAsks.get(data);
  const asked = data.lampsFlashing === true ? data.lampFlashUntil ?? null : 0;
  if (row && row.asked === asked) return row.until;
  if (!row) lampAsks.set(data, row = { asked, until: 0, from: -Infinity });
  row.asked = asked;
  if (asked === 0 || !Number.isFinite(now)) return row.until = asked ?? 0;
  if (asked !== null && asked <= now) return row.until = 0;
  const lit = now <= row.until - LAMP_DARK_FROM_S && now >= row.from;
  const until = Math.max(asked ?? 0, now + LAMP_FLASH_S);
  if (!lit) {
    const since = now - row.from;
    if (since >= 0 && since < LAMP_AGAIN_S && until - now < LAMP_HELD_S) return row.until;
    row.from = now;
  }
  return row.until = until;
}

// Hull history records are immutable event reductions; encode each replacement once.
const livingHullWireRecords = new WeakMap();

function livingHullWireRecord(record) {
  if (!record) return null;
  if (!livingHullWireRecords.has(record)) livingHullWireRecords.set(record, JSON.stringify(record));
  return livingHullWireRecords.get(record);
}

// Only the authored seam miner has this two-scalar work light. Durable identity is checked
// again by the target-panel consumer; no native body/source/owner crosses the wire.
function hasPallasSeamWorkLight(e) {
  const d = e.data;
  return e.type === 'ship' && d?.activityActorSlotId === 'pallas_seam_miner'
    && d.authoredActivityCast === true && d.identityKey === 'pallas:activity:pallas_seam_miner'
    && d.homeSectorId === 'sector_pallas_drift' && d.defId === 'ship_pelican';
}

function pallasSeamStandbyTick(e) {
  return Number.isSafeInteger(e.data?.pallasSeamStandbyTick) ? e.data.pallasSeamStandbyTick : null;
}

function heliosCuttingValue(e) {
  return typeof e.data?.minerShiftActive === 'boolean' ? e.data.minerShiftActive : null;
}

function mawPresentationRadius(e) {
  if (!isIntactMawWorksiteBody(e)) return VITAL_SHADOW_MISSING;
  const radius = e.physicsBody?.radius;
  return Number.isFinite(radius) && radius > 0 ? radius : null;
}

// The read model carries a number while the flight engine qualifies for exact audio.
// Null revokes admission, including when the worker drops the ship out of the active set.
function remoteEngineThrottleOf(entity, state) {
  const type = entity.type;
  if (entity.isPlayer || entity.id === state?.playerId
    || (type !== 'ship' && type !== 'drone' && type !== 'freighter')) return undefined;
  if (!entityNeedsExactAudio(entity)) return null;
  const command = entity.data?.propulsionRuntime?.cmdThrottle;
  return Number.isFinite(command) ? Math.max(0, command) : 0;
}

function writeVitalRow(e, state, kraken, set, previous) {
  for (let i = 0; i < VITAL_FIELDS.length; i++) {
    const key = VITAL_FIELDS[i], value = e[key];
    if (value !== undefined) set(key, value);
  }
  const remote = remoteEngineThrottleOf(e, state);
  if (remote !== undefined) set('remoteEngineThrottle', remote);
  const vel = e.vel;
  if (vel && typeof vel === 'object') {
    set('vx', finite(vel.x));
    set('vz', finite(vel.z));
  }
  const boost = e.boost;
  if (boost && typeof boost === 'object') {
    if (boost.energy !== undefined) set('boostEnergy', boost.energy);
    if (boost.max !== undefined) set('boostMax', boost.max);
    // Diffs group the burn with the gauge. A spawn carries it after the cold facts.
    if (previous) {
      const burn = boostBurnValue(e, previous.boostBurn);
      if (burn) set('boostBurn', burn);
    }
  }
  writeColdVitals(e, kraken, state, set, previous, !!previous);
  writeLiveVitals(e, state, set, !previous);
  set('fixedBody', ropeFixedValue(e));
  set('bodyMassT', ropeBodyMassValue(e));
}

export function entityVitalsOf(e, krakenFrame = VITAL_SHADOW_MISSING, state = null) {
  const fields = {};
  writeVitalRow(e, state, krakenFrame, (key, value) => { fields[key] = value; });
  return fields;
}

// writeColdVitals asks `data` for a field only when the bag carries it: every new `data` probe
// there needs its key here, or it never fires.
const MACHINE = 1 << 0, SPECIALIST = 1 << 1, RIDER = 1 << 2, RUCKUS = 1 << 3, SCAN_LABEL = 1 << 4,
  SCANNED = 1 << 5, STORY_PROP = 1 << 6, ECOLOGY = 1 << 7, NEMESIS = 1 << 8, COUNTERMEASURE = 1 << 9,
  AI = 1 << 10, ACTOR_SLOT = 1 << 11, NINTH_MOUTH = 1 << 12, LANTERN_WARD = 1 << 13, MAW = 1 << 14,
  ORCHARD = 1 << 15, JETTISON = 1 << 16, MODULE = 1 << 17, FRAME = 1 << 18, SWITCHYARD_CAR = 1 << 19,
  MACHINERY = 1 << 20, CHARACTER = 1 << 21, SHIFT = 1 << 22, CHIME = 1 << 23, LAMPS = 1 << 24,
  KRAKEN = 1 << 25;
const COLD_KEYS = new Map([
  ['authoredCharacter', CHARACTER],
  ['passageShift', SHIFT],
  ['bellhopCrystal', CHIME],
  ['lampsFlashing', LAMPS],
  ['machine', MACHINE], ['swarmSpecialist', SPECIALIST], ['lootTableId', SPECIALIST], ['enemyTypeId', SPECIALIST],
  ['swarmAffix', RIDER], ['swarmAffix2', RIDER], ['ruckusPart', RUCKUS], ['scanLabel', SCAN_LABEL],
  ['scanned', SCANNED], ['storyPropKind', STORY_PROP], ['ecology', ECOLOGY], ['nemesis', NEMESIS],
  ['cm', COUNTERMEASURE], ['ai', AI], ['activityActorSlotId', ACTOR_SLOT], ['ninthMouthRole', NINTH_MOUTH],
  ['lanternWardId', LANTERN_WARD], ['mawWorksite', MAW], ['mawSlot', MAW], ['orchardKind', ORCHARD],
  ['playerJettisonOrigin', JETTISON], ['homesteadModule', MODULE], ['homesteadFrame', FRAME],
  ['switchyardCarId', SWITCHYARD_CAR], ['role', MACHINERY], ['ceresWorkfleetRole', MACHINERY], ['itinerary', MACHINERY],
  ['ironKraken', KRAKEN],
]);

// A bag whose keys move is rebuilt in bagFacts, so the bits are set once per key set.
function vitalFacts(data) {
  const facts = bagFacts(data);
  if (facts.bits < 0) {
    facts.bits = keyBits(data, COLD_KEYS);
    facts.live = liveDataRows(facts.keys, facts.live);
  }
  return facts;
}

const mountHeatMax = mount => mount.heatMax ?? WEAPON_BY_ID.get(mount.defId)?.heatMax;

// What changes after birth and is read on the page by its own name: see liveEntityData.js. At birth the body's data
// goes along whole, so only what is not in it is written then.
function writeLiveVitals(e, state, set, born = false, changedOnly = false) {
  const type = e.type;
  if (type === 'projectile') return; // hundreds of bolts, and none of them has any
  if (type === 'ship' || type === 'drone') {
    if (Number.isFinite(e.maxSpeed)) set('maxSpeed', e.maxSpeed);
    if (Number.isFinite(e.capRegen)) set('capRegen', e.capRegen);
    if (typeof e.factionId === 'string') set('factionId', e.factionId);
    if (e.armorMax > 0) {
      set('armorHp', e.armorHp);
      set('armorMax', e.armorMax);
    }
  }
  const data = e.data;
  if (!data || typeof data !== 'object') return;
  if (e.isPlayer || (state && e.id === state.playerId)) {
    if (!born) writePlayerFit(data, set);
    writeMounts(data.weapons, state?.simTime, mountHeatMax, set);
    writePlayerFlight(e, set);
  }
  if (!born) {
    const facts = vitalFacts(data);
    writeLiveData(facts.live, data, state?.simTime, set, changedOnly);
    // Any other caller hears every sent value, so the record's told claim no longer holds:
    // its next visit tells the full set again.
    if (!changedOnly) facts.told = null;
  }
}

function writeColdVitals(e, krakenFrame, state, set, previous, diff = false) {
  const type = e.type;
  const data = e.data && typeof e.data === 'object' ? e.data : null;
  if (data) {
    const has = vitalFacts(data).bits;
    // Identity travels at birth. Only the physical transitions need live updates.
    if (has & SWITCHYARD_CAR && type === 'payload' && data.payloadType === 'switchyard_freight'
        && typeof data.switchyardCarId === 'string') {
      // Recovery deletes the flag. The car ID survives and keeps the clear observable.
      set('switchyardLife', e.occupantGeneration);
      set('switchyardDerailed', typeof data.switchyardDerailed === 'boolean' ? data.switchyardDerailed : null);
    } else if (type === 'payload' && has & MODULE && typeof data.homesteadModule === 'string') {
      const offset = data.slotOffset;
      set('frontierLife', e.occupantGeneration);
      set('frontierSnapped', data.snapped === true);
      set('frontierDx', Number.isFinite(offset?.dx) ? offset.dx : null);
      set('frontierDz', Number.isFinite(offset?.dz) ? offset.dz : null);
    } else if (type === 'station' && has & FRAME && data.homesteadFrame === true) {
      set('frontierLife', e.occupantGeneration);
      set('frontierRaised', data.homestead === true);
    }
    const machine = has & MACHINE ? data.machine : null;
    if (machine) {
      set('machineRepairing', Boolean(machine.repairing));
      set('machineWorking', Boolean(machine.working));
    }
    const machineLife = type === 'machine' && machine ? machineVisualLife(e) : null;
    if (machineLife != null) {
      set('machineVisualLife', machineLife);
      set('machineVisualInterrogating', machine.interrogating === true);
      set('machineVisualAwakened', machine.awakened === true);
      set('machineVisualAwake', machine.awake === true);
      set('machineVisualScanning', machineVisualScanning(machine));
      set('machineVisualCollecting', machine.collectId != null);
    }
    if (type === 'mine') set('mineArmed', data.armed === true);
    if (type === 'projectile' && data.kind === 'missile') {
      set('seekerSourceGeneration', e.occupantGeneration ?? null);
      set('seekerTargetId', data.targetId ?? null);
      set('seekerTargetGeneration', data.targetGeneration ?? null);
      set('seekerTurnRate', Number.isFinite(data.turnRate) ? data.turnRate : 0);
      set('seekerDiverted', data.diverted === true);
      set('seekerReturned', data.returned === true);
      set('seekerGuidanceBroken', data.guidanceBroken === true);
    }
    const specialistFrame = has & SPECIALIST ? swarmSpecialistFrameValue(e) : VITAL_SHADOW_MISSING;
    if (specialistFrame !== VITAL_SHADOW_MISSING) set('swarmSpecialistFrame', specialistFrame);
    else if (!diff && previous?.swarmSpecialistFrame != null) set('swarmSpecialistFrame', null);
    const riderTell = has & RIDER && (data.swarmAffix === 'rider' || data.swarmAffix2 === 'rider')
      ? riderTellValue(e, state) : VITAL_SHADOW_MISSING;
    if (riderTell !== VITAL_SHADOW_MISSING) set('swarmRideTell', riderTell);
    const ruckusPose = has & RUCKUS && data.ruckusPart ? ruckusVisualPoseValue(e, previous?.ruckusVisualPose) : null;
    if (ruckusPose) set('ruckusVisualPose', ruckusPose);
    if ((has & CHARACTER) && !(has & RUCKUS)) {
      const controls = characterControls(e, previous?.characterControls);
      if (controls) set('characterControls', controls);
    }
    const blinkPose = phaseBlinkPublicValue(e, previous?.phaseBlink);
    if (blinkPose) set('phaseBlink', blinkPose);
    else if (!diff && previous?.phaseBlink != null) set('phaseBlink', null);
    if (has & SCAN_LABEL && typeof data.scanLabel === 'string') set('dataScanLabel', data.scanLabel);
    // Wreck concealment reads data.scanned — it flips after spawn, so it rides vitals like scanLabel.
    if (has & SCANNED && data.scanned !== undefined) set('dataScanned', data.scanned === true);
    if (has & LAMPS && type === 'ship') set('dataLampsUntil', lampsUntilValue(data, state?.simTime)); // only ships draw them
    if (has & CHIME && type === 'debris' && data.bellhopCrystal === true) set('dataBellhopTuned', data.bellhopTuned === true);
    // The same lamp changes function from pickup to receiver. A null
    // pickup explicitly clears the last pointer on the page.
    if (has & SHIFT && type === 'beacon' && data.passageShift) {
      set('dataShiftPickup', data.passagePickupId ?? null);
      set('dataShiftLife', data.passagePickupLife ?? null);
      set('dataShiftDeck', data.passageDeck ?? null);
      set('dataShiftPace', data.passagePace ?? null);
      set('dataShiftHint', data.vaultHint ?? null);
      set('dataFunnelHint', data.funnelHint ?? null);
    }
    if (type === 'beacon' && has & STORY_PROP && data.storyPropKind === 'claim_beacon' && Number.isFinite(data.expireAt)) {
      set('dataBeaconExpireAt', data.expireAt);
    }
    const ecology = has & ECOLOGY ? data.ecology : null;
    if (ecology) {
      set('ecologyName', data.name ?? null);
      set('ecologyScanLabel', data.scanLabel ?? null);
      set('ecologySignalKind', data.scannerSignalKind ?? null);
      set('ecologyDisguised', ecology.disguised === true);
    }
    const faunaLife = type === 'fauna' && ecology ? faunaVisualLife(e) : null;
    if (faunaLife != null) {
      set('ecologyVisualLife', faunaLife);
      set('ecologyVisualSpeciesId', typeof ecology.speciesId === 'string' ? ecology.speciesId : null);
      set('ecologyVisualDriveState', typeof ecology.driveState === 'string' ? ecology.driveState : null);
      set('ecologyVisualNurseryMode', typeof ecology.nurseryMode === 'string' ? ecology.nurseryMode : null);
      set('ecologyVisualMembers', Number.isFinite(ecology.visibleMembers) ? ecology.visibleMembers : null);
    }
    if (has & NEMESIS && data.nemesis) set('nemesisLivingHullJson', livingHullWireRecord(data.livingHull));
    const cm = has & COUNTERMEASURE ? data.cm : null;
    if (cm) {
      set('cmEffectId', cm.effect ? countermeasureEffectId(cm.effect) : null);
      set('cmEffectKind', cm.effect?.cfg?.kind ?? null);
      set('cmEffectX', cm.effect?.originX ?? null);
      set('cmEffectZ', cm.effect?.originZ ?? null);
      set('cmEffectT', cm.effectT || 0);
    }
    const ai = has & AI ? data.ai : null;
    if (ai && typeof ai === 'object') {
      set('aiFsm', typeof ai.fsm === 'string' && ai.fsm
        ? ai.fsm
        : (typeof ai.state === 'string' && ai.state ? ai.state : null));
    }
    if (type === 'ship' && has & ACTOR_SLOT && data.activityActorSlotId === 'pallas_seam_miner' && hasPallasSeamWorkLight(e)) {
      set('pallasSeamCutting', data.minerShiftActive === true);
      set('pallasSeamStandbyTick', pallasSeamStandbyTick(e));
    }
    if (type === 'ship' && has & ACTOR_SLOT && (data.activityActorSlotId === 'helios_seam_miner' || data.activityActorSlotId === 'helios_starter_cutter')) {
      set('heliosCuttingActive', heliosCuttingValue(e));
      set('heliosCuttingLife', e.occupantGeneration ?? null);
      set('heliosCuttingJobId', data.jobId ?? null);
      set('heliosCuttingRecordId', data.worldRecordId ?? null);
      set('heliosCuttingSlotId', data.activityActorSlotId);
    }
    const ninthLife = type === 'payload' && has & NINTH_MOUTH && data.ninthMouthRole ? ninthMouthLightLife(e) : null;
    if (ninthLife != null) {
      for (let k = 0; k < NINTH_MOUTH_LIGHT_VITAL_KEYS.length; k++) {
        const key = NINTH_MOUTH_LIGHT_VITAL_KEYS[k];
        set(key, ninthMouthLightVitalValue(e, key, ninthLife));
      }
    }
    const wardLife = has & LANTERN_WARD && data.lanternWardId != null ? lanternWardPresentationLife(e) : null;
    if (wardLife != null) {
      for (let k = 0; k < LANTERN_WARD_VITAL_KEYS.length; k++) {
        const key = LANTERN_WARD_VITAL_KEYS[k];
        set(key, lanternWardVitalValue(e, key, wardLife));
      }
    }
    // Probe named slots. Almost all bodies lack all ten motion frames.
    if (e.palletJackMotionFrame !== undefined) writeFrame(e, 'palletJackMotionFrame', set);
    if (e.kilnbackMotionFrame !== undefined) writeFrame(e, 'kilnbackMotionFrame', set);
    if (e.ilexArkMotionFrame !== undefined) writeFrame(e, 'ilexArkMotionFrame', set);
    if (e.mothlightMotionFrame !== undefined) writeFrame(e, 'mothlightMotionFrame', set);
    if (e.scissorwakeMotionFrame !== undefined) writeFrame(e, 'scissorwakeMotionFrame', set);
    if (e.secondRinseMotionFrame !== undefined) writeFrame(e, 'secondRinseMotionFrame', set);
    if (e.redKiteMotionFrame !== undefined) writeFrame(e, 'redKiteMotionFrame', set);
    if (e.towlineMotionFrame !== undefined) writeFrame(e, 'towlineMotionFrame', set);
    if (e.borrowedVoiceMotionFrame !== undefined) writeFrame(e, 'borrowedVoiceMotionFrame', set);
    if (e.latchNineMotionFrame !== undefined) writeFrame(e, 'latchNineMotionFrame', set);
    const mawRadius = type === 'station' || (has & MAW && (data.mawWorksite != null || data.mawSlot != null))
      ? mawPresentationRadius(e) : VITAL_SHADOW_MISSING;
    if (mawRadius !== VITAL_SHADOW_MISSING) set('mawPresentationRadius', mawRadius);
    const orchardPod = has & ORCHARD && data.orchardKind === 'pod' ? orchardPodPublicValue(e) : VITAL_SHADOW_MISSING;
    if (orchardPod !== VITAL_SHADOW_MISSING) set('orchardPodPublic', orchardPod);
    if (has & MACHINERY && isPhysicalMachinery(e)) set('machineryEffectivePublic', machineryEffectivePublic(e, state));
    if (has & ORCHARD && data.orchardKind === 'frame') set('orchardFramePosePublic', orchardFramePoseValue(e, state));
    if (type === 'payload' && has & JETTISON && data.playerJettisonOrigin) set('contractSealsPublic', contractSealsValue(data));
  } else if (type === 'mine') {
    set('mineArmed', false);
  }
  if (krakenFrame !== VITAL_SHADOW_MISSING) set('ironKrakenMotionFrame', krakenFrame);
  const shove = externalShoveValue(e, state);
  if (shove !== VITAL_SHADOW_MISSING) set('externalShoveReceipt', shove);
  if (diff) return;
  const burn = boostBurnValue(e, previous?.boostBurn);
  if (burn) set('boostBurn', burn);
}

// Bodies whose cold writer can publish nothing without a cold key, a blink, a burner
// or the player are skipped while quiet. Wreck, payload and prop are missing because
// motion frames reach them too: borrowedVoice stamps a wreck and payloads, latchNine a prop.
const QUIET_TYPES = new Set(['asteroid', 'beacon', 'fx', 'pickup', 'debris']);

// The table already visits each live body. Keep just the rare presentation
// facts on its owner and send one complete changed family per life per turn.
// No numeric snapshots, periodic roster census or retirement sweep.
export function createRenderVitalEvents() {
  const facts = new WeakMap();
  const pending = new Map();
  let fields, live, fresh;
  let changed;
  // A live field goes alone; it does not drag the rest of the body's facts along.
  function setLive(key, value) {
    if (live && live[key] === value) return;
    (live ??= {})[key] = value;
    (fresh ??= {})[key] = value;
  }
  function set(key, value) {
    if (fields?.[key] === value) return;
    if (!fields) fields = {};
    fields[key] = value;
    changed = true;
  }
  function visit(state, entity, spawning = false) {
    const generation = entity.occupantGeneration;
    if (!Number.isSafeInteger(generation) || generation < 1) return;
    let record = facts.get(entity);
    if (record?.generation !== generation) record = null;
    fields = record?.fields;
    live = record?.live;
    fresh = null;
    changed = false;
    const data = entity.data;
    const vital = data && typeof data === 'object' ? vitalFacts(data) : null;
    // Quiet skips only when nothing ungated can publish and no cold clear is owed:
    // no motion frame, player, blink or burner, and this record never sent a cold fact.
    const quiet = !!vital && QUIET_TYPES.has(entity.type) && vital.bits === 0
      && !entity.isPlayer && entity.id !== state?.playerId && entity.boost == null
      && !entity._phaseBlink && !record?.sentCold;
    if (!quiet) writeColdVitals(entity, krakenMotionFrame(state, entity), state, set, fields);
    writeLiveVitals(entity, state, setLive, false, !!(vital && record && vital.told === record && record.bag === vital));
    if (!fields && !live) return;
    fields ??= {};
    if (!data && fields.phaseBlink != null) set('phaseBlink', null);
    if (fields.swarmSpecialistFrame != null && !data) set('swarmSpecialistFrame', null);
    if (fields.swarmRideTell != null && data?.swarmAffix !== 'rider' && data?.swarmAffix2 !== 'rider')
      set('swarmRideTell', -generation);
    if (fields.ironKrakenMotionFrame != null && !data?.ironKraken) set('ironKrakenMotionFrame', null);
    if (fields.mawPresentationRadius != null && !isIntactMawWorksiteBody(entity)) set('mawPresentationRadius', null);
    if (spawning) {
      pending.delete(entity.id);
      if (record) {
        record.fresh = null;
        record.cold = false;
      }
    }
    if (!changed && !fresh) {
      if (record && vital) { vital.told = record; record.bag = vital; }
      return;
    }
    if (!record) {
      record = { entity, generation, fields, live: null, fresh: null, cold: false, sentCold: false, bag: null };
      facts.set(entity, record);
    }
    record.live = live;
    if (changed) record.sentCold = true;
    // Both ways round: a bag put back after another one has to be told in full again.
    if (vital) vital.told = record;
    record.bag = vital;
    if (spawning) return;
    record.cold ||= changed;
    if (fresh) record.fresh = record.fresh ? Object.assign(record.fresh, fresh) : fresh;
    pending.set(entity.id, record);
  }
  function drain(state, indexMap = null) {
    const out = [];
    for (const [id, record] of pending) {
      if (state.entities.get(id) !== record.entity || record.entity.occupantGeneration !== record.generation) continue;
      out.push([id, { ...(record.cold ? record.fields : null), ...record.fresh }, record.generation]);
      record.fresh = null;
      record.cold = false;
      if (indexMap) indexMap.set(id, out.length - 1);
    }
    pending.clear();
    return out;
  }
  return { visit, drain, remoteThrottle: remoteEngineThrottleOf };
}

const VITAL_SHADOW_MISSING = Symbol('vital-shadow-missing');

function externalShoveValue(e, state) {
  if (state?.playerId != null ? e.id !== state.playerId : !e.isPlayer) return VITAL_SHADOW_MISSING;
  const hit = readExternalPhysicsFeedback(e);
  return hit ? `${hit.tick}|${hit.deltaX}|${hit.deltaZ}|${hit.deltaV}` : null;
}

function orchardFramePoseValue(e, state) {
  const pose = readOrchardNativePose(state, e);
  if (!pose) return null;
  const { kind, provenance, sourceSha, bindingRevision, poseRevision, progress, completedNativeTick, canonicalTick } = pose;
  const raw = JSON.stringify({ actorId: e.id, ownerLife: e.occupantGeneration, tick: state.tick,
    kind, provenance, sourceSha, bindingRevision, poseRevision, progress, completedNativeTick, canonicalTick });
  return raw.length <= 1024 ? raw : null;
}

function contractSealsValue(data) {
  if (!Array.isArray(data.contractSeals) || !data.contractSeals.length) return null;
  const seals = [];
  for (const seal of data.contractSeals) {
    if (!Number.isSafeInteger(seal?.qty) || seal.qty <= 0) continue;
    seals.push({ missionId: seal.missionId, qty: seal.qty });
    if (seals.length === 8) break;
  }
  if (!seals.length) return null;
  const raw = JSON.stringify(seals);
  return raw.length <= 1024 ? raw : null;
}

// Bounded presentation facts for a canonical pod. Native custody and Rapier handles stay
// in the worker; a new occupant of the same id cannot inherit this old life's update.
function orchardPodPublicValue(e) {
  if (e?.data?.orchardKind !== 'pod' || !isOrchardPod(e)
    || !Number.isSafeInteger(e.occupantGeneration) || e.occupantGeneration < 1
    || !Number.isSafeInteger(e.data.amount) || e.data.amount < 1 || e.data.amount > ANVIL_ORCHARD.unitsPerPod
    || typeof e.data.masslineTetherable !== 'boolean') return VITAL_SHADOW_MISSING;
  return JSON.stringify([e.occupantGeneration, e.data.worldRecordId, e.physicsBody.dynamic,
    e.physicsBody.revision, e.data.masslineTetherable, e.data.amount]);
}

function ropeFixedValue(e) {
  return !!(e && e.physicsBody && e.physicsBody.dynamic === false);
}

function ropeBodyMassValue(e) {
  const m = e && e.physicsBody ? e.physicsBody.mass : undefined;
  return Number.isFinite(m) && m > 0 && m !== e.mass ? m : 0;
}

function swarmSpecialistFrameValue(e) {
  const data = e?.data;
  if (!data?.swarmSpecialist && !swarmSpecialistKind(data?.lootTableId || data?.enemyTypeId)) {
    return VITAL_SHADOW_MISSING;
  }
  return swarmSpecialistPresentationFrame(data?.swarmSpecialist);
}

// Signed occupant generation is one bounded scalar: positive while riding, negative while
// idle. It identifies the life whose mark may consume the update across the worker boundary.
function riderTellValue(e, state) {
  const data = e?.data;
  const life = e?.occupantGeneration;
  if ((data?.swarmAffix !== 'rider' && data?.swarmAffix2 !== 'rider')
    || !Number.isSafeInteger(life) || life < 1) return VITAL_SHADOW_MISSING;
  const ride = data.swarmRide;
  const run = state?.run;
  return e.alive !== false && state?.entities?.get(e.id) === e && e.id !== state.playerId
    && ride?.life === life && state.tick < ride.until
    && run?.kind === 'survival' && run.ruleset === 'swarm'
    && (run.phase === 'active' || run.phase === 'cleanup') ? life : -life;
}

// The legacy JSON diff treats all nonfinite numbers and null as one token.
function wireValue(value) {
  return typeof value === 'number' && !Number.isFinite(value) ? null : value;
}

function writeFrame(e, key, set) {
  if (!Object.hasOwn(e, key)) return;
  const value = e[key];
  set(key, typeof value === 'string' && value.length <= 4096 ? value : null);
}

export function krakenMotionFrame(state, e) {
  const marker = e?.data?.ironKraken;
  if (!marker) return VITAL_SHADOW_MISSING;
  const fight = marker.fightId && state?.capitalBossEncounters?.fights?.[marker.fightId];
  if (!fight || fight.bossId !== e.id) return null;
  return JSON.stringify({ actorId: e.id, ownerLife: e.occupantGeneration ?? null,
    fightId: marker.fightId, encounterId: fight.encounterId, clock: fight.clock,
    actIndex: Number.isInteger(fight.actIndex) ? fight.actIndex : undefined,
    phase: fight.phase, nextAt: fight.nextAt, suspended: !!fight.suspended, terminal: !!fight.terminal,
    cast: fight.cast ? { id: fight.cast.id, beatId: fight.cast.beatId, startedAt: fight.cast.startedAt,
      heading: fight.cast.heading, fired: fight.cast.fired === true, shapes: fight.cast.shapes } : null,
    recovery: fight.recovery ? { beatId: fight.recovery.beatId, startedAt: fight.recovery.startedAt,
      durationTicks: fight.recovery.durationTicks, heading: fight.recovery.heading,
      cancelled: fight.recovery.cancelled === true } : null,
    plates: Array.isArray(fight.plates) ? fight.plates.filter(p => p.id === 'mantle_port' || p.id === 'mantle_starboard')
      .map(p => ({ id: p.id, attached: p.attached !== false })) : [] });
}

// Copy-only blink presentation state: publish the sim's own spool/active facts
// so the renderer never reconstructs blink outcomes from input.
function phaseBlinkPublicValue(entity, previous) {
  const rt = entity?._phaseBlink;
  if (!rt || typeof rt !== 'object') return null;
  const aiming = rt.aiming === true, active = rt.active === true;
  const charge = finite(rt.charge), dist = finite(rt.dist);
  const x = finite(rt.x), z = finite(rt.z), rot = finite(rt.rot), readyAt = finite(rt.readyAt);
  if (previous && previous.aiming === aiming && previous.active === active
      && previous.charge === charge && previous.dist === dist
      && previous.x === x && previous.z === z && previous.rot === rot
      && previous.readyAt === readyAt) return previous;
  return { aiming, active, charge, dist, x, z, rot, readyAt };
}

// The burner's clock and locked line: the gauge winds down and back with it, and the flame
// leaves along it. An unfitted burner keeps publishing zeros so the drawn hull lets go of it.
function boostBurnValue(entity, previous) {
  const boost = entity?.boost;
  if (!boost || (!(boost.burnDurS > 0) && !previous)) return null;
  const durS = finite(boost.burnDurS), cdS = finite(boost.burnCdS);
  const t = finite(boost._burnT), cd = finite(boost._burnCdT);
  const dir = Number.isFinite(boost._burnDir) ? boost._burnDir : null;
  if (previous && previous.durS === durS && previous.cdS === cdS && previous.t === t
      && previous.cd === cd && previous.dir === dir) return previous;
  return { durS, cdS, t, cd, dir };
}

// Ship discrete rig controls. The render clock supplies the in-between phase and pulse age.
function ruckusVisualPoseValue(entity, previous) {
  const pose = entity.data?.ruckusPose;
  const life = entity.occupantGeneration;
  if (!pose || !Number.isSafeInteger(life) || life < 1) return null;
  const { phase, bond, charge, speed, pulseAt } = pose;
  const part = entity.data.ruckusPart;
  const held = pose.held === true;
  const waiting = pose.waiting === true;
  const fuseSegments = Math.ceil(pose.countdown * 3);
  if (previous?.life === life && previous.part === part && previous.phase === phase
      && previous.bond === bond && previous.charge === charge && previous.speed === speed
      && previous.pulseAt === pulseAt && previous.held === held && previous.waiting === waiting
      && previous.fuseSegments === fuseSegments) return previous;
  return { life, part, phase, bond, charge, speed, pulseAt, held, waiting, fuseSegments };
}

// Keep only keys this life actually sent. A changed row and its comparison
// tuple come from one pass over the entity. The emitted object is never reused.
function createVitalCapture() {
  let row, count, changed;
  function set(key, value) {
    const i = count++;
    if (row.keys[i] !== key) {
      row.keys[i] = key;
      changed = true;
    } else if (row.values[i] !== value && wireValue(row.values[i]) !== wireValue(value)) {
      changed = true;
    }
    row.values[i] = value;
  }
  return (entity, state, record) => {
    row = record;
    count = 0;
    changed = false;
    // One walk of the data bag answers both the cold and the live writer.
    openBag(entity.data);
    try {
      writeVitalRow(entity, state, krakenMotionFrame(state, entity), set, row);
    } finally {
      closeBag();
    }
    if (!changed && row.keys.length === count) return null;
    if (row.keys.length > count) row.keys.length = row.values.length = count;
    const fields = {};
    for (let i = 0; i < count; i++) fields[row.keys[i]] = row.values[i];
    // Dropping an optional family clears it on the receiver once. A recycled
    // id starts with a new shadow and never receives the previous life's clear.
    const specialist = 'swarmSpecialistFrame' in fields;
    const rider = 'swarmRideTell' in fields;
    const kraken = 'ironKrakenMotionFrame' in fields;
    const maw = 'mawPresentationRadius' in fields;
    if (row.specialist && !specialist) fields.swarmSpecialistFrame = null;
    if (row.rider && !rider) fields.swarmRideTell = -row.generation;
    if (row.kraken && !kraken) fields.ironKrakenMotionFrame = null;
    if (row.maw && !maw) fields.mawPresentationRadius = null;
    if (row.phaseBlink && !fields.phaseBlink) fields.phaseBlink = null;
    row.specialist = specialist;
    row.rider = rider;
    row.kraken = kraken;
    row.maw = maw;
    row.phaseBlink = fields.phaseBlink;
    row.ruckusVisualPose = fields.ruckusVisualPose;
    if (fields.characterControls) row.characterControls = fields.characterControls;
    row.boostBurn = fields.boostBurn;
    if (fields.phaseBlink) fields.phaseBlink = { ...fields.phaseBlink };
    if (fields.ruckusVisualPose) fields.ruckusVisualPose = { ...fields.ruckusVisualPose };
    if (fields.boostBurn) fields.boostBurn = { ...fields.boostBurn };
    return fields;
  };
}

// Per-tick vitals diff (production lane): scalar entity fields the renderer/UI
// reads that are neither journal pose nor spawn-time data. A scalar shadow per
// entity per drain keeps the wire to changed rows only without rebuilding a
// JSON signature for unchanged entities.
export function collectEntityVitals(state, vitalShadow, seenScratch = null, separateWeaponVfx = false, indexMap = null) {
  const out = [];
  const seen = seenScratch || new Set();
  seen.clear();
  const capture = createVitalCapture();
  for (const e of state.entityList || []) {
    if (!hasVitalReceiver(e, separateWeaponVfx)) continue;
    seen.add(e.id);
    appendChangedVitals(out, state, e, vitalShadow, capture, indexMap);
  }
  if (vitalShadow.size > seen.size) {
    for (const id of vitalShadow.keys()) {
      if (!seen.has(id)) vitalShadow.delete(id);
    }
  }
  return out;
}

function hasVitalReceiver(entity, separateWeaponVfx) {
  // Meshless weapon trails never enter the journal and have a separate VFX receiver.
  // Fixed `_noMesh` station solids (the Foundry hall's walls and machinery) are the same
  // shape one level up: the level set draws them, they never move, and no per-entity hull or
  // shield bar exists to feed — so their unchanged rows stay out of the vital diff.
  return entity && Number.isSafeInteger(entity.id)
    && !(separateWeaponVfx && entity.type === 'projectile' && projectileSkipsVisualFactoryMesh(entity))
    && !(entity._noMesh === true && entity.type === 'station'
      && entity.physicsBody && entity.physicsBody.dynamic === false);
}

function appendChangedVitals(out, state, entity, vitalShadow, capture, indexMap = null) {
  const id = entity.id;
  const generation = entity.occupantGeneration;
  let row = vitalShadow.get(id);
  if (!row || row.generation !== generation) {
    row = {
      generation, keys: [], values: [],
      specialist: false, rider: false, maw: false, kraken: false,
      phaseBlink: null, ruckusVisualPose: null, boostBurn: null,
    };
    vitalShadow.set(id, row);
  }
  const fields = capture(entity, state, row);
  if (!fields) return;
  out.push([id, fields]);
  // Fused membership index for this append's ceres stage: built at push time
  // (row index only, never the row), so the next stage need not rescan rows.
  if (indexMap) indexMap.set(id, out.length - 1);
}
const VITAL_PERIODIC_ROWS = 48;
const VITAL_TURNS_PER_DETAIL_INTERVAL = 6;
const VITAL_PRIORITY_ROWS = 64;
const VITAL_EVENT_ROWS = 32;

function hasPriorityVitals(entity) {
  const { type, data } = entity;
  return type === 'mine' || type === 'machine' || type === 'fauna' || type === 'projectile'
    || data?.swarmSpecialist || swarmSpecialistKind(data?.lootTableId || data?.enemyTypeId)
    || data?.swarmAffix === 'rider' || data?.swarmAffix2 === 'rider'
    || data?.boss || data?.runRole === 'elite'
    || data?.ironKraken || data?.nemesis || data?.machine || data?.ecology || data?.cm
    || data?.activityActorSlotId || data?.ninthMouthRole || data?.lanternWardId != null
    || data?.mawWorksite != null || data?.mawSlot != null || data?.orchardKind === 'pod'
    || data?.authoredAssetId || data?.authoredCharacter || data?.ceresWorkfleetRole
    || (type === 'beacon' && data?.passageShift);
}

/** Scheduled replies probe bounded slices of the live roster without a census or dead-ID sweep. */
export function createScheduledVitalProjection(state, bus, vitalShadow, enabled = () => true) {
  const work = new Map();
  const priority = new Map();
  const dirty = new Map();
  const seen = new Set();
  let walk = work.values();
  let urgentWalk = priority.values();

  function remove(entry) {
    const { entity, generation } = entry;
    const id = entity.id;
    if (work.get(id) !== entry) return;
    work.delete(id);
    priority.delete(id);
    dirty.delete(id);
    if (vitalShadow.get(id)?.generation === generation) vitalShadow.delete(id);
  }

  function observe(entity) {
    if (!enabled() || !hasVitalReceiver(entity, true) || state.entities.get(entity.id) !== entity) return null;
    const old = work.get(entity.id);
    if (old?.entity === entity && old.generation === entity.occupantGeneration) return old;
    if (old) remove(old);
    const entry = { entity, generation: entity.occupantGeneration };
    work.set(entity.id, entry);
    if (hasPriorityVitals(entity)) priority.set(entity.id, entry);
    return entry;
  }

  function seed() {
    work.clear();
    priority.clear();
    dirty.clear();
    vitalShadow.clear();
    if (enabled()) {
      for (const entity of state.entityList || []) observe(entity);
    }
    walk = work.values();
    urgentWalk = priority.values();
  }

  function mark(id) {
    const entry = observe(state.entities.get(id));
    if (entry) dirty.set(id, entry);
  }

  const off = [
    bus.on('entity:spawned', ({ entity, id }) => observe(entity ?? state.entities.get(id))),
    bus.on('entity:destroyed', ({ entity, id }) => {
      const entry = work.get(id);
      if (entry && entry.entity === entity) remove(entry);
    }),
    bus.on('game:newGame', seed),
    bus.on('run:started', seed),
    bus.on('save:loaded', seed),
    bus.on('combat:damage', ({ targetId }) => mark(targetId)),
    bus.on('shieldRestored', ({ combatantId }) => mark(combatantId)),
    bus.on('scan:wreckResolved', ({ wreckId }) => mark(wreckId)),
    bus.on('scanner:ghostRevealed', ({ entityId }) => mark(entityId)),
    bus.on('countermeasure:deployed', ({ shipId }) => {
      const entry = observe(state.entities.get(shipId));
      if (entry) priority.set(shipId, entry);
    }),
    bus.on('swarm:affix', ({ id }) => {
      const entry = observe(state.entities.get(id));
      if (entry) priority.set(id, entry);
    }),
  ];
  seed();

  function collect(indexMap = null) {
    const out = [];
    seen.clear();
    const capture = createVitalCapture();
    function sample(entry) {
      if (!entry) return;
      const { entity, generation } = entry;
      const id = entity.id;
      if (state.entities.get(id) !== entity || entity.occupantGeneration !== generation) {
        remove(entry);
        return;
      }
      if (seen.has(id)) return;
      seen.add(id);
      dirty.delete(id);
      appendChangedVitals(out, state, entity, vitalShadow, capture, indexMap);
    }
    function sampleId(id) {
      if (Number.isSafeInteger(id)) sample(observe(state.entities.get(id)));
    }
    function sampleSlice(table, iterator, quota) {
      const limit = Math.min(table.size, quota);
      for (let i = 0; i < limit; i++) {
        let next = iterator.next();
        if (next.done) {
          iterator = table.values();
          next = iterator.next();
          if (next.done) break;
        }
        sample(next.value);
      }
      return iterator;
    }
    sampleId(state.playerId);
    sampleId(state.player?.targetId);
    sampleId(state.combat?.tether?.targetId);
    sampleId(state.entities.get(state.playerId)?.data?.combat?.lockTarget);
    urgentWalk = sampleSlice(priority, urgentWalk, VITAL_PRIORITY_ROWS);
    let eventRows = 0;
    for (const [id, entry] of dirty) {
      dirty.delete(id);
      sample(entry);
      if (++eventRows === VITAL_EVENT_ROWS) break;
    }
    // At one step per display turn, keep small rosters near the former 100 ms
    // detail period instead of sending their moving rows every step.
    const periodicRows = Math.min(VITAL_PERIODIC_ROWS, Math.ceil(work.size / VITAL_TURNS_PER_DETAIL_INTERVAL));
    walk = sampleSlice(work, walk, periodicRows);
    return out;
  }

  return {
    collect,
    clearEvents() { dirty.clear(); },
    dispose() {
      for (const unsubscribe of off) unsubscribe();
      work.clear();
      priority.clear();
      dirty.clear();
    },
  };
}
