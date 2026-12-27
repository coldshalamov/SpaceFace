// Local +X faces the approach. Units are tank radii. One static buffer per
// finish, shared by all berths. Only the dial and jack travel.
import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three';

const TAU = Math.PI * 2;
const point = (x, y, z) => new Vector3(x, y, z);
const at = (r, y, a) => point(r * Math.cos(a), y, r * Math.sin(a));
const coal = 0x1a2028, black = 0x090f17, iron = 0x445260, lip = 0x89949a;
const cream = 0xeee5ce, vermilion = 0xb93521, ochre = 0xe49836;

// Flat hard surfaces, smooth rolled rims, plus a continuous developed UV on
// the pressure jacket. Colors on the lenses are in the HDR part of the pass.
function sheet(intensity = 1) {
  const p = [], n = [], uv = [], color = [], index = [], rgb = new Color();
  const face = point(), edge = point();
  function vertex(v, normal, tint, u, t, exposed = 1) {
    p.push(v.x, v.y, v.z);
    n.push(normal.x, normal.y, normal.z);
    // The lower silver panel on the pressure atlas is the bare stock. The
    // stamp and hazard paint belong only on the rolled wall, never the feet.
    const grain = v.y + v.z * .4 - v.x * .31;
    uv.push(u ?? .72 + .162 * Math.sin(grain * 3),
      t ?? .245 + .077 * Math.sin(v.x * 4.8 + v.y * 2.3 - v.z * 2));
    rgb.setHex(tint).multiplyScalar(intensity * exposed);
    color.push(rgb.r, rgb.g, rgb.b);
  }
  function quad(a, b, c, d, tint, exposure) {
    const k = p.length / 3;
    face.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
    const steel = intensity === 1;
    const x = steel ? 1.78 : 1;
    vertex(a, face, tint, undefined, undefined, x*(exposure?.[0] ?? .84));
    vertex(b, face, tint, undefined, undefined, x*(exposure?.[1] ?? 1));
    vertex(c, face, tint, undefined, undefined, x*(exposure?.[2] ?? 1.16));
    index.push(k, k + 1, k + 2);
    if (d) { vertex(d, face, tint, undefined, undefined, x*(exposure?.[3] ?? 1)); index.push(k, k + 2, k + 3); }
  }
  // Consecutive (radius,height) pairs, climbing the outside and returning
  // down the bore. pi is the hidden seam by the feed pipes.
  function ring(tint, profile, start = -Math.PI, end = Math.PI, steps = 32, skin = false) {
    for (let j = 2; j < profile.length; j += 2) {
      const r = profile[j-2], y = profile[j-1], R = profile[j], Y = profile[j+1];
      const length = Math.hypot(Y-y, R-r);
      for (let i = 0; i <= steps; ++i) {
        const a = start + i / steps * (end-start);
        const normal = at((Y-y) / length, (r-R) / length, a);
        const u = .5 - a * 4 / TAU;
        const k = p.length / 3;
        if (skin) {
          const distance = Math.min(a-start,end-a);
          const scorched = start>0 ? Math.min(.70,.09 + distance * .39) : .97;
          vertex(at(r,y,a), normal, tint, u, .5+y*.74, scorched);
          vertex(at(R,Y,a), normal, tint, u, .5+Y*.74, scorched*.9);
        } else {
          const base = intensity === 1 ? 1.72 : 1;
          const s = .729 + .156*Math.cos(a*4);
          const t = .242 + .038*Math.sin(a*5);
          vertex(at(r,y,a), normal, tint, s, t-.038, base*.73);
          vertex(at(R,Y,a), normal, tint, s, t+.038, base);
        }
        if (i && r) index.push(k-2,k-1,k);
        if (i && R) index.push(k,k-1,k+1);
      }
    }
  }
  function beam(tint, a, b, w, h, sides = 4, capped = true) {
    const dir = point().subVectors(b,a).normalize();
    const up = Math.abs(dir.y) > .999 ? point(1,0,0) : point(0,1,0);
    const right = point().crossVectors(up,dir).normalize();
    up.crossVectors(dir,right);
    const front = [], back = [];
    for (let i=0; i<sides; ++i) {
      const theta = (i+.5)*TAU/sides, k = sides === 4 ? Math.SQRT1_2 : .5;
      const offset = point().addScaledVector(right,w*k*Math.cos(theta)).addScaledVector(up,h*k*Math.sin(theta));
      front.push(offset.clone().add(b)); back.push(offset.add(a));
    }
    for (let i=0; i<sides; ++i) {
      const j=(i+1)%sides;
      quad(back[i],back[j],front[j],front[i],tint);
    }
    if (!capped) return;
    for (let i=2; i<sides; ++i) {
      quad(front[0],front[i-1],front[i],null,tint);
      if (capped !== 'front') quad(back[0],back[i],back[i-1],null,tint);
    }
  }
  function finish() {
    const g = new BufferGeometry();
    for (const [key, data, width] of [['position',p,3],['normal',n,3],['uv',uv,2],['color',color,3]]) {
      g.setAttribute(key,new Float32BufferAttribute(data,width));
    }
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  }
  function clearTwist() {
    // The simulation turns and shrinks the burnt shell. Counter-transform
    // the complete bracket so its feet retain their original stance.
    const up = point(0,1,0), v=point();
    for(let i=0; i<p.length; i+=3) {
      v.fromArray(p,i).applyAxisAngle(up,.4).multiplyScalar(13/12).toArray(p,i);
      v.fromArray(n,i).applyAxisAngle(up,.4).toArray(n,i);
    }
  }
  return { quad, ring, beam, finish, clearTwist };
}

// A single watch box on the outer post. On the 13 m tank the crew door
// clears 2.16 m, the rail stands 1.17 m and the ladder pitch is 34 cm.
// Give the crew a route to the red shutoff above the outboard crosshead.
function inspectionWalk(metal, lamps, wreck) {
  const {beam,quad} = metal, p = point;
  const front=-2.90, back=-3.28, floor=.89, roof=1.15;
  const outside=.816, inside=.556;
  const wall = (u,v,d=0) => p(back+u,floor+v,outside+d);
  const door = (u,v,d=0) => p(front+d,floor+v,outside-u);
  const panel = (map,l,b,r,t,d,tint,light=false,gain) =>
    (light ? lamps : metal).quad(map(l,b,d),map(r,b,d),map(r,t,d),map(l,t,d),tint,gain);
  // Real reveals on the two visible walls. The inclined returns occlude
  // the glazing as the pilot passes to one side of the bracket.
  function opening(map,width,l,b,r,t) {
    const frame = (a,b,c,d,h) => [map(a,b,h),map(c,b,h),map(c,d,h),map(a,d,h)];
    const edge=frame(0,0,width,roof-floor,0);
    const lipEdge=frame(l-.013,b-.013,r+.013,t+.013,0);
    const well=frame(l,b,r,t,-.026);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      quad(edge[i],edge[j],lipEdge[j],lipEdge[i],i===0?iron:coal);
      quad(lipEdge[i],lipEdge[j],well[j],well[i],i===0?lip:iron,[1,1,.23,.23]);
    }
  }
  opening(wall,.38,.042,.084,.338,.195);
  opening(door,.26,.075,.015,.185,.181);
  quad(p(back,floor,inside),p(back,floor,outside),p(back,roof,outside),p(back,roof,inside),iron);
  quad(p(front,floor,inside),p(back,floor,inside),p(back,roof,inside),p(front,roof,inside),coal);
  beam(iron,p(back-.025,roof+.003,.686),p(front+.023,roof+.003,.686),.294,.029);
  beam(coal,p(back-.024,floor-.025,.686),p(front+.03,floor-.025,.686),.29,.05);
  // Three panes, only two lit. After a rupture the window is empty
  // and cold. The visible sill, door and ladder remain on the station.
  for(let i=0;i<3;i++){
    const x=.042+i*.102;
    const lit=!wreck&&i!==0;
    panel(wall,x,.084,x+.092,.195,-.026,lit?0xffbc70:iron,lit,[.22,.23,.93,.85]);
    if(i)panel(wall,x-.01,.084,x,.195,-.026,black);
  }
  if(!wreck){
    // Shoulders and a hard hat behind the glass.
    quad(wall(.161,.084,-.022),wall(.222,.084,-.022),wall(.21,.116,-.022),wall(.172,.116,-.022),black);
    panel(wall,.18,.115,.202,.14,-.022,black);
    panel(wall,.177,.135,.207,.141,-.021,coal);
  }
  panel(door,.075,.015,.185,.181,-.026,wreck?coal:vermilion,false,[.46,.46,1,1]);
  panel(door,.099,.11,.161,.146,-.024,wreck?black:0xffd4a2,!wreck);
  panel(door,.082,.076,.11,.085,-.022,cream);
  // The rear ladder reaches the roof hatch. Its rungs sit between the
  // uprights, clear of the lifting jack on the inboard side of the tower.
  for(const z of [.651,.721])beam(ochre,p(back-.025,floor-.01,z),p(back-.025,roof+.055,z),.012,.012);
  for(let i=1;i<=9;i++) {
    const y=floor+i*.026;
    beam(lip,p(back-.025,y,.651),p(back-.025,y,.721),.011,.009,4,false);
  }
  beam(black,p(back+.028,roof+.026,.686),p(back+.152,roof+.026,.686),.13,.022);
  beam(iron,p(back+.036,roof+.04,.686),p(back+.144,roof+.04,.686),.113,.015);
  // A narrow ramp falls to the valve. The unpainted rail on the inside
  // almost disappears against the truss, the safety rail catches the sun.
  const walk=(x,y,z)=>p(x,floor-(x-front)*.105+y,z);
  const end=-.81;
  beam(iron,walk(front,-.022,.686),walk(end,-.022,.686),.188,.044,4,'front');
  beam(coal,walk(front,-.028,.779),walk(end,-.028,.779),.02,.05,4,'front');
  for(const x of [-2.78,-2,-1.11]) {
    beam(coal,p(x,.34-x*.211-.08,.41),walk(x,-.044,.75),.049,.055,4,false);
    quad(walk(x-.034,.002,.763),walk(x+.034,.002,.763),
      walk(x+.034,.002,.609),walk(x-.034,.002,.609),lip);
  }
  for(let i=0;i<=8;i++){
    const x=front+(end-front)*i/8;
    for(const z of [.601,.771])
      beam(i===8?ochre:iron,walk(x,-.017,z),walk(x,.09,z),.012,.012,4,false);
  }
  for(const h of [.043,.09])beam(h>.08?ochre:iron,walk(front,h,.771),walk(end,h,.771),.013,.012,4,'front');
  beam(iron,walk(front,.09,.601),walk(end,.09,.601),.013,.012,4,'front');
  beam(ochre,walk(end,.09,.771),walk(end,.09,.544),.013,.012);
  beam(coal,walk(-.919,-.066,.46),walk(-.919,-.066,.754),.236,.055);
  beam(iron,walk(-.92,-.09,.485),walk(-.92,.108,.485),.113,.106,4,false);
  beam(wreck?coal:vermilion,walk(-.92,.106,.485),walk(-.92,.14,.485),.131,.129,6);
  beam(wreck?iron:cream,walk(-.99,.15,.485),walk(-.85,.15,.485),.024,.025);
}

function saddle(metal, lamps, wreck) {
  // Keep the shoes on the station when the blown drum twists .4 radians.
  const p = point;
  const { beam } = metal;
  for (const side of [-1,1]) {
    const z = side*.41;
    beam(coal,p(-.56,-.73,z),p(-3.24,.29,z),.21,.26);
    beam(iron,p(-.66,.49,z),p(-3.24,1.05,z),.15,.18);
    beam(iron,p(-.83,-.61,z),p(-1.58,.70,z),.125,.12,4,false);
    beam(lip,p(-1.57,.68,z),p(-2.21,-.03,z),.09,.08);
    beam(iron,p(-2.21,-.04,z),p(-2.81,.91,z),.12,.10);
    beam(coal,p(-.89,-.67,z),p(-.89,.62,z),.24,.24);
    beam(ochre,p(-2.06,-.045,z+.12*side),p(-.94,-.51,z+.12*side),.04,.07);
    beam(coal,p(-3.10,-1.35,z),p(-3.10,1.10,z),.326,.283);
    beam(iron,p(-2.94,-.94,z),p(-2.94,.27,z),.174,.08);
    beam(iron,p(-3.08,-.78,z),p(-1.68,-.172,z),.146,.158);
    beam(coal,p(-2.37,-1.41,z),p(-2.37,.045,z),.259,.262);
    beam(iron,p(-2.98,.28,z),p(-2.34,-.46,z),.109,.107);
    beam(lip,p(-3.1,1.077,z),p(-3.1,1.13,z),.38,.357);
    beam(ochre,p(-3.10,.948,z),p(-3.10,1.019,z),.354,.321);
    beam(black,p(-3.28,-.498,z),p(-2.21,-.498,z),.42,.171);
    for(const y of [-.17,.62,.77]) beam(iron,p(-3.1,y,z),p(-3.1,y+.055,z),.366,.342);
    const t = side*.19;
    beam(black,p(-3,.49,t),p(-.65,.05,t),.25,.25,8);
    beam(wreck ? iron : vermilion,p(-1.65,.216,t),p(-1.48,.185,t),.30,.30,8);
  }
  for (const x of [-1.11,-2,-2.78]) {
    beam(iron,p(x,.34-x*.211,-.53),p(x,.34-x*.211,.53),.13,.13);
  }
  inspectionWalk(metal,lamps,wreck);
  if (wreck) metal.clearTwist();
}

// Diamond panel on the top head. The dial sweeps over a depleting arc
// while the white fuel stencil stays readable from either altitude.
function cap(metal, lamps) {
  const {ring,beam} = metal;
  ring(vermilion,[.92,.685, .89,.83, .76,.957, .54,1.008]);
  ring(iron,[.59,.98, .56,1.024, .5,1.04]);
  ring(black,[.5,1.04, .48,1.01, 0,1.01]);
  ring(lip,[.428,1.014, .428,1.026, .416,1.026]);
  for (let i=0; i<13; ++i) {
    const a = (i-6)*.33;
    lamps.ring(i<3 ? 0xf43315 : i<5 ? 0xf39535 : 0xc7deed,[.384,1.027,.304,1.027],a-.132,a+.132,3);
  }
  for(let i=0; i<16; ++i) {
    const a = i*TAU/16;
    beam(coal,at(.85,.865,a),at(.65,.996,a),.116,.067);
    beam(lip,at(.704,.94,a),at(.704,1.028,a),.075,.075,6,'front');
  }
  // H2 reversed out of the black ceramic, away from the instrument hand.
  const line = (x,z,X,Z,w=.044) => {
    const h = w*.5 / Math.hypot(X-x,Z-z), dx=(Z-z)*h, dz=(x-X)*h;
    metal.quad(point(x-dx,1.016,z-dz),point(X-dx,1.016,Z-dz),
      point(X+dx,1.016,Z+dz),point(x+dx,1.016,z+dz),cream);
  };
  for (const z of [.026,.193]) line(-.13,z,-.355,z);
  line(-.242,.04,-.242,.183);
  line(-.27,-.058,-.27,-.174,.033); line(-.27,-.17,-.223,-.17,.033);
  line(-.223,-.17,-.136,-.053,.033); line(-.136,-.05,-.136,-.19,.033);
}

function split(metal, lamps) {
  const {ring,beam,quad}=metal;
  // The head has vented outboard. Shell flakes are continuous, irregular
  // strips rolled over their fold. The surviving bore is open at both lips.
  const start = 1.19, end = TAU - 1.07;
  ring(coal,[.79,.74, .79,-.61, .865,-.63],start,end,22);
  ring(black,[.85,.6, .77,.61, .77,.52, .85,.52],start,end,22);
  ring(iron,[.85,.66, .84,.78, .76,.82],start,end,22);
  ring(black,[.82,-.72, 0,-.72],-Math.PI,Math.PI,28);
  ring(iron,[.43,-.72,.43,-.45,.31,-.42,.31,-.6],-Math.PI,Math.PI,16);
  ring(black,[.31,-.46,0,-.46]);
  lamps.ring(0xd44912,[.39,-.427,.34,-.425],.1,4.93,16);
  for (let i=0;i<13;i++) {
    const a = start + (end-start)*i/12;
    const b = a+(i%3-1)*.09;
    const yo=.72+(i*37%7)*.049;
    const p=at(.8,.55,a), bend=at(.84,yo,b), tip=at(.79+(i%4)*.108,yo+(i*29%6)*.085,b);
    beam(i%3 ? coal : iron,p,bend,.116,.102);
    beam(i%3 ? coal : lip,bend,tip,.094,.07);
    if (i%4===1) lamps.beam(0xf45a17,bend,tip,.018,.02);
    if (i%2===0) beam(coal,at(.73,-.66,a),at(.77,.49,a),.09,.13);
  }
  for (const s of [1,-1]) {
    const a=s>0 ? start : end;
    for(let i=0; i<9; i++) {
      const y=-.635+i*.155, offset=(i*47%5)*.023;
      const left=at(.842,y,a),right=at(.842,y+.158,a);
      const bend=at(.906,y+.022,a-.145*s),top=at(.926,y+.146,a-.15*s);
      const tip=at(1.044+offset*2,y+.13-(i%3)*.06,a-(.205+offset*2)*s);
      const outer=at(tip.length()*.78+.205,y+.222+offset,a-(.14+offset)*s);
      const tint=i%3===0? 0x754333 : iron;
      for (const reverse of [false,true]) {
        if(reverse) {
          quad(left,bend,top,right,coal); quad(bend,tip,outer,top,tint);
        } else {
          quad(left,right,top,bend,tint); quad(bend,top,outer,tip,coal);
        }
      }
      if(i%3===1) lamps.beam(0xff6320,bend,tip,.019,.014);
    }
    const b=at(.96,-.55,a-.44*s);
    beam(black,at(.93,.18,a),b,.082,.073);
    beam(s>0 ? 0x78422b : iron,b,at(1.07,-.88,a-.32*s),.10,.087);
  }
  // A ruptured line hangs across the mouth with one molten end.
  const hose = [point(-.41,.83,-.65),point(-.12,.58,-.40),point(.27,.29,-.34),
    point(.43,.05,.02),point(.51,-.36,.04)];
  for(let i=1;i<hose.length;i++)beam(iron,hose[i-1],hose[i],.045,.045,6);
  lamps.beam(0xff7027,hose[4],point(.514,-.39,.04),.06,.06,6);
}

export function tankCasting(wreck) {
  const metal=sheet(), lamps=sheet(1.82);
  const {ring,beam}=metal;
  saddle(metal,lamps,wreck);
  // Return the bottom dish directly to the flange. Neither the steel
  // behind the red band nor the hidden ends of the radial clips draw.
  ring(coal,[0,-.991,.3,-.991,.48,-.974,.62,-.93]);
  ring(iron,[.62,-.93,.8,-.84,.9,-.80,.915,-.755]);
  ring(wreck ? iron : vermilion,[.915,-.755,.966,-.698,.966,-.642]);
  ring(lip,[.966,-.642,.965,-.61,.831,-.58]);
  if (wreck) {
    ring(0x958b80,[.85,-.616,.85,.699],1.19,TAU-1.07,22,true);
    split(metal,lamps);
  } else {
    ring(cream,[.85,-.616,.85,.699],-Math.PI,Math.PI,40,true);
    cap(metal,lamps);
    ring(iron,[.84,.564,.934,.595,.939,.70,.893,.764]);
    lamps.ring(0xff822b,[.916,.558,.926,.601]);
  }
  const arc=wreck ? [1.16,TAU-1.04,20] : [-Math.PI,Math.PI,36];
  ring(iron,[.84,-.112,.924,-.07,.924,.075,.84,.115],...arc);
  ring(coal,[.928,-.052,.928,.051],...arc);
  for(let i=0;i<16;i++){
    const a=(i+.5)*TAU/16, intact=!wreck || (a>1.16 && a<TAU-1.04);
    const make=(tint,r,y,width,h,d,caps='front')=>beam(tint,at(r-d*.5,y,a),at(r+d*.5,y,a),width,h,4,caps);
    make(coal,.908,-.751,.127,.138,.161);
    if (!intact) continue;
    if (i%4===1 || i%4===2) {
      make(coal,.885,.002,.121,1.326,.11);
      make(iron,.941,-.003,.069,1.286,.028);
      make(wreck ? iron : ochre,.956,.005,.135,.195,.08,true);
      make(black,.988,.008,.079,.107,.035);
      for (const y of [-.497,.479])make(lip,.961,y,.079,.046,.033);
    } else if (!wreck) {
      lamps.ring(0xffae45,[.93,-.025,.93,.025],a-.13,a+.13,3);
    }
    if (!wreck) {
      make(vermilion,.922,.666,.108,.131,.088);
      make(cream,.970,.667,.068,.058,.024);
    }
  }
  return { iron:metal.finish(), lens:lamps.finish() };
}

// The static outer shoes straddle the apron. The narrower paired rams
// slide out of their ends when the fuel line reaches past the roof.
export function tankJack() {
  const { beam, finish } = sheet();
  for (const side of [-1,1]) {
    const z = .41*side;
    const rod = (x, off, r, tint, lo=0, hi=1, sides=6) =>
      beam(tint,point(x,lo,z+off*side),point(x,hi,z+off*side),r,r,sides,false);
    rod(-3.10,0,.231,iron);
    rod(-3.10,.102,.035,lip,0,1,4);
    rod(-2.37,0,.162,coal);
    rod(-2.37,.078,.028,ochre,0,1,4);
    for (const y of [0,.48,.96]) {
      rod(-3.10,0,.269,y===.48?ochre:black,y,y+.04,6);
      rod(-2.37,0,.211,iron,y,y+.04,4);
    }
  }
  return finish();
}

export function tankHand() {
  const hand = sheet(2.6);
  hand.beam(0xff4822,point(-.067,0,0),point(.401,0,0),.033,.019);
  hand.beam(0xffd690,point(0,-.01,0),point(0,.03,0),.084,.084,8);
  return hand.finish();
}
