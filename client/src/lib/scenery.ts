import { SCENERY as colors, WHITE, blend } from "./palette";
import type { WorldId } from "./avatarData";

const { pine, lake, alpine, night, orbit, neon, walnut, brass, mint, cream, tomato } = colors;
const round = Math.round;

// Paint in whole art pixels. Only the visible runs reach React, as one SVG
// path per colour, even for overlapping mountains or a sky full of stars.
class Painting {
  private readonly pixels: Uint8Array;
  private readonly inks = new Map<string, number>();
  constructor(readonly w: number, readonly h: number) {
    this.pixels = new Uint8Array(w * h);
  }

  box(x: number, y: number, width: number, height: number, color: string) {
    const left = Math.max(0, round(x));
    const right = Math.min(this.w, round(x + width));
    if (right <= left) return;
    if (!this.inks.has(color)) this.inks.set(color, this.inks.size + 1);
    const ink = this.inks.get(color)!;
    const end = Math.min(this.h, round(y + height));
    for (let row = Math.max(0, round(y)); row < end; row++) {
      this.pixels.fill(ink, row * this.w + left, row * this.w + right);
    }
  }

  paths() {
    const paths = Array<string>(this.inks.size + 1).fill("");
    for (let y = 0; y < this.h; y++) {
      let x = 0;
      while (x < this.w) {
        const start = x;
        const ink = this.pixels[y * this.w + x++];
        while (x < this.w && ink === this.pixels[y * this.w + x]) x++;
        if (ink) paths[ink] += `M${start} ${y}H${x}v1H${start}Z`;
      }
    }
    return Array.from(this.inks, ([fill, index]) => ({ fill, d: paths[index] })).filter(path => path.d);
  }
}

function fir(p: Painting, x: number, base: number, size: number, color: string) {
  for (let i = 0; i < size; i++) {
    const r = Math.floor(i / 4) + Math.floor((i % 5) / 3);
    p.box(x - r, base - size + i, 2 * r + 1, 1, color);
  }
}

function forest(p: Painting) {
  const { w, h } = p;
  const shore = round(h * 0.68);
  for (let layer = 0; layer < 3; layer++) {
    for (let x = 0; x < w; x++) {
      const wave = Math.cos(x / w * 7 + layer * 0.5) + 0.3 * Math.sin(x / 10 + layer);
      const y = round(shore - h * (0.29 - layer * 0.12 + wave * 0.094));
      p.box(x, y, 1, h - y, pine[4 - layer]);
      if (x % 5 === 0) fir(p, x, y + 2, 5 + round(4 * Math.sin(x * 31)) + layer, pine[4 - layer]);
    }
  }
  p.box(0, shore, w, h - shore, lake[1]);
  p.box(0, shore, w, 2, lake[2]);
  for (let i = 0; i < w / 2; i++) {
    p.box((i * 0.618034 % 1) * w, shore + (i * 0.414214 % 1) * (h - shore), 2 + i % 9, 1, lake[i % 4]);
  }
  // A grassy near bank and a small flock above the water.
  for (let x = 0; x < w; x++) {
    p.box(x, h - 5 - 2 * Math.sin(x / 11) - Math.cos(x / 3), 1, 9, pine[1]);
  }
  for (const [dx, dy] of [[0, 0], [10, 4], [20, -2]]) {
    const x = round(w * 0.34) + dx, y = round(h * 0.22) + dy;
    p.box(x - 2, y, 2, 1, pine[0]);
    p.box(x, y + 1, 1, 1, pine[0]);
    p.box(x + 1, y, 2, 1, pine[0]);
  }
  // A cabin on the far bank, with a lit window and a crooked chimney.
  const cx = round(w * 0.59);
  p.box(cx - 22, shore - 1, 47, 2, pine[1]);
  fir(p, cx - 14, shore, 22, pine[1]);
  fir(p, cx + 12, shore, 16, pine[1]);
  p.box(cx - 8, shore - 10, 16, 10, walnut[2]);
  p.box(cx + 4, shore - 16, 3, 8, walnut[1]);
  for (let i = 0; i < 9; i++) {
    p.box(cx - i - 2, shore - 17 + i, 2 * i + 4, 1, tomato[0]);
    p.box(cx - i - 2, shore - 17 + i, 3, 1, tomato[2]);
  }
  p.box(cx - 6, shore - 6, 4, 4, brass[3]);
  p.box(cx + 2, shore - 6, 4, 6, walnut[0]);
}

function space(p: Painting) {
  const { w, h } = p;
  // A diagonal dust lane. A fixed seed keeps the stars still on every tick.
  for (let i = 0; i < w * 2; i++) {
    const x = (i * 137.51) % w;
    const y = h * (0.72 - x / w * 0.65) + 13 * Math.sin(i * 3) + 7 * Math.cos(i);
    p.box(x, y, i % 8 ? 1 : 2, 1, night[i % 11 ? 1 : 3]);
    if (i % 47 === 0) {
      p.box(x - 1, y, 3, 1, orbit[4]);
      p.box(x, y - 2, 1, 5, orbit[4]);
      p.box(x, y, 1, 1, WHITE);
    }
  }
  // Blue-lit lunar ridges behind the crater field.
  for (let x = 0; x < w; x++) {
    const horizon = h * (0.76 + 0.07 * Math.sin(8 * x / w)) + 3 * Math.sin(x / 5);
    p.box(x, horizon, 1, h, night[2]);
    p.box(x, horizon, 1, 1, orbit[2]);
    p.box(x, horizon + 6 + 4 * Math.sin(x / 9), 1, h, night[1]);
  }
  const r = Math.max(10, Math.min(38, round(Math.min(h * 0.23, w * 0.14))));
  const cx = round(w * 0.63), cy = round(h * 0.4);
  for (let y = -r; y <= r; y++) {
    const radius = Math.floor(Math.sqrt(r * r - y * y));
    for (let x = -radius; x <= radius; x++) {
      const band = Math.sin((y + x * 0.22 - x * x / (7 * r)) * 0.6);
      const shade = Math.floor(2.8 - (x + y) / r * 1.7 + band * 0.8);
      p.box(cx + x, cy + y, 1, 1, orbit[Math.max(0, Math.min(5, shade))]);
    }
  }
  for (let x = -2 * r; x <= 2 * r; x++) {
    const arc = Math.sqrt(4 * r * r - x * x) * 0.22;
    for (const sign of [-1, 1]) {
      const y = round(sign * arc - 0.29 * x);
      if (sign < 0 && x * x + y * y < r * r) continue;
      p.box(cx + x, cy + y, 1, 3, orbit[2]);
      p.box(cx + x, cy + y, 1, 1, orbit[5]);
      p.box(cx + x, cy + y + 4, 1, 1, orbit[3]);
    }
  }
}

function mountains(p: Painting) {
  const { w, h } = p;
  for (const [pos, top, slope] of [[0.13,0.38,0.8],[0.79,0.22,0.98],[0.5,0.31,1.1],[0.95,0.42,0.85]]) {
    const summit = round(pos * w);
    for (let x = 0; x < w; x++) {
      const dx = x - summit;
      const y = round(top * h + Math.abs(dx) * slope + 2 * Math.sin(dx / 3) + Math.sin(dx));
      const cap = Math.max(0, round(0.19 * h - Math.abs(dx) * 0.38 + 4 * Math.sin(x / 3)));
      p.box(x, y, 1, h, dx < 0 ? alpine[2] : alpine[1]);
      p.box(x, y, 1, cap, dx < 0 ? alpine[5] : alpine[3]);
      if (dx < 0) p.box(x, y + cap, 1, Math.abs(dx) * 0.5, alpine[3]);
    }
  }
  for (let x = 0; x < w; x += 4) {
    fir(p, x, h, round(h * 0.14 + 8 * Math.sin(x / 32) + 5 * Math.cos(x * 17)), alpine[0]);
  }
  // The cabins hang from the same stepped line regardless of viewport.
  const cable = (x: number) => round(h * 0.13 + x / w * h * 0.24);
  for (let x = 0; x < w; x++) p.box(x, cable(x), 1, 1, alpine[0]);
  for (const x of [round(w * 0.26), round(w * 0.73)]) {
    const y = cable(x);
    p.box(x, y, 1, 7, walnut[0]);
    p.box(x - 6, y + 6, 13, 12, tomato[0]);
    p.box(x - 7, y + 8, 15, 8, tomato[1]);
    p.box(x - 5, y + 8, 4, 5, night[0]);
    p.box(x + 1, y + 8, 4, 5, night[0]);
    p.box(x - 6, y + 5, 13, 1, WHITE);
  }
}

function city(p: Painting) {
  const { w, h } = p;
  for (let i = 0; i < 5; i++) {
    for (let step = 0; step < 5; step++) {
      const y = h * (i * 0.11 + step * 0.022);
      p.box(0, y, w, h, blend(night[i], night[i + 1], step / 5));
    }
  }
  // Stepped observatory, lit from the west.
  const cx = round(w * 0.57);
  const top = round(h * 0.11);
  p.box(cx, top, 1, h, night[0]);
  p.box(cx, top, 1, 2, neon[0]);
  for (let i = 1; i <= 5; i++) {
    const y = top + i * 6;
    p.box(cx - i * 3, y, i * 6 + 1, h, night[0]);
    p.box(cx - i * 3, y, i * 2, h, night[2]);
    p.box(cx - i * 3, y + 1, i * 6 + 1, 1, neon[2]);
  }
  for (let x = -12; x <= 12; x += 4) {
    for (let y = top + 34; y < h; y += 5) p.box(cx + x, y, 1, 3, neon[Math.abs(x + y) % 4]);
  }
}

function pendant(p: Painting, x: number, y: number) {
  p.box(x, 0, 1, y, walnut[0]);
  p.box(x - 2, y, 5, 3, brass[0]);
  for (let i = 0; i < 5; i++) {
    p.box(x - i - 3, y + i + 3, 7 + i * 2, 1, mint[1]);
    p.box(x - 2, y + i + 3, 3, 1, mint[2]);
  }
  p.box(x - 7, y + 8, 15, 1, brass[2]);
  p.box(x - 3, y + 9, 7, 2, brass[3]);
}

function library(p: Painting) {
  const { w, h } = p;
  const mid = Math.floor(w / 2);
  const r = Math.max(9, Math.min(27, Math.floor(w / 10), Math.floor(h / 5)));
  const bottom = h - Math.min(61, Math.floor(h * 0.38));
  for (let x = mid % 12; x < w; x += 12) p.box(x, 0, 1, h, walnut[1]);
  for (const cx of [mid - 2 * r - 5, mid, mid + 2 * r + 5]) {
    const top = Math.floor(h * 0.08) + (cx === mid ? 0 : 6);
    for (let dx = -r; dx <= r; dx++) {
      const y = top + r - round(Math.sqrt(r * r - dx * dx));
      p.box(cx + dx, y, 1, bottom - y, walnut[0]);
      if (Math.abs(dx) > r - 3) continue;
      p.box(cx + dx, y + 3, 1, bottom - y - 3, night[1]);
      p.box(cx + dx, bottom - 16, 1, 16, night[3]);
      p.box(cx + dx, bottom - 9 + 3 * Math.sin(dx / 5), 1, 12, night[0]);
      if (dx % 5 === 0) p.box(cx + dx, y + 6 + dx * dx % 12, 1, 1, brass[3]);
    }
    if (cx === mid) {
      const moon = round(r * 0.26);
      for (let i = -moon; i <= moon; i++) {
        const half = Math.floor(Math.sqrt(moon * moon - i * i));
        p.box(cx - half, top + round(r * 0.58) + i, 2 * half + 1, 1, brass[3]);
      }
    }
    for (const dx of [-1, 1]) p.box(cx + dx * round(r / 2), top + round(r * 0.3), 2, bottom - top, walnut[0]);
    p.box(cx - r, top + r, 2 * r + 1, 2, walnut[0]);
    p.box(cx - r, bottom - 12, 2 * r + 1, 1, walnut[0]);
  }
  p.box(0, bottom, w, 5, walnut[2]);
  p.box(0, bottom, w, 1, brass[1]);
  for (const side of [0.09, 0.91]) pendant(p, round(w * side), round(h * 0.2));
}

function cafe(p: Painting) {
  const { w, h } = p;
  const bottom = h - Math.min(41, round(h * 0.36));
  const left = round(w * 0.1), right = w - left;
  p.box(left - 4, 0, right - left + 8, bottom, walnut[2]);
  p.box(left, 0, right - left, bottom, cream[2]);
  p.box(left, bottom * 0.42, right - left, bottom * 0.58, cream[3]);
  for (let x = left; x < right; x += 15) {
    const y = bottom - 10 - x * 17 % 29;
    p.box(x, y, Math.min(right - x, 14), bottom - y, cream[1]);
    for (let i = 2; i < 14 && x + i < right; i += 4) p.box(x + i, y + 2, 2, 4, cream[2]);
  }
  for (let x = left + 2; x < right - 4; x += 7) fir(p, x, bottom, 8 + x % 10, mint[3]);
  for (let i = 0; i <= 5; i++) p.box(left + (right - left) * i / 5, 0, 3, bottom, walnut[2]);
  p.box(left, bottom * 0.45, right - left, 2, walnut[2]);
  p.box(left - 6, bottom - 2, right - left + 12, 3, walnut[1]);
  p.box(0, 0, w, 8, walnut[2]);
  p.box(0, 8, w, 2, walnut[3]);
  for (const side of [0.18, 0.5, 0.82]) pendant(p, round(w * side), round(h * 0.18));
  // Trailing plants frame both sides of the window.
  for (let i = 0; i < 7; i++) {
    for (const x of [3 + i * 4, w - 4 - i * 4]) {
      const end = 13 + (i * 13) % Math.max(5, round(h * 0.43));
      p.box(x, 0, 1, end, mint[0]);
      for (let j = 2; j < end; j += 4) p.box(x - (j % 8 === 2 ? 2 : 0), j, 3, 3, mint[1 + (i + j) % 3]);
    }
  }
}

function grocery(p: Painting) {
  const { w, h } = p;
  const rail = h - Math.min(58, round(h * 0.44));
  p.box(0, 0, w, rail, mint[1]);
  for (let x = 0; x < w; x += 10) p.box(x, 0, 1, rail, mint[0]);
  const hem = round(rail * 0.25);
  for (let x = 0; x < w; x += 12) {
    const stripe = x % 24 ? tomato[1] : cream[3];
    p.box(x, 0, 12, hem, stripe);
    p.box(x + 1, hem, 10, 2, stripe);
    p.box(x + 3, hem + 2, 6, 1, stripe);
  }
  // Hand-lettered sign, flanked by fruit medallions.
  const letters = [
    ["11111","10000","11110","10000","10000","10000","10000"],
    ["11110","10001","10001","11110","10100","10010","10001"],
    ["11111","10000","10000","11110","10000","10000","11111"],
    ["01111","10000","10000","01110","00001","00001","11110"],
    ["10001","10001","10001","11111","10001","10001","10001"],
  ];
  const size = Math.max(1, Math.min(4, Math.floor(rail / 24), Math.floor(w / 52)));
  const y = round((rail + hem - 7 * size) / 2);
  letters.forEach((letter, i) => letter.forEach((row, j) => {
    for (let k = 0; k < row.length; k++) {
      if (row[k] === "1") p.box(w / 2 + (i * 6 + k - 14.5) * size, y + j * size, size, size, cream[3]);
    }
  }));
  for (const side of [-1, 1]) {
    const x = round(w / 2 + 20 * size * side);
    p.box(x - 3 * size, y + 2 * size, 6 * size, 4 * size, tomato[1]);
    p.box(x - 2 * size, y + size, 4 * size, 6 * size, tomato[1]);
    p.box(x, y - size, 3 * size, 2 * size, mint[4]);
    p.box(x - 2 * size, y + 2 * size, size, size, cream[3]);
  }
  p.box(0, rail - 3, w, 3, cream[1]);
}

const painters = { forest, space, mountain: mountains, city, library, cafe, grocery };
export type BackdropId = Exclude<WorldId, "beach">;

export function sceneryPaths(id: BackdropId, width: number, height: number) {
  const painting = new Painting(width, height);
  painters[id](painting);
  return painting.paths();
}
