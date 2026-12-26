import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides, packagedPropSpec } from '../src/render/visualOverrides.js';
import { createOrdnanceMotionTracker } from '../src/render/ordnanceMotionPresentation.js';

function body(wreck, id=326) {
  return {
    type:'payload', alive:true, id, pos:{x:1240,z:-517}, rot: -1.963 + (wreck ? .4 : 0),
    radius:wreck ? 12 : 13, hull:wreck ? 1 : 220, hullMax:wreck ? 1 : 220,
    data:{ stationPartId:'fuelTank', stationId:'station_helios', stationPartWreck:wreck,
      payloadType:'station_fuel_tank', masslineTetherable:false },
  };
}

test('live Helios tank and its replacement use one fixed cradle and never admit a cargo box', () => {
  const factory=installVisualOverrides(createVisualFactory(),{
    releaseMode:true, directAuthoredMount:true, authoredWholeShipsOnly:true,
  });
  const roots=[];
  for(const wreck of [false,true]) {
    const e=body(wreck);
    const root=factory.build(e);
    assert.equal(packagedPropSpec(e),null);
    assert.equal(root.userData.requestAuthoredUpgrade, undefined);
    assert.equal(root.userData.visualLanguage,wreck?'station-fuel-tank-wreck':'station-fuel-tank');
    assert.equal(root.children.length,wreck ? 2 : 3);
    let triangles=0;
    for(const mesh of root.children) {
      const g=mesh.geometry;
      triangles+=g.index.count/3;
      assert.ok(g.boundingSphere.radius>0);
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles<4700);
    assert.equal(root.children[0].material.map.isTexture,true);
    assert.equal(!!root.userData.berthGauge,!wreck);
    assert.equal(!!root.getObjectByName('StationFuelTankCinders'),wreck);
    root.rotation.y=-e.rot;
    root.updateMatrixWorld(true);
    const position=root.children[0].geometry.attributes.position;
    // The simulation shrinks and twists the drum after a kill. Its frame
    // must compensate on the actual support vertices.
    const shoes=[];
    for(let i=0;i<24;i++)shoes.push(root.localToWorld(root.position.clone().fromBufferAttribute(position,i)));
    roots.push(shoes);
    const sibling=factory.build(body(wreck,441));
    assert.equal(root.children[0].geometry,sibling.children[0].geometry);
    if(!wreck)assert.notEqual(root.userData.berthGauge,sibling.userData.berthGauge);
  }
  for(let i=0;i<roots[0].length;i++)assert.ok(roots[0][i].distanceTo(roots[1][i])<.00002);
  assert.equal(packagedPropSpec({type:'payload',data:{}}).file,'pods/pod_cargo_container.glb');
  assert.equal(packagedPropSpec({type:'payload',data:{payloadType:'station_fuel_tank'}}),null);
});

test('the pressure hand follows the actual body and neither state inherits cargo tumble', () => {
  const factory=createVisualFactory(), track=createOrdnanceMotionTracker();
  const e=body(false), tank=factory.build(e), other=factory.build(body(false,335));
  const dial=tank.userData.berthGauge;
  assert.ok(dial);
  assert.equal(dial.rotation.y,-1.98);
  e.hull=110;
  track.updateOrdnanceMotion(e,tank,13,1/30);
  assert.equal(dial.rotation.y,0);
  e.hull=2;
  const pose=track.updateOrdnanceMotion(e,tank,14,1/30,null,{reducedMotion:true});
  assert.ok(dial.rotation.y>1.8);
  assert.equal(other.userData.berthGauge.rotation.y,-1.98);
  assert.equal(pose,null);
  const d=body(true,440), r=factory.build(d);
  r.rotation.z=.3;
  const reset=track.updateOrdnanceMotion(d,r,17,1/60);
  assert.equal(reset.rx,0);
  assert.equal(reset.rz,0);
});
