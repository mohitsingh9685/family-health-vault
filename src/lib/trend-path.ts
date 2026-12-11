export type TrendPoint = { measuredAt: Date; value: number };

export function trendPath(points: TrendPoint[], minimum: number, maximum: number, width: number, height: number, start = points[0]?.measuredAt.getTime(), end = points.at(-1)?.measuredAt.getTime()) {
  if (!points.length) return "";
  const spread = Math.max(maximum - minimum, 1);
  const duration = (end ?? 0) - (start ?? 0);
  const positions = points.map((point) => {
    const fraction = duration > 0 ? (point.measuredAt.getTime() - start!) / duration : 0.5;
    const x = 4 + fraction * (width - 8);
    const y = 4 + ((maximum - point.value) / spread) * (height - 8);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  // A round-capped zero-length stroke displays a single observation as a dot.
  return `M ${positions[0]} L ${positions.length === 1 ? positions[0] : positions.slice(1).join(" L ")}`;
}
