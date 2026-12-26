// Ambiances : bruit de fond synthétisé (boucle sans couture) et effets visuels sur canvas.
import { loudness } from "./level.js";
export const MODES = { "": "Aucune", pluie: "Pluie", feu: "Coin du feu", neige: "Neige", lampe: "Lampe du soir" };
const LUFS = { pluie: -35, feu: -34, neige: -37, lampe: -41 }; // la musique est à -14
const SEC = 16, loops = new Map();
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b), white = () => Math.random() * 2 - 1;

/* --- son --- */
function synth(mode, fs) {
  const n = (SEC + 1) * fs, o = new Float32Array(n), w = (2 * Math.PI) / fs;
  if (mode === "pluie") {
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) { const x = white(); a += 0.42 * (x - a); b += 0.05 * (a - b); c += 0.004 * (x - c); o[i] = (a - b) * (0.85 + 0.15 * Math.sin((i * 2 * Math.PI * 3) / (SEC * fs))) + c * 3; }
    for (let k = 0; k < SEC * 16; k++) { const s = Math.floor(rnd(n - 3000)), f = rnd(3400, 1100), v = rnd(0.9) ** 3; for (let j = 0; j < 2600; j++) o[s + j] += v * Math.exp(-j / 420) * Math.sin(w * f * (1 + j / 26000) * j); }
  } else if (mode === "feu") {
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) { a += 0.012 * (white() - a); b += 0.0004 * (white() - b); o[i] = a * (1.1 + 26 * b); }
    for (let t = 0; t < n - 4000; t += fs * rnd(0.5, 0.03)) { const burst = Math.random() < 0.18 ? 6 : 1; for (let q = 0; q < burst; q++) { const s = Math.floor(t + q * rnd(1500, 200)), v = 0.08 + rnd(0.7) ** 3.5, d = rnd(170, 18); let l = 0; for (let j = 0; j < 1400 && s + j < n; j++) { l += 0.5 * (white() - l); o[s + j] += v * l * Math.exp(-j / d); } } }
  } else if (mode === "neige") {
    let l = 0, b = 0;
    for (let i = 0; i < n; i++) { const p = (i / (SEC * fs)) * 2 * Math.PI, f = 420 + 170 * Math.sin(p) + 90 * Math.sin(3 * p + 1), k = 2 * Math.sin((Math.PI * f) / fs); l += k * b; b += k * (white() - l - 0.35 * b); o[i] = b * (0.62 + 0.28 * Math.sin(2 * p + 0.6) + 0.1 * Math.sin(5 * p)); }
  } else {
    let a = 0; for (let i = 0; i < n; i++) { a += 0.02 * (white() - a); o[i] = a * 0.5; }
    for (const [f, gap, v, st] of [[4300, 1.13, 0.12, 0.2], [3850, 1.71, 0.06, 0.8]]) for (let t = st; t < SEC + 0.8; t += gap * rnd(1.08, 0.92)) for (let q = 0; q < 4; q++) { const s = Math.floor((t + q * 0.034) * fs), m = Math.floor(0.022 * fs); for (let j = 0; j < m && s + j < n; j++) o[s + j] += v * Math.sin((Math.PI * j) / m) ** 2 * Math.sin(w * f * j); }
  }
  const len = SEC * fs, r = o.slice(0, len); // raccord : la fin se fond dans le début
  for (let i = 0; i < fs; i++) { const t = (i / fs) * Math.PI / 2; r[i] = o[i] * Math.sin(t) + o[len + i] * Math.cos(t); }
  const g = 10 ** ((LUFS[mode] - loudness([r], fs)) / 20); for (let i = 0; i < len; i++) r[i] *= g;
  return r;
}
export function noise(mode, fs) { if (!mode) return null; if (!loops.has(mode)) loops.set(mode, synth(mode, fs)); return loops.get(mode); }

/* --- image --- */
const make = (w, h = w) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };
function dot(stops, s = 64) { const [c, g] = make(s), r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); stops.forEach(([o, k]) => r.addColorStop(o, k)); g.fillStyle = r; g.fillRect(0, 0, s, s); return c; }
function bead() { // goutte : sombre en haut, claire en bas (l'image s'y inverse), un éclat
  const [c, g] = make(96), d = (x, y, r, st) => { const q = g.createRadialGradient(x, y, 0, x, y, r); st.forEach(([o, k]) => q.addColorStop(o, k)); g.fillStyle = q; g.fillRect(0, 0, 96, 96); };
  g.beginPath(); g.ellipse(48, 48, 40, 44, 0, 0, 7); g.clip();
  const v = g.createLinearGradient(0, 4, 0, 92); v.addColorStop(0, "rgba(8,14,22,.62)"); v.addColorStop(0.45, "rgba(60,80,100,.16)"); v.addColorStop(1, "rgba(225,240,255,.62)"); g.fillStyle = v; g.fillRect(0, 0, 96, 96);
  d(48, 48, 46, [[0, "rgba(0,0,0,0)"], [0.8, "rgba(0,0,0,0)"], [1, "rgba(5,10,16,.6)"]]); d(35, 27, 11, [[0, "rgba(255,255,255,.98)"], [0.5, "rgba(255,255,255,.6)"], [1, "rgba(255,255,255,0)"]]); d(58, 76, 22, [[0, "rgba(255,255,255,.55)"], [1, "rgba(255,255,255,0)"]]);
  return c;
}
export function scene(cv) {
  const g = cv.getContext("2d"); let W = 0, H = 0, S = 1, mode = "", draw = null, raf = 0, last = 0, slow = false;
  const kinds = {
    pluie() {
      const b = bead(), wipe = dot([[0, "#000"], [0.6, "#000"], [1, "rgba(0,0,0,0)"]]), [st, sg] = make(cv.width, cv.height), [fg, f] = make(Math.ceil(W / 2), Math.ceil(H / 2)); sg.scale(S, S); f.scale(0.5, 0.5);
      const put = (c, x, y, r, k = 1.1) => c.drawImage(b, x - r, y - r * k, 2 * r, 2 * r * k), mist = (a) => { f.fillStyle = `rgba(190,208,226,${a})`; f.fillRect(0, 0, W, H); };
      const rub = (c, x, y, r) => { c.globalCompositeOperation = "destination-out"; c.drawImage(wipe, x - r, y - r, 2 * r, 2 * r); c.globalCompositeOperation = "source-over"; };
      mist(0.09); const seed = (n) => { for (let i = 0; i < n; i++) put(sg, rnd(W), rnd(H), 0.8 + rnd() ** 4 * 5); }; seed(420);
      const run = []; const born = (y = -10) => run.push({ x: rnd(W), y, r: rnd(11, 5), v: 0, wait: rnd(2), left: 0, sway: rnd(6) }); for (let i = 0; i < 9; i++) born(rnd(H * 0.8)); let fog = 0;
      return (dt) => {
        if ((fog += dt) > 1.5) { fog = 0; f.globalCompositeOperation = "destination-over"; mist(0.004); f.globalCompositeOperation = "source-over"; seed(5); }
        if (run.length < 13 && Math.random() < dt * 1.3) born();
        g.clearRect(0, 0, W, H); g.drawImage(fg, 0, 0, W, H); g.drawImage(st, 0, 0, W, H);
        for (let i = run.length; i--;) {
          const d = run[i]; if ((d.wait -= dt) < 0) { d.v += (d.r * 26 - d.v) * dt * 1.6; if (Math.random() < dt * 0.55) { d.wait = rnd(1.6, 0.3); d.v = 0; } }
          const go = d.wait < 0 ? d.v * dt : 0; d.y += go; d.x += go * 0.09 * Math.sin(d.y / 23 + d.sway);
          if (go) { rub(sg, d.x, d.y, d.r * 1.15); rub(f, d.x, d.y, d.r * 1.35); if ((d.left += go) > 9) { d.left = 0; if (Math.random() < 0.6) { const q = rnd(d.r * 0.34, 0.8); put(sg, d.x + rnd(2, -2), d.y - d.r * 1.9, q); d.r -= q * 0.045; } } }
          put(g, d.x, d.y, d.r, 1.12 + Math.min(0.5, d.v / 420)); if (d.y > H + 20 || d.r < 2) run.splice(i, 1);
        }
      };
    },
    feu() {
      const fl = dot([[0, "rgba(255,176,70,.5)"], [0.4, "rgba(255,98,20,.24)"], [1, "rgba(190,30,0,0)"]], 128), em = dot([[0, "#fff3c4"], [0.25, "#ffb04a"], [0.5, "rgba(255,90,10,.5)"], [1, "rgba(255,60,0,0)"]], 32), ps = [], es = []; let t = 0;
      return (dt) => {
        t += dt; g.clearRect(0, 0, W, H); g.globalCompositeOperation = "lighter";
        const k = 0.72 + 0.14 * Math.sin(t * 7.3) * Math.sin(t * 2.1) + 0.14 * Math.sin(t * 3.7 + 1);
        g.globalAlpha = 0.55 * k; g.drawImage(fl, -W * 0.35, H * 0.62, W * 1.7, H * 0.72); g.globalAlpha = 0.28 * k; g.drawImage(fl, -W * 0.2, H * 0.2, W * 1.4, H * 1.1);
        while (ps.length < 34) ps.push({ x: W / 2 + rnd(1, -1) * W * 0.5, y: H + 20, a: 0, l: rnd(1.5, 0.7), s: rnd(70, 32), p: rnd(6) });
        for (let i = ps.length; i--;) { const p = ps[i]; p.a += dt; const q = p.a / p.l; if (q > 1) { ps.splice(i, 1); continue; } const s = p.s * (1 - q * 0.65), y = p.y - q * H * 0.13 * (0.6 + p.s / 90), x = p.x + Math.sin(t * 5 + p.p) * 7 * q; g.globalAlpha = Math.sin(q * Math.PI) * 0.6; g.drawImage(fl, x - s * 0.62, y - s * 1.3, s * 1.24, s * 2.6); }
        if (es.length < 26 && Math.random() < dt * 8) es.push({ x: rnd(W * 0.9, W * 0.1), y: H, a: 0, l: rnd(6, 2.5), v: rnd(150, 60), s: rnd(5, 2), p: rnd(6) });
        for (let i = es.length; i--;) { const e = es[i]; e.a += dt; const q = e.a / e.l; if (q > 1) { es.splice(i, 1); continue; } e.y -= e.v * dt * (1 - q * 0.5); e.x += Math.sin(t * 2.2 + e.p) * 22 * dt; g.globalAlpha = (1 - q) * (0.7 + 0.3 * Math.sin(t * 19 + e.p)); g.drawImage(em, e.x - e.s, e.y - e.s, 2 * e.s, 2 * e.s); }
        g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
      };
    },
    neige() {
      const fk = dot([[0, "rgba(255,255,255,.95)"], [0.4, "rgba(240,247,255,.75)"], [1, "rgba(220,235,255,0)"]], 48), [ic, h] = make(cv.width, cv.height); h.scale(S, S); let t = 0;
      h.strokeStyle = "#f2f8ff"; h.lineCap = "round"; // givre dans les coins
      const grow = (x, y, a, l, d) => { if (l < 2.5) return; const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; h.globalAlpha = 0.09 + 0.3 * (d / 5); h.lineWidth = 0.3 + d * 0.22; h.beginPath(); h.moveTo(x, y); h.lineTo(X, Y); h.stroke(); if (d) { grow(X, Y, a + rnd(0.15, -0.15), l * 0.84, d - 1); for (const s of [-1, 1]) grow(x + (X - x) * 0.6, y + (Y - y) * 0.6, a + s * 1.05, l * 0.5, d - 1); } };
      for (const [x, y, a] of [[0, 0, 0.8], [W, 0, 2.35], [0, H, -0.8], [W, H, -2.35]]) for (let i = 0; i < 15; i++) { const e = i % 2, off = rnd(120); grow(e ? x + (x ? -off : off) : x, e ? y : y + (y ? -off : off), a + rnd(0.55, -0.55), rnd(17, 7), 5); }
      h.globalAlpha = 1; const fs = Array.from({ length: 95 }, () => { const z = rnd() ** 2; return { x: rnd(W), y: rnd(H), z, s: 1.3 + z * 6.5, p: rnd(6) }; }), pile = new Float32Array(Math.ceil(W / 6) + 2).fill(3);
      return (dt) => {
        t += dt; g.clearRect(0, 0, W, H); g.drawImage(ic, 0, 0, W, H); const wind = 14 * Math.sin(t * 0.23);
        for (const f of fs) {
          f.y += (20 + f.z * 62) * dt; f.x += (wind * (0.4 + f.z) + Math.sin(t * 0.9 + f.p) * 11) * dt; const c = Math.max(0, Math.min(pile.length - 1, Math.floor(f.x / 6)));
          if (f.y > H - pile[c]) { if (pile[c] < 24 + 8 * Math.sin(c * 0.3)) for (let j = -3; j <= 3; j++) if (pile[c + j] !== undefined) pile[c + j] += (0.05 + f.z * 0.16) * (1 - Math.abs(j) / 4); f.y = -8; f.x = rnd(W + 40, -40); }
          g.globalAlpha = 0.45 + f.z * 0.45; g.drawImage(fk, f.x - f.s, f.y - f.s, 2 * f.s, 2 * f.s);
        }
        g.globalAlpha = 0.93; const q = g.createLinearGradient(0, H - 32, 0, H); q.addColorStop(0, "#fff"); q.addColorStop(1, "#c6d6e8"); g.fillStyle = q; g.beginPath(); g.moveTo(0, H); for (let c = 0; c < pile.length; c++) g.lineTo(c * 6, H - pile[c]); g.lineTo(W, H); g.fill(); g.globalAlpha = 1;
      };
    },
    lampe() {
      const mo = dot([[0, "rgba(255,232,180,.9)"], [0.4, "rgba(255,214,140,.4)"], [1, "rgba(255,200,120,0)"]], 32), ds = Array.from({ length: 34 }, () => ({ x: rnd(W), y: rnd(H), s: rnd(3.2, 0.9), p: rnd(6), q: rnd(1.2, 0.3) })); let t = 0;
      return (dt) => { t += dt; g.clearRect(0, 0, W, H); for (const d of ds) { d.x += Math.sin(t * 0.21 * d.q + d.p) * 7 * dt; d.y += (Math.cos(t * 0.17 + d.p) * 6 - 2) * dt; if (d.y < -5) d.y = H + 5; const near = Math.max(0, 1 - Math.hypot(d.x - W * 0.75, d.y - H * 0.08) / (H * 0.8)); g.globalAlpha = near * (0.45 + 0.35 * Math.sin(t * d.q + d.p)); g.drawImage(mo, d.x - d.s, d.y - d.s, 2 * d.s, 2 * d.s); } g.globalAlpha = 1; };
    },
  };
  const loop = (now) => { raf = requestAnimationFrame(loop); const gap = now - last; if (gap < (slow ? 48 : 30)) return; last = now; draw(Math.min(0.07, gap / 1000)); };
  return {
    set(m, on, still, dim) { // m : ambiance ; still : une seule image (animations réduites)
      slow = dim; const w = cv.clientWidth, h = cv.clientHeight;
      if (on && (m !== mode || w !== W || h !== H)) { mode = m; W = w; H = h; S = Math.min(2, devicePixelRatio || 1); cv.width = W * S; cv.height = H * S; g.setTransform(S, 0, 0, S, 0, 0); draw = kinds[m]?.() || null; if (draw && still) for (let i = 0; i < 40; i++) draw(0.05); }
      cancelAnimationFrame(raf); raf = 0; if (on && draw && !still) { last = performance.now(); raf = requestAnimationFrame(loop); }
    },
  };
}
