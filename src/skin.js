// Couleurs du baladeur, communes aux deux apps.
export const COLORS = { Noir: "#3b3c41", Graphite: "#7d8088", Gris: "#e4e7ec", Champagne: "#f0e2c8", Or: "#e3b75c",
  Cuivre: "#cf7d52", Orange: "#ee7a35", Rouge: "#c04a42", Bordeaux: "#7c2a3c", Rose: "#f0a3b8",
  Violet: "#8b6cc4", Lavande: "#c3b5ea", Nuit: "#2f4270", Bleu: "#5f8cc4", Ciel: "#a5d3ee",
  Turquoise: "#48b3ab", Menthe: "#b2e2c6", Vert: "#4d8a5e", Noyer: "#7b4a2a", Perso: localStorage.getItem("custom") || "#ff5fa2" };

// Écrans : accent, texte, fond clair, fond sombre, texte sur la sélection.
const SCREENS = {
  ambre: ["#ff8a35", "#ffbe78", "#24170d", "#0c0704", "#1c0d03"], vert: ["#4fe67c", "#a9ffc0", "#0c2012", "#030a05", "#04140a"], rouge: ["#ff3f3f", "#ffb5ad", "#240b0b", "#0a0303", "#1c0202"],
  bleu: ["#4db8ff", "#bfe6ff", "#0b1a2a", "#03080f", "#021120"], rose: ["#ff4fd8", "#a5f4ff", "#1d0a2e", "#07030f", "#1b0218"], papier: ["#b5532a", "#2b1d12", "#f6ecd8", "#e0d0b2", "#fff6e6"],
};
// Modèles : façade, finition de la bague, écran, teinte au choix, forme (classe CSS).
export const MODELS = {
  Studio: { tex: "plate", fin: "", scr: "ambre", tint: true, cls: "vis" }, Noyer: { tex: "wood", fin: "-or", scr: "ambre", cls: "vis haut fentes" }, Carbone: { tex: "carbon", fin: "-noir", scr: "rouge", cls: "net" },
  Cuir: { tex: "leather", fin: "-or", scr: "papier", cls: "coussin" }, Marbre: { tex: "marble", fin: "-or", scr: "papier", cls: "nu net" }, "Or massif": { tex: "gold", fin: "-noir", scr: "ambre", cls: "nu haut" },
  Terrain: { tex: "field", fin: "-noir", scr: "vert", cls: "vis fentes epais" }, Bonbon: { tex: "candy", fin: "-blanc", scr: "bleu", tint: true, cls: "rond" }, Néon: { tex: "neon", fin: "-noir", scr: "rose", cls: "nu net lueur" }, Galaxie: { tex: "galaxy", fin: "", scr: "bleu", cls: "nu rond" },
};
export function look(name, tint) {
  const m = MODELS[name], [acc, hi, bg, bg2, ink] = SCREENS[m.scr], dark = m.fin === "-noir";
  return { ...m, acc, hi, bg, bg2, ink, paper: m.scr === "papier", body: m.tint ? tint : "#ffffff", tex: `/${m.tex}.webp`, ring: ["ring", "knurl", "knob"].map((n) => `/${n}${m.fin}.webp`), ico: dark ? "#e9e9ec" : "#17130f", ishade: dark ? "#000c" : "#fffc" };
}
