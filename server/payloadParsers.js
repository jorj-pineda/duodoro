const { companionName, normalizeCompanionName } = require('../shared/companionNames');
const { isPetAccessory } = require('../shared/petAccessories');
// Pure parsers for every client-originated Socket.IO payload. The transport
// boundary already rejects non-object containers; these functions validate and
// normalize fields without reading live session state or performing I/O.

const MAX_DISPLAY_NAME = 50;
const MAX_FOCUS = 120 * 60;
const MAX_BREAK = 60 * 60;

const VALID_HAIR_STYLES = ['bob', 'mohawk', 'long', 'spiky', 'bald'];
const VALID_EYE_STYLES = ['normal', 'anime', 'sleepy'];
const VALID_PETS = ['cat', 'dog', 'dragon', 'rabbit'];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function valid(value) {
  return { ok: true, value };
}

function invalid(reason) {
  return { ok: false, reason };
}

function parsePet(pet) {
  return VALID_PETS.includes(pet) ? pet : null;
}

// Membership payloads carry the owner's saved choice. Older clients omit it
// and unknown values are dropped, never rejected, so a join still succeeds.
function parsePetAccessory(petAccessory) {
  return isPetAccessory(petAccessory) ? petAccessory : null;
}

function parseDisplayName(displayName, fallback) {
  return (typeof displayName === 'string' ? displayName : fallback)
    .slice(0, MAX_DISPLAY_NAME);
}

function parseAvatar(avatar) {
  if (!avatar || typeof avatar !== 'object' || Array.isArray(avatar)) return null;
  const { skinColor, hairStyle, hairColor, eyeStyle, outfitColor } = avatar;
  if (!HEX_COLOR.test(skinColor) ||
      !HEX_COLOR.test(hairColor) ||
      !HEX_COLOR.test(outfitColor)) return null;
  if (!VALID_HAIR_STYLES.includes(hairStyle) ||
      !VALID_EYE_STYLES.includes(eyeStyle)) return null;
  return { skinColor, hairStyle, hairColor, eyeStyle, outfitColor };
}

function parseDeleteAccount(payload) {
  return payload.confirmation === 'DELETE'
    ? valid({ confirmation: 'DELETE' })
    : invalid('confirmation');
}

// As many friends as the app can load: max_rows in supabase/config.toml. That
// many ids is about 39 KB, within the socket's 100 KB limit.
const MAX_FRIEND_IDS = 1000;

function parseOnlineFriends(payload) {
  const { friendIds } = payload;
  if (!Array.isArray(friendIds) || friendIds.length > MAX_FRIEND_IDS ||
      friendIds.some((id) => typeof id !== 'string')) {
    return invalid('friend_ids');
  }
  return valid({ friendIds });
}

function parseSendInvite(payload) {
  if (typeof payload.targetUserId !== 'string' || !payload.targetUserId) {
    return invalid('target_user_id');
  }
  return valid({
    targetUserId: payload.targetUserId,
    sessionId: typeof payload.sessionId === 'string' ? payload.sessionId : null,
    fromName: parseDisplayName(payload.fromName, 'Someone'),
  });
}

function parseRequestId(value) {
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function parseCreateSession(payload) {
  const avatar = parseAvatar(payload.avatar);
  if (!avatar) return invalid('avatar');
  return valid({
    avatar,
    displayName: parseDisplayName(payload.displayName, 'Player'),
    pet: parsePet(payload.pet),
    petName: companionName(parsePet(payload.pet), payload.petName),
    petAccessory: parsePetAccessory(payload.petAccessory),
    requestId: parseRequestId(payload.requestId),
  });
}

function parseShareInvite(payload) {
  return typeof payload.sessionId === 'string'
    ? valid({ sessionId: payload.sessionId })
    : invalid('session_id');
}

function parseJoinSession(payload) {
  const avatar = parseAvatar(payload.avatar);
  if (!avatar) return invalid('avatar');

  const joiningByLink = typeof payload.shareToken === 'string';
  if (joiningByLink &&
      (payload.shareToken.length < 20 || payload.shareToken.length > 128)) {
    return invalid('share_token');
  }
  if (!joiningByLink && typeof payload.sessionId !== 'string') {
    return invalid('session_id');
  }

  return valid({
    sessionId: joiningByLink ? null : payload.sessionId,
    shareToken: joiningByLink ? payload.shareToken : null,
    joiningByLink,
    avatar,
    displayName: parseDisplayName(payload.displayName, 'Player'),
    pet: parsePet(payload.pet),
    petName: companionName(parsePet(payload.pet), payload.petName),
    petAccessory: parsePetAccessory(payload.petAccessory),
    requestId: parseRequestId(payload.requestId),
  });
}

function parseStartSession(payload) {
  if (typeof payload.sessionId !== 'string') return invalid('session_id');
  return valid({
    sessionId: payload.sessionId,
    focusDuration: Math.min(
      Math.max(Number(payload.focusDuration) || 25 * 60, 60),
      MAX_FOCUS,
    ),
    breakDuration: Math.min(
      Math.max(Number(payload.breakDuration) || 5 * 60, 30),
      MAX_BREAK,
    ),
    mode: payload.mode === 'flow' ? 'flow' : 'pomodoro',
  });
}

function parseSessionReference(payload) {
  return typeof payload.sessionId === 'string'
    ? valid({ sessionId: payload.sessionId })
    : invalid('session_id');
}

function parseSetPetName(payload) {
  const name = normalizeCompanionName(payload.name);
  if (typeof payload.sessionId !== 'string' || name === null) return invalid('companion_name');
  return valid({ sessionId: payload.sessionId, name });
}

function parseSetPet(payload) {
  if (typeof payload.sessionId !== 'string') return invalid('session_id');
  return valid({ sessionId: payload.sessionId, pet: parsePet(payload.pet), petName: companionName(parsePet(payload.pet), payload.petName) });
}

function parseSetPetAccessory(payload) {
  if (typeof payload.sessionId !== 'string' || (payload.accessory !== null && !isPetAccessory(payload.accessory))) return invalid('pet_accessory');
  return valid({ sessionId: payload.sessionId, accessory: payload.accessory });
}

function parseSetIntention(payload) {
  if (typeof payload.sessionId !== 'string' || typeof payload.text !== 'string' || payload.text.length > 160) return invalid('intention');
  return valid({ sessionId: payload.sessionId, text: payload.text.replace(/\s+/g, ' ').trim() });
}
function parseResolveIntention(payload) {
  if (typeof payload.sessionId !== 'string' || !Number.isSafeInteger(payload.round) || payload.round < 1 ||
      !['done', 'undo', 'carry'].includes(payload.action)) return invalid('intention');
  return valid({ sessionId: payload.sessionId, round: payload.round, action: payload.action });
}

function parseReaction(payload) {
  if (typeof payload.sessionId !== 'string' || !['heart', 'cheer', 'wave'].includes(payload.reaction) || (payload.target !== undefined && payload.target !== 'companion') || (payload.target === 'companion' && payload.reaction !== 'heart')) return invalid('reaction');
  return valid({ sessionId: payload.sessionId, reaction: payload.reaction, target: payload.target });
}

function parseBreakExtension(payload, responding = false) {
  if (typeof payload.sessionId !== 'string' || !Number.isSafeInteger(payload.phaseStartTime) || payload.phaseStartTime < 0) return invalid('break_extension');
  if (responding && (typeof payload.proposalId !== 'string' || payload.proposalId.length !== 36 || typeof payload.accept !== 'boolean')) return invalid('break_extension');
  return valid({ sessionId: payload.sessionId, phaseStartTime: payload.phaseStartTime, proposalId: payload.proposalId, accept: payload.accept });
}

module.exports = {
  parseBreakExtension,
  parseReaction,
  parseSetIntention,
  parseResolveIntention,
  MAX_FOCUS,
  MAX_BREAK,
  parseDeleteAccount,
  parseOnlineFriends,
  parseSendInvite,
  parseCreateSession,
  parseShareInvite,
  parseJoinSession,
  parseStartSession,
  parseSessionReference,
  parseSetPet,
  parseSetPetName,
  parseSetPetAccessory,
};
