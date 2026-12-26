import { Input, Output, Conversion, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat } from "mediabunny";
import { level, envAt } from "./level.js";
import { tap, tick as notch, crackle } from "./sfx.js";
import { portrait } from "./portrait.js";
import { MODES, noise, scene } from "./ambience.js";
const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s);
const els = [$("a"), $("b")], ICON = "/icon-512.png";
const svg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const PLAY = "M7 4v16l13-8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
let a = els[0]; // élément audio actif ; l'autre sert au fondu enchaîné
let tracks = [], lists = [], view = null, queue = [], from = null, cur = null, busy = false, seeking = false;

/* --- stockage local --- */
const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const db = await (() => { const r = indexedDB.open("bande-son", 2); r.onupgradeneeded = (e) => { if (e.oldVersion < 1) r.result.createObjectStore("t", { keyPath: "id" }); if (e.oldVersion < 2) r.result.createObjectStore("p", { keyPath: "id" }); }; return req(r); })();
const write = (fn) => new Promise((ok, ko) => { const tx = db.transaction(["t", "p"], "readwrite"); fn(tx.objectStore("t"), tx.objectStore("p")); tx.oncomplete = ok; tx.onerror = tx.onabort = () => ko(tx.error || new Error("stockage plein")); });
// Les URL sont créées à l'avance : écran verrouillé, iOS exige un enchaînement synchrone.
// Pochette dessinée, propre à chaque son, quand TikTok n'en fournit pas.
function draw(id) {
  let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => { h = (h + 0x6d2b79f5) >>> 0; let v = Math.imul(h ^ (h >>> 15), h | 1); v ^= v + Math.imul(v ^ (v >>> 7), v | 61); return ((v ^ (v >>> 14)) >>> 0) / 2 ** 32; };
  const pal = [["#e8622a", "#f3d9a4", "#2f4a45"], ["#24483e", "#f0b23e", "#f5e6c8"], ["#8c2f39", "#f2c57c", "#2b2d42"], ["#2d5d7b", "#f5dfb3", "#d9552b"], ["#d99b2b", "#5a2a1b", "#f7ecd4"]][Math.floor(rnd() * 5)];
  const y = 90 + rnd() * 60, x = 90 + rnd() * 120, k = Math.floor(rnd() * 3);
  const shape = k === 0 ? [5, 4, 3, 2, 1].map((n) => `<circle cx="${x}" cy="300" r="${n * 48}" fill="${pal[n % 3]}"/>`).join("")
    : k === 1 ? [0, 1, 2, 3, 4].map((n) => `<rect x="${n * 60}" y="${rnd() * 220}" width="60" height="300" fill="${pal[1 + (n % 2)]}"/>`).join("")
    : `<circle cx="${x}" cy="${y}" r="62" fill="${pal[1]}"/>` + [0, 1, 2, 3].map((n) => `<rect y="${190 + n * 30}" width="300" height="${14 + n * 3}" fill="${pal[2]}"/>`).join("");
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="${pal[0]}"/>${shape}</svg>`);
}
const hydrate = (t) => ({ id: t.id, title: t.title, author: t.author, added: t.added, audio: t.audio, src: URL.createObjectURL(t.audio), ...(t.cover ? { img: URL.createObjectURL(t.cover) } : { img: draw(t.id), art: ICON }) });

/* --- playlists --- (view / from : id de playlist, ou null pour « Tous les sons ») */
const listOf = (id) => lists.find((l) => l.id === id);
const byId = (id) => tracks.find((t) => t.id === id);
const shown = (id = view) => (listOf(id) ? listOf(id).ids.map(byId).filter(Boolean) : tracks);
const saveList = (l) => write((_, p) => p.put({ ...l, ids: [...l.ids] }));
const askName = (v = "") => prompt("Nom de la playlist", v)?.trim().slice(0, 60);
async function newList(ids = []) {
  const name = askName(); if (!name) return null;
  const l = { id: crypto.randomUUID(), name, ids, added: Date.now() };
  await saveList(l); lists.push(l); return l;
}
async function toggleIn(l, id) {
  l.ids = l.ids.includes(id) ? l.ids.filter((x) => x !== id) : [...l.ids, id];
  await saveList(l); sync(); render();
}

/* --- ajout --- */
const say = (t, err) => { $("msg").textContent = t; $("msg").className = err ? "err" : ""; };
async function call(p) {
  const r = await fetch("/api/tik?" + new URLSearchParams(p));
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "erreur " + r.status);
  return r;
}
async function toAudio(blob) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  if (!(await input.getPrimaryAudioTrack())) throw new Error("cette vidéo n'a pas de son");
  if (!(await input.getPrimaryVideoTrack())) return blob;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const c = await Conversion.init({ input, output, video: { discard: true } });
  if (!c.isValid) return blob;
  await c.execute();
  return new Blob([output.target.buffer], { type: "audio/mp4" });
}
async function grab(url, via) {
  const i = await (await call({ url, via })).json();
  if (byId(i.id)) return { dup: i.id };
  const blob = await (await call({ media: i.src, c: i.cookie })).blob();
  const audio = await toAudio(blob);
  const cover = i.cover ? await call({ media: i.cover, c: "" }).then((r) => r.blob()).catch(() => null) : null;
  return { id: i.id, title: i.title || "Sans titre", author: i.author, audio, cover, added: Date.now() };
}
async function add(text) {
  const urls = [...new Set(text.match(/https?:\/\/[^\s]*tiktok\.com\/[^\s]+/g) || [])];
  if (!urls.length) return say("Aucun lien TikTok copié. Dans TikTok : Partager, puis Copier le lien.", true);
  busy = true; label();
  const into = listOf(view);
  let ok = 0, dup = 0; const bad = [];
  for (const [n, url] of urls.entries()) {
    say(urls.length > 1 ? `Téléchargement ${n + 1}/${urls.length}…` : "Téléchargement…");
    try {
      let t;
      try { t = await grab(url, "direct"); } catch { t = await grab(url, "tikwm"); }
      if (t.dup) dup++;
      else { await write((s) => s.put(t)); tracks.push(hydrate(t)); ok++; }
      const id = t.dup || t.id;
      if (into && lists.includes(into) && !into.ids.includes(id)) { if (t.dup) { dup--; ok++; } await toggleIn(into, id); }
      sync(); render();
    } catch (e) { bad.push(url); say(e.message, true); }
  }
  busy = false; label();
  if (bad.length) { if (urls.length > 1) { say(`${ok} ajouté(s), ${bad.length} en échec.`, true); } }
  else say(ok ? "Ajouté, disponible hors ligne." : dup ? "Déjà dans la playlist." : "");
}
const label = () => { $("go").disabled = busy; $("go").textContent = busy ? "Ajout en cours…" : "Coller un lien TikTok"; };
$("go").onclick = async () => {
  if (busy) return;
  let v;
  try { v = await navigator.clipboard.readText(); } catch { return say("Collage refusé. Touche le bouton, puis « Coller » dans la bulle d'iOS.", true); }
  navigator.storage?.persist?.(); add(v);
};

/* --- lecture --- */
const mix = (x) => { x = [...x]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
let shuffle = localStorage.getItem("shuffle") === "1";
// queue = ordre de lecture (ids) ; en aléatoire, chaque titre passe une fois avant de remélanger.
let lap = null; // tour suivant déjà mélangé, pour connaître le prochain titre à l'avance
function order(first) {
  lap = null;
  const ids = shown(from).map((t) => t.id);
  queue = !shuffle ? ids : first ? [first, ...mix(ids.filter((x) => x !== first))] : mix(ids);
}
function sync() {
  lap = null;
  if (!cur) return;
  if (!shuffle) { const ids = shown(from).map((t) => t.id); if (ids.includes(cur)) queue = ids; return; }
  const ids = shown(from).map((t) => t.id);
  queue = [...queue.filter((x) => x === cur || ids.includes(x)), ...ids.filter((x) => !queue.includes(x))];
}
// iOS : déclare une vraie lecture audio (écran verrouillé, bouton silencieux).
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
// Image du bloc de lecture d'iOS : le lecteur, dans sa couleur, avec la pochette du son.
const VERSION = 13, arts = new Map();
let artState = "aucun son lancé", metaKey = "";
async function hosted(k, blob) { // adresse https servie par le service worker : le format le mieux accepté par iOS
  const url = `/art/${encodeURIComponent(k)}.jpg`, c = await caches.open("bande-son-art");
  await c.put(url, new Response(blob, { headers: { "Content-Type": "image/jpeg", "Content-Length": blob.size } }));
  const old = await c.keys(); for (const q of old.slice(0, -8)) await c.delete(q);
  await new Promise((ok, ko) => { const i = new Image(); i.onload = ok; i.onerror = ko; i.src = url; });
  return location.origin + url;
}
const inline = (blob) => new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = ko; f.readAsDataURL(blob); });
async function art(id) {
  const t = byId(id), k = `${id}-${color}${COLORS[color]}-${VERSION}`; if (!t || arts.has(k)) return;
  arts.set(k, null); if (arts.size > 6) arts.delete(arts.keys().next().value);
  try {
    const blob = await portrait(t.img, tint(), texture());
    const url = await (navigator.serviceWorker?.controller ? hosted(k, blob) : Promise.reject()).catch(() => inline(blob));
    arts.set(k, url); artState = `image prête (${Math.round(blob.size / 1024)} Ko, ${url.startsWith("data") ? "intégrée" : "https"})`;
  } catch (e) { setTimeout(() => arts.delete(k), 60000); artState = "échec : " + (e?.message || e?.type || e); }
  if (id === cur) meta();
}
function meta() {
  const t = byId(cur); if (!t || !("mediaSession" in navigator)) return;
  const k = `${cur}-${color}${COLORS[color]}-${VERSION}`; if (!arts.has(k)) art(cur);
  const u = arts.get(k), key = [k, u, from].join("|");
  if (key === metaKey && navigator.mediaSession.metadata) return; // Safari recharge l'image à chaque affectation
  metaKey = key;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.author, album: listOf(from)?.name || "Bande-son", artwork: [u ? { src: u, sizes: "512x512", type: "image/jpeg" } : { src: t.art || t.img }] });
}
function position() {
  try { if (a.duration > 0 && isFinite(a.duration)) navigator.mediaSession.setPositionState({ duration: a.duration, playbackRate: 1, position: Math.min(a.currentTime, a.duration) }); } catch {}
}
function ahead() {
  const i = queue.indexOf(cur) + 1;
  if (i < queue.length) return queue[i];
  if (shuffle && queue.length > 1) { if (!lap) do lap = mix(queue); while (lap[0] === cur); return lap[0]; }
  return queue[0];
}
const enter = (id) => { if (lap && lap[0] === id && queue.indexOf(cur) === queue.length - 1) { queue = lap; lap = null; } cur = id; };

/* --- fondu enchaîné ---
   iOS ignore audio.volume et peut couper Web Audio écran verrouillé : les fondus et
   l'égalisation du volume (level.js) sont donc inscrits dans une copie WAV temporaire du son, et deux <audio> se chevauchent. */
const FADE = 2.5, MAX = 300, RATE = 44100;
let fx = localStorage.getItem("fx") !== "0"; // clics + craquement
let amb = MODES[localStorage.getItem("amb")] ? localStorage.getItem("amb") : "", hum = localStorage.getItem("hum") !== "0"; // ambiance, bruit de fond
const cache = new Map(); // id -> { p: promesse, r: résultat }
async function bake(t) {
  const raw = { url: t.src, fade: 0 };
  try {
    const input = new Input({ source: new BlobSource(t.audio), formats: ALL_FORMATS });
    if ((await input.computeDuration()) > MAX) return raw; // trop de mémoire en PCM
    const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await t.audio.arrayBuffer());
    const len = buf.length, ch = Math.min(2, buf.numberOfChannels), fade = Math.min(FADE, buf.duration / 4), n = Math.floor(fade * RATE);
    const chs = Array.from({ length: ch }, (_, c) => buf.getChannelData(c)), { gain, env } = level(chs, RATE);
    const cr = fx ? crackle(RATE, Math.min(len, 2 * RATE)) : null;
    const bg = hum ? noise(amb, RATE) : null, at = bg ? Math.floor(Math.random() * bg.length) : 0;
    const pcm = new Int16Array(len * ch);
    for (let c = 0; c < ch; c++) {
      const d = chs[c], from0 = bg ? at + c * (bg.length >> 1) : 0; // décalé entre gauche et droite pour l'espace
      for (let i = 0; i < len; i++) {
        const e = Math.min(i, len - 1 - i), g = e < n ? Math.sin((e / n) * Math.PI / 2) : 1;
        pcm[i * ch + c] = Math.max(-1, Math.min(1, d[i] * gain * envAt(env, i) + (bg ? bg[(from0 + i) % bg.length] : 0))) * g * 32767;
        if (cr && i < cr.length) pcm[i * ch + c] = Math.max(-32767, Math.min(32767, pcm[i * ch + c] + cr[i] * 32767));
      }
    }
    const h = new DataView(new ArrayBuffer(44)), txt = (o, x) => [...x].forEach((k, i) => h.setUint8(o + i, k.charCodeAt(0)));
    txt(0, "RIFF"); h.setUint32(4, 36 + pcm.byteLength, true); txt(8, "WAVEfmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, ch, true);
    h.setUint32(24, RATE, true); h.setUint32(28, RATE * ch * 2, true); h.setUint16(32, ch * 2, true); h.setUint16(34, 16, true); txt(36, "data"); h.setUint32(40, pcm.byteLength, true);
    return { url: URL.createObjectURL(new Blob([h, pcm], { type: "audio/wav" })), fade, tmp: true };
  } catch { return raw; }
}
function prep(id) {
  const t = byId(id); if (!t) return null;
  let c = cache.get(id);
  if (!c) { c = {}; cache.set(id, c); c.p = bake(t).then((r) => (c.r = r)); }
  return c;
}
function trim() { // ne garde en mémoire que le titre en cours, le suivant et ce qui joue encore
  const keep = [cur, ahead()];
  for (const [id, c] of cache) if (c.r && !keep.includes(id) && !els.some((e) => e.src === c.r.url)) { if (c.r.tmp) URL.revokeObjectURL(c.r.url); cache.delete(id); }
}
const SILENCE = "data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQgAAAAAAAAAAAAAAA==";
let unlocked = false, pending = false, token = 0, crossing = null;
const other = () => els.find((e) => e !== a);
const halt = () => els.forEach((e) => e.pause());
async function play(id) {
  if (!byId(id)) return;
  const n = ++token; pending = true; crossing = null;
  if (!unlocked) { unlocked = true; els.forEach((e) => { e.src = SILENCE; e.play().catch(() => {}); }); } // iOS : autorise les deux lecteurs pendant le geste
  enter(id); meta(); now(); render();
  const c = prep(id), res = c.r || (await c.p);
  if (n !== token) return;
  halt(); other().ready = null; a.src = res.url; a.play().catch(() => {}); pending = false; icons();
}
function cross() {
  if (over()) return; // session finie : le son en cours est le dernier
  const id = ahead(), here = cache.get(cur)?.r, c = prep(id), left = a.duration - a.currentTime;
  if (pending || crossing || a.paused || !c?.r || !here?.fade || !c.r.fade || !(left < 8)) return;
  const b = other();
  if (b.ready !== id && b.paused) { b.ready = id; b.src = c.r.url; b.load(); }
  if (b.ready !== id || left > Math.min(here.fade, c.r.fade)) return;
  const n = token; crossing = id;
  b.play().then(() => {
    if (n !== token || a.paused && !a.ended) return b.pause();
    a = b; b.ready = null; crossing = null; enter(id); meta(); position(); now(); render(); trim();
  }).catch(() => {}); // refusé : « ended » enchaînera sans chevauchement
}
function start(list, id) { from = list; order(id); play(id || queue[0]); }
function step(d) {
  dir = d;
  if (!queue.length) return;
  play(d > 0 ? ahead() : queue[(queue.indexOf(cur) - 1 + queue.length) % queue.length]);
}
function setShuffle() {
  shuffle = !shuffle; localStorage.setItem("shuffle", shuffle ? "1" : "0");
  if (cur) order(cur); icons();
  other().ready = null;
}
const resume = () => { if (!pending) a.play().catch(() => {}); };
const pause = () => { token++; pending = false; crossing = null; halt(); icons(); };
const playing = () => pending || !a.paused;
const toggle = () => { if (!cur) start(view); else if (playing()) pause(); else resume(); };
const toggleView = () => { if (cur && from === view) return toggle(); start(view); openPlayer(); };
const next = () => step(1), prev = () => (a.currentTime > 3 ? (a.currentTime = 0) : step(-1));
function state() { icons(); if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing() ? "playing" : "paused"; if (playing()) awake(); else idle(); }
els.forEach((e) => {
  const on = (k, f) => e.addEventListener(k, () => { if (e === a && !pending) f(); });
  on("ended", () => (over() ? finish() : play(ahead())));
  on("playing", () => { if (onDisc === null) now(); meta(); position(); trim(); prep(ahead()); art(ahead()); });
  on("seeked", position); on("play", state); on("pause", () => { if (!a.ended) state(); });
  on("timeupdate", () => { tick(); cross(); }); on("durationchange", tick);
});
for (const [k, f] of Object.entries({ play: resume, pause, stop: pause, nexttrack: next, previoustrack: prev, seekto: (d) => { a.currentTime = d.seekTime; } }))
  try { navigator.mediaSession.setActionHandler(k, f); } catch {}
const time = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
// Un tour de bague = 10 à 60 s selon la durée ; le repère orange suit la lecture.
const perTurn = (d) => Math.min(60, Math.max(10, d / 2));
let ringAt = 0;
function ring(s, d) {
  if (!d) return;
  const deg = (s / perTurn(d)) * 360, k = $("knurl");
  k.style.transition = !seeking && Math.abs(deg - ringAt) < 40 ? "transform .27s linear" : "none";
  k.style.transform = `rotate(${deg}deg)`; ringAt = deg;
}
function tick() {
  const d = a.duration || 0, s = seeking ? ($("seek").value / 1000) * d : a.currentTime, p = d ? (s / d) * 100 : 0;
  if (!seeking) $("seek").value = p * 10;
  $("arc").style.strokeDasharray = `${p} 100`; ring(s, d); $("bar").style.setProperty("--p", p + "%");
  $("cur").textContent = time(s); $("dur").textContent = time(d);
}
$("seek").oninput = () => { seeking = true; tick(); };
$("seek").onchange = () => { if (a.duration) a.currentTime = ($("seek").value / 1000) * a.duration; seeking = false; };

let held = null;
const angle = (e) => { const b = $("jog").getBoundingClientRect(); return Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2); };
$("jog").onpointerdown = (e) => { if (held || !cur || !a.duration || pending) return; held = { id: e.pointerId, a: angle(e), s: a.currentTime, el: a, moved: false, turn: 0 }; };
$("jog").onpointermove = (e) => {
  const g = held; if (!g || g.id !== e.pointerId) return;
  if (g.el !== a || pending) { held = null; seeking = false; return; } // le son a changé pendant le geste
  let d = angle(e) - g.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
  if (!g.moved && Math.abs((g.turn += d)) < 0.12) { g.a = angle(e); return; } // simple appui : laisse agir le bouton
  if (!g.moved) $("jog").setPointerCapture(e.pointerId); // le geste devient une rotation, plus un clic
  g.a = angle(e); g.s = Math.max(0, Math.min(a.duration - 0.3, g.s + (d / (2 * Math.PI)) * perTurn(a.duration)));
  g.click = (g.click || 0) + Math.abs(d); if (g.click > 0.2) { g.click = 0; if (fx) notch(); }
  g.moved = seeking = true; $("seek").value = (g.s / a.duration) * 1000; tick();
};
$("jog").onpointerup = $("jog").onpointercancel = (e) => { const g = held; if (!g || g.id !== e.pointerId) return; held = null; if (g.moved && g.el === a) a.currentTime = g.s; seeking = false; };

/* --- affichage --- */
function icons() {
  const p = playing() ? PAUSE : PLAY, l = playing() ? "Pause" : "Lecture";
  $("full").classList.toggle("on", playing());
  const here = playing() && from === view;
  $("main").innerHTML = svg(here ? PAUSE : PLAY, 26); $("main").ariaLabel = here ? "Pause" : "Lecture";
  all(".sh").forEach((b) => { b.classList.toggle("on", shuffle); b.setAttribute("aria-pressed", shuffle); });
  all(".pp").forEach((b) => { b.innerHTML = svg(p, 30); b.ariaLabel = l; });
}
/* --- baladeur --- */
let dir = 1, onDisc = null, roll = null;
const calm = matchMedia("(prefers-reduced-motion:reduce)");
function swap(t) { // l'ancien disque sort d'un côté, le nouveau entre de l'autre
  const d = $("disc"), old = onDisc && $("full").classList.contains("up") && !calm.matches ? d.cloneNode(true) : null;
  $("win").querySelectorAll(".ghost").forEach((g) => g.remove());
  d.getAnimations().forEach((x) => x.cancel());
  d.querySelectorAll("img").forEach((i) => (i.src = t.img));
  onDisc = t.id;
  if (old) {
    old.removeAttribute("id"); old.classList.add("ghost"); $("win").append(old);
    const o = { duration: 620, easing: "cubic-bezier(.4,.1,.2,1)" }, off = (n) => `translateX(${n * 165}%) rotate(${n * 14}deg)`;
    const [x, y] = [d, old].map((e) => e.querySelector(".spin").getAnimations()[0]); if (x && y) { y.currentTime = x.currentTime; x.currentTime = 0; }
    old.animate([{ transform: "none" }, { transform: off(-dir) }], { ...o, fill: "forwards" }).finished.then(() => old.remove(), () => old.remove());
    d.animate([{ transform: off(dir) }, { transform: "none" }], o);
  }
  dir = 1;
}
function marquee() {
  const m = $("mt"); roll?.cancel(); roll = null;
  const over = m.scrollWidth - m.parentElement.clientWidth;
  if (over > 0 && !calm.matches) roll = m.animate([{ transform: "none" }, { transform: "none", offset: 0.15 }, { transform: `translateX(${-over}px)`, offset: 0.85 }, { transform: `translateX(${-over}px)` }], { duration: 3000 + over * 40, iterations: Infinity, direction: "alternate" });
}
function openPlayer() {
  if (!cur || $("full").classList.contains("up")) return;
  $("full").classList.add("up"); marquee(); idle();
  if (!calm.matches) $("sheen").animate([{ transform: "translateX(-110%)" }, { transform: "translateX(110%)" }], { duration: 1300, delay: 300, easing: "ease-in-out" });
}
function now() {
  const t = byId(cur); $("mini").hidden = !t; if (!t) return $("full").classList.remove("up");
  all(".c").forEach((e) => (e.src = t.img)); all(".ti").forEach((e) => (e.textContent = t.title)); all(".au").forEach((e) => (e.textContent = t.author));
  if (onDisc !== t.id) { swap(t); $("mt").textContent = t.title; marquee(); }
}
async function del(t) {
  if (!confirm(`Supprimer « ${t.title.slice(0, 60)} » de l'iPhone ?`)) return;
  const hit = lists.filter((l) => l.ids.includes(t.id));
  hit.forEach((l) => (l.ids = l.ids.filter((x) => x !== t.id)));
  await write((s, p) => { s.delete(t.id); hit.forEach((l) => p.put({ ...l })); });
  if (t.id === cur) { pause(); els.forEach((e) => { e.removeAttribute("src"); e.load(); e.ready = null; }); cur = null; if ("mediaSession" in navigator) navigator.mediaSession.metadata = null; }
  tracks = tracks.filter((x) => x !== t); queue = queue.filter((x) => x !== t.id); lap = null; now(); render();
}
// Menu du bas : [libellé, action, coché ?]. Une action qui renvoie true garde le menu ouvert.
function sheet(title, build, note = "") {
  const draw = () => {
    $("shT").textContent = title;
    $("shL").replaceChildren(...build().map(([text, fn, on, swatch]) => {
      const b = document.createElement("button"), l = document.createElement("span"); l.textContent = text; b.append(l);
      if (swatch) { const i = document.createElement("i"); i.className = "sw"; i.style.background = swatch; b.prepend(i); b.classList.add("cl"); }
      if (on !== undefined) { b.classList.add("ck"); if (on) b.classList.add("on"); b.setAttribute("aria-pressed", on); }
      b.onclick = async () => { if ((await fn()) === true) draw(); else $("sheet").close(); };
      return b;
    }));
  };
  $("shN").textContent = note; draw(); $("sheet").showModal();
}
const COLORS = { Noir: "#3b3c41", Graphite: "#7d8088", Gris: "#e4e7ec", Champagne: "#f0e2c8", Or: "#e3b75c",
  Cuivre: "#cf7d52", Orange: "#ee7a35", Rouge: "#c04a42", Bordeaux: "#7c2a3c", Rose: "#f0a3b8",
  Violet: "#8b6cc4", Lavande: "#c3b5ea", Nuit: "#2f4270", Bleu: "#5f8cc4", Ciel: "#a5d3ee",
  Turquoise: "#48b3ab", Menthe: "#b2e2c6", Vert: "#4d8a5e", Noyer: "#7b4a2a", Perso: localStorage.getItem("custom") || "#ff5fa2" };
const texture = () => (color === "Noyer" ? "/wood.webp" : "/plate.webp"), tint = () => (color === "Noyer" ? "#ffffff" : COLORS[color]);
let color = COLORS[localStorage.getItem("color")] ? localStorage.getItem("color") : "Noir";
const paint = () => { const f = $("full").style; f.setProperty("--body", tint()); f.setProperty("--dot", COLORS[color]); f.setProperty("--tex", `url(${texture()})`); };
$("color").onclick = () => sheet("Réglages du lecteur", () => Object.entries(COLORS).map(([n, c]) => [n, () => { if (n === "Perso") { $("sheet").close(); $("pick").click(); } color = n; localStorage.setItem("color", n); paint(); meta(); }, n === color, c]).concat([
  ["Mode veille", () => { rest = !rest; localStorage.setItem("rest", rest ? "1" : "0"); idle(); return true; }, rest],
  ["Clics et craquement vinyle", () => { fx = !fx; localStorage.setItem("fx", fx ? "1" : "0"); if (fx) tap(); refresh(); return true; }, fx]]), `Version ${VERSION} · Écran verrouillé : ${artState}`);
$("pick").value = COLORS.Perso;
$("pick").oninput = () => { COLORS.Perso = $("pick").value; localStorage.setItem("custom", COLORS.Perso); paint(); };
$("pick").onchange = () => meta();
paint();
function refresh() { // les sons suivants sont repréparés avec ou sans craquement
  if (!crossing) other().ready = null;
  for (const [id, c] of cache) if (id !== cur) { cache.delete(id); if (c.r?.tmp && !els.some((e) => e.src === c.r.url)) URL.revokeObjectURL(c.r.url); }
}
async function remix() { // refait le son en cours avec la nouvelle ambiance, sans perdre la position
  refresh(); if (!cur) return;
  const id = cur; cache.delete(id); const c = prep(id), res = await c.p;
  if (id !== cur || cache.get(id) !== c || pending || crossing || a.src === res.url) return;
  const e = a, t = e.currentTime, on = !e.paused, old = e.src;
  e.addEventListener("loadedmetadata", () => { if (t > 0.2) e.currentTime = Math.min(t, e.duration - 0.1); }, { once: true });
  e.src = res.url; if (on) e.play().catch(() => {}); else e.load();
  if (old.startsWith("blob:") && old !== byId(id)?.src) URL.revokeObjectURL(old);
}
/* --- ambiance --- */
const sky = scene($("sky"));
function weather() {
  const f = $("full").classList, on = f.contains("up") && document.visibilityState === "visible";
  $("full").dataset.amb = amb; sky.set(amb, on, calm.matches, f.contains("zz"));
}
const lamp = (v) => $("full").style.setProperty("--dim", v); // 0 : allumée, 1 : éteinte
$("mood").onclick = () => sheet("Ambiance", () => [
  ...Object.entries(MODES).map(([k, n]) => [n, () => { if (k === amb) return; amb = k; localStorage.setItem("amb", k); lamp(0); if (session) count(); weather(); if (hum) remix(); }, k === amb]),
  ["Bruit de fond", () => { hum = !hum; localStorage.setItem("hum", hum ? "1" : "0"); if (amb) remix(); return true; }, hum]]);
addEventListener("resize", () => weather());

$("jog").addEventListener("click", (e) => { if (fx && e.target.closest("button")) tap(); });

/* --- session coupée : la musique s'arrête à la fin du son en cours, une fois le temps écoulé --- */
let session = null; // { end, min }
const over = () => !!session && Date.now() >= session.end;
const remain = () => Math.max(0, Math.ceil((session.end - Date.now()) / 1000));
function begin(min) {
  localStorage.setItem("session", min); clearInterval(session?.clock);
  session = { end: Date.now() + min * 60000, min, clock: setInterval(count, 1000) };
  start(view); openPlayer(); count(); idle();
}
function count() {
  $("left").hidden = !session; $("sess").textContent = session ? "Session en cours" : "Session coupée";
  if (!session) return;
  $("left").textContent = over() ? "Dernier son" : time(remain());
  if (amb === "lampe") lamp(Math.min(1, 1 - remain() / (session.min * 60)).toFixed(3));
  if (over() && (!playing() || a.duration - a.currentTime > 300)) finish(); // en pause, ou son très long
}
function stopSession() { clearInterval(session?.clock); session = null; count(); }
function finish() {
  const { min } = session; stopSession(); pause();
  roll?.cancel(); $("mt").textContent = "Session terminée"; document.querySelector(".lcd .au").textContent = `${min} min coupé de tout`;
  onDisc = null; idle(); if (amb === "lampe") { $("full").classList.add("zz"); weather(); } // la lampe reste éteinte
  // au prochain son, l'écran se remet à jour
}
function quit() {
  if (!confirm(over() ? "Quitter la session ?" : `Il reste ${Math.ceil(remain() / 60)} min. Quitter la session ?`)) return false;
  stopSession(); lamp(0); idle(); return true;
}
$("sess").onclick = () => {
  if (session) return openPlayer();
  let min = +localStorage.getItem("session") || 25;
  sheet(`Session coupée · ${listOf(view)?.name || "Tous les sons"}`, () => [
    ...[25, 45, 60].map((n) => [`${n} min`, () => { min = n; return true; }, n === min]),
    ["Commencer", () => begin(min)],
  ], "Pour bloquer les autres apps : lance l'Accès guidé (3 appuis sur le bouton latéral).");
};

/* --- veille : écran gardé allumé, image presque noire --- */
const IDLE = 20000;
let rest = localStorage.getItem("rest") !== "0", timer = 0, lock = null;
const listening = () => (rest || session) && playing() && $("full").classList.contains("up") && document.visibilityState === "visible";
async function awake() {
  if (!listening()) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released || !navigator.wakeLock) return;
  try { const l = await navigator.wakeLock.request("screen"); if (listening() && (!lock || lock.released)) lock = l; else l.release(); } catch {}
}
function idle() { // appelé à chaque geste ou changement d'état
  clearTimeout(timer); $("full").classList.remove("zz"); awake(); weather();
  timer = setTimeout(() => { if (!held && !$("sheet").open && listening()) { $("full").classList.add("zz"); weather(); } else if (listening()) idle(); }, session ? 8000 : IDLE);
}
for (const k of ["pointerdown", "pointerup", "keydown"]) addEventListener(k, () => { if (!$("full").classList.contains("zz")) idle(); }, true);
$("wake").onclick = () => { if (!session) lamp(0); idle(); }; // le premier toucher réveille, sans rien déclencher d'autre
document.addEventListener("visibilitychange", idle);
const trackMenu = (t) => sheet(t.title, () => [
  ...lists.map((l) => [l.name, async () => { await toggleIn(l, t.id); return true; }, l.ids.includes(t.id)]),
  ["Nouvelle playlist", async () => { await newList([t.id]); render(); return true; }],
  ["Supprimer le son", () => del(t)],
]);
const listMenu = (l) => sheet(l.name, () => [
  ["Renommer", async () => { const n = askName(l.name); if (n) { l.name = n; await saveList(l); render(); } }],
  ["Supprimer la playlist", async () => {
    if (!confirm(`Supprimer la playlist « ${l.name} » ? Les sons restent dans Tous les sons.`)) return;
    await write((_, p) => p.delete(l.id)); lists = lists.filter((x) => x !== l); view = null; if (from === l.id) from = l.id + "#"; render();
  }],
]);
function render() {
  const items = shown(), l = listOf(view);
  $("name").textContent = l ? l.name : "Tous les sons"; $("lm").hidden = !l;
  $("count").textContent = items.length + (items.length > 1 ? " titres" : " titre");
  $("empty").hidden = items.length > 0; $("sess").hidden = !items.length && !session; $("main").hidden = $("sh1").hidden = !items.length;
  $("empty").innerHTML = l && tracks.length ? "Playlist vide.<br>Colle un lien, ou touche ••• à côté d'un son dans Tous les sons." : "Dans TikTok : Partager, puis Copier le lien.<br>Reviens ici et touche le bouton Coller.";
  const chip = (text, on, fn) => { const b = document.createElement("button"); b.textContent = text; if (on) { b.className = "on"; b.setAttribute("aria-current", "true"); } b.onclick = fn; return b; };
  $("chips").replaceChildren(chip("Tous les sons", !l, () => { view = null; render(); }),
    ...lists.map((x) => chip(x.name, x === l, () => { view = x.id; render(); })),
    chip("+ Playlist", false, async () => { const n = await newList(); if (n) { view = n.id; render(); $("chips").scrollLeft = 1e5; } }));
  $("list").replaceChildren(...items.map((t) => {
    const li = document.createElement("li"); li.className = t.id === cur ? "on" : "";
    li.innerHTML = `<button class="t"><img alt=""><span class="x"><b></b><span></span></span></button><button class="del" aria-label="Options">${svg("M5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z", 22)}</button>`;
    li.querySelector("img").src = t.img; li.querySelector("b").textContent = t.title; li.querySelector(".x span").textContent = t.author;
    li.querySelector(".t").onclick = () => { start(view, t.id); openPlayer(); }; li.querySelector(".del").onclick = () => trackMenu(t);
    return li;
  }));
  icons();
}
$("main").onclick = toggleView; all(".sh").forEach((b) => (b.onclick = setShuffle)); $("lm").onclick = () => listMenu(listOf(view));
$("sheet").onclick = (e) => { if (e.target === $("sheet")) $("sheet").close(); }; all(".pp").forEach((b) => (b.onclick = toggle));
$("next").onclick = next; $("prev").onclick = prev;
$("open").onclick = () => openPlayer(); $("close").onclick = () => { if (session && !quit()) return; $("full").classList.remove("up"); idle(); };

tracks = (await req(db.transaction("t").objectStore("t").getAll())).sort((x, y) => x.added - y.added).map(hydrate);
lists = (await req(db.transaction("p").objectStore("p").getAll())).sort((x, y) => x.added - y.added);
render(); label();
if ("serviceWorker" in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !playing() && !busy && !session) location.reload(); });
  navigator.serviceWorker.register("/sw.js").then((g) => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") g.update().catch(() => {}); }));
}
