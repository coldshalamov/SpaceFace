// The trial of "1 holds them, 2 throws them" (src/systems/friendHold.js, ?friendHold=1), flown on the whole headless
// game: real Rapier, real light crowd, real pilots with their engines on.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGameState } from '../src/core/gameState.js';
import { applyFriendHoldFlag } from '../src/core/friendHoldFlag.js';
import { profileSettingsSnapshot } from '../src/save/profileSettings.js';
import { serializeSettings } from '../src/save/sections/settings.js';
import { applyLaneSetting } from '../src/core/simLaneSharedCommands.js';
import { resolveDomainValue } from '../src/sim/runtime/simReadModel.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { holdRig } from './helpers/holdRig.mjs';

const FOUR = [[200, 0], [230, 60], [180, -70], [260, -20]];

test('four Wasps hold together through a hard flick at cruise and a pass round the ship', async () => {
  const rig = await holdRig({ cruise: 1 });
  try {
    rig.step(150);
    for (const [x, z] of FOUR) rig.light('wasp_swarmer', x, z);
    rig.hand = { x: 215, z: 0 };
    rig.step(6);
    rig.press(1);
    rig.step(50);
    assert.equal(rig.knot().n, 4, 'all four are in the grip');
    let loose = 0, gap = Infinity;
    const watch = () => { const k = rig.knot(); loose = Math.max(loose, k.loose); gap = Math.min(gap, k.gap); };
    rig.hand = { x: 120, z: -180 };
    rig.step(50, watch);
    rig.hand = { x: -170, z: 120 };
    rig.step(75, watch);
    const k = rig.knot();
    assert.equal(k.n, 4, 'nobody shook loose');
    assert.ok(loose < 15, `they move as one thing (worst ${loose.toFixed(1)} WU/s apart)`);
    assert.ok(gap > 20, `the knot went round the ship, not through it (nearest ${gap.toFixed(0)} WU)`);
    assert.ok(k.x < 0, 'and came out on the far side');
    assert.equal(rig.seen.deaths.length + rig.seen.rows.length, 0, 'nothing died in the grip');
    assert.equal(rig.seen.player, 0, 'and the pilot was not hurt');
    rig.step(40);
    assert.equal(rig.held().length, 0, 'the grip ends by itself');
  } finally { rig.done(); }
});

test('2 throws the knot at a Reaver and breaks it', async () => {
  const rig = await holdRig();
  try {
    for (const [x, z] of FOUR) rig.light('wasp_swarmer', x, z);
    const reaver = rig.full('reaver_pirate', 480, 0);
    rig.hand = { x: 210, z: 0 };
    rig.step(6);
    rig.press(1);
    rig.step(80, () => {
      const dx = reaver.pos.x - rig.player.pos.x, dz = reaver.pos.z - rig.player.pos.z, d = Math.hypot(dx, dz);
      rig.hand = { x: dx / d * 150, z: dz / d * 150 };
    });
    const ids = rig.held();
    assert.equal(ids.length, 4);
    rig.press(2);
    rig.step();
    assert.equal(rig.held().length, 0, 'the hand is empty');
    for (const body of ids) assert.ok(Math.hypot(body.vel.x, body.vel.z) > 240, 'each leaves at full speed');
    rig.step(100);
    assert.ok(reaver.alive === false || !rig.state.entities.has(reaver.id), 'the Reaver is gone');
    assert.ok(rig.seen.powers.some((p) => p.power === 'shove' && p.result === 'launched' && p.count === 4));
  } finally { rig.done(); }
});

test('without the switch 1 and 2 are Pull and Shove and no hold exists', async () => {
  const rig = await holdRig({ on: false });
  try {
    for (const [x, z] of FOUR) rig.light('wasp_swarmer', x, z);
    rig.step(6);
    rig.press(1);
    assert.ok(Object.values(rig.state.fields.deployed).some((f) => f.kind === 'well'), 'Pull still drops its well');
    rig.step(20);
    rig.press(2);
    assert.ok(Object.values(rig.state.fields.deployed).some((f) => f.kind === 'repulsor'), 'Shove still pulses');
    assert.equal('hold' in rig.state.fields, false);
  } finally { rig.done(); }
});

test('the switch is for one launch: not in the profile, not in a save', () => {
  const state = createGameState(3), writes = [];
  assert.equal(applyFriendHoldFlag(state, '?friendHold=0', () => writes.push(1)), false);
  assert.equal('friendHoldLaunch' in state.settings.gameplay, false, 'off unless asked for');
  assert.equal(applyFriendHoldFlag(state, '?friendHold=1', (s, key, value) => writes.push([key, value])), true);
  assert.deepEqual(writes, [['settings.gameplay.friendHoldLaunch', true]]);
  assert.equal('friendHoldLaunch' in profileSettingsSnapshot(state.settings).gameplay, false);
  assert.equal('friendHoldLaunch' in serializeSettings({ state }).gameplay, false);
  assert.equal(state.settings.gameplay.friendHoldLaunch, true, 'the live run keeps it');
});

test('the page draws the knot and the throw from what the simulation publishes', async () => {
  const rig = await holdRig({ on: false });
  const scene = new THREE.Scene(), fx = new PowerFx(scene, {});
  try {
    applyFriendHoldFlag({ settings: { gameplay: {} } }, '?friendHold=1',
      (_, key, value) => applyLaneSetting(rig.state, key, value)); // as the page's command reaches the worker
    for (const [x, z] of FOUR) rig.light('wasp_swarmer', x, z);
    rig.hand = { x: 215, z: 0 };
    rig.step(6);
    const draw = () => {
      const fields = structuredClone(resolveDomainValue(rig.state, 'fields'));
      fx.update(1 / 60, { ...rig.state, fields, render: { meshes: new Map() } });
      return [fields.hold, fx.sheets.sustainedCursor];
    };
    const [none, bare] = draw();
    assert.equal(none, undefined, 'nothing extra is sent before the first catch');
    rig.press(1);
    rig.step(50);
    const [hold, held] = draw();
    assert.equal(hold.held.length, 4);
    assert.equal(held - bare, 4 * 4 + 1, 'four cups of four strokes and the line from the bow');
    rig.press(2);
    rig.step();
    const [thrown, after] = draw();
    assert.equal(thrown.held.length, 0);
    assert.equal(thrown.thrown.length, 4, 'the throw is drawn on the four that left');
    assert.equal(fx._holdThrew, thrown.threwAt);
    assert.ok(after < held, 'the cups are gone');
  } finally { fx.dispose(); rig.done(); }
});
