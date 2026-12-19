import type { PetAccessory } from './socketContract';
export interface PetAccessoryInfo {
  readonly id: PetAccessory;
  readonly label: string;
  readonly unlockSeconds: number;
}
export const PET_ACCESSORIES: readonly PetAccessoryInfo[];
export function isPetAccessory(value: unknown): value is PetAccessory;
/** Earned accessories for a saved total, or null when the total is unknown. */
export function earnedPetAccessories(focusSeconds: number | null | undefined): PetAccessory[] | null;
export function wornPetAccessory(choice: PetAccessory | null | undefined, focusSeconds: number | null | undefined): PetAccessory | null;
