#!/usr/bin/env node
// Drive the Load screen's real action handlers, cancelling at the dialog boundary.
import assert from 'node:assert/strict';
import {
  canSave, loadConfirmBody, saveLoadScreen, shouldOfferNewGameShortcut,
  slotConfirmSummary, stageActions,
} from '../src/ui/screens/saveLoad.js';

const meta = {
  savedAt: '2026-06-27T12:00:00.000Z', playtimeS: 3660, credits: 12345,
  sectorName: 'Helios Reach', shipName: 'ship_kestrel',
  objectiveSummary: 'Route: Tethys Trade Hub - Provisions',
};
const slot = 'campaign-a:2';
const summary = slotConfirmSummary(meta);
for (const part of ['Helios Reach', 'Hitch', meta.objectiveSummary, '1h 1m played', '12,345 cr', 'saved ']) {
  assert.ok(summary.includes(part), 'missing ' + part + ' in ' + summary);
}
const screen = Object.create(saveLoadScreen);
const events = [], dialogs = [];
screen._confirm = async options => { dialogs.push(options); return false; };
const ctx = {
  state: { playerId: 1, entities: new Map([[1, { id: 1 }]]) },
  bus: { emit: (...args) => events.push(args) },
};
assert.ok(canSave(ctx));
await screen._act(ctx, 'load', slot, meta, true);
await screen._act(ctx, 'save', slot, meta, true);
assert.equal(dialogs.length, 2);
for (const dialog of dialogs) {
  assert.equal(dialog.danger, true);
  assert.ok(dialog.body.includes('Slot 2'));
  assert.ok(dialog.body.includes(summary));
}
assert.equal(dialogs[0].body, loadConfirmBody(slot, meta));
assert.match(dialogs[0].body, /Unsaved progress is lost/);
assert.match(dialogs[1].body, /cannot be undone/);

const fileIn = { files: [{ name: 'quick-backup.json', size: 128 }], value: 'quick-backup.json' };
await screen._import(ctx, fileIn);
assert.equal(dialogs.length, 3);
assert.equal(dialogs[2].danger, true);
assert.equal(dialogs[2].confirmLabel, 'Import & Load');
assert.match(dialogs[2].body, /quick-backup\.json.*new campaign.*validate and load that save immediately.*Unsaved progress is lost/);
assert.equal(fileIn.value, '', 'cancel lets the same file be selected again');
assert.deepEqual(events, [], 'cancelling must leave the live run and stored files alone');

for (const empty of [{}, null]) {
  assert.equal(shouldOfferNewGameShortcut(empty, false), true);
  assert.equal(shouldOfferNewGameShortcut(empty, true), false);
  assert.deepEqual(stageActions(empty, false, false, '2').map(row => row.action), ['newGame']);
  assert.deepEqual(stageActions(empty, false, true, '2').map(row => row.action), ['save']);
}
assert.equal(shouldOfferNewGameShortcut(meta, false), false);
for (const [id, card] of [['campaign-a:auto-2', meta], [slot, { ...meta, active: false }]]) {
  assert.equal(stageActions(card, true, true, id).some(row => row.action === 'save'), false);
  await screen._act(ctx, 'save', id, card, true);
}
assert.equal(dialogs.length, 3, 'a protected slot cannot be overwritten');
assert.deepEqual(events, []);
console.log('Confirmed slot context, cancellation and protected save actions.');
