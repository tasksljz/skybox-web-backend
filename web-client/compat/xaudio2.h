// XAudio2 子集，映射到 Web Audio（public/play/audio.js）。
#pragma once
#include "windows.h"
JS(audio_voice) int js_audio_voice();
JS(audio_set) void js_audio_set(int voice, int what, float a, float b);  // 0 音量 1 速率 2 低通 3 声像 4 播放 5 销毁 6 停止
JS(audio_play) void js_audio_play(int voice, const void* pcm, int bytes, int skip, int loop);
JS(audio_busy) int js_audio_busy(int voice);
using HRESULT = int; using UINT32 = uint32_t;
#define FAILED(r) ((r) < 0)
#define WAVE_FORMAT_PCM 1
enum { XAUDIO2_DEFAULT_CHANNELS = 0, XAUDIO2_DEFAULT_SAMPLERATE = 0, XAUDIO2_VOICE_USEFILTER = 8, XAUDIO2_VOICE_NOSAMPLESPLAYED = 256,
       XAUDIO2_END_OF_STREAM = 64, XAUDIO2_LOOP_INFINITE = 255, LowPassFilter = 0 };
struct WAVEFORMATEX { WORD tag, channels; DWORD rate, bytes; WORD align, bits, extra; };
struct XAUDIO2_VOICE_STATE { UINT32 BuffersQueued; };
struct XAUDIO2_BUFFER { UINT32 Flags, AudioBytes; const BYTE* pAudioData; UINT32 PlayBegin, PlayLength, LoopBegin, LoopLength, LoopCount; void* pContext; };
struct XAUDIO2_VOICE_DETAILS { UINT32 InputChannels; };
struct XAUDIO2_FILTER_PARAMETERS { int Type; float Frequency, OneOverQ; };
struct IXAudio2MasteringVoice {
    void DestroyVoice() {}
    HRESULT SetVolume(float) { return 0; }
    void GetVoiceDetails(XAUDIO2_VOICE_DETAILS* d) { d->InputChannels = 2; }
};
struct IXAudio2SourceVoice {
    int id = js_audio_voice();
    void DestroyVoice() { js_audio_set(id, 5, 0, 0); }
    void GetState(XAUDIO2_VOICE_STATE* s, int) { s->BuffersQueued = UINT32(js_audio_busy(id)); }
    void SetVolume(float v) { js_audio_set(id, 0, v, 0); }
    void SetFrequencyRatio(float v) { js_audio_set(id, 1, v, 0); }
    void SetFilterParameters(const XAUDIO2_FILTER_PARAMETERS* f) { js_audio_set(id, 2, f->Frequency, 0); }
    void SetOutputMatrix(IXAudio2MasteringVoice*, int, int, const float* m) { js_audio_set(id, 3, m[0], m[1]); }
    void SubmitSourceBuffer(const XAUDIO2_BUFFER* b) { js_audio_play(id, b->pAudioData, int(b->AudioBytes), int(b->PlayBegin), b->LoopCount != 0); }
    void Start() { js_audio_set(id, 4, 0, 0); }
    void Stop() { js_audio_set(id, 6, 0, 0); }
};
struct IXAudio2 {
    void Release() {}
    HRESULT CreateMasteringVoice(IXAudio2MasteringVoice** v, int, int, int, const wchar_t*) { static IXAudio2MasteringVoice m; *v = &m; return 0; }
    HRESULT CreateSourceVoice(IXAudio2SourceVoice** v, const WAVEFORMATEX*, int) { *v = new IXAudio2SourceVoice; return 0; }
};
inline HRESULT XAudio2Create(IXAudio2** x) { static IXAudio2 engine; *x = &engine; return 0; }
