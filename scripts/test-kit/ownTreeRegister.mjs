// Registers ownTreeHooks.mjs. Loaded with --import (via NODE_OPTIONS from own-tree.mjs). No-op without OWNTREE_DIR.
import { register } from 'node:module';

if (process.env.OWNTREE_DIR && process.env.OWNTREE_ROOT) {
  register('./ownTreeHooks.mjs', {
    parentURL: import.meta.url,
    data: { dir: process.env.OWNTREE_DIR, root: process.env.OWNTREE_ROOT },
  });
}
