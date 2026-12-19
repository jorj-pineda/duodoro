"use client";
import { motion, useAnimationFrame, useMotionValue, type MotionValue } from "framer-motion";
import PixelSprite from "./PixelSprite";
import { useArtPx } from "./SceneScale";
import { GROUND } from "@/lib/scene";
import { CHAR_H } from "@/lib/characterMaps";
import { PET_STAGE_SIZE } from "@/lib/petMaps";
import type { PetStage } from "@/lib/petLevel";
import { HEART_PALETTE, WHITE, shade } from "@/lib/palette";
import { ballAt, ballPosition } from "@/lib/companionPlay";
import type { CompanionPlay } from "@/hooks/useCompanionPlay";

const BALL = [
  ".BBB.",
  "BHBBB",
  "BBBBb",
  "BBBbb",
  ".bbb.",
] as const;
const BALL_PALETTE = { B: HEART_PALETTE.H, b: shade(HEART_PALETTE.H, 0.16), H: WHITE };

/**
 * The ball the two companions knock between them, drawn over the scene.
 *
 * GameWorld puts each pet on the outside of its person: yours is the first
 * thing from the left wall, your partner's the last before the right one. The
 * ball rests on a pet's head and arcs high enough to clear both people, landing
 * on the scene's art-pixel grid every frame.
 */
export default function CompanionPlayBall({ play, myX, partnerX, sceneWidth, sceneHeight, myPetStage, partnerPetStage }: {
  play: CompanionPlay;
  myX: MotionValue<number>;
  partnerX: MotionValue<number>;
  sceneWidth: number;
  sceneHeight: number;
  myPetStage?: PetStage | null;
  partnerPetStage?: PetStage | null;
}) {
  const artPx = useArtPx();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const opacity = useMotionValue(0);

  useAnimationFrame(() => {
    const flight = ballAt(Date.now() - play.startsAt);
    if (!flight) { opacity.set(0); return; }
    const mine = PET_STAGE_SIZE[myPetStage ?? "grown"];
    const theirs = PET_STAGE_SIZE[partnerPetStage ?? "grown"];
    const me = { x: myX.get() + (mine.w * artPx) / 2, head: mine.h * artPx };
    const partner = { x: sceneWidth + partnerX.get() - (theirs.w * artPx) / 2, head: theirs.h * artPx };
    const myThrow = (flight.from === "initiator") === (play.initiator === "me");
    const [from, to] = myThrow ? [me, partner] : [partner, me];
    // Over a person's head, and never above the scene's midline where the HUD sits.
    const apex = Math.min((CHAR_H + 12) * artPx, sceneHeight * 0.3);
    const ball = ballPosition(flight, from, to, { artPx, width: BALL[0].length * artPx, apex });
    x.set(ball.x);
    y.set(-ball.lift);
    opacity.set(1);
  });

  return (
    <motion.div aria-hidden="true" data-companion-ball className="pointer-events-none absolute left-0 z-30"
      style={{ bottom: GROUND, x, y, opacity }}>
      <PixelSprite map={BALL} palette={BALL_PALETTE} scale={artPx} />
    </motion.div>
  );
}
