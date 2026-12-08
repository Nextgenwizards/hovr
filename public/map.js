// Shared map: used by the server (room lookup) and the browser (drawing, collisions).
(function (root) {
  const T = 32, COLS = 72, ROWS = 48;
  // Rooms: wall rectangle in tiles, door gap on one side (absolute tile index along that wall).
  const rooms = [
    { name: 'Meeting Room', x: 0, y: 0, w: 20, h: 14, door: { side: 'bottom', at: 8, len: 3 }, floor: '#ece6f7' },
    { name: 'Huddle Room', x: 19, y: 0, w: 12, h: 12, door: { side: 'bottom', at: 23, len: 3 }, floor: '#e6eef9' },
    { name: 'Cafe', x: 40, y: 0, w: 13, h: 12, door: { side: 'bottom', at: 45, len: 3 }, floor: '#fdf3d8' },
    { name: 'Lounge', x: 52, y: 0, w: 20, h: 14, door: { side: 'bottom', at: 60, len: 3 }, floor: '#fbeadc' },
    { name: 'Focus Room A', x: 0, y: 36, w: 11, h: 12, door: { side: 'top', at: 4, len: 3 }, floor: '#e1f2ea' },
    { name: 'Focus Room B', x: 10, y: 36, w: 11, h: 12, door: { side: 'top', at: 14, len: 3 }, floor: '#e1f2ea' },
    { name: 'Town Hall', x: 24, y: 34, w: 24, h: 14, door: { side: 'top', at: 34, len: 4 }, floor: '#efe9df' },
    { name: 'Focus Room C', x: 51, y: 36, w: 11, h: 12, door: { side: 'top', at: 55, len: 3 }, floor: '#e1f2ea' },
    { name: 'Focus Room D', x: 61, y: 36, w: 11, h: 12, door: { side: 'top', at: 65, len: 3 }, floor: '#e1f2ea' },
  ];
  // Solid furniture (tiles).
  const furniture = [
    { type: 'table', x: 5, y: 4, w: 10, h: 4 },        // meeting table
    { type: 'table', x: 22, y: 4, w: 6, h: 3 },        // huddle table
    { type: 'table', x: 42, y: 3, w: 2, h: 2 }, { type: 'table', x: 47, y: 3, w: 2, h: 2 }, { type: 'table', x: 44, y: 7, w: 2, h: 2 },
    { type: 'sofa', x: 55, y: 2, w: 7, h: 1 }, { type: 'sofa', x: 55, y: 9, w: 7, h: 1 },
    { type: 'table', x: 57, y: 5, w: 3, h: 2 },        // coffee table
    { type: 'sofa', x: 66, y: 3, w: 1, h: 6 },
    { type: 'sofa', x: 28, y: 44, w: 16, h: 1 },       // town hall benches
    { type: 'sofa', x: 28, y: 41, w: 16, h: 1 },
    { type: 'table', x: 32, y: 37, w: 8, h: 2 },       // stage
    { type: 'desk', x: 3, y: 42, w: 4, h: 2 }, { type: 'desk', x: 13, y: 42, w: 4, h: 2 },
    { type: 'desk', x: 54, y: 42, w: 4, h: 2 }, { type: 'desk', x: 64, y: 42, w: 4, h: 2 },
    { type: 'plant', x: 1, y: 15, w: 1, h: 1 }, { type: 'plant', x: 70, y: 15, w: 1, h: 1 },
    { type: 'plant', x: 22, y: 33, w: 1, h: 1 }, { type: 'plant', x: 49, y: 33, w: 1, h: 1 },
    { type: 'plant', x: 34, y: 1, w: 1, h: 1 }, { type: 'plant', x: 36, y: 1, w: 1, h: 1 },
    { type: 'plant', x: 1, y: 34, w: 1, h: 1 }, { type: 'plant', x: 70, y: 34, w: 1, h: 1 },
  ];
  // Personal desk pods: 6 columns x 4 rows = 24. Each pod is 6x4 tiles with a desk along the top.
  const pods = [];
  for (const y of [15, 19, 23, 27]) for (const x of [14, 21, 28, 35, 42, 49]) {
    pods.push({ x, y, w: 6, h: 4 });
    furniture.push({ type: 'pdesk', x: x + 1, y, w: 4, h: 1 });
  }

  const grid = [];
  for (let y = 0; y < ROWS; y++) {
    grid.push([]);
    for (let x = 0; x < COLS; x++) grid[y].push(x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 ? 1 : 0);
  }
  for (const r of rooms) {
    for (let x = r.x; x < r.x + r.w; x++) { grid[r.y][x] = 1; grid[r.y + r.h - 1][x] = 1; }
    for (let y = r.y; y < r.y + r.h; y++) { grid[y][r.x] = 1; grid[y][r.x + r.w - 1] = 1; }
    const d = r.door, wy = d.side === 'top' ? r.y : r.y + r.h - 1;
    for (let i = 0; i < d.len; i++) grid[wy][d.at + i] = 0;
  }
  for (const f of furniture) for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) grid[y][x] = 2;

  function solidAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
    return grid[ty][tx] !== 0;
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

  // Index of the desk pod at a pixel position, or -1.
  function podAt(px, py) {
    const tx = Math.floor(px / T), ty = Math.floor(py / T);
    return pods.findIndex((d) => tx >= d.x && tx < d.x + d.w && ty >= d.y && ty < d.y + d.h);
  }

  const MAP = { T, COLS, ROWS, width: COLS * T, height: ROWS * T, rooms, rugs: [], pods, podAt, furniture, grid, solidAt, roomAt, spawn: { x: 36 * T, y: 32 * T } };
  if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
  else root.MAP = MAP;
})(this);
