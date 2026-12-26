// Compiles a few frontend modules for a test: `source` exports what it needs,
// with paths from the repository's root.
const Module = require('node:module');
const path = require('node:path');
const esbuild = require('esbuild');

function bundle(source) {
  const output = esbuild.buildSync({
    stdin: { contents: source, resolveDir: path.join(__dirname, '..'), loader: 'tsx' },
    bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', write: false,
    external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime'],
  });
  const compiled = new Module(path.join(__dirname, 'frontend-bundle.cjs'), module);
  compiled.filename = compiled.id;
  compiled.paths = module.paths;
  compiled._compile(output.outputFiles[0].text, compiled.filename);
  return compiled.exports;
}
module.exports = { bundle };
