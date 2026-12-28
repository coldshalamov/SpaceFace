// The cabinet keeps its production tape. The title only moves the authored plate.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { SWARM_CABINET_ATTRACT_TAPE } from '../src/ui/swarmCabinetAttractTape.js';
import { cabinetFramePairAt } from '../src/ui/swarmCabinet.js';
import { foundryHallAnchorForStart } from '../src/data/foundryHall.js';
import { existsSync } from 'node:fs';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';

const tape = SWARM_CABINET_ATTRACT_TAPE;
const anchor = foundryHallAnchorForStart(tape.frames[0].player);

test('the production attract tape is a real round-one Foundry fight', () => {
  assert.equal(tape.ruleset, 'swarm');
  assert.equal(tape.arenaId, 'helios_core');
  assert.equal(tape.sampleHz, 10);
  assert.ok(tape.frames.length >= 100, 'the loop is long enough to read as a fight, not a cutaway');
  const totals = { ships: new Set(), props: new Set(), brood: new Set(), projectiles: new Set() };
  let shipRows = 0;
  let broodRows = 0;
  let projectileRows = 0;
  for (const frame of tape.frames) {
    shipRows += frame.ships.length;
    broodRows += frame.brood.length;
    projectileRows += frame.projectiles.length;
    for (const p of frame.ships) totals.ships.add(p.id);
    for (const p of frame.props) totals.props.add(p.id);
    for (const p of frame.brood) totals.brood.add(p.id);
    for (const p of frame.projectiles) totals.projectiles.add(p.id);
  }
  assert.ok(totals.ships.size >= 10, `expected arriving ship lives, got ${totals.ships.size}`);
  // Round one admits its twelve Brood in two groups through the blast doors.
  assert.ok(totals.brood.size >= 12, `expected the opening Brood pack, got ${totals.brood.size}`);
  assert.ok(totals.props.size >= 12, `expected physical props in the pile-up, got ${totals.props.size}`);
  assert.ok(totals.projectiles.size >= 8, `expected projectile lives, got ${totals.projectiles.size}`);
  assert.ok(shipRows > 300 && broodRows > 600 && projectileRows > 100);
  // The tape belongs inside the hall, and its fire reaches across the room rather than
  // orbiting in empty space. Wide projectile travel is the wall-impact evidence.
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (const frame of tape.frames) {
    for (const p of frame.projectiles) {
      const x = p.x - anchor.x; const z = p.z - anchor.z;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  assert.ok(maxX - minX > 400, 'projectile travel crosses multiple screens of the hall');
  assert.ok(maxZ - minZ > 400, 'projectile travel crosses multiple screens of the hall depth');
  const first = tape.frames[0].player;
  assert.equal(Math.round(first.x - anchor.x), 0);
  assert.equal(Math.round(first.z - anchor.z), 260);
});

test('the cabinet keeps both Brood groups, the ships and the counterattack in view together', () => {
  // drawCabinetFrame centers the pilot and fits 1100 world units into the 480x270 canvas height.
  const halfHeight = 550, halfWidth = halfHeight * 480 / 270;
  let consecutive = 0, longest = 0;
  for (const { player, ships, brood, projectiles } of tape.frames) {
    const visible = p => Math.abs(p.x - player.x) < halfWidth && Math.abs(p.z - player.z) < halfHeight;
    const fighting = ships.some(visible) && brood.filter(visible).length >= 12 && projectiles.some(visible);
    consecutive = fighting ? consecutive + 1 : 0;
    longest = Math.max(longest, consecutive);
  }
  assert.ok(longest >= 2 * tape.sampleHz, 'hold the full fight inside the preview for at least two seconds');
});

test('cabinet tape playback interpolates the quantized frames without mutating them', () => {
  const pair = cabinetFramePairAt(tape, 0.15);
  assert.equal(pair.frame, 1);
  assert.equal(pair.alpha, 0.5);
  assert.notEqual(pair.a.player.x, pair.b.player.x);
  const before = JSON.stringify(tape.frames[1]);
  cabinetFramePairAt(tape, 0.15);
  assert.equal(JSON.stringify(tape.frames[1]), before);
});

// New rule (title dwell runner): the title's picture is the authored plate. The live Foundry stage
// and its title-attract / title-field scenes are gone; the cabinet tape above still feeds the
// Swarm cabinet and the kill-cam.
test('the title requests no stage and the idle drift only arms the plate', (t) => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  try {
    assert.equal(mainMenuScreen.stage, undefined);
    const rootEl = { dataset: {} };
    const ctx = { state: { settings: { video: {} } }, bus: { emit() {}, on() { return () => {}; } } };
    mainMenuScreen._startIdleAttract({ ctx, state: ctx.state, rootEl });
    assert.equal(rootEl.dataset.attract, '1');
    mainMenuScreen._cancelArrival();
    assert.equal(rootEl.dataset.attract, undefined, 'cancelling the entrance also disarms drift');
    assert.equal(mainMenuScreen._attractLive, false);
    const reduced = { dataset: {} };
    const calm = { state: { settings: { video: { motionReduce: true } } }, bus: ctx.bus };
    mainMenuScreen._startIdleAttract({ ctx: calm, state: calm.state, rootEl: reduced });
    assert.equal(reduced.dataset.attract, undefined, 'reduced motion keeps the still');
    mainMenuScreen._stopIdleAttract();
  } finally {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
  assert.equal(existsSync(new URL('../src/render/titleAttractStage.js', import.meta.url)), false);
});
