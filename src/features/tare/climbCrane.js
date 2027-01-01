import { MAKE } from './breakage.js';

export function buildCrane(c) {
  const { w } = c;
  const add = (make,x,z,half) => w.add({ make, x, y:0, z, half, internal:true });
  c.foot = add('leg',-32,-1850,[4,24,4]);
  c.bridle = add('strap',0,-1850,[21,2,2]);
  w.holds(c.bridle,c.foot);
  c.jib = { x:0, z:-1850, angle:0, vx:0, vz:0, spin:0 };
  c.cutters = Array.from({ length:6 }, (_,i) => {
    const side = i%2 ? 1 : -1;
    const b = add('drawer',side*(55+i*6),-1890-i*18,[5,2,3]);
    return Object.assign(b,{ side, i, vx:0, vz:0 });
  });
}

export function strike(c,t,x,z) {
  c.w.hurt(t,MAKE[t.make].take*2,t,{ x,y:3,z });
}

export function swept(j,x,z,r) {
  const dx=x-j.x, dz=z-j.z, a=Math.cos(j.angle), b=Math.sin(j.angle);
  const u=Math.max(-21,Math.min(21,dx*a-dz*b));
  return Math.hypot(dx-a*u,dz+b*u) < r+2;
}

export function crane(c,p,input,dt) {
  const j=c.jib, gap=1850+p.pos.z, aim=input.aimWorld;
  if (c.bridle.at === null) {
    const grab = input.rope && Math.hypot(j.x-p.pos.x,gap)<112;
    if (grab || swept(j,p.pos.x,p.pos.z,10) || gap < -22) {
      strike(c,c.bridle,0,-25);
      if (grab) j.taken=true;
      else if (gap>=-22) c.hit=c.now;
      j.spin=grab ? 2.8 : -1.6;
      j.vz=-29;
    }
  } else {
    if (j.taken && !j.released) {
      const bearing=Math.atan2((aim?.x ?? 0)-p.pos.x,p.pos.z-(aim?.z ?? j.z));
      const dx=34*Math.sin(bearing), dz=-34*Math.cos(bearing);
      j.vx += dt*(9*(p.pos.x+dx-j.x) + 5*(p.vel.x-j.vx));
      j.vz += dt*(9*(p.pos.z+dz-j.z) + 5*(p.vel.z-j.vz));
      j.spin += dt*(2.8 + 2*input.moveX - j.spin)*4;
      if (input.fire || gap < -435) {
        j.released=true;
        j.vx+=dx; j.vz+=dz;
      }
    }
    j.x+=j.vx*dt; j.z+=j.vz*dt; j.angle+=j.spin*dt;
  }
  if (Math.hypot(p.pos.x+32,gap)<12) strike(c,c.foot,18,-10);
  if (gap>230) return;
  if (c.quiet) {
    for (const b of c.cutters) if (b.at===null) c.w.move(b,b.x+b.side*dt*45,0,b.z+dt*12);
    return;
  }
  for (const b of c.cutters) {
    if (b.at !== null) continue;
    const attack = gap < 128-b.i*11;
    // The rear pair take the long way round the falling mast.
    const lead = b.i<4 ? 32+b.i*5 : gap > -215 ? -61 : 24;
    const wide = b.i>=4 && gap > -215;
    const tx=attack ? p.pos.x+b.side*(wide ? 37 : 10+5*Math.sin(c.distance*.06+b.i)) : b.side*36;
    const tz=attack ? p.pos.z-lead : -1850-b.i*8;
    const speed=Math.min(2,49/Math.max(.1,Math.hypot(tx-b.x,tz-b.z)));
    b.vx+=dt*4*((tx-b.x)*speed-b.vx);
    b.vz+=dt*4*((tz-b.z)*speed-b.vz);
    c.w.move(b,b.x+b.vx*dt,0,b.z+b.vz*dt);
    if (c.bridle.at!==null && swept(j,b.x,b.z,6)) strike(c,b,b.side*42,-35);
    else if (Math.hypot(p.pos.x-b.x,p.pos.z-b.z)<10) strike(c,b,b.side*28,-25);
  }
}
