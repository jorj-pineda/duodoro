"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { animate, motion, useMotionValue, useTransform, type MotionValue } from "framer-motion";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { CHAR_W } from "@/lib/characterMaps";
import PixelSprite from "./PixelSprite";
import { useArtPx } from "./SceneScale";
import { HEART, HEART_PALETTE, SPARKLE_PALETTE } from "@/lib/uiSprites";
import { INK, WAVE_PALETTE } from "@/lib/palette";
import type { ReactionType } from "@/lib/sessionTypes";

export const WAVE = [".H.H.H..", ".H.H.HH.", ".H.H.HH.", ".HHHHHH.", "HHHHHHH.", ".HHHHHh.", "..HHHh..", "..hhh..."] as const;
export const CHEER = ["..S.......S..", ".SSS.....SSS.", "..S...S...S..", ".....SsS.....", "....SsssS....", ".....SsS.....", "......S......"] as const;
export const REACTION_ART = {
  heart: { map: HEART, palette: HEART_PALETTE },
  cheer: { map: CHEER, palette: SPARKLE_PALETTE },
  wave: { map: WAVE, palette: WAVE_PALETTE },
};
const labels = { heart: "Heart", cheer: "Cheer", wave: "Wave" };

export function PixelReaction({ reaction, name, side, distance, height = 0 }: {
  reaction: ReactionType;
  name: string;
  side?: "left" | "right";
  distance?: MotionValue<number>;
  height?: number;
}) {
  const artPx = useArtPx();
  const art = REACTION_ART[reaction];
  const reduced = useMotionPreference();
  const flying = !!distance && reaction !== "wave" && !reduced;
  const progress = useMotionValue(0);
  const stacked = useMotionValue(false);
  useEffect(() => {
    if (!flying) return;
    // The stacked HUD reserves 128px (96px on phones) for the avatar and reaction.
    const layout = window.matchMedia("(max-width: 1049px), (max-height: 520px)");
    const update = () => stacked.set(layout.matches);
    update();
    layout.addEventListener("change", update);
    const flight = animate(progress, 1, { duration: 1.6, ease: "linear" });
    return () => {
      layout.removeEventListener("change", update);
      flight.stop();
    };
  }, [flying, progress, stacked]);

  // The sender's wrapper is moving too. Track the live gap until the reaction expires.
  const x = useTransform(() => Math.round((distance?.get() ?? 0) * progress.get()));
  const y = useTransform(() => {
    const t = progress.get();
    const peak = Math.min(stacked.get() ? 14 : height * 0.32, 48 + Math.abs(distance?.get() ?? 0) * 0.2);
    return -Math.round(4 * peak * t * (1 - t));
  });
  const inset = Math.round((CHAR_W - art.map[0].length - 2) * artPx / 2);
  return (
    <motion.div role="img" aria-label={`${name} sent a ${reaction} reaction`}
      className="absolute bottom-full mb-2 pointer-events-none"
      style={{ [side ?? "left"]: side ? inset : 0, x: flying ? x : 0, y: flying ? y : 0 }}>
      <div className={`pixel-reaction pixel-reaction-${reaction}`}
        style={{ "--reaction-px": `${artPx}px`, animationName: flying ? "none" : undefined } as CSSProperties}>
        <PixelSprite map={art.map} palette={art.palette} scale={artPx} outline={INK} />
      </div>
    </motion.div>
  );
}

export function ReactionControls({ connected, onSend }: {
  connected: boolean; onSend: (reaction: ReactionType) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  async function send(reaction: ReactionType) {
    if (busyRef.current || !connected) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const error = await onSend(reaction);
      if (!mounted.current) return;
      setMessage(error ?? `${labels[reaction]} sent`);
      if (error) { busyRef.current = false; setBusy(false); return; }
      timer.current = setTimeout(() => { busyRef.current = false; setBusy(false); setMessage(null); }, 3000);
    } catch {
      if (!mounted.current) return;
      setMessage("Couldn't send your reaction. Try again.");
      busyRef.current = false;
      setBusy(false);
    }
  }
  return <div role="group" aria-label="Pixel reactions" className="text-center">
    <div className="flex justify-center gap-2">
      {(Object.keys(REACTION_ART) as ReactionType[]).map((reaction) => <button key={reaction} aria-label={`Send ${reaction}`} title={labels[reaction]}
        disabled={!connected || busy} onClick={() => void send(reaction)}
        className="min-w-11 min-h-11 rounded-lg border border-line bg-raise px-2 flex items-center justify-center disabled:opacity-50 hover:border-accent focus-visible:outline-accent">
        <span aria-hidden="true"><PixelSprite {...REACTION_ART[reaction]} scale={2} outline={INK} /></span>
      </button>)}
    </div>
    <p role="status" className="min-h-4 mt-1 text-[11px] text-muted">{message ?? (connected ? "" : "Reconnect to send reactions")}</p>
  </div>;
}
