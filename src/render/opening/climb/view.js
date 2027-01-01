import * as T from 'three';
import { freedFleet } from './lamps.js';
import { bargeView } from './barges.js';
import { craneView } from './crane.js';
import { at, mesh } from '../well/kit.js';

import { crossings } from './crossings.js';
import { yard } from '../yard.js';
import { quarry } from './pit.js';

function searches(root, kit) {
  const shaft = new T.ConeGeometry(12, 110, 32, 1, true).translate(0,-55,0);
  const haze = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: `varying float h;
      void main(){h=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float h;
      void main(){gl_FragColor=vec4(.74,.84,1.,h*h*.19);}`,
  });
  const down = new T.Vector3(0,-1,0), target = new T.Vector3();
  const units = [0,1].map(() => {
    const pivot = at(root,new T.Group());
    const { geometry, material } = kit.carriers.crossing;
    const post = mesh(pivot,geometry,material,0,-20,0);
    post.rotation.z = Math.PI/2;
    post.scale.setScalar(.66);
    mesh(pivot,kit.carriers.cabin.geometry,kit.carriers.cabin.material);
    const beam = mesh(pivot,shaft,haze);
    mesh(pivot,new T.SphereGeometry(1,10,6),kit.white);
    const light = at(root,new T.SpotLight(0xd4e4ff,0,110,.115,.7));
    light.target = at(root,new T.Object3D());
    return { pivot, beam, light };
  });
  const aim = (c,p,now) => units.forEach(({pivot,beam,light},i) => {
    const t = c.towers[i], dz = p.z-t.z;
    pivot.visible = dz > -95 && dz < 680;
    const fall = t.at === null ? 0 : T.MathUtils.smoothstep(now-c.start-t.at,0,2);
    pivot.position.set(t.x,19-fall*41,t.z-39*fall);
    pivot.rotation.x = -fall*Math.PI/2;
    light.position.copy(pivot.position);
    light.intensity = !fall && Math.abs(dz)<100 ? 17000 : 0;
    beam.visible = !fall;
    const scan = T.MathUtils.smoothstep(Math.abs(dz),22,83);
    target.set(p.x+65*scan*Math.sin(now*1.8+i),0,p.z-dz*scan);
    light.target.position.copy(target);
    beam.quaternion.setFromUnitVectors(down,target.sub(pivot.position).normalize());
  });
  return Object.assign(aim,{spots:units.map(u=>u.light)});
}

export async function climbView(scene,kit,site,hall,drone) {
  const root = at(scene,new T.Group());
  root.visible = false;
  await quarry(root,kit);
  const parts=await yard(kit);
  const bridges=crossings(root,kit,parts);
  const crane = craneView(root,kit,parts);
  const barges = await bargeView(root,kit,parts);
  const search = searches(root,kit);
  const fleet = freedFleet(root,kit,hall.cans);
  at(root,new T.HemisphereLight(0xc6dbff,0x8f4927,.68));
  at(root,new T.DirectionalLight(0xffe1b7,2),-90,40,-36);
  const wake = at(root,new T.PointLight(0xff8740,330,22));
  const beacon = at(root,new T.PointLight(0x93bcff,0,45));
  const draw = (now,camera) => {
    hall.room.visible = false;
    root.visible = true;
    scene.background = hall.space;
    scene.environmentIntensity = .38;
    scene.fog = null;
    const p = site.pilot.pos;
    drone.root.rotation.x = -.12;
    drone.root.rotation.z = -.012*site.pilot.vel.x;
    wake.position.copy(p);
    wake.position.z += 6;
    beacon.position.set(0,6,-1850);
    beacon.intensity = 920+800*Math.sin(now*4);
    bridges(p);
    search(site.climb,p,now);
    crane(site.climb,p,now,camera);
    barges(site.climb,p,now,camera,search.spots);
    fleet(site.climb,p,now,camera);
  };
  return Object.assign(draw,{dispose:parts.dispose});
}
