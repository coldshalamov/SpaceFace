// The cached Swarm door reads its profile-derived rows (the Resume round N button and the
// earned-hull locks) once in mount. Leaving to the title is the run boundary where a run may
// have changed either fact, so the door must not survive it stale.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { crucibleScreen } from '../src/ui/screens/crucible.js';
import { wireMenuExit } from '../src/ui/uiRoot.js';
import {
  clearSwarmResume,
  loadCrucibleMeta,
  resetCrucibleMetaForTests,
  saveCrucibleMeta,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
  writeSwarmResume,
} from '../src/systems/survivalRecords.js';
import { clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { installDom } from './helpers/mini-dom.mjs';

function memoryStorage() {
  const rows = new Map();
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => rows.set(key, String(value)),
    removeItem: (key) => rows.delete(key),
  };
}

function resumeRecord(wave = 5) {
  return {
    wave, seed: 4242, arenaId: 'helios_core', ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] },
    run: { wave: wave - 1, credits: 40 },
  };
}

function mountDoor(t, { resume = null, saucer = false } = {}) {
  clearCrucibleSetup();
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  useCrucibleMetaClock(() => '2026-12-16T00:00:00.000Z');
  const meta = loadCrucibleMeta();
  if (saucer) meta.crossover.earned['hull:ship_saucer'] = { wave: 30, at: '2026-12-16T00:00:00.000Z' };
  saveCrucibleMeta(meta);
  if (resume) assert.equal(writeSwarmResume(resumeRecord(resume)), true);

  const dom = installDom();
  const { document } = dom;
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const createElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.append = (...children) => {
      for (const child of children) {
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    };
    node.prepend = (child) => node.insertBefore(child, node.firstChild);
    node.removeChild = (child) => {
      const at = node.childNodes.indexOf(child);
      if (at >= 0) node.childNodes.splice(at, 1);
      child.parentNode = null;
      return child;
    };
    node.replaceChild = (child, previous) => { previous.replaceWith(child); return previous; };
    node.replaceChildren = (...children) => {
      for (const child of [...node.childNodes]) node.removeChild(child);
      node.append(...children);
    };
    return node;
  };
  const screens = document.createElement('div');
  screens.id = 'screens';
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-backdrop';
  document.body.append(screens, backdrop);

  const bus = createBus();
  const state = createGameState(4242);
  const registry = { get: () => null };
  const screenManager = createScreenManager({ state, bus, registry, helpers: {} });
  screenManager.register(crucibleScreen);
  const owner = { state, bus, screenManager, _cancelPendingScreenRetry() {} };
  wireMenuExit(owner);
  t.after(() => {
    try { screenManager.destroy(); } catch { /* best-effort */ }
    try { crucibleScreen.dispose?.(); } catch { /* best-effort */ }
    dom.restore();
    useCrucibleMetaStorage(null);
    resetCrucibleMetaForTests();
    clearCrucibleSetup();
  });
  return { storage, document, screens, bus, state, screenManager, owner };
}

function doorElement(screens) {
  return screens.childNodes.find((node) => node.dataset && node.dataset.screen === 'crucible');
}

test('leaving a run updates the Swarm door resume slot and unlocks a newly earned hull', (t) => {
  const h = mountDoor(t);
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first, 'the Swarm door mounted');
  assert.equal(first.querySelector('.sf-play__resume'), null, 'no Resume row before a checkpoint exists');
  const lockedSaucer = first.querySelectorAll('.sf-crd-anyhull-ship')
    .find((node) => node.dataset.starterId === 'hull:ship_saucer');
  assert.ok(lockedSaucer, 'the any-hull list carries the Saucer');
  assert.equal(lockedSaucer.dataset.locked, '1', 'an unearned Swarm hull is locked');

  // The run wrote a checkpoint and earned the Saucer, then the player returned to the title.
  assert.equal(writeSwarmResume(resumeRecord(5)), true);
  const meta = loadCrucibleMeta();
  meta.crossover.earned['hull:ship_saucer'] = { wave: 30, at: '2026-12-16T00:00:00.000Z' };
  saveCrucibleMeta(meta);
  h.bus.emit('game:exitToMenu', { source: 'crucible_results' });
  h.screenManager.pushScreen('crucible');

  const second = doorElement(h.screens);
  assert.ok(second !== first, 'the next open is a fresh mount, not the cached door');
  const resume = second.querySelector('.sf-play__resume');
  assert.ok(resume, 'the fresh door shows the checkpoint it now has');
  assert.match(resume.textContent, /Resume round 5/);
  const saucer = second.querySelectorAll('.sf-crd-hull')
    .find((node) => node.dataset.starterId === 'hull:ship_saucer');
  assert.ok(saucer, 'the earned Saucer joins the Swarm ship selector');
  assert.equal(saucer.dataset.locked, undefined, 'the earned Saucer is no longer locked');
  assert.equal(saucer.querySelector('.sf-crd-lock'), null, 'no lock badge on the earned hull');
  saucer.click();
  assert.equal(saucer.getAttribute('aria-pressed'), 'true', 'the unlocked Saucer can be selected');
});

test('a resume slot consumed by a new run disappears from the next Swarm door', (t) => {
  const h = mountDoor(t, { resume: 7 });
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first.querySelector('.sf-play__resume'), 'the checkpoint is offered on open');
  assert.match(first.querySelector('.sf-play__resume').textContent, /Resume round 7/);

  assert.equal(clearSwarmResume(), true);
  h.bus.emit('game:exitToMenu', { source: 'pause' });
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second.querySelector('.sf-play__resume'), null,
    'the cached checkpoint button does not survive the run that consumed it');
});
