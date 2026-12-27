// 把上游界面用到的 GDI+ 绘图映射到 Canvas 2D。
const FACES = { 'Segoe UI Semibold': '600', 'Segoe UI Bold': '700', 'Consolas': 'mono' };
const STACK = '"Segoe UI", system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
const css = v => `rgba(${v >>> 16 & 255},${v >>> 8 & 255},${v & 255},${(v >>> 24) / 255})`;

export function createGDI(host) {
  const items = new Map(); // id -> {canvas, ctx} | {image, ready}
  let next = 1, unread = null;
  const make = (w, h) => { const canvas = new OffscreenCanvas(Math.max(1, w), Math.max(1, h)), ctx = canvas.getContext('2d'); return { canvas, ctx, clips: [], clip: false }; };
  const add = item => { items.set(next, item); return next++; };
  const f32 = (p, n) => new Float32Array(host.memory(), p, n), u32 = (p, n) => new Uint32Array(host.memory(), p, n);
  const wide = (p, n) => String.fromCodePoint(...new Uint32Array(host.memory(), p, n));
  const wcs = p => { const m = new Uint32Array(host.memory(), p); let s = ''; for (let i = 0; m[i]; ++i) s += String.fromCodePoint(m[i]); return s; };
  const font = (face, size) => { const f = FACES[wcs(face)] ?? '400'; return f === 'mono' ? `${size}px Consolas, Menlo, monospace` : `${f} ${size}px ${STACK}`; };
  const source = item => item.canvas ?? item.image;

  function trace(ctx, p, n) {
    const v = f32(p, n), rad = Math.PI / 180;
    let open = false;
    ctx.beginPath();
    for (let i = 0; i < n;) switch (v[i]) {
      case 0: ctx.moveTo(v[i + 1], v[i + 2]); open = true; i += 3; break;
      case 1: if (open) ctx.lineTo(v[i + 1], v[i + 2]); else ctx.moveTo(v[i + 1], v[i + 2]); open = true; i += 3; break;
      case 2: ctx.bezierCurveTo(v[i + 1], v[i + 2], v[i + 3], v[i + 4], v[i + 5], v[i + 6]); i += 7; break;
      case 3: { const [x, y, w, h, a, s] = v.subarray(i + 1, i + 7); ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, a * rad, (a + s) * rad, s < 0); open = true; i += 7; break; }
      case 4: ctx.closePath(); open = false; ++i; break;
      default: throw new Error('路径格式错误');
    }
  }
  function lines(ctx, text, width, wrap) {
    const out = [];
    for (const part of text.split('\n')) {
      let line = '';
      if (!wrap || ctx.measureText(part).width <= width) { out.push(part); continue; }
      for (const token of part.split(/(?<= )|(?=[\u2e80-\u9fff\uff00-\uffef])/)) {
        if (ctx.measureText((line + token).trimEnd()).width <= width) { line += token; continue; }
        if (line) out.push(line);
        line = '';
        for (const c of token) { if (line && ctx.measureText(line + c).width > width) { out.push(line); line = ''; } line += c; }
      }
      out.push(line);
    }
    return out;
  }
  const scratch = make(1, 1).ctx;

  const api = {
    gdi_canvas: (w, h) => add(make(w, h)),
    gdi_file(path, size) {
      const f = host.image(host.cstr(path));
      if (!f) return 0;
      new Int32Array(host.memory(), size, 2).set([f.width, f.height]);
      return add({ blank: f.blank, get image() { return f.bitmap; }, get waiting() { return f.waiting; } });
    },
    gdi_encoded(p, n, w, h) {
      const item = { image: null, waiting: [] };
      createImageBitmap(new Blob([new Uint8Array(host.memory(), p, n).slice()])).then(b => {
        item.image = b;
        for (const run of item.waiting) run();
        item.waiting = null;
        host.changed();
      }, () => { item.waiting = null; });
      return add(item);
    },
    gdi_pixels(p, w, h, premultiplied) {
      const item = make(w, h), data = item.ctx.createImageData(w, h), to = new Uint32Array(data.data.buffer), from = u32(p, w * h);
      for (let i = 0; i < to.length; ++i) {
        let v = from[i];
        const a = v >>> 24;
        if (premultiplied && a && a < 255) { const k = 255 / a, c = s => Math.min(255, Math.round((v >>> s & 255) * k)); v = a << 24 | c(16) << 16 | c(8) << 8 | c(0); }
        to[i] = (v & 0xff00ff00) | (v & 0xff) << 16 | v >>> 16 & 0xff;
      }
      item.ctx.putImageData(data, 0, 0);
      return add(item);
    },
    gdi_free: id => { items.delete(id); },
    gdi_read(id, p, w, h) {
      const item = items.get(id);
      if (!source(item)) { unread = item; return 0; }
      let ctx = item.ctx;
      if (!ctx) { ctx = make(w, h).ctx; ctx.drawImage(source(item), 0, 0); }
      const from = new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer), to = u32(p, w * h);
      for (let i = 0; i < from.length; ++i) { const v = from[i]; to[i] = (v & 0xff00ff00) | (v & 0xff) << 16 | v >>> 16 & 0xff; }
      return 1;
    },
    gdi_clear(id, color) {
      const { ctx, canvas } = items.get(id);
      ctx.save(); ctx.resetTransform(); ctx.globalCompositeOperation = 'copy'; ctx.fillStyle = css(color);
      ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
    },
    gdi_state(id, op, a, b, c, d) {
      const s = items.get(id), { ctx } = s;
      const unclip = () => { if (!s.clip) return; const t = ctx.getTransform(); ctx.restore(); ctx.setTransform(t); s.clip = false; };
      switch (op) {
        case 0: ctx.save(); s.clips.push(s.clip); s.clip = false; break;
        case 1: if (s.clip) ctx.restore(); ctx.restore(); s.clip = s.clips.pop() ?? false; break;
        case 2: ctx.translate(a, b); break;
        case 3: ctx.scale(a, b); break;
        case 4: ctx.rotate(a * Math.PI / 180); break;
        case 5: ctx.resetTransform(); break;
        case 6: unclip(); ctx.save(); s.clip = true; ctx.beginPath(); ctx.rect(a, b, c, d); ctx.clip(); break;
        case 7: unclip(); break;
        case 8: ctx.imageSmoothingEnabled = !!a; ctx.imageSmoothingQuality = 'high'; break;
        case 9: ctx.globalCompositeOperation = a ? 'copy' : 'source-over'; break;
        case 10: { const t = ctx.getTransform(); t.e += a; t.f += b; ctx.setTransform(t); break; }
        case 11: if (s.clip) ctx.restore(); while (s.clips.length) { s.clips.pop(); ctx.restore(); } s.clip = false; ctx.resetTransform(); ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = true; break;
      }
    },
    gdi_fill(id, path, n, brush) {
      const { ctx } = items.get(id), v = f32(brush, 7), c = u32(brush, 7);
      trace(ctx, path, n);
      if (v[0]) { const g = ctx.createLinearGradient(v[2], v[3], v[4], v[5]); g.addColorStop(0, css(c[1])); g.addColorStop(1, css(c[6])); ctx.fillStyle = g; } else ctx.fillStyle = css(c[1]);
      ctx.fill();
    },
    gdi_stroke(id, path, n, pen) {
      const { ctx } = items.get(id), v = f32(pen, 4);
      trace(ctx, path, n);
      ctx.strokeStyle = css(u32(pen, 1)[0]); ctx.lineWidth = v[1]; ctx.lineCap = ['butt', 'square', 'round'][v[2]]; ctx.lineJoin = v[3] ? 'round' : 'miter';
      ctx.stroke();
    },
    gdi_image(id, image, x, y, w, h, sx, sy, sw, sh) {
      const { ctx } = items.get(id), from = items.get(image);
      const draw = () => ctx.drawImage(source(from), sx, sy, sw, sh, x, y, w, h);
      if (source(from)) return draw();
      if (from.blank) { ctx.fillStyle = from.blank; ctx.fillRect(x, y, w, h); return; } // 动物贴图：先用底色，下载完整体刷新
      if (!from.waiting) return;
      // 还在解码：记住此刻的变换，解码后补画
      const t = ctx.getTransform(), mode = ctx.globalCompositeOperation;
      from.waiting.push(() => { ctx.save(); ctx.setTransform(t); ctx.globalCompositeOperation = mode; draw(); ctx.restore(); });
    },
    gdi_text(id, p, n, face, size, layout, color) {
      if (!n) return;
      const { ctx } = items.get(id), [x, y, w, h, box, across, down, wrap, trim, padded] = f32(layout, 10);
      ctx.font = font(face, size); ctx.fillStyle = css(color); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      const pad = padded ? size / 6 : 0, step = size * 1.33, room = w - 2 * pad;
      let list = box ? lines(ctx, wide(p, n), room, wrap) : [wide(p, n)];
      if (box && h) list = list.slice(0, Math.max(1, Math.floor((h + .5) / step)));
      if (box && trim) list = list.map(s => { if (ctx.measureText(s).width <= room) return s; while (s && ctx.measureText(s + '…').width > room) s = s.slice(0, -1); return s + '…'; });
      const top = y + (box ? (h - list.length * step) * down / 2 : -step * down / 2);
      list.forEach((s, i) => {
        const width = across ? ctx.measureText(s.trimEnd()).width : 0;
        ctx.fillText(s, box ? x + pad + (room - width) * across / 2 : x + (across ? -width * across / 2 : pad), top + i * step + size * 1.03);
      });
    },
    gdi_measure(p, n, face, size, width, wrap, out) {
      scratch.font = font(face, size);
      const list = lines(scratch, wide(p, n), width - size / 3, wrap);
      f32(out, 2).set([Math.max(0, ...list.map(s => scratch.measureText(s).width)), list.length * size * 1.33]);
    },
  };
  return {
    api, canvasOf: id => source(items.get(id)),
    /** 最近一次读取像素时图片尚未解码完，则登记一个补传函数。 */
    pending(start) { const item = unread; unread = null; if (item?.waiting) item.waiting.push(start(() => item.image)); },
  };
}
