// LOADING-02 (design/overhaul/08_INTERFACE.md section 3, ledger A6): a launch (Swarm, New Game,
// Continue) covers its load with a real picture of the place it is going, its name, one progress line
// and one controls card. The boot film's wireframe sweep belongs to the cold boot only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { existsSync, readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import {
  LOADING_SCENE_ART, LOADING_SCENE_LINE, PCT_STALL_MS, createLoadingPresenter, swarmSceneLine,
} from '../src/ui/loadingPresenter.js';
import {
  FLIGHT_CARD_FOOTER, FLIGHT_CARD_TITLE, flightCardRows, flightCardRowText,
} from '../src/ui/loadingFlightCard.js';
import { MOVE_CARD_ACTIONS } from '../src/data/inputContexts.js';
import { PILOT_BINDINGS, formatBindingCode } from '../src/data/inputBindingLabels.js';

const ROOT = new URL('../', import.meta.url);
const SRC = readFileSync(new URL('src/ui/loadingPresenter.js', ROOT), 'utf8');
const CSS = readFileSync(new URL('styles/intro.css', ROOT), 'utf8');
const BRAND_CSS = readFileSync(new URL('styles/brand-mark.css', ROOT), 'utf8');

test('every launch picture is a file that ships', () => {
  for (const [scene, rel] of Object.entries(LOADING_SCENE_ART)) {
    assert.ok(existsSync(new URL(rel, ROOT)), `${scene} picture ${rel} exists`);
  }
});

// WEB-FIRST-RUN-1: the loading card a stranger reads is fixed player copy — the words below are
// the packet's, and every key is resolved from the live input map so a rebind never teaches a
// phantom. The cold boot and every launch share this one card.
// Owner 2026-12-11: Pilot is the only default — A/D turn the nose, the mouse only aims. The
// Fly row shows the primary seat of every move action in MOVE_CARD_ACTIONS order, read from
// the live pilot table rather than typed out here. Fly names letters only (V1).
const pilotMoveKeys = (overrides = {}) => MOVE_CARD_ACTIONS
  .map((action) => (overrides[action] || PILOT_BINDINGS[action]).filter((c) => !/^Arrow/.test(c))[0])
  .filter(Boolean).map((code) => formatBindingCode(code)).join(' ');
const STRANGER_STATE = { settings: { controls: {}, gameplay: { controlScheme: 'pilot' } } };

test('the loading card leads with the Line, then says the five things a stranger needs', () => {
  const rows = flightCardRows(STRANGER_STATE);
  const byVerb = Object.fromEntries(rows.map((row) => [row.verb, row]));
  // UI-VEIL-1: the Line is the game's verb, so it is the first and largest row, one sentence.
  assert.equal(rows[0].verb, 'The Rope', 'the Rope leads the card');
  assert.equal(rows[0].lead, true);
  assert.equal(flightCardRowText(rows[0]), 'F: rope it. Hold to reel, let go to throw.');
  assert.deepEqual(rows.slice(1).map((row) => row.verb), ['Fly', 'Aim', 'Fire', 'Target', 'Telekinesis', 'Powers', 'Boost', 'Pause'],
    'the other rows keep their order under it');
  const markup = readFileSync(new URL('index.html', ROOT), 'utf8');
  assert.match(markup, /<ul class="boot-flt__list">\s*<li class="boot-flt__row boot-flt__row--lead"><span class="boot-flt__keys">F<\/span><span class="boot-flt__lead-words">: rope it\. Hold to reel, let go to throw\.<\/span><\/li>\s*<li class="boot-flt__row"><span class="boot-flt__verb">Fly<\/span>/,
    'the parse-time card matches the painted one, the Line first');
  assert.match(CSS, /\.boot-flt__row--lead \{ display:block; grid-column:1 \/ -1;[^}]*font:700 16px\/1\.3 var\(--dp-face-display/,
    'the Line row spans the card in the display face at 1.25x the 13 px rows');
  assert.equal(FLIGHT_CARD_TITLE, 'Flight controls');
  assert.equal(FLIGHT_CARD_FOOTER, 'Best with mouse and keyboard, full screen.');
  assert.equal(byVerb.Fly.keys, pilotMoveKeys(), 'Fly lists forward, yaw-left, reverse, yaw-right');
  assert.equal(byVerb.Fly.keys, 'W A S D', 'Fly is letters only');
  // Rule (owner 2026-12-11): the keyboard flies and the mouse only aims — the card's Aim row
  // teaches exactly that, in every scheme, with no steer note.
  assert.equal(byVerb.Aim.keys, 'Mouse');
  assert.equal(flightCardRowText(byVerb.Aim), 'Aim — Mouse');
  assert.equal(byVerb.Fire.keys, 'Left mouse');
  assert.equal(flightCardRowText(byVerb.Powers), 'Powers — 1 Pull · 2 Shove · 3 Pin · 4 Bomb · 5 Plow');
  assert.equal(byVerb.Boost.keys, 'Shift');
  assert.equal(byVerb.Pause.keys, 'Esc');
  assert.equal(rows.length, 9, 'no slogan or extra line rides the card');
  // Telekinesis is taught on the cold boot (no run, no pilot record yet), from round 1 in Swarm,
  // and in Adventure only once the pilot takes the Powers node.
  const swarmRows = flightCardRows({ ...STRANGER_STATE, run: { ruleset: 'swarm' } });
  const tk = swarmRows.find((row) => row.verb === 'Telekinesis');
  assert.ok(tk, 'a Swarm card teaches Telekinesis');
  assert.equal(tk.keys, 'Right mouse');
  const adventureRows = flightCardRows(createGameState(7), { scene: 'adventure' });
  assert.ok(!adventureRows.some((row) => row.verb === 'Telekinesis'), 'Adventure does not teach what it has not unlocked');
  for (const line of Object.values(LOADING_SCENE_LINE)) assert.doesNotMatch(line, /Crucible|AFTERMATH/i);
});

test('the loading card reads a rebind from the live input map instead of the stock key', () => {
  const rebound = {
    settings: {
      controls: { bindings: { forward: ['KeyI'], boost: ['KeyJ'], tether: ['KeyK'], pull: ['KeyU'] } },
      gameplay: { controlScheme: 'pilot' },
    },
  };
  const rows = Object.fromEntries(flightCardRows(rebound).map((row) => [row.verb, row]));
  assert.equal(rows.Fly.keys, pilotMoveKeys({ forward: ['KeyI'] }), 'the rebound forward key replaces W');
  assert.equal(rows.Fly.keys, 'I A S D');
  assert.equal(rows['The Rope'].keys, 'K');
  assert.equal(rows.Powers.keys, 'U Pull · 2 Shove · 3 Pin · 4 Bomb · 5 Plow');
  assert.equal(rows.Boost.keys, 'J');
});

test('a Swarm launch names the room it is entering; a Gauntlet names itself', () => {
  // Fields exactly as the real launch writes them (gameNewOptionsForSandboxConfig →
  // crucibleSetup.survivalRuleset / crucibleSetup.survivalSetup.arenaId, the same payload the
  // bench's loading-swarm shot emits).
  assert.equal(swarmSceneLine('swarm', 'helios_core', 7), 'Round 7 · Madame Kiln’s Foundry', 'a resumed run names its own round');
  assert.equal(swarmSceneLine('scored', 'helios_core', 7), 'Gauntlet', 'the Gauntlet branch ignores the round');
  assert.equal(swarmSceneLine('swarm', 'helios_core'), 'Round 1 · Madame Kiln’s Foundry',
    'the default room keeps its authored fiction name');
  assert.equal(swarmSceneLine('swarm', 'lagrange_crucible'), 'Round 1 · Lagrange Rift',
    'a picked room says its own display name, not the Foundry');
  assert.equal(swarmSceneLine('swarm', 'cinder_sluice'), 'Round 1 · Cinder Sluice');
  assert.equal(swarmSceneLine('swarm', undefined), 'Round 1 · Madame Kiln’s Foundry',
    'a launch that names no room falls back to the Foundry pair with the picture');
  assert.equal(swarmSceneLine('scored', 'lagrange_crucible'), 'Gauntlet',
    'a scored launch says its own name — it is not a Foundry round');
  assert.equal(swarmSceneLine('scored', 'helios_core'), 'Gauntlet');
  for (const id of ['helios_core', 'lagrange_crucible', 'cinder_sluice', 'cryo_drift', 'storm_lattice']) {
    assert.doesNotMatch(swarmSceneLine('swarm', id), /Crucible/i, `${id} line stays player-facing`);
  }
});

test('a launch shows the place picture; the film belongs to the cold boot', () => {
  const why = 'a launch shows the place picture; the film belongs to the cold boot (08_INTERFACE section 2, reversing e02ee47)';
  assert.match(SRC, /if \(placeShown\) \{\s*\/\/ The film stays paused under a place[^]*?const film = artwork\(\);\s*if \(film !== NO_ART\) \{ film\.stop\(\); detachPointer\(\);[^}]*\}\s*return;/, why);
  assert.match(CSS, /\[data-loading-scene\] :is\(\.boot-video, \.boot-canvas, \.boot-meta, \.boot-instrument, \.boot-scrim\) \{ display:none !important; \}/, why);
  // Owner call: the game logotype gets a hero role on every loading screen, not just the cold
  // boot. On a launch veil it is a top-centre poster header over the place picture (the film,
  // canvas, meta, ring and scrim stay boot-only above); on the cold boot it runs wide.
  assert.match(CSS, /\[data-loading-scene\] \.boot-wordmark \{\s*display:block; position:fixed; left:50%; top:clamp\(24px, 4\.5vh, 48px\); transform:translateX\(-50%\);\s*width:min\(56vw, 520px\)/, 'the launch logotype is a top-centre header');
  assert.match(CSS, /#boot-overlay \.boot-wordmark \{\s*display:block; width:min\(84vw, 620px\)/, 'the boot logotype is hero-sized, not a 380 px caption');
  // The punk spray tag is deliberately incongruous against the clean Heinlein-military screen;
  // that only reads as intentional (the punks' signature on the hull) at poster size. At badge
  // size it looks like a stray smudge, so the veil tag stays in the 220 px class, like the title's.
  assert.match(BRAND_CSS, /\.sf-mark--veil \{\s*--sf-mark-size: clamp\(144px, 22vh, 224px\)/, 'the veil spray tag is poster-sized, not a badge');
  assert.doesNotMatch(CSS, /\[data-loading-scene\]\.boot-video-live/, why);
  // The place plate keeps a slow endless drift (a 100 s cold start must never look frozen) and its shade.
  assert.match(CSS, /\.boot-dest__art\.is-ready \{ opacity:1; animation:boot-dest-drift 48s ease-in-out infinite alternate/, why);
  assert.match(CSS, /\.boot-dest__shade \{/, why);
  // A Continue before its sector is named reads as the verb the player pressed.
  assert.match(SRC, /const RESTORE_DESTINATION = 'Continue';/);
});

test('non-flight modes hide flight HUD and COMMS chrome so a blank HUD never leaks during menu or loading', () => {
  const uiCss = readFileSync(new URL('styles/ui.css', ROOT), 'utf8');
  assert.match(uiCss, /body:not\(\[data-game-mode="flight"\]\):not\(\[data-game-mode="paused"\]\) #hud/);
  assert.match(uiCss, /body:not\(\[data-game-mode="flight"\]\):not\(\[data-game-mode="paused"\]\) \.sf-comm-backlog-btn/);
});

test('screenManager pushScreen aborts cleanly when mount throws instead of stranding the player on an empty screen', () => {
  const mgrSrc = readFileSync(new URL('src/ui/screenManager.js', ROOT), 'utf8');
  assert.match(mgrSrc, /const rec = build\(id\);\s*if \(!rec \|\| !rec\.el\) \{\s*focusStack\.pop\(\);/);
});

test('loadingPresenter hides the opening-screen loading veil when ui:screenLoadingDone arrives', () => {
  assert.match(SRC, /bus\.on\('ui:screenLoadingDone'/);
  assert.match(SRC, /activeStage\?\.id !== 'opening-screen'/);
});

test('a percent held 1.5 s becomes a moving bar; the next numeral change gives the number back', () => {
  // UI-VEIL-1: the printed percent sitting at 90% through the longest stage reads as a hung game.
  // The presenter marks the row data-stalled once one numeral has stood PCT_STALL_MS; the stylesheet
  // trades the numeral for a light along the filled bar. Bands and stage reports are untouched.
  assert.equal(PCT_STALL_MS, 1500);
  let clock = 1000;
  const el = () => {
    const classes = new Set();
    return {
      textContent: '', style: {}, dataset: {}, attributes: new Map(), parentNode: null,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
    };
  };
  const overlay = el(), label = el(), detail = el(), bar = el(), pct = el(), row = el();
  pct.parentNode = row;
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const nodes = new Map([
    ['[data-loading-label]', label], ['[data-loading-detail]', detail],
    ['[data-loading-progress]', bar], ['[data-loading-pct]', pct],
  ]);
  const document = {
    defaultView: { performance: { now: () => clock } },
    getElementById: (id) => (id === 'boot-overlay' ? overlay : null),
    querySelector: (selector) => nodes.get(selector) || null,
  };
  const bus = createBus();
  const presenter = createLoadingPresenter({ document, bus });
  try {
    const stage = { id: 'authored-visuals', progress: 0.9, label: 'Building the opening scene' };
    bus.emit('game:loadingProgress', stage);
    assert.equal(pct.textContent, '90%');
    assert.equal('stalled' in row.dataset, false, 'a fresh numeral is not stalled');

    clock += 1500;
    bus.emit('game:loadingProgress', stage);
    assert.equal('stalled' in row.dataset, true, '1.5 s on one numeral marks the row stalled');

    clock += 1700;  // 3.2 s on 90%
    bus.emit('game:loadingProgress', stage);
    assert.equal(pct.textContent, '90%');
    assert.equal('stalled' in row.dataset, true, 'the same numeral held longer keeps the row stalled');
    assert.equal(label.textContent.length > 0, true, 'the stage word stays');

    clock += 100;
    bus.emit('game:loadingProgress', { ...stage, progress: 0.95 });
    assert.equal(pct.textContent, '95%');
    assert.equal('stalled' in row.dataset, false, 'the next numeral change clears the stall');
  } finally {
    presenter.destroy();
  }
});
