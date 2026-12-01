// npm run build            → dist/
// npm run build -- <vault> → also copy into <vault>/.obsidian/plugins/planet-graph
import esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'fs';
import { join } from 'path';

const dist = 'dist';
mkdirSync(dist, { recursive: true });
await esbuild.build({
  entryPoints: ['main.ts'], bundle: true, format: 'cjs', target: 'es2022', minify: true,
  external: ['obsidian', 'electron'], outfile: `${dist}/main.js`, logLevel: 'info',
});
for (const f of ['manifest.json', 'styles.css']) copyFileSync(f, `${dist}/${f}`);

const vault = process.argv[2];
if (vault) {
  const out = join(vault, '.obsidian', 'plugins', 'planet-graph');
  mkdirSync(out, { recursive: true });
  for (const f of ['main.js', 'manifest.json', 'styles.css']) copyFileSync(`${dist}/${f}`, join(out, f));
  console.log(`installed → ${out}`);
}
