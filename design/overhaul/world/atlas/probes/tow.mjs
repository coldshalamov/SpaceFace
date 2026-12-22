// Towing in a straight line: how long before a heavy load is fast enough to hurt.
// node design/overhaul/world/atlas/probes/tow.mjs . kestrel
import {pathToFileURL} from 'node:url';const R=process.argv[2];const I=p=>import(pathToFileURL(R+'/'+p));
const {createSimulation,SIM_DT}=await I('src/core/sim.js');const {actions}=await I('src/systems/actions.js');const {combat}=await I('src/systems/combat.js');
const {flightV3}=await I('src/systems/flightV3.js');const {input}=await I('src/systems/input.js');const {physics}=await I('src/core/physics.js');
const {makeShipEntitySpec}=await I('src/systems/ships.js');const {tetherGameplay}=await I('src/systems/tetherGameplay.js');
async function run(ship,mass,rad,mode){const sim=createSimulation({seed:47,systems:[input,actions,flightV3,physics,combat,tetherGameplay]});const{state,registry}=sim;
 state.mode='flight';state.settings.gameplay.physicsBackend='rapier-dynamic';state.settings.gameplay.controlScheme='helm-assist';
 const tow=mode.startsWith('tow');const p=sim.spawn(makeShipEntitySpec(ship,{team:0,isPlayer:true,player:state.player,pos:{x:90,z:0},rot:tow?0:Math.PI/2}));
 const a=sim.spawn({type:'payload',pos:{x:0,z:0},radius:rad,mass,collides:true,physicsBody:{schemaVersion:1,radius:rad,mass,inertiaY:.4*mass*rad*rad,dynamic:true,ccd:false,material:'payload',revision:0}});
 if(!tow)p.vel.z=76;state.playerId=p.id;const ph=registry.get('physics');await ph.prepareBackend(state,{});
 registry.get('actions').kernel.attachments.create({defId:'tether_standard',ownerId:p.id,targetId:a.id,sourceWorld:{...p.pos,y:0},targetWorld:{...a.pos,y:0}});
 const h=registry.get('input');const ks=['KeyW'];if(!tow)ks.push('KeyD');if(mode.endsWith('boost'))ks.push('ShiftLeft');for(const k of ks)h.ingestLaneDomEvent({type:'keydown',code:k,pressed:true});
 const at={};let t45=null;for(let i=1;i<=480;i++){sim.step(SIM_DT);const v=Math.hypot(a.vel.x,a.vel.z);if(t45==null&&v>=45)t45=+(i*SIM_DT).toFixed(1);if(i===120||i===240||i===480)at[i/60+'s']=Math.round(v)}
 const r={ship,pm:Math.round(p.mass),mass,mode,...at,s_to_45:t45,ship_end:Math.round(Math.hypot(p.vel.x,p.vel.z))};ph._disableSg02DynamicAuthority();sim.dispose();return r}
const o=[];const {SHIPS}=await I('src/data/ships.js');console.log((SHIPS.length?SHIPS:Object.values(SHIPS)).map(s=>s.id+':'+s.mass).join(' ').slice(0,700));
for(const m of [24,60,120,240,400,500])for(const mode of ['tow','towboost','spinboost'])o.push(await run('ship_kestrel',m,18,mode));
for(const s of process.argv[3].split(','))for(const m of [24,60,120,240,400,500])for(const mode of ['tow','spin'])try{o.push(await run(s,m,18,mode))}catch(e){console.log(s,e.message.slice(0,80))}
console.table(o);