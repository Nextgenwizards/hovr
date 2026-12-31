// Draws the avatar shapes. Each is centred at (0,0) and about 30px wide.
const AVATARS = ['blob'];
const COLORS = ['#f2c12e', '#f2a93b', '#ef6b3b', '#ef5b6b', '#e0457b', '#ef6bc0', '#c06bef', '#9b6bef',
  '#6b74ef', '#5b8def', '#3bb0ef', '#17b3c2', '#2fb5a0', '#2fb57c', '#7cc242', '#4b4f63'];

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

// Everyone is a blob that squishes as it moves; its eyes look where it's heading.
function drawAvatar(ctx, _shape, color, x, y, dir, t, moving, lift = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(0, 13, 13, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  const s = moving ? 1 + Math.sin(t / 90) * 0.08 : 1 + Math.sin(t / 400) * 0.03;
  ctx.translate(0, -lift);
  ctx.scale(1 / s, s);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-14, 10);
  ctx.quadraticCurveTo(-16, -14, 0, -14);
  ctx.quadraticCurveTo(16, -14, 14, 10);
  ctx.quadraticCurveTo(0, 14, -14, 10);
  ctx.fill();
  const ex = Math.cos(dir) * 2.5, ey = Math.sin(dir) * 2;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(-5 + ex, -3 + ey, 3.6, 0, 7); ctx.arc(5 + ex, -3 + ey, 3.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(-5 + ex * 1.4, -3 + ey * 1.4, 1.7, 0, 7); ctx.arc(5 + ex * 1.4, -3 + ey * 1.4, 1.7, 0, 7); ctx.fill();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
