"use client";
import { useRef, useState } from "react";
import { PET_ACCESSORIES, PET_ACCESSORY_ART, earnedPetAccessories, type PetAccessory } from "@/lib/petAccessories";
import { PET_ACCESSORY_PALETTE } from "@/lib/palette";
import PixelSprite from "./PixelSprite";
import { CloseIcon, LockIcon } from "./Icons";

const milestone = (seconds: number) => (seconds < 3600 ? `${seconds / 60} min` : `${seconds / 3600} h`);

/** Shows what the server says is worn; locked items stay focusable and explain their milestone. */
export default function PetAccessoryPicker({ worn, focusSeconds, onSelect }: {
  worn: PetAccessory | null;
  focusSeconds: number | null;
  onSelect: (accessory: PetAccessory | null) => Promise<string | null>;
}) {
  const earned = earnedPetAccessories(focusSeconds);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  async function choose(accessory: PetAccessory | null) {
    if (busy.current || accessory === worn) return;
    busy.current = true; setSaving(true); setStatus(null);
    try { setStatus(await onSelect(accessory)); }
    catch { setStatus("Couldn't change the accessory. Try again."); }
    finally { busy.current = false; setSaving(false); }
  }
  const button = "relative w-11 h-11 rounded-lg border flex items-center justify-center transition-all";
  const look = (pressed: boolean) => (pressed ? "border-accent bg-accent/15 text-ink" : "border-line bg-surface text-faint hover:border-faint");
  return (
    <div role="group" aria-label="Companion accessory" aria-busy={saving} className="mt-1 flex items-center gap-2 flex-wrap justify-center">
      <span aria-hidden="true" className="text-faint text-xs font-medium uppercase tracking-wide">Wear:</span>
      <button className={`${button} ${look(worn === null)}`} title="No accessory" aria-label="No accessory" aria-pressed={worn === null} onClick={() => void choose(null)}>
        <CloseIcon className="w-3.5 h-3.5" />
      </button>
      {PET_ACCESSORIES.map(({ id, label, unlockSeconds }) => {
        const unlocked = worn === id || Boolean(earned?.includes(id));
        const name = unlocked ? label : `${label}, unlocks at ${milestone(unlockSeconds)} saved focus`;
        return (
          <button key={id} className={`${button} ${look(worn === id)} ${unlocked ? "" : "opacity-80"}`} title={name} aria-label={name}
            aria-pressed={worn === id} aria-disabled={unlocked ? undefined : true}
            onClick={() => unlocked ? void choose(id) : setStatus(earned
              ? `${label} unlocks at ${milestone(unlockSeconds)} of saved solo or duo focus.`
              : "Saved focus is unavailable right now, so new accessories stay locked.")}>
            <PixelSprite map={PET_ACCESSORY_ART[id].full} palette={PET_ACCESSORY_PALETTE} scale={3} />
            {!unlocked && (
              <span className="absolute bottom-0 right-0 rounded-tl bg-surface p-0.5 text-ink">
                <LockIcon className="w-3.5 h-3.5" />
              </span>
            )}
          </button>
        );
      })}
      <p role="status" className="w-full max-w-[16rem] text-center text-[11px] text-muted empty:hidden">{status}</p>
    </div>
  );
}
