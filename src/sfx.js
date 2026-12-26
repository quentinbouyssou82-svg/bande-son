// Bruitages synthétisés : aucun fichier audio.
let ctx = null, off = 0, last = 0;
function hit(freq, len, vol) {
  try {
    ctx ||= new AudioContext(); ctx.resume();
    const n = Math.floor(ctx.sampleRate * len), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate; d[i] = vol * Math.exp((-t * 7) / len) * (0.6 * (Math.random() * 2 - 1) * Math.exp(-t * 900) + 0.6 * Math.sin(2 * Math.PI * freq * t)); }
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start();
    clearTimeout(off); off = setTimeout(() => ctx.suspend(), 1500); // ne pas gêner la lecture en arrière-plan
  } catch {}
}
export const tap = () => { hit(320, 0.05, 0.4); setTimeout(() => hit(1500, 0.015, 0.14), 55); };
export const tick = () => { const n = performance.now(); if (n - last > 28) { last = n; hit(2100, 0.012, 0.16); } };

// Craquement de vinyle qui s'efface en 2 s (-1..1).
export function crackle(fs, len) {
  const o = new Float32Array(len); let lp = 0;
  for (let i = 0; i < len; i++) { lp += 0.25 * (Math.random() * 2 - 1 - lp); o[i] = lp * 0.012; }
  for (let i = 0; i < len; i += Math.floor(fs * (0.015 + Math.random() * 0.11))) {
    const a = (0.02 + 0.09 * Math.random() ** 3) * (Math.random() < 0.5 ? -1 : 1), w = 3 + Math.random() * 14;
    for (let j = 0; j < 90 && i + j < len; j++) o[i + j] += a * Math.exp(-j / w) * Math.cos(j * 0.9);
  }
  for (let i = 0; i < len; i++) o[i] *= 0.75 * Math.min(1, i / (fs * 0.02)) * (1 - i / len) ** 1.3;
  return o;
}
