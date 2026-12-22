"use client";
import { useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};
const visible = () => document.visibilityState === "visible";
const serverVisible = () => false;

/** Whether the tab is on screen. False on the server and during hydration. */
export function usePageVisible() {
  return useSyncExternalStore(subscribe, visible, serverVisible);
}
