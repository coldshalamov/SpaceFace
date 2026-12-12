import test from 'node:test';
import assert from 'node:assert/strict';
import { createRigPreview } from '../src/render/rigPreview.js';
import { swarmDoorStarterCards, swarmDoorSheetForStarterId } from '../src/ui/swarmDoorTraits.js';
import { swarmOpeningGuns } from '../src/ui/crucibleLaunch.js';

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
