// The panel at the top while you're with someone: where you are, everyone you can hear, and shared screens.
// Loaded after app.js and team.js and shares their globals (me, others, near, peers, desks, renderBanner...).
const Together = (() => {
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    smaller: svg('<path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/>'),
    bigger: svg('<path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"/>'),
    mic: svg('<path d="M9 5a3 3 0 0 1 6 0v5m-.6 2.8A3 3 0 0 1 9 11V9M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18"/>'),
  };
  const SIZES = ['mini', 'normal', 'full'];
  const box = $('together'), shares = $('shares'), faces = $('togetherFaces');
  const cards = new Map(); // player id -> { el, cv, name, hot }
  let size = localStorage.hovrPanel === 'mini' ? 'mini' : 'normal', shown = false, since = 0, lastDraw = 0;

  // The room you're in, or whose desk you're at. Standing right beside someone's desk while they sit there counts too.
  function place() {
    if (me.room >= 0) return MAP.rooms[me.room].name;
    const at = (p) => desks[MAP.podAt(p.x, p.y)];
    const here = at(me);
    if (here) return here.email === account.email ? 'Your desk' : `${here.name}'s desk`;
    for (const id of near) {
      const p = others.get(id), d = p && at(p);
      if (d && d.name === p.name) return `${d.name}'s desk`;
    }
    return 'Open floor';
  }

  function setSize(s) {
    size = s;
    if (s !== 'full') localStorage.hovrPanel = s;
    render();
  }
  $('togetherSmaller').innerHTML = ICON.smaller;
  $('togetherBigger').innerHTML = ICON.bigger;
  $('togetherSmaller').onclick = () => setSize(SIZES[SIZES.indexOf(size) - 1]);
  $('togetherBigger').onclick = () => setSize(SIZES[SIZES.indexOf(size) + 1]);
  for (const b of box.querySelectorAll('header > button')) b.addEventListener('click', () => b.blur()); // so Space or Enter can't press it again
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown && size === 'full' && $('stage').hidden) setSize('normal'); });

  // Shared screens live in the panel while it's open, and at the left edge otherwise.
  function moveShares(home, before) {
    home.insertBefore(shares, before);
    for (const v of shares.querySelectorAll('video')) v.play().catch(() => {}); // moving a video pauses it
  }

  // Called a few times a second, after `near` is worked out.
  function update() {
    const now = performance.now();
    if (!near.size) since = 0; else if (!since) since = now;
    const want = since > 0 && (shown || now - since > 500); // don't flash up when just walking past
    if (want !== shown) {
      shown = want; box.hidden = !want;
      if (want) moveShares(box, faces);
      else { moveShares($('game'), $('roomBanner')); if (size === 'full') size = 'normal'; }
      renderBanner();
    }
    if (shown) render();
  }

  function render() {
    $('togetherPlace').textContent = place();
    const people = [me, ...[...near].map((id) => others.get(id)).filter(Boolean)];
    for (const [id, c] of cards) if (!people.some((p) => p.id === id)) { c.el.remove(); cards.delete(id); }
    for (const p of people) {
      let c = cards.get(p.id);
      if (!c) {
        const el = document.createElement('div'); el.className = 'face';
        const cv = document.createElement('canvas'), name = document.createElement('span'), mic = document.createElement('i');
        mic.innerHTML = ICON.mic; mic.title = 'Muted';
        el.append(cv, name, mic); faces.append(el);
        if (p !== me) {
          el.classList.add('person'); el.onclick = (e) => { if (others.has(p.id)) openPersonMenu(p, e); };
          const m = document.createElement('button'); m.type = 'button'; m.className = 'mute'; m.textContent = 'Mute';
          m.title = `Turn off ${p.name}'s microphone for everybody`;
          m.onclick = (e) => { e.stopPropagation(); m.blur(); mute(p); };
          el.append(m);
        }
        cards.set(p.id, c = { el, cv, name, hot: 0 });
      }
      const st = p !== me && peers.get(p.id) ? peers.get(p.id).pc.connectionState : 'connected';
      c.name.textContent = (st === 'failed' ? '⚠️ ' : st === 'connected' ? '' : '⏳ ') + (p === me ? `${p.name} (you)` : p.name);
      c.el.title = p.name;
      c.el.classList.toggle('muted', !!p.muted);
    }
    const n = people.length, screens = shares.childElementCount;
    box.className = [size, n > 8 ? 'crowd' : n > 3 ? 'group' : '', screens ? 'screens' : '', screens && n < 5 ? 'side' : ''].join(' ');
    box.style.setProperty('--cols', Math.ceil(Math.sqrt(n)));
    box.style.setProperty('--screenCols', Math.ceil(Math.sqrt(screens)));
    $('togetherSmaller').disabled = size === 'mini';
    $('togetherBigger').disabled = size === 'full';
    $('waves').style.top = size === 'full' ? '' : `${box.offsetTop + box.offsetHeight + 10}px`;
  }

  // Runs every frame from app.js; redraws the faces about 25 times a second.
  function draw(t) {
    // Keep the top of the map from hiding behind the panel.
    if (!document.body.classList.contains('making')) {
      const pad = shown && size !== 'full' ? box.offsetTop + box.offsetHeight : 0;
      camPad.t = Math.abs(pad - camPad.t) < 1 ? pad : camPad.t + (pad - camPad.t) * 0.15;
    }
    if (!shown) { $('waves').style.top = ''; return; }
    if (t - lastDraw < 38 || !$('stage').hidden) return;
    lastDraw = t;
    for (const [id, c] of cards) {
      const p = id === me.id ? me : others.get(id);
      if (!p) continue;
      if (p.level > 0.03 && !p.muted) c.hot = t;
      c.el.classList.toggle('talking', c.hot > 0 && t - c.hot < 350 && !p.muted);
      const w = c.cv.clientWidth, h = c.cv.clientHeight, r = devicePixelRatio;
      if (!w || !h) continue;
      if (c.cv.width !== Math.round(w * r) || c.cv.height !== Math.round(h * r)) { c.cv.width = Math.round(w * r); c.cv.height = Math.round(h * r); }
      const x = c.cv.getContext('2d'), s = Math.min(h / 40, w / 44);
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.cv.width, c.cv.height);
      x.setTransform(s * r, 0, 0, s * r, (w / 2) * r, (h / 2) * r);
      drawAvatar(x, p.shape, p.color, 0, 1, p.d || 0, t, p === me ? moving : p.moving, bounceLift(p, t) * 0.3);
      const e = p.emotes && p.emotes.filter((m) => t - m.at < EMOTE_MS).pop();
      if (e || p.hand) { x.font = '11px system-ui'; x.textAlign = 'center'; x.fillStyle = '#000'; x.fillText(e ? e.e : HAND, 15, -6); }
    }
  }

  return { update, draw, get shown() { return shown; } };
})();
