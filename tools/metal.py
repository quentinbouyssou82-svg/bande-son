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

FIN = {"": lambda v: v[..., None] * STEEL, "-or": lambda v: np.clip(v[..., None] * 1.12, 0, 1.2) * np.array([1., .80, .47]), "-noir": lambda v: (.035 + .40 * v[..., None] ** 1.7) * np.array([.96, .98, 1.]), "-blanc": lambda v: (.60 + .42 * v[..., None]) * np.array([1., .995, .985])}
def turned(n, r0, r1, dish, bev, name, size):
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
    for k, f in FIN.items(): save(f(v), a, (size, size), name + k, 82)

def knurl(n, r0, r1, teeth, name, size):
    r, t = grid(n); w = (t * teeth / (2 * np.pi)) % 1; tri = np.abs(w * 2 - 1)
    v = .16 + .62 * tri ** 1.6 + .25 * np.exp(-((w - .62) / .07) ** 2)
    u = (r - r0) / (r1 - r0); v *= .35 + .75 * np.clip(np.sin(np.clip(u, 0, 1) * np.pi), 0, 1) ** .6
    a = step(r1 - r, .003) * step(r - r0, .003); base = v
    # repère : perle orange sertie dans la bague
    y, x = np.mgrid[0:n, 0:n]; x = (x + .5) / n * 2 - 1; y = (y + .5) / n * 2 - 1; d = np.hypot(x, y + .872)
    dot = step(.021 - d, .004); hole = step(.028 - d, .004)
    lit = .75 + 13 * (-(x) - (y + .872)) * .7; col = np.clip(lit, .35, 1.25)[..., None] * np.array([1., .38, .09]) + (np.exp(-((x + .009) ** 2 + (y + .881) ** 2) / 5e-5))[..., None] * .8
    for k, f in FIN.items():
        rgb = f(base) * (1 - hole[..., None]) + hole[..., None] * (np.array([.07, .06, .05]) * (1 - dot[..., None]) + col * dot[..., None])
        save(rgb, np.maximum(a, hole), (size, size), name + k, 82)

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


from PIL import ImageDraw, ImageFilter
W, H = 780, 1688
YY, XX = np.mgrid[0:H, 0:W].astype("f4")
def low(n, k): return np.asarray(Image.fromarray(rng.normal(size=(n, k)).astype("f4")).resize((W, H), Image.BICUBIC))
def fbm(n, o=5): return sum(low(n * 2 ** i, max(2, n * 2 ** i // 2)) / 2 ** i for i in range(o)) / 1.4
def relief(h, k): gy, gx = np.gradient(h); return np.clip((-gx - gy) * k, -1, 1)   # lumière en haut à gauche
def shine(x0=.25, w=.16): return np.exp(-((XX / W - x0 - .1 * YY / H) / w) ** 2)
def mixc(t, *cs): # dégradé entre plusieurs couleurs
    t = np.clip(t, 0, 1)[..., None] * (len(cs) - 1); out = np.zeros((H, W, 3))
    for i, c in enumerate(cs): out += np.clip(1 - np.abs(t - i), 0, 1) * np.array(c)
    return out

def carbon():
    c = 26; u, v = (XX / c).astype(int), (YY / c).astype(int); over = ((u + v) % 4) < 2
    fx, fy = (XX % c) / c - .5, (YY % c) / c - .5
    t = np.where(over, .5 + .5 * np.cos(fx * np.pi * 1.7) * (.7 + .3 * np.cos((YY / c + u) * np.pi / 1)), .32 + .3 * np.cos(fy * np.pi * 1.7))
    t *= .9 + .1 * np.sin(np.where(over, YY, XX) * 2.2)
    rgb = (.035 + .17 * t)[..., None] * np.array([.95, 1, 1.06]) + (.20 * shine() * (.4 + .6 * t))[..., None]; save(rgb + .05 * shine(.86, .06)[..., None], None, (W, H), "carbon", 78)

def leather():
    n = 9; h = np.zeros((H, W), "f4")
    from scipy.spatial import cKDTree
    pts = rng.uniform([0, 0], [H, W], (14000, 2)); d, _ = cKDTree(pts).query(np.stack([YY.ravel() + 2 * low(120, 60).ravel(), XX.ravel()], 1), k=2)
    h = np.clip((d[:, 1] - d[:, 0]).reshape(H, W) / 5, 0, 1); lit = relief(h, 1.1)
    base = mixc(.5 + .16 * fbm(4), [.24, .10, .045], [.45, .21, .10], [.58, .30, .15]); rgb = base * (.80 + .22 * h[..., None]) * (1 + .30 * lit[..., None]) * (1.1 - .25 * YY[..., None] / H) + .06 * shine()[..., None]
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype("uint8")); g = ImageDraw.Draw(im); m = 30
    g.rounded_rectangle([m, m, W - m, H - m], 74, outline=(38, 15, 6), width=7)
    def seam(x0, y0, x1, y1):
        k = int(np.hypot(x1 - x0, y1 - y0) // 26)
        for i in range(k): a, b = (i + .2) / k, (i + .78) / k; q = [x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b]; g.line([z + 2 for z in q], fill=(25, 10, 4), width=6); g.line(q, fill=(236, 204, 150), width=5)
    c = 74 + m; seam(c, m + 3, W - c, m + 3); seam(c, H - m - 3, W - c, H - m - 3); seam(m + 3, c, m + 3, H - c); seam(W - m - 3, c, W - m - 3, H - c)
    for cx, cy, a0 in [(c, c, 180), (W - c, c, 270), (W - c, H - c, 0), (c, H - c, 90)]:
        for i in range(4): a = np.radians(a0 + 6 + i * 22.5); b = a + np.radians(13); q = [cx + 71 * np.cos(a), cy + 71 * np.sin(a), cx + 71 * np.cos(b), cy + 71 * np.sin(b)]; g.line([z + 2 for z in q], fill=(25, 10, 4), width=6); g.line(q, fill=(236, 204, 150), width=5)
    im.save("public/leather.webp", quality=80, method=6)

def marble():
    n = fbm(3, 7); v = np.exp(-np.abs(np.sin((XX * .9 + YY * .55) / 210 + 2.4 * n)) * 9); v2 = np.exp(-np.abs(np.sin((XX * -.5 + YY * .8) / 140 + 3.4 * fbm(4, 6))) * 16); k = np.clip(.5 + .5 * low(6, 4), 0, 1)
    rgb = (np.array([.95, .94, .925]) + .025 * n[..., None]) - (v * k)[..., None] * np.array([.42, .40, .38]) - (v2 * .22 * (1 - k))[..., None] * np.array([1, .8, .5]); save(rgb * (1.02 - .08 * YY[..., None] / H) + .05 * shine()[..., None], None, (W, H), "marble", 80)

def gold():
    cx, cy = W / 2, H * .72; r, t = np.hypot(XX - cx, YY - cy), np.arctan2(YY - cy, XX - cx)
    g = np.sin(r / 5.2 + 5 * np.sin(t * 18)) ; v = .60 + .13 * g + .30 * shine(.24, .17) + .16 * shine(.85, .08) + .10 * np.cos(4 * t + 1); save(v[..., None] * np.array([1., .77, .40]) * (1.06 - .2 * YY[..., None] / H), None, (W, H), "gold", 80)

def field():
    b = relief(norm(smooth(smooth(rng.normal(size=(H, W)), 5), 5, 0)), .5); rgb = np.array([.33, .36, .22]) * (1 + .22 * b[..., None] + .07 * fbm(5)[..., None]) * (1.08 - .2 * YY[..., None] / H)
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype("uint8")); g = ImageDraw.Draw(im, "RGBA")
    for _ in range(70): # éraflures, surtout sur les bords
        x = rng.choice([rng.uniform(0, 50), rng.uniform(W - 50, W), rng.uniform(0, W)], p=[.4, .4, .2]); y = rng.uniform(0, H); L_ = rng.uniform(8, 60); a = rng.normal(1.4, .5); g.line([x, y, x + L_ * np.cos(a), y + L_ * np.sin(a)], fill=(196, 200, 180, int(rng.uniform(40, 150))), width=int(rng.integers(1, 3)))
    for i in range(-2, 40): g.polygon([(i * 44, H - 26), (i * 44 + 22, H - 26), (i * 44 - 4, H), (i * 44 - 26, H)], fill=(232, 178, 32, 235))
    im.save("public/field.webp", quality=78, method=6)

def candy():
    """Coque translucide : circuit imprimé flou dessous, reflets de plastique dessus. Teintée en CSS."""
    im = Image.new("RGB", (W, H), (150, 150, 150)); g = ImageDraw.Draw(im)
    for _ in range(150):
        x, y = rng.integers(0, W // 26) * 26, rng.integers(0, H // 26) * 26; p = [(x, y)]
        for _ in range(rng.integers(2, 6)): d = rng.integers(0, 4); k = int(rng.integers(1, 7)) * 26; x += [k, -k, 0, 0][d]; y += [0, 0, k, -k][d]; p.append((x, y))
        g.line(p, fill=(212, 212, 212), width=5, joint="curve"); [g.ellipse([q[0] - 9, q[1] - 9, q[0] + 9, q[1] + 9], fill=(232, 232, 232)) for q in (p[0], p[-1])]
    for _ in range(22): x, y, w, h = rng.integers(0, W), rng.integers(0, H), rng.integers(40, 150), rng.integers(30, 110); g.rectangle([x, y, x + w, y + h], fill=(74, 74, 78)); [g.rectangle([x + i, y - 9, x + i + 6, y + h + 9], outline=(225, 225, 225)) for i in range(8, int(w) - 8, 15)]
    b = np.asarray(im.filter(ImageFilter.GaussianBlur(3.5))) / 255.; v = b * .50 + .42 + (.30 * shine(.17, .07) + .20 * shine(.88, .04) + .10 * shine(.4, .25))[..., None]; save(v, None, (W, H), "candy", 72)

def neon():
    hz = H * .60; rgb = mixc(YY / hz, [.02, .01, .07], [.10, .02, .20], [.42, .05, .40]) * (YY < hz)[..., None]
    st = (rng.random((H, W)) > .9988) & (YY < hz * .8); rgb += np.asarray(Image.fromarray((st * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(1)))[..., None] / 90
    d = np.hypot(XX - W / 2, YY - hz + 40); sun = (d < 215) & (YY < hz) & ~((YY > hz - 190) & (((YY - hz) % 34) < 5 + 12 * np.clip((YY - hz + 190) / 190, 0, 1))); rgb = np.where(sun[..., None], mixc((YY - hz + 255) / 255, [1, .85, .25], [1, .35, .45], [.95, .1, .65]), rgb + (.35 * np.exp(-np.clip(d - 215, 0, None) / 70) * (YY < hz))[..., None] * np.array([1, .2, .7]))
    z = np.clip(YY - hz, 1e-3, None); gx = np.abs(((XX - W / 2) / z * 1.9 + .5) % 1 - .5) * z / 1.9; gy = np.abs((420 / z * 1.6) % 1 - .5) * z * z / 672; ln = np.exp(-gx / 2.2) + np.exp(-np.clip(gy, 0, None) / 2.2); low_ = (YY >= hz)[..., None]
    rgb = np.where(low_, np.array([.05, .01, .12]) + np.clip(ln, 0, 1.3)[..., None] * np.array([.1, .85, .95]) * np.clip(z / 60, .25, 1)[..., None], rgb); save(rgb, None, (W, H), "neon", 82)

def galaxy():
    a, b = fbm(3, 7), fbm(3, 7); band = np.exp(-((XX * .75 + YY * .45 - W * .85 + 90 * b) / 260) ** 2); n = np.clip(.45 + .5 * a, 0, 1.4) * (.25 + band)
    rgb = np.array([.015, .02, .06]) + n[..., None] * np.array([.20, .16, .48]) + (np.clip(b, 0, 2) * band * .32)[..., None] * np.array([.95, .30, .55]) + (np.clip(-b, 0, 2) * band * .25)[..., None] * np.array([.1, .6, .9])
    for q, k, s_ in [(.9975, 1.0, .7), (.9996, 2.2, 1.5), (.99994, 5, 2.6)]: s0 = np.asarray(Image.fromarray(((rng.random((H, W)) > q) * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(s_))) / 255.; rgb = rgb + (s0 * k * 2.4)[..., None] * np.array([.95, .97, 1])
    save(rgb, None, (W, H), "galaxy", 82)

for f in (carbon, leather, marble, gold, field, candy, neon, galaxy): f()
wood(780, 1688, "wood")
turned(2080, .470, .925, -1, .016, "ring", 1040)
knurl(2080, .915, 1., 132, "knurl", 1040)
turned(720, 0, .985, .55, .075, "knob", 300)
plate(780, 1688, "plate")
