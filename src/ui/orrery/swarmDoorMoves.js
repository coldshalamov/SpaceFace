// Four-second choreography in the bay's 900 x 460 plan view, authored from SHIPS.signature.
// Poses are [seconds, x, y, nose clockwise from up]. Wasps close to [x, y] at contact,
// then coast on [vx, vy] and spin. An absent contact means the Wasp stays in pursuit.
const box = [[0, 254, 377, -12], [4, 203, 364, 34]];
const swing = [
  [0, 367, 279, 10], [.95, 362, 275, 0], [1.35, 338, 314, -24], [1.62, 384, 357, 12],
  [1.84, 492, 364, 65], [2.08, 636, 302, 146], [2.32, 747, 199, 225], [3, 924, -55, 397],
];
// A load going round a planted hull: `from` to `to` in degrees, a sample every fifteen.
const round = (x, y, r, from, to, start, end) => {
  const n = Math.round(Math.abs(to - from) / 15);
  return Array.from({ length: n + 1 }, (_, i) => {
    const k = i / n, a = (from + (to - from) * k) * Math.PI / 180;
    return [start + (end - start) * k, x + Math.cos(a) * r, y + Math.sin(a) * r, from + (to - from) * k];
  });
};
const thrown = [[683, 295, 2.08, 230, 155], [771, 167, 2.32, 130, -210], [808, 379]];
export const DOOR_MOVES = {
  ship_kestrel: {
    size: 196, rope: [.34, 1.91], crate: swing, wasps: thrown,
    pilot: [[0, 93, 326, 66], [.48, 143, 259, 21], [.91, 211, 148, 44], [1.21, 294, 97, 79],
      [1.44, 390, 102, 107], [1.66, 472, 153, 141], [1.91, 486, 190, 156],
      [2.45, 537, 334, 127], [2.85, 578, 356, 84], [3.22, 635, 333, 42], [3.8, 766, 193, 50]],
  },
  ship_mule: {
    size: 258, crate: box, boost: [1.33, 2.22],
    pilot: [[0, 123, 222, 77], [1.3, 233, 230, 90], [1.52, 267, 230, 90],
      [1.85, 422, 230, 90], [2.03, 510, 230, 90], [2.55, 668, 230, 90], [4, 884, 224, 87]],
    wasps: [[565, 230, 1.85, 390, 4], [634, 167, 2.03, 303, -201], [634, 293, 2.03, 303, 201]],
  },
  ship_wasp: {
    // Burn runs straight for 1.5s. Both guns face forward, so the nose comes all the way round.
    size: 169, crate: box, boost: [.78, 2.28], shots: [[1.92, 2.26], [2.04, 2.26], [2.16, 2.26]], aim: 372,
    pilot: [[0, 81, 144, 78], [.78, 177, 125, 90], [1.28, 367, 125, 90],
      [1.54, 466, 125, 165], [1.86, 587, 125, 270], [2.28, 747, 125, 270],
      [2.65, 816, 132, 254], [3.16, 789, 232, 215], [4, 593, 359, 258]],
    wasps: [[372, 125, 2.26, -210, 87], [457, 262], [590, 356]],
  },
  ship_hornet: {
    // The interceptor gets the kick along the tangent when the line comes off.
    size: 184, rope: [.35, 1.6], boost: [1.6, 2.05], crate: swing, wasps: thrown,
    pilot: [[0, 132, 337, 38], [.58, 171, 245, 12], [1, 209, 161, 41],
      [1.32, 279, 104, 68], [1.6, 369, 88, 89], [1.88, 704, 80, 89], [2.17, 1050, 72, 89]],
  },
  ship_pelican: {
    size: 208, rope: [.36, 2.54],
    pilot: [[0, 276, 197, 99], [1, 373, 210, 90], [2.5, 530, 210, 86], [4, 715, 186, 79]],
    crate: [[0, 84, 334, 22], [.88, 96, 326, 9], [2, 228, 273, -16], [2.54, 326, 250, -31],
      [2.95, 464, 268, 22], [4, 622, 316, 128]],
    // Let go mid-tow, the hold's worth of crate keeps rolling.
    wasps: [[532, 288, 2.95, 240, 130], [640, 83], [770, 358]],
  },
  ship_drifter: {
    size: 200, rope: [.23, 1.99], crate: swing, wasps: thrown,
    pilot: [[0, 257, 141, 86], [1, 415, 128, 93], [1.46, 529, 174, 126],
      [1.85, 524, 225, 181], [2.38, 440, 315, 244], [4, 222, 323, 277]],
  },
  ship_hawser: {
    // The line itself does the work: the pack is swept up between the tug and its load.
    size: 214, rope: [.35, 3.7],
    pilot: [[0, 90, 112, 82], [.6, 150, 106, 90], [1.4, 330, 100, 90], [2.2, 560, 98, 90], [3.1, 830, 96, 90], [4, 1060, 95, 90]],
    crate: [[0, 70, 330, -12], [.6, 84, 332, -8], [1.4, 215, 350, 6], [2.2, 430, 352, 10], [3.1, 690, 350, 16], [4, 930, 352, 40]],
    wasps: [[380, 165, 1.67, 236, 4], [450, 262, 2.13, 300, 26], [576, 200, 2.43, 350, 10]],
  },
  ship_ironback: {
    // It stops where the throttle ends and the crate takes all of it round the bollard.
    size: 226, rope: [.3, 3.05],
    pilot: [[0, 40, 215, 90], [1.22, 392, 232, 90], [1.42, 430, 235, 90], [4, 432, 235, 90]],
    crate: [[0, -120, 292, -8], [1.22, 226, 268, 0], ...round(430, 235, 152, 170, -270, 1.36, 3.05), [3.8, 1010, 398, -60]],
    wasps: [[612, 236, 2.01, 70, -300], [398, 62, 2.36, -320, -50], [806, 384, 3.52, 330, 46]],
  },
  ship_atlas: {
    // Nose right, going left: the guns are the engine, and the ships behind them are in the exhaust.
    size: 282, crate: [[0, 812, 388, 14], [4, 812, 388, 14]], side: -1, aim: 1010,
    shots: [[.95, 1.12], [2, 2.22], [3, 3.28]],
    pilot: [[0, 700, 222, 90], [.95, 700, 222, 90], [1.15, 612, 222, 90], [1.6, 545, 222, 90], [2, 520, 222, 90],
      [2.2, 425, 222, 90], [2.7, 352, 222, 90], [3, 332, 222, 90], [3.2, 240, 222, 90], [4, 116, 222, 90]],
    wasps: [[512, 132, .98, -330, -170], [288, 240, 2.03, -330, 30], [500, 322, .98, -330, 150]],
  },
  ship_ranger: {
    // The crate is let go toward open floor and goes looking for the ship with the brackets on it.
    size: 212, rope: [.35, 1.9], mark: [1, .7],
    pilot: [[0, 112, 306, 58], [.6, 186, 212, 30], [1.1, 288, 130, 68], [1.5, 392, 118, 100], [1.9, 474, 158, 128],
      [2.5, 596, 226, 108], [4, 880, 250, 90]],
    crate: [[0, 367, 279, 10], [.95, 356, 292, 0], [1.35, 342, 336, -24], [1.62, 394, 372, 12], [1.9, 508, 380, 52],
      [2.15, 640, 354, 96], [2.38, 742, 286, 150], [2.55, 784, 208, 190], [2.7, 794, 132, 224], [3.1, 760, -90, 300]],
    wasps: [[690, 396], [796, 122, 2.7, 40, -230], [610, 66]],
  },
  ship_saucer: {
    size: 177, crate: box,
    pilot: [[0, 105, 323, 0], [.81, 456, 323, 0], [1.28, 456, 323, 0], [1.78, 456, 87, 0],
      [2.32, 756, 87, 0], [2.76, 756, 87, 0], [3.45, 756, 368, 0], [4, 756, 368, 0]],
    // It leaves square on; the two that lunged for it meet where it stood.
    wasps: [[238, 118], [536, 288, 1.72, -160, -150], [548, 346, 1.72, 60, 215]],
  },
};
