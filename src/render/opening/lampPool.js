// Every pixel pays for every lamp in the scene, also for those behind a closed door. So rooms may hang as many
// PointLights as they want, and only the few that matter from here are really lit. The number never changes:
// a different number would rebuild every material.
import * as T from 'three';
import { at } from './well/kit.js';

const where = new T.Vector3(), ahead = new T.Vector3();

export function lampPool(room, scene = room, size = 5) {
  const hung = [];
  room.traverse(o => { if (o.isPointLight) hung.push(o); });
  for (const lamp of hung) lamp.visible = false;
  const lit = Array.from({ length: size }, () => ({ light: at(scene, new T.PointLight(0, 0, 20)), lamp: null, power: 0 }));
  const score = new Map();
  let last = 0;
  const shown = o => { for (o = o.parent; o && o !== room; o = o.parent) if (!o.visible) return false; return true; };
  return (now, camera) => {
    const dt = T.MathUtils.clamp(now - last, 0, 0.1);
    last = now;
    camera.getWorldDirection(ahead).multiplyScalar(22).add(camera.position);
    score.clear();
    for (const lamp of hung) {
      if (!(lamp.intensity > 0) || !shown(lamp)) continue;
      // Count from the edge of its light, seen from the middle of the picture.
      const gap = Math.max(0, lamp.getWorldPosition(where).distanceTo(ahead) - lamp.distance);
      if (gap < 45) score.set(lamp, lamp.intensity / (1 + gap * gap / 60));
    }
    const best = [...score.keys()].sort((a, b) => score.get(b) - score.get(a)).slice(0, size);
    for (const slot of lit) {
      const keep = best.includes(slot.lamp);
      slot.power = T.MathUtils.clamp(slot.power + (keep ? dt : -dt) * 5, 0, 1);
      if (!keep && slot.power === 0) {
        slot.lamp = best.find(lamp => !lit.some(s => s.lamp === lamp)) ?? null;
      }
      const { light, lamp } = slot;
      light.intensity = lamp ? lamp.intensity * slot.power : 0;
      if (!lamp) continue;
      lamp.getWorldPosition(light.position);
      light.color.copy(lamp.color);
      light.distance = lamp.distance;
      light.decay = lamp.decay;
    }
  };
}
