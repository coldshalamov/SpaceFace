// The VFX kit's particle look: stateless GPU particles, drawn by a ring family of the one
// particle pool (gpuParticlePool.createKitSparks).
//
// Every particle is written ONCE, when it is emitted: origin, velocity, birth, life, size and colour
// curves, a shape id and a blend mode. The vertex shader evaluates where it is now in closed form
// (drag, gravity-like field term, optional spiral about a field centre), so a live particle costs
// no CPU per frame and nothing is read back. Particles lie on the play plane and stretch along
// their own velocity, which is what a top-down camera reads as speed.
//
// One draw for everything: premultiplied blending (ONE, ONE_MINUS_SRC_ALPHA) carries additive
// energy (alpha 0, HDR colour that feeds the bloom) and alpha matter (dust, soot) in the same
// buffer. Dead slots collapse to a degenerate quad, so they cost vertices, never fragments.
import * as THREE from 'three';

export const SPARK_CAPACITY = 4096;
// Shapes (fragment profiles).
export const SPARK_SHAPE = Object.freeze({ STREAK: 0, GLOW: 1, GRAIN: 2, PUFF: 3, CHIP: 4 });
// Blend: 0 = additive light, 1 = alpha matter (premultiplied). Values between mix the two.
export const SPARK_ADD = 0;
export const SPARK_MATTER = 1;
// A sustained mark is submitted once per update. Its velocity × stretch is
// the full stroke in world space. Negative drag is reserved for this mode.
export const SPARK_HELD = -1;

export const SPARK_ATTRIBUTES = Object.freeze(['aA', 'aV', 'aS', 'aC0', 'aC1', 'aF']);
export const SPARK_STRIDE = SPARK_ATTRIBUTES.length * 4;

const VERTEX = /* glsl */`
attribute vec4 aA;  // origin xyz, birth
attribute vec4 aV;  // velocity xyz, life
attribute vec4 aS;  // size0, size1, drag, stretch
attribute vec4 aC0; // colour at birth (linear HDR), shape
attribute vec4 aC1; // colour at death, blend (0 additive .. 1 matter)
attribute vec4 aF;  // field centre xz, radial accel (+ inward), swirl (rad/s at the rim)
uniform float uTime;
uniform vec4 uPlayer; // xz and radius for the fragment shader, y is the held frame
varying vec2 vUv;
varying vec4 vColor;
varying float vShape;
varying float vLife;
varying float vSeed;
varying vec3 vWorldPos;

vec3 positionAt(float t){
  float k=aS.z;
  vec3 p=aA.xyz+aV.xyz*(k>1e-4?(1.0-exp(-k*t))/k:t);
  if(abs(aF.z)>1e-4||abs(aF.w)>1e-4){
    // Polar field term about (aF.x,aF.y): the radius falls by a(t^2)/2 (never through the centre),
    // and the angle advances faster as the particle falls inward, like matter in a drain.
    vec2 rel=p.xz-aF.xy;
    float r=length(rel);
    float r0=max(r,1e-3);
    float fall=0.5*aF.z*t*t;
    float r1=max(0.0,r0-fall);
    float ang=atan(rel.y,rel.x)+aF.w*t*(1.0+2.0*clamp(fall/r0,0.0,1.0));
    p.xz=aF.xy+vec2(cos(ang),sin(ang))*r1;
  }
  return p;
}

void main(){
  float age=uTime-aA.w;
  float life=max(aV.w,1e-3);
  float t=age/life;
  vLife=t;
  vShape=aC0.w;
  vSeed=fract(aA.w*13.37+aA.x*0.071+aA.z*0.113);
  bool held=aS.z<0.0;
  if(age<0.0||t>=1.0||(held&&aS.z!=uPlayer.y)){
    gl_Position=vec4(2.0,2.0,2.0,1.0);
    vColor=vec4(0.0);
    vUv=vec2(0.0);
    vWorldPos=vec3(0.0);
    return;
  }
  if(held){
    // A live warning already has a pose and intensity. Project its real axis,
    // then give it camera-facing width even when looking down the barrel.
    vec4 eye=modelViewMatrix*vec4(aA.xyz,1.0);
    vec3 stroke=mat3(modelViewMatrix)*(aV.xyz*aS.w);
    vec2 tangent=stroke.xy*eye.z-stroke.z*eye.xy;
    vec2 dir=dot(tangent,tangent)>1e-8?-normalize(tangent):vec2(1.0,0.0);
    eye.xyz+=stroke*(0.5*position.x);
    eye.xy+=(dir*position.x+vec2(-dir.y,dir.x)*position.y)*(0.5*aS.x);
    vUv=position.xy;
    vWorldPos=aA.xyz;
    vColor=vec4(aC0.rgb,aC1.w);
    gl_Position=projectionMatrix*eye;
    return;
  }
  vec3 p=positionAt(age);
  vec3 q=positionAt(max(0.0,age-0.034));
  vec2 d=p.xz-q.xz;
  float travel=length(d);
  float speed=travel/0.034;
  vec2 axis=speed>1e-3?d/travel:vec2(1.0,0.0);
  vec2 side=vec2(-axis.y,axis.x);
  float size=mix(aS.x,aS.y,t);
  float len=size+aS.w*speed;
  vec2 corner=position.xy;
  vec3 world=p+vec3(axis*corner.x*len*0.5+side*corner.y*size*0.5,0.0).xzy;
  world.y=p.y;
  vUv=corner;
  vWorldPos=world;
  // Colour over life; intensity cools with the square of remaining life for light, holds for matter.
  float cool=mix((1.0-t)*(1.0-t),1.0-t*t,aC1.w);
  float fadeIn=smoothstep(0.0,0.06,t);
  vColor=vec4(mix(aC0.rgb,aC1.rgb,t)*cool*fadeIn,aC1.w);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.0);
}`;

const FRAGMENT = /* glsl */`
uniform float uFlash;
uniform vec4 uPlayer; // scene-local player xz, held frame in y, protection radius in w (w <= 0 disables)
varying vec2 vUv;
varying vec4 vColor;
varying float vShape;
varying float vLife;
varying float vSeed;
varying vec3 vWorldPos;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){
  vec2 uv=vUv;
  float m=0.0;
  float core=0.0;
  bool isGlow=false;
  bool isPuff=false;
  if(vShape<0.5){
    // Streak: hot head at +x, tapering tail, gaussian across.
    float along=uv.x*0.5+0.5;
    float tail=pow(along,1.6)*(1.0-smoothstep(0.86,1.0,along));
    float across=exp(-uv.y*uv.y*5.0);
    m=tail*across;
    core=pow(across,6.0)*smoothstep(0.55,0.9,along);
  }else if(vShape<1.5){
    // Glow: tight hot core with a short falloff (never a broad halo).
    isGlow=true;
    float r2=dot(uv,uv);
    // exp(-9.5*r²) is already below the coverage cutoff beyond this radius.
    if(r2>0.582)discard;
    m=exp(-r2*9.5)*(1.0-smoothstep(0.65,1.0,sqrt(r2)));
    core=exp(-r2*44.0);
  }else if(vShape<2.5){
    // Grain: a small hard-edged mote.
    float r=length(uv);
    m=1.0-smoothstep(0.55,1.0,r);
    core=0.0;
  }else if(vShape<3.5){
    // Puff: a wispy soot/fire body that thins smoothly over life and never forms an opaque disc.
    isPuff=true;
    float r=length(uv);
    // The largest possible inward noise displacement is .25.
    if(r>=1.20)discard;
    float n=noise(uv*2.6+vSeed*17.0+vLife*0.9)*0.6+noise(uv*5.3-vSeed*9.0)*0.4;
    float ageFade=pow(max(0.0,1.0-vLife),1.35);
    m=(1.0 - smoothstep(0.22, 0.95, r+(n-0.5)*0.50))*ageFade;
  }else{
    // A flake sheared from a plate. The fracture stays with the particle.
    // Keep the cut ends inside the quad even on long, fast shards.
    float rake=(vSeed-.5)*.48;
    float crossCut=uv.y+uv.x*rake;
    float d=max(abs(uv.x)*1.08,abs(crossCut)*1.38+.32*abs(uv.x));
    d=max(d,.86*uv.x-.86*crossCut);
    m=1.0-smoothstep(.78,1.0,d);
    core=smoothstep(.30,.56,crossCut+.16*uv.x)*m;
  }
  if(m<0.004)discard;
  float matter=vColor.a;
  vec3 col=vColor.rgb*(m+core*1.15*(1.0-matter));
  // The additive core disappears on opaque debris. Give that material a
  // dark face and one exposed metal edge without raising flash energy.
  if(vShape>3.5)col*=mix(1.0,.72+.54*core,matter);
  float light=mix(uFlash,1.0,matter);
  col*=light;
  float alpha=isPuff?min(m*matter*0.44,0.34):m*matter;
  // Cap cloud/glow bloom so big hits stay punchy without blowing out into a white/gold sun.
  if(isPuff)col=min(col,vec3(2.3));
  else if(isGlow)col=min(col,vec3(3.8));
  // Keep the player ship's silhouette legible even inside a close-range blast.
  if(uPlayer.w>0.0&&(isPuff||isGlow)){
    float dPlayer=length(vWorldPos.xz-uPlayer.xz);
    float keepClear=mix(0.18,1.0,smoothstep(uPlayer.w*0.85,uPlayer.w*2.4,dPlayer));
    col*=keepClear;
    alpha*=keepClear;
  }
  gl_FragColor=vec4(col,alpha);
}`;

export function createSparkQuad() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

export function createSparkMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_Kit_SparkField',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { uTime: { value: 0 }, uFlash: { value: 1 }, uPlayer: { value: new THREE.Vector4(0, 0, 0, 0) } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/** A reusable emit record. Fill it and pass it to `emit`; nothing is allocated per particle. */
export function sparkSpec() {
  return {
    x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, birth: 0, life: 0.5,
    size0: 1, size1: 1, drag: 0, stretch: 0,
    r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1, shape: 0, blend: 0,
    cx: 0, cz: 0, accel: 0, swirl: 0,
  };
}
