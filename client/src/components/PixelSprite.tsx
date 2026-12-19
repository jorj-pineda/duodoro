"use client";
import type { CSSProperties } from "react";
import { spritePaths } from "@/lib/pixelMap";

// ─────────────────────────────────────────────────────────────────────────────
// PixelSprite — generic pixel-map → SVG renderer. A sprite is an array of
// equal-length strings; each character indexes into `palette`, '.' and ' ' are
// transparent. Each colour is drawn as one <path> of merged horizontal runs.
// ─────────────────────────────────────────────────────────────────────────────

export type PixelMap = readonly string[];
export type PixelPalette = Record<string, string>;

interface PixelSpriteProps {
  map: PixelMap;
  palette: PixelPalette;
  /** Pixel size in CSS px (default 2 → a 12-wide sprite renders 24px wide) */
  scale?: number;
  /**
   * Draw a one-pixel border around the sprite in this colour.
   *
   * Without it a dark sprite dissolves into a dark background — on the Space
   * world a dark-haired character genuinely disappears. It also does the job
   * a black keyline does in every commercial sprite: it separates the shape
   * from whatever is behind it, so silhouettes read at a glance.
   */
  outline?: string;
  className?: string;
  style?: CSSProperties;
}

export default function PixelSprite({
  map,
  palette,
  scale = 2,
  outline,
  className,
  style,
}: PixelSpriteProps) {
  // The outline lives one cell outside the map, so the viewBox has to grow to
  // match. SVG clips out-of-bounds geometry without a word — that is how two
  // pets shipped walking on one leg — and an outline is *entirely* made of
  // out-of-bounds cells.
  const { pad, width, height, paths } = spritePaths(map, palette, outline);

  return (
    <svg
      viewBox={`${-pad} ${-pad} ${width} ${height}`}
      width={width * scale}
      height={height * scale}
      className={className}
      style={{ shapeRendering: "crispEdges", display: "block", ...style }}
      aria-hidden="true"
    >
      {paths.map(({ fill, d }) => (
        <path key={fill} d={d} fill={fill} />
      ))}
    </svg>
  );
}
