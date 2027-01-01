import * as T from 'three';
import { at } from '../well/kit.js';

// The same three coordinates light rock, cable and wet concrete. The spot already
// hung by the Cabinet lights the equivalent surfaces on standard-material wagons.
export function workLight(road) {
  const pilot = new T.Vector3(), aim = new T.Vector3(), engine = new T.Vector4(0, 0, -2000, 0);
  const uniforms = {
    returning: { value: false }, pilot: { value: pilot }, aim: { value: aim }, engine: { value: engine }, time: { value: 0 },
  };
  const axis = new T.Vector3(0,0,1);
  uniforms.axis = { value: axis };
  const haze = at(road, new T.Mesh(new T.PlaneGeometry(1,2).translate(.5,0,0),new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, side:T.DoubleSide, blending:T.AdditiveBlending,
    vertexShader: `
      uniform vec4 engine;
      uniform vec3 axis;
      varying vec2 uvBeam;
      void main(){
        vec3 side=normalize(cross(axis,cameraPosition-engine.xyz));
        float z=position.x*76.;
        uvBeam=position.xy;
        gl_Position=projectionMatrix*viewMatrix*vec4(engine.xyz+axis*z+side*position.y*(.67+.116*z),1.);
      }`,
    fragmentShader: `
      uniform vec4 engine;
      uniform float time;
      varying vec2 uvBeam;
      void main(){
        float mist=.76+.17*sin(uvBeam.x*49.+time*26.)+.07*sin(132.*uvBeam.x-uvBeam.y*7.);
        float core=1.-smoothstep(.14,.99,abs(uvBeam.y));
        gl_FragColor=vec4(1.,.84,.59,engine.w*core*mist*pow(1.-uvBeam.x,3.)*.54);
      }`,
  })));
  haze.frustumCulled=false;
  haze.material.forceSinglePass=true;
  uniforms.cage = { value: [new T.Vector4(0,0,0,0),new T.Vector4(0,0,0,0)] };
  const geometry = new T.PlaneGeometry(1, 2).translate(.5, 0, 0);
  const beam = at(road, new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: `
      uniform vec3 pilot, aim;
      varying vec2 beamAt;
      void main(){
        vec3 side = normalize(cross(aim,cameraPosition-pilot));
        float span = position.x*39.;
        vec3 q = pilot + aim*span + side*(.19+span*.173)*position.y;
        beamAt = position.xy;
        gl_Position = projectionMatrix*viewMatrix*vec4(q,1.);
      }`,
    fragmentShader: `
      varying vec2 beamAt;
      void main(){
        float a = max(0.,1.-abs(beamAt.y))*(1.-beamAt.x);
        gl_FragColor = vec4(vec3(.83,.75,.59),a*a*.16);
      }`,
  })));
  beam.frustumCulled = false;
  beam.material.forceSinglePass = true;
  return {
    uniforms,
    engine, axis,
    step(now, p, hand, spot, back) {
      uniforms.time.value = now;
      uniforms.returning.value = back;
      pilot.set(p.x, .44, p.z);
      if (hand) {
        aim.subVectors(hand, pilot);
        aim.y = T.MathUtils.clamp((hand.y - .7) * 1.42 - 1.9, -4, 7);
        aim.z = back ? Math.min(-3, aim.z) : Math.max(3, aim.z);
        aim.normalize();
      } else aim.set(0, -.13, back ? -.99 : .99).normalize();
      pilot.addScaledVector(aim, 1.86);
      if (spot) {
        spot.position.copy(pilot);
        spot.target.position.copy(pilot).addScaledVector(aim, 30);
        spot.intensity = 420;
      }
    },
  };
}

export const passage = `
  uniform vec3 pilot, aim;
  uniform vec4 cage[2];
  uniform bool returning;
  uniform vec3 axis;
  uniform vec4 engine;
  uniform float time;
  float shake(float z) {
    return engine.w*(1.-smoothstep(0.,85.,abs(engine.z-z-45.)));
  }
  vec3 spill(vec3 p,vec3 n,vec3 color) {
    vec3 d = p-pilot;
    float r = length(d);
    float cone = dot(aim,d/max(.01,r));
    float spot = smoothstep(.971,.991,cone)*(.44+.56*smoothstep(.99,1.,cone))*2200./(42.+r*r);
    float rim = .4+.6*max(0.,dot(n,-normalize(d)));
    vec3 light = color*vec3(1.,.89,.68)*spot*rim;
    if (returning) {
      // The only blue in the bore comes back with the creature.
      vec3 ray = pilot - aim*1.86 - p;
      float gain = 1.-smoothstep(10.,38.,length(ray));
      float sheen = pow(max(0.,dot(reflect(normalize(p-cameraPosition),n),normalize(ray))),9.);
      light += vec3(.06,.32,1.4)*gain*(color*rim+sheen*.49);
    }
    if (engine.w<=0. || abs(p.z-engine.z)>150.) return light;
    vec3 v = p-engine.xyz;
    // Project the pilot and the two drums away from the locomotive, in the
    // receiving material. No shadow map, extra view or screen copy.
    vec3 axle = pilot-aim*1.86-engine.xyz;
    float k = dot(axle,v)/max(.01,dot(v,v));
    vec3 silhouette = axle-v*k;
    vec3 across = normalize(vec3(v.z,0.,-v.x) + vec3(.0001));
    float x = abs(dot(silhouette,across));
    float y = silhouette.y;
    float hood = length(vec2(x*1.2,y-.36))-.93;
    float drum = length(vec2(x-1.37,y+.29))-.75;
    float shadow = (1.-smoothstep(-.06,.21,min(hood,drum)))*step(0.,k)*step(k,1.);
    float front = smoothstep(-3.,11.,v.z);
    float wake = smoothstep(0.,6.,-v.z)*(1.-smoothstep(120.,148.,-v.z));
    float gaps = pow(max(0.,cos(.2618*(v.z-1.))),6.);
    // Intersect the ray with the knee and cable planes on the way to rock.
    float wall = abs(p.x-30.*max(0.,1.-abs(p.z+745.)/85.));
    float height = max(wall-22.,p.y-14.9);
    float reach = max(1.,max(abs(v.x),abs(v.y)));
    float ribZ = p.z-v.z*clamp(height/reach,0.,.83);
    float bars = 1.-smoothstep(.31,.66,abs(mod(ribZ+2.5,5.)-2.5));
    float wireT = clamp((wall-20.2)/max(1.,abs(v.x)),0.,.92);
    float sag = abs(sin(.314159*(p.z-v.z*wireT+5.)));
    float wireY = p.y-v.y*wireT-7.02+1.31*sag;
    float wires = 1.-smoothstep(.08,.18,min(abs(wireY),abs(abs(wireY)-.42*sag)));
    float shade = max(.84*bars*smoothstep(.1,.94,height),.76*wires*smoothstep(20.3,22.,wall));
    float along = max(0.,dot(axis,v));
    vec2 offset = vec2(dot(v,vec3(axis.z,0.,-axis.x)),v.y*1.72);
    float beam = 1.-smoothstep(.68,1.,length(offset)/(.96+.21*along));
    float rake = max(0.,dot(n,-normalize(v)));
    float flood = front*(.032+beam*(.34+rake))*3900./(65.+dot(v,v))
      *(1.-shadow)*(1.-min(1.,1.21*shade));
    float windows = wake*(.04+gaps*.65)/(1.+abs(v.x)*.085);
    for(int i=0;i<2;i++){
      vec3 delta=p-cage[i].xyz;
      float bar=abs(sin(delta.z*1.83+delta.y*.29));
      float slats=.16+.84*smoothstep(.15,.44,bar);
      windows+=cage[i].w*slats*155./(9.+dot(delta,delta))*exp(-.027*delta.z*delta.z);
    }
    float leading = (1.-smoothstep(3.,9.,abs(v.x+4.)))*(1.-smoothstep(.5,3.,abs(v.y)));
    flood += leading*front*(1.-shade)*.87;
    vec3 lit = color*(flood*vec3(1.,.91,.72)+windows*vec3(1.,.56,.21));
    // Roll off the highlights except for the twelve metres at the nose.
    float glare = 1.-smoothstep(0.,12.,abs(v.z));
    return light + engine.w*lit/(1.+lit*(1.38-1.17*glare));
  }
`;

export const concrete = `
  vec3 roadway(vec3 p, float x, vec2 foot, vec3 eye, vec3 color) {
    float jitter = .24*sin(p.z*.17)+.12*sin(p.z*.039);
    float track = 1.-smoothstep(.48,1.48,abs(abs(x+jitter)-3.7));
    float seam = 1.-smoothstep(.01,.09,abs(mod(p.z+2.5,5.)-2.5));
    float apron = 1.-smoothstep(.07,.15,abs(abs(x)-7.48));
    float grate = 1.-smoothstep(.32,.39,abs(x-9.));
    float slots = smoothstep(.11,.16,abs(mod(p.z,.46)-.23));
    float ore = textureGrad(rockColor,fract(p.xz*vec2(.031,.017)),vec2(foot.x,0.),vec2(0.,foot.y)).r;
    float pool = .44+.31*sin(x*.57+p.z*.16)+.24*sin(p.z*.43-x*.23)+ore*.74;
    float wet = smoothstep(.71,.94,pool)*(.86-.36*track);
    float oil = (1.-smoothstep(.45,2.8,abs(x+jitter)+ore))*smoothstep(.1,.48,pool);
    float scrape = 1.-smoothstep(.015,.078,abs(abs(x+jitter)-3.43));
    float groove = smoothstep(.48,.88,sin(x*61.+jitter*7.+p.z*.08))*track;
    vec3 base = mix(vec3(.059,.064,.058),color,.22)*(.68-.32*track-.33*wet);
    base *= 1.-.73*oil;
    base += vec3(.052,.042,.031)*(scrape+.36*groove)*smoothstep(.1,.65,pool);
    float crossing = 1.-smoothstep(.22,.35,abs(mod(p.z+17.,50.)-25.));
    float paint = max(apron,crossing*(1.-.91*track)*step(abs(x),7.5));
    float scab = sin(31.*x+2.*sin(p.z*.8))+sin(x*4.+p.z*1.3)+sin(.54*p.z);
    float skids = smoothstep(-.84,.5,scab+ore*3.);
    paint *= skids*(1.-.87*track)*(1.-.94*oil)*(1.-.55*wet);
    base = mix(base,vec3(.217,.142,.052),paint*.71);
    base *= (1.-seam*clamp(.98-ore*3.,.18,.91))*(1.-grate*(.9-.53*slots));
    float drift = smoothstep(8.,22.,abs(x))+.46*smoothstep(11.,13.,-x);
    float grains = textureGrad(rockHeight,fract(p.xz*.27),vec2(foot.x*8.,0.),vec2(0.,foot.y*16.)).g;
    float scuff = smoothstep(.19,1.05,abs(x+11.8+jitter*2.));
    float sand = smoothstep(.19,1.68,drift*(pool+.21+grains*.53))*scuff;
    base=mix(base,vec3(.135,.087,.041)*(.4+grains+ore),sand);
    vec2 insetPlate = abs(vec2(x+2.34,mod(p.z+37.,45.)-22.5)) - vec2(1.84,2.36);
    float lip = max(insetPlate.x,insetPlate.y);
    float plate = 1.-smoothstep(-.025,.025,lip);
    float weld = 1.-smoothstep(.017,.081,abs(lip)+.037*grains);
    float drill = abs(x-1.63+.049*mod(p.z,71.)+jitter*.39+.045*sin(1.73*p.z));
    float score = (1.-smoothstep(.018,.084,drill))*smoothstep(3.,19.,mod(p.z,71.));
    base=mix(base,vec3(.057,.052,.043)*(.54+grains),plate*.9);
    base+=vec3(.13,.105,.082)*(weld*.53+score)*(.3+grains);
    vec3 reflection=reflect(-eye,normalize(vec3(.062*(grains-.5),1.,.083*(ore-.12))));
    vec3 lamp=engine.xyz-p;
    float gloss=pow(max(0.,dot(reflection,normalize(lamp))),mix(9.,137.,wet));
    vec3 glint=vec3(1.,.82,.54)*engine.w*gloss*wet*380./(180.+dot(lamp,lamp));
    float band = 1.-smoothstep(.22,1.9,abs(mod(p.z+eye.z*9./max(.19,eye.y)+10.,20.)-10.));
    return base + glint + wet*vec3(.006,.007,.006) + oil*vec3(.005,.006,.005)
      + vec3(.028,.023,.017)*wet*band*(1.-.87*track);
  }
`;
