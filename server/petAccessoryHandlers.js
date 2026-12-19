const { parseSetPetAccessory } = require('./payloadParsers');
const { refreshPetAccessory } = require('./session');
const { earnedPetAccessories } = require('../shared/petAccessories');

function registerPetAccessoryHandlers({ socket, io, onPayload, getSession, allow }) {
  onPayload(socket, 'set_pet_accessory', (payload, respond) => {
    if (typeof respond !== 'function') return;
    const parsed = parseSetPetAccessory(payload);
    if (!parsed.ok) return respond({ ok: false, message: 'Choose one of the listed accessories.' });
    const { sessionId, accessory } = parsed.value;
    const session = getSession(sessionId);
    const player = session?.players[socket.id];
    if (!socket.userId || player?.userId !== socket.userId) return respond({ ok: false, message: 'Rejoin the room before changing accessories.' });
    if (!allow()) return respond({ ok: false, message: 'Wait a moment before changing accessories again.' });
    const earned = earnedPetAccessories(player.focusSeconds);
    if (accessory && !earned) return respond({ ok: false, message: "Couldn't check your saved focus. Try again." });
    if (accessory && !earned.includes(accessory)) return respond({ ok: false, message: 'Keep focusing to unlock that accessory.' });
    player.petAccessoryChoice = accessory;
    if (refreshPetAccessory(player)) {
      io.to(session.id).emit('pet_accessory_changed', { sessionId: session.id, playerId: socket.id, petAccessory: player.petAccessory });
    }
    respond({ ok: true, accessory: player.petAccessory });
  });
}
module.exports = { registerPetAccessoryHandlers };
