const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const crypto = require('crypto');
const mongoose = require('mongoose');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1e7,
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const MONGODB_URI = process.env.MONGODB_URI || '';
let dbReady = false;

const userSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  nickname: String,
  avatar: String,
  photo: String,
  bio: String,
  age: String,
  gender: String,
  vibes: [String],
  online: Boolean,
  lastSeen: Number,
});

const friendRequestSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  from: String,
  to: String,
  status: String,
});

const friendshipSchema = new mongoose.Schema({
  pairKey: { type: String, unique: true },
});

const blockSchema = new mongoose.Schema({
  blockerId: String,
  blockedId: String,
});

const dmMessageSchema = new mongoose.Schema({
  id: String,
  pairKey: { type: String, index: true },
  from: String,
  to: String,
  text: String,
  image: String,
  seen: Boolean,
  timestamp: String,
  createdAt: { type: Number, default: Date.now },
});

const UserModel = mongoose.model('SoulUser', userSchema);
const FriendRequestModel = mongoose.model('SoulFriendRequest', friendRequestSchema);
const FriendshipModel = mongoose.model('SoulFriendship', friendshipSchema);
const BlockModel = mongoose.model('SoulBlock', blockSchema);
const DmMessageModel = mongoose.model('SoulDmMessage', dmMessageSchema);

let waitingQueue = [];
const activeRooms = new Map();
const users = new Map();
const socketToUser = new Map();
const friendRequests = [];
const friendships = new Set();
const blockedPairs = new Set();
const dmMessages = new Map();

const MATCH_DURATION = 180;
const UID_REGEX = /^SOUL-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function generateUniqueUserId() {
  for (let i = 0; i < 20; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    const candidate = `SOUL-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    if (!users.has(candidate)) return candidate;
  }
  return `SOUL-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

function resolveUserId(incomingId) {
  if (typeof incomingId === 'string') {
    const normalized = incomingId.trim().toUpperCase();
    if (UID_REGEX.test(normalized)) return normalized;
  }
  return generateUniqueUserId();
}

function getPairKey(a, b) {
  return [a, b].sort().join('|');
}

function isBlockedEitherWay(a, b) {
  return blockedPairs.has(`${a}|${b}`) || blockedPairs.has(`${b}|${a}`);
}

async function hydrateFromMongo() {
  if (!MONGODB_URI) return;
  try {
    await mongoose.connect(MONGODB_URI);
    dbReady = true;
    console.log('MongoDB connected');

    const [dbUsers, dbReqs, dbFriends, dbBlocks, dbDms] = await Promise.all([
      UserModel.find({}).lean(),
      FriendRequestModel.find({}).lean(),
      FriendshipModel.find({}).lean(),
      BlockModel.find({}).lean(),
      DmMessageModel.find({}).sort({ createdAt: 1 }).lean(),
    ]);

    dbUsers.forEach((u) => {
      users.set(u.id, { ...u, online: false, socketId: null });
    });
    friendRequests.push(...dbReqs);
    dbFriends.forEach((f) => friendships.add(f.pairKey));
    dbBlocks.forEach((b) => blockedPairs.add(`${b.blockerId}|${b.blockedId}`));
    dbDms.forEach((m) => {
      if (!dmMessages.has(m.pairKey)) dmMessages.set(m.pairKey, []);
      dmMessages.get(m.pairKey).push(m);
    });
  } catch (err) {
    console.error('MongoDB connection failed, using memory fallback:', err.message);
    dbReady = false;
  }
}

async function persistUser(profile) {
  if (!dbReady) return;
  const { socketId, ...doc } = profile;
  await UserModel.updateOne({ id: doc.id }, { $set: doc }, { upsert: true }).catch(() => {});
}

async function persistRequest(reqObj) {
  if (!dbReady) return;
  await FriendRequestModel.updateOne({ id: reqObj.id }, { $set: reqObj }, { upsert: true }).catch(() => {});
}

async function persistFriendship(pairKey, add = true) {
  if (!dbReady) return;
  if (add) {
    await FriendshipModel.updateOne({ pairKey }, { $set: { pairKey } }, { upsert: true }).catch(() => {});
  } else {
    await FriendshipModel.deleteOne({ pairKey }).catch(() => {});
  }
}

async function persistBlock(blockerId, blockedId) {
  if (!dbReady) return;
  await BlockModel.updateOne(
    { blockerId, blockedId },
    { $set: { blockerId, blockedId } },
    { upsert: true }
  ).catch(() => {});
}

async function persistDm(msg) {
  if (!dbReady) return;
  await DmMessageModel.updateOne({ id: String(msg.id) }, { $set: { ...msg, id: String(msg.id) } }, { upsert: true }).catch(() => {});
}

function getFriendsOf(userId) {
  const list = [];
  for (const key of friendships) {
    const [a, b] = key.split('|');
    if (a === userId && users.has(b) && !isBlockedEitherWay(userId, b)) {
      list.push(users.get(b));
    }
    if (b === userId && users.has(a) && !isBlockedEitherWay(userId, a)) {
      list.push(users.get(a));
    }
  }
  return list;
}

function getPendingRequestsFor(userId) {
  return friendRequests
    .filter((r) => r.to === userId && r.status === 'pending' && !isBlockedEitherWay(r.from, r.to))
    .map((r) => ({ ...r, fromUser: users.get(r.from) }));
}

function getUnreadCountsFor(userId) {
  const counts = {};
  for (const [pairKey, msgs] of dmMessages.entries()) {
    const [a, b] = pairKey.split('|');
    if (a !== userId && b !== userId) continue;
    const otherId = a === userId ? b : a;
    if (isBlockedEitherWay(userId, otherId)) continue;
    const unread = msgs.filter((m) => m.to === userId && !m.seen).length;
    if (unread > 0) counts[otherId] = unread;
  }
  return counts;
}

function emitSocialState(userId) {
  const u = users.get(userId);
  if (!u || !u.socketId) return;
  io.to(u.socketId).emit('friends_list', getFriendsOf(userId));
  io.to(u.socketId).emit('requests_updated', getPendingRequestsFor(userId));
  io.to(u.socketId).emit('unread_counts', getUnreadCountsFor(userId));
}

function broadcastUsers() {
  io.emit('users_updated', Array.from(users.values()));
}

function clearUserFromQueue(socketId) {
  waitingQueue = waitingQueue.filter((user) => user.socketId !== socketId);
}

function endRoom(roomId, reason = 'ended') {
  const room = activeRooms.get(roomId);
  if (!room) return;
  if (room.timer) clearInterval(room.timer);
  io.to(roomId).emit('match_ended', { reason });
  room.users.forEach((sid) => {
    const s = io.sockets.sockets.get(sid);
    if (s) s.leave(roomId);
  });
  activeRooms.delete(roomId);
}

io.on('connection', (socket) => {
  socket.on('register_profile', async (profile = {}) => {
    const userId = resolveUserId(profile.id);
    const prev = users.get(userId);
    const cleanProfile = {
      id: userId,
      socketId: socket.id,
      nickname: (profile.nickname || 'Anonymous').trim(),
      avatar: profile.avatar || '✨',
      photo: profile.photo !== undefined ? profile.photo : prev?.photo || '',
      bio: (profile.bio || 'Hey there! Let us vibe ✨').trim(),
      age: String(profile.age || ''),
      gender: profile.gender || '',
      vibes: Array.isArray(profile.vibes) ? profile.vibes.slice(0, 5) : prev?.vibes || [],
      online: true,
      lastSeen: Date.now(),
    };

    users.set(userId, cleanProfile);
    socketToUser.set(socket.id, userId);
    await persistUser(cleanProfile);

    socket.emit('profile_saved', cleanProfile);
    emitSocialState(userId);
    broadcastUsers();
  });

  socket.on('find_match', () => {
    const userId = socketToUser.get(socket.id);
    const me = users.get(userId);
    if (!me) return;

    clearUserFromQueue(socket.id);
    const candidateIdx = waitingQueue.findIndex(
      (w) => w.socketId !== socket.id && !isBlockedEitherWay(userId, w.userId)
    );

    if (candidateIdx !== -1) {
      const [partner] = waitingQueue.splice(candidateIdx, 1);
      const partnerSocket = io.sockets.sockets.get(partner.socketId);
      if (!partnerSocket) {
        waitingQueue.push({ socketId: socket.id, userId });
        socket.emit('searching');
        return;
      }

      const partnerProfile = users.get(partner.userId);
      const roomId = `room_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      socket.join(roomId);
      partnerSocket.join(roomId);

      socket.emit('match_found', { roomId, partner: partnerProfile });
      partnerSocket.emit('match_found', { roomId, partner: me });

      let timeLeft = MATCH_DURATION;
      const timer = setInterval(() => {
        timeLeft -= 1;
        io.to(roomId).emit('timer_update', { timeLeft });
        if (timeLeft <= 0) endRoom(roomId, 'time_up');
      }, 1000);

      activeRooms.set(roomId, { users: [socket.id, partner.socketId], timer, timeLeft });
    } else {
      waitingQueue.push({ socketId: socket.id, userId });
      socket.emit('searching');
    }
  });

  socket.on('cancel_search', () => {
    clearUserFromQueue(socket.id);
    socket.emit('search_cancelled');
  });

  socket.on('send_message', ({ roomId, text, image }) => {
    if (!roomId || (!text?.trim() && !image)) return;
    socket.to(roomId).emit('receive_message', {
      id: Date.now() + Math.random(),
      text: text?.trim() || '',
      image: image || null,
      sender: 'partner',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  });

  socket.on('typing', ({ roomId, isTyping }) => {
    socket.to(roomId).emit('partner_typing', { isTyping });
  });

  socket.on('leave_match', ({ roomId }) => {
    endRoom(roomId, 'partner_left');
  });

  socket.on('send_friend_request', async ({ toUserId }) => {
    const fromUserId = socketToUser.get(socket.id);
    const targetId = typeof toUserId === 'string' ? toUserId.trim().toUpperCase() : '';
    if (!fromUserId || !targetId || fromUserId === targetId || !users.has(targetId)) return;
    if (isBlockedEitherWay(fromUserId, targetId)) return;

    const pairKey = getPairKey(fromUserId, targetId);
    if (friendships.has(pairKey)) return;

    const existing = friendRequests.find(
      (r) =>
        ((r.from === fromUserId && r.to === targetId) ||
          (r.from === targetId && r.to === fromUserId)) &&
        r.status === 'pending'
    );
    if (existing) return;

    const reqObj = {
      id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      from: fromUserId,
      to: targetId,
      status: 'pending',
    };
    friendRequests.push(reqObj);
    await persistRequest(reqObj);

    emitSocialState(targetId);
    socket.emit('request_sent_ok', { toUserId: targetId });
  });

  socket.on('respond_friend_request', async ({ requestId, accept }) => {
    const userId = socketToUser.get(socket.id);
    const reqObj = friendRequests.find((r) => r.id === requestId && r.to === userId);
    if (!reqObj) return;

    reqObj.status = accept ? 'accepted' : 'rejected';
    await persistRequest(reqObj);

    if (accept && !isBlockedEitherWay(reqObj.from, reqObj.to)) {
      const pairKey = getPairKey(reqObj.from, reqObj.to);
      friendships.add(pairKey);
      await persistFriendship(pairKey, true);
      emitSocialState(reqObj.from);
    }
    emitSocialState(userId);
  });

  socket.on('remove_friend', async ({ friendId }) => {
    const userId = socketToUser.get(socket.id);
    if (!userId || !friendId) return;
    const pairKey = getPairKey(userId, friendId);
    friendships.delete(pairKey);
    await persistFriendship(pairKey, false);
    emitSocialState(userId);
    emitSocialState(friendId);
  });

  socket.on('block_user', async ({ targetUserId }) => {
    const userId = socketToUser.get(socket.id);
    if (!userId || !targetUserId || userId === targetUserId) return;
    blockedPairs.add(`${userId}|${targetUserId}`);
    const pairKey = getPairKey(userId, targetUserId);
    friendships.delete(pairKey);
    await persistBlock(userId, targetUserId);
    await persistFriendship(pairKey, false);
    emitSocialState(userId);
    emitSocialState(targetUserId);
  });

  socket.on('load_dm', async ({ friendId }) => {
    const userId = socketToUser.get(socket.id);
    if (!userId || !friendId || isBlockedEitherWay(userId, friendId)) return;

    const key = getPairKey(userId, friendId);
    const msgs = dmMessages.get(key) || [];
    const toUpdate = [];

    msgs.forEach((m) => {
      if (m.to === userId && !m.seen) {
        m.seen = true;
        toUpdate.push(m);
      }
    });

    for (const m of toUpdate) await persistDm(m);

    socket.emit('dm_history', { friendId, messages: msgs });
    socket.emit('unread_counts', getUnreadCountsFor(userId));

    if (toUpdate.length > 0) {
      const friend = users.get(friendId);
      if (friend?.socketId) {
        io.to(friend.socketId).emit('dm_seen', { byUserId: userId, pairKey: key });
      }
    }
  });

  socket.on('mark_dm_seen', async ({ friendId }) => {
    const userId = socketToUser.get(socket.id);
    if (!userId || !friendId) return;
    const key = getPairKey(userId, friendId);
    const msgs = dmMessages.get(key) || [];
    const toUpdate = [];
    msgs.forEach((m) => {
      if (m.to === userId && !m.seen) {
        m.seen = true;
        toUpdate.push(m);
      }
    });
    for (const m of toUpdate) await persistDm(m);
    socket.emit('unread_counts', getUnreadCountsFor(userId));
    if (toUpdate.length > 0) {
      const friend = users.get(friendId);
      if (friend?.socketId) {
        io.to(friend.socketId).emit('dm_seen', { byUserId: userId, pairKey: key });
      }
    }
  });

  socket.on('dm_typing', ({ toUserId, isTyping }) => {
    const fromUserId = socketToUser.get(socket.id);
    const target = users.get(toUserId);
    if (!fromUserId || !target?.socketId || isBlockedEitherWay(fromUserId, toUserId)) return;
    io.to(target.socketId).emit('dm_partner_typing', { fromUserId, isTyping });
  });

  socket.on('send_dm', async ({ toUserId, text, image }) => {
    const fromUserId = socketToUser.get(socket.id);
    if (!fromUserId || !toUserId || (!text?.trim() && !image)) return;
    if (isBlockedEitherWay(fromUserId, toUserId)) return;

    const key = getPairKey(fromUserId, toUserId);
    const msg = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      pairKey: key,
      from: fromUserId,
      to: toUserId,
      text: text?.trim() || '',
      image: image || null,
      seen: false,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: Date.now(),
    };

    if (!dmMessages.has(key)) dmMessages.set(key, []);
    dmMessages.get(key).push(msg);
    await persistDm(msg);

    socket.emit('receive_dm', msg);
    const receiver = users.get(toUserId);
    if (receiver && receiver.socketId) {
      io.to(receiver.socketId).emit('receive_dm', msg);
      io.to(receiver.socketId).emit('unread_counts', getUnreadCountsFor(toUserId));
    }
  });

  socket.on('disconnect', async () => {
    clearUserFromQueue(socket.id);
    for (const [roomId, room] of activeRooms.entries()) {
      if (room.users.includes(socket.id)) endRoom(roomId, 'partner_disconnected');
    }

    const userId = socketToUser.get(socket.id);
    if (userId && users.has(userId)) {
      const u = users.get(userId);
      u.online = false;
      u.lastSeen = Date.now();
      u.socketId = null;
      users.set(userId, u);
      await persistUser(u);
      broadcastUsers();
    }
    socketToUser.delete(socket.id);
  });
});

app.get('/', (req, res) => {
  res.send(`SoulApp Social Server running (DB: ${dbReady ? 'MongoDB' : 'Memory'})`);
});

const PORT = process.env.PORT || 5000;
hydrateFromMongo().finally(() => {
  server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
});
