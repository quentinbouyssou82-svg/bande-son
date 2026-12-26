import { Input, Output, Conversion, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat } from "mediabunny";
import { level, envAt } from "./level.js";
import { tap, tick as notch, crackle } from "./sfx.js";
import { createMenu } from "./menu.js";
import { portrait } from "./portrait.js";
import { COLORS as ALL, MODELS, look } from "./skin.js";
const { Noyer: _, ...COLORS } = ALL; // le bois est maintenant un modèle
import { MODES, noise, scene } from "./ambience.js";
const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s);
const els = [$("a"), $("b")], ICON = "/icon-512.png";
const svg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const PLAY = "M7 4v16l13-8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
let a = els[0]; // élément audio actif ; l'autre sert au fondu enchaîné
let tracks = [], lists = [], queue = [], from = null, cur = null, busy = false, seeking = false;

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

/* --- playlists --- (from : id de playlist, ou null pour « Tous les sons ») */
const listOf = (id) => lists.find((l) => l.id === id);
const byId = (id) => tracks.find((t) => t.id === id);
const shown = (id) => (listOf(id) ? listOf(id).ids.map(byId).filter(Boolean) : tracks);
const saveList = (l) => write((_, p) => p.put({ ...l, ids: [...l.ids] }));
async function newList(name, ids = []) {
  const l = { id: crypto.randomUUID(), name: name.trim().slice(0, 40), ids, added: Date.now() };
  await saveList(l); lists.push(l); return l;
}
async function toggleIn(l, id) {
  l.ids = l.ids.includes(id) ? l.ids.filter((x) => x !== id) : [...l.ids, id];
  await saveList(l); sync(); redraw();
}

/* --- ajout --- */
let msg = "", msgTimer = 0; // message sur l'écran ambré, à la place de l'artiste
function say(t) { msg = t; clearTimeout(msgTimer); if (t && !busy) msgTimer = setTimeout(() => { msg = ""; lcd(); }, 4500); lcd(); }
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
async function add(text, into) {
  const urls = [...new Set(text.match(/https?:\/\/[^\s]*tiktok\.com\/[^\s]+/g) || [])];
  if (!urls.length) return tell("Aucun lien", "Aucun lien TikTok copié. Dans TikTok : Partager, puis Copier le lien. Reviens ici et recommence.");
  busy = true; redraw();
  let ok = 0, dup = 0, why = ""; const bad = [];
  for (const [n, url] of urls.entries()) {
    say(urls.length > 1 ? `Ajout ${n + 1}/${urls.length}…` : "Ajout en cours…");
    try {
      let t;
      try { t = await grab(url, "direct"); } catch { t = await grab(url, "tikwm"); }
      if (t.dup) dup++;
      else { await write((s) => s.put(t)); tracks.push(hydrate(t)); ok++; }
      const id = t.dup || t.id;
      if (into && lists.includes(into) && !into.ids.includes(id)) { if (t.dup) { dup--; ok++; } await toggleIn(into, id); }
      sync(); redraw();
    } catch (e) { bad.push(url); why = e.message; }
  }
  busy = false; redraw(); say(ok ? (ok > 1 ? `${ok} sons ajoutés` : "Son ajouté") : dup ? "Déjà ajouté" : "");
  if (bad.length) tell("Ajout impossible", `${bad.length > 1 ? bad.length + " liens en échec. " : ""}${why}`);
}
async function paste(into) {
  if (busy) return;
  let v; try { v = await navigator.clipboard.readText(); } catch { return tell("Collage refusé", "Recommence, puis touche « Coller » dans la bulle d'iOS."); }
  navigator.storage?.persist?.(); add(v, into);
}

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
const VERSION = 17, arts = new Map();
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
  const t = byId(id), k = `${id}-${skin.key}-${VERSION}`; if (!t || arts.has(k)) return;
  arts.set(k, null); if (arts.size > 6) arts.delete(arts.keys().next().value);
  try {
    const blob = await portrait(t.img, skin);
    const url = await (navigator.serviceWorker?.controller ? hosted(k, blob) : Promise.reject()).catch(() => inline(blob));
    arts.set(k, url); artState = `image prête (${Math.round(blob.size / 1024)} Ko, ${url.startsWith("data") ? "intégrée" : "https"})`;
  } catch (e) { setTimeout(() => arts.delete(k), 60000); artState = "échec : " + (e?.message || e?.type || e); }
  if (id === cur) meta();
}
function meta() {
  const t = byId(cur); if (!t || !("mediaSession" in navigator)) return;
  const k = `${cur}-${skin.key}-${VERSION}`; if (!arts.has(k)) art(cur);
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
  enter(id); meta(); now();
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
    a = b; b.ready = null; crossing = null; enter(id); meta(); position(); now(); trim();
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
const toggle = () => { if (!cur) { if (tracks.length) { start(null); showNow(); } } else if (playing()) pause(); else resume(); };
const next = () => step(1), prev = () => (a.currentTime > 3 ? (a.currentTime = 0) : step(-1));
function state() { icons(); if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing() ? "playing" : "paused"; if (playing()) awake(); else idle(); }
els.forEach((e) => {
  const on = (k, f) => e.addEventListener(k, () => { if (e === a && !pending) f(); });
  on("ended", () => (over() ? finish() : play(ahead())));
  on("playing", () => { if (ended) { ended = null; lcd(); } meta(); position(); trim(); prep(ahead()); art(ahead()); });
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
  if (!d || held?.moved) return;
  const deg = (s / perTurn(d)) * 360, k = $("knurl");
  k.style.transition = !seeking && Math.abs(deg - ringAt) < 40 ? "transform .27s linear" : "none";
  k.style.transform = `rotate(${deg}deg)`; ringAt = deg;
}
function tick() {
  const d = a.duration || 0, s = seeking ? ($("seek").value / 1000) * d : a.currentTime, p = d ? (s / d) * 100 : 0;
  if (!seeking) $("seek").value = p * 10;
  $("arc").style.strokeDasharray = `${p} 100`; ring(s, d);
  $("cur").textContent = time(s); $("dur").textContent = time(d);
}
$("seek").oninput = () => { seeking = true; tick(); };
$("seek").onchange = () => { if (a.duration) a.currentTime = ($("seek").value / 1000) * a.duration; seeking = false; };

/* --- bague et boutons --- : tourner = faire défiler (menu) ou avancer (lecture) ; centre = valider ou pause */
let held = null, turned = 0, pressed = 0, long = false;
const NOTCH = 0.4; // environ 23° par cran
const polar = (e) => { // centre calculé sans l'inclinaison 3D de la bague, qui fausserait l'angle
  const j = $("jog"), d = j.offsetParent.getBoundingClientRect(), x = e.clientX - d.left - j.offsetLeft - j.offsetWidth / 2, y = e.clientY - d.top - j.offsetTop - j.offsetHeight / 2; return { a: Math.atan2(y, x), r: Math.hypot(x, y) / j.offsetWidth };
};
$("jog").onpointerdown = (e) => { const q = polar(e); if (held || q.r < 0.23) return; held = { id: e.pointerId, a: q.a, moved: false, turn: 0, left: 0, at: e.timeStamp }; };
$("jog").onpointermove = (e) => {
  const g = held; if (!g || g.id !== e.pointerId) return;
  const q = polar(e); let d = q.a - g.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; g.a = q.a; if (q.r < 0.12) return;
  if (!g.moved && Math.abs((g.turn += d)) < 0.12) return; // simple appui : laisse agir le bouton
  if (!g.moved) { $("jog").setPointerCapture(e.pointerId); g.moved = true; d = g.turn; } // le geste devient une rotation, plus un clic
  turned = ringAt + (d * 180) / Math.PI; ringAt = turned; const k = $("knurl"); k.style.transition = "none"; k.style.transform = `rotate(${turned}deg)`;
  const speed = Math.abs(d) / Math.max(1, e.timeStamp - g.at) * 1000, gap = menu.shown ? NOTCH : 0.55; g.at = e.timeStamp; g.left += d;
  while (Math.abs(g.left) >= gap) { const n = Math.sign(g.left); g.left -= n * gap; if ((menu.shown ? menu.move(n * (menu.size() > 25 && speed > 9 ? 4 : 1)) : leaf(n)) && fx) notch(); }
};
$("jog").onpointerup = $("jog").onpointercancel = (e) => { if (held?.id === e.pointerId) held = null; };
/* Pochettes en 3D : en écoute, chaque cran passe au son voisin ; il démarre dès que la bague s'arrête. */
const flow = { on: false, k: 0, map: new Map(), t: 0, off: 0 };
const pickId = () => queue[((flow.k % queue.length) + queue.length) % queue.length];
function leaf(n) {
  if (!cur || queue.length < 2) return false;
  clearTimeout(flow.t); clearTimeout(flow.off);
  if (!flow.on) { flow.on = true; flow.k = Math.max(0, queue.indexOf(cur)); flow.map.clear(); $("flow").replaceChildren(); fan(); $("flow").getBoundingClientRect(); $("win").classList.add("fl"); }
  flow.k += n; fan(); lcd(); flow.t = setTimeout(land, 420); return true;
}
function fan() {
  for (let j = flow.k - 4; j <= flow.k + 4; j++) if (!flow.map.has(j)) {
    const i = document.createElement("img"); i.alt = ""; i.src = byId(queue[((j % queue.length) + queue.length) % queue.length])?.img || ICON; flow.map.set(j, i); $("flow").append(i); pose(i, j - flow.k + Math.sign(j - flow.k) * 0.6);
  }
  $("flow").getBoundingClientRect();
  for (const [j, i] of flow.map) { const o = j - flow.k; if (Math.abs(o) > 6) { i.remove(); flow.map.delete(j); } else pose(i, o); }
}
function pose(i, o) {
  const m = Math.abs(o), g = Math.sign(o), q = Math.min(1, m);
  i.style.transform = `translateX(${g * (q * 70 + Math.max(0, m - 1) * 30)}%) translateZ(${40 - q * 130}px) rotateY(${-g * q * 58}deg)`; i.style.opacity = m > 3.5 ? 0 : 1; i.style.zIndex = 20 - Math.round(m * 2); i.style.filter = `brightness(${1 - Math.min(0.55, m * 0.2)})`;
}
function land() { // la bague s'est arrêtée : lance le son choisi, puis revient au vinyle
  if (held?.moved) { flow.t = setTimeout(land, 200); return; }
  const id = pickId(); if (id && id !== cur) { quiet = true; play(id); quiet = false; }
  flow.off = setTimeout(shut, 650);
}
function shut() { clearTimeout(flow.t); clearTimeout(flow.off); if (!flow.on) return; flow.on = false; $("win").classList.remove("fl"); lcd(); }
$("ok").onpointerdown = () => { long = false; clearTimeout(pressed); pressed = setTimeout(() => { long = true; if (fx) tap(); options(); }, 550); };
$("ok").onpointerup = $("ok").onpointercancel = $("ok").onpointerleave = () => clearTimeout(pressed);
$("ok").onclick = () => { if (long) { long = false; return; } if (menu.shown) menu.pick(); else toggle(); };
$("up").onclick = () => { shut(); if (!menu.shown) { if (menu.depth()) menu.show(); else menu.open(home); } else if (menu.depth() > 1) menu.back(); else if (cur) showNow(); };
for (const [k, d, f] of [["next", 1, next], ["prev", -1, prev]]) { // maintenir : avance ou recule dans le son
  let t = 0, ran = false; const b = $(k), stop = () => { clearTimeout(t); clearInterval(t); };
  b.onpointerdown = () => { ran = false; stop(); t = setTimeout(() => { ran = true; t = setInterval(() => { if (!held?.moved && a.duration && !pending) { a.currentTime = Math.max(0, Math.min(a.duration - 0.5, a.currentTime + d * 1.5)); tick(); } }, 150); }, 450); };
  b.onpointerup = b.onpointercancel = b.onpointerleave = stop; b.onclick = () => { if (ran) { ran = false; return; } shut(); f(); };
} $("jog").oncontextmenu = (e) => e.preventDefault();

/* --- affichage --- */
function icons() {
  const p = playing() ? PAUSE : PLAY, l = playing() ? "Pause" : "Lecture";
  $("full").classList.toggle("on", playing());
  const list = menu.shown, b = $("ok"), k = list ? "ok" : p; if (b.dataset.k !== k) { b.dataset.k = k; b.innerHTML = list ? "<b>OK</b>" : svg(p, 30); }
  b.ariaLabel = list ? "Valider" : l; $("up").ariaLabel = list ? "Retour" : "Menu";
}
/* --- baladeur --- */
let dir = 1, onDisc = null, roll = null, quiet = false;
const calm = matchMedia("(prefers-reduced-motion:reduce)");
function swap(t) { // l'ancien disque sort d'un côté, le nouveau entre de l'autre
  const d = $("disc"), old = onDisc && !quiet && !menu.shown && $("full").classList.contains("up") && !calm.matches ? d.cloneNode(true) : null;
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
let ended = null, title = ""; // ended : minutes de la session qui vient de finir
function lcd() {
  const t = byId(flow.on ? pickId() : cur), top = ended && !flow.on ? "Session terminée" : t?.title || "Bande-son";
  document.querySelector(".lcd .au").textContent = msg || (ended ? `${ended} min coupé de tout` : t ? t.author : "Tourne la bague, appuie au centre");
  if (top !== title) { title = top; $("mt").textContent = top; marquee(); }
}
function now() {
  const t = byId(cur); if (!t) { title = ""; lcd(); if (!menu.shown) menu.show(); return; }
  if (onDisc !== t.id) swap(t);
  ended = null; lcd(); redraw();
}
function showNow() { if (cur) { shut(); menu.hide(); } }
async function del(t) {
  const hit = lists.filter((l) => l.ids.includes(t.id));
  hit.forEach((l) => (l.ids = l.ids.filter((x) => x !== t.id)));
  await write((s, p) => { s.delete(t.id); hit.forEach((l) => p.put({ ...l })); });
  if (t.id === cur) { pause(); els.forEach((e) => { e.removeAttribute("src"); e.load(); e.ready = null; }); cur = null; if ("mediaSession" in navigator) navigator.mediaSession.metadata = null; }
  tracks = tracks.filter((x) => x !== t); queue = queue.filter((x) => x !== t.id); lap = null; onDisc = cur ? onDisc : null; now(); redraw();
}
let model = "Studio", color = "Noir", skin = null; // skin : apparence résolue du modèle et de sa teinte
function kept() { // choix enregistrés
  color = COLORS[localStorage.getItem("color")] ? localStorage.getItem("color") : "Noir";
  model = MODELS[localStorage.getItem("model")] ? localStorage.getItem("model") : localStorage.getItem("color") === "Noyer" ? "Noyer" : "Studio";
}
let cap = localStorage.getItem("cap") !== "0"; // embout clair qui masque l'heure et la batterie (texte blanc d'iOS)
function paint() {
  const c = model === "Bonbon" && color === "Noir" ? "Rose" : color; // le plastique translucide ne rend rien en noir
  skin = look(model, COLORS[c]); skin.key = model + (skin.tint ? c + COLORS[c] : "");
  const f = $("full"), v = { "--body": skin.body, "--tex": `url(${skin.tex})`, "--acc": skin.acc, "--hi": skin.hi, "--bg": skin.bg, "--bg2": skin.bg2, "--ink": skin.ink, "--ico": skin.ico, "--ish": skin.ishade, "--knob": `url(${skin.ring[2]})` };
  for (const k in v) f.style.setProperty(k, v[k]);
  f.dataset.look = skin.cls + (skin.paper ? " papier" : "") + (cap ? " cap" : ""); const [a, b] = all(".ringi"); if (!a.src.endsWith(skin.ring[0])) { a.src = skin.ring[0]; b.src = skin.ring[1]; }
}
kept();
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
function setAmb(k) { if (k === amb) return; amb = k; localStorage.setItem("amb", k); lamp(0); if (session) count(); weather(); if (hum) remix(); }
addEventListener("resize", () => weather());

$("jog").addEventListener("click", (e) => { if (fx && e.target.closest("button")) tap(); });

/* --- session coupée : la musique s'arrête à la fin du son en cours, une fois le temps écoulé --- */
let session = null; // { end, min }
const over = () => !!session && Date.now() >= session.end;
const remain = () => Math.max(0, Math.ceil((session.end - Date.now()) / 1000));
function begin(min, list) {
  localStorage.setItem("session", min); clearInterval(session?.clock);
  session = { end: Date.now() + min * 60000, min, clock: setInterval(count, 1000) };
  start(list); showNow(); count(); idle();
}
function count() {
  $("left").hidden = !session;
  if (!session) return;
  $("left").textContent = over() ? "Dernier son" : time(remain());
  if (amb === "lampe") lamp(Math.min(1, 1 - remain() / (session.min * 60)).toFixed(3));
  if (over() && (!playing() || a.duration - a.currentTime > 300)) finish(); // en pause, ou son très long
}
function stopSession() { clearInterval(session?.clock); session = null; count(); redraw(); }
function finish() {
  const { min } = session; stopSession(); pause();
  ended = min; showNow(); lcd(); idle(); if (amb === "lampe") { $("full").classList.add("zz"); weather(); } // la lampe reste éteinte
}
const quit = () => { stopSession(); lamp(0); idle(); };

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
  timer = setTimeout(() => { if (!held && listening()) { showNow(); $("full").classList.add("zz"); weather(); } else if (listening()) idle(); }, session ? 8000 : IDLE);
}
for (const k of ["pointerdown", "pointerup", "keydown"]) addEventListener(k, () => { if (!$("full").classList.contains("zz")) idle(); }, true);
$("wake").onclick = () => { if (!session) lamp(0); idle(); }; // le premier toucher réveille, sans rien déclencher d'autre
document.addEventListener("visibilitychange", idle);

/* --- écrans du baladeur --- */
const menu = createMenu($("menu"), { still: () => calm.matches, changed: () => { icons(); $("full").classList.toggle("list", menuOn()); } });
function menuOn() { return $("menu").classList.contains("in"); }
const go = (make, sel) => () => menu.open(make, sel);
const redraw = () => menu.draw();
const many = (n, w) => `${n} ${w}${n > 1 ? "s" : ""}`;
const tell = (t, text) => menu.open(() => ({ title: t, items: [{ t: "Retour", fn: () => menu.back() }], note: text }));
const sure = (t, yes, fn, text) => menu.open(() => ({ title: t, items: [{ t: "Annuler", fn: () => menu.back() }, { t: yes, fn }], note: text }));

const home = () => ({ title: "Menu", items: [
  ...(cur ? [{ t: "En lecture", sub: byId(cur)?.title, more: true, fn: showNow }] : []),
  { t: "Playlists", sub: String(lists.length || ""), more: true, fn: go(playlists) },
  { t: "Tous les sons", sub: String(tracks.length || ""), more: true, fn: go(songs(null)) },
  { t: busy ? "Ajout en cours…" : "Coller un lien TikTok", fn: () => paste(null) },
  { t: session ? "Session en cours" : "Session coupée", more: true, fn: () => (session ? menu.open(running) : tracks.length ? menu.open(lengths) : tell("Aucun son", "Ajoute d'abord un son.")) },
  { t: "Ambiance", sub: amb ? MODES[amb] : "", more: true, fn: () => menu.open(moods, Object.keys(MODES).indexOf(amb)) },
  { t: "Modèle", sub: model, more: true, fn: () => menu.open(models(), Object.keys(MODELS).indexOf(model)) },
  ...(skin.tint ? [{ t: "Couleur", sub: color, more: true, fn: () => menu.open(paints(), Object.keys(COLORS).indexOf(color)) }] : []),
  { t: "Réglages", more: true, fn: go(settings) }] });
const playlists = () => ({ title: "Playlists", items: [
  ...lists.map((l) => ({ t: l.name, sub: String(shown(l.id).length), more: true, mark: false, fn: go(songs(l.id)), hold: go(edit(l)) })),
  { t: "Nouvelle playlist", more: true, fn: go(naming((n) => newList(n).then((l) => { menu.back(); menu.open(songs(l.id)); }))) }] });
const songs = (id) => () => {
  const l = listOf(id), items = shown(id);
  return { title: l ? l.name : "Tous les sons", note: items.length ? "" : l ? "Playlist vide. Colle un lien ici, ou maintiens le centre sur un son pour l'ajouter." : "Dans TikTok : Partager, puis Copier le lien. Ensuite, colle-le ici.", items: [
    ...(items.length ? [{ t: shuffle ? "Tout lire en aléatoire" : "Tout lire", fn: () => { start(id); showNow(); } }] : []),
    ...items.map((t) => ({ t: t.title, img: t.img, mark: t.id === cur, fn: () => { if (t.id !== cur || from !== id) start(id, t.id); showNow(); }, hold: go(track(t.id)) })),
    { t: busy ? "Ajout en cours…" : "Coller un lien TikTok", fn: () => paste(l) },
    ...(l ? [{ t: "Modifier la playlist", more: true, fn: go(edit(l)) }] : [])] };
};
const track = (id) => () => { const t = byId(id); return { title: t?.title || "Son", items: t ? [
  { t: "Ajouter à une playlist", more: true, fn: go(choose(id)) },
  { t: shuffle ? "Aléatoire : activé" : "Aléatoire : coupé", on: shuffle, fn: () => { setShuffle(); redraw(); } },
  { t: "Supprimer le son", more: true, fn: () => sure("Supprimer ?", "Supprimer", async () => { await del(t); menu.back(2); }, "Le son sera effacé de l'iPhone.") }] : [] }; };
const choose = (id) => () => ({ title: "Ajouter à", items: [
  ...lists.map((l) => ({ t: l.name, on: l.ids.includes(id), fn: () => toggleIn(l, id) })),
  { t: "Nouvelle playlist", more: true, fn: go(naming((n) => newList(n, [id]).then(() => menu.back()))) }] });
const edit = (l) => () => ({ title: l.name, items: [
  { t: "Renommer", more: true, fn: go(naming(async (n) => { l.name = n; await saveList(l); menu.back(); })) },
  { t: "Supprimer la playlist", more: true, fn: () => sure("Supprimer ?", "Supprimer", async () => {
    await write((_, p) => p.delete(l.id)); lists = lists.filter((x) => x !== l); if (from === l.id) { from = l.id + "#"; } menu.back(9); menu.open(playlists);
  }, "Les sons restent dans Tous les sons.") }] });
const naming = (done) => () => ({ title: "Nom", items: [{ t: "Écrire à la bague", more: true, fn: () => menu.open(writer(done)) }, ...["Chill", "Sport", "Nuit", "Voiture", "Triste", "Soirée", "Focus", "Souvenirs"].filter((n) => !lists.some((l) => l.name === n)).map((n) => ({ t: n, fn: () => done(n) }))] });
const writer = (done) => { // saisie d'un nom lettre par lettre
  const keys = ["Valider", "Effacer", "Espace", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZÉÈÀÇ0123456789'&-!"]; let k = 3, name = "";
  const esc = (x) => x.replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;")), at = (i) => esc(keys[(i + keys.length) % keys.length]);
  return () => ({ title: "Écrire le nom", note: "Tourne pour choisir, centre pour ajouter, puis Valider.",
    html: `<div class="wn">${esc(name)}<i></i></div><div class="wk">${[-3, -2, -1, 0, 1, 2, 3].map((d) => `<span class="d${Math.abs(d)}${keys[(k + d + keys.length) % keys.length].length > 1 ? " w" : ""}">${at(k + d)}</span>`).join("")}</div>`,
    wheel: (n) => { k = (k + n + keys.length) % keys.length; redraw(); },
    pick: () => { const c = keys[k]; if (c === "Valider") { if (name.trim()) { menu.back(); done(name.trim()); } return; } if (c === "Effacer") name = name.slice(0, -1); else if (name.length < 24) name += c === "Espace" ? " " : name && !name.endsWith(" ") ? c.toLowerCase() : c; redraw(); } });
};
const lengths = () => ({ title: "Session coupée", note: "Pour bloquer les autres apps, lance l'Accès guidé : 3 appuis sur le bouton latéral.", items: [25, 45, 60].map((n) => ({ t: `${n} min`, more: true, fn: () => (lists.some((l) => shown(l.id).length) ? menu.open(withList(n)) : begin(n, null)) })) });
const withList = (n) => () => ({ title: `${n} min avec`, items: [{ t: "Tous les sons", fn: () => { menu.back(2); begin(n, null); } }, ...lists.filter((l) => shown(l.id).length).map((l) => ({ t: l.name, fn: () => { menu.back(2); begin(n, l.id); } }))] });
const running = () => ({ title: "Session en cours", items: [{ t: "Continuer", fn: () => { menu.back(); showNow(); } }, { t: "Arrêter la session", fn: () => { quit(); menu.back(); } }], note: session ? `Il reste ${Math.ceil(remain() / 60)} min.` : "" });
const moods = () => ({ title: "Ambiance", items: [...Object.entries(MODES).map(([k, n]) => ({ t: n, on: k === amb, fn: () => { setAmb(k); redraw(); } })), { t: "Bruit de fond", on: hum, fn: () => { hum = !hum; localStorage.setItem("hum", hum ? "1" : "0"); if (amb) remix(); redraw(); } }] });
const models = () => { // le modèle change sous les yeux pendant qu'on tourne ; le centre le garde
  for (const n in MODELS) { const l = look(n, "#fff"); for (const u of [l.tex, ...l.ring]) new Image().src = u; }
  const make = () => ({ title: "Modèle", live: (it) => { model = it.t; paint(); }, items: Object.keys(MODELS).map((n) => ({ t: n, on: n === (localStorage.getItem("model") || "Studio"), fn: () => { localStorage.setItem("model", n); kept(); paint(); meta(); if (skin.tint) menu.open(paints(), Object.keys(COLORS).indexOf(color)); else redraw(); } })) });
  make.leave = () => { kept(); paint(); }; return make;
};
const paints = () => { // la couleur change sous les yeux pendant qu'on tourne ; elle n'est gardée qu'avec le centre
  const saved = () => { kept(); paint(); };
  const make = () => ({ title: "Couleur", live: (it) => { color = it.t; paint(); }, items: Object.entries(COLORS).map(([n, c]) => ({ t: n, dot: c, on: n === (localStorage.getItem("color") || "Noir"), more: n === "Perso", fn: () => { localStorage.setItem("color", n); saved(); meta(); if (n === "Perso") menu.open(shade()); else redraw(); } })) });
  make.leave = saved; return make;
};
const shade = () => {
  let h = +(localStorage.getItem("hue") || 320), l = +(localStorage.getItem("light") || 62), part = 0;
  const put = () => { COLORS.Perso = `hsl(${h}, ${l > 88 || l < 24 ? 25 : 62}%, ${l}%)`; color = "Perso"; paint(); };
  const make = () => ({ title: part ? "Clarté" : "Teinte", note: part ? "Tourne pour éclaircir ou foncer, centre pour finir." : "Tourne pour changer la teinte, centre pour continuer.", html: `<div class="hu" style="--c:${COLORS.Perso};--x:${part ? (l - 15) / 80 : h / 360}" data-p="${part}"><b></b><i></i></div>`,
    wheel: (n) => { if (part) l = Math.max(15, Math.min(95, l + n * 4)); else h = (h + n * 8 + 360) % 360; put(); redraw(); }, pick: () => { if (part++) { menu.back(); meta(); } else redraw(); } });
  make.leave = () => { localStorage.setItem("hue", h); localStorage.setItem("light", l); localStorage.setItem("custom", COLORS.Perso); }; put(); return make;
};
const settings = () => ({ title: "Réglages", items: [
  { t: "Lecture aléatoire", on: shuffle, fn: () => { setShuffle(); redraw(); } },
  { t: "Mode veille", on: rest, fn: () => { rest = !rest; localStorage.setItem("rest", rest ? "1" : "0"); idle(); redraw(); } },
  { t: "Clics et craquement", on: fx, fn: () => { fx = !fx; localStorage.setItem("fx", fx ? "1" : "0"); if (fx) tap(); refresh(); redraw(); } },
  { t: "Masquer la batterie", on: cap, fn: () => { cap = !cap; localStorage.setItem("cap", cap ? "1" : "0"); paint(); redraw(); } },
  { t: "À propos", more: true, fn: () => tell(`Version ${VERSION}`, `${many(tracks.length, "son")}. Écran verrouillé : ${artState}.`) }] });
const quick = () => ({ title: "Raccourcis", items: [...(cur ? [{ t: playing() ? "Pause" : "Lecture", fn: () => { toggle(); redraw(); } }, { t: "En lecture", more: true, fn: () => { menu.back(); showNow(); } }] : []), { t: "Aléatoire", on: shuffle, fn: () => { setShuffle(); redraw(); } }, { t: "Fermer", fn: () => menu.back() }] });
function options() { // appui long au centre
  if (!menu.shown) { if (!cur) return; if (!menu.depth()) menu.open(home); menu.open(track(cur)); } else if (!menu.hold() && menu.title() !== "Raccourcis") menu.open(quick);
}

tracks = (await req(db.transaction("t").objectStore("t").getAll())).sort((x, y) => x.added - y.added).map(hydrate);
lists = (await req(db.transaction("p").objectStore("p").getAll())).sort((x, y) => x.added - y.added);
menu.open(home); lcd(); icons(); weather(); idle();
if (!calm.matches) $("sheen").animate([{ transform: "translateX(-110%)" }, { transform: "translateX(110%)" }], { duration: 1300, delay: 250, easing: "ease-in-out" });
if ("serviceWorker" in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !playing() && !busy && !session) location.reload(); });
  navigator.serviceWorker.register("/sw.js").then((g) => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") g?.update()?.catch(() => {}); }));
}
