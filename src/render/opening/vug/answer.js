import * as T from 'three';
import { createCreature } from '../../alien/aboard.js';

const ease=T.MathUtils.smoothstep;

// Keep the bell's seats, random seeds and light profile. Only the paths
// change while the grains move from the edge of the glass into your hands.
export function answer(renderer) {
  const body=createCreature();
  const source=body.mesh.children.find(m=>m.geometry.attributes.seat);
  const film=new T.Group();
  const plane=new T.PlaneGeometry(2,2);
  const iris=new T.Mesh(plane,new T.ShaderMaterial({
    depthTest:false,depthWrite:false,transparent:true,
    uniforms:{time:{value:0},dotAt:{value:new T.Vector2()},size:{value:new T.Vector2()}},
    vertexShader:`varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
      varying vec2 st;
      uniform float time;
      uniform vec2 dotAt,size;
      void main(){
        vec2 p=(st-dotAt)*size;
        float d=length(p);
        float lid=1.-smoothstep(7.38,8.4,time);
        float shut=smoothstep(1.7,2.4,time);
        float black=smoothstep(0.,.4,shut-.58*(1.-min(1.,length(st-.5)*1.9)));
        float nick=step(.15,abs(atan(p.y,p.x)+.52));
        float core=(1.-smoothstep(3.,4.,d))*nick*step(2.39,time);
        gl_FragColor=vec4(vec3(.53,.87,1.)*core*(1.-.47*exp(-90.*pow(abs(time-5.2),2.))),black*lid);
      }`
  }));
  const u=iris.material.uniforms;
  const g=new T.InstancedBufferGeometry().copy(plane);
  const seeds=source.geometry.attributes.seed;
  const river=new T.InstancedBufferAttribute(new Float32Array(9000*4),4);
  for(let i=0;i<river.count;i++) river.copyAt(i,seeds,i%seeds.count);
  g.setAttribute('seed',river);
  const grains=new T.Mesh(g,new T.ShaderMaterial({
    depthTest:false,depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    uniforms:{...u,boat:{value:new T.Vector2()},lead:{value:new T.Vector2()}},
    fragmentShader:source.material.fragmentShader,
    vertexShader:`
      attribute vec4 seed;
      uniform vec2 size,boat,dotAt,lead;
      uniform float time;
      varying vec2 q;
      varying vec4 tint;
      varying float stretch;
      void main(){
        float i=float(gl_InstanceID);
        float a=2.39996*i;
        vec2 dir=vec2(cos(a),sin(a));
        float land=i<.5 ? 4. : 4.3+.9*sqrt(i/59.);
        float flight=smoothstep(land-.26,land,time);
        float shaken=smoothstep(.61,1.2,length(lead))*step(.79,seed.w);
        float radius=shaken*26.+13.+6.*seed.x+10.*smoothstep(5.18,5.49,time);
        vec2 rim=dotAt+dir*radius/size+lead*mix(-.07,.065,smoothstep(5.8,6.6,time));
        vec2 at=mix(.5+dir*.88,rim,flight);
        float run=clamp((time-7.-seed.z*.99)/.31,0.,1.);
        if(time>=7.){
          vec2 delta=boat-rim;
          vec2 crossway=vec2(delta.y,-delta.x);
          at=mix(rim,boat,run)+sin(run*3.14159)*crossway*(.32*seed.x-.08);
          dir=normalize(delta*size+vec2(.001));
        }
        float alpha=time<7. ? smoothstep(0.,.31,flight) : smoothstep(0.,.06,run)*(1.-smoothstep(.86,1.,run));
        stretch=mix(2.7,5.,step(7.,time));
        q=position.xy*vec2(stretch+2.1,2.1);
        vec2 off=(q.x*dir+q.y*vec2(-dir.y,dir.x))*(1.05+.53*seed.w);
        gl_Position=vec4(at*2.-1.+off*2./size,0.,1.);
        tint=vec4(mix(vec3(.045,.26,.95),vec3(.54,.92,1.),seed.y),alpha*(.34+.63*seed.x));
      }`
  }));
  iris.frustumCulled=grains.frustumCulled=false;
  grains.renderOrder=1;
  film.add(iris,grains);
  const trail=grains.material.uniforms, previous=new T.Vector2(), velocity=new T.Vector2(), point=new T.Vector3();
  function draw(camera,v,p,t,dt,x,y) {
    const w=innerWidth,h=innerHeight;
    u.size.value.set(w,h);
    u.time.value=t;
    u.dotAt.value.set(x/w,1-y/h);
    velocity.subVectors(u.dotAt.value,previous).multiplyScalar(1/Math.max(.008,dt)).clampLength(0,1.2);
    trail.lead.value.lerp(velocity,1-Math.exp(-dt*24));
    previous.copy(u.dotAt.value);
    point.set(p.x,1.2,p.z).project(camera);
    trail.boat.value.set(.5+.5*point.x,.5+.5*point.y);
    if(t<1.7) return;
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    if(t>=2.4 && t<7.38) renderer.clear();
    if(t<8.6){
      g.instanceCount=t<3.74 ? 0 : t<7 ? 60 : river.count;
      renderer.render(film,camera);
    }else{
      const open=ease(t,8.6,9.94)-.79*ease(t,10,10.87)+.79*ease(t,10.91,12.14);
      body.update({t,dt,hand:v.aim,hull:{x:p.x,y:-p.z,vx:0,vy:0},lines:[],
        span:.15+open*6.3,strength:open,thrust:v.up>0 ? 1 : 0},camera,w,h);
      renderer.render(body.mesh,camera);
    }
  }
  return {draw,dispose(){
    body.dispose();
    plane.dispose();
    g.dispose();
    grains.material.dispose();
    iris.material.dispose();
  }};
}
