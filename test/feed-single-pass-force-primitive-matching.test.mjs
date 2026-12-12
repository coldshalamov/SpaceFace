import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmergentPrimitivePools } from '../src/render/forceLanguage/emergentPrimitivePools.js';
import { EMERGENT_TUNING } from '../src/data/emergentPrimitives.js';

const gelItem=(x,z)=>({kind:'gel',x,z,x2:x,z2:z,scale:12,yaw:0});
const gelField=(x,z)=>({x,z,radius:12,life:EMERGENT_TUNING.viscosityLife-1});
const gelState=(time,poses,fields,project)=>{
  const presentation=poses.map(([x,z])=>gelItem(x,z));
  return {state:{simTime:time,settings:{video:{}},emergent:{
    presentation,presentationCount:presentation.length,
    flashes:[],fields:fields||poses.map(([x,z])=>gelField(x,z)),prisms:[],
  }},project};
};
const seeds=(pools,count)=>Array.from({length:count},(_,i)=>pools.gels.geometry.attributes.iResponse.array[i*4]);
const borns=(pools,count)=>Array.from({length:count},(_,i)=>pools.gels.geometry.attributes.iBorn.array[i]);

test('dense duplicates collapse and first-seen retained slots keep identity in item order',()=>{
  const pools=createEmergentPrimitivePools();
  pools.update(gelState(5,[[0,0],[0,0],[0,0],[10,0],[0,0],[20,0]]).state);
  assert.equal(pools.gels.count,3);
  const first=seeds(pools,3);
  // Reversed order with duplicates: pose index reuses the retained slots, so seeds
  // follow the items and borns stay at first admission instead of refetching free slots.
  pools.update(gelState(5+1/60,[[20,0],[10,0],[10,0],[0,0],[0,0]]).state);
  assert.equal(pools.gels.count,3);
  assert.deepEqual(seeds(pools,3),[first[2],first[1],first[0]]);
  assert.deepEqual(borns(pools,3),[5,5,5]);
  pools.update(gelState(5+2/60,[[0,0],[30,0]]).state);
  assert.equal(pools.gels.count,2);
  assert.equal(seeds(pools,2)[0],first[0]);
  assert.notEqual(seeds(pools,2)[1],first[0],'new pose is a fresh admission');
  assert.ok(Math.abs(borns(pools,2)[1]-(5+2/60))<1e-4,'born is stored as float32');
  pools.dispose();
});

test('a moved field reuses its slot by source identity, and a rewound clock re-admits fresh',()=>{
  const pools=createEmergentPrimitivePools();
  const field=gelField(0,0);
  pools.update(gelState(5,[[0,0]],[field]).state);
  const seed=seeds(pools,1)[0];
  field.x=15;
  pools.update(gelState(5+1/60,[[15,0]],[field]).state);
  assert.equal(seeds(pools,1)[0],seed,'source match retains identity across the move');
  assert.equal(borns(pools,1)[0],5);
  pools.update(gelState(2,[[15,0]],[field]).state);
  assert.equal(borns(pools,1)[0],2,'rewind clears retained keys before matching');
  const rewoundSeed=seeds(pools,1)[0];
  pools.update(gelState(2+1/60,[[15,0]],[field]).state);
  assert.equal(seeds(pools,1)[0],rewoundSeed);
  assert.equal(borns(pools,1)[0],2);
  pools.dispose();
});

test('origin reprojection keeps the indexed identity and a full pool falls back in slot order',()=>{
  const pools=createEmergentPrimitivePools();
  let ox=0;
  const project=(x,z,out)=>{out.x=x-ox;out.z=z;};
  pools.update(gelState(5,[[10,8]],undefined,project).state,project);
  const seed=seeds(pools,1)[0],before=pools.gels.instanceMatrix.array[12];
  ox=100;
  pools.update(gelState(5+1/60,[[10,8]],undefined,project).state,project);
  assert.equal(seeds(pools,1)[0],seed,'origin shift does not refetch the slot');
  assert.ok(Math.abs((pools.gels.instanceMatrix.array[12]-before)+100)<1e-4);
  pools.dispose();

  const full=createEmergentPrimitivePools();
  const poses=Array.from({length:16},(_,i)=>[i*10,0]);
  full.update(gelState(5,poses).state);
  assert.equal(full.gels.count,16);
  const firstSeed=seeds(full,1)[0];
  const moved=poses.map(([x,z])=>[x+200,z]);
  full.update(gelState(5+1/60,moved).state);
  assert.equal(full.gels.count,16);
  assert.notEqual(seeds(full,1)[0],firstSeed,'all-new poses reuse unseen slots in order, fresh');
  assert.ok(Math.abs(borns(full,1)[0]-(5+1/60))<1e-4,'born is stored as float32');
  full.dispose();
});
