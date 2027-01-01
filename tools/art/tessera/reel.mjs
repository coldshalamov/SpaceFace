import * as T from 'three';

// Only cut the transverse drum. The other triangles on this circuit run up the spine.
export function stripDrum(p,name){
  if(!/_(Lights_Cyan|MechanicalDark)$/.test(name))return;
  const a=p.getAttribute('POSITION'),indices=p.getIndices(),src=indices.getArray(),out=[];
  const cyan=name.endsWith('Cyan');
  for(let i=0;i<src.length;i+=3){
    const tri=src.subarray(i,i+3);
    if(tri.every(j=>{
      const [x,y,z]=a.getElement(j,[]);
      return Math.abs(Math.hypot(x+6,y-2.95)-(cyan?.82:.66))<.009&&
        (cyan?Math.abs(z)>=.99:Math.abs(z)<=.97);
    }))continue;
    out.push(...tri);
  }
  if(out.length)indices.setArray(new src.constructor(out));
}
export function reel(s,near){
  const {add,pin,box,wire}=s;
  const x=-6,y=2.95,tau=Math.PI*2;
  for(const side of [-1,1]){
    const shape=new T.Shape();
    shape.absarc(0,0,.834,0,tau);
    for(let j=0;j<6;j++){
      const a=j*tau/6,hole=new T.Path();
      hole.absarc(.598*Math.cos(a),.598*Math.sin(a),.139,0,tau,true);
      shape.holes.push(hole);
      if(near)box(j%3?0xb29f85:0x893e23,x+.785*Math.cos(a),y+.785*Math.sin(a),side*1.152,.056,.29,.015,a);
    }
    const g=new T.ExtrudeGeometry(shape,{curveSegments:near?3:2,bevelEnabled:false,depth:.147});
    add(side>0?0x675247:0x785034,g.translate(x,y,side*1.071-.0735));
    pin(0x302b28,x,y,side*1.162,.375,.079,12);
    pin(0x968373,x,y,side*1.225,.219,.117,6);
  }
  const turns=near?7:4,steps=near?12:10;
  const path=Array.from({length:turns*steps+1},(_,j)=>{
    const a=j*tau/steps;
    return [x+.665*Math.cos(a),y+.665*Math.sin(a),-.88+j*1.68/(turns*steps)];
  });
  wire(0x807773,near?.109:.153,path,3);
  pin(0x924127,x,y,.892,.76,.152,20);
  box(0x433a33,x+.39,y+.556,.903,.31,.21,.25,-.59);
  wire(0x716559,.082,[[x-.62,y+.26,-.83],[x-.93,y-.13,-.84],[x-1.29,y-.52,-.84]],5);
  s.finish('reel'+(near?'Near':'Mid'));
}

// Each stroke has a wet leading edge, a change of brush pressure and a short dry tail.
const strokes={
 D:['0400','002031332404'],I:['0004','0020','0424'],E:['30000434','0222'],
 L:['000434'],A:['04102034','1232'],U:['000314243330'],G:['301001031424332212'],
 H:['0004','3034','0232'],N:['04003430'],'.':['0304']
};
export function paint(s){
  s.box(0x263b35,-1.54,2.549,-4.59,3.42,.089,1.42);
  let seed=0;
  function word(str,z,height){
    const step=height/4;
    for(const [k,ch] of [...str].entries()){
      const x=-1.54+step*(str.length*2.35-1.45-k*4.7);
      for(const line of strokes[ch]){
        const pts=[];
        for(let j=0;j<line.length;j+=2){
          pts.push(new T.Vector2(x-step*(+line[j]+.08*Math.sin(seed)),z+step*(2-line[j+1]+.1*Math.cos(seed++))));
        }
        for(let j=1;j<pts.length;j++){
          const a=pts[j-1],b=pts[j],d=b.clone().sub(a).normalize(),v=new T.Vector2(-d.y,d.x);
          const path=[];
          for(const side of [-1,1])for(const t of (side<0?[-.04,.52,1.04]:[1.04,.52,-.04])){
            const p=a.clone().lerp(b,t).addScaledVector(v,side*step*(.4+.12*Math.sin(seed++)));
            path.push(new T.Vector2(p.x,-p.y));
          }
          s.add(seed%3?0xe7cf9c:0xd9b989,new T.ShapeGeometry(new T.Shape(path)).rotateX(-Math.PI/2).translate(0,2.608+seed*.000004,0));
        }
      }
      if(ch==='E')s.wire(0xe4c590,.012,[[x-.22,2.613,z-.203],[x-.21,2.613,z-.292],[x-.223,2.613,z-.357]],4);
    }
  }
  word('DIE.',-4.285,.43);
  word('LAUGHING.',-4.947,.311);
  s.finish('inscription_cork');
}
