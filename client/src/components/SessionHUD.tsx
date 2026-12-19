import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { GamePhase } from "./GameWorld";
import type { PetType } from "@/lib/types";
import { formatTime } from "@/lib/format";
import PetPicker from "./PetPicker";
import Button from "./Button";
import TimerProgress from "./TimerProgress";

function DurationSlider({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  unit: string;
}) {
  return (
    <label className="flex items-center gap-3 w-full">
      <span className="text-muted text-sm font-medium w-12 shrink-0">
        {label}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-w-0 flex-1 h-1.5"
        style={{ accentColor: "var(--accent)" }}
      />
      <span aria-hidden="true" className="text-accent text-sm font-mono font-bold w-11 text-right shrink-0">
        {value}
        {unit}
      </span>
    </label>
  );
}

interface SessionHUDProps {
  quietFocus?: boolean;
  quietFocusSetting?: ReactNode;
  /** Available in every phase, so it can be opened or closed during a break. */
  miniTimer?: ReactNode;
  preferenceStatus?: ReactNode;
  setupGuidance?: ReactNode;
  timerPresets?: ReactNode;
  reactions?: ReactNode;
  startBlocked?: boolean;
  intentionPrompt?: ReactNode;
  recap?: ReactNode;
  companionGrowth?: ReactNode;
  companionNames?: ReactNode;
  petAccessories?: ReactNode;
  phase: GamePhase;
  serverMode: "pomodoro" | "flow";
  breakActivities?: ReactNode;
  breakCheckIn?: ReactNode;
  breakExtension?: ReactNode;
  sessionStarted: boolean;
  playerCount: number;
  completedRounds: number;
  timeLeft: number;
  flowElapsed: number;
  /** 0–1 through the current focus/break phase */
  phaseProgress: number;
  // Session config
  timerMode: "pomodoro" | "flow";
  focusDuration: number;
  breakDuration: number;
  onTimerModeChange: (mode: "pomodoro" | "flow") => void;
  onFocusDurationChange: (v: number) => void;
  onBreakDurationChange: (v: number) => void;
  // Pet
  myPet: PetType | null;
  onPetSelect: (pet: PetType | null) => void;
  isPremium: boolean;
  onPremiumClick: () => void;
  // Actions
  onStart: () => void;
  onGoAgain: () => void;
  onStop: () => void;
  onFinishFlow: () => void;
  onShareInvite: () => void;
  shareInviteBusy: boolean;
  onLeave: () => void;
  onWrapUp?: () => void;
}

const phaseLabel: Record<GamePhase, (playerCount: number) => string> = {
  waiting: (pc) => (pc < 1 ? "Setting up..." : "Ready to focus"),
  focus: () => "Focus time",
  celebration: () => "You met!",
  break: () => "Break time",
  returning: () => "Heading back...",
  ready: () => "Ready for another round?",
};

export default function SessionHUD({
  quietFocus = false,
  quietFocusSetting,
  miniTimer,
  preferenceStatus,
  setupGuidance,
  timerPresets,
  reactions,
  startBlocked = false,
  intentionPrompt,
  recap,
  companionGrowth,
  companionNames,
  petAccessories,
  phase,
  serverMode,
  breakActivities,
  breakCheckIn,
  breakExtension,
  sessionStarted,
  playerCount,
  completedRounds,
  timeLeft,
  flowElapsed,
  phaseProgress,
  timerMode,
  focusDuration,
  breakDuration,
  onTimerModeChange,
  onFocusDurationChange,
  onBreakDurationChange,
  myPet,
  onPetSelect,
  isPremium,
  onPremiumClick,
  onStart,
  onGoAgain,
  onStop,
  onFinishFlow,
  onShareInvite,
  shareInviteBusy,
  onLeave,
  onWrapUp,
}: SessionHUDProps) {
  const scroll = useRef<HTMLDivElement>(null);
  // Starting from a lower control must not leave the new clock off screen.
  useLayoutEffect(() => {
    const panel = scroll.current;
    if (!panel) return;
    // A partner can start focus while this player is still writing.
    const editor = panel.querySelector<HTMLElement>("input:focus, textarea:focus");
    if (editor) editor.scrollIntoView?.({ block: "nearest" });
    else panel.scrollTop = 0;
  }, [phase]);
  const quiet = quietFocus && phase === "focus";
  const showTimer = phase === "focus" || phase === "break";
  const idle = phase === "waiting" || phase === "ready";
  const canStart = playerCount >= 1 && !sessionStarted && idle;
  const canStop = sessionStarted && !idle;

  return (
    <div ref={scroll} className="session-hud-scroll min-h-0 flex-1 flex items-start justify-center px-3 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] overflow-y-auto">
      <div data-phase={phase} className="hud-card pixel-frame w-full max-w-[400px] bg-surface text-ink px-4 sm:px-7 py-5 flex flex-col items-center gap-4 mb-4">
        <div role="status" aria-live="polite" className="font-display text-2xl font-semibold text-center text-ink">
          {phaseLabel[phase](playerCount)}
        </div>

        {!quiet && <p className="text-xs text-muted">
          {completedRounds} {completedRounds === 1 ? "round" : "rounds"} completed in this room
        </p>}

        {showTimer && (
          <div
            role="timer"
            aria-label={`${phase === "break" ? "Break" : "Focus"} time ${
              phase === "focus" && serverMode === "flow"
                ? formatTime(Math.round(flowElapsed))
                : formatTime(timeLeft)
            }`}
            className="hud-timer text-6xl sm:text-7xl font-display font-bold tabular-nums tracking-wide flex flex-col items-center"
          >
            {phase === "focus" && serverMode === "flow" && (
              <span className="text-xs text-calm mb-1 tracking-widest font-bold uppercase">
                Flow elapsed
              </span>
            )}
            <span className={phase === "break" ? "text-calm" : "text-accent"}>
              {phase === "focus" && serverMode === "flow"
                ? formatTime(Math.round(flowElapsed))
                : formatTime(timeLeft)}
            </span>
          </div>
        )}

        {(phase === "break" || (phase === "focus" && serverMode === "pomodoro")) && (
          <TimerProgress key={phase} progress={phaseProgress} phase={phase} />
        )}


        {!sessionStarted && phase === "waiting" && (
          <div className="w-full max-w-xs space-y-4 mt-1">
            <div className="flex bg-raise p-1 rounded-lg">
              <button
                aria-pressed={timerMode === "pomodoro"}
                onClick={() => onTimerModeChange("pomodoro")}
                className={`flex-1 rounded-md min-h-10 text-sm font-bold transition-colors ${
                  timerMode === "pomodoro"
                    ? "bg-ink text-bg"
                    : "text-muted hover:text-ink"
                }`}
              >
                Pomodoro
              </button>
              <button
                aria-pressed={timerMode === "flow"}
                onClick={() => onTimerModeChange("flow")}
                className={`flex-1 rounded-md min-h-10 text-sm font-bold transition-colors ${
                  timerMode === "flow"
                    ? "bg-ink text-bg"
                    : "text-muted hover:text-ink"
                }`}
              >
                Flowmodoro
              </button>
            </div>
            {timerMode === "pomodoro" ? (
              <>
                <DurationSlider
                  label="Focus"
                  value={focusDuration}
                  onChange={onFocusDurationChange}
                  min={5}
                  max={120}
                  step={5}
                  unit="m"
                />
                <DurationSlider
                  label="Break"
                  value={breakDuration}
                  onChange={onBreakDurationChange}
                  min={1}
                  max={30}
                  step={1}
                  unit="m"
                />
              </>
            ) : (
              <div className="text-center text-xs text-muted px-4 py-2 bg-raise rounded-lg border border-line">
                Focus as long as you want. When you&apos;re done, you&apos;ll
                earn a break tailored to how long you worked (5:1 ratio).
              </div>
            )}
          </div>
        )}

        <div className="room-actions flex w-full max-w-xs flex-wrap items-center justify-center gap-2">
          {canStart && phase === "waiting" && (
            <Button
              fullWidth
              variant={timerMode === "flow" ? "calm" : "accent"}
              disabled={startBlocked}
              onClick={onStart}
            >
              Start{playerCount < 2 ? " solo" : " session"}
            </Button>
          )}
          {canStart && phase === "ready" && (
            <Button fullWidth variant="accent" onClick={onGoAgain} disabled={startBlocked}>
              Go again
            </Button>
          )}
          {playerCount < 2 && idle && (
            <div className="flex w-full flex-col items-center gap-1.5">
              <Button
                fullWidth
                variant="surface"
                size="sm"
                onClick={onShareInvite}
                disabled={shareInviteBusy}
              >
                {shareInviteBusy ? "Creating link…" : "Copy invite link"}
              </Button>
              <p className="text-faint text-xs text-center">
                One use · expires in 15 minutes
              </p>
            </div>
          )}
          {phase === "focus" && serverMode === "flow" && (
            <Button variant="calm" className="mt-2" onClick={onFinishFlow}>
              Take break
            </Button>
          )}
          {canStop && (
            <button onClick={onStop} className="min-h-11 rounded-lg border border-line px-5 text-sm font-semibold text-ink hover:border-danger hover:text-danger">
              Stop timer
            </button>
          )}
        </div>
        {phase === "break" && breakExtension}
        {phase === "break" && breakCheckIn}
        {phase === "break" && breakActivities}
        {phase !== "focus" && phase !== "waiting" && recap}
        {intentionPrompt}
        {!sessionStarted && phase === "waiting" && setupGuidance}
        {!sessionStarted && phase === "waiting" && timerPresets}

        {idle && (
          <div className="room-pet-dock">
            <PetPicker
              selected={myPet}
              onSelect={onPetSelect}
              isPremium={isPremium}
              onPremiumClick={onPremiumClick}
            />
            {petAccessories}
          </div>
        )}

        {!quiet && (
          <div className="room-companions flex flex-col items-center gap-2 w-full max-w-xs empty:hidden">
            {companionNames}
            {(phase === "waiting" || phase === "focus" || !recap) && companionGrowth}
          </div>
        )}

        {/* Player indicators */}
        {!quiet && <div className="flex items-center gap-2">
          <div
            className={`w-2 h-2 ${playerCount >= 1 ? "bg-go" : "bg-faint"}`}
          />
          <span className="text-muted text-xs font-medium uppercase tracking-wide">
            You
          </span>
          {playerCount >= 2 && (
            <>
              <div className="w-8 h-px bg-line" />
              <div className="w-2 h-2 bg-go" />
              <span className="text-muted text-xs font-medium uppercase tracking-wide">
                Partner
              </span>
            </>
          )}
          {playerCount < 2 && phase === "waiting" && (
            <>
              <div className="w-8 h-px bg-line" />
              <div className="w-2 h-2 bg-faint" />
              <span className="text-faint text-xs font-medium uppercase tracking-wide">
                Waiting...
              </span>
            </>
          )}
        </div>}

        {!quiet && <div className={idle ? "lobby-reactions" : "empty:hidden"}>{reactions}</div>}

        {(idle || phase === "focus") && quietFocusSetting && (
          <div key="quiet-focus-setting" className="w-full flex justify-center">
            {quietFocusSetting}
          </div>
        )}
        {miniTimer}

        {preferenceStatus && <div className="w-full max-w-xs">{preferenceStatus}</div>}
        <div className="room-exit-footer flex w-full max-w-xs flex-wrap items-center justify-center gap-2 border-t border-line pt-3">
          {onWrapUp && <button className="min-h-11 px-3 text-sm text-ink border border-line rounded" onClick={onWrapUp}>Done for today?</button>}
          <button
            onClick={onLeave}
            className="min-h-11 text-sm text-danger hover:underline px-3"
          >
            {"←"} Leave room
          </button>
        </div>
      </div>
    </div>
  );
}
