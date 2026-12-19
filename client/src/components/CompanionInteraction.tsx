"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import PixelSprite, { type PixelMap, type PixelPalette } from "./PixelSprite";
import { useArtPx } from "./SceneScale";
import { INK } from "@/lib/palette";
import { PAT_HAND_LIFT, PAT_HAND_PALETTE, PAT_HAND_PRESS, PAT_HEART, PAT_HEART_PALETTE } from "@/lib/petPatSprites";
import type { RoomReaction } from "@/lib/sessionTypes";

// Heights above the pet's top edge, in art pixels. The resting hand's outline
// row overlaps the head; the heart clears the outlined hand by one pixel.
const HAND_REST = -1;
const HAND_HOVER = 2;
const HEART_REST = HAND_REST + PAT_HAND_PRESS.length + 3;

function Above({ cells, className, children }: { cells: number; className: string; children: ReactNode }) {
  const artPx = useArtPx();
  return <span aria-hidden="true" className={`absolute inset-x-0 flex justify-center pointer-events-none ${className}`}
    style={{ bottom: `calc(100% + ${cells * artPx}px)` }}>{children}</span>;
}

export default function CompanionInteraction({ name, label, reaction, onPet, connected = false, still = false, children }: {
  name: string; label: string; reaction?: RoomReaction; onPet?: () => Promise<string | null>; connected?: boolean;
  /** Quiet focus: the pat is shown at rest, like reduced motion. */
  still?: boolean; children: ReactNode;
}) {
  const artPx = useArtPx();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (timeout.current) clearTimeout(timeout.current); }; }, []);
  async function pet() {
    if (!onPet || !connected || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      const failure = await onPet();
      if (!mounted.current) return;
      if (failure) { setError(failure); busyRef.current = false; setBusy(false); }
      else timeout.current = setTimeout(() => { busyRef.current = false; setBusy(false); }, 3000);
    } catch {
      if (mounted.current) { setError("Couldn't pet your companion. Try again."); busyRef.current = false; setBusy(false); }
    }
  }
  const sprite = (map: PixelMap, palette: PixelPalette) => <PixelSprite map={map} palette={palette} scale={artPx} outline={INK} />;
  const ready = !!onPet && connected && !busy && !reaction;
  return <span className={`relative inline-block align-bottom ${reaction ? `companion-pat${still ? " companion-pat-still" : ""}` : ""}`}
    style={{ "--pat-px": `${artPx}px` } as CSSProperties}>
    <span role="img" aria-label={label} className="block">{children}</span>
    {/* Only the server's broadcast draws the pat, so both screens see the same confirmed moment. */}
    {reaction && <span key={reaction.id} role="img" aria-label={`${name} was petted`} className="absolute inset-0 pointer-events-none">
      <Above cells={HAND_REST} className="z-20 pat-hand">
        <span className="grid items-end">
          <span className="pat-hand-lift [grid-area:1/1]">{sprite(PAT_HAND_LIFT, PAT_HAND_PALETTE)}</span>
          <span className="pat-hand-press [grid-area:1/1]">{sprite(PAT_HAND_PRESS, PAT_HAND_PALETTE)}</span>
        </span>
      </Above>
      <Above cells={HEART_REST} className="z-20 pat-heart">{sprite(PAT_HEART, PAT_HEART_PALETTE)}</Above>
    </span>}
    {onPet && <button type="button" aria-label={`Pet ${name}`} title={connected ? `Pet ${name}` : "Reconnect to pet your companion"}
      disabled={!connected || busy} onClick={() => void pet()}
      // Anchored to the pet's right edge so a 44px box on a small pet grows away from the avatar beside it.
      className="peer absolute bottom-0 right-0 w-full h-full min-w-11 min-h-11 z-30 cursor-pointer disabled:cursor-default rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />}
    {ready && <span className="hidden peer-hover:block peer-focus-visible:block"><Above cells={HAND_HOVER} className="z-20">{sprite(PAT_HAND_LIFT, PAT_HAND_PALETTE)}</Above></span>}
    {error && <span role="alert" className="absolute bottom-full left-0 min-w-32 bg-surface text-danger text-xs p-1 border border-line">{error}</span>}
  </span>;
}
