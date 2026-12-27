// Live flight powers. Sim clocks own readiness, and the pilot's bindings own
// the key labels. The mounted rail animates its sweeps in CSS without a JS clock.
import { telekinesisPrompt } from './controlPrompts.js';
import { displayedPlayerLine } from '../core/inputCapture.js';
import { BOMB_DEFS, BOMB_DRIFT, bombDef } from '../data/bombs.js';
import { runOwnsReward } from '../combat/rewardEligibility.js';
import { armedOrdnanceCounts, countArmedBombs, emptyOrdnanceHint, resolveImpulseChargeCapacity } from '../data/impulseChargeReadModel.js';
import { cruiseChargeProgress, isCharging, isCruising } from '../systems/cruise.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { bombUsesCharge, playerImpulseCharges } from '../systems/powerVerbs.js';
import { telekinesisLevelFor, telekinesisRechargeFor } from '../data/telekinesis.js';
import { injectPowerRailLayouts } from './orrery/power-railLayouts.js';

// The rail's composition sheet rides the model's import path: every surface that renders the rail
// (the flight Cluster through hudAdapter, the ORRERY flight preview, the QA fixture) imports THIS
// module, and the rail has no mount of its own to inject from. Headless-safe — with no document it
// does no work. What the sheet owns (rest-light law, hover/focus/press states): see the header of
// src/ui/orrery/power-railLayouts.js.
injectPowerRailLayouts();
import { staticVerbSentence } from '../data/arsenalWords.js';
import { collectorRailSlot } from '../data/collectorKnot.js';
import { collectorFitted, playerFieldRadius, wellDeployRange } from '../core/fields/fieldReadModel.js';
import { formatBindingCode, resolveActionLabel } from '../data/inputBindingLabels.js';


export const BAND_DRIVE = 'DRIVE';
export const BAND_PULL = 'PULL';
export const BAND_SHOVE = 'SHOVE';
export const BAND_PIN = 'PIN';
// The bomb power keeps the BAY band id: its band label prints the live bay badge ("BAY 2/6").
export const BAND_BAY = 'BAY';
export const BAND_RIG = 'RIG';
export const BAND_LINE = 'ROPE';
export const BAND_TK = 'TELEKINESIS';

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
 * of what it does. The level-up cards read this table, so a power is never described twice. Right mouse is Telekinesis (the owner's main power); the Line
 * is F; 1-5 are the number-row powers. Keys come from the binding table, never typed here.
 */
export const POWER_STRIP = Object.freeze([
  Object.freeze({ id: 'telekinesis', name: 'Telekinesis', action: 'telekinesis', fallback: 'RMB', icon: 'target',
    line: telekinesisPrompt(null, 'kbm') }),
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
    description: POWER_STRIP[0].line + ' A boxed kill plate orbits you as a shield. Left-drag to throw it, or hold right mouse with nothing boxed. A tap only peeks.' },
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
 * Turn a KeyboardEvent `code` into the label a player recognises. Delegates to
 * `formatBindingCode` — the one label table every surface (Help, HUD, rail) prints from,
 * including the keyboard-layout glyph for punctuation — never a rail-local copy.
 */
export function codeToLabel(code) {
  return formatBindingCode(code == null ? '' : String(code));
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
export function resolveSlotKeys(bindings, labels = resolveSlotLabels(bindings)) {
  const table = bindings || {};
  const out = {};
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

// Swarm pulses highlight throw opportunities. The Bomb pulse follows the
// detonation state; Pull and Rope read the floor only when the verb is available.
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
function swarmWellLive(s, player) {
  if (typeof s.entities?.values !== 'function') return null;
  const wellR = playerFieldRadius('well', player, s);
  const deployed = s.fields?.deployed;
  const wells = [];
  if (deployed && typeof deployed === 'object') {
    for (const rec of Object.values(deployed)) {
      if (rec?.kind !== 'well' || rec.emitterId == null) continue;
      const emitter = s.entities.get?.(rec.emitterId);
      if (!emitter?.pos || emitter.alive === false) continue;
      // A drop or an earlier cast may have a different footprint from the next press.
      const radius = emitter.data?.radius ?? s.fields.active?.find(f => f.id === rec.fieldId)?.radius ?? wellR;
      wells.push({ pos: emitter.pos, r2: radius * radius, inside: 0 });
    }
  }
  const origin = player?.pos;
  if (!origin && !wells.length) return null;
  const reach = origin ? wellDeployRange(player, s) : 0;
  const span = Math.abs(reach) + Math.abs(wellR);
  const nearby = [], counts = [];
  let opportunity = null, centres = 0;
  for (const h of s.entities.values()) {
    if (!h?.pos || h.alive === false || !runOwnsReward(h)) continue;
    const { x, z } = h.pos;
    for (const well of wells) {
      const dx = x - well.pos.x, dz = z - well.pos.z;
      if (dx * dx + dz * dz <= well.r2 && ++well.inside >= SWARM_WELL_PACK_MIN) return 'Pulling a pack';
    }
    if (opportunity || !origin) continue;
    const dx = x - origin.x, dz = z - origin.z;
    if (Math.abs(dx) > span || Math.abs(dz) > span) continue;
    // Each pair contributes in both directions. Bodies past deploy range can be
    // neighbours, but never centres. A deployed pack takes priority over a new cast.
    const inRange = !(dx * dx + dz * dz > reach * reach);
    if (inRange) centres++;
    let count = inRange ? 1 : 0;
    if (centres) for (let i = 0; i < nearby.length; i++) {
      const other = nearby[i];
      if (h === other || (!inRange && !counts[i])) continue;
      const ox = x - other.pos.x, oz = z - other.pos.z;
      if (!(ox * ox + oz * oz <= wellR * wellR)) continue;
      if (inRange) count++;
      if (counts[i]) counts[i]++;
      if (count >= SWARM_WELL_OPPORTUNITY_MIN || counts[i] >= SWARM_WELL_OPPORTUNITY_MIN) {
        opportunity = 'A pack is in pull range';
        if (!wells.length) return opportunity;
        break;
      }
    }
    nearby.push(h);
    counts.push(count);
  }
  return opportunity;
}

function cooldownMs(s, slot, now) {
  const until = Number(slot === POWER_SLOT.pull ? s.fields?.cooldowns?.well
    : slot === POWER_SLOT.shove ? s.fields?.cooldowns?.repulsor
      : slot === POWER_SLOT.pin ? s.player?.massSeed?.cooldownUntil : NaN);
  return Number.isFinite(until) && until > now ? (until - now) * 1000 : 0;
}

function fieldSlot(index, ms, running, ready = 'Ready') {
  if (ms > 0) return { state: 'cooling', cooldownMs: ms, running, why: `Recharging — ${Math.ceil(ms / 1000)}s` };
  return { state: running ? 'armed' : 'ready', running, why: running ? `${FLIGHT_POWER_COPY[index].name} active` : ready };
}

// A second Bomb press detonates live ordnance even with an empty rack. Report
// the stock of the next throw without building a bay description for a charge.
function bombSlot(s, now, swarm) {
  const bay = {};
  const counts = armedOrdnanceCounts(s, now, null, bay);
  let slot;
  if (bombUsesCharge(s)) {
    const charges = playerImpulseCharges(s);
    const hull = s.entities?.get?.(s.playerId);
    const throwCd = Math.max(0, hull?.data?.impulseCharges?.throwCdT || 0);
    const capacity = resolveImpulseChargeCapacity(s);
    const why = throwCd > 0 ? `Recharging — ${Math.ceil(throwCd)}s` : 'Ready';
    slot = {
      name: `Bomb ×${charges}`, glyph: 'munitions', stock: charges,
      state: throwCd > 0 ? 'cooling' : 'ready', cooldownMs: throwCd * 1000,
      capacity, badge: 'CHARGE', charge: true,
      why: `${why} · up to ${capacity}`, description: FLIGHT_POWER_COPY[4].caption,
    };
  } else slot = readBombBayModel(s, now, bay);
  if (counts.total > 0 || bay.armedCount > 0 || Number(s.player?.armedChargeCount) > 0) {
    slot.unowned = false;
    slot.state = 'armed';
    slot.detonate = slot.running = true;
    slot.live = swarm || undefined;
    slot.name = 'Detonate';
    slot.why = 'Charge armed — press again to detonate';
  }
  return slot;
}

// Lessons need one key's availability, never the full rail or a search for packs.
export function railPowerReady(s, slot) {
  const time = Number(s.simTime);
  const now = Number.isFinite(time) ? time : 0;
  if (slot === POWER_SLOT.bomb) {
    const row = bombSlot(s, now, false);
    return !row.unowned && (row.state === 'ready' || row.state === 'armed');
  }
  if (!cooldownMs(s, slot, now)) return true;
  return slot === POWER_SLOT.pull && collectorRailSlot(s, collectorFitted(s))?.state === 'armed';
}

export function readRailModel(state, nowS) {
  const s = state || {};
  const fields = s.fields || {};
  const now = Number.isFinite(nowS) ? nowS : 0;
  let pullRunning = false, shoveRunning = false, plowRunning = !!fields.coneActive;
  if (Array.isArray(fields.active)) for (const field of fields.active) {
    if (!field || field.tag === 'environmental' || field.tag === 'npc') continue;
    if (field.kind === 'well') pullRunning = true;
    if (field.kind === 'repulsor') shoveRunning = true;
    if (field.kind === 'cone') plowRunning = true;
  }
  const pinPhase = s.massSeed && s.massSeed.phase;
  const pinRunning = pinPhase === 'travel' || pinPhase === 'locking' || pinPhase === 'active' || pinPhase === 'warning';
  const lineRunning = !!displayedPlayerLine(s);
  const swarm = liveSwarmRail(s);
  const lineLiveWhy = swarm && !lineRunning && swarmLineLive(s) ? 'Target in hook reach' : null;
  const wellCd = cooldownMs(s, POWER_SLOT.pull, now);
  const wellLiveWhy = swarm && !wellCd ? swarmWellLive(s, s.entities?.get?.(s.playerId)) : null;
  const pull = fieldSlot(POWER_SLOT.pull, wellCd, pullRunning, wellLiveWhy || 'Ready');
  pull.live = wellLiveWhy != null || undefined;
  Object.assign(pull, collectorRailSlot(s, collectorFitted(s)));
  const cruiseProgress = cruiseChargeProgress(s);
  const cruiseState = isCruising(s) ? 'cruising' : (isCharging(s) ? 'charging' : 'off');
  const driveState = s.input?.travelDrive?.state;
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
    1: pull,
    2: fieldSlot(POWER_SLOT.shove, cooldownMs(s, POWER_SLOT.shove, now), shoveRunning),
    3: fieldSlot(POWER_SLOT.pin, cooldownMs(s, POWER_SLOT.pin, now), pinRunning),
    4: bombSlot(s, now, swarm),
    5: rigSlotState(fields, plowRunning),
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
export function readBombBayModel(state, nowS, bay = null) {
  const rt = state.bombs || {};
  const cells = rt.rack && Array.isArray(rt.rack.cells) ? rt.rack.cells : null;
  let cell = null;
  if (cells) for (const item of cells) {
    if (!(item?.count > 0)) continue;
    if (item.id === rt.selectedId) { cell = item; break; }
    cell ??= item;
  }
  const def = cells ? (cell ? bombDef(cell.id) : null) : bombDef(rt.selectedId);
  if (!bay) {
    bay = {};
    countArmedBombs(state, nowS, null, bay);
  }
  const { deployed, armedCount, fields, worldCount } = bay;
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
        why: locked ? 'Undock to use the bay' : emptyOrdnanceHint(state),
        description: `${dry.name} ×0. ${dry.sentence} ${armedCount} armed; ${fields} active fields. Friendly fire applies.`,
      };
    }
    return {
      name: 'Bomb', glyph: 'weapon',
      state: locked ? 'locked' : 'empty',
      unowned: !liveSwarmRail(state),
      cooldownMs: 0, deployed, armedCount, fields,
      badge: 'RACK EMPTY',
      why: locked ? 'Undock to use charges' : emptyOrdnanceHint(state),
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
function rigSlotState(fields, plowRunning) {
  const held = fields.plow?.held;
  const plowRocks = plowRunning && Array.isArray(held) ? held.length : 0;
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
