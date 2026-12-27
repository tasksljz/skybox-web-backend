// 联机调试页：2D 俯视图，验证登录、移动、玩家同步、聊天。正式 3D 客户端可直接复用 skybox-net.js。
import { SkyboxConnection } from './skybox-net.js';

const $ = id => document.getElementById(id);
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vec = (f, i) => f.slice(i, i + 3).map(Number), unit = a => a.map(v => v / Math.hypot(...a));
let net, state, me;

const status = text => { $('status').textContent = text; };
function log(text) {
  const box = $('log'), row = document.createElement('div');
  row.textContent = text;
  box.append(row);
  while (box.children.length > 200) box.firstChild.remove();
  box.scrollTop = box.scrollHeight;
}
async function api(path, body) {
  const r = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `请求失败（${r.status}）`);
  return data;
}

function connect() {
  state = { foot: null, east: null, seq: 0, yaw: 0, players: new Map(), blocks: new Map(), loading: null };
  status('正在连接…');
  const current = net = new SkyboxConnection();
  net.addEventListener('line', e => receive(e.detail));
  net.addEventListener('close', e => {
    if (current !== net) return;
    $('game').hidden = true;
    status(e.detail.reason);
    if (e.detail.code === 4000 || e.detail.code === 4002) setTimeout(() => { if (current === net) connect(); }, 3000);
    if (e.detail.code === 4003 || e.detail.code === 1006) refresh(false);
  });
}
function receive(line) {
  const f = line.split(' '), s = state;
  switch (f[0]) {
    case 'WELCOME': s.foot = vec(f, 6); s.east = vec(f, 9); s.grid = { at: s.foot, x: s.east, z: cross(s.east, unit(s.foot)) }; break;
    case 'READY': $('game').hidden = false; status(`已进入世界${me ? '：' + me : '（游客）'}`); break;
    case 'BUSY': status('该名字正在被其他客户端使用'); break;
    case 'BLOCK': case 'LOAD': s.blocks.set(f[1], vec(f, 2)); break;
    case 'DROP': case 'DELETE': s.blocks.delete(f[1]); break;
    case 'REGION': s.blocks.clear(); break;
    case 'ARRIVE': s.foot = vec(f, 1); s.east = vec(f, 4); s.grid = { at: s.foot, x: s.east, z: cross(s.east, unit(s.foot)) }; break;
    case 'POSE': s.foot = vec(f, 2); s.east = vec(f, 5); break;
    case 'VISITOR': s.players.set(f[1], { at: vec(f, 2), name: f[9], seen: performance.now() }); break;
    case 'CHAT': log(`${f[1]}: ${f.slice(2).join(' ').trim()}`); break;
    case 'PRESENCE': log(`${f[1]} ${f[2] === 'joined' ? '进入' : '离开'}了世界`); break;
    case 'NOTE': log(f.slice(1).join(' ')); break;
  }
}

const keys = new Set(), typing = () => document.activeElement?.tagName === 'INPUT';
addEventListener('keydown', e => { if (!typing()) { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); } });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const map = $('map');
map.onpointerdown = e => map.setPointerCapture(e.pointerId);
let dragX = null;
map.onpointermove = e => {
  if (e.buttons && dragX !== null) state.yaw = (state.yaw + (e.clientX - dragX) * .008) % (2 * Math.PI);
  dragX = e.buttons ? e.clientX : null;
};
map.onpointerup = map.onpointercancel = () => { dragX = null; };
const go = $('go');
go.onpointerdown = e => { go.setPointerCapture(e.pointerId); keys.add('KeyW'); };
go.onpointerup = go.onpointercancel = () => keys.delete('KeyW');
go.oncontextmenu = e => e.preventDefault();

// 服务端按每秒 60 条 MOVE 计步
let previous = performance.now(), owed = 0;
function frame(now) {
  requestAnimationFrame(frame);
  owed = Math.min(owed + (now - previous) * .06, 8);
  previous = now;
  if (!state?.foot || $('game').hidden) return;
  const on = (...k) => k.some(c => keys.has(c)) ? 1 : 0;
  const forward = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'), strafe = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft');
  for (; owed >= 1; --owed) if (forward || strafe || on('Space'))
    net.send('MOVE', ++state.seq, state.yaw, forward, strafe, on('ShiftLeft', 'ShiftRight'), on('Space'), 0, 0);
  draw(now);
}
function draw(now) {
  const w = map.width = map.clientWidth * devicePixelRatio, h = map.height = map.clientHeight * devicePixelRatio;
  const g = map.getContext('2d'), scale = w / 60, up = unit(state.foot), { east } = state, south = cross(east, up);
  const c = Math.cos(state.yaw), s = Math.sin(state.yaw);
  const project = at => {
    const d = add(at, state.foot, -1), x = dot(d, east), z = dot(d, south);
    return [w / 2 + (x * c + z * s) * scale, h / 2 + (z * c - x * s) * scale];
  };
  // 每 5 米一格，固定在地面上，用来看出自己在移动
  const { grid } = state, d = add(state.foot, grid.at, -1), gx = Math.round(dot(d, grid.x) / 5), gz = Math.round(dot(d, grid.z) / 5);
  const ground = (x, z) => project(add(add(grid.at, grid.x, x * 5), grid.z, z * 5));
  g.strokeStyle = '#2f4a42';
  g.lineWidth = devicePixelRatio;
  g.beginPath();
  for (let k = -9; k <= 9; ++k) {
    g.moveTo(...ground(gx + k, gz - 9)); g.lineTo(...ground(gx + k, gz + 9));
    g.moveTo(...ground(gx - 9, gz + k)); g.lineTo(...ground(gx + 9, gz + k));
  }
  g.stroke();
  g.fillStyle = '#b08a5b';
  for (const at of state.blocks.values()) { const [x, y] = project(at); g.fillRect(x - scale / 2, y - scale / 2, scale, scale); }
  g.font = `${13 * devicePixelRatio}px system-ui`;
  g.textAlign = 'center';
  const dotAt = (x, y, color, label) => {
    g.fillStyle = color; g.beginPath(); g.arc(x, y, scale * .6, 0, 7); g.fill();
    g.fillStyle = '#e9e5d8'; g.fillText(label, x, y - scale);
  };
  for (const [id, p] of state.players) {
    if (now - p.seen > 3000) state.players.delete(id);
    else dotAt(...project(p.at), '#e4a748', p.name);
  }
  dotAt(w / 2, h / 2, '#8fd3d8', '我');
}

async function refresh(join = true) {
  const info = await api('me');
  me = info.name;
  $('login').hidden = !!me;
  $('logout').hidden = !me;
  $('guest').hidden = !info.guest;
  for (const node of [$('login').invite, $('login').querySelector('[value=register]')]) node.hidden = !info.registration;
  if (!me) { if (join) status(info.registration ? '登录或注册后进入世界' : '登录后进入世界'); } else if (join) connect();
}
$('login').onsubmit = async e => {
  e.preventDefault();
  const form = e.target;
  try {
    await api(e.submitter?.value === 'register' ? 'register' : 'login', { name: form.name.value, password: form.password.value, invite: form.invite.value });
    form.password.value = '';
    await refresh();
  } catch (error) { status(error.message); }
};
$('guest').onclick = connect;
$('logout').onclick = async () => { try { await api('logout', {}); } catch (e) { status(e.message); } };
$('chat').onsubmit = e => {
  e.preventDefault();
  const text = e.target.text.value.trim();
  if (text && net.send('CHAT', text)) e.target.text.value = '';
};
requestAnimationFrame(frame);
refresh().catch(e => status(e.message));
