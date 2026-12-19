// ORRERY ↔ the live flight HUD (design/frontend/ORRERY.md §7 Phase 1).
//
// hud.js owns targeting, the roster scan and prompts. This adapter reads the authoritative
// instrument sources and hands the sole flight Cluster one plain model. Nothing here owns game state.
//
// Sources (each is the one the old HUD reads, so both always agree):
//   hull/shield/armour  p.hull/hullMax · p.shield/shieldMax · p.armorHp/armorMax
//   energy              p.cap/capMax                      (the live HUD reads cap, not energy)
//   heat                weaponHeatSummary(p.data.weapons)
//   line class          state.lineProgression (systems/lineProgression.js mirror) — the Line Ratchet's
//                       class and the teeth wound toward the next one
//   boost               p.boost.energy / p.boost.max · p.flags.boosting (the afterburner is burning)
//   drift               atan2(vel) − p.rot                 (same frame as playerDefeat.impactDirection)
//   ordnance            readRailModel(state, simTime)     (slots 1..9, states ready/armed/cooling/…)
//   tether              masslineInstrumentReadout(tether) + the attached body's mass — for a
//                       declared manifest, only the measurement the loaded rope earned
import { ensureStyle } from '../kit/style.js';
import { pluralWord } from '../numberFormat.js';
import { HEAT_AMBER_BAND, weaponHeatSummary } from '../weaponHeat.js';
import { telekinesisOwned } from '../../data/telekinesis.js';
import { ALL_SLOTS, BOMB_SLOT_INDEX, FLIGHT_POWER_COPY, TK_SLOT_INDEX, readRailModel, RAIL_SLOTS, railSlotTip, telekinesisFill, telekinesisOrbitPlates, resolveSlotKeys, resolveSlotLabels, slotDescription } from '../powerRail.js';
import { gamepadGlyphForAction, getPromptDevice } from '../bindings.js';
import { controlPrompt, telekinesisPrompt } from '../controlPrompts.js';
import { createArsenalPresentation, readArsenalBindings } from '../../data/arsenalPresentation.js';
import { masslineInstrumentReadout } from '../hudAttention.js';
import { isSwarmGlass } from '../swarmGlass.js';
import { getSwarmTeaching } from '../swarmTeaching.js';
import { SWARM_TEACH_MECHANIC } from '../../data/swarmTeaching.js';
import { loadCrucibleMeta } from '../../systems/survivalRecords.js';
import { massDeclarationForTarget, physicalMassT } from '../../systems/cargoCustody.js';
import { SHIPS } from '../../data/ships.js';
import { WEAPONS } from '../../data/weapons.js';
import { lineBodyFixed, lineBodyMassT, lineWeightWord } from '../lineRelation.js';
import { swarmRailSlotAllowed } from '../../data/swarmControls.js';
import { displayedPlayerLine } from '../../core/inputCapture.js';
import { formatBindingCode, MOUSE_ACTION_LABELS, resolveActionCodes, resolveActionLabel } from '../../data/inputBindingLabels.js';
import { clearAttr, setAttr, setClass, setScaleX } from '../kit/bind.js';
import { heldPower, powerUsesReleasePreview } from '../../systems/powerVerbs.js';
import { injectOrrery } from './tokens.js';
import { reducedMotion } from './motion.js';
import { getFlashReduced } from '../accessibility.js';
import { createFlightCluster, currentPowerSlot } from './flightCluster.js';
import { applyOrreryHudSkin } from './hudSkin.js';
import { currentDenial, mountArsenalDenials } from '../arsenalDenials.js';
import { digitIndex, getPromptDeck } from '../promptDeck.js';
// fh2-feel-swarm-curve-17: the champion nameplate data read. The reader lives in
// hudBrackets.js beside its ink (threatHalo's sim-side importers must not pull this
// adapter chain in); re-exported here so the read adapter supplies it, per the brief.
export { championNameplateFor, liveChampionNameplate } from '../hudBrackets.js';

const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));

// The six flight powers: one name per power everywhere on the flight HUD.
const GROUP_NAME = Object.freeze({ TELEKINESIS: 'Telekinesis', PULL: 'Pull', SHOVE: 'Shove', PIN: 'Pin', BAY: 'Bomb', RIG: 'Plow', ROPE: 'Rope' });
const GROUP_ICON = Object.freeze({ Telekinesis: 'target', Pull: 'well', Shove: 'repel', Pin: 'seed', Bomb: 'munitions', Plow: 'cone', Rope: 'line' });
// One tint per power: the Cluster colours each key's mark so a glance tells them apart.
const GROUP_POWER = Object.freeze({ TELEKINESIS: 'telekinesis', PULL: 'pull', SHOVE: 'shove', PIN: 'pin', BAY: 'bomb', RIG: 'plow', ROPE: 'line' });
// The rail's 24-px glyph names → the 48-px kit icon file names the Cluster masks.
const SLOT_ICON = Object.freeze({ munitions: 'munitions', blast: 'fire', tether: 'line', seed: 'seed', well: 'well', repel: 'repel', cone: 'cone', skim: 'skim', weapon: 'munitions' });
const SLOT_ARSENAL = Object.freeze({ 0: 'power_travel_burn', 1: 'field_well_standard', 2: 'field_repulsor_standard',
  3: 'field_seed_standard', 4: 'power_charge', 5: 'field_cone_standard', 6: 'power_massline' });
const PRESENTED_ID = Object.freeze({ 0: 'travel', 1: 'pull', 2: 'shove', 3: 'pin', 4: 'bomb', 5: 'rig', 6: 'line' });
const VERB_TO_SLOT = Object.freeze({
  travel: 0, travelBurn: 0,
  pull: 1, deployWell: 1,
  shove: 2, deployRepulsor: 2,
  pin: 3, deployMassSeed: 3,
  bomb: 4, chargeThrow: 4, dropBomb: 4, swarmBombThrow: 4, chargeDetonate: 4,
  rig: 5, plow: 5, toggleClearingCone: 5, toggleSkimCollector: 5,
  line: 6, tether: 6,
});

export const POWER_CAPTION_LIMIT = 3;
export const POWER_CAPTION_DURATION_MS = 2500;

/**
 * True during a player's first Swarm run on this profile (zero completed Swarm runs in history).
 * Every power key press in that first Swarm run shows the one-line caption over the power bar.
 */
export function isFirstSwarmRunOnProfile(state, profile = null) {
  const inSwarm = isSwarmGlass(state)
    || !!(state?.run && state.run.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive' && state.run.phase !== 'ended');
  if (!inSwarm) return false;
  if (!profile) return true;
  const history = Array.isArray(profile.history) ? profile.history : [];
  return history.length === 0;
}

/**
 * Consume one press of a flight power key (`1`..`6`) for the first-use caption strip.
 * Shows the power's one-line caption on the first 3 presses per key in a save, and on every
 * press during the first Swarm run on a profile. Returns `{ power, name, text }` or `null`.
 */
export function consumePowerCaption(state, slotIndex, { profile = null } = {}) {
  const copy = FLIGHT_POWER_COPY[slotIndex];
  if (!copy || !state) return null;
  if (isFirstSwarmRunOnProfile(state, profile)) {
    return { power: copy.power, name: copy.name, text: copy.caption };
  }
  const player = state.player;
  if (!player || typeof player !== 'object') return null;
  if (!player.hints || typeof player.hints !== 'object') player.hints = {};
  const key = `powerCaption_${copy.power}`;
  const used = Number(player.hints[key]) || 0;
  if (used >= POWER_CAPTION_LIMIT) return null;
  player.hints[key] = used + 1;
  return { power: copy.power, name: copy.name, text: copy.caption };
}


/** The rail's slots grouped by band, each with a stable id (its rail index) and its live key label. */
export function buildOrdnanceGroups(bindings) {
  const labels = resolveSlotLabels(bindings);
  const keys = resolveSlotKeys(bindings);
  const groups = [];
  const byName = new Map();
  for (const slot of ALL_SLOTS) {
    const name = GROUP_NAME[slot.band] || String(slot.band);
    const power = GROUP_POWER[slot.band] || '';
    let g = byName.get(name);
    if (!g) { g = { name, icon: GROUP_ICON[name] || 'weapon', power, slots: [] }; byName.set(name, g); groups.push(g); }
    g.slots.push({
      id: String(slot.index), action: slot.action, key: labels[slot.index] || '—', name: slot.name,
      icon: SLOT_ICON[slot.glyph] || slot.glyph || 'weapon', power,
      keys: keys[slot.index] || '', description: slotDescription(slot.index),
    });
  }
  // A collapsed node answers "what is in this band" without unfolding it.
  for (const g of groups) g.tip = groupTip(g);
  return groups;
}

/** A folded node's tip: a one-power band explains that power; a wider band lists its keys. */
export function groupTip(group) {
  const only = group.slots.length === 1 ? group.slots[0] : null;
  if (only && only.description) return `${only.name} — ${only.description} (${only.key})`;
  return `${group.name} — ${group.slots.map((s) => `${s.name} ${s.key}`).join(' · ')}`;
}

/**
 * Remembers each cooling slot's first-seen remaining time so a cooldown can be drawn as a fraction
 * (the rail model reports only the time left).
 */
export function createCooldownTracker() {
  const started = new Map();
  return function fraction(index, slot) {
    if (!slot || slot.state !== 'cooling') { started.delete(index); return null; }
    const left = Math.max(0, Number(slot.cooldownMs) || 0);
    const prev = started.get(index);
    if (prev == null || left > prev) started.set(index, left);
    const total = started.get(index) || 1;
    return Math.max(0, Math.min(1, 1 - left / total));
  };
}

const REST_SLOT_INDEX = (RAIL_SLOTS.find((slot) => slot.action === 'tether') || RAIL_SLOTS[0] || { index: 1 }).index;
const RAIL_STATE = Object.freeze({ ready: 'ready', armed: 'armed', cooling: 'cooldown', empty: 'empty', locked: 'locked', unaffordable: 'locked' });

function readClusterBindings(state) {
  const bindings = {};
  for (const slot of ALL_SLOTS) if (slot.action) bindings[slot.action] = resolveActionCodes(state, slot.action);
  return bindings;
}

// One presentation reader per game state: its static part (text, glyphs, key labels) is cached on the
// fitting / mode / binding signature, so the slow HUD clock only recomputes readiness.
const PRESENTATION = new WeakMap();
function presentationFor(state) {
  let reader = PRESENTATION.get(state);
  if (!reader) { reader = createArsenalPresentation(); PRESENTATION.set(state, reader); }
  return reader;
}

/** The words under a socket: what it does now, its most relevant limit, and any hint (cycle key, denial). */
function presentedDescription(pe) {
  return [pe.sentence, pe.limits[0], ...(pe.hints || [])].filter(Boolean).join(' ');
}

function availableCodes(codes, claimedDigits) {
  const list = Array.isArray(codes) ? codes : (codes ? [codes] : []);
  return claimedDigits?.length ? list.filter(code => !claimedDigits.includes(digitIndex(code) + 1)) : list;
}

function activeLineControlHint(state, claimedDigits, device) {
  if (!displayedPlayerLine(state)) return '';
  if (device === 'touch') return 'Slide Rope up to reel in · Down to pay out · Tap Rope to let go';
  if (device === 'gamepad') {
    const key = controlPrompt('tether', device, state);
    return key ? `Press ${key} again to let go` : '';
  }
  const label = action => {
    const codes = resolveActionCodes(state, action);
    const available = availableCodes(codes, claimedDigits);
    if (available.length === codes.length) return resolveActionLabel(state, action);
    return available.map(code => formatBindingCode(code)).join('/') || MOUSE_ACTION_LABELS[action] || '';
  };
  const key = label('tether');
  if (!key) return '';
  // The Rope key only latches and lets go (owner 2026-12-13). Reeling lives on the dedicated reel
  // keys, unbound by default: a pilot who bound them sees them named here.
  const first = action => {
    const code = availableCodes(resolveActionCodes(state, action), claimedDigits)[0];
    return code ? formatBindingCode(code) : '';
  };
  const parts = [`Press ${key} again to let go`];
  const reelIn = first('reelIn');
  const reelOut = first('reelOut');
  if (reelIn) parts.push(`${reelIn} REEL IN`);
  if (reelOut) parts.push(`${reelOut} PAY OUT`);
  return parts.join(' · ');
}

const TK_SLOT = ALL_SLOTS.find((slot) => slot.index === TK_SLOT_INDEX);

/**
 * The lead entry: Telekinesis, first on the bar. Its readiness is the tile's own fill, read from the
 * one field the sim writes (`player.telekinesis.readyAt`): `ready` 0..1, and while it is under 1 the
 * socket is `cooldown` with `cooldown` = the same fraction so the tile's ring and wipe rise with it.
 * It stays off the rank (index 9), so the Swarm six-icon filter and every rank index are untouched.
 */
function readTelekinesisEntry(state, device) {
  const { fill, remainingS } = telekinesisFill(state);
  const cooling = fill < 1;
  const key = device === 'touch' ? 'TAP' : controlPrompt('telekinesis', device, state);
  const phase = state && state.player && state.player.telekinesis ? state.player.telekinesis.phase : null;
  const entry = {
    state: cooling ? 'cooldown' : 'ready', key, arsenalId: '', iconOnly: false, lead: true, ready: fill, label: TK_SLOT.name,
  };
  if (cooling) {
    entry.cooldown = fill;
    entry.cooldownSec = Math.max(1, Math.ceil(remainingS));
    const nowS = Number(state && state.simTime);
    if (Number.isFinite(nowS) && Number.isFinite(remainingS)) entry.readyAtS = nowS + Math.max(0, remainingS);
  }
  if (phase === 'aim') { entry.active = true; entry.running = true; entry.held = true; }
  if (!telekinesisOwned(state)) entry.hidden = true;
  // D7 held-count readout: one hull fraction per orbiting plate, painted beside the TK
  // recharge pip by the cluster. Nothing held publishes nothing.
  const orbitPlates = telekinesisOrbitPlates(state);
  if (orbitPlates.length) entry.orbitPlates = orbitPlates;
  const orbitWhy = orbitPlates.length ? `${orbitPlates.length} ${pluralWord(orbitPlates.length, 'plate')} orbiting` : '';
  const why = [cooling ? `Recharging — ${entry.cooldownSec}s` : '', orbitWhy].filter(Boolean).join(' · ');
  const description = device === 'kbm' ? TK_SLOT.description : telekinesisPrompt(state, device);
  entry.tip = railSlotTip({ name: TK_SLOT.name, keys: key, description, why });
  entry.briefTip = [key ? `${TK_SLOT.name} · ${key}` : TK_SLOT.name, cooling ? why : description].filter(Boolean).join('\n');
  return entry;
}

export function readOrdnanceModel(state, tracker, bindings, options = {}) {
  const nowS = Number(state && state.simTime) || 0;
  const rail = readRailModel(state, nowS);
  bindings ??= readClusterBindings(state);
  const device = state?.input?.promptDevice || getPromptDevice();
  const claimedDigits = device === 'kbm' ? options.claimedDigits : null;
  const displayBindings = claimedDigits?.length
    ? Object.fromEntries(Object.entries(bindings).map(([action, codes]) => [action, availableCodes(codes, claimedDigits)]))
    : bindings;
  const labels = device === 'kbm' ? resolveSlotLabels(displayBindings) : null;
  const keys = device === 'kbm' ? resolveSlotKeys(displayBindings) : null;
  const held = options.held !== undefined ? options.held : heldPower(state);
  const firingUntil = options.firingUntil;
  const nowWall = options.nowWall || (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const acts = state && state.input && state.input.actions;
  // The presentation reads the same remappable binding table; a caller's override wins per action.
  const presented = presentationFor(state).read(state, {
    rail, nowS, bindings: { ...readArsenalBindings(state), ...displayBindings },
    // the owner's latest refusal ("Too big to take whole"), quoted while it still explains the dead net
    denial: currentDenial(options.denial, Number(state && state.tick)),
  });
  const out = {};
  out[String(TK_SLOT_INDEX)] = readTelekinesisEntry(state, device);
  for (const slot of RAIL_SLOTS) {
    // S5: the Swarm bar is six icons — the five powers and the Line; travel stays off it.
    if (!swarmRailSlotAllowed(state, slot.index)) continue;
    const r = rail[slot.index] || {};
    const pe = presented.entries[PRESENTED_ID[slot.index]];
    const copy = FLIGHT_POWER_COPY[slot.index] || null;
    const st = RAIL_STATE[r.state] || 'ready';
    const isBomb = slot.index === BOMB_SLOT_INDEX;
    const arsenalId = SLOT_ARSENAL[slot.index] || '';
    const kbLabel = labels?.[slot.index] || '';
    const slotKeyLabel = device === 'touch' ? 'TAP'
      : device === 'gamepad' ? gamepadGlyphForAction(slot.action)
        : kbLabel || MOUSE_ACTION_LABELS[slot.action] || '';
    const entry = {
      state: st,
      key: slotKeyLabel,
      arsenalId,
    };
    entry.iconOnly = false;
    if (isBomb) entry.consumable = true;
    if (r.live === true) entry.live = true;
    const progress = tracker?.(slot.index, r);
    if (st === 'cooldown') {
      entry.cooldown = progress ?? 0;
      const ms = Math.max(0, Number(r.cooldownMs) || 0);
      entry.cooldownSec = ms > 0 ? Math.max(1, Math.ceil(ms / 1000)) : 0;
      // When the sim says this slot is usable again: the cluster re-reads on that frame.
      if (ms > 0) entry.readyAtS = nowS + ms / 1000;
    }
    const refusedAt = options.refusedUntil?.get(slot.index);
    if (refusedAt != null && nowWall < refusedAt) entry.refused = true;
    if (r.absent === true || r.unowned === true) entry.hidden = true;

    const canHold = slot.index < 1 || slot.index > 5 || powerUsesReleasePreview(state, slot.action);
    const isHeld = canHold && ((held && VERB_TO_SLOT[held] === slot.index)
      || (slot.index === 1 && acts?.pull?.held === true)
      || (slot.index === 3 && acts?.pin?.held === true)
      || (slot.index === 4 && acts?.bomb?.held === true)
      || (slot.index === 6 && (acts?.massline?.held === true || acts?.massline?.source != null)));

    const isFiring = slot.index !== 5 && ((firingUntil && firingUntil.has(slot.index) && nowWall < firingUntil.get(slot.index))
      || (slot.index === 6 && (acts?.tetherFire === true || acts?.massline?.latch === true)));

    if (isHeld) entry.held = true;
    if (isFiring) entry.firing = true;
    if (r.running === true) entry.running = true;
    if (isHeld || isFiring || r.running === true) entry.active = true;

    if (copy) {
      if (isBomb) {
        const detonate = r.detonate === true || st === 'armed';
        entry.detonate = detonate;
        entry.label = detonate ? 'Detonate' : copy.name;
      } else if (slot.index === 5) {
        const plowRocks = Number(r.plowRocks) > 0 ? Math.floor(Number(r.plowRocks)) : 0;
        entry.active = r.running === true || st === 'armed';
        entry.running = entry.active;
        if (plowRocks > 0) entry.plowCount = plowRocks;
        entry.label = plowRocks > 0 ? 'Launch' : copy.name;
        entry.shortLabel = entry.label;
      } else {
        entry.label = slot.action === 'tether' ? r.name : copy.name;
      }
    } else if (pe && slot.index >= 1) {
      entry.label = pe.label;
    }

    if (Number.isFinite(r.stock)) entry.count = r.stock;
    else if (pe && pe.charges && Number.isFinite(pe.charges.count)) entry.count = pe.charges.count;
    else {
      const count = /×(\d+)/.exec(String(r.name || ''));
      if (count) entry.count = Number(count[1]);
    }

    const cleanWhy = (st !== 'ready' && st !== 'armed') ? (r.why || '') : (pe?.denial?.text || '');
    const tipKeyLine = slot.index === 6 ? entry.key : keys?.[slot.index] || entry.key;
    if (copy) {
      // An unbound socket has no keycap to aim at; surface the presentation's bind guidance on the
      // reason line so the tip still tells the player where the key is set.
      const bindHint = !tipKeyLine && pe
        ? ((pe.hints || []).find((h) => /^Bind /.test(h)) || '')
        : '';
      const caption = slot.action === 'tether' ? r.description : copy.caption;
      entry.tip = railSlotTip({
        name: entry.label,
        keys: tipKeyLine,
        description: caption,
        why: cleanWhy || bindHint,
      });
      if (slot.action === 'tether') {
        const hint = activeLineControlHint(state, claimedDigits, device);
        if (hint) entry.tip += `\n${hint}`;
      }
      entry.briefTip = [entry.key ? `${entry.label} · ${entry.key}` : entry.label, caption].filter(Boolean).join('\n');
    } else {
      entry.tip = pe && slot.index !== 0
        ? railSlotTip({
          name: pe.label, keys: tipKeyLine,
          description: presentedDescription(pe),
          why: [r.why, pe.denial && pe.denial.text].filter(Boolean).join(' — '),
        })
        : railSlotTip({
          name: r.name || slot.name,
          keys: tipKeyLine,
          description: r.description || slotDescription(slot.index),
          why: r.why || '',
        });
      const title = pe?.label || r.name || slot.name;
      const binding = entry.key;
      const description = pe?.sentence || r.description || slotDescription(slot.index);
      const summary = pe?.denial?.text || (st !== 'ready' && st !== 'armed' ? r.why : '')
        || description.match(/^.*?[.!?](?=\s+[A-Z]|$)/)?.[0] || description;
      entry.briefTip = [binding ? `${title} · ${binding}` : title, summary].filter(Boolean).join('\n');
    }
    if (claimedDigits?.length && !kbLabel && bindings[slot.action]?.length && slot.index !== 6) {
      const notice = 'Use this button while the number key answers the call.';
      entry.key = '—';
      entry.tip += `\n${notice}`;
      entry.briefTip = [entry.label || slot.name, notice].filter(Boolean).join('\n');
    }
    out[String(slot.index)] = entry;
  }
  return out;
}

function finite(n, d = 0) { return Number.isFinite(n) ? n : d; }

/** The travel drive as the sim publishes it, or null when the drive axis is off. */
function travelDriveOf(state) {
  const drive = state && state.input ? state.input.travelDrive : null;
  return drive && typeof drive === 'object' ? drive : null;
}

const WEAPON_DEF_BY_ID = new Map(WEAPONS.map((def) => [def.id, def]));

/** A fitted gun as the pilot reads it: the live runtime's name (a Forge form overwrites it), else
 *  the shipped definition's name. Ids never reach the glass — a defId is not a word. */
function gunDisplayName(w) {
  if (!w) return null;
  if (typeof w.name === 'string' && w.name.trim()) return w.name.trim();
  for (const id of [w.defId, w.id]) {
    const def = id ? WEAPON_DEF_BY_ID.get(String(id)) : null;
    if (def && typeof def.name === 'string' && def.name.trim()) return def.name.trim();
  }
  return null;
}

/** The Cluster's model. Only the caller's tracker and heat scratch are updated. */
export function readClusterModel(state, p, { tracker = null, ordnance = null, bindings = null, weaponHeatScratch = null, weaponHeatSlotsScratch = null } = {}) {
  if (!p) return null;
  const drive = travelDriveOf(state);
  const vx = finite(p.vel && p.vel.x);
  const vz = finite(p.vel && p.vel.z);
  const speed = Math.hypot(vx, vz);
  let drift = 0;
  if (speed > 8 && Number.isFinite(p.rot)) {
    let rel = (Math.atan2(vz, vx) - p.rot) * 180 / Math.PI;
    while (rel > 180) rel -= 360;
    while (rel <= -180) rel += 360;
    drift = rel;
  }
  // W2-1 (OVH-08b): the clock goes in so the per-gun lock (`_lockUntil`) is part of the reading —
  // without it the gauge showed a locked gun as merely cooling.
  const mounts = p.data?.weapons;
  const heatSlots = weaponHeatSlotsScratch || [];
  const heat = weaponHeatSummary(mounts, weaponHeatScratch, finite(state?.simTime, NaN), heatSlots);
  const player = (state && state.player) || {};
  const tether = displayedPlayerLine(state);
  const ml = masslineInstrumentReadout(tether);
  let tetherModel = null;
  if (ml) {
    // tether.attachmentId is an attachment identity (`att_000001`), never an entity id —
    // the body it names lives in the attachment ledger. tether.targetId/payloadId are
    // already entity ids, so they resolve directly as the fallback.
    const ledger = state.combat && state.combat.attachments && state.combat.attachments.byId;
    const attachment = tether.attachmentId != null && ledger ? ledger[String(tether.attachmentId)] : null;
    const attachedId = attachment && attachment.targetId != null
      ? attachment.targetId
      : (tether.targetId ?? tether.payloadId);
    const body = attachedId != null && state.entities && typeof state.entities.get === 'function' ? state.entities.get(attachedId) : null;
    let mass = physicalMassT(body);
    const decl = mass != null ? massDeclarationForTarget(state, body) : null;
    if (decl) {
      // The rope is a scale: for a declared manifest the only honest tonnage is the
      // measurement the loaded line earned — the durable slip is the record of it, and
      // the live telemetry projection mirrors the same slipId while the latch holds.
      // Before the dwell completes the readout is honestly unknown; the body's hidden
      // stamp and the manifest's claim are both kept off the glass.
      mass = null;
      const slipId = `mass-slip:${decl.sourceOfferId}:${decl.targetSlot}`;
      const slips = state.economyContracts && state.economyContracts.massScale
        ? state.economyContracts.massScale.slips : null;
      const slip = slips && slips[slipId];
      const slipMass = slip && Number(slip.measuredMassT);
      const mw = player.masslineTelemetry && player.masslineTelemetry.massWeighing;
      const mwMass = mw && mw.slipId === slipId && mw.targetId === body.id
        ? Number(mw.measuredMassT) : NaN;
      if (Number.isFinite(slipMass) && slipMass > 0) mass = slipMass;
      else if (Number.isFinite(mwMass) && mwMass > 0) mass = mwMass;
    }
    const shownMass = mass != null && mass > 0 ? Math.round(mass) : null;
    tetherModel = {
      state: 'Payload',
      mass: shownMass,
      strain: ml.load,
      // One plain word. A declared load stays blank until the rope has actually weighed it.
      weight: lineWeightWord(shownMass, lineBodyMassT(p), !decl && lineBodyFixed(body)),
    };
  }
  return {
    hull: finite(p.hull), hullMax: finite(p.hullMax, 1),
    shield: finite(p.shield), shieldMax: finite(p.shieldMax, 0),
    armor: finite(p.armorHp), armorMax: finite(p.armorMax, 0),
    energy: finite(p.cap), energyMax: finite(p.capMax, 0),
    heat: finite(heat && heat.frac),
    // Autofire: the heat row carries the one short word AUTO while the combat stick owns fire
    // (there is no DOM gunsight pulse any more — fh2-feel-frame-16).
    autoFire: !!(state && state.input && state.input.autoFire),
    // W2-1: the lock the gauge must name — flightCluster reads these to show the countdown.
    heatLocked: !!(heat && heat.locked),
    heatOverheated: !!(heat && heat.overheated),
    heatLockRemainingS: finite(heat && heat.lockRemainingS),
    // The gun the heat row names while it is hot or locked, in player words. Null when nothing is hot.
    heatWeaponName: heat.displayIndex >= 0 ? gunDisplayName(mounts[heat.displayIndex]) : null,
    heatPartialLock: heat.partialLock,
    heatSlots,
    // Field Hardware: progress is the Line Ratchet's teeth, wound from the progression owner's bag
    // (systems/lineProgression.js; the worker view mirrors it). The ratchet reads it, never writes it.
    line: (state && state.lineProgression) || null,
    boost: p.boost && p.boost.max > 0 ? Math.max(0, Math.min(1, p.boost.energy / p.boost.max)) : 0,
    boosting: !!(p.flags && p.flags.boosting),
    // burning, not recovering: the ratchet's DRIVE tag belongs to a spooling or engaged drive only
    driveActive: !!(drive && (drive.state === 'spooling' || drive.state === 'engaged')),
    drift,
    // Swarm hides the weight word. Adventure (and a docked or mapped cluster) may show Light
    // or Heavy. Tonnes and strain percent are not part of this readout.
    quietTelemetry: isSwarmGlass(state),
    swarm: isSwarmGlass(state),
    ordnance: ordnance || readOrdnanceModel(state, tracker, bindings),
    tether: tetherModel,
  };
}

// The measured cluster and radar wrap (including the two chart controls) end
// on the same baseline. The touch deck supplies its own corner anchors.
const HOST_CSS = `
#hud[data-hud-cluster="visor"] {
  --flight-gap:6px;
  --visor-chart-bottom:clamp(12px,1.8vh,20px);
  --visor-chart-height:clamp(136px,18vh,184px);
}
#hud[data-hud-cluster="visor"] .orr-hud-cluster {
  position:absolute; left:calc(clamp(12px,1.2vw,20px) + var(--sf-safe-inset-x,0px));
  bottom:var(--visor-chart-bottom); z-index:14; pointer-events:none; transform:none;
}
#hud[data-hud="orrery"][data-hud-cluster="visor"] .sf-radar-wrap--chart .sf-flight-chart__plate { filter:none; }
#hud .sf-flight-chart__footer {
  gap:var(--flight-gap); margin-top:var(--flight-gap); align-items:stretch;
}
#hud .sf-flight-chart__footer::before { content:none; }
#hud .sf-flight-chart__footer :is(.sf-flight-chart__open,.sf-flight-chart__range) {
  box-sizing:border-box; justify-content:center; flex:1; gap:var(--flight-gap);
  padding:2px 6px; min-height:32px; border-radius:0; background:#0a1822; box-shadow:none;
  border:1px solid #456573; font-size:var(--sf-hud-fs-label,14px);
}
#hud .sf-flight-chart__footer button:is(:hover,:focus-visible,[aria-pressed="true"]) {
  color:#ffdc8b; border-color:currentColor; box-shadow:inset 0 -2px currentColor;
}
@media (pointer:coarse) {
  #hud[data-hud-cluster="visor"] .sf-flight-chart__footer button { min-height:44px; }
}
@media (min-height:600px) {
  :root:not([data-sf-mobile-flight="1"]) #hud[data-hud-cluster="visor"] .sf-rightdock:has(.sf-radar-wrap--chart) {
    --visor-chart-width:min(calc(var(--visor-chart-height) * 1.92),calc((100vw - 2 * var(--sf-safe-inset-x,0px)) * .32));
  }
}
`;

// The touch deck owns its buttons, bindings and gestures. Reuse those nodes and
// the same HUD snapshot. No second readiness scan or per-frame selector walk.
function bindTouchInstruments(root) {
  const status = root?.querySelector('.mf-status');
  if (!status) return null;
  const heat = document.createElement('div');
  heat.className = 'mf-row';
  heat.dataset.k = 'heat';
  heat.setAttribute('role', 'meter');
  heat.setAttribute('aria-label', 'Heat');
  heat.innerHTML = '<span class="mf-lab">Heat</span><span class="mf-scale"><i class="mf-fill"></i></span>';
  const fill = heat.querySelector('.mf-fill');
  status.insertBefore(heat, status.querySelector('[data-k="energy"]'));
  const keys = [];
  for (const slot of RAIL_SLOTS) {
    const button = root.querySelector(slot.action === 'tether' ? '.mf-tether' : `.mf-power[data-power="${slot.action}"]`);
    if (button) keys.push({ button, id: String(slot.index), label: button.getAttribute('aria-label') });
  }
  let last = null;
  return {
    root,
    update(model) {
      setScaleX(fill, model.heat);
      setAttr(heat, 'aria-valuenow', Math.round(model.heat * 100));
      setClass(heat, 'is-hot', model.heatLocked || model.heat >= HEAT_AMBER_BAND);
      setClass(root, 'is-strained', model.tether?.strain >= .85);
      if (model.ordnance === last) return;
      last = model.ordnance;
      const current = currentPowerSlot(last);
      for (const { button, id, label } of keys) {
        const slot = last[id];
        const seconds = slot?.cooldownSec;
        const action = !slot || slot.hidden || slot.state === 'empty' ? 'Empty'
          : slot.held ? 'Held' : slot.detonate ? 'Armed' : slot.active ? 'Active'
            : seconds ? `${seconds}s` : slot.state === 'locked' ? 'Locked' : 'Ready';
        setAttr(button, 'data-readiness', action);
        setClass(button, 'is-current', current === id);
        setClass(button, 'is-cooling', !!seconds && !slot.active);
        setAttr(button, 'aria-label', `${action}. ${slot?.tip || label}`);
      }
    },
    dispose() {
      heat.remove();
      setClass(root, 'is-strained', false);
      for (const { button, label } of keys) {
        clearAttr(button, 'data-readiness');
        setClass(button, 'is-current', false);
        setClass(button, 'is-cooling', false);
        if (label) setAttr(button, 'aria-label', label);
      }
    },
  };
}

/**
 * Mount the ORRERY Cluster into the live HUD root. Returns { update(state, p, slow), dispose }.
 * `slow` gates the ordnance read (it scans charges) to the HUD's slow clock; everything else is
 * guarded by the Cluster's own change detection, so a settled frame writes nothing.
 */
/** The earliest sim time any cooling socket in `ordnance` becomes usable, or Infinity. */
export function ordnanceReadyAt(ordnance) {
  let at = Infinity;
  if (!ordnance) return at;
  for (const id in ordnance) {
    const t = ordnance[id]?.readyAtS;
    if (Number.isFinite(t) && t < at) at = t;
  }
  return at;
}

/**
 * Which side of the ship a hit landed on, in the instrument's own frame (nose up): 'left', 'right',
 * or '' when unknown. Uses the presented camera projection, so the side matches what the pilot sees.
 */
export function struckSide(player, hitPos, worldToScreen) {
  if (!player?.pos || !hitPos || typeof worldToScreen !== 'function' || !Number.isFinite(player.rot)) return '';
  const hx = Number(hitPos.x), hz = Number(hitPos.z);
  if (!Number.isFinite(hx) || !Number.isFinite(hz)) return '';
  // Three distinct out records: a projector may otherwise hand back one shared scratch.
  const at = worldToScreen({ x: player.pos.x, y: 0, z: player.pos.z }, { x: 0, y: 0, onScreen: false });
  const nose = worldToScreen({ x: player.pos.x + Math.cos(player.rot) * 40, y: 0, z: player.pos.z + Math.sin(player.rot) * 40 },
    { x: 0, y: 0, onScreen: false });
  const hit = worldToScreen({ x: hx, y: 0, z: hz }, { x: 0, y: 0, onScreen: false });
  if (!at || !nose || !hit) return '';
  const fx = nose.x - at.x, fy = nose.y - at.y;
  const ux = hit.x - at.x, uy = hit.y - at.y;
  const cross = fx * uy - fy * ux;
  const span = Math.hypot(fx, fy) * Math.hypot(ux, uy);
  // A hit almost dead ahead or astern has no side worth naming.
  if (!(span > 0) || Math.abs(cross) / span < .26) return '';
  return cross > 0 ? 'right' : 'left';
}

export function mountOrreryCluster(root, state, { bus = null, helpers = null } = {}) {
  if (!root || typeof document === 'undefined') return null;
  injectOrrery();
  ensureStyle(document, 'sf-orrery-hud-host', HOST_CSS);
  const player = state && state.entities && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  const defId = (player && player.data && (player.data.defId || player.data.shipId)) || 'ship_kestrel';
  const def = SHIP_BY_ID.get(defId);
  const defName = (def && def.name) || 'Hull';
  const classLine = `${def && def.role ? def.role : 'hull'} · tier ${def && Number.isFinite(def.tier) ? def.tier : 0}`;
  const customName = customNameForActiveHull(state);
  const host = document.createElement('div');
  host.className = 'orr-hud-cluster';

  const firingUntil = new Map();
  // A refused press opens its socket's notch for as long as the refusal caption is fresh.
  const refusedUntil = new Map();
  const REFUSED_DURATION_MS = 900;
  let readyAtS = Infinity;
  const FLASH_DURATION_MS = 400;
  let lastActiveSig = '';
  // First-use power caption strip: 2.5 s one-shot timer (no rAF loop).
  let activeCaption = null;
  let captionUntilWall = 0;
  let captionTimer = null;
  let cachedProfile = null;
  let cachedProfileRunId = null;
  let linePressed = false;

  const readProfileForRun = (liveState) => {
    const runKey = liveState?.run ? `${liveState.run.kind || ''}:${liveState.run.phase || ''}:${liveState.run.seed || ''}` : 'adventure';
    if (runKey !== cachedProfileRunId) {
      cachedProfileRunId = runKey;
      try { cachedProfile = loadCrucibleMeta(); } catch { cachedProfile = null; }
    }
    return cachedProfile;
  };

  const triggerPowerCaption = (liveState, slotIdx) => {
    // DEMO-SWARM-TUTOR-1 (owner demo 2026-11-23): inside a Swarm run the power hint is a TEACHING
    // CARD, so it takes the one Swarm teaching lane (one at a time, in the margin) instead of
    // drawing its own strip over the power bar beside the round brief and the first-sighting card.
    const teaching = isSwarmGlass(liveState) ? getSwarmTeaching() : null;
    const copy = FLIGHT_POWER_COPY[slotIdx] || null;
    const mechanic = copy ? SWARM_TEACH_MECHANIC.power(copy.power) : '';
    // A press while this power's card is still on the glass completes the lesson the card names
    // (for a two-stage power the follow-up press IS the rest of it) — the card retires early and
    // nothing re-offers. The lesson never depends on this press: it was already spent when the
    // card was offered, below, so a card that times out unread can never re-teach either
    // (XR-DEMO-SWARM-TUTOR-1 — the card must not wait on a second press to count the lesson).
    if (teaching && mechanic && teaching.used(mechanic) === true) return;
    const shown = consumePowerCaption(liveState, slotIdx, { profile: readProfileForRun(liveState) });
    if (!shown) return;
    if (teaching) {
      const verdict = teaching.offer({
        id: `swarm:power:${shown.power}`,
        mechanic,
        kicker: shown.name,
        line: shown.text,
      });
      // The first press IS the mechanic being used — the card exists because the player just did
      // the thing. Spend the lesson the moment the card is offered (never before, or the offer
      // itself would read as spent), so the ~6 s read window and Again both stay truthful.
      if (verdict === 'shown') teaching.spend(mechanic);
      return;
    }
    showPowerCaption(shown);
  };

  const showPowerCaption = (shown) => {
    const nowWall = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    activeCaption = shown;
    captionUntilWall = nowWall + POWER_CAPTION_DURATION_MS;
    if (captionTimer) clearTimeout(captionTimer);
    captionTimer = setTimeout(() => {
      captionTimer = null;
      activeCaption = null;
      captionUntilWall = 0;
      cluster.setPowerCaption?.(null);
    }, POWER_CAPTION_DURATION_MS);
    cluster.setPowerCaption?.(activeCaption);
  };

  const onActivateSocket = ({ id, slot }) => {
    const slotIdx = Number(id) || (slot && Number(slot.id)) || 0;
    if (slotIdx === TK_SLOT_INDEX) {
      const device = state?.input?.promptDevice || getPromptDevice();
      showPowerCaption({ power: 'telekinesis', name: TK_SLOT.name,
        text: device === 'kbm' ? TK_SLOT.description : telekinesisPrompt(state, device) });
      return;
    }
    if (slotIdx === 6) triggerPowerCaption(state, slotIdx);
    const action = slot.action;
    if (action && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      const codes = resolveActionCodes(state, action);
      const code = codes && codes[0];
      if (code) {
        if (slotIdx === 6) {
          const nowWall = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
          firingUntil.set(slotIdx, nowWall + FLASH_DURATION_MS);
          ordnance = null;
        }
        const Ctor = typeof KeyboardEvent === 'function' ? KeyboardEvent
          : (typeof window.KeyboardEvent === 'function' ? window.KeyboardEvent : null);
        const downEvt = Ctor ? new Ctor('keydown', { code, bubbles: true }) : { type: 'keydown', code, bubbles: true };
        window.dispatchEvent(downEvt);
        setTimeout(() => {
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            const upEvt = Ctor ? new Ctor('keyup', { code, bubbles: true }) : { type: 'keyup', code, bubbles: true };
            window.dispatchEvent(upEvt);
          }
        }, 120);
      }
    }
  };

  const onOpenMore = () => {
    if (bus && typeof bus.emit === 'function') {
      bus.emit('ui:contextWheelToggle', { source: 'power-bar' });
    }
  };

  const cluster = createFlightCluster({
    shipId: defId,
    name: customName || defName,
    classLine,
    groups: buildOrdnanceGroups(readClusterBindings(state)),
    // before anything is engaged the Hand rests on the Line: the game's signature verb
    restSlot: String(REST_SLOT_INDEX),
    onActivateSocket,
    onOpenMore,
  });
  cluster.el.setAttribute('data-why-above', '');
  host.appendChild(cluster.el);
  // The visor layout names itself on the host and on #hud (the rules that used :has() to find it
  // made every HUD text write re-check them).
  host.classList.add('orr-hud-cluster--visor');
  root.appendChild(host);
  root.dataset.hud = 'orrery';
  root.dataset.hudCluster = 'visor';
  const removeSkin = applyOrreryHudSkin(document);
  cluster.arrive();
  const tracker = createCooldownTracker();
  const weaponHeatScratch = {};
  const weaponHeatSlotsScratch = [];
  let ordnance = null;
  const ORDNANCE_LIVE_MS = 100; // 10 Hz refresh while a flash or aimed grip is live; edges rebuild at once
  let lastOrdnanceWall = -Infinity;
  let lastClaimedDigits = null;
  // Refusals the matter tools publish reach the pilot as a toast and as the Pull tip's last line.
  const offOutcome = bus?.on?.('presentation:powerOutcome', p => {
    const slot = VERB_TO_SLOT[p?.power];
    if (!slot || p.ownerId !== state.playerId) return;
    ordnance = null; // publish the outcome on this frame, even if no input is held
    if (p.accepted) {
      refusedUntil.delete(slot);
      if (slot !== 5) firingUntil.set(slot, performance.now() + FLASH_DURATION_MS);
      triggerPowerCaption(state, slot);
    } else {
      firingUntil.delete(slot);
      if (p.result === 'immune' || p.result === 'miss' || p.result === 'busy' || p.result === 'full' || p.result === 'empty') {
        refusedUntil.set(slot, performance.now() + REFUSED_DURATION_MS);
      }
      const text = { miss: 'Miss', immune: 'Immune', cooldown: 'Recharging',
        empty: 'Out of ammo', full: 'Bay full', busy: 'Unavailable' }[p.result];
      if (text) showPowerCaption({ power: p.power, name: FLIGHT_POWER_COPY[slot].name, text });
    }
  });
  // Shield hits on the pilot: the envelope sheds from the side the shot landed on.
  const offStrike = bus?.on?.('combat:damage', (dp) => {
    if (!dp || dp.targetId !== state.playerId || !(dp.shieldHit || dp.shieldAbsorbed)) return;
    const pilot = state.entities?.get?.(state.playerId);
    const side = struckSide(pilot, dp.pos, helpers?.worldToScreen);
    if (!side) return;
    cluster.strike?.(side, { motionReduced: reducedMotion(),
      flashReduced: getFlashReduced() || state.settings?.video?.flashReduce === true });
  }, { presentation: true });
  let lastDenial = null;
  const offDenials = mountArsenalDenials(bus, { onDenial: (record) => { lastDenial = record; } });
  const syncLegend = (liveState = state, livePlayer = liveState?.entities?.get?.(liveState.playerId)) => {
    cluster.setRingLegend(readActiveHullLegend(liveState, livePlayer));
  };

  let offName = null;
  if (bus && typeof bus.on === 'function' && typeof cluster.setRingLegend === 'function') {
    offName = bus.on('ship:nameChanged', (payload = {}) => {
      const active = activeHullIndex(state);
      if (payload.shipIndex != null && Number(payload.shipIndex) !== active) return;
      syncLegend();
    });
  }
  let touch = null;
  return {
    host,
    update(liveState, p, slow, dt, motionReduced, flashReduced) {
      if (slow) syncLegend(liveState, p);

      if (!p) {
        cluster.update(null, null, dt, motionReduced, flashReduced);
        return;
      }

      const acts = liveState && liveState.input && liveState.input.actions;
      const held = heldPower(liveState);
      const nowWall = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();

      const firingEdge = !!(acts?.tetherFire || acts?.massline?.latch);
      if (firingEdge) {
        firingUntil.set(6, nowWall + FLASH_DURATION_MS);
        if (!linePressed) triggerPowerCaption(liveState, 6);
      }
      linePressed = firingEdge;

      if (activeCaption && nowWall >= captionUntilWall) {
        activeCaption = null;
        captionUntilWall = 0;
      }

      let firingExpired = false;
      for (const [idx, until] of firingUntil.entries()) {
        if (nowWall >= until) {
          firingUntil.delete(idx);
          firingExpired = true;
        }
      }
      for (const [idx, until] of refusedUntil.entries()) {
        if (nowWall >= until) {
          refusedUntil.delete(idx);
          firingExpired = true;
        }
      }
      // A cooling power is re-read on the very frame the sim makes it usable, not on the next tick.
      const readyDue = Number(liveState?.simTime) >= readyAtS;

      const lineHeld = acts?.massline?.held === true || acts?.massline?.source != null;
      const activeSig = `${liveState.player?.telekinesis?.phase || ''}|${liveState.input?.promptDevice || ''}|${held || ''}|${lineHeld}|${!!displayedPlayerLine(liveState)}`;
      const activeChanged = activeSig !== lastActiveSig;
      lastActiveSig = activeSig;
      const claimedDigits = getPromptDeck()?.claimedDigits ?? null;

      const liveDue = (firingUntil.size > 0 || held != null) && nowWall - lastOrdnanceWall >= ORDNANCE_LIVE_MS;
      if (slow || !ordnance || activeChanged || firingEdge || firingExpired || liveDue || readyDue
        || claimedDigits !== lastClaimedDigits) {
        ordnance = readOrdnanceModel(liveState, tracker, undefined, { denial: lastDenial, firingUntil, refusedUntil, held, nowWall, claimedDigits });
        readyAtS = ordnanceReadyAt(ordnance);
        lastOrdnanceWall = nowWall;
        lastClaimedDigits = claimedDigits;
      }
      const model = readClusterModel(liveState, p, { ordnance, weaponHeatScratch, weaponHeatSlotsScratch });
      if (model) {
        const device = liveState?.input?.promptDevice || getPromptDevice();
        model.moreKey = device === 'touch' ? 'TAP' : device === 'gamepad'
          ? gamepadGlyphForAction('contextWheel') || '—' : resolveActionLabel(liveState, 'contextWheel') || 'Q';
        model.powerCaption = liveState?._uiBenchPowerCaption || activeCaption;
        cluster.update(model, p, dt, motionReduced, flashReduced);
        if (document.documentElement?.dataset?.sfMobileFlight === '1') {
          if (!touch || touch.root.isConnected === false) {
            touch?.dispose();
            touch = bindTouchInstruments(document.getElementById('sf-touch-overlay'));
          }
          touch?.update(model);
        }
      }
    },
    // HUD-FRAME-BREADTH: the scheduler job calls exactly the reads the old `slow` flag armed —
    // ring legend, hull and the ordnance scan — so update(false) can run every frame without
    // doing them twice.
    updateSlow(liveState, p) {
      syncLegend(liveState, p);
      if (!p) return;
      const held = heldPower(liveState);
      const nowWall = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now() : Date.now();
      const claimedDigits = getPromptDeck()?.claimedDigits ?? null;
      ordnance = readOrdnanceModel(liveState, tracker, undefined,
        { denial: lastDenial, firingUntil, refusedUntil, held, nowWall, claimedDigits });
      readyAtS = ordnanceReadyAt(ordnance);
      lastOrdnanceWall = nowWall;
      lastClaimedDigits = claimedDigits;
    },
    dispose() {
      if (captionTimer) { clearTimeout(captionTimer); captionTimer = null; }
      if (typeof offName === 'function') { try { offName(); } catch (_) {} }
      offOutcome?.();
      offStrike?.();
      try { offDenials(); } catch (_) {}
      touch?.dispose();
      cluster.dispose();
      host.remove();
      removeSkin();
      if (root.dataset.hud === 'orrery') delete root.dataset.hud;
      delete root.dataset.hudCluster;
    },
  };
}

export function readActiveHullLegend(state, player = state?.entities?.get?.(state.playerId)) {
  const def = SHIP_BY_ID.get(player?.data?.defId || player?.data?.shipId);
  return { defName: def?.name || 'Hull',
    classLine: `${def?.role || 'hull'} · tier ${Number.isFinite(def?.tier) ? def.tier : 0}`,
    customName: customNameForActiveHull(state) };
}

function activeHullIndex(state) {
  const player = state && state.player;
  const index = Number(player && player.activeShipIndex);
  return Number.isFinite(index) ? index : 0;
}

function customNameForActiveHull(state) {
  const player = state && state.player;
  const owned = player && Array.isArray(player.ownedShips) ? player.ownedShips[activeHullIndex(state)] : null;
  return owned && typeof owned.name === 'string' ? owned.name.trim() : '';
}
