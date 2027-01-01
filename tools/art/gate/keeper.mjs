import * as T from 'three';
import {iron,brass,ivory,seal,round} from './kit.mjs';
export function keeper(s){
  const {box,oval,wire,pin,finish,add,stroke}=s;
  const coat=0x304754,hem=0x526367,skin=0xb67451,shadow=0x713e30,bone=0xcb9069;
  // Jacket hangs from the left shoulder. Open collar, cuff offcuts sewn back as patches.
  oval(coat,-.19,-1.12,.61,.93,.61,.39,.08,16);
  oval(hem,-.22,-.76,.61,.98,.384,.37,.09,14);
  oval(skin,-.2,-.39,.7,.28,.44,.25);
  for(const d of [-1,1]){
    box(coat,-.21+d*.31,-.65,.97,.23,.69,.09,-d*.55);
    box(hem,-.21+d*.39,-.56,1,.18,.44,.055,-d*.86);
    oval(coat,-.21+d*.85,-.95,.7,.274,.521,.282,d*.32);
    box(hem,-.22+d*.94,-1.15,.81,.47,.12,.38,d*.24);
    for(let j=0;j<4;j++)stroke(iron,-.19+d*.46,-.78-.08*j,1.017,-.22+d*.68,-.76-.092*j,.018);
  }
  box(brass,-.71,-.91,1.04,.27,.115,.018,.075);
  box(seal,-.71,-.91,1.052,.19,.035,.01);
  oval(skin,-.94,-1.24,1.05,.37,.13,.15,-.1);
  if(round===4){
    for(let i=0;i<14;i++)stroke(0x978465,-.979+i*.029,-1.097,1.011,-.969+i*.029,-1.077,.005);
    for(const d of [-1,1])for(let i=0;i<3;i++)
      wire(0x758083,.009,[[-.206+d*(.3+.025*i),-.581,.999],[-.202+d*(.49+.025*i),-.499,.983],[-.227+d*.78,-.632+.032*i,.922]],4);
  }
  finish('jacket');
  // Rings follow the jaw, temples and receding hairline. The orbital hollows
  // and cheek folds deform the same continuous surface as the mouth.
  const rings=[[-.41,.114,.27],[-.36,.216,.326],[-.29,.301,.324],[-.23,.34,.332],
    [-.16,.366,.334],[-.08,.387,.33],[.005,.4,.355],[.08,.393,.31],[.14,.391,.34],
    [.2,.396,.365],[.31,.384,.32],[.415,.33,.27],[.506,.224,.19],[.54,.013,.014]];
  const rows=rings.map(([y,w,d])=>Array.from({length:32},(_,i)=>{
    const a=i*Math.PI/16,x=w*Math.sin(a),u=Math.abs(x),v=Math.cos(a);
    const fold=Math.exp(-(((u-.108+.45*(y+.11))/.024)**2+((y+.159)/.106)**2));
    return [x,y+.012*Math.sin(a*2),v*(v<0?.41*w/.4:d)+Math.max(0,v)*(.057*Math.exp(-(((u-.228)/.094)**2+(y/.075)**2))-.033*fold)];
  }));
  const pts=[];
  for(let j=1;j<rows.length;j++)for(let i=0;i<32;i++){
    const k=(i+1)%32;
    for(const v of [rows[j-1][i],rows[j-1][k],rows[j][i],rows[j][i],rows[j-1][k],rows[j][k]])pts.push(...v);
  }
  const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(pts,3));
  add(skin,geo);
  oval(0x564942,0,.291,-.159,.411,.291,.32,0,14);
  oval(bone,0,.006,.363,.064,.155,.076,-.061);
  oval(skin,.009,-.088,.408,.083,.062,.067);
  for(const d of [-1,1]){
    oval(skin,d*.398,-.013,-.003,.073,.129,.081,d*.2);
    oval(shadow,d*.427,-.012,.058,.026,.074,.016,d*.22);
    oval(0x80756a,d*.364,.202,-.038,.054,.195,.192,-d*.134);
    oval(shadow,d*.16,.081,.294,.129,.053,.044,-.04*d);
    oval(0xb89a79,d*.16,.073,.327,.087,.021,.02,-.045*d);
    oval(0x211815,d*.154,.071,.343,.023,.022,.009);
    oval(ivory,d*.154-.008,.077,.354,.005,.004,.003,0,6);
    oval(shadow,d*.062,-.11,.397,.032,.017,.023);
    wire(0x4c3931,.023,[[d*.057,.149,.367],[d*.163,.164,.337],[d*.279,.135,.257]],5,5);
    wire(shadow,.009,[[d*.087,.041,.348],[d*.167,.019,.337],[d*.246,.035,.309]],4);
    wire(shadow,.007,[[d*.09,-.103,.351],[d*.143,-.185,.319],[d*.175,-.255,.287]],4);
    wire(0x462625,.012,[[0,-.214,.347],[d*.089,-.206+.008*d,.334],[d*.14,-.224,.31]],5);
  }
  oval(0xa65f48,0,-.236,.333,.099,.019,.016,.04);
  if(round>=2)for(let i=0;i<3;i++)wire(0x955a40,.004,[[-.199,.207+i*.032,.3],[0,.22+i*.032,.36-i*.013],[.194,.201+i*.032,.303]],4,6);
  if(round===4){
    for(const d of [-1,1])for(let i=0;i<10;i++){
      const x=d*(.095+i*.015);
      stroke(i%3?0x8a7969:0x594436,x,.16,.367-i*.008,x+d*.038,.175-i*.003,.007);
      stroke(0x938573,d*.368,.19+i*.012,.126,d*.386,.137+i*.009,.006);
    }
    for(let j=0;j<60;j++){
      const x=.207*Math.sin(j*64),y=-.27-.063*Math.cos(j*17);
      stroke(0x896555,x,y,.334-.71*x*x,x+.002,y-.012,.004);
    }
  }
  finish('face',[0,0,0],[-.21,.056,.91],.03,.82);
  oval(skin,.394,0,0,.468,.128,.139);
  oval(bone,.85,.013,.008,.202,.119,.138);
  for(let j=0;j<4;j++){
    const x=.947-.028*Math.abs(1-j),z=.11-.066*j;
    wire(skin,.035,[[x-.053,.029,z],[x+.149,.012,z],[x+.194,-.082+.012*j,z]],6,4);
    oval(bone,x+.194,-.078+.012*j,z,.034,.048,.034,0,6);
  }
  oval(skin,.944,-.043,.128,.115,.052,.059,-.35);
  box(iron,.626,0,0,.075,.23,.245);
  pin(brass,.626,0,.134,.059,.022);
  finish('reach',[0,0,0],[.739,-1.122,1.112]);
}
