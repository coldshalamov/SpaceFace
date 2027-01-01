import * as T from 'three';
import { VUG } from '../../../features/tare/vug.js';

const { sin, cos, PI } = Math;
function stone(x,z) {
  return .24*sin(1.72*x+.52*z)*cos(.8*z) + .13*sin(8*x+4*z) + .31*sin(.58*x-1.13*z);
}

// Glazed channels follow the bit around the shaft.
function bore() {
  const n=144, rows=100;
  const p=[], uv=[], index=[];
  for(let j=0;j<=rows;j++) {
    const y=28*j/rows;
    for(let i=0;i<=n;i++) {
      const a=2*PI*i/n+y*.32;
      const r=2+.095*stone(2*cos(a),y+sin(a))+.14*Math.pow(.5+.5*cos(18*a-y*5.76),4);
      p.push(-r*cos(a),r*sin(a),y);
      uv.push(i/n,y/5);
      const k = j*(n+1)+i;
      if (i && j) index.push(k-n-2,k-n-1,k,k-n-2,k,k-1);
    }
  }
  const g = new T.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

export async function hollow(root, v) {
  const loader = new T.TextureLoader();
  const [map,normalMap] = await Promise.all(['basecolor.jpg','normal.png'].map(name =>
    loader.loadAsync('./assets/ships/release/surfaces/rock-candidates/silicate_'+name)));
  map.colorSpace = T.SRGBColorSpace;
  for (const tex of [map,normalMap]) tex.wrapS = tex.wrapT = T.RepeatWrapping;
  const black = new T.MeshStandardMaterial({ map,normalMap,normalScale:new T.Vector2(.38,.38),color:0x777778,roughness:.61,metalness:.28,emissive:0x0a0d10 });
  const cave = new T.Group();
  // Insert the shoulders and beds of both wheel cuts into the rock itself.
  const floor = new T.PlaneGeometry(74,54,164,108).rotateX(-PI/2);
  const {position,uv} = floor.attributes;
  const row=[];
  for(let j=0;j<=108;j++) {
    const z=j*.5-27, run=z-VUG.y-23;
    const axle=3.7-VUG.x+.57*run+.67*sin(.59*(z-VUG.y));
    const depth=.073*(1-T.MathUtils.smoothstep(Math.abs(run),6,13));
    row.length=0;
    for(let i=0;i<=154;i++) row.push(i*74/154-37);
    for(const side of [-1,1]) for(const offset of [-.24,-.13,0,.13,.24])
      row.push(axle+side*1.17+offset);
    row.sort((a,b)=>a-b);
    for(let k=0;k<row.length;k++){
      const i=j*row.length+k, x=row[k];
      const width=Math.abs(Math.abs(x-axle)-1.17);
      const rut=depth*(1-T.MathUtils.smoothstep(width,.055,.24));
      position.setXYZ(i,x,.27*stone(x,z)-rut,z);
      uv.setXY(i,x/8+.045*sin(z),z/8+.06*cos(x));
    }
  }
  floor.computeVertexNormals();
  const deck = new T.Mesh(floor,black.clone());
  deck.material.emissive.setHex(0);
  deck.position.set(VUG.x,0,-VUG.y);
  cave.add(deck);
  const glaze=black.clone();
  const glazeMap=new Uint8Array(720*4);
  for(let i=0;i<720;i++) glazeMap[i*4+1]=240-181*Math.pow(.5+.5*cos(i*PI/20),4);
  glaze.roughnessMap=new T.DataTexture(glazeMap,720,1);
  glaze.roughnessMap.needsUpdate=true;
  const passage = new T.Mesh(bore(),glaze);
  const steel=new T.MeshStandardMaterial({color:0x867469,roughness:.33,metalness:.65});
  const cable=new T.CatmullRomCurve3([0,7,14,21,28].map(z=>new T.Vector3(.37+.11*sin(z),-.44,z)));
  passage.add(new T.Mesh(new T.TubeGeometry(cable,48,.039,8),steel));
  for(const [i,z] of [21,14,7,1].entries()){
    const a=i*2.4;
    const tooth=new T.Mesh(new T.CylinderGeometry(.12,.33,.87,6),steel);
    tooth.rotation.set(.32,a*.2,a);
    tooth.position.set(-1.78*sin(a),1.78*cos(a),z);
    const fracture=new T.Mesh(new T.IcosahedronGeometry(.48,0),black);
    fracture.position.copy(tooth.position).multiplyScalar(1.14);
    fracture.position.z=z;
    fracture.scale.set(.87,1,1.8);
    passage.add(tooth,fracture);
  }
  passage.position.set(6,2.5,26);
  passage.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(-.866,.5,0).normalize());
  root.add(cave,passage);

  const rubble = new T.IcosahedronGeometry(1,1);
  const points = rubble.attributes.position;
  for (let i=0;i<points.count;i++) {
    const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
    const r=1+.15*stone(x*4+y,z*4);
    points.setXYZ(i,r*x,r*y,r*z);
  }
  rubble.computeVertexNormals();
  const lump = new T.Mesh(rubble,black);
  lump.scale.set(1.24,.87,1.08);
  root.add(lump);
  const stones = new T.InstancedMesh(rubble,black,154);
  const o = new T.Object3D();
  for (let i=0; i<stones.count; i++) {
    const a=i*2.4, r=i<40 ? .23 : .92+.056*sin(i);
    const size=i<40 ? .13 : .19+1.3*cos(i)**6;
    o.position.set(VUG.x+VUG.a*r*cos(a),-.06,-VUG.y+VUG.b*r*sin(a));
    o.rotation.set(i,.61*i,a);
    o.scale.set(size,size*.67,size*1.35);
    o.updateMatrix();
    stones.setMatrixAt(i,o.matrix);
  }
  cave.add(stones);
  // The two broken faces have a common fault running up between them.
  const seam = new T.Group();
  seam.position.set(v.pell.pos.x,0,v.pell.pos.z+2.3);
  for (const sign of [-1,1]) {
    const g = rubble.clone();
    const pos = g.attributes.position;
    for (let i=0;i<pos.count;i++) {
      const y=pos.getY(i);
      pos.setX(i,sign*(.036+.14*Math.abs(sin(4*y))+1.83*Math.max(0,pos.getX(i)+.43)));
    }
    if (sign<0) g.scale(1,1,-1);
    g.computeVertexNormals();
    const faceMesh = new T.Mesh(g,black);
    faceMesh.scale.set(1,3.9,1.06);
    seam.add(faceMesh);
  }
  cave.add(seam);
  const bench=new T.Mesh(rubble,black);
  bench.scale.set(2.48,.46,2.2);
  bench.position.set(v.pell.pos.x,.04,v.pell.pos.z);
  const shade=new T.Mesh(new T.PlaneGeometry(4,10).rotateX(-PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st;
      void main(){
        float d=abs(st.x-.5);
        float width=.29+.09*sin(7.*st.y);
        // +Z is v=0 on the rotated plane. Fade both the contact and
        // the long end before the edge of the receiving geometry.
        float ends=smoothstep(0.,.17,st.y)*(1.-smoothstep(.49,1.,st.y));
        float across=1.-smoothstep(width-.14,width,d);
        gl_FragColor=vec4(.001,.001,.002,across*ends*.94);
      }`
  }));
  shade.position.set(v.pell.pos.x,.19,v.pell.pos.z-4);
  cave.add(bench,shade);
  return { cave,passage,lump,shade,deck };
}
