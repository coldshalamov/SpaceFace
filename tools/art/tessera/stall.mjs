import * as T from 'three';
import {foundry,job} from './cast.mjs';
import {shop} from './shop.mjs';
import {cutFace} from './face.mjs';
const r=+(process.argv[2]||4),f=foundry(),s=shop(f);
const {add,box,pin,plate,wire,text,finish}=s;
const iron=0x423c37,bare=0xb1a897,red=0x943e20,cream=0xffedc6,black=0x171717,gold=0xbc8036;
const tau=2*Math.PI;
cutFace(s,r);
const a=r===-1?1.4:r===-2?.73:1;
plate(iron,0,2.3,0,.26*a,4.6,.29);
plate(red,0,.18,0,.87,.31,.73);
plate(black,0,3.65,0,2.99,1.08,.34);
for(const d of [-1,1]){
  pin(bare,d*1.461,3.65,.21,.124,.21,9,'x');
  box(iron,d*.43,4.62,0,1.18,.12,.25);
  if(r>=2)wire(gold,.053,[[0,4.32,0],[d*.73,4.38,0],[d*.91,4.68,0],[d*.97,4.9,0]]);
}
if(r>=3)for(let j=0;j<5;j++)pin(bare,0,.31+j*.64,0,.202,.067,9,'y');
if(r===4){
  for(const side of [-1,1]){
    plate(bare,side*1.43,3.68,.23,.17,.64,.116,.012);
    for(const y of [3.47,3.88])pin(black,side*1.43,y,.306,.047,.054,6);
    wire(black,.046,[[side*.66,4.44,0],[side*.81,4.05,-.33],[0,3.11,-.31],[0,1.36,-.23]],5,8);
  }
  plate(iron,0,4.88,0,.92,.36,.6);
  box(cream,0,4.862,.312,.68,.159,.067);
}
finish('post',undefined,[-6,0,6]);
plate(red,0,0,0,2.74,.84,.122);
box(0x405137,0,0,-.065,2.68,.79,.028);
text(cream,'ABSENT',0,0,.064,.442);
text(cream,'PRESENT',0,0,-.084,.397,'back');
finish('flap',undefined,[-6,3.65,6.32]);

// Open wire tub. Top ring takes the knocks, three stay rings hold its belly.
pin(iron,0,.15,0,1.3,.26,22,'y');
const radius=y=>1.22+y*.132*a;
for(const y of [.26,.87,1.66,2.44,2.59]){
  add(y>2.5?bare:iron,new T.TorusGeometry(radius(y),y===2.44?.102:.053,5,26).rotateX(Math.PI/2).translate(0,y,0));
}
for(let i=0;i<24;i++){
  const angle=i*tau/24;
  wire(i%6?iron:red,i%6?.034:.086,[.18,2.58].map(y=>[radius(y)*Math.cos(angle),y,radius(y)*Math.sin(angle)]));
}
plate(red,0,1.42,1.45,1.91,1.85,.24);
for(const [z,rad,col] of [[1.61,.88,black],[1.68,.801,bare],[1.74,.756,cream]])pin(col,0,1.42,z,rad,.101,36);
for(let j=0;j<=20;j++){
  const t=2.25-j*.225,x=Math.sin(t),y=Math.cos(t);
  box(j===20?red:black,-x*.67,1.42+y*.67,1.798,j%5?.016:.037,j%5?.073:.144,.012,t);
  if(!(j%5))text(black,['0','.5','1','1.5','2.0'][j/5],-x*.508,1.42+y*.508,1.808,.112);
}
if(r>=3){
  for(const x of [.412,.514])pin(black,x,1.006,1.805,.018,.019,7);
  wire(red,.013,[[.374,.957,1.811],[.437,.911,1.812],[.499,.923,1.812],[.546,.968,1.811]],4,7);
}
if(r===4){
  for(const d of [-1,1]){
    for(const y of [.72,2.1])pin(bare,d*.79,y,1.593,.062,.082,6);
    wire(bare,.071,[[1.28*d,2.26,0],[1.78*d,2.4,0],[1.82*d,1.88,0],[1.35*d,1.74,0]],6,8);
    wire(iron,.034,[[d*.823,1.99,1.55],[d*1.23,1.73,1.07],[d*1.32,1.92,.62]]);
  }
  for(let j=0;j<15;j++)box(iron,.89*Math.sin(j*.41),.186,.89*Math.cos(j*.41),.124,.281,.17,j*.218);
}
finish('tub',undefined,[-3.22,0,4]);
box(red,0,.22,0,.042,.847,.044);
pin(black,0,0,.038,.102,.104);
finish('needle',undefined,[-3.22,1.42,5.84]);

plate(iron,0,3,0,4.31,.33,.241);
for(const x of [-1.94,1.94])plate(red,x,1.54,0,.15,3,.21);
for(let i=0;i<6;i++)pin(bare,i*.624-1.56,3,.2,.102,.5,9);
finish('rail',undefined,[4.22,0,2]);
for(let i=0;i<6;i++){
  const h=1.1+i*.238;
  add(iron,new T.TorusGeometry(.147,.044,5,11).translate(0,0,0));
  pin(iron,0,-h/2-.13,0,.124,h,8,'y');
  for(const y of [-.29,-h])pin(y===-.29?red:bare,0,y,0,.174,.177,9,'y');
  if(r===4)for(let j=0;j<3;j++)pin(gold,0,-.211-j*.085,0,.172,.031,8,'y');
  if(r>=2)wire(bare,.044,Array.from({length:25},(_,j)=>[.125*Math.sin(j*.64),-.36-j*(h-.43)/24,.125*Math.cos(j*.64)]),4);
  add(bare,new T.ConeGeometry(.156,.31,7).rotateZ(Math.PI).translate(0,-h-.25,0));
  finish('bit'+i,undefined,[2.66+i*.624,3,2.31]);
}
for(const side of [-1,1])for(let i=0;i<22;i++){
  if(r>=3&&i%9===4)continue;
  box(cream,side*7.08+.032*Math.sin(i),.018, .32+i*.56,.089,.025,.58);
  box(bare,side*(.16+i*.32),.018,12.4,.324,.027,.08);
}
finish('chalk');
plate(0x832e1c,0,.054,0,2.3,.09,2.3);
for(const side of [-1,1]){
  for(const j of [.71,.89])box(gold,side*j,.112,0,.058,.032,2.21);
  for(let i=0;i<24;i++)box(i%3?cream:red,-1.047+i*.09,.073,side*1.17,.029,.038,.23+.083*Math.sin(i*7));
}
finish('carpet',undefined,[1.24,0,4]);

// Wasp attachment points. The kit supplies the navy hull in the room.
plate(iron,8,-1.12,0,1.84,.61,1.84);
box(cream,8,-1.45,0,1.61,.077,1.61);
plate(cream,0,-1.051,0,6.73,.146,5.93);
text(black,'04',0,-1.13,0,4.45,'bottom');
for(const x of [-6,5]){
  pin(black,x,-1.51,0,.63,1.04);
  for(const z of [-.55,.55])pin(bare,x,-1.51,z,.76,.14);
}
plate(iron,4.92,1.13,.61,1.28,.11,.67);
pin(0xcc5932,4.92,1.39,.61,.23,.45,13,'y');
pin(cream,4.92,1.59,.61,.26,.076,14,'y');
pin(black,4.92,1.638,.61,.211,.04,13,'y');
wire(0x66832d,.034,[[4.92,1.66,.61],[5,2,.59],[5.28,2.38,.62]]);
for(let j=0;j<5;j++)add(j%2?0x708424:0x48652c,new T.OctahedronGeometry(.23).scale(1.21,.22,.71).rotateZ(j%2?-.41:.57).translate(5.03+.064*j+(j%2?-.19:.16),1.85+j*.123,.6));
finish('patrolKit',undefined,[0,11,0]);
for(const d of [-1,1]){
  plate(iron,0,-1.09,d*.35,.55,2.4,.59);
  pin(gold,0,0,0,.43,.81,10,'x');
  wire(bare,.24,[[0,-1.95,d*.37],[0,-2.77,d*.42],[0,-3.221,-d*.28],[0,-3.27,-d*.84]],6,5);
  finish(d===1?'clawR':'clawL',undefined,[5,9.45,d*.81]);
}
console.log(s.count());
await f.save(job+'rounds/stall'+r+'.glb');
if(r===4)await f.save('assets/opening/face/stall.glb');
