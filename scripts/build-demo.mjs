import { cp, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = new URL('../web/', import.meta.url);
const output = new URL('../dist/demo/', import.meta.url);
const excluded = (name) => name.endsWith('.mjs') || name === 'legacy-export.html' || name === 'beijing-forbidden-city.jpg';
const bundle = new URL('demo-app.mjs', output);
await readFile(bundle);
await mkdir(output, { recursive: true });
for (const name of await readdir(source)) {
  if (excluded(name)) await unlink(new URL(name, output)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
}
await cp(source, output, { recursive: true, filter: (path) => !excluded(basename(path)) });
const index = new URL('index.html', output);
const html = (await readFile(index, 'utf8'))
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="shitu-public-demo" content="true">')
  .replace('src="./app.mjs"', 'src="./demo-app.mjs"')
  .replace('class="brand" href="./index.html"', 'class="brand" href="./?home=1"')
  .replace('</header>\n<main>', '</header>\n<main>\n  <p class="public-demo-note no-print">公开演示 · 青岛精选行程案例 · 修改仅保存在当前浏览器。本演示使用预置案例和已记录的地图数据。</p>');
await writeFile(index, html);
console.log('Built public demo assets at ' + fileURLToPath(output));
