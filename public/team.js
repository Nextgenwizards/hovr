// Team features: emotes, raised hand, status, do not disturb, waves, going to a teammate, and muting someone.
// Loaded after app.js and shares its globals (me, others, socket, toast, sound, findPath...).
const EMOTES = ['👍', '👏', '😂', '❤️', '✋'];
const HAND = '✋';          // stays up until you lower it; the rest float away
const EMOTE_MS = 3000;
const STATES = {
  available: { label: 'Available', color: '#2fd07f' },
  busy: { label: 'Busy', color: '#f0444f' },
  away: { label: 'Away', color: '#f2b92e' },
  dnd: { label: 'Do not disturb', color: '#f0444f', note: 'No sound or waves, mic off, office blurred' },
};
const isDnd = () => !!me && me.state === 'dnd';
const silent = () => !speakerOn || isDnd();

// ---------- emotes ----------
function sendEmote(e) {
  if (!me) return;
  if (e === HAND) {
    me.hand = !me.hand;
    socket.emit('status', { hand: me.hand });
    renderHand(); renderPeople();
    if (me.hand) showOnStage(me, HAND);
    return;
  }
  const now = performance.now();
  if (now - (sendEmote.last || 0) < 250) return; // the server drops faster ones too
  sendEmote.last = now;
  socket.emit('emote', EMOTES.indexOf(e));
  showEmote(me, e);
}
function showEmote(p, e) {
  p.emotes = (p.emotes || []).slice(-7);
  p.emotes.push({ e, at: performance.now(), dx: Math.random() * 20 - 10 });
  showOnStage(p, e);
}
// The big screen-share view covers the office, so show reactions from this conversation on it too.
function showOnStage(p, e) {
  if (!$('stage').hidden && (p === me || audibility(p, true) > 0)) {
    const el = document.createElement('div'); el.className = 'stageEmote';
    el.style.left = `${15 + Math.random() * 70}%`;
    const big = document.createElement('b'); big.textContent = e;
    const who = document.createElement('span'); who.textContent = p === me ? 'You' : p.name;
    el.append(big, who); $('stage').append(el);
    setTimeout(() => el.remove(), EMOTE_MS);
  }
}
for (const box of document.querySelectorAll('.emotes')) {
  EMOTES.forEach((e, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = e;
    b.title = e === HAND ? `Raise or lower your hand (${i + 1})` : `Press ${i + 1}`;
    if (e === HAND) b.className = 'hand';
    b.onclick = () => sendEmote(e);
    box.append(b);
  });
}
function renderHand() { for (const b of document.querySelectorAll('.emotes .hand')) b.classList.toggle('on', !!me.hand); }
addEventListener('keydown', (e) => {
  if (!me || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const i = Number(e.key) - 1;
  if (EMOTES[i]) sendEmote(EMOTES[i]);
});

// Drawn above each name label. `top` is the top edge of the label.
function drawEmotes(p, x, top, t) {
  ctx.textAlign = 'center'; ctx.fillStyle = '#000';
  if (p.hand) { ctx.font = '20px system-ui'; ctx.fillText(HAND, x + Math.sin(t / 250) * 2, top - 5); }
  if (!p.emotes) return;
  p.emotes = p.emotes.filter((m) => t - m.at < EMOTE_MS);
  ctx.font = '22px system-ui';
  for (const m of p.emotes) {
    const k = Math.max(0, (t - m.at) / EMOTE_MS);
    ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
    ctx.fillText(m.e, x + m.dx + Math.sin(k * 8) * 4, top - (p.hand ? 28 : 6) - k * 46);
  }
  ctx.globalAlpha = 1;
}

// ---------- status ----------
function drawStateDot(p, x, y) {
  const s = STATES[p.state] || STATES.available;
  ctx.fillStyle = s.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (p.state === 'dnd') { ctx.fillStyle = '#fff'; ctx.fillRect(x - 2, y - 0.7, 4, 1.4); }
}
function stateDot(state) {
  const d = document.createElement('i'); d.className = 'state ' + (STATES[state] ? state : 'available');
  d.title = (STATES[state] || STATES.available).label;
  return d;
}
function setState(state) {
  const wasDnd = isDnd();
  if (state === 'dnd' && !muted) toggleMic();   // turn the mic off before going silent
  me.state = state;
  socket.emit('status', { state });
  if (wasDnd && state !== 'dnd' && micStream) toast('You can hear people again. Your mic is still off.');
  $('speakerBtn').classList.toggle('off', silent());
  document.body.classList.toggle('dnd', state === 'dnd'); // blurs the office, see style.css
  if (!wasDnd && state === 'dnd') toast('Do not disturb is on. Change your status to come back.');
  updateConnections(); renderState(); renderPeople();
}
function renderState() {
  $('statusBtn').replaceChildren(stateDot(me.state));
  $('statusBtn').title = `Status: ${STATES[me.state].label}`;
  $('statusMenu').replaceChildren(...Object.entries(STATES).map(([k, s]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = k === me.state ? 'on' : '';
    const text = document.createElement('span'); text.textContent = s.label;
    if (s.note) { const n = document.createElement('small'); n.textContent = s.note; text.append(n); }
    b.append(stateDot(k), text);
    b.onclick = () => { $('statusMenu').hidden = true; setState(k); };
    return b;
  }));
}

// Popups above the bar: one open at a time, closed by a click elsewhere.
for (const [btn, menu] of [['emoteBtn', 'emoteMenu'], ['statusBtn', 'statusMenu']]) {
  $(btn).onclick = () => { $(menu).hidden = !$(menu).hidden; $('toast').hidden = true; }; // the toast would cover the menu
  addEventListener('pointerdown', (e) => { if (!$(menu).contains(e.target) && !$(btn).contains(e.target)) $(menu).hidden = true; });
}

// ---------- waves ----------
function wave(p) {
  socket.emit('wave', p.id, (r) => {
    if (r === 'dnd') toast(`${p.name} is on do not disturb, so your wave wasn't sent`);
    else if (r === 'wait') toast(`You just waved at ${p.name}`);
    else if (r === 'ok') {
      sound('waved');
      showEmote(me, '👋');
      const card = document.createElement('div'); card.className = 'wave sent'; card.textContent = `👋 You waved at ${p.name}`;
      $('waves').append(card); setTimeout(() => card.remove(), 4000);
    }
  });
}

// Waves at you stay up, one card per person, until you go to them or dismiss it, so you see them after a break.
// They are also kept for this tab, because an update can reload the page while you're away.
const waves = new Map(); // who -> { name, at, card, when }
function waveAge(at) {
  const m = Math.floor((Date.now() - at) / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  const ago = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  return m < 1 ? 'just now' : h < 1 ? ago(m, 'min') : d < 1 ? ago(h, 'hour') : ago(d, 'day');
}
function saveWaves() {
  sessionStorage.hovrWaves = JSON.stringify({ email: account.email, list: [...waves].map(([who, { name, at }]) => ({ who, name, at })) });
}
function addWave({ who, name, at }) {
  waves.get(who)?.card.remove(); waves.delete(who); // waving again moves them back to the top with a new time
  const card = document.createElement('div'); card.className = 'wave';
  const text = document.createElement('span'), when = document.createElement('small');
  text.textContent = `👋 ${name} waved at you`; when.textContent = waveAge(at); when.title = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  text.append(when);
  const go = document.createElement('button'); go.className = 'go'; go.textContent = 'Go to them';
  const no = document.createElement('button'); no.className = 'no'; no.textContent = 'Dismiss';
  go.onclick = () => {
    const p = [...others.values()].find((o) => o.who === who);
    if (p) dashTo(p.id); // takes the card away once you're on your way
    else toast(`${name} isn't in the office right now`);
  };
  no.onclick = () => clearWave(who);
  card.append(text, go, no); $('waves').prepend(card);
  waves.set(who, { name, at, card, when });
}
function clearWave(who) {
  if (!waves.has(who)) return;
  waves.get(who).card.remove(); waves.delete(who); saveWaves();
}
function showWave({ who, name }) {
  sound('wave');
  const p = [...others.values()].find((o) => o.who === who);
  if (p) showEmote(p, '👋');
  addWave({ who, name, at: Date.now() });
  saveWaves();
}
function tickWaves() { for (const w of waves.values()) w.when.textContent = waveAge(w.at); }
function restoreWaves() {
  try {
    const saved = JSON.parse(sessionStorage.hovrWaves);
    if (saved.email === account.email) saved.list.forEach(addWave);
  } catch { /* nothing saved */ }
  setInterval(tickWaves, 10000);
  document.addEventListener('visibilitychange', tickWaves); // timers run slowly in a background tab
}

// ---------- go to a teammate ----------
// A quick run along the floor that you and everyone else can see.
const DASH = 900; // px per second
function dashTo(id, tries = 0) {
  const p = others.get(id), T = MAP.T;
  if (!p) return toast('They have left');
  const shut = lockedFor(p.x, p.y);
  if (shut) return toast(`${p.name} is ${shut === 'room' ? 'in a locked room' : 'at a locked desk'}`);
  if (me.room === p.room && Math.hypot(me.x - p.x, me.y - p.y) < 50) { clearWave(p.who); return toast(`You're already next to ${p.name}`); }
  const px = Math.floor(p.x / T), py = Math.floor(p.y / T), room = MAP.roomAt(p.x, p.y);
  // Free tiles around them, on their side of any wall, nearest first.
  const spots = [];
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
    const x = px + ox, y = py + oy;
    if ((ox || oy) && freeTile(x, y) && MAP.roomAt((x + 0.5) * T, (y + 0.5) * T) === room) spots.push([x, y, Math.hypot(ox, oy)]);
  }
  spots.sort((a, b) => a[2] - b[2]);
  for (const [x, y] of spots) {
    const tiles = findPath(Math.floor(me.x / T), Math.floor(me.y / T), x, y);
    if (!tiles) continue;
    clearWave(p.who);
    path = tiles.slice(1).map(([tx, ty]) => [(tx + 0.5) * T, (ty + 0.5) * T]);
    if (!path.length) { path = null; return; }
    path.speed = DASH;
    path.onArrive = () => {
      if (others.get(id) !== p) return;
      // They may have moved on meanwhile: follow, but not forever.
      if (tries < 3 && (p.room !== me.room || Math.hypot(me.x - p.x, me.y - p.y) > 110)) return dashTo(id, tries + 1);
      me.d = Math.atan2(p.y - me.y, p.x - me.x);
    };
    if (!tries) toast(`Going to ${p.name}`);
    return;
  }
  toast(`Can't get to ${p.name}`);
}

// ---------- mute someone ----------
// Turns their microphone off for everybody. They are told who did it and can unmute themselves.
function mute(p) {
  socket.emit('mute', p.id, (r) => {
    if (r === 'ok') toast(`You muted ${p.name}. They can unmute themselves.`);
    else if (r === 'already') toast(`${p.name} is already muted`);
    else toast(`Couldn't mute ${p.name}. They may need to refresh Hovr.`);
  });
}
function mutedBy(name, done) {
  if (!muted) {
    sound('micOff');
    setMuted(true);
    toast(`${name} muted you. Press M or the mic button to unmute.`, 9000);
  }
  done();
}

// ---------- click someone: wave or go to them ----------
// The teammate whose name label or ball is under the pointer, if any.
function personAt(e) {
  const x = cam.x + e.clientX / zoom, y = cam.y + e.clientY / zoom, all = [...others.values()];
  const far = (p) => Math.hypot(x - p.rx, y - p.ry);
  return all.find((p) => p.tag && Math.abs(x - p.tag.x) <= p.tag.w / 2 && y >= p.tag.y && y <= p.tag.y + 16)
    || all.filter((p) => far(p) <= 18).sort((a, b) => far(a) - far(b))[0];
}
let menuFor = null; // id of the person whose menu is open
function renderPersonMenu() {
  const box = $('personMenu'), p = others.get(menuFor);
  if (!p) { menuFor = null; box.hidden = true; return; }
  const head = document.createElement('header'), name = document.createElement('b');
  name.textContent = p.name; head.append(stateDot(p.state), name);
  const item = (text, act) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
    b.onclick = () => { closePersonMenu(); act(p); };
    return b;
  };
  const dnd = document.createElement('p'); dnd.textContent = `${p.name} is on do not disturb`;
  box.replaceChildren(head, p.state === 'dnd' ? dnd : item('👋 Wave', wave), item('🏃 Go to them', () => dashTo(p.id)));
}
function closePersonMenu() { menuFor = null; renderPersonMenu(); }
function openPersonMenu(p, e) {
  menuFor = p.id; renderPersonMenu();
  const box = $('personMenu'); box.hidden = false;
  // Beside the pointer, never under it, so a double-click can't press a button by accident.
  const below = e.clientY + 14, h = box.offsetHeight;
  box.style.left = `${Math.max(10, Math.min(innerWidth - box.offsetWidth - 10, e.clientX - box.offsetWidth / 2))}px`;
  box.style.top = `${below + h > innerHeight - 10 ? Math.max(10, e.clientY - h - 14) : below}px`;
}
addEventListener('pointerdown', (e) => { if (menuFor && !$('personMenu').contains(e.target)) closePersonMenu(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuFor) { closePersonMenu(); e.stopImmediatePropagation(); } });
canvas.addEventListener('click', (e) => {
  if (!me || Maker.on || onMyBall(e)) return;
  const p = personAt(e);
  if (p) openPersonMenu(p, e);
});
canvas.addEventListener('mousemove', (e) => { if (me) canvas.style.cursor = !Maker.on && personAt(e) ? 'pointer' : ''; });

function startTeam() {
  socket.on('emote', ({ id, e }) => { const p = others.get(id); if (p && EMOTES[e]) showEmote(p, EMOTES[e]); });
  restoreWaves();
  renderState();
}
