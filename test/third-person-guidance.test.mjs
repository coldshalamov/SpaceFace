import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { render } from '../src/render/renderer.js';
import { objectiveBearingGlyph, objectiveBearingDeg } from '../src/ui/hud.js';
import { createScreenProjectionMemo, resolveFlightEdgePlacement, resolveSelectedTargetMarker } from '../src/ui/flightViewProjection.js';

function fixture(yaw) {
  const player = { id: 1, pos: { x: 700, z: -900 }, rot: yaw };
  const fx = Math.cos(yaw), fz = Math.sin(yaw);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  camera.position.set(player.pos.x - fx * 58, 22, player.pos.z - fz * 58);
  camera.lookAt(player.pos.x + fx * 36, 0, player.pos.z + fz * 36);
  camera.updateMatrixWorld();
  const host = Object.assign(Object.create(render), { cam: { obj: camera }, _frameMembrane: null });
  const state = { entities: new Map([[1, player]]), playerId: 1, settings: { gameplay: { steeringView: 'racing' } }, camera: { obj: camera } };
  return { player, state, host, target(forward, right = 0) {
    return { alive: true, pos: { x: player.pos.x + fx * forward - fz * right, z: player.pos.z + fz * forward + fx * right } };
  } };
}

test('selected contact and objective edge directions follow each chase heading, including aft', () => {
  const old = globalThis.window; globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  try {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const f = fixture(yaw);
      for (const [forward, right, edge, glyph] of [[-500, 0, 'bottom', '↓'], [0, 500, 'right', '→'], [0, -500, 'left', '←']]) {
        const target = f.target(forward, right), projected = f.host.worldToScreen(target.pos);
        const marker = resolveSelectedTargetMarker(f.player, target, projected, 1280, 720);
        assert.equal(marker.offscreen, true);
        assert.equal(marker.edge, edge, `selected target edge, yaw ${yaw}`);
        assert.equal(resolveFlightEdgePlacement(1280, 720, projected).edge, edge, 'objective uses the same bearing');
        assert.equal(objectiveBearingGlyph(f.state, { pos: target.pos }), glyph);
        if (forward < 0) assert.equal(marker.aft, true);
      }
      assert.equal(objectiveBearingGlyph(f.state, { pos: f.target(500).pos }), '↑');
      assert.ok(Math.abs(objectiveBearingDeg(f.state, { pos: f.target(500).pos })) < 1e-6);
    }
  } finally { if (old === undefined) delete globalThis.window; else globalThis.window = old; }
});

test('unarmed selected targets transition from on-screen to edge and clear when destroyed', () => {
  const f = fixture(0), target = f.target(100), out = {};
  const before = JSON.stringify(target);
  assert.equal(resolveSelectedTargetMarker(f.player, target, { x: 500, y: 300, onScreen: true }, 1280, 720, out), out);
  assert.equal(out.offscreen, false); assert.equal(out.x, 500);
  resolveSelectedTargetMarker(f.player, target, { x: 1500, y: 300, onScreen: false }, 1280, 720, out);
  assert.equal(out.offscreen, true); assert.equal(out.edge, 'right'); assert.ok(out.x < 1280);
  assert.equal(JSON.stringify(target), before, 'guidance never writes an entity');
  target.alive = false;
  assert.equal(resolveSelectedTargetMarker(f.player, target, { x: 500, y: 300 }, 1280, 720), null);
  assert.equal(resolveSelectedTargetMarker(f.player, null, { x: 500, y: 300 }, 1280, 720), null);
});

test('selected edge range includes height without changing the projected bearing', () => {
  const f = fixture(0), target = f.target(0), out = {};
  const projected = { x: 640, y: 942, onScreen: false };
  f.player.pos.y = 45;
  target.pos.y = 0;
  resolveSelectedTargetMarker(f.player, target, projected, 1280, 720, out);
  assert.equal(out.distance, 45);
  assert.equal(out.edge, 'bottom');
  target.pos.x -= 60;
  delete target.pos.y;
  resolveSelectedTargetMarker(f.player, target, projected, 1280, 720, out);
  assert.equal(out.distance, 75);
  assert.equal(out.aft, true);
  target.pos.y = 45;
  resolveSelectedTargetMarker(f.player, target, projected, 1280, 720, out);
  assert.equal(out.distance, 60);
});

test('AFT follows the pitched nose even when banked and stationary', () => {
  const f = fixture(Math.PI / 2);
  f.player.vel = { x: 0, y: 0, z: 0 };
  for (const sign of [-1, 1]) {
    f.player.pitch = sign * 0.5;
    f.player.bank = sign * 0.7;
    for (const forward of [10, -10]) {
      const target = f.target(forward);
      target.pos.y = -sign * forward * 4;
      const projected = { x: 640, y: target.pos.y > 0 ? -320 : 1040, onScreen: false };
      const marker = resolveSelectedTargetMarker(f.player, target, projected, 1280, 720);
      assert.equal(marker.aft, forward > 0, 'height puts the contact across the hull midplane');
      assert.equal(marker.edge, target.pos.y > 0 ? 'top' : 'bottom');
    }
  }
});

test('near-centered aft projection remains a finite downward cue on narrow screens', () => {
  const edge = resolveFlightEdgePlacement(360, 640, { x: 180, y: 320, behind: true }, 34);
  assert.equal(edge.edge, 'bottom'); assert.equal(edge.y, 606);
  assert.ok(Number.isFinite(edge.x) && Number.isFinite(edge.angleRad));
});

test('bearing follows camera turn lag, while overhead retains fixed world orientation', () => {
  const f = fixture(0), point = f.target(500);
  f.player.rot = Math.PI;
  assert.equal(objectiveBearingGlyph(f.state, { pos: point.pos }), '↑', 'picture, not ahead-of-camera hull yaw');
  f.state.settings.gameplay.steeringView = 'overhead';
  assert.equal(objectiveBearingGlyph(f.state, { pos: point.pos }), '↑', 'request alone cannot move the bearing');
  f.state.camera = fixture(Math.PI / 2).state.camera;
  assert.equal(objectiveBearingGlyph(f.state, { pos: point.pos }), '←');
});

test('screen projection memo projects each point once per pass, copies scalars into any scratch, and resets each pass', () => {
  let calls = 0;
  const projector = (w, out) => {
    calls++;
    const o = out || {};
    o.x = w.x * 2; o.y = w.z * 2; o.onScreen = true; o.behind = false;
    return o;
  };
  const memo = createScreenProjectionMemo();
  const out = {};
  assert.equal(memo.project({ x: 1, y: 0, z: 10 }, out), null, 'no projection before begin');
  memo.begin(projector);
  memo.project({ x: 1, y: 0, z: 10 }, out);
  assert.equal(calls, 1);
  assert.equal(out.x, 2);
  memo.project({ x: 1, y: 0, z: 10 }, out);
  assert.equal(calls, 1, 'adjacent labels share the projection');
  // bad4de0358 (FX-18): two readers of one point project once per pass; scalars are
  // copied out of the memo's own scratch into whichever scratch the caller lends.
  const other = {};
  assert.equal(memo.project({ x: 1, y: 0, z: 10 }, other), other);
  assert.equal(other.y, 20, 'a fresh scratch receives the copied result');
  assert.equal(calls, 1, 'a fresh scratch still shares the one projection');
  memo.project({ x: 2, y: 0, z: 20 }, out);
  assert.equal(out.x, 4);
  assert.equal(calls, 2);
  memo.project({ x: 1, y: 0, z: 10 }, out);
  assert.equal(out.x, 2, 'returning to the first point re-copies its cached scalars');
  assert.equal(calls, 2, 'returning to the first point reuses its entry this pass');
  memo.begin(projector);
  memo.project({ x: 1, y: 0, z: 10 }, out);
  assert.equal(calls, 3, 'begin drops every entry');
});

test('screen projection memo never matches a non-finite point', () => {
  let calls = 0;
  const memo = createScreenProjectionMemo();
  memo.begin((w, out) => {
    calls++;
    const o = out || {};
    o.x = 0; o.y = 0; o.onScreen = false;
    return o;
  });
  const out = {};
  for (const x of [NaN, Infinity]) {
    memo.project({ x, y: 0, z: 0 }, out);
    memo.project({ x, y: 0, z: 0 }, out);
  }
  assert.equal(calls, 4, 'non-finite points always re-project');
});
