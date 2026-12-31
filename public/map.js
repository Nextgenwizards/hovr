// Shared map: used by the server (room lookup, checking saved layouts) and the browser (drawing, collisions).
// Rooms and walls are fixed. Everything else (floors, desks, objects, theme) is a "layout" that admins
// edit in the map maker; the server keeps the saved one and MAP.load() puts it in place.
(function (root) {
  const T = 32, COLS = 72, ROWS = 48;
  // Rooms: wall rectangle in tiles, door gap on one side (absolute tile index along that wall).
  const rooms = [
    { name: 'Meeting Room', x: 0, y: 0, w: 20, h: 14, door: { side: 'bottom', at: 8, len: 3 }, floor: 'carpetPurple', wall: '#d9d0ec' },
    { name: 'Huddle Room', x: 19, y: 0, w: 12, h: 12, door: { side: 'bottom', at: 23, len: 3 }, floor: 'carpetBlue', wall: '#cddcf0' },
    { name: 'Cafe', x: 40, y: 0, w: 13, h: 12, door: { side: 'bottom', at: 45, len: 3 }, floor: 'checker', wall: '#f3dcae' },
    { name: 'Lounge', x: 52, y: 0, w: 20, h: 14, door: { side: 'bottom', at: 60, len: 3 }, floor: 'parquet', wall: '#e9c3a9' },
    { name: 'Focus Room A', x: 0, y: 36, w: 11, h: 12, door: { side: 'top', at: 4, len: 3 }, floor: 'carpetGreen', wall: '#cbe3d4' },
    { name: 'Focus Room B', x: 10, y: 36, w: 11, h: 12, door: { side: 'top', at: 14, len: 3 }, floor: 'carpetGreen', wall: '#cbe3d4' },
    { name: 'Town Hall', x: 24, y: 34, w: 24, h: 14, door: { side: 'top', at: 34, len: 4 }, floor: 'walnut', wall: '#e6d8c3' },
    { name: 'Focus Room C', x: 51, y: 36, w: 11, h: 12, door: { side: 'top', at: 55, len: 3 }, floor: 'carpetGreen', wall: '#cbe3d4' },
    { name: 'Focus Room D', x: 61, y: 36, w: 11, h: 12, door: { side: 'top', at: 65, len: 3 }, floor: 'carpetGreen', wall: '#cbe3d4' },
  ];
  const FLOORS = ['oak', 'walnut', 'parquet', 'checker', 'tile', 'carpetBlue', 'carpetGreen', 'carpetPurple', 'carpetGrey', 'grass'];
  const THEMES = ['none', 'winter', 'spring', 'autumn', 'party'];

  // Object catalog. w/h in tiles; solid blocks walking; layer: 'floor' lies flat, 'wall' hangs on a wall,
  // 'top' sits on tables; rot: can turn; color: has a color choice; size: can be stretched; tall: px drawn above its tile.
  const C = {}, add = (group, items) => { for (const [k, v] of Object.entries(items)) C[k] = { w: 1, h: 1, group, ...v }; };
  add('Seating', {
    chair: { name: 'Chair', rot: 1, color: 1 }, stool: { name: 'Stool', color: 1 }, armchair: { name: 'Armchair', rot: 1, color: 1 },
    loveseat: { name: 'Small sofa', w: 2, rot: 1, color: 1 }, sofa: { name: 'Sofa', w: 3, rot: 1, color: 1 },
    beanbag: { name: 'Beanbag', color: 1 }, bench: { name: 'Bench', w: 4, rot: 1 },
  });
  add('Tables', {
    table: { name: 'Table', w: 4, h: 2, solid: 1, size: 1 }, roundtable: { name: 'Round table', w: 2, h: 2, solid: 1 },
    coffeetable: { name: 'Coffee table', w: 2, solid: 1, size: 1 }, desk: { name: 'Work desk', w: 3, solid: 1, tall: 18 },
    podium: { name: 'Podium', solid: 1, tall: 14 },
  });
  add('Rugs and stage', {
    rug: { name: 'Rug', w: 5, h: 3, layer: 'floor', color: 1, size: 1 }, stripes: { name: 'Striped rug', w: 5, h: 3, layer: 'floor', color: 1, size: 1 },
    roundrug: { name: 'Round rug', w: 4, h: 4, layer: 'floor', color: 1, size: 1 }, carpet: { name: 'Carpet area', w: 6, h: 5, layer: 'floor', color: 1, size: 1 },
    stage: { name: 'Stage', w: 8, h: 3, layer: 'floor', size: 1 }, doormat: { name: 'Hovr mat', w: 6, h: 2, layer: 'floor' },
  });
  add('Plants', {
    plant: { name: 'Leafy plant', solid: 1, tall: 22 }, palm: { name: 'Palm', solid: 1, tall: 40 }, snakeplant: { name: 'Snake plant', solid: 1, tall: 22 },
    cactuspot: { name: 'Cactus', solid: 1, tall: 14 }, planter: { name: 'Planter box', w: 3, solid: 1, tall: 14 }, tree: { name: 'Indoor tree', w: 2, h: 2, solid: 1, tall: 40 },
  });
  add('Kitchen', {
    counter: { name: 'Counter', w: 2, solid: 1, tall: 6 }, sink: { name: 'Sink', w: 2, solid: 1, tall: 14 }, coffee: { name: 'Coffee machine', solid: 1, tall: 26 },
    fridge: { name: 'Fridge', solid: 1, tall: 32 }, vending: { name: 'Vending machine', solid: 1, tall: 34 }, cooler: { name: 'Water cooler', solid: 1, tall: 24 },
  });
  add('Office', {
    bookshelf: { name: 'Bookshelf', w: 2, solid: 1, tall: 30, color: 1 }, cabinet: { name: 'Cabinet', w: 2, solid: 1, tall: 8 }, printer: { name: 'Printer', solid: 1, tall: 14 },
    lamp: { name: 'Floor lamp', solid: 1, tall: 30 }, streetlamp: { name: 'Street lamp', solid: 1, tall: 46 }, divider: { name: 'Divider', w: 3, solid: 1, tall: 12, color: 1 },
  });
  add('On the wall', {
    whiteboard: { name: 'Whiteboard', w: 3, layer: 'wall' }, tv: { name: 'TV screen', w: 3, layer: 'wall' }, window: { name: 'Window', w: 3, layer: 'wall' },
    art: { name: 'Painting', layer: 'wall', color: 1 }, board: { name: 'Notice board', w: 2, layer: 'wall' }, clock: { name: 'Clock', layer: 'wall' },
    menu: { name: 'Cafe menu', w: 2, layer: 'wall' }, neon: { name: 'Neon hovr sign', w: 3, layer: 'wall' },
  });
  add('Fun', {
    pingpong: { name: 'Ping-pong', w: 4, h: 2, solid: 1 }, foosball: { name: 'Foosball', w: 3, h: 2, solid: 1 }, arcade: { name: 'Arcade game', solid: 1, tall: 34, color: 1 },
    piano: { name: 'Piano', w: 2, solid: 1, tall: 20 }, fireplace: { name: 'Fireplace', w: 3, solid: 1, tall: 26 }, aquarium: { name: 'Aquarium', w: 2, solid: 1, tall: 20 },
    cat: { name: 'Cat' }, dog: { name: 'Dog' },
  });
  add('On tables', {
    laptop: { name: 'Laptop', layer: 'top' }, mug: { name: 'Mug', layer: 'top' }, flowers: { name: 'Flowers', layer: 'top' }, papers: { name: 'Papers', layer: 'top' },
    books: { name: 'Books', layer: 'top' }, cake: { name: 'Cake', layer: 'top' }, trophy: { name: 'Trophy', layer: 'top' },
  });

  // What people can put around their own desk. Two spots on the desk, two on the floor.
  const DECOR = {
    desk: ['plant', 'cactus', 'flowers', 'photo', 'mug', 'lamp', 'books', 'trophy', 'duck'],
    floor: ['cat', 'dog', 'bigplant', 'beanbag', 'floorlamp', 'guitar', 'gift'],
  };
  const DECOR_SLOTS = { left: 'desk', right: 'desk', floorLeft: 'floor', floorRight: 'floor' };

  // ---------- the office as it ships ----------
  function defaultLayout() {
    const o = [], put = (t, x, y, extra) => o.push({ t, x, y, ...extra });
    const many = (t, list, extra) => { for (const [x, y] of list) put(t, x, y, extra); };
    // Personal desks: 6 columns x 4 rows. Their order matters: people's claims are stored by number.
    const pods = [];
    for (const y of [15, 19, 23, 27]) for (const x of [14, 21, 28, 35, 42, 49]) pods.push({ x, y });
    put('carpet', 13, 14, { w: 43, h: 17, c: 7 });
    put('doormat', 33, 31);

    // Meeting Room
    put('rug', 3, 2, { w: 14, h: 8, c: 6 }); put('table', 5, 4, { w: 10, h: 4 });
    many('chair', [[6, 3], [8, 3], [11, 3], [13, 3]], { c: 0 }); many('chair', [[6, 8], [8, 8], [11, 8], [13, 8]], { c: 0, r: 2 });
    many('chair', [[4, 5], [4, 6]], { c: 0, r: 3 }); many('chair', [[15, 5], [15, 6]], { c: 0, r: 1 });
    put('tv', 8, 0); put('whiteboard', 4, 0); put('window', 12, 0); put('clock', 16, 0);
    many('laptop', [[6, 4], [13, 4]]); put('papers', 11, 4); put('flowers', 9, 5); many('mug', [[8, 6], [12, 6]]);
    many('plant', [[1, 1], [18, 12]]); put('palm', 18, 1); put('snakeplant', 1, 12); put('cabinet', 13, 12); put('cabinet', 15, 12);

    // Huddle Room
    put('roundrug', 21, 2, { w: 8, h: 7, c: 0 }); put('roundtable', 24, 5);
    put('armchair', 24, 3, { c: 3 }); put('armchair', 25, 3, { c: 3 }); put('armchair', 24, 7, { c: 1, r: 2 }); put('armchair', 25, 7, { c: 1, r: 2 });
    put('armchair', 22, 5, { c: 4, r: 3 }); put('armchair', 27, 5, { c: 4, r: 1 });
    put('whiteboard', 21, 0); put('window', 25, 0); put('art', 29, 0, { c: 4 }); put('laptop', 24.5, 5);
    put('plant', 20, 1); put('bookshelf', 28, 1, { c: 1 }); put('lamp', 20, 10); put('snakeplant', 29, 10);

    // Welcome corner between Huddle and Cafe
    put('neon', 34, 0); put('window', 31, 0); put('window', 37, 0);
    put('stripes', 32, 3, { w: 7, h: 5, c: 1 }); put('sofa', 34, 3, { c: 1 }); put('sofa', 34, 7, { c: 1, r: 2 }); put('coffeetable', 34, 5, { w: 3 });
    put('armchair', 32, 5, { c: 3, r: 3 }); put('armchair', 38, 5, { c: 3, r: 1 }); put('flowers', 35, 5); put('books', 34, 5);
    many('palm', [[31, 1], [39, 1]]); put('planter', 34, 11);

    // Cafe
    put('fridge', 41, 1); put('counter', 42, 1); put('coffee', 44, 1); put('sink', 45, 1); put('counter', 47, 1); put('vending', 51, 1);
    put('menu', 42, 0); put('window', 45, 0); put('clock', 49, 0); put('cake', 47.5, 0.5); put('mug', 42.5, 0.5);
    for (const [x, y, c] of [[42, 4, 4], [48, 4, 3], [42, 8, 1], [48, 8, 4]]) {
      put('roundtable', x, y); put('stool', x - 1, y, { c }); put('stool', x + 2, y, { c }); put('stool', x, y + 2, { c });
    }
    many('flowers', [[42.5, 4], [48.5, 8]]); many('mug', [[48.5, 4], [42.5, 8]]); put('plant', 51, 10); put('cactuspot', 41, 10);

    // Lounge
    put('rug', 55, 2, { w: 9, h: 8, c: 4 }); put('sofa', 56, 3, { c: 0 }); put('sofa', 60, 3, { c: 0 });
    put('sofa', 56, 8, { c: 2, r: 2 }); put('sofa', 60, 8, { c: 2, r: 2 }); put('coffeetable', 58, 5, { w: 3, h: 2 });
    put('armchair', 55, 5, { c: 3, r: 3 }); put('armchair', 63, 5, { c: 3, r: 1 }); put('books', 58, 5); put('mug', 60, 5); put('flowers', 59, 5);
    put('window', 54, 0); put('window', 60, 0); put('art', 58, 0, { c: 1 }); put('tv', 68, 0);
    put('fireplace', 65, 1); put('aquarium', 69, 10); put('bookshelf', 69, 12, { c: 3 }); put('piano', 53, 12); put('palm', 53, 1); put('lamp', 64, 2);
    put('roundrug', 65, 5, { w: 5, h: 5, c: 3 }); put('beanbag', 66, 6, { c: 4 }); put('beanbag', 68, 6, { c: 1 }); put('beanbag', 67, 8, { c: 6 }); put('cat', 67, 4);
    put('plant', 56, 12); put('plant', 67, 12);

    // Focus rooms
    [[0, 0], [10, 1], [51, 2], [61, 6]].forEach(([bx, c], i) => {
      put('rug', bx + 2, 40, { w: 7, h: 5, c }); put('desk', bx + 4, 41); put('chair', bx + 5, 42, { c, r: 2 });
      put('bookshelf', bx + 1, 37, { c: i }); put('lamp', bx + 2, 41); put(i % 2 ? 'snakeplant' : 'plant', bx + 9, 38);
      put('armchair', bx + 9, 45, { c: 3, r: 1 }); put('cactuspot', bx + 1, 46);
    });

    // Town Hall
    put('rug', 34, 35, { w: 4, h: 7, c: 4 }); put('stage', 28, 42, { w: 16, h: 4 }); put('podium', 35, 43);
    for (const y of [37, 39, 41]) { put('bench', 29, y); put('bench', 39, y); }
    put('tv', 29, 34); put('tv', 42, 34); many('palm', [[25, 35], [46, 35]]); many('plant', [[27, 45], [44, 45]]); many('lamp', [[25, 46], [46, 46]]);
    put('board', 26, 34);

    // Library corner (left)
    put('bookshelf', 1, 14, { c: 0 }); put('bookshelf', 3, 14, { c: 2 }); put('bookshelf', 5, 14, { c: 4 });
    put('rug', 2, 17, { w: 8, h: 6, c: 2 }); put('sofa', 4, 18, { c: 8 }); put('coffeetable', 4, 20, { w: 3 }); put('armchair', 3, 21, { c: 3, r: 3 }); put('armchair', 8, 21, { c: 3, r: 1 });
    put('books', 5, 20); put('lamp', 2, 18); put('dog', 6, 22); put('tree', 1, 25); put('roundrug', 2, 26, { w: 7, h: 6, c: 1 }); put('planter', 4, 25); put('loveseat', 4, 27, { c: 3 }); put('beanbag', 7, 28, { c: 4 });
    put('tree', 9, 31); put('coffeetable', 4, 29); many('plant', [[1, 34], [11, 15], [11, 28]]); put('beanbag', 2, 29, { c: 0 });

    // Games corner (right)
    put('arcade', 66, 14, { c: 6 }); put('arcade', 67, 14, { c: 1 }); put('arcade', 68, 14, { c: 5 }); put('vending', 70, 14); put('neon', 55, 13);
    put('stripes', 60, 17, { w: 8, h: 5, c: 0 }); put('pingpong', 62, 18); put('roundrug', 60, 24, { w: 7, h: 6, c: 3 }); put('foosball', 62, 26);
    put('beanbag', 58, 25, { c: 4 }); put('beanbag', 58, 27, { c: 1 }); put('stool', 68, 19, { c: 3 }); many('plant', [[70, 34], [57, 16]]);
    put('tree', 68, 29); put('snakeplant', 57, 30); put('bench', 61, 32);

    // Corridors
    put('cooler', 31, 11); put('printer', 21, 35); put('cabinet', 22, 35); put('cooler', 48, 35); put('vending', 50, 35);
    put('tree', 21, 44); put('tree', 49, 44); put('loveseat', 22, 40, { c: 2, r: 0 }); put('loveseat', 49, 40, { c: 6 });
    return addStreetLamps({ floors: { open: 'oak', rooms: rooms.map((r) => r.floor) }, theme: 'none', pods, objects: o });
  }

  // Street lamps along the walkways. Maps saved before these existed get them once, wherever there is free space;
  // the lit mark is saved with the map, so lamps an admin moves or deletes stay that way.
  const LAMPS = [[20, 13], [27, 13], [40, 13], [47, 13], [12, 19], [12, 25], [57, 19], [57, 25], [27, 18], [41, 18], [27, 26], [41, 26], [13, 32], [22, 32], [30, 32], [42, 32], [50, 32], [59, 34]];
  function addStreetLamps(layout) {
    if (layout.lit) return layout;
    const free = (o) => canPlace(layout, o) && !layout.objects.some((b) => { const s = sizeOf(b); return C[b.t].layer !== 'floor' && o.x < b.x + s.w && b.x < o.x + 1 && o.y < b.y + s.h && b.y < o.y + 1; });
    for (const [x, y] of LAMPS) for (const dx of [0, 1, -1, 2, -2]) {
      const o = { t: 'streetlamp', x: x + dx, y };
      if (!free(o)) continue;
      layout.objects.push(o);
      if (!problems(layout).length) break;
      layout.objects.pop();
    }
    layout.lit = 1;
    return layout;
  }

  // Walls never change.
  const walls = [];
  for (let y = 0; y < ROWS; y++) {
    walls.push([]);
    for (let x = 0; x < COLS; x++) walls[y].push(x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 ? 1 : 0);
  }
  for (const r of rooms) {
    for (let x = r.x; x < r.x + r.w; x++) { walls[r.y][x] = 1; walls[r.y + r.h - 1][x] = 1; }
    for (let y = r.y; y < r.y + r.h; y++) { walls[y][r.x] = 1; walls[y][r.x + r.w - 1] = 1; }
    const d = r.door, wy = d.side === 'top' ? r.y : r.y + r.h - 1;
    for (let i = 0; i < d.len; i++) walls[wy][d.at + i] = 0;
  }

  // Tiles an object covers, with stretching and turning applied.
  function sizeOf(o) {
    const c = C[o.t], w = (c.size && o.w) || c.w, h = (c.size && o.h) || c.h;
    return o.r % 2 ? { w: h, h: w } : { w, h };
  }
  function buildGrid(layout) {
    const g = walls.map((row) => row.slice());
    const fill = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (g[j] && g[j][i] === 0) g[j][i] = 2; };
    for (const d of layout.pods) if (d) fill(d.x + 1, d.y, 4, 1);
    for (const o of layout.objects) if (C[o.t].solid) { const s = sizeOf(o); fill(o.x, o.y, s.w, s.h); }
    return g;
  }

  // Cleans up a layout that came over the network. Returns null if it isn't one.
  function clean(raw) {
    if (!raw || !Array.isArray(raw.pods) || !Array.isArray(raw.objects) || raw.objects.length > 900 || raw.pods.length > 60) return null;
    const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
    const f = raw.floors || {}, fr = Array.isArray(f.rooms) ? f.rooms : [];
    const out = {
      floors: { open: FLOORS.includes(f.open) ? f.open : 'oak', rooms: rooms.map((r, i) => (FLOORS.includes(fr[i]) ? fr[i] : r.floor)) },
      theme: THEMES.includes(raw.theme) ? raw.theme : 'none', pods: [], objects: [],
    };
    if (raw.lit) out.lit = 1;
    for (const d of raw.pods) {
      if (d === null) { out.pods.push(null); continue; }
      if (!d || !int(d.x, 1, COLS - 7) || !int(d.y, 1, ROWS - 5)) return null;
      out.pods.push({ x: d.x, y: d.y });
    }
    for (const o of raw.objects) {
      if (!o || typeof o.t !== 'string' || !Object.prototype.hasOwnProperty.call(C, o.t)) return null;
      const c = C[o.t], n = { t: o.t, x: o.x, y: o.y };
      if (c.rot && int(o.r, 1, 3)) n.r = o.r;
      if (c.color && int(o.c, 0, 8)) n.c = o.c;
      if (c.size) { if (int(o.w, 1, 50)) n.w = o.w; if (int(o.h, 1, 40)) n.h = o.h; }
      const s = sizeOf(n);
      const k = c.layer === 'top' ? 2 : 1; // things on tables sit on half tiles, so they can be centred
      if (!int(n.x * k, 0, (COLS - s.w) * k) || !int(n.y * k, 0, (ROWS - s.h) * k)) return null;
      const link = cleanLink(o.link);
      if (link) { n.link = link; const l = String(o.label || '').trim().slice(0, 40); if (l) n.label = l; }
      out.objects.push(n);
    }
    return out;
  }
  function cleanLink(v) {
    if (typeof v !== 'string' || !v.trim() || v.length > 500) return '';
    try { const u = new URL(v.trim()); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch (e) { return ''; }
  }

  // Can this object (or desk, with t 'pod') go here? Used while dragging in the map maker.
  function canPlace(layout, o) {
    const pod = o.t === 'pod', c = pod ? {} : C[o.t], s = pod ? { w: 6, h: 4 } : sizeOf(o);
    if (o.x < 0 || o.y < 0 || o.x + s.w > COLS || o.y + s.h > ROWS) return false;
    for (let y = c.layer === 'top' ? Math.ceil(o.y) : o.y; y < o.y + s.h; y++) for (let x = Math.floor(o.x); x < o.x + s.w; x++) {
      if (c.layer === 'wall' ? walls[y][x] !== 1 : walls[y][x] === 1) return false;
    }
    if (c.layer === 'floor' || c.layer === 'top') return true;
    const hit = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
    for (const d of layout.pods) if (d) {
      if (pod && hit(o.x, o.y, 6, 4, d.x, d.y, 6, 4)) return false;
      if (!pod && c.solid && hit(o.x, o.y, s.w, s.h, d.x + 1, d.y, 4, 2)) return false;
    }
    for (const b of layout.objects) {
      const bc = C[b.t], bs = sizeOf(b);
      if (c.layer === 'wall') { if (bc.layer === 'wall' && hit(o.x, o.y, s.w, s.h, b.x, b.y, bs.w, bs.h)) return false; continue; }
      if (bc.solid && (pod ? hit(o.x + 1, o.y, 4, 2, b.x, b.y, bs.w, bs.h) : hit(o.x, o.y, s.w, s.h, b.x, b.y, bs.w, bs.h))) return false;
    }
    return true;
  }

  // Problems that would trap people: a blocked entrance, room or desk.
  function problems(layout) {
    const g = buildGrid(layout), sx = MAP.spawn.x / T, sy = MAP.spawn.y / T, out = [];
    for (let y = sy - 1; y <= sy + 1; y++) for (let x = sx - 4; x <= sx + 4; x++) if (g[y][x]) return ['Keep the entrance clear: people arrive on the area just above Town Hall'];
    const seen = g.map((r) => r.map(() => false)), q = [[sx, sy]]; seen[sy][sx] = true;
    for (let i = 0; i < q.length; i++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = q[i][0] + dx, y = q[i][1] + dy;
      if (g[y] && g[y][x] === 0 && !seen[y][x]) { seen[y][x] = true; q.push([x, y]); }
    }
    for (const r of rooms) {
      let ok = false;
      for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) if (seen[y][x]) ok = true;
      if (!ok) out.push(`Nobody can get into the ${r.name}: something blocks its door`);
    }
    layout.pods.forEach((d) => { if (d && !seen[d.y + 2][d.x + 3]) out.push('One of the desks can\'t be reached'); });
    return out;
  }

  // Index of the room containing a pixel position, or -1 for the open floor.
  function roomAt(px, py) {
    const tx = Math.floor(px / T), ty = Math.floor(py / T);
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (tx > r.x && tx < r.x + r.w - 1 && ty > r.y && ty < r.y + r.h - 1) return i;
    }
    return -1;
  }

  const MAP = {
    T, COLS, ROWS, width: COLS * T, height: ROWS * T, rooms, walls, spawn: { x: 36 * T, y: 32 * T },
    FLOORS, THEMES, CATALOG: C, DECOR, DECOR_SLOTS, defaultLayout, addStreetLamps, clean, cleanLink, canPlace, problems, sizeOf, roomAt,
    layout: null, grid: null, pods: null, // pods can hold null where a desk was deleted, so numbers stay stable
    load(layout) {
      MAP.layout = layout;
      MAP.grid = buildGrid(layout);
      MAP.pods = layout.pods.map((d) => d && { x: d.x, y: d.y, w: 6, h: 4 });
    },
    solidAt(tx, ty) { return tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS || MAP.grid[ty][tx] !== 0; },
    // Index of the desk pod at a pixel position, or -1.
    podAt(px, py) {
      const tx = Math.floor(px / T), ty = Math.floor(py / T);
      return MAP.pods.findIndex((d) => d && tx >= d.x && tx < d.x + d.w && ty >= d.y && ty < d.y + d.h);
    },
  };
  MAP.load(defaultLayout());
  if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
  else root.MAP = MAP;
})(this);
