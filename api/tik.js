// ?url=<lien TikTok> -> infos JSON ; ?media=<url>&c=<cookie> -> relaie le fichier.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const json = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });
const under = (h, ds) => ds.some((d) => h === d || h.endsWith("." + d));
const isTikTok = (u) => u.protocol === "https:" && under(u.hostname, ["tiktok.com"]);
// Liste blanche : la fonction ne doit pas servir de proxy ouvert.
const isMedia = (u) => u.protocol === "https:" &&
  (under(u.hostname, ["tiktok.com", "tikwm.com", "tiktokv.com", "tiktokv.eu", "tiktokv.us", "byteoversea.com", "ibyteimg.com"]) ||
    /(^|\.)tiktokcdn(-[a-z]+)?\.com$/.test(u.hostname));

async function get(url, headers, allowed) {
  let u = new URL(url);
  const jar = new Map();
  for (let i = 0; i < 6; i++) {
    if (!allowed(u)) throw new Error("hôte refusé : " + u.hostname);
    const r = await fetch(u, { headers: headers(u), redirect: "manual", signal: AbortSignal.timeout(50000) });
    for (const c of r.headers.getSetCookie()) { const [p] = c.split(";"); jar.set(p.split("=")[0], p); }
    const loc = r.headers.get("location");
    if (r.status < 300 || r.status >= 400 || !loc) return { r, cookie: [...jar.values()].join("; ") };
    await r.body?.cancel();
    u = new URL(loc, u);
  }
  throw new Error("trop de redirections");
}

async function direct(url) {
  const { r, cookie } = await get(url, () => ({ "User-Agent": UA, "Accept-Language": "fr,en;q=0.8" }), isTikTok);
  const m = (await r.text()).match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s);
  if (!m) throw new Error("page illisible (" + r.status + ")");
  const it = JSON.parse(m[1]).__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
  const src = it?.video?.playAddr || it?.music?.playUrl;
  if (!src) throw new Error("vidéo introuvable");
  return { id: String(it.id), title: it.desc || it.music?.title || "", author: it.author?.nickname || "", cover: it.video?.cover || "", src, cookie };
}

async function tikwm(url) {
  const r = await fetch("https://www.tikwm.com/api/", { method: "POST", headers: { "User-Agent": UA }, body: new URLSearchParams({ url }), signal: AbortSignal.timeout(20000) });
  const j = await r.json();
  if (j.code !== 0 || !j.data) throw new Error(j.msg || String(r.status));
  const d = j.data, abs = (u) => (u ? new URL(u, "https://www.tikwm.com").href : "");
  const src = abs(d.images?.length ? d.music : d.play);
  if (!src) throw new Error("vidéo introuvable");
  return { id: String(d.id), title: d.title || d.music_info?.title || "", author: d.author?.nickname || "", cover: abs(d.cover), src, cookie: "" };
}

export async function GET(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return json({ error: "non autorisé" }, 403);
  const q = new URL(request.url, "http://x").searchParams;
  try {
    if (q.get("media")) {
      const c = q.get("c");
      const { r } = await get(q.get("media"), (u) => ({
        "User-Agent": UA, Referer: "https://www.tiktok.com/",
        ...(c && under(u.hostname, ["tiktok.com"]) ? { Cookie: c } : {}),
      }), isMedia);
      if (!r.ok) return json({ error: "téléchargement refusé (" + r.status + ")" }, 502);
      return new Response(r.body, { headers: { "Content-Type": r.headers.get("content-type") || "application/octet-stream", "Cache-Control": "no-store" } });
    }
    let u;
    try { u = new URL(q.get("url")); } catch { return json({ error: "lien invalide" }, 400); }
    if (!isTikTok(u)) return json({ error: "ce n'est pas un lien TikTok" }, 400);
    const via = q.get("via"), errs = [];
    for (const [n, f] of [["direct", direct], ["tikwm", tikwm]]) {
      if (via && via !== n) continue;
      try { return json({ via: n, ...(await f(u.href)) }); } catch (e) { errs.push(n + " : " + e.message); }
    }
    return json({ error: errs.join(" | ") }, 502);
  } catch (e) { return json({ error: e.message }, 502); }
}
