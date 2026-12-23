// Crucible draft surface (PQ-133 / CRU-016) and refit surface (CRU-017).
//
// Both are pure DOM over receipts. They read the open offers, the re-roll price and the fittable
// spares from the survivalDraft owner and emit intents back to it; neither writes state.run,
// fittings, or the phase. A pick the fitting authority refuses is reported by the owner, not
// papered over here.
//
// WHY refresh() AND NOT JUST mount(). screenManager mounts a screen ONCE and caches it, calling
// refresh() on every push. Building the cards in mount meant the second draft of a run re-showed
// the first draft's three cards. Everything that changes between drafts — and between paid
// re-rolls within one draft — is built in refresh; the shell, the footer and the keydown listener
// are built once in mount so a re-render cannot destroy them.
//
// WHY THE REFIT ASKS THE OWNER FOR SPARES. It used to offer spares[spares.length - 1] for every
// empty hardpoint, so a player who had drafted five weapons could only ever re-fit the newest.
// The owner now returns every spare that legally fits each hardpoint, decided with the same
// buildSlotList/fits the fitting authority uses. The screen still never calls ships: it emits
// run:refitFitRequested / run:refitStripRequested and reads back what happened.
//
// A REFUSAL IS ALWAYS SAID. Both surfaces carry one aria-live line that reports the owner's last
// refusal in plain words, and the re-roll control is drawn dead — with the price and the balance
// beside it — when it cannot be bought. No control here is allowed to look live and do nothing.
//
// Both ids are in PAUSING_SCREENS: §12.2 adopts a FULL pause during a draft.
//
// Both are built on the frontend kit (styles/kit.css, src/ui/kit/) — Frontend Task D §1.2. This
// file owns no CSS. The draft is three offers across on the sky, each a verb, a name and one line,
// with its key in fine print; the focused one bright. The refit is a column of hardpoint rows.

import { MODULES } from '../../data/modules.js';
import { SWARM_DRAFT_EVERY } from '../../data/swarmMode.js';
import { arsenalIdentity } from '../../data/arsenalIdentity.js';
import { ENEMY_NAME_BY_ID } from '../../data/enemies.js';
import { SURVIVAL_DRAFT_CHOICES, swarmSellPrice } from '../../data/survivalDraft.js';
import { SWARM_CATEGORIES, catalogBlurbFor } from '../../data/swarmCatalog.js';
import { swarmRoundPreview } from '../../data/swarmLadder.js';
import { WEAPONS } from '../../data/weapons.js';
import { formatWeaponShopFigures } from '../../data/gunFamilies.js';
import { hasTowRating, towClassMassFor } from '../../systems/shipCapabilities.js';
import { getDerivedStats } from '../../systems/ships.js';
import { handlingRawFor, shipStatDef, statScoreFor, statTenthsFor } from '../ship/shipStats.js';
import {
  bankableRunCredits,
  canExtract,
  partialBankOffer,
  requestSurvivalExtraction,
  securedBountyOf,
} from '../../systems/survivalExtraction.js';
import { planOrdinarySwarmRound } from '../../runtime/survivalRoundPlan.js';
import {
  circuitArenaLine,
  circuitBossFor,
  circuitChoicesFor,
  circuitFor,
  circuitRoundFor,
  circuitRouteView,
  circuitStateError,
  CIRCUIT_EVENT,
  CIRCUIT_SERVICES,
  CIRCUIT_STAGE_COUNT,
} from '../../systems/survivalCircuit.js';
import { isLastSurvivalWave } from '../../systems/survivalRun.js';
import { el, settle, cue, attachHoldVerb, bindHoldActivation, card as kitCard, pill as kitPill } from '../kit/index.js';
export { bindHoldActivation } from '../kit/holdVerb.js';
import { crucibleFittingDescription } from '../crucibleCombatReadout.js';
import { decorateEntityNode, entityLabel } from '../entityResolver.js';
import { createStationRow } from '../orrery/stopDial.js';
import { svg, lightPath } from '../orrery/svg.js';
import { hullPosterUrl } from '../hullPosters.js';
import { createSlotJig } from '../orrery/slotJig.js';
import { equipmentSvg } from '../orrery/equipmentGlyphs.js';
import { equipmentPlate } from '../orrery/armoryIllustrations.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { createVisualArmory } from '../orrery/crucibleArmory.js';
import { injectOrreryScreens } from '../orrery/screenLayouts.js';
import { injectCrucibleDoorLayouts } from '../orrery/crucible-doorLayouts.js';
import { injectCruciblePreparation } from '../orrery/cruciblePreparationLayouts.js';
import { injectCrucibleRefitLayouts } from '../orrery/crucible-refitLayouts.js';
import { getPromptDevice } from '../bindings.js';
import { pickWords } from '../controlPrompts.js';
import { counted } from '../numberFormat.js';
import { requestUiFrame } from '../uiFrameClock.js';
import { powerKeyLabel } from '../powerRail.js';
import { binding as bindingCodes, formatBindingCode } from '../../data/inputBindingLabels.js';
import { kilnBreathLine, kilnOfferOfRun, KILN_BET_INTENT } from '../pilotCards.js';


/**
 * Show or hide a footer word. `.k-word { display: inline-block }` beats the `hidden`
 * attribute, so a Swarm Continue that only set `hidden` still painted. The wrap `<li>`
 * has to go with it or the row keeps an empty gap.
 */
function setWordShown(button, show) {
  if (!button) return;
  button.hidden = !show;
  if (button.style && typeof button.style.setProperty === 'function') {
    if (show && typeof button.style.removeProperty === 'function') button.style.removeProperty('display');
    else if (!show) button.style.setProperty('display', 'none', 'important');
  }
  const li = button.parentElement;
  if (!li || String(li.tagName).toUpperCase() !== 'LI') return;
  li.hidden = !show;
  if (li.style && typeof li.style.setProperty === 'function') {
    if (show && typeof li.style.removeProperty === 'function') li.style.removeProperty('display');
    else if (!show) li.style.setProperty('display', 'none', 'important');
  }
}

/** TRAITS-UI-1: one row's trait words as coloured spans (`+Firepower · −Endurance`). */
function appendTraitTagWords(host, tags) {
  if (!host) return 0;
  host.textContent = '';
  const list = Array.isArray(tags) ? tags : [];
  list.forEach((tag, index) => {
    if (index) host.appendChild(el('span', 'sf-bench__tag-sep', ' \u00b7 '));
    host.appendChild(el('span', `sf-bench__tag-text is-${tag.tone}`, tag.text));
  });
  return list.length;
}

// The armory's shelf row: 'All', the six fitting shelves, then the two non-fitting counters
// the swarm owner stocks (hull offers file under 'Hulls', service work under 'Service').
const ARMORY_CATEGORIES = Object.freeze(['All', ...SWARM_CATEGORIES, 'Ships', 'Service']);
const ARMORY_CATEGORY_SET = new Set(ARMORY_CATEGORIES);
const ARMORY_CATEGORY_LABELS = Object.freeze({
  Weapons: 'Guns & launchers', Motion: 'Engines & steering', Rigs: 'Utility parts',
  Bay: 'Cargo', Prospecting: 'Mining', Service: 'Services',
});

/** A kit word (`button.k-word`). The caller appends it. */
function word(label, className) {
  const button = el('button', 'k-word' + (className ? ' ' + className : ''), label);
  button.type = 'button';
  return button;
}

/** Append a word to a `.k-words` list, in its `li`. */
function addWord(list, button) {
  const li = el('li');
  li.appendChild(button);
  list.appendChild(li);
  return button;
}

/**
 * A key's words with its keyboard hint printed inside it, so the hint is read with the verb it
 * fires instead of floating at the far edge of the foot. The hint is decoration for sighted
 * players; the key itself is announced through aria-keyshortcuts.
 */
function setKeyLabel(button, label, key, shortcut) {
  if (!button) return;
  const current = button.dataset ? `${button.dataset.label || ''}|${button.dataset.key || ''}` : '';
  if (current === `${label}|${key || ''}` && button.childNodes && button.childNodes.length) return;
  // The hold-to-fire ring (attachHoldVerb) is a child of the word — clearing textContent would
  // strip it, so it is lifted out and put back after the label and key cap.
  const hold = button.querySelector && button.querySelector('.dp-holdring');
  button.textContent = '';
  button.appendChild(el('span', 'sf-cru-label', label));
  if (key) {
    const hint = el('span', 'sf-cru-kbd', key);
    hint.setAttribute('aria-hidden', 'true');
    button.appendChild(hint);
  }
  if (hold) button.appendChild(hold);
  if (typeof button.setAttribute === 'function') {
    if (shortcut) button.setAttribute('aria-keyshortcuts', shortcut);
    else if (typeof button.removeAttribute === 'function') button.removeAttribute('aria-keyshortcuts');
  }
  if (button.dataset) {
    button.dataset.label = label;
    button.dataset.key = key || '';
  }
}

/**
 * The refit's hold-to-end key is the Line key the player has bound (F out of the box). The words,
 * the cap and the keydown all read this one live binding, so a rebind can never leave the prompt
 * naming a key that does nothing. Space stays Keep Going's, and mouse buttons are not holds here.
 */
export function refitEndHoldCodes(state) {
  let codes = [];
  try { codes = state ? bindingCodes(state, 'tether') : []; } catch { codes = []; }
  return (Array.isArray(codes) ? codes : [])
    .filter((code) => typeof code === 'string' && code && code !== 'Space' && !/^mouse/i.test(code));
}

/** The printed name of that key ('F'), or '' when the Line has no keyboard key. */
export function refitEndHoldKey(state) {
  const codes = refitEndHoldCodes(state);
  return codes.length ? formatBindingCode(codes[0]) : '';
}

/** Guarded kit motion: the unit tests import this module under node with no frame clock. */
function canAnimate() {
  return typeof requestAnimationFrame === 'function' && typeof document !== 'undefined'
    && typeof document.createElement === 'function' && typeof HTMLElement === 'function';
}

/**
 * INF-060 focus discipline for rebuilds. Both surfaces rebuild their cards/rows on every refresh,
 * which used to destroy the focused element: a pad player moving through offers lost their place
 * on every purchase, and the refit dropped focus entirely (the fresh rows contain nothing
 * focused). The rebuild helpers capture where focus was, and restore it afterwards — the same
 * card (by offer id) on the draft, the same control (by row and kind) on the refit — falling back
 * to the surface's own re-claim. Also scrolls the focused control into view: the refit stage is a
 * scroll column and a pad move to a hardpoint below the fold must bring the row with it.
 */
function focusedControlId(rootEl) {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (!active || !rootEl || typeof rootEl.contains !== 'function' || !rootEl.contains(active)) return null;
  if (active.dataset && active.dataset.offerId) return { card: active.dataset.offerId };
  const insp = active.closest ? active.closest('.sf-bench__inspector') : null;
  if (insp) {
    if (active.dataset && active.dataset.spare != null) return { inspector: true, kind: 'spare', spare: active.dataset.spare };
    if (active.classList && active.classList.contains('sf-bench__sell')) return { inspector: true, kind: 'sell' };
  }
  const rowEl = active.closest ? active.closest('.sf-cru-row') : null;
  if (!rowEl) return null;
  const rows = rowEl.parentNode ? [...rowEl.parentNode.children] : [];
  const rowIndex = rows.indexOf(rowEl);
  if (active.dataset && active.dataset.spare != null) return { rowIndex, kind: 'spare', spare: active.dataset.spare };
  return { rowIndex, kind: active.tagName === 'SELECT' ? 'pick' : 'action' };
}

function restoreFocusedControl(rootEl, saved) {
  if (!saved) return null;
  if (typeof document === 'undefined') return null;
  let target = null;
  if (saved.card) target = rootEl.querySelector(`[data-offer-id="${saved.card}"]`);
  if (saved.inspector) {
    const insp = rootEl.querySelector('.sf-bench__inspector');
    if (insp && saved.kind === 'spare') {
      target = insp.querySelector(`[data-spare="${saved.spare}"]`) || insp.querySelector('[data-spare]');
    } else if (insp && saved.kind === 'sell') {
      target = insp.querySelector('.sf-bench__sell');
    }
  }
  if (saved.rowIndex != null) {
    const row = rootEl.querySelectorAll('.sf-cru-row')[saved.rowIndex];
    if (row && saved.kind === 'spare') {
      target = row.querySelector(`[data-spare="${saved.spare}"]`) || row.querySelector('[data-spare]')
        || row.querySelector('.sf-cru-act');
    } else if (row) {
      target = saved.kind === 'pick' ? row.querySelector('select') : (row.querySelector('.sf-cru-act') || row.querySelector('button'));
    }
  }
  if (target && typeof target.focus === 'function') {
    try {
      target.focus();
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' });
      return target;
    } catch { /* focus is best-effort */ }
  }
  return null;
}

function draftOwner(ctx) {
  const registry = ctx && ctx.registry;
  if (!registry || typeof registry.get !== 'function') return null;
  return registry.get('survivalDraft') || null;
}

function activeLoadout(ctx) {
  const player = ctx && ctx.state && ctx.state.player;
  const ships = Array.isArray(player && player.ownedShips) ? player.ownedShips : [];
  const index = Number.isInteger(player && player.activeShipIndex) ? player.activeShipIndex : 0;
  const owned = ships[index] || null;
  return {
    hullId: owned && owned.defId ? owned.defId : null,
    fittings: Array.isArray(owned && owned.fittings) ? owned.fittings : [],
  };
}

function prettyDefId(defId) {
  if (!defId) return 'empty';
  return String(defId).replace(/^(wpn|mod)_/, '').replace(/_/g, ' ');
}

const DEF_NAME_BY_ID = new Map([...MODULES, ...WEAPONS].map((def) => [def && def.id, def && def.name]));

/** A fitting as the player reads it: its authored name, never its id. */
function fittingName(defId) {
  if (!defId) return 'empty';
  return DEF_NAME_BY_ID.get(defId) || prettyDefId(defId);
}

function launchEquipmentSummary(ctx, rows, offers, starterOnly = false) {
  const { hullId, fittings } = activeLoadout(ctx);
  if (!hullId) return '';
  const hull = entityLabel(`hull:${hullId}`);
  const player = ctx.state.player;
  const derived = getDerivedStats(hullId, fittings, player);
  const handling = derived
    ? Math.round(statTenthsFor(statScoreFor(shipStatDef('handling'), handlingRawFor(derived))) / 10)
    : null;
  const mounts = rows.filter(row => row.slotType === 'weapon');
  const weapons = mounts.filter(row => row.defId || row.intrinsicDefId);
  const open = mounts.length - weapons.length;
  const fitted = weapons.slice(0, 3).map(row => row.name || row.intrinsicName || fittingName(row.defId || row.intrinsicDefId));
  if (weapons.length > fitted.length) fitted.push(`+${weapons.length - fitted.length} more`);
  const price = offers.reduce((min, offer) => (
    offer.available && !offer.purchased && WEAPON_DEF_BY_ID.has(offer.defId)
      && Number.isFinite(offer.price) ? Math.min(min, offer.price) : min
  ), Infinity);
  const credits = ctx.state.run.credits;
  // Swarm has one money word (04_SWARM.md §5): Scrap — on every Bench visit, not only the
  // zero-Scrap opening. Non-swarm Rearm keeps credits.
  const currency = ctx.state.run.ruleset === 'swarm' ? 'Scrap' : 'cr';
  const available = starterOnly ? '' : Number.isFinite(price) ? `Guns from ${price} Scrap` : 'No gun within budget';
  const armed = fitted.length ? fitted.join(', ') : mounts.length ? 'No guns fitted' : '';
  const tether = !weapons.length && derived && hasTowRating(derived) && towClassMassFor(derived) > 0
    ? 'Tether and throw debris to fight' : '';
  return [hull, armed, open ? counted(open, 'empty weapon slot', 'empty weapon slots') : '',
    handling == null ? '' : `Turning & braking ${handling}/10`,
    Number.isFinite(credits) ? `${credits.toLocaleString()} ${currency} left` : '', available, tether].filter(Boolean).join(' · ');
}

/**
 * The launch summary is a row of facts joined by a middle dot. On a real DOM each fact is a plain
 * chip and the dots stay as text between them, so the element's own text, and what a reader hears,
 * is the same string. Where there is no DOM (a test's stand-in) the string itself is the content.
 */
function paintLaunchSummary(host, summary) {
  const doc = host && host.ownerDocument;
  if (!summary || typeof host.replaceChildren !== 'function' || !doc || typeof doc.createTextNode !== 'function') {
    host.textContent = summary;
    return;
  }
  const frag = doc.createDocumentFragment();
  summary.split(' · ').forEach((part, i) => {
    if (i) frag.appendChild(doc.createTextNode(' · '));
    const chip = doc.createElement('span');
    chip.className = 'orr-armory-launch-chip';
    chip.textContent = part;
    frag.appendChild(chip);
  });
  host.replaceChildren(frag);
}

const SLOT_WORD = Object.freeze({
  weapon: 'Weapon', shield: 'Shield', engine: 'Engine', utility: 'Utility', thruster: 'Thruster',
});

/** Card text for one offer. Exported so a check can assert the wording without a DOM. */
export function offerCardLines(offer, state) {
  if (!offer) return null;
  let slot = typeof offer.slotLabel === 'string' && offer.slotLabel
    // Non-fitting offers (a hull, a weld) carry their own "where it lands" line; fittings
    // derive theirs from the hardpoint the legality pass picked. The line always answers the
    // buyer's two questions — WHICH hardpoint, and what happens to what's there (a swap keeps
    // the old part as a spare; ships.fitModule is the authority).
    ? offer.slotLabel
    : offer.replaces
      ? offer.replacesTrial
        ? `Replaces borrowed ${offer.replacesName || fittingName(offer.replaces)} in slot ${offer.slotIndex + 1}. The loan ends.`
        : `Replaces ${offer.replacesName || fittingName(offer.replaces)} in slot ${offer.slotIndex + 1}. The old part goes to your spares.`
      : Number.isInteger(offer.slotIndex) ? `Installs in empty slot ${offer.slotIndex + 1}.` : '';
  const innate = state?.entities?.get?.(state.playerId)?.data?.weapons
    ?.find(w => w.intrinsic && w.slotIndex === offer.slotIndex);
  if (innate && !offer.replaces && offer.kind !== 'hull' && offer.kind !== 'service') {
    slot = `Overrides built-in ${innate.name} in slot ${offer.slotIndex + 1}. Remove this part to restore it.`;
  }
  if (offer.purchaseStatus) {
    slot = offer.purchaseStatus === 'In spares' ? 'Open Rearrange loadout to fit it again.' : '';
  }
  const figures = formatWeaponShopFigures(WEAPON_DEF_BY_ID.get(offer.defId));
  return {
    verb: offer.verb || offer.id || '',
    name: offer.name || offer.defId || '',
    blurb: arsenalIdentity(offer.defId)?.sentence || offer.blurb || '',
    activation: crucibleFittingDescription(offer.defId, state),
    slot,
    figures: figures ? figures.summary : null,
  };
}

function fittingQuote(offer) {
  if (!Number.isInteger(offer.slotIndex) || offer.kind === 'hull' || offer.kind === 'service') return null;
  return {
    price: offer.price,
    slotIndex: offer.slotIndex,
    replaces: offer.replaces ?? null,
    replacesTrial: !!offer.replacesTrial,
  };
}

/**
 * The re-roll control, in words. Exported for the same reason offerCardLines is: a check can
 * assert that an unaffordable re-roll reads as unavailable, with the price and the balance on
 * screen, without standing up a DOM.
 *
 * The refusal sentence comes from the owner (`state.note`) rather than being written again here,
 * so the line a player reads before pressing is the line they read after pressing.
 */
export function rerollControlLines(state, notice = null) {
  const s = state && typeof state === 'object' ? state : {};
  const price = Number.isFinite(s.price) ? s.price : 0;
  const credits = Number.isFinite(s.credits) ? s.credits : 0;
  if (!s.open) {
    return { visible: false, label: '', wallet: '', draw: '', disabled: true, notice: notice || '' };
  }
  const exhausted = s.reason === 'pool_exhausted';
  return {
    visible: true,
    label: exhausted ? 'Re-roll' : `Re-roll · ${Number(price).toLocaleString('en-US')} Scrap`,
    wallet: `${credits} Scrap`,
    draw: s.rerolls > 0 ? `Draw ${s.rerolls + 1}` : '',
    disabled: !s.available,
    notice: notice || s.note || '',
  };
}

/**
 * INF-060: the remembered spare choice for a hardpoint, honored only while it still fits. The
 * refit keeps the player's per-hardpoint pick across refreshes; a choice whose instance was
 * consumed (fitted elsewhere) or that no longer fits is pruned rather than silently re-applied.
 * Pure so a check can pin the guard without a DOM.
 */
export function rememberedSpareChoice(options, remembered) {
  if (remembered == null) return null;
  const match = (Array.isArray(options) ? options : [])
    .find((o) => String(o.instanceId) === String(remembered));
  return match ? String(match.instanceId) : null;
}

/**
 * How many of the current shop offers the wallet can still buy: available (the owner already folds
 * affordability and slot legality into it), not yet fitted, not the hull being flown, and not a
 * hull already on the manifest (a free switch, not a sale). Pure so a check can pin the count
 * the Escape guard reads without a DOM.
 */
export function affordableOfferCount(offers) {
  let count = 0;
  for (const offer of Array.isArray(offers) ? offers : []) {
    if (!offer || offer._flying || offer.purchased || offer.available !== true) continue;
    if (offer.kind === 'hull' && Number.isInteger(offer._ownedIndex)) continue;
    count += 1;
  }
  return count;
}

/** The one line the first Escape leaves behind when it spared the player's unspent credits. */
export function launchGuardLine(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return `You can still afford ${counted(n, 'card', 'cards')} — Esc again or Launch to go`;
}

const WEAPON_DEF_BY_ID = new Map(WEAPONS.map((def) => [def && def.id, def]));

function finiteNum(value) {
  return Number.isFinite(value) ? value : null;
}

function shortNum(value) {
  return String(Math.round(value * 10) / 10);
}

/** A spare's option label. Weapon spares carry their authored figures in the scales' own plain
 * words — fire and impact — never dps/impulse jargon; anything else stays bare. */
function spareOptionLabel(spare) {
  const base = spare.name || prettyDefId(spare.defId);
  const def = spare && WEAPON_DEF_BY_ID.get(spare.defId);
  const dps = finiteNum(def && def.dps);
  const impulse = finiteNum(def && def.impulsePerHit);
  if (dps == null && impulse == null) return base;
  const parts = [];
  if (dps != null) parts.push(`fire ${shortNum(dps)}`);
  if (impulse != null) parts.push(`impact ${shortNum(impulse)}`);
  return `${base} — ${parts.join(' · ')}`;
}

/**
 * One honest fitting comparison (INF-036): weapon spares for the same empty hardpoint,
 * contrasted on the two authored axes combat actually pays — sustained fire (dps) and
 * shove (impulsePerHit, the physics-kill currency). Both spares take the SAME slot, so
 * mount scaling applies equally and the leaders hold in the next encounter. The numbers
 * are the defs' own; no range, homing, heat, or other capability is ever claimed, so the
 * screen cannot imply a fitting can do what it cannot. Null unless two or more spares
 * resolve to weapon defs carrying both figures — one comparison, everywhere else untouched.
 */
export function weaponSpareContrast(spares) {
  const entries = [];
  for (const spare of Array.isArray(spares) ? spares : []) {
    const def = spare && WEAPON_DEF_BY_ID.get(spare.defId);
    const dps = finiteNum(def && def.dps);
    const impulse = finiteNum(def && def.impulsePerHit);
    if (dps == null || impulse == null) continue;
    entries.push({ name: spare.name || prettyDefId(spare.defId), dps, impulse });
  }
  if (entries.length < 2) return null;
  if (entries.every((e) => e.dps === entries[0].dps && e.impulse === entries[0].impulse)) return null;
  let fire = entries[0];
  let shove = entries[0];
  for (const entry of entries) {
    if (entry.dps > fire.dps) fire = entry;
    if (entry.impulse > shove.impulse) shove = entry;
  }
  if (fire === shove) {
    return `${fire.name} hits hardest (fire ${shortNum(fire.dps)}) and pushes hardest (impact ${shortNum(fire.impulse)}).`;
  }
  return `${fire.name} hits hardest (fire ${shortNum(fire.dps)}). `
    + `${shove.name} pushes hardest (impact ${shortNum(shove.impulse)}).`;
}

/**
 * Plain-English weapon comparison for the Swarm Bench inspector: compares a chosen weapon spare
 * against either its strongest sibling spare for the same slot or a currently fitted gun on the
 * ship, using only the defs' real fire (dps) and impact (impulsePerHit) values.
 */
export function plainWeaponComparison(spareDefId, siblingSpares = [], fittedRows = []) {
  const mineDef = spareDefId ? WEAPON_DEF_BY_ID.get(spareDefId) : null;
  const myDps = finiteNum(mineDef && mineDef.dps);
  const myImp = finiteNum(mineDef && mineDef.impulsePerHit);
  if (myDps == null || myImp == null) return null;
  const toEntry = (defId, fallbackName) => {
    const def = defId ? WEAPON_DEF_BY_ID.get(defId) : null;
    const dps = finiteNum(def && def.dps);
    const impulse = finiteNum(def && def.impulsePerHit);
    if (dps == null || impulse == null) return null;
    return { defId, name: fallbackName || def.name || fittingName(defId), dps, impulse };
  };
  const mine = { defId: spareDefId, name: mineDef.name || fittingName(spareDefId), dps: myDps, impulse: myImp };
  const siblings = (Array.isArray(siblingSpares) ? siblingSpares : [])
    .filter((s) => s && s.defId && s.defId !== spareDefId)
    .map((s) => toEntry(s.defId, s.name))
    .filter(Boolean);
  let ref = null;
  if (siblings.length) {
    siblings.sort((a, b) => (b.dps - a.dps) || (b.impulse - a.impulse));
    ref = siblings[0];
  } else {
    const fitted = (Array.isArray(fittedRows) ? fittedRows : [])
      .filter((r) => r && r.defId && r.defId !== spareDefId)
      .map((r) => toEntry(r.defId, r.name))
      .filter(Boolean);
    // Prefer a fitted gun that shows a real trade-off (one axis higher, the other lower).
    ref = fitted.find((f) => (mine.dps > f.dps && mine.impulse < f.impulse) || (mine.dps < f.dps && mine.impulse > f.impulse))
      || fitted.find((f) => mine.dps !== f.dps || mine.impulse !== f.impulse)
      || null;
  }
  if (!ref) return null;
  const dFire = mine.dps - ref.dps;
  const dPush = mine.impulse - ref.impulse;
  let phrase;
  if (dFire > 0 && dPush < 0) phrase = `Hits harder, pushes less than ${ref.name}.`;
  else if (dFire < 0 && dPush > 0) phrase = `Hits softer, pushes harder than ${ref.name}.`;
  else if (dFire > 0 && dPush > 0) phrase = `Hits harder and pushes harder than ${ref.name}.`;
  else if (dFire < 0 && dPush < 0) phrase = `Lighter fire, pushes less than ${ref.name}.`;
  else if (dFire > 0) phrase = `Hits harder, same push as ${ref.name}.`;
  else if (dFire < 0) phrase = `Lighter fire, same push as ${ref.name}.`;
  else if (dPush > 0) phrase = `Same fire, pushes harder than ${ref.name}.`;
  else if (dPush < 0) phrase = `Same fire, pushes less than ${ref.name}.`;
  else return null;
  return { sentence: phrase, spare: mine, ref };
}

/** An SVG node, or null where there is no SVG (node tests). */
function svgNode(tag, attrs = {}) {
  if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') return null;
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

function weaponComparisonBounds(offers) {
  const best = { dps: 0, impulsePerHit: 0 };
  for (const offer of offers) {
    const def = WEAPON_DEF_BY_ID.get(offer.defId);
    if (!def) continue;
    best.dps = Math.max(best.dps, finiteNum(def.dps) || 0);
    best.impulsePerHit = Math.max(best.impulsePerHit, finiteNum(def.impulsePerHit) || 0);
  }
  return best;
}

/** Plot sustained damage and impact, with a second marker for any gun this would replace. */
function offerCompare(offer, best = {}) {
  const def = offer && WEAPON_DEF_BY_ID.get(offer.defId);
  if (!def) return null;
  const fitted = offer.replaces ? WEAPON_DEF_BY_ID.get(offer.replaces) : null;
  // Only the axes this gun has are drawn, packed from the top: a zero axis (the detonator's direct
  // fire) is neither an empty bar reading 0 nor a blank row left where that bar would have been.
  const axes = [['dps', 'Fire'], ['impulsePerHit', 'Impact']].filter(([key]) => finiteNum(def[key]) > 0);
  if (!axes.length) return null;
  const tall = axes.length * 30 + 4;
  const root = svgNode('svg', { viewBox: `0 0 360 ${tall}`, width: 360, height: tall, class: 'orr-svg orr-armory-compare', 'aria-hidden': 'true' });
  if (!root) return null;
  const x0 = 70; const x1 = 290;
  axes.forEach(([key, word], i) => {
    const y = 20 + i * 30;
    const mine = finiteNum(def[key]);
    const theirs = fitted ? finiteNum(fitted[key]) : null;
    const max = Math.max(mine, theirs || 0, Number(best[key]) || 0) || 1;
    const label = svgNode('text', { x: 0, y: y + 4, class: 'orr-armory-compare__word' });
    label.textContent = word.toUpperCase();
    root.appendChild(label);
    root.appendChild(svgNode('path', { d: `M ${x0} ${y} L ${x1} ${y}`, class: 'orr-armory-compare__track' }));
    root.appendChild(svgNode('path', { d: `M ${x0} ${y - 4} L ${x0} ${y + 4}`, class: 'orr-armory-compare__track' }));
    if (theirs != null) {
      const tx = x0 + ((x1 - x0) * theirs) / max;
      root.appendChild(svgNode('path', { d: `M ${tx.toFixed(1)} ${y - 5} L ${tx.toFixed(1)} ${y + 5}`, class: 'orr-armory-compare__fitted' }));
    }
    const mx = x0 + ((x1 - x0) * mine) / max;
    root.appendChild(svgNode('path', { d: `M ${x0} ${y} L ${mx.toFixed(1)} ${y}`, class: 'orr-armory-compare__fill' }));
    root.appendChild(svgNode('path', { d: `M ${mx.toFixed(1)} ${y - 7} L ${mx.toFixed(1)} ${y + 7}`, class: 'orr-armory-compare__mark' }));
    const val = svgNode('text', { x: x1 + 12, y: y + 5, class: 'orr-armory-compare__val' });
    val.textContent = shortNum(mine);
    if (theirs != null && theirs !== mine) {
      const d = svgNode('tspan', { dx: 6, class: 'orr-armory-compare__delta' });
      d.textContent = `${mine > theirs ? '+' : '\u2212'}${shortNum(Math.abs(mine - theirs))}`;
      val.appendChild(d);
    }
    root.appendChild(val);
  });
  return root;
}

/** The plain slot word the row is headed with — 'Gun 2', 'Shield 3' — never 'Hardpoint N'. */
const SLOT_LABEL_WORD = Object.freeze({
  weapon: 'Gun', shield: 'Shield', engine: 'Engine', utility: 'Utility', thruster: 'Thruster',
});
function slotLabel(row, slotIndex) {
  return `${SLOT_LABEL_WORD[row && row.slotType] || 'Slot'} ${slotIndex + 1}`;
}

/** One refit row, in words. `options` is every spare that legally fits this slot. */
export function refitRowLines(row) {
  if (!row) return null;
  const slotIndex = Number.isInteger(row.slotIndex) ? row.slotIndex : 0;
  const label = slotLabel(row, slotIndex);
  // What kind of hardpoint it is: the reason a spare does or does not go in it.
  const slotWord = SLOT_WORD[row.slotType] || null;
  const slotTag = slotWord ? `${slotWord}${row.slotSize ? ' ' + row.slotSize : ''}` : '';
  if (row.defId) {
    return {
      label,
      slotTag,
      defId: row.defId,
      slotSize: row.slotSize,
      value: row.name || fittingName(row.defId),
      valueRef: String(row.defId).startsWith('mod_') ? 'module:' + row.defId : null,
      action: 'Strip',
      disabled: false,
      options: [],
      contrast: null,
      description: arsenalIdentity(row.defId)?.sentence
        || catalogBlurbFor(WEAPON_DEF_BY_ID.get(row.defId) || MODULES.find(def => def.id === row.defId)),
      figures: (() => {
        const fig = formatWeaponShopFigures(WEAPON_DEF_BY_ID.get(row.defId));
        return fig ? fig.summary : null;
      })(),
    };
  }
  const spares = Array.isArray(row.spares) ? row.spares : [];
  const options = spares.map((spare) => ({
    instanceId: spare.instanceId,
    defId: spare.defId,
    label: spareOptionLabel(spare),
  }));
  return {
    label,
    slotTag,
    intrinsicDefId: row.intrinsicDefId,
    slotSize: row.slotSize,
    value: row.intrinsicDefId ? `${row.intrinsicName || fittingName(row.intrinsicDefId)} — built in; fitting a spare replaces it`
      : options.length ? '' : 'Empty — no spare in the run inventory fits it',
    action: 'Fit',
    disabled: options.length === 0,
    options,
    contrast: weaponSpareContrast(spares),
  };
}

/**
 * The extraction settlement preview (INF-033). DOM-free so a check can assert the wording
 * without a screen: what leaving secures, what flying on risks, and which amounts are
 * run-only. The hangar and the shop read their respective amounts from the same run wallet.
 * Null when there is no survival run to settle.
 */
export function extractionPreviewLines(run) {
  if (!run || typeof run !== 'object' || run.kind !== 'survival') return null;
  const score = Number.isInteger(run.score) && run.score > 0 ? run.score : 0;
  const salvage = bankableRunCredits(run);
  const wave = Number.isInteger(run.wave) && run.wave > 0 ? run.wave : 0;
  if (run.ruleset === 'swarm') return null;
  const unit = 'wave';
  const banked = securedBountyOf(run);
  return {
    secured: `Records score ${score} and ${unit} ${wave}. ${salvage} cr of earned salvage can go to the hangar.`,
    risk: `Fly on to ${unit} ${wave + 1}: the shop spends salvage, and death ends the run where it falls.`,
    amounts: 'Only earned credits count toward hangar bounty. Run credits never become Adventure credits.'
      + (banked > 0 ? ` ${banked} cr is already secured for the hangar.` : ''),
  };
}

/**
 * What each refit key does, in words, for the run as it stands. DOM-free so a check can pin it.
 *
 * The close key goes where the run machine sends it, not where its label says: on the arc's last
 * wave (the Gauntlet's wave 30) a closed refit is VICTORY. That key used to read "Launch next
 * round" beside "Continue — keep going", so the key promising a round ended the run, and the one
 * that did launch wave 31 sounded like its twin. The label and phase machine use the same last-wave rule.
 *
 * On that last wave Extract is withdrawn: it would end the same run as "extracted", which is the
 * win with a worse name. Extraction stays legal on the bus; it is just not offered as a third way
 * to stop.
 */
export function walkOrStayLines(run) {
  if (run?.ruleset !== 'swarm' || run.phase !== 'refit' || !canExtract(run)
    || ![10, 20].includes(run.wave) || run.telemetry?.circuit || isLastSurvivalWave(run)) return null;
  const cleared = run.telemetry?.tally?.rounds ?? run.wave - (run.telemetry?.startWave ?? run.startWave ?? 1) + 1;
  if (cleared <= 0) return null;
  const purse = bankableRunCredits(run);
  const safe = securedBountyOf(run);
  const amount = n => n.toLocaleString('en-US') + ' Scrap';
  const practice = run.practice || run.telemetry?.practice || run.recordRules?.mode === 'practice';
  return {
    round: run.wave === 10 ? 'Ten rounds.' : 'Twenty rounds.',
    stay: practice ? 'Practice. Nothing at stake.' : `Die on the floor, keep ${amount(safe + Math.floor(purse / 2))}.`,
    walk: practice ? 'Practice. Nothing kept.' : `Keep ${amount(safe + purse)}.`,
  };
}

export function refitFootLines(run, { holdKey = '' } = {}) {
  const r = run && typeof run === 'object' && !Array.isArray(run) ? run : {};
  const wave = Number.isInteger(r.wave) && r.wave > 0 ? r.wave : 0;
  const finishes = r.phase === 'refit' && isLastSurvivalWave(r);
  const swarm = r.ruleset === 'swarm';
  const unit = swarm ? 'round' : 'wave';
  const extractOk = !swarm && !finishes && canExtract(r);
  const preview = extractOk ? extractionPreviewLines(r) : null;
  // The window's middle seat (partialBankOffer shares the extraction gate): secure half the
  // earned credits in the hangar chest and fly on with the rest still at risk.
  const offer = extractOk ? partialBankOffer(r) : null;
  return {
    primary: finishes ? 'Take the win' : `Launch ${unit} ${wave + 1}`,
    primaryNote: finishes
      ? `Ends the run here as a clear — wave ${wave}, score ${Number.isInteger(r.score) ? r.score : 0}.`
      : (preview ? preview.risk : ''),
    finishes,
    extract: !extractOk ? '' : holdKey ? `Hold ${holdKey} to extract` : 'Extract',
    extractNote: preview ? `${preview.secured} ${preview.amounts}` : '',
    bank: offer ? `Bank ${offer.amount} cr, keep flying` : '',
    bankNote: offer ? `${offer.amount} cr is secured for the hangar when this run ends. `
      + `${offer.remaining} cr stays in the purse for the shop. Defeat banks half of the remaining earned credits.` : '',
  };
}

/**
 * SWARM-08 B5 — the Circuit panel's words. DOM-free so a check can pin the route diagram and the
 * finale wording without mounting a screen. Ordinary Swarm exposes entry only at its opening.
 */
export function circuitPanelLines(run) {
  const error = circuitStateError(run);
  const choices = circuitChoicesFor(run);
  const route = circuitRouteView(run);
  if (!route) return error || choices.length ? {
    heading: 'The Circuit',
    status: error || 'A 16-round challenge across four stages. Each stage ends with a champion.',
    next: null, choices, stages: [],
  } : null;
  const circuit = circuitFor(run);
  const wave = run && Number.isInteger(run.wave) ? run.wave : 0;
  const round = circuitRoundFor(run, wave + 1);
  const boss = round && round.bossId ? circuitBossFor(round.bossId) : null;
  let next = null;
  if (circuit.status === 'overtime') {
    next = `Overtime — round ${wave + 1} and on. The Circuit is already yours.`;
  } else if (round && circuit.status !== 'route' && circuit.status !== 'finale') {
    const objectiveLine = round.kind === 'survive'
      ? 'survive sixty seconds'
      : round.kind === 'defend'
        ? 'defend the beacon'
      : round.kind === 'escort'
        ? 'escort the freighter'
      : round.kind === 'boss'
        ? (boss ? boss.label : 'a champion')
        : round.kind === 'nodes'
          ? 'destroy the hive nodes'
          : round.kind === 'hold'
            ? 'hold the zone'
            : round.kind === 'collect'
              ? 'collect the cores'
              : round.kind === 'commander'
                ? `assassinate ${round.commanderName || 'the commander'}`
                : round.kind === 'reach'
                  ? 'reach the gate'
                  : 'break the pack';
    next = `Next — stage ${round.stage}, round ${round.localRound}: ${objectiveLine}.`;
  }
  const openService = circuit.service
    ? CIRCUIT_SERVICES.find((svc) => svc.id === circuit.service.id)
    : null;
  const status = circuit.card
    ? CIRCUIT_EVENT.line
    : openService
      ? openService.line
    : circuit.status === 'route'
    ? `Stage ${circuit.clearedStages} cleared. Choose where stage ${circuit.clearedStages + 1} fights.`
    : circuit.status === 'finale'
      ? 'Four stages cleared. Finish the Circuit, or keep the build and fly into Overtime.'
      : circuit.status === 'overtime'
        ? 'Overtime — endless rounds from here.'
        : circuit.status === 'completed'
          ? 'Circuit complete.'
          : `Stage ${Math.min(CIRCUIT_STAGE_COUNT, circuit.clearedStages + 1)} of ${CIRCUIT_STAGE_COUNT}. Four rounds a stage; the fourth is its champion.`;
  return {
    heading: 'The Circuit',
    status,
    next,
    choices: choices.map((choice) => ({
      id: choice.id, kind: choice.kind, label: choice.label, line: choice.line,
      fight: choice.fight || null, node: choice.node || null,
    })),
    stages: route.stages.map((stage) => ({
      stage: stage.stage,
      label: stage.label,
      status: stage.status,
      boss: stage.boss ? stage.boss.label : null,
    })),
  };
}

const FIRST_SWARM_SHOP_WAVE = SWARM_DRAFT_EVERY;

// One short handoff on the existing Armory subtitle. Reads the same currentOffers
// receipt as the shelf; it neither quotes repairs itself nor owns a purchase.
export function firstSwarmIntermission(run, offers) {
  if (run?.kind !== 'survival' || run.ruleset !== 'swarm' || run.phase !== 'draft'
    || run.telemetry?.circuit != null || !Array.isArray(offers)) return null;
  const start = Number.isInteger(run.telemetry?.startWave) ? run.telemetry.startWave : 1;
  if (start !== 1) return null;
  if (run.wave === 0 && offers.length === 0) {
    return 'Before round 1 — no stock is available. Keep your current loadout and launch when ready.';
  }
  // The first equipment stop is the Bench after round 10 (04_SWARM.md §2).
  if (run.wave !== FIRST_SWARM_SHOP_WAVE) return null;
  const wallet = Number.isFinite(run.credits) && run.credits >= 0 ? run.credits : null;
  const buyable = offer => offer?.available === true && offer.purchased !== true
    && Number.isFinite(offer.price) && offer.price >= 0 && wallet != null && offer.price <= wallet;
  const repair = offers.filter(offer => buyable(offer) && offer.kind === 'service'
    && (offer.service === 'weld' || offer.service === 'hull_patch')
    && typeof offer.name === 'string' && offer.name.trim()).sort((a, b) => a.price - b.price)[0];
  const choice = repair
    ? `Service: ${repair.name.trim()} (${repair.price} Scrap).`
    : offers.some(buyable)
      ? `Buy for round ${run.wave + 1}, or keep your Scrap.`
      : 'Keep your Scrap; no purchase is available now.';
  return `Round ${run.wave} cleared. ${choice} Rearrange loadout for spares. Launch round ${run.wave + 1} when ready.`;
}

/** SWARM-04 §6.5 — the next-round sentence shared by the armory and the refit bench. */

/**
 * The shared shop next-round model. The zone and event are authored by the ladder; the values that
 * change with a player's choices come from the same pure planner and the same inputs the run
 * owner will use. It consumes only the planner's private, seeded RNG — never state.rng — and
 * writes nothing back to the run. A malformed or unplannable run has no forecast, not a plausible
 * looking base-ladder guess.
 */
export function swarmForecastForRun(run, nextWave) {
  try {
    const plan = planOrdinarySwarmRound(run, nextWave);
    const swarm = plan && plan.swarm;
    if (!plan || plan.ok === false || plan.error || !swarm
      || !Number.isInteger(swarm.killTarget) || swarm.killTarget <= 0
      || !Number.isInteger(swarm.concurrent) || swarm.concurrent <= 0) return null;

    const authored = swarmRoundPreview({ arenaId: run.arenaId, wave: nextWave, seed: run.seed });
    if (!authored || !authored.zone || typeof authored.zone.name !== 'string') return null;
    const roster = [...new Set((Array.isArray(swarm.roster) ? swarm.roster : [])
      .filter((entry) => entry && (Number(entry.weight) || 0) > 0)
      .map((entry) => ENEMY_NAME_BY_ID.get(entry.enemyId))
      .filter((name) => typeof name === 'string' && name.length > 0))];
    return {
      ...authored,
      killTarget: swarm.killTarget,
      concurrent: swarm.concurrent,
      roster,
      newcomer: typeof swarm.newcomer?.name === 'string' ? swarm.newcomer.name : null,
      boss: swarm.boss === true && typeof swarm.bossLabel === 'string'
        ? { label: swarm.bossLabel } : null,
    };
  } catch {
    // A bad or stale saved run must not crash a shop to show a fabricated base forecast.
    return null;
  }
}

/** One no-admissions-promised forecast sentence shared by the Armory and Refit surfaces. */
export function swarmNextLine(next) {
  if (!next) return '';
  // Plain words (R18): how many come and how many at once, who is new, and the round's own
  // question — not the planner's "clear 42 · room cap 23" or the specialist's design brief.
  const bits = [
    `Round ${next.wave} — ${next.zone.name}`,
    `${next.killTarget} to clear, up to ${next.concurrent} at once`,
  ];
  if (next.newcomer) bits.push(`new: ${next.newcomer}`);
  else if (next.roster.length) bits.push(next.roster.join(', '));
  if (next.boss) bits.push(`boss: ${next.boss.label}`);
  if (next.event) bits.push(`${next.event.name} — ${next.event.telegraph}`);
  if (next.specialistBrief?.counter) bits.push(next.specialistBrief.counter);
  if (next.course?.question) bits.push(pickWords(next.course.question));
  return `Next: ${bits.join(' · ')}`;
}

/** The shared read-only preview painter. Circuit owns its own next-round language. */
function paintSwarmPreview(node, run, nextWave) {
  if (!node) return '';
  const text = swarmNextLine(swarmForecastForRun(run, nextWave));
  node.textContent = text;
  node.hidden = !text;
  return text;
}

const ARMORY_RESULT_REFRESH_EVENTS = Object.freeze([
  'run:draftOffered',
  'run:draftPickRejected',
  'run:draftRerollRejected',
  'run:draftLockChanged',
  'run:shopPurchased',
  'module:equipped',
  'module:unequipped',
  ['run:spendRejected', (payload) => payload?.reason === 'crucible:purchase'
    || payload?.reason === 'crucible:draftReroll'],
  ['run:awarded', (payload) => payload?.reason === 'crucible:purchaseRefund'],
]);

const REFIT_RESULT_REFRESH_EVENTS = Object.freeze([
  'run:refitChanged',
  'run:refitOffered',
  'run:shopPurchased',
  'run:draftPickRejected',
  ['run:spendRejected', p => p?.reason === 'crucible:purchase'],
  ['run:awarded', p => p?.reason === 'crucible:purchaseRefund'],
  'run:partialBanked',
  ['run:spendRejected', (payload) => payload?.reason === 'partial_bank'],
  ['run:awarded', (payload) => payload?.reason === 'partial_bank_refund'],
]);

const REFIT_PENDING_LINES = Object.freeze({
  'run:refitFitRequested': 'Fitting the selected spare…',
  'run:refitStripRequested': 'Moving the fitting to spares…',
  'run:refitSellRequested': 'Selling the selected part…',
});
let refitRequestSequence = 0;

function unbindScreenResultRefresh(screen) {
  screen._resultRefreshVersion = (screen._resultRefreshVersion || 0) + 1;
  for (const off of screen._resultRefreshUnsubs || []) {
    try { off(); } catch { /* an already-released bus is a closed screen */ }
  }
  screen._resultRefreshUnsubs = [];
  screen._resultRefreshBus = null;
  screen._resultRefreshQueued = null;
}

/** Bind one visible screen to canonical worker receipts; the read model lands before replay. */
function bindScreenResultRefresh(screen, ctx, subscriptions) {
  unbindScreenResultRefresh(screen);
  const bus = ctx && ctx.bus;
  if (!bus || typeof bus.on !== 'function') return;
  const version = screen._resultRefreshVersion;
  screen._resultRefreshBus = bus;
  screen._resultRefreshUnsubs = [];
  const defer = typeof queueMicrotask === 'function'
    ? queueMicrotask
    : (callback) => Promise.resolve().then(callback);
  const queueRefresh = () => {
    if (screen._suppressIntentResultRefresh > 0) return;
    if (screen._resultRefreshQueued && screen._resultRefreshQueued.version === version) return;
    const ticket = { version };
    screen._resultRefreshQueued = ticket;
    defer(() => {
      if (screen._resultRefreshQueued !== ticket) return;
      screen._resultRefreshQueued = null;
      if (screen._resultRefreshVersion !== version || screen._resultRefreshBus !== bus) return;
      const current = screen._ctx;
      if (!current || current.bus !== bus) return;
      screen.refresh(current);
    });
  };
  for (const entry of subscriptions) {
    const [type, accepts] = Array.isArray(entry) ? entry : [entry, null];
    const off = bus.on(type, (payload) => {
      if (typeof accepts === 'function' && !accepts(payload)) return;
      queueRefresh();
    });
    if (typeof off === 'function') screen._resultRefreshUnsubs.push(off);
  }
}

/** Preserve the immediate main-thread read while allowing a later worker receipt to repaint. */
function emitIntentAndRefresh(screen, ctx, event, payload) {
  const bus = ctx && ctx.bus;
  if (!bus || typeof bus.emit !== 'function') return;
  screen._suppressIntentResultRefresh = (screen._suppressIntentResultRefresh || 0) + 1;
  try { bus.emit(event, payload); }
  finally { screen._suppressIntentResultRefresh -= 1; }
  screen.refresh(ctx);
}

/**
 * ORRERY §6 armory "More": the demo flight and the hold-for-the-next-armory words fold behind one
 * quiet disclosure instead of standing as a row of buttons under Install. A native <summary> opens
 * on a mouse click but has no tab stop of its own, so the controller focus list — which walks
 * [tabindex] / [role="button"] — skipped it and a pad player could never reach either word. The tab
 * stop and button role put it on that walk; pad A is a synthetic click on the focused element,
 * which toggles the details exactly as a mouse click does. Exported for the focused test.
 */
export function armoryMoreDisclosure(parts) {
  const more = el('details', 'orr-armory-reading__more');
  const summary = el('summary', 'orr-armory-reading__more-word', 'More');
  summary.tabIndex = 0;
  // Reflect the property too: the shared pad focus list reads the attribute, and a host that does
  // not reflect tabIndex to it would otherwise still skip the summary.
  summary.setAttribute('tabindex', '0');
  summary.setAttribute('role', 'button');
  summary.setAttribute('aria-label', 'More: demo and hold options');
  more.append(summary, parts.demo, parts.hold);
  parts.more = more;
  return more;
}

/** One monotonic clock for a hold gesture: the same reading backs the caller's held seconds and
 *  the shared hold verb's own timer, so a release can never disagree with the ring. */
/**
 * The refit footer's Extract word: the shared hold verb plus the gesture binder above, with the
 * commit routed straight to the extraction owner. Exported for the focused test, which drives this
 * exact function through the screen's own binding method — never a copy of the wiring.
 */
export function bindRefitExtractWord(wordEl, bus, { ms = 600, now } = {}) {
  const hold = attachHoldVerb(wordEl, {
    ms,
    onFire: () => requestSurvivalExtraction(bus),
  });
  const activation = bindHoldActivation(wordEl, now ? { hold, now } : { hold });
  return { hold, activation };
}

export const crucibleDraftScreen = {
  id: 'crucibleDraft',
  // Locked: the run is paused on this choice, and Escape must not leave the phase machine
  // waiting on a receipt that will never arrive.
  data: { locked: true },

  mount(rootEl, ctx) {
    this._ctx = ctx;
    this._root = rootEl;
    rootEl.innerHTML = '';
    rootEl.classList.add('k-screen', 'k-screen--stage', 'sf-crucible', 'sf-crucible-draft');
    // ORRERY (design/frontend/ORRERY.md §6 Crucible): the composition sheet de-cards the offers.
    injectOrreryScreens();
    rootEl.classList.add('orr-crucible');
    rootEl.dataset.kReady = '0';
    rootEl.dataset.stamp = 'SWARM / REARM';
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-labelledby', 'sf-crucible-draft-title');

    // .k-title — "Rearm" and the sub sentence (refresh writes it: which wave, and what a pick does).
    const title = el('header', 'k-title');
    const h = el('h1', 'k-display k-t-title', 'Rearm');
    this._title = h;
    h.id = 'sf-crucible-draft-title';
    title.appendChild(h);
    const sub = el('p', 'k-t-emph k-62 sf-cru-sub', '');
    title.appendChild(sub);
    // SWARM-04 §6.5 — the next-round preview: body count, archetypes, any newcomer, the event
    // card, the boss. Buying becomes counter-planning when the fight coming is on the same
    // screen as the shelf. The armory alone carries it; the gauntlet's Rearm stays quiet.
    const briefing = el('details', 'orr-armory-briefing');
    briefing.setAttribute('name', 'sf-armory-details');
    this._briefing = briefing;
    const briefingLabel = el('summary', '', 'Round briefing');
    const preview = el('p', 'k-sentence sf-cru-preview', '');
    preview.hidden = true;
    briefing.append(briefingLabel, preview);
    title.appendChild(briefing);
    const circuitOptions = el('details', 'orr-armory-briefing sf-cru-circuit-options');
    circuitOptions.setAttribute('name', 'sf-armory-details');
    circuitOptions.hidden = true;
    circuitOptions.appendChild(el('summary', '', 'Optional Circuit challenge'));
    title.appendChild(circuitOptions);
    rootEl.appendChild(title);
    this._sub = sub;
    this._preview = preview;

    // .k-stage — the three offers across on the sky, then the one status line.
    const stage = el('section', 'k-stage sf-cru-stage');
    this._armoryHeading = el('h2', 'orr-armory-section', 'Featured equipment');
    stage.appendChild(this._armoryHeading);
    const filters = el('div', 'k-words k-words--row sf-cru-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Armory category');
    this._category = 'All';
    // The shelves the whole sandbox stocks — generated catalog rows file under the same
    // words as authored cards (offer.category is stamped at draw time).
    for (const category of ARMORY_CATEGORIES) {
      const button = word(category, 'k-word--fine');
      button.dataset.category = category;
      button.addEventListener('click', () => { this._category = category; this.refresh(ctx); });
      filters.appendChild(button);
    }
    // A hundred-and-forty-deep shelf needs a name filter, not just a shelf picker.
    const search = el('input', 'sf-cru-search');
    search.type = 'search';
    search.placeholder = 'Search the armory…';
    search.setAttribute('aria-label', 'Search the armory');
    this._query = '';
    search.addEventListener('input', () => { this._query = search.value || ''; this.refresh(ctx); });
    filters.appendChild(search);
    this._search = search;
    this._filters = filters;
    // S11 — the dealt three are the screen: big authored cards above the shelf, one click to
    // inspect and compare. The catalog waits behind Browse all.
    const dealt = el('section', 'sf-cru-dealt');
    dealt.setAttribute('role', 'group');
    dealt.setAttribute('aria-label', 'Dealt offers');
    dealt.hidden = true;
    stage.appendChild(dealt);
    this._dealt = dealt;
    this._browse = false;
    stage.appendChild(filters);
    // the category words ride a ruled line with the amber index under the open one
    this._filterRow = createStationRow({ row: filters });
    const cards = el('div', 'sf-cru-cards');
    cards.setAttribute('role', 'group');
    cards.setAttribute('aria-label', 'Offers');
    stage.appendChild(cards);
    this._cards = cards;

    // One line for everything that went wrong, announced politely rather than shouted. A refused
    // pick, a refused re-roll and an unaffordable price all land here.
    const note = el('p', 'k-sentence sf-cru-note', '');
    note.setAttribute('role', 'status');
    note.setAttribute('aria-live', 'polite');
    stage.appendChild(note);
    this._note = note;
    // Kiln's breath bet rides the armory too: Later on the card screen leaves this bench
    // up and the bet is still this breath's to take or pass. pilotCards owns the line;
    // the run owner holds the offer (see _paintKilnBet).
    // Kit words live in a `.k-words` list (that is where the kit styles them as keys).
    const kilnStrip = el('div', 'sf-cru-kiln');
    kilnStrip.dataset.kilnBet = 'strip';
    kilnStrip.hidden = true;
    // display is set with `hidden` in _paintKilnBet: an inline display would defeat [hidden].
    kilnStrip.style.cssText = 'align-items:center;flex-wrap:wrap;gap:8px 16px;margin-top:12px';
    const kilnLine = el('p', 'k-sentence sf-cru-kiln__line', '');
    kilnLine.dataset.kilnBet = 'line';
    kilnLine.style.margin = '0';
    const kilnWords = el('ul', 'k-words k-words--row');
    kilnWords.setAttribute('aria-label', "Kiln's bet");
    const kilnTake = addWord(kilnWords, word('Take the bet', 'k-word--emph sf-cru-kiln__take'));
    kilnTake.dataset.kilnBet = 'take';
    const kilnPass = addWord(kilnWords, word('Pass', 'sf-cru-kiln__pass'));
    kilnPass.dataset.kilnBet = 'pass';
    kilnTake.addEventListener('click', () => this._takeKilnBet());
    kilnPass.addEventListener('click', () => this._takeKilnBet('pass'));
    kilnStrip.append(kilnLine, kilnWords);
    // Seated in the foot, above the launch words (see the foot below), where kit words read as keys.
    this._kilnStrip = kilnStrip;
    this._kilnLine = kilnLine;
    this._kilnAnsweredFor = null;
    rootEl.appendChild(stage);

    // The opening Circuit invitation lives beside the round briefing. Active Circuit choices
    // stay above the catalog, with long route lists bounded to their own share of the column.
    const circuitPanel = el('section', 'sf-cru-circuit');
    Object.assign(circuitPanel.style, { flex: '0 0 auto', maxHeight: '40%', overflow: 'auto' });
    circuitPanel.hidden = true;
    circuitPanel.setAttribute('aria-label', 'The Circuit');
    const circuitHead = el('h2', 'k-t-emph sf-cru-circuit__head', 'The Circuit');
    const circuitStatus = el('p', 'k-sentence sf-cru-circuit__status', '');
    const circuitGraphic = el('div', 'orr-circuit-route');
    circuitGraphic.setAttribute('aria-hidden', 'true');
    const circuitRoute = el('p', 'k-t-fine sf-cru-circuit__route', '');
    const circuitNext = el('p', 'k-sentence sf-cru-circuit__next', '');
    const circuitChoices = el('ul', 'k-words k-words--row sf-cru-circuit__choices');
    circuitChoices.setAttribute('aria-label', 'Circuit choices');
    circuitPanel.append(circuitHead, circuitStatus, circuitGraphic, circuitRoute, circuitNext, circuitChoices);
    stage.insertBefore(circuitPanel, filters);
    this._circuit = {
      el: circuitPanel,
      stage,
      options: circuitOptions,
      status: circuitStatus,
      graphic: circuitGraphic,
      route: circuitRoute,
      next: circuitNext,
      choices: circuitChoices,
    };

    // ORRERY §6 armory: the offers stand on a rail; the one under the pointer or focus is read out
    // beside it -- its words, where it goes on the ship, how it compares, what it leaves in the
    // wallet. The inspector and its explicit purchase/demo controls are fully accessible.
    this._reading = null;
    if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
      const reading = el('aside', 'orr-armory-reading');
      reading.setAttribute('aria-label', 'Equipment details');
      const parts = {
        verb: el('p', 'orr-armory-reading__verb', ''),
        name: el('h2', 'orr-armory-reading__name', ''),
        blurb: el('p', 'orr-armory-reading__blurb', ''),
        act: el('p', 'orr-armory-reading__act', ''),
        jig: el('div', 'orr-armory-reading__jig'),
        compare: el('div', 'orr-armory-reading__compare'),
        buy: el('div', 'orr-armory-reading__buy', ''),
        borrow: el('p', 'orr-armory-reading__demo', ''),
        demo: el('p', 'orr-armory-reading__demo', ''),
        hold: el('p', 'orr-armory-reading__hold', ''),
      };
      const words = el('div', 'orr-armory-reading__words');
      // One primary per card (Install) plus Launch round: the demo flight and the hold are secondary
      // options folded behind one quiet "More" disclosure, never a row of buttons under Install.
      const more = armoryMoreDisclosure(parts);
      words.append(parts.verb, parts.name, parts.blurb, parts.act, parts.compare, parts.buy, parts.borrow, more);
      reading.append(parts.jig, words);
      rootEl.appendChild(reading);
      this._reading = { el: reading, parts, jig: createSlotJig({ host: parts.jig }), offerId: null };
      cards.addEventListener('focusin', (event) => this._readFrom(event));
      dealt.addEventListener('focusin', (event) => this._readFrom(event));
      this._visualArmory = createVisualArmory({ root: rootEl, reading, parts,
        onPurchase: () => this._purchaseSelected(this._ctx) });
      const railScale = el('div', 'orr-rail-scale');
      railScale.setAttribute('aria-hidden', 'true');
      const track = el('div', 'orr-rail-scale__track');
      track.appendChild(el('div', 'orr-rail-scale__thumb'));
      railScale.append(track, el('p', 'orr-rail-scale__words', ''));
      stage.appendChild(railScale);
      this._railScale = railScale;
      cards.addEventListener('scroll', () => { this._syncRailScale(); this._syncRailClipFade(); }, { passive: true });
    }
    // The rail's compact voice follows the same breakpoint as its stylesheet: crossing it
    // re-reads the verbs (dictionary or full), and any resize re-clips the fold to whole rows.
    if (typeof matchMedia === 'function') {
      try {
        const railMq = matchMedia('(max-width: 1500px)');
        if (railMq && typeof railMq.addEventListener === 'function') {
          this._railMq = railMq;
          this._onRailChange = () => this.refresh(this._ctx);
          railMq.addEventListener('change', this._onRailChange);
        }
      } catch { /* full verbs on a box without media queries */ }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._onRailResize = () => { this._fitDealtRowToStage(); this._clipRailToWholeRows(); };
      window.addEventListener('resize', this._onRailResize);
    }
    // Row heights settle with the display face: re-clip once it arrives, or the fold lands mid-row.
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready
      && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(() => { this._fitDealtRowToStage(); this._clipRailToWholeRows(); });
    }

    // .k-foot — Keep current loadout, Re-roll (with the wallet beside it), the keys in fine print.
    const foot = el('footer', 'k-foot sf-cru-foot');
    const launchSummary = el('p', 'orr-armory-launch-summary');
    launchSummary.id = 'sf-armory-launch-summary';
    launchSummary.setAttribute('role', 'status');
    launchSummary.hidden = true;
    foot.appendChild(launchSummary);
    this._launchSummary = launchSummary;
    const words = el('ul', 'k-words k-words--row');
    words.setAttribute('aria-label', 'Rearm');
    const skip = addWord(words, word('Keep current loadout', 'k-word--emph'));
    skip.addEventListener('click', () => {
      // A Circuit that owes a destination (or the finale) refuses the launch and says why; the
      // press is not swallowed by a dead button.
      if (this._circuitGate(ctx)) return;
      ctx.bus.emit('run:draftPickRequested', { offerId: null });
    });
    this._skip = skip;
    const refit = addWord(words, word('Rearrange loadout', 'k-word--emph'));
    refit.setAttribute('aria-description', 'Remove installed equipment or fit a spare.');
    refit.addEventListener('click', () => ctx.bus.emit('ui:pushScreen', { id: 'crucibleRefit' }));
    this._refitBtn = refit;

    // The run wallet is filled by physical chips the player chased down. This is the one place it
    // buys something, so this is where the balance has to be legible.
    const reroll = addWord(words, word('Re-roll', 'k-word--emph'));
    reroll.addEventListener('click', () => this._requestReroll(ctx));
    this._rerollBtn = reroll;
    // S11 — the shelf behind the cards. One press opens (or closes) the 107-row catalog; the
    // catalog includes the hand so searching it also finds the current draw.
    const browse = addWord(words, word('Browse all', 'k-word--emph'));
    browse.addEventListener('click', () => {
      this._browse = !this._browse;
      this.refresh(ctx);
    });
    this._browseBtn = browse;
    foot.appendChild(this._kilnStrip);
    foot.appendChild(words);

    const fine = el('p', 'k-t-fine k-38 sf-cru-fine');
    // The wallet is the kit pill (money tone: the amber lamp is for money). It stays one DOM node for the
    // whole screen; refresh writes it through _setWallet.
    this._walletPill = kitPill({ label: '', tone: 'money', doc: rootEl.ownerDocument || document });
    this._walletPill.root.classList.add('sf-cru-wallet');
    fine.appendChild(this._walletPill.root);
    this._wallet = this._walletPill.root;
    const hint = el('span', 'sf-cru-hint', '');
    fine.appendChild(hint);
    this._hint = hint;
    foot.appendChild(fine);
    rootEl.appendChild(foot);

    // The run is fully paused on this choice, so it must be answerable from the keyboard: 1/2/3
    // pick, arrows move, R buys another draw, Escape keeps the current loadout. Escape is
    // otherwise dead here (the screen is locked so the manager will not pop it), which would
    // leave a paused player with a key that does nothing.
    rootEl.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      // While the search field owns the keyboard, the rails' keys stand down: typing 'r'
      // must not re-roll, and Escape backs out of the field first, the shop second.
      const inSearch = event.target === this._search;
      if (inSearch && event.key === 'Escape') {
        event.preventDefault();
        this._search.value = '';
        this._query = '';
        this._search.blur();
        this.refresh(ctx);
        return;
      }
      const all = [
        ...(this._dealt && !this._dealt.hidden ? this._dealt.querySelectorAll('.sf-cru-card') : []),
        ...(cards.hidden ? [] : cards.querySelectorAll('.sf-cru-card')),
      ];
      const index = '123'.indexOf(event.key);
      if (!inSearch && index >= 0 && this._pickDigitCard(index)) {
        event.preventDefault();
        // A card click can resolve the draft and pop this screen inside THIS keydown (Gauntlet
        // picks); the same event must not then fall through to flight, where 1/2/3 are live
        // ordnance keys.
        event.stopPropagation();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        // R17 (2026-11-20): Esc never starts a round. It only puts focus on Launch, so the next
        // deliberate Enter (or click) is the launch.
        if (typeof skip.focus === 'function') skip.focus();
        return;
      }
      if (event.key === 'Enter' && !inSearch) {
        const a = typeof document !== 'undefined' ? document.activeElement : null;
        const tag = a && a.tagName;
        // A focused control answers its own Enter; on the bare screen Enter is the launch key.
        if (!a || a === rootEl || (tag !== 'BUTTON' && tag !== 'SELECT' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'A')) {
          event.preventDefault();
          event.stopPropagation();
          if (this._guardLaunch(ctx)) return;
          skip.click();
          return;
        }
      }
      if (inSearch) return;
      // Not reroll.click(): the button is drawn dead when the price is out of reach, and a dead
      // button swallows a click. The owner is the authority on the refusal either way, and the
      // player gets told why instead of nothing happening.
      if (!this._starterOnly && (event.key === 'r' || event.key === 'R')) {
        event.preventDefault();
        this._requestReroll(ctx);
        return;
      }
      // While Kiln's bet line is up, B is her one key (the card screen's key, and onKey's);
      // the browse word keeps its click. Once the bet is answered, B browses again.
      if ((event.key === 'b' || event.key === 'B') && !inSearch) {
        const kilnOffer = kilnOfferOfRun(ctx?.state?.run);
        if (kilnOffer && kilnOffer.forWave !== this._kilnAnsweredFor) {
          event.preventDefault();
          this._takeKilnBet();
          return;
        }
      }
      if ((event.key === 'b' || event.key === 'B') && this._browseBtn && !this._browseBtn.hidden) {
        event.preventDefault();
        this._browseBtn.click();
        return;
      }
      if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        const here = all.indexOf(document.activeElement);
        if (here < 0 || all.length === 0) return;
        event.preventDefault();
        const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1;
        const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (here + step + all.length) % all.length;
        const next = all[nextIndex];
        if (next && typeof next.focus === 'function') next.focus();
      }
    });

    this._regions = { title: h, stage, foot };
    // SWARM-08 B5 — the worker's acknowledgement of a Circuit choice re-publishes the draft
    // snapshot; repaint from that receipt rather than guessing at the main thread.
    this.refresh(ctx);
    // The door unit's composition sheet lands last in the mount so it wins the cascade against
    // the armory sheet (crucible-doorLayouts.js documents what it carries).
    injectCrucibleDoorLayouts(rootEl.ownerDocument || document);
    rootEl.dataset.kReady = '1';
  },

  /**
   * The input owner's lane for 1/2/3 (src/ui/input.js routes modal keys through def.onKey).
   * The rootEl keydown only sees keys that land inside the screen — focus on body or a HUD
   * control skips it entirely, and the footer's '1–3 BUY & FIT' claim then does nothing while
   * the digits fall to flight as ordnance keys. This handler answers regardless of where
   * focus sits. It clicks the same card DOM the click path uses, so buying stays inside the
   * run:draftPickRequested intent — never a direct purchase.
   */
  onKey(ev) {
    if (!ev || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
    // The search field keeps its own keyboard: typing '1' filters the shelf, it never picks.
    if (this._search && ev.target === this._search) return false;
    // Kiln's breath bet answers to the same one key as on the card screen (pilotCards):
    // B takes it while her line is up; ignored, it lapses with the breath at no cost.
    if (ev.key === 'b' || ev.key === 'B') {
      const offer = kilnOfferOfRun(this._ctx?.state?.run);
      if (!offer || offer.forWave === this._kilnAnsweredFor) return false;
      if (ev.repeat) { ev.preventDefault?.(); return true; }
      this._takeKilnBet();
      return true;
    }
    const index = '123'.indexOf(ev.key);
    if (index < 0) return false;
    if (ev.repeat) { ev.preventDefault?.(); return true; }
    return this._pickDigitCard(index);
  },

  _pickDigitCard(index) {
    const cards = this._digitCards;
    const card = cards && cards[index];
    if (!card || typeof card.click !== 'function') return false;
    card.click();
    return true;
  },

  onShow(ctx) {
    if (ctx) this._ctx = ctx;
    bindScreenResultRefresh(this, this._ctx, ARMORY_RESULT_REFRESH_EVENTS);
    this._visualArmory?.setActive(true);
    if (this._ctx) this.refresh(this._ctx);
    this._offCancel?.();
    this._offCancel = this._ctx?.bus.on('ui:cancel', () => {
      const ctx = this._ctx;
      if (ctx?.screenManager?.top() !== this.id) return;
      // R17 (2026-11-20): cancel/back must never start a round — move focus to Launch, matching Escape.
      if (typeof this._skip?.focus === 'function') this._skip.focus();
    });
    const r = this._regions;
    if (!r || !canAnimate()) return;
    cue('open');
    try {
      settle(r.stage, { from: 'left', delay: 60, state: 'crucibleDraft:open' });
      settle(r.foot, { from: 'bottom', delay: 120, state: 'crucibleDraft:open' });
    } catch { /* motion is cosmetic */ }
  },

  onHide() {
    this._offCancel?.();
    this._offCancel = null;
    unbindScreenResultRefresh(this);
    this._releaseDealtRowFit();
    this._visualArmory?.setActive(false);
    if (canAnimate()) cue('close');
  },

  dispose() {
    this._offCancel?.();
    this._offCancel = null;
    unbindScreenResultRefresh(this);
    this._releaseDealtRowFit();
    this._visualArmory?.dispose();
    this._purchaseArmed = true;
    this._purchasePending = false;
    this._reading?.jig?.dispose();
    this._filterRow?.dispose?.();
    if (this._pulseTimer) clearTimeout(this._pulseTimer);
    this._railMq?.removeEventListener?.('change', this._onRailChange);
    if (typeof window !== 'undefined' && this._onRailResize) window.removeEventListener?.('resize', this._onRailResize);
    this._reading = null;
    this._visualArmory = null;
    this._preview = null;
    this._ctx = null;
  },

  _requestReroll(ctx) {
    const context = ctx || this._ctx;
    if (!context || !context.bus || this._starterOnly) return;
    // Main-lane results land synchronously; worker-lane receipts repaint after their read model.
    this._emitIntentAndRefresh(context, 'run:draftRerollRequested', {});
  },

  /**
   * The armory's Escape guard. Esc (and a pad's B) used to launch the next round on the spot,
   * with whatever the player had not spent. In the swarm shop, while at least one current offer is
   * still buyable, the first Esc only moves focus to Launch and says what is left to buy; the
   * second Esc — or a click or Enter on Launch, which never comes through here — goes. Nothing
   * buyable, or the Gauntlet's Rearm, behaves exactly as before. Returns true when this press
   * was spent on the warning and must not resolve the draft.
   */
  /** Four stage positions and the paths between them, drawn with the ORRERY vector helpers. */
  _paintCircuitRoute(stages) {
    const host = this._circuit && this._circuit.graphic;
    if (!host || typeof document === 'undefined' || typeof document.createElementNS !== 'function') return;
    host.textContent = '';
    if (!Array.isArray(stages) || stages.length === 0) return;
    const width = 420;
    const y = 26;
    const pad = 42;
    const gap = (width - pad * 2) / Math.max(1, stages.length - 1);
    const root = svg('svg', { viewBox: `0 0 ${width} 68`, width: '100%', height: 68, class: 'orr-svg orr-circuit-route__svg', role: 'presentation' });
    let prevX = null;
    stages.forEach((stage, index) => {
      const x = pad + gap * index;
      const tone = stage.status === 'future' ? 'rest' : 'hand';
      if (prevX != null) {
        root.appendChild(lightPath(`M ${prevX} ${y} L ${x} ${y}`, {
          tone, width: 1.2, bloom: 4, className: 'orr-circuit-route__path',
        }));
      }
      root.appendChild(svg('circle', {
        cx: x, cy: y, r: stage.status === 'current' ? 6 : 4.5,
        class: `orr-core orr-${tone} orr-circuit-route__node`,
        fill: 'none', 'stroke-width': 1.4,
      }));
      const label = svg('text', {
        x, y: y + 24, 'font-size': 9, 'text-anchor': 'middle',
        class: `orr-circuit-route__label orr-${tone}`, fill: 'currentColor',
      });
      label.textContent = `${stage.stage} ${stage.label}`;
      root.appendChild(label);
      prevX = x;
    });
    host.appendChild(root);
  },

  /**
   * SWARM-08 B5 — the owed choice as native buttons (keyboard activation comes free with the
   * button element), each followed by its destination's physical-law line. Kept separate from
   * refresh so a focused DOM check can exercise the real control path without mounting the shelf.
   */
  _paintCircuitChoices(context, choices) {
    if (!this._circuit) return;
    const list = this._circuit.choices;
    list.textContent = '';
    const rows = Array.isArray(choices) ? choices : [];
    for (const choice of rows) {
      const button = word(choice.label, choice.kind === 'finish' || choice.kind === 'start' ? 'k-word--emph' : 'k-word--fine');
      button.dataset.circuitChoice = choice.kind;
      button.addEventListener('click', () => context.bus.emit('run:draftPickRequested', { offerId: choice.id }));
      const item = el('li', 'sf-cru-circuit__choice');
      item.appendChild(button);
      // The destination's physical law is read BEFORE commitment, not discovered after it.
      if (choice.line) {
        const description = el('p', 'k-t-fine sf-cru-circuit__line', choice.line);
        description.id = `sf-circuit-choice-${list.children.length}`;
        button.setAttribute('aria-describedby', description.id);
        item.appendChild(description);
      }
      list.appendChild(item);
    }
    list.hidden = rows.length === 0;
  },

  _paintNextPreview(run, nextWave) {
    return paintSwarmPreview(this._preview, run, nextWave);
  },

  _emitIntentAndRefresh(context, event, payload) {
    emitIntentAndRefresh(this, context, event, payload);
  },

  _paintKilnBet(context) {
    const strip = this._kilnStrip;
    if (!strip) return;
    const offer = kilnOfferOfRun(context?.state?.run);
    const show = !!offer && offer.forWave !== this._kilnAnsweredFor && !!kilnBreathLine(offer);
    strip.hidden = !show;
    strip.style.display = show ? 'flex' : 'none';
    if (show) this._kilnLine.textContent = kilnBreathLine(offer);
  },

  _takeKilnBet(choice) {
    const ctx = this._ctx;
    const runNow = ctx?.state?.run;
    const offer = kilnOfferOfRun(runNow);
    if (!offer || offer.forWave === this._kilnAnsweredFor || !ctx?.bus) return;
    this._kilnAnsweredFor = offer.forWave;
    ctx.bus.emit(KILN_BET_INTENT, { eventId: 'kiln', wave: offer.forWave, runToken: runNow.retireToken, choice: choice === 'pass' ? 'pass' : offer.id });
    this._paintKilnBet(ctx);
  },

  /**
   * SWARM-08 B5 — a Circuit draft can owe a decision that is not a shop purchase: a destination
   * after a stage, or Finish/Overtime after the finale. The launch press says what is owed and
   * moves focus to the choice instead of doing nothing.
   */
  _circuitGate(ctx) {
    const run = ctx && ctx.state && ctx.state.run;
    const circuit = run ? circuitFor(run) : null;
    const error = circuitStateError(run);
    if (!error && (!circuit || (circuit.status !== 'route' && circuit.status !== 'finale'))) return false;
    const openService = circuit && circuit.service
      ? CIRCUIT_SERVICES.find((svc) => svc.id === circuit.service.id)
      : null;
    const text = error || (circuit.card
      ? CIRCUIT_EVENT.line
      : openService
        ? openService.line
        : circuit.status === 'route'
          ? 'Choose a destination before launching.'
          : 'Finish the Circuit or enter Overtime.');
    if (this._note) this._note.textContent = text;
    const first = this._circuit && this._circuit.choices
      ? this._circuit.choices.querySelector('button')
      : null;
    if (first && typeof first.focus === 'function') {
      try { first.focus(); } catch { /* focus is best-effort */ }
    }
    return true;
  },

  _guardLaunch(ctx) {
    const run = ctx && ctx.state && ctx.state.run;
    if (!run || run.ruleset !== 'swarm') return false;
    if (this._circuitGate(ctx)) return true;
    const owner = draftOwner(ctx);
    if (run.telemetry?.zeroScrapOpening && owner?.currentWave?.() === 0
      && !owner.refitRows?.()?.some(row => row.slotType === 'weapon' && (row.defId || row.intrinsicDefId))) {
      const text = 'Fit a free gun or choose Launch round 1 without a gun.';
      this._flash = { text, until: Date.now() + 8000, guard: true };
      if (this._note) this._note.textContent = text;
      this._skip?.focus?.();
      return true;
    }
    if (this._launchWarned === true) {
      this._launchWarned = false;
      return false;
    }
    // Search and category filters only change the view. An empty shelf must not turn Cancel
    // into an unannounced launch, and an old card must not warn about already-spent credits.
    const count = affordableOfferCount(owner?.currentOffers?.());
    if (count < 1) return false;
    this._launchWarned = true;
    const text = launchGuardLine(count);
    this._flash = { text, until: Date.now() + 8000, guard: true };
    if (this._note) this._note.textContent = text;
    const skip = this._skip;
    if (skip && typeof skip.focus === 'function') {
      try { skip.focus(); } catch { /* focus is best-effort */ }
    }
    return true;
  },

  refresh(ctx) {
    // uiRoot repaints the open screen ~3x/sec as refresh(ctx, { periodic: true }); the draft
    // rebuilds its cards on its own state changes. Only refresh the live control cue here
    // so a device change leaves the selected card and focus in place.
    const options = arguments[1];
    const context = ctx || this._ctx;
    if (options?.periodic) {
      this._paintKilnBet(context);
      this._paintReading(context, this._offersById?.get(this._reading?.offerId), true);
      return;
    }
    const rootEl = this._root;
    const cards = this._cards;
    if (!context || !rootEl || !cards) return;
    this._ctx = context;
    this._paintKilnBet(context);
    // A rebuilt shelf (a purchase, a re-roll, a filter) is a different shelf: the Escape warning
    // and its line described the old one, so the next Esc reads the new one fresh.
    this._launchWarned = false;
    if (this._flash && this._flash.guard) this._flash = null;

    const owner = draftOwner(context);
    const offers = owner && typeof owner.currentOffers === 'function' ? owner.currentOffers() : [];
    const wave = owner && typeof owner.currentWave === 'function' ? owner.currentWave() : 0;
    const notice = owner && typeof owner.lastNotice === 'function' ? owner.lastNotice() : null;
    const rerollState = owner && typeof owner.rerollState === 'function' ? owner.rerollState() : null;
    const lines = rerollControlLines(rerollState, notice);
    const runNow = context.state?.run;
    const shop = runNow?.ruleset === 'swarm';
    const circuitRun = runNow ? circuitFor(runNow) : null;
    const circuitError = circuitStateError(runNow);
    const starterOnly = shop && wave === 0 && runNow.credits === 0 && runNow.telemetry?.zeroScrapOpening === true
      && !circuitRun && !circuitError;
    const starterViewChanged = this._starterOnly !== starterOnly;
    this._starterOnly = starterOnly;
    const generation = owner?.preparationGeneration?.();
    const openingChoice = shop && wave === 0 && offers.some(offer => offer.startingEquipment && offer.available);
    const startingGun = starterOnly ? runNow.modifiers?.find?.(row => row?.startingEquipment === true) : null;
    const loadoutRows = shop ? owner?.refitRows?.() || [] : [];
    if (shop && wave === 0 && (starterViewChanged || this._browseWave !== wave || this._browseGeneration !== generation)) {
      this._browse = true;
      this._category = openingChoice ? 'Weapons' : 'All';
      this._query = '';
      if (this._search) this._search.value = '';
    }
    this._browseWave = wave;
    this._browseGeneration = generation;
    rootEl.classList.toggle('sf-crucible-armory', shop);
    this._title.textContent = shop ? 'Ship equipment' : 'Rearm';
    // Swarm has one money word (04_SWARM.md section 5): the wallet reads Scrap whenever the shop is a Swarm one.
    if (this._visualArmory) this._visualArmory.wallet(runNow?.credits, shop, shop);
    const canRearrange = loadoutRows.some(row => row.defId || row.spares?.length);
    setWordShown(this._refitBtn, shop && (!starterOnly || canRearrange));
    if (this._search) this._search.hidden = !shop || starterOnly;
    // offer.category is stamped when the card is drawn; the regex stays as the fallback for
    // any row that reaches the rail without it.
    const categoryFor = offer => typeof offer.category === 'string' && ARMORY_CATEGORY_SET.has(offer.category)
      ? offer.category
      : (typeof offer.defId === 'string' && offer.defId.startsWith('wpn_') ? 'Weapons'
        : /engine|shield|thermal|afterburner|chaff|thruster/.test(offer.defId || '') ? 'Motion' : 'Rigs');
    const query = (this._query || '').trim().toLowerCase();
    const matchesQuery = (offer) => !query
      || (offer.name || '').toLowerCase().includes(query)
      || (offer.verb || '').toLowerCase().includes(query)
      || (offer.blurb || '').toLowerCase().includes(query)
      || (offer.defId || '').toLowerCase().includes(query);
    for (const button of starterOnly ? [] : this._filters.children) {
      const category = button.dataset.category;
      if (!category) continue;
      button.setAttribute('aria-pressed', String(category === this._category));
      // How much stock each word holds: the armory scrolls, and the count is what says so.
      const count = category === 'All' ? offers.length : offers.filter((offer) => categoryFor(offer) === category).length;
      const name = ARMORY_CATEGORY_LABELS[category] || category;
      const label = shop ? `${name} ${count}` : name;
      if (button.dataset.label !== label) {
        button.dataset.label = label;
        button.textContent = '';
        button.appendChild(el('span', 'sf-cru-filter-word', name));
        if (shop) button.appendChild(el('span', 'sf-cru-count', String(count)));
        button.setAttribute('aria-label', shop ? `${name}, ${counted(count, 'offer', 'offers')}` : name);
      }
    }

    // SWARM-04: a checkpoint start's opening armory parks run.wave one below the bought
    // entry — "Round 10 cleared" would claim a fight this run never flew. The bought purse
    // and the round ahead are the honest words.
    const runStart = context.state?.run?.telemetry
      && Number.isInteger(context.state.run.telemetry.startWave)
      ? context.state.run.telemetry.startWave : 1;
    this._sub.textContent = openingChoice
      ? 'Choose one compatible gun for free. You keep it for this run. You can also launch with your current equipment.'
      : starterOnly ? (startingGun ? 'You keep your starting gun for this run. Launch when ready.'
        : 'No free gun fits this ship. Launch with your current equipment.')
      : firstSwarmIntermission(context.state?.run, offers) ?? (offers.length
      ? (wave === 0
        ? `Before round 1, inspect any item for free. Install spends credits. Launch keeps your current equipment. Powers use their own keys: ${powerKeyLabel(context.state, 'telekinesis')} Telekinesis, ${powerKeyLabel(context.state, 'line')} Rope, ${powerKeyLabel(context.state, 'pull')}-${powerKeyLabel(context.state, 'plow')} the rest.`
        : shop && runStart > 1 && wave === runStart - 1
          ? `Checkpoint start — the purse is stocked for Round ${runStart}.`
          : shop ? `Round ${wave} cleared. Buy a new toy, or save for something bigger.`
            : `Wave ${wave} cleared. Choose a new weapon.`)
      : `${shop ? 'Round' : 'Wave'} ${wave} cleared. Nothing new fits this hull.`);

    // SWARM-04 §6.5 — plan around the next fight. `wave` is the round just cleared (0 before
    // the opener), so the preview is always wave + 1. Zone/event remain authored ladder copy;
    // the quota, concurrent cap and roster come from the canonical pure plan for this run's
    // stake, Threats, build and mutators. This is a real refresh, not uiRoot's periodic repaint.
    // SWARM-08 B5 — a Circuit round's objective comes from the journey, not the ordinary
    // cadence; the Circuit panel's own next line is the honest preview. The shared painter
    // suppresses the generic forecast for Circuit runs and for planner failures.
    const runForPreview = context.state && context.state.run;
    const nextWaveForPreview = Number.isInteger(runForPreview?.wave)
      ? Math.max(1, runForPreview.wave + 1) : wave + 1;
    if (this._preview) {
      this._paintNextPreview(shop ? runForPreview : null, nextWaveForPreview);
      this._briefing.hidden = this._preview.hidden;
    }

    // Only the optional opening invitation goes in the disclosure. A running Circuit's route,
    // required decisions, and any state error stay visible above the catalog.
    const circuitPanel = shop && runNow ? circuitPanelLines(runNow) : null;
    if (this._circuit) {
      const { el: panel, options: circuitOptions, stage } = this._circuit;
      const optionalEntry = !!circuitPanel && !circuitRun && !circuitError;
      circuitOptions.hidden = !optionalEntry;
      const optionsHome = starterOnly ? this._briefing : this._title.parentNode;
      if (circuitOptions.parentNode !== optionsHome) optionsHome.appendChild(circuitOptions);
      if (starterOnly) {
        // Nested details must not join their parent's mutually exclusive details group.
        circuitOptions.removeAttribute('name');
        if (optionalEntry) this._briefing.hidden = false;
      } else circuitOptions.setAttribute('name', 'sf-armory-details');
      if (optionalEntry && panel.parentNode !== circuitOptions) circuitOptions.appendChild(panel);
      else if (!optionalEntry && panel.parentNode !== stage) stage.insertBefore(panel, this._filters);
      this._circuit.el.hidden = !circuitPanel;
      if (circuitPanel) {
        this._circuit.status.textContent = circuitPanel.status;
        this._paintCircuitRoute(circuitPanel.stages);
        this._circuit.route.textContent = circuitPanel.stages
          .map((stage) => `${stage.stage} ${stage.label}${stage.status === 'complete' ? ' ✓' : stage.status === 'current' ? ' ●' : ''}${stage.boss ? ` (${stage.boss})` : ''}`)
          .join(' · ');
        this._circuit.next.textContent = circuitPanel.next || '';
        this._circuit.next.hidden = !circuitPanel.next;
        this._paintCircuitChoices(context, circuitPanel.choices);
      }
    }
    const circuitOwed = !!circuitError || !!(circuitPanel && circuitRun
      && (circuitRun.status === 'route' || circuitRun.status === 'finale'));

    const summary = shop ? launchEquipmentSummary(context, loadoutRows, offers, starterOnly) : '';
    const launchesWithoutGun = (openingChoice || (shop && wave === 0 && context.state.run.telemetry?.zeroScrapOpening))
      && !loadoutRows.some(row => row.slotType === 'weapon' && (row.defId || row.intrinsicDefId));
    if (this._launchSummary.textContent !== summary) paintLaunchSummary(this._launchSummary, summary);
    this._launchSummary.hidden = !summary;
    if (summary) this._skip.setAttribute('aria-describedby', this._launchSummary.id);
    else this._skip.removeAttribute('aria-describedby');
    // SWARM-05 §7.3 — Recommended for your build: the owner's three picks lead the shelf
    // once and do not repeat in the catalogue below. Category and search shelves stay the
    // plain catalogue.
    // Featured offers have their own cards. Browse all opens the catalog shelf.
    const dealtOffers = shop && !starterOnly
      ? offers.filter((offer) => offer.dealt === true && !offer._flying)
      : [];
    const showHand = dealtOffers.length > 0 && !this._browse;
    this._armoryHeading.textContent = starterOnly ? 'Starting guns' : showHand ? 'Featured equipment' : 'Equipment catalog';
    const dealtIds = new Set(showHand ? dealtOffers.map((offer) => offer.id) : []);
    const recommended = shop && !starterOnly && this._browse && this._category === 'All' && !this._query
      && owner && typeof owner.recommendedOffers === 'function'
      ? owner.recommendedOffers().filter((offer) => !offer._flying && !dealtIds.has(offer.id))
      : [];
    const recommendedIds = new Set(recommended.map((offer) => offer.id));

    // INF-060: a purchase rebuilds the cards; the player stays on the same offer instead of
    // being thrown back to the first card (or into detached-focus limbo).
    const savedFocus = focusedControlId(rootEl);
    for (const kc of this._kitCards || []) kc.dispose();
    this._kitCards = [];
    cards.innerHTML = '';
    const starterSlot = starterOnly ? loadoutRows.find(row => row.startingEquipment === true)?.slotIndex : null;
    const isStartingGun = offer => offer.purchased && offer.id === startingGun?.offerId && offer.defId === startingGun?.defId;
    const visibleOffers = starterOnly
      ? offers.filter(offer => !offer._flying && (isStartingGun(offer)
        || (offer.startingEquipment && offer.available && offer.price === 0)))
        .map(offer => isStartingGun(offer) ? { ...offer, slotIndex: starterSlot ?? null } : offer)
      : shop
      ? offers
        .filter(offer => !offer._flying && !recommendedIds.has(offer.id) && !dealtIds.has(offer.id)
          && (this._category === 'All' || categoryFor(offer) === this._category)
          && matchesQuery(offer))
        .sort((a, b) => a.price - b.price || a.name.localeCompare(b.name))
      : offers.slice(0, SURVIVAL_DRAFT_CHOICES);
    // Browse closed: the shelf and its instruments stay mounted but out of sight — category,
    // query and scroll state survive the toggle.
    const shelfShown = !shop || this._browse || dealtOffers.length === 0;
    this._armoryHeading.hidden = !shop || (starterOnly && visibleOffers.length === 0);
    this._filters.hidden = starterOnly || !shelfShown;
    cards.hidden = !shelfShown;
    if (this._railScale) this._railScale.hidden = !shelfShown;
    // The card list the 1/2/3 keys click, in on-screen key order: visible dealt hand first,
    // then the shelf. The screen keeps its own truth — a DOM query is a second opinion.
    const digitCards = [];
    if (this._dealt) {
      this._dealt.hidden = !showHand;
      this._dealt.innerHTML = '';
      let dkey = 1;
      for (const offer of showHand ? dealtOffers : []) {
        const card = this._buildDealtCard(context, offer, dkey);
        this._dealt.appendChild(card);
        digitCards.push(card);
        dkey += 1;
      }
    }
    let lastPrice = null;
    let walletDrawn = false;
    let key = showHand ? dealtOffers.length + 1 : 1;
    const credits = Number(context.state?.run?.credits) || 0;
    if (recommended.length) {
      const shelfHead = el('p', 'orr-rail-divider', 'Recommended for your build');
      shelfHead.setAttribute('aria-hidden', 'true');
      cards.appendChild(shelfHead);
      for (const offer of recommended) {
        const card = this._buildCard(context, offer, key);
        cards.appendChild(card);
        digitCards.push(card);
        key += 1;
      }
      const shelfRest = el('p', 'orr-rail-divider', 'The whole shelf');
      shelfRest.setAttribute('aria-hidden', 'true');
      cards.appendChild(shelfRest);
    }
    for (const offer of shelfShown ? visibleOffers : []) {
      // the armory's rail: the price as an engraved divider over each price's group, and the wallet
      // as a line where the rail passes what the run can pay
      if (shop && !starterOnly && this._reading && Number.isFinite(offer.price)) {
        if (!walletDrawn && offer.price > credits && !offer.purchased) {
          const line = el('p', 'orr-rail-wallet', `${credits} Scrap`);
          line.setAttribute('aria-hidden', 'true');
          cards.appendChild(line);
          walletDrawn = true;
        }
        if (offer.price !== lastPrice) {
          const divider = el('p', 'orr-rail-divider', `${offer.price} Scrap`);
          divider.setAttribute('aria-hidden', 'true');
          cards.appendChild(divider);
          lastPrice = offer.price;
        }
      }
      const card = this._buildCard(context, offer, key);
      key += 1;
      cards.appendChild(card);
      digitCards.push(card);
    }
    this._digitCards = digitCards;

    if (shop && !starterOnly && !visibleOffers.length && !recommended.length
        && typeof document.createElementNS === 'function') {
      // The Ships shelf is empty at the opening stop by design: the player's launch hull is
      // already selected. Say what to do next without promising hulls will unlock after round 1;
      // One Hull contracts intentionally keep that shelf empty for the whole run.
      const hullPause = this._category === 'Ships' && !this._query && wave === 0;
      const empty = el('div', 'orr-armory-empty', hullPause
        ? 'Your launch hull is already selected. Fit it from the other shelves.'
        : 'No equipment matches this search.');
      const clear = el('button', 'orr-armory-clear', hullPause ? 'Back to all fittings' : 'Clear filters');
      clear.type = 'button';
      clear.addEventListener('click', () => {
        this._category = 'All'; this._query = ''; this._search.value = ''; this.refresh(context);
        this._search.focus();
      });
      empty.appendChild(clear); cards.appendChild(empty);
    }
    this._note.textContent = notice || (starterOnly ? '' : lines.notice);
    this._offersById = new Map([...dealtOffers, ...visibleOffers, ...recommended].map((offer) => [offer.id, offer]));
    if (!starterOnly) {
      this._starterComparison = null;
    } else if (openingChoice || !this._starterComparison || this._starterComparison.generation !== generation) {
      // The other starting guns leave the shelf after a successful fit. Keep their
      // original scale so the selected gun doesn't appear to gain power on purchase.
      this._starterComparison = { generation, bounds: weaponComparisonBounds(visibleOffers) };
    }
    rootEl.classList.toggle('orr-armory', shop && !!this._reading);
    if (this._browseBtn) {
      setWordShown(this._browseBtn, shop && dealtOffers.length > 0);
      this._browseBtn.setAttribute('aria-expanded', String(this._browse));
      setKeyLabel(this._browseBtn, this._browse ? 'Featured equipment' : 'Browse all', 'B', 'B');
    }
    if (this._reading) {
      this._reading.el.hidden = !shop || !(showHand || visibleOffers.length || recommended.length);
      const visible = showHand ? dealtOffers : [...recommended, ...visibleOffers];
      const keep = visible.find(offer => offer.id === this._reading.offerId);
      const first = keep || visible.find(offer => offer.available) || visible[0];
      if (shop && first) this._paintReading(context, first);
    }

    setKeyLabel(this._skip,
      circuitOwed
        ? (circuitError ? 'Circuit data invalid — start a new run'
          : circuitRun.status === 'route' ? 'Choose a destination first' : 'Finish or enter Overtime first')
        : launchesWithoutGun ? 'Launch round 1 without a gun'
          : shop ? `Launch round ${wave + 1}` : (offers.length ? 'Keep current loadout' : 'Continue'),
      // R17: Enter launches; Esc never does.
      circuitOwed ? '' : 'Enter', 'Enter');
    const canFitStarter = starterOnly && openingChoice && launchesWithoutGun;
    this._skip.classList.toggle('k-word--primary', shop && !circuitOwed && !canFitStarter);
    this._skip.disabled = false;
    this._skip.setAttribute('aria-disabled', circuitOwed ? 'true' : 'false');

    const reroll = this._rerollBtn;
    setKeyLabel(reroll, lines.label || 'Re-roll', 'R', 'R');
    reroll.disabled = !!lines.disabled;
    reroll.setAttribute('aria-disabled', lines.disabled ? 'true' : 'false');
    setWordShown(reroll, !starterOnly && lines.visible);
    // The balance, and which draw this is — a player who has paid twice should be able to see it.
    const walletText = shop ? (this._reading ? '' : `${context.state.run.credits} Scrap to spend`) : lines.visible
      ? (lines.draw ? `${lines.wallet} · ${lines.draw}` : lines.wallet)
      : '';
    if (this._walletPill) this._walletPill.update({ label: walletText });
    else this._wallet.textContent = walletText;
    this._root?.classList?.toggle('sf-rearm', !shop);
    // The keys a card cannot print on itself. Esc and R ride inside their own keys; the offer
    // numbers are on the cards.
    const keyCount = starterOnly ? Math.min(SURVIVAL_DRAFT_CHOICES, digitCards.length)
      : offers.length ? SURVIVAL_DRAFT_CHOICES : 0;
    const keyRange = keyCount === 1 ? '1' : `1–${keyCount}`;
    const keys = keyCount && shop ? `${keyRange} inspect` : '';
    this._hint.textContent = keys && this._wallet.textContent ? ` · ${keys}` : keys;
    if (this._reading && keys) {
      this._hint.textContent = '';
      const cap = (t) => el('span', 'orr-armory-keycap', t);
      this._hint.append(cap(keyRange), el('span', 'orr-armory-hintword', 'Inspect'));
    }
    if (this._flash && this._flash.until > Date.now() && !notice) this._note.textContent = this._flash.text;
    this._fitDealtRowToStage();
    this._clipRailToWholeRows();

    // Only claim focus when it is not already inside this surface, and when the rebuild did not
    // just restore the player's place. A refused re-roll must not yank the player off the
    // control they just used.
    this._restoringInspection = true;
    try {
      if (!restoreFocusedControl(rootEl, savedFocus)) {
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        if (!active || !rootEl.contains || !rootEl.contains(active)) {
          const list = showHand ? this._dealt : cards;
          const target = [...list.querySelectorAll('button:not(:disabled)')].find(card => card.dataset.offerId === this._reading?.offerId)
            || list.querySelector('button:not(:disabled)') || this._skip;
          if (target && typeof target.focus === 'function') {
            try { target.focus({ preventScroll:true }); } catch { /* focus is best-effort */ }
          }
        }
      }
    } finally { this._restoringInspection = false; }
  },

  /** Validate against the owner's CURRENT shelf; never spend on a captured/stale offer. */
  _purchaseSelected(ctx) {
    if (this._purchaseArmed === false || this._purchasePending) return;
    const owner = draftOwner(ctx);
    const offer = owner?.currentOffers?.().find(item => item.id === this._reading?.offerId);
    if (!offer?.available || offer.purchased || ctx.state?.run?.phase !== 'draft') {
      this.refresh(ctx); return;
    }
    const quote = fittingQuote(offer);
    if (this._reading.price !== offer.price || this._reading.quoteKey !== JSON.stringify(quote)) {
      this.refresh(ctx);
      this._note.textContent = 'This offer changed. Review the new terms before installing.';
      return;
    }
    // A refreshed shelf can select a different row after a purchase. A second click on the
    // same confirmation key must never silently buy that row; inspection explicitly re-arms it.
    this._purchaseArmed = false;
    this._purchasePending = true;
    this._visualArmory?.pending(offer);
    try {
      this._emitIntentAndRefresh(ctx, 'run:draftPickRequested', { offerId: offer.id, ...(quote ? { quote } : {}) });
    } finally {
      this._purchasePending = false;
    }
  },

  /** Focus or an explicit click selects an offer. Pointer travel never changes a pending purchase. */
  _readFrom(event) {
    const card = event && event.target && event.target.closest ? event.target.closest('[data-offer-id]') : null;
    const offer = card && this._offersById ? this._offersById.get(card.dataset.offerId) : null;
    if (offer && this._ctx && !this._purchasePending && !this._restoringInspection) {
      this._purchaseArmed = true;
      this._paintReading(this._ctx, offer);
    }
  },

  _inspectOffer(ctx, offer) {
    if (this._purchasePending) return;
    this._purchaseArmed = true;
    this._paintReading(ctx, this._offersById?.get(offer.id) || offer);
    if (typeof matchMedia === 'function' && matchMedia('(max-width:760px)').matches) {
      this._reading?.el.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }
  },

  _paintReading(context, offer, activationOnly = false) {
    const r = this._reading;
    if (!r || !offer || !context) return;
    const fittedStarter = this._starterOnly && offer.purchaseStatus === 'Fitted' && Number.isInteger(offer.slotIndex);
    const activation = crucibleFittingDescription(offer.defId, context.state);
    const cue = [activation, fittedStarter ? `Fitted in slot ${offer.slotIndex + 1}.` : ''].filter(Boolean).join(' · ');
    if (r.parts.act.textContent !== cue) r.parts.act.textContent = cue;
    if (activationOnly) return;
    // Shelf refreshes replace the row nodes even when the reading's words stay cached.
    // Rebind the Hand to the new row before deciding whether those words need painting.
    this._lightReadingOffer(offer);
    // The key must carry every field the painted copy derives from — a free demo or a free
    // hull switch moves none of offer.id/credits, and a refit can leave both unchanged while
    // the jig goes stale, so the fit rides the key too.
    const fit = activeLoadout(context);
    const owner = draftOwner(context);
    const receipt = owner?.preparationReceipt?.();
    const generation = owner?.preparationGeneration?.();
    if (r.generation !== generation) this._purchaseArmed = true;
    const receiptKey = receipt ? `${receipt.generation}:${receipt.sequence}:${receipt.outcome}` : `${generation ?? ''}`;
    const armed = this._purchaseArmed !== false;
    const fitKey = (fit.hullId || '') + '|' + fit.fittings.join(',');
    const quoteKey = JSON.stringify(fittingQuote(offer));
    if (r.offerId === offer.id && r.credits === context.state?.run?.credits
      && r.demoed === offer.demoed && r.purchased === offer.purchased && r.held === offer.held
      && r.available === offer.available && r.fitKey === fitKey && r.quoteKey === quoteKey
      && r.price === offer.price
      && r.purchaseStatus === offer.purchaseStatus && r.starterOnly === this._starterOnly
      && r.receiptKey === receiptKey && r.armed === armed) return;
    r.offerId = offer.id;
    r.fitKey = fitKey;
    r.credits = context.state?.run?.credits;
    r.price = offer.price;
    r.quoteKey = quoteKey;
    r.demoed = offer.demoed;
    r.purchased = offer.purchased;
    r.purchaseStatus = offer.purchaseStatus;
    r.starterOnly = this._starterOnly;
    r.available = offer.available;
    r.held = offer.held;
    r.receiptKey = receiptKey;
    r.generation = generation;
    r.armed = armed;
    // The row being read lights its hardpoint: one ice pass along the leader beam and a pulse
    // of the node ring. Re-armed per row change; reduced motion leaves it off (bone at rest).
    const jigHost = r.parts && r.parts.jig;
    if (jigHost && jigHost.classList && typeof document !== 'undefined' && document.documentElement
      && !document.documentElement.classList.contains('sf-reduce-motion')) {
      jigHost.classList.remove('is-pulse');
      void jigHost.offsetWidth;
      jigHost.classList.add('is-pulse');
      if (this._pulseTimer) clearTimeout(this._pulseTimer);
      this._pulseTimer = setTimeout(() => jigHost.classList.remove('is-pulse'), 700);
    }
    const lines = offerCardLines(offer, context.state);
    const { parts } = r;
    parts.verb.textContent = lines.verb;
    parts.name.textContent = lines.name;
    parts.blurb.textContent = lines.blurb;
    // where it goes: the run's ship with that hardpoint lit
    const rows = owner && typeof owner.refitRows === 'function' ? owner.refitRows() : [];
    const hullId = activeLoadout(context).hullId;
    const slot = Number.isInteger(offer.slotIndex) ? offer.slotIndex : -1;
    const fittedCount = rows.filter((row) => !!row.defId).length;
    const hullName = hullId ? (entityLabel('hull:' + hullId) || hullId.replace(/^ship_/, '')) : '';
    r.jig.show({
      hullId,
      engraving: hullName ? `${hullName} \u00b7 ${fittedCount} of ${rows.length} fitted` : '',
      slots: rows.map((row) => row.slotType),
      filled: rows.map((row) => !!row.defId),
      target: slot,
      label: slot >= 0 ? slotLabel(rows[slot] || {}, slot) : '',
      sub: lines.slot,
    });
    parts.compare.textContent = '';
    if (lines.figures) {
      const figLine = document.createElement('div');
      figLine.className = 'sf-offer__figures';
      figLine.textContent = lines.figures;
      parts.compare.appendChild(figLine);
    }
    const best = this._starterComparison?.bounds || weaponComparisonBounds(this._offersById?.values() || []);
    const compare = offerCompare(offer, best);
    if (compare) parts.compare.appendChild(compare);
    r.el.classList.toggle('is-unavailable', !offer.available);
    if (this._visualArmory) this._visualArmory.show(offer, lines, {
      hullId, rows, armed, receipt, generation, credits: r.credits,
      scrap: context.state?.run?.ruleset === 'swarm',
    });
    // The demo word: a fitting the reading is on can fly one round for free — the showcase half
    // of the sandbox. Hulls and the service counter carry no hardpoint, so nothing to demo.
    parts.demo.textContent = '';
    parts.borrow.textContent = '';
    if (!this._starterOnly && offer.demoAvailable !== false && !offer.purchased && Number.isInteger(offer.slotIndex) && typeof offer.defId === 'string'
        && offer.kind !== 'hull' && offer.kind !== 'service') {
      const demo = el('button', 'orr-armory-reading__demo-word');
      demo.type = 'button';
      demo.textContent = offer.demoed ? 'On trial' : 'Demo — fly it one round';
      demo.disabled = offer.demoed === true;
      demo.addEventListener('click', () => {
        this._emitIntentAndRefresh(context, 'run:draftPickRequested', { offerId: offer.id, demo: true });
      });
      parts.demo.appendChild(demo);
    }
    // SWARM-05 §7.3 — hold the card for the next armory: the shelf re-deals, this one comes
    // back. The service counter and the flown hull cannot ride a hold (the owner refuses
    // them); a held card's word lets it go.
    parts.hold.textContent = '';
    if (!this._starterOnly && !offer.purchased && offer.kind !== 'service' && !offer._flying) {
      const hold = el('button', 'orr-armory-reading__hold-word');
      hold.type = 'button';
      hold.textContent = offer.held
        ? 'Held for the next armory — let it go'
        : 'Hold for the next armory';
      hold.addEventListener('click', () => {
        this._emitIntentAndRefresh(context, 'run:draftLockRequested', { offerId: offer.id });
      });
      parts.hold.appendChild(hold);
    }
    parts.more.hidden = !parts.demo.firstChild && !parts.hold.firstChild;
    if (parts.more.hidden) parts.more.open = false;
    this._syncRailScale();
  },

  _lightReadingOffer(offer) {
    // the rail's Hand sits on the row being read
    for (const list of [this._dealt, this._cards]) {
      if (!list || list.hidden) continue;
      for (const card of list.querySelectorAll('.sf-cru-card')) {
        const lit = card.dataset.offerId === offer.id;
        card.classList.toggle('is-lit', lit);
        card.setAttribute('aria-pressed', String(lit));
        if (lit && list === this._cards && typeof card.scrollIntoView === 'function' && this._cards.getBoundingClientRect) {
          const box = this._cards.getBoundingClientRect();
          const row = card.getBoundingClientRect();
          const clear = Math.min(84, box.height / 4);
          if (row.top < box.top + clear || row.bottom > box.bottom - clear) card.scrollIntoView({ block: 'nearest', behavior: 'auto' });
        }
      }
    }
  },

  /**
   * The dealt three are the draft: a player must see all of them without scrolling a column that
   * looks finished. On a short plate (1280×720, 1366×768) the sheet stacks the hand into one
   * column, and three stacked cards are taller than the stage — the third card sat below the fold.
   * When the stacked hand does not fit, stand the three side by side as upright cards (glyph above
   * the key line, the name and the sentence) and cap the glyph until the row fits. The override is
   * only kept when the row truly fits and no card clips its own words; otherwise the sheet's own
   * layout stands and the stage scrolls, so a short plate is never made worse.
   */
  _fitDealtRowToStage() {
    this._releaseDealtRowFit();
    const dealt = this._dealt;
    const stage = this._regions && this._regions.stage;
    if (!dealt || !stage || !dealt.children || !dealt.children.length) return;
    if (typeof dealt.getBoundingClientRect !== 'function') return;
    if (!dealt.style || typeof dealt.style.setProperty !== 'function') return;
    if (dealt.hidden) return;
    // Only the cards: anything else the container may carry (a divider, a held-row note) must not
    // be handed a column of its own.
    const cards = [...dealt.children].filter((child) => !child.classList
      || typeof child.classList.contains !== 'function'
      || child.classList.contains('sf-cru-card--dealt'));
    if (!cards.length) return;
    // The stage scrolls, so measure in its CONTENT space: where the hand ends counting from the
    // stage's own top, against the height the stage actually shows. Using the viewport rects
    // directly would call a cut hand "fitted" whenever the player had scrolled past it.
    const bottomInContent = () => {
      const stageBox = stage.getBoundingClientRect();
      return dealt.getBoundingClientRect().bottom - stageBox.top + stage.scrollTop;
    };
    const cut = () => bottomInContent() > stage.clientHeight + 1
      || cards.some((card) => card.scrollHeight > card.clientHeight + 1);
    if (!cut()) return;
    dealt.style.setProperty('grid-template-columns', `repeat(${cards.length}, minmax(0, 1fr))`, 'important');
    for (const card of cards) {
      card.style.setProperty('display', 'flex', 'important');
      card.style.setProperty('flex-direction', 'column', 'important');
    }
    // The sheet sizes the glyph from the card's width, which on a 225px card runs past the fold;
    // the largest cap that fits is the one used, so the picture stays as big as the stage allows.
    // The sheet also pins `align-self:start` + `width:auto` on the face for its wide row, which in
    // a flex column collapses the picture to nothing — the face has to span the card again.
    const faces = [];
    for (const card of cards) {
      const face = [...(card.children || [])].find((child) => child.classList
        && typeof child.classList.contains === 'function'
        && child.classList.contains('sf-cru-dealtface'));
      if (face) faces.push(face);
    }
    for (const face of faces) {
      face.style.setProperty('align-self', 'stretch', 'important');
      face.style.setProperty('width', '100%', 'important');
    }
    let fitted = false;
    for (const faceHeight of [110, 96, 80, 64, 48]) {
      for (const face of faces) {
        face.style.setProperty('height', `${faceHeight}px`, 'important');
        face.style.setProperty('min-height', `${faceHeight}px`, 'important');
      }
      if (!cut()) { fitted = true; break; }
    }
    if (fitted) this._dealtRowFit = true;
    else this._releaseDealtRowFit();
  },

  /** Undo `_fitDealtRowToStage`, so every pass starts from the stylesheet's own composition. */
  _releaseDealtRowFit() {
    const dealt = this._dealt;
    this._dealtRowFit = false;
    if (!dealt || !dealt.style || typeof dealt.style.removeProperty !== 'function') return;
    dealt.style.removeProperty('grid-template-columns');
    for (const card of [...(dealt.children || [])]) {
      if (!card.style || typeof card.style.removeProperty !== 'function') continue;
      card.style.removeProperty('display');
      card.style.removeProperty('flex-direction');
      const face = [...(card.children || [])].find((child) => child.classList
        && typeof child.classList.contains === 'function'
        && child.classList.contains('sf-cru-dealtface'));
      if (!face || !face.style || typeof face.style.removeProperty !== 'function') continue;
      face.style.removeProperty('height');
      face.style.removeProperty('min-height');
      face.style.removeProperty('align-self');
      face.style.removeProperty('width');
    }
  },

  /**
   * The fold clips to whole rows: the rail's height rounds down to the last offer (or divider)
   * that fits entire, so a half-cut row never sits at the bottom edge. No-op without layout.
   * While clipped at the top, the rail's bottom fade retires (is-clipped): its job was softening
   * the cut, and with whole rows it would only ghost the last one. Scrolling restores it.
   */
  _clipRailToWholeRows() {
    const cards = this._cards;
    if (!cards || !cards.children || !cards.children.length) return;
    if (typeof cards.getBoundingClientRect !== 'function' || !cards.style) return;
    // Important: the composition sheet pins max-height:none !important on this box, so a plain
    // inline value would lose to it. Border-box, measured from the container's own top: the first
    // row sits a padding plus a divider margin below it, and measuring from the row would land
    // the fold that far inside the last row.
    cards.style.removeProperty('max-height');
    cards.style.setProperty('box-sizing', 'border-box');
    const avail = cards.clientHeight;
    if (!avail || cards.scrollHeight <= avail + 2) {
      this._railClipped = false;
      if (cards.classList) cards.classList.remove('is-clipped');
      return;
    }
    const origin = cards.getBoundingClientRect().top;
    let edge = 0;
    for (const child of cards.children) {
      if (typeof child.getBoundingClientRect !== 'function') continue;
      const bottom = child.getBoundingClientRect().bottom - origin;
      if (bottom <= avail - 4) edge = bottom;
      else break;
    }
    if (edge > 0) cards.style.setProperty('max-height', `${Math.ceil(edge)}px`, 'important');
    this._railClipped = edge > 0;
    this._syncRailClipFade();
    // The fold moved: the rail's thumb and first–last count re-read the new box.
    this._syncRailScale();
  },

  /** The bottom fade retires only while the clipped rail sits at the top. */
  _syncRailClipFade() {
    const cards = this._cards;
    if (!cards || !cards.classList) return;
    cards.classList.toggle('is-clipped', this._railClipped === true && cards.scrollTop <= 0);
  },

  /** Where the rail is: a thin scale beside it with its thumb, and 'first-last of all'. */
  _syncRailScale() {
    const cards = this._cards;
    const scale = this._railScale;
    if (!cards || !scale || typeof cards.getBoundingClientRect !== 'function') return;
    const all = [...cards.querySelectorAll('.sf-cru-card')];
    const box = cards.getBoundingClientRect();
    const shown = all.map((c, i) => [i, c.getBoundingClientRect()]).filter(([, r]) => r.bottom > box.top + 8 && r.top < box.bottom - 8);
    const overflow = cards.scrollHeight > cards.clientHeight + 2;
    scale.hidden = !overflow || !all.length;
    if (scale.hidden) return;
    const first = shown.length ? shown[0][0] + 1 : 1;
    const last = shown.length ? shown[shown.length - 1][0] + 1 : all.length;
    scale.querySelector('.orr-rail-scale__words').textContent = `${first}\u2013${last} of ${all.length}`;
    const thumb = scale.querySelector('.orr-rail-scale__thumb');
    const frac = cards.clientHeight / cards.scrollHeight;
    const pos = cards.scrollTop / Math.max(1, cards.scrollHeight - cards.clientHeight);
    thumb.style.height = `${Math.max(8, frac * 100)}%`;
    thumb.style.top = `${pos * (100 - Math.max(8, frac * 100))}%`;
  },

  // One offer: the key numeral in fine print, the verb as the one permitted caps label, the name
  // at sub-title size, the blurb as a sentence, the slot in fine print. The whole block is the button.
  /**
   * Featured offer. Both featured and catalog offers open the same inspector before purchase.
   */
  _buildDealtCard(ctx, offer, keyNumber) {
    const lines = offerCardLines(offer, ctx.state);
    const status = offer.purchaseStatus;
    const fitted = offer.purchased && (!status || status === 'Fitted');
    const card = el('button', 'sf-cru-card sf-cru-card--dealt');
    card.type = 'button';
    card.dataset.offerId = offer.id;
    const glyph = equipmentPlate(offer, card.ownerDocument || globalThis.document);
    if (glyph) {
      const face = el('div', 'sf-cru-dealtface');
      face.setAttribute('aria-hidden', 'true');
      face.appendChild(glyph);
      card.appendChild(face);
    }
    const head = el('div', 'sf-cru-cardhead');
    const key = el('p', 'k-t-fine k-38 sf-cru-key', keyNumber <= 3 ? String(keyNumber) : '');
    key.setAttribute('aria-hidden', 'true');
    head.appendChild(key);
    head.appendChild(el('p', 'k-caps sf-cru-verb', lines.verb));
    if (Number.isFinite(offer.price)) {
      head.appendChild(el('p', 'k-t-emph sf-cru-price', offer.purchased ? (status || 'Fitted') : `${offer.price} Scrap`));
    }
    card.appendChild(head);
    card.appendChild(el('h2', 'k-display k-t-sub sf-cru-name', lines.name));
    card.appendChild(el('p', 'k-sentence sf-cru-blurb', lines.blurb));
    if (lines.activation) card.appendChild(el('p', 'k-text k-t-data sf-cru-activation', lines.activation));
    if (offer.unavailableReason && !offer.purchased) {
      card.appendChild(el('p', 'k-t-fine sf-cru-afford', offer.unavailableReason));
    }
    card.appendChild(el('p', 'k-t-fine k-38 sf-cru-slot', lines.slot));
    card.classList.toggle('is-unavail', !offer.available && !fitted);
    card.classList.toggle('is-fitted', !!fitted);
    const terms = status ? `${status}. ${lines.slot}`
      : `${Number.isFinite(offer.price) ? `${offer.price} credits.` : ''} ${offer.unavailableReason || lines.slot}`;
    card.setAttribute('aria-label', `${lines.verb}. ${lines.name}. ${lines.blurb} ${lines.activation}. ${terms}`);
    card.title = [lines.verb, lines.name, lines.blurb, !offer.purchased && offer.replacesName ? `Replaces ${offer.replacesName}` : status]
      .filter(Boolean).join('. ');
    card.addEventListener('click', () => this._inspectOffer(ctx, offer));
    return card;
  },

  /**
   * The Rearm (and the plain drafts that share it): one kit card per offer. The kit owns the padding,
   * the edge and the focus ring; this builds the words and wires the pick.
   */
  _buildKitCard(ctx, offer, keyNumber) {
    const lines = offerCardLines(offer, ctx.state);
    const status = offer.purchaseStatus;
    const fitted = offer.purchased && (!status || status === 'Fitted');
    const doc = this._root?.ownerDocument || globalThis.document;
    const kc = kitCard({
      variant: 'plain',
      doc,
      onPick: () => {
        // Availability is only a quote. The owner notice confirms success or rejection after the
        // receipt; a worker-backed click must never announce a purchase early.
        const quote = offer.startingEquipment ? fittingQuote(offer) : null;
        this._emitIntentAndRefresh(ctx, 'run:draftPickRequested', { offerId: offer.id, ...(quote ? { quote } : {}) });
      },
    });
    (this._kitCards ||= []).push(kc);
    const root = kc.root;
    root.classList.add('sf-cru-card');
    root.type = 'button';
    root.dataset.offerId = offer.id;
    const thumb = itemThumbElement(offer, { size: 'hero', className: 'orr-rearm-card-thumb' }, doc) || equipmentSvg(offer);
    const head = [];
    const key = el('p', 'sf-cru-key', keyNumber <= 3 ? String(keyNumber) : '');
    key.setAttribute('aria-hidden', 'true');
    head.push(key, el('p', 'sf-cru-verb', lines.verb));
    const body = [el('h2', 'sf-cru-name', lines.name), el('p', 'sf-cru-blurb', lines.blurb)];
    if (lines.activation) body.push(el('p', 'sf-cru-activation', lines.activation));
    const foot = [];
    let terms = `${lines.slot}`;
    if (Number.isFinite(offer.price)) {
      const onManifest = offer.kind === 'hull' && Number.isInteger(offer._ownedIndex);
      head.push(el('p', 'sf-cru-price', offer.purchased ? (status || 'FITTED') : onManifest ? 'On manifest' : offer.startingEquipment ? 'Free' : `${offer.price} Scrap`));
      if (offer.lockedIn || offer.held) head.push(el('p', 'sf-cru-held', offer.lockedIn ? 'Held in' : 'Held for the next armory'));
      if (offer.unavailableReason && !offer.purchased) foot.push(el('p', 'sf-cru-afford', offer.unavailableReason));
      const cost = offer.startingEquipment ? 'Free' : `${offer.price} credits`;
      terms = status ? `${status}. ${lines.slot}` : `${cost}. ${offer.unavailableReason || lines.slot}`;
    }
    foot.push(el('p', 'sf-cru-slot', lines.slot));
    // An unaffordable item must LOOK unavailable: a wall of identical rows is how a refused purchase
    // reads as a purchase that silently did nothing. The reason line names the unlock.
    const unavailable = Number.isFinite(offer.price) && !offer.available && !offer.purchased;
    kc.update({
      icon: thumb || null,
      head,
      body,
      foot,
      disabled: Number.isFinite(offer.price) ? !offer.available : false,
      label: `${lines.verb}. ${lines.name}. ${lines.blurb} ${lines.activation}. ${terms}`,
      hint: [lines.verb, lines.name, lines.blurb, !offer.purchased && offer.replacesName ? `Replaces ${offer.replacesName}` : status].filter(Boolean).join('. '),
    });
    if (Number.isFinite(offer.price)) root.disabled = !offer.available;
    root.classList.toggle('is-unavail', Number.isFinite(offer.price) && !offer.available && !fitted);
    root.classList.toggle('is-fitted', !!fitted);
    if (unavailable) root.setAttribute('aria-disabled', 'true'); else root.removeAttribute('aria-disabled');
    return root;
  },

  _buildCard(ctx, offer, keyNumber) {
    if (!(ctx.state?.run?.ruleset === 'swarm' && this._visualArmory)) return this._buildKitCard(ctx, offer, keyNumber);
    const lines = offerCardLines(offer, ctx.state);
    const status = offer.purchaseStatus;
    const fitted = offer.purchased && (!status || status === 'Fitted');
    const card = el('button', 'sf-cru-card');
    const visualShop = ctx.state?.run?.ruleset === 'swarm' && !!this._visualArmory;
    const doc = card.ownerDocument || globalThis.document;
    const thumb = itemThumbElement(offer, {
      size: visualShop ? 'lg' : 'hero',
      className: visualShop ? 'orr-armory-card-thumb' : 'orr-rearm-card-thumb',
    }, doc);
    if (thumb) card.appendChild(thumb);
    else {
      const glyph = equipmentSvg(offer);
      if (glyph) card.appendChild(glyph);
    }
    card.type = 'button';
    card.dataset.offerId = offer.id;
    card.setAttribute('aria-label', `${lines.verb}. ${lines.name}. ${lines.blurb} ${lines.activation}. ${lines.slot}`);
    // Hover reads the same sentence the card prints: what it does, then what it replaces.
    card.title = [lines.verb, lines.name, lines.blurb, !offer.purchased && offer.replacesName ? `Replaces ${offer.replacesName}` : status]
      .filter(Boolean).join('. ');

    // The key numeral rides on the verb's line, so a card with no key (the armory's fourth
    // offer on) starts its name on the same line as the cards beside it.
    const head = el('div', 'sf-cru-cardhead');
    const key = el('p', 'k-t-fine k-38 sf-cru-key', keyNumber <= 3 ? String(keyNumber) : '');
    key.setAttribute('aria-hidden', 'true');
    head.appendChild(key);
    // The shop's verb line names the offer's category (the visual armory's narrow rail). The
    // plain cards — the scored rearm, the refit-family drafts — have no narrow verb column, so
    // their verb is the authored word, whole; the aria-label carries the full sentence either
    // way. (A former ≤1500px abbreviation dictionary is gone with its only caller: a wide plain
    // card reading "SRM"/"UNS" was jargon, and the words always fit.)
    head.appendChild(el('p', 'k-caps sf-cru-verb', visualShop ? (offer.category || lines.verb) : lines.verb));
    card.appendChild(head);
    card.appendChild(el('h2', 'k-display k-t-sub sf-cru-name', lines.name));
    card.appendChild(el('p', 'k-sentence sf-cru-blurb', lines.blurb));
    if (lines.activation) card.appendChild(el('p', 'k-text k-t-data sf-cru-activation', lines.activation));
    if (Number.isFinite(offer.price)) {
      // The price reads on the head line, beside the verb: one line less per card, so the
      // armory's next row shows at the bottom edge and says the stock goes on. SWARM-05 §7.3:
      // a manifest hull is a switch, not a sale — "On manifest", never "0 cr".
      const onManifest = offer.kind === 'hull' && Number.isInteger(offer._ownedIndex);
      head.appendChild(el('p', 'k-t-emph sf-cru-price',
        offer.purchased ? (status || 'FITTED') : onManifest ? 'On manifest' : offer.startingEquipment ? 'Free' : `${offer.price} Scrap`));
      // A hold badge rides the same head line: the card this armory carried in (lockedIn) or
      // the one a hold now rides on for the next (held).
      if (offer.lockedIn || offer.held) {
        head.appendChild(el('p', 'k-t-fine sf-cru-held',
          offer.lockedIn ? 'Held in' : 'Held for the next armory'));
      }
      if (offer.unavailableReason && !offer.purchased) {
        card.appendChild(el('p', 'k-t-fine sf-cru-afford', offer.unavailableReason));
      }
      // An unaffordable item is still inspectable; only its transaction key is disabled.
      // But it must LOOK unavailable — a wall of identical rows is how a refused purchase reads
      // as a purchase that silently did nothing. The reason line above names the unlock.
      card.disabled = visualShop ? false : !offer.available;
      card.classList.toggle('is-unavail', !offer.available && !fitted);
      card.classList.toggle('is-fitted', !!fitted);
      // A catalog row can still be inspected. Only the inspector's transaction is disabled.
      if (!visualShop && !offer.available && !offer.purchased) card.setAttribute('aria-disabled', 'true');
      else card.removeAttribute('aria-disabled');
      const cost = offer.startingEquipment ? 'Free' : `${offer.price} credits`;
      const terms = status ? `${status}. ${lines.slot}` : `${cost}. ${offer.unavailableReason || lines.slot}`;
      card.setAttribute('aria-label', `${lines.verb}. ${lines.name}. ${lines.blurb} ${lines.activation}. ${terms}`);
    }
    card.appendChild(el('p', 'k-t-fine k-38 sf-cru-slot', lines.slot));

    card.addEventListener('click', () => {
      if (visualShop) {
        this._inspectOffer(ctx, offer);
        return;
      }
      // Availability is only a quote. The owner notice confirms success or rejection
      // after the receipt; a worker-backed click must never announce a purchase early.
      const quote = offer.startingEquipment ? fittingQuote(offer) : null;
      this._emitIntentAndRefresh(ctx, 'run:draftPickRequested', { offerId: offer.id, ...(quote ? { quote } : {}) });
    });
    return card;
  },
};

export const crucibleRefitScreen = {
  id: 'crucibleRefit',
  data: { locked: true },

  mount(rootEl, ctx) {
    this._root = rootEl;
    this._ctx = ctx;
    this._pendingRefit = null;
    this._selection = {};
    this._ackOff?.forEach(off => off());
    const answer = (receipt) => {
      if (this._pendingRefit?.offerId && (!receipt.offerId || receipt.offerId === this._pendingRefit.offerId)) {
        this._pendingRefit = null;
      }
    };
    // Keep listening across Help / Settings. A paused worker can answer under either.
    this._ackOff = [
      ctx.bus.on('run:refitChanged', receipt => {
        if (receipt?.requestId && receipt.requestId === this._pendingRefit?.requestId) this._pendingRefit = null;
      }),
      ctx.bus.on('run:shopPurchased', answer),
      ctx.bus.on('run:draftPickRejected', answer),
      ctx.bus.on('run:spendRejected', p => { if (p.reason === 'crucible:purchase') answer(p); }),
    ];
    injectCrucibleRefitLayouts(rootEl.ownerDocument || document);
    rootEl.textContent = '';
    rootEl.classList.add('k-screen', 'sf-workshop');
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-label', 'Bench');
    this._ship = el('img', 'lift-ship');
    this._ship.alt = '';
    this._panel = el('div', 'bench-deck');
    const head = el('header', 'bench-head');
    this._wallet = el('strong', 'bench-wallet');
    head.append(el('h1', '', 'Bench'), this._wallet);
    this._rows = el('div', 'bench-rows');
    this._note = el('div', 'bench-note');
    this._note.setAttribute('role', 'status');
    this._note.setAttribute('aria-live', 'polite');
    this._done = el('button', 'bench-launch');
    this._doneName = el('span');
    this._done.appendChild(this._doneName);
    this._extract = el('button', 'bench-extract');
    this._extractName = el('span');
    this._extract.appendChild(this._extractName);
    this._bank = el('button', 'bench-bank');
    this._bank.addEventListener('click', () => this._emitIntentAndRefresh(this._ctx, 'run:partialBankRequested', {}));
    // Launch is first in tab order. The layout pins it under the moving inventory.
    this._panel.append(head, this._done, this._rows, this._note, this._bank);
    if (ctx.state.run?.ruleset !== 'swarm') this._panel.appendChild(this._extract);
    if (ctx.state.run?.ruleset === 'swarm') this._buildDoor();
    rootEl.append(this._ship, this._panel);
    this._bindDoneWord(ctx);
    this._bindExtractWord(ctx);
    rootEl.addEventListener('keydown', ev => {
      if (ev.defaultPrevented || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const active = document.activeElement;
      if (this._doorShowing) {
        if (ev.key === 'Escape' || ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
          this._feedEndHold(false);
          this._stay.focus();
        } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') this._extract.focus();
        else if (refitEndHoldCodes(this._ctx.state).includes(ev.code)) this._feedEndHold(true);
        else if ((ev.key === 'Enter' || ev.key === ' ') && active !== this._extract) {
          if (!ev.repeat) this._stay.click();
        } else return;
      } else if (ev.key === 'Escape') this._done.focus();
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
        const list = [this._done, ...this._controls, this._extract, this._bank].filter(b => !b.hidden && !b.disabled);
        const i = list.indexOf(active);
        list[(i + list.length + (ev.key === 'ArrowDown' ? 1 : -1)) % list.length]?.focus();
      } else if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && active?._step) {
        active._step(ev.key === 'ArrowRight' ? 1 : -1);
      } else if (refitEndHoldCodes(this._ctx.state).includes(ev.code)) this._feedEndHold(true);
      else if (ev.key?.toLowerCase() === 'b' && !this._bank.hidden) this._bank.click();
      else if (ev.key === 'Enter' && (active === rootEl || !rootEl.contains?.(active))) this._done.click();
      else return;
      ev.preventDefault();
      ev.stopPropagation();
    });
    rootEl.addEventListener('keyup', ev => {
      if (refitEndHoldCodes(this._ctx.state).includes(ev.code)) this._feedEndHold(false);
    });
    this._rows.addEventListener('focusin', ev => ev.target.scrollIntoView?.({ block: 'nearest' }));
    rootEl.dataset.kReady = '1';
    this.refresh(ctx);
  },

  onShow(ctx) {
    this._ctx = ctx || this._ctx;
    bindScreenResultRefresh(this, this._ctx, REFIT_RESULT_REFRESH_EVENTS);
    this.refresh(this._ctx);
    (this._doorShowing ? this._stay : this._done.hidden ? this._controls[0] : this._done)?.focus();
    this._cancelOff?.();
    this._cancelOff = this._ctx.bus.on('ui:cancel', () => {
      this._feedEndHold(false);
      (this._doorShowing ? this._stay : this._done.hidden ? this._controls[0] : this._done)?.focus();
    });
  },

  onHide() {
    this._cancelOff?.();
    this._feedEndHold(false);
    unbindScreenResultRefresh(this);
  },

  /** The Extract word's one activation path: build the shared hold and bind the press grammar to
   *  it. A method rather than inline wiring so the focused test drives the exact binding mount
   *  uses, not a copy of it. */
  _bindExtractWord(ctx, options = {}) {
    if (this._extractHold) this._extractHold.dispose();
    if (this._extractActivation) this._extractActivation.dispose();
    const bound = bindRefitExtractWord(this._extract, ctx && ctx.bus, options);
    this._extractHold = bound.hold;
    this._extractActivation = bound.activation;
    return bound;
  },

  /** The done word's one activation path, mirroring _bindExtractWord: the shared 0.6 s hold plus
   *  the gesture binder, and the single gated click door. The binder is enabled only while the
   *  foot finishes the run ("Take the win"), so mid-run Launch keeps its instant tap; while
   *  finishing, the click handler ignores every click except the one a completed hold fires
   *  through _doneHoldFired — pointer, touch, Enter/Space, pad A, F and pad X all commit there
   *  and nowhere else. */
  _bindDoneWord(ctx, options = {}) {
    if (this._doneHold) this._doneHold.dispose();
    if (this._doneActivation) this._doneActivation.dispose();
    if (this._doneClickHandler && this._done && typeof this._done.removeEventListener === 'function') {
      this._done.removeEventListener('click', this._doneClickHandler);
    }
    const { ms = 600, now } = options;
    const doneEl = this._done;
    this._doneHoldFired = false;
    const hold = attachHoldVerb(doneEl, {
      ms,
      onFire: () => { this._doneHoldFired = true; if (doneEl) doneEl.click(); },
    });
    const clickHandler = () => {
      if (this._doorShowing || this._pendingRefit) return;
      const context = this._ctx || ctx;
      const run = context && context.state ? context.state.run : null;
      const bus = context && context.bus;
      if (!bus || typeof bus.emit !== 'function') return;
      if (refitFootLines(run).finishes) {
        // The binder's click swallow cannot stop this earlier-registered listener, so the gate
        // is the door: only a click the completed hold just fired (flag set in onFire) commits.
        if (!this._doneHoldFired) return;
        this._doneHoldFired = false;
        bus.emit('run:refitCloseRequested', {});
        return;
      }
      bus.emit('run:refitCloseRequested', {});
    };
    this._doneClickHandler = clickHandler;
    if (doneEl && typeof doneEl.addEventListener === 'function') doneEl.addEventListener('click', clickHandler);
    const activation = bindHoldActivation(doneEl, {
      hold,
      ...(now ? { now } : {}),
      enabled: () => refitFootLines((this._ctx || ctx)?.state?.run).finishes,
    });
    this._doneHold = hold;
    this._doneActivation = activation;
    return { hold, activation };
  },

  /** Route the hold to the word that ends the run right now: Take-the-win on the last wave,
   *  Extract otherwise. An ineligible target is fed `false`, so a shown→hidden switch mid-hold
   *  can never leave a stale arming ring on the wrong word. */
  _feedEndHold(held, heldForSec) {
    const lines = refitFootLines(this._ctx && this._ctx.state && this._ctx.state.run);
    if (this._doneHold) this._doneHold.feed(held && !!lines.finishes, heldForSec);
    if (this._extractHold) this._extractHold.feed(held && !lines.finishes && (!!this._doorShowing || !!lines.extract), heldForSec);
  },

  /** D30 pad verb (the shared layer feeds raw X here per frame while this modal owns
   *  input): X holds to end the run — same grammar as F. */
  onPadButton(name, st, ctx) {
    if (ctx && ctx.state) this._ctx = ctx;
    if (name === 'x') this._feedEndHold(!!(st && st.held), st && st.heldFor);
  },

  dispose() {
    this.onHide();
    this._ackOff?.forEach(off => off());
    this._ackOff = [];
    for (const control of [this._doneActivation, this._doneHold, this._extractActivation, this._extractHold]) control?.dispose();
    this._pendingRefit = null;
  },

  onKey(ev) {
    if (!this._doorShowing || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
    if (ev.key === 'Escape') {
      this._feedEndHold(false);
      this._stay.focus();
      return true;
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && !this._door.contains(document.activeElement)) {
      if (!ev.repeat) this._stay.click();
      return true;
    }
    return false;
  },

  _buildDoor() {
    this._door = el('div', 'sf-cru-door');
    this._round = el('h2');
    const kiln = el('p', 'sf-cru-door__kiln');
    kiln.append(el('b', '', 'Kiln'), el('span', '', "The door's open."));
    this._stay = el('button', 'door-stay');
    this._stayNote = el('span');
    this._walkNote = el('span');
    this._stay.append(el('strong', '', 'Stay on the floor'), this._stayNote);
    this._extract.appendChild(this._walkNote);
    this._stay.addEventListener('click', () => {
      if (!this._doorShowing) return;
      this._doorAnswered = this._doorKey;
      this._feedEndHold(false);
      this.refresh(this._ctx);
      this._done.focus();
    });
    const plates = el('div', 'door-plates');
    plates.append(this._stay, this._extract);
    this._door.append(this._round, kiln, plates);
    this._root.appendChild(this._door);
    this._doorAnswered = null;
    this._doorShowing = false;
  },

  _syncDoor(run) {
    const lines = walkOrStayLines(run);
    this._doorKey = `${run.seed}:${run.wave}`;
    const show = !!lines && this._doorAnswered !== this._doorKey;
    const opening = show && !this._doorShowing;
    this._doorShowing = show;
    this._door.hidden = !show;
    this._panel.hidden = show;
    this._root.classList.toggle('is-door', show);
    if (!show) return;
    this._round.textContent = lines.round;
    this._stayNote.textContent = lines.stay;
    this._walkNote.textContent = lines.walk;
    const device = getPromptDevice();
    const key = device === 'touch' ? '' : device === 'gamepad' ? 'X' : refitEndHoldKey(this._ctx.state);
    this._extractName.textContent = key ? `Hold ${key} to walk out` : 'Hold to walk out';
    this._extract.hidden = false;
    if (opening) this._stay.focus();
  },

  _syncFoot(context) {
    const run = context.state.run;
    const holdKey = refitEndHoldKey(context.state);
    const lines = refitFootLines(run, { holdKey });
    this._doneName.textContent = lines.finishes ? `Hold ${holdKey} · ${lines.primary}` : lines.primary;
    const owed = circuitChoicesFor(run).length > 0;
    this._done.disabled = owed || !!this._pendingRefit;
    this._done.hidden = owed;
    this._extract.hidden = !lines.extract;
    this._extractName.textContent = lines.extract;
    this._extract.title = lines.extractNote;
    this._bank.hidden = !lines.bank;
    this._bank.textContent = lines.bank;
    this._bank.title = lines.bankNote;
  },

  _emitIntentAndRefresh(context, event, payload, offer) {
    if (this._pendingRefit) return;
    const generation = draftOwner(context)?.preparationGeneration?.();
    if (offer) {
      const line = offer.kind === 'hull' ? 'Changing ship…' : offer.service === 'hull_patch' ? 'Patching…' : 'Loading…';
      this._pendingRefit = { generation, line, offerId: offer.id };
    } else if (REFIT_PENDING_LINES[event]) {
      const requestId = `crucible-refit:${++refitRequestSequence}`;
      this._pendingRefit = { generation, line: REFIT_PENDING_LINES[event], requestId };
      payload = { ...payload, requestId };
    }
    emitIntentAndRefresh(this, context, event, payload);
  },

  _action(id, name, detail, act) {
    const button = el('button', 'bench-action');
    button.dataset.control = id;
    button.appendChild(el('strong', '', name));
    if (detail) button.appendChild(el('span', '', detail));
    button.setAttribute('aria-disabled', String(!act || !!this._pendingRefit));
    button.addEventListener('click', () => { if (!this._pendingRefit) act?.(); });
    this._controls.push(button);
    return button;
  },

  // One live choice between two large tap targets. Stepping never spends.
  _picker(key, label, entries, initial, draw) {
    if (!entries.length) return null;
    const selectionKey = key === 'part' ? 'part:' + this._mountIndex : key;
    const current = entries.find(e => e.id === this._selection[selectionKey]) || initial || entries[0];
    const row = el('div', 'bench-line');
    row.appendChild(el('div', 'bench-label', label));
    const main = draw(current);
    main.setAttribute('aria-label', label + ' ' + main.textContent);
    const step = delta => {
      if (this._pendingRefit || entries.length < 2) return;
      const i = entries.indexOf(current);
      this._selection[selectionKey] = entries[(i + entries.length + delta) % entries.length].id;
      this.refresh(this._ctx);
      this._controls.find(b => b.dataset.control === key)?.focus();
    };
    const arrow = delta => {
      const b = el('button', 'bench-arrow', delta < 0 ? '‹' : '›');
      b.setAttribute('aria-label', (delta < 0 ? 'Previous ' : 'Next ') + label);
      b.disabled = entries.length < 2 || !!this._pendingRefit;
      b.addEventListener('click', () => step(delta));
      b._step = step;
      return b;
    };
    main._step = step;
    row.append(arrow(-1), main, arrow(1));
    this._rows.appendChild(row);
    return current;
  },

  _shop(offers) {
    const buy = offer => {
      if (!offer.available) return null;
      return () => this._emitIntentAndRefresh(this._ctx, 'run:draftPickRequested', { offerId: offer.id }, offer);
    };
    const price = o => `${o.price} Scrap`;
    const choices = circuitChoicesFor(this._ctx.state.run);
    this._picker('route', 'Circuit', choices, null, choice => {
      const service = CIRCUIT_SERVICES.find(entry => entry.id === choice.serviceId);
      const price = choice.kind === 'salvage' ? CIRCUIT_EVENT.salvageCost : service?.cost;
      const label = choice.serviceId === 'armory' ? 'Bench stop' : choice.label;
      const detail = price ? price + ' Scrap' : choice.kind === 'route' && !choice.node ? circuitArenaLine(choice.arenaId) : '';
      return this._action('route', label, detail, () =>
        this._emitIntentAndRefresh(this._ctx, 'run:draftPickRequested', { offerId: choice.id }));
    });
    const box = offers.find(o => o.service === 'mystery' && !o.purchased);
    if (box) this._rows.appendChild(this._action('box', box.name, price(box), buy(box)));
    const ships = offers.filter(o => o.kind === 'hull');
    const ship = this._picker('ship', 'Ship', ships, ships.find(o => o._flying), o => {
      const detail = o._flying ? 'Flying' : o._locked ? o._earnText : o._cargoBlocked ? 'Hold too small'
        : Number.isInteger(o._ownedIndex) ? 'Yours' : price(o);
      return this._action('ship', o.name, detail, buy(o));
    });
    const poster = hullPosterUrl(ship?.defId || activeLoadout(this._ctx).hullId, 'top');
    this._ship.hidden = !poster;
    if (poster && this._ship.src !== poster) this._ship.src = poster;
    const patch = offers.find(o => o.service === 'hull_patch' && o._patchRestored > 0 && !o.purchased);
    if (patch) {
      const button = this._action('patch', 'Patch hull', `+${patch._patchRestored} · ${price(patch)}`, buy(patch));
      button.classList.add('bench-patch');
      this._rows.appendChild(button);
    }
    const stores = offers.filter(o => ['payload', 'callin', 'ordnance'].includes(o.service));
    this._picker('stores', 'Stores', stores, stores.find(o => o.available), o => {
      const held = o._callinHeld ?? o._payloadHeld ?? o._serviceCharges;
      const cost = o.purchased ? 'Loaded' : o._payloadBlocked || (o.available || o.price > this._ctx.state.run.credits ? price(o) : o.unavailableReason);
      return this._action('stores', o.name, `${held} held · ${cost}`, buy(o));
    });
  },

  _mounts(rows) {
    const slots = rows.map(row => ({ ...row, id: row.slotIndex }));
    const mount = this._picker('mount', 'Mount', slots, slots.find(r => r.defId), row =>
      this._action('mount', slotLabel(row, row.slotIndex), row.name || row.intrinsicName || 'Empty',
        () => this._controls.find(b => b.dataset.control === 'part')?.focus()));
    if (!mount) return;
    const { slotIndex, spares, defId } = mount;
    const control = this._controls.find(b => b.dataset.control === 'mount');
    if (control) {
      const lines = refitRowLines(mount);
      control.title = lines.description || lines.value;
      const valueEl = control.lastElementChild;
      if (valueEl && lines.valueRef) decorateEntityNode(valueEl, lines.valueRef);
    }
    this._mountIndex = slotIndex;
    const parts = defId ? [mount] : spares.map(s => ({ ...s, id: s.instanceId }));
    const part = this._picker('part', defId ? 'Fitted' : 'Spares', parts, null, item =>
      this._action('part', defId ? 'Strip' : 'Fit', item.name, () => {
        this._emitIntentAndRefresh(this._ctx, defId ? 'run:refitStripRequested' : 'run:refitFitRequested',
          defId ? { slotIndex } : { slotIndex, instanceId: item.instanceId });
      }));
    const resale = part && !part.startingEquipment && swarmSellPrice(part.defId);
    if (resale > 0 && this._ctx.state.run.ruleset === 'swarm') {
      const sell = this._action('sell', 'Sell', resale + ' Scrap', () =>
        this._emitIntentAndRefresh(this._ctx, 'run:refitSellRequested', defId ? { slotIndex } : { instanceId: part.instanceId }));
      sell.classList.add('bench-sale');
      this._rows.appendChild(sell);
    }
  },

  refresh(ctx) {
    if (!this._rows) return;
    if (arguments[1]?.periodic) {
      if (this._doorShowing) this._syncDoor(this._ctx.state.run);
      return;
    }
    this._ctx = ctx || this._ctx;
    const owner = draftOwner(this._ctx);
    const generation = owner?.preparationGeneration?.();
    if (this._generation !== generation) {
      this._selection = {};
      if (this._pendingRefit?.generation !== generation) this._pendingRefit = null;
      this._generation = generation;
    }
    const run = this._ctx.state.run;
    this._syncFoot(this._ctx);
    if (this._door) this._syncDoor(run);
    if (this._doorShowing) return;
    this._wallet.textContent = run.ruleset === 'swarm' ? `${run.credits.toLocaleString('en-US')} Scrap` : '';
    const focused = document.activeElement?.dataset?.control;
    this._controls = [];
    this._rows.textContent = '';
    this._rows.setAttribute('aria-busy', String(!!this._pendingRefit));
    this._shop(run.phase === 'refit' ? owner?.currentOffers?.() || [] : []);
    this._mounts(owner ? owner.refitRows() : []);
    this._note.textContent = this._pendingRefit?.line || (owner && owner.lastNotice()) || '';
    if (focused) {
      const fallback = focused === 'route' && !this._done.hidden ? this._done : this._controls[0];
      (this._controls.find(b => b.dataset.control === focused) || fallback || this._done).focus();
    }
  },
};
