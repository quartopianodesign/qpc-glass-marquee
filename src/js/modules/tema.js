/**
 * Tema — switch sole/luna che passa dal tema chiaro allo scuro.
 *
 * Markup atteso:
 *   <button class="qpc-tema" type="button" role="switch">…</button>
 *
 * Senza scelta segue il sistema (prefers-color-scheme). La scelta si scrive
 * in data-theme su <html> e si ricorda nel browser: se lo storage non c'è
 * (navigazione privata, anteprime) lo switch funziona lo stesso.
 */
const KEY = 'qpc-tema';

export function initTema() {
  const html = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');

  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const save = v => { try { localStorage.setItem(KEY, v); } catch { /* niente storage */ } };
  const isDark = () => (html.dataset.theme || (system.matches ? 'dark' : 'light')) === 'dark';

  // aggiorna stato e etichetta di ogni switch della pagina
  function paint() {
    const dark = isDark();
    mos('.qpc-tema', button => {
      button.setAttribute('aria-checked', String(dark));
      button.setAttribute('aria-label', dark ? 'Passa al tema chiaro' : 'Passa al tema scuro');
    });
  }

  const saved = read();
  if (saved === 'dark' || saved === 'light') html.dataset.theme = saved;

  mos('.qpc-tema', button => button.addEventListener('click', () => {
    html.dataset.theme = isDark() ? 'light' : 'dark';
    save(html.dataset.theme);
    paint();
  }));

  system.addEventListener('change', paint);
  paint();
}
