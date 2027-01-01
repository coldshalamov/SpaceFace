import * as T from 'three';

// A single distant auditorium. The fracture moves across it with the rock.
function auditorium() {
  const sheet=document.createElement('canvas');
  sheet.width=4096;
  sheet.height=1440;
  const c=sheet.getContext('2d');
  c.fillStyle='#020409';
  c.fillRect(0,0,4096,1440);
  for(let j=0;j<54;j++) for(let i=0;i<174;i++){
    const x=i*24+(j%2)*12, y=j*27+89*Math.cos(x/1200);
    if(Math.cos(i*78+j*17)>.83) continue;
    c.fillStyle='#173756';
    c.fillRect(x-3,y-3,15,9);
    c.fillStyle=(i+j)%13?'#81bdff':'#ffdb93';
    c.fillRect(x,y,7,3);
  }
  const map=new T.CanvasTexture(sheet);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

export function windows(root,v){
  const pos=[],uv=[],indices=[];
  const b=v.pell.pos;
  function split(x,y,z,width,phase){
    for(let i=0;i<=42;i++){
      const u=i/42, k=pos.length/3;
      const jag=.17*Math.sin(i*21)+.26*Math.sin(i*.7);
      for(const side of [-1,1]){
        const d=side*width*(.85+.15*Math.cos(i*1.13))*(1.-u*.68);
        pos.push(x(u)+jag+d,y(u),z(u));
        uv.push(side,phase+u*.29);
      }
      if(i)indices.push(k-2,k-1,k,k,k-1,k+1);
    }
  }
  split(()=>b.x,u=>u*9,()=>b.z+1.12,1.55,0);
  for(let i=0;i<7;i++){
    const x=(i-3)*8;
    split(u=>b.x+x*u,()=>.22,u=>b.z+u*(26-Math.abs(x)*.4),.59,.36);
    split(u=>6+x+u*2,u=>u*21,()=>40+22*Math.sqrt(1-(x/35)**2),1.35,.69);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  const map=auditorium();
  const uniforms={ rows:{value:map},clock:{value:0},open:{value:0},turnAt:{value:-1} };
  const m=new T.ShaderMaterial({uniforms,side:T.DoubleSide,
    vertexShader:`varying vec2 st; varying vec4 clip;
      void main(){st=uv; clip=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=clip;}`,
    fragmentShader:`
      uniform sampler2D rows;
      uniform float open,clock,turnAt;
      varying vec2 st; varying vec4 clip;
      void main(){
        float gap=smoothstep(st.y-.15,st.y+.055,open);
        if(gap<.001 || abs(st.x)>gap) discard;
        vec2 screen=clip.xy/clip.w*.5+.5;
        vec3 row=texture2D(rows,screen).rgb;
        row+=.28*texture2D(rows,screen+vec2(.003*sin(clock),.001)).rgb;
        float wave=smoothstep(.0,.19,turnAt-.2-1.32*(1.-screen.y));
        float pass=smoothstep(14.,17.5,turnAt);
        vec2 toSeat=vec2(st.x+.74*pass,st.y-.093);
        float pell=exp(-dot(toSeat*vec2(13.,360.),toSeat*vec2(13.,360.)))*smoothstep(14.,15.1,turnAt);
        gl_FragColor=vec4(row*(1.+wave*4.)+vec3(.009,.026,.057)+vec3(.15,.66,2.)*pell,1.);
      }`});
  const mesh=new T.Mesh(g,m);
  root.add(mesh);
  return {
    update(now,t,dt){
      uniforms.clock.value=now;
      uniforms.turnAt.value=t;
      uniforms.open.value=T.MathUtils.damp(uniforms.open.value,t>=18 ? 0 : v.crack,7,dt);
      mesh.visible=uniforms.open.value>.002;
    },
    dispose:()=>map.dispose()
  };
}
