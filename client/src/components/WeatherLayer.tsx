"use client";
import { useMemo, type CSSProperties } from "react";
import { TINTS, WASH, type Conditions } from "@/lib/atmosphere";
import type { WorldId } from "@/lib/avatarData";
import { DAYLIGHT, FIREFLY, RAIN_TILES, SNOW_TILES, tileDataUri, type Tile } from "@/lib/weatherArt";
import { FIREFLY_PALETTE } from "@/lib/palette";
import { hash32 } from "@/lib/rotation";
import { GROUND } from "@/lib/scene";
import PixelSprite from "./PixelSprite";
import { useArtPx } from "./SceneScale";
import { Butterflies } from "./SkyLayer";
import { useSky } from "@/hooks/useAtmosphere";

interface Props {
  worldId: WorldId;
  conditions: Conditions;
  sceneWidth: number;
  sceneHeight: number;
  /** Hold every particle where it is: reduced motion, or quiet focus. */
  still: boolean;
}

const GROUND_FRACTION = parseFloat(GROUND) / 100;
const FIREFLY_COUNT = 7;

/**
 * Weather between the scenery and the characters: the light of the hour and
 * of the weather first, then whatever falls or flies. It sits over every layer
 * of scenery (decor stacks up to z-6) and under the waiting slot, the people
 * and the HUD, and takes no pointer events, so nothing that can be read or
 * pressed is ever behind rain.
 */
export default function WeatherLayer({ worldId, conditions, sceneWidth, sceneHeight, still }: Props) {
  const { light, particles, sky: exposure } = conditions;
  const sky = useSky(worldId, exposure);
  const moment = still ? null : sky.moment;
  return (
    <div aria-hidden className="absolute inset-0 z-[7] pointer-events-none overflow-hidden" data-weather={conditions.weather}>
      {exposure !== "sealed" && TINTS.map((tint) => (
        <div key={tint} data-daylight={tint} className="absolute inset-0 transition-opacity duration-[3000ms] ease-linear"
          style={{ backgroundColor: DAYLIGHT[tint].wash, opacity: sky.tints[tint] * WASH[exposure][tint] }} />
      ))}
      <div
        data-weather-light
        className="absolute inset-0 transition-[opacity,background-color] duration-[2000ms]"
        style={{ backgroundColor: light?.color ?? "transparent", opacity: light?.opacity ?? 0 }}
      />
      {particles && (
        <div key={particles} className="weather-enter absolute inset-0">
          {particles === "rain" && RAIN_TILES.map((tile, i) => <Falling key={i} tile={tile} still={still} />)}
          {particles === "snow" && SNOW_TILES.map((tile, i) => <Falling key={i} tile={tile} still={still} />)}
          {particles === "fireflies" && <Fireflies width={sceneWidth} height={sceneHeight} still={still} />}
        </div>
      )}
      {moment?.kind === "butterflies" && <Butterflies key={moment.start} moment={moment} width={sceneWidth} height={sceneHeight} />}
    </div>
  );
}

function Falling({ tile, still }: { tile: Tile; still: boolean }) {
  const artPx = useArtPx();
  const image = useMemo(() => tileDataUri(tile.map, tile.palette, artPx), [tile, artPx]);
  const cols = tile.map[0].length;
  const rows = tile.map.length;
  const travel = rows * artPx;
  const style = {
    top: -travel,
    backgroundImage: image,
    backgroundSize: `${cols * artPx}px ${travel}px`,
    opacity: tile.opacity,
    "--weather-travel": `${travel}px`,
    "--weather-steps": rows,
    "--weather-duration": `${tile.seconds}s`,
  } as CSSProperties;
  return <div data-weather-tile className={`absolute inset-x-0 bottom-0 ${still ? "" : "weather-fall"}`} style={style} />;
}

function Fireflies({ width, height, still }: { width: number; height: number; still: boolean }) {
  const artPx = useArtPx();
  if (!(width > 0) || !(height > 0)) return null;
  const snap = (n: number) => Math.round(n / artPx) * artPx;
  const ground = height * GROUND_FRACTION;
  return (
    <>
      {Array.from({ length: FIREFLY_COUNT }, (_, i) => {
        const across = (hash32(i * 2654435761 + 17) % 900) / 1000 + 0.05;
        const up = (hash32(i * 40503 + 29) % 360) / 1000 + 0.06;
        const style = {
          left: snap(across * width),
          bottom: snap(ground + up * height),
          "--weather-px": `${artPx}px`,
          "--weather-duration": `${5 + (i % 4) * 1.3}s`,
          animationDelay: `${-i * 1.7}s`,
        } as CSSProperties;
        return (
          <div key={i} data-firefly className={`absolute ${still ? "" : "weather-firefly"}`} style={style}>
            <PixelSprite map={FIREFLY} palette={FIREFLY_PALETTE} scale={artPx} />
          </div>
        );
      })}
    </>
  );
}
