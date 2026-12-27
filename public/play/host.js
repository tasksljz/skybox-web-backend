// WASM 实例的宿主：文件、网络、后台任务和系统接口。
import { createGL } from './gl.js';
import { createGDI } from './gdi.js';
import { createAudio } from './audio.js';

const IDB = 'skybox-cache';
const database = new Promise(resolve => {
  const r = indexedDB.open(IDB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('models');
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => resolve(null); // 隐私模式下可能不可用，退回每次下载
});

async function download(url, progress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status === 404 ? '客户端尚未构建，请先运行 web-client/build.sh' : `下载失败（${r.status}）：${url}`);
  const parts = [], reader = r.body.getReader();
  let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; progress?.(n); }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function unpack(data, files) {
  const length = new DataView(data.buffer).getUint32(0, true), index = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length)));
  for (const [key, [at, n]] of Object.entries(index)) files.set('engine/' + key, data.subarray(4 + length + at, 4 + length + at + n));
}

export async function createHost(canvas, events, onProgress) {
  const files = new Map(), images = new Map();
  let wasm, dx = 0, dy = 0, pasted = '';
  const host = {
    memory: () => wasm.memory.buffer,
    alloc: n => wasm.alloc(n),
    cstr(p) { const m = new Uint8Array(wasm.memory.buffer); let s = '', c, plain = true; for (let i = p; (c = m[i]); ++i) { if (c > 127) plain = false; s += String.fromCharCode(c); } return plain ? s : new TextDecoder().decode(m.slice(p, p + s.length)); },
    changed: () => wasm?.refresh_ui(),
    image: path => images.get(path.replace(/^\/+/, '')),
    canvasOf: id => host.hideInterface ? blank : gdi.canvasOf(id),
    pending: start => gdi.pending(start),
    hideInterface: true,
  };
  const blank = new OffscreenCanvas(1, 1);
  blank.getContext('2d');
  const gdi = createGDI(host), audio = createAudio(host);

  // ---- 下载 ----
  const total = {};
  const tell = (k, n) => { total[k] = n; onProgress(Object.values(total).reduce((a, b) => a + b, 0)); };
  const [code, engine, saved] = await Promise.all([
    download('play/build/client.wasm', n => tell('code', n)), download('play/build/engine.bin', n => tell('engine', n)),
    database.then(db => db && new Promise(resolve => {
      const out = [], c = db.transaction('models').objectStore('models').openCursor();
      let bytes = 0;
      c.onsuccess = () => { const i = c.result; if (!i || bytes > 64 << 20) return resolve(out); out.push([i.key, i.value]); bytes += i.value.length; i.continue(); };
      c.onerror = () => resolve([]);
    })),
  ]);
  unpack(engine, files);
  const cache = new Map(saved ?? []);
  const profile = localStorage.getItem('skybox-profile');
  if (profile) files.set('engine/profile.txt', new TextEncoder().encode(profile));

  const fetching = new Map();
  const load = async (path, f) => { f.bitmap = await createImageBitmap(await (await fetch(`play/build/${path}`)).blob()); f.waiting?.splice(0).forEach(run => run()); f.waiting = null; };
  let coats = null;
  for (const [path, [width, height]] of Object.entries(JSON.parse(new TextDecoder().decode(files.get('engine/images.json'))))) {
    const wild = path.includes('/wildlife/');
    const f = { width, height, bitmap: null, waiting: [], blank: wild ? (path.includes('normal') ? 'rgb(128,128,255)' : 'rgb(120,105,90)') : null };
    fetching.set('engine/' + path, () => wild
      ? coats ??= Promise.all([...images].filter(([p]) => p.includes('/wildlife/')).map(([p, i]) => load(p.slice(7), i))).then(() => { for (const [, i] of images) if (i.bitmap) i.blank = null; wasm.refresh_coats(); }, e => console.warn('动物贴图下载失败', e))
      : load(path, f).then(() => host.changed(), e => console.warn(e)));
    images.set('engine/' + path, f);
  }
  const image = host.image;
  host.image = path => { const f = image(path), key = path.replace(/^\/+/, ''); fetching.get(key)?.(); fetching.delete(key); return f; };

  // ---- 地形线程 ----
  const tasks = new Map();
  let ticket = 0;
  const worker = new Worker('play/terrain-worker.js');
  worker.onmessage = ({ data }) => {
    if (data.tick) return events.tick();
    if (data.error) return events.fatal('地形计算失败：' + data.error);
    if (tasks.has(data.ticket)) tasks.set(data.ticket, data.parts);
    if (data.parts.length > 1) host.terrainMs = data.ms;
  };
  worker.onerror = e => events.fatal('地形线程出错：' + e.message);

  // ---- 网络 ----
  let ws = null, inbox = [], outbox = [], open = false, sockets = 0;
  const net = {
    net_open() {
      ws?.close();
      const socket = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/play`);
      socket.binaryType = 'arraybuffer';
      inbox = []; outbox = []; open = true;
      socket.onopen = () => { for (const b of outbox) socket.send(b); outbox = null; };
      socket.onmessage = e => { if (socket === ws) inbox.push(new Uint8Array(e.data)); };
      socket.onclose = e => { if (socket === ws) { open = false; events.closed(e.code); } };
      return ++sockets;
    },
    net_send(p, n) {
      if (!open) return -1;
      const data = new Uint8Array(wasm.memory.buffer, p, n = Math.min(n, 32768)).slice();
      if (outbox) outbox.push(data); else ws.send(data);
      return n;
    },
    net_recv(p, n) {
      if (!inbox.length) return open ? -1 : 0;
      const first = inbox[0], k = Math.min(n, first.length);
      new Uint8Array(wasm.memory.buffer, p, k).set(first.subarray(0, k));
      if (k === first.length) inbox.shift(); else inbox[0] = first.subarray(k);
      return k;
    },
    net_waiting: () => inbox.length,
    net_close(id) { if (id === sockets && ws) { const s = ws; ws = null; open = false; s.close(1000); } },
  };

  // ---- 其他接口 ----
  const view = () => new DataView(wasm.memory.buffer);
  const js = {
    ...gdi.api, ...audio.api, ...net,
    fatal(p) { const text = host.cstr(p); events.fatal(text); throw new Error(text); },
    log: p => console.log('[skybox]', host.cstr(p)),
    ticks: () => performance.now(),
    width: () => canvas.width, height: () => canvas.height,
    mouse_dx: () => dx, mouse_dy: () => dy,
    pointer_lock: on => events.lock(!!on),
    fullscreen: on => events.fullscreen(!!on),
    set_cursor: hand => { canvas.style.cursor = hand ? 'pointer' : 'default'; },
    clipboard(p, n) { const s = [...pasted].slice(0, n - 1), out = new Uint32Array(wasm.memory.buffer, p, s.length + 1); s.forEach((c, i) => { out[i] = c.codePointAt(0); }); out[s.length] = 0; return s.length; },
    event: (p, v) => events.game(host.cstr(p), v),
    file_size(p) { const k = host.cstr(p).replace(/^\/+/, ''); return (files.get(k) ?? cache.get(k.split('/').at(-1)))?.length ?? -1; },
    file_read(p, out) { const k = host.cstr(p).replace(/^\/+/, ''), d = files.get(k) ?? cache.get(k.split('/').at(-1)); new Uint8Array(wasm.memory.buffer, out, d.length).set(d); },
    file_write(p, data, n) {
      const k = host.cstr(p).replace(/^\/+/, ''), d = new Uint8Array(wasm.memory.buffer, data, n).slice();
      if (/\/cache\/.*\.bin$/.test(k)) { const name = k.split('/').at(-1); cache.set(name, d); database.then(db => { try { db?.transaction('models', 'readwrite').objectStore('models').put(d, name); } catch { /* 空间不足时只影响下次加载速度 */ } }); }
      else if (!k.includes('/cache/')) files.set(k, d);
      return 1;
    },
    file_move(from, to) {
      const a = host.cstr(from).replace(/^\/+/, ''), d = files.get(a);
      files.delete(a);
      if (!to || !d) return d ? 1 : 0;
      const b = host.cstr(to).replace(/^\/+/, '');
      files.set(b, d);
      if (b === 'engine/profile.txt') try { localStorage.setItem('skybox-profile', new TextDecoder().decode(d)); } catch { /* 存储已满或被禁用 */ }
      return 1;
    },
    task_start(p, n) { const task = new Uint8Array(wasm.memory.buffer, p, n).slice(); tasks.set(++ticket, null); worker.postMessage({ ticket, task }, [task.buffer]); return ticket; },
    task_drop: id => { tasks.delete(id); },
    task_part: (id, i) => tasks.get(id)?.[i]?.length ?? -1,
    task_copy(id, i, at, p, n) { new Uint8Array(wasm.memory.buffer, p, n).set(tasks.get(id)[i].subarray(at, at + n)); },
    gamepad(i, p) {
      const g = navigator.getGamepads?.()[i];
      if (!g?.connected) return 0;
      const b = k => g.buttons[k]?.value ?? 0, v = view(), axis = (k, s) => Math.round(Math.max(-1, Math.min(1, g.axes[k] ?? 0)) * s * 32767);
      v.setUint16(p, (b(0) && 0x1000) | (b(1) && 0x2000) | (b(2) && 0x4000) | (b(3) && 0x8000) | (b(11) && 0x80), true);
      v.setUint8(p + 2, b(6) * 255); v.setUint8(p + 3, b(7) * 255);
      [axis(0, 1), axis(1, -1), axis(2, 1), axis(3, -1)].forEach((x, k) => v.setInt16(p + 4 + 2 * k, x, true));
      return 1;
    },
  };
  const wasi = {
    clock_time_get(id, precision, p) { view().setBigUint64(p, BigInt(Math.round((id ? performance.now() : Date.now()) * 1e6)), true); return 0; },
    random_get(p, n) { crypto.getRandomValues(new Uint8Array(wasm.memory.buffer, p, n)); return 0; },
    fd_write(fd, list, n, done) { let sum = 0, s = ''; const v = view(); for (let i = 0; i < n; ++i) { const at = v.getUint32(list + 8 * i, true), len = v.getUint32(list + 8 * i + 4, true); s += new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, at, len).slice()); sum += len; } if (s.trim()) console.log('[skybox]', s.trim()); v.setUint32(done, sum, true); return 0; },
    environ_sizes_get(a, b) { view().setUint32(a, 0, true); view().setUint32(b, 0, true); return 0; },
    proc_exit(code) { throw new Error('程序退出 ' + code); },
  };
  const module = await WebAssembly.compile(code), { gl, api } = createGL(canvas, host), imports = { js, wasi_snapshot_preview1: wasi, gl: api };
  for (const { module: m, name } of WebAssembly.Module.imports(module)) (imports[m] ??= {})[name] ??= m.startsWith('wasi') ? () => 52 : () => { throw new Error('缺少接口 ' + name); };
  wasm = (await WebAssembly.instantiate(module, imports)).exports;
  wasm._initialize();
  return {
    wasm, gl, audio, host, get online() { return !!ws; },
    background: on => worker.postMessage({ tick: on }),
    move(x, y) { dx = x; dy = y; },
    paste(text) { pasted = text; },
    text(s) { const b = new TextEncoder().encode(s + '\0'), p = wasm.alloc(b.length); new Uint8Array(wasm.memory.buffer, p, b.length).set(b); return p; },
    async sound() { unpack(await download('play/build/audio.bin'), files); audio.open(); wasm.sound(); },
  };
}
