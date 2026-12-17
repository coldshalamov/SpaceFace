// A01-05 — the Forge and the Taps: run-long player modifiers bought on the Foundry floor
// (arena helios_core, Lane 2).
//
// 12_SWARM_THE_PIT: the Forge upgrades the gun you hold once per run; the two Taps vend
// sideways trades — every mod gives something and takes something you can feel within a
// lap. 11_THE_ARMORY §2 names the six hero Forged forms; A01-05 ships the Concussion
// Cannon's (Wrecking Ball) and leaves a `form: null` row for each of the other five so
// later packets only fill in the bespoke half.
//
// Ownership is a run ledger row (`swarm_forge` / `swarm_tap` in run.modifiers, appended
// through run:modifierRecordRequested — the same receipt the armory writes). Nothing here
// mutates fitted gear: every trade multiplies an existing stat at a read site, and a mod
// outlives the room that sold it but never the run.
//
// `volatile_wake` and `second_reel` are deliberately absent — they are later packets.

export const SWARM_FORGE_PRICE = 3500;
export const SWARM_FORGE_DMG_MULT = 1.4;
export const SWARM_FORGE_IMPULSE_MULT = 1.35;
export const SWARM_FORGE_LABEL = `THE FORGE · ${SWARM_FORGE_PRICE}`;
export const SWARM_FORGE_RECORD_KIND = 'swarm_forge';

export const SWARM_TAP_RECORD_KIND = 'swarm_tap';
/** Price by purchase number (1..4); a fifth buy is refused outright. */
export const SWARM_TAP_PRICES = Object.freeze([900, 1400, 2000, 2800]);
export const SWARM_TAP_MAX_PURCHASES = SWARM_TAP_PRICES.length;

/**
 * The ten taps. `give`/`take` are the numbers a read site multiplies; absent keys mean
 * the mod leaves that stat alone. `magnetPickupRange`/`mineMagnetRange`/`hotCoreBurnPerS`
 * are ranges and a rate rather than multipliers — their sites read them raw.
 */
export const SWARM_TAP_MODS = Object.freeze([
  Object.freeze({
    id: 'overbore', name: 'Overbore', plainName: 'Heavy Knock', icon: '◉',
    shortText: '2× knockback, slower fire',
    text: 'knockback ×2.0, fire rate ×0.5',
    give: { knockMult: 2.0 }, take: { rofMult: 0.5 },
  }),
  Object.freeze({
    id: 'hair_trigger', name: 'Hair Trigger', plainName: 'Rapid Fire', icon: '✚',
    shortText: '2× fire rate, hotter guns',
    text: 'fire rate ×2.0, knockback ×0.7, heat gain ×1.5',
    give: { rofMult: 2.0 }, take: { knockMult: 0.7, heatMult: 1.5 },
  }),
  Object.freeze({
    id: 'long_reel', name: 'Long Reel', plainName: 'Long Line', icon: '⌁',
    shortText: 'Longer Line, slower reel',
    text: 'Line max length ×1.5, reel speed ×0.7',
    give: { tetherLenMult: 1.5 }, take: { reelRateMult: 0.7 },
  }),
  Object.freeze({
    id: 'hot_core', name: 'Hot Core', plainName: 'Hot Booster', icon: '☀',
    shortText: '2× boost time, burns hull at top speed',
    text: 'boost duration ×2, boost drain ×0.5; burns 2 hull/s at top speed',
    give: { boostDurMult: 2.0, boostDrainMult: 0.5 },
    take: { hotCoreBurnPerS: 2 },
  }),
  Object.freeze({
    id: 'ballast', name: 'Ballast', plainName: 'Heavy Hull', icon: '▣',
    shortText: 'Heavier mass, slower turns',
    text: 'player mass ×1.6, turn rate ×0.75',
    give: { massMult: 1.6 }, take: { turnMult: 0.75 },
  }),
  Object.freeze({
    id: 'stripped', name: 'Stripped', plainName: 'Light Frame', icon: '▢',
    shortText: 'Faster turns & speed, lighter hull',
    text: 'acceleration and turn rate ×1.25, mass ×0.65',
    give: { accelMult: 1.25, turnMult: 1.25 }, take: { massMult: 0.65 },
  }),
  Object.freeze({
    id: 'magnet_hull', name: 'Magnet Hull', plainName: 'Magnet Hull', icon: '◍',
    shortText: 'Pulls nearby scrap and enemy mines',
    text: 'pickups within 260 m drift to you; enemy mines within 260 m do too',
    give: { magnetPickupRange: 260 }, take: { mineMagnetRange: 260 },
  }),
  Object.freeze({
    id: 'glass_cannon', name: 'Glass Cannon', plainName: 'Glass Cannon', icon: '◇',
    shortText: 'Harder knockback, half max hull',
    text: 'knockback ×1.4, max hull ×0.5',
    give: { knockMult: 1.4 }, take: { hullMaxMult: 0.5 },
  }),
  Object.freeze({
    id: 'bumper_rails', name: 'Bumper Rails', plainName: 'Ram Rails', icon: '▤',
    shortText: '2× ram damage, lower top speed',
    text: 'ram damage dealt ×2 and taken ×0.5, top speed ×0.85',
    give: { ramDealtMult: 2.0, ramTakenMult: 0.5 }, take: { topSpeedMult: 0.85 },
  }),
  Object.freeze({
    id: 'wide_bore', name: 'Wide Bore', plainName: 'Wide Powers', icon: '◎',
    shortText: 'Wider powers, slower cooldown',
    text: 'power radius ×1.4, power cooldowns ×1.35',
    give: { powerRadiusMult: 1.4 }, take: { powerCdMult: 1.35 },
  }),
]);

const TAP_BY_ID = new Map(SWARM_TAP_MODS.map((mod) => [mod.id, mod]));
export function swarmTapModById(id) {
  return TAP_BY_ID.get(id) || null;
}

/**
 * 11_THE_ARMORY §2 hero forms. `match` is a defId substring so S and M variants of the
 * same gun land on the same forge line. `form` is the bespoke forged name; `pierce` is
 * the mod_piercing_core rank the forged slug carries. The five null rows are the
 * reservation for later packets — those guns take the ordinary Forged form today.
 */
export const SWARM_FORGE_HERO_FORMS = Object.freeze([
  // W1: each hero form now carries its bespoke deterministic trait set — consumed in
  // weapons.js (mechanics), render/weapons/recipes.js (look) and audioSystem.js (voice).
  Object.freeze({ match: 'concussion_cannon', form: 'Wrecking Ball', pierce: 2, impulseMult: 1.55, forgedStyle: 'wrecking_ball' }),
  Object.freeze({ match: 'bank_stream', form: 'Pinball', pierce: 0, extraBounces: 2, forgedStyle: 'pinball' }),
  Object.freeze({ match: 'railgun', form: 'Skewer', pierce: 3, speedMult: 1.25, forgedStyle: 'skewer' }),
  Object.freeze({ match: 'heavy_beam', form: 'Sunlance', pierce: 0, beamWidthMult: 1.35, shieldBurnBonus: 0.25, forgedStyle: 'sunlance' }),
  Object.freeze({ match: 'disc_launcher', form: 'Ricochet Saw', pierce: 1, extraBounces: 2, forgedStyle: 'ricochet_saw' }),
  Object.freeze({ match: 'singularity_mortar', form: 'Event Horizon', pierce: 0, fieldRadiusMult: 1.3, forgedStyle: 'event_horizon' }),
]);

export function swarmForgeHeroRow(defId) {
  const id = String(defId || '');
  return SWARM_FORGE_HERO_FORMS.find((row) => id.includes(row.match)) || null;
}

/** The name the forged gun reads as: a hero form where one exists, else Forged <name>. */
export function swarmForgeFormName(defId, weaponName) {
  const hero = swarmForgeHeroRow(defId);
  if (hero && typeof hero.form === 'string' && hero.form) return hero.form;
  return `Forged ${weaponName || 'Weapon'}`;
}

/** The pierce rank a forged gun carries into its attack spec (0 when unforged/ordinary). */
export function swarmForgePierceRank(defId) {
  const hero = swarmForgeHeroRow(defId);
  return hero && Number.isInteger(hero.pierce) ? hero.pierce : 0;
}

/**
 * W1: the bespoke forged trait set for a hero form (impulse/speed/bounce/width/field scaling
 * plus the presentation `forgedStyle` key), or null when the gun has no hero form. Pure read.
 */
export function swarmForgeTraits(defId) {
  const hero = swarmForgeHeroRow(defId);
  if (!hero) return null;
  return {
    forgedStyle: hero.forgedStyle || null,
    impulseMult: Number.isFinite(hero.impulseMult) ? hero.impulseMult : 1,
    speedMult: Number.isFinite(hero.speedMult) ? hero.speedMult : 1,
    extraBounces: Number.isInteger(hero.extraBounces) ? hero.extraBounces : 0,
    beamWidthMult: Number.isFinite(hero.beamWidthMult) ? hero.beamWidthMult : 1,
    shieldBurnBonus: Number.isFinite(hero.shieldBurnBonus) ? hero.shieldBurnBonus : 0,
    fieldRadiusMult: Number.isFinite(hero.fieldRadiusMult) ? hero.fieldRadiusMult : 1,
  };
}

/** A pad's price line: the current step's offer and what it charges, in plain words. */
export function swarmTapLabel(mod, price) {
  if (!mod) return 'MODS SOLD OUT';
  const title = String(mod.plainName || mod.name || 'Mod').toUpperCase();
  return `${title} · ${price}`;
}

// ── One ordered read of the Swarm modifier ledger ─────────────────────────────────────────
//
// Every consumer of a swarm_tap record derives its state here: owned bottles in purchase order,
// purchase count, remaining offers and the folded multiplier bag. The ledger array is replaced
// by runSession on each reward, so caching on its identity cannot go stale; an appended or
// removed record is seen on the next read.

export const SWARM_MOD_MULT_KEYS = Object.freeze([
  'knockMult', 'rofMult', 'heatMult', 'tetherLenMult', 'reelRateMult',
  'boostDurMult', 'boostDrainMult', 'massMult', 'accelMult', 'turnMult',
  'hullMaxMult', 'ramDealtMult', 'ramTakenMult', 'topSpeedMult',
  'powerRadiusMult', 'powerCdMult',
]);
export const SWARM_MOD_PEAK_KEYS = Object.freeze(['magnetPickupRange', 'mineMagnetRange', 'hotCoreBurnPerS']);

export const EMPTY_SWARM_MODS = Object.freeze({
  count: 0, ids: Object.freeze([]), forged: new Map(),
  knockMult: 1, rofMult: 1, heatMult: 1, tetherLenMult: 1, reelRateMult: 1,
  boostDurMult: 1, boostDrainMult: 1, massMult: 1, accelMult: 1, turnMult: 1,
  hullMaxMult: 1, ramDealtMult: 1, ramTakenMult: 1, topSpeedMult: 1,
  powerRadiusMult: 1, powerCdMult: 1,
  magnetPickupRange: 0, mineMagnetRange: 0, hotCoreBurnPerS: 0,
});

const EMPTY_TAP_LEDGER = Object.freeze({
  records: Object.freeze([]), definitions: Object.freeze([]), ids: Object.freeze([]),
  offerIds: new Set(), count: 0,
});
const TAP_LEDGER_CACHE = new WeakMap();

/** One ordered read of the run's swarm_tap records: purchase order, stable content ids, count. */
export function swarmTapLedger(run) {
  const ledger = run && Array.isArray(run.modifiers) ? run.modifiers : null;
  if (!ledger) return EMPTY_TAP_LEDGER;
  const cached = TAP_LEDGER_CACHE.get(run);
  if (cached && cached.ledger === ledger) return cached.value;
  const records = [];
  const definitions = [];
  const ids = [];
  const offerIds = new Set();
  let count = 0;
  for (let i = 0; i < ledger.length; i++) {
    const rec = ledger[i];
    if (!rec || typeof rec !== 'object' || rec.kind !== SWARM_TAP_RECORD_KIND) continue;
    count += 1;
    records.push(rec);
    if (typeof rec.offerId === 'string') offerIds.add(rec.offerId);
    const def = swarmTapModById(rec.offerId);
    if (!def || ids.includes(def.id)) continue;
    ids.push(def.id);
    definitions.push(def);
  }
  const value = Object.freeze({
    records: Object.freeze(records),
    definitions: Object.freeze(definitions),
    ids: Object.freeze(ids),
    offerIds,
    count,
  });
  TAP_LEDGER_CACHE.set(run, { ledger, value });
  return value;
}

/** The folded multiplier bag for a run's ledger (the read sites below consume only this). */
export function aggregateSwarmModifiers(run) {
  const agg = {
    count: 0, ids: [], forged: new Map(),
    knockMult: 1, rofMult: 1, heatMult: 1, tetherLenMult: 1, reelRateMult: 1,
    boostDurMult: 1, boostDrainMult: 1, massMult: 1, accelMult: 1, turnMult: 1,
    hullMaxMult: 1, ramDealtMult: 1, ramTakenMult: 1, topSpeedMult: 1,
    powerRadiusMult: 1, powerCdMult: 1,
    magnetPickupRange: 0, mineMagnetRange: 0, hotCoreBurnPerS: 0,
  };
  const ledger = run && Array.isArray(run.modifiers) ? run.modifiers : [];
  const taps = swarmTapLedger(run);
  for (const def of taps.definitions) {
    agg.ids.push(def.id);
    agg.count = agg.ids.length;
    for (const side of [def.give, def.take]) {
      for (const [key, value] of Object.entries(side || {})) {
        if (!Number.isFinite(value)) continue;
        if (SWARM_MOD_PEAK_KEYS.includes(key)) agg[key] = Math.max(agg[key], value);
        else if (SWARM_MOD_MULT_KEYS.includes(key)) agg[key] *= value;
      }
    }
  }
  for (const rec of ledger) {
    if (!rec || typeof rec !== 'object'
      || rec.kind !== SWARM_FORGE_RECORD_KIND || typeof rec.defId !== 'string') continue;
    agg.forged.set(rec.defId, {
      form: typeof rec.form === 'string' && rec.form ? rec.form : swarmForgeFormName(rec.defId, null),
      pierce: swarmForgePierceRank(rec.defId),
      dmgMult: SWARM_FORGE_DMG_MULT,
      impulseMult: SWARM_FORGE_IMPULSE_MULT,
    });
  }
  return Object.freeze(agg);
}

/** Owned tap definitions in purchase order (stable content ids, no duplicates). */
export function swarmOwnedTapModDefinitions(run) {
  return swarmTapLedger(run).definitions;
}

/** Tap count on the run ledger, including any malformed-but-typed record the till sold. */
export function swarmTapPurchaseCount(run) {
  return swarmTapLedger(run).count;
}

/** Taps the run has not bought yet, in catalog order (excluding the caller's ids). */
export function swarmAvailableTapMods(run, excludeIds = []) {
  const owned = swarmTapLedger(run).offerIds;
  const excluded = new Set(excludeIds);
  return SWARM_TAP_MODS.filter((mod) => !owned.has(mod.id) && !excluded.has(mod.id));
}
