// THE WEIGHT — Line progression, provenance, and the Line-head catalog.
// Data only: systems decide the physical outcome; these rows name stable ids, marks,
// and the one behaviour each stamped history is allowed to change.

export const LINE_CLASSES = Object.freeze([
  Object.freeze({ index: 1, label: 'I', fullControlMassT: 20, unlockTonnageT: 0, hardware: Object.freeze({ winch: 'light_spool', cableWidth: 1, anchorPads: 1, cableColor: '#7bd7ff' }) }),
  Object.freeze({ index: 2, label: 'II', fullControlMassT: 100, unlockTonnageT: 2_000, hardware: Object.freeze({ winch: 'twin_spool', cableWidth: 1.15, anchorPads: 2, cableColor: '#78d8c8' }) }),
  Object.freeze({ index: 3, label: 'III', fullControlMassT: 400, unlockTonnageT: 15_000, hardware: Object.freeze({ winch: 'drum_winch', cableWidth: 1.3, anchorPads: 2, cableColor: '#9be47a' }) }),
  Object.freeze({ index: 4, label: 'IV', fullControlMassT: 2_000, unlockTonnageT: 80_000, hardware: Object.freeze({ winch: 'slate_rebuild', cableWidth: 1.5, anchorPads: 3, cableColor: '#e4cf72' }) }),
  Object.freeze({ index: 5, label: 'V', fullControlMassT: 10_000, unlockTonnageT: 400_000, hardware: Object.freeze({ winch: 'shepherd_drum', cableWidth: 1.75, anchorPads: 3, cableColor: '#f0a85e' }) }),
  Object.freeze({ index: 6, label: 'VI', fullControlMassT: 40_000, unlockTonnageT: 1_500_000, hardware: Object.freeze({ winch: 'holdfast_drum', cableWidth: 2, anchorPads: 4, cableColor: '#f0785f' }) }),
  Object.freeze({ index: 7, label: 'VII', fullControlMassT: 100_000, unlockTonnageT: 6_000_000, hardware: Object.freeze({ winch: 'measure_drum', cableWidth: 2.25, anchorPads: 4, cableColor: '#d678ff' }) }),
  // VIII is the authored end of the ladder: the Maw is the answer when a save asks what the Line can hold.
  // Keep it finite so comparisons, JSON saves and render shaders never see Infinity.
  Object.freeze({ index: 8, label: 'VIII', fullControlMassT: 1_000_000, unlockTonnageT: 10_000_000, hardware: Object.freeze({ winch: 'the_line', cableWidth: 2.5, anchorPads: 5, cableColor: '#ffffff' }) }),
]);

// OVH-07 / 03_COMBAT §2.2 — the rope's physical budget scales with Line Class. Class I is the
// historical proven envelope (mult 1.0) so 47-A and every existing snap test is untouched.
export const LINE_CLASS_BUDGET_MULT = Object.freeze({ 1: 1.0, 2: 1.35, 3: 1.8, 4: 2.4, 5: 3.2, 6: 4.3, 7: 5.8, 8: 8.0 });

export function lineClassBudgetMultiplier(classIndex) {
  const idx = Math.max(1, Math.min(8, Math.floor(Number(classIndex) || 1)));
  return LINE_CLASS_BUDGET_MULT[idx] || 1.0;
}

export const LINE_CLASS_BY_INDEX = Object.freeze(Object.fromEntries(
  LINE_CLASSES.map((row) => [row.index, row]),
));

// Design doc 17 §1 — what each class-up means in player words. `name` is the class's own name
// (the plate title renders it in capitals; index 8 keeps "THE MASSLINE"), `hold` the new mass the
// line can take, `move` the verb the class adds. Keyed by class index, parallel to LINE_CLASSES.
export const LINE_CLASS_NAMES = Object.freeze({
  1: Object.freeze({ name: 'Thread', hold: 'pods, crates, Wasps, small rocks', move: 'Swing — latch and arc' }),
  2: Object.freeze({ name: 'Cord', hold: 'fighters, medium rocks, a bus (just)', move: 'Throw — release is graded and named on screen' }),
  3: Object.freeze({ name: 'Cable', hold: 'loaded containers, Bruisers, a container string', move: 'Whip — snap the line to fling what is on it without a swing' }),
  4: Object.freeze({ name: 'Hawser', hold: 'crewed light ships, big rocks, doors', move: 'Anchor — plant yourself and hold against a pull' }),
  5: Object.freeze({ name: 'Chain', hold: 'haulers, hot plates, heavies', move: 'Drag — tow at full boost' }),
  6: Object.freeze({ name: 'Girder', hold: 'hulls off hooks, station modules', move: 'Tear — pull parts off something bigger than you' }),
  7: Object.freeze({ name: 'Span', hold: 'sections of a capital wreck', move: 'Orbit — keep a body circling you as a shield, then send it' }),
  8: Object.freeze({ name: 'the Rope', hold: 'a moonlet', move: 'Sling a moonlet' }),
});

export const PROVENANCE_TIERS = Object.freeze({
  stock: Object.freeze({ index: 0, label: 'Stock', mark: 'plain', behavior: null }),
  worked: Object.freeze({ index: 1, label: 'Worked', mark: 'copper', behavior: 'shop_tuned' }),
  named: Object.freeze({ index: 2, label: 'Named', mark: 'silver', behavior: 'maker_signature' }),
  storied: Object.freeze({ index: 3, label: 'Storied', mark: 'gold', behavior: 'history_acts' }),
  relic: Object.freeze({ index: 4, label: 'Relic', mark: 'pearl', behavior: 'rule_break' }),
  // Backordered is flavour/status layered over a real tier: the rim stays the tier's, while
  // orderText carries the original receipt. It is deliberately not tier 5/progression.
  backordered: Object.freeze({ index: -1, label: 'Backordered', mark: 'paper', behavior: 'remember_order' }),
});

// Head ids are stable sim stamps (`holder.data.lineHeadId`). `masslineHeadId` is only
// reused where the existing specialized-line owner already implements the same physical law.
export const LINE_HEADS = Object.freeze([
  Object.freeze({ id: 'head_standard', name: 'Standard Head', source: 'Hitch', rarityFloor: 'stock', behavior: 'standard', cableColor: '#7bd7ff', sentence: 'Rope, reel, swing and let go.' }),
  Object.freeze({ id: 'head_coupler', name: 'Coupler Head', source: 'Meridian', rarityFloor: 'worked', behavior: 'train', cableColor: '#e8b45f', sentence: 'Links the bodies you hold into a chain, towed on one line.' }),
  Object.freeze({ id: 'head_breaker', name: 'Breaker Head', source: 'Drift', rarityFloor: 'worked', behavior: 'split_on_slam', cableColor: '#d9d9d9', sentence: 'A slammed rock splits into throwable chunks.' }),
  Object.freeze({ id: 'head_barb', name: 'Barb Head', source: 'Reach', rarityFloor: 'worked', behavior: 'hook_ship', cableColor: '#f07f72', sentence: 'Hooks a light ship and drags it.' }),
  Object.freeze({ id: 'head_weld', name: 'Weld Head', source: 'Frontier', rarityFloor: 'worked', behavior: 'weld_on_touch', cableColor: '#ff9d5c', sentence: 'Sticks the held object where it touches.' }),
  Object.freeze({ id: 'head_hush', name: 'Hush Head', source: 'Quiet', rarityFloor: 'named', behavior: 'hide_mass', cableColor: '#8aa0a8', sentence: 'Customs scales do not register the mass you are holding.' }),
  Object.freeze({ id: 'head_override', name: 'Override Head', source: 'Vael', rarityFloor: 'named', behavior: 'fire_held_thrusters', cableColor: '#9fb7ff', sentence: 'Fires the thrusters of a held ship.' }),
  Object.freeze({ id: 'head_bell', name: 'Bell Head', source: 'Choir', rarityFloor: 'named', behavior: 'ring_on_slam', cableColor: '#d6b7ff', sentence: 'A thrown slam strips enemy shields nearby and shatters crystal.' }),
  Object.freeze({ id: 'head_spore', name: 'Spore Head', source: 'Understory', rarityFloor: 'named', behavior: 'sticky_rot', cableColor: '#8bd27a', sentence: 'Grows a sticky rot-skin on the held object.' }),
  Object.freeze({ id: 'head_index', name: 'Index Head', source: 'Archive', rarityFloor: 'storied', behavior: 'scan_provenance', cableColor: '#ffd36e', sentence: 'Hold a body on the line to read who has owned it and where it has been.' }),
  Object.freeze({ id: 'head_evidence_clamp', name: 'Evidence Clamp', source: 'Concord', rarityFloor: 'storied', behavior: 'staple_pair', cableColor: '#7ba9ff', sentence: 'Staples two objects together.' }),
  Object.freeze({ id: 'head_magnet', name: 'Magnet Head', source: 'Pitborn', rarityFloor: 'storied', behavior: 'accrete_junk', cableColor: '#f0a14f', sentence: 'Pulls nearby junk onto the held object.' }),
  Object.freeze({ id: 'head_seal', name: 'Seal Head', source: 'Helix', rarityFloor: 'relic', behavior: 'lawful_mark', cableColor: '#ff6ea8', sentence: 'Sticks a Directorate fine on an enemy; lawful ships hunt it.' }),
  Object.freeze({ id: 'head_multi_latch', name: 'Multi-latch Head', source: 'Verge', rarityFloor: 'relic', behavior: 'two_lines', masslineHeadId: 'twin_bridle', cableColor: '#ffffff', sentence: 'Two lines at once: latch two targets, and the pull tumbles both.' }),
  // Arsenal §7.3: Quantum Sympathy retires into this Relic head. It is intentionally not
  // a fifteenth shop verb: same outcome, different ownership.
  Object.freeze({ id: 'head_sympathy', name: 'Sympathy Head', source: 'Verge', rarityFloor: 'relic', behavior: 'share_momentum', cableColor: '#c9f7ff', sentence: 'Bodies you link share their motion: shove one and the other feels the kick.' }),
]);

export const LINE_HEAD_BY_ID = Object.freeze(Object.fromEntries(
  LINE_HEADS.map((head) => [head.id, head]),
));

const HEAD_PRICES = Object.freeze({
  // fh2 first purchase: the Coupler Head is priced for a new profile's wallet
  // (NEW_GAME.credits covers it outright; see LINE_HEAD_FIRST_PURCHASE_OFFERS).
  head_standard: 0, head_coupler: 4_800, head_breaker: 16_000, head_barb: 18_000,
  head_weld: 20_000, head_hush: 28_000, head_override: 32_000, head_bell: 30_000,
  head_spore: 26_000, head_index: 46_000, head_evidence_clamp: 52_000,
  head_magnet: 58_000, head_seal: 92_000, head_multi_latch: 120_000, head_sympathy: 0,
});

const HEAD_TIERS = Object.freeze({ stock: 1, worked: 2, named: 3, storied: 4, relic: 5 });

// fh2 first purchase (advisor call 2): the Coupler Head sits on Helios's shelf at
// 4,200 cr from the first dock. That leaves room for a rank-one Twin Mount in the
// starting wallet plus first-ticket pay. No Swarm progress is
// required to buy it there — or anywhere: the head below carries this station offer
// and NO lineGate. The row-489 meta row for the Coupler stays in the ledger below as
// a record (a 5-wave Swarm run still banks it and its 150 starting-rating floor);
// it simply no longer gates the purchase. Declared before LINE_HEAD_MODULES.
export const LINE_HEAD_FIRST_PURCHASE_OFFERS = Object.freeze({
  head_coupler: Object.freeze({
    station_helios: Object.freeze({ price: 4_200 }),
  }),
});

// §33 row 489 meta progression between runs. These are unlock records, not stat boosts.
// Declared before LINE_HEAD_MODULES so the module builder can stamp each gated head's
// lineGate — module-level consts evaluate in order.
export const LINE_META_UNLOCKS = Object.freeze([
  Object.freeze({ id: 'line_head_coupler', headId: 'head_coupler', kind: 'head', earn: Object.freeze({ kind: 'waves_cleared', min: 5 }), grants: Object.freeze({ heads: ['head_coupler'], startingRating: 150 }) }),
  Object.freeze({ id: 'line_head_barb', headId: 'head_barb', kind: 'head', earn: Object.freeze({ kind: 'waves_cleared', min: 8 }), grants: Object.freeze({ heads: ['head_barb'], arenas: ['reach_hook_pit'] }) }),
  Object.freeze({ id: 'line_head_breaker', headId: 'head_breaker', kind: 'head', earn: Object.freeze({ kind: 'waves_cleared', min: 10 }), grants: Object.freeze({ heads: ['head_breaker'], startingRating: 250 }) }),
  Object.freeze({ id: 'line_head_magnet', headId: 'head_magnet', kind: 'head', earn: Object.freeze({ kind: 'cull_purse', min: 4000 }), grants: Object.freeze({ heads: ['head_magnet'], arenas: ['pitborn_scrapyard'] }) }),
  Object.freeze({ id: 'line_head_multi_latch', headId: 'head_multi_latch', kind: 'head', earn: Object.freeze({ kind: 'authored_victory' }), grants: Object.freeze({ heads: ['head_multi_latch'], startingRating: 400 }) }),
]);

export const LINE_META_UNLOCK_BY_ID = Object.freeze(Object.fromEntries(
  LINE_META_UNLOCKS.map((row) => [row.id, row]),
));

// head id -> the meta-unlock row that GATEs it (ungated heads have no row).
// The Coupler's row-489 record stays earnable in the ledger, but a first-purchase
// head is never gated: excluding it here is what removes the waves_cleared gate
// from the module def the builder stamps below.
export const LINE_META_UNLOCK_FOR_HEAD = Object.freeze(Object.fromEntries(
  LINE_META_UNLOCKS
    .filter((row) => row.headId && !LINE_HEAD_FIRST_PURCHASE_OFFERS[row.headId])
    .map((row) => [row.headId, row.id]),
));

export const LINE_HEAD_MODULES = Object.freeze(LINE_HEADS.map((head) => Object.freeze({
  id: `mod_line_${head.id}`,
  name: head.name,
  slotType: 'utility',
  size: 'S',
  tier: HEAD_TIERS[head.rarityFloor] || 1,
  mass: head.rarityFloor === 'relic' ? 8 : 5,
  price: HEAD_PRICES[head.id] || 0,
  energyDraw: head.rarityFloor === 'relic' ? 8 : 4,
  purchasable: head.id !== 'head_sympathy' && (HEAD_PRICES[head.id] || 0) > 0,
  rarityFloor: head.rarityFloor,
  // fh2 first purchase: the shelf this head is stocked on from the first dock.
  // stationShopOffer (systems/ships.js) reads this at the counter.
  ...(LINE_HEAD_FIRST_PURCHASE_OFFERS[head.id] ? { shopOffers: LINE_HEAD_FIRST_PURCHASE_OFFERS[head.id] } : {}),
  // Row 489: heads earned between runs are gated at the counter until the meta
  // ledger holds their unlock row — the same posture swarmEarned gives a hull.
  // First-purchase heads are absent from LINE_META_UNLOCK_FOR_HEAD, so they
  // stamp no lineGate: Swarm progress may still record them, never required.
  ...(LINE_META_UNLOCK_FOR_HEAD[head.id] ? { lineGate: LINE_META_UNLOCK_FOR_HEAD[head.id] } : {}),
  mods: {
    lineHeadId: head.id,
    ...(head.masslineHeadId ? { masslineHeadId: head.masslineHeadId } : {}),
  },
  visuals: { glow: head.cableColor },
  sentence: head.sentence,
})));

export function lineHeadDef(headId) {
  return LINE_HEAD_BY_ID[headId] || null;
}

function provenanceTier(tier) {
  const key = typeof tier === 'string' ? tier.toLowerCase() : 'stock';
  return PROVENANCE_TIERS[key] || null;
}

function provenanceTierKey(tier) {
  return Object.keys(PROVENANCE_TIERS).find((key) => PROVENANCE_TIERS[key] === tier) || 'stock';
}

/** Normalize the stamped history on ONE owned module instance. Stock stays absent/plain;
 * non-stock returns a bounded object with the rim mark and at most one behaviour hook. */
export function normalizeModuleProvenance(instance, def = null) {
  const raw = instance && typeof instance === 'object' ? instance.provenance : null;
  const fallbackTier = def && typeof def.rarityFloor === 'string' ? def.rarityFloor : 'stock';
  const requested = raw && (raw.tier || raw.rarity);
  const backordered = requested === 'backordered' || raw?.backordered === true
    || (typeof raw?.orderText === 'string' && !!raw.orderText.trim());
  const tier = requested === 'backordered'
    ? provenanceTier(raw?.behindTier) || provenanceTier(raw?.rarity) || provenanceTier(fallbackTier)
    : provenanceTier(requested) || provenanceTier(fallbackTier);
  if (!tier || tier.index === 0) return null;
  const out = {
    tier: provenanceTierKey(tier),
    label: typeof raw?.label === 'string' && raw.label.trim() ? raw.label.trim() : tier.label,
    mark: tier.mark,
    source: typeof raw?.source === 'string' && raw.source.trim() ? raw.source.trim() : 'recorded',
  };
  if (typeof raw?.maker === 'string' && raw.maker.trim()) out.maker = raw.maker.trim();
  if (typeof raw?.deed === 'string' && raw.deed.trim()) out.deed = raw.deed.trim();
  if (backordered) {
    out.backordered = true;
    out.orderText = typeof raw?.orderText === 'string' && raw.orderText.trim()
      ? raw.orderText.trim()
      : 'BACKORDERED';
  }
  return out;
}

/** Behaviour payload attached to derived ship data. Never stats: only flags/counts/readable ids. */
export function lineHeadBehavior(headId, provenance = null) {
  const head = lineHeadDef(headId);
  if (!head) return null;
  const requested = provenance && (provenance.tier || provenance.rarity);
  const tier = requested === 'backordered'
    ? provenanceTier(provenance.behindTier) || provenanceTier(head.rarityFloor)
    : provenanceTier(requested) || provenanceTier(head.rarityFloor);
  const tierIndex = tier ? tier.index : 0;
  const behavior = {
    kind: head.behavior,
    headId: head.id,
    tier: tier ? Object.keys(PROVENANCE_TIERS).find((key) => PROVENANCE_TIERS[key] === tier) : 'stock',
    mark: tier ? tier.mark : 'plain',
    cableColor: head.cableColor,
    label: provenance?.label || head.name,
  };
  if (head.id === 'head_breaker') behavior.chunkCount = tierIndex >= 1 ? 4 : 3;
  if (head.id === 'head_barb' && tierIndex >= 3) behavior.panicWingmen = true;
  if (head.id === 'head_index' && tierIndex >= 3) behavior.fullProvenance = true;
  if (head.id === 'head_evidence_clamp') behavior.stapleTimeS = tierIndex >= 1 ? 1.4 : 2.0;
  if (head.id === 'head_magnet') behavior.accretionRadius = tierIndex >= 3 ? 220 : 160;
  if (head.id === 'head_sympathy') behavior.shareMomentum = true;
  if (provenance?.backordered) behavior.orderText = provenance.orderText;
  return behavior;
}

export function lineClassForTonnage(tonnageLoggedT, grantedSteps = 0) {
  const tonnes = Math.max(0, Number(tonnageLoggedT) || 0);
  let index = 1;
  for (const row of LINE_CLASSES) {
    if (Number.isFinite(row.unlockTonnageT) && tonnes >= row.unlockTonnageT) index = row.index;
  }
  return Math.min(LINE_CLASSES.length, Math.max(index, 1 + Math.max(0, Math.trunc(Number(grantedSteps) || 0))));
}

export function lineClassForIndex(index) {
  return LINE_CLASS_BY_INDEX[Math.min(LINE_CLASSES.length, Math.max(1, Math.trunc(Number(index) || 1)))] || LINE_CLASSES[0];
}

// ONE WEIGHT RULE: a held body is over class when its mass exceeds the current line class's
// full-control ceiling. Over class is a reading, never a failure: ruling R12 retired the overclass
// snap, so mass only decides who moves and the line breaks on its one load envelope alone.
export function bodyMassT(entity) {
  const pb = entity && entity.physicsBody && Number(entity.physicsBody.mass);
  if (Number.isFinite(pb) && pb > 0) return pb;
  const m = entity && Number(entity.mass);
  return Number.isFinite(m) && m > 0 ? m : 1;
}
export function isOverLineClass(massT, classIndex) {
  return massT > 0 && massT > lineClassForIndex(classIndex).fullControlMassT;
}
// The tutorial's two lesson bodies ride the line above class I by definition: the loose rock the
// first throw is taught on, and the raid beat's raider (`data.onboardingRaid`) the second throw
// swings into it. They log no tonnage and never read as over class, so the opening never says
// TOO HEAVY on them.
export function lineLessonBody(entity) {
  const data = entity && entity.data;
  return !!(data && (data.rescueRole === 'rock' || data.onboardingRaid === true));
}
export function entityOverLineClass(state, entity) {
  if (lineLessonBody(entity)) return false;
  return isOverLineClass(bodyMassT(entity), state && state.lineProgression && state.lineProgression.classIndex);
}

/** Dead weight moves for any Line. A thin one walks it out at a crawl; the class it wants, at full pace. */
export function heavyHaulPace(state, wantsClass) {
  const cls = Number(state && state.lineProgression && state.lineProgression.classIndex) || 1;
  return Math.max(0.4, Math.min(1, cls / wantsClass));
}

export function defaultLineProgression() {
  return {
    schemaVersion: 1,
    tonnageLoggedT: 0,
    highestHeldMassT: 0,
    classIndex: 1,
    grantedClassSteps: 0,
    trialClassSteps: 0,
    recordStamps: [],
    stamps: {},
  };
}

// Rope-only fields an older build saved: winch heat and the retired over-class strain factors.
// Nothing reads them; an old save loads without them.
const RETIRED_LINE_PROGRESSION_FIELDS = Object.freeze([
  'winchHeat', 'overClassReelFactor', 'overClassTurnFactor', 'overClassSnapTensionFactor',
]);

export function normalizeLineProgression(raw) {
  const base = defaultLineProgression();
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw };
  out.schemaVersion = 1;
  out.tonnageLoggedT = Math.max(0, Number(raw.tonnageLoggedT) || 0);
  out.highestHeldMassT = Math.max(0, Number(raw.highestHeldMassT) || 0);
  out.grantedClassSteps = Math.max(0, Math.trunc(Number(raw.grantedClassSteps) || 0));
  out.trialClassSteps = Math.max(0, Math.trunc(Number(raw.trialClassSteps) || 0));
  out.recordStamps = Array.isArray(raw.recordStamps) ? raw.recordStamps.slice(-32) : [];
  out.stamps = raw.stamps && typeof raw.stamps === 'object' && !Array.isArray(raw.stamps) ? { ...raw.stamps } : {};
  for (const field of RETIRED_LINE_PROGRESSION_FIELDS) delete out[field];
  out.classIndex = lineClassForTonnage(out.tonnageLoggedT, out.grantedClassSteps + out.trialClassSteps);
  return out;
}

export function stampLineRecord(progress, kind, text, atS, detail = null) {
  const p = progress || (progress = defaultLineProgression());
  const key = `${kind}:${text}`;
  if (p.stamps[key]) return null;
  const stamp = { kind, text, atS: Math.max(0, Number(atS) || 0), ...(detail ? { detail } : {}) };
  p.stamps[key] = stamp;
  p.recordStamps.push(stamp);
  if (p.recordStamps.length > 32) p.recordStamps.shift();
  return stamp;
}

export function lineMetaUnlocksForRun(run = {}) {
  const waves = Math.max(0, Math.trunc(Number(run.wavesCleared ?? run.deepestWave) || 0));
  const purse = Math.max(0, Number(run.cullPurse ?? run.purse) || 0);
  const victory = run.authoredVictory === true || run.victory === true;
  return LINE_META_UNLOCKS.filter((row) => {
    const earn = row.earn || {};
    if (earn.kind === 'waves_cleared') return waves >= (earn.min || 0);
    if (earn.kind === 'cull_purse') return purse >= (earn.min || 0);
    if (earn.kind === 'authored_victory') return victory;
    return false;
  });
}

/* ---------------------------------------------------------------------------------------------- */
/* Row 489 read port. survivalRecords — the meta bag's owner — registers the live profile read    */
/* at module load; the shipyard's buy gate answers off the same ledger without an import cycle.   */
/* A missing reader is the empty ledger, never a guessed earn.                                    */
/* ---------------------------------------------------------------------------------------------- */

let _lineMetaReader = null;

export function registerLineMetaReader(fn) {
  _lineMetaReader = typeof fn === 'function' ? fn : null;
}

function _lineMetaEarnedIds() {
  let profile = null;
  try { profile = _lineMetaReader ? _lineMetaReader() : null; } catch { profile = null; }
  const earned = profile && profile.lineMeta && profile.lineMeta.earned;
  return earned && typeof earned === 'object' ? Object.keys(earned) : [];
}

/** Is this meta-unlock row earned right now? The buy gate's whole question. */
export function lineMetaEarned(unlockId) {
  return _lineMetaEarnedIds().includes(unlockId);
}

/** Every earned head id across the ledger — what the roster may offer. */
export function lineMetaEarnedHeadIds() {
  const out = [];
  for (const id of _lineMetaEarnedIds()) {
    const row = LINE_META_UNLOCK_BY_ID[id];
    const heads = row && row.grants && row.grants.heads;
    if (Array.isArray(heads)) for (const h of heads) if (!out.includes(h)) out.push(h);
  }
  return out;
}

/** The largest starting-rating floor any earned row grants — 0 when none. */
export function lineMetaRatingFloor() {
  let best = 0;
  for (const id of _lineMetaEarnedIds()) {
    const row = LINE_META_UNLOCK_BY_ID[id];
    const rating = row && row.grants && Number(row.grants.startingRating);
    if (Number.isFinite(rating) && rating > best) best = rating;
  }
  return best;
}

/** Every arena id an earned row opens. */
export function lineMetaArenaIds() {
  const out = [];
  for (const id of _lineMetaEarnedIds()) {
    const row = LINE_META_UNLOCK_BY_ID[id];
    const arenas = row && row.grants && row.grants.arenas;
    if (Array.isArray(arenas)) for (const a of arenas) if (!out.includes(a)) out.push(a);
  }
  return out;
}

/** Row 500: build one stamped history for a module instance at its source. Sources are
 *  authored facts (salvage, derails, Cull purses, ace drops, faction arcs) — this helper
 *  only bounds the shape so a stamp always normalizes: tier, label, source, optional
 *  maker/deed, and the Backordered flavour's order text. Stock mints nothing. */
export function provenanceStamp(spec = {}) {
  const tier = provenanceTier(spec.tier || spec.rarity);
  const backordered = spec.backordered === true
    || (typeof spec.orderText === 'string' && !!spec.orderText.trim());
  // provenanceTier() maps unknown keys to the stock object — never null — so a
  // behind-tier must be named explicitly; a bare Backordered stamp defaults to Worked.
  const behind = backordered && (!tier || tier.index === 0)
    ? (spec.behindTier ? provenanceTier(spec.behindTier) : provenanceTier('worked'))
    : tier;
  if ((!behind || behind.index === 0) && !backordered) return null;
  const out = {};
  // Backordered always writes the real tier behind the paper flavour — a
  // stock-floor module still carries the joke.
  if (backordered) {
    out.tier = 'backordered';
    out.behindTier = provenanceTierKey(behind);
  } else if (behind && behind.index > 0) {
    out.tier = provenanceTierKey(behind);
  }
  if (typeof spec.label === 'string' && spec.label.trim()) out.label = spec.label.trim();
  out.source = typeof spec.source === 'string' && spec.source.trim() ? spec.source.trim() : 'recorded';
  if (typeof spec.maker === 'string' && spec.maker.trim()) out.maker = spec.maker.trim();
  if (typeof spec.deed === 'string' && spec.deed.trim()) out.deed = spec.deed.trim();
  if (backordered) {
    out.backordered = true;
    out.orderText = typeof spec.orderText === 'string' && spec.orderText.trim()
      ? spec.orderText.trim() : 'BACKORDERED';
  }
  return out;
}
