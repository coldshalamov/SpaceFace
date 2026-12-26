// Local muzzle centres in hull radii (+X bow, +Y dorsal, +Z starboard).
// A null entry uses its surveyed GLB socket. Several Forge hulls have more
// usable weapon slots than exported muzzle markers. In particular, the Shiv's
// two stingers sit on the nacelles, not at its single centreline marker.
// The Hitch's receiver is at the exported station; its barrels finish at
// X 13.4, Y 1.33 on the 27.52 m hull, as on the fitted airframe socket.
const GUN_TIPS = {
  ship_kestrel: [[0.8375, 0.083125, 0]],
  ship_wasp: [[0.708, 0.044, -0.301], [0.708, 0.044, 0.301]],
  ship_drifter: [null, [-0.806, 0.138, 0]],
  ship_hornet: [null, null, [0.16, 0.161, 0]],
  // The dorsal magazine rides on the radar mast, above the dish rim.
  ship_ranger: [[0.814, 0.075, -0.07], [0.814, 0.075, 0.07], [0.038, 0.301, 0]],
  // The export marks the receiver inside the bridge. The fitted barrel
  // clears the window and ends just ahead of the armored bow.
  ship_atlas: [[0.89, 0.168, 0], [-0.813, 0.144, 0]],
  ship_bastion: [null, [0.738, 0.164, -0.125], [0.09, 0.128, -0.34], [0.09, 0.128, 0.34]],
  ship_warden: [null, [0.747, 0.177, -0.118], [0.135, 0.18, -0.298], [0.135, 0.18, 0.298]],
  ship_colossus: [null, [0.831, 0.129, -0.226], [0.831, 0.129, 0.226],
    [0.097, 0.128, -0.355], [0.097, 0.128, 0.355]],
  ship_leviathan: [null, [0.762, 0.132, -0.14], [0.762, 0.132, 0.14],
    [0.018, 0.113, -0.38], [-0.375, 0.115, -0.42], [0.018, 0.113, 0.38], [-0.375, 0.115, 0.42]],
};

export function playerGunTip(defId, slotIndex) {
  return GUN_TIPS[defId]?.[slotIndex] ?? null;
}

export function fittedGunSocketName(slotIndex) {
  return 'SOCKET_FittedGun_' + slotIndex;
}
