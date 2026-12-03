import * as THREE from 'three';
import { FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE } from '../../data/foundryHall.js';

export function createFoundryTallyBoard(root, own) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const texture = own(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const material = own(new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  const board = new THREE.Mesh(own(new THREE.PlaneGeometry(150, 76)), material);
  board.name = "Kiln's tally board";
  board.rotation.set(-Math.PI / 2, 0, Math.PI);
  board.position.set(FOUNDRY_GATE_FACE_X - 42, FOUNDRY_GATEHOUSE.top + 4.8, FOUNDRY_GATEHOUSE.z);
  root.add(board);
  let displayedRound = -1;
  let displayedCount = -1;
  const update = (round, count) => {
    const lit = Math.min(40, Math.max(0, count | 0));
    if (round === displayedRound && lit === displayedCount) return;
    displayedRound = round;
    displayedCount = lit;
    context.fillStyle = '#1a1817';
    context.fillRect(0, 0, 256, 128);
    context.strokeStyle = '#806045';
    context.lineWidth = 3;
    context.strokeRect(3, 3, 250, 122);
    context.fillStyle = '#ffd9a0';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = 'bold 84px monospace';
    context.fillText(round > 0 ? String(round) : '–', 127, 44);
    for (let i = 0; i < 40; i++) {
      context.fillStyle = i < lit ? '#ffb061' : '#3b2c23';
      context.beginPath();
      context.arc(18 + (i % 20) * 11.55, 96 + Math.floor(i / 20) * 15, 3.5, 0, 2 * Math.PI);
      context.fill();
    }
    texture.needsUpdate = true;
  };
  update(0, 0);
  return { update, setVisible(visible) { board.visible = visible; } };
}
