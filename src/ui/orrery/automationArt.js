// Automation silhouettes share a centreline and a scale. Cache the finished
// source per model so repeated fleet rows only mount one image each.
const ink = '#080f18', rim = '#d8e4e0', shadow = '#263a4c', tin = '#7994a6';
const ochre = '#ffb32e', red = '#ed5839', glass = '#4de6f8', bone = '#f9dfae';
const cut = (d, fill = tin, w = 2) => `<path fill="${fill}" stroke="${ink}" stroke-width="${w}" stroke-linejoin="round" d="${d}"/>`;
const rule = (d, stroke = rim, w = 2) => `<path fill="none" stroke="${stroke}" stroke-width="${w}" d="${d}"/>`;
const disc = (r, fill) => `<circle r="${r}" fill="${fill}" stroke="${ink}" stroke-width="2"/>`;
const turn = (a, s) => `<g transform="rotate(${a})">${s}</g>`;
const pair = s => s + `<g transform="scale(-1 1)">${s}</g>`;
const repeat = (n, draw) => Array.from({length:n}, (_, i) => draw(i)).join('');
const nacelle = (x, y, c) => `<g transform="translate(${x} ${y})">`
  + cut('M-8-9 -4-16H5L9-7V15L6 21H-6L-8 16Z',shadow)
  + cut('M-9-8 -4-13H5L8-6V5L-9 10Z',c) + rule('M-6-7 -3-11H4')
  + rule('M-7 13H7',tin,3) + rule('M-5 18H5',glass,3) + '</g>';
const pincer = cut('M11-4 24-9 30-25 25-35 38-29 34-5 16 12Z',ochre)
  + cut('M22-26 12-19 16-32 28-39 35-32 30-23Z',rim) + rule('M32-21 28-8 20-2',ink,3);
const drill = cut('M-6-10 -7-26 0-44 7-26 6-10Z',rim)
  + rule('M-4-32 4-28M-6-26 6-21M-6-20 6-15',ink,3);
const eye = disc(18,shadow) + disc(14,rim) + disc(11,ochre) + disc(8,ink) + disc(5,glass);
const core = cut('M-17-10 -8-20H8L17-10V19L10 27H-10L-17 19Z',tin)
  + cut('M-10 13H10V31H-10Z',shadow) + rule('M-7 21H7M-7 26H7',rim) + eye;
const spine = cut('M-15-27 -8-40H8L15-27 19 19 12 32H-12L-19 19Z',tin)
  + cut('M-12-24 -6-34H6L12-24 8-18H-8Z',shadow) + rule('M-8-25H8',glass,4)
  + cut('M-9-13H9V23H-9Z',bone) + rule('M-5-5H5M-5 2H5M-5 9H5',ink,3);
const container = (x, y, color) => `<g transform="translate(${x} ${y})">`
  + cut('M-8-13H8V13H-8Z',color) + rule('M-5-10H6',rim)
  + rule('M-4-6V9M0-6V9M4-6V9',shadow,2) + '</g>';
const tank = cut('M-8-14V-33L-4-39H4L8-33V-14Z',rim)
  + rule('M-7-30H7M-7-23H7',red,4);
const machines = {
  drone_mk1: () => pair(pincer+nacelle(24,12,tin)) + core,
  drone_mk2: () => drill + pair(cut('M12-14 34-20 40-5 18 18Z',shadow)
    + nacelle(29,5,ochre) + turn(35,drill)) + core,
  drone_mk3: () => pair(pincer + turn(138,pincer) + nacelle(17,19,red))
    + cut('M-22-21H22L25 9 11 25H-11L-25 9Z',bone) + eye,
  drone_mk4: () => disc(34,shadow) + disc(30,tin) + disc(24,ink)
    + repeat(6,i=>turn(60*i,tank)) + eye,
  trader_hauler_l: () => pair(nacelle(17,16,ochre)) + spine + pair(container(17,-8,ochre)),
  trader_freighter_m: () => pair(nacelle(23,18,rim) + container(26,-11,red))
    + spine + pair(container(13,2,bone)),
  trader_bulk_h: () => pair(nacelle(16,20,bone) + nacelle(32,14,red))
    + spine + pair(container(30,-18,bone)+container(14,-12,red)+container(30,9,ochre)),
  outpost_fuelsynth: () => disc(32,tin) + disc(28,shadow) + disc(19,ink)
    + repeat(4,i=>turn(90*i,tank)) + disc(16,red) + disc(11,ink)
    + cut('M0-10Q14 9 0 9Q-14 9 0-10Z',glass,1),
  outpost_habhub: () => repeat(3,i=>turn(i*60,rule('M0-37V37',tin,7)))
    + disc(37,rim) + disc(33,shadow) + disc(27,tin) + disc(24,ink)
    + repeat(6,i=>turn(i*60,cut('M-7-25V-39H7V-25Z',ochre)+rule('M-5-34H5',ink,3)))
    + disc(19,tin) + disc(14,shadow) + disc(9,glass),
};

const markers = new Map();
export function automationArt(id) {
  if (!Object.hasOwn(machines, id)) return '';
  if (!markers.has(id)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">${turn(23,machines[id]())}</svg>`;
    markers.set(id, `<img class="au-machine" alt="" width="96" height="96" draggable="false" src="data:image/svg+xml,${encodeURIComponent(svg)}">`);
  }
  return markers.get(id);
}
