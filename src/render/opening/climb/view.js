import * as T from 'three';
import { freedFleet } from './lamps.js';
import { bargeView } from './barges.js';
import { craneView } from './crane.js';
import { at, mesh } from '../well/kit.js';

// The quarry face is continuous across the rim. UVs are in metres.
function quarry(root, kit) {
  const ground = new T.PlaneGeometry(600, 2400, 120, 480).rotateX(-Math.PI/2);
  const { position, uv } = ground.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i) - 2280;
    const rim = Math.hypot(x, z+1340);
    const ridge = Math.exp(-(((rim-220)/52)**2));
    const bank = T.MathUtils.smoothstep(Math.abs(x), 58, 190);
    const grit = Math.sin(x*.27+z*.1)*2 + Math.cos(z*.45-x*.16) + Math.sin(x*4.91+z*3.1);
    const depth = T.MathUtils.smoothstep(-z, 1900, 2900);
    const wall = bank*(37 + 13*Math.sin(z*.025)+grit*3);
    position.setXYZ(i,x,-26 - 98*depth - 90*Math.max(0,1-rim/210) + ridge*18 + grit + wall,z);
    uv.setXY(i,x/26,z/26);
  }
  ground.computeVertexNormals();
  mesh(root,ground,kit.rock);
}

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
  return (c,p,now) => units.forEach(({pivot,beam,light},i) => {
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
}

export async function climbView(scene,kit,site,hall,drone) {
  const root = at(scene,new T.Group());
  root.visible = false;
  quarry(root,kit);
  const crane = craneView(root,kit);
  const barges = await bargeView(root,kit);
  const search = searches(root,kit);
  const fleet = freedFleet(root,kit,hall.cans);
  at(root,new T.HemisphereLight(0xc6dbff,0x8f4927,.68));
  at(root,new T.DirectionalLight(0xffe1b7,2),-90,40,-36);
  const wake = at(root,new T.PointLight(0xff8740,330,22));
  const beacon = at(root,new T.PointLight(0x93bcff,0,45));
  return (now,camera) => {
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
    search(site.climb,p,now);
    crane(site.climb,p,now);
    barges(site.climb,p,now);
    fleet(site.climb,p,now,camera);
  };
}
