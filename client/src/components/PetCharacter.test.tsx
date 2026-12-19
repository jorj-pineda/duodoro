import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import PetCharacter from "./PetCharacter";
import { PET_OPTIONS } from "@/lib/types";
import { PET_STAGES } from "@/lib/petLevel";
import { paintedCells } from "@/test/paintedCells";

// A cell drawn outside the viewBox is silently clipped — it costs nothing at
// runtime and produces no warning, so the cat and rabbit shipped with their
// planted foot at y=10 inside a `0 0 10 10` viewBox and simply never drew it.
// Reading the source can't catch that; comparing geometry to the viewBox can.

function spriteGeometry(el: HTMLElement) {
  const svg = el.querySelector("svg");
  if (!svg) throw new Error("no svg rendered");
  const vb = (svg.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
  return { minX: vb[0], minY: vb[1], width: vb[2], height: vb[3], cells: paintedCells(svg) };
}

const bottomRow = ({ cells, height }: ReturnType<typeof spriteGeometry>) =>
  cells.filter((c) => c.y === height - 1).map((c) => c.x).sort((a, b) => a - b);

const PETS = PET_OPTIONS.map((p) => p.type);

describe("pet sprite geometry", () => {
  afterEach(() => vi.useRealTimers());

  // legUp flips on a 250ms interval while walking, and each frame draws a
  // different pair of leg rows — so both frames have to be checked. frame 0 is
  // legUp, frame 1 is its opposite.
  for (const frame of [0, 1]) {
    for (const stage of PET_STAGES) {
      for (const type of PETS) {
        it(`${type} ${stage} draws entirely inside its viewBox (walk frame ${frame})`, () => {
          vi.useFakeTimers();
          const { container } = render(
            <PetCharacter type={type} stage={stage} size={2} anim="walk" />,
          );
          if (frame === 1) {
            act(() => void vi.advanceTimersByTime(250));
          }
          const { minX, minY, width, height, cells } = spriteGeometry(container);
          expect(cells.length).toBeGreaterThan(0);
          for (const c of cells) {
            expect(c.x).toBeGreaterThanOrEqual(minX);
            expect(c.y).toBeGreaterThanOrEqual(minY);
            expect(c.x + 1).toBeLessThanOrEqual(minX + width);
            expect(c.y + 1).toBeLessThanOrEqual(minY + height);
          }
        });
      }
    }
  }

  // The specific regression: two legs drawn, two legs visible.
  for (const stage of PET_STAGES) {
    for (const type of PETS) {
      it(`${type} ${stage} has a foot on its bottom row so it stands on the ground`, () => {
        const { container } = render(
          <PetCharacter type={type} stage={stage} size={2} />,
        );
        const { minY, height, cells } = spriteGeometry(container);
        const bottom = minY + height;
        expect(cells.some((c) => c.y + 1 === bottom)).toBe(true);
      });
    }
  }

  it("renders every pet of a given stage on the same grid", () => {
    for (const stage of PET_STAGES) {
      const boxes = PETS.map((type) => {
        const { container } = render(
          <PetCharacter type={type} stage={stage} size={2} />,
        );
        const { width, height } = spriteGeometry(container);
        return `${width}x${height}`;
      });
      expect(new Set(boxes).size, stage).toBe(1);
    }
  });

  it("grows an accessory upward without moving the feet or widening the companion", () => {
    for (const stage of PET_STAGES) {
      for (const type of PETS) {
        const plain = spriteGeometry(render(<PetCharacter type={type} stage={stage} size={2} />).container);
        const feet = bottomRow(plain);
        for (const accessory of ["sprout", "bow", "crown"] as const) {
          const worn = spriteGeometry(render(<PetCharacter type={type} stage={stage} size={2} accessory={accessory} facing="left" />).container);
          expect(worn.width).toBe(plain.width);
          expect(worn.height).toBeGreaterThan(plain.height - 1);
          expect(bottomRow(worn)).toEqual(feet);
          for (const c of worn.cells) expect(c.y).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it("defaults a missing stage to grown, so an older server does not shrink pets", () => {
    const grown = spriteGeometry(
      render(<PetCharacter type="cat" stage="grown" size={2} />).container,
    );
    const missing = spriteGeometry(
      render(<PetCharacter type="cat" size={2} />).container,
    );
    expect(`${missing.width}x${missing.height}`).toBe(
      `${grown.width}x${grown.height}`,
    );
  });
});
