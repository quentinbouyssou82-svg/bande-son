// Dessine le lecteur (façade teintée, pochette, vinyle, bague) en image carrée.
// onload plutôt que decode() : decode() peut rester en attente quand la page est masquée
const load = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("image illisible " + src.slice(0, 24))); i.src = src; });
const sets = new Map();
export async function portrait(cover, look) {
  const key = look.tex + look.ring[0];
  if (!sets.has(key)) sets.set(key, Promise.all([look.tex, ...look.ring].map(load)).catch((e) => { sets.delete(key); throw e; }));
  const [[plate, ring, knurl, knob], img] = await Promise.all([sets.get(key), load(cover)]);
  const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d"); g.scale(2 / 3, 2 / 3); // dessin sur une grille de 768
  const box = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const disc = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); };
  const square = (x, y, s) => { const m = Math.min(img.naturalWidth, img.naturalHeight); g.drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, x, y, s, s); };
  const bg = g.createRadialGradient(384, 300, 60, 384, 384, 560); bg.addColorStop(0, "#34322f"); bg.addColorStop(1, "#080707"); g.fillStyle = bg; g.fillRect(0, 0, 768, 768);
  const X = 104, W = 560, Y = 14, H = 740;
  g.save(); g.shadowColor = "#000"; g.shadowBlur = 30; g.shadowOffsetY = 8; box(X, Y, W, H, 54); g.fillStyle = look.body; g.fill(); g.restore();
  g.save(); box(X, Y, W, H, 54); g.clip(); g.globalCompositeOperation = "multiply"; g.drawImage(plate, X, Y, W, H); g.restore();
  box(X + 2, Y + 2, W - 4, H - 4, 52); g.lineWidth = 3; g.strokeStyle = "#ffffff90"; g.stroke();
  // vitre, vinyle, pochette
  const wx = X + 26, wy = Y + 26, ww = W - 52, wh = 358, s = 306, sx = wx + 34, sy = wy + 26, r = s * 0.475, dx = sx + s / 2 + s * 0.43, dy = sy + s / 2;
  g.save(); box(wx, wy, ww, wh, 26); g.fillStyle = look.bg; g.fill(); g.clip();
  disc(dx, dy, r); g.fillStyle = "#0b0b0b"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#262626"; for (let q = r - 4; q > r * 0.42; q -= 5) { disc(dx, dy, q); g.stroke(); }
  if (g.createConicGradient) { const k = g.createConicGradient(-0.6, dx, dy); [[0, 0], [0.08, 0.3], [0.16, 0], [0.5, 0], [0.58, 0.25], [0.66, 0], [1, 0]].forEach(([o, v]) => k.addColorStop(o, `rgba(255,255,255,${v})`)); disc(dx, dy, r); g.fillStyle = k; g.fill(); }
  g.save(); disc(dx, dy, r * 0.38); g.clip(); square(dx - r * 0.38, dy - r * 0.38, r * 0.76); g.restore();
  g.save(); g.shadowColor = "#000c"; g.shadowBlur = 18; g.shadowOffsetX = 6; g.fillRect(sx, sy, s, s); g.restore(); square(sx, sy, s);
  const gl = g.createLinearGradient(wx, wy, wx + 330, wy + 140); gl.addColorStop(0, "#ffffff38"); gl.addColorStop(0.6, "#ffffff10"); gl.addColorStop(0.605, "#fff0"); g.fillStyle = gl; g.fillRect(wx, wy, ww, wh);
  g.restore(); box(wx, wy, ww, wh, 26); g.lineWidth = 4; g.strokeStyle = "#17130e"; g.stroke();
  // bague
  const R = 152, cx = 384, cy = Y + H - R - 22;
  g.save(); g.shadowColor = "#000b"; g.shadowBlur = 22; g.shadowOffsetY = 9; disc(cx, cy, R + 4); g.fillStyle = "#14100c"; g.fill(); g.restore();
  g.drawImage(ring, cx - R, cy - R, 2 * R, 2 * R); g.drawImage(knurl, cx - R, cy - R, 2 * R, 2 * R);
  disc(cx, cy, R * 0.44); g.lineWidth = 6; g.strokeStyle = look.acc; g.stroke();
  const k = R * 0.39; g.drawImage(knob, cx - k, cy - k, 2 * k, 2 * k);
  g.fillStyle = look.ico; const tri = (x, d) => { g.beginPath(); g.moveTo(x + 13 * d, cy); g.lineTo(x - 9 * d, cy - 13); g.lineTo(x - 9 * d, cy + 13); g.fill(); g.fillRect(x + (d > 0 ? 13 : -17), cy - 13, 4, 26); };
  tri(cx + R * 0.67, 1); tri(cx - R * 0.67, -1); g.fillStyle = look.acc; g.fillRect(cx - 12, cy - 15, 8, 30); g.fillRect(cx + 4, cy - 15, 8, 30);
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("export impossible"))), "image/jpeg", 0.9));
}
