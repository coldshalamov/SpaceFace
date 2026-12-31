import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { domKeyEvent } from '../../src/systems/input.js';
import { CERES_NINTH_MOUTH as CUT, worldPoint, localPoint } from '../../src/data/ceresNinthMouth.js';
import { craftCadenceEnsure } from '../../src/data/craftCadence.js';

export const clone=v=>JSON.parse(JSON.stringify(v));

export async function scene() {
 const rt=createAuthoritativeRuntime({profileId:'production',nodeSafeOnly:true,seed:47});
 const s=rt.state;s.mode='flight';s.run.kind='adventure';s.ui.screenStack=[];s.world.currentSectorId=CUT.sectorId;
 rt.getSystem('ships').newGame();
 const p=rt.spawn(makeShipEntitySpec('ship_pelican',{isPlayer:true,player:s.player,team:0,pos:worldPoint({x:-900,z:0}),fittings:[]}));
 p.rot=Math.PI;s.playerId=p.id;
 // The Line, winch, brake and strafe are rebindable flight verbs; seat the keys this run taps.
 s.settings.controls.bindings={tether:['KeyF'],brake:['Digit0'],reelIn:['BracketLeft'],reelOut:['BracketRight'],strafeLeft:['KeyQ'],strafeRight:['KeyE'],contextWheel:[],interact:[]};
 const physics=rt.getSystem('physics');await physics.prepareBackend(s);
 const input=rt.getSystem('input'); input.ingestLaneDomEvent({type:'viewport',width:640,height:480});
 // Every fresh flight meets its first raiders inside two minutes, and more every five. A slow tow
 // with no gun aboard cannot answer them, and they are not this route's subject: hold the raid
 // clock where a fight has just ended. Everything else in the pocket stays live.
 const quiet=()=>{const c=craftCadenceEnsure(s.encounterDirector,s.simTime);c.firstContactAt??=s.simTime;c.lastContactAt=s.simTime;};
 const step=n=>{for(let i=0;i<n;i++){if(s.encounterDirector)quiet();rt.step(1/60);}};
 // F reads the blue pointer independently from the gun's world projection.
 // Supply coordinates only. The real picker still has to select the first body.
 const aim=body=>{
  const {x,z}=body.pos;
  input.ingestLaneDomEvent({type:'mousemove',clientX:320,clientY:240,movementX:1,movementY:0});
  input.ingestLaneDomEvent({type:'cursorProjection',x,z,tetherPointer:{x,z,active:true}});
  step(2);
 };
 const key=(code,pressed)=>domKeyEvent(input,{code,pressed,blocked:false,repeat:false});
 const entity=role=>s.entityList.find(e=>e.alive&&e.data?.ninthMouthRole===role);
 step(60);
 // Let existing player-relative services settle before flying into the authored pocket.
 key('KeyS',true); for(let n=0;n<1800 && localPoint(p.pos).x < -240;n++)step(1);key('KeyS',false);
 key('Digit0',true);step(240);key('Digit0',false);step(60);
 return {rt,s,p,physics,input,step,key,aim,entity,jobs:rt.getSystem('npcJobsRuntime')};
}
