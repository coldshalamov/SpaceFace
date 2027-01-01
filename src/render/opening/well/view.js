import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCreature } from '../../alien/aboard.js';
import { createTaking } from '../thing/taking.js';
import { fitDrawer } from '../thing/drone.js';
import { at, loadKit } from './kit.js';
import { chamber } from './chamber.js';
import { roomStage } from './stage.js';
import { followDrawer } from './camera.js';
import { mill } from './mill.js';
import { climbView } from '../climb/view.js';
import { actors } from './actors.js';
import { depthFirst } from '../depthFirst.js';

export async function createWellView(site, canvas, flight) {
  const [stage, kit, asset] = await Promise.all([roomStage(site.state, canvas, flight, site.beat.inbound), loadKit(site.beat.inbound),
    new GLTFLoader().loadAsync('./assets/ships/parts/places/place_mining_drone.glb')]);
  const thing = createCreature(), grade = createTaking();
  const { scene, renderer } = stage;
  const drone = fitDrawer(asset.scene);
  drone.root.updateMatrixWorld(true);
  const hullPoint = new T.Vector3();
  let hullRadius = 0;
  asset.scene.traverseVisible(m => {
    if (!m.isMesh) return;
    const vertices = m.geometry.attributes.position;
    for (let i=0; i<vertices.count; i++) {
      hullPoint.fromBufferAttribute(vertices,i).applyMatrix4(m.matrixWorld);
      hullRadius = Math.max(hullRadius,Math.hypot(hullPoint.x,hullPoint.z));
    }
  });
  // Its own paint has to read inside a blue creature and against a red floor.
  const paint=new Set();
  if (!site.beat.inbound) asset.scene.traverse(({ material }) => {
    if (!/Hull|Warning/.test(material?.name)) return;
    paint.add(material);
    material.emissive.setHex(material.name.includes('Hull') ? 0xff3604 : 0xffa020);
    material.emissiveMap = material.map;
    material.emissiveIntensity = material.name.includes('Hull') ? 1.15 : 0.7;
  });
  if (!site.beat.inbound) {
    at(scene, drone.root);
    at(scene, thing.light);
  }
  if (site.hall) {
    const name = new Image();
    name.src = './assets/ui/kit/marks/logotype/spaceface-logotype.svg';
    name.decode().then(() => thing.learn(name), () => {});
  }
  const camera = new T.PerspectiveCamera(50, innerWidth / innerHeight, 2, 780);
  camera.rotation.x = -Math.PI / 2;
  const inbound = site.beat.inbound && await (await import('../cabinet/morning.js')).morning(scene, camera, kit, site, drone);
  const well = !inbound && !site.hall && at(scene, new T.Group());
  const iron = well ? await mill(kit) : kit;
  const lights = well && chamber(well, iron, site);
  const hall = !inbound && await (await import('../cabinet/out.js')).outbound(scene, kit, site, drone, camera);
  const cast = !inbound && at(scene, new T.Group());
  const play = !inbound && actors(cast, iron, site);
  const yard = !inbound && await climbView(scene, kit, site, hall, drone);
  if (hall) hall.room.visible = !!site.hall;
  const p = site.pilot;
  const nine = site.nine && await (await import('../weigh/out.js')).returnNine(scene,kit,site,drone);
  const chase = !inbound && followDrawer(camera, site);
  function resize() {
    stage.resize();
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  resize();
  const background = scene.background;
  if (hall) {
    // Use the same fog program inside and out. Upload the sky on this draw.
    scene.fog = hall.haze;
    scene.background = hall.space;
  }
  if (well) depthFirst(well);
  // On direct starts compile the incoming room's actual light counts.
  if(site.climb) {
    hall.room.visible=false;
    cast.visible=false;
    yard.root.visible=true;
  }
  if (nine) {
    well.visible=cast.visible=false;
    nine.step(camera);
  }
  await stage.rehearse(camera);
  if(nine){
    // Rehearse the Well with its own light and shadow counts before the clock starts.
    const haze=scene.fog;
    nine.root.visible=false;
    well.visible=cast.visible=true;
    scene.fog=well.fog;
    await stage.rehearse(camera);
    scene.fog=haze;
    well.visible=cast.visible=false;
    nine.root.visible=true;
  }
  scene.background = background;
  return {
    resize,
    releaseLighting: stage.releaseLighting,
    projectHand({x,z}) {
      const point=new T.Vector3(x,0,z).project(camera);
      return {x:(point.x+1)*innerWidth/2,y:(1-point.y)*innerHeight/2};
    },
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
      if (nine) nine.root.visible=!!site.nine;
      if (site.nine) nine.step(camera);
      else chase.follow(dt, now);
      if (well) well.visible = !site.hall && !site.nine;
      cast.visible = !site.climb && !site.nine;
      if (site.climb) yard(now, camera);
      else if (!site.nine) {
        if (site.hall) hall(now);
        else lights(now, camera);
        play.draw(now, dt, camera);
      }
      const pos = this.aim(x, y);
      const hand = { x: pos.x, y: -pos.z, nx: 2 * x / innerWidth - 1, ny: 1 - 2 * y / innerHeight };
      const afterFire = site.out ? now - site.out : 0;
      const darkness = T.MathUtils.smoothstep(afterFire, 0.75, 0.85)
        * (1 - T.MathUtils.smoothstep(afterFire, 3.85, 4.25));
      const input = site.state.input;
      const climb = site.climb;
      const loaded = climb?.jib.taken && !climb.jib.released;
      const tight = !!climb || !site.hall;
      const stand=climb?.tow?.stand;
      const scale = stand ? 1 : site.hall ? 1.55 : 1.75;
      const exertion = input.pull || input.fire || site.lines.some(l => l.pull > .08 || l.tension > 5000);
      const tow = climb?.tow;
      const attempt = Math.max(0,1-2.4*(now-(tow?.attempt ?? -1)));
      const spent=tow?.spent;
      const strength=spent?.shove ? 0 : spent?.pull ? .33 : spent?.close ? .67 : 1;
      const isolating = now<tow?.cloakUntil;
      const work = tow ? attempt : climb ? Math.max(loaded ? 1 : 0, Math.max(0,1-5*(now-(climb.hit ?? -1))))
        : tight ? Math.max(exertion ? 1 : 0, Math.max(0,1-5*(now-(site.wave?.at ?? -1)))) : 0;
      const breath=now-stand?.arrival-4.8;
      const fading=breath>=0 && breath<3.25;
      const rate=fading ? Math.exp(-.96*breath) : 1;
      const clock=fading ? now-breath+(1-rate)/.96 : now;
      thing.update({ t: clock, tight, work, strength, dt:dt*rate, hand, hull: { x: p.pos.x, y: -p.pos.z, vx: p.vel.x, vy: -p.vel.z },
        lines: tow ? [] : site.lines.map(({ b, pull, tension }) => ({ x: b.pos.x, y: -b.pos.z, r: b.radius, load: Math.min(1, Math.max(pull || 0, (tension || 0) / 62000)) })),
        wave: site.wave ? now - site.wave.at : 99, thrust: Math.hypot(input.moveX, input.moveZ) > 0.1 ? 1 : 0, span: site.nine ? 18 : tight ? hullRadius*scale*(.6+.4*strength)*(1.13+(tow ? -.38 : .12)*work) : 11, dark: darkness }, camera, innerWidth, innerHeight);
      // It lights the floor, not the machine. Blue light on red paint is grey.
      thing.light.position.y = site.nine ? 1.4 : -4 + darkness*3;
      thing.light.intensity *= 1+darkness*6;
      if (site.nine) thing.light.intensity=420+75*Math.sin(now*3.8);
      if(isolating) thing.light.intensity=240+160*Math.sin(now*21);
      thing.write(0, 0.36, 0.76, site.hall?.title ? now - site.hall.title : 0, 5.2);
      drone.root.scale.setScalar(scale);
      drone.root.position.copy(p.pos);
      const settled = !site.climb && site.hall?.outside ? T.MathUtils.smoothstep(now - site.hall.outside, 0, 1.45) : 0;
      drone.root.rotation.y = T.MathUtils.lerp(-p.rot, .72, settled);
      if(tow) for(const m of paint) m.emissiveIntensity=.025;
      drone.root.visible=!stand?.docked;
      drone.update(now, 0.12, 0.25, true);
      stage.draw(camera, texture => {
        grade.draw(renderer, camera, texture, thing.body, 1 - darkness * 0.73, now);
        if (!site.climb && !site.nine) play.highlight(renderer, camera);
        renderer.render(thing.mesh, camera);
      });
    },
    dispose() {
      const resources = new Set();
      nine?.dispose();
      yard?.dispose?.();
      if (play) play.dispose();
      if (hall) hall.dispose();
      if (inbound) inbound.dispose();
      drone.dispose();
      kit.sinter.dispose();
      kit.steel?.dispose();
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
