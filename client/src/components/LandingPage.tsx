"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { animate, m, useMotionValue, useTransform } from "framer-motion";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { usePageVisible } from "@/hooks/usePageVisible";
import { useSceneBox } from "@/hooks/useCharacterPosition";
import { CHAR_W } from "@/lib/characterMaps";
import ScenePixel from "./SceneScale";
import ContactShadow from "./ContactShadow";
import PixelCharacter from "./PixelCharacter";
import PixelSprite from "./PixelSprite";
import ThemeToggle from "./ThemeToggle";
import { WorldDecor } from "./WorldDecorations";
import { signInWithProvider } from "@/lib/supabase";
import { DEFAULT_AVATAR, WORLDS } from "@/lib/avatarData";
import { HEART, HEART_PALETTE } from "@/lib/uiSprites";
import { ART_PX, ART_PX_COMPACT, GROUND } from "@/lib/scene";

// Two sample characters walking toward each other on the landing page
const LEFT_CHAR = { ...DEFAULT_AVATAR, outfitColor: "#3B5BDB" };
const RIGHT_CHAR = {
  ...DEFAULT_AVATAR,
  hairColor: "#C9428B",
  outfitColor: "#C9428B",
  skinColor: "#F3C08C",
};

function DiscordIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
      <path d="M20.317 4.492c-1.53-.69-3.17-1.2-4.885-1.49a.075.075 0 0 0-.079.036c-.21.369-.444.85-.608 1.23a18.566 18.566 0 0 0-5.487 0 12.36 12.36 0 0 0-.617-1.23A.077.077 0 0 0 8.562 3c-1.714.29-3.354.8-4.885 1.491a.07.07 0 0 0-.032.027C.533 9.093-.32 13.555.099 17.961a.08.08 0 0 0 .031.055 20.03 20.03 0 0 0 5.993 2.98.078.078 0 0 0 .084-.026c.462-.62.874-1.275 1.226-1.963.021-.04.001-.088-.041-.104a13.201 13.201 0 0 1-1.872-.878.075.075 0 0 1-.008-.125c.126-.093.252-.19.372-.287a.075.075 0 0 1 .078-.01c3.927 1.764 8.18 1.764 12.061 0a.075.075 0 0 1 .079.009c.12.098.245.195.372.288a.075.075 0 0 1-.006.125c-.598.344-1.22.635-1.873.877a.075.075 0 0 0-.041.105c.36.687.772 1.341 1.225 1.962a.077.077 0 0 0 .084.028 19.963 19.963 0 0 0 6.002-2.981.076.076 0 0 0 .032-.054c.5-5.094-.838-9.52-3.549-13.442a.06.06 0 0 0-.031-.028zM8.02 15.278c-1.182 0-2.157-1.069-2.157-2.38 0-1.312.956-2.38 2.157-2.38 1.21 0 2.176 1.077 2.157 2.38 0 1.312-.956 2.38-2.157 2.38zm7.975 0c-1.183 0-2.157-1.069-2.157-2.38 0-1.312.955-2.38 2.157-2.38 1.21 0 2.176 1.077 2.157 2.38 0 1.312-.946 2.38-2.157 2.38z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="w-5 h-5">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function Walkers({ width, pixel, reduced }: { width: number; pixel: number; reduced: boolean }) {
  const [arrived, setArrived] = useState(false);
  const progress = useMotionValue(0);
  const distance = Math.max(0, Math.round(width * 0.28) - CHAR_W * pixel);
  const left = useTransform(progress, (p) => -Math.round(distance * (1 - p)));
  const right = useTransform(left, (x) => -x);
  const anim = reduced || arrived ? "idle" : "walk";

  useEffect(() => {
    if (!width) return;
    const walk = animate(progress, 1, {
      duration: reduced ? 0 : 4,
      ease: "linear",
      onComplete: () => setArrived(true),
    });
    return () => walk.stop();
  }, [progress, reduced, width]);

  return (
    <div className="absolute inset-x-0 flex items-center justify-center gap-2" style={{ bottom: GROUND }}>
      <m.div className="relative" style={{ x: left }}>
        <ContactShadow width={12} />
        <PixelCharacter {...LEFT_CHAR} anim={anim} facing="right" size={pixel} />
      </m.div>
      <PixelSprite map={HEART} palette={HEART_PALETTE} scale={pixel} />
      <m.div className="relative" style={{ x: right }}>
        <ContactShadow width={12} />
        <PixelCharacter {...RIGHT_CHAR} anim={anim} facing="left" size={pixel} />
      </m.div>
    </div>
  );
}

function HeroScene() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useMotionPreference();
  const rotating = !paused && !reduced;
  const visible = usePageVisible();
  useEffect(() => {
    if (!rotating || !visible) return;
    const timer = setInterval(() => setIndex(i => (i + 1) % WORLDS.length), 6000);
    return () => clearInterval(timer);
  }, [rotating, visible]);
  const world = WORLDS[index];
  const scene = useRef<HTMLDivElement>(null);
  const { width, height } = useSceneBox(scene);
  const pixel = width > 0 && width < 360 ? ART_PX_COMPACT : ART_PX;

  return (
    <figure className="w-full max-w-[640px] justify-self-center overflow-hidden rounded-xl border-2 border-ink bg-surface shadow-[4px_4px_0_var(--ink)]">
      <ScenePixel value={pixel}>
        <div ref={scene} aria-hidden="true" className="relative isolate aspect-[1.8] overflow-hidden border-b-2 border-ink lg:aspect-[1.55]">
          {/* Keep every scenery layer behind the walking pair, including high-z foreground trees. */}
          <div className="absolute inset-0 isolate" style={{ background: world.skyGradient }}>
            <WorldDecor worldId={world.id} sceneWidth={width} sceneHeight={height} />
            <div className="absolute inset-x-0 bottom-0 border-t-[6px]"
              style={{ height: GROUND, backgroundColor: world.groundColor, borderColor: world.groundPatternColor }} />
          </div>
          <Walkers key={world.id} width={width} pixel={pixel} reduced={reduced} />
        </div>
      </ScenePixel>
      <figcaption className="flex items-center gap-3 px-3 py-1 max-[380px]:gap-0 max-[380px]:px-2 lg:px-5 lg:py-2">
        <span aria-live={rotating ? "off" : "polite"} aria-atomic="true" className="flex flex-1 items-center gap-3">
          <span className="font-mono text-xs text-muted max-[450px]:hidden">
            {String(index + 1).padStart(2, "0")} / {String(WORLDS.length).padStart(2, "0")}
          </span>
          <span className="font-display text-xl">{world.label}</span>
        </span>
        {!reduced && (
          <button aria-label={paused ? "Resume world previews" : "Pause world previews"}
            className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-raise active:bg-line"
            onClick={() => setPaused(value => !value)}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 12 12" fill="currentColor">
              <path d={paused ? "M3 1v10l8-5z" : "M3 2h2v8H3zM7 2h2v8H7z"} />
            </svg>
          </button>
        )}
        {[-1, 1].map((step) => (
          <button key={step} aria-label={step === 1 ? "Next world preview" : "Previous world preview"}
            className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-raise active:bg-line"
            onClick={() => {
              setPaused(true);
              setIndex((i) => (i + step + WORLDS.length) % WORLDS.length);
            }}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 12 12" fill="currentColor"
              className={step === 1 ? "rotate-180" : ""}>
              <path d="M5 1h2v2H5v2h6v2H5v2h2v2H5V9H3V7H1V5h2V3h2z" />
            </svg>
          </button>
        ))}
      </figcaption>
    </figure>
  );
}

export default function LandingPage() {
  const [loading, setLoading] = useState<"google" | "discord" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAuth = async (provider: "google" | "discord") => {
    setLoading(provider);
    setError(null);
    try {
      await signInWithProvider(provider);
    } catch {
      setError("Sign in failed. Please try again.");
      setLoading(null);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1180px] flex-col px-6 text-ink sm:px-10">
      <header className="flex items-center justify-between py-4 lg:py-7">
        <span className="flex items-center gap-2 font-display text-2xl font-semibold">
          <PixelSprite map={HEART} palette={HEART_PALETTE} scale={3} />
          Duodoro
        </span>
        <ThemeToggle className="min-h-11 min-w-11" />
      </header>

      <main className="my-auto grid items-center gap-6 py-5 lg:grid-cols-[2fr_3fr] lg:gap-x-16 lg:gap-y-8 lg:py-12">
        <div className="text-center lg:text-left">
          <h1 className="font-display text-[clamp(2rem,10vw,4.5rem)] font-bold leading-[0.95] tracking-[-0.045em] lg:text-[clamp(4.5rem,7.6vw,6rem)]">
            Focus <span className="text-accent lg:block">together.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-sm text-pretty text-base leading-relaxed text-muted lg:mx-0 lg:mt-6 lg:text-lg">
            Share a Pomodoro timer with a friend. Your characters walk closer as you work and meet in the middle for a break.
          </p>
        </div>

        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <HeroScene />
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-col gap-3 lg:mx-0 lg:max-w-[340px]">
          <button
            onClick={() => handleAuth("google")}
            disabled={loading !== null}
            className="flex items-center justify-center gap-3 w-full bg-surface hover:bg-raise active:scale-[0.98] text-ink font-semibold py-3.5 px-6 rounded-lg border border-ink transition-colors disabled:opacity-60"
          >
            <GoogleIcon />
            {loading === "google" ? "Signing in..." : "Continue with Google"}
          </button>

          <button
            onClick={() => handleAuth("discord")}
            disabled={loading !== null}
            className="flex items-center justify-center gap-3 w-full bg-ink hover:opacity-90 active:scale-[0.98] text-bg font-semibold py-3.5 px-6 rounded-lg transition-colors disabled:opacity-60"
          >
            <DiscordIcon />
            {loading === "discord" ? "Signing in..." : "Continue with Discord"}
          </button>

          {error && (
            <p role="alert" className="text-danger text-sm text-center">{error}</p>
          )}
        </div>
      </main>

      <footer className="py-6 text-center text-xs leading-relaxed text-muted lg:py-8">
        By continuing, you agree to the{" "}
        <Link className="underline hover:text-ink" href="/terms">Terms</Link>{" "}
        and acknowledge the{" "}
        <Link className="underline hover:text-ink" href="/privacy">Privacy Policy</Link>.
        {" "}Marketing email is optional.
      </footer>
    </div>
  );
}
