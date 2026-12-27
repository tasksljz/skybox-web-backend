// 在后台线程计算地形和地图，不阻塞画面。
let wasm;
const ready = (async () => {
  const none = () => 0;
  let memory;
  const imports = module => {
    const out = {};
    for (const { module: m, name } of WebAssembly.Module.imports(module)) (out[m] ??= {})[name] = none;
    if (out.js?.fatal) out.js.fatal = p => { const b = new Uint8Array(memory.buffer, p); throw new Error(new TextDecoder().decode(b.slice(0, b.indexOf(0)))); };
    return out;
  };
  const module = await WebAssembly.compileStreaming(fetch('build/terrain.wasm'));
  wasm = (await WebAssembly.instantiate(module, imports(module))).exports;
  memory = wasm.memory;
  wasm._initialize();
})();
let timer;
onmessage = async ({ data: { ticket, task, tick } }) => {
  // 后台标签页的主线程定时器会被浏览器大幅降频，Worker 里的不会
  if (tick !== undefined) { clearInterval(timer); if (tick) timer = setInterval(() => postMessage({ tick }), 1000); return; }
  try {
    await ready;
    const started = performance.now(), p = wasm.alloc(task.length);
    new Uint8Array(wasm.memory.buffer, p, task.length).set(task);
    const parts = Array.from({ length: wasm.run(p) }, (_, i) => new Uint8Array(wasm.memory.buffer, wasm.part(i, 0), wasm.part(i, 1)).slice());
    postMessage({ ticket, parts, ms: performance.now() - started }, parts.map(b => b.buffer));
  } catch (e) { postMessage({ ticket, error: String(e?.message ?? e) }); }
};
