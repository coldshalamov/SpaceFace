import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { packCombatTable } from '../src/core/combatTable.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { createTimeEffects, easedPacingScale } from '../src/core/timeEffects.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS } from '../src/data/telekinesis.js';
import { createBloom } from '../src/render/bloom.js';
import { POST_PROCESS_ROUTE, render as renderSystem } from '../src/render/renderer.js';
import { createTelekinesisVfx, SLOW_TIME_GREY, SLOW_TIME_POST_UNIFORMS } from '../src/render/telekinesisVfx.js';
import { telekinesis } from '../src/systems/telekinesis.js';

function ship(id, x, z, team = 1) {
  return { id, occupantGeneration: id, type: 'ship', pos: { x, z }, vel: { x: 0, z: 0 },
    team, mass: 16, radius: 5, hull: 100, alive: true, collides: true,
    data: { ai: { archetype: 'pirate' } } };
}

function flight(t, bodies, { wide = false, raycast = null, gameSpeed = 1 } = {}) {
  const player = ship(1, 0, 0, 0);
  const all = [player, ...bodies];
  const state = createGameState(17);
  state.playerId = player.id;
  state.mode = 'flight';
  state.settings.gameplay.gameSpeed = gameSpeed;
  state.run = { ...state.run, ruleset: 'swarm' };
  if (wide) state.run.pilot = { nodes: ['conjurer_wide_mind'], points: {}, level: 5 };
  state.entities = new Map(all.map((body) => [body.id, body]));
  state.entityList = all;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32);
  state.spatialHash.rebuild(all);
  packCombatTable(state);
  state.input = { aimWorld: { x: 0, z: 0 }, selectEdges: [], telekinesisEdges: [] };

  const system = Object.create(telekinesis);
  system.init({ state, bus: createBus(), helpers: {}, timeEffects: createTimeEffects(state) });
  const pointer = new EventTarget();
  const vfx = createTelekinesisVfx({ THREE, scene: new THREE.Scene(), eventTarget: pointer, raycast });
  t.after(() => { system.destroy(); vfx.dispose(); });
  system.update(1 / 60, state);
  let now = 1000;
  const localize = (x, z, out) => { out.x = x - 10; out.z = z + 20; };
  const present = (ms) => {
    now += ms;
    vfx.update(state, localize, { wallDt: ms / 1000, rate: easedPacingScale(state, now) });
    return vfx.slowTimeMaskInputs();
  };
  const step = (...edges) => {
    state.input.telekinesisEdges = edges;
    state.tick++;
    state.simTime += 1 / 60;
    system.update(1 / 60, state);
    return present(16);
  };
  function mouse(type, x, z) {
    state.input.aimWorld.x = x;
    state.input.aimWorld.z = z;
    const event = new Event(type);
    event.button = 2;
    pointer.dispatchEvent(event);
    if (type !== 'mousemove') return step({ kind: 'right', pressed: type === 'mousedown', x, z });
    return present(16);
  }
  function select(x, z) {
    state.input.selectEdges = [{ kind: 'tab', x, z }];
    tickSelection(state);
    state.input.selectEdges.length = 0;
    return state.player.targetId;
  }
  present(0);
  return { mouse, step, present, select, state,
    box(x0, z0, x1, z1) { mouse('mousedown', x0, z0); return mouse('mouseup', x1, z1); } };
}

test('live telekinesis feeds the mask the Tab hull, three caught hulls, and the two painted rectangles', (t) => {
  const h = flight(t, [ship(2, 250, 200), ship(3, 55, 55), ship(4, 73, 57), ship(5, 165, 45)], {
    raycast: ({ x, y }, out) => { out.x = x * 200; out.z = y * 200; return out; },
  });
  assert.equal(h.select(250, 200), 2);
  h.mouse('mousedown', 30, 30);
  h.present(TELEKINESIS_EASE_IN_MS);
  h.mouse('mouseup', 90, 90);
  h.mouse('mousedown', 120, 18);
  const inputs = h.mouse('mousemove', 250, 66);
  assert.deepEqual(inputs.bodyIds.slice(0, inputs.bodyCount), [1, 2, 3, 4, 5]);
  assert.equal(inputs.boxCount, 2);
  assert.equal(inputs.boxVertexCount, 12);
  const xyz = (offset) => [...inputs.boxPositions.slice(offset, offset + 3)];
  assert.deepEqual(xyz(0), [20, 0.25, 50], 'starts at the painted corner in render-local space');
  assert.deepEqual(xyz(24), [190, 0.25, 86], 'the dragged cut-out ends at the same clip edge as the paint');
});

test('Wide Mind masks four boxes and the ten nearest caught hulls even in a crowd', (t) => {
  const crowd = Array.from({ length: 42 }, (_, i) => ship(i + 3, 103 + i, 100)).reverse();
  const h = flight(t, [ship(2, 250, 200), ...crowd], { wide: true });
  assert.equal(h.select(250, 200), 2);
  h.mouse('mousedown', 60, 60);
  h.present(TELEKINESIS_EASE_IN_MS);
  h.mouse('mouseup', 140, 140);
  for (let i = 0; i < 5; i++) h.box(300, 70 + i * 45, 331, 99 + i * 45);
  const inputs = h.present(60);
  assert.equal(h.state.player.telekinesis.boxes.length, 6);
  assert.equal(inputs.boxCount, 4);
  assert.equal(inputs.bodyCount, 12);
  assert.deepEqual(inputs.bodyIds, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('the mask is idle at normal pace and follows the live release ease', (t) => {
  const h = flight(t, [ship(2, 105, 100)], { gameSpeed: 0.85 });
  assert.equal(h.present(16), null);
  h.mouse('mousedown', 60, 60);
  h.present(TELEKINESIS_EASE_IN_MS);
  h.mouse('mouseup', 140, 140);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, SLOW_TIME_GREY);
  assert.ok(h.step({ kind: 'cancel', pressed: true, x: 0, z: 0 }));
  assert.ok(h.present(TELEKINESIS_EASE_OUT_MS / 2));
  assert.ok(SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0 && SLOW_TIME_POST_UNIFORMS.uSlowTime.value < SLOW_TIME_GREY);
  assert.equal(h.present(TELEKINESIS_EASE_OUT_MS), null);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
});

test('High quality binds the same live slow-time colour mask as the bloom composite', (t) => {
  const h = flight(t, [ship(2, 105, 100)]);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
  const roots = new Map();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  for (const id of [1, 2]) {
    const hull = new THREE.Mesh(geometry, material);
    roots.set(id, hull);
    scene.add(hull);
  }
  t.after(() => { geometry.dispose(); material.dispose(); });

  let target = null;
  let maskDraw;
  let composite;
  const gl = {
    FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 2, LINK_STATUS: 3,
    checkFramebufferStatus: () => 2,
    getProgramParameter: () => true,
  };
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false, maxSamples: 0 },
    autoClear: true,
    getPixelRatio: () => 1,
    getContext: () => gl,
    properties: { get: () => ({ currentProgram: { program: {} } }) },
    getRenderTarget: () => target,
    setRenderTarget(next) { target = next; },
    clear() {},
    compile() {},
    render(drawnScene) {
      if (drawnScene.name === 'sf-slow-time-mask') maskDraw = target.texture;
      const shader = drawnScene.children[0]?.material;
      const u = shader?.uniforms;
      if (u?.uSlowTimeMaskReady) {
        composite = {
          maskEnabled: shader.defines?.SF_SLOW_TIME_MASK === 1 || shader.fragmentShader.includes('#define SF_SLOW_TIME_MASK'),
          texture: u.tSlowTimeMask.value,
          ready: u.uSlowTimeMaskReady.value,
        };
      }
    },
  };
  let maskInputs;
  const bloom = createBloom(renderer, 64, 64, {
    readSlowTimeMask: () => ({ boxesAndBodies: maskInputs, roots, selectionInk: null }),
  });
  const owner = Object.assign(Object.create(renderSystem), {
    renderer, scene, bloom, state: h.state, viewport: { width: 64, height: 64 },
    _readSlowTimeMask: () => ({ boxesAndBodies: maskInputs, roots, selectionInk: null }),
    _syncPostOptions() {},
    _unreadyDrawableGuard: { hide() {}, restore() {} },
  });
  t.after(() => { owner._renderGraph?.dispose(); bloom.dispose(); });

  const video = h.state.settings.video;
  Object.assign(video, { qualityPreset: 'high', renderGraph: true, ao: false, bloom: false });
  bloom.enabled = false;
  assert.equal(h.select(105, 100), 2);
  h.mouse('mousedown', 60, 60);
  maskInputs = h.present(TELEKINESIS_EASE_IN_MS);
  assert.deepEqual(maskInputs.bodyIds.slice(0, maskInputs.bodyCount), [1, 2]);

  const graphRoute = owner._selectPostRoute();
  assert.equal(graphRoute, POST_PROCESS_ROUTE.GRAPH);
  assert.equal(owner._renderPostRoute(graphRoute, scene, camera), true);
  assert.ok(maskDraw?.isTexture, 'the graph rendered the live mask');
  const graphTexture = maskDraw;
  assert.deepEqual(composite, { maskEnabled: true, texture: graphTexture, ready: 1 });

  video.renderGraph = false;
  const bloomRoute = owner._selectPostRoute();
  assert.equal(bloomRoute, POST_PROCESS_ROUTE.BLOOM);
  maskDraw = undefined;
  owner._renderPostRoute(bloomRoute, scene, camera);
  assert.ok(maskDraw?.isTexture, 'the bloom route has its own mask target');
  assert.notEqual(maskDraw, graphTexture, 'the graph owns its mask target');
  assert.deepEqual(composite, { maskEnabled: true, texture: maskDraw, ready: 1 });

  h.step({ kind: 'cancel', pressed: true, x: 0, z: 0 });
  maskInputs = h.present(TELEKINESIS_EASE_OUT_MS);
  maskDraw = undefined;
  video.renderGraph = true;
  assert.equal(owner._renderPostRoute(owner._selectPostRoute(), scene, camera), true);
  assert.equal(maskDraw, undefined, 'normal pace skips the mask pass');
  assert.deepEqual(composite, { maskEnabled: true, texture: null, ready: 0 });
});
