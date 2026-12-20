# QPC Glass Marquee

Un testo scorre davanti o dietro a un oggetto 3D di vetro, e dove lo incontra si piega sulle sue curve: si ingrandisce, si spezza e ai bordi si separa nei colori.

L'effetto viene dalla presentazione Google di Nano Banana. L'obiettivo è ricrearlo nel browser, in tempo reale, e affrontare con l'occasione uno dei trend di design del 2025/2026: il glassmorphism.

Il marquee riprende [QPC Marquee](https://github.com/quartopianodesign/qpc-marquee): stessa lista HTML, stessa velocità costante in px al secondo, stesso switch chiaro/scuro.

**Demo su CodePen:** https://codepen.io/qpcmos/pen/01a293f8-602b-7027-b199-287942a60251

- **Puntatore**: l'oggetto si inclina verso il mouse
- **Sole/luna**: tema chiaro o scuro, e il vetro cambia con lui

## Uso

```html
<section class="qpc-glass-marquee" aria-label="Glassmorphism">
  <ul>
    <li>glassmorphism</li>
  </ul>
</section>

<script>
  document.addEventListener('DOMContentLoaded', () => {
    QPC.glassMarquee({
      source: 'modelli/cavallo.glb',
      rotation: { x: 0, y: -25, z: 8 },
      scale: 1,
      spin: 15,
      textPosition: 'front',
      refraction: 0.35,
      blur: 0,
      aberration: 0.4,
      zRadius: 0.5,
      speed: 80,
      tilt: 6
    });
  });
</script>
```

`DOMContentLoaded` serve perché lo script inline viene letto prima dello script dell'utility: così la chiamata parte quando `QPC` esiste già.

| Opzione | Default | Cosa fa |
| --- | --- | --- |
| `source` | — | oggetto 3D, `.glb` o `.gltf` (senza compressione Draco). Si centra e si scala da solo |
| `rotation` | `{}` | rotazione in gradi: `y` lo gira su sé stesso, `x` lo inclina in avanti, `z` di lato |
| `scale` | `1` | grandezza dell'oggetto: con `1` riempie l'86% dello spazio, con `0.5` la metà |
| `spin` | `0` | autorotazione, in gradi al secondo; negativa gira al contrario, `0` è ferma |
| `textPosition` | `'front'` | `'front'`: il testo avvolge l'oggetto e lo copre; `'behind'`: si vede attraverso il vetro, leggermente satinato |
| `refraction` | `0.35` | quanto il vetro sposta il testo; con `0` il testo resta dritto |
| `blur` | `0` | Blur Amount: `0` vetro limpido, `1` satinato. Con il testo dietro si somma al velo che c'è già |
| `aberration` | `0.4` | aberrazione cromatica: separazione dei colori ai bordi |
| `zRadius` | `0.5` | Z-Radius, profondità della curvatura. Davanti: con `0` il testo segue ogni rilievo, con `1` avvolge il volume intero. Dietro: con `0` piegano solo i bordi, con `1` tutta la superficie |
| `speed` | `80` | scorrimento, in px al secondo |
| `tilt` | `6` | inclinazione massima verso il puntatore, in gradi; `0` la spegne |
| `el` | il primo | l'elemento `.qpc-glass-marquee` su cui montarlo |

I parametri, tranne `source` ed `el`, si cambiano anche dal vivo:

```js
const marquee = document.querySelector('.qpc-glass-marquee').qpcGlassMarquee;
marquee.set({ blur: 0.4, rotation: { y: 30 } });
```

Il testo è quello della lista: più `<li>`, più parole. Font, corpo, spazio fra le parole (`column-gap`) e colori si cambiano dal CSS.
Serve un server (anche locale): da `file://` il browser blocca il caricamento del modello.

## Come funziona

- **Il testo è una texture.** Uno shader non può leggere il testo HTML, quindi il marquee viene ridisegnato su un canvas 2D e ripetuto all'infinito in orizzontale. La lista resta nella pagina per gli screen reader, e si vede se mancano JS o WebGL.
- **Davanti, il testo avvolge il volume.** Le normali del fronte vengono sfocate a un quarto della risoluzione: il dettaglio sparisce e resta una curva continua da un bordo all'altro. È quella a gonfiare le lettere, che sul contorno tornano dritte e proseguono fuori dall'oggetto.
- **Dietro, il testo si vede attraverso il vetro.** Lo spostamento somma la pendenza del fronte e quella del retro, come in un pezzo di vetro pieno, e le luci passano sopra alle lettere. Un velo di satinatura le ammorbidisce e le spegne un po': anche a colpo d'occhio stanno dietro.
- **Z-Radius** davanti è il raggio di quella sfocatura; dietro è l'esponente della pendenza, che decide se piegano solo i bordi o tutta la superficie.
- **L'aberrazione è il testo letto tre volte.** Rosso, verde e blu hanno ognuno il proprio spostamento: dove non coincidono nascono le frange.
- **Il blur** sono 24 letture a spirale per pixel, sulla mipmap grande quanto la distanza fra l'una e l'altra.
- **I riflessi** sono cinque luci da studio calcolate nello shader: nessuna immagine da caricare.
- **Movimento ridotto**: con `prefers-reduced-motion: reduce` testo e oggetto sono fermi, con la prima parola al centro. L'effetto vetro resta.

## Struttura

```
src/
  index.html       template unico della pagina
  modelli/         cavallo.glb, mano.glb (quella della demo), middle_finger_hand.glb (originale)
  js/app.js        entry: API window.QPC + helper mos() + initCode()
  js/modules/      glass-marquee.js (testo, vetro, shader), tema.js (chiaro/scuro),
                   info.js (icona info + modale con il link al repo, facoltativa)
  scss/            abstracts/ (variabili, mixin, reset) + components/ (un file per blocco)
dist/              build del sito (generata, non nel repo)
codepen/           build per CodePen (generata, non nel repo)
```

## Comandi

```bash
npm install
npm run dev     # watch + BrowserSync su localhost:3000 (serve dist/)
npm run build   # dist/ (minificato, three incluso) + codepen/ (leggibile, three da CDN)
```

## CodePen

`dist/` e `codepen/` non sono nel repo: si generano con `npm install && npm run build`.

`codepen/` contiene i tre file del pen, pronti per CodePen 2.0 o per essere copiati così come sono:

| File | Contenuto |
| --- | --- |
| `index.html` | documento completo: font, `style.css`, three dalla CDN, markup, chiamata all'API, `script.js` |
| `style.css` | CSS leggibile, compilato da `src/scss/style.scss` |
| `script.js` | JS leggibile, senza runtime di webpack |

Su CodePen il modello arriva da questo repo via jsDelivr (`source` nello script di `index.html`).

## Licenza

Codice MIT.

Il cavallo viene dal [Chess Set](https://polyhaven.com/a/chess_set) di Riley Queen su Poly Haven, rilasciato in CC0. Qui è suddiviso in triangoli più piccoli, con il dettaglio della normal map trasferito nelle normali dei vertici.

La mano è [Middle finger hand](https://sketchfab.com/3d-models/middle-finger-hand-efa2d616f50d488c8ce64daf38b5a65f) di [FreddyAnimator64](https://sketchfab.com/Danser.com) su Sketchfab, con licenza [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `mano.glb` è lo stesso modello ruotato in verticale.
