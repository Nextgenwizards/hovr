// Draws the avatar shapes. Each is centred at (0,0) and about 30px wide.
const AVATARS = ['chomp'];
const COLORS = ['#f2c12e', '#f2a93b', '#ef6b3b', '#ef5b6b', '#e0457b', '#ef6bc0', '#c06bef', '#9b6bef',
  '#6b74ef', '#5b8def', '#3bb0ef', '#17b3c2', '#2fb5a0', '#2fb57c', '#7cc242', '#4b4f63'];

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

// Everyone is a round chomper: a ball with a mouth that opens and closes while moving.
function drawAvatar(ctx, _shape, color, x, y, dir, t, moving) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(0, 14, 13, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(dir);
  if (Math.cos(dir) < 0) ctx.scale(1, -1); // keep the eye on top when facing left
  const open = (moving ? 0.08 + 0.22 * Math.abs(Math.sin(t / 70)) : 0.1 + 0.03 * Math.sin(t / 500)) * Math.PI;
  const g = ctx.createRadialGradient(-4, -6, 2, 0, 0, 16);
  g.addColorStop(0, shade(color, 70)); g.addColorStop(0.55, color); g.addColorStop(1, shade(color, -50));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 14, open, Math.PI * 2 - open); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(2, -7, 3.4, 0, 7); ctx.fill();
  ctx.fillStyle = '#1d2030';
  ctx.beginPath(); ctx.arc(3, -7, 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  ctx.beginPath(); ctx.ellipse(-6, -6, 3.5, 2, -0.6, 0, 7); ctx.fill();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
