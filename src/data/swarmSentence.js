export const PITCH_LINE = 'Every wreck sticks to your wrecking ball.';
export const PITCH_UNDER = 'They complain the whole way.';
export const SENTENCE_DIVISOR = 150;

export function yearsFromScore(score) {
  return Number.isFinite(score) && score > 0 ? Math.max(1, Math.round(score / SENTENCE_DIVISOR)) : 0;
}

export function yearsText(score) {
  const years = yearsFromScore(score);
  if (!years) return 'A CAUTION';
  return years === 1 ? '1 YEAR' : years.toLocaleString('en-US') + ' YEARS';
}

export function yearsWords(score) {
  return yearsText(score).toLowerCase();
}
