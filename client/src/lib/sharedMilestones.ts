import { formatDuration } from "./format";
/** Consecutive local days with a completed, saved round together. */
export interface DuoStreak { current: number; best: number }
/** `streak` is null when the database predates duo streaks. */
export interface SharedFocus { partnerId: string; partnerName: string; seconds: number; rounds: number; streak: DuoStreak | null }
export interface SharedMilestone { id: string; metric: "rounds" | "seconds"; target: number; label: string }
export const SHARED_MILESTONES: readonly SharedMilestone[] = [
  ...[1, 10, 25, 50, 100].map(rounds => ({ id: `rounds:${rounds}`, metric: "rounds" as const, target: rounds, label: rounds === 1 ? "First shared round" : `${rounds} rounds together` })),
  ...[1, 10, 25, 50].map(hours => ({ id: `hours:${hours}`, metric: "seconds" as const, target: hours * 3600, label: hours === 1 ? "First shared hour" : `${hours} hours together` })),
];
export function sharedMilestones(total: Pick<SharedFocus, "seconds" | "rounds">) {
  return {
    achieved: SHARED_MILESTONES.filter(milestone => total[milestone.metric] >= milestone.target),
    nextRounds: SHARED_MILESTONES.find(milestone => milestone.metric === "rounds" && total.rounds < milestone.target),
    nextHours: SHARED_MILESTONES.find(milestone => milestone.metric === "seconds" && total.seconds < milestone.target),
  };
}
export function sharedFocusLabel(seconds: number): string {
  return seconds < 60 ? `${Math.floor(seconds)}s` : formatDuration(seconds);
}
export function duoStreakLabel(streak: DuoStreak | null): string | null {
  if (!streak?.best) return null;
  if (streak.current) return `${streak.current} shared ${streak.current === 1 ? "day" : "days"} in a row · best ${streak.best}`;
  return `Best: ${streak.best} shared ${streak.best === 1 ? "day" : "days"} in a row. Any day together starts a new one.`;
}
