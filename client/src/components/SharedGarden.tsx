import { GARDEN_PALETTE } from "@/lib/palette";
import { gardenAt } from "@/lib/sharedGarden";
import PixelSprite from "./PixelSprite";

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function sentenceList(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The garden two partners grow with their completed, saved duo rounds. */
export default function SharedGarden({ rounds, partnerName }: { rounds: number; partnerName: string }) {
  const { map, reached, next, roundsToNext, blooming, growing } = gardenAt(rounds);
  const contents = [
    ...(blooming ? [`${plural(blooming, "flower", "flowers")} in bloom`] : []),
    ...(growing ? [`${plural(growing, "flower", "flowers")} growing`] : []),
    ...reached.filter(stage => stage.feature !== "sprout" && stage.feature !== "flower").map(stage => stage.noun),
  ];
  return <div className="@container space-y-2">
    <h4 className="text-[11px] font-semibold text-muted">Garden together</h4>
    <div role="img" aria-label={`Garden with ${partnerName}: ${contents.length ? sentenceList(contents) : "an empty plot, ready for a first sprout"}.`}
      className="mx-auto w-[176px] @min-[264px]:w-[264px] @min-[352px]:w-[352px]">
      <PixelSprite map={map} palette={GARDEN_PALETTE} className="w-full h-auto" />
    </div>
    <p className="text-[11px] text-muted">
      {next ? `Next: ${next.noun} in ${plural(roundsToNext, "round", "rounds")}. Every saved round helps a flower grow.` : "In full bloom, grown by both of you."}
    </p>
  </div>;
}
