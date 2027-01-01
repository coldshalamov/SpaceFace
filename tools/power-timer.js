// A bounded timer for a paused frame. Poll on a task, since a background
// filming tab may receive no animation frames at all.
export async function timeCreature(renderer,scene,camera,mesh,samples=3) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { unavailable:'GPU timing extension missing' };
  const deadline = performance.now()+1000;
  const [skin,,heart] = mesh.children;
  const before = skin.onBeforeRender, after = heart.onAfterRender;
  const elapsed = [], timeout = { unavailable:'GPU timer timed out after 1 s' };
  let calls = 0, start = 0, query = null, open = false;
  const target = ext.TIME_ELAPSED_EXT;
  try {
    for (let i=0;i<samples;i++) {
      if (performance.now()>=deadline) return timeout;
      query = gl.createQuery();
      if (!query || gl.getQuery(target,gl.CURRENT_QUERY)) return { unavailable:'GPU timer busy' };
      skin.onBeforeRender = () => {
        start = renderer.info.render.calls;
        gl.beginQuery(target,query);
        open = true;
      };
      heart.onAfterRender = () => {
        if (!open) return;
        gl.endQuery(target);
        open = false;
        calls = renderer.info.render.calls-start;
      };
      renderer.render(scene,camera);
      skin.onBeforeRender = before;
      heart.onAfterRender = after;
      if (open || !calls) return { unavailable:'Missing creature draw' };
      gl.flush();
      do {
        const left = deadline-performance.now();
        if (left<=0) return timeout;
        await new Promise(resolve=>setTimeout(resolve,Math.min(8,left)));
        if (performance.now()>=deadline) return timeout;
        if (gl.isContextLost()) return { unavailable:'Lost GPU context' };
      } while (!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE));
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return { unavailable:'GPU clock changed' };
      elapsed.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);
      gl.deleteQuery(query);
      query = null;
    }
    elapsed.sort((a,b)=>a-b);
    return { calls, samples:elapsed.length, medianMs:elapsed[Math.floor(elapsed.length/2)] };
  } finally {
    if (open) gl.endQuery(target);
    if (query) gl.deleteQuery(query);
    skin.onBeforeRender = before;
    heart.onAfterRender = after;
  }
}
