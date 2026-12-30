// Bundles the browser app. HUB_DEV_TOOLS=1 adds the tools for development, such as
// the G-code preview's recorder; without it none of their code is in the bundle.
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const options = (devTools) => ({
  absWorkingDir: root,
  entryPoints: ['frontend/index.tsx'],
  bundle: true,
  minify: true,
  target: 'es2020',
  define: { DEV_TOOLS: String(devTools) },
});
module.exports = { options };

if (require.main === module)
  esbuild
    .build({
      ...options(process.env.HUB_DEV_TOOLS === '1'),
      outfile: 'public/build/fork.js',
      metafile: true,
      logLevel: 'info',
    })
    .then(({ metafile }) => require('node:fs').writeFileSync(path.join(root, 'public/build/fork.meta.json'), JSON.stringify(metafile)))
    .catch(() => process.exit(1));
