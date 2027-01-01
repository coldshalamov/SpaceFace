import { strike, swept } from './climbCrane.js';

export function buildQueue(c) {
  c.barges = [26,-23,31,-26,24].map((x,i) => c.w.add({
    make:'oreHold', x, y:0, z:-2200-i*117, half:[12,9,42],
  }));
}

export function queue(c,p,dt) {
  const j=c.jib;
  for (const b of c.barges) {
    if (b.at !== null) continue;
    const side = Math.sign(b.x);
    const inPath = (x,z,r) => Math.abs(b.x-x)<12+r && Math.abs(b.z-z)<42+r;
    const broadside = b.z-p.pos.z;
    const shove = inPath(p.pos.x,p.pos.z,10);
    const hit = swept(j,b.x,b.z,12) || [-32,32].some(d => swept(j,b.x,b.z+d,12));
    let pursuer=false;
    for (const ship of c.cutters) {
      if (ship.at !== null) continue;
      if (ship.side===side && broadside > -115 && broadside < 30) {
        ship.vx += (b.x-ship.x)*dt*9;
      }
      if (inPath(ship.x,ship.z,5)) {
        strike(c,ship,-side*30,-14);
        pursuer=true;
      }
    }
    if (!(pursuer || hit || shove)) continue;
    strike(c,b,-side*45,-12);
    for (const ore of c.w.pieces) {
      if (ore.source!==b.id) continue;
      const n=ore.index;
      ore.weightless=true;
      ore.vx=-side*(6+16*(n*.618%1));
      ore.vy=4*Math.sin(n*11);
      ore.vz=13*Math.cos(n*7)-6;
      ore.size=.55+1.65*(n*.37%1);
    }
    if (hit) j.spin*=-.68;
  }
  // Heavy chunks transfer momentum to a following ship or the pilot.
  for (const ore of c.w.pieces) {
    if (ore.make!=='oreHold' || Math.abs(ore.y)>6 || ore.hit) continue;
    if (Math.hypot(ore.x-p.pos.x,ore.z-p.pos.z)<7+ore.size) {
      p.vel.x+=ore.vx*.06;
      ore.vz=-37;
      ore.hit++;
    }
    for (const ship of c.cutters) {
      if (ship.at===null && Math.hypot(ship.x-ore.x,ship.z-ore.z)<5+ore.size) {
        strike(c,ship,ore.vx,-22);
        ore.hit++;
      }
    }
  }
}
