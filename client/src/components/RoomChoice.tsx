"use client";

import { useEffect, useState, type ReactNode } from "react";

export default function RoomChoice({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const showing = hovered || focused;

  useEffect(() => {
    if (!showing) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setHovered(false);
        setFocused(false);
      }
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [showing]);

  return (
    <div className={`room-choice w-full max-w-xs ${className}`} data-help={showing}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={event => setFocused(event.target.matches(":focus-visible"))}
      onBlur={() => setFocused(false)}>
      {children}
    </div>
  );
}
