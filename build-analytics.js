// Build script to bundle Vercel Analytics for vanilla HTML usage
import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['analytics-init.js'],
  bundle: true,
  outfile: 'vercel-analytics.js',
  format: 'iife',
  platform: 'browser',
  minify: true,
  sourcemap: false
});

console.log('✓ Vercel Analytics bundled successfully');
