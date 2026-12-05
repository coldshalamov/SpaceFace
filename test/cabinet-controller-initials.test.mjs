import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createCabinetEntryBand } from '../src/ui/swarmCabinet.js';
import {
  resetCrucibleMetaForTests,
  settleCrucibleRun,
  submitCabinetInitials,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const RULES = {
  mode: 'swarm', arenaId: 'helios_core', balanceRevision: 'cabinet-pad-test',
  physicsRevision: 'rapier-test', scoringRevision: 'survival-v1', difficulty: 'contender',
  loadoutRules: '{"ruleset":"swarm","starter":"physics_toolkit"}', simulationAssistProfile: 'assisted', complete: true,
};

function storage() {
  const map = new Map();
  return {
    getItem: key => map.get(key) ?? null,
    setItem(key, value) { map.set(key, value); },
  };
}

function resultWithEntry() {
  resetCrucibleMetaForTests();
  useCrucibleMetaStorage(storage());
  useCrucibleMetaClock(() => '2026-10-20T12:00:00.000Z');
  const result = {
    outcome: 'defeat', seed: 4242, ruleset: 'swarm', arenaId: 'helios_core', wave: 4,
    deepestWave: 4, wavesCleared: 3, highestRoundEntered: 4, lastRoundCleared: 3,
    roundThreatBudget: 100, roundThreatResolved: 50, score: 1200, credits: 80, bestChain: 7,
    recordRules: { ...RULES },
  };
  const settled = settleCrucibleRun({
    result,
    run: { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', recordRules: result.recordRules },
  });
  return settled.result;
}

function classed(node, selector) {
  return selector.startsWith('.') && node.className.split(/\s+/).includes(selector.slice(1));
}

function dressDom(doc) {
  doc.activeElement = null;
  doc.documentElement = doc._make('html');
  const dress = (node) => {
    node.contains = target => node === target || (node.children || []).some(child => dress(child).contains?.(target) || child.contains?.(target));
    node.closest = selector => {
      for (let at = node; at; at = at.parentNode) if (classed(at, selector)) return at;
      return null;
    };
    node.removeChild = child => {
      const at = node.children.indexOf(child);
      if (at >= 0) node.children.splice(at, 1);
      if (child) child.parentNode = null;
      return child;
    };
    node.dispatchEvent = event => {
      event.target ||= node;
      event.preventDefault ||= function () { this.defaultPrevented = true; };
      event.stopPropagation ||= function () { this.propagationStopped = true; };
      for (let at = node; at && !event.propagationStopped; at = at.parentNode) {
        for (const fn of at.listeners?.[event.type] || []) fn(event);
      }
      return true;
    };
    node.focus = () => {
      doc.activeElement = node;
      node.dispatchEvent({ type: 'focusin' });
    };
    node.click = () => node.dispatchEvent({ type: 'click', detail: 0 });
    for (const child of node.children || []) dress(child);
    return node;
  };
  return node => dress(node);
}

function key(node, keyValue) {
  node.dispatchEvent({ type: 'keydown', key: keyValue });
}

test('pad initials cells cycle A-Z then 0-9, move by cell, and save through the same path', () => {
  const result = resultWithEntry();
  const doc = fakeDom();
  const dress = dressDom(doc);
  doc.documentElement.classList.add('sf-gamepad-focus');
  let savedInitials = null;
  const band = createCabinetEntryBand({ doc, result, onSaved: initials => { savedInitials = initials; } });
  dress(band);

  const input = findAll(band, node => node.className === 'k-input')[0];
  const cells = findAll(band, node => node.className.split(/\s+/).includes('sf-cabinet-entry__cell'));
  const status = findAll(band, node => node.attributes.role === 'status')[0];
  assert.equal(cells.length, 3);
  assert.equal(input.hidden, undefined);
  assert.ok(cells.every(cell => cell.hidden === true), 'keyboard/touch keep the text field and no visible cells');

  input.focus();
  assert.equal(input.hidden, true);
  assert.ok(cells.every(cell => cell.hidden === false));
  assert.equal(doc.activeElement, cells[0], 'pad focus enters the first letter cell');

  key(cells[0], 'ArrowUp');
  cells[1].focus();
  key(cells[1], 'ArrowDown');
  cells[2].focus();
  key(cells[2], 'ArrowUp');
  assert.equal(input.value, 'B9B');
  assert.deepEqual(cells.map(cell => cell.textContent), ['B', '9', 'B']);

  const outRight = { type: 'keydown', key: 'ArrowRight' };
  cells[2].dispatchEvent(outRight);
  assert.ok(!outRight.defaultPrevented, 'Right from the last cell hands the pad back to the plate (Save initials)');
  const outLeft = { type: 'keydown', key: 'ArrowLeft' };
  cells[0].dispatchEvent(outLeft);
  assert.ok(!outLeft.defaultPrevented, 'Left from the first cell hands the pad back to the plate');
  const inside = { type: 'keydown', key: 'ArrowRight' };
  cells[0].dispatchEvent(inside);
  assert.ok(inside.defaultPrevented, 'Right between cells stays inside the cells');
  assert.equal(findAll(band, node => node.attributes.role === 'listbox')[0].dataset.padOwnsArrows, 'true',
    'only the cells opt in to keeping the pad arrow; kit lists still let the pad leave at their ends');

  cells[2].click();
  assert.equal(savedInitials, 'B9B');
  assert.equal(status.textContent, 'Saved as B9B.');
  assert.equal(submitCabinetInitials(result.cabinetEntryId, 'B9B').ok, true, 'the real save path owns the same initials');
});

test('pad input routing keeps cell arrows inside the listbox and B on the skip action', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/ui/input.js', import.meta.url)), 'utf8');
  assert.match(source, /keyEvent\.defaultPrevented/);
  assert.match(source, /\.sf-cabinet-entry\.is-pad-entry/);
  assert.match(source, /\.sf-cabinet-entry__skip/);
});
