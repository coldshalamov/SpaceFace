import { Box3, Matrix4, Vector3 } from 'three';
import { Metal } from '../engine/esk-metal.mjs';

// The Tide-Locked Watcher was cut to sight a star. Cut the reveal deeper
// towards the vanished star (+X), like the steps inside an optical baffle.
// One continuous stone ring, including the returns and both bevels. No
// backplate between the jambs. The old lens breaks the lintel at x=.135.
function watcher(document) {
  const stone = new Metal();
  const shadow = [.075, .102, .135], rim = [.76, .85, .91];
  // x, sill, lintel, half-width at foot and crown, corner cuts, face value.
  const sections = [
    [-.14, .045, 1.87, .47, .393, .085, .115, .54],
    [-.09, 0, 1.93, .51, .434, .09, .123, .74],
    [.075, 0, 1.93, .51, .434, .09, .123, rim],
    [.124, .041, 1.892, .476, .405, .085, .119, .56],
    [.124, .086, 1.852, .442, .38, .086, .117, .28],
    [.103, .098, 1.836, .432, .371, .084, .116, shadow],
    [.103, .123, 1.81, .414, .355, .081, .112, rim],
    [.139, .148, 1.784, .397, .339, .076, .107, .81],
    [.139, .184, 1.745, .374, .324, .074, .103, .25],
    [.077, .211, 1.698, .348, .309, .068, .096, shadow],
    [.077, .238, 1.659, .328, .293, .062, .088, .44],
    [-.062, .238, 1.659, .328, .293, .062, .088, .22],
    [-.14, .163, 1.752, .382, .344, .075, .099, .67],
  ];
  const rings = sections.map(([x, y, top, w, neck, foot, cut]) => [
    [x, y, -w + foot], [x, y + foot, -w], [x, top - cut, -neck], [x, top, -neck + cut],
    [x, top, neck - cut], [x, top - cut, neck], [x, y + foot, w], [x, y, w - foot],
  ]);
  rings.forEach((ring, i) => {
    const next = rings[(i + 1) % rings.length];
    ring.forEach((a, j) => {
      const k = (j + 1) % ring.length;
      stone.face([a, ring[k], next[k], next[j]], sections[i][7]);
    });
  });
  // A single polished brow sits astride the incisions. Socket sized for
  // the original emissive sliver so it cannot float above the recess.
  stone.section(0, [0, 1.82, 0], [
    [.089, .094, .208, .051, .37], [.128, .094, .208, .051, rim],
    [.14, .079, .184, .046, shadow],
  ]);
  stone.writeTo(document, 'ApertureFrame');
}

// The sixty floating chips are individual notes. Keep each crystal in
// its own authored volume around the shrine. The longer cut always faces
// out. A dark heel and a cleaved shoulder separate the facets at play size.
function echoes(document) {
  for (const node of document.getRoot().listNodes()) {
    if (!/^Shard\d+$/.test(node.getName())) continue;
    const pos = node.getMesh().listPrimitives()[0].getAttribute('POSITION');
    const world = new Matrix4().fromArray(node.getWorldMatrix());
    const bounds = new Box3();
    for (let i = 0; i < pos.getCount(); i++) {
      bounds.expandByPoint(new Vector3().fromArray(pos.getElement(i, [])).applyMatrix4(world));
    }
    const size = bounds.getSize(new Vector3()).toArray();
    const center = bounds.getCenter(new Vector3()).toArray();
    const axis = size.indexOf(Math.max(...size));
    const side = Math.sign(center[axis]);
    const note = Number(node.getName().slice(5));
    // Two cut rings and two points, twenty faces per note. Orient the
    // rings towards the outer point even on the far side of the sphere.
    const point = (at, u, v) => {
      const p = center.slice();
      p[axis] += at * size[axis] * side;
      p[(axis + 1) % 3] += u * size[(axis + 1) % 3];
      p[(axis + 2) % 3] += v * size[(axis + 2) % 3] * side;
      return p;
    };
    const heel = point(-.5, .11, 0), tip = point(.5, -.22, 0);
    const cut = [[-1, -.38], [-.35, -1], [1, -.27], [.57, 1], [-.62, .75]];
    const lo = cut.map(([u, v]) => point(-.14, .5 * u, .5 * v));
    const hi = cut.map(([u, v]) => point(.185 + (note % 5) * .035, .32 * u + .09, .32 * v));
    const crystal = new Metal();
    for (const [i, a] of lo.entries()) {
      const j = (i + 1) % lo.length;
      crystal.face([heel, lo[j], a], [.12, .32, .57]);
      crystal.face([a, lo[j], hi[j], hi[i]], (i + note) % 3 ? [.29, .61, .81] : [.57, .79, .96]);
      crystal.face([hi[i], hi[j], tip], 1);
    }
    crystal.writeTo(document, node.getName());
  }
}

export function fitFrontierStone(document, assetId) {
  if (assetId === 'place_phoebe_shard_sphere') echoes(document);
  if (assetId === 'place_triton_aperture_monolith') watcher(document);
}
