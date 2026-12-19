export type PaintedCell = { x: number; y: number; fill: string };

const RUN = /M(-?\d+) (-?\d+)h(\d+)v(\d+)h-(\d+)z/y;

/**
 * Every art cell a pixel sprite's SVG paints, expanded from its rectangles,
 * whether drawn as one-row `<rect>`s or as `<path>` rectangles. A path in any
 * other shape throws, so a format change cannot make an assertion pass
 * vacuously.
 */
export function paintedCells(svg: Element): PaintedCell[] {
  const cells: PaintedCell[] = [];
  const box = (x: number, y: number, w: number, h: number, fill: string) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) cells.push({ x: x + i, y: y + j, fill });
  };
  for (const rect of svg.querySelectorAll("rect")) {
    if (Number(rect.getAttribute("height")) !== 1) throw new Error("rect taller than one cell");
    box(Number(rect.getAttribute("x")), Number(rect.getAttribute("y")), Number(rect.getAttribute("width")), 1, rect.getAttribute("fill")!);
  }
  for (const path of svg.querySelectorAll("path")) {
    const d = path.getAttribute("d")!;
    RUN.lastIndex = 0;
    while (RUN.lastIndex < d.length) {
      const match = RUN.exec(d);
      if (!match || match[3] !== match[5]) throw new Error(`unexpected path data at ${RUN.lastIndex}: ${d}`);
      box(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), path.getAttribute("fill")!);
    }
  }
  return cells;
}
