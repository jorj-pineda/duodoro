"use client";
import { memo, useRef } from "react";
import { useSceneBox } from "@/hooks/useCharacterPosition";
import { getWorld, type AvatarConfig, type WorldId } from "@/lib/avatarData";
import { ART_PX, ART_PX_COMPACT, GROUND } from "@/lib/scene";
import ContactShadow from "./ContactShadow";
import PixelCharacter from "./PixelCharacter";
import ScenePixel from "./SceneScale";
import { WorldDecor } from "./WorldDecorations";

// The clock and text fields update independently of the scenery.
export default memo(function WorldPortrait({ worldId, avatar }: {
  worldId: WorldId;
  avatar?: AvatarConfig | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useSceneBox(ref);
  const pixel = width > 0 && width < 400 ? ART_PX_COMPACT : ART_PX;
  const world = getWorld(worldId);
  return (
    <ScenePixel value={pixel}>
      <div ref={ref} data-world={worldId} aria-hidden="true" className="pointer-events-none relative isolate h-full overflow-hidden" style={{ background: world.skyGradient }}>
        <div className="absolute inset-0 isolate">
          <WorldDecor worldId={worldId} sceneWidth={width} sceneHeight={height} />
          <div className="absolute inset-x-0 bottom-0 border-t-4" style={{
            height: GROUND, background: world.groundColor, borderColor: world.groundPatternColor,
          }} />
        </div>
        {avatar && (
          <div className="absolute inset-x-0 flex justify-center" style={{ bottom: GROUND }}>
            <ContactShadow width={12} />
            <PixelCharacter {...avatar} anim="idle" size={pixel} />
          </div>
        )}
      </div>
    </ScenePixel>
  );
});
