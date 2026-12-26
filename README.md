# Bande-son

Playlist personnelle des sons de vidéos TikTok, installable sur iPhone et lisible hors ligne.

- `public/` : l'app servie telle quelle. `public/app.js` est généré, ne pas l'éditer.
- `src/app.js` : source de l'app. Après modification : `npm i && npm run bundle`, puis changer la version du cache (`C`) dans `public/sw.js` et `VERSION` dans `src/app.js`.
- `api/tik.js` : fonction Vercel qui lit le lien TikTok (repli sur tikwm.com) et relaie le fichier.
- `tools/metal.py` : génère les textures métal `public/*.webp`.
- `src/level.js` : égalisation du volume ; `src/sfx.js` : clics et craquement ; `src/portrait.js` : image de l'écran verrouillé.
- `src/ambience.js` : ambiances (effets visuels et bruit de fond).
- `src/spotify.js` et `/spotify` : « Platine », télécommande de l'app Spotify, séparée du reste. `public/spotify.html` est généré par `tools/spotify.mjs` depuis `public/index.html`. Son propre `VERSION` est dans `src/spotify.js`.
- `src/menu.js` : moteur des menus affichés sur l'écran du baladeur ; les écrans eux-mêmes sont à la fin de `src/app.js`.
