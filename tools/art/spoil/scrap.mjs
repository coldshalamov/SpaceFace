// node tools/art/spoil/scrap.mjs [round]. Sculta pressed steel and hand-cut residues.
import * as T from 'three';
import {shop} from '../tessera/shop.mjs';
import {foundry,job,V} from '../tessera/cast.mjs';
import {asteroid} from './stone.mjs';
const round=Number(process.argv[2]||4),f=foundry(),s=shop(f);
const {add,pin,box,finish}=s;
const mill=0x524b42,rust=0x8b3f22,edge=0xe8d7ae,coal=0x221c19,ochre=0xc18738,cream=0xb2aa8e;
const pi=Math.PI,tau=pi*2;
for(const far of [false,true]){
  const high=!far&&round>=2,wear=high&&round>=3,last=wear&&round>=4;
  let before=s.count();
  function save(name){
    const tris=s.count()-before;
    before=s.count();
    finish((far?'far':'near')+name);
    const node=f.scene.listChildren().at(-1),p=node.getMesh().listPrimitives()[0],a=p.getAttribute('POSITION');
    const center=new V(...a.getMin([])).lerp(new V(...a.getMax([])),.5);
    for(let i=0;i<a.getCount();i++)a.setElement(i,new V(...a.getElement(i,[])).sub(center).toArray());
    console.log(node.getName(),tris);
  }
  function plate(c,x,y,z,l,h,d,b=.018){
    if(high)s.plate(c,x,y,z,l,h,d,b);
    else box(c,x,y,z,l,h,d);
  }
  function panel(c,points,z,depth){
    const path=new T.Shape(points.map(p=>new T.Vector2(...p)));
    add(c,new T.ExtrudeGeometry(path,{depth,bevelEnabled:false}).translate(0,0,z-depth/2));
  }
  function hose(c,r,points,n=far?3:6,steps=points.length-1){
    const g=new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new V(...p))),steps,r,n);
    // Close each end with a fan from a rim vertex.
    const idx=Array.from(g.index.array);
    for(let i=1;i<n-1;i++){
      const k=steps*(n+1);
      idx.push(0,i,i+1,k,k+i+1,k+i);
    }
    g.setIndex(idx);add(c,g);
  }
  function ring(c,x,y,z,r,t,n=12,side=4,rx=0){
    add(c,new T.TorusGeometry(r,t,side,n).rotateX(rx).translate(x,y,z));
  }
  function tear(x,y,z,h){
    panel(edge,[[x,y],[x+.13,y+h],[x+.21,y+h*.26],[x+.34,y+h*.74],[x+.4,y]],z,.053);
  }
  // 611. The lower runner folded under it but the tally is still bolted on.
  for(const d of [-1,1]){
    panel(d===1?rust:mill,[[-1.51,-.46],[1.26,-.46],[1.52,-.18],[.83,.46],[-.37,.18],[-1.48,.62]],d*.69,.14);
    if(high){
      hose(edge,.045,[[-1.45,.61,d*.77],[-.4,.17,d*.77],[.83,.46,d*.77],[1.52,-.18,d*.77]]);
      for(const x of [-1.19,.69,1.1])pin(mill,x,-.231,d*.78,.128,.175,8);
    }
  }
  box(mill,0,-.4,0,2.77,.178,1.35);
  box(cream,-.8,.02,0,1.42,.137,1.36,-.36);
  if(high){
    plate(coal,-.59,-.053,.786,1.05,.451,.087);
    for(const x of [-.59,-.32])box(edge,x,-.05,.842,.061,.3,.036);
    for(const y of [-.182,-.051,.091])box(edge,-.856,y,.842,.183,.044,.036);
    box(edge,-.94,-.051,.842,.044,.31,.036);
    box(edge,-.77,-.119,.842,.044,.139,.036);
    if(wear)tear(.33,.329,.72,.27);
  }
  save('Drawer');
  // Corner of a visiting window. One bar has pulled out of its socket.
  box(mill,-1,0,0,.31,2.83,.42);
  box(rust,0,-1.25,0,2.55,.31,.5);
  for(let i=0;i<4;i++){
    const x=i*.476-.561,h=2.23-i*.221;
    if(far)box(mill,x,h/2-1.21,0,.102,h,.112);
    else{
      hose(mill,.078,[[x,-1.2,0],[x,.07,0],[x+.064*i,h-1.18,.069*i*i]],8);
      pin(edge,x,-1.046,0,.116,.153,9,'y');
      if(wear)pin(edge,x+.064*i,h-1.18,.069*i*i,.086,.044,7,'y');
    }
  }
  if(high){
    plate(cream,-.678,1.183,0,.912,.221,.361);
    plate(mill,-1.017,-.79,.24,.45,.633,.093);
    tear(1.13,-1.18,.04,.21);
  }
  save('Cell');
  // Split along a lock seam. The sheared lip unrolls towards the camera.
  const arc=far?7:22;
  const band=[];
  for(let j=0;j<=arc;j++){
    const a=.11+j*5.83/arc;
    band.push([.69*Math.cos(a),.69*Math.sin(a)]);
  }
  for(let j=arc;j>=0;j--){
    const a=.11+j*5.83/arc;
    band.push([.574*Math.cos(a),.574*Math.sin(a)]);
  }
  panel(rust,band,0,1.92);
  if(high){
    for(const z of [-.87,-.38,.38,.87]){
      const strip=band.map(([x,y])=>[1.095*x,1.095*y]);
      panel(z<0?mill:cream,strip,z,.079);
    }
    panel(edge,[[.61,.08],[1.08,.31],[1.13,.27],[.68,.04]],0,1.9);
    pin(coal,0,0,-.926,.619,.108,17);
    if(wear)pin(ochre,-.39,.21,-.984,.146,.091,9);
  }
  save('Drum');
  // A short-legged mess chair with a broken back brace.
  plate(0x774027,0,.021,0,1.11,.17,1.036,.041);
  plate(0x8e5636,0,.791,-.523,1.137,.704,.152,.049);
  for(const d of [-1,1]){
    if(far){
      box(mill,d*.459,-.411,.394,.09,.89,.09);
      box(mill,d*.459,.045,-.453,.09,1.84,.09);
    }else{
      hose(mill,.052,[[d*.43,-.86,-.52],[d*.43,.05,-.45],[d*.43,1.14,-.53]],8);
      hose(cream,.053,[[d*.43,.012,-.4],[d*.43,.02,.39],[d*.43+.11,-.83,.51]],7,5);
      if(high)hose(mill,.044,[[d*.483,.65,-.454],[d*.53,.54,.36],[d*.5,.062,.4]],6,5);
      if(wear)for(const y of [.62,.98])pin(edge,d*.39,y,-.437,.052,.062,6);
    }
  }
  if(last)panel(cream,[[-.43,.12],[.03,.113],[-.16,.198],[-.25,.146]],.447,.11);
  save('Chair');
  // Cabin hatch with its oval glass punched out.
  plate(0x647065,0,-.389,0,1.46,1.87,.149);
  for(const d of [-1,1])plate(mill,d*.618,.81,0,.226,1.21,.15);
  plate(rust,0,1.36,0,1.39,.21,.181);
  if(high){
    ring(0x938879,0,.875,0,.467,.095,17,6);
    for(let i=0;i<5;i++)box(cream,0,-.96+i*.206,.091,1.18,.049,.072);
    hose(edge,.044,[[.48,-.6,.05],[.48,-.53,.237],[.48,-.18,.237],[.48,-.1,.061]],7);
    for(const y of [-1.16,1.1])pin(mill,-.752,y,0,.088,.304,8,'y');
    if(wear)tear(-.57,1.444,0,.248);
  }
  save('Door');
  const bend=[[-.95,-.14,.21],[-.61,.188,0],[-.18,.247,-.13],[.27,-.11,0],[.69,-.152,.12]];
  hose(coal,.127,bend,far?4:10,far?5:15);
  if(far)hose(edge,.047,[bend[4],[1.112,-.059,.148]]);
  else{
    for(const x of [.51,.65])pin(ochre,x,-.148,.086,.161,.088,9,'x');
    for(let j=0;j<9;j++){
      const a=j*tau/9,y=.26*Math.sin(a),z=.285*Math.cos(a);
      hose(j%2?edge:0xc7672a,.023,[bend[4],[.86,-.1+y*.46,.12+z*.47],[1.11-.137*Math.cos(j*5),-.206+y,.13+z]],4,4);
    }
    if(wear)pin(rust,-.86,-.073,.16,.176,.21,9,'x');
  }
  save('Cable');
  // A succession of closed eyes, rolled alternately through a right angle.
  for(let i=-2;i<=2;i++){
    const x=i*.585,y=i*i*.108;
    if(far){
      if(Math.abs(i)===1)ring(0x938879,i*.733,.21,0,.493,.094,5,3,i<0?.33:1.18);
      if(i===0)box(mill,0,0,0,.79,.138,.203);
    }else{
      add(i===1?rust:0x938879,new T.TorusGeometry(.31,.078,6,13).scale(1.22,.91,1)
        .rotateX(i%2?1.46:.12).rotateZ(i*.316).translate(x,y,0));
    }
  }
  save('Chain');
  for(const d of [-1,1]){
    pin(mill,0,d*1.16,0,.365,.23,far?5:10,'y');
    if(high)pin(cream,0,d*1.028,0,.31,.116,10,'y');
  }
  if(far)box(cream,0,0,0,.19,2.32,.19);
  else{
    pin(cream,0,0,0,.144,2.25,12,'y');
    for(let i=0;i<7;i++){
      const a=i*tau/7,x=.319*Math.sin(a),z=.319*Math.cos(a);
      hose(i%3?mill:edge,.026,[[x,-1.11,z],[x*(i===2?1.61:1),0,z],[x,1.08,z]],5,4);
    }
    for(const y of [-.675,.44])ring(0x938879,0,y,0,.331,.034,11,4,pi/2);
  }
  save('Cage');
  // Cinched sack with angular clinkers held in the tear.
  const sack=new T.IcosahedronGeometry(.87,far?0:2).scale(.884,1.312,.77);
  const pos=sack.attributes.position;
  for(let j=0;j<pos.count;j++){
    const x=pos.getX(j),y=pos.getY(j),z=pos.getZ(j),t=1+.092*Math.sin(y*18+x*4+z*8);
    pos.setXYZ(j,x*t,Math.max(-.928,y),z*t);
  }
  add(0x928165,sack);
  for(let j=0;j<(far?4:18);j++){
    const a=j*2.4,y=j*.065-.6;
    add(j%3?coal:mill,new T.OctahedronGeometry(.19+.067*Math.cos(j)).rotateZ(a).translate(.29*Math.sin(a),y,.62));
  }
  if(high){
    if(last){
      for(const d of [-1,1]){
        hose(0x673925,.044,[[.17*d,1.02,0],[.23*d,1.19,.063],[.42*d,1.11,.15]],6,5);
        for(let i=0;i<5;i++)tear(.29*d-.14,-.42+i*.207,.622,.136*d);
      }
    }
    pin(ochre,0,1.025,0,.288,.184,10,'y');
    for(const d of [-1,1])hose(cream,.064,[[.22*d,-.77,.431],[.395*d,0,.559],[.281*d,.617,.466]],6,6);
  }
  save('Sack');
  // Bent steel toe, cracked sole, laces still threaded.
  panel(0x573829,[[-.26,0],[.18,0],[.17,-.244],[.39,-.318],[.401,-.446],[-.278,-.446]],0,.335);
  box(coal,.048,-.465,0,.72,.068,.373);
  box(coal,-.066,.103,0,.457,.326,.351,-.12);
  if(high){
    pin(0x876044,-.061,.29,0,.224,.11,12,'y');
    pin(coal,-.061,.35,0,.173,.049,11,'y');
    plate(0x938879,.334,-.368,0,.187,.14,.351,.034);
    for(let j=0;j<6;j++)box(mill,-.243+j*.116,-.512,0,.081,.036,.341);
    for(let j=0;j<6;j++){
      const y=-.191+j*.069;
      hose(ochre,.014,[[.17,y,-.121],[.227,y+.036,0],[.17,y+.07,.121]],5);
    }
    if(wear)hose(cream,.012,[[.18,.26,0],[.356,.301,.11],[.281,.419,.22],[.546,.343,.261]],5,7);
  }
  save('Boot');
}


for(const name of ['rock_a','rock_b','rock_c','seamed']){
  const g=await asteroid(name);
  f.cast(name,g,0x827568,.12,.81);
}
await f.save(job+'rounds/spoil'+round+'.glb');
if(round===4)await f.save('assets/opening/spoil/river.glb');
