// Aim through the same projection the HUD uses. The visible Line mark still decides
// whether a public latch press can be timed.
export function readLineAimPoints(_unused, page = window) {
  const game = page.SF;
  const state = game?.state;
  const owner = game?.registry?.get('render');
  const canvas = page.document.getElementById('gl-canvas')?.getBoundingClientRect();
  const player = state?.entities?.get(state.playerId);
  if (!canvas?.width || !canvas.height || !player?.pos || typeof owner?.worldToScreen !== 'function') return [];

  const actors = state.render?.combatActors?.entities;
  const candidates = [];
  const findCandidates = (rows, skip) => {
    for (const entity of rows) {
      if (!entity || entity.id === state.playerId || skip?.has(entity.id) || entity.alive === false || !entity.pos
        || !['asteroid', 'ship', 'wreck', 'drone', 'freighter'].includes(entity.type)
        || entity.data?.masslineTetherable === false || entity.data?.respawnAt != null) continue;
      const mark = owner.worldToScreen(entity.pos);
      if (!mark?.onScreen || mark.behind || !Number.isFinite(mark.x) || !Number.isFinite(mark.y)
        || mark.x < 1 || mark.x >= canvas.width || mark.y < 1 || mark.y >= canvas.height) continue;
      candidates.push({ x: canvas.x + mark.x, y: canvas.y + mark.y,
        distance: Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z) });
    }
  };
  if (actors) findCandidates(actors.values());
  findCandidates(state.entities.values(), actors);
  candidates.sort((left, right) => left.distance - right.distance);
  return candidates.length ? candidates.slice(0, 6) : [{ x: canvas.x + canvas.width * 0.5, y: canvas.y + canvas.height * 0.5 }];
}

// Page-serializable. Arm immediately before one public latch press, then read in the same page.
export function observePlayerLineResponse({ mode = 'arm', code = 'KeyF', control = false, timeoutMs = 1500 } = {}, page = window) {
  const captureKey = '__SF_PLAYER_LINE_RESPONSE__';
  const witnessKey = '__SF_WORLD_DRAW_WITNESS__';
  const unavailable = reason => ({ status: 'unavailable', reason });
  const prior = page[captureKey];
  if (mode === 'read' || mode === 'cancel') {
    if (!prior) return unavailable('capture-missing');
    if (mode === 'cancel') prior.close({ status: 'cancelled' });
    return prior.result.then(value => {
      if (page[captureKey] === prior) delete page[captureKey];
      return value;
    });
  }
  if (mode !== 'ready' && (mode !== 'arm' || !Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    return unavailable('invalid-window');
  }

  const game = page.SF;
  const state = game?.state;
  const render = state?.render;
  const doc = page.document;
  const windowClock = () => page.performance.now();
  const world = state?.world;
  const sector = world?.currentSectorId;
  const enter = world?.enterSerial;
  const admission = render?.admissionRunGeneration;
  const runToken = state?.run?.retireToken;
  const playerId = state?.playerId;
  const player = state?.entities?.get(playerId);
  const renderOwner = game?.registry?.get('render');
  const vfx = game?.registry?.get('vfx');
  const cable = vfx?._tetherCable;
  const mesh = cable?.mesh;
  const readFrame = () => game?.loop?.getPresentationFrame?.();

  function visibleFlight() {
    const veil = doc.getElementById('boot-overlay');
    return render != null && state?.mode === 'flight' && state?.timeScale > 0 && page.SF?.state === state
      && state.render === render && state.world === world && state.playerId === playerId
      && world?.currentSectorId === sector && world?.enterSerial === enter
      && state.entities.get(playerId) === player && player?.alive === true
      && state.run?.retireToken === runToken && render.admissionRunGeneration === admission
      && Number.isFinite(render.loadSession?.paint?.firstPlayableFrameAt) && render.loadSession?.veil?.holdsSim !== true
      && !render.contextRecovery?.pending && !render.contextRecovery?.simPaused
      && doc.visibilityState === 'visible' && !doc.getElementById('sf-focus-pause')
      && !doc.getElementById('sf-world-hold')
      && (!veil || veil.classList.contains('hidden') || veil.style.display === 'none');
  }

  function readyTarget() {
    const mark = render?.getSubmittedLineMark?.();
    const selected = mark?.selected;
    return mark?.submittedPicture === true && mark.displayed === true && mark.sourceId === playerId
      && mark.sourceGeneration === (player?.occupantGeneration ?? null) && selected?.status === 'ready'
      && selected.targetId != null ? selected : null;
  }

  if (mode === 'ready') return visibleFlight() && readyTarget() !== null;
  if (prior || page[witnessKey] != null) return unavailable('draw-witness-in-use');
  if (!render || !visibleFlight()) return unavailable('flight-not-visible');
  if (!mesh || !Number.isSafeInteger(render.worldSubmittedFrames)
    || typeof renderOwner?.worldToScreen !== 'function' || typeof vfx.readWindowRecoveryLine !== 'function'
    || typeof game.loop?.getPresentationFrame !== 'function') return unavailable('line-draw-owner-missing');
  const linePresent = () => mesh.visible || state.player?.tether?.active || vfx.readWindowRecoveryLine() != null;
  if (linePresent()) return unavailable('line-already-present');
  if (!readyTarget()) return unavailable('no-displayed-latch-target');

  const armedAtMs = windowClock();
  const deadlineMs = armedAtMs + timeoutMs;
  const priorMeshDraw = mesh.onAfterRender;
  const ownedMeshDraw = Object.hasOwn(mesh, 'onAfterRender');
  const startWorldFrame = render.worldSubmittedFrames;
  let edge = null;
  let target = null;
  let drawn = null;
  let done = false;
  let timer;
  let resolve;
  const result = new Promise(settle => { resolve = settle; });

  function close(value) {
    if (done) return;
    done = true;
    page.clearTimeout(timer);
    page.removeEventListener('keydown', noteEdge, true);
    if (page[witnessKey] === acceptWorldDraw) delete page[witnessKey];
    if (mesh.onAfterRender === observeMeshDraw) {
      if (ownedMeshDraw) mesh.onAfterRender = priorMeshDraw;
      else delete mesh.onAfterRender;
    }
    resolve(value);
  }

  function noteEdge(event) {
    if (edge || event.isTrusted !== true || event.repeat || event.code !== code || event.ctrlKey !== control) return;
    const inputAtMs = event.timeStamp;
    const at = windowClock();
    if (at > deadlineMs) { timeout(); return; }
    if (!Number.isFinite(inputAtMs) || inputAtMs < armedAtMs || inputAtMs > at) return;
    if (!visibleFlight()) { close(unavailable('flight-covered-at-input')); return; }
    if (linePresent()) { close(unavailable('line-already-present')); return; }
    target = readyTarget();
    if (!target) { close(unavailable('no-displayed-latch-target-at-input')); return; }
    edge = { code, inputAtMs, control };
  }

  function observeMeshDraw(renderer, scene, camera, geometry, material, group) {
    priorMeshDraw?.call(this, renderer, scene, camera, geometry, material, group);
    try {
      if (!edge || renderer !== renderOwner.renderer || scene !== renderOwner.scene || camera !== render.camera
        || geometry !== mesh.geometry || material !== mesh.material || !mesh.visible || !(geometry.drawRange?.count > 0)) return;
      const line = vfx.readWindowRecoveryLine();
      const sequence = readFrame()?.sequence;
      if (line?.id == null || line.source !== playerId || line.sourceLife !== (player.occupantGeneration ?? null)
        || line.target !== target.targetId || line.targetLife !== (target.occupantGeneration ?? null)
        || cable.lastRemote === true || !Number.isSafeInteger(sequence)) return;
      drawn = { sequence, attachmentId: line.id, targetId: line.target, targetLife: line.targetLife,
        previousWorldFrame: render.worldSubmittedFrames };
    } catch {
      close(unavailable('line-draw-read-failed'));
    }
  }

  function acceptWorldDraw(drawRender) {
    try {
      if (drawRender !== render || !edge || !drawn) return;
      const submittedAtMs = windowClock();
      if (submittedAtMs > deadlineMs) { timeout(); return; }
      if (!visibleFlight()) { close(unavailable('flight-covered-at-response')); return; }
      const worldFrame = render.worldSubmittedFrames;
      if (drawn.sequence !== readFrame()?.sequence || worldFrame !== drawn.previousWorldFrame + 1
        || !(worldFrame > startWorldFrame)) return;
      const line = vfx.readWindowRecoveryLine();
      if (line?.id !== drawn.attachmentId || line.target !== drawn.targetId || line.targetLife !== drawn.targetLife) return;
      const origin = renderOwner._frameMembrane?.origin ?? world?.frameOrigin;
      const centerline = cable.centerline;
      if (!(centerline?.count > 2)) return;
      // The ribbon and this centreline share exactly the same accepted curve and local origin.
      for (const fraction of [0.5, 0.25, 0.75]) {
        const i = Math.min(centerline.count - 2, Math.max(1, Math.round((centerline.count - 1) * fraction)));
        const onScreen = renderOwner.worldToScreen({
          x: centerline.x[i] + (origin?.x ?? 0),
          y: 1.5,
          z: centerline.z[i] + (origin?.z ?? 0),
        });
        if (!onScreen?.onScreen || onScreen.behind || !Number.isFinite(onScreen.x) || !Number.isFinite(onScreen.y)) continue;
        close({
          status: 'submitted', ...edge, ...drawn, worldFrame, submittedAtMs,
          inputToWorldSubmitMs: submittedAtMs - edge.inputAtMs,
          screenPoint: { x: onScreen.x, y: onScreen.y },
          evidence: 'trusted keydown to accepted world submit drawing the on-screen Line core',
          limits: 'scene and HUD occlusion, GPU completion and display scanout unmeasured',
        });
        return;
      }
    } catch {
      close(unavailable('line-submit-read-failed'));
    }
  }

  function timeout() {
    close({ status: 'timeout', reason: edge ? 'no-submitted-line' : 'no-trusted-input' });
  }

  page[captureKey] = { result, close };
  page[witnessKey] = acceptWorldDraw;
  mesh.onAfterRender = observeMeshDraw;
  page.addEventListener('keydown', noteEdge, true);
  timer = page.setTimeout(timeout, timeoutMs);
  return { status: 'armed', code, control };
}
