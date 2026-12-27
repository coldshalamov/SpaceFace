import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { NAVY, CHAR, RUST, WHITE, AMBER, BONE, CABIN, PIPE } from './yard.mjs';

// Four independent scans occupy the quadrants of the square plate master.
const master = new URL('../../../art/masters/ceres/vigil.png', import.meta.url);
const clamp = x => Math.max(0, Math.min(255, Math.round(x)));
const png = (rgb,size) => sharp(rgb,{ raw:{ width:size, height:size, channels:3 } }).png({ compressionLevel:9 }).toBuffer();

function lampMap(hot) {
  const size = 128, src = Buffer.alloc(size*size*3);
  // Solid evacuation strip, broken window run, warning slats, red alarm.
  const palette = hot
    ? [[255,151,46],[255,183,96],[255,110,22],[255,38,8]]
    : [[173,225,255],[194,245,255],[54,134,255],[100,234,213]];
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const row = y >> 5, col = x >> 4;
    const band = Math.min(y%32, 31-y%32);
    const gap = row && (x%16<=2 || (row===1 && (col===3 || col===6)));
    const k = gap || band<3 ? .008 : (band<6 ? .45 : 1);
    for(let i=0;i<3;i++) src[(y*size+x)*3+i] = clamp(k*palette[row][i]);
  }
  return src;
}

function maintenanceMark(size) {
  // The surviving sign is bolted to the last deck before the hull split.
  const pips = [];
  let seed=908;
  function sample() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  for(let i=0;i<290;i++) {
    const u=sample(), v=sample()-.5;
    const x=255+u*260, y=258+u*66+v*(42+117*u);
    if(y<221 || y>347) continue;
    const r=.46+2.75*Math.pow(sample(),4);
    pips.push(`<ellipse cx="${x}" cy="${y}" rx="${r*(1+u*.71)}" ry="${r}" fill="${i%4?'#541915':'#8a160e'}" opacity="${.33+sample()*.58}"/>`);
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <path d="M0 220H512V352H0Z" fill="#c6bfb0"/>
    <path d="M6 234H506V339H6Z" fill="none" stroke="#1a2226" stroke-width="5"/>
    <g font-family="Arial Black,Arial,sans-serif" font-weight="900" text-anchor="middle">
      <text x="256" y="305" font-size="51" fill="#101619" textLength="443" lengthAdjust="spacingAndGlyphs">MIND THE GAP</text>
      <rect x="0" y="362" width="512" height="150" fill="#141b21"/>
      <text x="117" y="493" font-size="145" fill="#bec6c2" textLength="184" lengthAdjust="spacingAndGlyphs">09</text>
      <path fill="#d99534" d="M235 378h255v20H235z M235 470h255v24H235z"/>
      <text x="362" y="455" font-size="55" fill="#d3d6d0" textLength="243" lengthAdjust="spacingAndGlyphs">VIGIL</text>
    </g>
    ${pips.join('')}
    <defs>
      <linearGradient id="smear" x1="0" y1="0" x2=".87" y2=".33">
        <stop stop-color="#4c130e" stop-opacity=".15"/>
        <stop offset=".61" stop-color="#5e0c08" stop-opacity=".62"/>
        <stop offset="1" stop-color="#34090a" stop-opacity=".94"/>
      </linearGradient>
    </defs>
    <g opacity=".68" fill="#350e09">
      <path d="M418 310l.45 33 2-2 .3-28 5.7 2 .4 15 1-2 .8-14zm24-8 2.8 41 1.5-.5L448 306zm29-7 1 36 .95 3 1.7-42z"/>
      <path d="M229 219q89 7 144 30t119 27q-43 6-84-6l-41-12-9-6-26-4z" opacity=".32"/>
    </g>
    <g fill="url(#smear)">
      <path d="M258 254q62 24 78 21l54 19 73 8 5-2 32 6 11 15-18-2-52-3-47-15-28-6z"/>
      <path d="M276 275l117 28 21 10 76 6 15 16-43-6-23 2-14-9-29-5-4 1-5-4-69-21z"/>
      <path d="M253 242l54 11 22 7 13 1 69 17 65 2 23 6 9 12-63-7-26 2-10-5-41-6-19-11z"/>
      <path d="M390 241l62 15 42 3 14 10-30 3-56-11-20-12z"/>
    </g>
    <g fill="#272726" stroke="#938e7b" stroke-width="1.2">
      <circle cx="17" cy="245" r="4"/><circle cx="496" cy="245" r="4"/>
      <circle cx="17" cy="328" r="4"/><circle cx="496" cy="328" r="4"/>
    </g>
  </svg>`);
}

async function skin(index) {
  const lit = index===WHITE || index===AMBER;
  const size = lit ? 128 : 512;
  const quadrant = [0,0,2,-1,-1,1,3,2][index];
  const light = lit ? lampMap(index===AMBER) : null;
  const rgb = lit ? Buffer.from(light) : await sharp(fileURLToPath(master))
    .extract({ left:2 + (quadrant%2)*627, top:2 + (quadrant>>1)*627, width:623, height:623 })
    .removeAlpha().resize(size,size).raw().toBuffer();
  if (index===RUST) {
    const sign = await sharp(rgb,{raw:{width:size,height:size,channels:3}})
      .composite([{input:maintenanceMark(size)}]).removeAlpha().raw().toBuffer();
    const channels = sign.length/(size*size);
    for (let p=Math.floor(.43*size)*size; p<size*size; p++) {
      const x=p%size, y=(p/size)|0;
      const scratch = rgb[p*3] + rgb[p*3+1] - rgb[p*3+2];
      const grain = Math.imul(p^Math.imul(p<<15,92831),0x27d4eb2d)>>>20;
      const edge = Math.min(x,size-x,Math.abs(y-232),Math.abs(y-342));
      const pit = Math.max(0,(scratch-113)/38 + ((grain & 7)-3)*.19);
      const trim = edge<7 && (grain>>4)<90-edge*12;
      const damage = trim || pit>1.27 ? .35 : 1;
      for (let i=0;i<3;i++) {
        const pigment = sign[p*channels+i]*(.63 + rgb[p*3+i]/422+(grain/4095-.5)*.16);
        rgb[p*3+i] = clamp(pigment*damage+rgb[p*3+i]*.6*(1-damage));
      }
    }
  }
  // Pigment, cavity, roughness and metal follow the same chisel marks.
  // All warming, glass flicker and red response come from the scene lights.
  const tint = [[1.06,1.21,1.34],[.71,.745,.75],[1.4,.84,.53],[.58,.64,.66],
    [.7,.61,.58],[.81,.84,.87],[.93,.94,.98],[.86,.98,1.03]][index];
  const H = new Float32Array(size*size);
  const orm = Buffer.alloc(rgb.length), normal = Buffer.alloc(rgb.length);
  for(let p=0;p<H.length;p++) {
    const brightness = (rgb[3*p]+2*rgb[3*p+1]+rgb[3*p+2])/1020;
    const metal = index===RUST || index===PIPE ? 162 : index===CHAR ? 108 : 46;
    const chip = Math.max(0,Math.min(1,(brightness-.43)*5));
    const rust = Math.max(0,Math.min(1,(rgb[3*p]-rgb[3*p+2])/63));
    const h = Math.max(0,Math.min(1,(brightness-.045)*(index===BONE ? 2.15 : 4.7)));
    for(let i=0;i<3;i++) rgb[p*3+i] = clamp(rgb[p*3+i]*(index===RUST && p>size*size*.43 ? 1 : tint[i]));
    H[p] = h*(1.0-.28*rust);
    orm[3*p] = clamp(134+121*h);
    orm[3*p+1] = clamp(lit ? 118 : 212 - chip*54 - metal*.18 + rust*62);
    orm[3*p+2] = clamp(lit ? 10 : metal*(1-rust*.82) + (index===NAVY || index===CHAR ? chip*99 : 0));
  }
  const sample = (x,y) => H[((y+size)%size)*size+(x+size)%size];
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const p = (y*size+x)*3;
    const dx = (sample(x-1,y)-sample(x+1,y))*.75+(sample(x-2,y)-sample(x+2,y))*.45;
    const dy = (sample(x,y-1)-sample(x,y+1))*.75+(sample(x,y-2)-sample(x,y+2))*.45;
    const k = 127/Math.sqrt(1+dx*dx+dy*dy);
    normal[p]=clamp(128+dx*k);normal[p+1]=clamp(128+dy*k);normal[p+2]=clamp(128+k);
  }
  return {
    baseColor: await png(rgb,size), normal: await png(normal,size),
    orm: await png(orm,size), emissive: lit ? await png(light,size) : null,
  };
}

export async function paintWreck(materials) {
  const finishes = [
    'navy paint and magnesium wear', 'carbonized armor', 'tarnished conduit and deck signage',
    'cold worklights and crew windows', 'amber relay clock and red evacuation slats',
    'flaked ivory paint', 'stained crew gallery', 'exposed mechanical services',
  ];
  for (const [i, m] of materials.entries()) {
    m.setExtras({ ...m.getExtras(), textureRoleMode:'bound-base-normal-orm', spacefaceTextureRole:finishes[i] });
    const maps = await skin(i);
    for (const [target,bytes] of [[m.getBaseColorTexture(),maps.baseColor],[m.getNormalTexture(),maps.normal],
      [m.getMetallicRoughnessTexture(),maps.orm],[m.getEmissiveTexture(),maps.emissive]]) {
      if (!bytes) continue;
      target.setImage(bytes).setMimeType('image/png');
    }
    if (m.getOcclusionTexture() !== m.getMetallicRoughnessTexture()) throw new Error('unpaired ORM on '+m.getName());
    m.setNormalScale(i===PIPE ? .88 : i===BONE ? .79 : .65);
    m.setBaseColorFactor([1,1,1,1]);
    if (maps.emissive) m.getExtension('KHR_materials_emissive_strength').setEmissiveStrength(i===WHITE ? 4.7 : 4.2);
  }
}
