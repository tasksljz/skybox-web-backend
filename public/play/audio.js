// 上游 XAudio2 混音器的浏览器后端。素材为 24 kHz 单声道 16 位 PCM。
export function createAudio(host) {
  let ctx = null, out = null;
  const voices = [], clips = new Map();
  const clip = (p, bytes) => {
    let b = clips.get(p);
    if (!b) {
      const from = new Int16Array(host.memory(), p, bytes / 2), to = (b = ctx.createBuffer(1, from.length, 24000)).getChannelData(0);
      for (let i = 0; i < from.length; ++i) to[i] = from[i] / 32768;
      clips.set(p, b);
    }
    return b;
  };
  const ease = (param, v) => param.setTargetAtTime(v, ctx.currentTime, .012);
  return {
    /** 浏览器要求在用户操作之后才能出声。 */
    open() {
      if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); out = ctx.createGain(); out.connect(ctx.destination); }
      ctx.resume();
      return ctx;
    },
    pause(hidden) { if (ctx) hidden ? ctx.suspend() : ctx.resume(); },
    volume(v) { if (out) out.gain.value = v; },
    api: {
      audio_voice() {
        const gain = ctx.createGain(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
        gain.gain.value = 0;
        filter.type = 'lowpass'; filter.frequency.value = 12000; filter.Q.value = 0;
        filter.connect(gain).connect(pan).connect(out);
        return voices.push({ gain, filter, pan, rate: 1, node: null, busy: false }) - 1;
      },
      audio_set(id, what, a, b) {
        const v = voices[id];
        if (what === 0) ease(v.gain.gain, a);
        if (what === 1) { v.rate = a; if (v.node) ease(v.node.playbackRate, a); }
        if (what === 2) v.filter.frequency.value = a >= 1 ? 12000 : Math.asin(Math.min(1, a / 2)) * 24000 / Math.PI;
        if (what === 3) v.pan.pan.value = Math.max(-1, Math.min(1, b - a));
        if (what === 5 && v.node) { v.node.onended = null; v.node.stop(); v.node = null; v.busy = false; }
      },
      audio_play(id, p, bytes, skip, loop) {
        const v = voices[id], node = v.node = ctx.createBufferSource();
        node.buffer = clip(p, bytes); node.loop = !!loop; node.playbackRate.value = v.rate;
        node.connect(v.filter); v.busy = true;
        node.onended = () => { node.disconnect(); if (v.node === node) { v.busy = false; v.node = null; } };
        node.start(0, skip / 24000);
      },
      audio_busy: id => voices[id].busy ? 1 : 0,
    },
  };
}
