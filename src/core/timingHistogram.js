// Bin zero is exactly zero. Other bins use inclusive upper bounds, except the
// final overflow bin. The observed maximum remains exact even after overflow.
export function createTimingHistogram(binCount = 512, binWidth = 0.25) {
  return { counts: new Uint32Array(binCount), binWidth, samples: 0, max: null };
}

export function observeTiming(histogram, value) {
  if (!Number.isFinite(value) || value < 0) return;
  const bin = Math.min(histogram.counts.length - 1, Math.ceil(value / histogram.binWidth));
  histogram.counts[bin]++;
  histogram.samples++;
  if (histogram.max === null || value > histogram.max) histogram.max = value;
}

export function timingPercentile(histogram, fraction) {
  if (!histogram.samples) return null;
  const { counts, binWidth, max } = histogram;
  let rank = Math.ceil(histogram.samples * fraction);
  for (let i = 0; i < counts.length - 1; i++) {
    rank -= counts[i];
    if (rank <= 0) return Math.min(i * binWidth, max);
  }
  // An overflow percentile is reported at the bin boundary as a lower bound.
  return (counts.length - 2) * binWidth;
}
