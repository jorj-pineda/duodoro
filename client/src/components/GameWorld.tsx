"use client";
import { useRef, type ReactNode } from "react";
import { motion, AnimatePresence, useTransform, type MotionValue } from "framer-motion";
import { PixelReaction } from "./PixelReactions";
import type { RoomReaction } from "@/lib/sessionTypes";
import PixelCharacter from "./PixelCharacter";
import CompanionInteraction from "./CompanionInteraction";
import PetCharacter from "./PetCharacter";
import { getWorld, type WorldId, type AvatarConfig } from "@/lib/avatarData";
import type { PetType } from "@/lib/types";
import { PET_STAGE_SIZE } from "@/lib/petMaps";
import type { PetStage } from "@/lib/petLevel";
import type { PetAccessory } from "@/lib/petAccessories";
import {
  useCharacterPosition,
  useSceneBox,
} from "@/hooks/useCharacterPosition";
import PixelSprite from "./PixelSprite";
import {
  HEART,
  HEART_PALETTE,
  SPARKLE,
  SPARKLE_PALETTE,
  SPARKLE_BLUE_PALETTE,
  CONTROLLER,
  CONTROLLER_PALETTE,
} from "@/lib/uiSprites";
import { WorldDecor, CUP } from "./WorldDecorations";
import { CUP_PALETTE } from "@/lib/palette";
import ContactShadow from "./ContactShadow";
import type { PixelMap, PixelPalette } from "./PixelSprite";
import { GROUND, artPxFor } from "@/lib/scene";
import ScenePixel, { useArtPx } from "./SceneScale";
import { CHAR_W, CHAR_H } from "@/lib/characterMaps";
import type { Conditions } from "@/lib/atmosphere";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import WeatherLayer from "./WeatherLayer";
import SkyLayer from "./SkyLayer";
import CompanionPlayBall from "./CompanionPlay";
import { useCompanionPlay } from "@/hooks/useCompanionPlay";

export type GamePhase =
  | "waiting"
  | "focus"
  | "celebration"
  | "break"
  | "returning"
  | "ready";

interface PlayerInfo {
  id: string;
  avatar: AvatarConfig;
}

interface Props {
  worldId: WorldId;
  phase: GamePhase;
  /** 0–1: how far toward center the characters have walked */
  //random placement for test
  focusProgress: number;
  /** 0–1: how far through the returning animation (1 = back at start) */
  returningProgress: number;
  me: PlayerInfo;
  partner: PlayerInfo | null;
  myPet?: PetType | null;
  partnerPet?: PetType | null;
  myCompanionReaction?: RoomReaction;
  partnerCompanionReaction?: RoomReaction;
  onPetCompanion?: () => Promise<string | null>;
  canPetCompanion?: boolean;
  myPetName?: string | null;
  partnerPetName?: string | null;
  myPetStage?: PetStage | null;
  partnerPetStage?: PetStage | null;
  myPetAccessory?: PetAccessory | null;
  partnerPetAccessory?: PetAccessory | null;
  myReaction?: RoomReaction;
  partnerReaction?: RoomReaction;
  myIntention?: string;
  partnerIntention?: string;
  myName?: string;
  partnerName?: string;
  /** Partner's socket dropped; server is holding their spot */
  partnerDisconnected?: boolean;
  /** Weather and light for the room. Omitted, the scene is clear. */
  conditions?: Conditions;
  /** Quiet focus holds the weather still and the sky's moments away while focusing. */
  quietFocus?: boolean;
  /** This viewer's socket is live; companions only play in a connected room. */
  connected?: boolean;
}

/** The resting phases, when the pair's companions can play together. */
const PLAY_PHASES: ReadonlySet<GamePhase> = new Set(["waiting", "ready", "break"]);

// Confetti, at two sizes for depth. `near`/`far` rather than 3 and 2 so the
// burst tracks the scene's pixel: on a phone a literal 3 would put particles
// *above* the characters' own density, which reads as debris from a different
// drawing. Desktop is unchanged — near is 3 and far is 2, exactly as drawn.
const CELEBRATION_SPRITES = [
  { map: HEART, palette: HEART_PALETTE, depth: "near" },
  { map: SPARKLE, palette: SPARKLE_PALETTE, depth: "near" },
  { map: HEART, palette: HEART_PALETTE, depth: "far" },
  { map: SPARKLE, palette: SPARKLE_BLUE_PALETTE, depth: "near" },
  { map: HEART, palette: HEART_PALETTE, depth: "near" },
  { map: SPARKLE, palette: SPARKLE_PALETTE, depth: "far" },
] as const;

function IntentionLabel({ text, name, offset, sceneWidth, bodyWidth, partner = false }: {
  text: string; name: string; offset: MotionValue<number>; sceneWidth: number; bodyWidth: number; partner?: boolean;
}) {
  const width = Math.min(120, Math.max(0, (sceneWidth - 32) / 2));
  // Follow the standing wrapper while keeping captions inside the viewport
  // and on separate halves when the pair approach one another.
  const left = useTransform(offset, (x) => {
    const wrapperLeft = partner ? sceneWidth - bodyWidth + x : x;
    const preferred = wrapperLeft + (bodyWidth - width) / 2;
    const min = partner ? sceneWidth / 2 + 8 : 8;
    const max = partner ? sceneWidth - 8 - width : sceneWidth / 2 - 8 - width;
    return Math.round(Math.max(min, Math.min(max, preferred)) - wrapperLeft);
  });
  return <motion.div aria-label={`${name} focus intention: ${text}`} title={text} style={{ left, width }}
    className="absolute top-[calc(100%+1.5rem)] truncate rounded bg-black/75 px-1 py-0.5 text-center text-[10px] font-mono text-white">{text}</motion.div>;
}

function CelebrationOverlay() {
  const artPx = useArtPx();
  // Never below 1: a zero-scale sprite renders a 0x0 box, which is not a
  // smaller particle, it is a missing one.
  const far = Math.max(1, artPx - 1);
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {CELEBRATION_SPRITES.map((s, i) => (
        <motion.div
          key={i}
          className="absolute"
          initial={{ y: 60, x: `${15 + i * 14}%`, opacity: 0 }}
          animate={{ y: -40, opacity: [0, 1, 1, 0] }}
          transition={{
            duration: 1.8,
            delay: i * 0.25,
            repeat: Infinity,
            repeatDelay: 1,
          }}
        >
          <PixelSprite
            map={s.map}
            palette={s.palette}
            scale={s.depth === "near" ? artPx : far}
          />
        </motion.div>
      ))}
    </div>
  );
}

/** What the pair do on their break. A game controller in a coffee shop was
 *  always a bit odd; indoors worlds get something that belongs in the room. */
const BREAK_PROP: Record<
  WorldId,
  { map: PixelMap; palette: PixelPalette }
> = {
  forest: { map: CONTROLLER, palette: CONTROLLER_PALETTE },
  space: { map: CONTROLLER, palette: CONTROLLER_PALETTE },
  beach: { map: CONTROLLER, palette: CONTROLLER_PALETTE },
  city: { map: CONTROLLER, palette: CONTROLLER_PALETTE },
  mountain: { map: CONTROLLER, palette: CONTROLLER_PALETTE },
  library: { map: CUP, palette: CUP_PALETTE },
  cafe: { map: CUP, palette: CUP_PALETTE },
  grocery: { map: CUP, palette: CUP_PALETTE },
};

/**
 * A sprite standing on the ground plane, with the shadow that says so.
 *
 * `Grounded` has done this for the scenery since the backgrounds landed, so
 * every tree meets the ground and both people floated above it. The wrapper has
 * to be shrink-wrapped to the sprite: the shadow centres on it, and a span that
 * stretched would centre the shadow on the row instead of on the character.
 */
function Standing({
  shadow,
  children,
  label,
}: {
  shadow: number;
  children: ReactNode;
  label?: string;
}) {
  return (
    <span className="relative inline-block" role={label ? "img" : undefined} aria-label={label}>
      {children}
      <ContactShadow width={shadow} />
    </span>
  );
}

// Footprints, in art pixels. Deliberately narrower than the sprite's bounding
// box — the avatar is 16 cells wide and the pets 9, but a shadow is cast by
// what touches the ground, so it tracks the feet rather than the shoulders.
const CHARACTER_SHADOW = 10;

/** Footprints track the feet, not the bounding box, and the box grows. */
function petShadow(stage: PetStage | null | undefined): number {
  if (stage === "young") return 4;
  if (stage === "full") return 8;
  return 6;
}

function BreakOverlay({ worldId }: { worldId: WorldId }) {
  const prop = BREAK_PROP[worldId] ?? BREAK_PROP.forest;
  // One step above the scene's pixel, and that is now a decision rather than
  // debt. The relationship predates the responsive pixel — a hardcoded scale={4}
  // against a scene at 3 — and nothing caught it because the scene's density
  // tests only looked at the character and pet maps.
  //
  // Both ways to remove the mismatch were reviewed on 2026-09-14 and rejected:
  // dropping the prop to `artPx` shrinks an approved desktop visual by 25%, and
  // redrawing the maps at more cells (16x8 controller, 11x7 cup, same on-screen
  // size at `artPx`) came out visibly worse than the current art. The overlay is
  // a centred focal prop on a break screen, not part of the world, so the extra
  // resolution is not competing with anything the eye is comparing it against —
  // unlike the nineteen scenery sprites, where two densities in one frame was
  // the whole defect. Keeping the look wins over the purity of one grid.
  //
  // What is pinned instead is that it *tracks* the scene rather than sitting on
  // a literal, so a future change to the art pixel carries this with it.
  // `GameWorld.test.tsx` asserts both stops. See ROADMAP item 13.
  const artPx = useArtPx() + 1;
  return (
    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
      {/* .pixel-shuffle, not a rotation: the controller used to swing ±10°,
          which resampled every edge of the sprite for the whole break. */}
      <div className="mt-4 pixel-shuffle">
        <PixelSprite map={prop.map} palette={prop.palette} scale={artPx} />
      </div>
    </div>
  );
}

export default function GameWorld({
  worldId,
  phase,
  focusProgress,
  returningProgress,
  me,
  partner,
  myPet,
  partnerPet,
  myCompanionReaction,
  partnerCompanionReaction,
  onPetCompanion,
  canPetCompanion,
  myPetName,
  partnerPetName,
  myPetStage,
  partnerPetStage,
  myPetAccessory,
  partnerPetAccessory,
  myReaction,
  partnerReaction,
  myIntention,
  partnerIntention,
  myName,
  partnerName,
  partnerDisconnected,
  conditions,
  quietFocus = false,
  connected = false,
}: Props) {
  const world = getWorld(worldId);
  const reducedMotion = useMotionPreference();
  const still = reducedMotion || (quietFocus && phase === "focus");
  // Characters are placed in whole pixels off the scene's own width, so the
  // scene has to be measured. GameWorld only ever mounts client-side (DuoTimer
  // starts on the loading screen), so the layout effect inside runs before the
  // first paint of this component and there is no unmeasured frame.
  const sceneRef = useRef<HTMLDivElement>(null);
  const { width: sceneWidth, height: sceneHeight } = useSceneBox(sceneRef);
  // One art pixel for everything in this scene, small screens included. The
  // provider below is what stops a sprite deeper in the tree drawing at the
  // other stop; nothing in here reads ART_PX directly any more.
  const artPx = artPxFor(sceneWidth, sceneHeight);
  const { myX, partnerX, myAnim, partnerAnim } = useCharacterPosition(
    phase,
    focusProgress,
    returningProgress,
    sceneWidth,
  );

  // The outer pet slots shift each avatar inward, independently of its walk.
  const gap = useTransform(() => sceneWidth + partnerX.get() - myX.get() - CHAR_W * artPx
    - (myPet ? PET_STAGE_SIZE[myPetStage ?? "grown"].w * artPx + 4 : 0)
    - (partnerPet ? PET_STAGE_SIZE[partnerPetStage ?? "grown"].w * artPx + 4 : 0));
  const reverseGap = useTransform(gap, value => -value);

  // Any reaction interrupts a game; it resumes at the next scheduled one.
  const play = useCompanionPlay(me.id, partner?.id ?? null,
    connected && !partnerDisconnected && Boolean(myPet && partnerPet) && PLAY_PHASES.has(phase)
      && !myCompanionReaction && !partnerCompanionReaction && !myReaction && !partnerReaction,
    `${phase}:${myPet}:${myPetStage}:${partnerPet}:${partnerPetStage}`);

  return (
    <ScenePixel value={artPx}>
    <div ref={sceneRef} className="relative w-full h-full">
      {/* Sky */}
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ background: world.skyGradient }}
      >
        {conditions && <SkyLayer worldId={worldId} exposure={conditions.sky} sceneWidth={sceneWidth} sceneHeight={sceneHeight} still={still} />}
        <WorldDecor worldId={worldId} sceneWidth={sceneWidth} sceneHeight={sceneHeight} night={conditions?.phase === "night" && conditions.sky === "open"} />
      </div>

      {/* Ground */}
      <div
        className="absolute bottom-0 left-0 right-0"
        style={{
          height: GROUND,
          backgroundColor: world.groundColor,
        }}
      >
        {/* Ground texture strip */}
        <div
          className="absolute top-0 left-0 right-0 h-2"
          style={{ backgroundColor: world.groundPatternColor }}
        />
        {/* Ground dots / texture */}
        {worldId === "beach" && (
          <div className="absolute inset-0 opacity-40" style={{
            backgroundImage: `linear-gradient(90deg, ${world.groundPatternColor} 3%, transparent 3%), linear-gradient(90deg, transparent 70%, ${world.groundPatternColor} 70% 77%, transparent 77%)`,
            backgroundSize: "96px 3px, 156px 3px",
            backgroundPosition: "0 60%, 0 76%",
            backgroundRepeat: "repeat-x",
          }} />
        )}
        {worldId === "forest" && (
          <div
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage: `radial-gradient(circle, ${world.groundPatternColor} 1px, transparent 1px)`,
              backgroundSize: "18px 14px",
            }}
          />
        )}
        {worldId === "space" && (
          /* Regolith, not a grid: scattered dust rather than scan lines. */
          <div
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage: `radial-gradient(circle, ${world.groundPatternColor} 1px, transparent 1px)`,
              backgroundSize: "9px 7px",
            }}
          />
        )}
        {worldId === "city" && (
          <div
            className="absolute inset-0 opacity-15"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, ${world.groundPatternColor} 0px, ${world.groundPatternColor} 2px, transparent 2px, transparent 20px)`,
            }}
          />
        )}
        {worldId === "mountain" && (
          /* Rock showing through snow. */
          <div
            className="absolute inset-0 opacity-30"
            style={{
              backgroundImage: `radial-gradient(circle, ${world.groundPatternColor} 1px, transparent 1px)`,
              backgroundSize: "16px 12px",
            }}
          />
        )}
        {worldId === "library" && (
          <div
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, ${world.groundPatternColor} 0px, ${world.groundPatternColor} 3px, transparent 3px, transparent 18px)`,
            }}
          />
        )}
        {worldId === "grocery" && (
          /* Vinyl tile, which is the one floor everybody recognises. */
          <div
            className="absolute inset-0 opacity-45"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, ${world.groundPatternColor} 0 1px, transparent 1px 24px), repeating-linear-gradient(0deg, ${world.groundPatternColor} 0 1px, transparent 1px 18px)`,
            }}
          />
        )}
      </div>

      {conditions && (
        <WeatherLayer worldId={worldId} conditions={conditions} sceneWidth={sceneWidth} sceneHeight={sceneHeight} still={still} />
      )}

      {/* Meeting heart marker */}
      <div className="absolute bottom-[17%] left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none">
        <motion.div
          animate={{
            opacity: phase === "focus" ? 0.4 : 0.9,
          }}
          transition={{
            duration: 0.8,
            repeat: phase === "celebration" ? Infinity : 0,
          }}
        >
          <PixelSprite map={HEART} palette={HEART_PALETTE} scale={artPx} />
        </motion.div>
        <div className="w-0.5 h-8 bg-white/20 mt-1" />
      </div>

      {/* Me (left side, walks right) */}
      {/* The name tag is out of flow on purpose: as an ordinary child it was
          the wrapper's bottom edge, so anchoring the wrapper to the ground put
          the label on the ground and held the character a label's height above
          it. That is what the `- 4px` was nudging at. */}
      <motion.div
        className="absolute z-20"
        style={{ bottom: GROUND, left: 0, x: myX }}
      >
        {myReaction && <PixelReaction key={myReaction.id} reaction={myReaction.reaction} side="right" distance={partner ? gap : undefined} height={sceneHeight} name={myName ?? "You"} />}
        <div className="flex items-end gap-1">
          {myPet && (
            <Standing shadow={petShadow(myPetStage)}>
              <CompanionInteraction key={myPet} name={myPetName ?? "Your companion"} label={`${myPetName ?? "Your companion"}, your ${myPet} companion`} reaction={myCompanionReaction} onPet={onPetCompanion} connected={canPetCompanion} still={still}>
              <PetCharacter
                accessory={myPetAccessory}
                type={myPet}
                stage={myPetStage}
                anim={myCompanionReaction || play?.hopper === "me" ? "jump" : myAnim}
                idleMoments={phase === "waiting" || phase === "ready" || phase === "break"}
                facing="right"
                size={artPx}
              />
              </CompanionInteraction>
            </Standing>
          )}
          <Standing shadow={CHARACTER_SHADOW}>
            <PixelCharacter
              {...me.avatar}
              anim={myAnim}
              facing="right"
              size={artPx}
            />
          </Standing>
        </div>
        <div className="absolute top-full inset-x-0 mt-1 text-[10px] text-center font-bold text-white bg-black/50 rounded px-1 font-mono truncate max-w-[80px]">
          {myName ?? "YOU"}
        </div>
        {myIntention && <IntentionLabel text={myIntention} name="Your" offset={myX} sceneWidth={sceneWidth}
          bodyWidth={CHAR_W * artPx + (myPet ? PET_STAGE_SIZE[myPetStage ?? "grown"].w * artPx + 4 : 0)} />}
      </motion.div>

      {/* Partner (right side, walks left) */}
      {partner && (
        <motion.div
          key={partner.id}
          className="absolute z-20"
          style={{ bottom: GROUND, right: 0, x: partnerX }}
        >
          {partnerReaction && <PixelReaction key={partnerReaction.id} reaction={partnerReaction.reaction} side="left" distance={reverseGap} height={sceneHeight} name={partnerName ?? "Partner"} />}
          <div
            className={`flex items-end gap-1 transition-opacity duration-500 ${
              partnerDisconnected ? "opacity-40" : ""
            }`}
          >
            <Standing shadow={CHARACTER_SHADOW}>
              <PixelCharacter
                {...partner.avatar}
                anim={partnerDisconnected ? "idle" : partnerAnim}
                facing="left"
                size={artPx}
              />
            </Standing>
            {partnerPet && (
              <Standing shadow={petShadow(partnerPetStage)}>
                <CompanionInteraction name={partnerPetName ?? "Companion"} label={`${partnerPetName ?? "Companion"}, ${partnerName ?? "Partner"}’s ${partnerPet} companion`} reaction={partnerCompanionReaction} still={still}>
                <PetCharacter
                  accessory={partnerPetAccessory}
                  type={partnerPet}
                  stage={partnerPetStage}
                  anim={partnerDisconnected ? "idle" : partnerCompanionReaction || play?.hopper === "partner" ? "jump" : partnerAnim}
                  idleMoments={!partnerDisconnected && (phase === "waiting" || phase === "ready" || phase === "break")}
                  facing="left"
                  size={artPx}
                />
                </CompanionInteraction>
              </Standing>
            )}
          </div>
          <div className="absolute top-full inset-x-0 mt-1 text-[10px] text-center font-bold text-white bg-black/50 rounded px-1 font-mono truncate max-w-[80px]">
            {partnerDisconnected ? (
              <span className="animate-pulse">RECONNECTING…</span>
            ) : (
              (partnerName ?? "THEM")
            )}
          </div>
          {partnerIntention && <IntentionLabel text={partnerIntention} name={partnerName ?? "Partner"} offset={partnerX} sceneWidth={sceneWidth} partner
            bodyWidth={CHAR_W * artPx + (partnerPet ? PET_STAGE_SIZE[partnerPetStage ?? "grown"].w * artPx + 4 : 0)} />}
        </motion.div>
      )}

      {play && myPet && partnerPet && <CompanionPlayBall play={play} myX={myX} partnerX={partnerX} sceneWidth={sceneWidth}
        myPet={myPet} partnerPet={partnerPet} myPetAccessory={myPetAccessory} partnerPetAccessory={partnerPetAccessory}
        sceneHeight={sceneHeight} myPetStage={myPetStage} partnerPetStage={partnerPetStage} />}

      {/* Phase overlays */}
      <AnimatePresence>
        {phase === "celebration" && (
          <motion.div
            key="celebration"
            className="absolute inset-0 pointer-events-none"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <CelebrationOverlay />
          </motion.div>
        )}
        {phase === "break" && (
          <motion.div
            key="break"
            className="absolute inset-0 pointer-events-none"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <BreakOverlay worldId={worldId} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Waiting state — partner slot empty */}
      {!partner && (phase === "waiting" || phase === "ready") && (
        <div
          className="absolute right-4 z-10 flex flex-col items-center"
          style={{ bottom: GROUND }}
        >
          <div
            className="rounded-md border-2 border-dashed border-white/80 bg-black/30 flex items-center justify-center font-display text-white text-xl leading-none"
            style={{ width: CHAR_W * artPx, height: CHAR_H * artPx }}
          >
            ?
          </div>
          <div className="absolute top-full mt-1 rounded bg-black/60 px-1.5 text-[10px] font-mono text-white">
            WAITING
          </div>
        </div>
      )}
    </div>
    </ScenePixel>
  );
}
