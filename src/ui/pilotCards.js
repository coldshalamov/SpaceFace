// OVH-01b — the Pilot Tree's three cards (design/overhaul/04_SWARM.md §2–§3).
//
// The sim deals; the screen never does. The run owner puts a hand in state.run.pilot.offer the
// moment a pick is banked (and again after each choice while picks wait). This module only decides
// WHEN to show that hand and asks the owner, through intents on the bus, to act on it:
//   run:pilotCardRequested { index }   — take card `index` of the hand
//   run:pilotRerollRequested {}        — pay Scrap for a fresh hand
// It never calls drawPilotOffer / choosePilotCard / rerollPilotOffer.
//
// Three exports carry the feature:
//   * pilotCardFace / readPilotHand — pure, no DOM;
//   * createPilotCardsView — the one card layout, mounted by both homes below;
//   * pilotCardsScreen     — the breath: a modal pushed over the between-round draft, so the hand is
//                            resolved first and the draft is revealed when the cards close;
//   * createPilotBreathController — owned by survivalHud's tick: pushes the breath at the round's
//                            end. Picks are only ever dealt at the break (fh2-feel-swarm-curve-05
//                            deleted the old over-the-fight "Pick at once" overlay and its setting).

import { ensureStyle } from './kit/style.js';
import { getPilotCard, pilotEvolutionRoutes, pilotDoorForRun, PILOT_BRANCHES, PILOT_REROLL_SCRAP, pilotPoints, activePilotRecord, pilotRedrawPool } from '../data/pilotTree.js';
import { SWARM_RANK_SHOT_ID, swarmShotRank, isSwarmRankCardId, partnersAfterPick, pilotRankIn, swarmRankStep, swarmRunRank, swarmRankCapFor, swarmRankCardIds, SWARM_RANK_META, SWARM_BUILD_FAMILY_ORDER } from '../data/swarmRanks.js';
import { SWARM_TUMBLER_OFFER, swarmLegendaryById } from '../data/swarmDraft.js';
import { fittingName } from '../data/survivalDraft.js';
import { swarmCourseFor, swarmCourseWords } from '../data/swarmCourse.js';
import { SWARM_CHAMPION_LEAD_WAVES, swarmNextBossFor } from '../data/swarmMode.js';
import { kilnWagerRow } from '../data/swarmCourseCast.js';
import { swarmFloorOpen } from '../data/swarmFloor.js';
import { handFittings } from '../combat/swarmGunPick.js';
import { swarmPickControls, swarmPickReading } from './swarmPickReading.js';
import { getPromptDeck } from './promptDeck.js';
import { cue, stack, row, grid } from './kit/index.js';
import { onUiFrame } from './uiFrameClock.js';
import { PILOT_CARDS_CSS, PILOT_CARDS_STYLE_ID } from './pilotCardsCss.js';
import { preparePickPrint, sendHandAway } from './pilotCardsHang.js';
import { pilotCardInk, pilotCardPosterUrl } from './pilotCardPosters.js';
import { injectOrrery } from './orrery/tokens.js';
import { arsenalIcon } from './orrery/arsenalGlyphs.js';
import { dpIcon } from './deckplate/icons.js';
import { getPromptDevice, getGamepadGlyphSet, getGamepadPromptRevision, onPromptControlsChanged } from './bindings.js';
import { gamepadGlyphForName } from '../systems/gamepad.js';

export const PILOT_CARDS_SCREEN_ID = 'pilotCards';
export const PILOT_CARD_INTENT = 'run:pilotCardRequested';
export const PILOT_REROLL_INTENT = 'run:pilotRerollRequested';
/** Later defers the hand. Accept on the floor starts the next round. */
export const PILOT_BREATH_END_INTENT = 'run:breathEndRequested';
/** Kiln's side bet, answered here in the breath: the run owner holds the offer, this screen asks. */
export const KILN_BET_INTENT = 'swarm:eventVerdict';
/** The breath's one bet line for a live offer ({ id, forWave }), or '' when there is none.
 * The words are the course row's own (swarmCourseCast `line`): one source, so the line the
 * test pins is the line the pilot reads. Eight words or fewer, never a mechanic explained. */
export function kilnBreathLine(offer) {
  if (!offer) return '';
  return kilnWagerRow(offer.id)?.line || '';
}
/** The live Kiln offer on a run in its breath draft, or null (shared by the armory strip). */
export function kilnOfferOfRun(run) {
  return run?.phase === 'draft' ? run.telemetry?.kilnOffer || null : null;
}
/** How long an intent may go unanswered before the card says it did not register. */
const PENDING_GIVE_UP_MS = 1500;

// One colour and one icon per branch. The branch NAME always prints beside the colour, so colour
// is never the only channel.
export const BRANCH_LOOK = Object.freeze({
  gunner: Object.freeze({ color: '#f2b950', icon: 'weapon' }),
  bruiser: Object.freeze({ color: '#ff6f4a', icon: 'repel' }),
  rigger: Object.freeze({ color: '#4fd3e8', icon: 'power_massline' }),
  conjurer: Object.freeze({ color: '#b68cff', icon: 'well' }),
  juggernaut: Object.freeze({ color: '#86d96f', icon: 'shield' }),
  ghost: Object.freeze({ color: '#9fb6dc', icon: 'mod_cloak_mk1' }),
  trader: Object.freeze({ color: '#e7c873', icon: 'cargo' }),
  prospector: Object.freeze({ color: '#dba466', icon: 'mining' }),
  builder: Object.freeze({ color: '#8fc7a8', icon: 'industry' }),
});
export const EVOLUTION_LOOK = Object.freeze({ color: '#ffd77a', icon: 'spark' });
const BRANCH_BY_ID = new Map(PILOT_BRANCHES.map((branch) => [branch.id, branch]));

function branchRead(state, branchId) {
  const branch = BRANCH_BY_ID.get(branchId);
  return { id: branchId, name: branch ? branch.name : String(branchId), points: pilotPoints(state, branchId) };
}

/**
 * A Swarm room legendary as a hand card (job 12 deals them into the wild slot). The catalog row
 * is the face's source either way it is dealt: by its offer id (`legendary_domino`) or bare
 * (`domino`). Returns the catalog row or null.
 */
function swarmLegendaryRowOf(id) {
  if (typeof id !== 'string') return null;
  return swarmLegendaryById(id) || swarmLegendaryById(id.replace(/^legendary_/, ''));
}

// The face describes progress *after* this pick. A ready or already taken
// evolution has no route, so buying a spare point never claims to unlock it.
function evolutionProspect(pilot, card, run) {
  const route = pilotEvolutionRoutes(pilot, pilotDoorForRun(run), run?.ruleset).find(row => row.branch === card.branch);
  if (!route) return null;
  if (route.left === 1) return `Opens ${route.card.name}.`;
  return run?.ruleset === 'swarm'
    ? `Then ${route.left - 1} more in ${BRANCH_BY_ID.get(card.branch).name} for ${route.card.name}.`
    : null;
}

function joiningLine(face) {
  const pair = face.composes;
  if (pair) return `${pair.pair} with ${pair.name}: ${pair.line}`;
  return face.prospect || '';
}

/** One card's face: everything the screen prints, from the engine's own record. Pure. */
export function pilotCardFace(state, id) {
  if (id === SWARM_TUMBLER_OFFER.id) {
    return {
      id,
      name: fittingName(SWARM_TUMBLER_OFFER.defId),
      text: SWARM_TUMBLER_OFFER.blurb,
      kind: 'weapon',
      frame: 'weapon',
      tag: 'Weapon',
      ...BRANCH_LOOK.gunner,
      branches: [{ id: 'gunner' }],
      branchLine: 'Fits immediately',
    };
  }
  const card = getPilotCard(id);
  const legendaryRow = card ? null : swarmLegendaryRowOf(id);
  if (!card && !legendaryRow) return null;
  // A legendary may arrive as a catalog row (above) or as a Pilot card marked legendary; both
  // print with the rare frame and no rank pips, held once per run.
  const legendary = !!legendaryRow || !!(card && (card.kind === 'legendary' || card.rarity === 'legendary' || card.legendary === true));
  if (legendaryRow) {
    return {
      id: legendaryRow.offerId,
      name: legendaryRow.name,
      text: legendaryRow.blurb,
      rank: null,
      composes: null,
      kind: 'legendary',
      frame: 'legendary',
      tag: 'Legendary',
      color: EVOLUTION_LOOK.color,
      branches: [{ id: 'legendary', name: 'Legendary', points: 0 }],
      branchLine: 'Legendary · lasts this run',
    };
  }
  const evolution = card.kind === 'evolution';
  const record = activePilotRecord(state);
  const branches = legendary
    ? [{ id: 'legendary', name: 'Legendary', points: 0 }]
    : evolution
      ? card.requires.map((branchId) => branchRead(state, branchId))
      : [branchRead(state, card.branch)];
  const look = evolution ? EVOLUTION_LOOK : (BRANCH_LOOK[card.branch] || BRANCH_LOOK.gunner);
  // A ranked primitive prints the NEXT rank's one line and how far along the ladder it stands:
  // held ranks fill, the rank this pick buys is outlined. "Rank 2 of 3" is the card's tag. The
  // max is the card's own cap (Wide Mind stops at two), never a global 3.
  const ranked = !evolution && !legendary && isSwarmRankCardId(card.id) && card.maxRank > 1;
  const shot = card.id === SWARM_RANK_SHOT_ID;
  const held = shot ? swarmShotRank(state) : pilotRankIn(record, card.id);
  const rank = ranked
    ? { held: Math.min(card.maxRank - 1, held), max: card.maxRank }
    : null;
  const effect = rank && swarmPickReading(state, card.id, rank.held);
  // The dealer and the face must agree on which move this exact rank can buy.
  const partner = legendary || evolution ? null : partnersAfterPick(record, card.id)[0];
  const composes = partner
    ? { id: partner.id, pair: partner.pair, name: (getPilotCard(partner.id) || {}).name || partner.id, line: partner.composes }
    : null;
  return {
    id: card.id,
    name: card.name,
    text: rank ? swarmRankStep(card.id, rank.held + 1) || card.text : card.text,
    rank,
    volley: shot ? { before: 1 + held, after: 1 + Math.min(card.maxRank, held + 1) } : null,
    ...effect,
    composes,
    prospect: !composes && !legendary && !evolution ? evolutionProspect(record, card, state?.run) : null,
    kind: legendary ? 'legendary' : evolution ? 'evolution' : 'node',
    frame: legendary ? 'legendary' : evolution ? 'evolution' : (card.tier === 'capstone' ? 'capstone' : 'standard'),
    tag: legendary ? 'Legendary' : evolution ? 'Evolution' : rank ? `Rank ${rank.held + 1} of ${rank.max}` : '',
    color: legendary ? EVOLUTION_LOOK.color : evolution ? (BRANCH_LOOK[card.requires[0]] || look).color : look.color,
    branches,
    // "Knockback 3" — or, for an evolution, both parents: "Guns 5 · Rope 5".
    branchLine: legendary ? 'Legendary · lasts this run' : branches.map((b) => `${b.name} ${b.points}`).join(' · '),
  };
}

/**
 * The hand the owner has dealt, ready to print — or null. A hand needs a banked pick and at least
 * one card the tree knows; a hand with nothing to choose is no breath at all.
 */
export function readPilotHand(state, previous = null) {
  const run = state && state.run;
  const pilot = run && run.pilot;
  const offer = pilot && pilot.offer;
  if (!offer || !Array.isArray(offer.cards) || !(pilot.banked > 0)) return null;
  // The wallet can update every frame. Re-read the cards only on a deal,
  // rank change or refit. The run modifier ledger is append-only.
  const signature = `${offer.cards.join('|')}#${offer.rerolls || 0}#${pilot.banked}`
    + `#${pilot.nodes?.join(',') || ''}#${handFittings(state)?.join(',') || ''}#${run.modifiers?.length || 0}`;
  const sameHand = previous?.signature === signature;
  const faces = sameHand ? previous.faces : offer.cards.map((id) => pilotCardFace(state, id)).filter(Boolean);
  if (!faces.length) return null;
  const exhausted = sameHand ? previous.exhausted : pilotRedrawPool(state).length === 0;
  const credits = Number.isFinite(run.credits) ? Math.max(0, Math.floor(run.credits)) : 0;
  return {
    faces,
    ids: faces.map((face) => face.id),
    rerolls: Number.isInteger(offer.rerolls) ? offer.rerolls : 0,
    banked: pilot.banked,
    level: Number.isInteger(run.level) ? run.level : null,
    credits,
    price: PILOT_REROLL_SCRAP,
    exhausted,
    canReroll: !exhausted && credits >= PILOT_REROLL_SCRAP,
    signature,
  };
}

// ---------------------------------------------------------------------------------------------
// The held-ranks strip (fh2-feel-swarm-curve-31): ONE line of what you hold — "Shot 3  Bounce 2
// Pierce 1  Flame 2" — under the hand at the break, below the stats in pause, and on Run Over.
// One reader (swarmRunRank counts each ranked id in the run's pilot record; swarmRankCapFor gives
// each card's pip total — Shot stops at SWARM_RANK_SHOT_MAX, the rest at SWARM_RANK_MAX), ordered
// by family (gun, line, mind, body — the build-name tie order), then hand order within a family.

const HELD_RANK_LABELS = Object.freeze({
  gunner_plus_shot: 'Shot',
  gunner_bounce: 'Bounce',
  gunner_pierce: 'Pierce',
  gunner_flame: 'Flame',
  chain_reactor: 'Chain Reactor',
  bruiser_knockback: 'Knockback',
  gunner_rapid_fire: 'Rapid Fire',
  rigger_long_reel_rank: 'Long Reel',
  conjurer_strong_mind: 'Strong Mind',
  conjurer_wide_mind_rank: 'Wide Mind',
  rigger_cheese_wire: 'Cheese Wire',
  conjurer_pull_rank: 'Pull',
  conjurer_shove_rank: 'Shove',
  juggernaut_plating: 'Plating',
  juggernaut_shield: 'Shield',
});
const HELD_RANK_ORDER = Object.freeze(
  swarmRankCardIds()
    .map((id, i) => ({ id, i, family: (SWARM_RANK_META[id] || {}).family || 'gun' }))
    .sort((a, b) => (SWARM_BUILD_FAMILY_ORDER.indexOf(a.family) - SWARM_BUILD_FAMILY_ORDER.indexOf(b.family)) || (a.i - b.i))
    .map((row) => row.id),
);

/** Held ranked cards, capped at each card's own max: `[{ id, label, rank, max, family }]`, family order. */
export function heldRankEntries(run) {
  const out = [];
  for (const id of HELD_RANK_ORDER) {
    const max = swarmRankCapFor(id);
    const rank = Math.min(max, swarmRunRank(run, id));
    if (rank <= 0) continue;
    out.push({
      id,
      label: HELD_RANK_LABELS[id] || (getPilotCard(id) || {}).name || id,
      rank,
      max,
      family: (SWARM_RANK_META[id] || {}).family || 'gun',
    });
  }
  return out;
}

/** The strip as one sayable line ("Shot 3  Bounce 2 …"), or '' when no ranked card is held. */
export function heldRanksLine(run) {
  return heldRankEntries(run).map((e) => `${e.label} ${e.rank}`).join('  ');
}

export const HELD_RANKS_STYLE_ID = 'sf-held-ranks-css';
export const HELD_RANKS_CSS = `
.sf-held-ranks { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px 18px;
  font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", system-ui, sans-serif);
  font-synthesis:none; font-variant-numeric:tabular-nums; }
.sf-held-ranks[hidden] { display:none !important; }
.sf-held-ranks__item { display:inline-flex; align-items:center; gap:7px; }
.sf-held-ranks__name { font-size:14px; font-weight:700; letter-spacing:.03em; text-transform:none;
  color:var(--dp-ink, #f6f4ee); white-space:nowrap; }
.sf-held-ranks__pips { display:inline-flex; gap:3px; }
.sf-held-ranks__pip { width:11px; height:7px; box-sizing:border-box; border-radius:2px;
  background:var(--dp-fin-well-bg, rgb(255 255 255 / .04)); border:1px solid rgb(242 240 234 / .34); }
.sf-held-ranks__pip[data-held="1"] { background:var(--dp-fin-lit), var(--dp-lamp, #f2b950); border-color:var(--dp-lamp, #f2b950); }
.sf-held-ranks__rank { font-size:14px; font-weight:700; letter-spacing:.02em; color:var(--dp-lamp-hot, #ffd98c); }
/* In the pause brief the strip is one line below the stats, left with the column it belongs to.
   The brief plate is narrow, so the line sets tighter there and stays one line. */
.sf-pause-brief .sf-held-ranks { justify-content:flex-start; gap:4px 10px; }
.sf-pause-brief .sf-held-ranks__name, .sf-pause-brief .sf-held-ranks__rank { font-size:14px; }
.sf-pause-brief .sf-held-ranks__item { gap:5px; }
.sf-pause-brief .sf-held-ranks__pip { width:7px; height:6px; }
@media (forced-colors: active) { .sf-held-ranks__pip[data-held="1"] { background:Highlight; border-color:Highlight; } }
`;

export function injectHeldRanksCss(doc) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
  if (typeof doc.getElementById === 'function' && doc.getElementById(HELD_RANKS_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = HELD_RANKS_STYLE_ID;
  style.textContent = HELD_RANKS_CSS;
  doc.head.appendChild(style);
}

/** One pip row (held filled, the next pip outlined when `next` is kept): the cards' `.pc__pips`
 *  and the strip's `.sf-held-ranks__pips` are the same row at two sizes. */
function buildPips(doc, { held, total, wrapClass, pipClass, keepNext = false }) {
  const wrap = make(doc, 'span', wrapClass);
  for (let i = 0; i < total; i += 1) {
    const pip = make(doc, 'span', pipClass);
    if (i < held) pip.dataset.held = '1';
    else if (keepNext && i === held) pip.dataset.next = '1';
    wrap.appendChild(pip);
  }
  return { wrap };
}

function clearChildren(el) {
  if (typeof el.replaceChildren === 'function') { el.replaceChildren(); return; }
  while (el.firstChild && typeof el.removeChild === 'function') el.removeChild(el.firstChild);
  if (el.firstChild) el.textContent = '';
}

/** Repaint a strip element from the run; hidden while nothing ranked is held. Returns visibility. */
export function paintHeldRanksStrip(el, run) {
  if (!el) return false;
  const entries = heldRankEntries(run);
  const line = entries.map((e) => `${e.label} ${e.rank}`).join('  ');
  el.hidden = entries.length === 0;
  if (el._heldRanksLine === line) return entries.length > 0;
  el._heldRanksLine = line;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-label', line);
  clearChildren(el);
  for (const entry of entries) {
    const item = make(el.ownerDocument || globalThis.document, 'span', 'sf-held-ranks__item');
    item.dataset.rankId = entry.id;
    item.dataset.family = entry.family;
    item.setAttribute('aria-hidden', 'true');
    item.appendChild(make(item.ownerDocument, 'span', 'sf-held-ranks__name', entry.label));
    const pips = buildPips(item.ownerDocument, { held: entry.rank, total: entry.max, wrapClass: 'sf-held-ranks__pips', pipClass: 'sf-held-ranks__pip' });
    pips.wrap.setAttribute('aria-hidden', 'true');
    item.appendChild(pips.wrap);
    item.appendChild(make(item.ownerDocument, 'span', 'sf-held-ranks__rank', String(entry.rank)));
    el.appendChild(item);
  }
  return entries.length > 0;
}

/**
 * The strip element for one surface. Painted from `run` now; a surface that stays mounted
 * (the break view, the warm pause sheet) repaints with paintHeldRanksStrip. Empty runs get a
 * hidden element so the same node can appear from the first pick on.
 */
export function createHeldRanksStrip(doc, run, className = '') {
  injectHeldRanksCss(doc);
  const el = make(doc, 'div', className ? `sf-held-ranks ${className}` : 'sf-held-ranks');
  el.dataset.heldRanks = 'strip';
  el.setAttribute('role', 'group');
  paintHeldRanksStrip(el, run);
  return el;
}

/** A compact fitted face uses the same art and pip row as the Swarm hand. */
export function createFittedPilotCard(doc, state, id, rank) {
  const face = pilotCardFace(state, id);
  if (!face) return null;
  const card = make(doc, 'article', 'pc__card sx-rig-card');
  card.dataset.rankId = id;
  card.style.setProperty('--pc', face.color);
  card.setAttribute('aria-label', `${face.name}, rank ${rank} of ${swarmRankCapFor(id)}`);
  const art = make(doc, 'span', 'pc__art');
  art.setAttribute('aria-hidden', 'true');
  hangPoster(doc, art, face);
  const body = make(doc, 'span', 'sx-rig-card__body');
  body.appendChild(make(doc, 'strong', 'pc__name', face.name));
  const pips = buildPips(doc, { held: rank, total: swarmRankCapFor(id), wrapClass: 'pc__pips', pipClass: 'pc__pip' });
  body.appendChild(pips.wrap);
  body.appendChild(make(doc, 'span', 'sx-rig-card__rank', `Rank ${rank} / ${swarmRankCapFor(id)}`));
  card.append(art, body);
  return card;
}

export function injectPilotCardsCss(doc) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
  try { injectOrrery(doc); } catch (_) { /* shim documents stay safe */ }
  ensureStyle(doc, PILOT_CARDS_STYLE_ID, PILOT_CARDS_CSS);
}

/** Stamp the branch on the backing while its painted sheet travels. */
function hangPoster(doc, art, face) {
  const stamp = branchStamp(doc, face.kind === 'evolution' ? 'evolution' : face.branches?.[0]?.id);
  stamp.className = 'pc__underprint';
  art.appendChild(stamp);
  const src = pilotCardPosterUrl(face);
  if (!src) return;
  const print = make(doc, 'img', 'pc__poster');
  print.alt = '';
  print.draggable = false;
  print.addEventListener('error', () => art.removeChild(print), { once: true });
  print.decoding = 'sync';
  print.src = src;
  art.appendChild(print);
}

function make(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null && text !== '') node.textContent = String(text);
  return node;
}

function scrapWord(n) { return `${Number(n).toLocaleString('en-US')} Scrap`; }

// Use the skill tree's actual branch mark as a die cut on the crane.
// Its SVG paths are already in the game. Dealing a hand starts no requests.
function branchStamp(doc, branch) {
  const { icon } = BRANCH_LOOK[branch] || EVOLUTION_LOOK;
  const mark = make(doc, 'span', 'pc__stamp');
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = arsenalIcon(icon, 22) || dpIcon(icon, 22);
  return mark;
}

// One solid dart for each live barrel and a separate bank for this pick.
// The caption and accessible name already describe the next volley.
function volleyChange(doc, volley) {
  const strip = make(doc, 'span', 'pc__volley');
  strip.setAttribute('aria-hidden', 'true');
  for (const side of ['before', 'after']) {
    const bank = make(doc, 'span', 'pc__bank');
    for (let i = 0; i < volley[side]; i++) bank.appendChild(make(doc, 'i', 'pc__dart'));
    strip.appendChild(bank);
  }
  return strip;
}

/**
 * The card layout of the breath screen: the hand dealt at the round's end, resolved before the
 * next round starts. After Swarm's first break, Esc / "Later" can leave the pick banked.
 * `host` receives the root. `onClose(reason)` fires once when the view has nothing left to show
 * ('done') or the player sent it away ('later').
 */
export function createPilotCardsView({ state, bus, host, doc = globalThis.document, onClose, now = () => performance.now() }) {
  injectPilotCardsCss(doc);
  // Kit layout (fh2-d-layout-kit-move-swarm-screens): the breath is a kit Stack, the hand a
  // wrapping Grid and the footer bar a wrapping Row — the `.pc*` classes keep the card faces'
  // look, the primitives own the geometry so nothing can spill past the screen. The hand is
  // the one scroll region on a phone (its sheet rule), the bar stays pinned under it.
  const root = stack([], { gap: 'md', doc });
  root.classList.add('pc', 'pc--screen');
  root.dataset.pilotCards = 'screen';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'pc-title');
  const head = stack([], { gap: 'sm', doc });
  head.classList.add('pc__head');
  const kicker = make(doc, 'span', 'pc__kicker');
  const title = make(doc, 'h2', 'pc__title');
  title.id = 'pc-title';
  const sub = make(doc, 'p', 'pc__sub');
  head.append(kicker, title, sub);
  const hand = grid([], { gap: 'lg', minColumn: 21, doc });
  hand.classList.add('pc__hand');
  hand.setAttribute('role', 'group');
  hand.setAttribute('aria-label', 'Pilot cards');
  // What you already hold, one line under the hand (fh2-feel-swarm-curve-31): hidden until the
  // first ranked pick lands, repainted on every render from the run's own rank counts.
  const heldStrip = createHeldRanksStrip(doc, state.run);
  // Kiln's one bet for the next round, on its own line in the breath (no clock ran on it).
  const kilnStrip = make(doc, 'div', 'pc__kiln');
  kilnStrip.dataset.kilnBet = 'strip';
  kilnStrip.hidden = true;
  const kilnLine = make(doc, 'span', 'pc__kiln-line', '');
  kilnLine.dataset.kilnBet = 'line';
  const kilnTake = make(doc, 'button', 'pc__key2');
  kilnTake.type = 'button';
  kilnTake.dataset.action = 'kiln-take';
  kilnTake.dataset.kilnBet = 'take';
  const kilnTakeKey = make(doc, 'kbd', '');
  kilnTake.append(kilnTakeKey, make(doc, 'span', '', 'Take the bet'));
  const kilnPass = make(doc, 'button', 'pc__key2');
  kilnPass.type = 'button';
  kilnPass.dataset.action = 'kiln-pass';
  kilnPass.dataset.kilnBet = 'pass';
  kilnPass.append(make(doc, 'span', '', 'Pass'));
  kilnStrip.append(kilnLine, kilnTake, kilnPass);
  const status = make(doc, 'p', 'pc__status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const bar = row([], { gap: 'md', doc });
  bar.classList.add('pc__bar');
  const reroll = make(doc, 'button', 'pc__key2');
  reroll.type = 'button';
  reroll.dataset.action = 'reroll';
  const rerollWord = make(doc, 'span', 'pc__reroll-word', 'Re-roll');
  const rerollPrice = make(doc, 'span', 'pc__price');
  const rerollKey = make(doc, 'kbd', '');
  reroll.append(rerollKey, rerollWord, rerollPrice);
  const purse = make(doc, 'span', 'pc__purse');
  const later = make(doc, 'button', 'pc__key2');
  later.type = 'button';
  later.dataset.action = 'later';
  const laterKey = make(doc, 'kbd', '');
  later.append(laterKey, make(doc, 'span', '', 'Later'));
  const run = state.run;
  const firstSwarmBreak = run?.ruleset === 'swarm' && run.phase === 'draft' && run.wave === 1;
  root.append(head, hand);
  if (!firstSwarmBreak) {
    bar.append(reroll, purse, later);
    root.append(heldStrip, kilnStrip, status, bar);
  } else root.appendChild(status);
  if (host && typeof host.appendChild === 'function') host.appendChild(root);
  doc.body?.classList?.add('sf-pilot-cards'); // the teaching lane and pin stand down while a hand is open

  let lastDevice, lastPadRevision;
  const cardPrints = [];
  let current = null;       // the hand last drawn
  let cards = [];           // the card buttons, in the hand's order
  let cardTakes = [];       // each card's footer action word (updated on press, reset on refuse)
  let pending = null;       // { at, kind, index }
  let closed = false;
  let generation = 0;
  let kilnAnsweredFor = null; // forWave this view already answered, so the strip hides at once
  let kilnSig = '';           // the offer the strip last painted (tick's dirty check)

  function emit(event, payload) {
    if (bus && typeof bus.emit === 'function') bus.emit(event, payload);
  }

  function close(reason) {
    if (closed) return;
    closed = true;
    if (typeof onClose === 'function') onClose(reason);
  }

  function buildCard(face, index) {
    const card = make(doc, 'button', 'pc__card');
    card.type = 'button';
    card.dataset.index = String(index);
    if (index === 0) card.dataset.padPrimary = 'true';
    card.dataset.nodeId = face.id;
    card.dataset.frame = face.frame;
    card.dataset.branch = face.kind === 'evolution' ? 'evolution' : face.branches[0].id;
    card.style.setProperty('--pc', face.color);
    const ink = pilotCardInk(face);
    if (ink) card.style.setProperty('--pc-flood', ink);
    const key = make(doc, 'span', 'pc__key');
    const top = make(doc, 'span', 'pc__top');
    const label = face.kind === 'node' ? face.branches[0].name : face.tag;
    top.append(branchStamp(doc, card.dataset.branch), make(doc, 'span', 'pc__branch', label));
    if (face.rank) {
      const { held, max } = face.rank;
      const pips = buildPips(doc, { held, total: max, wrapClass: 'pc__pips', pipClass: 'pc__pip', keepNext: true });
      pips.wrap.dataset.rank = `${held + 1}/${max}`;
      pips.wrap.setAttribute('aria-hidden', 'true');
      top.appendChild(pips.wrap);
    }

    const art = make(doc, 'span', 'pc__art');
    art.setAttribute('aria-hidden', 'true');
    hangPoster(doc, art, face);
    const body = make(doc, 'span', 'pc__body');
    const name = make(doc, 'strong', 'pc__name', face.name);
    const text = make(doc, 'span', 'pc__text');
    body.append(name, text);
    const opening = firstSwarmBreak && !state.run?.pilot?.nodes?.length;
    const action = opening && make(doc, 'span', 'pc__action');
    if (action) body.appendChild(action);
    const join = joiningLine(face);
    if (join) {
      const link = make(doc, 'span', 'pc__composes');
      if (face.composes) {
        const pair = face.composes.pair;
        link.append(make(doc, 'strong', 'pc__pair', pair), make(doc, 'span', '', join.slice(pair.length)));
      } else link.textContent = join;
      body.appendChild(link);
    }
    const foot = make(doc, 'span', 'pc__foot');
    const takeEl = make(doc, 'span', 'pc__take', 'Take');
    foot.append(key, takeEl);
    let reading, figures;
    if (face.volley) foot.appendChild(volleyChange(doc, face.volley));
    else if (face.change) {
      reading = make(doc, 'span', 'pc__change');
      figures = make(doc, 'span', '');
      foot.appendChild(reading);
    }
    const plate = make(doc, 'span', 'pc__plate');
    plate.append(top, art, body, foot);
    card.appendChild(plate);
    const rank = face.rank ? ` ${face.tag}.` : '';
    cardPrints[index] = (device, cap) => {
      key.textContent = cap;
      const copy = swarmPickControls(state, face, device, opening);
      text.textContent = copy.text;
      if (action) action.textContent = copy.cue;
      if (reading) {
        // Narrow cards may wrap the label, but keep both figures together.
        const split = copy.change.indexOf(' ') + 1;
        reading.textContent = copy.change.slice(0, split);
        figures.textContent = copy.change.slice(split);
        reading.appendChild(figures);
      }
      const change = copy.change ? ' ' + copy.change.replace('→', 'to') + '.' : '';
      const about = [copy.text + change, copy.cue, join].filter(Boolean).join(' ');
      card.setAttribute('aria-label', `${index + 1}. ${face.name}.${rank} ${face.branchLine}. ${about}`);
    };

    // Touch browsers can deliver a click to the original card even after
    // dragging outside it (implicit capture). A keyboard/pad click has detail 0.
    let touchStart = null, dragged = false;
    card.addEventListener('pointerdown', ev => {
      dragged = false;
      touchStart = ev.pointerType === 'touch' ? { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY } : null;
    });
    const checkDrag = ev => {
      if (touchStart && touchStart.pointerId === ev.pointerId &&
        Math.hypot(ev.clientX - touchStart.x, ev.clientY - touchStart.y) > 14) dragged = true;
    };
    card.addEventListener('pointermove', checkDrag);
    card.addEventListener('pointerup', ev => { checkDrag(ev); touchStart = null; });
    card.addEventListener('pointercancel', () => { dragged = true; touchStart = null; });
    card.addEventListener('click', ev => {
      if (cards[index] !== card || (dragged && ev?.detail !== 0)) return;
      choose(index);
    });
    cardTakes[index] = takeEl;
    return card;
  }

  function clearChosenState() {
    pending?.finishStrike?.(true);
    delete hand.dataset.struck;
    for (let i = 0; i < cards.length; i += 1) {
      delete cards[i].dataset.chosen;
      if (cardTakes[i]) cardTakes[i].textContent = 'Take';
    }
  }

  function kilnOfferOf() {
    const r = state.run;
    return !firstSwarmBreak && r?.phase === 'draft' ? r.telemetry?.kilnOffer || null : null;
  }

  function paintKilnBet() {
    const offer = kilnOfferOf();
    const sig = offer ? `${offer.id}:${offer.forWave}` : '';
    const show = !!offer && offer.forWave !== kilnAnsweredFor && !!kilnBreathLine(offer);
    kilnStrip.hidden = !show;
    if (show && sig !== kilnSig) kilnLine.textContent = kilnBreathLine(offer);
    if (show) kilnTakeKey.textContent = getPromptDevice() === 'touch' ? 'TAP'
      : getPromptDevice() === 'gamepad' ? gamepadGlyphForName('accept', getGamepadGlyphSet()) : 'B';
    kilnSig = sig;
    return show;
  }

  /** Answer Kiln's bet from the breath (button, tap, B key, or the pad focus layer on the buttons). */
  function takeKilnBet(choice) {
    if (closed) return false;
    const offer = kilnOfferOf();
    if (!offer || offer.forWave === kilnAnsweredFor) return false;
    const pick = choice === 'pass' ? 'pass' : offer.id;
    kilnAnsweredFor = offer.forWave;
    emit(KILN_BET_INTENT, { eventId: 'kiln', wave: offer.forWave, runToken: run?.retireToken, choice: pick });
    paintKilnBet();
    return true;
  }

  kilnTake.addEventListener('click', () => { takeKilnBet(); });
  kilnPass.addEventListener('click', () => { takeKilnBet('pass'); });

  function confirmPrint() {
    const print = pending?.print;
    if (!print) return;
    pending.print = null;
    print();
  }

  function render() {
    if (closed) return false;
    const pilot = state.run?.pilot;
    const accepted = pending?.kind === 'card' && pilot?.banked < current.banked;
    if (accepted) confirmPrint();
    // A Swarm break deals its next hand in the same answer, and may leave a spare pick banked with
    // no hand: close at once. Elsewhere the next hand can arrive a moment after the pick.
    if (accepted && pilot.banked > 0 && !pilot.offer?.cards?.length && now() - pending.at < 300
      && !(run?.ruleset === 'swarm' && run.phase === 'draft')) return true;
    const next = readPilotHand(state, current);
    if (!next) {
      // The hand is finished. Kiln's bet never keeps the screen up: ignoring it is the default.
      close('done');
      return false;
    }
    const fresh = !current || accepted || next.signature !== current.signature;
    if (fresh) {
      // Carry the chosen column across the deal. Leave a pilot who deliberately
      // moved to Re-roll or Later on that control.
      const active = doc?.activeElement;
      const column = cards.indexOf(active);
      // The screen manager owns opening focus after the hidden mount becomes
      // visible. Standalone hands and subsequent deals own their own focus.
      const focusInHand = current ? column >= 0 || !active || active === doc.body
        : host?.dataset?.screen !== PILOT_CARDS_SCREEN_ID;
      const pick = pending?.index ?? Math.max(0, column);
      generation += 1;
      // The next hand takes over this space. Only the final stamp rides
      // back into flight. A reroll simply deals the replacements.
      pending?.finishStrike?.();
      delete hand.dataset.struck;
      hand.replaceChildren();
      cardTakes = [];
      cardPrints.length = 0;
      cards = next.faces.map((face, index) => buildCard(face, index));
      for (const card of cards) hand.appendChild(card);
      hand.dataset.count = String(cards.length);
      hand.dataset.generation = String(generation);
      pending = null;
      status.textContent = '';
      if (focusInHand) {
        const target = cards[Math.min(pick, cards.length - 1)];
        target?.focus?.({ preventScroll: true });
      }
    }
    // Changing hands must not redeal the cards or discard the pad's current focus.
    const device = getPromptDevice();
    const revision = getGamepadPromptRevision();
    if (fresh || device !== lastDevice || revision !== lastPadRevision) {
      lastDevice = device;
      lastPadRevision = revision;
      const cap = (kb, button) => device === 'touch' ? 'TAP'
        : device === 'gamepad' ? gamepadGlyphForName(button, getGamepadGlyphSet()) : kb;
      rerollKey.textContent = cap('R', 'action');
      laterKey.textContent = cap('Esc', 'alt');
      cardPrints.forEach((print, index) => print(device, cap(String(index + 1), 'accept')));
    }
    current = next;
    kicker.textContent = next.level != null ? `Level ${next.level}` : 'Level up';
    title.textContent = 'Pick one';
    sub.textContent = next.banked <= 1 ? ''
      : firstSwarmBreak ? `${next.banked - 1} saved for later`
      : run?.ruleset === 'swarm' ? `${next.banked} picks banked` : `${next.banked} picks waiting`;
    rerollPrice.textContent = next.exhausted ? 'No new cards' : scrapWord(next.price);
    rerollPrice.className = 'pc__price';
    reroll.setAttribute('aria-disabled', next.canReroll ? 'false' : 'true');
    reroll.title = next.exhausted ? 'No new cards available' : next.canReroll ? '' : `Re-roll needs ${scrapWord(next.price)}`;
    // SWARM-FIRST-RUN-1 — a reward screen never leads with a shortfall: the purse reads the
    // same whether the re-roll is affordable or not. The price lives on the re-roll word
    // itself; if the player presses it short, the status line says so then.
    purse.textContent = scrapWord(next.credits);
    purse.className = 'pc__purse';
    paintHeldRanksStrip(heldStrip, state.run);
    paintKilnBet();
    return true;
  }

  function choose(index) {
    if (closed || !current || !Number.isInteger(index) || index < 0 || index >= current.faces.length) return false;
    if (pending) return false;
    pending = { kind: 'card', at: now(), index };
    if (state.run?.ruleset === 'swarm') {
      const face = current.faces[index];
      pending.print = preparePickPrint(doc, cards[index], pilotCardInk(face) || face.color, face.name);
    }
    // Answer the press immediately while waiting for the owner.
    pending.finishStrike = sendHandAway(cards, doc, cards[index]);
    cards[index].dataset.chosen = '1';
    cardTakes[index].textContent = 'Taken';
    if (pending.finishStrike) hand.dataset.struck = '1';
    // The stamp comes down on the one you took. Swarm's rank receipt strikes it, heavier for each rank held;
    // a Tumbler refit is no rank, so nothing answers for it but this.
    if (state.run?.ruleset !== 'swarm' || current.faces[index].id === SWARM_TUMBLER_OFFER.id) emit('audio:cue', { id: 'sfx_card_taken', gain: 0.72 });
    // A reduced-motion pick stays on the original button and has no departing chains.
    if (pending.finishStrike && current.faces.length > 1) {
      emit('audio:cue', { id: 'sfx_card_chain_rattle', gain: 0.36 });
    }
    emit(PILOT_CARD_INTENT, { index, ...handIdentity() });
    return true;
  }

  function handIdentity() {
    return run?.ruleset === 'swarm' && run.retireToken != null
      ? { runToken: run.retireToken, wave: run.wave, banked: current.banked, rerolls: current.rerolls } : {};
  }

  function doReroll() {
    if (firstSwarmBreak || closed || !current || pending) return false;
    if (!current.canReroll) {
      status.textContent = current.exhausted ? 'No new cards available.'
        : `Re-roll needs ${scrapWord(current.price)} — you have ${scrapWord(current.credits)}.`;
      cue('deny');
      return false;
    }
    pending = { kind: 'reroll', at: now() };
    cue('move');
    emit(PILOT_REROLL_INTENT, handIdentity());
    return true;
  }

  function dismiss(reason = 'later') {
    if (!firstSwarmBreak && pending?.kind !== 'card') close(reason);
  }

  reroll.addEventListener('click', () => { doReroll(); });
  later.addEventListener('click', () => dismiss('later'));

  // The owner's refusals, in words (OVH-01a2 receipts). The 1.5 s give-up below stays as the
  // fallback for an intent nobody answered.
  const CARD_REFUSAL = Object.freeze({
    no_offer: 'That hand has closed.',
    invalid_index: 'That card is no longer in the hand.',
    not_eligible: 'That card can no longer be taken.',
  });
  const unsubs = [];
  const refreshControls = () => { lastDevice = null; };
  if (firstSwarmBreak) unsubs.push(onPromptControlsChanged(refreshControls));
  if (bus && typeof bus.on === 'function') {
    const listen = (event, fn) => { const off = bus.on(event, fn); if (typeof off === 'function') unsubs.push(off); };
    if (firstSwarmBreak) listen('settings:changed', refreshControls);
    listen('run:pilotCardChosen', (p) => {
      if (!closed && pending?.print && p?.nodeId === current.faces[pending.index].id) confirmPrint();
    });
    listen('run:pilotCardRejected', (p) => {
      if (closed || !pending || pending.kind !== 'card') return;
      clearChosenState();
      pending = null;
      status.textContent = CARD_REFUSAL[p && p.reason] || 'That pick was refused.';
      cue('deny');
    });
    listen('run:pilotRerollRejected', (p) => {
      if (closed || !pending || pending.kind !== 'reroll') return;
      pending = null;
      status.textContent = p && p.reason === 'insufficient_credits'
        ? `Re-roll needs ${scrapWord(p.price ?? PILOT_REROLL_SCRAP)} — you have ${scrapWord(p.credits ?? 0)}.`
        : p && p.reason === 'nothing_eligible' ? 'Nothing else can be dealt.' : 'The re-roll was refused. No Scrap was spent.';
      cue('deny');
    });
  }

  /** Keyboard: 1/2/3 take, R re-rolls, Esc sends the breath away. Returns true when it owned the key. */
  function key(ev) {
    if (closed || !ev || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
    const k = ev.key;
    // The number row by position: on a French keyboard it types accents until Shift is held.
    // The number pad goes by what it types: with Num Lock off its 2 is the down arrow.
    const digit = /^Digit([1-3])$/.exec(ev.code || '') || /^([1-3])$/.exec(k || '');
    // Never let key repeat choose from the next hand after the confirmation finishes.
    if (ev.repeat && (digit || ['r', 'R', 'b', 'B', 'Enter', ' '].includes(k))) {
      ev.preventDefault?.();
      return true;
    }
    if (digit) {
      const index = Number(digit[1]) - 1;
      if (index < (current ? current.faces.length : 0)) { choose(index); return true; }
      return true; // a digit with no card is still this screen's, never flight's ordnance key
    }
    // Focus normally supplies the button's native Enter click. Cover the
    // first frame while the screen manager is still seating opening focus.
    if (k === 'Enter' && (!doc.activeElement || doc.activeElement === doc.body || doc.activeElement === host)) {
      ev.preventDefault?.();
      return choose(0);
    }
    if (k === 'r' || k === 'R') { doReroll(); return true; }
    if ((k === 'b' || k === 'B') && kilnOfferOf()) { takeKilnBet(); return true; }
    if (k === 'Escape') { dismiss('later'); return true; }
    return false;
  }

  /** Only an unanswered intent expires. Reading a hand never spends or skips it. */
  function tick(nowMs = now()) {
    if (closed) return false;
    // An idle, open hand has no work. The modal may stay up indefinitely,
    // so don't recreate card faces, held-rank pips or accessible text every frame.
    const run = state.run;
    const pilot = run?.pilot;
    const offer = pilot?.offer;
    const kilnNow = kilnOfferOf();
    const kilnNowSig = kilnNow ? `${kilnNow.id}:${kilnNow.forWave}` : '';
    if (!pending && current && current.banked === pilot?.banked && current.level === run.level
      && current.credits === run.credits && current.rerolls === (offer?.rerolls || 0)
      && offer?.cards?.length === current.ids.length && current.ids.every((id, i) => offer.cards[i] === id)
      && kilnNowSig === kilnSig
      && getPromptDevice() === lastDevice && getGamepadPromptRevision() === lastPadRevision) return true;
    if (!render()) return false;
    if (pending && nowMs - pending.at > PENDING_GIVE_UP_MS) {
      status.textContent = pending.kind === 'card'
        ? 'That pick did not register — press it again.'
        : 'The re-roll did not go through. No Scrap was spent.';
      if (pending.kind === 'card') clearChosenState();
      pending = null;
    }
    return !closed;
  }

  function focusIndex(delta) {
    if (!cards.length) return;
    const active = doc.activeElement;
    const at = cards.indexOf(active);
    const to = at < 0 ? 0 : (at + delta + cards.length) % cards.length;
    if (typeof cards[to].focus === 'function') cards[to].focus();
  }

  function destroy() {
    closed = true;
    while (unsubs.length) { try { unsubs.pop()(); } catch { /* a bus already torn down */ } }
    if (root.parentNode) root.parentNode.removeChild(root);
    if (!doc.querySelector?.('[data-pilot-cards]')) doc.body?.classList?.remove('sf-pilot-cards');
  }

  render();
  return {
    root, render, tick, choose, reroll: doReroll, dismiss, key, destroy, focusIndex, takeKilnBet,
    get cards() { return cards; },
    get hand() { return current; },
    get closed() { return closed; },
    elements: { kicker, title, sub, hand, heldStrip, kilnStrip, kilnLine, kilnTake, kilnPass, status, reroll, rerollPrice, purse, later },
  };
}

// ---------------------------------------------------------------------------------------------
// The breath: a modal screen, pushed over the between-round draft.

let screenState = null;

export const pilotCardsScreen = {
  id: PILOT_CARDS_SCREEN_ID,
  // Not a locked surface: Esc is this screen's own "Later" (it leaves the pick banked), so the
  // input owner must reach onEscape instead of trapping the key.
  data: {},

  mount(rootEl, ctx) {
    this.dispose();
    rootEl.innerHTML = '';
    rootEl.classList.add('pc-screen');
    rootEl.dataset.kReady = '0';
    const doc = rootEl.ownerDocument || globalThis.document;
    screenState = { ctx, rootEl, doc, view: null, timer: null, padHeld: { x: false } };
    this._build();
    rootEl.dataset.kReady = '1';
  },

  _build() {
    const s = screenState;
    if (!s) return;
    if (s.view) { s.view.destroy(); s.view = null; }
    const { ctx, rootEl, doc } = s;
    s.view = createPilotCardsView({
      state: ctx.state, bus: ctx.bus, host: rootEl, doc,
      onClose: (reason) => {
        if (ctx.bus && typeof ctx.bus.emit === 'function') {
          const run = ctx.state.run;
          if (reason === 'later') {
            ctx.bus.emit(PILOT_BREATH_END_INTENT, { later: true, wave: run.wave, runToken: run.retireToken });
          }
          ctx.bus.emit('ui:closeScreen', { id: PILOT_CARDS_SCREEN_ID });
        }
      },
    });
  },

  onShow(ctx) {
    const s = screenState;
    if (!s) return;
    if (ctx) s.ctx = ctx;
    // A screen re-shown after being hidden gets a fresh breath and a fresh read of the run.
    if (s.view && s.view.closed) this._build();
    else s.view?.render();
    cue('open');
    // The pick confirmation rides the UI frame clock while the modal holds the fight.
    if (s.timer) s.timer();
    s.timer = onUiFrame((nowMs) => s.view?.tick(nowMs));
    s.view?.tick();
  },

  onHide() {
    const s = screenState;
    if (!s) return;
    if (s.timer) { s.timer(); s.timer = null; }
  },

  /** The input owner's lane for 1/2/3, R and Esc (src/ui/input.js routes modal keys here). */
  onKey(ev) {
    const s = screenState;
    if (!s || !s.view) return false;
    return s.view.key(ev) === true;
  },

  /**
   * Esc is this screen's own "Later": src/ui/input.js intercepts Escape before onKey, so the
   * dismissal must live here. Returning true keeps the manager from popping the screen itself
   * and stops the same key reaching flight.
   */
  onEscape() {
    const s = screenState;
    if (!s || !s.view) return false;
    s.view.dismiss('later');
    return true;
  },

  /** Pad: X re-rolls, Y sends the breath away (A / D-pad are the shared focus layer). */
  onPadButton(name, st) {
    const s = screenState;
    if (!s || !s.view || !st || !st.pressed) return;
    if (name === 'x') s.view.reroll();
    else if (name === 'y') s.view.dismiss('later');
  },

  dispose() {
    const s = screenState;
    if (!s) return;
    if (s.timer) s.timer();
    if (s.view) s.view.destroy();
    screenState = null;
  },
};

// ---------------------------------------------------------------------------------------------
// The controller survivalHud ticks. No per-frame DOM work: it reads state, and acts on edges.

function liveSurvival(state) {
  const run = state && state.run;
  return run && run.kind === 'survival' && run.phase !== 'inactive' && run.phase !== 'ended'
    && run.phase !== 'victory' ? run : null;
}

function screenStackOf(state) {
  const stack = state && state.ui && state.ui.screenStack;
  return Array.isArray(stack) ? stack : [];
}

/**
 * Is this the between-round stop where the cards belong? Over the armory when it is up (the
 * Bench round, or a ruleset that still shops every wave); and, for a Swarm round with no armory,
 * over the room itself while the run waits in `draft` for the breath to end.
 */
export function breathStop(run, stack) {
  if (run?.phase !== 'draft') return false;
  return stack.at(-1) === 'crucibleDraft'
    || (run.ruleset === 'swarm' && stack.length === 0);
}

// The cleared floor gives the pilot time to read the next champion's tell.
// Keep that advance warning out of the first seconds of the fight.
export function swarmFloorForecast(run, settings) {
  const wave = run.wave;
  const next = !run.telemetry?.circuit && !run.arenaMutators?.includes?.('heavies_only')
    ? swarmCourseWords(swarmCourseFor(wave + 1, run.arenaId), settings, run) : null;
  const boss = next && !next.foundryStage && swarmNextBossFor(wave, run.arenaId);
  const ahead = boss?.distance === SWARM_CHAMPION_LEAD_WAVES;
  return {
    // The permanent NEXT ROUND plate already has the name. Give this space to the move.
    headline: next?.twist || `Round ${wave + 1}`,
    detail: ahead ? `Round ${boss.wave} · ${boss.label}. ${boss.line || ''}`.trim() : '',
  };
}

/**
 * The run HUD opens a waiting hand once per break. After round one the pick launches
 * round two. On later ordinary breaks the player can fly and shop until accepting.
 */
export function createPilotBreathController({ state, bus }) {
  let breathKey = null;       // the draft this breath was already pushed for
  let latest = state;         // the state the run HUD last ticked with
  let breathPoll = null;
  let advanceWave = null;
  const advanceId = 'swarm:next-round';
  function clearAdvance() {
    if (advanceWave == null) return;
    getPromptDeck()?.resolveDecision(advanceId);
    advanceWave = null;
  }
  function offerAdvance(run) {
    if (!swarmFloorOpen(run)) return clearAdvance();
    const { wave, retireToken: runToken } = run;
    const bet = kilnOfferOfRun(run);
    const signature = `${wave}:${bet?.id || ''}`;
    if (advanceWave === signature) return;
    const deck = getPromptDeck();
    if (!deck) return;
    advanceWave = signature;
    const forecast = swarmFloorForecast(run, latest?.settings);
    // On a pad A is Pull and B is Shove, and the floor is still in play. Neither may start a round.
    // Swarm leaves D-pad right and left free.
    const choices = [{ id: 'next', label: `Round ${wave + 1}`, accept: true, pad: 'cargo' }];
    if (bet) choices.push({ id: 'bet', label: kilnBreathLine(bet), pad: 'mine' });
    deck.offerDecision({
      id: advanceId, sender: 'ROUND CLEAR', ...forecast,
      choices,
      onChoose(id) {
        if (id === 'bet') {
          bus.emit(KILN_BET_INTENT, { eventId: 'kiln', wave: bet.forWave, runToken, choice: bet.id });
          return;
        }
        deck.resolveDecision(advanceId);
        bus.emit(PILOT_BREATH_END_INTENT, { wave, runToken });
      },
    });
  }
  const offs = [];

  // THE BREATH WHILE PAUSED. The run HUD's tick is a simulation system: it stops the moment the
  // between-round draft pauses the game, so a tick-only check never sees the draft go up (found in
  // a played round: level 4, three picks banked, a hand dealt, no cards). The draft's own events
  // still fire, so the opening is caught here, and a short wall-clock poll waits until the draft
  // is actually on the stack before pushing the cards on top of it.
  function tryBreath(st = latest) {
    const run = liveSurvival(st);
    if (run?.phase !== 'draft') return false;
    const stack = screenStackOf(st);
    if (stack.includes(PILOT_CARDS_SCREEN_ID)) return true;
    if (!breathStop(run, stack) || swarmFloorOpen(run)) return false;
    const key = `${run.retireToken ?? run.seed}:${run.wave}`;
    if (breathKey === key) return true;
    if (!readPilotHand(st)) return false;
    breathKey = key;
    if (bus && typeof bus.emit === 'function') bus.emit('ui:pushScreen', { id: PILOT_CARDS_SCREEN_ID });
    return true;
  }
  function stopBreathPoll() { if (breathPoll) { breathPoll(); breathPoll = null; } }
  function startBreathPoll() {
    stopBreathPoll();
    // Waits on the UI frame clock for the screen stack to settle, bounded at ~3 s; then the
    // next tick or draft retries.
    const until = Date.now() + 3000;
    breathPoll = onUiFrame(() => {
      if (tryBreath() || Date.now() >= until) { breathPoll = null; return false; }
      return true;
    });
  }
  if (bus && typeof bus.on === 'function') {
    const listen = (event, fn) => { const off = bus.on(event, fn); if (typeof off === 'function') offs.push(off); };
    listen('run:started', () => { stopBreathPoll(); clearAdvance(); breathKey = null; });
    listen('run:ended', () => { stopBreathPoll(); clearAdvance(); });
    listen('run:draftOffered', () => { startBreathPoll(); });
    listen('ui:pushScreen', (p) => {
      if (p && p.id === 'crucibleDraft') startBreathPoll();
    });
  }

  function tick(st = state) {
    if (st) latest = st;
    if (advanceWave != null || st?.run?.phase === 'draft') offerAdvance(liveSurvival(st));
    tryBreath(st);
  }

  function destroy() {
    clearAdvance();
    stopBreathPoll();
    while (offs.length) { try { offs.pop()(); } catch { /* bus already gone */ } }
    breathKey = null;
  }

  return { tick, destroy };
}
