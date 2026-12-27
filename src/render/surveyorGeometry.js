// Native Surveyor instrument: formed prism cladding, supported receivers and an articulated scanner.
// Final shared geometry only; no external asset or original triangle-order dependency.
const cache=new WeakMap();
const sub=(a,b)=>[a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
// Each material lane compacts its own float32 corners in order. The lookup
// chooses a bucket only. All nine float32 values must match bit for bit, including
// signed zero, so a coincident edge never borrows another face's normal or tint.
function writer(THREE, name) {
  // Write whole triangles directly to float32 scratch. Reserve enough for
  // the largest authored part, then grow if the design changes.
  let positions = new Float32Array(2048 * 9);
  let normals = new Float32Array(positions.length), colors = new Float32Array(positions.length);
  let end = 0;
  const palette = new Map();

  function grow(data) {
    const next = new Float32Array(data.length * 2);
    next.set(data);
    return next;
  }

  function vertex(point, nx, ny, nz, tint) {
    const i = end;
    positions[i] = point[0]; positions[i+1] = point[1]; positions[i+2] = point[2];
    normals[i] = nx; normals[i+1] = ny; normals[i+2] = nz;
    colors[i] = tint.r; colors[i+1] = tint.g; colors[i+2] = tint.b;
    end += 3;
  }

  function face(points, hint, color = 0xffffff, vertexNormals = null) {
    let a = points[0], b = points[1], c = points[2];
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const hx = aby * acz - abz * acy, hy = abz * acx - abx * acz, hz = abx * acy - aby * acx;
    if (!(hx || hy || hz) || !Number.isFinite(hx + hy + hz)) return;
    const reverse = hx * hint[0] + hy * hint[1] + hz * hint[2] < 0;
    const start = reverse ? points.length - 1 : 0, step = reverse ? -1 : 1;
    a = points[start];
    let tint = palette.get(color);
    if (!tint) palette.set(color, tint = new THREE.Color(color));
    for (let k = 1, i = start + step; k < points.length - 1; k++, i += step) {
      b = points[i]; c = points[i + step];
      let nx = hx, ny = hy, nz = hz;
      if (k > 1 || reverse) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
      }
      const length = Math.hypot(nx, ny, nz);
      if (!length || !Number.isFinite(length)) continue;
      if (end === positions.length) {
        positions = grow(positions); normals = grow(normals); colors = grow(colors);
      }
      if (vertexNormals) {
        const na = vertexNormals[start], nb = vertexNormals[i], nc = vertexNormals[i + step];
        vertex(a, na[0], na[1], na[2], tint);
        vertex(b, nb[0], nb[1], nb[2], tint);
        vertex(c, nc[0], nc[1], nc[2], tint);
      } else {
        const x = nx / length, y = ny / length, z = nz / length;
        vertex(a, x, y, z, tint);
        vertex(b, x, y, z, tint);
        vertex(c, x, y, z, tint);
      }
    }
  }

  function pack() {
    const p = positions, n = normals, c = colors;
    const pb = new Uint32Array(p.buffer), nb = new Uint32Array(n.buffer), cb = new Uint32Array(c.buffer);
    const count = end / 3, uv = new Float32Array(count * 2);
    const indices = count < 65535 ? new Uint16Array(count) : new Uint32Array(count);
    const buckets = new Uint32Array(2 ** Math.ceil(Math.log2(count * 2)));
    const mask = buckets.length - 1;
    const panels = name.endsWith('panels'), frame = name.endsWith('frame');
    let used = 0;
    for (let i = 0; i < end; i += 3) {
      const hash = Math.imul(pb[i], 31) ^ Math.imul(pb[i+1], 131) ^ Math.imul(pb[i+2], 521)
        ^ nb[i] ^ nb[i+1] ^ nb[i+2];
      let slot = (hash ^ hash >>> 16) & mask;
      let j;
      while (buckets[slot]) {
        j = buckets[slot] - 1;
        if (pb[j] === pb[i] && pb[j+1] === pb[i+1] && pb[j+2] === pb[i+2]
          && nb[j] === nb[i] && nb[j+1] === nb[i+1] && nb[j+2] === nb[i+2]
          && cb[j] === cb[i] && cb[j+1] === cb[i+1] && cb[j+2] === cb[i+2]) break;
        slot = (slot + 1) & mask;
      }
      if (!buckets[slot]) {
        // Compact in place. Every source corner that follows i is untouched.
        j = used * 3;
        buckets[slot] = j + 1;
        for (let k = 0; k < 3; k++) {
          p[j+k] = p[i+k]; n[j+k] = n[i+k]; c[j+k] = c[i+k];
        }
        // Keep a single projection plane across smooth panel normals and
        // the frame's fixed neutral sample under the shared cladding material.
        if (frame) {
          uv[used*2] = .873046875; uv[used*2+1] = .349609375;
        } else {
          const nx = Math.abs(n[j]), ny = Math.abs(n[j+1]), nz = Math.abs(n[j+2]);
          const top = panels || (ny >= nx && ny >= nz);
          uv[used*2] = (!top && nx >= nz ? p[j+2] : p[j]) * 1.05 + .5;
          uv[used*2+1] = (top ? p[j+2] : p[j+1]) * 1.05 + .5;
        }
        used++;
      }
      indices[i / 3] = j / 3;
    }
    return { packed: [p, n, c].map(a => a.subarray(0, used * 3)), uv: uv.subarray(0, used * 2), indices };
  }
  return { face, pack };
}
const rotate=(p,angle)=>[p[0]*Math.cos(angle)-p[2]*Math.sin(angle),p[1],p[0]*Math.sin(angle)+p[2]*Math.cos(angle)];
function panel(w,poly,bottom,top,bevel,angle=0,tint=0xc4d0c9,grade=0) {
  const cx=poly.reduce((s,p)=>s+p[0],0)/poly.length,cz=poly.reduce((s,p)=>s+p[1],0)/poly.length;
  const outer=y=>poly.map(p=>rotate([p[0],y-grade*p[0],p[1]],angle));
  const inner=y=>poly.map(p=>{const d=Math.hypot(p[0]-cx,p[1]-cz),x=p[0]+(cx-p[0])*bevel/d;return rotate([x,y-grade*x,p[1]+(cz-p[1])*bevel/d],angle);});
  const rings=[inner(bottom),outer(bottom+bevel),outer(top-bevel),inner(top)];
  w.face(rings[0],[0,-1,0],0x778980);w.face(rings[3],[0,1,0],tint);
  const center=rotate([cx,0,cz],angle);
  for(let k=0;k<3;k++) for(let i=0;i<poly.length;i++) {
    const j=(i+1)%poly.length,hint=sub(rings[k][i],center);hint[1]=k===0?-1:k===2?1:0;
    w.face([rings[k][i],rings[k][j],rings[k+1][j],rings[k+1][i]],hint,k===2?0xe4ebe2:k===0?0x7c8b82:0x9caea4);
  }
}
function box(w,x0,x1,y0,y1,z0,z1,color=0xb0beb5,xform=p=>p,topColor=color,botColor=color) {
  const p=(x,y,z)=>xform([x,y,z]),c=p((x0+x1)/2,(y0+y1)/2,(z0+z1)/2);
  const quad=(pts,col)=>{
    const mid=pts.reduce((s,q)=>[s[0]+q[0]/4,s[1]+q[1]/4,s[2]+q[2]/4],[0,0,0]);
    w.face(pts,sub(mid,c),col);
  };
  quad([p(x0,y1,z0),p(x1,y1,z0),p(x1,y1,z1),p(x0,y1,z1)],topColor);
  quad([p(x0,y0,z0),p(x0,y0,z1),p(x1,y0,z1),p(x1,y0,z0)],botColor);
  quad([p(x1,y0,z0),p(x1,y1,z0),p(x1,y1,z1),p(x1,y0,z1)],color);
  quad([p(x0,y0,z0),p(x0,y0,z1),p(x0,y1,z1),p(x0,y1,z0)],color);
  quad([p(x0,y0,z1),p(x1,y0,z1),p(x1,y1,z1),p(x0,y1,z1)],color);
  quad([p(x0,y0,z0),p(x0,y1,z0),p(x1,y1,z0),p(x1,y0,z0)],color);
}
function loft(w,rings,center,colors,capStart=null,capEnd=null,inward=false) {
  const n=rings[0].length;
  const meanOf=ring=>ring.reduce((s,q)=>[s[0]+q[0]/n,s[1]+q[1]/n,s[2]+q[2]/n],[0,0,0]);
  if(capStart!==null){const m0=meanOf(rings[0]),ref=rings.length>1?meanOf(rings[1]):center;w.face(rings[0],sub(m0,ref),capStart);}
  if(capEnd!==null){const last=rings.at(-1),ml=meanOf(last),ref=rings.length>1?meanOf(rings.at(-2)):center;w.face(last,sub(ml,ref),capEnd);}
  for(let k=0;k<rings.length-1;k++){
    const a=rings[k],b=rings[k+1],col=Array.isArray(colors)?colors[k]:colors;
    const ma=meanOf(a),mb=meanOf(b),segCenter=[(ma[0]+mb[0])/2,(ma[1]+mb[1])/2,(ma[2]+mb[2])/2];
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      const mid=[(a[i][0]+a[j][0]+b[i][0]+b[j][0])/4,(a[i][1]+a[j][1]+b[i][1]+b[j][1])/4,(a[i][2]+a[j][2]+b[i][2]+b[j][2])/4];
      const hint=sub(mid,segCenter);
      w.face([a[i],a[j],b[j],b[i]],inward?hint.map(v=>-v):hint,col);
    }
  }
}
function cylY(w,r0,r1,y0,y1,sides,cx=0,cz=0,color=0x94aa9d,capBot=color,capTop=color,phase=0,xform=p=>p) {
  const ring=(r,y)=>Array.from({length:sides},(_,i)=>{const a=i*2*Math.PI/sides+phase;return xform([cx+Math.cos(a)*r,y,cz+Math.sin(a)*r]);});
  loft(w,[ring(r0,y0),ring(r1,y1)],xform([cx,(y0+y1)/2,cz]),color,capBot,capTop);
}
function cylX(w,r0,r1,x0,x1,sides,cy=0,cz=0,color=0x94aa9d,cap0=color,cap1=color,phase=Math.PI/8,xform=p=>p) {
  const ring=(r,x)=>Array.from({length:sides},(_,i)=>{const a=i*2*Math.PI/sides+phase;return xform([x,cy+Math.sin(a)*r,cz+Math.cos(a)*r]);});
  loft(w,[ring(r0,x0),ring(r1,x1)],xform([(x0+x1)/2,cy,cz]),color,cap0,cap1);
}
function annularHousing(w,rOuter,rInner,bottom,top,sides=12,rTop=rOuter,color=0xb0beb5,innerColor=0x788b84,topColor=color,botColor=color,phase=0) {
  const ring=(r,y)=>Array.from({length:sides},(_,i)=>{const a=i*2*Math.PI/sides+phase;return [Math.cos(a)*r,y,Math.sin(a)*r];});
  const ob=ring(rOuter,bottom),ot=ring(rTop,top),ib=ring(rInner,bottom),it=ring(rInner,top);
  for(let i=0;i<sides;i++) {
    const j=(i+1)%sides,out=[ot[i][0]+ot[j][0],0,ot[i][2]+ot[j][2]];
    w.face([ob[i],ob[j],ot[j],ot[i]],out,color);
    w.face([ib[i],ib[j],it[j],it[i]],out.map(v=>-v),innerColor);
    w.face([ot[i],ot[j],it[j],it[i]],[0,1,0],topColor);
    w.face([ob[i],ob[j],ib[j],ib[i]],[0,-1,0],botColor);
  }
}
export function getSurveyorGeometries(THREE) {
  if(cache.has(THREE)) return cache.get(THREE);
  const b=writer(THREE,'surveyor-prism-panels'),f=writer(THREE,'surveyor-prism-frame');
  drawPrismCore(f);
  // Three broad service plates on each upper facet. Channels expose the darker recessed substrate.
  // Slightly wider reveals and chamfered lips let the prism core read as suspended inside its frame.
  const plateWeights=[[.82,.135,.045],[.485,.47,.045],[.35,.325,.325],[.485,.045,.47],[.82,.045,.135]];
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const axes=[[sx,0,0],[0,1,0],[0,0,sz]],normal=[sx/.85,1/.6,sz/.85],length=Math.hypot(...normal);
    const unit=normal.map(x=>x/length),originalNormal=[sx,1,sz].map(x=>x/Math.sqrt(3));
    for(let corner=0;corner<3;corner++){
      const base=plateWeights.map(weights=>{
        const raw=[0,0,0];
        for(let k=0;k<3;k++)for(let axis=0;axis<3;axis++)raw[axis]+=weights[k]*axes[(corner+k)%3][axis];
        for(let axis=0;axis<3;axis++)raw[axis]-=originalNormal[axis]*.016;
        return[raw[0]*.85,raw[1]*.6-.40,raw[2]*.85];
      });
      const center=[0,1,2].map(k=>base.reduce((s,p)=>s+p[k],0)/base.length);
      const inner=base.map(p=>p.map((v,k)=>center[k]+(v-center[k])*.94+unit[k]*.010));
      // Smooth crown gives each formed plate a broad manufactured highlight, preserving authored normals.
      const crown=.014,peak=center.map((v,k)=>v+unit[k]*(.010+crown));
      const middle=base.map(p=>p.map((v,k)=>center[k]+(v-center[k])*.47+unit[k]*(.010+crown*.75)));
      const normals=(fraction)=>base.map(p=>{
        const radial=p.map((v,k)=>(v-center[k])*.94),r2=dot(radial,radial);
        const raw=unit.map((v,k)=>v-radial[k]*2*crown*fraction/r2),length=Math.hypot(...raw);
        return raw.map(v=>v/length);
      });
      const edgeNormals=normals(1),midNormals=normals(.5);
      for(let i=0;i<base.length;i++){
        const j=(i+1)%base.length;
        b.face([peak,middle[i],middle[j]],unit,0xe0e5db,[unit,midNormals[i],midNormals[j]]);
        b.face([middle[i],inner[i],inner[j],middle[j]],unit,0xe0e5db,[midNormals[i],edgeNormals[i],edgeNormals[j],midNormals[j]]);
      }
      for(let i=0;i<base.length;i++){const j=(i+1)%base.length;b.face([base[i],base[j],inner[j],inner[i]],unit,0xb7c5ba);}
      // One cooling cassette per upper face: deep cavity, stepped flange and solid canted louver fins.
      if(corner===0){
        const tangent=sub(base[1],base[0]),tl=Math.hypot(...tangent),u=tangent.map(v=>v/tl),v=cross(unit,u);
        const point=(x,y,h)=>center.map((c,k)=>c+u[k]*x+v[k]*y+unit[k]*h);
        const ring=(x,y,h)=>[[-x,-y],[x,-y],[x,y],[-x,y]].map(([a,d])=>point(a,d,h));
        const outer=ring(.118,.059,.042),outerLo=ring(.116,.057,.010),inner=ring(.096,.041,.042),floor=ring(.096,.041,.025);
        f.face(floor,unit,0x1f3028);
        for(let i=0;i<4;i++){
          const j=(i+1)%4;
          b.face([outer[i],outer[j],inner[j],inner[i]],unit,0xa9bab0);
          f.face([outerLo[i],outerLo[j],outer[j],outer[i]],sub(outer[i],center),0x758b7f);
          f.face([inner[i],inner[j],floor[j],floor[i]],sub(center,inner[i]),0x6b8476);
        }
        // Four closed canted louver vanes expose dark ventilation gaps beneath their free edges.
        for(let index=0;index<4;index++){
          const x=-.072+index*.048;
          const top=[point(x-.014,-.035,.031),point(x+.014,-.035,.041),point(x+.014,.035,.041),point(x-.014,.035,.031)];
          const bot=[point(x-.014,-.035,.026),point(x+.014,-.035,.036),point(x+.014,.035,.036),point(x-.014,.035,.026)];
          b.face(top,unit,0xb4c4b9);
          f.face(bot,unit.map(c=>-c),0x4f6459);
          const lc=point(x,0,.034);
          for(let i=0;i<4;i++){const j=(i+1)%4;const em=[0,1,2].map(c=>(bot[i][c]+bot[j][c]+top[i][c]+top[j][c])/4);f.face([bot[i],bot[j],top[j],top[i]],sub(em,lc),0x80968b);}
        }
      }
    }
  }
  // Suspended equatorial chassis belt, corner clamps, lower suspension ribs & ventral datum collar.
  for(let q=0;q<4;q++){
    const angle=q*Math.PI/2,rot=p=>rotate(p,angle);
    // Corner equatorial bumper bracket gripping each octahedron vertex (±X, ±Z).
    box(f,.76,.88,-.435,-.365,-.085,.085,0x95a89e,rot,0xb7c6bc,0x6e8378);
    if(q%2===1){
      // ±Z datum cleats (lateral ±X vertices carry the receiver outriggers instead).
      panel(b,[[.74,-.07],[.895,-.052],[.895,.052],[.74,.07]],-.375,-.345,.009,angle,0xc4d0c7);
      box(f,.88,.915,-.415,-.375,-.03,.03,0x738a7e,rot);
    }
    // Diagonal equatorial waist truss rail linking consecutive corners around the prism waist.
    const a=rot([.775,-.40,.085]),bPt=rot([.085,-.40,.775]),dir=sub(bPt,a),dl=Math.hypot(...dir),tu=dir.map(v=>v/dl);
    const out=rot([1/Math.SQRT2,0,1/Math.SQRT2]);
    const railPt=(s,o,y)=>[a[0]+tu[0]*s+out[0]*o,y,a[2]+tu[2]*s+out[2]*o];
    for(const y of [-.422,-.382]){
      const r0=[railPt(0,-.01,y-.012),railPt(dl,-.01,y-.012),railPt(dl,.022,y-.012),railPt(0,.022,y-.012)];
      const r1=[railPt(0,-.01,y+.012),railPt(dl,-.01,y+.012),railPt(dl,.022,y+.012),railPt(0,.022,y+.012)];
      loft(f,[r0,r1],railPt(dl/2,.005,y),0x8b9e94,0x5a7065,0xacbbb1);
    }
    // Three short spacer ties bridging the upper & lower equatorial rails (dark air-gap between).
    for(const frac of [.2,.5,.8]){
      const s=dl*frac;
      const r0=[railPt(s-.018,-.008,-.412),railPt(s+.018,-.008,-.412),railPt(s+.018,.020,-.412),railPt(s-.018,.020,-.412)];
      const r1=[railPt(s-.018,-.008,-.392),railPt(s+.018,-.008,-.392),railPt(s+.018,.020,-.392),railPt(s-.018,.020,-.392)];
      loft(f,[r0,r1],railPt(s,.006,-.402),0x6c8276);
    }
    // Lower chamfered suspension rib descending from each equatorial vertex to the ventral datum collar.
    const ribA=[.82,-.42],ribB=[.14,-.94],dx=ribB[0]-ribA[0],dy=ribB[1]-ribA[1],rl=Math.hypot(dx,dy);
    const nx=-dy/rl,ny=dx/rl; // outward lower-diagonal normal
    const ribRing=(s,w,h0,h1)=>{const x=ribA[0]+dx*s,y=ribA[1]+dy*s;return [
      rot([x+nx*h0,y+ny*h0,-w]),rot([x+nx*h0,y+ny*h0,w]),
      rot([x+nx*h1,y+ny*h1,w]),rot([x+nx*h1,y+ny*h1,-w]),
    ];};
    loft(f,[ribRing(0,.038,-.008,.026),ribRing(.5,.032,-.008,.024),ribRing(1,.028,-.008,.022)],rot([.48,-.68,0]),0xaab9af,0x70867b,0x70867b);
  }
  // Compact ventral plumb/calibration ring collar seating the four lower suspension ribs.
  annularHousing(f,.165,.085,-1.02,-.93,12,.145,0x99aca2,0x3f544a,0xa9b8ae,0xb5c4ba,Math.PI/12);
  const vFloor=Array.from({length:12},(_,i)=>{const a=i*Math.PI/6+Math.PI/12;return [Math.cos(a)*.085,-.965,Math.sin(a)*.085];});
  f.face(vFloor,[0,-1,0],0x1c2c27);
  cylY(f,.045,.052,-1.00,-.965,8,0,0,0x7f958a,0x384d43,0x6a8277,Math.PI/8);

  // Two lateral receiver outriggers: stepped hull shoulder yoke, open twin-spar truss & gimbaled pod.
  for(const angle of [0,Math.PI]){
    const rot=p=>rotate(p,angle);
    // Stepped root yoke anchoring cleanly into the equatorial vertex & lower diagonal hull face.
    box(f,.52,.72,-.375,-.205,-.12,.12,0x92a69c,rot,0xb2c1b7,0x5f746a);
    panel(b,[[.55,-.098],[.73,-.092],[.76,-.055],[.76,.055],[.73,.092],[.55,.098]],-.205,-.172,.012,angle,0xc8d3ca);
    // Diagonal side shoulder gussets widening the load path onto the chassis.
    for(const sz of [-1,1]){
      const pts=[[.54,-.35],[.74,-.29],[.74,-.205],[.58,-.19]];
      const ring=z=>pts.map(([x,y])=>rot([x,y,sz*z]));
      loft(f,[ring(.085),ring(.132)],rot([.65,-.26,sz*.11]),0x82988d,0x63796e,0xa9bab0);
    }
    // Open-frame twin-spar outrigger truss (open dark bay visible between the two angled spars).
    const pCenter=[.96,-.10,0];
    for(const sz of [-1,1]){
      const s0=[[ .68,-.285,sz*.080],[.68,-.220,sz*.080],[.68,-.220,sz*.125],[.68,-.285,sz*.125]].map(rot);
      const s1=[[ .87,-.215,sz*.132],[.87,-.150,sz*.132],[.87,-.150,sz*.176],[.87,-.215,sz*.176]].map(rot);
      const s2=[[.96,-.145,sz*.148],[.96,-.075,sz*.148],[.96,-.075,sz*.188],[.96,-.145,sz*.188]].map(rot);
      loft(f,[s0,s1,s2],rot([.83,-.19,sz*.14]),0xa8b8ae,0x6b8176,0xbac7be);
      // Machined light-toned upper spar rail cap catching rim light at play distance.
      const c0=[[.68,-.220,sz*.083],[.72,-.210,sz*.083],[.72,-.210,sz*.122],[.68,-.220,sz*.122]].map(rot);
      const c1=[[.86,-.150,sz*.135],[.95,-.100,sz*.150],[.95,-.100,sz*.185],[.86,-.150,sz*.173]].map(rot);
      b.face([c0[0],c1[0],c1[3],c0[3]],[0,1,0],0xc6d1c8);
    }
    // Two dark recessed cross-bulkheads joining the twin spars beneath the receiver pod.
    box(f,.74,.79,-.262,-.215,-.105,.105,0x677e72,rot,0x8ea298,0x495e53);
    box(f,.86,.91,-.205,-.158,-.145,.145,0x738a7e,rot,0x99aca2,0x4d6257);

    // Inclined hollow receiver pod seated inside twin cylindrical gimbal trunnions.
    const axis=[-.57,.821644692,0],u=[0,0,1],v=[.821644692,.57,0];
    const point=(a,c,d)=>rot(pCenter.map((x,k)=>x+u[k]*a+v[k]*c+axis[k]*d));
    const ring=(d,rx,ry)=>[[rx*.72,ry],[-rx*.72,ry],[-rx,ry*.65],[-rx,-ry*.65],[-rx*.72,-ry],[rx*.72,-ry],[rx,-ry*.65],[rx,ry*.65]].map(([a,c])=>point(a,c,d));
    const levels=[ring(-.18,.125,.105),ring(-.09,.17,.14),ring(.035,.17,.14),ring(.085,.145,.12)];
    const forward=rot(axis),back=forward.map(x=>-x);
    f.face(levels[0],back,0x8a9e93);
    loft(f,levels,rot(pCenter),0xaab9af);
    // Twin gimbal trunnion bearing drums connecting pod cheeks directly into the outrigger spar tips.
    for(const sz of [-1,1]){
      const trun=(z,r)=>Array.from({length:8},(_,i)=>{const a=(i+.5)*Math.PI/4;return point(sz*z,Math.sin(a)*r,-.025+Math.cos(a)*r);});
      loft(f,[trun(.142,.048),trun(.192,.048),trun(.206,.038)],point(sz*.175,0,-.025),0x7c9387,null,0xb8c6bc);
    }
    // Rear cooling fins cap the back face of each pod so rear views read finished.
    for(const fy of [-.055,0,.055]){
      const r0=[point(-.072,fy-.012,-.178),point(.072,fy-.012,-.178),point(.072,fy+.012,-.178),point(-.072,fy+.012,-.178)];
      const r1=[point(-.062,fy-.010,-.216),point(.062,fy-.010,-.216),point(.062,fy+.010,-.216),point(-.062,fy+.010,-.216)];
      loft(f,[r0,r1],point(0,fy,-.196),0x99aba2,null,0xbecbc1);
    }
    const mouth=ring(.085,.123,.098),well=ring(.005,.123,.098);
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      // Crisp pale machined front bezel rim makes the receiver aperture legible at play distance.
      b.face([levels[3][i],levels[3][j],mouth[j],mouth[i]],forward,0xd2dbd2);
      f.face([mouth[i],mouth[j],well[j],well[i]],sub(rot(pCenter),mouth[i]),0x486256);
    }
    f.face(well,forward,0x1a2d29);
    // Three recessed faceted optical cells separated by two crisp dark baffle divider bars.
    for(const x of [-.062,0,.062]){
      const corners=[[-.024,-.054],[.024,-.054],[.024,.054],[-.024,.054]].map(([a,c])=>point(a+x,c,.018));
      const peak=point(x,0,.027);
      for(let i=0;i<4;i++)b.face([peak,corners[i],corners[(i+1)%4]],forward,i<2?0xb8c7cd:0x6b8894);
    }
    for(const x of [-.031,.031]){
      const r0=[point(x-.005,-.062,.008),point(x+.005,-.062,.008),point(x+.005,.062,.008),point(x-.005,.062,.008)];
      const r1=[point(x-.005,-.062,.042),point(x+.005,-.062,.042),point(x+.005,.062,.042),point(x-.005,.062,.042)];
      loft(f,[r0,r1],point(x,0,.025),0x6b8276,null,0x99aca2);
    }
  }

  // Stepped azimuth bearing pedestal gripping the prism apex (replaces blunt tapered cone).
  // Clears the spinning/pitching scanner arm pivot at world y=4 (body y=0.3333).
  // 1) Square/octagonal apex clamping collar + 4 diagonal buttress feet locked onto facet seams.
  annularHousing(f,.235,.105,.01,.095,8,.205,0x8ea298,0x40544b,0xa4b6ac,0x6a7f74,Math.PI/8);
  for(let q=0;q<4;q++){
    const angle=q*Math.PI/2+Math.PI/4,rot=p=>rotate(p,angle);
    // Clamping foot buttresses reaching cleanly down along the 4 upper diagonal seams.
    const foot0=[[.165,-.025,-.048],[.165,-.025,.048],[.285,-.088,.038],[.285,-.088,-.038]].map(rot);
    const foot1=[[.165,.095,-.038],[.165,.095,.038],[.255,.005,.030],[.255,.005,-.030]].map(rot);
    loft(f,[foot0,foot1],rot([.22,0,0]),0x8c9f95,0x54695f,0xb2c2b8);
    // Pale machined clamp saddle cap seated flush on each diagonal seam buttress.
    panel(b,[[.17,-.030],[.255,-.024],[.255,.024],[.17,.030]],.242,.266,.006,angle,0xc4d0c7,1.0);
  }
  // 2) Dark recessed bearing waist drum creating deep visual separation under the azimuth flange.
  annularHousing(f,.168,.095,.092,.132,16,.138,0x5f756a,0x273a32,0x738a7e,0x50655b,Math.PI/16);
  // 3) Stepped machined azimuth flange ring with pale beveled top race and 8 clockwork index ticks (lowered to clear workRotX=-0.6).
  annularHousing(f,.186,.092,.132,.172,16,.182,0x9fb2a7,0x344940,0xb7c6bc,0x687e72,Math.PI/16);
  annularHousing(b,.180,.105,.172,.184,16,.170,0xc6d2c9,0x8ea298,0xd4ddd4,0xa4b4aa,Math.PI/16);
  for(let i=0;i<8;i++){
    const angle=i*Math.PI/4;
    panel(b,[[.148,-.014],[.196,-.010],[.196,.010],[.148,.014]],.162,.188,.004,angle,0xdbe2d9);
  }
  // 4) Upper recessed inner bearing race & central rotating spindle pin rising into the arm fork.
  annularHousing(f,.132,.072,.155,.200,12,.122,0x7c9286,0x23352e,0x96aaa0,0x5a6f64,Math.PI/12);
  const wellFloor=Array.from({length:12},(_,i)=>{const a=i*Math.PI/6;return [Math.cos(a)*.075,.16,Math.sin(a)*.075];});
  f.face(wellFloor,[0,1,0],0x1c2c27);
  cylY(f,.056,.048,.16,.295,12,0,0,0x748b7f,null,0x96aaa0,Math.PI/12);

  // Articulated open-frame theodolite / surveyor yoke scanner (net world scale 14/1.6 = 8.75 from pivot [0,4,0]).
  // Wide flared twin-rail cradle, two airy condenser frames, balanced transverse counterweight & spirit-level bridge.
  // Tip (Surveyor_ScanOptic) mounts at arm z = -0.760 (world -6.65) on ±X gimbal pins at x = ±0.1223.
  const arm=writer(THREE,'surveyor-prism-scanner');
  const W_TOP=0xf2f5ee,W_SIDE=0xe0e6de,W_BEV=0xc6d0c7,M_MID=0xb2c0b6;
  const DARK=0x495f54,RECESS=0x263831,GLASS=0x6294a0;
  const railRing=(xLo,xHi,y0,y1,z)=>[[xLo,y0,z],[xHi,y0,z],[xHi,y1,z],[xLo,y1,z]];
  const chordLoft=(rings)=>{
    const meanOf=r=>r.reduce((s,q)=>[s[0]+q[0]/4,s[1]+q[1]/4,s[2]+q[2]/4],[0,0,0]);
    const faceCols=[W_BEV,W_SIDE,W_TOP,W_SIDE];
    const m0=meanOf(rings[0]),m1=meanOf(rings[1]),ml=meanOf(rings.at(-1)),mp=meanOf(rings.at(-2));
    arm.face(rings[0],sub(m0,m1),W_BEV);
    arm.face(rings.at(-1),sub(ml,mp),W_SIDE);
    for(let k=0;k<rings.length-1;k++){
      const a=rings[k],b=rings[k+1],ma=meanOf(a),mb=meanOf(b);
      const sc=[(ma[0]+mb[0])/2,(ma[1]+mb[1])/2,(ma[2]+mb[2])/2];
      for(let i=0;i<4;i++){
        const j=(i+1)%4;
        const mid=[(a[i][0]+a[j][0]+b[i][0]+b[j][0])/4,(a[i][1]+a[j][1]+b[i][1]+b[j][1])/4,(a[i][2]+a[j][2]+b[i][2]+b[j][2])/4];
        arm.face([a[i],a[j],b[j],b[i]],sub(mid,sc),faceCols[i]);
      }
    }
  };
  const chamf=(z,rx,ry,cy=0,ch=.010)=>[
    [rx,-(ry-ch)],[rx,ry-ch],[rx-ch,ry],[-(rx-ch),ry],
    [-rx,ry-ch],[-rx,-(ry-ch)],[-(rx-ch),-ry],[rx-ch,-ry],
  ].map(([x,y])=>[x,y+cy,z]);
  const condenserFrame=(z0,z1,cy,rx,ry,ch,riX,riY,chI)=>{
    const o0=chamf(z0,rx,ry,cy,ch),o1=chamf(z1,rx,ry,cy,ch);
    const i0=chamf(z0,riX,riY,cy,chI),i1=chamf(z1,riX,riY,cy,chI);
    const outCols=[W_SIDE,W_TOP,W_TOP,W_TOP,W_SIDE,W_BEV,W_BEV,W_BEV];
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      arm.face([o0[i],o0[j],o1[j],o1[i]],[o0[i][0]+o0[j][0],o0[i][1]+o0[j][1]-cy*2,0],outCols[i]);
      arm.face([i0[i],i0[j],i1[j],i1[i]],[-(i0[i][0]+i0[j][0]),-(i0[i][1]+i0[j][1]-cy*2),0],M_MID);
      arm.face([o0[i],o0[j],i0[j],i0[i]],[0,0,1],W_SIDE);
      arm.face([o1[i],o1[j],i1[j],i1[i]],[0,0,-1],W_TOP);
    }
  };
  // 1) Central horizontal axle drum riding above the azimuth spindle pin.
  cylX(arm,.054,.054,-.114,.114,12,0,0,DARK,M_MID,M_MID);
  // 2) Twin flared elevation trunnion cheek yokes cradling the axle with stepped circular bearing caps.
  for(const side of [-1,1]){
    const x0=side*.092,x1=side*.124;
    const cheek=(x)=>[[x,-.064,-.044],[x,-.064,.040],[x,-.022,.074],[x,.052,.068],[x,.066,.018],[x,.058,-.078],[x,-.026,-.084]];
    loft(arm,[cheek(x0),cheek(x1)],[side*.108,0,0],W_SIDE,W_BEV,W_TOP);
    // Small dark anodized bearing groove ring + pale beveled boss cap + socket recess.
    cylX(arm,.058,.058,side*.123,side*.135,12,0,0,DARK,null,M_MID);
    cylX(arm,.050,.040,side*.135,side*.156,12,0,0,W_SIDE,null,W_TOP);
    cylX(arm,.020,.016,side*.156,side*.165,8,0,0,DARK,null,RECESS);
  }
  // +X graduated clockwork elevation quadrant arc (asymmetric theodolite vernier clearing bearing boss).
  const arcPt=(a,r,x)=>[x,Math.sin(a)*r,-Math.cos(a)*r];
  const arcRing=(a)=>[arcPt(a,.074,.127),arcPt(a,.091,.127),arcPt(a,.091,.141),arcPt(a,.074,.141)];
  const arcAngles=[-20,0,20,40,60,80].map(d=>d*Math.PI/180);
  loft(arm,arcAngles.map(arcRing),[.134,.045,-.035],W_SIDE,W_BEV,W_TOP);
  for(const deg of [-20,80]){
    const a=deg*Math.PI/180,da=.05;
    const spRing=(r)=>[arcPt(a-da,r,.120),arcPt(a+da,r,.120),arcPt(a+da,r,.140),arcPt(a-da,r,.140)];
    loft(arm,[spRing(.059),spRing(.076)],arcPt(a,.0675,.130),W_SIDE,W_BEV,W_TOP);
  }
  for(const deg of [-10,10,30,50,70]){
    const a=deg*Math.PI/180,da=.032;
    const tkRing=(r)=>[arcPt(a-da,r,.129),arcPt(a+da,r,.129),arcPt(a+da,r,.139),arcPt(a-da,r,.139)];
    loft(arm,[tkRing(.088),tkRing(.098)],arcPt(a,.093,.134),DARK);
  }

  // 3) Rear counterweight drum, open balance fins & transverse spirit-level bridge (+Z; clears stowed deck).
  for(const side of [-1,1]){
    const xPair=(a,b)=>[Math.min(side*a,side*b),Math.max(side*a,side*b)];
    const [x0a,x0b]=xPair(.095,.120),[x1a,x1b]=xPair(.090,.116),[x2a,x2b]=xPair(.074,.098);
    chordLoft([railRing(x0a,x0b,-.020,.046,.048),railRing(x1a,x1b,.002,.050,.172),railRing(x2a,x2b,.012,.046,.252)]);
    // Small anodized retaining collars capping the transverse balance drum ends.
    cylX(arm,.024,.024,side*.115,side*.129,8,.026,.172,DARK,null,M_MID);
    // Twin angled pale stanchions carrying the transverse spirit-level bridge above cheek tops.
    const [p0a,p0b]=xPair(.095,.119),[p1a,p1b]=xPair(.080,.102);
    chordLoft([
      [[p0a,.048,.026],[p0b,.048,.026],[p0b,.048,.050],[p0a,.048,.050]],
      [[p1a,.098,.028],[p1b,.098,.028],[p1b,.098,.048],[p1a,.098,.048]],
    ]);
    cylX(arm,.020,.020,side*.070,side*.105,8,.094,.038,DARK,M_MID,DARK);
  }
  // Stepped cylindrical-octagonal counterweight drum spanning X (distinctly non-gun rear mass).
  cylX(arm,.032,.032,-.092,.092,10,.026,.172,W_SIDE,W_BEV,W_BEV);
  for(const side of [-1,1]){
    const xLo=Math.min(side*.056,side*.072),xHi=Math.max(side*.056,side*.072);
    cylX(arm,.038,.038,xLo,xHi,10,.026,.172,W_TOP,W_SIDE,W_SIDE);
  }
  // Four spaced pale rear radiator/balance fins with generous open air-gaps + rear tie rod.
  for(const fx of [-.054,-.018,.018,.054]){
    box(arm,fx-.005,fx+.005,.012,.054,.202,.274,W_SIDE,p=>p,W_TOP,W_BEV);
  }
  box(arm,-.094,.094,.018,.036,.242,.258,M_MID,p=>p,W_TOP,W_BEV);
  // Transverse horizontal glass spirit-level vial (replaces rifle notch rear sight).
  box(arm,-.072,.072,.078,.086,.032,.044,W_SIDE,p=>p,W_TOP,W_BEV);
  cylX(arm,.012,.012,-.072,.072,8,.094,.038,GLASS);
  for(const side of [-1,1]){
    const xLo=Math.min(side*.032,side*.042),xHi=Math.max(side*.032,side*.042);
    cylX(arm,.018,.018,xLo,xHi,8,.094,.038,W_SIDE,W_TOP,W_TOP);
  }
  cylX(arm,.0145,.0145,-.006,.006,8,.094,.038,W_TOP,W_SIDE,W_SIDE);

  // 4) Wide flared open-frame theodolite yoke (-Z = -0.06..-0.752) with two sleek arched chord rails.
  // Only two slender transverse condenser frames divide the arm into 3 large open daylight bays (zero cooling slots).
  const yokeStations=[
    [-.060,.094,.122, .032,.056, -.036,-.016],
    [-.220,.124,.152, .030,.050, -.024,-.008],
    [-.440,.146,.174, .022,.040, -.024,-.008],
    [-.630,.138,.164, .014,.030, -.022,-.008],
    [-.752,.128,.150, .008,.022, -.022,-.008],
  ];
  for(const side of [-1,1]){
    const xBounds=(xi,xo)=>[Math.min(side*xi,side*xo),Math.max(side*xi,side*xo)];
    chordLoft(yokeStations.map(([z,xi,xo,u0,u1])=>{const [a,b]=xBounds(xi,xo);return railRing(a,b,u0,u1,z);}));
    chordLoft(yokeStations.map(([z,xi,xo,,,l0,l1])=>{const [a,b]=xBounds(xi,xo);return railRing(a,b,l0,l1,z);}));
    // Anodized rail-lock clamp collars seating the two transverse condenser frames cleanly on the rails.
    const [c1a,c1b]=xBounds(.122,.158),[c2a,c2b]=xBounds(.142,.178);
    box(arm,c1a,c1b,-.028,.053,-.255,-.225,DARK,p=>p,0x61786c,0x32463d);
    box(arm,c2a,c2b,-.028,.045,-.458,-.422,DARK,p=>p,0x61786c,0x32463d);
  }
  // Two wide open-center pale transverse condenser lens-carrier frames (no dark central datum rail or backing ribs).
  condenserFrame(-.228,-.252,.012,.136,.037,.010,.114,.023,.007);
  condenserFrame(-.426,-.454,.008,.158,.033,.009,.134,.020,.006);

  // 5) Asymmetric scientific side fixtures on the mid-arm stage (z = -0.44), keeping the front prism unobstructed.
  // +X angled triangulation reflector mirror vane (replaces coaxial gun barrel).
  box(arm,.174,.218,-.004,.020,-.440,-.430,W_SIDE,p=>p,W_TOP,W_BEV);
  const mirrorXform=p=>{const r=rotate(p,-.48);return [r[0]+.222,r[1]+.008,r[2]-.448];};
  box(arm,-.022,.022,-.032,.032,-.004,.016,W_SIDE,mirrorXform,W_TOP,W_BEV);
  box(arm,-.022,.022,.026,.032,-.012,-.004,W_SIDE,mirrorXform,W_TOP,W_BEV);
  box(arm,-.022,.022,-.032,-.026,-.012,-.004,W_SIDE,mirrorXform,W_TOP,W_BEV);
  box(arm,.016,.022,-.026,.026,-.012,-.004,W_SIDE,mirrorXform);
  box(arm,-.022,-.016,-.026,.026,-.012,-.004,W_SIDE,mirrorXform);
  box(arm,-.016,.016,-.026,.026,-.008,-.004,GLASS,mirrorXform);
  // -X open-slit calibration reticle vane (welded via solid rear post to the mid-stage strut).
  box(arm,-.212,-.174,-.004,.020,-.444,-.426,W_SIDE,p=>p,W_TOP,W_BEV);
  box(arm,-.226,-.208,-.036,.052,-.446,-.424,W_SIDE,p=>p,W_TOP,W_BEV);
  box(arm,-.226,-.208,-.036,.052,-.506,-.488,W_SIDE,p=>p,W_TOP,W_BEV);
  box(arm,-.226,-.208,.032,.052,-.488,-.446,W_SIDE,p=>p,W_TOP,W_BEV);
  box(arm,-.226,-.208,-.036,-.016,-.488,-.446,W_SIDE,p=>p,W_TOP,W_BEV);
  box(arm,-.222,-.212,.052,.058,-.472,-.462,DARK);
  box(arm,-.222,-.212,-.042,-.036,-.472,-.462,DARK);

  // 6) Sleek ±X prism gimbal fork eyes & anodized pivot pins suspending the wide open rhomboid optic at z = -0.760.
  for(const side of [-1,1]){
    cylX(arm,.032,.032,side*.126,side*.154,8,0,-.760,W_SIDE,W_BEV,W_TOP);
    // Pivot pin embeds cleanly inside tip's flat ±X seat (x = ±0.1223, inner wall ±0.0960).
    cylX(arm,.010,.010,side*.113,side*.158,8,0,-.760,DARK,DARK,M_MID);
    cylX(arm,.019,.015,side*.154,side*.162,8,0,-.760,W_SIDE,null,W_TOP);
  }
  const panels=b.pack(),frame=f.pack(),scanner=arm.pack();
  // Constant neutral albedo sample keeps the chassis dark under the shared cladding material.
  // Calibration belongs to the shipped 256px surface; regenerate together if the map changes.
  const sample=new THREE.Color().setRGB(158/255,156/255,154/255,THREE.SRGBColorSpace);
  const tint = new THREE.Color(0x34453e), color = frame.packed[2];
  for (let i = 0; i < color.length; i += 3) {
    color[i] = color[i] * tint.r / sample.r;
    color[i+1] = color[i+1] * tint.g / sample.g;
    color[i+2] = color[i+2] * tint.b / sample.b;
  }
  const body = finish(THREE, 'surveyor-prism-body', panels, frame);
  measure(THREE, body);
  const armGeometry = finish(THREE, 'surveyor-prism-scanner', scanner);
  // Apply the authored scale once, before measuring the final bounds.
  armGeometry.scale(14/6.65,14/6.65,14/6.65);
  measure(THREE, armGeometry);
  const result=Object.freeze({body,arm:armGeometry,tip:createSurveyorTipGeometry(THREE)});
  cache.set(THREE,result);return result;
}
const add = (a,b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const mul = (a,s) => [a[0]*s, a[1]*s, a[2]*s];
const unit = a => mul(a,1/Math.hypot(a[0], a[1], a[2]));
const mix = (a,b,t) => add(mul(a,1-t),mul(b,t));
const mean = pts => mul(pts.reduce(add,[0,0,0]),1/pts.length);

function drawPrismCore(frame) {
  const w={face(points,hint,inset=false){
    let pts=points;
    if(dot(unit(cross(sub(pts[1],pts[0]),sub(pts[2],pts[0]))),hint)<0)pts=[...pts].reverse();
    for(let i=1;i<pts.length-1;i++){
      const tri=[pts[0],pts[i],pts[i+1]],normal=unit(cross(sub(tri[1],tri[0]),sub(tri[2],tri[0]))).map(Math.fround);
      const tint=normal[1]>=0?(inset?0x687d73:0xb7c5ba):(inset?0x5c736b:0x9eb2a5);
      const transformed=tri.map(p=>[Math.fround(p[0])*.85,Math.fround(p[1])*.6-.40,Math.fround(p[2])*.85]);
      frame.face(transformed,[normal[0]/.85,normal[1]/.6,normal[2]/.85],tint);
    }
  }};
  const axes=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  const cut=0.12;
  const panels=[];
  for(const x of [-1,1]) for(const y of [-1,1]) for(const z of [-1,1]) {
    const a=[x,0,0], b=[0,y,0], c=[0,0,z];
    panels.push({pts:[mix(a,b,cut),mix(b,a,cut),mix(b,c,cut),mix(c,b,cut),mix(c,a,cut),mix(a,c,cut)],normal:unit([x,y,z]),inset:0.028});
  }
  for(const a of axes) {
    const pts=axes.filter(b=>dot(a,b)===0).map(b=>mix(a,b,cut));
    const center=mean(pts), u=unit(sub(pts[0],center)), v=cross(a,u);
    pts.sort((p,q)=>Math.atan2(dot(sub(p,center),v),dot(sub(p,center),u))-Math.atan2(dot(sub(q,center),v),dot(sub(q,center),u)));
    panels.push({pts,normal:a,inset:0.016});
  }
  for(const {pts,normal,inset} of panels) {
    const center=mean(pts);
    const inner=pts.map(p=>sub(mix(center,p,0.89),mul(normal,inset)));
    w.face(inner,normal,true);
    for(let i=0;i<pts.length;i++) { const j=(i+1)%pts.length; w.face([pts[i],pts[j],inner[j],inner[i]],normal); }
  }

}


// Both bounds use the final float positions. There are no morphs; measuring
// these directly avoids another box scan inside computeBoundingSphere().
function measure(THREE, geometry) {
  const p = geometry.attributes.position.array;
  const box = geometry.boundingBox = new THREE.Box3();
  const min = box.min, max = box.max;
  for (let i = 0; i < p.length; i += 3) {
    min.x = Math.min(min.x, p[i]);     max.x = Math.max(max.x, p[i]);
    min.y = Math.min(min.y, p[i+1]);   max.y = Math.max(max.y, p[i+1]);
    min.z = Math.min(min.z, p[i+2]);   max.z = Math.max(max.z, p[i+2]);
  }
  const sphere = geometry.boundingSphere = new THREE.Sphere();
  const center = box.getCenter(sphere.center);
  let maxDistanceSq = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - center.x, y = p[i+1] - center.y, z = p[i+2] - center.z;
    maxDistanceSq = Math.max(maxDistanceSq, x*x + y*y + z*z);
  }
  sphere.radius = Math.sqrt(maxDistanceSq);
}

function finish(THREE, name, first, second = null) {
  const g = new THREE.BufferGeometry();
  const offset = first.packed[0].length / 3;
  function joined(a, b) {
    if (!b) return a.slice();
    const data = new Float32Array(a.length + b.length);
    data.set(a);
    data.set(b, a.length);
    return data;
  }
  ['position', 'normal', 'color'].forEach((key, k) => {
    g.setAttribute(key, new THREE.BufferAttribute(joined(first.packed[k], second?.packed[k]), 3));
  });
  g.setAttribute('uv', new THREE.BufferAttribute(joined(first.uv, second?.uv), 2));
  let indices = first.indices;
  if (second) {
    const length = first.indices.length + second.indices.length;
    indices = g.attributes.position.count < 65535 ? new Uint16Array(length) : new Uint32Array(length);
    indices.set(first.indices);
    for (let i = 0; i < second.indices.length; i++) indices[first.indices.length + i] = second.indices[i] + offset;
  }
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.name = name;
  g.userData.spacefaceSharedAsset = true;
  return g;
}
function tipWriter(THREE, name, uvDensity=0.5) {
  const p=[],n=[],uv=[];
  function face(points, normalHint) {
    let pts=points;
    let normal=unit(cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])));
    if (normalHint && dot(normal,normalHint)<0) { pts=[...pts].reverse(); normal=mul(normal,-1); }
    const u=unit(sub(pts[1],pts[0]));
    const v=cross(normal,u);
    // Orthogonal, equal-density planar projection, including thin bevel faces.
    for(let i=1;i<pts.length-1;i++) {
      const triangleNormal=unit(cross(sub(pts[i],pts[0]),sub(pts[i+1],pts[0])));
      for(const pt of [pts[0],pts[i],pts[i+1]]) {
        p.push(...pt); n.push(...triangleNormal);
        const local=sub(pt,pts[0]); uv.push(dot(local,u)*uvDensity+0.1,dot(local,v)*uvDensity+0.1);
      }
    }
  }
  function finish() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.name=name;
    g.userData.spacefaceSharedAsset=true;
    measure(THREE, g);
    return g;
  }
  return {face,finish};
}

function diamond(z,rx,ry,bx,by) {
  return [
    [rx,-by,z],[rx,by,z],[bx,ry,z],[-bx,ry,z],
    [-rx,by,z],[-rx,-by,z],[-bx,-ry,z],[bx,-ry,z],
  ];
}
function skin(w,a,b,inward=false) {
  for(let i=0;i<8;i++) { const j=(i+1)%8; const hint=mul([a[i][0]+a[j][0],a[i][1]+a[j][1],0],inward?-1:1); w.face([a[i],a[j],b[j],b[i]],hint); }
}
function annulus(w,a,b,normal) { for(let i=0;i<8;i++){const j=(i+1)%8;w.face([a[i],a[j],b[j],b[i]],normal);} }

function createSurveyorTipGeometry(THREE) {
  const w=tipWriter(THREE,'surveyor-prism-optic',4);
  // Compact horizontal faceted rhomboid prism seated dead-center inside the ±X gimbal fork eyes (±0.28 wu tall).
  // Flat ±X noses (x = ±0.214, y = ±0.022) embed cleanly onto the yoke pivot pins (arm x = ±0.1223).
  const backRim=diamond(0.030,0.199,0.052,0.0335,0.0205);
  const shoulder=diamond(0.000,0.214,0.056,0.036,0.022);
  const frontRim=diamond(-0.036,0.199,0.052,0.0335,0.0205);
  // Recessed chamfered bezel channels frame proud faceted optical crystal cores on both faces.
  const frontLip=diamond(-0.036,0.172,0.038,0.028,0.014);
  const frontWall=diamond(-0.020,0.162,0.032,0.026,0.011);
  const coreBaseF=diamond(-0.020,0.144,0.026,0.022,0.009);
  const coreMidF=diamond(-0.038,0.138,0.024,0.021,0.008);
  const coreTipF=diamond(-0.054,0.086,0.015,0.013,0.005);
  const backLip=diamond(0.030,0.172,0.038,0.028,0.014);
  const backWall=diamond(0.018,0.162,0.032,0.026,0.011);
  const coreBaseB=diamond(0.018,0.144,0.026,0.022,0.009);
  const coreMidB=diamond(0.032,0.138,0.024,0.021,0.008);
  const coreTipB=diamond(0.046,0.086,0.015,0.013,0.005);
  skin(w,backRim,shoulder);skin(w,shoulder,frontRim);
  annulus(w,frontRim,frontLip,[0,0,-1]);
  skin(w,frontLip,frontWall,true);
  annulus(w,frontWall,coreBaseF,[0,0,-1]);
  skin(w,coreBaseF,coreMidF);skin(w,coreMidF,coreTipF);
  w.face(coreTipF,[0,0,-1]);
  annulus(w,backRim,backLip,[0,0,1]);
  skin(w,backLip,backWall,true);
  annulus(w,backWall,coreBaseB,[0,0,1]);
  skin(w,coreBaseB,coreMidB);skin(w,coreMidB,coreTipB);
  w.face(coreTipB,[0,0,1]);
  return w.finish();
}
