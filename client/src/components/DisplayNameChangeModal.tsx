"use client";
import { useState } from "react";
import { m } from "framer-motion";
import { useModalAccessibility } from "@/hooks/useModalAccessibility";

interface Props {
  open: boolean;
  currentName: string;
  changedAt: string | null;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

function getCooldownText(changedAt: string | null): string | null {
  if (!changedAt) return null;
  const unlockAt = new Date(changedAt).getTime() + 7 * 24 * 60 * 60 * 1000;
  const remaining = unlockAt - Date.now();
  if (remaining <= 0) return null;
  const days = Math.ceil(remaining / (24 * 60 * 60 * 1000));
  return `Available in ${days} day${days === 1 ? "" : "s"}`;
}

export default function DisplayNameChangeModal(props: Props) {
  return props.open ? <DisplayNameChangeDialog {...props} /> : null;
}

function DisplayNameChangeDialog({
  currentName,
  changedAt,
  onSubmit,
  onClose,
}: Omit<Props, "open">) {
  const dialogRef = useModalAccessibility<HTMLDivElement>(true, onClose);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const cooldown = getCooldownText(changedAt);

  const handleSubmit = async () => {
    const trimmed = value.trim();
    if (trimmed.length < 1 || trimmed.length > 50) {
      setError("Must be 1-50 characters");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSubmit(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change display name");
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/50"
        onClick={onClose}
      />
      <m.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="display-name-modal-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-surface border border-line rounded-2xl p-6 shadow-2xl w-[calc(100vw-1rem)] sm:w-80"
      >
        <h3 id="display-name-modal-title" className="font-display text-ink tracking-wide text-base mb-1">
          Change display name
        </h3>
        <p className="text-faint text-xs mb-4">
          Current: {currentName}
        </p>
        {cooldown ? (
          <>
            <p className="text-gold text-xs mb-4">{cooldown}</p>
            <button
              onClick={onClose}
              className="w-full text-muted hover:text-ink text-sm py-3 sm:py-2 rounded-xl transition-colors"
            >
              Close
            </button>
          </>
        ) : (
          <>
            <input
              aria-label="New display name"
              aria-describedby={`display-name-modal-help${error ? " display-name-modal-error" : ""}`}
              className={`w-full px-3 py-3 sm:py-2 bg-raise border rounded-lg text-ink text-sm placeholder-faint focus:outline-none transition-colors mb-1 ${
                error
                  ? "border-danger focus:border-danger"
                  : "border-line focus:border-accent"
              }`}
              placeholder="New display name"
              value={value}
              onChange={(e) => {
                setValue(e.target.value.slice(0, 50));
                setError("");
              }}
              maxLength={50}
              onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              autoFocus
            />
            <p id="display-name-modal-help" className="text-faint text-[10px] mb-3">
              1-week cooldown after changing.
            </p>
            {error && (
              <p id="display-name-modal-error" role="alert" className="text-danger text-xs mb-3">{error}</p>
            )}
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="flex-1 text-muted hover:text-ink text-sm py-3 sm:py-2 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmit}
                disabled={submitting || value.trim().length < 1}
                className="flex-1 bg-accent hover:brightness-105 text-white font-bold text-sm py-3 sm:py-2 rounded-xl transition-all disabled:opacity-40"
              >
                {submitting ? "..." : "Confirm"}
              </button>
            </div>
          </>
        )}
      </m.div>
    </>
  );
}
