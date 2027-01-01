import * as T from 'three';
import {casting,iron,steel,gold,tar,cream,ox} from './cast.mjs';
const s=casting(4),{box,pin,add,end,band}=s;
// Short carbide breaker with staggered teeth instead of the helical cutter.
pin(iron,0,-.31,1.48,.256,.76,10);
pin(tar,0,-.31,2.11,.138,.637,8);
pin(gold,0,-.31,2.501,.329,.393,10);
for(let j=0;j<9;j++){
  const a=j*2*Math.PI/9;
  add(steel,new T.ConeGeometry(.096,.313,5).rotateX(Math.PI/2).translate(.238*Math.sin(a),.238*Math.cos(a)-.31,2.757+.048*(j%2)));
}
end('Bit',0,-.31,1.412);
// Double ambulance light in a strap iron brow.
box(iron,0,.861,.56,.761,.318,.321);
box(gold,0,1.03,.599,.811,.046,.427);
for(const d of [-1,1]){
  pin(cream,d*.176,.861,.73,.134,.068,9);
  band(steel,d*.176,.861,.752,.136,.015,9,4);
}
end('Pair',0,.861,.635);
// Two smaller bottles, fed off one reducer.
for(const d of [-1,1]){
  pin(ox,1.233,d*.152,-.486,.144,1.716,9);
  pin(gold,1.233,d*.152,.432,.074,.138,6);
  box(iron,1.245,0,-.519+d*.593,.321,.637,.121);
}
pin(steel,1.233,0,.504,.052,.423,6,'y');
end('Tanks');
await s.f.save('assets/opening/612/swaps.glb');
