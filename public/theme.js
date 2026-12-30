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
  const STAINS = ['ring', 'splash', 'double', 'blot', 'spatter']; // coffee
  const shuffle = (list) => {
    const cards = [...list];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  };
  const between = (min, max) => Number((min + Math.random() * (max - min)).toFixed(1));
  const CELL = [620, 600]; // room for each sketch
  const SIZE = [440, 367]; // a sketch, as in styles.css
  let layer, watcher, columns, deck, cups, dealt, spilled;
  const place = (tag, picture, style) => {
    const piece = document.createElement(tag);
    Object.assign(piece.style, { backgroundImage: `url("/themes/guild/${picture}.webp")`, ...style });
    layer.append(piece);
  };
  // The panels cover the middle of the page, so the sketches keep to its sides, a little past the edge.
  const deal = () => {
    // Shuffling each half on its own keeps two of the same at least nine places apart.
    if (dealt % deck.length === 0) deck = [...shuffle(deck.slice(0, 9)), ...shuffle(deck.slice(9))];
    const row = Math.floor(dealt / columns);
    const across = columns > 1 ? (dealt % columns) / (columns - 1) : row % 2; // 0 is the left edge, 1 the right one
    const past = columns > 1 ? between(0, 50) : between(40, 120);
    const side = across === 0 ? { left: `${-past}px` } : across === 1 ? { right: `${-past}px` }
      : { left: `calc(${(across * 100).toFixed(1)}% - ${SIZE[0] / 2}px)` };
    place('span', `sketches/${deck[dealt++ % deck.length]}`, {
      ...side,
      top: `${row * CELL[1] + (CELL[1] - SIZE[1]) / 2 + between(-55, 55)}px`,
      transform: `rotate(${between(-5, 5)}deg)`,
    });
  };
  // Stains go where the sketches leave room: in the middle, and at the sides between two rows.
  // Taking turns, no two alike are neighbors.
  const spill = (each) => {
    const row = Math.floor(spilled / each);
    const spot = spilled % each;
    const [x, y] = spot === 0 ? [between(35, 65), row + 0.5]
      : [(each > 2 ? spot === 1 : row % 2 === 0) ? between(3, 24) : between(76, 97), row + 1];
    const size = between(240, 420);
    place('i', `stains/${cups[spilled++ % cups.length]}`, {
      width: `${size}px`,
      left: `calc(${x}% - ${size / 2}px)`,
      top: `${(y * CELL[1] - size / 2 + between(-70, 70)).toFixed(1)}px`,
      transform: `rotate(${between(0, 360)}deg)`,
    });
  };
  const fill = () => {
    const { clientWidth, scrollHeight } = document.documentElement;
    const fit = Math.max(1, Math.floor(clientWidth / CELL[0]));
    if (fit !== columns) { // a new width is a new arrangement
      layer.replaceChildren();
      [columns, deck, cups, dealt, spilled] = [fit, shuffle(SKETCHES), shuffle(STAINS), 0, 0];
    }
    const rows = Math.ceil(scrollHeight / CELL[1]);
    const each = columns > 1 ? 3 : 2;
    while (dealt < columns * rows) deal();
    while (spilled < each * rows) spill(each);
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
    columns = 0;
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
