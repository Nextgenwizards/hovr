// Email-code login, sessions and the list of allowed people.
// Data lives in DATA_DIR/users.json (put DATA_DIR on a Railway volume so it survives restarts).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'users.json');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const COOKIE = 'hovr_session';
const SESSION_DAYS = 365; // starts again on every visit; removing someone or a new password ends it at once

fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { secret: crypto.randomBytes(32).toString('hex'), users: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch (e) { /* first run */ }
if (ADMIN_EMAIL && !db.users[ADMIN_EMAIL]) db.users[ADMIN_EMAIL] = { email: ADMIN_EMAIL, role: 'admin', ver: 1, addedAt: Date.now() };
if (ADMIN_EMAIL) db.users[ADMIN_EMAIL].role = 'admin';
save();

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, FILE);
}
const normEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 200);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const sign = (s) => crypto.createHmac('sha256', db.secret).update(s).digest('base64url');

// ---- sessions: "email|expiry|version.signature" in an HttpOnly cookie
function makeToken(u) {
  const body = Buffer.from(`${u.email}|${Date.now() + SESSION_DAYS * 864e5}|${u.ver}`).toString('base64url');
  return `${body}.${sign(body)}`;
}
function readToken(tok) {
  if (!tok || !tok.includes('.')) return null;
  const [body, sig] = tok.split('.');
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const [email, exp, ver] = Buffer.from(body, 'base64url').toString().split('|');
  const u = db.users[email];
  if (!u || Number(exp) < Date.now() || Number(ver) !== u.ver) return null;
  return u;
}
function cookieFrom(header) {
  const m = String(header || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
const userFromReq = (req) => readToken(cookieFrom(req.headers.cookie));

// ---- passwords (scrypt) and invite links
const hashPass = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
function checkPass(pw, stored) {
  if (!stored) return false;
  const [salt, h] = stored.split(':');
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');
function newInvite(u) {
  const t = crypto.randomBytes(24).toString('base64url');
  u.invite = { hash: tokenHash(t), exp: Date.now() + 7 * 864e5 };
  save();
  return t;
}
const inviteLink = (base, u, t) => `${base}/?invite=${t}&email=${encodeURIComponent(u.email)}`;
const tries = new Map(); // email -> { n, until }

function mount(app, { onRemove }) {
  const setCookie = (res, val, maxAge) => res.setHeader('Set-Cookie',
    `${COOKIE}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === 'development' ? '' : '; Secure'}`);

  const base = (req) => `${req.protocol}://${req.get('host')}`;

  app.post('/auth/login', (req, res) => {
    const email = normEmail(req.body && req.body.email), pw = String((req.body && req.body.password) || '');
    const t = tries.get(email) || { n: 0, until: 0 };
    if (t.until > Date.now()) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
    const u = db.users[email];
    if (!u || !checkPass(pw, u.pass)) {
      t.n++; if (t.n >= 5) { t.n = 0; t.until = Date.now() + 15 * 60000; }
      tries.set(email, t);
      return res.status(400).json({ error: 'Wrong email or password' });
    }
    tries.delete(email);
    setCookie(res, makeToken(u), SESSION_DAYS * 86400);
    res.json({ email: u.email, role: u.role });
  });

  // Invite link: set (or reset) your password, then you're logged in.
  app.post('/auth/invite', (req, res) => {
    const email = normEmail(req.body && req.body.email), tok = String((req.body && req.body.token) || '');
    const pw = String((req.body && req.body.password) || '');
    const u = db.users[email];
    if (!u || !u.invite || u.invite.exp < Date.now() || tokenHash(tok) !== u.invite.hash) return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });
    if (pw.length < 8) return res.status(400).json({ error: 'Use at least 8 characters' });
    u.pass = hashPass(pw); delete u.invite; u.ver++; save();
    setCookie(res, makeToken(u), SESSION_DAYS * 86400);
    res.json({ email: u.email, role: u.role });
  });

  app.get('/auth/me', (req, res) => {
    const u = userFromReq(req);
    if (u) setCookie(res, makeToken(u), SESSION_DAYS * 86400);
    res.json(u ? { email: u.email, role: u.role } : null);
  });
  app.post('/auth/logout', (_req, res) => { setCookie(res, '', 0); res.json({ ok: true }); });

  // ---- admin
  const admin = (req, res, next) => {
    const u = userFromReq(req);
    if (!u || u.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
    req.user = u; next();
  };
  app.get('/admin/users', admin, (_req, res) => res.json(Object.values(db.users).map(({ email, role, addedAt, pass }) => ({ email, role, addedAt, active: !!pass, owner: email === ADMIN_EMAIL }))));
  app.post('/admin/users', admin, (req, res) => {
    const email = normEmail(req.body && req.body.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email' });
    const u = db.users[email] || (db.users[email] = { email, role: 'member', ver: 1, addedAt: Date.now() });
    res.json({ link: inviteLink(base(req), u, newInvite(u)) });
  });
  // New link for someone who forgot their password (their old password stops working once they use it).
  app.post('/admin/users/:email/link', admin, (req, res) => {
    const u = db.users[normEmail(req.params.email)];
    if (!u) return res.status(404).json({ error: 'Not found' });
    res.json({ link: inviteLink(base(req), u, newInvite(u)) });
  });
  // Make someone an admin, or take it away. Checked on every request, so it applies at once.
  app.post('/admin/users/:email/role', admin, (req, res) => {
    const u = db.users[normEmail(req.params.email)];
    const role = req.body && req.body.role;
    if (!u) return res.status(404).json({ error: 'Not found' });
    if (role !== 'admin' && role !== 'member') return res.status(400).json({ error: 'Unknown role' });
    if (role === 'member' && u.email === ADMIN_EMAIL) return res.status(400).json({ error: 'The main admin always stays an admin' });
    if (role === 'member' && u === req.user) return res.status(400).json({ error: "You can't remove your own admin access" });
    u.role = role; save();
    res.json({ ok: true, role });
  });
  app.delete('/admin/users/:email', admin, (req, res) => {
    const email = normEmail(req.params.email);
    const u = db.users[email];
    if (!u) return res.json({ ok: true });
    if (u.role === 'admin') return res.status(400).json({ error: "Admins can't be removed here" });
    delete db.users[email]; save();
    onRemove(email);
    res.json({ ok: true });
  });
}

// First run: print a one-time link so the admin can set their password.
function adminSetupLink(baseUrl) {
  const u = ADMIN_EMAIL && db.users[ADMIN_EMAIL];
  if (!u || u.pass) return null;
  return inviteLink(baseUrl, u, newInvite(u));
}

module.exports = { mount, adminSetupLink, userFromReq, readToken, cookieFrom };
