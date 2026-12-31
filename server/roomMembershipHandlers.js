const {
  createSessionState,
  createShareInvite,
  findSessionByShareInvite,
  consumeShareInvite,
  findSessionByOwnShareInvite,
  settleShareInvite,
  addPlayer,
  removePlayer,
  findPlayerByUserId,
  reservePlayerSlot,
  releasePlayerSlot,
  hasOpenPlayerSlot,
  buildSyncPayload,
} = require('./session');
const { worldAt } = require('./rotation');
const { petStageAt } = require('./petLevel');
const {
  parseCreateSession,
  parseShareInvite,
  parseJoinSession,
} = require('./payloadParsers');
const { correlationRef } = require('./observability');

// Orders joins by arrival, so a slow one cannot replace a newer one.
let joinsReceived = 0;

function registerRoomMembershipHandlers({
  socket,
  io,
  onPayload,
  sessions,
  socketToSession,
  getSession,
  leaveSession,
  canJoinSession,
  cancelPendingDisconnect,
  totalFocusSeconds,
  setPresence,
  isShuttingDown = () => false,
  createSessionRateLimit,
  shareInviteRateLimit,
  joinSessionRateLimit,
  metrics,
  logger,
  currentWorld = worldAt,
}) {
  const stageForTotal = (seconds) => (
    seconds === null ? 'grown' : petStageAt(seconds)
  );
  const refuse = (refused, message) => socket.emit('session_error', { message, refused });
  const reportJoinRejection = (reason, sessionId = null, userId = null) => {
    metrics.increment('session_join_rejections_total');
    logger.warn('session_join_rejected', {
      reason,
      room_ref: correlationRef('room', sessionId),
      account_ref: correlationRef('account', userId),
    });
  };

  // create_session: { avatar, displayName, pet }
  // The rotating world and pet stage are server-owned even if older clients
  // still include world or petStage fields in their payloads.
  onPayload(socket, 'create_session', async (payload) => {
    const revision = socket.membershipRevision;
    if (!createSessionRateLimit(socket.id)) {
      refuse('create_session', 'Too many requests, slow down');
      return;
    }
    const parsed = parseCreateSession(payload);
    if (!parsed.ok) {
      refuse('create_session', 'Invalid avatar');
      return;
    }
    const { avatar, displayName, pet, petName, petAccessory } = parsed.value;
    const safeWorld = currentWorld();

    const prevSession = socketToSession[socket.id];
    if (prevSession) leaveSession(socket, prevSession);

    const userId = socket.userId || null;
    const focusSeconds = await totalFocusSeconds(userId);
    if (isShuttingDown() || socket.connected === false || socket.membershipRevision !== revision) return;
    const session = createSessionState(safeWorld, socket.id);
    const sessionId = session.id;
    sessions[sessionId] = session;

    socket.join(sessionId);
    socketToSession[socket.id] = sessionId;
    addPlayer(session, socket.id, {
      avatar,
      displayName,
      userId,
      pet,
      petName,
      petStage: pet ? stageForTotal(focusSeconds) : null,
      focusSeconds,
      petAccessory,
    });

    if (userId) setPresence(userId, sessionId, safeWorld);

    metrics.increment('sessions_created_total');
    logger.info('session_created', {
      room_ref: correlationRef('room', sessionId),
      world: safeWorld,
    });

    socket.emit('session_created', { sessionId });
    socket.emit('sync_state', buildSyncPayload(session, socket.id));
  });

  // create_share_invite: { sessionId }, acknowledgement: { ok, token, expiresAt }
  onPayload(socket, 'create_share_invite', (payload, respond) => {
    const reply = typeof respond === 'function' ? respond : () => {};
    if (!shareInviteRateLimit(socket.id)) {
      reply({ ok: false, message: 'Too many requests, slow down' });
      return;
    }
    const parsed = parseShareInvite(payload);
    if (!parsed.ok) {
      reply({ ok: false, message: 'Invalid session ID' });
      return;
    }
    const { sessionId } = parsed.value;
    const session = getSession(sessionId);
    if (!session) {
      reply({ ok: false, message: 'Session not found' });
      return;
    }
    if (!session.players[socket.id]) {
      reply({ ok: false, message: 'You are not in this session' });
      return;
    }
    if (!hasOpenPlayerSlot(session)) {
      reply({ ok: false, message: 'Session is full' });
      return;
    }

    const invite = createShareInvite(session);
    reply({ ok: true, token: invite.token, expiresAt: invite.expiresAt });
  }, {
    errorEvent: null,
    onInvalid: (respond) => {
      if (typeof respond === 'function') {
        respond({ ok: false, message: 'Invalid request' });
      }
    },
  });

  // join_session: { sessionId | shareToken, avatar, displayName, pet }
  // Authorization, seat reservation, and bearer-token consumption must all
  // finish before the focus-total read yields to a competing join.
  onPayload(socket, 'join_session', async (payload) => {
    const joinOrder = ++joinsReceived;
    const revision = socket.membershipRevision;
    const userId = socket.userId || null;
    const requestedSessionId = payload.sessionId;
    if (!joinSessionRateLimit(socket.id)) {
      refuse('join_session', 'Too many requests, slow down');
      reportJoinRejection('rate_limited', requestedSessionId, userId);
      return;
    }
    const parsed = parseJoinSession(payload);
    if (!parsed.ok) {
      const invalidShareToken = parsed.reason === 'share_token';
      const invalidSessionId = parsed.reason === 'session_id';
      refuse('join_session', invalidShareToken
        ? 'Invite link is invalid or expired'
        : invalidSessionId ? 'Invalid session ID' : 'Invalid avatar');
      reportJoinRejection(
        invalidShareToken
          ? 'invalid_share_token'
          : invalidSessionId ? 'invalid_session_id' : 'invalid_avatar',
        invalidShareToken || invalidSessionId ? null : requestedSessionId,
        userId,
      );
      return;
    }
    const {
      sessionId: parsedSessionId,
      shareToken,
      joiningByLink,
      avatar,
      displayName,
      pet,
      petName,
      petAccessory,
    } = parsed.value;

    let session;
    let sessionId;
    if (joiningByLink) {
      session = findSessionByShareInvite(sessions, shareToken)
        ?? findSessionByOwnShareInvite(sessions, shareToken, userId);
      sessionId = session?.id;
    } else {
      sessionId = parsedSessionId;
      session = getSession(sessionId);
    }
    if (!session) {
      refuse('join_session', joiningByLink ? 'Invite link is invalid or expired' : 'Session not found');
      reportJoinRejection(
        joiningByLink ? 'share_invite_not_found' : 'session_not_found',
        sessionId,
        userId,
      );
      return;
    }

    // A refused join must not eject the caller from the room they already hold.
    let allowed = joiningByLink;
    let unverified = false;
    if (!joiningByLink) {
      try { allowed = await canJoinSession(session, userId); } catch { unverified = true; }
    }
    if (isShuttingDown() || socket.connected === false || socket.membershipRevision !== revision) return;
    if (unverified) {
      refuse('join_session', 'Server is busy. Try again shortly.');
      reportJoinRejection('friend_read_failed', sessionId, userId);
      return;
    }
    if (!allowed) {
      refuse('join_session', 'This session is private');
      reportJoinRejection('private', sessionId, userId);
      return;
    }

    // Reserve synchronously before the focus read. Existing users already have
    // a seat, so reconnecting to a full room remains valid.
    const slot = reservePlayerSlot(session, userId);
    if (!slot.ok) {
      refuse('join_session', 'Session is full');
      reportJoinRejection('full', sessionId, userId);
      return;
    }

    // Claim a bearer invite in the same synchronous section as its seat.
    if (joiningByLink && slot.newcomer && !consumeShareInvite(session, shareToken, userId)) {
      releasePlayerSlot(session, userId, slot);
      refuse('join_session', 'Invite link is invalid or expired');
      reportJoinRejection('share_invite_consumed', sessionId, userId);
      return;
    }

    // Read this now: a player's old connection can leave during the focus read.
    const seatLink = slot.newcomer
      ? (joiningByLink ? shareToken : null)
      : session.players[findPlayerByUserId(session, userId)].enteredByLink;

    try {
      const focusSeconds = await totalFocusSeconds(userId);
      if (isShuttingDown() || socket.connected === false || socket.membershipRevision !== revision) return;
      const previousId = userId ? findPlayerByUserId(session, userId) : null;
      const previousPlayer = session.players[previousId];
      const petStage = pet ? (focusSeconds === null ? previousPlayer?.petStage ?? "grown" : stageForTotal(focusSeconds)) : null;

      // The room may have closed while the database request was in flight.
      if (getSession(sessionId) !== session) {
        refuse('join_session', 'Session not found');
        reportJoinRejection('session_closed_during_join', sessionId, userId);
        return;
      }

      // The same user got in on a newer connection while this one was waiting.
      if (previousId !== socket.id && previousPlayer?.joinOrder > joinOrder && !previousPlayer.disconnected) {
        refuse('join_session', 'This room is open in another tab');
        reportJoinRejection('superseded', sessionId, userId);
        return;
      }

      // Only move rooms after admission is authorized and a seat is held.
      const prevSession = socketToSession[socket.id];
      if (prevSession && prevSession !== sessionId) leaveSession(socket, prevSession);

      // Replace the freshest socket for this verified user after the await.
      const oldSocketId = userId ? findPlayerByUserId(session, userId) : null;
      if (oldSocketId && oldSocketId !== socket.id) {
        cancelPendingDisconnect(oldSocketId);
        removePlayer(session, oldSocketId);
        delete socketToSession[oldSocketId];
        io.sockets.sockets.get(oldSocketId)?.leave(sessionId);
        if (session.hostId === oldSocketId) session.hostId = socket.id;
        socket.to(sessionId).emit('player_left', { playerId: oldSocketId });
        metrics.increment('session_reconnects_total');
        logger.info('session_player_reconnected', {
          room_ref: correlationRef('room', sessionId),
          account_ref: correlationRef('account', userId),
          socket_ref: correlationRef('socket', socket.id),
        });
      }

      socket.join(sessionId);
      socketToSession[socket.id] = sessionId;
      const playerCount = addPlayer(session, socket.id, {
        avatar,
        displayName,
        userId,
        pet,
        petName,
        petStage,
        focusSeconds: focusSeconds ?? previousPlayer?.focusSeconds ?? null,
        petAccessory,
        enteredByLink: seatLink ?? previousPlayer?.enteredByLink,
        joinOrder,
      });

      if (userId) setPresence(userId, sessionId, session.world);
      logger.info('session_player_joined', {
        room_ref: correlationRef('room', sessionId),
        socket_ref: correlationRef('socket', socket.id),
        player_count: playerCount,
      });

      socket.to(sessionId).emit('player_joined', {
        playerId: socket.id,
        userId,
        avatar,
        displayName,
        pet,
        petName,
        petStage,
        petAccessory: session.players[socket.id].petAccessory,
      });
      socket.emit('sync_state', buildSyncPayload(session, socket.id));
    } finally {
      if (releasePlayerSlot(session, userId, slot)) settleShareInvite(session, userId);
    }
  });
}

module.exports = { registerRoomMembershipHandlers };
