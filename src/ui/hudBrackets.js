// src/ui/hudBrackets.js — J07 "ink on vacuum" (SCREENS_A §1, NEXT_JOBS J07).
//
// One shape for every de-boxed HUD surface: four hairline corner brackets and nothing else. No
// plate, no full border, no drop shadow.
//
// Why a module and not a CSS class: the flight HUD's surfaces are authored across five self-
// injecting stylesheets (uiRoot.injectHudCss, comms.js, sectorLawPresenter.js, onboarding.js,
// contactHailPrompt.js). A class in one of them is invisible to the others, and this repo has
// already paid for the version of that mistake where three stylesheets set one selector and only
// the last one was doing anything. A string every stylesheet interpolates has exactly one owner.
//
// Why backgrounds and not ::before/::after: `.sf-overview::before` already carries the LOCAL
// CONTACTS label, and several of these surfaces use ::after for state. Eight background layers of
// the same 1px gradient cost no elements and collide with nothing.
//
// NOTE: consumers interpolate this into a template literal, so it must never contain a backtick.

import { entityIndexLane } from '../core/entityIndexRead.js';
import { SWARM_AFFIX_BY_ID } from '../data/swarmThreats.js';
import { ENEMY_KIND_WORD_BY_ID } from '../data/enemies.js';

export const BRACKET_ARM = 11;

/**
 * CSS declarations drawing four corner brackets inside the element's padding box.
 * @param {string} color any CSS colour, including a var(). Defaults to warm bone at rest — the
 *   ORRERY rest light (--dp-ink at hairline alpha); the old cool blue-grey fallback fought the
 *   "rest light is warm bone, never blue" law.
 * @param {number} arm arm length in px.
 * @returns {string} declarations, semicolon-terminated, safe to interpolate into a rule body.
 */
export function bracketCss(color = 'var(--sf-brk-col, rgba(232,226,212,.4))', arm = BRACKET_ARM) {
  const g = `linear-gradient(${color}, ${color})`;
  const h = `${arm}px 1px`;
  const v = `1px ${arm}px`;
  return [
    `background-image:${new Array(8).fill(g).join(', ')};`,
    'background-repeat:no-repeat;',
    `background-size:${h}, ${v}, ${h}, ${v}, ${h}, ${v}, ${h}, ${v};`,
    'background-position:left top, left top, right top, right top, left bottom, left bottom, right bottom, right bottom;',
  ].join(' ');
}

/**
 * Full de-box: strip the plate, then draw the brackets. Use this on any surface that currently
 * ships a background + border + box-shadow card.
 * @param {string} color bracket colour.
 * @returns {string} declarations.
 */
export function deboxCss(color) {
  return `background-color:transparent; border:none; border-radius:0; box-shadow:none; ${bracketCss(color)}`;
}

/**
 * Per-glyph scrim for text that no longer sits on a plate. Same idiom as `.sf-firstuse`, which is
 * the one chromeless readout this build already trusted over arbitrary scenery.
 */
export const INK_SHADOW = '0 1px 2px #000, 0 0 7px rgba(0,0,0,.9)';

// ---------------------------------------------------------------------------
// The champion's stencilled nameplate (fh2-feel-swarm-curve-17).
//
// The data reader lives here beside the ink it draws with — not in
// orrery/hudAdapter.js — because its consumers (threatHalo's edge tags, the
// Swarm juice layer's hull plate) already import this module, and threatHalo
// is also imported by sim-side telemetry: pulling the whole ORRERY adapter
// chain into that lane for one pure read would be the wrong trade. hudAdapter
// re-exports the reader, so the adapter surface still supplies the data.
//
// The name is the boss record's own name when the champion is a boss, else
// the enemy kind word the halo already reads — the same order haloKindWord
// uses, so the plate and the edge tag can never disagree about who this is.
// The trick is the round's one affix (a veteran champion carries two, joined
// with '+'). Dead, unaffixed, and unknown-affix hulls wear no plate.
// ---------------------------------------------------------------------------

// Hull plate, boss bar and offscreen arrow share the same immutable copy.
// A worker row can be retagged or reused, so compare the values that print.
const championPlates = new WeakMap();

/**
 * The live champion's nameplate words for one entity, or null when the hull
 * wears none (dead, never affixed, or carrying a trick outside the catalog).
 * @returns {Readonly<{id:*, entity:object, name:string, trick:string,
 *   tricks:readonly string[], isBoss:boolean, label:string,
 *   shortLabel:string}>|null}
 */
export function championNameplateFor(entity) {
  if (!entity || entity.alive === false) return null;
  const data = entity.data;
  if (!data?.swarmAffix) return null;
  const primary = SWARM_AFFIX_BY_ID[data.swarmAffix];
  if (!primary) return null;
  const second = SWARM_AFFIX_BY_ID[data.swarmAffix2];
  const extra = second && second.id !== primary.id ? second.name : undefined;
  const bossName = typeof data.boss?.name === 'string' ? data.boss.name.trim() : '';
  const name = bossName || ENEMY_KIND_WORD_BY_ID.get(data.enemyTypeId) || ENEMY_KIND_WORD_BY_ID.get(data.lootTableId) || 'Champion';
  const isBoss = data.boss != null;
  const id = entity.id ?? null;
  const prior = championPlates.get(entity);
  if (prior && prior.name === name && prior.id === id && prior.isBoss === isBoss
    && prior.trick === primary.name && prior.tricks[1] === extra) return prior;
  const tricks = Object.freeze(extra === undefined ? [primary.name] : [primary.name, extra]);
  const trickText = tricks.join(' + ');
  const label = `${name} · ${trickText}`;
  const plate = Object.freeze({
    id, entity, name, trick: primary.name, tricks, isBoss, label,
    shortLabel: label.length > 34 ? `${name.slice(0, 24).trim()} · ${trickText}` : label,
  });
  championPlates.set(entity, plate);
  return plate;
}

/** The one affixed champion still standing in this state, or null. Pure read. */
export function liveChampionNameplate(state) {
  const entities = state && state.entities;
  if (!entities) return null;
  if (typeof entities.values === 'function') {
    // Like the boss census, only spawned combat hulls can own the champion mark.
    for (const entity of entityIndexLane(state, 'shipLike') || entities.values()) {
      const plate = championNameplateFor(entity);
      if (plate) return plate;
    }
    return null;
  }
  if (typeof entities.forEach === 'function') {
    let found = null;
    entities.forEach((entity) => { if (!found) found = championNameplateFor(entity); });
    return found;
  }
  return null;
}

/**
 * Declarations for the hull-attached plate element: stencil face, warm lamp
 * tint, the house ink scrim, no box — the name sits on the hull and never
 * covers the play area beyond its own glyphs. Consumers set the final
 * transform (their projection owns the seat); the font size is fixed screen
 * px so the words read at the Swarm base zoom at any window.
 * @returns {string} declarations, safe to assign as an element's cssText.
 */
export function championNameplateCss() {
  return [
    'position:absolute; left:0; top:0; pointer-events:none; white-space:nowrap;',
    'font-family:var(--dp-face-stencil, var(--sf-subhead-face));',
    'font-size:14px; font-weight:800; letter-spacing:.14em; text-transform:uppercase;',
    'color:var(--dp-lamp-hot, #ffd98c);',
    `text-shadow:${INK_SHADOW};`,
    'transform:translate(-50%,-100%);',
  ].join(' ');
}
