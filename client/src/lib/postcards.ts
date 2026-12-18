import type { PixelMap, PixelPalette } from "@/components/PixelSprite";
import type { Database } from "./database.types";
import {
  HEART_STAMP,
  HEART_STAMP_PALETTE,
  MOON_STAMP,
  MOON_STAMP_PALETTE,
  SPROUT_STAMP,
  SPROUT_STAMP_PALETTE,
  SUN_STAMP,
  SUN_STAMP_PALETTE,
} from "./uiSprites";

type PostcardRow = Database["public"]["Tables"]["postcards"]["Row"];

/** Keys match the `postcards.stamp` constraint in the database. */
export const POSTCARD_STAMPS = {
  heart: { label: "Heart", map: HEART_STAMP, palette: HEART_STAMP_PALETTE },
  sprout: { label: "Sprout", map: SPROUT_STAMP, palette: SPROUT_STAMP_PALETTE },
  moon: { label: "Moon", map: MOON_STAMP, palette: MOON_STAMP_PALETTE },
  sun: { label: "Sun", map: SUN_STAMP, palette: SUN_STAMP_PALETTE },
} satisfies Record<string, { label: string; map: PixelMap; palette: PixelPalette }>;
export type PostcardStamp = keyof typeof POSTCARD_STAMPS;
export const STAMP_IDS = Object.keys(POSTCARD_STAMPS) as PostcardStamp[];

export const POSTCARD_MAX_CHARACTERS = 200;
export const POSTCARD_MAX_LINES = 6;

/** A card still in the signed-in user's inbox. */
export type Postcard = Pick<PostcardRow, "id" | "sender_id" | "created_at" | "read_at"> & {
  stamp: PostcardStamp;
  message: string;
};

export type PostcardDraft = { id: string; recipientId: string; stamp: PostcardStamp; message: string };

const isTime = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const isStamp = (value: unknown): value is PostcardStamp =>
  typeof value === "string" && Object.hasOwn(POSTCARD_STAMPS, value);

export function readPostcard(value: unknown, userId: string): Postcard | null {
  if (!value || typeof value !== "object") return null;
  const { id, sender_id, recipient_id, stamp, message, created_at, read_at, dismissed_at } = value as Partial<PostcardRow>;
  if (typeof id !== "string" || typeof sender_id !== "string" || recipient_id !== userId || sender_id === userId
    || !isStamp(stamp) || typeof message !== "string" || !message || !isTime(created_at)
    || (read_at !== null && !isTime(read_at)) || dismissed_at !== null) return null;
  return { id, sender_id, stamp, message, created_at, read_at };
}

// The database applies the same trimming and rules; checking here first gives a
// specific message before anything is sent.
export function normalizePostcardMessage(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/^[ \n]+|[ \n]+$/g, "");
}

export function postcardMessageProblem(message: string): string | null {
  if (!message) return "Write a short message first.";
  if ([...message].length > POSTCARD_MAX_CHARACTERS) return `Keep it to ${POSTCARD_MAX_CHARACTERS} characters.`;
  if (message.split("\n").length > POSTCARD_MAX_LINES) return `Keep it to ${POSTCARD_MAX_LINES} lines.`;
  if (/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(message)) return "Use plain text only.";
  return null;
}
