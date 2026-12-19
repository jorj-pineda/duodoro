import { isPetAccessory, type PetAccessory } from "./petAccessories";

// The owner's choice, saved per account in this browser and sent when joining
// a room. The server decides what is actually worn from saved focus.
const fallback = new Map<string, PetAccessory | null>();
const storageKey = (userId: string) => `duodoro:companion-accessory:${userId}`;

export function readPetAccessoryPreference(userId: string | undefined): PetAccessory | null {
  if (!userId) return null;
  const key = storageKey(userId);
  if (fallback.has(key)) return fallback.get(key)!;
  try {
    const value = localStorage.getItem(key);
    return isPetAccessory(value) ? value : null;
  } catch { return null; }
}

export function writePetAccessoryPreference(userId: string, value: PetAccessory | null): void {
  const key = storageKey(userId);
  try {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    fallback.delete(key);
  } catch { fallback.set(key, value); }
}
