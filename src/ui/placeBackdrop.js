// Places: the painted room a screen stands in, and the light that keeps it alive.
//
// A place is one 16:9 painting, the lamps that burn in it and the sparks in its air. The painting is
// drawn on a "fit" box that covers the screen the way object-fit:cover does, so a lamp, a spark or a
// screen's own object can be seated in the PAINTING's coordinates and stay on the thing it lights at
// every window size. `placeSeatCss` gives a screen sheet the same numbers.
//
// Everything that moves is an opacity or a translate on a small element, so a still menu costs no
// repaint. Reduced motion keeps the room and its light and drops the drift, the flicker and the sparks.
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { ensureStyle } from './kit/style.js';
import { reducedMotion } from './orrery/motion.js';
import { createBrandMark } from './brandMark.js';

const ROOT = 'assets/ui/generated/places/';
/** Width over height of every painting. */
export const PLACE_RATIO = 1.7768;
const FADE_MS = 420;
const DRIFT_PX = 9;

const lamp = (x, y, r, color = '255 176 74', kind = 'burn', a = 0.34) => Object.freeze({ x, y, r, color, kind, a });
const CYAN = '96 214 255';
const HOT = '255 122 40';
const RED = '255 64 44';
// A desk's room steps back behind the name across its top and the doors along its bottom.
const DESK = 'linear-gradient(180deg, rgb(6 8 11 / .8) 0%, rgb(6 8 11 / .42) 12%, rgb(6 8 11 / .12) 24%, rgb(6 8 11 / .3) 60%, rgb(6 8 11 / .6) 100%)';

/**
 * at      which part of the painting survives the crop, x% y%
 * lamps   x, y and radius in % of the painting's width/height/width
 * sparks  the box they rise from, in % of the painting, how many, and their colour
 * tag     where somebody has sprayed the smiley, its width in % and its tilt
 * shade   how much the room steps back for the words over it (CSS background list)
 */
export const PLACES = Object.freeze({
  // Run Over's lift is its own picture, seated by crucibleResultsLayouts.js; the lamps and the flood live here.
  'service-lift': {
    src: 'assets/ui/generated/run-over/service-lift-x3.webp', at: [76, 46],
    lamps: [
      { x: 66.2, y: 30.9, r: 5.4, color: '255 178 70', a: 0.5, kind: 'flicker' }, { x: 85.9, y: 30.9, r: 5.4, color: '255 178 70', a: 0.5, kind: 'flicker' },
      { x: 66.2, y: 46.9, r: 5.4, color: '255 178 70', a: 0.5, kind: 'flicker' }, { x: 85.9, y: 46.9, r: 5.4, color: '255 178 70', a: 0.5, kind: 'buzz' },
      { x: 66.2, y: 63.3, r: 5.4, color: '255 178 70', a: 0.5, kind: 'flicker' }, { x: 85.9, y: 63.3, r: 5.4, color: '255 178 70', a: 0.5, kind: 'flicker' },
      { x: 59.6, y: 15.4, r: 6.4, color: '90 225 255', a: 0.55, kind: 'breathe' },
      { x: 66.3, y: 86.8, r: 3.2, color: '255 70 50', a: 0.7, kind: 'beacon' }, { x: 86.6, y: 86.8, r: 3.2, color: '255 70 50', a: 0.7, kind: 'beacon' },
    ],
    shade: 'linear-gradient(90deg, rgb(4 8 12 / .74) 0%, rgb(4 8 12 / .58) 40%, transparent 58%)',
  },
  'cell-door': Object.freeze({
    at: [85, 44],
    lamps: [lamp(60.3, 6.8, 10, undefined, 'breathe', .22), lamp(69.7, 12.8, 8), lamp(91.2, 46, 4)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .42), transparent 46%), linear-gradient(0deg, rgb(6 8 11 / .88), transparent 14%)',
  }),
  'pit-bay': Object.freeze({
    at: [0, 62],
    lamps: [lamp(78, 24, 25, HOT, 'furnace', 0.4), lamp(59.4, 27, 5), lamp(94.4, 25.5, 5), lamp(49.8, 80.3, 7), lamp(78.6, 82.6, 7),
      lamp(44.2, 60.5, 5), lamp(93.7, 64.5, 5), lamp(39.7, 76, 2.6, CYAN, 'burn', 0.3), lamp(91.1, 80.5, 2.6, CYAN, 'burn', 0.3)],
    sparks: { x: 66, y: 44, w: 24, h: 6, n: 16, color: '#ffb35a' },
    tag: { x: 80.6, y: 21, w: 8.6, tilt: -13 },
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .62) 0%, rgb(6 8 11 / .3) 34%, transparent 46%), linear-gradient(0deg, rgb(6 8 11 / .94) 0%, rgb(6 8 11 / .66) 11%, transparent 24%)',
  }),
  'trade-floor': Object.freeze({
    at: [50, 22],
    lamps: [lamp(48.2, 1.4, 7), lamp(75.2, 1.4, 7), lamp(14.2, 4, 7), lamp(91.4, 13.6, 6), lamp(26.6, 15.7, 5), lamp(10.8, 47.5, 4, CYAN, 'burn', 0.26), lamp(69, 33, 14, CYAN, 'breathe', 0.12)],
    sparks: null,
    shade: DESK,
  }),
  'bar-room': Object.freeze({
    at: [50, 20],
    lamps: [lamp(17.6, 10.4, 13), lamp(30.9, 19.4, 5, CYAN, 'buzz', 0.36), lamp(64.8, 35, 9, RED, 'breathe', 0.34), lamp(81.4, 13.2, 5), lamp(71.8, 19.6, 4), lamp(97.6, 47, 5, '255 176 74', 'flicker', 0.36), lamp(80.8, 42, 3, '255 176 74', 'flicker', 0.36)],
    sparks: null,
    shade: DESK,
  }),
  'dispatch-hall': Object.freeze({
    at: [50, 30],
    lamps: [lamp(25.7, 6.5, 6, undefined, 'flicker'), lamp(37.8, 6.3, 6), lamp(49.4, 6.3, 6), lamp(61.9, 6.4, 6, undefined, 'buzz'), lamp(73.8, 6.5, 6), lamp(7, 13.1, 4, CYAN, 'burn', 0.3), lamp(91.4, 87.7, 4, CYAN, 'breathe', 0.24)],
    sparks: null,
    shade: DESK,
  }),
  'dry-dock': Object.freeze({
    at: [50, 40],
    lamps: [lamp(17.6, 21, 7, CYAN, 'buzz', 0.62), lamp(39.4, 34.2, 4), lamp(63.3, 35.2, 4), lamp(37.7, 46.4, 5), lamp(73.4, 46.4, 5), lamp(32.9, 60.7, 6, undefined, 'flicker'), lamp(77.9, 60.5, 6), lamp(10.4, 9.4, 5), lamp(93, 11, 5)],
    sparks: { x: 16.6, y: 21, w: 2, h: 1, n: 12, color: '#bfeaff' },
    shade: DESK,
  }),
  embassy: Object.freeze({
    at: [50, 40],
    lamps: [lamp(50, 34.5, 9), lamp(2.4, 50.5, 5), lamp(97.5, 50.4, 5), lamp(13.6, 53.9, 4), lamp(86.2, 53.9, 4), lamp(36.6, 2.2, 5), lamp(63.4, 2.2, 5), lamp(38.4, 12, 4), lamp(61.4, 12, 4)],
    sparks: null,
    shade: DESK,
  }),
  'counting-house': Object.freeze({
    at: [50, 40],
    lamps: [lamp(70.7, 52, 13, undefined, 'breathe', 0.4), lamp(7.6, 7.3, 9), lamp(88.2, 2.6, 9), lamp(26.8, 18.8, 5, undefined, 'buzz'), lamp(82.9, 14.6, 4, CYAN, 'burn', 0.3)],
    sparks: null,
    shade: DESK,
  }),
  'works-floor': Object.freeze({
    at: [50, 40],
    lamps: [lamp(51, 46.8, 9, HOT, 'furnace', 0.5), lamp(12.4, 18.9, 8, HOT, 'furnace', 0.42), lamp(24.9, 9.9, 5), lamp(68.4, 15.6, 5), lamp(31.6, 24.6, 5, undefined, 'buzz'), lamp(5.1, 17.1, 4), lamp(96.7, 19.8, 5), lamp(91.5, 52, 7, CYAN, 'breathe', 0.26)],
    sparks: { x: 9, y: 17, w: 8, h: 6, n: 14, color: '#ff9a4a' },
    shade: DESK,
  }),
  'release-yard': Object.freeze({
    at: [28, 40],
    lamps: [lamp(87.5, 6.4, 10, undefined, 'buzz', 0.44), lamp(47, 13, 3), lamp(77.8, 11.6, 3), lamp(38.4, 76, 3, CYAN, 'breathe', 0.4), lamp(94.7, 72.2, 3, CYAN, 'breathe', 0.4), lamp(43, 42, 2.4, CYAN, 'breathe', 0.34), lamp(82.4, 42, 2.4, CYAN, 'breathe', 0.34)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .74) 0%, rgb(6 8 11 / .6) 40%, rgb(6 8 11 / .16) 62%, transparent 80%), linear-gradient(0deg, rgb(6 8 11 / .7) 0%, transparent 18%)',
  }),
  'wreck-dock': Object.freeze({
    at: [40, 50],
    lamps: [lamp(94.8, 7.4, 17, RED, 'beacon', 0.6), lamp(47.9, 45.1, 7, undefined, 'flicker', 0.44), lamp(64, 55, 5, HOT, 'furnace', 0.36), lamp(93.1, 75.9, 2.4, undefined, 'beacon', 0.5)],
    sparks: { x: 60, y: 52, w: 8, h: 8, n: 10, color: '#ff8a4a' },
    shade: 'linear-gradient(90deg, rgb(6 7 10 / .66) 0%, rgb(6 7 10 / .4) 38%, transparent 56%)',
  }),
  // the saves: one ship under the lamp on the plinth, the garage bays along the front (frontDoorLayouts.js)
  'save-hall': Object.freeze({
    at: [60, 40],
    lamps: [lamp(73.8, 25, 8, undefined, 'flicker', 0.5), lamp(56.6, 64.4, 2.6, CYAN, 'breathe', 0.44), lamp(90.4, 64.4, 2.6, CYAN, 'breathe', 0.44)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .3) 44%, transparent 58%), linear-gradient(0deg, rgb(6 8 11 / .9) 0%, rgb(6 8 11 / .5) 22%, transparent 36%)',
  }),
  // the back of the house (screenRooms.js says which screen stands in which)
  'signal-room': Object.freeze({
    at: [100, 40],
    lamps: [lamp(70, 5.4, 9, undefined, 'flicker', 0.42), lamp(93, 29, 6), lamp(61.7, 35, 4.4), lamp(66.8, 38.6, 3, undefined, 'breathe', 0.3), lamp(84.5, 38, 4, undefined, 'breathe', 0.3), lamp(93.1, 48, 2.4, CYAN, 'breathe', 0.4), lamp(86.6, 69.8, 3, CYAN, 'burn', 0.3)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .34) 46%, transparent 60%)',
  }),
  'training-rig': Object.freeze({
    at: [62, 40],
    lamps: [lamp(90, 25.5, 9, undefined, 'flicker', 0.46), lamp(73.7, 78, 2.2, CYAN, 'breathe', 0.5), lamp(95.2, 79.8, 2.8, CYAN, 'burn', 0.4), lamp(22.8, 9, 3, CYAN, 'burn', 0.3)],
    sparks: null,
    shade: 'radial-gradient(46% 40% at 10% 6%, rgb(6 8 11 / .86) 0%, rgb(6 8 11 / .6) 50%, transparent 100%), linear-gradient(90deg, rgb(6 8 11 / .66) 0%, rgb(6 8 11 / .5) 10%, transparent 24%), linear-gradient(0deg, rgb(6 8 11 / .8) 0%, transparent 16%)',
  }),
  'trophy-wall': Object.freeze({
    at: [40, 0],
    lamps: [lamp(18.1, 3.7, 8, undefined, 'burn', 0.4), lamp(39.2, 5.9, 8, undefined, 'flicker', 0.4), lamp(57.9, 8.4, 8, undefined, 'burn', 0.4), lamp(76.1, 10.5, 8, undefined, 'buzz', 0.4), lamp(91.5, 12.3, 7), lamp(4.3, 4.6, 2.6, CYAN, 'breathe', 0.4), lamp(99, 10.5, 2.6, CYAN, 'breathe', 0.4)],
    sparks: null,
    shade: 'radial-gradient(46% 11% at 22% 25%, rgb(6 8 11 / .94) 0%, rgb(6 8 11 / .8) 55%, transparent 100%), linear-gradient(0deg, rgb(6 8 11 / .82) 0%, rgb(6 8 11 / .5) 50%, transparent 76%)',
  }),
  'mint-press': Object.freeze({
    at: [0, 50],
    lamps: [lamp(86, 17, 9, undefined, 'flicker', 0.46), lamp(77.4, 33.5, 4, CYAN, 'breathe', 0.4), lamp(17, 91, 7, undefined, 'breathe', 0.26), lamp(60, 91, 7, undefined, 'breathe', 0.26)],
    sparks: { x: 20, y: 80, w: 34, h: 12, n: 7, color: '#ffb347' },
    shade: 'radial-gradient(34% 26% at 8% 6%, rgb(6 8 11 / .9) 0%, rgb(6 8 11 / .66) 50%, transparent 100%), linear-gradient(270deg, rgb(6 8 11 / .62) 0%, rgb(6 8 11 / .3) 30%, transparent 44%)',
  }),
  'tape-archive': Object.freeze({
    at: [50, 40],
    lamps: [lamp(50, 13.4, 8, undefined, 'burn', 0.4), lamp(11.8, 3.4, 6), lamp(24, 22, 4.4, undefined, 'buzz', 0.4), lamp(87.8, 3.2, 6), lamp(77.4, 21, 4.4), lamp(89.8, 40.8, 5, undefined, 'flicker', 0.44)],
    sparks: null,
    shade: 'radial-gradient(34% 26% at 8% 6%, rgb(6 8 11 / .9) 0%, rgb(6 8 11 / .66) 50%, transparent 100%), linear-gradient(0deg, rgb(6 8 11 / .6) 0%, transparent 24%), linear-gradient(90deg, rgb(6 8 11 / .5) 0%, transparent 40%)',
  }),
  'briefing-room': Object.freeze({
    at: [100, 40],
    lamps: [lamp(70.6, 9.4, 15, undefined, 'flicker', 0.4), lamp(43, 34, 2.4, CYAN, 'breathe', 0.5)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .56) 0%, rgb(6 8 11 / .3) 40%, transparent 56%)',
  }),
  'clock-heart': Object.freeze({
    at: [0, 50],
    lamps: [lamp(7.9, 8.6, 5.6), lamp(3.9, 31.6, 4.6, undefined, 'buzz', 0.4), lamp(3.6, 74, 5.4, undefined, 'flicker', 0.42), lamp(66.6, 84.6, 5.6), lamp(69, 11, 3, CYAN, 'breathe', 0.34)],
    sparks: null,
    shade: 'radial-gradient(34% 26% at 8% 6%, rgb(6 8 11 / .9) 0%, rgb(6 8 11 / .66) 50%, transparent 100%), linear-gradient(0deg, rgb(6 8 11 / .82) 0%, transparent 12%), linear-gradient(270deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .3) 24%, transparent 32%)',
  }),
  'prototype-lab': Object.freeze({
    at: [100, 50],
    lamps: [lamp(24.5, 5.4, 8, undefined, 'burn', 0.36), lamp(76.8, 5.4, 8, undefined, 'flicker', 0.36), lamp(14, 41, 4), lamp(8.6, 37.8, 4, CYAN, 'burn', 0.4), lamp(18.7, 34.6, 2.6, CYAN, 'breathe', 0.5), lamp(13, 55.6, 6, CYAN, 'breathe', 0.34)],
    sparks: null,
    shade: 'radial-gradient(34% 26% at 8% 6%, rgb(6 8 11 / .9) 0%, rgb(6 8 11 / .66) 50%, transparent 100%), linear-gradient(0deg, rgb(6 8 11 / .82) 0%, transparent 12%), linear-gradient(270deg, rgb(6 8 11 / .44) 0%, rgb(6 8 11 / .24) 24%, transparent 32%)',
  }),
  'locker-row': Object.freeze({
    at: [100, 40],
    lamps: [lamp(70.4, 6.6, 13, undefined, 'flicker', 0.4), lamp(51.4, 28, 5, undefined, 'breathe', 0.4), lamp(93.4, 27.6, 5, CYAN, 'burn', 0.44)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .3) 38%, transparent 54%)',
  }),
  'refit-bay': Object.freeze({
    at: [50, 50],
    lamps: [lamp(54.6, 15, 12, '#ff9a34', 'furnace', 0.4), lamp(31.6, 4.4, 6), lamp(50, 1.6, 5, undefined, 'buzz', 0.4), lamp(68.6, 4.4, 6), lamp(37, 73.8, 3, undefined, 'breathe', 0.4), lamp(62.8, 73.8, 3, undefined, 'breathe', 0.4), lamp(26, 18.8, 2.2, CYAN, 'breathe', 0.5), lamp(73.8, 18.8, 2.2, CYAN, 'breathe', 0.5)],
    sparks: { x: 53, y: 14, w: 8, h: 8, n: 14, color: '#ffb347' },
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, transparent 34%, transparent 66%, rgb(6 8 11 / .5) 100%), linear-gradient(0deg, rgb(6 8 11 / .9) 0%, transparent 26%), linear-gradient(180deg, rgb(6 8 11 / .74) 0%, transparent 22%)',
  }),
  'drone-nest': Object.freeze({
    at: [100, 40],
    lamps: [lamp(18, 7.6, 8, undefined, 'flicker', 0.4), lamp(48, 3, 8), lamp(58, 17.6, 3, CYAN, 'breathe', 0.4), lamp(94.2, 12.6, 3, CYAN, 'burn', 0.4), lamp(70.8, 42.6, 3, CYAN, 'breathe', 0.5), lamp(58, 61.4, 3, CYAN, 'breathe', 0.4),
      lamp(66, 14, 4), lamp(85.4, 11, 4), lamp(67.2, 36, 4), lamp(85.4, 35.4, 4), lamp(68.4, 62.4, 4, undefined, 'buzz', 0.3), lamp(85.6, 62.6, 4)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .34) 46%, transparent 60%)',
  }),
  'claim-office': Object.freeze({
    at: [100, 40],
    lamps: [lamp(66, 4, 9, undefined, 'flicker', 0.42), lamp(94.2, 29.4, 6), lamp(51.4, 39.2, 4, CYAN, 'buzz', 0.4), lamp(98, 83.8, 2.4, CYAN, 'breathe', 0.4)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .3) 40%, transparent 54%)',
  }),
  'card-table': Object.freeze({
    at: [40, 100],
    lamps: [lamp(26.8, 19.4, 13, undefined, 'flicker', 0.4), lamp(82.4, 12, 4, CYAN, 'buzz', 0.4)],
    sparks: { x: 18, y: 26, w: 18, h: 10, n: 10, color: '#ffd9a0' },
    shade: 'linear-gradient(180deg, rgb(6 8 11 / .72) 0%, rgb(6 8 11 / .5) 22%, transparent 40%)',
  }),
  'swing-yard': Object.freeze({
    at: [100, 40],
    lamps: [lamp(62.4, 23.6, 5), lamp(58.4, 36, 5, undefined, 'flicker', 0.4), lamp(92, 11.2, 6), lamp(72, 58, 6, HOT, 'furnace', 0.4), lamp(98, 77.4, 2.6, CYAN, 'breathe', 0.4)],
    sparks: { x: 70, y: 56, w: 5, h: 5, n: 14, color: '#ffb35a' },
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .6) 0%, rgb(6 8 11 / .6) 58%, transparent 74%)',
  }),
  'scrap-stall': Object.freeze({
    at: [50, 20],
    lamps: [lamp(26.5, 8.6, 8, undefined, 'flicker', 0.4), lamp(73.2, 8.6, 8), lamp(90, 11.6, 4, CYAN, 'buzz', 0.44), lamp(18, 87, 5, undefined, 'breathe', 0.24), lamp(81.6, 87, 5, undefined, 'breathe', 0.24)],
    sparks: null,
    shade: 'radial-gradient(52% 30% at 22% 9%, rgb(6 8 11 / .9) 0%, rgb(6 8 11 / .74) 55%, transparent 100%)',
  }),
  'wanted-room': Object.freeze({
    at: [30, 50],
    lamps: [lamp(94.4, 9.6, 7, RED, 'beacon', 0.62), lamp(73.2, 23, 7, undefined, 'flicker', 0.42), lamp(75.2, 77.8, 2, CYAN, 'breathe', 0.5), lamp(82, 77.8, 2, CYAN, 'breathe', 0.5), lamp(89.3, 78, 2, CYAN, 'breathe', 0.5)],
    sparks: null,
    shade: 'linear-gradient(90deg, transparent 46%, rgb(6 8 11 / .3) 60%)',
  }),
  'race-garage': Object.freeze({
    at: [100, 40],
    lamps: [lamp(66.2, 11, 8, undefined, 'flicker', 0.4), lamp(95.2, 12.2, 8), lamp(57.6, 28.7, 3.4, RED, 'beacon', 0.5), lamp(57.6, 36.4, 3.4, undefined, 'breathe', 0.4), lamp(57.6, 43, 3.4, CYAN, 'breathe', 0.4), lamp(89, 53.5, 6, HOT, 'furnace', 0.4), lamp(47.3, 67.6, 3, CYAN, 'burn', 0.3), lamp(78, 31.5, 2.4, CYAN, 'burn', 0.3)],
    sparks: null,
    shade: 'linear-gradient(90deg, rgb(6 8 11 / .5) 0%, rgb(6 8 11 / .3) 46%, transparent 62%)',
  }),
  // The ship page stands in the station's dry dock and the range in the training bay: same paintings, own words over them.
  'own-berth': Object.freeze({ src: `${ROOT}dry-dock.webp`, at: [50, 40], lamps: [lamp(39.4, 34.2, 4), lamp(63.3, 35.2, 4), lamp(37.7, 46.4, 5), lamp(73.4, 46.4, 5), lamp(93, 11, 5)], sparks: null, shade: DESK }),
  'drill-board': Object.freeze({ src: `${ROOT}training-rig.webp`, at: [62, 40], lamps: [lamp(90, 25.5, 9, undefined, 'flicker', 0.3)], sparks: null, shade: 'linear-gradient(0deg, rgb(6 8 11 / .74), rgb(6 8 11 / .74))' }),
  berths: Object.freeze({
    at: [40, 100],
    lamps: [lamp(8, 68.4, 6, undefined, 'flicker', 0.44), lamp(16.6, 68.2, 6, undefined, 'burn', 0.44), lamp(25, 67.2, 3, CYAN), lamp(33, 67.2, 3, CYAN, 'buzz'), lamp(40.6, 67.2, 3, CYAN), lamp(48.4, 67.2, 3, CYAN), lamp(56, 67.2, 3, CYAN), lamp(63.7, 67.2, 3, CYAN), lamp(71.3, 67.2, 3, CYAN, 'buzz'), lamp(78.7, 67.2, 3, CYAN), lamp(86.2, 67.2, 3, CYAN), lamp(93.6, 67.2, 3, CYAN)],
    sparks: null,
    shade: 'linear-gradient(180deg, rgb(6 8 11 / .3) 0%, rgb(6 8 11 / .1) 60%, transparent)',
  }),
});

const CSS = `
/* screens hand their children positions and stacking; a room is never one of those children */
@layer base { .sf-place { position:absolute !important; inset:0 !important; width:auto !important; height:var(--place-height, auto) !important; margin:0 !important; z-index:-1 !important; } }
/* A recorded fight playing behind the end of a run is the better picture: the painting steps aside for it.
   Only there: the docked station and the Swarm door also run a live scene, and their paintings stand in front. */
:is([data-screen="gameOver"], [data-screen="crucibleResults"])[data-k-stage="live"] > .sf-place { opacity:0; visibility:hidden; }
.sf-place { position:absolute; inset:0; z-index:-1; overflow:hidden; pointer-events:none; background:#07090c; contain:strict; container-type:size; }
.sf-place__fit { position:absolute; width:max(100cqw, calc(100cqh * ${PLACE_RATIO})); height:max(100cqh, calc(100cqw / ${PLACE_RATIO}));
  left:calc((100cqw - max(100cqw, calc(100cqh * ${PLACE_RATIO}))) * var(--at-x)); top:calc((100cqh - max(100cqh, calc(100cqw / ${PLACE_RATIO}))) * var(--at-y));
  opacity:0; transition:opacity ${FADE_MS}ms ease-out, translate 700ms cubic-bezier(.16, .8, .3, 1); }
.sf-place__fit.is-on { opacity:1; }
.sf-place__img { position:absolute; left:-1.4%; top:-1.4%; width:102.8%; height:102.8%; display:block; object-fit:fill; }
.sf-place__lamp { position:absolute; aspect-ratio:1; translate:-50% -50%; border-radius:50%; opacity:var(--a);
  background:radial-gradient(closest-side, rgb(var(--c)) 0%, rgb(var(--c) / .42) 26%, rgb(var(--c) / .12) 58%, transparent 100%); mix-blend-mode:screen; }
.sf-place__shade { position:absolute; inset:0; }
.sf-place__dark { position:absolute; inset:0; background:#05070a; opacity:0; }
.sf-place__spark { position:absolute; width:var(--s); height:var(--s); background:var(--c); opacity:0; border-radius:1px; }

/* the lamps: each burns in its own time, so the room never pulses as one */
html:not(.sf-reduce-motion) .sf-place__lamp[data-kind="furnace"] { animation:sf-place-furnace 5.2s ease-in-out var(--d) infinite; }
html:not(.sf-reduce-motion) .sf-place__lamp[data-kind="breathe"] { animation:sf-place-breathe 3.6s ease-in-out var(--d) infinite; }
html:not(.sf-reduce-motion) .sf-place__lamp[data-kind="flicker"] { animation:sf-place-flicker 2.7s linear var(--d) infinite; }
html:not(.sf-reduce-motion) .sf-place__lamp[data-kind="buzz"] { animation:sf-place-buzz 7.3s steps(1, end) var(--d) infinite; }
html:not(.sf-reduce-motion) .sf-place__lamp[data-kind="beacon"] { animation:sf-place-beacon 2.2s ease-in-out var(--d) infinite; }
html:not(.sf-reduce-motion) .sf-place__spark { animation:sf-place-spark var(--t) linear var(--d) infinite; }
@keyframes sf-place-furnace { 0%, 100% { opacity:var(--a); } 38% { opacity:calc(var(--a) * .7); } 61% { opacity:calc(var(--a) * 1.14); } 78% { opacity:calc(var(--a) * .84); } }
@keyframes sf-place-breathe { 0%, 100% { opacity:var(--a); } 50% { opacity:calc(var(--a) * .5); } }
@keyframes sf-place-flicker { 0%, 100% { opacity:var(--a); } 21% { opacity:calc(var(--a) * .74); } 34% { opacity:calc(var(--a) * 1.06); } 57% { opacity:calc(var(--a) * .82); } 80% { opacity:calc(var(--a) * 1.02); } }
@keyframes sf-place-buzz { 0%, 91%, 94%, 97%, 100% { opacity:var(--a); } 92.5%, 95.5% { opacity:calc(var(--a) * .16); } }
@keyframes sf-place-beacon { 0%, 100% { opacity:calc(var(--a) * .16); } 46%, 54% { opacity:var(--a); } }
@keyframes sf-place-spark { 0% { opacity:0; translate:0 0; } 8% { opacity:.95; } 70% { opacity:.6; } 100% { opacity:0; translate:var(--dx) var(--dy); } }

/* the room lights when you walk in: two false starts, then it holds */
html:not(.sf-reduce-motion) .sf-place.is-striking > .sf-place__dark { animation:sf-place-strike 620ms steps(1, end) both; }
@keyframes sf-place-strike { 0% { opacity:.86; } 14% { opacity:.3; } 22% { opacity:.8; } 40% { opacity:.18; } 47% { opacity:.55; } 62% { opacity:.12; } 80% { opacity:.05; } 100% { opacity:0; } }
`;

/** The CSS lengths that seat something on the painting: `--pw`/`--ph` its drawn size, `--px`/`--py` its corner.
 *  The element that reads them stands in a size container (the screen or its front). */
export function placeSeatCss(id) {
  const [x, y] = PLACES[id].at;
  return `--pw:max(100cqw, calc(100cqh * ${PLACE_RATIO})); --ph:max(100cqh, calc(100cqw / ${PLACE_RATIO}));`
    + ` --px:calc((100cqw - max(100cqw, calc(100cqh * ${PLACE_RATIO}))) * ${x / 100}); --py:calc((100cqh - max(100cqh, calc(100cqw / ${PLACE_RATIO}))) * ${y / 100});`;
}

/** Most phone sheets skip paintings. The Swarm door seats its bay on every device. */
export const isPhone = (doc = globalThis.document) => doc?.documentElement?.dataset?.sfMobile === '1';

export const placeUrl = (id) => runtimeAssetUrl(PLACES[id].src || `${ROOT}${id}.webp`, import.meta.url);

// Hidden screen mounts may warm a dozen rooms before the first flight. Keep
// an image only while its request is pending. A null entry records a warm
// URL without keeping a detached full-screen painting alive behind gameplay.
const warmed = new WeakMap();
export function warmPlace(id, doc = globalThis.document) {
  if (!PLACES[id] || typeof doc?.createElement !== 'function') return;
  let requests = warmed.get(doc);
  if (!requests) warmed.set(doc, requests = new Map());
  if (requests.has(id)) return;
  const img = doc.createElement('img');
  img.decoding = 'async';
  requests.set(id, img);
  img.addEventListener('load', () => requests.set(id, null), { once: true });
  img.addEventListener('error', () => requests.delete(id), { once: true });
  img.src = placeUrl(id);
}

// One fixed scatter: the sparks look thrown, and two visits to a room look the same.
const scatter = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

function buildRoom(doc, id) {
  const place = PLACES[id];
  const fit = doc.createElement('div');
  fit.className = 'sf-place__fit';
  fit.dataset.place = id;
  fit.style.setProperty('--at-x', String(place.at[0] / 100));
  fit.style.setProperty('--at-y', String(place.at[1] / 100));
  // An immediate open takes over the pending fetch. Never take an image
  // from a mounted room (the launch veil and door can share a painting).
  const requests = warmed.get(doc);
  const pending = requests?.get(id);
  if (pending) requests.set(id, null);
  const img = pending || doc.createElement('img');
  img.className = 'sf-place__img';
  img.alt = ''; img.decoding = 'async'; img.draggable = false;
  fit.appendChild(img);
  place.lamps.forEach((l, i) => {
    const el = doc.createElement('span');
    el.className = 'sf-place__lamp';
    el.dataset.kind = l.kind;
    el.style.cssText = `left:${l.x}%;top:${l.y}%;width:${l.r * 2}%;--c:${l.color};--a:${l.a};--d:${-(scatter(i, 1) * 5).toFixed(2)}s`;
    fit.appendChild(el);
  });
  const s = place.sparks;
  for (let i = 0; s && i < s.n; i += 1) {
    const el = doc.createElement('span');
    el.className = 'sf-place__spark';
    const t = 3.4 + scatter(i, 2) * 4.4;
    el.style.cssText = `left:${(s.x + scatter(i, 3) * s.w).toFixed(2)}%;top:${(s.y + scatter(i, 4) * s.h).toFixed(2)}%;--c:${s.color};`
      + `--s:${(1.6 + scatter(i, 5) * 2.2).toFixed(1)}px;--dx:${((scatter(i, 6) - 0.5) * 120).toFixed(0)}px;--dy:${(-(140 + scatter(i, 7) * 200)).toFixed(0)}px;`
      + `--t:${t.toFixed(2)}s;--d:${-(scatter(i, 8) * t).toFixed(2)}s`;
    fit.appendChild(el);
  }
  if (place.tag) {
    const tag = createBrandMark(doc, 'place', { spray: true });
    tag.style.cssText = `--sf-mark-size:auto;--sf-mark-tilt:${place.tag.tilt}deg;--sf-mark-alpha:.88;left:${place.tag.x}%;top:${place.tag.y}%;`
      + `width:${place.tag.w}%;height:auto;aspect-ratio:1;translate:-50% -50%`;
    fit.appendChild(tag);
  }
  return { fit, img };
}

/**
 * Stand a screen in a place. `set(id)` walks to another room (null empties it). The caller owns when.
 * @param {HTMLElement} host   a positioned element; the place becomes its first child, behind everything
 * @param {string|null} id
 * @param {{ drift?: boolean }} [options]  drift follows the pointer by a few pixels
 */
export function mountPlace(host, id = null, { drift = true } = {}) {
  const doc = host?.ownerDocument;
  if (!doc?.head || typeof host.prepend !== 'function') return null;
  ensureStyle(doc, 'sf-place-style', CSS);
  const root = doc.createElement('div');
  root.className = 'sf-place';
  root.setAttribute('aria-hidden', 'true');
  const shade = doc.createElement('div'); shade.className = 'sf-place__shade';
  const dark = doc.createElement('div'); dark.className = 'sf-place__dark';
  root.append(shade, dark);
  host.prepend(root);
  let current = null, room = null, disposed = false;

  function strike() {
    root.classList.remove('is-striking');
    if (reducedMotion()) return;
    void root.offsetWidth;
    root.classList.add('is-striking');
  }
  dark.addEventListener('animationend', () => root.classList.remove('is-striking'));

  function set(next, { arrive = false } = {}) {
    const wanted = PLACES[next] ? next : null;
    if (disposed) return;
    if (wanted === current) { if (arrive && current) strike(); return; }
    current = wanted;
    const old = room;
    room = null;
    if (old) {
      old.fit.classList.remove('is-on');
      if (reducedMotion()) old.fit.remove(); else setTimeout(() => old.fit.remove(), FADE_MS + 60);
    }
    root.hidden = !wanted;
    if (wanted) root.dataset.place = wanted; else delete root.dataset.place;
    if (!wanted) return;
    const made = room = buildRoom(doc, wanted);
    const show = () => { if (room === made && !disposed) made.fit.classList.add('is-on'); };
    // Arrived is not yet painted: lit before its picture is unpacked, a room is a few glowing dots on black.
    const ready = () => (made.img.decode ? made.img.decode().then(show, show) : show());
    made.img.addEventListener('load', ready);
    if (!made.img.src) made.img.src = placeUrl(wanted);
    root.insertBefore(made.fit, shade);
    shade.style.background = PLACES[wanted].shade || '';
    if (made.img.complete && made.img.naturalWidth) { void made.fit.offsetWidth; ready(); }
    if (arrive) strike();
  }

  let last = 0;
  const onMove = (event) => {
    if (!room || event.timeStamp - last < 40 || event.pointerType === 'touch' || reducedMotion()) return;
    last = event.timeStamp;
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    room.fit.style.translate = `${((0.5 - event.clientX / w) * 2 * DRIFT_PX).toFixed(1)}px ${((0.5 - event.clientY / h) * 2 * DRIFT_PX * 0.6).toFixed(1)}px`;
  };
  if (drift) host.addEventListener('pointermove', onMove, { passive: true });
  set(id, { arrive: true });
  return {
    el: root,
    get id() { return current; },
    set,
    strike,
    dispose() {
      disposed = true;
      host.removeEventListener('pointermove', onMove);
      root.remove();
    },
  };
}

// Longer than the 200 ms a closing screen takes to fade out.
const LEAVE_MS = 320;

/**
 * A place that stands only while its screen does. The game builds screens ahead of time and keeps them:
 * a closed one holds no picture. `show()` hangs the painting and strikes the lamps; `hide()` takes it
 * down once the screen has faded, or at once under reduced motion.
 */
export function seatPlace(host, id, options) {
  const place = mountPlace(host, null, options);
  if (!place) return null;
  warmPlace(id, host.ownerDocument);
  let going = 0;
  return {
    el: place.el,
    show() { clearTimeout(going); place.set(id, { arrive: true }); },
    hide() {
      clearTimeout(going);
      if (!place.id) return;
      if (reducedMotion()) place.set(null); else going = setTimeout(() => place.set(null), LEAVE_MS);
    },
    dispose() { clearTimeout(going); place.dispose(); },
  };
}
