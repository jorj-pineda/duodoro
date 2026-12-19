"use client";
import { useMemo } from "react";
import { GROUND } from "@/lib/scene";
import { useArtPx } from "./SceneScale";
import { columnsFor } from "@/lib/terrain";
import { shelfItems, shelfBoards } from "@/lib/interior";
import { blend, hazedPalette, INK, type Depth } from "@/lib/palette";
import { painted } from "@/lib/painting";

interface ShelvingProps {
  sceneWidth: number;
  /** Total height of the unit in art pixels. */
  rows: number;
  /** Clear height between boards. */
  spacing: number;
  seed: number;
  /** Frame colour ramp — the carcass, uprights and boards. */
  frame: readonly string[];
  /** Colours the items are drawn from. */
  tones: readonly string[];
  sky: string;
  depth: Depth;
  /** Repeat a carcass every N art pixels, with an upright between each. */
  bayWidth?: number;
  bottom?: string;
  zIndex?: number;
  /** Leave the middle of the wall clear so the characters aren't lost in it. */
  clearFrom?: number;
  clearTo?: number;
}

/**
 * A wall of shelving, generated across the scene.
 *
 * Every item has its own width, height and tone. The bookcase this replaces
 * repeated the same four rows of six colours down its whole height, which is
 * what made it read as wallpaper rather than as books.
 */
export default function Shelving({
  sceneWidth,
  rows,
  spacing,
  seed,
  frame,
  tones,
  sky,
  depth,
  bayWidth = 30,
  bottom = GROUND,
  zIndex = 0,
  clearFrom,
  clearTo,
}: ShelvingProps) {
  const artPx = useArtPx();
  const columns = columnsFor(sceneWidth, artPx);

  const shaded = useMemo(
    () =>
      hazedPalette(
        {
          carcass: frame[1],
          board: frame[3] ?? frame[2],
          lip: blend(frame[0], INK, 0.25),
          back: blend(frame[0], INK, 0.45),
        },
        sky,
        depth,
      ),
    [frame, sky, depth],
  );

  const shadedTones = useMemo(
    () =>
      tones.map(
        (t) => hazedPalette({ t }, sky, depth).t,
      ),
    [tones, sky, depth],
  );

  const paths = useMemo(() => {
    const key = JSON.stringify(["shelving", spacing, seed, shaded, shadedTones, bayWidth, clearFrom, clearTo]);
    return painted(key, columns, rows, (p) => {
      const boards = shelfBoards(rows, spacing);
      for (let bx = 0, bi = 0; bx < columns; bx += bayWidth, bi++) {
        const hidden =
          clearFrom !== undefined &&
          clearTo !== undefined &&
          bx + bayWidth > clearFrom &&
          bx < clearTo;
        if (hidden) continue;
        p.box(bx, 0, bayWidth, rows, shaded.back);
        // Carcass: an upright each side of the bay.
        p.box(bx, 0, 1, rows, shaded.carcass);
        p.box(bx + bayWidth - 1, 0, 1, rows, shaded.lip);
        boards.forEach((by, si) => {
          p.box(bx, by, bayWidth, 1, shaded.board);
          const items = shelfItems({
            width: bayWidth - 2,
            seed: seed + bi * 31 + si * 7,
            height: spacing - 2,
            tones: shadedTones.length,
          });
          for (const it of items) {
            p.box(bx + 1 + it.x + (it.leaning ? 1 : 0), by - it.h, it.w, it.h, shadedTones[it.tone]);
          }
        });
      }
    });
  }, [columns, rows, spacing, seed, shaded, shadedTones, bayWidth, clearFrom, clearTo]);

  return (
    <svg
      viewBox={`0 0 ${columns} ${rows}`}
      width={columns * artPx}
      height={rows * artPx}
      className="absolute left-0 pointer-events-none"
      style={{ bottom, zIndex, shapeRendering: "crispEdges", display: "block" }}
      aria-hidden="true"
    >
      {paths.map(({ fill, d }) => <path key={fill} fill={fill} d={d} />)}
    </svg>
  );
}
