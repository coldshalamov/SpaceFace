// The simulation runs in a worker. The page gets a full copy of a body's `data` when the body is born, and after that
// only what somebody sends. A field that changes later and is read by the renderer, the HUD or the audio must be named
// here; then the change reaches the page's own copy of that body, under the same name. Nothing else is needed: write
// the field in the simulation as usual and read it on the page as usual. test/page-reads-reach-the-page.test.mjs fails
// for a field that is written, read and not named.
//
// A dotted name is one field inside an object. An object named whole is compared by its contents and sent whole.
// Only a change is sent. A number or an object that keeps moving is sent at most ten times a second.
export const LIVE_DATA_PATHS = Object.freeze([
  // Bombs, mines and charges: the warning, the beeps, the lamp and the Detonate slot.
  'phase', 'armed', 'triggered', 'retired', 'armedAt', 'detonateAt', 'warningAt', 'resolveAt', 'fieldStartedAt',
  'spawnedAt', 'hostId', 'localOffset', 'localRot', 'impulseCharges.throwCdT',
  // Who a ship is fighting and what it is doing.
  'combat.lockTarget', 'combat.targetId', 'combat.lockProgress', 'packCallUntil', 'jobId', 'jobKind', 'jobPhase', 'gimmick',
  'itinerary.kind', 'itinerary.role', 'itinerary.phase', 'itinerary.destinationStationId', 'itinerary.lastOutcome',
  'ai.name', 'ai.motive', 'ai.targetId', 'ai.retaliationTargetId', 'ai.securityTargetId', 'ai.forcePlayerTarget',
  'ai.huntPlayer', 'ai.passive', 'ai.lawful', 'ai.combatDoctrineId', 'ai.archetype', 'ai.squadId', 'engaged',
  'swarmChoirSinger', 'swarmCover', 'swarmDive', 'miningBeam.tierId', 'miningBeam.active', 'digging', 'disabled',
  'powered', 'ridingContainerId', 'routeDisrupted', 'runRole', 'boss', 'nemesis',
  // What it is called and what it is, when that changes: a dropped disguise, a named rival, a scan, a new owner.
  'callsign', 'name', 'named', 'displayName', 'lastArgumentKey', 'mothlightKey', 'kilnbackKey', 'appearance', 'trafficLabel', 'trafficRole', 'role', 'kind', 'motive', 'bountyCr', 'factionId',
  'ownerId', 'ownerName', 'missionTag', 'missionTargetSlot', 'namedLaneContactId', 'markerId', 'poiType',
  'swarmAffix', 'swarmBossWing', 'runCohort', 'encounterBoss', 'combatDoctrineId', 'fieldAnchor', 'telegraph', 'defId',
  'vesselId', 'shipjackGeneration', 'isGhost', 'ghost', 'scanRevealed', 'buildIdentity',
  'ceresCausalCue', 'ceresCausalPhase', 'ceresCausalEventId', 'ceresHandoffStatus',
  // Rocks: the glow after a scan, the cracks, and when a mined-out rock comes back.
  'respawnAt', 'scanHighlightUntil', 'scanOreGlyph', 'seams', 'chargeStock', 'oreHP', 'oreHPMax', 'typeId', 'isChunk', 'boreSeed',
  'substance', 'material', 'heat', 'yieldU', 'materialCondition',
  // Wrecks, cargo and pickups.
  'manifest', 'weakPoint', 'salvagePool', 'authoredSalvagePool', '_salvaged', 'unstableReactor', 'laundered',
  'legality', 'provenance', 'causeContract', 'worldRecordId', 'identityKey', 'persistenceOwner', 'killedAt', 'amount',
  'commodityId', 'pickupEmbargoUntil', 'pickupAcceptanceRetryAt', 'anchored', 'latched', 'latchedBy',
  'survivorPodCausal', 'freightCustodyPod', 'masslineTetherable', 'physicalCustodyOnly', 'tetherPayload',
  'energisedUntil', 'strangeLit', 'strangeRooted', 'bolus.role', 'bolus.hold', 'trialConsumed', 'yardSlag',
  'holdfastAnchored', 'holdfastClamp', 'torn', 'nestDetached', 'nestBayStates', 'nestBayOffsets', 'nestCarrier',
  'nestEncounterId', 'nestSlot', 'rubricMark', 'aftermath', 'entitlementId', 'payloadType', 'oneOffId', 'worldOneOff',
  'freightString', 'parentType', 'supplyCargo', 'cargoManifest', 'unlitDrop', 'tethered', 'masslineLatched',
  // Places, pads, lamps and set pieces.
  'dockLampsFlashing', 'dockLampFlashUntil', 'structurePatch', 'receipts', 'compostFedMass', 'compostRunComplete',
  'swarmFloorPad', 'label', 'ringRadius', 'visualRadius', 'gardenRadius', 'gardenStage', 'claimOwned', 'claimSpecId',
  'claimTravelInfrastructureId', 'archetypeGlb', 'authoredAssetId', 'placeTargetRadius', 'placeScale', 'roomOwner',
  'roomSolidId', 'vxFreeDriveId', 'vxFreeDrivePoiId', 'packagedPropFile', 'packagedPropRadius', 'packagedPropSlot',
  'siteId', 'placeId', 'poi', 'poiBehavior', 'sectorId', 'homeSectorId',
  'craneHeld', 'jawArmed', 'circuitNode', 'tallyThree', 'foldAberrant', 'hazardReach',
  'worldSitePresentation', 'worldSiteTargetable',
  'swarmFortify.operational', 'swarmFortify.offline', 'swarmFortify.heat', 'swarmFortify.floorRiseAt',
]);

const SPLIT = LIVE_DATA_PATHS.map(path => ({ key: `.${path}`, first: path.split('.')[0], rest: path.split('.')[1] }));
const BY_FIELD = new Map();
for (const path of SPLIT) BY_FIELD.set(path.first, [...BY_FIELD.get(path.first) ?? [], path]);

const STEADY_S = 0.1, DEEPEST = 8;
const GUNS = '.weapons', MOUNTS = '.mounts', STATS = '.derived', FITTINGS = '.fittings', HULL_STORY = '.livingHull', FLIGHT = '.flight';

/** The live fields this bag carries. `old` keeps the ones it used to carry, so that a deleted field is told once. */
export function liveDataRows(keys, old = null) {
  const rows = [];
  for (const key of keys) {
    const paths = BY_FIELD.get(key);
    if (paths) for (const path of paths) rows.push(old?.find(row => row.path === path) ?? { path, sent: undefined, at: -Infinity });
  }
  if (old) for (const row of old) if (row.sent != null && !rows.includes(row)) rows.push(row);
  return rows;
}

function samePlain(a, b, depth = 0) {
  if (Object.is(a, b) || depth > DEEPEST) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!samePlain(a[i] ?? null, b[i], depth + 1)) return false;
    return true;
  }
  let count = 0;
  for (const key in a) {
    const value = a[key];
    if (value === undefined || typeof value === 'function') continue;
    if (!samePlain(value, b[key], depth + 1)) return false;
    count += 1;
  }
  for (const key in b) count -= 1;
  return count === 0;
}

function copyPlain(value, depth = 0) {
  if (!value || typeof value !== 'object') return value;
  if (depth > DEEPEST) return null;
  if (Array.isArray(value)) return value.map(entry => copyPlain(entry ?? null, depth + 1));
  const out = {};
  for (const key in value) {
    if (value[key] !== undefined && typeof value[key] !== 'function') out[key] = copyPlain(value[key], depth + 1);
  }
  return out;
}

/** Tell `set` every live field of one body, unchanged until it changes.
 * With `changedOnly`, only rows assigned by this call are told. */
export function writeLiveData(rows, data, now, set, changedOnly = false) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], path = row.path;
    let value = data[path.first];
    if (path.rest !== undefined) value = value?.[path.rest];
    value ??= null;
    const old = row.sent;
    let assigned = false;
    if (!Object.is(value, old) && !(old === undefined && value === null)) {
      const moving = value !== null && old != null && typeof value === typeof old
        && (typeof value === 'object' || (typeof value === 'number' && value !== 0 && value !== 1));
      const early = moving && now - row.at >= 0 && now - row.at < STEADY_S;
      if (!early) {
        if (typeof value !== 'object' || !samePlain(value, old)) { row.sent = copyPlain(value); assigned = true; }
        row.at = now;
      }
    }
    if (row.sent !== undefined && (!changedOnly || assigned)) set(path.key, row.sent);
  }
}

// A gun's clock runs down on every step, so the page is given the moment it is ready instead. Guns that are ready again
// at once are left out: nobody can see or hear their pause.
const SLOW_GUN_S = 0.3, SAME_CLOCK_S = 0.02, HEAT_STEPS = 20;
const mountsSent = new WeakMap();

/**
 * The player's fit. A refit, an upgrade or a new load in the hold replaces these lists, so a new list is what is looked
 * for; what a gun's own clock and heat do in between goes in the mounts. The marks on his hull (scars, kills, patches) are
 * replaced whole in the same way.
 */
const fitSent = new WeakMap();

export function writePlayerFit(data, set) {
  for (const [key, list] of [[STATS, data.derived], [FITTINGS, data.fittings], [GUNS, data.weapons], [HULL_STORY, data.livingHull]]) {
    if (!list || typeof list !== 'object') continue;
    if (!fitSent.has(list)) {
      const copy = copyPlain(list);
      if (key === GUNS) for (const gun of copy) for (const name in gun) if (name[0] === '_') delete gun[name];
      fitSent.set(list, copy);
    }
    set(key, fitSent.get(list));
  }
}

/** The player's guns: [ready at, seconds between shots, heat, locked until] for each. */
export function writeMounts(weapons, now, heatMaxOf, set) {
  if (!Array.isArray(weapons) || !Number.isFinite(now)) return;
  const old = mountsSent.get(weapons);
  const next = weapons.map((w, i) => {
    if (!w) return null;
    const before = old?.[i];
    let ready = w._cooldown > 0 && (w._cooldown > SLOW_GUN_S || w._shotInterval > SLOW_GUN_S || before?.[0] > now)
      ? now + w._cooldown : 0;
    if (ready && Math.abs(ready - before?.[0]) < SAME_CLOCK_S) ready = before[0];
    if (!ready && before?.[0] <= now) ready = before[0]; // it ran out by itself; the page knows
    const max = heatMaxOf(w) || 100;
    const heat = w._heat > 0 ? Math.floor(Math.min(1, w._heat / max) * HEAT_STEPS) / HEAT_STEPS * max : 0;
    return [ready, w._shotInterval > SLOW_GUN_S ? w._shotInterval : 0, heat, w._lockUntil > now ? w._lockUntil : 0];
  });
  if (!old || !samePlain(next, old)) mountsSent.set(weapons, next);
  set(MOUNTS, mountsSent.get(weapons));
}

// Three things the pilot's flight frame knows and the page shows: the orbit it is holding, speed earned from a swing,
// and how far up a run-up it is (in steps, so the row is not sent every tick).
const BUILD_STEP = 0.04;
// The orbit's radius is not sent: the page has both ends of the line and measures it.
const flightSent = new WeakMap();

export function writePlayerFlight(e, set) {
  const frame = e._flightFrame, orbit = frame?.orbitAssist?.active === true ? frame.orbitAssist : null;
  const earned = frame?.governor?.physicsEarned === true;
  const buildUp = Math.round((frame?.buildUp || 0) / BUILD_STEP) * BUILD_STEP;
  let row = flightSent.get(e);
  if (!row && !orbit && !earned && !buildUp) return;
  if (!row) flightSent.set(e, row = { sent: null });
  const old = row.sent;
  if (!old || old.earned !== earned || old.buildUp !== buildUp || !!old.orbit !== !!orbit || (orbit && old.orbit.direction !== orbit.direction)) {
    row.sent = { earned, buildUp, orbit: orbit && { active: true, direction: orbit.direction ?? null, reason: orbit.reason ?? null } };
  }
  set(FLIGHT, row.sent);
}

/** Page side: put one sent field into the page's copy of the body. */
export function foldLiveData(row, key, value) {
  if (key === FLIGHT) {
    const frame = row._flightFrame ??= {};
    frame.orbitAssist = value?.orbit ?? null;
    frame.governor = { physicsEarned: value?.earned === true };
    frame.buildUp = value?.buildUp || 0;
    return;
  }
  const data = row.data;
  if (!data) return;
  if (key === MOUNTS) {
    if (!Array.isArray(value) || !Array.isArray(data.weapons)) return;
    for (let i = 0; i < value.length; i++) {
      const mount = data.weapons[i], sent = value[i];
      if (!mount || !sent) continue;
      [mount._readyAt, mount._shotInterval, mount._heat, mount._lockUntil] = sent;
    }
    return;
  }
  const dot = key.indexOf('.', 1);
  const first = dot < 0 ? key.slice(1) : key.slice(1, dot);
  if (dot < 0) {
    if (value === null) delete data[first];
    else data[first] = value;
    return;
  }
  const rest = key.slice(dot + 1);
  if (value === null) {
    if (data[first]) delete data[first][rest];
  } else if (data[first] && typeof data[first] === 'object') data[first][rest] = value;
  else data[first] = { [rest]: value };
}
