// The Line runs through a keel fairlead. This low swivel on the upper
// deck is its telltale. The two fingers follow the pull, with another
// illuminated anchor seated in the back of the casting at each upgrade.
import { Matrix4 } from 'three';
import { gunSteelMaterial as metal, gunLensMaterial as glass } from './fittedGuns.js';
import { Surface } from './machinedSurface.js';
import { getGeometry } from './visualResources.js';

const black = 0x080f14, iron = 0x263744, gunmetal = 0x455663;
const lip = 0x7c979d, silver = 0xbcd4cf, amber = 0xdc7828;
const end = Math.PI*2;
const p = (r,y,a) => [r*Math.cos(a),y,-r*Math.sin(a)];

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
  out.face([A,B,F,E], base);
  out.face([B,C,G,F], edge, 1, [.44,.44,1,1]);
  out.face([C,D,H,G], base);
  out.face([D,A,E,H], base, .72);
  out.face([E,F,G,H], tint, 1, [.46,1,1,.7]);
}

function swivel() {
  const skin = new Surface();
  turn(skin, [
    [.32,-.17], [.398,-.016,iron], [.401,.016,black], [.387,.04,lip],
    [.316,.04,iron], [.30,.075,black], [.294,.103,gunmetal],
    [.267,.111,silver], [.238,.111,iron], [.224,.084,black],
    [.217,.043,gunmetal], [.166,.043,black], [.142,.118,lip],
    [.119,.119,iron], [.114,.052,black], [.01,.052,black],
  ], 16);
  // Three pairs of teeth expose a copper-wound drum between them.
  for (let i=0; i<12; i++) {
    const at=i*end/12;
    blade(skin,at-.188,at+.188,[.318,.43,-.015],[.338,.407,.069],
      i%3===0?lip:gunmetal, i%2===0?iron:black);
    const a=at+.213;
    blade(skin,a,a+.083,[.32,.407,.008],[.33,.418,.048],amber,amber);
  }
  // Long split jaws are the bearing indication. The rear arc stays low
  // so a small hull can roll beneath the camera without hiding its guns.
  for (const side of [-1,1]) {
    const a=side*.38-.16, b=a+.32;
    blade(skin,a,b,[.265,.445,.024],[.235,.493,.14],silver,gunmetal,iron);
    blade(skin,a+.012,b-.012,[.34,.41,.139],[.345,.39,.148],amber,lip);
    blade(skin,a+.079,b-.079,[.412,.494,.139],[.421,.48,.148],black,iron);
  }
  return skin.geometry(true);
}

function lenses() {
  const lens = new Surface();
  turn(lens, [[.196,.046],[.19,.079,0xa4c0da],[.169,.077,0xffffff]],16);
  turn(lens, [[.115,.061],[.098,.106,0x9fc9e8],[.056,.146,0xffffff],[.003,.15,0xffffff]],12);
  for(let i=0;i<6;i++){
    const at=i*end/6;
    const edge=(r,y,a)=>p(r,y,at+a);
    lens.face([edge(.402,.004,-.13),edge(.402,.004,.13),edge(.402,.023,.13),edge(.402,.023,-.13)],0xacd4df);
  }
  const sector = [-.16,.16];
  lens.face([p(.222,.106,sector[0]),p(.396,.107,0),p(.222,.106,sector[1])],0xffffff,1.75);
  return lens.geometry(false);
}

function anchor() {
  const contact = new Surface();
  blade(contact,-.128,.128,[.307,.392,.066],[.314,.383,.092],0xffffff,0x83a5c1);
  return contact.geometry(false);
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
    part('Line bearing',swivel,metal), part('Line pupil',lenses,glass),
  ] : [part('Line anchor',anchor,glass)] };
}

// Centreline heights on the LOD0 production hulls, in normalized ship
// radii. Leave the Saucer canopy, the Mule gun carriage and long bow
// weapons clear. Pads and head rotate about this same axle.
export const LINE_DECK = Object.freeze({
  ship_kestrel: [-.195,.14,1], ship_wasp: [-.29,.088,.81],
  ship_mule: [-.304,.114,1.14], ship_saucer: [-.35,.091,.76],
  ship_drifter: [-.296,.124,.91], ship_pelican: [-.234,.201,.94],
  ship_hornet: [-.28,.124,.83], ship_hawser: [-.259,.108,1.06],
  ship_ironback: [-.18,.131,1.05], ship_atlas: [-.342,.083,1.02],
  ship_ranger: [-.31,.09,.87], ship_bastion: [-.249,.223,.96],
  ship_warden: [-.403,.144,.78], ship_colossus: [-.105,.138,.87],
  ship_leviathan: [-.147,.20,.75],
});
