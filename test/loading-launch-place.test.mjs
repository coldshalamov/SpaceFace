// LOADING-02 (design/overhaul/08_INTERFACE.md section 3, ledger A6): a launch (Swarm, New Game,
// Continue) covers its load with a real picture of the place it is going, its name, one progress line
// and one controls card. The boot film's wireframe sweep belongs to the cold boot only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { LOADING_SCENE_ART, LOADING_SCENE_LINE, swarmSceneLine } from '../src/ui/loadingPresenter.js';
import {
  FLIGHT_CARD_FOOTER, FLIGHT_CARD_TITLE, flightCardRows, flightCardRowText,
} from '../src/ui/loadingFlightCard.js';

const ROOT = new URL('../', import.meta.url);
const SRC = readFileSync(new URL('src/ui/loadingPresenter.js', ROOT), 'utf8');
const CSS = readFileSync(new URL('styles/intro.css', ROOT), 'utf8');

test('every launch picture is a file that ships', () => {
  for (const [scene, rel] of Object.entries(LOADING_SCENE_ART)) {
    assert.ok(existsSync(new URL(rel, ROOT)), `${scene} picture ${rel} exists`);
  }
});

// WEB-FIRST-RUN-1: the loading card a stranger reads is fixed player copy — the words below are
// the packet's, and every key is resolved from the live input map so a rebind never teaches a
// phantom. The cold boot and every launch share this one card.
const STRANGER_STATE = { settings: { controls: {}, gameplay: { controlScheme: 'helm-assist' } } };

test('the loading card says exactly the five things a stranger needs', () => {
  const rows = flightCardRows(STRANGER_STATE);
  const byVerb = Object.fromEntries(rows.map((row) => [row.verb, row]));
  assert.equal(FLIGHT_CARD_TITLE, 'Flight controls');
  assert.equal(FLIGHT_CARD_FOOTER, 'Best with mouse and keyboard, full screen.');
  assert.equal(byVerb.Fly.keys, 'W A S D');
  assert.equal(byVerb.Aim.keys, 'Mouse');
  assert.equal(byVerb.Fire.keys, 'Left mouse');
  assert.equal(flightCardRowText(byVerb['The Line']),
    'The Line — Right mouse or F · tap to latch, tap to throw, hold to reel');
  assert.equal(flightCardRowText(byVerb.Powers), 'Powers — 1 Pull · 2 Shove · 3 Pin · 4 Bomb · 5 Plow');
  assert.equal(byVerb.Boost.keys, 'Shift');
  assert.equal(byVerb.Pause.keys, 'Esc');
  assert.equal(rows.length, 7, 'no slogan or extra line rides the card');
  for (const line of Object.values(LOADING_SCENE_LINE)) assert.doesNotMatch(line, /Crucible|AFTERMATH/i);
});

test('the loading card reads a rebind from the live input map instead of the stock key', () => {
  const rebound = {
    settings: {
      controls: { bindings: { forward: ['KeyI'], boost: ['KeyJ'], tether: ['KeyK'], pull: ['KeyU'] } },
      gameplay: { controlScheme: 'helm-assist' },
    },
  };
  const rows = Object.fromEntries(flightCardRows(rebound).map((row) => [row.verb, row]));
  assert.equal(rows.Fly.keys, 'I A S D', 'the rebound forward key replaces W');
  assert.equal(rows['The Line'].keys, 'Right mouse or K');
  assert.equal(rows.Powers.keys, 'U Pull · 2 Shove · 3 Pin · 4 Bomb · 5 Plow');
  assert.equal(rows.Boost.keys, 'J');
});

test('a Swarm launch names the room it is entering; a Gauntlet names itself', () => {
  // Fields exactly as the real launch writes them (gameNewOptionsForSandboxConfig →
  // crucibleSetup.survivalRuleset / crucibleSetup.survivalSetup.arenaId, the same payload the
  // bench's loading-swarm shot emits).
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

test('a launch keeps the in-memory loading video playing with place art as fallback when video is not live', () => {
  assert.match(SRC, /const art = artwork\(\); if \(needsStart\) art\.start\(\);/);
  assert.doesNotMatch(SRC, /if \(placeShown\) \{\s*\/\/ The film stays paused/);
  assert.match(CSS, /\[data-loading-scene\]\.boot-video-live \.boot-dest \{ background:transparent; \}/);
  assert.match(CSS, /\[data-loading-scene\]\.boot-video-live \.boot-dest__art \{ display:none; \}/);
  assert.match(CSS, /\[data-loading-scene\] :is\(\.boot-meta, \.boot-instrument, \.boot-wordmark\) \{ display:none !important; \}/);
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
