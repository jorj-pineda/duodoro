"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { AvatarConfig } from "@/lib/avatarData";
import type { PetType } from "@/lib/types";
import type { PetAccessory } from "@/lib/petAccessories";
import type { DuodoroSocket } from "@/lib/socketContract";

const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";

// Tells the server which connections came from this page load, so that a dead
// one it has not dropped yet cannot take the seat back from the live one.
const PAGE_ID = `${Date.now()}-${Math.random()}`;

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";

interface ConnectionOptions {
  /** The signed-in account. No socket exists without one. */
  userId: string | null;
  getResumeSnapshot: () => {
    sessionId: string;
    avatar: AvatarConfig | null;
    displayName: string;
    pet: PetType | null;
    petName?: string | null;
    petAccessory?: PetAccessory | null;
  } | null;
  registerSocketHandlers: (socket: DuodoroSocket) => void;
}

export function useSessionConnection({
  userId,
  getResumeSnapshot,
  registerSocketHandlers,
}: ConnectionOptions) {
  const [myId, setMyId] = useState("");
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  // A new account starts from a fresh connection, never the last one's state.
  const [connectedUser, setConnectedUser] = useState(userId);
  if (connectedUser !== userId) {
    setConnectedUser(userId);
    setMyId("");
    setConnectionState("connecting");
  }
  const socketRef = useRef<DuodoroSocket | null>(null);
  const reconnectRef = useRef<() => void>(() => {});
  const [sb] = useState(getSupabase);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let detachResume = () => {};

    async function connectSocket() {
      // Imported here so signed-out visitors never download the socket client.
      const loaded = await Promise.all([sb.auth.getSession(), import("socket.io-client")]).catch(() => null);
      if (cancelled) return;
      if (!loaded) {
        setConnectionState("offline");
        reconnectRef.current = () => {
          reconnectRef.current = () => {};
          setConnectionState("connecting");
          void connectSocket();
        };
        return;
      }
      const [{ data: { session } }, { io }] = loaded;

      const socket = io(SOCKET_URL, {
        reconnection: true,
        // Twenty attempts outlast the server's 60-second slot grace even with
        // Socket.IO's capped backoff. Visibility and online events recover a
        // longer outage after the automatic retry budget is exhausted.
        reconnectionAttempts: 20,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        auth: { token: session?.access_token ?? "", page: PAGE_ID },
      }) as DuodoroSocket;
      socketRef.current = socket;

      let authRecoveryAttempted = false;
      let authenticationExpired = false;
      let refreshInFlight: Promise<void> | null = null;

      const refreshAndReconnect = () => {
        if (refreshInFlight) return refreshInFlight;
        setConnectionState("reconnecting");
        refreshInFlight = (async () => {
          try {
            const { data: { session: fresh }, error } =
              await sb.auth.refreshSession();
            if (cancelled) return;
            if (error || !fresh?.access_token) {
              setConnectionState("offline");
              return;
            }
            socket.auth = { token: fresh.access_token, page: PAGE_ID };
            if (!socket.connected) socket.connect();
          } catch {
            if (!cancelled) setConnectionState("offline");
          }
        })().finally(() => {
          refreshInFlight = null;
        });
        return refreshInFlight;
      };

      socket.on("connect_error", (error) => {
        if (
          error.message !== "Invalid or expired token" &&
          error.message !== "Authentication required"
        ) {
          if (!socket.active) setConnectionState("offline");
          return;
        }
        // Middleware rejection disables Socket.IO's automatic reconnection.
        // One refresh and explicit connect is enough per connection attempt;
        // a second rejection waits for the user's Retry action.
        if (authRecoveryAttempted) {
          setConnectionState("offline");
          return;
        }
        authRecoveryAttempted = true;
        void refreshAndReconnect();
      });

      socket.on("authentication_expired", () => { authenticationExpired = true; });

      socket.on("connect", () => {
        authenticationExpired = false;
        authRecoveryAttempted = false;
        setMyId(socket.id ?? "");
        setConnectionState("connected");
      });
      socket.on("disconnect", (reason) => {
        if (cancelled) return;
        if (reason === "io server disconnect" && authenticationExpired) {
          authenticationExpired = false;
          authRecoveryAttempted = true;
          void refreshAndReconnect();
          return;
        }
        setConnectionState(reason === "io server disconnect" ? "offline" : "reconnecting");
      });
      socket.io.on("reconnect_failed", () => setConnectionState("offline"));

      registerSocketHandlers(socket);

      socket.on("connect", () => socket.emit("request_focus_save_status"));

      const rejoinIfNeeded = () => {
        const snapshot = getResumeSnapshot();
        if (!snapshot?.avatar) return;
        socket.emit("join_session", { ...snapshot, avatar: snapshot.avatar });
      };

      const reconnectNow = async () => {
        if (socket.connected) return;
        if (!refreshInFlight) authRecoveryAttempted = true;
        await refreshAndReconnect();
      };

      reconnectRef.current = () => void reconnectNow();

      const onVisibility = () => {
        if (document.visibilityState !== "visible") return;
        if (!socket.connected) {
          void reconnectNow();
          return;
        }
        if (getResumeSnapshot()) socket.emit("request_sync");
        socket.emit("request_focus_save_status");
      };
      const onOnline = () => {
        if (!socket.connected) void reconnectNow();
      };

      // Plain connect covers automatic and manually-triggered reconnects.
      socket.on("connect", rejoinIfNeeded);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("online", onOnline);
      detachResume = () => {
        socket.off("connect", rejoinIfNeeded);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("online", onOnline);
      };
    }

    void connectSocket();
    return () => {
      cancelled = true;
      detachResume();
      reconnectRef.current = () => {};
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [userId, getResumeSnapshot, registerSocketHandlers, sb]);

  const reconnect = useCallback(() => reconnectRef.current(), []);
  return { socketRef, myId, connectionState, reconnect };
}
