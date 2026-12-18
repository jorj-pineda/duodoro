import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import GameWorld, { type GamePhase } from "./GameWorld";
import { DEFAULT_AVATAR, type WorldId } from "@/lib/avatarData";
import { conditionsFor, type Weather } from "@/lib/atmosphere";
import { RAIN_PALETTE, SNOW_FLAKE_PALETTE, FIREFLY_PALETTE } from "@/lib/palette";
import { RAIN_TILES, SNOW_TILES, tileDataUri } from "@/lib/weatherArt";
import { ART_PX, ART_PX_COMPACT } from "@/lib/scene";

const me = { id: "me", avatar: DEFAULT_AVATAR };
const partner = { id: "them", avatar: DEFAULT_AVATAR };

function scene(worldId: WorldId, weather: Weather, opts: { phase?: GamePhase; quietFocus?: boolean } = {}) {
  return render(
    <GameWorld worldId={worldId} phase={opts.phase ?? "waiting"} focusProgress={0} returningProgress={0}
      me={me} partner={partner} conditions={conditionsFor(worldId, weather, "night")} quietFocus={opts.quietFocus} />,
  );
}

/** Every element measures `w` x `h` while `body` renders. */
function atBox<T>(w: number, h: number, body: () => T): T {
  const proto = HTMLElement.prototype;
  const saved = ["clientWidth", "clientHeight"].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)] as const);
  Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => w });
  Object.defineProperty(proto, "clientHeight", { configurable: true, get: () => h });
  try {
    return body();
  } finally {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(proto, k, d);
      else delete (proto as unknown as Record<string, unknown>)[k];
    }
  }
}

const layer = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-weather]")!;
const tiles = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>("[data-weather-tile]"));
const fireflies = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>("[data-firefly]"));

describe("weather in the scene", () => {
  it("is a clear sky when no conditions are given", () => {
    const view = render(<GameWorld worldId="forest" phase="waiting" focusProgress={0} returningProgress={0} me={me} partner={partner} />);
    expect(layer(view.container)).toBeNull();
  });

  it("sits under the characters and never takes a click or a screen reader's attention", () => {
    const { container } = scene("city", "rain");
    const weather = layer(container);
    expect(weather).toHaveAttribute("aria-hidden");
    expect(weather).toHaveClass("pointer-events-none");
    const people = Array.from(container.querySelectorAll<HTMLElement>(".z-20"));
    expect(people.length).toBe(2);
    for (const person of people) {
      expect(weather.compareDocumentPosition(person) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(weather.contains(person)).toBe(false);
    }
  });

  it("draws rain as whole art pixels that slide one tile per loop", () => {
    const { container } = scene("city", "rain");
    const drawn = tiles(container);
    expect(drawn).toHaveLength(RAIN_TILES.length);
    drawn.forEach((tile, i) => {
      const { map, palette } = RAIN_TILES[i];
      expect(tile.style.backgroundImage).toBe(tileDataUri(map, palette, ART_PX));
      expect(tile.style.backgroundSize).toBe(`${map[0].length * ART_PX}px ${map.length * ART_PX}px`);
      expect(tile.style.top).toBe(`-${map.length * ART_PX}px`);
      expect(tile.style.getPropertyValue("--weather-travel")).toBe(`${map.length * ART_PX}px`);
      // One step per row: every frame moves exactly one art pixel.
      expect(tile.style.getPropertyValue("--weather-steps")).toBe(String(map.length));
      expect(tile).toHaveClass("weather-fall");
    });
  });

  it("darkens the light for rain and leaves it alone when clear", () => {
    const wet = scene("beach", "rain").container.querySelector<HTMLElement>("[data-weather-light]")!;
    expect(Number(wet.style.opacity)).toBeGreaterThan(0);
    const dry = scene("beach", "clear").container.querySelector<HTMLElement>("[data-weather-light]")!;
    expect(Number(dry.style.opacity)).toBe(0);
  });

  it("keeps rain outside the windows of an interior but still dims the room", () => {
    const { container } = scene("cafe", "rain");
    expect(tiles(container)).toHaveLength(0);
    expect(fireflies(container)).toHaveLength(0);
    expect(Number(container.querySelector<HTMLElement>("[data-weather-light]")!.style.opacity)).toBeGreaterThan(0);
  });

  it("snows on the mountain in snow colours", () => {
    const { container } = scene("mountain", "snow");
    expect(tiles(container)).toHaveLength(SNOW_TILES.length);
    const flakes = tiles(container).map((tile) => decodeURIComponent(tile.style.backgroundImage)).join("");
    expect(flakes).toContain(SNOW_FLAKE_PALETTE.S);
    expect(flakes).toContain(SNOW_FLAKE_PALETTE.s);
    expect(decodeURIComponent(tiles(scene("city", "rain").container)[0].style.backgroundImage)).toContain(RAIN_PALETTE.r);
  });

  it("holds the weather still during quiet focus, and moves again on the break", () => {
    for (const tile of tiles(scene("city", "rain", { phase: "focus", quietFocus: true }).container)) expect(tile).not.toHaveClass("weather-fall");
    for (const tile of tiles(scene("city", "rain", { phase: "break", quietFocus: true }).container)) expect(tile).toHaveClass("weather-fall");
    for (const tile of tiles(scene("city", "rain", { phase: "focus" }).container)) expect(tile).toHaveClass("weather-fall");
  });

  for (const [label, box, px] of [["desktop", [1440, 900], ART_PX], ["phone", [375, 667], ART_PX_COMPACT]] as const) {
    it(`places fireflies on the ${label} art pixel grid`, () => {
      const { container } = atBox(box[0], box[1], () => scene("forest", "fireflies"));
      const flies = fireflies(container);
      expect(flies.length).toBeGreaterThan(0);
      for (const fly of flies) {
        expect(parseFloat(fly.style.left) % px).toBe(0);
        expect(parseFloat(fly.style.bottom) % px).toBe(0);
        expect(parseFloat(fly.style.left)).toBeLessThan(box[0]);
        expect(parseFloat(fly.style.bottom)).toBeLessThan(box[1]);
        const svg = fly.querySelector("svg")!;
        expect(Number(svg.getAttribute("width")) / 3).toBe(px);
        expect(svg.innerHTML).toContain(FIREFLY_PALETTE.F);
      }
      const tilesAtPx = atBox(box[0], box[1], () => tiles(scene("city", "rain").container));
      expect(tilesAtPx[0].style.top).toBe(`-${RAIN_TILES[0].map.length * px}px`);
    });
  }
});

describe("weather tiles", () => {
  for (const tile of [...RAIN_TILES, ...SNOW_TILES]) {
    it(`is a rectangle drawn only from its palette (${tile.map[0].length}x${tile.map.length})`, () => {
      expect(new Set(tile.map.map((r) => r.length)).size).toBe(1);
      const keys = new Set(tile.map.join("").replace(/\./g, ""));
      expect(keys.size).toBeGreaterThan(0);
      for (const k of keys) expect(tile.palette[k]).toBeDefined();
    });
  }

  it("never lets two raindrops touch side by side", () => {
    for (const { map } of RAIN_TILES) {
      const cols = new Set<number>();
      map.forEach((row) => [...row].forEach((c, x) => { if (c !== ".") cols.add(x); }));
      for (const x of cols) expect(cols.has((x + 1) % map[0].length)).toBe(false);
    }
  });
});
