// Four-second choreography in the bay's 900 x 460 plan view, authored from SHIPS.signature.
// Poses are [seconds, x, y, nose clockwise from up]. Wasps close to [x, y] at contact,
// then coast on [vx, vy] and spin. An absent contact means the Wasp stays in pursuit.
const box = [[0, 254, 377, -12], [4, 203, 364, 34]];
const swing = [
  [0, 367, 279, 10], [.95, 362, 275, 0], [1.35, 338, 314, -24], [1.62, 384, 357, 12],
  [1.84, 492, 364, 65], [2.08, 636, 302, 146], [2.32, 747, 199, 225], [3, 924, -55, 397],
];
const thrown = [[683, 295, 2.08, 230, 155], [771, 167, 2.32, 130, -210], [808, 379]];
export const DOOR_MOVES = {
  ship_kestrel: {
    size: 196, rope: [.34, 1.91], crate: swing, wasps: thrown,
    pilot: [[0, 93, 326, 66], [.48, 143, 259, 21], [.91, 211, 148, 44], [1.21, 294, 97, 79],
      [1.44, 390, 102, 107], [1.66, 472, 153, 141], [1.91, 506, 227, 168],
      [2.45, 537, 334, 127], [3.8, 805, 385, 77]],
  },
  ship_mule: {
    size: 258, crate: box, boost: [1.33, 2.22],
    pilot: [[0, 123, 222, 77], [1.3, 233, 230, 90], [1.52, 267, 230, 90],
      [1.85, 422, 230, 90], [2.03, 510, 230, 90], [2.55, 668, 230, 90], [4, 884, 224, 87]],
    wasps: [[565, 230, 1.85, 390, 4], [634, 167, 2.03, 303, -201], [634, 293, 2.03, 303, 201]],
  },
  ship_wasp: {
    // Burn runs straight for 1.5s. Both guns face forward, so the nose comes all the way round.
    size: 169, crate: box, boost: [.78, 2.28], shots: [1.92, 2.04, 2.16],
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
  ship_saucer: {
    size: 177, crate: box,
    pilot: [[0, 105, 323, 0], [.81, 456, 323, 0], [1.28, 456, 323, 0], [1.78, 456, 87, 0],
      [2.32, 756, 87, 0], [2.76, 756, 87, 0], [3.45, 756, 368, 0], [4, 756, 368, 0]],
    // It leaves square on; the two that lunged for it meet where it stood.
    wasps: [[238, 118], [536, 288, 1.72, -160, -150], [548, 346, 1.72, 60, 215]],
  },
};
