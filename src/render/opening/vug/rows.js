import * as T from 'three';

// P8 casts rendered down fourteen receding ranks with a single perspective camera.
export async function windows(root,v,rock){
  const map=await new T.TextureLoader().loadAsync('./assets/opening/vug/rows.webp');
  map.colorSpace=T.SRGBColorSpace;
  const pos=[],uv=[],section=[],indices=[];
  const b=v.pell.pos;
  function split(x,y,z,width,phase){
    const wall=phase>.6, seed=x(0)*2.37;
    // Widely separated breaks interrupt the long runs of the seam.
    const teeth=[];
    if(wall){
      const sizes=[1,3,1.6,2.2];
      let start=.04+.05*Math.sin(seed)**2;
      for(let j=0;j<4;j++){
        const size=sizes[(j+Math.floor(Math.abs(seed)))%4];
        const span=.044*size;
        const height=.13*size*Math.sign(Math.cos(seed+2.1*j));
        teeth.push([start,start+.31*span,start+span,height]);
        start+=span+.108+.055*Math.sin(seed+j)**2;
      }
    }
    const steps=wall?96:42;
    for(let i=0;i<=steps;i++){
      const u=i/steps, k=pos.length/3;
      let jag=.17*Math.sin(i*21)+.26*Math.sin(i*.7);
      if(wall){
        jag=.48*Math.sin(8*u+seed)+.2*Math.sin(16*u-seed);
        for(const [a,b,c,h] of teeth) if(u>a&&u<c)
          jag+=h*(u<b?(u-a)/(b-a):(c-u)/(c-b));
      }
      const half=width*(.85+.15*Math.cos(wall?11*u+seed:i*1.13))*(1.-u*.68);
      // Each bank has a broken throat, a shoulder, and a return into the host rock.
      for(const side of [-1,1]){
        const cut=wall ? .33+.13*Math.sin(17*u+seed+side)+.08*jag :
          .32+.12*Math.sin(i*1.94+side)+.06*Math.cos(i*.6);
        const profile=[[0,0],[.048,cut*.62],[.15,cut],[.36+cut*.4,-.045]];
        for(let j=0;j<4;j++){
          const [out,depth]=profile[side<0 ? 3-j : j];
          pos.push(x(u)+jag+side*out,y(u)+depth*.42,z(u)-depth);
          uv.push(side,phase+u*.29);
          section.push(side*half,out);
        }
      }
      if(i) for(let a=k;a<k+7;a++) indices.push(a-8,a-7,a,a,a-7,a+1);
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
  g.setAttribute('section',new T.Float32BufferAttribute(section,2));
  g.setIndex(indices);
  g.computeBoundingSphere();
  g.boundingSphere.radius+=3;
  const stone=rock.lump.material;
  const uniforms={ rows:{value:map},stone:{value:stone.map},relief:{value:stone.normalMap},clock:{value:0},open:{value:0},turnAt:{value:-1} };
  const m=new T.ShaderMaterial({uniforms,side:T.DoubleSide,
    vertexShader:`
      attribute vec2 section;
      uniform float open;
      varying vec2 st;
      varying vec4 clip;
      varying vec3 p;
      varying float bank;
      void main(){
        st=uv;
        float gap=smoothstep(uv.y-.15,uv.y+.055,open);
        p=position;
        p.x+=section.x*gap;
        bank=section.y;
        clip=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_Position=clip;
      }`,
    fragmentShader:`
      uniform sampler2D rows,stone,relief;
      uniform float open,clock,turnAt;
      varying vec2 st;
      varying vec4 clip;
      varying vec3 p;
      varying float bank;
      void main(){
        float gap=smoothstep(st.y-.15,st.y+.055,open);
        if(gap<.001) discard;
        vec2 screen=clip.xy/clip.w*.5+.5;
        if(bank>0.){
          vec2 coord=vec2(p.x+.47*p.z,p.y+.63*p.z)*.55;
          vec3 chip=texture2D(relief,coord).xyz*2.-1.;
          vec3 n=normalize(normalize(cross(dFdx(p),dFdy(p)))+.32*chip);
          float cut=texture2D(stone,coord).r;
          float shade=max(0.,dot(n,normalize(vec3(-st.x,.24,.55))));
          float spill=1.-smoothstep(0.,.115,bank);
          float back=texture2D(rows,screen,3.).b;
          vec3 rock=vec3(.032,.035,.038)*(.31+cut)*( .37+abs(n.y));
          vec3 bounce=vec3(.21,.39,.68)*spill*gap*(.07+back*2.)*(.13+shade)*cut;
          gl_FragColor=vec4(rock+bounce,1.);
          return;
        }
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
