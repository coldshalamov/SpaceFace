import { addSocket } from './shipKit.js';

// Local to the fitted hull, in units of its draw radius. X is the face
// just behind the luminous glass, not the rearmost point of the cowl.
// A single engine guide may be in open space between two or four bells.
// Keep it available to guidance and give the player plume its actual exits.
const single = (x, y, r) => [[x, y, 0, r]];
const pair = (x, y, z, r) => [[x, y, -z, r], [x, y, z, r]];
const banks = {
  ship_mule:       [...single(-.813, -.012, .084), ...pair(-.614, .0415, .2226, .051)],
  ship_drifter:    [...single(-.758, .009, .046), ...pair(-.837, .0046, .1986, .041)],
  ship_pelican:    [...single(-.715, .012, .057), ...pair(-.855, 0, .275, .054)],
  ship_hawser:     pair(-.836, 0, .1454, .049),
  ship_ironback:   pair(-.846, .0086, .108, .044),
  ship_atlas:      [...pair(-.862, -.047, .0657, .037), ...pair(-.862, .062, .0657, .037)],
  ship_ranger:     pair(-.802, 0, .296, .041),
  ship_bastion:    [...single(-.878, .0204, .034), ...pair(-.878, -.0082, .11, .045)],
  ship_warden:     [...single(-.819, .0102, .038), ...pair(-.808, .010, .0835, .028)],
  ship_colossus:   [...pair(-.863, .008, .0675, .0375), ...pair(-.863, .008, .183, .0375)],
  ship_leviathan:  [...pair(-.866, .01, .052, .030), ...pair(-.843, .01, .153, .028)],
};

// Already correctly socketed in the airframe. The Wasp's two little
// ports are less than half the diameter of the Hitch's single discharge.
const existing = {
  ship_kestrel: [.087, 'Engine_Main'],
  ship_wasp: [.052, 'Trail_Port', 'Trail_Starboard'],
  ship_hornet: [.061, 'Engine_Port', 'Engine_Starboard'],
};

export function fitDriveSeats(hull, entity) {
  const data = entity.data;
  if (!data || data.trafficRole || data.lootTableId) return;
  const ports = existing[data.defId];
  if (ports) {
    for (let i = 1; i < ports.length; i++) {
      const node = hull.getObjectByName('SOCKET_' + ports[i]);
      if (node) node.userData.bellRadiusWU = ports[0] * hull.scale.x;
    }
    return;
  }
  const bank = banks[data.defId];
  if (!bank) return;
  const guide = hull.getObjectByName('SOCKET_Engine_Main');
  if (!guide || guide.userData.driveNozzle === false) return;
  guide.userData.driveNozzle = false;
  for (let i = 0; i < bank.length; i++) {
    const seat = bank[i];
    const socket = addSocket(hull, 'SOCKET_Engine_Bank_' + i, seat, 'engine', [-1, 0, 0]);
    socket.userData.bellRadiusWU = seat[3] * hull.scale.x;
  }
}
