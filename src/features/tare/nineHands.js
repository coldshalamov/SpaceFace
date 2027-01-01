// The two film takes, in 60 Hz input frames. Keep the hand on the
// flight plane so a change in lens or viewport cannot change the pick.
export function nineHands(site,i){
  const p=site.pilot.pos;
  if(site.nine){
    const tick=i+1;
    const lift=tick>=1500 && tick<1740;
    const x=lift?33*Math.min(1,Math.floor((tick-1590)/60)):tick<720?-1:tick<930?6:-13;
    return {
      moveX:0,moveZ:tick>2280?-1:0,brake:false,fire:false,
      aimWorld:{x:tick>=1740?0:Math.max(-33,x),z:lift?-72:tick<720?-34:tick<930?-44:tick>=1740?-145:-82},
      rope:[1086,1560,1620,1680].includes(tick),
    };
  }
  const u=i%600;
  if(i>=1800)return {
    moveX:0,moveZ:i<1822?1:site.face.held&&i<2160?-1:0,
    brake:true,fire:false,rope:i===2040,aimWorld:{x:1.5,z:i>=2037?-21:-17},
  };
  const wag=u>=372 && u<390;
  return {
    moveX:wag?(u<378||u>=387?1:-1):u>=417&&u<437?-1:u>=498&&u<512?1:0,
    moveZ:u<(i<600?50:32)?1:u>=417&&u<459?-1:0,
    brake:true,fire:u>=81&&u<372,rope:u===410||u===473,
    aimWorld:{x:p.x,z:p.z+2.8},
  };
}
