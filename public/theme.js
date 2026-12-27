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
    { id: 'original', name: 'Original', colors: ['#0f1114', '#21252c', '#e8893d'], bar: ['#ffffff', '#181b20'] },
  ];
  const apply = (id) => {
    if (id) document.documentElement.dataset.theme = id;
    else delete document.documentElement.dataset.theme;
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
