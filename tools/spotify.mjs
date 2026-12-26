// Fabrique public/spotify.html à partir de public/index.html : un seul baladeur à entretenir.
import fs from "fs";
let s = fs.readFileSync("public/index.html", "utf8");
const swap = (a, b) => { const n = s.replace(a, () => b); if (n === s) throw new Error("repère absent : " + a); s = n; };
swap("<!DOCTYPE html>", "<!DOCTYPE html>\n<!-- Fichier généré par tools/spotify.mjs, ne pas éditer -->");
swap("<title>Bande-son</title>", "<title>Platine</title>"); swap('content="Bande-son"', 'content="Platine"'); swap("/manifest.webmanifest", "/spotify.webmanifest");
s = s.replaceAll("/icon-180.png", "/platine-180.png"); swap(/<audio id="a".*<\/audio>/, ""); swap("/app.js", "/spotify.js");
swap('<div class="spin"><img alt=""></div></div><img class="sleeve" alt=""></div>', '<div class="spin"><i></i></div></div></div><img id="cov" alt="">');
swap('<span id="left" hidden></span>', ""); swap(/<input type="range" id="seek".*?>/, ""); swap('<span id="dur">', '<span>Spotify</span><span id="dur">');
swap("</style>", `/* pochette Spotify : intacte, jamais animée, au-dessus de la vitre et des ambiances */
#cov{position:absolute;z-index:6;left:calc(50% - var(--s)*.7);top:calc(50% - var(--s)/2);width:var(--s);height:var(--s);object-fit:contain;border-radius:4px}#cov:not([src]),.zz #cov,.list #cov{visibility:hidden}
.mr img{object-fit:contain}.spin i{width:38%;height:38%;border-radius:50%;background:radial-gradient(circle at 50% 24%,#0009 5%,#0000 6%),var(--acc)}
.swap .rec{transform:translateX(3%)!important;transition-duration:.35s}.zz .rec{transform:translateX(18%)}.jog button:disabled{opacity:.35}#knurl{transition:transform .27s linear}
</style>`);
fs.writeFileSync("public/spotify.html", s);
