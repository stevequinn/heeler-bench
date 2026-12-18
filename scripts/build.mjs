// Bundle the scene into a single classic script the static page can load.
import { build } from 'esbuild';

const started = Date.now();

await build({
  entryPoints: ['src/main.js'],
  outfile: 'bundle.js',
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});

console.log(`Built bundle.js in ${Date.now() - started}ms`);
