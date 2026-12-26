'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const ROOT = __dirname;

// Read an optional local .env file without adding external dependencies.
(function loadLocalEnv() {
  const envFile = path.join(ROOT, '.env');
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('='); if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim(); let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('\"') && value.endsWith('\"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
})();
const DATA_DIR = path.join(ROOT, 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
const ADMIN_FILE = path.join(DATA_DIR, 'admin.json');
const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = 'tnnhmef_session'; // Legacy cookie accepted during the transition.
const ADMIN_SESSION_COOKIE = 'tnnhmef_admin_session';
const MEMBER_SESSION_COOKIE = 'tnnhmef_member_session';
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const districts = ["அரியலூர்","செங்கல்பட்டு","சென்னை","கோயம்புத்தூர்","கடலூர்","தர்மபுரி","திண்டுக்கல்","ஈரோடு","கள்ளக்குறிச்சி","காஞ்சிபுரம்","கன்னியாகுமரி","கரூர்","கிருஷ்ணகிரி","மதுரை","மயிலாடுதுறை","நாகப்பட்டினம்","நாமக்கல்","நீலகிரி","பெரம்பலூர்","புதுக்கோட்டை","ராமநாதபுரம்","ராணிப்பேட்டை","சேலம்","சிவகங்கை","தென்காசி","தஞ்சாவூர்","தேனி","தூத்துக்குடி","திருச்சிராப்பள்ளி","திருநெல்வேலி","திருப்பத்தூர்","திருப்பூர்","திருவள்ளூர்","திருவண்ணாமலை","திருவாரூர்","வேலூர்","விழுப்புரம்","விருதுநகர்"];

fs.mkdirSync(DATA_DIR, { recursive: true });
const { Pool } = require('pg');
const usePostgres = Boolean(process.env.DATABASE_URL);
const pool = usePostgres ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false }, max: 5 }) : null;
let store = { members: [], renewals: [], notices: [], officeBearers: [], payments: [], galleryAlbums: [], auditLog: [] };
const sessions = new Map();
const liveUpdateClients = new Set();
const attempts = new Map();
let persistQueue = Promise.resolve();

async function initializeStore() {
  if (!usePostgres) {
    if (!fs.existsSync(STORE_FILE)) fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2));
    try { store = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); }
    catch { throw new Error('data/store.json is invalid. Restore it from a backup or remove it to start with an empty database.'); }
  } else {
    await pool.query('CREATE TABLE IF NOT EXISTS tnnhmef_app_state (state_key TEXT PRIMARY KEY, state_value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    const result = await pool.query("SELECT state_value FROM tnnhmef_app_state WHERE state_key = 'store'");
    if (result.rows.length) store = result.rows[0].state_value;
    else {
      if (fs.existsSync(STORE_FILE)) { try { store = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); } catch {} }
      await pool.query("INSERT INTO tnnhmef_app_state(state_key,state_value) VALUES('store',$1::jsonb) ON CONFLICT(state_key) DO NOTHING", [JSON.stringify(store)]);
    }
  }
  store.members ||= []; store.renewals ||= []; store.notices ||= []; store.officeBearers ||= []; store.payments ||= []; store.galleryAlbums ||= []; store.orders ||= []; store.auditLog ||= []; store.expenses ||= []; store.manualIncomes ||= [];
  store.updatedAt ||= new Date().toISOString();
  // Preserve legacy records while applying current fee rules to new transactions.
  store.members.forEach(m => { if (m.membershipPlan === 'registration_card' && Number(m.paidAmount) === 600) m.legacyFeeRecord = true; });
}

function broadcastLiveUpdate() {
  const payload = `data: ${JSON.stringify({ revision: store.updatedAt || '' })}\n\n`;
  for (const client of liveUpdateClients) {
    try { client.res.write(payload); }
    catch { liveUpdateClients.delete(client); try { clearInterval(client.keepAlive); } catch {} }
  }
}
function persist() {
  store.updatedAt = new Date().toISOString();
  const snapshot = JSON.stringify(store);
  persistQueue = persistQueue.then(async () => {
    if (usePostgres) await pool.query("INSERT INTO tnnhmef_app_state(state_key,state_value,updated_at) VALUES('store',$1::jsonb,NOW()) ON CONFLICT(state_key) DO UPDATE SET state_value=EXCLUDED.state_value, updated_at=NOW()", [snapshot]);
    else await fs.promises.writeFile(STORE_FILE, JSON.stringify(store, null, 2), { mode: 0o600 });
    broadcastLiveUpdate();
  });
  return persistQueue;
}
function json(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders });
  res.end(JSON.stringify(payload));
}
function fail(res, status, message) { return json(res, status, { ok: false, message }); }
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sessionCookieForRole(role) {
  return role === 'admin' ? ADMIN_SESSION_COOKIE : MEMBER_SESSION_COOKIE;
}
function getSession(req, role) {
  const cookies = parseCookies(req);
  // Prefer role-specific cookies so Admin and Member sessions can coexist in one browser.
  // The legacy cookie remains a fallback so existing signed-in users are not abruptly logged out.
  const token = cookies[sessionCookieForRole(role)] || cookies[SESSION_COOKIE];
  const session = token ? sessions.get(token) : null;
  if (!session || (role && session.role !== role)) return null;
  if (session.expiresAt < Date.now()) { sessions.delete(token); return null; }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { token, ...session };
}
function setSession(res, role, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { role, userId, csrf, expiresAt: Date.now() + SESSION_TTL_MS });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const cookieName = sessionCookieForRole(role);
  res.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`);
  return csrf;
}
function clearSession(res, token, role) {
  if (token) sessions.delete(token);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const cookieName = sessionCookieForRole(role);
  res.setHeader('Set-Cookie', `${cookieName}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`);
}
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function requireSession(req, res, role) {
  const session = getSession(req, role);
  if (!session || session.role !== role) { fail(res, 401, 'உள்நுழைவு தேவை. மீண்டும் Login செய்யவும்.'); return null; }
  if (!checkOrigin(req)) { fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.'); return null; }
  if (req.method !== 'GET' && req.headers['x-csrf-token'] !== session.csrf) { fail(res, 403, 'பாதுகாப்பு token தவறானது. மீண்டும் Login செய்யவும்.'); return null; }
  return session;
}
function rateLimit(req, key, max = 8, windowMs = 10 * 60 * 1000) {
  const ip = req.socket.remoteAddress || 'unknown';
  const id = `${ip}:${key}`;
  const now = Date.now();
  const entry = attempts.get(id);
  if (!entry || entry.until < now) { attempts.set(id, { count: 1, until: now + windowMs }); return true; }
  entry.count++;
  return entry.count <= max;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > 6 * 1024 * 1024) { reject(new Error('Request too large')); req.destroy(); } });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
function clean(v, max = 250) { return String(v ?? '').trim().slice(0, max); }
function safeMember(m) {
  return { id: m.id, memberNumber: m.memberNumber, name: m.name, fatherName: m.fatherName || '', dateOfBirth: m.dateOfBirth || '', gender: m.gender || '', address: m.address || '', phone: m.phone, district: m.district, workplace: m.workplace, role: m.role, email: m.email, status: m.status, paidAmount: m.paidAmount, directoryVisible: m.directoryVisible === true, createdAt: m.createdAt, approvedAt: m.approvedAt, cardIssuedAt: m.cardIssuedAt, cardExpiresAt: m.cardExpiresAt, welfareFundExpiresAt: m.welfareFundExpiresAt || null, cardActive: Boolean(m.status === 'approved' && m.cardExpiresAt && new Date(m.cardExpiresAt).getTime() > Date.now()) };
}
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve({ salt, hash: key.toString('hex') })));
}
async function verifyPassword(password, salt, expected) {
  const result = await hashPassword(password, salt);
  const a = Buffer.from(result.hash, 'hex'); const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function addCalendarMonths(dateInput, months) {
  const d = new Date(dateInput); const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
function validPhone(phone) { return /^[6-9]\d{9}$/.test(phone); }
function generateMemberNumber() {
  const highest = store.members.reduce((max, member) => {
    const match = String(member.memberNumber || '').match(/^(?:TNHMEF|TNNHMEF)(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return 'TNNHMEF' + String(highest + 1).padStart(4, '0');
}
function normalizeIdentity(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase('ta-IN').replace(/\s+/g, ' ').trim();
}
function publicNotice(n) { return { id: n.id, title: n.title, body: n.body, createdAt: n.createdAt, updatedAt: n.updatedAt || null, archived: n.archived === true, archivedAt: n.archivedAt || null }; }
function archiveExpiredNotices() {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000; let changed = false;
  for (const notice of store.notices) {
    const created = new Date(notice.createdAt || 0).getTime();
    if (notice.archived !== true && Number.isFinite(created) && created > 0 && created <= cutoff) { notice.archived = true; notice.archivedAt = new Date().toISOString(); changed = true; }
  }
  return changed;
}
function publicOfficeBearer(o) { return { id: o.id, name: o.name, position: o.position, district: o.district || '', level: o.level || 'state', phone: o.phone || '' }; }
function uniqueNotices(items, includeArchived = false) {
  const seen = new Set();
  return [...items].filter(n => includeArchived || n.archived !== true).sort((a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).filter(n => {
    const key = `${String(n.title || '').normalize('NFKC').toLocaleLowerCase('ta-IN').replace(/\s+/g,' ').trim()}\n${String(n.body || '').normalize('NFKC').toLocaleLowerCase('ta-IN').replace(/\s+/g,' ').trim()}`;
    if (seen.has(key)) return false; seen.add(key); return true;
  });
}

// Admin recovery codes are short-lived, single-use, rate-limited, and kept only in memory.
const adminRecoveryCodes = new Map();
const memberRecoveryCodes = new Map();
function getAdminCredentials() {
  if (store.adminCredentials?.username && store.adminCredentials?.salt && store.adminCredentials?.passwordHash) return store.adminCredentials;
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_SALT && process.env.ADMIN_PASSWORD_HASH) return { username: process.env.ADMIN_USERNAME, salt: process.env.ADMIN_SALT, passwordHash: process.env.ADMIN_PASSWORD_HASH };
  if (fs.existsSync(ADMIN_FILE)) return JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));
  return null;
}
function recoveryMailConfig() {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.ADMIN_RECOVERY_EMAIL;
  const from = process.env.RESEND_FROM_EMAIL || 'TN NHMEF Admin Recovery <admin@mail.tnnhmef.org>';
  return { apiKey, to, from, configured: Boolean(apiKey && to) };
}
async function sendMemberRecoveryCode(to, code) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL || 'TN NHMEF Member Support <admin@mail.tnnhmef.org>';
  if (!apiKey) throw new Error('Resend API key is not configured.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'TN NHMEF Member Password Reset OTP',
      text: `Your TN NHMEF password reset verification code is: ${code}\n\nThis code expires in 5 minutes and can be used only once. If you did not request this, ignore this email.`
    })
  });
  if (!response.ok) { const detail = await response.text().catch(() => ''); throw new Error(`Resend API ${response.status}: ${detail.slice(0, 300)}`); }
}
async function sendAdminRecoveryCode(to, code, action) {
  const cfg = recoveryMailConfig();
  if (!cfg.configured) throw new Error('Resend அமைக்கப்படவில்லை. Render Environment-ல் RESEND_API_KEY மற்றும் ADMIN_RECOVERY_EMAIL அமைக்கவும்.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: cfg.from,
      to: [to],
      subject: 'TN NHMEF Admin Account Verification Code',
      text: `TN NHMEF Admin ${action === 'username' ? 'User ID recovery' : 'Password reset'} verification code: ${code}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`
    })
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Resend API ${response.status}: ${detail.slice(0, 500)}`);
  }
}
function getCurrentAdmin() { return getAdminCredentials(); }

async function api(req, res, pathname) {
  if (archiveExpiredNotices()) await persist();
  if (req.method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true, app: 'TN NHMEF', database: usePostgres ? 'PostgreSQL' : 'local JSON fallback', time: new Date().toISOString() });
  if (req.method === 'GET' && pathname === '/api/notices') return json(res, 200, { ok: true, notices: uniqueNotices(store.notices).map(publicNotice) });
  if (req.method === 'GET' && pathname === '/api/office-bearers') return json(res, 200, { ok: true, officeBearers: [...store.officeBearers].sort((a,b) => (a.level === 'state' ? 0 : 1) - (b.level === 'state' ? 0 : 1)).map(publicOfficeBearer) });
  if (req.method === 'GET' && (pathname === '/api/admin/events' || pathname === '/api/member/events')) {
    const role = pathname.includes('/admin/') ? 'admin' : 'member';
    const session = requireSession(req, res, role); if (!session) return;
    res.writeHead(200, { 'Content-Type':'text/event-stream; charset=utf-8', 'Cache-Control':'no-cache, no-transform', 'Connection':'keep-alive', 'X-Accel-Buffering':'no' });
    res.write(`retry: 3000\ndata: ${JSON.stringify({ revision:store.updatedAt || '' })}\n\n`);
    const client = { res, role, token:session.token, keepAlive:null };
    client.keepAlive = setInterval(() => { if (!res.destroyed) res.write(': keep-alive\n\n'); }, 20000);
    liveUpdateClients.add(client);
    req.on('close', () => { liveUpdateClients.delete(client); clearInterval(client.keepAlive); });
    return;
  }
  if (req.method === 'GET' && pathname === '/api/public/revision') return json(res, 200, { ok:true, revision:store.updatedAt || '' });
  if (req.method === 'GET' && pathname === '/api/gallery') { const albums = store.galleryAlbums.filter(a => a.isPublic === true).sort((a,b) => String(b.eventDate || b.createdAt).localeCompare(String(a.eventDate || a.createdAt))); return json(res, 200, { ok:true, albums }); }
  if (req.method === 'GET' && pathname === '/api/districts') return json(res, 200, { ok: true, districts });
  const verifyMatch = pathname.match(/^\/api\/verify\/((?:TNHMEF|TNNHMEF)\d+)$/i);
  if (req.method === 'GET' && verifyMatch) {
    const member = store.members.find(m => String(m.memberNumber || '').toUpperCase() === verifyMatch[1].toUpperCase());
    if (!member || member.status !== 'approved' || !member.memberNumber || !member.cardExpiresAt) return fail(res, 404, 'இந்த உறுப்பினர் அட்டை சரிபார்க்கப்படவில்லை.');
    const expiryTime = new Date(member.cardExpiresAt).getTime();
    const active = Number.isFinite(expiryTime) && expiryTime > Date.now();
    return json(res, 200, {
      ok:true,
      memberNumber:member.memberNumber,
      name:member.name,
      district:member.district || '',
      workplace:member.workplace || '',
      photoData:member.photoData || null,
      cardIssuedAt:member.cardIssuedAt || null,
      cardExpiresAt:member.cardExpiresAt,
      active,
      status:active ? 'Active' : 'Expired'
    });
  }

  if (req.method === 'POST' && pathname === '/api/register') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'register', 5)) return fail(res, 429, 'பலமுறை முயற்சி செய்யப்பட்டுள்ளது. சிறிது நேரம் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req);
    const name = clean(b.name, 100), phone = clean(b.phone, 10), district = clean(b.district, 60), workplace = clean(b.workplace, 150);
    const role = clean(b.role, 100), email = clean(b.email, 120), fatherName = clean(b.fatherName, 100), dateOfBirth = clean(b.dateOfBirth, 20), gender = clean(b.gender, 20), address = clean(b.address, 300), txn = clean(b.txn, 100), notes = clean(b.notes, 600), password = String(b.password || ''), photoData = typeof b.photoData === 'string' ? b.photoData : '';
    const plans = { new_member_100: 100, registration: 100, registration_card: 500 };
    // New applications use the one-time ₹100 registration workflow. Legacy plans remain readable.
    const membershipPlan = clean(b.membershipPlan, 40);
    const paidAmount = plans[membershipPlan];
    if ((membershipPlan === 'new_member_100' || paidAmount === 500) && !photoData) return fail(res, 400, 'உறுப்பினர் அடையாள அட்டைக்குப் புகைப்படம் அவசியம்.');
    const directoryVisible = b.directoryConsent === 'yes';
    if (!name || !validPhone(phone) || !districts.includes(district) || !workplace || !paidAmount || password.length < 8 || password.length > 128) return fail(res, 400, 'அனைத்து கட்டாய விவரங்களையும் சரியாக நிரப்பவும். கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்.');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'கடவுச்சொல் மீட்டெடுக்க சரியான மின்னஞ்சல் முகவரியை கட்டாயம் உள்ளிடவும்.');
    if (photoData && (photoData.length > 240000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photoData))) return fail(res, 400, 'புகைப்படம் சரியான JPG / PNG / WEBP வடிவில் இருக்க வேண்டும்; அளவு குறைவாக இருக்க வேண்டும்.');
    const normalizedName = normalizeIdentity(name);
    const normalizedFatherName = normalizeIdentity(fatherName);
    const duplicateMember = store.members.find(m =>
      m.phone === phone ||
      (dateOfBirth && m.dateOfBirth === dateOfBirth &&
        normalizeIdentity(m.name) === normalizedName &&
        normalizedFatherName && normalizeIdentity(m.fatherName) === normalizedFatherName)
    );
    if (duplicateMember) return fail(res, 409, duplicateMember.memberNumber
      ? `இந்த விவரங்களுக்கு ஏற்கனவே உறுப்பினர் பதிவு உள்ளது. உங்கள் Member ID: ${duplicateMember.memberNumber}. புதிய பதிவு செய்யாமல் Member Login / Renewal பயன்படுத்தவும்.`
      : 'இந்த விவரங்களுக்கு ஏற்கனவே விண்ணப்பம் உள்ளது. புதிய பதிவு செய்யாமல் Member Login செய்து அதன் நிலையைப் பார்க்கவும்.');
    if (txn && (store.members.some(m => m.transactionId === txn) || store.renewals.some(r => r.transactionId === txn) || store.payments.some(p => p.transactionId === txn))) return fail(res, 409, 'இந்த Transaction ID ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது. சரியான Transaction ID-ஐ உள்ளிடவும்.');
    const pass = await hashPassword(password);
    const member = { id: crypto.randomUUID(), memberNumber: null, name, fatherName, dateOfBirth, gender, address, phone, district, workplace, role, email, membershipPlan, paidAmount, transactionId: txn, directoryVisible, notes, passwordSalt: pass.salt, passwordHash: pass.hash, photoData, status: 'pending', createdAt: new Date().toISOString(), approvedAt: null, cardIssuedAt: null, cardExpiresAt: null };
    store.members.push(member);
    store.payments.push({ id: crypto.randomUUID(), memberId: member.id, type: membershipPlan === 'new_member_100' ? 'new_member_100' : membershipPlan === 'registration' ? 'monthly_100' : 'initial_500', monthKey: membershipPlan === 'registration' ? new Date(Date.now() + 330*60*1000).toISOString().slice(0,7) : null, amount: paidAmount, transactionId: txn, status: 'pending', createdAt: member.createdAt, approvedAt: null });
    await persist();
    return json(res, 201, { ok: true, message: 'உங்கள் விண்ணப்பம் பெறப்பட்டது. பதிவு செய்த மொபைல் எண் மற்றும் கடவுச்சொல் மூலம் Member Login செய்யலாம். ₹100 பதிவு கட்டணத்தை நிர்வாகம் Approve செய்த பிறகு Member ID மற்றும் மாதாந்திர உறுப்பினர் அட்டை வழங்கப்படும்.', reference: 'TNH-' + member.id.slice(0, 8).toUpperCase() });
  }

  if (req.method === 'POST' && pathname === '/api/member/recovery/request') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'member-recovery-request', 3, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி செய்யப்பட்டுள்ளது. 15 நிமிடங்கள் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const phone = clean(b.phone, 10);
    const key = crypto.randomBytes(32).toString('hex');
    const genericMessage = 'இந்த எண்ணுக்கு கணக்கு மற்றும் பதிவு செய்யப்பட்ட Email இருந்தால், OTP அனுப்பப்படும். Email Inbox / Spam சரிபார்க்கவும்.';
    const member = validPhone(phone) ? store.members.find(m => m.phone === phone && m.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email)) : null;
    const code = String(crypto.randomInt(100000, 1000000));
    if (member) {
      try {
        await sendMemberRecoveryCode(member.email, code);
        memberRecoveryCodes.set(key, { memberId:member.id, codeHash:crypto.createHash('sha256').update(code).digest('hex'), expiresAt:Date.now()+5*60*1000, attempts:0 });
      } catch (error) {
        console.error('Member recovery email failed:', error.message);
        memberRecoveryCodes.set(key, { memberId:null, codeHash:crypto.randomBytes(32).toString('hex'), expiresAt:Date.now()+5*60*1000, attempts:0 });
      }
    } else {
      memberRecoveryCodes.set(key, { memberId:null, codeHash:crypto.randomBytes(32).toString('hex'), expiresAt:Date.now()+5*60*1000, attempts:0 });
    }
    return json(res, 200, { ok:true, recoveryKey:key, message:genericMessage });
  }
  if (req.method === 'POST' && pathname === '/api/member/recovery/reset') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'member-recovery-reset', 8, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி. சிறிது நேரம் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const key = clean(b.recoveryKey, 100); const code = clean(b.code, 6); const password = String(b.newPassword || '');
    const entry = memberRecoveryCodes.get(key);
    if (!entry || entry.expiresAt < Date.now() || entry.attempts >= 5) { memberRecoveryCodes.delete(key); return fail(res, 400, 'OTP காலாவதியானது அல்லது தவறானது. புதிய OTP பெறவும்.'); }
    entry.attempts++;
    const supplied = crypto.createHash('sha256').update(code).digest('hex');
    const a = Buffer.from(supplied, 'hex'); const expected = Buffer.from(entry.codeHash, 'hex');
    if (!/^\d{6}$/.test(code) || !crypto.timingSafeEqual(a, expected)) return fail(res, 400, 'OTP தவறானது. மீண்டும் சரிபார்க்கவும்.');
    if (password.length < 8 || password.length > 128) return fail(res, 400, 'புதிய கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்.');
    const member = store.members.find(m => m.id === entry.memberId);
    if (!member) { memberRecoveryCodes.delete(key); return fail(res, 400, 'உறுப்பினர் விவரம் கிடைக்கவில்லை.'); }
    const hashed = await hashPassword(password);
    member.passwordSalt = hashed.salt; member.passwordHash = hashed.hash;
    await persist(); memberRecoveryCodes.delete(key);
    for (const [token, session] of sessions.entries()) if (session.role === 'member' && session.userId === member.id) sessions.delete(token);
    return json(res, 200, { ok:true, message:'புதிய கடவுச்சொல் வெற்றிகரமாக அமைக்கப்பட்டது. புதிய Password மூலம் Login செய்யவும்.' });
  }

  if (req.method === 'POST' && pathname === '/api/member/login') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'member-login', 8)) return fail(res, 429, 'பலமுறை தவறான முயற்சி. சிறிது நேரம் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const phone = clean(b.phone, 10); const password = String(b.password || '');
    const member = store.members.find(m => m.phone === phone);
    if (!member || !(await verifyPassword(password, member.passwordSalt, member.passwordHash))) return fail(res, 401, 'மொபைல் எண் அல்லது கடவுச்சொல் தவறானது.');
    const csrf = setSession(res, 'member', member.id);
    return json(res, 200, { ok: true, csrf, message: 'Login வெற்றிகரமாக முடிந்தது.' });
  }
  if (req.method === 'POST' && pathname === '/api/admin/recovery/request') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'admin-recovery-request', 3, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி செய்யப்பட்டுள்ளது. 15 நிமிடங்கள் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const action = clean(b.action, 20);
    if (!['username','password'].includes(action)) return fail(res, 400, 'சரியான recovery வகையைத் தேர்வு செய்யவும்.');
    const admin = getCurrentAdmin(); const cfg = recoveryMailConfig();
    if (!admin || !cfg.configured) return fail(res, 503, 'Admin recovery email அமைக்கப்படவில்லை. Render Environment அமைப்புகளைச் சரிபார்க்கவும்.');
    const code = String(crypto.randomInt(100000, 1000000));
    const key = crypto.randomBytes(24).toString('hex');
    try { await sendAdminRecoveryCode(cfg.to, code, action); }
    catch (error) { console.error('Admin recovery email failed:', error.message); return fail(res, 502, 'OTP மின்னஞ்சல் அனுப்ப முடியவில்லை. Resend API Key மற்றும் அனுப்புநர் Domain அமைப்புகளைச் சரிபார்க்கவும்.'); }
    adminRecoveryCodes.set(key, { codeHash: crypto.createHash('sha256').update(code).digest('hex'), action, expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 });
    return json(res, 200, { ok: true, recoveryKey: key, message: 'OTP உங்கள் நிர்வாகி மின்னஞ்சலுக்கு அனுப்பப்பட்டது. 10 நிமிடங்களுக்குள் பயன்படுத்தவும்.' });
  }
  if (req.method === 'POST' && pathname === '/api/admin/recovery/verify') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'admin-recovery-verify', 6, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி. சிறிது நேரம் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const key = clean(b.recoveryKey, 100); const code = clean(b.code, 6);
    const entry = adminRecoveryCodes.get(key);
    if (!entry || entry.expiresAt < Date.now() || entry.attempts >= 5) { adminRecoveryCodes.delete(key); return fail(res, 400, 'OTP காலாவதியானது அல்லது தவறானது. புதிய OTP பெறவும்.'); }
    entry.attempts++;
    const supplied = crypto.createHash('sha256').update(code).digest('hex');
    const a = Buffer.from(supplied, 'hex'); const expected = Buffer.from(entry.codeHash, 'hex');
    if (!/^\d{6}$/.test(code) || !crypto.timingSafeEqual(a, expected)) return fail(res, 400, 'OTP தவறானது. மீண்டும் சரிபார்க்கவும்.');
    const admin = getCurrentAdmin();
    if (!admin) { adminRecoveryCodes.delete(key); return fail(res, 503, 'Admin கணக்கு கிடைக்கவில்லை.'); }
    if (entry.action === 'username') {
      adminRecoveryCodes.delete(key);
      return json(res, 200, { ok: true, action: 'username', username: admin.username, message: 'உங்கள் Admin User ID சரிபார்க்கப்பட்டது.' });
    }
    const password = String(b.newPassword || '');
    if (password.length < 8 || password.length > 128) return fail(res, 400, 'புதிய கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்.');
    const hashed = await hashPassword(password);
    store.adminCredentials = { username: admin.username, salt: hashed.salt, passwordHash: hashed.hash };
    await persist();
    adminRecoveryCodes.delete(key);
    for (const [token, session] of sessions.entries()) if (session.role === 'admin') sessions.delete(token);
    return json(res, 200, { ok: true, action: 'password', message: 'புதிய Admin Password அமைக்கப்பட்டது. மீண்டும் Login செய்யவும்.' });
  }

  if (req.method === 'POST' && pathname === '/api/admin/login') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'admin-login', 5, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி. 15 நிமிடங்கள் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req);
    const admin = getCurrentAdmin();
    if (!admin) return fail(res, 503, 'Admin கணக்கு அமைக்கப்படவில்லை. Hosting Environment Variables-ல் ADMIN_USERNAME, ADMIN_SALT, ADMIN_PASSWORD_HASH அமைக்கவும்.');
    const username = clean(b.username, 80); const password = String(b.password || '');
    if (username !== admin.username || !(await verifyPassword(password, admin.salt, admin.passwordHash))) return fail(res, 401, 'பயனர் பெயர் அல்லது கடவுச்சொல் தவறானது.');
    const csrf = setSession(res, 'admin', 'admin');
    return json(res, 200, { ok: true, csrf, message: 'Admin Login வெற்றி.' });
  }

  if (req.method === 'POST' && pathname === '/api/member/logout') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    clearSession(res, session.token, 'member'); return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && pathname === '/api/admin/logout') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    clearSession(res, session.token, 'admin'); return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && pathname === '/api/member/revision') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    return json(res, 200, { ok:true, revision:store.updatedAt || '' });
  }
  if (req.method === 'GET' && pathname === '/api/member/me') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member) return fail(res, 404, 'உறுப்பினர் பதிவு கிடைக்கவில்லை.');
    const safe = { ...safeMember(member), photoData: member.photoData || null };
    const pendingRenewal = store.renewals.some(r => r.memberId === member.id && r.status === 'pending');
    const pendingWelfare = store.payments.some(p => p.memberId === member.id && p.type === 'welfare_500' && p.status === 'pending');
    const welfareExpiresAt = member.welfareFundExpiresAt || (Number(member.paidAmount) === 500 ? member.cardExpiresAt || null : null);
    const welfareRenewalEligible = !welfareExpiresAt || new Date(welfareExpiresAt).getTime() <= Date.now();
    const expiresAt = member.cardExpiresAt ? new Date(member.cardExpiresAt).getTime() : 0;
    const renewalEligible = !expiresAt || expiresAt <= Date.now() + 30 * 24 * 60 * 60 * 1000;
    const currentMonthKey = new Date(Date.now() + 330*60*1000).toISOString().slice(0,7);
    const monthlyPaidCurrent = Number(member.paidAmount) !== 100 || store.payments.some(p => p.memberId === member.id && p.monthKey === currentMonthKey && p.status === 'approved');
    const monthlyAccessActive = Number(member.paidAmount) !== 100 || monthlyPaidCurrent;
    const monthlyPaymentPending = Number(member.paidAmount) === 100 && store.payments.some(p => p.memberId === member.id && p.monthKey === currentMonthKey && p.status === 'pending');
    const paymentHistory = store.payments.filter(p => p.memberId === member.id).sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(p => ({ amount:p.amount, transactionId:p.transactionId, status:p.status, type:p.type, monthKey:p.monthKey || null, createdAt:p.createdAt, approvedAt:p.approvedAt || null }));
    const renewalHistory = store.renewals.filter(r => r.memberId === member.id).sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(r => ({ amount:r.amount, transactionId:r.transactionId, status:r.status, type:r.type || null, createdAt:r.createdAt, approvedAt:r.approvedAt || null }));
    return json(res, 200, { ok: true, revision:store.updatedAt || '', member: safe, active: safe.cardActive, welfareExpiresAt, welfareRenewalEligible, pendingWelfare, notices: uniqueNotices(store.notices).map(publicNotice), pendingRenewal, renewalEligible, renewalHistory, paymentHistory, monthlyAccessActive, monthlyPaymentPending, currentMonthKey });
  }
  if (req.method === 'GET' && pathname === '/api/member/gallery') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved') return fail(res, 403, 'அங்கீகரிக்கப்பட்ட உறுப்பினர்கள் மட்டுமே Gallery பார்க்க முடியும்.');
    const currentMonthKey = new Date(Date.now() + 330*60*1000).toISOString().slice(0,7);
    const access = Number(member.paidAmount) === 100
      ? store.payments.some(p => p.memberId === member.id && p.monthKey === currentMonthKey && p.status === 'approved')
      : Boolean(member.cardExpiresAt && new Date(member.cardExpiresAt).getTime() > Date.now());
    if (!access) return fail(res, 403, 'செயலில் உள்ள உறுப்பினர் அணுகல் தேவை.');
    const albums = [...store.galleryAlbums].sort((a,b) => String(b.eventDate || b.createdAt).localeCompare(String(a.eventDate || a.createdAt)));
    return json(res, 200, { ok:true, albums });
  }

  if (req.method === 'GET' && pathname === '/api/member/directory') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved' || !member.cardExpiresAt || new Date(member.cardExpiresAt).getTime() <= Date.now()) return fail(res, 403, 'செயலில் உள்ள 4 மாத உறுப்பினர் அட்டை கொண்ட உறுப்பினர்கள் மட்டுமே பட்டியலைப் பார்க்க முடியும்.');
    const members = store.members.filter(m => m.status === 'approved' && m.directoryVisible === true && m.cardExpiresAt && new Date(m.cardExpiresAt).getTime() > Date.now()).map(m => ({ memberNumber: m.memberNumber, name: m.name, district: m.district, active: true }));
    return json(res, 200, { ok: true, members });
  }
  if (req.method === 'POST' && pathname === '/api/member/directory-visibility') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved') return fail(res, 403, 'அங்கீகரிக்கப்பட்ட உறுப்பினர்கள் மட்டுமே இந்த அமைப்பை மாற்ற முடியும்.');
    const b = await readBody(req);
    if (typeof b.visible !== 'boolean') return fail(res, 400, 'சரியான தேர்வை வழங்கவும்.');
    member.directoryVisible = b.visible; await persist();
    return json(res, 200, { ok:true, directoryVisible:member.directoryVisible, message:member.directoryVisible ? 'உங்கள் பெயர் உறுப்பினர் பட்டியலில் காட்டப்படும்.' : 'உங்கள் பெயர் உறுப்பினர் பட்டியலில் இருந்து மறைக்கப்பட்டது.' });
  }

  if (req.method === 'POST' && pathname === '/api/member/renew') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved') return fail(res, 403, 'உறுப்பினர் பதிவு அங்கீகரிக்கப்பட்டிருக்க வேண்டும்.');
    const b = await readBody(req); const txn = clean(b.txn, 100); const amount = Number(b.amount);
    if (!txn) return fail(res, 400, 'UPI Transaction ID அவசியம்.');
    if (![100,200,300,400,500,600,700,800,900,1000,1100].includes(amount)) return fail(res, 400, '₹100 முதல் ₹1,100 வரை ₹100 இடைவெளியில் Renewal தொகையைத் தேர்வு செய்யவும்.');
    const activeExpiry = member.cardExpiresAt ? new Date(member.cardExpiresAt).getTime() : 0;
    if (activeExpiry > Date.now()) return fail(res, 409, `உங்கள் உறுப்பினர் அட்டை ${new Date(activeExpiry).toLocaleDateString('ta-IN')} வரை செல்லுபடியாக உள்ளது. காலாவதியான பிறகு மாத Renewal செய்யலாம்.`);
    if (store.members.some(m => m.transactionId === txn) || store.renewals.some(r => r.transactionId === txn) || store.payments.some(p => p.transactionId === txn)) return fail(res, 409, 'இந்த Transaction ID ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது.');
    if (store.renewals.some(r => r.memberId === member.id && r.status === 'pending')) return fail(res, 409, 'ஏற்கனவே ஒரு Renewal கோரிக்கை நிலுவையில் உள்ளது.');
    const renewal = { id: crypto.randomUUID(), memberId: member.id, transactionId: txn, amount, type: 'card_monthly_amount', status: 'pending', createdAt: new Date().toISOString() };
    store.renewals.push(renewal); await persist();
    return json(res, 201, { ok: true, message: 'Renewal கோரிக்கை நிர்வாகி சரிபார்ப்பிற்காக அனுப்பப்பட்டது.' });
  }

  if (req.method === 'POST' && pathname === '/api/member/welfare-payment') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved' || !member.memberNumber) return fail(res, 403, 'Admin Approve செய்யப்பட்ட உறுப்பினர் மட்டுமே நல நிதி செலுத்த முடியும்.');
    const b = await readBody(req); const txn = clean(b.txn, 100);
    if (!txn) return fail(res, 400, 'UPI Transaction ID அவசியம்.');
    if (store.payments.some(p => p.transactionId === txn) || store.members.some(m => m.transactionId === txn) || store.renewals.some(r => r.transactionId === txn)) return fail(res, 409, 'இந்த Transaction ID ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது.');
    if (store.payments.some(p => p.memberId === member.id && p.type === 'welfare_500' && p.status === 'pending')) return fail(res, 409, 'நல நிதி கட்டணம் ஏற்கனவே Admin ஒப்புதலுக்காக நிலுவையில் உள்ளது.');
    if (member.welfareFundExpiresAt && new Date(member.welfareFundExpiresAt).getTime() > Date.now()) return fail(res, 409, `உங்கள் நல நிதி ${new Date(member.welfareFundExpiresAt).toLocaleDateString('ta-IN')} வரை செல்லுபடியாக உள்ளது.`);
    store.payments.push({ id:crypto.randomUUID(), memberId:member.id, type:'welfare_500', amount:500, transactionId:txn, status:'pending', createdAt:new Date().toISOString(), approvedAt:null });
    await persist(); return json(res, 201, {ok:true,message:'₹500 நல நிதி கோரிக்கை Admin ஒப்புதலுக்கு அனுப்பப்பட்டது.'});
  }

  if (req.method === 'POST' && pathname === '/api/member/monthly-payment') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved' || Number(member.paidAmount) !== 100) return fail(res, 403, '₹100 மாதாந்திர உறுப்பினர்களுக்கு மட்டும் இந்த கட்டணம் பொருந்தும்.');
    const b = await readBody(req); const txn = clean(b.txn, 100);
    if (!txn) return fail(res, 400, 'UPI Transaction ID அவசியம்.');
    if (store.payments.some(p => p.transactionId === txn) || store.members.some(m => m.transactionId === txn) || store.renewals.some(r => r.transactionId === txn)) return fail(res, 409, 'இந்த Transaction ID ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது.');
    const monthKey = clean(b.monthKey, 7);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return fail(res, 400, 'சரியான மாதத்தைத் தேர்வு செய்யவும்.');
    if (store.payments.some(p => p.memberId === member.id && p.monthKey === monthKey && p.status !== 'rejected')) return fail(res, 409, 'இந்த மாதத்திற்கான கட்டணப் பதிவு ஏற்கனவே உள்ளது.');
    store.payments.push({ id: crypto.randomUUID(), memberId: member.id, type: 'monthly_100', monthKey, amount: 100, transactionId: txn, status: 'pending', createdAt: new Date().toISOString(), approvedAt: null });
    await persist(); return json(res, 201, { ok:true, message:'₹100 மாதாந்திர கட்டணக் கோரிக்கை நிர்வாகி சரிபார்ப்பிற்கு அனுப்பப்பட்டது.' });
  }

  const monthlyPaymentAction = pathname.match(/^\/api\/admin\/payments\/([a-f0-9-]+)\/(approve|reject)$/i);
  if (req.method === 'POST' && monthlyPaymentAction) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const payment = store.payments.find(p => p.id === monthlyPaymentAction[1]);
    if (!payment || payment.status !== 'pending') return fail(res, 404, 'நிலுவை கட்டணம் கிடைக்கவில்லை.');
    const paymentMember = store.members.find(m => m.id === payment.memberId);
    if (!paymentMember || paymentMember.status === 'rejected') return fail(res, 409, 'நிராகரிக்கப்பட்ட விண்ணப்பத்தின் கட்டணத்தை Approve செய்ய முடியாது.');
    payment.status = monthlyPaymentAction[2] === 'approve' ? 'approved' : 'rejected';
    payment.approvedAt = payment.status === 'approved' ? new Date().toISOString() : null;
    if (payment.status === 'approved' && payment.type === 'welfare_500') {
      const welfareMember = store.members.find(m => m.id === payment.memberId);
      if (!welfareMember || welfareMember.status !== 'approved' || !welfareMember.memberNumber) return fail(res, 409, 'உறுப்பினர் அங்கீகாரம் / Member ID சரிபார்க்கப்படவில்லை.');
      const legacyWelfareExpiry = Number(welfareMember.paidAmount) === 500 ? welfareMember.cardExpiresAt : null;
      const oldWelfareExpiry = welfareMember.welfareFundExpiresAt ? new Date(welfareMember.welfareFundExpiresAt) : legacyWelfareExpiry ? new Date(legacyWelfareExpiry) : new Date();
      const welfareStart = oldWelfareExpiry > new Date() ? oldWelfareExpiry : new Date();
      welfareMember.welfareFundExpiresAt = addCalendarMonths(welfareStart, 4).toISOString();
      welfareMember.welfareFundApprovedAt = payment.approvedAt;
    }
    payment.rejectedAt = payment.status === 'rejected' ? new Date().toISOString() : null;
    await persist(); return json(res, 200, { ok:true, message: payment.status === 'approved' ? 'கட்டணம் அங்கீகரிக்கப்பட்டது.' : 'கட்டணம் நிராகரிக்கப்பட்டது.' });
  }

  if (req.method === 'GET' && pathname === '/api/member/finance-summary') {
    const session = requireSession(req, res, 'member'); if (!session) return;
    const member = store.members.find(m => m.id === session.userId);
    if (!member || member.status !== 'approved') return fail(res, 403, 'அங்கீகரிக்கப்பட்ட உறுப்பினர்கள் மட்டுமே நிதி நிலை அறிக்கையைப் பார்க்க முடியும்.');
    const seen = new Set(); let incomeTotal = 0;
    for (const payment of store.payments) {
      if (payment.status !== 'approved') continue;
      const key = payment.transactionId || payment.id; if (seen.has(key)) continue; seen.add(key);
      incomeTotal += Number(payment.amount || 0);
    }
    for (const renewal of store.renewals) {
      if (renewal.status !== 'approved') continue;
      const key = renewal.transactionId || renewal.id; if (seen.has(key)) continue; seen.add(key);
      incomeTotal += Number(renewal.amount || 0);
    }
    for (const income of (store.manualIncomes || [])) incomeTotal += Number(income.amount || 0);
    const expenseTotal = (store.expenses || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return json(res, 200, { ok:true, incomeTotal, expenseTotal, balance:incomeTotal-expenseTotal, asOf:new Date().toISOString() });
  }

  if (req.method === 'GET' && pathname === '/api/admin/finance') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const approvedIncome = [];
    const seenTransactions = new Set();
    for (const payment of store.payments) {
      if (payment.status !== 'approved') continue;
      const key = payment.transactionId || payment.id;
      if (seenTransactions.has(key)) continue;
      seenTransactions.add(key);
      const member = store.members.find(m => m.id === payment.memberId);
      approvedIncome.push({ id:payment.id, date:payment.approvedAt || payment.createdAt, description:payment.type === 'monthly_100' ? 'மாதாந்திர உறுப்பினர் கட்டணம்' : 'உறுப்பினர் கட்டணம்', category:payment.type || 'payment', amount:Number(payment.amount || 0), transactionId:payment.transactionId || '', memberName:member?.name || '', memberNumber:member?.memberNumber || '' });
    }
    for (const renewal of store.renewals) {
      if (renewal.status !== 'approved') continue;
      const key = renewal.transactionId || renewal.id;
      if (seenTransactions.has(key)) continue;
      seenTransactions.add(key);
      const member = store.members.find(m => m.id === renewal.memberId);
      approvedIncome.push({ id:renewal.id, date:renewal.approvedAt || renewal.createdAt, description:renewal.type === 'renewal_400' ? '4 மாத அட்டை புதுப்பிப்பு' : 'உறுப்பினர் கட்டணம்', category:renewal.type || 'renewal', amount:Number(renewal.amount || 0), transactionId:renewal.transactionId || '', memberName:member?.name || '', memberNumber:member?.memberNumber || '' });
    }
    for (const item of (store.manualIncomes || [])) approvedIncome.push({ ...item, source:'manual', memberName:'', memberNumber:'', transactionId:'' });
    const expenses = store.expenses.map(e => ({ ...e, amount:Number(e.amount || 0) })).sort((a,b) => String(b.date).localeCompare(String(a.date)));
    const incomeTotal = approvedIncome.reduce((sum,x) => sum + x.amount, 0);
    const expenseTotal = expenses.reduce((sum,x) => sum + x.amount, 0);
    return json(res, 200, { ok:true, income:approvedIncome.sort((a,b)=>String(b.date).localeCompare(String(a.date))), expenses, incomeTotal, expenseTotal, balance:incomeTotal-expenseTotal });
  }
  if (req.method === 'POST' && pathname === '/api/admin/incomes') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const b = await readBody(req);
    const dateValue = clean(b.date, 10), category = clean(b.category, 80), description = clean(b.description, 240), amount = Number(b.amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || Number.isNaN(Date.parse(dateValue)) || !category || !description || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) return fail(res, 400, 'தேதி, வரவு வகை, விவரம் மற்றும் சரியான தொகையை உள்ளிடவும்.');
    const income = { id:crypto.randomUUID(), date:dateValue, category, description, amount:Math.round(amount*100)/100, note:clean(b.note,300), createdAt:new Date().toISOString(), createdBy:session.userId };
    store.manualIncomes.push(income);
    store.auditLog.push({ id:crypto.randomUUID(), action:'finance_manual_income_added', incomeId:income.id, amount:income.amount, at:new Date().toISOString() });
    await persist(); return json(res, 201, { ok:true, income, message:'கைமுறை வரவு பதிவு சேமிக்கப்பட்டது.' });
  }
  const editIncomeMatch = pathname.match(/^\/api\/admin\/incomes\/([a-f0-9-]+)$/i);
  if (req.method === 'PUT' && editIncomeMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const income = (store.manualIncomes || []).find(x => x.id === editIncomeMatch[1]); if (!income) return fail(res, 404, 'கைமுறை வரவு பதிவு கிடைக்கவில்லை.');
    const b = await readBody(req); const dateValue = clean(b.date,10), category = clean(b.category,80), description = clean(b.description,240), amount = Number(b.amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || Number.isNaN(Date.parse(dateValue)) || !category || !description || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) return fail(res, 400, 'தேதி, வரவு வகை, விவரம் மற்றும் சரியான தொகையை உள்ளிடவும்.');
    Object.assign(income,{date:dateValue,category,description,amount:Math.round(amount*100)/100,note:clean(b.note,300),updatedAt:new Date().toISOString(),updatedBy:session.userId});
    store.auditLog.push({id:crypto.randomUUID(),action:'finance_manual_income_updated',incomeId:income.id,amount:income.amount,at:new Date().toISOString()});
    await persist(); return json(res,200,{ok:true,message:'கைமுறை வரவு திருத்தப்பட்டது.'});
  }
  const deleteIncomeMatch = pathname.match(/^\/api\/admin\/incomes\/([a-f0-9-]+)$/i);
  if (req.method === 'DELETE' && deleteIncomeMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const index = (store.manualIncomes || []).findIndex(x => x.id === deleteIncomeMatch[1]); if (index < 0) return fail(res,404,'கைமுறை வரவு பதிவு கிடைக்கவில்லை.');
    const [removed] = store.manualIncomes.splice(index,1);
    store.auditLog.push({id:crypto.randomUUID(),action:'finance_manual_income_deleted',incomeId:removed.id,amount:removed.amount,at:new Date().toISOString()});
    await persist(); return json(res,200,{ok:true,message:'கைமுறை வரவு நீக்கப்பட்டது.'});
  }

  if (req.method === 'POST' && pathname === '/api/admin/expenses') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const b = await readBody(req);
    const dateValue = clean(b.date, 10), category = clean(b.category, 80), description = clean(b.description, 240), amount = Number(b.amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || Number.isNaN(Date.parse(dateValue)) || !category || !description || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) return fail(res, 400, 'தேதி, செலவு வகை, விவரம் மற்றும் சரியான தொகையை உள்ளிடவும்.');
    const expense = { id:crypto.randomUUID(), date:dateValue, category, description, amount:Math.round(amount*100)/100, note:clean(b.note,300), createdAt:new Date().toISOString(), createdBy:session.userId };
    store.expenses.push(expense);
    store.auditLog.push({ id:crypto.randomUUID(), action:'finance_expense_added', expenseId:expense.id, amount:expense.amount, at:new Date().toISOString() });
    await persist();
    return json(res, 201, { ok:true, expense, message:'செலவு பதிவு சேமிக்கப்பட்டது.' });
  }
  const deleteExpenseMatch = pathname.match(/^\/api\/admin\/expenses\/([a-f0-9-]+)$/i);
  if (req.method === 'DELETE' && deleteExpenseMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const index = store.expenses.findIndex(e => e.id === deleteExpenseMatch[1]);
    if (index < 0) return fail(res, 404, 'செலவு பதிவு கிடைக்கவில்லை.');
    const [removed] = store.expenses.splice(index, 1);
    store.auditLog.push({ id:crypto.randomUUID(), action:'finance_expense_deleted', expenseId:removed.id, amount:removed.amount, at:new Date().toISOString() });
    await persist(); return json(res, 200, { ok:true, message:'செலவு பதிவு நீக்கப்பட்டது.' });
  }

  if (req.method === 'GET' && pathname === '/api/admin/backup') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const backup = JSON.stringify({ exportedAt:new Date().toISOString(), store }, null, 2);
    res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Content-Disposition':`attachment; filename="TN_NHMEF_Backup_${new Date().toISOString().slice(0,10)}.json"`, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' });
    return res.end(backup);
  }
  const markTestMatch = pathname.match(/^\/api\/admin\/members\/([a-f0-9-]+)\/mark-test$/i);
  if (req.method === 'POST' && markTestMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const member = store.members.find(m => m.id === markTestMatch[1]); if (!member) return fail(res, 404, 'உறுப்பினர் பதிவு கிடைக்கவில்லை.');
    const b = await readBody(req);
    if (b.confirmText !== 'MARK AS TEST') return fail(res, 400, 'சோதனைப் பதிவாகக் குறிக்க உறுதிப்படுத்தவும்.');
    member.isTest = true;
    store.auditLog.push({ id:crypto.randomUUID(), action:'mark_test_record', memberId:member.id, memberNumber:member.memberNumber || null, at:new Date().toISOString() });
    await persist(); return json(res, 200, { ok:true, message:'இந்த பதிவு TEST எனக் குறிக்கப்பட்டது.' });
  }
  const unmarkTestMatch = pathname.match(/^\/api\/admin\/members\/([a-f0-9-]+)\/unmark-test$/i);
  if (req.method === 'POST' && unmarkTestMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const member = store.members.find(m => m.id === unmarkTestMatch[1]); if (!member) return fail(res, 404, 'உறுப்பினர் பதிவு கிடைக்கவில்லை.');
    const b = await readBody(req);
    if (b.confirmText !== 'UNMARK TEST') return fail(res, 400, 'TEST குறியை நீக்க உறுதிப்படுத்தவும்.');
    member.isTest = false;
    store.auditLog.push({ id:crypto.randomUUID(), action:'unmark_test_record', memberId:member.id, memberNumber:member.memberNumber || null, at:new Date().toISOString() });
    await persist(); return json(res, 200, { ok:true, message:'TEST குறி நீக்கப்பட்டது. இந்தப் பதிவு இனி Clear செய்யப்படாது.' });
  }
  if (req.method === 'POST' && pathname === '/api/admin/test-data/clear') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const b = await readBody(req);
    if (b.confirmText !== 'CLEAR TEST DATA') return fail(res, 400, 'CLEAR TEST DATA என்று சரியாக உள்ளிடவும்.');
    const testIds = new Set(store.members.filter(m => m.isTest === true).map(m => m.id));
    const count = testIds.size;
    if (!count) return json(res, 200, { ok:true, removed:0, message:'Clear செய்ய TEST பதிவுகள் இல்லை.' });
    const removedNumbers = store.members.filter(m => testIds.has(m.id)).map(m => m.memberNumber).filter(Boolean);
    store.members = store.members.filter(m => !testIds.has(m.id));
    store.payments = store.payments.filter(p => !testIds.has(p.memberId));
    store.renewals = store.renewals.filter(r => !testIds.has(r.memberId));
    store.auditLog.push({ id:crypto.randomUUID(), action:'clear_test_data', removedCount:count, removedMemberNumbers:removedNumbers, at:new Date().toISOString() });
    await persist();
    return json(res, 200, { ok:true, removed:count, removedMemberNumbers:removedNumbers, message:`${count} TEST உறுப்பினர் பதிவுகள் மற்றும் அவற்றின் கட்டண / Renewal பதிவுகள் நீக்கப்பட்டன.` });
  }
  if (req.method === 'GET' && pathname === '/api/admin/orders') { const session=requireSession(req,res,'admin'); if(!session)return; return json(res,200,{ok:true,orders:(store.orders||[]).map(o=>({id:o.id,title:o.title,fileName:o.fileName,size:o.size,createdAt:o.createdAt}))}); }
  if (req.method === 'POST' && pathname === '/api/admin/orders') { const session=requireSession(req,res,'admin'); if(!session)return; const b=await readBody(req); const title=clean(b.title,160); const fileName=clean(b.fileName,180).replace(/[\\/\\\\]/g,'_'); const data=String(b.data||''); if(!title||!fileName.toLowerCase().endsWith('.pdf')||!/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(data))return fail(res,400,'தலைப்பு மற்றும் சரியான PDF கோப்பைத் தேர்வு செய்யவும்.'); const buffer=Buffer.from(data.slice(data.indexOf(',')+1),'base64'); if(!buffer.length||buffer.length>4*1024*1024||buffer.subarray(0,5).toString()!=='%PDF-')return fail(res,400,'PDF கோப்பு 4 MB-க்குள் இருக்க வேண்டும்; சரியான PDF ஆக இருக்க வேண்டும்.'); store.orders ||= []; if(store.orders.length>=50)return fail(res,409,'அதிகபட்சம் 50 PDF ஆவணங்கள் மட்டுமே பதிவேற்ற முடியும்.'); const total=store.orders.reduce((n,o)=>n+Number(o.size||0),0); if(total+buffer.length>50*1024*1024)return fail(res,409,'PDF சேமிப்பு வரம்பு 50 MB நிறைந்துள்ளது.'); const order={id:crypto.randomUUID(),title,fileName,size:buffer.length,data:buffer.toString('base64'),createdAt:new Date().toISOString()}; store.orders.push(order); store.auditLog.push({id:crypto.randomUUID(),action:'upload_go_order',orderId:order.id,at:new Date().toISOString()}); await persist(); return json(res,201,{ok:true,message:'PDF பதிவேற்றப்பட்டது.'}); }
  if (req.method === 'GET' && /^\/api\/(admin|member)\/orders\/[a-f0-9-]+\/pdf$/i.test(pathname)) { const role=pathname.startsWith('/api/admin/')?'admin':'member'; const session=requireSession(req,res,role); if(!session)return; if(role==='member'){const m=store.members.find(x=>x.id===session.userId);if(!m||m.status!=='approved')return fail(res,403,'அங்கீகரிக்கப்பட்ட உறுப்பினர்கள் மட்டுமே PDF பார்க்க முடியும்.');} const id=pathname.split('/')[4]; const order=(store.orders||[]).find(o=>o.id===id); if(!order)return fail(res,404,'PDF ஆவணம் கிடைக்கவில்லை.'); const bytes=Buffer.from(order.data,'base64'); res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':bytes.length,'Content-Disposition':`inline; filename="${String(order.fileName||'order.pdf').replace(/[\"\r\n]/g,'_')}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}); return res.end(bytes); }
  const deleteOrder=pathname.match(/^\/api\/admin\/orders\/([a-f0-9-]+)$/i); if(req.method==='DELETE'&&deleteOrder){const session=requireSession(req,res,'admin');if(!session)return;store.orders||=[];const before=store.orders.length;store.orders=store.orders.filter(o=>o.id!==deleteOrder[1]);if(store.orders.length===before)return fail(res,404,'PDF ஆவணம் கிடைக்கவில்லை.');store.auditLog.push({id:crypto.randomUUID(),action:'delete_go_order',orderId:deleteOrder[1],at:new Date().toISOString()});await persist();return json(res,200,{ok:true});}
  if (req.method === 'GET' && pathname === '/api/member/orders') { const session=requireSession(req,res,'member'); if(!session)return; const member=store.members.find(m=>m.id===session.userId); if(!member||member.status!=='approved')return fail(res,403,'அங்கீகரிக்கப்பட்ட உறுப்பினர்கள் மட்டுமே G.O.s / Orders பார்க்க முடியும்.'); return json(res,200,{ok:true,orders:(store.orders||[]).map(o=>({id:o.id,title:o.title,fileName:o.fileName,size:o.size,createdAt:o.createdAt}))}); }
  if (req.method === 'GET' && pathname === '/api/admin/gallery') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    return json(res, 200, { ok:true, albums:store.galleryAlbums });
  }
  if (req.method === 'POST' && pathname === '/api/admin/gallery') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const b = await readBody(req);
    const title = clean(b.title, 140), eventDate = clean(b.eventDate, 10), district = clean(b.district, 60);
    const isPublic = b.isPublic === true;
    const photos = Array.isArray(b.photos) ? b.photos : [];
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || (district && !districts.includes(district))) return fail(res, 400, 'Album பெயர், சரியான நிகழ்ச்சி தேதி மற்றும் மாவட்டத்தைச் சரிபார்க்கவும்.');
    if (!photos.length || photos.length > 8) return fail(res, 400, 'ஒரு Album-க்கு 1 முதல் 8 புகைப்படங்கள் வரை சேர்க்கவும்.');
    const validPhotos = [];
    for (const photo of photos) {
      if (typeof photo !== 'string' || photo.length > 500000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) return fail(res, 400, 'புகைப்படம் சரியான வடிவில் இல்லை அல்லது அளவு அதிகமாக உள்ளது. ஒவ்வொரு புகைப்படமும் சுருக்கப்பட்ட JPG / PNG / WEBP ஆக இருக்க வேண்டும்.');
      validPhotos.push(photo);
    }
    if (store.galleryAlbums.length >= 100) return fail(res, 409, 'Gallery-ல் அதிகபட்சம் 100 Album-கள் மட்டுமே வைக்கலாம்.');
    const currentGalleryBytes = store.galleryAlbums.reduce((total, item) => total + (item.photos || []).reduce((sum, photo) => sum + Buffer.byteLength(photo, 'utf8'), 0), 0);
    const incomingGalleryBytes = validPhotos.reduce((sum, photo) => sum + Buffer.byteLength(photo, 'utf8'), 0);
    if (currentGalleryBytes + incomingGalleryBytes > 20 * 1024 * 1024) return fail(res, 409, 'Gallery மொத்த புகைப்பட சேமிப்பு 20 MB வரம்பை அடைந்துள்ளது. பழைய Album-ஐ நீக்கி மீண்டும் முயற்சிக்கவும்.');
    const album = { id:crypto.randomUUID(), title, eventDate, district, isPublic, photos:validPhotos, createdAt:new Date().toISOString() };
    const galleryBytes = Buffer.byteLength(JSON.stringify(store.galleryAlbums), 'utf8') + Buffer.byteLength(JSON.stringify(album), 'utf8');
    if (galleryBytes > 20 * 1024 * 1024) return fail(res, 409, 'Gallery சேமிப்பு வரம்பு நிறைந்துள்ளது. பழைய தேவையற்ற Album-களை நீக்கி மீண்டும் முயற்சிக்கவும்.');
    store.galleryAlbums.push(album); await persist();
    return json(res, 201, { ok:true, album:{ id:album.id, title:album.title, eventDate:album.eventDate, district:album.district, photoCount:album.photos.length, isPublic:album.isPublic, createdAt:album.createdAt }, message:'Gallery Album சேர்க்கப்பட்டது.' });
  }
  const deleteAlbumMatch = pathname.match(/^\/api\/admin\/gallery\/([a-f0-9-]+)$/i);
  if (req.method === 'DELETE' && deleteAlbumMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const before = store.galleryAlbums.length;
    store.galleryAlbums = store.galleryAlbums.filter(a => a.id !== deleteAlbumMatch[1]);
    if (store.galleryAlbums.length === before) return fail(res, 404, 'Gallery Album கிடைக்கவில்லை.');
    store.auditLog.push({ id:crypto.randomUUID(), action:'delete_gallery_album', albumId:deleteAlbumMatch[1], at:new Date().toISOString() });
    await persist(); return json(res, 200, { ok:true, message:'Gallery Album நீக்கப்பட்டது.' });
  }

  if (req.method === 'GET' && pathname === '/api/admin/revision') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    return json(res, 200, { ok:true, revision:store.updatedAt || '' });
  }
  if (req.method === 'GET' && pathname === '/api/admin/data') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const members = [...store.members].sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(m => ({ ...safeMember(m), photoData: m.photoData || null, transactionId: m.transactionId, notes: m.notes, isTest: m.isTest === true }));
    const renewals = store.renewals.map(r => ({ ...r, member: (() => { const m = store.members.find(x => x.id === r.memberId); return m ? { id:m.id, name:m.name, phone:m.phone, memberNumber:m.memberNumber, district:m.district } : null; })() }));
    const payments = store.payments.map(p => ({ ...p, member: (() => { const m = store.members.find(x => x.id === p.memberId); return m ? { id:m.id, name:m.name, phone:m.phone, memberNumber:m.memberNumber, district:m.district } : null; })() }));
    return json(res, 200, { ok: true, revision:store.updatedAt || '', members, renewals, payments, pendingAmount: payments.filter(p => p.status === 'pending').reduce((sum,p) => sum + Number(p.amount || 0),0) + store.renewals.filter(r => r.status === 'pending').reduce((sum,r) => sum + Number(r.amount || 0),0), notices: uniqueNotices(store.notices, true).map(publicNotice), officeBearers: [...store.officeBearers].map(publicOfficeBearer) });
  }
  const editMemberEmail = pathname.match(/^\/api\/admin\/members\/([a-f0-9-]+)\/email$/i);
  if (req.method === 'POST' && editMemberEmail) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const member = store.members.find(m => m.id === editMemberEmail[1]); if (!member) return fail(res, 404, 'உறுப்பினர் கிடைக்கவில்லை.');
    const b = await readBody(req); const email = clean(b.email, 120).toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'சரியான Email முகவரியை உள்ளிடவும்.');
    member.email = email;
    store.auditLog.push({ id:crypto.randomUUID(), action:'update_member_email', memberId:member.id, at:new Date().toISOString() });
    await persist(); return json(res, 200, { ok:true, message:'உறுப்பினரின் Email முகவரி புதுப்பிக்கப்பட்டது.' });
  }
  const approveMatch = pathname.match(/^\/api\/admin\/members\/([a-f0-9-]+)\/(approve|reject)$/i);
  if (req.method === 'POST' && approveMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const member = store.members.find(m => m.id === approveMatch[1]); if (!member) return fail(res, 404, 'உறுப்பினர் கிடைக்கவில்லை.');
    if (approveMatch[2] === 'reject') {
      if (member.status !== 'pending') return fail(res, 409, 'இந்த விண்ணப்பம் ஏற்கனவே பரிசீலிக்கப்பட்டுள்ளது.');
      member.status = 'rejected';
      const pendingInitialPayment = store.payments.find(p => p.memberId === member.id && ['new_member_100','monthly_100','initial_500'].includes(p.type) && p.status === 'pending');
      if (pendingInitialPayment) { pendingInitialPayment.status = 'rejected'; pendingInitialPayment.rejectedAt = new Date().toISOString(); }
      await persist(); return json(res, 200, { ok:true, message:'விண்ணப்பமும் நிலுவையிலிருந்த ஆரம்பக் கட்டணமும் நிராகரிக்கப்பட்டது.' });
    }
    if (member.status !== 'pending') return fail(res, 409, 'இந்த விண்ணப்பம் ஏற்கனவே பரிசீலிக்கப்பட்டுள்ளது.');
    const isNew100 = member.membershipPlan === 'new_member_100';
    const expectedPaymentType = isNew100 ? 'new_member_100' : Number(member.paidAmount) === 100 ? 'monthly_100' : Number(member.paidAmount) === 500 ? 'initial_500' : '';
    const initialPayment = store.payments.find(p => p.memberId === member.id && ['new_member_100','monthly_100','initial_500'].includes(p.type));
    if (!expectedPaymentType || !initialPayment || initialPayment.type !== expectedPaymentType || Number(initialPayment.amount) !== Number(member.paidAmount) || initialPayment.status !== 'approved') return fail(res, 409, 'முதலில் சரியான ஆரம்பக் கட்டணம் வங்கியில் வந்ததைச் சரிபார்த்து Payments பகுதியில் Approve செய்யவும்.');
    member.status = 'approved'; member.approvedAt = new Date().toISOString();
    if ((isNew100 || Number(member.paidAmount) === 500) && !member.memberNumber) member.memberNumber = generateMemberNumber();
    if (isNew100) { member.cardIssuedAt = member.approvedAt; member.cardExpiresAt = addCalendarMonths(new Date(member.approvedAt), 1).toISOString(); member.membershipPlan = 'new_member_100'; }
    if (Number(member.paidAmount) === 500) { member.cardIssuedAt = member.approvedAt; member.cardExpiresAt = addCalendarMonths(new Date(member.approvedAt), 4).toISOString(); }
    await persist();
    return json(res, 200, { ok:true, message: (isNew100 || Number(member.paidAmount) === 500) ? 'உறுப்பினர் அங்கீகரிக்கப்பட்டு Member ID மற்றும் உறுப்பினர் அட்டை வழங்கப்பட்டது.' : '₹100 மாதாந்திர உறுப்பினர் பதிவு அங்கீகரிக்கப்பட்டது.' });
  }

  const renewalMatch = pathname.match(/^\/api\/admin\/renewals\/([a-f0-9-]+)\/(approve|reject)$/i);
  if (req.method === 'POST' && renewalMatch) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const renewal = store.renewals.find(r => r.id === renewalMatch[1]); if (!renewal) return fail(res, 404, 'Renewal கோரிக்கை கிடைக்கவில்லை.');
    if (renewal.status !== 'pending') return fail(res, 409, 'இந்த Renewal ஏற்கனவே பரிசீலிக்கப்பட்டுள்ளது.');
    const member = store.members.find(m => m.id === renewal.memberId); if (!member) return fail(res, 404, 'உறுப்பினர் கிடைக்கவில்லை.');
    if (renewalMatch[2] === 'reject') renewal.status = 'rejected';
    else {
      const now = new Date(); const oldExpiry = member.cardExpiresAt ? new Date(member.cardExpiresAt) : now;
      const start = oldExpiry > now ? oldExpiry : now;
      if (!['card_monthly_100','card_monthly_amount'].includes(renewal.type) || ![100,200,300,400,500,600,700,800,900,1000,1100].includes(Number(renewal.amount)) || !member.memberNumber) return fail(res, 409, 'மாதாந்திர உறுப்பினர் அட்டை Renewal தொகை / வகை சரிபார்க்கப்படவில்லை.');
      member.cardIssuedAt = member.cardIssuedAt || now.toISOString();
      const renewalMonths = Number(renewal.amount) / 100;
      member.cardExpiresAt = addCalendarMonths(start, renewalMonths).toISOString();
      renewal.status = 'approved'; renewal.approvedAt = now.toISOString();
    }
    await persist();
    if (renewalMatch[2] === 'approve') {
      const linkedPayment = store.payments.find(p => p.memberId === member.id && p.transactionId === renewal.transactionId);
      if (linkedPayment) { linkedPayment.status = 'approved'; linkedPayment.approvedAt = new Date().toISOString(); }
      await persist();
      return json(res, 200, { ok:true, message: `₹${Number(renewal.amount).toLocaleString('en-IN')} பெற்றுக்கொள்ளப்பட்டது. உறுப்பினர் அட்டை ${Number(renewal.amount) / 100} மாதங்களுக்கு Renewal செய்யப்பட்டது.` });
    }
    return json(res, 200, { ok:true, message: 'Renewal கோரிக்கை நிராகரிக்கப்பட்டது.' });
  }
  if (req.method === 'POST' && pathname === '/api/admin/notices') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const b = await readBody(req); const title = clean(b.title, 140), body = clean(b.body, 2500);
    if (!title || !body) return fail(res, 400, 'அறிவிப்பு தலைப்பு மற்றும் விவரங்களை நிரப்பவும்.');
    const key = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ta-IN').replace(/\s+/g,' ').trim();
    if (store.notices.some(n => key(n.title) === key(title) && key(n.body) === key(body))) return fail(res, 409, 'இதுபோன்ற அறிவிப்பு ஏற்கனவே உள்ளது. அதே தகவலை மீண்டும் வெளியிடவில்லை.');
    const notice = { id: crypto.randomUUID(), title, body, createdAt: new Date().toISOString(), archived: false };
    store.notices.push(notice); await persist(); return json(res, 201, { ok:true, notice:publicNotice(notice) });
  }
  if (req.method === 'POST' && pathname === '/api/admin/office-bearers') {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const b = await readBody(req);
    const name = clean(b.name, 100), position = clean(b.position, 100), district = clean(b.district, 60), level = clean(b.level, 20), phone = clean(b.phone, 15);
    if (!name || !position || !['state','district'].includes(level) || (level === 'district' && !districts.includes(district)) || (phone && !validPhone(phone))) return fail(res, 400, 'பெயர், பொறுப்பு, சரியான நிர்வாக நிலை மற்றும் சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்.');
    if (store.officeBearers.some(o => o.level === level && o.name.normalize('NFKC').toLocaleLowerCase('ta-IN') === name.normalize('NFKC').toLocaleLowerCase('ta-IN') && o.position.normalize('NFKC').toLocaleLowerCase('ta-IN') === position.normalize('NFKC').toLocaleLowerCase('ta-IN') && (level !== 'district' || o.district === district))) return fail(res, 409, 'இந்த நிர்வாகி விவரம் ஏற்கனவே பட்டியலில் உள்ளது.');
    const officer = { id: crypto.randomUUID(), name, position, district: level === 'district' ? district : '', level, phone, createdAt: new Date().toISOString() };
    store.officeBearers.push(officer); await persist();
    return json(res, 201, { ok:true, officeBearer:publicOfficeBearer(officer) });
  }
  const deleteOfficer = pathname.match(/^\/api\/admin\/office-bearers\/([a-f0-9-]+)$/i);
  if (req.method === 'DELETE' && deleteOfficer) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    store.officeBearers = store.officeBearers.filter(o => o.id !== deleteOfficer[1]); await persist(); return json(res, 200, { ok:true });
  }

  const editNotice = pathname.match(/^\/api\/admin\/notices\/([a-f0-9-]+)$/i);
  if (req.method === 'PUT' && editNotice) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const notice = store.notices.find(n => n.id === editNotice[1]); if (!notice) return fail(res, 404, 'அறிவிப்பு கிடைக்கவில்லை.');
    const b = await readBody(req); const title = clean(b.title, 140), body = clean(b.body, 2500);
    if (!title || !body) return fail(res, 400, 'அறிவிப்பு தலைப்பு மற்றும் விவரங்களை நிரப்பவும்.');
    const key = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ta-IN').replace(/\s+/g,' ').trim();
    if (store.notices.some(n => n.id !== notice.id && n.archived !== true && key(n.title) === key(title) && key(n.body) === key(body))) return fail(res, 409, 'இதே உள்ளடக்கத்தில் மற்றொரு அறிவிப்பு ஏற்கனவே உள்ளது.');
    notice.title = title; notice.body = body; notice.updatedAt = new Date().toISOString();
    await persist(); return json(res, 200, { ok:true, notice:publicNotice(notice) });
  }
  const restoreNotice = pathname.match(/^\/api\/admin\/notices\/([a-f0-9-]+)\/restore$/i);
  if (req.method === 'POST' && restoreNotice) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    const notice = store.notices.find(n => n.id === restoreNotice[1]); if (!notice) return fail(res, 404, 'அறிவிப்பு கிடைக்கவில்லை.');
    notice.archived = false; delete notice.archivedAt; notice.createdAt = new Date().toISOString(); notice.updatedAt = new Date().toISOString();
    await persist(); return json(res, 200, { ok:true, notice:publicNotice(notice) });
  }
  const deleteNotice = pathname.match(/^\/api\/admin\/notices\/([a-f0-9-]+)$/i);
  if (req.method === 'DELETE' && deleteNotice) {
    const session = requireSession(req, res, 'admin'); if (!session) return;
    store.notices = store.notices.filter(n => n.id !== deleteNotice[1]); await persist(); return json(res, 200, { ok:true });
  }
  return fail(res, 404, 'இந்த API முகவரி கிடைக்கவில்லை.');
}

const mime = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.txt':'text/plain; charset=utf-8' };
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://api.qrserver.com");
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, decodeURIComponent(url.pathname));
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed.');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    if (pathname.startsWith('/data/') || ['/server.js','/setup-admin.js','/README.txt','/README_TAMIL.txt','/.gitignore','/.env','/.env.example'].includes(pathname)) return fail(res, 404, 'File not found');
    const filePath = path.resolve(ROOT, '.' + pathname);
    if (!filePath.startsWith(ROOT + path.sep)) return fail(res, 403, 'Forbidden');
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) { res.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8' }); return res.end('404 - File not found'); }
      res.writeHead(200, { 'Content-Type': mime[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(filePath).pipe(res);
    });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) fail(res, 500, error.message === 'Invalid JSON' ? 'சரியான JSON தரவை அனுப்பவும்.' : 'சர்வர் பிழை. மீண்டும் முயற்சிக்கவும்.');
    else res.end();
  }
});
initializeStore().then(() => server.listen(PORT, '0.0.0.0', () => console.log(`TN NHMEF website running on port ${PORT}`))).catch(error => { console.error('Database initialization failed:', error); process.exit(1); });
