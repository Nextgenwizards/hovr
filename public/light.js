// Day and night. The office follows each person's own clock: bright by day, a little darker at night, with lamps coming on one by one.
// Lights are painted into two small pictures of the whole map (only when something changes), then baked into the floor's cached squares, so night costs nothing extra per frame.
const Light = (() => {
  const T = MAP.T, Q = 4; // light pictures are a quarter of the map's size; stretching them keeps the glow soft
  const EVENING = [17.5, 20], MORNING = [6, 7.5]; // hours when it slowly gets dark, and light again
  const DUSK = [246, 205, 188], NIGHT = [156, 163, 211]; // what the floor's colours are multiplied by (255 = unchanged)
  const WARM = [255, 186, 104];
  const layer = () => { const cv = document.createElement('canvas'); cv.width = MAP.width / Q; cv.height = MAP.height / Q; return cv; };
  const shade = layer(), glow = layer(), sprites = new Map();
  let key = '', checked = -1e9, clock = 0, now = 0;

  // ?hour=21 in the address shows that time of day, to preview it.
  const asked = parseFloat(new URLSearchParams(location.search).get('hour'));
  const ease = (a, b, v) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
  function hour() { if (asked >= 0 && asked < 24) return asked; const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }
  // 0 is full day, 1 is full night.
  const darkness = (h) => (h < 12 ? 1 - ease(...MORNING, h) : ease(...EVENING, h));

  // Everything that shines: x, y (px), reach, strength, colour, and where its own halo sits.
  function sources() {
    const out = [], add = (x, y, r, a, col = WARM, halo) => out.push({ x, y, r, a, col, halo });
    for (const r of MAP.rooms) add((r.x + r.w / 2) * T, (r.y + r.h / 2) * T, Math.max(r.w, r.h) * 20, 0.42); // rooms always have a soft ceiling light
    for (const o of MAP.layout.objects) {
      const x = (o.x + MAP.sizeOf(o).w / 2) * T, y = o.y * T;
      if (o.t === 'streetlamp') add(x, y + 14, 185, 1, WARM, { y: y - 32, r: 34 });
      else if (o.t === 'lamp') add(x, y + 10, 140, 0.9, WARM, { y: y - 10, r: 34 });
      else if (o.t === 'fireplace') add(x, y + 40, 170, 1, [255, 140, 62], { y: y + 14, r: 44 });
      else if (o.t === 'neon') add(x, y + 42, 120, 0.65, [150, 150, 255], { y: y + 20, r: 52 });
      else if (o.t === 'tv') add(x, y + 40, 85, 0.45, [110, 160, 255]);
      else if (o.t === 'aquarium') add(x, y, 80, 0.6, [90, 190, 235], { y: y - 5, r: 30 });
      else if (o.t === 'arcade' || o.t === 'vending') add(x, y + 14, 70, 0.55, [140, 150, 255]);
      else if (o.t === 'window') add(x, y + 60, 80, 0.22, [140, 170, 255]); // moonlight
    }
    MAP.layout.pods.forEach((d, i) => {
      const own = d && Art.desks[i]; if (!own) return;
      const x = d.x * T, y = d.y * T, items = Art.decor[own.email] || {};
      add(x + 96, y + 30, 80, 0.4, [150, 185, 255]); // the monitor
      if (items.left === 'lamp') add(x + 51, y + 16, 80, 0.75, WARM, { y: y + 3, r: 20 });
      if (items.right === 'lamp') add(x + 147, y + 16, 80, 0.75, WARM, { y: y + 3, r: 20 });
      if (items.floorLeft === 'floorlamp') add(x + 34, y + 70, 125, 0.85, WARM, { y: y + 44, r: 32 });
      if (items.floorRight === 'floorlamp') add(x + 158, y + 70, 125, 0.85, WARM, { y: y + 44, r: 32 });
    });
    return out;
  }

  const inside = MAP.rooms.map((r) => [r.x * T + 16, r.y * T + 8, (r.w - 1) * T, (r.h - 1) * T]);
  // Walls stop light: a room's lights stay in the room, and the open floor's stay out of the rooms.
  function clipTo(c, room) {
    c.beginPath();
    if (room >= 0) c.rect(...inside[room]);
    else { c.rect(0, 0, MAP.width, MAP.height); for (const b of inside) c.rect(...b); }
    c.clip('evenodd');
  }
  function blob(c, x, y, r, [red, green, blue], a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r), at = (k) => `rgba(${red},${green},${blue},${a * k})`;
    g.addColorStop(0, at(1)); g.addColorStop(0.3, at(0.72)); g.addColorStop(0.65, at(0.22)); g.addColorStop(1, at(0));
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function rebuild(n) {
    const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
    const air = n < 0.5 ? mix([255, 255, 255], DUSK, n * 2) : mix(DUSK, NIGHT, n * 2 - 1);
    const s = shade.getContext('2d'), g = glow.getContext('2d');
    for (const c of [s, g]) { c.setTransform(1 / Q, 0, 0, 1 / Q, 0, 0); c.globalCompositeOperation = 'source-over'; }
    s.fillStyle = `rgb(${air})`; s.fillRect(0, 0, MAP.width, MAP.height);
    g.fillStyle = '#000'; g.fillRect(0, 0, MAP.width, MAP.height);
    g.globalCompositeOperation = 'lighter';
    for (const l of sources()) {
      const turn = 0.2 + ((l.x * 7 + l.y * 13) % 97) / 97 * 0.35, k = ease(turn, turn + 0.08, n) * l.a; // each lamp comes on at its own moment
      if (!k) continue;
      const room = MAP.roomAt(l.x, Math.max(l.y, 40));
      for (const c of [s, g]) { c.save(); clipTo(c, room); }
      blob(s, l.x, l.y, l.r, mix(l.col, [255, 255, 255], 0.6), k * 0.95); // lit floor gets its daytime colours back, slightly tinted
      blob(g, l.x, l.y, l.r * 0.8, l.col, k * 0.09);
      s.restore(); g.restore();
      if (l.halo) { blob(g, l.x, l.halo.y, l.halo.r, l.col, k * 0.6); blob(s, l.x, l.halo.y, l.halo.r * 0.5, [255, 222, 150], k); }
    }
    sprites.clear();
  }

  // Call once per frame before drawing the floor. The map maker always shows daylight, so colours are easy to judge.
  function tick(t) {
    if (t - checked > 5000) { checked = t; clock = Math.round(darkness(hour()) * 50) / 50; }
    const n = Maker.on ? 0 : clock, k = `${n}|${Art.rev}`;
    if (k === key) return;
    key = k; now = n;
    if (n) rebuild(n);
    Art.setNight(n);
  }

  // Lays the darkness and the glow over whatever is on this canvas (in map coordinates).
  function lay(c) {
    if (!now) return;
    c.save();
    c.globalCompositeOperation = 'multiply'; c.drawImage(shade, 0, 0, MAP.width, MAP.height);
    c.globalCompositeOperation = 'screen'; c.drawImage(glow, 0, 0, MAP.width, MAP.height);
    c.restore();
  }

  // Tall furniture that is drawn again in front of someone needs the same light as the floor behind it.
  function object(c, o, scale) {
    if (!now) return Art.drawObject(c, o);
    const s = MAP.sizeOf(o), x = o.x * T - 48, y = o.y * T - 64, w = s.w * T + 96, h = s.h * T + 112;
    let sp = sprites.get(o);
    if (!sp || sp.scale !== scale) {
      const make = () => { const cv = document.createElement('canvas'); cv.width = Math.ceil(w * scale); cv.height = Math.ceil(h * scale); const k = cv.getContext('2d'); k.setTransform(scale, 0, 0, scale, -x * scale, -y * scale); return [cv, k]; };
      const [plain, a] = make(), [cv, b] = make();
      Art.drawObject(a, o); b.drawImage(plain, x, y, plain.width / scale, plain.height / scale); lay(b);
      b.globalCompositeOperation = 'destination-in'; b.drawImage(plain, x, y, plain.width / scale, plain.height / scale);
      sprites.set(o, sp = { cv, scale });
    }
    c.drawImage(sp.cv, x, y, sp.cv.width / scale, sp.cv.height / scale);
  }

  return { tick, lay, object, darkness };
})();
