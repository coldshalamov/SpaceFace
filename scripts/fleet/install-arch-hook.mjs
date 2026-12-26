// Git supplies the temporary index for a path-limited commit to pre-commit.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

if (existsSync('.git') && !process.env.CI) {
  const dir = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim();
  const hook = join(dir, 'hooks', 'pre-commit');
  if (!existsSync(hook)) {
    mkdirSync(join(dir, 'hooks'), { recursive: true });
    writeFileSync(hook, '#!/bin/sh\ngrep -qs -e --index scripts/engine/check-arch.mjs || exit 0\nexec node scripts/engine/check-arch.mjs --index\n', { mode: 0o755, flag: 'wx' });
  }
}
