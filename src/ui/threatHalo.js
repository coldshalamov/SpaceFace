import { entityIndexMarked, entityIndexReady } from '../core/entityIndexRead.js';
import { doctrineDangerTellEnds, doctrineTellPresentationTick, isDoctrineDangerTellEnd, isRequiredDoctrineDangerTell } from '../runtime/requiredCombatOutcomes.js';
import { publishedWardTarget, refreshWardScreenPublication } from '../ai/specialistCounterplay.js';
import { nameThreatFromVisibleRead, specialistPlanByDoctrine, specialistPlanById } from '../ai/specialistPlans.js';
import { contactThreatTier, isHostileToPlayer, SCANNER_CONTACT_RANGE } from '../systems/scannerReadModel.js';
import { contactCensus } from './contactCensus.js';
import { readPresentedWorldPosition } from '../render/objectHoverFeedback.js';
import { HUD_RATES } from './hudRates.js';
import { countermeasureReadiness } from '../systems/countermeasures.js';
import { countArmedOwnerMines } from '../systems/mines.js';
import { resolveWaypointPresentationPosition } from './navigationWaypoint.js';
import { INK_SHADOW, championNameplateFor } from './hudBrackets.js';
import {
  OCCUPATIONAL_ROLE_IDS,
  OCCUPATIONAL_SILHOUETTE_TOKENS,
  OCCUPATIONAL_SILHOUETTE_RULES,
  getOccupationalSilhouetteRule,
  forceChannelForTelegraphKind,
  getForcePaletteHex,
} from '../data/palettes.js';
import { pluralWord } from './numberFormat.js';
import { flightHudSize } from './hudSize.js';
import { formatDistance } from './units.js';
import { ENEMY_KIND_WORD_BY_ID } from '../data/enemies.js';


export {
  OCCUPATIONAL_ROLE_IDS,
  OCCUPATIONAL_SILHOUETTE_TOKENS,
  OCCUPATIONAL_SILHOUETTE_RULES,
  getOccupationalSilhouetteRule,
};

/**
 * The Swarm teaching lane's box on screen (the round brief card in the left margin), in viewport
 * px. swarmTeaching.js writes it ONCE each time a card mounts, changes or retires — never per
 * frame — and re-exports it under the same name; width 0 means no card is on the glass. The halo
 * only reads it, so the layout pass stays DOM-free (RC-08). It lives here rather than in
 * swarmTeaching.js so the sim-side importers of this module (telemetry) never load the lane's UI.
 */
export const teachLaneRect = { x: 0, y: 0, width: 0, height: 0 };

/** Mark the screened hull (the warded id), and clear the mark when the ward drops. */
export function applyWardScreenMark(host, state) {
  const id = publishedWardTarget(state);
  if (host && typeof host.setAttribute === 'function') {
    // HUD-RATE-1: only write when the mark actually changed. This runs on the HUD's slow tick and
    // used to remove+set the attribute every pass even when nothing had been warded for minutes,
    // which dirtied the halo layer's attributes (and its style recalc) for no picture change.
    const want = id == null ? null : String(id);
    const had = host.__sfWardedId === undefined
      ? (typeof host.getAttribute === 'function' ? host.getAttribute('data-warded-id') : null)
      : host.__sfWardedId;
    if (had !== want) {
      if (want == null) host.removeAttribute('data-warded-id');
      else host.setAttribute('data-warded-id', want);
      host.__sfWardedId = want;
    }
  }
  return id == null ? null : id;
}

export function resolveEntityOccupationalRule(entity) {
  if (!entity) return null;
  const data = entity.data || {};
  const candidates = [
    entity.occupationalRole,
    data.occupationalRole,
    entity.role,
    data.role,
    data.trafficRole,
    data.jobRole,
    data.craftId,
    entity.ship,
    data.ship,
  ];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c && typeof c === 'string') {
      const rule = getOccupationalSilhouetteRule(c);
      if (rule) return rule;
    }
  }
  return null;
}

export function getThreatHaloSilhouetteToken(entity) {
  const rule = resolveEntityOccupationalRule(entity);
  return rule ? rule.silhouetteToken : 'token_silhouette_standard';
}

/** Leftover doctrine / mine / snare kinds the halo may paint. One cue, then it expires. */
export const LEFTOVER_TELEGRAPH_KINDS = Object.freeze([
  'engine_flare',
  'weapon_charge',
  'attach_spool',
  'wake_mines',
  'detonator_fuse',
  'field_spool',
  'pd_curtain',
  'sensor_ghost',
  'broadside_charge',
  'swarmer_vent',
  'broadside_desperation',
  'shield_lance',
  'pirate_stalk',
  'scan_sweep',
  'return_fire_warning',
  'pd_curtain_closing',
  'warden_screen_closing',
  'furnace_preheat',
  'mothlight_iris',
]);

// CW-TELLS: the halo's cue clock reads the same 0.6 s tell floor as the doctrine beat
// (DOCTRINE_TELEGRAPH_TICKS in src/ai/combatDoctrine.js — pq-161-01 pins the two equal, so
// the painted ring never expires before the telegraph it answers).
export const TELEGRAPH_CUE_TICKS = 36;
// CW-TELLS: the pairing window's MAX tracks the tell floor (a volley now lands up to the
// 0.6 s cue + its fire window after the announcement); the MIN stays the anti-coincidence
// floor — a death mid-cue (a mine that arms in 0.5 s) is still genuinely preceded.
export const TELEGRAPH_PAIR_MIN_TICKS = 30;
export const TELEGRAPH_PAIR_MAX_TICKS = 66;

// Continuous hazards (mines, snares, a lit fuse) stay lit from announcement to resolution
// instead of pulsing once. Their event rows may declare durationTicks so death correlation
// can tell "still lit" from a stale row no one can see anymore. The detonator's fuse announces
// its whole armed window (cue + commit), so a dart that kills anywhere inside its own declared
// run pairs instead of falling outside the one-shot window.
export const CONTINUOUS_TELEGRAPH_KINDS = new Set(['wake_mines', 'attach_spool', 'detonator_fuse']);

const TELEGRAPH_KIND_SET = new Set(LEFTOVER_TELEGRAPH_KINDS);
const HARVEST_HEARTBEAT_S = 0.2;
const COMPAT_ATTACK_KINDS = new Set(['attackRun', 'alphaStrike']);
const SLOT_TELEGRAPH_CLASS = 'sf-threat-halo__slot--telegraph';
const TETHER_CUT_DOCTRINE = 'tether_control_raider';
const TETHER_CUT_PHASES = new Set(['spool_cue', 'attach_window']);
// The kamikaze dart's fuse announce stays live through its armed phases; every other phase
// (egress, reform, re-approach) retires the cue now instead of coasting on the declared window.
const DETONATOR_RUN_DOCTRINE = 'detonator_run';
const DETONATOR_ARMED_PHASES = new Set(['fuse_cue', 'commit']);
const tetherPlan = specialistPlanById('tether_cutter');
const TETHER_CUT_WINDOW_TICKS = tetherPlan && Number.isFinite(tetherPlan.commitTicks)
  ? tetherPlan.commitTicks
  : 45;

// 08 §4 — an off-screen marker is an edge arrow with the kind and the distance: "Wasp · 420 m".
// The kind is the enemy's authored short word (enemies.enemyKindWord), else the last word of a
// role, never the article "The". The distance steps in 10 m (0.1 km past a kilometre) so a
// closing hull rewrites the tag a few times a second, not every frame.
export function haloKindWord(entity, role = '') {
  const data = (entity && entity.data) || {};
  if (data.boss?.name) return data.boss.name;
  const kind = ENEMY_KIND_WORD_BY_ID.get(data.enemyTypeId) || ENEMY_KIND_WORD_BY_ID.get(data.lootTableId);
  if (kind) return kind;
  const raw = String(role || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  const words = raw.split(/\s+/).filter((word) => word && !/^(?:the|a|an|unknown)$/.test(word));
  const last = words.length ? words[words.length - 1] : '';
  if (!last) return 'Hostile';
  return last.charAt(0).toUpperCase() + last.slice(1);
}
/**
 * fh2-feel-swarm-curve-17 — the edge tag's word for one hull: the champion wears
 * its stencilled short name and trick ("Iron Maw · Shielded") instead of the bare
 * kind word, for as long as it lives; every other hull keeps the kind word. The
 * champion's tag therefore never merges into a same-kind pack count.
 */
export function haloTagWord(entity, role = '') {
  const plate = championNameplateFor(entity);
  return plate ? plate.shortLabel : haloKindWord(entity, role);
}

export function haloDistanceText(distance) {
  const d = Number(distance);
  if (!Number.isFinite(d) || d < 0) return '';
  return formatDistance(d >= 1000 ? Math.round(d / 100) * 100 : Math.round(d / 10) * 10);
}

export function hostileLabelFor(role, bucket, telegraphed, armedMines = 0) {
  const raw = String(role || 'unknown').trim() || 'unknown';
  const name = raw.toUpperCase().replace(/[_-]+/g, ' ');
  let label;
  if (telegraphed) label = `${name} — ATTACKING`;
  else if (bucket >= 2) label = `${name} — CLOSING`;
  else if (bucket === 1) label = `${name} — DRIFTING`;
  else label = `${name} — HOLDING`;
  // FIGHT-11 — the mine-layer's halo counts the screen it laid: armed mines only
  // (an unarmed hull is cargo, never a counted threat). Plain words, no ids.
  const mines = Math.max(0, Math.floor(Number(armedMines) || 0));
  if (mines > 0) label += ` · ${mines} ${pluralWord(mines, 'MINE', 'MINES')}`;
  return label;
}

/**
 * FIGHT-11 — which hulls may carry an armed-mine count on the halo: the mine-layer
 * doctrine only. Read from the hull's live doctrine, never from a plan id.
 */
export function isMineLayerHaloEntity(entity) {
  const data = (entity && entity.data) || {};
  const ai = data.ai || {};
  return (ai.combatDoctrineId || data.combatDoctrineId || (entity && entity.combatDoctrineId))
    === 'mine_layer_wake';
}

/**
 * Name the corsair's cut only while the tether raider's window is open and the
 * visible silhouette / telegraph / verb uniquely match. Anything else stays quiet.
 */
export function tetherCutHaloLabel(read) {
  if (!read || read.doctrineId !== TETHER_CUT_DOCTRINE || read.cutWindow !== true) return null;
  return nameThreatFromVisibleRead(read);
}

/**
 * Latch the live sentence on the slot, then drop it when the window closes so a
 * later sort cannot keep the previous hull's name. aria-label is touched only
 * when the slot (or slot.element) is an element.
 */
export function stepTetherCutHalo(slot, read) {
  const label = tetherCutHaloLabel(read);
  if (!slot || typeof slot !== 'object') return label;
  if (label) {
    slot._tetherCutLatch = true;
    slot._tetherCutLabel = label;
  } else if (slot._tetherCutLatch) {
    slot._tetherCutLatch = false;
    slot._tetherCutLabel = null;
  }
  const shown = slot._tetherCutLatch ? slot._tetherCutLabel : null;
  const element = typeof slot.setAttribute === 'function'
    ? slot
    : (slot.element && typeof slot.element.setAttribute === 'function' ? slot.element : null);
  if (element && typeof element.removeAttribute === 'function') {
    if (shown) element.setAttribute('aria-label', shown);
    else element.removeAttribute('aria-label');
  }
  return shown || null;
}

export function leftoverTelegraphKind(payload) {
  if (!payload) return null;
  const raw = String(payload.kind || payload.cue || '');
  if (TELEGRAPH_KIND_SET.has(raw)) return raw;
  if (raw === 'mine') return 'wake_mines';
  if (raw === 'transverse_snare') return 'attach_spool';
  if (COMPAT_ATTACK_KINDS.has(raw)) return 'engine_flare';
  const doctrineId = String(payload.doctrineId || '');
  if (doctrineId === 'interceptor_flyby' || doctrineId === 'brawler_commit' || doctrineId === 'escort_screen'
      || doctrineId === 'pack_pursuit' || doctrineId === 'swarm_pack') {
    return 'engine_flare';
  }
  if (doctrineId === 'capital_broadside' || doctrineId === 'capital_broadside_tollman'
      || doctrineId === 'capital_broadside_ala') {
    return 'broadside_charge';
  }
  if (doctrineId === 'tether_control_raider') return 'attach_spool';
  if (doctrineId === 'field_anchor_controller') return 'field_spool';
  if (doctrineId === 'ranged_disengager' || doctrineId === 'shield_breaker') return 'weapon_charge';
  if (doctrineId === 'ranged_stalker') return 'sensor_ghost';
  if (doctrineId === 'mine_layer_wake') return 'wake_mines';
  if (doctrineId === 'detonator_run') return 'detonator_fuse';
  // A specialist omitted from the hand list still publishes a telegraph on its plan.
  // Read that kind. Do not invent a glyph, and do not key the mark off the hull name.
  const plan = specialistPlanByDoctrine(doctrineId);
  if (plan && TELEGRAPH_KIND_SET.has(plan.telegraphKind)) return plan.telegraphKind;
  return null;
}

function telegraphIdsOf(payload) {
  if (!payload) return [];
  const ids = [];
  if (payload.entityId != null) ids.push(payload.entityId);
  if (payload.mineId != null) ids.push(payload.mineId);
  if (payload.actorId != null) ids.push(payload.actorId);
  if (payload.sourceId != null) ids.push(payload.sourceId);
  if (payload.ownerId != null) ids.push(payload.ownerId);
  return ids;
}

/**
 * Pair a leftover player death with a leftover ai:telegraph 30–60 ticks earlier
 * whose entityId / mineId matches the killer. Same-breath inject does not pair.
 * Continuous hazards (wake_mines / attach_spool) may declare durationTicks: they pair when the
 * announcement led the death by ≥ minLead and the cue was still lit inside the final
 * maxLead window — a mine telegraphed 2 s ahead counts, a stale unlit placement does not.
 */
export function pairLeftoverDeathTelegraph(death, telegraphs, opts = {}) {
  if (!death || !Array.isArray(telegraphs) || telegraphs.length === 0) return null;
  const minLead = Number.isFinite(opts.minLeadTicks) ? opts.minLeadTicks : TELEGRAPH_PAIR_MIN_TICKS;
  const maxLead = Number.isFinite(opts.maxLeadTicks) ? opts.maxLeadTicks : TELEGRAPH_PAIR_MAX_TICKS;
  const deathTick = Number.isInteger(death.tick) ? death.tick : (death.tick | 0);
  const killerId = death.killerId != null ? death.killerId
    : (death.attackerId != null ? death.attackerId : null);
  const mineId = death.mineId != null ? death.mineId
    : (death.origin && death.origin.kind === 'mine' ? death.origin.id : null);
  if (killerId == null && mineId == null) return null;

  let best = null;
  for (let i = 0; i < telegraphs.length; i++) {
    const tg = telegraphs[i];
    if (!tg) continue;
    const tgTick = Number.isInteger(tg.tick) ? tg.tick : (Number.isFinite(tg.tick) ? (tg.tick | 0) : NaN);
    if (!Number.isInteger(tgTick)) continue;
    const kind = leftoverTelegraphKind(tg);
    const lead = deathTick - tgTick;
    if (CONTINUOUS_TELEGRAPH_KINDS.has(kind)) {
      const duration = Number(tg.durationTicks);
      const liveUntil = Number.isFinite(duration) && duration > 0 ? tgTick + duration : tgTick;
      if (lead < minLead || tgTick > deathTick) continue;
      if (liveUntil < deathTick - maxLead) continue;
    } else if (lead < minLead || lead > maxLead) {
      continue;
    }
    const ids = telegraphIdsOf(tg);
    const matched = (killerId != null && ids.includes(killerId))
      || (mineId != null && ids.includes(mineId));
    if (!matched) continue;
    if (!best || tgTick > best.tick) {
      best = {
        kind,
        tick: tgTick,
        leadTicks: lead,
        entityId: tg.entityId != null ? tg.entityId : null,
        mineId: tg.mineId != null ? tg.mineId : null,
      };
    }
  }
  return best;
}

function telegraphDurationTicks(payload) {
  const raw = Number(payload && payload.durationTicks);
  if (Number.isFinite(raw) && raw > 0) return Math.max(TELEGRAPH_CUE_TICKS, Math.floor(raw));
  return TELEGRAPH_CUE_TICKS;
}

function liveHazardDurationTicks(tick, startedTick) {
  const started = Number.isInteger(startedTick) ? startedTick : 0;
  const age = Number.isInteger(tick) ? tick - started : 0;
  return Math.max(TELEGRAPH_CUE_TICKS, Math.max(0, age) + 1);
}

function placedTickFromSimTime(state, placedAt) {
  const tick = Number.isInteger(state && state.tick) ? state.tick : 0;
  const now = Number.isFinite(state && state.simTime) ? state.simTime : 0;
  if (!Number.isFinite(placedAt)) return tick;
  const ageTicks = Math.round((now - placedAt) * 60);
  return tick - Math.max(0, ageTicks);
}


const HOSTILE_LIMIT = 4;
const MISSILE_LIMIT = 3;
const TOTAL_LIMIT = HOSTILE_LIMIT + MISSILE_LIMIT;
const HALO_RANGE = SCANNER_CONTACT_RANGE;
const HALO_RANGE_SQ = HALO_RANGE * HALO_RANGE;

const EDGE_BAND_PX = 24;
// Inset: a chevron can sit rotated at any bearing, so its reach from centre is the half diagonal of
// its 26 px box (13 * sqrt 2), and a clear strip of EDGE_CLEAR_PX must remain past that reach.
const EDGE_CLEAR_PX = 6;
const EDGE_CENTER_PX = Math.ceil(13 * Math.SQRT2 + EDGE_CLEAR_PX);
const EDGE_GAP_PX = 4;

/**
 * Pure: how far a slot's centre must stay from the band's ends so the marker box keeps EDGE_CLEAR_PX
 * clear of the screen edge. The attacker chevron rotates to the bearing, so its reach is the half
 * diagonal of its 26 px box (13 * sqrt2); a missile glyph turns only in 90-degree steps and its
 * 64 px effect word never rotates, so it keeps its real half span.
 */
export function edgeMarkerAlongReachPx(missile, halfAlong) {
  return (missile ? halfAlong : 13 * Math.SQRT2) + EDGE_CLEAR_PX;
}

const ARC_SPAN_PX = 26;
const ARC_DEPTH_PX = 26;
const MISSILE_SIZE_PX = 22;

// The countermeasure read (INF: the defense answer to the inbound-missile telegraph must be
// readable at the threat itself, not behind a transient toast). It rides the existing missile
// slots in this file's own token language: a thin currentColor ring (the same --k-signal amber
// the chevron uses) that is the socket when full and the recharge sweep while refilling, plus a
// one-word duration read while an effect is live. The extra along-edge room keeps the placement
// solver honest about the word's footprint.
const CM_LABEL_ALONG_PX = 64;
const CM_RING_RADIUS_PX = 13;
const CM_RING_CIRCUMFERENCE = 2 * Math.PI * CM_RING_RADIUS_PX;
const CM_EFFECT_WORD = Object.freeze({ chaff: 'CHAFF', decoy: 'DECOY', ecm: 'JAMMING' });

/**
 * Pure slot-state for the countermeasure read (the DOM applier consumes this; exported so the
 * focused test can drive the exact numbers). `readiness` is countermeasureReadiness(player)
 * from systems/countermeasures.js; `threatPresent` is true while an inbound seeker holds a halo
 * slot. Returns null when the read must not exist (no CM fitted, or no threat) — a contextual
 * instrument, never a standing lamp — else { mode: 'cooling'|'effect'|'ready', frac, label }.
 * frac is the recharge fill (1 = ready); label carries the live effect word + seconds ceiling.
 */
export function countermeasureSlotState(readiness, threatPresent) {
  if (!readiness || !threatPresent) return null;
  const cooldownS = Number(readiness.cooldownS) || 0;
  const cooldownT = Math.min(Math.max(Number(readiness.cooldownT) || 0, 0), cooldownS > 0 ? cooldownS : Infinity);
  const effectT = Math.max(Number(readiness.effectT) || 0, 0);
  const frac = cooldownS > 0 ? clamp(1 - cooldownT / cooldownS, 0, 1) : 1;
  if (effectT > 0) {
    const secs = Math.max(1, Math.ceil(effectT - 1e-9));
    return { mode: 'effect', frac, label: `${CM_EFFECT_WORD[readiness.kind] || 'COUNTERMEASURE'} ${secs}s` };
  }
  if (cooldownT > 0) return { mode: 'cooling', frac, label: null };
  return { mode: 'ready', frac: 1, label: null };
}

const HOSTILE_OPACITY_BASE = 0.55;
const HOSTILE_OPACITY_MAX = 0.9;
const HOSTILE_CLOSING_FOR_MAX = 180;

const EDGE_TOP = 'top';
const EDGE_RIGHT = 'right';
const EDGE_BOTTOM = 'bottom';
const EDGE_LEFT = 'left';

/** A hostile can shoot when it is alive and not explicitly unarmed. */
export function hostileCanShoot(entity) {
  if (!entity || entity.alive === false) return false;
  const data = entity.data || {};
  if (data.unarmed === true || data.canShoot === false) return false;
  const weapons = data.weapons || entity.weapons;
  if (Array.isArray(weapons)) return weapons.length > 0;
  return true;
}

/**
 * Wave G4 — one edge mark for a shooter outside the frame. In-frame, dead, and unarmed
 * attackers get none. The side is the quadrant of the off-frame screen point.
 */
export function offscreenShooterMarker({
  alive = true,
  canShoot = false,
  onScreen = false,
  screenX = 0,
  screenY = 0,
  frameWidth = 1280,
  frameHeight = 720,
} = {}) {
  if (!alive || !canShoot || onScreen) return null;
  const w = Math.max(1, Number(frameWidth) || 1280);
  const h = Math.max(1, Number(frameHeight) || 720);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const dx = screenX - cx;
  const dy = screenY - cy;
  const nx = Math.abs(dx) / cx;
  const ny = Math.abs(dy) / cy;
  const side = nx >= ny
    ? (dx < 0 ? EDGE_LEFT : EDGE_RIGHT)
    : (dy < 0 ? EDGE_TOP : EDGE_BOTTOM);
  return { side };
}

/**
 * A kamikaze hull mounts no guns — the hull IS the shot. It earns the same edge-mark
 * admission a shooter gets while either (a) its fuse announce is live (the doctrine lit a
 * run at the player) or (b) it is simply a fused hull inside its own danger band — trigger
 * range plus blast radius off the authored spec — because inside that ring it can hurt the
 * player the moment anything trips it, announced or not.
 */
export function detonatorFuseThreat(entity, cue, distSq) {
  if (cue && cue.kind === 'detonator_fuse') return true;
  const spec = entity && entity.data && entity.data.detonator;
  if (!spec || typeof spec !== 'object') return false;
  const trigger = Number.isFinite(spec.triggerRange) ? spec.triggerRange : 56;
  const blast = Number.isFinite(spec.blastRadius) ? spec.blastRadius : 96;
  const band = Math.max(0, trigger + blast);
  return Number.isFinite(distSq) && distSq <= band * band;
}

function clamp(value, min, max) {
  return value < min ? min : (value > max ? max : value);
}

// Live ORRERY furniture anchors, mirrored from the owners' own constants so the layout pass stays
// DOM-free (RC-08). The Cluster's anchor and scale steps are orrery/hudAdapter.js HOST_CSS (left:18,
// 8 under 1400px; bottom:24; the --orr-cluster-scale .85/.7/.6 at >1700/>1300/else viewport width)
// multiplied by the small-window --sf-hud-edge-fit (.85/.75/.62) that scales the whole host from its
// bottom-left corner (hudStyles.js :744-806). The dock is --sf-dock-w (256, 220/204 at the small
// breakpoints) at right/bottom:--sf-hud-edge (clamp 16px..2.4vh..32px).
const CLUSTER_PAD_PX = 26;   // dial bloom above, crescent-key hang below, keytag glow right
const DOCK_PAD_PX = 20;
const DOCK_PAD_TOP_PX = 40;  // the radar bezel + the key row under it; cards higher are transient text
const CONTEXT_W_PX = 330;    // .sf-leftcontext — comms tape + tracker cards, ~272-330 wide
const CONTEXT_H_PX = 190;    // the corner band it always paints; deeper entries are transient
const BAND_HUD_W_PX = 240;   // .sf-band-hud — the band chip (min 176px button) + bezel margin
const BAND_HUD_H_PX = 100;   // one control row tall; reserving more starves the right edge

/**
 * Pure: fill `rects` [0..5] and `clear` with the off-screen arrows' keep-clear zones for a window this
 * big and a flight HUD drawn at `hudSize` (hudSize.js flightHudSize: UI scale x HUD scale, held to the
 * window). Each corner group grows from its own corner (visorHudSkin.js HUD_SIZE_CSS), so only its
 * content grows here; the edge offsets do not. The top-right chip row and the voice strip keep their
 * size. Exported so a browser check can hold each zone against the live HUD's own rects.
 */
export function layoutThreatHaloZones(width, height, hudSize, rects, clear) {
  const s = Number(hudSize) > 0 ? Number(hudSize) : 1;
  clear.x = width * 0.24;
  clear.y = height * 0.12;
  clear.width = width * 0.52;
  clear.height = height * 0.56;

  // Every constant below is the owning stylesheet's own geometry, mirrored — never measured
  // per frame. Under ORRERY the bottom-centre band the old power-rail/drive/massline rects
  // reserved is furniture-FREE at the marker band (receipts anchor at h-155, the travel tape
  // at h-86 — neither reaches h-24): the rail itself moved into the bottom-left Cluster, so a
  // stale centre rect only wedged markers against the real furniture.
  const edge = Math.min(32, Math.max(16, height * 0.024));            // --sf-hud-edge
  const edgeFit = (width <= 959 || height <= 599) ? 0.62
    : (width <= 1099 || height <= 659) ? 0.75
    : (width <= 1279 || height <= 719) ? 0.85 : 1;                    // --sf-hud-edge-fit
  const safeInsetX = Math.max(0, (width - height * 16 / 9) / 2);      // ultrawide safe frame

  // [0] The bottom-left visor power bar & vitals cluster: keep off-screen attacker chevrons
  // cleanly clear of both the six-tile + Q·More bar width and its full height above bottom edge.
  // It grows from its bottom-left corner.
  const safeFrameW = Math.max(320, width - 2 * safeInsetX);
  const visorWidth = width <= 760
    ? Math.max(280, width - 36)
    : (width <= 1599 ? Math.min(width * 0.54, Math.max(safeFrameW * 0.56, safeFrameW - 470)) : Math.min(width * 0.49, safeFrameW * 0.54, 792));
  const visorLeft = clamp(width * 0.01435, 12, 24) + safeInsetX;
  const visorBottom = clamp(height * 0.0436, 24, 43);
  const visorHeight = width <= 1200 ? 182 : 244;
  const cluster = rects[0];
  cluster.x = 0;
  cluster.width = visorLeft + visorWidth * s + CLUSTER_PAD_PX;
  cluster.y = Math.max(0, height - visorBottom - visorHeight * s - CLUSTER_PAD_PX);
  cluster.height = height - cluster.y;

  // [1] .sf-rightdock — bottom-right visor radar chart & footer, grown from its bottom-right corner.
  const chartW = Math.min(clamp(width * 0.2763, 216, 462), safeFrameW * 0.30);
  const chartH = clamp(width * 0.1238, 112, 207) + 64;
  const dockW = Math.max(chartW, (width <= 760 || height <= 620) ? 204 : ((width <= 900 || height <= 650) ? 220 : 256));
  const right = rects[1];
  right.width = Math.max(edge + dockW * edgeFit * s, clamp(width * 0.012, 12, 20) + chartW * s) + DOCK_PAD_PX;
  right.height = Math.min(Math.max((dockW + DOCK_PAD_TOP_PX) * edgeFit * s + edge, chartH * s + clamp(height * 0.0362, 16, 34) + 16), height * 0.5);
  right.x = width - safeInsetX - right.width;
  right.y = height - right.height;

  // [2] The one-voice floor rides top-centre — unchanged.
  const voice = rects[2];
  voice.width = Math.min(440, Math.max(120, width - 24));
  voice.height = 26;
  voice.x = (width - voice.width) * 0.5;
  voice.y = 18;

  // [3] .sf-leftcontext — the comms tape plus mission/objective column pinned top-left, grown from
  // its top-left corner. The column's full reach is content-driven; the reservation covers the corner
  // band it always paints and leaves the left edge open below it so a marker still has somewhere to go.
  // The flight skin draws this column at full size in small windows (measured 2026-12-05: transform
  // none and 306 px wide at 960, 1100, 1200 and 1280), so the small-window fit does not shrink it;
  // mirroring the fit here left its right ~110 px open to arrows in every window under 1280 wide.
  const leftCol = rects[3];
  leftCol.x = 0;
  leftCol.y = 0;
  leftCol.width = safeInsetX + edge + CONTEXT_W_PX * s;
  leftCol.height = edge + CONTEXT_H_PX * s;

  // [4] .sf-band-hud — the band chip, top-right at the same edge. One control row; over-
  // reserving here wedges the right edge's marker band against the dock reservation below. The row
  // keeps its size when the HUD is sized (visorHudSkin.js), so this zone does too.
  const band = rects[4];
  band.width = safeInsetX + edge + BAND_HUD_W_PX * edgeFit;
  band.height = edge + BAND_HUD_H_PX * edgeFit;
  band.x = width - band.width;
  band.y = 0;

  // [5] The live receipt stack, empty until the HUD publishes its measured boxes.
  const stack = rects[5];
  stack.x = 0; stack.y = 0; stack.width = 0; stack.height = 0;
}

function rectsOverlap(ax, ay, aw, ah, rect) {
  return ax < rect.x + rect.width
    && ax + aw > rect.x
    && ay < rect.y + rect.height
    && ay + ah > rect.y;
}

function edgeToIndex(edge) {
  if (edge === EDGE_TOP) return 0;
  if (edge === EDGE_RIGHT) return 1;
  if (edge === EDGE_BOTTOM) return 2;
  return 3;
}

// INF-052 ranking. The set already had a small cap and a scanner-range knowledge gate; what it
// ranked by was mass class and then RAW distance, rebuilt every overlay tick. A fighter burning
// down on the player lost the slot to a bigger drifter, and two near-equidistant contacts traded
// arcs tick after tick. Rank is now lexicographic with coarse keys so small jitter cannot
// reshuffle: tier → an announced attacker → a closing bucket → a distance band → entity id.
const CLOSING_BUCKET_AT_YOU = 90;   // WU/s relative closure: at/above this they are flying at you
const CLOSING_BUCKET_CLOSING = 12;  // above this reads as drifting closed, below as station-keeping
const DIST_BAND_WU = 650;           // ~1/8 of scanner range; ranking flips only on a real crossing

function closingBucketOf(closing) {
  if (closing >= CLOSING_BUCKET_AT_YOU) return 2;
  if (closing >= CLOSING_BUCKET_CLOSING) return 1;
  return 0;
}

function buildMissileGlyph() {
  // Bordered + shaded chevron: two stroke chevrons over a filled plate (fill-opacity rides CSS).
  // The plate is geometry, not a glow filter — the flight floor bans live filters on HUD vectors.
  return '<svg class="sf-threat-halo__chev" viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'
    + '<path class="sf-threat-halo__chev-plate" d="M3 5.4 L11 13.4 L19 5.4 L20.6 7 L11 16.6 L1.4 7 Z"/>'
    + '<path d="M3 5 L11 13 L19 5"/>'
    + '<path d="M5 11 L11 17 L17 11"/>'
    + '</svg>';
}

function buildAttackerChevronGlyph() {
  // Crisp red edge chevron pointing outward toward an off-screen attacker (0deg = UP for top edge;
  // rotated along bearing angle via --sf-threat-angle). No ruler boxes, no live filters.
  return '<svg class="sf-threat-halo__attacker-chev" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'
    + '<path class="sf-threat-halo__chev-plate" d="M12 3 L21 15 L17 15 L12 8.5 L7 15 L3 15 Z"/>'
    + '<path class="sf-threat-halo__chev-stroke" d="M4 14.5 L12 4.5 L20 14.5"/>'
    + '<path class="sf-threat-halo__chev-inner" d="M7.5 18.2 L12 12.6 L16.5 18.2"/>'
    + '</svg>';
}

// The CM ring rides the chevron: a faint full circle is the socket ("the answer exists"), the
// stroke refills from empty as the recharge runs (dashoffset driven per tick by the slot state).
// Same stroke/token language as the chevron itself — currentColor on the --k-signal amber.
// Bloom is geometry, never a filter: a wider faint arc under the core stroke (the flight floor
// bans live blur/drop-shadow filters on HUD surfaces).
function buildCmRing() {
  const el = document.createElement('div');
  el.className = 'sf-threat-halo__cmring';
  const r = CM_RING_RADIUS_PX;
  const c = CM_RING_CIRCUMFERENCE.toFixed(2);
  el.innerHTML = '<svg viewBox="0 0 30 30" width="30" height="30" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'
    + `<circle cx="15" cy="15" r="${r}" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-width="2"/>`
    + `<circle class="sf-threat-halo__cmring-bloom" cx="15" cy="15" r="${r}" fill="none" stroke="currentColor"`
    + ` stroke-opacity="0.22" stroke-width="5" stroke-linecap="round" transform="rotate(-90 15 15)"`
    + ` stroke-dasharray="${c}" stroke-dashoffset="0"/>`
    + `<circle class="sf-threat-halo__cmring-fill" cx="15" cy="15" r="${r}" fill="none" stroke="currentColor"`
    + ` stroke-opacity="0.8" stroke-width="2" stroke-linecap="round" transform="rotate(-90 15 15)"`
    + ` stroke-dasharray="${c}" stroke-dashoffset="0"/></svg>`;
  const s = el.style;
  s.position = 'absolute';
  s.left = '50%';
  s.top = '50%';
  s.width = '30px';
  s.height = '30px';
  s.margin = '-15px 0 0 -15px';
  s.color = 'var(--k-signal, #e6b478)';
  return el;
}

// The filled circles inside the ring SVG (bloom under core). Browsers parse the innerHTML above,
// so this resolves once and caches; the DOM-mock test harness does not parse HTML, so it degrades
// to null and the test reads the slot's data-cm-frac attribute instead (same number the circles
// would draw).
function cmRingCircles(ring) {
  if (ring._sfCircles === undefined) {
    const query = typeof ring.querySelector === 'function' ? ring.querySelector.bind(ring) : null;
    ring._sfCircles = query
      ? {
        fill: query('.sf-threat-halo__cmring-fill'),
        bloom: query('.sf-threat-halo__cmring-bloom'),
      }
      : { fill: null, bloom: null };
  }
  return ring._sfCircles;
}

// The live-effect word ('JAMMING 4s'): micro-label in the slot's own amber, positioned per edge
// by applyCountermeasureRead (toward frame center, where the halo owns the band). Legibility
// comes from the house black scrim (hudBrackets INK_SHADOW), the same per-glyph scrim every
// chromeless flight readout wears — never a colour glow filter.
function buildCmLabel() {
  const el = document.createElement('div');
  el.className = 'sf-threat-halo__cmlabel';
  const s = el.style;
  s.position = 'absolute';
  s.left = '50%';
  s.top = '50%';
  s.display = 'none';
  s.whiteSpace = 'nowrap';
  s.fontSize = '12px';
  s.letterSpacing = '0.08em';
  s.color = 'var(--k-signal, #e6b478)';
  s.textShadow = INK_SHADOW;
  return el;
}

function setDisplay(el, visible, mode = 'block') {
  const next = visible ? mode : 'none';
  if (el._sfDisplay === next) return;
  el._sfDisplay = next;
  el.style.display = next;
}

function setOpacity(el, opacity) {
  const next = String(opacity);
  if (el._sfOpacity === next) return;
  el._sfOpacity = next;
  el.style.opacity = next;
}

// S11 hunt pulse: a one-shot class on the slot. Cached so the overlay's ordinary passes do no
// classList work unless the pulse actually starts or ends.
function setHuntPulse(el, active) {
  const next = active === true;
  if (el._sfHuntPulse === next) return;
  el._sfHuntPulse = next;
  if (el.classList && typeof el.classList.toggle === 'function') {
    el.classList.toggle('sf-threat-halo__slot--hunt', next);
  }
}

// Quantized numeric early-out: settled chevrons rebuilt translate3d every overlay tick
// just to strcmp _sfTransform. Cache tenths-of-a-px so a still cue skips toFixed + template.
// Picture unchanged (same toFixed(1) rounding).
function setHudTransform(el, x, y) {
  const qx = Math.round(Number(x) * 10);
  const qy = Math.round(Number(y) * 10);
  if (el._sfHudTx === qx && el._sfHudTy === qy) return;
  el._sfHudTx = qx;
  el._sfHudTy = qy;
  const next = `translate3d(${(qx / 10).toFixed(1)}px,${(qy / 10).toFixed(1)}px,0) translate(-50%,-50%)`;
  el._sfTransform = next;
  el.style.transform = next;
}

function setEdge(el, edge) {
  if (el._sfEdge === edge) return;
  el._sfEdge = edge;
  el.setAttribute('data-edge', edge);
}

// Cached data-* writer: identical values skip the DOM mutation entirely.
function setAttr(el, name, value) {
  const next = value == null ? null : String(value);
  const cache = el._sfAttrs || (el._sfAttrs = {});
  if (cache[name] === next) return;
  cache[name] = next;
  if (next === null) el.removeAttribute(name);
  else el.setAttribute(name, next);
}

function createSlot(className, innerHtml) {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  el.style.display = 'none';
  el.innerHTML = innerHtml;
  return el;
}

function createLeanHostileRecord() {
  return {
    lean: true, _sfTag: true, _sfTagKind: true,
    show: false, x: 0, y: 0, edge: EDGE_TOP, deg: 0, opacity: 0.72,
    telegraph: false, telegraphKind: null, color: '', boost: false, huntAt: 0, _sfHuntPulse: false,
    mines: 0, ariaLabel: '', tagShow: false, tagSide: '', tagKind: '', tagDist: '',
    id: null, generation: null, role: 'unknown', token: null, faction: null,
    _sfShownAt: 0, _sfPlacementRead: null,
  };
}

function createLeanMissileRecord() {
  return {
    lean: true, show: false, x: 0, y: 0, edge: EDGE_TOP,
    cm: null, cmFrac: 0, cmLabel: '', cmTowardCenter: false, _sfShownAt: 0,
  };
}

export function createThreatHalo(root, busOrOpts) {
  const noop = { update: () => {}, destroy: () => {}, noteTelegraph() {} };
  if (!root) return noop;
  const bus = busOrOpts && typeof busOrOpts.on === 'function'
    ? busOrOpts
    : (busOrOpts && busOrOpts.bus && typeof busOrOpts.bus.on === 'function' ? busOrOpts.bus : null);

  // Lean presentation (track D, step D3; the HUD passes { lean: true } under SF_RENDER_PATH=lean):
  // the slots are plain records the HUD's marker canvas paints in its one per-frame pass
  // (markerCanvas.drawThreatHaloRecords). Placement, ranking, cues, latches, the ward mark and the
  // harvest all run exactly as on the DOM path; only the element writes go. The layer element stays
  // for the ward attribute and one visually-hidden accessible name for mine-carrying hulls.
  const lean = !!(busOrOpts && typeof busOrOpts.on !== 'function' && busOrOpts.lean === true);

  const layer = document.createElement('div');
  layer.className = 'sf-threat-halo';
  layer.style.display = 'none';
  root.appendChild(layer);

  const missileGlyph = lean ? '' : buildMissileGlyph();
  const attackerChevronGlyph = lean ? '' : buildAttackerChevronGlyph();

  const hostileSlots = new Array(HOSTILE_LIMIT);
  const missileSlots = new Array(MISSILE_LIMIT);
  let leanRecords = null;
  let leanSr = null;
  if (lean) {
    for (let i = 0; i < HOSTILE_LIMIT; i++) hostileSlots[i] = createLeanHostileRecord();
    for (let i = 0; i < MISSILE_LIMIT; i++) missileSlots[i] = createLeanMissileRecord();
    leanRecords = {
      visible: false,
      hostiles: hostileSlots,
      hostileCount: HOSTILE_LIMIT,
      missiles: missileSlots,
      missileCount: MISSILE_LIMIT,
      publication: 0,
    };
    leanSr = document.createElement('span');
    leanSr.className = 'sf-threat-halo__sr';
    if (leanSr.style) {
      leanSr.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden;'
        + 'clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;';
    }
    leanSr.setAttribute('aria-hidden', 'true');
    layer.appendChild(leanSr);
  }
  for (let i = 0; i < (lean ? 0 : HOSTILE_LIMIT); i++) {
    const slot = createSlot('sf-threat-halo__slot sf-threat-halo__slot--arc', '');
    const arc = document.createElement('div');
    arc.className = 'sf-threat-halo__arc';
    arc.innerHTML = attackerChevronGlyph;
    slot.appendChild(arc);
    slot._sfArc = arc;
    slot._sfAttackerChev = arc.firstChild || null;
    const mineCount = document.createElement('span');
    mineCount.className = 'orr-value sf-threat-halo__minecount';
    mineCount.setAttribute('aria-hidden', 'true');
    Object.assign(mineCount.style, {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)',
      display: 'none', fontSize: '12px', lineHeight: '12px', fontVariationSettings: "'wdth' 82",
      color: 'var(--k-red)',
    });
    slot.appendChild(mineCount);
    slot._sfMineCount = mineCount;
    // The kind and distance ride beside the arrow, on the screen side of the edge.
    const tag = document.createElement('span');
    tag.className = 'sf-threat-halo__tag';
    tag.setAttribute('aria-hidden', 'true');
    const tagKind = document.createElement('b');
    tagKind.className = 'sf-threat-halo__tag-kind';
    const tagDist = document.createElement('span');
    tagDist.className = 'sf-threat-halo__tag-dist';
    tag.appendChild(tagKind);
    tag.appendChild(tagDist);
    if (tag.style) tag.style.display = 'none';
    slot.appendChild(tag);
    slot._sfTag = tag;
    slot._sfTagKind = tagKind;
    slot._sfTagDist = tagDist;
    layer.appendChild(slot);
    hostileSlots[i] = slot;
  }

  for (let i = 0; i < (lean ? 0 : MISSILE_LIMIT); i++) {
    const slot = createSlot('sf-threat-halo__slot sf-threat-halo__slot--missile', missileGlyph);
    slot._sfChev = slot.firstChild || null;
    const cmRing = buildCmRing();
    slot.appendChild(cmRing);
    slot._sfCmRing = cmRing;
    const cmLabel = buildCmLabel();
    slot.appendChild(cmLabel);
    slot._sfCmLabel = cmLabel;
    layer.appendChild(slot);
    missileSlots[i] = slot;
  }

  const hostileX = new Float64Array(HOSTILE_LIMIT);
  const hostileY = new Float64Array(HOSTILE_LIMIT);
  const hostileTier = new Int16Array(HOSTILE_LIMIT);
  const hostileTele = new Int16Array(HOSTILE_LIMIT);
  const hostileBucket = new Int16Array(HOSTILE_LIMIT);
  const hostileBand = new Int16Array(HOSTILE_LIMIT);
  const hostileOpacity = new Float64Array(HOSTILE_LIMIT);
  const hostileRole = new Array(HOSTILE_LIMIT);
  const hostileToken = new Array(HOSTILE_LIMIT);
  const hostileFaction = new Array(HOSTILE_LIMIT);
  const hostileId = new Array(HOSTILE_LIMIT);
  const hostileLife = new Array(HOSTILE_LIMIT);
  const hostileBehind = new Uint8Array(HOSTILE_LIMIT);
  const hostileMines = new Int16Array(HOSTILE_LIMIT);
  let hostileCount = 0;
  const telegraphCues = [];
  let busUnsub = null;
  let phaseUnsub = null;
  let huntUnsub = null;
  // S11: entities the wave owner ordered to hunt. The edge arrow pulses once (a 900 ms
  // one-shot class); the map entry expires on its own so a recycled slot never inherits it.
  const huntPulseUntil = new Map();
  // Entity id → latch. Parallel hostile arrays are sorted; the label stays with the id.
  const tetherCutLatches = new Map();
  const tetherPhaseById = new Map();
  let tetherPass = 0;
  let haloTick = 0;
  let haloSim = 0;
  let haloPublication = 0;
  // The pass's player and state, read by the edge tags (kind + distance) in applySlots.
  let haloPlayer = null;
  let haloState = null;
  // Edge tags already seated this pass: a lower-ranked arrow whose tag would cover one keeps
  // its arrow and drops its words. Along-edge spans: a top/bottom tag is a line of text wide.
  const tagEdge = new Array(HOSTILE_LIMIT);
  const tagAlong = new Float64Array(HOSTILE_LIMIT);
  // A pack arriving from one side is one tag that counts it ('Wasp ×3  340 m', the lead arrow's
  // distance) instead of three stacked lines of text down the screen edge; the arrows stay.
  const tagSlot = new Array(HOSTILE_LIMIT);
  const tagKindWord = new Array(HOSTILE_LIMIT);
  const tagDistText = new Array(HOSTILE_LIMIT);
  const tagCount = new Int32Array(HOSTILE_LIMIT);
  // Another tag on the same edge this close is folded away (same kind: counted into one pack
  // tag). The horizontal clear must cover the widest tag the type can produce — 'Wasp ×2 310 m'
  // is ~180 px — or two counted labels seat side by side and read as one run-on line
  // (DEMO-SWARM-UX-2, 'Wasp ×2 310 mWasp 320 m').
  const TAG_CLEAR_ALONG_H = 200;
  const TAG_CLEAR_ALONG_V = 64;
  function applyEdgeTag(slot, i, labelled) {
    const tag = slot._sfTag;
    if (!tag) return labelled;
    const e = haloState && haloState.entities && typeof haloState.entities.get === 'function'
      ? haloState.entities.get(hostileId[i]) : null;
    const p = haloPlayer;
    let show = !!(e && e.pos && p && p.pos);
    const edge = placement.edge;
    const along = edge === EDGE_TOP || edge === EDGE_BOTTOM ? placement.x : placement.y;
    if (show) {
      const clear = edge === EDGE_TOP || edge === EDGE_BOTTOM ? TAG_CLEAR_ALONG_H : TAG_CLEAR_ALONG_V;
      for (let k = 0; k < labelled; k++) {
        if (tagEdge[k] === edge && Math.abs(tagAlong[k] - along) < clear) {
          show = false;
          const word = haloTagWord(e, hostileRole[i]);
          if (tagSlot[k] && tagKindWord[k] === word) tagCount[k] += 1;
          break;
        }
      }
    }
    const kind = show ? haloTagWord(e, hostileRole[i]) : '';
    const dist = show ? haloDistanceText(Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z)) : '';
    // The tag never lands on the HUD: try the screen side of the arrow, then beside it along the
    // edge; a tag that fits nowhere drops its words (the arrow stays). Width is estimated from the
    // text so seating costs no layout read.
    // Three spare characters: a pack's count (' ×3') is written onto this tag after it is seated.
    const side = show ? edgeTagSide(edge, placement.x, placement.y, kind.length + dist.length + 4) : '';
    show = show && side !== '';
    if (slot.lean) {
      slot.tagShow = show;
      if (!show) return labelled;
      slot.tagSide = side;
    } else {
      setDisplay(tag, show, 'inline-flex');
      if (!show) return labelled;
      setAttr(slot, 'data-tag-side', side);
    }
    // Seat and count only. The pack's final word is written once, after every merge.
    tagEdge[labelled] = edge;
    tagAlong[labelled] = along;
    tagSlot[labelled] = slot;
    tagKindWord[labelled] = kind;
    tagDistText[labelled] = dist;
    tagCount[labelled] = 1;
    return labelled + 1;
  }
  function writeSeatedEdgeTags(n) {
    for (let k = 0; k < n; k++) {
      const slot = tagSlot[k];
      if (!slot || !slot._sfTagKind) continue;
      const word = tagKindWord[k] || '';
      const text = tagCount[k] > 1 ? `${word} ×${tagCount[k]}` : word;
      const dist = tagDistText[k] || '';
      if (slot.lean) {
        slot.tagKind = text;
        slot.tagDist = dist;
        continue;
      }
      if (slot._sfTagKindText !== text) {
        slot._sfTagKindText = text;
        slot._sfTagKind.textContent = text;
      }
      if (slot._sfTagDistText !== dist) {
        slot._sfTagDistText = dist;
        slot._sfTagDist.textContent = dist;
      }
    }
  }
  const TAG_ARROW_HALF_PX = 13;
  const TAG_HEIGHT_PX = 20;
  function edgeTagSide(edge, cx, cy, chars) {
    const w = Math.round(chars * 7.4 + 20);
    const h = TAG_HEIGHT_PX;
    const fits = (x, y) => x >= EDGE_CLEAR_PX && y >= EDGE_CLEAR_PX && x + w <= viewportW - EDGE_CLEAR_PX && y + h <= viewportH - EDGE_CLEAR_PX
      && !overlapsReservedOrClear(x, y, w, h);
    const beside = cy - h / 2;
    if (edge === EDGE_TOP || edge === EDGE_BOTTOM) {
      const y = edge === EDGE_TOP ? cy + TAG_ARROW_HALF_PX + 2 : cy - TAG_ARROW_HALF_PX - 2 - h;
      if (fits(cx - w / 2, y)) return 'in';
      // Inward but hung off one side: clears a HUD corner the centred tag would sit on, and never
      // lands on the pack's other arrows along the edge the way a beside tag does.
      if (fits(cx - TAG_ARROW_HALF_PX, y)) return 'in-after';
      if (fits(cx + TAG_ARROW_HALF_PX - w, y)) return 'in-before';
      if (fits(cx + TAG_ARROW_HALF_PX + 4, beside)) return 'after';
      if (fits(cx - TAG_ARROW_HALF_PX - 4 - w, beside)) return 'before';
      return '';
    }
    const x = edge === EDGE_LEFT ? cx + TAG_ARROW_HALF_PX + 4 : cx - TAG_ARROW_HALF_PX - 4 - w;
    return fits(x, beside) ? 'in' : '';
  }
  let lastHarvestIndexVersion = null;
  let lastHarvestAtS = -Infinity;


  const missileX = new Float64Array(MISSILE_LIMIT);
  const missileY = new Float64Array(MISSILE_LIMIT);
  const missileDist = new Float64Array(MISSILE_LIMIT);
  let missileCount = 0;
  let telegraphOpacity = 1;

  const projectionWorld = { x: 0, y: 0, z: 0 };
  const projectionScreen = { x: 0, y: 0, onScreen: false };

  let viewportW = 0;
  let viewportH = 0;
  const clearRect = { x: 0, y: 0, width: 0, height: 0 };
  // Order: ORRERY cluster (rail + dial), right dock, one-voice floor, left context column,
  // top-right utility row, right-edge receipts, the live objective marker —
  // re-projected every update, since it moves with the player — and [7] the Swarm teaching
  // card in the left margin (copied from teachLaneRect every update).
  const reservedRects = [
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 0, height: 0 },
  ];
  const OBJECTIVE_RECT_W = 104;
  const OBJECTIVE_RECT_H = 60;

  function updateObjectiveReservation(state, worldToScreen, width, height) {
    const rect = reservedRects[6];
    const waypoint = state && state.nav && state.nav.waypoint;
    const pos = resolveWaypointPresentationPosition(state, waypoint);
    if (!pos) { rect.width = 0; rect.height = 0; return; }
    projectionWorld.x = pos.x;
    projectionWorld.y = 0;
    projectionWorld.z = pos.z;
    const projected = worldToScreen(projectionWorld, projectionScreen);
    if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) {
      rect.width = 0; rect.height = 0; return;
    }
    // The objective arrow clamps to the same screen edges the arcs patrol (hud.js clamps to
    // 18..w-18 on-screen and hugs the edge band off-screen), so reserve around the clamped point.
    const x = clamp(projected.x, 24, width - 24);
    const y = clamp(projected.y, 24, height - 24);
    rect.width = OBJECTIVE_RECT_W;
    rect.height = OBJECTIVE_RECT_H;
    rect.x = x - rect.width * 0.5;
    rect.y = y - rect.height * 0.5;
  }

  // [7] The Swarm teaching card (round brief, first-sighting and power cards) in the left margin.
  // When round 3 opens, the brief sits exactly where a left-edge attacker chevron rides, and the
  // chevron vanished under it as the first Dart entered. The lane box is padded right and bottom
  // so the chevron slides down the edge to just under the card. A gap to the static furniture
  // above or below that a marker cannot fit through is bridged: the solver pushes a marker to the
  // nearer side of each rect in turn, so two rects closer than one marker bounce it between them
  // until placement gives up and the chevron disappears — the very bug this rect exists to fix.
  const TEACH_PAD_PX = 8;
  const TEACH_BRIDGE_PX = ARC_SPAN_PX + 2 * EDGE_GAP_PX;
  const TEACH_NEIGHBOURS = [3, 0]; // the left context column above, the visor Cluster below
  function updateTeachReservation() {
    const rect = reservedRects[7];
    const src = teachLaneRect;
    if (!(src.width > 0) || !(src.height > 0)
      || !Number.isFinite(src.x) || !Number.isFinite(src.y)) {
      // Zero all four: a stale x/height with width 0 would still cross the left edge band.
      rect.x = 0; rect.y = 0; rect.width = 0; rect.height = 0;
      return;
    }
    rect.x = src.x;
    rect.y = src.y;
    rect.width = src.width + TEACH_PAD_PX;
    rect.height = src.height + TEACH_PAD_PX;
    for (let n = 0; n < TEACH_NEIGHBOURS.length; n++) {
      const other = reservedRects[TEACH_NEIGHBOURS[n]];
      if (!(other.width > 0) || !(other.height > 0)) continue;
      if (!(other.x < rect.x + rect.width && other.x + other.width > rect.x)) continue;
      const top = rect.y;
      const bottom = rect.y + rect.height;
      if (other.y < bottom + TEACH_BRIDGE_PX && other.y + other.height > top - TEACH_BRIDGE_PX) {
        const y0 = Math.min(top, other.y);
        rect.height = Math.max(bottom, other.y + other.height) - y0;
        rect.y = y0;
      }
    }
  }

  const occupiedCount = new Int16Array(4);
  const occupiedCoord = [
    new Float64Array(TOTAL_LIMIT),
    new Float64Array(TOTAL_LIMIT),
    new Float64Array(TOTAL_LIMIT),
    new Float64Array(TOTAL_LIMIT),
  ];
  const occupiedHalf = [
    new Float64Array(TOTAL_LIMIT),
    new Float64Array(TOTAL_LIMIT),
    new Float64Array(TOTAL_LIMIT),
    new Float64Array(TOTAL_LIMIT),
  ];

  const placement = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    edge: EDGE_TOP,
    along: 0,
    halfAlong: 0,
  };

  function expireTelegraphCues(tick, state) {
    let write = 0;
    for (let i = 0; i < telegraphCues.length; i++) {
      const cue = telegraphCues[i];
      if (!cue) continue;
      const cueTick = cue.dangerTell ? doctrineTellPresentationTick(state, cue.dangerTell) : tick;
      if (cueTick > cue.expiresAtTick) continue;
      telegraphCues[write++] = cue;
    }
    telegraphCues.length = write;
  }

  function noteTelegraph(payload, tick) {
    const kind = leftoverTelegraphKind(payload);
    if (!kind) return null;
    const entityId = payload.entityId != null ? payload.entityId
      : (payload.actorId != null ? payload.actorId
        : (payload.sourceId != null ? payload.sourceId
          : (payload.ownerId != null ? payload.ownerId : null)));
    const mineId = payload.mineId != null ? payload.mineId : null;
    if (entityId == null && mineId == null) return null;
    const sourceGeneration = kind === 'detonator_fuse' && Number.isSafeInteger(payload.sourceGeneration)
      ? payload.sourceGeneration : null;
    const startedTick = Number.isInteger(payload.tick) ? payload.tick
      : (Number.isInteger(tick) ? tick : 0);
    const dangerTell = isRequiredDoctrineDangerTell(payload, payload.targetId) ? payload : null;
    const expiresAtTick = startedTick + (dangerTell ? dangerTell.durationTicks : telegraphDurationTicks(payload));
    if (dangerTell && doctrineTellPresentationTick(null, dangerTell) > expiresAtTick) return null;
    if (Number.isInteger(tick) && tick > expiresAtTick) return null;

    for (let i = 0; i < telegraphCues.length; i++) {
      const cue = telegraphCues[i];
      if (!cue) continue;
      const sameEntity = entityId != null && cue.entityId === entityId
        && cue.sourceGeneration === sourceGeneration;
      const sameMine = mineId != null && cue.mineId === mineId;
      if (sameEntity || sameMine) {
        cue.kind = kind;
        cue.entityId = entityId;
        cue.mineId = mineId;
        cue.startedTick = startedTick;
        cue.expiresAtTick = expiresAtTick;
        cue.dangerTell = dangerTell;
        noteTetherPhase(payload, startedTick);
        return cue;
      }
    }

    const next = { kind, entityId, mineId, sourceGeneration, startedTick, expiresAtTick, dangerTell };
    telegraphCues.push(next);
    noteTetherPhase(payload, startedTick);
    return next;
  }

  function noteTetherPhase(payload, tick) {
    if (!payload || payload.entityId == null) return;
    if (payload.doctrineId == null && payload.phase == null) return;
    const open = payload.doctrineId === TETHER_CUT_DOCTRINE && TETHER_CUT_PHASES.has(payload.phase);
    if (!open) {
      tetherPhaseById.delete(payload.entityId);
      return;
    }
    const started = Number.isInteger(tick) ? tick
      : (Number.isInteger(payload.tick) ? payload.tick : 0);
    tetherPhaseById.set(payload.entityId, { phase: payload.phase, tick: started });
  }

  function liveTetherPhase(entityId) {
    const row = tetherPhaseById.get(entityId);
    if (!row) return null;
    if (Number.isInteger(haloTick) && haloTick - row.tick > TETHER_CUT_WINDOW_TICKS) {
      tetherPhaseById.delete(entityId);
      return null;
    }
    return row.phase;
  }

  // A dart that egresses, reforms, or re-acquires is done announcing: the fuse cue retires
  // with the phase change rather than lingering to the end of its declared window. (A fused
  // hull still inside its own blast ring keeps its mark through detonatorFuseThreat's
  // proximity band — that part is a physics fact, not an announce.)
  function dropDetonatorCueOnDisarm(payload) {
    if (!payload || payload.entityId == null || payload.doctrineId !== DETONATOR_RUN_DOCTRINE) return;
    if (DETONATOR_ARMED_PHASES.has(payload.phase)) return;
    for (let i = 0; i < telegraphCues.length; i++) {
      const cue = telegraphCues[i];
      if (cue && cue.entityId === payload.entityId && cue.kind === 'detonator_fuse'
          && (!cue.dangerTell || (isDoctrineDangerTellEnd(payload, cue.dangerTell.targetId)
            && doctrineDangerTellEnds(cue.dangerTell, payload)))
          && !(Number.isSafeInteger(payload.tick) && payload.tick < cue.startedTick)
          && !(payload.sourceGeneration != null && cue.sourceGeneration != null
            && payload.sourceGeneration !== cue.sourceGeneration)) {
        telegraphCues.splice(i, 1);
        return;
      }
    }
  }

  // Tokens come from the hull and the live window only — never from a plan id.
  function tetherCutReadFor(entity, cue) {
    const data = (entity && entity.data) || {};
    const ai = data.ai || {};
    const doctrineId = ai.combatDoctrineId || data.combatDoctrineId || entity.combatDoctrineId || null;
    const phase = ai.doctrinePhase || data.doctrinePhase || liveTetherPhase(entity && entity.id) || null;
    const explicit = entity.cutWindow === true || data.cutWindow === true || ai.cutWindow === true;
    const phaseWindow = TETHER_CUT_PHASES.has(phase);
    const telegraphLive = !!(cue && cue.kind === 'attach_spool');
    const commitVisible = !!(data._cutterCommit) && (telegraphLive || phaseWindow);
    const cutWindow = doctrineId === TETHER_CUT_DOCTRINE && (explicit || phaseWindow || commitVisible);
    const silhouette = data.silhouette || entity.silhouette || null;
    let telegraphKind = cue && cue.kind ? cue.kind : null;
    if (cutWindow && telegraphKind !== 'attach_spool' && data.telegraph && data.telegraph.cue === 'attach_spool'
        && (phaseWindow || explicit)) {
      telegraphKind = 'attach_spool';
    }
    const verb = cutWindow && telegraphKind === 'attach_spool' && silhouette ? 'cut_line' : null;
    return { doctrineId, cutWindow, silhouette, telegraphKind, verb };
  }

  function rememberTetherCut(entity, cue) {
    const id = entity && entity.id;
    if (id == null) return;
    let latch = tetherCutLatches.get(id);
    if (!latch) {
      latch = {};
      tetherCutLatches.set(id, latch);
    }
    latch._pass = tetherPass;
    stepTetherCutHalo(latch, tetherCutReadFor(entity, cue));
    if (!latch._tetherCutLatch) tetherCutLatches.delete(id);
  }

  function pruneTetherCutLatches() {
    for (const [id, latch] of tetherCutLatches) {
      if (latch._pass !== tetherPass) tetherCutLatches.delete(id);
    }
  }

  function cueForIds(entityId, mineId, generation) {
    for (let i = 0; i < telegraphCues.length; i++) {
      const cue = telegraphCues[i];
      if (!cue) continue;
      if (entityId != null && cue.entityId === entityId
          && (cue.sourceGeneration == null || cue.sourceGeneration === generation)) return cue;
      if (mineId != null && cue.mineId === mineId) return cue;
    }
    return null;
  }

  function harvestLeftoverTelegraphs(state, tick) {
    const index = state && state.entityIndex;
    // Gate on ready: ensureEntityIndex sets the version flag with empty buckets before the first
    // reconcile, and repairEntityIndex can reset ready mid-run — scanning those empty buckets
    // would drop live hazards entityList still holds.
    const buckets = entityIndexReady(state)
      ? [index.mines, index.vectorMines, index.snares, index.shipLike, index.projectiles]
      : [state && state.entityList];
    for (let b = 0; b < buckets.length; b++) {
      const list = buckets[b];
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
      if (!entity || entity.alive === false) continue;
      const data = entity.data || {};
      if (entity.type === 'mine' || data.kind === 'mine' || data.mine === true) {
        if (data.triggered) continue;
        const placedTick = placedTickFromSimTime(state, data.placedAt);
        noteTelegraph({
          entityId: data.ownerId != null ? data.ownerId : entity.ownerId,
          mineId: entity.id,
          kind: 'wake_mines',
          durationTicks: liveHazardDurationTicks(tick, placedTick),
          tick: placedTick,
        }, tick);
        continue;
      }
      if (data.kind === 'transverse_snare_hazard') {
        const placedTick = Number.isInteger(data.spawnTick)
          ? data.spawnTick
          : placedTickFromSimTime(state, data.placedAt);
        noteTelegraph({
          entityId: data.ownerId != null ? data.ownerId : entity.ownerId,
          kind: 'attach_spool',
          durationTicks: liveHazardDurationTicks(tick, placedTick),
          tick: placedTick,
        }, tick);
        continue;
      }
      const pending = data.ai && data.ai._attackTelegraph;
      if (pending && Number.isFinite(pending.until) && Number.isFinite(state.simTime)
          && state.simTime < pending.until) {
        noteTelegraph({
          entityId: entity.id,
          kind: pending.kind || 'engine_flare',
          durationTicks: TELEGRAPH_CUE_TICKS,
          tick,
        }, tick);
      }
      }
    }
  }

  if (bus) {
    busUnsub = bus.on('ai:telegraph', (payload) => {
      const tick = payload && Number.isInteger(payload.tick) ? payload.tick : 0;
      noteTelegraph(payload || {}, tick);
    }, { committedPresentation: true });
    phaseUnsub = bus.on('ai:doctrinePhase', (payload) => {
      const tick = payload && Number.isInteger(payload.tick) ? payload.tick : haloTick;
      noteTetherPhase(payload, tick);
      dropDetonatorCueOnDisarm(payload);
    }, { committedPresentation: true });
    // S11: the last few hostiles receive their hunt order. Pulse each named off-screen arrow
    // once — the pilot learns the tail is burning in before it re-enters the frame. The class
    // is removed by applySlots after the window; reduced-motion CSS holds it steady instead.
    huntUnsub = bus.on('swarm:hunt', (payload) => {
      const ids = payload && Array.isArray(payload.ids) ? payload.ids : [];
      if (!ids.length) return;
      const until = performance.now() + 900;
      for (const id of ids) huntPulseUntil.set(String(id), until);
    }, { committedPresentation: true });
  }

  // Reuse the HUD's immutable obstacle snapshot. Both the chevron and its tag need
  // to move around a toast, even when only the tag reaches into the card.
  let layoutHudSize = 1;
  let layoutObstacles = null;
  let utilityBottom = 0;
  function refreshLayout(width, height, hudSize, obstacles) {
    if (width === viewportW && height === viewportH && hudSize === layoutHudSize
      && obstacles === layoutObstacles) return;
    viewportW = width;
    viewportH = height;
    layoutHudSize = hudSize;
    layoutObstacles = obstacles;
    utilityBottom = 0;
    layoutThreatHaloZones(width, height, hudSize, reservedRects, clearRect);
    if (!obstacles) return;
    const band = reservedRects[4], stack = reservedRects[5];
    let top = height, bottom = 0, left = width;
    for (const box of obstacles) {
      if (box.owner === 'utility') {
        band.x = Math.min(band.x, box.left - EDGE_GAP_PX);
        band.width = width - band.x;
        band.height = utilityBottom = box.bottom;
        // Leave one line below these arrows. A sideways tag would cover the
        // second chevron of a pair on a short screen.
        const tagBottom = utilityBottom + EDGE_CENTER_PX + TAG_ARROW_HALF_PX + 2 + TAG_HEIGHT_PX;
        if (tagBottom > clearRect.y) {
          clearRect.height -= tagBottom - clearRect.y;
          clearRect.y = tagBottom;
        }
      } else if ((box.owner === 'receipt' || box.owner === 'decision') && box.left >= width / 2) {
        left = Math.min(left, box.left);
        top = Math.min(top, box.top);
        bottom = Math.max(bottom, box.bottom);
      }
    }
    if (bottom <= top) return;
    stack.x = left;
    stack.width = width - left;
    // Bridge an unusable slit so the solver cannot bounce between the two plates.
    stack.y = top - band.height < ARC_SPAN_PX + 2 * EDGE_GAP_PX ? 0 : top;
    stack.height = bottom - stack.y;
  }

  function resetOccupancy() {
    occupiedCount[0] = 0;
    occupiedCount[1] = 0;
    occupiedCount[2] = 0;
    occupiedCount[3] = 0;
  }

  function registerOccupancy(edge, along, halfAlong) {
    const edgeIndex = edgeToIndex(edge);
    const n = occupiedCount[edgeIndex];
    if (n >= TOTAL_LIMIT) return;
    occupiedCoord[edgeIndex][n] = along;
    occupiedHalf[edgeIndex][n] = halfAlong;
    occupiedCount[edgeIndex] = n + 1;
  }

  function overlapsReservedOrClear(x, y, width, height) {
    if (rectsOverlap(x, y, width, height, clearRect)) return true;
    for (let i = 0; i < reservedRects.length; i++) {
      if (rectsOverlap(x, y, width, height, reservedRects[i])) return true;
    }
    return false;
  }

  function resolvePlacement(projectedX, projectedY, missile, wide) {
    if (!Number.isFinite(projectedX) || !Number.isFinite(projectedY)) return false;

    const centerX = viewportW * 0.5;
    const centerY = viewportH * 0.5;
    let dx = projectedX - centerX;
    let dy = projectedY - centerY;
    if (Math.abs(dx) + Math.abs(dy) < 0.001) dy = -1;

    const extentX = Math.max(1, centerX - EDGE_CENTER_PX);
    const extentY = Math.max(1, centerY - EDGE_CENTER_PX);
    const tx = Math.abs(dx) > 0.001 ? extentX / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 0.001 ? extentY / Math.abs(dy) : Infinity;

    let edge;
    let along;
    // The bearing belongs to the full viewport, as offscreenShooterMarker reports it.
    // The chip inset only positions the glyph; using its smaller aspect ratio to choose
    // a side flips near-corner shooters onto an adjacent edge on rectangular viewports.
    if (Math.abs(dx) / Math.max(1, centerX) >= Math.abs(dy) / Math.max(1, centerY)) {
      edge = dx < 0 ? EDGE_LEFT : EDGE_RIGHT;
      along = centerY + dy * tx;
    } else {
      edge = dy < 0 ? EDGE_TOP : EDGE_BOTTOM;
      along = centerX + dx * ty;
    }

    const horizontal = edge === EDGE_TOP || edge === EDGE_BOTTOM;
    // A live countermeasure read adds the effect word beside the chevron ALONG the edge, so the
    // occupancy/reserved-rect solver must see that footprint, not just the 22px glyph.
    const alongGrow = missile && wide ? CM_LABEL_ALONG_PX : 0;
    const width = missile ? MISSILE_SIZE_PX + (horizontal ? alongGrow : 0) : (horizontal ? ARC_SPAN_PX : ARC_DEPTH_PX);
    const height = missile ? MISSILE_SIZE_PX + (horizontal ? 0 : alongGrow) : (horizontal ? ARC_DEPTH_PX : ARC_SPAN_PX);
    const halfAlong = horizontal ? width * 0.5 : height * 0.5;
    const halfCross = horizontal ? height * 0.5 : width * 0.5;

    const axisLimit = horizontal ? viewportW : viewportH;
    // The rotating 26 px attacker chevron reaches 13 * sqrt2 at any bearing; a missile glyph/label
    // only turns in 90-degree steps, so it keeps its real half span. EDGE_CLEAR_PX (6) stays clear
    // past either reach.
    const alongReach = edgeMarkerAlongReachPx(missile, halfAlong);
    let minAlong = Math.max(halfAlong + EDGE_GAP_PX, alongReach);
    let maxAlong = axisLimit - Math.max(halfAlong + EDGE_GAP_PX, alongReach);
    if (!(maxAlong > minAlong)) return false;
    along = clamp(along, minAlong, maxAlong);

    // The utility row can run into the centre voice strip. Keep that bearing
    // just below the buttons instead of bouncing between two adjacent boxes.
    const underRow = edge === EDGE_TOP && utilityBottom && along + alongReach >= reservedRects[4].x;
    const fixedCross = horizontal
      ? (edge === EDGE_TOP ? EDGE_CENTER_PX + (underRow ? utilityBottom : 0) : viewportH - EDGE_CENTER_PX)
      : (edge === EDGE_LEFT ? EDGE_CENTER_PX : viewportW - EDGE_CENTER_PX);

    for (let pass = 0; pass < 8; pass++) {
      let moved = false;

      for (let i = 0; i < reservedRects.length; i++) {
        const rect = reservedRects[i];
        const crossMin = fixedCross - halfCross;
        const crossMax = fixedCross + halfCross;
        const overlapsCross = horizontal
          ? (crossMin < rect.y + rect.height && crossMax > rect.y)
          : (crossMin < rect.x + rect.width && crossMax > rect.x);
        if (!overlapsCross) continue;

        const start = (horizontal ? rect.x : rect.y) - halfAlong - EDGE_GAP_PX;
        const end = (horizontal ? rect.x + rect.width : rect.y + rect.height) + halfAlong + EDGE_GAP_PX;
        if (along <= start || along >= end) continue;

        const left = start - 0.25;
        const right = end + 0.25;
        const canLeft = left >= minAlong;
        const canRight = right <= maxAlong;
        if (!canLeft && !canRight) return false;
        along = canLeft && canRight
          ? (Math.abs(along - left) <= Math.abs(right - along) ? left : right)
          : (canLeft ? left : right);
        // Keep a pack on the chosen side of a toast. Otherwise the next arrow
        // can bounce between its neighbour and the card and disappear.
        if (rect === reservedRects[5]) {
          if (along === left) maxAlong = left;
          else minAlong = right;
        }
        moved = true;
      }

      const edgeIndex = edgeToIndex(edge);
      const occupiedN = occupiedCount[edgeIndex];
      for (let i = 0; i < occupiedN; i++) {
        const center = occupiedCoord[edgeIndex][i];
        const otherHalf = occupiedHalf[edgeIndex][i];
        const span = otherHalf + halfAlong + EDGE_GAP_PX;
        const start = center - span;
        const end = center + span;
        if (along <= start || along >= end) continue;

        const left = start - 0.25;
        const right = end + 0.25;
        const canLeft = left >= minAlong;
        const canRight = right <= maxAlong;
        if (!canLeft && !canRight) return false;
        along = canLeft && canRight
          ? (Math.abs(along - left) <= Math.abs(right - along) ? left : right)
          : (canLeft ? left : right);
        moved = true;
      }

      if (!moved) break;
      along = clamp(along, minAlong, maxAlong);
      if (pass === 7) return false;
    }

    const x = horizontal ? along : fixedCross;
    const y = horizontal ? fixedCross : along;
    const left = x - width * 0.5;
    const top = y - height * 0.5;
    if (overlapsReservedOrClear(left, top, width, height)) return false;

    placement.x = x;
    placement.y = y;
    placement.width = width;
    placement.height = height;
    placement.edge = edge;
    placement.along = along;
    placement.halfAlong = halfAlong;
    registerOccupancy(edge, along, halfAlong);
    return true;
  }

  function clearSlotTelegraph(slot) {
    if (!slot) return;
    setAttr(slot, 'data-telegraph-kind', null);
    setAttr(slot, 'data-entity-id', null);
    setAttr(slot, 'data-armed-mines', null);
    setDisplay(slot._sfMineCount, false);
    setAttr(slot, 'aria-hidden', 'true');
    setAttr(slot, 'role', null);
    setAttr(slot, 'data-placement-read', null);
    slot._sfPlacementRead = null;
    if (slot.className && slot.className.indexOf(SLOT_TELEGRAPH_CLASS) !== -1) {
      slot.className = slot.className.replace(` ${SLOT_TELEGRAPH_CLASS}`, '').replace(SLOT_TELEGRAPH_CLASS, '');
    }
    setForceHue(slot, slot._sfArc, null, null);
    setAttr(slot, 'aria-label', null);
  }

  // The cue paints itself from the authored force palette (PQ-161.02): channel attribute for the
  // rules layer, inline colour + border so the palette hex drives the WHOLE instrument — the
  // carriage's wash, hairline, ticks and bloom all read currentColor (hudStyles), so one inline
  // write retints border and shading together.
  function setForceHue(slot, arc, channel, hex) {
    if (!slot) return;
    const channelKey = channel || '';
    if (slot._sfForceChannel !== channelKey) {
      slot._sfForceChannel = channelKey;
      if (channelKey) slot.setAttribute('data-force-channel', channelKey);
      else slot.removeAttribute('data-force-channel');
    }
    if (!arc) return;
    const colorKey = hex || '';
    if (arc._sfForceColor !== colorKey) {
      arc._sfForceColor = colorKey;
      arc.style.borderColor = colorKey;
      arc.style.color = colorKey;
    }
  }

  function hideAllSlots() {
    if (lean) {
      for (let i = 0; i < HOSTILE_LIMIT; i++) {
        hideLeanHostile(hostileSlots[i]);
        hostileSlots[i]._sfShownAt = 0;
      }
      for (let i = 0; i < MISSILE_LIMIT; i++) {
        missileSlots[i].show = false;
        missileSlots[i]._sfShownAt = 0;
      }
      leanRecords.visible = false;
      writeLeanAccessibleName();
      return;
    }
    for (let i = 0; i < HOSTILE_LIMIT; i++) {
      clearSlotTelegraph(hostileSlots[i]);
      setDisplay(hostileSlots[i], false);
      hostileSlots[i]._sfShownAt = 0;
    }
    for (let i = 0; i < MISSILE_LIMIT; i++) {
      setDisplay(missileSlots[i], false);
      missileSlots[i]._sfShownAt = 0;
    }
    setDisplay(layer, false);
  }

  // Full lexicographic rank over the parallel candidate arrays. Every key after tier is coarse
  // (a boolean, a 3-step bucket, a 650 WU band) or the immutable id, so two candidates that swap
  // raw distance inside one band keep their order — the arcs stop reshuffling.
  function candidateOutranks(i, j) {
    if (hostileTier[i] !== hostileTier[j]) return hostileTier[i] > hostileTier[j];
    if (hostileTele[i] !== hostileTele[j]) return hostileTele[i] > hostileTele[j];
    if (hostileBucket[i] !== hostileBucket[j]) return hostileBucket[i] > hostileBucket[j];
    if (hostileBand[i] !== hostileBand[j]) return hostileBand[i] < hostileBand[j];
    return String(hostileId[i]) < String(hostileId[j]);
  }

  function outranksSlot(i, tier, tele, bucket, band, id) {
    if (tier !== hostileTier[i]) return tier > hostileTier[i];
    if (tele !== hostileTele[i]) return tele > hostileTele[i];
    if (bucket !== hostileBucket[i]) return bucket > hostileBucket[i];
    if (band !== hostileBand[i]) return band < hostileBand[i];
    return String(id) < String(hostileId[i]);
  }

  function pushHostileCandidate(x, y, tier, tele, bucket, band, opacity, role = 'unknown', token = 'token_silhouette_standard', faction = null, id = null, life = null, behind = false, armedMines = 0) {
    if (hostileCount < HOSTILE_LIMIT) {
      const i = hostileCount++;
      hostileX[i] = x;
      hostileY[i] = y;
      hostileTier[i] = tier;
      hostileTele[i] = tele;
      hostileBucket[i] = bucket;
      hostileBand[i] = band;
      hostileOpacity[i] = opacity;
      hostileRole[i] = role;
      hostileToken[i] = token;
      hostileFaction[i] = faction;
      hostileId[i] = id;
      hostileLife[i] = life;
      hostileBehind[i] = behind ? 1 : 0;
      hostileMines[i] = armedMines;
      return;
    }

    let worst = 0;
    for (let i = 1; i < HOSTILE_LIMIT; i++) {
      if (candidateOutranks(worst, i)) worst = i;
    }
    if (!outranksSlot(worst, tier, tele, bucket, band, id)) return;

    hostileX[worst] = x;
    hostileY[worst] = y;
    hostileTier[worst] = tier;
    hostileTele[worst] = tele;
    hostileBucket[worst] = bucket;
    hostileBand[worst] = band;
    hostileOpacity[worst] = opacity;
    hostileRole[worst] = role;
    hostileToken[worst] = token;
    hostileFaction[worst] = faction;
    hostileId[worst] = id;
    hostileLife[worst] = life;
    hostileBehind[worst] = behind ? 1 : 0;
    hostileMines[worst] = armedMines;
  }

  function pushMissileCandidate(x, y, dist) {
    if (missileCount < MISSILE_LIMIT) {
      const i = missileCount++;
      missileX[i] = x;
      missileY[i] = y;
      missileDist[i] = dist;
      return;
    }

    let worst = 0;
    for (let i = 1; i < MISSILE_LIMIT; i++) {
      if (missileDist[i] > missileDist[worst]) worst = i;
    }
    if (dist >= missileDist[worst]) return;

    missileX[worst] = x;
    missileY[worst] = y;
    missileDist[worst] = dist;
  }

  function sortHostileCandidates() {
    for (let i = 0; i < hostileCount - 1; i++) {
      let best = i;
      for (let j = i + 1; j < hostileCount; j++) {
        if (candidateOutranks(j, best)) best = j;
      }
      if (best === i) continue;
      const tx = hostileX[i];
      const ty = hostileY[i];
      const tt = hostileTier[i];
      const tl = hostileTele[i];
      const tb = hostileBucket[i];
      const td = hostileBand[i];
      const to = hostileOpacity[i];
      const tr = hostileRole[i];
      const tk = hostileToken[i];
      const tf = hostileFaction[i];
      const tid = hostileId[i];
      const tLife = hostileLife[i];
      const tBehind = hostileBehind[i];
      const tMines = hostileMines[i];
      hostileX[i] = hostileX[best];
      hostileY[i] = hostileY[best];
      hostileTier[i] = hostileTier[best];
      hostileTele[i] = hostileTele[best];
      hostileBucket[i] = hostileBucket[best];
      hostileBand[i] = hostileBand[best];
      hostileOpacity[i] = hostileOpacity[best];
      hostileRole[i] = hostileRole[best];
      hostileToken[i] = hostileToken[best];
      hostileFaction[i] = hostileFaction[best];
      hostileId[i] = hostileId[best];
      hostileLife[i] = hostileLife[best];
      hostileBehind[i] = hostileBehind[best];
      hostileMines[i] = hostileMines[best];
      hostileX[best] = tx;
      hostileY[best] = ty;
      hostileTier[best] = tt;
      hostileTele[best] = tl;
      hostileBucket[best] = tb;
      hostileBand[best] = td;
      hostileOpacity[best] = to;
      hostileRole[best] = tr;
      hostileToken[best] = tk;
      hostileFaction[best] = tf;
      hostileId[best] = tid;
      hostileLife[best] = tLife;
      hostileBehind[best] = tBehind;
      hostileMines[best] = tMines;
    }
  }

  function sortMissileCandidates() {
    for (let i = 0; i < missileCount - 1; i++) {
      let best = i;
      for (let j = i + 1; j < missileCount; j++) {
        if (missileDist[j] < missileDist[best]) best = j;
      }
      if (best === i) continue;
      const tx = missileX[i];
      const ty = missileY[i];
      const td = missileDist[i];
      missileX[i] = missileX[best];
      missileY[i] = missileY[best];
      missileDist[i] = missileDist[best];
      missileX[best] = tx;
      missileY[best] = ty;
      missileDist[best] = td;
    }
  }

  // Indexed buckets are a derived presentation cache. A same-length entity replacement can
  // leave an old object in `ships` until the next index rebuild, and a worker mirror can briefly
  // expose a row before its transported occupant token lands. Treat the bucket entry as an ID
  // hint and resolve the current map object before any geometry/hostility work. Edge markers
  // carry a publication identity that the player-truth reader binds exactly, so the current map
  // entry must be a live ship with the safe generation explicitly transported by the sim lane.
  function resolveIndexedHostileEntity(state, candidate) {
    if (!state || !candidate || candidate.id == null) return null;
    const entities = state.entities;
    if (!entities || typeof entities.get !== 'function') return null;
    const current = entities.get(candidate.id);
    if (!current || current.id !== candidate.id
      || current.alive === false || current.type !== 'ship' || !current.pos
      || !Number.isSafeInteger(current.occupantGeneration)) return null;
    return current;
  }

  // The hostile roster (who is a hostile ship in halo range, and the per-hull facts the label
  // reads: tier, role, silhouette, faction, armed-mine count) is rebuilt at the HUD contact-marks
  // rate (hudRates.js) or the moment the entity index changes membership. Every frame only
  // re-projects that roster and writes the edge marks, so the marks still track the picture.
  const HOSTILE_ROSTER_INTERVAL_S = 1 / HUD_RATES.contactMarks;
  const hostileRoster = [];
  let hostileRosterCount = 0;
  let hostileRosterVersion = undefined;
  let hostileRosterAtS = -Infinity;
  let hostileRosterPlayer = null;
  function hostileRosterDue(player, state) {
    const index = state.entityIndex;
    // The roster's domain is the ship-like lane, so it latches that lane's membership counter (and
    // the lane epoch a clear bumps), not the global version every bullet spawn and expiry moves:
    // under fire the global key forced a full census rebuild on every frame.
    const marked = entityIndexMarked(index);
    const lanes = marked ? index.laneVersions : null;
    const version = lanes ? `${index.laneEpoch | 0}:${lanes.shipLike | 0}` : marked ? index.version : null;
    const simT = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (player !== hostileRosterPlayer || version !== hostileRosterVersion
      || simT - hostileRosterAtS >= HOSTILE_ROSTER_INTERVAL_S || simT < hostileRosterAtS) {
      hostileRosterPlayer = player;
      hostileRosterVersion = version;
      hostileRosterAtS = simT;
      return true;
    }
    return false;
  }
  // A replaced occupant (same id, new life) must never publish the stale object: one Map lookup
  // per rostered hull catches it the frame it happens and rebuilds at once.
  function hostileRosterStale(state) {
    for (let i = 0; i < hostileRosterCount; i++) {
      const slot = hostileRoster[i];
      if (slot.indexed && resolveIndexedHostileEntity(state, slot.entity) !== slot.entity) return true;
    }
    return false;
  }
  function rebuildHostileRoster(player, state) {
    hostileRosterCount = 0;
    // Ship-like contacts + hostility come from the shared per-tick census
    // (src/ui/contactCensus.js) instead of a private bucket walk: the combat HUD's contact
    // marks and the roster scan the same set this frame. Rows are treated as id hints exactly
    // like the old index.ships bucket — resolved to the live map entity before use.
    const census = contactCensus(state, player);
    // The derived index is still the fail-closed publication gate the player-truth reader binds:
    // a bucket row whose live occupant has no transported generation must not appear at all,
    // even when the census walked the entity list instead of the stale bucket.
    const indexedShips = !!(entityIndexMarked(state.entityIndex)
      && Array.isArray(state.entityIndex.ships));

    for (let i = 0; i < census.rows.length; i++) {
      const row = census.rows[i];
      let entity = row.e;
      if ((census.indexed || indexedShips) && entity !== player) {
        entity = resolveIndexedHostileEntity(state, entity);
      }
      if (!entity || entity === player || entity.alive === false || entity.type !== 'ship' || !entity.pos) continue;
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const distSq = entity === row.e ? row.distSq : dx * dx + dz * dz;
      // A margin past the halo range: a hull closing in between rebuilds is already on the roster
      // when the per-frame pass checks the exact range.
      if (distSq > HALO_RANGE_SQ * 1.21) continue;
      // row.hostile was computed on the bucket entry; when the index hint resolved to a
      // replacement object the live entity's hostility is the one that counts (the old code
      // checked the resolved entity too).
      const hostile = entity === row.e ? row.hostile : isHostileToPlayer(entity, player.team, state);
      if (!hostile) continue;
      const occRule = resolveEntityOccupationalRule(entity);
      let slot = hostileRoster[hostileRosterCount];
      if (!slot) hostileRoster[hostileRosterCount] = slot = { entity: null, indexed: false, tier: 0, role: '', token: '', faction: null, mineLayer: false };
      hostileRosterCount += 1;
      slot.entity = entity;
      slot.indexed = !!(census.indexed || indexedShips);
      slot.tier = contactThreatTier(entity, true);
      slot.role = occRule ? occRule.role : (entity.role || (entity.data && (entity.data.role || entity.data.trafficRole)) || 'unknown');
      slot.token = occRule ? occRule.silhouetteToken : 'token_silhouette_standard';
      slot.faction = entity.factionId || (entity.data && entity.data.factionId) || null;
      slot.mineLayer = isMineLayerHaloEntity(entity);
    }
    for (let i = hostileRosterCount; i < hostileRoster.length; i++) hostileRoster[i].entity = null;
  }

  function collectHostiles(player, state, worldToScreen) {
    hostileCount = 0;
    tetherPass += 1;
    if (hostileRosterDue(player, state) || hostileRosterStale(state)) rebuildHostileRoster(player, state);
    const playerVelX = player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0;
    const playerVelZ = player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0;
    for (let i = 0; i < hostileRosterCount; i++) {
      const slot = hostileRoster[i];
      const entity = slot.entity;
      if (!entity || entity.alive === false || !entity.pos) continue;
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > HALO_RANGE_SQ) continue;

      readPresentedWorldPosition(state, entity, projectionWorld);
      const projected = worldToScreen(projectionWorld, projectionScreen);
      const cue = cueForIds(entity.id, null, entity.occupantGeneration);
      const telegraphed = !!cue;
      if (!projected) continue;
      // Behind the camera the perspective divide mirrors both axes; un-mirror around the
      // viewport centre so an edge mark crossed during a hard turn names the side the contact
      // actually sits on instead of teleporting to the opposite edge.
      const frameW = viewportW || 1280;
      const frameH = viewportH || 720;
      const sx = projected.behind === true ? frameW - projected.x : projected.x;
      const sy = projected.behind === true ? frameH - projected.y : projected.y;
      // G4: an in-frame attacker gets no edge mark, even when it is telegraphing.
      // One mark per shooter, never one per projectile. The detonator dart mounts no
      // weapons, so the shooter's contract alone would refuse it — a lit fuse, or a
      // fused hull inside its own blast ring, counts as its shot.
      const marker = offscreenShooterMarker({
        alive: entity.alive !== false,
        canShoot: hostileCanShoot(entity) || detonatorFuseThreat(entity, cue, distSq),
        onScreen: projected.onScreen === true,
        screenX: sx,
        screenY: sy,
        frameWidth: frameW,
        frameHeight: frameH,
      });
      if (!marker) continue;
      rememberTetherCut(entity, cue);

      const dist = Math.sqrt(distSq);
      const evx = entity.vel && Number.isFinite(entity.vel.x) ? entity.vel.x : 0;
      const evz = entity.vel && Number.isFinite(entity.vel.z) ? entity.vel.z : 0;
      const relX = evx - playerVelX;
      const relZ = evz - playerVelZ;
      const closing = -((relX * dx + relZ * dz) / Math.max(1, dist));
      const closure = clamp(closing / HOSTILE_CLOSING_FOR_MAX, 0, 1);
      const opacity = HOSTILE_OPACITY_BASE + closure * (HOSTILE_OPACITY_MAX - HOSTILE_OPACITY_BASE);
      pushHostileCandidate(
        sx, sy, slot.tier,
        telegraphed ? 1 : 0, closingBucketOf(closing), Math.floor(dist / DIST_BAND_WU),
        opacity, slot.role, slot.token, slot.faction, entity.id, entity.occupantGeneration ?? null, projected.behind === true,
        // FIGHT-11 — the layer's live screen, counted where the label is read: armed
        // hulls only, and only for the mine-layer doctrine. Every other hull passes 0,
        // so its label never carries a count.
        slot.mineLayer ? countArmedOwnerMines(state, entity.id) : 0,
      );
    }

    sortHostileCandidates();
    pruneTetherCutLatches();
  }

  function collectMissiles(player, state, worldToScreen) {
    missileCount = 0;
    const index = state.entityIndex;
    const projectiles = entityIndexMarked(index) && Array.isArray(index.projectiles)
      ? index.projectiles
      : (state.entityList || []);

    for (let i = 0; i < projectiles.length; i++) {
      const entity = projectiles[i];
      if (!entity || entity.alive === false || entity.type !== 'projectile' || !entity.pos) continue;
      const data = entity.data;
      if (!data || data.kind !== 'missile' || data.targetId !== player.id) continue;

      projectionWorld.x = entity.pos.x;
      projectionWorld.y = 0;
      projectionWorld.z = entity.pos.z;
      const projected = worldToScreen(projectionWorld, projectionScreen);
      if (!projected || projected.onScreen) continue;

      // Same behind-camera un-mirror as the hostile arcs (see collectHostiles).
      const sx = projected.behind === true ? (viewportW || 1280) - projected.x : projected.x;
      const sy = projected.behind === true ? (viewportH || 720) - projected.y : projected.y;
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      pushMissileCandidate(sx, sy, dist);
    }

    sortMissileCandidates();
  }

  // The effect word sits between the chevron and the screen's center along the edge — the band
  // toward the corners carries HUD furniture; toward center is where the halo owns space.
  function cmLabelTransform(edge, along) {
    const axisMax = (edge === EDGE_LEFT || edge === EDGE_RIGHT) ? viewportH : viewportW;
    const towardCenter = along * 2 >= axisMax;
    if (edge === EDGE_TOP || edge === EDGE_BOTTOM) {
      return towardCenter ? 'translate(calc(-100% - 15px), -50%)' : 'translate(15px, -50%)';
    }
    // A side-edge glyph's cross position is fixed 25 px in, so centre-aligning a wide word there
    // would paint it past the screen edge. Anchor the word to the glyph's inner side instead: on
    // the left edge it starts at the glyph, on the right edge it ends at the glyph. The vertical
    // offset still picks the band toward frame centre.
    if (edge === EDGE_LEFT) {
      return towardCenter ? 'translate(0, calc(-100% - 15px))' : 'translate(0, 15px)';
    }
    return towardCenter ? 'translate(-100%, calc(-100% - 15px))' : 'translate(-100%, 15px)';
  }

  // The countermeasure read, applied to one visible missile slot: socket ring (full = the answer
  // exists, sweeping back from empty while the recharge runs), dimmed chevron while the answer
  // is unavailable, and the live-effect word with its seconds ceiling. All writes go through the
  // cached setters so a settled read costs no DOM traffic.
  function applyCountermeasureRead(slot, cmState, placement) {
    setAttr(slot, 'data-cm', cmState ? cmState.mode : null);
    setAttr(slot, 'data-cm-frac', cmState ? cmState.frac.toFixed(2) : null);
    if (!cmState) {
      setDisplay(slot._sfCmRing, false);
      setDisplay(slot._sfCmLabel, false);
      if (slot._sfChev) setOpacity(slot._sfChev, '1');
      return;
    }
    setDisplay(slot._sfCmRing, true, 'block');
    const circles = cmRingCircles(slot._sfCmRing);
    const offset = Math.round(CM_RING_CIRCUMFERENCE * (1 - clamp(cmState.frac, 0, 1)) * 10);
    const next = (offset / 10).toFixed(1);
    for (const circle of [circles.fill, circles.bloom]) {
      if (!circle) continue;
      if (circle._sfDash !== offset) {
        circle._sfDash = offset;
        circle.setAttribute('stroke-dashoffset', next);
      }
    }
    if (slot._sfChev) setOpacity(slot._sfChev, cmState.mode === 'cooling' ? '0.45' : '1');
    const label = slot._sfCmLabel;
    if (cmState.mode === 'effect' && cmState.label) {
      setDisplay(label, true, 'block');
      if (label.textContent !== cmState.label) label.textContent = cmState.label;
      const side = cmLabelTransform(placement.edge, placement.along);
      if (slot._sfCmSide !== side) {
        slot._sfCmSide = side;
        label.style.transform = side;
      }
    } else {
      setDisplay(label, false);
    }
  }

  // Solver-failure grace: a reserved rect sweeping through an arc's only viable band made the
  // placement solver fail for a frame and the slot strobe off. A recently-shown slot holds its
  // last placement through a short window; only a sustained failure retires it.
  const SLOT_GRACE_MS = 250;
  function slotInGrace(slot, at = performance.now()) {
    return !!slot._sfShownAt && at - slot._sfShownAt < SLOT_GRACE_MS;
  }

  // Lean: the mine-carrying hulls' accessible name, written only when the words change. The DOM
  // path exposed each such slot as role=img with this label; here one hidden span carries them.
  let leanSrText = null;
  function writeLeanAccessibleName() {
    let text = '';
    for (let i = 0; i < HOSTILE_LIMIT; i++) {
      const rec = hostileSlots[i];
      if (rec.show && rec.mines > 0 && rec.ariaLabel) text += (text ? '; ' : '') + rec.ariaLabel;
    }
    if (text === leanSrText) return;
    leanSrText = text;
    if (text) {
      leanSr.setAttribute('role', 'img');
      leanSr.setAttribute('aria-label', text);
      leanSr.setAttribute('aria-hidden', 'false');
    } else {
      leanSr.removeAttribute('role');
      leanSr.removeAttribute('aria-label');
      leanSr.setAttribute('aria-hidden', 'true');
    }
    // The layer shows only to expose the name; every pixel is on the marker canvas.
    setDisplay(layer, !!text, 'block');
  }

  function hideLeanHostile(rec) {
    rec.show = false;
    rec.id = null;
    rec.generation = null;
    rec._sfPlacementRead = null;
    rec.telegraph = false;
    rec.telegraphKind = null;
    rec.color = '';
    rec.boost = false;
    rec.mines = 0;
    rec.ariaLabel = '';
    rec.tagShow = false;
    rec._sfHuntPulse = false;
    rec.huntAt = 0;
  }

  function applySlotsLean(cmState) {
    let shown = 0;
    let labelled = 0;
    const publicationAt = performance.now();
    haloPublication += 1;
    leanRecords.publication = haloPublication;

    for (let i = 0; i < HOSTILE_LIMIT; i++) {
      const rec = hostileSlots[i];
      if (i >= hostileCount || !resolvePlacement(hostileX[i], hostileY[i], false)) {
        if (i < hostileCount && rec.show && rec.id != null && String(rec.id) === String(hostileId[i])
          && rec._sfPlacementRead?.generation === hostileLife[i] && slotInGrace(rec, publicationAt)) {
          rec._sfPlacementRead.frame = haloPublication;
          rec._sfPlacementRead.checkedAt = publicationAt;
          shown++;
          continue;
        }
        hideLeanHostile(rec);
        continue;
      }
      rec._sfShownAt = publicationAt;
      rec.show = true;
      const huntKey = String(hostileId[i]);
      const huntUntil = huntPulseUntil.get(huntKey);
      const huntPulsing = huntUntil != null && publicationAt < huntUntil;
      if (huntUntil != null && !huntPulsing) huntPulseUntil.delete(huntKey);
      // The CSS one-shot restarted each time the class went on: the pulse clock does the same.
      if (huntPulsing && !rec._sfHuntPulse) rec.huntAt = publicationAt;
      if (!huntPulsing) rec.huntAt = 0;
      rec._sfHuntPulse = huntPulsing;
      rec.edge = placement.edge;
      rec.x = Math.round(Number(placement.x) * 10) / 10;
      rec.y = Math.round(Number(placement.y) * 10) / 10;
      rec.deg = Math.round(Math.atan2(hostileY[i] - viewportH * 0.5, hostileX[i] - viewportW * 0.5) * 180 / Math.PI + 90);
      rec.role = hostileRole[i] || 'unknown';
      rec.token = hostileToken[i] || 'token_silhouette_standard';
      rec.faction = hostileFaction[i] || null;
      rec.id = hostileId[i] != null ? hostileId[i] : null;
      rec.generation = hostileLife[i];
      rec._sfPlacementRead = { version: 1, id: hostileId[i],
        generation: hostileLife[i], tick: haloTick, sim: haloSim, at: publicationAt,
        expiresAt: publicationAt + SLOT_GRACE_MS, x: hostileX[i], y: hostileY[i],
        frame: haloPublication, checkedAt: publicationAt,
        onScreen: false, behind: hostileBehind[i] === 1 };
      const cue = cueForIds(hostileId[i], null, hostileLife[i]);
      rec.opacity = cue ? telegraphOpacity : Number(hostileOpacity[i].toFixed(2));
      rec.telegraph = !!cue;
      rec.telegraphKind = cue ? cue.kind : null;
      const channel = cue ? forceChannelForTelegraphKind(cue.kind) : null;
      rec.color = channel ? (getForcePaletteHex(channel) || '') : '';
      rec.boost = !cue && hostileBucket[i] >= 2;
      const latch = tetherCutLatches.get(hostileId[i]);
      const cutLabel = latch && latch._tetherCutLatch ? latch._tetherCutLabel : null;
      const identityLabel = cue && cue.kind === 'detonator_fuse'
        ? 'DETONATOR — FUSE LIT'
        : hostileLabelFor(hostileRole[i], hostileBucket[i], !!cue, hostileMines[i]);
      const mines = hostileMines[i];
      const mineLabel = mines > 0 ? ` · ${mines} ${pluralWord(mines, 'MINE', 'MINES')}` : '';
      rec.ariaLabel = cutLabel ? cutLabel + mineLabel : identityLabel;
      rec.mines = mines > 0 ? mines : 0;
      labelled = applyEdgeTag(rec, i, labelled);
      shown++;
    }
    writeSeatedEdgeTags(labelled);

    for (let i = 0; i < MISSILE_LIMIT; i++) {
      const rec = missileSlots[i];
      const wideWord = !!(cmState && cmState.mode === 'effect' && cmState.label);
      if (i >= missileCount || !resolvePlacement(missileX[i], missileY[i], true, wideWord)) {
        if (rec.show && slotInGrace(rec)) {
          shown++;
          continue;
        }
        rec.show = false;
        continue;
      }
      rec._sfShownAt = performance.now();
      rec.show = true;
      rec.edge = placement.edge;
      rec.x = Math.round(Number(placement.x) * 10) / 10;
      rec.y = Math.round(Number(placement.y) * 10) / 10;
      rec.cm = cmState ? cmState.mode : null;
      rec.cmFrac = cmState ? clamp(cmState.frac, 0, 1) : 0;
      rec.cmLabel = cmState && cmState.mode === 'effect' && cmState.label ? cmState.label : '';
      const axisMax = (placement.edge === EDGE_LEFT || placement.edge === EDGE_RIGHT) ? viewportH : viewportW;
      rec.cmTowardCenter = placement.along * 2 >= axisMax;
      shown++;
    }

    leanRecords.visible = shown > 0;
    writeLeanAccessibleName();
  }

  function applySlots(cmState) {
    if (lean) { applySlotsLean(cmState); return; }
    let shown = 0;
    let labelled = 0;
    const publicationAt = performance.now();
    haloPublication += 1;
    setAttr(layer, 'data-placement-frame', haloPublication);

    for (let i = 0; i < HOSTILE_LIMIT; i++) {
      const slot = hostileSlots[i];
      if (i >= hostileCount || !resolvePlacement(hostileX[i], hostileY[i], false)) {
        // Grace belongs to a placement failure for this same eligible shooter. An actor
        // entering the frame, dying or leaving the halo must retire its old arc now.
        if (i < hostileCount && slot.getAttribute('data-entity-id') === String(hostileId[i])
          && slot._sfPlacementRead?.generation === hostileLife[i] && slotInGrace(slot, publicationAt)) {
          slot._sfPlacementRead.frame = haloPublication;
          slot._sfPlacementRead.checkedAt = publicationAt;
          setAttr(slot, 'data-placement-read', JSON.stringify(slot._sfPlacementRead));
          shown++;
          continue;
        }
        clearSlotTelegraph(slot);
        setHuntPulse(slot, false);
        setDisplay(slot, false);
        continue;
      }
      slot._sfShownAt = publicationAt;
      setDisplay(slot, true, 'block');
      const huntKey = String(hostileId[i]);
      const huntUntil = huntPulseUntil.get(huntKey);
      const huntPulsing = huntUntil != null && publicationAt < huntUntil;
      if (huntUntil != null && !huntPulsing) huntPulseUntil.delete(huntKey);
      setHuntPulse(slot, huntPulsing);
      setEdge(slot, placement.edge);
      setHudTransform(slot, placement.x, placement.y);
      if (slot._sfAttackerChev && slot._sfAttackerChev.style) {
        const dx = hostileX[i] - viewportW * 0.5;
        const dy = hostileY[i] - viewportH * 0.5;
        const deg = Math.round(Math.atan2(dy, dx) * 180 / Math.PI + 90);
        if (slot._sfThreatDeg !== deg) {
          slot._sfThreatDeg = deg;
          slot._sfAttackerChev.style.setProperty('--sf-threat-angle', `${deg}deg`);
        }
      }
      setAttr(slot, 'data-role', hostileRole[i] || 'unknown');
      setAttr(slot, 'data-silhouette-token', hostileToken[i] || 'token_silhouette_standard');
      setAttr(slot, 'data-entity-id', hostileId[i] != null ? hostileId[i] : null);
      // Bind observer custody to the pose that placed this chip, rather than a newer sim
      // point read between overlay ticks. Grace is bounded by the existing placement window.
      const placedAt = slot._sfShownAt;
      slot._sfPlacementRead = { version: 1, id: hostileId[i],
        generation: hostileLife[i], tick: haloTick, sim: haloSim, at: placedAt,
        expiresAt: placedAt + SLOT_GRACE_MS, x: hostileX[i], y: hostileY[i],
        frame: haloPublication, checkedAt: publicationAt,
        onScreen: false, behind: hostileBehind[i] === 1 };
      setAttr(slot, 'data-placement-read', JSON.stringify(slot._sfPlacementRead));
      const cue = cueForIds(hostileId[i], null, hostileLife[i]);
      setOpacity(slot, cue ? telegraphOpacity : hostileOpacity[i].toFixed(2));
      if (cue) {
        setAttr(slot, 'data-telegraph-kind', cue.kind);
        if (slot.className.indexOf(SLOT_TELEGRAPH_CLASS) === -1) {
          slot.className = `${slot.className} ${SLOT_TELEGRAPH_CLASS}`;
        }
        const channel = forceChannelForTelegraphKind(cue.kind);
        setForceHue(slot, slot._sfArc, channel, channel ? getForcePaletteHex(channel) : null);
      } else {
        setAttr(slot, 'data-telegraph-kind', null);
        if (slot.className.indexOf(SLOT_TELEGRAPH_CLASS) !== -1) {
          slot.className = slot.className.replace(` ${SLOT_TELEGRAPH_CLASS}`, '').replace(SLOT_TELEGRAPH_CLASS, '');
        }
        setForceHue(slot, slot._sfArc, null, null);
      }
      setAttr(slot, 'data-faction', hostileFaction[i] || null);
      // An unannounced hostile burning down on the player reads as the same amber edge pulse
      // as an incoming torpedo; announced attack runs keep their telegraph hue instead.
      setAttr(slot, 'data-closing', !cue && hostileBucket[i] >= 2 ? 'boost' : null);
      const latch = tetherCutLatches.get(hostileId[i]);
      const cutLabel = latch && latch._tetherCutLatch ? latch._tetherCutLabel : null;
      // The lit fuse names what the mark means — a dart resolves no occupational role, so the
      // generic label would only say "UNKNOWN — ATTACKING" and hide that this hull is the bomb.
      const identityLabel = cue && cue.kind === 'detonator_fuse'
        ? 'DETONATOR — FUSE LIT'
        : hostileLabelFor(hostileRole[i], hostileBucket[i], !!cue, hostileMines[i]);
      const mines = hostileMines[i];
      const mineLabel = mines > 0 ? ` · ${mines} ${pluralWord(mines, 'MINE', 'MINES')}` : '';
      setAttr(slot, 'aria-label', cutLabel ? cutLabel + mineLabel : identityLabel);
      // Keep the numeral inside the arc's existing footprint and expose the whole named
      // marker as one image; the decorative glyph and numeral need no duplicate reading.
      setDisplay(slot._sfMineCount, mines > 0);
      if (mines > 0 && slot._sfMineCount.textContent !== String(mines)) slot._sfMineCount.textContent = String(mines);
      setAttr(slot, 'aria-hidden', mines > 0 ? 'false' : 'true');
      setAttr(slot, 'role', mines > 0 ? 'img' : null);
      setAttr(slot, 'data-armed-mines', mines > 0 ? mines : null);
      labelled = applyEdgeTag(slot, i, labelled);
      shown++;
    }
    writeSeatedEdgeTags(labelled);

    for (let i = 0; i < MISSILE_LIMIT; i++) {
      const slot = missileSlots[i];
      const wideWord = !!(cmState && cmState.mode === 'effect' && cmState.label);
      if (i >= missileCount || !resolvePlacement(missileX[i], missileY[i], true, wideWord)) {
        if (slotInGrace(slot)) {
          shown++;
          continue;
        }
        setDisplay(slot, false);
        continue;
      }
      slot._sfShownAt = performance.now();
      setDisplay(slot, true, 'block');
      setEdge(slot, placement.edge);
      setHudTransform(slot, placement.x, placement.y);
      applyCountermeasureRead(slot, cmState, placement);
      setOpacity(slot, '0.92');
      shown++;
    }

    setDisplay(layer, shown > 0, 'block');
  }

  return {
    noteTelegraph,
    /** Lean records the marker canvas paints (null on the DOM path). */
    leanRecords,
    /** Test/introspection seam: a copy of reservation `index` as of the last update. */
    reservation(index) {
      const rect = reservedRects[index];
      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    },
    update(player, state, worldToScreen, obstacles = null) {
      if (state) refreshWardScreenPublication(state);
      applyWardScreenMark(layer, state);
      if (!player || !state || typeof worldToScreen !== 'function' || !player.pos) {
        hideAllSlots();
        return;
      }
      const tick = Number.isInteger(state.tick) ? state.tick : 0;
      haloTick = tick;
      haloSim = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
      expireTelegraphCues(tick, state);
      // Hazard harvest is a fallback for silently-stamped telegraph data, so it only needs to
      // run when entity membership changed or on a slow heartbeat (in-place _attackTelegraph
      // stamps do not bump the index version). Skipping it between those moments removes a
      // five-bucket entity scan from the steady overlay cadence.
      const index = state.entityIndex;
      const version = entityIndexMarked(index) ? index.version : null;
      const simT = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
      if (version !== lastHarvestIndexVersion
        || simT - lastHarvestAtS >= HARVEST_HEARTBEAT_S
        || simT < lastHarvestAtS) {
        harvestLeftoverTelegraphs(state, tick);
        lastHarvestIndexVersion = version;
        lastHarvestAtS = simT;
      }
      expireTelegraphCues(tick, state);
      haloPlayer = player;
      haloState = state;
      const width = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth))
        ? window.innerWidth
        : 1280;
      const height = (typeof window !== 'undefined' && Number.isFinite(window.innerHeight))
        ? window.innerHeight
        : 720;
      // The HUD's drawn size from the saved settings (pure, no layout read); phone flight keeps its own
      // geometry, so the size is 1 there.
      const mobileFlight = typeof document !== 'undefined' && !!document.documentElement
        && document.documentElement.getAttribute('data-sf-mobile-flight') === '1';
      refreshLayout(width, height, flightHudSize(state && state.settings, width, height, mobileFlight), obstacles);
      updateObjectiveReservation(state, worldToScreen, width, height);
      updateTeachReservation();
      resetOccupancy();
      // Dim the incoming wind-up only. Lock, countermeasure and missile
      // warnings keep their own contrast when the room fills with shots.
      telegraphOpacity = state.render?.projectilePressure ? .4 : 1;
      collectHostiles(player, state, worldToScreen);
      collectMissiles(player, state, worldToScreen);
      // The countermeasure read is bound to the missile slots: it exists only while an inbound
      // seeker holds a halo slot AND a CM is fitted (countermeasureReadiness → null otherwise),
      // so it is a contextual instrument over the exact threat the verb answers.
      const cmState = countermeasureSlotState(countermeasureReadiness(player), missileCount > 0);
      applySlots(cmState);
    },
    destroy() {
      if (typeof busUnsub === 'function') {
        busUnsub();
        busUnsub = null;
      }
      if (typeof phaseUnsub === 'function') {
        phaseUnsub();
        phaseUnsub = null;
      }
      if (typeof huntUnsub === 'function') {
        huntUnsub();
        huntUnsub = null;
      }
      tetherCutLatches.clear();
      tetherPhaseById.clear();
      telegraphCues.length = 0;
      huntPulseUntil.clear();
      if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    },
  };
}
