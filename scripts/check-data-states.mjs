#!/usr/bin/env node
// check-data-states.mjs — J3 (build_map §11.12): the four required data states.
//
// "A correct-but-blank screen reads as broken." Every pane must be able to render EMPTY / LOADING /
// ERROR / DENIED, and each state must name WHAT WOULD FILL IT and carry a VERB.
//
// This check exists because the failure mode is silent. A pane rendering nothing is, by definition,
// not something a screenshot diff flags as broken, and no existing check inspects whether a state
// block offers the player a way out. So the contract is asserted at the two places it can be:
//
//   A. The primitive still ENFORCES its own required arguments. If `verb` ever becomes optional,
//      every caller drops it and this decays into `.sf-empty` (a centred italic string that names
//      nothing and does nothing) with more ceremony.
//   B. Every CALL SITE passes one. A primitive that enforces a rule nobody calls proves nothing.
//
// Plus the two rules the repo has already been bitten by:
//   C. The LOADING sweep is REMOVED, not hidden. `.sx-sw__acquiring` runs `animation: … infinite`
//      and only sets visibility:hidden when done; check:ui-frame-sleep inspects rAF and cannot see
//      a compositor-side keyframe. In a shared primitive that defect multiplies across every pane.
//   D. Class names and colour tokens obey the grammar: no `pulse|blink|flash` (sf-reduce-flash
//      blanket-kills [class*=…] animation), no `panel|card|menu|modal` on gradient-carrying nodes
//      (forced-colors strips background-image/box-shadow), and never `--accent`, which grammar §4
//      leaves deliberately roleless.
//
// Run: node scripts/check-data-states.mjs

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const failures = [];
const notes = [];

function fail(rule, detail) { failures.push(`${rule}: ${detail}`); }
function read(rel) { return readFileSync(join(ROOT, rel), 'utf8'); }

/** Brace-balanced body of the first rule (at-rule or selector) matching `re`, or '' when absent. */
function ruleBody(css, re) {
  const at = css.search(re);
  if (at < 0) return '';
  let i = css.indexOf('{', at);
  if (i < 0) return '';
  let depth = 0;
  const start = i;
  for (; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(start + 1, i);
  }
  return '';
}

// ── A. the primitive enforces its own contract ────────────────────────────────────────────────
const PRIM = 'src/ui/uiPrimitives.js';
const prim = read(PRIM);

const REQUIRED_THROWS = [
  ['headline', "`headline` is required"],
  ['fills', '`fills` is required'],
  ['verb', '`verb` is required'],
];
for (const [arg, needle] of REQUIRED_THROWS) {
  if (!prim.includes(needle)) {
    fail('A/required-arg', `${PRIM} no longer throws on a missing \`${arg}\` — the four-state contract is unenforced`);
  }
}
for (const fn of ['export function dataState(', 'export function dataStateHtml(', 'export function mountDataState(', 'export function settleDataState(']) {
  if (!prim.includes(fn)) fail('A/api', `${PRIM} is missing ${fn.replace('export function ', '')})`);
}
for (const kind of ['empty', 'loading', 'error', 'denied']) {
  if (!new RegExp(`^\\s*${kind}:`, 'm').test(prim)) fail('A/kinds', `DATA_STATES is missing the "${kind}" state`);
}
// The string form must refuse a listener it cannot serialize rather than shipping a dead button.
if (!prim.includes('cannot be serialized')) {
  fail('A/serialize', `${PRIM}: dataStateHtml no longer rejects verb.onActivate — a dropped listener ships an inert verb`);
}

// ── B. every call site passes a verb ──────────────────────────────────────────────────────────
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (name.endsWith('.js')) yield p;
  }
}

// Match a dataState/dataStateHtml/mountDataState call and capture through its balanced arg list.
function callSites(src) {
  const out = [];
  const re = /\b(dataStateHtml|mountDataState|dataState)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    let depth = 1;
    let i = re.lastIndex;
    while (i < src.length && depth > 0) {
      const c = src[i];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
    out.push({ fn: m[1], args: src.slice(re.lastIndex, i - 1), index: m.index });
  }
  return out;
}

let siteCount = 0;
for (const abs of walk(join(ROOT, 'src'))) {
  const rel = relative(ROOT, abs).replace(/\\/g, '/');
  if (rel === PRIM) continue;
  const src = readFileSync(abs, 'utf8');
  if (!/\bdataState|mountDataState/.test(src)) continue;
  for (const site of callSites(src)) {
    siteCount++;
    const line = src.slice(0, site.index).split('\n').length;
    if (!/\bverb\s*:/.test(site.args)) {
      fail('B/verb', `${rel}:${line} ${site.fn}() has no \`verb\` — a state the player can only stare at`);
    }
    if (!/\bfills\s*:/.test(site.args)) {
      fail('B/fills', `${rel}:${line} ${site.fn}() has no \`fills\` — it does not name what would fill the pane`);
    }
    if (site.fn === 'dataStateHtml' && !/\baction\s*:/.test(site.args)) {
      fail('B/action', `${rel}:${line} dataStateHtml() verb needs \`action\` — a listener cannot survive innerHTML`);
    }
  }
}
if (siteCount === 0) {
  fail('B/adoption', 'no pane calls the data-state primitive — an unadopted primitive proves nothing');
}
notes.push(`${siteCount} data-state call site${siteCount === 1 ? '' : 's'} checked`);

// Named minimum adoption set (build_map §11.12 J01). A primitive nobody mounts on the
// three live failure paths is ceremony.
const NAMED_ADOPTION = [
  ['src/ui/chart/chartScreen.js', /dataStateHtml\(\s*'error'/, 'Chart market-feed ERROR'],
  ['src/ui/station/screens/shipworks.js', /mountDataState\([^;]*['"]loading['"]/, 'Ship hull-resolve LOADING'],
  ['src/ui/dockDenyBanner.js', /mountDataState\([^;]*['"]denied['"]/, 'station dock-refusal DENIED'],
];
for (const [rel, re, label] of NAMED_ADOPTION) {
  const src = read(rel);
  if (!re.test(src)) fail('B/named', `${rel} never mounts ${label}`);
}

// The state word must stay an avionics fault id, not generic web copy.
if (!/NO_RETURNS/.test(prim) || !/BUS_OFFLINE/.test(prim) || !/FEED_FAULT/.test(prim) || !/CLEARANCE_DENIED/.test(prim)) {
  fail('A/codes', `${PRIM} lost its default avionics fault codes`);
}

// ── C. the LOADING sweep is removed, not hidden ───────────────────────────────────────────────
if (!/host\.textContent\s*=\s*''/.test(prim)) {
  fail('C/sweep', `${PRIM}: mountDataState no longer clears its host — a hidden sweep keeps running on the compositor`);
}
if (!/parentNode\.removeChild/.test(prim)) {
  fail('C/sweep', `${PRIM}: settleDataState no longer detaches state nodes (hiding is not stopping)`);
}

// ── D. grammar: class names, colour roles, and the two a11y modes ─────────────────────────────
const CSS = 'styles/ui.css';
const css = read(CSS);
const blockStart = css.indexOf('/* 13 ─ sf-state');
if (blockStart < 0) {
  fail('D/css', `${CSS} has no sf-state block (section 13)`);
} else {
  // The block ends at the next numbered section header (`/* N ─ …`). Slicing to EOF swept every
  // later component into the sf-state grammar — `.orr-replay__pulse` (a JS-driven playhead, not an
  // sf-state class) tripped D/naming the day the replay Tape landed after section 14.
  const nextSection = css.slice(blockStart + 1).search(/\/\*\s*\d+\s*─/);
  const block = nextSection < 0 ? css.slice(blockStart) : css.slice(blockStart, blockStart + 1 + nextSection);
  for (const banned of ['pulse', 'blink', 'flash']) {
    // Only class NAMES matter — sf-reduce-flash matches [class*="…"].
    if (new RegExp(`\\.[\\w-]*${banned}[\\w-]*`, 'i').test(block)) {
      fail('D/naming', `${CSS} sf-state block has a class containing "${banned}" — sf-reduce-flash blanket-kills its animation`);
    }
  }
  for (const banned of ['panel', 'card', 'menu', 'modal']) {
    if (new RegExp(`\\.sf-state[\\w-]*${banned}`, 'i').test(block)) {
      fail('D/naming', `${CSS} sf-state block has a class containing "${banned}" — forced-colors strips its gradient/shadow`);
    }
  }
  if (/var\(--accent[,)]/.test(block)) {
    fail('D/colour', `${CSS} sf-state block uses --accent, which grammar §4 assigns NO role and bans on new surfaces`);
  }
  // Match the RULE, not the word. Substring-matching `forced-colors` here passed against a
  // COMMENT that merely mentioned it while the @media rule was gone — the same "check inspected a
  // convenient stand-in" failure the build map documents four times (§11.12 J10). Comments are
  // stripped first so prose can never satisfy a rule.
  const rules = block.replace(/\/\*[\s\S]*?\*\//g, '');
  // Owner rule (advisor call 3): the in-game Motion setting (html.sf-reduce-motion, written by
  // applyMotionPreference in src/ui/accessibility.js) is the ONE switch for reduced motion. No
  // stylesheet reads the Windows prefers-reduced-motion flag directly.
  if (!/html\.sf-reduce-motion\b/.test(rules)) {
    fail('D/a11y', `${CSS} sf-state block has no html.sf-reduce-motion rule — owner rule (advisor call 3)`);
  }
  if (!/@media\s*\(\s*forced-colors:\s*active\s*\)/.test(rules)) {
    fail('D/a11y', `${CSS} sf-state block has no @media (forced-colors: active) rule (gradients strip to blank)`);
  }
  // If the block declares motion AT ALL, the Motion branch must stop it. Stated conditionally on
  // purpose: the LOADING sweep was deleted rather than tuned (grammar §5 — motion needs a state
  // variable behind it, and nothing supplies progress), so an unconditional "must contain
  // animation:none" would demand the disabling of an animation that no longer exists. The rule
  // that matters is the implication, not the presence of a magic string.
  //
  // Read the brace-balanced rule body: a fixed-size window spills into the adjacent block, whose
  // own `transition: none` then satisfies the rule for it. (Caught by negative test, not by
  // reading.) The Motion branch is excluded from the motion scan so its own suppressions do not
  // count as "the block animates"; the body read is scoped to the sf-state rule so an unrelated
  // reduce rule elsewhere in the block cannot stand in for it.
  const reduceBody = ruleBody(rules, /html\.sf-reduce-motion[^{]*\.sf-state/);
  const motionRules = rules
    .replace(/html\.sf-reduce-motion[^{]*\{[^{}]*\}/g, '')
    .replace(/@media[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g, '');
  if (/animation:/.test(motionRules) && !/animation:\s*none/.test(reduceBody)) {
    fail('D/a11y', `${CSS} sf-state block animates but its html.sf-reduce-motion branch does not set animation:none — owner rule (advisor call 3)`);
  }
  if (/transition:/.test(motionRules) && !/transition:\s*none/.test(reduceBody)) {
    fail('D/a11y', `${CSS} sf-state block transitions but its html.sf-reduce-motion branch does not set transition:none — owner rule (advisor call 3)`);
  }
  if (/animation:/.test(motionRules) && !/animation:\s*none/.test(ruleBody(rules, /@media\s*\(\s*forced-colors:\s*active\s*\)/))) {
    fail('D/a11y', `${CSS} sf-state block animates but its forced-colors branch does not set animation:none`);
  }
  // 12px type floor, per the THE SHIP polish pass. BOTH spellings: the longhand `font-size:` AND
  // the `font:` shorthand. Scanning only the longhand shipped an 11px keycap inside the very block
  // whose comment claims a 12px floor — the check inspected a convenient stand-in for "the type
  // sizes in this block" and the shorthand walked straight past it.
  for (const m of rules.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
    if (Number(m[1]) < 12) fail('D/type', `${CSS} sf-state block sets font-size:${m[1]}px — below the 12px floor`);
  }
  for (const m of rules.matchAll(/(?:^|[;{]\s*)font:\s*[^;}]*?\b(\d+(?:\.\d+)?)px/gm)) {
    if (Number(m[1]) < 12) fail('D/type', `${CSS} sf-state block sets ${m[1]}px in a \`font:\` shorthand — below the 12px floor`);
  }
  // The LOADING skeleton must not run an INFINITE animation. Grammar §5: no motion without a named
  // state variable behind it, and "a spinner that outlives its work is a lie" — dataState's callers
  // supply no progress signal, so a perpetual sweep encodes nothing. It is also the exact
  // compositor-side keyframe check:ui-frame-sleep cannot see, since that inspects rAF.
  if (/animation:[^;}]*\binfinite\b/.test(rules)) {
    fail('D/motion', `${CSS} sf-state block runs an infinite animation — unbound to real work (grammar §5) and invisible to check:ui-frame-sleep`);
  }
}

// ── report ────────────────────────────────────────────────────────────────────────────────────
for (const n of notes) console.log(`  · ${n}`);
if (failures.length) {
  console.error('\ncheck:data-states FAILED');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('check:data-states OK — four states enforced, verbs present, sweep detaches, grammar clean');
