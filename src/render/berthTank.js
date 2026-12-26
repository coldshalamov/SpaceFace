import { Group, Mesh } from 'three';
import { getGeometry } from './visualResources.js';
import { tankCasting, tankHand } from './berthTankGeometry.js';

export function isBerthTank(data) {
  return data?.stationPartId === 'fuelTank' || data?.payloadType === 'station_fuel_tank';
}

// The 13 illuminated intervals span -1.98..1.98 radians. Move only the
// pointer. Two damaged stations must never share a uniform or a transform.
export function setBerthGauge(needle, body) {
  if (!needle) return;
  const life = body.hullMax > 0 && Number.isFinite(body.hull)
    ? Math.min(1, Math.max(0, body.hull / body.hullMax)) : 1;
  const angle = 1.98 - life * 3.96;
  if (needle.rotation.y !== angle) needle.rotation.y = angle;
}

export function buildBerthTank(body, shellMaterial, light) {
  const wreck = body.data?.stationPartWreck === true;
  const prefix = wreck ? 'berth:vented:' : 'berth:intact:';
  const root = new Group();
  let casting;
  function mesh(part, name, material) {
    const geometry = getGeometry(prefix + part, () => (casting ??= tankCasting(wreck))[part]);
    const object = new Mesh(geometry, material);
    object.name = name;
    root.add(object);
    return object;
  }
  mesh('iron', wreck ? 'StationFuelTankBurst' : 'StationFuelTankDrum', shellMaterial);
  mesh('lens', wreck ? 'StationFuelTankCinders' : 'StationFuelTankPressure', light);
  if (!wreck) {
    const needle = new Mesh(getGeometry('berth:hand', tankHand), light);
    needle.name = 'StationFuelTankHand';
    needle.position.y = 1.05;
    needle.userData.animated = true;
    setBerthGauge(needle, body);
    root.userData.berthGauge = needle;
    root.add(needle);
  }
  root.scale.setScalar(Math.max(1, body.radius || 13));
  root.name = 'StationFuelTank';
  root.userData.kind = 'payload';
  root.userData.interactionKind = 'payload';
  root.userData.visualLanguage = wreck ? 'station-fuel-tank-wreck' : 'station-fuel-tank';
  root.userData.pickupShape = wreck ? 'station_fuel_tank_wreck' : 'station_fuel_tank';
  root.userData.animated = !wreck;
  return root;
}
