const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const crypto = require('crypto');
const mongoose = require('mongoose');

const app = express();

<<<<<<< HEAD
const defaultOrigins = [
  'https://soulapp-nine.vercel.app',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:5173',
  'http://localhost:3000',
];

const envOrigins = (process.env.ALLOWED_ORIGINS || '')
=======
const allowedOrigins = (
  process.env.ALLOWED_ORIGINS ||
  'https://soulapp-nine.vercel.app,http://localhost:5173,http://localhost:3000,capacitor://localhost,ionic://localhost'
)
>>>>>>> e3942de (Update SoulApp code)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const allowedOrigins = Array.from(new Set([...defaultOrigins, ...envOrigins]));

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1e7,
  cors: corsOptions,
});

const MONGODB_URI = process.env.MONGODB_URI || '';
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret_in_render';
const EXPOSE_DEV_CODES = process.env.EXPOSE_DEV_CODES === 'true';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || 'SoulApp <onboarding@resend.dev>';
const ADMIN_USER_IDS = new Set(
  String(process.env.ADMIN_USER_IDS || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
);
let dbReady = false;

let nodemailerTransporter = null;
function getSmtpTransporter() {
  if (nodemailerTransporter) return nodemailerTransporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;
  try {
    const nodemailer = require('nodemailer');
    nodemailerTransporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT || 587),
      secure: Number(SMTP_PORT) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
    return nodemailerTransporter;
  } catch {
    return null;
  }
}

async function sendAuthEmail({ to, subject, text }) {
  if (RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Resend error: ${res.status} ${errText}`);
    }
    return true;
  }

  const smtp = getSmtpTransporter();
  if (smtp) {
    await smtp.sendMail({ from: EMAIL_FROM, to, subject, text });
    return true;
  }
  return false;
}

const userSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  email: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
  emailVerified: { type: Boolean, default: false },
  verificationCodeHash: { type: String, default: '' },
  verificationExpiresAt: { type: Number, default: 0 },
  resetCodeHash: { type: String, default: '' },
  resetExpiresAt: { type: Number, default: 0 },
  passwordHash: { type: String, default: '' },
  dob: { type: String, default: '' },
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

const postSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  authorId: { type: String, index: true },
  caption: { type: String, default: '' },
  image: { type: String, required: true },
  likes: { type: [String], default: [] },
  createdAt: { type: Number, default: Date.now },
  updatedAt: { type: Number, default: 0 },
});

const reportSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  reporterId: String,
  targetUserId: String,
  reason: String,
  details: { type: String, default: '' },
  source: { type: String, default: 'profile' },
  postId: { type: String, default: '' },
  roomId: { type: String, default: '' },
  evidenceText: { type: String, default: '' },
  evidenceImage: { type: String, default: '' },
  createdAt: { type: Number, default: Date.now },
});

const UserModel = mongoose.model('SoulUser', userSchema);
const FriendRequestModel = mongoose.model('SoulFriendRequest', friendRequestSchema);
const FriendshipModel = mongoose.model('SoulFriendship', friendshipSchema);
const BlockModel = mongoose.model('SoulBlock', blockSchema);
const DmMessageModel = mongoose.model('SoulDmMessage', dmMessageSchema);
const PostModel = mongoose.model('SoulPost', postSchema);
const ReportModel = mongoose.model('SoulReport', reportSchema);

let waitingQueue = [];
const activeRooms = new Map();
const users = new Map();
const socketToUser = new Map();
const friendRequests = [];
const friendships = new Set();
const blockedPairs = new Set();
const dmMessages = new Map();
const posts = [];

const MATCH_DURATION = 180;
const UID_REGEX = /^SOUL-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const httpRateMap = new Map();
function checkHttpRateLimit(req, res, next) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxReq = 15;
  const entry = httpRateMap.get(ip) || [];
  const fresh = entry.filter((t) => now - t < windowMs);
  if (fresh.length >= maxReq) {
    return res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
  }
  fresh.push(now);
  httpRateMap.set(ip, fresh);
  return next();
}

const socketCooldownMap = new Map();
function allowSocketAction(socketId, action, cooldownMs) {
  const key = `${socketId}:${action}`;
  const now = Date.now();
  const last = socketCooldownMap.get(key) || 0;
  if (now - last < cooldownMs) return false;
  socketCooldownMap.set(key, now);
  return true;
}

function base64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(payload) {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64Url(JSON.stringify({ ...payload, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 }));
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyToken(token) {
  try {
    const [header, body, sig] = String(token || '').split('.');
    if (!header || !body || !sig) return null;
    const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    if (sig !== expected) return null;
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const payload = verifyToken(token);
  const uid = String(payload?.userId || '').toUpperCase();

  if (!uid || !ADMIN_USER_IDS.has(uid)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  req.adminUserId = uid;
  return next();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, originalHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 999999));
}

function hashCode(code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(String(code).trim()).digest('hex');
}

function verifyCode(code, storedHash) {
  if (!storedHash || !code) return false;
  const candidate = Buffer.from(hashCode(code), 'hex');
  const original = Buffer.from(storedHash, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

function calcAgeFromDob(dob) {
  if (!dob) return '';
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age >= 0 ? String(age) : '';
}

function sanitizeUser(u) {
  if (!u) return null;
  const {
    passwordHash,
    verificationCodeHash,
    resetCodeHash,
    socketId,
    ...safe
  } = u;
  return safe;
}

function generateUniqueUserId() {
  for (let i = 0; i < 20; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    const candidate = `SOUL-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    if (!users.has(candidate)) return candidate;
  }
  return `SOUL-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

function getPairKey(a, b) {
  return [a, b].sort().join('|');
}

function isBlockedEitherWay(a, b) {
  return blockedPairs.has(`${a}|${b}`) || blockedPairs.has(`${b}|${a}`);
}

function isFriendPair(a, b) {
  return friendships.has(getPairKey(a, b));
}

function serializePosts() {
  return posts
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 100)
    .map((p) => ({
      ...p,
      author: sanitizeUser(users.get(p.authorId)) || {
        id: p.authorId,
        nickname: 'Member',
        avatar: '✨',
      },
    }));
}

async function hydrateFromMongo() {
  if (!MONGODB_URI) return;
  try {
    await mongoose.connect(MONGODB_URI);
    dbReady = true;
    console.log('MongoDB connected');

    const [dbUsers, dbReqs, dbFriends, dbBlocks, dbDms, dbPosts] = await Promise.all([
      UserModel.find({ email: { $exists: true, $ne: '' } }).lean(),
      FriendRequestModel.find({}).lean(),
      FriendshipModel.find({}).lean(),
      BlockModel.find({}).lean(),
      DmMessageModel.find({}).sort({ createdAt: 1 }).lean(),
      PostModel.find({}).sort({ createdAt: -1 }).limit(100).lean(),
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
    posts.length = 0;
    posts.push(...dbPosts);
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
    if (a === userId && users.has(b) && !isBlockedEitherWay(userId, b)) list.push(sanitizeUser(users.get(b)));
    if (b === userId && users.has(a) && !isBlockedEitherWay(userId, a)) list.push(sanitizeUser(users.get(a)));
  }
  return list;
}

function getPendingRequestsFor(userId) {
  return friendRequests
    .filter((r) => r.to === userId && r.status === 'pending' && !isBlockedEitherWay(r.from, r.to))
    .map((r) => ({ ...r, fromUser: sanitizeUser(users.get(r.from)) }));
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

function emitNotification(userId, payload) {
  const u = users.get(userId);
  if (!u || !u.socketId) return;
  io.to(u.socketId).emit('notification', {
    id: `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    ...payload,
  });
}

function broadcastUsers() {
  const list = Array.from(users.values())
    .filter((u) => Boolean(u.email))
    .map(sanitizeUser);
  io.emit('users_updated', list);
}

function clearUserFromQueue(socketId) {
  waitingQueue = waitingQueue.filter((user) => user.socketId !== socketId);
}

function pruneQueueForUser(userId) {
  waitingQueue = waitingQueue.filter((entry) => {
    if (entry.userId === userId) return false;
    const sock = io.sockets.sockets.get(entry.socketId);
    return Boolean(sock);
  });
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

app.post('/api/auth/signup', checkHttpRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const nickname = String(req.body?.nickname || '').trim();
    const dob = String(req.body?.dob || '').trim();
    const gender = String(req.body?.gender || '').trim();

    if (!email || !email.includes('@')) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    if (!nickname) return res.status(400).json({ error: 'Name is required.' });
    if (!dob) return res.status(400).json({ error: 'Date of birth is required.' });

    const existing = Array.from(users.values()).find((u) => u.email === email);
    if (existing) return res.status(409).json({ error: 'This email is already registered. Please log in.' });

    const verifyCode = generateSixDigitCode();
    const newUser = {
      id: generateUniqueUserId(),
      email,
      emailVerified: false,
      verificationCodeHash: hashCode(verifyCode),
      verificationExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
      resetCodeHash: '',
      resetExpiresAt: 0,
      passwordHash: hashPassword(password),
      dob,
      nickname,
      avatar: req.body?.avatar || '✨',
      photo: '',
      bio: String(req.body?.bio || 'Hey there! Let us vibe ✨').trim(),
      age: calcAgeFromDob(dob),
      gender,
      vibes: Array.isArray(req.body?.vibes) ? req.body.vibes.slice(0, 5) : [],
      online: false,
      lastSeen: Date.now(),
      socketId: null,
    };

    users.set(newUser.id, newUser);
    await persistUser(newUser);
    if (EXPOSE_DEV_CODES) console.log(`[DEV] Verification code for ${email}: ${verifyCode}`);
    sendAuthEmail({
      to: email,
      subject: 'SoulApp Email Verification Code',
      text: `Your SoulApp verification code is ${verifyCode}. Valid for 24 hours.`,
    }).catch((e) => console.error('Signup email failed:', e.message));

    const token = signToken({ userId: newUser.id });
    return res.json({ token, user: sanitizeUser(newUser) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Signup failed' });
  }
});

app.post('/api/auth/login', checkHttpRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const found = Array.from(users.values()).find((u) => u.email === email);

    if (!found || !verifyPassword(password, found.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    found.lastSeen = Date.now();
    await persistUser(found);

    const token = signToken({ userId: found.id });
    return res.json({ token, user: sanitizeUser(found) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Login failed' });
  }
});

app.post('/api/auth/forgot-password', checkHttpRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const found = Array.from(users.values()).find((u) => u.email === email);
    if (found) {
      const resetCode = generateSixDigitCode();
      found.resetCodeHash = hashCode(resetCode);
      found.resetExpiresAt = Date.now() + 15 * 60 * 1000;
      await persistUser(found);
      if (EXPOSE_DEV_CODES) console.log(`[DEV] Password reset code for ${email}: ${resetCode}`);
      sendAuthEmail({
        to: email,
        subject: 'SoulApp Password Reset Code',
        text: `Your SoulApp password reset code is ${resetCode}. Valid for 15 minutes.`,
      }).catch((e) => console.error('Reset email failed:', e.message));
    }

    return res.json({
      message: 'If this email is registered, a 6-digit recovery code has been issued (valid for 15 minutes).',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not process recovery request.' });
  }
});

app.post('/api/auth/reset-password', checkHttpRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!email || !code || newPassword.length < 6) {
      return res.status(400).json({ error: 'Email, code, and a password (min 6 chars) are required.' });
    }

    const found = Array.from(users.values()).find((u) => u.email === email);
    if (!found || !found.resetExpiresAt || Date.now() > found.resetExpiresAt || !verifyCode(code, found.resetCodeHash)) {
      return res.status(400).json({ error: 'Invalid or expired recovery code.' });
    }

    found.passwordHash = hashPassword(newPassword);
    found.resetCodeHash = '';
    found.resetExpiresAt = 0;
    found.lastSeen = Date.now();
    await persistUser(found);

    return res.json({ message: 'Password reset successful. Please log in.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Password reset failed.' });
  }
});

app.post('/api/auth/resend-verification', checkHttpRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const found = Array.from(users.values()).find((u) => u.email === email);
    if (found && !found.emailVerified) {
      const verifyCode = generateSixDigitCode();
      found.verificationCodeHash = hashCode(verifyCode);
      found.verificationExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await persistUser(found);
      if (EXPOSE_DEV_CODES) console.log(`[DEV] Resent verification code for ${email}: ${verifyCode}`);
      sendAuthEmail({
        to: email,
        subject: 'SoulApp Verification Code',
        text: `Your SoulApp verification code is ${verifyCode}. Valid for 24 hours.`,
      }).catch((e) => console.error('Resend verification email failed:', e.message));
    }

    return res.json({
      message: 'If this account is pending verification, a new verification code has been issued.',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not resend verification.' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const payload = verifyToken(token);
  if (!payload?.userId) return res.status(401).json({ error: 'Unauthorized' });

  const found = users.get(payload.userId);
  if (!found || !found.email) return res.status(404).json({ error: 'User not found' });

  return res.json({ user: sanitizeUser(found) });
});

app.get('/api/admin/reports', requireAdmin, async (req, res) => {
  try {
    const targetUserId = String(req.query?.targetUserId || '').trim();
    const limit = Math.min(200, Math.max(1, Number(req.query?.limit || 50)));
    const filter = targetUserId ? { targetUserId } : {};

    const reports = dbReady
      ? await ReportModel.find(filter).sort({ createdAt: -1 }).limit(limit).lean()
      : [];

    return res.json({ reports });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load reports.' });
  }
});

app.get('/api/admin/reports/summary', requireAdmin, async (req, res) => {
  try {
    if (!dbReady) return res.json({ topTargets: [] });

    const topTargets = await ReportModel.aggregate([
      {
        $group: {
          _id: '$targetUserId',
          count: { $sum: 1 },
          reasons: { $addToSet: '$reason' },
          lastReportedAt: { $max: '$createdAt' },
        },
      },
      { $sort: { count: -1, lastReportedAt: -1 } },
      { $limit: 30 },
    ]);

    return res.json({ topTargets });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load summary.' });
  }
});

io.on('connection', (socket) => {
  socket.on('register_profile', async (profile = {}) => {
    const payload = verifyToken(profile.token);
    if (!payload?.userId || !users.has(payload.userId)) {
      socket.emit('auth_required');
      return;
    }

    const userId = payload.userId;
    const prev = users.get(userId);
    const nextDob = profile.dob !== undefined ? String(profile.dob) : prev.dob || '';
    const cleanProfile = {
      ...prev,
      id: userId,
      socketId: socket.id,
      nickname: (profile.nickname || prev.nickname || 'Anonymous').trim(),
      dob: nextDob,
      avatar: profile.avatar || prev.avatar || '✨',
      photo: profile.photo !== undefined ? profile.photo : prev.photo || '',
      bio: (profile.bio !== undefined ? profile.bio : prev.bio || 'Hey there! Let us vibe ✨').trim(),
      age: nextDob ? calcAgeFromDob(nextDob) : String(profile.age || prev.age || ''),
      gender: profile.gender !== undefined ? profile.gender : prev.gender || '',
      vibes: Array.isArray(profile.vibes) ? profile.vibes.slice(0, 5) : prev.vibes || [],
      online: true,
      lastSeen: Date.now(),
    };

    users.set(userId, cleanProfile);
    socketToUser.set(socket.id, userId);
    await persistUser(cleanProfile);

    socket.emit('profile_saved', sanitizeUser(cleanProfile));
    socket.emit('feed_updated', serializePosts());
    emitSocialState(userId);
    broadcastUsers();
  });

  socket.on('find_match', () => {
    if (!allowSocketAction(socket.id, 'find_match', 2000)) return;
    const userId = socketToUser.get(socket.id);
    const me = users.get(userId);
    if (!me) return;

    const alreadyInQueue = waitingQueue.some((w) => w.userId === userId && w.socketId === socket.id);
    pruneQueueForUser(userId);

    const candidateIdx = waitingQueue.findIndex(
      (w) =>
        w.socketId !== socket.id &&
        w.userId !== userId &&
        !isBlockedEitherWay(userId, w.userId) &&
        !isFriendPair(userId, w.userId)
    );

    if (candidateIdx !== -1) {
      const [partner] = waitingQueue.splice(candidateIdx, 1);
      const partnerSocket = io.sockets.sockets.get(partner.socketId);
      if (!partnerSocket) {
        waitingQueue.push({ socketId: socket.id, userId });
        socket.emit('searching');
        return;
      }

      const partnerProfile = sanitizeUser(users.get(partner.userId));
      const roomId = `room_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      socket.join(roomId);
      partnerSocket.join(roomId);

      socket.emit('match_found', { roomId, partner: partnerProfile });
      partnerSocket.emit('match_found', { roomId, partner: sanitizeUser(me) });

      let timeLeft = MATCH_DURATION;
      const timer = setInterval(() => {
        timeLeft -= 1;
        io.to(roomId).emit('timer_update', { timeLeft });
        if (timeLeft <= 0) endRoom(roomId, 'time_up');
      }, 1000);

      activeRooms.set(roomId, { users: [socket.id, partner.socketId], timer, timeLeft });
    } else {
      waitingQueue.push({ socketId: socket.id, userId });
      if (!alreadyInQueue) socket.emit('searching');
    }
  });

  socket.on('cancel_search', () => {
    clearUserFromQueue(socket.id);
    socket.emit('search_cancelled');
  });

  socket.on('send_message', ({ roomId, text, image }) => {
    if (!allowSocketAction(socket.id, 'send_message', 400)) return;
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

  socket.on('create_post', async ({ caption, image }) => {
    if (!allowSocketAction(socket.id, 'create_post', 5000)) return;
    const userId = socketToUser.get(socket.id);
    if (!userId || !image) return;

    const post = {
      id: `post_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      authorId: userId,
      caption: String(caption || '').trim().slice(0, 220),
      image,
      likes: [],
      createdAt: Date.now(),
      updatedAt: 0,
    };

    posts.unshift(post);
    if (dbReady) {
      await PostModel.updateOne({ id: post.id }, { $set: post }, { upsert: true }).catch(() => {});
    }
    io.emit('feed_updated', serializePosts());
  });

  socket.on('edit_post', async ({ postId, caption } = {}) => {
    if (!allowSocketAction(socket.id, 'edit_post', 1000)) return;
    const userId = socketToUser.get(socket.id);
    if (!userId || !postId) return;

    const post = posts.find((p) => p.id === postId && p.authorId === userId);
    if (!post) return;

    post.caption = String(caption || '').trim().slice(0, 220);
    post.updatedAt = Date.now();

    if (dbReady) {
      await PostModel.updateOne(
        { id: postId, authorId: userId },
        { $set: { caption: post.caption, updatedAt: post.updatedAt } }
      ).catch(() => {});
    }
    io.emit('feed_updated', serializePosts());
  });

  socket.on('toggle_like_post', async ({ postId }) => {
    const userId = socketToUser.get(socket.id);
    const post = posts.find((p) => p.id === postId);
    if (!userId || !post) return;

    const idx = post.likes.indexOf(userId);
    const addedLike = idx === -1;
    if (addedLike) post.likes.push(userId);
    else post.likes.splice(idx, 1);

    if (dbReady) {
      await PostModel.updateOne({ id: post.id }, { $set: { likes: post.likes } }).catch(() => {});
    }
    io.emit('feed_updated', serializePosts());

    if (addedLike && post.authorId !== userId) {
      const actor = users.get(userId);
      emitNotification(post.authorId, {
        type: 'like',
        text: `${actor?.nickname || userId} liked your photo`,
      });
    }
  });

  socket.on('delete_post', async ({ postId }) => {
    const userId = socketToUser.get(socket.id);
    if (!userId || !postId) return;

    const idx = posts.findIndex((p) => p.id === postId && p.authorId === userId);
    if (idx === -1) return;

    posts.splice(idx, 1);
    if (dbReady) {
      await PostModel.deleteOne({ id: postId, authorId: userId }).catch(() => {});
    }
    io.emit('feed_updated', serializePosts());
  });

  socket.on('report_user', async (payload = {}) => {
    const reporterId = socketToUser.get(socket.id);
    const targetUserId = String(payload.targetUserId || '').trim();
    if (!reporterId || !targetUserId || reporterId === targetUserId) return;
    if (!allowSocketAction(socket.id, 'report_user', 3000)) return;

    const allowedReasons = ['Spam', 'Harassment', 'Fake Profile', 'NSFW Photo', 'Other'];
    const reason = allowedReasons.includes(payload.reason) ? payload.reason : 'Other';

    const reportDoc = {
      id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      reporterId,
      targetUserId,
      reason,
      details: String(payload.details || '').trim().slice(0, 300),
      source: String(payload.source || 'profile').slice(0, 30),
      postId: String(payload.postId || '').slice(0, 80),
      roomId: String(payload.roomId || '').slice(0, 80),
      evidenceText: String(payload.evidenceText || '').trim().slice(0, 500),
      evidenceImage: String(payload.evidenceImage || '').slice(0, 500),
      createdAt: Date.now(),
    };

    if (dbReady) {
      await ReportModel.updateOne({ id: reportDoc.id }, { $set: reportDoc }, { upsert: true }).catch(() => {});
    }
    socket.emit('report_submitted', { targetUserId });
  });

  socket.on('send_friend_request', async ({ toUserId }) => {
    if (!allowSocketAction(socket.id, 'friend_req', 2000)) return;
    const fromUserId = socketToUser.get(socket.id);
    const targetId = typeof toUserId === 'string' ? toUserId.trim().toUpperCase() : '';
    if (!fromUserId || !UID_REGEX.test(targetId) || fromUserId === targetId || !users.has(targetId)) return;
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

      const accepter = users.get(userId);
      emitNotification(reqObj.from, {
        type: 'request_accepted',
        text: `${accepter?.nickname || userId} accepted your friend request`,
      });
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

    const remover = users.get(userId);
    emitNotification(friendId, {
      type: 'friend_removed',
      text: `${remover?.nickname || userId} removed you from friends`,
    });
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
    if (!allowSocketAction(socket.id, 'send_dm', 400)) return;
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
    for (const key of socketCooldownMap.keys()) {
      if (key.startsWith(`${socket.id}:`)) socketCooldownMap.delete(key);
    }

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