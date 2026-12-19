// Petting a companion: a hand that comes down from above, pats twice and
// leaves a heart. Every map is an odd number of cells wide, like every pet
// stage, so centring one over a pet lands on whole art pixels.

import type { PixelMap } from "@/components/PixelSprite";

export { HEART_PALETTE as PAT_HEART_PALETTE, WAVE_PALETTE as PAT_HAND_PALETTE } from "./palette";

/** Hovering over the head, fingers loose. */
export const PAT_HAND_LIFT: PixelMap = [
  ".HHHH..",
  ".HHHH..",
  ".HHHHH.",
  "HHHHHHH",
  "HHHHHHH",
  ".H.H.H.",
  ".H.H.H.",
];

/** On the head: the fingers bend flat against it. */
export const PAT_HAND_PRESS: PixelMap = [
  ".HHHH..",
  ".HHHH..",
  ".HHHHH.",
  "HHHHHHH",
  "HHHHHHH",
  ".H.H.H.",
];

export const PAT_HEART: PixelMap = [
  ".HH.HH.",
  "HhHHHHH",
  "HHHHHHH",
  ".HHHHH.",
  "..HHH..",
  "...H...",
];
