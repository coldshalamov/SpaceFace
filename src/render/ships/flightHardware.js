import * as THREE from 'three';
import { Surface } from '../machinedSurface.js';
import { gunSteelMaterial } from '../fittedGuns.js';
import { getGeometry } from '../visualResources.js';

const graphite = 0x25303c, steel = 0x778693, ivory = 0xe9dfc8, amber = 0xfca62a;

// A swept foil with a crisp leading lip, a broad painted face and a
// contrasting trailing edge. Each station runs around the chord in XY.
// Coordinates are metres relative to the Forge hinge, +Z starboard.
function foil(surface, side, stations) {
  let last;
  const paints = [steel, ivory, graphite, amber, steel, graphite, graphite];
  for (const [span, aft, fore, y, h, skin] of stations) {
    const z = side * span, length = fore - aft;
    const ring = [[aft, y, z], [aft + .14 * length, y + h, z],
      [aft + .28 * length, y + h, z], [aft + .76 * length, y + h, z],
      [aft + .89 * length, y + h, z], [fore, y, z],
      [fore - .09 * length, y - h, z], [aft + .14 * length, y - h, z]];
    if (!last) surface.face(side > 0 ? ring : ring.slice().reverse(), graphite);
    else for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const panel = [last[i], ring[i], ring[j], last[j]];
      surface.face(side > 0 ? panel : panel.reverse(), i === 2 ? skin : paints[i] ?? steel);
    }
    last = ring;
  }
  surface.face(side < 0 ? last : last.reverse(), steel);
}

// Sliding open-ended collars travel on the existing fixed gun tubes.
function collar(surface, z, x, length, radius) {
  let last;
  for (const [t, r, color] of [[0,.43,graphite], [.1,1,steel], [.24,1,amber],
    [.74,.94,graphite], [.87,1,ivory], [.96,1,steel], [1,.43,graphite]]) {
    const ring = [];
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      ring.push([x + t * length, radius * r * Math.cos(angle), z + radius * r * Math.sin(angle)]);
    }
    if (last) surface.sleeve(last, ring, color, .75);
    last = ring;
  }
}

function hardware(id) {
  const s = new Surface(), side = id.endsWith('_p') ? -1 : 1;
  if (id.startsWith('wasp_winglet_')) {
    // Hinge on the nacelle, free edge just aft of the welded tail wing.
    foil(s, side, [[-.15,-1.96,-.80,-.09,.12,steel], [.18,-2.08,-.91,-.07,.12,steel],
      [2.38,-2.82,-1.99,.09,.075,ivory], [2.58,-2.85,-2.04,.11,.07,graphite],
      [2.88,-2.74,-2.14,.19,.05,amber]]);
  } else if (id.startsWith('hornet_flap_')) {
    foil(s, side, [[-.5,-.79,-.18,.12,.085,graphite], [0,-.93,-.17,.14,.09,steel],
      [1.12,-1.27,-.65,.25,.065,amber], [1.35,-1.22,-.75,.26,.05,graphite]]);
  } else if (id.startsWith('hornet_canard_')) {
    foil(s, side, [[-.44,-.22,.12,.03,.065,steel], [-.04,-.49,-.16,.12,.06,graphite],
      [.54,-.98,-.52,.16,.05,ivory], [.72,-1.01,-.79,.17,.04,amber]]);
  } else if (id === 'wasp_guns') {
    for (const z of [-3.78, 3.78]) collar(s, z, 2.37, 1.72, .205);
  } else if (id.startsWith('hornet_tippod_')) {
    collar(s, 0, -.78, 1.4, .24);
  } else return null;
  const geometry = s.geometry(true);
  geometry.userData.spacefaceSharedAsset = true;
  return geometry;
}

// The production exports welded the original foils into the hull and
// left the declared actuators empty. Seat secondary moving hardware only
// on those empty hinges. Never steal a welded damage hook or duplicate a
// blade when a later export supplies its own geometry.
export function fitFlightHardware(group) {
  const id = group.binding.id;
  if (!/^(?:wasp_guns|wasp_winglet_[ps]|hornet_(?:flap|canard|tippod)_[ps])$/.test(id)) return;
  for (const pivot of group.nodes) {
    if (!pivot?.isObject3D || pivot.isMesh || pivot.children.length) continue;
    const geometry = getGeometry('flight-trim:' + id, () => hardware(id));
    const mesh = new THREE.Mesh(geometry, gunSteelMaterial);
    mesh.name = 'FlightTrim_' + id;
    if (id === 'hornet_tippod_p') mesh.userData.spacefaceTags = { damageRole: 'secondary' };
    mesh.receiveShadow = true;
    pivot.add(mesh);
  }
}
