import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createThing } from '../thing/draw.js';
import { createTaking } from '../thing/taking.js';
import { fitDrawer } from '../thing/drone.js';
import { at, loadKit } from './kit.js';
import { chamber } from './chamber.js';
import { actors } from './actors.js';

export async function createWellView(site, canvas) {
  const [kit, asset] = await Promise.all([loadKit(),
    new GLTFLoader().loadAsync('./assets/ships/parts/places/place_mining_drone.glb')]);
  const thing = createThing(), grade = createTaking();
  const pilot = new T.Scene();
  const drone = fitDrawer(asset.scene);
  at(pilot, drone.root);
  at(pilot, new T.HemisphereLight(0xfff4df, 0x766254, 2));
  at(pilot, new T.DirectionalLight(0xfff4df, 2.4), -6, 5, 2);
  const target = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace });
  const samples = [];
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.autoClear = false;
  const scene = new T.Scene();
  scene.background = new T.Color(0x030609);
  const camera = new T.PerspectiveCamera(61, 1, 2, 780);
  camera.rotation.x = -Math.PI / 2;
  const inbound = site.beat.inbound && await (await import('../cabinet/morning.js')).morning(scene, camera, kit, site, drone);
  const lights = !inbound && chamber(scene, kit, site, pilot);
  const play = !inbound && actors(scene, kit, site);
  const p = site.pilot;
  if (!inbound) camera.position.set(p.pos.x, 305, site.beat.id === 'well' ? -302 : p.pos.z);
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    target.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  resize();
  return {
    resize,
    aim(x, y) {
      const scale = 2 * camera.position.y * Math.tan(camera.fov * Math.PI / 360) / innerHeight;
      return { x: camera.position.x + (x - innerWidth / 2) * scale,
        z: camera.position.z + (y - innerHeight / 2) * scale };
    },
    draw(dt, now, x, y) {
      if (inbound) {
        inbound(dt, now, x, y);
        renderer.clear();
        renderer.render(scene, camera);
        return;
      }
      const intro = site.beat.id === 'well' ? 1 - T.MathUtils.smoothstep(now, 2, 4) : 0;
      const age = now - site.fist.end;
      const punch = site.fist.impulse && age < 0.45 ? Math.sin(age * Math.PI / 0.45) * 16 : 0;
      const follow = 1 - Math.exp(-12 * dt);
      camera.position.x += (p.pos.x - camera.position.x) * follow;
      camera.position.z += (T.MathUtils.lerp(p.pos.z - 15, -302, intro) - camera.position.z) * follow;
      camera.position.y = T.MathUtils.lerp(site.beat.camera, 305, intro) - punch;
      lights(now);
      play(now);
      camera.updateMatrixWorld();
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
      const pxPerM = innerHeight / (2 * camera.position.y * Math.tan(camera.fov * Math.PI / 360));
      thing.update({ hand, hull: { x: p.pos.x, y: -p.pos.z }, grains: 9216, arms: 9,
        time: now, pxPerM, mood: 'whole', unfold: 1 - darkness, reach }, camera, innerWidth, innerHeight);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.clear();
      grade.draw(renderer, camera, target.texture, thing.body, 1 - darkness * 0.93);
      drone.root.position.copy(p.pos);
      drone.root.rotation.y = -p.rot;
      drone.update(now, thing.body.grade, 0.25, true);
      renderer.render(pilot, camera);
      renderer.render(thing.mesh, camera);
    },
    dispose() {
      const resources = new Set();
      drone.dispose();
      for (const layer of [scene, pilot]) layer.traverse(o => {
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
      target.dispose();
      renderer.dispose();
    },
  };
}
