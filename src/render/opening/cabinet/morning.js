import * as T from 'three';
import { at } from '../well/kit.js';
import { lampPool } from '../lampPool.js';
import { stone } from '../well/chamber.js';
import { lamps } from './lamps.js';
import { box612 } from '../thing/box612.js';
import { machines, bus } from './machines.js';
import { depthFirst } from '../depthFirst.js';
import { nine } from '../weigh/nine.js';
import { weighhouse } from '../weigh/house.js';
import { rack, underTubes } from './rack.js';
import { beams } from './beams.js';
import { shots } from './shots.js';

const { smoothstep, damp } = T.MathUtils;
const SODIUM = new T.Color(0xffc17b), DAY = new T.Color(0xfff0dc);

export async function morning(scene, camera, kit, site, drawer) {
  const room = at(scene, new T.Group());
  const spots = lamps();
  at(scene, spots.dots);
  kit.deck.color.multiplyScalar(0.09);
  const burn = stone(room, kit, site);
  const rock = [...room.children];
  const well = rock.find(o => o.name === 'Tare well');
  const hearth = well?.children.find(o => o.isSpotLight);
  const owner = await box612();
  const cans = machines(room, kit, site, drawer, owner);
  const teague = bus(room, kit);
  // Lamps hang in the scene, so their number is the same with the room dark: a new number rebuilds every material.
  const key = at(scene, new T.DirectionalLight(0xffca8b, 0.3));
  const bounce = at(scene, new T.HemisphereLight(0x99a3ad, 0x543b24, 0.2));
  const plate = at(room, new T.PointLight(0xffcb88, 215, 27), 0, 7, -1035);
  const people = await new T.TextureLoader().loadAsync('./assets/background/tare-people.webp');
  people.colorSpace = T.SRGBColorSpace;
  const inside = await rack(room, kit, people, camera), looks = beams(scene);
  depthFirst(inside.root);
  const next = at(room, new T.Group()), weigh = await weighhouse(next, inside.root, site, camera, rock, drawer, kit);
  for (const m of cans.materials) underTubes(m);
  const shift = await nine(room,kit,site);
  const lampsNear = lampPool(room, scene);
  const shoot = shots(camera, site), ray = new T.Vector3(), hand = new T.Vector3(), gains = new Array(6).fill(0);
  const p = site.pilot.pos;
  let hall = 1, close=0;
  const shoulder=new T.Vector3(), chase=new T.Vector3();
  // Where the pointer touches the plane they hang in.
  function aim(x, y) {
    ray.set(2 * x / innerWidth - 1, 1 - 2 * y / innerHeight, 0.5).unproject(camera).sub(camera.position).normalize();
    const d = ray.y < -0.03 ? Math.min(120, -camera.position.y / ray.y) : 120;
    return hand.copy(camera.position).addScaledVector(ray, d);
  }
  function frame(dt, now, x, y) {
    const c = site.beat.id === 'cabinet' && site.cabinet, age = c ? now - c.at : 0, dark = c && c.phase === 'dark';
    scene.background.setHex(dark ? 0 : 0x07090c);
    room.visible = !dark;
    if(close)camera.position.copy(chase);
    shoot(dt, now);
    chase.copy(camera.position);
    const f=site.face;
    const working=f && (f.shaking || f.stuck || f.held || f.lamp?.on)
      && site.state.input.moveZ>=0 && p.z>-26 && !f.last;
    close=damp(close,working?1:0,working?5:8,dt);
    if(close>.001){
      camera.position.lerp(shoulder.set(p.x+2.1,2.68,p.z-7.65),close);
      camera.lookAt(shoulder.set(p.x,.35,p.z+19-15*close));
      camera.updateMatrixWorld();
    }else close=0;
    spots.draw(site, camera, x, y, now);
    aim(x, y);
    looks.step(site, now, innerHeight, cans.lens, hand, dark ? 0.8 : 1);
    if (dark) return;
    hall = damp(hall, c ? 1 : 0, 3, dt);
    inside.root.visible = p.z < -1040;
    for (const o of rock) o.visible = !inside.root.visible;
    for (let i = 0; i < 6; i++) {
      const t = c?.phase === 'lamps' ? age - i * 0.15 : 2;
      gains[i] = t < 0 ? 0 : t < 0.05 ? 0.5 : t < 0.11 ? 0.05 : t < 0.2 ? 0.7 : t < 0.24 ? 0.3 : 1;
    }
    const day = c ? c.lid : 0, lit = c?.phase === 'lamps' ? smoothstep(age, 0, 0.88) : 1;
    if (inside.root.visible) inside.step(now, gains, innerHeight, day);
    // The next room is a third of a million triangles. Nobody sees it before its door opens.
    next.visible = !c || c.phase === 'file';
    weigh(now, hand, looks.spot);
    if (site.ride && p.z > -555) {
      well.visible = true;
      burn?.(site, now, camera);
      if (hearth) hearth.target.position.copy(p);
    }
    shift.step(now);
    if (site.face) {
      for (const o of rock) o.visible = o.name === 'Tare nine' || o.name === 'Tare siding';
      next.visible = false;
    }
    lampsNear(now, camera);
    // Day comes in low, from the gate.
    key.position.set(-4, 5, -6).lerp(ray.set(-7, 1.6, -9), day);
    key.color.copy(SODIUM).lerp(DAY, day);
    key.intensity = (0.15 + 1.89 * lit) * (1 - 0.93 * hall) + day * 2.2;
    bounce.intensity = (0.12 + 0.66 * lit) * (1 - 0.8 * hall);
    if (site.face) {
      key.intensity = .21;
      bounce.intensity = .12;
    }
    cans(now);
    teague(c?.bus);
  }
  // The zero-delta rehearsal cannot damp a camera out of the origin.
  // Begin a direct visit in its own light set, clear of the furnace.
  if (!site.cabinet) camera.position.set(p.x,5.9,p.z-15);
  frame(0, 0, innerWidth * 0.85, innerHeight * 0.89);
  return Object.assign(frame, { dispose() { owner.dispose(); shift.dispose(); inside.dispose(); }, aim: (x, y) => { aim(x, y); return { x: hand.x, z: hand.z }; } });
}
