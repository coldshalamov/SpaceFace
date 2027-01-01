import { smoothstep as ease } from '../src/render/friendShape.js';

// Camera and limbs at the design samples. The fifteen-second reel only
// compresses the journey between them. The beam crossing runs in real time.
const climb = [
  [9216,230,9], [8766,230,9], [3497,206,7], [1202,178,6], [418,150,4],
  [151,126,3], [59,104,2], [34,90,2], [19,74,1], [15,66,0], [13,58,0], [12,54,0],
];

export function armCount(n) {
  return climb.find(([grains]) => n >= grains)?.[2] ?? 0;
}

export function gesture(t,h) {
  const pace = 2.5 * ease((t-7)/1.7) * (1-ease((t-9.5)/1.6));
  const back = ease((t-5.5)/2);
  const x = Math.min(236,h*1.06)*(Math.cos(t*.93+pace*2.6)*.81+.3);
  const y = Math.min(147,h*.64)*Math.sin(t*1.36+pace*3.4);
  return {
    x:back*x + (1-back)*(156+72*Math.cos(t*1.45)),
    y:back*y + (1-back)*(80+49*Math.sin(t*1.85)),
  };
}

export function movie(t) {
  if (t<1.5) return ['lamp',54,0,0,0,0];
  if (t<4.5) return ['moths',54,Math.min(60,1+Math.floor(59*ease((t-1.8)/1.1))),0,t-1.5,0];
  if (t<5.8) {
    const u = (t-4.5)/1.3;
    const arrivals = Math.min(1,(t-4.5)/.98);
    return ['flood',54+38*ease(u),60+Math.floor(9156*arrivals*arrivals),Math.floor(9*u),t-4.5,0];
  }
  if (t<10) return ['whole',92+138*ease((t-5.8)/1.85),9216,9,2,Math.min(1,(t-5.8)/1.9)];
  const u = Math.min(1,(t-10)/4.5)*(climb.length-1);
  const i = Math.min(climb.length-2,Math.floor(u)), f = u-i;
  const [from,a] = climb[i], [to,b] = climb[i+1];
  const n = Math.round(from*(to/from)**f);
  return [n===12?'scrap':'fading',a+(b-a)*f,n,armCount(n),2,1];
}
