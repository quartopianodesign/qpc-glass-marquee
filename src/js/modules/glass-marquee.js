/**
 * QPC Glass Marquee — un testo scorre davanti o dietro a un oggetto 3D di
 * vetro, e dove lo incontra si piega sulle sue curve.
 *
 * Markup atteso (il testo resta leggibile anche senza JS):
 *   <section class="qpc-glass-marquee">
 *     <ul><li>glassmorphism</li></ul>
 *   </section>
 *
 * Uno shader non può leggere il testo HTML: il marquee viene ridisegnato su
 * un canvas 2D, che diventa una texture ripetuta all'infinito in orizzontale.
 * Font, corpo, spazi e colori si leggono dal CSS; la lista resta nella pagina
 * per gli screen reader.
 *
 * Ogni fotogramma ha tre passaggi:
 *   1. le normali del retro e del fronte dell'oggetto;
 *   2. il suo volume: le normali del fronte, sfocate;
 *   3. il testo piatto a tutto schermo e, sopra, il vetro, che rilegge la
 *      texture del testo spostata dal volume (testo davanti) o dalle due
 *      superfici (testo dietro).
 *
 * THREE e GLTFLoader sono globali: dalla CDN su CodePen, iniettati da
 * webpack nella build del sito.
 */

// testo dietro: il vetro è sempre un po' satinato, e blur parte da qui
const VELO = 0.14;

// testo e vetro leggono il marquee con la stessa funzione: combaciano sempre
const TESTO = /* glsl */`
  uniform sampler2D uTesto;
  uniform vec2 uRis;      // canvas, in px fisici
  uniform vec2 uTile;     // una ripetizione del testo, in px fisici
  uniform float uScorri;  // avanzamento, in px fisici
  uniform vec3 uFondo;
  uniform vec3 uInk;

  // dal punto p (px dal centro) alle coordinate della texture
  vec2 uv(vec2 p) { return vec2((p.x + uScorri) / uTile.x, p.y / uTile.y + .5); }

  // quanto testo c'è in p. Si legge l'alpha: il bordo sfumato delle lettere
  // sta lì, il bianco è pieno
  float testo(vec2 p) { return texture(uTesto, uv(p)).a; }
`;

const FONDO_VERT = /* glsl */`
  void main() { gl_Position = vec4(position.xy, 1., 1.); }
`;

// fuori dal vetro il testo è un po' spento: dentro si accende
const FONDO_FRAG = /* glsl */`
  ${TESTO}
  void main() {
    float t = testo(gl_FragCoord.xy - uRis * .5);
    gl_FragColor = vec4(mix(uFondo, uInk, t * .84), 1.);
  }
`;

const VETRO_VERT = /* glsl */`
  varying vec3 vNormale;
  varying vec3 vPos;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.);
    vNormale = normalMatrix * normal;
    vPos = p.xyz;
    gl_Position = projectionMatrix * p;
  }
`;

const NORMALI_FRAG = /* glsl */`
  varying vec3 vNormale;
  void main() { gl_FragColor = vec4(normalize(vNormale), 1.); }
`;

// il volume dell'oggetto: le normali del fronte sfocate. Il dettaglio sparisce
// e resta una curva continua da un bordo all'altro, anche dove la superficie
// è piatta. Z-Radius è il raggio: più è grande, più la forma sembra gonfia
const VOLUME_FRAG = /* glsl */`
  uniform sampler2D uFronte;
  uniform vec2 uRis;
  uniform float uLato;
  uniform float uZRadius;
  const int CAMPIONI = 48;

  void main() {
    ivec2 px = textureSize(uFronte, 0);
    vec2 p = gl_FragCoord.xy / vec2(px);
    float raggio = mix(.02, .2, uZRadius) * uLato;
    float lod = log2(max(1., raggio * .3 * float(px.y) / uRis.y));
    vec4 somma = vec4(0.);
    float pesi = 0.;
    for (int i = 0; i < CAMPIONI; i++) {
      float a = float(i) * 2.39996;
      float r = sqrt((float(i) + .5) / float(CAMPIONI));
      float peso = exp(-3. * r * r);
      somma += peso * textureLod(uFronte, p + vec2(cos(a), sin(a)) * r * raggio / uRis, lod);
      pesi += peso;
    }
    gl_FragColor = somma / pesi;
  }
`;

const VETRO_FRAG = /* glsl */`
  ${TESTO}
  uniform sampler2D uRetro;
  uniform sampler2D uVolume;
  uniform float uLato;    // altezza dell'oggetto, in px fisici: l'effetto scala con lui
  uniform float uRifrazione;
  uniform float uBlur;
  uniform float uAberrazione;
  uniform float uZRadius;
  uniform float uDavanti; // 1 testo davanti all'oggetto, 0 dietro
  uniform float uVisibile;
  varying vec3 vNormale;
  varying vec3 vPos;

  const float IOR = 1.45;
  const int CAMPIONI = 24;

  // pannello luminoso di uno studio fotografico: direzione, apertura, bordo
  float pannello(vec3 d, vec3 dir, float apertura, float bordo) {
    return smoothstep(apertura - bordo, apertura + bordo, dot(d, normalize(dir)));
  }

  // le luci che il vetro riflette: due laterali, una dall'alto, due dietro
  float studio(vec3 d) {
    float l = pannello(d, vec3(-1., .35, .35), .88, .04);
    l += .8 * pannello(d, vec3(1., .25, 0.), .9, .04);
    l += .9 * pannello(d, vec3(.15, 1., .2), .9, .05);
    l += .9 * pannello(d, vec3(-.7, .2, -1.), .93, .03);
    l += .7 * pannello(d, vec3(.8, -.1, -1.), .93, .03);
    l += .1 * smoothstep(-.2, 1., d.y);
    return l;
  }

  // testo dietro: la pendenza diventa spostamento. Z-Radius è l'esponente: basso, piegano
  // solo i bordi e il centro resta piatto; alto, piega tutto il volume
  vec2 curva(vec3 n) {
    float r = length(n.xy);
    return n.xy * pow(max(r, 1e-4), mix(5., 0., uZRadius));
  }

  void main() {
    vec3 v = normalize(-vPos);
    vec3 n = normalize(vNormale);
    vec4 b = texture(uRetro, gl_FragCoord.xy / uRis);
    vec3 nb = b.a > .5 ? normalize(b.xyz) : vec3(n.xy, -n.z);

    // --- il testo, piegato dalle curve del vetro
    vec2 p = gl_FragCoord.xy - uRis * .5;
    // dietro: la luce attraversa tutte e due le superfici
    vec2 dietro = curva(n) + curva(nb) * .5;
    // davanti: il testo avvolge il volume. Verso il contorno torna dritto,
    // così le lettere continuano fuori dall'oggetto senza spezzarsi
    vec2 davanti = texture(uVolume, gl_FragCoord.xy / uRis).xy * smoothstep(0., .6, n.z) * .7;
    vec2 piega = mix(dietro, davanti, uDavanti) * uRifrazione * uLato * .6;
    // ogni colore ha il suo indice: rosso piega meno, blu di più. Davanti lo
    // spostamento è più piccolo, e le frange vanno aperte di più
    vec3 k = 1. + vec3(-1., 0., 1.) * uAberrazione * mix(.25, .5, uDavanti);

    vec3 t = vec3(0.);
    if (uBlur > 0.) {
      // vetro satinato: campioni a spirale, ruotati a ogni pixel
      float giro = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
      float raggio = uBlur * uLato * .08;
      // mipmap grande quanto la distanza fra i campioni. Scelta a mano: con la
      // rotazione casuale la GPU la sbaglierebbe, e il vetro diventa sabbia
      float lod = log2(max(1., raggio * .4));
      for (int i = 0; i < CAMPIONI; i++) {
        float a = float(i) * 2.39996 + giro;
        vec2 s = vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / float(CAMPIONI)) * raggio;
        for (int c = 0; c < 3; c++) t[c] += textureLod(uTesto, uv(p - piega * k[c] + s), lod).a;
      }
      t /= float(CAMPIONI);
    } else {
      for (int c = 0; c < 3; c++) t[c] = testo(p - piega * k[c]);
    }

    // --- luci: il riflesso sul fronte e quello che rimbalza dentro
    float radente = pow(1. - clamp(dot(n, v), 0., 1.), 3.);
    float fuori = studio(reflect(-v, n)) * (.3 + .7 * radente) + .3 * radente;
    vec3 dentro = refract(-v, n, 1. / IOR);
    vec3 esce = refract(dentro, -nb, IOR);
    if (dot(esce, esce) < .01) esce = reflect(dentro, -nb); // riflessione totale
    float interno = studio(esce) * .28;

    // su fondo chiaro la luce non si vede: il vetro si legge dalle ombre
    float chiaro = dot(uFondo, vec3(.299, .587, .114));
    float ombra = 1. - chiaro * clamp(1.2 * radente + interno, 0., .75);
    vec3 luce = vec3(.93, .96, 1.) * (fuori * (1. - .6 * chiaro) + interno * (1. - chiaro));

    // dietro il vetro sta sopra: smorza il testo e ci riflette le luci.
    // Davanti è il testo che copre il vetro, luci comprese
    vec3 sotto = mix(uFondo, uInk, t * .6) * ombra + luce;
    vec3 sopra = mix(uFondo * ombra + luce, uInk, t);
    vec3 colore = mix(sotto, sopra, uDavanti);

    gl_FragColor = vec4(colore, uVisibile);
  }
`;

/**
 * Monta il marquee
 * @param {Object} opts
 * @param {string} opts.source - oggetto 3D, .glb o .gltf (senza compressione Draco)
 * @param {{ x?: number, y?: number, z?: number }} [opts.rotation] - in gradi:
 *   y gira l'oggetto su sé stesso, x lo inclina in avanti, z di lato
 * @param {number} [opts.scale=1] - grandezza dell'oggetto: con 1 riempie l'86%
 *   dello spazio
 * @param {number} [opts.spin=0] - autorotazione, in gradi al secondo; negativa
 *   gira al contrario, 0 è ferma
 * @param {'front'|'behind'} [opts.textPosition='front'] - front: il testo avvolge
 *   l'oggetto e lo copre; behind: si vede attraverso il
 *   vetro, leggermente satinato
 * @param {number} [opts.refraction=0.35] - quanto il vetro sposta il testo
 * @param {number} [opts.blur=0] - Blur Amount: 0 limpido, 1 satinato;
 *   con il testo dietro si somma al velo che c'è già
 * @param {number} [opts.aberration=0.4] - separazione dei colori ai bordi
 * @param {number} [opts.zRadius=0.5] - profondità della curvatura. Davanti: con
 *   0 il testo segue ogni rilievo, con 1 avvolge il volume intero. Dietro: con
 *   0 piegano solo i bordi, con 1 tutta la superficie
 * @param {number} [opts.speed=80] - scorrimento, in px al secondo
 * @param {number} [opts.tilt=6] - inclinazione massima verso il puntatore, in
 *   gradi; 0 la spegne
 * @param {Element} [opts.el] - .qpc-glass-marquee (default: il primo della pagina)
 * @returns {Element} el; i parametri si cambiano dal vivo con
 *   el.qpcGlassMarquee.set({ blur: .5 })
 */
export function createGlassMarquee({
  source,
  rotation = {},
  scale = 1,
  spin = 0,
  textPosition = 'front',
  refraction = 0.35,
  blur = 0,
  aberration = 0.4,
  zRadius = 0.5,
  speed = 80,
  tilt = 6,
  el,
} = {}) {
  if (!el) mos('.qpc-glass-marquee', m => { el ||= m; }); // il primo della pagina

  const opts = { rotation, scale, spin, textPosition, refraction, blur, aberration, zRadius, speed, tilt };
  const names = [];
  mos('li', li => { const name = li.textContent.trim(); if (name) names.push(name); }, el);

  const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const css = getComputedStyle(el); // vivo: segue tema e media query

  // ------------------------------------------------------------ scena

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.autoClear = false;
  const canvas = renderer.domElement;
  canvas.className = 'qpc-glass-marquee__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  el.append(canvas);

  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 100);
  const retro = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  // il volume è sfocato: basta un quarto della risoluzione
  const fronte = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const volume = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const carta = document.createElement('canvas'); // dove si disegna il testo

  // un solo oggetto di uniform per tutti i materiali
  const uniforms = {
    uTesto: { value: null },
    uRetro: { value: retro.texture },
    uFronte: { value: fronte.texture },
    uVolume: { value: volume.texture },
    uRis: { value: new THREE.Vector2() },
    uLato: { value: 1 },
    uTile: { value: new THREE.Vector2(1, 1) },
    uScorri: { value: 0 },
    uFondo: { value: new THREE.Vector3() },
    uInk: { value: new THREE.Vector3() },
    uRifrazione: { value: 0 },
    uBlur: { value: 0 },
    uAberrazione: { value: 0 },
    uZRadius: { value: 0 },
    uDavanti: { value: 1 },
    uVisibile: { value: 0 },
  };

  const fondo = new THREE.Scene();
  const piano = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, vertexShader: FONDO_VERT, fragmentShader: FONDO_FRAG, depthTest: false, depthWrite: false,
  }));
  piano.frustumCulled = false;
  fondo.add(piano);

  const matSfoca = new THREE.ShaderMaterial({
    uniforms, vertexShader: FONDO_VERT, fragmentShader: VOLUME_FRAG, depthTest: false, depthWrite: false,
  });
  const matFondo = piano.material;
  const matFronte = new THREE.ShaderMaterial({ vertexShader: VETRO_VERT, fragmentShader: NORMALI_FRAG });
  const matRetro = new THREE.ShaderMaterial({
    vertexShader: VETRO_VERT, fragmentShader: NORMALI_FRAG, side: THREE.BackSide,
  });
  const matVetro = new THREE.ShaderMaterial({
    uniforms, vertexShader: VETRO_VERT, fragmentShader: VETRO_FRAG, transparent: true,
  });

  // mira segue il puntatore, oggetto ha la rotazione dell'API
  const vetro = new THREE.Scene();
  const mira = new THREE.Group();
  const oggetto = new THREE.Group();
  oggetto.rotation.order = 'ZXY'; // prima gira su sé stesso, poi si inclina
  vetro.add(mira.add(oggetto));

  let raf = 0;   // 0 = fermo
  let largo = 1; // ingombro in larghezza dell'oggetto, che è alto 1

  // ------------------------------------------------------------ testo

  // una ripetizione: tutti i nomi, ognuno seguito dallo spazio
  function scrivi() {
    const dpr = renderer.getPixelRatio();
    const corpo = parseFloat(css.fontSize);
    const gap = parseFloat(css.columnGap) || 0;
    const font = `${css.fontWeight} ${corpo}px ${css.fontFamily}`;
    const c = carta.getContext('2d');

    c.font = font;
    const misure = names.map(name => c.measureText(name));
    const w = misure.reduce((x, m) => x + m.width + gap, 0);
    const su = Math.max(...misure.map(m => m.actualBoundingBoxAscent));
    const giu = Math.max(...misure.map(m => m.actualBoundingBoxDescent));
    const h = (su + giu) * 1.2; // margine: il bordo della texture resta vuoto

    // liste lunghe: la texture si rimpicciolisce per stare nei limiti della GPU
    const max = Math.min(renderer.capabilities.maxTextureSize, 8192);
    const s = Math.min(dpr, max / w, max / h);
    carta.width = Math.ceil(w * s);
    carta.height = Math.ceil(h * s);

    c.scale(carta.width / w, carta.height / h);
    c.font = font;
    c.fillStyle = '#fff';
    let x = gap / 2;
    names.forEach((name, i) => {
      c.fillText(name, x, h / 2 + (su - giu) / 2);
      x += misure[i].width + gap;
    });

    // misure nuove, texture nuova: in WebGL2 la sua dimensione è fissa
    uniforms.uTesto.value?.dispose();
    const tex = new THREE.CanvasTexture(carta);
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    uniforms.uTesto.value = tex;
    uniforms.uTile.value.set(w * dpr, h * dpr);

    // prima di partire, e da fermo, il primo nome sta al centro
    if (!raf) uniforms.uScorri.value = (misure[0].width + gap) / 2 * dpr;
  }

  // ------------------------------------------------------------ misure e colori

  function misura() {
    const { clientWidth: w, clientHeight: h } = el;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(uniforms.uRis.value);
    const { x, y } = uniforms.uRis.value;
    retro.setSize(x, y);
    [fronte, volume].forEach(t => t.setSize(Math.ceil(x / 4), Math.ceil(y / 4)));

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    scrivi();
    disegna();
  }

  // dal CSS a ogni fotogramma: la dissolvenza del tema arriva da sola
  function colore(uniform, valore) {
    const [r, g, b] = valore.match(/[\d.]+/g).map(Number);
    uniform.value.set(r / 255, g / 255, b / 255);
  }

  // ------------------------------------------------------------ fotogramma

  const punta = { x: 0, y: 0 };
  let prima = 0;
  let giro = 0; // autorotazione accumulata, in gradi

  // una scena su una texture, o sullo schermo se dove è null
  function passa(scena, dove, materiale = null) {
    scena.overrideMaterial = materiale;
    renderer.setRenderTarget(dove);
    renderer.clear();
    renderer.render(scena, camera);
    scena.overrideMaterial = null;
  }

  function disegna() {
    const { rotation: r } = opts;
    const rad = THREE.MathUtils.degToRad;
    oggetto.rotation.set(rad(r.x || 0), rad((r.y || 0) + giro), rad(r.z || 0));

    // l'oggetto riempie l'86% dell'altezza, o della larghezza se non ci sta;
    // per ingrandirlo si avvicina la camera
    const lato = Math.min(1, camera.aspect / largo) * 0.86 * Math.max(opts.scale, 0.05);
    camera.position.z = 1 / lato / (2 * Math.tan(rad(camera.fov / 2)));
    uniforms.uLato.value = lato * uniforms.uRis.value.y;

    const dietro = opts.textPosition === 'behind';
    uniforms.uDavanti.value = dietro ? 0 : 1;
    uniforms.uBlur.value = dietro ? VELO + opts.blur * (1 - VELO) : opts.blur;
    uniforms.uRifrazione.value = opts.refraction;
    uniforms.uAberrazione.value = opts.aberration;
    uniforms.uZRadius.value = opts.zRadius;
    colore(uniforms.uFondo, css.backgroundColor);
    colore(uniforms.uInk, css.color);

    renderer.setClearColor(0x000000, 0);
    passa(vetro, retro, matRetro);
    passa(vetro, fronte, matFronte);
    piano.material = matSfoca;
    passa(fondo, volume);
    piano.material = matFondo;
    passa(fondo, null);
    renderer.render(vetro, camera);
  }

  function passo(ora) {
    raf = requestAnimationFrame(passo);
    const dt = Math.min((ora - prima) / 1000, 0.1); // dopo una pausa non salta
    prima = ora;

    const tile = uniforms.uTile.value.x;
    uniforms.uScorri.value = (uniforms.uScorri.value + opts.speed * renderer.getPixelRatio() * dt) % tile;

    giro = (giro + opts.spin * dt) % 360;

    const verso = 1 - Math.exp(-dt * 4); // stesso ritardo a 60 e a 120 Hz
    const max = THREE.MathUtils.degToRad(opts.tilt);
    mira.rotation.y += (punta.x * max - mira.rotation.y) * verso;
    mira.rotation.x += (punta.y * max - mira.rotation.x) * verso;

    if (oggetto.children.length) uniforms.uVisibile.value = Math.min(1, uniforms.uVisibile.value + dt * 2);
    disegna();
  }

  // gira solo se si vede; con «riduci animazioni» un fotogramma fermo
  let visibile = true;
  function regia() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (rm.matches) {
      mira.rotation.set(0, 0, 0);
      giro = 0;
      uniforms.uVisibile.value = oggetto.children.length ? 1 : 0;
      disegna();
    } else if (visibile) {
      prima = performance.now();
      raf = requestAnimationFrame(passo);
    }
  }

  // ------------------------------------------------------------ avvio

  new ResizeObserver(misura).observe(el);
  new IntersectionObserver(([e]) => { visibile = e.isIntersecting; regia(); }).observe(el);
  rm.addEventListener('change', regia);
  window.addEventListener('pointermove', e => {
    punta.x = e.clientX / window.innerWidth * 2 - 1;
    punta.y = e.clientY / window.innerHeight * 2 - 1;
  });

  // da fermo nessuno ridisegna: ci pensa il cambio di tema
  const ridisegna = () => { if (!raf) disegna(); };
  new MutationObserver(ridisegna).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ridisegna);

  misura();
  el.classList.add('is-ready'); // il CSS nasconde la lista, non prima

  // il canvas non aspetta i font: quando arriva quello giusto si riscrive
  document.fonts.load(`${css.fontWeight} ${css.fontSize} ${css.fontFamily}`, names.join(' ')).then(misura);

  new GLTFLoader().load(source, ({ scene }) => {
    const box = new THREE.Box3().setFromObject(scene);
    const lato = box.getSize(new THREE.Vector3());
    const centro = box.getCenter(new THREE.Vector3());
    // centrato, e grande 1 qualunque sia l'unità di misura del file
    const s = 1 / Math.max(lato.x, lato.y, lato.z);
    scene.position.sub(centro).multiplyScalar(s);
    scene.scale.multiplyScalar(s);
    scene.traverse(o => { if (o.isMesh) o.material = matVetro; });
    oggetto.add(scene);
    largo = Math.hypot(lato.x, lato.z) * s; // la diagonale: ci sta anche girando
    misura();
    regia();
  }, undefined, e => console.error('[QPC] oggetto 3D non caricato:', source, e));

  el.qpcGlassMarquee = {
    set(nuove) {
      Object.assign(opts, nuove, { rotation: { ...opts.rotation, ...nuove.rotation } });
      ridisegna();
    },
  };

  return el;
}
