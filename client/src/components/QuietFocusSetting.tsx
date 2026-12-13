"use client";

import RoomChoice from "./RoomChoice";
import { useState } from "react";
import { useQuietFocus } from "@/hooks/useQuietFocus";

export default function QuietFocusSetting({ userId }: { userId: string }) {
  const { enabled, setEnabled } = useQuietFocus(userId);
  const [temporary, setTemporary] = useState(false);
  return (
    <RoomChoice>
      <label className="flex items-center justify-center gap-2 min-h-11 cursor-pointer text-xs font-semibold text-muted">
        <input aria-describedby="quiet-help" type="checkbox" checked={enabled} onChange={event => setTemporary(!setEnabled(event.target.checked))}
          className="h-4 w-4 accent-accent" />
        Quiet focus mode
      </label>
      <p id="quiet-help" role="tooltip" className="room-help">Hide extra controls until your break.</p>
      {temporary && <p role="status" className="text-center text-xs text-muted mt-1">Browser storage is unavailable. Check Preferences across devices for account sync status.</p>}
    </RoomChoice>
  );
}
