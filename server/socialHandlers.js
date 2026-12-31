const { findPlayerByUserId, hasOpenPlayerSlot, inviteUser } = require('./session');
const { parseOnlineFriends, parseSendInvite } = require('./payloadParsers');
const { correlationRef } = require('./observability');

function registerSocialHandlers({
  socket,
  io,
  onPayload,
  presence,
  sessions,
  getFriendIds,
  areFriends,
  inviteRateLimit,
  metrics,
  logger,
}) {
  // Answers the online friends, or an empty list and `true` when it cannot tell.
  // Clients from before that flag still get a list.
  onPayload(socket, 'get_online_friends', async (payload, callback) => {
    if (typeof callback !== 'function') return;
    const userId = socket.userId;
    if (!userId) { callback([]); return; }

    const parsed = parseOnlineFriends(payload);
    if (!parsed.ok) {
      callback([], true);
      return;
    }

    // A caller can only query accepted friends, even if it supplies other ids.
    let actualFriendIds;
    try { actualFriendIds = await getFriendIds(userId); } catch { callback([], true); return; }
    const friendSet = new Set(actualFriendIds);
    const online = parsed.value.friendIds
      .filter((id) => friendSet.has(id))
      .filter((id) => presence.isOnline(id));
    callback(online);
  }, {
    errorEvent: null,
    onInvalid: (callback) => {
      if (typeof callback === 'function') callback([], true);
    },
  });

  onPayload(socket, 'send_invite', async (payload) => {
    if (!inviteRateLimit(socket.id)) {
      socket.emit('invite_error', { message: 'Too many invites, slow down' });
      return;
    }
    const parsed = parseSendInvite(payload);
    if (!parsed.ok) return;
    const { targetUserId, sessionId, fromName } = parsed.value;
    const session = sessionId === null ? null : sessions[sessionId];

    // A named room that is missing has closed, so nobody is in it.
    if (sessionId !== null && !session?.players[socket.id]) {
      socket.emit('invite_error', { message: 'You are not in this session' });
      return;
    }
    if (session && !hasOpenPlayerSlot(session)) {
      socket.emit('invite_error', { message: 'Session is full' });
      return;
    }
    let friends = false;
    let unverified = false;
    try { friends = await areFriends(socket.userId, targetUserId); } catch { unverified = true; }
    // The sender may have left during the check. Say nothing then: an error
    // would land on whatever they are doing now. A reconnect gives them a new
    // socket in the same room, so look for the account too.
    if (session && !session.players[socket.id] && !findPlayerByUserId(session, socket.userId)) return;
    if (unverified) {
      socket.emit('invite_error', { message: 'Server is busy. Try again shortly.' });
      return;
    }
    if (!friends) {
      socket.emit('invite_error', { message: 'You can only invite friends' });
      return;
    }
    // Someone else may have taken the last seat during the check.
    if (session && !hasOpenPlayerSlot(session)) {
      socket.emit('invite_error', { message: 'Session is full' });
      return;
    }

    const targetSocketIds = presence.socketsFor(targetUserId);
    if (targetSocketIds.length === 0) {
      socket.emit('invite_error', { message: 'Friend is offline' });
      return;
    }

    if (session) inviteUser(session, targetUserId);
    for (const targetSocketId of targetSocketIds) {
      io.to(targetSocketId).emit('session_invite', {
        sessionId,
        worldId: session?.world || null,
        fromName,
        fromUserId: socket.userId || null,
      });
    }
    metrics.increment('session_invites_sent_total');
    logger.info('session_invite_sent', {
      room_ref: correlationRef('room', sessionId),
      target_ref: correlationRef('account', targetUserId),
    });
  }, { errorEvent: 'invite_error' });
}

module.exports = { registerSocialHandlers };
