import * as T from 'three';
import {casting,dir,red,ox,tar,iron,steel,gold,cream,rubber} from './cast.mjs';
const round=+(process.argv[2]||4);
const s=casting(round),{box,pin,wire,rim,band,add,text,end}=s;
const sides=[-1,1];
function slash(c,x,y,z,a,b,t){
  add(c,new T.PlaneGeometry(Math.hypot(a-x,b-y),t).rotateZ(Math.atan2(b-y,a-x)).translate((a+x)/2,(b+y)/2,z));
}
function cabin(){
  rim('tub',2.05,1.26,2.93,.134,.265,red,-2.073);
  rim('gasket',1.972,1.179,.14,.221,.207,tar,.857);
  rim('front',1.891,1.134,.128,.204,.167,ox,.963);
  rim('sight',1.66,.734,.128,.128,.124,iron,1.081,.164);
  rim('bead',1.427,.521,.058,.041,.077,steel,1.15,.164);
  box(red,0,-.316,1.024,1.59,.43,.17);
  box(rubber,0,.211,.208,1.95,1.075,.082);
  for(const d of sides){
    for(const x of [-.704,-.32,.32,.704]){
      const y=.164+d*(Math.abs(x)>.6?.254:.304);
      const changed=d===1&&x===.32;
      pin(tar,x,y,1.21,.05,.012,10);
      pin(changed?gold:steel,x,y,1.234,.036,.044,changed?12:6);
      if(changed)slash(tar,x-.026,y-.008,1.257,x+.026,y+.008,.009);
    }
    // The two knees are different heights. Strap and buckle in front of the seat.
    box(0x584133,d*.267,.178,.344,.472,.702,.158,-.073*d);
    add(0x665443,new T.SphereGeometry(1,10,7).scale(.181,.207,.29).translate(d*.243,-.062+d*.04,.766));
    box(0x1a1917,d*.218,.201,.51,.113,.711,.068,-d*.544);
    box(steel,d*.212,.201,.553,.133,.089,.02,-d*.544);
    box(tar,d*.212,.201,.567,.098,.05,.012,-d*.544);
    box(red,d*.724,.538,.663,.18,.113,.89);
  }
  box(tar,.458,.131,.964,.359,.192,.118);
  text(cream,'041',.456,.146,1.026,.091);
  box(0xbc9c63,-.512,.307,.729,.199,.258,.009,-.13);
  box(cream,-.514,.392,.741,.078,.078,.014,.09);
  // Oil-dark well, burn rising between the rear louvres.
  box(ox,0,0,-1.989,1.868,1.082,.187);
  box(tar,0,.174,-2.094,1.394,.636,.072);
  for(const d of sides){
    box(iron,d*.786,.004,-2.097,.356,.891,.104);
    for(let j=0;j<11;j++){
      const bent=j===3&&d===-1;
      box(j%4?iron:steel,d*.788,.389-.076*j,-2.183,.327,.03,.132,bent?.23:0);
    }
    pin(tar,d*.461,-.358,-2.143,.143,.237,14);
    band(steel,d*.461,-.358,-2.267,.128,.018,14);
    for(let j=0;j<6;j++)box(0x31231a,d*(.377+.031*j),-.152,-2.141,.022,.264+.109*Math.sin(j),.023,.104*d);
  }
  box(iron,0,-.388,-2.208,.774,.141,.291);
  pin(rubber,0,-.294,-2.326,.186,.522,16,'x');
  for(const d of sides)pin(steel,d*.264,-.294,-2.326,.226,.047,16,'x');
  for(let j=-5;j<=5;j++)band(j%3?iron:gold,j*.043,-.294,-2.326,.182,.021,16,4,'x');
  band(iron,0,-.269,-2.756,.197,.049,18,6);
  box(iron,0,-.282,-2.53,.111,.086,.382);
  // Docket faces the chase camera.
  box(iron,0,.659,-.624,1.298,.091,1.617);
  for(let i=-5;i<=5;i++)box(tar,i*.103,.718,-1.095,.063,.048,.388);

  for(const d of sides){
    wire(d<0?iron:steel,.064,[[d*.667,-.441,-1.996],[d*.667,-.763,-1.736],[d*.667,-.816,-.471],
      [d*.667,-.816,.886],[d*.667,-.722,1.209],[d*.667,-.488,1.308]],8,16);
    for(const z of [-1.263,.413])box(iron,d*.667,-.682,z,.146,.227,.124);
    box(d<0?ox:red,d*1.023,0,-.603,.064,.742,2.61);
    for(let j=0;j<3;j++){
      box(j===1?iron:ox,d*1.065,0,-1.715+j*1.098,.061,.824,.092);
      for(const y of [-.298,.298])pin(steel,d*1.109,y,-1.715+j*1.098,.042,.049,6,'x');
    }
  }
  pin(iron,-.667,-.816,.237,.083,.309,10);
  for(let i=0;i<5;i++)band(steel,-.667,-.816,.119+i*.013,.083,.009,10,4);
  // A shop-bought gripper under the patched runner, held open.
  pin(iron,-1.244,-.183,.372,.108,.583,10,'x');
  box(ox,-1.431,-.174,.738,.188,.222,.846);
  pin(gold,-1.431,-.174,1.124,.121,.241,10,'y');
  for(const d of sides)wire(steel,.048,[[-1.431,-.174,1.124],[-1.431+.183*d,-.174,1.308],[-1.431+.089*d,-.174,1.522]],6);
  const marks=[];
  if(round>=2){
    // The painted-over serial is still legible below the rubbed stroke.
    for(const d of sides){
      const side=(x,y,z,a,b,t,c)=>{
        const g=new T.PlaneGeometry(Math.hypot(a-x,b-y)+t*.51,t);
        g.rotateZ(Math.atan2(b-y,a-x)).translate((a+x)/2,(b+y)/2,z).rotateY(d*Math.PI/2);
        add(c,g);
      };
      function serial(str,x,y,h,coat,c){
        const glyph={'0':'102031342515040110','1':'011015 0525','2':'0110203132140535','6':'301001041525343202'};
        for(const [j,ch] of [...str].entries())for(const path of glyph[ch].split(' ')){
          for(let k=2;k<path.length;k+=2){
            const [a,b,u,v]=[...path.slice(k-2,k+2)].map(Number);
            const l=x+(j-1)*h*.88-.3*h;
            side(l+a*h/5,y-b*h/5,coat,l+u*h/5+.007*Math.sin(j*51),y-v*h/5,h*.131,c);
          }
        }
      }
      serial('110',d*1.148,.171,.311,1.059,0xcc9152);
      for(let k=0;k<5;k++)side(d*1.148-.414,-.104+k*.046,1.061,d*1.148+.401,.012+k*.038,.035,red);

      marks.push(()=>{
        serial('612',d*1.148,.279,.316,1.064,cream);
        side(d*1.149+.32,.011,1.067,d*1.149+.319,-.161,.012,cream);
      });
      for(let j=0;j<8;j++)side(d*1.683-.032,.268-j*.079,1.104,d*1.683+.051,.283-j*.079,.019,steel);
      for(let j=0;j<4;j++)box(j===2?iron:ox,d*.794,.617,-1.751+j*.561,.19,.042,.539);
      wire(iron,.031,[[d*.804,.51,-1.838],[d*.86,.737,-1.692],[d*.86,.731,-.872],[d*.787,.541,-.723]],6,10);
    }
    rim('collar',2.123,1.317,.085,.077,.279,iron,-1.923);
    rim('strap',2.093,1.289,.06,.065,.278,ox,-.171);
    // Scratch and a clamped crack at the corner of the laminated pane.
    const cut=[[-.665,.307],[-.547,.283],[-.442,.171],[-.349,.195],[-.264,.126]];
    cut.slice(1).forEach(([x,y],i)=>slash(steel,...cut[i],1.172,x,y,.006));
    slash(cream,-.453,.222,1.175,-.389,.144,.024);
    for(let i=0;i<9;i++)slash(steel,.19+i*.026,.018,1.173,.246+i*.02,.046+.019*Math.cos(i),.002);
    for(let j=0;j<17;j++)slash(j%4?steel:cream,.373+j*.018,-.143,1.212,.395+j*.018,-.141+.014*Math.sin(j),.013);
  }
  if(round>=3){
    for(const d of sides){
      box(steel,d*.523,.004,-2.16,.042,.053,.117);
      for(let j=0;j<6;j++){
        const z=-1.81+j*.239;
        pin(j===4?gold:iron,d*.788,.647,z,.035,.036,6,'y');
        box(j%2?gold:ox,d*.769,.649,z+.052,.159,.018,.031);
      }
      for(let j=0;j<4;j++)box(j===1?steel:iron,d*.528,.72,-.437+j*.092,.054,.057,.026);
      pin(tar,d*.214,-.329,1.32,.034,.069,6,'x');
      wire(gold,.018,[[d*.791,-.377,1.105],[d*.769,-.464,1.181],[d*.437,-.464,1.187],[d*.37,-.396,1.11]],6,7);
      for(let i=0;i<12;i++)slash(i%3?ox:steel,d*(.467+.026*i),-.191,1.12,d*(.456+.025*i),-.216-.064*Math.sin(i),.011);
      // Hose couplers. The tank side has a second shut-off.
      wire(rubber,.042,[[d*.967,.248,.348],[d*1.157,.462,.524],[d*1.37,.312,.619],[d*1.31,.017,.515]],6,12);
      pin(iron,d*1.309,.012,.522,.095,.099,10);
      pin(gold,d*1.309,.012,.565,.06,.084,8);
      if(d<0)wire(steel,.052,[[-1.307,.017,.515],[-1.307,-.21,.546],[-1.446,-.184,.69]],6);
      wire(0xaf8650,.023,[[d*.385,.429,.664],[d*.24,.222,.658],[d*.141,.037,.691]],5);
    }
    // The inspection slit on the reverse side, flush with the freeze insert.
    for(const d of sides){
      box(iron,0,.196+.248*d,-2.158,1.176,.071,.074);
      box(steel,0,.196+.212*d,-2.171,1.046,.02,.067);
      box(iron,.553*d,.199,-2.158,.089,.48,.074);
      for(const e of sides)pin(gold,.546*d,.196+.239*e,-2.208,.031,.044,6);
    }
    box(0x262322,0,.194,-2.14,1.017,.396,.014);
    for(let i=0;i<19;i++)box(i<16?gold:tar,(i-9)*.043,-.042,-2.213,.027,.034,.018);
    box(iron,0,.735,.492,.281,.126,.333);
    for(let i=-1;i<=1;i++)pin(steel,i*.284,.763,.484,.052,.07,8,'x');
    for(let j=0;j<41;j++){
      const x=.411*Math.sin(j*9.691),z=-1.701+.17*Math.sin(j*.82);
      box(j%4?0x492e23:iron,x,.637,z,.019,.022,.203+.17*Math.cos(j));
    }
    for(let i=0;i<18;i++)pin(i%4?gold:steel,-1.432+.084*Math.cos(i*.349),-.045,1.124+.081*Math.sin(i*.349),.013,.018,5,'y');
  }
  if(round===4){
    // Rust is concentrated at the joins and below the runners, missing where palms rub.
    for(const d of sides){
      for(let j=0;j<37;j++){
        const x=d*(.262+.494*Math.abs(Math.sin(96.7*j))),y=-.51+.053*Math.cos(j*.833);
        slash(j%4?ox:steel,x,y,1.117,x-.024,y+.077*Math.sin(j*.23),.013);
      }
      for(let i=0;i<8;i++)pin(steel,d*.968,-.292+.086*i,1.012,.017,.061,6);
      wire(d<0?steel:iron,.025,[[d*.666,-.404,.831],[d*.766,-.632,1.064],[d*.664,-.772,1.014]],6,5);
      for(let i=0;i<6;i++){
        box(i===1?steel:ox,d*1.036,.348,-1.47+i*.251,.029,.064,.191);
        slash(steel,d*(.352+.052*i),.449,1.216,d*(.388+.048*i),.457,.009);
      }
    }
    // Chipped primer around the far hatch and the hinge pin from an older machine.
    pin(steel,-.894,.061,1.109,.049,.516,10,'y');
    for(const y of [-.124,.042,.22])pin(iron,-.894,y,1.109,.071,.098,10,'y');
    box(iron,.811,.145,1.137,.164,.137,.183);
    pin(gold,.83,.136,1.246,.055,.084,6);
    wire(steel,.016,[[.83,.139,1.284],[.844,.016,1.264],[.795,-.024,1.266]],5);
    box(cream,-.448,.211,.884,.148,.177,.009,-.138);
    box(0x644735,-.449,.211,.89,.131,.161,.009,-.138);
    box(gold,-.447,.288,.902,.048,.032,.009,.087);
    for(let j=-2;j<=2;j++)pin(steel,j*.166,-.356,-2.422,.035,.039,6);
    band(cream,-1.431,-.174,1.54,.096,.018,12,4);
    // Service rail above the brow.
    wire(iron,.031,[[-.603,.547,1.02],[-.476,.617,1.063],[.457,.624,1.06],[.672,.496,1.016]],6,9);
  }
  end('Hull');
  box(cream,0,.718,-.469,1.064,.026,.55);
  text(tar,'612',0,.735,-.469,.389,'port');
  for(const paint of marks)paint();
  end('Mark');
  for(let i=0;i<2;i++)wire(i?iron:rubber,.027,[[-1.022,.033,.24],[-1.284,-.311,.318],
    [-1.324,-.528+i*.092,.69],[-1.428,-.158,1.123]],6,12);
  end('Hoses',-1.022,.033,.24);
  add(0x8b9992,new T.PlaneGeometry(1.374,.454).translate(0,.164,1.134));
  if(round>=3)add(0x585247,new T.PlaneGeometry(1.023,.41).rotateY(Math.PI).translate(0,.194,-2.183));
  end('Pane');
}
function drill(other=false){
  const y=-.31;
  pin(iron,0,y,1.235,.28,.29,18);
  pin(steel,0,y,1.422,.261,.136,18);
  pin(tar,0,y,1.875,.142,.858,16);
  add(iron,new T.ConeGeometry(.149,.842,13).rotateX(Math.PI/2).translate(0,y,2.699));
  for(let j=0;j<(other?3:2);j++){
    const point=(i,r,h)=>{
      const t=i/56,a=t*(other?9:16)+j*(other?2.094:Math.PI);
      const radius=r*Math.min(1,1.91*(1-t)+.064);
      return new T.Vector3(Math.cos(a)*radius,y+Math.sin(a)*radius,1.482+t*1.549+h);
    };
    for(let i=0;i<56;i++){
      const r=i===16&&j===1?.193:.269;
      const a=point(i,.113,0),b=point(i,r,.021),c=point(i,.112,.104);
      const d=point(i+1,.113,0),e=point(i+1,i===15&&j===1?.193:.269,.021),f=point(i+1,.112,.104);
      add(i%7===0?gold:steel,new T.BufferGeometry().setFromPoints([a,b,e,a,e,d]));
      add(i%4?iron:0x806343,new T.BufferGeometry().setFromPoints([b,c,f,b,f,e]));
    }
  }
  if(round===4)for(let j=0;j<12;j++){
    const a=j*Math.PI/6;
    pin(j===2?gold:iron,.231*Math.cos(a),y+.231*Math.sin(a),1.503,.025,.049,6);
  }
  end(other?'Borer':'MOTION_DRONE_DRUM',0,y,1.412);
}
function bottle(other=false){
  const c=other?0xbb7335:0x9b432b;
  pin(c,1.29,0,-.569,.229,1.631,16);
  for(const d of sides){
    add(c,new T.SphereGeometry(1,12,7).scale(.228,.228,.154).translate(1.29,0,-.569+d*.808));
    pin(iron,1.29,0,-.569+d*.536,.248,.105,16);
  }
  pin(gold,1.29,0,.475,.077,.232,8);
  box(steel,1.51,.084,-1.094,.104,.127,.224);
  pin(iron,1.55,.084,-1.094,.057,.237,8);
  wire(iron,.016,[[1.29,.041,.49],[1.388,-.168,.518],[1.446,-.146,.382]],5,7);
  pin(red,1.446,-.146,.38,.071,.04,8);
  box(tar,1.29,.222,-.664,.33,.142,.298);
  text(cream,'41',1.29,.298,-.664,.135,'top');
  end(other?'Reserve':'Air');
}

function lamp(other=false){
  const y=.861,z=.635;
  pin(iron,0,y,z-.157,.224,.259,16);
  add(other?gold:steel,new T.LatheGeometry([[.068,-.184],[.117,-.073],[.218,-.015],[.259,.039]].map(v=>new T.Vector2(...v)),18).rotateX(Math.PI/2).translate(0,y,z));
  band(other?red:iron,0,y,z+.035,.249,.029,18);
  for(const d of sides)wire(iron,.013,[[d*.107,y-.221,z+.035],[d*.107,y-.13,z+.136],[d*.107,y+.13,z+.136],[d*.107,y+.221,z+.035]],5);
  pin(cream,0,y,z+.043,.136,.034,16);
  if(round>=3){
    add(0xada48a,new T.SphereGeometry(1,12,6,0,Math.PI*2,0,Math.PI/2).scale(.226,.073,.226).rotateX(Math.PI/2).translate(0,y,z+.04));
    wire(iron,.012,[[-.232,y,z+.041],[-.127,y,z+.122],[.13,y,z+.122],[.232,y,z+.041]],5);
  }
  end(other?'Guard':'Lamp',0,y,z);
}
cabin();drill();bottle();lamp();
console.log('near',s.count());
if(s.count()>14000)throw Error('near');
await s.f.save(dir+'round'+round+'.glb');
if(round===4)await s.f.save('assets/opening/612/box.glb');

