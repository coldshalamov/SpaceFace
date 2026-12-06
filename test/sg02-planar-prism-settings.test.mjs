import test from 'node:test';
import assert from 'node:assert/strict';
import {createSg02DynamicBodyOwner} from '../src/core/sg02DynamicBodyOwner.js';
const ship=(id=1,radius=16)=>({id,type:'ship',alive:true,isPlayer:true,radius,mass:1,pos:{x:id*100,z:0},vel:{x:0,z:0},rot:0,angVel:0,data:{defId:'ship_hornet'},physicsBody:{schemaVersion:1,radius,mass:1,inertiaY:1,dynamic:true,ccd:true,revision:0}});
test('tiny and large supported Hornet scales still create complete solid skins and valid body-record saves',async()=>{
 for(const radius of [.001,.01,.1,1,16,1000]){const owner=await createSg02DynamicBodyOwner();owner.syncFromEntities([ship(1,radius)]);const count=owner.records.get(1).colliders.length;assert.ok(count>0&&count<24,'complete skin uses merged convex cells');assert.equal(owner.exportBodyRecords().schema,5);owner.dispose();}
});
