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
import { handlingRawFor, shipStatDef, shipStatSheet, statScoreFor, statTenthsFor } from '../ship/shipStats.js';
import { shipSheetHtml, ensureShipSheetStyles } from '../ship/shipSheet.js';
import { traitPreview, traitTagsText } from '../ship/traitTags.js';
import {
  bankableRunCredits,
  canExtract,
  partialBankOffer,
  requestSurvivalExtraction,
  securedBountyOf,
} from '../../systems/survivalExtraction.js';
import { canContinueSurvivalEndless, continueSurvivalEndless } from '../../systems/survivalEndless.js';
import { planOrdinarySwarmRound } from '../../runtime/survivalRoundPlan.js';
import {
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
import { survivalRun } from '../../systems/survivalRun.js';
import { el, settle, cue, attachHoldVerb, card as kitCard, pill as kitPill } from '../kit/index.js';
import { crucibleFittingDescription } from '../crucibleCombatReadout.js';
import { decorateEntityNode, entityLabel } from '../entityResolver.js';
import { createStationRow } from '../orrery/stopDial.js';
import { svg, lightPath } from '../orrery/svg.js';
import { createHullSchematic } from '../orrery/hullSchematic.js';
import { hullPosterUrl } from '../hullPosters.js';
import { loadHullPosterManifest, markForSlot } from '../ship/hullPoster.js';
import { separateBeads } from '../ship/calloutLayout.js';
import { createSlotJig } from '../orrery/slotJig.js';
import { equipmentSvg } from '../orrery/equipmentGlyphs.js';
import { equipmentPlate } from '../orrery/armoryIllustrations.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { createVisualArmory } from '../orrery/crucibleArmory.js';
import { injectOrreryScreens } from '../orrery/screenLayouts.js';
import { injectCrucibleDoorLayouts } from '../orrery/crucible-doorLayouts.js';
import { injectCruciblePreparation } from '../orrery/cruciblePreparationLayouts.js';
import { injectCrucibleRefitLayouts } from '../orrery/crucible-refitLayouts.js';
import { counted } from '../numberFormat.js';
import { requestUiFrame } from '../uiFrameClock.js';
import { powerKeyLabel } from '../powerRail.js';
import { binding as bindingCodes, formatBindingCode } from '../../data/inputBindingLabels.js';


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
  const borrow = offers.some(offer => offer.borrowAvailable);
  const canChooseStarter = offers.some(offer => offer.startingEquipment && offer.available);
  const credits = ctx.state.run.credits;
  // Swarm has one money word (04_SWARM.md §5): Scrap — on every Bench visit, not only the
  // zero-Scrap opening. Non-swarm Rearm keeps credits.
  const currency = ctx.state.run.ruleset === 'swarm' ? 'Scrap' : 'cr';
  const available = canChooseStarter ? 'One free starting gun available' : borrow ? 'Free gun loan available'
    : starterOnly ? '' : Number.isFinite(price) ? `Guns from ${price} Scrap` : 'No gun within budget';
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
    : Array.isArray(offer.consumes) && offer.consumes.length
      ? `Uses up ${offer.consumes.map(fittingName).join(' + ')}. Installs in slot ${offer.slotIndex + 1}.`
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

/**
 * Ring-free ship diagram for the Swarm Bench: the Cycles top-down hull picture with clickable
 * numbered pins placed at the hull's real projected sockets. Zero concentric circles or dials.
 */
function createBenchShipView({ host, stage, onPick }) {
  const doc = host && host.ownerDocument;
  if (!doc || typeof doc.createElement !== 'function') {
    return { update() {}, light() {}, dispose() {} };
  }
  const head = el('div', 'sf-bench__ship-head');
  const titleEl = el('span', 'sf-bench__ship-name', '');
  const countEl = el('span', 'sf-bench__ship-count', '');
  head.appendChild(titleEl);
  head.appendChild(countEl);

  const canvas = el('div', 'sf-bench__ship-canvas');
  const img = el('img', 'sf-bench__ship-img');
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.hidden = true;
  const pins = el('div', 'sf-bench__pins');
  pins.setAttribute('role', 'group');
  pins.setAttribute('aria-label', 'Ship slots');
  canvas.appendChild(img);
  canvas.appendChild(pins);
  host.appendChild(head);
  host.appendChild(canvas);

  let manifest = null;
  let currentHullId = null;
  let currentNodes = [];
  let litIndex = -1;
  let disposed = false;
  let pinButtons = [];
  let resizeObserver = null;

  const markSettled = () => {
    if (disposed || !host || !host.classList) return;
    host.classList.add('orr-hull--settled');
  };

  img.addEventListener('load', () => {
    if (disposed) return;
    img.hidden = false;
    placePins();
    markSettled();
  });
  img.addEventListener('error', () => {
    if (disposed) return;
    if (currentHullId && img.dataset.fallback !== '1') {
      const alt = hullPosterUrl(currentHullId, 'jig');
      if (alt && img.src !== alt) {
        img.dataset.fallback = '1';
        img.src = alt;
        return;
      }
    }
    img.hidden = true;
    markSettled();
  });
  loadHullPosterManifest().then((m) => {
    if (disposed) return;
    manifest = m;
    placePins();
    markSettled();
  });
  // The pins' spacing is measured in pixels, so it is laid out again when the picture is resized.
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => placePins());
    resizeObserver.observe(pins);
  }

  function slotPoints(hullId, nodes) {
    const entry = manifest && manifest.hulls && manifest.hulls[hullId] && manifest.hulls[hullId].top;
    const marks = entry && entry.marks ? entry.marks : null;
    // One step is a lit pin (24px scaled 1.14) plus a 4px gap, as a share of the square pin box.
    const step = ((28 + 4) / (pins.clientHeight || 343)) * 100;
    const seen = new Map();
    // Each slot's own socket, unspread (count 1): a socket that several slots share is found below.
    const sockets = nodes.map((n) => {
      const ord = seen.get(n.slotType) || 0;
      seen.set(n.slotType, ord + 1);
      return marks ? markForSlot(marks, n.slotType, ord, 1) : null;
    });
    const sharing = new Map();
    sockets.forEach((uv, i) => {
      if (!uv) return;
      const key = `${uv[0]},${uv[1]}`;
      if (!sharing.has(key)) sharing.set(key, []);
      sharing.get(key).push(i);
    });
    const raw = nodes.map((n, i) => {
      const uv = sockets[i];
      if (uv) {
        const x = uv[0] * 100;
        let y = uv[1] * 100;
        // Slots that share one socket (the Hornet's three nose guns, its two dorsal utilities) run
        // down the hull's centreline from it, one pin under the next, instead of fanning sideways
        // off a nose only a pin wide. A stack that would run past the bottom edge starts higher.
        const group = sharing.get(`${uv[0]},${uv[1]}`);
        if (group.length > 1) {
          const top = Math.max(12, Math.min(y, 88 - (group.length - 1) * step));
          y = top + group.indexOf(i) * step;
        }
        return { x, y };
      }
      const col = i % 2 === 0 ? 30 : 70;
      const row = 20 + Math.floor(i / 2) * (60 / Math.max(1, Math.ceil(nodes.length / 2) - 1));
      return { x: col, y: Math.min(84, row) };
    });
    // The least gap between any two pins is one step, so a stack is never pushed further apart.
    const separated = separateBeads(raw, step - 0.01);
    return separated.map((p) => ({
      x: Math.max(12, Math.min(88, p.x)),
      y: Math.max(12, Math.min(88, p.y)),
    }));
  }

  function placePins() {
    if (disposed) return;
    pins.innerHTML = '';
    pinButtons = [];
    if (!currentNodes.length) return;
    const pts = slotPoints(currentHullId, currentNodes);
    currentNodes.forEach((node, i) => {
      const b = el('button', `sf-bench__pin is-${node.state}${i === litIndex ? ' is-lit' : ''}`, String(i + 1));
      b.type = 'button';
      b.style.left = `${pts[i].x.toFixed(1)}%`;
      b.style.top = `${pts[i].y.toFixed(1)}%`;
      b.dataset.slotIndex = String(i);
      b.setAttribute('aria-pressed', String(i === litIndex));
      b.setAttribute('aria-label', node.ariaLabel || `Slot ${i + 1}`);
      b.title = node.ariaLabel || `Slot ${i + 1}`;
      b.addEventListener('click', () => {
        if (typeof onPick === 'function') onPick(i);
      });
      pins.appendChild(b);
      pinButtons.push(b);
    });
  }

  return {
    update({ hullId, hullName, nodes, lit }) {
      if (disposed) return;
      currentNodes = Array.isArray(nodes) ? nodes : [];
      litIndex = Number.isInteger(lit) ? lit : -1;
      const fitted = currentNodes.filter((n) => n.state === 'fitted').length;
      titleEl.textContent = hullName || 'Ship';
      countEl.textContent = currentNodes.length ? 'Select a slot' : '';
      if (hullId !== currentHullId) {
        currentHullId = hullId || null;
        img.dataset.fallback = '0';
        const url = currentHullId ? (hullPosterUrl(currentHullId, 'top') || hullPosterUrl(currentHullId, 'jig')) : null;
        if (url) {
          img.hidden = false;
          img.src = url;
        } else {
          img.hidden = true;
        }
      }
      placePins();
      if (typeof requestAnimationFrame === 'function') requestUiFrame(markSettled);
      else markSettled();
    },
    light(index) {
      litIndex = Number.isInteger(index) ? index : -1;
      pinButtons.forEach((b, i) => {
        const on = i === litIndex;
        b.classList.toggle('is-lit', on);
        b.setAttribute('aria-pressed', String(on));
      });
    },
    dispose() {
      disposed = true;
      pinButtons = [];
      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
    },
  };
}

/**
 * INF-036 drawn: two short scales under a hardpoint's weapon spares -- sustained fire and shove --
 * one tick per spare, the chosen one lit and read out. Null where fewer than two spares carry both
 * figures, and where there is no SVG (node tests); the sentence stays for the ear either way.
 */
function spareScales(spares) {
  if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') return null;
  const entries = (Array.isArray(spares) ? spares : []).map((spare) => {
    const def = spare && WEAPON_DEF_BY_ID.get(spare.defId);
    return { id: String(spare && spare.instanceId), dps: finiteNum(def && def.dps), impulse: finiteNum(def && def.impulsePerHit) };
  }).filter((e) => e.dps != null && e.impulse != null);
  if (entries.length < 2) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const node = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const W = 300; const x0 = 62; const x1 = 222;
  const root = node('svg', { viewBox: `0 0 ${W} 58`, width: W, height: 58, class: 'orr-svg orr-hp__scales', 'aria-hidden': 'true' });
  const readouts = [];
  const ticks = [];
  [['dps', 'Fire', 17], ['impulse', 'Impact', 45]].forEach(([key, word, y]) => {
    const max = Math.max(...entries.map((e) => e[key])) || 1;
    const label = node('text', { x: 0, y: y + 4, class: 'orr-hp__scale-word' });
    label.textContent = word.toUpperCase();
    root.appendChild(label);
    // the track from zero to the best spare on this axis, its best figure at the end
    root.appendChild(node('path', { d: `M ${x0} ${y} L ${x1} ${y}`, class: 'orr-hp__track' }));
    root.appendChild(node('path', { d: `M ${x0} ${y - 4} L ${x0} ${y + 4}`, class: 'orr-hp__track-end' }));
    const top = node('text', { x: x1, y: y - 7, class: 'orr-hp__scale-max', 'text-anchor': 'end' });
    top.textContent = shortNum(max);
    root.appendChild(top);
    for (const e of entries) {
      const x = x0 + ((x1 - x0) * e[key]) / max;
      const tick = node('path', { d: `M ${x.toFixed(1)} ${y - 5} L ${x.toFixed(1)} ${y + 5}`, class: 'orr-hp__tick', 'data-id': e.id });
      ticks.push(tick);
      root.appendChild(tick);
    }
    const readout = node('text', { x: x1 + 12, y: y + 5, class: 'orr-hp__scale-val' });
    const delta = node('tspan', { class: 'orr-hp__scale-delta', dx: 6 });
    readouts.push([readout, delta, key]);
    root.appendChild(readout);
  });
  return {
    el: root,
    update(chosenId) {
      const chosen = entries.find((e) => e.id === String(chosenId)) || entries[0];
      for (const t of ticks) {
        const on = t.getAttribute('data-id') === chosen.id;
        t.classList.toggle('is-chosen', on);
        // the chosen mark stands taller than the rest
        const d = t.getAttribute('d').split(' ');
        const y = (Number(d[2]) + Number(d[5])) / 2;
        t.setAttribute('d', `M ${d[1]} ${y - (on ? 7 : 5)} L ${d[4]} ${y + (on ? 7 : 5)}`);
      }
      for (const [readout, delta, key] of readouts) {
        const best = Math.max(...entries.filter((e) => e !== chosen).map((e) => e[key]));
        const diff = chosen[key] - best;
        readout.textContent = shortNum(chosen[key]);
        delta.textContent = diff === 0 ? '' : `${diff > 0 ? '+' : '−'}${shortNum(Math.abs(diff))}`;
        readout.appendChild(delta);
      }
    },
  };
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
  // Swarm counts rounds everywhere else on screen (the armory, the launch key, the results hero).
  const unit = run.ruleset === 'swarm' ? 'round' : 'wave';
  const banked = securedBountyOf(run);
  // Swarm's Bench speaks in rounds and Scrap only (04_SWARM.md section 5, R18): no points,
  // salvage, hangar bounty or campaign-credit ledger words. A cash-out window only opens on a
  // cleared boss round, so the whole purse banks — the preview names what lands in the hangar.
  if (run.ruleset === 'swarm') {
    const payout = banked + salvage;
    return {
      secured: `Ends the run at round ${wave} and banks ${payout} Scrap.`,
      risk: `Fly on to round ${wave + 1}. Death ends the run where it falls.`,
      amounts: banked > 0 ? `${banked} Scrap is already safe.` : '',
    };
  }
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
 * that did launch wave 31 sounded like its twin. The destination is asked of survivalRun itself,
 * so these words and the phase machine cannot disagree.
 *
 * On that last wave Extract is withdrawn: it would end the same run as "extracted", which is the
 * win with a worse name. Extraction stays legal on the bus; it is just not offered as a third way
 * to stop. Continue is only ever offered where canContinueSurvivalEndless allows it.
 */
export function refitFootLines(run, { holdKey = '' } = {}) {
  const r = run && typeof run === 'object' && !Array.isArray(run) ? run : {};
  const wave = Number.isInteger(r.wave) && r.wave > 0 ? r.wave : 0;
  if (r.phase === 'draft') {
    // The swarm armory's "Rearrange loadout" opened this screen over the open draft.
    return {
      primary: 'Back to armory', primaryNote: '', finishes: false,
      cont: '', contNote: '', extract: '', extractNote: '', bank: '', bankNote: '',
    };
  }
  let finishes = false;
  try { finishes = r.phase === 'refit' && survivalRun._isLastWave(r) === true; } catch { finishes = false; }
  const swarm = r.ruleset === 'swarm';
  const unit = swarm ? 'round' : 'wave';
  const extractOk = !finishes && canExtract(r);
  const contOk = canContinueSurvivalEndless({ run: r });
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
    cont: contOk ? 'Keep going — endless waves' : '',
    contNote: contOk
      ? `Wave ${wave + 1} and on, with no finish line. Death ends the run where it falls.`
      : '',
    // The key is named in the words ('Hold F to cash out'), read from the live binding by the caller.
    extract: !extractOk ? ''
      : holdKey ? (swarm ? `Hold ${holdKey} to cash out` : `Hold ${holdKey} to extract`)
        : (swarm ? 'Cash out' : 'Extract'),
    extractNote: preview ? `${preview.secured}${preview.amounts ? ` ${preview.amounts}` : ''}` : '',
    bank: offer ? (swarm ? `Bank ${offer.amount} Scrap, keep flying` : `Bank ${offer.amount} cr, keep flying`) : '',
    bankNote: !offer ? ''
      : swarm ? `${offer.amount} Scrap is safe even if you die. ${offer.remaining} Scrap stays in your purse.`
        : `${offer.amount} cr is secured for the hangar when this run ends. `
          + `${offer.remaining} cr stays in the purse for the shop. Defeat banks half of the remaining earned credits.`,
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
  if (next.course?.question) bits.push(next.course.question);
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
function holdClockNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * D30 hold grammar for a word that ends a run. `attachHoldVerb` owns the timer and the filling
 * ring; this binder owns the gesture around it:
 *  - pointer and Enter/Space presses feed the hold; only a completed hold reaches its onFire;
 *  - the click a real press produces on release is swallowed, so one press cannot fire twice;
 *  - a click with no press behind it — pad A on the focused word, assistive tech, a script — is a
 *    zero-length hold: the ring shows the gesture and lets go, and nothing commits.
 * Exported for the focused test; the refit's Extract word binds through bindRefitExtractWord
 * below, and its done word through the screen's _bindDoneWord.
 */
export function bindHoldActivation(node, { hold, now = holdClockNow, enabled } = {}) {
  if (!node || typeof node.addEventListener !== 'function') return { dispose() {} };
  // An optional live predicate (default: always on). While it returns false the binder is fully
  // inert — no feed, no click swallow, no key prevention — so a word that is only sometimes a
  // hold (the refit's done word: Launch mid-run, Take the win on the last wave) answers a tap
  // exactly as an unbound button would until the run makes it a hold.
  const isEnabled = () => {
    if (typeof enabled !== 'function') return true;
    try { return !!enabled(); } catch { return false; }
  };
  // A native click lands right after the release that produced it. Anything within this window is
  // that press's own activation, never a fresh one.
  const AFTER_PRESS_CLICK_MS = 700;
  let pressedAt = -1;
  let releasedAt = -1;

  const begin = () => {
    if (pressedAt >= 0) return;
    pressedAt = now();
    releasedAt = -1;
    if (hold) hold.feed(true);
  };
  const end = (cancelled = false) => {
    if (pressedAt < 0) return;
    const heldForSec = Math.max(0, (now() - pressedAt) / 1000);
    pressedAt = -1;
    releasedAt = now();
    if (!hold) return;
    // The verb's own rAF clock may already have fired at the threshold; its one-shot latch makes
    // this release feed a no-op, so a completed hold can never fire twice.
    if (!cancelled) hold.feed(true, heldForSec);
    hold.feed(false);
  };
  // A gesture that began while enabled but ends while disabled must not complete: drop the local
  // press stamp and disarm the ring (feed(false) only — never a completion), then go inert.
  const abandon = () => {
    const wasPressed = pressedAt >= 0;
    pressedAt = -1;
    releasedAt = -1;
    if (wasPressed && hold) hold.feed(false);
  };
  const onPointerDown = (event) => {
    if (!isEnabled()) return;
    if (event && event.button != null && event.button !== 0) return;
    begin();
  };
  const onPointerUp = (event) => {
    if (!isEnabled()) { abandon(); return; }
    if (event && event.button != null && event.button !== 0) return;
    end(false);
  };
  const onPointerCancel = () => {
    if (!isEnabled()) { abandon(); return; }
    end(true);
  };
  const onKeyDown = (event) => {
    const key = event && event.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    if (!isEnabled()) return;
    // The word is its own hold: stop the native click Enter/Space would fire, so the gesture cannot
    // also read as a tap. The screen's root Enter/Space handlers ignore a prevented key.
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    if (event.repeat) return;
    begin();
  };
  const onKeyUp = (event) => {
    const key = event && event.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    if (!isEnabled()) { abandon(); return; }
    if (typeof event.preventDefault === 'function') event.preventDefault();
    end(false);
  };
  const onClick = (event) => {
    if (!isEnabled()) return;
    // The press is still down, or just ended: this click is that press's own activation, already
    // fed. Swallow it rather than counting the same gesture twice.
    if (pressedAt >= 0 || (releasedAt >= 0 && now() - releasedAt < AFTER_PRESS_CLICK_MS)) {
      releasedAt = -1;
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return;
    }
    // No press behind it: pad A on the focused word, assistive tech, a script. Run a zero-length
    // hold so the ring shows the gesture and lets go, and the run is untouched.
    if (hold) { hold.feed(true); hold.feed(false); }
  };
  const onBlur = () => {
    if (!isEnabled()) { abandon(); return; }
    end(true);
  };

  node.addEventListener('pointerdown', onPointerDown);
  node.addEventListener('pointerup', onPointerUp);
  node.addEventListener('pointercancel', onPointerCancel);
  node.addEventListener('keydown', onKeyDown);
  node.addEventListener('keyup', onKeyUp);
  node.addEventListener('click', onClick);
  node.addEventListener('blur', onBlur);
  // A press dragged off the word still ends when the pointer is released anywhere; without this the
  // rAF timer would keep filling and could commit from a gesture the player walked away from.
  const view = node.ownerDocument && node.ownerDocument.defaultView;
  if (view && typeof view.addEventListener === 'function') {
    view.addEventListener('pointerup', onPointerUp);
    view.addEventListener('pointercancel', onPointerCancel);
    view.addEventListener('blur', onBlur);
  }
  return {
    dispose() {
      if (typeof node.removeEventListener !== 'function') return;
      node.removeEventListener('pointerdown', onPointerDown);
      node.removeEventListener('pointerup', onPointerUp);
      node.removeEventListener('pointercancel', onPointerCancel);
      node.removeEventListener('keydown', onKeyDown);
      node.removeEventListener('keyup', onKeyUp);
      node.removeEventListener('click', onClick);
      node.removeEventListener('blur', onBlur);
      if (view && typeof view.removeEventListener === 'function') {
        view.removeEventListener('pointerup', onPointerUp);
        view.removeEventListener('pointercancel', onPointerCancel);
        view.removeEventListener('blur', onBlur);
      }
    },
  };
}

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
    const index = '123'.indexOf(ev.key);
    if (index < 0) return false;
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
      this._paintReading(context, this._offersById?.get(this._reading?.offerId), true);
      return;
    }
    const rootEl = this._root;
    const cards = this._cards;
    if (!context || !rootEl || !cards) return;
    this._ctx = context;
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
    const openingLoan = shop && wave === 0 && offers.some(offer => offer.borrowAvailable);
    const openingChoice = shop && wave === 0 && offers.some(offer => offer.startingEquipment && offer.available);
    const startingGun = starterOnly ? runNow.modifiers?.find?.(row => row?.startingEquipment === true) : null;
    const loadoutRows = shop ? owner?.refitRows?.() || [] : [];
    if (shop && wave === 0 && (starterViewChanged || this._browseWave !== wave || this._browseGeneration !== generation)) {
      this._browse = true;
      this._category = openingChoice || openingLoan ? 'Weapons' : 'All';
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
      : openingLoan ? 'Borrow one gun for round 1 at no cost. The loan ends when you return to buy equipment.'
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
      const first = keep || visible.find(offer => offer.available || offer.borrowAvailable) || visible[0];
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
      && r.price === offer.price && r.borrowAvailable === offer.borrowAvailable
      && r.purchaseStatus === offer.purchaseStatus && r.starterOnly === this._starterOnly
      && r.receiptKey === receiptKey && r.armed === armed) return;
    r.offerId = offer.id;
    r.fitKey = fitKey;
    r.credits = context.state?.run?.credits;
    r.price = offer.price;
    r.quoteKey = quoteKey;
    r.borrowAvailable = offer.borrowAvailable;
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
      demo.textContent = offer.demoed ? 'On trial' : offer.borrowAvailable ? 'Borrow for round 1' : 'Demo — fly it one round';
      demo.disabled = offer.demoed === true;
      demo.addEventListener('click', () => {
        if (offer.borrowAvailable && !draftOwner(context)?.currentOffers?.().some(item => item.id === offer.id && item.borrowAvailable)) {
          this.refresh(context);
          return;
        }
        this._emitIntentAndRefresh(context, 'run:draftPickRequested', { offerId: offer.id, demo: true });
      });
      (offer.borrowAvailable ? parts.borrow : parts.demo).appendChild(demo);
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
    card.classList.toggle('sf-cru-card--evo', offer.kind === 'evolution');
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
    root.classList.toggle('sf-cru-card--evo', offer.kind === 'evolution');
    root.type = 'button';
    root.dataset.offerId = offer.id;
    const thumb = itemThumbElement(offer, { size: 'hero', className: 'orr-rearm-card-thumb', showCrest: true }, doc) || equipmentSvg(offer);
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
    // S15: a synthesis is the room's only golden row — it consumed your build to exist.
    card.classList.toggle('sf-cru-card--evo', offer.kind === 'evolution');
    const visualShop = ctx.state?.run?.ruleset === 'swarm' && !!this._visualArmory;
    const doc = card.ownerDocument || globalThis.document;
    const thumb = itemThumbElement(offer, {
      size: visualShop ? 'lg' : 'hero',
      className: visualShop ? 'orr-armory-card-thumb' : 'orr-rearm-card-thumb',
      showCrest: true,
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
    this._pendingRefit = null;
    this._refitResultOff?.();
    // Keep the acknowledgement listener while another screen covers the refit. Its normal
    // visible-screen receipt subscription owns repainting after the read model has landed.
    this._refitResultOff = ctx.bus.on('run:refitChanged', (receipt) => {
      if (receipt?.requestId === this._pendingRefit?.requestId) this._pendingRefit = null;
    });
    rootEl.innerHTML = '';
    this._spareChoice = new Map(); // INF-060: chosen spare per hardpoint, kept across refreshes.
    rootEl.classList.add('k-screen', 'k-screen--stage', 'sf-crucible', 'sf-crucible-refit');
    injectOrreryScreens();
    injectCruciblePreparation();
    injectCrucibleRefitLayouts(rootEl.ownerDocument || document);
    rootEl.classList.add('orr-crucible');
    rootEl.dataset.kReady = '0';
    rootEl.dataset.stamp = 'SWARM / REFIT';
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-labelledby', 'sf-crucible-refit-title');

    const title = el('header', 'k-title');
    const headRow = el('div', 'sf-bench__head-row');
    const headLeft = el('div', 'sf-bench__head-left');
    const kicker = el('p', 'sf-bench__kicker', '');
    headLeft.appendChild(kicker);
    this._benchKicker = kicker;
    const h = el('h1', 'k-display k-t-title', 'Refit');
    h.id = 'sf-crucible-refit-title';
    headLeft.appendChild(h);
    headRow.appendChild(headLeft);

    const headMeta = el('div', 'sf-bench__head-meta');
    const fitPill = el('p', 'sf-bench__pill sf-bench__pill--fit');
    const fitVal = el('span', 'sf-bench__pill-val', '');
    const fitLbl = el('span', 'sf-bench__pill-lbl', 'fitted');
    fitPill.append(fitVal, fitLbl);
    const walletPill = el('p', 'sf-bench__pill sf-bench__pill--wallet');
    const walletVal = el('span', 'sf-bench__pill-val', '');
    const walletLbl = el('span', 'sf-bench__pill-lbl', 'Scrap');
    walletPill.append(walletVal, walletLbl);
    headMeta.append(fitPill, walletPill);
    headRow.appendChild(headMeta);
    title.appendChild(headRow);
    this._benchFitVal = fitVal;
    this._benchWalletVal = walletVal;
    this._benchWalletPill = walletPill;

    title.appendChild(el('p', 'k-t-emph k-62 sf-cru-sub',
      'Strip a fitting, or choose any spare the run has earned and fit it.'));
    rootEl.appendChild(title);
    // The owner's word on a refused fit or strip, under the title where the eye starts.
    const note = el('p', 'k-sentence sf-cru-note', '');
    note.setAttribute('role', 'status');
    note.setAttribute('aria-live', 'polite');
    title.appendChild(note);
    this._note = note;
    // SWARM-04 §6.5 — the refit bench is the armory's zone boundary: the round after a
    // wave-10 refit opens the next zone, so the preview rides here too.
    const preview = el('p', 'k-sentence sf-cru-preview', '');
    preview.hidden = true;
    title.appendChild(preview);
    this._preview = preview;

    // .k-stage — one row per hardpoint: its name, what is fitted beneath, the spare words and the
    // verb. ORRERY §6: the rows are the labels of a hull on the jig — the run's ship in plan at the
    // centre, each hardpoint a node on its real socket, each label on a leader round the ship, and
    // the Hand on the rim at the hardpoint you are on (src/ui/orrery/hullSchematic.js). Where the
    // hull has no plan render the rows keep their column.
    const stage = el('section', 'k-stage k-stage--scroll sf-cru-stage orr-refit-stage');
    const rows = el('ul', 'k-rows sf-cru-rows');
    rows.style.setProperty('--k-row-cols', 'minmax(0, 1fr) auto');
    rows.setAttribute('aria-label', 'Loadout slots');
    stage.appendChild(rows);
    this._rows = rows;

    // Swarm Bench companion pane: the ship's top-down picture with clickable slot pins (no rings)
    // and the selected slot's plain comparison, spare picker, and single Sell action.
    const aside = el('aside', 'sf-bench__aside');
    aside.setAttribute('aria-label', 'Ship and selected slot');
    const shipCard = el('div', 'sf-bench__ship-card');
    const inspector = el('div', 'sf-bench__inspector');
    // TRAITS-UI-1: the ship's six traits sit with the ship picture, not in a corner of the slot
    // list. One compact sheet, painted over the current fit and ghosted with the selected slot's
    // change; the gear rows and their inspector carry the same move in words.
    const traits = el('div', 'sf-bench__traits');
    traits.setAttribute('aria-label', 'Ship traits');
    this._benchTraits = traits;
    aside.append(shipCard, inspector);
    stage.appendChild(aside);
    this._benchAside = aside;
    this._benchInspector = inspector;
    this._benchSell = null;
    this._benchSellFoot = null;
    this._benchData = [];
    this._benchShip = createBenchShipView({
      host: shipCard,
      stage,
      onPick: (index) => {
        this._selectBenchSlot(index, { focusRow: true });
      },
    });
    // The traits block belongs between the ship's name and its picture: the picture keeps the
    // room it had below, and the six readings read before the eye reaches the hull.
    if (typeof shipCard.insertBefore === 'function') {
      const canvas = typeof shipCard.querySelector === 'function' ? shipCard.querySelector('.sf-bench__ship-canvas') : null;
      shipCard.insertBefore(traits, canvas);
    }
    ensureShipSheetStyles(rootEl.ownerDocument || globalThis.document);

    rootEl.appendChild(stage);
    rootEl.classList.add('orr-refit');
    this._lit = null;
    this._jig = createHullSchematic({
      host: stage,
      avoid: () => [rootEl.querySelector('.k-title'), rootEl.querySelector('.k-foot')],
      // a node on the ship is a way to its hardpoint: focus moves to that label's choice
      onPick: (index) => {
        const row = rows.children[index];
        const target = row && (row.querySelector('[data-spare][aria-checked="true"]')
          || row.querySelector('.sf-cru-act:not([hidden]):not(:disabled)') || row.querySelector('button'));
        this._lit = index;
        if (this._jig) this._jig.light(index);
        if (target && typeof target.focus === 'function') target.focus();
      },
    });
    // The Hand follows the player: the hardpoint under the pointer or holding focus is lit.
    const lightRow = (event) => {
      const rowEl = event && event.target && event.target.closest ? event.target.closest('.sf-cru-row') : null;
      if (!rowEl) return;
      const index = [...rows.children].indexOf(rowEl);
      if (index < 0) return;
      if (this._isSwarmBench) {
        // On Swarm Bench, only focus/click selects a slot so moving the mouse toward the right-hand
        // inspector never accidentally switches slots on the way over.
        if (event.type === 'pointerover') return;
        // Focus only lights the row and its pin. Repainting the inspector on every Tab stop
        // changed which controls exist ahead of the walk (and relabelled Sell), so Shift+Tab met
        // different keys than Tab. A click, a row key or Right-arrow selects the slot for real.
        this._benchData.forEach((entry, i) => {
          if (entry.item && entry.item.classList) entry.item.classList.toggle('is-lit', i === index);
        });
        if (this._benchShip) this._benchShip.light(index);
        return;
      }
      if (!this._jig) return;
      if (event.type === 'pointerover' && typeof performance !== 'undefined'
        && performance.now() - this._jig.laidOutAt() < 420) return;
      this._lit = index;
      this._jig.light(index);
    };
    rows.addEventListener('focusin', lightRow);
    if (this._isSwarmBench) {
      // Capture: the slot is selected before the row key's own handler reads it.
      rows.addEventListener('click', (event) => {
        const rowEl = event.target && event.target.closest ? event.target.closest('.sf-cru-row') : null;
        const index = rowEl ? [...rows.children].indexOf(rowEl) : -1;
        if (index >= 0 && index !== this._lit) this._selectBenchSlot(index);
      }, true);
    }
    rows.addEventListener('pointerover', lightRow);

    this._ctx = ctx;
    this.refresh(ctx);

    const foot = el('footer', 'k-foot sf-cru-foot');
    const words = el('ul', 'k-words k-words--row');
    words.setAttribute('aria-label', 'Refit');
    // Each key carries its consequence in fine print beneath it (refitFootLines), so a stranger
    // reads what the key DOES, not three verbs that sound alike.
    const keyNote = (li) => {
      const line = el('p', 'k-t-fine sf-cru-fine sf-cru-keynote', '');
      li.appendChild(line);
      return line;
    };
    const done = addWord(words, word('Launch next block', 'k-word--emph k-word--primary'));
    // No click listener here: _bindDoneWord (below) registers the one gated commit door for this
    // word — instant while it reads Launch, a completed 0.6 s hold while it reads Take the win.
    this._done = done;
    this._doneNote = keyNote(done.parentElement);

    // KEEP GOING (PQ-133.10b): on the Gauntlet's last wave the close key ends the run as a win, so
    // the only way on to wave 31 is this one — it flips the ruleset to endless, then closes.
    {
      const cont = addWord(words, word('Keep going — endless waves', 'k-word--emph'));
      this._continue = cont;
      this._continueNote = keyNote(cont.parentElement);
      cont.addEventListener('click', () => {
        if (!continueSurvivalEndless(ctx.state)) {
          cue('deny');
          return;
        }
        cue('confirm');
        ctx.bus.emit('run:refitCloseRequested', {});
      });
    }

    // BANK HALF, KEEP FLYING — the window's middle seat, sat BETWEEN launch and the walk-away:
    // the foot escalates left to right, and Extract stays last so its hold cap keeps the tail
    // position it has always had. Unlike Extract this commits nothing about how the run ends:
    // half the purse becomes hangar bounty on the spot and the rest stays in the wallet for
    // the shop and the death law. A tap, not a hold — the pilot is buying certainty, not
    // ending a run — and the offer is simply not drawn when the purse cannot halve into a
    // whole credit.
    {
      const bank = addWord(words, word('Bank half, keep flying', 'k-word--emph'));
      this._bank = bank;
      bank.addEventListener('click', () => {
        if (!refitFootLines(ctx.state && ctx.state.run).bank) { cue('deny'); return; }
        cue('confirm');
        // The run stays benched here; the bank receipt refreshes this foot after the worker's
        // updated run snapshot lands. The helper also preserves one synchronous main-lane read.
        this._emitIntentAndRefresh(ctx, 'run:partialBankRequested', {});
      });
      this._bankNote = keyNote(bank.parentElement);
    }

    // WALK AWAY WITH IT (PQ-135). Extraction has existed since PQ-133.10b and was reachable only
    // from a bus event — "No UI", says its own header — so no player has ever been offered it.
    // An endless run needs it more than the arc ever did: without a voluntary end, the ONLY way a
    // swarm run finishes is dying, and a good run's reward for being good is a worse ending. This
    // is the one surface that is open at a ten-wave boundary, which is exactly the window
    // extraction is legal in, so the offer belongs here and nowhere else.
    {
      const out = addWord(words, word('Extract', 'k-word--emph'));
      this._extract = out;
      // INF-033: the settlement preview — what leaving secures and which amounts are run-only —
      // sits under the key it settles. The figures are live at refresh time, so a kill between
      // the preview and the press still settles exactly.
      const preview = keyNote(out.parentElement);
      preview.classList.add('sf-cru-extract');
      preview.setAttribute('role', 'status');
      this._extractPreview = preview;
    }
    foot.appendChild(words);
    rootEl.appendChild(foot);
    // D30: ending a run is a hold, not a tap — the win on the last wave (the done word) or the
    // extraction walk-away. Both words' presses are bound by bindHoldActivation (the done word
    // only while it finishes the run), so a bare click, tap, Enter or pad A only shows the filling
    // ring and never ends the run; a completed 0.6 s hold commits — the win through the done
    // word's gated click, the walk-away through requestSurvivalExtraction. The bound Line key
    // (refitEndHoldCodes, F by default) and pad X feed the same holds through _feedEndHold.
    this._bindDoneWord(ctx);
    this._bindExtractWord(ctx);
    this._syncFoot(ctx);

    // Same reasoning as the draft: the run is paused here, so Escape must mean something.
    rootEl.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        // R17: Esc never starts a round (or ends a run). It puts focus on the primary button.
        if (typeof done.focus === 'function') done.focus();
        return;
      }
      if (event.key === 'Enter') {
        const a = document.activeElement;
        const tag = a && a.tagName;
        if (!a || a === rootEl || (tag !== 'BUTTON' && tag !== 'SELECT' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'A')) {
          event.preventDefault();
          event.stopPropagation();
          if (refitFootLines(ctx.state && ctx.state.run).finishes) { cue('deny'); return; }
          done.click();
          return;
        }
      }
      // D30: Space taps Keep Going; F is the hold-to-fire "end the run". Neither steals a key a
      // focused control owns (buttons click on Space, selects keep their arrows), and both work
      // without walking focus to the footer, which is what the keys are for.
      if (event.key === ' ') {
        const a = document.activeElement;
        const tag = a && a.tagName;
        if (!a || (tag !== 'BUTTON' && tag !== 'SELECT' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'A')) {
          if (refitFootLines(ctx.state && ctx.state.run).cont && this._continue) {
            event.preventDefault();
            // Keep-going closes this screen synchronously; the same Space keydown must not
            // continue to the flight handler, where Space is the tether verb.
            event.stopPropagation();
            this._continue.click();
          }
        }
        return;
      }
      if (refitEndHoldCodes(ctx.state).includes(event.code)) {
        const a = document.activeElement;
        const tag = a && a.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') this._feedEndHold(true);
      }
      // B taps the window's middle seat where it is offered — same guard as F so a spare
      // <select> keeps its own keys.
      if (event.key === 'b' || event.key === 'B') {
        const a = document.activeElement;
        const tag = a && a.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && this._bank
          && refitFootLines(ctx.state && ctx.state.run).bank) {
          event.preventDefault();
          this._bank.click();
        }
      }
      // Left/Right walk the spare words of the focused hardpoint, choosing as they go.
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && document.activeElement
        && document.activeElement.dataset && document.activeElement.dataset.spare != null) {
        const group = [...document.activeElement.parentElement.querySelectorAll('[data-spare]')];
        const here = group.indexOf(document.activeElement);
        const next = group[(here + (event.key === 'ArrowRight' ? 1 : -1) + group.length) % group.length];
        if (next && next !== document.activeElement) {
          event.preventDefault();
          next.focus();
          next.click();
        }
        return;
      }
      // Swarm Bench: Right from a slot row crosses to that slot's inspector (its spare picker and
      // Sell key), Left from the inspector's Sell comes back to the row. Without this the inspector
      // is only reached by walking past every other row, and each row it crosses re-selects.
      if (this._isSwarmBench && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        const a = document.activeElement;
        const live = (node) => node && !node.disabled && !node.hidden && typeof node.focus === 'function';
        if (event.key === 'ArrowRight' && a && a.closest && a.closest('.sf-cru-row') && a.tagName !== 'SELECT') {
          const rowEl = a.closest('.sf-cru-row');
          const rowIndex = [...rows.children].indexOf(rowEl);
          if (rowIndex >= 0 && rowIndex !== this._lit) this._selectBenchSlot(rowIndex);
          const inspector = this._benchInspector;
          const target = inspector && [...inspector.querySelectorAll('[data-spare][aria-checked="true"], .sf-bench__sell, button')].find(live);
          if (target) { event.preventDefault(); target.focus(); return; }
        } else if (event.key === 'ArrowLeft' && a && a.closest && a.closest('.sf-bench__inspector')) {
          const entry = this._benchData && this._benchData[this._lit];
          const item = entry && entry.item;
          const back = item && [...item.querySelectorAll('.sf-cru-act, button')].find(live);
          if (back) { event.preventDefault(); back.focus(); return; }
        }
      }
      // INF-060 keyboard parity with the pad's spatial nav: Up/Down walk the hardpoint rows.
      // A focused select keeps its native arrows (they change the spare), so the walk only
      // claims the key on buttons.
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const active = document.activeElement;
        if (!active || active.tagName === 'SELECT') return;
        const walkable = [...rootEl.querySelectorAll('.sf-cru-row button, .sf-cru-row select, .sf-bench__inspector button, .k-foot .k-word')]
          .filter((el) => !el.disabled && !el.hidden && typeof el.focus === 'function');
        const here = walkable.indexOf(active);
        if (here < 0 || walkable.length === 0) return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = walkable[(here + step + walkable.length) % walkable.length];
        next.focus();
        if (typeof next.scrollIntoView === 'function') next.scrollIntoView({ block: 'nearest' });
      }
    });
    rootEl.addEventListener('keyup', (event) => {
      if (refitEndHoldCodes(ctx.state).includes(event.code)) this._feedEndHold(false);
    });
    // Scroll-to-focused: a pad move (the shared gamepad layer moves DOM focus) or a keyboard walk
    // to a hardpoint below the fold must bring the row into the scroll column.
    this._stageEl = rootEl.querySelector('.sf-cru-stage');
    if (this._stageEl) {
      this._stageEl.addEventListener('focusin', (event) => {
        const t = event && event.target;
        if (t && typeof t.scrollIntoView === 'function') t.scrollIntoView({ block: 'nearest' });
      });
    }
    // r2 dressing the jig cannot do itself: empty leaders dash, nose numerals part, and the
    // fitted count reads inline when the dial drops its arc. The jig rebuilds its layer on every
    // relayout, so an observer re-applies after each build; it writes attributes only, never
    // classes, so it cannot retrigger itself. (The first refresh already ran above and filed the
    // states — only initialize here, never reset.)
    if (!Array.isArray(this._jigStates)) this._jigStates = [];
    this._fitCount = el('p', 'orr-hull-fitcount', '');
    this._fitCount.hidden = true;
    if (this._stageEl) this._stageEl.appendChild(this._fitCount);
    this._hullWatch = null;
    if (typeof MutationObserver === 'function' && this._stageEl
      && typeof this._stageEl.querySelectorAll === 'function') {
      this._hullWatch = new MutationObserver((mutations) => {
        if (mutations && mutations.every((m) => m.target === this._fitCount || m.target?.parentElement === this._fitCount)) return;
        this._dressHull();
      });
      this._hullWatch.observe(this._stageEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }
    this._dressHull();

    this._regions = { title: h, stage, foot };
    rootEl.dataset.kReady = '1';
    // Focus starts where the Hand is -- on the lit hardpoint's choice -- so the screen has one
    // amber, not the Hand on the ship and a lit key in the corner. Escape still launches.
    const litRow = Number.isInteger(this._lit) ? rows.children[this._lit] : null;
    const start = (litRow && (litRow.querySelector('[data-spare][aria-checked="true"]')
      || litRow.querySelector('.sf-cru-act:not([hidden]):not(:disabled)'))) || done;
    if (start && typeof start.focus === 'function') {
      try { start.focus(); } catch { /* focus is best-effort */ }
    }
  },

  onShow(ctx) {
    if (ctx) this._ctx = ctx;
    bindScreenResultRefresh(this, this._ctx, REFIT_RESULT_REFRESH_EVENTS);
    // A worker receipt may have landed while this modal was hidden and unsubscribed. Re-read
    // the canonical snapshot on every reopen rather than waiting for the next event edge.
    if (this._ctx) this.refresh(this._ctx);
    const r = this._regions;
    if (!r || !canAnimate()) return;
    cue('open');
    try {
      settle(r.stage, { from: 'left', delay: 60, state: 'crucibleRefit:open' });
      settle(r.foot, { from: 'bottom', delay: 120, state: 'crucibleRefit:open' });
    } catch { /* motion is cosmetic */ }
  },

  onHide() {
    this._feedEndHold(false);
    unbindScreenResultRefresh(this);
    if (canAnimate()) cue('close');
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
      const context = this._ctx || ctx;
      const run = context && context.state ? context.state.run : null;
      const bus = context && context.bus;
      if (!bus || typeof bus.emit !== 'function') return;
      if (run && run.phase === 'draft') { bus.emit('ui:popScreen', {}); return; }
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
    if (this._extractHold) this._extractHold.feed(held && !lines.finishes && !!lines.extract, heldForSec);
  },

  /** D30 pad verbs (the shared layer feeds raw X/Y here per frame while this modal owns
   *  input): Y taps Keep Going, X holds to end the run — same grammar as Space/F. */
  onPadButton(name, st, ctx) {
    if (ctx && ctx.state) this._ctx = ctx;
    if (name === 'y') {
      if (st && st.pressed && this._continue
        && refitFootLines(this._ctx && this._ctx.state && this._ctx.state.run).cont) {
        cue('confirm');
        this._continue.click();
      }
      return;
    }
    if (name === 'x') this._feedEndHold(!!(st && st.held), st && st.heldFor);
  },

  dispose() {
    unbindScreenResultRefresh(this);
    this._refitResultOff?.();
    this._refitResultOff = null;
    this._pendingRefit = null;
    if (this._jig) this._jig.dispose();
    this._jig = null;
    if (this._benchShip) this._benchShip.dispose();
    this._benchShip = null;
    this._benchData = [];
    if (this._hullWatch) { this._hullWatch.disconnect(); this._hullWatch = null; }
    if (this._doneHold) { this._doneHold.dispose(); this._doneHold = null; }
    if (this._doneActivation) { this._doneActivation.dispose(); this._doneActivation = null; }
    if (this._doneClickHandler && this._done && typeof this._done.removeEventListener === 'function') {
      this._done.removeEventListener('click', this._doneClickHandler);
    }
    this._doneClickHandler = null;
    this._doneHoldFired = false;
    if (this._extractHold) { this._extractHold.dispose(); this._extractHold = null; }
    if (this._extractActivation) { this._extractActivation.dispose(); this._extractActivation = null; }
    this._preview = null;
  },

  /** The three keys, their words and their fine print, for the run as it stands now. */
  _syncFoot(context) {
    const run = context && context.state ? context.state.run : null;
    const holdKey = refitEndHoldKey(context && context.state);
    const lines = refitFootLines(run, { holdKey });
    const holdCap = holdKey ? `Hold ${holdKey}` : 'Hold X';
    const holdShortcut = holdKey ? holdKey.toLowerCase() : '';
    const setNote = (node, text) => {
      if (!node) return;
      if (node.textContent !== text) node.textContent = text;
      node.hidden = !text;
    };
    // D30 caps: the launch key answers to Escape, endless-continue to Space / pad Y, and the
    // run-ending word (the win or the walk-away) to a 0.6 s hold of F / pad X — the ring on the
    // word is the hold's progress, so the cap is what fires it, not a tooltip.
    setKeyLabel(this._done, lines.primary,
      lines.finishes ? holdCap : 'Enter', lines.finishes ? holdShortcut : 'Enter');
    if (this._done) {
      this._done.disabled = false;
      this._done.setAttribute('aria-disabled', 'false');
    }
    // The run-ending commit takes the Lamp; every other key rests in bone. (The first refresh
    // runs before the foot exists, like every other word here.)
    if (this._done) this._done.classList.toggle('is-lamp', !!lines.finishes);
    setNote(this._doneNote, lines.primaryNote);
    if (this._done && this._done.title !== lines.primaryNote) this._done.title = lines.primaryNote;
    if (this._done && this._done.dataset) {
      if (lines.finishes) this._done.dataset.hold = '1'; else delete this._done.dataset.hold;
    }

    setWordShown(this._continue, !!lines.cont);
    if (this._continue && lines.cont) setKeyLabel(this._continue, lines.cont, 'Space·Y', 'Space');
    setNote(this._continueNote, lines.contNote);

    setWordShown(this._extract, !!lines.extract);
    // The words already name the key ('Hold F to cash out'); no second cap repeats it.
    if (this._extract && lines.extract) setKeyLabel(this._extract, lines.extract, holdKey ? '' : 'Hold X', holdShortcut);
    if (this._extract && this._extract.dataset) {
      if (lines.extract) this._extract.dataset.hold = '1'; else delete this._extract.dataset.hold;
    }
    setNote(this._extractPreview, lines.extractNote);
    // The button's description carries the same settlement, so the offer reads whole to AT.
    if (this._extract && this._extract.title !== lines.extractNote) this._extract.title = lines.extractNote;

    setWordShown(this._bank, !!lines.bank);
    if (this._bank && lines.bank) setKeyLabel(this._bank, lines.bank, 'B', 'b');
    setNote(this._bankNote, lines.bankNote);
    if (this._bank && this._bank.title !== lines.bankNote) this._bank.title = lines.bankNote;
  },

  _paintNextPreview(run, nextWave) {
    return paintSwarmPreview(this._preview, run, nextWave);
  },

  _emitIntentAndRefresh(context, event, payload) {
    const line = REFIT_PENDING_LINES[event];
    if (!line) return emitIntentAndRefresh(this, context, event, payload);
    if (this._pendingRefit) return;
    const requestId = `crucible-refit:${++refitRequestSequence}`;
    this._pendingRefit = { requestId, line,
      generation: draftOwner(context)?.preparationGeneration?.() };
    emitIntentAndRefresh(this, context, event, { ...payload, requestId });
  },

  refresh(ctx) {
    // Same guard as the draft: the shell's ~3 Hz periodic refresh(ctx, { periodic: true }) would
    // rebuild the hardpoint rows and collapse an open spare <select> mid-choice; fit/strip and
    // mount already call refresh() directly. (`refresh(ctx)` is pinned by
    // test/crucible-refit-focus — options arrive through `arguments`.)
    const options = arguments[1];
    if (options && options.periodic) return;
    const rows = this._rows;
    const context = ctx || this._ctx;
    if (!rows || !context) return;
    this._ctx = context;
    const generation = draftOwner(context)?.preparationGeneration?.();
    if (this._pendingRefit && generation !== this._pendingRefit.generation) this._pendingRefit = null;
    const pending = !!this._pendingRefit;
    rows.setAttribute('aria-busy', String(pending));
    this._syncFoot(context);
    // SWARM-04 §6.5 — the same next-round card the armory shows. The refit opens after the
    // wave it names; the round ahead is run.wave + 1.
    const runForPreview = context.state && context.state.run;
    const currentWave = Number.isInteger(runForPreview?.wave) ? Math.max(0, runForPreview.wave) : 0;
    if (this._preview) this._paintNextPreview(runForPreview, Math.max(1, currentWave + 1));
    // INF-060: a fit/strip rebuilds every row. Capture where the player was (and which spare they
    // had chosen per hardpoint) so the rebuild neither drops focus nor resets their picks.
    const rootEl = this._root;
    const savedFocus = rootEl ? focusedControlId(rootEl) : null;
    const isSwarmBench = !!(runForPreview && runForPreview.ruleset === 'swarm' && rootEl && rootEl.classList);
    this._isSwarmBench = isSwarmBench;
    if (rootEl && rootEl.classList) rootEl.classList.toggle('sf-bench', isSwarmBench);
    rows.innerHTML = '';
    const jigNodes = [];
    const benchEntries = [];
    const rawRows = this._rows_data(context);

    if (isSwarmBench) {
      if (this._benchKicker) {
        this._benchKicker.textContent = runForPreview.phase === 'draft'
          ? 'Armory · Loadout'
          : `Round ${currentWave} · Bench`;
      }
      if (this._benchWalletVal) {
        const purse = Math.max(0, Math.trunc(Number(runForPreview.credits) || 0));
        this._benchWalletVal.textContent = purse.toLocaleString('en-US');
      }
      if (this._benchWalletPill) this._benchWalletPill.hidden = false;
      if (this._preview && this._preview.textContent) {
        this._preview.title = this._preview.textContent;
      }
    }

    for (const row of rawRows) {
      const lines = refitRowLines(row);
      if (!lines) continue;

      const state = row.defId || row.intrinsicDefId ? 'fitted' : (lines.options.length ? 'open' : 'bare');
      const item = el('li', `k-row k-row--static sf-cru-row orr-hp is-${state}`);
      const rowIndex = benchEntries.length;

      if (isSwarmBench) {
        // Swarm Bench: one plain line per slot ('Gun 1 · Bank Stream M') and ONE inline action
        // (Strip on fitted slots, Fit on open slots with spares). Spare comparison and Sell live
        // in the selected slot's inspector beside the ship picture so every row reads in one glance.
        let pick = null;
        let spareNameEl = null;
        let spareCountEl = null;
        let rowThumbHost = null;
        if (lines.options.length) {
          pick = el('select', 'k-select sf-cru-pick');
          pick.hidden = true;
          pick.tabIndex = -1;
          pick.setAttribute('aria-label', `Spare for ${lines.label.toLowerCase()}`);
          for (const option of lines.options) {
            const opt = el('option', '', option.label);
            opt.value = String(option.instanceId);
            pick.appendChild(opt);
          }
          const remembered = rememberedSpareChoice(lines.options, this._spareChoice.get(row.slotIndex));
          if (remembered != null) {
            pick.value = remembered;
          } else {
            this._spareChoice.delete(row.slotIndex);
          }
          pick.addEventListener('change', () => {
            this._spareChoice.set(row.slotIndex, pick.value);
            const activeSpare = this._chosenSpare(row);
            if (spareNameEl && activeSpare) spareNameEl.textContent = activeSpare.name || fittingName(activeSpare.defId);
            if (rowThumbHost && activeSpare && activeSpare.defId) {
              rowThumbHost.innerHTML = '';
              const nextThumb = itemThumbElement({ defId: activeSpare.defId, slotSize: lines.slotSize },
                { size: 'xs', showCrest: false, className: 'sf-bench__thumb' },
                rowThumbHost.ownerDocument || globalThis.document);
              if (nextThumb) rowThumbHost.appendChild(nextThumb);
            }
            this._paintBenchRowTags(row, context);
            if (this._lit === rowIndex) {
              this._renderBenchInspector(context);
              this._renderBenchTraits(context);
            }
          });
          row._pick = pick;
        }

        const chosenSpare = state === 'open' ? this._chosenSpare(row) : null;
        const thumbDef = lines.defId || lines.intrinsicDefId || (chosenSpare && chosenSpare.defId) || null;
        rowThumbHost = el('span', 'sf-bench__thumb-box');
        if (thumbDef) {
          const t = itemThumbElement({ defId: thumbDef, slotSize: lines.slotSize },
            { size: 'xs', showCrest: false, className: 'sf-bench__thumb' },
            item.ownerDocument || globalThis.document);
          if (t) rowThumbHost.appendChild(t);
        } else {
          const g = equipmentSvg({ defId: row.slotType || 'utility' }, item.ownerDocument || globalThis.document);
          if (g) rowThumbHost.appendChild(g);
        }

        const lineText = el('div', 'sf-bench__row-main');
        lineText.appendChild(el('span', 'sf-bench__slot', lines.label));
        lineText.appendChild(el('span', 'sf-bench__dot', '·'));
        if (state === 'fitted') {
          const valSpan = el('span', 'sf-bench__item', lines.value);
          if (lines.valueRef) decorateEntityNode(valSpan, lines.valueRef);
          lineText.appendChild(valSpan);
        } else if (state === 'open') {
          lineText.appendChild(el('span', 'sf-bench__item sf-bench__item--empty', 'Empty'));
          if (chosenSpare) {
            spareNameEl = el('span', 'sf-bench__spare-tag', chosenSpare.name || fittingName(chosenSpare.defId));
            lineText.appendChild(spareNameEl);
            if (lines.options.length > 1) {
              spareCountEl = el('span', 'sf-bench__spare-more', `+${lines.options.length - 1}`);
              lineText.appendChild(spareCountEl);
            }
          }
        } else {
          lineText.appendChild(el('span', 'sf-bench__item sf-bench__item--empty', 'Empty'));
        }

        // TRAITS-UI-1: one line in plain words for what this slot's current choice does to the
        // ship — fitting the chosen spare, or stripping the fitted part. It is the same delta the
        // ghost bars draw beside the ship, not a second comparison.
        const rowChange = this._benchTraitChange(context, row, state);
        // A fitted row's tags preview the strip (all minus): they rest hidden and show on the row's
        // hover or focus, so equipped gear never wears red loss tags at rest (styles/crucible.css).
        const tagsEl = el('span', `sf-bench__traits-tags${state === 'fitted' ? ' is-strip-preview' : ''}`);
        const tagCount = appendTraitTagWords(tagsEl, rowChange ? rowChange.tags : []);
        if (!tagCount && rowChange) tagsEl.textContent = 'No stat change';
        tagsEl.hidden = !rowChange;
        row._benchTagsEl = tagsEl;
        lineText.appendChild(tagsEl);

        const action = word(lines.action, lines.action === 'Strip' ? 'k-word--body k-word--danger' : 'k-word--body');
        action.classList.add('sf-cru-act', 'sf-bench__act');
        if (state === 'open') action.classList.add('sf-bench__act--fit');
        action.disabled = pending || !!lines.disabled;
        if (state === 'bare') action.hidden = true;
        if (!lines.disabled) {
          action.addEventListener('click', (ev) => {
            ev.stopPropagation();
            this._lit = rowIndex;
            let requested = false;
            if (row.defId) {
              this._emitIntentAndRefresh(context, 'run:refitStripRequested', { slotIndex: row.slotIndex });
              requested = true;
            } else {
              const chosen = this._chosenSpare(row);
              if (chosen) {
                this._emitIntentAndRefresh(context, 'run:refitFitRequested', {
                  slotIndex: row.slotIndex, instanceId: chosen.instanceId,
                });
                requested = true;
              }
            }
            if (!requested) this.refresh(context);
          });
        }

        item.addEventListener('click', (ev) => {
          if (ev.target && ev.target.closest && ev.target.closest('button, select')) return;
          this._selectBenchSlot(rowIndex);
        });

        item.append(rowThumbHost, lineText);
        if (state === 'bare') {
          item.appendChild(el('span', 'sf-bench__bare-word', 'No spare'));
        }
        item.appendChild(action);
        if (pick) item.appendChild(pick);
        rows.appendChild(item);

        const ariaLabel = state === 'fitted'
          ? `${lines.label}: ${lines.value}`
          : (state === 'open' && chosenSpare ? `${lines.label}: Empty, ${chosenSpare.name || fittingName(chosenSpare.defId)} ready` : `${lines.label}: Empty`);
        benchEntries.push({ row, lines, state, item, pick, ariaLabel });
        jigNodes.push({ el: item, slotType: row.slotType, state, num: String((row.slotIndex || 0) + 1).padStart(2, '0'), ariaLabel });
        continue;
      }

      const left = el('div', 'orr-hp__body');
      const head = el('div', 'orr-hp__head');
      const numeral = el('span', 'orr-hp__n', String((row.slotIndex || 0) + 1).padStart(2, '0'));
      numeral.setAttribute('aria-hidden', 'true');
      head.appendChild(numeral);
      const name = el('span', 'k-row__name', '');
      name.appendChild(el('span', 'orr-hp__label', lines.label));
      if (lines.slotTag) name.appendChild(el('span', 'sf-cru-slottag', lines.slotTag));
      if (state !== 'fitted') name.appendChild(el('span', 'orr-hp__empty', 'Empty'));
      head.appendChild(name);
      left.appendChild(head);
      // the reading line: what is fitted (or the spares) and, at its end, the verb that changes it
      const line = el('div', 'orr-hp__line');
      left.appendChild(line);
      if (lines.options.length) {
        // Every compatible spare, not just the newest. The spares are words the player reads and
        // picks (Left/Right walk them); the select stays as their value holder, unseen, so INF-060's
        // remembered choice reads one value however it was set.
        const pick = el('select', 'k-select sf-cru-pick');
        pick.hidden = true;
        pick.tabIndex = -1;
        pick.setAttribute('aria-label', `Spare for ${lines.label.toLowerCase()}`);
        for (const option of lines.options) {
          const opt = el('option', '', option.label);
          opt.value = String(option.instanceId);
          pick.appendChild(opt);
        }
        // INF-060: restore the player's earlier choice for this hardpoint when it still fits, and
        // remember edits — acting on hardpoint 1 must not silently reset hardpoint 2's pick.
        const remembered = rememberedSpareChoice(lines.options, this._spareChoice.get(row.slotIndex));
        if (remembered != null) {
          pick.value = remembered;
        } else {
          this._spareChoice.delete(row.slotIndex);
        }
        const spareWords = el('div', 'k-row__sub orr-hp__spares');
        spareWords.setAttribute('role', 'radiogroup');
        spareWords.setAttribute('aria-label', `Spare for ${lines.label.toLowerCase()}`);
        const scales = spareScales(row.spares);
        const syncSpares = () => {
          for (const b of spareWords.children) b.setAttribute('aria-checked', String(b.dataset.spare === pick.value));
          if (scales) scales.update(pick.value);
        };
        pick.addEventListener('change', () => {
          this._spareChoice.set(row.slotIndex, pick.value);
          syncSpares();
        });
        for (const option of lines.options) {
          const [spareName, ...stat] = String(option.label).split(' — ');
          const b = el('button', 'orr-hp__spare');
          b.type = 'button';
          b.dataset.spare = String(option.instanceId);
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-label', option.label);
          if (option.defId) {
            const spThumb = itemThumbElement({ defId: option.defId, slotSize: lines.slotSize }, { size: 'xs', showCrest: false, className: 'orr-hp__spare-thumb' }, b.ownerDocument || globalThis.document);
            if (spThumb) b.appendChild(spThumb);
          }
          b.appendChild(el('span', 'orr-hp__spare-name', spareName));
          if (stat.length) b.appendChild(el('span', 'orr-hp__spare-stat', stat.join(' — ')));
          b.addEventListener('click', () => {
            if (pick.value === b.dataset.spare) return;
            pick.value = b.dataset.spare;
            pick.dispatchEvent(new Event('change'));
          });
          spareWords.appendChild(b);
        }
        syncSpares();
        line.appendChild(spareWords);
        if (scales) line.appendChild(scales.el);
        left.appendChild(pick);
        row._pick = pick;
        row._drawn = !!scales;
      } else {
        // an empty hardpoint's head already says Empty: its line says why
        const said = state === 'bare' ? String(lines.value).replace(/^Empty — /, '') : lines.value;
        const eqDef = lines.defId || lines.intrinsicDefId;
        if (eqDef) {
          const itemThumb = itemThumbElement({ defId: eqDef, slotSize: lines.slotSize }, { size: 'sm', showCrest: true, className: 'orr-hp__item-thumb' }, left.ownerDocument || globalThis.document);
          if (itemThumb) line.appendChild(itemThumb);
        }
        const valueEl = el('div', 'k-row__sub orr-hp__value', said.charAt(0).toUpperCase() + said.slice(1));
        if (lines.valueRef) decorateEntityNode(valueEl, lines.valueRef);
        line.appendChild(valueEl);
      }
      // INF-036: the honest comparison, under the picker — the picker itself is untouched,
      // so customization is preserved and the contrast only advises.
      if (lines.figures) {
        left.appendChild(el('div', 'k-row__sub orr-hp__figures', lines.figures));
      }
      if (lines.description) {
        left.appendChild(el('div', 'k-row__sub orr-hp__contrast orr-hp__description', lines.description));
      }
      if (lines.contrast) {
        // drawn as scales above where it can be; the sentence stays for the ear
        left.appendChild(el('div', `k-row__sub orr-hp__contrast${row._drawn ? ' orr-hp__contrast--drawn' : ''}`, lines.contrast));
      }
      item.appendChild(left);

      const action = word(lines.action, lines.action === 'Strip' ? 'k-word--body k-word--danger' : 'k-word--body');
      action.classList.add('sf-cru-act');
      action.disabled = pending || !!lines.disabled;
      // nothing can go in: no verb to offer
      if (state === 'bare') action.hidden = true;
      if (!lines.disabled) {
        action.addEventListener('click', () => {
          // Routed through the run owner, which calls ships.unfitModule / ships.fitModule
          // directly. The ui:* intents are gated behind a real station berth and an arena has no
          // station.
          let requested = false;
          if (row.defId) {
            this._emitIntentAndRefresh(context, 'run:refitStripRequested', { slotIndex: row.slotIndex });
            requested = true;
          } else {
            const chosen = this._chosenSpare(row);
            if (chosen) {
              this._emitIntentAndRefresh(context, 'run:refitFitRequested', {
                slotIndex: row.slotIndex, instanceId: chosen.instanceId,
              });
              requested = true;
            }
          }
          if (!requested) this.refresh(context);
        });
      }
      line.appendChild(action);
      // SWARM-05 §7.3 — sell back at half. The refit is the run's inventory: a fitted row
      // sells its fitting; an open row sells the spare it has picked. The word carries the
      // exact refund (swarmSellPrice is the same read the owner pays), and the owner answers
      // through the wallet's own receipt — a refused sale lands on the note line.
      const run = context.state && context.state.run;
      if (run && run.ruleset === 'swarm') {
        const part = row.defId ? row : this._chosenSpare(row);
        const sellPrice = part?.defId && !part.startingEquipment ? swarmSellPrice(part.defId) : null;
        if (sellPrice != null && sellPrice > 0) {
          const sellTarget = row.defId ? { slotIndex: row.slotIndex } : { instanceId: part.instanceId };
          const sell = word(`Sell · ${sellPrice} Scrap`, 'k-word--fine');
          sell.classList.add('sf-cru-act', 'sf-cru-sell');
          sell.disabled = pending;
          sell.addEventListener('click', () => {
            this._emitIntentAndRefresh(context, 'run:refitSellRequested', sellTarget);
          });
          line.appendChild(sell);
        }
      }
      rows.appendChild(item);
      jigNodes.push({ el: item, slotType: row.slotType, state, num: String((row.slotIndex || 0) + 1).padStart(2, '0') });
    }

    this._benchData = benchEntries;
    this._jigStates = jigNodes.map((node) => node.state);
    const hullId = activeLoadout(context).hullId;
    const fitted = jigNodes.filter((n) => n.state === 'fitted').length;
    const hullName = hullId ? (entityLabel('hull:' + hullId) || hullId.replace(/^ship_/, '')) : '';
    if (this._benchFitVal) this._benchFitVal.textContent = `${fitted} / ${jigNodes.length}`;

    if (isSwarmBench) {
      // Stand the circular compass jig down on Swarm Bench; the ring-free ship view owns the stage.
      if (this._jig) this._jig.setHull(null);
      if (!Number.isInteger(this._lit) || this._lit < 0 || this._lit >= benchEntries.length) {
        const open = benchEntries.findIndex((entry) => entry.state === 'open');
        this._lit = open >= 0 ? open : 0;
      }
      if (this._benchShip) {
        this._benchShip.update({ hullId, hullName, nodes: jigNodes, lit: this._lit });
      }
      this._selectBenchSlot(this._lit);
    } else if (this._jig) {
      this._jig.setHull(hullId);
      this._jig.setNodes(jigNodes, {
        engraving: hullName ? `${hullName} · ${fitted} of ${jigNodes.length} fitted` : '',
      });
      // First sight: the Hand starts on the first hardpoint a spare can fill, else the first.
      if (!Number.isInteger(this._lit)) {
        const open = jigNodes.findIndex((n) => n.state === 'open');
        this._lit = open >= 0 ? open : 0;
      }
      this._jig.light(this._lit, { swing: false });
    }

    // INF-060: put the player back where the rebuild found them (same row, same control kind).
    // If their row vanished entirely — a strip removed the spare picker — the rebuild leaves
    // focus alone rather than yanking them to the footer.
    if (rootEl) restoreFocusedControl(rootEl, savedFocus);

    const owner = draftOwner(context);
    const notice = owner && typeof owner.lastNotice === 'function' ? owner.lastNotice() : null;
    if (this._note) this._note.textContent = this._pendingRefit?.line || notice || '';
    this._dressHull();
  },

  /** The live fit's sheet, or null when there is no ship. */
  _benchLiveSheet(context) {
    const fit = activeLoadout(context);
    if (!fit.hullId) return null;
    return shipStatSheet({
      shipId: fit.hullId,
      fittings: fit.fittings,
      player: (context && context.state && context.state.player) || null,
    });
  },

  /**
   * What one slot's selected part does to the six traits, read through shipStats alone: fitting
   * the chosen spare on an empty slot, or stripping the fitted part. Null when the slot has no
   * part to judge (bare) or the run has no ship.
   */
  _benchTraitChange(context, row, state) {
    if (!row || !Number.isInteger(row.slotIndex)) return null;
    const fit = activeLoadout(context);
    if (!fit.hullId) return null;
    const player = (context && context.state && context.state.player) || null;
    let defId = null;
    if (state === 'open') {
      const spare = this._chosenSpare(row);
      defId = spare && spare.defId ? spare.defId : null;
      if (!defId) return null;
    } else if (state !== 'fitted' || !row.defId) {
      return null;
    }
    return traitPreview({ shipId: fit.hullId, fittings: fit.fittings, player, slotIndex: row.slotIndex, defId });
  },

  /**
   * The ship panel on the Swarm Bench: the six bars over the live fit, with the selected slot's
   * move ghosted on them (green up, red down, a marker at the exact tenth). "Stripping" is said
   * for a fitted part and "Fitting" for the spare in an empty slot, so the preview never claims a
   * change it is not about to make.
   */
  _renderBenchTraits(context) {
    const host = this._benchTraits;
    if (!host) return;
    const live = this._benchLiveSheet(context);
    if (!live) { host.hidden = true; return; }
    host.hidden = false;
    host.innerHTML = '';
    const entry = (Array.isArray(this._benchData) && this._benchData[this._lit]) || null;
    const change = entry ? this._benchTraitChange(context, entry.row, entry.state) : null;
    const tags = change ? change.tags : [];
    const cap = el('p', 'sf-bench__traits-cap');
    cap.append(el('span', 'sf-bench__traits-kicker', 'Traits'), el('span', 'sf-bench__traits-word', live.identity ? live.identity.label : 'Ship'));
    host.appendChild(cap);
    const line = el('p', 'sf-bench__traits-change');
    if (change && entry.state === 'fitted') {
      line.textContent = `Stripping ${entry.row.name || fittingName(entry.row.defId)}: ${traitTagsText(tags) || 'no stat change'}.`;
    } else if (change && entry.state === 'open') {
      const spare = this._chosenSpare(entry.row);
      const name = (spare && spare.name) || (spare && spare.defId ? fittingName(spare.defId) : 'the spare');
      line.textContent = `Fitting ${name}: ${traitTagsText(tags) || 'no stat change'}.`;
    } else if (entry && entry.state === 'fitted') {
      line.textContent = 'This mount is built in; there is nothing to strip.';
    } else if (entry && entry.state === 'bare') {
      line.textContent = 'No spare fits this slot; nothing to preview.';
    } else {
      line.textContent = 'Select a slot to see what fitting or stripping it does.';
    }
    host.appendChild(line);
    if (tags.length) {
      const chips = el('p', 'sf-bench__traits-chips');
      for (const tag of tags) chips.appendChild(el('span', `sf-bench__tag is-${tag.tone}`, tag.text));
      host.appendChild(chips);
    }
    const sheet = el('div', 'sf-bench__traits-sheet');
    sheet.innerHTML = shipSheetHtml(live, { compact: true, delta: change ? change.delta : null });
    host.appendChild(sheet);
  },

  /** Repaint one row's trait tags after its spare pick changed. */
  _paintBenchRowTags(row, context) {
    const tagsEl = row && row._benchTagsEl;
    if (!tagsEl) return;
    const entry = (Array.isArray(this._benchData) ? this._benchData : []).find((candidate) => candidate.row === row);
    const change = entry ? this._benchTraitChange(context, row, entry.state) : null;
    const count = appendTraitTagWords(tagsEl, change ? change.tags : []);
    if (!count && change) tagsEl.textContent = 'No stat change';
    tagsEl.hidden = !change;
  },

  /** Select a slot on the Swarm Bench: highlight its row, light its ship pin, update the inspector. */
  _selectBenchSlot(index, { focusRow = false } = {}) {
    if (!this._isSwarmBench || !Array.isArray(this._benchData) || !this._benchData.length) return;
    const clamped = Math.max(0, Math.min(this._benchData.length - 1, Number.isInteger(index) ? index : 0));
    this._lit = clamped;
    this._benchData.forEach((entry, i) => {
      if (entry.item && entry.item.classList) entry.item.classList.toggle('is-lit', i === clamped);
    });
    if (this._benchShip) this._benchShip.light(clamped);
    this._renderBenchInspector(this._ctx);
    this._renderBenchTraits(this._ctx);
    if (focusRow) {
      const targetRow = this._benchData[clamped] && this._benchData[clamped].item;
      const btn = targetRow && (targetRow.querySelector('.sf-cru-act:not([hidden]):not(:disabled)') || targetRow.querySelector('button'));
      if (btn && typeof btn.focus === 'function') {
        try { btn.focus(); } catch { /* focus is best-effort */ }
      }
    }
  },

  /** Render the selected slot's plain details, spare picker, weapon comparison, and Sell button. */
  _renderBenchInspector(context) {
    const host = this._benchInspector;
    if (!host || !Array.isArray(this._benchData) || !this._benchData.length) return;
    // The Sell key is ONE persistent button, re-seated on every paint (below). Wiping the host
    // would detach it, drop focus to the page and strand a pad or keyboard player on it.
    let sellHadFocus = !!this._benchSell && host.ownerDocument?.activeElement === this._benchSell;
    host.innerHTML = '';
    const entry = this._benchData[this._lit] || this._benchData[0];
    if (!entry) return;
    const { row, lines, state, pick } = entry;
    const pending = !!this._pendingRefit;
    const doc = host.ownerDocument || globalThis.document;

    const head = el('div', 'sf-bench__insp-head');
    const titleWrap = el('div', 'sf-bench__insp-titles');
    titleWrap.appendChild(el('p', 'sf-bench__insp-kicker', lines.slotTag ? `${lines.label} · ${lines.slotTag}` : lines.label));
    head.appendChild(titleWrap);
    const badgeText = state === 'fitted' ? 'Fitted' : (state === 'open' ? 'Empty · spare ready' : 'Empty');
    head.appendChild(el('span', `sf-bench__insp-badge is-${state}`, badgeText));
    host.appendChild(head);

    if (state === 'fitted') {
      const eqDef = lines.defId || lines.intrinsicDefId;
      const partRow = el('div', 'sf-bench__insp-part');
      if (eqDef) {
        const th = itemThumbElement({ defId: eqDef, slotSize: lines.slotSize },
          { size: 'sm', showCrest: true, className: 'sf-bench__insp-thumb' }, doc);
        if (th) partRow.appendChild(th);
      }
      const partText = el('div', 'sf-bench__insp-part-text');
      const nameEl = el('p', 'sf-bench__insp-name', lines.value);
      if (lines.valueRef) decorateEntityNode(nameEl, lines.valueRef);
      partText.appendChild(nameEl);
      if (lines.figures) partText.appendChild(el('p', 'sf-bench__insp-figures', lines.figures));
      if (lines.description) partText.appendChild(el('p', 'sf-bench__insp-desc', lines.description));
      partRow.appendChild(partText);
      host.appendChild(partRow);
    } else if (state === 'open') {
      const chosen = this._chosenSpare(row);
      const chosenDef = chosen && chosen.defId;
      if (lines.options.length > 1 && pick) {
        const picker = el('div', 'sf-bench__spares');
        picker.setAttribute('role', 'radiogroup');
        picker.setAttribute('aria-label', `Spare for ${lines.label.toLowerCase()}`);
        for (const option of lines.options) {
          const [spareName] = String(option.label).split(' — ');
          const b = el('button', 'sf-bench__spare-opt');
          b.type = 'button';
          b.dataset.spare = String(option.instanceId);
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', String(String(option.instanceId) === pick.value));
          b.setAttribute('aria-label', option.label);
          if (option.defId) {
            const spThumb = itemThumbElement({ defId: option.defId, slotSize: lines.slotSize },
              { size: 'xs', showCrest: false, className: 'sf-bench__spare-thumb' }, doc);
            if (spThumb) b.appendChild(spThumb);
          }
          b.appendChild(el('span', 'sf-bench__spare-opt-name', spareName));
          b.addEventListener('click', () => {
            if (pick.value === b.dataset.spare) return;
            pick.value = b.dataset.spare;
            pick.dispatchEvent(new Event('change'));
          });
          picker.appendChild(b);
        }
        host.appendChild(picker);
      } else if (chosen) {
        const partRow = el('div', 'sf-bench__insp-part');
        if (chosenDef) {
          const th = itemThumbElement({ defId: chosenDef, slotSize: lines.slotSize },
            { size: 'sm', showCrest: true, className: 'sf-bench__insp-thumb' }, doc);
          if (th) partRow.appendChild(th);
        }
        const partText = el('div', 'sf-bench__insp-part-text');
        partText.appendChild(el('p', 'sf-bench__insp-name', chosen.name || fittingName(chosenDef)));
        const chosenFig = chosenDef ? formatWeaponShopFigures(WEAPON_DEF_BY_ID.get(chosenDef)) : null;
        if (chosenFig && chosenFig.summary) partText.appendChild(el('p', 'sf-bench__insp-figures', chosenFig.summary));
        const blurb = chosenDef ? (arsenalIdentity(chosenDef)?.sentence
          || catalogBlurbFor(WEAPON_DEF_BY_ID.get(chosenDef) || MODULES.find((d) => d.id === chosenDef))) : '';
        if (blurb) partText.appendChild(el('p', 'sf-bench__insp-desc', blurb));
        partRow.appendChild(partText);
        host.appendChild(partRow);
      }

      // Plain weapon comparison ('Hits harder, pushes less than ...') + two flat comparison bars.
      const fittedRows = this._benchData.map((e) => e.row).filter((r) => r && r.defId);
      const cmp = chosenDef ? plainWeaponComparison(chosenDef, row.spares, fittedRows) : null;
      if (cmp) {
        const cmpBox = el('div', 'sf-bench__compare');
        cmpBox.appendChild(el('p', 'sf-bench__compare-line', cmp.sentence));
        const bars = el('div', 'sf-bench__compare-bars');
        for (const [label, mineVal, refVal] of [
          ['Fire', cmp.spare.dps, cmp.ref.dps],
          ['Impact', cmp.spare.impulse, cmp.ref.impulse],
        ]) {
          const max = Math.max(mineVal, refVal, 1);
          const barRow = el('div', 'sf-bench__bar-row');
          barRow.appendChild(el('span', 'sf-bench__bar-lbl', label));
          const track = el('div', 'sf-bench__bar-track');
          const fill = el('div', 'sf-bench__bar-fill');
          fill.style.width = `${Math.max(4, Math.min(100, (mineVal / max) * 100)).toFixed(1)}%`;
          const mark = el('div', 'sf-bench__bar-ref');
          mark.style.left = `${Math.max(2, Math.min(98, (refVal / max) * 100)).toFixed(1)}%`;
          mark.title = `${cmp.ref.name}: ${shortNum(refVal)}`;
          track.append(fill, mark);
          barRow.appendChild(track);
          barRow.appendChild(el('span', 'sf-bench__bar-val', shortNum(mineVal)));
          bars.appendChild(barRow);
        }
        cmpBox.appendChild(bars);
        host.appendChild(cmpBox);
      } else if (lines.contrast) {
        host.appendChild(el('p', 'sf-bench__compare-line', lines.contrast));
      }
    } else {
      host.appendChild(el('p', 'sf-bench__insp-desc', 'No spare in your run inventory fits this slot.'));
    }

    // TRAITS-UI-1: the selected part's move in the same words as the row and the ghost bars. A
    // fitted part says what stripping costs; the spare in an empty slot says what fitting adds.
    if (state === 'fitted' || state === 'open') {
      const change = this._benchTraitChange(context, row, state);
      if (change) {
        const traits = el('div', 'sf-bench__insp-traits');
        traits.appendChild(el('span', 'sf-bench__insp-traits-label', state === 'fitted' ? 'Stripping' : 'Fitting'));
        if (change.tags.length) {
          for (const tag of change.tags) traits.appendChild(el('span', `sf-bench__tag is-${tag.tone}`, tag.text));
        } else {
          traits.appendChild(el('span', 'sf-bench__insp-traits-none', 'No stat change'));
        }
        host.appendChild(traits);
      }
    }

    // Single Sell action for the currently selected slot (fitted part or chosen spare).
    const run = context && context.state && context.state.run;
    if (run && run.ruleset === 'swarm') {
      const part = row.defId ? row : this._chosenSpare(row);
      const sellPrice = part?.defId && !part.startingEquipment ? swarmSellPrice(part.defId) : null;
      if (sellPrice != null && sellPrice > 0) {
        this._benchSellTarget = row.defId ? { slotIndex: row.slotIndex } : { instanceId: part.instanceId };
        if (!this._benchSell) {
          const foot = el('div', 'sf-bench__insp-foot');
          const sell = el('button', 'sf-bench__sell', '');
          sell.type = 'button';
          sell.addEventListener('click', () => {
            if (this._benchSellTarget) this._emitIntentAndRefresh(this._ctx, 'run:refitSellRequested', this._benchSellTarget);
          });
          foot.appendChild(sell);
          this._benchSell = sell;
          this._benchSellFoot = foot;
        }
        this._benchSell.textContent = `Sell · ${sellPrice} Scrap`;
        // One constant name: moving focus between rows relabels the price, and a walk forward then back must meet the same key.
        this._benchSell.setAttribute('aria-label', 'Sell this part');
        this._benchSell.disabled = pending;
        host.appendChild(this._benchSellFoot);
        if (sellHadFocus && !pending) {
          try { this._benchSell.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
        }
        sellHadFocus = false;
      }
    }
    // The part just sold (or the slot just emptied): the Sell key is gone, so focus goes to the
    // lit row's own control rather than falling to the page.
    if (sellHadFocus) {
      const item = entry.item;
      const next = item && (item.querySelector('.sf-cru-act:not([hidden]):not(:disabled)') || item.querySelector('button'));
      if (next && typeof next.focus === 'function') {
        try { next.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
      }
    }
  },

  /**
   * r2 dressing over the jig's own drawing: empty hardpoints dash their whole connector so
   * emptiness reads at a glance (the lit arm stays solid), nose numerals part to a 12px edge
   * gap, and the fitted count reads inline under the hull when the dial drops its arc.
   * Idempotent; the mount observer re-applies it after every jig rebuild.
   */
  _dressHull() {
    const stage = this._stageEl;
    const jig = this._jig;
    const states = this._jigStates;
    if (!stage || !jig || !states || !states.length) return;
    // The same count stays useful when cramped columns give way to the scrollable rows.
    if (this._fitCount) {
      const text = `${states.filter((s) => s === 'fitted').length} of ${states.length} fitted`;
      if (this._fitCount.dataset.raw !== text) {
        this._fitCount.dataset.raw = text;
        this._fitCount.textContent = text;
      }
    }
    if (typeof jig.active !== 'function' || !jig.active()) {
      if (this._fitCount) this._fitCount.hidden = false;
      return;
    }
    if (typeof stage.querySelectorAll !== 'function') return;
    const n = states.length;
    const lit = typeof jig.lit === 'function' ? jig.lit() : -1;
    // The layer holds each hardpoint's open runs first, then its hidden runs; the hidden runs
    // dash already. Guard the count: a rebuild mid-refresh is the observer's next turn, not this.
    const leaders = stage.querySelectorAll('.orr-hull__leader');
    if (leaders.length === 3 * n && typeof leaders.forEach === 'function') {
      leaders.forEach((path, k) => {
        if (k >= 2 * n || !path.getAttribute) return;
        const idx = Math.floor(k / 2);
        const empty = states[idx] !== 'fitted' && idx !== lit;
        const has = path.getAttribute('stroke-dasharray');
        if (empty && has !== '5 4') path.setAttribute('stroke-dasharray', '5 4');
        else if (!empty && has) path.removeAttribute('stroke-dasharray');
      });
    }
    // Numerals part along x to a 12px edge gap, two relaxation passes, capped travel.
    const nums = [...stage.querySelectorAll('.orr-hull__num')];
    const boxes = nums.map((t) => ({
      el: t,
      x: Number(t.getAttribute('x')) || 0,
      y: Number(t.getAttribute('y')) || 0,
      hw: (t.textContent ? t.textContent.length : 2) * 4.6,
      hh: 7,
    }));
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (Math.abs(a.y - b.y) >= a.hh + b.hh) continue;
          const need = a.hw + b.hw + 12 - Math.abs(a.x - b.x);
          if (need <= 0) continue;
          const push = Math.min(need / 2, 15);
          const dir = (b.x - a.x) >= 0 ? 1 : -1;
          a.x -= dir * push;
          b.x += dir * push;
        }
      }
    }
    for (const box of boxes) {
      const want = box.x.toFixed(1);
      if (box.el.getAttribute('x') !== want) box.el.setAttribute('x', want);
    }
    // The fitted count, inline under the hull only while the arc is gone.
    if (this._fitCount) {
      this._fitCount.hidden = stage.querySelectorAll('.orr-hull__fitted').length !== 0;
    }
  },

  /** Match the select back to the owner's own row data, so no id is retyped through a string. */
  _chosenSpare(row) {
    const spares = Array.isArray(row && row.spares) ? row.spares : [];
    if (spares.length === 0) return null;
    const value = row._pick ? String(row._pick.value) : null;
    if (value == null) return spares[0];
    return spares.find((spare) => String(spare.instanceId) === value) || spares[0];
  },

  /**
   * Hardpoint rows from the run owner. It knows which spares legally fit which hardpoint; falling
   * back to a bare fittings read keeps the surface honest (and closable) if the owner is absent,
   * with the fitting authority still the one that says no.
   */
  _rows_data(context) {
    const owner = draftOwner(context);
    if (owner && typeof owner.refitRows === 'function') {
      const rows = owner.refitRows();
      if (Array.isArray(rows) && rows.length) return rows;
    }
    const loadout = activeLoadout(context);
    return loadout.fittings.map((defId, slotIndex) => ({
      slotIndex, defId: defId || null, name: defId ? prettyDefId(defId) : null, spares: [],
    }));
  },
};
