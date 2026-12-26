import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createDamageIndicators } from '../src/ui/damageIndicators.js';
import { createFloatingText } from '../src/ui/floatingText.js';

import { installDom } from '../test/helpers/hud-fake-dom.mjs';

function checkFloatingTextSleepsWhenInactive() {
  const bus = createBus();
  const state = {
    settings: { showDamageNumbers: true },
    entities: new Map([[2, { id: 2, pos: { x: 10, z: 20 } }]]),
  };
  let projectionCalls = 0;
  const ft = createFloatingText({
    state,
    bus,
    helpers: {
      worldToScreen() {
        projectionCalls++;
        return { x: 100, y: 120, onScreen: true };
      },
    },
  });

  ft.update(1 / 60);
  assert.equal(projectionCalls, 0, 'inactive floating text should not project or scan the DOM pool');
  assert.equal(ft._activeCount(), 0, 'floating text should start asleep');

  // A hit by another ship spawns just the damage number, without the player's hit pip.
  bus.emit('combat:damage', { targetId: 2, amount: 5, attackerId: 99 });
  assert.equal(ft._activeCount(), 1, 'floating text should wake when a combat number spawns');
  ft.update(1 / 60);
  assert.equal(projectionCalls, 1, 'active floating text should still project live numbers');

  ft.update(2);
  assert.equal(ft._activeCount(), 0, 'floating text should retire expired numbers');
  projectionCalls = 0;
  ft.update(1 / 60);
  assert.equal(projectionCalls, 0, 'retired floating text should go back to sleep');
}

function checkDamageIndicatorsSleepWhenInactive() {
  const indicator = createDamageIndicators().bind(() => {
    playerReads++;
    return { id: 1, pos: { x: 0, z: 0 } };
  }, 1);
  let playerReads = 0;
  let projectionCalls = 0;
  const helpers = {
    worldToScreen() {
      projectionCalls++;
      return { x: 900, y: 300, onScreen: true };
    },
  };

  indicator.tick(1 / 60, helpers);
  assert.equal(playerReads, 0, 'inactive damage indicators should not read the player');
  assert.equal(projectionCalls, 0, 'inactive damage indicators should not project world points');
  assert.equal(indicator._activeCount(), 0, 'damage indicators should start asleep');

  indicator.onDamage({ targetId: 1, amount: 8, pos: { x: 50, z: 0 } });
  assert.equal(indicator._activeCount(), 1, 'damage indicators should wake on player damage');
  playerReads = 0;
  projectionCalls = 0;
  indicator.tick(1 / 60, helpers);
  assert.equal(playerReads, 1, 'active damage indicators should read player position');
  assert.equal(projectionCalls, 1, 'active damage indicators should project source direction');

  indicator.tick(2, helpers);
  assert.equal(indicator._activeCount(), 0, 'damage indicators should retire expired arcs');
  playerReads = 0;
  projectionCalls = 0;
  indicator.tick(1 / 60, helpers);
  assert.equal(playerReads, 0, 'retired damage indicators should go back to sleep');
  assert.equal(projectionCalls, 0, 'retired damage indicators should not project source direction');
}

function checkHudMetaCargoIsEventDriven() {
  const src = readFileSync(new URL('../src/ui/hudMeta.js', import.meta.url), 'utf8');
  assert.ok(src.includes("on('cargo:changed', maybeShowManifestGhost)"), 'HUD meta manifest ghost should wake from cargo:changed through its owned subscription');
  assert.ok(!src.includes('snapshotCargo'), 'HUD meta should not clone cargo every overlay tick');
  const tickBody = src.match(/function tick\(dt\) \{([\s\S]*?)\r?\n  \}\r?\n\r?\n  function diffCargo/);
  assert.ok(tickBody, 'HUD meta tick body should remain parseable by the sleep check');
  assert.ok(!tickBody[1].includes('diffCargo('), 'HUD meta tick should not diff cargo every overlay tick');
  assert.ok(!tickBody[1].includes('cargoItems('), 'HUD meta tick should not read cargo every overlay tick');
}

function checkModalChromeAvoidsFrameDomQueries() {
  const uiRoot = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  assert.ok(uiRoot.includes('this.comms.isModalOpen'), 'uiRoot frame should consume comms modal state directly');
  assert.ok(!uiRoot.includes("document.querySelector('.sf-endgame--c.open')"), 'uiRoot frame should not query endgame modal DOM state');
  assert.ok(uiRoot.includes('_modalBackdropEl'), 'uiRoot should cache the shared modal backdrop element');
}

function checkFullscreenCompositorShellsSleep() {
  const css = readFileSync(new URL('../styles/ui.css', import.meta.url), 'utf8');
  const screenManager = readFileSync(new URL('../src/ui/screenManager.js', import.meta.url), 'utf8');
  const loadingPresenter = readFileSync(new URL('../src/ui/loadingPresenter.js', import.meta.url), 'utf8');
  const uiRoot = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  const hudStyles = readFileSync(new URL('../src/ui/views/hudStyles.js', import.meta.url), 'utf8');
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const modalBackdrop = blockFor(css, '#modal-backdrop');
  const dockOverlay = blockFor(css, '#sf-dock-overlay');
  const lockRing = blockFor(hudStyles, '.sf-lockring');
  const lockRingActive = blockFor(hudStyles, '.sf-lockring.active');
  const lockDiamond = blockFor(hudStyles, '.sf-lockdiamond');
  const lockDiamondVisible = blockFor(hudStyles, '.sf-lockdiamond.visible');

  // The backdrop fades (opacity + a delayed visibility flip, 484894552), so its base rule may stay
  // display:block as long as it is invisible there; the [hidden] rule asserted next is what takes the
  // closed backdrop out of the compositor tree (screenManager sets hidden whenever no screen is open).
  assert.ok(/display:\s*none/.test(modalBackdrop) || (/visibility:\s*hidden/.test(modalBackdrop) && /pointer-events:\s*none/.test(modalBackdrop)),
    'closed modal backdrop must not stay in the compositor tree');
  assert.match(css, /#modal-backdrop\[hidden\]\s*\{[^}]*display:\s*none\s*!important/i, 'hidden modal backdrop should be display:none');
  assert.match(css, /body\.ui-modal-open\s+#modal-backdrop\s*\{[^}]*(display:\s*block|visibility:\s*visible)/i, 'modal backdrop should still be wired for open screens');
  assert.match(loadingPresenter, /overlay\.style\.display\s*=\s*'none'/, 'boot overlay should be removed from display after its fade');
  assert.match(screenManager, /backdrop\.hidden\s*=\s*!\s*open/, 'screen manager should unmount the shared backdrop when no screen is open');
  assert.match(dockOverlay, /pointer-events:\s*none/, 'docking overlay should not intercept input while inactive');
  assert.match(css, /#sf-dock-overlay\[hidden\]\s*\{[^}]*display:\s*none\s*!important/i, 'hidden docking overlay should be display:none in static CSS');
  assert.match(hudStyles, /\.sf-dock-fade\[hidden\]\s*\{[^}]*display:\s*none\s*!important/i, 'hidden docking overlay should be display:none in injected HUD CSS');
  assert.match(uiRoot, /dockFade\.hidden\s*=\s*true/, 'docking overlay should return to hidden after the fade');
  assert.match(uiRoot, /dockFade\.hidden\s*=\s*false/, 'docking overlay should only mount while the transition is active');
  // Combat marks retain their layout through the grace window and fade before visibility sleeps.
  // Both hiding mechanisms are valid; opacity alone must not leave an idle mark visible to paint.
  assert.ok(/display:\s*none/.test(lockRing) || /visibility:\s*hidden/.test(lockRing),
    'idle lock ring should be hidden after its feedback fade');
  assert.ok(/display:\s*block/.test(lockRingActive) || /visibility:\s*visible/.test(lockRingActive),
    'active lock ring should still show lock feedback');
  assert.ok(/display:\s*none/.test(lockDiamond) || /visibility:\s*hidden/.test(lockDiamond),
    'idle target diamond should be hidden after its feedback fade');
  assert.ok(/display:\s*block/.test(lockDiamondVisible) || /visibility:\s*visible/.test(lockDiamondVisible),
    'visible target diamond should still show selected targets');
  assert.doesNotMatch(hud, /sf-objectives/, 'legacy multi-objective list is deleted from the HUD');
  assert.match(hud, /missionTracker\.style\.display\s*=\s*'none'/, 'active-objective command surface starts asleep');
  assert.match(hud, /setDisplay\(missionTracker,\s*true\)/, 'single active-objective command surface remounts when populated');
  assert.match(hud, /setDisplay\(missionTracker,\s*false\)/, 'single active-objective command surface sleeps when no goal exists');
}

function blockFor(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm'));
  assert.ok(match, `${selector} CSS block should be present`);
  return match[1];
}

// Moving HUD markers now use the shared canvas. Their motion and the corresponding DOM
// writes are exercised on a mounted HUD in check-ui-identity. The stick still moves in uiRoot.
function checkFlightCursorMotion() {
  const root = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  assert.doesNotMatch(root, /\.style\.(?:left|top)\s*=(?!=)|setStyle\([^,]+,\s*['"](?:left|top)['"]/,
    'moving the flight stick must not trigger layout');
  assert.match(root, /translate3d\(/, 'the combat stick should move by transform');
}

const dom = installDom();
try {
  checkFloatingTextSleepsWhenInactive();
  checkDamageIndicatorsSleepWhenInactive();
} finally {
  dom.restore();
}
checkHudMetaCargoIsEventDriven();
checkModalChromeAvoidsFrameDomQueries();
checkFullscreenCompositorShellsSleep();
checkFlightCursorMotion();
console.log('UI frame sleep checks OK');
