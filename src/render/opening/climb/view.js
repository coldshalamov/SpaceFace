import * as T from 'three';
import { freedFleet } from './lamps.js';
import { bargeView } from './barges.js';
import { craneView } from './crane.js';
import { at, mesh } from '../well/kit.js';

import { crossings } from './crossings.js';
import { yard } from '../yard.js';
import { quarry } from './pit.js';

function searches(root, kit) {
  const shaft = new T.ConeGeometry(17,150,48,1,true).translate(0,-75,0);
  const haze = new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending, side:T.DoubleSide,
    forceSinglePass:true, uniforms:{ clock:{value:0}, dust:{value:kit.sinter} },
    vertexShader:`varying vec3 eye,n,local;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        eye=-v.xyz; n=normalMatrix*normal; local=position;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`varying vec3 eye,n,local;
      uniform float clock; uniform sampler2D dust;
      void main(){
        float d=-local.y/150.;
        float edge=abs(dot(normalize(eye),normalize(n)));
        float path=smoothstep(.0,.025,d)*(1.-smoothstep(.18,1.,d));
        vec2 q=local.xy+local.zy*.47;
        float motes=texture2D(dust,fract(q*.16+clock*.026)).r;
        float fog=texture2D(dust,fract(q*.027-clock*.015)).r;
        gl_FragColor=vec4(.74,.84,1.,path*edge*(.036+.21*fog+.13*motes));
      }`,
  });
  const down = new T.Vector3(0,-1,0), target = new T.Vector3();
  const units = [0,1].map(() => {
    const pivot = at(root,new T.Group());
    const { geometry, material } = kit.fragments.length1;
    const post = mesh(pivot,geometry,material,0,-20,0);
    post.rotation.z = Math.PI/2;
    post.scale.set(1.95,.8,.8);
    mesh(pivot,kit.carriers.cabin.geometry,kit.carriers.cabin.material);
    const beam = mesh(root,shaft,haze);
    mesh(pivot,new T.SphereGeometry(1,10,6),kit.white);
    const light = at(root,new T.SpotLight(0xd4e4ff,0,156,.115,.64));
    light.target = at(root,new T.Object3D());
    return { pivot, beam, light };
  });
  const aim = (c,p,now) => units.forEach(({pivot,beam,light},i) => {
    const t = c.towers[i], dz = p.z-t.z;
    pivot.visible = dz > -95 && dz < 680;
    const fall = t.at === null ? 0 : T.MathUtils.smoothstep(now-c.start-t.at,0,2);
    pivot.position.set(t.x,19-fall*41,t.z-39*fall);
    pivot.rotation.x = -fall*Math.PI/2;
    haze.uniforms.clock.value=now;
    const scan=T.MathUtils.smoothstep(Math.abs(dz),22,83);
    target.set(p.x+45*scan*Math.sin(now*1.8+i),0,p.z-dz*scan);
    light.position.copy(pivot.position);
    let power=fall || !pivot.visible ? 0 : 21500;
    // Transfer the two slots to the inspection lamps over the next hold.
    if(c.distance>650) {
      const hold=c.barges.find((b,k)=>k%2===i && b.z<p.z+93);
      power=0;
      if(hold) {
        const side=Math.sign(hold.x);
        const gap=p.z-hold.z;
        light.position.set(hold.x,15,hold.z+25);
        target.set(hold.x-side*17,-2,hold.z-4);
        if(hold.at!==null) {
          const age=now-c.start-hold.at;
          target.x=hold.x-side*Math.min(35,age*11);
          target.z=hold.z-age*6;
        }
        power=24500*(1-T.MathUtils.smoothstep(Math.abs(gap),48,93));
      }
    }
    light.intensity=power;
    light.target.position.copy(target);
    beam.visible=power>0;
    beam.position.copy(light.position);
    beam.quaternion.setFromUnitVectors(down,target.sub(light.position).normalize());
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
