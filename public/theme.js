// Applies the chosen theme before the page draws, so it doesn't flash. Kept in this
// browser only: a phone and a wall tablet can look different.
(() => {
  const KEY = 'theme';
  // `bar` colors the browser's own bars like the header (--surface): light, then dark.
  const LIST = [
    { id: '', name: 'Match device', colors: ['#e6e9ef', '#181825', '#94e2d5'], bar: ['#eff1f5', '#1e1e2e'] },
    { id: 'mocha', name: 'Catppuccin Mocha', colors: ['#181825', '#313244', '#94e2d5'], bar: ['#1e1e2e', '#1e1e2e'] },
    { id: 'latte', name: 'Catppuccin Latte', colors: ['#e6e9ef', '#eff1f5', '#116c71'], bar: ['#eff1f5', '#eff1f5'] },
    { id: 'pancake', name: 'Pancake', colors: ['#2a2a2a', '#484848', '#ffc43d'], bar: ['#363636', '#363636'] },
    { id: 'graphite', name: 'Graphite', colors: ['#121212', '#262626', '#5cb8b2'], bar: ['#1a1a1a', '#1a1a1a'] },
    { id: 'paper', name: 'Paper', colors: ['#f6f5f1', '#fffefb', '#1f4fd8'], bar: ['#fffefb', '#fffefb'] },
    { id: 'blueprint', name: 'Blueprint', colors: ['#0e2a47', '#18406b', '#ffd23f'], bar: ['#123356', '#123356'] },
    { id: 'terminal', name: 'Terminal', colors: ['#0a0d0a', '#182218', '#4ade80'], bar: ['#0f140f', '#0f140f'] },
    { id: 'guild', name: 'Guild', colors: ['#f3e6c8', '#5a3517', '#d3a64c'], bar: ['#f7ebcd', '#f7ebcd'] },
    { id: 'original', name: 'Original', colors: ['#0f1114', '#21252c', '#e8893d'], bar: ['#ffffff', '#181b20'] },
  ];
  // The Guild theme's background: studies of 3D printing dealt at random over the whole
  // page, so they scroll with it. A new order each time the page loads.
  const SKETCHES = [
    'drive-gears', 'proportions', 'screw', 'nozzle', 'spool', 'boat', 'delta', 'motor', 'cube',
    'infill', 'bed', 'fan', 'leadscrew', 'bearing', 'vase', 'supports', 'corexy', 'caliper',
  ];
  const shuffle = (list) => {
    const cards = [...list];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  };
  let layer, watcher, deck, dealt;
  const deal = () => {
    // Shuffling each half on its own keeps two of the same at least nine places apart.
    if (dealt === deck.length) { deck = [...shuffle(deck.slice(0, 9)), ...shuffle(deck.slice(9))]; dealt = 0; }
    const sketch = document.createElement('span');
    const between = (min, max) => (min + Math.random() * (max - min)).toFixed(1);
    sketch.style.backgroundImage = `url("/themes/guild/sketches/${deck[dealt++]}.webp")`;
    sketch.style.transform = `translate(${between(-6, 6)}%, ${between(-8, 8)}%) rotate(${between(-5, 5)}deg)`;
    layer.append(sketch);
  };
  const fill = () => {
    const { clientWidth, scrollHeight } = document.documentElement;
    const [width, height] = [400, 420]; // the smallest cell, as in styles.css
    const wanted = Math.max(1, Math.floor(clientWidth / width)) * Math.ceil(scrollHeight / height);
    while (layer.childElementCount < wanted) deal();
  };
  const sketches = (on) => {
    if (!on) { watcher?.disconnect(); layer?.remove(); layer = null; return; }
    if (layer) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', () => sketches(document.documentElement.dataset.theme === 'guild'), { once: true });
      return;
    }
    layer = document.createElement('div');
    layer.className = 'guild-sketches';
    layer.setAttribute('aria-hidden', 'true');
    [deck, dealt] = [shuffle(SKETCHES), 0];
    document.body.prepend(layer);
    watcher = new ResizeObserver(fill); // pages grow as they load and change
    watcher.observe(document.documentElement);
    fill();
  };
  const apply = (id) => {
    if (id) document.documentElement.dataset.theme = id;
    else delete document.documentElement.dataset.theme;
    sketches(id === 'guild');
    const { bar } = LIST.find((t) => t.id === id) || LIST[0];
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta, i) => { meta.content = bar[i]; });
  };
  const get = () => {
    try { const id = localStorage.getItem(KEY) || ''; return LIST.some((t) => t.id === id) ? id : ''; } catch { return ''; }
  };
  const set = (id) => {
    apply(id);
    try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  };
  apply(get());
  window.Theme = { list: LIST, get, set };

  // Density works the same way: comfortable unless compact was chosen.
  const applyDensity = (id) => {
    if (id === 'compact') document.documentElement.dataset.density = id;
    else delete document.documentElement.dataset.density;
  };
  const getDensity = () => {
    try { return localStorage.getItem('density') === 'compact' ? 'compact' : 'comfortable'; } catch { return 'comfortable'; }
  };
  const setDensity = (id) => {
    applyDensity(id);
    try { if (id === 'compact') localStorage.setItem('density', id); else localStorage.removeItem('density'); } catch { /* storage unavailable */ }
  };
  applyDensity(getDensity());
  window.Density = { get: getDensity, set: setDensity };
})();
