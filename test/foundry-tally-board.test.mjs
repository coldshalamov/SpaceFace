import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGameState } from '../src/core/gameState.js';
import {
  FOUNDRY_GATE_BACK_X, FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE, planFoundryHall,
} from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createChaseCamera } from '../src/render/camera.js';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import {
  createFoundryTallyBoard, FOUNDRY_TALLY_BOARD_LAYOUT, FOUNDRY_TALLY_PULSE_AMPLITUDE,
  tallyBoardPulseAt,
} from '../src/render/arenaSets/foundryTallyBoard.js';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';
import { SWARM_CHASE_ZOOM } from '../src/render/camera.js';

function createFakeDocument({ allowContext = true } = {}) {
  const canvases = [];
  const doc = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const draws = [];
      const stamps = [];
      let currentDraw = null;
      const context = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        textAlign: '',
        textBaseline: '',
        font: '',
        fillRect(x, y, w, h) {
          if (x === 144 && y === 14) {
            currentDraw = { texts: [], litArcs: 0, unlitArcs: 0, rects: [] };
            draws.push(currentDraw);
          }
          if (currentDraw) currentDraw.rects.push([x, y, w, h]);
        },
        strokeRect() {},
        fillText(text, x, y, maxWidth) {
          if (currentDraw) currentDraw.texts.push({ text, x, y, maxWidth, font: this.font });
        },
        beginPath() {},
        moveTo(x, y) { stamps.push({ x, y, color: this.fillStyle }); },
        lineTo() {},
        arc(_x, _y, r) {
          if (!currentDraw) return;
          if (this.fillStyle === '#f5a651' && r >= 7) currentDraw.litArcs++;
          else if (this.fillStyle === '#4a3a2e') currentDraw.unlitArcs++;
        },
        fill() {},
      };
      const canvas = {
        width: 0,
        height: 0,
        draws,
        stamps,
        getContext(kind) {
          assert.equal(kind, '2d');
          return allowContext ? context : null;
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  };
  return { doc, canvases };
}

function installFakeDocument(t, options) {
  const previous = globalThis.document;
  const fake = createFakeDocument(options);
  globalThis.document = fake.doc;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  return fake;
}

function boardWorldCorners(board) {
  board.updateWorldMatrix(true, false);
  const { width, height } = board.geometry.parameters;
  const hw = width / 2;
  const hh = height / 2;
  // PlaneGeometry local corners: top-left (-hw, +hh) is screen-left/top (+x, +z in hall space).
  return {
    frontTop: new THREE.Vector3(-hw, hh, 0).applyMatrix4(board.matrixWorld),
    backTop: new THREE.Vector3(hw, hh, 0).applyMatrix4(board.matrixWorld),
    frontBot: new THREE.Vector3(-hw, -hh, 0).applyMatrix4(board.matrixWorld),
    backBot: new THREE.Vector3(hw, -hh, 0).applyMatrix4(board.matrixWorld),
  };
}

test('headless callers get null cleanly without leaking owned resources', t => {
  const prev = globalThis.document;
  delete globalThis.document;
  t.after(() => { if (prev !== undefined) globalThis.document = prev; });
  const root = new THREE.Group();
  const owned = [];
  assert.equal(createFoundryTallyBoard(root, resource => (owned.push(resource), resource)), null);
  assert.equal(root.children.length, 0);
  assert.equal(owned.length, 0);

  installFakeDocument(t, { allowContext: false });
  assert.equal(createFoundryTallyBoard(root, resource => (owned.push(resource), resource)), null);
  assert.equal(root.children.length, 0);
  assert.equal(owned.length, 0);
});

test('the tally board sits strictly inside the gatehouse roof, clear of roof ribs and the door mouth', t => {
  installFakeDocument(t);
  const root = new THREE.Group();
  const owned = new Set();
  const boardApi = createFoundryTallyBoard(root, resource => (owned.add(resource), resource));
  t.after(() => { for (const resource of owned) resource.dispose(); });
  assert.ok(boardApi);
  assert.equal(root.children.length, 1, 'one quad mesh only, no extra lights or overlays');
  const board = root.getObjectByName("Kiln's tally board");
  assert.ok(board?.isMesh);
  assert.equal(board.castShadow, false);
  assert.equal(board.receiveShadow, false);
  assert.equal(board.matrixAutoUpdate, false, 'static roof board freezes its local matrix');
  assert.equal(board.material.isMeshBasicMaterial, true);
  assert.equal(board.material.toneMapped, false);

  const corners = boardWorldCorners(board);
  const xs = Object.values(corners).map(v => v.x);
  const zs = Object.values(corners).map(v => v.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const g = FOUNDRY_GATEHOUSE;

  // Strictly inside the gatehouse walls and strictly behind the front hazard lip (x = -280.5).
  assert.ok(minX >= FOUNDRY_GATE_BACK_X + 10, `back edge ${minX} stays well inside back wall ${FOUNDRY_GATE_BACK_X}`);
  assert.ok(maxX <= FOUNDRY_GATE_FACE_X - 4, `front edge ${maxX} stays behind door face ${FOUNDRY_GATE_FACE_X}`);
  assert.ok(minZ >= g.z - g.hz + 20 && maxZ <= g.z + g.hz - 20, `Z span [${minZ}, ${maxZ}] sits inside gatehouse roof`);

  // Above the highest roof rib without sharing any roof plane.
  const { roof } = buildFoundryLevelRows();
  const maxRoofTopY = Math.max(...roof.map(([, y, , , h]) => y + h / 2));
  assert.ok(board.position.y >= maxRoofTopY + 0.25, `board y=${board.position.y} clears roof top ${maxRoofTopY}`);

  // Right-side-up orientation: normal points +Y, canvas +X -> world -X (screen right), canvas +Y -> world +Z (screen up).
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(board.quaternion);
  assert.ok(normal.y > 0.999);
  assert.ok(corners.frontTop.x > corners.backTop.x, 'canvas left sits toward screen-left (+x)');
  assert.ok(corners.frontTop.z > corners.frontBot.z, 'canvas top sits toward screen-up (+z)');
});

test('the board never overhangs the roof face in opening or gate-fight views, and stays legible in the gate-fight view', t => {
  installFakeDocument(t);
  const root = new THREE.Group();
  const owned = new Set();
  createFoundryTallyBoard(root, resource => (owned.add(resource), resource));
  t.after(() => { for (const resource of owned) resource.dispose(); });
  const board = root.getObjectByName("Kiln's tally board");
  const corners = boardWorldCorners(board);

  const center = { x: -1900, z: -2460 };
  const frameOrigin = { x: -2048, z: -2048 };
  const hall = planFoundryHall({ at: center });
  const viewport = { innerWidth: 1280, innerHeight: 720 };

  function projectWithCamera({ mode, playerLocal, zoom = SWARM_CHASE_ZOOM }) {
    const state = createGameState(4242);
    const pPos = { x: center.x + playerLocal.x, z: center.z + playerLocal.z };
    const player = { id: 1, type: 'ship', alive: true, pos: pPos, prevPos: { ...pPos },
      vel: { x: 0, z: 0 }, rot: 0, radius: 10, data: {}, flags: {} };
    state.mode = mode === 'opening' ? 'loading' : 'flight';
    state.playerId = 1;
    state.entities.set(1, player);
    state.entityList.push(player);
    state.run = { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, wave: mode === 'opening' ? 1 : 2, phase: 'active', retireToken: 1 };
    state.world.frameOrigin = frameOrigin;
    state.input = { moveX: 0, moveZ: 0, actions: {} };
    state.render = {};
    state.settings.video.fov = 50;
    state.camera.zoom = zoom;
    const camera = createChaseCamera(state, viewport);
    if (mode !== 'opening') camera.applyZoomCommand({ level: zoom });
    for (let i = 0; i < (mode === 'opening' ? 1 : 90); i++) {
      camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, undefined, undefined, center);
    }
    camera.obj.updateMatrixWorld(true);
    return (lx, ly, lz) => {
      const point = new THREE.Vector3(center.x + lx - frameOrigin.x, ly, center.z + lz - frameOrigin.z).project(camera.obj);
      return { x: (point.x + 1) * 640, y: (1 - point.y) * 360 };
    };
  }

  const projectOpening = projectWithCamera({ mode: 'opening', playerLocal: { x: hall.start.x - center.x, z: hall.start.z - center.z } });
  const openCorners = Object.fromEntries(Object.entries(corners).map(([k, v]) => [k, projectOpening(v.x, v.y, v.z)]));
  // b15776ec63 ([FND:PLAY-FIRST-FRAME-CLOSE]) deleted the establishing opening shot: a Swarm
  // run now opens on the chase lens you fly with, centred on the ship at hall start. The
  // gatehouse roof board is legitimately off-frame in that first frame (it sits ~290 WU
  // from the start pocket), so there is no opening clear-rect or digit-size claim to pin
  // here any more; the board's legibility is pinned in the gate-fight view below, and the
  // roof-face relationship is pinned in both views.
  const roofFrontTop = projectOpening(FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE.top + 3.5, corners.frontTop.z);
  const roofFrontBot = projectOpening(FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE.top + 3.5, corners.frontBot.z);
  assert.ok(openCorners.frontTop.x > roofFrontTop.x, 'opening front-top corner stays screen-right of roof face');
  assert.ok(openCorners.frontBot.x > roofFrontBot.x, 'opening front-bottom corner stays screen-right of roof face');

  // CX-181 §7 digit legibility now pins in the gate-fight view below (the first frame is
  // the close chase lens per b15776ec63, where the board is off-frame by design).

  // Gate-fight view: fighting near the gatehouse at ordinary Swarm zoom keeps the board off the door mouth.
  const projectFight = projectWithCamera({ mode: 'chase', playerLocal: { x: -200, z: 260 }, zoom: SWARM_CHASE_ZOOM });
  const fightFrontTop = projectFight(corners.frontTop.x, corners.frontTop.y, corners.frontTop.z);
  const fightFrontBot = projectFight(corners.frontBot.x, corners.frontBot.y, corners.frontBot.z);
  const fightRoofTop = projectFight(FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE.top + 3.5, corners.frontTop.z);
  const fightRoofBot = projectFight(FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE.top + 3.5, corners.frontBot.z);
  assert.ok(fightFrontTop.x > fightRoofTop.x, 'fight front-top corner stays off the door mouth');
  assert.ok(fightFrontBot.x > fightRoofBot.x, 'fight front-bottom corner stays off the door mouth');

  // CX-181 §7: digits >= 18 px tall in the 1280x720 gate-fight frame even at the
  // conservative 0.62 monospace cap ratio (moved here from the deleted establishing shot).
  const fightHeightPx = Math.abs(fightFrontBot.y - fightFrontTop.y);
  const conservativeDigitCapPx = fightHeightPx * (FOUNDRY_TALLY_BOARD_LAYOUT.fontSizePx / FOUNDRY_TALLY_BOARD_LAYOUT.canvasHeight) * 0.62;
  assert.ok(conservativeDigitCapPx >= 18, `gate-fight digit cap height ${conservativeDigitCapPx.toFixed(1)} px must be >= 18 px`);
});

test('texture filtering, dirty-check redraw gating, input clamping and disposal lifetime hold', t => {
  const { canvases } = installFakeDocument(t);
  const root = new THREE.Group();
  const owned = new Set();
  const api = createFoundryTallyBoard(root, resource => (owned.add(resource), resource));
  const board = root.getObjectByName("Kiln's tally board");
  const texture = board.material.map;
  const [canvas] = canvases;

  assert.equal(canvas.width, 512);
  assert.equal(canvas.height, 256);
  assert.equal(texture.colorSpace, THREE.SRGBColorSpace);
  assert.equal(texture.generateMipmaps, true);
  assert.equal(texture.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(texture.magFilter, THREE.LinearFilter);
  assert.equal(texture.anisotropy, 8, 'every world texture asks for ANISOTROPY_MAX; three.js clamps');

  // Initial mount draws once with dash and 0 lit lamps.
  assert.equal(canvas.draws.length, 1);
  assert.equal(canvas.draws[0].texts[0].text, '–');
  assert.equal(canvas.draws[0].litArcs, 0);
  assert.equal(canvas.draws[0].unlitArcs, 40);
  const stamped = canvas.stamps.length;
  assert.ok(canvas.stamps.some(mark => mark.x < 144 && mark.color === '#db8732'));
  assert.ok(canvas.stamps.some(mark => mark.x > 368 && mark.color === '#db8732'));
  const v0 = texture.version;

  // Non-finite or zero-equivalent inputs do not thrash redraws.
  api.update(NaN, NaN);
  api.update(-5, -3);
  api.update(0, Infinity);
  assert.equal(canvas.draws.length, 1);
  assert.equal(texture.version, v0);

  // Round 1 with 10 enemies owed redraws once, no words, exact 10 lit + 30 unlit lamps.
  api.update(1, 10);
  assert.equal(canvas.draws.length, 2);
  assert.equal(canvas.draws[1].texts.length, 1);
  assert.equal(canvas.draws[1].texts[0].text, '1');
  assert.equal(canvas.draws[1].litArcs, 10);
  assert.equal(canvas.draws[1].unlitArcs, 30);
  const v1 = texture.version;
  assert.ok(v1 > v0);

  // Identical or integer-equivalent calls are strict no-ops.
  api.update(1, 10);
  api.update(1.8, 10.4);
  assert.equal(canvas.draws.length, 2);
  assert.equal(texture.version, v1);

  // Counts above 40 clamp cleanly to 40 lit lamps.
  api.update(28, 65);
  assert.equal(canvas.draws.length, 3);
  assert.equal(canvas.draws[2].texts[0].text, '28');
  assert.equal(canvas.draws[2].litArcs, 40);
  assert.equal(canvas.draws[2].unlitArcs, 0);

  // Round clear turns all lamps dark while keeping the round numeral.
  api.update(28, 0);
  assert.equal(canvas.draws.length, 4);
  assert.equal(canvas.draws[3].texts[0].text, '28');
  assert.equal(canvas.draws[3].litArcs, 0);
  assert.equal(canvas.draws[3].unlitArcs, 40);
  assert.equal(canvas.stamps.length, stamped, 'the safety cartoons are stamped once at mount');
  for (const { texts, rects } of canvas.draws) {
    assert.ok(texts[0].maxWidth <= 224, 'long round numbers stay inside the drum');
    assert.ok(rects.every(([x, y, w]) => y >= 165 || (x >= 144 && x + w <= 368)),
      'a tally change cannot paint over either cheek plate');
  }

  // Disposal releases canvas backing and freezes further updates.
  for (const resource of owned) resource.dispose();
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
  const vDisposed = texture.version;
  api.update(29, 12);
  assert.equal(canvas.draws.length, 4);
  assert.equal(texture.version, vDisposed);
});

test('the tally pulse rides the sustained row within its 0.15 bounds and warms without thrashing the canvas', t => {
  // Pure row: rest (gain 1) sits at 1 - amplitude, a full surge (1.68) returns to 1,
  // and anything unusable or out of range clamps instead of blowing out or vanishing.
  assert.equal(FOUNDRY_TALLY_PULSE_AMPLITUDE, 0.15);
  assert.ok(Math.abs(tallyBoardPulseAt(1) - 0.85) < 1e-9);
  assert.ok(Math.abs(tallyBoardPulseAt(1.68) - 1) < 1e-9);
  assert.ok(Math.abs(tallyBoardPulseAt(1.34) - 0.925) < 1e-9);
  assert.ok(Math.abs(tallyBoardPulseAt(NaN) - 0.85) < 1e-9);
  assert.ok(Math.abs(tallyBoardPulseAt(-4) - 0.85) < 1e-9);
  assert.ok(Math.abs(tallyBoardPulseAt(99) - 1) < 1e-9);
  let prev = -1;
  for (let gain = 1; gain <= 1.68; gain += 0.04) {
    const pulse = tallyBoardPulseAt(gain);
    assert.ok(pulse >= prev && pulse >= 0.85 && pulse <= 1, `monotone in-bounds at gain ${gain}: ${pulse}`);
    prev = pulse;
  }

  installFakeDocument(t);
  const root = new THREE.Group();
  const owned = new Set();
  const api = createFoundryTallyBoard(root, resource => (owned.add(resource), resource));
  const board = root.getObjectByName("Kiln's tally board");
  const material = board.material;
  assert.deepEqual([material.color.r, material.color.g, material.color.b], [1, 1, 1], 'board mounts at full warmth');

  // Resting pulse: dimmer and warmer (blue falls fastest), canvas texture untouched.
  const texture = material.map;
  const version = texture.version;
  api.setPulse(tallyBoardPulseAt(1));
  assert.ok(Math.abs(material.color.r - 0.85) < 1e-9);
  assert.ok(Math.abs(material.color.g - 0.85 * 0.97) < 1e-9);
  assert.ok(Math.abs(material.color.b - 0.85 * 0.92) < 1e-9);
  assert.equal(texture.version, version, 'pulse never redraws the canvas');

  // Surge returns to full; runaway and non-finite inputs clamp to the same ceiling.
  api.setPulse(tallyBoardPulseAt(1.68));
  assert.ok(Math.abs(material.color.r - 1) < 1e-9);
  api.setPulse(5);
  assert.ok(Math.abs(material.color.r - 1.15) < 1e-9, 'pulse clamps at the 1.15 ceiling');
  api.setPulse(NaN);
  assert.ok(Math.abs(material.color.r - 1) < 1e-9, 'non-finite pulse falls back to full warmth');

  // Disposal freezes the pulse where it stood.
  for (const resource of owned) resource.dispose();
  api.setPulse(0.85);
  assert.ok(Math.abs(material.color.r - 1) < 1e-9, 'disposed board ignores further pulses');
});

test('Foundry set keeps the tally board frozen on steady frames, hides it in the bay and disposes cleanly', t => {
  const { canvases } = installFakeDocument(t);
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = scene.matrixWorldAutoUpdate = false;
  const set = createFoundrySet(scene);
  t.after(() => set.dispose());

  const board = set.root.getObjectByName("Kiln's tally board");
  assert.ok(board?.isMesh);
  const origin = { x: 0, z: 0 };
  const membrane = { toLocal: (position, out) => { out.x = position.x - origin.x; out.z = position.z - origin.z; } };
  set.anchorHall({ x: 800, z: -1200 });
  set.updateTally(1, 10);
  set.frame(1 / 60, membrane);
  updatePresentedSceneMatrices(scene);

  const steadyLocal = t.mock.method(board, 'updateMatrix');
  const steadyWorld = t.mock.method(board.matrixWorld, 'multiplyMatrices');
  set.frame(1 / 60, membrane);
  updatePresentedSceneMatrices(scene);
  assert.equal(steadyLocal.mock.callCount(), 0);
  assert.equal(steadyWorld.mock.callCount(), 0);

  // A hidden board can defer its world product until the first visible frame.
  const before = new THREE.Vector3().setFromMatrixPosition(board.matrixWorld);
  const inBayPlayer = { id: 1, isPlayer: true, alive: true, pos: { x: 800 + FOUNDRY_GATEHOUSE.x, z: -1200 + FOUNDRY_GATEHOUSE.z } };
  set.installBanks([inBayPlayer], 1);
  assert.equal(board.visible, false);
  origin.x = 250;
  origin.z = -150;
  set.frame(1 / 60, membrane);
  updatePresentedSceneMatrices(scene);
  assert.equal(steadyWorld.mock.callCount(), 0, 'the hidden board skips the rebase walk');

  const outsidePlayer = { id: 1, isPlayer: true, alive: true, pos: { x: 800, z: -1200 + 260 } };
  set.installBanks([outsidePlayer], 1);
  assert.equal(board.visible, true);
  set.frame(1 / 60, membrane);
  updatePresentedSceneMatrices(scene);
  assert.equal(steadyWorld.mock.callCount(), 1, 'the first visible frame must apply the rebase');
  assert.equal(steadyLocal.mock.callCount(), 0, 'the board stays fixed to the roof');
  const expected = before.sub(new THREE.Vector3(origin.x, 0, origin.z));
  assert.ok(expected.distanceTo(new THREE.Vector3().setFromMatrixPosition(board.matrixWorld)) < 1e-9);

  set.dispose();
  assert.equal(canvases[0].width, 0);
  assert.equal(canvases[0].height, 0);
});
