// The two induction heads pull cars through the sealed part of the line.
// Coordinates are in the yard frame. The loading gauge is 16 by 15 m on
// either side of the centre blade. Nothing here is in the pilot's plane.
export const PLATE = 0, CONTAINER = 1, WINDOWS = 2, RACK = 3, LATTICE = 4, POOL = 5, HAZARD = 6, WINDING = 7;
const BASALT = 0x202933, ENAMEL = 0x9eaaab, IRON = 0x485565, CERAMIC = 0xc4b497;
const OXIDE = 0x803323, AMBER = 0xff962a, ARC = 0x76d3ff, HOT = 0xffdda1;
const TAU = 2 * Math.PI;

export function cutRailHeads(cut, reach) {
  for (const side of [-1,1]) {
    const head = reach - 10;
    const open = side < 0;
    const edge = open ? OXIDE : 0xb08543;
    const light = open ? ARC : HOT;
    // Mirror placement in track coordinates. The service throat stays centred
    // on t = -8, with the two rails nine metres either side.
    const place = (x,y,z,w,h,d,paint,surface,glow,angle) =>
      cut.box(side*(head+x),y,z-8,w,h,d,paint,surface,glow,0,angle);
    const bar = (x,y,z,X,Y,Z,r,paint,surface,glow) =>
      cut.beam(side*(head+x),y,z-8,side*(head+X),Y,Z-8,r,paint,surface,glow);

    // The train actually enters the throat. The far end is closed, so the
    // cars slip past the end of their run inside the shed.
    place(94,-5,0,188,10,70,IRON);
    place(190,14,0,6,23,55,BASALT);
    place(94,11,0,188,22,1.8,IRON);
    place(94,26,0,188,8,62,BASALT,RACK);
    for (const s of [-1,1]) {
      place(94,11,25*s,188,22,14,BASALT,WINDOWS);
      place(96,5,37*s,176,22,13,IRON,WINDOWS);
      place(85,-15,29*s,178,13,9,IRON,LATTICE);
      place(0,12,19*s,4,24,5,edge,HAZARD);
      place(-2,11,16.7*s,2,18,1.2,light,WINDING,2.4);
      place(48,21,9*s,100,1.25,2.5,light,PLATE,3);
      place(47,1,14*s,107,1.3,1.4,ARC,PLATE,2);
      place(91,31,29*s,191,3,3,edge);
      for (let i=0; i<5; ++i) {
        place(26+i*34,31,14*s,30,5,20,i%2?IRON:BASALT,RACK);
        place(10+i*34,23,32*s,3,20,3,edge);
        place(12+i*34,9,35*s,21,1.4,2.5,AMBER,PLATE,.8);
      }
    }
    place(-1,24,0,3,4,44,edge,HAZARD);
    place(-3,21,0,1,1.2,36,light,WINDING,2.8);
    place(102,34,0,166,8,8,IRON,LATTICE);
    // The return head has an exposed upper quadrant. Double ribs and
    // the narrower inner strip separate from one another as the pilot banks.
    for (const [x,r,count] of [[-11,53,20],[34,49,16]]) {
      for (let i=0; i<count; ++i) {
        const a=i*TAU/count, c=Math.cos(a), s=Math.sin(a);
        const chord = 2*Math.tan(Math.PI/count);
        const shoe = (ax,radial,w,h,d,color,kind,glow) =>
          place(ax,16+radial*c,radial*s,w,h,d*radial*chord,color,kind,glow,a);
        const front = x<0;
        const missing = open && c>.1 && s<-.4;
        shoe(x,r,front?10:7,missing?3:8,1.04,front?IRON:BASALT);
        if (missing) continue;
        if (front) {
          if (i%5===0) {
            // Four split shoes take the load. Recess the current strips
            // beneath dark tie bands so the end face never reads as a cube.
            shoe(x-1,r+5,13,9,.83,BASALT,RACK);
            for(const dx of [-8,6]) {
              shoe(x+dx,r+6,2,7,.73,IRON);
              shoe(x+dx,r+6,3.1,4.8,.56,CERAMIC,HAZARD);
            }
            shoe(x-1,r+10,16,2.7,.37,IRON);
            shoe(x-1,r+11.5,11,1.3,.12,light,WINDING,.78);
          } else {
            shoe(x-2,r+4,13,5,.86,edge);
            shoe(x+1,r+7,6,1.4,.55,IRON,RACK);
          }
          shoe(x-6,r-3,2.8,3,.93,BASALT);
          shoe(x-7,r-3,2.1,1.42,.69,i%5?light:0xff5522,WINDING,i%5?1.85:2.6);
        } else if(i%2===0) {
          shoe(x,r+4,10,6,.68,IRON);
          bar(-10,16+c*52,s*52,34,16+c*49,s*49,3.5,IRON,LATTICE);
        }
      }
    }
    for (const s of [-1,1]) {
      // The lower fork runs under the track. Daylight separates it from
      // the compression frame and the inhabited administration gallery.
      bar(-12,-24,34*s,97,-40,26*s,6,IRON,LATTICE);
      bar(-14,-16,45*s,34,-23,33*s,5,edge);
      bar(97,-40,26*s,141,-12,25*s,6,IRON,LATTICE);
      place(82,-28,26*s,40,24,13,BASALT,WINDOWS);
      place(83,-41,26*s,45,4,16,edge);
      place(82,-44,26*s,28,2,2,AMBER,PLATE,1.4);
      place(57,18,s*49,130,7,6,IRON,LATTICE);
      place(57,22,s*49,131,1,3,edge);
      bar(0,16,s*53,78,26,33*s,4,edge);
      place(1,28,s*50,18,4,16,BASALT,WINDOWS);
      place(1,31,s*50,18,2,17,edge);
      place(0,33,s*54,2,2,3,0xff5544,PLATE,2.3);
    }
    // A bank of splayed radiators sits on the sunward side. The towers
    // change sides and height, so a return pass has its own horizon.
    const flank = open ? -1 : 1;
    for (let i=0; i<6; ++i) {
      const x=62+i*16, y=38+(i%2)*4;
      bar(x,7,40*flank,x+11,y,70*flank,9,BASALT,RACK);
      bar(x,7,44*flank,x+11,y,74*flank,3,edge);
      place(x+11,y,71*flank,15,2,8,ENAMEL);
    }
    const crown = open ? 108 : 86;
    const cheek = -flank*35;
    place(101,41,cheek,38,47,18,BASALT,WINDOWS);
    place(104,63,cheek,47,5,24,edge);
    bar(147,24,cheek,107,crown,cheek,8,IRON,LATTICE);
    bar(61,28,cheek,86,crown-11,cheek,7,IRON,LATTICE);
    for (const z of [cheek-7,cheek+7]) {
      place(89,crown*.5,z,8,crown,4,IRON);
      place(108,crown*.5,z,4,crown,3,edge);
    }
    place(96,crown-8,cheek,41,12,19,BASALT,WINDOWS);
    place(96,crown-1,cheek,44,3,22,IRON);
    place(74,crown-7,cheek,2,3,20,light,PLATE,1.35);
    for (let i=0;i<3;i++) {
      const x=86+i*12, length=[16,32,21][i];
      place(x,crown+length/2,cheek,1.4,length,1.6,ENAMEL);
      place(x,crown+length,cheek,1.8,2,2,0xff3825,PLATE,2.8);
    }
    place(144,39,0,50,13,45,BASALT,WINDOWS);
    place(144,46,0,54,4,49,edge);
    for (let i=-2;i<=2;i++) place(144,49,i*8,47,3,4,IRON,RACK);
  }
}
