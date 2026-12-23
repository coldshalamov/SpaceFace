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
import { pilotBendGroupFor, pilotBendWarning, getPilotCard, PILOT_EVOLUTIONS, PILOT_EVOLUTION_BRANCH_POINTS, PILOT_BRANCHES, PILOT_REROLL_SCRAP, pilotPoints, activePilotRecord, pilotRedrawPool } from '../data/pilotTree.js';
import {
  TELEKINESIS_MIN_AREA_WU2, TELEKINESIS_MAX_BOXES, TELEKINESIS_COLD_GRIP_STRONG_MIND_RANK,
  telekinesisMaxBoxes, telekinesisLevelFor, telekinesisLevelRow, telekinesisRechargeS, telekinesisDeltaV,
} from '../data/telekinesis.js';
import { SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_WIDE_ID, SWARM_RANK_MIND_ID, swarmShotRank, isSwarmRankCardId, partnersOf, pilotRankIn, swarmRankStep, swarmRunRank, swarmRankCapFor, swarmRankCardIds, SWARM_RANK_META, SWARM_BUILD_FAMILY_ORDER } from '../data/swarmRanks.js';
import { SWARM_TUMBLER_OFFER, swarmLegendaryById } from '../data/swarmDraft.js';
import { fittingName } from '../data/survivalDraft.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { swarmDealLessonFrom, kilnWagerRow } from '../data/swarmCourseCast.js';
import { swarmFloorOpen } from '../data/swarmFloor.js';
import { isSwarmBossWave } from '../data/swarmMode.js';
import { getPromptDeck } from './promptDeck.js';
import { swarmChampionPreviewLine } from '../data/swarmJuice.js';
import { dpIcon } from './deckplate/icons.js';
import { cue, stack, row, grid } from './kit/index.js';
import { onUiFrame } from './uiFrameClock.js';
import { pilotCardArtSvg } from './pilotCardArt.js';
import { PILOT_CARDS_CSS, PILOT_CARDS_STYLE_ID } from './pilotCardsCss.js';
import { injectPilotCardsHang, sendHandAway } from './pilotCardsHang.js';
import { pilotCardInk, pilotCardPosterUrl } from './pilotCardPosters.js';
import { injectOrrery } from './orrery/tokens.js';
import { POWER_STRIP, powerKeyLabel } from './powerRail.js';
import { getPromptDevice, getGamepadGlyphSet, getGamepadPromptRevision } from './bindings.js';
import { pickWords, verbChipKey } from './controlPrompts.js';
import { gamepadGlyphForName } from '../systems/gamepad.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';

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
const PICK_CONFIRM_MS = 300;
const PICK_PIP_FILL_MS = 180;

// One colour and one icon per branch. The branch NAME always prints beside the colour, so colour
// is never the only channel.
export const BRANCH_LOOK = Object.freeze({
  gunner: Object.freeze({ color: '#f2b950', icon: 'weapon' }),
  bruiser: Object.freeze({ color: '#ff6f4a', icon: 'repel' }),
  rigger: Object.freeze({ color: '#4fd3e8', icon: 'line' }),
  conjurer: Object.freeze({ color: '#b68cff', icon: 'well' }),
  juggernaut: Object.freeze({ color: '#86d96f', icon: 'shield' }),
  ghost: Object.freeze({ color: '#9fb6dc', icon: 'offline' }),
  trader: Object.freeze({ color: '#e7c873', icon: 'cargo' }),
  prospector: Object.freeze({ color: '#dba466', icon: 'mining' }),
  builder: Object.freeze({ color: '#8fc7a8', icon: 'industry' }),
});
export const EVOLUTION_LOOK = Object.freeze({ color: '#ffd77a', icon: 'spark' });
const BRANCH_BY_ID = new Map(PILOT_BRANCHES.map((branch) => [branch.id, branch]));
const PIP_COUNT = 6;

const TIER_TAG = Object.freeze({ 1: 'Tier 1', 2: 'Tier 2', 3: 'Tier 3', capstone: 'Capstone' });

function branchRead(state, branchId) {
  const branch = BRANCH_BY_ID.get(branchId);
  return { id: branchId, name: branch ? branch.name : String(branchId), points: pilotPoints(state, branchId) };
}

// Which power a card bends, so the face can show that power's key and icon. Telekinesis cards
// (the Powers branch's new nodes) name the right-mouse power; Rigger cards bend the Line; the
// number-row cards (the tree's own bend groups) say which of 1-5 they reshape; the rest of the
// Powers branch bends all of them.
const BEND_POWER_ID = Object.freeze({ pull: 'pull', shove: 'shove', pin: 'pin', bomb: 'bomb', rig: 'plow' });
const POWER_OF_CARD = Object.freeze({
  conjurer_telekinesis: 'telekinesis', conjurer_strong_mind: 'telekinesis', conjurer_wide_mind: 'telekinesis', conjurer_wide_mind_rank: 'telekinesis',
  conjurer_cold_grip: 'telekinesis', conjurer_shatter: 'telekinesis', conjurer_kindling: 'telekinesis',
  conjurer_avalanche: 'plow',
});

/** `{ id, name, key, icon }` of the power a node bends, or null (Guns, Knockback, trade...). */
export function pilotCardPower(state, card) {
  if (!card || card.kind === 'evolution') return null;
  const bend = pilotBendGroupFor(card.id);
  let id = POWER_OF_CARD[card.id] || (bend && BEND_POWER_ID[bend.power]) || null;
  if (!id && card.branch === 'rigger') id = 'line';
  if (!id && card.branch === 'conjurer') id = 'all';
  if (!id) return null;
  const device = getPromptDevice();
  if (id === 'all') {
    if (device !== 'kbm') return { id, name: 'Every power', key: 'ALL', icon: 'well' };
    const first = powerKeyLabel(state, 'pull');
    const last = powerKeyLabel(state, 'plow');
    return { id, name: 'Every power', key: first && last ? `${first}–${last}` : 'Powers', icon: 'well' };
  }
  const power = POWER_STRIP.find((p) => p.id === id);
  if (!power) return null;
  const key = device === 'kbm' ? powerKeyLabel(state, id) : verbChipKey(state, power.action);
  return { id, name: power.name, key, icon: power.icon };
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

// The legendaries' own painted emblems (AST-X3 row 9): alpha WebPs at 48 and 96 px, keyed by the
// catalog id. A legendary with no painted emblem (Second Sun) keeps the spark icon.
const LEGENDARY_EMBLEM_IDS = new Set(['domino', 'graviton_heart', 'volatile_hulls', 'bumper_walls', 'chain_feeder', 'echo']);
const LEGENDARY_EMBLEM_ROOT = 'assets/ui/generated/legendary-x3/';
function legendaryEmblem(row) {
  if (!row || !LEGENDARY_EMBLEM_IDS.has(row.id)) return null;
  return {
    src: runtimeAssetUrl(`${LEGENDARY_EMBLEM_ROOT}48/${row.id}.webp`, import.meta.url),
    src2x: runtimeAssetUrl(`${LEGENDARY_EMBLEM_ROOT}96/${row.id}.webp`, import.meta.url),
  };
}

// A held branch can turn today's offer into a named build. Show the closest
// reachable pair after this pick. Unlocking a future card never grants its effect.
const BUILD_PLAY = {
  evolution_orbital_saw: 'Swing wide. Fire down the Line.',
  evolution_wrecking_ball: 'Throw one ship through a pack.',
  evolution_freight_train: 'Tow a wreck through their flank.',
  evolution_meteor_shower: 'Fire your wall of rock.',
  evolution_black_hole: 'Cloak. Leave a well behind.',
  evolution_pile_driver: 'Ram one ship through the pack.',
};
function nextBuild(pilot, card) {
  let best = null;
  for (const evo of PILOT_EVOLUTIONS) {
    if (!evo.requires.includes(card.branch) || pilot?.nodes?.includes(evo.id)) continue;
    const partner = evo.requires.find(id => id !== card.branch);
    if (!(pilot?.points?.[partner] > 0)) continue;
    const needs = [];
    let total = 0;
    for (const id of evo.requires) {
      const short = PILOT_EVOLUTION_BRANCH_POINTS - (pilot.points[id] || 0) - Number(id === card.branch);
      if (short > 0) { total += short; needs.push(BRANCH_BY_ID.get(id).name + ' +' + short); }
    }
    if (!best || total < best.total) best = { evo, total, needs };
  }
  if (!best) return null;
  const { evo, needs } = best;
  const cost = needs.length ? 'still needs ' + needs.join(', ') : 'can appear next';
  return evo.name + ' · ' + cost + '. ' + BUILD_PLAY[evo.id];
}

function mindPreview(state, id) {
  if (id === SWARM_RANK_WIDE_ID) {
    const before = telekinesisMaxBoxes(state);
    return before >= TELEKINESIS_MAX_BOXES ? before + ' boxes · full capacity.'
      : before + ' → ' + (before + 1) + ' boxes per throw. Same strength.';
  }
  if (id === 'conjurer_wide_bore') return 'Aim farther. Cover more ground. Same throw strength.';
  if (id !== SWARM_RANK_MIND_ID) return null;
  const level = telekinesisLevelFor(state);
  const next = telekinesisLevelRow(level + 1).level;
  const side = Math.sqrt(TELEKINESIS_MIN_AREA_WU2);
  const box = [{ x0: 0, z0: 0, x1: side, z1: side }];
  const speed = n => Math.round(telekinesisDeltaV(n, box, { type: 'ship', mass: 16 }));
  const freeze = level === TELEKINESIS_COLD_GRIP_STRONG_MIND_RANK ? ' Freezes on throw.' : '';
  return 'Tight box, 16-mass drone · ' + speed(level) + ' → ' + speed(next) + ' wu/s. ' + telekinesisRechargeS(next) + ' s recharge.' + freeze;
}

/** What a banked shot or a stronger grip does to the next round that tells them apart, or null. */
function dealPayoff(state, id) {
  const path = id === SWARM_RANK_BOUNCE_ID ? 'bank' : id === SWARM_RANK_MIND_ID ? 'grip' : null;
  const run = state?.run;
  if (!path || run?.ruleset !== 'swarm' || !Number.isInteger(run.wave)) return null;
  const lesson = swarmDealLessonFrom(run.wave + 1, run.arenaId);
  return lesson ? `Round ${lesson.round} · ${lesson[path]}` : null;
}

/** One card's face: everything the screen prints, from the engine's own record. Pure. */
export function pilotCardFace(state, id) {
  if (id === SWARM_TUMBLER_OFFER.id) {
    return {
      id,
      name: fittingName(SWARM_TUMBLER_OFFER.defId),
      text: SWARM_TUMBLER_OFFER.blurb,
      kind: 'weapon',
      frame: 'standard',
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
      tier: null,
      frame: 'legendary',
      final: false,
      tag: 'Legendary',
      bend: null,
      power: null,
      color: EVOLUTION_LOOK.color,
      color2: null,
      icon: EVOLUTION_LOOK.icon,
      emblem: legendaryEmblem(legendaryRow),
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
  const second = evolution ? (BRANCH_LOOK[card.requires[1]] || look) : null;
  // A ranked primitive prints the NEXT rank's one line and how far along the ladder it stands:
  // held ranks fill, the rank this pick buys is outlined. "Rank 2 of 3" is the card's tag. The
  // max is the card's own cap (Shot stops at its smaller number), never a global 3.
  const ranked = !evolution && !legendary && isSwarmRankCardId(card.id) && card.maxRank > 1;
  const shot = card.id === SWARM_RANK_SHOT_ID;
  const held = shot ? swarmShotRank(state) : pilotRankIn(record, card.id);
  const rank = ranked
    ? { held: Math.min(card.maxRank - 1, held), max: card.maxRank }
    : null;
  // The composes line (job 01's partner pairs): the first partner this card pairs with that the
  // player already holds in the record, said in the pair's own plain line. Null when none held.
  const partner = legendary ? null : partnersOf(card.id).find((row) => pilotRankIn(record, row.id) > 0);
  const composes = partner
    ? { id: partner.id, name: (getPilotCard(partner.id) || {}).name || partner.id, line: partner.composes }
    : null;
  return {
    id: card.id,
    name: card.name,
    text: mindPreview(state, card.id) || (rank ? swarmRankStep(card.id, rank.held + 1) || card.text : card.text),
    rank,
    volley: shot ? { before: 1 + held, after: 1 + Math.min(card.maxRank, held + 1) } : null,
    composes,
    payoff: dealPayoff(state, card.id),
    prospect: !composes && !legendary && !evolution && !pilotBendGroupFor(card.id) ? nextBuild(record, card) : null,
    kind: legendary ? 'legendary' : evolution ? 'evolution' : 'node',
    tier: evolution || legendary ? null : card.tier,
    frame: legendary ? 'legendary' : evolution ? 'evolution' : (card.tier === 'capstone' ? 'capstone' : 'standard'),
    // The god-mode moments: +1 Shot always, and any pick that buys a card's last rank.
    final: !!rank && (card.id === 'gunner_plus_shot' || rank.held + 1 === rank.max),
    tag: legendary ? 'Legendary' : evolution ? 'Evolution' : (rank ? `Rank ${rank.held + 1} of ${rank.max}` : (TIER_TAG[card.tier] || '')),
    bend: pilotBendWarning(card.id) || null,
    power: legendary ? null : pilotCardPower(state, card),
    color: legendary ? EVOLUTION_LOOK.color : evolution ? (BRANCH_LOOK[card.requires[0]] || look).color : look.color,
    color2: second ? second.color : null,
    icon: legendary ? EVOLUTION_LOOK.icon : look.icon,
    branches,
    // "Knockback 3" — or, for an evolution, both parents: "Guns 5 · Line 5".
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
  const faces = offer.cards.map((id) => pilotCardFace(state, id)).filter(Boolean);
  if (!faces.length) return null;
  const signature = `${faces.map(face => face.id).join('|')}#${offer.rerolls || 0}#${pilot.banked}`;
  const exhausted = previous?.signature === signature ? previous.exhausted : pilotRedrawPool(state).length === 0;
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
  bruiser_knockback: 'Knockback',
  gunner_rapid_fire: 'Rapid Fire',
  rigger_long_reel_rank: 'Long Reel',
  conjurer_strong_mind: 'Strong Mind',
  conjurer_wide_mind_rank: 'Wide Mind',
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
/* The champion preview (fh2-feel-swarm-curve-35): one line under the strip at the break,
   naming the next champion and its trick so the pick is planned around it. Same injection
   as the strip it sits under — the break view is the only surface that carries the line. */
.pc__champion-preview { flex:none; margin:0; max-width:920px; padding:0 16px; text-align:center;
  font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", system-ui, sans-serif);
  font-synthesis:none; font-size:14px; font-weight:700; letter-spacing:.04em; line-height:1.35;
  color:var(--dp-lamp-hot, #ffd98c); }
.pc__champion-preview[hidden] { display:none !important; }
/* Direct kit-stack children shrink below content by default; on the break screen these
   two lines keep their natural height and the hand (the one scroll region) gives way. */
.pc > .pc__champion-preview, .pc > .sf-held-ranks { flex:none; }
/* Kiln's one bet for the next round (FX-R-GAP-BETWEEN-ROUND-PLATE): her line, then one key to
   take it and one to pass. A side line under the hand, never a second card row. */
.pc__kiln { flex:none; display:flex; align-items:center; justify-content:center; flex-wrap:wrap;
  gap:8px 12px; max-width:920px; padding:0 16px; }
.pc__kiln[hidden] { display:none !important; }
.pc__kiln-line { font-size:14px; font-weight:600; letter-spacing:.02em; line-height:1.35;
  color:var(--dp-ink-1, #f2f0ea); margin-right:4px; }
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
  let next = null;
  for (let i = 0; i < total; i += 1) {
    const pip = make(doc, 'span', pipClass);
    if (i < held) pip.dataset.held = '1';
    else if (keepNext && i === held) { pip.dataset.next = '1'; next = pip; }
    wrap.appendChild(pip);
  }
  return { wrap, next };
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

/**
 * One clue about the very next fight. At a boss break name the champion's trick.
 */
export function paintChampionPreviewLine(el, run) {
  if (!el) return false;
  const next = run?.ruleset === 'swarm' && swarmCourseFor(run.wave + 1, run.arenaId);
  const line = next && pickWords(isSwarmBossWave(next.round) ? swarmChampionPreviewLine(run)
    : 'Round ' + next.round + ' · ' + next.name + ' · ' + next.twist);
  el.hidden = !line;
  if (!line) { el._championPreviewLine = ''; return false; }
  if (el._championPreviewLine === line) return true;
  el._championPreviewLine = line;
  el.textContent = line;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-label', line);
  return true;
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
  art.innerHTML = pilotCardArtSvg(face.volley ? { ...face, volley: null, rank: { held: rank } } : face);
  const body = make(doc, 'span', 'sx-rig-card__body');
  body.appendChild(make(doc, 'strong', 'pc__name', face.name));
  const pips = buildPips(doc, { held: rank, total: swarmRankCapFor(id), wrapClass: 'pc__pips', pipClass: 'pc__pip' });
  body.appendChild(pips.wrap);
  body.appendChild(make(doc, 'span', 'sx-rig-card__rank', `Rank ${rank} / ${swarmRankCapFor(id)}`));
  card.append(art, body);
  return card;
}

export function reducedMotionOn(doc) {
  const root = doc && doc.documentElement;
  return !!(root && root.classList && typeof root.classList.contains === 'function'
    && root.classList.contains('sf-reduce-motion'));
}

export function injectPilotCardsCss(doc) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
  try { injectOrrery(doc); } catch (_) { /* shim documents stay safe */ }
  ensureStyle(doc, PILOT_CARDS_STYLE_ID, PILOT_CARDS_CSS);
  injectPilotCardsHang(doc);
}

/** The card's printed poster. The measured diagram stands in for a print that will not load. */
function hangPoster(doc, art, face) {
  const src = pilotCardPosterUrl(face);
  if (!src) { art.innerHTML = pilotCardArtSvg(face); return; }
  const print = make(doc, 'img', 'pc__poster');
  print.alt = '';
  print.draggable = false;
  print.addEventListener('error', () => { art.innerHTML = pilotCardArtSvg(face); }, { once: true });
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
  const championPreview = make(doc, 'p', 'pc__champion-preview');
  championPreview.dataset.championPreview = 'line';
  paintChampionPreviewLine(championPreview, state.run);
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
    root.append(heldStrip, championPreview, kilnStrip, status, bar);
  } else root.appendChild(status);
  if (host && typeof host.appendChild === 'function') host.appendChild(root);

  let lastDevice, lastPadRevision;
  const cardKeys = [];
  let current = null;       // the hand last drawn
  let cards = [];           // the card buttons, in the hand's order
  let cardTakes = [];       // each card's footer action word (updated on press, reset on refuse)
  let nextPips = [];        // each card's outlined pip, if it has one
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
    card.dataset.nodeId = face.id;
    card.dataset.frame = face.frame;
    if (face.final) card.dataset.final = '1';
    card.dataset.branch = face.kind === 'evolution' ? 'evolution' : face.branches[0].id;
    card.style.setProperty('--pc', face.color);
    if (face.color2) card.style.setProperty('--pc2', face.color2);
    const ink = pilotCardInk(face);
    if (ink) card.style.setProperty('--pc-flood', ink);
    const keys = cardKeys[index] = { take: make(doc, 'span', 'pc__key') };

    const top = make(doc, 'span', 'pc__top');
    const icon = make(doc, 'span', 'pc__icon');
    if (face.emblem) {
      // A legendary's painted emblem fills the icon slot; the spark stays for the rest.
      const img = make(doc, 'img', 'pc__emblem');
      img.src = face.emblem.src;
      img.srcset = `${face.emblem.src} 1x, ${face.emblem.src2x} 2x`;
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain';
      icon.appendChild(img);
    } else {
      icon.innerHTML = dpIcon(face.icon, 24);
    }
    const where = make(doc, 'span', 'pc__where');
    const branchLine = make(doc, 'span', 'pc__branch');
    if (face.kind !== 'node') {
      branchLine.textContent = face.branchLine;
    } else {
      const b = face.branches[0];
      branchLine.append(`${b.name}`, make(doc, 'b', '', String(b.points)));
    }
    where.appendChild(branchLine);
    let pipsNode = null;
    if (face.kind === 'node') {
      // A ranked card counts its own ladder (●●○); every other card counts its branch's points.
      // The held-ranks strip builds its pip rows with the same buildPips.
      const held = face.rank ? face.rank.held : face.branches[0].points;
      const built = buildPips(doc, {
        held,
        total: face.rank ? face.rank.max : PIP_COUNT,
        wrapClass: 'pc__pips',
        pipClass: 'pc__pip',
        keepNext: true,
      });
      if (face.rank) built.wrap.dataset.rank = `${face.rank.held + 1}/${face.rank.max}`;
      if (built.next) nextPips[index] = built.next;
      pipsNode = built.wrap;
    }
    top.append(icon, where);
    if (pipsNode) top.appendChild(pipsNode);
    top.appendChild(make(doc, 'span', 'pc__tag', face.tag));

    const art = make(doc, 'span', 'pc__art');
    art.setAttribute('aria-hidden', 'true');
    hangPoster(doc, art, face);

    const body = make(doc, 'span', 'pc__body');
    const name = make(doc, 'strong', 'pc__name', face.name);
    const text = make(doc, 'span', 'pc__text', face.text);
    body.append(name, text);
    if (face.composes) {
      body.appendChild(make(doc, 'span', 'pc__composes', `Combines with ${face.composes.name} — ${face.composes.line}`));
    } else if (face.prospect && !face.payoff) body.appendChild(make(doc, 'span', 'pc__composes', face.prospect));
    if (face.payoff) body.appendChild(make(doc, 'span', 'pc__composes pc__payoff', face.payoff));
    if (face.power) {
      const chip = make(doc, 'span', 'pc__power');
      chip.dataset.power = face.power.id;
      const chipIcon = make(doc, 'span', 'pc__power-icon');
      chipIcon.setAttribute('aria-hidden', 'true');
      chipIcon.innerHTML = dpIcon(face.power.icon, 16);
      keys.power = make(doc, 'kbd', 'pc__power-key');
      chip.append(chipIcon, make(doc, 'span', 'pc__power-name', face.power.name), keys.power);
      body.appendChild(chip);
    }
    if (face.bend) body.appendChild(make(doc, 'span', 'pc__tag pc__tag--bend', face.bend));

    const foot = make(doc, 'span', 'pc__foot');
    const takeEl = make(doc, 'span', 'pc__take', 'Take');
    const arrow = make(doc, 'span', 'pc__arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    foot.append(keys.take, takeEl, arrow);

    card.append(top, art, body, foot);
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
    for (let i = 0; i < cards.length; i += 1) {
      delete cards[i].dataset.chosen;
      delete cards[i].dataset.dimmed;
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

  function render(nowMs = now()) {
    if (closed) return false;
    const accepted = pending?.kind === 'card' && state.run?.pilot?.banked < current.banked;
    // A Swarm draft resumes on the owner's answer. The next hand or the
    // in-flight rank strip shows the earned rank without holding the sim.
    if (accepted && !(run.ruleset === 'swarm' && run.phase === 'draft')) {
      const elapsed = nowMs - pending.at;
      const pip = nextPips[pending.index];
      if (elapsed >= PICK_PIP_FILL_MS && pip?.dataset.next) {
        delete pip.dataset.next;
        pip.dataset.held = '1';
      }
      // Only the last pick needs a closing beat. Let a banked hand through
      // the instant the owner deals it, never from a speculative local redraw.
      const nextReady = state.run.pilot.banked > 0 && state.run.pilot.offer?.cards?.length;
      if (!nextReady && elapsed < PICK_CONFIRM_MS) return true;
    }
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
      const leaving = pending ? cards : [];
      const seats = leaving.map((card) => card.getBoundingClientRect?.());
      hand.replaceChildren();
      sendHandAway(root, leaving, seats, doc);
      cardTakes = [];
      cardKeys.length = 0;
      nextPips = [];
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
      next.faces.forEach((face, index) => {
        const keys = cardKeys[index];
        keys.take.textContent = cap(String(index + 1), 'accept');
        if (keys.power) keys.power.textContent = face.power.key;
        const power = face.power ? ` Bends ${face.power.name}${face.power.key ? `, on ${face.power.key}` : ''}.` : '';
        cards[index].setAttribute('aria-label', `${index + 1}. ${face.name}.${face.rank ? ` Rank ${face.rank.held + 1} of ${face.rank.max}.` : ''} ${face.branchLine}. ${face.text}${face.composes ? ` Combines with ${face.composes.name}: ${face.composes.line}` : ''}${face.payoff ? ` ${face.payoff}` : ''}${power}`);
      });
    }
    current = next;
    kicker.textContent = next.level != null ? `Level ${next.level}` : 'Level up';
    title.textContent = 'Pick one';
    sub.textContent = firstSwarmBreak ? '' : next.banked > 1 ? `${next.banked} picks waiting` : '1 pick waiting';
    rerollPrice.textContent = next.exhausted ? 'No new cards' : scrapWord(next.price);
    rerollPrice.className = 'pc__price';
    reroll.setAttribute('aria-disabled', next.canReroll ? 'false' : 'true');
    reroll.title = next.exhausted ? 'No new cards available' : next.canReroll ? '' : `Re-roll needs ${scrapWord(next.price)}`;
    // SWARM-FIRST-RUN-1 — a reward screen never leads with a shortfall: the purse reads the
    // same whether the re-roll is affordable or not. The price lives on the re-roll word
    // itself; if the player presses it short, the status line says so then.
    purse.textContent = `${scrapWord(next.credits)} in the purse`;
    purse.className = 'pc__purse';
    paintHeldRanksStrip(heldStrip, state.run);
    paintChampionPreviewLine(championPreview, state.run);
    paintKilnBet();
    return true;
  }

  function choose(index) {
    if (closed || !current || !Number.isInteger(index) || index < 0 || index >= current.faces.length) return false;
    if (pending) return false;
    pending = { kind: 'card', at: now(), index };
    // Answer the press immediately while waiting for the owner.
    for (let i = 0; i < cards.length; i += 1) {
      if (i === index) {
        cards[i].dataset.chosen = '1';
        delete cards[i].dataset.dimmed;
        if (cardTakes[i]) cardTakes[i].textContent = 'Taken';
      } else {
        delete cards[i].dataset.chosen;
        cards[i].dataset.dimmed = '1';
      }
    }
    // Swarm's committed rank / node receipt already plays the pick sound.
    if (state.run?.ruleset !== 'swarm') cue('confirm');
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
  if (bus && typeof bus.on === 'function') {
    const listen = (event, fn) => { const off = bus.on(event, fn); if (typeof off === 'function') unsubs.push(off); };
    listen('run:pilotCardRejected', (p) => {
      if (closed || !pending || pending.kind !== 'card') return;
      pending = null;
      clearChosenState();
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
    // Never let key repeat choose from the next hand after the confirmation finishes.
    if (ev.repeat && ['1', '2', '3', 'r', 'R', 'b', 'B', 'Enter', ' '].includes(k)) {
      ev.preventDefault?.();
      return true;
    }
    const index = '123'.indexOf(k);
    if (k && k.length === 1 && index >= 0) {
      if (index < (current ? current.faces.length : 0)) { choose(index); return true; }
      return true; // a digit with no card is still this screen's, never flight's ordnance key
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
    if (!render(nowMs)) return false;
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
  }

  render();
  return {
    root, render, tick, choose, reroll: doReroll, dismiss, key, destroy, focusIndex, takeKilnBet,
    get cards() { return cards; },
    get hand() { return current; },
    get closed() { return closed; },
    elements: { kicker, title, sub, hand, heldStrip, championPreview, kilnStrip, kilnLine, kilnTake, kilnPass, status, reroll, rerollPrice, purse, later },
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
    const nextName = swarmCourseFor(wave + 1, run.arenaId)?.name;
    // On a pad A is Pull and B is Shove, and the floor is still in play. Neither may start a round.
    // Swarm leaves D-pad right and left free.
    const choices = [{ id: 'next', label: `Round ${wave + 1}`, accept: true, pad: 'cargo' }];
    if (bet) choices.push({ id: 'bet', label: kilnBreathLine(bet), pad: 'mine' });
    deck.offerDecision({
      id: advanceId, sender: 'ROUND CLEAR', headline: nextName ? `Next: ${nextName}` : '',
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
