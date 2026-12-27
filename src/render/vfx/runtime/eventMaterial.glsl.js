/** Shared, closed-volume event grammar. Continuous designed contours only: no hash-noise art,
 * camera-facing cards, point sprites, untouched emissive primitives or per-event materials.
 * The four damage substances share one branch-light parameterization so the shader compiles
 * quickly on integrated GPUs while still producing distinct silhouettes and internal motion. */
export const EVENT_COMMON_GLSL = /* glsl */`
#ifndef SF_EVENT_COMMON_V1
#define SF_EVENT_COMMON_V1
const float SF_EVENT_PI=3.141592653589793;
const float SF_EVENT_TAU=6.283185307179586;
vec3 sfEventRotate(vec3 p,float angle){
  float c=cos(angle),s=sin(angle);
  return vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z);
}
vec3 sfEventFamilyColor(float kind,float seed){
  float mineral=step(kind,0.5);
  float armor=step(0.5,kind)*step(kind,1.5);
  float reactor=step(1.5,kind)*step(kind,2.5);
  float fuel=step(2.5,kind);
  vec3 stone=vec3(0.40,0.33,0.24);
  vec3 metal=vec3(0.38,0.46,0.55);
  vec3 plasma=mix(vec3(0.52,0.74,1.38),vec3(1.58,0.74,0.20),smoothstep(0.16,0.50,seed));
  vec3 flame=vec3(1.48,0.44,0.075);
  return stone*mineral+metal*armor+plasma*reactor+flame*fuel;
}
// Join the carrier's three sections at the same azimuth, including the seam
// at 2pi. The top and bottom of the compressed gas separate in a chase view.
vec3 sfEventPressureLocal(vec2 uv,vec2 section,float seed,float t,float diameter){
  float az=(section.x+uv.x)*(SF_EVENT_TAU/3.0);
  float turn=uv.y*SF_EVENT_TAU;
  float radius=diameter*0.5;
  float band=min(radius*0.35,3.0+0.62*sqrt(radius));
  float phase=seed*SF_EVENT_TAU;
  float surge=sin(az*5.0+phase-5.0*t)+0.42*sin(az*11.0-phase+7.0*t);
  float r=radius+band*(cos(turn)-0.30+0.17*surge);
  float y=band*(0.115*surge-0.22*sin(turn));
  return vec3(cos(az)*r,y,sin(az)*r);
}
// shape = (length, width, height). uv.x runs along the event axis; uv.y wraps the closed section.
vec3 sfEventLocal(float kind,vec2 uv,vec2 section,float seed,float t,vec3 shape){
  float u=uv.x,v=uv.y,angle=v*SF_EVENT_TAU,lobe=section.x,signedLobe=lobe-1.0;
  float character=sin(seed*17.13+lobe*4.73);
  float mineral=step(kind,0.5);
  float armor=step(0.5,kind)*step(kind,1.5);
  float reactor=step(1.5,kind)*step(kind,2.5);
  float fuel=step(2.5,kind);
  float hot=fuel+reactor;
  float radialPower=mix(mix(mix(0.46,0.62,armor),0.50,reactor),0.54,fuel);
  float envelope=pow(max(0.0,sin(u*SF_EVENT_PI)),radialPower);
  float facetAmount=mineral*0.36+armor*0.10;
  float facet=mix(1.0,1.0/max(max(abs(cos(angle)),abs(sin(angle))),0.72),facetAmount);
  float widthScale=mineral*0.70+armor*0.78+reactor*1.00+fuel*1.08;
  float heightScale=mineral*0.70+armor*1.15+reactor*1.00+fuel*0.95;
  float lengthScale=mineral*0.72+armor*0.92+reactor*1.04+fuel*1.12;
  float lobeSpread=mineral*0.12+armor*0.10+reactor*0.15+fuel*0.16;
  float rollScale=mineral*0.15+armor*0.55+reactor*1.35+fuel*1.10;
  float swirl=mineral*0.20+armor*0.38+reactor*0.42+fuel*0.50;
  float radius=shape.y*envelope*(0.42+0.58*(0.88+0.15*sin(u*9.0+seed+lobe)))*facet*widthScale;
  float roll=angle+rollScale*signedLobe+swirl*sin(u*5.0+seed-t*2.4+lobe);
  vec3 p=vec3(0.0);
  p.x=(u-0.5)*shape.x*lengthScale+signedLobe*shape.x*lobeSpread;
  p.y=cos(roll)*radius*(shape.z/max(shape.y,0.001))*heightScale;
  p.z=sin(roll)*radius;
  p.y+=signedLobe*shape.z*(armor*0.18+reactor*0.16+fuel*0.15+mineral*0.08);
  p.z+=signedLobe*shape.y*(armor*0.30+reactor*0.18+fuel*0.20+mineral*0.08);
  p.y+=sin(u*5.0+seed-t*1.8+lobe)*shape.z*(0.18*hot+0.08)*envelope;
  p.z+=cos(u*4.5-seed+t*1.5+lobe)*shape.y*(0.14*hot+0.05)*envelope;
  float twist=signedLobe*mix(0.20,1.05,hot);
  float ct=cos(twist),st=sin(twist);
  p.yz=vec2(ct*p.y-st*p.z,st*p.y+ct*p.z);
  p.xz+=vec2(sin(u*5.0+seed+lobe),cos(u*6.0-seed+lobe))*shape.y*0.10*envelope*(mineral+fuel);
  p.x+=signedLobe*t*t*shape.x*(mineral*0.14+reactor*0.10+fuel*0.12);
  p.y+=character*t*shape.z*0.18*mineral;
  return p;
}
#endif
`;

export const EVENT_VOLUME_GLSL = /* glsl */`${EVENT_COMMON_GLSL}
#ifndef SF_EVENT_VOLUME_V1
#define SF_EVENT_VOLUME_V1
float sfEventBand(float x,float width){
  float aa=max(fwidth(x),0.0015);
  return 1.0-smoothstep(max(0.0005,width-aa),width+aa,abs(x));
}
float sfPressureThread(float d,float halfWidth){
  float w=max(halfWidth,0.64*fwidth(d));
  return (1.0-smoothstep(0.0,w,abs(d)))*(halfWidth/w);
}
vec4 sfEventPressureSurface(vec2 uv,vec2 section,float seed,float t,vec3 pigment,float alpha){
  float az=(section.x+uv.x)*(SF_EVENT_TAU/3.0);
  float phase=seed*SF_EVENT_TAU;
  float pulse=sin(az*7.0+phase-7.0*t);
  float roll=sin(az*13.0-phase+5.0*t);
  // The leading filament stays continuous. The return current separates
  // from it as the front travels, then breaks up into scattered hot knots.
  float d=uv.y-0.30-0.065*roll;
  float crest=sfPressureThread(d,0.16);
  float wake=sfPressureThread(d+0.48+0.50*t+0.22*pulse,0.11);
  float fringe=sfPressureThread(d-0.26-0.12*pulse,0.086);
  float glow=1.0-smoothstep(0.0,0.55,abs(d));
  float knots=smoothstep(-0.62,0.86,pulse+0.55*roll);
  float line=crest+fringe*0.70*knots+wake*(0.20+0.64*knots);
  // The companion's cold wave opens like its lock. A dozen cuts drawn
  // through the return current share the pressure mesh. The physical front
  // still travels at the exact sweep speed, even as the glass breaks away.
  float glass=0.0;
  if(pigment.b>pigment.r*2.0){
    float cell=abs(fract(az*(12.0/SF_EVENT_TAU)+0.5+0.24*t)-0.5)*2.0;
    float bevel=abs(d+0.58+0.16*t)+cell*0.37;
    float cuts=sfPressureThread(bevel-0.36,0.078);
    float spark=sfPressureThread(abs(d+0.58)+0.43*(1.0-cell),0.14);
    glass=(cuts+spark)*(1.0-smoothstep(0.17,0.76,t));
    line+=glass*(0.58+0.70*knots);
  }
  float white=min(1.0,crest*(0.88+0.23*knots)*(1.0-t*0.43)+glass*0.48);
  vec3 light=mix(pigment,vec3(1.0,0.98,0.94),white);
  float rupture=smoothstep(-0.7,0.18,sin(3.0*az+phase)+0.4*roll+0.8-1.5*t);
  float strength=(0.22*glow+line*(0.66+0.24*knots))*mix(0.15,1.0,rupture);
  return vec4(light*(1.15+2.15*line),min(0.85,alpha*strength));
}
vec4 sfEventSurface(float kind,vec2 uv,vec2 section,float seed,float t,vec3 world,
    vec3 pigment,float alpha,float heat){
  if(kind>3.5)return sfEventPressureSurface(uv,section,seed,t,pigment,alpha);
  float u=uv.x,v=uv.y,lobe=section.x;
  float mineral=step(kind,0.5);
  float armor=step(0.5,kind)*step(kind,1.5);
  float reactor=step(1.5,kind)*step(kind,2.5);
  float fuel=step(2.5,kind);
  vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
  vec3 viewDir=normalize(cameraPosition-world);
  float facing=abs(dot(normal,viewDir));
  float key=0.30+0.70*abs(dot(normal,normalize(vec3(-0.45,0.82,0.31))));
  float rim=pow(1.0-facing,2.0);
  float end=pow(1.0-smoothstep(0.10,1.0,t),1.30);
  float axial=u*(7.0+2.0*fuel)-t*(2.4+1.6*fuel)+seed+lobe*2.1;
  float ridgeA=sfEventBand(v-(0.5+0.235*sin(axial)),mix(0.105,0.150,fuel));
  float ridgeB=sfEventBand(v-(0.5+0.235*sin(axial+2.35)),0.082);
  float ridge=max(ridgeA,ridgeB);
  float cavity=1.0-ridge;
  float fault=sfEventBand(u-(0.31+0.15*sin(v*6.0+seed+lobe)),mix(0.028,0.055,armor));
  // Punchy hot beat on impact, then fast cooling and smooth dissolve (no long white/black slab).
  float coolHeat=heat*pow(1.0-smoothstep(0.05,0.72,t),1.35);
  float tips=smoothstep(0.0,0.12,u)*(1.0-smoothstep(0.88,1.0,u));
  float radialFade=(1.0-smoothstep(0.24,1.0,abs(u-0.5)*2.0))*mix(1.0,0.70,abs(lobe-1.0));
  // A freshly split stone face is pale, not mud: the mineral body lifts toward its pigment
  // (fresh-cut interior) instead of sitting near-black, and the cleavage ridges catch a cool
  // pale key light that survives after the hot fault beat has cooled. The rock stays "cold"
  // per the mineral law — brightness here is structure, never an ignition tint.
  vec3 stone=mix(vec3(0.10,0.085,0.065),pigment*0.92,0.72)*mix(0.52,1.10,key);
  vec3 metal=pigment*vec3(0.14,0.19,0.25)*mix(0.42,1.05,key);
  vec3 chroma=pigment/max(0.45,max(pigment.r,max(pigment.g,pigment.b)));
  vec3 color=stone*(0.45+0.55*cavity)*mineral;
  color+=metal*(0.48+0.52*cavity)*armor;
  color+=pigment*(0.02+0.05*cavity)*reactor;
  color+=vec3(0.04,0.016,0.008)*fuel;
  color+=chroma*(ridge*1.42+cavity*0.03)*coolHeat*reactor;
  color+=pigment*(0.14+0.52*ridge)*coolHeat*1.35*fuel;
  color+=vec3(1.55,0.65,0.18)*(fault*0.85+ridge*0.12)*coolHeat*mineral;
  color+=vec3(1.24,1.12,0.92)*pow(ridge,3.0)*mineral*mix(0.38,0.88,key)*(0.35+0.65*(1.0-smoothstep(0.35,1.0,t)));
  color+=vec3(2.05,1.02,0.32)*(ridge*0.56+fault*0.34)*coolHeat*armor;
  color+=vec3(1.45,0.68,0.20)*ridge*coolHeat*fuel;
  color+=vec3(1.25,1.12,0.90)*pow(ridge,4.0)*coolHeat*(0.24*reactor+0.42*fuel+0.26*armor);
  color+=vec3(0.55,0.55,0.55)*pow(ridge,5.0)*coolHeat*0.18;
  color+=pigment*rim*0.08;
  color=min(color,vec3(2.6));
  float solidFade=mix(0.42,1.0,radialFade)*tips;
  // Mineral cleavage is solid matter, not a haze: a coherent body the eye can follow.
  float opacityWeight=mineral*(0.74+0.14*cavity)*solidFade
    +armor*(0.36+0.22*ridge)*solidFade
    +reactor*(0.04+0.32*ridge+0.02*cavity)*tips*radialFade
    +fuel*(0.08+0.34*ridge+0.03*cavity)*tips*radialFade;
  return vec4(color,min(0.56,clamp(alpha*end*opacityWeight,0.0,1.0)));
}
#endif
`;
