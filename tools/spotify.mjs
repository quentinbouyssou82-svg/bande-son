// Fabrique public/spotify.html à partir du baladeur de public/index.html : un seul design à entretenir.
import fs from "fs";
const src = fs.readFileSync("public/index.html", "utf8"), cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error("repère absent : " + a); return src.slice(i, j); };
const css = cut("<style>", "</style>").slice(7); let player = cut('<div class="mini"', '<audio id="a"');
const swap = (a, b) => { if (!player.includes(a)) throw new Error("repère absent : " + a); player = player.replace(a, b); };
swap('<div class="spin"><img alt=""></div></div><img class="sleeve" alt=""></div>', '<div class="spin"><i></i></div></div></div><img id="cov" alt="">');
swap(/<input type="range" id="seek".*?>/.exec(player)[0], ""); swap('<span id="left" hidden></span>', ""); swap('<span id="dur">', '<span>Spotify</span><span id="dur">');
const shuffle = /<button class="sh" id="sh1".*?<\/button>/s.exec(src)[0];
fs.writeFileSync("public/spotify.html", `<!DOCTYPE html>
<!-- Fichier généré par tools/spotify.mjs, ne pas éditer -->
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Platine</title><link rel="manifest" href="/spotify.webmanifest"><link rel="apple-touch-icon" href="/platine-180.png"><link rel="icon" href="/platine-180.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Platine"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="theme-color" content="#121212">
<style>${css}
body{background:linear-gradient(#5a3218,#121212 340px) no-repeat}
.big{background:#ff8a35}li.on b{color:#ff9a4d}.ck.on:after{background:#ff8a35}.cl.on .sw{box-shadow:0 0 0 2px #282828,0 0 0 4px #ff8a35}.mini{background:#4d2f1c}
.t img,.mini img{object-fit:contain;background:none}
/* pochette Spotify : intacte, au-dessus du vinyle, de la vitre et des ambiances */
#cov{position:absolute;z-index:6;left:calc(50% - var(--s)*.7);top:calc(50% - var(--s)/2);width:var(--s);height:var(--s);object-fit:contain;border-radius:4px}#cov:not([src]),.zz #cov{visibility:hidden}
.spin i{width:38%;height:38%;border-radius:50%;background:radial-gradient(circle at 50% 24%,#3a1a08 5%,#0000 6%),radial-gradient(circle,#ff9a4d,#d2551a)}
.swap .rec{transform:translateX(3%)!important;transition-duration:.35s}.zz .rec{transform:translateX(18%)}
.jog button:disabled{opacity:.35}.jog{touch-action:auto}#knurl{transition:transform .27s linear}
#setup p,#setup li{color:#d0d0d0;margin:0 0 14px}#setup ol{padding-left:20px;margin:0}#setup li{display:list-item}#setup a{color:#ffb27a}
#setup code{display:block;background:#2a2a2a;border-radius:6px;padding:12px;margin:8px 0;overflow-wrap:anywhere;color:#fff}
#setup input{width:100%;height:48px;border:0;border-radius:6px;background:#2a2a2a;color:#fff;font:16px ui-monospace,Menlo,monospace;padding:0 14px;margin-bottom:12px}
.wide{display:block;width:100%;height:52px;border-radius:26px;background:#fff;color:#000;font-weight:700;margin-bottom:12px}.link{min-height:44px;color:#ffb27a}
#back{min-height:44px;margin:-14px 0 6px;font-weight:600}#site{display:block;min-height:44px;margin:20px auto 0;color:#b3b3b3;font-size:14px;text-decoration:underline}
</style></head><body>
<main id="setup" hidden><h1>Platine</h1><p style="margin-top:8px">Ton baladeur pilote l'app Spotify. Il faut Spotify Premium.</p>
<div id="step1"><ol><li>Ouvre <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a> et crée une app. Coche <b>Web API</b>.</li><li>Dans <b>Redirect URI</b>, colle cette adresse :<code id="uri"></code><button class="link" id="copy">Copier l'adresse</button></li><li>Copie le <b>Client ID</b> et colle-le ici. Ne partage jamais le Client Secret : il ne sert pas.</li></ol>
<form id="idf"><input id="cid" aria-label="Client ID" placeholder="Client ID" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="64"><button class="wide">Continuer</button></form></div>
<div id="step2" hidden><button class="wide" id="login">Se connecter à Spotify</button><button class="link" id="redo">Changer de Client ID</button></div></main>
<div id="home" hidden><button id="back" hidden>‹ Playlists</button><div class="head"><div class="hx"><h1 id="name"></h1><p class="sub"><span id="count"></span></p></div>${shuffle}<button class="big" id="main" aria-label="Lecture"></button></div></div>
<p id="msg" role="status"></p><ul id="list"></ul><button id="site">Contenu fourni par Spotify · Ouvrir Spotify</button>
${player}<script type="module" src="/spotify.js"></script></body></html>
`);
