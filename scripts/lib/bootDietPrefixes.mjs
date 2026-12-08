// The title chunk may import none of these (engine.boot-chunk-split): the page is interactive before the
// game graph exists, and the graph streams in behind it. One list, read by build-bundle.mjs and by
// test/boot-diet-title-closure.test.mjs, so the break shows in the ordinary test run.
export const BOOT_DIET_TITLE_BANNED_PREFIXES = ['src/sim/', 'src/systems/', 'src/ai/', 'src/combat/', 'src/render/', 'vendor/', 'node_modules/'];
