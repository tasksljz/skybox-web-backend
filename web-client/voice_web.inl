// 语音聊天尚未移植，提供与上游 voice_audio.inl 相同的接口。
constexpr int voiceRate = 24000, voiceSamples = 480;
constexpr size_t maxVoiceBytes = 120;
struct AudioCom {};
struct AudioDevice { std::string name; std::wstring id; };
bool findAudioDevice(bool, const std::string&, AudioDevice&) { return true; }
struct Talker {
    bool open(IXAudio2*) { return false; }
    bool queued() const { return false; }
    bool submit(IXAudio2MasteringVoice*, const unsigned char*, int, float, float) { return false; }
};
struct Sound::Input {};
std::vector<std::string> Sound::devices(bool) { return {"Default"}; }
bool Sound::supportsMicrophone(const std::string&) { return false; }
bool Sound::microphone(const std::string&, bool enable) { return !enable; }
bool Sound::capturing() const { return false; }
std::vector<std::string> Sound::capture() { return {}; }
std::string Sound::voiceProbe() { return {}; }
