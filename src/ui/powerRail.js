// src/ui/powerRail.js — J06 The Power Rail (build_map §11.12).
//
// THE FIVE POWERS (owner 2026-10-22, src/systems/powerVerbs.js). Eight overlapping verbs (Charge,
// Blast, Seed, Well, Repel, Cone, Skim, Bomb) became five, one job each, and the rank shows exactly
// those five on the number row, plus the Line and the travel-drive lamp:
//   1 PULL   a gravity well at the aim point; it grips the locked target three times as hard.
//   2 SHOVE  the repulsor pulse at the ship (clearing shove; does not detonate bombs).
//   3 PIN    the anchor Mass Seed; stakes a body under the cursor or plants a post for the Line.
//   4 BOMB   the selected ordnance: press 4 again while armed to detonate (Comma cycles).
//   5 PLOW   the forward debris wedge; the planetary scoop is a separate system.
//   LINE     the tether (Space / F).
// Each power is its own band, so the ORRERY Cluster prints each one by name with its key
// ("PULL 1 · SHOVE 2 …") instead of hiding several behind a group label. Nothing here invents a
// verb: every power drives an owner that already existed.
//
// ── Two design rules that are load-bearing ──────────────────────────────────────────────────────
//
// 1. NO rAF, EVER. `check:ui-frame-sleep` asserts the UI stops doing frame work at rest, and a
//    nine-slot rail redrawing cooldown sweeps every frame is exactly the kind of thing that keeps a
//    tab awake forever. The radial sweep is an SVG `stroke-dashoffset` CSS animation whose duration
//    is written ONCE when the cooldown starts; the compositor runs it and JS never ticks. When
//    nothing is cooling, this module does no work at all.
//
// 2. KEY LABELS COME FROM THE BINDING TABLE. Every flight verb here is rebindable
//    (`src/systems/input.js`), so a hardcoded "4" would lie the moment a player remapped it. Slots
//    render the label their action actually resolves to, and an unbound action renders as an empty
//    socket rather than a phantom key.
//
import { displayedPlayerLine } from '../core/inputCapture.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { BOMB_DEFS, BOMB_DRIFT, bombDef } from '../data/bombs.js';
import { FIELD_DEFS } from '../data/fields.js';
import { runOwnsReward } from '../combat/rewardEligibility.js';
import { repulsionTrapFitted, resolveImpulseChargeCapacity } from '../data/impulseChargeReadModel.js';
import { cruiseChargeProgress, isCharging, isCruising } from '../systems/cruise.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { bombUsesCharge, playerImpulseCharges } from '../systems/powerVerbs.js';
import { telekinesisLevelFor, telekinesisRechargeFor } from '../data/telekinesis.js';
import { injectPowerRailLayouts } from './orrery/power-railLayouts.js';

// The rail's composition sheet rides the model's import path: every surface that renders the rail
// (the flight Cluster through hudAdapter, the ORRERY flight preview, the QA fixture) imports THIS
// module, and the rail has no mount of its own to inject from. Headless-safe — with no document it
// does no work. What the sheet owns (rest-light law, hover/focus/press states): see the header of
// src/ui/orrery/power-railLayouts.js.
injectPowerRailLayouts();
import { armedOrdnanceCounts, resolveBombAction } from '../data/arsenalPresentation.js';
import { staticVerbSentence } from '../data/arsenalWords.js';
import { collectorRailSlot } from '../data/collectorKnot.js';
import { collectorFitted } from '../core/fields/fieldReadModel.js';
import { pluralWord } from './numberFormat.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';


export const BAND_DRIVE = 'DRIVE';
export const BAND_PULL = 'PULL';
export const BAND_SHOVE = 'SHOVE';
export const BAND_PIN = 'PIN';
// The bomb power keeps the BAY band id: its band label prints the live bay badge ("BAY 2/6").
export const BAND_BAY = 'BAY';
export const BAND_RIG = 'RIG';
export const BAND_LINE = 'ROPE';
export const BAND_TK = 'TELEKINESIS';
// Retired band ids (the eight-verb rank). Kept exported so an old import resolves; no slot uses them.
export const BAND_ORDNANCE = 'ORDNANCE';
export const BAND_FIELDWORK = 'FIELDS';

// The rank. `action` names an entry in the input binding table; `null` is an authored empty socket
// (a slot the design reserves but nothing fills yet) — deliberately visible, because a gap the
// player can SEE reads as "this fills in later", while a hidden gap reads as "there is nothing".
// Glyphs name the kit's produced filled family (`src/ui/views/fhGlyphs.js`, drawn from
// `assets/ui/kit/icons/24/`). That family carries a mark for every verb here — seed, well, repel,
// cone, skim and line exist nowhere else in the game — because it was drawn for these sockets. The
// old values borrowed generic menu line-icons (`danger` twice, `target` for Seed, `boost` for
// Repel); two slots wearing the same outline is precisely what made the rail unreadable at a glance.
//
// `description` is the player-facing "what pressing this does" bank. It is enumerated here, at the
// one write site, and read verbatim by every surface that explains a verb (tier-2 `[data-why]` tips,
// the ORRERY Cluster's ordnance keys, the rail's own aria/title) — no surface composes its own prose.
/**
 * Canonical flight HUD names and one-line captions for the six powers (Adventure and Swarm share
 * one grammar). Old internal words (Well, Repulsor, Seed, Field, Cone, Rig, Gyre, Massline,
 * Mass Seed) never appear on the flight bar.
 */
export const FLIGHT_POWER_COPY = Object.freeze({
  1: Object.freeze({ power: 'pull',  name: 'Pull',  caption: 'Drags everything near the cursor together' }),
  2: Object.freeze({ power: 'shove', name: 'Shove', caption: 'Blasts everything ahead of you away' }),
  3: Object.freeze({ power: 'pin',   name: 'Pin',   caption: 'Nails a ship, or a point in space, in place' }),
  4: Object.freeze({ power: 'bomb',  name: 'Bomb',  caption: 'Sticks a charge. Press again to detonate' }),
  5: Object.freeze({ power: 'plow',  name: 'Plow',  caption: 'Gathers rocks at your bow. Press again to launch' }),
  6: Object.freeze({ power: 'line',  name: 'Rope',  caption: 'Hook anything: swing on heavy things, swing light ones and let go' }),
});

/**
 * THE POWER STRIP: every power a pilot owns in one list, with the key it is on and one sentence
 * of what it does. The Swarm door, Help and the level-up cards all read this one table, so a
 * power is never described twice. Right mouse is Telekinesis (the owner's main power); the Line
 * is F; 1-5 are the number-row powers. Keys come from the binding table, never typed here.
 */
export const POWER_STRIP = Object.freeze([
  Object.freeze({ id: 'telekinesis', name: 'Telekinesis', action: 'telekinesis', fallback: 'RMB', icon: 'target',
    line: 'Time almost stops. RIGHT-drag a box over what you want to throw. LEFT-drag the way it goes, and let go. A boxed kill plate orbits your ship as a shield instead: throw the orbit with a left-drag throw, or by HOLDING right mouse with nothing boxed — a right-mouse tap only peeks, it never throws.' }),
  Object.freeze({ id: 'line', name: FLIGHT_POWER_COPY[6].name, action: 'tether', fallback: 'F', icon: 'line',
    line: 'Rope a ship or rock. Swing on heavy things. Swing light ones and let go: they keep flying.' }),
  Object.freeze({ id: 'pull', name: FLIGHT_POWER_COPY[1].name, action: 'pull', fallback: '1', icon: 'well', line: FLIGHT_POWER_COPY[1].caption }),
  Object.freeze({ id: 'shove', name: FLIGHT_POWER_COPY[2].name, action: 'shove', fallback: '2', icon: 'repel', line: FLIGHT_POWER_COPY[2].caption }),
  Object.freeze({ id: 'pin', name: FLIGHT_POWER_COPY[3].name, action: 'pin', fallback: '3', icon: 'seed', line: FLIGHT_POWER_COPY[3].caption }),
  Object.freeze({ id: 'bomb', name: FLIGHT_POWER_COPY[4].name, action: 'bomb', fallback: '4', icon: 'weapon', line: FLIGHT_POWER_COPY[4].caption }),
  Object.freeze({ id: 'plow', name: FLIGHT_POWER_COPY[5].name, action: 'rig', fallback: '5', icon: 'cone', line: FLIGHT_POWER_COPY[5].caption }),
]);

/** One power's live key cap text: the binding table first, the stock seat when it is unbound. */
export function powerKeyLabel(state, id) {
  const power = POWER_STRIP.find((p) => p.id === id);
  if (!power) return '';
  // The Line is not on right mouse any more; drop a legacy `RMB / ` prefix from an older label table.
  const label = resolveActionLabel(state, power.action, { sep: ' / ' }) || '';
  return (id === 'line' ? label.replace(/^RMB\s*\/\s*/, '') : label) || power.fallback;
}

/** The strip ready to print: `[{ id, name, key, icon, line }]`. */
export function powerStripEntries(state) {
  return POWER_STRIP.map((p) => ({ id: p.id, name: p.name, key: powerKeyLabel(state, p.id), icon: p.icon, line: p.line }));
}

/** The verb of the teaching card on the glass right now ('' when none); swarmTeaching.js writes it. */
export const liveTeachVerb = { mechanic: '' };

export const RAIL_SLOTS = Object.freeze([
  // FB-002 slot 0 — the travel-drive latch. It owns no digit (Num Lock/F8 is the verb, never a
  // hotbar seat) and no prompt may borrow it; hidden on the six-tile visor flight bar.
  { index: 0, band: BAND_DRIVE, action: 'travelBurn', name: 'Burn', glyph: 'rig',
    description: staticVerbSentence('travel') },
  // Slots 1–5 are the five powers; each index is its own number-row digit.
  { index: 1, band: BAND_PULL, action: 'pull', name: FLIGHT_POWER_COPY[1].name, glyph: 'well',
    description: FLIGHT_POWER_COPY[1].caption },
  { index: 2, band: BAND_SHOVE, action: 'shove', name: FLIGHT_POWER_COPY[2].name, glyph: 'repel',
    description: FLIGHT_POWER_COPY[2].caption },
  { index: 3, band: BAND_PIN, action: 'pin', name: FLIGHT_POWER_COPY[3].name, glyph: 'seed',
    description: FLIGHT_POWER_COPY[3].caption },
  { index: 4, band: BAND_BAY, action: 'bomb', name: FLIGHT_POWER_COPY[4].name, glyph: 'weapon',
    description: FLIGHT_POWER_COPY[4].caption },
  { index: 5, band: BAND_RIG, action: 'rig', name: FLIGHT_POWER_COPY[5].name, glyph: 'cone',
    description: FLIGHT_POWER_COPY[5].caption },
  // The Line sits after Plow. Index 6 keeps it off the power row's own numbers.
  { index: 6, band: BAND_LINE, action: 'tether', name: FLIGHT_POWER_COPY[6].name, glyph: 'tether',
    description: FLIGHT_POWER_COPY[6].caption },
]);

// The lead entry: the main power sits FIRST on the bar. It is not a rank seat (the rank stays
// 0..6, nothing renumbered): index 9 in the model, rendered ahead of Travel by every order list.
// Its key is the right mouse button, so it has no binding code to resolve and prints `fallback`.
export const TK_SLOT_INDEX = 9;
export const LEAD_SLOTS = Object.freeze([
  { index: TK_SLOT_INDEX, band: BAND_TK, action: 'telekinesis', name: 'Telekinesis', glyph: 'target', lead: true, fallback: 'RMB',
    description: POWER_STRIP[0].line },
]);

/**
 * Telekinesis readiness as a 0..1 fill, read from the one field the sim writes (`player.telekinesis.readyAt`):
 * 1 when ready (or never fired), rising as the recharge runs. `remainingS` is the seconds left.
 */
export function telekinesisFill(state) {
  const readyAt = state && state.player && state.player.telekinesis ? Number(state.player.telekinesis.readyAt) : NaN;
  const now = Number(state && state.simTime) || 0;
  if (!Number.isFinite(readyAt) || readyAt <= now) return { fill: 1, remainingS: 0 };
  const total = Math.max(0.001, Number(telekinesisRechargeFor(state, telekinesisLevelFor(state))) || 1);
  const remainingS = readyAt - now;
  return { fill: 1 - Math.max(0, Math.min(1, remainingS / total)), remainingS };
}

/**
 * Orbiting plate hull fractions for the held-count readout (fh2-u-plate-orbit fix, D7):
 * one 0..1 fraction per plate in the hold, read from the live plate bodies the telekinesis
 * orbit names. Empty when nothing is held. Pure read — the HUD never owns the hold.
 */
export function telekinesisOrbitPlates(state) {
  const tk = state && state.player && state.player.telekinesis;
  const orbit = tk && Array.isArray(tk.orbit) ? tk.orbit : null;
  if (!orbit || !orbit.length) return [];
  const entities = state.entities;
  const out = [];
  for (const entry of orbit) {
    const body = entry && entities && typeof entities.get === 'function' ? entities.get(entry.id) : null;
    if (!body || body.alive === false) continue;
    const max = Number(body.hullMax);
    const frac = max > 0 ? Math.max(0, Math.min(1, (Number(body.hull) || 0) / max)) : 0;
    out.push(frac);
  }
  return out;
}

/** Every seat in bar order: the lead first, then the rank. */
export const ALL_SLOTS = Object.freeze([...LEAD_SLOTS, ...RAIL_SLOTS]);

/** The rail index of each power, the Line and the bomb bay (one place, so no reader hardcodes a digit). */
export const POWER_SLOT = Object.freeze({ pull: 1, shove: 2, pin: 3, bomb: 4, rig: 5, line: 6 });
export const BOMB_SLOT_INDEX = POWER_SLOT.bomb;

/** Static description for a slot index, or '' — the enumerated bank above, read verbatim. */
export function slotDescription(index) {
  const slot = ALL_SLOTS.find((s) => s.index === index);
  return (slot && slot.description) || '';
}

/**
 * Turn a KeyboardEvent `code` into the label a player recognises. `Digit4` is "4", not "Digit4",
 * and a chord like `Shift+O` survives intact.
 */
export function codeToLabel(code) {
  const raw = String(code == null ? '' : code);
  if (!raw) return '';
  const digit = /^Digit(\d)$/.exec(raw);
  if (digit) return digit[1];
  const numpad = /^Numpad(\d)$/.exec(raw);
  if (numpad) return `Num${numpad[1]}`;
  if (raw === 'Comma') return ',';
  if (raw === 'Period') return '.';
  if (raw === 'Minus') return '-';
  if (raw === 'Equal') return '=';
  if (raw === 'Semicolon') return ';';
  if (raw === 'Quote') return "'";
  if (raw === 'Backquote') return '`';
  if (raw === 'Backslash' || raw === 'IntlBackslash') return '\\';
  if (raw === 'BracketLeft') return '[';
  if (raw === 'BracketRight') return ']';
  if (raw === 'Slash') return '/';
  if (raw === 'MetaLeft') return 'L-Meta';
  if (raw === 'MetaRight') return 'R-Meta';
  if (raw === 'NumpadEnter') return 'Num Enter';
  if (raw === 'NumpadAdd') return 'Num +';
  if (raw === 'NumpadSubtract') return 'Num -';
  if (raw === 'NumpadMultiply') return 'Num *';
  if (raw === 'NumpadDivide') return 'Num /';
  if (raw === 'NumpadDecimal') return 'Num .';
  if (raw === 'PageUp') return 'Pg Up';
  if (raw === 'PageDown') return 'Pg Dn';
  if (raw === 'Insert') return 'Ins';
  if (raw === 'Delete') return 'Del';
  if (raw === 'PrintScreen') return 'PrtSc';
  if (raw === 'ContextMenu') return 'Menu';
  if (raw === 'Escape') return 'Esc';
  if (raw === 'Backspace') return 'Bksp';
  const letter = /^Key([A-Z])$/.exec(raw);
  if (letter) return letter[1];
  // Last resort is never the raw DOM code — split the camel case at least ('IntlRo' → 'Ro').
  return raw.replace(/^(Key|Digit|Numpad)/, '').replace(/([a-z])([A-Z])/g, '$1 $2') || raw;
}

/**
 * Resolve each slot's live key label from a binding table shaped like input.js's
 * `{ actionName: ['Digit4', ...] }`. An action with no binding returns '' so the slot can render as
 * an empty socket instead of claiming a key that does nothing.
 *
 * A slot prefers the DIGIT that matches its own rank (`1`–`9`) when the action carries one, so the
 * rank reads as one hotbar instead of `Y R SPACE 4 5 6 7 8 9` — the number row is the row the
 * player reaches for (and the row prompts borrow via the slot-claim contract). The digit is a real
 * binding, never a decoration: unbind it and the label falls back to the action's primary code.
 *
 * After the digit, the label prefers the first code that is not a LOCK key (Num/Caps/Scroll Lock —
 * real bindings, but not keys every chassis has: a laptop with no Num Lock reads "DRIVE NUM LOCK"
 * as a key it cannot press, RC-06). A lock is named only when no non-lock code is bound, so a sole
 * Num Lock still prints NUM LOCK. The binding arrays are never reordered — this is a display
 * preference over the same live data, and every surface reading resolveSlotLabels/resolveSlotKeys
 * (the rail, the Cluster's ordnance crescent, the tips) inherits it.
 */
const LOCK_KEY_CODES = new Set(['NumLock', 'CapsLock', 'ScrollLock']);

export function resolveSlotLabels(bindings) {
  const table = bindings || {};
  const out = {};
  for (const slot of ALL_SLOTS) {
    if (!slot.action) { out[slot.index] = ''; continue; }
    const codes = slotCodes(table, slot.action);
    const ownDigit = codes.find((c) => c === `Digit${slot.index}`);
    const usable = codes.find((c) => !LOCK_KEY_CODES.has(c));
    const keyLabel = codeToLabel(ownDigit || usable || codes[0]) || slot.fallback || '';
    out[slot.index] = keyLabel;
  }
  return out;
}

/**
 * Every key a player can press for each slot, `['3', 'Space', 'F']` — the tip's key line. The
 * displayed label first (what the socket prints), then the rest in binding order.
 */
export function resolveSlotKeys(bindings) {
  const table = bindings || {};
  const out = {};
  const labels = resolveSlotLabels(table);
  for (const slot of ALL_SLOTS) {
    if (!slot.action) { out[slot.index] = ''; continue; }
    const rest = slotCodes(table, slot.action)
      .map(codeToLabel)
      .filter((l) => l && l !== labels[slot.index]);
    out[slot.index] = slot.action === 'tether'
      ? labels[slot.index]
      : [labels[slot.index], ...rest].filter(Boolean).join(' · ');
  }
  return out;
}

function slotCodes(table, action) {
  const codes = table[action];
  return Array.isArray(codes) ? codes.filter(Boolean) : (codes ? [codes] : []);
}

/**
 * The tier-2 `[data-why]` phrase for one verb slot — composed ONCE here so every surface (the
 * Cluster's ordnance keys, the rail, help) says the same words:
 *
 *   Line — throw the tether line onto a body and haul it — tap to latch or cut (Space · F · 3)
 *   Ready
 *
 * `keys`/`why` may be empty; nothing is invented to fill a gap (empty why renders no state line).
 */
export function railSlotTip({ name, keys = '', description = '', why = '' } = {}) {
  const what = [name, description].filter(Boolean).join(' — ');
  const head = keys ? `${what} (${keys})` : what;
  return [head, why].filter(Boolean).join('\n');
}

/**
 * Read the live slot model out of game state.
 *
 * Pure and exported so the rail's honesty is testable without a running sim — this function is the
 * one place where "what the HUD claims" and "what the systems actually own" have to agree, and each
 * field below is read from that system's real writer, not from a HUD-local mirror:
 *
 *   1 pull   state.fields.cooldowns.well              (fields.js, seconds, runtime-only)
 *   2 shove  state.fields.cooldowns.repulsor
 *   3 pin    state.player.massSeed.cooldownUntil      (massSeed.js, seconds)
 *   4 bomb   the sticky charge while one is aboard, else the bomb bay model (bombUsesCharge), plus armed-detonate state
 *   5 plow   state.fields.coneActive / active player cone field; never the planetary scoop
 *   6 line   state.player.tether
 *
 * `nowS` is sim seconds, matching the cooldown clocks.
 */
// ── SWARM-03: the rail answers "why now" (SWARM_EXPANSION §10) ─────────────────────────
// In a live Swarm run a slot gains `live: true` the moment its verb is tactically real:
//
//   2 Shove — armed ordnance is actually on the field (the state already says ARMED; the
//             pulse is the "a pack is near it" cue — the swarm room always has one)
//   6 Line  — the massline's own acquisition receipt has a READY hostile on it. The
//             tether system publishes that candidate every tick; the pulse quotes it
//             rather than re-deriving range/obstruction rules the latch already owns
//   1 Pull  — a deployed well is holding a pack (≥2 run bodies inside its footprint),
//             OR a pack is clumped inside one well footprint within deploy range, so
//             dropping one now would catch them
//
// Adventure keeps the quiet rail: the flags are computed only while `liveSwarmRail`
// holds, so a campaign flight never sees a pulse it did not earn.
export const SWARM_WELL_PACK_MIN = 2;        // bodies inside a live footprint that make it "holding"
export const SWARM_WELL_OPPORTUNITY_MIN = 3; // a clump this size is worth a fresh well
/** The slot a tactically-live verb is on. Exported so tests pin the contract, not the layout.
 *  `blast` and `well` are the pre-merge names of the same two cues (Shove and Pull). */
export const SWARM_LIVE_SLOTS = Object.freeze({ shove: 2, line: 6, pull: 1, blast: 2, well: 1 });

function liveSwarmRail(s) {
  const run = s && s.run;
  return !!(run && typeof run === 'object' && !Array.isArray(run)
    && run.kind === 'survival' && run.phase !== 'inactive' && run.phase !== 'ended'
    && isSwarmRuleset(run.ruleset));
}

function swarmHostiles(s) {
  const out = [];
  const entities = s && s.entities;
  if (!entities || typeof entities.values !== 'function') return out;
  for (const e of entities.values()) {
    if (!e || e.alive === false || !e.pos) continue;
    if (!runOwnsReward(e)) continue;
    out.push(e);
  }
  return out;
}

/**
 * The Line pulse: the massline acquisition receipt (published every tick by
 * tetherGameplay — "you can see what the Massline will grab before you press") names a
 * READY candidate that is a run-owned hostile: a body in latch reach you can throw.
 */
function swarmLineLive(s) {
  const selected = s && s.masslineAcquisition && s.masslineAcquisition.selected;
  if (!selected || selected.status !== 'ready' || selected.targetId == null) return false;
  const target = s.entities && typeof s.entities.get === 'function'
    ? s.entities.get(selected.targetId) : null;
  return !!(target && target.alive !== false && runOwnsReward(target));
}

/**
 * The Well pulse: a pack inside the footprint. Two honest readings, both true cues —
 * a well you already dropped is HOLDING a pack (throw the charge, now), or a pack is
 * clumped inside one well footprint close enough to catch with a fresh deploy.
 */
function swarmWellLive(s, hostiles, player) {
  const def = FIELD_DEFS && FIELD_DEFS.well;
  const wellR = Number(def && def.radius) || 190;
  const deployed = s && s.fields && s.fields.deployed;
  if (deployed && typeof deployed === 'object') {
    for (const rec of Object.values(deployed)) {
      if (!rec || rec.kind !== 'well' || rec.emitterId == null) continue;
      const emitter = s.entities && typeof s.entities.get === 'function'
        ? s.entities.get(rec.emitterId) : null;
      if (!emitter || emitter.alive === false || !emitter.pos) continue;
      let inside = 0;
      for (const h of hostiles) {
        const dx = h.pos.x - emitter.pos.x;
        const dz = h.pos.z - emitter.pos.z;
        if (dx * dx + dz * dz <= wellR * wellR) inside += 1;
      }
      if (inside >= SWARM_WELL_PACK_MIN) return 'Pulling a pack';
    }
  }
  // No deployed pull: is there a clump the deploy range can reach? Any hostile with at
  // least SWARM_WELL_OPPORTUNITY_MIN-1 neighbours inside one footprint is a pack.
  const reach = Number(def && def.deployRange) || 520;
  if (player && player.pos) {
    for (const h of hostiles) {
      const pdx = h.pos.x - player.pos.x;
      const pdz = h.pos.z - player.pos.z;
      if (pdx * pdx + pdz * pdz > reach * reach) continue;
      let neighbours = 0;
      for (const other of hostiles) {
        if (other === h) continue;
        const dx = other.pos.x - h.pos.x;
        const dz = other.pos.z - h.pos.z;
        if (dx * dx + dz * dz <= wellR * wellR) neighbours += 1;
        if (neighbours >= SWARM_WELL_OPPORTUNITY_MIN - 1) return 'A pack is in pull range';
      }
    }
  }
  return null;
}

function activePlayerFieldKind(fields, kind) {
  const active = Array.isArray(fields && fields.active) ? fields.active : null;
  if (!active) return false;
  for (let i = 0; i < active.length; i++) {
    const rec = active[i];
    if (!rec || rec.kind !== kind) continue;
    if (rec.tag === 'environmental' || rec.tag === 'npc') continue;
    return true;
  }
  return false;
}

// The one writer of the Plow load is the sim (`systems/plow.js` ensurePlow/tickPlow): `held` is
// the array of rocks the wedge is carrying, and the presentation projection publishes that same
// array. The count is its length; there is no separate numeric key.
function readPlowRockCount(fields) {
  const held = fields && typeof fields === 'object' ? fields.plow?.held : null;
  return Array.isArray(held) ? held.length : 0;
}

export function readRailModel(state, nowS) {
  const s = state || {};
  const player = s.player || {};
  const fields = s.fields || {};
  const cooldowns = fields.cooldowns || {};
  const now = Number.isFinite(nowS) ? nowS : 0;

  const cooling = (until) => {
    const readyAt = Number(until);
    if (!Number.isFinite(readyAt) || readyAt <= now) return null;
    return { state: 'cooling', cooldownMs: Math.max(0, (readyAt - now) * 1000) };
  };

  const seedCd = cooling(player.massSeed && player.massSeed.cooldownUntil);
  const wellCd = cooling(cooldowns.well);
  const repCd = cooling(cooldowns.repulsor);
  const pullRunning = activePlayerFieldKind(fields, 'well');
  const shoveRunning = activePlayerFieldKind(fields, 'repulsor');
  const pinPhase = s.massSeed && s.massSeed.phase;
  const pinRunning = pinPhase === 'travel' || pinPhase === 'locking' || pinPhase === 'active' || pinPhase === 'warning';
  const lineRunning = !!displayedPlayerLine(s);
  const hull = s.entities?.get?.(s.playerId);
  const charges = playerImpulseCharges(s);
  const throwCd = Math.max(0, hull?.data?.impulseCharges?.throwCdT || 0);
  const capacity = resolveImpulseChargeCapacity(s);
  const chargeWhy = charges <= 0 ? 'No charges in cargo'
    : throwCd > 0 ? `Recharging — ${Math.ceil(throwCd)}s` : 'Ready';
  // Armed charges, planted charges, or armed drift bombs make Bomb (slot 4) read "Detonate".
  const armedCounts = armedOrdnanceCounts(s, now);
  const armed = armedCounts.charges + armedCounts.plants > 0;

  const bay = readBombBayModel(s, now);
  // SWARM-03 — tactical-live flags, swarm runs only. Computed once here so both presenters
  // (the DOM rail's [data-live] and the ORRERY Cluster's is-live) quote the same answer.
  const swarm = liveSwarmRail(s);
  let lineLiveWhy = null;
  let wellLiveWhy = null;
  if (swarm) {
    const hostiles = swarmHostiles(s);
    if (!lineRunning && swarmLineLive(s)) lineLiveWhy = 'Target in hook reach';
    wellLiveWhy = swarmWellLive(s, hostiles, hull);
  }
  const armedOrdnance = armed || bay.armedCount > 0 || armedCounts.total > 0
    || (Number(player.armedChargeCount) > 0);
  const blastLive = swarm && armedOrdnance;
  // BOMB throws the sticky charge while one is aboard, unless the ordnance cycle chose a drift bomb —
  // the same predicate the input layer uses, so the socket and the press agree.
  const bombAct = resolveBombAction(s);
  const baseBombSlot = bombAct.action === 'callin' ? {
    // A stocked swarm call-in outranks the drift bomb on the press (input.js), so the socket names it.
    name: `${bombAct.name} ×${bombAct.stock}`, glyph: bombAct.id,
    stock: bombAct.stock,
    state: 'ready', cooldownMs: 0, badge: 'CALL-IN', callin: true,
    why: `Ready · ${bombAct.stock} ${pluralWord(bombAct.stock, 'charge', 'charges')} left this run`,
    description: FLIGHT_POWER_COPY[4].caption,
  } : bombUsesCharge(s) ? {
    name: `Bomb${charges > 0 ? ` ×${charges}` : ''}`,
    glyph: 'munitions',
    stock: charges,
    state: throwCd > 0 ? 'cooling' : 'ready', cooldownMs: throwCd * 1000,
    capacity, badge: 'CHARGE', charge: true,
    why: `${chargeWhy} · up to ${capacity}`,
    description: FLIGHT_POWER_COPY[4].caption,
  } : bay;
  const bombSlot = armedOrdnance
    ? {
      ...baseBombSlot,
      state: 'armed',
      detonate: true,
      running: true,
      live: blastLive || undefined,
      name: 'Detonate',
      why: 'Charge armed — press again to detonate',
    }
    : baseBombSlot;
  // VERB-16: the 3 s cruise spool is a verb-shelf meter. The rail owns no cruise clock — it
  // reads the cruise system's writer (state.player.cruise) through its query helpers, so the
  // shelf shows the spool rising 0→1 while charging and the engaged state after. ORRERY owns
  // how this paints; this model only makes the numbers reachable on the default route.
  const cruiseProgress = cruiseChargeProgress(s);
  const cruiseState = isCruising(s) ? 'cruising' : (isCharging(s) ? 'charging' : 'off');
  // FB-002 slot 0 — the travel-drive latch reads its own published kernel record
  // (state.input.travelDrive, one address, systems/input.js owns the write). The socket is a
  // state lamp, not an ordnance key: engaged/spooling read armed, the cooldown reads cooling,
  // and an absent record reads ready like every inert verb.
  const travelDrive = (s.input && s.input.travelDrive && typeof s.input.travelDrive === 'object')
    ? s.input.travelDrive : null;
  const driveState = travelDrive && typeof travelDrive.state === 'string' ? travelDrive.state : 'off';
  return {
    cruiseChargeProgress: cruiseProgress,
    cruiseEngaged: cruiseState === 'cruising',
    cruiseCharging: cruiseState === 'charging',
    cruiseState,
    0: {
      state: driveState === 'engaged' || driveState === 'spooling' ? 'armed'
        : driveState === 'cooldown' ? 'cooling' : 'ready',
      why: driveState === 'engaged' ? 'Burn engaged — the drive holds your speed'
        : driveState === 'spooling' ? 'Drive spooling'
          : driveState === 'cooldown' ? 'Drive cooling'
            : 'Drive latched off',
    },
    // 1 PULL.
    1: { ...(wellCd || { state: pullRunning ? 'armed' : 'ready' }),
      running: pullRunning,
      live: wellCd ? undefined : (wellLiveWhy != null || undefined),
      why: wellCd ? `Recharging — ${Math.ceil(wellCd.cooldownMs / 1000)}s` : (pullRunning ? 'Pull active' : (wellLiveWhy || 'Ready')),
      // The Collector Maw (packet 05): the socket names the current role and the next press.
      ...(collectorRailSlot(s, collectorFitted(s)) || {}) },
    // 2 SHOVE.
    2: repCd
      ? { ...repCd, running: shoveRunning, why: `Recharging — ${Math.ceil(repCd.cooldownMs / 1000)}s` }
      : { state: shoveRunning ? 'armed' : 'ready', running: shoveRunning, why: shoveRunning ? 'Shove active' : 'Ready' },
    // 3 PIN.
    3: seedCd
      ? { ...seedCd, running: pinRunning, why: `Recharging — ${Math.ceil(seedCd.cooldownMs / 1000)}s` }
      : { state: pinRunning ? 'armed' : 'ready', running: pinRunning, why: pinRunning ? 'Pin active' : 'Ready' },
    // 4 BOMB (reads "Detonate" while a charge is armed).
    4: bombSlot,
    // 5 PLOW (reads "Launch" with rock count while holding rocks).
    5: rigSlotState(s),
    // 6 LINE.
    6: { state: lineRunning ? 'armed' : 'ready',
      name: lineRunning ? 'Let go' : FLIGHT_POWER_COPY[6].name,
      description: lineRunning ? 'Release the line. The load keeps flying.' : FLIGHT_POWER_COPY[6].caption,
      running: lineRunning,
      live: lineLiveWhy != null || undefined,
      why: lineRunning ? 'Line is live' : (lineLiveWhy || 'Ready') },
  };
}

/** Derived only: this HUD never owns ammo, readiness, selection or countdown clocks.
 * PQ-205.03: the socket shows the LOADED rack only. A bag with no `rack` (hand-built
 * fixtures that predate the fitted rack) reads exactly as it did before. */
export function readBombBayModel(state, nowS) {
  const rt = state.bombs || {};
  const cells = rt.rack && Array.isArray(rt.rack.cells) ? rt.rack.cells : null;
  const loaded = cells ? cells.filter((c) => c && c.count > 0) : null;
  const cell = loaded ? loaded.find((c) => c.id === rt.selectedId) || loaded[0] : null;
  const def = cells ? (cell ? bombDef(cell.id) : null) : bombDef(rt.selectedId);
  let deployed = 0, armedCount = 0, fields = 0, worldCount = 0;
  const source = entityIndexLane(state, 'bombs') || state.entityList || [];
  for (const e of source) {
    if (!e?.alive || e.type !== 'bomb') continue;
    worldCount++;
    if (e.data?.ownerId !== state.playerId) continue;
    deployed++;
    if (e.data.phase === 'field') fields++;
    if (e.data.phase === 'drift' && nowS >= e.data.armedAt) armedCount++;
  }
  const until = def ? Math.max(rt.cooldownUntil || 0, rt.cooldowns?.[def.id] || 0) : 0;
  const bayFull = deployed >= BOMB_DRIFT.maxActive;
  const worldFull = worldCount >= BOMB_DRIFT.maxWorldActive;
  const full = bayFull || worldFull;
  const fullWhy = bayFull
    ? 'Bay is full — set off a bomb you placed'
    : 'Too many bombs out — wait for one to go off';
  const owner = state.entities?.get?.(state.playerId);
  const locked = !owner?.alive || owner.flags?.docked || state.mode !== 'flight';
  if (cells && !def) {
    // A fitted cell that has been shot dry is still that family. An unassigned socket is the
    // only record that reads as an empty rack. Lookup is the catalog id, not bombDef's fallback.
    const dry = dryFittedBomb(cells);
    if (dry) {
      return {
        name: dry.shortName,
        glyph: dry.id,
        state: locked ? 'locked' : 'empty',
        cooldownMs: 0, deployed, armedCount, fields,
        badge: 'BAY',
        why: locked ? 'Undock to use the bay' : `${dry.name} empty — restock at a station shipworks`,
        description: `${dry.name} ×0. ${dry.sentence} ${armedCount} armed; ${fields} active fields. Friendly fire applies.`,
      };
    }
    return {
      name: 'Bomb', glyph: 'weapon',
      state: locked ? 'locked' : 'empty',
      unowned: true,
      cooldownMs: 0, deployed, armedCount, fields,
      badge: 'RACK EMPTY',
      why: locked ? 'Undock to use charges' : 'No charges fitted',
      description: FLIGHT_POWER_COPY[4].caption,
    };
  }
  return {
    name: def.shortName, glyph: def.id,
    stock: cell ? cell.count : undefined,
    state: locked || full ? 'locked' : until > nowS ? 'cooling' : 'ready',
    cooldownMs: Math.max(0, until - nowS) * 1000, deployed, armedCount, fields,
    // Bombs OUT of the ship, not bombs in the rack: "BAY 0/6" over a loaded key read as an empty
    // magazine. The legend counts drifting bombs only while there are some.
    badge: deployed > 0 ? `BAY ${deployed}/${BOMB_DRIFT.maxActive}` : 'BAY',
    why: locked ? (full ? fullWhy : 'Undock to use charges')
      : full ? fullWhy
        : until > nowS ? `Recharging — ${Math.ceil(until - nowS)}s` : 'Ready',
    description: FLIGHT_POWER_COPY[4].caption,
  };
}

function dryFittedBomb(cells) {
  for (const cell of cells) {
    if (!cell || cell.count !== 0 || cell.id == null) continue;
    const known = BOMB_DEFS[cell.id];
    if (known) return known;
  }
  return null;
}

// PLOW reads the sustained bow wedge state and the load the sim is actually holding.
function rigSlotState(state) {
  const fields = state && state.fields;
  const plowRunning = !!(fields && (fields.coneActive || activePlayerFieldKind(fields, 'cone')));
  const plowRocks = plowRunning ? readPlowRockCount(fields) : 0;
  if (plowRunning) {
    return {
      state: 'armed',
      running: true,
      plowRocks,
      name: plowRocks > 0 ? 'Launch' : 'Plow',
      glyph: 'cone',
      why: plowRocks > 0 ? `Holding ${plowRocks} — press again to launch` : 'Plow active — press again to release',
    };
  }
  return { state: 'ready', running: false, plowRocks: 0, name: 'Plow', glyph: 'cone', why: 'Ready' };
}
