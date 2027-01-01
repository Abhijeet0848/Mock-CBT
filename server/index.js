import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import dns from 'node:dns/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');

const PORT = Number(process.env.PORT || 3001);
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const MONGODB_DB = process.env.MONGODB_DB || 'exam_simulator';
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';

const API_ACCESS_KEY = (process.env.API_ACCESS_KEY || '').trim();
const ADMIN_API_KEY = (process.env.ADMIN_API_KEY || '').trim();
const REQUIRE_API_KEY = String(process.env.REQUIRE_API_KEY || '').toLowerCase() === 'true';
const ENABLE_DEBUG_API = String(process.env.ENABLE_DEBUG_API || '').toLowerCase() === 'true';
const JWT_SECRET = (process.env.JWT_SECRET || (IS_PROD ? '' : 'dev-insecure-jwt-secret-change-me')).trim();
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

if (IS_PROD && !JWT_SECRET) {
  console.error('[config] JWT_SECRET is required in production.');
  process.exit(1);
}
if (IS_PROD && !process.env.MONGODB_URI) {
  console.error('[config] MONGODB_URI is required in production.');
  process.exit(1);
}
const CORS_ORIGINS = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const BODY_LIMIT = process.env.API_BODY_LIMIT || '2mb';

const ALLOWED_STATE_KEYS = new Set([
  'exam_config',
  'exam_last_diagnostics',
  'exam_active_attempt',
  'ugc_net_active_attempt',
  'ugc_net_last_diagnostics',
]);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}
function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}
function publicUser(user) {
  return { id: String(user._id), email: user.email, name: user.name || '' };
}
function signToken(user) {
  if (!JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  return jwt.sign({ sub: String(user._id), email: user.email }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}
async function getUserFromAuth(req) {
  const header = String(req.headers.authorization || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || !JWT_SECRET) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const userId = String(payload?.sub || '');
    if (!ObjectId.isValid(userId)) return null;
    const database = await connectMongo();
    if (!database) return null;
    const user = await database.collection('users').findOne({ _id: new ObjectId(userId) }, { projection: { passwordHash: 0 } });
    if (!user) return null;
    return user;
  } catch {
    return null;
  }
}
async function requireAuth(req, res, next) {
  if (!JWT_SECRET) return res.status(500).json({ ok: false, error: 'Server auth is not configured' });
  const user = await getUserFromAuth(req);
  if (!user) return res.status(401).json({ ok: false, error: 'Authentication required' });
  req.user = user;
  req.userId = String(user._id);
  next();
}

const app = express();
app.disable('x-powered-by');
if (String(process.env.TRUST_PROXY || '').toLowerCase() === 'true') {
  app.set('trust proxy', 1);
}

app.use(helmet({
  contentSecurityPolicy: false, // Vite/inline styles/fonts may vary; keep basic headers without breaking app
  crossOriginResourcePolicy: { policy: 'same-site' },
}));

app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true); // same-origin/non-browser clients
    if (CORS_ORIGINS.length === 0) {
      return cb(null, !IS_PROD); // dev-friendly; in prod set CORS_ORIGINS
    }
    return cb(null, CORS_ORIGINS.includes(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-api-key', 'Authorization'],
  maxAge: 600,
}));

app.use(express.json({ limit: BODY_LIMIT }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX || 300),
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many requests. Please try again later.' },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 30),
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many auth attempts. Please try again later.' },
});
const debugLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.DEBUG_RATE_LIMIT_MAX || 20),
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many debug requests. Please try again later.' },
});
app.use('/api', apiLimiter);

// Optional API-key protection for all API routes (recommended in deployment).
// Set API_ACCESS_KEY and VITE_APP_API_KEY to the same value.
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/ready') return next();
  if (req.path.startsWith('/auth/')) return next(); // auth uses JWT
  if (!API_ACCESS_KEY) return next();
  return requireApiAccess(req, res, next);
});

let client = null;
let db = null;
let lastError = null;
let lastErrorDetail = null;
let lastDnsDiagnostics = null;
let connectAttempts = 0;
let lastAttemptAt = null;
let lastAttemptMs = null;
let connectedAt = null;
let connecting = null;
const requestLog = [];
const MAX_LOG = 30;

function maskUri(uri) {
  try {
    const u = new URL(uri);
    return `${u.protocol}//${u.username ? `${u.username}:***@` : ''}${u.host}${u.pathname}`;
  } catch {
    return '<unparseable URI>';
  }
}

function describeError(err) {
  return {
    name: err?.name || 'Error',
    code: err?.code ?? null,
    codeName: err?.codeName ?? null,
    message: err?.message || 'Unable to connect to MongoDB',
    cause: err?.cause?.message || null,
  };
}

function safeErrorMessage(err, fallback = 'Request failed') {
  const msg = err?.message || fallback;
  // Avoid leaking connection strings/hosts in client-facing errors.
  return String(msg).replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, '[redacted-mongo-uri]').slice(0, 300);
}

function getProvidedApiKey(req) {
  const headerKey = String(req.headers['x-api-key'] || '').trim();
  if (headerKey) return headerKey;
  const auth = String(req.headers.authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

function requireApiAccess(req, res, next) {
  if (!API_ACCESS_KEY) return next(); // local/default mode; set API_ACCESS_KEY in deployment
  const key = getProvidedApiKey(req);
  if (key && key === API_ACCESS_KEY) return next();
  return res.status(401).json({ ok: false, error: 'Unauthorized' });
}

function requireAdminAccess(req, res, next) {
  const adminKey = ADMIN_API_KEY || API_ACCESS_KEY;
  if (!adminKey) {
    return res.status(403).json({ ok: false, error: 'Debug API is disabled. Configure ADMIN_API_KEY.' });
  }
  const key = getProvidedApiKey(req);
  if (key && key === adminKey) return next();
  return res.status(401).json({ ok: false, error: 'Unauthorized' });
}

function requireMutationAccess(req, res, next) {
  if (REQUIRE_API_KEY) return requireApiAccess(req, res, next);
  return next();
}

async function diagnoseDns(uri) {
  try {
    const u = new URL(uri);
    if (!u.protocol.startsWith('mongodb+srv')) return { scheme: u.protocol, host: u.host };
    const host = u.hostname;
    const [srv, txt] = await Promise.all([
      dns.resolveSrv(`_mongodb._tcp.${host}`).catch((e) => ({ error: e.code || e.message })),
      dns.resolveTxt(host).catch((e) => ({ error: e.code || e.message })),
    ]);
    return {
      scheme: u.protocol,
      host,
      srv: Array.isArray(srv) ? srv.map((r) => `${r.name}:${r.port}`) : srv,
      txt: Array.isArray(txt) ? txt.map((parts) => parts.join('')) : txt,
    };
  } catch (err) {
    return { error: err?.message || 'DNS lookup failed' };
  }
}

function recordRequest(req, res, startedAt) {
  const durationMs = Date.now() - startedAt;
  const entry = {
    time: new Date(startedAt).toISOString(),
    method: req.method,
    path: req.originalUrl,
    status: res.statusCode,
    durationMs,
  };
  requestLog.push(entry);
  if (requestLog.length > MAX_LOG) requestLog.shift();
  if (entry.status >= 400) {
    console.warn(`[api] ${entry.method} ${entry.path} -> ${entry.status} (${durationMs}ms)`);
  }
}

app.use('/api', (req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => recordRequest(req, res, startedAt));
  next();
});

async function connectMongo({ force = false } = {}) {
  if (db && !force) return db;
  if (connecting && !force) return connecting;

  if (db && force) {
    await client.close().catch(() => {});
    client = null;
    db = null;
    connectedAt = null;
  }

  connectAttempts += 1;
  lastAttemptAt = new Date().toISOString();
  const started = Date.now();
  console.log(`[mongo] connect attempt #${connectAttempts} -> ${maskUri(MONGODB_URI)} (db=${MONGODB_DB})`);

  connecting = (async () => {
    try {
      client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
      await client.connect();
      await client.db(MONGODB_DB).command({ ping: 1 });
      db = client.db(MONGODB_DB);
      lastError = null;
      lastErrorDetail = null;
      lastDnsDiagnostics = null;
      connectedAt = new Date().toISOString();
      console.log(`[mongo] CONNECTED to "${MONGODB_DB}" in ${Date.now() - started}ms`);
      return db;
    } catch (err) {
      const detail = describeError(err);
      lastError = detail.message;
      lastErrorDetail = detail;
      db = null;
      console.error(`[mongo] FAILED in ${Date.now() - started}ms :: ${detail.codeName || detail.code || detail.name}: ${detail.message}`);
      if (MONGODB_URI.startsWith('mongodb+srv://')) {
        lastDnsDiagnostics = await diagnoseDns(MONGODB_URI);
      }
      if (client) {
        await client.close().catch(() => {});
        client = null;
      }
      return null;
    } finally {
      lastAttemptMs = Date.now() - started;
      connecting = null;
    }
  })();

  return connecting;
}

connectMongo();

function debugPayload() {
  return {
    ok: true,
    dbName: MONGODB_DB,
    connected: Boolean(db),
    connectAttempts,
    lastAttemptAt,
    lastAttemptMs,
    connectedAt,
    // Do not expose URI/host/DNS/request history unless explicitly enabled for admin use.
    error: db ? null : 'Database unavailable',
  };
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateQuestionsPayload(body) {
  const questions = Array.isArray(body) ? body : body?.questions;
  if (!Array.isArray(questions)) return { error: 'Questions payload must be an array.' };
  if (questions.length > 5000) return { error: 'Too many questions (max 5000).' };
  for (const q of questions) {
    if (!isPlainObject(q)) return { error: 'Each question must be an object.' };
    if (typeof q.id !== 'string' || q.id.length > 200) return { error: 'Question id is invalid.' };
  }
  return { questions };
}

function validatePassagesPayload(body) {
  if (!isPlainObject(body)) return { error: 'Passages payload must be an object.' };
  const entries = Object.entries(body);
  if (entries.length > 1000) return { error: 'Too many passages (max 1000).' };
  for (const [id, p] of entries) {
    if (typeof id !== 'string' || id.length > 200) return { error: 'Passage id is invalid.' };
    if (!isPlainObject(p)) return { error: 'Each passage must be an object.' };
  }
  return { passages: body };
}

function validateAttemptPayload(body) {
  if (!isPlainObject(body)) return { error: 'Attempt payload must be an object.' };
  if (typeof body.id !== 'string' || body.id.length > 200) return { error: 'Attempt id is invalid.' };
  if (typeof body.date !== 'string' || Number.isNaN(Date.parse(body.date))) return { error: 'Attempt date is invalid.' };
  return { attempt: body };
}

function validateStateValue(key, value) {
  if (value === null) return { value: null };
  if (key === 'exam_config') {
    if (!isPlainObject(value)) return { error: 'exam_config must be an object.' };
    return { value };
  }
  if (key === 'exam_active_attempt' || key === 'ugc_net_active_attempt') {
    if (!isPlainObject(value)) return { error: 'Active attempt must be an object.' };
    return { value };
  }
  if (key === 'exam_last_diagnostics' || key === 'ugc_net_last_diagnostics') {
    if (!isPlainObject(value)) return { error: 'Diagnostics must be an object.' };
    return { value };
  }
  // For any future allowed key, only allow JSON objects/arrays/primitives with size bounded by body parser.
  return { value };
}

function getStateKey(req, res) {
  const key = String(req.params.key || '');
  if (!ALLOWED_STATE_KEYS.has(key)) {
    res.status(400).json({ ok: false, error: 'Invalid state key.' });
    return null;
  }
  return key;
}

async function requireDb(req, res, next) {
  const database = await connectMongo();
  if (!database) {
    return res.status(503).json({ ok: false, error: 'Database unavailable' });
  }
  req.db = database;
  next();
}

function getWorkspaceId(req) {
  const raw = String(req.headers['x-workspace-id'] || req.query.workspaceId || 'default').trim();
  const id = raw || 'default';
  return /^[a-zA-Z0-9_-]{1,60}$/.test(id) ? id : 'default';
}

function userFilter(req) {
  const workspaceId = getWorkspaceId(req);
  if (workspaceId === 'default') {
    return { userId: req.userId, $or: [{ workspaceId: 'default' }, { workspaceId: { $exists: false } }] };
  }
  return { userId: req.userId, workspaceId };
}

function ownedFilter(req, extra = {}) {
  return { userId: req.userId, workspaceId: getWorkspaceId(req), ...extra };
}

app.get('/api/health', async (_req, res) => {
  const database = await connectMongo();
  const ok = Boolean(database);
  res.status(ok ? 200 : 503).json({ ok, connected: ok, dbName: MONGODB_DB, uptimeSec: Math.round(process.uptime()) });
});

app.get('/api/ready', async (_req, res) => {
  const database = await connectMongo();
  if (!database) return res.status(503).json({ ok: false, ready: false, error: 'Database unavailable' });
  try {
    await database.command({ ping: 1 });
    return res.json({ ok: true, ready: true });
  } catch {
    return res.status(503).json({ ok: false, ready: false, error: 'Database ping failed' });
  }
});

// Auth
app.post('/api/auth/signup', authLimiter, requireDb, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 100);
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    if (!name) return res.status(400).json({ ok: false, error: 'Name is required.' });
    if (!isValidEmail(email)) return res.status(400).json({ ok: false, error: 'Valid email is required.' });
    if (!isValidPassword(password)) return res.status(400).json({ ok: false, error: 'Password must be 8-128 characters.' });

    const users = req.db.collection('users');
    await users.createIndex({ email: 1 }, { unique: true }).catch(() => {});
    const existing = await users.findOne({ email }, { projection: { _id: 1 } });
    if (existing) return res.status(409).json({ ok: false, error: 'Email is already registered.' });

    const passwordHash = await bcrypt.hash(password, 12);
    const doc = { email, name, passwordHash, createdAt: new Date(), updatedAt: new Date() };
    const result = await users.insertOne(doc);
    const user = { _id: result.insertedId, email, name };
    const token = signToken(user);
    return res.status(201).json({ ok: true, token, user: publicUser(user) });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ ok: false, error: 'Email is already registered.' });
    console.error('[auth] signup failed:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Could not create account.' });
  }
});

app.post('/api/auth/login', authLimiter, requireDb, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    if (!isValidEmail(email) || typeof password !== 'string' || !password) {
      return res.status(400).json({ ok: false, error: 'Invalid email or password.' });
    }
    const user = await req.db.collection('users').findOne({ email });
    if (!user) return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    const ok = await bcrypt.compare(password, user.passwordHash || '');
    if (!ok) return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    const token = signToken(user);
    return res.json({ ok: true, token, user: publicUser(user) });
  } catch (err) {
    console.error('[auth] login failed:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Could not log in.' });
  }
});

app.get('/api/auth/me', requireDb, requireAuth, async (req, res) => {
  return res.json({ ok: true, user: publicUser(req.user) });
});

app.post('/api/auth/change-password', authLimiter, requireDb, requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!isValidPassword(newPassword)) return res.status(400).json({ ok: false, error: 'New password must be 8-128 characters.' });
    const user = await req.db.collection('users').findOne({ _id: req.user._id });
    if (!user) return res.status(401).json({ ok: false, error: 'Authentication required' });
    const ok = await bcrypt.compare(currentPassword, user.passwordHash || '');
    if (!ok) return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await req.db.collection('users').updateOne({ _id: user._id }, { $set: { passwordHash, updatedAt: new Date() } });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[auth] change-password failed:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Could not change password.' });
  }
});

function requireDebugEnabled(req, res, next) {
  if (!ENABLE_DEBUG_API) return res.status(404).json({ ok: false, error: 'Not found' });
  return next();
}

// Debug endpoints (disabled by default; admin-only when enabled)
app.get('/api/debug', debugLimiter, requireDebugEnabled, requireAdminAccess, async (_req, res) => {
  const payload = {
    ...debugPayload(),
    uri: maskUri(MONGODB_URI),
    error: db ? null : lastError,
    errorDetail: db ? null : lastErrorDetail,
    dns: lastDnsDiagnostics,
    recentRequests: requestLog.slice(-20).reverse(),
  };
  if (db) {
    try {
      const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
      payload.collections = {};
      for (const name of names) payload.collections[name] = await db.collection(name).countDocuments();
    } catch (err) {
      payload.collectionsError = safeErrorMessage(err, 'Could not list collections');
    }
  }
  return res.json(payload);
});

app.post('/api/debug/connect', debugLimiter, requireDebugEnabled, requireAdminAccess, async (_req, res) => {
  await connectMongo({ force: true });
  return res.json({ ok: true, connected: Boolean(db), dbName: MONGODB_DB, connectAttempts, lastAttemptAt, lastAttemptMs, connectedAt });
});

// Questions (per-user)
app.get('/api/questions', requireDb, requireAuth, async (req, res) => {
  const docs = await req.db.collection('questions').find(userFilter(req), { projection: { _id: 0, userId: 0 } }).toArray();
  res.json(docs);
});

app.put('/api/questions', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const parsed = validateQuestionsPayload(req.body);
  if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
  const workspaceId = getWorkspaceId(req);
  const questions = parsed.questions.map((q) => ({ ...q, userId: req.userId, workspaceId }));
  const col = req.db.collection('questions');
  await col.deleteMany(userFilter(req));
  if (questions.length > 0) await col.insertMany(questions);
  res.json({ ok: true, count: questions.length, workspaceId });
});

app.delete('/api/questions', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  await Promise.all([
    req.db.collection('questions').deleteMany(userFilter(req)),
    req.db.collection('passages').deleteMany(userFilter(req)),
    req.db.collection('app_state').deleteOne({ _id: `exam_active_attempt:${req.userId}:${workspaceId}` }),
    req.db.collection('app_state').deleteOne({ _id: `exam_active_attempt:${req.userId}` }),
    req.db.collection('app_state').deleteOne({ _id: `ugc_net_active_attempt:${req.userId}:${workspaceId}` }),
    req.db.collection('app_state').deleteOne({ _id: `ugc_net_active_attempt:${req.userId}` }),
  ]);
  res.json({ ok: true });
});

// Passages (per-user)
app.get('/api/passages', requireDb, requireAuth, async (req, res) => {
  const docs = await req.db.collection('passages').find(userFilter(req), { projection: { _id: 0, userId: 0 } }).toArray();
  const map = {};
  for (const doc of docs) {
    if (doc?.id && typeof doc.id === 'string') map[doc.id] = doc;
  }
  res.json(map);
});

app.put('/api/passages', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const parsed = validatePassagesPayload(req.body);
  if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
  const workspaceId = getWorkspaceId(req);
  const list = Object.values(parsed.passages).map((p) => ({ ...p, userId: req.userId, workspaceId }));
  const col = req.db.collection('passages');
  await col.deleteMany(userFilter(req));
  if (list.length > 0) await col.insertMany(list);
  res.json({ ok: true, count: list.length, workspaceId });
});

// Attempt History (per-user)
app.get('/api/history', requireDb, requireAuth, async (req, res) => {
  const docs = await req.db.collection('attempts').find(userFilter(req), { projection: { _id: 0, userId: 0 } }).sort({ date: -1 }).limit(200).toArray();
  res.json(docs);
});

app.post('/api/history', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const parsed = validateAttemptPayload(req.body);
  if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
  const workspaceId = getWorkspaceId(req);
  const attempt = { ...parsed.attempt, userId: req.userId, workspaceId };
  await req.db.collection('attempts').updateOne({ id: attempt.id, userId: req.userId, workspaceId }, { $set: attempt }, { upsert: true });
  const docs = await req.db.collection('attempts').find(userFilter(req), { projection: { _id: 0, userId: 0 } }).sort({ date: -1 }).limit(200).toArray();
  res.json(docs);
});

app.delete('/api/history/:id', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) return res.status(400).json({ ok: false, error: 'Invalid attempt id.' });
  await req.db.collection('attempts').deleteOne({ id, ...userFilter(req) });
  const docs = await req.db.collection('attempts').find(userFilter(req), { projection: { _id: 0, userId: 0 } }).sort({ date: -1 }).limit(200).toArray();
  res.json(docs);
});

app.delete('/api/history', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  await req.db.collection('attempts').deleteMany(userFilter(req));
  res.json([]);
});


// Key-value app_state (allowlisted keys only, per-user/workspace)
function stateDocId(req, key) {
  return `${key}:${req.userId}:${getWorkspaceId(req)}`;
}
function legacyStateDocId(req, key) {
  return `${key}:${req.userId}`;
}

app.get('/api/state/:key', requireDb, requireAuth, async (req, res) => {
  const key = getStateKey(req, res);
  if (!key) return;
  const workspaceId = getWorkspaceId(req);
  let doc = await req.db.collection('app_state').findOne({ _id: stateDocId(req, key) });
  if (!doc && workspaceId === 'default') {
    doc = await req.db.collection('app_state').findOne({ _id: legacyStateDocId(req, key) });
  }
  res.json(doc ? doc.value : null);
});

app.put('/api/state/:key', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const key = getStateKey(req, res);
  if (!key) return;
  const parsed = validateStateValue(key, req.body?.value ?? null);
  if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
  const workspaceId = getWorkspaceId(req);
  await req.db.collection('app_state').updateOne(
    { _id: stateDocId(req, key) },
    { $set: { value: parsed.value, userId: req.userId, workspaceId, key, updatedAt: new Date() } },
    { upsert: true }
  );
  res.json({ ok: true });
});

app.delete('/api/state/:key', requireMutationAccess, requireDb, requireAuth, async (req, res) => {
  const key = getStateKey(req, res);
  if (!key) return;
  await req.db.collection('app_state').deleteOne({ _id: stateDocId(req, key) });
  await req.db.collection('app_state').deleteOne({ _id: legacyStateDocId(req, key) });
  res.json({ ok: true });
});

// Serve built frontend in production (after `npm run build`)
app.use(express.static(distDir, {
  index: false,
  maxAge: IS_PROD ? '1h' : 0,
  etag: true,
}));
app.get('/{*path}', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

app.use((err, _req, res, _next) => {
  console.error('[server] unhandled error:', err?.message || err);
  if (res.headersSent) return;
  const status = Number(err?.status || 500);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    ok: false,
    error: IS_PROD ? 'Internal server error' : safeErrorMessage(err, 'Internal server error'),
  });
});

const server = app.listen(PORT, () => {
  console.log(`MockSetu server listening on http://localhost:${PORT}`);
  console.log(`[security] apiKeyRequired=${Boolean(API_ACCESS_KEY)} requireApiKey=${REQUIRE_API_KEY} debugApi=${ENABLE_DEBUG_API} corsOrigins=${CORS_ORIGINS.length ? CORS_ORIGINS.join(',') : '(dev-open/prod-same-origin-only)'}`);
});

async function shutdown(signal) {
  console.log(`[server] shutting down (${signal})`);
  server.close(() => {});
  try { if (client) await client.close(); } catch {}
  process.exit(0);
}
process.on('SIGINT', () => { shutdown('SIGINT'); });
process.on('SIGTERM', () => { shutdown('SIGTERM'); });
