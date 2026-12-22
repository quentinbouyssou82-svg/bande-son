import { Input, Output, Conversion, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat } from "mediabunny";
const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s);
const a = $("a"), ICON = "/icon-512.png";
const svg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const PLAY = "M7 4v16l13-8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
let tracks = [], cur = null, busy = false, seeking = false;

/* --- stockage local --- */
const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const db = await (() => { const r = indexedDB.open("bande-son", 1); r.onupgradeneeded = () => r.result.createObjectStore("t", { keyPath: "id" }); return req(r); })();
const write = (fn) => new Promise((ok, ko) => { const tx = db.transaction("t", "readwrite"); fn(tx.objectStore("t")); tx.oncomplete = ok; tx.onerror = tx.onabort = () => ko(tx.error || new Error("stockage plein")); });
// Les URL sont créées à l'avance : écran verrouillé, iOS exige un enchaînement synchrone.
const hydrate = (t) => ({ id: t.id, title: t.title, author: t.author, added: t.added, src: URL.createObjectURL(t.audio), img: t.cover ? URL.createObjectURL(t.cover) : ICON });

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
  if (tracks.some((t) => t.id === i.id)) return null;
  const blob = await (await call({ media: i.src, c: i.cookie })).blob();
  const audio = await toAudio(blob);
  const cover = i.cover ? await call({ media: i.cover, c: "" }).then((r) => r.blob()).catch(() => null) : null;
  return { id: i.id, title: i.title || "Sans titre", author: i.author, audio, cover, added: Date.now() };
}
async function add(text) {
  const urls = [...new Set(text.match(/https?:\/\/[^\s]*tiktok\.com\/[^\s]+/g) || [])];
  if (!urls.length) return say("Aucun lien TikTok trouvé.", true);
  busy = true; label(); $("url").value = "";
  let ok = 0, dup = 0; const bad = [];
  for (const [n, url] of urls.entries()) {
    say(urls.length > 1 ? `Téléchargement ${n + 1}/${urls.length}…` : "Téléchargement…");
    try {
      let t;
      try { t = await grab(url, "direct"); } catch { t = await grab(url, "tikwm"); }
      if (!t) { dup++; continue; }
      await write((s) => s.put(t));
      tracks.push(hydrate(t)); ok++; render();
    } catch (e) { bad.push(url); say(e.message, true); if (urls.length === 1) $("url").value = url; }
  }
  busy = false; label();
  if (bad.length) { if (urls.length > 1) { say(`${ok} ajouté(s), ${bad.length} en échec.`, true); $("url").value = bad.join(" "); } }
  else say(ok ? "Ajouté, disponible hors ligne." : dup ? "Déjà dans la playlist." : "");
}
const label = () => { $("go").disabled = busy; $("go").textContent = $("url").value.trim() ? "Ajouter" : "Coller"; };
$("url").oninput = label;
$("f").onsubmit = async (e) => {
  e.preventDefault(); if (busy) return;
  let v = $("url").value.trim();
  if (!v) { try { v = await navigator.clipboard.readText(); } catch { return $("url").focus(); } }
  $("url").blur(); navigator.storage?.persist?.(); add(v);
};

/* --- lecture --- */
const idx = () => tracks.findIndex((t) => t.id === cur);
function play(i) {
  const t = tracks[(i + tracks.length) % tracks.length]; if (!t) return;
  cur = t.id; a.src = t.src; a.play().catch(() => {});
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.author, album: "Bande-son", artwork: [{ src: t.img, sizes: "512x512" }] });
  now(); render();
}
const toggle = () => { if (!cur) play(0); else if (a.paused) a.play().catch(() => {}); else a.pause(); };
const next = () => play(idx() + 1), prev = () => (a.currentTime > 3 ? (a.currentTime = 0) : play(idx() - 1));
a.onended = next;
a.onplay = a.onpause = () => { icons(); if ("mediaSession" in navigator) navigator.mediaSession.playbackState = a.paused ? "paused" : "playing"; };
for (const [k, f] of Object.entries({ play: () => a.play(), pause: () => a.pause(), nexttrack: next, previoustrack: prev, seekto: (d) => { a.currentTime = d.seekTime; } }))
  try { navigator.mediaSession.setActionHandler(k, f); } catch {}
const time = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
function tick() {
  const d = a.duration || 0, s = seeking ? ($("seek").value / 1000) * d : a.currentTime, p = d ? (s / d) * 100 : 0;
  if (!seeking) $("seek").value = p * 10;
  $("seek").style.setProperty("--p", p + "%"); $("bar").style.setProperty("--p", p + "%");
  $("cur").textContent = time(s); $("dur").textContent = time(d);
}
a.ontimeupdate = a.ondurationchange = tick;
$("seek").oninput = () => { seeking = true; tick(); };
$("seek").onchange = () => { if (a.duration) a.currentTime = ($("seek").value / 1000) * a.duration; seeking = false; };

/* --- affichage --- */
function icons() {
  const p = a.paused ? PLAY : PAUSE, l = a.paused ? "Lecture" : "Pause";
  $("main").innerHTML = svg(p, 26); $("main").ariaLabel = l;
  all(".pp").forEach((b) => { b.innerHTML = svg(p, 30); b.ariaLabel = l; });
}
function now() {
  const t = tracks[idx()]; $("mini").hidden = !t; if (!t) return $("full").classList.remove("up");
  all(".c").forEach((e) => (e.src = t.img)); all(".ti").forEach((e) => (e.textContent = t.title)); all(".au").forEach((e) => (e.textContent = t.author));
}
async function del(t) {
  if (!confirm(`Supprimer « ${t.title.slice(0, 60)} » ?`)) return;
  await write((s) => s.delete(t.id));
  if (t.id === cur) { a.pause(); a.removeAttribute("src"); a.load(); cur = null; }
  tracks = tracks.filter((x) => x !== t); now(); render();
}
function render() {
  $("count").textContent = tracks.length + (tracks.length > 1 ? " titres" : " titre");
  $("empty").hidden = tracks.length > 0; $("main").hidden = !tracks.length;
  $("list").replaceChildren(...tracks.map((t, i) => {
    const li = document.createElement("li"); li.className = t.id === cur ? "on" : "";
    li.innerHTML = `<button class="t"><img alt=""><span class="x"><b></b><span></span></span></button><button class="del" aria-label="Supprimer">${svg("m12 10.600 5.300-5.300 1.400 1.400L13.400 12l5.300 5.300-1.400 1.400L12 13.400l-5.300 5.300-1.400-1.400L10.600 12 5.300 6.700l1.400-1.400z", 20)}</button>`;
    li.querySelector("img").src = t.img; li.querySelector("b").textContent = t.title; li.querySelector(".x span").textContent = t.author;
    li.querySelector(".t").onclick = () => play(i); li.querySelector(".del").onclick = () => del(t);
    return li;
  }));
}
$("main").onclick = toggle; all(".pp").forEach((b) => (b.onclick = toggle));
$("next").onclick = next; $("prev").onclick = prev;
$("open").onclick = () => $("full").classList.add("up"); $("close").onclick = () => $("full").classList.remove("up");

tracks = (await req(db.transaction("t").objectStore("t").getAll())).sort((x, y) => x.added - y.added).map(hydrate);
render(); icons();
navigator.serviceWorker?.register("/sw.js");
