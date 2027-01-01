import * as T from 'three';
import { CAMERA } from '../../../features/tare/cabinet.js';
import { at, hull } from '../well/kit.js';
import { stone } from '../well/chamber.js';
import { lamps } from './lamps.js';
import { machines, bus } from './machines.js';
import { shaft } from './shaft.js';
import { weighhouse } from './scale.js';

const { lerp, smoothstep, clamp } = T.MathUtils;

export function frameMorning(camera, target, p, c, age, lift, dt) {
  const track = !c ? 1 : c.phase === 'file' ? smoothstep(age, 0, 4) : 0;
  const span = 2 * Math.tan(camera.fov * Math.PI / 360);
  const base = Math.max(CAMERA.distance, 94 / (span * camera.aspect));
  const distance = lerp(base, Math.max(base, 143), lift);
  const w = distance * span * camera.aspect, h = distance * span;
  const homeX = 112 - 0.35 * base * span * camera.aspect;
  const homeZ = -1125 - 0.39 * base * span;
  const ahead = c ? 5 : Math.max(8, -1041 - p.z);
  const tx = lerp(lerp(homeX, 24, lift), p.x, track);
  const tz = lerp(lerp(homeZ, -1184, lift), p.z + ahead, track);
  target.set(clamp(tx, p.x - w * 0.42, p.x + w * 0.42), distance,
    clamp(tz, p.z - h * 0.416, p.z + h * 0.416));
  camera.position.lerp(target, !dt || c?.phase === 'dark' ? 1 : 1 - Math.exp(-dt * 10));
  camera.updateMatrixWorld();
  return span;
}

export async function morning(scene, camera, kit, site, drawer) {
  const room = at(scene, new T.Group());
  const spots = lamps();
  at(scene, spots.dots);
  kit.deck.color.multiplyScalar(0.09);
  stone(room, kit, site);
  const cans = machines(room, kit, site, drawer);
  const teague = bus(room, kit, await hull('wholeships/mule_production_v1_lod1', 17));
  const cabinet = at(room, new T.Group());
  const scale = at(room, new T.Group());
  const lights = shaft(cabinet, kit, site);
  const weigh = weighhouse(scale, kit, site);
  const key = at(room, new T.DirectionalLight(0xffca8b, 2.1), -4, 5, -6);
  const bounce = at(room, new T.HemisphereLight(0x99b8ed, 0x543b24, 0.81));
  const torch = at(room, new T.PointLight(0xa9e4ff, 24, 6));
  const plate = at(room, new T.PointLight(0xffcb88, 215, 27), 0, 7, -1035);
  const glow = kit.pool(room, 0x94cfff, 0, 2, 0, 9, 0.36);
  const target = new T.Vector3();
  const p = site.pilot.pos;
  camera.fov = 55.5;
  camera.updateProjectionMatrix();
  function frame(dt, now, x, y) {
    const c = site.beat.id === 'cabinet' && site.cabinet;
    const age = c ? now - c.at : 0;
    const dark = c && c.phase === 'dark';
    scene.background.setHex(dark ? 0 : 0x07090c);
    room.visible = !dark;
    const lift = c && c.phase === 'lid' ? smoothstep(age, 0, 1.2) * (1 - smoothstep(age, 7.7, 9)) : 0;
    const span = frameMorning(camera, target, p, c, age, lift, dt);
    spots.draw(site, camera, x, y, now);
    if (dark) return;
    cabinet.visible = !!c;
    scale.visible = p.z > -1120 || lift > 0;
    plate.visible = scale.visible;
    if (c) lights(now);
    if (scale.visible) weigh(now);
    const gain = c && c.phase === 'lamps' ? smoothstep(age, 0, 0.88) : 1;
    key.intensity = 0.15 + gain * (1.89 + lift * 2.4);
    key.color.setHex(0xffc17b).lerp(new T.Color(0xddefff), lift);
    bounce.intensity = 0.12 + gain * (0.66 + lift);
    const px = (x - innerWidth / 2) * span * camera.position.y / innerHeight + camera.position.x;
    const pz = (y - innerHeight / 2) * span * camera.position.y / innerHeight + camera.position.z;
    torch.position.set(px, 2.6, pz);
    glow.position.set(px, 1.8, pz);
    cans(now);
    teague(c?.bus);
  }
  frame(0, 0, innerWidth * 0.85, innerHeight * 0.89);
  return frame;
}
