import { existsSync } from 'node:fs';
import { build } from 'esbuild';

const entryPoints = { 'db-cli': 'scripts/db-cli.ts' };
if (existsSync('scripts/db-reset.ts'))
  entryPoints['db-reset'] = 'scripts/db-reset.ts';
await build({
  entryPoints,
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node26',
  external: ['pg-native'],
  logLevel: 'warning',
});
