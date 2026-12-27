// 页面逻辑：登录、输入、主循环、画质自适应。游戏本身在 client.wasm 里。
import { createHost } from './host.js';

const $ = id => document.getElementById(id);
const canvas = $('view'), ime = $('ime'), params = new URLSearchParams(location.search);
const PAGE = { Welcome: 0, Connecting: 1, Play: 2, Paused: 3, Settings: 4, Build: 5, Map: 6, Edit: 7 };
const WM = { MOVE: 3, SIZE: 5, FOCUS: 7, BLUR: 8, INPUT: 255, KEYDOWN: 256, KEYUP: 257, CHAR: 258, MOUSEMOVE: 512, WHEEL: 522, DOWN: [513, 519, 516], UP: [514, 520, 517] };
const REASONS = { 1008: '请求被拒绝，请刷新页面重试', 4000: '游戏服务端断开了连接', 4001: '该账号已在别处登录', 4002: '游戏服务端未启动，请稍后再试', 4003: '登录已失效，请重新登录' };
const PROBLEMS = {
  'Connection lost. Check that the server is running.': '连接中断，请重新进入', 'Server stopped.': '服务器已关闭', 'Server restarting...': '服务器正在重启',
  'Name already in use. Choose another username.': '这个名字正在桌面客户端使用', 'Incompatible server response.': '服务器版本与客户端不一致', 'Invalid object download.': '模型下载出错，请重新进入',
};
let host, wasm, me = null, info = {}, failed = false, inLobby = true;

const status = text => { $('status').textContent = text; };
let hintTimer;
function hint(text) { $('hint').textContent = text; $('hint').hidden = false; clearTimeout(hintTimer); hintTimer = setTimeout(() => { $('hint').hidden = true; }, 3500); }
function fatal(text) {
  if (failed) return;
  failed = true;
  lobby(true);
  for (const id of ['login', 'ready', 'progress']) $(id).hidden = true;
  status(`出错了：${text}`);
}
function lobby(show) {
  inLobby = show;
  $('lobby').hidden = !show;
  $('touch').hidden = show || !touchDevice;
  if (host) { host.host.hideInterface = show; host.host.changed(); }
  if (show) document.exitPointerLock?.();
}

// ---- 登录 ----
async function api(path, body) {
  const r = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `请求失败（${r.status}）`);
  return data;
}
async function refresh(message) {
  info = await api('me');
  me = info.name;
  $('login').hidden = !!me;
  $('ready').hidden = !me;
  $('guest').hidden = !info.guest;
  $('invite').hidden = $('login').querySelector('[value=register]').hidden = !info.registration;
  status(message ?? (me ? `已登录：${me}` : '登录后进入世界'));
}
$('login').onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements, action = e.submitter?.value === 'register' ? 'register' : 'login';
  try {
    await api(action, { name: f.name.value, password: f.password.value, invite: f.invite.value });
    f.password.value = '';
    await refresh();
    enter();
  } catch (error) { status(error.message); }
};
$('enter').onclick = $('guest').onclick = () => enter();
$('logout').onclick = async () => { try { await api('logout', {}); await refresh('已退出登录'); } catch (e) { status(e.message); } };
let soundStarted = false, loading = false;
function enter() {
  loading = true;
  clearTimeout(hintTimer); $('hint').textContent = '正在进入世界…'; $('hint').hidden = false;
  lobby(false);
  canvas.focus();
  if (!soundStarted) { soundStarted = true; host.audio.open(); host.sound().catch(e => console.warn('音效加载失败', e)); }
  const p = host.text(me ?? '');
  wasm.enter(p);
  wasm.release(p);
}

// ---- 画布与画质 ----
const forced = Number(params.get('scale')) || 0;
// 普通屏幕（像素比低于 2）在显卡有余力时用更高的分辨率绘制再缩小，边缘更平滑
const finest = devicePixelRatio >= 2 ? 1 : Math.min(1.5, 2 / devicePixelRatio), coarsest = .55;
let quality = 1, ceiling = finest, slow = 0, fast = 0, trial = 0, before = null, capped = false;
function resize() {
  const ratio = (forced || Math.min(devicePixelRatio, 2) * quality), w = Math.max(320, Math.round(innerWidth * ratio)), h = Math.max(240, Math.round(innerHeight * ratio));
  if (canvas.width === w && canvas.height === h) return;
  canvas.width = w; canvas.height = h;
  wasm?.message(WM.SIZE, 0, 0);
}
/** 持续低于 40 帧就降低渲染分辨率；接近满帧时逐级提高，提高后变慢则退回并不再尝试那一级。 */
function adapt(fps) {
  if (forced || document.hidden) return;
  const set = q => { quality = Math.max(coarsest, Math.min(finest, q)); slow = fast = 0; resize(); };
  if (trial) {
    if (fps < 52) { ceiling = quality / 1.12 + .001; trial = 0; return set(quality / 1.12); }
    --trial;
  }
  // 系统限制在 30 帧（如手机省电模式）时降分辨率没有用，只会变糊：连降两级仍不见快就恢复
  if (before && ++before.seconds >= 3 && quality <= before.quality * .73) {
    const useless = fps < before.fps * 1.12, from = before.quality;
    before = null;
    if (useless) { capped = true; return set(from); }
  }
  slow = fps < 40 && !capped ? slow + 1 : 0;
  fast = fps > 57 ? fast + 1 : 0;
  if (slow >= 3 && quality > coarsest) { before ??= { quality, fps, seconds: 0 }; before.seconds = 0; set(quality * .85); }
  else if (fast >= 6 && quality * 1.12 <= ceiling * 1.02) { set(quality * 1.12); trial = 5; }
}

// ---- 键盘和文字 ----
const VK = { Backspace: 8, Tab: 9, Enter: 13, NumpadEnter: 13, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17, ControlRight: 17, Escape: 27, Space: 32, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, NumpadDecimal: 110, Comma: 188, Period: 190 };
const vk = code => VK[code] ?? (/^Key[A-Z]$/.test(code) ? code.charCodeAt(3) : /^Digit\d$/.test(code) ? code.charCodeAt(5) : /^Numpad\d$/.test(code) ? 96 + +code[6] : /^F\d+$/.test(code) ? 111 + +code.slice(1) : 0);
const typing = () => wasm.status(7) === 1;
const key = (code, down, repeat) => { const v = vk(code); if (v) wasm.message(down ? WM.KEYDOWN : WM.KEYUP, v, repeat ? 1 << 30 : 0); };
const type = text => { for (const c of text) wasm.message(WM.CHAR, c.codePointAt(0), 0); };
const busy = e => inLobby || failed || (e.target instanceof HTMLInputElement);
addEventListener('keydown', e => {
  if (busy(e) || e.isComposing || e.keyCode === 229) return;
  if (e.metaKey || e.altKey || (e.ctrlKey && /^Key[RTWNLC]$/.test(e.code))) return; // 留给浏览器
  if (e.code === 'F3') { $('stats').hidden = !$('stats').hidden; return e.preventDefault(); }
  if (e.ctrlKey && e.code === 'KeyV') return; // 由 paste 事件处理
  const chat = typing();
  key(e.code, true, e.repeat);
  // 打开聊天的那次按键不能同时成为第一个字符；可打印字符交给隐藏输入框，以支持中文输入法
  if (typing()) { ime.focus(); if (!chat || e.key.length !== 1) e.preventDefault(); if (!chat && e.key === '/') { type('/'); } } else { canvas.focus(); e.preventDefault(); if (e.key.length === 1 && !e.ctrlKey) type(e.key); }
});
addEventListener('keyup', e => { if (!busy(e)) key(e.code, false); });
const flush = () => { type(ime.value.replace(/\n/g, '')); ime.value = ''; };
ime.addEventListener('input', e => { if (!e.isComposing) flush(); });
ime.addEventListener('compositionend', flush);
addEventListener('paste', e => {
  if (busy(e)) return;
  host.paste(e.clipboardData.getData('text'));
  wasm.message(WM.KEYDOWN, 17, 0); wasm.message(WM.KEYDOWN, 86, 0); wasm.message(WM.KEYUP, 86, 0); wasm.message(WM.KEYUP, 17, 0);
  e.preventDefault();
});

// ---- 鼠标 ----
let wantLock = false, x = 0, y = 0;
const locked = () => document.pointerLockElement === canvas;
const lock = () => canvas.requestPointerLock({ unadjustedMovement: true })?.catch?.(() => canvas.requestPointerLock()?.catch?.(() => hint('点击画面，用鼠标控制视角')));
const at = (cx, cy) => { const k = canvas.width / innerWidth; x = Math.round(cx * k); y = Math.round(cy * k); return (y & 0xffff) << 16 | (x & 0xffff); };
const look = (dx, dy) => { host.move(Math.round(dx), Math.round(dy)); wasm.message(WM.INPUT, 0, 0); };
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') return touchStart(e);
  if (e.button > 2) return;
  canvas.focus(); e.preventDefault();
  if (wantLock && !locked()) return void lock();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 锁定时不需要 */ }
  wasm.message(WM.DOWN[e.button], 0, at(e.clientX, e.clientY));
});
canvas.addEventListener('pointerup', e => { if (e.pointerType === 'touch') return touchEnd(e); if (e.button <= 2) wasm.message(WM.UP[e.button], 0, at(e.clientX, e.clientY)); });
canvas.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return touchMove(e);
  // 同时按下多个键时，浏览器只在 pointermove 里报告后按下或先松开的键
  if (e.button >= 0) wasm.message((e.buttons & [1, 4, 2][e.button] ? WM.DOWN : WM.UP)[e.button], 0, at(e.clientX, e.clientY));
  look(e.movementX, e.movementY);
  if (!locked()) wasm.message(WM.MOUSEMOVE, 0, at(e.clientX, e.clientY));
});
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (!inLobby && e.deltaY) wasm.message(WM.WHEEL, (e.deltaY < 0 ? 120 : -120) << 16 | (e.shiftKey ? 4 : 0), at(e.clientX, e.clientY));
}, { passive: false });
document.addEventListener('pointerlockchange', () => { if (!locked() && wantLock && !inLobby && document.hasFocus()) { key('Escape', true); key('Escape', false); } });

// ---- 触摸 ----
const touchDevice = matchMedia('(pointer: coarse)').matches || params.has('touch');
const fingers = new Map();
let pinch = 0;
function touchStart(e) {
  e.preventDefault(); canvas.setPointerCapture(e.pointerId);
  const p = at(e.clientX, e.clientY);
  wasm.message(WM.MOUSEMOVE, 0, p);
  const page = wasm.status(0), world = (page === PAGE.Play || page === PAGE.Build) && wasm.status(16) === 0;
  const f = { x: e.clientX, y: e.clientY, start: performance.now(), moved: false, world };
  fingers.set(e.pointerId, f);
  if (fingers.size === 2) { const [a, b] = fingers.values(); pinch = Math.hypot(a.x - b.x, a.y - b.y); a.moved = b.moved = true; }
  if (!world) wasm.message(WM.DOWN[0], 0, p);
}
function touchMove(e) {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y, p = at(e.clientX, e.clientY);
  if (f.world && fingers.size === 2) {
    f.x = e.clientX; f.y = e.clientY;
    const [a, b] = fingers.values(), d = Math.hypot(a.x - b.x, a.y - b.y);
    if (Math.abs(d - pinch) > 28) { wasm.message(WM.WHEEL, (d > pinch ? 120 : -120) << 16, p); pinch = d; }
    return;
  }
  if (f.world && !f.moved && Math.hypot(dx, dy) < 8) return;
  if (f.world && !f.dragging) { f.dragging = f.moved = true; wasm.message(WM.DOWN[2], 0, p); }
  f.x = e.clientX; f.y = e.clientY;
  if (f.world) look(dx * 1.6, dy * 1.6); else { look(dx, dy); wasm.message(WM.MOUSEMOVE, 0, p); }
}
function touchEnd(e) {
  const f = fingers.get(e.pointerId), p = at(e.clientX, e.clientY);
  fingers.delete(e.pointerId);
  if (!f) return;
  if (!f.world) wasm.message(WM.UP[0], 0, p);
  else if (f.dragging) wasm.message(WM.UP[2], 0, p);
  else if (!f.moved && performance.now() - f.start < 400) { wasm.message(WM.DOWN[0], 0, p); wasm.message(WM.UP[0], 0, p); }
}
canvas.addEventListener('pointercancel', e => { if (e.pointerType === 'touch') touchEnd(e); });
const stick = $('stick'), knob = stick.firstElementChild, held = new Set();
const steer = (code, on) => { if (on !== held.has(code)) { on ? held.add(code) : held.delete(code); key(code, on); } };
function push(e) {
  const r = stick.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, n = Math.hypot(dx, dy), k = Math.min(1, 44 / (n || 1));
  knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  const on = n > 16;
  steer('KeyW', on && dy < -n * .38); steer('KeyS', on && dy > n * .38); steer('KeyA', on && dx < -n * .38); steer('KeyD', on && dx > n * .38);
}
const letGo = () => { knob.style.transform = ''; for (const c of [...held]) steer(c, false); };
stick.onpointerdown = e => { stick.setPointerCapture(e.pointerId); push(e); };
stick.onpointermove = e => { if (stick.hasPointerCapture(e.pointerId)) push(e); };
stick.onpointerup = stick.onpointercancel = letGo;
for (const b of $('pad').querySelectorAll('button')) {
  const { key: once, hold } = b.dataset;
  b.onpointerdown = e => { e.preventDefault(); if (hold) { const on = 'toggle' in b.dataset ? !b.classList.contains('on') : true; b.classList.toggle('on', on); key(hold, on); } };
  b.onpointerup = b.onpointercancel = () => { if (hold && !('toggle' in b.dataset)) { b.classList.remove('on'); key(hold, false); } };
  b.onclick = () => {
    if (once) { key(once, true); key(once, false); }
    if (b.id === 'talk') { if (!typing()) { key('Enter', true); key('Enter', false); } ime.focus(); }
  };
}

// ---- 窗口状态 ----
addEventListener('resize', resize);
addEventListener('blur', () => { letGo(); wasm?.message(WM.BLUR, 0, 0); });
addEventListener('focus', () => wasm?.message(WM.FOCUS, 0, 0));
document.addEventListener('visibilitychange', () => { host?.audio.pause(document.hidden); host?.background(document.hidden); });
canvas.addEventListener('webglcontextlost', () => fatal('显卡重置了画面，请刷新页面'));

// ---- 启动 ----
const events = {
  fatal,
  lock(on) { wantLock = on && !touchDevice; if (wantLock) lock(); else if (locked()) document.exitPointerLock(); },
  fullscreen(on) { if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); },
  closed(code) {
    // 服务端重启时客户端会自行重连，其余情况回到登录界面
    setTimeout(() => { if (!host.online) { wasm.leave(); lobby(true); refresh(REASONS[code] ?? '连接已断开').catch(() => status('连不上服务器，请检查网络')); } }, 600);
  },
  tick() { if (!failed && document.hidden) try { wasm.background(); } catch (e) { console.error(e); fatal(e.message); } },
  game(name) {
    if (name === 'photo') { frame(performance.now(), true); canvas.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `skybox-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }); }
  },
};
let last = 0, count = 0, since = 0, worst = 0, cpu = 0;
function frame(now, once) {
  if (failed) return;
  if (!once) requestAnimationFrame(frame);
  const begin = performance.now();
  try { wasm.frame(); } catch (e) { console.error(e); return fatal(e.message); }
  cpu += performance.now() - begin;
  if (once) return;
  worst = Math.max(worst, now - last); last = now; ++count;
  if (!inLobby && wasm.status(0) === PAGE.Welcome) { const why = PROBLEMS[host.host.cstr(wasm.problem())] ?? host.host.cstr(wasm.problem()); lobby(true); refresh(why || undefined).catch(e => status(e.message)); }
  if (loading && (inLobby || (wasm.status(1) && wasm.status(8) > 0))) { loading = false; $('hint').hidden = true; }
  if (now - since < 1000) return;
  const fps = count * 1000 / (now - since);
  if (!$('stats').hidden) $('stats').textContent = `${fps.toFixed(0)} 帧/秒  最慢 ${worst.toFixed(0)} ms\n主线程 ${(cpu / count).toFixed(1)} ms  地形 ${((host.host.terrainMs ?? 0) / 1000).toFixed(2)} s\n${canvas.width}×${canvas.height}  ${(wasm.status(8) / 1000).toFixed(0)}k 三角形\n物体 ${wasm.status(5)}  附近玩家 ${wasm.status(6)}  内存 ${(wasm.memory.buffer.byteLength / 1048576).toFixed(0)} MB`;
  if (since && worst < 2000 && wasm.status(1)) adapt(fps);
  since = now; count = 0; worst = 0; cpu = 0;
}
resize();
try {
  host = await createHost(canvas, events, n => { status(`正在下载客户端… ${(n / 1048576).toFixed(1)} MB`); });
  wasm = host.wasm;
  status('正在生成世界…');
  await new Promise(r => setTimeout(r, 30));
  wasm.start();
  $('stats').hidden = !params.has('stats');
  $('progress').hidden = true;
  requestAnimationFrame(frame);
  await refresh();
  window.skybox = { wasm, host }; // 便于调试和自动测试
} catch (e) { console.error(e); fatal(e.message); }
