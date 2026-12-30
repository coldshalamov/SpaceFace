import { siteUrl } from '../../core/runtimeAssetUrl.js';
// The same fixture coordinates drive mesh authoring, the offline shadow
// solution and the live, depth-tested haze. Coordinates relative to site.
export const WRECK_LIGHT_LAYOUTS = Object.freeze({
  infirmary: {
    path: siteUrl('/assets/background/cryo-deadlights.bin'),
    size: [192,48,84], center:[0,12,0], half:[304,72,146],
    // centre, aim point, width, length, circuit, intensity
    lamps:[
      [[-216.67,50,-60],[-202,-32,-22],36,39,0,1.26],
      [[-130,50,60],[-115,-32,14],39,36,1,.86],
      [[43.33,50,-60],[52,-32,-5],31,35,0,1.13],
      [[216.67,50,60],[201,-32,34],42,39,0,1.27],
      [[-174,44,103],[-174,-26,99],21,26,0,.67],
      [[19,53,-2],[9,-32,-7],42,51,2,.63],
    ],
  },
  vigilant: {
    path: siteUrl('/assets/background/ceres-deadlights.bin'),
    size: [192,56,68], center:[0,8,-36], half:[313,88,108],
    lamps:[
      [[-254,47,-66],[-229,-42,-6],33,46,0,1.48],
      [[-187,35,17],[-135,-42,-84],42,38,1,1.08],
      [[-59,-3,17],[-39,-42,-34],32,52,2,.87],
      [[96,36,-96],[134,-42,6],37,50,0,1.18],
      [[214,35,17],[203,-42,-55],42,52,1,.83],
    ],
  },
});
