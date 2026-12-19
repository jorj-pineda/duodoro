"use client";
import { motion, useAnimationFrame, useMotionValue, type MotionValue } from "framer-motion";
import PixelSprite from "./PixelSprite";
import { useArtPx } from "./SceneScale";
import { GROUND } from "@/lib/scene";
import { CHAR_H } from "@/lib/characterMaps";
import type { PetType } from "@/lib/types";
import type { PetAccessory } from "@/lib/petAccessories";
import type { PetStage } from "@/lib/petLevel";
import { HEART_PALETTE, WHITE, shade } from "@/lib/palette";
import { ballAt, ballPosition, playSize } from "@/lib/companionPlay";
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
export default function CompanionPlayBall({ play, myX, partnerX, sceneWidth, sceneHeight, myPet, partnerPet, myPetAccessory, partnerPetAccessory, myPetStage, partnerPetStage }: {
  play: CompanionPlay;
  myX: MotionValue<number>;
  partnerX: MotionValue<number>;
  sceneWidth: number;
  sceneHeight: number;
  myPet: PetType;
  partnerPet: PetType;
  myPetAccessory?: PetAccessory | null;
  partnerPetAccessory?: PetAccessory | null;
  myPetStage?: PetStage | null;
  partnerPetStage?: PetStage | null;
}) {
  const artPx = useArtPx();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const opacity = useMotionValue(0);

  const mine = playSize(myPet, myPetStage ?? "grown", myPetAccessory);
  const theirs = playSize(partnerPet, partnerPetStage ?? "grown", partnerPetAccessory);

  useAnimationFrame(() => {
    const flight = ballAt(Date.now() - play.startsAt);
    if (!flight) { opacity.set(0); return; }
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
