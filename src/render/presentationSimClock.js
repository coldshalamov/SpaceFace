// Compatibility re-export only. The presentation clock lives in worldFrame.js (one world clock).
// Delete this file once src/render/vfx.js imports worldFrame.js directly.
export {
  notePresentationFrame,
  presentationSimTime,
  presentationTableDrawWu,
  resetPresentationFrameClock,
} from './worldFrame.js';
