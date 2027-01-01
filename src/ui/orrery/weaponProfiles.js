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

// Small, replaceable pieces of the elevation. A drum is face-on. A field
// coil recedes around a tube. A rack shows the missiles held in its tray.
const gauge = (x,y,r,color) => circle(x,y,r,dark)
  + circle(x,y,r-4,ink,1)
  + Array.from({length:12}, (_,i) => `<g transform="rotate(${i*30} ${x} ${y})">`
    + seam(`M${x} ${y-r+1}v${i%3 ? 4 : 7}`,i%3?steel:color,i%3?1.5:3) + '</g>').join('')
  + hub(x,y,r*.47,color);
const vanes = (n, x, y, color) => repeat(n,10,plate(`M${x} ${y}h6l5 15v32l-5 14h-6l4-16v-31Z`,color)
  + seam(`M${x+2} ${y+2}l5 14v31`,edge,1));
const rack = (color,n) => repeat(n,0,plate('M102 29h131l25 7-25 7H102Z',steel)
  + plate('M220 29h16l24 7-24 7h-16z',color) + seam('M169 33h45',edge,2)
  + seam('M184 29v14m27-14v14',ink,3),17);
const iris = (color) => tank(color) + plate('M155 43 186 22h35l12 12v53l-12 10h-35l-31-22Z',mid)
  + gauge(202,59,33,color) + pin(169,48) + pin(169,71);
const cell = (color) => plate('M37 37h99l17 16v16l-17 17H37L23 72V52Z',mid)
  + plate('M34 39h80l-11 30H24V52Z',steel)
  + repeat(5,12,seam('M40 44l-7 19',dark,6)) + seam('M38 77h64',color,5)
  + hub(125,60,18,color) + shoe;
const grip = (color) => shoe + plate('M28 45 66 30l54 8 31 14v21l-25 9H56L28 67Z',dark)
  + plate('M29 44 64 29l34 3 12 12H65L36 56Z',bone)
  + plate('M48 54h40l22 14-9 12H51L31 64Z',color)
  + seam('M52 57h31M45 61h23',edge,1.4) + pin(55,71) + pin(92,69) + gauge(120,54,20,color);
const collar = (color) => plate('M232 32h24l12 9v37l-12 9h-24l-7-10V42Z',mid)
  + seam('M238 34v51m14-51v51',color,4) + seam('M262 42v34',edge,2);
const violet = '#c092fa', mint = '#7fd5a6';

const elevations = {
  // Salvage-yard hardware. The deformed hull plate has no firing axis.
  wpn_hull_accretion: () => shoe + plate('M31 61 53 25l66 9 37-16 32 40 54-14 27 29-59 16-71-6-19 18-70-15Z',mid)
    + plate('M64 43 119 36 171 78 87 88Z',bone) + plate('M137 40 160 22l33 38 32-7-14 30-49-6Z',red)
    + seam('M48 57 73 40l42-1 31 27M72 77l44-12',steel,4) + pin(168,53) + pin(114,76),
  wpn_incinerator_m: () => tank(red) + collar(red) + vanes(5,170,29,amber) + cell(red)
    + plate('M44 37V22h62l20 13-5 4Z',red) + seam('M53 26h49',bone,3)
    + seam('M166 74l-11 18H92',ink,8) + seam('M166 74l-11 18H92',amber,3),
  wpn_thermal_cooker: () => tank(amber) + plate('M147 38 252 24l-12 27-93 6Z',bone)
    + seam('M161 41 240 30',red,4) + plate('M151 89l99 12-12-31-87-3Z',mid)
    + repeat(6,10,seam('M170 73l-6 14',amber,5)) + grip(red),
  wpn_mass_driver: () => rail(37) + rail(68) + ring(241,steel) + vanes(5,159,29,mid)
    + cell(amber) + plate('M69 31h69l13 13H80Z',bone) + seam('M90 38h44',ink,3),
  wpn_torpedo_l: () => plate('M52 41h161l39 4 30 14-30 14-39 4H52Z',bone)
    + plate('M204 40h22l31 5 26 14-26 14-31 5h-22Z',red)
    + seam('M161 48h35m-36 4h20M235 48h13l19 9',edge,2) + ring(185,amber)
    + plate('M22 24h64l56 34-53 32H27l24-30Z',mid) + shoe
    + plate('M18 48h113l21 10-21 11H18Z',steel) + seam('M39 51v15m8-15v15m9-15v15',ink,4),
  wpn_micro_barrage_m: () => rack(amber,4) + plate('M154 25h26v71h-26Z',mid) + pin(166,35)
    + seam('M159 47h16m-16 7h16m-16 7h16m-16 7h16m-16 7h16',ink,3) + grip(amber),
  unique_nestbreaker_rack: () => rack(red,3) + plate('M122 28 150 14h65l16 13-7 4h-81Z',bone)
    + plate('M141 81h95l-22 15h-50Z',mid) + ring(194,red)
    + breech(red,bone) + seam('M73 63 83 53l7 9 7-9 5 10',edge,3),
  wpn_sticky_detonator: () => tank(amber) + grip(amber) + plate('M144 36h88v48h-88Z',steel)
    + repeat(4,21,circle(157,56,10,dark)+circle(157,56,6,amber)) + seam('M149 75h78',ink,4)
    + plate('M233 46h18v29h-18Z',mid),
  wpn_disc_launcher_m: () => tank(cyan) + plate('M148 39h118l-13 14H148zM148 79h118l-13-14H148Z',steel)
    + circle(201,59,37,edge) + gauge(201,59,32,cyan) + grip(steel),
  wpn_glaive_s: () => tank(amber) + plate('M176 59 257 15 230 58 257 104Z',bone)
    + plate('M176 59 236 30 210 59 236 89Z',red) + gauge(182,59,21,amber) + grip(red),
  unique_ironsong_ac: () => pipes(2,31) + plate('M143 45h87l-16 23h-71Z',bone)
    + repeat(5,11,seam('M164 49v13',ink,4)) + ring(234,red) + breech(red,bone) + drum(85,74,red),
  // Deep wells and gravity tools are built around the mass they hold.
  wpn_gravity_well_m: () => fork(violet) + plate('M138 22h66l-11 76h-64Z',mid)
    + gauge(200,59,42,violet) + circle(200,59,14,ink) + seam('M181 61q0-20 19-20',violet,3) + cell(violet),
  wpn_inertial_shunt_s: () => tank(cyan) + repeat(3,25,plate('M166 28h9l22 31-22 31h-9l18-31Z',cyan))
    + grip(cyan) + ring(242,steel),
  wpn_singularity_mortar_m: () => plate('M95 43l98-12 42-15 10 72-48-2-112 3Z',mid)
    + seam('M141 44 222 30m-76 19 52-9',edge,2) + ring(234,violet)
    + plate('M113 30h61l-22 52H96Z',violet) + cell(steel) + gauge(166,72,28,violet),
  wpn_tumbler_m: () => tank(amber) + fork(amber) + drum(197,61,amber) + drum(231,51,bone) + grip(amber),
  wpn_debris_orbit_s: () => tank(mint) + circle(191,58,42,mid) + circle(191,58,35,ink)
    + circle(191,58,32,dark) + circle(191,58,26,ink) + hub(191,58,13,mint)
    + circle(161,61,6,bone) + circle(219,45,6,bone) + circle(194,89,4,bone) + grip(mint),
  tool_grav_anchor: () => tank(bone) + ring(164,steel)
    + plate('M170 53h56l-24-30 25 4 26 32-26 32-25 5 24-31h-56Z',steel)
    + seam('M219 31l23 28-23 29',amber,4) + grip(bone),
  tool_polarity_inverter: () => tank(cyan) + fork(steel) + grip(bone)
    + plate('M218 25h31l17 10v8h-48Z',red) + plate('M218 76h48v9l-17 10h-31Z',cyan)
    + seam('M239 30v9m-5-5h10m-10 50h10',edge,2),
  tool_viscosity_field: () => iris(mint) + cell(mint)
    + plate('M29 46 47 22h56l11 13-14 11Z',mid) + seam('M47 35q8-10 16 0t16 0t16 0',mint,3),
  tool_seismic_gong: () => plate('M100 46h82l17 25H99Z',steel) + circle(201,59,46,bone) + gauge(201,59,40,amber)
    + circle(201,59,12,amber) + grip(steel) + seam('M115 33l41-13',steel,5) + circle(159,19,7,red),
  tool_quantum_sympathy: () => tank(violet) + plate('M125 47 169 17h63l20 54-20 23-87-12Z',mid)
    + seam('M158 32h74l10 38-60 6Z',violet,3) + gauge(178,41,23,cyan) + gauge(222,69,23,violet) + grip(violet),
  // Long optical cavities and keyed cooling vanes on the beam families.
  wpn_heavy_beam_l: () => tank(cyan) + lens + collar(cyan) + vanes(6,164,28,steel) + cell(cyan)
    + plate('M34 34 44 20h101l19 14Z',bone) + seam('M50 26h84',mid,4),
  unique_lighthouse_heavy_beam: () => tank(amber) + plate('M199 35 253 18h12v83h-12l-54-17Z',bone)
    + seam('M253 24v70',amber,9) + gauge(218,59,25,amber) + vanes(3,158,29,amber) + breech(amber,bone),
  wpn_siege_lance_l: () => rail(31) + rail(74) + seam('M118 58h162',ink,12)
    + seam('M118 58h162',cyan,4) + plate('M156 21h15l24 37-24 37h-15l19-37Z',steel)
    + cell(steel) + drum(74,60,cyan),
  unique_veil_cutter: () => tank(violet) + plate('M142 49 267 21l-21 24-71 13 71 13 21 24-125-28Z',bone)
    + seam('M155 54 245 35m-90 26 90 19',violet,4) + grip(violet),
  unique_mirrorjaw_pulse: () => tank(cyan) + fork(bone) + lens + breech(cyan)
    + plate('M160 31h54l-20 22h-19ZM160 86h54l-20-22h-19Z',steel)
    + seam('M178 35h25l-12 14m-13 32h25l-12-14',edge,3),
  wpn_plasma_cone_s: () => tank(red) + grip(amber) + plate('M146 47 236 22h14v74h-14l-90-25Z',mid)
    + seam('M161 52 234 36m-73 22h73m-73 7 73 15',amber,3) + seam('M242 24v70',red,6),
  wpn_conductive_primer: () => pipes(2,30) + vanes(6,161,29,mint)
    + seam('M238 44l17 14-17 13',cyan,3) + cell(mint),
  tool_thruster_hijacker: () => tank(red) + plate('M153 38h46l48 7 14-14h9v57h-9l-14-15-48 8h-46Z',steel)
    + repeat(4,12,seam('M165 42v34',dark,6)) + ring(232,red) + grip(red),
  tool_hardlight_prism: () => tank(cyan) + plate('M152 77 199 17 253 85Z',cyan)
    + plate('M199 17 203 68 253 85Z',mid) + plate('M152 77 203 68 253 85Z',steel)
    + seam('M177 54l18-23 2 28',edge,3) + grip(cyan),
  wpn_arc_caster: () => fork(cyan) + breech(cyan) + vanes(3,159,28,mid)
    + circle(255,36,10,steel) + circle(255,83,10,steel) + seam('M252 44l-20 14 21 2-9 16',cyan,3),
  // Alien assemblies suspend the emitter inside a hollow arc.
  wpn_saucer_death_ray: () => plate('M32 65Q122-26 239 47L151 55l-48 31Q64 86 32 65Z',steel)
    + plate('M52 67 99 37l126 2-95 18-21 27Z',dark) + gauge(108,59,28,mint)
    + seam('M148 58h125',mint,5) + circle(203,58,10,mint),
  wpn_saucer_annihilator: () => plate('M28 61Q125-18 251 31L153 60l98 28Q125 133 28 61Z',steel)
    + plate('M52 60 134 26l73 4-77 30 77 28-73 4Z',dark)
    + gauge(112,60,28,violet) + repeat(3,26,circle(165,60,11,violet)),

  // The Foundry rotary has an exposed jacket, a banded cluster of barrels
  // and an offset belt drum. The smaller pulse gun seats a single optic.
  wpn_bank_stream_m: () => pipes(4,11) + breech(amber)
    + plate('M178 34h13v52h-13zM222 34h11v52h-11z', steel)
    + seam('M181 37v45m44 0V37',edge,2) + seam('M185 41v37m44 0V41',ink,3)
    + drum(106,72,amber) + plate('M48 49h23l-4 20H44Z',red)
    + seam('M51 51l-4 16m10-16-4 16m10-16-4 16',ink,3),
  wpn_pulse_laser_s: () => tank(cyan) + lens + breech(cyan,bone)
    + plate('M144 38h43l15 12v18l-15 13h-43Z',mid) + hub(171,59,15,cyan)
    + seam('M147 42h32l15 10M148 76h13',edge,2),
  wpn_snarl_s: () => tank(steel) + fork(cyan) + breech(cyan) + drum(126,60,bone)
    + seam('M167 58l79-15-36 34-5-34 42 34-80-17',cyan,1.7),
  wpn_flamethrower_s: () => pipes(1,0) + breech(red)
    + plate('M190 47h70l-10 14h-55Z',amber) + seam('M145 72h25l20-17h58',amber,5)
    + plate('M92 71h63l9 8v17l-8 6H91l-8-6V78Z',red) + seam('M97 74v25m51-25v25',ink,5)
    + seam('M103 77h37',bone,3) + pin(132,45),
  wpn_concussion_cannon_s: () => plate('M118 39h85l30-14h9v68h-9l-30-14h-85Z',mid)
    + plate('M212 36l22-10v66l-22-11Z',amber) + repeat(4,10,seam('M164 38v42',steel,6)) + breech(amber),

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
