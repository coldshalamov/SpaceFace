// Offsets in seconds from contact. Sparks, tumble and the hero stop answer the contact itself.
// A ship, drone, freighter or the player first holds its drawn hull for KILL_HOLD_S
// (render/feel.js) and then breaks; the fireball offsets below time everything else.
// Flash, fireball and kill voice always share one moment (vfx._fireKillBeat).
export const IMPACT_CHAIN = Object.freeze({
  contactS: 0,
  flashEndS: 2 / 60,
  scorePopS: 0.04,
  wordS: 0.06,
  fireball: Object.freeze({
    small: Object.freeze({ offsetS: 0 }),
    ordinary: Object.freeze({ offsetS: 0.04 }),
    heavy: Object.freeze({ offsetS: 0.08 }),
    capital: Object.freeze({ offsetS: 0.12 }),
  }),
  reducedFlashEndS: 0.12,
  wordEndS: 0.86,
});
export const KILL_BEAT_RECIPES = IMPACT_CHAIN.fireball;
// A lost ship is seen to blow up before a report covers it: world seconds from the death to Run
// Over or the ship-loss screen, with four seconds of ticks behind it should that clock stall.
export const RESULTS_DEATH_DELAY_S = 0.6;
export const RESULTS_DEATH_DELAY_TICKS = 240;
export function killBeatRecipe(classId) {
  return KILL_BEAT_RECIPES[classId] || KILL_BEAT_RECIPES.ordinary;
}
// Death presentation — mass + cause already on the kill receipt / live body, mapped onto the
// three explosion-pool class ids. A light dies small and fast, a heavy dies large and slow.
// Seams from src/data/ships.js (scout 16 … capital 600): light <30, medium 30–79, heavy 80–199,
// capital ≥200. Existing capital deaths (flag / radius≥55 / class name) never downgrade.
export const DEATH_MASS_TIER_THRESHOLDS = Object.freeze({
  lightMaxExclusive: 30,
  mediumMaxExclusive: 80,
  heavyMaxExclusive: 200,
});

export const DEATH_TIER_RADIUS_SCALE = Object.freeze({
  light: 0.85,
  medium: 1,
  heavy: 1.45,
  capital: 1.9,
});

export const DEATH_TIER_CLASS_ID = Object.freeze({
  light: 'small',
  medium: 'ordinary',
  heavy: 'heavy',
  capital: 'capital',
});

const DEATH_EXPLOSION_CLASS_IDS = Object.freeze(['small', 'ordinary', 'heavy', 'capital']);
const DEATH_CAPITAL_CLASS_RE = /capital|flagship|cruiser|gunship|battleship|dread/i;
const DEATH_DIRECTION_EPS = 1e-8;
const DEATH_DEFAULT_MASS = 48;
const DEATH_DEFAULT_RADIUS = 6;
const DEATH_RADIUS_FLOOR = 2;
// ships.js scout (Wasp) is mass 16 on collisionRadius 14. Entity radius tracks that footprint,
// so missing mass estimates as radius * (16/14). Capital never comes from this estimate alone.
const DEATH_MASS_PER_RADIUS = 16 / 14;

function finiteDeathNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
}

export function isCapitalDeathVictim(victim) {
  if (!victim) return false;
  if (victim.capital) return true;
  if ((Number(victim.radius) || 0) >= 55) return true;
  const cls = String(victim.victimClass || victim.type || '').toLowerCase();
  return DEATH_CAPITAL_CLASS_RE.test(cls);
}

function deathTierFromMass(mass) {
  if (mass < DEATH_MASS_TIER_THRESHOLDS.lightMaxExclusive) return 'light';
  if (mass < DEATH_MASS_TIER_THRESHOLDS.mediumMaxExclusive) return 'medium';
  if (mass < DEATH_MASS_TIER_THRESHOLDS.heavyMaxExclusive) return 'heavy';
  return 'capital';
}

function estimateDeathMassFromRadius(radius) {
  const r = finiteDeathNumber(radius);
  if (!(r > 0)) return DEATH_DEFAULT_MASS;
  return r * DEATH_MASS_PER_RADIUS;
}

function presentationCause(presentation) {
  const cause = presentation && presentation.cause;
  return typeof cause === 'string' && cause ? cause : 'generic';
}

function isUsableDeathVector(value) {
  if (!value || typeof value !== 'object') return false;
  const x = value.x;
  const z = value.z;
  return Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z) > DEATH_DIRECTION_EPS;
}

function deathPresentationIsDirectional(presentation) {
  if (!presentation || typeof presentation !== 'object') return false;
  return isUsableDeathVector(presentation.direction) || isUsableDeathVector(presentation.normal);
}

export function resolveDeathPresentationClass(victim) {
  const src = victim && typeof victim === 'object' ? victim : {};
  const massValue = finiteDeathNumber(src.mass);
  const radiusValue = finiteDeathNumber(src.radius);
  const mass = Number.isFinite(massValue) ? massValue : estimateDeathMassFromRadius(radiusValue);
  let tier = deathTierFromMass(mass);
  if (isCapitalDeathVictim(src)) tier = 'capital';
  const classId = DEATH_TIER_CLASS_ID[tier];
  const presentation = src.presentation && typeof src.presentation === 'object'
    ? src.presentation
    : null;
  return Object.freeze({
    classId: DEATH_EXPLOSION_CLASS_IDS.includes(classId) ? classId : 'ordinary',
    tier,
    mass,
    cause: presentationCause(presentation),
    directional: deathPresentationIsDirectional(presentation),
  });
}

export function scaleDeathExplosionRadius(radius, tier) {
  const scale = DEATH_TIER_RADIUS_SCALE[tier] || DEATH_TIER_RADIUS_SCALE.medium;
  const base = finiteDeathNumber(radius);
  const raw = Number.isFinite(base) && base > 0 ? base : DEATH_DEFAULT_RADIUS;
  return Math.max(DEATH_RADIUS_FLOOR, raw * scale);
}

/**
 * The one decision for how a kill presents: reads the kill receipt `p` and the live body (if any),
 * returns the resolved death class. Picture and sound both call this, so they share class + offset.
 */
export function resolveKillBeat(p, live, fallback = null) {
  const victim = {
    mass: Number.isFinite(p?.mass) ? p.mass : live?.mass ?? fallback?.mass,
    radius: Number.isFinite(p?.radius) ? p.radius : live?.radius ?? fallback?.radius,
    capital: p?.capital ?? !!live?.capital,
    victimClass: (p && p.victimClass)
      || (live && live.victimClass)
      || (live && live.data && live.data.shipClass)
      || null,
    type: (p && p.type) || (live && live.type) || null,
    presentation: p && p.presentation,
  };
  const death = resolveDeathPresentationClass(victim);
  return { death, victim, recipe: killBeatRecipe(death.classId) };
}
