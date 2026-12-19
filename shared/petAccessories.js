// Wearable companion accessories, unlocked by the saved completed focus that
// already grows the companion (`total_focus_seconds`: solo and duo, past
// rounds included). Nothing is stored: what a companion wears is derived from
// the owner's choice and that total, so a failed total read earns nothing.
const PET_ACCESSORIES = Object.freeze([
  Object.freeze({ id: 'sprout', label: 'Sprout', unlockSeconds: 25 * 60 }),
  Object.freeze({ id: 'bow', label: 'Bow', unlockSeconds: 3 * 60 * 60 }),
  Object.freeze({ id: 'crown', label: 'Crown', unlockSeconds: 15 * 60 * 60 }),
]);

function isPetAccessory(value) {
  return PET_ACCESSORIES.some((accessory) => accessory.id === value);
}

function earnedPetAccessories(focusSeconds) {
  if (!Number.isFinite(focusSeconds) || focusSeconds < 0) return null;
  return PET_ACCESSORIES.filter((accessory) => focusSeconds >= accessory.unlockSeconds).map((accessory) => accessory.id);
}

function wornPetAccessory(choice, focusSeconds) {
  return earnedPetAccessories(focusSeconds)?.includes(choice) ? choice : null;
}

module.exports = { PET_ACCESSORIES, isPetAccessory, earnedPetAccessories, wornPetAccessory };
