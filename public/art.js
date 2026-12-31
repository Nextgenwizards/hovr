// Draws the office: floors, walls, furniture and desks. Everything is drawn in code, so there are no image files.
// The still parts are painted once into cached squares ("chunks") and reused every frame.
const Art = (() => {
  const T = MAP.T;
  const PAL = ['#5b74d6', '#2f9e8f', '#5f9e5a', '#e5ae35', '#d9694f', '#c65b86', '#8463c2', '#7d8aa6', '#c2a67f'];
  const WOOD = '#c4925c', WOOD_D = '#a87545', DARK = '#2f3450';
  let theme = 'none', desks = {}, decor = {}, night = 0, rev = 0, c; // c is the canvas currently being painted

  // ---------- small helpers ----------
  const tone = (hex, a) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + a)).toString(16).padStart(2, '0')).join('');
  const blend = (a, b, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  const rnd = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  function R(col, x, y, w, h, r = 0) {
    c.fillStyle = col;
    if (!r) return c.fillRect(x, y, w, h);
    c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  }
  function O(col, x, y, rx, ry = rx) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 7); c.fill(); }
  function P(col, ...pts) { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); }
  function L(col, w, ...pts) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  function leaf(col, x, y, a, len, wid) {
    c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = col;
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(wid, -len / 2, 0, -len); c.quadraticCurveTo(-wid, -len / 2, 0, 0); c.fill();
    c.restore();
  }
  const shadow = (x, y, w, h, r = 6) => { R('rgba(45,32,20,.10)', x - 2, y + 2, w + 4, h + 5, r + 2); R('rgba(45,32,20,.13)', x, y + 2, w, h + 2, r); };
  const greens = () => ({ spring: ['#4f9a4a', '#6fbb5f', '#f29bb7'], autumn: ['#b5622b', '#d98a35', '#e5b13c'], winter: ['#3f7f6a', '#6aa893', '#eaf4f4'] }[theme] || ['#3a8a55', '#55aa6c', '#7cc583']);
  // A piece of furniture seen from slightly above: a top and a front side.
  function box(col, x, y, w, top, front, r = 4) {
    R(tone(col, -34), x, y, w, top + front, r);
    R(col, x, y, w, top, r);
    R(tone(col, 16), x + 1, y + 1, w - 2, 2, 1);
  }

  const soft = (hex) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.62 + [214, 205, 196][(i - 1) / 2] * 0.38).toString(16).padStart(2, '0')).join('');

  // ---------- floors ----------
  const F = {
    planks(x0, y0, x1, y1, base, len, dy, jitter) {
      R(base, x0, y0, x1 - x0, y1 - y0);
      for (let r = Math.floor(y0 / dy); r * dy < y1; r++) {
        const off = Math.floor(rnd(r, 3) * len);
        for (let k = Math.floor((x0 - off) / len); k * len + off < x1; k++) {
          const px = k * len + off, v = Math.round((rnd(k, r) - 0.5) * jitter);
          R(tone(base, v), px, r * dy, len, dy);
          R('rgba(70,40,15,.13)', px, r * dy, 1, dy);
          if (rnd(k + 9, r) > 0.6) R('rgba(90,55,20,.07)', px + 14, r * dy + dy / 2 - 1, len * 0.55, 1.5, 1);
        }
        R('rgba(70,40,15,.11)', x0, r * dy, x1 - x0, 1);
      }
    },
    tiles(x0, y0, x1, y1, s, a, b, line) {
      for (let y = Math.floor(y0 / s); y * s < y1; y++) for (let x = Math.floor(x0 / s); x * s < x1; x++) {
        R(tone((x + y) % 2 ? a : b, Math.round((rnd(x, y) - 0.5) * 8)), x * s, y * s, s, s);
        R(line, x * s, y * s, s, 1); R(line, x * s, y * s, 1, s);
      }
    },
    carpet(x0, y0, x1, y1, col) {
      R(col, x0, y0, x1 - x0, y1 - y0);
      for (let y = Math.floor(y0 / 8); y * 8 < y1; y++) for (let x = Math.floor(x0 / 8); x * 8 < x1; x++) {
        const v = rnd(x, y);
        R(v > 0.5 ? 'rgba(255,255,255,.10)' : 'rgba(20,25,60,.05)', x * 8 + v * 5, y * 8 + rnd(y, x) * 5, 2.5, 1.5);
      }
    },
  };
  const FLOOR = {
    oak: (...a) => F.planks(...a, '#e6cda6', 104, 16, 15), walnut: (...a) => F.planks(...a, '#a87a55', 96, 16, 18),
    parquet(x0, y0, x1, y1) {
      for (let y = Math.floor(y0 / 32); y * 32 < y1; y++) for (let x = Math.floor(x0 / 32); x * 32 < x1; x++) for (let i = 0; i < 4; i++) {
        const v = tone('#d0a274', Math.round((rnd(x * 4 + i, y) - 0.5) * 22)), up = (x + y) % 2;
        if (up) { R(v, x * 32 + i * 8, y * 32, 8, 32); R('rgba(70,40,15,.14)', x * 32 + i * 8, y * 32, 1, 32); }
        else { R(v, x * 32, y * 32 + i * 8, 32, 8); R('rgba(70,40,15,.14)', x * 32, y * 32 + i * 8, 32, 1); }
      }
    },
    checker: (...a) => F.tiles(...a, 32, '#fbf3e2', '#e9c79c', 'rgba(120,80,40,.12)'), tile: (...a) => F.tiles(...a, 48, '#e4e7ee', '#dbdfe8', 'rgba(60,70,100,.14)'),
    carpetBlue: (...a) => F.carpet(...a, '#b9cbe6'), carpetGreen: (...a) => F.carpet(...a, '#b9d6c4'),
    carpetPurple: (...a) => F.carpet(...a, '#c9bde2'), carpetGrey: (...a) => F.carpet(...a, '#cdd2dc'),
    grass(x0, y0, x1, y1) {
      R('#a6cf7f', x0, y0, x1 - x0, y1 - y0);
      for (let y = Math.floor(y0 / 16); y * 16 < y1; y++) for (let x = Math.floor(x0 / 16); x * 16 < x1; x++) {
        const v = rnd(x, y), px = x * 16 + v * 10, py = y * 16 + rnd(y, x) * 10;
        L(v > 0.5 ? '#8fbd68' : '#bade96', 1.5, [px, py + 4], [px + 1, py]); L('#8fbd68', 1.5, [px + 3, py + 4], [px + 4, py + 1]);
        if (v > 0.965) { O('#fff', px + 6, py + 6, 2.4); O('#f2c12e', px + 6, py + 6, 1); }
      }
    },
  };
  function paintFloor(style, x, y, w, h, v) {
    const x0 = Math.max(x, v.x), y0 = Math.max(y, v.y), x1 = Math.min(x + w, v.x + v.w), y1 = Math.min(y + h, v.y + v.h);
    if (x0 >= x1 || y0 >= y1) return;
    c.save(); c.beginPath(); c.rect(x0, y0, x1 - x0, y1 - y0); c.clip();
    FLOOR[style](x0, y0, x1, y1); c.restore();
  }

  // ---------- small things (desks, tables, pets). Origin is the middle of the base. ----------
  const D = {
    plant() { const [a, b, h] = greens(); for (const [t, l] of [[-0.9, 11], [0.9, 11], [-0.4, 14], [0.4, 14]]) leaf(a, 0, -6, t, l, 6); leaf(b, 0, -6, 0, 15, 6); O(h, 2, -13, 1.6); P('#d9694f', [-6, -8], [6, -8], [4, 1], [-4, 1]); R('#eb8468', -7, -9, 14, 3, 1); },
    cactus() { R('#4c9a63', -4, -17, 8, 14, 4); R('#4c9a63', -9, -13, 4, 6, 2); R('#4c9a63', -9, -9, 7, 3, 1); R('#66b57b', -2, -15, 1.5, 9); O('#f29bb7', 0, -17, 2.4); P('#f0e6d6', [-6, -5], [6, -5], [4, 2], [-4, 2]); },
    flowers() { for (const [x, y, k] of [[-5, -15, 5], [5, -15, 3], [0, -19, 4]]) { L('#4c9a63', 1.5, [0, -4], [x, y]); for (let i = 0; i < 5; i++) O(PAL[k], x + Math.cos(i * 1.26) * 2.6, y + Math.sin(i * 1.26) * 2.6, 2); O('#fff3c4', x, y, 1.6); } R('#9cc9e0', -4, -7, 8, 9, 3); R('#c4e2ef', -3, -6, 2, 6, 1); },
    photo() { R('#8a5a36', -8, -15, 16, 15, 2); R('#cfe7f5', -6, -13, 12, 11); O('#f2c12e', -2, -6, 3); O('#5b74d6', 3, -5, 3); R('#7cc583', -6, -4, 12, 2); },
    mug() { c.strokeStyle = '#d9694f'; c.lineWidth = 2; c.beginPath(); c.arc(5, -4, 3, -1.5, 1.5); c.stroke(); R('#d9694f', -5, -8, 10, 9, 2); O('#5a3a24', 0, -8, 4, 1.6); },
    lamp() { O(tone(DARK, 20), 0, 0, 6, 2.5); L(DARK, 2, [0, 0], [-4, -9], [3, -16]); P('#f2c12e', [0, -20], [8, -14], [4, -9], [-3, -16]); },
    books() { R('#5b74d6', -9, -3, 18, 4, 1); R('#e5ae35', -7, -7, 15, 4, 1); R('#d9694f', -8, -11, 16, 4, 1); R('#fff', -6, -10, 6, 1); },
    trophy() { R('#7a5230', -5, -3, 10, 4, 1); R('#e5ae35', -1.5, -8, 3, 6); c.strokeStyle = '#e5ae35'; c.lineWidth = 2; c.beginPath(); c.arc(0, -13, 7, 0, 3.15); c.stroke(); P('#f5c945', [-5, -17], [5, -17], [3, -8], [-3, -8]); R('#ffe594', -3, -16, 2, 6); },
    duck() { O('#f5c945', 0, -4, 7, 5); O('#f5c945', 3, -11, 4.5); P('#ef8a3b', [7, -11], [11, -10], [7, -8.5]); O('#222', 4.5, -12, 0.9); O('#e5ae35', -2, -4, 3.5, 2.5); },
    laptop() { P('#c9cedb', [-10, -2], [10, -2], [12, 4], [-12, 4]); R('#454b6b', -10, -15, 20, 13, 2); R('#8fd0ee', -8.5, -13.5, 17, 10); R('#fff', -6, -11, 8, 1.4); R('rgba(255,255,255,.7)', -6, -8, 12, 1.4); },
    papers() { c.save(); c.rotate(-0.15); R('#fff', -8, -9, 11, 14, 1); for (let i = 0; i < 4; i++) R('#b9c0d0', -6, -7 + i * 3, 7, 1); c.rotate(0.35); R('#fdf3c4', -1, -7, 9, 9, 1); c.restore(); },
    cake() { O('#fff', 0, 0, 11, 4); R('#f6d7a8', -8, -9, 16, 9, 2); R('#f29bb7', -8, -11, 16, 5, 2); for (const x of [-4, 0, 4]) { R('#5b74d6', x - 0.6, -16, 1.4, 5); O('#f5c945', x, -17, 1.4, 2); } },
    cat() { O('rgba(45,32,20,.18)', 0, 1, 12, 4); c.strokeStyle = '#e8964a'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.arc(-9, -3, 6, 0.6, 3.6); c.stroke(); O('#f0a55c', 0, -5, 10, 7); O('#f0a55c', 7, -11, 6.5); P('#e8964a', [2, -14], [4, -20], [7, -16]); P('#e8964a', [8, -16], [12, -20], [13, -13]); O('#fff', 8, -9, 3, 2); O('#222', 5.5, -12, 1); O('#222', 10, -12, 1); L('#d98238', 1.5, [-4, -11], [-4, -7]); L('#d98238', 1.5, [0, -11], [0, -8]); },
    dog() { O('rgba(45,32,20,.18)', 0, 2, 14, 4.5); L('#8a5a36', 4, [-11, -6], [-15, -12]); O('#a8703f', -1, -5, 12, 8); O('#a8703f', 8, -13, 7.5); O('#75482a', 2.5, -12, 3, 6); O('#75482a', 14, -12, 3, 6); O('#f3dcc0', 8, -10, 4.5, 3.5); O('#222', 8, -12, 1.8, 1.3); O('#222', 5.5, -15, 1); O('#222', 11, -15, 1); R('#d9434b', 3, -7, 10, 2.5, 1); },
    bigplant() { const [a, b] = greens(); for (const [t, l] of [[-1.2, 20], [1.2, 20], [-0.7, 27], [0.7, 27], [-0.25, 32], [0.3, 31]]) leaf(t > 0 ? b : a, 0, -10, t, l, 10); P('#e9e2d6', [-10, -13], [10, -13], [7, 3], [-7, 3]); R('#fff', -11, -14, 22, 4, 2); },
    beanbag() { bean(PAL[1]); }, floorlamp() { lamp(); },
    guitar() { c.save(); c.rotate(0.25); R('#7a5230', -2, -36, 4, 22, 1); R(DARK, -3, -40, 6, 6, 1); O('#d98a35', 0, -5, 9, 8); O('#d98a35', 0, -14, 7, 6); O('#5a3a24', 0, -9, 3); L('#f3e6cc', 0.8, [0, -34], [0, -2]); c.restore(); },
    gift() { R('#d9434b', -10, -14, 20, 17, 2); R('#eb6169', -11, -16, 22, 5, 2); R('#f5c945', -2, -16, 4, 19); O('#f5c945', -4, -19, 4, 2.6); O('#f5c945', 4, -19, 4, 2.6); },
  };
  function bean(col) { O('rgba(45,32,20,.2)', 0, 3, 16, 10); O(tone(col, -22), 0, 0, 16, 13); O(col, 0, -3, 15, 11); O(tone(col, 22), -3, -6, 8, 5); }
  function lamp() { O(DARK, 0, 6, 8, 3.5); R(DARK, -1.5, -26, 3, 32); P('#f7dc93', [-8, -40], [8, -40], [12, -24], [-12, -24]); P('#fff0c2', [-5, -40], [0, -40], [-1, -24], [-8, -24]); }

  // ---------- furniture. Origin is the top-left of its tiles; w and h in px. ----------
  const seat = (w, h, col) => { // sofa-like seat with its back at the top
    shadow(1, 0, w - 2, h - 2, 9); R(tone(col, -30), 1, -4, w - 2, h + 1, 9); R(tone(col, -8), 1, -4, w - 2, 13, 7);
    const n = Math.max(1, Math.round(w / 34)), cw = (w - 16) / n;
    for (let i = 0; i < n; i++) { R(tone(col, 14), 8 + i * cw, 7, cw - 1, h - 13, 5); R(tone(col, 28), 10 + i * cw, 9, cw - 5, 4, 2); }
    R(col, 0, 1, 9, h - 5, 5); R(col, w - 9, 1, 9, h - 5, 5);
  };
  const pot = (w, col) => { shadow(w / 2 - 10, 14, 20, 14, 8); P(tone(col, -14), [w / 2 - 10, 12], [w / 2 + 10, 12], [w / 2 + 7, 30], [w / 2 - 7, 30]); R(col, w / 2 - 11, 10, 22, 5, 2); };
  const cab = (w, up, col) => { shadow(1, 4, w - 2, 26); box(col, 1, -up, w - 2, 12, 18 + up, 3); };
  const A = {
    chair(w, h, col) { shadow(6, 6, 20, 20, 8); R(tone(col, -36), 5, 3, 22, 24, 8); R(col, 6, 8, 20, 18, 7); R(tone(col, 20), 9, 11, 14, 9, 5); R(tone(col, -20), 5, 2, 22, 8, 4); },
    stool(w, h, col) { O('rgba(45,32,20,.18)', 16, 20, 11, 9); O(WOOD_D, 16, 18, 10, 9); O(col, 16, 15, 10, 9); O(tone(col, 24), 14, 13, 5, 4); },
    armchair: seat, loveseat: seat, sofa: seat,
    beanbag(w, h, col) { c.translate(16, 17); bean(col); },
    bench(w) { shadow(2, 6, w - 4, 20); box(WOOD, 2, 6, w - 4, 16, 5); L('rgba(70,40,15,.25)', 1, [6, 11], [w - 6, 11]); L('rgba(70,40,15,.25)', 1, [6, 16], [w - 6, 16]); },
    table(w, h) { shadow(3, 3, w - 6, h - 4, 12); box(WOOD, 3, 1, w - 6, h - 10, 8, 12); c.save(); c.beginPath(); c.roundRect(4, 3, w - 8, h - 14, 11); c.clip(); for (let y = 12; y < h - 10; y += 13) R('rgba(100,60,25,.13)', 0, y, w, 1.2); P('rgba(255,255,255,.10)', [w * 0.2, 0], [w * 0.4, 0], [w * 0.4 - h * 0.5, h], [w * 0.2 - h * 0.5, h]); c.restore(); },
    roundtable(w) { O('rgba(45,32,20,.17)', w / 2, 38, 29, 25); O(tone(WOOD, -34), w / 2, 34, 28, 25); O(WOOD, w / 2, 29, 28, 25); O(tone(WOOD, 12), w / 2, 28, 24, 21); O(WOOD, w / 2, 29, 23, 20); },
    coffeetable(w, h) { shadow(4, 5, w - 8, h - 8, 10); box('#8f6442', 4, 4, w - 8, h - 14, 6, 9); R('rgba(200,228,240,.55)', 10, 8, w - 20, Math.max(6, h - 23), 5); },
    desk(w) { shadow(1, 2, w - 2, 28, 5); box(WOOD, 1, -2, w - 2, 23, 9); monitor(w / 2, 6); R('#e8eaf1', w / 2 - 13, 11, 26, 6, 2); c.translate(14, 14); D.mug(); c.translate(w - 28, 2); D.books(); },
    podium() { shadow(4, 6, 24, 22); box('#8f6442', 4, -12, 24, 10, 30); R('#fff', 9, -10, 14, 6, 1); O('#f2c12e', 16, 12, 5); L(DARK, 1.5, [16, -8], [20, -18]); O(DARK, 20, -19, 2.4); },
    rug(w, h, col) { col = soft(col); R('rgba(45,32,20,.10)', 3, 5, w - 6, h - 6, 10); R(tone(col, -12), 3, 3, w - 6, h - 6, 10); R(tone(col, 56), 8, 8, w - 16, h - 16, 7); R(tone(col, 6), 11, 11, w - 22, h - 22, 6); c.strokeStyle = tone(col, 34); c.lineWidth = 1.5; c.beginPath(); c.roundRect(20, 20, w - 40, h - 40, 4); c.stroke(); for (let y = 36; y < h - 28; y += 28) for (let x = 36 + ((y - 36) / 28 % 2) * 14; x < w - 28; x += 28) P(tone(col, 24), [x, y - 5], [x + 5, y], [x, y + 5], [x - 5, y]); },
    stripes(w, h, col) { col = soft(col); R('rgba(45,32,20,.10)', 3, 5, w - 6, h - 6, 6); c.save(); c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 6); c.clip(); R('#f6ecd9', 0, 0, w, h); for (let x = 8; x < w; x += 28) { R(tone(col, 26), x, 0, 12, h); R(PAL[3], x + 17, 0, 3, h); } c.restore(); for (let y = 6; y < h - 4; y += 5) { R('#f6ecd9', 0, y, 4, 2); R('#f6ecd9', w - 4, y, 4, 2); } },
    roundrug(w, h, col) { col = soft(col); const x = w / 2, y = h / 2; O('rgba(45,32,20,.10)', x, y + 2, x - 3, y - 3); O(tone(col, -6), x, y, x - 3, y - 3); O(tone(col, 62), x, y, x - 10, y - 10); O(tone(col, 16), x, y, x - 14, y - 14); O(tone(col, 40), x, y, (x - 14) * 0.62, (y - 14) * 0.62); O(tone(col, 16), x, y, (x - 14) * 0.55, (y - 14) * 0.55); },
    carpet(w, h, col) { c.save(); c.beginPath(); c.roundRect(2, 2, w - 4, h - 4, 14); c.clip(); const m = c.getTransform(), v = clipBox(w, h, m); F.carpet(v[0], v[1], v[2], v[3], tone(col, 58)); c.restore(); c.strokeStyle = tone(col, 30); c.lineWidth = 3; c.beginPath(); c.roundRect(8, 8, w - 16, h - 16, 10); c.stroke(); },
    stage(w, h) { shadow(0, 2, w, h, 6); R('#7a5230', 0, 0, w, h, 6); c.save(); c.beginPath(); c.roundRect(0, 0, w, h - 10, 5); c.clip(); for (let x = 0; x < w; x += 20) { R(tone('#c08d5a', Math.round((rnd(x, 5) - 0.5) * 18)), x, 0, 20, h); R('rgba(70,40,15,.18)', x, 0, 1, h); } c.restore(); for (let x = 14; x < w - 6; x += 28) { O('rgba(255,225,130,.35)', x, h - 5, 6, 5); O('#ffe594', x, h - 5, 2.5); } },
    doormat(w, h) { R('rgba(45,32,20,.12)', 2, 4, w - 4, h - 4, 14); R('#4a5bd4', 2, 2, w - 4, h - 4, 14); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.beginPath(); c.roundRect(8, 8, w - 16, h - 16, 9); c.stroke(); hovr(w / 2, h / 2 + 11, 34, '#fff'); },
    plant() { pot(32, '#d9694f'); const [a, b, k] = greens(); for (const [t, l] of [[-1.3, 17], [1.3, 17], [-0.8, 23], [0.8, 23], [-0.35, 27]]) leaf(a, 16, 13, t, l, 11); for (const [t, l] of [[-0.55, 19], [0.5, 24], [0.05, 26]]) leaf(b, 16, 13, t, l, 9); if (theme === 'spring' || theme === 'winter') for (const [x, y] of [[8, -4], [22, -8], [17, 0]]) O(k, x, y, 2.4); },
    palm() { pot(32, '#efe6d8'); const [a, b] = greens(); c.strokeStyle = '#9c7148'; c.lineWidth = 4; c.beginPath(); c.moveTo(16, 12); c.quadraticCurveTo(13, -4, 17, -18); c.stroke(); for (const t of [-2, -1.35, -0.7, 0, 0.7, 1.35, 2]) leaf(Math.abs(t) > 1 ? a : b, 17, -17, t, 23, 7); },
    snakeplant() { pot(32, '#5b74d6'); for (const [x, t, l] of [[11, -0.25, 26], [21, 0.25, 25], [16, 0, 32], [13, -0.1, 20], [19, 0.12, 20]]) { leaf('#d8d27a', x, 12, t, l + 1, 8); leaf(greens()[0], x, 12, t, l, 5); } },
    cactuspot() { pot(32, '#efe6d8'); c.translate(16, 14); c.scale(1.45, 1.45); R('#4c9a63', -4.5, -18, 9, 17, 4.5); R('#4c9a63', 4, -12, 6, 3.5, 1.5); R('#4c9a63', 7, -16, 3.5, 7, 1.7); R('#6fbd83', -2, -16, 1.4, 12); O('#f29bb7', 0, -18, 2.6); },
    planter(w) { shadow(1, 8, w - 2, 22); const [a, b, k] = greens(); for (let x = 10; x < w - 6; x += 9) { leaf(a, x, 12, -0.5, 18, 7); leaf(b, x + 3, 12, 0.45, 20 + rnd(x, 1) * 7, 7); leaf(k, x, 12, 0, 13, 5); } box(WOOD, 1, 9, w - 2, 5, 16); },
    tree(w) { O('rgba(45,32,20,.15)', w / 2, 50, 26, 12); P('#d8cfc0', [w / 2 - 16, 38], [w / 2 + 16, 38], [w / 2 + 12, 60], [w / 2 - 12, 60]); R('#efe8db', w / 2 - 18, 35, 36, 6, 3); R('#8a5f3c', w / 2 - 3, 8, 6, 28); const [a, b, k] = greens(); for (const [x, y, r] of [[-15, 4, 16], [15, 4, 16], [0, -14, 20], [0, 8, 17]]) O(a, w / 2 + x, y, r); for (const [x, y, r] of [[-15, -3, 11], [11, -6, 12], [-2, -20, 12]]) O(b, w / 2 + x, y, r); for (const [x, y] of [[-18, 0], [-6, -24], [8, -14], [16, 2], [-3, 2]]) O(k, w / 2 + x, y, 2.8); },
    counter(w) { cab(w, 4, '#efe9df'); R('#8a93a8', 1, -4, w - 2, 12, 3); R('#a9b1c4', 2, -3, w - 4, 2, 1); for (let x = 32; x < w; x += 32) R('rgba(60,50,40,.2)', x, 9, 1, 20); for (let x = 16; x < w; x += 32) R('#8a93a8', x - 4, 13, 8, 2, 1); },
    sink(w) { A.counter(w); R('#6b7389', w / 2 - 14, -2, 28, 8, 3); R('#cfd6e4', w / 2 - 12, -1, 24, 6, 2); L('#d5dae6', 2.5, [w / 2, -2], [w / 2, -12], [w / 2 + 6, -12], [w / 2 + 6, -8]); },
    coffee() { A.counter(32); R('#c9434b', 5, -25, 22, 25, 3); R('#e0636a', 6, -24, 20, 4, 2); R('#22263a', 8, -17, 16, 12, 2); R('#fff', 13, -10, 6, 5, 1); L('#7a4a2a', 1.5, [16, -15], [16, -11]); O('#8ff0b0', 23, -21, 1.5); },
    fridge() { cab(32, 30, '#dfe5ee'); R('#fff', 3, -28, 26, 8, 2); R('rgba(60,70,100,.22)', 2, -2, 28, 1.5); R('#8a93a8', 5, -14, 2.5, 9, 1); R('#8a93a8', 5, 3, 2.5, 11, 1); R('#f2c12e', 15, -12, 6, 6, 1); R('#5b74d6', 22, -9, 5, 5, 1); },
    vending() { cab(32, 32, '#4a5bd4'); R('#1f2545', 4, -17, 17, 34, 2); for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) R(PAL[(x * 2 + y * 3) % 7], 6 + x * 5, -14 + y * 8, 3.5, 5, 1); R('#8ff0b0', 23, -14, 5, 4, 1); R('#aab6f5', 23, -7, 5, 8, 1); R('#1f2545', 5, 21, 20, 5, 1); },
    cooler() { cab(32, 2, '#eef1f6'); O('#5fb3e0', 16, -4, 9, 4); R('#8fd0ee', 7, -20, 18, 17, 5); R('#c9ebf8', 9, -18, 3, 12, 1.5); R('#d9434b', 9, 14, 4, 3, 1); R('#4a5bd4', 18, 14, 4, 3, 1); },
    bookshelf(w, h, col) { cab(w, 28, '#8f6442'); R('#5c3d26', 4, -16, w - 8, 43, 1); for (let r = 0; r < 3; r++) { let x = 6; const y = -2 + r * 14; while (x < w - 9) { const v = rnd(x + col.length + PAL.indexOf(col) * 9, r), bw = 3 + v * 3, bh = 8 + rnd(r, x) * 3; if (v < 0.9) R(v < 0.35 ? col : PAL[Math.floor(v * 9)], x, y - bh, bw, bh, 0.6); else { O('#7cc583', x + 3, y - 6, 4); R('#efe6d8', x + 1, y - 4, 5, 4); x += 4; } x += bw + 0.8; } R('#a87545', 4, y, w - 8, 2.5); } },
    cabinet(w) { cab(w, 6, WOOD); R('rgba(70,40,15,.3)', w / 2, 8, 1, 20); R(DARK, w / 2 - 7, 14, 3, 5, 1); R(DARK, w / 2 + 5, 14, 3, 5, 1); c.translate(14, 0); D.plant(); c.translate(w - 30, 1); D.books(); },
    printer() { cab(32, 0, '#b6bdcd'); R('#eef0f5', 4, -13, 24, 17, 4); R('#454b6b', 7, -9, 18, 4, 1); R('#fff', 9, 1, 14, 9, 1); R('#8ff0b0', 22, -4, 3, 2); },
    lamp() { c.translate(16, 20); lamp(); },
    streetlamp() {
      c.translate(16, 20); O('rgba(45,32,20,.2)', 1, 7, 13, 5); O(DARK, 0, 5, 9, 4); R(tone(DARK, 22), -5, -3, 10, 8, 2); R(DARK, -2, -40, 4, 42); R(tone(DARK, 45), -1.2, -40, 1.2, 38);
      L(DARK, 2, [-7, -34], [7, -34]); P('#e6ebee', [-8, -58], [8, -58], [5.5, -40], [-5.5, -40]); P('#fafcfc', [-5, -58], [0, -58], [-0.5, -40], [-4, -40]);
      L(DARK, 1.2, [-8, -58], [-5.5, -40]); L(DARK, 1.2, [8, -58], [5.5, -40]); R(DARK, -7, -41, 14, 3, 1); P(DARK, [-11, -57], [11, -57], [4, -64], [-4, -64]); O('#f2c12e', 0, -65, 2);
    },
    divider(w, h, col) { shadow(0, 14, w, 12, 3); box(tone(col, 30), 0, -8, w, 6, 32, 3); for (let x = 32; x < w; x += 32) R('rgba(40,30,60,.18)', x, -2, 1.5, 32); },
    whiteboard(w) { frame(w, '#c3c9d6', '#fcfdff'); L('#4a5bd4', 1.5, [12, 17], [30, 17]); L('#4a5bd4', 1.5, [12, 22], [24, 22]); c.strokeStyle = '#d9434b'; c.lineWidth = 1.5; c.strokeRect(38, 15, 14, 9); L('#2f9e8f', 1.5, [52, 20], [62, 20]); O('#e5ae35', 69, 20, 5, 4); R('#ffe98a', 78, 14, 8, 7); R('#f9b8cd', 78, 23, 8, 6); },
    tv(w) { R('#14172a', 4, 8, w - 8, 26, 3); const g = c.createLinearGradient(0, 8, w, 34); g.addColorStop(0, '#4a5bd4'); g.addColorStop(1, '#2f9e8f'); c.fillStyle = g; c.fillRect(7, 11, w - 14, 20); [8, 13, 10, 16].forEach((v, i) => R('rgba(255,255,255,.75)', w / 2 - 30 + i * 9, 29 - v, 6, v)); L('rgba(255,255,255,.85)', 1.6, [w / 2 + 10, 25], [w / 2 + 18, 18], [w / 2 + 24, 21], [w / 2 + 32, 14]); },
    window(w) { R('#fff', 3, 4, w - 6, 31, 2); const g = c.createLinearGradient(0, 6, 0, 33); const sky = (day, dusk, dark) => (night < 0.5 ? blend(day, dusk, night * 2) : blend(dusk, dark, night * 2 - 1)); g.addColorStop(0, sky(theme === 'winter' ? '#a9c3dd' : '#8fcdf2', '#8d86c9', '#1a2358')); g.addColorStop(1, sky('#e3f4fb', '#ffb98a', '#44549a')); c.fillStyle = g; c.fillRect(6, 7, w - 12, 25); c.save(); c.globalAlpha = 1 - night; O('rgba(255,255,255,.9)', w * 0.3, 16, 9, 4); O('rgba(255,255,255,.9)', w * 0.37, 14, 6, 4); c.globalAlpha = Math.max(0, night * 2 - 1); O('#fff6d0', w * 0.22, 15, 5); O(blend('#8d86c9', '#1a2358', Math.max(0, night * 2 - 1)), w * 0.22 + 2.6, 13.6, 4.2); for (const [x, y] of [[0.42, 12], [0.52, 19], [0.6, 11], [0.78, 14], [0.86, 19]]) O('#fff', w * x, y, 1); c.restore(); P(blend(theme === 'winter' ? '#f3f8fb' : greens()[1], '#26315f', night * 0.75), [w * 0.45, 31], [w * 0.6, 24], [w * 0.75, 27], [w - 8, 22], [w - 7, 31]); R('#fff', 6, 30, w - 12, 5); for (const k of [1 / 3, 2 / 3]) R('#fff', w * k - 1, 5, 2.5, 28); R('#dcd5c8', 1, 34, w - 2, 3, 1); },
    art(w, h, col) { R('#6b472c', 3, 9, 26, 24, 2); R('#fbf4e6', 5, 11, 22, 20); O(tone(col, 30), 20, 18, 4); P(col, [5, 31], [13, 18], [21, 31]); P(tone(col, -30), [14, 31], [21, 23], [27, 31]); },
    board(w) { frame(w, WOOD_D, '#d9b384'); R('#fff', 10, 14, 10, 8); R('#ffe98a', 24, 13, 8, 8); R('#a9d8f0', 36, 15, 11, 7); R('#f9b8cd', 14, 24, 8, 6); R('#c4e8b9', 30, 24, 12, 6); for (const [x, y] of [[15, 14], [28, 13], [41, 15]]) O('#d9434b', x, y, 1.3); },
    clock() { O('rgba(45,32,20,.2)', 16, 22, 10); O(DARK, 16, 20, 10.5); O('#fff', 16, 20, 8.5); L(DARK, 1.6, [16, 20], [16, 14]); L(DARK, 1.6, [16, 20], [20, 22]); },
    menu(w) { frame(w, '#8a5f3c', '#2e3b38'); L('#f6ecd9', 1.6, [14, 15], [34, 15]); for (let i = 0; i < 3; i++) { L('rgba(255,255,255,.6)', 1.1, [11, 20 + i * 4], [32, 20 + i * 4]); L('#f2c12e', 1.1, [40, 20 + i * 4], [46, 20 + i * 4]); } c.save(); c.translate(48, 17); c.scale(0.6, 0.6); D.mug(); c.restore(); },
    neon(w) { c.save(); c.shadowColor = '#f2c12e'; c.shadowBlur = 22; hovr(w / 2, 30, 27, '#4a5bd4'); c.restore(); },
    pingpong(w, h) { shadow(2, 2, w - 4, h - 2, 4); box('#2b7fa8', 2, 1, w - 4, h - 10, 8, 3); c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(6, 5, w - 12, h - 18); R('rgba(255,255,255,.6)', 6, h / 2 - 5, w - 12, 1.5); R('#fff', w / 2 - 1.5, -4, 3, h - 2); O('#d9434b', 24, 18, 6); R(WOOD, 27, 21, 8, 3, 1); O('#fff', 50, 34, 2.5); O('#22263a', w - 26, 36, 6); R(WOOD, w - 40, 38, 9, 3, 1); },
    foosball(w, h) { shadow(4, 4, w - 8, h - 6, 5); box(WOOD_D, 4, 2, w - 8, h - 12, 9, 5); R('#5fb06a', 10, 8, w - 20, h - 24, 2); R('rgba(255,255,255,.6)', w / 2 - 0.7, 8, 1.4, h - 24); for (let i = 0; i < 5; i++) { const x = 18 + i * 15; L('#d5dae6', 2, [x, -2], [x, h - 7]); for (const y of [16, 30]) O(i % 2 ? '#d9434b' : '#4a5bd4', x, y, 3.4); } O('#fff', w / 2 + 5, 24, 2); },
    arcade(w, h, col) { cab(32, 32, col); R(tone(col, 40), 3, -30, 26, 7, 2); R('#14172a', 4, -19, 24, 19, 2); R('#33407f', 6, -17, 20, 15); O('#f2c12e', 11, -8, 3); O('#ef5b6b', 21, -12, 2.5); R('#8ff0b0', 15, -8, 2, 2); R(tone(col, -48), 3, 3, 26, 8, 2); O('#d9434b', 9, 5, 2.4); O('#f2c12e', 18, 7, 1.8); O('#8ff0b0', 23, 7, 1.8); R('#14172a', 11, 17, 10, 8, 1); },
    piano(w) { cab(w, 18, '#5a3a28'); R('#452b1d', 2, -5, w - 4, 6); R('#fff', 4, 5, w - 8, 9, 1); for (let x = 8; x < w - 6; x += 5) { R('#c5c9d4', x, 5, 0.8, 9); if (x % 3) R('#22263a', x - 1.2, 5, 2.4, 5); } R('#fff', w / 2 - 8, -12, 16, 9, 1); R('#9aa1b3', w / 2 - 6, -9, 12, 1); R('#9aa1b3', w / 2 - 6, -6, 9, 1); },
    fireplace(w) { shadow(2, 4, w - 4, 26); box('#b0705a', 2, -20, w - 4, 6, 50, 3); for (let y = -10; y < 28; y += 7) for (let x = 5 + (y % 2 ? 6 : 0); x < w - 16; x += 14) R('rgba(255,225,205,.18)', x, y, 12, 5, 1); R('#f3ebde', 0, -24, w, 8, 2); R('#241a1a', 26, -4, w - 52, 32, 8); O('rgba(255,170,70,.28)', w / 2, 24, 34, 18); leaf('#ef6b3b', w / 2 - 6, 26, -0.25, 20, 13); leaf('#ef6b3b', w / 2 + 7, 26, 0.25, 18, 12); leaf('#f7b23b', w / 2, 26, 0, 22, 12); leaf('#ffe594', w / 2, 26, 0, 12, 7); L('#7a5230', 4, [w / 2 - 12, 26], [w / 2 + 12, 26]); c.translate(14, -21); c.scale(0.8, 0.8); D.photo(); c.translate(w * 0.86, 0); D.cactus(); },
    aquarium(w) { cab(w, 0, '#8f6442'); R('#d5eef7', 3, -18, w - 6, 26, 3); R('#5fb8dc', 5, -14, w - 10, 20, 2); R('#e8d29c', 5, 3, w - 10, 4); for (const [x, y, k] of [[18, -7, 4], [36, -2, 3], [47, -9, 5]]) { O(PAL[k], x, y, 4, 2.6); P(PAL[k], [x - 3, y], [x - 8, y - 3], [x - 8, y + 3]); } leaf('#3a8a55', 12, 5, 0.1, 14, 5); leaf('#55aa6c', 52, 5, -0.1, 12, 5); O('rgba(255,255,255,.7)', 27, -9, 1.3); O('rgba(255,255,255,.7)', 29, -5, 1); },
  };
  for (const k of ['laptop', 'mug', 'flowers', 'papers', 'books', 'cake', 'trophy']) A[k] = () => { c.translate(16, 20); D[k](); };
  for (const k of ['cat', 'dog']) A[k] = () => { c.translate(15, 24); D[k](); };
  function frame(w, edge, fill) { R('rgba(45,32,20,.18)', 4, 10, w - 8, 25, 2); R(edge, 4, 8, w - 8, 25, 2); R(fill, 6.5, 10.5, w - 13, 20, 1); }
  function monitor(x, y) { R('#454b6b', x - 3, y - 4, 6, 7); R('#5b6285', x - 9, y + 2, 18, 3, 1.5); R('#22263a', x - 20, y - 24, 40, 22, 3); R('#3f7fd6', x - 18, y - 22, 36, 18, 1); R('#8fc4f5', x - 16, y - 20, 13, 10, 1); R('rgba(255,255,255,.75)', x, y - 19, 14, 1.6); R('rgba(255,255,255,.5)', x, y - 15, 10, 1.6); R('rgba(255,255,255,.5)', x - 16, y - 8, 28, 1.6); }
  // The word "hovr" with the logo's yellow ball as its o.
  function hovr(x, y, size, col) {
    c.font = `800 ${size}px system-ui, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = col;
    const a = c.measureText('h').width, r = size * 0.29, b = c.measureText('vr').width, x0 = x - (a + r * 2 + b) / 2;
    c.fillText('h', x0, y); c.fillText('vr', x0 + a + r * 2, y);
    O('#f2c12e', x0 + a + r, y - r * 1.05, r * 0.95);
    for (const s of [-1, 1]) { O('#fff', x0 + a + r + s * r * 0.36, y - r * 1.2, r * 0.27); O('#1d2030', x0 + a + r + s * r * 0.36 + 0.6, y - r * 1.2, r * 0.13); }
  }
  // Which part of a large carpet the current chunk shows, so we don't paint speckles nobody sees.
  function clipBox(w, h, m) {
    const x0 = -m.e / m.a, y0 = -m.f / m.d;
    return [Math.max(0, x0), Math.max(0, y0), Math.min(w, x0 + c.canvas.width / m.a), Math.min(h, y0 + c.canvas.height / m.d)];
  }

  function drawObject(cc, o) {
    c = cc; const k = MAP.CATALOG[o.t], w = ((k.size && o.w) || k.w) * T, h = ((k.size && o.h) || k.h) * T, s = MAP.sizeOf(o);
    c.save(); c.translate(o.x * T, o.y * T);
    if (o.r) { c.translate(s.w * T / 2, s.h * T / 2); c.rotate(o.r * Math.PI / 2); c.translate(-w / 2, -h / 2); }
    A[o.t](w, h, PAL[o.c ?? 0]); c.restore();
  }

  // ---------- personal desks ----------
  function drawPodFloor(d, own) {
    const x = d.x * T, y = d.y * T, col = own ? own.color : '#9aa3b8';
    R(col + (own ? '40' : '26'), x + 5, y + 6, 182, 112, 12);
    c.strokeStyle = col + (own ? 'aa' : '66'); c.lineWidth = 2; c.beginPath(); c.roundRect(x + 9, y + 10, 174, 104, 9); c.stroke();
  }
  function drawPod(d, own) {
    const x = d.x * T, y = d.y * T, items = (own && decor[own.email]) || {};
    c.save(); c.translate(x + 32, y);
    shadow(1, 3, 126, 27, 6); box('#d3a26c', 1, -2, 126, 23, 9, 5);
    if (own) R(own.color, 5, 23, 118, 3, 1.5);
    monitor(64, 5); R('#eef0f6', 48, 10, 30, 7, 2); R('#c5cad8', 50, 12, 26, 1); R('#c5cad8', 50, 14, 26, 1); O('#eef0f6', 85, 14, 3, 4);
    c.restore();
    c.save(); c.translate(x + 112, y + 66); c.rotate(Math.PI); A.chair(32, 32, own ? own.color : '#7d8aa6'); c.restore(); // seat faces the desk
    for (const [slot, ax, ay] of [['left', 48, 14], ['right', 144, 14], ['floorLeft', 34, 76], ['floorRight', 158, 76]]) {
      if (items[slot]) { c.save(); c.translate(x + ax, y + ay); D[items[slot]](); c.restore(); }
      else if (!own && slot === 'left') { c.save(); c.translate(x + ax, y + ay); D.plant(); c.restore(); }
    }
    podName(d, own);
  }
  function podName(d, own) {
    const x = d.x * T, y = d.y * T, label = own ? `${own.locked ? '🔒 ' : ''}${own.name}'s desk` : 'Free desk';
    c.font = '600 11px system-ui'; c.textAlign = 'center'; const w = Math.min(150, c.measureText(label).width + 16);
    R(own ? own.color : 'rgba(255,255,255,.65)', x + 96 - w / 2, y + 93, w, 17, 8.5);
    c.fillStyle = own ? (light(own.color) ? '#1d2030' : '#fff') : '#6b7389'; c.fillText(label, x + 96, y + 105.5, w - 10);
  }
  const light = (hex) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11 > 150;

  // ---------- walls ----------
  const CAP = '#4a5072', FACE = '#efe6d8';
  const wall = (x, y) => MAP.walls[y] && MAP.walls[y][x] === 1;
  // Walls are thinner than their tile, so pull a face in where it meets a corner.
  const ends = (x, y) => { const k = wall(x, y - 1) || wall(x, y + 1) ? 10 : 0; return [wall(x - 1, y) ? 0 : k, wall(x + 1, y) ? 0 : k]; };
  function wallFace(x, y) { // the side of a wall you see from below it
    const px = x * T, py = y * T, room = MAP.rooms[MAP.roomAt(px + 16, py + T + 16)], col = room ? room.wall : FACE;
    const [l, r] = ends(x, y);
    R(col, px + l, py + 12, T - l - r, 27); R('rgba(40,30,60,.10)', px + l, py + 12, T - l - r, 4); R(tone(col, -34), px + l, py + 35, T - l - r, 4); R('rgba(255,255,255,.35)', px + l, py + 34, T - l - r, 1);
  }
  const hasFace = (x, y) => y < MAP.ROWS - 1 && wall(x, y) && (wall(x - 1, y) || wall(x + 1, y));
  function wallCap(x, y) {
    const px = x * T, py = y * T, l = wall(x - 1, y), r = wall(x + 1, y), u = wall(x, y - 1), d = wall(x, y + 1), side = l || r;
    if (side) { const a = l || !(u || d) ? 0 : 10, b = r || !(u || d) ? 0 : 10; R(CAP, px + a, py + 1, T - a - b, 12); R('#626992', px + a, py + 1, T - a - b, 2.5); }
    if (u || d) { const a = u ? 0 : 1, b = d ? T + 1 : 13; R(CAP, px + 10, py + a, 12, b - a); R('#626992', px + 10, py + a, 2.5, b - a); }
  }
  function garland(x, y) { // string lights along the walls
    const cols = { winter: ['#ef5b6b', '#f5c945', '#5fb06a', '#5b8def'], spring: ['#f29bb7', '#fff', '#f5c945'], autumn: ['#e5702e', '#f2a93b'], party: ['#ef5bc0', '#f5c945', '#3bb0ef', '#8be06b'] }[theme];
    if (!cols) return;
    const px = x * T, py = y * T; c.strokeStyle = '#3d5a45'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(px, py + 13); c.quadraticCurveTo(px + 16, py + 23, px + 32, py + 13); c.stroke();
    [[5, 16], [16, 19], [27, 16]].forEach(([a, b], i) => { const k = cols[(x * 3 + i) % cols.length]; O(k + '44', px + a, py + b + 2, 5); O(k, px + a, py + b + 2, 2.4, 3); });
  }

  // ---------- painting one area ----------
  let hidden = null; // object being dragged in the map maker
  function paint(cc, v) {
    c = cc; const lay = MAP.layout;
    const sees = (x, y, w, h) => x < v.x + v.w && x + w > v.x && y < v.y + v.h && y + h > v.y;
    const seesO = (o) => { const s = MAP.sizeOf(o); return sees(o.x * T - 48, o.y * T - 64, s.w * T + 96, s.h * T + 112); };
    paintFloor(lay.floors.open, 0, 0, MAP.width, MAP.height, v);
    MAP.rooms.forEach((r, i) => paintFloor(lay.floors.rooms[i], r.x * T + 16, r.y * T + 8, (r.w - 1) * T, (r.h - 1) * T, v));
    const objs = lay.objects.filter((o) => o !== hidden && seesO(o)), kind = (o) => MAP.CATALOG[o.t].layer;
    for (const o of objs) if (kind(o) === 'floor') drawObject(c, o);
    for (const o of objs) if (o.t === 'window' && night < 1) { // daylight on the floor
      const x = o.x * T, y = o.y * T + 39, w = MAP.sizeOf(o).w * T, g = c.createLinearGradient(0, y, 0, y + 90);
      g.addColorStop(0, `rgba(255,250,215,${0.42 * (1 - night)})`); g.addColorStop(1, 'rgba(255,250,215,0)'); P(g, [x + 6, y], [x + w - 6, y], [x + w + 26, y + 90], [x + 38, y + 90]);
    }
    lay.pods.forEach((d, i) => { if (d && d !== hidden && sees(d.x * T, d.y * T - 24, 192, 160)) drawPodFloor(d, desks[i]); });

    const x0 = Math.max(0, Math.floor(v.x / T) - 1), x1 = Math.min(MAP.COLS - 1, Math.floor((v.x + v.w) / T) + 1), y0 = Math.max(0, Math.floor(v.y / T) - 2), y1 = Math.min(MAP.ROWS - 1, Math.floor((v.y + v.h) / T) + 1);
    const each = (f) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (wall(x, y)) f(x, y); };
    each((x, y) => { // soft shade at the foot of walls
      if (hasFace(x, y)) { const g = c.createLinearGradient(0, y * T + 39, 0, y * T + 55); g.addColorStop(0, 'rgba(45,30,40,.22)'); g.addColorStop(1, 'rgba(45,30,40,0)'); c.fillStyle = g; const [l, r] = ends(x, y); c.fillRect(x * T + l, y * T + 39, T - l - r, 16); }
      if (wall(x, y + 1) || wall(x, y - 1)) R('rgba(45,30,40,.10)', x * T + 22, y * T, 6, T);
    });
    R('#1d2030', 0, 0, 12, MAP.height); R('#1d2030', MAP.width - 12, 0, 12, MAP.height); R('#1d2030', 0, MAP.height - 24, MAP.width, 24); // outside the building
    each((x, y) => { if (hasFace(x, y)) wallFace(x, y); });
    each(wallCap);
    each((x, y) => { if (hasFace(x, y) && wall(x - 1, y) && wall(x + 1, y)) garland(x, y); });
    for (const o of objs) if (kind(o) === 'wall') drawObject(c, o);

    const rest = objs.filter((o) => !kind(o)).map((o) => ({ y: o.y + MAP.sizeOf(o).h, f: () => drawObject(c, o) }));
    lay.pods.forEach((d, i) => { if (d && d !== hidden && sees(d.x * T, d.y * T - 24, 192, 160)) rest.push({ y: d.y + 1, f: () => drawPod(d, desks[i]) }); });
    rest.sort((a, b) => a.y - b.y).forEach((r) => r.f());
    for (const o of objs) if (kind(o) === 'top') drawObject(c, o);
  }

  // ---------- cached squares ----------
  const S = 256, LEVELS = [1, 1.5, 2, 3], cache = new Map();
  let level = 0, stamp = 0; // stamp goes up when the light changes; older squares are then redone one per frame
  function drawFloorplan(ctx, cx, cy, vw, vh, scale) {
    const want = LEVELS.find((l) => l >= scale - 0.01) || 3;
    if (want !== level) { cache.clear(); level = want; }
    let redo = 1;
    for (let j = Math.max(0, Math.floor(cy / S)); j * S < Math.min(MAP.height, cy + vh); j++) for (let i = Math.max(0, Math.floor(cx / S)); i * S < Math.min(MAP.width, cx + vw); i++) {
      const key = `${i},${j}`; let cv = cache.get(key);
      if (!cv || (cv.stamp !== stamp && redo-- > 0)) { // one spare pixel on each side hides the seams
        cache.delete(key); cv = document.createElement('canvas'); cv.stamp = stamp; cv.width = cv.height = Math.ceil((S + 2) * level);
        const x = cv.getContext('2d'); x.setTransform(level, 0, 0, level, (1 - i * S) * level, (1 - j * S) * level);
        paint(x, { x: i * S - 1, y: j * S - 1, w: S + 2, h: S + 2 });
        if (night) { Light.lay(x); c = x; MAP.layout.pods.forEach((d, n) => { if (d && d !== hidden) podName(d, desks[n]); }); } // desk names again on top, so they stay readable
        if (cache.size > 60) cache.delete(cache.keys().next().value);
      } else cache.delete(key);
      cache.set(key, cv);
      ctx.drawImage(cv, i * S - 1, j * S - 1, cv.width / level, cv.height / level);
    }
  }
  // Repaint everything, or only around a tile rectangle.
  function dirty(r) {
    if (!r) return cache.clear();
    for (const k of [...cache.keys()]) {
      const [i, j] = k.split(',').map(Number);
      if (i * S < (r.x + r.w + 2) * T && (i + 1) * S > (r.x - 2) * T && j * S < (r.y + r.h + 3) * T && (j + 1) * S > (r.y - 2) * T) cache.delete(k);
    }
  }

  // Tall things someone is standing behind get drawn again on top of them.
  function inFront(people) {
    const out = [];
    for (const o of MAP.layout.objects) {
      const k = MAP.CATALOG[o.t]; if (!k.tall || o === hidden) continue;
      const x = o.x * T, y = o.y * T, w = MAP.sizeOf(o).w * T;
      if (people.some((p) => p.y < y + 4 && p.y > y - k.tall - 14 && p.x > x - 16 && p.x < x + w + 16)) out.push({ y: y + 5, obj: o });
    }
    return out;
  }

  function drawSigns(ctx, locks) {
    ctx.font = '700 12px system-ui'; ctx.textAlign = 'left';
    MAP.rooms.forEach((r, i) => {
      const d = r.door, wy = (d.side === 'top' ? r.y : r.y + r.h - 1) * T, text = (locks[i] ? '🔒 ' : '') + r.name, w = ctx.measureText(text).width + 18, x = (d.at + d.len) * T + 8;
      ctx.fillStyle = 'rgba(29,32,48,.92)'; ctx.beginPath(); ctx.roundRect(x, wy + 14, w, 20, 6); ctx.fill();
      ctx.fillStyle = '#f2c12e'; ctx.fillRect(x, wy + 18, 3, 12); ctx.fillStyle = '#fff'; ctx.fillText(text, x + 9, wy + 28.5);
    });
  }

  return {
    PAL, LEVELS, drawObject, drawFloorplan, drawSigns, inFront, dirty, tone,
    drawPodPreview(cc, d, own) { c = cc; drawPodFloor(d, own); drawPod(d, own); },
    drawDecor(cc, k) { c = cc; D[k](); },
    drawFloorSample(cc, style, w, h) { c = cc; paintFloor(style, 0, 0, w, h, { x: 0, y: 0, w, h }); },
    hide(o) { hidden = o; },
    set(p) { if (p.theme) theme = p.theme; if (p.desks) desks = p.desks; if (p.decor) decor = p.decor; rev++; cache.clear(); },
    setNight(n) { if (Math.abs(n - night) > 0.1) cache.clear(); if (n !== night) stamp++; night = n; },
    get theme() { return theme; }, get desks() { return desks; }, get decor() { return decor; }, get rev() { return rev; },
  };
})();
