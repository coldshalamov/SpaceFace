import * as T from 'three';
import { at } from './kit.js';
import { tunnel } from '../weigh/tunnel.js';
import { centre, alcove, verge } from '../weigh/bore.js';
import { stock, lights } from '../weigh/stock.js';
import { vapour } from '../weigh/air.js';

// A stationary presentation of the inbound rolling stock. The buckled
// wagons foul the left rail, leaving the centre of the bore passable.
function wreck(road, freight) {
  for (const [i,z] of [-674,-653,-631,-609].entries()) {
    const car = at(road, freight.car(i), centre(z)-[13,14,17,17][i], 0, z);
    car.rotation.set(0,[-.84,.34,-.09,0][i],[1.28,-.39,.06,0][i],'YXZ');
  }
}

export function returnRoad(root, k, site) {
  const road = at(root, new T.Group());
  const steel = k.cells[0].material;
  // The room is prepared during the Well, before the simulation changes beat.
  const outbound = { pilot: site.pilot, beat: { id: 'haulway' } };
  const run = tunnel(road, steel, k.roadCast, outbound, k.rock);
  // Kill the train's headlight and leave only the low emergency circuit.
  road.traverse(m => {
    if (m.isLight) m.visible = false;
    if (!m.isInstancedMesh || !m.material.emissiveIntensity || m.material.emissiveIntensity < 2) return;
    m.material.emissive.setHex(0xff1806);
    m.material.color.setHex(0x612219);
    m.material.emissiveIntensity = m.count > 24 ? .05 : 1.55;
  });
  wreck(road,k.roadCast.fleet);
  lights(road,0xffba68,[[0,9,-510,2.3,.54,.42]]);
  const steam = vapour(road, k.smoke);
  const { box, finish } = stock(road, steel);
  const lamps = [];
  for (let i=0; i<52; i++) {
    if (!alcove(i)) continue;
    const side = verge(i), z = -1000+i*10;
    for (let j=0; j<2+i%3; j++) {
      const x = centre(z)+side*(22.5+j*.29), depth = z-1.38+j*.89;
      const h = .92+.14*Math.sin(j+i);
      box(4, x,h,depth, .52,1.02,.64, side*.14);
      box(2, x-side*.12,h+.72,depth, .4,.46,.38);
      for (const s of [-1,1]) {
        box(3,x,.13,depth+s*.18,.27,.96,.25);
        box(1,x-side*.33,h+.18,depth+s*.4,.72,.2,.22,-side*.38);
      }
      if (!j) lamps.push([x-side*.78,h+.35,depth+.4,.28,.26,.23]);
    }
  }
  for (let j=0; j<7; j++) {
    const z = -985+j*70;
    box(2,centre(z)+21,7.72,z,2.68,.59,.65,.36);
    box(0,centre(z)+19.84,7.31,z,.32,.94,.94,.36);
  }
  finish();
  const torches = lights(road,0xffce83,lamps);
  road.visible = false;
  return (now,camera) => {
    const p = site.pilot.pos;
    road.visible = !!site.out && p.z < -210;
    if (!road.visible) return;
    run(now,true,camera.position.z);
    torches.material.emissiveIntensity = 3.2+.52*Math.sin(9*now);
    steam(now,p.z-89,0);
  };
}
