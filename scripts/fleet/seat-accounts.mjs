// Which sign-in each Neon seat uses. The addresses are personal and this repo is public, so they live in a file git
// ignores: .devshots/fleet/seat-accounts.json, {"neon1": ["<profile>", "<address>"], "neon2": [...]}.
import { readFileSync } from 'node:fs';
const FILE = new URL('../../.devshots/fleet/seat-accounts.json', import.meta.url);
let accounts = {};
try { accounts = JSON.parse(readFileSync(FILE, 'utf8')); } catch { /* no file: these seats have no sign-in here */ }
export const NEON_ACCOUNTS = accounts;
export function neonAccount(seat) {
  const account = accounts[seat];
  if (!account) throw new Error(`No sign-in for ${seat}: add it to .devshots/fleet/seat-accounts.json`);
  return account;
}
