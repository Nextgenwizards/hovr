// Hovr client: join screen, movement, drawing, proximity rules, media controls.
const HEAR = 80;       // start hearing someone on the open floor within this distance (px)
const DROP = 110;      // hang up once they are further than this
const FULL = 40;       // full volume within this distance
const SPEED = 300;     // px per second
const R = 12;          // collision half-size

const $ = (id) => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const levelBuf = new Uint8Array(512);

let socket, peers, me, zoom = 1.6;
const others = new Map();   // id -> player with rx/ry render position
const keys = new Set();
let kicked = false;
const camOff = { x: 0, y: 0 };
let micStream = null, micAnalyser = null, muted = false, speakerOn = true, screenStream = null;
let lastSent = '', lastRoom = -2, moving = false, desks = {}, lastPod = -2, locks = {}, cam = { x: 0, y: 0 };

// ---------- join screen ----------
let pick = { shape: 'blob', color: localStorage.hovrColor || COLORS[0] };
$('name').value = localStorage.hovrName || '';

function buildPickers() {
  const co = $('colors'); co.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.type = 'button'; b.style.background = c; b.className = c === pick.color ? 'on' : '';
    b.onclick = () => { pick.color = c; buildPickers(); };
    co.append(b);
  }
  const custom = document.createElement('input'); custom.type = 'color'; custom.title = 'Any colour';
  custom.value = pick.color;
  custom.oninput = () => { pick.color = custom.value; };
  custom.onchange = () => buildPickers();
  co.append(custom);
}
function animatePickers(t) {
  if ($('join').hidden) return;
  const x = $('preview').getContext('2d'); x.clearRect(0, 0, 120, 80);
  x.save(); x.scale(2, 2); drawAvatar(x, 'blob', pick.color, 30, 18, 0, t, true); x.restore();
  requestAnimationFrame(animatePickers);
}
buildPickers(); requestAnimationFrame(animatePickers);

// ---------- login ----------
let account = null;
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
  .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }));
function showCard(id) { for (const c of ['emailForm', 'codeForm', 'joinForm']) $(c).hidden = c !== id; }
function loggedIn(me_) {
  account = me_;
  $('whoami').textContent = me_.email;
  showCard('joinForm');
}
const qs = new URLSearchParams(location.search);
const invite = qs.get('invite'), inviteEmail = qs.get('email');
if (invite && inviteEmail) { $('codeEmail').textContent = inviteEmail; showCard('codeForm'); }
else fetch('/auth/me').then((r) => r.json()).then((u) => (u ? loggedIn(u) : showCard('emailForm')));
$('emailForm').onsubmit = async (e) => {
  e.preventDefault();
  const r = await post('/auth/login', { email: $('email').value.trim(), password: $('password').value });
  if (!r.ok) return ($('emailError').textContent = r.data.error || 'Something went wrong');
  loggedIn(r.data);
};
$('codeForm').onsubmit = async (e) => {
  e.preventDefault();
  const r = await post('/auth/invite', { email: inviteEmail, token: invite, password: $('newPass').value });
  if (!r.ok) return ($('codeError').textContent = r.data.error || 'Something went wrong');
  history.replaceState(null, '', '/');
  loggedIn(r.data);
};
$('logout').onclick = async (e) => { e.preventDefault(); await post('/auth/logout'); location.reload(); };
fetch('/config').then((r) => r.json()).then((c) => { $('codeRow').hidden = !c.needsCode; });

$('joinForm').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.submitter || $('joinForm').querySelector('button[type=submit]');
  btn.disabled = true; $('joinError').textContent = '';
  const name = $('name').value.trim();
  localStorage.hovrName = name; localStorage.hovrShape = pick.shape; localStorage.hovrColor = pick.color;

  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (err) {
    micStream = null;
    toast('No microphone access, so others won\'t hear you. You can still listen.');
  }

  socket = io();
  socket.emit('join', { name, shape: pick.shape, color: pick.color, code: $('code').value, desk: Number(localStorage.hovrDesk ?? -1) }, (res) => {
    if (res.error) { $('joinError').textContent = res.error; btn.disabled = false; socket.disconnect(); return; }
    start(res);
  });
};

// ---------- office ----------
function start(res) {
  me = res.self;
  me.vx = 0; me.vy = 0;
  desks = res.desks || {};
  locks = res.locks || {};
  for (const p of res.players) if (p.id !== me.id) addOther(p);
  peers = new Peers(socket, me.id, res.iceServers, () => {});
  peers.setMic(micStream);
  peers.onFail = (id) => { const p = others.get(id); toast(`Couldn't connect audio with ${p ? p.name : 'someone'}: your networks block a direct link`); };
  if (micStream) {
    try {
      const ac = new AudioContext();
      micAnalyser = ac.createAnalyser(); micAnalyser.fftSize = 512;
      ac.createMediaStreamSource(micStream).connect(micAnalyser);
    } catch (err) { /* ignore */ }
  } else {
    muted = true; $('micBtn').classList.add('off');
    socket.emit('status', { muted: true });
  }

  socket.on('player:join', (p) => { addOther(p); toast(`${p.name} joined`); });
  socket.on('player:leave', (id) => { peers.close(id, false); others.delete(id); renderPeople(); });
  socket.on('player:update', (u) => {
    const p = u.id === me.id ? me : others.get(u.id);
    if (!p) return;
    if (p !== me && u.hand && !p.hand) showOnStage(p, HAND);
    Object.assign(p, u); renderPeople();
  });
  socket.on('positions', (list) => {
    for (const [id, x, y, d, room] of list) {
      const p = others.get(id);
      if (p) { p.x = x; p.y = y; p.d = d; p.room = room; }
    }
  });
  socket.on('signal', ({ from, data }) => peers.handle(from, data));
  socket.on('wave', showWave);
  socket.on('bounce', (id) => { const p = others.get(id); if (p) p.bounceAt = performance.now(); });
  socket.on('desks', (d) => { desks = d; lastPod = -2; });
  socket.on('locks', (l) => { locks = l; renderBanner(); });
  socket.on('snap', (pos) => { me.x = pos.x; me.y = pos.y; path = null; toast('That room is locked'); });
  socket.on('kicked', () => { kicked = true; alertCard('You were removed from this office.'); });
  socket.on('disconnect', () => { if (!kicked) toast('Connection lost. Reconnecting…'); });
  socket.io.on('reconnect', () => location.reload());

  $('join').hidden = true; $('game').hidden = false;
  if (account.role === 'admin') $('adminBtn').hidden = false;
  resize(); startTeam(); renderPeople();
  setInterval(tickNetwork, 66);
  setInterval(updateConnections, 300);
  setInterval(renderShares, 500);
  requestAnimationFrame(frame);
}

function addOther(p) { p.rx = p.x; p.ry = p.y; p.level = 0; others.set(p.id, p); renderPeople(); }

// ---------- proximity rules ----------
// Same room: everyone hears everyone at full volume. Open floor: by distance.
// Someone in a room and someone outside never hear each other (walls block sound).
function audibility(p, keepAlive) {
  if (me.room !== p.room) return 0;
  if (me.room >= 0) return 1;
  const d = Math.hypot(me.x - p.x, me.y - p.y);
  if (d > (keepAlive ? DROP : HEAR)) return 0;
  return Math.max(0.05, Math.min(1, 1 - (d - FULL) / (DROP - FULL)));
}

const near = new Set();
function updateConnections() {
  for (const id of near) if (!others.has(id)) near.delete(id);
  for (const p of others.values()) {
    const connected = peers.has(p.id);
    const vol = audibility(p, connected);
    const isNear = audibility(p, near.has(p.id)) > 0;
    if (isNear && !near.has(p.id)) { near.add(p.id); sound('near'); }
    else if (!isNear && near.has(p.id)) { near.delete(p.id); sound('away'); }
    if (me.id < p.id) {           // I decide when this pair connects
      if (vol > 0 && !connected) peers.open(p.id);
      else if (vol === 0 && connected) peers.close(p.id, true);
    }
    const peer = peers.get(p.id);
    if (peer) { peer.audioEl.volume = peer.shareEl.volume = vol; peer.audioEl.muted = peer.shareEl.muted = silent(); }
  }
}

// ---------- movement ----------
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || !me) return;
  const k = e.key.toLowerCase();
  if (k === 'm' && !e.repeat) return toggleMic();
  if (k === 'shift') { keys.add(k); return; }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) { keys.add(k); e.preventDefault(); }
});
addEventListener('keyup', (e) => { keys.delete(e.key.toLowerCase()); if (!e.shiftKey) keys.delete('shift'); });
addEventListener('blur', () => keys.clear());

function lockedFor(x, y) { const r = MAP.roomAt(x, y); return r >= 0 && locks[r] && r !== me.room; }
function blocked(x, y) {
  const T = MAP.T;
  if (lockedFor(x, y)) return true;
  return MAP.solidAt(Math.floor((x - R) / T), Math.floor((y - R) / T)) || MAP.solidAt(Math.floor((x + R) / T), Math.floor((y - R) / T)) ||
         MAP.solidAt(Math.floor((x - R) / T), Math.floor((y + R) / T)) || MAP.solidAt(Math.floor((x + R) / T), Math.floor((y + R) / T));
}

function step(dt) {
  let dx = 0, dy = 0;
  if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
  if (keys.has('d') || keys.has('arrowright')) dx += 1;
  if (keys.has('w') || keys.has('arrowup')) dy -= 1;
  if (keys.has('s') || keys.has('arrowdown')) dy += 1;
  if (dx || dy) path = null;            // keys cancel an auto-walk
  if (!dx && !dy && path) {
    const [wx, wy] = path[0];
    const ddx = wx - me.x, ddy = wy - me.y, dist = Math.hypot(ddx, ddy);
    const stepLen = SPEED * 0.8 * dt;
    if (dist <= stepLen) { me.x = wx; me.y = wy; path.shift(); if (!path.length) path = null; }
    else { me.d = Math.atan2(ddy, ddx); me.x += (ddx / dist) * stepLen; me.y += (ddy / dist) * stepLen; }
    moving = true;
  } else moving = !!(dx || dy);
  if (moving && (dx || dy)) {
    const len = Math.hypot(dx, dy);
    me.d = Math.atan2(dy, dx);
    const sp = keys.has('shift') ? SPEED * 1.8 : SPEED;
    const nx = me.x + (dx / len) * sp * dt, ny = me.y + (dy / len) * sp * dt;
    if (!blocked(nx, me.y)) me.x = nx;
    if (!blocked(me.x, ny)) me.y = ny;
  }
  me.room = MAP.roomAt(me.x, me.y);
  if (me.room !== lastRoom) {
    lastRoom = me.room;
    renderBanner();
  }
  const pod = MAP.podAt(me.x, me.y);
  if (pod !== lastPod) { lastPod = pod; renderDeskPrompt(pod); }
}

function tickNetwork() {
  const key = `${Math.round(me.x)},${Math.round(me.y)},${me.d.toFixed(2)}`;
  if (key !== lastSent) { lastSent = key; socket.volatile.emit('move', { x: me.x, y: me.y, d: me.d }); }
}

// ---------- drawing ----------
function resize() { canvas.width = innerWidth * devicePixelRatio; canvas.height = innerHeight * devicePixelRatio; }
addEventListener('resize', resize);

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  step(dt);
  for (const p of others.values()) {
    const k = 1 - Math.pow(0.0001, dt);
    p.rx += (p.x - p.rx) * k; p.ry += (p.y - p.ry) * k;
    p.moving = Math.hypot(p.x - p.rx, p.y - p.ry) > 1;
    const peer = peers.get(p.id);
    p.level = peer ? levelOf(peer.analyser, levelBuf) : 0;
  }
  me.level = micStream && !muted ? levelOf(micAnalyser, levelBuf) : 0;
  draw(t);
  requestAnimationFrame(frame);
}

function draw(t) {
  const T = MAP.T, s = zoom * devicePixelRatio;
  const vw = canvas.width / s, vh = canvas.height / s;
  if (moving) { camOff.x *= 0.9; camOff.y *= 0.9; } // drift back to following you once you move
  let cx = me.x + camOff.x - vw / 2, cy = me.y + camOff.y - vh / 2;
  cx = vw > MAP.width ? (MAP.width - vw) / 2 : Math.max(0, Math.min(MAP.width - vw, cx));
  cy = vh > MAP.height ? (MAP.height - vh) / 2 : Math.max(0, Math.min(MAP.height - vh, cy));

  cam.x = cx; cam.y = cy;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1d2030'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  // floor
  ctx.fillStyle = '#f4f1ea'; ctx.fillRect(0, 0, MAP.width, MAP.height);
  ctx.strokeStyle = 'rgba(0,0,0,.035)'; ctx.lineWidth = 1;
  for (let x = 0; x <= MAP.COLS; x++) { ctx.beginPath(); ctx.moveTo(x * T, 0); ctx.lineTo(x * T, MAP.height); ctx.stroke(); }
  for (let y = 0; y <= MAP.ROWS; y++) { ctx.beginPath(); ctx.moveTo(0, y * T); ctx.lineTo(MAP.width, y * T); ctx.stroke(); }
  for (const r of MAP.rooms) {
    ctx.fillStyle = r.floor; ctx.fillRect(r.x * T, r.y * T, r.w * T, r.h * T);
    ctx.fillStyle = 'rgba(40,44,70,.35)'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center';
    ctx.fillText((locks[MAP.rooms.indexOf(r)] ? '🔒 ' : '') + r.name.toUpperCase(), (r.x + r.w / 2) * T, (r.y + r.h - 2) * T + 8);
  }
  // rug in the middle
  ctx.fillStyle = 'rgba(91,141,239,.10)';
  for (const g of MAP.rugs) { roundRect(ctx, g.x * T, g.y * T, g.w * T, g.h * T, 24); ctx.fill(); }

  // personal desk pods
  for (let i = 0; i < MAP.pods.length; i++) {
    const d = MAP.pods[i], o = desks[i], x = d.x * T, y = d.y * T, w = d.w * T, h = d.h * T;
    ctx.fillStyle = o ? o.color + '22' : 'rgba(0,0,0,.025)';
    roundRect(ctx, x + 4, y + 2, w - 8, h - 6, 10); ctx.fill();
    ctx.strokeStyle = o ? o.color + '88' : 'rgba(40,44,70,.12)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = o ? o.color : 'rgba(40,44,70,.3)';
    ctx.fillText(o ? `${o.name}'s desk` : 'Free desk', x + w / 2, y + h - 12);
  }

  // walls + furniture
  for (let y = 0; y < MAP.ROWS; y++) for (let x = 0; x < MAP.COLS; x++) {
    if (MAP.grid[y][x] === 1) { ctx.fillStyle = '#3a3f5c'; ctx.fillRect(x * T, y * T, T, T); ctx.fillStyle = '#4a5072'; ctx.fillRect(x * T, y * T, T, 6); }
  }
  for (const f of MAP.furniture) drawFurniture(f, T);

  // my hearing range on the open floor
  if (me.room < 0) {
    ctx.strokeStyle = 'rgba(74,91,212,.35)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(me.x, me.y, HEAR, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(74,91,212,.05)'; ctx.fill();
  }

  // avatars, sorted by y for overlap
  const list = [...others.values()].map((p) => ({ p, x: p.rx, y: p.ry, mine: false }));
  list.push({ p: me, x: me.x, y: me.y, mine: true });
  list.sort((a, b) => a.y - b.y);
  for (const { p, x, y, mine } of list) {
    const pst = !mine && peers.get(p.id) && peers.get(p.id).pc.connectionState;
    const connected = mine || pst === 'connected';
    if (p.level > 0.03 && !p.muted) {
      ctx.strokeStyle = `rgba(47,181,124,${Math.min(1, p.level * 8)})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
    }
    const lift = bounceLift(p, t);
    drawAvatar(ctx, p.shape, p.color, x, y, p.d || 0, t, mine ? moving : p.moving, lift);
    ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
    const label = (pst === 'failed' ? '⚠️ ' : pst === 'connecting' || pst === 'new' ? '⏳ ' : '') + (p.muted ? '🔇 ' : '') + (p.sharing ? '🖥️ ' : '') + p.name;
    const w = ctx.measureText(label).width + 21; // includes the status dot
    ctx.fillStyle = mine ? 'rgba(74,91,212,.9)' : connected ? 'rgba(47,140,100,.9)' : 'rgba(29,32,48,.75)';
    roundRect(ctx, x - w / 2, y - 36 - lift, w, 16, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, x + 5, y - 24 - lift);
    drawStateDot(p, x - w / 2 + 9, y - 28 - lift);
    p.tag = { x, y: y - 36 - lift, w }; // clickable, see nameAt()
    drawEmotes(p, x, y - 36 - lift, t);
  }
}

function drawFurniture(f, T) {
  const x = f.x * T, y = f.y * T, w = f.w * T, h = f.h * T;
  if (f.type === 'plant') {
    ctx.fillStyle = '#b5835a'; ctx.fillRect(x + 9, y + 18, 14, 12);
    ctx.fillStyle = '#3c9a5f'; ctx.beginPath(); ctx.arc(x + 16, y + 14, 11, 0, 7); ctx.fill();
    ctx.fillStyle = '#56b878'; ctx.beginPath(); ctx.arc(x + 12, y + 11, 6, 0, 7); ctx.fill();
  } else if (f.type === 'sofa') {
    ctx.fillStyle = '#c8705a'; roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 8); ctx.fill();
    ctx.fillStyle = '#e08a72'; roundRect(ctx, x + 6, y + 8, w - 12, h - 14, 5); ctx.fill();
  } else if (f.type === 'pdesk') {
    ctx.fillStyle = '#c99d6b'; roundRect(ctx, x + 2, y + 4, w - 4, h - 6, 4); ctx.fill();
    ctx.fillStyle = '#2f3450'; ctx.fillRect(x + w / 2 - 14, y + 6, 28, 12);
    ctx.fillStyle = '#56b878'; ctx.beginPath(); ctx.arc(x + 12, y + 14, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#4a5072'; ctx.beginPath(); ctx.arc(x + w / 2, y + h + 12, 7, 0, 7); ctx.fill();
  } else if (f.type === 'desk') {
    ctx.fillStyle = '#c99d6b'; roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 4); ctx.fill();
    ctx.fillStyle = '#2f3450';
    for (let i = 0; i < f.w - 1; i += 2) ctx.fillRect(x + i * T + 14, y + 10, 22, 14);
  } else {
    ctx.fillStyle = '#a77b4f'; roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 10); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.12)'; roundRect(ctx, x + 6, y + 6, w - 12, h - 12, 8); ctx.fill();
  }
}

// ---------- controls ----------
function toggleMic() {
  if (!micStream) return toast('No microphone. Allow it in your browser and rejoin.');
  if (muted && isDnd()) return toast('Do not disturb is on. Change your status to talk.');
  muted = !muted;
  micStream.getAudioTracks().forEach((tr) => (tr.enabled = !muted));
  $('micBtn').classList.toggle('off', muted);
  sound(muted ? 'micOff' : 'micOn');
  me.muted = muted;
  socket.emit('status', { muted });
}
$('micBtn').onclick = toggleMic;

$('speakerBtn').onclick = () => {
  if (isDnd()) return toast('Do not disturb is on. Change your status to hear people.');
  speakerOn = !speakerOn;
  $('speakerBtn').classList.toggle('off', !speakerOn);
  $('speakerBtn').textContent = speakerOn ? '🔊' : '🔈';
  updateConnections();
};

$('screenBtn').onclick = async () => {
  if (screenStream) return stopShare();
  if (!navigator.mediaDevices.getDisplayMedia) return toast('Screen sharing isn\'t supported in this browser');
  // Computer or window sound includes the voices Hovr is playing, which would echo back to
  // everyone. Only offer it where the browser can leave our own sound out (restrictOwnAudio).
  const canFilter = !!navigator.mediaDevices.getSupportedConstraints().restrictOwnAudio;
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 15 },
      audio: { restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: 'exclude',
      systemAudio: canFilter ? 'include' : 'exclude',
      windowAudio: canFilter ? 'window' : 'exclude',
    });
  } catch (err) { return; }
  const snd = screenStream.getAudioTracks()[0];
  if (snd) {
    snd.contentHint = 'music';
    const isTab = screenStream.getVideoTracks()[0].getSettings().displaySurface === 'browser';
    // Asking for the filter isn't enough: some systems accept the request but don't apply it.
    if (!isTab && !snd.getSettings().restrictOwnAudio) { snd.stop(); screenStream.removeTrack(snd); }
  }
  toast(screenStream.getAudioTracks().length ? 'Sharing your screen with sound'
    : 'Sharing without sound. To include it, share a Chrome or Edge tab with "Also share tab audio" on.');
  const tr = screenStream.getVideoTracks()[0];
  tr.contentHint = 'detail';
  tr.onended = stopShare;
  peers.setScreen(screenStream);
  me.sharing = true;
  $('screenBtn').classList.add('active');
  socket.emit('status', { sharing: true });
  renderShares();
};
function stopShare() {
  if (!screenStream) return;
  screenStream.getTracks().forEach((tr) => tr.stop());
  screenStream = null;
  peers.setScreen(null);
  me.sharing = false;
  $('screenBtn').classList.remove('active');
  socket.emit('status', { sharing: false });
  renderShares();
}

$('zoomIn').onclick = () => (zoom = Math.min(2.5, zoom + 0.2));
$('zoomOut').onclick = () => (zoom = Math.max(0.6, zoom - 0.2));
$('leaveBtn').onclick = () => { stopShare(); peers.closeAll(); socket.disconnect(); location.reload(); };
$('peopleBtn').onclick = () => { $('people').hidden = !$('people').hidden; renderPeople(); };

// ---------- screen share tiles ----------
const tiles = new Map(); // key -> element
function renderShares() {
  const want = new Map();
  if (screenStream) want.set('me', { name: 'You', stream: screenStream });
  for (const p of others.values()) {
    const peer = peers.get(p.id);
    if (p.sharing && peer && peer.video && audibility(p, true) > 0) want.set(p.id, { name: p.name, stream: peer.video });
  }
  for (const [k, el] of tiles) if (!want.has(k) || el._stream !== want.get(k).stream) { el.remove(); tiles.delete(k); }
  for (const [k, v] of want) {
    if (tiles.has(k)) continue;
    const el = document.createElement('div'); el.className = 'tile'; el._stream = v.stream;
    const vid = document.createElement('video'); vid.autoplay = true; vid.muted = true; vid.playsInline = true; vid.srcObject = v.stream;
    const label = document.createElement('span'); label.textContent = `${v.name}'s screen`.replace("You's", 'Your');
    el.append(vid, label);
    el.onclick = () => openStage(v.stream, label.textContent);
    $('shares').append(el); tiles.set(k, el);
  }
  if (!$('stage').hidden && ![...want.values()].some((v) => v.stream === $('stageVideo').srcObject)) closeStage();
}
function openStage(stream, name) { $('stageVideo').srcObject = stream; $('stageName').textContent = name; $('stage').hidden = false; }
function closeStage() { $('stage').hidden = true; $('stageVideo').srcObject = null; }
$('stageClose').onclick = closeStage;

// ---------- people list + toast ----------
function renderPeople() {
  $('count').textContent = others.size + 1;
  if ($('people').hidden) return;
  const all = [me, ...others.values()];
  $('people').innerHTML = '';
  for (const p of all) {
    const row = document.createElement('div');
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = p.color;
    const name = document.createElement('span'); name.textContent = p === me ? `${p.name} (you)` : p.name;
    const meta = document.createElement('span'); meta.className = 'meta';
    meta.textContent = (p.hand ? '✋ ' : '') + (p.sharing ? '🖥️ ' : '') + (p.muted ? '🔇' : '');
    row.append(dot, name, stateDot(p.state), meta);
    if (p !== me) {
      name.className = 'walk'; name.title = `Walk to ${p.name}`; name.onclick = () => walkTo(p.id);
      const b = document.createElement('button'); b.textContent = '👋 Wave';
      b.onclick = () => wave(p);
      row.append(b);
    }
    $('people').append(row);
  }
}
let toastTimer;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

// ---------- waves ----------
function showWave({ from, name }) {
  sound('wave');
  const card = document.createElement('div'); card.className = 'wave';
  const text = document.createElement('span'); text.textContent = `👋 ${name} waved at you`;
  const go = document.createElement('button'); go.className = 'go'; go.textContent = 'Go to them';
  const no = document.createElement('button'); no.className = 'no'; no.textContent = 'Dismiss';
  const close = () => card.remove();
  go.onclick = () => { close(); goTo(from); };
  no.onclick = close;
  card.append(text, go, no); $('waves').append(card);
  setTimeout(close, 30000);
}

// Jump to a free spot right next to someone.
function goTo(id) {
  path = null;
  const p = others.get(id);
  if (!p) return toast('They have left');
  if (lockedFor(p.x, p.y)) return toast(`${p.name} is in a locked room`);
  for (const dist of [36, 56, 80]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 2;
      const x = p.x + Math.cos(a) * dist, y = p.y + Math.sin(a) * dist;
      if (!blocked(x, y) && MAP.roomAt(x, y) === MAP.roomAt(p.x, p.y)) { me.x = x; me.y = y; me.d = a + Math.PI; return; }
    }
  }
  me.x = p.x; me.y = p.y;
}

// ---------- personal desks ----------
function myDesk() { return Object.keys(desks).find((k) => desks[k].email === account.email); }

function renderDeskPrompt(pod) {
  const el = $('deskPrompt'); el.innerHTML = ''; el.hidden = true;
  if (pod < 0) return;
  const o = desks[pod], mine = o && o.email === account.email;
  if (o && !mine) return;
  const text = document.createElement('span');
  const b = document.createElement('button');
  if (mine) {
    text.textContent = 'Your desk';
    b.textContent = 'Give it up'; b.className = 'no';
    b.onclick = () => { socket.emit('desk:release'); localStorage.removeItem('hovrDesk'); };
  } else {
    text.textContent = 'Free desk';
    b.textContent = 'Make this my desk';
    b.onclick = () => { socket.emit('desk:claim', pod); localStorage.hovrDesk = pod; toast('This is your desk now'); };
  }
  el.append(text, b); el.hidden = false;
}

$('deskBtn').onclick = () => {
  const k = myDesk();
  if (k === undefined) return toast('Walk into a free desk and pick "Make this my desk"');
  const d = MAP.pods[k];
  path = null;
  me.x = (d.x + d.w / 2) * MAP.T; me.y = (d.y + 2) * MAP.T; me.d = -Math.PI / 2;
};

// ---------- sounds (generated, no files) ----------
let sfx;
const TUNES = {
  micOn: [[660, 0], [880, 0.09]],
  micOff: [[880, 0], [560, 0.09]],
  near: [[523, 0], [784, 0.11]],
  away: [[587, 0], [392, 0.13]],
  wave: [[784, 0], [988, 0.1], [1319, 0.2]],
};
function sound(name) {
  if (silent()) return;
  try {
    sfx = sfx || new AudioContext();
    const t0 = sfx.currentTime + 0.01;
    for (const [f, at] of TUNES[name]) {
      const o = sfx.createOscillator(), g = sfx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.22);
      o.connect(g).connect(sfx.destination);
      o.start(t0 + at); o.stop(t0 + at + 0.25);
    }
  } catch (err) { /* no audio */ }
}

// ---------- room banner + locks ----------
function renderBanner() {
  const b = $('roomBanner'); b.innerHTML = '';
  b.hidden = me.room < 0;
  if (me.room < 0) return;
  const locked = !!locks[me.room];
  const text = document.createElement('span');
  text.textContent = `${MAP.rooms[me.room].name}: everyone in here can hear you`;
  const btn = document.createElement('button');
  btn.textContent = locked ? '🔒 Locked' : '🔓 Lock room';
  btn.className = locked ? 'locked' : '';
  btn.title = locked ? 'Unlock so others can come in' : 'Stop others from coming in';
  btn.onclick = () => socket.emit('room:lock', { room: me.room, locked: !locked });
  b.append(text, btn);
}

// ---------- click your own ball to bounce ----------
const BOUNCE_MS = 1000;
function bounceLift(p, t) { // three hops, each lower than the last
  const k = (t - p.bounceAt) / BOUNCE_MS;
  return k > 0 && k < 1 ? Math.abs(Math.sin(k * Math.PI * 3)) * 26 * (1 - k) : 0;
}
function onMyBall(e) {
  return Math.hypot(cam.x + e.clientX / zoom - me.x, cam.y + e.clientY / zoom - me.y) <= 18;
}
canvas.addEventListener('click', (e) => {
  if (!me || !onMyBall(e) || performance.now() - me.bounceAt < BOUNCE_MS) return;
  me.bounceAt = performance.now();
  socket.emit('bounce');
});

// ---------- double-click to travel ----------
// Finds a route over the tile grid (around walls and furniture) and walks it.
let path = null;
function freeTile(tx, ty) {
  const T = MAP.T;
  return !MAP.solidAt(tx, ty) && !lockedFor((tx + 0.5) * T, (ty + 0.5) * T);
}
function findPath(fx, fy, tx, ty) {
  const C = MAP.COLS, key = (x, y) => y * C + x;
  const prev = new Map([[key(fx, fy), -1]]), q = [[fx, fy]];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    if (x === tx && y === ty) {
      const out = []; let k = key(x, y);
      while (k !== -1) { out.unshift([k % C, Math.floor(k / C)]); k = prev.get(k); }
      return out;
    }
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!prev.has(key(nx, ny)) && freeTile(nx, ny)) { prev.set(key(nx, ny), key(x, y)); q.push([nx, ny]); }
    }
  }
  return null;
}
canvas.addEventListener('dblclick', (e) => {
  if (!me || onMyBall(e) || nameAt(e)) return;
  const x = cam.x + e.clientX / zoom, y = cam.y + e.clientY / zoom, T = MAP.T;
  if (lockedFor(x, y)) return toast('That room is locked');
  let gx = Math.floor(x / T), gy = Math.floor(y / T);
  // Clicked on a desk or wall? Aim for the nearest free tile instead.
  outer: for (let r = 0; r <= 3 && !freeTile(gx, gy); r++) {
    for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
      if (freeTile(gx + ox, gy + oy)) { gx += ox; gy += oy; break outer; }
    }
  }
  const tiles = findPath(Math.floor(me.x / T), Math.floor(me.y / T), gx, gy);
  if (!tiles) return toast("Can't get there");
  path = tiles.slice(1).map(([tx, ty]) => [(tx + 0.5) * T, (ty + 0.5) * T]);
  if (!path.length) path = null;
});

// ---------- admin ----------
function alertCard(msg) {
  if (peers) peers.closeAll();
  const d = document.createElement('div'); d.className = 'screen'; d.style.zIndex = 100;
  const c = document.createElement('div'); c.className = 'card'; c.textContent = msg;
  d.append(c); document.body.append(d);
}
async function renderUsers() {
  const r = await fetch('/admin/users'); if (!r.ok) return;
  const users = await r.json();
  const list = $('userList'); list.innerHTML = '';
  users.sort((a, b) => a.email.localeCompare(b.email));
  for (const u of users) {
    const row = document.createElement('div');
    const em = document.createElement('span'); em.textContent = u.email;
    row.append(em);
    if (!u.active) { const t = document.createElement('em'); t.textContent = 'invited'; row.append(t); }
    const lb = document.createElement('button'); lb.textContent = 'Link'; lb.title = 'Copy a new login link (also resets their password)';
    lb.style.background = '#eef0ff'; lb.style.color = '#4a5bd4';
    lb.onclick = async () => { const r = await post('/admin/users/' + encodeURIComponent(u.email) + '/link'); if (r.ok) copyLink(r.data.link, u.email); };
    row.append(lb);
    if (u.role === 'admin') { const t = document.createElement('em'); t.textContent = 'admin'; row.append(t); }
    else {
      const b = document.createElement('button'); b.textContent = 'Remove';
      b.onclick = async () => {
        if (b.textContent !== 'Sure?') { b.textContent = 'Sure?'; return; }
        await fetch('/admin/users/' + encodeURIComponent(u.email), { method: 'DELETE' });
        renderUsers();
      };
      row.append(b);
    }
    list.append(row);
  }
}
$('adminBtn').onclick = () => { $('admin').hidden = !$('admin').hidden; if (!$('admin').hidden) renderUsers(); };
$('addUser').onsubmit = async (e) => {
  e.preventDefault();
  const r = await post('/admin/users', { email: $('newEmail').value.trim() });
  if (!r.ok) return toast(r.data.error || 'Could not add');
  copyLink(r.data.link, $('newEmail').value.trim());
  $('newEmail').value = ''; renderUsers();
};
function copyLink(link, email) {
  navigator.clipboard.writeText(link).then(
    () => toast(`Login link for ${email} copied. Send it to them; it works once, for 7 days.`),
    () => prompt('Send this link to ' + email, link));
}

// ---------- mouse-wheel / trackpad-pinch zoom ----------
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  // Keep the spot under the cursor fixed while zooming.
  const wx = cam.x + e.clientX / zoom, wy = cam.y + e.clientY / zoom;
  zoom = Math.max(0.6, Math.min(2.5, zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
  camOff.x = wx - e.clientX / zoom + innerWidth / (2 * zoom) - me.x;
  camOff.y = wy - e.clientY / zoom + innerHeight / (2 * zoom) - me.y;
}, { passive: false });
