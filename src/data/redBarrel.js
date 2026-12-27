// A red barrel: loose on the floor, and there to be shot. Damage never kills it, enough sets it off
// (systems/plants/pl66RedBarrels.js).
export const RED_BARREL = Object.freeze({ mass: 8, radius: 9, hull: 4000 });

export function isRedBarrel(entity) {
  return entity?.data?.volatileBarrel === true;
}
