// Télécommande : l'app Spotify joue, le baladeur affiche et pilote (Web API, connexion PKCE).
// Règles Spotify suivies ici : pochette intacte (ni recadrée, ni animée, ni recouverte), aucun son ajouté, bague non pilotante.
import { MODES, scene } from "./ambience.js";
import { COLORS } from "./skin.js";
const VERSION = 1, API = "https://api.spotify.com/v1", AUTH = "https://accounts.spotify.com", HERE = location.origin + "/spotify";
const SCOPES = "playlist-read-private playlist-read-collaborative user-library-read user-read-playback-state user-modify-playback-state";
const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s), K = (k) => "sp-" + k;
const load = (k) => localStorage.getItem(K(k)), save = (k, v) => (v == null ? localStorage.removeItem(K(k)) : localStorage.setItem(K(k), v));
const svg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const PLAY = "M7 4v16l13-8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
const visible = () => document.visibilityState === "visible", up = () => $("full").classList.contains("up");
const calm = matchMedia("(prefers-reduced-motion:reduce)");
const say = (t, err) => { $("msg").textContent = t; $("msg").className = err ? "err" : ""; };

/* --- connexion --- */
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
async function login() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(12)));
  save("verifier", verifier); save("state", state);
  const challenge = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  location.href = `${AUTH}/authorize?` + new URLSearchParams({ client_id: load("client"), response_type: "code", redirect_uri: HERE, scope: SCOPES, state, code_challenge_method: "S256", code_challenge: challenge });
}
async function tokens(body) {
  const r = await fetch(`${AUTH}/api/token`, { method: "POST", body: new URLSearchParams({ client_id: load("client"), ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_description || j.error || "connexion refusée"); e.fatal = r.status === 400 || r.status === 401; throw e; }
  save("access", j.access_token); save("until", Date.now() + (j.expires_in - 60) * 1000); if (j.refresh_token) save("refresh", j.refresh_token);
}
let renewing = null;
const renew = () => (renewing ||= tokens({ grant_type: "refresh_token", refresh_token: load("refresh") }).finally(() => (renewing = null)));
function logout(why = "") { for (const k of ["access", "until", "refresh", "verifier", "state"]) save(k, null); S = null; lists = []; $("full").classList.remove("up"); screen(); say(why, !!why); }
async function comeBack() { // retour de la page de connexion Spotify
  const q = new URLSearchParams(location.search); if (!q.has("code") && !q.has("error")) return;
  history.replaceState(null, "", "/spotify");
  if (q.has("error")) return "Connexion annulée.";
  if (!load("state") || q.get("state") !== load("state")) return "Connexion expirée, recommence.";
  const code_verifier = load("verifier"); save("state", null); save("verifier", null);
  try { await tokens({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: HERE, code_verifier }); } catch (e) { return "Connexion impossible : " + e.message; }
}

/* --- API --- */
let quiet = 0; // ne rien demander avant cette heure (limite atteinte)
async function api(path, { method = "GET", body } = {}, again = true) {
  if (Date.now() < quiet) throw Object.assign(new Error("Spotify demande de patienter un peu."), { status: 429 });
  if (Date.now() > +load("until")) { try { await renew(); } catch (e) { if (e.fatal) logout("Session Spotify expirée, reconnecte-toi."); throw e; } }
  const r = await fetch(path.startsWith("http") ? path : API + path, { method, headers: { Authorization: "Bearer " + load("access"), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
  if (r.status === 401 && again) { save("until", 0); return api(path, { method, body }, false); }
  if (r.status === 429) quiet = Date.now() + (+r.headers.get("retry-after") || 5) * 1000;
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || "erreur " + r.status), { status: r.status, reason: j?.error?.reason });
  return j;
}

/* --- playlists --- */
let lists = [], open = null, seq = 0;
const LIKED = { id: "liked", name: "Titres likés", liked: true };
const row = (img, title, sub, fn, on) => {
  const li = document.createElement("li"); li.className = on ? "on" : "";
  li.innerHTML = `<button class="t"><img alt="" loading="lazy"><span class="x"><b></b><span></span></span></button>`;
  const i = li.querySelector("img"); if (img) i.src = img; else i.style.visibility = "hidden";
  li.querySelector("b").textContent = title; li.querySelector(".x span").textContent = sub; li.firstChild.onclick = fn; return li;
};
const pic = (images, want) => { const l = (images || []).filter(Boolean); return (l.filter((i) => (i.width || 640) >= want).sort((a, b) => (a.width || 640) - (b.width || 640))[0] || l[0])?.url || ""; };
async function showLists() {
  open = null; const n = ++seq; screen();
  if (!lists.length) {
    say("Chargement de tes playlists…");
    try { let url = "/me/playlists?limit=50"; const got = []; while (url) { const j = await api(url); got.push(...j.items.filter(Boolean)); url = j.next; } lists = got; if (n === seq) say(""); }
    catch (e) { if (n === seq && load("refresh")) say("Playlists indisponibles : " + e.message, true); return; }
  }
  if (n !== seq) return;
  $("count").textContent = `${lists.length} playlist${lists.length > 1 ? "s" : ""}`;
  $("list").replaceChildren(row("", LIKED.name, "Ta bibliothèque", () => showTracks(LIKED)), ...lists.map((l) => row(pic(l.images, 100), l.name, `${(l.items || l.tracks)?.total ?? ""} titres · ${l.owner?.display_name || ""}`.replace(/^ titres · /, ""), () => showTracks(l))));
}
async function showTracks(l) {
  open = { ...l, rows: [] }; const n = ++seq, mine = open; screen(); $("list").replaceChildren(); scrollTo(0, 0); say("Chargement des titres…");
  try {
    let url = l.liked ? "/me/tracks?limit=50" : `/playlists/${l.id}/items?limit=50`, at = 0;
    while (url) {
      const j = await api(url); if (n !== seq) return;
      for (const it of j.items) {
        const t = it?.item || it?.track, pos = at++; if (!t?.uri || t.is_local) continue;
        const k = mine.rows.length; mine.rows.push({ pos, uri: t.uri, id: t.id });
        const li = row(pic((t.album || t).images, 60), t.name, (t.artists || []).map((a) => a.name).join(", ") || t.show?.name || "", () => start(mine, k), S?.uri === t.uri); li.dataset.uri = t.uri; $("list").append(li);
      }
      $("count").textContent = `${j.total} titre${j.total > 1 ? "s" : ""}`; url = j.next;
    }
    say(mine.rows.length ? "" : "Cette playlist est vide.");
  } catch (e) { if (n === seq) say(e.status === 403 || e.status === 404 ? "Spotify ne donne pas la liste des titres de cette playlist, mais tu peux la lancer avec Lecture." : "Titres indisponibles : " + e.message, e.status !== 403 && e.status !== 404); }
}

/* --- lecture --- */
let S = null; // { uri, title, artist, img, dur, pos, at, playing, shuffle, link, dis }
let retry = null, hold = 0, timer = 0;
const place = () => (S ? Math.min(S.dur, S.pos + (S.playing ? Date.now() - S.at : 0)) : 0);
async function device() { const d = (await api("/me/player/devices"))?.devices?.filter((x) => x.id && !x.is_restricted) || []; return d.find((x) => x.is_active) || d.find((x) => x.type === "Smartphone") || null; }
// Envoie un ordre ; s'il n'y a pas d'appareil actif, réveille l'iPhone ou demande d'ouvrir Spotify.
async function order(path, method, body, asked = false) {
  const send = (dev) => api(path + (dev ? (path.includes("?") ? "&" : "?") + "device_id=" + encodeURIComponent(dev) : ""), { method, body });
  try {
    try { await send(); } catch (e) {
      if (e.status !== 404) throw e;
      const d = await device(); if (!d) { if (!asked) { retry = () => order(path, method, body, true); needSpotify(); } else needSpotify(); return false; }
      await send(d.id);
    }
    retry = null; hold = Date.now() + 700; poll(750); return true;
  } catch (e) {
    const why = e.reason === "PREMIUM_REQUIRED" || /premium/i.test(e.message) ? "Il faut Spotify Premium pour piloter la lecture." : e.status === 403 ? "Spotify refuse cette action pour ce titre." : e.message;
    sheet("Action impossible", () => [["OK", () => {}]], why); poll(300); return false;
  }
}
function needSpotify() {
  sheet("Spotify n'est pas prêt", () => [["Ouvrir Spotify", () => { location.href = open?.uri || "spotify:"; }], ["Annuler", () => { retry = null; }]], "Dans Spotify, lance n'importe quel titre, puis reviens ici : ton choix démarrera tout seul.");
}
async function start(l, k = 0) {
  const r = l.rows[k];
  const body = l.liked ? { uris: l.rows.slice(k, k + 100).map((x) => x.uri) } : { context_uri: l.uri, ...(r ? { offset: { position: r.pos } } : {}) };
  if (l.liked && !body.uris.length) return;
  if (await order("/me/player/play", "PUT", body)) openPlayer(true);
}
function toggle() {
  if (!S) return open ? start(open) : needSpotify();
  const on = !S.playing; S.pos = place(); S.at = Date.now(); S.playing = on; hold = Date.now() + 900; icons(); idle();
  order(on ? "/me/player/play" : "/me/player/pause", "PUT");
}
function skip(d) { hush(); order(d > 0 ? "/me/player/next" : "/me/player/previous", "POST"); }
function mix() { if (!S) return; S.shuffle = !S.shuffle; hold = Date.now() + 900; icons(); order("/me/player/shuffle?state=" + S.shuffle, "PUT"); }

async function read() {
  if (!load("refresh")) return;
  const j = await api("/me/player"); if (Date.now() < hold) return;
  const t = j?.item; if (!t) { if (S) { S.playing = false; icons(); } return; }
  const was = S?.uri;
  S = { uri: t.uri, title: t.name, artist: (t.artists || []).map((a) => a.name).join(", ") || t.show?.name || "", img: pic((t.album || t).images || t.show?.images, 400), dur: t.duration_ms, pos: j.progress_ms || 0, at: Date.now(), playing: j.is_playing, shuffle: !!j.shuffle_state, link: t.external_urls?.spotify, dis: j.actions?.disallows || {} };
  if (was !== S.uri) changed(); icons(); tick(); awake();
}
function poll(ms) { // toutes les 4 s en lecture, à la fin du titre, et jamais quand la page est cachée
  clearTimeout(timer); if (!visible() || !load("refresh")) return;
  timer = setTimeout(async () => {
    try { await read(); } catch {}
    const left = S?.playing ? S.dur - place() + 500 : 1e9; poll(Math.max(700, Math.min(left, S?.playing ? 4000 : 8000), quiet - Date.now()));
  }, ms);
}

/* --- baladeur --- */
let roll = null, swapping = 0;
const hush = () => { $("full").classList.add("swap"); clearTimeout(swapping); swapping = setTimeout(() => $("full").classList.remove("swap"), 1600); };
function changed() { // le vinyle rentre, la pochette est remplacée (sans animation), le vinyle ressort
  $("mini").hidden = false; all(".ti").forEach((e) => (e.textContent = S.title)); all(".au").forEach((e) => (e.textContent = S.artist)); $("mt").textContent = S.title; marquee();
  all("#list li[data-uri]").forEach((l) => l.classList.toggle("on", l.dataset.uri === S.uri));
  hush(); clearTimeout(swapping); const img = S.img;
  swapping = setTimeout(() => { all(".c,#cov").forEach((e) => { e.src = img; }); $("full").classList.remove("swap"); }, calm.matches || !up() ? 0 : 420);
}
function marquee() {
  const m = $("mt"); roll?.cancel(); roll = null; const over = m.scrollWidth - m.parentElement.clientWidth;
  if (over > 0 && !calm.matches) roll = m.animate([{ transform: "none" }, { transform: "none", offset: 0.15 }, { transform: `translateX(${-over}px)`, offset: 0.85 }, { transform: `translateX(${-over}px)` }], { duration: 3000 + over * 40, iterations: Infinity, direction: "alternate" });
}
function openPlayer(force) {
  if ((!S && !force) || up()) return; $("full").classList.add("up"); marquee(); idle();
  if (!calm.matches) $("sheen").animate([{ transform: "translateX(-110%)" }, { transform: "translateX(110%)" }], { duration: 1300, delay: 300, easing: "ease-in-out" });
}
function icons() {
  const on = !!S?.playing, l = on ? "Pause" : "Lecture", d = S?.dis || {};
  $("full").classList.toggle("on", on); all(".pp").forEach((b) => { b.innerHTML = svg(on ? PAUSE : PLAY, 30); b.ariaLabel = l; });
  all(".sh").forEach((b) => { b.classList.toggle("on", !!S?.shuffle); b.setAttribute("aria-pressed", !!S?.shuffle); b.disabled = !!d.toggling_shuffle; });
  $("next").disabled = !!d.skipping_next; $("prev").disabled = !!d.skipping_prev;
}
const time = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
function tick() {
  if (!S) return; const p = place(), q = S.dur ? (p / S.dur) * 100 : 0;
  $("cur").textContent = time(p); $("dur").textContent = time(S.dur); $("arc").style.strokeDasharray = `${q} 100`; $("bar").style.setProperty("--p", q + "%"); $("knurl").style.transform = `rotate(${(p / 60000) * 360}deg)`;
}
setInterval(() => { if (visible() && S?.playing) tick(); }, 250);

/* --- réglages, ambiances (images seules), veille --- */
function sheet(title, build, note = "") {
  const draw = () => { $("shT").textContent = title; $("shL").replaceChildren(...build().map(([text, fn, on, sw]) => {
    const b = document.createElement("button"), l = document.createElement("span"); l.textContent = text; b.append(l);
    if (sw) { const i = document.createElement("i"); i.className = "sw"; i.style.background = sw; b.prepend(i); b.classList.add("cl"); }
    if (on !== undefined) { b.classList.add("ck"); if (on) b.classList.add("on"); b.setAttribute("aria-pressed", on); }
    b.onclick = () => { if (fn() === true) draw(); else if (!b.dataset.keep) $("sheet").close(); }; return b;
  })); };
  $("shN").textContent = note; draw(); if (!$("sheet").open) $("sheet").showModal();
}
$("sheet").onclick = (e) => { if (e.target === $("sheet")) $("sheet").close(); };
let color = COLORS[localStorage.getItem("color")] ? localStorage.getItem("color") : "Noir", amb = MODES[load("amb")] ? load("amb") : "", rest = load("rest") !== "0", nap = 0, lock = null;
const paint = () => { const f = $("full").style, w = color === "Noyer"; f.setProperty("--body", w ? "#fff" : COLORS[color]); f.setProperty("--dot", COLORS[color]); f.setProperty("--tex", `url(${w ? "/wood" : "/plate"}.webp)`); };
const spotifyLink = () => { location.href = S?.link || "https://open.spotify.com"; };
$("color").onclick = () => sheet("Réglages du lecteur", () => [
  ...Object.entries(COLORS).map(([n, c]) => [n, () => { if (n === "Perso") { $("sheet").close(); $("pick").click(); } color = n; localStorage.setItem("color", n); paint(); }, n === color, c]),
  ["Mode veille", () => { rest = !rest; save("rest", rest ? "1" : "0"); idle(); return true; }, rest],
  ["Ouvrir dans Spotify", spotifyLink], ["Se déconnecter", () => logout()]], `Version ${VERSION} · Titres, pochettes et lecture fournis par Spotify.`);
$("pick").value = COLORS.Perso; $("pick").oninput = () => { COLORS.Perso = $("pick").value; localStorage.setItem("custom", COLORS.Perso); paint(); };
$("mood").onclick = () => sheet("Ambiance", () => Object.entries(MODES).map(([k, n]) => [n, () => { amb = k; save("amb", k); weather(); }, k === amb]), "Ici, l'ambiance est seulement visuelle : Spotify interdit d'ajouter un bruit de fond à sa musique.");
const sky = scene($("sky"));
function weather() { $("full").dataset.amb = amb; sky.set(amb, up() && visible(), calm.matches, $("full").classList.contains("zz")); }
const listening = () => rest && !!S?.playing && up() && visible();
async function awake() {
  if (!listening()) { lock?.release().catch(() => {}); lock = null; return; }
  if ((lock && !lock.released) || !navigator.wakeLock) return;
  try { const l = await navigator.wakeLock.request("screen"); if (listening() && (!lock || lock.released)) lock = l; else l.release(); } catch {}
}
function idle() {
  clearTimeout(nap); $("full").classList.remove("zz"); awake(); weather();
  nap = setTimeout(() => { if (listening() && !$("sheet").open) { $("full").classList.add("zz"); weather(); } else if (up()) idle(); }, 20000);
}
for (const k of ["pointerdown", "keydown"]) addEventListener(k, () => { if (!$("full").classList.contains("zz")) idle(); }, true);
addEventListener("resize", weather); $("wake").onclick = idle;
document.addEventListener("visibilitychange", () => { idle(); if (!visible()) return; const r = retry; retry = null; if (r) { $("sheet").close(); r().then((ok) => ok && openPlayer(true)); } else poll(100); });

/* --- écrans --- */
function screen() {
  const id = !!load("client"), on = !!load("refresh");
  $("setup").hidden = on; $("step1").hidden = id; $("step2").hidden = !id; $("home").hidden = !on; $("back").hidden = !open; if (!on) { $("mini").hidden = true; $("list").replaceChildren(); }
  $("name").textContent = open ? open.name : "Mes playlists"; $("count").textContent = ""; $("main").hidden = $("sh1").hidden = !open;
}
$("uri").textContent = HERE;
$("copy").onclick = async () => { try { await navigator.clipboard.writeText(HERE); $("copy").textContent = "Copié"; } catch { getSelection().selectAllChildren($("uri")); } };
$("idf").onsubmit = (e) => { e.preventDefault(); const v = $("cid").value.trim(); if (!/^[0-9a-f]{32}$/i.test(v)) return say("Le Client ID fait 32 caractères (chiffres et lettres de a à f).", true); save("client", v); say(""); screen(); };
$("login").onclick = login; $("redo").onclick = () => { save("client", null); say(""); screen(); };
$("back").onclick = () => { say(""); showLists(); }; $("main").innerHTML = svg(PLAY, 26); $("main").onclick = () => open && start(open);
all(".pp").forEach((b) => (b.onclick = toggle)); all(".sh").forEach((b) => (b.onclick = mix)); $("next").onclick = () => skip(1); $("prev").onclick = () => skip(-1);
$("open").onclick = () => openPlayer(); $("close").onclick = () => { $("full").classList.remove("up"); idle(); }; $("site").onclick = spotifyLink;

paint(); icons(); weather();
const err = await comeBack(); screen(); if (err) say(err, true);
if (load("refresh")) { showLists(); poll(50); }
navigator.serviceWorker?.register("/sw.js");
