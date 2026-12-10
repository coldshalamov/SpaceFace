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

export function createFoundryTallyBoard(root, own) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = FOUNDRY_TALLY_BOARD_LAYOUT.canvasWidth;
  canvas.height = FOUNDRY_TALLY_BOARD_LAYOUT.canvasHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;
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
    const height = FOUNDRY_TALLY_BOARD_LAYOUT.canvasHeight;
    context.fillStyle = '#312c28';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#23201d';
    context.fillRect(10, 10, width - 20, height - 20);
    context.strokeStyle = '#6d5642';
    context.lineWidth = 4;
    context.strokeRect(10, 10, width - 20, height - 20);
    context.fillStyle = '#342e29';
    context.fillRect(26, 154, width - 52, 3);
    context.fillStyle = '#f5d39f';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `bold ${FOUNDRY_TALLY_BOARD_LAYOUT.fontSizePx}px monospace`;
    context.fillText(nextRound > 0 ? String(nextRound) : '–', width / 2, 86);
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
