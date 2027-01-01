"use client";
import BrowserDraftWarning from "./BrowserDraftWarning";
import type { Task } from "@/lib/types";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { m, AnimatePresence } from "framer-motion";
import LandingPage from "./LandingPage";
import InvitePopup from "./InvitePopup";
import InviteLinkDialog, { type InviteLink } from "./InviteLinkDialog";
import ConnectionBanner from "./ConnectionBanner";
import { startShortcutAction } from "@/lib/keyboardShortcuts";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useShortcutPreference } from "@/hooks/useShortcutPreference";
import { useQuietFocus } from "@/hooks/useQuietFocus";
import { useAccountPreferenceSync } from "@/hooks/useAccountPreferenceSync";
import { useAuth } from "@/hooks/useAuth";
import { useGameSession } from "@/hooks/useGameSession";
import { formatTag } from "@/lib/format";
import { clearSavedRoom } from "@/lib/savedRoom";
import {
  clearPendingShareInvite,
  readPendingShareInvite,
  shareInviteUrl,
} from "@/lib/shareInvite";

const HomeDashboard = dynamic(() => import("./HomeDashboard"), { loading: () => <LoadingScreen /> });
const AvatarCreator = dynamic(() => import("./AvatarCreator"));
const GameScreen = dynamic(() => import("./GameScreen"));
const FriendsPanel = dynamic(() => import("./FriendsPanel"));
const StatsPanel = dynamic(() => import("./StatsPanel"));
const StatsScreen = dynamic(() => import("./StatsScreen"));
const PremiumModal = dynamic(() => import("./PremiumModal"));
const StickyNote = dynamic(() => import("./StickyNote"));
const KeyboardShortcuts = dynamic(() => import("./KeyboardShortcuts"));
const UsernameChangeModal = dynamic(() => import("./UsernameChangeModal"));
const DisplayNameChangeModal = dynamic(() => import("./DisplayNameChangeModal"));
const SessionWrapUp = dynamic(() => import("./SessionWrapUp"));

function LoadingScreen() {
  return (
    <div className="min-h-dvh bg-bg flex items-center justify-center">
      <div className="flex flex-col items-center gap-5">
        <div className="font-display text-4xl text-ink tracking-wide">
          Duodoro
        </div>
        <div className="flex items-center gap-2">
          <div
            className="w-2 h-2 rounded-full bg-accent animate-bounce"
            style={{ animationDelay: "0ms" }}
          />
          <div
            className="w-2 h-2 rounded-full bg-accent animate-bounce"
            style={{ animationDelay: "150ms" }}
          />
          <div
            className="w-2 h-2 rounded-full bg-accent animate-bounce"
            style={{ animationDelay: "300ms" }}
          />
        </div>
        <span className="text-faint text-xs">signing you in...</span>
      </div>
    </div>
  );
}

export default function DuoTimer() {
  return <><BrowserDraftWarning /><DuoTimerContent /></>;
}

function DuoTimerContent() {
  const router = useRouter();
  const auth = useAuth();
  const game = useGameSession(auth.profile);
  useAccountPreferenceSync(auth.profile?.id, { pausePolling: auth.appStep === "game" && game.phase === "focus" });
  const { enabled: quietFocus, setEnabled: setQuietFocus } = useQuietFocus(auth.profile?.id);
  const gameConnectionState = game.connectionState;
  const joinShareInvite = game.joinShareInvite;

  // ── UI panel state ──────────────────────────────────────────────────────
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcuts = useShortcutPreference(auth.profile?.id);
  const [intentionEditing, setIntentionEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState<{ owner: string; text: string; revision?: string } | null>(null);
  const [draftAccount, setDraftAccount] = useState(auth.profile?.id);
  const [visitedRooms, setVisitedRooms] = useState<string[]>([]);
  const [leftOnThisPage, setLeftOnThisPage] = useState(false);
  // A link for a friend who is offline. Nothing shows while its room opens, and
  // a ready link goes away with its room.
  const [inviteLink, setInviteLink] = useState<InviteLink | null>(null);
  if (draftAccount !== auth.profile?.id) { setDraftAccount(auth.profile?.id); setGoalDraft(null); setVisitedRooms([]); setLeftOnThisPage(false); setInviteLink(null); }
  const [wrapScope, setWrapScope] = useState<{ owner: string; room: string } | null>(null);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [fullStatsOpen, setFullStatsOpen] = useState(false);
  const [usernameModalOpen, setUsernameModalOpen] = useState(false);
  const [displayNameModalOpen, setDisplayNameModalOpen] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [shareInviteBusy, setShareInviteBusy] = useState(false);
  const [shareInviteCopied, setShareInviteCopied] = useState(false);
  const [pendingShareInvite, setPendingShareInvite] = useState<string | null>(
    () => readPendingShareInvite(),
  );
  const shareJoinAttemptRef = useRef<string | null>(null);
  const resumingRef = useRef(false);
  const replacedRoomRef = useRef<{ owner: string; room: string } | null>(null);

  const errorToastTimerRef = useRef<number | undefined>(undefined);
  const showError = (message: string) => {
    window.clearTimeout(errorToastTimerRef.current);
    setErrorToast(message);
    errorToastTimerRef.current = window.setTimeout(() => setErrorToast(null), 4000);
  };

  const handleSignOut = async () => {
    try {
      const { signOut } = await import("@/lib/supabase");
      await signOut();
    } catch {
      showError("Couldn’t confirm sign-out. You may still be signed in. Check your connection and try again.");
    }
  };

  const { appStep, setAppStep, profile, myAvatar, isPremium, displayName, sb, refreshProfilePresence } =
    auth;

  // The profile can name a room for a while after it is over for this page, and
  // Home only reads it on arrival. So it can point to a room this page has not
  // been in, but never back to one it left or was refused.
  if (game.sessionId && !visitedRooms.includes(game.sessionId)) setVisitedRooms((rooms) => [...rooms, game.sessionId]);
  const profileRoomId = profile?.current_session_id ?? null;
  const resumableRoomId =
    game.resumeSessionId || (!leftOnThisPage && profileRoomId && !visitedRooms.includes(profileRoomId) ? profileRoomId : null);

  const shortcutScreen = !!profile && (appStep === "home" || appStep === "game");
  const hasIntentionDraft = intentionEditing || Boolean(profile && goalDraft?.owner === profile.id);
  const wrapOpen = appStep === "game" && !!profile && wrapScope?.owner === profile.id && wrapScope.room === game.sessionId;
  const linkDialog = inviteLink?.step === "offer" || (inviteLink?.step === "ready" && inviteLink.roomId === game.sessionId) ? inviteLink : null;
  const shortcutBlocked = wrapOpen || shortcutsOpen || friendsOpen || notesOpen || premiumOpen || profileMenuOpen || statsOpen || fullStatsOpen || usernameModalOpen || displayNameModalOpen || !!game.pendingInvite || !!linkDialog;
  const shortcutStart = startShortcutAction({ inGame: appStep === "game", sessionId: game.sessionId, connected: game.connectionState === "connected", playerCount: game.playerCount, sessionStarted: game.sessionStarted, intentionEditing: hasIntentionDraft, phase: game.phase });
  useKeyboardShortcuts(shortcutScreen && shortcuts.enabled, shortcutBlocked, {
    start: shortcutStart === "start" ? game.startSession : shortcutStart === "again" ? game.goAgain : undefined,
    stats: () => setStatsOpen(true),
    quiet: appStep === "game" ? () => setQuietFocus(!quietFocus) : undefined,
    help: () => setShortcutsOpen(true),
  });

  // ── Wrappers that bridge auth + game ────────────────────────────────────
  const handleCreateSession = () => {
    if (game.connectionState !== "connected") {
      showError("Still connecting — try again in a moment");
      return;
    }
    game.createSession(myAvatar);
    setAppStep("game");
  };

  const handleJoinSession = (sid: string) => {
    if (game.connectionState !== "connected") {
      showError("Still connecting — try again in a moment");
      return;
    }
    setInviteLink(null);
    game.joinSession(sid, myAvatar);
    setAppStep("game");
  };

  const handleFocus = () => {
    if (game.sessionId) {
      setAppStep("game");
      return;
    }
    if (resumableRoomId) {
      handleJoinSession(resumableRoomId);
      return;
    }
    handleCreateSession();
  };

  const handleNewSession = () => {
    if (game.connectionState !== "connected") {
      showError("Still connecting — try again in a moment");
      return;
    }
    if (profile && resumableRoomId) {
      replacedRoomRef.current = { owner: profile.id, room: resumableRoomId };
    }
    setInviteLink(null);
    handleCreateSession();
  };

  useEffect(() => {
    const replaced = replacedRoomRef.current;
    if (!replaced || !profile || replaced.owner !== profile.id) return;
    if (!game.sessionId || game.sessionId === replaced.room) return;
    replacedRoomRef.current = null;
    // The profile can still name the replaced room, so do not resume it later.
    setVisitedRooms((rooms) => (rooms.includes(replaced.room) ? rooms : [...rooms, replaced.room]));
  }, [game.sessionId, profile]);

  const prepareReflectionIntention = (text: string) => {
    if (!profile || hasIntentionDraft) return false;
    setGoalDraft({ owner:profile.id,text,revision:crypto.randomUUID() });
    return true;
  };

  const handleFocusGoal = (task: Task) => {
    if (hasIntentionDraft) { showError("Review or cancel your existing intention draft first."); return; }
    if (!profile || task.owner_id !== profile.id || task.room_code !== null || task.is_done) return;
    if (game.connectionState !== "connected") { showError("Reconnect before focusing on a goal."); return; }
    setGoalDraft({ owner: profile.id, text: task.content });
    handleFocus();
  };

  const handleRejoinSession = () => {
    if (game.sessionId) setAppStep("game");
    else if (resumableRoomId) handleJoinSession(resumableRoomId);
  };

  const handleLeaveSession = () => {
    replacedRoomRef.current = null;
    setLeftOnThisPage(true);
    setGoalDraft(null);
    setWrapScope(null);
    setInviteLink(null);
    game.leaveSession();
    setAppStep("home");
  };

  const handleSendInvite = async (targetUserId: string) => {
    if (game.sessionId && game.playerCount >= 2) {
      showError("Your room is full.");
      return;
    }
    const outcome = await game.sendInvite(targetUserId, myAvatar);
    if (outcome === "sent" && !game.sessionId) setAppStep("game");
    if (outcome === "unavailable") showError("Couldn't send the invite. Try again in a moment.");
    if (outcome === "offline") {
      setFriendsOpen(false);
      // Another friend's link may already be on its way or on screen.
      setInviteLink((link) =>
        link?.step === "creating" || (link?.step === "ready" && link.roomId === game.sessionId) ? link : { step: "offer" });
    }
  };

  // A link needs an open room, so this is where the user chooses to open one.
  const handleCreateInviteLink = () => {
    if (game.connectionState !== "connected") {
      showError("Still connecting — try again in a moment");
      return;
    }
    setInviteLink({ step: "creating" });
    if (!game.sessionId) handleCreateSession();
  };
  const { sessionId: roomId, createShareInvite } = game;
  const creatingLink = inviteLink?.step === "creating";
  useEffect(() => {
    if (!creatingLink || !roomId) return;
    let current = true;
    void createShareInvite().then((token) => {
      if (!current) return;
      const url = token ? shareInviteUrl(token, window.location.origin) : null;
      setInviteLink(url ? { step: "ready", url, roomId, createdAt: Date.now() } : null);
    });
    return () => { current = false; };
  }, [creatingLink, roomId, createShareInvite]);

  const copyInviteLink = async (url: string) => {
    if (!navigator.clipboard?.writeText) {
      showError("Clipboard access is unavailable in this browser");
      return false;
    }
    await navigator.clipboard.writeText(url);
    setShareInviteCopied(true);
    window.setTimeout(() => setShareInviteCopied(false), 2500);
    return true;
  };

  const handleShareInvite = async () => {
    setShareInviteBusy(true);
    try {
      const token = await game.createShareInvite();
      const url = token ? shareInviteUrl(token, window.location.origin) : null;
      if (url) await copyInviteLink(url);
    } catch {
      showError("Couldn't copy the invite link. Please try again.");
    } finally {
      setShareInviteBusy(false);
    }
  };

  // ── Socket-reported errors ──────────────────────────────────────────────
  // A refused or stale join used to be console-only, stranding the user on an
  // empty game screen reading "Setting up…". Show it and send them home.
  useEffect(() => {
    const error = game.sessionError;
    if (!error) return;
    replacedRoomRef.current = null;
    const expiredShareLink =
      error.message === "Invite link is invalid or expired";
    const fallbackSid = expiredShareLink ? resumableRoomId : null;
    if (shareJoinAttemptRef.current) {
      shareJoinAttemptRef.current = null;
      clearPendingShareInvite();
      setPendingShareInvite(null);
    }
    // The room or its link was refused, so there is nothing to wait for.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- socket error to dialog, toast and navigation
    setInviteLink((link) => (link?.step === "creating" ? null : link));
    // This effect deliberately promotes an external socket event from the
    // session hook into parent-owned toast/navigation state.
    if (fallbackSid) {
      game.clearSessionError(error);
      showError("This invite link has expired.");
      handleJoinSession(fallbackSid);
      return;
    }
    showError(
      error.message === "Session not found"
        ? "This room has ended. Start a new session; check History for saved focus."
        : error.message,
    );
    game.clearSessionError(error);
    if (!game.sessionId) setAppStep((step) => (step === "game" ? "home" : step));
    // showError/setAppStep are stable; re-running on sessionId would re-fire
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.sessionError]);

  // A /join/<token> route stores the opaque token in sessionStorage before it
  // reaches this page. That survives OAuth and first-run avatar setup; as soon
  // as auth, profile, avatar, and the socket are ready, redeem it once.
  useEffect(() => {
    if (
      appStep !== "home" ||
      !pendingShareInvite ||
      gameConnectionState !== "connected" ||
      shareJoinAttemptRef.current === pendingShareInvite
    ) {
      return;
    }
    shareJoinAttemptRef.current = pendingShareInvite;
    joinShareInvite(pendingShareInvite, myAvatar);
    setAppStep("game");
  }, [
    appStep,
    pendingShareInvite,
    gameConnectionState,
    joinShareInvite,
    myAvatar,
    setAppStep,
  ]);
  useEffect(() => {
    if (!shareJoinAttemptRef.current || !game.sessionId) return;
    shareJoinAttemptRef.current = null;
    clearPendingShareInvite();
    setPendingShareInvite(null);
  }, [game.sessionId]);

  // ── Resume after a page reload ──────────────────────────────────────────
  // The server holds our spot during its reconnect grace window; once we're
  // back on home with an avatar loaded, silently rejoin the stored session —
  // and jump straight back into the game screen if the timer is running.
  useEffect(() => {
    if (appStep !== "home" || pendingShareInvite) return;
    if (game.connectionState !== "connected") return;
    // Share-invite redeem already waits for a live socket. Resume used to
    // emit immediately, consume the stored id, and miss the 60s grace window
    // whenever connectSocket() was still awaiting getSession(). A closed tab
    // also wipes sessionStorage, so fall back to localStorage and the profile
    // presence column the server still holds during grace.
    // Try each room once. After a refusal, going back is the user's choice.
    if (game.sessionId || !resumableRoomId || visitedRooms.includes(resumableRoomId)) return;
    resumingRef.current = true;
    game.joinSession(resumableRoomId, myAvatar);
    if (game.resumeSessionId) game.consumeResumeSession();
  }, [appStep, game, myAvatar, pendingShareInvite, resumableRoomId, visitedRooms]);
  useEffect(() => {
    if (resumingRef.current && game.sessionId && appStep === "home") {
      resumingRef.current = false;
      setAppStep("game");
    }
  }, [game.sessionId, appStep, setAppStep]);

  // Cached profiles drop presence fields; refresh them whenever home loads so
  // a new tab can see the session the server still holds during grace.
  useEffect(() => {
    if (appStep !== "home" || !profile?.id) return;
    void refreshProfilePresence();
  }, [appStep, profile?.id, refreshProfilePresence]);

  // Fetch the room while Home is up, so entering a room paints it at once.
  useEffect(() => {
    if (appStep === "home") void import("./GameScreen");
  }, [appStep]);

  // Danger-styled sibling of the "Invite sent!" toast; rendered on every
  // screen that can produce an error (avatar/home/game)
  const errorToastEl = (
    <AnimatePresence>
      {errorToast && (
        <m.div
          role="alert"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-danger text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-lg"
        >
          {errorToast}
        </m.div>
      )}
    </AnimatePresence>
  );

  // ── Overlays shared by the home and game screens ────────────────────────
  const sharedOverlays = (
    <>
      {errorToastEl}
      {wrapOpen && profile && <SessionWrapUp key={`wrap-up:${profile.id}:${game.sessionId}`} userId={profile.id} phase={game.phase} completedRounds={game.completedRounds}
        intentions={game.intentions} recap={game.roundRecap} saveStatus={game.focusSaveStatus} draftOpen={hasIntentionDraft}
        onClose={() => setWrapScope(null)} onLeave={handleLeaveSession} />}
      <KeyboardShortcuts key={profile?.id ?? "signed-out"} open={shortcutScreen && shortcutsOpen} onClose={() => setShortcutsOpen(false)} enabled={shortcuts.enabled} onEnabledChange={shortcuts.setEnabled} />
      <ConnectionBanner
        state={game.connectionState}
        inSession={Boolean(game.sessionId)}
        onRetry={game.reconnect}
      />

      {game.focusSaveStatus !== "clear" && (
        <div
          role={game.focusSaveStatus === "unconfirmed" ? "alert" : "status"}
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] max-w-[min(90vw,32rem)] rounded-xl bg-black/85 px-4 py-3 text-center text-xs font-bold text-white shadow-lg"
        >
          {game.focusSaveStatus === "pending"
            ? "Your focus history is waiting to save. We'll retry automatically."
            : game.focusSaveStatus === "unknown"
              ? "We can't check your focus history right now. Please check History later."
              : "A focus round may be missing from History. Please check History."}
        </div>
      )}

      {game.pendingInvite && !linkDialog && (
        <InvitePopup
          invite={game.pendingInvite}
          onAccept={() => {
            if (game.pendingInvite?.sessionId)
              handleJoinSession(game.pendingInvite.sessionId);
            game.dismissInvite();
          }}
          onDismiss={game.dismissInvite}
        />
      )}
      {linkDialog && (
        <InviteLinkDialog
          link={linkDialog}
          onCreate={handleCreateInviteLink}
          onCopy={async (url) => {
            // The server keeps a link for 15 minutes. Replace one about to expire.
            if (linkDialog.step === "ready" && Date.now() - linkDialog.createdAt > 14 * 60_000) {
              setInviteLink({ step: "creating" });
              return;
            }
            try {
              if (await copyInviteLink(url)) setInviteLink(null);
            } catch {
              showError("Couldn't copy the invite link. Please try again.");
            }
          }}
          onClose={() => setInviteLink(null)}
        />
      )}
      <AnimatePresence>
        {(game.inviteSentName || shareInviteCopied) && (
          <m.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-go text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-lg"
          >
            {shareInviteCopied ? "Invite link copied!" : "Invite sent!"}
          </m.div>
        )}
      </AnimatePresence>
      {profile && (
        <>
          <FriendsPanel
            open={friendsOpen}
            onClose={() => setFriendsOpen(false)}
            myProfile={profile}
            socketRef={game.socketRef}
            connectionState={game.connectionState}
            onJoinSession={handleJoinSession}
            onInviteFriend={handleSendInvite}
          />
          <StatsPanel
            open={statsOpen}
            onClose={() => setStatsOpen(false)}
            userId={profile.id}
            onPrepareIntention={prepareReflectionIntention}
            onViewFullStats={() => {
              setStatsOpen(false);
              setFullStatsOpen(true);
            }}
          />
          <StatsScreen
            open={fullStatsOpen}
            onClose={() => setFullStatsOpen(false)}
            userId={profile.id}
            onPrepareIntention={prepareReflectionIntention}
          />
          <PremiumModal
            open={premiumOpen}
            onClose={() => setPremiumOpen(false)}
            isPremium={isPremium}
            // The RPC has already flipped the column; this brings the local
            // copy into line so PetPicker unlocks without a reload.
            onClaimed={() => auth.updateProfile({ is_premium: true })}
          />
        </>
      )}
    </>
  );

  // ── Loading ─────────────────────────────────────────────────────────────
  if (appStep === "loading") {
    return <LoadingScreen />;
  }

  if (appStep === "unavailable") {
    return (
      <main className="min-h-dvh bg-bg flex items-center justify-center p-6">
        <section aria-labelledby="account-unavailable" className="max-w-sm space-y-4 text-center">
          <h1 id="account-unavailable" className="font-display text-2xl text-ink">Couldn’t load your account</h1>
          <p role="alert" className="text-sm text-muted">Duodoro couldn’t reach your account. Check your connection and try again.</p>
          <button autoFocus onClick={auth.retryAuth} className="min-h-11 px-6 py-3 bg-accent text-white font-bold rounded-lg">Retry</button>
        </section>
      </main>
    );
  }

  // ── Landing ─────────────────────────────────────────────────────────────
  if (appStep === "landing") {
    return <LandingPage />;
  }

  // ── Avatar creator ──────────────────────────────────────────────────────
  if (appStep === "avatar") {
    const isEditing = !!profile?.avatar_config;
    return (
      <div className="min-h-dvh bg-bg flex items-center justify-center p-5">
        <AvatarCreator
          initialConfig={myAvatar}
          initialDisplayName={profile?.display_name ?? ""}
          claimedTag={profile?.username_changed ? formatTag(profile.username, profile.discriminator) : undefined}
          onBack={isEditing ? () => setAppStep("home") : undefined}
          onSave={async (config, name, username) => {
            // Claim username (first setup only)
            if (username && profile) {
              try {
                const { data, error } = await sb.rpc("claim_username", {
                  desired_username: username,
                });
                if (error) throw error;
                const tag = data as { username: string; discriminator: string };
                auth.updateProfile({
                  username: tag.username,
                  discriminator: tag.discriminator,
                  username_changed: true,
                });
              } catch (err) {
                showError(
                  err instanceof Error
                    ? err.message
                    : "Failed to claim username",
                );
                return;
              }
            }
            // Don't leave the editor on a failed write — the old behaviour
            // advanced to home either way, so a dropped save looked identical
            // to a successful one until you opened another device.
            if (!(await auth.saveAvatar(config))) {
              showError("Couldn't save your character. Please try again.");
              return;
            }
            if (name && profile) {
              // RLS refusing this matches zero rows rather than erroring, so
              // .select() is what distinguishes "saved" from "silently declined".
              const { data, error } = await sb
                .from("profiles")
                .update({ display_name: name })
                .eq("id", profile.id)
                .select("display_name, display_name_changed_at");
              if (error || !data || data.length === 0) {
                showError("Couldn't save your display name. Please try again.");
                return;
              }
              const current = auth.updateProfile({
                display_name: data[0].display_name,
                display_name_changed_at: data[0].display_name_changed_at,
                avatar_config: config,
              });
              if (!current) return;
            }
            setAppStep("home");
          }}
        />
        {errorToastEl}
      </div>
    );
  }

  // ── Home Dashboard ──────────────────────────────────────────────────────
  if (appStep === "home") {
    return (
      <>
        <HomeDashboard
          key={profile?.id}
          profile={profile!}
          activeSessionId={
            game.sessionId || resumableRoomId || undefined
          }
          socketRef={game.socketRef}
          connectionState={game.connectionState}
          onFocus={handleFocus}
          onNewSession={handleNewSession}
          onFocusGoal={handleFocusGoal}
          onOpenPremium={() => setPremiumOpen(true)}
          onRejoinSession={handleRejoinSession}
          onJoinSession={handleJoinSession}
          onInvite={handleSendInvite}
          onEditAvatar={() => setAppStep("avatar")}
          onChangeUsername={() => setUsernameModalOpen(true)}
          onChangeDisplayName={() => setDisplayNameModalOpen(true)}
          onSignOut={handleSignOut}
          onAccountDeleted={async () => {
            localStorage.removeItem("duodoro_profile");
            clearSavedRoom();
            await sb.auth.signOut({ scope: "local" });
            router.replace("/");
          }}
          onOpenFriends={() => {
            setFriendsOpen(true);
            setStatsOpen(false);
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenStats={() => {
            setStatsOpen((o) => !o);
            setFriendsOpen(false);
          }}
        />
        {sharedOverlays}
        <UsernameChangeModal
          open={usernameModalOpen}
          currentUsername={profile?.username ?? ""}
          onClose={() => setUsernameModalOpen(false)}
          onSubmit={async (newUsername) => {
            const { data, error } = await sb.rpc("claim_username", {
              desired_username: newUsername,
            });
            if (error) throw error;
            const tag = data as { username: string; discriminator: string };
            auth.updateProfile({
              username: tag.username,
              discriminator: tag.discriminator,
              username_changed: true,
            });
            setUsernameModalOpen(false);
          }}
        />
        <DisplayNameChangeModal
          open={displayNameModalOpen}
          currentName={profile?.display_name ?? profile?.username ?? ""}
          changedAt={profile?.display_name_changed_at ?? null}
          onClose={() => setDisplayNameModalOpen(false)}
          onSubmit={async (newName) => {
            const { data, error } = await sb.rpc("change_display_name", {
              new_name: newName,
            });
            if (error) throw error;
            const result = data as {
              display_name: string;
              display_name_changed_at: string;
            };
            auth.updateProfile({
              display_name: result.display_name,
              display_name_changed_at: result.display_name_changed_at,
            });
            setDisplayNameModalOpen(false);
          }}
        />
      </>
    );
  }

  const wrapUp = () => {
    if (profile && game.sessionId) setWrapScope({ owner: profile.id, room: game.sessionId });
  };

  // ── Game Screen ─────────────────────────────────────────────────────────
  return (
    <div
      className="room-shell h-dvh bg-bg text-white relative overflow-hidden"
      onClick={() => setProfileMenuOpen(false)}
    >
      <GameScreen
        game={game}
        profile={profile}
        myAvatar={myAvatar}
        isPremium={isPremium}
        displayName={displayName}
        quietFocus={quietFocus}
        friendsOpen={friendsOpen}
        notesOpen={notesOpen}
        statsOpen={statsOpen}
        profileMenuOpen={profileMenuOpen}
        setFriendsOpen={setFriendsOpen}
        setNotesOpen={setNotesOpen}
        setStatsOpen={setStatsOpen}
        setProfileMenuOpen={setProfileMenuOpen}
        setShortcutsOpen={setShortcutsOpen}
        setPremiumOpen={setPremiumOpen}
        setAppStep={setAppStep}
        hasIntentionDraft={hasIntentionDraft}
        goalDraft={goalDraft}
        setGoalDraft={setGoalDraft}
        setIntentionEditing={setIntentionEditing}
        shareInviteBusy={shareInviteBusy || creatingLink}
        onShareInvite={handleShareInvite}
        onWrapUp={wrapUp}
        onLeave={handleLeaveSession}
        onSignOut={handleSignOut}
      />

      {sharedOverlays}
      {profile && (
        <StickyNote
          open={notesOpen}
          onClose={() => setNotesOpen(false)}
          userId={profile.id}
          roomCode={game.sessionId || null}
          partnerUserId={game.partnerUserId}
          partnerName={game.partnerName}
        />
      )}
    </div>
  );
}
