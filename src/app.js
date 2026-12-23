import { Input, Output, Conversion, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat } from "mediabunny";
import { level, envAt } from "./level.js";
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
const hydrate = (t) => ({ id: t.id, title: t.title, author: t.author, added: t.added, audio: t.audio, src: URL.createObjectURL(t.audio), img: t.cover ? URL.createObjectURL(t.cover) : ICON });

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
function meta() {
  const t = byId(cur); if (!t || !("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.author, album: listOf(from)?.name || "Bande-son", artwork: [{ src: t.img }] });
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
const cache = new Map(); // id -> { p: promesse, r: résultat }
async function bake(t) {
  const raw = { url: t.src, fade: 0 };
  try {
    const input = new Input({ source: new BlobSource(t.audio), formats: ALL_FORMATS });
    if ((await input.computeDuration()) > MAX) return raw; // trop de mémoire en PCM
    const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await t.audio.arrayBuffer());
    const len = buf.length, ch = Math.min(2, buf.numberOfChannels), fade = Math.min(FADE, buf.duration / 4), n = Math.floor(fade * RATE);
    const chs = Array.from({ length: ch }, (_, c) => buf.getChannelData(c)), { gain, env } = level(chs, RATE);
    const pcm = new Int16Array(len * ch);
    for (let c = 0; c < ch; c++) {
      const d = chs[c];
      for (let i = 0; i < len; i++) {
        const e = Math.min(i, len - 1 - i), g = e < n ? Math.sin((e / n) * Math.PI / 2) : 1;
        pcm[i * ch + c] = Math.max(-1, Math.min(1, d[i] * gain * envAt(env, i))) * g * 32767;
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
const toggleView = () => (cur && from === view ? toggle() : start(view));
const next = () => step(1), prev = () => (a.currentTime > 3 ? (a.currentTime = 0) : step(-1));
function state() { icons(); if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing() ? "playing" : "paused"; }
els.forEach((e) => {
  const on = (k, f) => e.addEventListener(k, () => { if (e === a && !pending) f(); });
  on("ended", () => play(ahead()));
  on("playing", () => { meta(); position(); trim(); prep(ahead()); });
  on("seeked", position); on("play", state); on("pause", () => { if (!a.ended) state(); });
  on("timeupdate", () => { tick(); cross(); }); on("durationchange", tick);
});
for (const [k, f] of Object.entries({ play: resume, pause, stop: pause, nexttrack: next, previoustrack: prev, seekto: (d) => { a.currentTime = d.seekTime; } }))
  try { navigator.mediaSession.setActionHandler(k, f); } catch {}
const time = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
function tick() {
  const d = a.duration || 0, s = seeking ? ($("seek").value / 1000) * d : a.currentTime, p = d ? (s / d) * 100 : 0;
  if (!seeking) $("seek").value = p * 10;
  $("seek").style.setProperty("--p", p + "%"); $("bar").style.setProperty("--p", p + "%");
  $("cur").textContent = time(s); $("dur").textContent = time(d);
}
$("seek").oninput = () => { seeking = true; tick(); };
$("seek").onchange = () => { if (a.duration) a.currentTime = ($("seek").value / 1000) * a.duration; seeking = false; };

/* --- affichage --- */
function icons() {
  const p = playing() ? PAUSE : PLAY, l = playing() ? "Pause" : "Lecture";
  const here = playing() && from === view;
  $("main").innerHTML = svg(here ? PAUSE : PLAY, 26); $("main").ariaLabel = here ? "Pause" : "Lecture";
  all(".sh").forEach((b) => { b.classList.toggle("on", shuffle); b.setAttribute("aria-pressed", shuffle); });
  all(".pp").forEach((b) => { b.innerHTML = svg(p, 30); b.ariaLabel = l; });
}
function now() {
  const t = byId(cur); $("mini").hidden = !t; if (!t) return $("full").classList.remove("up");
  all(".c").forEach((e) => (e.src = t.img)); all(".ti").forEach((e) => (e.textContent = t.title)); all(".au").forEach((e) => (e.textContent = t.author));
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
function sheet(title, build) {
  const draw = () => {
    $("shT").textContent = title;
    $("shL").replaceChildren(...build().map(([text, fn, on]) => {
      const b = document.createElement("button"); b.textContent = text;
      if (on !== undefined) { b.className = on ? "ck on" : "ck"; b.setAttribute("aria-pressed", on); }
      b.onclick = async () => { if ((await fn()) === true) draw(); else $("sheet").close(); };
      return b;
    }));
  };
  draw(); $("sheet").showModal();
}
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
  $("empty").hidden = items.length > 0; $("main").hidden = $("sh1").hidden = !items.length;
  $("empty").innerHTML = l && tracks.length ? "Playlist vide.<br>Colle un lien, ou touche ••• à côté d'un son dans Tous les sons." : "Dans TikTok : Partager, puis Copier le lien.<br>Reviens ici et touche le bouton Coller.";
  const chip = (text, on, fn) => { const b = document.createElement("button"); b.textContent = text; if (on) { b.className = "on"; b.setAttribute("aria-current", "true"); } b.onclick = fn; return b; };
  $("chips").replaceChildren(chip("Tous les sons", !l, () => { view = null; render(); }),
    ...lists.map((x) => chip(x.name, x === l, () => { view = x.id; render(); })),
    chip("+ Playlist", false, async () => { const n = await newList(); if (n) { view = n.id; render(); $("chips").scrollLeft = 1e5; } }));
  $("list").replaceChildren(...items.map((t) => {
    const li = document.createElement("li"); li.className = t.id === cur ? "on" : "";
    li.innerHTML = `<button class="t"><img alt=""><span class="x"><b></b><span></span></span></button><button class="del" aria-label="Options">${svg("M5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z", 22)}</button>`;
    li.querySelector("img").src = t.img; li.querySelector("b").textContent = t.title; li.querySelector(".x span").textContent = t.author;
    li.querySelector(".t").onclick = () => start(view, t.id); li.querySelector(".del").onclick = () => trackMenu(t);
    return li;
  }));
  icons();
}
$("main").onclick = toggleView; all(".sh").forEach((b) => (b.onclick = setShuffle)); $("lm").onclick = () => listMenu(listOf(view));
$("sheet").onclick = (e) => { if (e.target === $("sheet")) $("sheet").close(); }; all(".pp").forEach((b) => (b.onclick = toggle));
$("next").onclick = next; $("prev").onclick = prev;
$("open").onclick = () => $("full").classList.add("up"); $("close").onclick = () => $("full").classList.remove("up");

tracks = (await req(db.transaction("t").objectStore("t").getAll())).sort((x, y) => x.added - y.added).map(hydrate);
lists = (await req(db.transaction("p").objectStore("p").getAll())).sort((x, y) => x.added - y.added);
render(); label();
if ("serviceWorker" in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !playing() && !busy) location.reload(); });
  navigator.serviceWorker.register("/sw.js");
}
