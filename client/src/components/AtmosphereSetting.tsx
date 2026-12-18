"use client";

import { useState } from "react";
import RoomChoice from "./RoomChoice";
import { useSound } from "@/hooks/useSound";
import { useAmbientSupported, useAtmospherePref } from "@/hooks/useAtmosphere";
import { WEATHER_LABEL, type Setting, type Weather } from "@/lib/atmosphere";
import { unlockAmbient } from "@/lib/sounds";

/** Two device-local switches: the weather you see, and the world you hear. */
export default function AtmosphereSetting({ weather, setting }: { weather: Weather; setting: Setting }) {
  const [weatherOn, setWeatherOn] = useAtmospherePref("weather");
  const [ambientOn, setAmbientOn] = useAtmospherePref("ambient");
  const supported = useAmbientSupported();
  const { muted } = useSound();
  const [temporary, setTemporary] = useState(false);
  const now = weather === "clear" ? null : setting === "indoors" ? `${WEATHER_LABEL[weather]} outside` : WEATHER_LABEL[weather];
  return (
    <RoomChoice>
      <div className="flex flex-wrap items-center justify-center gap-x-4">
        <label className="flex items-center gap-2 min-h-11 cursor-pointer text-xs font-semibold text-muted">
          <input aria-describedby="atmosphere-help" aria-label={weatherOn && now ? `Weather, ${now}` : "Weather"} type="checkbox" checked={weatherOn}
            onChange={event => setTemporary(!setWeatherOn(event.target.checked))} className="h-4 w-4 accent-accent" />
          Weather{weatherOn && now && <span className="font-normal text-faint">· {now}</span>}
        </label>
        <label className={`flex items-center gap-2 min-h-11 text-xs font-semibold text-muted ${supported ? "cursor-pointer" : "opacity-60"}`}>
          <input aria-describedby={supported ? "atmosphere-help" : undefined} type="checkbox" checked={supported && ambientOn} disabled={!supported}
            onChange={event => {
              if (event.target.checked) unlockAmbient();
              setTemporary(!setAmbientOn(event.target.checked));
            }} className="h-4 w-4 accent-accent" />
          Ambient sound
        </label>
      </div>
      <p id="atmosphere-help" role="tooltip" className="room-help">Weather and the time of day are the same for both of you; with weather off, the room keeps its usual light. Ambient sound is quiet rain, waves or wind made on this device. Both choices are only for this device.</p>
      {!supported && <p className="text-center text-xs text-faint">This browser can&apos;t play ambient sound.</p>}
      {supported && ambientOn && muted && <p role="status" className="text-center text-xs text-muted">Sounds are muted. Unmute to hear the ambience.</p>}
      {temporary && <p role="status" className="text-center text-xs text-muted mt-1">Browser storage is unavailable, so this applies until you reload.</p>}
    </RoomChoice>
  );
}
