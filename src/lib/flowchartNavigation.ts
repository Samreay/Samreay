import type { Viewport } from '@xyflow/system';
import type { Rect } from './flowchart-edge-geometry';

type Canvas = { width: number; height: number };
type Connection = { source: string; target: string };

// A reader following an edge often keeps the next node at the same off-centre
// screen position as the last. Compare camera travel with each edge in pixels.
export function inferMapStop(
  nodes: ReadonlyMap<string, Rect>,
  edges: readonly Connection[],
  canvas: Canvas,
  start: Viewport,
  end: Viewport,
  previous?: string,
): string | undefined {
  const dx = start.x - end.x;
  const dy = start.y - end.y;
  const travel = Math.hypot(dx, dy);
  if (!travel || end.zoom < 0.25 || start.zoom !== end.zoom) return;

  const visible = (x: number, y: number) => Math.abs(x) < canvas.width / 2 && Math.abs(y) < canvas.height / 2;
  const centres = new Map<string, { x: number; y: number }>();
  for (const [id, node] of nodes) {
    const x = (node.x + node.w / 2) * start.zoom + start.x - canvas.width / 2;
    const y = (node.y + node.h / 2) * start.zoom + start.y - canvas.height / 2;
    centres.set(id, { x, y });
  }

  const scores = new Map<string, number>();
  function consider(origin: string, destination: string) {
    const from = centres.get(origin);
    const to = centres.get(destination);
    if (!from || !to || !visible(from.x, from.y) || !visible(to.x - dx, to.y - dy)) return;
    const ex = to.x - from.x;
    const ey = to.y - from.y;
    const length = Math.hypot(ex, ey);
    // Require alignment within ~32 degrees and a plausible distance along the edge.
    if (!length || dx * ex + dy * ey < 0.85 * travel * length) return;
    const error = Math.hypot(dx - ex, dy - ey) / length;
    if (error > 0.5) return;

    // Prefer continuity, then use proximity to the centre as a soft tie-breaker.
    const offset = Math.hypot(from.x / canvas.width, from.y / canvas.height);
    const score = error + offset * 0.5 - (origin === previous ? 0.4 : 0);
    scores.set(destination, Math.min(score, scores.get(destination) ?? Infinity));
  }

  for (const { source, target } of edges) {
    consider(source, target);
    consider(target, source); // Backtracking from a book or decision.
  }
  const [best, next] = [...scores].sort((a, b) => a[1] - b[1]);
  if (!best || (next && next[1] - best[1] <= 0.1)) return;
  return best[0];
}
