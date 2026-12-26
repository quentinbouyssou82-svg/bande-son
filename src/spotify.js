// Télécommande : l'app Spotify joue, le baladeur affiche et pilote (Web API, connexion PKCE).
// Règles Spotify suivies ici : pochette intacte (ni recadrée, ni animée, ni recouverte), aucun son ajouté ; la bague ne fait que parcourir les menus, c'est le bouton qui lance.
import { MODES, scene } from "./ambience.js";
import { COLORS as ALL, MODELS, look } from "./skin.js";
import { createMenu } from "./menu.js";
const { Noyer: _, ...COLORS } = ALL;
const VERSION = 2, API = "https://api.spotify.com/v1", AUTH = "https://accounts.spotify.com", HERE = location.origin + "/spotify";
const SCOPES = "playlist-read-private playlist-read-collaborative user-library-read user-read-playback-state user-modify-playback-state";
const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s), K = (k) => "sp-" + k;
const load = (k) => localStorage.getItem(K(k)), save = (k, v) => (v == null ? localStorage.removeItem(K(k)) : localStorage.setItem(K(k), v));
const svg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const PLAY = "M7 4v16l13-8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
const visible = () => document.visibilityState === "visible";
const calm = matchMedia("(prefers-reduced-motion:reduce)");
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
function logout(why = "") { for (const k of ["access", "until", "refresh", "verifier", "state"]) save(k, null); S = null; lists = []; liked = null; playing = null; $("cov").removeAttribute("src"); menu.back(9); menu.show(); lcd(); icons(); if (why) tell("Déconnecté", why); }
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
let lists = [], liked = null, playing = null, listErr = "", loading = false; // playing : liste d'où vient la lecture
const pic = (images, want) => { const l = (images || []).filter(Boolean); return (l.filter((i) => (i.width || 640) >= want).sort((a, b) => (a.width || 640) - (b.width || 640))[0] || l[0])?.url || ""; };
async function loadLists() {
  if (lists.length || loading) return; loading = true; listErr = ""; redraw();
  try { let url = "/me/playlists?limit=50"; const got = []; while (url) { const j = await api(url); got.push(...j.items.filter(Boolean)); url = j.next; } lists = got; }
  catch (e) { listErr = "Playlists indisponibles : " + e.message; } loading = false; redraw();
}
async function loadRows(l) { // charge les titres page par page ; l.note explique un refus
  if (l.rows) return; l.rows = []; l.busy = true; l.note = ""; redraw();
  try {
    let url = l.liked ? "/me/tracks?limit=50" : `/playlists/${l.id}/items?limit=50`, at = 0;
    while (url) {
      const j = await api(url);
      for (const it of j.items) { const t = it?.item || it?.track, pos = at++; if (t?.uri && !t.is_local) l.rows.push({ pos, uri: t.uri, name: t.name, by: (t.artists || []).map((a) => a.name).join(", ") || t.show?.name || "", img: pic((t.album || t).images, 60) }); }
      url = j.next; redraw();
    }
  } catch (e) { const no = e.status === 403 || e.status === 404; l.note = no ? "Spotify ne donne pas la liste des titres de cette playlist, mais tu peux la lancer." : "Titres indisponibles : " + e.message; if (!no && !l.rows.length) l.rows = null; }
  l.busy = false; redraw();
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
    tell("Action impossible", why); poll(300); return false;
  }
}
function needSpotify() {
  menu.open(() => ({ title: "Spotify n'est pas prêt", items: [{ t: "Ouvrir Spotify", fn: () => { location.href = "spotify:"; } }, { t: "Retour", fn: () => { retry = null; menu.back(); } }], note: "Dans Spotify, lance n'importe quel titre, puis reviens ici : ton choix démarrera tout seul." }));
}
async function start(l, k = 0) {
  const row = l.rows?.[k], body = l.liked ? { uris: (l.rows || []).slice(k, k + 100).map((x) => x.uri) } : { context_uri: l.uri, ...(row ? { offset: { position: row.pos } } : {}) };
  if (l.liked && !body.uris.length) return;
  playing = l; if (await order("/me/player/play", "PUT", body)) menu.hide();
}
function toggle() {
  if (!S) return needSpotify();
  const on = !S.playing; S.pos = place(); S.at = Date.now(); S.playing = on; hold = Date.now() + 900; icons(); idle();
  order(on ? "/me/player/play" : "/me/player/pause", "PUT");
}
function skip(d) { hush(); order(d > 0 ? "/me/player/next" : "/me/player/previous", "POST"); }
function mix() { if (!S) return; S.shuffle = !S.shuffle; hold = Date.now() + 900; icons(); order("/me/player/shuffle?state=" + S.shuffle, "PUT"); }

async function read() {
  if (!load("refresh")) return;
  const j = await api("/me/player"); if (Date.now() < hold) return;
  const t = j?.item; if (!t) { if (S) { S.playing = false; icons(); } return; }
  const was = S?.uri, ctx = j.context?.uri; if (ctx && playing?.uri !== ctx) playing = lists.find((l) => l.uri === ctx) || (playing?.liked ? playing : null);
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
  lcd(); redraw(); hush(); clearTimeout(swapping); const img = S.img;
  swapping = setTimeout(() => { if (img) $("cov").src = img; else $("cov").removeAttribute("src"); $("full").classList.remove("swap"); }, calm.matches || menu.shown ? 0 : 420);
}
let title = "";
function lcd() {
  const top = S?.title || "Platine"; document.querySelector(".lcd .au").textContent = S ? S.artist : load("refresh") ? "Choisis une playlist" : "Tourne la bague, appuie au centre";
  if (top !== title) { title = top; $("mt").textContent = top; marquee(); }
}
function marquee() {
  const m = $("mt"); roll?.cancel(); roll = null; const over = m.scrollWidth - m.parentElement.clientWidth;
  if (over > 0 && !calm.matches) roll = m.animate([{ transform: "none" }, { transform: "none", offset: 0.15 }, { transform: `translateX(${-over}px)`, offset: 0.85 }, { transform: `translateX(${-over}px)` }], { duration: 3000 + over * 40, iterations: Infinity, direction: "alternate" });
}
function icons() {
  const on = !!S?.playing, d = S?.dis || {}, list = menu.shown, b = $("ok"), k = list ? "ok" : on ? "pause" : "play";
  $("full").classList.toggle("on", on); $("full").classList.toggle("list", list);
  if (b.dataset.k !== k) { b.dataset.k = k; b.innerHTML = list ? "<b>OK</b>" : svg(on ? PAUSE : PLAY, 30); } b.ariaLabel = list ? "Valider" : on ? "Pause" : "Lecture"; $("up").ariaLabel = list ? "Retour" : "Menu";
  $("next").disabled = !S || !!d.skipping_next; $("prev").disabled = !S || !!d.skipping_prev;
}
const time = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
function tick() {
  if (!S) return; const p = place(), q = S.dur ? (p / S.dur) * 100 : 0;
  $("cur").textContent = time(p); $("dur").textContent = time(S.dur); $("arc").style.strokeDasharray = `${q} 100`; if (!held?.moved) { ringAt = (p / 60000) * 360; $("knurl").style.transform = `rotate(${ringAt}deg)`; }
}
setInterval(() => { if (visible() && S?.playing) tick(); }, 250);

/* --- bague et boutons --- */
let held = null, ringAt = 0, pressed = 0, long = false;
const NOTCH = 0.4, polar = (e) => { const j = $("jog"), d = j.offsetParent.getBoundingClientRect(), x = e.clientX - d.left - j.offsetLeft - j.offsetWidth / 2, y = e.clientY - d.top - j.offsetTop - j.offsetHeight / 2; return { a: Math.atan2(y, x), r: Math.hypot(x, y) / j.offsetWidth }; };
$("jog").onpointerdown = (e) => { const q = polar(e); if (held || q.r < 0.23) return; held = { id: e.pointerId, a: q.a, moved: false, turn: 0, left: 0, at: e.timeStamp }; };
$("jog").onpointermove = (e) => {
  const g = held; if (!g || g.id !== e.pointerId) return;
  const q = polar(e); let d = q.a - g.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; g.a = q.a; if (q.r < 0.12) return;
  if (!g.moved && Math.abs((g.turn += d)) < 0.12) return;
  if (!g.moved) { $("jog").setPointerCapture(e.pointerId); g.moved = true; d = g.turn; $("knurl").style.transition = "none"; }
  ringAt += (d * 180) / Math.PI; $("knurl").style.transform = `rotate(${ringAt}deg)`;
  const speed = (Math.abs(d) / Math.max(1, e.timeStamp - g.at)) * 1000; g.at = e.timeStamp; g.left += d;
  while (Math.abs(g.left) >= NOTCH) { const n = Math.sign(g.left); g.left -= n * NOTCH; if (menu.shown) menu.move(n * (menu.size() > 25 && speed > 9 ? 4 : 1)); else browse(n); }
};
$("jog").onpointerup = $("jog").onpointercancel = (e) => { if (held?.id !== e.pointerId) return; held = null; $("knurl").style.transition = ""; };
function browse(n) { // en écoute, tourner ouvre les titres de la playlist en cours, à côté du titre joué
  menu.back(9); if (!playing) return menu.open(playlists);
  const k = (playing.rows || []).findIndex((x) => x.uri === S?.uri); menu.open(songs(playing), k < 0 ? 0 : k + 1 + n);
}
$("ok").onpointerdown = () => { long = false; clearTimeout(pressed); pressed = setTimeout(() => { long = true; if (menu.title() !== "Raccourcis") menu.open(quick); }, 550); };
$("ok").onpointerup = $("ok").onpointercancel = $("ok").onpointerleave = () => clearTimeout(pressed);
$("ok").onclick = () => { if (long) { long = false; return; } if (menu.shown) menu.pick(); else toggle(); };
$("up").onclick = () => { if (!menu.shown) menu.show(); else if (menu.depth() > 1) menu.back(); else if (S) showNow(); };
$("next").onclick = () => skip(1); $("prev").onclick = () => skip(-1); $("jog").oncontextmenu = (e) => e.preventDefault();

/* --- apparence, ambiances (images seules), veille --- */
let model, color, skin, cap = localStorage.getItem("cap") !== "0", amb = MODES[load("amb")] ? load("amb") : "", rest = load("rest") !== "0", nap = 0, lock = null;
function kept() { const c = localStorage.getItem("color"), m = localStorage.getItem("model"); color = COLORS[c] ? c : "Noir"; model = MODELS[m] ? m : c === "Noyer" ? "Noyer" : "Studio"; }
function paint() {
  skin = look(model, COLORS[model === "Bonbon" && color === "Noir" ? "Rose" : color]);
  const f = $("full"), v = { "--body": skin.body, "--tex": `url(${skin.tex})`, "--acc": skin.acc, "--hi": skin.hi, "--bg": skin.bg, "--bg2": skin.bg2, "--ink": skin.ink, "--ico": skin.ico, "--ish": skin.ishade, "--knob": `url(${skin.ring[2]})` };
  for (const k in v) f.style.setProperty(k, v[k]);
  f.dataset.look = skin.cls + (skin.paper ? " papier" : "") + (cap ? " cap" : ""); const [a, b] = all(".ringi"); if (!a.src.endsWith(skin.ring[0])) { a.src = skin.ring[0]; b.src = skin.ring[1]; }
}
const showNow = () => { if (S) menu.hide(); };
const sky = scene($("sky"));
function weather() { $("full").dataset.amb = amb; sky.set(amb, visible(), calm.matches, $("full").classList.contains("zz")); }
const listening = () => rest && !!S?.playing && visible();
async function awake() {
  if (!listening()) { lock?.release().catch(() => {}); lock = null; return; }
  if ((lock && !lock.released) || !navigator.wakeLock) return;
  try { const l = await navigator.wakeLock.request("screen"); if (listening() && (!lock || lock.released)) lock = l; else l.release(); } catch {}
}
function idle() {
  clearTimeout(nap); $("full").classList.remove("zz"); awake(); weather();
  nap = setTimeout(() => { if (listening()) { showNow(); $("full").classList.add("zz"); weather(); } }, 20000);
}
for (const k of ["pointerdown", "keydown"]) addEventListener(k, () => { if (!$("full").classList.contains("zz")) idle(); }, true);
addEventListener("resize", weather); $("wake").onclick = idle;
document.addEventListener("visibilitychange", () => { idle(); if (!visible()) return; const r = retry; retry = null; if (r) { if (menu.title() === "Spotify n'est pas prêt") menu.back(); r().then((ok) => ok && menu.hide()); } else poll(100); });

/* --- écrans du baladeur --- */
const menu = createMenu($("menu"), { still: () => calm.matches, changed: () => icons() });
const redraw = () => menu.draw(), go = (make, sel) => () => menu.open(make, sel);
const tell = (t, text) => menu.open(() => ({ title: t, items: [{ t: "Retour", fn: () => menu.back() }], note: text }));
const home = () => !load("refresh") ? link() : { title: "Menu", items: [
  ...(S ? [{ t: "En lecture", sub: S.title, more: true, fn: showNow }] : []),
  { t: "Playlists", sub: String(lists.length || ""), more: true, fn: () => { loadLists(); menu.open(playlists); } },
  { t: "Titres likés", more: true, fn: () => { liked ||= { liked: true, name: "Titres likés" }; loadRows(liked); menu.open(songs(liked)); } },
  { t: "Ambiance", sub: amb ? MODES[amb] : "", more: true, fn: () => menu.open(moods, Object.keys(MODES).indexOf(amb)) },
  { t: "Modèle", sub: model, more: true, fn: () => menu.open(models(), Object.keys(MODELS).indexOf(model)) },
  ...(skin.tint ? [{ t: "Couleur", sub: color, more: true, fn: () => menu.open(paints(), Object.keys(COLORS).indexOf(color)) }] : []),
  { t: "Réglages", more: true, fn: go(settings) }] };
let copied = false;
const link = () => load("client") ? { title: "Connexion", note: "Il faut Spotify Premium pour piloter la lecture.", items: [{ t: "Se connecter à Spotify", fn: login }, { t: "Changer de Client ID", fn: () => { save("client", null); redraw(); } }] }
  : { title: "Connexion", note: `Sur le site : crée une app, coche Web API et mets l'adresse copiée dans Redirect URI. Puis copie le Client ID.`, items: [
    { t: copied ? "1. Adresse copiée" : "1. Copier l'adresse", on: copied, fn: async () => { try { await navigator.clipboard.writeText(HERE); copied = true; redraw(); } catch { tell("Adresse", HERE); } } },
    { t: "2. Ouvrir le site", more: true, fn: () => { open("https://developer.spotify.com/dashboard", "_blank", "noopener"); } },
    { t: "3. Coller le Client ID", fn: async () => { let v = ""; try { v = (await navigator.clipboard.readText()).trim(); } catch { return tell("Collage refusé", "Recommence, puis touche « Coller » dans la bulle d'iOS."); } if (!/^[0-9a-f]{32}$/i.test(v)) return tell("Client ID invalide", "Il fait 32 caractères : des chiffres et des lettres de a à f. Ne copie pas le Client Secret."); save("client", v); redraw(); } }] };
const playlists = () => ({ title: "Playlists", note: loading ? "Chargement…" : listErr || (lists.length ? "" : "Aucune playlist."), items: lists.length ? lists.map((l) => ({ t: l.name, img: pic(l.images, 60), sub: String((l.items || l.tracks)?.total ?? ""), mark: playing === l, more: playing !== l, fn: () => { loadRows(l); menu.open(songs(l)); } })) : [{ t: loading ? "Un instant" : "Réessayer", fn: () => loadLists() }] });
const songs = (l) => () => ({ title: l.name, note: l.note || (l.busy && !l.rows?.length ? "Chargement…" : ""), items: [{ t: "Tout lire", fn: () => start(l) }, ...(l.rows || []).map((x, k) => ({ t: x.name, img: x.img, sub: x.by, mark: x.uri === S?.uri, fn: () => (x.uri === S?.uri && playing === l ? showNow() : start(l, k)) }))] });
const moods = () => ({ title: "Ambiance", items: Object.entries(MODES).map(([k, n]) => ({ t: n, on: k === amb, fn: () => { amb = k; save("amb", k); weather(); redraw(); } })) });
const models = () => {
  for (const n in MODELS) { const l = look(n, "#fff"); for (const u of [l.tex, ...l.ring]) new Image().src = u; }
  const make = () => ({ title: "Modèle", live: (it) => { model = it.t; paint(); }, items: Object.keys(MODELS).map((n) => ({ t: n, on: n === (localStorage.getItem("model") || "Studio"), fn: () => { localStorage.setItem("model", n); kept(); paint(); if (skin.tint) menu.open(paints(), Object.keys(COLORS).indexOf(color)); else redraw(); } })) });
  make.leave = () => { kept(); paint(); }; return make;
};
const paints = () => {
  const make = () => ({ title: "Couleur", live: (it) => { color = it.t; paint(); }, items: Object.entries(COLORS).filter(([n]) => n !== "Perso").map(([n, c]) => ({ t: n, dot: c, on: n === (localStorage.getItem("color") || "Noir"), fn: () => { localStorage.setItem("color", n); kept(); paint(); redraw(); } })) });
  make.leave = () => { kept(); paint(); }; return make;
};
const settings = () => ({ title: "Réglages", items: [
  { t: "Lecture aléatoire", on: !!S?.shuffle, fn: () => { mix(); redraw(); } },
  { t: "Mode veille", on: rest, fn: () => { rest = !rest; save("rest", rest ? "1" : "0"); idle(); redraw(); } },
  { t: "Masquer la batterie", on: cap, fn: () => { cap = !cap; localStorage.setItem("cap", cap ? "1" : "0"); paint(); redraw(); } },
  { t: "Ouvrir Spotify", more: true, fn: () => { location.href = S?.link || "https://open.spotify.com"; } },
  { t: "Se déconnecter", more: true, fn: () => menu.open(() => ({ title: "Se déconnecter ?", items: [{ t: "Annuler", fn: () => menu.back() }, { t: "Se déconnecter", fn: () => logout() }] })) },
  { t: "À propos", more: true, fn: () => tell(`Version ${VERSION}`, "Titres, pochettes et lecture fournis par Spotify.") }] });
const quick = () => ({ title: "Raccourcis", items: [...(S ? [{ t: S.playing ? "Pause" : "Lecture", fn: () => { toggle(); redraw(); } }, { t: "Aléatoire", on: S.shuffle, fn: () => { mix(); redraw(); } }, { t: "En lecture", more: true, fn: () => { menu.back(); showNow(); } }, { t: "Ouvrir dans Spotify", more: true, fn: () => { location.href = S.link; } }] : []), { t: "Fermer", fn: () => menu.back() }] });

kept(); paint(); menu.open(home); lcd(); icons(); idle();
if (!calm.matches) $("sheen").animate([{ transform: "translateX(-110%)" }, { transform: "translateX(110%)" }], { duration: 1300, delay: 250, easing: "ease-in-out" });
const err = await comeBack(); redraw(); lcd(); if (err) tell("Connexion", err);
if (load("refresh")) { loadLists(); poll(50); }
if ("serviceWorker" in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had) location.reload(); });
  navigator.serviceWorker.register("/sw.js").then((g) => document.addEventListener("visibilitychange", () => { if (visible()) g?.update()?.catch(() => {}); }));
}
