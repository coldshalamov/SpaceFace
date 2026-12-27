import * as THREE from 'three';
import { ANISOTROPY_MAX } from '../canvasTextureStore.js';
import { FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE } from '../../data/foundryHall.js';

export const FOUNDRY_TALLY_BOARD_LAYOUT = Object.freeze({
  widthWu: 132,
  depthWu: 66,
  faceInsetWu: 8,
  heightOffsetWu: 4.5,
  canvasWidth: 512,
  canvasHeight: 256,
  fontSizePx: 172,
  maxLamps: 40,
  lampRows: 2,
  lampCols: 20,
});

const LAMP_MARGIN_X = 36;
const LAMP_STEP_X = (FOUNDRY_TALLY_BOARD_LAYOUT.canvasWidth - LAMP_MARGIN_X * 2)
  / (FOUNDRY_TALLY_BOARD_LAYOUT.lampCols - 1);
const LAMP_FIRST_Y = 184;
const LAMP_STEP_Y = 34;

function normalizeRound(round) {
  return Number.isFinite(round) ? Math.max(0, Math.floor(round)) : 0;
}

function normalizeCount(count) {
  return Number.isFinite(count)
    ? Math.min(FOUNDRY_TALLY_BOARD_LAYOUT.maxLamps, Math.max(0, Math.floor(count)))
    : 0;
}

// The board breathes with the furnace: a slow, flicker-free warm pulse of amplitude
// 0.15 read from the same sustained-light row the hall's event light gains from
// (foundrySet's dials.y is ~1 at rest and ~1.68 at a full surge). No timer of its
// own — the caller feeds the fused gain each frame and the board rides it: resting
// at 0.85, back to full warmth as the furnace swells.
export const FOUNDRY_TALLY_PULSE_AMPLITUDE = 0.15;

export function tallyBoardPulseAt(sustainedGain) {
  const swell = Number.isFinite(sustainedGain)
    ? Math.min(1, Math.max(0, (sustainedGain - 1) / 0.68))
    : 0;
  return 1 - FOUNDRY_TALLY_PULSE_AMPLITUDE * (1 - swell);
}

// Kiln's safety demonstration. The two cheek plates are screen printed at
// manufacture. Only the recessed number drum and the lamp well get repainted.
function stampTallyCase(ctx) {
  const iron = '#211f1d', ink = '#161718', steel = '#856b51';
  const bone = '#e5c396', enamel = '#db8732', edge = '#ffbf66';
  function bar(color, x, y, w, h) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function cut(color, x, y, ...points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.fill();
  }
  function disc(color, x, y, r) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  }

  bar('#211b18', 0, 0, 512, 256);
  cut(steel, 3, 14, 14, 3, 498, 3, 509, 14, 509, 241, 498, 252, 14, 252, 3, 241);
  bar('#45372d', 6, 9, 500, 240);
  bar(iron, 16, 15, 480, 138);
  bar('#ac8964', 140, 12, 232, 146);
  bar('#3b312a', 140, 12, 232, 142);
  bar('#ac8964', 20, 237, 472, 3);
  for (const x of [11, 501]) for (const y of [18, 157, 236]) {
    disc(ink, x, y, 6);
    disc('#b49a76', x, y - 1, 4);
    bar('#493828', x - 3, y - 2, 6, 2);
  }

  // Before shift. The ribbed cap sits proud of the round face.
  disc(bone, 78, 92, 49);
  bar(ink, 56, 73, 13, 20);
  bar(ink, 87, 73, 13, 20);
  cut(ink, 42, 96, 66, 102, 90, 102, 114, 96, 104, 118, 90, 129, 66, 129, 52, 118);
  cut(bone, 53, 105, 103, 105, 97, 114, 59, 114);
  bar(ink, 75, 104, 6, 12);
  bar(iron, 25, 51, 106, 17);
  cut(enamel, 34, 53, 39, 38, 52, 26, 65, 23, 91, 23, 104, 26, 117, 38, 122, 53);
  bar(iron, 63, 20, 30, 29);
  bar(enamel, 68, 19, 20, 34);
  bar(enamel, 23, 51, 110, 11);
  bar(edge, 27, 51, 65, 3);
  cut(iron, 96, 61, 113, 56, 111, 61, 103, 63);

  // After shift. The same cap has bottomed out against the striped ram.
  bar(steel, 411, 15, 46, 32);
  bar(bone, 418, 15, 7, 29);
  bar(ink, 444, 15, 8, 29);
  bar('#aa6a32', 385, 43, 98, 24);
  for (const x of [387, 418, 449]) cut(ink, x, 67, x + 15, 43, x + 30, 43, x + 15, 67);
  bar(steel, 381, 67, 106, 6);
  cut(enamel, 379, 85, 389, 78, 423, 78, 423, 73, 445, 73, 445, 78, 479, 78, 489, 85, 489, 91, 379, 91);
  bar(edge, 381, 85, 72, 3);
  cut(bone, 376, 112, 388, 96, 480, 96, 492, 112, 480, 129, 388, 129);
  for (const x of [404, 464]) {
    cut(ink, x - 15, 101, x - 4, 101, x + 15, 124, x + 4, 124);
    cut(ink, x + 15, 101, x + 4, 101, x - 15, 124, x - 4, 124);
  }
  bar(ink, 423, 115, 22, 8);
  bar(steel, 376, 133, 116, 8);
  // Chips in the raised lip where the access cover has been pried open.
  cut(iron, 47, 2, 102, 2, 86, 7, 73, 6, 64, 9);
  cut(iron, 308, 157, 344, 155, 336, 159, 314, 160);
  bar(iron, 418, 236, 15, 4);
}

export function createFoundryTallyBoard(root, own) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = FOUNDRY_TALLY_BOARD_LAYOUT.canvasWidth;
  canvas.height = FOUNDRY_TALLY_BOARD_LAYOUT.canvasHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;
  stampTallyCase(context);
  const texture = own(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = ANISOTROPY_MAX;
  const material = own(new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  const board = new THREE.Mesh(
    own(new THREE.PlaneGeometry(FOUNDRY_TALLY_BOARD_LAYOUT.widthWu, FOUNDRY_TALLY_BOARD_LAYOUT.depthWu)),
    material,
  );
  board.name = "Kiln's tally board";
  board.rotation.set(-Math.PI / 2, 0, Math.PI);
  board.position.set(
    FOUNDRY_GATE_FACE_X + FOUNDRY_GATEHOUSE.dir * (FOUNDRY_TALLY_BOARD_LAYOUT.faceInsetWu + FOUNDRY_TALLY_BOARD_LAYOUT.widthWu / 2),
    FOUNDRY_GATEHOUSE.top + FOUNDRY_TALLY_BOARD_LAYOUT.heightOffsetWu,
    FOUNDRY_GATEHOUSE.z,
  );
  board.updateMatrix();
  board.matrixAutoUpdate = false;
  root.add(board);
  let disposed = false;
  const onDispose = () => {
    if (disposed) return;
    disposed = true;
    texture.removeEventListener('dispose', onDispose);
    canvas.width = 0;
    canvas.height = 0;
  };
  texture.addEventListener('dispose', onDispose);
  let displayedRound = -1;
  let displayedCount = -1;
  const update = (round, count) => {
    if (disposed) return;
    const nextRound = normalizeRound(round);
    const lit = normalizeCount(count);
    if (nextRound === displayedRound && lit === displayedCount) return;
    displayedRound = nextRound;
    displayedCount = lit;
    const width = FOUNDRY_TALLY_BOARD_LAYOUT.canvasWidth;
    context.fillStyle = '#161718';
    context.fillRect(144, 14, 224, 138);
    context.fillRect(16, 165, 480, 72);
    context.fillStyle = '#f5d39f';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `bold ${FOUNDRY_TALLY_BOARD_LAYOUT.fontSizePx}px monospace`;
    context.fillText(nextRound > 0 ? String(nextRound) : '–', width / 2, 86, 212);
    for (let i = 0; i < FOUNDRY_TALLY_BOARD_LAYOUT.maxLamps; i++) {
      const cx = LAMP_MARGIN_X + (i % FOUNDRY_TALLY_BOARD_LAYOUT.lampCols) * LAMP_STEP_X;
      const cy = LAMP_FIRST_Y + Math.floor(i / FOUNDRY_TALLY_BOARD_LAYOUT.lampCols) * LAMP_STEP_Y;
      if (i < lit) {
        context.fillStyle = '#f5a651';
        context.beginPath();
        context.arc(cx, cy, 7.5, 0, 2 * Math.PI);
        context.fill();
        context.fillStyle = '#ffd9a0';
        context.beginPath();
        context.arc(cx, cy, 3.2, 0, 2 * Math.PI);
        context.fill();
      } else {
        context.fillStyle = '#4a3a2e';
        context.beginPath();
        context.arc(cx, cy, 7.0, 0, 2 * Math.PI);
        context.fill();
      }
    }
    texture.needsUpdate = true;
  };
  update(0, 0);
  const setPulse = (scale) => {
    if (disposed) return;
    const s = Number.isFinite(scale) ? Math.min(1.15, Math.max(0, scale)) : 1;
    // Warm shift grows as the pulse rests: dimmer reads deeper orange, never grey.
    material.color.setRGB(s, s * 0.97, s * 0.92);
  };
  return { update, setPulse, setVisible(visible) { board.visible = !!visible; } };
}
