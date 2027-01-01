// Keep the secret face independent of the underlying deed, including its SVG.
const sealed = '<svg class="con-medal__emblem" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path class="con-emblem__core" d="M10 21H38V40H10Z M16 21V15A8 8 0 0 1 32 15V21 M24 28V33"/></svg>';

const DRAWN_EMBLEM = Object.freeze({
  // The same cuts carry from the small sockets to the full-size die.
  berth_assigned: 'M19 6V16L8 27V35L14 41V30L24 20L34 30V41L40 35V27L29 16V6 M22 12H26 M21 34L24 29L27 34L24 40Z',
  rock_has_a_price: 'M8 20L16 10L30 8L39 17L35 30L22 39L10 32Z M16 10L21 22L10 32 M21 22L39 17 M30 31H42 M36 25V37',
  out_of_the_pocket: 'M29 8H12L6 24L12 40H29 M20 14H15L11 24L15 34H20 M18 24H42L31 13 M42 24L31 35',
  made_contact: 'M24 17L29 24L24 31L19 24Z M14 15Q5 24 14 33 M34 15Q43 24 34 33 M9 10Q-4 24 9 38 M39 10Q52 24 39 38',
  light_ships_are_ammunition: 'M6 34L20 20L9 18L40 8L30 39L28 28L14 42 M8 40L22 26',
  razor_release: 'M12 12A17 17 0 1 0 36 12 M19 5H29 M24 5V11 M13 25H20L34 14 M31 10L40 19',
  keep_the_speed: 'M6 12L18 24L6 36 M19 12L31 24L19 36 M30 12L42 24L30 36',
  into_the_crucible: 'M24 42Q3 39 11 17L18 22Q15 12 26 4Q25 17 33 21L37 15Q46 36 24 42Z M24 42Q14 37 24 25Q34 37 24 42',
  tenth_wave: 'M9 10H39L35 32L24 41L13 32Z M18 16L30 30 M30 16L18 30',
  same_seed_same_day: 'M24 36A12 12 0 1 1 36 24 M24 12V6 M12 24H6 M36 24H42 M24 36V42 M19 24L24 17L29 24L24 31Z',
  walked_out: 'M26 8H10V40H26 M16 36V13L26 8V40Z M30 24H43L36 17 M43 24L36 31',
  paperwork_filed: 'M11 23V7H34V23 M16 13H28 M16 19H24 M6 25H16L20 31H28L32 25H42V40H6Z',
  returning_caller: 'M10 22A15 15 0 1 1 13 34 M10 22L5 12 M10 22L20 17 M22 24L27 20L31 25L26 29Z',
  ten_permits: 'M8 15V8H34V14 M14 20V14H40V38H14V20Z M27 20H34 M27 26H34 M27 32H31 M19 20V31 M8 21V33',
  the_hundred_thousand: 'M8 34H40V40H8Z M8 29L5 12L17 21L24 6L31 21L43 12L40 29Z M24 20V25',
  quarry: 'M13 11Q24 5 41 19L33 18L11 41L7 37L29 15Z M10 25L19 33 M30 37L35 27L42 36Z',
  long_haul: 'M6 30H31V38H6Z M13 30V38 M22 30V38 M31 34L37 27H43V34Z M5 18H24L32 10 M24 10L32 10L32 18',
  salvage_crew: 'M20 6H28V14H20Z M24 14V24Q39 22 34 34Q24 46 14 34L10 27L19 30 M35 10L42 17 M42 10L35 17',
  rope_well_wreck: 'M6 16L14 24L6 32Z M14 24H20 M34 16L40 9 M38 22L44 20 M32 32L39 38',
  feat_clean_tow: 'M5 19L14 24L5 29Z M14 24H29 M29 19H42V29H29Z M16 34L21 39L31 30',
  feat_hopper_swing: 'M25 9L35 13L32 22L21 19Z M25 21L15 34 M8 34L18 30L15 40Z M23 36Q36 34 39 22',
  feat_tug_won: 'M5 24H43 M9 17L18 24L9 31Z M39 17L30 24L39 31Z M18 9L24 15L33 5',
  // a sealed manifest, a berth stamp pressed on its corner
  signed_and_delivered: 'M14 9 H30 L35 14 V39 H14 Z M30 9 V14 H35 M18 17 H28 M18 21 H30 M18 25 H25 M27.6 30 V35 H34.4 V30',
  // a torn strip of ledger tape, its price ticked out to the side
  paper_trail: 'M16 7 H31 V34 L28.5 37.5 L26 34 L23.5 37.5 L21 34 L18.5 37.5 L16 34 Z M19.5 13 H27.5 M19.5 17.5 H27.5 M19.5 22 H25 M19.5 26.5 H27.5 M31 17.5 H37.5',
  // two stepped crests side by side, the second one taller
  better_than_last_time: 'M6 39 H42 M8 39 V33 H12 V29 H16 V26 H20 V39 M25 39 V31 H29 V25 H33 V19 H37 V13 H41 V39',
  // a counter drum: its wheels in their windows
  six_figures: 'M8 16 H40 Q43 24 40 32 H8 Q5 24 8 16 Z M12 19 H17 V29 H12 Z M19.5 19 H24.5 V29 H19.5 Z M27 19 H32 V29 H27 Z M34.5 19 H38 M34.5 29 H38 M13.5 22.5 H15.5 M13.5 25.5 H15.5 M21 22.5 H23 M21 25.5 H23 M28.5 22.5 H30.5 M28.5 25.5 H30.5',
  // two hulls joined by one sagging rope
  two_hulls_one_rope: 'M8 24 L16 19 L16 29 Z M40 24 L32 19 L32 29 Z M16 24 Q24 31 32 24',
  // the heavy mass at the line's end, speed chevrons behind it
  keep_the_heavy_end: 'M9 14 L27 28 M14 10 L30 25 M8 38 L14 34 M13 41 L19 37',
  // a taut cable with its warning ticks, a hull crossing above it
  watch_the_cable: 'M6 33 H42 M14 30 V36 M24 30 V36 M34 30 V36 M24 8 L31 15 L24 22 L17 15 Z',
  // one impact point; three wrecks fanned out from it
  one_mistake_three_wrecks: 'M10 24 L16 24 M13 21 L13 27 M26 12 L32 18 M32 12 L26 18 M33 22 L39 28 M39 22 L33 28 M25 33 L31 39 M31 33 L25 39',
  // the graze that missed: a hull, and the shot's curve just past it
  still_flying: 'M20 10 L28 24 L20 38 L12 24 Z M35 6 C41 16 41 32 35 42',
  // a hostile on the long line, arriving at the berth ring
  dragged_all_the_way: 'M7 24 L15 19 L15 29 Z M15 24 Q25 29 32 24',
  // the rock held; the hull that struck it did not
  the_rock_won: 'M22 9 L35 13 L40 25 L33 38 L18 36 L13 23 Z M22 9 L27 20 L23 31 M6 19 L12 23 M5 28 L12 27',
  // a well drawn as two open arcs, the hull already out the far side
  out_the_other_side: 'M13 31 A12 12 0 1 1 35 31 M20 31 A5.5 5.5 0 1 1 28 31 M31 15 L36 10 M38 5 L44 11 L38 17 L32 11 Z',
  // a wreck back on a fresh line, moving again
  one_job_left: 'M9 17 H21 V29 H9 Z M9 17 L21 29 M21 17 L9 29 M21 23 L31 23 M33 19 Q37 23 33 27',
  // the shot bends round the cover and flies on: cover is not a guarantee
  cover_not_guaranteed: 'M5 30 Q12 30 14 26 Q24 8 34 26 Q36 30 43 30',
  // the long way home: a hull on the return arc, its berth waiting
  back_with_your_name: 'M6 8 L12 12 L6 16 Z M12 12 Q22 15 30 25 M28 41 H40',
  // riding the shockwave out, streaks behind
  rode_the_blast: 'M37 5 L43 11 L37 17 L31 11 Z M28 18 L32 14 M24 22 L28 18',
  // the gap between two bodies that fit you exactly
  you_fit: 'M9 6 V42 M39 6 V42 M24 14 L29 24 L24 34 L19 24 Z',
  // a body's dotted line, corrected twice: two burns, one held course
  second_impulse: 'M8 12 Q22 18 24 24 Q26 30 40 36 M13 14 L17 10 M31 34 L35 30',
  // two hulls and the rock, all strung on the one rope
  two_hulls_one_rock: 'M4 24 H44 M9 19 L16 24 L9 29 Z M39 19 L32 24 L39 29 Z',
  // the wreck you threw met its own wing
  his_own_wingman: 'M6 24 L13 20 L13 28 Z M24 18 L29 24 L24 30 L19 24 Z M42 19 L35 24 L42 29 Z M13 14 L17 18 M15 11 L19 15',
  // the rope, cut clean once: two ends and the spark
  perfect_cut: 'M5 21 Q13 19 20 21 M28 27 Q35 29 43 27 M24 15 V11 M24 33 V37 M17 24 H13 M31 24 H35',
});
/** Circle and well accents a drawn emblem needs beyond its one path (stroked, dashed, or filled). */
const DRAWN_EMBLEM_EXTRA = Object.freeze({
  keep_the_heavy_end: '<circle cx="33" cy="31" r="7.5" class="con-emblem__core"></circle>',
  dragged_all_the_way: '<circle cx="38" cy="24" r="6" class="con-emblem__core"></circle>',
  cover_not_guaranteed: '<circle cx="24" cy="31" r="6" class="con-emblem__core"></circle>',
  back_with_your_name: '<circle cx="34" cy="31" r="6.5" class="con-emblem__core"></circle>',
  rode_the_blast: '<circle cx="20" cy="26" r="9" class="con-emblem__core"></circle><circle cx="20" cy="26" r="15" class="con-emblem__ring"></circle>',
  second_impulse: '<circle cx="24" cy="24" r="3.4" class="con-emblem__dot"></circle>',
  rope_well_wreck: '<circle cx="28" cy="24" r="9" class="con-emblem__core"></circle><circle cx="28" cy="24" r="4" class="con-emblem__core"></circle>',
  two_hulls_one_rock: '<circle cx="24" cy="24" r="5" class="con-emblem__core"></circle>',
  perfect_cut: '<circle cx="24" cy="24" r="2" class="con-emblem__dot"></circle>',
});
const STAMP = '<circle cx="31" cy="32.5" r="8.4" class="con-emblem__seal"></circle><circle cx="31" cy="32.5" r="5.6" class="con-emblem__ring"></circle>';
export function medalStamp(row) {
  const id = row?.masked ? null : row?.id;
  const d = DRAWN_EMBLEM[id];
  if (!Object.hasOwn(DRAWN_EMBLEM, id)) return sealed;
  const extra = id === 'signed_and_delivered' ? STAMP
    : id === 'paper_trail' ? '<circle cx="38.6" cy="17.5" r="1.8" class="con-emblem__dot"></circle>'
    : DRAWN_EMBLEM_EXTRA[id] || '';
  return `<svg class="con-medal__emblem" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path class="con-emblem__core" d="${d}"></path>${extra}</svg>`;
}
