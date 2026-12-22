// Real Rope, real physics: how fast a load of each weight leaves a swing, and how fast you do.
// node design/overhaul/world/atlas/probes/swing.mjs .   (from the repository root, about a minute)
import {pathToFileURL} from 'node:url';const R=process.argv[2];const I=p=>import(pathToFileURL(R+'/'+p));
const {createSimulation,SIM_DT}=await I('src/core/sim.js');const {actions}=await I('src/systems/actions.js');const {combat}=await I('src/systems/combat.js');
const {flightV3}=await I('src/systems/flightV3.js');const {input}=await I('src/systems/input.js');const {physics}=await I('src/core/physics.js');
const {makeShipEntitySpec}=await I('src/systems/ships.js');const {tetherGameplay}=await I('src/systems/tetherGameplay.js');
async function run(ship,mass,rad,L){const sim=createSimulation({seed:47,systems:[input,actions,flightV3,physics,combat,tetherGameplay]});const{state,registry}=sim;
 state.mode='flight';state.settings.gameplay.physicsBackend='rapier-dynamic';state.settings.gameplay.controlScheme='helm-assist';
 const p=sim.spawn(makeShipEntitySpec(ship,{team:0,isPlayer:true,player:state.player,pos:{x:L,z:0},rot:Math.PI/2}));
 const a=sim.spawn({type:'payload',pos:{x:0,z:0},radius:rad,mass,collides:true,physicsBody:{schemaVersion:1,radius:rad,mass,inertiaY:.4*mass*rad*rad,dynamic:true,ccd:false,material:'payload',revision:0}});
 p.vel.z=76;state.playerId=p.id;const ph=registry.get('physics');await ph.prepareBackend(state,{});
 const c=registry.get('actions').kernel.attachments.create({defId:'tether_standard',ownerId:p.id,targetId:a.id,sourceWorld:{...p.pos,y:0},targetWorld:{...a.pos,y:0}});
 const h=registry.get('input');for(const k of ['KeyW','KeyD'])h.ingestLaneDomEvent({type:'keydown',code:k,pressed:true});
 let ang=0,prev=Math.atan2(p.pos.z-a.pos.z,p.pos.x-a.pos.x);const w=[],vs=[],vp=[],ds=[];
 for(let i=0;i<360;i++){sim.step(SIM_DT);const b=Math.atan2(p.pos.z-a.pos.z,p.pos.x-a.pos.x);let d=b-prev;d=Math.atan2(Math.sin(d),Math.cos(d));prev=b;ang+=d;if(i>=240){w.push(Math.abs(d)/SIM_DT);vs.push(Math.hypot(a.vel.x,a.vel.z));vp.push(Math.hypot(p.vel.x,p.vel.z));ds.push(Math.hypot(p.pos.x-a.pos.x,p.pos.z-a.pos.z))}}
 const m=x=>x.reduce((s,v)=>s+v,0)/x.length;const o=m(w);const win=(half,D)=>Math.round(2*Math.asin(Math.min(1,half/D))/o*1000);
 const r={ship,pm:Math.round(p.mass),mass,L,ok:c.ok,line:Math.round(m(ds)),laps:+(Math.abs(ang)/6.283).toFixed(1),rad_s:+o.toFixed(2),loadV:Math.round(m(vs)),shipV:Math.round(m(vp)),one_ship_250:win(12+rad,250),pack120_250:win(60+rad,250),mouth100_250:win(50+rad*0,250),mouth300_250:win(150,250)};
 ph._disableSg02DynamicAuthority();sim.dispose();return r}
const o=[];for(const[m,r]of[[12,6],[24,10],[60,14],[120,18],[240,22],[500,40],[5000,14]])o.push(await run('ship_kestrel',m,r,90));o.push(await run('ship_kestrel',12,6,60));o.push(await run('ship_kestrel',120,18,140));console.table(o);
