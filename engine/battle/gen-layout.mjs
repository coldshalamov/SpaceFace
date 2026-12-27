// Writes battleLayout.js from layout.blood, so JavaScript and Blood can never disagree about a column.
export function layoutSource(blood) {
  const rows = [...blood.matchAll(/^pub const (\w+): \w+ = ([-\d.]+)/gm)].map((m) => `export const ${m[1]} = ${Number(m[2])};`);
  return `// Generated from engine/battle/layout.blood. Do not edit; run node scripts/engine/build-battle.mjs.\n${rows.join('\n')}\n`;
}
