// Side elevations on the Foundry's fitting bench. Static inline artwork has no
// raster ceiling, external requests or fragment IDs shared by repeated offers.
const ink = '#081018', steel = '#97afbd', edge = '#e3eee8', mid = '#455c70', dark = '#213141';
const amber = '#f4ac30', red = '#ed592f', cyan = '#58deef', bone = '#e4d6b5';
const plate = (d, color = mid, weight = 2) =>
  `<path d="${d}" fill="${color}" stroke="${ink}" stroke-width="${weight}" stroke-linejoin="round"/>`;
const seam = (d, color = edge, weight = 1) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${weight}"/>`;
const repeat = (count, dx, drawing, dy = 0) => Array.from({length: count}, (_, i) =>
  `<g transform="translate(${i * dx} ${i * dy})">${drawing}</g>`).join('');
const circle = (x, y, r, color, weight = 2) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="${ink}" stroke-width="${weight}"/>`;
const pin = (x, y) => circle(x, y, 2.1, steel, 1.6);
const hub = (x, y, r, color) =>
  circle(x, y, r, steel) + circle(x, y, r - 3, dark, 1) + circle(x, y, r * .55, color)
  + seam(`M${x-r*.32} ${y}h${r*.64}`, ink, 2);

// The recoil shoe and the rear service lug share hardpoints across the family.
const shoe = plate('M66 74h72l-13 22H82Z', dark) + plate('M75 89h58l-5 10H80Z', steel)
  + seam('M87 94h36', ink, 3) + seam('M93 94h19', amber, 2);
const breech = (paint, type = steel) => shoe
  + plate('M25 43h32v36H28l-8-7V50Z', mid) + seam('M24 56h13m-13 6h13m-13 6h13', ink, 4)
  + plate('M39 39 56 28h46l9 10h34l9 9v29l-15 9H52L37 73Z', dark)
  + plate('M43 40 58 30h42l8 9H70L56 51H41Z', type)
  + seam('M49 39 60 32h37') + seam('M68 35h23', ink, 3)
  + plate('M42 55h18l14-13h44l11 14v23H54L42 70Z', type)
  + plate('M53 75 86 43h18L68 79H56Z', paint, 1)
  + seam('M45 57h16l14-13h39') + seam('M84 72h35M89 67h30', mid, 2)
  + plate('M111 42h18v37h-18Z', mid) + pin(118,49) + pin(118,72) + pin(51,63)
  + plate('M131 34h14l10 12v29l-9 7h-15Z', steel)
  + seam('M135 39h7l9 10M135 77h8l7-6', edge, 1.5) + seam('M139 49v20', ink, 5);
const rail = (y) => `<g transform="translate(0 ${y})">`
  + plate('M128 0h141l12 5v8H128Z', mid) + seam('M157 2h112', edge, 2)
  + plate('M175 -3h64l9 8h-73Z', steel) + repeat(5, 9, seam('M182 0h5', ink, 2))
  + plate('M253 0h20l9 4v10h-29Z', bone) + seam('M260 1v13', red, 4) + '</g>';
const ring = (x, color) => plate(`M${x} 36h10l5 9v29l-5 10h-10l-5-10V45Z`, mid)
  + seam(`M${x} 40h6l4 7v25l-4 8h-6`, color, 3);
const tank = (color) => plate('M107 43h124v32H107Z', dark)
  + seam('M121 51h102M121 67h102', color, 5) + seam('M121 49h102', edge);
const fork = (color) => plate('M160 46 188 25h60l18 10v8h-61l-19 12v10l19 12h61v8l-18 10h-60l-28-21Z', steel)
  + plate('M183 41 193 30h49l10 8h-52l-17 12Z', dark)
  + seam('M200 42h62m-62 36h62', color, 3) + seam('M191 28h52m-49 62h46', edge)
  + repeat(3,9,seam('M205 82l-6 10', ink, 4)) + pin(190,84);
const pipes = (n, spacing) => repeat(n, 0, plate('M108 38h156v9H108Z', mid)
  + seam('M148 40h110', edge, 2) + plate('M245 36h27v13h-27Z', steel)
  + seam('M250 38v9m6-9v9m6-9v9', ink, 3), spacing);
const drum = (x,y,color) => hub(x,y,25,color) + repeat(3,6,seam(`M${x-7} ${y-5}v10`,ink,2));
const lens = plate('M211 42h40l10 8v18l-10 8h-40Z', steel)
  + plate('M231 40h13v38h-13Z', mid) + seam('M256 48v22', cyan, 4);

const elevations = {
  wpn_railgun_m: () => seam('M134 59h137', ink, 13) + seam('M145 59h114',cyan,3)
    + rail(35) + rail(69) + breech(red,bone) + ring(161,red),
  wpn_emp_disruptor_m: () => tank(cyan) + fork(cyan) + breech(cyan)
    + repeat(3,13,ring(148,cyan)) + hub(89,58,20,cyan)
    + plate('M92 45 80 60h8l-2 11 12-16h-8Z',edge,1),
  wpn_rcs_disruptor_m: () => tank(amber)
    + repeat(3,0,plate('M175 29h31l32-10h10v16l-34 10h-39Z',steel)
      + seam('M205 34 239 24',edge,2)+seam('M239 22v14',amber,5),24)
    + breech(amber,mid) + plate('M146 35h42l15 16v19l-15 16h-42Z',bone)
    + repeat(3,9,seam('M159 44v30',ink,5)) + seam('M148 40v42',red,4),
  wpn_concussion_cannon_m: () => tank(amber) + plate('M128 30h92l25 16v27l-25 16h-92Z',steel)
    + repeat(4,15,ring(154, amber)) + ring(229,bone) + breech(amber,bone)
    + drum(85,65,amber),
  wpn_momentum_sink_s: () => tank(cyan) + plate('M160 48 236 19h10v82h-10l-76-30Z',mid)
    + repeat(3,14,ring(168,cyan)) + plate('M224 22h15v76h-15Z',bone)
    + seam('M241 26v68',cyan,4) + breech(cyan,mid),
  wpn_gravity_marker_s: () => pipes(1,0) + plate('M123 51h104l-38 15h-66Z',steel)
    + plate('M185 39 220 16h22l-30 24Z',bone) + hub(207,38,10,cyan)
    + breech(cyan,bone) + ring(162,cyan),
  wpn_vector_mine_m: () => shoe + plate('M39 34h159l52 40-12 10H55L39 70Z',mid)
    + plate('M43 30h167v9H43Z',bone) + repeat(3,55,drum(94,61,amber))
    + plate('M48 78h159l12 10H65Z',steel)+repeat(6,10,seam('M77 79l-6 8',ink,4)),
  wpn_flak_turret_s: () => pipes(3,14) + breech(red,mid) + drum(89,61,red)
    + plate('M194 34h14v47h-14Z',bone) + seam('M200 38v40',red,3),
  wpn_missile_rack_m: () => shoe + repeat(3,0,plate('M51 26h173l24 8-24 8H51Z',bone)
    + seam('M203 27v14m9-14v14',red,5),22)
    + plate('M35 21h134l15 14v47l-15 12H35Z',mid)
    + plate('M46 26h105l12 12v40l-12 11H46Z',steel)
    + repeat(3,0,plate('M58 33h83l6 5-6 5H58Z',dark) + seam('M62 38h21',amber,3),19)
    + seam('M47 29v57m120-49v42',bone,4),
  wpn_beam_laser_m: () => tank(cyan) + lens + breech(cyan,bone)
    + repeat(5,11,ring(152,steel)) + seam('M141 59h102',ink,10) + seam('M141 58h102',cyan,4),
  wpn_plasma_cannon_m: () => tank(red) + fork(red) + breech(red,mid)
    + drum(152,59,red) + hub(212,60,15,amber) + seam('M225 60h45',red,3),
  wpn_autocannon_m: () => pipes(2,28) + breech(amber) + drum(78,71,steel)
    + repeat(2,41,ring(161,bone)),
  wpn_pulse_laser_m: () => tank(cyan) + lens + repeat(4,17,ring(154,cyan)) + breech(red)
    + plate('M55 38 82 18h43l11 20Z',bone) + seam('M85 25h35',red,5),
  wpn_autocannon_s: () => pipes(1,0) + plate('M123 48h84l-29 15h-55Z',steel)
    + breech(amber) + plate('M75 68h54l-21 37H56Z',dark)
    + repeat(5,8,seam('M81 73 68 99',amber,4)),
};

export function weaponProfile(id) {
  if (!Object.hasOwn(elevations, id)) return '';
  return `<svg viewBox="0 0 300 124" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-7 150 62)">${elevations[id]()}</g></svg>`;
}
