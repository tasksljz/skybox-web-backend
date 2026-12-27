// 收集运行时资源。启动必需的文件合成一个包，其余按需下载。同时生成 gzip 版本供后端直接发送。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const [repo, out] = process.argv.slice(2);
const client = path.join(repo, 'src/client');
const species = ['bears', 'wolves', 'mountain-lions', 'foxes', 'squirrels', 'deer', 'sardine', 'anchovy', 'mackerel', 'snapper',
  'butterflyfish', 'tang', 'grouper', 'barracuda', 'mahi', 'ray'];

/** 包格式：4 字节目录长度 + JSON 目录 {路径: [偏移, 长度]} + 数据。 */
function bundle(name, files) {
  const index = {}, parts = [];
  let at = 0;
  for (const [key, file] of files) { const data = fs.readFileSync(file); index[key] = [at, data.length]; parts.push(data); at += data.length; }
  const head = Buffer.from(JSON.stringify(index)), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  fs.writeFileSync(path.join(out, name), Buffer.concat([size, head, ...parts]));
}
const list = (dir, prefix, match = /./) => fs.readdirSync(path.join(client, dir)).filter(f => match.test(f)).sort().map(f => [`${prefix}/${f}`, path.join(client, dir, f)]);
const wild = match => species.flatMap(s => {
  const dir = path.join(repo, 'server/assets', s);
  return fs.readdirSync(dir).filter(f => match.test(f)).sort().map(f => [`assets/wildlife/${s}/${f}`, path.join(dir, f)]);
});
/** 从文件头读出尺寸，页面不必等图片下载就能排版。 */
function size(file) {
  const d = fs.readFileSync(file);
  if (d[0] === 0x89) return [d.readUInt32BE(16), d.readUInt32BE(20)];
  for (let i = 2; i < d.length; i += 2 + d.readUInt16BE(i + 2)) if (d[i + 1] >= 0xc0 && d[i + 1] <= 0xc3) return [d.readUInt16BE(i + 7), d.readUInt16BE(i + 5)];
  throw new Error('无法识别的图片: ' + file);
}
const images = [...wild(/^(coat|normal)\.(jpg|png)$/), ...list('assets/gear', 'assets/gear', /\.png$/), ['assets/skybox.png', path.join(client, 'assets/skybox.png')]];
const manifest = path.join(out, 'images.json');
fs.writeFileSync(manifest, JSON.stringify(Object.fromEntries(images.map(([k, f]) => [k, size(f)]))));
bundle('engine.bin', [['images.json', manifest], ...list('shaders', 'shaders'), ...wild(/\.owm$/)]);
fs.rmSync(manifest);
bundle('audio.bin', list('audio', 'audio', /\.wav$/));
for (const [key, file] of images) {
  const to = path.join(out, key);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(file, to);
}
fs.copyFileSync(path.join(repo, 'LICENSE'), path.join(out, 'Skybox-LICENSE.txt'));
for (const f of ['client.wasm', 'terrain.wasm', 'engine.bin', 'audio.bin']) {
  const file = path.join(out, f), small = zlib.gzipSync(fs.readFileSync(file), { level: 9 });
  fs.writeFileSync(file + '.gz', small);
  console.log(`${f}  ${(fs.statSync(file).size / 1048576).toFixed(2)} MB  gzip ${(small.length / 1048576).toFixed(2)} MB`);
}
