// OVH-08 — chalk line for the Kick-gun rock cue (design/overhaul/03_COMBAT.md §3.2).
// Presentation only: reads sim state, never writes it. One preallocated line, zero per-frame
// allocation — the segment vertices are rewritten in place each frame.
import * as THREE from 'three';
import { computeRockCueLine } from '../combat/rockCueLine.js';

const CUE_Y = 2.5;
const CUE_COLOR = 0xf5e8d0; // warm chalk white
const VERTEX_COUNT = 3; // start → end (+ optional bounce end)

export class RockCuePresentation {
  constructor(scene) {
    this._scene = scene || null;
    const geometry = new THREE.BufferGeometry();
    this._positions = new Float32Array(VERTEX_COUNT * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(this._positions, 3));
    geometry.setDrawRange(0, 0);
    this._material = new THREE.LineBasicMaterial({
      color: CUE_COLOR,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.mesh = new THREE.Line(geometry, this._material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
    if (scene) scene.add(this.mesh);
  }

  update(state) {
    if (!state) { this._hide(); return; }
    const player = state.entities?.get?.(state.playerId) || null;
    const cursor = state.input?.aimWorld || null;
    const cue = computeRockCueLine(state, player, cursor);
    if (!cue) { this._hide(); return; }
    const p = this._positions;
    p[0] = cue.start.x; p[1] = CUE_Y; p[2] = cue.start.z;
    p[3] = cue.end.x; p[4] = CUE_Y; p[5] = cue.end.z;
    let count = 2;
    if (cue.bounceEnd) {
      // Deflection preview: the chalk kinks at the obstacle and carries the remaining runout
      // in a straight continuation — the honest answer without simulating the bounce.
      const remX = cue.end.x - cue.start.x;
      const remZ = cue.end.z - cue.start.z;
      const remLen = Math.hypot(remX, remZ) || 1;
      const hitDist = Math.hypot(cue.bounceEnd.x - cue.start.x, cue.bounceEnd.z - cue.start.z);
      const tail = Math.max(0, Math.hypot(remX, remZ) - hitDist);
      p[3] = cue.bounceEnd.x; p[4] = CUE_Y; p[5] = cue.bounceEnd.z;
      p[6] = cue.bounceEnd.x + (remX / remLen) * tail;
      p[7] = CUE_Y;
      p[8] = cue.bounceEnd.z + (remZ / remLen) * tail;
      count = 3;
    }
    this.mesh.geometry.setDrawRange(0, count);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.visible = true;
  }

  _hide() {
    if (this.mesh.visible) this.mesh.visible = false;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose() {
    if (this._scene) this._scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this._material.dispose();
    this._scene = null;
  }
}
