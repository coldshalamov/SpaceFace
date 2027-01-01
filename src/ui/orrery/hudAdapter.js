// ORRERY ↔ the live flight HUD (design/frontend/ORRERY.md §7 Phase 1).
//
// hud.js owns targeting, the roster scan and prompts. This adapter reads the authoritative
// instrument sources and hands the sole flight Cluster one plain model. Nothing here owns game state.
//
// Sources (each is the one the old HUD reads, so both always agree):
//   hull/shield/armour  p.hull/hullMax · p.shield/shieldMax · p.armorHp/armorMax
//   energy              p.cap/capMax                      (the live HUD reads cap, not energy)
//   line class          state.lineProgression (systems/lineProgression.js mirror) — the Line Ratchet's
//                       class and the teeth wound toward the next one
//   boost               p.boost.energy / p.boost.max, in kicks (hullFeel.js) · p.flags.boosting (the engine is boosting)
//   drift               atan2(vel) − p.rot                 (same frame as playerDefeat.impactDirection)
//   ordnance            readRailModel(state, simTime)     (slots 1..9, states ready/armed/cooling/…)
//   tether              masslineInstrumentLoad(tether) + the attached body's mass — for a
//                       declared manifest, only the measurement the loaded rope earned
import { clamp01, finite } from '../../core/math.js';
import { flightOptics } from '../../presentation/flightOptics.js';
import { ensureStyle } from '../kit/style.js';
import { pluralWord } from '../numberFormat.js';
import { telekinesisOwned } from '../../data/telekinesis.js';
import { emptyOrdnanceHint } from '../../data/impulseChargeReadModel.js';
import { ALL_SLOTS, BOMB_SLOT_INDEX, FLIGHT_POWER_COPY, TK_SLOT_INDEX, readRailModel, RAIL_SLOTS, railSlotTip, telekinesisFill, telekinesisOrbitPlates, resolveSlotKeys, resolveSlotLabels, slotDescription } from '../powerRail.js';
import { gamepadGlyphForAction, getPromptDevice } from '../bindings.js';
import { chaseIntro, controlPrompt, telekinesisPrompt } from '../controlPrompts.js';
import { arsenalUnboundHint, travelWords } from '../../data/arsenalWords.js';
import { masslineEnvelopeReading, masslineInstrumentVisible, masslineInstrumentLoad } from '../hudAttention.js';
import { LINE_ENVELOPE } from '../../core/constraints/masslineController.js';
import { isSwarmGlass } from '../swarmGlass.js';
import { fightGlassOn } from '../fightGlass.js';
import { getSwarmTeaching } from '../swarmTeaching.js';
import { SWARM_TEACH_MECHANIC } from '../../data/swarmTeaching.js';
import { bindToolDiscoveries, loadCrucibleMeta } from '../../systems/survivalRecords.js';
import { SWARM_TOOL_ROUNDS, swarmToolShown } from '../../data/pilotRecord.js';
import { massDeclarationForTarget, physicalMassT } from '../../systems/cargoCustody.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { hullIdFromEntity } from '../../data/flightFeelEnvelopes.js';
import { kicksInTank } from '../../data/hullFeel.js';
import { lineBodyFixed, lineBodyMassT, lineWeightWord } from '../../core/flight/lineRelation.js';
import { swarmRailSlotAllowed } from '../../data/swarmControls.js';
import { chaseBounds, isChaseFlight } from '../../core/flight/chaseFlight.js';
import { displayedPlayerLine } from '../../core/inputCapture.js';
import { formatBindingCode, MOUSE_ACTION_LABELS, resolveActionCodes, resolveActionLabel } from '../../data/inputBindingLabels.js';
import { clearAttr, setAttr, setClass } from '../kit/bind.js';
import { heldPower, powerUsesReleasePreview } from '../../systems/powerVerbs.js';
import { injectOrrery } from './tokens.js';
import { createFlightCluster, currentPowerSlot, paintToolArrival } from './flightCluster.js';
import { applyOrreryHudSkin } from './hudSkin.js';
import { currentDenial, mountArsenalDenials } from '../arsenalDenials.js';
import { digitIndex, getPromptDeck } from '../promptDeck.js';
// fh2-feel-swarm-curve-17: the champion nameplate data read. The reader lives in
// hudBrackets.js beside its ink (threatHalo's sim-side importers must not pull this
// adapter chain in); re-exported here so the read adapter supplies it, per the brief.
export { championNameplateFor, liveChampionNameplate } from '../hudBrackets.js';


// The six flight powers: one name per power everywhere on the flight HUD.
const GROUP_NAME = Object.freeze({ TELEKINESIS: 'Telekinesis', PULL: 'Pull', SHOVE: 'Shove', PIN: 'Pin', BAY: 'Bomb', RIG: 'Plow', ROPE: 'Rope' });
const GROUP_ICON = Object.freeze({ Telekinesis: 'target', Pull: 'well', Shove: 'repel', Pin: 'seed', Bomb: 'munitions', Plow: 'cone', Rope: 'line' });
// One tint per power: the Cluster colours each key's mark so a glance tells them apart.
const GROUP_POWER = Object.freeze({ TELEKINESIS: 'telekinesis', PULL: 'pull', SHOVE: 'shove', PIN: 'pin', BAY: 'bomb', RIG: 'plow', ROPE: 'line' });
// The rail's 24-px glyph names → the 48-px kit icon file names the Cluster masks.
const SLOT_ICON = Object.freeze({ munitions: 'munitions', blast: 'fire', tether: 'line', seed: 'seed', well: 'well', repel: 'repel', cone: 'cone', skim: 'skim', weapon: 'munitions' });
const SLOT_ARSENAL = Object.freeze({ 0: 'power_travel_burn', 1: 'field_well_standard', 2: 'field_repulsor_standard',
  3: 'field_seed_standard', 4: 'power_charge', 5: 'field_cone_standard', 6: 'power_massline' });
const travel = travelWords();
const TRAVEL_SUMMARY = travel.sentence.match(/^.*?[.!?](?=\s+[A-Z]|$)/)?.[0] || travel.sentence;
const TRAVEL_TITLE = `${travel.name} · ${travel.verb}`;
const VERB_TO_SLOT = Object.freeze({
  travel: 0, travelBurn: 0,
  pull: 1, deployWell: 1,
  shove: 2, deployRepulsor: 2,
  pin: 3, deployMassSeed: 3,
  bomb: 4, chargeThrow: 4, dropBomb: 4, chargeDetonate: 4,
  rig: 5, plow: 5, toggleClearingCone: 5, toggleSkimCollector: 5,
  line: 6, tether: 6,
});

const SWARM_TOOLS = Object.keys(SWARM_TOOL_ROUNDS);
function teachingWave(state) {
  const run = state.run;
  if (!isSwarmGlass(state) || run.practice || run.telemetry?.dailyDateKey
    || run.telemetry?.ghostHash != null || run.arenaMutators?.length) return null;
  return (run.wave || 0) - (run.phase === 'wave_intro' ? 1 : 0);
}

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
  const keys = resolveSlotKeys(bindings, labels);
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

// A partial binding override inherits the pilot's own table for missing actions.
function unboundHint(state, bindings, slot) {
  const codes = Object.hasOwn(bindings, slot.action) ? bindings[slot.action] : resolveActionCodes(state, slot.action);
  return (Array.isArray(codes) ? codes.some(Boolean) : codes) ? '' : arsenalUnboundHint(slot.action, slot.name);
}

function availableCodes(codes, claimedDigits) {
  const list = Array.isArray(codes) ? codes : (codes ? [codes] : []);
  return claimedDigits?.length ? list.filter(code => !claimedDigits.includes(digitIndex(code) + 1)) : list;
}

function activeLineControlHint(state, claimedDigits, device) {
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
  // The Rope key only latches and lets go (owner 2026-12-13). Reeling lives on its own keys.
  const first = action => {
    const code = availableCodes(resolveActionCodes(state, action), claimedDigits)[0];
    return code ? formatBindingCode(code) : '';
  };
  const parts = [`Press ${key} again to let go`, 'ROLL THE WHEEL TO REEL'];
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
    entry.readyAt = (Number(state.simTime) || 0) + remainingS;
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
  const keys = device === 'kbm' ? resolveSlotKeys(displayBindings, labels) : null;
  const held = options.held !== undefined ? options.held : heldPower(state);
  const firingUntil = options.firingUntil;
  const nowWall = options.nowWall || (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const acts = state && state.input && state.input.actions;
  // All live stock and readiness are already on the rail. Only the collector's
  // refusal reaches a flight socket. The Gyre belongs to the context wheel.
  const denial = currentDenial(options.denial, Number(state?.tick));
  const out = {};
  out[String(TK_SLOT_INDEX)] = readTelekinesisEntry(state, device);
  for (const slot of RAIL_SLOTS) {
    // S5: the Swarm bar is six icons — the five powers and the Line; travel stays off it.
    if (!swarmRailSlotAllowed(state, slot.index)) continue;
    const r = rail[slot.index] || {};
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
    if (r.live === true) entry.live = true;
    const progress = tracker?.(slot.index, r);
    if (st === 'cooldown') {
      entry.cooldown = progress ?? 0;
      const ms = Math.max(0, Number(r.cooldownMs) || 0);
      entry.cooldownSec = ms > 0 ? Math.max(1, Math.ceil(ms / 1000)) : 0;
      if (ms > 0) entry.readyAt = nowS + ms / 1000;
    }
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
    if (options.refusedUntil?.has(slot.index)) entry.refused = true;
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
    }

    if (Number.isFinite(r.stock)) entry.count = r.stock;
    else if (isBomb && Array.isArray(state?.bombs?.rack?.cells)) entry.count = 0;
    else {
      const count = /×(\d+)/.exec(String(r.name || ''));
      if (count) entry.count = Number(count[1]);
    }

    const cleanWhy = st !== 'ready' && st !== 'armed' ? (r.why || '')
      : slot.action === 'pull' && denial?.tool === 'collector' ? denial.text || '' : '';
    const tipKeyLine = slot.index === 6 ? entry.key : keys?.[slot.index] || entry.key;
    if (copy) {
      const bindHint = !tipKeyLine && !cleanWhy ? unboundHint(state, displayBindings, slot) : '';
      const caption = slot.action === 'tether' ? r.description : copy.caption;
      entry.tip = railSlotTip({
        name: entry.label,
        keys: tipKeyLine,
        description: caption,
        why: cleanWhy || bindHint,
      });
      if (slot.action === 'tether' && r.running) {
        const hint = activeLineControlHint(state, claimedDigits, device);
        if (hint) entry.tip += `\n${hint}`;
      }
      entry.briefTip = [entry.key ? `${entry.label} · ${entry.key}` : entry.label, caption].filter(Boolean).join('\n');
    } else {
      // Only the travel socket uses the longer arsenal sentence.
      entry.tip = railSlotTip({
        name: slot.name, keys: tipKeyLine, description: slot.description, why: r.why || '',
      });
      const summary = cleanWhy || TRAVEL_SUMMARY;
      entry.briefTip = [entry.key ? `${TRAVEL_TITLE} · ${entry.key}` : TRAVEL_TITLE, summary].filter(Boolean).join('\n');
    }
    if (claimedDigits?.length && !kbLabel && bindings[slot.action]?.length && slot.index !== 6) {
      const notice = 'Use this button while the number key answers the call.';
      entry.key = '—';
      entry.tip += `\n${notice}`;
      entry.briefTip = [entry.label || slot.name, notice].filter(Boolean).join('\n');
    }
    out[String(slot.index)] = entry;
  }
  if (options.unmet) {
    for (const index of options.unmet) {
      if (out[index]) out[index].hidden = true;
    }
  }
  return out;
}

/**
 * What the five power tiles are showing, for the swarm at the pointer (render/targetReticle.js): it has one arm
 * for each tile on the bar, and an arm that is out comes home as its tile fills. Index 0 is key 1.
 */
export function publishPowerTiles(state, ordnance) {
  const { render } = state;
  if (!render) return;
  const t = render.powerTiles ||= { shown: new Uint8Array(5), out: new Uint8Array(5), readyAt: new Float64Array(5) };
  for (let j = 0; j < 5; j++) {
    const entry = ordnance[String(j + 1)];
    t.shown[j] = entry && !entry.hidden && entry.state !== 'locked' && entry.state !== 'empty' ? 1 : 0;
    t.out[j] = entry && (entry.state === 'armed' || entry.running === true) ? 1 : 0;
    t.readyAt[j] = entry?.state === 'cooldown' ? entry.readyAt || 0 : 0;
  }
}

/** The travel drive as the sim publishes it, or null when the drive axis is off. */
function travelDriveOf(state) {
  const drive = state && state.input ? state.input.travelDrive : null;
  return drive && typeof drive === 'object' ? drive : null;
}

// A measured load is for the Adventure gauge and the public read model. Swarm
// paints only live strain, so it need not resolve a payload or a contract slip.
function readPayload(model, state, p, tether) {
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
    const mw = state.player?.masslineTelemetry?.massWeighing;
    const mwMass = mw && mw.slipId === slipId && mw.targetId === body.id
      ? Number(mw.measuredMassT) : NaN;
    if (Number.isFinite(slipMass) && slipMass > 0) mass = slipMass;
    else if (Number.isFinite(mwMass) && mwMass > 0) mass = mwMass;
  }
  const shownMass = mass != null && mass > 0 ? Math.round(mass) : null;
  model.mass = shownMass;
  model.weight = lineWeightWord(shownMass, lineBodyMassT(p), !decl && lineBodyFixed(body));
}

// The mounted cluster reuses its own record. Never retain sim-owned rows in a
// snapshot cache: the worker mirror can update any of these inputs in place.
function fillCluster(model, state, p, ordnance, tether, full) {
  model.altitude = null;
  if (p?.pos && isChaseFlight(state)) {
    const { floorY, ceilingY } = chaseBounds(state, p);
    const h = finite(p.pos.y);
    model.altitude = h / Math.max(1, h < 0 ? -floorY : ceilingY);
  }
  const drive = travelDriveOf(state);
  model.hull = finite(p.hull);
  model.hullMax = finite(p.hullMax, 1);
  model.shield = finite(p.shield);
  model.shieldMax = finite(p.shieldMax, 0);
  model.line = state?.lineProgression || null;
  model.boost = p.boost?.max > 0 ? clamp01(finite(p.boost.energy) / p.boost.max) : 0;
  // A fitted Veil Step takes Shift for itself, and that tank has no kicks in it.
  model.kicks = p.data?.derived?.phaseBlink ? 0 : kicksInTank(hullIdFromEntity(p));
  model.burner = burnerReady(p.boost);
  model.boosting = !!p.flags?.boosting;
  model.driveActive = drive?.state === 'spooling' || drive?.state === 'engaged';
  model.quietTelemetry = model.swarm = isSwarmGlass(state);
  model.ordnance = ordnance;
  if (!masslineInstrumentVisible(tether)) {
    model.tether = null;
    return;
  }
  const payload = model.tether ??= { state: 'Payload' };
  payload.strain = masslineInstrumentLoad(tether);
  payload.limit = masslineEnvelopeReading(tether);
  payload.nearLimit = payload.limit >= LINE_ENVELOPE.warnRatio;
  if (full || !model.swarm) readPayload(payload, state, p, tether);
  else payload.mass = payload.weight = null;
}

/** Full snapshot for settings and other readers. Live flight only needs the gauges above. */
export function readClusterModel(state, p, { tracker = null, ordnance = null, bindings = null } = {}) {
  if (!p) return null;
  const vx = finite(p.vel && p.vel.x);
  const vz = finite(p.vel && p.vel.z);
  const speed = Math.hypot(vx, vz, finite(p.vel?.y));
  let drift = 0;
  if (speed > 8 && Number.isFinite(p.rot)) {
    let rel = (Math.atan2(vz, vx) - p.rot) * 180 / Math.PI;
    while (rel > 180) rel -= 360;
    while (rel <= -180) rel += 360;
    drift = rel;
  }
  const model = {
    armor: finite(p.armorHp), armorMax: finite(p.armorMax, 0),
    energy: finite(p.cap), energyMax: finite(p.capMax, 0),
    speed, drift,
  };
  fillCluster(model, state, p, ordnance || readOrdnanceModel(state, tracker, bindings), displayedPlayerLine(state), true);
  return model;
}

/** A fitted burner, 0-1: it runs down while lit and winds back up after. Null with none fitted. */
function burnerReady(b) {
  if (!(b?.burnDurS > 0)) return null;
  if (b._burnT > 0) return clamp01(b._burnT / b.burnDurS);
  return b._burnCdT > 0 && b.burnCdS > 0 ? clamp01(1 - b._burnCdT / b.burnCdS) : 1;
}

// The measured cluster and radar wrap (including the two chart controls) end
// on the same baseline. The touch deck supplies its own corner anchors.
const HOST_CSS = `
#hud[data-hud-cluster="visor"] {
  --flight-gap:6px;
  --visor-chart-bottom:clamp(20px,3.6vh,44px);
}
#hud[data-hud-cluster="visor"] .orr-hud-cluster {
  position:absolute; left:calc(clamp(24px,2.6vw,60px) + var(--sf-safe-inset-x,0px));
  bottom:var(--visor-chart-bottom); z-index:14; pointer-events:none; transform:none;
}
#hud[data-hud="orrery"][data-hud-cluster="visor"] .sf-radar-wrap--chart .sf-flight-chart__plate { filter:none; }
#hud .sf-flight-chart__footer {
  gap:18px; margin-top:5px; justify-content:flex-end; align-items:stretch;
}
#hud .sf-flight-chart__footer::before { content:none; }
#hud .sf-flight-chart__footer :is(.sf-flight-chart__open,.sf-flight-chart__range) {
  box-sizing:border-box; justify-content:center; gap:var(--flight-gap);
  padding:2px 4px; min-height:30px; border-radius:0; background:none; box-shadow:none;
  border:0; font-size:var(--sf-hud-fs-label,14px);
}
#hud .sf-flight-chart__footer button:is(:hover,:focus-visible,[aria-pressed="true"]) {
  color:var(--visor-ice); box-shadow:inset 0 -1px currentColor;
}
@media (pointer:coarse) {
  #hud[data-hud-cluster="visor"] .sf-flight-chart__footer button { min-height:44px; }
}
`;

// The touch deck owns its buttons, bindings and gestures. Reuse those nodes and
// the same HUD snapshot. No second readiness scan or per-frame selector walk.
function bindTouchInstruments(root) {
  const status = root?.querySelector('.mf-status');
  if (!status) return null;
  const keys = [];
  for (const slot of ALL_SLOTS) {
    const button = root.querySelector(slot.action === 'tether' ? '.mf-tether' : `.mf-power[data-power="${slot.action}"]`);
    if (button) keys.push({ button, id: String(slot.index), label: button.getAttribute('aria-label') });
  }
  let last = null;
  return {
    root,
    update(model, motionReduced, flashReduced) {
      setClass(root, 'is-strained', model.tether?.nearLimit === true);
      if (model.ordnance !== last || model.arrivalLive) {
        for (const { button, id } of keys) {
          paintToolArrival(button, model.ordnance[id], model.simTime, motionReduced, flashReduced);
        }
      }
      if (model.ordnance === last) return;
      last = model.ordnance;
      const current = currentPowerSlot(last);
      for (const { button, id, label } of keys) {
        const slot = last[id];
        button.hidden = (model.swarm || id === String(TK_SLOT_INDEX)) && slot?.hidden === true;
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
      setClass(root, 'is-strained', false);
      for (const { button, label } of keys) {
        paintToolArrival(button, null);
        button.hidden = false;
        clearAttr(button, 'data-readiness');
        setClass(button, 'is-current', false);
        setClass(button, 'is-cooling', false);
        if (label) setAttr(button, 'aria-label', label);
      }
    },
  };
}

// Settings shares the instrument and its bindings without mounting a second
// flight host, owning the document skin or subscribing to game events.
export function createPilotCluster(state, { onActivateSocket, onOpenMore } = {}) {
  const player = state?.entities?.get?.(state.playerId);
  const shipId = player?.data?.defId || player?.data?.shipId || 'ship_kestrel';
  const def = SHIP_BY_ID.get(shipId);
  return createFlightCluster({
    shipId,
    name: customNameForActiveHull(state) || def?.name || 'Hull',
    classLine: `${def?.role || 'hull'} · tier ${Number.isFinite(def?.tier) ? def.tier : 0}`,
    groups: buildOrdnanceGroups(readClusterBindings(state)),
    restSlot: String(REST_SLOT_INDEX),
    onActivateSocket,
    onOpenMore,
  });
}

export function unseenToolSlots(wave, seen, met, unmet = new Set()) {
  if (wave === null) return null;
  const record = { seen, wave };
  unmet.clear();
  for (const tool of SWARM_TOOLS) {
    if (!met?.has(tool) && !swarmToolShown(record, tool)) {
      unmet.add(tool === 'tk' ? TK_SLOT_INDEX : VERB_TO_SLOT[tool]);
    }
  }
  return unmet;
}

function moreKey(state) {
  const device = state?.input?.promptDevice || getPromptDevice();
  return device === 'touch' ? 'TAP' : device === 'gamepad'
    ? gamepadGlyphForAction('contextWheel') || '—' : resolveActionLabel(state, 'contextWheel') || 'Q';
}

export function readFlightDisplay(state, player, ordnance, root) {
  const model = readClusterModel(state, player, { ordnance });
  if (!model) return null;
  model.moreKey = moreKey(state);
  if (fightGlassOn(state, root)) model.speed = null;
  return model;
}

/**
 * Mount the ORRERY Cluster into the live HUD root. Returns { update(state, p, slow), dispose }.
 * `slow` gates the ordnance read (it scans charges) to the HUD's slow clock; everything else is
 * guarded by the Cluster's own change detection, so a settled frame writes nothing.
 */
export function mountOrreryCluster(root, state, { bus = null } = {}) {
  if (!root || typeof document === 'undefined') return null;
  injectOrrery();
  ensureStyle(document, 'sf-orrery-hud-host', HOST_CSS);
  const host = document.createElement('div');
  host.className = 'orr-hud-cluster';

  const firingUntil = new Map();
  const FLASH_DURATION_MS = 400;
  // A refused press holds its socket's notch open for this much game time.
  const refusedUntil = new Map();
  const REFUSED_S = 0.8;
  // The meters' trails run on game time, so a pause or a time-stop holds them. A clock that runs
  // back or leaps (a restored save, a new run, a long stay in dock) is a new starting point: the
  // trails settle and a power found ready is simply ready.
  const CLOCK_LEAP_S = 0.25;
  let lastSimTime = null;
  // The side stands for one loss trail, so a later drain with no attacker never inherits it.
  const STRUCK_S = 0.8;
  let struck = 0;
  let struckAt = -Infinity;
  const gameStep = (liveState, dt) => {
    const now = liveState?.simTime;
    if (!Number.isFinite(now)) return dt;
    const step = lastSimTime === null ? 0 : now - lastSimTime;
    lastSimTime = now;
    if (step >= 0 && step <= CLOCK_LEAP_S) return step;
    refusedUntil.clear();
    if (step < 0) clearPowerCaption();
    struckAt = -Infinity;
    ordnance = null;
    cluster.rebase();
    return 1; // longer than any trail: hullIntegrity settles instead of replaying a stale hit
  };
  const model = {};
  let lastPhase, lastDevice, lastHeld, lastLineHeld, lastHooked;
  // First-use power caption strip: 2.5 s one-shot timer (no rAF loop).
  let activeCaption = null;
  let shownChase = false;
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

  const clearPowerCaption = () => {
    if (captionTimer) clearTimeout(captionTimer);
    captionTimer = activeCaption = null;
    captionUntilWall = 0;
    cluster.setPowerCaption?.(null);
  };

  const showPowerCaption = (shown, duration = POWER_CAPTION_DURATION_MS) => {
    const nowWall = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    activeCaption = shown;
    captionUntilWall = nowWall + duration;
    if (captionTimer) clearTimeout(captionTimer);
    captionTimer = setTimeout(clearPowerCaption, duration);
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

  const cluster = createPilotCluster(state, { onActivateSocket, onOpenMore });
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
  let ordnance = null;
  // Compare actual paints, not scheduler reads. updateSlow can rebuild the
  // model before the next frame, and multiple tools can land together.
  let painted = null;
  let arrivingUntil = -Infinity;
  const arrivalSlots = [1, 2, 3, 4, 5, TK_SLOT_INDEX];
  let lastWave = null;
  const met = new Set();
  const unmet = new Set();
  const offStarted = bus?.on?.('run:started', () => {
    clearPowerCaption();
    firingUntil.clear();
    refusedUntil.clear();
    painted = null;
    arrivingUntil = -Infinity;
    met.clear();
    cachedProfileRunId = null;
    ordnance = null;
  });
  const offDiscoveries = bus?.on && bindToolDiscoveries(bus, state, tool => {
    if (met.has(tool)) return;
    met.add(tool);
    ordnance = null;
  });
  const readUnmet = liveState => {
    lastWave = teachingWave(liveState);
    if (lastWave === null) return null;
    return unseenToolSlots(lastWave, readProfileForRun(liveState)?.toolsSeen, met, unmet);
  };
  const ORDNANCE_LIVE_MS = 100; // 10 Hz refresh while a flash or aimed grip is live; edges rebuild at once
  let lastOrdnanceWall = -Infinity;
  let lastClaimedDigits = null;
  // The game time the soonest cooldown on the glass ends: its socket reads ready on that frame
  // instead of waiting for the next slow pass.
  let nextReadyAt = Infinity;
  const refreshOrdnance = (liveState, held, nowWall, claimedDigits) => {
    ordnance = readOrdnanceModel(liveState, tracker, undefined,
      { unmet: readUnmet(liveState), denial: lastDenial, firingUntil, refusedUntil, held, nowWall, claimedDigits });
    lastOrdnanceWall = nowWall;
    lastClaimedDigits = claimedDigits;
    nextReadyAt = Infinity;
    for (const id in ordnance) {
      const at = ordnance[id].readyAt;
      if (at < nextReadyAt) nextReadyAt = at;
    }
    publishPowerTiles(liveState, ordnance);
  };
  // Each press gets one answer. The touch deck hides the desktop caption strip.
  const offOutcome = bus?.on?.('presentation:powerOutcome', p => {
    const slot = VERB_TO_SLOT[p?.power];
    if (!slot || p.ownerId !== state.playerId) return;
    ordnance = null; // publish the outcome on this frame, even if no input is held
    refusedUntil.delete(slot);
    if (p.accepted) {
      if (activeCaption?.result && activeCaption.power === p.power) clearPowerCaption();
      if (slot !== 5) firingUntil.set(slot, performance.now() + FLASH_DURATION_MS);
      triggerPowerCaption(state, slot);
    } else {
      firingUntil.delete(slot);
      const text = p.power === 'bomb' && p.result === 'empty' ? emptyOrdnanceHint(state)
        : { miss: 'Miss', immune: 'Immune', cooldown: 'Recharging', full: 'Too many active — wait a moment', busy: 'Unavailable' }[p.result];
      // A miss was a real attempt; everything else here is a power that could not answer.
      if (!text) return;
      const readyAt = p.result === 'cooldown' && Number.isFinite(p.readyAt) ? p.readyAt : Infinity;
      if (p.result !== 'miss' && Number.isFinite(state.simTime)) refusedUntil.set(slot, Math.min(readyAt, state.simTime + REFUSED_S));
      const name = FLIGHT_POWER_COPY[slot].name;
      if (document.documentElement?.dataset?.sfMobileFlight === '1') {
        const ttl = Math.min(1.6, Math.max(.4, readyAt - state.simTime));
        bus.emit('toast', { text: p.result === 'empty' ? text : `${name} · ${text}`, channel: 'combat', kind: 'warn', ttl, silent: true });
      } else showPowerCaption({ power: p.power, name, text, result: p.result, readyAt, tick: p.tick });
    }
  });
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
    /** The side the last shield hit landed on: -1 port, 1 starboard, 0 not known. */
    noteShieldHit(side) { struck = side; struckAt = state.simTime; },
    update(liveState, p, slow, dt, motionReduced, flashReduced) {
      if (slow) syncLegend(liveState, p);
      const step = gameStep(liveState, dt);

      if (!p) {
        cluster.update(null, null, step, motionReduced, flashReduced);
        return;
      }

      setAttr(host, 'data-optic', flightOptics(liveState));
      const acts = liveState && liveState.input && liveState.input.actions;
      const held = heldPower(liveState);
      const nowWall = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();

      const firingEdge = !!(acts?.tetherFire || acts?.massline?.latch);
      if (firingEdge) {
        firingUntil.set(6, nowWall + FLASH_DURATION_MS);
        if (!linePressed) triggerPowerCaption(liveState, 6);
      }
      linePressed = firingEdge;

      let firingExpired = false;
      if (firingUntil.size) for (const [idx, until] of firingUntil) {
        if (nowWall >= until) {
          firingUntil.delete(idx);
          firingExpired = true;
        }
      }
      if (refusedUntil.size) for (const [idx, until] of refusedUntil) {
        if (liveState.simTime >= until) {
          refusedUntil.delete(idx);
          firingExpired = true;
        }
      }

      const lineHeld = acts?.massline?.held === true || acts?.massline?.source != null;
      const tether = displayedPlayerLine(liveState);
      const phase = liveState.player?.telekinesis?.phase || '';
      const device = liveState.input?.promptDevice || '';
      const activeChanged = phase !== lastPhase || device !== lastDevice || held !== lastHeld
        || lineHeld !== lastLineHeld || !!tether !== lastHooked;
      lastPhase = phase;
      lastDevice = device;
      lastHeld = held;
      lastLineHeld = lineHeld;
      lastHooked = !!tether;
      const claimedDigits = getPromptDeck()?.claimedDigits ?? null;

      const liveDue = (firingUntil.size > 0 || held != null) && nowWall - lastOrdnanceWall >= ORDNANCE_LIVE_MS;
      if (slow || !ordnance || activeChanged || firingEdge || firingExpired || liveDue || lastWave !== teachingWave(liveState)
        || claimedDigits !== lastClaimedDigits || liveState.simTime >= nextReadyAt) {
        refreshOrdnance(liveState, held, nowWall, claimedDigits);
      }
      if (activeCaption && (nowWall >= captionUntilWall || liveState.simTime >= activeCaption.readyAt
        || ((activeCaption.result === 'empty' || activeCaption.result === 'cooldown') && liveState.tick > activeCaption.tick
          && ['ready', 'armed'].includes(ordnance[VERB_TO_SLOT[activeCaption.power]]?.state)))) clearPowerCaption();
      fillCluster(model, liveState, p, ordnance, tether, false);
      if (model.altitude == null && activeCaption?.chase) clearPowerCaption();
      if (model.altitude != null && !shownChase && !activeCaption && !liveState.input?.blocked
          && liveState.mode === 'flight' && !liveState.ui?.screenStack?.length && !liveState.ui?.docked) {
        shownChase = true;
        showPowerCaption({ chase: true, name: 'Chase', text: chaseIntro(liveState, liveState.input?.promptDevice) }, 5200);
      }
      model.speed = fightGlassOn(liveState, root) ? null : Math.hypot(finite(p.vel?.x), finite(p.vel?.z), finite(p.vel?.y));
      model.moreKey = moreKey(liveState);
      model.simTime = liveState.simTime;
      if (painted !== ordnance) {
        if (painted && lastWave !== null) {
          for (const id of arrivalSlots) {
            const entry = ordnance[id];
            if (!entry || entry.hidden) continue;
            const prior = painted[id];
            const at = prior?.hidden ? model.simTime : prior?.arrivedAt;
            if (at != null && model.simTime < at + .2) {
              entry.arrivedAt = at;
              arrivingUntil = Math.max(arrivingUntil, at + .2);
            }
          }
        }
        painted = ordnance;
      }
      model.arrivalLive = arrivingUntil !== -Infinity;
      if (model.simTime >= arrivingUntil) arrivingUntil = -Infinity;
      model.powerCaption = liveState?._uiBenchPowerCaption || activeCaption;
      model.struck = liveState.simTime - struckAt < STRUCK_S ? struck : 0;
      cluster.update(model, p, step, motionReduced, flashReduced);
      if (document.documentElement?.dataset?.sfMobileFlight === '1') {
        if (!touch || touch.root.isConnected === false) {
          touch?.dispose();
          touch = bindTouchInstruments(document.getElementById('sf-touch-overlay'));
        }
        touch?.update(model, motionReduced, flashReduced);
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
      refreshOrdnance(liveState, held, nowWall, claimedDigits);
    },
    dispose() {
      if (captionTimer) { clearTimeout(captionTimer); captionTimer = null; }
      if (typeof offName === 'function') { try { offName(); } catch (_) {} }
      offOutcome?.();
      offStarted?.();
      offDiscoveries?.();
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
