// Hovr server: serves the app, keeps player positions, relays WebRTC signals.
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const MAP = require('./public/map.js');
const auth = require('./auth');
const office = require('./office'); // saved layout, desks and decorations

const PORT = process.env.PORT || 3000;
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 50;
const SHAPES = ['blob'];
const STATES = ['available', 'busy', 'away', 'dnd'];
const EMOTE_COUNT = 4; // floating emotes in public/team.js (the raised hand is part of the status)

// Changes whenever the browser code does, so tabs that stayed open through an update can offer a refresh.
const PUBLIC = path.join(__dirname, 'public');
const BUILD = fs.readdirSync(PUBLIC).sort().reduce((h, f) => h.update(fs.readFileSync(path.join(PUBLIC, f))), crypto.createHash('sha256')).digest('hex').slice(0, 12);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e5 });

app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(express.static(PUBLIC));
auth.mount(app, {
  onRemove: (email) => {
    office.forget(email);
    io.to('space').emit('desks', desks);
    for (const [id, p] of players) if (p.email === email) {
      const s = io.sockets.sockets.get(id);
      if (s) { s.emit('kicked'); s.disconnect(true); }
    }
  },
});
app.get('/config', (_req, res) => res.json({ needsCode: !!ACCESS_CODE }));
app.get('/health', (_req, res) => res.send('ok'));

// ICE servers are only handed out after a successful join.
function iceServers(id) {
  const list = [{ urls: (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302').split(',') }];
  const urls = process.env.TURN_URLS && process.env.TURN_URLS.split(',');
  if (urls && process.env.TURN_SECRET) {
    // coturn "use-auth-secret" style temporary credentials, valid 12h
    const username = `${Math.floor(Date.now() / 1000) + 12 * 3600}:${id}`;
    const credential = crypto.createHmac('sha1', process.env.TURN_SECRET).update(username).digest('base64');
    list.push({ urls, username, credential });
  } else if (urls) {
    list.push({ urls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  return list;
}

const players = new Map(); // socket.id -> player
const locks = {};           // room index -> true while locked (auto-unlocks when empty)
const desks = office.desks; // pod index -> { email, name, color, locked }, saved to disk
const left = new Map();     // email -> where they were when their connection dropped
const BACK_MS = 2 * 60000;  // coming back within this time, you may return to a locked place you were in

// Is this spot in a locked room, or at someone else's locked desk? Whoever is already inside (`from`) may move around.
function shut(email, x, y, from) {
  const room = MAP.roomAt(x, y), pod = MAP.podAt(x, y), own = desks[pod];
  if (room >= 0 && locks[room] && !(from && MAP.roomAt(from.x, from.y) === room)) return 'room';
  if (own && own.locked && own.email !== email && !(from && MAP.podAt(from.x, from.y) === pod)) return 'desk';
  return null;
}

function claimDesk(p, idx) {
  if (!Number.isInteger(idx) || !MAP.pods[idx]) return false;
  const cur = desks[idx];
  if (cur && cur.email !== p.email) return false;
  const locked = !!(cur && cur.locked);
  for (const k of Object.keys(desks)) if (desks[k].email === p.email) delete desks[k];
  desks[idx] = { email: p.email, name: p.name, color: p.color, locked };
  office.save();
  return true;
}
let moved = false;

// Stays the same when someone reconnects (their id doesn't), without giving away their email.
const whoIs = (email) => crypto.createHash('sha256').update(email).digest('hex').slice(0, 16);
function publicPlayer(p) {
  const { id, who, name, shape, color, x, y, d, room, muted, sharing, state, hand } = p;
  return { id, who, name, shape, color, x, y, d, room, muted, sharing, state, hand };
}
function sameCode(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

io.on('connection', (socket) => {
  socket.on('join', (data, ack) => {
    if (typeof ack !== 'function' || players.has(socket.id)) return;
    const user = auth.readToken(auth.cookieFrom(socket.handshake.headers.cookie));
    if (!user) return ack({ error: 'Please log in again' });
    data = data || {};
    if (ACCESS_CODE && !sameCode(data.code || '', ACCESS_CODE)) return ack({ error: 'Wrong access code' });
    // A tab from before an update that added new kinds of objects can't draw this map. An error here makes it reload.
    if (data.prev && data.kinds !== Object.keys(MAP.CATALOG).length) return ack({ error: 'Hovr was updated' });
    // Back after a dropped connection: clear out the old copy of them if it is still standing there.
    const old = players.get(data.prev);
    if (old && old.email === user.email) io.sockets.sockets.get(old.id)?.disconnect(true);
    if (players.size >= MAX_PLAYERS) return ack({ error: 'The space is full right now' });
    const name = String(data.name || '').trim().slice(0, 20);
    if (!name) return ack({ error: 'Pick a name' });
    const shape = 'blob';
    const color = /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : '#5b8def';
    const s = MAP.spawn;
    const p = {
      id: socket.id, who: whoIs(user.email), email: user.email, name, shape, color,
      x: s.x + (Math.random() - 0.5) * 240, y: s.y + (Math.random() - 0.5) * 60,
      d: 0, room: -1, muted: true, sharing: false, state: 'available', hand: false,
    };
    const at = data.at && { x: Number(data.at.x), y: Number(data.at.y) };
    if (at && at.x >= 0 && at.x <= MAP.width && at.y >= 0 && at.y <= MAP.height) {
      const was = left.get(p.email);
      if (!shut(p.email, at.x, at.y, was && Date.now() - was.at < BACK_MS ? was : null)) Object.assign(p, at, { room: MAP.roomAt(at.x, at.y) });
    }
    left.delete(p.email);
    players.set(socket.id, p);
    socket.join('space');
    const had = Object.keys(desks).find((k) => desks[k].email === p.email); // re-claiming updates name and colour
    if (claimDesk(p, had === undefined ? data.desk : Number(had))) io.to('space').emit('desks', desks);
    ack({ self: publicPlayer(p), players: [...players.values()].map(publicPlayer), desks, locks, office: office.state(), build: BUILD, iceServers: iceServers(socket.id) });
    socket.to('space').emit('player:join', { ...publicPlayer(p), back: !!data.at });
  });

  socket.on('move', (m) => {
    const p = players.get(socket.id);
    if (!p || !m) return;
    const x = Number(m.x), y = Number(m.y), d = Number(m.d);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const nx = Math.max(0, Math.min(MAP.width, x)), ny = Math.max(0, Math.min(MAP.height, y));
    const what = shut(p.email, nx, ny, p);
    if (what) return socket.emit('snap', { x: p.x, y: p.y, what });
    p.x = nx; p.y = ny; p.room = MAP.roomAt(nx, ny);
    p.d = Number.isFinite(d) ? d : 0;
    moved = true;
  });

  socket.on('status', (s) => {
    const p = players.get(socket.id);
    if (!p || !s) return;
    if (typeof s.muted === 'boolean') p.muted = s.muted;
    if (typeof s.sharing === 'boolean') p.sharing = s.sharing;
    if (STATES.includes(s.state)) p.state = s.state;
    if (typeof s.hand === 'boolean') p.hand = s.hand;
    io.to('space').emit('player:update', { id: p.id, muted: p.muted, sharing: p.sharing, state: p.state, hand: p.hand });
  });

  // Wave: a nudge that lets the other person come to you. Limited to one per pair every 10s.
  const lastWave = new Map();
  socket.on('wave', (to, ack) => {
    const p = players.get(socket.id), target = players.get(to);
    if (typeof ack !== 'function' || !p || !target || to === socket.id) return;
    if (target.state === 'dnd') return ack('dnd');
    const now = Date.now();
    if (now - (lastWave.get(to) || 0) < 10000) return ack('wait');
    lastWave.set(to, now);
    io.to(to).emit('wave', { who: p.who, name: p.name });
    ack('ok');
  });

  // Mute: anyone can turn off someone else's microphone for everybody. Their own browser does it and
  // confirms, so nobody is told it worked when it didn't. There is no way to turn someone's mic on.
  socket.on('mute', (to, ack) => {
    const p = players.get(socket.id), target = players.get(to), s = io.sockets.sockets.get(to);
    if (typeof ack !== 'function' || !p || !target || !s || to === socket.id) return;
    if (target.muted) return ack('already');
    s.timeout(4000).emit('mute', p.name, (err) => ack(err ? 'failed' : 'ok'));
  });

  let lastEmote = 0;
  socket.on('emote', (e) => {
    const now = Date.now();
    if (!players.has(socket.id) || !Number.isInteger(e) || e < 0 || e >= EMOTE_COUNT || now - lastEmote < 200) return;
    lastEmote = now;
    socket.to('space').emit('emote', { id: socket.id, e });
  });

  // Bounce: a player clicked their own ball. Others see it hop too.
  let lastBounce = 0;
  socket.on('bounce', () => {
    const now = Date.now();
    if (!players.has(socket.id) || now - lastBounce < 800) return;
    lastBounce = now;
    socket.to('space').emit('bounce', socket.id);
  });

  socket.on('room:lock', (m) => {
    const p = players.get(socket.id);
    if (!p || !m || p.room < 0 || m.room !== p.room) return;
    if (m.locked) locks[p.room] = true; else delete locks[p.room];
    io.to('space').emit('locks', locks);
  });

  socket.on('desk:claim', (idx) => {
    const p = players.get(socket.id);
    if (p && claimDesk(p, idx)) io.to('space').emit('desks', desks);
  });
  socket.on('desk:release', () => {
    const p = players.get(socket.id);
    if (!p) return;
    for (const k of Object.keys(desks)) if (desks[k].email === p.email) delete desks[k];
    office.save();
    io.to('space').emit('desks', desks);
  });
  // Lock your own desk. It is looked up by who you are, so nobody can lock or unlock someone else's.
  socket.on('desk:lock', (locked) => {
    const p = players.get(socket.id);
    const mine = p && Object.values(desks).find((d) => d.email === p.email);
    if (!mine || typeof locked !== 'boolean') return;
    mine.locked = locked;
    office.save();
    io.to('space').emit('desks', desks);
  });
  // Decorate your own desk. Only you can change yours.
  socket.on('desk:decor', (d) => {
    const p = players.get(socket.id);
    if (p && office.setDecor(p.email, d)) io.to('space').emit('decor', office.state().decor);
  });

  // Map maker: an admin saves the whole layout and everyone gets it.
  socket.on('layout:save', (m, ack) => {
    if (typeof ack !== 'function' || !m || !players.has(socket.id)) return;
    const user = auth.readToken(auth.cookieFrom(socket.handshake.headers.cookie)); // checked again on every save
    if (!user || user.role !== 'admin') return ack({ error: 'Only admins can change the map' });
    const error = office.saveLayout(m.layout, m.rev);
    if (error) return ack({ error });
    const { layout, rev } = office.state();
    ack({ ok: true, rev });
    socket.to('space').emit('layout', { layout, rev });
  });

  // Confetti for wins, seen by everyone. Limited to one every 3 seconds per person.
  let lastConfetti = 0;
  socket.on('confetti', () => {
    const now = Date.now();
    if (!players.has(socket.id) || now - lastConfetti < 3000) return;
    lastConfetti = now;
    io.to('space').emit('confetti', socket.id);
  });

  socket.on('signal', (msg) => {
    if (!players.has(socket.id) || !msg || !players.has(msg.to)) return;
    io.to(msg.to).emit('signal', { from: socket.id, data: msg.data });
  });

  socket.on('disconnect', () => {
    const p = players.get(socket.id);
    if (p) left.set(p.email, { x: p.x, y: p.y, at: Date.now() });
    if (players.delete(socket.id)) io.to('space').emit('player:leave', socket.id);
  });
});

// The relay logins from iceServers() run out after 12 hours, so people who stay in all day get fresh ones.
setInterval(() => { for (const id of players.keys()) io.to(id).emit('ice', iceServers(id)); }, 6 * 3600e3);

// Broadcast positions ~15 times a second, only when something moved.
setInterval(() => {
  // Rooms unlock themselves once everyone has left.
  let changed = false;
  for (const r of Object.keys(locks)) {
    if (![...players.values()].some((p) => p.room === Number(r))) { delete locks[r]; changed = true; }
  }
  if (changed) io.to('space').emit('locks', locks);
  if (!moved) return;
  moved = false;
  const list = [];
  for (const p of players.values()) list.push([p.id, Math.round(p.x), Math.round(p.y), +p.d.toFixed(2), p.room]);
  io.to('space').volatile.emit('positions', list);
}, 66);

server.listen(PORT, () => {
  console.log(`Hovr running on http://localhost:${PORT}`);
  const link = auth.adminSetupLink(process.env.PUBLIC_URL || `http://localhost:${PORT}`);
  if (link) console.log(`[hovr] admin setup link (valid 7 days): ${link}`);
});
