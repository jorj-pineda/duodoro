"use client";
import { useMemo, type CSSProperties } from "react";
import { skyGradient, type WorldId } from "@/lib/avatarData";
import { TINTS, type Exposure, type MomentAt, type Tint } from "@/lib/atmosphere";
import { BUTTERFLY_PALETTES, DAYLIGHT, RAINBOW_BANDS, STAR_PALETTE, WHITE } from "@/lib/palette";
import { hash32 } from "@/lib/rotation";
import { GROUND } from "@/lib/scene";
import { BUTTERFLY_OPEN, BUTTERFLY_SHUT, SHOOTING_STAR, rainbowArc } from "@/lib/weatherArt";
import { useSky } from "@/hooks/useAtmosphere";
import PixelSprite from "./PixelSprite";
import { useArtPx } from "./SceneScale";

interface Props {
  worldId: WorldId;
  exposure: Exposure;
  sceneWidth: number;
  sceneHeight: number;
  /** No twinkling and no moments: reduced motion, or quiet focus. */
  still: boolean;
}

const STAR_COUNT = 28;
/** Stars stay in the top of the sky, above where the scenery usually reaches. */
const STAR_DEPTH = 0.42;
const RAINBOW_PALETTE = Object.fromEntries(RAINBOW_BANDS.map((color, k) => [String(k), color]));
const GROUND_FRACTION = parseFloat(GROUND) / 100;
/** Each tint's sky. The warm band sits halfway up, where hills and skylines still show it. */
const SKIES = Object.fromEntries(TINTS.map((tint) => {
  const [top, middle, horizon] = DAYLIGHT[tint].sky;
  return [tint, skyGradient([{ color: top, at: 0 }, { color: middle, at: 50 }, { color: horizon, at: 100 }])];
})) as Record<Tint, string>;

/**
 * The time of day, drawn behind the scenery: the sky turning, the stars, and
 * the rare moment overhead. Only a room open to the sky has one; interiors
 * paint their own glass, so they only feel the light change (WeatherLayer).
 */
export default function SkyLayer({ worldId, exposure, sceneWidth, sceneHeight, still }: Props) {
  const sky = useSky(worldId, exposure);
  if (exposure !== "open") return null;
  const moment = still ? null : sky.moment;
  return (
    <div aria-hidden className="absolute inset-0 pointer-events-none" data-sky>
      {TINTS.map((tint) => (
        <div key={tint} data-sky-tint={tint} className="absolute inset-0 transition-opacity duration-[3000ms] ease-linear"
          style={{ background: SKIES[tint], opacity: sky.tints[tint] }} />
      ))}
      <Stars width={sceneWidth} height={sceneHeight} opacity={sky.tints.night} still={still} />
      {moment?.kind === "shooting-star" && <ShootingStar key={moment.start} moment={moment} width={sceneWidth} height={sceneHeight} />}
      {moment?.kind === "rainbow" && <Rainbow key={moment.start} moment={moment} width={sceneWidth} height={sceneHeight} />}
    </div>
  );
}

function animation(moment: MomentAt & { into: number }): CSSProperties {
  return { "--sky-duration": `${moment.end - moment.start}ms`, animationDelay: `${-moment.into}ms` } as CSSProperties;
}

function Stars({ width, height, opacity, still }: { width: number; height: number; opacity: number; still: boolean }) {
  const artPx = useArtPx();
  const stars = useMemo(() => {
    if (!(width > 0) || !(height > 0)) return [];
    const snap = (n: number) => Math.round(n / artPx) * artPx;
    return Array.from({ length: STAR_COUNT }, (_, i) => ({
      left: snap(((hash32(i * 7919 + 3) % 1000) / 1000) * width),
      top: snap(((hash32(i * 104729 + 5) % 1000) / 1000) * height * STAR_DEPTH),
      twinkle: i % 4 === 0,
      dim: i % 3 === 0,
    }));
  }, [width, height, artPx]);
  return (
    <div data-sky-stars className="absolute inset-0 transition-opacity duration-[3000ms] ease-linear" style={{ opacity }}>
      {stars.map((star, i) => (
        <div key={i} data-star className={`absolute ${star.twinkle && !still ? "decor-twinkle" : ""}`}
          style={{ left: star.left, top: star.top, width: artPx, height: artPx, backgroundColor: WHITE,
            opacity: star.dim ? 0.55 : 0.9, animationDelay: `${(i % 5) * 0.7}s` }} />
      ))}
    </div>
  );
}

function ShootingStar({ moment, width, height }: { moment: MomentAt & { into: number }; width: number; height: number }) {
  const artPx = useArtPx();
  const snap = (n: number) => Math.round(n / artPx) * artPx;
  const roll = hash32(Math.floor(moment.start / 1000));
  const style = {
    left: snap((0.35 + (roll % 500) / 1000) * width),
    top: snap((0.06 + ((roll >>> 10) % 200) / 1000) * height),
    "--sky-px": `${artPx}px`,
    ...animation(moment),
  } as CSSProperties;
  return (
    <div data-moment="shooting-star" className="absolute sky-shooting-star" style={style}>
      <PixelSprite map={SHOOTING_STAR} palette={STAR_PALETTE} scale={artPx} />
    </div>
  );
}

/**
 * A rainbow standing on the ground line, tall enough to clear the hills and
 * skylines in front of it, so its feet are hidden the way a real one's are.
 */
function Rainbow({ moment, width, height }: { moment: MomentAt & { into: number }; width: number; height: number }) {
  const artPx = useArtPx();
  const radius = Math.max(12, Math.round((height * (1 - GROUND_FRACTION) * 0.78) / artPx));
  const map = useMemo(() => rainbowArc(radius, RAINBOW_BANDS.length, Math.max(1, Math.round(radius / 36))), [radius]);
  const arcWidth = map[0].length * artPx;
  const roll = hash32(Math.floor(moment.start / 1000));
  // Anywhere from a quarter off the left edge to a quarter off the right.
  const left = -arcWidth / 4 + ((roll % 1000) / 1000) * (width - arcWidth / 2);
  const style = {
    left: Math.round(left / artPx) * artPx,
    bottom: Math.round((height * GROUND_FRACTION) / artPx) * artPx,
    ...animation(moment),
  } as CSSProperties;
  return (
    <div data-moment="rainbow" className="absolute sky-rainbow" style={style}>
      <div style={{ opacity: 0.4 }}>
        <PixelSprite map={map} palette={RAINBOW_PALETTE} scale={artPx} />
      </div>
    </div>
  );
}

/**
 * Two butterflies crossing the grass in front of the scenery. Drawn by
 * WeatherLayer, which sits there; the timing is the same as the sky's.
 */
export function Butterflies({ moment, width, height }: { moment: MomentAt & { into: number }; width: number; height: number }) {
  const artPx = useArtPx();
  if (!(width > 0) || !(height > 0)) return null;
  const snap = (n: number) => Math.round(n / artPx) * artPx;
  const roll = hash32(Math.floor(moment.start / 1000));
  return (
    <>
      {BUTTERFLY_PALETTES.map((palette, i) => {
        const style = {
          left: snap((0.08 + ((roll >>> (i * 8)) % 400) / 1000) * width),
          bottom: snap(height * GROUND_FRACTION + (0.02 + i * 0.05) * height),
          "--sky-px": `${artPx}px`,
          ...animation({ ...moment, into: moment.into + i * 900 }),
        } as CSSProperties;
        return (
          <div key={i} data-moment="butterflies" className="absolute sky-butterfly" style={style}>
            <div className="sky-flap"><PixelSprite map={BUTTERFLY_OPEN} palette={palette} scale={artPx} /></div>
            <div className="sky-flap absolute inset-0" style={{ animationDelay: "-180ms" }}><PixelSprite map={BUTTERFLY_SHUT} palette={palette} scale={artPx} /></div>
          </div>
        );
      })}
    </>
  );
}
