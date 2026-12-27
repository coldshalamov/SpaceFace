import { AdditiveBlending } from 'three';
import { SweptSurfaceBatch, SURFACE_FLOATS } from '../forceLanguage/sweptSurfaceBatch.js';

const PI = Math.PI;
// The compact path is shared by all twelve emitter shoes. A field can only
// be drawn by the gate currently in range of the player.
const pathSamples = Float32Array.from({ length: 21 }, (_, i) => i / 20);
function smooth(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

export class GateAperture {
  constructor(scene) {
    this.batch = new SweptSurfaceBatch(scene, { capacity: 18, name: 'SF_GateInduction', pathSamples });
    this.mesh = this.batch.mesh;
    this.mesh.material.blending = AdditiveBlending;
    this.arc = new Float32Array(SURFACE_FLOATS);
    this.arc[16] = 1.6; // film flow
    this.arc[20] = 1.08; // reveal
    this.arc[21] = 0.68; // taper
    this.arc[22] = 1;
    this.gateId = null;
    this.since = null;
  }

  range(event, state) {
    if (!event || event.shipId !== state?.playerId || event.gateId == null) return false;
    if (!event.inRange) {
      if (event.gateId === this.gateId) this.clear();
      return false;
    }
    if (this.gateId !== event.gateId) {
      this.gateId = event.gateId;
      this.since = null;
    }
    return true;
  }

  clear() {
    this.gateId = this.since = null;
    this.mesh.visible = false;
  }

  dispose() { this.batch.dispose(); }

  _wind(angle, turns, outer, inner, width, lift, red, green, blue, alpha, phase) {
    const d = this.arc;
    d[5] = angle; d[6] = angle + turns;
    d[7] = outer; d[8] = inner; d[9] = width; d[10] = lift;
    d[12] = red; d[13] = green; d[14] = blue; d[15] = alpha; d[17] = phase;
    this.batch.add(d);
  }

  update(state, now) {
    if (this.gateId == null) return false;
    const gate = state.entities?.get(this.gateId);
    const data = gate?.data;
    if (!gate || gate.alive === false || !data?.isGate ||
        (data.sectorId && state.world?.currentSectorId && data.sectorId !== state.world.currentSectorId)) {
      this.clear();
      return false;
    }
    const seat = state.render?.meshes?.get(gate.id) || gate.mesh;
    const body = seat?.userData?.hull;
    const marker = seat?.userData?.resolvingMarker;
    // Both the resident low detail gate and the finished gate have actual
    // emitter blocks. Never energise an empty seat or an abstract marker.
    if (!seat?.visible || !body || (!body.visible && !(marker?.visible && marker.userData.admissionStandInHull))) {
      this.mesh.visible = false;
      return true;
    }
    const tilt = body.rotation.z;
    const side = tilt < 0 ? -1 : 1;
    this.mesh.position.copy(seat.position);
    this.mesh.rotation.set(0, seat.rotation.y, tilt - side * PI * 0.5, 'YXZ');
    // The sweep shader builds in XZ. Its Y lift now points out of the throat.
    const radius = (seat.userData.placeTargetRadius || data.dockRadius || 70) * (27.72 / 52.6425);
    this.mesh.scale.setScalar(radius);
    if (!this.mesh.matrixAutoUpdate) this.mesh.updateMatrix();

    const jump = state.jump;
    const selected = jump?.via === 'gate' && jump.targetSectorId === data.gateTo;
    const firing = selected && jump.state === 'JUMPING';
    const drive = firing ? 1 : selected && jump.state === 'CHARGING'
      ? smooth(jump.chargeT / Math.max(0.001, jump.chargeNeeded)) : 0;
    const crossing = firing ? smooth(jump.blend || 0) : 0;
    const reduced = !!state.settings?.video?.motionReduce;
    const dim = reduced || !!(state.settings?.video?.flashReduce || state.settings?.accessibility?.flashReduce);
    if (this.since == null) this.since = now;
    const elapsed = Math.max(0, now - this.since);
    const power = smooth(elapsed * 2.8) * (1 - smooth((crossing - 0.7) / 0.3)) * (dim ? 0.65 : 1);
    const time = reduced ? 0 : elapsed;
    const hue = data.isWormhole ? 1 : 0;
    this.batch.begin(now, reduced, dim);
    // Contact lights step around in opposing pairs. Each spring starts
    // at a fixed prong and feeds a strand into the counter-rotating collar.
    const pinch = drive * (1 - crossing);
    const bore = 0.81 - pinch * 0.57;
    for (let i = 0; i < 12; i++) {
      const angle = (i + 0.5) * PI / 6;
      const pulse = 0.5 + 0.5 * Math.cos(2 * angle - time * 3.7 - 3 * drive);
      const flare = pinch * pulse;
      const length = (0.90 + 0.1 * drive) * bore;
      this._wind(angle, 0.19 + 0.85 * pinch + 0.13 * flare, 1.015, length,
        0.032 + drive * 0.039, 0.06 + 0.18 * flare + crossing * 0.55,
        0.2 + hue + 0.58 * flare, 1.35 - hue + 0.6 * flare, 2.1 + 0.55 * drive,
        power * (0.4 + 0.16 * pulse + 0.27 * drive), i / 12);
    }
    for (let i = 0; i < 3; i++) {
      const angle = i * (2 * PI / 3);
      this._wind(angle - time * 0.54 - pinch * 2, -2.12, bore, bore * 0.88,
        0.042 + pinch * 0.043, 0.07 + 0.32 * pinch,
        0.43 + hue, 1.18 - hue * 0.7, 2.45, power * (0.57 + 0.25 * drive), i / 3);
      this._wind(angle + time * 0.39, 1.96, bore * 0.77, bore * 0.81,
        0.046, -0.13 - pinch * 0.42, 0.68 + hue, 0.27, 2.22, power * (0.39 + 0.36 * drive), i / 3);
    }
    this.batch.end();
    return true;
  }
}

