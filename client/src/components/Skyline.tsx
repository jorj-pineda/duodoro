"use client";
import { useMemo } from "react";
import { GROUND } from "@/lib/scene";
import { useArtPx } from "./SceneScale";
import { columnsFor } from "@/lib/terrain";
import { skyline, windows, roofParts, type SkylineSpec } from "@/lib/skyline";
import { blend, hazedPalette, INK, type Depth } from "@/lib/palette";
import { painted } from "@/lib/painting";

interface SkylineProps {
  spec: Omit<SkylineSpec, "columns">;
  sceneWidth: number;
  /** Darkest-first ramp the towers are cut from. */
  ramp: readonly string[];
  /** Colour lit windows glow. */
  glow: string;
  sky: string;
  depth: Depth;
  bottom?: string;
  zIndex?: number;
  /** Draw windows at all — far towers read better as flat silhouettes. */
  showWindows?: boolean;
}

/**
 * A band of city.
 *
 * Same idea as Ridge: one ramp, pushed toward the horizon by depth, so the
 * layers separate by contrast rather than by size. Windows stay bright at
 * distance for a while and then go — a far tower with legible windows reads
 * as a near tower that happens to be small.
 */
export default function Skyline({
  spec,
  sceneWidth,
  ramp,
  glow,
  sky,
  depth,
  bottom = GROUND,
  zIndex = 0,
  showWindows = true,
}: SkylineProps) {
  const artPx = useArtPx();
  const columns = columnsFor(sceneWidth, artPx);

  const { rows, paths } = useMemo(() => {
    const towers = skyline({ ...spec, columns });
    const tallest = towers.reduce((m, b) => Math.max(m, b.h), 0);
    // Headroom for antennas and spires, which are drawn above the parapet.
    const rows = tallest + 14;
    const { face, lit, edge, pane, dark } = hazedPalette(
      {
        face: ramp[1],
        lit: ramp[2],
        edge: blend(ramp[0], INK, 0.3),
        pane: glow,
        dark: ramp[0],
      },
      sky,
      depth,
    );
    const key = JSON.stringify(["skyline", spec, face, lit, edge, pane, dark, showWindows]);
    const paths = painted(key, columns, rows, (p) => {
      for (const b of towers) {
        const top = rows - b.h;
        // Body, with the left two columns catching the light so towers
        // separate from each other without needing an outline.
        p.box(b.x, top, b.w, b.h, face);
        p.box(b.x, top, 2, b.h, lit);
        p.box(b.x + b.w - 1, top, 1, b.h, edge);
        // Parapet
        p.box(b.x, top, b.w, 1, lit);
        roofParts(b).forEach((part, j) =>
          p.box(b.x + part.x, top + part.y, part.w, part.h, j === 0 ? face : dark),
        );
        if (!showWindows) continue;
        for (const w of windows(b)) p.box(b.x + w.x, top + w.y, 2, 2, w.lit ? pane : edge);
      }
    });
    return { rows, paths };
  }, [spec, columns, ramp, glow, sky, depth, showWindows]);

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
