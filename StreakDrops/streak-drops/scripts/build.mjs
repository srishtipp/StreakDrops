// Builds the web app twice from the same source:
//   dist/index.html + app.js + app.css + fonts/   served by `npm start` (talks to the Node server over MCP)
//   dist/streak-drops.html                         one self-contained file (the world and both MCP tool servers run in the page)
import { build } from 'esbuild';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = (p) => join(root, 'web', p);
const dist = join(root, 'dist');

const common = {
  absWorkingDir: root,
  bundle: true,
  minify: process.env.MINIFY !== '0',
  target: 'es2020',
  legalComments: 'none',
  logLevel: 'warning',
};

const js = (alias, extra = {}) => ({
  ...common,
  entryPoints: [web('src/main.js')],
  format: 'iife',
  platform: 'browser',
  alias: { transport: web(`src/${alias}.js`) },
  ...extra,
});

const css = (extra = {}) => ({
  ...common,
  entryPoints: [web('styles.css')],
  ...extra,
});

const template = await readFile(web('index.html'), 'utf8');
const fill = (style, script) => template.replace('<!--STYLE-->', () => style).replace('<!--SCRIPT-->', () => script);
const safeScript = (code) => code.replace(/<\/script/gi, '<\\/script');
const safeStyle = (code) => code.replace(/<\/style/gi, '<\\/style');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

// 1. Served build: real files, talks to the Node server.
await build(js('transport-http', { outfile: join(dist, 'app.js') }));
await build(css({ outfile: join(dist, 'app.css'), loader: { '.woff2': 'file' }, assetNames: 'fonts/[name]-[hash]' }));
await writeFile(join(dist, 'index.html'), fill('<link rel="stylesheet" href="app.css">', '<script src="app.js"></script>'));

// 2. Single file: everything inline, runs from a file:// address or any static host.
const [jsOut] = (await build(js('transport-local', { write: false, outdir: join(root, '.tmp-js') }))).outputFiles;
const [cssOut] = (await build(css({ write: false, outdir: join(root, '.tmp-css'), loader: { '.woff2': 'dataurl' } }))).outputFiles;
const style = `<style>${safeStyle(cssOut.text)}</style>`;
const script = `<script>${safeScript(jsOut.text)}</script>`;
await writeFile(join(dist, 'streak-drops.html'), fill(style, script));

// 3. Fragment for hosts that wrap the page themselves (no doctype, html, head or body).
const title = (template.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? 'Streak drops prototype';
const search =
  'Interactive concept prototype of Streak Drops, a pooled late-night campus food delivery drop. You join a shared 10:30 pm drop on a phone mock-up, watch a Drop Agent build and place the order through simulated MCP tool calls, collect it at a gate with an OTP, then switch to an ops view and an impact view with the unit economics. Dark indigo interface with a chalk tally counter. Also known as a food delivery app demo, order pooling simulator or MCP demo.';
await writeFile(join(dist, 'fragment.html'), `<title>${title}</title>\n<meta name="claude:search" content="${search}">\n${style}\n<div id="app"></div>\n${script}\n`);

const kb = async (f) => ((await readFile(join(dist, f))).length / 1024).toFixed(0);
console.log(`built dist/: app.js ${await kb('app.js')} KB, app.css ${await kb('app.css')} KB, streak-drops.html ${await kb('streak-drops.html')} KB`);
