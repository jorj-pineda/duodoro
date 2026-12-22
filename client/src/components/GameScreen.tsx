"use client";
import type { Dispatch, SetStateAction } from "react";
import dynamic from "next/dynamic";
import GameWorld from "./GameWorld";
import FirstSessionGuidance from "./FirstSessionGuidance";
import { ReactionControls } from "./PixelReactions";
import SessionIntentions, { IntentionRecap } from "./SessionIntentions";
import CompanionNameEditor from "./CompanionNameEditor";
import CompanionGrowth from "./CompanionGrowth";
import PetAccessoryPicker from "./PetAccessoryPicker";
import BreakActivities from "./BreakActivities";
import BreakCheckIn from "./BreakCheckIn";
import BreakExtension from "./BreakExtension";
import SessionTopBar from "./SessionTopBar";
import SessionHUD from "./SessionHUD";
import QuietFocusSetting from "./QuietFocusSetting";
import KeepAwakeSetting from "./KeepAwakeSetting";
import AtmosphereSetting from "./AtmosphereSetting";
import PreferenceSyncStatus from "./PreferenceSyncStatus";
import SessionPresets from "./SessionPresets";
import { MiniTimerPortal, MiniTimerToggle } from "./MiniTimer";
import { PET_ACCESSORIES } from "@/lib/petAccessories";
import type { AvatarConfig } from "@/lib/avatarData";
import type { AppStep } from "@/lib/sessionTypes";
import type { Profile } from "@/lib/types";
import type { useGameSession } from "@/hooks/useGameSession";
import { useKeepAwakePreference, useScreenWakeLock } from "@/hooks/useKeepAwake";
import { useAmbientSoundscape, useRoomConditions } from "@/hooks/useAtmosphere";
import { useGameTitle } from "@/hooks/useGameTitle";
import { useTabIcon } from "@/hooks/useTabIcon";
import { useMiniTimer } from "@/hooks/useMiniTimer";
import { useSessionClock } from "@/hooks/useSessionClock";

const RoundRecap = dynamic(() => import("./RoundRecap"));

type Toggle = Dispatch<SetStateAction<boolean>>;

interface Props {
  game: ReturnType<typeof useGameSession>;
  profile: Profile | null;
  myAvatar: AvatarConfig;
  isPremium: boolean;
  displayName: string;
  quietFocus: boolean;
  friendsOpen: boolean;
  notesOpen: boolean;
  statsOpen: boolean;
  profileMenuOpen: boolean;
  setFriendsOpen: Toggle;
  setNotesOpen: Toggle;
  setStatsOpen: Toggle;
  setProfileMenuOpen: Toggle;
  setShortcutsOpen: (open: boolean) => void;
  setPremiumOpen: (open: boolean) => void;
  setAppStep: (step: AppStep) => void;
  hasIntentionDraft: boolean;
  goalDraft: { owner: string; text: string; revision?: string } | null;
  setGoalDraft: (draft: null) => void;
  setIntentionEditing: (editing: boolean) => void;
  shareInviteBusy: boolean;
  onShareInvite: () => void;
  onWrapUp: () => void;
  onLeave: () => void;
  onSignOut: () => Promise<void>;
}

export default function GameScreen({
  game, profile, myAvatar, isPremium, displayName, quietFocus,
  friendsOpen, notesOpen, statsOpen, profileMenuOpen,
  setFriendsOpen, setNotesOpen, setStatsOpen, setProfileMenuOpen, setShortcutsOpen, setPremiumOpen, setAppStep,
  hasIntentionDraft, goalDraft, setGoalDraft, setIntentionEditing,
  shareInviteBusy, onShareInvite, onWrapUp, onLeave, onSignOut,
}: Props) {
  const inRoom = !!profile;
  const initial = displayName.charAt(0).toUpperCase();
  const timer = useSessionClock(game.clock);
  const shown = { phase: game.phase, serverMode: game.serverMode, ...timer };
  useGameTitle(inRoom, shown);
  useTabIcon(inRoom, shown);
  const miniTimer = useMiniTimer(inRoom);
  const keepAwake = useKeepAwakePreference(profile?.id);
  const wakeLock = useScreenWakeLock(inRoom && keepAwake.enabled && game.phase === "focus");
  const roomConditions = useRoomConditions(game.myWorld);
  useAmbientSoundscape(roomConditions.soundscape, inRoom);

  const companionGrowth = game.myPet ? <CompanionGrowth name={game.myPetName ?? undefined} seconds={game.companionFocusSeconds} grewTo={game.companionGrewTo}
    onRetry={game.retryCompanionProgress} onDismiss={game.dismissCompanionGrowth} /> : null;

  return (
    <>
      {/* ── Game World (full-screen background) ── */}
      <div className="room-world absolute inset-0">
        <GameWorld
          worldId={game.myWorld}
          phase={game.phase}
          focusProgress={timer.focusProgress}
          returningProgress={timer.returningProgress}
          me={{ id: game.myId, avatar: myAvatar }}
          partner={game.partner}
          myCompanionReaction={game.reactions.find(r => r.playerId === game.myId && r.target === "companion" && r.pet === game.myPet)}
          partnerCompanionReaction={game.reactions.find(r => r.playerId === game.partner?.id && r.target === "companion" && r.pet === game.partnerPet)}
          onPetCompanion={() => game.sendReaction("heart", "companion")}
          canPetCompanion={game.connectionState === "connected"}
          myPetName={game.myPetName}
          partnerPetName={game.partnerPetName}
          myPet={game.myPet}
          partnerPet={game.partnerPet}
          myPetStage={game.myPetStage}
          partnerPetStage={game.partnerPetStage}
          myPetAccessory={game.myPetAccessory}
          partnerPetAccessory={game.partnerPetAccessory}
          partnerDisconnected={game.partnerDisconnected}
          myReaction={game.reactions.find((r) => r.playerId === game.myId && !r.target)}
          partnerReaction={game.reactions.find((r) => r.playerId === game.partner?.id && !r.target)}
          myIntention={profile?.id ? game.intentions.current[profile.id]?.text : undefined}
          partnerIntention={game.partnerUserId ? game.intentions.current[game.partnerUserId]?.text : undefined}
          myName={profile?.display_name ?? profile?.username}
          partnerName={game.partnerName}
          conditions={roomConditions}
          quietFocus={quietFocus}
          connected={game.connectionState === "connected"}
        />
      </div>

      {/* ── Overlay UI ── */}
      <div className="session-overlay relative z-10 flex flex-col h-full">
        <SessionTopBar
          quietFocus={quietFocus}
          phase={game.phase}
          displayName={displayName}
          username={profile?.username}
          discriminator={profile?.discriminator}
          initial={initial}
          isPremium={isPremium}
          friendsOpen={friendsOpen}
          notesOpen={notesOpen}
          statsOpen={statsOpen}
          profileMenuOpen={profileMenuOpen}
          onToggleFriends={() => {
            setFriendsOpen((o) => !o);
            setNotesOpen(false);
            setStatsOpen(false);
          }}
          onToggleNotes={() => {
            setNotesOpen((o) => !o);
            setFriendsOpen(false);
            setStatsOpen(false);
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onToggleStats={() => {
            setStatsOpen((o) => !o);
            setNotesOpen(false);
            setFriendsOpen(false);
          }}
          onToggleProfileMenu={() => setProfileMenuOpen((o) => !o)}
          onGoHome={() => setAppStep("home")}
          onLeave={onLeave}
          onWrapUp={onWrapUp}
          onEditAvatar={() => {
            setAppStep("avatar");
            setProfileMenuOpen(false);
          }}
          onOpenPremium={() => {
            setPremiumOpen(true);
            setProfileMenuOpen(false);
          }}
          onSignOut={async () => {
            setProfileMenuOpen(false);
            await onSignOut();
          }}
        />

        <MiniTimerPortal target={miniTimer.window} {...shown} partnerName={game.playerCount === 2 ? game.partnerName : null} />
        <SessionHUD
          quietFocus={quietFocus}
          quietFocusSetting={profile && <div className="w-full flex flex-col items-center">
            <QuietFocusSetting key={`quiet-focus:${profile.id}`} userId={profile.id} />
            <KeepAwakeSetting key={`keep-awake:${profile.id}`} userId={profile.id} failed={wakeLock.failed} />
            <AtmosphereSetting weather={roomConditions.weather} setting={roomConditions.setting} />
          </div>}
          miniTimer={<MiniTimerToggle opened={!!miniTimer.window} failed={miniTimer.failed} onOpen={() => void miniTimer.open()} onClose={miniTimer.close} />}
          preferenceStatus={profile && <PreferenceSyncStatus key={`sync:${profile.id}`} userId={profile.id} />}
          companionNames={<>
            {game.myPet && game.myPetName && <CompanionNameEditor key={`${profile?.id}:${game.myPet}`} pet={game.myPet} name={game.myPetName}
              connected={game.connectionState === "connected"} onSave={game.setMyPetName} />}
            {game.partnerPetName && <p className="text-xs text-muted max-w-xs break-words">{game.partnerName ?? "Partner"}&apos;s companion · <strong>{game.partnerPetName}</strong>
              {game.partnerPetAccessory && <> · wearing a {PET_ACCESSORIES.find(a => a.id === game.partnerPetAccessory)?.label.toLowerCase()}</>}</p>}
          </>}
          reactions={<ReactionControls key={game.sessionId} connected={game.connectionState === "connected" && Boolean(game.sessionId)} onSend={game.sendReaction} />}
          startBlocked={hasIntentionDraft}
          intentionPrompt={profile && game.sessionId && <SessionIntentions key={`${profile.id}:${game.sessionId}:${goalDraft?.owner === profile.id ? goalDraft.revision ?? "goal" : "none"}`} intentions={game.intentions} userId={profile.id} phase={game.phase}
            names={Object.fromEntries([[profile.id, displayName], ...(game.partnerUserId ? [[game.partnerUserId, game.partnerName ?? "Partner"]] : [])])}
            onSave={game.setIntention} onEditingChange={setIntentionEditing} goalDraft={goalDraft?.owner === profile.id ? goalDraft.text : undefined} onGoalDismiss={() => setGoalDraft(null)} />}
          companionGrowth={companionGrowth}
          petAccessories={game.myPet && isPremium ? <PetAccessoryPicker key={`${profile?.id}:${game.sessionId}`} worn={game.myPetAccessory}
            focusSeconds={game.companionFocusSeconds} onSelect={game.setMyPetAccessory} /> : null}
          recap={profile && game.roundRecap ? <RoundRecap key={`${profile.id}:${game.sessionId}:${game.roundRecap.round}`} recap={game.roundRecap} userId={profile.id} growth={companionGrowth} intentions={<IntentionRecap recap={game.roundRecap} userId={profile.id} roomId={game.sessionId ?? undefined} next={game.intentions.next[profile.id] ?? ""} onResolve={game.resolveIntention} />} /> : null}
          phase={game.phase}
          serverMode={game.serverMode}
          sessionStarted={game.sessionStarted}
          playerCount={game.playerCount}
          completedRounds={game.completedRounds}
          timeLeft={timer.timeLeft}
          flowElapsed={timer.flowElapsed}
          phaseProgress={timer.phaseProgress}
          setupGuidance={profile && <FirstSessionGuidance key={`setup:${profile.id}`} userId={profile.id} room />}
          timerPresets={profile && <SessionPresets key={profile.id} userId={profile.id}
            current={{ mode: game.timerMode, focus: game.focusDuration, break: game.breakDuration }}
            onApply={prefs => { game.setTimerMode(prefs.mode); game.setFocusDuration(prefs.focus); game.setBreakDuration(prefs.break); }} />}
          timerMode={game.timerMode}
          focusDuration={game.focusDuration}
          breakDuration={game.breakDuration}
          onTimerModeChange={game.setTimerMode}
          onFocusDurationChange={game.setFocusDuration}
          onBreakDurationChange={game.setBreakDuration}
          myPet={game.myPet}
          onPetSelect={game.setMyPet}
          isPremium={isPremium}
          onPremiumClick={() => setPremiumOpen(true)}
          onStart={game.startSession}
          onGoAgain={game.goAgain}
          onStop={game.stopSession}
          onFinishFlow={game.finishFlowFocus}
          onShareInvite={onShareInvite}
          shareInviteBusy={shareInviteBusy}
          onWrapUp={onWrapUp}
          onLeave={onLeave}
          breakExtension={profile && <BreakExtension key={`extension:${profile.id}:${game.sessionId}:${game.phaseStartTime}`}
            state={game.breakExtension} userId={profile.id} connected={game.connectionState === "connected" && game.playerCount === 2 && !game.partnerDisconnected && Boolean(game.breakExtension?.eligibleUserIds.includes(game.partnerUserId ?? ""))}
            hasTime={timer.timeLeft > 0} onRequest={game.requestBreakExtension} />}
          breakCheckIn={profile && game.phaseStartTime !== null && <BreakCheckIn
            key={`break-check-in:${profile.id}:${game.sessionId}:${game.phaseStartTime}`} userId={profile.id}
            breakId={`${game.sessionId}:${game.phaseStartTime}`} mode={game.serverMode} />}
          breakActivities={profile && game.phaseStartTime !== null && <BreakActivities
            key={`${profile.id}:${game.sessionId}:${game.phaseStartTime}`} userId={profile.id}
            breakId={`${game.sessionId}:${game.phaseStartTime}`} />}
        />
      </div>
    </>
  );
}
