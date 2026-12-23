// Rope-detachable boss armor plates (build_map row 448).
//
// A capital boss carries three great plates — prow, port, starboard. While a plate is intact
// its arc shrugs hits (0.55x); once the player has worried it off with the Massline the bare
// hull underneath is a weak point (1.65x), and the plate itself is a real dynamic body in the
// room — stamped as player-thrown so it lands back on the boss as a weapon.
//
// Pure: no Three.js, no DOM, no Math.random, no wall clock. Fail-closed everywhere: no plates
// initialized, no effect — non-bosses and the 47-A replay never know this file exists.

const DEG = Math.PI / 180;

export const BOSS_PLATE_ARMORED_MULT = 0.55;
export const BOSS_PLATE_EXPOSED_MULT = 1.65;
export const BOSS_PLATE_TEAR_HEAD_BONUS = 1.5;
export const BOSS_PLATE_TEAR_HEADS = Object.freeze(['breaker', 'barb', 'harpoon']);

function clampNum(value, lo, hi) {
  const n = Number(value);
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

function bossMassOf(boss) {
  const mass = boss && (boss.mass || (boss.physicsBody && boss.physicsBody.mass));
  return Number.isFinite(mass) && mass > 0 ? mass : 400;
}

function isCapitalBossEntity(entity) {
  if (!entity || typeof entity !== 'object') return false;
  const data = entity.data && typeof entity.data === 'object' ? entity.data : null;
  return !!(entity.isCapitalBoss === true
    || (data && (data.isCapitalBoss === true || data.capitalBossId != null || data.boss?.scoreId != null)));
}

/**
 * Initialize `entity.data.armorPlates` deterministically. Idempotent: existing plates are
 * returned untouched, so a restore or a second call never resets tear progress.
 * `bossDef` may carry `prowSurface.arcDeg` — the Mirrorjaw's authored mirror prow is exactly
 * that wide, and the plate protecting it should match.
 */
export function initBossArmorPlates(entity, bossDef) {
  if (!entity || typeof entity !== 'object') return null;
  const data = (entity.data = entity.data && typeof entity.data === 'object' ? entity.data : {});
  if (Array.isArray(data.armorPlates) && data.armorPlates.length > 0) return data.armorPlates;
  if (!isCapitalBossEntity(entity)) return null;
  const mass = bossMassOf(entity);
  const tearThreshold = clampNum(Math.round(mass * 0.45), 140, 420);
  const authoredArc = bossDef && bossDef.prowSurface && Number.isFinite(Number(bossDef.prowSurface.arcDeg))
    ? clampNum(Number(bossDef.prowSurface.arcDeg), 20, 170)
    : 110;
  const prowHalf = authoredArc / 2;
  // Prow covers [-half, +half] around the nose (+X local). Port and starboard split the rest.
  const sideSpan = (360 - authoredArc) / 2;
  const portCenter = prowHalf + sideSpan / 2;
  const starboardCenter = -(prowHalf + sideSpan / 2);
  data.armorPlates = [
    makePlate('prow', 0, prowHalf, tearThreshold),
    makePlate('port', portCenter, sideSpan / 2, tearThreshold),
    makePlate('starboard', starboardCenter, sideSpan / 2, tearThreshold),
  ];
  return data.armorPlates;
}

function makePlate(id, arcCenterDeg, arcHalfDeg, tearThreshold) {
  return {
    id,
    arcCenterDeg,
    arcHalfDeg,
    tearThreshold,
    tearProgress: 0,
    intact: true,
    detachedEntityId: null,
  };
}

/** Smallest signed angular difference a - b, in degrees, in [-180, 180]. */
function angleDiffDeg(a, b) {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/**
 * Which plate (if any) covers a hit arriving from `impactOrigin` — same local convention as
 * resolveDirectionalArmor / bossSurface: +X is the nose, the bearing is measured from the
 * boss centre toward the contact.
 */
export function bossPlateAtHit(entity, impactOrigin) {
  const plates = entity && entity.data && entity.data.armorPlates;
  if (!Array.isArray(plates) || plates.length === 0) return null;
  const pos = entity.pos;
  const from = impactOrigin && Number.isFinite(impactOrigin.x) && Number.isFinite(impactOrigin.z)
    ? impactOrigin : null;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z) || !from) return null;
  const dx = from.x - pos.x;
  const dz = from.z - pos.z;
  if (!(Math.hypot(dx, dz) > 1e-9)) return null;
  const facing = Number(entity.rot) || 0;
  const bearingDeg = (Math.atan2(dz, dx) - facing) / DEG;
  for (const plate of plates) {
    if (!plate || typeof plate !== 'object') continue;
    if (Math.abs(angleDiffDeg(bearingDeg, plate.arcCenterDeg)) <= plate.arcHalfDeg) return plate;
  }
  return null;
}

/**
 * Pure damage multiplier lookup for one hit. Returns null when the target carries no plates
 * or the contact geometry is degenerate — the router then changes nothing.
 */
export function resolveBossPlateDamageMod(entity, impactOrigin) {
  const plate = bossPlateAtHit(entity, impactOrigin);
  if (!plate) return null;
  if (plate.intact === true) return { plateId: plate.id, state: 'armored', mult: BOSS_PLATE_ARMORED_MULT };
  return { plateId: plate.id, state: 'exposed', mult: BOSS_PLATE_EXPOSED_MULT };
}

function playerAttachmentToBoss(state, boss) {
  const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!byId || typeof byId !== 'object') return null;
  const playerId = state.playerId;
  for (const key of Object.keys(byId)) {
    const att = byId[key];
    if (!att || att.targetId !== boss.id || (att.state && att.state !== 'active')) continue;
    if (att.ownerId === playerId || String(att.ownerId) === String(playerId)) return att;
  }
  return null;
}

function lineClassMultiplier(state) {
  const cls = Number(state && state.lineProgression && state.lineProgression.classIndex);
  if (!Number.isFinite(cls) || cls < 1) return 1;
  const TABLE = { 1: 1.0, 2: 1.35, 3: 1.8, 4: 2.4, 5: 3.2, 6: 4.3, 7: 5.8, 8: 8.0 };
  return TABLE[Math.min(8, Math.floor(cls))] || 1;
}

function headMultiplier(state, tetherMeta) {
  const headId = (tetherMeta && tetherMeta.headId)
    || (state && state.player && state.player.lineHeadId)
    || null;
  if (headId && BOSS_PLATE_TEAR_HEADS.includes(headId)) return BOSS_PLATE_TEAR_HEAD_BONUS;
  return 1;
}

/**
 * Accumulate tear on the plate the player is pulling against. Called per fixed step while a
 * live player Massline attachment has `targetId === boss.id`; may also be called in bursts
 * from whip/release receipts (`tetherMeta.burst` carrying an extra one-shot pull).
 *
 * Pull speed: the actual separation rate along the boss→player line plus any reel-in input,
 * scaled by Line Class and a Breaker/Barb/Harpoon head bonus. Deterministic on simTime and
 * entity velocities only.
 *
 * Return a tear proposal. Only the batch settlement may uncover the prow.
 */
export function accumulateBossPlateTear(state, boss, dt, tetherMeta) {
  if (!state || !boss || !boss.pos) return null;
  const plates = boss.data && boss.data.armorPlates;
  if (!Array.isArray(plates) || plates.length === 0) return null;
  const att = playerAttachmentToBoss(state, boss);
  if (!att && !(tetherMeta && tetherMeta.burst > 0)) return null;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const anchor = (player && player.pos) || (tetherMeta && tetherMeta.anchor) || null;
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.z)) return null;

  // The intact plate nearest the pull direction takes the strain.
  const pullDeg = Math.atan2(anchor.z - boss.pos.z, anchor.x - boss.pos.x) / DEG;
  const facingDeg = (Number(boss.rot) || 0) / DEG;
  const lug = att?.targetAnchorLocal;
  const localDeg = lug && Math.hypot(lug.x, lug.z) > 1e-6
    ? Math.atan2(lug.z, lug.x) / DEG : pullDeg - facingDeg;
  let plate = null;
  let best = Infinity;
  for (const candidate of plates) {
    if (!candidate || candidate.intact !== true) continue;
    const d = Math.abs(angleDiffDeg(localDeg, candidate.arcCenterDeg));
    if (d < best) { best = d; plate = candidate; }
  }
  if (!plate) return null;

  // Separation speed along the pull line, plus reel input, plus optional burst.
  const bossVel = boss.vel && Number.isFinite(boss.vel.x) ? boss.vel : { x: 0, z: 0 };
  const playerVel = player && player.vel && Number.isFinite(player.vel.x) ? player.vel : { x: 0, z: 0 };
  const dirX = anchor.x - boss.pos.x;
  const dirZ = anchor.z - boss.pos.z;
  const len = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / len;
  const nz = dirZ / len;
  const sepSpeed = Math.max(0, (playerVel.x - bossVel.x) * nx + (playerVel.z - bossVel.z) * nz);
  const reelIn = tetherMeta && Number.isFinite(tetherMeta.reelInSpeed) ? Math.max(0, tetherMeta.reelInSpeed) : 0;
  const burst = tetherMeta && Number.isFinite(tetherMeta.burst) ? Math.max(0, tetherMeta.burst) : 0;
  const stepS = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const pull = (sepSpeed + reelIn) * stepS * lineClassMultiplier(state) * headMultiplier(state, tetherMeta) + burst;
  if (!(pull > 0)) return null;
  plate.tearProgress = (Number(plate.tearProgress) || 0) + pull;

  if (plate.tearProgress < plate.tearThreshold) return null;
  const now = Number(state.simTime) || 0;
  const mass = bossMassOf(boss);
  const spawnSpec = {
    type: 'debris',
    pos: {
      x: boss.pos.x + Math.cos(plate.arcCenterDeg * DEG + (Number(boss.rot) || 0)) * ((boss.radius || 30) + 14),
      z: boss.pos.z + Math.sin(plate.arcCenterDeg * DEG + (Number(boss.rot) || 0)) * ((boss.radius || 30) + 14),
    },
    vel: {
      x: bossVel.x + nx * 26,
      z: bossVel.z + nz * 26,
    },
    mass: clampNum(mass * 0.14, 45, 110),
    radius: 11,
    hull: 240,
    collides: true,
    data: {
      detachedBossPlate: true, combatProfileId: 'combat_profile_tether_anchor',
      bossEntityId: boss.id,
      plateId: plate.id,
      impactDamageScale: 1.85,
      thrownByPlayerUntil: now + 4,
      lastThrowerId: state.playerId,
      tetherable: true,
      masslineTetherable: true,
      scanLabel: 'TORN ARMOR PLATE',
    },
  };
  return { plate, spawnSpec, attachment: att, commit(entity) {
    plate.intact = false;
    plate.detachedEntityId = entity.id;
    if (plate.id === 'prow') boss.data._prowWindowOpen = true;
  } };
}
