// Égalise le volume perçu : mesure ITU-R BS.1770 (LUFS), gain vers TARGET, limiteur contre la saturation.
export const TARGET = -14, MAX_BOOST = 18; // dB ; le plafond évite d'amplifier du souffle
const CEIL = 10 ** (-1 / 20), B = 256;

function kWeight(fs) {
  let K = Math.tan(Math.PI * 1681.974450955533 / fs), Q = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K;
  const s = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
  K = Math.tan(Math.PI * 38.13547087602444 / fs); Q = 0.5003270373238773;
  const h0 = 1 + K / Q + K * K;
  return [...s, 2 * (K * K - 1) / h0, (1 - K / Q + K * K) / h0];
}

// env : gain du limiteur aux bornes des blocs de B échantillons (absent = aucun)
export function loudness(chs, fs, gain = 1, env) {
  const [b0, b1, b2, a1, a2, c1, c2] = kWeight(fs), len = chs[0].length, hop = Math.round(fs / 10);
  const bins = new Float64Array(Math.ceil(len / hop));
  for (const d of chs) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let i = 0, k = 0; k < bins.length; k++) {
      let e = 0;
      for (const end = Math.min(len, (k + 1) * hop); i < end; i++) {
        let x = d[i] * gain;
        if (env) { const b = (i / B) | 0; x *= env[b] + (env[b + 1] - env[b]) * (i / B - b); }
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        const z = y - 2 * y1 + y2 - c1 * z1 - c2 * z2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z; e += z * z;
      }
      bins[k] += e;
    }
  }
  const dual = chs.length === 1 ? 2 : 1; // un son mono sort des deux côtés
  const p = [];
  if (len < hop * 4) p.push(bins.reduce((x, y) => x + y, 0) * dual / len);
  else for (let k = 0; k + 4 <= Math.floor(len / hop); k++) p.push((bins[k] + bins[k + 1] + bins[k + 2] + bins[k + 3]) * dual / (4 * hop));
  const db = (v) => -0.691 + 10 * Math.log10(v), mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  const loud = p.filter((v) => db(v) > -70); if (!loud.length) return -Infinity;
  const gate = db(mean(loud)) - 10;
  return db(mean(loud.filter((v) => db(v) > gate)));
}

function limiter(peaks, gain) {
  const n = peaks.length, env = new Float32Array(n + 1).fill(1); let hit = false;
  for (let b = 0; b < n; b++) { const g = CEIL / (peaks[b] * gain); if (g < 1) { hit = true; env[b] = Math.min(env[b], g); env[b + 1] = Math.min(env[b + 1], g); } }
  if (!hit) return null;
  for (let b = 1; b <= n; b++) env[b] = Math.min(env[b], env[b - 1] + 0.03); // retour ~0,2 s
  for (let b = n - 1; b >= 0; b--) env[b] = Math.min(env[b], env[b + 1] + 0.3); // attaque ~20 ms
  return env;
}

export function level(chs, fs) {
  const l = loudness(chs, fs); if (l === -Infinity) return { gain: 1, env: null };
  const peaks = new Float32Array(Math.ceil(chs[0].length / B));
  for (const d of chs) for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]), b = (i / B) | 0; if (v > peaks[b]) peaks[b] = v; }
  let g = Math.min(TARGET - l, MAX_BOOST), env = limiter(peaks, 10 ** (g / 20));
  for (let k = 0; env && k < 3; k++) { // compense ce que le limiteur a retiré
    const miss = Math.min(TARGET, l + MAX_BOOST) - loudness(chs, fs, 10 ** (g / 20), env);
    if (miss < 0.3 || g >= MAX_BOOST) break;
    g = Math.min(g + miss, MAX_BOOST); env = limiter(peaks, 10 ** (g / 20));
  }
  return { gain: 10 ** (g / 20), env };
}
export const envAt = (env, i) => { if (!env) return 1; const b = (i / B) | 0; return env[b] + (env[b + 1] - env[b]) * (i / B - b); };
