import { describe, it, expect, vi } from "vitest";
import { Painting, painted, type ColorPath } from "./painting";
import { paintedCells } from "@/test/paintedCells";

/** Cell "x,y" → colour, read back from the SVG the paths would render as. */
function cells(paths: readonly ColorPath[]): Map<string, string> {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const { fill, d } of paths) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill", fill);
    path.setAttribute("d", d);
    svg.append(path);
  }
  const out = new Map<string, string>();
  for (const { x, y, fill } of paintedCells(svg)) {
    expect(out.has(`${x},${y}`), `cell ${x},${y} is painted twice`).toBe(false);
    out.set(`${x},${y}`, fill);
  }
  return out;
}

describe("Painting", () => {
  it("keeps whatever was painted last", () => {
    const p = new Painting(4, 2);
    p.box(0, 0, 4, 2, "#111");
    p.box(1, 0, 2, 1, "#222");
    expect(cells(p.paths())).toEqual(new Map([
      ["0,0", "#111"], ["1,0", "#222"], ["2,0", "#222"], ["3,0", "#111"],
      ["0,1", "#111"], ["1,1", "#111"], ["2,1", "#111"], ["3,1", "#111"],
    ]));
  });

  it("drops a colour that ends up entirely covered", () => {
    const p = new Painting(3, 1);
    p.box(1, 0, 1, 1, "#111");
    p.box(0, 0, 3, 1, "#222");
    expect(p.paths().map((path) => path.fill)).toEqual(["#222"]);
  });

  it("clips boxes to the canvas, as the SVG viewport does", () => {
    const p = new Painting(3, 2);
    p.box(-2, -1, 3, 2, "#111");
    p.box(2, 1, 5, 5, "#222");
    expect(cells(p.paths())).toEqual(new Map([["0,0", "#111"], ["2,1", "#222"]]));
  });

  it("paints wide and narrow boxes alike", () => {
    const p = new Painting(40, 2);
    p.box(0, 0, 40, 2, "#111");
    p.box(3, 1, 30, 1, "#222");
    p.box(35, 0, 2, 2, "#333");
    const painted = cells(p.paths());
    expect(painted.size).toBe(80);
    expect([...painted].filter(([, fill]) => fill === "#222").length).toBe(30);
    expect(painted.get("36,1")).toBe("#333");
    expect(painted.get("33,1")).toBe("#111");
  });

  it("draws a block of one colour as one rectangle", () => {
    const p = new Painting(5, 3);
    p.box(0, 0, 5, 3, "#111");
    expect(p.paths()).toEqual([{ fill: "#111", d: "M0 0h5v3h-5z" }]);
  });

  it("stacks a run only while the rows below repeat it exactly", () => {
    const p = new Painting(5, 4);
    p.box(0, 0, 5, 4, "#111");
    p.box(2, 2, 1, 1, "#222");
    const [base] = p.paths();
    expect(base.d.match(/M/g)).toHaveLength(4);
    expect(cells(p.paths()).size).toBe(20);
    expect(cells(p.paths()).get("2,2")).toBe("#222");
  });
});

describe("painted", () => {
  it("draws once per key and size", () => {
    const draw = vi.fn((p: Painting) => p.box(0, 0, 1, 1, "#111"));
    const first = painted("painted-test", 2, 2, draw);
    expect(painted("painted-test", 2, 2, draw)).toBe(first);
    expect(draw).toHaveBeenCalledTimes(1);
    painted("painted-test", 3, 2, draw);
    painted("painted-test other", 2, 2, draw);
    expect(draw).toHaveBeenCalledTimes(3);
  });
});
