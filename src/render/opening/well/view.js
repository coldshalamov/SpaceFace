import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createThing } from '../thing/draw.js';
import { createTaking } from '../thing/taking.js';
import { fitDrawer } from '../thing/drone.js';
import { at, loadKit } from './kit.js';
import { chamber } from './chamber.js';
import { roomStage } from './stage.js';
import { followDrawer } from './camera.js';
import { actors } from './actors.js';

export async function createWellView(site, canvas, flight) {
  const [stage, kit, asset] = await Promise.all([roomStage(site.state, canvas, flight, site.beat.inbound), loadKit(site.beat.inbound),
    new GLTFLoader().loadAsync('./assets/ships/parts/places/place_mining_drone.glb')]);
  const thing = createThing(), grade = createTaking();
  const { scene, renderer } = stage;
  const drone = fitDrawer(asset.scene);
  if (!site.beat.inbound) at(scene, drone.root);
  const camera = new T.PerspectiveCamera(50, innerWidth / innerHeight, 2, 780);
  camera.rotation.x = -Math.PI / 2;
  const inbound = site.beat.inbound && await (await import('../cabinet/morning.js')).morning(scene, camera, kit, site, drone);
  const lights = !inbound && chamber(scene, kit, site);
  const play = !inbound && actors(scene, kit, site);
  const samples = [];
  const p = site.pilot;
  const chase = !inbound && followDrawer(camera, site);
  function resize() {
    stage.resize();
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  resize();
  return {
    resize,
    aim(x, y) {
      if (inbound) return inbound.aim(x, y);
      return chase.aim(x, y, innerWidth, innerHeight);
    },
    draw(dt, now, x, y) {
      if (inbound) {
        inbound(dt, now, x, y);
        stage.draw(camera);
        return;
      }
      const age = now - site.fist.end;
      const distance = chase.follow(dt, now);
      lights(now, camera);
      play.draw(now, dt, camera);
      const pos = this.aim(x, y);
      const hand = { x: pos.x, y: -pos.z, nx: 2 * x / innerWidth - 1, ny: 1 - 2 * y / innerHeight };
      samples.push({ ...hand, now });
      while (samples.length > 1 && samples[1].now < now - 0.06) samples.shift();
      const past = samples[0];
      hand.vx = (hand.x - past.x) / Math.max(0.001, now - past.now);
      hand.vy = (hand.y - past.y) / Math.max(0.001, now - past.now);
      const afterFire = site.out ? now - site.out : 0;
      const darkness = T.MathUtils.smoothstep(afterFire, 0.75, 0.85)
        * (1 - T.MathUtils.smoothstep(afterFire, 3.85, 4.25));
      const reach = [];
      if (site.returning || (!site.out && now - site.tornAt > 38)) {
        for (let i = 0; i < 9; i++) reach.push({ x: 70 + 26 * Math.cos(i * 0.7), y: 300 + 26 * Math.sin(i * 0.7) });
      }
      if (site.fist.impulse && age < 0.45) reach[5] = { x: p.pos.x, y: -p.pos.z - 35 };
      site.lines.forEach(({ b }, i) => { reach[i] = { x: b.pos.x, y: -b.pos.z }; });
      const pxPerM = innerHeight / (2 * distance * Math.tan(camera.fov * Math.PI / 360));
      thing.update({ hand, hull: { x: p.pos.x, y: -p.pos.z }, grains: 9216, arms: 9,
        time: now, pxPerM, mood: 'whole', unfold: 1 - darkness, reach }, camera, innerWidth, innerHeight);
      drone.root.position.copy(p.pos);
      drone.root.rotation.y = -p.rot;
      drone.update(now, thing.body.grade, 0.25, true);
      stage.draw(camera, texture => {
        grade.draw(renderer, camera, texture, thing.body, 1 - darkness * 0.93, now);
        renderer.render(thing.mesh, camera);
      });
    },
    dispose() {
      const resources = new Set();
      if (play) play.dispose();
      drone.dispose();
      kit.sinter.dispose();
      scene.traverse(o => {
        if (o.shadow) resources.add(o.shadow);
        if (o.geometry) resources.add(o.geometry);
        if (o.material) {
          resources.add(o.material);
          for (const v of Object.values(o.material)) if (v?.isTexture) resources.add(v);
        }
        if (o.isInstancedMesh) resources.add(o);
      });
      for (const resource of resources) resource.dispose();
      grade.dispose();
      thing.dispose();
      stage.dispose();
    },
  };
}
