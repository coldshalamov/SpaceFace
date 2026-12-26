import { Group, Mesh } from 'three';
import { getGeometry } from './visualResources.js';
import { tankCasting, tankHand, tankJack } from './berthTankGeometry.js';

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

// At both rear shoes the deck underside is 14.4 m above the hub origin,
// the upper market wall reaches 38.2 m. Follow the presented deck only
// beyond the fixed shoe travel, leaving the target and blast on their body.
function installJack(root, iron, wreck) {
  const jack = new Mesh(getGeometry('berth:jack', tankJack), iron.material);
  jack.name = 'StationFuelTankJack';
  jack.visible = false;
  jack.userData.animated = true;
  if (wreck) {
    jack.rotation.y = .4;
    jack.scale.x = jack.scale.z = 13/12;
  }
  iron.add(jack);
  root.userData.fitToDeck = (deckY) => {
    const dy = deckY - root.position.y;
    const up = dy > .25;
    jack.visible = up || dy < -54;
    if (!jack.visible) return;
    const bottom = up ? 13 : dy + 36;
    const top = up ? dy + 16 : -16;
    const sy = root.scale.y;
    if (jack.position.y === bottom/sy && jack.scale.y === (top-bottom)/sy) return;
    jack.position.y = bottom/sy;
    jack.scale.y = (top-bottom)/sy;
    jack.updateMatrix();
  };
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
  const iron = mesh('iron', wreck ? 'StationFuelTankBurst' : 'StationFuelTankDrum', shellMaterial);
  if (body.data?.stationId === 'station_helios') installJack(root, iron, wreck);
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
  root.userData.animated = !wreck || !!root.userData.fitToDeck;
  return root;
}
