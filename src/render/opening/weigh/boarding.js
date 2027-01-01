import * as T from 'three';
import { at } from '../well/kit.js';
import { centre } from './bore.js';
import { punches } from './type.js';
import { stock } from './stock.js';

function warnings(root, steel) {
  const { box, finish } = stock(root, steel);
  const letters = punches(root, 400, 0xffedc7);
  const face = new T.Matrix4().makeRotationY(Math.PI);
  const boards = ['MEN WHO', 'HOOK THE TRAIN', 'WILL LEAVE', 'IN PIECES'];
  for (const [i, words] of boards.entries()) {
    const z = -866 + i * 60, x = centre(z) - 8;
    box(0, x+8, 11.7, z, 42, .7, .86);
    for (const side of [-1,1]) {
      box(1, x+side*8, 10.4, z, .29, 3, .31);
      box(5, x+side*10, 9, z-.19, .21, 3.7, .32);
      box(0, x+8+side*16, 12.92, z, .31, 3.4, .39, side*.48);
    }
    box(3, x, 9, z, 20, 3.6, .36);
    box(6, x, 7.21, z-.22, 20.3, .22, .24);
    box(0, x, 10.88, z-.39, 20.4, .24, 1.38);
    letters.stamp(words, 0, 0, .21, Math.min(18.7,words.length*1.82), 2.62, face.setPosition(x,9,z));
    at(root, new T.PointLight(0xffce80, 145, 13), x, 10.3, z-3.1);
  }
  letters.finish();
  finish();
}

// Reuse one set of buffers across casts. The drums and wagon eyes stay in
// world space, including while the pilot is being pulled across the camera.
export function boarding(road, steel, site, cast) {
  const group = at(road, new T.Group());
  warnings(group, steel);
  const pose = new T.Object3D(), up = new T.Vector3(0,1,0);
  const a = new T.Vector3(), b = new T.Vector3(), dir = new T.Vector3();
  function batch(g, capacity) {
    const m = at(group, new T.InstancedMesh(g, new T.MeshBasicMaterial(), capacity));
    m.frustumCulled = false;
    m.setColorAt(0, new T.Color());
    return m;
  }
  const lamps = at(group,new T.InstancedMesh(new T.PlaneGeometry(1,2),new T.ShaderMaterial({
    transparent:true, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide,
    vertexShader:`
      varying vec2 beam;
      void main(){
        beam=uv;
        vec3 q=vec3(-uv.x*9.,.21-uv.x*2.52,(uv.y-.5)*(.27+uv.x*3.6));
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(q,1.);
      }`,
    fragmentShader:`
      varying vec2 beam;
      void main(){
        float a=(1.-smoothstep(.08,.5,abs(beam.y-.5)))*(.31-.2*beam.x);
        gl_FragColor=vec4(1.,.74,.39,a);
      }`,
  }),9));
  lamps.material.forceSinglePass=true;
  lamps.frustumCulled=false;
  const rings = cast.repeat(group,'bow',Array.from({length:5},()=>[0,0,0,0]));
  rings.frustumCulled = false;
  const bulbs = batch(new T.SphereGeometry(1,10,6),5);
  const lantern = at(group,new T.PointLight(0xffad55,0,5));
  const strands = batch(new T.CylinderGeometry(1,1,1,9,1,true),12*12);
  // Helical lay follows each section in local coordinates. Fade the grooves
  // before the pitch falls below a pixel.
  strands.material = new T.ShaderMaterial({
    vertexShader: `
      varying vec2 thread;
      varying vec3 shade;
      varying float rim;
      void main(){
        thread=uv;
        shade=instanceColor;
        vec4 q=modelViewMatrix*instanceMatrix*vec4(position,1.);
        rim=max(0.,dot(normalize(mat3(modelViewMatrix*instanceMatrix)*normal),normalize(-q.xyz)));
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: `
      varying vec2 thread;
      varying vec3 shade;
      varying float rim;
      void main(){
        float pitch=thread.x*5.-thread.y*6.;
        float twist=.5+.5*cos(pitch*6.28318)*(1.-smoothstep(.24,.63,fwidth(pitch)));
        gl_FragColor=vec4(shade*(.14+.58*rim+twist*twist*.95),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const grit = batch(new T.OctahedronGeometry(), 128);
  const tint = new T.Color();
  function put(m, color, strength) {
    pose.updateMatrix();
    m.setColorAt(m.count,tint.setHex(color).multiplyScalar(strength));
    m.setMatrixAt(m.count++,pose.matrix);
  }
  function cable(d, now) {
    const target = d.line;
    if (!target || d.gone) return;
    const own = d === site.pilot;
    const end = target.socket ?? target.pos;
    const x = d.pos.x, z = d.pos.z;
    const dx = end.x-x, dz = end.z-z;
    const length = Math.hypot(dx,dz);
    const age = now-d.caught;
    const draw = T.MathUtils.smoothstep(age,0,.064);
    const ring = target.eye ? 1.67 : .32;
    const vibration = .34*Math.exp(-5*age)+.041;
    const sag = Math.min(1.8, Math.max(0,14-length)*.16);
    a.set(x,.32,z);
    for (let k=1;k<=12;k++) {
      const f = k/12, t = f*draw;
      const wave = Math.sin(Math.PI*f);
      b.set(x+t*dx, .32+(ring-.32)*t + wave*(vibration*Math.sin(53*now-10*f)-sag), z+t*dz);
      pose.position.lerpVectors(a,b,.5);
      dir.subVectors(b,a);
      const len = dir.length();
      pose.quaternion.setFromUnitVectors(up,dir.normalize());
      const thick = own ? .082 : .047;
      pose.scale.set(thick,len+.012,thick);
      put(strands, own ? 0xa8a298 : 0x847262, (own ? .88 : .52)+1.8*Math.pow(.5+.5*Math.cos(18*age-k*.64),10));
      a.copy(b);
    }
    if (age>.62) return;
    for (let j=0;j<(own ? 42 : 7);j++) {
      const t = age*1.6;
      pose.position.set(end.x+t*(2+3*Math.sin(j*23)),ring+t*(4+3*Math.cos(j*43))-7*t*t,end.z-t*(3+j%13));
      pose.rotation.set(j,t*11,j*3);
      pose.scale.setScalar((1-t)*(.039+.022*(j%4)));
      put(grit,j%3 ? 0xeee7ce : 0xb55927,j%3 ? 1.75 : .87);
    }
  }
  return now => {
    const ride = site.ride;
    group.visible = !!ride;
    if (!ride) return;
    lamps.count=0;
    for (const d of ride.riders) if (!d.caught) {
      pose.position.copy(d.pos);
      pose.rotation.set(0,Math.PI-d.rot,0);
      pose.scale.setScalar(1);
      pose.updateMatrix();
      lamps.setMatrixAt(lamps.count++,pose.matrix);
    }
    lamps.instanceMatrix.needsUpdate=true;
    lantern.intensity = 0;
    rings.count = bulbs.count = strands.count = grit.count = 0;
    for (const w of ride.wagons) {
      if (!w.hook || !(w.s>0) || w.pos.z > -480) continue;
      pose.position.set(w.socket.x,1.13,w.socket.z);
      pose.rotation.set(0,Math.PI-w.rot,0);
      pose.scale.setScalar(1);
      pose.updateMatrix();
      rings.setMatrixAt(rings.count++,pose.matrix);
      const hot = w === ride.target && !site.pilot.line;
      pose.translateZ(.22);
      pose.position.y += 1.16;
      if (hot) {
        lantern.position.copy(pose.position);
        lantern.position.x += Math.sin(w.rot)*.67;
        lantern.intensity = 34;
      }
      pose.scale.set(.4,.156,.19);
      put(bulbs,hot ? 0xffcd75 : 0x694028,hot ? 4 : .47);
    }
    cable(site.pilot,now);
    for (const d of ride.riders) cable(d,now);
    cable(ride.wick,now);
    rings.instanceMatrix.needsUpdate = true;
    for (const m of [bulbs,strands,grit]) {
      m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
    }
  };
}
