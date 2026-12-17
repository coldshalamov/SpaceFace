import test from 'node:test';
import assert from 'node:assert/strict';
import { createRigPreview } from '../src/render/rigPreview.js';
import { createRigShelf } from '../src/ui/screens/rig.js';
import { swarmDoorStarterCards, swarmDoorSheetForStarterId } from '../src/ui/swarmDoorTraits.js';
import { swarmOpeningGuns } from '../src/ui/crucibleLaunch.js';
import { installDom } from './helpers/mini-dom.mjs';

test('hovering the other armory gun paints its live mass and firepower and leaving restores the original fit', () => {
  const { starterId, shipId } = swarmDoorStarterCards()[0];
  const [first, next] = swarmOpeningGuns(shipId);
  const pose = gun => ({ gun, sheet: swarmDoorSheetForStarterId(starterId, gun.defId) });
  const fitted = Object.freeze(pose(first));
  let visible, text;
  const preview = createRigPreview({ fitted, preview: pose, paint(p, stats) { visible = p; text = stats; } });
  preview.focus(next);
  assert.equal(visible.gun, next);
  assert.equal(fitted.gun, first);
  assert.notEqual(visible.sheet.detail.mass, fitted.sheet.detail.mass);
  assert.match(text, /Mass .*→.*Handling.*DPS .*→/);
  preview.clear();
  assert.equal(visible, fitted);
  assert.doesNotMatch(text, /→/);
});

test('createRigShelf dedupes its live strip, refuses paid fits without mutating fitted state, and commits only accepted changes', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const host = dom.document.createElement('div');
  dom.document.body.appendChild(host);
  const { starterId, shipId } = swarmDoorStarterCards()[0];
  const [first, next] = swarmOpeningGuns(shipId);
  const poses = new Map();
  const pose = gun => {
    if (!poses.has(gun)) poses.set(gun, { gun, sheet: swarmDoorSheetForStarterId(starterId, gun.defId) });
    return poses.get(gun);
  };
  const firstPose = pose(first);
  const nextPose = pose(next);
  let lastPose = null;

  const shelf = createRigShelf({
    host,
    fitted: firstPose,
    preview: pose,
    paint(p, trying) {
      lastPose = p;
      return trying && p !== firstPose ? 'Preview · 1,200 cr' : 'Fitted · Free';
    },
  });
  // Mounting again on the same host reuses the one strip instead of stacking live regions.
  const shelf2 = createRigShelf({
    host,
    fitted: firstPose,
    preview: pose,
    paint(p, trying) {
      lastPose = p;
      return trying && p !== firstPose ? 'Preview · 1,200 cr' : 'Fitted · Free';
    },
  });
  assert.equal(host.querySelectorAll('.sf-rig__strip').length, 1);
  assert.equal(shelf2.el.getAttribute('role'), 'status');
  assert.equal(shelf2.el.getAttribute('aria-live'), 'polite');
  assert.equal(shelf2.el.getAttribute('aria-atomic'), 'true');

  shelf2.focus(next);
  assert.equal(lastPose, nextPose);
  assert.equal(shelf2.el.dataset.rigState, 'preview');
  assert.match(shelf2.el.textContent, /1,200 cr.*→/);

  // A refused fit speaks its reason and keeps the committed baseline untouched.
  shelf2.refuse('Need 1,200 cr — 900 cr on hand');
  assert.equal(shelf2.el.dataset.rigState, 'refused');
  assert.equal(shelf2.el.textContent, 'Need 1,200 cr — 900 cr on hand');
  assert.equal(lastPose, firstPose);

  // Clearing returns to the unchanged committed baseline without arrows.
  shelf2.clear();
  assert.equal(shelf2.el.dataset.rigState, 'fitted');
  assert.equal(lastPose, firstPose);
  assert.doesNotMatch(shelf2.el.textContent, /→/);

  // Committing an accepted fit updates the baseline and state.
  shelf2.commit(nextPose, 'Fitted · Paid 1,200 cr');
  assert.equal(shelf2.el.dataset.rigState, 'accepted');
  assert.equal(shelf2.el.textContent, 'Fitted · Paid 1,200 cr');
  shelf2.clear();
  assert.equal(lastPose, nextPose);

  // Dispose clears stale announcement text and removes the strip.
  shelf2.dispose();
  assert.equal(shelf2.el.textContent, '');
  assert.equal(host.querySelector('.sf-rig__strip'), null);
  shelf.dispose();
});
