// The five number-row casts share twelve grains with the hand. A shape is
// cut once, in CSS pixels around an empty sight. The Rope has its own grip.
export const CAST_GRAINS = 12;
const TURN = Math.PI * 2;

function cut(points, repeats, lift = 0, mirror = false) {
  const pattern = new Float32Array(CAST_GRAINS * 4);
  for (let k = 0, i = 0; k < repeats; k++) {
    const angle = lift || mirror ? 0 : k * TURN / repeats;
    const c = Math.cos(angle), s = Math.sin(angle);
    const sign = mirror && k ? -1 : 1;
    for (let j = 2; j < points.length; j += 2) {
      const x = points[j - 2] * sign, y = points[j - 1] + k * lift;
      const u = points[j] * sign, v = points[j + 1] + k * lift;
      // Centre and half-vector of the stroke, already rotated.
      pattern[i++] = (c * (x + u) - s * (y + v)) * 0.5;
      pattern[i++] = (s * (x + u) + c * (y + v)) * 0.5;
      pattern[i++] = (c * (u - x) - s * (v - y)) * 0.5;
      pattern[i++] = (s * (u - x) + c * (v - y)) * 0.5;
    }
  }
  return pattern;
}

const PULL = cut([29,-8, 25,7, 16,14, 7,10, 7,6], 3);
const SHOVE = cut([-18,4, -6,12, 0,14, 6,12, 18,4], 3, 8);
const PIN = cut([18,-5, 18,5, 10,5, 10,1], 4);
const BOMB = cut([12,-4, 24,0, 12,4], 6);
const PLOW = cut([6,-10, 20,-5, 23,9, 20,24, 14,16, 12,5, 6,3], 2, 0, true);
const patternFor = power => {
  switch (power) {
    case 'pull': return PULL;
    case 'shove': return SHOVE;
    case 'pin': return PIN;
    case 'bomb': return BOMB;
    case 'rig': return PLOW;
    default: return null;
  }
};

export function createCompanionGesture() {
  let cast = null, age = 0;
  return {
    pattern: null, scale: 1, height: 1, c: 1, s: 0, lift: 0, alpha: 0,
    answer(power) {
      cast = patternFor(power);
      age = 0;
    },
    clear() { cast = this.pattern = null; },
    pose(aiming, frame) {
      if (frame.asleep || !frame.core.on || frame.fade < 1) { this.clear(); return; }
      // An accepted action may arrive a frame before the preview retires.
      // Hold the actual response ahead of the stale prediction.
      if (age >= 0.46) cast = null;
      const shape = this.pattern = cast || patternFor(aiming);
      if (!shape) return;
      const quiet = frame.reduced || frame.calm;
      const push = quiet ? 0.55 : cast ? Math.min(1, age / 0.27) : 0.12 + 0.08 * Math.sin(frame.t * 3.8);
      const recover = cast ? Math.max(0, (age - 0.28) / 0.18) : 0;
      const extent = Math.min(1.35, Math.max(0.94, frame.height / 820))
        * (1 - 0.32 * frame.pilotView) * (frame.crowd ? 0.85 : 1);
      let size = 1, angle = 0;
      if (shape === PULL) { size = 1.28 - 0.58 * push; angle = 1.12 * push; }
      if (shape === PIN) size = 1.44 - 0.57 * Math.min(1, push * 1.8);
      if (shape === BOMB) { size = 0.72 + 0.71 * push; angle = -0.3 * push; }
      if (shape === PLOW) size = 0.67 + 0.52 * push;
      this.lift = shape === SHOVE ? extent * push * 10 : 0;
      this.scale = size * extent;
      this.height = shape === PLOW ? extent : this.scale;
      this.c = Math.cos(angle); this.s = Math.sin(angle);
      this.alpha = (cast && !quiet ? 0.92 : 0.65) * (1 - recover);
      if (cast) age += frame.dt;
    },
  };
}
