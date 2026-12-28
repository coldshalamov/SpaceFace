// Reconcile the customs cutter's blue and white wing panels after Forge simplifies
// the painted seams. Run node tools/art/scn/boardingPaint.mjs .devshots/finish27/livery69
// then cook the staged sources with the standard SG-04 and package publishers.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';

const destination=process.argv[2];
assert(/^\.devshots\/[\w/-]+$/.test(destination));

// The source GLB is interleaved. A view into the original buffer keeps every
// other attribute, the collision helper, the socket frames and extras byte exact.
function accessor(file,doc,id) {
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
  const Type=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType];
  const size=({SCALAR:1,VEC3:3,VEC4:4})[a.type];
  assert(Type&&size&&!a.normalized&&!a.sparse);
  const base=file.byteOffset+28+file.readUInt32LE(12)+(v.byteOffset||0)+(a.byteOffset||0);
  const step=v.byteStride||size*Type.BYTES_PER_ELEMENT;
  return i=>new Type(file.buffer,base+i*step,size);
}

function hull(file,doc,lod){
  const node=doc.nodes.find(n=>n.name==='LOD'+lod+'_Hull');
  const [p]=doc.meshes[node.mesh].primitives;
  const read=semantic=>accessor(file,doc,p.attributes[semantic]);
  const color=read('COLOR_0'),pos=read('POSITION'),normal=read('NORMAL'),index=accessor(file,doc,p.indices);
  const paint=i=>color(i)[0]>.95?'white':color(i)[2]>.24?'blue':'detail';
  const faces=[];
  for(let i=0;i<doc.accessors[p.indices].count;i+=3){
    const ids=[index(i)[0],index(i+1)[0],index(i+2)[0]];
    const [a,b,c]=ids.map(pos),area=(c[0]-a[0])*(b[2]-a[2])-(b[0]-a[0])*(c[2]-a[2]);
    const ink=paint(ids[0]);
    if(area<.000001||ink==='detail'||!ids.every(k=>paint(k)===ink&&normal(k)[1]>.25))continue;
    faces.push({ids,a,b,c,area,ink});
  }
  return {faces,color};
}

// Look through the same spot on the full-detail skin. Reject another deck
// or the underside of a wing even when its plan outline coincides.
function sample(faces,x,y,z){
  let best=.06,result;
  for(const {a,b,c,area,ink} of faces){
    const u=((c[0]-a[0])*(z-a[2])-(x-a[0])*(c[2]-a[2]))/area;
    if(u<0||u>1)continue;
    const v=((x-a[0])*(b[2]-a[2])-(b[0]-a[0])*(z-a[2]))/area;
    if(v<0||u+v>1)continue;
    const delta=Math.abs(y-(a[1]+u*(b[1]-a[1])+v*(c[1]-a[1])));
    if(delta<best){result=ink;best=delta}
  }
  return result;
}

function match(reference,tier){
  // The reduced mesh loses the seam along each pale wing root. Keep the
  // trailing edge blue and restore the broad dorsal face on either side.
  const panels=[];
  for(const {ids,a,b,c,area} of tier.faces){
    const wing=[a,b,c];
    if(area<2||!wing.every(p=>p[0]>-4&&p[0]<1&&Math.abs(p[2])>.95)
        ||!wing.some(p=>Math.abs(p[2])>3.45))continue;
    let white=0,total=0;
    const steps=30;
    for(let j=0;j<steps;j++)for(let k=0;k<steps-j;k++){
      const u=(j+1/3)/steps,v=(k+1/3)/steps;
      const point=axis=>a[axis]*(1-u-v)+b[axis]*u+c[axis]*v;
      if(sample(reference.faces,point(0),point(1),point(2))==='white')white++;
      total++;
    }
    if(white/total>.82)panels.push({ids,side:Math.sign(a[2])});
  }
  assert.deepEqual(panels.map(p=>p.side).sort(),[-1,1],'Expected two pale wing roots');
  const pigment=reference.color(reference.faces.find(f=>f.ink==='white').ids[0]);
  // One quantization step below white prevents the package welder from
  // collapsing the original split vertices at the edge of the panels.
  const paint=pigment.subarray(0,3).map(channel=>channel*254/255);
  for(const {ids} of panels)for(const i of ids)tier.color(i).set(paint);
}

const path='assets/ships/parts/wholeships/hornet_scn_customs_cutter.glb';
const file=readFileSync(path),doc=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)));
const reference=hull(file,doc,0);
for(const lod of [1,2])match(reference,hull(file,doc,lod));
const out=join(destination,'after',path);
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out,file);

