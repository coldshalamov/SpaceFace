import * as THREE from 'three';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';

// The same shop builds all twelve fittings. Petrol enamel for pressure shells,
// yellow for things you can grab, red lead where the plating has fretted away.
const iron = 0x334049, seam = 0x19242a, steel = 0x86979a, petrol = 0x347577;
const jade = 0x68a69a, milk = 0xf1dfb5, ochre = 0xe5a34c, rust = 0x994b33, red = 0xc44b39;
const sides = [-1, 1];
const cache = new Map();

function tools(stem) {
  const batches = new Map();
  function part(name, material = 'enamel', prefix = stem) {
    let b = batches.get(material);
    if (!b) {
      b = createKitSurfaceBatch({ painted: !material.startsWith('glow') });
      batches.set(material, b);
    }
    b.part('hab_' + prefix + '_' + name);
    return b;
  }
  function box(name, color, x, y, z, w, h, d, material) {
    part(name, material).box([x, y, z], [w, h, d], color);
  }
  function extrusion(b, color, back, front, gain) {
    b.face(front, color, gain);
    for (let i = 0; i < front.length; i++) {
      const j = (i+1)%front.length;
      b.face([back[i],back[j],front[j],front[i]], color, front[j][0] < front[i][0] ? 1.08 : .67);
    }
    b.face(back.reverse(), color, .78);
  }
  // A clipped front casting, with a darker return and a sunlit top lip.
  function plate(name, color, x, y, z, w, h, d, cut, material) {
    const b = part(name, material);
    const a = w / 2, c = h / 2;
    const loop = [[cut-a,-c], [a-cut,-c], [a,cut-c], [a,c-cut],
      [a-cut,c], [cut-a,c], [-a,c-cut], [-a,cut-c]];
    const back = loop.map(([u,v]) => [x+u,y+v,z-d/2]);
    const front = loop.map(([u,v]) => [x+u,y+v,z+d/2]);
    extrusion(b, color, back, front, [.62,.62,.7,.94,1,1,.94,.7]);
  }
  // Rails and tension members are dimensioned between their actual sockets.
  function bar(name, color, x, y, x2, y2, z, h, d) {
    const b = part(name);
    const k = h / (2 * Math.hypot(x2-x, y2-y)), u = (y-y2)*k, v = (x2-x)*k;
    const ring = t => [[x-u,y-v,t], [x2-u,y2-v,t], [x2+u,y2+v,t], [x+u,y+v,t]];
    extrusion(b, color, ring(z-d/2), ring(z+d/2));
  }
  function tube(name, color, x, z, lo, hi, r, top = r, material, n = 8) {
    const b = part(name, material);
    const ring = (y, radius) => Array.from({length:n}, (_, i) => {
      const a = i * 2 * Math.PI / n;
      return [x + radius*Math.sin(a), y, z + radius*Math.cos(a)];
    });
    const base = ring(lo,r), cap = ring(hi,top);
    for (let i = 0; i < n; i++) {
      const j = (i+1)%n;
      b.face([base[i],base[j],cap[j],cap[i]], color, [.65,.65,1,1]);
    }
    b.face(base.reverse(), color, .65);
    b.face(cap, color);
  }
  function studs(name, xs, y, z, r = .022) {
    const b = part(name);
    for (const x of xs) {
      b.face([[x-r,y,z], [x+r*.42,y-2.6*r,z], [x+r,y+r,z], [x-r,y+r,z]], rust);
      b.box([x,y,z+r*.27], [1.3*r,1.3*r,.64*r], steel);
    }
  }
  function ticks(id, a, b, y, z, count, width, material = 'glowAmber') {
    for (let i = 0; i < count; i++) {
      const x = a + (b-a)*i/(count-1);
      const batch = part('ticks_' + i, material, id);
      batch.box([x,typeof y === 'function' ? y(x) : y,z], [width,.016,.016]);
    }
  }
  return { batches, part, box, plate, bar, tube, studs, ticks };
}

// Roof access is the most visible face in overhead flight. Dark throat under
// the overlapping fins, then two worn bands on the service side only.
function vent(box, x, y, z) {
  box('filter', seam, x,y+.007,z,.354,.02,.252);
  for (let i = 0; i < 4; i++) {
    box('louvre_'+i, steel, x,y+.021,z-.09+i*.06,.312,.029,.032);
  }
}

function serviceBands(part, x, y, z, depth, color) {
  const b = part('service_bands');
  for (const offset of [0,.108]) {
    const l = x+offset, r = l+.069, end = z+depth;
    b.face([[l,y,z],[l,y,end],[r,y,end],[r,y,z+.042]],color);
  }
}

function bunks({ box, plate, ticks, studs, part }) {
  plate('shackwall', petrol, 0,.46,-.42,1.85,.92,.12,.07);
  box('shackroof', iron, 0,.95,-.2,1.95,.08,.55);
  vent(box,-.63,.99,-.21);
  serviceBands(part,.61,.992,-.474,.549,ochre);
  box('back', seam, 0,.36,-.28,1.52,.68,.17);
  for (const s of sides) box('post_'+s, steel, s*.75,.455,-.13,.08,.91,.32);
  for (let i = 0; i < 3; i++) {
    const x = (i-1)*.5;
    for (let level = 0; level < 2; level++) {
      const y = .12 + level*.3, id = i+'_'+level;
      box('slab_'+id, iron, x,y,.05,.46,.07,.55);
      box('mattress_'+id, [jade,ochre,red][(i+level)%3], x,y+.073,.05,.42,.08,.51,'cloth');
      box('pillow_'+id, milk, x,y+.135,-.116,.31,.05,.136,'cloth');
      box('fold_'+id, milk, x,y+.12,.185,.418,.018,.045,'cloth');
    }
    plate('port_'+i, iron, x,.795,-.235,.405,.205,.26,.045);
    plate('window_'+i, milk, x,.795,-.099,.31,.138,.022,.034,'glowAmber');
  }
  studs('roof_fixings', [-.77,.77],.952,.076);
  ticks('bunk',-.7,.7,.65,-.19,7,.07);
}

function windows({ box, plate, ticks, studs, bar, part }) {
  box('wall', petrol, 0,.48,0,1.8,.85,.16);
  box('parapet', iron, 0,.95,0,1.95,.09,.3);
  serviceBands(part,.61,.997,-.15,.3,ochre);
  for (const x of [-.71,-.29,.13]) box('cap_'+x, petrol, x,1.002,0,.403,.022,.254);
  box('plinth', iron, 0,.05,0,1.9,.1,.3);
  for (const s of sides) {
    box('return_'+s, steel, s*.94,.48,-.18,.08,.85,.5);
    box('post_'+s, ochre, s*.93,.32,.09,.07,.52,.08);
  }
  box('belt', seam, 0,.46,.092,1.8,.39,.036);
  for (let i = 0; i < 6; i++) {
    const x = -.75 + i*.3;
    plate('window_'+i, iron, x,.46,.115,.235,.265,.02,.04,i === 4 ? 'enamel' : 'glowAmber');
    if (i === 4) bar('quarantine', red, x-.11,.34,x+.11,.58,.13,.046,.014);
    else box('blind_'+i, iron, x,.593,.13,.24,i%3*.048+.04,.036);
  }
  box('sill', milk, 0,.269,.113,1.82,.055,.073);
  studs('lintel_fixings', [-.82,-.54,.54,.82],.815,.081);
  box('transom', iron, 0,.71,.11,1.78,.054,.07);
  ticks('win',-.85,.85,.727,.147,9,.06,'glowCyan');
}

function gantry({ box, plate, bar, studs, ticks }) {
  for (const s of sides) {
    for (const t of sides) {
      box('leg_'+s+'_'+t, iron, s*.7,.475,t*.18,.09,.95,.09);
      bar('brace_'+s+'_'+t, petrol, s*.7,.57,s*.34,.98,t*.18,.071,.073);
    }
    box('beam_'+s, petrol, 0,.98,s*.18,1.55,.1,.1);
    box('cross_'+s, steel, s*.7,.98,0,.1,.1,.44);
    box('shoe_'+s, rust, s*.7,.057,0,.15,.114,.46);
  }
  box('track', seam, 0,.976,0,1.48,.08,.115);
  plate('hoist', ochre, 0,.84,0,.29,.22,.22,.052);
  box('cable', iron, 0,.6,0,.04,.3,.04);
  bar('hook', ochre, 0,.46,.062,.397,0,.045,.061);
  bar('claw', ochre, .05,.395,.12,.46,0,.044,.061);
  studs('gudgeons', [-.7,.7],.984,.231);
  ticks('gantry',-.7,.7,1.029,.226,7,.07);
}

function guard({ box, plate, studs, ticks, part }) {
  box('skirt', iron, 0,.06,0,.6,.12,.6);
  box('body', petrol, 0,.42,0,.52,.72,.52);
  box('roof', steel, 0,.83,0,.68,.09,.68);
  vent(box,-.1,.875,-.119);
  serviceBands(part,.112,.877,-.34,.68,red);
  box('visor', seam, 0,.63,0,.552,.185,.552);
  for (const s of sides) {
    for (const t of sides) box('corner_'+s+'_'+t, ochre, s*.26,.44,t*.26,.06,.82,.06);
    box('side_window_'+s, milk, s*.282,.62,0,.016,.089,.28,'glowCyan');
  }
  box('slit', milk, 0,.62,.279,.34,.1,.026,'glowCyan');
  plate('door', iron, -.075,.32,.27,.28,.405,.035,.04);
  box('slot', ochre, -.08,.41,.297,.17,.047,.026);
  box('shutter', seam, -.08,.415,.312,.12,.019,.01);
  box('call_box', red, .143,.36,.284,.086,.145,.053);
  studs('call_button', [.143],.385,.312);
  ticks('guard',-.3,.3,.875,.34,5,.06);
}

const sag = x => .739 + .22*x*x;
function laundry({ box, tube, bar, part, ticks }) {
  for (const s of sides) {
    tube('pole_'+s, petrol, s*.8,0,.04,.86,.05,.035);
    box('foot_'+s, iron, s*.8,.025,0,.2,.05,.2);
    box('cap_'+s, ochre, s*.8,.88,0,.09,.07,.09);
  }
  // Four pegs tug the cable down. The last one has a single sock.
  const pegs = [-.8,-.6,-.2,.2,.6,.8];
  for (let i = 0; i < 5; i++) {
    const x = pegs[i], end = pegs[i+1];
    bar('line_'+i, steel, x,sag(x),end,sag(end),0,.028,.03);
  }
  for (let i = 0; i < 4; i++) {
    const x = pegs[i+1], y = sag(x);
    box('peg_'+i, ochre, x,y,0,.044,.091,.061);
    if (i === 3) {
      box('cloth_3', red, x,y-.114,0,.084,.23,.037,'cloth');
      box('toe', red, x+.041,y-.237,0,.166,.076,.037,'cloth');
      box('cuff', milk, x,y-.055,0,.09,.038,.042,'cloth');
      continue;
    }
    const b = part('cloth_'+i,'cloth'), color = [jade,milk,red][i];
    // Front and back share the turned hem. Fold shadows alternate across it.
    const edge = j => {
      const u = (j-2)*.067, v = j%2 ? .026 : -.019;
      return [[x+u,y-.13*Math.abs(u),v*.31],[x+u+.022,y-.39-.045*i,v],
        [x+u+.025,y-.425-.045*i,v+.004]];
    };
    for (let j = 0; j < 4; j++) {
      const left = edge(j), right = edge(j+1);
      for (let k = 0; k < 2; k++) {
        const panel = [left[k],left[k+1],right[k+1],right[k]];
        b.face(panel,k ? petrol : color,j%2 ? .73 : 1);
        b.face([panel[0],panel[3],panel[2],panel[1]],k ? petrol : color,.81);
      }
    }
  }
  ticks('dry',-.7,.7,x => sag(x)+.012,.013,5,.05,'glowCyan');
}

function cage({ box, plate, bar, ticks }) {
  for (const s of sides) {
    for (const t of sides) box('post_'+s+'_'+t, ochre, s*.55,.43,t*.4,.07,.86,.07);
    for (const y of [.08,.45,.85]) {
      box('railx_'+s+'_'+y, iron, 0,y,s*.4,1.2,.06,.06);
      box('railz_'+s+'_'+y, iron, s*.55,y,0,.06,.06,.86);
    }
    bar('stay_'+s, steel, s*.55,.12,0,.83,-.4,.047,.045);
  }
  box('pallet', seam, 0,.08,0,1.09,.088,.762);
  for (const [id,color,x,y,w,h] of [['a',petrol,-.25,.305,.45,.37],['b',red,.255,.29,.43,.34],['c',jade,-.18,.633,.35,.29]]) {
    plate('crate_'+id,color,x,y,0,w,h,.51,.031);
    for (const s of sides) box('strap_'+id+s, milk, x+s*w*.31,y,0,.032,h+.008,.522);
    box('manifest_'+id, seam, x,y+.04,.26,.12,.046,.013);
  }
  box('hasp', ochre, 0,.45,.396,.106,.166,.078);
  ticks('cage',-.55,.55,.88,.405,6,.06);
}

function mast({ tube, box, bar }) {
  tube('base', iron, 0,0,0,.12,.22,.16,'enamel',10);
  tube('socket', rust, 0,0,.12,.21,.106,.08);
  tube('pole', jade, 0,0,.165,1.24,.06,.035);
  tube('collar', ochre, 0,0,.915,.985,.09);
  tube('band', milk, 0,0,.53,.57,.075,.075,'glowCyan');
  box('arm', iron, .18,1.2,0,.5,.05,.05);
  bar('knee', petrol, 0,.95,.29,1.2,0,.045,.046);
  tube('head', ochre, .38,0,1.08,1.184,.10,.045);
  tube('bulb', milk, .38,0,1.008,1.085,.049,.072,'glowAmber');
  tube('guard', iron, .38,0,.992,1.014,.052);
  for (const s of sides) bar('rib_'+s, iron, .38+s*.049,1,.38+s*.082,1.09,0,.012,.014);
  tube('finial', ochre, 0,0,1.218,1.305,.054,.038);
}

function hatch({ box, plate, part, bar, studs, ticks }) {
  for (const s of sides) box('jamb_'+s, iron, s*.32,.425,0,.08,.85,.14);
  box('lintel', ochre, 0,.89,0,.72,.08,.14);
  box('threshold', iron, 0,.06,0,.72,.12,.2);
  box('seal', seam, 0,.48,0,.56,.74,.054);
  plate('door', jade, 0,.48,.039,.535,.713,.063,.08);
  plate('boss', iron, 0,.44,.074,.305,.305,.03,.085);
  const b = part('wheel'), rim = [];
  for (let i = 0; i < 16; i++) {
    const a = i*Math.PI/8;
    rim.push([[.135,.098],[.184,.098],[.184,.139],[.135,.139]]
      .map(([r,z]) => [r*Math.cos(a),.44+r*Math.sin(a),z]));
  }
  for (let i = 0; i < rim.length; i++) {
    const left = rim[i], right = rim[(i+1)%rim.length];
    for (let j = 0; j < 4; j++) {
      const k = (j+1)%4;
      b.face([left[j],right[j],right[k],left[k]], j === 2 ? red : rust);
    }
  }
  for (const i of [0,5,11]) {
    const [x,y] = rim[i][0];
    bar('spoke_'+i, red, 0,.44,x*1.12,.44+(y-.44)*1.12,.115,.029,.03);
  }
  plate('hub', ochre, 0,.44,.115,.095,.095,.07,.026);
  for (const y of [.25,.65]) box('hinge_'+y, steel, -.28,y,.082,.13,.097,.05);
  studs('lintel_fixings', [-.3,.3],.9,.071);
  box('pressure_scale', seam, 0,.735,.078,.286,.073,.021);
  for (let i = 0; i < 5; i++) box('pressure_'+i, i === 4 ? red : milk,
    -.106+.053*i,.723+.006*i,.09,.029,.018+.012*i,.009);
  ticks('hatch',-.3,.3,.114,.098,5,.06);
}

function hammock({ box, tube, part, bar, ticks }) {
  for (const s of sides) {
    for (const t of sides) tube('leg_'+s+'_'+t, petrol, s*.75,t*.2,0,.68,.045,.03);
    box('bar_'+s, ochre, s*.75,.68,0,.05,.05,.5);
    box('tie_'+s, milk, s*.75,.72,0,.08,.05,.08,'glowPale');
  }
  // Webbing, edge tape and marker lamps share the same eight spans.
  const edge = i => .44 + .015*(i-4)**2;
  const section = i => [-.21,-.155,0,.155,.21].map(z =>
    [(i-4)*.1875,edge(i)-(.21-Math.abs(z))*(1-Math.abs(i-4)/4)*.58,z]);
  for (let i = 0; i < 8; i++) {
    const b = part('net_'+i,'cloth'), a = section(i), c = section(i+1);
    for (let j = 0; j < 4; j++) {
      const panel = [a[j],a[j+1],c[j+1],c[j]];
      const color = j === 0 || j === 3 ? ochre : i === 1 || i === 6 ? milk : petrol;
      b.face(panel, color);
      b.face([panel[0],panel[3],panel[2],panel[1]], color,.68);
    }
    bar('hem_'+i, rust, a[4][0],edge(i),c[4][0],edge(i+1),.218,.03,.035);
  }
  ticks('ham',-.5625,.5625,x => .45+.015*(x/.1875)**2,.235,7,.07);
}

function stairs({ box, bar, ticks, part }) {
  for (let i = 0; i < 6; i++) {
    const x = -.75+i*.24, y = .12+i*.14;
    box('step_'+i, petrol, x,y,0,.28,.05,.4);
    box('nosing_'+i, ochre, x-.12,y+.022,0,.04,.017,.4);
    if (i%2) box('rail_'+i, ochre, x,y+.145,.2,.04,.35,.04);
  }
  for (const s of sides) {
    box('shoe_'+s, rust, -.785,.045,s*.212,.22,.09,.066);
    bar('stringer_'+s, iron, -.86,.052,.47,.828,s*.21,.073,.06);
    box('plet_'+s, iron, .88,.43,s*.2,.07,.86,.07);
    bar('stay_'+s, steel, .88,.46,.51,.84,s*.2,.055,.048);
  }
  box('platform', iron, .68,.86,0,.5,.06,.5);
  serviceBands(part,.664,.892,-.25,.405,ochre);
  bar('handrail', ochre, -.76,.432,.45,1.138,.2,.04,.046);
  box('endpost', ochre, .88,.99,.2,.04,.30,.04);
  box('landing_rail', ochre, .665,1.132,.2,.466,.036,.046);
  ticks('stair',.48,.88,.891,.25,4,.06);
}

// Stencilled air ration tariff. Runs of ink sit directly on the enamel.
const tariff = ['010 111 110   010 111','101 010 101   111 100',
                '111 010 110   110 111','101 010 101   011 001','101 111 101   010 111'];
function board({ box, plate, part, studs, ticks }) {
  for (const s of sides) {
    box('leg_'+s, iron, s*.38,.17,0,.07,.34,.07);
    box('foot_'+s, rust, s*.38,.024,0,.158,.048,.09);
  }
  plate('board', petrol, 0,.55,0,.95,.55,.07,.049);
  box('topbar', ochre, 0,.864,0,1,.083,.09);
  studs('topbar_studs', [-.454,.454],.873,.046,.015);
  const b = part('air_tariff');
  for (let i = 0; i < tariff.length; i++) {
    for (const run of tariff[i].matchAll(/1+/g)) {
      const x = -.3135+run.index*.033, y = .782-i*.035, end = x+run[0].length*.033;
      b.face([[x,y-.035,.036],[end,y-.035,.036],[end,y,.036],[x,y,.036]],milk);
    }
  }
  // A line of tear-off tickets. Only the red overdue docket has tabs left.
  for (let i = 0; i < 4; i++) {
    const x = -.311+i*.207, y = .444 + (i%2)*.027;
    box('slip_'+i, [milk,ochre,milk,red][i], x,y,.039,.179,.188,.01,'paper');
    box('pin_'+i, iron, x,y+.075,.047,.022,.022,.01);
    box('stamp_'+i, i === 3 ? milk : petrol, x,y+.02,.046,.123,.03,.005);
  }
  for (let i = 0; i < 4; i++) box('tab_'+i, milk, .249+i*.041,.358,.04,.032,.049,.011,'paper');
  ticks('notice',-.4,.4,.905,.044,5,.05,'glowCyan');
}

function heater({ box, plate, tube, studs, ticks }) {
  plate('backplate', petrol, 0,.48,-.3,1.15,.95,.1,.074);
  box('plinth', iron, 0,.05,0,.9,.1,.52);
  plate('body', red, 0,.41,-.022,.8,.62,.46,.065);
  plate('face', seam, 0,.43,.217,.66,.46,.04,.05);
  for (let i = 0; i < 5; i++) {
    const x = -.24+i*.12;
    box('slit_'+i, milk, x,.43,.243,.07,.34,.018,'glowAmber');
  }
  for (const s of sides) box('grille_'+s, iron, 0,.43+s*.092,.253,.691,.031,.034);
  tube('stack', ochre, .22,-.08,.71,1.02,.11,.09);
  tube('stackcap', iron, .22,-.08,1.01,1.065,.13);
  // Someone still warms their tea on the grille.
  tube('mug', milk, -.185,-.012,.72,.865,.068,.082);
  tube('tea', 0x593427, -.185,-.012,.863,.867,.066);
  box('handle', milk, -.304,.794,-.012,.021,.096,.032);
  for (const y of [.753,.83]) box('lug_'+y, milk, -.28,y,-.012,.068,.019,.032);
  tube('pipe', steel, -.48,.1,.112,.677,.051);
  for (const y of [.15,.627]) box('elbow_'+y, rust, -.432,y,.1,.19,.085,.091);
  studs('fixings', [-.47,.47],.82,-.249,.029);
  box('mantel', iron, 0,.706,.21,.76,.045,.1);
  ticks('heater',-.3,.3,.73,.246,6,.06);
}

const recipes = { bunk_row: bunks, window_strip: windows, gantry, guard_post: guard,
  drying_line: laundry, cargo_cage: cage, lamp_mast: mast, hatch_door: hatch,
  hammock_net: hammock, stair_gantry: stairs, notice_board: board, heater_grille: heater };

function panel({ box, ticks }) {
  box('panel', petrol, 0,.28,0,1,.5,.3);
  ticks('panel',-.45,.45,.53,.15,5,.06);
}

export function finishHabitationPart(root, stem, radius, materials) {
  const key = Object.hasOwn(recipes, stem) ? stem : 'panel';
  if (!cache.has(key)) {
    const kit = tools(key);
    (recipes[key] || panel)(kit);
    cache.set(key, Array.from(kit.batches, ([material,b]) => [material,b.finish()]));
  }
  for (const [material,geometry] of cache.get(key)) {
    const mesh = new THREE.Mesh(geometry, materials[material]);
    mesh.name = geometry.userData.parts[0].name;
    mesh.scale.setScalar(radius / geometry.userData.units);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  return root;
}
