import * as T from 'three';
import { lastBreath } from './window.js';
import { countView } from './count.js';
import { tessera } from './tessera.js';
import { gap } from './gap.js';
import { spoil } from '../spoil.js';
import { towView } from './tow.js';
import { freedFleet } from './lamps.js';
import { bargeView } from './barges.js';
import { craneView } from './crane.js';
import { at, mesh } from '../well/kit.js';

import { crossings } from './crossings.js';
import { yard } from '../yard.js';
import { quarry } from './pit.js';

function searches(root, kit) {
  const shaft = new T.ConeGeometry(17,150,32,1,true).translate(0,-75,0);
  const haze = new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending, side:T.FrontSide,
    forceSinglePass:true,
    vertexShader:`varying vec3 eye,n,local;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        eye=-v.xyz; n=normalMatrix*normal; local=position;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`varying vec3 eye,n,local;

      void main(){
        float d=-local.y/150.;
        float edge=abs(dot(normalize(eye),normalize(n)));
        float path=pow(1.-clamp(d,0.,1.),2.4);
        gl_FragColor=vec4(.74,.84,1.,.32*path*edge*edge);
      }`,
  });
  const seeds=new T.BufferGeometry();
  const xyz=[];
  for(let i=1;i<=480;i++) {
    const d=i*.754877666%1, r=15*d*Math.sqrt(i*.56984%1);
    xyz.push(r*Math.cos(i*2.4),-150*d,r*Math.sin(i*2.4));
  }
  seeds.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  const motes=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{clock:{value:0}},
    vertexShader:`uniform float clock; varying float alpha;
      void main(){
        vec3 p=position;
        float phase=clock*.48+p.y*7.;
        p.xz+=vec2(sin(phase),cos(phase*.7))*.5;
        p.y+=sin(phase*.43);
        vec4 v=modelViewMatrix*vec4(p,1.);
        float size=1.+float(gl_VertexID%3);
        alpha=.45*(1.-smoothstep(20.,130.,-p.y))*smoothstep(2.,12.,-p.y);
        gl_PointSize=clamp(size*48./max(1.,-v.z),1.,4.);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`varying float alpha;
      void main(){gl_FragColor=vec4(.9,.92,1.,alpha*(1.-smoothstep(.1,.5,length(gl_PointCoord-.5))));}`,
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
    at(beam,new T.Points(seeds,motes));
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
    motes.uniforms.clock.value=now;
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
  // Interpolate across the join in the Helios plate, behind all depth.
  const skyMotion=new T.Vector4();
  const winter=new T.Color(0x9bbaff);
  const black=new T.Color(0x030712);
  if(hall.space) {
    hall.space.updateMatrix();
    const join=mesh(root,new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      depthWrite:false,
      uniforms:{motion:{value:skyMotion},sky:{value:hall.space},crop:{value:hall.space.matrix}},
      vertexShader:`varying vec2 screen;
        void main(){
          screen=uv;
          gl_Position=vec4(screen*2.-1.,.999999,1.);
        }`,
      fragmentShader:`uniform sampler2D sky;
        uniform mat3 crop;
        uniform vec4 motion;
        varying vec2 screen;
        vec3 sampleSky(vec2 uv){return texture2D(sky,(crop*vec3(uv,1.)).xy).rgb;}
        void main(){
          vec2 uv=(screen-.5)*motion.z+.5+motion.xy;
          float y=uv.y, mid=1.-404./720.;
          float f=smoothstep(mid-.045,mid+.045,y);
          vec3 col=sampleSky(uv);
          if(abs(y-mid)<.045) col=mix(sampleSky(vec2(uv.x,min(y,mid-.004))),
            sampleSky(vec2(uv.x,max(y,mid+.004))),f);
          float city=(1.-smoothstep(.2,.65,uv.x))*(1.-smoothstep(.27,.39,y));
          col*=1.-.78*city;
          float eclipse=smoothstep(.0,.55,motion.w);
          col=mix(col,vec3(.28,.48,.75)*dot(col,vec3(.25,.6,.15)),eclipse);
          gl_FragColor=vec4(col,1.);
        }`
    }));
    join.frustumCulled=false;
    join.renderOrder=-200;
  }
  // World-space lights on the approaches, well outside the weigh lane.
  const field=new T.BufferGeometry(), points=[];
  for(let i=1;i<=1250;i++) {
    const far=i%13===0;
    points.push((i*.618034%1-.5)*(far?550:170),far?-90-i%47:(i*.75487%1-.5)*85,-5600-i*.965);
  }
  field.setAttribute('position',new T.Float32BufferAttribute(points,3));
  const traffic=at(root,new T.Points(field,new T.PointsMaterial({
    map:kit.map,color:0x98cffa,size:1.12,transparent:true,opacity:.78,depthWrite:false
  })));
  const ground=at(root,new T.Group());
  const pit=await quarry(ground,kit);
  const seam=gap(root,kit);
  const [ship,scrap,tow,parts,rock]=await Promise.all([
    tessera(root,kit,drone),seam.then(({fragment})=>spoil(root,kit,{fragment})),towView(root,kit),yard(kit),seam
  ]);
  const glass=lastBreath(drone);
  const count=await countView(root,kit,parts);
  const bridges=crossings(root,kit,parts);
  const crane = craneView(root,kit,parts);
  const barges = await bargeView(root,kit,parts);
  const search = searches(root,kit);
  const fleet = await freedFleet(root,kit,hall.cans);
  at(root,new T.HemisphereLight(0xc6dbff,0x8f4927,.68));
  const sun=at(root,new T.DirectionalLight(0xffe1b7,2),-90,40,-36);
  const wake = at(root,new T.PointLight(0xff8740,330,22));
  const beacon = at(root,new T.PointLight(0x93bcff,0,45));
  const draw = (now,camera) => {
    hall.room.visible = false;
    root.visible = true;
    scene.background = black;
    scene.environmentIntensity = .38;
    if (scene.fog) scene.fog.density = 0;
    const p = site.pilot.pos;
    drone.root.rotation.x = -.12;
    drone.root.rotation.z = -.012*site.pilot.vel.x;
    wake.position.copy(p);
    wake.position.z += 6;
    beacon.position.set(0,6,-1850);
    beacon.intensity = 920+800*Math.sin(now*4);
    const b=site.climb.tow;
    traffic.visible=!!b?.end;
    const alone=now-(b?.end??now);
    const s=b?.stand;
    const dawn=T.MathUtils.smoothstep(now-(s?.clear??now),0,.92);
    const cold=T.MathUtils.smoothstep(alone,0,16)*(1-dawn);
    const zoom=.54*(1-Math.exp(-alone/19))*(1-dawn);
    const reverse=b ? .13*(1-T.MathUtils.smoothstep(now-b.start,0,8)) : 0;
    skyMotion.set(.48*reverse+zoom*(.24-.15*Math.sin(camera.rotation.y)),
      zoom*(-.36-.1*Math.sin(camera.rotation.x)),1-zoom-reverse,cold);
    if(b?.caught) {
      sun.position.set(62,19,-87);
      sun.color.setHex(0xffe1b7).lerp(winter,cold);
      sun.intensity=4.4-cold*1.4;
      scene.environmentIntensity=.12;
    }
    glass(b?.stand,now);
    count(b?.stand,now);
    rock(b?.stand,p);
    scrap(b,now,camera);
    // The reverse looks straight down the stepped quarry. Let the
    // tailings swallow it while the convoy is still gathering.
    const settle=b ? 1 : T.MathUtils.smoothstep(now-(site.climb.quiet??now),6,16);
    ground.position.y=-190*settle;
    ground.visible=settle<1;
    if(ground.visible) pit(camera);
    bridges(p);
    search(site.climb,p,now);
    crane(site.climb,p,now,camera);
    barges(site.climb,p,now,camera,search.spots);
    fleet(site.climb,p,now,camera);
    if(now-b?.blow<.14) wake.intensity=2100;
    else wake.intensity=b ? 48 : 330;
    if(b) {
      wake.position.z=p.z-7;
      wake.position.y=2.4;
    }
    tow(site,now,search.spots);
    ship(b?.stand,site.pilot,now,wake,search.spots[1]);
    if (b) {
      beacon.position.copy(b.bus.pos);
      beacon.position.y+=8;
      beacon.intensity=430;
      if(b.stand?.arrival && !b.stand.blind) {
        beacon.intensity=0;
        const sill=search.spots[0];
        sill.position.set(p.x-.53,-2.35,p.z+3.12);
        sill.target.position.set(p.x,-.53,p.z+1.78);
        sill.angle=.39;
        sill.penumbra=.1;
        sill.distance=3.55;
        sill.color.setHex(0xffcd88);
        sill.intensity=39;
      }
      if(now-b.stand?.arrival>=8.05 && !b.stand.portX) {
        count.wheel.updateWorldMatrix(true,false);
        count.wheel.localToWorld(wake.position.set(-1.19,-39.47,8.75));
        wake.intensity=30.5;
        beacon.color.setHex(0xa8cdff);
        count.wheel.localToWorld(beacon.position.set(-.29,-40.49,9.07));
        beacon.intensity=13.5;
      }
      if(b.stand?.portX!=null) {
        beacon.color.setHex(0x93bcff);
        beacon.position.copy(p);
        beacon.position.y=9;
        beacon.intensity=(s.cough ? 1400 : 660)*(1-dawn);
        if(s.ignition) {
          // The bright edge stays on the gate while the ship crosses it.
          const edge=search.spots[0];
          const z=s.runner.z;
          edge.position.set(p.x+3,10,z);
          edge.target.position.set(p.x,0,z);
          edge.distance=156;
          edge.angle=.43;
          edge.penumbra=.68;
          edge.color.setHex(0xffcc74);
          edge.intensity=5300*(1-T.MathUtils.smoothstep(Math.abs(z-p.z),13,18));
        }
      }
    }
  };
  return Object.assign(draw,{root,dispose(){parts.dispose();tow.dispose();fleet.dispose();ship.dispose();scrap.dispose();rock.dispose();}});
}
