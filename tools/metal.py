"""Génère les textures métal de public/ (python3 tools/metal.py ; nécessite numpy, pillow)."""
import numpy as np
from PIL import Image
rng = np.random.default_rng(7)
def smooth(x, n, axis=-1):
    k = np.hanning(n + 2)[1:-1]; k /= k.sum()
    return np.apply_along_axis(lambda v: np.convolve(np.pad(v, n, "wrap"), k, "same")[n:-n], axis, x)
def norm(x): return (x - x.mean()) / x.std()
def save(rgb, a, size, name, q=86):
    im = np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1)]) if a is not None else np.clip(rgb, 0, 1)
    Image.fromarray((im * 255).astype("uint8")).resize(size, Image.LANCZOS).save(f"public/{name}.webp", quality=q, method=6)
def grid(n):
    y, x = np.mgrid[0:n, 0:n].astype("f4"); x = (x + .5) / n * 2 - 1; y = (y + .5) / n * 2 - 1
    return np.hypot(x, y), np.arctan2(y, x)
def step(x, w): return np.clip(x / w + .5, 0, 1)
STEEL, WARM = np.array([.93, .95, 1.]), np.array([1., 1., 1.])  # façade neutre, teintée en CSS
L = np.radians(-118)  # lumière en haut à gauche

def turned(n, r0, r1, dish, tint, bev, name, size):
    """Métal tourné : micro-rayures concentriques, donc reflets en éventail."""
    r, t = grid(n)
    m = 4096; fine = norm(rng.normal(size=m)); mid = norm(smooth(rng.normal(size=m), 25)); idx = np.clip((r * (m - 1)).astype(int), 0, m - 1)
    f, g = fine[idx], mid[idx]
    ph = t + .035 * f + .05 * g                      # chaque rayure décale un peu le reflet
    v = np.full_like(r, .40)
    for ang, k, amp in [(L, 9, .62), (L + np.pi, 11, .42), (L + 1.25, 26, .20), (L + np.pi + 1.05, 30, .16), (L - .8, 60, .14)]:
        v += amp * np.exp(k * (np.cos(ph - ang) - 1))
    v *= 1 + .035 * f + .03 * g
    u = np.clip((r - (r0 + r1) / 2) / ((r1 - r0) / 2), -1, 1) if r0 else r / r1
    v += dish * u * np.abs(u) * np.cos(t - L) * .30   # creux (dish<0) ou bombé
    out = step(r - (r1 - bev), .004); v = v * (1 - out) + out * (.52 + .50 * np.cos(t - L) + .25 * np.exp(14 * (np.cos(t - L) - 1)))
    v -= .30 * np.exp(-((r - (r1 - bev)) / .0035) ** 2)
    a = step(r1 - r, .003)
    if r0:
        inn = step((r0 + bev) - r, .004); v = v * (1 - inn) + inn * (.45 - .42 * np.cos(t - L) + .3 * np.exp(12 * (-np.cos(t - L) - 1)))
        v -= .30 * np.exp(-((r - (r0 + bev)) / .0035) ** 2); a *= step(r - r0, .003)
    v = np.clip(v, .03, 1.15); v = np.where(v > .8, .8 + (v - .8) * .55, v)
    save(v[..., None] * tint, a, (size, size), name)

def knurl(n, r0, r1, teeth, name, size):
    r, t = grid(n); w = (t * teeth / (2 * np.pi)) % 1; tri = np.abs(w * 2 - 1)
    v = .16 + .62 * tri ** 1.6 + .25 * np.exp(-((w - .62) / .07) ** 2)
    u = (r - r0) / (r1 - r0); v *= .35 + .75 * np.clip(np.sin(np.clip(u, 0, 1) * np.pi), 0, 1) ** .6
    a = step(r1 - r, .003) * step(r - r0, .003); rgb = v[..., None] * STEEL
    # repère : perle orange sertie dans la bague
    y, x = np.mgrid[0:n, 0:n]; x = (x + .5) / n * 2 - 1; y = (y + .5) / n * 2 - 1; d = np.hypot(x, y + .872)
    dot = step(.021 - d, .004); hole = step(.028 - d, .004)
    lit = .75 + 13 * (-(x) - (y + .872)) * .7; col = np.clip(lit, .35, 1.25)[..., None] * np.array([1., .38, .09]) + (np.exp(-((x + .009) ** 2 + (y + .881) ** 2) / 5e-5))[..., None] * .8
    rgb = rgb * (1 - hole[..., None]) + hole[..., None] * (np.array([.07, .06, .05]) * (1 - dot[..., None]) + col * dot[..., None])
    save(rgb, np.maximum(a, hole), (size, size), name)

def plate(w, h, name):
    """Façade en aluminium brossé horizontalement : bandes de lumière verticales."""
    s = norm(smooth(rng.normal(size=(h, w)), 301)); s2 = norm(smooth(rng.normal(size=(h, w)), 41)); row = norm(rng.normal(size=h))[:, None]; slow = norm(smooth(rng.normal(size=h), 90))[:, None]
    x = np.linspace(0, 1, w)[None] + .010 * row + .010 * slow; y = np.linspace(0, 1, h)[:, None]
    v = .60 + .25 * np.exp(-((x - .26 - .10 * y) / .15) ** 2) + .13 * np.exp(-((x - .84 + .05 * y) / .09) ** 2) - .10 * np.exp(-((x - .60) / .13) ** 2)
    v = v * (1.05 - .20 * y) + .022 * s + .010 * s2 + .010 * row
    save(v[..., None] * WARM, None, (w, h), name, 74)

def wood(w, h, name):
    """Façade en noyer verni : veines verticales ondulées, pores et reflet doux."""
    y, x = np.mgrid[0:h, 0:w].astype("f4"); x /= w; y /= h
    lf = lambda n, k: np.asarray(Image.fromarray(rng.normal(size=(n, k)).astype("f4")).resize((w, h), Image.BICUBIC))
    warp = .075 * lf(5, 4) + .018 * lf(16, 7); q = np.hypot((x - .42) * 1.1 + warp, (y - .55) * .16 + .03 * lf(4, 3))
    ring = .5 + .5 * np.sin(q * 150 + 2.2 * lf(4, 5)); ring = ring ** 1.7
    fib = norm(smooth(rng.normal(size=(h, w)), 121, 0)); pore = np.clip(norm(smooth(rng.normal(size=(h, w)), 41, 0)) - 1.7, 0, 1)
    t = np.clip(.25 + .5 * ring + .11 * fib + .10 * lf(6, 5), 0, 1)[..., None]
    rgb = np.array([.20, .095, .045]) * (1 - t) + np.array([.56, .325, .175]) * t
    rgb *= (1 - .55 * pore[..., None]); gl = .16 * np.exp(-((x - .24 - .10 * y) / .13) ** 2) + .07 * np.exp(-((x - .86) / .07) ** 2)
    save(rgb * (1.08 - .2 * y[..., None]) + gl[..., None] * np.array([1, .9, .78]), None, (w, h), name, 80)

wood(780, 1688, "wood")
turned(2080, .470, .925, -1, STEEL, .016, "ring", 1040)
knurl(2080, .915, 1., 132, "knurl", 1040)
turned(720, 0, .985, .55, STEEL, .075, "knob", 300)
plate(780, 1688, "plate")
