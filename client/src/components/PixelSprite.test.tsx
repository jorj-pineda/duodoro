import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import PixelSprite, { type PixelMap, type PixelPalette } from "./PixelSprite";
import { paintedCells } from "@/test/paintedCells";

// The outline is made entirely of cells *outside* the map, which makes it the
// one feature of PixelSprite exposed to the failure that bit the pets: an SVG
// discards out-of-bounds geometry without a word. If the viewBox doesn't grow
// with the border, the border renders and is then thrown away, and nothing in
// the DOM says so.

const MAP: PixelMap = ["..X..", ".XXX.", "XXXXX"];
const PALETTE: PixelPalette = { X: "#3c7f56" };

function draw(outline?: string, map: PixelMap = MAP, palette: PixelPalette = PALETTE) {
  const { container } = render(
    <PixelSprite map={map} palette={palette} scale={3} outline={outline} />,
  );
  const svg = container.querySelector("svg")!;
  return {
    svg,
    viewBox: svg.getAttribute("viewBox"),
    width: Number(svg.getAttribute("width")),
    height: Number(svg.getAttribute("height")),
    cells: paintedCells(svg),
  };
}

/** Every individual cell the outline covers. */
function outlineCells(outline: string): [number, number][] {
  return draw(outline)
    .cells.filter((c) => c.fill === outline)
    .map((c) => [c.x, c.y]);
}

const byPosition = (a: [number, number], b: [number, number]) => a[1] - b[1] || a[0] - b[0];

describe("PixelSprite outline", () => {
  it("grows the viewBox and the rendered box so the border survives", () => {
    const { viewBox, width, height } = draw("#1b1b1b");
    expect(viewBox).toBe("-1 -1 7 5");
    expect(width).toBe(7 * 3);
    expect(height).toBe(5 * 3);
  });

  it("leaves both alone when no outline is asked for", () => {
    const { viewBox, width, height } = draw();
    expect(viewBox).toBe("0 0 5 3");
    expect(width).toBe(5 * 3);
    expect(height).toBe(3 * 3);
  });

  it("keeps one art pixel per CSS pixel on both axes", () => {
    // A sprite whose box and viewBox disagree in ratio is being stretched —
    // the defect the terrain band shipped with for months.
    const { viewBox, width, height } = draw("#1b1b1b");
    const [, , vw, vh] = viewBox!.split(" ").map(Number);
    expect(width / vw).toBe(height / vh);
  });

  it("borders only the cells that touch the shape", () => {
    const cells = outlineCells("#1b1b1b");
    expect(cells).toContainEqual([2, -1]); // directly above the apex
    expect(cells).not.toContainEqual([-1, -1]); // far corner touches nothing
    expect(cells).not.toContainEqual([2, 0]); // never over a filled cell
  });

  it("draws every border cell inside the grown viewBox", () => {
    for (const [x, y] of outlineCells("#1b1b1b")) {
      expect(x).toBeGreaterThanOrEqual(-1);
      expect(y).toBeGreaterThanOrEqual(-1);
      expect(x).toBeLessThan(5 + 1);
      expect(y).toBeLessThan(3 + 1);
    }
  });

  it("wraps the shape completely — no gaps along the bottom edge", () => {
    const cells = outlineCells("#1b1b1b");
    for (let x = 0; x < 5; x++) {
      expect(cells, `no border under column ${x}`).toContainEqual([x, 3]);
    }
  });
});

describe("PixelSprite drawing", () => {
  it("paints each map cell in its palette colour and leaves the rest clear", () => {
    const map = ["AAB.", "C AZ", "AA"];
    const palette = { A: "#112233", B: "#445566", C: "#778899" };
    const painted = draw(undefined, map, palette).cells.map((c) => `${c.x},${c.y} ${c.fill}`).sort();
    expect(painted).toEqual(
      ["0,0 #112233", "1,0 #112233", "2,0 #445566", "0,1 #778899", "2,1 #112233", "0,2 #112233", "1,2 #112233"].sort(),
    );
  });

  it("paints every cell once, never twice", () => {
    const { cells } = draw("#1b1b1b");
    const positions = cells.map((c) => `${c.x},${c.y}`);
    expect(new Set(positions).size).toBe(positions.length);
  });

  it("borders exactly the empty cells beside the shape", () => {
    expect(outlineCells("#1b1b1b").sort(byPosition)).toEqual(
      [
        [2, -1],
        [1, 0], [3, 0],
        [0, 1], [4, 1],
        [-1, 2], [5, 2],
        [0, 3], [1, 3], [2, 3], [3, 3], [4, 3],
      ] as [number, number][],
    );
  });

  it("draws one element per colour however many runs it has", () => {
    const map = ["A.A.A", ".B.B.", "A.A.A"];
    const { svg } = draw("#1b1b1b", map, { A: "#112233", B: "#445566" });
    expect(svg.children).toHaveLength(3);
  });

  it("redraws the same map for a different palette or outline", () => {
    expect(new Set(draw(undefined, MAP, { X: "#aa0000" }).cells.map((c) => c.fill))).toEqual(new Set(["#aa0000"]));
    expect(new Set(draw(undefined, MAP, { X: "#00aa00" }).cells.map((c) => c.fill))).toEqual(new Set(["#00aa00"]));
    expect(draw("#1b1b1b").viewBox).toBe("-1 -1 7 5");
    expect(draw().viewBox).toBe("0 0 5 3");
    expect(outlineCells("#0000aa")).toHaveLength(12);
  });
});
