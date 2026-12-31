"use client";

import { useModalAccessibility } from "@/hooks/useModalAccessibility";
import Button from "./Button";

export type InviteLink = { step: "offer" } | { step: "creating" } | { step: "ready"; url: string; createdAt: number };

/**
 * Offers a link when the invited friend is offline. Copying is its own step:
 * browsers may refuse the clipboard once a tap has waited on the network.
 */
export default function InviteLinkDialog({
  link,
  onCreate,
  onCopy,
  onClose,
}: {
  link: InviteLink;
  onCreate: () => void;
  onCopy: (url: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useModalAccessibility<HTMLDivElement>(true, onClose);
  const ready = link.step === "ready";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-link-title"
        aria-describedby="invite-link-text"
        tabIndex={-1}
        className="bg-surface border border-line rounded-2xl p-6 max-w-xs w-full shadow-2xl text-center space-y-4"
      >
        <h2 id="invite-link-title" className="text-ink font-bold text-sm">
          {ready ? "Your invite link is ready" : "Your friend may be offline"}
        </h2>
        <p id="invite-link-text" role="status" className="text-muted text-sm">
          {ready
            ? "Send it to your friend. It works once, for 15 minutes, while your room is open."
            : "You can send them an invite link instead. This opens a room for you both."}
        </p>
        <div className="flex gap-3">
          <Button data-autofocus variant="surface" size="sm" className="flex-1" onClick={onClose}>
            {ready ? "Close" : "Not now"}
          </Button>
          {link.step === "ready" ? (
            <Button variant="go" size="sm" className="flex-1" onClick={() => onCopy(link.url)}>
              Copy link
            </Button>
          ) : (
            <Button variant="go" size="sm" className="flex-1" disabled={link.step === "creating"} onClick={onCreate}>
              {link.step === "creating" ? "Creating link…" : "Create link"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
