"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import type { GamePhase } from "@/components/GameWorld";
import type { AvatarConfig, WorldId } from "@/lib/avatarData";
import type { Profile, PetType } from "@/lib/types";
import { companionName, normalizeCompanionName } from "@/lib/companionNames";
import { useCompanionPreference } from "./useCompanionPreference";
import type { PetStage } from "@/lib/petLevel";
import { isPetAccessory, type PetAccessory } from "@/lib/petAccessories";
import { readPetAccessoryPreference, writePetAccessoryPreference } from "@/lib/petAccessoryPreference";
import type {
  BreakExtensionState,
  ReactionType,
  RoomReaction,
  SessionIntentions,
  IntentionResponse,
  FocusSaveState,
  RoundRecap,
  PlayerData,
  SyncPayload,
  PhaseChangePayload,
  InviteData,
} from "@/lib/sessionTypes";
import type {
  DuodoroSocket,
} from "@/lib/socketContract";
import { useSessionConnection } from "@/hooks/useSessionConnection";
import { playSound } from "@/lib/sounds";
import { notifyFocusComplete } from "@/lib/focusNotifications";
import { worldAt } from "@/lib/rotation";
import { readTimerPrefs, writeTimerPrefs } from "@/lib/timerPrefs";
import { readBreakExtension } from "@/lib/breakExtension";
import { isSessionId } from "@/lib/storedData";

// sessionStorage key mirroring the active session id, so a full page reload
// can silently rejoin within the server's reconnect grace window. localStorage
// is the source of truth so a closed tab can still resume; sessionStorage is
// kept as a same-tab mirror.
const RESUME_KEY = "duodoro:session";

function readResumeSession() {
  if (typeof window === "undefined") return null;
  try {
    const stored =
      localStorage.getItem(RESUME_KEY) ?? sessionStorage.getItem(RESUME_KEY);
    // A stored value that is not a session id cannot name a live session, so
    // resuming it only produces a doomed join and a "Session not found" toast
    // for something that was never a session. Drop it instead, and clear it so
    // the next read is cheap.
    if (!isSessionId(stored)) {
      if (stored !== null) clearResumeSession();
      return null;
    }
    return stored;
  } catch {
    return null;
  }
}

function writeResumeSession(sessionId: string) {
  try {
    localStorage.setItem(RESUME_KEY, sessionId);
    sessionStorage.setItem(RESUME_KEY, sessionId);
  } catch {}
}

function clearResumeSession() {
  try {
    localStorage.removeItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
  } catch {}
}
const SHARE_JOIN_PENDING = "__share_invite__";
const TIMED_PHASES: ReadonlySet<GamePhase> = new Set(["focus", "celebration", "break", "returning"]);

export type { InviteData };

export function useGameSession(profile: Profile | null) {
  // ── Avatar & world ──────────────────────────────────────────────────────
  // myWorld is a mirror of the server's answer, not a choice: createSession
  // seeds it from the rotation so the scene doesn't flash forest, and
  // sync_state overwrites it with the authoritative value. Kept as a plain
  // literal rather than worldAt() so nothing reads the clock during render —
  // Next renders this component on the server too, where "now" is a different
  // number.
  const [myWorld, setMyWorld] = useState<WorldId>("forest");
  const { pet: myPet, setPet: setMyPetState, petName: myPetName, setName: savePetName, getName: getPetName } = useCompanionPreference(profile?.id);
  const [myPetStage, setMyPetStage] = useState<PetStage | null>(null);
  const [companionFocusSeconds, setCompanionFocusSeconds] = useState<number | null>(null);
  const [reactions, setReactions] = useState<(RoomReaction & { expiresAt: number })[]>([]);
  const seenReactions = useRef(new Set<string>());
  const [intentions, setIntentions] = useState<SessionIntentions>({ current: {}, next: {} });
  const [companionGrewTo, setCompanionGrewTo] = useState<PetStage | null>(null);
  // Ref mirrors so the socket handlers — registered once with [] deps — read
  // current values instead of whatever was captured at mount. Without this, an
  // invite sent before a session exists is relayed by the session_created
  // handler using profile=null, i.e. from "Someone".
  const myPetNameRef = useRef<string | null>(null);
  useEffect(() => { myPetNameRef.current = myPetName; }, [myPetName]);
  const myPetRef = useRef<PetType | null>(null);
  useEffect(() => { myPetRef.current = myPet; }, [myPet]);
  const profileRef = useRef<Profile | null>(null);
  const notificationScopeRef = useRef({ version: 0 });
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  useEffect(() => {
    const scope = notificationScopeRef.current;
    scope.version++;
    return () => { scope.version++; };
  }, [profile?.id]);

  const inviterName = useCallback(
    () =>
      profileRef.current?.display_name ??
      profileRef.current?.username ??
      "Someone",
    [],
  );

  // ── Session ─────────────────────────────────────────────────────────────
  const [sessionId, setSessionId] = useState<string>("");

  // ── Session config ──────────────────────────────────────────────────────
  // Seeded from storage rather than a literal, so a Flowmodoro user and their
  // 50/10 survive a reload. `useState` is lazy, so the read happens once, and
  // it is SSR-safe (no storage on the server → the defaults). Persisting is
  // done by the wrapped setters below, not by an effect, because an effect
  // would also fire on mount and write back the value it just read.
  const [timerMode, setTimerModeState] = useState<"pomodoro" | "flow">(
    () => readTimerPrefs().mode,
  );
  const [focusDuration, setFocusDurationState] = useState(
    () => readTimerPrefs().focus,
  );
  const [breakDuration, setBreakDurationState] = useState(
    () => readTimerPrefs().break,
  );

  // Persisted setters. The HUD's handlers keep their `(value) => void` shape, so
  // the write lives here rather than at each call site — one place to see that
  // these three are the persisted ones, and one place to change if that stops
  // being true.
  const setTimerMode = useCallback((mode: "pomodoro" | "flow") => {
    setTimerModeState(mode);
    writeTimerPrefs({ mode });
  }, []);
  const setFocusDuration = useCallback((minutes: number) => {
    setFocusDurationState(minutes);
    writeTimerPrefs({ focus: minutes });
  }, []);
  const setBreakDuration = useCallback((minutes: number) => {
    setBreakDurationState(minutes);
    writeTimerPrefs({ break: minutes });
  }, []);

  // ── Game state ──────────────────────────────────────────────────────────
  const [serverMode, setServerMode] = useState<"pomodoro" | "flow">("pomodoro");
  const [roundRecap, setRoundRecap] = useState<RoundRecap | null>(null);
  const [completedRounds, setCompletedRounds] = useState(0);
  const [phase, setPhase] = useState<GamePhase>("waiting");
  const observedPhaseRef = useRef<GamePhase>("waiting");
  const [phaseStartTime, setPhaseStartTime] = useState<number | null>(null);
  const [serverFocusDuration, setServerFocusDuration] = useState(25 * 60);
  const [serverBreakDuration, setServerBreakDuration] = useState(5 * 60);
  const [breakExtension, setBreakExtension] = useState<BreakExtensionState | null>(null);
  const breakStartRef = useRef<number | null>(null);
  const [players, setPlayers] = useState<Record<string, PlayerData>>({});
  const [sessionStarted, setSessionStarted] = useState(false);

  // ── Timer tick ──────────────────────────────────────────────────────────
  // Only a running phase reads the clock, so idle screens never re-render on
  // a timer. Phase events and tab return refresh `now` themselves.
  const [now, setNow] = useState(() => Date.now());
  const clockRunning = Boolean(sessionId) && TIMED_PHASES.has(phase);
  useEffect(() => {
    const refreshClock = () => setNow(Date.now());
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshClock();
    };
    const id = clockRunning ? setInterval(refreshClock, 500) : undefined;
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", refreshClock);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", refreshClock);
    };
  }, [clockRunning]);

  // ── UI state ────────────────────────────────────────────────────────────
  const [pendingInvite, setPendingInvite] = useState<InviteData | null>(null);
  // Surfaced as a toast by DuoTimer — these used to be console-only, which left
  // a refused join sitting on an empty game screen with no explanation.
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [focusSaveStatus, setFocusSaveStatus] = useState<FocusSaveState>("clear");
  const [inviteSentName, setInviteSentName] = useState<string | null>(null);

  // Pending outbound invite
  const pendingOutboundInvite = useRef<string | null>(null);

  // ── Resume-sync snapshot ────────────────────────────────────────────────
  // Mirrors the current session membership so we can re-join after a mobile
  // tab resume closes the WebSocket. The server removes the player on
  // disconnect, so without these we can't re-enter silently.
  const sessionIdRef = useRef<string>("");
  // Joining is optimistic. If the server refuses a different room, keep the
  // room this socket is still actually in so a failed switch does not orphan
  // the client from its live session.
  const previousSessionIdRef = useRef<string>("");
  const pendingJoinSessionIdRef = useRef<string>("");
  const lastAvatarRef = useRef<AvatarConfig | null>(null);
  const lastDisplayNameRef = useRef<string>("Player");
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  // ── Refresh resume ──────────────────────────────────────────────────────
  // A reload or closed tab wipes React state but the server holds the player's
  // spot during its reconnect grace window; the stored id lets DuoTimer rejoin
  // silently. localStorage survives a closed tab; sessionStorage is a mirror.
  // Lazy init: only rendered on the client after hydration effects, and no
  // DOM output depends on it, so reading storage here is hydration-safe.
  const [resumeSessionId, setResumeSessionId] = useState<string | null>(() =>
    readResumeSession(),
  );
  useEffect(() => {
    if (sessionId) writeResumeSession(sessionId);
  }, [sessionId]);
  const consumeResumeSession = useCallback(
    () => setResumeSessionId(null),
    [],
  );

  // ── Sound tracking ─────────────────────────────────────────────────────
  const prevPhaseRef = useRef<GamePhase>("waiting");

  // Room/game listeners stay here; the connection hook owns transport,
  // authentication refresh, retry state, tab recovery, and rejoin ordering.
  const getResumeSnapshot = useCallback(() => {
    const sessionId = sessionIdRef.current;
    const avatar = lastAvatarRef.current;
    if (!sessionId) return null;
    return {
      sessionId,
      avatar,
      displayName: lastDisplayNameRef.current,
      pet: myPetRef.current,
      petName: myPetNameRef.current,
      petAccessory: readPetAccessoryPreference(profileRef.current?.id),
    };
  }, []);

  const registerSocketHandlers = useCallback((socket: DuodoroSocket) => {
    socket.on(
      "session_created",
      ({ sessionId: sid }) => {
        setSessionId(sid);
        const target = pendingOutboundInvite.current;
        if (target) {
          pendingOutboundInvite.current = null;
          socket.emit("send_invite", {
            targetUserId: target,
            sessionId: sid,
            fromName: inviterName(),
          });
        }
      },
    );

    socket.on("session_error", ({ message }) => {
      console.error("Session error:", message);
      setSessionError(message);
      // These reject a join attempt. Restore the room the socket was already
      // in, or clear the optimistic id when there was no previous room, so
      // the UI never sits in a session the server refused.
      if (
        message === "Session not found" ||
        message === "Room ended during a server restart. Check History for your focus time." ||
        message === "This session is private" ||
        message === "Session is full" ||
        message === "Invite link is invalid or expired"
      ) {
        const previousSessionId = previousSessionIdRef.current;
        previousSessionIdRef.current = "";
        pendingJoinSessionIdRef.current = "";
        if (previousSessionId) {
          setSessionId(previousSessionId);
          writeResumeSession(previousSessionId);
          socket.emit("request_sync");
          return;
        }
        // Stale resume attempt or expired invite — the server has already
        // confirmed there is no room to restore, so clear the optimistic id.
        clearResumeSession();
        setResumeSessionId(null);
        setSessionId("");
        setSessionStarted(false);
        setPlayers({});
      }
    });

    socket.on("focus_save_status", ({ state }) => {
      setFocusSaveStatus(state);
    });

    socket.on("round_recap", ({ sessionId, recap }) => {
      if (sessionId !== sessionIdRef.current) return;
      setRoundRecap((current) => current?.round === recap.round ? recap : current);
    });

    socket.on("companion_name_changed", ({ sessionId, playerId, petName }) => {
      if (sessionId !== sessionIdRef.current || normalizeCompanionName(petName) === null) return;
      setPlayers(prev => prev[playerId] ? { ...prev, [playerId]: { ...prev[playerId], petName } } : prev);
    });

    socket.on("pet_accessory_changed", ({ sessionId, playerId, petAccessory }) => {
      if (sessionId !== sessionIdRef.current || (petAccessory !== null && !isPetAccessory(petAccessory))) return;
      setPlayers(prev => prev[playerId] ? { ...prev, [playerId]: { ...prev[playerId], petAccessory } } : prev);
    });

    socket.on("room_reaction", (reaction) => {
      if (!reaction || typeof reaction.id !== "string" || typeof reaction.playerId !== "string" || reaction.sessionId !== sessionIdRef.current || document.visibilityState !== "visible" ||
          !["heart", "cheer", "wave"].includes(reaction.reaction) || seenReactions.current.has(reaction.id) ||
          (reaction.target !== undefined && reaction.target !== "companion") ||
          (reaction.target === "companion" && (reaction.reaction !== "heart" || !["cat", "dog", "dragon", "rabbit"].includes(reaction.pet ?? "")))) return;
      seenReactions.current.add(reaction.id);
      if (seenReactions.current.size > 64) seenReactions.current.delete(seenReactions.current.values().next().value!);
      setReactions((current) => [...current.filter((r) => r.playerId !== reaction.playerId && r.expiresAt > Date.now()).slice(-1), { ...reaction, expiresAt: Date.now() + 2800 }]);
    });

    socket.on("intentions_changed", ({ sessionId, intentions, recap }) => {
      if (sessionId !== sessionIdRef.current) return;
      setIntentions(intentions);
      setRoundRecap((current) => current?.round === recap?.round ? recap : current);
    });

    socket.on("companion_progress", ({ sessionId, focusSeconds, grewTo }) => {
      if (sessionId !== sessionIdRef.current) return;
      setCompanionFocusSeconds(typeof focusSeconds === "number" && Number.isFinite(focusSeconds) && focusSeconds >= 0 ? focusSeconds : null);
      if (grewTo === "grown" || grewTo === "full") setCompanionGrewTo(grewTo);
    });

    socket.on("break_extension_changed", (data) => {
      if (data?.sessionId !== sessionIdRef.current || observedPhaseRef.current !== "break" || data.phaseStartTime !== breakStartRef.current) return;
      const state = readBreakExtension(data.state);
      if (!state) return;
      setBreakExtension(state);
      setNow(Date.now());
    });

    socket.on("sync_state", (data: SyncPayload) => {
      setReactions([]);
      setCompanionFocusSeconds(data.companionFocusSeconds ?? null);
      setCompanionGrewTo(null);
      setNow(Date.now());
      // A sync for the attempted room confirms the switch. A sync for the
      // previous room can race with the join response and must not erase the
      // rollback target.
      const pendingTarget = pendingJoinSessionIdRef.current;
      const sharedJoinConfirmed =
        pendingTarget === SHARE_JOIN_PENDING &&
        data.sessionId !== previousSessionIdRef.current;
      if (!pendingTarget || data.sessionId === pendingTarget || sharedJoinConfirmed) {
        previousSessionIdRef.current = "";
        pendingJoinSessionIdRef.current = "";
      }
      if (data.mode) setServerMode(data.mode);
      observedPhaseRef.current = data.phase;
      setCompletedRounds(data.completedRounds ?? 0);
      setIntentions(data.intentions ?? { current: {}, next: {} });
      setRoundRecap(data.roundRecap ?? null);
      setPhase(data.phase);
      setPhaseStartTime(data.phaseStartTime);
      breakStartRef.current = data.phase === "break" ? data.phaseStartTime : null;
      setBreakExtension(data.phase === "break" ? readBreakExtension(data.breakExtension) : null);
      setServerFocusDuration(data.focusDuration);
      setServerBreakDuration(data.breakDuration);
      setPlayers(data.players || {});
      if (data.world) setMyWorld(data.world as WorldId);
      if (data.sessionId) {
        // A save update can follow this snapshot before React commits.
        sessionIdRef.current = data.sessionId;
        setSessionId(data.sessionId);
      }
      // Own stage comes from the slot, not a local guess: useStats is stale
      // during a session, and a client-sent stage is ignored by the server.
      const self = socket.id ? data.players?.[socket.id] : undefined;
      if (self) {
        setMyPetStage(self.pet ? (self.petStage ?? "grown") : null);
      }
      // Mirror both idle phases too. A stale true value would leave the other
      // player without Start after a stop, or Go again after a completed break.
      setSessionStarted(data.phase !== "waiting" && data.phase !== "ready");
    });

    socket.on("phase_change", (data: PhaseChangePayload) => {
      setNow(Date.now());
      if (observedPhaseRef.current === "focus" && data.phase === "celebration") {
        const userId = profileRef.current?.id;
        const sessionId = sessionIdRef.current;
        const scope = notificationScopeRef.current.version;
        if (userId && sessionId) {
          void notifyFocusComplete(() =>
            notificationScopeRef.current.version === scope &&
            profileRef.current?.id === userId &&
            sessionIdRef.current === sessionId,
          );
        }
      }
      // Only a live break completion rings: snapshots establish a baseline,
      // and duplicate phase events must not replay the chime.
      if (observedPhaseRef.current === "break" && data.phase === "returning") {
        playSound("break-finished");
      }
      observedPhaseRef.current = data.phase;
      if (data.phase === "focus") setCompanionGrewTo(null);
      if (data.mode) setServerMode(data.mode);
      setCompletedRounds(data.completedRounds ?? 0);
      setIntentions(data.intentions ?? { current: {}, next: {} });
      setRoundRecap(data.roundRecap ?? null);
      setPhase(data.phase);
      setPhaseStartTime(data.phaseStartTime);
      breakStartRef.current = data.phase === "break" ? data.phaseStartTime : null;
      setBreakExtension(data.phase === "break" ? readBreakExtension(data.breakExtension) : null);
      setServerFocusDuration(data.focusDuration);
      setServerBreakDuration(data.breakDuration);
      setSessionStarted(data.phase !== "waiting" && data.phase !== "ready");
    });

    socket.on(
      "player_joined",
      ({
        playerId,
        userId,
        avatar,
        displayName,
        pet,
        petName,
        petStage,
        petAccessory,
      }) => {
        setPlayers((prev) => ({
          ...prev,
          [playerId]: {
            userId: userId ?? null,
            avatar,
            displayName,
            pet: pet ?? null,
            petName: companionName(pet, petName),
            petStage: pet ? (petStage ?? "grown") : null,
            petAccessory: isPetAccessory(petAccessory) ? petAccessory : null,
          },
        }));
      },
    );

    socket.on(
      "pet_changed",
      ({
        playerId,
        pet,
        petName,
        petStage,
      }) => {
        setReactions(current => current.filter(reaction => reaction.playerId !== playerId || reaction.target !== "companion"));
        setPlayers((prev) =>
          prev[playerId]
            ? {
                ...prev,
                [playerId]: {
                  ...prev[playerId],
                  pet,
                  petName: companionName(pet, petName === undefined && prev[playerId].pet === pet ? prev[playerId].petName : petName),
                  petStage: pet ? (petStage ?? "grown") : null,
                },
              }
            : prev,
        );
        // The server emits to the whole room, including the picker, so the
        // originator sees the derived size rather than guessing from stats.
        if (playerId === socket.id) {
          setMyPetStage(pet ? (petStage ?? "grown") : null);
        }
      },
    );

    // Partner's socket dropped; the server is holding their spot during
    // the reconnect grace window (player_joined or player_left follows).
    socket.on(
      "player_disconnected",
      ({ playerId }) => {
        setPlayers((prev) =>
          prev[playerId]
            ? {
                ...prev,
                [playerId]: { ...prev[playerId], disconnected: true },
              }
            : prev,
        );
      },
    );

    socket.on("player_left", ({ playerId }) => {
      setPlayers((prev) => {
        const next = { ...prev };
        delete next[playerId];
        return next;
      });
    });

    socket.on("session_invite", (data: InviteData) => {
      setPendingInvite(data);
    });

    socket.on("invite_error", ({ message }) => {
      setInviteSentName(null);
      console.warn("Invite error:", message);
      setSessionError(message);
    });

  }, [inviterName]);

  const { socketRef, myId, connectionState, reconnect } =
    useSessionConnection({
      userId: profile?.id ?? null,
      getResumeSnapshot,
      registerSocketHandlers,
    });

  // ── Register presence ───────────────────────────────────────────────────
  // connectionState is the signal that socketRef.current exists. The first
  // mount runs before connectSocket() finishes its await, so a null check
  // here used to skip register_user forever.
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !profile?.id) return;
    if (socket.connected) {
      socket.emit("register_user", {});
    }
    const onConnect = () => {
      socket.emit("register_user", {});
    };
    socket.on("connect", onConnect);
    return () => {
      socket.off("connect", onConnect);
    };
  }, [profile?.id, socketRef, connectionState]);

  // ── Sound effects on phase transitions ──────────────────────────────────
  useEffect(() => {
    if (prevPhaseRef.current === phase) return;
    if (phase === "focus") playSound("session-start");
    if (phase === "celebration") playSound("victory");
    if (phase === "break") playSound("break-start");
    prevPhaseRef.current = phase;
  }, [phase]);

  // ── Derived values ──────────────────────────────────────────────────────
  const currentPhaseDuration =
    phase === "focus" ? serverFocusDuration : serverBreakDuration + (phase === "break" ? breakExtension?.extraSeconds ?? 0 : 0);

  const timeLeft = phaseStartTime
    ? Math.max(0, currentPhaseDuration - (now - phaseStartTime) / 1000)
    : currentPhaseDuration;

  const flowElapsed = phaseStartTime
    ? Math.max(0, (now - phaseStartTime) / 1000)
    : 0;

  const focusProgress =
    phase === "focus" && phaseStartTime
      ? serverMode === "flow"
        ? Math.min(1, flowElapsed / (120 * 60))
        : Math.min(1, (now - phaseStartTime) / (serverFocusDuration * 1000))
      : 0;

  const returningProgress =
    phase === "returning" && phaseStartTime
      ? Math.min(1, (now - phaseStartTime) / 3500)
      : 0;

  // 0–1 through the current focus/break phase (meaningless for flow focus,
  // where the "duration" is just the server's safety cap — HUD hides it)
  const phaseProgress =
    (phase === "focus" || phase === "break") && phaseStartTime
      ? Math.min(1, (now - phaseStartTime) / (currentPhaseDuration * 1000))
      : 0;

  const partnerEntry = Object.entries(players).find(([id]) => id !== myId);
  const partner = partnerEntry
    ? { id: partnerEntry[0], avatar: partnerEntry[1].avatar }
    : null;
  const partnerName = partnerEntry?.[1].displayName;
  const partnerUserId = partnerEntry?.[1].userId ?? null;
  const partnerPet = partnerEntry?.[1].pet ?? null;
  const partnerPetStage = partnerEntry?.[1].petStage ?? null;
  // Snapshots are server data; an accessory this client cannot draw is none.
  const wornAccessory = (value: unknown) => (isPetAccessory(value) ? value : null);
  const partnerPetAccessory = wornAccessory(partnerEntry?.[1].petAccessory);
  const myPetAccessory = wornAccessory(players[myId]?.petAccessory);
  const partnerDisconnected = partnerEntry?.[1].disconnected ?? false;

  const playerCount = Object.keys(players).length;

  useEffect(() => {
    if (!reactions.length) return;
    const timer = setTimeout(() => setReactions((current) => current.filter((r) => r.expiresAt > Date.now())),
      Math.max(0, Math.min(...reactions.map((r) => r.expiresAt)) - Date.now()));
    return () => clearTimeout(timer);
  }, [reactions]);
  useEffect(() => {
    const clear = () => setReactions([]);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => { window.removeEventListener("blur", clear); document.removeEventListener("visibilitychange", clear); };
  }, []);

  // ── Session actions ─────────────────────────────────────────────────────
  const createSession = useCallback(
    (avatar: AvatarConfig) => {
      const socket = socketRef.current;
      if (!socket) return;
      if (sessionId) {
        socket.emit("leave_session", { sessionId });
        setSessionStarted(false);
        observedPhaseRef.current = "waiting";
        setCompletedRounds(0);
        setRoundRecap(null);
        setIntentions({ current: {}, next: {} });
        setReactions([]);
        setCompanionFocusSeconds(null);
        setCompanionGrewTo(null);
        setBreakExtension(null);
        breakStartRef.current = null;
        setPhase("waiting");
        setPlayers({});
        setSessionId("");
      }
      // Optimistic, so the scene doesn't flash forest while sync_state is in
      // flight. The server assigns the real one from the same clock and it
      // arrives moments later; the only way the two disagree is a create that
      // straddles a rotation boundary, and then the server's answer wins.
      setMyWorld(worldAt());
      const displayName = profile?.display_name ?? profile?.username ?? "Player";
      lastAvatarRef.current = avatar;
      lastDisplayNameRef.current = displayName;
      socket.emit("create_session", {
        avatar,
        displayName,
        pet: myPetRef.current,
        petName: myPetNameRef.current,
        petAccessory: readPetAccessoryPreference(profileRef.current?.id),
      });
    },
    [profile, sessionId, socketRef],
  );

  const joinSession = useCallback(
    (sid: string, avatar: AvatarConfig) => {
      const socket = socketRef.current;
      if (!socket) return;
      previousSessionIdRef.current = sessionIdRef.current;
      pendingJoinSessionIdRef.current = sid;
      setSessionId(sid);
      const displayName = profile?.display_name ?? profile?.username ?? "Player";
      lastAvatarRef.current = avatar;
      lastDisplayNameRef.current = displayName;
      socket.emit("join_session", {
        sessionId: sid,
        avatar,
        displayName,
        pet: myPetRef.current,
        petName: myPetNameRef.current,
        petAccessory: readPetAccessoryPreference(profileRef.current?.id),
      });
    },
    [profile, socketRef],
  );

  const joinShareInvite = useCallback(
    (shareToken: string, avatar: AvatarConfig) => {
      const socket = socketRef.current;
      if (!socket) return;
      previousSessionIdRef.current = sessionIdRef.current;
      pendingJoinSessionIdRef.current = SHARE_JOIN_PENDING;
      const displayName = profile?.display_name ?? profile?.username ?? "Player";
      lastAvatarRef.current = avatar;
      lastDisplayNameRef.current = displayName;
      socket.emit("join_session", {
        shareToken,
        avatar,
        displayName,
        pet: myPetRef.current,
        petName: myPetNameRef.current,
        petAccessory: readPetAccessoryPreference(profileRef.current?.id),
      });
    },
    [profile, socketRef],
  );

  const createShareInvite = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        const socket = socketRef.current;
        if (!socket || !sessionId) {
          setSessionError("Create a session before sharing an invite");
          resolve(null);
          return;
        }

        const timeout = window.setTimeout(() => {
          setSessionError("Invite link request timed out");
          resolve(null);
        }, 5_000);
        socket.emit(
          "create_share_invite",
          { sessionId },
          (response) => {
            window.clearTimeout(timeout);
            if (response?.ok && response.token) {
              resolve(response.token);
              return;
            }
            setSessionError(response?.message || "Couldn't create invite link");
            resolve(null);
          },
        );
      }),
    [sessionId, socketRef],
  );

  const leaveSession = useCallback(() => {
    notificationScopeRef.current.version++;
    const socket = socketRef.current;
    if (!socket) return;
    socket.emit("leave_session", { sessionId });
    setSessionStarted(false);
    observedPhaseRef.current = "waiting";
    breakStartRef.current = null;
    setBreakExtension(null);
    setCompletedRounds(0);
    setRoundRecap(null);
    setIntentions({ current: {}, next: {} });
    setReactions([]);
    setCompanionFocusSeconds(null);
    setCompanionGrewTo(null);
    setPhase("waiting");
    setPlayers({});
    setSessionId("");
    previousSessionIdRef.current = "";
    pendingJoinSessionIdRef.current = "";
    lastAvatarRef.current = null;
    clearResumeSession();
    setResumeSessionId(null);
  }, [sessionId, socketRef]);

  const startSession = useCallback(() => {
    socketRef.current?.emit("start_session", {
      sessionId,
      focusDuration: focusDuration * 60,
      breakDuration: breakDuration * 60,
      mode: timerMode,
    });
    playSound("click");
  }, [sessionId, focusDuration, breakDuration, timerMode, socketRef]);

  const goAgain = useCallback(() => {
    // A partner may have started the previous round with settings different
    // from this browser's saved preferences. Repeat the room's actual round.
    socketRef.current?.emit("start_session", {
      sessionId,
      focusDuration: serverFocusDuration,
      breakDuration: serverBreakDuration,
      mode: serverMode,
    });
    playSound("click");
  }, [sessionId, serverFocusDuration, serverBreakDuration, serverMode, socketRef]);

  const finishFlowFocus = useCallback(() => {
    socketRef.current?.emit("finish_flow_focus", { sessionId });
    playSound("click");
  }, [sessionId, socketRef]);

  const stopSession = useCallback(() => {
    socketRef.current?.emit("stop_session", { sessionId });
    setSessionStarted(false);
    playSound("click");
  }, [sessionId, socketRef]);

  // Set/change pet — keeps the ref mirror in sync and relays mid-session
  const setMyPet = useCallback((pet: PetType | null) => {
    if (pet !== myPetRef.current) {
      const playerId = socketRef.current?.id;
      setReactions(current => current.filter(reaction => reaction.playerId !== playerId || reaction.target !== "companion"));
    }
    setMyPetState(pet);
    myPetRef.current = pet;
    myPetNameRef.current = getPetName(pet);
    const sid = sessionIdRef.current;
    if (sid) socketRef.current?.emit("set_pet", { sessionId: sid, pet, petName: getPetName(pet) });
  }, [socketRef, setMyPetState, getPetName]);

  // Preferences can change in another tab; relay the current choice without
  // creating a second source of persisted companion data.
  useEffect(() => {
    if (profile?.id && connectionState === "connected" && sessionId) {
      socketRef.current?.emit("set_pet", { sessionId, pet: myPet, petName: myPetName });
    }
  }, [profile?.id, connectionState, sessionId, myPet, myPetName, socketRef]);

  const sendInvite = useCallback(
    (targetUserId: string, avatar: AvatarConfig) => {
      const socket = socketRef.current;
      if (!socket) return;

      setInviteSentName(targetUserId);
      setTimeout(() => setInviteSentName(null), 2500);

      if (sessionId) {
        // No worldId: the server reads it off the session it's inviting to.
        socket.emit("send_invite", {
          targetUserId,
          sessionId,
          fromName: profile?.display_name ?? profile?.username ?? "Someone",
        });
      } else {
        pendingOutboundInvite.current = targetUserId;
        setMyWorld(worldAt());
        socket.emit("create_session", {
          avatar,
          displayName: profile?.display_name ?? profile?.username ?? "Player",
          pet: myPetRef.current,
          petName: myPetNameRef.current,
          petAccessory: readPetAccessoryPreference(profileRef.current?.id),
        });
      }
    },
    [sessionId, profile, socketRef],
  );

  const dismissInvite = useCallback(() => setPendingInvite(null), []);

  const intentionRequest = (send: (socket: DuodoroSocket, respond: (response: IntentionResponse) => void) => void): Promise<string | null> => {
    const socket = socketRef.current;
    const room = sessionIdRef.current;
    if (!socket?.connected || !room) return Promise.resolve("Reconnect before saving your intention.");
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve("Couldn't confirm the change. Retry or return to this tab to refresh."), 5000);
      send(socket, (response) => {
        clearTimeout(timer);
        if (sessionIdRef.current !== room) return resolve("You have left that room.");
        resolve(response?.ok ? null : response?.message ?? "Couldn't save your intention. Try again.");
      });
    });
  };

  return {
    // World & pet. myWorld is read-only to callers: the world is the server's,
    // and a setter here is a way to put the client back in charge of it.
    reactions,
    sendReaction: (reaction: ReactionType, target?: "companion") => new Promise<string | null>((resolve) => {
      const socket = socketRef.current;
      const room = sessionIdRef.current;
      if (!socket?.connected || !room) return resolve("Reconnect before sending a reaction.");
      const timer = setTimeout(() => resolve("Couldn't confirm your reaction. Try again."), 5000);
      socket.emit("send_reaction", { sessionId: room, reaction, ...(target ? { target } : {}) }, (response) => {
        clearTimeout(timer);
        resolve(sessionIdRef.current !== room ? "You have left that room." : response?.ok ? null : response?.message ?? "Couldn't send your reaction.");
      });
    }),
    myPetName,
    partnerPetName: companionName(partnerPet, partnerEntry?.[1].petName),
    setMyPetName: (name: string) => new Promise<string | null>((resolve) => {
      const normalized = normalizeCompanionName(name);
      const owner = profile?.id;
      const pet = myPetRef.current;
      const room = sessionIdRef.current;
      const socket = socketRef.current;
      if (normalized === null) return resolve("Use a name of 24 characters or fewer.");
      if (!pet || !room || !socket?.connected) return resolve("Reconnect with a companion before renaming it.");
      let settled = false;
      const timer = setTimeout(() => { settled = true; resolve("Couldn't confirm the name. Try again."); }, 5000);
      socket.emit("set_pet_name", { sessionId: room, name: normalized }, response => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (profileRef.current?.id !== owner || sessionIdRef.current !== room || myPetRef.current !== pet) return resolve("Your companion changed. Try again.");
        if (!response?.ok) return resolve(response?.message ?? "Couldn't save the name.");
        savePetName(pet, normalized);
        myPetNameRef.current = companionName(pet, normalized);
        resolve(null);
      });
    }),
    intentions,
    setIntention: (text: string) => intentionRequest((socket, respond) => socket.emit("set_intention", { sessionId: sessionIdRef.current, text }, respond)),
    resolveIntention: (round: number, action: "done" | "undo" | "carry") => intentionRequest((socket, respond) => socket.emit("resolve_intention", { sessionId: sessionIdRef.current, round, action }, respond)),
    myWorld,
    myPet,
    myPetStage,
    myPetAccessory,
    setMyPetAccessory: (accessory: PetAccessory | null) => new Promise<string | null>((resolve) => {
      const owner = profileRef.current?.id;
      const room = sessionIdRef.current;
      const socket = socketRef.current;
      if (!owner || !room || !socket?.connected) return resolve("Reconnect before changing accessories.");
      let settled = false;
      const timer = setTimeout(() => { settled = true; resolve("Couldn't confirm the accessory. Try again."); }, 5000);
      socket.emit("set_pet_accessory", { sessionId: room, accessory }, (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (profileRef.current?.id !== owner || sessionIdRef.current !== room) return resolve("You have left that room.");
        if (!response?.ok) return resolve(response?.message ?? "Couldn't change the accessory.");
        writePetAccessoryPreference(owner, accessory);
        resolve(null);
      });
    }),
    companionFocusSeconds,
    companionGrewTo,
    retryCompanionProgress: () => socketRef.current?.emit("request_companion_progress"),
    dismissCompanionGrowth: () => setCompanionGrewTo(null),
    setMyPet,
    // Session config
    timerMode,
    setTimerMode,
    focusDuration,
    setFocusDuration,
    breakDuration,
    setBreakDuration,
    // Game state
    breakExtension,
    requestBreakExtension: (proposalId?: string, accept?: boolean) => new Promise<string | null>((resolve) => {
      const socket = socketRef.current;
      const room = sessionIdRef.current;
      const start = breakStartRef.current;
      const owner = profileRef.current?.id;
      if (!socket?.connected || !room || start === null) return resolve("Reconnect during the break before answering.");
      let settled = false;
      const timer = setTimeout(() => {
        settled = true;
        if (sessionIdRef.current === room && breakStartRef.current === start && profileRef.current?.id === owner && socket.connected) socket.emit("request_sync");
        resolve("Couldn't confirm the request. The room will refresh its current state.");
      }, 5000);
      const respond = (response: IntentionResponse) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (sessionIdRef.current !== room || breakStartRef.current !== start || profileRef.current?.id !== owner) return resolve("That break has ended or changed.");
        resolve(response?.ok ? null : response?.message ?? "Couldn't confirm the request.");
      };
      if (proposalId !== undefined && typeof accept === "boolean") socket.emit("respond_break_extension", { sessionId: room, phaseStartTime: start, proposalId, accept }, respond);
      else socket.emit("request_break_extension", { sessionId: room, phaseStartTime: start }, respond);
    }),
    serverMode,
    completedRounds,
    roundRecap,
    phase,
    phaseStartTime,
    sessionStarted,
    myId,
    socketRef,
    connectionState,
    reconnect,
    // Derived
    timeLeft,
    flowElapsed,
    focusProgress,
    returningProgress,
    phaseProgress,
    partner,
    partnerName,
    partnerUserId,
    partnerPet,
    partnerPetStage,
    partnerPetAccessory,
    partnerDisconnected,
    playerCount,
    // Session actions
    sessionId,
    resumeSessionId,
    consumeResumeSession,
    createSession,
    joinSession,
    joinShareInvite,
    createShareInvite,
    leaveSession,
    startSession,
    goAgain,
    finishFlowFocus,
    stopSession,
    sendInvite,
    // Invite state
    pendingInvite,
    dismissInvite,
    sessionError,
    focusSaveStatus,
    clearSessionError: useCallback(() => setSessionError(null), []),
    inviteSentName,
  };
}
