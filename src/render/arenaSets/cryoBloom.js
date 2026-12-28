// A single animal in the port breach. The empty moult on the other side
// still has a few luminous nerve endings. Both are part of the opaque hull.
import { Vector3 } from 'three';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';

const TAU = 2 * Math.PI;
const saturate = x => Math.max(0, Math.min(1, x));

// The lens sees the actual lamp in the aisle. The aperture closes quickly.
// The signal down the fronds keeps moving after the beam has swept past.
export function attend(signal, lamp, root, socket, dt, reduced) {
  let exposure = 0, track = 0, lift = 0;
  if (lamp?.intensity > 0) {
    const p = lamp.position, aim = lamp.target.position;
    const x = p.x - root.x - socket.x, y = p.y - root.y - socket.y, z = p.z - root.z - socket.z;
    if (z>0 && z<225 && Math.abs(x)<175) {
      const dx = p.x-aim.x, dy = p.y-aim.y, dz = p.z-aim.z;
      const along = x*dx + y*dy + z*dz;
      if (along>0) {
        // Measure the miss in the lamp plane. Let a glancing pass over
        // the 26-unit iris wake it, but never a pass above the breach.
        const distance2 = x*x + y*y + z*z;
        const distance = Math.sqrt(distance2);
        const depth = along / Math.sqrt(dx*dx + dy*dy + dz*dz);
        const miss = Math.sqrt(Math.max(0, distance2-depth*depth));
        const coverage = saturate((.34*depth + 10 - miss) / (.22*depth + 6));
        exposure = coverage*coverage*(3-2*coverage) * saturate((255-distance)/100)
          * saturate(lamp.intensity / LOOK_HEADLIGHT.intensity);
        track = exposure * .31 * x / distance;
        lift = exposure * .23 * y / distance;
      }
    }
  }
  if (reduced) {
    signal.set(exposure*.38, 0, exposure*.38, 0);
    return;
  }
  const response = 1-Math.exp(-dt*(exposure>signal.x ? 10 : 2.4));
  signal.x += (exposure-signal.x) * response;
  const follow = 1-Math.exp(-dt*6);
  signal.y += (track-signal.y) * follow;
  signal.w += (lift-signal.w) * follow;
  signal.z += (signal.x-signal.z) * (1-Math.exp(-dt*2.2));
}

// Positions are measured from the edge of the flight channel. Positive
// depth goes into the torn wall. Only the fallen fronds cross the sill.
export function growColony(steel, x, side, opening, deck) {
  const live = side < 0;
  const t = new Vector3(), axis = new Vector3(), up = new Vector3();
  const y = 5;
  const socket = new Vector3(x, y, side*opening);
  const { sin, cos } = Math;
  const add = (a,b,d, u,v, seed,kind) => steel.vertex(x-side*a,b,side*(opening+d),u,v,seed,kind,0);
  // Sweep a taper on a faceted diamond or a rounded root. Split the
  // seam, so the bright striation runs along the keel, never across it.
  function horn(path, seed, segments=5, thickness=.82) {
    const start = steel.offset, stride = segments+1;
    for (let i=0; i<path.length; ++i) {
      const [a,b,d,w] = path[i];
      const l=path[Math.max(0,i-1)], r=path[Math.min(i+1,path.length-1)];
      t.set(-side*(r[0]-l[0]), r[1]-l[1], side*(r[2]-l[2])).normalize();
      axis.set(-t.y,t.x,0).normalize();
      up.crossVectors(t,axis);
      for (let j=0; j<=segments; ++j) {
        const k = j/segments;
        const phase=k*TAU + .76*sin(seed*6 + i*.91);
        const h=w*sin(phase), f=w*cos(phase)*thickness;
        // Keep a hard seam on the underside.
        const wx=axis.x*h + up.x*f;
        const wy=axis.y*h + up.y*f;
        const wz=up.z*f;
        add(a-side*wx,b+wy,d+side*wz,i/(path.length-1),k,seed,-6.5);
        if (j && i) {
          const q=start+stride*(i-1)+j-1;
          steel.index.push(q,q+stride,q+1,q+1,q+stride,q+stride+1);
        }
      }
    }
  }
  // A wet, convex window nested below two rows of recurved teeth.
  if (live) {
    const rings = [[.22,.14],[.50,.92],[.71,1.96],[.86,3.38],[.95,5.08],[1,7.9],[1.12,12.9]];
    const start = steel.offset, seg = 40;
    add(0,y,.03,.5,.5,1,-7.5);
    for (let i=0; i<rings.length; ++i) {
      const [r,depth]=rings[i];
      for (let j=0; j<seg; ++j) {
        const a=j*TAU/seg, u=cos(a)*r, v=sin(a)*r;
        add(u*14.75,y+v*13,depth,.5+.44*u,.5+.44*v,1,-7.5);
        const q=start+1+i*seg+j, b=q+(j+1===seg ? 1-seg : 1);
        if (i) steel.index.push(q-seg,q,b,b,b-seg,q-seg);
        else steel.index.push(start,q,b);
      }
    }
  }
  // Vestigial lenses, grown in the gaps between the lower fangs.
  if (live) {
    for (const [a,b,r] of [[-7,-10,2.4],[-11,-9.5,1.2],[-5,-13.2,1.1],[3,-11.2,1.5],[10,-8.1,2.1],[20,5,1.5]]) {
      const head=steel.offset;
      add(a,b,.10,.5,.5,.25,-7.5);
      for(let i=0;i<3;i++) for(let j=0;j<12;j++) {
        const u=cos(TAU*j/12), v=sin(TAU*j/12), k=i===0 ? .74 : i===1 ? 1 : 1.3;
        add(a+r*u*k,b+r*v*k,.1+r*(i===0 ? .29 : i===1 ? .8 : 2),.5+.37*u*k,.5+.37*v*k,.25,-7.5);
        const q=head+1+i*12+j, end=j===11 ? q-11 : q+1;
        if(i) steel.index.push(q-12,q,end,end,end-12,q-12);
        else steel.index.push(head,q,end);
      }
    }
  }
  // Curl toward the light at the root, splay out into the girders.
  const teeth = live ? 24 : 15;
  for (let j=0; j<teeth; j++) {
    if (!live && (j===3 || j===4 || j===9 || j===10)) continue;
    const w=sin(j*5.13+side), a=j*TAU/teeth+.063*w, long=(j%3===0);
    const twist=(live ? .18 : -.2)+.22*w;
    const rad = (r,da,d,width) => [r*cos(a+da),y+r*.87*sin(a+da),d,width];
    const reach = (long ? 38 : 28)+w*4;
    horn([
      rad(13.8,.38,13,4.2), rad(13.5,.16,6.5,3.5), rad(16.5,.02,3.7,2.95),
      rad(19,0,2.72,2.24), rad(23.5,twist*.45,2.7,1.32),
      rad(reach,-twist*.56,6.5,.038),
    ],w*.5+.5,6);
    if (long || j%4===2) {
      horn([rad(16,.03,4,1.65),rad(17,-.18,2.35,1.5),rad(21,-.21,1.3,.83),
        rad(25.6,-.28,1.1,.49),rad(31+w*6,-.48,3,.044)],.7+w*.3,4);
    }
    if (long && live) {
      horn([rad(13.2,.36,8,1.6),rad(13.5,.26,3,1.35),rad(12.6,.08,1.58,1.17),
        rad(10.3,.03,1,.35),rad(9,-.06,.27,.022)],.32,5);
    }
  }
  // Ridged bell and torn foot. The fronds wrap down the breastbone
  // and cross each other in the hole in the floor.
  for (let j=0; j<(live ? 17 : 7); ++j) {
    const k = (live ? j-8 : 4+j*.85), f = k/8, q=cos(j*2.78);
    const twist = 5.7*sin(j*1.56);
    const pull = live ? 1 : .72;
    const stretch = live ? 1 : .51;
    const tail=8*cos(j*6.42+1.8);
    const x0 = 19*f;
    const end = 30*f + 15*q;
    const path=[
      [x0,-2,13,3.9*pull], [x0*1.13+q,-7.5+1.1*q,7.9+q,4.6*pull],
      [x0*1.3+2.3*q,-11,5.7+q,4*pull], [x0*1.08+twist,-15.6,1.3+q*3,3.3*pull],
      [x0*.77+twist,-19,-3.6+q*3,2.9*pull],
      [x0*.52+twist-q*4,-22-.14*tail,(-12-4*q)*stretch,(1.88+.6*q)*pull],
      [x0*.62+twist+tail*.36,-23+q*4,(-19-tail*.4)*stretch,1.37+q*.55],
      [x0*1.07+twist+tail,-23.5+q*4,(-25-tail)*stretch,1.14+q*.39],
      [x0*1.3+tail,-27+2*q,(-30-tail)*stretch,.56],
      [end,-32+q*4,(-38-tail)*stretch,.05],
    ];
    horn(path, (.5+.48*sin(j*2.61)),5);
    if (j%2===0) {
      const [a,b,d]=path[4];
      horn([[a,b,d,2.6],[a+1.5,b+2,d-2,1.7],[a+3,b+4,d-4,.81],
        [a+twist,b+6,d-5,.08]],.85,4);
    }
  }
  for (let j=0; j<17; ++j) {
    const a = j*2.4, n=sin(a), b=cos(4*a);
    const dx=(live ? 22 : 17)*n, depth=-14-14*b;
    const h=(live ? 12 : 8)+4*cos(a*5.2);
    const lean=n*9+b*3;
    horn([[dx,deck-7,depth,2.85],[dx+1,deck+2,depth-6,1.9],
      [dx+lean*.5,deck+.74*h,depth-9+b*2,1.55],
      [dx+lean,deck+h,depth-12,.64],[dx+lean*1.6,deck+h+2,depth-9+4*n,.032]],
      j/17,4);
  }
  return live ? socket : null;
}

// Skin coordinates on a nerve are distance along and around the spine.
// On the lens they are the transverse coordinates of the curved cornea.
export const COLONY_LIGHT = /* glsl */`
  uniform vec4 uInstinct;
  vec3 colonyPaint() {
    vec3 face = normalize(vFace);
    vec3 eye = normalize(-vEye);
    vec3 light;
    float headlamp = bayLamp(face,face,light);
    vec3 reflectRay = reflect(-eye,face)*mat3(viewMatrix);
    float lambert = max(0.,dot(face,light));
    float rim = 1.-clamp(dot(eye,face),0.,1.);
    float wet = max(0.,dot(light,reflect(-eye,face)));
    float glint = pow(wet,175.)*headlamp;
    float strip = 1.-smoothstep(.00,.065,abs(reflectRay.y-.62));
    float awake = vBay.z<0. ? uInstinct.x : 0.;
    vec3 sky = vec3(.42,.78,1.);
    vec2 uv = vec2(vSkin.x*2.,vSkin.y);
    vec3 lacquer = mix(vec3(.02,.11,.13),vec3(.13,.036,.18),.5+.5*sin(16.*rim+2.*reflectRay.x+vSkin.z));
    vec3 paint = lacquer*(rim*rim*.48+.027+.08*headlamp*lambert);
    if (vSkin.w < -7.) {
      vec2 focus = (uv-.5)/.44;
      vec2 p = focus - vec2(uInstinct.y,uInstinct.w+.016*sin(.69*uClock)-.012);
      float r = length(p);
      float a = atan(p.y,p.x+1.e-5);
      float aa = clamp(max(fwidth(p.x),fwidth(p.y)),.008,.18);
      float bore = mix(.42,.098,awake);
      float aperture = length(p*vec2(.58/bore,1.))+.31*abs(p.x);
      float irisEdge = 1.-smoothstep(.43,1.,length(focus));
      float edge = smoothstep(.50,.54+aa,aperture);
      float fiber = 40.*a + sin(8.*a+6.*r)*1.75 + sin(11.*r-7.*a);
      float ridge = .54+.2*sin(fiber)+.26*cos(fiber*1.75+sin(13.*a)*4.+.43*sin(33.*r));
      ridge = mix(ridge,.55,smoothstep(.062,.14,aa));
      float band = .09*sin(9.*a+5.*r)+.06*cos(28.*a-11.*r);
      float petals = 1.-smoothstep(.05,.26+aa,abs(.59+band-r));
      float iris = smoothstep(.47,.64,aperture)*irisEdge*(.24+.84*petals);
      float scintilla = 1.-smoothstep(.018,.027+aa,abs(aperture-.62));
      float outer = 1.-smoothstep(.0,.1+aa,abs(length(focus)-.93));
      float cirri = max(0.,sin(12.*a-5.*r+sin(5.*a)*.51));
      vec3 violet = mix(vec3(.28,.013,.41),vec3(.21,.085,.68),awake);
      vec3 glow = mix(vec3(.016,.21,.48),vec3(.036,.91,1.17),awake);
      paint *= .15+.85*edge;
      paint += (.03+.97*edge)*(.04+.62*ridge*ridge)*violet*(outer+.63*petals);
      paint += vec3(.033,.124,.071)*edge*irisEdge;
      paint += glow * (.036+2.12*ridge*ridge) * iris;
      paint += vec3(.46,1.14,1.46)*(.34+.66*awake)*(.28+1.62*cirri)*scintilla*irisEdge;
      // The long tube and a pair of small stops reflect in the clear
      // layer over the fibres. Keep the centre of the slit nearly black.
      vec2 catchLight = reflectRay.xy - vec2(-.38,.48);
      vec2 spot = catchLight*vec2(3.,9.);
      float arc = 1.-smoothstep(.12,.68,dot(spot,spot));
      float pin = 1.-smoothstep(.01,.07,length(catchLight+vec2(.22,.06)));
      paint *= .58+.42*vSkin.z;
      // The dead tube is fixed in the room. The small, sharper reflection
      // rides the actual bow lamp as it crosses the convex cornea.
      paint += sky*(.08*strip+.84*arc+1.65*pin)*max(0.,reflectRay.z);
      paint += vec3(.76,.93,1.)*(1.18*glint+.036*headlamp*ridge*iris);
    } else {
      float t=uv.x, seed=vSkin.z;
      float pulse=sin(3.*uClock-11.*t+seed*4.);
      float nerve=1.-smoothstep(.005,.078,abs(uv.y-(.48+.21*sin(5.*t+seed*3.))));
      float edge=sin(19.*uv.y+6.*t+seed*5.);
      float flecks=smoothstep(.62,.98,sin(t*62.+edge*1.7));
      float scar = texture2D(uBaySkin, vec2(.60+.19*uv.y,.023+.36*uv.x)).r;
      float shell = smoothstep(.013,.27,scar);
      float film = smoothstep(.41,.98,cos(22.*uv.y+seed*11.+t*5.+1.8*shell));
      paint += lacquer*(.38+film)*(shell*1.22+.16)*lambert*(.17+.73*headlamp);
      float wave=vBay.z<0. ? uInstinct.z : 0.;
      float signal=wave*smoothstep(.22,1.,pulse);
      vec3 color=mix(vec3(.23,.021,.69),vec3(.016,.31,.74),seed);
      color=mix(color,vec3(.02,1.04,1.43),signal);
      float glow = (.19+.48*seed+.53*signal)*(.14+.86*t*t);
      paint+=color*(.55+glow+signal)*(nerve*(.18+glow*.5+flecks*.31)
        +.11*rim*rim*glow+smoothstep(.71,1.,t)*glow*.94);
      paint += sky*(.93*glint+strip*(.24+.38*rim)+.06*headlamp*lambert*lambert)*(.11+1.33*shell+.33*film);
      if (vBay.z>0.) paint=mix(paint,paint.rbg*vec3(.86,.43,.16),.69)+vec3(.043,.003,.006)*shell;
    }
    return paint;
  }
`;
