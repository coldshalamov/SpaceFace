// Throws round a gravity well: how many of 181 launch angles land in a mouth at each bearing.
// node design/overhaul/world/atlas/probes/well.mjs .
import {pathToFileURL} from 'node:url';const R=process.argv[2];const {normalizeField,projectFieldTrajectory}=await import(pathToFileURL(R+'/src/core/fields/fieldKernel.js'));
// Thrower stands S out from the well. Bells: r 60 mouths at bearings round the well at distance S. For each throw speed scan launch angle.
const out=[];
for(const rad of [900,1100])for(const st of [60,90,120])for(const v of [40,60,80,110,150]){
 const f=[normalizeField({id:'w',kind:'well',center:{x:0,z:0},radius:rad,strength:st,falloff:1.4,innerRadius:60,innerSoft:40})];const S0=520;
 const hits={};let back=0,eaten=0,n=0;
 for(let d=-90;d<=90;d+=1){const th=Math.PI+d*Math.PI/180;const r=projectFieldTrajectory({x:S0,z:0},{x:v*Math.cos(th),z:v*Math.sin(th)},f,{mass:400,type:'payload'},{dt:1/60,steps:600});n++;
  let dead=false;for(let i=20;i<r.points.length;i++){const p=r.points[i],D=Math.hypot(p.x,p.z);if(D<70){eaten++;dead=true;break}
   if(D>S0-60&&D<S0+60){const b=Math.round(Math.atan2(p.z,p.x)*180/Math.PI/30)*30;const bx=S0*Math.cos(b*Math.PI/180),bz=S0*Math.sin(b*Math.PI/180);if(Math.hypot(p.x-bx,p.z-bz)<60){if(b===0&&i>60)back++;else if(b)(hits[Math.abs(b)]??=new Set()).add(d)}}}}
 out.push({rad,st,v,deg60:hits[60]?.size||0,deg90:hits[90]?.size||0,deg120:hits[120]?.size||0,deg150:hits[150]?.size||0,deg180:hits[180]?.size||0,back,eaten})}
console.table(out);
