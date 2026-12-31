"use client";
import { useState } from "react";
import WorldPortrait from "./WorldPortrait";
import {
  SKIN_COLORS,
  HAIR_COLORS,
  OUTFIT_COLORS,
  HAIR_STYLES,
  EYE_STYLES,
  HAIR_STYLE_LABELS,
  EYE_STYLE_LABELS,
  DEFAULT_AVATAR,
  type AvatarConfig,
  type EyeStyle,
} from "@/lib/avatarData";

interface Props {
  onSave: (config: AvatarConfig, displayName: string, username?: string) => void;
  initialConfig?: AvatarConfig;
  initialDisplayName?: string;
  /** The tag of a username already chosen. It can only be chosen once. */
  claimedTag?: string;
  /** When provided, shows a back button (edit mode, not first setup) */
  onBack?: () => void;
}

function ColorSwatch({
  colors,
  selected,
  onSelect,
}: {
  colors: { label: string; hex: string }[];
  selected: string;
  onSelect: (hex: string) => void;
}) {
  return (
    <div className="flex gap-2 flex-wrap">
      {colors.map(({ hex, label }) => (
        <button
          key={hex}
          title={label}
          aria-label={label}
          aria-pressed={selected === hex}
          onClick={() => onSelect(hex)}
          className="w-11 h-11 sm:w-7 sm:h-7 rounded border-2 transition-all"
          style={{
            backgroundColor: hex,
            borderColor: selected === hex ? "var(--surface)" : "transparent",
            boxShadow: selected === hex ? "0 0 0 2px var(--accent)" : undefined,
          }}
        />
      ))}
    </div>
  );
}

function CycleRow<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (v: T) => void;
}) {
  const idx = options.indexOf(value);
  const prev = () =>
    onChange(options[(idx - 1 + options.length) % options.length]);
  const next = () => onChange(options[(idx + 1) % options.length]);

  return (
    <div className="flex items-center justify-between bg-raise px-3 py-2 rounded-lg">
      <span className="text-muted text-xs font-bold w-14">{label}</span>
      <div className="flex items-center gap-2">
        <button
          onClick={prev}
          aria-label={`Previous ${label.toLowerCase()}`}
          className="w-10 h-10 flex items-center justify-center bg-line hover:bg-faint rounded text-ink font-bold text-lg sm:text-sm transition-colors"
        >
          ‹
        </button>
        <span className="w-20 text-center text-xs text-ink">
          {labels[value]}
        </span>
        <button
          onClick={next}
          aria-label={`Next ${label.toLowerCase()}`}
          className="w-10 h-10 flex items-center justify-center bg-line hover:bg-faint rounded text-ink font-bold text-lg sm:text-sm transition-colors"
        >
          ›
        </button>
      </div>
    </div>
  );
}

export default function AvatarCreator({
  onSave,
  initialConfig,
  initialDisplayName,
  claimedTag,
  onBack,
}: Props) {
  const [config, setConfig] = useState<AvatarConfig>(
    initialConfig ?? DEFAULT_AVATAR,
  );
  const [displayName, setDisplayName] = useState(initialDisplayName ?? "");
  const [username, setUsername] = useState("");
  const [usernameError, setUsernameError] = useState("");

  const set = <K extends keyof AvatarConfig>(key: K, value: AvatarConfig[K]) =>
    setConfig((prev) => ({ ...prev, [key]: value }));

  const isEditing = !!onBack;

  return (
    <div className="grid w-full max-w-5xl items-center gap-7 md:grid-cols-2 md:gap-14">
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-semibold text-accent">Duodoro</h1>
        <h2 className="font-display text-4xl font-bold leading-none text-ink sm:text-5xl">
          {isEditing ? "Edit character" : "Design your hero"}
        </h2>
        <div className="pixel-frame overflow-hidden bg-surface">
          <div className="h-40 sm:h-72">
            <WorldPortrait worldId="forest" avatar={config} />
          </div>
          <p className="truncate border-t-2 border-ink px-4 py-3 font-display text-xl text-ink">
            {displayName.trim() || "Your character"}
          </p>
        </div>
      </div>
      <div className="min-w-0 rounded-xl border border-line bg-surface p-5 sm:p-7">
        {/* ── Display Name & Username ── */}
        {!isEditing && (
          <>
            <div className="mb-4">
              <p className="text-faint text-xs font-semibold uppercase tracking-wider mb-2">
                Your name
              </p>
              <input
                aria-label="Display name"
                className="w-full px-3 py-2 bg-raise border border-line rounded-lg text-ink text-sm placeholder-faint focus:outline-none focus:border-accent transition-colors"
                placeholder="e.g. Jorge"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={24}
              />
            </div>
            <div className="mb-4">
              <p className="text-faint text-xs font-semibold uppercase tracking-wider mb-2">
                Username
              </p>
              {claimedTag ? (
                <p className="text-ink text-sm font-mono">@{claimedTag}</p>
              ) : (
                <>
                  <input
                    aria-label="Username"
                    className={`w-full px-3 py-2 bg-raise border rounded-lg text-ink text-sm font-mono placeholder-faint focus:outline-none transition-colors ${
                      usernameError ? "border-danger focus:border-danger" : "border-line focus:border-accent"
                    }`}
                    placeholder="e.g. jorji"
                    value={username}
                    onChange={(e) => {
                      const val = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "");
                      setUsername(val);
                      if (val && (val.length < 3 || val.length > 20)) {
                        setUsernameError("Must be 3-20 characters");
                      } else {
                        setUsernameError("");
                      }
                    }}
                    maxLength={20}
                  />
                  <p className="text-faint text-[10px] mt-1">
                    Lowercase letters, numbers, underscores. A #tag will be added automatically.
                  </p>
                  {usernameError && (
                    <p className="text-danger text-xs mt-1">{usernameError}</p>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {/* ── Controls ── */}
        <div className="space-y-3 text-sm mb-5">
          <CycleRow
            label="HAIR"
            options={HAIR_STYLES}
            labels={HAIR_STYLE_LABELS}
            value={config.hairStyle}
            onChange={(v) => set("hairStyle", v)}
          />
          <CycleRow
            label="EYES"
            options={EYE_STYLES}
            labels={EYE_STYLE_LABELS}
            value={config.eyeStyle}
            onChange={(v) => set("eyeStyle", v as EyeStyle)}
          />
        </div>

        {/* ── Color Pickers ── */}
        <div className="space-y-3 mb-6">
          <div>
            <p className="text-faint text-xs font-semibold uppercase tracking-wider mb-2">
              Skin
            </p>
            <ColorSwatch
              colors={SKIN_COLORS}
              selected={config.skinColor}
              onSelect={(hex) => set("skinColor", hex)}
            />
          </div>
          <div>
            <p className="text-faint text-xs font-semibold uppercase tracking-wider mb-2">
              Hair color
            </p>
            <ColorSwatch
              colors={HAIR_COLORS}
              selected={config.hairColor}
              onSelect={(hex) => set("hairColor", hex)}
            />
          </div>
          <div>
            <p className="text-faint text-xs font-semibold uppercase tracking-wider mb-2">
              Outfit
            </p>
            <ColorSwatch
              colors={OUTFIT_COLORS}
              selected={config.outfitColor}
              onSelect={(hex) => set("outfitColor", hex)}
            />
          </div>
        </div>

        <button
          onClick={() => onSave(config, displayName.trim(), !isEditing && !claimedTag && username ? username : undefined)}
          className="w-full bg-ink hover:opacity-90 text-bg font-display text-lg py-3 px-4 rounded-lg transition-all tracking-wide"
        >
          {isEditing ? "Save changes →" : "Ready to focus →"}
        </button>

        {onBack && (
          <button
            onClick={onBack}
            className="w-full mt-3 text-muted hover:text-ink text-sm transition-colors"
          >
            ← Cancel
          </button>
        )}
      </div>
    </div>
  );
}
