// The Line leaves the winch below this low swivel on the upper deck, which
// is its telltale. The two fingers follow the pull, with another
// illuminated anchor seated in the back of the casting at each upgrade.
import { Matrix4, Vector3 } from 'three';
import { gunSteelMaterial as metal, gunLensMaterial as glass } from './fittedGuns.js';
import { Surface } from './machinedSurface.js';
import { getGeometry } from './visualResources.js';

const black = 0x080f14, iron = 0x263744, gunmetal = 0x455663;
const lip = 0x7c979d, silver = 0xbcd4cf, amber = 0xdc7828;
const end = Math.PI*2;
export const PAD_BEARINGS = Object.freeze([Math.PI, Math.PI-.52, Math.PI+.52, Math.PI-1.04, Math.PI+1.04]);
const p = (r,y,a) => [r*Math.cos(a),y,-r*Math.sin(a)];

// The pilot's Rope is wound on every drum marked here, and turns it by the length
// that runs out over its radius (in its own model's units). `way` is the way
// round it goes as line leaves it.
const axles = { y:new Vector3(0,1,0), z:new Vector3(0,0,1) };
export function markLineDrum(node, radius, way, axle='z') {
  node.userData.animated = true;
  node.userData.lineDrum = { radius, way, axle, angle:0 };
}
export function turnLineDrum(node, radians) {
  const drum = node.userData.lineDrum;
  drum.angle = (drum.angle + drum.way*radians) % end;
  node.quaternion.setFromAxisAngle(axles[drum.axle], drum.angle);
}

// A lathed shell with returned lips and dark recesses. Only the thin
// glass strips and the pupil carry the fitted head's colour.
function turn(out, profile, sides=20) {
  let old;
  for (const [r,y,tint,shadow=.78] of profile) {
    const next = Array.from({ length:sides }, (_,i) => p(r,y,i*end/sides));
    if (old) out.sleeve(old, next, tint, shadow);
    old = next;
  }
}

function blade(out, a, b, foot, crown, tint, edge, base=iron) {
  const [r0,r1,y0] = foot, [r2,r3,y1] = crown;
  const A=p(r0,y0,a), B=p(r1,y0,a), C=p(r1,y0,b), D=p(r0,y0,b);
  const E=p(r2,y1,a), F=p(r3,y1,a), G=p(r3,y1,b), H=p(r2,y1,b);
  out.face([A,B,F,E], base, 1, [.18,.34,1,.56]);
  out.face([B,C,G,F], edge, 1, [.22,.22,1,1]);
  out.face([C,D,H,G], base, 1, [.34,.18,.56,1]);
  out.face([D,A,E,H], base, .38);
  out.face([E,F,G,H], tint, 1, [.31,1,1,.48]);
}

// The wound drum under the swivel. Copper covers one half and leaves the other
// dark, so the turn reads between the ribs even at the winch's full rate.
export const DECK_DRUM_RADIUS = .396;
function woundDrum() {
  const skin = new Surface(), step = end/24, r = DECK_DRUM_RADIUS;
  for (let i=0; i<24; i++) {
    const a=i*step, b=a+step;
    const tint = i>=12 ? black : i%4===3 ? iron : amber;
    skin.face([p(r,.001,a),p(r,.001,b),p(r+.002,.048,b),p(r+.002,.048,a)],tint);
    skin.face([p(r+.002,.048,a),p(r+.002,.048,b),p(.33,.052,b),p(.33,.052,a)],tint);
  }
  return skin.geometry(true);
}

// The two cheeks grip the pull indicator. The working edges on the
// inside of the slot have lost their paint, the heels run into the race.
function jaw(out, side) {
  const at=side*.38;
  const ring=(y,root,tip,w)=>[
    p(root,y,at-w*.62), p(root+.036,y,at-w), p(tip-.039,y,at-w),
    p(tip,y,at-w*.63), p(tip,y,at+w*.63), p(tip-.039,y,at+w),
    p(root+.036,y,at+w), p(root,y,at+w*.62),
  ];
  const foot=ring(.022,.26,.445,.18);
  const shoulder=ring(.118,.227,.493,.178);
  const crown=ring(.146,.244,.476,.136);
  const wear=side>0 ? 1 : 5;
  const exposed=[.28,.47,.96,1,1,.96,.47,.28];
  for (let i=0;i<8;i++) {
    const j=(i+1)%8, a=exposed[i], b=exposed[j];
    out.face([foot[i],foot[j],shoulder[j],shoulder[i]],
      i===wear ? lip : gunmetal, 1, [.13,.13,b,a]);
    out.face([shoulder[i],shoulder[j],crown[j],crown[i]],
      i===wear || i===3 ? silver : lip, 1, [a*.69,b*.69,b,a]);
  }
  out.face(crown, silver, .82, exposed);
  // A black grip at the tip and the remaining enamel by the pivot.
  const mark=(r,a)=>p(r,.148,at+a);
  out.face([mark(.31,-.125),mark(.362,-.125),mark(.39,.125),mark(.338,.125)],
    amber,1,[.5,.91,1,.73]);
  out.face([mark(.391,-.068),mark(.464,-.068),mark(.464,.068),mark(.405,.068)],
    black);
}

function swivel() {
  const skin = new Surface();
  turn(skin, [
    [.32,-.17], [.398,-.016,iron,.22], [.386,-.01,black], [.384,.04,gunmetal],
    [.316,.04,iron,.42], [.30,.075,black], [.294,.103,gunmetal,.29],
    [.267,.111,lip,1.15], [.238,.111,iron], [.224,.084,black],
    [.217,.043,iron,1.7], [.166,.043,black], [.142,.118,lip,.23],
    [.119,.119,iron], [.114,.052,black], [.01,.052,black],
  ], 16);
  // Ribs round the ports. The wound drum turns behind them, and behind the glass in every other one.
  for (let i=0; i<12; i++) {
    const at=i*end/12;
    blade(skin,at-.164,at+.164,[.318,.43,-.015],[.328,.407,.069],
      i%2===0?gunmetal:iron, gunmetal);
  }
  // Long split jaws are the bearing indication. The rear arc stays low
  // so a small hull can roll beneath the camera without hiding its guns.
  for (const side of [-1,1]) jaw(skin,side);
  return skin.geometry(true);
}

function lensSurface() {
  const lens = new Surface();
  turn(lens, [[.196,.046],[.19,.079,0xa4c0da],[.169,.077,0xffffff]],16);
  turn(lens, [[.115,.061],[.098,.106,0x9fc9e8],[.056,.146,0xffffff],[.003,.15,0xffffff]],12);
  for(let i=0;i<6;i++){
    const at=i*end/6+end/24;
    const edge=(r,y,a)=>p(r,y,at+a);
    lens.face([edge(.404,.001,-.072),edge(.404,.001,.072),edge(.404,.026,.072),edge(.404,.026,-.072)],0xacd4df);
  }
  const sector = [-.16,.16];
  lens.face([p(.222,.113,sector[0]),p(.396,.114,0),p(.222,.113,sector[1])],0xffffff,1.75);
  return lens;
}

function anchor(contact, bearing) {
  blade(contact,bearing-.128,bearing+.128,[.307,.392,.066],[.314,.383,.092],0xffffff,0x83a5c1);
  return contact;
}

// The ship modeller and combat VFX use the same two material families.
// The rig will clone each finish once and own the animated light colour.
const identity = new Matrix4();
function part(name, build, material) {
  const geometry = getGeometry('line:'+name,build);
  return { name, geometry, material, matrix:identity };
}

export function lineWinchPart(key) {
  return { seated:true, primitives:key==='swivel' ? [
    part('Line bearing',swivel,metal), part('Line drum',woundDrum,metal),
    part('Line pupil',()=>lensSurface().geometry(false),glass),
  ] : [part('Line anchor',()=>anchor(new Surface(),0).geometry(false),glass)] };
}

// The head and pads share their XZ scale, so the former Y rotations can be
// baked into the same polar coordinates. Only the private eye changes range.
export function createLineWinchHead() {
  const surface = lensSurface();
  const pupilIndexCount = surface.indices.length;
  for (const bearing of PAD_BEARINGS) anchor(surface, bearing);
  const eye = surface.geometry(false);
  const padIndexCount = (eye.index.count - pupilIndexCount) / PAD_BEARINGS.length;
  return { seated:true, eye, pupilIndexCount, padIndexCount, primitives:[
    part('Line bearing',swivel,metal), part('Line drum',woundDrum,metal),
    { name:'Line pupil', geometry:eye, material:glass, matrix:identity },
  ] };
}

// [fore-aft, height, size] on the LOD0 production hulls, in normalized ship
// radii. The head stands on the plating directly over the winch mouth the Rope
// leaves by. Three stay clear of it: the Hitch's own capstan and the Hawser's
// slip hook are already modelled there, and the Saucer's mouth is under its belly.
export const LINE_DECK = Object.freeze({
  ship_kestrel: [-.195,.14,1], ship_wasp: [-.371,.113,.81],
  ship_mule: [-.356,.115,1.14], ship_saucer: [-.35,.091,.76],
  ship_drifter: [-.352,.144,.91], ship_pelican: [-.374,.196,.94],
  ship_hornet: [-.431,.132,.83], ship_hawser: [-.259,.108,1.06],
  ship_ironback: [-.379,.16,1.05], ship_atlas: [-.39,.108,1.02],
  ship_ranger: [-.326,.133,.87], ship_bastion: [-.408,.162,.96],
  ship_warden: [-.401,.217,.78], ship_colossus: [-.384,.198,.87],
  ship_leviathan: [-.388,.329,.75],
});
