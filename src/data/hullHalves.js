// Ships that come apart where they are built. A big enough hit parts one of these at the cut its model was
// sawn at (tools/blender/forge/halves.py): the bow flies on as one body, the stern as the other. Keyed by
// the intact body a ship draws, so the sim that splits it and the picture that draws it read one row.
import { HULL_FRACTURE_SEAMS } from './hullFractureSeams.js';

// `share` is a half's longest side against the whole ship's.
const halves = (id, bow, aft) => Object.freeze({
  bow: Object.freeze({ file: `places/place_${id}_frag_bow.glb`, share: bow }),
  aft: Object.freeze({ file: `places/place_${id}_frag_aft.glb`, share: aft }),
});

export const HULL_HALVES = Object.freeze({
  'wholeships/ashline_dart.glb': halves('dart', 0.664, 0.586),
  'wholeships/ashline_lode.glb': halves('lode', 0.513, 0.819),
  'wholeships/ashline_rig.glb': halves('rig', 0.479, 0.639),
  'wholeships/ashline_rig_hook.glb': halves('hook', 0.458, 0.636),
});

/** The cut is across the hull, so its pieces leave along the ship's own heading. */
export const forwardSeam = classId => HULL_FRACTURE_SEAMS[classId][0];
/** The seam a lesser break of such a ship goes down, so its scrap is never taken for a half. */
export const sideSeam = classId => HULL_FRACTURE_SEAMS[classId][1];
const FORWARD_SEAMS = new Set(Object.keys(HULL_FRACTURE_SEAMS).map(id => forwardSeam(id).id));

/** The half a fracture piece is, or null for a plate, a ship without halves or one that broke along another seam. */
export function hullHalfFor(bodyFile, data) {
  const pair = Object.hasOwn(HULL_HALVES, bodyFile) && !data?.hullPlate && FORWARD_SEAMS.has(data?.fractureSeamId)
    ? HULL_HALVES[bodyFile] : null;
  if (!pair) return null;
  return data.fracturePiece === 'seam' ? pair.bow : data.fracturePiece === 'remainder' ? pair.aft : null;
}

export const HULL_HALF_FILES = Object.freeze(Object.fromEntries(Object.entries(HULL_HALVES)
  .map(([body, { bow, aft }]) => [body, Object.freeze([bow.file, aft.file])])));
