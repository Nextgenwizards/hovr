// Draws the avatar shapes. Each is centred at (0,0) and about 30px wide.
const AVATARS = ['ball', 'car', 'ufo', 'blob'];
const COLORS = ['#5b8def', '#ef5b6b', '#2fb57c', '#f2a93b', '#9b6bef', '#17b3c2', '#ef6bc0', '#4b4f63'];

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function drawAvatar(ctx, shape, color, x, y, dir, t, moving) {
  ctx.save();
  ctx.translate(x, y);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(0, 13, 13, 4.5, 0, 0, Math.PI * 2); ctx.fill();

  if (shape === 'car') {
    ctx.rotate(dir);
    ctx.fillStyle = '#222';
    for (const [wx, wy] of [[-9, -10], [7, -10], [-9, 7], [7, 7]]) { ctx.fillRect(wx, wy, 6, 3); }
    ctx.fillStyle = color;
    roundRect(ctx, -15, -8, 30, 16, 6); ctx.fill();
    ctx.fillStyle = 'rgba(210,235,255,.9)';
    roundRect(ctx, 2, -6, 7, 12, 2); ctx.fill();
    ctx.fillStyle = shade(color, -40);
    roundRect(ctx, -9, -6, 9, 12, 2); ctx.fill();
    ctx.fillStyle = '#ffe9a6';
    ctx.fillRect(13, -6, 2, 3); ctx.fillRect(13, 3, 2, 3);
  } else if (shape === 'ufo') {
    const bob = Math.sin(t / 300) * 2;
    ctx.translate(0, bob - 4);
    ctx.fillStyle = 'rgba(190,230,255,.85)';
    ctx.beginPath(); ctx.ellipse(0, -4, 8, 8, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(0, 0, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(color, -45);
    ctx.beginPath(); ctx.ellipse(0, 2, 16, 3, 0, 0, Math.PI); ctx.fill();
    for (let i = -1; i <= 1; i++) {
      ctx.fillStyle = (Math.floor(t / 250) + i) % 2 ? '#fff6a0' : '#ffffff';
      ctx.beginPath(); ctx.arc(i * 8, 1, 1.6, 0, Math.PI * 2); ctx.fill();
    }
  } else if (shape === 'blob') {
    const s = moving ? 1 + Math.sin(t / 90) * 0.08 : 1 + Math.sin(t / 400) * 0.03;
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
  } else { // ball
    const g = ctx.createRadialGradient(-5, -6, 2, 0, 0, 15);
    g.addColorStop(0, shade(color, 90));
    g.addColorStop(0.5, color);
    g.addColorStop(1, shade(color, -60));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.beginPath(); ctx.ellipse(-5, -7, 4, 2.5, -0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
