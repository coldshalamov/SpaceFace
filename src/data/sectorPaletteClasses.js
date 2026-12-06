// One home for the sector colour classes. sectors.js re-exports this table under the
// same name; the frontier region files import it directly (a region file must not
// import sectors.js — sectors.js loads the region files first, so that would cycle).
import { BOLUS_PALETTE } from './theBolus.js';

export const SECTOR_PALETTE_CLASSES = {
  // Lacquer & Starlight: warm keys, blue-violet shadows, dark negative space.
  core: {
    // Sun-warmed inhabited machinery; cooler reflected light separates its shadow planes.
    key: 0xffe2bd, rim: 0x82baf0, fill: 0xa3b4dd, ambient: 0x45516f,
    fog: 0x05070b, fogDensity: 0, nebulaTint: 0x2450a0, dust: 0x8ec0e8,
  },
  belt: {
    key: 0xffd59a, rim: 0x71a4bf, fill: 0xbca58d, ambient: 0x594a52,
    fog: 0x090705, fogDensity: 0.00002, nebulaTint: 0x8a4a1e, dust: 0xc0793d,
  },
  fringe: {
    key: 0xffb07a, rim: 0x9875ce, fill: 0xbc91a6, ambient: 0x51435d,
    fog: 0x090504, fogDensity: 0.00003, nebulaTint: 0x8a1e1e, dust: 0xc15032,
  },
  anomaly: {
    key: 0xc8b6ff, rim: 0x54ffb0, fill: 0x4ddc92, ambient: 0x494760,
    fog: 0x08050d, fogDensity: 0.00012, nebulaTint: 0x5a1e8a, dust: 0x79ffc8,
  },
  // Wet interior. Luminance stays inside the palette check; the room goes dark at runtime.
  viscera: BOLUS_PALETTE,
};
