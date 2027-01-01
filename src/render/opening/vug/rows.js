import * as T from 'three';

// P8 casts rendered down fourteen receding ranks with a single perspective camera.
export async function windows(root,v,rock){
  const map=await new T.TextureLoader().loadAsync('./assets/opening/vug/rows.webp');
  map.colorSpace=T.SRGBColorSpace;
  const pos=[],uv=[],indices=[];
  const b=v.pell.pos;
  function split(x,y,z,width,phase){
    for(let i=0;i<=42;i++){
      const u=i/42, k=pos.length/3;
      const jag=.17*Math.sin(i*21)+.26*Math.sin(i*.7);
      for(const side of [-1.4,-1,1,1.4]){
        const d=side*width*(.85+.15*Math.cos(i*1.13))*(1.-u*.68);
        const lip=Math.abs(side)>1 ? .48+.25*Math.sin(i*1.94) : 0;
        pos.push(x(u)+jag+d,y(u)+lip*.42,z(u)-lip);
        uv.push(side,phase+u*.29);
      }
      if(i) for(let a=k;a<k+3;a++) indices.push(a-4,a-3,a,a,a-3,a+1);
    }
  }
  split(()=>b.x,u=>u*9,()=>b.z+1.12,1.55,0);
  for(const x of [-23,-14,-6,3,16,21]){
    const top=13+7*Math.cos(x*1.67);
    split(u=>b.x+x*u,()=>.22,u=>b.z+u*(26-Math.abs(x)*.4),.59,.36);
    split(u=>6+x+u*2,u=>u*top,()=>40+22*Math.sqrt(1-(x/35)**2),1.72+.82*Math.sin(x),.69);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  const stone=rock.lump.material;
  const uniforms={ rows:{value:map},stone:{value:stone.map},clock:{value:0},open:{value:0},turnAt:{value:-1} };
  const m=new T.ShaderMaterial({uniforms,side:T.DoubleSide,
    vertexShader:`varying vec2 st; varying vec4 clip;
      void main(){st=uv; clip=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=clip;}`,
    fragmentShader:`
      uniform sampler2D rows,stone;
      uniform float open,clock,turnAt;
      varying vec2 st; varying vec4 clip;
      void main(){
        float gap=smoothstep(st.y-.15,st.y+.055,open);
        if(gap<.001) discard;
        float lip=abs(st.x)-gap;
        if(lip>.4) discard;
        if(lip>0.){
          float cut=texture2D(stone,st*vec2(.61,17.)).r;
          float shade=abs(dot(normalize(cross(dFdx(clip.xyz),dFdy(clip.xyz))),vec3(.42,.2,.84)));
          gl_FragColor=vec4(vec3(.17,.32,.49)*cut*(.2+shade)*(1.-lip),1.);
          return;
        }
        vec2 screen=clip.xy/clip.w*.5+.5;
        vec3 row=texture2D(rows,screen).rgb;
        row+=.28*texture2D(rows,screen+vec2(.003*sin(clock),.001)).rgb;
        float wave=smoothstep(.0,.19,turnAt-.2-1.32*(1.-screen.y));
        float pass=smoothstep(14.,17.5,turnAt);
        vec2 toSeat=vec2(st.x+.74*pass,st.y-.093);
        float pell=exp(-dot(toSeat*vec2(13.,360.),toSeat*vec2(13.,360.)))*smoothstep(14.,15.1,turnAt);
        gl_FragColor=vec4(row*(1.+wave*4.)+vec3(.15,.66,2.)*pell,1.);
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
