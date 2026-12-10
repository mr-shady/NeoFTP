import { build } from 'esbuild';
import fs from 'node:fs';

fs.mkdirSync('dist/electron', { recursive: true });
fs.mkdirSync('dist/mcp', { recursive: true });

await Promise.all([
  build({
    entryPoints: ['electron/main.ts'],
    outfile: 'dist/electron/main.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron', 'ssh2', 'basic-ftp', 'ws'],
    sourcemap: false,
  }),
  build({
    entryPoints: ['electron/preload.ts'],
    outfile: 'dist/electron/preload.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: false,
  }),
  build({
    entryPoints: ['mcp/server.ts'],
    outfile: 'dist/mcp/server.mjs',
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    sourcemap: false,
  }),
]);

console.log('Built Electron main/preload and standalone MCP bundle.');
