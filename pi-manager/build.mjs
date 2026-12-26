// Bundles the app into dist/: the main process, its preload, and the window.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
const common = { bundle: true, logLevel: 'warning', define: { 'process.env.NODE_ENV': '"production"' } };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs',
          platform: 'node', format: 'cjs', target: 'node22',
          // ssh2's optional native speed-ups; it works without them
          external: ['electron', 'cpu-features', '*.node'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs',
          platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer/index.tsx'], outfile: 'dist/renderer.js',
          platform: 'browser', format: 'esm', target: 'chrome140', minify: true }),
]);
cpSync('src/renderer/index.html', 'dist/index.html');
cpSync('src/renderer/style.css', 'dist/style.css');
cpSync('assets/icon.png', 'dist/icon.png');
cpSync('assets/icon.ico', 'dist/icon.ico');
cpSync('node_modules/@xterm/xterm/css/xterm.css', 'dist/xterm.css');
