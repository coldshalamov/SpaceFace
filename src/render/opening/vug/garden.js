import * as T from 'three';
import { vugLamps } from '../vugLamps.js';
import { dip } from '../../../features/tare/roll.js';
import { VUG } from '../../../features/tare/vug.js';

// The roots of the high lamps go back into the wall. Move the foot in
// lamp space before projection, leaving the glass round as the head turns.
function rootInStone(mesh) {
  const root = new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3),3);
  mesh.geometry.setAttribute('rootOffset',root.setUsage(T.DynamicDrawUsage));
  mesh.material.vertexShader = 'attribute vec3 rootOffset;\n' + mesh.material.vertexShader
    .replace('#include <project_vertex>', `
      transformed += rootOffset * (1. - smoothstep(0.,.76,p.y/max(.01,n.w)));
      #include <project_vertex>
    `);
  return root;
}

// The viewer mostly sees the backs of the near lamps. Give their stone
// housings eight flats without replacing the recessed glass or the nick.
function budShell(mesh) {
  const bud=new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count),1);
  mesh.geometry.setAttribute('bud',bud.setUsage(T.DynamicDrawUsage));
  const m=mesh.material;
  m.vertexShader='attribute float bud; varying float bloom;\n'+m.vertexShader.replace('vec3 objectNormal = n.xyz;',`
    bloom=0.;
    if(bud>.5 && n.w>0.){
      float unit=growth.x==1.?4.:1.;
      vec2 radial=(p.xy-vec2(0.,n.w))/unit;
      float r=length(radial);
      float signedDepth=p.z/unit;
      if(r>.025 && r<.35 && radial.y>-.33){
        vec2 side=abs(radial);
        float oct=max(max(side.x,side.y),.70710678*(side.x+side.y));
        float shell=smoothstep(.15,.31,r);
        p.xy+=unit*radial*shell*(.944*r/oct-1.);
      }
      float neck=smoothstep(.03,.98,p.y/n.w);
      float rimLight=smoothstep(-.33,.17,signedDepth);
      bloom=neck*(.14+.48*rimLight+.38*smoothstep(-.25,.31,radial.y));
    }
    vec3 objectNormal = n.xyz;
  `);
  m.fragmentShader='varying float bloom;\n'+m.fragmentShader.replace('#include <opaque_fragment>',`
    outgoingLight+=vec3(.032,.124,.29)*bloom*bloom*(.21+.79*shine.x);
    #include <opaque_fragment>
  `);
  return bud;
}

function optic(mesh, pool, far) {
  const m=mesh.material;
  m.uniforms.pool={value:pool};
  m.vertexShader='varying vec4 dish; uniform vec3 pool;\n'+m.vertexShader.replace('#include <project_vertex>',`
    vec2 uvDish=(p.xy-vec2(0.,n.w))/(growth.x==1.?1.016:.254);
    vec3 delta=pool-instanceMatrix[3].xyz;
    dish=vec4(uvDish,dot(normalize(delta),normalize(instanceMatrix[0].xyz)),growth.x);
    #include <project_vertex>
  `);
  m.fragmentShader='varying vec4 dish;\n'+m.fragmentShader.replace('#include <opaque_fragment>',`
    vec2 q=dish.xy;
    float r=length(q);
    float dust=fract(sin(dot(floor(q*70.),vec2(47.,5.)))*271.3);
    float bulb=exp(-54.*dot(q-vec2(dish.z*.58,.18),q-vec2(dish.z*.58,.18)));
    float crack=1.-smoothstep(.008,.026,abs(q.y+.37*q.x+.041*sin(q.x*15.)));
    float ring=exp(-46.*abs(r-.83));
    float wick=1.-smoothstep(.022,.065,abs(q.y)+max(0.,abs(q.x)-.28));
    float glow=shine.x*(.17+.83*abs(dish.z));
    outgoingLight=vec3(.018,.031,.045)*(.3+dust+ring*4.)+
      vec3(.014,.16,.92)*glow*(.12+ring+exp(-5.*r*r))+
      vec3(.97,.69,.33)*bulb*glow;
    outgoingLight*=1.-.87*wick-.11*crack;
    outgoingLight+=vec3(.13,.32,.56)*crack*glow;
    ${far?'outgoingLight *= .15 + 2.6*bulb;':''}
    #include <opaque_fragment>
  `);
}

function powder(root, lamps) {
  const g=new T.BufferGeometry(), pos=[];
  for(const l of lamps) for(let j=0;j<17;j++) pos.push(l.x,l.h,-l.y);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  const age={value:0};
  const mesh=new T.Points(g,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{age},
    vertexShader:`
      uniform float age;
      varying float light;
      void main(){
        float id=float(gl_VertexID);
        float t=max(0.,age-.32*fract(id*.317));
        vec3 p=position+vec3(sin(id*32.),cos(id*39.),sin(id*7.))*(.25+.72*t);
        p.y=max(.12,p.y-4.5*t*t);
        light=smoothstep(0.,.18,t)*(1.-smoothstep(.49,1.75,t));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp(42./gl_Position.w,1.,5.);
      }`,
    fragmentShader:`varying float light;
      void main(){gl_FragColor=vec4(.54,.57,.59,light*(1.-smoothstep(.1,.5,length(gl_PointCoord-.5))));}`
  }));
  mesh.frustumCulled=false;
  root.add(mesh);
  return t=>{
    age.value=t;
    mesh.visible=t>0 && t<2.1;
  };
}

export async function garden(scene, v, pool=new T.Vector3()) {
  const shed=powder(scene,v.lamps);
  const colony = await vugLamps(scene);
  optic(colony.batches[1],pool,false);
  optic(colony.batches[3],pool,true);
  const roots = colony.batches.map(rootInStone);
  const buds=budShell(colony.batches[0]);
  const pose = new T.Object3D();
  const variants = new Map([[210,1],[213,2],[222,3],[224,4],[232,5],[245,6],[259,7],[260,8],[269,9]]);
  const order = v.lamps.map(l => {
    const dx = l.x-VUG.x, dz = -l.y+VUG.y;
    const wall = l.id < 210;
    const reach = wall ? 1.025/Math.hypot(dx/VUG.a,dz/VUG.b)-1 : 0;
    const shape = variants.get(l.id) ?? (l.id>=280 ? 8 : l.neck===4 ? 4 : 0);
    const size = wall ? .88+.055*l.neck : variants.has(l.id) ? 1 :
      T.MathUtils.clamp(l.h/(shape===8 ? .72 : 1.4),.55,1.36);
    return { l,shape,size,wall,dx:dx*reach/size,dz:dz*reach/size,distance2:0 };
  });
  function update(camera,now=0) {
    shed(v.answer ? now-v.answer-8.6 : -1);
    colony.begin();
    for (const slot of order) {
      const l = slot.l;
      slot.distance2 = (l.x-camera.x)**2 + (l.h-camera.y)**2 + (l.y+camera.z)**2;
    }
    order.sort((a,b) => a.distance2-b.distance2);
    let near = 0, floorCount=0;
    for (const {l,shape,size,wall,dx,dz,distance2} of order) {
      if (-l.y < camera.z+2) continue;
      // The chase camera sits outside the near wall. Its lamps would
      // otherwise show their unlit backs at several times the pilot's size.
      if (wall && -l.y < -v.me.y-1) continue;
      const clearance=T.MathUtils.smoothstep(distance2,3.5**2,6.5**2);
      if (!clearance && !(v.copy && l.id===279)) continue;
      const bud=!wall && floorCount++<12;
      const far = !bud && (distance2>22**2 || near>=48);
      if (!far) near++;
      const angle = Math.PI/2+l.yaw, c = Math.cos(angle), s = Math.sin(angle);
      pose.position.set(l.x,wall ? l.h-1.4*size : -.08,-l.y);
      pose.rotation.set(0,angle,0);
      const fall=v.answer ? T.MathUtils.smoothstep(now-v.answer,8.6,9.52) : 0;
      pose.scale.setScalar(size*clearance*(1-.995*fall));
      pose.position.y-=fall*fall*(wall ? 3 : .3);
      pose.updateMatrix();
      const batch = far ? 2 : 0;
      const i = colony.batches[batch].count;
      if(!far) buds.setX(i,bud ? 1 : 0);
      for (let j=batch;j<batch+2;j++) roots[j].setXYZ(i,c*dx-s*dz,0,s*dx+c*dz);
      const away = Math.cos(l.yaw-Math.atan2(l.y-v.me.y,l.x-v.me.x));
      const pitch = (wall ? -.05-l.h*.024 : .06*(l.neck-2))-.58*dip(v.roll,l.id,now);
      if (v.copy && l.id===279) {
        const growth=T.MathUtils.smoothstep(now-v.copy,0,.96);
        pose.position.set(v.me.x,0,-v.me.y+2.8);
        pose.scale.setScalar(.001+growth);
        pose.rotation.set(.54*Math.sin(Math.PI*growth),Math.PI,0);
        pose.updateMatrix();
      }
      colony.put(l.id,pose.matrix,shape,far,l.lit*(.18+.82*Math.abs(Math.sin(l.id*17.3))),pitch+.74*l.lean*(away<0 ? -1 : 1));
    }
    for (const root of roots) root.needsUpdate = true;
    buds.needsUpdate=true;
    colony.end();
  }
  return {
    update,
    visible(show) {
      for (const mesh of colony.batches) mesh.visible = show && mesh.count > 0;
    },
    dispose:colony.dispose,
  };
}
