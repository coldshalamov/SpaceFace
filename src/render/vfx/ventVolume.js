import { Data3DTexture, LinearFilter, RepeatWrapping } from 'three';

// One tileable 128 KiB turbulence lattice shared by the warm and live programs.
// Hardware interpolation lets the plume sample several scales along each ray.
let lattice;
export function ventLattice() {
  if (lattice) return lattice;
  const data = new Uint8Array(32 ** 3 * 4);
  let seed = 913781;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  lattice = new Data3DTexture(data, 32, 32, 32);
  lattice.name = 'SF_VentTurbulence';
  lattice.minFilter = lattice.magFilter = LinearFilter;
  lattice.wrapS = lattice.wrapT = lattice.wrapR = RepeatWrapping;
  lattice.needsUpdate = true;
  return lattice;
}

export const VENT_FRAGMENT = /* glsl */`
uniform highp sampler3D uVent;
varying vec3 vGas;
varying vec3 vEye;

// The closed hull bounds the work. In local coordinates x runs from the port
// to the tip, and yz spans a unit disc. Only its front faces integrate light.
vec4 ventLight(float time,float phase){
  vec3 ray=normalize(vGas-vEye);
  float slope=dot(ray.yz,ray.yz);
  float b=dot(ray.yz,vGas.yz);
  float disc=b*b+slope*(1.-dot(vGas.yz,vGas.yz));
  float side=(-b+sqrt(max(0.,disc)))/max(.000001,slope);
  float cap=(step(0.,ray.x)-vGas.x)/(abs(ray.x)<.00001?.00001:ray.x);
  float span=min(slope<.000001?2.:side,abs(ray.x)<.00001?2.:cap);
  vec3 delta=ray*max(0.,span)/12.;
  vec3 p=vGas+delta*.5;
  float depth=length(delta*vec3(4.,1.,1.));
  vec3 light=vec3(0.);
  float through=1.;
  vec3 tint=vTint.rgb;
  for(int i=0;i<12;i++){
    float x=p.x;
    float drift=x-time*.92;
    vec3 uv=vec3(drift*7.,p.yz*2.4)+phase;
    vec3 curl=texture(uVent,uv/32.).rgb-.5;
    vec3 q=uv+curl*.86;
    vec3 n=texture(uVent,(q*2.21+time*.35)/32.).rgb-.5;
    float grain=texture(uVent,(q*5.7+n)/32.).a-.5;
    vec2 centre=vec2(.16*x*x,.09*x*sin(10.*drift+phase));
    vec2 r=p.yz-centre+(.035+.54*x)*curl.yz;
    float turbulence=curl.x*.58+n.x*.32+grain*.16;
    float radius=.14+.80*x;
    float fuel=1.-length(r)/radius+(.72+1.76*x)*turbulence;
    float supply=smoothstep(vLocal.y-.05,vLocal.y+.05,x)
      *(1.-smoothstep(vLocal.x-.19,vLocal.x+.02,x-.15*turbulence));
    float fade=1.-smoothstep(.66,.98,x);
    float mass=smoothstep(.22,.39,fuel)*supply*fade;
    float heat=clamp(1.42*fuel+.34-1.55*x+.34*n.y,0.,1.);
    // Cool exhaust absorbs light. The brightest reaction lies inside the jet.
    float ember=smoothstep(.12,.78,heat);
    vec3 soot=mix(vec3(.018,.022,.032),vec3(.19,.16,.14),clamp(.48+.72*curl.y+.35*n.z,0.,1.));
    vec3 fire=tint*mix(tint,vec3(1.),heat)*ember*(.43+2.4*heat)
      +vec3(1.,.91,.74)*smoothstep(.78,1.,heat)*1.8;
    float opacity=1.-exp(-depth*mass*mix(2.9,8.,heat));
    light+=through*opacity*(soot+fire*uFlash);
    through*=1.-opacity;
    p+=delta;
  }
  float alpha=1.-through;
  return vec4(light/max(.001,alpha),alpha*vTint.a);
}
`;
