// Model-space spacing. Move one slat per cycle, returning under the
// extractor's two fixed end guards. Both detail levels share this pivot.
export const EXTRACTOR_PITCH = .112;
export const ROVER_TRACK_PITCH = .132;
// Export-local shaft center, shared by the cutter builder and its pivot.
export const ROVER_SHAFT = Object.freeze([.82, .826, .38]);
