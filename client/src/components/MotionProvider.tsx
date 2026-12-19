"use client";
import { LazyMotion, MotionConfig, domAnimation } from "framer-motion";

/** Loads the animation features every `m` component uses and makes those
 *  animations respect the OS prefers-reduced-motion setting. */
export default function MotionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>{children}</LazyMotion>
    </MotionConfig>
  );
}
