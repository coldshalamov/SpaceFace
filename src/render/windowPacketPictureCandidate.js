import { preparePictureWorkerCandidate } from './pictureWorkerCandidate.js';
import { createPictureWorkerHost } from './worker/pictureWorkerHost.js';
import { loadShippedPictureRecipe, prepareThreePicture } from './worker/threePicturePipeline.js';
import { clonePictureCanvas } from './windowCanvasParking.js';

const frameControls = new Set([
  'start-picture-flight', 'resize-picture', 'set-picture-camera', 'set-picture-flight-time-scale',
]);

function createWindowEndpoint(canvas, prepare, driveFlightFromWindowFrame, allowSourceRenewal) {
  const candidate = clonePictureCanvas(canvas);
  const worker = new EventTarget();
  let terminated = false;
  let retirement;
  let servicing = false;
  let dispatching = false;
  let frameSequence = 0;
  let scheduledFrame;
  let frameMessages;
  const pendingMessages = [];
  const emit = (type, data) => {
    if (!terminated) worker.dispatchEvent(new MessageEvent(type, { data }));
  };
  const deliver = (type, data) => {
    if (frameMessages) frameMessages.push([type, data]);
    else queueMicrotask(() => emit(type, data));
  };
  const receive = createPictureWorkerHost({
    prepare,
    allowSourceRenewal,
    post: message => {
      if (!terminated) deliver('message', structuredClone(message));
    },
    ...(driveFlightFromWindowFrame ? {
      requestFrame(callback) {
        const id = ++frameSequence;
        if (!terminated) scheduledFrame = { id, callback };
        return id;
      },
      cancelFrame(id) {
        if (scheduledFrame?.id === id) scheduledFrame = null;
      },
    } : null),
  });
  const dispatch = message => {
    dispatching = true;
    try { Promise.resolve(receive(message)).catch(() => deliver('error')); }
    catch { deliver('error'); }
    finally { dispatching = false; }
  };
  const processMessage = data => {
    if (terminated) return;
    if (data.type === 'prepare-picture') {
      const { protocol, generation, sceneRevision } = data;
      retirement = { protocol, generation, sceneRevision, type: 'retire-picture' };
    }
    if (data.type === 'retire-picture') retirement = null;
    dispatch(data);
  };
  worker.postMessage = message => {
    if (terminated) throw new Error('Window picture endpoint is closed');
    // Only protocol metadata crosses the local message boundary. The shared host
    // binds the original MessagePort and receives the actual HTML canvas.
    const { surface, packetPort, ...metadata } = message;
    const data = structuredClone(metadata);
    if (surface != null) data.surface = surface;
    if (packetPort != null) data.packetPort = packetPort;
    if (!driveFlightFromWindowFrame) {
      queueMicrotask(() => processMessage(data));
      return;
    }
    pendingMessages.push(data);
    queueMicrotask(() => {
      if (pendingMessages[0] === data) processMessage(pendingMessages.shift());
    });
  };
  worker.terminate = () => {
    if (terminated) return;
    terminated = true;
    scheduledFrame = null;
    pendingMessages.length = 0;
    // Worker termination normally tears down the realm. The window host must
    // explicitly abort preparation and stop any flight schedule in this realm.
    const directive = retirement;
    retirement = null;
    if (directive) {
      if (servicing || (driveFlightFromWindowFrame && dispatching)) queueMicrotask(() => dispatch(directive));
      else dispatch(directive);
    }
  };

  function serviceFrame() {
    if (terminated || servicing || dispatching) return false;
    servicing = true;
    let serviced = false;
    try {
      frameMessages = [];
      // Apply current window controls without running queued preparation,
      // manual draws, or retirement inline with the ordinary frame.
      while (!terminated && frameControls.has(pendingMessages[0]?.type)) processMessage(pendingMessages.shift());
      if (!terminated && pendingMessages.length === 0 && scheduledFrame) {
        const { callback } = scheduledFrame;
        scheduledFrame = null;
        serviced = true;
        callback();
      }
      const receipts = frameMessages;
      frameMessages = null;
      // A receipt can retire its owner. Deliver after the host callback exits
      // and while reentrant frame service is still fenced.
      for (const [type, data] of receipts) emit(type, data);
      return serviced;
    } finally {
      frameMessages = null;
      servicing = false;
    }
  }

  return { candidate, surface: candidate, worker, canRenewSource: allowSourceRenewal,
    ...(driveFlightFromWindowFrame ? { serviceFrame } : null) };
}

/** Prepare the same packet picture host on a separate, ordinary window canvas. */
export function preparePictureWindowCandidate({ driveFlightFromWindowFrame = false, ...options }, {
  prepare = input => prepareThreePicture(input, loadShippedPictureRecipe),
} = {}) {
  return preparePictureWorkerCandidate({
    ...options,
    createEndpoint: canvas => createWindowEndpoint(canvas, prepare, driveFlightFromWindowFrame === true,
      typeof options.onSourceLost === 'function'),
  });
}
