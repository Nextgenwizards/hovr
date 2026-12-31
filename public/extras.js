// Office extras: live layout updates, desk decorating, objects that open links, Lounge music, confetti, seasonal themes.
const Extras = (() => {
  let office = { rev: 0, layout: MAP.layout, decor: {} };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = MAP.T;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

  function apply() { // put the saved layout on screen
    MAP.load(office.layout);
    Art.set({ theme: office.layout.theme, desks, decor: office.decor });
    lastPod = -2; path = null; unstick();
  }
  // If furniture just landed on you, step to the nearest free tile.
  function unstick() {
    if (!me || !blocked(me.x, me.y)) return;
    const gx = Math.floor(me.x / T), gy = Math.floor(me.y / T);
    for (let r = 0; r < 12; r++) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const px = (gx + x + 0.5) * T, py = (gy + y + 0.5) * T;
      if (freeTile(gx + x, gy + y) && MAP.roomAt(px, py) === MAP.roomAt(me.x, me.y)) { me.x = px; me.y = py; return; }
    }
    me.x = MAP.spawn.x; me.y = MAP.spawn.y;
  }

  function start(res) {
    office = res.office; apply();
    socket.on('layout', (l) => {
      office.layout = l.layout; office.rev = l.rev;
      if (Maker.on) return;             // the map maker shows it when it closes
      apply(); toast('The office was just redecorated');
    });
    socket.on('decor', (d) => { office.decor = d; Art.set({ decor: d }); });
    socket.on('desks', (d) => Art.set({ desks: d }));
    socket.on('confetti', burst);
    if (account.role === 'admin') $('mapBtn').hidden = false;
    setInterval(music.tick, 500);
  }

  // Back after a dropped connection: catch up on what changed.
  function sync(res) {
    office = res.office;
    if (Maker.on) Art.set({ desks, decor: office.decor }); else apply();
  }

  // ---------- decorate your desk ----------
  const SLOT_NAMES = { left: 'Left side of desk', right: 'Right side of desk', floorLeft: 'Floor, left', floorRight: 'Floor, right' };
  const NAMES = { bigplant: 'big plant', floorlamp: 'floor lamp' };
  function decorate() {
    const box = $('decor'); box.innerHTML = ''; box.hidden = false;
    const head = el('header'); head.append(el('b', '', 'Decorate your desk'));
    const x = el('button', 'x', '✕'); x.title = 'Close'; x.onclick = () => (box.hidden = true); head.append(x); box.append(head);
    const mine = { ...(office.decor[account.email] || {}) };
    for (const [slot, kind] of Object.entries(MAP.DECOR_SLOTS)) {
      box.append(el('div', 'label', SLOT_NAMES[slot]));
      const row = el('div', 'row');
      for (const k of [null, ...MAP.DECOR[kind]]) {
        const b = el('button', (mine[slot] || null) === k ? 'on' : ''); b.title = k ? NAMES[k] || k : 'Nothing';
        if (k) {
          const cv = el('canvas'); cv.width = cv.height = 80; const c = cv.getContext('2d');
          const s = kind === 'desk' ? 2.6 : 1.35; c.translate(40, kind === 'desk' ? 66 : 58); c.scale(s, s); Art.drawDecor(c, k); b.append(cv);
        } else b.textContent = '∅';
        b.onclick = () => { if (k) mine[slot] = k; else delete mine[slot]; socket.emit('desk:decor', mine); office.decor = { ...office.decor, [account.email]: mine }; Art.set({ decor: office.decor }); decorate(); };
        row.append(b);
      }
      box.append(row);
    }
  }

  // ---------- objects that open a link ----------
  const boxOf = (o) => { const s = MAP.sizeOf(o), up = MAP.CATALOG[o.t].tall || 0; return { x: o.x * T, y: o.y * T - up, w: s.w * T, h: s.h * T + up }; };
  function linkedAt(e) {
    const x = cam.x + e.clientX / zoom, y = cam.y + e.clientY / zoom;
    return MAP.layout.objects.find((o) => { if (!o.link) return false; const b = boxOf(o); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; });
  }
  canvas.addEventListener('click', (e) => {
    $('linkCard').hidden = true;
    if (!me || Maker.on || onMyBall(e) || personAt(e)) return;
    const o = linkedAt(e); if (!o) return;
    const card = $('linkCard'), url = MAP.cleanLink(o.link); if (!url) return;
    card.innerHTML = '';
    const text = el('div'); text.append(el('b', '', o.label || MAP.CATALOG[o.t].name), el('small', '', new URL(url).hostname));
    const a = el('a', '', 'Open ↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.onclick = () => (card.hidden = true);
    card.append(text, a); card.hidden = false;
    card.style.left = Math.max(10, Math.min(innerWidth - card.offsetWidth - 10, e.clientX - card.offsetWidth / 2)) + 'px';
    card.style.top = Math.max(10, e.clientY - card.offsetHeight - 14) + 'px';
  });
  canvas.addEventListener('mousemove', (e) => { if (me && !Maker.on && linkedAt(e)) canvas.style.cursor = 'pointer'; });

  // ---------- Lounge music (played by the browser, no recording involved) ----------
  const music = {
    on: localStorage.hovrMusic !== 'off', ac: null, out: null, next: 0, bar: 0,
    here() { return !!me && me.room >= 0 && MAP.rooms[me.room].name === 'Lounge'; },
    tick() {
      const play = music.on && music.here() && !silent(); // quiet with sound off or on do not disturb
      if (play && !music.ac) {
        try { music.ac = new AudioContext(); } catch (e) { return; }
        const lp = music.ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
        music.out = music.ac.createGain(); music.out.gain.value = 0; music.out.connect(lp).connect(music.ac.destination);
      }
      if (!music.ac) return;
      const now = music.ac.currentTime;
      music.out.gain.setTargetAtTime(play ? 0.16 : 0, now, play ? 0.9 : 0.25); // soft, so talking stays easy
      if (!play) return;
      if (music.next < now) music.next = now + 0.1;
      while (music.next < now + 2) { music.playBar(music.next, music.bar++); music.next += 3.2; }
    },
    note(f, at, len, vol, type = 'triangle') {
      const o = music.ac.createOscillator(), g = music.ac.createGain(); o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g).connect(music.out); o.start(at); o.stop(at + len + 0.05);
    },
    playBar(t, n) {
      const hz = (m) => 440 * 2 ** ((m - 69) / 12), chord = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]][n % 4];
      chord.forEach((m, i) => { music.note(hz(m), t + i * 0.03, 2.6, 0.2); music.note(hz(m), t + 1.65 + i * 0.03, 1.3, 0.11); });
      music.note(hz(chord[0] - 12), t, 1.4, 0.4, 'sine'); music.note(hz(chord[0] - 12), t + 1.8, 1.1, 0.3, 'sine');
      const scale = [72, 74, 76, 79, 81, 84];
      for (let i = 0; i < 8; i++) if (Math.random() < 0.38) music.note(hz(scale[Math.floor(Math.random() * 6)]), t + i * 0.4 + (i % 2 ? 0.06 : 0), 0.9, 0.13, 'sine');
    },
    button() {
      const b = el('button', '', music.on ? '🎵 Music on' : '🎵 Music off');
      b.onclick = () => { music.on = !music.on; localStorage.hovrMusic = music.on ? 'on' : 'off'; music.tick(); renderBanner(); };
      return b;
    },
  };

  // ---------- confetti ----------
  let bits = [];
  const BITS = ['#f2c12e', '#4a5bd4', '#ef5b6b', '#2fb57c', '#ef6bc0', '#3bb0ef'];
  function burst(id) {
    const p = id === me.id ? me : others.get(id); if (!p) return;
    const x = p.rx ?? p.x, y = p.ry ?? p.y, near_ = Math.hypot(me.x - x, me.y - y) < 500;
    if (near_) sound('party');
    if (calm) return toast(`🎉 ${p.name} is celebrating`);
    if (!near_) toast(`🎉 ${p.name} is celebrating`);
    for (let i = 0; i < 110; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = 130 + Math.random() * 300;
      bits.push({ x, y: y - 12, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: BITS[i % 6], r: Math.random() * 6, s: 3 + Math.random() * 4, born: performance.now(), life: 1700 + Math.random() * 1100 });
    }
    bits = bits.slice(-900);
  }
  TUNES.party = [[523, 0], [659, 0.08], [784, 0.16], [1047, 0.26]];
  $('confettiBtn').onclick = () => {
    const b = $('confettiBtn'); socket.emit('confetti');
    b.disabled = true; setTimeout(() => (b.disabled = false), 3000);
  };

  // ---------- drawn on top of the office each frame ----------
  let lastT = 0;
  function over(c, t) {
    const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
    if (!Maker.on) for (const o of MAP.layout.objects) if (o.link) {
      const b = boxOf(o), x = b.x + b.w - 4, y = b.y + 6 + (calm ? 0 : Math.sin(t / 420) * 1.5);
      c.fillStyle = '#4a5bd4'; c.beginPath(); c.arc(x, y, 8, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.6; c.stroke();
      c.beginPath(); c.moveTo(x - 2.6, y + 2.6); c.lineTo(x + 2.6, y - 2.6); c.moveTo(x - 1.2, y - 2.8); c.lineTo(x + 2.8, y - 2.8); c.lineTo(x + 2.8, y + 1.2); c.stroke();
    }
    if (bits.length) {
      bits = bits.filter((b) => t - b.born < b.life);
      for (const b of bits) {
        b.vy += 420 * dt; b.vx *= 0.985; b.vy = Math.min(b.vy * 0.985, 120); b.x += b.vx * dt; b.y += b.vy * dt; b.r += dt * 7;
        c.save(); c.globalAlpha = Math.min(1, (b.life - (t - b.born)) / 500); c.translate(b.x, b.y); c.rotate(b.r); c.fillStyle = b.c; c.fillRect(-b.s / 2, -b.s / 4 * Math.abs(Math.cos(b.r)) - 0.5, b.s, b.s * 0.6); c.restore();
      }
    }
    Maker.overlay(c, t);
    weather(c, t);
  }
  const FALL = { winter: { n: 70, v: 26, c: ['#ffffff'] }, spring: { n: 28, v: 24, c: ['#f7b6cb', '#fbd3df'] }, autumn: { n: 26, v: 30, c: ['#d9772f', '#e5a13a', '#b5532b'] }, party: { n: 36, v: 34, c: BITS } };
  function weather(c, t) { // slow drifting snow, petals, leaves or paper
    const f = FALL[Art.theme]; if (!f || calm) return;
    const W = innerWidth, H = innerHeight; c.save(); c.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); c.globalAlpha = 0.75;
    for (let i = 0; i < f.n; i++) {
      const a = (i * 0.618034) % 1, b = (i * 0.754877) % 1, x = a * W + Math.sin(t / 1700 + i) * 26, y = ((b * H + (t / 1000) * f.v * (0.6 + a * 0.8)) % (H + 20)) - 10;
      c.fillStyle = f.c[i % f.c.length];
      if (Art.theme === 'winter') { c.beginPath(); c.arc(x, y, 1.3 + a * 2.2, 0, 7); c.fill(); } else { c.save(); c.translate(x, y); c.rotate(t / 1100 + i); c.beginPath(); c.ellipse(0, 0, 5, Art.theme === 'party' ? 5 : 2.7, 0, 0, 7); c.fill(); c.restore(); }
    }
    c.restore();
  }

  return { start, sync, apply, decorate, over, musicButton: music.button, inLounge: music.here, get office() { return office; } };
})();
