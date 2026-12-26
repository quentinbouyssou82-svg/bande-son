// Menus affichés sur l'écran du baladeur : pile d'écrans, sélection à la bague, validation au centre.
// Un écran est une fonction qui rend { title, items, note } ou un écran libre { title, html, wheel, pick }.
// Élément : { t, sub, fn, more, on, img, dot, mark, hold }.
export function createMenu(box, { changed, still }) {
  const stack = []; let shown = false, first = 0, view = null, live = -1;
  const head = document.createElement("div"), body = document.createElement("div"), note = document.createElement("p"), bar = document.createElement("i");
  head.className = "mh"; body.className = "mb"; note.className = "mn"; bar.className = "ms"; box.append(head, body, note, bar);
  const top = () => stack[stack.length - 1];
  const ROW = 42;
  function draw() {
    const s = top(); if (!s) return; view = s.make(); head.textContent = view.title; note.textContent = view.note || ""; note.hidden = !view.note; bar.hidden = true;
    if (view.html !== undefined) { body.innerHTML = view.html; view.after?.(body); return; }
    const n = view.items.length; s.sel = Math.max(0, Math.min(n - 1, s.sel));
    const room = Math.max(1, Math.floor(body.clientHeight / ROW)); // seules les lignes visibles existent
    first = Math.max(0, Math.min(s.first ?? 0, n - room)); if (s.sel < first) first = s.sel; if (s.sel >= first + room) first = s.sel - room + 1; s.first = first;
    body.replaceChildren(...view.items.slice(first, first + room).map((it, k) => {
      const i = first + k, b = document.createElement("button"); b.className = "mr" + (i === s.sel ? " sel" : ""); b.tabIndex = -1; if (i === s.sel) b.setAttribute("aria-current", "true");
      if (it.img) { const m = document.createElement("img"); m.src = it.img; m.alt = ""; b.append(m); }
      if (it.dot) { const d = document.createElement("i"); d.className = "md"; d.style.background = it.dot; b.append(d); }
      const t = document.createElement("span"); t.className = "mt"; t.textContent = it.t; b.append(t);
      if (it.sub) { const u = document.createElement("span"); u.className = "mu"; u.textContent = it.sub; b.append(u); }
      const e = it.on !== undefined ? (it.on ? "●" : "○") : it.mark ? "♪" : it.more ? "›" : ""; if (e) { const x = document.createElement("span"); x.className = "me"; x.textContent = e; b.append(x); }
      if (it.on !== undefined) b.setAttribute("aria-pressed", it.on);
      b.onclick = () => { s.sel = i; draw(); pick(); }; return b;
    }));
    if (n > room) { bar.hidden = false; bar.style.height = (room / n) * 100 + "%"; bar.style.setProperty("--y", first / n); }
    if (live !== s.sel) { live = s.sel; if (view.live) { view.live(view.items[s.sel]); if (Math.max(1, Math.floor(body.clientHeight / ROW)) !== room) draw(); } }
  }
  const slide = (d) => { live = -1; draw(); if (!still()) body.animate([{ transform: `translateX(${d * 40}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 170, easing: "ease-out" }); changed(); };
  function open(make, sel = 0) { stack.push({ make, sel }); show(); slide(1); }
  function back(n = 1) { while (n-- && stack.length > 1) { const s = stack.pop(); s.make.leave?.(); } slide(-1); }
  function pick() { if (view.pick) return view.pick(); const it = view.items[top().sel]; return it?.fn?.(); }
  function show() { if (!shown) { shown = true; box.classList.add("in"); draw(); } changed(); }
  function hide() { if (!shown) return; top()?.make.leave?.(); shown = false; box.classList.remove("in"); changed(); }
  addEventListener("resize", () => shown && draw());
  return {
    open, back, pick, show, hide, draw: () => shown && draw(), depth: () => stack.length, get shown() { return shown; },
    size: () => view?.items?.length || 0, title: () => view?.title,
    move(n) { if (view.wheel) { view.wheel(n); return true; } const s = top(), k = Math.max(0, Math.min(view.items.length - 1, s.sel + n)); if (k === s.sel) return false; s.sel = k; draw(); return true; },
    hold() { const it = view.items?.[top().sel]; if (it?.hold) { it.hold(); return true; } return false; },
  };
}
