// ─────────────────────────────────────────────────────────────────────────────
// Shared UI pixel sprites — used by GameWorld overlays, the landing hero,
// and anywhere an emoji would break the pixel-art look. The colours live in
// `lib/palette.ts`, the one place art colour is written down.
// ─────────────────────────────────────────────────────────────────────────────

import type { PixelMap } from "@/components/PixelSprite";

export {
  CONTROLLER_PALETTE,
  ENVELOPE_PALETTE,
  HEART_PALETTE,
  HEART_STAMP_PALETTE,
  MOON_STAMP_PALETTE,
  SPARKLE_BLUE_PALETTE,
  SPARKLE_PALETTE,
  SPROUT_STAMP_PALETTE,
  SUN_STAMP_PALETTE,
} from "./palette";

export const HEART: PixelMap = [
  ".HH..HH.",
  "HhhHHHHH",
  "HHHHHHHH",
  ".HHHHHH.",
  "..HHHH..",
  "...HH...",
];

export const SPARKLE: PixelMap = [
  "..S..",
  ".SsS.",
  "SsssS",
  ".SsS.",
  "..S..",
];

export const CONTROLLER: PixelMap = [
  ".BBBBBBBBBB.",
  "BBBdBBBBbBBB",
  "BBdddBBaBbBB",
  "BBBdBBBBaBBB",
  "BBBBBBBBBBBB",
  ".BB......BB.",
];

export const ENVELOPE: PixelMap = [
  "DDDDDDDDDDDD",
  "DeEEEEEEEEeD",
  "DEeEEEEEEeED",
  "DEEeEEEEeEED",
  "DEEEeHHeEEED",
  "DEEEEHHEEEED",
  "DEEEEEEEEEED",
  "DDDDDDDDDDDD",
];

// Stamps share a perforated paper edge around a 7x9 picture.
export const HEART_STAMP: PixelMap = [
  ".P.P.P.P.P.",
  "PPPPPPPPPPP",
  ".PbbbbbbbP.",
  "PPbbbbbbbPP",
  ".PbHHbHHbP.",
  "PPHhHHHHHPP",
  ".PHHHHHHHP.",
  "PPbHHHHHbPP",
  ".PbbHHHbbP.",
  "PPbbbHbbbPP",
  ".PbbbbbbbP.",
  "PPPPPPPPPPP",
  ".P.P.P.P.P.",
];

export const SPROUT_STAMP: PixelMap = [
  ".P.P.P.P.P.",
  "PPPPPPPPPPP",
  ".PbbbbbbbP.",
  "PPGGbbbbbPP",
  ".PGgGbGGbP.",
  "PPbGGgGGGPP",
  ".PbbbgbbbP.",
  "PPbbbgbbbPP",
  ".PbsssssbP.",
  "PPsssssssPP",
  ".PSSSSSSSP.",
  "PPPPPPPPPPP",
  ".P.P.P.P.P.",
];

export const MOON_STAMP: PixelMap = [
  ".P.P.P.P.P.",
  "PPPPPPPPPPP",
  ".PbbbbbbbP.",
  "PPbbMMMbbPP",
  ".PbMMmbbsP.",
  "PPMMmbbbbPP",
  ".PMMmbbbbP.",
  "PPMMmbsbbPP",
  ".PbMMmbbbP.",
  "PPbbMMMbbPP",
  ".PbbbbbbbP.",
  "PPPPPPPPPPP",
  ".P.P.P.P.P.",
];

export const SUN_STAMP: PixelMap = [
  ".P.P.P.P.P.",
  "PPPPPPPPPPP",
  ".PbbbObbbP.",
  "PPbObbbObPP",
  ".PbbYYYbbP.",
  "PPbYyyYYbPP",
  ".POYyYYYOP.",
  "PPbYYYYYbPP",
  ".PbbYYYbbP.",
  "PPbObbbObPP",
  ".PbbbObbbP.",
  "PPPPPPPPPPP",
  ".P.P.P.P.P.",
];
