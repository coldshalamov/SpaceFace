// SparkField — the VFX kit's particle system: stateless GPU particles.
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
//
// Cost: one instanced draw through the last living slot. Upload only the slots written this
// frame (two update ranges at most). Fragment cost is the live particles' area only.
import * as THREE from 'three';
import { VFX_BUDGET } from '../vfxBudget.js';

export const SPARK_CAPACITY = 4096;
// Shapes (fragment profiles).
export const SPARK_SHAPE = Object.freeze({ STREAK: 0, GLOW: 1, GRAIN: 2, PUFF: 3, CHIP: 4 });
// Blend: 0 = additive light, 1 = alpha matter (premultiplied). Values between mix the two.
export const SPARK_ADD = 0;
export const SPARK_MATTER = 1;
// A sustained mark is submitted once per update. Its velocity × stretch is
// the full stroke in world space. Negative drag is reserved for this mode.
export const SPARK_HELD = -1;

const NAMES = ['aA', 'aV', 'aS', 'aC0', 'aC1', 'aF'];
const STRIDE = NAMES.length * 4;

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
  float speed=length(d)/0.034;
  vec2 axis=speed>1e-3?d/max(length(d),1e-5):vec2(1.0,0.0);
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
uniform vec4 uPlayer; // scene-local player xz, held frame in y, protection radius in w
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
    float n=noise(uv*2.6+vSeed*17.0+vLife*0.9)*0.6+noise(uv*5.3-vSeed*9.0)*0.4;
    float ageFade=pow(max(0.0,1.0-vLife),1.35);
    m=(1.0 - smoothstep(0.22, 0.95, r+(n-0.5)*0.50))*ageFade;
  }else{
    // Chip: an angular fragment (diamond) with a bright edge.
    float d=abs(uv.x)*0.8+abs(uv.y);
    m=1.0-smoothstep(0.82,1.0,d);
    core=smoothstep(0.6,0.95,d)*m;
  }
  if(m<0.004)discard;
  float matter=vColor.a;
  vec3 col=vColor.rgb*(m+core*1.15*(1.0-matter));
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

function quad() {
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

export class SparkField {
  constructor(scene, { capacity = SPARK_CAPACITY, name = 'SF_Kit_SparkField' } = {}) {
    this.capacity = capacity;
    this.geometry = quad();
    // A birth writes all six vec4s together. Keep one record per particle,
    // with at most a tail and head span outstanding across the ring seam.
    this.stream = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
    this.stream.setUsage(THREE.DynamicDrawUsage);
    this.attrs = NAMES.map((name, i) => {
      const view = new THREE.InterleavedBufferAttribute(this.stream, 4, i * 4);
      this.geometry.setAttribute(name, view);
      return view;
    });
    this.tail = { start: 0, count: 0 };
    this.head = { start: 0, count: 0 };
    this.stream.onUpload(() => {
      this.stream.clearUpdateRanges();
      this.tail.count = this.head.count = 0;
    });
    // Every slot starts dead (birth far in the future never happens: life 0 makes t >= 1).
    this.material = createSparkMaterial();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.geometry.instanceCount = 0;
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 18;
    this.mesh.visible = false;
    this.cursor = 0;
    this.highWater = 0;
    this.liveUntil = -1;
    this.time = 0;
    this.dirty = false;
    this.emitted = 0;
    this.drawEnd = 0;
    this.drawLimit = capacity;
    this.drawTime = 0;
    this._heldFrame = -1;
    this._budgetActive = false;
    this._framePuffs = 0;
    this._frameGlows = 0;
    this.budgetDropped = 0;
    if (scene && typeof scene.add === 'function') scene.add(this.mesh);
  }

  /** Integrated-GPU / low-preset particle/overdraw budget (fixed per preset). */
  setBudgetActive(active) {
    this._budgetActive = !!active;
  }

  /** Write one particle. Returns the slot index, or -1 if dropped by the frame overdraw budget. */
  emit(p) {
    let size0 = p.size0;
    let size1 = p.size1;
    let ringCap = this.capacity;
    if (this._budgetActive) {
      ringCap = Math.min(this.capacity, VFX_BUDGET.sparkMaxInstances);
      if (p.shape === SPARK_SHAPE.PUFF) {
        if (this._framePuffs >= VFX_BUDGET.sparkMaxPuffsPerFrame) {
          this.budgetDropped++;
          return -1;
        }
        this._framePuffs++;
        if (size0 > VFX_BUDGET.sparkMaxPuffScale) size0 = VFX_BUDGET.sparkMaxPuffScale;
        if (size1 > VFX_BUDGET.sparkMaxPuffScale) size1 = VFX_BUDGET.sparkMaxPuffScale;
      } else if (p.shape === SPARK_SHAPE.GLOW) {
        if (this._frameGlows >= VFX_BUDGET.sparkMaxGlowsPerFrame) {
          this.budgetDropped++;
          return -1;
        }
        this._frameGlows++;
        if (size0 > VFX_BUDGET.sparkMaxGlowScale) size0 = VFX_BUDGET.sparkMaxGlowScale;
        if (size1 > VFX_BUDGET.sparkMaxGlowScale) size1 = VFX_BUDGET.sparkMaxGlowScale;
      }
    }
    const i = this.cursor % ringCap;
    this.cursor = (i + 1) % ringCap;
    if (i + 1 > this.highWater) this.highWater = i + 1;
    const attrs = this.attrs;
    attrs[0].setXYZW(i, p.x, p.y, p.z, p.birth);
    attrs[1].setXYZW(i, p.vx, p.vy, p.vz, p.life);
    attrs[2].setXYZW(i, size0, size1, p.drag === SPARK_HELD ? this._heldFrame : p.drag, p.stretch);
    attrs[3].setXYZW(i, p.r0, p.g0, p.b0, p.shape);
    attrs[4].setXYZW(i, p.r1, p.g1, p.b1, p.blend);
    attrs[5].setXYZW(i, p.cx, p.cz, p.accel, p.swirl);
    const start = i * STRIDE;
    if (!this.tail.count) this.tail.start = start;
    if (start < this.tail.start) this.head.count = Math.max(this.head.count, start + STRIDE);
    else this.tail.count = Math.max(this.tail.count, start + STRIDE - this.tail.start);
    this.dirty = true;
    const end = p.birth + p.life;
    if (i >= this.drawEnd) this.drawEnd = i + 1;
    if (end > this.liveUntil) this.liveUntil = end;
    this.emitted++;
    return i;
  }

  /** Upload what was written this frame and advance the clock. */
  update(time, { reducedFlash = false, budgetActive = null } = {}) {
    this.time = time;
    this._framePuffs = 0;
    this._frameGlows = 0;
    if (typeof budgetActive === 'boolean') this._budgetActive = budgetActive;
    this.material.uniforms.uTime.value = time;
    // A frame can repeat the same simulation clock (pause, high refresh, hit
    // stop). Use an exactly representable float32 stamp so old poses go dark.
    const frame = this._heldFrame;
    this.material.uniforms.uPlayer.value.y = frame;
    this._heldFrame = frame <= -16777216 ? -1 : frame - 1;
    this.material.uniforms.uFlash.value = reducedFlash ? 0.55 : 1;
    if (this.dirty) this._publish();
    // Once the ring wraps, its historical high water can stay at 4096 for a
    // whole fight. Retire dead tails on every tier, without repacking or
    // changing slot order. A rewind or a raised cap can reveal older records.
    const limit = this._budgetActive ? Math.min(this.capacity, VFX_BUDGET.sparkMaxInstances) : this.capacity;
    const now = Math.fround(time);
    if (limit > this.drawLimit || now < this.drawTime) this.drawEnd = this.highWater;
    this.drawLimit = limit;
    this.drawTime = now;
    let drawCount = time < this.liveUntil ? Math.min(limit, this.drawEnd) : 0;
    const data = this.stream.array;
    while (drawCount) {
      const start = (drawCount - 1) * STRIDE;
      // Use the shader's float32 birth, life floor and clock. A future
      // birth must remain in the draw even though it is invisible today.
      const age = Math.fround(now - data[start + 3]);
      const drag = data[start + 10];
      if ((drag >= 0 || drag === frame) && age < Math.max(Math.fround(1e-3), data[start + 7])) break;
      drawCount--;
    }
    this.geometry.instanceCount = this.drawEnd = drawCount;
    this.mesh.visible = drawCount > 0;
    return drawCount > 0;
  }

  /** Track the player hull in scene-local XZ so close blasts keep the ship silhouette clear. */
  setPlayer(x, z, radius) {
    const u = this.material.uniforms.uPlayer.value;
    if (Number.isFinite(x) && Number.isFinite(z) && radius > 0) u.set(x, u.y, z, radius);
    else u.set(0, u.y, 0, 0);
  }

  _publish() {
    const ranges = this.stream.updateRanges;
    ranges[0] = this.tail;
    if (this.head.count) ranges[1] = this.head;
    else ranges.length = 1;
    this.stream.needsUpdate = true;
    this.dirty = false;
  }

  /** Floating-origin rebase: shift every origin and field centre. */
  reproject(dx, dz) {
    if ((!dx && !dz) || !this.highWater) return;
    const data = this.stream.array;
    for (let i = 0; i < this.highWater * STRIDE; i += STRIDE) {
      data[i] += dx; data[i + 2] += dz;
      data[i + 20] += dx; data[i + 21] += dz;
    }
    this.tail.start = this.head.count = 0;
    this.tail.count = this.highWater * STRIDE;
    this._publish();
  }

  liveEstimate() {
    // Particles are written in birth order, so an upper bound is enough for budgets.
    return this.time < this.liveUntil ? Math.min(this.highWater, this.emitted) : 0;
  }

  clear() {
    this.cursor = 0;
    this.highWater = 0;
    this.liveUntil = -1;
    // The visible prefix now starts empty and every future slot is replaced in full.
    this.dirty = false;
    this.head.count = this.tail.count = 0;
    this.stream.clearUpdateRanges();
    this.drawEnd = 0;
    this._framePuffs = 0;
    this._frameGlows = 0;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
