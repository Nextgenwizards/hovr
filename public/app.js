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
let pan = null, returning = false; // dragging the map, and gliding back to yourself
const camPad = { l: 0, t: 0, b: 0 }; // room for the map maker's panels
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

  const micProblem = await openMic();

  socket = io();
  socket.emit('join', { name, shape: pick.shape, color: pick.color, code: $('code').value, desk: Number(localStorage.hovrDesk ?? -1) }, (res) => {
    if (res.error) { $('joinError').textContent = res.error; btn.disabled = false; socket.disconnect(); return; }
    start(res);
    toast(micProblem || "You're muted. Press M or the mic button to talk.", 9000);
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
  build = res.build;
  peers.setMic(micStream);
  peers.onFail = (id) => { const p = others.get(id); toast(`Couldn't connect audio with ${p ? p.name : 'someone'}: your networks block a direct link`); };
  setMuted(true); // everyone starts muted; coming back after a dropped connection keeps the mic as it was, see rejoin()

  socket.on('player:join', (p) => { addOther(p); if (!p.back) toast(`${p.name} joined`); });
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
  socket.on('mute', mutedBy);
  socket.on('bounce', (id) => { const p = others.get(id); if (p) p.bounceAt = performance.now(); });
  socket.on('desks', (d) => { desks = d; lastPod = -2; });
  socket.on('locks', (l) => { locks = l; renderBanner(); });
  socket.on('snap', (pos) => { me.x = pos.x; me.y = pos.y; path = null; toast(`That ${pos.what} is locked`); });
  socket.on('kicked', () => { kicked = true; alertCard('You were removed from this office.'); });
  socket.on('disconnect', () => { if (!kicked) toast('Connection lost. Reconnecting…'); });
  socket.on('connect', rejoin);
  socket.on('ice', (list) => { peers.iceServers = list; });

  $('join').hidden = true; $('game').hidden = false;
  if (account.role === 'admin') $('adminBtn').hidden = false;
  resize(); startTeam(); renderPeople();
  Extras.start(res);
  setInterval(tickNetwork, 66);
  setInterval(updateConnections, 300);
  setInterval(renderShares, 500);
  requestAnimationFrame(frame);
}

// The connection dropped (laptop slept, wifi changed, Hovr was updated) and is back: carry on where
// you were, with the same mic, status and shared screen, instead of going back to the join screen.
let build;
function rejoin() {
  socket.emit('join', { name: me.name, color: me.color, code: $('code').value, desk: Number(localStorage.hovrDesk ?? -1), prev: me.id, kinds: Object.keys(MAP.CATALOG).length, at: { x: me.x, y: me.y } }, (res) => {
    if (res.error) return location.reload(); // logged out or removed meanwhile
    peers.closeAll();
    peers.myId = res.self.id; peers.iceServers = res.iceServers;
    others.clear(); near.clear();
    me.id = res.self.id; me.x = res.self.x; me.y = res.self.y; me.room = res.self.room;
    desks = res.desks; locks = res.locks; lastSent = ''; lastPod = -2;
    for (const p of res.players) if (p.id !== me.id) addOther(p);
    Extras.sync(res);
    renderBanner(); renderPeople(); updateConnections();
    toast('Back online');
    if (res.build !== build) { build = res.build; offerRefresh(); }
  });
  socket.emit('status', { muted, sharing: !!screenStream, state: me.state, hand: !!me.hand });
}
function offerRefresh() {
  const card = document.createElement('div'); card.className = 'wave';
  const text = document.createElement('span'); text.textContent = 'Hovr was updated. Refresh when it suits you.';
  const go = document.createElement('button'); go.className = 'go'; go.textContent = 'Refresh'; go.onclick = () => location.reload();
  const no = document.createElement('button'); no.className = 'no'; no.textContent = 'Later'; no.onclick = () => card.remove();
  card.append(text, go, no); $('waves').append(card);
}

function addOther(p) { p.rx = p.x; p.ry = p.y; p.level = 0; others.set(p.id, p); renderPeople(); }

// ---------- proximity rules ----------
// Same room: everyone hears everyone at full volume. Open floor: by distance.
// Someone in a room and someone outside never hear each other (walls block sound). A locked desk works the same way.
function lockedPodAt(p) { const i = MAP.podAt(p.x, p.y); return desks[i] && desks[i].locked ? i : -1; }
function audibility(p, keepAlive) {
  if (me.room !== p.room || lockedPodAt(me) !== lockedPodAt(p)) return 0;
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
  Together.update();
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

// 'room' or 'desk' if that spot is locked and you're not already inside, otherwise null.
function lockedFor(x, y) {
  const r = MAP.roomAt(x, y);
  if (r >= 0 && locks[r] && r !== me.room) return 'room';
  const d = lockedPodAt({ x, y });
  return d >= 0 && desks[d].email !== account.email && d !== MAP.podAt(me.x, me.y) ? 'desk' : null;
}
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
    let left = (path.speed || SPEED * 0.8) * dt;
    while (path && left > 0) {
      const [wx, wy] = path[0];
      const ddx = wx - me.x, ddy = wy - me.y, dist = Math.hypot(ddx, ddy);
      if (dist > 0) me.d = Math.atan2(ddy, ddx);
      if (dist <= left) {
        me.x = wx; me.y = wy; left -= dist;
        const done = path; done.shift();
        if (!done.length) { path = null; if (done.onArrive) done.onArrive(); }
      } else { me.x += (ddx / dist) * left; me.y += (ddy / dist) * left; left = 0; }
    }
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
  Together.draw(t);
  draw(t);
  requestAnimationFrame(frame);
}

// Zoomed out all the way, the whole office fits between the panels and the button bar.
const BAR = 84;
let minZoom = 0.6;
function fitZoom() {
  return Math.min(0.6, (innerWidth - camPad.l) / MAP.width, Math.max(80, innerHeight - camPad.t - Math.max(camPad.b, BAR)) / MAP.height);
}
function setZoom(z) { zoom = Math.max(minZoom, Math.min(2.5, z)); }

function draw(t) {
  const wasFit = zoom <= minZoom;
  minZoom = fitZoom();
  if (wasFit || zoom < minZoom) zoom = minZoom; // keep it all in view when the window or the panel at the top changes size
  const T = MAP.T, s = zoom * devicePixelRatio;
  const vw = canvas.width / s, vh = canvas.height / s;
  if (moving) returning = true; else if (Maker.on) returning = false;
  if (pan && pan.moved) lookFrom(pan.cx, pan.cy);
  else if (returning) { // drift back to following you once you move
    camOff.x *= 0.9; camOff.y *= 0.9;
    if (Math.hypot(camOff.x, camOff.y) < 0.5) camOff.x = camOff.y = returning = 0;
  }
  let cx = me.x + camOff.x - vw / 2, cy = me.y + camOff.y - vh / 2;
  const pl = camPad.l / zoom, pt = camPad.t / zoom, pb = camPad.b / zoom, bar = Math.max(camPad.b, BAR) / zoom;
  cx = vw - pl > MAP.width ? (MAP.width - vw - pl) / 2 : Math.max(-pl, Math.min(MAP.width - vw, cx));
  cy = vh - pt - bar > MAP.height ? (MAP.height - vh - pt + bar) / 2 : Math.max(-pt, Math.min(MAP.height - vh + pb, cy));

  cam.x = cx; cam.y = cy;
  document.body.classList.toggle('canpan', canPan());
  const inView = me.x > cx + pl && me.x < cx + vw && me.y > cy + pt && me.y < cy + vh;
  $('backBtn').hidden = inView || returning || Maker.on;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1d2030'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  Light.tick(t);
  Art.drawFloorplan(ctx, cx, cy, vw, vh, s); // already lit; people and names go on top, so they stay bright at night
  Art.drawSigns(ctx, locks);

  // my hearing range on the open floor
  if (me.room < 0) {
    ctx.strokeStyle = 'rgba(74,91,212,.35)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(me.x, me.y, HEAR, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(74,91,212,.05)'; ctx.fill();
  }

  // avatars, sorted by y for overlap
  const list = [...others.values()].map((p) => ({ p, x: p.rx, y: p.ry, mine: false }));
  list.push({ p: me, x: me.x, y: me.y, mine: true });
  list.push(...Art.inFront(list));
  list.sort((a, b) => a.y - b.y);
  const names = []; // drawn last, so furniture never covers a name
  for (const { p, x, y, mine, obj } of list) {
    if (obj) { Light.object(ctx, obj, s); continue; }
    const pst = !mine && peers.get(p.id) && peers.get(p.id).pc.connectionState;
    const connected = mine || pst === 'connected';
    if (p.level > 0.03 && !p.muted) {
      ctx.strokeStyle = `rgba(47,181,124,${Math.min(1, p.level * 8)})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
    }
    const lift = bounceLift(p, t);
    drawAvatar(ctx, p.shape, p.color, x, y, p.d || 0, t, mine ? moving : p.moving, lift);
    names.push(() => {
      ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
      const label = (pst === 'failed' ? '⚠️ ' : pst === 'connecting' || pst === 'new' ? '⏳ ' : '') + (p.muted ? '🔇 ' : '') + (p.sharing ? '🖥️ ' : '') + p.name;
      const w = ctx.measureText(label).width + 21; // includes the status dot
      ctx.fillStyle = mine ? 'rgba(74,91,212,.9)' : connected ? 'rgba(47,140,100,.9)' : 'rgba(29,32,48,.75)';
      roundRect(ctx, x - w / 2, y - 36 - lift, w, 16, 8); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(label, x + 5, y - 24 - lift);
      drawStateDot(p, x - w / 2 + 9, y - 28 - lift);
      p.tag = { x, y: y - 36 - lift, w }; // clickable, see personAt()
      drawEmotes(p, x, y - 36 - lift, t);
    });
  }
  for (const f of names) f();
  Extras.over(ctx, t);
}

// ---------- controls ----------
// Gets the microphone. Returns nothing when it worked, otherwise what to tell the person.
async function openMic() {
  if (micStream) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (err) {
    const why = { NotAllowedError: 'Your browser is blocking the microphone. Allow it next to the web address',
      NotFoundError: 'No microphone was found. Plug one in',
      NotReadableError: 'Another app may be using your microphone. Close it' }[err.name] || 'The microphone could not start. Check it';
    return `You're muted. ${why}, then press the mic button.`;
  }
  micStream = stream;
  stream.getAudioTracks()[0].onended = () => { // unplugged, or permission taken away
    micStream = micAnalyser = null;
    if (!me) return;
    peers.setMic(null); setMuted(true);
    toast("Your microphone stopped, so you're muted. Press the mic button to try again.", 9000);
  };
  try {
    const ac = new AudioContext();
    micAnalyser = ac.createAnalyser(); micAnalyser.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(micAnalyser);
  } catch (err) { /* no level ring */ }
}
function setMuted(m) {
  muted = me.muted = m;
  if (micStream) micStream.getAudioTracks().forEach((tr) => (tr.enabled = !m));
  $('micBtn').classList.toggle('off', m);
  socket.emit('status', { muted: m });
}
let askingMic = false;
async function toggleMic() {
  if (muted && isDnd()) return toast('Do not disturb is on. Change your status to talk.');
  if (!micStream) {
    if (askingMic) return;
    askingMic = true;
    const problem = await openMic();
    askingMic = false;
    if (problem) return toast(problem, 9000);
    peers.setMic(micStream);
    if (isDnd()) return setMuted(true); // switched on while the browser was asking
  }
  setMuted(!muted);
  sound(muted ? 'micOff' : 'micOn');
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

$('zoomIn').onclick = () => setZoom(zoom * 1.25);
$('zoomOut').onclick = () => setZoom(zoom / 1.25);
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
  renderPersonMenu();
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
      name.className = 'walk'; name.title = `Go to ${p.name}`; name.onclick = () => dashTo(p.id);
      const dnd = p.state === 'dnd', b = document.createElement(dnd ? 'small' : 'button');
      b.textContent = dnd ? 'Do not disturb' : '👋 Wave';
      if (!dnd) b.onclick = () => wave(p);
      if (!p.muted) {
        const m = document.createElement('button'); m.textContent = 'Mute'; m.title = `Turn off ${p.name}'s microphone for everybody`;
        m.onclick = () => mute(p);
        row.append(m);
      }
      row.append(b);
    }
    $('people').append(row);
  }
}
let toastTimer;
function toast(msg, ms = 3500) {
  const el = $('toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), ms);
}

// ---------- waves ----------
function showWave({ from, name }) {
  sound('wave');
  if (others.has(from)) showEmote(others.get(from), '👋');
  const card = document.createElement('div'); card.className = 'wave';
  const text = document.createElement('span'); text.textContent = `👋 ${name} waved at you`;
  const go = document.createElement('button'); go.className = 'go'; go.textContent = 'Go to them';
  const no = document.createElement('button'); no.className = 'no'; no.textContent = 'Dismiss';
  const close = () => card.remove();
  go.onclick = () => { close(); dashTo(from); };
  no.onclick = close;
  card.append(text, go, no); $('waves').append(card);
  setTimeout(close, 30000);
}

// ---------- personal desks ----------
function myDesk() { return Object.keys(desks).find((k) => desks[k].email === account.email); }

function renderDeskPrompt(pod) {
  const el = $('deskPrompt'); el.innerHTML = ''; el.hidden = true;
  if (pod < 0 || !desks[pod] || desks[pod].email !== account.email) $('decor').hidden = true;
  if (pod < 0) return;
  const o = desks[pod], mine = o && o.email === account.email;
  if (o && !mine) return;
  const text = document.createElement('span');
  const b = document.createElement('button');
  if (mine) {
    text.textContent = 'Your desk';
    b.textContent = 'Give it up'; b.className = 'no';
    b.onclick = () => { socket.emit('desk:release'); localStorage.removeItem('hovrDesk'); };
    const deco = document.createElement('button'); deco.textContent = '🪴 Decorate'; deco.onclick = Extras.decorate;
    const lock = document.createElement('button'); lock.textContent = o.locked ? '🔒 Locked' : '🔓 Lock desk';
    lock.className = o.locked ? 'locked' : '';
    lock.title = o.locked ? 'Unlock so others can come to your desk' : 'Others can\'t walk in or hear you from outside';
    lock.onclick = () => socket.emit('desk:lock', !o.locked);
    text.append(' ', lock, deco);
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
  path = null; camOff.x = camOff.y = 0;
  me.x = (d.x + d.w / 2) * MAP.T; me.y = (d.y + 2) * MAP.T; me.d = -Math.PI / 2;
};

// ---------- sounds (generated, no files) ----------
let sfx;
const TUNES = {
  micOn: [[660, 0], [880, 0.09]],
  micOff: [[880, 0], [560, 0.09]],
  near: [[523, 0], [784, 0.11]],
  away: [[587, 0], [392, 0.13]],
  wave: [[784, 0], [988, 0.1], [1319, 0.2], [784, 0.55], [988, 0.65], [1319, 0.75]], // someone waved at you
  waved: [[988, 0], [1319, 0.1]],                                               // your wave arrived
};
function sound(name) {
  if (silent()) return;
  try {
    sfx = sfx || new AudioContext();
    if (sfx.state !== 'running') sfx.resume();
    const loud = name === 'wave' ? 0.25 : 0.12; // a wave should be noticed from another window
    const t0 = sfx.currentTime + 0.01;
    for (const [f, at] of TUNES[name]) {
      const o = sfx.createOscillator(), g = sfx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(loud, t0 + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.22);
      o.connect(g).connect(sfx.destination);
      o.start(t0 + at); o.stop(t0 + at + 0.25);
    }
  } catch (err) { /* no audio */ }
}

// ---------- room banner + locks ----------
function renderBanner() {
  const b = $('roomBanner'), extra = $('togetherBtns'); b.innerHTML = extra.innerHTML = '';
  b.hidden = me.room < 0 || Together.shown; // the panel at the top takes over while you're with someone
  if (me.room < 0) return;
  const locked = !!locks[me.room];
  const text = document.createElement('span');
  text.textContent = `${MAP.rooms[me.room].name}: everyone in here can hear you`;
  const btn = document.createElement('button');
  btn.textContent = locked ? '🔒 Locked' : '🔓 Lock room';
  btn.className = locked ? 'locked' : '';
  btn.title = locked ? 'Unlock so others can come in' : 'Stop others from coming in';
  btn.onclick = () => socket.emit('room:lock', { room: me.room, locked: !locked });
  b.append(text);
  const home = Together.shown ? extra : b;
  home.append(btn);
  if (Extras.inLounge()) home.append(Extras.musicButton());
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
  if (!me || onMyBall(e) || personAt(e)) return;
  const x = cam.x + e.clientX / zoom, y = cam.y + e.clientY / zoom, T = MAP.T;
  const shut = lockedFor(x, y);
  if (shut) return toast(`That ${shut} is locked`);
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
    const isAdmin = u.role === 'admin';
    if (isAdmin) { const t = document.createElement('em'); t.textContent = 'admin'; row.append(t); }
    if (!isAdmin || (!u.owner && u.email !== account.email)) {
      const rb = document.createElement('button'); rb.textContent = isAdmin ? 'Remove admin' : 'Make admin';
      if (!isAdmin) { rb.style.background = '#eef0ff'; rb.style.color = '#4a5bd4'; }
      rb.onclick = async () => {
        if (rb.textContent !== 'Sure?') { rb.textContent = 'Sure?'; return; }
        const r = await post('/admin/users/' + encodeURIComponent(u.email) + '/role', { role: isAdmin ? 'member' : 'admin' });
        toast(r.ok ? `${u.email} is ${isAdmin ? 'no longer' : 'now'} an admin. They see the change after a page refresh.` : r.data.error || 'Could not change that');
        renderUsers();
      };
      row.append(rb);
    }
    if (!isAdmin) {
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
  if (pan && pan.moved) return;
  returning = false;
  // Keep the spot under the cursor fixed while zooming.
  const wx = cam.x + e.clientX / zoom, wy = cam.y + e.clientY / zoom;
  setZoom(zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  camOff.x = wx - e.clientX / zoom + innerWidth / (2 * zoom) - me.x;
  camOff.y = wy - e.clientY / zoom + innerHeight / (2 * zoom) - me.y;
}, { passive: false });

// ---------- drag the map to look around ----------
// Your ball stays where it is. Walking, or "Back to me", brings the view back.
function lookFrom(x, y) { // puts this spot of the map in the top left corner
  camOff.x = x + innerWidth / (2 * zoom) - me.x;
  camOff.y = y + innerHeight / (2 * zoom) - me.y;
}
const canPan = () => innerWidth / zoom < MAP.width || (innerHeight - camPad.t) / zoom < MAP.height;
let dragged = false; // the last press on the map was a drag, so it isn't a click
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  dragged = false;
  if (me && !Maker.on && !e.button && canPan()) pan = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', (e) => {
  if (!pan || !e.isPrimary) return;
  if (!pan.moved) {
    if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) < 5) return;
    Object.assign(pan, { moved: true, cx: cam.x, cy: cam.y });
    dragged = true; returning = false;
    canvas.setPointerCapture(e.pointerId); // keeps going over buttons and outside the window
    document.body.classList.add('panning');
    $('linkCard').hidden = true;
  }
  pan.cx -= (e.clientX - pan.x) / zoom; pan.cy -= (e.clientY - pan.y) / zoom;
  pan.x = e.clientX; pan.y = e.clientY;
});
function endPan() {
  if (pan && pan.moved) lookFrom(cam.x, cam.y); // where the view really is, if you pulled past the edge
  pan = null;
  document.body.classList.remove('panning');
}
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { if (e.isPrimary) endPan(); });
for (const n of ['click', 'dblclick']) addEventListener(n, (e) => { if (dragged && e.target === canvas) e.stopImmediatePropagation(); }, true);
$('backBtn').onclick = () => (returning = true);
