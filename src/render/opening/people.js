import * as T from 'three';
import { skeleton } from './workerPose.js';

const base = './assets/opening/people/';
const stride = 9;
async function issue(tier) {
  const response = await fetch(base + 'shift' + tier + '.bin');
  if (!response.ok) throw new Error('Missing worker tier ' + tier);
  const bytes = await response.arrayBuffer();
  const header = new DataView(bytes).getUint32(0,true);
  const [count,groups] = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,header)));
  const stock = new Float32Array(bytes,4+header,count*stride);
  const index = new Uint16Array(bytes,4+header+stock.byteLength);
  // Vertices are contiguous and private to a joint. Keep only the chosen parts.
  const pieces = Object.entries(groups).map(([name,[first,length]]) => {
    const triangles=index.subarray(first,first+length);
    let lo=count, hi=0;
    for (const i of triangles) { lo=Math.min(lo,i); hi=Math.max(hi,i); }
    return {name,lo,hi,triangles};
  });
  return { stock, pieces, count, indices:index.length };
}

// Use the same cut and atlas as the worker who wore it.
export async function looseBoot() {
  const [{stock,pieces},map]=await Promise.all([issue(0),new T.TextureLoader().loadAsync(base+'suit.webp')]);
  map.colorSpace=T.SRGBColorSpace;
  const {lo,hi,triangles}=pieces.find(p=>p.name==='footL');
  const pos=[],normal=[],uv=[];
  for(let i=lo*stride;i<=hi*stride;i+=stride) {
    pos.push(...stock.subarray(i,i+3));
    normal.push(...stock.subarray(i+3,i+6));
    const tile=stock[i+8];
    uv.push((tile%4+.025+.95*stock[i+6])*.25,(3-(tile>>2)+.025+.95*stock[i+7])*.25);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(Array.from(triangles,i=>i-lo));
  return new T.Mesh(g.center(),new T.MeshStandardMaterial({map,emissive:0x593217}));
}

function worn(name,kind) {
  switch (name) {
    case 'stump': return kind===2;
    case 'foreL': case 'handL': return kind!==2;
    case 'stick': return kind===3;
    case 'rolledL': case 'rolledR': return kind===4;
    case 'footL': return kind!==6;
    case 'sock': return kind===6;
    case 'roll': return kind===7;
    default: return true;
  }
}

function pigment(tile,kind) {
  if (tile===8) return 8+kind%4;
  if (tile===0) return [0,1,2,12,2,0,1,12][kind];
  return tile;
}

// One moving vertex stream for the suits, one lamp batch. All matrices are
// relative to root, at the belt, +Z forward. begin(camera) selects by distance.
export async function people(steelOrNull = null) {
  const loader = new T.TextureLoader();
  const [tiers,map,normalMap,orm] = await Promise.all([
    Promise.all([0,1,2].map(issue)),
    ...['suit','relief','orm'].map(key => loader.loadAsync(base+key+'.webp')),
  ]);
  map.colorSpace=T.SRGBColorSpace;
  const cloth = new T.MeshStandardMaterial({map, normalMap, roughnessMap:orm, metalnessMap:orm,
    aoMap:orm, roughness:1, metalness:1, normalScale:new T.Vector2(.64,.64)});
  const root = new T.Group();
  const body = new T.Mesh(new T.BufferGeometry(),cloth);
  const lampShape = new T.SphereGeometry(.027,5,3);
  const lens = new T.MeshBasicMaterial({color:new T.Color(5,3.7,1.9)});
  let lamps = new T.InstancedMesh(lampShape,lens,16);
  body.frustumCulled=lamps.frustumCulled=false;
  body.name='pressure-suits';
  root.add(body,lamps);
  const poseBody=skeleton(), queue=[];
  const temp=new T.Matrix4(), rider=new T.Matrix4(), pos=new T.Vector3(), eye=new T.Vector3();
  const normals=new T.Matrix3(), target=new T.Vector3();
  let camera, paired, actors=0, vertices=0, indices=0;
  // Rescues with a counted manifest supply the passenger as a separate put.
  function begin(view=null, passengerOnManifest=false) {
    paired=passengerOnManifest;
    actors=vertices=indices=0;
    camera=view;
    if (camera) {
      root.updateWorldMatrix(true,false);
      camera.updateWorldMatrix(true,false);
      eye.setFromMatrixPosition(camera.matrixWorld);
      target.copy(eye).applyMatrix4(temp.copy(root.matrixWorld).invert());
    }
  }
  function enqueue(matrix,kind,pose,time,id,tier) {
    const entry=queue[actors++] ??= {matrix:new T.Matrix4()};
    entry.matrix.copy(matrix);
    entry.kind=kind;
    entry.pose=pose;
    entry.time=time;
    entry.id=id;
    entry.tier=tier;
    vertices+=tier.count;
    indices+=tier.indices;
  }
  function put(id,matrix,pose='stand',t=0) {
    const kind=Math.abs(id)%8;
    const range=camera ? pos.setFromMatrixPosition(temp.multiplyMatrices(root.matrixWorld,matrix)).distanceTo(eye) /
      Math.max(.001,temp.getMaxScaleOnAxis()) : 0;
    const tier=tiers[range>30 ? 2 : range>10 ? 1 : 0];
    const number=id<100 ? 600+id : id;
    enqueue(matrix,kind,pose,t,number,tier);
    if (!paired && (kind===5 || pose==='carry')) {
      rider.copy(matrix).multiply(temp.makeTranslation(0,.146,-.378));
      enqueue(rider,0,'rider',t,number+17,tier);
    }
  }
  function allocate() {
    if (actors>lamps.instanceMatrix.count) {
      root.remove(lamps);
      lamps.dispose();
      lamps=new T.InstancedMesh(lampShape,lens,actors*2);
      lamps.frustumCulled=false;
      root.add(lamps);
    }
    if (body.geometry.index?.count>=indices && body.geometry.attributes.position.count>=vertices) return;
    body.geometry.dispose();
    const g=body.geometry=new T.BufferGeometry();
    for (const [name,size] of [['position',3],['normal',3],['uv',2]]) {
      const attr=new T.BufferAttribute(new Float32Array(Math.ceil(vertices*1.25)*size),size);
      g.setAttribute(name,attr.setUsage(T.DynamicDrawUsage));
    }
    g.setIndex(new T.BufferAttribute(new Uint32Array(Math.ceil(indices*1.25)),1).setUsage(T.DynamicDrawUsage));
  }
  function finish() {
    body.visible=lamps.visible=actors>0;
    if (!actors) { lamps.count=0; return; }
    allocate();
    const g=body.geometry;
    const {position,normal,uv}=g.attributes;
    const p=position.array,n=normal.array,tex=uv.array;
    let cursor=0, used=0;
    for (let a=0;a<actors;a++) {
      const {matrix,kind,pose,time,id,tier}=queue[a];
      const joints=poseBody(matrix,kind,pose,time,camera && target);
      temp.makeTranslation(0,.831,.173).premultiply(joints.head);
      lamps.setMatrixAt(a,temp);
      const src=tier.stock;
      for (const {name,lo,hi,triangles} of tier.pieces) {
        if (!worn(name,kind)) continue;
        const m=joints[name].elements;
        const h=normals.getNormalMatrix(joints[name]).elements;
        const shift=cursor-lo;
        for (let i=lo*stride;i<(hi+1)*stride;i+=stride) {
          const x=src[i], y=src[i+1], z=src[i+2], j=cursor*3;
          p[j]=m[0]*x+m[4]*y+m[8]*z+m[12];
          p[j+1]=m[1]*x+m[5]*y+m[9]*z+m[13];
          p[j+2]=m[2]*x+m[6]*y+m[10]*z+m[14];
          const u=src[i+3],v=src[i+4],w=src[i+5];
          n[j]=h[0]*u+h[3]*v+h[6]*w;
          n[j+1]=h[1]*u+h[4]*v+h[7]*w;
          n[j+2]=h[2]*u+h[5]*v+h[8]*w;
          let s=src[i+6],r=src[i+7],tile=pigment(src[i+8],kind);
          if (tile>=16) {
            const digit=Math.floor(id/[100,10,1][tile-16])%10;
            s=(digit%4+s)/4;
            r=1-((digit>>2)+1-r)*84/256;
            tile=14;
          }
          tex[cursor*2]=(tile%4+.025+.95*s)*.25;
          tex[cursor*2+1]=(3-(tile>>2)+.025+.95*r)*.25;
          cursor++;
        }
        for (let i=0;i<triangles.length;i++) g.index.array[used++]=triangles[i]+shift;
      }
    }
    g.setDrawRange(0,used);
    for (const attr of [position,normal,uv,g.index]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,attr === g.index ? used : cursor*attr.itemSize);
      attr.needsUpdate=true;
    }
    lamps.count=actors;
    lamps.instanceMatrix.needsUpdate=true;
  }
  function dispose() {
    root.removeFromParent();
    for (const resource of [body.geometry,cloth,lamps,lampShape,lens,map,normalMap,orm]) resource.dispose();
  }
  begin();
  finish();
  return {root,put,begin,finish,get lamps(){return lamps;},dispose};
}
