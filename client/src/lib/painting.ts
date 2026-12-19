// ─────────────────────────────────────────────────────────────────────────────
// Painting — overlapping boxes in whole art pixels, traced to one SVG path per
// colour.
//
// Scenery is built back to front: a tower and then its windows, a shelf bay
// and then its books. One <rect> per box is thousands of elements in a single
// scene. Painting the boxes into a grid first keeps whatever ends up on top,
// so the same pixels reach the DOM as one path per colour.
// ─────────────────────────────────────────────────────────────────────────────

export interface ColorPath {
  fill: string;
  d: string;
}

const round = Math.round;

export class Painting {
  private readonly pixels: Uint8Array;
  private readonly inks = new Map<string, number>();
  constructor(readonly w: number, readonly h: number) {
    this.pixels = new Uint8Array(w * h);
  }

  box(x: number, y: number, width: number, height: number, color: string) {
    const left = Math.max(0, round(x));
    const right = Math.min(this.w, round(x + width));
    if (right <= left) return;
    let ink = this.inks.get(color);
    if (ink === undefined) this.inks.set(color, (ink = this.inks.size + 1));
    const { pixels, w } = this;
    const end = Math.min(this.h, round(y + height)) * w;
    // Most boxes are a column or a few pixels wide, where a call to `fill` per
    // row costs more than the stores it saves.
    const narrow = right - left <= 16;
    for (let row = Math.max(0, round(y)) * w; row < end; row += w) {
      if (narrow) for (let i = row + left; i < row + right; i++) pixels[i] = ink;
      else pixels.fill(ink, row + left, row + right);
    }
  }

  /**
   * One path per colour still visible, as rectangles: a run of one colour
   * grows downward for as long as the row below repeats it exactly. Raster
   * cost follows the number of subpaths, so a tall run must not be one
   * subpath per row.
   */
  paths(): ColorPath[] {
    const { pixels, w, h } = this;
    const runs = Array<string>(this.inks.size + 1).fill("");
    // Open rectangles by left edge, which no two runs in a row share.
    let open = new Map<number, { right: number; ink: number; top: number }>();
    for (let y = 0, row = 0; y <= h; y++, row += w) {
      const next = new Map<number, { right: number; ink: number; top: number }>();
      let x = 0;
      while (y < h && x < w) {
        const left = x;
        const ink = pixels[row + x++];
        while (x < w && pixels[row + x] === ink) x++;
        if (!ink) continue;
        const above = open.get(left);
        if (above && above.right === x && above.ink === ink) {
          open.delete(left);
          next.set(left, above);
        } else {
          next.set(left, { right: x, ink, top: y });
        }
      }
      for (const [left, { right, ink, top }] of open) {
        runs[ink] += `M${left} ${top}h${right - left}v${y - top}h-${right - left}z`;
      }
      open = next;
    }
    return Array.from(this.inks, ([fill, ink]) => ({ fill, d: runs[ink] })).filter((path) => path.d);
  }
}

const PAINTED_CACHE_LIMIT = 32;
const paintedCache = new Map<string, readonly ColorPath[]>();

/**
 * Paint a `w` x `h` scene once per `key`, which must name every other input
 * `draw` reads. Scenes remount with the same inputs whenever a world comes
 * round again, as it does every few seconds on the landing page.
 */
export function painted(
  key: string,
  w: number,
  h: number,
  draw: (painting: Painting) => void,
): readonly ColorPath[] {
  const id = `${w}x${h} ${key}`;
  const cached = paintedCache.get(id);
  if (cached) return cached;
  const painting = new Painting(w, h);
  draw(painting);
  const paths = painting.paths();
  if (paintedCache.size >= PAINTED_CACHE_LIMIT) paintedCache.delete(paintedCache.keys().next().value!);
  paintedCache.set(id, paths);
  return paths;
}
