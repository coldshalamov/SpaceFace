// The first packet can arrive before the scene owns all of its authored assets.
// This result never represents a completed draw or advances presentation credit.
export const PICTURE_ASSETS_PENDING = Symbol('picture-assets-pending');
