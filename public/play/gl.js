// 把上游的 OpenGL 3.3 调用映射到 WebGL2。参数已对照 compat/GL/gl.h。
const BGRA = 0x80E1, RGBA = 0x1908, CANVAS_PIXELS = 0x43564e53;
const NUM_EXTENSIONS = 0x821D, MAJOR = 0x821B, MINOR = 0x821C;

/** host 提供 memory()、cstr()、canvasOf(id)、later(id, fn)。 */
export function createGL(canvas, host) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('这个浏览器不支持 WebGL2');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const sharp = aniso ? Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;
  const clip = gl.getExtension('EXT_clip_control');
  const table = () => [null];
  const buffers = table(), textures = table(), framebuffers = table(), vaos = table(), shaders = table(), programs = table();
  let program = null, unit = 0;
  const bound = new Map(); // 纹理单元+目标 -> 纹理
  const u8 = (p, n) => new Uint8Array(host.memory(), p, n), u32 = (p, n) => new Uint32Array(host.memory(), p, n), i32 = p => new Int32Array(host.memory(), p, 1);
  const gen = (list, make) => (n, p) => { const out = u32(p, n); for (let i = 0; i < n; ++i) { list.push(make()); out[i] = list.length - 1; } };
  const del = (list, drop) => (n, p) => { for (const id of u32(p, n).slice()) if (id && list[id]) { drop(list[id]); list[id] = null; } };
  const text = (s, size, length, p) => {
    const b = new TextEncoder().encode(s ?? '').subarray(0, Math.max(0, size - 1)), out = u8(p, b.length + 1);
    out.set(b); out[b.length] = 0;
    if (length) i32(length)[0] = b.length;
  };
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  let extension = 0;

  /** 上游用 BGRA，WebGL 只收 RGBA。 */
  const swizzled = (p, n) => {
    const from = new Uint32Array(host.memory(), p, n), to = new Uint32Array(n);
    for (let i = 0; i < n; ++i) { const v = from[i]; to[i] = (v & 0xff00ff00) | (v & 0xff) << 16 | v >>> 16 & 0xff; }
    return new Uint8Array(to.buffer);
  };
  const pixels = (format, type, p, count) => {
    if (!p) return null;
    if (format === BGRA) return swizzled(p, count);
    if (type === gl.FLOAT) return new Float32Array(host.memory(), p, count);
    if (type === gl.UNSIGNED_INT) return u32(p, count);
    return u8(p, count * ({ 0x1903: 1, 0x8227: 2 }[format] ?? 4));
  };
  const drawn = p => p && p % 4 === 0 && new Uint32Array(host.memory(), p, 1)[0] === CANVAS_PIXELS ? u32(p, 2)[1] : 0;
  const premultiplied = fn => { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); fn(); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); };
  const internal = f => f === RGBA ? gl.RGBA8 : f;
  const location = id => id < 0 ? null : program.locations[id];

  const api = {
    ActiveTexture(u) { unit = u; gl.activeTexture(u); },
    AttachShader: (p, s) => gl.attachShader(programs[p], shaders[s]),
    BindBuffer: (t, b) => gl.bindBuffer(t, buffers[b]),
    BindFramebuffer: (t, f) => gl.bindFramebuffer(t, framebuffers[f]),
    BindTexture(t, x) { bound.set(unit * 65536 + t, textures[x]); gl.bindTexture(t, textures[x]); },
    BindVertexArray: v => gl.bindVertexArray(vaos[v]),
    BlendFunc: (a, b) => gl.blendFunc(a, b),
    BlitFramebuffer: (...a) => gl.blitFramebuffer(...a),
    BufferData(t, n, p, use) { if (p) gl.bufferData(t, u8(p, n), use); else gl.bufferData(t, n, use); },
    BufferSubData: (t, at, n, p) => gl.bufferSubData(t, at, u8(p, n)),
    CheckFramebufferStatus: t => gl.checkFramebufferStatus(t),
    Clear: m => gl.clear(m),
    ClearColor: (r, g, b, a) => gl.clearColor(r, g, b, a),
    ClearDepth: d => gl.clearDepth(d),
    ClipControl: (a, b) => clip.clipControlEXT(a, b),
    ColorMask: (r, g, b, a) => gl.colorMask(!!r, !!g, !!b, !!a),
    CompileShader: s => gl.compileShader(shaders[s]),
    CreateProgram() { const p = gl.createProgram(); p.locations = []; p.names = new Map(); programs.push(p); return programs.length - 1; },
    CreateShader(t) { shaders.push(gl.createShader(t)); return shaders.length - 1; },
    DeleteBuffers: del(buffers, x => gl.deleteBuffer(x)),
    DeleteFramebuffers: del(framebuffers, x => gl.deleteFramebuffer(x)),
    DeleteProgram(p) { gl.deleteProgram(programs[p]); programs[p] = null; },
    DeleteShader(s) { gl.deleteShader(shaders[s]); shaders[s] = null; },
    DeleteTextures: del(textures, x => gl.deleteTexture(x)),
    DeleteVertexArrays: del(vaos, x => gl.deleteVertexArray(x)),
    DepthFunc: f => gl.depthFunc(f),
    DepthMask: m => gl.depthMask(!!m),
    Disable: c => gl.disable(c),
    DrawArrays: (m, a, n) => gl.drawArrays(m, a, n),
    DrawBuffer: b => gl.drawBuffers([b]),
    DrawElements: (m, n, t, p) => gl.drawElements(m, n, t, p),
    Enable: c => gl.enable(c),
    EnableVertexAttribArray: i => gl.enableVertexAttribArray(i),
    FramebufferTexture2D: (t, a, k, x, l) => gl.framebufferTexture2D(t, a, k, textures[x], l),
    GenBuffers: gen(buffers, () => gl.createBuffer()),
    GenFramebuffers: gen(framebuffers, () => gl.createFramebuffer()),
    GenTextures: gen(textures, () => gl.createTexture()),
    GenVertexArrays: gen(vaos, () => gl.createVertexArray()),
    GenerateMipmap: t => gl.generateMipmap(t),
    GetError: () => gl.getError(),
    GetIntegerv(k, p) { i32(p)[0] = k === MAJOR ? 3 : k === MINOR ? 3 : k === NUM_EXTENSIONS ? (clip ? 1 : 0) : Number(gl.getParameter(k)); },
    GetStringi() { if (!extension) text('GL_ARB_clip_control', 24, 0, extension = host.alloc(24)); return extension; },
    GetProgramInfoLog: (p, n, l, o) => text(gl.getProgramInfoLog(programs[p]), n, l, o),
    GetProgramiv(p, k, o) { i32(o)[0] = Number(gl.getProgramParameter(programs[p], k)); },
    GetShaderInfoLog: (s, n, l, o) => text(gl.getShaderInfoLog(shaders[s]), n, l, o),
    GetShaderiv(s, k, o) { i32(o)[0] = Number(gl.getShaderParameter(shaders[s], k)); },
    GetUniformLocation(p, name) {
      const target = programs[p], key = host.cstr(name);
      let id = target.names.get(key);
      if (id === undefined) {
        const l = gl.getUniformLocation(target, key);
        id = l ? target.locations.push(l) - 1 : -1;
        target.names.set(key, id);
      }
      return id;
    },
    LinkProgram: p => gl.linkProgram(programs[p]),
    ReadBuffer: b => gl.readBuffer(b),
    ReadPixels() {},
    ShaderSource(s, n, list) {
      const source = Array.from(u32(list, n), host.cstr).join('');
      const precision = ['float', 'int', 'sampler2D', 'sampler2DShadow', 'sampler2DArray'].map(t => `precision highp ${t};`).join('\n');
      gl.shaderSource(shaders[s], source.replace('#version 330 core', `#version 300 es\n${precision}`));
    },
    TexImage2D(t, level, format, w, h, border, source, type, p) {
      const id = drawn(p);
      if (id) return premultiplied(() => gl.texImage2D(t, level, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, host.canvasOf(id)));
      gl.texImage2D(t, level, internal(format), w, h, 0, source === BGRA ? RGBA : source, type, pixels(source, type, p, w * h));
      host.pending((image) => { // 图片解码晚于上传时，完成后补传到同一纹理
        const texture = bound.get(unit * 65536 + t), previous = unit;
        return () => {
          gl.activeTexture(gl.TEXTURE31);
          gl.bindTexture(t, texture);
          gl.texImage2D(t, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image());
          gl.generateMipmap(t);
          gl.bindTexture(t, null);
          gl.activeTexture(unit || gl.TEXTURE0);
        };
      });
    },
    TexImage3D(t, level, format, w, h, d, border, source, type, p) {
      gl.texImage3D(t, level, format, w, h, d, 0, source === BGRA ? RGBA : source, type, pixels(source, type, p, w * h * d));
    },
    TexSubImage2D(t, level, x, y, w, h, source, type, p) {
      const id = drawn(p);
      if (id) return premultiplied(() => gl.texSubImage2D(t, level, x, y, gl.RGBA, gl.UNSIGNED_BYTE, host.canvasOf(id)));
      gl.texSubImage2D(t, level, x, y, w, h, source === BGRA ? RGBA : source, type, pixels(source, type, p, w * h));
    },
    TexParameteri(t, k, v) {
      gl.texParameteri(t, k, v);
      if (aniso && k === gl.TEXTURE_MIN_FILTER && v === gl.LINEAR_MIPMAP_LINEAR) gl.texParameterf(t, aniso.TEXTURE_MAX_ANISOTROPY_EXT, sharp); // 斜看的地面和墙面不再糊成一片
    },
    Uniform1f: (l, v) => { if (l >= 0) gl.uniform1f(location(l), v); },
    Uniform1i: (l, v) => { if (l >= 0) gl.uniform1i(location(l), v); },
    Uniform3f: (l, a, b, c) => { if (l >= 0) gl.uniform3f(location(l), a, b, c); },
    UseProgram(p) { program = programs[p]; gl.useProgram(program); },
    VertexAttribPointer: (i, n, t, norm, stride, at) => gl.vertexAttribPointer(i, n, t, !!norm, stride, at),
    Viewport: (x, y, w, h) => gl.viewport(x, y, w, h),
  };
  return { gl, api };
}
