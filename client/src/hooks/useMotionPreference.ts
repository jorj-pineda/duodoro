"use client";
import { useSyncExternalStore } from "react";

const motionQuery = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (notify: () => void) => {
  const media = window.matchMedia?.(motionQuery);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
};
const reduced = () => window.matchMedia?.(motionQuery).matches ?? false;
const serverReduced = () => true;

export function useMotionPreference() {
  return useSyncExternalStore(subscribeMotion, reduced, serverReduced);
}
