"use client";

import { useEffect, useRef } from "react";
import type { GamePhase } from "./GameWorld";
import ThemeToggle from "./ThemeToggle";
import SoundToggle from "./SoundToggle";
import FocusNotificationSetting from "./FocusNotificationSetting";
import {
  UsersIcon,
  ChartIcon,
  NoteIcon,
  PencilIcon,
  StarIcon,
  SignOutIcon,
} from "./Icons";

function SessionStatusDot({ phase }: { phase: GamePhase }) {
  const color =
    phase === "focus"
      ? "bg-go"
      : phase === "waiting" || phase === "ready"
        ? "bg-faint"
        : "bg-gold";
  return (
    <div
      className={`w-2 h-2 ${color} ${phase !== "waiting" && phase !== "ready" ? "animate-pulse" : ""}`}
      role="status"
      aria-label={`Session phase: ${phase}`}
    />
  );
}

interface SessionTopBarProps {
  quietFocus?: boolean;
  phase: GamePhase;
  displayName: string;
  username?: string;
  discriminator?: string;
  initial: string;
  isPremium: boolean;
  friendsOpen: boolean;
  notesOpen: boolean;
  statsOpen: boolean;
  profileMenuOpen: boolean;
  onToggleFriends: () => void;
  onToggleNotes: () => void;
  onToggleStats: () => void;
  onOpenShortcuts?: () => void;
  onToggleProfileMenu: () => void;
  onGoHome: () => void;
  onLeave?: () => void;
  onWrapUp?: () => void;
  onEditAvatar: () => void;
  onOpenPremium: () => void;
  onSignOut: () => void;
}

export default function SessionTopBar({
  quietFocus = false,
  phase,
  displayName,
  username,
  discriminator,
  initial,
  isPremium,
  friendsOpen,
  notesOpen,
  statsOpen,
  profileMenuOpen,
  onToggleFriends,
  onToggleNotes,
  onToggleStats,
  onOpenShortcuts,
  onToggleProfileMenu,
  onGoHome,
  onLeave,
  onWrapUp,
  onEditAvatar,
  onOpenPremium,
  onSignOut,
}: SessionTopBarProps) {
  // Keep the launcher for an open panel so its draft and close control remain reachable.
  const quiet = quietFocus && phase === "focus";
  const profileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const onToggleProfileMenuRef = useRef(onToggleProfileMenu);
  useEffect(() => {
    onToggleProfileMenuRef.current = onToggleProfileMenu;
  }, [onToggleProfileMenu]);
  useEffect(() => {
    if (!profileMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onToggleProfileMenuRef.current();
      profileMenuButtonRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [profileMenuOpen]);
  const tabClass = (open: boolean) =>
    `flex items-center gap-1.5 px-1.5 sm:px-2.5 min-h-11 rounded-lg text-xs font-semibold transition-colors ${
      open
        ? "bg-raise text-ink"
        : "text-muted hover:text-ink hover:bg-raise"
    }`;

  return (
    // Safe-area insets are folded into the base padding rather than added by a
    // separate utility: layout.tsx sets viewportFit "cover", so without them the
    // bar's contents sit under the notch in portrait and under the rounded
    // corner in landscape. The bar's own background still extends underneath.
    <div className="room-nav flex items-center pb-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] pl-[calc(1rem+env(safe-area-inset-left))] pr-[calc(1rem+env(safe-area-inset-right))] bg-surface border-b border-line z-10">
      {/* Duodoro + status dot */}
      <button
        aria-label="Return to dashboard"
        onClick={(e) => {
          e.stopPropagation();
          onGoHome();
        }}
        className="mr-auto flex items-center gap-2 pr-2 py-0.5 rounded-lg hover:bg-raise transition-colors"
      >
        <span className="font-display text-ink font-semibold text-lg leading-tight">
          Duodoro
        </span>
        <SessionStatusDot phase={phase} />
      </button>

      <div className="room-exit-nav hidden items-center gap-2 mr-4 border-r border-line pr-4">
        {onWrapUp && <button onClick={onWrapUp} className="min-h-11 px-2 text-sm text-muted hover:text-ink">Done for today?</button>}
        {onLeave && <button onClick={onLeave} className="min-h-11 px-3 rounded-lg text-sm font-semibold text-danger hover:bg-raise">← Leave room</button>}
      </div>
      {/* Friends */}
      <div className="flex items-center">
        {(!quiet || friendsOpen) && (
          <button
            aria-label="Toggle friends panel"
            aria-expanded={friendsOpen}
            aria-controls="friends-panel"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFriends();
            }}
            className={tabClass(friendsOpen)}
          >
            <UsersIcon /> <span className="hidden sm:inline">Friends</span>
          </button>
        )}
      </div>

      {/* Right: Notes, Stats, Sound, Theme, Account */}
      <div className="flex items-center gap-0.5 sm:gap-2">
        {(!quiet || notesOpen) && (
          <button
            aria-label="Toggle notes panel"
            aria-expanded={notesOpen}
            aria-controls="notes-panel"
            onClick={(e) => {
              e.stopPropagation();
              onToggleNotes();
            }}
            className={tabClass(notesOpen)}
          >
            <NoteIcon /> <span className="hidden sm:inline">Notes</span>
          </button>
        )}
        {(!quiet || statsOpen) && (
          <button
            aria-label="Toggle stats panel"
            aria-expanded={statsOpen}
            aria-controls="stats-panel"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStats();
            }}
            className={tabClass(statsOpen)}
          >
            <ChartIcon /> <span className="hidden sm:inline">Stats</span>
          </button>
        )}
        {onOpenShortcuts && <button aria-label="Keyboard shortcuts" onClick={onOpenShortcuts} className="hidden sm:inline-flex items-center justify-center min-h-11 min-w-11 text-muted text-sm">?</button>}
          <SoundToggle />
        <ThemeToggle />
        <div className="flex-1" />
        <div className="relative">
          <button
            ref={profileMenuButtonRef}
            aria-label="Toggle account menu"
            aria-haspopup="true"
            aria-expanded={profileMenuOpen}
            aria-controls="session-account-menu"
            onClick={(e) => {
              e.stopPropagation();
              onToggleProfileMenu();
            }}
            className="w-8 h-8 rounded-full bg-accent/15 border border-accent/40 flex items-center justify-center text-accent text-xs font-bold hover:bg-accent/25 transition-colors"
          >
            {initial}
          </button>
          {profileMenuOpen && (
            <div
              id="session-account-menu"
              aria-label="Account menu"
              className="absolute top-9 right-0 z-50 bg-surface border border-line rounded-xl p-3 shadow-xl min-w-48 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem-env(safe-area-inset-bottom))] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-ink font-bold text-sm mb-0.5">
                {displayName}
              </p>
              <p className="text-faint text-xs font-mono mb-3">
                @{username}{discriminator ? `#${discriminator}` : ""}
              </p>
              <button
                onClick={onEditAvatar}
                className="w-full flex items-center gap-2 text-left text-xs text-muted hover:text-ink py-1.5 transition-colors"
              >
                <PencilIcon className="w-3.5 h-3.5" /> Edit character
              </button>
              {!isPremium && (
                <button
                  onClick={onOpenPremium}
                  className="w-full flex items-center gap-2 text-left text-xs text-gold hover:text-gold-deep py-1.5 transition-colors"
                >
                  <StarIcon className="w-3.5 h-3.5" /> Unlock companions — free
                </button>
              )}
              <button
                onClick={onSignOut}
                className="w-full flex items-center gap-2 text-left text-xs text-muted hover:text-danger py-1.5 transition-colors"
              >
                <SignOutIcon className="w-3.5 h-3.5" /> Sign out
              </button>
{onOpenShortcuts && <button onClick={() => { onToggleProfileMenu(); onOpenShortcuts(); }} className="sm:hidden w-full min-h-11 text-left text-xs text-muted">Keyboard shortcuts</button>}
              <FocusNotificationSetting />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
