import { ventLattice, VENT_FRAGMENT } from './ventVolume.js';
import { SweptSurfaceBatch, SURFACE_FLOATS } from '../forceLanguage/sweptSurfaceBatch.js';
import { FOLD_COVERAGE_GLSL, LIVING_MATERIAL_GLSL } from './livingMaterial.glsl.js';

// Short-lived answers share the same twelve-sided section as deployed fields.
// Spend the first and last half-step on the tight folds at the two sockets.
const ACTION_PATH = Float32Array.from({length:33}, (_, i) =>
  i === 1 ? 1/64 : i === 31 ? 63/64 : i/32);

export function createActionSurfaceBatch(scene, options) {
  return new SweptSurfaceBatch(scene, {...options, fieldVolume:true, pathSamples:ACTION_PATH});
}

export const ACTION_PRIMITIVES = Object.freeze({
  compression: 1, connection: 2, deposition: 3, pressure: 4, induction: 5, capture: 6,
});

// Committed-lane light shaft. The corridor's footprint stays the exact permitted angular width
// (that is the telegraph's contract), but the FILL is a thin axial spine plus a soft shoulder
// that has died by ~45% of the half-width — never a filled trapezoid. `t` is 0 at the muzzle and
// 1 at the contact end, `across` is -1..1 across the corridor. Pure; mirrors the shader's
// kind>6.5 branch so a headless test can prove the shaft's shape without a GPU.
export const LANE_SHAFT_SPINE_WIDTH = 0.14;
export const LANE_SHAFT_SHOULDER_WIDTH = 0.42;
export function committedLaneShaftProfile(t, across) {
  const along = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const a = Math.min(1, Math.abs(Number.isFinite(across) ? across : 0));
  const lengthFade = Math.pow(1 - along, 1.15);
  const spine = Math.exp(-Math.pow(a / LANE_SHAFT_SPINE_WIDTH, 2));
  const shoulder = Math.exp(-Math.pow(a / LANE_SHAFT_SHOULDER_WIDTH, 2)) * 0.34;
  const body = (spine * 0.30 + shoulder * 0.16) * lengthFade;
  const hot = (spine * 1.25 + shoulder * 0.55) * (0.24 + 0.76 * lengthFade);
  return { body, hot, lengthFade };
}

const BY_VERB = Object.freeze({ ignition: 'compression', vent: 'compression',
  transfer: 'connection', latch: 'connection', cut: 'connection',
  repair: 'deposition', grind: 'deposition', cool: 'deposition', harvest: 'deposition',
  fling: 'pressure', combo: 'pressure', shove: 'pressure',
  disrupt: 'induction', command: 'induction', prime: 'capture', arm: 'capture',
  catch: 'capture', capture: 'capture' });
export function actionPrimitiveForVerb(verb) { return BY_VERB[verb] || null; }
const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };

// These are different physical cross-sections on the existing pooled surface topology,
// not a second VFX renderer. Local coordinates also drive the analytic material, so no
// texture resolution or camera-facing sheet determines the effect's outline.
const VERTEX = /* glsl */`
attribute vec4 iOrigin; attribute vec4 iPath; attribute vec4 iShape;
attribute vec4 iTint; attribute vec4 iMotion; attribute vec4 iFinish;
attribute vec4 iLife; attribute vec4 iBehavior; attribute vec4 iPivot;
uniform float uTime; uniform float uMotion;
varying vec2 vUv; varying vec4 vTint; varying vec4 vAction;
varying vec3 vNormal; varying vec3 vWorld; varying vec2 vLocal;
varying float vConductor;
varying vec3 vGas; varying vec3 vEye;
const float PI=3.14159265359;
vec3 actionPoint(float t,float v){
  float kind=iPath.x,age=max(0.0,uTime-iLife.x)*uMotion;
  float phase=iShape.w,along=mix(iPath.y,iPath.z,t);
  float belly=pow(max(.0,sin(PI*t)),.55),width=iShape.x;
  float lift=iShape.y,bow=iPath.w;
  vec3 p=vec3(along,0.0,sin(PI*t)*bow);
  float curl=v*PI;
  if(kind<1.5){
    // Open exhaust throat becomes three rolling, unequal hot folds downstream.
    float section=v*2.48+.35*sin(t*5.0-age*2.4+phase);
    float spread=width*(.48+.52*sin(PI*t));
    p.z+=sin(section)*spread;
    p.y=(.56-cos(section))*lift+sin(PI*t)*lift*.28*sin(t*8.0-age*3.1+phase);
    p.z+=sin(t*6.2-age*2.7+phase)*bow*.28*belly;
  }else if(kind<2.5){
    // Two open rolled shoulders leave a real gap through a loaded connection.
    // Independent waves transport their folds; local charge parcels remain closed.
    float twist=.35*sin(t*7.0-age*2.2+phase);
    float taper=.18+.82*pow(max(0.0,sin(PI*t)),.35);
    if(abs(iShape.z)>.5){
      float section=v*2.12+twist;
      float load=.68+.32*(.5+.5*sin(t*12.0-age*3.4+phase));
      p.z+=iShape.z*width*(.60+.40*(1.0-cos(section)))*load*taper;
      p.y=sin(section)*lift*taper;
    }else{
      // A compressed leading edge with a long ion trail behind it.
      float parcel=.68*pow(t,1.25)*sqrt(max(0.,1.-smoothstep(.65,1.,t)));
      p.z+=cos(curl)*width*parcel;
      p.y=sin(curl)*lift*parcel;
    }
    p.z+=sin(t*11.0-age*3.3+phase)*width*.12*belly;
  }else if(kind<3.5){
    // A deposited lenticular patch has area and a raised wet/welded rim.
    // Its unequal boundary and vertical seam distinguish it from a flat decal.
    float edge=pow(max(0.0,sin(PI*t)),.38);
    p.z=v*width*edge*(.84+.12*sin(t*10.0+phase));
    p.y=lift*(1.0-v*v)*belly+lift*.14*sin(t*9.0+v*3.0-age*1.3+phase)*belly;
  }else if(kind<4.5){
    // Standing pressure wall: a bowed lip, folded skirt and vertical compression.
    float a=mix(iPath.y,iPath.z,t),r=iShape.z;
    float radial=r+v*width;
    p=vec3(cos(a)*radial,lift*(.72*pow(.5-.5*v,2.0)+.21*sin(v*PI)),sin(a)*radial);
    p.y+=lift*.18*sin(t*9.0-age*2.8+phase)*belly;
  }else if(kind<5.5){
    // Induction bridges are broad prismatic branches, with staggered kinks and
    // a flattened diamond section instead of a wire or lightning billboard.
    p.z+=bow*.34*sin(t*PI*3.0+phase)*belly;
    float taper=.06+.94*belly;
    p.z+=sign(cos(curl))*pow(abs(cos(curl)),.65)*width*taper;
    p.y=sign(sin(curl))*pow(abs(sin(curl)),.65)*lift*taper;
    p.y+=sin(t*8.0-age*3.0+phase)*lift*.20*belly;
  }else if(kind<6.5){
    if(iShape.z>1.5){
      // Retaining shoe with bevelled ends and inward-facing teeth.
      float tooth=smoothstep(.24,.40,abs(t-.5));
      float bevel=.58+.42*smoothstep(0.,.12,min(t,1.-t));
      p.z+=width*(cos(curl)*bevel+tooth*.82);
      p.y=lift*sin(curl)*bevel;
    }else{
    // Closed angular clamp members have a load-bearing back and bright teeth.
    p.z+=bow*(.5-.5*cos(t*PI));
    p.z+=sign(cos(curl))*pow(abs(cos(curl)),.38)*width;
    p.y=sign(sin(curl))*pow(abs(sin(curl)),.38)*lift;
    }
  }else{
    // A committed lane is a LIGHT SHAFT, not a filled plane. It still opens from a point source
    // to the exact permitted shot angles (the telegraph's whole job is that footprint), but the
    // cross-section is a thin spine with a soft shoulder instead of an opaque card lying on the
    // floor: width falls off radially and the reach fades with distance, so a 480-1200 WU
    // corridor can never blanket the arena or the ships fighting in it.
    p.z=v*width*t;
    p.y=.02;
  }
  // Pitch a shoulder, fold or recoil in the same local frame before yaw.
  // Flat records store an exact zero delta.
  p.xy+=mat2(iMotion.z,iMotion.w,-iMotion.w,iMotion.z)*p.xy;
  p.z+=iBehavior.z;
  float c=cos(iOrigin.w),s=sin(iOrigin.w);
  return iOrigin.xyz+vec3(c*p.x-s*p.z,p.y,c*p.z+s*p.x);
}
void main(){
  float t=position.x,v=position.y;
  vGas=vec3(0.);vEye=vec3(0.);
  if(iPath.x<1.5 && iShape.z>1.5){
    // Collapse the end rings to close the cylinder. The rest of the strip
    // only bounds the ray integral, never shades as a visible surface.
    float radius=(t==0.||t==1.)?0.:1.;
    vGas=vec3(clamp((t-1./64.)*64./62.,0.,1.),radius*sin(v*PI),radius*cos(v*PI));
    vec3 axis=vec3(cos(iOrigin.w),0.,sin(iOrigin.w));
    mat3 basis=mat3(axis*iPath.z,vec3(0.,iShape.x,0.),vec3(-axis.z,0.,axis.x)*iShape.x);
    vec3 local=iOrigin.xyz+basis*vGas;
    mat3 worldBasis=mat3(modelMatrix)*basis;
    vec3 eye=cameraPosition-(modelMatrix*vec4(iOrigin.xyz,1.)).xyz;
    vEye=(eye*worldBasis)/vec3(dot(worldBasis[0],worldBasis[0]),
      dot(worldBasis[1],worldBasis[1]),dot(worldBasis[2],worldBasis[2]));
    vAction=vec4(1.,max(0.,uTime-iLife.x)*uMotion,iShape.w,iMotion.y);
    vLocal=iFinish.xy;vTint=iTint;vConductor=iShape.z;
    vNormal=axis;vWorld=local;vUv=vec2(t,v);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(local,1.);
    return;
  }
  vec3 p=actionPoint(t,v);
  // Reuse the centre sample. At the far edges step inward and reverse
  // the difference so the normal keeps its orientation at both seams.
  float dt=t>.999?-.001:.001, dv=v>.998?-.002:.002;
  vec3 along=(actionPoint(t+dt,v)-p)*sign(dt);
  vec3 across=(actionPoint(t,v+dv)-p)*sign(dv);
  vNormal=normalize(mat3(modelMatrix)*(cross(across,along)+vec3(0.0,.000001,0.0)));
  vWorld=(modelMatrix*vec4(p,1.0)).xyz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
  vUv=vec2(t,v);vTint=iTint;
  vAction=vec4(iPath.x,max(0.0,uTime-iLife.x)*uMotion*iMotion.x,iShape.w,iMotion.y);
  // vLocal is material arrival and independent source cutoff, not shape scaling.
  vLocal=iFinish.xy;
  vConductor=iShape.z;
}`;

const FRAGMENT = /* glsl */`
uniform float uFlash;
varying vec2 vUv; varying vec4 vTint; varying vec4 vAction;
varying vec3 vNormal; varying vec3 vWorld; varying vec2 vLocal;
varying float vConductor;
float wave(float phase){return mix(.5,.5+.5*sin(phase),1.0-smoothstep(.8,3.14159,fwidth(phase)));}
${VENT_FRAGMENT}
${FOLD_COVERAGE_GLSL}
${LIVING_MATERIAL_GLSL}
float band(float offset,float width){
  return sfFoldCoverage(offset,width*.70);
}
// Recesses turn away from the light gradually. Keep the original soft
// profile here and on the aiming corridor's calibrated boundary.
float softBand(float offset,float width){
  float pixel=max(.001,fwidth(offset));
  float filtered=sqrt(width*width+pixel*pixel*.65);
  float d=offset/filtered;
  return exp(-d*d)*width/filtered;
}
void main(){
  float t=vUv.x,v=vUv.y,kind=vAction.x,time=vAction.y,phase=vAction.z;
  if(kind<1.5 && vConductor>1.5){
    if(!gl_FrontFacing)discard;
    gl_FragColor=ventLight(time,phase);
    if(gl_FragColor.a<.003)discard;
    #include <colorspace_fragment>
    return;
  }
  float flow=wave(t*14.0-time*5.1+phase+sin(v*3.0+t*5.0));
  float islands=wave(t*21.0-time*2.9+sin(v*6.0+phase)*1.4);
  float body=.16+.24*smoothstep(.25,.80,islands);
  float crest=band(v-.34-.16*sin(t*7.0-time*2.0+phase),.18)
    +.65*band(v+.52+.13*sin(t*10.0-time*1.6+phase),.13);
  float hot=crest*(.32+1.25*pow(flow,3.0));
  float dark=softBand(v+.04+.17*sin(t*9.0-time*2.8+phase),.22);
  float edge=1.0-smoothstep(.90,1.0,abs(v));
  // A committed lane is the one primitive that spans a whole firing corridor, so it is the one
  // that needs its own optical caps: the shared body limits are sized for an event the player
  // stands next to, not for a wedge that reaches 2000 WU past the bow.
  float coverageCap=0.44;
  float emissionGain=1.0;
  if(kind<1.5 && vConductor<-.5){
    // A burning hull feeds the underside of the fold. Keep a connected
    // amber root, split the tip into advected tongues and let soot show.
    float tongues=flow*.63+islands*.37;
    float supply=1.0-smoothstep(.18,.94,t+.50*(.5-tongues));
    float throat=band(v-.18*sin(t*6.0+phase),.26);
    edge*=1.0-smoothstep(.54,1.04,abs(v)+t*(.46-.35*tongues));
    hot=supply*(.22+throat*.74+crest*(.36+.92*flow));
    body=.09+.29*supply;
    dark=(1.0-supply)*.76;
  }else if(kind>1.5&&kind<2.5){
    bool shoulder=abs(vConductor)>.5;
    edge=shoulder?1.0-smoothstep(.82,1.0,abs(v)):1.0;
    body=shoulder?.04+.08*flow:.12+.15*flow;
    // Leave two thin conductors visible between packets. A concentrated
    // travelling parcel gives the eye a direction even at low bloom.
    float packet=wave(t*10.0-time*6.0+phase);
    packet*=packet; packet*=packet;
    float wire=band(v-.14*sin(t*7.0-time*2.0+phase),shoulder?.13:.20);
    hot=wire*(.73+.72*packet)+crest*(.12+.38*packet);
    dark=softBand(v-.15*sin(t*13.0-time*2.6+phase),.32);
    if(!shoulder){
      float head=softBand(t-.78-.06*cos(v*3.14159),.060);
      float stream=band(v-.35*sin(4.*t+phase),.16);
      body=.06+.15*t;
      hot=.08+t*(.19+.89*stream)+.78*head;
      dark=(1.-t)*.65;
    }
  }else if(kind>2.5&&kind<3.5){
    float front=sin(t*8.0+v*3.0+phase)+.45*sin(v*7.0-t*4.0-time*1.2);
    // A weld has a continuous cooling bed and one advancing white seam.
    float seam=v-.16*sin(t*9.0+phase);
    hot=band(seam,.12)*(.62+.88*flow)+band(front-.35,.13)*(.20+.50*flow);
    body=.18+.22*smoothstep(-.6,.6,front);dark=.23+.44*wave(t*10.0+v*5.0+phase);
    if(vConductor>1.5){
      // Molten metal pools against a broken edge. Only the seam stays live.
      vec3 slag=sfLivingFilm(vec2(t*6.,v*2.7),time*.55,phase);
      float weld=seam+.25*(slag.x-.5);
      edge*=1.-smoothstep(.36,.95,abs(v)+.43*(.5-slag.x));
      hot=band(weld,.11)*(.40+.60*flow)+slag.y*.45*slag.z;
      body=.14+.24*slag.x;
      dark=.65*(1.-slag.x);
    }else if(vConductor<-.5){
      // Cold adhesive catches a thin wet rim, with no travelling weld.
      float meniscus=band(abs(v)-.70,.10);
      body=.34+.18*islands;
      hot=.24+.75*meniscus;
      dark=.16+.21*islands;
    }
  }else if(kind>3.5&&kind<4.5){
    // +v is the outside of the pressure wall. Put the fast narrow
    // crest there and let the broken return current fall behind it.
    float lip=v-.66-.055*sin(t*12.0+phase);
    vec3 wake=sfLivingFilm(vec2(t*14.,v*1.6),time*.75,phase);
    hot=band(lip,.105)*(.88+.50*flow)+softBand(lip+.13,.29)*.34
      +wake.y*wake.z*.66*smoothstep(-.92,-.12,v)*(1.-smoothstep(.05,.58,v));
    body*=.25+.59*wake.x;dark=softBand(v-.23,.24);
  }else if(kind>4.5&&kind<5.5){
    edge=1.0;
    float knot=pow(wave(t*19.0-time*7.0+phase),5.0);
    vec3 arc=sfLivingFilm(vec2(t*8.,v*1.8),time*2.4,phase);
    float path=v-.44-.54*(arc.x-.5);
    hot=band(path,.085)*(1.26+.79*knot)+softBand(path,.31)*.31+arc.y*.21;
    body*=.21+.29*arc.z;dark=softBand(v,.30);
  }else if(kind>6.5){
    // Committed lane (the FLYBY "break the beam" corridor). The descriptor still carries the
    // TRUE permitted angles, and they stay readable as two hairline boundaries at |v| = 1.
    // Everything between them is a light shaft instead of a filled trapezoid: a thin axial
    // spine with a soft radial shoulder that dies inside the first fifth of the width, so the
    // 480-2000 WU corridor can never blanket the arena and the ships fighting inside it.
    float across=abs(v);
    float lengthFade=pow(max(0.0,1.0-t),1.15);
    float spine=exp(-pow(across/0.14,2.0));
    float shoulder=exp(-pow(across/0.42,2.0))*0.34;
    float rails=softBand(across-1.0,.030);
    edge=1.0;
    body=(spine*.30+shoulder*.16)*lengthFade;
    dark=0.0;
    hot=(spine*1.25+shoulder*.55+rails*1.15)*(0.24+0.76*lengthFade);
    coverageCap=0.30;
    emissionGain=0.42;
  }else if(kind>5.5 && vConductor>1.5){
    float jaw=abs(t-.5);
    float notch=band(jaw-.26,.028);
    float contact=band(v-.20,.105)+band(v+.20,.105);
    edge=1.;body=.44;
    dark=.75*notch+.38*(1.-contact);
    hot=(.19+.91*smoothstep(.26,.35,jaw))*contact+.29*notch;
    coverageCap=.68;
  }else if(kind>5.5){
    edge=1.0;body=.35;dark=.6;
    hot=(band(v-.72,.15)+band(v+.72,.15))*(.32+wave(t*18.0-time*3.0+phase));
  }
  // Slow advected heat crests ride the effect's own clock; uFlash gates the amplitude.
  float heatCrest=wave(t*6.5-time*1.9+phase*1.31+v*1.7);
  hot*=1.0+0.60*heatCrest*uFlash;
  float arrival=smoothstep(t-.055,t+.055,vLocal.x);
  float cutoff=smoothstep(vLocal.y-.06,vLocal.y+.06,t);
  float tip=max(.015,fwidth(t));
  float ends=smoothstep(0.0,tip,t)*(1.0-smoothstep(1.0-tip,1.0,t));
  float coverage=min(coverageCap,body+hot*.13)*(1.0-dark*.28);
  float alpha=edge*ends*arrival*cutoff*vTint.a*coverage;
  if(alpha<.003)discard;
  vec3 normal=normalize(vNormal);
  float light=.40+.60*abs(dot(normal,normalize(vec3(-.4,.8,.3))));
  float grazing=1.0-abs(dot(normal,normalize(cameraPosition-vWorld)));
  vec3 pigment=vTint.rgb*(.12+.15*flow)*(1.0-dark*.75)*light;
  // Optical coverage stays translucent; transported crests carry punchy HDR without whiting out ships.
  float core=pow(max(0.0,hot-.52),2.0);
  vec3 emission=vTint.rgb*hot*vAction.w*uFlash*(2.1+.40*grazing)*emissionGain
    +mix(vec3(1.0),vTint.rgb,.30)*core*1.0*vAction.w*uFlash*emissionGain;
  emission=min(emission,vec3(2.2));
  gl_FragColor=vec4(pigment+emission,alpha);
  #include <colorspace_fragment>
}`;

/** Reuses the surface pool, upload owner and particle owner supplied by ActionVfx.
 * render consumes a retained global-frame slot; it never reads/writes simulation. */
export class ActionPrimitiveComposer {
  constructor(batch, particles, toLocal = null) {
    this.batch=batch;this.particles=particles;this.toLocal=toLocal;this.local={x:0,z:0};
    this.d=new Float32Array(SURFACE_FLOATS);
    this.burst={kind:'current',x:0,y:1,z:0,dx:1,dz:0,pitchCos:1,pitchSin:0,radius:8,seed:0,count:5,life:.5,strength:1,deferUpload:true};
    (batch.material.uniforms??={}).uVent={value:ventLattice()};
    batch.material.name='SF_ActionPrimitiveMatter';
    batch.material.vertexShader=VERTEX;batch.material.fragmentShader=FRAGMENT;
    batch.material.needsUpdate=true;
  }
  // Surface and particle draws share a parent. A draining particle tail or
  // attached detail must keep that parent visible after the surfaces retire.
  endFrame(detailVisible = false) {
    this.batch.end();
    this.particles.publish();
    this.batch.mesh.visible = this.batch.count > 0 || this.particles.live > 0 || detailVisible;
  }
  // Public composing seam for other receipt owners. Same retained slot contract;
  // reading this alias creates no wrapper, rest array, or bound function per call.
  get piece(){return this._piece;}
  _piece(kind,x,z,angle,start,end,width,height,bow,side,reach,phase,opacity,arrival=1,cutoff=-.1,heat=1,
    y=this.slot.y,pitchCos=1,pitchSin=0){
    const d=this.d,s=this.slot,c=s.recipe.color;
    if(this.toLocal)this.toLocal(x,z,this.local);else{this.local.x=x;this.local.z=z;}
    d[0]=this.local.x;d[1]=y+1.1;d[2]=this.local.z;d[3]=angle;
    d[4]=kind;d[5]=start;d[6]=end;d[7]=bow;
    d[8]=width;d[9]=height;d[10]=reach;d[11]=phase+s.seed*TAU;
    d[12]=c.r;d[13]=c.g;d[14]=c.b;d[15]=opacity;
    // Store the difference from identity, leaving flat descriptors unchanged.
    d[16]=.78+s.seed*.44;d[17]=heat;d[18]=pitchCos-1;d[19]=pitchSin;
    d[20]=arrival;d[21]=cutoff;d[22]=d[23]=0;
    d[24]=s.born;d[25]=s.recipe.life;d[26]=-1;d[27]=1;
    d[28]=0;d[29]=0;d[30]=side;d[31]=0;
    d[32]=this.local.x;d[33]=this.local.z;d[34]=d[35]=0;
    this.batch.add(d);
  }
  _matter(s,age,reduced,kind,angle,reach,x=s.x,z=s.z,y=s.y,pitchCos=1,pitchSin=0){
    if(reduced||age<.045)return;
    const continuous=s.recipe.continuous;
    const period=continuous?.16:.19;
    const pulse=Math.floor(age/period);
    if(pulse<=s.particlePulse||(!continuous&&age>s.recipe.life*.58))return;
    s.particlePulse=pulse;
    const p=this.burst;
    if(this.toLocal)this.toLocal(x,z,this.local);else{this.local.x=x;this.local.z=z;}
    p.x=this.local.x;p.y=y+1.3;p.z=this.local.z;p.dx=Math.cos(angle);p.dz=Math.sin(angle);
    p.pitchCos=pitchCos;p.pitchSin=pitchSin;
    p.kind=kind;p.radius=reach;p.seed=s.seed+pulse*.381966;p.count=kind==='heat'?7:5;
    p.life=Math.min(.78,s.recipe.life*.86);p.strength=.84;p.age=Math.max(0,age-Math.max(.045,pulse*period));
    this.particles.emit(p);
  }
  renderCommittedLane(s, origin, flash=false) {
    const lane=s.committedLane;
    if(!lane)return;
    const x=s.x,z=s.z,y=s.y;
    this.slot=s;s.x=origin.x;s.z=origin.z;s.y=0;
    // The descriptor keeps the corridor's TRUE permitted angular width — that footprint is the
    // telegraph's contract (test/ai-committed-lane-vfx.test.mjs) and the shader draws its edge
    // rails there. What changed is the FILL: ActionPrimitiveComposer's lane branch paints a thin
    // axial spine with a soft shoulder inside that width instead of a filled trapezoid, so a
    // long committed pass reads as a light shaft, not a slab over the arena.
    this._piece(7,s.x,s.z,lane.bearing,0,lane.range,lane.range*Math.tan(lane.capRad),0,
      0,0,0,0,flash?.24:.32,1,-.1,.16);
    s.x=x;s.z=z;s.y=y;
  }
  render(s,now,reduced=false,flash=false){
    this.slot=s;
    const age=Math.max(0,now-s.born),life=s.recipe.life;
    const since=Math.max(0,now-(s.recipe.continuous?s.last:s.born));
    const progress=clamp(since/life),motion=reduced?.32:progress;
    const flowTime=reduced?.25:age;
    const attack=smooth(age/.06),cool=1-smooth((progress-.46)/.54);
    const alpha=attack*cool*(flash?.64:1);
    const r=clamp(s.radius,2.5,24),w=clamp(r*.30,1.3,5.4);
    const a=s.angle,seed=s.seed*TAU,verb=s.recipe.verb;
    const family=s.recipe.primitive||actionPrimitiveForVerb(verb);
    const cutoff=s.recipe.continuous?clamp((progress-.50)*2.2)-.1:clamp((progress-.62)*2.9)-.1;
    const feed=clamp(age/(.10+s.seed*.07));
    if(s.kind==='mining.cargo.full'){
      // Opposed doors stop against a solid crossbar on the miner. Nothing
      // crosses the bar, even on the last frame of the warning.
      const gap=reduced?0:1-smooth(age/.13);
      const axis=a+Math.PI/2,lip=r*.62;
      const x=s.x+Math.cos(a)*lip,z=s.z+Math.sin(a)*lip;
      for(let side=-1;side<=1;side+=2){
        const travel=side<0&&!reduced?1-smooth(age/.089):gap;
        const at=side*(w*.45+travel*w*1.15);
        this._piece(6,x,z,axis,at-w*.55,at+w*.55,w*.38,w*.46,-w*.44,0,0,
          seed+side,alpha,1,-.1,.85);
      }
      this._piece(3,x,z,axis,-w*1.24,w*1.24,w*.27,w*.30,0,0,0,seed,alpha*(1-gap),1,-.1,.98);
      return;
    }
    if(s.kind==='mining.heat.overheated'){
      // A hot tool stays seated. Scorched metal recedes from the tip back
      // to the mount without emitting a vent or claiming ore.
      const residual=1-smooth(progress);
      for(let side=-1;side<=1;side+=2){
        this._piece(3,s.x,s.z,a,r*.16,r*.95,w*.44,w*.38,side*w*.14,side*w*.63,0,
          seed+side,alpha*.85,1,-.1,.4+residual*.45);
        this._piece(5,s.x,s.z,a,r*.28,r*(reduced?.92:.62+.35*residual),w*.26,w*.29,
          side*w*.12,side*w*.66,0,seed+side,alpha*residual,1,-.1,.54+.90*residual);
      }
      return;
    }
    if(s.event==='optic:contact'){
      // The projectiles carry the long flight. Leave a thin hot caustic
      // where each child actually escaped; the family cap can yield fewer
      // than eight exits. Never invent a fan on a dead crystal or mirror.
      const flashGain=(flash?.51:1)*smooth(age/.022)*(1-smooth((progress-.13)/.87));
      if(s.splitRays>0){
        const width=clamp(r*.031,.14,.53),travel=reduced?.17:smooth(progress);
        for(let i=0;i<s.splitRays;i++){
          const reach=(i%2?1.66:2.0)+.76*travel;
          this._piece(2,s.x,s.z,TAU*i/s.splitRays,r*(.49+.65*travel),r*reach,
            width,width*.78,.045,0,0,seed+i,flashGain,.77+.23*travel,travel*.68-.15,2.24);
        }
      }else{
        const mirror=s.kind==='reflect',span=mirror?3.1:1.35;
        this._piece(5,s.x,s.z,a,-span,span,.21,.22,.055,0,0,seed,
          flashGain*(mirror?1:.68),1,cutoff,mirror?1.6:.78);
      }
      return;
    }
    if(s.event==='pickup:collected'){
      // The physical drop already flew the approach. Only show the last magnetic
      // pull into the hull. Tracking back to the spent drop would trail a cable
      // halfway across the arena behind a fast collector.
      const reach=clamp(r*.50,1.4,8),width=clamp(r*.019,.12,.25);
      const light=smooth(age/.025)*(1-smooth((progress-.46)/.53))*(flash?.48:1);
      const seat=reach*.79;
      this._piece(2,s.x,s.z,a,seat-width*2,seat+width*2,width*1.3,width,
        0,0,0,seed,light*(reduced?1:smooth((progress-.23)/.25)),1,-.1,1.35);
      if(reduced)return;
      for(let i=0;i<3;i++){
        const t=clamp((progress-.041*i*i)*(1.88-i*.16));
        if(t<=0||t>=1)continue;
        const head=seat*t*(.46+.54*t);
        const tail=head-reach*(.52-.09*i)*(1-t);
        const offset=(i===0?0:i===1?-1:1)*width*3.8*(1-t);
        this._piece(2,s.x,s.z,a,tail,head,width*(1-.19*i),width*.8,
          offset*.3,offset,0,seed+2.1*i,light*(1-t*t),1,-.1,1.32);
      }
      return;
    }
    if(s.event==='flight:sweptHull'){
      // A near scrape is a local glint, not a tool working the entire face.
      // Keep the leading cut seated. Hot filings run back along the tangent
      // and stretch out at unequal speeds before the next advisory can arrive.
      const span=clamp(r*.46,2.4,6.5),width=clamp(span*.056,.17,.34);
      const intensity=smooth(age/.025)*(1-smooth((progress-.32)/.65))*(flash?.52:1);
      this._piece(3,s.x,s.z,a,-span*.24,span*.24,width,width*.72,
        0,0,0,seed,intensity,1,-.1,1.18);
      if(reduced||s.kind!=='skid')return;
      for(let i=0;i<3;i++){
        const t=clamp((progress-i*.055)*1.14);
        const travel=span*(1-t*.43)*t*(1.52-i*.37);
        const length=span*(.56-i*.10)*(1-t*t);
        this._piece(3,s.x,s.z,a+(i-1)*(.16+s.seed*.09),travel,travel+length,
          width*(.58-.08*i),width*(.9+i*.4),0,0,0,seed+i*2.2,
          intensity*smooth(t/.16),1,-.1,1.5);
      }
      this._matter(s,age,false,'heat',a,span*1.25);
      return;
    }
    if((s.event==='ai:telegraph'&&s.kind==='engine_flare')||s.event==='ai:flee'){
      // Supplied parcels leave the drive separately. Cutting supply stops NEW
      // packets; the existing folds continue aft and erode at different ages.
      const fleeing=s.event==='ai:flee',supply=life*.56;
      this._piece(1,s.x,s.z,a,0,r*.46,w*.37,w*.39,w*.08,0,0,seed,
        alpha*.62,feed,cutoff,.65);
      for(let i=0;i<3;i++){
        const period=.25+i*.037,offset=i*.051;
        const born=Math.floor((Math.min(age,supply)-offset)/period)*period+offset;
        const packetAge=age-born,flight=reduced?.16:packetAge;
        const alive=born<0?0:(1-smooth((packetAge-.18)/.34));
        const heading=a+(i-1)*.075,travel=r*flight*(fleeing?4.1:3.0);
        this._piece(1,s.x+Math.cos(heading)*travel,s.z+Math.sin(heading)*travel,
          heading,0,r*(.49+i*.09),w*(.33+i*.04),w*(.38+i*.035),w*(i-1)*.21,
          (i-1)*w*.20,0,seed+i*2.4,alpha*alive*.72,1,clamp((packetAge-.12)*2.6)-.1,.78);
      }
      this._matter(s,age,reduced,'cone',a,r*1.7);return;
    }
    if(s.event==='ai:telegraph'&&s.kind==='weapon_charge'){
      // Unequal tributaries feed INTO the real weapon-side contact. A loaded
      // throat forms later; there is no identical branching sculpture above the ship.
      for(let i=0;i<3;i++){
        const delay=i===0?0:i===1?.068:.158;
        const charge=smooth((age-delay)/.22);
        const close=reduced?0:charge*.22;
        const heading=a+(i-1)*(.68-close),reach=r*(.66+i*.14-close),local=smooth((age-delay)/.15);
        const x=s.x+Math.cos(heading)*reach,z=s.z+Math.sin(heading)*reach;
        this._piece(5,x,z,heading+Math.PI,0,reach,w*.23,w*.32,(i-1)*w*.34,0,0,
          seed+i*1.7,alpha*local*(.60-.21*charge),clamp((age-delay)/.2),cutoff+i*.09,.88);
      }
      for(let side=-1;side<=1;side+=2)this._piece(6,s.x,s.z,a+Math.PI/2,
        -w*.55,w*.55,w*.21,w*.32,w*.09,side*w*.36,0,seed+side,
        alpha*smooth((age-.20)/.18)*.86,1,cutoff+.12,1.09);
      return;
    }
    if(s.event==='ai:formationBroken'){
      // Former connections break into departing stress fragments, not new arcs
      // that imply damage. Each fragment has its own delay, direction and cooling.
      for(let i=0;i<4;i++){
        const delay=i*.038,local=Math.max(0,flowTime-delay),heading=a+(i-1.5)*.77;
        const drift=r*(.16+(1-Math.exp(-local*(4.2+i)))*.95);
        const present=smooth((age-delay)/.045)*(1-smooth((age-delay-.22)/.40));
        this._piece(5,s.x+Math.cos(heading)*drift,s.z+Math.sin(heading)*drift,
          heading,0,r*(.32+i*.035),w*.22,w*.33,(i%2?1:-1)*w*.13,0,0,
          seed+i,alpha*present*.78,1,clamp((age-delay-.18)*2)-.1,.55);
      }
      return;
    }
    if(s.event==='player:scannedByPatrol'){
      // Three offset scans cross the measured roof once and leave it; no expanding
      // ring, static branching object, or inferred scanner-to-player ray.
      for(let i=0;i<3;i++){
        const delay=i*.13,scan=reduced?.5:clamp((age-delay)/.64);
        const present=smooth((age-delay)/.07)*(1-smooth((age-delay-.48)/.25));
        const along=(scan*2-1)*r;
        this._piece(i===1?3:5,s.x+Math.cos(a)*along,s.z+Math.sin(a)*along,a+Math.PI/2,
          -r*.62,r*(.66-i*.05),w*.20,w*.19,(i-1)*w*.18,0,0,seed+i*1.9,
          alpha*present*(i===1?.34:.70),1,-.1,.52);
      }
      return;
    }
    if(verb==='travel-guide'){
      // Three streaks run on down the heading: one off the bow, one past each shoulder.
      for(let i=-1;i<=1;i++){
        const run=reduced?.35:smooth((progress-.05*Math.abs(i))*1.15);
        const tail=r*((i?-.55:1.12)+1.5*run),reach=r*(i?1.05:1.35)*(1-.35*run);
        this._piece(2,s.x-Math.sin(a)*r*1.05*i,s.z+Math.cos(a)*r*1.05*i,a,tail,tail+reach,
          w*(i?.17:.22),w*(i?.15:.19),0,0,0,seed+i*2.1,alpha*(i?.62:.85),1,-.1,1.1);
      }
      return;
    }
    if(verb.startsWith('travel-')){
      // A drive sequence composes loaded capture rails, expelled compression folds and
      // transverse pressure. Every member clears the hull; no charge flash at its centre.
      const failed=verb==='travel-fail',blocked=verb==='travel-block';
      const release=verb==='travel-release',cooling=verb==='travel-cool';
      for(let side=-1;side<=1;side+=2){
        // A ship radius is a bounding sphere. Charge just outside the
        // beam of the hull, then vent from the same two shoulders.
        // A hostile interdiction still needs to surround the whole ship.
        const close = !blocked && (!failed || s.kind==='travel.jump.failed');
        const flank=r*((close?.61:1.08)+.051*Math.sin(seed+side));
        const x=s.x-Math.sin(a)*flank*side,z=s.z+Math.cos(a)*flank*side;
        const delay=side<0?0:.07,local=smooth((age-delay)/.14);
        const peel=reduced?0:smooth((progress-.48)/.45);
        if(s.kind==='travel.jump.failed'){
          // The charged rails unwind into their stern mounts. Interdiction
          // still pushes across the hull, and only a launch throws exhaust.
          const retract=reduced?.76:smooth((age-delay)/.44);
          const tip=r*(.82-1.27*retract);
          this._piece(6,x,z,a,-r*.75,tip,w*.32,w*.29,side*w*.26,0,0,
            seed+side,alpha*local,1,-.1,1.05-.69*retract);
          this._piece(3,x,z,a,tip-r*.19,tip,w*.46,w*.28,0,0,0,
            seed+side*2.2,alpha*local*(1-.62*retract),1,-.1,1.1-.6*retract);
        }else if(failed||blocked){
          this._piece(4,x,z,a+(side<0?Math.PI:0),-.72,.55,w*.8,w*1.1,0,0,
            r*(.35+(1-Math.exp(-Math.max(0,flowTime-delay)*4))*.9),seed+side,
            alpha*local,1,cutoff+side*.08,blocked?1.5:1.1);
          this._piece(1,x,z,a+side*1.35,0,r*1.35,w*.62,w*.74,w*side*.5,0,0,
            seed+side*2.2,alpha*local*.78,feed,cutoff+side*.10,.82);
        }else if(release){
          // Discharge down each charged rail. Hot exhaust passes the
          // drive, detaches and outlives the rail on that side.
          const shed=reduced?0:smooth((progress-.31-delay)/.59);
          const aft=r*(2.41+.37*side);
          this._piece(1,x,z,a+Math.PI,r*.36+aft*shed*.75,aft*(1+.42*shed),
            w*(.49-.34*shed),w*.36,-w*side*.55,-side*peel*w*.54,0,seed+side*2.1,
            alpha*local,feed,cutoff+side*.08,1.35-.61*shed);
          this._piece(5,x,z,a,-r*.84,r*.60,w*.14,w*.19,side*w*.24,0,0,
            seed+side,alpha*local*.60,feed,cutoff+.12,.9);
        }else{
          // Full-size seats energize in staggered patches. The later cross-flow only
          // appears once both sides have loaded; cooling sheds light rather than shrinking.
          this._piece(6,x,z,a,-r*.79,r*(.64+side*.08),w*.26,w*.22,side*w*.27,0,0,
            seed+side,alpha*local,feed,cutoff+side*.07,cooling?.26:1.05);
          const cross=smooth((age-.19-delay)/.18);
          this._piece(5,x,z,a+side*.09,-r*.53,r*(.73-side*.08),w*.12,w*.17,side*w*.26,
            -side*w*.43,0,seed+side*2.7,alpha*cross*(cooling?.3:.88),feed,cutoff+.16,1.2);
        }
      }
      if(release)this._matter(s,age,reduced,'cone',a+Math.PI,r*2.2,
        s.x-Math.cos(a)*r,s.z-Math.sin(a)*r);
      return;
    }
    if(family==='compression'){
      const vent=verb==='vent',length=r*(vent?3.4:1.65),axis=a;
      if(vent){
        this._piece(1,s.x,s.z,axis,0,length,length*.25,0,0,0,2,0,alpha,
          clamp(age/.32),cutoff,1);
        this._matter(s,age,reduced,'heat',axis,length);
        return;
      }
      const channelReach=[.82,.97,1.12];
      for(let i=0;i<3;i++){
        const delay=i*.035,local=clamp((age-delay)/.11);
        const peel=clamp((motion-.48-i*.06)/.45);
        const rake=(i-1)*.15+Math.sin(seed*3.1+i*2.7)*.07;
        this._piece(1,s.x,s.z,axis+rake,length*(.03+i*.03),length*channelReach[i],
          w*(1-i*.22),w*(.90-i*.17),w*(i-1)*.85,(i-1)*w*.65+peel*w*(i-1),0,i*2.1,
          alpha*smooth(local),local,cutoff+(i*.15),1.25-i*.12);
      }
      this._piece(4,s.x,s.z,axis+Math.PI,-.80,.80,w*.56,w*.75,0,0,w*.85,seed,alpha*.78,feed,cutoff,1.1);
      this._matter(s,age,reduced,'cone',axis,length);
    }else if(family==='connection'){
      const sy=s.sy??s.y,dx=s.x-s.sx,dy=s.y-sy,dz=s.z-s.sz;
      const run=Math.hypot(dx,dz),len=dy?Math.hypot(run,dy):run,axis=Math.atan2(dz,dx);
      if(len>.5&&s.hasSource){
        const pitchCos=run/len,pitchSin=dy/len;
        const width=clamp(Math.min(r*.24,len*.075),1.15,3.3);
        const cut=verb==='cut';
        // Unequal rolled shoulders remain loaded around an open centre; broad packets
        // cross that gap independently. The six-piece budget includes the end clamps.
        for(let side=-1;side<=1;side+=2)this._piece(2,s.sx,s.sz,axis,0,len,
          width,width*.68,width*.28,0,side,seed+side*1.8,alpha*(cut?.64:.82),
          clamp(feed-(side+1)*.065),(cut?clamp(progress*1.6)-.1:cutoff)+(side+1)*.035,.86,sy,pitchCos,pitchSin);
        for(let i=0;i<2;i++){
          const at=cut?(.17+i*.43)+motion*.16:(flowTime*(.52+s.seed*.15)+i*.49)%1;
          const from=clamp(at),to=Math.min(1,from+.23);
          const opacity=alpha*smooth(from/.08)*(1-smooth((from-.78)/.22));
          this._piece(2,s.sx,s.sz,axis,len*from,len*to,width*.82,width*.62,
            width*.45*Math.sin(i+seed+flowTime*2),cut?(i-1)*w*motion*1.5:0,0,i*2.2,
            opacity,feed,-.1,1.35,sy,pitchCos,pitchSin);
        }
        this._matter(s,age,reduced,'transfer',axis,len,s.sx,s.sz,sy,pitchCos,pitchSin);
      }
      // Local clamps close at the received end even without an inferred source.
      for(let side=-1;side<=1;side+=2)this._piece(6,s.x,s.z,a+Math.PI/2,-r*.36,r*.36,
        w*.48,w*.40,w*.30,side*w*(.88+(verb==='cut'?motion:1-feed)*.6),0,side,
        alpha,feed,cutoff,.8);
    }else if(family==='deposition'){
      const grind=verb==='grind',harvest=verb==='harvest',spent=verb==='cool';
      const axis=a+Math.PI/2;
      // Two adjoining deposits form a local surface patch, not four strokes around a hull.
      for(let i=0;i<2;i++){
        const delay=i*.075,fill=clamp((age-delay)/.22);
        this._piece(3,s.x,s.z,axis,-r*.58,r*.62,w*(1-i*.18),w*(.26+i*.20),0,
          (i-.5)*w*.76,verb==='repair'?2:0,i*2.8,alpha*(spent?.58:.91),spent?1:fill,cutoff+(i*.11),spent?.24:.8);
      }
      // The working seam crosses the deposited area; its cooling trail is separate.
      const scan=reduced?.44:grind||harvest||spent
        ? smooth((age-.018)/.31) : (.5+.5*Math.sin(flowTime*3.1+seed));
      this._piece(5,s.x,s.z,axis,-r*.5+scan*r*.35,r*.1+scan*r*.35,w*.43,w*.32,w*.42,
        (scan-.5)*w*.9,0,seed,alpha*(spent?.32:1),feed,cutoff,grind?1.6:1.05);
      // Grind throws two unequal filings along the cut. Yield draws
      // the same two pieces back into the seam. Only a strike or blast
      // should send a pressure front out into the flight lane.
      if(grind||harvest)for(let i=0;i<2;i++){
        const travel=reduced?.35:1-Math.exp(-motion*(3.2+i*.7));
        const end=r*(.23+(grind?travel:1-travel)*(i?.93:1.30));
        const size=grind?w*.14:w*.29;
        this._piece(3,s.x,s.z,axis+i*Math.PI+(i?.29:-.17),
          end-r*(grind?.47:.28),end,size,size*.72,0,0,0,
          i*2.7,alpha*.92,feed,cutoff,grind?1.55:1.10);
      }
      this._matter(s,age,reduced,grind?'heat':harvest?'repulsor':spent?'current':'repair',a,r*(harvest?2.4:1.25));
    }else if(family==='pressure'){
      // Separate bowed fronts cross different distances. No shared radial scale.
      for(let i=0;i<3;i++){
        const delay=i*.062,dt=Math.max(0,flowTime-delay),distance=r*(.28+(1-Math.exp(-dt*(4.5-i*.7)))*(1.8+i*.48));
        const admitted=smooth((age-delay)/.065),shed=clamp((progress-.48-i*.05)/.42);
        this._piece(4,s.x,s.z,a+(i-1)*.34,-.68+i*.09,.74-i*.08,
          w*(1-i*.15),w*(1.18-i*.18),0,0,distance,seed+i*2.4,alpha*admitted,1,shed*.95-.1,1.28-i*.18);
      }
      this._piece(1,s.x,s.z,a+Math.PI,0,r*1.15,w*.70,w*.50,w*.40,0,0,seed+2,
        alpha*.66,feed,cutoff,.72);
      this._matter(s,age,reduced,verb==='combo'?'heat':'cone',a,r*3.4);
    }else if(family==='induction'){
      // A main loaded bridge separates into three independently timed forks.
      const length=r*1.45,breakup=verb==='disrupt'?smooth((progress-.25)/.55):smooth((progress-.56)/.4);
      this._piece(5,s.x,s.z,a,-r*.45,length,w*.58,w*.48,w*.50,0,0,seed,
        alpha,feed,breakup*.8-.1,1.1);
      for(let i=0;i<3;i++){
        const at=.22+i*.23,side=i%2?-1:1;
        const x=s.x+Math.cos(a)*length*at,z=s.z+Math.sin(a)*length*at;
        const local=smooth((age-.045-i*.04)/.08);
        this._piece(5,x,z,a+side*(.56+i*.14),0,r*(.68+i*.19),w*(.53-i*.07),w*.40,
          side*w*.60,side*breakup*w,0,seed+i*1.91,alpha*local,1,breakup*(.85+i*.08)-.1,1.18);
      }
      this._piece(3,s.x,s.z,a,-w,w,w*.70,w*.36,0,0,0,seed+2,alpha*.68,feed,cutoff,.36);
      this._matter(s,age,reduced,'current',a,r*2.2);
    }else if(family==='capture'){
      const locked=verb==='arm'||verb==='prime',catching=verb==='catch';
      const seat=s.event==='cargo:caughtByNet'?Math.max(w,r*.64):w;
      // Opposed load-bearing hooks arrive separately, close and unload tangentially.
      for(let i=0;i<3;i++){
        const heading=a+(i-1)*(catching?.58:2.08),arrived=smooth((age-i*.045)/.16);
        const load=reduced?.65:1-arrived;
        const shear=reduced?0:smooth((progress-.57-i*.035)/.38);
        if(s.recipe.surfaceCapture){
          // The source-facing contact is on an opaque cargo face. All hooks and their
          // release shear stay outside its outward half-space, including their folds.
          const outward=seat*(.80+load*.60),tangent=(i-1)*seat*.90;
          const x=s.x+Math.cos(a)*outward-Math.sin(a)*tangent;
          const z=s.z+Math.sin(a)*outward+Math.cos(a)*tangent;
          this._piece(6,x,z,a+Math.PI/2,-seat*.72,seat*.62,seat*.42,seat*.44,-seat*.38,
            -shear*seat*(.6+i*.25),0,seed+i*1.7,alpha*arrived,1,cutoff+i*.065,.72);
        }else{
          const distance=r*(.56+load*.42),x=s.x+Math.cos(heading)*distance,z=s.z+Math.sin(heading)*distance;
          this._piece(6,x,z,heading+Math.PI/2,-r*.39,r*.39,w*.42,w*.40,-w*.28,
            shear*w*(i-1),2,seed+i*1.7,alpha*arrived,1,cutoff+i*.065,locked?.92:.72);
        }
      }
      // Light jumps between the three shoes only as they seat.
      const meet=smooth((age-.14)/.16);
      for(let i=0;i<2;i++){
        if(s.event==='survivorPod:resolved'&&catching){
          // Rescue confirms custody with an inward pulse after the hooks seat.
          this._piece(1,s.x,s.z,a+i*Math.PI,r*.78,0,w*.32,w*.25,0,0,0,
            seed+i*2,alpha*meet*.83,1,cutoff,.95);
        }else if(s.recipe.surfaceCapture)this._piece(1,s.x+Math.cos(a)*seat*.6,s.z+Math.sin(a)*seat*.6,
          a+(i?1:-1)*.42,seat*.12,seat*1.7,seat*.50,seat*.40,seat*.42*(i?1:-1),0,0,
          seed+i*2,alpha*meet*.83,1,cutoff,.95);
        else if(meet>0&&meet<1)this._piece(5,s.x,s.z,a+Math.PI/2+(i?1:-1)*1.05,
          -r*.30,r*.30,w*.18,w*.18,w*.12,-r*.35,0,seed+i*2,
          alpha*4*meet*(1-meet),1,-.1,.85);
      }
      this._matter(s,age,reduced,locked?'seed':'well',a,r*1.45);
    }
  }
}

/** Retain exactly the runtime action program during the existing renderer cook. */
export function createActionPrimitivePrecompileMesh(){
  const batch=createActionSurfaceBatch(null,{capacity:1,name:'SF_Precompile_ActionMatter'});
  const composer=new ActionPrimitiveComposer(batch,null);
  const slot={x:0,y:0,z:0,sx:0,sz:0,born:0,last:0,angle:0,radius:5,seed:.3,particlePulse:-1,
    recipe:{verb:'vent',primitive:'compression',life:1,continuous:false,color:{r:.8,g:.4,b:.1}}};
  batch.begin(.02);composer.render(slot,.02);batch.end();
  batch.mesh.userData.precompileRetainedPipeline='action-primitives';
  return batch.mesh;
}


// A short world-space polyline per admitted life. Retain distance-spaced knots
// plus the live head, so repeated pictures never crowd out a slow orbit.
export function createTransportTracks(capacity) {
  const slots = Array.from({ length: capacity }, () => ({
    id: null, n: 0, x: new Float64Array(14), z: new Float64Array(14),
  }));
  let stamp = 0;
  return {
    slots,
    begin(reset = false) {
      stamp++;
      if (reset) for (const t of slots) t.id = null;
    },
    sample(id, life, x, z, radius, vx, vz, center, reduced, emit) {
      if (id == null || !Number.isFinite(x) || !Number.isFinite(z)) return;
      let t, free;
      for (const slot of slots) {
        if (slot.id === id) { t = slot; break; }
        if (slot.id == null) free = slot;
      }
      t ||= free;
      if (!t || t.stamp === stamp) return;
      const r = Math.max(1, radius || 1);
      const gap = r + 1.5;
      const xs = t.x, zs = t.z;
      if (t.id !== id || t.life !== life || Math.hypot(x - xs[0], z - zs[0]) > 120 + r) {
        t.id = id; t.life = life; t.n = 0;
      }
      t.stamp = stamp;
      const speed = Math.hypot(vx, vz);
      const rx = center ? x - center.x : 0, rz = center ? z - center.z : 0;
      const radial = Math.hypot(rx, rz);
      const tangent = radial ? Math.abs(rx * vz - rz * vx) / radial : speed;
      const reach = gap + (reduced ? 10 : Math.min(58, 13 + tangent * 0.11 + radial * 0.13));
      if (!t.n || (t.n === 1 ? x !== xs[0] || z !== zs[0]
        : Math.hypot(xs[0] - xs[1], zs[0] - zs[1]) >= reach / 13)) {
        t.n = Math.min(xs.length, t.n + 1);
        xs.copyWithin(1, 0, t.n - 1); zs.copyWithin(1, 0, t.n - 1);
      }
      xs[0] = x; zs[0] = z;
      let arc = 0;
      for (let i = 1; i < t.n && arc < reach; i++) {
        const ax = xs[i - 1], az = zs[i - 1];
        const dx = xs[i] - ax, dz = zs[i] - az;
        const len = Math.hypot(dx, dz);
        if (!len) continue;
        const end = Math.min(1, (reach - arc) / len);
        let start = 0;
        // Clip the leading chord at the body, including curved approaches.
        if (Math.hypot(ax - x, az - z) < gap) {
          const dot = ((ax - x) * dx + (az - z) * dz) / len;
          start = (Math.sqrt(dot * dot + gap * gap - (ax - x) ** 2 - (az - z) ** 2) - dot) / len;
        }
        if (start < end && Math.hypot(ax + dx * end - x, az + dz * end - z) >= gap) {
          const fade = Math.max(0, Math.min(1, (reach - arc - start * len) / (reach - gap)));
          emit(ax + dx * start, az + dz * start, ax + dx * end, az + dz * end,
            (0.55 + Math.min(1.8, r * 0.08 + tangent * 0.003)) * fade, fade);
        }
        arc += len;
      }
    },
    end() {
      for (const t of slots) if (t.stamp !== stamp) { t.id = null; t.n = 0; }
    },
  };
}
