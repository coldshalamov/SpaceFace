import * as T from 'three';

// The pulse and counter now share the actual rear glass and its nineteen teeth.
export function lastBreath(drone) {
  return (s,now)=>{
    const age=s?.arrival==null ? -1 : now-s.arrival-4.8;
    const breath=s?.arrival!=null && age<8 ? Math.max(0,age) : -1;
    drone.condition(T.MathUtils.smoothstep(age,0,3.3),!!s?.docked,breath);
  };
}
