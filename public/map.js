// Shared map: used by the server (room lookup) and the browser (drawing, collisions).
(function (root) {
  const T = 32, COLS = 48, ROWS = 32;
  // Rooms: wall rectangle in tiles, door gap on one side (absolute tile index along that wall).
  const rooms = [
    { name: 'Meeting Room', x: 0, y: 0, w: 16, h: 12, door: { side: 'bottom', at: 7, len: 3 }, floor: '#ece6f7' },
    { name: 'Lounge', x: 32, y: 0, w: 16, h: 12, door: { side: 'bottom', at: 38, len: 3 }, floor: '#fbeadc' },
    { name: 'Focus Room A', x: 0, y: 20, w: 11, h: 12, door: { side: 'top', at: 4, len: 3 }, floor: '#e1f2ea' },
    { name: 'Focus Room B', x: 37, y: 20, w: 11, h: 12, door: { side: 'top', at: 41, len: 3 }, floor: '#e1f2ea' },
  ];
  // Solid furniture (tiles).
  const furniture = [
    { type: 'table', x: 4, y: 4, w: 8, h: 3 },        // meeting table
    { type: 'sofa', x: 35, y: 2, w: 6, h: 1 },
    { type: 'sofa', x: 35, y: 7, w: 6, h: 1 },
    { type: 'table', x: 37, y: 4, w: 2, h: 2 },        // coffee table
    { type: 'desk', x: 3, y: 26, w: 4, h: 2 },
    { type: 'desk', x: 40, y: 26, w: 4, h: 2 },
    { type: 'desk', x: 17, y: 14, w: 5, h: 2 }, { type: 'desk', x: 26, y: 14, w: 5, h: 2 },
    { type: 'desk', x: 17, y: 25, w: 5, h: 2 }, { type: 'desk', x: 26, y: 25, w: 5, h: 2 },
    { type: 'plant', x: 13, y: 1, w: 1, h: 1 }, { type: 'plant', x: 46, y: 10, w: 1, h: 1 },
    { type: 'plant', x: 16, y: 30, w: 1, h: 1 }, { type: 'plant', x: 31, y: 30, w: 1, h: 1 },
    { type: 'plant', x: 23, y: 1, w: 1, h: 1 }, { type: 'plant', x: 24, y: 1, w: 1, h: 1 },
  ];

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

  const MAP = { T, COLS, ROWS, width: COLS * T, height: ROWS * T, rooms, furniture, grid, solidAt, roomAt, spawn: { x: 24 * T, y: 20 * T } };
  if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
  else root.MAP = MAP;
})(this);
